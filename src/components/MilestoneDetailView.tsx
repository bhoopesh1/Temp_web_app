import { useMemo, useState, type FormEvent } from 'react';
import { useDoubleTapList } from '../lib/useDoubleTap';
import {
  ArrowLeft,
  ArrowUpRight,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FolderInput,
  Link2,
  Lock,
  Pencil,
  Pin,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Unlink,
  X,
} from 'lucide-react';
import {
  buildEntityProgressCalendarMonthData,
  buildMilestoneTimeline,
  capitalizeLeadingLetter,
  computeMilestoneProgress,
  formatAimHorizonLabel,
  formatDayChipLabel,
  formatDueAtMillis,
  formatDurationShort,
  getSubtaskChildProgress,
  getSubtaskProgress,
  getTaskCreationDayKey,
  getTaskJournalLogCount,
  getTodayDayKey,
  hasIncompleteSubtasks,
  isGeneralTask,
  resolveEffectiveTaskPriority,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
} from '../lib/cadenceLogic';
import { TaskProgressCalendar } from './TaskProgressCalendar';
import { DiscardConfirmDialog } from './ModalDismissGuard';
import { MoveTaskModal } from './MoveTaskModal';
import { TaskRowActionsMenu, type TaskRowActionItem } from './TaskRowActionsMenu';
import type { MoveTaskDestination } from '../lib/moveTaskLogic';
import {
  buildChildrenMap,
  getTaskTreeProgress,
  type ReparentTarget,
} from '../lib/taskTreeLogic';
import {
  BulkSelectCheckbox,
  useBulkSelect,
  useRegisterBulkVisibleIds,
} from './BulkSelectContext';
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

interface MilestoneDetailViewProps {
  aim: AimItem;
  milestone: SubtaskItem;
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  onBack: () => void;
  backLabel?: string;
  onUpdateMilestone: (
    aim: AimItem,
    milestoneId: string,
    patch: { title?: string; notes?: string; targetDateKey?: string | null; completed?: boolean },
  ) => Promise<void> | void;
  onCreateTaskForMilestone: (
    aim: AimItem,
    milestone: SubtaskItem,
    title: string,
  ) => Promise<void> | void;
  onCreateChildTask?: (parentTask: TaskItem, title: string) => Promise<void> | void;
  onLinkTaskToMilestone: (
    task: TaskItem,
    aimId: string | null,
    milestoneId: string | null,
  ) => Promise<void> | void;
  onMoveTask?: (sourceTask: TaskItem, destination: MoveTaskDestination) => Promise<void>;
  onReparentTask?: (sourceTask: TaskItem, target: ReparentTarget) => Promise<void>;
  onToggleTask: (task: TaskItem) => void;
  onDeleteTask?: (task: TaskItem) => void;
  onToggleSubtask: (task: TaskItem, subtaskId: string) => Promise<void> | void;
  onToggleSubtaskChild: (
    task: TaskItem,
    subtaskId: string,
    childId: string,
  ) => Promise<void> | void;
  onAddSubtask: (task: TaskItem, title: string) => Promise<void> | void;
  onDeleteSubtask?: (task: TaskItem, subtaskId: string) => Promise<void>;
  onDeleteSubtaskChild?: (
    task: TaskItem,
    subtaskId: string,
    childId: string,
  ) => Promise<void> | void;
  onOpenTaskEditor: (task: TaskItem) => void;
  onOpenSubtaskEditor: (task: TaskItem, subtask: SubtaskItem) => void;
  onScheduleTaskBlock: (task: TaskItem) => void;
  onCreateJournalLog: (input: JournalEntryInput) => Promise<void>;
  onTogglePinJournal: (entry: JournalEntryItem) => void;
  onDeleteJournalLog: (entry: JournalEntryItem) => void;
  onOpenJournalEntry?: (entry: JournalEntryItem) => void;
  onOpenTaskJournal?: (task: TaskItem, subtask?: SubtaskItem | null) => void;
  customMoods?: string[];
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72] font-semibold',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24] font-semibold',
  LOW: 'text-[#4772FA] dark:text-[#6C92FF] font-semibold',
};

function MilestoneTrendChart({
  points,
  livePercent,
  todayKey,
}: {
  points: Array<{ dayKey: string; percent: number; label: string }>;
  livePercent: number;
  todayKey: string;
}) {
  const series = useMemo(() => {
    const sorted = [...points].sort((a, b) => a.dayKey.localeCompare(b.dayKey));
    const hasToday = sorted.some((p) => p.dayKey === todayKey && p.percent === livePercent);
    if (!hasToday) {
      sorted.push({ dayKey: todayKey, percent: livePercent, label: 'Current progress' });
    }
    return sorted.slice(-12);
  }, [points, livePercent, todayKey]);

  if (series.length < 2) {
    return (
      <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-4 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
          <TrendingUp className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
          <span>
            Log your first progress reflection to begin tracking your improvement curve over time.
          </span>
        </div>
        <span className="font-mono tabular-nums text-xs font-semibold text-[#149E73] dark:text-[#34D399] shrink-0">
          {livePercent}% now
        </span>
      </div>
    );
  }

  const width = 560;
  const height = 96;
  const padX = 18;
  const padY = 14;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const coords = series.map((pt, idx) => {
    const x = series.length === 1 ? padX + plotW / 2 : padX + (idx / (series.length - 1)) * plotW;
    const clamped = Math.max(0, Math.min(100, pt.percent));
    const y = padY + plotH - (clamped / 100) * plotH;
    return { ...pt, x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${height - padY} L ${coords[0].x} ${height - padY} Z`;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <TrendingUp className="w-3.5 h-3.5 text-[#149E73] dark:text-[#34D399]" />
          <span>Progressive Improvement</span>
        </span>
        <span className="font-mono tabular-nums">
          {series[0].percent}% → {series[series.length - 1].percent}%
        </span>
      </div>
      <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3 py-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-24 overflow-visible"
          role="img"
          aria-label={`Milestone progress trend from ${series[0].percent}% to ${series[series.length - 1].percent}%`}
        >
          <line
            x1={padX}
            y1={padY}
            x2={width - padX}
            y2={padY}
            className="stroke-[#E3E8F0] dark:stroke-[#272C38]"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={padY + plotH / 2}
            x2={width - padX}
            y2={padY + plotH / 2}
            className="stroke-[#E3E8F0] dark:stroke-[#272C38]"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
          <line
            x1={padX}
            y1={height - padY}
            x2={width - padX}
            y2={height - padY}
            className="stroke-[#D5DCE6] dark:stroke-[#343A48]"
            strokeWidth="1"
          />
          <path d={areaPath} className="fill-[#149E73]/12 dark:fill-[#34D399]/14" />
          <path
            d={linePath}
            fill="none"
            className="stroke-[#149E73] dark:stroke-[#34D399]"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {coords.map((c, idx) => (
            <circle
              key={`${c.dayKey}_${idx}`}
              cx={c.x}
              cy={c.y}
              r={idx === coords.length - 1 ? 4.2 : 3.2}
              className={
                idx === coords.length - 1
                  ? 'fill-[#4772FA] dark:fill-[#6C92FF] stroke-white dark:stroke-[#171A22]'
                  : 'fill-[#149E73] dark:fill-[#34D399] stroke-white dark:stroke-[#171A22]'
              }
              strokeWidth="1.5"
            >
              <title>{`${c.dayKey} · ${c.percent}% · ${c.label}`}</title>
            </circle>
          ))}
        </svg>
        <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6] px-1">
          <span>{series[0].dayKey}</span>
          <span>{series[series.length - 1].dayKey}</span>
        </div>
      </div>
    </div>
  );
}

export function MilestoneDetailView({
  aim,
  milestone,
  tasks,
  blocks,
  journalEntries,
  onBack,
  backLabel = 'Back to Aims',
  onUpdateMilestone,
  onCreateTaskForMilestone,
  onCreateChildTask,
  onLinkTaskToMilestone,
  onMoveTask,
  onReparentTask,
  onToggleTask,
  onDeleteTask,
  onToggleSubtask,
  onToggleSubtaskChild,
  onAddSubtask,
  onDeleteSubtask,
  onDeleteSubtaskChild,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
  onScheduleTaskBlock,
  onCreateJournalLog,
  onTogglePinJournal,
  onDeleteJournalLog,
  onOpenJournalEntry,
  onOpenTaskJournal,
  customMoods = [],
}: MilestoneDetailViewProps) {
  const todayKey = getTodayDayKey();
  const getDoubleTap = useDoubleTapList();
  const {
    session: bulkSession,
    isScopeActive: isBulkScopeActive,
    isSelected: isBulkSelected,
    toggleItem: toggleBulkItem,
  } = useBulkSelect();
  const isBulkTasksActive = isBulkScopeActive('tasks');

  const [editingMeta, setEditingMeta] = useState(false);
  const [titleDraft, setTitleDraft] = useState(milestone.title);
  const [notesDraft, setNotesDraft] = useState(milestone.notes ?? '');
  const [targetDateDraft, setTargetDateDraft] = useState(milestone.targetDateKey ?? '');
  const [isSavingMeta, setIsSavingMeta] = useState(false);

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [isAddingTask, setIsAddingTask] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [movingTask, setMovingTask] = useState<TaskItem | null>(null);

  // Progress Journal composer
  const [logDayKey, setLogDayKey] = useState(todayKey);
  const [logTitle, setLogTitle] = useState('');
  const [logContent, setLogContent] = useState('');
  const [logMood, setLogMood] = useState<JournalMood>('GOOD');
  const [logCustomMood, setLogCustomMood] = useState('');
  const [logEnergy, setLogEnergy] = useState(4);
  const [logGratitude, setLogGratitude] = useState('');
  const [isSavingLog, setIsSavingLog] = useState(false);
  const [confirmDeleteLogId, setConfirmDeleteLogId] = useState<string | null>(null);
  const [confirmBackOpen, setConfirmBackOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState<'tasks' | 'journal'>('tasks');
  const [selectedDayKey, setSelectedDayKey] = useState(todayKey);
  const [calendarMonthKey, setCalendarMonthKey] = useState(todayKey);
  const [timelineScope, setTimelineScope] = useState<'all' | 'day'>('all');

  const progress = useMemo(
    () => computeMilestoneProgress(milestone, tasks, blocks, journalEntries),
    [milestone, tasks, blocks, journalEntries],
  );

  const childrenMap = useMemo(() => buildChildrenMap(tasks), [tasks]);

  const milestoneTasks = useMemo(() => {
    const prioOrder: Record<TaskPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    const inMilestone = tasks.filter((t) => t.milestoneId === milestone.id);
    const inMilestoneIds = new Set(inMilestone.map((t) => t.id));
    return inMilestone
      .filter((t) => !t.parentTaskId || !inMilestoneIds.has(t.parentTaskId))
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const pa = prioOrder[resolveEffectiveTaskPriority(a)];
        const pb = prioOrder[resolveEffectiveTaskPriority(b)];
        if (pa !== pb) return pa - pb;
        return a.title.localeCompare(b.title);
      });
  }, [tasks, milestone.id]);

  const visibleTaskIds = useMemo(() => milestoneTasks.map((t) => t.id), [milestoneTasks]);
  useRegisterBulkVisibleIds('tasks', visibleTaskIds, null, null, isBulkTasksActive);

  const activeLegacySubParentId =
    bulkSession?.scope === 'legacySubtasks' ? bulkSession.containerId : null;
  const visibleLegacySubIds = useMemo(() => {
    if (!activeLegacySubParentId) return [];
    const owner = milestoneTasks.find((t) => t.id === activeLegacySubParentId);
    return (owner?.subtasks ?? []).map((s) => s.id);
  }, [activeLegacySubParentId, milestoneTasks]);
  useRegisterBulkVisibleIds(
    'legacySubtasks',
    visibleLegacySubIds,
    activeLegacySubParentId,
    null,
    Boolean(activeLegacySubParentId) &&
      milestoneTasks.some((t) => t.id === activeLegacySubParentId),
  );

  const activeLegacyChildParentId =
    bulkSession?.scope === 'legacySubtaskChildren' ? bulkSession.containerId : null;
  const activeLegacyChildSubId =
    bulkSession?.scope === 'legacySubtaskChildren' ? bulkSession.subContainerId ?? null : null;
  const visibleLegacyChildIds = useMemo(() => {
    if (!activeLegacyChildParentId || !activeLegacyChildSubId) return [];
    const owner = milestoneTasks.find((t) => t.id === activeLegacyChildParentId);
    const sub = (owner?.subtasks ?? []).find((s) => s.id === activeLegacyChildSubId);
    return (sub?.children ?? []).map((c) => c.id);
  }, [activeLegacyChildParentId, activeLegacyChildSubId, milestoneTasks]);
  useRegisterBulkVisibleIds(
    'legacySubtaskChildren',
    visibleLegacyChildIds,
    activeLegacyChildParentId,
    activeLegacyChildSubId,
    Boolean(activeLegacyChildParentId && activeLegacyChildSubId) &&
      milestoneTasks.some((t) => t.id === activeLegacyChildParentId),
  );

  const linkableTasks = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    return tasks
      .filter(
        (t) =>
          !isGeneralTask(t) &&
          t.milestoneId !== milestone.id &&
          !t.milestoneId &&
          (!t.aimOnly || t.aimId === aim.id) &&
          !t.completed,
      )
      .filter((t) => (!q ? true : t.title.toLowerCase().includes(q) || t.category.toLowerCase().includes(q)))
      .sort((a, b) => {
        const aSameAim = a.aimId === aim.id ? 0 : 1;
        const bSameAim = b.aimId === aim.id ? 0 : 1;
        if (aSameAim !== bSameAim) return aSameAim - bSameAim;
        return a.title.localeCompare(b.title);
      })
      .slice(0, 20);
  }, [tasks, milestone.id, aim.id, linkSearch]);

  const timelineEvents = useMemo(
    () => buildMilestoneTimeline(milestone, tasks, journalEntries),
    [milestone, tasks, journalEntries],
  );

  const selectedDayEventsCount = useMemo(
    () => timelineEvents.filter((ev) => ev.dayKey === selectedDayKey).length,
    [timelineEvents, selectedDayKey],
  );

  const visibleTimelineEvents = useMemo(
    () =>
      timelineScope === 'day'
        ? timelineEvents.filter((ev) => ev.dayKey === selectedDayKey)
        : timelineEvents,
    [timelineEvents, timelineScope, selectedDayKey],
  );

  const calendarData = useMemo(() => {
    const msTaskIds = new Set(milestoneTasks.map((t) => t.id));
    const logsByDay = new Map<string, number>();
    for (const j of journalEntries) {
      if (j.milestoneId === milestone.id || (j.taskId && msTaskIds.has(j.taskId))) {
        logsByDay.set(j.dayKey, (logsByDay.get(j.dayKey) ?? 0) + 1);
      }
    }
    const blockMinsByDay = new Map<string, number>();
    for (const b of blocks) {
      if (b.linkedTaskId && msTaskIds.has(b.linkedTaskId)) {
        const dur = Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
        blockMinsByDay.set(b.dayKey, (blockMinsByDay.get(b.dayKey) ?? 0) + dur);
      }
    }
    const creationDayKey = getTaskCreationDayKey(aim, todayKey);
    const completedDayKey =
      milestone.completed && milestone.completedAtMillis
        ? new Date(milestone.completedAtMillis).toISOString().slice(0, 10)
        : null;
    return buildEntityProgressCalendarMonthData({
      creationDayKey,
      targetDayKey: milestone.targetDateKey ?? null,
      isCompleted: Boolean(milestone.completed),
      completedDayKey,
      logsByDay,
      blockMinsByDay,
      monthAnchorKey: calendarMonthKey,
      selectedDayKey,
    });
  }, [milestone, milestoneTasks, aim, journalEntries, blocks, todayKey, calendarMonthKey, selectedDayKey]);

  function handleSelectCalendarDay(dayKey: string) {
    setSelectedDayKey(dayKey);
    if (dayKey.slice(0, 7) !== calendarMonthKey.slice(0, 7)) {
      setCalendarMonthKey(`${dayKey.slice(0, 7)}-01`);
    }
    setLogDayKey(dayKey);
  }

  const trendPoints = useMemo(() => {
    return journalEntries
      .filter((j) => j.milestoneId === milestone.id && typeof j.progressPercent === 'number')
      .map((j) => ({
        dayKey: j.dayKey,
        percent: j.progressPercent as number,
        label: j.title,
      }));
  }, [journalEntries, milestone.id]);

  async function handleSaveMeta(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = titleDraft.trim();
    if (!cleanTitle) return;
    setIsSavingMeta(true);
    try {
      await onUpdateMilestone(aim, milestone.id, {
        title: cleanTitle,
        notes: notesDraft.trim(),
        targetDateKey: targetDateDraft || null,
      });
      setEditingMeta(false);
    } finally {
      setIsSavingMeta(false);
    }
  }

  async function handleAddTaskSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = newTaskTitle.trim();
    if (!clean || isAddingTask) return;
    setIsAddingTask(true);
    try {
      await onCreateTaskForMilestone(aim, milestone, clean);
      setNewTaskTitle('');
    } finally {
      setIsAddingTask(false);
    }
  }

  async function handleLogSubmit(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = logTitle.trim() || `${milestone.title} progress update`;
    if ((!logTitle.trim() && !logContent.trim()) || isSavingLog) return;
    setIsSavingLog(true);
    try {
      await onCreateJournalLog({
        dayKey: logDayKey || todayKey,
        title: cleanTitle,
        content: logContent.trim(),
        mood: logMood,
        customMood: logMood === 'OTHER' ? logCustomMood.trim() : null,
        energyLevel: logEnergy,
        gratitude: logGratitude.trim(),
        promptQuestion: '',
        promptAnswer: '',
        tags: ['milestone', aim.category.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20)].filter(
          Boolean,
        ),
        pinned: false,
        aimId: aim.id,
        milestoneId: milestone.id,
        progressPercent: progress.progressPercent,
      });
      setLogTitle('');
      setLogContent('');
      setLogGratitude('');
      setLogDayKey(todayKey);
      if (logMood === 'OTHER') setLogCustomMood('');
    } finally {
      setIsSavingLog(false);
    }
  }

  const hasUnsavedDrafts = Boolean(
    newTaskTitle.trim() ||
      logTitle.trim() ||
      logContent.trim() ||
      logGratitude.trim() ||
      (editingMeta &&
        (titleDraft !== milestone.title ||
          notesDraft !== (milestone.notes ?? '') ||
          targetDateDraft !== (milestone.targetDateKey ?? ''))),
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
      {/* Breadcrumb & Primary Completion Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
          <button
            type="button"
            onClick={handleRequestBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:border-[#4772FA] font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{backLabel}</span>
          </button>
          <span className="text-[#5E6678] dark:text-[#8E97A6]" aria-hidden="true">
            /
          </span>
          <button
            type="button"
            onClick={handleRequestBack}
            className="text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] truncate max-w-[180px] cursor-pointer"
          >
            {aim.title}
          </button>
          <span className="text-[#5E6678] dark:text-[#8E97A6]" aria-hidden="true">
            /
          </span>
          <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate max-w-[220px]">
            {milestone.title}
          </span>
        </div>

        <button
          type="button"
          onClick={() =>
            void onUpdateMilestone(aim, milestone.id, {
              completed: !milestone.completed,
            })
          }
          className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
            milestone.completed
              ? 'border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA]'
              : 'bg-[#149E73] hover:bg-[#118661] text-white'
          }`}
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{milestone.completed ? 'Reopen Milestone' : 'Mark Complete'}</span>
        </button>
      </div>

      {/* Milestone Summary & Progressive Improvement Banner */}
      <section className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 sm:p-6 space-y-5">
        {editingMeta ? (
          <form onSubmit={(e) => void handleSaveMeta(e)} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Milestone Title
                </label>
                <input
                  type="text"
                  value={titleDraft}
                  maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                  onChange={(e) => setTitleDraft(capitalizeLeadingLetter(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F8F9FC] dark:bg-[#171A22] text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Target Date
                </label>
                <input
                  type="date"
                  value={targetDateDraft}
                  onChange={(e) => setTargetDateDraft(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F8F9FC] dark:bg-[#171A22] text-xs font-mono text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Intention &amp; Notes
              </label>
              <textarea
                rows={2}
                value={notesDraft}
                maxLength={CADENCE_LIMITS.MILESTONE_NOTES_MAX}
                onChange={(e) => setNotesDraft(capitalizeLeadingLetter(e.target.value))}
                placeholder="Describe what success looks like for this milestone..."
                className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F8F9FC] dark:bg-[#171A22] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(milestone.title);
                  setNotesDraft(milestone.notes ?? '');
                  setTargetDateDraft(milestone.targetDateKey ?? '');
                  setEditingMeta(false);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!titleDraft.trim() || isSavingMeta}
                className="px-4 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
              >
                {isSavingMeta ? 'Saving...' : 'Save details'}
              </button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0 flex-1">
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1.5">
                <span className="text-[#4772FA] dark:text-[#6C92FF] font-medium">{aim.category}</span>
                <span>·</span>
                <span>{formatAimHorizonLabel(aim.horizon, aim.horizonYears)}</span>
                {milestone.targetDateKey && (
                  <>
                    <span>·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <CalendarClock className="w-3 h-3" />
                      Target {milestone.targetDateKey}
                    </span>
                  </>
                )}
                <span>·</span>
                <span
                  className={
                    milestone.completed
                      ? 'text-[#149E73] dark:text-[#34D399] font-medium'
                      : 'text-[#5E6678] dark:text-[#A2ABB9]'
                  }
                >
                  {milestone.completed ? 'Completed' : 'In Progress'}
                </span>
              </p>
              <h1 className="font-display text-2xl font-bold text-[#1A1D24] dark:text-[#F2F4F8] text-balance break-words">
                {milestone.title}
              </h1>
              {milestone.notes ? (
                <p className="text-xs sm:text-sm text-[#5E6678] dark:text-[#A2ABB9] max-w-3xl leading-relaxed">
                  {milestone.notes}
                </p>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingMeta(true)}
                  className="text-xs text-[#5E6678] dark:text-[#8E97A6] hover:text-[#4772FA] dark:hover:text-[#6C92FF] cursor-pointer"
                >
                  + Add milestone description or target date
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setTitleDraft(milestone.title);
                setNotesDraft(milestone.notes ?? '');
                setTargetDateDraft(milestone.targetDateKey ?? '');
                setEditingMeta(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit details</span>
            </button>
          </div>
        )}

        {/* Task Rollup Progress Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
              Task &amp; Subtask Rollup
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#149E73] dark:text-[#34D399]">
              {progress.progressPercent}%
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-[#EDF1F7] dark:bg-[#272C38] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#149E73] dark:bg-[#34D399] transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, progress.progressPercent))}%` }}
            />
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5 py-2.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Tasks</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {progress.completedTasks}/{progress.totalTasks}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5 py-2.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Subtasks</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
              {progress.doneSubtasks}/{progress.totalSubtasks}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5 py-2.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Journal Logs</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {progress.logCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5 py-2.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Focus Time</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#149E73] dark:text-[#34D399]">
              {progress.scheduledMinutes > 0 ? formatDurationShort(progress.scheduledMinutes) : '0m'}
            </p>
          </div>
        </div>

        <MilestoneTrendChart
          points={trendPoints}
          livePercent={progress.progressPercent}
          todayKey={todayKey}
        />
      </section>

      {/* Color-Coded Milestone Progress Calendar */}
      <TaskProgressCalendar
        data={calendarData}
        selectedDayKey={selectedDayKey}
        todayKey={todayKey}
        onSelectDay={handleSelectCalendarDay}
        onChangeMonth={setCalendarMonthKey}
        onJumpToday={() => handleSelectCalendarDay(todayKey)}
      />

      {/* Mobile Section Switcher */}
      <div className="flex lg:hidden items-center gap-1 p-1 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029]">
        <button
          type="button"
          onClick={() => setMobileSection('tasks')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            mobileSection === 'tasks'
              ? 'bg-[#4772FA] text-white'
              : 'text-[#5E6678] dark:text-[#A2ABB9]'
          }`}
        >
          Tasks ({milestoneTasks.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileSection('journal')}
          className={`flex-1 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
            mobileSection === 'journal'
              ? 'bg-[#4772FA] text-white'
              : 'text-[#5E6678] dark:text-[#A2ABB9]'
          }`}
        >
          Journal &amp; Timeline ({timelineEvents.length})
        </button>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Higher-Order Tasks & Subtasks Hierarchy */}
        <section
          className={`lg:col-span-7 bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 sm:p-6 space-y-4 ${
            mobileSection === 'journal' ? 'hidden lg:block' : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Tasks &amp; Subtasks
              </h2>
              <span className="font-mono tabular-nums text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                {progress.completedTasks}/{progress.totalTasks}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setLinkPickerOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF]" />
              <span>{linkPickerOpen ? 'Close picker' : 'Link existing'}</span>
            </button>
          </div>

          {/* Inline Link Existing Task Picker */}
          {linkPickerOpen && (
            <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#171A22] p-3.5 space-y-2.5 cadence-expand-in">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#5E6678] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder="Search active tasks to link here..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </div>
              {linkableTasks.length === 0 ? (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] py-1">
                  No matching unlinked active tasks found.
                </p>
              ) : (
                <ul className="max-h-48 overflow-y-auto divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                  {linkableTasks.map((t) => (
                    <li key={t.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                          {t.title}
                        </p>
                        <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                          {t.priority} · {t.category}
                          {t.aimId === aim.id ? ' · Same Aim' : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onLinkTaskToMilestone(t, aim.id, milestone.id)}
                        className="px-2.5 py-1 rounded-lg bg-[#4772FA] hover:bg-[#3860DF] text-white text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                      >
                        Link
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Inline Create New Task inside Milestone */}
          <form onSubmit={(e) => void handleAddTaskSubmit(e)} className="flex items-center gap-2">
            <input
              type="text"
              autoCapitalize="sentences"
              value={newTaskTitle}
              maxLength={CADENCE_LIMITS.TITLE_MAX}
              onChange={(e) => setNewTaskTitle(capitalizeLeadingLetter(e.target.value))}
              placeholder="Add a task inside this milestone..."
              className="flex-1 min-w-0 px-3.5 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F8F9FC] dark:bg-[#171A22] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newTaskTitle.trim() || isAddingTask}
              className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Task</span>
            </button>
          </form>

          {/* Tasks List */}
          {milestoneTasks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D5DCE6] dark:border-[#343A48] p-6 text-center space-y-1.5">
              <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                No tasks in this milestone yet
              </p>
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                Add a task above or link an existing one to break this milestone into actionable steps.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
              {milestoneTasks.map((task) => {
                const subProg = getSubtaskProgress(task);
                const treeProg = getTaskTreeProgress(task, childrenMap);
                const locked = !task.completed && (hasIncompleteSubtasks(task) || treeProg.hasIncompleteChildren);
                const expanded = expandedTaskIds[task.id] ?? (task.subtasks ?? []).length > 0;
                const effPrio = resolveEffectiveTaskPriority(task);
                const effectiveParent = { ...task, priority: effPrio };
                const dueLabel = formatDueAtMillis(task.dueAtMillis);
                const subtasks = task.subtasks ?? [];
                const isTaskBulkSelected =
                  isBulkTasksActive && isBulkSelected('tasks', task.id);

                return (
                  <div
                    key={task.id}
                    onClick={isBulkTasksActive ? () => toggleBulkItem(task.id) : undefined}
                    {...(!isBulkTasksActive
                      ? getDoubleTap(
                          `mtask_${task.id}`,
                          onOpenTaskJournal
                            ? () => onOpenTaskJournal(task, null)
                            : () => onOpenTaskEditor(task),
                        )
                      : {})}
                    title={
                      isBulkTasksActive
                        ? 'Click to select or deselect task'
                        : 'Double-tap to open Task Progress Journal'
                    }
                    className={`py-3.5 space-y-2.5 cursor-pointer transition-colors ${
                      isTaskBulkSelected
                        ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] -mx-2 px-2 rounded-xl'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        {isBulkTasksActive ? (
                          <BulkSelectCheckbox
                            size="sm"
                            checked={isTaskBulkSelected}
                            onToggle={() => toggleBulkItem(task.id)}
                            label={`task "${task.title}"`}
                            className="mt-0.5"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (locked) {
                                setExpandedTaskIds((prev) => ({ ...prev, [task.id]: true }));
                              }
                              onToggleTask(task);
                            }}
                            title={
                              locked
                                ? `Complete all subtasks first (${subProg.done}/${subProg.total})`
                                : 'Toggle task completed'
                            }
                            aria-label={`Toggle "${task.title}"`}
                            className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              task.completed
                                ? 'bg-[#149E73] border-[#149E73] text-white'
                                : locked
                                  ? 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678]'
                                  : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                            }`}
                          >
                            {task.completed ? (
                              <Check className="w-3 h-3" />
                            ) : locked ? (
                              <Lock className="w-2.5 h-2.5" />
                            ) : null}
                          </button>
                        )}

                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTaskIds((prev) => ({ ...prev, [task.id]: !expanded }))
                            }
                            className="flex items-center gap-1.5 text-left w-full cursor-pointer"
                          >
                            {expanded ? (
                              <ChevronDown className="w-3.5 h-3.5 text-[#5E6678] shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-[#5E6678] shrink-0" />
                            )}
                            <span
                              className={`text-sm font-medium break-words ${
                                task.completed
                                  ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              {task.title}
                            </span>
                          </button>

                          <p className="mt-0.5 pl-5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1.5">
                            <span className={PRIORITY_TEXT_CLASS[effPrio]}>{effPrio}</span>
                            <span>·</span>
                            <span>{task.category}</span>
                            {treeProg.directTotal + subProg.total > 0 && (
                              <>
                                <span>·</span>
                                <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                  {treeProg.directDone + subProg.done}/{treeProg.directTotal + subProg.total} subtasks
                                </span>
                              </>
                            )}
                            {dueLabel && (
                              <>
                                <span>·</span>
                                <span className="font-mono tabular-nums">{dueLabel}</span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {(() => {
                          const tLogs = getTaskJournalLogCount(journalEntries, task.id);
                          const actionItems: TaskRowActionItem[] = [
                            ...(onOpenTaskJournal
                              ? [
                                  {
                                    key: 'journal',
                                    label: 'Progress journal',
                                    icon: <BookOpen className="w-3.5 h-3.5" />,
                                    badge: tLogs > 0 ? tLogs : null,
                                    tone: 'accent' as const,
                                    onSelect: () => onOpenTaskJournal(task, null),
                                  },
                                ]
                              : []),
                            ...(!task.completed
                              ? [
                                  {
                                    key: 'schedule',
                                    label: 'Schedule time block',
                                    icon: <Clock className="w-3.5 h-3.5" />,
                                    onSelect: () => onScheduleTaskBlock(task),
                                  },
                                ]
                              : []),
                            ...(onMoveTask || onReparentTask
                              ? [
                                  {
                                    key: 'move',
                                    label: 'Move task…',
                                    icon: <FolderInput className="w-3.5 h-3.5" />,
                                    onSelect: () => setMovingTask(task),
                                  },
                                ]
                              : []),
                            {
                              key: 'edit',
                              label: 'Edit task',
                              icon: <Pencil className="w-3.5 h-3.5" />,
                              onSelect: () => onOpenTaskEditor(task),
                            },
                            ...(!task.aimOnly
                              ? [
                                  {
                                    key: 'unlink',
                                    label: 'Unlink from milestone',
                                    icon: <Unlink className="w-3.5 h-3.5" />,
                                    tone: 'warning' as const,
                                    onSelect: () =>
                                      void onLinkTaskToMilestone(task, task.aimId ?? aim.id, null),
                                  },
                                ]
                              : []),
                          ];
                          return (
                            <TaskRowActionsMenu
                              items={actionItems}
                              ariaLabel={`Options for "${task.title}"`}
                              size="sm"
                            />
                          );
                        })()}
                        {onDeleteTask && (
                          <button
                            type="button"
                            onClick={() => onDeleteTask(task)}
                            aria-label={`Delete "${task.title}"`}
                            title="Delete task"
                            className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#E13B44] dark:hover:text-[#FF6B72] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {expanded && (
                      <div className="pl-7 space-y-2 cadence-expand-in">
                        {subtasks.length > 0 && (
                          <ul className="space-y-1.5">
                            {subtasks.map((sub, idx) => {
                              const childProg = getSubtaskChildProgress(sub, task);
                              const sPrio = resolveSubtaskPriority(sub, effectiveParent);
                              const sCat = resolveSubtaskCategory(sub, effectiveParent);
                              const children = sub.children ?? [];
                              const isSubBulkActive = isBulkScopeActive(
                                'legacySubtasks',
                                task.id,
                              );
                              const isSubBulkSelected =
                                isSubBulkActive &&
                                isBulkSelected('legacySubtasks', sub.id, task.id);
                              return (
                                <li
                                  key={sub.id}
                                  onClick={
                                    isSubBulkActive
                                      ? (e) => {
                                          e.stopPropagation();
                                          toggleBulkItem(sub.id);
                                        }
                                      : undefined
                                  }
                                  {...(!isSubBulkActive
                                    ? getDoubleTap(
                                        `msub_${task.id}_${sub.id}`,
                                        onOpenTaskJournal
                                          ? () => onOpenTaskJournal(task, sub)
                                          : () => onOpenSubtaskEditor(task, sub),
                                      )
                                    : {})}
                                  title={
                                    isSubBulkActive
                                      ? 'Click to select or deselect subtask'
                                      : 'Double-tap to open Subtask Progress Journal'
                                  }
                                  className={`rounded-lg px-3 py-2 space-y-1.5 cursor-pointer transition-colors ${
                                    isSubBulkSelected
                                      ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A]'
                                      : 'bg-[#F6F7FB]/80 dark:bg-[#171A22]'
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-start gap-2 min-w-0 flex-1">
                                      {isSubBulkActive ? (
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
                                          onClick={() => void onToggleSubtask(task, sub.id)}
                                          aria-label={`Toggle subtask "${sub.title}"`}
                                          className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                            sub.completed
                                              ? 'bg-[#149E73] border-[#149E73] text-white'
                                              : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                                          }`}
                                        >
                                          {sub.completed && <Check className="w-2.5 h-2.5" />}
                                        </button>
                                      )}
                                      <div className="min-w-0">
                                        <p
                                          className={`text-xs break-words ${
                                            sub.completed
                                              ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                              : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                          }`}
                                        >
                                          <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6] mr-1">
                                            #{idx + 1}
                                          </span>
                                          {sub.title}
                                        </p>
                                        <p className="text-[10px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1">
                                          <span className={PRIORITY_TEXT_CLASS[sPrio]}>{sPrio}</span>
                                          <span>·</span>
                                          <span>{sCat}</span>
                                          {childProg.total > 0 && (
                                            <>
                                              <span>·</span>
                                              <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                                {childProg.done}/{childProg.total} subtasks
                                              </span>
                                            </>
                                          )}
                                        </p>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      {(() => {
                                        const sLogs = getTaskJournalLogCount(
                                          journalEntries,
                                          task.id,
                                          sub.id,
                                        );
                                        const subItems: TaskRowActionItem[] = [
                                          ...(onOpenTaskJournal
                                            ? [
                                                {
                                                  key: 'journal',
                                                  label: 'Progress journal',
                                                  icon: <BookOpen className="w-3.5 h-3.5" />,
                                                  badge: sLogs > 0 ? sLogs : null,
                                                  tone: 'accent' as const,
                                                  onSelect: () => onOpenTaskJournal(task, sub),
                                                },
                                              ]
                                            : []),
                                          {
                                            key: 'edit',
                                            label: 'Edit subtask',
                                            icon: <Pencil className="w-3.5 h-3.5" />,
                                            onSelect: () => onOpenSubtaskEditor(task, sub),
                                          },
                                        ];
                                        return (
                                          <TaskRowActionsMenu
                                            items={subItems}
                                            ariaLabel={`Options for subtask "${sub.title}"`}
                                            size="sm"
                                          />
                                        );
                                      })()}
                                      {onDeleteSubtask && (
                                        <button
                                          type="button"
                                          onClick={() => void onDeleteSubtask(task, sub.id)}
                                          aria-label={`Delete subtask "${sub.title}"`}
                                          title="Delete subtask"
                                          className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] dark:hover:text-[#FF6B72] cursor-pointer"
                                        >
                                          <Trash2 className="w-3 h-3" />
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {children.length > 0 && (
                                    <ul className="pl-5 space-y-1">
                                      {children.map((ch, cIdx) => {
                                        const isChildBulkActive = isBulkScopeActive(
                                          'legacySubtaskChildren',
                                          task.id,
                                          sub.id,
                                        );
                                        const isChildBulkSelected =
                                          isChildBulkActive &&
                                          isBulkSelected(
                                            'legacySubtaskChildren',
                                            ch.id,
                                            task.id,
                                            sub.id,
                                          );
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
                                                  void onToggleSubtaskChild(task, sub.id, ch.id)
                                                }
                                                aria-label={`Toggle subtask "${ch.title}"`}
                                                className={`mt-0.5 w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                                  ch.completed
                                                    ? 'bg-[#149E73] border-[#149E73] text-white'
                                                    : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                                                }`}
                                              >
                                                {ch.completed && <Check className="w-2.5 h-2.5" />}
                                              </button>
                                            )}
                                          <span
                                            className={`text-[11px] break-words flex-1 min-w-0 ${
                                              ch.completed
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

                        {onOpenTaskJournal && (
                          <button
                            type="button"
                            onClick={() => onOpenTaskJournal(task, null)}
                            className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
                          >
                            <BookOpen className="w-3.5 h-3.5" />
                            <span>Open task window to add subtasks</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Progress Journal & Timeline */}
        <section
          className={`lg:col-span-5 bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 sm:p-6 space-y-5 ${
            mobileSection === 'tasks' ? 'hidden lg:block' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF]" />
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Progress Journal
              </h2>
            </div>
            <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
              Syncs to main Journal
            </span>
          </div>

          {/* Progress Log Composer */}
          <form
            onSubmit={(e) => void handleLogSubmit(e)}
            className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                autoCapitalize="sentences"
                maxLength={CADENCE_LIMITS.TITLE_MAX}
                value={logTitle}
                onChange={(e) => setLogTitle(capitalizeLeadingLetter(e.target.value))}
                placeholder="Log headline (e.g. Launched MVP)"
                className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
              />
              <input
                type="date"
                value={logDayKey}
                onChange={(e) => setLogDayKey(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-mono text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
              />
            </div>

            <textarea
              rows={3}
              autoCapitalize="sentences"
              maxLength={CADENCE_LIMITS.JOURNAL_CONTENT_MAX}
              value={logContent}
              onChange={(e) => setLogContent(capitalizeLeadingLetter(e.target.value))}
              placeholder="What improved? What did you learn or unblock next?"
              className="w-full px-3 py-2 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />

            <input
              type="text"
              autoCapitalize="sentences"
              maxLength={CADENCE_LIMITS.GRATITUDE_MAX}
              value={logGratitude}
              onChange={(e) => setLogGratitude(capitalizeLeadingLetter(e.target.value))}
              placeholder="Optional win or gratitude note..."
              className="w-full px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <MoodSelector
                  variant="select"
                  mood={logMood}
                  customMood={logCustomMood}
                  customMoods={customMoods}
                  selectClassName="px-2 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[11px] text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                  onChange={(nextMood, nextCustom) => {
                    setLogMood(nextMood);
                    setLogCustomMood(nextCustom);
                  }}
                />
                <select
                  value={logEnergy}
                  onChange={(e) => setLogEnergy(Number(e.target.value))}
                  aria-label="Energy level"
                  className="px-2 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[11px] font-mono text-[#1A1D24] dark:text-[#F2F4F8]"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      Energy {n}/5
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={
                  (!logTitle.trim() && !logContent.trim()) ||
                  isSavingLog ||
                  (logMood === 'OTHER' && !logCustomMood.trim())
                }
                className="px-3.5 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                {isSavingLog ? 'Saving...' : `Log (${progress.progressPercent}%)`}
              </button>
            </div>
          </form>

          {/* Timeline Feed */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#5E6678] dark:text-[#A2ABB9]">
                Progress Timeline ({visibleTimelineEvents.length})
              </h3>
              <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#F6F7FB] dark:bg-[#171A22] border border-[#E7ECF3] dark:border-[#272C38]">
                <button
                  type="button"
                  onClick={() => setTimelineScope('all')}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                    timelineScope === 'all'
                      ? 'bg-white dark:bg-[#232732] text-[#1A1D24] dark:text-[#F2F4F8]'
                      : 'text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  All Days ({timelineEvents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTimelineScope('day')}
                  className={`px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap cursor-pointer ${
                    timelineScope === 'day'
                      ? 'bg-[#149E73] text-white'
                      : 'text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  This Day ({selectedDayEventsCount})
                </button>
              </div>
            </div>

            {visibleTimelineEvents.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] py-2">
                {timelineScope === 'day'
                  ? `No reflections or task events recorded on ${formatDayChipLabel(selectedDayKey)}.`
                  : 'No reflections or completed tasks yet. Every check-in and completed task will build your history here.'}
              </p>
            ) : (
              <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                {visibleTimelineEvents.map((ev) => {
                  const isSelectedEvent = ev.dayKey === selectedDayKey;
                  if (ev.kind === 'journal' && ev.journalEntry) {
                    const entry = ev.journalEntry;
                    const moodMeta = resolveJournalMoodMeta(entry.mood, entry.customMood);
                    const confirming = confirmDeleteLogId === entry.id;
                    return (
                      <li
                        key={ev.id}
                        className={`py-3 space-y-1.5 ${
                          timelineScope === 'all' && isSelectedEvent
                            ? 'bg-[#ECFDF5]/60 dark:bg-[#0D3A2C]/25 -mx-2 px-2 rounded-lg'
                            : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                              {entry.title}
                            </p>
                            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1.5">
                              <span
                                className={`font-mono tabular-nums ${
                                  isSelectedEvent ? 'text-[#149E73] dark:text-[#34D399] font-semibold' : ''
                                }`}
                              >
                                {entry.dayKey}
                              </span>
                              <span>·</span>
                              <span className={moodMeta.toneClass}>{moodMeta.label}</span>
                              <span>·</span>
                              <span className="font-mono tabular-nums">
                                Energy {entry.energyLevel}/5
                              </span>
                              {typeof entry.progressPercent === 'number' && (
                                <>
                                  <span>·</span>
                                  <span className="font-mono tabular-nums font-semibold text-[#149E73] dark:text-[#34D399]">
                                    {entry.progressPercent}%
                                  </span>
                                </>
                              )}
                            </p>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onTogglePinJournal(entry)}
                              aria-label={entry.pinned ? 'Unpin log' : 'Pin log'}
                              className={`p-1 rounded transition-colors cursor-pointer ${
                                entry.pinned
                                  ? 'text-[#149E73] dark:text-[#34D399]'
                                  : 'text-[#5E6678] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                              }`}
                            >
                              <Pin className="w-3 h-3" />
                            </button>
                            {onOpenJournalEntry && (
                              <button
                                type="button"
                                onClick={() => onOpenJournalEntry(entry)}
                                title="Open in Journal"
                                aria-label="Open in Journal"
                                className="p-1 rounded text-[#5E6678] hover:text-[#4772FA] cursor-pointer"
                              >
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                            )}
                            {confirming ? (
                              <div className="inline-flex items-center gap-1 ml-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmDeleteLogId(null);
                                    onDeleteJournalLog(entry);
                                  }}
                                  className="px-2 py-0.5 rounded bg-[#E13B44] text-white text-[10px] font-semibold cursor-pointer"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteLogId(null)}
                                  className="p-0.5 text-[#5E6678] cursor-pointer"
                                  aria-label="Cancel delete"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteLogId(entry.id)}
                                aria-label="Delete log"
                                className="p-1 rounded text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        {entry.content && (
                          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] whitespace-pre-line leading-relaxed">
                            {entry.content}
                          </p>
                        )}
                        {entry.gratitude && (
                          <p className="text-[11px] text-[#0E7A58] dark:text-[#5EEAD4]">
                            Win: {entry.gratitude}
                          </p>
                        )}
                      </li>
                    );
                  }

                  return (
                    <li key={ev.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#149E73] dark:text-[#34D399] shrink-0" />
                        <span className="text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                          {ev.title}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] text-[#5E6678] dark:text-[#A2ABB9] shrink-0">
                        {ev.dayKey}
                      </span>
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
        message="You have unsaved changes entered on this milestone page. Going back now will discard them."
        confirmLabel="Discard & go back"
        cancelLabel="Keep editing"
        onCancel={() => setConfirmBackOpen(false)}
        onConfirm={() => {
          setConfirmBackOpen(false);
          onBack();
        }}
      />

      {(onReparentTask || onMoveTask) && (
        <MoveTaskModal
          open={Boolean(movingTask)}
          aim={aim}
          sourceTask={movingTask}
          tasks={tasks}
          journalEntries={journalEntries}
          blocks={blocks}
          onClose={() => setMovingTask(null)}
          onConfirmReparent={async (src, target) => {
            if (onReparentTask) {
              await onReparentTask(src, target);
            } else if (onMoveTask && target.aimId && target.milestoneId) {
              await onMoveTask(src, {
                kind: 'MAIN',
                aimId: target.aimId,
                milestoneId: target.milestoneId,
              });
            }
          }}
        />
      )}
    </div>
  );
}
