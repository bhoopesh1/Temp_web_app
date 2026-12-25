import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flame,
  ListChecks,
  Pencil,
  Pin,
  Plus,
  Repeat,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildDayJournalData,
  capitalizeLeadingLetter,
  getTodayDayKey,
  hasIncompleteSubtasksForDay,
  isChildCompletedForDay,
  isSubtaskCompletedForDay,
  parseDayKey,
  resolveEffectiveTaskPriority,
  shiftDayKey,
} from '../lib/cadenceLogic';
import type { JournalEntryInput } from '../lib/cadenceFirestore';
import {
  CADENCE_LIMITS,
  GUIDED_PROMPTS,
  JOURNAL_MOOD_META,
  type AimItem,
  type JournalEntryItem,
  type JournalMood,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
} from '../types/cadence';
import { DiscardConfirmDialog } from './ModalDismissGuard';

interface DayJournalViewProps {
  dayKey: string;
  backLabel: string;
  aims: AimItem[];
  tasks: TaskItem[];
  journalEntries: JournalEntryItem[];
  onBack: () => void;
  onChangeDayKey: (nextDayKey: string) => void;
  onCreateEntry: (input: JournalEntryInput) => Promise<void>;
  onUpdateEntry: (entryId: string, input: JournalEntryInput) => Promise<void>;
  onTogglePin: (entry: JournalEntryItem) => void;
  onDeleteEntry: (entry: JournalEntryItem) => void;
  onToggleTask: (task: TaskItem, dayKey?: string) => void;
  onToggleSubtask: (task: TaskItem, subtaskId: string, dayKey?: string) => void;
  onToggleSubtaskChild?: (
    task: TaskItem,
    subtaskId: string,
    childId: string,
    dayKey?: string,
  ) => void;
  onSaveDailyLogNote: (task: TaskItem, dayKey: string, note: string) => Promise<void>;
  onOpenAim: (aim: AimItem) => void;
  onOpenMilestone: (aim: AimItem, milestone: SubtaskItem) => void;
  onOpenTaskJournal: (task: TaskItem, subtask?: SubtaskItem | null) => void;
  onOpenTaskEditor?: (task: TaskItem) => void;
}

const ALL_MOODS: JournalMood[] = [
  'RADIANT',
  'GOOD',
  'CALM',
  'REFLECTIVE',
  'TIRED',
  'STRESSED',
];

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

function formatFullDayHeading(dayKey: string): string {
  const d = parseDayKey(dayKey);
  if (!d) return dayKey;
  return d.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatEntryTime(entry: JournalEntryItem): string {
  const millis =
    (typeof entry.createdAt?.toDate === 'function' ? entry.createdAt.toDate().getTime() : null) ??
    entry.localCreatedAtMillis ??
    null;
  if (!millis) return '';
  return new Date(millis).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function DayJournalView({
  dayKey,
  backLabel,
  aims,
  tasks,
  journalEntries,
  onBack,
  onChangeDayKey,
  onCreateEntry,
  onUpdateEntry,
  onTogglePin,
  onDeleteEntry,
  onToggleTask,
  onToggleSubtask,
  onToggleSubtaskChild,
  onSaveDailyLogNote,
  onOpenAim,
  onOpenMilestone,
  onOpenTaskJournal,
  onOpenTaskEditor,
}: DayJournalViewProps) {
  const todayKey = getTodayDayKey();
  const isToday = dayKey === todayKey;

  const snapshot = useMemo(
    () => buildDayJournalData(dayKey, tasks, journalEntries, aims),
    [dayKey, tasks, journalEntries, aims],
  );

  // Inline New Reflection composer state
  const [composerForcedOpen, setComposerForcedOpen] = useState(false);
  const [composerTitle, setComposerTitle] = useState('');
  const [composerContent, setComposerContent] = useState('');
  const [composerMood, setComposerMood] = useState<JournalMood>('CALM');
  const [composerEnergy, setComposerEnergy] = useState(4);
  const [composerGratitude, setComposerGratitude] = useState('');
  const [composerPromptOpen, setComposerPromptOpen] = useState(false);
  const [composerPromptQ, setComposerPromptQ] = useState<string>(GUIDED_PROMPTS[0]);
  const [composerPromptA, setComposerPromptA] = useState('');
  const [isSavingNew, setIsSavingNew] = useState(false);

  // Inline edit state for an existing main reflection
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editMood, setEditMood] = useState<JournalMood>('CALM');
  const [editEnergy, setEditEnergy] = useState(4);
  const [editGratitude, setEditGratitude] = useState('');
  const [editPromptQ, setEditPromptQ] = useState<string>(GUIDED_PROMPTS[0]);
  const [editPromptA, setEditPromptA] = useState('');
  const [editSnapshot, setEditSnapshot] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Daily tasks expand + note draft state
  const [expandedDailyIds, setExpandedDailyIds] = useState<Record<string, boolean>>({});
  const [dailyNoteDrafts, setDailyNoteDrafts] = useState<Record<string, string>>({});
  const [savingDailyTaskId, setSavingDailyTaskId] = useState<string | null>(null);

  // Pending navigation confirmation when unsaved drafts exist
  const [pendingNavAction, setPendingNavAction] = useState<(() => void) | null>(null);

  function resetAllDrafts() {
    setComposerForcedOpen(false);
    setComposerTitle('');
    setComposerContent('');
    setComposerMood('CALM');
    setComposerEnergy(4);
    setComposerGratitude('');
    setComposerPromptOpen(false);
    setComposerPromptQ(GUIDED_PROMPTS[0]);
    setComposerPromptA('');
    setEditingEntryId(null);
    setEditSnapshot('');
    setDailyNoteDrafts({});
  }

  // Reset drafts whenever the viewed dayKey changes
  useEffect(() => {
    resetAllDrafts();
  }, [dayKey]);

  const showNewComposer = snapshot.mainReflections.length === 0 || composerForcedOpen;

  const isNewComposerDirty =
    Boolean(composerTitle.trim()) ||
    Boolean(composerContent.trim()) ||
    Boolean(composerGratitude.trim()) ||
    Boolean(composerPromptA.trim());

  const currentEditSnapshot = useMemo(
    () =>
      JSON.stringify({
        title: editTitle,
        content: editContent,
        mood: editMood,
        energy: editEnergy,
        gratitude: editGratitude,
        promptQ: editPromptQ,
        promptA: editPromptA,
      }),
    [editTitle, editContent, editMood, editEnergy, editGratitude, editPromptQ, editPromptA],
  );

  const isEditDirty = editingEntryId !== null && currentEditSnapshot !== editSnapshot;

  const hasDirtyDailyNote = useMemo(() => {
    for (const item of snapshot.dailyTasks) {
      const draft = dailyNoteDrafts[item.task.id];
      if (draft !== undefined && draft !== item.note) return true;
    }
    return false;
  }, [snapshot.dailyTasks, dailyNoteDrafts]);

  const hasUnsavedChanges = isNewComposerDirty || isEditDirty || hasDirtyDailyNote;

  function guardedNavigate(action: () => void) {
    if (hasUnsavedChanges) {
      setPendingNavAction(() => action);
      return;
    }
    action();
  }

  function startEditReflection(entry: JournalEntryItem) {
    const snap = JSON.stringify({
      title: entry.title,
      content: entry.content,
      mood: entry.mood,
      energy: entry.energyLevel,
      gratitude: entry.gratitude,
      promptQ: entry.promptQuestion || GUIDED_PROMPTS[0],
      promptA: entry.promptAnswer || '',
    });
    setEditingEntryId(entry.id);
    setEditTitle(entry.title);
    setEditContent(entry.content);
    setEditMood(entry.mood);
    setEditEnergy(entry.energyLevel);
    setEditGratitude(entry.gratitude);
    setEditPromptQ(entry.promptQuestion || GUIDED_PROMPTS[0]);
    setEditPromptA(entry.promptAnswer || '');
    setEditSnapshot(snap);
  }

  async function handleSaveNewReflection(e: FormEvent) {
    e.preventDefault();
    const title = capitalizeLeadingLetter(composerTitle.trim());
    const content = capitalizeLeadingLetter(composerContent.trim());
    if ((!title && !content) || isSavingNew) return;
    setIsSavingNew(true);
    try {
      await onCreateEntry({
        dayKey,
        title: title || `Reflection · ${dayKey}`,
        content,
        mood: composerMood,
        energyLevel: composerEnergy,
        gratitude: capitalizeLeadingLetter(composerGratitude.trim()),
        promptQuestion: composerPromptA.trim() ? composerPromptQ : '',
        promptAnswer: capitalizeLeadingLetter(composerPromptA.trim()),
        tags: [],
        pinned: false,
      });
      setComposerTitle('');
      setComposerContent('');
      setComposerGratitude('');
      setComposerPromptA('');
      setComposerPromptOpen(false);
      setComposerForcedOpen(false);
    } finally {
      setIsSavingNew(false);
    }
  }

  async function handleSaveEditReflection(e: FormEvent, original: JournalEntryItem) {
    e.preventDefault();
    const title = capitalizeLeadingLetter(editTitle.trim());
    if (!title || isSavingEdit) return;
    setIsSavingEdit(true);
    try {
      await onUpdateEntry(original.id, {
        dayKey: original.dayKey,
        title,
        content: capitalizeLeadingLetter(editContent.trim()),
        mood: editMood,
        energyLevel: editEnergy,
        gratitude: capitalizeLeadingLetter(editGratitude.trim()),
        promptQuestion: editPromptA.trim() ? editPromptQ : '',
        promptAnswer: capitalizeLeadingLetter(editPromptA.trim()),
        tags: original.tags ?? [],
        pinned: Boolean(original.pinned),
        aimId: original.aimId ?? null,
        milestoneId: original.milestoneId ?? null,
        taskId: original.taskId ?? null,
        subtaskId: original.subtaskId ?? null,
        progressPercent: original.progressPercent ?? null,
      });
      setEditingEntryId(null);
      setEditSnapshot('');
    } finally {
      setIsSavingEdit(false);
    }
  }

  async function handleSaveDailyNote(task: TaskItem) {
    const draft = dailyNoteDrafts[task.id];
    if (draft === undefined || savingDailyTaskId === task.id) return;
    setSavingDailyTaskId(task.id);
    try {
      await onSaveDailyLogNote(task, dayKey, capitalizeLeadingLetter(draft.trim()));
      setDailyNoteDrafts((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
    } finally {
      setSavingDailyTaskId(null);
    }
  }

  const totalTaskAndSubtaskLogs = snapshot.taskLogs.length + snapshot.subtaskLogs.length;

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-10">
      {/* Top Navigation & Date Header */}
      <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <button
            type="button"
            onClick={() => guardedNavigate(onBack)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] whitespace-nowrap cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to {backLabel}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              {formatFullDayHeading(dayKey)}
            </h1>
            {isToday && (
              <span className="text-xs font-semibold text-[#149E73] dark:text-[#34D399]">
                · Today
              </span>
            )}
          </div>

          <p className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
            {dayKey} · {snapshot.mainReflections.length}{' '}
            {snapshot.mainReflections.length === 1 ? 'reflection' : 'reflections'} ·{' '}
            {snapshot.aimAndMilestoneLogs.length} aim logs · {totalTaskAndSubtaskLogs}{' '}
            task/subtask logs · {snapshot.dailyDoneCount}/{snapshot.dailyTotalCount} daily
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isToday && (
            <button
              type="button"
              onClick={() => guardedNavigate(() => onChangeDayKey(todayKey))}
              className="px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:border-[#149E73] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer transition-colors"
            >
              Jump to Today
            </button>
          )}
          <button
            type="button"
            onClick={() => guardedNavigate(() => onChangeDayKey(shiftDayKey(dayKey, -1)))}
            aria-label="Previous day"
            title="Previous day"
            className="p-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => guardedNavigate(() => onChangeDayKey(shiftDayKey(dayKey, 1)))}
            aria-label="Next day"
            title="Next day"
            className="p-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main 2-Column Record */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Main Journal Reflections + Daily Tasks */}
        <div className="lg:col-span-7 space-y-5">
          {/* Main Journal Reflections */}
          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
                <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  Main Journal Reflections
                </h2>
                <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  {snapshot.mainReflections.length}
                </span>
              </div>

              {snapshot.mainReflections.length > 0 && (
                <button
                  type="button"
                  onClick={() => setComposerForcedOpen((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer transition-colors"
                >
                  {composerForcedOpen ? (
                    <>
                      <X className="w-3.5 h-3.5" />
                      <span>Close</span>
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF]" />
                      <span>Add reflection</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Existing Reflections List */}
            {snapshot.mainReflections.length > 0 && (
              <div className="space-y-3">
                {snapshot.mainReflections.map((entry) => {
                  const isEditing = editingEntryId === entry.id;
                  const timeStr = formatEntryTime(entry);

                  if (isEditing) {
                    return (
                      <form
                        key={entry.id}
                        onSubmit={(e) => void handleSaveEditReflection(e, entry)}
                        className="p-4 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#4772FA] space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[#4772FA] dark:text-[#6C92FF]">
                            Editing reflection · {entry.dayKey}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEntryId(null);
                              setEditSnapshot('');
                            }}
                            className="p-1 rounded-lg text-[#5E6678] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                            aria-label="Cancel editing reflection"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <input
                          type="text"
                          value={editTitle}
                          maxLength={CADENCE_LIMITS.TITLE_MAX}
                          onChange={(e) => setEditTitle(capitalizeLeadingLetter(e.target.value))}
                          placeholder="Reflection title..."
                          className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                        />

                        <div className="flex flex-wrap items-center gap-2">
                          {ALL_MOODS.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setEditMood(m)}
                              className={`px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                                editMood === m
                                  ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E3272] text-[#153494] dark:text-[#DCE6FF]'
                                  : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                              }`}
                            >
                              {JOURNAL_MOOD_META[m].label}
                            </button>
                          ))}
                          <span className="text-xs text-[#5E6678] dark:text-[#A2ABB9] ml-auto font-mono tabular-nums inline-flex items-center gap-1.5">
                            <span>Energy</span>
                            <select
                              value={editEnergy}
                              onChange={(e) => setEditEnergy(Number(e.target.value))}
                              aria-label="Energy level"
                              className="px-2 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
                            >
                              {[1, 2, 3, 4, 5].map((lv) => (
                                <option key={lv} value={lv}>
                                  {lv}/5
                                </option>
                              ))}
                            </select>
                          </span>
                        </div>

                        <textarea
                          rows={4}
                          value={editContent}
                          maxLength={CADENCE_LIMITS.JOURNAL_CONTENT_MAX}
                          onChange={(e) => setEditContent(capitalizeLeadingLetter(e.target.value))}
                          placeholder="Write what happened, how it felt, and what you learned..."
                          className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs leading-relaxed text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none resize-y"
                        />

                        <input
                          type="text"
                          value={editGratitude}
                          maxLength={CADENCE_LIMITS.GRATITUDE_MAX}
                          onChange={(e) => setEditGratitude(capitalizeLeadingLetter(e.target.value))}
                          placeholder="One thing you're grateful for (optional)..."
                          className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                        />

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEntryId(null);
                              setEditSnapshot('');
                            }}
                            className="px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={!editTitle.trim() || isSavingEdit}
                            className="px-3.5 py-1.5 rounded-xl bg-[#4772FA] hover:bg-[#3A61DC] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                          >
                            {isSavingEdit ? 'Saving...' : 'Save changes'}
                          </button>
                        </div>
                      </form>
                    );
                  }

                  return (
                    <article
                      key={entry.id}
                      className="p-4 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <h3 className="text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                            {entry.title}
                          </h3>
                          <p className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className={`font-sans font-semibold ${JOURNAL_MOOD_META[entry.mood].toneClass}`}>
                              {JOURNAL_MOOD_META[entry.mood].label}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>Energy {entry.energyLevel}/5</span>
                            {timeStr && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{timeStr}</span>
                              </>
                            )}
                            {entry.pinned && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#4772FA] dark:text-[#6C92FF] font-sans font-medium">
                                  Pinned
                                </span>
                              </>
                            )}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onTogglePin(entry)}
                            aria-label={entry.pinned ? `Unpin "${entry.title}"` : `Pin "${entry.title}"`}
                            title={entry.pinned ? 'Unpin' : 'Pin'}
                            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                              entry.pinned
                                ? 'text-[#4772FA] dark:text-[#6C92FF] bg-[#E7EEFF] dark:bg-[#1E3272]'
                                : 'text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E7ECF3] dark:hover:bg-[#232732]'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditReflection(entry)}
                            aria-label={`Edit "${entry.title}"`}
                            title="Edit"
                            className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEntry(entry)}
                            aria-label={`Delete "${entry.title}"`}
                            title="Delete"
                            className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] hover:text-[#E13B44] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {entry.content && (
                        <p className="text-xs leading-relaxed text-[#1A1D24] dark:text-[#E5E9F2] whitespace-pre-wrap break-words">
                          {entry.content}
                        </p>
                      )}

                      {entry.promptAnswer && (
                        <div className="pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-1 text-xs">
                          <p className="text-[#5E6678] dark:text-[#A2ABB9] font-medium">
                            {entry.promptQuestion || 'Prompt'}
                          </p>
                          <p className="text-[#1A1D24] dark:text-[#E5E9F2] whitespace-pre-wrap break-words">
                            {entry.promptAnswer}
                          </p>
                        </div>
                      )}

                      {entry.gratitude && (
                        <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] pt-1">
                          <span className="font-medium text-[#149E73] dark:text-[#34D399]">
                            Grateful for:
                          </span>{' '}
                          <span className="text-[#1A1D24] dark:text-[#E5E9F2]">{entry.gratitude}</span>
                        </p>
                      )}

                      {entry.tags && entry.tags.length > 0 && (
                        <p className="text-[11px] font-mono text-[#5E6678] dark:text-[#A2ABB9]">
                          {entry.tags.map((t) => `#${t}`).join(' · ')}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            {/* Inline Composer Pre-dated to dayKey */}
            {showNewComposer && (
              <form
                onSubmit={(e) => void handleSaveNewReflection(e)}
                className="p-4 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                      {snapshot.mainReflections.length === 0
                        ? 'No main journal entry yet — write one for this day'
                        : 'Add another reflection'}
                    </p>
                    <p className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                      Saves directly to Main Journal · {dayKey}
                    </p>
                  </div>
                </div>

                <input
                  type="text"
                  value={composerTitle}
                  maxLength={CADENCE_LIMITS.TITLE_MAX}
                  onChange={(e) => setComposerTitle(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Title (e.g., Afternoon reset, Big breakthrough)..."
                  className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-sm text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  {ALL_MOODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setComposerMood(m)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                        composerMood === m
                          ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E3272] text-[#153494] dark:text-[#DCE6FF]'
                          : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                      }`}
                    >
                      {JOURNAL_MOOD_META[m].label}
                    </button>
                  ))}

                  <label className="ml-auto inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                    <span>Energy</span>
                    <select
                      value={composerEnergy}
                      onChange={(e) => setComposerEnergy(Number(e.target.value))}
                      className="px-2 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
                    >
                      {[1, 2, 3, 4, 5].map((lv) => (
                        <option key={lv} value={lv}>
                          {lv}/5
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <textarea
                  rows={4}
                  value={composerContent}
                  maxLength={CADENCE_LIMITS.JOURNAL_CONTENT_MAX}
                  onChange={(e) => setComposerContent(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Write your thoughts for this date..."
                  className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs leading-relaxed text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none resize-y"
                />

                <input
                  type="text"
                  value={composerGratitude}
                  maxLength={CADENCE_LIMITS.GRATITUDE_MAX}
                  onChange={(e) => setComposerGratitude(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Grateful for (optional)..."
                  className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />

                {composerPromptOpen ? (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={composerPromptQ}
                        onChange={(e) => setComposerPromptQ(e.target.value)}
                        aria-label="Guided prompt"
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
                      >
                        {GUIDED_PROMPTS.map((q) => (
                          <option key={q} value={q}>
                            {q}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setComposerPromptOpen(false);
                          setComposerPromptA('');
                        }}
                        className="p-1 text-[#5E6678] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                        aria-label="Remove guided prompt"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={composerPromptA}
                      maxLength={CADENCE_LIMITS.PROMPT_A_MAX}
                      onChange={(e) => setComposerPromptA(capitalizeLeadingLetter(e.target.value))}
                      placeholder="Your answer..."
                      className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none resize-y"
                    />
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {!composerPromptOpen ? (
                    <button
                      type="button"
                      onClick={() => setComposerPromptOpen(true)}
                      className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#4772FA] dark:hover:text-[#6C92FF] cursor-pointer"
                    >
                      + Add guided prompt
                    </button>
                  ) : (
                    <span />
                  )}

                  <button
                    type="submit"
                    disabled={(!composerTitle.trim() && !composerContent.trim()) || isSavingNew}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3A61DC] dark:bg-[#6C92FF] dark:text-[#0B2066] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isSavingNew ? 'Saving...' : 'Save to Main Journal'}</span>
                  </button>
                </div>
              </form>
            )}
          </section>

          {/* Daily Tasks for This Day */}
          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Repeat className="w-4 h-4 text-[#149E73] dark:text-[#34D399]" />
                <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  Daily Tasks
                </h2>
                <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  {snapshot.dailyDoneCount}/{snapshot.dailyTotalCount}
                </span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                Scoped to {dayKey}
              </span>
            </div>

            {snapshot.dailyTasks.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                No repeating Daily tasks yet. Create a Daily task in Tasks to check it off by date here.
              </p>
            ) : (
              <ul className="space-y-3">
                {snapshot.dailyTasks.map((item) => {
                  const { task, completed, note, streak, subtaskDoneCount, subtaskTotalCount } = item;
                  const prio = resolveEffectiveTaskPriority(task);
                  const draftValue = dailyNoteDrafts[task.id] ?? note;
                  const isNoteDirty = dailyNoteDrafts[task.id] !== undefined && dailyNoteDrafts[task.id] !== note;
                  const isExpanded = Boolean(expandedDailyIds[task.id]);
                  const locked = !completed && hasIncompleteSubtasksForDay(task, dayKey);
                  const subtasks = task.subtasks ?? [];

                  return (
                    <li
                      key={task.id}
                      className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-3.5 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onToggleTask(task, dayKey)}
                            aria-label={
                              completed
                                ? `Mark "${task.title}" incomplete for ${dayKey}`
                                : `Mark "${task.title}" complete for ${dayKey}`
                            }
                            title={
                              locked
                                ? `Complete all subtasks first (${subtaskDoneCount}/${subtaskTotalCount})`
                                : undefined
                            }
                            className={`mt-0.5 w-4 h-4 rounded border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                              completed
                                ? 'bg-[#149E73] border-[#149E73] text-white'
                                : locked
                                  ? 'border-[#94A3B8] opacity-60 bg-white dark:bg-[#1C2029]'
                                  : 'border-[#149E73] bg-white dark:bg-[#1C2029]'
                            }`}
                          >
                            {completed && <Check className="w-3 h-3 stroke-[2.75]" />}
                          </button>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-semibold break-words ${
                                completed
                                  ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              {task.title}
                            </p>
                            <p className="mt-0.5 text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-x-1.5">
                              <span className={`font-sans font-semibold ${PRIORITY_TEXT_CLASS[prio]}`}>
                                {prio}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-sans">{task.category}</span>
                              {streak > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-0.5 text-[#D97706] dark:text-[#FBBF24]">
                                    <Flame className="w-3 h-3" />
                                    {streak}d
                                  </span>
                                </>
                              )}
                              {subtaskTotalCount > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {subtaskDoneCount}/{subtaskTotalCount} steps
                                  </span>
                                </>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {subtasks.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDailyIds((prev) => ({
                                  ...prev,
                                  [task.id]: !prev[task.id],
                                }))
                              }
                              aria-label={`${isExpanded ? 'Collapse' : 'Expand'} subtasks for "${task.title}"`}
                              className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] cursor-pointer"
                            >
                              <ChevronDown
                                className={`w-3.5 h-3.5 transition-transform ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenTaskJournal(task, null)}
                            title="Open task progress journal"
                            aria-label={`Open progress journal for "${task.title}"`}
                            className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] hover:text-[#4772FA] cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                          </button>
                          {onOpenTaskEditor && (
                            <button
                              type="button"
                              onClick={() => onOpenTaskEditor(task)}
                              title="Edit task"
                              aria-label={`Edit "${task.title}"`}
                              className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Expandable Daily Subtasks Scoped to dayKey */}
                      {isExpanded && subtasks.length > 0 && (
                        <ul className="pl-6 space-y-1.5 border-l border-[#D5DCE6] dark:border-[#343A48] ml-2">
                          {subtasks.map((sub) => {
                            const subDone = isSubtaskCompletedForDay(task, sub, dayKey);
                            const children = sub.children ?? [];
                            return (
                              <li key={sub.id} className="space-y-1">
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={subDone}
                                      onChange={() => onToggleSubtask(task, sub.id, dayKey)}
                                      className="w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                                    />
                                    <span
                                      className={`truncate ${
                                        subDone
                                          ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                          : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                      }`}
                                    >
                                      {sub.title}
                                    </span>
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => onOpenTaskJournal(task, sub)}
                                    title="Open subtask progress journal"
                                    className="p-1 rounded text-[#5E6678] hover:text-[#4772FA] cursor-pointer shrink-0"
                                  >
                                    <BookOpen className="w-3 h-3" />
                                  </button>
                                </div>
                                {children.length > 0 && (
                                  <ul className="pl-5 space-y-1">
                                    {children.map((ch) => {
                                      const chDone = isChildCompletedForDay(task, sub.id, ch, dayKey);
                                      return (
                                        <li key={ch.id}>
                                          <label className="flex items-center gap-2 text-[11px] cursor-pointer">
                                            <input
                                              type="checkbox"
                                              checked={chDone}
                                              disabled={!onToggleSubtaskChild}
                                              onChange={() =>
                                                onToggleSubtaskChild?.(task, sub.id, ch.id, dayKey)
                                              }
                                              className="w-3 h-3 accent-[#149E73] cursor-pointer shrink-0"
                                            />
                                            <span
                                              className={`truncate ${
                                                chDone
                                                  ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                                  : 'text-[#1A1D24] dark:text-[#E5E9F2]'
                                              }`}
                                            >
                                              {ch.title}
                                            </span>
                                          </label>
                                        </li>
                                      );
                                    })}
                                  </ul>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {/* Inline Daily Note for dayKey */}
                      <div className="flex items-start gap-2 pt-0.5">
                        <textarea
                          rows={draftValue.includes('\n') || draftValue.length > 90 ? 2 : 1}
                          value={draftValue}
                          maxLength={CADENCE_LIMITS.DAILY_LOG_NOTE_MAX}
                          onChange={(e) =>
                            setDailyNoteDrafts((prev) => ({
                              ...prev,
                              [task.id]: capitalizeLeadingLetter(e.target.value),
                            }))
                          }
                          placeholder={`Daily note for ${dayKey}...`}
                          className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#149E73] focus:outline-none resize-y"
                        />
                        {isNoteDirty && (
                          <button
                            type="button"
                            disabled={savingDailyTaskId === task.id}
                            onClick={() => void handleSaveDailyNote(task)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#149E73] hover:bg-[#0F835F] disabled:opacity-40 text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer shrink-0"
                          >
                            {savingDailyTaskId === task.id ? 'Saving...' : 'Save'}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Right Column: Aim & Milestone Logs, Task Logs, Subtask Logs */}
        <div className="lg:col-span-5 space-y-5">
          {/* Aim & Milestone Journal Logs */}
          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF]" />
              <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Aim &amp; Milestone Logs
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                {snapshot.aimAndMilestoneLogs.length}
              </span>
            </div>

            {snapshot.aimAndMilestoneLogs.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                No journal entries logged inside any Aim or Milestone on this date.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {snapshot.aimAndMilestoneLogs.map(({ entry, aim, milestone }) => (
                  <li
                    key={entry.id}
                    className="p-3.5 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-x-1.5">
                          <span className="font-medium text-[#4772FA] dark:text-[#6C92FF]">
                            {aim ? aim.title : 'Aim'}
                          </span>
                          {milestone && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{milestone.title}</span>
                            </>
                          )}
                          {typeof entry.progressPercent === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums font-semibold text-[#149E73] dark:text-[#34D399]">
                                {entry.progressPercent}%
                              </span>
                            </>
                          )}
                        </p>
                        <h3 className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                          {entry.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {aim && (
                          <button
                            type="button"
                            onClick={() =>
                              milestone ? onOpenMilestone(aim, milestone) : onOpenAim(aim)
                            }
                            title={milestone ? 'Open Milestone' : 'Open Aim'}
                            aria-label={milestone ? `Open milestone "${milestone.title}"` : `Open aim "${aim.title}"`}
                            className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#4772FA] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] cursor-pointer"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onTogglePin(entry)}
                          title={entry.pinned ? 'Unpin' : 'Pin'}
                          className={`p-1.5 rounded-lg cursor-pointer ${
                            entry.pinned
                              ? 'text-[#4772FA] dark:text-[#6C92FF]'
                              : 'text-[#5E6678] hover:bg-[#E7ECF3] dark:hover:bg-[#232732]'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(entry)}
                          title="Delete"
                          className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {entry.content && (
                      <p className="text-xs leading-relaxed text-[#1A1D24] dark:text-[#E5E9F2] whitespace-pre-wrap break-words">
                        {entry.content}
                      </p>
                    )}

                    <p className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                      <span className={`font-sans font-medium ${JOURNAL_MOOD_META[entry.mood].toneClass}`}>
                        {JOURNAL_MOOD_META[entry.mood].label}
                      </span>{' '}
                      · Energy {entry.energyLevel}/5
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Task Journal Logs */}
          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-[#7C3AED] dark:text-[#A78BFA]" />
              <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Task Journal Logs
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                {snapshot.taskLogs.length}
              </span>
            </div>

            {snapshot.taskLogs.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                No task progress logs recorded on this date.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {snapshot.taskLogs.map(({ entry, task, aim }) => (
                  <li
                    key={entry.id}
                    className="p-3.5 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-x-1.5">
                          <span className="font-medium text-[#7C3AED] dark:text-[#A78BFA]">
                            {task ? task.title : 'Deleted task'}
                          </span>
                          {aim && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{aim.title}</span>
                            </>
                          )}
                          {typeof entry.progressPercent === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums font-semibold text-[#149E73] dark:text-[#34D399]">
                                {entry.progressPercent}%
                              </span>
                            </>
                          )}
                        </p>
                        <h3 className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                          {entry.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {task && (
                          <button
                            type="button"
                            onClick={() => onOpenTaskJournal(task, null)}
                            title="Open task progress journal"
                            className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#4772FA] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] cursor-pointer"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onTogglePin(entry)}
                          title={entry.pinned ? 'Unpin' : 'Pin'}
                          className={`p-1.5 rounded-lg cursor-pointer ${
                            entry.pinned
                              ? 'text-[#4772FA] dark:text-[#6C92FF]'
                              : 'text-[#5E6678] hover:bg-[#E7ECF3] dark:hover:bg-[#232732]'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(entry)}
                          title="Delete"
                          className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {entry.content && (
                      <p className="text-xs leading-relaxed text-[#1A1D24] dark:text-[#E5E9F2] whitespace-pre-wrap break-words">
                        {entry.content}
                      </p>
                    )}

                    <p className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                      <span className={`font-sans font-medium ${JOURNAL_MOOD_META[entry.mood].toneClass}`}>
                        {JOURNAL_MOOD_META[entry.mood].label}
                      </span>{' '}
                      · Energy {entry.energyLevel}/5
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Subtask Journal Logs */}
          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8]" />
              <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Subtask Journal Logs
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                {snapshot.subtaskLogs.length}
              </span>
            </div>

            {snapshot.subtaskLogs.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                No subtask progress logs recorded on this date.
              </p>
            ) : (
              <ul className="space-y-2.5">
                {snapshot.subtaskLogs.map(({ entry, task, subtask }) => (
                  <li
                    key={entry.id}
                    className="p-3.5 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-x-1.5">
                          <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                            {subtask ? subtask.title : 'Subtask'}
                          </span>
                          {task && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[#4772FA] dark:text-[#6C92FF]">{task.title}</span>
                            </>
                          )}
                          {typeof entry.progressPercent === 'number' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums font-semibold text-[#149E73] dark:text-[#34D399]">
                                {entry.progressPercent}%
                              </span>
                            </>
                          )}
                        </p>
                        <h3 className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                          {entry.title}
                        </h3>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {task && (
                          <button
                            type="button"
                            onClick={() => onOpenTaskJournal(task, subtask)}
                            title="Open subtask progress journal"
                            className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#4772FA] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] cursor-pointer"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onTogglePin(entry)}
                          title={entry.pinned ? 'Unpin' : 'Pin'}
                          className={`p-1.5 rounded-lg cursor-pointer ${
                            entry.pinned
                              ? 'text-[#4772FA] dark:text-[#6C92FF]'
                              : 'text-[#5E6678] hover:bg-[#E7ECF3] dark:hover:bg-[#232732]'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(entry)}
                          title="Delete"
                          className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] hover:bg-[#E7ECF3] dark:hover:bg-[#232732] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {entry.content && (
                      <p className="text-xs leading-relaxed text-[#1A1D24] dark:text-[#E5E9F2] whitespace-pre-wrap break-words">
                        {entry.content}
                      </p>
                    )}

                    <p className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                      <span className={`font-sans font-medium ${JOURNAL_MOOD_META[entry.mood].toneClass}`}>
                        {JOURNAL_MOOD_META[entry.mood].label}
                      </span>{' '}
                      · Energy {entry.energyLevel}/5
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <DiscardConfirmDialog
        open={pendingNavAction !== null}
        title="Discard unsaved changes?"
        message="You have unsaved reflection or daily note edits on this day. Leaving now will discard them."
        confirmLabel="Discard & leave"
        cancelLabel="Keep editing"
        onCancel={() => setPendingNavAction(null)}
        onConfirm={() => {
          const action = pendingNavAction;
          setPendingNavAction(null);
          resetAllDrafts();
          action?.();
        }}
      />
    </div>
  );
}
