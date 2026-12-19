import { useMemo, useState, type FormEvent } from 'react';
import { Bell, Percent, X } from 'lucide-react';
import {
  capitalizeLeadingLetter,
  computeLedgerDueAtMillis,
  computeLedgerInterestSchedule,
  formatLedgerAmount,
  getTodayDayKey,
  LEDGER_TYPE_META,
  minutesToTimeInput,
  resolveLedgerCurrencySymbol,
  shiftDayKey,
  timeInputToMinutes,
} from '../lib/cadenceLogic';
import {
  CADENCE_LIMITS,
  type LedgerEntryItem,
  type LedgerEntryType,
  type LedgerInterestPeriod,
  type LedgerInterestType,
  type LedgerItemKind,
  type LedgerPaymentCycle,
  type LedgerStatus,
} from '../types/cadence';
import type { LedgerEntryInput } from '../lib/cadenceFirestore';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

interface LedgerEntryModalProps {
  editingEntry: LedgerEntryItem | null;
  defaultCurrencySymbol: string;
  onClose: () => void;
  onSave: (input: LedgerEntryInput, editingId: string | null) => Promise<void>;
}

const ENTRY_TYPES: LedgerEntryType[] = ['LEND', 'BORROW', 'LEASE', 'RENT'];
const PAYMENT_CYCLES: { id: LedgerPaymentCycle; label: string }[] = [
  { id: 'ONE_TIME', label: 'One-time' },
  { id: 'MONTHLY', label: 'Monthly' },
  { id: 'YEARLY', label: 'Yearly' },
];

export function LedgerEntryModal({
  editingEntry,
  defaultCurrencySymbol,
  onClose,
  onSave,
}: LedgerEntryModalProps) {
  const todayKey = getTodayDayKey();

  const [type, setType] = useState<LedgerEntryType>(editingEntry?.type ?? 'LEND');
  const [itemKind, setItemKind] = useState<LedgerItemKind>(editingEntry?.itemKind ?? 'MONEY');
  const [title, setTitle] = useState(editingEntry?.title ?? '');
  const [counterparty, setCounterparty] = useState(editingEntry?.counterparty ?? '');
  const [notes, setNotes] = useState(editingEntry?.notes ?? '');
  const [amountInput, setAmountInput] = useState(
    editingEntry && editingEntry.principalAmount > 0 ? String(editingEntry.principalAmount) : '',
  );
  const [currencyOverride, setCurrencyOverride] = useState(editingEntry?.currencySymbol ?? '');
  const [startDateKey, setStartDateKey] = useState(editingEntry?.startDateKey ?? todayKey);
  const [dueDateKey, setDueDateKey] = useState(
    editingEntry?.dueDateKey ?? shiftDayKey(todayKey, 30),
  );
  const [dueTimeStr, setDueTimeStr] = useState(
    editingEntry?.dueTimeMinutes != null ? minutesToTimeInput(editingEntry.dueTimeMinutes) : '',
  );
  const [status, setStatus] = useState<LedgerStatus>(editingEntry?.status ?? 'ACTIVE');
  const [returnedDateKey, setReturnedDateKey] = useState(
    editingEntry?.returnedDateKey ?? todayKey,
  );
  const [paymentCycle, setPaymentCycle] = useState<LedgerPaymentCycle>(
    editingEntry?.paymentCycle ?? 'ONE_TIME',
  );
  const [interestEnabled, setInterestEnabled] = useState<boolean>(
    editingEntry?.interestEnabled ?? false,
  );
  const [interestType, setInterestType] = useState<LedgerInterestType>(
    editingEntry?.interestType ?? 'SIMPLE',
  );
  const [interestRateInput, setInterestRateInput] = useState(
    editingEntry && editingEntry.interestRatePercent > 0
      ? String(editingEntry.interestRatePercent)
      : '',
  );
  const [interestRatePeriod, setInterestRatePeriod] = useState<LedgerInterestPeriod>(
    editingEntry?.interestRatePeriod ?? 'MONTHLY',
  );
  const [compoundFrequency, setCompoundFrequency] = useState<LedgerInterestPeriod>(
    editingEntry?.compoundFrequency ?? 'MONTHLY',
  );
  const [reminderEnabled, setReminderEnabled] = useState<boolean>(
    editingEntry?.reminderEnabled ?? true,
  );
  const [errorMsg, setErrorMsg] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        type,
        itemKind,
        title,
        counterparty,
        notes,
        amountInput,
        currencyOverride,
        startDateKey,
        dueDateKey,
        dueTimeStr,
        status,
        returnedDateKey,
        paymentCycle,
        interestEnabled,
        interestType,
        interestRateInput,
        interestRatePeriod,
        compoundFrequency,
        reminderEnabled,
      }),
    [
      type,
      itemKind,
      title,
      counterparty,
      notes,
      amountInput,
      currencyOverride,
      startDateKey,
      dueDateKey,
      dueTimeStr,
      status,
      returnedDateKey,
      paymentCycle,
      interestEnabled,
      interestType,
      interestRateInput,
      interestRatePeriod,
      compoundFrequency,
      reminderEnabled,
    ],
  );
  const [initialSnapshot] = useState(currentSnapshot);
  const isDirty = currentSnapshot !== initialSnapshot;

  const dismissGuard = useModalDismissGuard({
    isDirty,
    onClose,
    busy: isSaving,
  });

  const parsedAmount = Math.max(0, Number(amountInput) || 0);
  const parsedRate = Math.max(0, Math.min(CADENCE_LIMITS.LEDGER_RATE_MAX, Number(interestRateInput) || 0));
  const effectiveCurrency = resolveLedgerCurrencySymbol(currencyOverride, defaultCurrencySymbol);

  const previewSummary = useMemo(
    () =>
      computeLedgerInterestSchedule(
        {
          principalAmount: parsedAmount,
          startDateKey,
          dueDateKey,
          returnedDateKey: status === 'RETURNED' ? returnedDateKey : null,
          status,
          interestEnabled,
          interestType,
          interestRatePercent: parsedRate,
          interestRatePeriod,
          compoundFrequency,
        },
        todayKey,
      ),
    [
      parsedAmount,
      startDateKey,
      dueDateKey,
      status,
      returnedDateKey,
      interestEnabled,
      interestType,
      parsedRate,
      interestRatePeriod,
      compoundFrequency,
      todayKey,
    ],
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg('Enter an item or description.');
      return;
    }
    if (!startDateKey || !dueDateKey) {
      setErrorMsg('Choose both start date and deadline date.');
      return;
    }
    if (dueDateKey < startDateKey) {
      setErrorMsg('Deadline date cannot be earlier than start date.');
      return;
    }
    if (isSaving) return;

    setErrorMsg('');
    setIsSaving(true);
    const dueTimeMinutes = timeInputToMinutes(dueTimeStr);
    const dueAtMillis = computeLedgerDueAtMillis(dueDateKey, dueTimeMinutes);

    const payload: LedgerEntryInput = {
      type,
      itemKind,
      title: cleanTitle,
      counterparty: counterparty.trim(),
      notes: notes.trim(),
      principalAmount: parsedAmount,
      currencySymbol: currencyOverride.trim() || null,
      startDateKey,
      dueDateKey,
      dueTimeMinutes,
      dueAtMillis,
      returnedDateKey: status === 'RETURNED' ? (returnedDateKey || todayKey) : null,
      status,
      paymentCycle,
      interestEnabled,
      interestType,
      interestRatePercent: parsedRate,
      interestRatePeriod,
      compoundFrequency,
      reminderEnabled,
    };

    try {
      await onSave(payload, editingEntry?.id ?? null);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save record.');
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={editingEntry ? 'Edit Ledger Entry' : 'New Lending or Rental Entry'}
      onMouseDown={dismissGuard.handleBackdropMouseDown}
      onClick={dismissGuard.handleBackdropClick}
      className="fixed inset-0 z-50 bg-[#1A1D24]/40 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
          <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
            {editingEntry ? 'Edit Ledger Entry' : 'New Lending / Rental Entry'}
          </h2>
          <button
            type="button"
            onClick={dismissGuard.handleRequestClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Type & Kind */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-8 space-y-1.5">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Type</span>
              <div className="grid grid-cols-4 gap-1.5">
                {ENTRY_TYPES.map((t) => {
                  const active = type === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setType(t)}
                      className={`py-2 px-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                          : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                      }`}
                    >
                      {LEDGER_TYPE_META[t].label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sm:col-span-4 space-y-1.5">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Kind</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(['MONEY', 'ITEM'] as LedgerItemKind[]).map((k) => {
                  const active = itemKind === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setItemKind(k)}
                      className={`py-2 px-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'border-[#149E73] bg-[#DDF5EC] dark:bg-[#113F31] text-[#0A4D38] dark:text-[#C5F7E3]'
                          : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                      }`}
                    >
                      {k === 'MONEY' ? 'Money' : 'Item'}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Title & Counterparty */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                {itemKind === 'MONEY' ? 'Purpose / Title' : 'Item Name'}
              </span>
              <input
                type="text"
                required
                autoFocus
                autoCapitalize="sentences"
                value={title}
                maxLength={CADENCE_LIMITS.TITLE_MAX}
                onChange={(e) => setTitle(capitalizeLeadingLetter(e.target.value))}
                placeholder={itemKind === 'MONEY' ? 'Home deposit loan' : 'Camera lens / bike'}
                className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                {LEDGER_TYPE_META[type].counterpartyLabel}
              </span>
              <input
                type="text"
                autoCapitalize="words"
                value={counterparty}
                maxLength={CADENCE_LIMITS.LEDGER_COUNTERPARTY_MAX}
                onChange={(e) => setCounterparty(capitalizeLeadingLetter(e.target.value))}
                placeholder="Person or organization"
                className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
            </label>
          </div>

          {/* Amount, Currency override, Payment Cycle */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <label className="sm:col-span-5 block space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                {itemKind === 'MONEY' ? 'Principal Amount' : 'Value / Rent Amount (optional)'}
              </span>
              <input
                type="number"
                step="any"
                min="0"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0"
                className="w-full text-sm font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
            </label>

            <label className="sm:col-span-3 block space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Symbol
              </span>
              <input
                type="text"
                value={currencyOverride}
                maxLength={CADENCE_LIMITS.LEDGER_CURRENCY_MAX}
                onChange={(e) => setCurrencyOverride(e.target.value)}
                placeholder={defaultCurrencySymbol || 'None'}
                className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
            </label>

            <div className="sm:col-span-4 space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Payment Cycle
              </span>
              <select
                value={paymentCycle}
                onChange={(e) => setPaymentCycle(e.target.value as LedgerPaymentCycle)}
                className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              >
                {PAYMENT_CYCLES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Dates */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Start Date
              </span>
              <input
                type="date"
                required
                value={startDateKey}
                onChange={(e) => setStartDateKey(e.target.value)}
                className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Deadline Date
              </span>
              <input
                type="date"
                required
                value={dueDateKey}
                onChange={(e) => setDueDateKey(e.target.value)}
                className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Deadline Time
              </span>
              <input
                type="time"
                value={dueTimeStr}
                onChange={(e) => setDueTimeStr(e.target.value)}
                className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
              <span className="block text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                Defaults to 11:59 PM if blank
              </span>
            </label>
          </div>

          {/* Status & Return Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Status</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(['ACTIVE', 'RETURNED'] as LedgerStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatus(st)}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border cursor-pointer ${
                      status === st
                        ? st === 'RETURNED'
                          ? 'border-[#149E73] bg-[#DDF5EC] dark:bg-[#113F31] text-[#0A4D38] dark:text-[#C5F7E3]'
                          : 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                        : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                    }`}
                  >
                    {st === 'ACTIVE' ? 'Active' : 'Returned / Settled'}
                  </button>
                ))}
              </div>
            </div>

            {status === 'RETURNED' && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Date of Return
                </span>
                <input
                  type="date"
                  value={returnedDateKey}
                  onChange={(e) => setReturnedDateKey(e.target.value)}
                  className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </label>
            )}
          </div>

          {/* Interest Section */}
          <div className="border-t border-[#E7ECF3] dark:border-[#272C38] pt-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Percent className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF]" />
                <div>
                  <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                    Automatic Interest Calculation
                  </p>
                  <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                    Calculate monthly and yearly interest automatically until returned
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={interestEnabled}
                onClick={() => setInterestEnabled((v) => !v)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border whitespace-nowrap cursor-pointer ${
                  interestEnabled
                    ? 'border-[#149E73] bg-[#DDF5EC] dark:bg-[#113F31] text-[#0A4D38] dark:text-[#C5F7E3]'
                    : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                }`}
              >
                {interestEnabled ? 'On' : 'Off'}
              </button>
            </div>

            {interestEnabled && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                      Method
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['SIMPLE', 'COMPOUND'] as LedgerInterestType[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setInterestType(m)}
                          className={`py-2 rounded-xl text-xs font-semibold border cursor-pointer ${
                            interestType === m
                              ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                              : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                          }`}
                        >
                          {m === 'SIMPLE' ? 'Simple' : 'Compound'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                      Rate (%)
                    </span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      max={CADENCE_LIMITS.LEDGER_RATE_MAX}
                      value={interestRateInput}
                      onChange={(e) => setInterestRateInput(e.target.value)}
                      placeholder="e.g. 2"
                      className="w-full text-sm font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8]"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                      Rate Period
                    </span>
                    <select
                      value={interestRatePeriod}
                      onChange={(e) =>
                        setInterestRatePeriod(e.target.value as LedgerInterestPeriod)
                      }
                      className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8]"
                    >
                      <option value="MONTHLY">Per Month</option>
                      <option value="YEARLY">Per Year</option>
                    </select>
                  </label>
                </div>

                {interestType === 'COMPOUND' && (
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                      Compound Frequency:
                    </span>
                    {(['MONTHLY', 'YEARLY'] as LedgerInterestPeriod[]).map((freq) => (
                      <button
                        key={freq}
                        type="button"
                        onClick={() => setCompoundFrequency(freq)}
                        className={`px-3 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                          compoundFrequency === freq
                            ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                            : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                        }`}
                      >
                        {freq === 'MONTHLY' ? 'Monthly' : 'Yearly'}
                      </button>
                    ))}
                  </div>
                )}

                {parsedAmount > 0 && parsedRate > 0 && (
                  <div className="bg-[#F6F7FB] dark:bg-[#181B22] rounded-xl px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 tabular-nums">
                    <span className="text-[#5E6678] dark:text-[#A2ABB9]">
                      Accrued now ({previewSummary.elapsedDays}d):{' '}
                      <strong className="text-[#1A1D24] dark:text-[#F2F4F8]">
                        {formatLedgerAmount(previewSummary.accruedInterest, effectiveCurrency)}
                      </strong>
                    </span>
                    <span className="text-[#5E6678] dark:text-[#A2ABB9]">
                      Total at deadline:{' '}
                      <strong className="text-[#149E73] dark:text-[#34D399]">
                        {formatLedgerAmount(previewSummary.projectedDueTotal, effectiveCurrency)}
                      </strong>{' '}
                      (interest{' '}
                      {formatLedgerAmount(previewSummary.projectedDueInterest, effectiveCurrency)})
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 5-Stage Reminder Toggle */}
          <div className="border-t border-[#E7ECF3] dark:border-[#272C38] pt-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF]" />
              <div>
                <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  5-Stage Reminders
                </p>
                <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                  7d · 3d · 1d · 12h before + on due day (including payment cycles)
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={reminderEnabled}
              onChange={(e) => setReminderEnabled(e.target.checked)}
              className="accent-[#4772FA] w-4 h-4 cursor-pointer"
            />
          </div>

          {/* Notes */}
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Notes</span>
            <textarea
              rows={2}
              autoCapitalize="sentences"
              value={notes}
              maxLength={CADENCE_LIMITS.NOTES_MAX}
              onChange={(e) => setNotes(capitalizeLeadingLetter(e.target.value))}
              placeholder="Agreement terms, account details, or condition notes..."
              className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8]"
            />
          </label>

          {errorMsg && (
            <p className="text-xs font-medium text-[#E13B44] dark:text-[#FF6B72]">{errorMsg}</p>
          )}

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={dismissGuard.handleRequestClose}
              className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || isSaving}
              className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              {isSaving ? 'Saving...' : editingEntry ? 'Save Changes' : 'Save Entry'}
            </button>
          </div>
        </form>
      </div>

      <DiscardConfirmDialog
        open={dismissGuard.isConfirmOpen}
        onCancel={dismissGuard.cancelClose}
        onConfirm={dismissGuard.confirmDiscard}
      />
    </div>
  );
}
