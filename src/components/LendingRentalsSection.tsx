import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  computeLedgerInterestSchedule,
  formatLedgerAmount,
  formatMinuteOfDay,
  getTodayDayKey,
  isLedgerEntryOverdue,
  LEDGER_TYPE_META,
  resolveLedgerCurrencySymbol,
} from '../lib/cadenceLogic';
import type { LedgerEntryItem, LedgerEntryType, LedgerItemKind, LedgerStatus } from '../types/cadence';
import type { LedgerEntryInput } from '../lib/cadenceFirestore';
import { LedgerEntryModal } from './LedgerEntryModal';

interface LendingRentalsSectionProps {
  entries: LedgerEntryItem[];
  defaultCurrencySymbol: string;
  externalOpenEntryId: string | null;
  onClearExternalOpenEntryId: () => void;
  onCreateEntry: (input: LedgerEntryInput) => Promise<void>;
  onUpdateEntry: (entryId: string, input: LedgerEntryInput) => Promise<void>;
  onMarkReturned: (entry: LedgerEntryItem, returnedDateKey: string | null) => Promise<void>;
  onDeleteEntry: (entry: LedgerEntryItem) => void;
}

export function LendingRentalsSection({
  entries,
  defaultCurrencySymbol,
  externalOpenEntryId,
  onClearExternalOpenEntryId,
  onCreateEntry,
  onUpdateEntry,
  onMarkReturned,
  onDeleteEntry,
}: LendingRentalsSectionProps) {
  const todayKey = getTodayDayKey();
  const [typeFilter, setTypeFilter] = useState<'ALL' | LedgerEntryType>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | LedgerStatus>('ALL');
  const [kindFilter, setKindFilter] = useState<'ALL' | LedgerItemKind>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [scheduleModeById, setScheduleModeById] = useState<Record<string, 'MONTHLY' | 'YEARLY'>>({});

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<LedgerEntryItem | null>(null);
  const [returningId, setReturningId] = useState<string | null>(null);
  const [returnDateInput, setReturnDateInput] = useState(todayKey);

  useEffect(() => {
    if (!externalOpenEntryId) return;
    setExpandedId(externalOpenEntryId);
    setTypeFilter('ALL');
    setStatusFilter('ALL');
    setKindFilter('ALL');
    setSearchQuery('');
    onClearExternalOpenEntryId();
  }, [externalOpenEntryId, onClearExternalOpenEntryId]);

  const summary = useMemo(() => {
    const now = Date.now();
    let totalLent = 0;
    let totalBorrowed = 0;
    let activeLeaseRent = 0;
    let totalAccruedInterest = 0;
    let overdueCount = 0;

    for (const entry of entries) {
      const interest = computeLedgerInterestSchedule(entry, todayKey);
      if (entry.status === 'ACTIVE') {
        if (entry.type === 'LEND') totalLent += entry.principalAmount;
        if (entry.type === 'BORROW') totalBorrowed += entry.principalAmount;
        if (entry.type === 'LEASE' || entry.type === 'RENT') activeLeaseRent += 1;
        if (entry.interestEnabled) totalAccruedInterest += interest.accruedInterest;
        if (isLedgerEntryOverdue(entry, now)) overdueCount += 1;
      }
    }

    return {
      totalLent,
      totalBorrowed,
      activeLeaseRent,
      totalAccruedInterest: Math.round(totalAccruedInterest * 100) / 100,
      overdueCount,
    };
  }, [entries, todayKey]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...entries]
      .filter((entry) => {
        if (typeFilter !== 'ALL' && entry.type !== typeFilter) return false;
        if (statusFilter !== 'ALL' && entry.status !== statusFilter) return false;
        if (kindFilter !== 'ALL' && entry.itemKind !== kindFilter) return false;
        if (q) {
          const match =
            entry.title.toLowerCase().includes(q) ||
            entry.counterparty.toLowerCase().includes(q) ||
            entry.notes.toLowerCase().includes(q);
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'ACTIVE' ? -1 : 1;
        return a.dueAtMillis - b.dueAtMillis;
      });
  }, [entries, typeFilter, statusFilter, kindFilter, searchQuery]);

  function openNew() {
    setEditingEntry(null);
    setModalOpen(true);
  }

  function openEdit(entry: LedgerEntryItem) {
    setEditingEntry(entry);
    setModalOpen(true);
  }

  async function handleSave(input: LedgerEntryInput, editingId: string | null) {
    if (editingId) {
      await onUpdateEntry(editingId, input);
    } else {
      await onCreateEntry(input);
    }
  }

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Total Lent</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#149E73] dark:text-[#34D399]">
            {formatLedgerAmount(summary.totalLent, defaultCurrencySymbol)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Total Borrowed</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#E13B44] dark:text-[#FF6B72]">
            {formatLedgerAmount(summary.totalBorrowed, defaultCurrencySymbol)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Active Leases / Rent</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
            {summary.activeLeaseRent}
          </p>
        </div>
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Accrued Interest</p>
          <p className="mt-1 font-display text-xl font-bold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
            {formatLedgerAmount(summary.totalAccruedInterest, defaultCurrencySymbol)}
          </p>
        </div>
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4 col-span-2 lg:col-span-1">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Overdue Due Dates</p>
          <p
            className={`mt-1 font-display text-xl font-bold tabular-nums ${
              summary.overdueCount > 0
                ? 'text-[#E13B44] dark:text-[#FF6B72]'
                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
            }`}
          >
            {summary.overdueCount}
          </p>
        </div>
      </div>

      {/* Filters & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'LEND', 'BORROW', 'LEASE', 'RENT'] as const).map((t) => {
            const active = typeFilter === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                    : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                }`}
              >
                {t === 'ALL' ? 'All' : LEDGER_TYPE_META[t].label}
              </button>
            );
          })}

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | LedgerStatus)}
            className="px-2.5 py-1.5 rounded-xl text-xs font-medium border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8]"
          >
            <option value="ALL">All Status</option>
            <option value="ACTIVE">Active</option>
            <option value="RETURNED">Returned</option>
          </select>

          <select
            aria-label="Filter by kind"
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as 'ALL' | LedgerItemKind)}
            className="px-2.5 py-1.5 rounded-xl text-xs font-medium border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8]"
          >
            <option value="ALL">Money &amp; Items</option>
            <option value="MONEY">Money</option>
            <option value="ITEM">Items</option>
          </select>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative w-48">
            <Search className="w-3.5 h-3.5 text-[#5E6678] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search ledger..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
            />
          </div>

          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Entry</span>
          </button>
        </div>
      </div>

      {/* Ledger List */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-10 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-[#E7EEFF] dark:bg-[#1E326E] text-[#4772FA] dark:text-[#6C92FF] flex items-center justify-center mx-auto">
            <Wallet className="w-5 h-5" />
          </div>
          <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
            {entries.length === 0 ? 'No lending or rental records yet' : 'No matching entries'}
          </h2>
          <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9]">
            {entries.length === 0
              ? 'Track money or items you lend, borrow, lease, or rent with optional interest schedules and reminders.'
              : 'Adjust your filters or search query to view records.'}
          </p>
          {entries.length === 0 && (
            <button
              type="button"
              onClick={openNew}
              className="px-4 py-2 rounded-xl bg-[#4772FA] text-white text-xs font-semibold cursor-pointer"
            >
              Add First Entry
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl divide-y divide-[#E7ECF3] dark:divide-[#272C38] overflow-hidden">
          {filtered.map((entry) => {
            const sym = resolveLedgerCurrencySymbol(entry.currencySymbol, defaultCurrencySymbol);
            const meta = LEDGER_TYPE_META[entry.type];
            const overdue = isLedgerEntryOverdue(entry);
            const interest = computeLedgerInterestSchedule(entry, todayKey);
            const expanded = expandedId === entry.id;
            const schedMode = scheduleModeById[entry.id] ?? 'MONTHLY';
            const schedRows =
              schedMode === 'MONTHLY' ? interest.monthlySchedule : interest.yearlySchedule;
            const dueTimeLabel = formatMinuteOfDay(entry.dueTimeMinutes ?? 1439);

            return (
              <div key={entry.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className={`font-semibold ${meta.toneClass}`}>{meta.label}</span>
                      <span aria-hidden="true" className="text-[#5E6678]">·</span>
                      <span className="text-[#5E6678] dark:text-[#A2ABB9]">
                        {entry.itemKind === 'MONEY' ? 'Money' : 'Item'}
                      </span>
                      <span aria-hidden="true" className="text-[#5E6678]">·</span>
                      <span
                        className={
                          entry.status === 'RETURNED'
                            ? 'text-[#149E73] dark:text-[#34D399] font-medium'
                            : overdue
                              ? 'text-[#E13B44] dark:text-[#FF6B72] font-semibold'
                              : 'text-[#5E6678] dark:text-[#A2ABB9]'
                        }
                      >
                        {entry.status === 'RETURNED'
                          ? `Returned ${entry.returnedDateKey ?? ''}`
                          : overdue
                            ? 'Overdue'
                            : 'Active'}
                      </span>
                      {entry.paymentCycle !== 'ONE_TIME' && (
                        <>
                          <span aria-hidden="true" className="text-[#5E6678]">·</span>
                          <span className="text-[#5E6678] dark:text-[#A2ABB9]">
                            {entry.paymentCycle === 'MONTHLY' ? 'Monthly cycle' : 'Yearly cycle'}
                          </span>
                        </>
                      )}
                    </div>

                    <h3 className="text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                      {entry.title}
                      {entry.counterparty ? (
                        <span className="font-normal text-[#5E6678] dark:text-[#A2ABB9]">
                          {' '}
                          — {entry.counterparty}
                        </span>
                      ) : null}
                    </h3>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
                      <span>Start {entry.startDateKey}</span>
                      <span aria-hidden="true">·</span>
                      <span className={overdue ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium' : ''}>
                        Due {entry.dueDateKey} ({dueTimeLabel})
                      </span>
                      {entry.reminderEnabled && entry.status === 'ACTIVE' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Reminders 7d/3d/1d/12h/Day</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Amount & Actions */}
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    {entry.principalAmount > 0 && (
                      <div className="text-right tabular-nums">
                        <p className="font-display text-base font-bold text-[#1A1D24] dark:text-[#F2F4F8]">
                          {formatLedgerAmount(
                            entry.interestEnabled ? interest.totalWithInterest : entry.principalAmount,
                            sym,
                          )}
                        </p>
                        {entry.interestEnabled && (
                          <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                            {formatLedgerAmount(entry.principalAmount, sym)} +{' '}
                            {formatLedgerAmount(interest.accruedInterest, sym)} (
                            {entry.interestType === 'COMPOUND' ? 'compound' : 'simple'}{' '}
                            {entry.interestRatePercent}%/{entry.interestRatePeriod === 'MONTHLY' ? 'mo' : 'yr'})
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-1.5">
                      {entry.interestEnabled && entry.principalAmount > 0 && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(expanded ? null : entry.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
                        >
                          <span>Schedule</span>
                          {expanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}

                      {entry.status === 'ACTIVE' ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (returningId === entry.id) {
                              setReturningId(null);
                            } else {
                              setReturnDateInput(todayKey);
                              setReturningId(entry.id);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#149E73] text-[#149E73] dark:text-[#34D399] text-xs font-medium whitespace-nowrap cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Mark Returned</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onMarkReturned(entry, null)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] whitespace-nowrap cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reopen</span>
                        </button>
                      )}

                      <button
                        type="button"
                        aria-label={`Edit "${entry.title}"`}
                        onClick={() => openEdit(entry)}
                        className="p-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        aria-label={`Delete "${entry.title}"`}
                        onClick={() => onDeleteEntry(entry)}
                        className="p-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {entry.notes && (
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] whitespace-pre-wrap">
                    {entry.notes}
                  </p>
                )}

                {/* Inline Return Date Prompt */}
                {returningId === entry.id && (
                  <div className="pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] flex flex-wrap items-center gap-2.5">
                    <span className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                      Return Date:
                    </span>
                    <input
                      type="date"
                      value={returnDateInput}
                      onChange={(e) => setReturnDateInput(e.target.value)}
                      className="text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await onMarkReturned(entry, returnDateInput || todayKey);
                        setReturningId(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#149E73] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Confirm Return
                    </button>
                    <button
                      type="button"
                      onClick={() => setReturningId(null)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs text-[#5E6678] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {/* Expandable Interest Breakdown Table */}
                {expanded && entry.interestEnabled && (
                  <div className="pt-3 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] tabular-nums">
                        Interest Schedule · {entry.interestType === 'COMPOUND' ? 'Compound' : 'Simple'} ({entry.interestRatePercent}%/{entry.interestRatePeriod === 'MONTHLY' ? 'mo' : 'yr'}
                        {entry.interestType === 'COMPOUND'
                          ? `, compounded ${entry.compoundFrequency.toLowerCase()}`
                          : ''}
                        )
                      </p>
                      <div className="flex items-center gap-1">
                        {(['MONTHLY', 'YEARLY'] as const).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() =>
                              setScheduleModeById((prev) => ({ ...prev, [entry.id]: mode }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                              schedMode === mode
                                ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                                : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                            }`}
                          >
                            {mode === 'MONTHLY' ? 'By Month' : 'By Year'}
                          </button>
                        ))}
                      </div>
                    </div>

                    {schedRows.length === 0 ? (
                      <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                        No elapsed interest periods yet.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left tabular-nums">
                          <thead>
                            <tr className="border-b border-[#E7ECF3] dark:border-[#272C38] text-[#5E6678] dark:text-[#A2ABB9]">
                              <th className="py-1.5 pr-3 font-medium">Period</th>
                              <th className="py-1.5 pr-3 font-medium">Dates</th>
                              <th className="py-1.5 pr-3 font-medium text-right">Opening</th>
                              <th className="py-1.5 pr-3 font-medium text-right">Interest</th>
                              <th className="py-1.5 font-medium text-right">Closing</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E7ECF3]/60 dark:divide-[#272C38]/60">
                            {schedRows.map((row) => (
                              <tr key={`${schedMode}_${row.index}`}>
                                <td className="py-1.5 pr-3 font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap">
                                  {row.label}
                                </td>
                                <td className="py-1.5 pr-3 font-mono text-[11px] text-[#5E6678] dark:text-[#A2ABB9] whitespace-nowrap">
                                  {row.startDateKey} → {row.endDateKey}
                                </td>
                                <td className="py-1.5 pr-3 text-right text-[#5E6678] dark:text-[#A2ABB9]">
                                  {formatLedgerAmount(row.openingBalance, sym)}
                                </td>
                                <td className="py-1.5 pr-3 text-right font-medium text-[#149E73] dark:text-[#34D399]">
                                  +{formatLedgerAmount(row.interestAmount, sym)}
                                </td>
                                <td className="py-1.5 text-right font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                                  {formatLedgerAmount(row.closingBalance, sym)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <LedgerEntryModal
          editingEntry={editingEntry}
          defaultCurrencySymbol={defaultCurrencySymbol}
          onClose={() => setModalOpen(false)}
          onSave={handleSave}
        />
      )}
    </div>
  );
}
