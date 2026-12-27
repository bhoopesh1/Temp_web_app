import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  FileText,
  GripVertical,
  Pencil,
  Repeat,
  Shuffle,
  X,
} from 'lucide-react';
import {
  CADENCE_LIMITS,
  type AimItem,
  type DailyTaskLogEntry,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TaskType,
} from '../types/cadence';
import type { TaskPayloadInput } from '../lib/cadenceFirestore';
import {
  capitalizeLeadingLetter,
  combineDateTimeDefaultEndOfDay,
  computeDailyRandomReminderSlots,
  countTaskSubtaskSteps,
  derivePriorityFromSubtaskCount,
  formatAimHorizonShort,
  formatDueAtMillis,
  formatMinuteOfDay,
  getDailyLogForDay,
  getSubtaskChildProgress,
  getTodayDayKey,
  reorderListItems,
  upsertDailyLogEntry,
} from '../lib/cadenceLogic';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';
import { SubtaskEditorModal } from './SubtaskEditorModal';

const SUBTASK_PRIORITY_TEXT: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

interface TaskEditorModalProps {
  mode: 'create' | 'edit';
  editingTask?: TaskItem | null;
  parentTaskTitle?: string | null;
  initialDueDate?: string;
  initialAimId?: string | null;
  initialTaskType?: TaskType;
  aims?: AimItem[];
  categories: string[];
  onClose: () => void;
  onCreateTask: (
    input: TaskPayloadInput,
    options?: { alsoCreateTimeBlock?: boolean },
  ) => Promise<void>;
  onUpdateTask: (
    taskId: string,
    input: TaskPayloadInput & { completed: boolean; completedAtMillis?: number | null },
  ) => Promise<void>;
  onScheduleSubtaskAsBlock?: (parentTask: TaskItem, subtask: SubtaskItem) => void;
}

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
  return combineDateTimeDefaultEndOfDay(dateStr, timeStr);
}

function formatHourChoice(hour: number): string {
  return formatMinuteOfDay(hour * 60);
}

export function TaskEditorModal({
  mode,
  editingTask = null,
  parentTaskTitle = null,
  initialDueDate = '',
  initialAimId = null,
  initialTaskType = 'STANDARD',
  aims = [],
  categories,
  onClose,
  onCreateTask,
  onUpdateTask,
  onScheduleSubtaskAsBlock,
}: TaskEditorModalProps) {
  const todayKey = getTodayDayKey();
  const initialMatchedAim =
    mode === 'create' && initialAimId ? aims.find((a) => a.id === initialAimId) : undefined;

  const [formTaskType, setFormTaskType] = useState<TaskType>(
    mode === 'edit' && editingTask ? (editingTask.taskType ?? 'STANDARD') : initialTaskType,
  );
  const [formPriorityBySubtasks, setFormPriorityBySubtasks] = useState<boolean>(
    mode === 'edit' && editingTask
      ? Boolean(editingTask.priorityBySubtasks)
      : initialTaskType === 'GENERAL',
  );
  const [formDailyLogs] = useState<DailyTaskLogEntry[]>(
    mode === 'edit' && editingTask ? [...(editingTask.dailyLogs ?? [])] : [],
  );
  const [formDailyNote, setFormDailyNote] = useState<string>(
    mode === 'edit' && editingTask ? (getDailyLogForDay(editingTask, todayKey)?.note ?? '') : '',
  );
  const [formTitle, setFormTitle] = useState(
    mode === 'edit' && editingTask ? editingTask.title : '',
  );
  const [formNotes, setFormNotes] = useState(
    mode === 'edit' && editingTask ? editingTask.notes : '',
  );
  const [formPriority, setFormPriority] = useState<TaskPriority>(
    mode === 'edit' && editingTask ? editingTask.priority : 'MEDIUM',
  );
  const [formCategory, setFormCategory] = useState(
    mode === 'edit' && editingTask
      ? editingTask.taskType === 'GENERAL' &&
        editingTask.category.trim().toLowerCase() === 'general'
        ? 'Daily'
        : editingTask.category
      : initialTaskType === 'GENERAL'
        ? 'Daily'
        : initialMatchedAim?.category || 'Work',
  );
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [formAimId, setFormAimId] = useState<string>(
    mode === 'edit' && editingTask ? (editingTask.aimId ?? '') : (initialAimId ?? ''),
  );
  const [formMilestoneId, setFormMilestoneId] = useState<string>(
    mode === 'edit' && editingTask ? (editingTask.milestoneId ?? '') : '',
  );
  const selectedAimMilestones = useMemo(() => {
    if (!formAimId) return [];
    return aims.find((a) => a.id === formAimId)?.milestones ?? [];
  }, [aims, formAimId]);
  const [formDueDate, setFormDueDate] = useState(
    mode === 'edit' && editingTask ? toDateInput(editingTask.dueAtMillis) : initialDueDate,
  );
  const [formDueTime, setFormDueTime] = useState(
    mode === 'edit' && editingTask ? toTimeInput(editingTask.dueAtMillis) : '',
  );
  const [formManualActive, setFormManualActive] = useState(
    mode === 'edit' && editingTask ? Boolean(editingTask.manualActive) : false,
  );
  const [formReminder, setFormReminder] = useState(
    mode === 'edit' && editingTask ? editingTask.reminderEnabled : false,
  );
  const [formDailyReminder, setFormDailyReminder] = useState(
    mode === 'edit' && editingTask ? Boolean(editingTask.dailyReminderEnabled) : false,
  );
  const [formDailyTime, setFormDailyTime] = useState(() => {
    if (mode === 'edit' && editingTask) {
      const hh = String(editingTask.dailyReminderHour ?? 9).padStart(2, '0');
      const mm = String(editingTask.dailyReminderMinute ?? 0).padStart(2, '0');
      return `${hh}:${mm}`;
    }
    return '09:00';
  });
  const [formDailyRandomReminder, setFormDailyRandomReminder] = useState(
    mode === 'edit' && editingTask ? Boolean(editingTask.dailyReminderRandomEnabled) : false,
  );
  const [formDailyRandomCount, setFormDailyRandomCount] = useState(
    mode === 'edit' && editingTask ? (editingTask.dailyReminderRandomCount ?? 2) : 2,
  );
  const [formDailyRandomStartHour, setFormDailyRandomStartHour] = useState(
    mode === 'edit' && editingTask ? (editingTask.dailyReminderRandomStartHour ?? 9) : 9,
  );
  const [formDailyRandomEndHour, setFormDailyRandomEndHour] = useState(
    mode === 'edit' && editingTask ? (editingTask.dailyReminderRandomEndHour ?? 21) : 21,
  );
  const [formSubtasks, setFormSubtasks] = useState<SubtaskItem[]>(
    mode === 'edit' && editingTask ? [...(editingTask.subtasks ?? [])] : [],
  );
  const [newSubtaskInput, setNewSubtaskInput] = useState('');
  const [draggedSubIdx, setDraggedSubIdx] = useState<number | null>(null);
  const [dragOverSubIdx, setDragOverSubIdx] = useState<number | null>(null);
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [createSeparateBlock, setCreateSeparateBlock] = useState(false);
  const [isModalSaving, setIsModalSaving] = useState(false);

  const stepCounts = useMemo(() => countTaskSubtaskSteps(formSubtasks), [formSubtasks]);
  const effectivePriority: TaskPriority = formPriorityBySubtasks
    ? derivePriorityFromSubtaskCount(stepCounts.total)
    : formPriority;
  const previousDailyLogs = useMemo(
    () => formDailyLogs.filter((lg) => lg.dayKey !== todayKey && (lg.note.trim() || lg.completed)),
    [formDailyLogs, todayKey],
  );

  const previewRandomSlots = useMemo(() => {
    if (!formDailyRandomReminder) return [];
    return computeDailyRandomReminderSlots(
      editingTask?.id ?? 'new-task-preview',
      getTodayDayKey(),
      formDailyRandomCount,
      formDailyRandomStartHour,
      formDailyRandomEndHour,
    );
  }, [
    editingTask?.id,
    formDailyRandomReminder,
    formDailyRandomCount,
    formDailyRandomStartHour,
    formDailyRandomEndHour,
  ]);

  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        formTaskType,
        formPriorityBySubtasks,
        formDailyNote,
        formTitle,
        formNotes,
        formPriority,
        formCategory,
        formAimId,
        formMilestoneId,
        formDueDate,
        formDueTime,
        formManualActive,
        formReminder,
        formDailyReminder,
        formDailyTime,
        formDailyRandomReminder,
        formDailyRandomCount,
        formDailyRandomStartHour,
        formDailyRandomEndHour,
        formSubtasks,
        newSubtaskInput,
        createSeparateBlock,
      }),
    [
      formTaskType,
      formPriorityBySubtasks,
      formDailyNote,
      formTitle,
      formNotes,
      formPriority,
      formCategory,
      formAimId,
      formMilestoneId,
      formDueDate,
      formDueTime,
      formManualActive,
      formReminder,
      formDailyReminder,
      formDailyTime,
      formDailyRandomReminder,
      formDailyRandomCount,
      formDailyRandomStartHour,
      formDailyRandomEndHour,
      formSubtasks,
      newSubtaskInput,
      createSeparateBlock,
    ],
  );
  const [initialSnapshot] = useState(currentSnapshot);
  const isDirty = currentSnapshot !== initialSnapshot;

  const dismissGuard = useModalDismissGuard({
    isDirty,
    onClose,
    busy: isModalSaving,
  });

  function handleAddModalSubtask() {
    const clean = capitalizeLeadingLetter(newSubtaskInput.trim()).slice(
      0,
      CADENCE_LIMITS.SUBTASK_TITLE_MAX,
    );
    if (!clean || formSubtasks.length >= CADENCE_LIMITS.SUBTASKS_MAX) return;
    setFormSubtasks((prev) => [
      ...prev,
      {
        id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: clean,
        completed: false,
        priority: effectivePriority,
        category: (formCategory || 'Personal').trim().slice(0, CADENCE_LIMITS.CATEGORY_MAX),
      },
    ]);
    setNewSubtaskInput('');
  }

  async function handleSaveModal(e: FormEvent) {
    e.preventDefault();
    const trimmed = capitalizeLeadingLetter(formTitle.trim());
    if (!trimmed || isModalSaving) return;
    setIsModalSaving(true);

    const dueAtMillis = combineDateTimeMillis(formDueDate, formDueTime);
    const [dailyH, dailyM] = formDailyTime.split(':').map(Number);
    const parsedDailyH = Number.isFinite(dailyH) ? dailyH : 9;
    const parsedDailyM = Number.isFinite(dailyM) ? dailyM : 0;
    const normalizedRandomStart = Math.max(0, Math.min(23, formDailyRandomStartHour));
    const normalizedRandomEnd = Math.max(
      normalizedRandomStart,
      Math.min(23, formDailyRandomEndHour),
    );
    const normalizedRandomCount = Math.max(1, Math.min(6, formDailyRandomCount));

    const trimmedDailyNote = capitalizeLeadingLetter(formDailyNote.trim()).slice(
      0,
      CADENCE_LIMITS.DAILY_LOG_NOTE_MAX,
    );
    const existingTodayLog = formDailyLogs.find((lg) => lg.dayKey === todayKey);
    const nextDailyLogs =
      formTaskType === 'GENERAL' && (trimmedDailyNote || existingTodayLog)
        ? upsertDailyLogEntry(formDailyLogs, {
            dayKey: todayKey,
            note: trimmedDailyNote,
            completed: existingTodayLog?.completed ?? false,
            completedSubtaskIds: existingTodayLog?.completedSubtaskIds,
            completedChildKeys: existingTodayLog?.completedChildKeys,
            updatedAtMillis: Date.now(),
          })
        : formDailyLogs;

    try {
      if (mode === 'edit' && editingTask) {
        const hasPendingSubs = formSubtasks.some((s) => !s.completed);
        const nextCompleted =
          formTaskType === 'GENERAL' ? false : hasPendingSubs ? false : editingTask.completed;
        await onUpdateTask(editingTask.id, {
          title: trimmed,
          notes: formNotes,
          priority: effectivePriority,
          category: formCategory,
          dueAtMillis: formTaskType === 'GENERAL' ? null : dueAtMillis,
          reminderEnabled: formTaskType === 'GENERAL' ? false : formReminder,
          dailyReminderEnabled: formDailyReminder,
          dailyReminderHour: parsedDailyH,
          dailyReminderMinute: parsedDailyM,
          dailyReminderRandomEnabled: formDailyRandomReminder,
          dailyReminderRandomCount: normalizedRandomCount,
          dailyReminderRandomStartHour: normalizedRandomStart,
          dailyReminderRandomEndHour: normalizedRandomEnd,
          taskType: formTaskType,
          priorityBySubtasks: formPriorityBySubtasks,
          dailyLogs: nextDailyLogs,
          subtasks: formSubtasks,
          aimId: formAimId || null,
          milestoneId: formAimId ? (formMilestoneId || null) : null,
          aimOnly: formAimId ? Boolean(editingTask.aimOnly) : false,
          manualActive: formTaskType === 'STANDARD' && !dueAtMillis ? formManualActive : false,
          parentTaskId: editingTask.parentTaskId ?? null,
          completed: nextCompleted,
          completedAtMillis: nextCompleted ? (editingTask.completedAtMillis ?? Date.now()) : null,
        });
      } else {
        await onCreateTask(
          {
            title: trimmed,
            notes: formNotes,
            priority: effectivePriority,
            category: formCategory,
            dueAtMillis: formTaskType === 'GENERAL' ? null : dueAtMillis,
            reminderEnabled: formTaskType === 'GENERAL' ? false : formReminder,
            dailyReminderEnabled: formDailyReminder,
            dailyReminderHour: parsedDailyH,
            dailyReminderMinute: parsedDailyM,
            dailyReminderRandomEnabled: formDailyRandomReminder,
            dailyReminderRandomCount: normalizedRandomCount,
            dailyReminderRandomStartHour: normalizedRandomStart,
            dailyReminderRandomEndHour: normalizedRandomEnd,
            taskType: formTaskType,
            priorityBySubtasks: formPriorityBySubtasks,
            dailyLogs: nextDailyLogs,
            subtasks: formSubtasks,
            aimId: formAimId || null,
            milestoneId: formAimId ? (formMilestoneId || null) : null,
            manualActive: formTaskType === 'STANDARD' && !dueAtMillis ? formManualActive : false,
          },
          { alsoCreateTimeBlock: createSeparateBlock },
        );
      }
      onClose();
    } finally {
      setIsModalSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'edit' ? 'Edit Task' : 'New Task'}
      onMouseDown={dismissGuard.handleBackdropMouseDown}
      onClick={dismissGuard.handleBackdropClick}
      className="cadence-backdrop fixed inset-0 z-50 bg-[#111318]/45 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
    >
      <div className="cadence-modal w-full max-w-lg bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2E3442] rounded-2xl shadow-xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 flex items-center justify-between border-b border-[#E3E8F0] dark:border-[#272D3B] shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              {mode === 'edit' ? 'Edit Task' : 'Create Task'}
            </h2>
            {mode === 'edit' && parentTaskTitle && (
              <p className="text-[11px] text-[#5E6678] dark:text-[#9CA5B4] truncate mt-0.5">
                Nested subtask of <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">{parentTaskTitle}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={dismissGuard.handleRequestClose}
            aria-label="Close task editor"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#9CA5B4] hover:bg-[#EDF0F7] dark:hover:bg-[#232834] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSaveModal} className="flex flex-col flex-1 min-h-0">
          <div className="px-6 py-4 space-y-4 overflow-y-auto flex-1">
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
              Task Type
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFormTaskType('STANDARD')}
                className={`px-3 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                  formTaskType === 'STANDARD'
                    ? 'border-[#4772FA] dark:border-[#6C92FF] bg-[#EDF2FF] dark:bg-[#1E2A4A] text-[#2F55D4] dark:text-[#9CB6FF]'
                    : 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#232732] text-[#5E6678] dark:text-[#A2ABB9]'
                }`}
              >
                Standard Task
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormTaskType('GENERAL');
                  setFormPriorityBySubtasks(true);
                  if (!categoryTouched) {
                    setFormCategory('Daily');
                  }
                }}
                className={`px-3 py-2 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  formTaskType === 'GENERAL'
                    ? 'border-[#149E73] dark:border-[#34D399] bg-[#E8F7F2] dark:bg-[#123328] text-[#0E7A58] dark:text-[#5EEAD4]'
                    : 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#232732] text-[#5E6678] dark:text-[#A2ABB9]'
                }`}
              >
                <Repeat className="w-3.5 h-3.5" />
                <span>Daily Task</span>
              </button>
            </div>
            {formTaskType === 'GENERAL' && (
              <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                Repeats automatically every day in your Journal page with a fresh check-off and daily work progress log.
              </p>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Title</span>
            <input
              type="text"
              autoFocus
              required
              autoCapitalize="sentences"
              value={formTitle}
              maxLength={CADENCE_LIMITS.TITLE_MAX}
              onChange={(e) => setFormTitle(capitalizeLeadingLetter(e.target.value))}
              placeholder={
                formTaskType === 'GENERAL'
                  ? 'Daily workout'
                  : 'Draft quarterly editorial calendar'
              }
              className="w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Description
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                {formNotes.length}/{CADENCE_LIMITS.NOTES_MAX}
              </span>
            </div>
            <textarea
              rows={2}
              autoCapitalize="sentences"
              value={formNotes}
              maxLength={CADENCE_LIMITS.NOTES_MAX}
              onChange={(e) => setFormNotes(capitalizeLeadingLetter(e.target.value))}
              placeholder={
                formTaskType === 'GENERAL'
                  ? 'Routine overview, exercises, targets, or details...'
                  : 'Optional description, milestones, or context...'
              }
              className="w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />
          </label>

          {formTaskType === 'GENERAL' && (
            <div className="bg-[#E8F7F2]/50 dark:bg-[#123328]/40 border border-[#C6EAE0] dark:border-[#245947] rounded-xl p-3.5 space-y-2.5">
              <label className="block space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#0E7A58] dark:text-[#5EEAD4]">
                    Today&apos;s Work &amp; Progress ({todayKey})
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                    {formDailyNote.length}/{CADENCE_LIMITS.DAILY_LOG_NOTE_MAX}
                  </span>
                </div>
                <textarea
                  rows={2}
                  autoCapitalize="sentences"
                  value={formDailyNote}
                  maxLength={CADENCE_LIMITS.DAILY_LOG_NOTE_MAX}
                  onChange={(e) => setFormDailyNote(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Log today's progress, reps/weights, notes, or what you completed..."
                  className="w-full text-xs bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg p-2.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#149E73] focus:outline-none"
                />
              </label>

              {previousDailyLogs.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-[#C6EAE0]/70 dark:border-[#245947]/70">
                  <p className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Previous days ({previousDailyLogs.length})
                  </p>
                  <ul className="space-y-1 max-h-24 overflow-y-auto text-[11px]">
                    {previousDailyLogs.slice(0, 7).map((lg) => (
                      <li
                        key={lg.dayKey}
                        className="flex items-start gap-2 text-[#1A1D24] dark:text-[#E5E9F0]"
                      >
                        <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] shrink-0">
                          {lg.dayKey}
                        </span>
                        <span className="truncate">
                          {lg.completed ? 'Done' : 'Partial'}
                          {lg.note.trim() ? ` · ${lg.note.trim()}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                Subtasks ({formSubtasks.length}/{CADENCE_LIMITS.SUBTASKS_MAX})
              </span>
              {formSubtasks.length > 1 && (
                <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                  Drag or use arrows to rearrange
                </span>
              )}
            </div>

            {formSubtasks.length > 0 && (
              <ul className="space-y-1.5 max-h-56 overflow-y-auto">
                {formSubtasks.map((sub, idx) => {
                  const subPriority: TaskPriority = sub.priority ?? effectivePriority;
                  const subCategory = (sub.category ?? '').trim() || formCategory || 'Personal';
                  const subDueText = formatDueAtMillis(sub.dueAtMillis);
                  const subOverdue =
                    !sub.completed && sub.dueAtMillis != null && sub.dueAtMillis < Date.now();
                  const hasNotes = Boolean((sub.notes ?? '').trim());
                  const childProg = getSubtaskChildProgress(sub);

                  return (
                    <li
                      key={sub.id}
                      draggable={formSubtasks.length > 1}
                      onDragStart={() => setDraggedSubIdx(idx)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverSubIdx !== idx) setDragOverSubIdx(idx);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (draggedSubIdx !== null && draggedSubIdx !== idx) {
                          setFormSubtasks((prev) => reorderListItems(prev, draggedSubIdx, idx));
                        }
                        setDraggedSubIdx(null);
                        setDragOverSubIdx(null);
                      }}
                      onDragEnd={() => {
                        setDraggedSubIdx(null);
                        setDragOverSubIdx(null);
                      }}
                      onDoubleClick={() => setEditingSubtaskId(sub.id)}
                      title="Double-tap or click edit to configure full details"
                      className={`flex items-start justify-between gap-2 text-xs px-2 py-2 rounded-lg bg-white dark:bg-[#1C2029] border transition-colors cursor-pointer select-none ${
                        dragOverSubIdx === idx && draggedSubIdx !== idx
                          ? 'border-[#4772FA] dark:border-[#6C92FF]'
                          : 'border-[#E7ECF3] dark:border-[#343A48]'
                      }`}
                    >
                      <div className="flex items-start gap-1.5 min-w-0 flex-1">
                        {formSubtasks.length > 1 && (
                          <span
                            title="Drag to reorder"
                            className="mt-0.5 text-[#94A3B8] dark:text-[#64748B] cursor-grab active:cursor-grabbing shrink-0"
                          >
                            <GripVertical className="w-3.5 h-3.5" />
                          </span>
                        )}
                        <span className="mt-0.5 text-[10px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] shrink-0 w-4">
                          #{idx + 1}
                        </span>
                        <input
                          type="checkbox"
                          checked={sub.completed}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onChange={() =>
                            setFormSubtasks((prev) =>
                              prev.map((s) =>
                                s.id === sub.id
                                  ? {
                                      ...s,
                                      completed: !s.completed,
                                      completedAtMillis: !s.completed ? Date.now() : null,
                                    }
                                  : s,
                              ),
                            )
                          }
                          aria-label={`Toggle subtask "${sub.title}"`}
                          className="mt-0.5 w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                        />
                        <div className="min-w-0 flex-1">
                          <p
                            className={`truncate font-medium ${
                              sub.completed
                                ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                            }`}
                          >
                            {sub.title}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                            <span className={`font-medium ${SUBTASK_PRIORITY_TEXT[subPriority]}`}>
                              {subPriority}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[110px]">{subCategory}</span>
                            {childProg.total > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                  {childProg.done}/{childProg.total} subtasks
                                </span>
                              </>
                            )}
                            {subDueText && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    subOverdue ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium' : ''
                                  }`}
                                >
                                  {subOverdue ? 'Overdue · ' : ''}
                                  {subDueText}
                                </span>
                              </>
                            )}
                            {hasNotes && (
                              <FileText className="w-3 h-3 shrink-0 opacity-75" aria-label="Has notes" />
                            )}
                            {sub.reminderEnabled && (
                              <Bell className="w-3 h-3 shrink-0 opacity-75" aria-label="Deadline alert on" />
                            )}
                            {sub.dailyReminderEnabled && (
                              <Repeat className="w-3 h-3 shrink-0 text-[#4772FA] dark:text-[#6C92FF]" aria-label="Daily reminder on" />
                            )}
                            {sub.dailyReminderRandomEnabled && (
                              <Shuffle className="w-3 h-3 shrink-0 text-[#149E73] dark:text-[#34D399]" aria-label="Random reminders on" />
                            )}
                          </div>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        {formSubtasks.length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() =>
                                setFormSubtasks((prev) => reorderListItems(prev, idx, idx - 1))
                              }
                              aria-label={`Move "${sub.title}" up`}
                              className="p-1 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === formSubtasks.length - 1}
                              onClick={() =>
                                setFormSubtasks((prev) => reorderListItems(prev, idx, idx + 1))
                              }
                              aria-label={`Move "${sub.title}" down`}
                              className="p-1 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setEditingSubtaskId(sub.id)}
                          aria-label={`Edit details for "${sub.title}"`}
                          title="Edit subtask details"
                          className="p-1 rounded text-[#5E6678] hover:text-[#4772FA] dark:text-[#A2ABB9] dark:hover:text-[#6C92FF] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setFormSubtasks((prev) => prev.filter((s) => s.id !== sub.id))
                          }
                          aria-label={`Remove "${sub.title}"`}
                          className="p-1 rounded text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {editingTask ? (
              <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                Add unlimited nested subtasks inside this task&apos;s full window (double-tap the task row).
              </p>
            ) : formSubtasks.length < CADENCE_LIMITS.SUBTASKS_MAX ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  autoCapitalize="sentences"
                  value={newSubtaskInput}
                  maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                  onChange={(e) => setNewSubtaskInput(capitalizeLeadingLetter(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddModalSubtask();
                    }
                  }}
                  placeholder="Add subtask (auto-upgrades on save)..."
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
            ) : null}
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Priority
                  {formPriorityBySubtasks ? ' (Auto)' : ''}
                </span>
                {formPriorityBySubtasks ? (
                  <div className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 flex items-center justify-between">
                    <span className={`font-semibold ${SUBTASK_PRIORITY_TEXT[effectivePriority]}`}>
                      {effectivePriority}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                      {stepCounts.total} {stepCounts.total === 1 ? 'step' : 'steps'}
                    </span>
                  </div>
                ) : (
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="LOW">LOW</option>
                  </select>
                )}
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Category
                </span>
                <input
                  type="text"
                  autoCapitalize="sentences"
                  list="cadence-modal-categories"
                  value={formCategory}
                  maxLength={CADENCE_LIMITS.CATEGORY_MAX}
                  onChange={(e) => {
                    setCategoryTouched(true);
                    setFormCategory(capitalizeLeadingLetter(e.target.value));
                  }}
                  className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
                <datalist id="cadence-modal-categories">
                  {categories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>
            </div>

            <label className="flex items-center gap-2 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] cursor-pointer">
              <input
                type="checkbox"
                checked={formPriorityBySubtasks}
                onChange={(e) => setFormPriorityBySubtasks(e.target.checked)}
                className="accent-[#4772FA] w-3.5 h-3.5"
              />
              <span>
                Set priority by order &amp; count of subtasks (0–1 Low · 2–4 Medium · 5+ High)
              </span>
            </label>
          </div>

          {aims.length > 0 && (
            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Aim (Long-Term Goal)
                </span>
                <select
                  value={formAimId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    if (nextId !== formAimId) {
                      setFormMilestoneId('');
                    }
                    setFormAimId(nextId);
                    if (mode === 'create' && !categoryTouched && nextId) {
                      const matched = aims.find((a) => a.id === nextId);
                      if (matched?.category) setFormCategory(matched.category);
                    }
                  }}
                  className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                >
                  <option value="">No linked aim</option>
                  {aims
                    .filter((a) => a.status !== 'ACHIEVED' || a.id === formAimId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.title} ({a.category} · {formatAimHorizonShort(a.horizon, a.horizonYears)})
                      </option>
                    ))}
                </select>
              </label>

              {formAimId && selectedAimMilestones.length > 0 && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Milestone
                  </span>
                  <select
                    value={formMilestoneId}
                    onChange={(e) => setFormMilestoneId(e.target.value)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    <option value="">No milestone (Aim-level linked task)</option>
                    {selectedAimMilestones.map((ms) => (
                      <option key={ms.id} value={ms.id}>
                        {ms.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          )}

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
              <span className="block text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                Defaults to 11:59 PM if blank
              </span>
            </label>
          </div>

          {formTaskType === 'STANDARD' && !formDueDate && (
            <div className="flex items-center justify-between gap-3 bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                  Mark as Active (no due date)
                </p>
                <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                  Adds this task to your Active list until completed or given a due date.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={formManualActive}
                aria-label="Mark as Active without due date"
                onClick={() => setFormManualActive((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4772FA] ${
                  formManualActive
                    ? 'bg-[#149E73] dark:bg-[#34D399]'
                    : 'bg-[#CBD2DF] dark:bg-[#3A4150]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-150 ${
                    formManualActive ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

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

            <div className="pt-2 border-t border-[#E7ECF3] dark:border-[#343A48] space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formDailyRandomReminder}
                    onChange={(e) => setFormDailyRandomReminder(e.target.checked)}
                    className="accent-[#149E73] w-4 h-4"
                  />
                  <span className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] inline-flex items-center gap-1.5">
                    <Shuffle className="w-3.5 h-3.5 text-[#149E73]" />
                    <span>Random reminders at random times</span>
                  </span>
                </label>
                {formDailyRandomReminder && (
                  <span className="text-[11px] font-mono tabular-nums text-[#149E73] dark:text-[#34D399]">
                    {formDailyRandomCount}×/day
                  </span>
                )}
              </div>

              {formDailyRandomReminder && (
                <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 space-y-2.5">
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Count</span>
                      <select
                        value={formDailyRandomCount}
                        onChange={(e) => setFormDailyRandomCount(Number(e.target.value) || 2)}
                        className="w-full text-xs font-mono bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                      >
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <option key={n} value={n}>
                            {n} per day
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">From</span>
                      <select
                        value={formDailyRandomStartHour}
                        onChange={(e) => {
                          const nextStart = Number(e.target.value);
                          setFormDailyRandomStartHour(nextStart);
                          if (formDailyRandomEndHour < nextStart) {
                            setFormDailyRandomEndHour(nextStart);
                          }
                        }}
                        className="w-full text-xs font-mono bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                      >
                        {Array.from({ length: 24 }, (_, hr) => (
                          <option key={hr} value={hr}>
                            {formatHourChoice(hr)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Until</span>
                      <select
                        value={formDailyRandomEndHour}
                        onChange={(e) => setFormDailyRandomEndHour(Number(e.target.value))}
                        className="w-full text-xs font-mono bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                      >
                        {Array.from({ length: 24 }, (_, hr) => hr)
                          .filter((hr) => hr >= formDailyRandomStartHour)
                          .map((hr) => (
                            <option key={hr} value={hr}>
                              {formatHourChoice(hr)}
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>

                  {previewRandomSlots.length > 0 && (
                    <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                      Today&apos;s random times:{' '}
                      <span className="text-[#1A1D24] dark:text-[#F2F4F8] font-medium">
                        {previewRandomSlots.map((m) => formatMinuteOfDay(m)).join(' · ')}
                      </span>
                    </p>
                  )}
                </div>
              )}
            </div>

            {mode === 'create' && (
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

          </div>

          <div className="px-6 py-3.5 border-t border-[#E3E8F0] dark:border-[#272D3B] bg-[#F8F9FC] dark:bg-[#181B22] flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={dismissGuard.handleRequestClose}
              className="px-4 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!formTitle.trim() || isModalSaving}
              className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:hover:bg-[#80A2FF] dark:text-[#0B2066] disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              {isModalSaving ? 'Saving...' : mode === 'edit' ? 'Save Changes' : 'Create Task'}
            </button>
          </div>
        </form>
      </div>

      <DiscardConfirmDialog
        open={dismissGuard.isConfirmOpen}
        onCancel={dismissGuard.cancelClose}
        onConfirm={dismissGuard.confirmDiscard}
      />

      {editingSubtaskId && (() => {
        const targetSub = formSubtasks.find((s) => s.id === editingSubtaskId);
        if (!targetSub) return null;
        return (
          <SubtaskEditorModal
            key={targetSub.id}
            parentTaskTitle={formTitle.trim() || editingTask?.title || 'Task'}
            parentTaskPriority={effectivePriority}
            parentTaskCategory={formCategory || 'Personal'}
            subtask={targetSub}
            categories={categories}
            onClose={() => setEditingSubtaskId(null)}
            onSave={(updated) => {
              setFormSubtasks((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
            }}
            onDelete={(subId) => {
              setFormSubtasks((prev) => prev.filter((s) => s.id !== subId));
            }}
            onScheduleBlock={
              mode === 'edit' && editingTask && onScheduleSubtaskAsBlock
                ? (sub) => {
                    onScheduleSubtaskAsBlock(editingTask, sub);
                  }
                : undefined
            }
          />
        );
      })()}
    </div>
  );
}
