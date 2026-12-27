import { useMemo, useState } from 'react';
import { useDoubleTapList } from '../lib/useDoubleTap';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  Check,
  CheckSquare,
  FileText,
  Lock,
  Pencil,
  Repeat,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import {
  combineDateTimeDefaultEndOfDay,
  countTaskSubtaskSteps,
  formatDueAtMillis,
  formatTaskCategoryDisplay,
  getSubtaskChildProgress,
  getSubtaskProgressForDay,
  getTodayDayKey,
  hasIncompleteSubtasksForDay,
  isGeneralTask,
  isProjectedSubtaskOverdue,
  isProjectedSubtaskToday,
  isSubtaskCompletedForDay,
  isTaskCompletedForDay,
  isTaskOverdue,
  isTaskToday,
  projectSubtaskEntries,
  resolveEffectiveTaskPriority,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
  usesPriorityBySubtasks,
} from '../lib/cadenceLogic';
import type {
  ProjectedSubtaskEntry,
  SubtaskItem,
  TaskItem,
  TaskPriority,
} from '../types/cadence';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';
import {
  BulkSelectCheckbox,
  useBulkSelect,
  useRegisterBulkVisibleIds,
} from './BulkSelectContext';

export type ActiveOverdueModalMode = 'active' | 'overdue';

interface ActiveOverdueModalProps {
  mode: ActiveOverdueModalMode;
  tasks: TaskItem[];
  onClose: () => void;
  onToggleTask: (task: TaskItem) => void;
  onToggleSubtask: (task: TaskItem, subtaskId: string) => Promise<void>;
  onDeleteTask: (task: TaskItem) => void;
  onMoveOverdueToActive: (task: TaskItem, newDueAtMillis: number) => Promise<void>;
  onOpenTaskEditor: (task: TaskItem) => void;
  onOpenSubtaskEditor?: (task: TaskItem, subtask: SubtaskItem) => void;
  onOpenTaskJournal?: (task: TaskItem, subtask?: SubtaskItem | null) => void;
  onDeleteSubtask?: (task: TaskItem, subtaskId: string) => Promise<void>;
  onMoveOverdueSubtaskToActive?: (
    task: TaskItem,
    subtask: SubtaskItem,
    newDueAtMillis: number,
  ) => Promise<void>;
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

export function ActiveOverdueModal({
  mode,
  tasks,
  onClose,
  onToggleTask,
  onToggleSubtask,
  onDeleteTask,
  onMoveOverdueToActive,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
  onOpenTaskJournal,
  onDeleteSubtask,
  onMoveOverdueSubtaskToActive,
}: ActiveOverdueModalProps) {
  const nowMillis = Date.now();
  const todayKey = getTodayDayKey();
  const getDoubleTap = useDoubleTapList();
  const {
    session: bulkSession,
    isScopeActive: isBulkScopeActive,
    isSelected: isBulkSelected,
    toggleItem: toggleBulkItem,
  } = useBulkSelect();
  const isBulkTasksActive = isBulkScopeActive('tasks');

  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const [rescheduleTaskId, setRescheduleTaskId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(todayKey);
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [rescheduleError, setRescheduleError] = useState('');
  const [isMoving, setIsMoving] = useState(false);

  const isDirty =
    rescheduleTaskId !== null && (rescheduleDate !== todayKey || rescheduleTime !== '');

  const dismissGuard = useModalDismissGuard({
    isDirty,
    onClose,
    busy: isMoving,
  });

  type ModalEntry =
    | { kind: 'task'; key: string; priority: TaskPriority; dueAtMillis: number; task: TaskItem }
    | { kind: 'subtask'; key: string; priority: TaskPriority; dueAtMillis: number; entry: ProjectedSubtaskEntry };

  const { activeTodayEntries, overdueEntries } = useMemo(() => {
    const active: ModalEntry[] = [];
    const overdue: ModalEntry[] = [];
    for (const task of tasks) {
      if (isTaskCompletedForDay(task, todayKey)) continue;
      const item: ModalEntry = {
        kind: 'task',
        key: `task_${task.id}`,
        priority: resolveEffectiveTaskPriority(task),
        dueAtMillis: task.dueAtMillis ?? Number.MAX_SAFE_INTEGER,
        task,
      };
      if (isTaskOverdue(task, nowMillis)) {
        overdue.push(item);
      } else if (isTaskToday(task, nowMillis)) {
        active.push(item);
      }
    }
    const projected = projectSubtaskEntries(tasks, { includeRecurringWithoutDue: true });
    for (const entry of projected) {
      if (entry.completed || entry.parentTask.completed) continue;
      const item: ModalEntry = {
        kind: 'subtask',
        key: entry.key,
        priority: entry.priority,
        dueAtMillis: entry.dueAtMillis ?? Number.MAX_SAFE_INTEGER,
        entry,
      };
      if (isProjectedSubtaskOverdue(entry, nowMillis)) {
        overdue.push(item);
      } else if (isProjectedSubtaskToday(entry, nowMillis)) {
        active.push(item);
      }
    }
    const priorityRank: Record<TaskPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    const sortFn = (a: ModalEntry, b: ModalEntry) => {
      if (priorityRank[a.priority] !== priorityRank[b.priority]) {
        return priorityRank[a.priority] - priorityRank[b.priority];
      }
      return a.dueAtMillis - b.dueAtMillis;
    };
    return {
      activeTodayEntries: active.sort(sortFn),
      overdueEntries: overdue.sort(sortFn),
    };
  }, [tasks, nowMillis]);

  const displayedEntriesForBulk = mode === 'overdue' ? overdueEntries : activeTodayEntries;
  const visibleModalTaskIds = useMemo(
    () =>
      displayedEntriesForBulk
        .filter((e): e is { kind: 'task'; key: string; priority: TaskPriority; dueAtMillis: number; task: TaskItem } => e.kind === 'task')
        .map((e) => e.task.id),
    [displayedEntriesForBulk],
  );
  useRegisterBulkVisibleIds('tasks', visibleModalTaskIds, null, null, isBulkTasksActive);

  const activeLegacySubParentId =
    bulkSession?.scope === 'legacySubtasks' ? bulkSession.containerId : null;
  const visibleLegacySubIds = useMemo(() => {
    if (!activeLegacySubParentId) return [];
    const owner = tasks.find((t) => t.id === activeLegacySubParentId);
    return (owner?.subtasks ?? []).map((s) => s.id);
  }, [activeLegacySubParentId, tasks]);
  useRegisterBulkVisibleIds(
    'legacySubtasks',
    visibleLegacySubIds,
    activeLegacySubParentId,
    null,
    Boolean(activeLegacySubParentId),
  );

  async function handleConfirmMove(target: ModalEntry) {
    if (!rescheduleDate) {
      setRescheduleError('Select a new date.');
      return;
    }
    const dueMillis = combineDateTimeDefaultEndOfDay(rescheduleDate, rescheduleTime);
    if (dueMillis == null) {
      setRescheduleError('Invalid date selected.');
      return;
    }
    if (dueMillis <= Date.now()) {
      setRescheduleError('Choose a future date or time so the item moves out of Overdue.');
      return;
    }
    setRescheduleError('');
    setIsMoving(true);
    try {
      if (target.kind === 'task') {
        await onMoveOverdueToActive(target.task, dueMillis);
      } else if (onMoveOverdueSubtaskToActive) {
        await onMoveOverdueSubtaskToActive(target.entry.parentTask, target.entry.subtask, dueMillis);
      }
      setRescheduleTaskId(null);
      setRescheduleTime('');
    } finally {
      setIsMoving(false);
    }
  }

  function renderTaskRow(task: TaskItem, isOverdue: boolean) {
    const isGeneral = isGeneralTask(task);
    const doneToday = isTaskCompletedForDay(task, todayKey);
    const effectivePriority = resolveEffectiveTaskPriority(task);
    const autoPriority = usesPriorityBySubtasks(task);
    const stepCounts = countTaskSubtaskSteps(task);
    const subtasks = task.subtasks ?? [];
    const { done, total } = getSubtaskProgressForDay(task, todayKey);
    const locked = !doneToday && hasIncompleteSubtasksForDay(task, todayKey);
    const expanded = Boolean(expandedTaskIds[task.id]);
    const isRescheduling = rescheduleTaskId === task.id;
    const dueLabel = formatDueAtMillis(task.dueAtMillis);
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
          setExpandedTaskIds((prev) => ({
            ...prev,
            [task.id]: !prev[task.id],
          }));
        }}
        {...(!isBulkTasksActive
          ? getDoubleTap(
              `aotask_${task.id}`,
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
        className={`py-3 px-2 space-y-2.5 cursor-pointer select-none rounded-xl transition-colors ${
          isTaskBulkSelected ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A]' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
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
                  if (locked) {
                    setExpandedTaskIds((prev) => ({ ...prev, [task.id]: true }));
                  }
                  onToggleTask(task);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                aria-label={`Toggle "${task.title}"`}
                className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                  doneToday
                    ? 'bg-[#149E73] border-[#149E73] text-white'
                    : locked
                      ? 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[#5E6678]'
                      : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA]'
                }`}
              >
                {doneToday ? (
                  <Check className="w-3.5 h-3.5" />
                ) : locked ? (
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
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                <span className={PRIORITY_TEXT_CLASS[effectivePriority]}>{effectivePriority}</span>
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
                  </>
                )}
                {dueLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-mono tabular-nums ${
                        isOverdue ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium' : ''
                      }`}
                    >
                      {dueLabel}
                    </span>
                  </>
                )}
                {total > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                      <CheckSquare className="w-3 h-3" />
                      <span>
                        {done}/{total}
                      </span>
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {isOverdue && (
            <div
              className="flex items-center gap-1.5 shrink-0"
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => {
                  if (isRescheduling) {
                    setRescheduleTaskId(null);
                    setRescheduleError('');
                  } else {
                    setRescheduleTaskId(task.id);
                    setRescheduleDate(todayKey);
                    setRescheduleTime('');
                    setRescheduleError('');
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#4772FA] text-[#4772FA] dark:text-[#6C92FF] text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Move to Active</span>
              </button>

              <button
                type="button"
                onClick={() => onDeleteTask(task)}
                aria-label={`Delete overdue task "${task.title}"`}
                className="p-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Inline Move to Active Deadline Prompt */}
        {isOverdue && isRescheduling && (
          <div
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="ml-7 pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-2 cursor-default select-text"
          >
            <div className="flex flex-wrap items-end gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  New Date
                </span>
                <input
                  type="date"
                  value={rescheduleDate}
                  min={todayKey}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Time (optional · defaults to 11:59 PM)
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
                disabled={isMoving}
                onClick={() => void handleConfirmMove({ kind: 'task', key: `task_${task.id}`, priority: task.priority, dueAtMillis: task.dueAtMillis ?? Number.MAX_SAFE_INTEGER, task })}
                className="px-3 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                {isMoving ? 'Saving...' : 'Confirm'}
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

        {/* Inline Subtask Checklist */}
        {expanded && subtasks.length > 0 && (
          <ul
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="cadence-expand ml-7 divide-y divide-[#E3E8F0] dark:divide-[#272D3B] rounded-xl bg-[#F6F7FB]/85 dark:bg-[#171A22] cursor-default select-text"
          >
            {subtasks.map((sub, idx) => {
              const effectiveParent = { ...task, priority: resolveEffectiveTaskPriority(task) };
              const subDone = isSubtaskCompletedForDay(task, sub, todayKey);
              const childProg = getSubtaskChildProgress(sub, task, todayKey);
              const subPrio = resolveSubtaskPriority(sub, effectiveParent);
              const subCat = resolveSubtaskCategory(sub, effectiveParent);
              const subDue = formatDueAtMillis(sub.dueAtMillis);
              const subOver = !subDone && sub.dueAtMillis != null && sub.dueAtMillis < nowMillis;
              const isSubBulkActive = isBulkScopeActive('legacySubtasks', task.id);
              const isSubBulkSelected =
                isSubBulkActive && isBulkSelected('legacySubtasks', sub.id, task.id);
              return (
                <li
                  key={sub.id}
                  onClick={isSubBulkActive ? () => toggleBulkItem(sub.id) : undefined}
                  {...(!isSubBulkActive
                    ? getDoubleTap(
                        `aosub_${task.id}_${sub.id}`,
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
                  className={`text-xs flex items-start justify-between gap-2 py-2 px-3 first:rounded-t-xl last:rounded-b-xl transition-colors cursor-pointer ${
                    isSubBulkSelected
                      ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A]'
                      : 'hover:bg-[#EEF1F7] dark:hover:bg-[#1F2430]'
                  }`}
                >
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
                        <span className={`font-medium ${PRIORITY_TEXT_CLASS[subPrio]}`}>{subPrio}</span>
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
                            <span className={`font-mono tabular-nums ${subOver ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium' : ''}`}>
                              {subDue}
                            </span>
                          </>
                        )}
                        {Boolean((sub.notes ?? '').trim()) && <FileText className="w-3 h-3 opacity-75" />}
                        {sub.reminderEnabled && <Bell className="w-3 h-3 opacity-75" />}
                        {sub.dailyReminderEnabled && <Repeat className="w-3 h-3 text-[#4772FA] dark:text-[#6C92FF]" />}
                        {sub.dailyReminderRandomEnabled && <Shuffle className="w-3 h-3 text-[#149E73] dark:text-[#34D399]" />}
                      </span>
                    </div>
                  </div>
                  {onOpenSubtaskEditor && (
                    <button
                      type="button"
                      onClick={() => onOpenSubtaskEditor(task, sub)}
                      aria-label={`Edit subtask "${sub.title}"`}
                      className="p-0.5 rounded text-[#5E6678] hover:text-[#4772FA] shrink-0 cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  function renderSubtaskEntryRow(entry: ProjectedSubtaskEntry, isOverdue: boolean) {
    const isRescheduling = rescheduleTaskId === entry.key;
    const dueLabel = formatDueAtMillis(entry.dueAtMillis);
    const isSubBulkActive = isBulkScopeActive('legacySubtasks', entry.parentTask.id);
    const isSubBulkSelected =
      isSubBulkActive &&
      isBulkSelected('legacySubtasks', entry.subtask.id, entry.parentTask.id);

    return (
      <div
        key={entry.key}
        onClick={isSubBulkActive ? () => toggleBulkItem(entry.subtask.id) : undefined}
        {...(!isSubBulkActive
          ? getDoubleTap(
              `aops_${entry.key}`,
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
        className={`py-3 px-2 space-y-2.5 cursor-pointer select-none rounded-xl transition-colors ${
          isSubBulkSelected ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A]' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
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
                onClick={(e) => {
                  e.stopPropagation();
                  void onToggleSubtask(entry.parentTask, entry.subtask.id);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                aria-label={`Toggle subtask "${entry.title}"`}
                className="mt-0.5 w-5 h-5 rounded-md border-[1.5px] border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] flex items-center justify-center shrink-0 cursor-pointer"
              >
                {entry.completed ? <Check className="w-3.5 h-3.5" /> : null}
              </button>
            )}

            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                {entry.title}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                <span className={PRIORITY_TEXT_CLASS[entry.priority]}>{entry.priority}</span>
                <span aria-hidden="true">·</span>
                <span>{entry.category}</span>
                <span aria-hidden="true">·</span>
                <span className="text-[#4772FA] dark:text-[#6C92FF] truncate max-w-[160px]">
                  from {entry.parentTask.title}
                </span>
                {dueLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-mono tabular-nums ${
                        isOverdue ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium' : ''
                      }`}
                    >
                      {dueLabel}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div
            className="flex items-center gap-1.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {isOverdue && onMoveOverdueSubtaskToActive && (
              <button
                type="button"
                onClick={() => {
                  if (isRescheduling) {
                    setRescheduleTaskId(null);
                    setRescheduleError('');
                  } else {
                    setRescheduleTaskId(entry.key);
                    setRescheduleDate(todayKey);
                    setRescheduleTime('');
                    setRescheduleError('');
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#4772FA] text-[#4772FA] dark:text-[#6C92FF] text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                <CalendarClock className="w-3.5 h-3.5" />
                <span>Move to Active</span>
              </button>
            )}
            {onOpenSubtaskEditor && (
              <button
                type="button"
                onClick={() => onOpenSubtaskEditor(entry.parentTask, entry.subtask)}
                aria-label={`Edit subtask "${entry.title}"`}
                className="p-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] hover:text-[#4772FA] cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
            {isOverdue && onDeleteSubtask && (
              <button
                type="button"
                onClick={() => void onDeleteSubtask(entry.parentTask, entry.subtask.id)}
                aria-label={`Delete overdue subtask "${entry.title}"`}
                className="p-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {isOverdue && isRescheduling && onMoveOverdueSubtaskToActive && (
          <div
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="ml-7 pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-2 cursor-default select-text"
          >
            <div className="flex flex-wrap items-end gap-2">
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  New Date
                </span>
                <input
                  type="date"
                  value={rescheduleDate}
                  min={todayKey}
                  onChange={(e) => setRescheduleDate(e.target.value)}
                  className="text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Time (optional · defaults to 11:59 PM)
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
                disabled={isMoving}
                onClick={() =>
                  void handleConfirmMove({
                    kind: 'subtask',
                    key: entry.key,
                    priority: entry.priority,
                    dueAtMillis: entry.dueAtMillis ?? Number.MAX_SAFE_INTEGER,
                    entry,
                  })
                }
                className="px-3 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                {isMoving ? 'Saving...' : 'Confirm'}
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

  const isOverdueMode = mode === 'overdue';
  const displayedEntries = isOverdueMode ? overdueEntries : activeTodayEntries;
  const heading = isOverdueMode ? 'Overdue Tasks' : 'Active Tasks Today';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      onMouseDown={dismissGuard.handleBackdropMouseDown}
      onClick={dismissGuard.handleBackdropClick}
      className="cadence-backdrop fixed inset-0 z-50 bg-[#111318]/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
    >
      <div className="cadence-modal w-full max-w-xl bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2E3442] rounded-2xl shadow-xl overflow-hidden max-h-[85vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E3E8F0] dark:border-[#272D3B] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2
              className={`font-display text-base font-semibold inline-flex items-center gap-2 ${
                isOverdueMode
                  ? 'text-[#E13B44] dark:text-[#FF6B72]'
                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
              }`}
            >
              {isOverdueMode && <AlertTriangle className="w-4 h-4 shrink-0" />}
              <span>{heading}</span>
              <span
                className={`font-mono text-xs tabular-nums font-semibold ${
                  isOverdueMode
                    ? 'text-[#E13B44] dark:text-[#FF6B72]'
                    : 'text-[#149E73] dark:text-[#34D399]'
                }`}
              >
                {displayedEntries.length}
              </span>
            </h2>
            <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
              Single-tap checks subtasks · Double-tap opens editor
            </p>
          </div>
          <button
            type="button"
            onClick={dismissGuard.handleRequestClose}
            aria-label={`Close ${heading}`}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <section className="p-5 overflow-y-auto flex-1">
          {displayedEntries.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#5E6678] dark:text-[#A2ABB9]">
              {isOverdueMode ? 'All deadlines are on track.' : 'No active tasks due today.'}
            </p>
          ) : (
            <div className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
              {displayedEntries.map((item) =>
                item.kind === 'task'
                  ? renderTaskRow(item.task, isOverdueMode)
                  : renderSubtaskEntryRow(item.entry, isOverdueMode),
              )}
            </div>
          )}
        </section>
      </div>

      <DiscardConfirmDialog
        open={dismissGuard.isConfirmOpen}
        onCancel={dismissGuard.cancelClose}
        onConfirm={dismissGuard.confirmDiscard}
      />
    </div>
  );
}
