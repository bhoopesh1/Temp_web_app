import { useMemo, useState } from 'react';
import { useDoubleTapList } from '../lib/useDoubleTap';
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckSquare,
  Clock,
  Flame,
  Link2,
  Lock,
  Pencil,
  Plus,
  Repeat,
  Target,
} from 'lucide-react';
import {
  computeAimProgress,
  computeDashboardMetrics,
  computeGeneralTaskStreak,
  computeJournalMetrics,
  countTaskSubtaskSteps,
  filterAndSortAims,
  formatAimHorizonShort,
  formatDueAtMillis,
  formatRange,
  formatTaskCategoryDisplay,
  getSubtaskProgressForDay,
  getTodayDayKey,
  hasIncompleteSubtasksForDay,
  isGeneralTask,
  isTaskCompletedForDay,
  isTaskOverdue,
  resolveEffectiveTaskPriority,
  usesPriorityBySubtasks,
} from '../lib/cadenceLogic';
import { buildChildrenMap, getTaskTreeProgress } from '../lib/taskTreeLogic';
import type { TimeBlockInput } from '../lib/cadenceFirestore';
import {
  type AimItem,
  type CadenceTab,
  type JournalEntryItem,
  type MotivationItem,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import { TimeBlockPopover } from './TimeBlockPopover';
import { WeeklyCompletedModal } from './WeeklyCompletedModal';
import { TaskRowActionsMenu, type TaskRowActionItem } from './TaskRowActionsMenu';
import {
  DragGripHandle,
  buildReorderMenuItems,
  reorderIdsByIndex,
  useDragReorderList,
} from './DragReorder';
import {
  BulkSelectCheckbox,
  useBulkSelect,
  useRegisterBulkVisibleIds,
} from './BulkSelectContext';

interface DashboardViewProps {
  tasks: TaskItem[];
  allTasks?: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  aims?: AimItem[];
  motivations?: MotivationItem[];
  motivationLabel?: string;
  onOpenMotivation?: () => void;
  scheduledBlockTaskIds: Set<string>;
  onToggleTask: (task: TaskItem) => void;
  onToggleSubtask: (task: TaskItem, subtaskId: string) => Promise<void>;
  onToggleSubtaskChild?: (task: TaskItem, subtaskId: string, childId: string) => Promise<void>;
  onAddSubtask: (task: TaskItem, title: string) => Promise<void>;
  onDeleteSubtask?: (task: TaskItem, subtaskId: string) => Promise<void>;
  onReorderSubtasks?: (task: TaskItem, fromIndex: number, toIndex: number) => Promise<void>;
  onReorderTasks?: (orderedTaskIds: string[]) => Promise<void> | void;
  onToggleBlockCompleted?: (block: TimeBlockItem) => void;
  onUpdateBlock?: (
    blockId: string,
    input: TimeBlockInput & { completed: boolean },
  ) => Promise<void>;
  onDeleteBlock?: (block: TimeBlockItem) => void;
  onOpenTaskEditor: (task: TaskItem) => void;
  onOpenSubtaskEditor?: (task: TaskItem, subtask: SubtaskItem) => void;
  onOpenTaskJournal?: (task: TaskItem, subtask?: SubtaskItem | null) => void;
  onOpenActiveOverdueModal: (mode: 'active' | 'overdue') => void;
  onNavigate: (tab: CadenceTab) => void;
  onQuickNewTask: () => void;
  onScheduleTaskAsBlock: (task: TaskItem) => void;
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

export function DashboardView({
  tasks,
  allTasks,
  blocks,
  journalEntries,
  aims = [],
  motivations: _motivations = [],
  motivationLabel,
  onOpenMotivation,
  scheduledBlockTaskIds,
  onToggleTask,
  onToggleSubtask,
  onToggleSubtaskChild: _onToggleSubtaskChild,
  onAddSubtask,
  onDeleteSubtask,
  onReorderSubtasks,
  onReorderTasks,
  onToggleBlockCompleted,
  onUpdateBlock,
  onDeleteBlock,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
  onOpenTaskJournal,
  onOpenActiveOverdueModal,
  onNavigate,
  onQuickNewTask,
  onScheduleTaskAsBlock,
}: DashboardViewProps) {
  const getDoubleTap = useDoubleTapList();
  const {
    isScopeActive: isBulkScopeActive,
    isSelected: isBulkSelected,
    toggleItem: toggleBulkItem,
  } = useBulkSelect();
  const isBulkTasksActive = isBulkScopeActive('tasks');
  const [activePopover, setActivePopover] = useState<{
    blockId: string;
    anchorEl: HTMLElement;
  } | null>(null);
  const [selectedWeeklyDoneDayKey, setSelectedWeeklyDoneDayKey] = useState<string | null>(null);

  const nowMillis = Date.now();
  const todayKey = getTodayDayKey();
  const metrics = computeDashboardMetrics(tasks, nowMillis);
  const journalMetrics = computeJournalMetrics(journalEntries, todayKey);
  const childrenMap = useMemo(
    () => buildChildrenMap(allTasks ?? tasks),
    [allTasks, tasks],
  );
  const visibleFocusTaskIds = useMemo(
    () => metrics.focusTasks.map((t) => t.id),
    [metrics.focusTasks],
  );
  useRegisterBulkVisibleIds('tasks', visibleFocusTaskIds, null, null, isBulkTasksActive);

  const focusDrag = useDragReorderList(
    visibleFocusTaskIds,
    (fromIdx, toIdx) => {
      if (!onReorderTasks) return;
      void onReorderTasks(reorderIdsByIndex(visibleFocusTaskIds, fromIdx, toIdx));
    },
    !isBulkTasksActive && Boolean(onReorderTasks),
  );
  const topActiveAims = useMemo(
    () => filterAndSortAims(aims, 'ACTIVE').slice(0, 3),
    [aims],
  );
  const resolvedMotivationLabel = motivationLabel?.trim() || 'Motivation';
  const todayBlocks = blocks
    .filter((b) => b.dayKey === todayKey)
    .sort((a, b) => a.startMinuteOfDay - b.startMinuteOfDay);

  const taskMap = useMemo(() => {
    const map: Record<string, TaskItem> = {};
    for (const t of tasks) map[t.id] = t;
    return map;
  }, [tasks]);

  const aimMap = useMemo(() => {
    const map: Record<string, AimItem> = {};
    for (const a of aims) map[a.id] = a;
    return map;
  }, [aims]);

  const activePopoverBlock = activePopover
    ? blocks.find((b) => b.id === activePopover.blockId) ?? null
    : null;
  const activePopoverTask = activePopoverBlock?.linkedTaskId
    ? taskMap[activePopoverBlock.linkedTaskId]
    : undefined;
  const activePopoverSubtask =
    activePopoverBlock?.linkedSubtaskId && activePopoverTask
      ? (activePopoverTask.subtasks ?? []).find(
          (s) => s.id === activePopoverBlock.linkedSubtaskId,
        )
      : undefined;
  const activePopoverAimId =
    activePopoverBlock?.aimId ?? activePopoverTask?.aimId ?? null;
  const activePopoverAim = activePopoverAimId ? aimMap[activePopoverAimId] : undefined;

  const maxWeeklyCount = Math.max(
    1,
    ...metrics.weeklySeries.map((pt) => pt.completedCount),
  );



  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Motivation Label Trigger (Open button or double-tap) */}
      {onOpenMotivation && (
        <section
          aria-label={resolvedMotivationLabel}
          {...getDoubleTap('dashboard_motivation_strip', onOpenMotivation)}
          className="bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] hover:border-[#BFC9DC] dark:hover:border-[#3A4357] rounded-2xl px-5 py-3.5 select-none transition-colors duration-150 cursor-pointer flex items-center justify-between gap-4"
        >
          <span className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] min-w-0 break-words">
            {resolvedMotivationLabel}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenMotivation();
            }}
            className="inline-flex items-center gap-1 shrink-0 text-xs font-semibold text-[#4772FA] dark:text-[#6C92FF] hover:text-[#3860DF] dark:hover:text-[#80A2FF] whitespace-nowrap cursor-pointer transition-colors duration-150"
          >
            <span>Open</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>
      )}

      {/* Today's Progress + Quick Actions Banner */}
      <section className="bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#5E6678] dark:text-[#9CA5B4]">
                Today&apos;s Progress
              </p>
              <p className="font-display text-2xl font-bold tracking-tight text-[#1A1D24] dark:text-[#F2F4F8] mt-0.5 tabular-nums">
                {metrics.todayCompleted} of {metrics.todayTotal}{' '}
                {metrics.todayTotal === 1 ? 'task' : 'tasks'} done
              </p>
            </div>
            <span className="font-display text-2xl font-bold tabular-nums text-[#149E73] dark:text-[#34D399]">
              {metrics.todayPercentage}%
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[#EDF0F7] dark:bg-[#232834] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#149E73] dark:bg-[#34D399] transition-all duration-300 ease-out"
              style={{ width: `${metrics.todayPercentage}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onQuickNewTask}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:hover:bg-[#80A2FF] dark:text-[#0B2066] text-white text-xs font-semibold whitespace-nowrap shadow-xs transition-colors duration-150 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>New task</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('blocks')}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#181B22] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors duration-150 cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF]" />
            <span>Time block</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('journal')}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#181B22] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors duration-150 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#149E73] dark:text-[#34D399]" />
            <span>Reflect</span>
          </button>
        </div>
      </section>

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div
          onDoubleClick={() => onOpenActiveOverdueModal('active')}
          title="Double-tap to view Active Tasks Today"
          className="group bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] hover:border-[#4772FA]/70 dark:hover:border-[#6C92FF]/60 rounded-2xl p-4 sm:p-5 cursor-pointer select-none transition-colors duration-150"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#5E6678] dark:text-[#9CA5B4]">
              Active Tasks Today
            </p>
            <ArrowRight className="w-3.5 h-3.5 text-[#5E6678]/40 dark:text-[#8E97A6]/40 group-hover:text-[#4772FA] dark:group-hover:text-[#6C92FF] transition-colors shrink-0" />
          </div>
          <p className="mt-1.5 font-display text-3xl font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
            {metrics.activeTodayCount}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6]">
            {metrics.highPriorityToday} High · {metrics.mediumPriorityToday} Med ·{' '}
            {metrics.lowPriorityToday} Low
          </p>
        </div>

        <div className="bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-[#5E6678] dark:text-[#9CA5B4]">Completed</p>
          <p className="mt-1.5 font-display text-3xl font-semibold tabular-nums text-[#149E73] dark:text-[#34D399]">
            {metrics.completedTotal}
          </p>
          <p className="mt-1 text-xs text-[#5E6678] dark:text-[#8E97A6] tabular-nums">
            {todayBlocks.length} {todayBlocks.length === 1 ? 'block' : 'blocks'} planned today
          </p>
        </div>

        <div
          onDoubleClick={() => onOpenActiveOverdueModal('overdue')}
          title="Double-tap to view Overdue Tasks"
          className="group bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] hover:border-[#E13B44]/60 rounded-2xl p-4 sm:p-5 cursor-pointer select-none transition-colors duration-150"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#5E6678] dark:text-[#9CA5B4]">Overdue</p>
            <ArrowRight className="w-3.5 h-3.5 text-[#5E6678]/40 dark:text-[#8E97A6]/40 group-hover:text-[#E13B44] dark:group-hover:text-[#FF6B72] transition-colors shrink-0" />
          </div>
          <p
            className={`mt-1.5 font-display text-3xl font-semibold tabular-nums ${
              metrics.overdueCount > 0
                ? 'text-[#E13B44] dark:text-[#FF6B72]'
                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
            }`}
          >
            {metrics.overdueCount}
          </p>
          <button
            type="button"
            onClick={() => onOpenActiveOverdueModal('overdue')}
            className="mt-1 text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
          >
            {metrics.overdueCount > 0 ? 'Review overdue tasks' : 'All deadlines on track'}
          </button>
        </div>

        <div className="bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] rounded-2xl p-4 sm:p-5">
          <p className="text-xs font-medium text-[#5E6678] dark:text-[#9CA5B4]">Journal Streak</p>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <p className="font-display text-3xl font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {journalMetrics.currentStreak}d
            </p>
            <Flame className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24]" />
          </div>
          <p className="mt-1 text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6]">
            Best {journalMetrics.longestStreak}d · {journalMetrics.entriesThisWeek} this week
          </p>
        </div>
      </div>

      {/* Main 2-Column Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Weekly Momentum + Today's Time Blocks */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                This Week (Sun–Sat)
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6]">
                {metrics.weeklySeries.reduce((acc, pt) => acc + pt.completedCount, 0)} done
              </span>
            </div>

            <div className="h-40 flex items-end justify-between gap-2 pt-4">
              {metrics.weeklySeries.map((pt) => {
                const heightPct = Math.round((pt.completedCount / maxWeeklyCount) * 100);
                const isToday = pt.dayKey === todayKey;
                return (
                  <button
                    key={pt.dayKey}
                    type="button"
                    onClick={() => setSelectedWeeklyDoneDayKey(pt.dayKey)}
                    title={`${pt.label} (${pt.dayKey}): ${pt.completedCount} completed — click to view details`}
                    aria-label={`${pt.label}, ${pt.completedCount} completed. View completed items for ${pt.dayKey}`}
                    className="group flex-1 flex flex-col items-center gap-2 h-full justify-end rounded-lg py-1 -my-1 hover:bg-[#F3F5FA] dark:hover:bg-[#232834]/70 transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-[#4772FA] cursor-pointer"
                  >
                    <span
                      className={`text-[11px] font-mono tabular-nums transition-colors ${
                        pt.completedCount > 0
                          ? isToday
                            ? 'text-[#4772FA] dark:text-[#6C92FF] font-semibold'
                            : 'text-[#1A1D24] dark:text-[#E5E9F0]'
                          : 'text-[#5E6678]/60 dark:text-[#8E97A6]/50'
                      }`}
                    >
                      {pt.completedCount}
                    </span>
                    <div className="w-full max-w-[34px] h-24 bg-[#F1F4F9] dark:bg-[#232834]/80 rounded-lg flex items-end overflow-hidden border-b border-[#DCE2EC] dark:border-[#343C4E]">
                      <div
                        className={`w-full rounded-t-md transition-all duration-300 ease-out ${
                          isToday
                            ? 'bg-[#4772FA] group-hover:bg-[#3860DF] dark:bg-[#6C92FF]'
                            : 'bg-[#149E73] group-hover:bg-[#0F835F] dark:bg-[#34D399]'
                        }`}
                        style={{
                          height: `${pt.completedCount > 0 ? Math.max(12, heightPct) : 0}%`,
                        }}
                      />
                    </div>
                    <span
                      className={`text-[11px] ${
                        isToday
                          ? 'font-semibold text-[#4772FA] dark:text-[#6C92FF]'
                          : 'text-[#5E6678] dark:text-[#8E97A6]'
                      }`}
                    >
                      {pt.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Today&apos;s Time Blocks
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('blocks')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
              >
                <span>Open Blocks</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {todayBlocks.length === 0 ? (
              <div className="py-6 text-center space-y-2 border border-dashed border-[#D5DCE6] dark:border-[#343A48] rounded-xl">
                <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9]">
                  No time blocks scheduled for today yet.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('blocks')}
                  className="px-3.5 py-2 rounded-lg bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA] text-xs font-medium cursor-pointer"
                >
                  Plan Today&apos;s Blocks
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                {todayBlocks.slice(0, 4).map((b) => {
                  const linkedTask = b.linkedTaskId ? taskMap[b.linkedTaskId] : undefined;
                  const isPopoverOpen = activePopover?.blockId === b.id;
                  const linkedSubProgress = linkedTask
                    ? getSubtaskProgressForDay(linkedTask, todayKey)
                    : null;

                  return (
                    <div
                      key={b.id}
                      onClick={(e) => {
                        const targetEl = e.currentTarget;
                        setActivePopover((prev) =>
                          prev?.blockId === b.id ? null : { blockId: b.id, anchorEl: targetEl },
                        );
                      }}
                      onDoubleClick={() => {
                        setActivePopover(null);
                        const linkedSub =
                          b.linkedSubtaskId && linkedTask
                            ? (linkedTask.subtasks ?? []).find((s) => s.id === b.linkedSubtaskId)
                            : undefined;
                        if (linkedTask && linkedSub && onOpenSubtaskEditor) {
                          onOpenSubtaskEditor(linkedTask, linkedSub);
                        } else if (linkedTask) {
                          onOpenTaskEditor(linkedTask);
                        } else {
                          onNavigate('blocks');
                        }
                      }}
                      className={`py-3 px-2 -mx-2 rounded-xl space-y-2 cursor-pointer select-none transition-colors ${
                        isPopoverOpen
                          ? 'bg-[#E7EEFF]/55 dark:bg-[#1E326E]/35'
                          : 'hover:bg-[#F6F7FB] dark:hover:bg-[#232732]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-medium truncate ${
                              b.completed
                                ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                            }`}
                          >
                            {b.title}
                          </p>
                          <p className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] mt-0.5 flex flex-wrap items-center gap-1.5">
                            <span>{formatRange(b.startMinuteOfDay, b.durationMinutes)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{b.category}</span>
                            {linkedTask && linkedSubProgress && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF]">
                                  <Link2 className="w-3 h-3" />
                                  <span>
                                    {linkedSubProgress.done}/{linkedSubProgress.total} subtasks
                                  </span>
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                        <span className={`text-xs font-medium ${PRIORITY_TEXT_CLASS[b.priority]}`}>
                          {b.priority}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF]" />
                <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  Long-Term Aims
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('aims')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
              >
                <span>Open Aims</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {topActiveAims.length === 0 ? (
              <div className="py-5 text-center space-y-2 border border-dashed border-[#D5DCE6] dark:border-[#343A48] rounded-xl">
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  Categorize long-term goals and link daily tasks to them.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('aims')}
                  className="px-3.5 py-2 rounded-lg bg-[#E7EEFF] dark:bg-[#1E3272] text-[#153494] dark:text-[#DCE6FF] text-xs font-medium cursor-pointer"
                >
                  Set an Aim
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {topActiveAims.map((aim) => {
                  const prog = computeAimProgress(aim, tasks, blocks, nowMillis);
                  return (
                    <button
                      key={aim.id}
                      type="button"
                      onClick={() => onNavigate('aims')}
                      className="w-full text-left p-3.5 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] hover:border-[#4772FA] space-y-2 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                          {aim.title}
                        </span>
                        <span className="text-xs font-mono font-semibold tabular-nums text-[#149E73] dark:text-[#34D399] shrink-0">
                          {prog.overallPercent}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                        <span>
                          {aim.category} · {formatAimHorizonShort(aim.horizon, aim.horizonYears)}
                        </span>
                        <span className="font-mono tabular-nums">
                          {prog.doneMilestones}/{prog.totalMilestones} ms · {prog.completedTasks}/
                          {prog.totalTasks} tasks
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-[#EDF0F7] dark:bg-[#232732] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#4772FA] dark:bg-[#6C92FF] transition-all duration-300"
                          style={{ width: `${prog.overallPercent}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Focus Tasks + Daily Reflection */}
        <div className="lg:col-span-7 space-y-6">
          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Focus Queue
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
              >
                <span>All Tasks</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {metrics.focusTasks.length === 0 ? (
              <div className="py-8 text-center space-y-2 border border-dashed border-[#D5DCE6] dark:border-[#343A48] rounded-xl">
                <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9]">
                  Your focus queue is clear.
                </p>
                <button
                  type="button"
                  onClick={onQuickNewTask}
                  className="px-4 py-2 rounded-lg bg-[#4772FA] hover:bg-[#3A61DC] dark:bg-[#6C92FF] dark:text-[#0B2066] text-white text-xs font-medium cursor-pointer"
                >
                  Add a Task
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
                {metrics.focusTasks.map((task, taskIdx) => {
                  const isGeneral = isGeneralTask(task);
                  const doneToday = isTaskCompletedForDay(task, todayKey);
                  const effectivePriority = resolveEffectiveTaskPriority(task);
                  const autoPriority = usesPriorityBySubtasks(task);
                  const stepCounts = countTaskSubtaskSteps(task);
                  const streak = isGeneral ? computeGeneralTaskStreak(task, todayKey) : 0;
                  const overdue = isTaskOverdue(task, nowMillis);
                  const dueText = formatDueAtMillis(task.dueAtMillis);
                  const { done: doneSubs, total: totalSubs } = getSubtaskProgressForDay(
                    task,
                    todayKey,
                  );
                  const treeProg = getTaskTreeProgress(task, childrenMap);
                  const combinedDone = treeProg.directDone + doneSubs;
                  const combinedTotal = treeProg.directTotal + totalSubs;
                  const lockedBySubtasks =
                    !doneToday &&
                    (hasIncompleteSubtasksForDay(task, todayKey) || treeProg.hasIncompleteChildren);
                  const inBlocks = scheduledBlockTaskIds.has(task.id);
                  const isTaskBulkSelected =
                    isBulkTasksActive && isBulkSelected('tasks', task.id);
                  const dragRow = focusDrag.getRowProps(task.id, taskIdx);

                  return (
                    <div
                      key={task.id}
                      draggable={dragRow.draggable}
                      onDragStart={dragRow.onDragStart}
                      onDragOver={dragRow.onDragOver}
                      onDragLeave={dragRow.onDragLeave}
                      onDrop={dragRow.onDrop}
                      onDragEnd={dragRow.onDragEnd}
                      onClick={isBulkTasksActive ? () => toggleBulkItem(task.id) : undefined}
                      {...(!isBulkTasksActive
                        ? getDoubleTap(
                            `dtask_${task.id}`,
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
                      className={`py-3.5 cursor-pointer select-none transition-colors ${
                        isTaskBulkSelected
                          ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] -mx-2 px-2 rounded-xl'
                          : 'hover:bg-[#F7F8FC] dark:hover:bg-[#20242F]/70'
                      } ${dragRow.className}`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          {focusDrag.isEnabled && (
                            <div className="mt-0.5">
                              <DragGripHandle
                                ariaLabel={`Reorder "${task.title}"`}
                                {...focusDrag.getHandleProps(task.id)}
                              />
                            </div>
                          )}
                          {isBulkTasksActive ? (
                            <BulkSelectCheckbox
                              checked={isTaskBulkSelected}
                              onToggle={() => toggleBulkItem(task.id)}
                              label={`task "${task.title}"`}
                              className="mt-0.5"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleTask(task);
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                              title={
                                lockedBySubtasks
                                  ? `Complete all subtasks first (${combinedDone}/${combinedTotal} done)`
                                  : doneToday
                                    ? `Mark "${task.title}" incomplete`
                                    : `Complete "${task.title}"`
                              }
                              aria-label={`Complete "${task.title}"`}
                              className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                                doneToday
                                  ? 'bg-[#149E73] border-[#149E73] text-white'
                                  : lockedBySubtasks
                                    ? 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[#5E6678] dark:text-[#A2ABB9]'
                                    : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA]'
                              }`}
                            >
                              {doneToday ? (
                                <Check className="w-3.5 h-3.5" />
                              ) : lockedBySubtasks ? (
                                <Lock className="w-3 h-3" />
                              ) : null}
                            </button>
                          )}
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-medium truncate ${
                                doneToday
                                  ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              {task.title}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                              <span className={PRIORITY_TEXT_CLASS[effectivePriority]}>
                                {effectivePriority}
                              </span>
                              {autoPriority && (
                                <span className="font-mono tabular-nums text-[11px] opacity-80">
                                  Auto · {stepCounts.total}
                                </span>
                              )}
                              <span aria-hidden="true">·</span>
                              <span>{formatTaskCategoryDisplay(task.category, task.taskType)}</span>
                              {isGeneral && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] font-medium">
                                    <Repeat className="w-3 h-3" />
                                    <span>Daily</span>
                                  </span>
                                  {streak > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono tabular-nums text-[#D97706] dark:text-[#FBBF24]">
                                        {streak}d streak
                                      </span>
                                    </>
                                  )}
                                </>
                              )}
                              {dueText && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={`font-mono tabular-nums ${
                                      overdue
                                        ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium'
                                        : ''
                                    }`}
                                  >
                                    {overdue ? 'Overdue · ' : ''}
                                    {dueText}
                                  </span>
                                </>
                              )}
                              {combinedTotal > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                    <CheckSquare className="w-3 h-3" />
                                    <span>
                                      {combinedDone}/{combinedTotal}
                                    </span>
                                  </span>
                                </>
                              )}
                              {inBlocks && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[#149E73] dark:text-[#34D399] font-medium">
                                    In blocks
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onScheduleTaskAsBlock(task)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5 text-[#5E6678] dark:text-[#A2ABB9]" />
                            <span>Block Time</span>
                          </button>
                          {(() => {
                            const actionItems: TaskRowActionItem[] = [
                              ...(onOpenTaskJournal
                                ? [
                                    {
                                      key: 'journal',
                                      label: 'Progress journal',
                                      icon: <BookOpen className="w-3.5 h-3.5" />,
                                      tone: 'accent' as const,
                                      onSelect: () => onOpenTaskJournal(task, null),
                                    },
                                  ]
                                : []),
                              ...(onReorderTasks &&
                              !isBulkTasksActive &&
                              metrics.focusTasks.length > 1
                                ? buildReorderMenuItems({
                                    canMoveUp: taskIdx > 0,
                                    canMoveDown: taskIdx < metrics.focusTasks.length - 1,
                                    onMoveUp: () =>
                                      void onReorderTasks(
                                        reorderIdsByIndex(visibleFocusTaskIds, taskIdx, taskIdx - 1),
                                      ),
                                    onMoveDown: () =>
                                      void onReorderTasks(
                                        reorderIdsByIndex(visibleFocusTaskIds, taskIdx, taskIdx + 1),
                                      ),
                                  })
                                : []),
                              {
                                key: 'edit',
                                label: 'Edit task',
                                icon: <Pencil className="w-3.5 h-3.5" />,
                                onSelect: () => onOpenTaskEditor(task),
                              },
                            ];
                            return (
                              <TaskRowActionsMenu
                                items={actionItems}
                                ariaLabel={`Options for "${task.title}"`}
                                size="sm"
                              />
                            );
                          })()}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <BookOpen className="w-5 h-5 text-[#4772FA] dark:text-[#6C92FF] mt-0.5 shrink-0" />
              <div>
                <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  {journalMetrics.hasTodayEntry
                    ? "Today's Journal Check-In Recorded"
                    : 'Daily Reflection & Mood Check-In'}
                </h2>
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                  {journalMetrics.hasTodayEntry
                    ? `Streak at ${journalMetrics.currentStreak} days · ${journalMetrics.totalEntries} total entries`
                    : 'Capture today’s mood, energy level, gratitude, and guided reflection.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('journal')}
              className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3A61DC] dark:bg-[#6C92FF] dark:text-[#0B2066] text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              {journalMetrics.hasTodayEntry ? 'Open Journal' : 'Write Reflection'}
            </button>
          </section>
        </div>
      </div>

      <TimeBlockPopover
        anchorEl={activePopover?.anchorEl ?? null}
        block={activePopoverBlock}
        linkedTask={activePopoverTask}
        linkedSubtask={activePopoverSubtask}
        linkedAim={activePopoverAim}
        onClose={() => setActivePopover(null)}
        onToggleBlockCompleted={onToggleBlockCompleted}
        onUpdateBlock={onUpdateBlock}
        onDeleteBlock={onDeleteBlock}
        onEditBlock={() => onNavigate('blocks')}
        onToggleTask={onToggleTask}
        onToggleSubtask={onToggleSubtask}
        onAddSubtask={onAddSubtask}
        onDeleteSubtask={onDeleteSubtask}
        onReorderSubtasks={onReorderSubtasks}
        onOpenTaskEditor={onOpenTaskEditor}
        onOpenSubtaskEditor={onOpenSubtaskEditor}
      />

      {selectedWeeklyDoneDayKey && (
        <WeeklyCompletedModal
          dayKey={selectedWeeklyDoneDayKey}
          tasks={tasks}
          onClose={() => setSelectedWeeklyDoneDayKey(null)}
          onOpenTaskJournal={onOpenTaskJournal}
          onOpenTaskEditor={onOpenTaskEditor}
          onOpenSubtaskEditor={onOpenSubtaskEditor}
        />
      )}
    </div>
  );
}
