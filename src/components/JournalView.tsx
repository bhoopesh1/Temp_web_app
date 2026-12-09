import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Flame, Pencil, Pin, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import {
  computeJournalMetrics,
  filterAndSortJournalEntries,
  getTodayDayKey,
} from '../lib/cadenceLogic';
import {
  CADENCE_LIMITS,
  GUIDED_PROMPTS,
  JOURNAL_MOOD_META,
  type JournalEntryItem,
  type JournalMood,
} from '../types/cadence';
import type { JournalEntryInput } from '../lib/cadenceFirestore';

interface JournalViewProps {
  entries: JournalEntryItem[];
  prefillDayKey: string | null;
  onClearPrefillDayKey: () => void;
  onCreateEntry: (input: JournalEntryInput) => Promise<void>;
  onUpdateEntry: (entryId: string, input: JournalEntryInput) => Promise<void>;
  onTogglePin: (entry: JournalEntryItem) => void;
  onDeleteEntry: (entry: JournalEntryItem) => void;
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
  prefillDayKey,
  onClearPrefillDayKey,
  onCreateEntry,
  onUpdateEntry,
  onTogglePin,
  onDeleteEntry,
}: JournalViewProps) {
  const todayKey = getTodayDayKey();
  const [selectedMood, setSelectedMood] = useState<JournalMood | null>(null);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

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

  useEffect(() => {
    if (!prefillDayKey) return;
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
    setModalOpen(true);
    onClearPrefillDayKey();
  }, [prefillDayKey, onClearPrefillDayKey]);

  const metrics = useMemo(() => computeJournalMetrics(entries, todayKey), [entries, todayKey]);

  const filteredEntries = useMemo(() => {
    const base = filterAndSortJournalEntries(entries, selectedMood, searchQuery);
    return pinnedOnly ? base.filter((e) => e.pinned) : base;
  }, [entries, selectedMood, searchQuery, pinnedOnly]);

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
    setModalOpen(true);
  }

  function openEditEntry(entry: JournalEntryItem) {
    setEditingEntry(entry);
    setFormDayKey(entry.dayKey);
    setFormTitle(entry.title);
    setFormMood(entry.mood);
    setFormEnergy(entry.energyLevel);
    setFormGratitude(entry.gratitude);
    setFormPromptQ(entry.promptQuestion || GUIDED_PROMPTS[0]);
    setFormPromptA(entry.promptAnswer);
    setFormContent(entry.content);
    setFormTags(entry.tags);
    setFormTagInput('');
    setFormPinned(entry.pinned);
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
      } else {
        await onCreateEntry(payload);
      }
      setModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6">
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

      {/* Entries Grid */}
      {filteredEntries.length === 0 ? (
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-10 text-center space-y-3">
          <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
            No journal entries yet
          </h2>
          <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9]">
            Record your daily mood, energy level, gratitude highlights, and reflections.
          </p>
          <button
            type="button"
            onClick={openNewEntry}
            className="px-4 py-2 rounded-xl bg-[#4772FA] text-white text-xs font-semibold cursor-pointer"
          >
            Write First Entry
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredEntries.map((entry) => (
            <article
              key={entry.id}
              className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                      <span className="font-mono tabular-nums">{entry.dayKey}</span>
                      <span aria-hidden="true">·</span>
                      <span className={`font-medium ${JOURNAL_MOOD_META[entry.mood].toneClass}`}>
                        {JOURNAL_MOOD_META[entry.mood].label}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Energy {entry.energyLevel}/5</span>
                    </div>
                    <h3 className="mt-1 font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                      {entry.title}
                    </h3>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onTogglePin(entry)}
                      aria-label={entry.pinned ? 'Unpin entry' : 'Pin entry'}
                      className={`p-1.5 rounded-lg cursor-pointer ${
                        entry.pinned
                          ? 'text-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E]'
                          : 'text-[#5E6678] hover:bg-[#F6F7FB] dark:hover:bg-[#232732]'
                      }`}
                    >
                      <Pin className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditEntry(entry)}
                      aria-label={`Edit "${entry.title}"`}
                      className="p-1.5 rounded-lg text-[#5E6678] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteEntry(entry)}
                      aria-label={`Delete "${entry.title}"`}
                      className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {entry.content && (
                  <p className="text-sm text-[#1A1D24]/90 dark:text-[#F2F4F8]/90 leading-relaxed whitespace-pre-line line-clamp-4">
                    {entry.content}
                  </p>
                )}

                {entry.gratitude && (
                  <div className="text-xs text-[#5E6678] dark:text-[#A2ABB9] bg-[#F6F7FB] dark:bg-[#181B22] rounded-xl p-3">
                    <span className="font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                      Gratitude:{' '}
                    </span>
                    {entry.gratitude}
                  </div>
                )}

                {entry.promptAnswer && (
                  <div className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                    <p className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                      {entry.promptQuestion}
                    </p>
                    <p className="mt-0.5">{entry.promptAnswer}</p>
                  </div>
                )}
              </div>

              {entry.tags.length > 0 && (
                <div className="pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  {entry.tags.map((tag) => (
                    <span key={tag}>#{tag}</span>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {/* Journal Editor Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingEntry ? 'Edit Journal Entry' : 'New Journal Entry'}
          className="fixed inset-0 z-50 bg-[#1A1D24]/35 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                {editingEntry ? 'Edit Journal Entry' : 'Daily Reflection'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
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
                    value={formTitle}
                    maxLength={CADENCE_LIMITS.TITLE_MAX}
                    onChange={(e) => setFormTitle(e.target.value)}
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
                  value={formGratitude}
                  maxLength={CADENCE_LIMITS.GRATITUDE_MAX}
                  onChange={(e) => setFormGratitude(e.target.value)}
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
                  value={formPromptA}
                  maxLength={CADENCE_LIMITS.PROMPT_A_MAX}
                  onChange={(e) => setFormPromptA(e.target.value)}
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
                  value={formContent}
                  maxLength={CADENCE_LIMITS.JOURNAL_CONTENT_MAX}
                  onChange={(e) => setFormContent(e.target.value)}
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
                  onClick={() => setModalOpen(false)}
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
        </div>
      )}
    </div>
  );
}
