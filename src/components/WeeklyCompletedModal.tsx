import { useEffect, useMemo } from 'react';
import { BookOpen, Check, CheckSquare, Pencil, Repeat, X } from 'lucide-react';
import {
  buildCompletedItemsForDay,
  formatTaskCategoryDisplay,
  parseDayKey,
  resolveEffectiveTaskPriority,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
} from '../lib/cadenceLogic';
import type { SubtaskItem, TaskItem, TaskPriority } from '../types/cadence';

interface WeeklyCompletedModalProps {
  dayKey: string;
  tasks: TaskItem[];
  onClose: () => void;
  onOpenTaskJournal?: (task: TaskItem, subtask?: SubtaskItem | null) => void;
  onOpenTaskEditor: (task: TaskItem) => void;
  onOpenSubtaskEditor?: (task: TaskItem, subtask: SubtaskItem) => void;
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

function formatTimeShort(millis?: number | null): string {
  if (millis == null) return '';
  return new Date(millis).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function WeeklyCompletedModal({
  dayKey,
  tasks,
  onClose,
  onOpenTaskJournal,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
}: WeeklyCompletedModalProps) {
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const breakdown = useMemo(() => buildCompletedItemsForDay(tasks, dayKey), [tasks, dayKey]);

  const dayDate = useMemo(() => parseDayKey(dayKey), [dayKey]);
  const titleLabel = dayDate
    ? dayDate.toLocaleDateString('en-US', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : dayKey;
  const shortWeekday = dayDate
    ? dayDate.toLocaleDateString('en-US', { weekday: 'long' })
    : dayKey;

  const taskAndCheckInCount = breakdown.completedTasks.length + breakdown.dailyCheckIns.length;
  const subtaskCount = breakdown.completedSubtasks.length;
  const totalCount = taskAndCheckInCount + subtaskCount;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/45 dark:bg-black/65 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="weekly-completed-title"
    >
      <div className="w-full max-w-lg max-h-[82vh] flex flex-col bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl shadow-xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E7ECF3] dark:border-[#272C38] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="weekly-completed-title"
              className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8] truncate"
            >
              {titleLabel}
            </h2>
            <p className="mt-0.5 text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#9CA5B4]">
              {taskAndCheckInCount}{' '}
              {taskAndCheckInCount === 1 ? 'task / check-in' : 'tasks & check-ins'}
              <span aria-hidden="true"> · </span>
              {subtaskCount} {subtaskCount === 1 ? 'subtask' : 'subtasks'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close completed summary"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#9CA5B4] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {totalCount === 0 ? (
            <div className="py-10 text-center space-y-1.5 border border-dashed border-[#D5DCE6] dark:border-[#343A48] rounded-xl">
              <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                No completed items recorded on {shortWeekday}.
              </p>
              <p className="text-xs text-[#5E6678] dark:text-[#8E97A6]">
                Completed tasks, Daily check-ins, and finished subtasks will appear here.
              </p>
            </div>
          ) : (
            <>
              {/* Completed Tasks */}
              {breakdown.completedTasks.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#5E6678] dark:text-[#A2ABB9]">
                      Completed Tasks
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6]">
                      {breakdown.completedTasks.length}
                    </span>
                  </div>
                  <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl overflow-hidden">
                    {breakdown.completedTasks.map((task) => {
                      const effPrio = resolveEffectiveTaskPriority(task);
                      const doneTime = formatTimeShort(
                        task.completedAtMillis ??
                          task.updatedAt?.toDate().getTime() ??
                          task.localUpdatedAtMillis ??
                          null,
                      );
                      return (
                        <li
                          key={task.id}
                          className="px-3.5 py-2.5 bg-[#F8F9FC] dark:bg-[#181B22] flex items-start justify-between gap-3"
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="mt-0.5 w-4 h-4 rounded bg-[#149E73] text-white flex items-center justify-center shrink-0">
                              <Check className="w-3 h-3 stroke-[2.5]" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                                {task.title}
                              </p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5E6678] dark:text-[#9CA5B4]">
                                <span className={`font-medium ${PRIORITY_TEXT_CLASS[effPrio]}`}>
                                  {effPrio}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{formatTaskCategoryDisplay(task.category, task.taskType)}</span>
                                {doneTime && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">{doneTime}</span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {onOpenTaskJournal && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenTaskJournal(task, null);
                                }}
                                title="Open Task Progress Journal"
                                aria-label={`Open journal for "${task.title}"`}
                                className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#4772FA] dark:hover:text-[#6C92FF] hover:bg-white dark:hover:bg-[#232732] transition-colors cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenTaskEditor(task);
                              }}
                              title="Edit task"
                              aria-label={`Edit "${task.title}"`}
                              className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#4772FA] dark:hover:text-[#6C92FF] hover:bg-white dark:hover:bg-[#232732] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {/* Daily Check-ins */}
              {breakdown.dailyCheckIns.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#5E6678] dark:text-[#A2ABB9]">
                      Daily Check-ins
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6]">
                      {breakdown.dailyCheckIns.length}
                    </span>
                  </div>
                  <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl overflow-hidden">
                    {breakdown.dailyCheckIns.map(({ task, note, updatedAtMillis }) => {
                      const effPrio = resolveEffectiveTaskPriority(task);
                      const doneTime = formatTimeShort(updatedAtMillis);
                      return (
                        <li
                          key={task.id}
                          className="px-3.5 py-2.5 bg-[#F8F9FC] dark:bg-[#181B22] flex items-start justify-between gap-3"
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="mt-0.5 w-4 h-4 rounded bg-[#4772FA] text-white flex items-center justify-center shrink-0">
                              <Repeat className="w-2.5 h-2.5 stroke-[2.5]" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                                {task.title}
                              </p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5E6678] dark:text-[#9CA5B4]">
                                <span className={`font-medium ${PRIORITY_TEXT_CLASS[effPrio]}`}>
                                  {effPrio}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>Daily</span>
                                {doneTime && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono tabular-nums">{doneTime}</span>
                                  </>
                                )}
                              </p>
                              {note && (
                                <p className="mt-1 text-xs text-[#5E6678] dark:text-[#A2ABB9] line-clamp-2">
                                  {note}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {onOpenTaskJournal && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenTaskJournal(task, null);
                                }}
                                title="Open Daily Task Journal"
                                aria-label={`Open journal for "${task.title}"`}
                                className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#4772FA] dark:hover:text-[#6C92FF] hover:bg-white dark:hover:bg-[#232732] transition-colors cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenTaskEditor(task);
                              }}
                              title="Edit task"
                              aria-label={`Edit "${task.title}"`}
                              className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#4772FA] dark:hover:text-[#6C92FF] hover:bg-white dark:hover:bg-[#232732] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {/* Completed Subtasks */}
              {breakdown.completedSubtasks.length > 0 && (
                <section className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-[#5E6678] dark:text-[#A2ABB9]">
                      Completed Subtasks
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#8E97A6]">
                      {breakdown.completedSubtasks.length}
                    </span>
                  </div>
                  <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl overflow-hidden">
                    {breakdown.completedSubtasks.map((entry) => {
                      const effParent = {
                        ...entry.parentTask,
                        priority: resolveEffectiveTaskPriority(entry.parentTask),
                      };
                      const subPrio = resolveSubtaskPriority(entry.subtask, effParent);
                      const subCat = resolveSubtaskCategory(entry.subtask, effParent);
                      return (
                        <li
                          key={entry.key}
                          className="px-3.5 py-2.5 bg-[#F8F9FC] dark:bg-[#181B22] flex items-start justify-between gap-3"
                        >
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="mt-0.5 w-4 h-4 rounded bg-[#64748B] dark:bg-[#94A3B8] text-white dark:text-[#0F172A] flex items-center justify-center shrink-0">
                              <CheckSquare className="w-3 h-3" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                                {entry.subtask.title}
                              </p>
                              <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5E6678] dark:text-[#9CA5B4]">
                                <span className={`font-medium ${PRIORITY_TEXT_CLASS[subPrio]}`}>
                                  {subPrio}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{subCat}</span>
                                <span aria-hidden="true">·</span>
                                <span className="truncate text-[#4772FA] dark:text-[#6C92FF]">
                                  from {entry.parentTask.title}
                                </span>
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {onOpenTaskJournal && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenTaskJournal(entry.parentTask, entry.subtask);
                                }}
                                title="Open Subtask Progress Journal"
                                aria-label={`Open journal for "${entry.subtask.title}"`}
                                className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#4772FA] dark:hover:text-[#6C92FF] hover:bg-white dark:hover:bg-[#232732] transition-colors cursor-pointer"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {onOpenSubtaskEditor && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenSubtaskEditor(entry.parentTask, entry.subtask);
                                }}
                                title="Edit subtask"
                                aria-label={`Edit "${entry.subtask.title}"`}
                                className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#4772FA] dark:hover:text-[#6C92FF] hover:bg-white dark:hover:bg-[#232732] transition-colors cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
