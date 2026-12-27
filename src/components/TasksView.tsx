import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useDoubleTapList } from '../lib/useDoubleTap';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BookOpen,
  CalendarClock,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  FolderInput,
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
import { TaskRowActionsMenu, type TaskRowActionItem } from './TaskRowActionsMenu';
import { MoveTaskModal } from './MoveTaskModal';
import {
  buildChildrenMap,
  buildTaskByIdMap,
  getTaskTreeProgress,
  type ReparentTarget,
} from '../lib/taskTreeLogic';
import {
  capitalizeLeadingLetter,
  combineDateTimeDefaultEndOfDay,
  computeGeneralTaskStreak,
  computeScopeCountsWithSubtasks,
  countTaskSubtaskSteps,
  filterAndSortTaskEntries,
  formatDueAtMillis,
  getDailyLogForDay,
  getSubtaskChildProgress,
  getSubtaskProgressForDay,
  getTaskJournalLogCount,
  getTodayDayKey,
  hasIncompleteSubtasksForDay,
  isChildCompletedForDay,
  isGeneralTask,
  isProjectedSubtaskOverdue,
  isSubtaskCompletedForDay,
  isTaskCompletedForDay,
  isTaskOverdue,
  resolveEffectiveTaskPriority,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
  usesPriorityBySubtasks,
} from '../lib/cadenceLogic';
import {
  CADENCE_LIMITS,
  PRESET_CATEGORIES,
  type AimItem,
  type JournalEntryItem,
  type ProjectedSubtaskEntry,
  type SubtaskItem,
  type TaskFilterScope,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import type { TaskPayloadInput } from '../lib/cadenceFirestore';
import { TaskEditorModal } from './TaskEditorModal';
import {
  BulkSelectCheckbox,
  useBulkSelect,
  useRegisterBulkVisibleIds,
} from './BulkSelectContext';

interface TasksViewProps {
  tasks: TaskItem[];
  allTasks?: TaskItem[];
  aims?: AimItem[];
  journalEntries?: JournalEntryItem[];
  blocks?: TimeBlockItem[];
  scheduledBlockTaskIds: Set<string>;
  scope?: TaskFilterScope;
  onScopeChange?: (scope: TaskFilterScope) => void;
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
  onCreateChildTask?: (parentTask: TaskItem, title: string) => Promise<void> | void;
  onReparentTask?: (sourceTask: TaskItem, target: ReparentTarget) => Promise<void>;
  onToggleTask: (task: TaskItem) => void;
  onUpdateTask: (
    taskId: string,
    input: TaskPayloadInput & { completed: boolean; completedAtMillis?: number | null },
  ) => Promise<void>;
  onToggleSubtask: (task: TaskItem, subtaskId: string, dayKey?: string) => Promise<void>;
  onToggleSubtaskChild?: (
    task: TaskItem,
    subtaskId: string,
    childId: string,
    dayKey?: string,
  ) => Promise<void>;
  onSaveDailyLogNote?: (task: TaskItem, dayKey: string, note: string) => Promise<void>;
  onAddSubtask: (task: TaskItem, title: string) => Promise<void>;
  onDeleteSubtask: (task: TaskItem, subtaskId: string) => Promise<void>;
  onReorderSubtasks?: (task: TaskItem, fromIndex: number, toIndex: number) => Promise<void>;
  onDeleteTask: (task: TaskItem) => void;
  onMoveOverdueToActive?: (task: TaskItem, newDueAtMillis: number) => Promise<void>;
  onMoveOverdueSubtaskToActive?: (
    task: TaskItem,
    subtask: SubtaskItem,
    newDueAtMillis: number,
  ) => Promise<void>;
  onScheduleTaskAsBlock: (task: TaskItem) => void;
  onScheduleSubtaskAsBlock?: (parentTask: TaskItem, subtask: SubtaskItem) => void;
  onOpenTaskEditor: (task: TaskItem) => void;
  onOpenSubtaskEditor?: (task: TaskItem, subtask: SubtaskItem) => void;
  onOpenTaskJournal?: (task: TaskItem, subtask?: SubtaskItem | null) => void;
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
  allTasks,
  aims = [],
  journalEntries = [],
  blocks = [],
  scheduledBlockTaskIds,
  scope: controlledScope,
  onScopeChange,
  openCreateNonce,
  prefillCreateDueDate,
  prefillCreateAimId,
  externalAimFilterId,
  onConsumeExternalAimFilter,
  onConsumeOpenCreate,
  onCreateTask,
  onCreateChildTask,
  onReparentTask,
  onToggleTask,
  onUpdateTask,
  onToggleSubtask,
  onToggleSubtaskChild,
  onSaveDailyLogNote,
  onAddSubtask,
  onDeleteSubtask,
  onReorderSubtasks,
  onDeleteTask,
  onMoveOverdueToActive,
  onMoveOverdueSubtaskToActive,
  onScheduleTaskAsBlock,
  onScheduleSubtaskAsBlock,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
  onOpenTaskJournal,
}: TasksViewProps) {
  const getDoubleTap = useDoubleTapList();
  const {
    session: bulkSession,
    isScopeActive: isBulkScopeActive,
    isSelected: isBulkSelected,
    toggleItem: toggleBulkItem,
  } = useBulkSelect();
  const isBulkTasksActive = isBulkScopeActive('tasks');
  const [localScope, setLocalScope] = useState<TaskFilterScope>('TODAY');
  const scope = controlledScope ?? localScope;
  const setScope = (next: TaskFilterScope) => {
    if (onScopeChange) {
      onScopeChange(next);
    } else {
      setLocalScope(next);
    }
  };
  const [selectedPriority, setSelectedPriority] = useState<TaskPriority | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedAimId, setSelectedAimId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Inline subtask expand, daily progress drafts & inspector selection
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [dailyNoteDrafts, setDailyNoteDrafts] = useState<Record<string, string>>({});
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null);
  const [movingTask, setMovingTask] = useState<TaskItem | null>(null);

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

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const [nowMillis, setNowMillis] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMillis(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedPriority !== null ||
    selectedCategory !== null ||
    selectedAimId !== null;

  function clearAllFilters() {
    setSearchQuery('');
    setSelectedPriority(null);
    setSelectedCategory(null);
    setSelectedAimId(null);
  }

  useEffect(() => {
    if (externalAimFilterId) {
      setSelectedAimId(externalAimFilterId);
      setScope('ALL');
      onConsumeExternalAimFilter?.();
    }
  }, [externalAimFilterId, onConsumeExternalAimFilter]);

  const scopeCounts = useMemo(
    () => computeScopeCountsWithSubtasks(tasks, nowMillis),
    [tasks, nowMillis],
  );

  const aimMap = useMemo(() => {
    const map: Record<string, AimItem> = {};
    for (const a of aims) map[a.id] = a;
    return map;
  }, [aims]);

  const categories = useMemo(() => {
    const set = new Set<string>(PRESET_CATEGORIES);
    for (const t of tasks) {
      if (t.category) set.add(t.category);
      for (const s of t.subtasks ?? []) {
        if (s.category) set.add(s.category);
      }
    }
    for (const a of aims) {
      if (a.category) set.add(a.category);
    }
    return Array.from(set);
  }, [tasks, aims]);

  const treeSourceTasks = allTasks ?? tasks;
  const taskById = useMemo(() => buildTaskByIdMap(treeSourceTasks), [treeSourceTasks]);
  const childrenMap = useMemo(() => buildChildrenMap(treeSourceTasks), [treeSourceTasks]);

  const filteredEntries = useMemo(
    () =>
      filterAndSortTaskEntries(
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

  // Only suppress a child task from root rows if its parent is also visible in this scope list.
  const visibleRootTaskIds = useMemo(() => {
    const ids = new Set<string>();
    for (const entry of filteredEntries) {
      if (entry.kind === 'task') ids.add(entry.task.id);
    }
    return ids;
  }, [filteredEntries]);

  const visibleEntries = useMemo(
    () =>
      filteredEntries.filter((entry) => {
        if (entry.kind !== 'task') return true;
        const pId = entry.task.parentTaskId ?? null;
        return !pId || !visibleRootTaskIds.has(pId);
      }),
    [filteredEntries, visibleRootTaskIds],
  );

  const inspectedTask = useMemo(
    () => tasks.find((t) => t.id === inspectedTaskId) ?? null,
    [tasks, inspectedTaskId],
  );

  const visibleTaskIds = useMemo(
    () =>
      visibleEntries
        .filter((e): e is { kind: 'task'; key: string; priority: TaskPriority; dueAtMillis: number; task: TaskItem } => e.kind === 'task')
        .map((e) => e.task.id),
    [visibleEntries],
  );
  useRegisterBulkVisibleIds('tasks', visibleTaskIds, null, null, isBulkTasksActive);

  const activeLegacySubParentId =
    bulkSession?.scope === 'legacySubtasks' ? bulkSession.containerId : null;
  const visibleLegacySubIds = useMemo(() => {
    if (!activeLegacySubParentId) return [];
    const owner = taskById.get(activeLegacySubParentId);
    return (owner?.subtasks ?? []).map((s) => s.id);
  }, [activeLegacySubParentId, taskById]);
  useRegisterBulkVisibleIds(
    'legacySubtasks',
    visibleLegacySubIds,
    activeLegacySubParentId,
    null,
    Boolean(activeLegacySubParentId),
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
        taskType: 'STANDARD',
        priorityBySubtasks: false,
        dailyLogs: [],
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

  function handleToggleTaskSubtasks(task: TaskItem) {
    const isCurrentlyOpen = Boolean(expandedTaskIds[task.id]);
    if (isCurrentlyOpen) {
      setExpandedTaskIds((prev) => ({ ...prev, [task.id]: false }));
      setInspectedTaskId((prev) => (prev === task.id ? null : prev));
    } else {
      setExpandedTaskIds((prev) => ({ ...prev, [task.id]: true }));
      setInspectedTaskId(task.id);
    }
  }

  const scopes: { id: TaskFilterScope; label: string }[] = [
    { id: 'TODAY', label: 'Today' },
    { id: 'GENERAL', label: 'Daily' },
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

        <div className="flex items-center gap-2.5 flex-1 sm:flex-initial justify-end">
          <div className="relative flex-1 sm:flex-initial sm:w-60">
            <Search className="w-3.5 h-3.5 text-[#5E6678] dark:text-[#8E97A6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) {
                  e.stopPropagation();
                  setSearchQuery('');
                }
              }}
              placeholder="Search tasks… (/)"
              className="w-full min-h-[36px] pl-8 pr-3 py-1.5 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#5E6678]/70 dark:placeholder:text-[#8E97A6]/70 focus:border-[#4772FA] focus:outline-none transition-colors"
            />
          </div>

          <button
            type="button"
            onClick={() => openCreateModal('')}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-4 py-1.5 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:hover:bg-[#80A2FF] dark:text-[#0B2066] text-white text-xs font-semibold whitespace-nowrap shrink-0 shadow-xs transition-colors duration-150 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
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

        {hasActiveFilters && (
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline whitespace-nowrap cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear filters</span>
            </button>
          </div>
        )}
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
          {filteredEntries.length === 0 ? (
            <div className="bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] rounded-2xl p-10 text-center space-y-3.5">
              <img
                src="/assets/cadence/img_empty_tasks.jpg"
                alt="Calm empty task workspace"
                className="w-40 h-28 object-cover rounded-xl mx-auto border border-[#DCE2EC] dark:border-[#2C3240]"
              />
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                {hasActiveFilters ? 'No tasks match your filters' : 'No tasks here yet'}
              </h2>
              <p className="text-sm text-[#5E6678] dark:text-[#8E97A6] max-w-sm mx-auto">
                {hasActiveFilters
                  ? 'Try broadening your search or clearing the active filters.'
                  : 'Add a task above to start planning your day.'}
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="px-3.5 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] transition-colors cursor-pointer"
                  >
                    Clear filters
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openCreateModal('')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:text-[#0B2066] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Task</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl divide-y divide-[#E7ECF3] dark:divide-[#272C38] overflow-hidden">
              {visibleEntries.map((item) => {
                if (item.kind === 'subtask') {
                  const entry: ProjectedSubtaskEntry = item;
                  const subOverdue = isProjectedSubtaskOverdue(entry, nowMillis);
                  const subDueStr = formatDueAtMillis(entry.dueAtMillis);
                  const isReschedulingSub = rescheduleTaskId === entry.key;
                  const isSubBulkActive = isBulkScopeActive(
                    'legacySubtasks',
                    entry.parentTask.id,
                  );
                  const isSubBulkSelected =
                    isSubBulkActive &&
                    isBulkSelected('legacySubtasks', entry.subtask.id, entry.parentTask.id);

                  return (
                    <div
                      key={entry.key}
                      onClick={
                        isSubBulkActive
                          ? () => toggleBulkItem(entry.subtask.id)
                          : undefined
                      }
                      {...(!isSubBulkActive
                        ? getDoubleTap(
                            `tsub_flat_${entry.key}`,
                            onOpenTaskJournal
                              ? () => onOpenTaskJournal(entry.parentTask, entry.subtask)
                              : onOpenSubtaskEditor
                                ? () => onOpenSubtaskEditor(entry.parentTask, entry.subtask)
                                : undefined,
                          )
                        : {})}
                      title={
                        isSubBulkActive
                          ? 'Click to select or deselect subtask'
                          : 'Double-tap to open Subtask Progress Journal'
                      }
                      className={`transition-colors cursor-pointer select-none ${
                        isSubBulkSelected
                          ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A]'
                          : 'hover:bg-[#F6F7FB] dark:hover:bg-[#232732]'
                      }`}
                    >
                      <div className="px-5 py-3.5 flex items-start justify-between gap-4">
                        <div className="flex items-start gap-3.5 min-w-0 flex-1">
                          {isSubBulkActive ? (
                            <BulkSelectCheckbox
                              checked={isSubBulkSelected}
                              onToggle={() => toggleBulkItem(entry.subtask.id)}
                              label={`subtask "${entry.title}"`}
                              className="mt-0.5"
                            />
                          ) : (
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={entry.completed}
                              aria-label={`Toggle subtask "${entry.title}"`}
                              onClick={(e) => {
                                e.stopPropagation();
                                void onToggleSubtask(entry.parentTask, entry.subtask.id);
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                                entry.completed
                                  ? 'bg-[#149E73] border-[#149E73] text-white'
                                  : `${PRIORITY_BORDER[entry.priority]} bg-white dark:bg-[#1C2029]`
                              }`}
                            >
                              {entry.completed ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : null}
                            </button>
                          )}

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-medium break-words ${
                                entry.completed
                                  ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              {entry.title}
                            </p>
                            {entry.notes && (
                              <p className="mt-0.5 text-xs text-[#5E6678] dark:text-[#A2ABB9] line-clamp-1">
                                {entry.notes}
                              </p>
                            )}
                            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                              <span className={`font-medium ${PRIORITY_LABEL_CLASS[entry.priority]}`}>
                                {entry.priority}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{entry.category}</span>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] font-medium">
                                <CheckSquare className="w-3 h-3" />
                                <span className="truncate max-w-[160px]">
                                  from {entry.parentTask.title}
                                </span>
                              </span>
                              {subDueStr && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={`font-mono tabular-nums ${
                                      subOverdue ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium' : ''
                                    }`}
                                  >
                                    {subOverdue ? 'Overdue · ' : ''}
                                    {subDueStr}
                                  </span>
                                </>
                              )}
                              {entry.reminderEnabled && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1">
                                    <Bell className="w-3 h-3" />
                                    <span>Alert</span>
                                  </span>
                                </>
                              )}
                              {entry.dailyReminderEnabled && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                                    <Repeat className="w-3 h-3" />
                                    <span>
                                      Daily {String(entry.dailyReminderHour).padStart(2, '0')}:
                                      {String(entry.dailyReminderMinute).padStart(2, '0')}
                                    </span>
                                  </span>
                                </>
                              )}
                              {entry.dailyReminderRandomEnabled && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#149E73] dark:text-[#34D399]">
                                    <Shuffle className="w-3 h-3" />
                                    <span>Random {entry.dailyReminderRandomCount}×/day</span>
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
                          {subOverdue && onMoveOverdueSubtaskToActive && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isReschedulingSub) {
                                  setRescheduleTaskId(null);
                                  setRescheduleError('');
                                } else {
                                  setRescheduleTaskId(entry.key);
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
                          {onOpenTaskJournal && (() => {
                            const subLogCount = getTaskJournalLogCount(
                              journalEntries,
                              entry.parentTask.id,
                              entry.subtask.id,
                            );
                            return (
                              <button
                                type="button"
                                onClick={() => onOpenTaskJournal(entry.parentTask, entry.subtask)}
                                title="Open Subtask Progress Journal"
                                aria-label={`Open progress journal for subtask "${entry.title}"`}
                                className="inline-flex items-center gap-1 p-2 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#343A48] hover:text-[#4772FA] dark:hover:text-[#6C92FF] transition-colors cursor-pointer"
                              >
                                <BookOpen className="w-4 h-4" />
                                {subLogCount > 0 && (
                                  <span className="text-[11px] font-mono tabular-nums">
                                    {subLogCount}
                                  </span>
                                )}
                              </button>
                            );
                          })()}
                          {onScheduleSubtaskAsBlock && (
                            <button
                              type="button"
                              onClick={() => onScheduleSubtaskAsBlock(entry.parentTask, entry.subtask)}
                              title="Schedule subtask in Time Blocking"
                              aria-label={`Schedule subtask "${entry.title}" as time block`}
                              className="p-2 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#343A48] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                            >
                              <Clock className="w-4 h-4" />
                            </button>
                          )}
                          {onOpenSubtaskEditor && (
                            <button
                              type="button"
                              onClick={() => onOpenSubtaskEditor(entry.parentTask, entry.subtask)}
                              aria-label={`Edit subtask "${entry.title}"`}
                              className="p-2 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#343A48] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void onDeleteSubtask(entry.parentTask, entry.subtask.id)}
                            aria-label={`Delete subtask "${entry.title}"`}
                            className="p-2 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#343A48] hover:text-[#E13B44] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {subOverdue && onMoveOverdueSubtaskToActive && isReschedulingSub && (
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
                                    'Choose a future date or time to move this subtask to Active.',
                                  );
                                  return;
                                }
                                setRescheduleError('');
                                await onMoveOverdueSubtaskToActive(
                                  entry.parentTask,
                                  entry.subtask,
                                  nextDue,
                                );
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
                    </div>
                  );
                }

                const task = item.task;
                const isGeneral = isGeneralTask(task);
                const doneToday = isTaskCompletedForDay(task, todayKey);
                const effectivePriority = resolveEffectiveTaskPriority(task);
                const autoPriority = usesPriorityBySubtasks(task);
                const stepCounts = countTaskSubtaskSteps(task);
                const todayLog = isGeneral ? getDailyLogForDay(task, todayKey) : null;
                const streak = isGeneral ? computeGeneralTaskStreak(task, todayKey) : 0;
                const overdue = isTaskOverdue(task, nowMillis);
                const dueStr = formatDueAtMillis(task.dueAtMillis);
                const subtasks = task.subtasks ?? [];
                const { done: doneSubtasks, total: totalSubtasks } = getSubtaskProgressForDay(
                  task,
                  todayKey,
                );
                const treeProg = getTaskTreeProgress(task, childrenMap);
                const lockedBySubtasks =
                  !doneToday &&
                  (hasIncompleteSubtasksForDay(task, todayKey) || treeProg.hasIncompleteChildren);
                const isExpanded = Boolean(expandedTaskIds[task.id]);
                const orphanParent =
                  task.parentTaskId && !visibleRootTaskIds.has(task.parentTaskId)
                    ? taskById.get(task.parentTaskId) ?? null
                    : null;
                const inBlocks = scheduledBlockTaskIds.has(task.id);
                const isInspected = inspectedTaskId === task.id;
                const isTaskBulkSelected =
                  isBulkTasksActive && isBulkSelected('tasks', task.id);

                return (
                  <div
                    key={task.id}
                    onClick={() => {
                      if (isBulkTasksActive) {
                        toggleBulkItem(task.id);
                        return;
                      }
                      handleToggleTaskSubtasks(task);
                    }}
                    {...(!isBulkTasksActive
                      ? getDoubleTap(
                          `ttask_${task.id}`,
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
                    className={`group/row transition-colors duration-150 cursor-pointer select-none ${
                      isTaskBulkSelected
                        ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A]'
                        : isInspected
                          ? 'bg-[#F0F3FA] dark:bg-[#20242F]'
                          : 'hover:bg-[#F7F8FC] dark:hover:bg-[#20242F]/70'
                    }`}
                  >
                    <div className="px-5 py-3.5 flex items-start justify-between gap-4">
                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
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
                            role="checkbox"
                            aria-checked={doneToday}
                            aria-disabled={lockedBySubtasks}
                            aria-label={
                              lockedBySubtasks
                                ? `Cannot complete "${task.title}" until all subtasks are completed`
                                : `Toggle "${task.title}"`
                            }
                            title={
                              lockedBySubtasks
                                ? `Complete all subtasks first (${doneSubtasks}/${totalSubtasks} done)`
                                : doneToday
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
                              doneToday
                                ? 'bg-[#149E73] border-[#149E73] text-white'
                                : lockedBySubtasks
                                  ? 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[#5E6678] dark:text-[#A2ABB9]'
                                  : `${PRIORITY_BORDER[effectivePriority]} bg-white dark:bg-[#1C2029]`
                            }`}
                          >
                            {doneToday ? (
                              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                            ) : lockedBySubtasks ? (
                              <Lock className="w-3 h-3" />
                            ) : null}
                          </button>
                        )}

                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-sm font-medium break-words ${
                              doneToday
                                ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                            }`}
                          >
                            {task.title}
                          </p>
                          {orphanParent && (
                            <p className="mt-0.5 text-[11px] text-[#4772FA] dark:text-[#6C92FF] truncate">
                              ↳ {orphanParent.title}
                            </p>
                          )}
                          {task.notes && (
                            <p className="mt-0.5 text-xs text-[#5E6678] dark:text-[#A2ABB9] line-clamp-1">
                              {task.notes}
                            </p>
                          )}
                          {isGeneral && todayLog?.note && (
                            <p className="mt-0.5 text-xs text-[#149E73] dark:text-[#34D399] line-clamp-1">
                              Today: {todayLog.note}
                            </p>
                          )}

                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                            <span className={`font-medium ${PRIORITY_LABEL_CLASS[effectivePriority]}`}>
                              {effectivePriority}
                            </span>
                            {autoPriority && (
                              <span className="font-mono tabular-nums text-[11px] opacity-80">
                                Auto · {stepCounts.total} {stepCounts.total === 1 ? 'step' : 'steps'}
                              </span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{task.category}</span>
                            {isGeneral && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] font-medium">
                                  <Repeat className="w-3 h-3" />
                                  <span>Daily repeat</span>
                                </span>
                                {streak > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums text-[#D97706] dark:text-[#FBBF24]">
                                      Streak {streak}d
                                    </span>
                                  </>
                                )}
                              </>
                            )}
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
                                handleToggleTaskSubtasks(task);
                              }}
                              onDoubleClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 -ml-0.5 rounded-md text-[11px] font-medium text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] hover:bg-[#E7ECF3]/70 dark:hover:bg-[#2A303E] transition-colors cursor-pointer"
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3 h-3" />
                              ) : (
                                <ChevronRight className="w-3 h-3" />
                              )}
                              <CheckSquare className="w-3 h-3 text-[#4772FA] dark:text-[#6C92FF]" />
                              <span className="font-mono tabular-nums">
                                {treeProg.directTotal + totalSubtasks > 0
                                  ? `${treeProg.directDone + doneSubtasks}/${treeProg.directTotal + totalSubtasks}`
                                  : 'Subtasks'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover/row:opacity-100 focus-within:opacity-100 transition-opacity"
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
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#4772FA] text-[#4772FA] dark:text-[#6C92FF] hover:bg-[#EDF2FF] dark:hover:bg-[#1E2A4A] text-xs font-medium whitespace-nowrap transition-colors cursor-pointer mr-1"
                          >
                            <CalendarClock className="w-3.5 h-3.5" />
                            <span>Move to Active</span>
                          </button>
                        )}
                        {(() => {
                          const taskLogCount = getTaskJournalLogCount(journalEntries, task.id);
                          const actionItems: TaskRowActionItem[] = [
                            ...(onOpenTaskJournal
                              ? [
                                  {
                                    key: 'journal',
                                    label: 'Progress journal',
                                    icon: <BookOpen className="w-3.5 h-3.5" />,
                                    badge: taskLogCount > 0 ? taskLogCount : null,
                                    tone: 'accent' as const,
                                    onSelect: () => onOpenTaskJournal(task, null),
                                  },
                                ]
                              : []),
                            {
                              key: 'schedule',
                              label: 'Schedule time block',
                              icon: <Clock className="w-3.5 h-3.5" />,
                              onSelect: () => onScheduleTaskAsBlock(task),
                            },
                            ...(onReparentTask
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
                          ];
                          return (
                            <TaskRowActionsMenu
                              items={actionItems}
                              ariaLabel={`Options for "${task.title}"`}
                            />
                          );
                        })()}
                        <button
                          type="button"
                          onClick={() => onDeleteTask(task)}
                          aria-label={`Delete "${task.title}"`}
                          className="p-2 rounded-lg text-[#5E6678] dark:text-[#9CA5B4] hover:bg-[#FDE8E9] dark:hover:bg-[#491C22] hover:text-[#E13B44] dark:hover:text-[#FF6B72] transition-colors cursor-pointer"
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
                        className="cadence-expand pl-12 sm:pl-14 pr-5 pb-4 space-y-2.5 cursor-default select-text"
                      >
                        {isGeneral && onSaveDailyLogNote && (
                          <div className="p-3 rounded-xl bg-[#EEF8F4] dark:bg-[#122D24] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-medium text-[#0A4D38] dark:text-[#A7F3D0]">
                                Today&apos;s Work &amp; Progress
                              </span>
                              <span className="text-[10px] font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6]">
                                {todayKey}
                              </span>
                            </div>
                            <textarea
                              rows={2}
                              value={dailyNoteDrafts[task.id] ?? todayLog?.note ?? ''}
                              maxLength={CADENCE_LIMITS.DAILY_LOG_NOTE_MAX}
                              onChange={(e) =>
                                setDailyNoteDrafts((prev) => ({
                                  ...prev,
                                  [task.id]: capitalizeLeadingLetter(e.target.value),
                                }))
                              }
                              placeholder="Log today's reps, notes, or progress..."
                              className="w-full text-xs bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2C3240] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#149E73] focus:outline-none resize-y"
                            />
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextVal = dailyNoteDrafts[task.id] ?? todayLog?.note ?? '';
                                  await onSaveDailyLogNote(task, todayKey, nextVal);
                                  setDailyNoteDrafts((prev) => {
                                    const copy = { ...prev };
                                    delete copy[task.id];
                                    return copy;
                                  });
                                }}
                                className="px-3 py-1 rounded-lg bg-[#149E73] hover:bg-[#0F835F] text-white text-[11px] font-medium transition-colors cursor-pointer"
                              >
                                Save Progress
                              </button>
                            </div>
                          </div>
                        )}

                        {subtasks.length > 0 && (
                          <ul className="divide-y divide-[#E3E8F0] dark:divide-[#272D3B] rounded-xl bg-[#F6F7FB]/85 dark:bg-[#171A22]">
                            {subtasks.map((sub, idx) => {
                              const effectiveParent = { ...task, priority: effectivePriority };
                              const subDone = isSubtaskCompletedForDay(task, sub, todayKey);
                              const childProg = getSubtaskChildProgress(sub, task, todayKey);
                              const subPrio = resolveSubtaskPriority(sub, effectiveParent);
                              const subCat = resolveSubtaskCategory(sub, effectiveParent);
                              const subDue = formatDueAtMillis(sub.dueAtMillis);
                              const subOver =
                                !subDone &&
                                sub.dueAtMillis != null &&
                                sub.dueAtMillis < nowMillis;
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
                                      ? () => toggleBulkItem(sub.id)
                                      : undefined
                                  }
                                  {...(!isSubBulkActive
                                    ? getDoubleTap(
                                        `tsub_${task.id}_${sub.id}`,
                                        onOpenTaskJournal
                                          ? () => onOpenTaskJournal(task, sub)
                                          : onOpenSubtaskEditor
                                            ? () => onOpenSubtaskEditor(task, sub)
                                            : undefined,
                                      )
                                    : {})}
                                  title={
                                    isSubBulkActive
                                      ? 'Click to select or deselect subtask'
                                      : 'Double-tap to open Subtask Progress Journal'
                                  }
                                  className={`group/sub text-xs py-2.5 px-3 first:rounded-t-xl last:rounded-b-xl transition-colors space-y-1.5 cursor-pointer ${
                                    isSubBulkSelected
                                      ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A]'
                                      : 'hover:bg-[#EEF1F7]/80 dark:hover:bg-[#1F2430]'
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
                                        <input
                                          type="checkbox"
                                          checked={subDone}
                                          onDoubleClick={(e) => e.stopPropagation()}
                                          onChange={() => void onToggleSubtask(task, sub.id)}
                                          className="mt-0.5 w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                                        />
                                      )}
                                      <div className="min-w-0 flex-1">
                                        <span
                                          className={`block truncate ${
                                            subDone
                                              ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                              : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                          }`}
                                        >
                                          <span className="font-mono tabular-nums text-[10px] text-[#5E6678] dark:text-[#A2ABB9] mr-1.5">
                                            #{idx + 1}
                                          </span>
                                          {sub.title}
                                        </span>
                                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                                          <span className={`font-medium ${PRIORITY_LABEL_CLASS[subPrio]}`}>
                                            {subPrio}
                                          </span>
                                          <span aria-hidden="true">·</span>
                                          <span>{subCat}</span>
                                          {childProg.total > 0 && (
                                            <>
                                              <span aria-hidden="true">·</span>
                                              <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                                {childProg.done}/{childProg.total} subtasks
                                              </span>
                                            </>
                                          )}
                                          {subDue && (
                                            <>
                                              <span aria-hidden="true">·</span>
                                              <span
                                                className={`font-mono tabular-nums ${
                                                  subOver
                                                    ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium'
                                                    : ''
                                                }`}
                                              >
                                                {subOver ? 'Overdue · ' : ''}
                                                {subDue}
                                              </span>
                                            </>
                                          )}
                                          {Boolean((sub.notes ?? '').trim()) && (
                                            <FileText className="w-3 h-3 opacity-75" />
                                          )}
                                          {sub.reminderEnabled && (
                                            <Bell className="w-3 h-3 opacity-75" />
                                          )}
                                          {sub.dailyReminderEnabled && (
                                            <Repeat className="w-3 h-3 text-[#4772FA] dark:text-[#6C92FF]" />
                                          )}
                                          {sub.dailyReminderRandomEnabled && (
                                            <Shuffle className="w-3 h-3 text-[#149E73] dark:text-[#34D399]" />
                                          )}
                                        </span>
                                      </div>
                                    </div>
                                    <div
                                      className="flex items-center gap-0.5 shrink-0 opacity-65 group-hover/sub:opacity-100 focus-within:opacity-100 transition-opacity"
                                      onDoubleClick={(e) => e.stopPropagation()}
                                    >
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
                                      {(() => {
                                        const subLogs = getTaskJournalLogCount(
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
                                                  badge: subLogs > 0 ? subLogs : null,
                                                  tone: 'accent' as const,
                                                  onSelect: () => onOpenTaskJournal(task, sub),
                                                },
                                              ]
                                            : []),
                                          ...(onScheduleSubtaskAsBlock
                                            ? [
                                                {
                                                  key: 'schedule',
                                                  label: 'Schedule time block',
                                                  icon: <Clock className="w-3.5 h-3.5" />,
                                                  onSelect: () =>
                                                    onScheduleSubtaskAsBlock(task, sub),
                                                },
                                              ]
                                            : []),
                                          ...(onOpenSubtaskEditor
                                            ? [
                                                {
                                                  key: 'edit',
                                                  label: 'Edit subtask',
                                                  icon: <Pencil className="w-3.5 h-3.5" />,
                                                  onSelect: () => onOpenSubtaskEditor(task, sub),
                                                },
                                              ]
                                            : []),
                                        ];
                                        return (
                                          <TaskRowActionsMenu
                                            items={subItems}
                                            ariaLabel={`Options for subtask "${sub.title}"`}
                                            size="sm"
                                          />
                                        );
                                      })()}
                                      <button
                                        type="button"
                                        onClick={() => void onDeleteSubtask(task, sub.id)}
                                        aria-label={`Remove subtask "${sub.title}"`}
                                        className="text-[#5E6678] hover:text-[#E13B44] p-1 cursor-pointer"
                                      >
                                        <X className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>

                                  {children.length > 0 && (
                                    <ul className="pl-5 space-y-1 border-l border-[#D5DCE6] dark:border-[#343A48] ml-1.5">
                                      {children.map((ch, cIdx) => {
                                        const chDone = isChildCompletedForDay(
                                          task,
                                          sub.id,
                                          ch,
                                          todayKey,
                                        );
                                        return (
                                          <li
                                            key={ch.id}
                                            className="flex items-start gap-2 text-[11px]"
                                          >
                                            <input
                                              type="checkbox"
                                              checked={chDone}
                                              onDoubleClick={(e) => e.stopPropagation()}
                                              onChange={() =>
                                                void onToggleSubtaskChild?.(task, sub.id, ch.id)
                                              }
                                              className="mt-0.5 w-3 h-3 accent-[#149E73] cursor-pointer shrink-0"
                                            />
                                            <div className="min-w-0 flex-1">
                                              <span
                                                className={
                                                  chDone
                                                    ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                                    : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                                }
                                              >
                                                <span className="font-mono tabular-nums text-[10px] text-[#5E6678] dark:text-[#A2ABB9] mr-1">
                                                  #{idx + 1}.{cIdx + 1}
                                                </span>
                                                {ch.title}
                                              </span>
                                              {ch.notes && (
                                                <p className="text-[10px] text-[#5E6678] dark:text-[#A2ABB9] line-clamp-1">
                                                  {ch.notes}
                                                </p>
                                              )}
                                            </div>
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
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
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
                  {getSubtaskProgressForDay(inspectedTask, todayKey).done}/
                  {getSubtaskProgressForDay(inspectedTask, todayKey).total}
                </span>
              </div>

              {!isTaskCompletedForDay(inspectedTask, todayKey) &&
                hasIncompleteSubtasksForDay(inspectedTask, todayKey) && (
                  <p className="text-[11px] text-[#D97706] dark:text-[#FBBF24]">
                    Complete all subtasks before clearing the main task.
                  </p>
                )}

              {(inspectedTask.subtasks ?? []).length > 0 ? (
                <ul className="divide-y divide-[#E3E8F0] dark:divide-[#272D3B] rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] max-h-64 overflow-y-auto">
                  {(inspectedTask.subtasks ?? []).map((sub, idx) => {
                    const effectiveInspectedParent = {
                      ...inspectedTask,
                      priority: resolveEffectiveTaskPriority(inspectedTask),
                    };
                    const subDone = isSubtaskCompletedForDay(inspectedTask, sub, todayKey);
                    const childProg = getSubtaskChildProgress(sub, inspectedTask, todayKey);
                    const subPrio = resolveSubtaskPriority(sub, effectiveInspectedParent);
                    const subCat = resolveSubtaskCategory(sub, effectiveInspectedParent);
                    const subDue = formatDueAtMillis(sub.dueAtMillis);
                    const subOver =
                      !subDone && sub.dueAtMillis != null && sub.dueAtMillis < nowMillis;
                    const isInspectorSubBulkActive = isBulkScopeActive(
                      'legacySubtasks',
                      inspectedTask.id,
                    );
                    const isInspectorSubBulkSelected =
                      isInspectorSubBulkActive &&
                      isBulkSelected('legacySubtasks', sub.id, inspectedTask.id);
                    return (
                      <li
                        key={sub.id}
                        onClick={
                          isInspectorSubBulkActive ? () => toggleBulkItem(sub.id) : undefined
                        }
                        {...(!isInspectorSubBulkActive
                          ? getDoubleTap(
                              `tisub_${inspectedTask.id}_${sub.id}`,
                              onOpenTaskJournal
                                ? () => onOpenTaskJournal(inspectedTask, sub)
                                : onOpenSubtaskEditor
                                  ? () => onOpenSubtaskEditor(inspectedTask, sub)
                                  : undefined,
                            )
                          : {})}
                        title={
                          isInspectorSubBulkActive
                            ? 'Click to select or deselect subtask'
                            : 'Double-tap to open Subtask Progress Journal'
                        }
                        className={`group/isub flex items-start justify-between gap-2 text-xs px-3 py-2 first:rounded-t-xl last:rounded-b-xl transition-colors cursor-pointer ${
                          isInspectorSubBulkSelected
                            ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A]'
                            : 'hover:bg-[#EEF1F7] dark:hover:bg-[#1F2430]'
                        }`}
                      >
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          {isInspectorSubBulkActive ? (
                            <BulkSelectCheckbox
                              size="sm"
                              checked={isInspectorSubBulkSelected}
                              onToggle={() => toggleBulkItem(sub.id)}
                              label={`subtask "${sub.title}"`}
                              className="mt-0.5"
                            />
                          ) : (
                            <input
                              type="checkbox"
                              checked={subDone}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onChange={() => void onToggleSubtask(inspectedTask, sub.id)}
                              className="mt-0.5 w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <span
                              className={`block break-words ${
                                subDone
                                  ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              <span className="font-mono tabular-nums text-[10px] text-[#5E6678] dark:text-[#A2ABB9] mr-1.5">
                                #{idx + 1}
                              </span>
                              {sub.title}
                            </span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                              <span className={`font-medium ${PRIORITY_LABEL_CLASS[subPrio]}`}>
                                {subPrio}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{subCat}</span>
                              {childProg.total > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                    {childProg.done}/{childProg.total} subtasks
                                  </span>
                                </>
                              )}
                              {subDue && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span
                                    className={`font-mono tabular-nums ${
                                      subOver
                                        ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium'
                                        : ''
                                    }`}
                                  >
                                    {subDue}
                                  </span>
                                </>
                              )}
                              {Boolean((sub.notes ?? '').trim()) && (
                                <FileText className="w-3 h-3 opacity-75" />
                              )}
                              {sub.reminderEnabled && <Bell className="w-3 h-3 opacity-75" />}
                              {sub.dailyReminderEnabled && (
                                <Repeat className="w-3 h-3 text-[#4772FA] dark:text-[#6C92FF]" />
                              )}
                              {sub.dailyReminderRandomEnabled && (
                                <Shuffle className="w-3 h-3 text-[#149E73] dark:text-[#34D399]" />
                              )}
                            </span>
                          </div>
                        </div>
                        <div
                          className="flex items-center gap-0.5 shrink-0"
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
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
                          {onOpenTaskJournal && (() => {
                            const subLogs = getTaskJournalLogCount(
                              journalEntries,
                              inspectedTask.id,
                              sub.id,
                            );
                            return (
                              <button
                                type="button"
                                onClick={() => onOpenTaskJournal(inspectedTask, sub)}
                                aria-label={`Open progress journal for subtask "${sub.title}"`}
                                title="Open Subtask Progress Journal"
                                className="inline-flex items-center gap-0.5 p-0.5 rounded text-[#5E6678] hover:text-[#4772FA] dark:text-[#A2ABB9] dark:hover:text-[#6C92FF] cursor-pointer"
                              >
                                <BookOpen className="w-3 h-3" />
                                {subLogs > 0 && (
                                  <span className="text-[10px] font-mono tabular-nums">
                                    {subLogs}
                                  </span>
                                )}
                              </button>
                            );
                          })()}
                          {onOpenSubtaskEditor && (
                            <button
                              type="button"
                              onClick={() => onOpenSubtaskEditor(inspectedTask, sub)}
                              aria-label={`Edit details for "${sub.title}"`}
                              title="Edit subtask details"
                              className="p-0.5 rounded text-[#5E6678] hover:text-[#4772FA] dark:text-[#A2ABB9] dark:hover:text-[#6C92FF] cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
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
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  Open this task&apos;s window to add unlimited nested subtasks.
                </p>
              )}

              {onOpenTaskJournal && (
                <button
                  type="button"
                  onClick={() => onOpenTaskJournal(inspectedTask, null)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:border-[#4772FA] cursor-pointer transition-colors"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  <span>Open task window to add subtasks</span>
                </button>
              )}
            </div>

            {inspectedTask.notes && (
              <div className="p-3 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] text-xs text-[#1A1D24] dark:text-[#F2F4F8] whitespace-pre-wrap">
                {inspectedTask.notes}
              </div>
            )}

            {isGeneralTask(inspectedTask) && (inspectedTask.dailyLogs ?? []).length > 0 && (
              <div className="p-3 rounded-xl bg-[#DDF5EC]/50 dark:bg-[#0D4D3A]/35 border border-[#149E73]/25 text-xs space-y-1">
                <p className="font-medium text-[#0A4D38] dark:text-[#C4FAEA]">
                  Daily Progress Log ({getDailyLogForDay(inspectedTask, todayKey)?.note ? 'Today' : 'Recent'})
                </p>
                <p className="text-[#1A1D24] dark:text-[#F2F4F8] whitespace-pre-wrap">
                  {getDailyLogForDay(inspectedTask, todayKey)?.note ||
                    inspectedTask.dailyLogs?.[0]?.note ||
                    'No progress note written yet.'}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`font-semibold ${
                  PRIORITY_LABEL_CLASS[resolveEffectiveTaskPriority(inspectedTask)]
                }`}
              >
                {resolveEffectiveTaskPriority(inspectedTask)}
              </span>
              {usesPriorityBySubtasks(inspectedTask) && (
                <span className="font-mono tabular-nums text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                  Auto · {countTaskSubtaskSteps(inspectedTask).total} steps
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="text-[#5E6678] dark:text-[#A2ABB9]">{inspectedTask.category}</span>
              {isGeneralTask(inspectedTask) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] font-medium">
                    <Repeat className="w-3 h-3" />
                    <span>Daily repeat</span>
                  </span>
                </>
              )}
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

            <div className="pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-2">
              {onOpenTaskJournal && (() => {
                const count = getTaskJournalLogCount(journalEntries, inspectedTask.id);
                return (
                  <button
                    type="button"
                    onClick={() => onOpenTaskJournal(inspectedTask, null)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3A63E6] text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>
                      Progress Journal{count > 0 ? ` (${count})` : ''}
                    </span>
                  </button>
                );
              })()}
              <div className="flex items-center gap-2">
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
          initialTaskType="STANDARD"
          aims={aims}
          categories={categories}
          onClose={() => setCreateModalOpen(false)}
          onCreateTask={onCreateTask}
          onUpdateTask={onUpdateTask}
          onScheduleSubtaskAsBlock={onScheduleSubtaskAsBlock}
        />
      )}

      {/* Recursive Move / Nest Task Modal */}
      {onReparentTask && (
        <MoveTaskModal
          open={Boolean(movingTask)}
          aims={aims}
          sourceTask={movingTask}
          tasks={treeSourceTasks}
          journalEntries={journalEntries}
          blocks={blocks}
          onClose={() => setMovingTask(null)}
          onConfirmReparent={onReparentTask}
        />
      )}
    </div>
  );
}
