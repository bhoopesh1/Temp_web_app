import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckSquare,
  Lock,
  Trash2,
  X,
} from 'lucide-react';
import {
  combineDateTimeDefaultEndOfDay,
  formatDueAtMillis,
  getSubtaskProgress,
  getTodayDayKey,
  hasIncompleteSubtasks,
  isTaskOverdue,
  isTaskToday,
} from '../lib/cadenceLogic';
import type { TaskItem, TaskPriority } from '../types/cadence';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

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
}: ActiveOverdueModalProps) {
  const nowMillis = Date.now();
  const todayKey = getTodayDayKey();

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

  const { activeTodayTasks, overdueTasks } = useMemo(() => {
    const active: TaskItem[] = [];
    const overdue: TaskItem[] = [];
    for (const task of tasks) {
      if (task.completed) continue;
      if (isTaskOverdue(task, nowMillis)) {
        overdue.push(task);
      } else if (isTaskToday(task, nowMillis)) {
        active.push(task);
      }
    }
    const priorityRank: Record<TaskPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    const sortFn = (a: TaskItem, b: TaskItem) => {
      if (priorityRank[a.priority] !== priorityRank[b.priority]) {
        return priorityRank[a.priority] - priorityRank[b.priority];
      }
      return (a.dueAtMillis ?? Number.MAX_SAFE_INTEGER) - (b.dueAtMillis ?? Number.MAX_SAFE_INTEGER);
    };
    return {
      activeTodayTasks: active.sort(sortFn),
      overdueTasks: overdue.sort(sortFn),
    };
  }, [tasks, nowMillis]);

  async function handleConfirmMove(task: TaskItem) {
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
      setRescheduleError('Choose a future date or time so the task moves out of Overdue.');
      return;
    }
    setRescheduleError('');
    setIsMoving(true);
    try {
      await onMoveOverdueToActive(task, dueMillis);
      setRescheduleTaskId(null);
      setRescheduleTime('');
    } finally {
      setIsMoving(false);
    }
  }

  function renderTaskRow(task: TaskItem, isOverdue: boolean) {
    const subtasks = task.subtasks ?? [];
    const { done, total } = getSubtaskProgress(task);
    const locked = !task.completed && hasIncompleteSubtasks(task);
    const expanded = Boolean(expandedTaskIds[task.id]);
    const isRescheduling = rescheduleTaskId === task.id;
    const dueLabel = formatDueAtMillis(task.dueAtMillis);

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
        className="py-3 px-1 space-y-2.5 cursor-pointer select-none"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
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
                locked
                  ? 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[#5E6678]'
                  : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA]'
              }`}
            >
              {task.completed ? (
                <Check className="w-3.5 h-3.5" />
              ) : locked ? (
                <Lock className="w-3 h-3" />
              ) : null}
            </button>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                {task.title}
              </p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                <span className={PRIORITY_TEXT_CLASS[task.priority]}>{task.priority}</span>
                <span aria-hidden="true">·</span>
                <span>{task.category}</span>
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
                onClick={() => void handleConfirmMove(task)}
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
            className="ml-7 space-y-1 cursor-default select-text"
          >
            {subtasks.map((sub) => (
              <li key={sub.id} className="text-xs flex items-center gap-2 py-0.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sub.completed}
                    onChange={() => void onToggleSubtask(task, sub.id)}
                    className="w-3.5 h-3.5 accent-[#149E73] cursor-pointer"
                  />
                  <span
                    className={
                      sub.completed
                        ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                        : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                    }
                  >
                    {sub.title}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  const isOverdueMode = mode === 'overdue';
  const displayedTasks = isOverdueMode ? overdueTasks : activeTodayTasks;
  const heading = isOverdueMode ? 'Overdue Tasks' : 'Active Tasks Today';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={heading}
      onMouseDown={dismissGuard.handleBackdropMouseDown}
      onClick={dismissGuard.handleBackdropClick}
      className="fixed inset-0 z-50 bg-[#1A1D24]/40 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl overflow-hidden max-h-[85vh] flex flex-col">
        <div className="px-6 py-4 border-b border-[#E7ECF3] dark:border-[#272C38] flex items-center justify-between gap-4">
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
                {displayedTasks.length}
              </span>
            </h2>
            <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
              Single-tap checks subtasks · Double-tap opens task editor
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
          {displayedTasks.length === 0 ? (
            <p className="py-10 text-center text-xs text-[#5E6678] dark:text-[#A2ABB9]">
              {isOverdueMode ? 'All deadlines are on track.' : 'No active tasks due today.'}
            </p>
          ) : (
            <div className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]">
              {displayedTasks.map((t) => renderTaskRow(t, isOverdueMode))}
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
