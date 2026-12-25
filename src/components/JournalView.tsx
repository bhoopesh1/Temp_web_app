import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useDoubleTapList } from '../lib/useDoubleTap';
import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Lock,
  Pencil,
  Pin,
  Plus,
  Repeat,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildJournalAllotmentMonthData,
  capitalizeLeadingLetter,
  computeGeneralTaskStreak,
  computeJournalMetrics,
  countTaskSubtaskSteps,
  filterAndSortJournalEntries,
  formatDayChipLabel,
  formatDurationShort,
  formatRange,
  formatTaskCategoryDisplay,
  getDailyLogForDay,
  getSubtaskChildProgress,
  getSubtaskProgressForDay,
  getTaskJournalLogCount,
  getTodayDayKey,
  hasIncompleteSubtasksForDay,
  isChildCompletedForDay,
  isGeneralTask,
  isSubtaskCompletedForDay,
  isTaskCompletedForDay,
  parseDayKey,
  resolveEffectiveTaskPriority,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
  usesPriorityBySubtasks,
} from '../lib/cadenceLogic';
import {
  CADENCE_LIMITS,
  GUIDED_PROMPTS,
  JOURNAL_MOOD_META,
  type AimItem,
  type JournalEntryItem,
  type JournalMood,
  type LedgerEntryItem,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
  type WeeklyArchivedTask,
  type WeeklyProgressSnapshot,
} from '../types/cadence';
import type { JournalEntryInput, LedgerEntryInput } from '../lib/cadenceFirestore';
import { JournalAllotmentCalendar } from './JournalAllotmentCalendar';
import { LendingRentalsSection } from './LendingRentalsSection';
import { WeeklyProgressSection } from './WeeklyProgressSection';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

export type JournalSection = 'reflections' | 'weekly' | 'ledger';

const DAILY_PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72] font-semibold',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24] font-semibold',
  LOW: 'text-[#4772FA] dark:text-[#6C92FF] font-semibold',
};

interface JournalViewProps {
  entries: JournalEntryItem[];
  ledgerEntries: LedgerEntryItem[];
  aims?: AimItem[];
  tasks?: TaskItem[];
  blocks?: TimeBlockItem[];
  weeklySnapshots?: WeeklyProgressSnapshot[];
  defaultCurrencySymbol: string;
  prefillDayKey: string | null;
  onClearPrefillDayKey: () => void;
  externalSection: JournalSection | null;
  onClearExternalSection: () => void;
  externalOpenLedgerEntryId: string | null;
  onClearExternalOpenLedgerEntryId: () => void;
  externalSelectEntryId?: string | null;
  onClearExternalSelectEntryId?: () => void;
  onOpenMilestone?: (aimId: string, milestoneId: string) => void;
  onOpenTaskJournal?: (task: TaskItem, subtask?: SubtaskItem | null) => void;
  onOpenTaskJournalById?: (taskId: string, subtaskId?: string | null) => void;
  onOpenDayJournal?: (dayKey: string) => void;
  onCreateEntry: (input: JournalEntryInput) => Promise<void>;
  onUpdateEntry: (entryId: string, input: JournalEntryInput) => Promise<void>;
  onTogglePin: (entry: JournalEntryItem) => void;
  onDeleteEntry: (entry: JournalEntryItem) => void;
  onCreateLedgerEntry: (input: LedgerEntryInput) => Promise<void>;
  onUpdateLedgerEntry: (entryId: string, input: LedgerEntryInput) => Promise<void>;
  onMarkLedgerReturned: (entry: LedgerEntryItem, returnedDateKey: string | null) => Promise<void>;
  onDeleteLedgerEntry: (entry: LedgerEntryItem) => void;
  onRestoreArchivedTask?: (archived: WeeklyArchivedTask) => Promise<void> | void;
  onDeleteWeeklySnapshot?: (snapshotId: string) => Promise<void> | void;
  onToggleTask?: (task: TaskItem, dayKey?: string) => void;
  onToggleSubtask?: (task: TaskItem, subtaskId: string, dayKey?: string) => void;
  onToggleSubtaskChild?: (
    task: TaskItem,
    subtaskId: string,
    childId: string,
    dayKey?: string,
  ) => void;
  onSaveDailyLogNote?: (task: TaskItem, dayKey: string, note: string) => Promise<void> | void;
  onOpenTaskEditor?: (task: TaskItem) => void;
  onOpenSubtaskEditor?: (task: TaskItem, subtask: SubtaskItem) => void;
  onCreateDailyTask?: () => void;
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
  aims = [],
  tasks = [],
  blocks = [],
  weeklySnapshots = [],
  defaultCurrencySymbol,
  prefillDayKey,
  onClearPrefillDayKey,
  externalSection,
  onClearExternalSection,
  externalOpenLedgerEntryId,
  onClearExternalOpenLedgerEntryId,
  externalSelectEntryId = null,
  onClearExternalSelectEntryId,
  onOpenMilestone,
  onOpenTaskJournal,
  onOpenTaskJournalById,
  onOpenDayJournal,
  onCreateEntry,
  onUpdateEntry,
  onTogglePin,
  onDeleteEntry,
  onCreateLedgerEntry,
  onUpdateLedgerEntry,
  onMarkLedgerReturned,
  onDeleteLedgerEntry,
  onRestoreArchivedTask,
  onDeleteWeeklySnapshot,
  onToggleTask,
  onToggleSubtask,
  onToggleSubtaskChild,
  onSaveDailyLogNote,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
  onCreateDailyTask,
}: JournalViewProps) {
  const todayKey = getTodayDayKey();
  const getDoubleTap = useDoubleTapList();
  const [section, setSection] = useState<JournalSection>('reflections');
  const [selectedMood, setSelectedMood] = useState<JournalMood | null>(null);
  const [entryScope, setEntryScope] = useState<'ALL' | 'DAILY' | 'TASKS' | 'MILESTONES'>('ALL');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(null);
  const pendingSelectMatchRef = useRef<{ dayKey: string; title: string } | null>(null);
  const [expandedDailyIds, setExpandedDailyIds] = useState<Record<string, boolean>>({});
  const [dailyNoteDrafts, setDailyNoteDrafts] = useState<Record<string, string>>({});
  const [savingDailyNoteKey, setSavingDailyNoteKey] = useState<string | null>(null);
  const [allotmentDayKey, setAllotmentDayKey] = useState(todayKey);
  const [allotmentMonthKey, setAllotmentMonthKey] = useState(todayKey);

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

  useEffect(() => {
    if (!externalSelectEntryId) return;
    setSection('reflections');
    setSelectedMood(null);
    setEntryScope('ALL');
    setPinnedOnly(false);
    setSearchQuery('');
    setSelectedEntryId(externalSelectEntryId);
    onClearExternalSelectEntryId?.();
  }, [externalSelectEntryId, onClearExternalSelectEntryId]);

  const milestoneLookup = useMemo(() => {
    const map = new Map<string, { aimTitle: string; milestoneTitle: string; aimId: string; milestoneId: string }>();
    for (const aim of aims) {
      for (const ms of aim.milestones ?? []) {
        map.set(`${aim.id}::${ms.id}`, {
          aimTitle: aim.title,
          milestoneTitle: ms.title,
          aimId: aim.id,
          milestoneId: ms.id,
        });
      }
    }
    return map;
  }, [aims]);

  const taskLookup = useMemo(() => {
    const map = new Map<string, { task: TaskItem; subtask?: SubtaskItem }>();
    for (const t of tasks) {
      map.set(t.id, { task: t });
      for (const s of t.subtasks ?? []) {
        map.set(`${t.id}::${s.id}`, { task: t, subtask: s });
      }
    }
    return map;
  }, [tasks]);

  const scopeCounts = useMemo(() => {
    let dailyCount = 0;
    let taskCount = 0;
    let milestoneCount = 0;
    for (const e of entries) {
      if (e.taskId) taskCount += 1;
      else if (e.milestoneId) milestoneCount += 1;
      else dailyCount += 1;
    }
    return { dailyCount, taskCount, milestoneCount };
  }, [entries]);

  const metrics = useMemo(() => computeJournalMetrics(entries, todayKey), [entries, todayKey]);

  const filteredEntries = useMemo(() => {
    const base = filterAndSortJournalEntries(entries, selectedMood, searchQuery);
    const scoped =
      entryScope === 'TASKS'
        ? base.filter((e) => Boolean(e.taskId))
        : entryScope === 'MILESTONES'
          ? base.filter((e) => Boolean(e.milestoneId && !e.taskId))
          : entryScope === 'DAILY'
            ? base.filter((e) => !e.milestoneId && !e.taskId)
            : base;
    return pinnedOnly ? scoped.filter((e) => e.pinned) : scoped;
  }, [entries, selectedMood, searchQuery, entryScope, pinnedOnly]);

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

  const dailyTasks = useMemo(() => {
    const prioOrder: Record<TaskPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    return tasks
      .filter((t) => isGeneralTask(t))
      .sort((a, b) => {
        const aDone = isTaskCompletedForDay(a, todayKey) ? 1 : 0;
        const bDone = isTaskCompletedForDay(b, todayKey) ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        const pa = prioOrder[resolveEffectiveTaskPriority(a)];
        const pb = prioOrder[resolveEffectiveTaskPriority(b)];
        if (pa !== pb) return pa - pb;
        return a.title.localeCompare(b.title);
      });
  }, [tasks, todayKey]);

  const hasSelectedDayReflection = useMemo(
    () => entries.some((e) => e.dayKey === allotmentDayKey),
    [entries, allotmentDayKey],
  );
  const showStandaloneDailyCard =
    !hasSelectedDayReflection || !activeEntry || activeEntry.dayKey !== allotmentDayKey;

  const allotmentMonthData = useMemo(
    () =>
      buildJournalAllotmentMonthData({
        entries,
        tasks,
        blocks,
        monthAnchorKey: allotmentMonthKey,
        selectedDayKey: allotmentDayKey,
      }),
    [entries, tasks, blocks, allotmentMonthKey, allotmentDayKey],
  );

  const selectedDayAllotment = useMemo(() => {
    const dayReflections = entries.filter(
      (e) => e.dayKey === allotmentDayKey && !e.taskId && !e.milestoneId && !e.aimId,
    );
    const dayProgressLogs = entries.filter(
      (e) => e.dayKey === allotmentDayKey && Boolean(e.taskId || e.milestoneId || e.aimId),
    );
    const dayBlocks = [...blocks]
      .filter((b) => b.dayKey === allotmentDayKey)
      .sort((a, b) => a.startMinuteOfDay - b.startMinuteOfDay);
    const dayBlocksDone = dayBlocks.filter((b) => b.completed).length;
    const dayBlockMinutes = dayBlocks.reduce(
      (acc, b) => acc + Math.max(5, b.durationMinutes),
      0,
    );
    const dailyDoneCount = dailyTasks.filter((t) =>
      isTaskCompletedForDay(t, allotmentDayKey),
    ).length;
    return {
      dayReflections,
      dayProgressLogs,
      dayBlocks,
      dayBlocksDone,
      dayBlockMinutes,
      dailyDoneCount,
      dailyTotalCount: dailyTasks.length,
    };
  }, [entries, blocks, dailyTasks, allotmentDayKey]);

  const aimTitleLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of aims) map.set(a.id, a.title);
    return map;
  }, [aims]);

  async function handleSaveDailyProgress(task: TaskItem, targetDayKey: string) {
    if (!onSaveDailyLogNote) return;
    const draftKey = `${task.id}__${targetDayKey}`;
    const existing = getDailyLogForDay(task, targetDayKey)?.note ?? '';
    const nextNote = dailyNoteDrafts[draftKey] ?? existing;
    setSavingDailyNoteKey(draftKey);
    try {
      await onSaveDailyLogNote(task, targetDayKey, nextNote);
      setDailyNoteDrafts((prev) => {
        const copy = { ...prev };
        delete copy[draftKey];
        return copy;
      });
    } finally {
      setSavingDailyNoteKey((prev) => (prev === draftKey ? null : prev));
    }
  }

  function renderDailyTasksSection(targetDayKey: string, standalone = false) {
    const doneCount = dailyTasks.filter((t) => isTaskCompletedForDay(t, targetDayKey)).length;
    const isToday = targetDayKey === todayKey;
    const heading = isToday ? "Today's Daily Tasks" : `Daily Tasks · ${targetDayKey}`;

    const wrapperClass = standalone
      ? 'bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 sm:p-6 space-y-3.5'
      : 'pt-5 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-3';

    return (
      <section className={wrapperClass} aria-label={heading}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Repeat className="w-4 h-4 text-[#149E73] dark:text-[#34D399] shrink-0" />
            <h3 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] truncate">
              {heading}
            </h3>
            {dailyTasks.length > 0 && (
              <span className="font-mono tabular-nums text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                {doneCount}/{dailyTasks.length}
              </span>
            )}
          </div>

          {onCreateDailyTask && (
            <button
              type="button"
              onClick={onCreateDailyTask}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:border-[#149E73] dark:hover:border-[#34D399] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-[#149E73] dark:text-[#34D399]" />
              <span>Daily task</span>
            </button>
          )}
        </div>

        {dailyTasks.length === 0 ? (
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-4 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
              No Daily tasks yet. Add repeating routines like Daily workout or Reading to track and log them here every day.
            </p>
            {onCreateDailyTask && (
              <button
                type="button"
                onClick={onCreateDailyTask}
                className="text-xs font-semibold text-[#149E73] dark:text-[#34D399] hover:underline whitespace-nowrap cursor-pointer"
              >
                Add first Daily task
              </button>
            )}
          </div>
        ) : (
          <div
            className={
              standalone
                ? 'divide-y divide-[#E7ECF3] dark:divide-[#272C38]'
                : 'rounded-xl bg-[#F6F7FB]/85 dark:bg-[#171A22] divide-y divide-[#E7ECF3] dark:divide-[#272C38] px-3.5'
            }
          >
            {dailyTasks.map((task) => {
              const rowKey = `${targetDayKey}__${task.id}`;
              const draftKey = `${task.id}__${targetDayKey}`;
              const expanded = Boolean(expandedDailyIds[rowKey]);
              const done = isTaskCompletedForDay(task, targetDayKey);
              const effPrio = resolveEffectiveTaskPriority(task);
              const autoPrio = usesPriorityBySubtasks(task);
              const stepCounts = countTaskSubtaskSteps(task);
              const { done: subDoneCount, total: subTotalCount } = getSubtaskProgressForDay(
                task,
                targetDayKey,
              );
              const locked = !done && hasIncompleteSubtasksForDay(task, targetDayKey);
              const streak = computeGeneralTaskStreak(task, todayKey);
              const dayLog = getDailyLogForDay(task, targetDayKey);
              const savedNote = dayLog?.note ?? '';
              const draftNote = dailyNoteDrafts[draftKey] ?? savedNote;
              const isNoteDirty = draftNote.trim() !== savedNote.trim();
              const isSavingNote = savingDailyNoteKey === draftKey;
              const subtasks = task.subtasks ?? [];
              const displayCategory = formatTaskCategoryDisplay(task.category, task.taskType);

              return (
                <div key={task.id} className="py-3 space-y-2.5">
                  <div
                    onClick={() =>
                      setExpandedDailyIds((prev) => ({
                        ...prev,
                        [rowKey]: !prev[rowKey],
                      }))
                    }
                    {...getDoubleTap(
                      `jtask_${rowKey}`,
                      onOpenTaskJournal
                        ? () => onOpenTaskJournal(task, null)
                        : onOpenTaskEditor
                          ? () => onOpenTaskEditor(task)
                          : undefined,
                    )}
                    title="Double-tap to open Task Progress Journal"
                    className="flex items-start justify-between gap-3 cursor-pointer select-none group"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (locked) {
                            setExpandedDailyIds((prev) => ({ ...prev, [rowKey]: true }));
                          }
                          onToggleTask?.(task, targetDayKey);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        title={
                          locked
                            ? `Complete all subtasks first (${subDoneCount}/${subTotalCount} done)`
                            : done
                              ? `Mark "${task.title}" incomplete`
                              : `Complete "${task.title}"`
                        }
                        aria-label={`Toggle "${task.title}"`}
                        className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          done
                            ? 'bg-[#149E73] border-[#149E73] text-white'
                            : locked
                              ? 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                              : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73] dark:hover:border-[#34D399]'
                        }`}
                      >
                        {done ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : locked ? (
                          <Lock className="w-3 h-3" />
                        ) : null}
                      </button>

                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-sm font-medium break-words ${
                            done
                              ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                              : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                          }`}
                        >
                          {task.title}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                          <span className={DAILY_PRIORITY_TEXT_CLASS[effPrio]}>{effPrio}</span>
                          {autoPrio && (
                            <span className="font-mono tabular-nums opacity-80">
                              Auto · {stepCounts.total}
                            </span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{displayCategory}</span>
                          {streak > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums text-[#D97706] dark:text-[#FBBF24]">
                                {streak}d streak
                              </span>
                            </>
                          )}
                          {subTotalCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                <CheckSquare className="w-3 h-3" />
                                <span>
                                  {subDoneCount}/{subTotalCount}
                                </span>
                              </span>
                            </>
                          )}
                        </div>
                        {!expanded && savedNote && (
                          <p className="mt-1 text-xs text-[#149E73] dark:text-[#34D399] truncate">
                            {savedNote}
                          </p>
                        )}
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      {onOpenTaskJournal && (() => {
                        const tLogs = getTaskJournalLogCount(entries, task.id);
                        return (
                          <button
                            type="button"
                            onClick={() => onOpenTaskJournal(task, null)}
                            title="Open Task Progress Journal"
                            aria-label={`Open progress journal for "${task.title}"`}
                            className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#4772FA] dark:hover:text-[#6C92FF] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] transition-colors cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3" />
                            {tLogs > 0 && <span className="font-mono tabular-nums">{tLogs}</span>}
                          </button>
                        );
                      })()}
                      {onOpenTaskEditor && (
                        <button
                          type="button"
                          onClick={() => onOpenTaskEditor(task)}
                          aria-label={`Edit "${task.title}"`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDailyIds((prev) => ({
                            ...prev,
                            [rowKey]: !prev[rowKey],
                          }))
                        }
                        aria-label={expanded ? 'Collapse details' : 'Expand details'}
                        className="p-1 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] transition-colors cursor-pointer"
                      >
                        <ChevronRight
                          className={`w-3.5 h-3.5 transition-transform duration-150 ${
                            expanded ? 'rotate-90' : ''
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="cadence-expand pl-7 space-y-3"
                    >
                      {task.notes && (
                        <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] whitespace-pre-wrap break-words leading-relaxed">
                          {task.notes}
                        </p>
                      )}

                      {subtasks.length > 0 && (
                        <ul className="divide-y divide-[#E7ECF3]/80 dark:divide-[#272C38]/80">
                          {subtasks.map((sub, idx) => {
                            const subDone = isSubtaskCompletedForDay(task, sub, targetDayKey);
                            const childProg = getSubtaskChildProgress(sub, task, targetDayKey);
                            const sPrio = resolveSubtaskPriority(sub, { priority: effPrio });
                            const sCat = resolveSubtaskCategory(sub, { category: displayCategory });
                            const children = sub.children ?? [];
                            return (
                              <li key={sub.id} className="py-2 first:pt-0 space-y-1.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-start gap-2 min-w-0 flex-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onToggleSubtask?.(task, sub.id, targetDayKey)
                                      }
                                      aria-label={`Toggle subtask "${sub.title}"`}
                                      className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                        subDone
                                          ? 'bg-[#149E73] border-[#149E73] text-white'
                                          : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                                      }`}
                                    >
                                      {subDone && <Check className="w-2.5 h-2.5" />}
                                    </button>
                                    <div
                                      {...getDoubleTap(
                                        `jsub_${rowKey}_${sub.id}`,
                                        onOpenTaskJournal
                                          ? () => onOpenTaskJournal(task, sub)
                                          : onOpenSubtaskEditor
                                            ? () => onOpenSubtaskEditor(task, sub)
                                            : undefined,
                                      )}
                                      title="Double-tap to open Subtask Progress Journal"
                                      className="min-w-0 flex-1 cursor-pointer"
                                    >
                                      <p
                                        className={`text-xs font-medium break-words ${
                                          subDone
                                            ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                            : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                        }`}
                                      >
                                        <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6] mr-1">
                                          #{idx + 1}
                                        </span>
                                        {sub.title}
                                      </p>
                                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[#5E6678] dark:text-[#8E97A6]">
                                        <span className={DAILY_PRIORITY_TEXT_CLASS[sPrio]}>
                                          {sPrio}
                                        </span>
                                        <span aria-hidden="true">·</span>
                                        <span>{sCat}</span>
                                        {childProg.total > 0 && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                              {childProg.done}/{childProg.total} sub-steps
                                            </span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-0.5 shrink-0">
                                    {onOpenTaskJournal && (() => {
                                      const sLogs = getTaskJournalLogCount(entries, task.id, sub.id);
                                      return (
                                        <button
                                          type="button"
                                          onClick={() => onOpenTaskJournal(task, sub)}
                                          title="Open Subtask Progress Journal"
                                          aria-label={`Open progress journal for subtask "${sub.title}"`}
                                          className="inline-flex items-center gap-0.5 p-1 rounded text-[#5E6678] hover:text-[#4772FA] dark:hover:text-[#6C92FF] cursor-pointer"
                                        >
                                          <BookOpen className="w-3 h-3" />
                                          {sLogs > 0 && (
                                            <span className="text-[10px] font-mono tabular-nums">
                                              {sLogs}
                                            </span>
                                          )}
                                        </button>
                                      );
                                    })()}
                                    {onOpenSubtaskEditor && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenSubtaskEditor(task, sub)}
                                        aria-label={`Edit subtask "${sub.title}"`}
                                        className="p-1 rounded text-[#5E6678] hover:text-[#4772FA] dark:hover:text-[#6C92FF] shrink-0 cursor-pointer"
                                      >
                                        <Pencil className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {children.length > 0 && (
                                  <ul className="pl-6 space-y-1 border-l border-[#E7ECF3] dark:border-[#2C3240] ml-2">
                                    {children.map((ch, cIdx) => {
                                      const chDone = isChildCompletedForDay(
                                        task,
                                        sub.id,
                                        ch,
                                        targetDayKey,
                                      );
                                      return (
                                        <li key={ch.id} className="flex items-start gap-2">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              onToggleSubtaskChild?.(
                                                task,
                                                sub.id,
                                                ch.id,
                                                targetDayKey,
                                              )
                                            }
                                            aria-label={`Toggle sub-step "${ch.title}"`}
                                            className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                              chDone
                                                ? 'bg-[#149E73] border-[#149E73] text-white'
                                                : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                                            }`}
                                          >
                                            {chDone && <Check className="w-2.5 h-2.5" />}
                                          </button>
                                          <span
                                            className={`text-[11px] break-words ${
                                              chDone
                                                ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                                : 'text-[#1A1D24] dark:text-[#E5E9F0]'
                                            }`}
                                          >
                                            <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6] mr-1">
                                              #{idx + 1}.{cIdx + 1}
                                            </span>
                                            {ch.title}
                                          </span>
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

                      {onSaveDailyLogNote && (
                        <div className="space-y-1.5 pt-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <label
                              htmlFor={`daily-note-${rowKey}`}
                              className="font-medium text-[#0E7A58] dark:text-[#5EEAD4]"
                            >
                              Progress log ({targetDayKey})
                            </label>
                            <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6]">
                              {draftNote.length}/{CADENCE_LIMITS.DAILY_LOG_NOTE_MAX}
                            </span>
                          </div>
                          <textarea
                            id={`daily-note-${rowKey}`}
                            rows={2}
                            autoCapitalize="sentences"
                            maxLength={CADENCE_LIMITS.DAILY_LOG_NOTE_MAX}
                            value={draftNote}
                            onChange={(e) =>
                              setDailyNoteDrafts((prev) => ({
                                ...prev,
                                [draftKey]: capitalizeLeadingLetter(e.target.value),
                              }))
                            }
                            placeholder="Log today's work, sets/reps, notes, or progress..."
                            className="w-full text-xs bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg p-2.5 text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#5E6678]/70 dark:placeholder:text-[#8E97A6]/70 focus:border-[#149E73] focus:outline-none"
                          />
                          <div className="flex items-center justify-end gap-2">
                            {isNoteDirty && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDailyNoteDrafts((prev) => {
                                    const copy = { ...prev };
                                    delete copy[draftKey];
                                    return copy;
                                  })
                                }
                                className="px-2.5 py-1 rounded-lg text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                              >
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={!isNoteDirty || isSavingNote}
                              onClick={() => void handleSaveDailyProgress(task, targetDayKey)}
                              className="px-3 py-1 rounded-lg bg-[#149E73] hover:bg-[#118661] disabled:opacity-40 text-white text-[11px] font-semibold transition-colors cursor-pointer"
                            >
                              {isSavingNote ? 'Saving...' : 'Save Progress'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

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

  function openNewEntry(dayKeyOverride?: string) {
    const targetDay = dayKeyOverride ?? allotmentDayKey ?? todayKey;
    setEditingEntry(null);
    setFormDayKey(targetDay);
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
        dayKey: targetDay,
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
      ...(editingEntry?.aimId ? { aimId: editingEntry.aimId } : {}),
      ...(editingEntry?.milestoneId ? { milestoneId: editingEntry.milestoneId } : {}),
      ...(editingEntry?.taskId ? { taskId: editingEntry.taskId } : {}),
      ...(editingEntry?.subtaskId ? { subtaskId: editingEntry.subtaskId } : {}),
      ...(editingEntry?.progressPercent !== undefined && editingEntry?.progressPercent !== null
        ? { progressPercent: editingEntry.progressPercent }
        : {}),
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
      <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029]">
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
          onClick={() => setSection('weekly')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
            section === 'weekly'
              ? 'bg-[#4772FA] text-white'
              : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
          }`}
        >
          Weekly Progress ({weeklySnapshots.length})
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

      {section === 'weekly' ? (
        <WeeklyProgressSection
          snapshots={weeklySnapshots}
          tasks={tasks}
          blocks={blocks}
          journalEntries={entries}
          onRestoreTask={onRestoreArchivedTask}
          onDeleteSnapshot={onDeleteWeeklySnapshot}
        />
      ) : section === 'ledger' ? (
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
          <div className="inline-flex items-center p-0.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] mr-1">
            {(
              [
                { id: 'ALL', label: `All (${entries.length})` },
                { id: 'DAILY', label: `Daily (${scopeCounts.dailyCount})` },
                { id: 'TASKS', label: `Tasks (${scopeCounts.taskCount})` },
                { id: 'MILESTONES', label: `Milestones (${scopeCounts.milestoneCount})` },
              ] as const
            ).map((opt) => {
              const active = entryScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setEntryScope(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#4772FA] text-white'
                      : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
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
            onClick={() => openNewEntry()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Reflection</span>
          </button>
        </div>
      </div>

      {/* Journal Allotment Calendar Monitor + Selected-Day Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7">
          <JournalAllotmentCalendar
            data={allotmentMonthData}
            selectedDayKey={allotmentDayKey}
            todayKey={todayKey}
            onSelectDay={(dk) => {
              setAllotmentDayKey(dk);
              if (dk.slice(0, 7) !== allotmentMonthKey.slice(0, 7)) {
                setAllotmentMonthKey(`${dk.slice(0, 7)}-01`);
              }
            }}
            onChangeMonth={(nextMonth) => setAllotmentMonthKey(nextMonth)}
            onJumpToday={() => {
              setAllotmentDayKey(todayKey);
              setAllotmentMonthKey(todayKey);
            }}
            onCreateReflectionForDay={(dk) => openNewEntry(dk)}
            onOpenDayJournal={onOpenDayJournal}
          />
        </div>

        <section
          aria-label={`Allotment summary for ${allotmentDayKey}`}
          className="lg:col-span-5 bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <CalendarDays className="w-4 h-4 text-[#149E73] dark:text-[#34D399] shrink-0" />
                <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                  {allotmentDayKey === todayKey
                    ? 'Today’s Allotment'
                    : formatDayChipLabel(allotmentDayKey)}
                </h2>
              </div>
              <p className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                {allotmentDayKey} · {selectedDayAllotment.dayReflections.length} refl ·{' '}
                {selectedDayAllotment.dailyDoneCount}/{selectedDayAllotment.dailyTotalCount} daily ·{' '}
                {selectedDayAllotment.dayBlocks.length} blocks ·{' '}
                {selectedDayAllotment.dayProgressLogs.length} logs
              </p>
            </div>
            <button
              type="button"
              onClick={() => openNewEntry(allotmentDayKey)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:border-[#4772FA] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus className="w-3 h-3 text-[#4772FA] dark:text-[#6C92FF]" />
              <span>Reflect</span>
            </button>
          </div>

          <div className="space-y-3 text-xs">
            {/* Reflections */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2 h-2 rounded-full bg-[#4772FA]" />
                  Reflections
                </span>
                <span className="font-mono tabular-nums">
                  {selectedDayAllotment.dayReflections.length}
                </span>
              </div>
              {selectedDayAllotment.dayReflections.length === 0 ? (
                <p className="text-[11px] text-[#8E97A6]">No reflections logged on this day.</p>
              ) : (
                <div className="divide-y divide-[#EEF1F6] dark:divide-[#272C38] rounded-xl bg-[#F6F7FB] dark:bg-[#171A22] px-3">
                  {selectedDayAllotment.dayReflections.map((refl) => (
                    <button
                      key={refl.id}
                      type="button"
                      onClick={() => {
                        setEntryScope('ALL');
                        setSelectedMood(null);
                        setPinnedOnly(false);
                        setSearchQuery('');
                        setSelectedEntryId(refl.id);
                      }}
                      className="w-full py-2 flex items-center justify-between gap-2 text-left hover:text-[#4772FA] dark:hover:text-[#6C92FF] transition-colors cursor-pointer"
                    >
                      <span className="truncate font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                        {refl.title}
                      </span>
                      <span className={`shrink-0 text-[11px] ${JOURNAL_MOOD_META[refl.mood].toneClass}`}>
                        {JOURNAL_MOOD_META[refl.mood].label}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Time Blocks */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2 h-2 rounded-full bg-[#D97706]" />
                  Time Blocks
                </span>
                <span className="font-mono tabular-nums">
                  {selectedDayAllotment.dayBlocksDone}/{selectedDayAllotment.dayBlocks.length}
                  {selectedDayAllotment.dayBlockMinutes > 0
                    ? ` · ${formatDurationShort(selectedDayAllotment.dayBlockMinutes)}`
                    : ''}
                </span>
              </div>
              {selectedDayAllotment.dayBlocks.length === 0 ? (
                <p className="text-[11px] text-[#8E97A6]">No time blocks scheduled on this day.</p>
              ) : (
                <div className="divide-y divide-[#EEF1F6] dark:divide-[#272C38] rounded-xl bg-[#F6F7FB] dark:bg-[#171A22] px-3 max-h-36 overflow-y-auto">
                  {selectedDayAllotment.dayBlocks.map((b) => (
                    <div
                      key={b.id}
                      className="py-2 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {b.completed ? (
                          <Check className="w-3 h-3 text-[#149E73] shrink-0" />
                        ) : (
                          <Clock className="w-3 h-3 text-[#D97706] shrink-0" />
                        )}
                        <span
                          className={`truncate ${
                            b.completed
                              ? 'line-through text-[#8E97A6]'
                              : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                          }`}
                        >
                          {b.title}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[10px] text-[#5E6678] dark:text-[#A2ABB9] shrink-0 whitespace-nowrap">
                        {formatRange(b.startMinuteOfDay, b.durationMinutes)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Task / Milestone / Aim Logs */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="w-2 h-2 rounded-full bg-[#7C3AED]" />
                  Task, Milestone &amp; Aim Logs
                </span>
                <span className="font-mono tabular-nums">
                  {selectedDayAllotment.dayProgressLogs.length}
                </span>
              </div>
              {selectedDayAllotment.dayProgressLogs.length === 0 ? (
                <p className="text-[11px] text-[#8E97A6]">No progress logs recorded on this day.</p>
              ) : (
                <div className="divide-y divide-[#EEF1F6] dark:divide-[#272C38] rounded-xl bg-[#F6F7FB] dark:bg-[#171A22] px-3 max-h-36 overflow-y-auto">
                  {selectedDayAllotment.dayProgressLogs.map((log) => {
                    const taskInfo = log.taskId
                      ? log.subtaskId
                        ? taskLookup.get(`${log.taskId}::${log.subtaskId}`)
                        : taskLookup.get(log.taskId)
                      : null;
                    const msInfo =
                      log.aimId && log.milestoneId
                        ? milestoneLookup.get(`${log.aimId}::${log.milestoneId}`)
                        : null;
                    const aimTitle = log.aimId ? aimTitleLookup.get(log.aimId) : null;
                    const contextLabel = taskInfo
                      ? taskInfo.subtask
                        ? `${taskInfo.task.title} / ${taskInfo.subtask.title}`
                        : taskInfo.task.title
                      : msInfo
                        ? `${msInfo.aimTitle} / ${msInfo.milestoneTitle}`
                        : aimTitle ?? '';
                    return (
                      <div key={log.id} className="py-2 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEntryScope('ALL');
                            setSelectedMood(null);
                            setPinnedOnly(false);
                            setSearchQuery('');
                            setSelectedEntryId(log.id);
                          }}
                          className="min-w-0 text-left cursor-pointer group"
                        >
                          <p className="truncate font-medium text-[#1A1D24] dark:text-[#F2F4F8] group-hover:text-[#4772FA] dark:group-hover:text-[#6C92FF]">
                            {log.title}
                          </p>
                          {contextLabel && (
                            <p className="truncate text-[10px] text-[#5E6678] dark:text-[#A2ABB9]">
                              {contextLabel}
                              {log.progressPercent !== undefined && log.progressPercent !== null
                                ? ` · ${Math.round(log.progressPercent)}%`
                                : ''}
                            </p>
                          )}
                        </button>
                        {log.taskId && onOpenTaskJournalById ? (
                          <button
                            type="button"
                            onClick={() => onOpenTaskJournalById(log.taskId!, log.subtaskId ?? null)}
                            title="Open Task Progress Journal"
                            className="p-1 text-[#5E6678] hover:text-[#4772FA] dark:hover:text-[#6C92FF] shrink-0 cursor-pointer"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        ) : log.aimId && log.milestoneId && onOpenMilestone ? (
                          <button
                            type="button"
                            onClick={() => onOpenMilestone(log.aimId!, log.milestoneId!)}
                            title="Open Milestone"
                            className="p-1 text-[#5E6678] hover:text-[#4772FA] dark:hover:text-[#6C92FF] shrink-0 cursor-pointer"
                          >
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Daily Tasks Card synced to selected calendar day when no reflection matches that day */}
      {showStandaloneDailyCard && renderDailyTasksSection(allotmentDayKey, true)}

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
              onClick={() => openNewEntry()}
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
                    {entry.taskId ? (() => {
                      const info = entry.subtaskId
                        ? taskLookup.get(`${entry.taskId}::${entry.subtaskId}`)
                        : taskLookup.get(entry.taskId);
                      const parentOnly = taskLookup.get(entry.taskId);
                      const label = info?.subtask
                        ? `${info.task.title} · ${info.subtask.title}`
                        : parentOnly?.task.title ?? 'Task Log';
                      return (
                        <p className="text-[11px] text-[#4772FA] dark:text-[#6C92FF] truncate tabular-nums">
                          {label}
                          {typeof entry.progressPercent === 'number'
                            ? ` · ${entry.progressPercent}%`
                            : ''}
                        </p>
                      );
                    })() : entry.milestoneId ? (() => {
                      const info = entry.aimId
                        ? milestoneLookup.get(`${entry.aimId}::${entry.milestoneId}`)
                        : undefined;
                      return (
                        <p className="text-[11px] text-[#4772FA] dark:text-[#6C92FF] truncate tabular-nums">
                          {info ? `${info.aimTitle} · ${info.milestoneTitle}` : 'Milestone Log'}
                          {typeof entry.progressPercent === 'number'
                            ? ` · ${entry.progressPercent}%`
                            : ''}
                        </p>
                      );
                    })() : null}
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

                {activeEntry.taskId ? (() => {
                  const info = activeEntry.subtaskId
                    ? taskLookup.get(`${activeEntry.taskId}::${activeEntry.subtaskId}`)
                    : taskLookup.get(activeEntry.taskId);
                  const parentOnly = taskLookup.get(activeEntry.taskId);
                  const canJump = Boolean(
                    (onOpenTaskJournal && info) ||
                      (onOpenTaskJournalById && parentOnly),
                  );
                  return (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
                      <span className="font-medium text-[#4772FA] dark:text-[#6C92FF]">
                        {activeEntry.subtaskId ? 'Subtask Log' : 'Task Log'}
                      </span>
                      {parentOnly && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#1A1D24] dark:text-[#F2F4F8] font-medium">
                            {parentOnly.task.title}
                          </span>
                        </>
                      )}
                      {info?.subtask && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#1A1D24] dark:text-[#F2F4F8] font-medium">
                            {info.subtask.title}
                          </span>
                        </>
                      )}
                      {typeof activeEntry.progressPercent === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-[#149E73] dark:text-[#34D399]">
                            {activeEntry.progressPercent}% snapshot
                          </span>
                        </>
                      )}
                      {canJump && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenTaskJournal && parentOnly) {
                                onOpenTaskJournal(parentOnly.task, info?.subtask ?? null);
                              } else {
                                onOpenTaskJournalById?.(
                                  activeEntry.taskId!,
                                  activeEntry.subtaskId ?? null,
                                );
                              }
                            }}
                            className="inline-flex items-center gap-0.5 text-[#4772FA] dark:text-[#6C92FF] hover:underline font-medium cursor-pointer"
                          >
                            <span>Open {info?.subtask ? 'Subtask' : 'Task'} Journal</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })() : activeEntry.milestoneId ? (() => {
                  const info = activeEntry.aimId
                    ? milestoneLookup.get(`${activeEntry.aimId}::${activeEntry.milestoneId}`)
                    : undefined;
                  const canJump = Boolean(
                    onOpenMilestone && activeEntry.aimId && activeEntry.milestoneId && info,
                  );
                  return (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
                      <span className="font-medium text-[#4772FA] dark:text-[#6C92FF]">
                        Milestone Log
                      </span>
                      {info && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{info.aimTitle}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#1A1D24] dark:text-[#F2F4F8] font-medium">
                            {info.milestoneTitle}
                          </span>
                        </>
                      )}
                      {typeof activeEntry.progressPercent === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-semibold text-[#149E73] dark:text-[#34D399]">
                            {activeEntry.progressPercent}% snapshot
                          </span>
                        </>
                      )}
                      {canJump && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenMilestone?.(activeEntry.aimId!, activeEntry.milestoneId!)
                            }
                            className="inline-flex items-center gap-0.5 text-[#4772FA] dark:text-[#6C92FF] hover:underline font-medium cursor-pointer"
                          >
                            <span>Open Milestone</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })() : null}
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

              {/* Daily Tasks Embedded Inside Reflection Card */}
              {renderDailyTasksSection(activeEntry.dayKey, false)}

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
