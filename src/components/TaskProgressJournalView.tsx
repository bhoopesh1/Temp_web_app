import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  FolderInput,
  Lock,
  Pencil,
  Pin,
  Plus,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  buildTaskCalendarMonthData,
  buildTaskJournalTimeline,
  capitalizeLeadingLetter,
  computeTaskJournalProgress,
  formatDayChipLabel,
  formatDueAtMillis,
  formatDurationShort,
  getDailyLogForDay,
  getSubtaskChildProgress,
  getTaskJournalLogCount,
  getTodayDayKey,
  hasIncompleteSubtasks,
  hasIncompleteSubtasksForDay,
  isChildCompletedForDay,
  isGeneralTask,
  isSubtaskCompletedForDay,
  isTaskCompletedForDay,
  resolveEffectiveTaskPriority,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
} from '../lib/cadenceLogic';
import {
  buildChildrenMap,
  buildTaskByIdMap,
  getAncestorIds,
  getTaskTreeProgress,
  type ReparentTarget,
} from '../lib/taskTreeLogic';
import { TaskProgressCalendar } from './TaskProgressCalendar';
import { DiscardConfirmDialog } from './ModalDismissGuard';
import { TaskRowActionsMenu } from './TaskRowActionsMenu';
import { NestedTaskTree } from './NestedTaskTree';
import { MoveTaskModal } from './MoveTaskModal';
import {
  BulkSelectCheckbox,
  useBulkSelect,
  useRegisterBulkVisibleIds,
} from './BulkSelectContext';
import {
  DragGripHandle,
  buildReorderMenuItems,
  useDragReorderList,
} from './DragReorder';
import {
  CADENCE_LIMITS,
  resolveJournalMoodMeta,
  type AimItem,
  type JournalEntryItem,
  type JournalMood,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import type { JournalEntryInput } from '../lib/cadenceFirestore';
import { MoodSelector } from './MoodSelector';

interface TaskProgressJournalViewProps {
  task: TaskItem;
  subtask: SubtaskItem | null;
  allTasks?: TaskItem[];
  aims: AimItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  customMoods?: string[];
  backLabel: string;
  onBack: () => void;
  onSwitchTarget: (task: TaskItem, subtask: SubtaskItem | null) => void;
  onToggleTask: (task: TaskItem, dayKey?: string) => void;
  onToggleSubtask: (task: TaskItem, subtaskId: string, dayKey?: string) => Promise<void> | void;
  onToggleSubtaskChild: (
    task: TaskItem,
    subtaskId: string,
    childId: string,
    dayKey?: string,
  ) => Promise<void> | void;
  onAddSubtask: (task: TaskItem, title: string) => Promise<void> | void;
  onCreateChildTask?: (parentTask: TaskItem, title: string) => Promise<void> | void;
  onReparentTask?: (sourceTask: TaskItem, target: ReparentTarget) => Promise<void>;
  onDeleteTask?: (task: TaskItem) => void;
  onDeleteSubtask?: (task: TaskItem, subtaskId: string) => Promise<void> | void;
  onDeleteSubtaskChild?: (
    task: TaskItem,
    subtaskId: string,
    childId: string,
  ) => Promise<void> | void;
  onOpenTaskEditor: (task: TaskItem) => void;
  onOpenSubtaskEditor: (task: TaskItem, subtask: SubtaskItem) => void;
  onScheduleTaskBlock: (task: TaskItem) => void;
  onScheduleSubtaskBlock?: (task: TaskItem, subtask: SubtaskItem) => void;
  onCreateJournalLog: (input: JournalEntryInput) => Promise<void>;
  onUpdateJournalLog: (entryId: string, input: JournalEntryInput) => Promise<void>;
  onTogglePinJournal: (entry: JournalEntryItem) => void;
  onDeleteJournalLog: (entry: JournalEntryItem) => void;
  onOpenJournalEntry: (entry: JournalEntryItem) => void;
  onSaveDailyLogNote?: (task: TaskItem, dayKey: string, note: string) => Promise<void> | void;
  onReorderTasks?: (orderedTaskIds: string[]) => Promise<void> | void;
  onReorderSubtasks?: (task: TaskItem, fromIndex: number, toIndex: number) => Promise<void> | void;
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72] font-semibold',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24] font-semibold',
  LOW: 'text-[#4772FA] dark:text-[#6C92FF] font-semibold',
};

function ProgressTrendChart({
  points,
  livePercent,
  todayKey,
  selectedDayKey,
}: {
  points: Array<{ dayKey: string; percent: number; label: string }>;
  livePercent: number;
  todayKey: string;
  selectedDayKey: string;
}) {
  const series = useMemo(() => {
    const sorted = [...points].sort((a, b) => a.dayKey.localeCompare(b.dayKey));
    const hasSelected = sorted.some((p) => p.dayKey === selectedDayKey && p.percent === livePercent);
    if (!hasSelected) {
      sorted.push({
        dayKey: selectedDayKey,
        percent: livePercent,
        label: selectedDayKey === todayKey ? 'Current progress' : 'Selected day progress',
      });
      sorted.sort((a, b) => a.dayKey.localeCompare(b.dayKey));
    }
    return sorted;
  }, [points, livePercent, todayKey, selectedDayKey]);

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 560;
  const height = 148;
  const padX = 28;
  const padY = 20;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = series.map((pt, i) => {
    const x = series.length === 1 ? padX + innerW / 2 : padX + (i / (series.length - 1)) * innerW;
    const clamped = Math.max(0, Math.min(100, pt.percent));
    const y = padY + (1 - clamped / 100) * innerH;
    return { ...pt, x, y, clamped };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} ${padY + innerH} L ${coords[0].x} ${padY + innerH} Z`
      : '';

  const active = hoveredIdx !== null ? coords[hoveredIdx] : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] inline-flex items-center gap-1.5">
          <TrendingUp className="w-3.5 h-3.5 text-[#149E73] dark:text-[#34D399]" />
          <span>Progress Trajectory</span>
        </span>
        {active ? (
          <span className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] truncate max-w-[300px]">
            {active.dayKey} · {active.clamped}% · {active.label}
          </span>
        ) : (
          <span className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
            {points.length} {points.length === 1 ? 'snapshot' : 'snapshots'} · live {livePercent}%
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-36 overflow-visible"
        role="img"
        aria-label="Task progress trend over time"
      >
        {[0, 50, 100].map((tick) => {
          const y = padY + (1 - tick / 100) * innerH;
          return (
            <g key={tick}>
              <line
                x1={padX}
                x2={width - padX}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeDasharray="3 4"
                className="text-[#E7ECF3] dark:text-[#272C38]"
              />
              <text
                x={padX - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-[#5E6678] dark:fill-[#8E97A6] text-[9px] font-mono"
              >
                {tick}%
              </text>
            </g>
          );
        })}

        {areaPath && (
          <path d={areaPath} className="fill-[#149E73]/10 dark:fill-[#34D399]/10" />
        )}

        {coords.length > 1 && (
          <path
            d={linePath}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-[#149E73] dark:stroke-[#34D399]"
          />
        )}

        {coords.map((c, i) => {
          const isSelectedPoint = c.dayKey === selectedDayKey;
          return (
            <g
              key={`${c.dayKey}-${i}`}
              onMouseEnter={() => setHoveredIdx(i)}
              onMouseLeave={() => setHoveredIdx(null)}
              className="cursor-pointer"
            >
              <circle cx={c.x} cy={c.y} r={10} fill="transparent" />
              <circle
                cx={c.x}
                cy={c.y}
                r={hoveredIdx === i ? 5.5 : isSelectedPoint ? 5 : 3.5}
                className={
                  isSelectedPoint
                    ? 'fill-[#149E73] dark:fill-[#10B981] stroke-white dark:stroke-[#1C2029]'
                    : i === coords.length - 1
                      ? 'fill-[#4772FA] dark:fill-[#6C92FF] stroke-white dark:stroke-[#1C2029]'
                      : 'fill-[#4772FA]/75 dark:fill-[#6C92FF]/75 stroke-white dark:stroke-[#1C2029]'
                }
                strokeWidth={isSelectedPoint ? 2 : 1.5}
              />
            </g>
          );
        })}

        {coords.length > 0 && (
          <>
            <text
              x={coords[0].x}
              y={height - 2}
              textAnchor={coords.length === 1 ? 'middle' : 'start'}
              className="fill-[#5E6678] dark:fill-[#8E97A6] text-[9px] font-mono"
            >
              {coords[0].dayKey.slice(5)}
            </text>
            {coords.length > 1 && (
              <text
                x={coords[coords.length - 1].x}
                y={height - 2}
                textAnchor="end"
                className="fill-[#5E6678] dark:fill-[#8E97A6] text-[9px] font-mono"
              >
                {coords[coords.length - 1].dayKey.slice(5)}
              </text>
            )}
          </>
        )}
      </svg>

      {points.length === 0 && (
        <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
          Save your first progress journal entry below to start plotting snapshots over time.
        </p>
      )}
    </div>
  );
}

export function TaskProgressJournalView({
  task,
  subtask,
  allTasks = [],
  aims,
  blocks,
  journalEntries,
  customMoods = [],
  backLabel,
  onBack,
  onSwitchTarget,
  onToggleTask,
  onToggleSubtask,
  onToggleSubtaskChild,
  onAddSubtask,
  onCreateChildTask,
  onReparentTask,
  onDeleteTask,
  onDeleteSubtask,
  onDeleteSubtaskChild,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
  onScheduleTaskBlock,
  onScheduleSubtaskBlock,
  onCreateJournalLog,
  onUpdateJournalLog,
  onTogglePinJournal,
  onDeleteJournalLog,
  onOpenJournalEntry,
  onSaveDailyLogNote,
  onReorderTasks,
  onReorderSubtasks,
}: TaskProgressJournalViewProps) {
  const todayKey = getTodayDayKey();
  const daily = isGeneralTask(task);
  const {
    session: bulkSession,
    isScopeActive: isBulkScopeActive,
    isSelected: isBulkSelected,
    toggleItem: toggleBulkItem,
  } = useBulkSelect();
  const taskListForTree = useMemo(
    () => (allTasks.length > 0 ? allTasks : [task]),
    [allTasks, task],
  );
  const taskById = useMemo(() => buildTaskByIdMap(taskListForTree), [taskListForTree]);
  const childrenMap = useMemo(() => buildChildrenMap(taskListForTree), [taskListForTree]);
  const ancestors = useMemo(() => {
    const ids = getAncestorIds(task, taskById).reverse();
    return ids.map((id) => taskById.get(id)).filter((t): t is TaskItem => Boolean(t));
  }, [task, taskById]);
  const immediateParent = ancestors.length > 0 ? ancestors[ancestors.length - 1] : null;
  const treeProg = useMemo(() => getTaskTreeProgress(task, childrenMap), [task, childrenMap]);
  const journalCountByTaskId = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of journalEntries) {
      if (!entry.taskId) continue;
      map.set(entry.taskId, (map.get(entry.taskId) ?? 0) + 1);
    }
    return map;
  }, [journalEntries]);
  const blocksCountByTaskId = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of blocks) {
      if (!b.linkedTaskId) continue;
      map.set(b.linkedTaskId, (map.get(b.linkedTaskId) ?? 0) + 1);
    }
    return map;
  }, [blocks]);
  const effectivePriority = resolveEffectiveTaskPriority(task);
  const linkedAim = useMemo(
    () => (task.aimId ? aims.find((a) => a.id === task.aimId) ?? null : null),
    [aims, task.aimId],
  );
  const linkedMilestone = useMemo(
    () =>
      linkedAim && task.milestoneId
        ? (linkedAim.milestones ?? []).find((m) => m.id === task.milestoneId) ?? null
        : null,
    [linkedAim, task.milestoneId],
  );

  // Active selected day & visible month for the per-task calendar
  const [selectedDayKey, setSelectedDayKey] = useState(todayKey);
  const [calendarMonthKey, setCalendarMonthKey] = useState(todayKey);
  const [timelineScope, setTimelineScope] = useState<'all' | 'day'>('all');
  const [dailyNoteDraft, setDailyNoteDraft] = useState('');
  const [savingDailyNote, setSavingDailyNote] = useState(false);

  // Reset selected day & edit state when switching between tasks/subtasks
  useEffect(() => {
    setSelectedDayKey(todayKey);
    setCalendarMonthKey(todayKey);
    setTimelineScope('all');
    setEditingEntry(null);
    setLogDayKey(todayKey);
  }, [task.id, subtask?.id, todayKey]);

  const activeDailyLog = useMemo(
    () => (daily ? getDailyLogForDay(task, selectedDayKey) : null),
    [daily, task, selectedDayKey],
  );

  useEffect(() => {
    if (daily) {
      setDailyNoteDraft(activeDailyLog?.note ?? '');
    } else {
      setDailyNoteDraft('');
    }
  }, [daily, task.id, selectedDayKey, activeDailyLog?.note]);

  const metrics = useMemo(
    () =>
      computeTaskJournalProgress(
        task,
        subtask,
        blocks,
        journalEntries,
        Date.now(),
        selectedDayKey,
      ),
    [task, subtask, blocks, journalEntries, selectedDayKey],
  );

  const directChildren = useMemo(
    () => (subtask ? [] : (childrenMap.get(task.id) ?? [])),
    [subtask, childrenMap, task.id],
  );
  const directDoneCount = useMemo(() => {
    if (subtask || directChildren.length === 0) return 0;
    return directChildren.filter((ch) =>
      daily ? isTaskCompletedForDay(ch, selectedDayKey) : ch.completed,
    ).length;
  }, [subtask, directChildren, daily, selectedDayKey]);
  const combinedDone = subtask ? metrics.doneSteps : metrics.doneSteps + directDoneCount;
  const combinedTotal = subtask ? metrics.totalSteps : metrics.totalSteps + directChildren.length;
  const effectiveProgressPercent = useMemo(() => {
    if (subtask || directChildren.length === 0) return metrics.progressPercent;
    if (metrics.isCompleted) return 100;
    return combinedTotal > 0 ? Math.round((combinedDone / combinedTotal) * 100) : 0;
  }, [subtask, directChildren.length, metrics.progressPercent, metrics.isCompleted, combinedDone, combinedTotal]);

  const calendarData = useMemo(
    () =>
      buildTaskCalendarMonthData({
        task,
        subtask,
        blocks,
        journalEntries,
        monthAnchorKey: calendarMonthKey,
        selectedDayKey,
      }),
    [task, subtask, blocks, journalEntries, calendarMonthKey, selectedDayKey],
  );

  const selectedDayBlockMinutes = useMemo(() => {
    let total = 0;
    for (const b of blocks) {
      if (b.linkedTaskId !== task.id) continue;
      if (subtask && b.linkedSubtaskId !== subtask.id) continue;
      if (b.dayKey !== selectedDayKey) continue;
      total += Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
    }
    return total;
  }, [blocks, task.id, subtask, selectedDayKey]);

  const timeline = useMemo(
    () => buildTaskJournalTimeline(task, subtask, journalEntries),
    [task, subtask, journalEntries],
  );

  const selectedDayEventsCount = useMemo(
    () => timeline.filter((ev) => ev.dayKey === selectedDayKey).length,
    [timeline, selectedDayKey],
  );

  const visibleTimeline = useMemo(
    () =>
      timelineScope === 'day'
        ? timeline.filter((ev) => ev.dayKey === selectedDayKey)
        : timeline,
    [timeline, timelineScope, selectedDayKey],
  );

  const trendPoints = useMemo(() => {
    const pts: Array<{ dayKey: string; percent: number; label: string }> = [];
    for (const j of journalEntries) {
      if (j.taskId !== task.id) continue;
      if (subtask) {
        if (j.subtaskId !== subtask.id) continue;
      } else if (j.subtaskId) {
        continue;
      }
      if (typeof j.progressPercent === 'number') {
        pts.push({ dayKey: j.dayKey, percent: j.progressPercent, label: j.title });
      }
    }
    return pts;
  }, [journalEntries, task.id, subtask]);

  const [mobileSection, setMobileSection] = useState<'steps' | 'journal'>('journal');
  const [newSubtaskDraft, setNewSubtaskDraft] = useState('');
  const [addingSubtask, setAddingSubtask] = useState(false);

  // Full Journal composer state (create or edit)
  const [editingEntry, setEditingEntry] = useState<JournalEntryItem | null>(null);
  const [logDayKey, setLogDayKey] = useState(todayKey);
  const [logTitle, setLogTitle] = useState('');
  const [logContent, setLogContent] = useState('');
  const [logGratitude, setLogGratitude] = useState('');
  const [logMood, setLogMood] = useState<JournalMood>('GOOD');
  const [logCustomMood, setLogCustomMood] = useState('');
  const [logEnergy, setLogEnergy] = useState(4);
  const [logTags, setLogTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [logPinned, setLogPinned] = useState(false);
  const [savingLog, setSavingLog] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmBackOpen, setConfirmBackOpen] = useState(false);
  const [movingTask, setMovingTask] = useState<TaskItem | null>(null);

  const displayTitle = subtask ? subtask.title : task.title;
  const displayPriority = subtask
    ? resolveSubtaskPriority(subtask, { priority: effectivePriority })
    : effectivePriority;
  const displayCategory = subtask
    ? resolveSubtaskCategory(subtask, { category: task.category })
    : task.category;
  const displayDueMillis = subtask ? subtask.dueAtMillis : task.dueAtMillis;
  const displayNotes = subtask ? (subtask.notes ?? '') : task.notes;
  const hasIncompleteDirectForDay =
    daily && directChildren.some((ch) => !isTaskCompletedForDay(ch, selectedDayKey));
  const parentLocked =
    !subtask &&
    (daily
      ? hasIncompleteSubtasksForDay(task, selectedDayKey) ||
        hasIncompleteDirectForDay ||
        treeProg.hasIncompleteChildren
      : hasIncompleteSubtasks(task) || treeProg.hasIncompleteChildren);
  const subtaskLocked =
    Boolean(subtask) &&
    (subtask?.children ?? []).some((ch) =>
      daily ? !isChildCompletedForDay(task, subtask!.id, ch, selectedDayKey) : !ch.completed,
    );
  const toggleDisabled = subtask ? subtaskLocked : parentLocked;
  const isViewingToday = selectedDayKey === todayKey;
  const selectedDayShort = formatDayChipLabel(selectedDayKey);

  function handleSelectDay(dayKey: string) {
    setSelectedDayKey(dayKey);
    if (dayKey.slice(0, 7) !== calendarMonthKey.slice(0, 7)) {
      setCalendarMonthKey(`${dayKey.slice(0, 7)}-01`);
    }
    if (!editingEntry) {
      setLogDayKey(dayKey);
    }
  }

  function handleJumpToday() {
    handleSelectDay(todayKey);
  }

  async function handleSaveDailyNote() {
    if (!daily || !onSaveDailyLogNote || savingDailyNote) return;
    setSavingDailyNote(true);
    try {
      await onSaveDailyLogNote(task, selectedDayKey, dailyNoteDraft);
    } finally {
      setSavingDailyNote(false);
    }
  }

  function resetComposer() {
    setEditingEntry(null);
    setLogDayKey(selectedDayKey);
    setLogTitle('');
    setLogContent('');
    setLogGratitude('');
    setLogMood('GOOD');
    setLogCustomMood('');
    setLogEnergy(4);
    setLogTags([]);
    setTagDraft('');
    setLogPinned(false);
  }

  function startEditingLog(entry: JournalEntryItem) {
    setEditingEntry(entry);
    setLogDayKey(entry.dayKey);
    setLogTitle(entry.title);
    setLogContent(entry.content);
    setLogGratitude(entry.gratitude);
    setLogMood(entry.mood);
    setLogCustomMood(entry.mood === 'OTHER' ? (entry.customMood ?? '') : '');
    setLogEnergy(entry.energyLevel);
    setLogTags(entry.tags ?? []);
    setTagDraft('');
    setLogPinned(entry.pinned);
    setMobileSection('journal');
  }

  function handleAddTag() {
    const clean = tagDraft.trim().toLowerCase().replace(/^#+/, '').slice(0, CADENCE_LIMITS.TAG_LEN_MAX);
    if (!clean) return;
    if (logTags.length >= CADENCE_LIMITS.TAGS_MAX || logTags.includes(clean)) {
      setTagDraft('');
      return;
    }
    setLogTags((prev) => [...prev, clean]);
    setTagDraft('');
  }

  async function handleSubmitLog(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = logTitle.trim().slice(0, CADENCE_LIMITS.TITLE_MAX);
    if (!cleanTitle || savingLog) return;
    if (logMood === 'OTHER' && !logCustomMood.trim()) return;
    setSavingLog(true);
    try {
      const payload: JournalEntryInput = {
        dayKey: logDayKey || todayKey,
        title: cleanTitle,
        content: logContent.trim().slice(0, CADENCE_LIMITS.JOURNAL_CONTENT_MAX),
        mood: logMood,
        customMood:
          logMood === 'OTHER'
            ? logCustomMood.trim().slice(0, CADENCE_LIMITS.CUSTOM_MOOD_MAX)
            : null,
        energyLevel: logEnergy,
        gratitude: logGratitude.trim().slice(0, CADENCE_LIMITS.GRATITUDE_MAX),
        promptQuestion: '',
        promptAnswer: '',
        tags: logTags,
        pinned: logPinned,
        aimId: editingEntry ? (editingEntry.aimId ?? task.aimId ?? null) : (task.aimId ?? null),
        milestoneId: editingEntry
          ? (editingEntry.milestoneId ?? task.milestoneId ?? null)
          : (task.milestoneId ?? null),
        taskId: task.id,
        subtaskId: subtask ? subtask.id : null,
        progressPercent: editingEntry
          ? (editingEntry.progressPercent ?? effectiveProgressPercent)
          : effectiveProgressPercent,
      };
      if (editingEntry) {
        await onUpdateJournalLog(editingEntry.id, payload);
      } else {
        await onCreateJournalLog(payload);
      }
      resetComposer();
    } finally {
      setSavingLog(false);
    }
  }

  async function handleAddSubtaskSubmit(e: FormEvent) {
    e.preventDefault();
    const maxLen =
      !subtask && onCreateChildTask ? CADENCE_LIMITS.TITLE_MAX : CADENCE_LIMITS.SUBTASK_TITLE_MAX;
    const clean = newSubtaskDraft.trim().slice(0, maxLen);
    if (!clean || addingSubtask) return;
    setAddingSubtask(true);
    try {
      if (!subtask && onCreateChildTask) {
        await onCreateChildTask(task, clean);
      } else {
        await onAddSubtask(task, clean);
      }
      setNewSubtaskDraft('');
    } finally {
      setAddingSubtask(false);
    }
  }

  const subtasksList = task.subtasks ?? [];
  const childrenList = subtask?.children ?? [];

  const isLegacySubsBulkActive =
    !subtask && isBulkScopeActive('legacySubtasks', task.id);
  const visibleLegacySubIds = useMemo(
    () => (subtask ? [] : (task.subtasks ?? []).map((s) => s.id)),
    [subtask, task.subtasks],
  );
  const legacySubDrag = useDragReorderList(
    visibleLegacySubIds,
    (fromIdx, toIdx) => {
      if (!onReorderSubtasks) return;
      void onReorderSubtasks(task, fromIdx, toIdx);
    },
    !isLegacySubsBulkActive && Boolean(onReorderSubtasks),
  );
  useRegisterBulkVisibleIds(
    'legacySubtasks',
    visibleLegacySubIds,
    task.id,
    null,
    isLegacySubsBulkActive,
  );

  const activeChildSubId =
    bulkSession?.scope === 'legacySubtaskChildren' && bulkSession.containerId === task.id
      ? bulkSession.subContainerId ?? null
      : null;
  const visibleLegacyChildIds = useMemo(() => {
    if (!activeChildSubId) return [];
    const ownerSub = (task.subtasks ?? []).find((s) => s.id === activeChildSubId);
    return (ownerSub?.children ?? []).map((c) => c.id);
  }, [activeChildSubId, task.subtasks]);
  useRegisterBulkVisibleIds(
    'legacySubtaskChildren',
    visibleLegacyChildIds,
    task.id,
    activeChildSubId,
    Boolean(activeChildSubId),
  );

  const hasUnsavedDrafts = Boolean(
    newSubtaskDraft.trim() ||
      (!editingEntry &&
        (logTitle.trim() ||
          logContent.trim() ||
          logGratitude.trim() ||
          (logMood === 'OTHER' && logCustomMood.trim()))) ||
      (editingEntry &&
        (logTitle !== editingEntry.title ||
          logContent !== editingEntry.content ||
          logGratitude !== editingEntry.gratitude ||
          logMood !== editingEntry.mood ||
          (logMood === 'OTHER' ? logCustomMood : '') !==
            (editingEntry.mood === 'OTHER' ? (editingEntry.customMood ?? '') : ''))) ||
      (daily && dailyNoteDraft !== (activeDailyLog?.note ?? '')),
  );

  function handleRequestBack() {
    if (hasUnsavedDrafts) {
      setConfirmBackOpen(true);
    } else {
      onBack();
    }
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6 cadence-fade-in">
      {/* Top Breadcrumb + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9] min-w-0">
          <button
            type="button"
            onClick={() => {
              if (subtask) {
                onSwitchTarget(task, null);
              } else if (immediateParent) {
                onSwitchTarget(immediateParent, null);
              } else {
                handleRequestBack();
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] font-medium whitespace-nowrap cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="max-w-[200px] truncate">
              Back to {subtask ? task.title : immediateParent ? immediateParent.title : backLabel}
            </span>
          </button>
          <span aria-hidden="true">/</span>
          <button
            type="button"
            onClick={handleRequestBack}
            className="hover:text-[#4772FA] dark:hover:text-[#6C92FF] cursor-pointer whitespace-nowrap"
          >
            {backLabel}
          </button>
          {ancestors.map((anc) => (
            <span key={anc.id} className="inline-flex items-center gap-2 min-w-0">
              <span aria-hidden="true">/</span>
              <button
                type="button"
                onClick={() => onSwitchTarget(anc, null)}
                className="truncate max-w-[160px] hover:text-[#4772FA] dark:hover:text-[#6C92FF] cursor-pointer"
                title={anc.title}
              >
                {anc.title}
              </button>
            </span>
          ))}
          <span aria-hidden="true">/</span>
          {subtask ? (
            <>
              <button
                type="button"
                onClick={() => onSwitchTarget(task, null)}
                className="truncate max-w-[180px] hover:text-[#4772FA] dark:hover:text-[#6C92FF] cursor-pointer"
              >
                {task.title}
              </button>
              <span aria-hidden="true">/</span>
              <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate max-w-[220px]">
                {subtask.title}
              </span>
            </>
          ) : (
            <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate max-w-[260px]">
              {task.title}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (subtask) {
                onScheduleSubtaskBlock
                  ? onScheduleSubtaskBlock(task, subtask)
                  : onScheduleTaskBlock(task);
              } else {
                onScheduleTaskBlock(task);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] whitespace-nowrap cursor-pointer transition-colors"
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Block Time</span>
          </button>
          {!subtask && onReparentTask && (
            <button
              type="button"
              onClick={() => setMovingTask(task)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] whitespace-nowrap cursor-pointer transition-colors"
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span>Move</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              subtask ? onOpenSubtaskEditor(task, subtask) : onOpenTaskEditor(task)
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] whitespace-nowrap cursor-pointer transition-colors"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Edit</span>
          </button>
          {(subtask ? onDeleteSubtask : onDeleteTask) && (
            <button
              type="button"
              onClick={() => {
                if (subtask && onDeleteSubtask) {
                  void onDeleteSubtask(task, subtask.id);
                } else if (!subtask && onDeleteTask) {
                  onDeleteTask(task);
                }
              }}
              aria-label={subtask ? `Delete subtask "${subtask.title}"` : `Delete task "${task.title}"`}
              title={subtask ? 'Delete subtask' : 'Delete task'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] hover:border-[#E13B44] hover:text-[#E13B44] dark:hover:text-[#FF6B72] whitespace-nowrap cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          )}
          <button
            type="button"
            disabled={toggleDisabled && !metrics.isCompleted}
            onClick={() => {
              if (subtask) {
                void onToggleSubtask(task, subtask.id, daily ? selectedDayKey : undefined);
              } else {
                onToggleTask(task, daily ? selectedDayKey : undefined);
              }
            }}
            title={
              toggleDisabled && !metrics.isCompleted
                ? 'Complete all nested steps first'
                : metrics.isCompleted
                  ? 'Reopen item'
                  : 'Mark complete'
            }
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              metrics.isCompleted
                ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]'
                : 'bg-[#4772FA] text-white hover:bg-[#3A63E6]'
            }`}
          >
            {toggleDisabled && !metrics.isCompleted ? (
              <Lock className="w-3.5 h-3.5" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>
              {metrics.isCompleted
                ? daily
                  ? isViewingToday
                    ? 'Done Today'
                    : `Done · ${selectedDayKey.slice(5)}`
                  : 'Completed'
                : daily && !isViewingToday
                  ? `Complete · ${selectedDayKey.slice(5)}`
                  : 'Mark Complete'}
            </span>
          </button>
        </div>
      </div>

      {/* Hero Header Card + Progress Rollup */}
      <section className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-6 space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
            <span>{subtask ? 'Subtask Progress Journal' : daily ? 'Daily Task Progress Journal' : 'Task Progress Journal'}</span>
            <span aria-hidden="true">·</span>
            <span className={PRIORITY_TEXT_CLASS[displayPriority]}>{displayPriority}</span>
            <span aria-hidden="true">·</span>
            <span>{displayCategory}</span>
            {displayDueMillis != null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{formatDueAtMillis(displayDueMillis)}</span>
              </>
            )}
            {linkedAim && (
              <>
                <span aria-hidden="true">·</span>
                <span>{linkedAim.title}</span>
              </>
            )}
            {linkedMilestone && (
              <>
                <span aria-hidden="true">·</span>
                <span>{linkedMilestone.title}</span>
              </>
            )}
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
            {displayTitle}
          </h1>

          {displayNotes && (
            <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed whitespace-pre-wrap break-words max-w-3xl">
              {displayNotes}
            </p>
          )}
        </div>

        {/* Rollup Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
              {subtask ? 'Subtask Progress' : immediateParent ? 'Subtask Progress' : 'Task Progress'}
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#149E73] dark:text-[#34D399]">
              {effectiveProgressPercent}%
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#EDF0F7] dark:bg-[#181B22] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                effectiveProgressPercent >= 100
                  ? 'bg-[#149E73] dark:bg-[#34D399]'
                  : 'bg-[#4772FA] dark:bg-[#6C92FF]'
              }`}
              style={{ width: `${effectiveProgressPercent}%` }}
            />
          </div>
        </div>

        {/* 4-Card Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-3.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Current Progress</p>
            <p className="mt-1 font-display text-xl font-bold font-mono tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {effectiveProgressPercent}%
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-3.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Subtasks Done</p>
            <p className="mt-1 font-display text-xl font-bold font-mono tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {combinedDone}/{combinedTotal}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-3.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Journal Logs</p>
            <p className="mt-1 font-display text-xl font-bold font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
              {metrics.logCount}
              {metrics.childLogCount > 0 && (
                <span className="text-xs font-normal text-[#5E6678] dark:text-[#A2ABB9] ml-1.5">
                  (+{metrics.childLogCount} subtask)
                </span>
              )}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-3.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
              {daily && !isViewingToday ? `Focus (${selectedDayKey.slice(5)})` : 'Focus Time'}
            </p>
            <p className="mt-1 font-display text-xl font-bold font-mono tabular-nums text-[#149E73] dark:text-[#34D399]">
              {selectedDayBlockMinutes > 0
                ? formatDurationShort(selectedDayBlockMinutes)
                : metrics.scheduledMinutes > 0
                  ? isViewingToday
                    ? formatDurationShort(metrics.scheduledMinutes)
                    : '0m'
                  : '0m'}
              {metrics.scheduledMinutes > 0 && selectedDayBlockMinutes !== metrics.scheduledMinutes && (
                <span className="text-xs font-normal text-[#5E6678] dark:text-[#A2ABB9] ml-1.5">
                  ({formatDurationShort(metrics.scheduledMinutes)} total)
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Trend Chart */}
        <div className="pt-3 border-t border-[#E7ECF3] dark:border-[#272C38]">
          <ProgressTrendChart
            points={trendPoints}
            livePercent={effectiveProgressPercent}
            todayKey={todayKey}
            selectedDayKey={selectedDayKey}
          />
        </div>
      </section>

      {/* Per-Task Color-Coded Mini Progress Calendar (strictly inside each task) */}
      <TaskProgressCalendar
        data={calendarData}
        selectedDayKey={selectedDayKey}
        todayKey={todayKey}
        onSelectDay={handleSelectDay}
        onChangeMonth={setCalendarMonthKey}
        onJumpToday={handleJumpToday}
      />

      {/* Mobile Section Toggle */}
      <div className="lg:hidden inline-flex items-center p-1 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029]">
        <button
          type="button"
          onClick={() => setMobileSection('steps')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
            mobileSection === 'steps'
              ? 'bg-[#4772FA] text-white'
              : 'text-[#5E6678] dark:text-[#A2ABB9]'
          }`}
        >
          {`Subtasks (${subtask ? childrenList.length : combinedTotal})`}
        </button>
        <button
          type="button"
          onClick={() => setMobileSection('journal')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
            mobileSection === 'journal'
              ? 'bg-[#4772FA] text-white'
              : 'text-[#5E6678] dark:text-[#A2ABB9]'
          }`}
        >
          Journal &amp; Timeline ({timeline.length})
        </button>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Steps Checklist */}
        <section
          className={`lg:col-span-5 bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-4 ${
            mobileSection === 'steps' ? 'block' : 'hidden lg:block'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              Subtasks
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
              {combinedDone}/{combinedTotal}
            </span>
          </div>

          {subtask ? (
            <div className="space-y-3">
              {childrenList.length === 0 ? (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed">
                  No subtasks yet. Open this item as a task to add unlimited nested subtasks.
                </p>
              ) : (
                <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                  {childrenList.map((ch, idx) => {
                    const chDone = daily
                      ? isChildCompletedForDay(task, subtask.id, ch, selectedDayKey)
                      : ch.completed;
                    const isChildBulkActive = isBulkScopeActive(
                      'legacySubtaskChildren',
                      task.id,
                      subtask.id,
                    );
                    const isChildBulkSelected =
                      isChildBulkActive &&
                      isBulkSelected('legacySubtaskChildren', ch.id, task.id, subtask.id);
                    return (
                      <li
                        key={ch.id}
                        onClick={
                          isChildBulkActive ? () => toggleBulkItem(ch.id) : undefined
                        }
                        className={`py-2.5 flex items-start gap-2.5 rounded-lg transition-colors ${
                          isChildBulkSelected
                            ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] px-2 -mx-2 cursor-pointer'
                            : isChildBulkActive
                              ? 'cursor-pointer'
                              : ''
                        }`}
                      >
                        {isChildBulkActive ? (
                          <BulkSelectCheckbox
                            size="sm"
                            checked={isChildBulkSelected}
                            onToggle={() => toggleBulkItem(ch.id)}
                            label={`subtask "${ch.title}"`}
                            className="mt-0.5"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              void onToggleSubtaskChild(
                                task,
                                subtask.id,
                                ch.id,
                                daily ? selectedDayKey : undefined,
                              )
                            }
                            aria-label={`Toggle subtask "${ch.title}"`}
                            className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              chDone
                                ? 'bg-[#149E73] border-[#149E73] text-white'
                                : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                            }`}
                          >
                            {chDone && <Check className="w-2.5 h-2.5" />}
                          </button>
                        )}
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs break-words ${
                              chDone
                                ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                            }`}
                          >
                            <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6] mr-1">
                              #{idx + 1}
                            </span>
                            {ch.title}
                          </p>
                          {ch.notes && (
                            <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] break-words">
                              {ch.notes}
                            </p>
                          )}
                        </div>
                        {onDeleteSubtaskChild && (
                          <button
                            type="button"
                            onClick={() => void onDeleteSubtaskChild(task, subtask.id, ch.id)}
                            aria-label={`Delete subtask "${ch.title}"`}
                            title="Delete subtask"
                            className="p-1 rounded-lg text-[#5E6678] hover:text-[#E13B44] dark:hover:text-[#FF6B72] shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              <button
                type="button"
                onClick={() => onSwitchTarget(task, null)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] transition-colors cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF]" />
                <span>Open Parent Task Journal</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {directChildren.length === 0 && subtasksList.length === 0 ? (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed">
                  Add subtasks below. Single-click any subtask to expand inside it, or double-tap
                  it to open its own full window.
                </p>
              ) : (
                <div className="space-y-3">
                  {directChildren.length > 0 && onCreateChildTask && (
                    <NestedTaskTree
                      isRoot
                      parentTask={task}
                      childrenMap={childrenMap}
                      depth={1}
                      todayKey={todayKey}
                      journalCountByTaskId={journalCountByTaskId}
                      blocksCountByTaskId={blocksCountByTaskId}
                      onToggleTask={(ch) => onToggleTask(ch, isGeneralTask(ch) ? selectedDayKey : undefined)}
                      onCreateChildTask={onCreateChildTask}
                      onOpenEditTask={onOpenTaskEditor}
                      onDeleteTask={(ch) => onDeleteTask?.(ch)}
                      onOpenTaskJournal={(ch) => onSwitchTarget(ch, null)}
                      onScheduleTask={onScheduleTaskBlock}
                      onMoveTask={onReparentTask ? (ch) => setMovingTask(ch) : undefined}
                      onReorderChildTasks={onReorderTasks}
                    />
                  )}
                  {subtasksList.length > 0 && (
                    <ul
                      className={`divide-y divide-[#E7ECF3] dark:divide-[#272C38] ${
                        directChildren.length > 0 ? 'pt-2 border-t border-[#E7ECF3] dark:border-[#272C38]' : ''
                      }`}
                    >
                      {subtasksList.map((sub, idx) => {
                    const subDone = daily
                      ? isSubtaskCompletedForDay(task, sub, selectedDayKey)
                      : sub.completed;
                    const cp = getSubtaskChildProgress(sub, task, daily ? selectedDayKey : undefined);
                    const subLogs = getTaskJournalLogCount(journalEntries, task.id, sub.id);
                    const sPrio = resolveSubtaskPriority(sub, { priority: effectivePriority });
                    const sCat = resolveSubtaskCategory(sub, { category: task.category });
                    const chs = sub.children ?? [];
                    const isSubBulkSelected =
                      isLegacySubsBulkActive &&
                      isBulkSelected('legacySubtasks', sub.id, task.id);
                    const subDragRow = legacySubDrag.getRowProps(sub.id, idx);
                    const subDragHandle = legacySubDrag.getHandleProps(sub.id);
                    return (
                      <li
                        key={sub.id}
                        draggable={subDragRow.draggable}
                        onDragStart={subDragRow.onDragStart}
                        onDragOver={subDragRow.onDragOver}
                        onDragLeave={subDragRow.onDragLeave}
                        onDrop={subDragRow.onDrop}
                        onDragEnd={subDragRow.onDragEnd}
                        onClick={
                          isLegacySubsBulkActive ? () => toggleBulkItem(sub.id) : undefined
                        }
                        className={`py-3 first:pt-0 space-y-2 rounded-lg transition-colors ${subDragRow.className} ${
                          isSubBulkSelected
                            ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] px-2 -mx-2 cursor-pointer'
                            : isLegacySubsBulkActive
                              ? 'cursor-pointer'
                              : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            {legacySubDrag.isEnabled && (
                              <div className="mt-0.5 -ml-1">
                                <DragGripHandle
                                  size="sm"
                                  ariaLabel={`Reorder subtask "${sub.title}"`}
                                  {...subDragHandle}
                                />
                              </div>
                            )}
                            {isLegacySubsBulkActive ? (
                              <BulkSelectCheckbox
                                size="sm"
                                checked={isSubBulkSelected}
                                onToggle={() => toggleBulkItem(sub.id)}
                                label={`subtask "${sub.title}"`}
                                className="mt-0.5"
                              />
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  void onToggleSubtask(task, sub.id, daily ? selectedDayKey : undefined)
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
                            )}
                            <div className="min-w-0 flex-1">
                              <p
                                className={`text-xs font-medium break-words ${
                                  subDone
                                    ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                    : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                }`}
                              >
                                <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6] mr-1">
                                  #{idx + 1}
                                </span>
                                {sub.title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1 tabular-nums">
                                <span className={PRIORITY_TEXT_CLASS[sPrio]}>{sPrio}</span>
                                <span aria-hidden="true">·</span>
                                <span>{sCat}</span>
                                {cp.total > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono text-[#4772FA] dark:text-[#6C92FF]">
                                      {cp.done}/{cp.total} steps
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <TaskRowActionsMenu
                              size="sm"
                              ariaLabel={`Options for subtask "${sub.title}"`}
                              items={[
                                {
                                  key: 'journal',
                                  label: 'Progress journal',
                                  icon: <BookOpen className="w-3.5 h-3.5" />,
                                  badge: subLogs > 0 ? subLogs : null,
                                  tone: 'accent',
                                  onSelect: () => onSwitchTarget(task, sub),
                                },
                                ...(onReorderSubtasks &&
                                !isLegacySubsBulkActive &&
                                subtasksList.length > 1
                                  ? buildReorderMenuItems({
                                      canMoveUp: idx > 0,
                                      canMoveDown: idx < subtasksList.length - 1,
                                      onMoveUp: () => {
                                        if (idx <= 0) return;
                                        void onReorderSubtasks(task, idx, idx - 1);
                                      },
                                      onMoveDown: () => {
                                        if (idx >= subtasksList.length - 1) return;
                                        void onReorderSubtasks(task, idx, idx + 1);
                                      },
                                    })
                                  : []),
                                {
                                  key: 'edit',
                                  label: 'Edit subtask',
                                  icon: <Pencil className="w-3.5 h-3.5" />,
                                  onSelect: () => onOpenSubtaskEditor(task, sub),
                                },
                              ]}
                            />
                            {onDeleteSubtask && (
                              <button
                                type="button"
                                onClick={() => void onDeleteSubtask(task, sub.id)}
                                aria-label={`Delete subtask "${sub.title}"`}
                                title="Delete subtask"
                                className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#E13B44] dark:hover:text-[#FF6B72] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>

                        {chs.length > 0 && (
                          <ul className="pl-6 space-y-1">
                            {chs.map((ch, cIdx) => {
                              const chDone = daily
                                ? isChildCompletedForDay(task, sub.id, ch, selectedDayKey)
                                : ch.completed;
                              const isChildBulkActive = isBulkScopeActive(
                                'legacySubtaskChildren',
                                task.id,
                                sub.id,
                              );
                              const isChildBulkSelected =
                                isChildBulkActive &&
                                isBulkSelected('legacySubtaskChildren', ch.id, task.id, sub.id);
                              return (
                                <li
                                  key={ch.id}
                                  onClick={
                                    isChildBulkActive
                                      ? (e) => {
                                          e.stopPropagation();
                                          toggleBulkItem(ch.id);
                                        }
                                      : undefined
                                  }
                                  className={`flex items-start gap-2 rounded-md transition-colors ${
                                    isChildBulkSelected
                                      ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] px-1.5 py-0.5 -mx-1.5 cursor-pointer'
                                      : isChildBulkActive
                                        ? 'cursor-pointer'
                                        : ''
                                  }`}
                                >
                                  {isChildBulkActive ? (
                                    <BulkSelectCheckbox
                                      size="sm"
                                      checked={isChildBulkSelected}
                                      onToggle={() => toggleBulkItem(ch.id)}
                                      label={`subtask "${ch.title}"`}
                                      className="mt-0.5"
                                    />
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void onToggleSubtaskChild(
                                          task,
                                          sub.id,
                                          ch.id,
                                          daily ? selectedDayKey : undefined,
                                        )
                                      }
                                      aria-label={`Toggle subtask "${ch.title}"`}
                                      className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                        chDone
                                          ? 'bg-[#149E73] border-[#149E73] text-white'
                                          : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                                      }`}
                                    >
                                      {chDone && <Check className="w-2.5 h-2.5" />}
                                    </button>
                                  )}
                                  <span
                                    className={`text-[11px] break-words flex-1 min-w-0 ${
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
                                  {onDeleteSubtaskChild && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void onDeleteSubtaskChild(task, sub.id, ch.id)
                                      }
                                      aria-label={`Delete subtask "${ch.title}"`}
                                      title="Delete subtask"
                                      className="p-0.5 text-[#5E6678] hover:text-[#E13B44] dark:hover:text-[#FF6B72] shrink-0 cursor-pointer"
                                    >
                                      <Trash2 className="w-2.5 h-2.5" />
                                    </button>
                                  )}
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
                </div>
              )}

              {(Boolean(onCreateChildTask) || subtasksList.length < CADENCE_LIMITS.SUBTASKS_MAX) && (
                <form onSubmit={(e) => void handleAddSubtaskSubmit(e)} className="flex items-center gap-2">
                  <input
                    type="text"
                    autoCapitalize="sentences"
                    value={newSubtaskDraft}
                    maxLength={onCreateChildTask ? CADENCE_LIMITS.TITLE_MAX : CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                    onChange={(e) => setNewSubtaskDraft(capitalizeLeadingLetter(e.target.value))}
                    placeholder="Add subtask..."
                    className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!newSubtaskDraft.trim() || addingSubtask}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#4772FA] text-white text-xs font-medium disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {daily && onSaveDailyLogNote && (
            <div className="pt-4 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  Daily Note · {selectedDayShort}
                </h3>
                <span className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  {dailyNoteDraft.length}/{CADENCE_LIMITS.DAILY_LOG_NOTE_MAX}
                </span>
              </div>
              <textarea
                rows={3}
                value={dailyNoteDraft}
                maxLength={CADENCE_LIMITS.DAILY_LOG_NOTE_MAX}
                onChange={(e) => setDailyNoteDraft(e.target.value)}
                placeholder={`Quick check-in note for ${selectedDayShort}...`}
                className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#149E73] focus:outline-none resize-y"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                  Saved for this date only
                </span>
                <button
                  type="button"
                  onClick={() => void handleSaveDailyNote()}
                  disabled={savingDailyNote || dailyNoteDraft === (activeDailyLog?.note ?? '')}
                  className="px-3 py-1.5 rounded-xl bg-[#149E73] hover:bg-[#108661] text-white text-xs font-medium disabled:opacity-45 whitespace-nowrap cursor-pointer transition-colors"
                >
                  {savingDailyNote ? 'Saving...' : 'Save Note'}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right Column: Full Default Journal Composer + Timeline */}
        <section
          className={`lg:col-span-7 space-y-5 ${
            mobileSection === 'journal' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Full Journal Entry Composer */}
          <form
            onSubmit={(e) => void handleSubmitLog(e)}
            className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] inline-flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF]" />
                  <span>{editingEntry ? 'Edit Progress Entry' : 'New Progress Entry'}</span>
                </h2>
                <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
                  Synced with main Journal · {selectedDayShort} · Snapshot {editingEntry?.progressPercent ?? effectiveProgressPercent}%
                </p>
              </div>
              {editingEntry && (
                <button
                  type="button"
                  onClick={resetComposer}
                  className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                >
                  Cancel edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block sm:col-span-2 space-y-1">
                <span className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Headline
                </span>
                <input
                  type="text"
                  required
                  autoCapitalize="sentences"
                  value={logTitle}
                  maxLength={CADENCE_LIMITS.TITLE_MAX}
                  onChange={(e) => setLogTitle(capitalizeLeadingLetter(e.target.value))}
                  placeholder="What progress did you make?"
                  className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Date
                </span>
                <input
                  type="date"
                  value={logDayKey}
                  onChange={(e) => setLogDayKey(e.target.value)}
                  className="w-full text-xs font-mono bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
              </label>
            </div>

            {/* Mood & Energy */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 min-w-[220px]">
                <MoodSelector
                  variant="grid"
                  size="sm"
                  mood={logMood}
                  customMood={logCustomMood}
                  customMoods={customMoods}
                  ariaLabel="Mood"
                  columnsClassName="grid-cols-3 sm:grid-cols-4"
                  onChange={(nextMood, nextCustom) => {
                    setLogMood(nextMood);
                    setLogCustomMood(nextCustom);
                  }}
                />
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Energy</span>
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setLogEnergy(lvl)}
                    aria-label={`Set energy level ${lvl} out of 5`}
                    className={`w-6 h-6 rounded-lg text-[11px] font-mono font-semibold cursor-pointer transition-colors ${
                      lvl <= logEnergy
                        ? 'bg-[#149E73] text-white'
                        : 'bg-[#EDF0F7] dark:bg-[#181B22] text-[#5E6678] dark:text-[#8E97A6]'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            {/* Notes / Main Reflection Body */}
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Notes &amp; Reflection
              </span>
              <textarea
                rows={3}
                value={logContent}
                maxLength={CADENCE_LIMITS.JOURNAL_CONTENT_MAX}
                onChange={(e) => setLogContent(e.target.value)}
                placeholder="Capture decisions, blockers, breakthroughs, or next steps..."
                className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none resize-y"
              />
            </label>

            {/* Gratitude & Highlights */}
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-[#149E73] dark:text-[#34D399]">
                Gratitude &amp; Highlights
              </span>
              <textarea
                rows={2}
                value={logGratitude}
                maxLength={CADENCE_LIMITS.GRATITUDE_MAX}
                onChange={(e) => setLogGratitude(e.target.value)}
                placeholder="What went well or what are you grateful for?"
                className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none resize-y"
              />
            </label>

            {/* Tags + Pin + Save */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
                <input
                  type="text"
                  value={tagDraft}
                  maxLength={CADENCE_LIMITS.TAG_LEN_MAX}
                  onChange={(e) => setTagDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder="Add tag + Enter"
                  className="w-32 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
                {logTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setLogTags((prev) => prev.filter((t) => t !== tag))}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#EDF0F7] dark:bg-[#232732] text-[11px] text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                  >
                    <span>#{tag}</span>
                    <X className="w-3 h-3 text-[#5E6678]" />
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setLogPinned((p) => !p)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-medium cursor-pointer transition-colors ${
                    logPinned
                      ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                      : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span>{logPinned ? 'Pinned' : 'Pin'}</span>
                </button>
                <button
                  type="submit"
                  disabled={
                    !logTitle.trim() ||
                    savingLog ||
                    (logMood === 'OTHER' && !logCustomMood.trim())
                  }
                  className="px-4 py-1.5 rounded-xl bg-[#4772FA] hover:bg-[#3A63E6] text-white text-xs font-semibold disabled:opacity-45 whitespace-nowrap cursor-pointer transition-colors"
                >
                  {savingLog ? 'Saving...' : editingEntry ? 'Update Entry' : 'Save Log'}
                </button>
              </div>
            </div>
          </form>

          {/* Timeline */}
          <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  Progress Timeline
                </h2>
                <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  {visibleTimeline.length}
                </span>
              </div>

              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38]">
                <button
                  type="button"
                  onClick={() => setTimelineScope('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    timelineScope === 'all'
                      ? 'bg-white dark:bg-[#232732] text-[#1A1D24] dark:text-[#F2F4F8] shadow-xs'
                      : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                  }`}
                >
                  All Days ({timeline.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTimelineScope('day')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    timelineScope === 'day'
                      ? 'bg-[#149E73] text-white'
                      : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                  }`}
                >
                  This Day ({selectedDayEventsCount})
                </button>
              </div>
            </div>

            {visibleTimeline.length === 0 ? (
              <div className="py-4 space-y-2">
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  {timelineScope === 'day'
                    ? `No progress entries recorded on ${selectedDayShort}. Write a log above dated ${selectedDayKey} or switch back to All Days.`
                    : 'No progress entries recorded yet. Write your first note above and it will appear both here and in your main Journal under Tasks.'}
                </p>
                {timelineScope === 'day' && timeline.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTimelineScope('all')}
                    className="text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
                  >
                    Show all {timeline.length} {timeline.length === 1 ? 'entry' : 'entries'}
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                {visibleTimeline.map((ev) => {
                  const j = ev.journalEntry;
                  const confirmingDelete = j ? confirmDeleteId === j.id : false;
                  const isSelectedDateEvent = ev.dayKey === selectedDayKey;
                  return (
                    <li
                      key={ev.id}
                      className={`py-4 first:pt-2 last:pb-2 space-y-2 ${
                        timelineScope === 'all' && isSelectedDateEvent
                          ? 'bg-[#ECFDF5]/60 dark:bg-[#0D3A2C]/25 -mx-3 px-3 rounded-xl'
                          : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
                            <span
                              className={`font-mono ${
                                isSelectedDateEvent
                                  ? 'text-[#149E73] dark:text-[#34D399] font-semibold'
                                  : ''
                              }`}
                            >
                              {ev.dayKey}
                            </span>
                            {j && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className={`font-medium ${resolveJournalMoodMeta(j.mood, j.customMood).toneClass}`}>
                                  {resolveJournalMoodMeta(j.mood, j.customMood).label}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">Energy {j.energyLevel}/5</span>
                              </>
                            )}
                            {ev.subtaskLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-medium text-[#4772FA] dark:text-[#6C92FF]">
                                  Subtask: {ev.subtaskLabel}
                                </span>
                              </>
                            )}
                            {typeof ev.progressPercent === 'number' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono font-semibold text-[#149E73] dark:text-[#34D399]">
                                  {ev.progressPercent}% snapshot
                                </span>
                              </>
                            )}
                          </div>

                          <p className="text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                            {ev.title}
                          </p>
                        </div>

                        {j && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => onTogglePinJournal(j)}
                              aria-label={j.pinned ? 'Unpin entry' : 'Pin entry'}
                              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                                j.pinned
                                  ? 'text-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] dark:text-[#DCE6FF]'
                                  : 'text-[#5E6678] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditingLog(j)}
                              aria-label={`Edit "${j.title}"`}
                              className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#4772FA] dark:hover:text-[#6C92FF] cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenJournalEntry(j)}
                              aria-label={`Open "${j.title}" in Journal`}
                              title="Open in main Journal"
                              className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#4772FA] dark:hover:text-[#6C92FF] cursor-pointer"
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                            {confirmingDelete ? (
                              <div className="inline-flex items-center gap-1 ml-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteJournalLog(j);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2 py-1 rounded-lg bg-[#E13B44] text-white text-[11px] font-medium cursor-pointer"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-[11px] text-[#5E6678] dark:text-[#A2ABB9] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(j.id)}
                                aria-label={`Delete "${j.title}"`}
                                className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {j && j.content && (
                        <p className="text-xs text-[#1A1D24] dark:text-[#E5E9F0] leading-relaxed whitespace-pre-wrap break-words">
                          {j.content}
                        </p>
                      )}
                      {j && j.gratitude && (
                        <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed whitespace-pre-wrap break-words">
                          <span className="font-medium text-[#149E73] dark:text-[#34D399]">
                            Gratitude:{' '}
                          </span>
                          {j.gratitude}
                        </p>
                      )}
                      {j && j.tags.length > 0 && (
                        <p className="text-[11px] text-[#5E6678] dark:text-[#8E97A6]">
                          {j.tags.map((t) => `#${t}`).join(' · ')}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      </div>

      <DiscardConfirmDialog
        open={confirmBackOpen}
        title="Leave with unsaved drafts?"
        message="You have unsaved notes or journal text entered on this page. Going back now will discard it."
        confirmLabel="Discard & go back"
        cancelLabel="Keep editing"
        onCancel={() => setConfirmBackOpen(false)}
        onConfirm={() => {
          setConfirmBackOpen(false);
          onBack();
        }}
      />

      {onReparentTask && (
        <MoveTaskModal
          open={Boolean(movingTask)}
          aim={linkedAim}
          aims={aims}
          sourceTask={movingTask}
          tasks={taskListForTree}
          journalEntries={journalEntries}
          blocks={blocks}
          onClose={() => setMovingTask(null)}
          onConfirmReparent={async (src, target) => {
            await onReparentTask(src, target);
            setMovingTask(null);
          }}
        />
      )}
    </div>
  );
}
