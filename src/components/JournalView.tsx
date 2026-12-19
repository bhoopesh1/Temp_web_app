import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Flame,
  Pencil,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  capitalizeLeadingLetter,
  computeJournalMetrics,
  filterAndSortJournalEntries,
  getTodayDayKey,
  parseDayKey,
} from '../lib/cadenceLogic';
import {
  CADENCE_LIMITS,
  GUIDED_PROMPTS,
  JOURNAL_MOOD_META,
  type JournalEntryItem,
  type JournalMood,
  type LedgerEntryItem,
} from '../types/cadence';
import type { JournalEntryInput, LedgerEntryInput } from '../lib/cadenceFirestore';
import { LendingRentalsSection } from './LendingRentalsSection';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

export type JournalSection = 'reflections' | 'ledger';

interface JournalViewProps {
  entries: JournalEntryItem[];
  ledgerEntries: LedgerEntryItem[];
  defaultCurrencySymbol: string;
  prefillDayKey: string | null;
  onClearPrefillDayKey: () => void;
  externalSection: JournalSection | null;
  onClearExternalSection: () => void;
  externalOpenLedgerEntryId: string | null;
  onClearExternalOpenLedgerEntryId: () => void;
  onCreateEntry: (input: JournalEntryInput) => Promise<void>;
  onUpdateEntry: (entryId: string, input: JournalEntryInput) => Promise<void>;
  onTogglePin: (entry: JournalEntryItem) => void;
  onDeleteEntry: (entry: JournalEntryItem) => void;
  onCreateLedgerEntry: (input: LedgerEntryInput) => Promise<void>;
  onUpdateLedgerEntry: (entryId: string, input: LedgerEntryInput) => Promise<void>;
  onMarkLedgerReturned: (entry: LedgerEntryItem, returnedDateKey: string | null) => Promise<void>;
  onDeleteLedgerEntry: (entry: LedgerEntryItem) => void;
}

const ALL_MOODS: JournalMood[] = [
  'RADIANT',
  'GOOD',
  'CALM',
  'REFLECTIVE',
  'TIRED',
  'STRESSED',
];

export function JournalView({
  entries,
  ledgerEntries,
  defaultCurrencySymbol,
  prefillDayKey,
  onClearPrefillDayKey,
  externalSection,
  onClearExternalSection,
  externalOpenLedgerEntryId,
  onClearExternalOpenLedgerEntryId,
  onCreateEntry,
  onUpdateEntry,
  onTogglePin,
  onDeleteEntry,
  onCreateLedgerEntry,
  onUpdateLedgerEntry,
  onMarkLedgerReturned,
  onDeleteLedgerEntry,
}: JournalViewProps) {
  const todayKey = getTodayDayKey();
  const [section, setSection] = useState<JournalSection>('reflections');
  const [selectedMood, setSelectedMood] = useState<JournalMood | null>(null);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const pendingSelectMatchRef = useRef<{ dayKey: string; title: string } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<JournalEntryItem | null>(null);
  const [formDayKey, setFormDayKey] = useState(todayKey);
  const [formTitle, setFormTitle] = useState('');
  const [formMood, setFormMood] = useState<JournalMood>('CALM');
  const [formEnergy, setFormEnergy] = useState(4);
  const [formGratitude, setFormGratitude] = useState('');
  const [formPromptQ, setFormPromptQ] = useState<string>(GUIDED_PROMPTS[0]);
  const [formPromptA, setFormPromptA] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formTags, setFormTags] = useState<string[]>([]);
  const [formTagInput, setFormTagInput] = useState('');
  const [formPinned, setFormPinned] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [initialModalSnapshot, setInitialModalSnapshot] = useState('');

  const buildJournalSnapshot = (vals: {
    dayKey: string;
    title: string;
    mood: JournalMood;
    energy: number;
    gratitude: string;
    promptQ: string;
    promptA: string;
    content: string;
    tags: string[];
    tagInput: string;
    pinned: boolean;
  }) => JSON.stringify(vals);

  const currentJournalSnapshot = useMemo(
    () =>
      buildJournalSnapshot({
        dayKey: formDayKey,
        title: formTitle,
        mood: formMood,
        energy: formEnergy,
        gratitude: formGratitude,
        promptQ: formPromptQ,
        promptA: formPromptA,
        content: formContent,
        tags: formTags,
        tagInput: formTagInput,
        pinned: formPinned,
      }),
    [
      formDayKey,
      formTitle,
      formMood,
      formEnergy,
      formGratitude,
      formPromptQ,
      formPromptA,
      formContent,
      formTags,
      formTagInput,
      formPinned,
    ],
  );

  const journalDismissGuard = useModalDismissGuard({
    isDirty: modalOpen && currentJournalSnapshot !== initialModalSnapshot,
    onClose: () => setModalOpen(false),
    enabled: modalOpen,
    busy: isSaving,
  });

  useEffect(() => {
    if (!prefillDayKey) return;
    setSection('reflections');
    setEditingEntry(null);
    setFormDayKey(prefillDayKey);
    setFormTitle('');
    setFormMood('CALM');
    setFormEnergy(4);
    setFormGratitude('');
    setFormPromptQ(GUIDED_PROMPTS[0]);
    setFormPromptA('');
    setFormContent('');
    setFormTags([]);
    setFormTagInput('');
    setFormPinned(false);
    setInitialModalSnapshot(
      buildJournalSnapshot({
        dayKey: prefillDayKey,
        title: '',
        mood: 'CALM',
        energy: 4,
        gratitude: '',
        promptQ: GUIDED_PROMPTS[0],
        promptA: '',
        content: '',
        tags: [],
        tagInput: '',
        pinned: false,
      }),
    );
    setModalOpen(true);
    onClearPrefillDayKey();
  }, [prefillDayKey, onClearPrefillDayKey]);

  useEffect(() => {
    if (!externalSection) return;
    setSection(externalSection);
    onClearExternalSection();
  }, [externalSection, onClearExternalSection]);

  const metrics = useMemo(() => computeJournalMetrics(entries, todayKey), [entries, todayKey]);

  const filteredEntries = useMemo(() => {
    const base = filterAndSortJournalEntries(entries, selectedMood, searchQuery);
    return pinnedOnly ? base.filter((e) => e.pinned) : base;
  }, [entries, selectedMood, searchQuery, pinnedOnly]);

  useEffect(() => {
    const pending = pendingSelectMatchRef.current;
    if (pending) {
      const created = entries.find(
        (e) => e.dayKey === pending.dayKey && e.title === pending.title,
      );
      if (created) {
        setSelectedEntryId(created.id);
        pendingSelectMatchRef.current = null;
        return;
      }
    }
    if (filteredEntries.length === 0) {
      if (selectedEntryId !== null) setSelectedEntryId(null);
      return;
    }
    if (!selectedEntryId || !filteredEntries.some((e) => e.id === selectedEntryId)) {
      setSelectedEntryId(filteredEntries[0].id);
    }
  }, [entries, filteredEntries, selectedEntryId]);

  const activePageIndex = useMemo(() => {
    if (filteredEntries.length === 0) return -1;
    const idx = selectedEntryId
      ? filteredEntries.findIndex((e) => e.id === selectedEntryId)
      : 0;
    return idx >= 0 ? idx : 0;
  }, [filteredEntries, selectedEntryId]);

  const activeEntry = activePageIndex >= 0 ? filteredEntries[activePageIndex] : null;
  const prevEntry = activePageIndex > 0 ? filteredEntries[activePageIndex - 1] : null;
  const nextEntry =
    activePageIndex >= 0 && activePageIndex < filteredEntries.length - 1
      ? filteredEntries[activePageIndex + 1]
      : null;

  function formatFullPageDate(dayKey: string): string {
    const parsed = parseDayKey(dayKey);
    if (!parsed) return dayKey;
    return parsed.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }

  function openNewEntry() {
    setEditingEntry(null);
    setFormDayKey(todayKey);
    setFormTitle('');
    setFormMood('CALM');
    setFormEnergy(4);
    setFormGratitude('');
    setFormPromptQ(GUIDED_PROMPTS[0]);
    setFormPromptA('');
    setFormContent('');
    setFormTags([]);
    setFormTagInput('');
    setFormPinned(false);
    setInitialModalSnapshot(
      buildJournalSnapshot({
        dayKey: todayKey,
        title: '',
        mood: 'CALM',
        energy: 4,
        gratitude: '',
        promptQ: GUIDED_PROMPTS[0],
        promptA: '',
        content: '',
        tags: [],
        tagInput: '',
        pinned: false,
      }),
    );
    setModalOpen(true);
  }

  function openEditEntry(entry: JournalEntryItem) {
    const promptQ = entry.promptQuestion || GUIDED_PROMPTS[0];
    setEditingEntry(entry);
    setFormDayKey(entry.dayKey);
    setFormTitle(entry.title);
    setFormMood(entry.mood);
    setFormEnergy(entry.energyLevel);
    setFormGratitude(entry.gratitude);
    setFormPromptQ(promptQ);
    setFormPromptA(entry.promptAnswer);
    setFormContent(entry.content);
    setFormTags(entry.tags);
    setFormTagInput('');
    setFormPinned(entry.pinned);
    setInitialModalSnapshot(
      buildJournalSnapshot({
        dayKey: entry.dayKey,
        title: entry.title,
        mood: entry.mood,
        energy: entry.energyLevel,
        gratitude: entry.gratitude,
        promptQ,
        promptA: entry.promptAnswer,
        content: entry.content,
        tags: entry.tags,
        tagInput: '',
        pinned: entry.pinned,
      }),
    );
    setModalOpen(true);
  }

  function handleAddTag() {
    const clean = formTagInput.trim().replace(/^#/, '').slice(0, CADENCE_LIMITS.TAG_LEN_MAX);
    if (!clean || formTags.length >= CADENCE_LIMITS.TAGS_MAX) return;
    if (!formTags.some((t) => t.toLowerCase() === clean.toLowerCase())) {
      setFormTags([...formTags, clean]);
    }
    setFormTagInput('');
  }

  function handleCyclePrompt() {
    const idx = GUIDED_PROMPTS.indexOf(formPromptQ as (typeof GUIDED_PROMPTS)[number]);
    const next = GUIDED_PROMPTS[(idx + 1) % GUIDED_PROMPTS.length];
    setFormPromptQ(next);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!formTitle.trim() || isSaving) return;
    setIsSaving(true);
    const payload: JournalEntryInput = {
      dayKey: formDayKey,
      title: formTitle.trim(),
      content: formContent,
      mood: formMood,
      energyLevel: formEnergy,
      gratitude: formGratitude,
      promptQuestion: formPromptQ,
      promptAnswer: formPromptA,
      tags: formTags,
      pinned: formPinned,
    };
    try {
      if (editingEntry) {
        await onUpdateEntry(editingEntry.id, payload);
        setSelectedEntryId(editingEntry.id);
      } else {
        pendingSelectMatchRef.current = { dayKey: payload.dayKey, title: payload.title };
        await onCreateEntry(payload);
      }
      setModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Top Section Switcher */}
      <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029]">
        <button
          type="button"
          onClick={() => setSection('reflections')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            section === 'reflections'
              ? 'bg-[#4772FA] text-white'
              : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
          }`}
        >
          Reflections ({entries.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('ledger')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            section === 'ledger'
              ? 'bg-[#4772FA] text-white'
              : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
          }`}
        >
          Lending &amp; Rentals ({ledgerEntries.length})
        </button>
      </div>

      {section === 'ledger' ? (
        <LendingRentalsSection
          entries={ledgerEntries}
          defaultCurrencySymbol={defaultCurrencySymbol}
          externalOpenEntryId={externalOpenLedgerEntryId}
          onClearExternalOpenEntryId={onClearExternalOpenLedgerEntryId}
          onCreateEntry={onCreateLedgerEntry}
          onUpdateEntry={onUpdateLedgerEntry}
          onMarkReturned={onMarkLedgerReturned}
          onDeleteEntry={onDeleteLedgerEntry}
        />
      ) : (
        <>
          {/* Metrics Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Current Streak</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8] inline-flex items-center gap-1.5">
            <span>{metrics.currentStreak}d</span>
            <Flame className="w-4 h-4 text-[#D97706]" />
          </p>
        </div>
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Longest Streak</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
            {metrics.longestStreak}d
          </p>
        </div>
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">This Week</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#149E73] dark:text-[#34D399]">
            {metrics.entriesThisWeek}
          </p>
        </div>
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Pinned Entries</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
            {metrics.pinnedCount}
          </p>
        </div>
      </div>

      {/* Filters & New Entry */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {ALL_MOODS.map((m) => {
            const active = selectedMood === m;
            return (
              <button
                key={m}
                type="button"
                onClick={() => setSelectedMood(active ? null : m)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                    : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                }`}
              >
                {JOURNAL_MOOD_META[m].label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setPinnedOnly((p) => !p)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border inline-flex items-center gap-1 cursor-pointer ${
              pinnedOnly
                ? 'border-[#149E73] bg-[#DDF5EC] dark:bg-[#113F31] text-[#0A4D38] dark:text-[#C5F7E3]'
                : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
            }`}
          >
            <Pin className="w-3 h-3" />
            <span>Pinned</span>
          </button>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative w-52">
            <Search className="w-3.5 h-3.5 text-[#5E6678] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search journal..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
            />
          </div>

          <button
            type="button"
            onClick={openNewEntry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Reflection</span>
          </button>
        </div>
      </div>

      {/* Journal Page View */}
      {filteredEntries.length === 0 ? (
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-10 text-center space-y-3">
          <div className="w-11 h-11 rounded-2xl bg-[#E7EEFF] dark:bg-[#1E326E] text-[#4772FA] dark:text-[#6C92FF] flex items-center justify-center mx-auto">
            <BookOpen className="w-5 h-5" />
          </div>
          <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
            {entries.length === 0 ? 'No journal pages yet' : 'No matching journal pages'}
          </h2>
          <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9]">
            {entries.length === 0
              ? 'Record your daily mood, energy level, gratitude highlights, and reflections.'
              : 'Try clearing your mood, pin, or search filters to view your pages.'}
          </p>
          {entries.length === 0 ? (
            <button
              type="button"
              onClick={openNewEntry}
              className="px-4 py-2 rounded-xl bg-[#4772FA] text-white text-xs font-semibold cursor-pointer"
            >
              Write First Page
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSelectedMood(null);
                setPinnedOnly(false);
                setSearchQuery('');
              }}
              className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
            >
              Clear Filters
            </button>
          )}
        </div>
      ) : activeEntry ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Page Index Sidebar */}
          <aside className="lg:col-span-4 bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E7ECF3] dark:border-[#272C38] flex items-center justify-between text-xs">
              <span className="font-semibold text-[#1A1D24] dark:text-[#F2F4F8] inline-flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF]" />
                <span>Pages</span>
              </span>
              <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                {activePageIndex + 1}/{filteredEntries.length}
              </span>
            </div>

            <div className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] max-h-[640px] overflow-y-auto">
              {filteredEntries.map((entry, idx) => {
                const isSelected = entry.id === activeEntry.id;
                const snippet = entry.content || entry.gratitude || entry.promptAnswer;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectedEntryId(entry.id)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer space-y-1 ${
                      isSelected
                        ? 'bg-[#EDF0F7] dark:bg-[#232732]'
                        : 'hover:bg-[#F6F7FB] dark:hover:bg-[#181B22]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono tabular-nums">{entry.dayKey}</span>
                        <span aria-hidden="true">·</span>
                        <span className={`font-medium ${JOURNAL_MOOD_META[entry.mood].toneClass}`}>
                          {JOURNAL_MOOD_META[entry.mood].label}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {entry.pinned && (
                          <Pin className="w-3 h-3 text-[#4772FA] dark:text-[#6C92FF]" />
                        )}
                        <span className="font-mono tabular-nums">p.{idx + 1}</span>
                      </div>
                    </div>
                    <p
                      className={`text-sm font-semibold truncate ${
                        isSelected
                          ? 'text-[#4772FA] dark:text-[#6C92FF]'
                          : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                      }`}
                    >
                      {entry.title}
                    </p>
                    {snippet && (
                      <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] truncate">
                        {snippet}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Main Single-Page Reader */}
          <article className="lg:col-span-8 bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl overflow-hidden">
            {/* Page Navigation Toolbar */}
            <div className="px-6 py-3.5 border-b border-[#E7ECF3] dark:border-[#272C38] bg-[#F6F7FB]/60 dark:bg-[#181B22]/60 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!prevEntry}
                  onClick={() => prevEntry && setSelectedEntryId(prevEntry.id)}
                  aria-label="Previous page"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  <span>Prev</span>
                </button>
                <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] px-1">
                  Page {activePageIndex + 1} of {filteredEntries.length}
                </span>
                <button
                  type="button"
                  disabled={!nextEntry}
                  onClick={() => nextEntry && setSelectedEntryId(nextEntry.id)}
                  aria-label="Next page"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] disabled:opacity-40 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onTogglePin(activeEntry)}
                  aria-label={activeEntry.pinned ? 'Unpin entry' : 'Pin entry'}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                    activeEntry.pinned
                      ? 'border-[#4772FA] text-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] dark:text-[#DCE6FF]'
                      : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                  }`}
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span>{activeEntry.pinned ? 'Pinned' : 'Pin'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEditEntry(activeEntry)}
                  aria-label={`Edit "${activeEntry.title}"`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteEntry(activeEntry)}
                  aria-label={`Delete "${activeEntry.title}"`}
                  className="p-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Full Page Body */}
            <div className="p-6 sm:p-8 space-y-6">
              <header className="space-y-2 pb-5 border-b border-[#E7ECF3] dark:border-[#272C38]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                      {formatFullPageDate(activeEntry.dayKey)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{activeEntry.dayKey}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${JOURNAL_MOOD_META[activeEntry.mood].toneClass}`}>
                      {JOURNAL_MOOD_META[activeEntry.mood].label}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums">
                      Energy {activeEntry.energyLevel}/5
                    </span>
                    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                      {[1, 2, 3, 4, 5].map((lvl) => (
                        <span
                          key={lvl}
                          className={`w-2.5 h-1.5 rounded-sm ${
                            lvl <= activeEntry.energyLevel
                              ? 'bg-[#149E73] dark:bg-[#34D399]'
                              : 'bg-[#E7ECF3] dark:bg-[#272C38]'
                          }`}
                        />
                      ))}
                    </span>
                  </div>
                </div>

                <h2 className="font-display text-2xl font-bold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                  {activeEntry.title}
                </h2>
              </header>

              {/* Full Reflection Narrative */}
              <section className="space-y-2">
                {activeEntry.content ? (
                  <p className="text-[15px] text-[#1A1D24] dark:text-[#F2F4F8] leading-relaxed whitespace-pre-wrap break-words max-w-3xl">
                    {activeEntry.content}
                  </p>
                ) : (
                  <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9] italic">
                    No main reflection body recorded for this page. Click Edit to write more.
                  </p>
                )}
              </section>

              {/* Gratitude Highlight */}
              {activeEntry.gratitude && (
                <section className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-4 space-y-1">
                  <p className="text-xs font-semibold text-[#149E73] dark:text-[#34D399]">
                    Gratitude &amp; Highlights
                  </p>
                  <p className="text-sm text-[#1A1D24] dark:text-[#F2F4F8] leading-relaxed whitespace-pre-wrap break-words">
                    {activeEntry.gratitude}
                  </p>
                </section>
              )}

              {/* Guided Prompt Q&A */}
              {activeEntry.promptAnswer && (
                <section className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-4 space-y-1.5">
                  <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                    {activeEntry.promptQuestion || 'Guided Prompt'}
                  </p>
                  <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed whitespace-pre-wrap break-words">
                    {activeEntry.promptAnswer}
                  </p>
                </section>
              )}

              {/* Tags + Bottom Page Flipper */}
              <footer className="pt-4 border-t border-[#E7ECF3] dark:border-[#272C38] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  {activeEntry.tags.length > 0 ? (
                    activeEntry.tags.map((tag) => <span key={tag}>#{tag}</span>)
                  ) : (
                    <span>No tags</span>
                  )}
                </div>

                <div className="flex items-center gap-3 text-xs">
                  {prevEntry && (
                    <button
                      type="button"
                      onClick={() => setSelectedEntryId(prevEntry.id)}
                      className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span className="truncate max-w-[140px]">{prevEntry.title}</span>
                    </button>
                  )}
                  {nextEntry && (
                    <button
                      type="button"
                      onClick={() => setSelectedEntryId(nextEntry.id)}
                      className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
                    >
                      <span className="truncate max-w-[140px]">{nextEntry.title}</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </footer>
            </div>
          </article>
        </div>
      ) : null}

      {/* Journal Editor Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingEntry ? 'Edit Journal Entry' : 'New Journal Entry'}
          onMouseDown={journalDismissGuard.handleBackdropMouseDown}
          onClick={journalDismissGuard.handleBackdropClick}
          className="fixed inset-0 z-50 bg-[#1A1D24]/35 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                {editingEntry ? 'Edit Journal Entry' : 'Daily Reflection'}
              </h2>
              <button
                type="button"
                onClick={journalDismissGuard.handleRequestClose}
                aria-label="Close journal editor"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Headline
                  </span>
                  <input
                    type="text"
                    required
                    autoFocus
                    autoCapitalize="sentences"
                    value={formTitle}
                    maxLength={CADENCE_LIMITS.TITLE_MAX}
                    onChange={(e) => setFormTitle(capitalizeLeadingLetter(e.target.value))}
                    placeholder="Quiet focus and a clear evening"
                    className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Date
                  </span>
                  <input
                    type="date"
                    required
                    value={formDayKey}
                    onChange={(e) => setFormDayKey(e.target.value)}
                    className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Mood Check-In
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ALL_MOODS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setFormMood(m)}
                        className={`py-1.5 px-2 rounded-lg text-xs font-medium border cursor-pointer ${
                          formMood === m
                            ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                            : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                        }`}
                      >
                        {JOURNAL_MOOD_META[m].label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Energy Level ({formEnergy}/5)
                  </span>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[1, 2, 3, 4, 5].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setFormEnergy(lvl)}
                        className={`py-2 rounded-lg text-xs font-mono tabular-nums font-semibold border cursor-pointer ${
                          formEnergy === lvl
                            ? 'border-[#149E73] bg-[#DDF5EC] dark:bg-[#113F31] text-[#0A4D38] dark:text-[#C5F7E3]'
                            : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Gratitude &amp; Highlights
                </span>
                <input
                  type="text"
                  autoCapitalize="sentences"
                  value={formGratitude}
                  maxLength={CADENCE_LIMITS.GRATITUDE_MAX}
                  onChange={(e) => setFormGratitude(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Morning coffee, supportive teammate..."
                  className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </label>

              <div className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    {formPromptQ}
                  </span>
                  <button
                    type="button"
                    onClick={handleCyclePrompt}
                    className="inline-flex items-center gap-1 text-xs text-[#4772FA] dark:text-[#6C92FF] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Swap prompt</span>
                  </button>
                </div>
                <textarea
                  rows={2}
                  autoCapitalize="sentences"
                  value={formPromptA}
                  maxLength={CADENCE_LIMITS.PROMPT_A_MAX}
                  onChange={(e) => setFormPromptA(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Your response..."
                  className="w-full text-sm bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Reflection
                </span>
                <textarea
                  rows={4}
                  autoCapitalize="sentences"
                  value={formContent}
                  maxLength={CADENCE_LIMITS.JOURNAL_CONTENT_MAX}
                  onChange={(e) => setFormContent(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Write freely about your day..."
                  className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                  <input
                    type="text"
                    value={formTagInput}
                    maxLength={CADENCE_LIMITS.TAG_LEN_MAX}
                    onChange={(e) => setFormTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTag();
                      }
                    }}
                    placeholder="Add tag..."
                    className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                  <button
                    type="button"
                    onClick={handleAddTag}
                    className="px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                  >
                    Add Tag
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formPinned}
                    onChange={(e) => setFormPinned(e.target.checked)}
                    className="accent-[#4772FA] w-4 h-4"
                  />
                  <span>Pin entry</span>
                </label>
              </div>

              {formTags.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  {formTags.map((t) => (
                    <span key={t} className="inline-flex items-center gap-1">
                      <span>#{t}</span>
                      <button
                        type="button"
                        onClick={() => setFormTags(formTags.filter((x) => x !== t))}
                        className="hover:text-[#E13B44] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={journalDismissGuard.handleRequestClose}
                  className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!formTitle.trim() || isSaving}
                  className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                >
                  {isSaving ? 'Saving...' : editingEntry ? 'Save Changes' : 'Save Entry'}
                </button>
              </div>
            </form>
          </div>

          <DiscardConfirmDialog
            open={journalDismissGuard.isConfirmOpen}
            onCancel={journalDismissGuard.cancelClose}
            onConfirm={journalDismissGuard.confirmDiscard}
          />
        </div>
      )}
        </>
      )}
    </div>
  );
}
