import { useEffect, useMemo, useState, type FormEvent } from 'react';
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
  PauseCircle,
  Pencil,
  Pin,
  PlayCircle,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Unlink,
  X,
} from 'lucide-react';
import {
  buildAimTimeline,
  buildEntityProgressCalendarMonthData,
  capitalizeLeadingLetter,
  computeAimProgress,
  computeMilestoneProgress,
  formatAimHorizonLabel,
  formatDayChipLabel,
  formatDueAtMillis,
  formatDurationShort,
  getSubtaskProgress,
  getTaskCreationDayKey,
  getTaskJournalLogCount,
  getTodayDayKey,
  hasIncompleteSubtasks,
  isGeneralTask,
  resolveEffectiveTaskPriority,
} from '../lib/cadenceLogic';
import { useDoubleTapList } from '../lib/useDoubleTap';
import {
  AIM_HORIZONS,
  CADENCE_LIMITS,
  resolveJournalMoodMeta,
  type AimHorizon,
  type AimItem,
  type AimStatus,
  type JournalEntryItem,
  type JournalMood,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import type { AimPayloadInput, JournalEntryInput } from '../lib/cadenceFirestore';
import { TaskProgressCalendar } from './TaskProgressCalendar';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';
import { MoveTaskModal } from './MoveTaskModal';
import { MoodSelector } from './MoodSelector';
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

interface AimDetailViewProps {
  aim: AimItem;
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  onBack: () => void;
  onEditAim?: (aim: AimItem) => void;
  onUpdateAim?: (aimId: string, input: AimPayloadInput) => Promise<void>;
  onSetAimStatus: (aim: AimItem, status: AimStatus) => Promise<void>;
  onAddMilestone: (aim: AimItem, title: string) => Promise<void>;
  onToggleMilestone: (aim: AimItem, milestoneId: string) => Promise<void>;
  onDeleteMilestone: (aim: AimItem, milestoneId: string) => Promise<void>;
  onOpenMilestone: (aim: AimItem, milestone: SubtaskItem) => void;
  onCreateTaskForAim: (aim: AimItem, title: string) => Promise<void>;
  onCreateChildTask?: (parentTask: TaskItem, title: string) => Promise<void> | void;
  onLinkTaskToAim: (task: TaskItem, aimId: string | null) => Promise<void>;
  onLinkTaskToMilestone?: (
    task: TaskItem,
    aimId: string | null,
    milestoneId: string | null,
  ) => Promise<void>;
  onMoveTask?: (sourceTask: TaskItem, destination: MoveTaskDestination) => Promise<void>;
  onReparentTask?: (sourceTask: TaskItem, target: ReparentTarget) => Promise<void>;
  onToggleTask: (task: TaskItem) => void;
  onDeleteTask?: (task: TaskItem) => void;
  onOpenTaskEditor: (task: TaskItem) => void;
  onScheduleTaskBlock: (task: TaskItem) => void;
  onOpenTaskJournal: (task: TaskItem, subtask?: SubtaskItem | null) => void;
  onCreateJournalLog: (input: JournalEntryInput) => Promise<void>;
  onTogglePinJournal: (entry: JournalEntryItem) => void;
  onDeleteJournalLog: (entry: JournalEntryItem) => void;
  onOpenJournalEntry: (entry: JournalEntryItem) => void;
  customMoods?: string[];
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72] font-semibold',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24] font-semibold',
  LOW: 'text-[#4772FA] dark:text-[#6C92FF] font-semibold',
};

function AimTrendChart({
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
          <span>Goal Trajectory</span>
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
        aria-label="Aim progress trend over time"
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

        {areaPath && <path d={areaPath} className="fill-[#149E73]/10 dark:fill-[#34D399]/10" />}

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
          Save an aim progress log below to start tracking your trajectory over time.
        </p>
      )}
    </div>
  );
}

export function AimDetailView({
  aim,
  tasks,
  blocks,
  journalEntries,
  onBack,
  onEditAim,
  onUpdateAim,
  onSetAimStatus,
  onAddMilestone,
  onToggleMilestone,
  onDeleteMilestone,
  onOpenMilestone,
  onCreateTaskForAim,
  onCreateChildTask,
  onLinkTaskToAim,
  onLinkTaskToMilestone,
  onMoveTask,
  onReparentTask,
  onToggleTask,
  onDeleteTask,
  onOpenTaskEditor,
  onScheduleTaskBlock,
  onOpenTaskJournal,
  onCreateJournalLog,
  onTogglePinJournal,
  onDeleteJournalLog,
  onOpenJournalEntry,
  customMoods = [],
}: AimDetailViewProps) {
  const todayKey = getTodayDayKey();
  const getDoubleTap = useDoubleTapList();
  const {
    isScopeActive: isBulkScopeActive,
    isSelected: isBulkSelected,
    toggleItem: toggleBulkItem,
  } = useBulkSelect();

  const [selectedDayKey, setSelectedDayKey] = useState(todayKey);
  const [calendarMonthKey, setCalendarMonthKey] = useState(todayKey);
  const [timelineScope, setTimelineScope] = useState<'all' | 'day'>('all');
  const [mobileSection, setMobileSection] = useState<'structure' | 'journal'>('structure');

  const [newMilestoneTitle, setNewMilestoneTitle] = useState('');
  const [addingMilestone, setAddingMilestone] = useState(false);

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [addingTask, setAddingTask] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const [linkSearch, setLinkSearch] = useState('');
  const [expandedMilestoneIds, setExpandedMilestoneIds] = useState<Record<string, boolean>>({});
  const [movingTask, setMovingTask] = useState<TaskItem | null>(null);

  // Inline Edit Aim modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editTitle, setEditTitle] = useState(aim.title);
  const [editDesc, setEditDesc] = useState(aim.description ?? '');
  const [editCategory, setEditCategory] = useState(aim.category || 'Personal');
  const [editPriority, setEditPriority] = useState<TaskPriority>(aim.priority ?? 'MEDIUM');
  const [editHorizon, setEditHorizon] = useState<AimHorizon>(aim.horizon ?? '1Y');
  const [editHorizonYears, setEditHorizonYears] = useState<string>(
    aim.horizonYears ? String(aim.horizonYears) : '5',
  );
  const [editTargetDateKey, setEditTargetDateKey] = useState(aim.targetDateKey ?? '');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [initialEditSnapshot, setInitialEditSnapshot] = useState('');
  const [confirmBackOpen, setConfirmBackOpen] = useState(false);

  const currentEditSnapshot = useMemo(
    () =>
      JSON.stringify({
        editTitle,
        editDesc,
        editCategory,
        editPriority,
        editHorizon,
        editHorizonYears,
        editTargetDateKey,
      }),
    [editTitle, editDesc, editCategory, editPriority, editHorizon, editHorizonYears, editTargetDateKey],
  );

  const editDismissGuard = useModalDismissGuard({
    isDirty: editModalOpen && currentEditSnapshot !== initialEditSnapshot,
    onClose: () => setEditModalOpen(false),
    enabled: editModalOpen,
    busy: isSavingEdit,
  });

  function openAimEditor() {
    if (!onUpdateAim) {
      onEditAim?.(aim);
      return;
    }
    const nextTitle = aim.title;
    const nextDesc = aim.description ?? '';
    const nextCat = aim.category || 'Personal';
    const nextPrio: TaskPriority = aim.priority ?? 'MEDIUM';
    const nextHor: AimHorizon = aim.horizon ?? '1Y';
    const nextYears = aim.horizonYears ? String(aim.horizonYears) : '5';
    const nextTarget = aim.targetDateKey ?? '';
    setEditTitle(nextTitle);
    setEditDesc(nextDesc);
    setEditCategory(nextCat);
    setEditPriority(nextPrio);
    setEditHorizon(nextHor);
    setEditHorizonYears(nextYears);
    setEditTargetDateKey(nextTarget);
    setInitialEditSnapshot(
      JSON.stringify({
        editTitle: nextTitle,
        editDesc: nextDesc,
        editCategory: nextCat,
        editPriority: nextPrio,
        editHorizon: nextHor,
        editHorizonYears: nextYears,
        editTargetDateKey: nextTarget,
      }),
    );
    setEditModalOpen(true);
  }

  async function handleSaveAimEdit(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = editTitle.trim();
    if (!cleanTitle || !onUpdateAim || isSavingEdit) return;
    setIsSavingEdit(true);
    try {
      const parsedYears = Number(editHorizonYears);
      await onUpdateAim(aim.id, {
        title: capitalizeLeadingLetter(cleanTitle),
        description: editDesc.trim(),
        category: editCategory.trim() || 'Personal',
        priority: editPriority,
        horizon: editHorizon,
        horizonYears:
          editHorizon === 'YEARS' && Number.isFinite(parsedYears) ? parsedYears : null,
        targetDateKey: editTargetDateKey || null,
        status: aim.status,
        achievedAtMillis: aim.achievedAtMillis ?? null,
        milestones: aim.milestones ?? [],
      });
      setEditModalOpen(false);
    } finally {
      setIsSavingEdit(false);
    }
  }

  // Aim Journal composer
  const [logDayKey, setLogDayKey] = useState(todayKey);
  const [logTitle, setLogTitle] = useState('');
  const [logContent, setLogContent] = useState('');
  const [logGratitude, setLogGratitude] = useState('');
  const [logMood, setLogMood] = useState<JournalMood>('GOOD');
  const [logCustomMood, setLogCustomMood] = useState('');
  const [logEnergy, setLogEnergy] = useState(4);
  const [savingLog, setSavingLog] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedDayKey(todayKey);
    setCalendarMonthKey(todayKey);
    setTimelineScope('all');
    setLogDayKey(todayKey);
  }, [aim.id, todayKey]);

  const progress = useMemo(
    () => computeAimProgress(aim, tasks, blocks, Date.now(), journalEntries),
    [aim, tasks, blocks, journalEntries],
  );

  const childrenMap = useMemo(() => buildChildrenMap(tasks), [tasks]);

  const allAimTasks = useMemo(
    () => tasks.filter((t) => t.aimId === aim.id),
    [tasks, aim.id],
  );

  const allAimTaskIds = useMemo(() => new Set(allAimTasks.map((t) => t.id)), [allAimTasks]);

  const linkedTasks = useMemo(
    () =>
      allAimTasks.filter(
        (t) => !t.milestoneId && (!t.parentTaskId || !allAimTaskIds.has(t.parentTaskId)),
      ),
    [allAimTasks, allAimTaskIds],
  );

  const linkedTasksCompleted = useMemo(
    () => linkedTasks.filter((t) => t.completed).length,
    [linkedTasks],
  );

  const linkableTasks = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    return tasks
      .filter(
        (t) =>
          t.aimId !== aim.id &&
          !t.completed &&
          !isGeneralTask(t) &&
          !t.milestoneId &&
          !t.aimOnly,
      )
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .slice(0, 12);
  }, [tasks, aim.id, linkSearch]);

  const timelineEvents = useMemo(
    () => buildAimTimeline(aim, tasks, journalEntries),
    [aim, tasks, journalEntries],
  );

  const selectedDayEventsCount = useMemo(
    () => timelineEvents.filter((ev) => ev.dayKey === selectedDayKey).length,
    [timelineEvents, selectedDayKey],
  );

  const visibleTimeline = useMemo(
    () =>
      timelineScope === 'day'
        ? timelineEvents.filter((ev) => ev.dayKey === selectedDayKey)
        : timelineEvents,
    [timelineEvents, timelineScope, selectedDayKey],
  );

  const trendPoints = useMemo(() => {
    const pts: Array<{ dayKey: string; percent: number; label: string }> = [];
    for (const j of journalEntries) {
      if (j.aimId !== aim.id) continue;
      if (typeof j.progressPercent === 'number') {
        pts.push({ dayKey: j.dayKey, percent: j.progressPercent, label: j.title });
      }
    }
    return pts;
  }, [journalEntries, aim.id]);

  const calendarData = useMemo(() => {
    const aimTaskIds = new Set(allAimTasks.map((t) => t.id));
    const logsByDay = new Map<string, number>();
    for (const j of journalEntries) {
      if (j.aimId === aim.id || (j.taskId && aimTaskIds.has(j.taskId))) {
        logsByDay.set(j.dayKey, (logsByDay.get(j.dayKey) ?? 0) + 1);
      }
    }
    const blockMinsByDay = new Map<string, number>();
    for (const b of blocks) {
      if (b.aimId === aim.id || (b.linkedTaskId && aimTaskIds.has(b.linkedTaskId))) {
        const dur = Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
        blockMinsByDay.set(b.dayKey, (blockMinsByDay.get(b.dayKey) ?? 0) + dur);
      }
    }
    const creationDayKey = getTaskCreationDayKey(aim, todayKey);
    const completedDayKey =
      aim.status === 'ACHIEVED' && aim.achievedAtMillis
        ? new Date(aim.achievedAtMillis).toISOString().slice(0, 10)
        : null;
    return buildEntityProgressCalendarMonthData({
      creationDayKey,
      targetDayKey: aim.targetDateKey ?? null,
      isCompleted: aim.status === 'ACHIEVED',
      completedDayKey,
      logsByDay,
      blockMinsByDay,
      monthAnchorKey: calendarMonthKey,
      selectedDayKey,
    });
  }, [aim, allAimTasks, journalEntries, blocks, todayKey, calendarMonthKey, selectedDayKey]);

  const selectedDayBlockMinutes = useMemo(() => {
    const aimTaskIds = new Set(allAimTasks.map((t) => t.id));
    let total = 0;
    for (const b of blocks) {
      if (b.dayKey !== selectedDayKey) continue;
      if (b.aimId === aim.id || (b.linkedTaskId && aimTaskIds.has(b.linkedTaskId))) {
        total += Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
      }
    }
    return total;
  }, [blocks, aim.id, allAimTasks, selectedDayKey]);

  const isViewingToday = selectedDayKey === todayKey;
  const selectedDayShort = formatDayChipLabel(selectedDayKey);

  function handleSelectDay(dayKey: string) {
    setSelectedDayKey(dayKey);
    if (dayKey.slice(0, 7) !== calendarMonthKey.slice(0, 7)) {
      setCalendarMonthKey(`${dayKey.slice(0, 7)}-01`);
    }
    setLogDayKey(dayKey);
  }

  async function handleAddMilestoneSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = capitalizeLeadingLetter(newMilestoneTitle.trim());
    if (!clean || addingMilestone) return;
    setAddingMilestone(true);
    try {
      await onAddMilestone(aim, clean);
      setNewMilestoneTitle('');
    } finally {
      setAddingMilestone(false);
    }
  }

  async function handleAddTaskSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = capitalizeLeadingLetter(newTaskTitle.trim());
    if (!clean || addingTask) return;
    setAddingTask(true);
    try {
      await onCreateTaskForAim(aim, clean);
      setNewTaskTitle('');
    } finally {
      setAddingTask(false);
    }
  }

  async function handleSubmitLog(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = logTitle.trim().slice(0, CADENCE_LIMITS.TITLE_MAX);
    if (!cleanTitle || savingLog) return;
    setSavingLog(true);
    try {
      await onCreateJournalLog({
        dayKey: logDayKey || todayKey,
        title: cleanTitle,
        content: logContent.trim().slice(0, CADENCE_LIMITS.JOURNAL_CONTENT_MAX),
        mood: logMood,
        customMood: logMood === 'OTHER' ? logCustomMood.trim() : null,
        energyLevel: logEnergy,
        gratitude: logGratitude.trim().slice(0, CADENCE_LIMITS.GRATITUDE_MAX),
        promptQuestion: '',
        promptAnswer: '',
        tags: [],
        pinned: false,
        aimId: aim.id,
        milestoneId: null,
        taskId: null,
        subtaskId: null,
        progressPercent: progress.overallPercent,
      });
      setLogTitle('');
      setLogContent('');
      setLogGratitude('');
      if (logMood === 'OTHER') setLogCustomMood('');
    } finally {
      setSavingLog(false);
    }
  }

  const milestones = aim.milestones ?? [];
  const isBulkMilestonesActive = isBulkScopeActive('milestones', aim.id);
  const isBulkTasksActive = isBulkScopeActive('tasks');

  const visibleMilestoneIds = useMemo(() => milestones.map((m) => m.id), [milestones]);
  const visibleAimTaskIds = useMemo(() => {
    const ids: string[] = [];
    for (const t of linkedTasks) ids.push(t.id);
    for (const ms of milestones) {
      if (expandedMilestoneIds[ms.id]) {
        for (const t of allAimTasks) {
          if (t.milestoneId === ms.id) ids.push(t.id);
        }
      }
    }
    return ids;
  }, [linkedTasks, milestones, expandedMilestoneIds, allAimTasks]);

  useRegisterBulkVisibleIds('milestones', visibleMilestoneIds, aim.id, null, isBulkMilestonesActive);
  useRegisterBulkVisibleIds('tasks', visibleAimTaskIds, null, null, isBulkTasksActive);

  const hasUnsavedDrafts = Boolean(
    newMilestoneTitle.trim() ||
      newTaskTitle.trim() ||
      logTitle.trim() ||
      logContent.trim() ||
      logGratitude.trim(),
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
      {/* Breadcrumb + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9] min-w-0">
          <button
            type="button"
            onClick={handleRequestBack}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] font-medium whitespace-nowrap cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Aims</span>
          </button>
          <span aria-hidden="true">/</span>
          <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate max-w-[260px]">
            {aim.title}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openAimEditor}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] whitespace-nowrap cursor-pointer transition-colors"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Edit Aim</span>
          </button>
          {aim.status === 'ACTIVE' && (
            <button
              type="button"
              onClick={() => void onSetAimStatus(aim, 'PAUSED')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#D97706] dark:text-[#FBBF24] hover:border-[#D97706] whitespace-nowrap cursor-pointer transition-colors"
            >
              <PauseCircle className="w-3.5 h-3.5" />
              <span>Pause</span>
            </button>
          )}
          {aim.status === 'PAUSED' && (
            <button
              type="button"
              onClick={() => void onSetAimStatus(aim, 'ACTIVE')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:border-[#4772FA] whitespace-nowrap cursor-pointer transition-colors"
            >
              <PlayCircle className="w-3.5 h-3.5" />
              <span>Resume</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void onSetAimStatus(aim, aim.status === 'ACHIEVED' ? 'ACTIVE' : 'ACHIEVED')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
              aim.status === 'ACHIEVED'
                ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]'
                : 'bg-[#149E73] text-white hover:bg-[#108661]'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{aim.status === 'ACHIEVED' ? 'Achieved' : 'Mark Achieved'}</span>
          </button>
        </div>
      </div>

      {/* Hero Summary Card + Overall Rollup + Trend Chart */}
      <section className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-6 space-y-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
            <span>Aim Workspace</span>
            <span aria-hidden="true">·</span>
            <span className={PRIORITY_TEXT_CLASS[aim.priority]}>{aim.priority}</span>
            <span aria-hidden="true">·</span>
            <span>{aim.category}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{formatAimHorizonLabel(aim.horizon, aim.horizonYears)}</span>
            {aim.targetDateKey && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono">
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>Target {aim.targetDateKey}</span>
                </span>
              </>
            )}
          </div>

          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
            {aim.title}
          </h1>

          {aim.description && (
            <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed whitespace-pre-wrap break-words max-w-3xl">
              {aim.description}
            </p>
          )}
        </div>

        {/* Rollup Bar */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
              Overall Goal Progress
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#149E73] dark:text-[#34D399]">
              {progress.overallPercent}%
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#EDF0F7] dark:bg-[#181B22] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                progress.overallPercent >= 100
                  ? 'bg-[#149E73] dark:bg-[#34D399]'
                  : 'bg-[#4772FA] dark:bg-[#6C92FF]'
              }`}
              style={{ width: `${progress.overallPercent}%` }}
            />
          </div>
        </div>

        {/* 4-Card Metrics Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-3.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Overall Progress</p>
            <p className="mt-1 font-display text-xl font-bold font-mono tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {progress.overallPercent}%
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-3.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Milestones</p>
            <p className="mt-1 font-display text-xl font-bold font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
              {progress.doneMilestones}/{progress.totalMilestones}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-3.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">All Tasks</p>
            <p className="mt-1 font-display text-xl font-bold font-mono tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {progress.completedTasks}/{progress.totalTasks}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] p-3.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
              {!isViewingToday ? `Focus (${selectedDayKey.slice(5)})` : 'Focus Time'}
            </p>
            <p className="mt-1 font-display text-xl font-bold font-mono tabular-nums text-[#149E73] dark:text-[#34D399]">
              {selectedDayBlockMinutes > 0
                ? formatDurationShort(selectedDayBlockMinutes)
                : progress.scheduledMinutes > 0 && isViewingToday
                  ? formatDurationShort(progress.scheduledMinutes)
                  : '0m'}
              {progress.scheduledMinutes > 0 && selectedDayBlockMinutes !== progress.scheduledMinutes && (
                <span className="text-xs font-normal text-[#5E6678] dark:text-[#A2ABB9] ml-1.5">
                  ({formatDurationShort(progress.scheduledMinutes)} total)
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Trend Chart */}
        <div className="pt-3 border-t border-[#E7ECF3] dark:border-[#272C38]">
          <AimTrendChart
            points={trendPoints}
            livePercent={progress.overallPercent}
            todayKey={todayKey}
            selectedDayKey={selectedDayKey}
          />
        </div>
      </section>

      {/* Color-Coded Aim Progress Calendar */}
      <TaskProgressCalendar
        data={calendarData}
        selectedDayKey={selectedDayKey}
        todayKey={todayKey}
        onSelectDay={handleSelectDay}
        onChangeMonth={setCalendarMonthKey}
        onJumpToday={() => handleSelectDay(todayKey)}
      />

      {/* Mobile Section Toggle */}
      <div className="lg:hidden inline-flex items-center p-1 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029]">
        <button
          type="button"
          onClick={() => setMobileSection('structure')}
          className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
            mobileSection === 'structure'
              ? 'bg-[#4772FA] text-white'
              : 'text-[#5E6678] dark:text-[#A2ABB9]'
          }`}
        >
          Milestones &amp; Tasks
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
          Journal ({timelineEvents.length})
        </button>
      </div>

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Milestones + Linked Tasks */}
        <div
          className={`lg:col-span-6 space-y-5 ${
            mobileSection === 'structure' ? 'block' : 'hidden lg:block'
          }`}
        >
          {/* Milestones Card */}
          <section className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Milestones
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                {progress.doneMilestones}/{progress.totalMilestones}
              </span>
            </div>

            {milestones.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                Break this aim into concrete milestones below. Each milestone opens its own workspace with nested tasks and a calendar.
              </p>
            ) : (
              <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                {milestones.map((ms) => {
                  const mp = computeMilestoneProgress(ms, allAimTasks, blocks, journalEntries);
                  const msTasks = allAimTasks.filter((t) => t.milestoneId === ms.id);
                  const isExpanded = Boolean(expandedMilestoneIds[ms.id]);
                  const isMsBulkSelected =
                    isBulkMilestonesActive && isBulkSelected('milestones', ms.id, aim.id);
                  return (
                    <li
                      key={ms.id}
                      onClick={
                        isBulkMilestonesActive ? () => toggleBulkItem(ms.id) : undefined
                      }
                      {...(!isBulkMilestonesActive
                        ? getDoubleTap(`aim_ms_${ms.id}`, () => onOpenMilestone(aim, ms))
                        : {})}
                      title={
                        isBulkMilestonesActive
                          ? 'Click to select or deselect milestone'
                          : 'Double-tap to open Milestone Workspace'
                      }
                      className={`py-3 first:pt-0 space-y-2 cursor-pointer transition-colors ${
                        isMsBulkSelected
                          ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] -mx-2 px-2 rounded-xl'
                          : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          {isBulkMilestonesActive ? (
                            <BulkSelectCheckbox
                              size="sm"
                              checked={isMsBulkSelected}
                              onToggle={() => toggleBulkItem(ms.id)}
                              label={`milestone "${ms.title}"`}
                              className="mt-0.5"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => void onToggleMilestone(aim, ms.id)}
                              aria-label={`Toggle milestone "${ms.title}"`}
                              className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                                ms.completed
                                  ? 'bg-[#149E73] border-[#149E73] text-white'
                                  : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                              }`}
                            >
                              {ms.completed && <Check className="w-2.5 h-2.5" />}
                            </button>
                          )}
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-medium break-words ${
                                ms.completed
                                  ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              {ms.title}
                            </p>
                            <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums flex flex-wrap items-center gap-x-1">
                              {msTasks.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedMilestoneIds((prev) => ({
                                      ...prev,
                                      [ms.id]: !isExpanded,
                                    }))
                                  }
                                  className="inline-flex items-center gap-0.5 hover:text-[#4772FA] dark:hover:text-[#6C92FF] cursor-pointer"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="w-3 h-3" />
                                  ) : (
                                    <ChevronRight className="w-3 h-3" />
                                  )}
                                  <span>
                                    {mp.completedTasks}/{mp.totalTasks} tasks
                                  </span>
                                </button>
                              ) : (
                                <span>
                                  {mp.completedTasks}/{mp.totalTasks} tasks
                                </span>
                              )}
                              <span>
                                · {mp.logCount} {mp.logCount === 1 ? 'log' : 'logs'}
                                {ms.targetDateKey ? ` · Target ${ms.targetDateKey}` : ''}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => onOpenMilestone(aim, ms)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer transition-colors"
                          >
                            <span>Open</span>
                            <ArrowUpRight className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteMilestone(aim, ms.id)}
                            aria-label={`Delete milestone "${ms.title}"`}
                            className="p-1 rounded-lg text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pl-6">
                        <div className="flex-1 h-1.5 rounded-full bg-[#EDF0F7] dark:bg-[#181B22] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              mp.progressPercent >= 100
                                ? 'bg-[#149E73] dark:bg-[#34D399]'
                                : 'bg-[#4772FA] dark:bg-[#6C92FF]'
                            }`}
                            style={{ width: `${mp.progressPercent}%` }}
                          />
                        </div>
                        <span className="text-[10px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                          {mp.progressPercent}%
                        </span>
                      </div>

                      {isExpanded && msTasks.length > 0 && (() => {
                        const msIds = new Set(msTasks.map((t) => t.id));
                        const rootMsTasks = msTasks.filter(
                          (t) => !t.parentTaskId || !msIds.has(t.parentTaskId),
                        );
                        return (
                        <ul className="pl-6 pt-1 space-y-1.5">
                          {rootMsTasks.map((mt) => {
                            const mtTree = getTaskTreeProgress(mt, childrenMap);
                            const mtLocked = !mt.completed && (hasIncompleteSubtasks(mt) || mtTree.hasIncompleteChildren);
                            const mtSub = getSubtaskProgress(mt);
                            const isMtBulkSelected =
                              isBulkTasksActive && isBulkSelected('tasks', mt.id);
                            return (
                              <li
                                key={mt.id}
                                onClick={
                                  isBulkTasksActive
                                    ? (e) => {
                                        e.stopPropagation();
                                        toggleBulkItem(mt.id);
                                      }
                                    : undefined
                                }
                                className={`rounded-lg px-2.5 py-1.5 transition-colors ${
                                  isMtBulkSelected
                                    ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] cursor-pointer'
                                    : isBulkTasksActive
                                      ? 'bg-[#F6F7FB]/80 dark:bg-[#171A22] cursor-pointer'
                                      : 'bg-[#F6F7FB]/80 dark:bg-[#171A22]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  {isBulkTasksActive ? (
                                    <BulkSelectCheckbox
                                      size="sm"
                                      checked={isMtBulkSelected}
                                      onToggle={() => toggleBulkItem(mt.id)}
                                      label={`task "${mt.title}"`}
                                    />
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => onToggleTask(mt)}
                                      aria-label={`Toggle "${mt.title}"`}
                                      className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                                        mt.completed
                                          ? 'bg-[#149E73] border-[#149E73] text-white'
                                          : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                                      }`}
                                    >
                                      {mt.completed ? (
                                        <Check className="w-2.5 h-2.5" />
                                      ) : mtLocked ? (
                                        <Lock className="w-2 h-2 text-[#5E6678]" />
                                      ) : null}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isBulkTasksActive) {
                                        toggleBulkItem(mt.id);
                                        return;
                                      }
                                      onOpenTaskJournal(mt, null);
                                    }}
                                    className={`text-left text-[11px] truncate cursor-pointer hover:text-[#4772FA] ${
                                      mt.completed
                                        ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                        : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                    }`}
                                  >
                                    {mt.title}
                                  </button>
                                  {mtTree.directTotal + mtSub.total > 0 && (
                                    <span className="text-[10px] font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF] shrink-0">
                                      {mtTree.directDone + mtSub.done}/{mtTree.directTotal + mtSub.total}
                                    </span>
                                  )}
                                </div>
                                <div
                                  className="flex items-center gap-0.5 shrink-0"
                                  onClick={(e) => e.stopPropagation()}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                  onPointerDown={(e) => e.stopPropagation()}
                                >
                                  <TaskRowActionsMenu
                                    size="sm"
                                    ariaLabel={`Options for "${mt.title}"`}
                                    items={[
                                      {
                                        key: 'journal',
                                        label: 'Progress journal',
                                        icon: <BookOpen className="w-3.5 h-3.5" />,
                                        tone: 'accent',
                                        onSelect: () => onOpenTaskJournal(mt, null),
                                      },
                                      ...(onReparentTask || onMoveTask
                                        ? [
                                            {
                                              key: 'move',
                                              label: 'Move task…',
                                              icon: <FolderInput className="w-3.5 h-3.5" />,
                                              onSelect: () => setMovingTask(mt),
                                            },
                                          ]
                                        : []),
                                      {
                                        key: 'edit',
                                        label: 'Edit task',
                                        icon: <Pencil className="w-3.5 h-3.5" />,
                                        onSelect: () => onOpenTaskEditor(mt),
                                      },
                                    ]}
                                  />
                                  {onDeleteTask && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteTask(mt)}
                                      aria-label={`Delete "${mt.title}"`}
                                      title="Delete task"
                                      className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                        );
                      })()}
                    </li>
                  );
                })}
              </ul>
            )}

            {milestones.length < CADENCE_LIMITS.AIM_MILESTONES_MAX && (
              <form
                onSubmit={(e) => void handleAddMilestoneSubmit(e)}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  autoCapitalize="sentences"
                  value={newMilestoneTitle}
                  maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                  onChange={(e) => setNewMilestoneTitle(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Add milestone..."
                  className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newMilestoneTitle.trim() || addingMilestone}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#4772FA] text-white text-xs font-medium disabled:opacity-45 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </form>
            )}
          </section>

          {/* Linked Tasks Card */}
          <section className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  Linked Tasks
                </h2>
                <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  {linkedTasksCompleted}/{linkedTasks.length}
                </span>
                {allAimTasks.length > linkedTasks.length && (
                  <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
                    · {allAimTasks.length - linkedTasks.length} in milestones
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLinkPickerOpen((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF]" />
                <span>{linkPickerOpen ? 'Close picker' : 'Link existing'}</span>
              </button>
            </div>

            {linkPickerOpen && (
              <div className="rounded-xl bg-[#F6F7FB] dark:bg-[#171A22] p-3 space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#5E6678] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={linkSearch}
                    onChange={(e) => setLinkSearch(e.target.value)}
                    placeholder="Search active tasks to link..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </div>
                {linkableTasks.length === 0 ? (
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                    No matching unlinked tasks found.
                  </p>
                ) : (
                  <ul className="max-h-44 overflow-y-auto divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                    {linkableTasks.map((t) => (
                      <li key={t.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                        <span className="truncate text-[#1A1D24] dark:text-[#F2F4F8]">{t.title}</span>
                        <button
                          type="button"
                          onClick={() => void onLinkTaskToAim(t, aim.id)}
                          className="px-2 py-0.5 rounded-md bg-[#4772FA] text-white text-[11px] font-medium whitespace-nowrap cursor-pointer"
                        >
                          Link
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {linkedTasks.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                No tasks linked to this aim yet. Create one below or link an existing task.
              </p>
            ) : (
              <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                {linkedTasks.map((task) => {
                  const subProg = getSubtaskProgress(task);
                  const treeProg = getTaskTreeProgress(task, childrenMap);
                  const locked = !task.completed && (hasIncompleteSubtasks(task) || treeProg.hasIncompleteChildren);
                  const effPrio = resolveEffectiveTaskPriority(task);
                  const dueLabel = formatDueAtMillis(task.dueAtMillis);
                  const tLogs = getTaskJournalLogCount(journalEntries, task.id);
                  const isTaskBulkSelected =
                    isBulkTasksActive && isBulkSelected('tasks', task.id);
                  return (
                    <li
                      key={task.id}
                      onClick={isBulkTasksActive ? () => toggleBulkItem(task.id) : undefined}
                      {...(!isBulkTasksActive
                        ? getDoubleTap(`aim_task_${task.id}`, () => onOpenTaskJournal(task, null))
                        : {})}
                      title={
                        isBulkTasksActive
                          ? 'Click to select or deselect task'
                          : 'Double-tap to open Task Progress Journal'
                      }
                      className={`py-2.5 cursor-pointer transition-colors ${
                        isTaskBulkSelected
                          ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] -mx-2 px-2 rounded-xl'
                          : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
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
                            onClick={() => onToggleTask(task)}
                            aria-label={`Toggle "${task.title}"`}
                            className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                              task.completed
                                ? 'bg-[#149E73] border-[#149E73] text-white'
                                : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                            }`}
                          >
                            {task.completed ? (
                              <Check className="w-2.5 h-2.5" />
                            ) : locked ? (
                              <Lock className="w-2.5 h-2.5 text-[#5E6678]" />
                            ) : null}
                          </button>
                        )}
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs font-medium break-words ${
                              task.completed
                                ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                            }`}
                          >
                            {task.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1 tabular-nums">
                            <span className={PRIORITY_TEXT_CLASS[effPrio]}>{effPrio}</span>
                            <span aria-hidden="true">·</span>
                            <span>{task.category}</span>
                            {treeProg.directTotal + subProg.total > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[#4772FA] dark:text-[#6C92FF]">
                                  {treeProg.directDone + subProg.done}/{treeProg.directTotal + subProg.total}
                                </span>
                              </>
                            )}
                            {dueLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{dueLabel}</span>
                              </>
                            )}
                          </p>
                          {milestones.length > 0 && !onMoveTask && !onReparentTask && onLinkTaskToMilestone && (
                            <div
                              className="mt-1.5"
                              onClick={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onPointerDown={(e) => e.stopPropagation()}
                            >
                              <select
                                value=""
                                aria-label={`Move "${task.title}" to a milestone`}
                                onChange={(e) => {
                                  const nextMsId = e.target.value;
                                  if (!nextMsId) return;
                                  void onLinkTaskToMilestone(task, aim.id, nextMsId);
                                }}
                                className="max-w-full text-[11px] bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] rounded-lg px-2 py-0.5 text-[#5E6678] dark:text-[#A2ABB9] cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[#4772FA]"
                              >
                                <option value="">Move to milestone…</option>
                                {milestones.map((ms) => (
                                  <option key={ms.id} value={ms.id}>
                                    {ms.title}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        {(() => {
                          const actionItems: TaskRowActionItem[] = [
                            {
                              key: 'journal',
                              label: 'Progress journal',
                              icon: <BookOpen className="w-3.5 h-3.5" />,
                              badge: tLogs > 0 ? tLogs : null,
                              tone: 'accent',
                              onSelect: () => onOpenTaskJournal(task, null),
                            },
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
                            ...(onReparentTask || (milestones.length > 0 && onMoveTask)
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
                                    label: 'Unlink from aim',
                                    icon: <Unlink className="w-3.5 h-3.5" />,
                                    tone: 'warning' as const,
                                    onSelect: () => void onLinkTaskToAim(task, null),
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
                            title="Delete task"
                            aria-label={`Delete "${task.title}"`}
                            className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <form
              onSubmit={(e) => void handleAddTaskSubmit(e)}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                autoCapitalize="sentences"
                value={newTaskTitle}
                maxLength={CADENCE_LIMITS.TITLE_MAX}
                onChange={(e) => setNewTaskTitle(capitalizeLeadingLetter(e.target.value))}
                placeholder="Add task to this aim..."
                className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!newTaskTitle.trim() || addingTask}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#4772FA] text-white text-xs font-medium disabled:opacity-45 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>
          </section>
        </div>

        {/* Right Column: Aim Journal Composer + Timeline */}
        <div
          className={`lg:col-span-6 space-y-5 ${
            mobileSection === 'journal' ? 'block' : 'hidden lg:block'
          }`}
        >
          <form
            onSubmit={(e) => void handleSubmitLog(e)}
            className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-3.5"
          >
            <div className="space-y-0.5">
              <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] inline-flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF]" />
                <span>Aim Progress Log</span>
              </h2>
              <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
                Synced with main Journal · {selectedDayShort} · Snapshot {progress.overallPercent}%
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                autoCapitalize="sentences"
                maxLength={CADENCE_LIMITS.TITLE_MAX}
                value={logTitle}
                onChange={(e) => setLogTitle(capitalizeLeadingLetter(e.target.value))}
                placeholder="Headline (e.g. Secured first advisor)"
                className="sm:col-span-2 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
              />
              <input
                type="date"
                value={logDayKey}
                onChange={(e) => setLogDayKey(e.target.value)}
                className="text-xs font-mono bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
              />
            </div>

            <textarea
              rows={3}
              value={logContent}
              maxLength={CADENCE_LIMITS.JOURNAL_CONTENT_MAX}
              onChange={(e) => setLogContent(e.target.value)}
              placeholder="Reflect on momentum, decisions, or adjustments toward this aim..."
              className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none resize-y"
            />

            <input
              type="text"
              value={logGratitude}
              maxLength={CADENCE_LIMITS.GRATITUDE_MAX}
              onChange={(e) => setLogGratitude(e.target.value)}
              placeholder="Optional win or gratitude note..."
              className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <MoodSelector
                  variant="select"
                  mood={logMood}
                  customMood={logCustomMood}
                  customMoods={customMoods}
                  onChange={(nextMood, nextCustom) => {
                    setLogMood(nextMood);
                    setLogCustomMood(nextCustom);
                  }}
                />
                <select
                  value={logEnergy}
                  onChange={(e) => setLogEnergy(Number(e.target.value))}
                  aria-label="Energy level"
                  className="px-2 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[11px] font-mono text-[#1A1D24] dark:text-[#F2F4F8]"
                >
                  {[1, 2, 3, 4, 5].map((lvl) => (
                    <option key={lvl} value={lvl}>
                      Energy {lvl}/5
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={!logTitle.trim() || savingLog || (logMood === 'OTHER' && !logCustomMood.trim())}
                className="px-4 py-1.5 rounded-xl bg-[#4772FA] hover:bg-[#3A63E6] text-white text-xs font-semibold disabled:opacity-45 whitespace-nowrap cursor-pointer transition-colors"
              >
                {savingLog ? 'Saving...' : 'Save Log'}
              </button>
            </div>
          </form>

          {/* Aim Timeline */}
          <section className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  Aim Timeline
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
                      ? 'bg-white dark:bg-[#232732] text-[#1A1D24] dark:text-[#F2F4F8]'
                      : 'text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  All Days ({timelineEvents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTimelineScope('day')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                    timelineScope === 'day'
                      ? 'bg-[#149E73] text-white'
                      : 'text-[#5E6678] dark:text-[#A2ABB9]'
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
                    ? `No aim logs recorded on ${selectedDayShort}.`
                    : 'No aim journal entries yet. Logs written here, on milestones, or on linked tasks all gather in this timeline.'}
                </p>
                {timelineScope === 'day' && timelineEvents.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTimelineScope('all')}
                    className="text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
                  >
                    Show all {timelineEvents.length} entries
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                {visibleTimeline.map((ev) => {
                  const j = ev.journalEntry;
                  const confirming = j ? confirmDeleteId === j.id : false;
                  const isSelectedEvent = ev.dayKey === selectedDayKey;
                  return (
                    <li
                      key={ev.id}
                      className={`py-3.5 first:pt-1 last:pb-1 space-y-1.5 ${
                        timelineScope === 'all' && isSelectedEvent
                          ? 'bg-[#ECFDF5]/60 dark:bg-[#0D3A2C]/25 -mx-3 px-3 rounded-xl'
                          : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] tabular-nums">
                            <span
                              className={`font-mono ${
                                isSelectedEvent ? 'text-[#149E73] dark:text-[#34D399] font-semibold' : ''
                              }`}
                            >
                              {ev.dayKey}
                            </span>
                            {j && (() => {
                              const moodMeta = resolveJournalMoodMeta(j.mood, j.customMood);
                              return (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className={`font-medium ${moodMeta.toneClass}`}>
                                    {moodMeta.label}
                                  </span>
                                </>
                              );
                            })()}
                            {ev.contextLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#4772FA] dark:text-[#6C92FF] font-medium">
                                  {ev.contextLabel}
                                </span>
                              </>
                            )}
                            {typeof ev.progressPercent === 'number' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono font-semibold text-[#149E73] dark:text-[#34D399]">
                                  {ev.progressPercent}%
                                </span>
                              </>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                            {ev.title}
                          </p>
                        </div>

                        {j && (
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onTogglePinJournal(j)}
                              aria-label={j.pinned ? 'Unpin entry' : 'Pin entry'}
                              className={`p-1 rounded-lg cursor-pointer ${
                                j.pinned ? 'text-[#4772FA]' : 'text-[#5E6678] hover:text-[#1A1D24]'
                              }`}
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenJournalEntry(j)}
                              title="Open in main Journal"
                              className="p-1 rounded-lg text-[#5E6678] hover:text-[#4772FA] cursor-pointer"
                            >
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            </button>
                            {confirming ? (
                              <div className="inline-flex items-center gap-1 ml-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onDeleteJournalLog(j);
                                    setConfirmDeleteId(null);
                                  }}
                                  className="px-2 py-0.5 rounded-md bg-[#E13B44] text-white text-[10px] font-medium cursor-pointer"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-0.5 rounded-md border border-[#D5DCE6] dark:border-[#343A48] text-[10px] text-[#5E6678] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(j.id)}
                                aria-label={`Delete "${j.title}"`}
                                className="p-1 rounded-lg text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {ev.subtitle && (
                        <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] whitespace-pre-wrap break-words leading-relaxed">
                          {ev.subtitle}
                        </p>
                      )}
                      {j?.gratitude && (
                        <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                          <span className="font-medium text-[#149E73] dark:text-[#34D399]">Win: </span>
                          {j.gratitude}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Inline Edit Aim Modal */}
      {editModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
          onMouseDown={editDismissGuard.handleBackdropMouseDown}
          onClick={editDismissGuard.handleBackdropClick}
        >
          <form
            onSubmit={handleSaveAimEdit}
            className="w-full max-w-lg rounded-2xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Edit Aim
              </h2>
              <button
                type="button"
                onClick={editDismissGuard.handleRequestClose}
                aria-label="Close"
                className="p-1 rounded-lg text-[#5E6678] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-[#5E6678] dark:text-[#A2ABB9]">Title</span>
                <input
                  type="text"
                  required
                  maxLength={CADENCE_LIMITS.TITLE_MAX}
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#14171D] text-sm text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-medium text-[#5E6678] dark:text-[#A2ABB9]">Description</span>
                <textarea
                  rows={3}
                  maxLength={CADENCE_LIMITS.AIM_DESC_MAX}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#14171D] text-xs text-[#1A1D24] dark:text-[#F2F4F8] resize-y"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-[#5E6678] dark:text-[#A2ABB9]">Category</span>
                  <input
                    type="text"
                    maxLength={CADENCE_LIMITS.CATEGORY_MAX}
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#14171D] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-[#5E6678] dark:text-[#A2ABB9]">Priority</span>
                  <select
                    value={editPriority}
                    onChange={(e) => setEditPriority(e.target.value as TaskPriority)}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#14171D] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    <option value="HIGH">High</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="LOW">Low</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-[#5E6678] dark:text-[#A2ABB9]">Horizon</span>
                  <select
                    value={editHorizon}
                    onChange={(e) => setEditHorizon(e.target.value as AimHorizon)}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#14171D] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    {AIM_HORIZONS.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-[#5E6678] dark:text-[#A2ABB9]">Target Date</span>
                  <input
                    type="date"
                    value={editTargetDateKey}
                    onChange={(e) => setEditTargetDateKey(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#14171D] text-xs font-mono text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>
              </div>

              {editHorizon === 'YEARS' && (
                <label className="block space-y-1">
                  <span className="font-medium text-[#5E6678] dark:text-[#A2ABB9]">Years</span>
                  <input
                    type="number"
                    min={CADENCE_LIMITS.AIM_YEARS_MIN}
                    max={CADENCE_LIMITS.AIM_YEARS_MAX}
                    value={editHorizonYears}
                    onChange={(e) => setEditHorizonYears(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#14171D] text-xs font-mono text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={editDismissGuard.handleRequestClose}
                className="px-3.5 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit || !editTitle.trim()}
                className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3A63E6] disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                {isSavingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      <DiscardConfirmDialog
        open={editDismissGuard.isConfirmOpen}
        onCancel={editDismissGuard.cancelClose}
        onConfirm={editDismissGuard.confirmDiscard}
      />

      <DiscardConfirmDialog
        open={confirmBackOpen}
        title="Leave with unsaved drafts?"
        message="You have unsaved text entered on this aim page. Going back now will discard it."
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
