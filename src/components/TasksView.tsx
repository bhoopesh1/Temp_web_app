import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  ListChecks,
  Pencil,
  Plus,
  Repeat,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  computeScopeCounts,
  filterAndSortTasks,
  formatDueAtMillis,
  isTaskOverdue,
} from '../lib/cadenceLogic';
import {
  CADENCE_LIMITS,
  PRESET_CATEGORIES,
  type SubtaskItem,
  type TaskFilterScope,
  type TaskItem,
  type TaskPriority,
} from '../types/cadence';
import type { TaskPayloadInput } from '../lib/cadenceFirestore';

interface TasksViewProps {
  tasks: TaskItem[];
  scheduledBlockTaskIds: Set<string>;
  openCreateNonce?: number;
  prefillCreateDueDate?: string | null;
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
  onDeleteTask: (task: TaskItem) => void;
  onScheduleTaskAsBlock: (task: TaskItem) => void;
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

function toDateInput(millis?: number | null): string {
  if (millis == null) return '';
  const d = new Date(millis);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toTimeInput(millis?: number | null): string {
  if (millis == null) return '';
  const d = new Date(millis);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function combineDateTimeMillis(dateStr: string, timeStr: string): number | null {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return null;
  const [hh, mm] = (timeStr || '09:00').split(':').map(Number);
  const hour = Number.isFinite(hh) ? hh : 9;
  const minute = Number.isFinite(mm) ? mm : 0;
  return new Date(y, m - 1, d, hour, minute, 0, 0).getTime();
}

export function TasksView({
  tasks,
  scheduledBlockTaskIds,
  openCreateNonce,
  prefillCreateDueDate,
  onConsumeOpenCreate,
  onCreateTask,
  onToggleTask,
  onUpdateTask,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  onDeleteTask,
  onScheduleTaskAsBlock,
}: TasksViewProps) {
  const [scope, setScope] = useState<TaskFilterScope>('ALL');
  const [selectedPriority, setSelectedPriority] = useState<TaskPriority | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Inline subtask expand & inspector selection
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [inlineSubtaskDrafts, setInlineSubtaskDrafts] = useState<Record<string, string>>({});
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);

  // Quick-add bar state
  const [quickTitle, setQuickTitle] = useState('');
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('MEDIUM');
  const [quickCategory, setQuickCategory] = useState('Personal');
  const [isQuickSaving, setIsQuickSaving] = useState(false);

  // Full Create / Edit Modal state
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [formPriority, setFormPriority] = useState<TaskPriority>('MEDIUM');
  const [formCategory, setFormCategory] = useState('Work');
  const [formDueDate, setFormDueDate] = useState('');
  const [formDueTime, setFormDueTime] = useState('09:00');
  const [formReminder, setFormReminder] = useState(false);
  const [formDailyReminder, setFormDailyReminder] = useState(false);
  const [formDailyTime, setFormDailyTime] = useState('09:00');
  const [formSubtasks, setFormSubtasks] = useState<SubtaskItem[]>([]);
  const [newSubtaskInput, setNewSubtaskInput] = useState('');
  const [createSeparateBlock, setCreateSeparateBlock] = useState(false);
  const [isModalSaving, setIsModalSaving] = useState(false);

  const [nowMillis, setNowMillis] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMillis(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  const scopeCounts = useMemo(() => computeScopeCounts(tasks, nowMillis), [tasks, nowMillis]);

  const categories = useMemo(() => {
    const set = new Set<string>(PRESET_CATEGORIES);
    for (const t of tasks) {
      if (t.category) set.add(t.category);
    }
    return Array.from(set);
  }, [tasks]);

  const filteredTasks = useMemo(
    () =>
      filterAndSortTasks(
        tasks,
        scope,
        selectedPriority,
        selectedCategory,
        searchQuery,
        nowMillis,
      ),
    [tasks, scope, selectedPriority, selectedCategory, searchQuery, nowMillis],
  );

  const inspectedTask = useMemo(
    () => tasks.find((t) => t.id === inspectedTaskId) ?? null,
    [tasks, inspectedTaskId],
  );

  function openCreateModal(initialDueDate = '') {
    setModalMode('create');
    setEditingTask(null);
    setFormTitle('');
    setFormNotes('');
    setFormPriority('MEDIUM');
    setFormCategory('Work');
    setFormDueDate(initialDueDate);
    setFormDueTime('09:00');
    setFormReminder(false);
    setFormDailyReminder(false);
    setFormDailyTime('09:00');
    setFormSubtasks([]);
    setNewSubtaskInput('');
    setCreateSeparateBlock(false);
  }

  useEffect(() => {
    if (openCreateNonce && openCreateNonce > 0) {
      openCreateModal(prefillCreateDueDate ?? '');
      onConsumeOpenCreate?.();
    }
  }, [openCreateNonce, prefillCreateDueDate, onConsumeOpenCreate]);

  function openEditModal(task: TaskItem) {
    setModalMode('edit');
    setEditingTask(task);
    setFormTitle(task.title);
    setFormNotes(task.notes);
    setFormPriority(task.priority);
    setFormCategory(task.category);
    setFormDueDate(toDateInput(task.dueAtMillis));
    setFormDueTime(toTimeInput(task.dueAtMillis) || '09:00');
    setFormReminder(task.reminderEnabled);
    setFormDailyReminder(Boolean(task.dailyReminderEnabled));
    const hh = String(task.dailyReminderHour ?? 9).padStart(2, '0');
    const mm = String(task.dailyReminderMinute ?? 0).padStart(2, '0');
    setFormDailyTime(`${hh}:${mm}`);
    setFormSubtasks([...(task.subtasks ?? [])]);
    setNewSubtaskInput('');
    setCreateSeparateBlock(false);
  }

  function handleAddModalSubtask() {
    const clean = newSubtaskInput.trim().slice(0, CADENCE_LIMITS.SUBTASK_TITLE_MAX);
    if (!clean || formSubtasks.length >= CADENCE_LIMITS.SUBTASKS_MAX) return;
    setFormSubtasks((prev) => [
      ...prev,
      {
        id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: clean,
        completed: false,
      },
    ]);
    setNewSubtaskInput('');
  }

  async function handleInlineSubtaskSubmit(task: TaskItem, e: FormEvent) {
    e.preventDefault();
    const raw = (inlineSubtaskDrafts[task.id] ?? '').trim();
    if (!raw) return;
    setInlineSubtaskDrafts((prev) => ({ ...prev, [task.id]: '' }));
    await onAddSubtask(task, raw);
  }

  async function handleQuickAdd(e: FormEvent) {
    e.preventDefault();
    const trimmed = quickTitle.trim();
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
      });
      setQuickTitle('');
    } finally {
      setIsQuickSaving(false);
    }
  }

  async function handleSaveModal(e: FormEvent) {
    e.preventDefault();
    const trimmed = formTitle.trim();
    if (!trimmed || isModalSaving) return;
    setIsModalSaving(true);

    const dueAtMillis = combineDateTimeMillis(formDueDate, formDueTime);
    const [dailyH, dailyM] = formDailyTime.split(':').map(Number);
    const parsedDailyH = Number.isFinite(dailyH) ? dailyH : 9;
    const parsedDailyM = Number.isFinite(dailyM) ? dailyM : 0;

    try {
      if (modalMode === 'edit' && editingTask) {
        await onUpdateTask(editingTask.id, {
          title: trimmed,
          notes: formNotes,
          priority: formPriority,
          category: formCategory,
          dueAtMillis,
          reminderEnabled: formReminder,
          dailyReminderEnabled: formDailyReminder,
          dailyReminderHour: parsedDailyH,
          dailyReminderMinute: parsedDailyM,
          subtasks: formSubtasks,
          completed: editingTask.completed,
          completedAtMillis: editingTask.completedAtMillis ?? null,
        });
      } else {
        await onCreateTask(
          {
            title: trimmed,
            notes: formNotes,
            priority: formPriority,
            category: formCategory,
            dueAtMillis,
            reminderEnabled: formReminder,
            dailyReminderEnabled: formDailyReminder,
            dailyReminderHour: parsedDailyH,
            dailyReminderMinute: parsedDailyM,
            subtasks: formSubtasks,
          },
          { alsoCreateTimeBlock: createSeparateBlock },
        );
      }
      setModalMode(null);
    } finally {
      setIsModalSaving(false);
    }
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
              placeholder="Search tasks &amp; subtasks..."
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
      <div className="flex flex-wrap items-center gap-3 text-xs">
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
      </div>

      {/* Quick-Add Inline Bar */}
      <form
        onSubmit={handleQuickAdd}
        className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl px-4 py-2.5 flex flex-wrap items-center gap-3 focus-within:border-[#4772FA]"
      >
        <Plus className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
        <input
          type="text"
          value={quickTitle}
          maxLength={CADENCE_LIMITS.TITLE_MAX}
          onChange={(e) => setQuickTitle(e.target.value)}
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
        <button
          type="submit"
          disabled={!quickTitle.trim() || isQuickSaving}
          className="px-4 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3A61DC] dark:bg-[#6C92FF] dark:text-[#0B2066] disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
        >
          Add
        </button>
      </form>

      {/* Main List + Desktop Detail Inspector */}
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
                const doneSubtasks = subtasks.filter((s) => s.completed).length;
                const isExpanded = Boolean(expandedTaskIds[task.id]);
                const inBlocks = scheduledBlockTaskIds.has(task.id);
                const isInspected = inspectedTaskId === task.id;

                return (
                  <div
                    key={task.id}
                    className={`transition-colors ${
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
                          aria-label={`Toggle "${task.title}"`}
                          onClick={() => onToggleTask(task)}
                          className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                            task.completed
                              ? 'bg-[#149E73] border-[#149E73] text-white'
                              : `${PRIORITY_BORDER[task.priority]} bg-white dark:bg-[#1C2029]`
                          }`}
                        >
                          {task.completed && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                        </button>

                        <div className="min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() =>
                              setInspectedTaskId((prev) => (prev === task.id ? null : task.id))
                            }
                            className="text-left w-full cursor-pointer"
                          >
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
                          </button>

                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                            <span className={`font-medium ${PRIORITY_LABEL_CLASS[task.priority]}`}>
                              {task.priority}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{task.category}</span>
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
                              onClick={() =>
                                setExpandedTaskIds((prev) => ({
                                  ...prev,
                                  [task.id]: !prev[task.id],
                                }))
                              }
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3 h-3" />
                              ) : (
                                <ChevronRight className="w-3 h-3" />
                              )}
                              <CheckSquare className="w-3 h-3 text-[#4772FA]" />
                              <span className="font-mono tabular-nums">
                                {subtasks.length > 0 ? `${doneSubtasks}/${subtasks.length}` : 'Subtasks'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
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
                          onClick={() => openEditModal(task)}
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

                    {/* Inline Expandable Subtasks Checklist */}
                    {isExpanded && (
                      <div className="pl-14 pr-5 pb-4 space-y-2">
                        {subtasks.length > 0 && (
                          <ul className="space-y-1.5">
                            {subtasks.map((sub) => (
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
                                <button
                                  type="button"
                                  onClick={() => void onDeleteSubtask(task, sub.id)}
                                  aria-label={`Remove subtask "${sub.title}"`}
                                  className="text-[#5E6678] hover:text-[#E13B44] p-0.5 cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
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
                              value={inlineSubtaskDrafts[task.id] ?? ''}
                              maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                              onChange={(e) =>
                                setInlineSubtaskDrafts((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value,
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

        {/* Desktop Right-Side Task Detail Inspector */}
        {inspectedTask && (
          <aside className="xl:col-span-4 bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 space-y-4 sticky top-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#4772FA] dark:text-[#6C92FF]">
                  Task Details
                </p>
                <h3 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words mt-0.5">
                  {inspectedTask.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectedTaskId(null)}
                aria-label="Close task inspector"
                className="p-1.5 rounded-lg text-[#5E6678] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`font-semibold ${PRIORITY_LABEL_CLASS[inspectedTask.priority]}`}>
                {inspectedTask.priority}
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-[#5E6678] dark:text-[#A2ABB9]">{inspectedTask.category}</span>
              {inspectedTask.dueAtMillis != null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                    {formatDueAtMillis(inspectedTask.dueAtMillis)}
                  </span>
                </>
              )}
            </div>

            {inspectedTask.notes && (
              <div className="p-3 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] text-xs text-[#1A1D24] dark:text-[#F2F4F8] whitespace-pre-wrap">
                {inspectedTask.notes}
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] inline-flex items-center gap-1.5">
                  <ListChecks className="w-3.5 h-3.5 text-[#4772FA]" />
                  <span>Subtasks</span>
                </span>
                <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  {(inspectedTask.subtasks ?? []).filter((s) => s.completed).length}/
                  {(inspectedTask.subtasks ?? []).length}
                </span>
              </div>

              {(inspectedTask.subtasks ?? []).length > 0 ? (
                <ul className="space-y-1.5 max-h-56 overflow-y-auto">
                  {(inspectedTask.subtasks ?? []).map((sub) => (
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
                      <button
                        type="button"
                        onClick={() => void onDeleteSubtask(inspectedTask, sub.id)}
                        className="text-[#5E6678] hover:text-[#E13B44] p-0.5 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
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
                    value={inlineSubtaskDrafts[inspectedTask.id] ?? ''}
                    maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                    onChange={(e) =>
                      setInlineSubtaskDrafts((prev) => ({
                        ...prev,
                        [inspectedTask.id]: e.target.value,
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

            <div className="pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] flex items-center gap-2">
              <button
                type="button"
                onClick={() => openEditModal(inspectedTask)}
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

      {/* Full Cadence Task Modal with Subtasks Builder */}
      {modalMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={modalMode === 'edit' ? 'Edit Task' : 'New Task'}
          className="fixed inset-0 z-50 bg-[#1A1D24]/40 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                {modalMode === 'edit' ? 'Edit Task' : 'Create Task'}
              </h2>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Title</span>
                <input
                  type="text"
                  autoFocus
                  required
                  value={formTitle}
                  maxLength={CADENCE_LIMITS.TITLE_MAX}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Draft quarterly editorial calendar"
                  className="w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Notes</span>
                <textarea
                  rows={2}
                  value={formNotes}
                  maxLength={CADENCE_LIMITS.NOTES_MAX}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Optional details or milestones..."
                  className="w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
              </label>

              {/* Subtasks Builder (matches TaskEditorSheet.kt) */}
              <div className="bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    Subtasks ({formSubtasks.length}/{CADENCE_LIMITS.SUBTASKS_MAX})
                  </span>
                </div>

                {formSubtasks.length > 0 && (
                  <ul className="space-y-1.5 max-h-36 overflow-y-auto">
                    {formSubtasks.map((sub) => (
                      <li
                        key={sub.id}
                        className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#343A48]"
                      >
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={sub.completed}
                            onChange={() =>
                              setFormSubtasks((prev) =>
                                prev.map((s) =>
                                  s.id === sub.id ? { ...s, completed: !s.completed } : s,
                                ),
                              )
                            }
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
                        <button
                          type="button"
                          onClick={() =>
                            setFormSubtasks((prev) => prev.filter((s) => s.id !== sub.id))
                          }
                          aria-label={`Remove "${sub.title}"`}
                          className="text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {formSubtasks.length < CADENCE_LIMITS.SUBTASKS_MAX && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newSubtaskInput}
                      maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                      onChange={(e) => setNewSubtaskInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddModalSubtask();
                        }
                      }}
                      placeholder="Add step (press Enter or Add)..."
                      className="flex-1 text-xs bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                    />
                    <button
                      type="button"
                      onClick={handleAddModalSubtask}
                      disabled={!newSubtaskInput.trim()}
                      className="px-3 py-1.5 rounded-lg bg-[#4772FA] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Priority
                  </span>
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="LOW">LOW</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Category
                  </span>
                  <input
                    type="text"
                    list="cadence-categories"
                    value={formCategory}
                    maxLength={CADENCE_LIMITS.CATEGORY_MAX}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                  <datalist id="cadence-categories">
                    {categories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Due Date
                  </span>
                  <input
                    type="date"
                    value={formDueDate}
                    onChange={(e) => setFormDueDate(e.target.value)}
                    className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Due Time
                  </span>
                  <input
                    type="time"
                    value={formDueTime}
                    onChange={(e) => setFormDueTime(e.target.value)}
                    className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>
              </div>

              <div className="bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3.5 space-y-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    Deadline alert notification
                  </span>
                  <input
                    type="checkbox"
                    checked={formReminder}
                    onChange={(e) => setFormReminder(e.target.checked)}
                    className="accent-[#4772FA] w-4 h-4"
                  />
                </label>

                <div className="flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formDailyReminder}
                      onChange={(e) => setFormDailyReminder(e.target.checked)}
                      className="accent-[#4772FA] w-4 h-4"
                    />
                    <span className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                      Daily recurring reminder
                    </span>
                  </label>
                  {formDailyReminder && (
                    <input
                      type="time"
                      value={formDailyTime}
                      onChange={(e) => setFormDailyTime(e.target.value)}
                      className="text-xs font-mono tabular-nums bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1 text-[#1A1D24] dark:text-[#F2F4F8]"
                    />
                  )}
                </div>

                {modalMode === 'create' && (
                  <label className="flex items-center justify-between pt-2 border-t border-[#E7ECF3] dark:border-[#343A48] cursor-pointer">
                    <span className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                      Also add to Time Blocking today
                    </span>
                    <input
                      type="checkbox"
                      checked={createSeparateBlock}
                      onChange={(e) => setCreateSeparateBlock(e.target.checked)}
                      className="accent-[#149E73] w-4 h-4"
                    />
                  </label>
                )}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!formTitle.trim() || isModalSaving}
                  className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:text-[#0B2066] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                >
                  {isModalSaving ? 'Saving...' : modalMode === 'edit' ? 'Save Changes' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
