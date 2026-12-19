import { useMemo, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, GripVertical, Shuffle, X } from 'lucide-react';
import {
  CADENCE_LIMITS,
  type AimItem,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
} from '../types/cadence';
import type { TaskPayloadInput } from '../lib/cadenceFirestore';
import {
  capitalizeLeadingLetter,
  combineDateTimeDefaultEndOfDay,
  computeDailyRandomReminderSlots,
  formatAimHorizonShort,
  formatMinuteOfDay,
  getTodayDayKey,
  reorderListItems,
} from '../lib/cadenceLogic';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

interface TaskEditorModalProps {
  mode: 'create' | 'edit';
  editingTask?: TaskItem | null;
  initialDueDate?: string;
  initialAimId?: string | null;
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
  initialDueDate = '',
  initialAimId = null,
  aims = [],
  categories,
  onClose,
  onCreateTask,
  onUpdateTask,
}: TaskEditorModalProps) {
  const initialMatchedAim =
    mode === 'create' && initialAimId ? aims.find((a) => a.id === initialAimId) : undefined;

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
      ? editingTask.category
      : initialMatchedAim?.category || 'Work',
  );
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [formAimId, setFormAimId] = useState<string>(
    mode === 'edit' && editingTask ? (editingTask.aimId ?? '') : (initialAimId ?? ''),
  );
  const [formDueDate, setFormDueDate] = useState(
    mode === 'edit' && editingTask ? toDateInput(editingTask.dueAtMillis) : initialDueDate,
  );
  const [formDueTime, setFormDueTime] = useState(
    mode === 'edit' && editingTask ? toTimeInput(editingTask.dueAtMillis) : '',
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
  const [createSeparateBlock, setCreateSeparateBlock] = useState(false);
  const [isModalSaving, setIsModalSaving] = useState(false);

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
        formTitle,
        formNotes,
        formPriority,
        formCategory,
        formAimId,
        formDueDate,
        formDueTime,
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
      formTitle,
      formNotes,
      formPriority,
      formCategory,
      formAimId,
      formDueDate,
      formDueTime,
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

    try {
      if (mode === 'edit' && editingTask) {
        const hasPendingSubs = formSubtasks.some((s) => !s.completed);
        const nextCompleted = hasPendingSubs ? false : editingTask.completed;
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
          dailyReminderRandomEnabled: formDailyRandomReminder,
          dailyReminderRandomCount: normalizedRandomCount,
          dailyReminderRandomStartHour: normalizedRandomStart,
          dailyReminderRandomEndHour: normalizedRandomEnd,
          subtasks: formSubtasks,
          aimId: formAimId || null,
          completed: nextCompleted,
          completedAtMillis: nextCompleted ? (editingTask.completedAtMillis ?? Date.now()) : null,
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
            dailyReminderRandomEnabled: formDailyRandomReminder,
            dailyReminderRandomCount: normalizedRandomCount,
            dailyReminderRandomStartHour: normalizedRandomStart,
            dailyReminderRandomEndHour: normalizedRandomEnd,
            subtasks: formSubtasks,
            aimId: formAimId || null,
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
      className="fixed inset-0 z-50 bg-[#1A1D24]/40 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
          <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
            {mode === 'edit' ? 'Edit Task' : 'Create Task'}
          </h2>
          <button
            type="button"
            onClick={dismissGuard.handleRequestClose}
            aria-label="Close task editor"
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
              autoCapitalize="sentences"
              value={formTitle}
              maxLength={CADENCE_LIMITS.TITLE_MAX}
              onChange={(e) => setFormTitle(capitalizeLeadingLetter(e.target.value))}
              placeholder="Draft quarterly editorial calendar"
              className="w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Notes</span>
            <textarea
              rows={2}
              autoCapitalize="sentences"
              value={formNotes}
              maxLength={CADENCE_LIMITS.NOTES_MAX}
              onChange={(e) => setFormNotes(capitalizeLeadingLetter(e.target.value))}
              placeholder="Optional details or milestones..."
              className="w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />
          </label>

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
              <ul className="space-y-1.5 max-h-44 overflow-y-auto">
                {formSubtasks.map((sub, idx) => (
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
                    className={`flex items-center justify-between gap-2 text-xs px-2 py-1.5 rounded-lg bg-white dark:bg-[#1C2029] border transition-colors ${
                      dragOverSubIdx === idx && draggedSubIdx !== idx
                        ? 'border-[#4772FA] dark:border-[#6C92FF]'
                        : 'border-[#E7ECF3] dark:border-[#343A48]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      {formSubtasks.length > 1 && (
                        <span
                          title="Drag to reorder"
                          className="text-[#94A3B8] dark:text-[#64748B] cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <GripVertical className="w-3.5 h-3.5" />
                        </span>
                      )}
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
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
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
                ))}
              </ul>
            )}

            {formSubtasks.length < CADENCE_LIMITS.SUBTASKS_MAX && (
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

          {aims.length > 0 && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Aim (Long-Term Goal)
              </span>
              <select
                value={formAimId}
                onChange={(e) => {
                  const nextId = e.target.value;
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

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={dismissGuard.handleRequestClose}
              className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!formTitle.trim() || isModalSaving}
              className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:text-[#0B2066] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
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
    </div>
  );
}
