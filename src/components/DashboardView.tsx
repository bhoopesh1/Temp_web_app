import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  CheckSquare,
  Clock,
  Flame,
  Link2,
  Lock,
  Plus,
  Target,
} from 'lucide-react';
import {
  capitalizeLeadingLetter,
  computeAimProgress,
  computeDashboardMetrics,
  computeJournalMetrics,
  filterAndSortAims,
  formatAimHorizonShort,
  formatDueAtMillis,
  formatRange,
  getSubtaskProgress,
  getTodayDayKey,
  hasIncompleteSubtasks,
  isTaskOverdue,
} from '../lib/cadenceLogic';
import type { TimeBlockInput } from '../lib/cadenceFirestore';
import {
  CADENCE_LIMITS,
  type AimItem,
  type CadenceTab,
  type JournalEntryItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import { TimeBlockPopover } from './TimeBlockPopover';

interface DashboardViewProps {
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  aims?: AimItem[];
  scheduledBlockTaskIds: Set<string>;
  onToggleTask: (task: TaskItem) => void;
  onToggleSubtask: (task: TaskItem, subtaskId: string) => Promise<void>;
  onAddSubtask: (task: TaskItem, title: string) => Promise<void>;
  onDeleteSubtask?: (task: TaskItem, subtaskId: string) => Promise<void>;
  onReorderSubtasks?: (task: TaskItem, fromIndex: number, toIndex: number) => Promise<void>;
  onToggleBlockCompleted?: (block: TimeBlockItem) => void;
  onUpdateBlock?: (
    blockId: string,
    input: TimeBlockInput & { completed: boolean },
  ) => Promise<void>;
  onDeleteBlock?: (block: TimeBlockItem) => void;
  onOpenTaskEditor: (task: TaskItem) => void;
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
  blocks,
  journalEntries,
  aims = [],
  scheduledBlockTaskIds,
  onToggleTask,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  onReorderSubtasks,
  onToggleBlockCompleted,
  onUpdateBlock,
  onDeleteBlock,
  onOpenTaskEditor,
  onOpenActiveOverdueModal,
  onNavigate,
  onQuickNewTask,
  onScheduleTaskAsBlock,
}: DashboardViewProps) {
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [activePopover, setActivePopover] = useState<{
    blockId: string;
    anchorEl: HTMLElement;
  } | null>(null);
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<string, string>>({});

  const nowMillis = Date.now();
  const todayKey = getTodayDayKey();
  const metrics = computeDashboardMetrics(tasks, nowMillis);
  const journalMetrics = computeJournalMetrics(journalEntries, todayKey);
  const topActiveAims = useMemo(
    () => filterAndSortAims(aims, 'ACTIVE').slice(0, 3),
    [aims],
  );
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
  const activePopoverAimId =
    activePopoverBlock?.aimId ?? activePopoverTask?.aimId ?? null;
  const activePopoverAim = activePopoverAimId ? aimMap[activePopoverAimId] : undefined;

  const maxWeeklyCount = Math.max(
    1,
    ...metrics.weeklySeries.map((pt) => pt.completedCount),
  );

  async function handleSubtaskDraftSubmit(task: TaskItem, e: FormEvent) {
    e.preventDefault();
    const raw = capitalizeLeadingLetter((subtaskDrafts[task.id] ?? '').trim());
    if (!raw) return;
    setSubtaskDrafts((prev) => ({ ...prev, [task.id]: '' }));
    await onAddSubtask(task, raw);
  }

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Today's Progress + Quick Actions Banner */}
      <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex-1 min-w-0 space-y-2.5">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Today&apos;s Progress
              </p>
              <p className="font-display text-2xl font-bold text-[#1A1D24] dark:text-[#F2F4F8] mt-0.5 tabular-nums">
                {metrics.todayCompleted} of {metrics.todayTotal} tasks done
              </p>
            </div>
            <span className="font-display text-2xl font-bold tabular-nums text-[#149E73] dark:text-[#34D399]">
              {metrics.todayPercentage}%
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#EDF0F7] dark:bg-[#232732] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#149E73] dark:bg-[#34D399] transition-all duration-300"
              style={{ width: `${metrics.todayPercentage}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onQuickNewTask}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:text-[#0B2066] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New task</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('blocks')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-[#4772FA]" />
            <span>Time block</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('journal')}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-[#149E73]" />
            <span>Reflect</span>
          </button>
        </div>
      </section>

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div
          onDoubleClick={() => onOpenActiveOverdueModal('active')}
          title="Double-tap to view Active Tasks Today"
          className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] rounded-2xl p-5 cursor-pointer select-none transition-colors"
        >
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Active Tasks Today</p>
          <p className="mt-1.5 font-display text-3xl font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
            {metrics.activeTodayCount}
          </p>
          <p className="mt-1 text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
            {metrics.highPriorityToday} High · {metrics.mediumPriorityToday} Med ·{' '}
            {metrics.lowPriorityToday} Low
          </p>
        </div>

        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Completed</p>
          <p className="mt-1.5 font-display text-3xl font-semibold tabular-nums text-[#149E73] dark:text-[#34D399]">
            {metrics.completedTotal}
          </p>
          <p className="mt-1 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
            {todayBlocks.length} blocks planned today
          </p>
        </div>

        <div
          onDoubleClick={() => onOpenActiveOverdueModal('overdue')}
          title="Double-tap to view Overdue Tasks"
          className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#E13B44]/60 rounded-2xl p-5 cursor-pointer select-none transition-colors"
        >
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Overdue</p>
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
            className="mt-1 text-xs text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
          >
            {metrics.overdueCount > 0 ? 'Review overdue tasks' : 'All deadlines on track'}
          </button>
        </div>

        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Journal Streak</p>
          <div className="mt-1.5 flex items-baseline gap-2">
            <p className="font-display text-3xl font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {journalMetrics.currentStreak}d
            </p>
            <Flame className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24]" />
          </div>
          <p className="mt-1 text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
            Best {journalMetrics.longestStreak}d · {journalMetrics.entriesThisWeek} this week
          </p>
        </div>
      </div>

      {/* Main 2-Column Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Weekly Momentum + Today's Time Blocks */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                7-Day Completion Momentum
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                Last 7 days
              </span>
            </div>

            <div className="h-40 flex items-end justify-between gap-2 pt-4">
              {metrics.weeklySeries.map((pt) => {
                const heightPct = Math.round((pt.completedCount / maxWeeklyCount) * 100);
                const isToday = pt.dayKey === todayKey;
                return (
                  <div
                    key={pt.dayKey}
                    className="flex-1 flex flex-col items-center gap-2 h-full justify-end"
                  >
                    <span className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                      {pt.completedCount}
                    </span>
                    <div className="w-full max-w-[32px] h-24 bg-[#EDF0F7] dark:bg-[#232732] rounded-lg flex items-end overflow-hidden">
                      <div
                        className={`w-full rounded-lg transition-all duration-200 ${
                          isToday
                            ? 'bg-[#4772FA] dark:bg-[#6C92FF]'
                            : 'bg-[#149E73] dark:bg-[#34D399]'
                        }`}
                        style={{ height: `${pt.completedCount > 0 ? Math.max(12, heightPct) : 0}%` }}
                      />
                    </div>
                    <span
                      className={`text-[11px] ${
                        isToday
                          ? 'font-semibold text-[#1A1D24] dark:text-[#F2F4F8]'
                          : 'text-[#5E6678] dark:text-[#A2ABB9]'
                      }`}
                    >
                      {pt.label}
                    </span>
                  </div>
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
                  const linkedSubProgress = linkedTask ? getSubtaskProgress(linkedTask) : null;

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
                        if (linkedTask) {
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
              <div>
                <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  Focus Queue
                </h2>
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  Single-tap a task to check off subtasks · Double-tap to edit
                </p>
              </div>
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
                {metrics.focusTasks.map((task) => {
                  const overdue = isTaskOverdue(task, nowMillis);
                  const dueText = formatDueAtMillis(task.dueAtMillis);
                  const subtasks = task.subtasks ?? [];
                  const { done: doneSubs, total: totalSubs } = getSubtaskProgress(task);
                  const lockedBySubtasks = !task.completed && hasIncompleteSubtasks(task);
                  const inBlocks = scheduledBlockTaskIds.has(task.id);
                  const isExpanded = Boolean(expandedTaskIds[task.id]);

                  return (
                    <div
                      key={task.id}
                      onClick={() =>
                        setExpandedTaskIds((prev) => ({
                          ...prev,
                          [task.id]: !prev[task.id],
                        }))
                      }
                      onDoubleClick={() => onOpenTaskEditor(task)}
                      className="py-3.5 space-y-2.5 cursor-pointer select-none"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-start gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (lockedBySubtasks) {
                                setExpandedTaskIds((prev) => ({ ...prev, [task.id]: true }));
                              }
                              onToggleTask(task);
                            }}
                            onDoubleClick={(e) => e.stopPropagation()}
                            title={
                              lockedBySubtasks
                                ? `Complete all subtasks first (${doneSubs}/${totalSubs} done)`
                                : `Complete "${task.title}"`
                            }
                            aria-label={`Complete "${task.title}"`}
                            className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                              lockedBySubtasks
                                ? 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[#5E6678] dark:text-[#A2ABB9]'
                                : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA]'
                            }`}
                          >
                            {task.completed ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : lockedBySubtasks ? (
                              <Lock className="w-3 h-3" />
                            ) : null}
                          </button>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                              {task.title}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                              <span className={PRIORITY_TEXT_CLASS[task.priority]}>
                                {task.priority}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{task.category}</span>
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
                              {subtasks.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                    <CheckSquare className="w-3 h-3" />
                                    <span>
                                      {doneSubs}/{subtasks.length}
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

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onScheduleTaskAsBlock(task);
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Clock className="w-3.5 h-3.5 text-[#5E6678] dark:text-[#A2ABB9]" />
                          <span>Block Time</span>
                        </button>
                      </div>

                      {isExpanded && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          className="pl-8 space-y-2 cursor-default select-text"
                        >
                          {subtasks.length > 0 && (
                            <ul className="space-y-1.5">
                              {subtasks.map((sub, idx) => (
                                <li
                                  key={sub.id}
                                  className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38]"
                                >
                                  <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={sub.completed}
                                      onChange={() => void onToggleSubtask(task, sub.id)}
                                      className="w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                                    />
                                    <span
                                      className={`truncate ${
                                        sub.completed
                                          ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                          : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                      }`}
                                    >
                                      {sub.title}
                                    </span>
                                  </label>
                                  {onReorderSubtasks && subtasks.length > 1 && (
                                    <div className="flex items-center gap-0.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() => void onReorderSubtasks(task, idx, idx - 1)}
                                        aria-label={`Move "${sub.title}" up`}
                                        className="p-0.5 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                                      >
                                        <ArrowUp className="w-3 h-3" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idx === subtasks.length - 1}
                                        onClick={() => void onReorderSubtasks(task, idx, idx + 1)}
                                        aria-label={`Move "${sub.title}" down`}
                                        className="p-0.5 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                                      >
                                        <ArrowDown className="w-3 h-3" />
                                      </button>
                                    </div>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}

                          {subtasks.length < CADENCE_LIMITS.SUBTASKS_MAX && (
                            <form
                              onSubmit={(e) => void handleSubtaskDraftSubmit(task, e)}
                              className="flex items-center gap-2"
                            >
                              <input
                                type="text"
                                autoCapitalize="sentences"
                                value={subtaskDrafts[task.id] ?? ''}
                                maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                                onChange={(e) =>
                                  setSubtaskDrafts((prev) => ({
                                    ...prev,
                                    [task.id]: capitalizeLeadingLetter(e.target.value),
                                  }))
                                }
                                placeholder="Add subtask step..."
                                className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                              />
                              <button
                                type="submit"
                                disabled={!(subtaskDrafts[task.id] ?? '').trim()}
                                className="px-3 py-1.5 rounded-lg bg-[#4772FA] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                              >
                                Add
                              </button>
                            </form>
                          )}
                        </div>
                      )}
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
      />
    </div>
  );
}
