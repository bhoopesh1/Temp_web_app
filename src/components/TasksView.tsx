import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  ListChecks,
  Lock,
  Pencil,
  Plus,
  Repeat,
  Search,
  Shuffle,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  capitalizeLeadingLetter,
  combineDateTimeDefaultEndOfDay,
  computeScopeCounts,
  filterAndSortTasks,
  formatDueAtMillis,
  getSubtaskProgress,
  getTodayDayKey,
  hasIncompleteSubtasks,
  isTaskOverdue,
} from '../lib/cadenceLogic';
import {
  CADENCE_LIMITS,
  PRESET_CATEGORIES,
  type AimItem,
  type TaskFilterScope,
  type TaskItem,
  type TaskPriority,
} from '../types/cadence';
import type { TaskPayloadInput } from '../lib/cadenceFirestore';
import { TaskEditorModal } from './TaskEditorModal';

interface TasksViewProps {
  tasks: TaskItem[];
  aims?: AimItem[];
  scheduledBlockTaskIds: Set<string>;
  openCreateNonce?: number;
  prefillCreateDueDate?: string | null;
  prefillCreateAimId?: string | null;
  externalAimFilterId?: string | null;
  onConsumeExternalAimFilter?: () => void;
  onConsumeOpenCreate?: () => void;
  onCreateTask: (
    input: TaskPayloadInput,
    options?: { alsoCreateTimeBlock?: boolean },
  ) => Promise<void>;
  onToggleTask: (task: TaskItem) => void;
  onUpdateTask: (
    taskId: string,
    input: TaskPayloadInput & { completed: boolean; completedAtMillis?: number | null },
  ) => Promise<void>;
  onToggleSubtask: (task: TaskItem, subtaskId: string) => Promise<void>;
  onAddSubtask: (task: TaskItem, title: string) => Promise<void>;
  onDeleteSubtask: (task: TaskItem, subtaskId: string) => Promise<void>;
  onReorderSubtasks?: (task: TaskItem, fromIndex: number, toIndex: number) => Promise<void>;
  onDeleteTask: (task: TaskItem) => void;
  onMoveOverdueToActive?: (task: TaskItem, newDueAtMillis: number) => Promise<void>;
  onScheduleTaskAsBlock: (task: TaskItem) => void;
  onOpenTaskEditor: (task: TaskItem) => void;
}

const PRIORITY_BORDER: Record<TaskPriority, string> = {
  HIGH: 'border-[#E13B44] dark:border-[#FF6B72]',
  MEDIUM: 'border-[#D97706] dark:border-[#FBBF24]',
  LOW: 'border-[#149E73] dark:border-[#34D399]',
};

const PRIORITY_LABEL_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

export function TasksView({
  tasks,
  aims = [],
  scheduledBlockTaskIds,
  openCreateNonce,
  prefillCreateDueDate,
  prefillCreateAimId,
  externalAimFilterId,
  onConsumeExternalAimFilter,
  onConsumeOpenCreate,
  onCreateTask,
  onToggleTask,
  onUpdateTask,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  onReorderSubtasks,
  onDeleteTask,
  onMoveOverdueToActive,
  onScheduleTaskAsBlock,
  onOpenTaskEditor,
}: TasksViewProps) {
  const [scope, setScope] = useState<TaskFilterScope>('ALL');
  const [selectedPriority, setSelectedPriority] = useState<TaskPriority | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedAimId, setSelectedAimId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Inline subtask expand & inspector selection
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [inlineSubtaskDrafts, setInlineSubtaskDrafts] = useState<Record<string, string>>({});
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);

  // Quick-add bar state
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('MEDIUM');
  const [quickCategory, setQuickCategory] = useState('Personal');
  const [quickAimId, setQuickAimId] = useState('');
  const [isQuickSaving, setIsQuickSaving] = useState(false);

  // Create Modal state (Edit uses shared global TaskEditorModal via onOpenTaskEditor)
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createInitialDueDate, setCreateInitialDueDate] = useState('');
  const [createInitialAimId, setCreateInitialAimId] = useState<string | null>(null);

  // Inline Overdue -> Move to Active prompt state
  const todayKey = getTodayDayKey();
  const [rescheduleTaskId, setRescheduleTaskId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(todayKey);
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [rescheduleError, setRescheduleError] = useState('');

  const [nowMillis, setNowMillis] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMillis(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (externalAimFilterId) {
      setSelectedAimId(externalAimFilterId);
      setScope('ALL');
      onConsumeExternalAimFilter?.();
    }
  }, [externalAimFilterId, onConsumeExternalAimFilter]);

  const scopeCounts = useMemo(() => computeScopeCounts(tasks, nowMillis), [tasks, nowMillis]);

  const aimMap = useMemo(() => {
    const map: Record<string, AimItem> = {};
    for (const a of aims) map[a.id] = a;
    return map;
  }, [aims]);

  const categories = useMemo(() => {
    const set = new Set<string>(PRESET_CATEGORIES);
    for (const t of tasks) {
      if (t.category) set.add(t.category);
    }
    for (const a of aims) {
      if (a.category) set.add(a.category);
    }
    return Array.from(set);
  }, [tasks, aims]);

  const filteredTasks = useMemo(
    () =>
      filterAndSortTasks(
        tasks,
        scope,
        selectedPriority,
        selectedCategory,
        searchQuery,
        nowMillis,
        selectedAimId,
      ),
    [tasks, scope, selectedPriority, selectedCategory, searchQuery, nowMillis, selectedAimId],
  );

  const inspectedTask = useMemo(
    () => tasks.find((t) => t.id === inspectedTaskId) ?? null,
    [tasks, inspectedTaskId],
  );

  function openCreateModal(initialDueDate = '', initialAim: string | null = null) {
    setCreateInitialDueDate(initialDueDate);
    setCreateInitialAimId(
      initialAim ?? (selectedAimId && selectedAimId !== '__UNASSIGNED__' ? selectedAimId : null),
    );
    setCreateModalOpen(true);
  }

  useEffect(() => {
    if (openCreateNonce && openCreateNonce > 0) {
      openCreateModal(prefillCreateDueDate ?? '', prefillCreateAimId ?? null);
      onConsumeOpenCreate?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCreateNonce, prefillCreateDueDate, prefillCreateAimId, onConsumeOpenCreate]);

  async function handleInlineSubtaskSubmit(task: TaskItem, e: FormEvent) {
    e.preventDefault();
    const raw = capitalizeLeadingLetter((inlineSubtaskDrafts[task.id] ?? '').trim());
    if (!raw) return;
    setInlineSubtaskDrafts((prev) => ({ ...prev, [task.id]: '' }));
    await onAddSubtask(task, raw);
  }

  async function handleQuickAdd(e: FormEvent) {
    e.preventDefault();
    const trimmed = capitalizeLeadingLetter(quickTitle.trim());
    if (!trimmed || isQuickSaving) return;
    setIsQuickSaving(true);
    try {
      await onCreateTask({
        title: trimmed,
        notes: '',
        priority: quickPriority,
        category: quickCategory,
        dueAtMillis: scope === 'TODAY' ? Date.now() + 3600000 : null,
        reminderEnabled: false,
        subtasks: [],
        aimId: quickAimId || null,
      });
      setQuickTitle('');
    } finally {
      setIsQuickSaving(false);
    }
  }

  function handleFocusTaskSubtasks(task: TaskItem) {
    setInspectedTaskId(task.id);
    setExpandedTaskIds((prev) => ({ ...prev, [task.id]: true }));
  }

  const scopes: { id: TaskFilterScope; label: string }[] = [
    { id: 'TODAY', label: 'Today' },
    { id: 'UPCOMING', label: 'Upcoming' },
    { id: 'OVERDUE', label: 'Overdue' },
    { id: 'ALL', label: 'All' },
    { id: 'COMPLETED', label: 'Completed' },
  ];

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Scope Tabs + Search + New Task */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Task scope filter"
          className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EDF0F7] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48]"
        >
          {scopes.map((s) => {
            const active = scope === s.id;
            return (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setScope(s.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]'
                    : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                }`}
              >
                <span>{s.label}</span>
                <span className="font-mono tabular-nums opacity-80">{scopeCounts[s.id]}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative w-56">
            <Search className="w-3.5 h-3.5 text-[#5E6678] dark:text-[#A2ABB9] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks & subtasks..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => openCreateModal('')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3A61DC] dark:bg-[#6C92FF] dark:text-[#0B2066] text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Task</span>
          </button>
        </div>
      </div>

      {/* Priority & Category Filter Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1">
            <span className="text-[#5E6678] dark:text-[#A2ABB9] mr-1">Priority:</span>
            {(['HIGH', 'MEDIUM', 'LOW'] as TaskPriority[]).map((p) => {
              const active = selectedPriority === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSelectedPriority(active ? null : p)}
                  className={`px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E3272] text-[#153494] dark:text-[#DCE6FF] font-medium'
                      : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  {p}
                </button>
              );
            })}
          </div>

          <span aria-hidden="true" className="text-[#D5DCE6] dark:text-[#343A48]">
            ·
          </span>

          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[#5E6678] dark:text-[#A2ABB9] mr-1">Category:</span>
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(active ? null : cat)}
                  className={`px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'border-[#149E73] bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA] font-medium'
                      : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>

          {aims.length > 0 && (
            <>
              <span aria-hidden="true" className="text-[#D5DCE6] dark:text-[#343A48]">
                ·
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[#5E6678] dark:text-[#A2ABB9]">Aim:</span>
                <select
                  value={selectedAimId ?? ''}
                  onChange={(e) => setSelectedAimId(e.target.value || null)}
                  aria-label="Filter by Aim"
                  className="text-xs bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1 text-[#1A1D24] dark:text-[#F2F4F8]"
                >
                  <option value="">All Aims</option>
                  <option value="__UNASSIGNED__">No Aim</option>
                  {aims.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.title} ({a.category})
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>

        <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
          Single-tap task to check off subtasks · Double-tap to edit
        </span>
      </div>

      {/* Quick-Add Inline Bar */}
      <form
        onSubmit={handleQuickAdd}
        className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl px-4 py-2.5 flex flex-wrap items-center gap-3 focus-within:border-[#4772FA]"
      >
        <Plus className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
        <input
          type="text"
          autoCapitalize="sentences"
          value={quickTitle}
          maxLength={CADENCE_LIMITS.TITLE_MAX}
          onChange={(e) => setQuickTitle(capitalizeLeadingLetter(e.target.value))}
          placeholder="Quick add a task..."
          className="flex-1 min-w-[200px] bg-transparent text-sm text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#5E6678]/70 dark:placeholder:text-[#A2ABB9]/60 focus:outline-none py-1"
        />
        <select
          value={quickPriority}
          onChange={(e) => setQuickPriority(e.target.value as TaskPriority)}
          aria-label="Quick add priority"
          className="text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
        >
          <option value="HIGH">HIGH</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="LOW">LOW</option>
        </select>
        <select
          value={quickCategory}
          onChange={(e) => setQuickCategory(e.target.value)}
          aria-label="Quick add category"
          className="text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
        >
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {aims.length > 0 && (
          <select
            value={quickAimId}
            onChange={(e) => {
              const id = e.target.value;
              setQuickAimId(id);
              const matched = aims.find((a) => a.id === id);
              if (matched?.category) setQuickCategory(matched.category);
            }}
            aria-label="Quick add aim"
            className="text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8] max-w-[160px]"
          >
            <option value="">No Aim</option>
            {aims
              .filter((a) => a.status !== 'ACHIEVED')
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
          </select>
        )}
        <button
          type="submit"
          disabled={!quickTitle.trim() || isQuickSaving}
          className="px-4 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3A61DC] dark:bg-[#6C92FF] dark:text-[#0B2066] disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
        >
          Add
        </button>
      </form>

      {/* Main List + Desktop Subtask-Focused Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className={inspectedTask ? 'xl:col-span-8' : 'xl:col-span-12'}>
          {filteredTasks.length === 0 ? (
            <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-10 text-center space-y-3">
              <img
                src="/assets/cadence/img_empty_tasks.jpg"
                alt="Calm empty task workspace"
                className="w-40 h-28 object-cover rounded-xl mx-auto border border-[#D5DCE6] dark:border-[#343A48]"
              />
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                No tasks match this view
              </h2>
              <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9]">
                Add a task above or adjust your scope, priority, or category filter.
              </p>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl divide-y divide-[#E7ECF3] dark:divide-[#272C38] overflow-hidden">
              {filteredTasks.map((task) => {
                const overdue = isTaskOverdue(task, nowMillis);
                const dueStr = formatDueAtMillis(task.dueAtMillis);
                const subtasks = task.subtasks ?? [];
                const { done: doneSubtasks, total: totalSubtasks } = getSubtaskProgress(task);
                const lockedBySubtasks = !task.completed && hasIncompleteSubtasks(task);
                const isExpanded = Boolean(expandedTaskIds[task.id]);
                const inBlocks = scheduledBlockTaskIds.has(task.id);
                const isInspected = inspectedTaskId === task.id;

                return (
                  <div
                    key={task.id}
                    onClick={() => handleFocusTaskSubtasks(task)}
                    onDoubleClick={() => onOpenTaskEditor(task)}
                    className={`transition-colors cursor-pointer select-none ${
                      isInspected
                        ? 'bg-[#EDF0F7]/70 dark:bg-[#232732]/90'
                        : 'hover:bg-[#F6F7FB] dark:hover:bg-[#232732]'
                    }`}
                  >
                    <div className="px-5 py-3.5 flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={task.completed}
                          aria-disabled={lockedBySubtasks}
                          aria-label={
                            lockedBySubtasks
                              ? `Cannot complete "${task.title}" until all subtasks are completed`
                              : `Toggle "${task.title}"`
                          }
                          title={
                            lockedBySubtasks
                              ? `Complete all subtasks first (${doneSubtasks}/${totalSubtasks} done)`
                              : task.completed
                                ? 'Mark incomplete'
                                : 'Mark completed'
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            if (lockedBySubtasks) {
                              handleFocusTaskSubtasks(task);
                            }
                            onToggleTask(task);
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                          className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                            task.completed
                              ? 'bg-[#149E73] border-[#149E73] text-white'
                              : lockedBySubtasks
                                ? 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[#5E6678] dark:text-[#A2ABB9]'
                                : `${PRIORITY_BORDER[task.priority]} bg-white dark:bg-[#1C2029]`
                          }`}
                        >
                          {task.completed ? (
                            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          ) : lockedBySubtasks ? (
                            <Lock className="w-3 h-3" />
                          ) : null}
                        </button>

                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-medium break-words ${
                              task.completed
                                ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                            }`}
                          >
                            {task.title}
                          </p>
                          {task.notes && (
                            <p className="mt-0.5 text-xs text-[#5E6678] dark:text-[#A2ABB9] line-clamp-1">
                              {task.notes}
                            </p>
                          )}

                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                            <span className={`font-medium ${PRIORITY_LABEL_CLASS[task.priority]}`}>
                              {task.priority}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{task.category}</span>
                            {task.aimId && aimMap[task.aimId] && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] font-medium">
                                  <Target className="w-3 h-3" />
                                  <span className="truncate max-w-[160px]">
                                    {aimMap[task.aimId].title}
                                  </span>
                                </span>
                              </>
                            )}
                            {dueStr && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    overdue ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium' : ''
                                  }`}
                                >
                                  {overdue ? 'Overdue · ' : ''}
                                  {dueStr}
                                </span>
                              </>
                            )}
                            {task.reminderEnabled && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <Bell className="w-3 h-3" />
                                  <span>Alert</span>
                                </span>
                              </>
                            )}
                            {task.dailyReminderEnabled && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                  <Repeat className="w-3 h-3" />
                                  <span>
                                    Daily {String(task.dailyReminderHour ?? 9).padStart(2, '0')}:
                                    {String(task.dailyReminderMinute ?? 0).padStart(2, '0')}
                                  </span>
                                </span>
                              </>
                            )}
                            {task.dailyReminderRandomEnabled && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#149E73] dark:text-[#34D399]">
                                  <Shuffle className="w-3 h-3" />
                                  <span>Random {task.dailyReminderRandomCount ?? 2}×/day</span>
                                </span>
                              </>
                            )}
                            {inBlocks && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-[#149E73] dark:text-[#34D399] font-medium">
                                  <CalendarClock className="w-3 h-3" />
                                  <span>In blocks</span>
                                </span>
                              </>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedTaskIds((prev) => ({
                                  ...prev,
                                  [task.id]: !prev[task.id],
                                }));
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3 h-3" />
                              ) : (
                                <ChevronRight className="w-3 h-3" />
                              )}
                              <CheckSquare className="w-3 h-3 text-[#4772FA]" />
                              <span className="font-mono tabular-nums">
                                {totalSubtasks > 0 ? `${doneSubtasks}/${totalSubtasks}` : 'Subtasks'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        {overdue && onMoveOverdueToActive && (
                          <button
                            type="button"
                            onClick={() => {
                              if (rescheduleTaskId === task.id) {
                                setRescheduleTaskId(null);
                                setRescheduleError('');
                              } else {
                                setRescheduleTaskId(task.id);
                                setRescheduleDate(todayKey);
                                setRescheduleTime('');
                                setRescheduleError('');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#4772FA] text-[#4772FA] dark:text-[#6C92FF] text-xs font-medium whitespace-nowrap cursor-pointer mr-1"
                          >
                            <CalendarClock className="w-3.5 h-3.5" />
                            <span>Move to Active</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onScheduleTaskAsBlock(task)}
                          title="Schedule in Time Blocking"
                          aria-label={`Schedule "${task.title}" as time block`}
                          className="p-2 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#343A48] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                        >
                          <Clock className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenTaskEditor(task)}
                          aria-label={`Edit "${task.title}"`}
                          className="p-2 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#343A48] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTask(task)}
                          aria-label={`Delete "${task.title}"`}
                          className="p-2 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#343A48] hover:text-[#E13B44] cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Inline Move to Active prompt for overdue task */}
                    {overdue && onMoveOverdueToActive && rescheduleTaskId === task.id && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="pl-14 pr-5 pb-3.5 pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-2 cursor-default select-text"
                      >
                        <div className="flex flex-wrap items-end gap-2">
                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                              New Date
                            </span>
                            <input
                              type="date"
                              min={todayKey}
                              value={rescheduleDate}
                              onChange={(e) => setRescheduleDate(e.target.value)}
                              className="text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="block text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                              Time (defaults to 11:59 PM)
                            </span>
                            <input
                              type="time"
                              value={rescheduleTime}
                              onChange={(e) => setRescheduleTime(e.target.value)}
                              className="text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                            />
                          </label>
                          <button
                            type="button"
                            onClick={async () => {
                              const nextDue = combineDateTimeDefaultEndOfDay(
                                rescheduleDate,
                                rescheduleTime,
                              );
                              if (!nextDue || nextDue <= Date.now()) {
                                setRescheduleError(
                                  'Choose a future date or time to move this task to Active.',
                                );
                                return;
                              }
                              setRescheduleError('');
                              await onMoveOverdueToActive(task, nextDue);
                              setRescheduleTaskId(null);
                              setRescheduleTime('');
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#4772FA] text-white text-xs font-semibold cursor-pointer"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRescheduleTaskId(null);
                              setRescheduleError('');
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs text-[#5E6678] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                        {rescheduleError && (
                          <p className="text-[11px] font-medium text-[#E13B44] dark:text-[#FF6B72]">
                            {rescheduleError}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Inline Expandable Subtasks Checklist */}
                    {isExpanded && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        className="pl-14 pr-5 pb-4 space-y-2 cursor-default select-text"
                      >
                        {subtasks.length > 0 && (
                          <ul className="space-y-1.5">
                            {subtasks.map((sub, idx) => (
                              <li
                                key={sub.id}
                                className="flex items-center justify-between gap-2 text-xs py-1 px-2.5 rounded-lg bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38]"
                              >
                                <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={sub.completed}
                                    onChange={() => void onToggleSubtask(task, sub.id)}
                                    className="w-3.5 h-3.5 accent-[#149E73] cursor-pointer"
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
                                <div className="flex items-center gap-0.5 shrink-0">
                                  {onReorderSubtasks && subtasks.length > 1 && (
                                    <>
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
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => void onDeleteSubtask(task, sub.id)}
                                    aria-label={`Remove subtask "${sub.title}"`}
                                    className="text-[#5E6678] hover:text-[#E13B44] p-0.5 cursor-pointer"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}

                        {subtasks.length < CADENCE_LIMITS.SUBTASKS_MAX && (
                          <form
                            onSubmit={(e) => void handleInlineSubtaskSubmit(task, e)}
                            className="flex items-center gap-2"
                          >
                            <input
                              type="text"
                              autoCapitalize="sentences"
                              value={inlineSubtaskDrafts[task.id] ?? ''}
                              maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                              onChange={(e) =>
                                setInlineSubtaskDrafts((prev) => ({
                                  ...prev,
                                  [task.id]: capitalizeLeadingLetter(e.target.value),
                                }))
                              }
                              placeholder="Add a subtask step..."
                              className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                            />
                            <button
                              type="submit"
                              disabled={!(inlineSubtaskDrafts[task.id] ?? '').trim()}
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
        </div>

        {/* Desktop Subtask-Focused Inspector */}
        {inspectedTask && (
          <aside className="xl:col-span-4 bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 space-y-4 sticky top-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#4772FA] dark:text-[#6C92FF]">
                  Subtask Checklist
                </p>
                <h3 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words mt-0.5">
                  {inspectedTask.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedTaskId(null)}
                aria-label="Close subtask panel"
                className="p-1.5 rounded-lg text-[#5E6678] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] inline-flex items-center gap-1.5">
                  <ListChecks className="w-3.5 h-3.5 text-[#4772FA]" />
                  <span>Subtasks</span>
                </span>
                <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  {getSubtaskProgress(inspectedTask).done}/{getSubtaskProgress(inspectedTask).total}
                </span>
              </div>

              {!inspectedTask.completed && hasIncompleteSubtasks(inspectedTask) && (
                <p className="text-[11px] text-[#D97706] dark:text-[#FBBF24]">
                  Complete all subtasks before clearing the main task.
                </p>
              )}

              {(inspectedTask.subtasks ?? []).length > 0 ? (
                <ul className="space-y-1.5 max-h-60 overflow-y-auto">
                  {(inspectedTask.subtasks ?? []).map((sub, idx) => (
                    <li
                      key={sub.id}
                      className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38]"
                    >
                      <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={sub.completed}
                          onChange={() => void onToggleSubtask(inspectedTask, sub.id)}
                          className="w-3.5 h-3.5 accent-[#149E73] cursor-pointer"
                        />
                        <span
                          className={`break-words ${
                            sub.completed
                              ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                              : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                          }`}
                        >
                          {sub.title}
                        </span>
                      </label>
                      <div className="flex items-center gap-0.5 shrink-0">
                        {onReorderSubtasks && (inspectedTask.subtasks ?? []).length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void onReorderSubtasks(inspectedTask, idx, idx - 1)}
                              aria-label={`Move "${sub.title}" up`}
                              className="p-0.5 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === (inspectedTask.subtasks ?? []).length - 1}
                              onClick={() => void onReorderSubtasks(inspectedTask, idx, idx + 1)}
                              aria-label={`Move "${sub.title}" down`}
                              className="p-0.5 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteSubtask(inspectedTask, sub.id)}
                          aria-label={`Remove subtask "${sub.title}"`}
                          className="text-[#5E6678] hover:text-[#E13B44] p-0.5 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  Break this task into smaller steps below.
                </p>
              )}

              {(inspectedTask.subtasks ?? []).length < CADENCE_LIMITS.SUBTASKS_MAX && (
                <form
                  onSubmit={(e) => void handleInlineSubtaskSubmit(inspectedTask, e)}
                  className="flex items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    autoCapitalize="sentences"
                    value={inlineSubtaskDrafts[inspectedTask.id] ?? ''}
                    maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                    onChange={(e) =>
                      setInlineSubtaskDrafts((prev) => ({
                        ...prev,
                        [inspectedTask.id]: capitalizeLeadingLetter(e.target.value),
                      }))
                    }
                    placeholder="Add subtask..."
                    className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                  <button
                    type="submit"
                    disabled={!(inlineSubtaskDrafts[inspectedTask.id] ?? '').trim()}
                    className="px-3 py-1.5 rounded-lg bg-[#4772FA] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              )}
            </div>

            {inspectedTask.notes && (
              <div className="p-3 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] text-xs text-[#1A1D24] dark:text-[#F2F4F8] whitespace-pre-wrap">
                {inspectedTask.notes}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`font-semibold ${PRIORITY_LABEL_CLASS[inspectedTask.priority]}`}>
                {inspectedTask.priority}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#5E6678] dark:text-[#A2ABB9]">{inspectedTask.category}</span>
              {inspectedTask.aimId && aimMap[inspectedTask.aimId] && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] font-medium">
                    <Target className="w-3 h-3" />
                    <span>{aimMap[inspectedTask.aimId].title}</span>
                  </span>
                </>
              )}
              {inspectedTask.dueAtMillis != null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                    {formatDueAtMillis(inspectedTask.dueAtMillis)}
                  </span>
                </>
              )}
            </div>

            <div className="pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenTaskEditor(inspectedTask)}
                className="flex-1 px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
              >
                Edit Task
              </button>
              <button
                type="button"
                onClick={() => onScheduleTaskAsBlock(inspectedTask)}
                className="flex-1 px-3 py-2 rounded-xl bg-[#DDF5EC] dark:bg-[#0D4D3A] text-xs font-semibold text-[#0A4D38] dark:text-[#C4FAEA] cursor-pointer"
              >
                Block Time
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Create Task Modal */}
      {createModalOpen && (
        <TaskEditorModal
          mode="create"
          initialDueDate={createInitialDueDate}
          initialAimId={createInitialAimId}
          aims={aims}
          categories={categories}
          onClose={() => setCreateModalOpen(false)}
          onCreateTask={onCreateTask}
          onUpdateTask={onUpdateTask}
        />
      )}
    </div>
  );
}
