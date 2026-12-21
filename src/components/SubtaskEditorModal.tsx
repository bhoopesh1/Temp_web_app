import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  FileText,
  GripVertical,
  Pencil,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import {
  CADENCE_LIMITS,
  type SubtaskChildItem,
  type SubtaskItem,
  type TaskPriority,
} from '../types/cadence';
import {
  capitalizeLeadingLetter,
  combineDateTimeDefaultEndOfDay,
  computeDailyRandomReminderSlots,
  formatDueAtMillis,
  formatMinuteOfDay,
  getTodayDayKey,
  reorderListItems,
} from '../lib/cadenceLogic';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

const CHILD_PRIORITY_TEXT: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

interface SubtaskEditorModalProps {
  parentTaskTitle: string;
  parentTaskPriority: TaskPriority;
  parentTaskCategory: string;
  subtask: SubtaskItem;
  categories: string[];
  onClose: () => void;
  onSave: (updated: SubtaskItem) => Promise<void> | void;
  onDelete?: (subtaskId: string) => Promise<void> | void;
  onScheduleBlock?: (subtask: SubtaskItem) => void;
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

function formatHourChoice(hour: number): string {
  return formatMinuteOfDay(hour * 60);
}

export function SubtaskEditorModal({
  parentTaskTitle,
  parentTaskPriority,
  parentTaskCategory,
  subtask,
  categories,
  onClose,
  onSave,
  onDelete,
  onScheduleBlock,
}: SubtaskEditorModalProps) {
  const [formTitle, setFormTitle] = useState(subtask.title);
  const [formNotes, setFormNotes] = useState(subtask.notes ?? '');
  const [formPriority, setFormPriority] = useState<TaskPriority>(
    subtask.priority ?? parentTaskPriority,
  );
  const [formCategory, setFormCategory] = useState(
    (subtask.category ?? '').trim() || parentTaskCategory || 'Personal',
  );
  const [formDueDate, setFormDueDate] = useState(toDateInput(subtask.dueAtMillis));
  const [formDueTime, setFormDueTime] = useState(toTimeInput(subtask.dueAtMillis));
  const [formReminder, setFormReminder] = useState(Boolean(subtask.reminderEnabled));
  const [formDailyReminder, setFormDailyReminder] = useState(Boolean(subtask.dailyReminderEnabled));
  const [formDailyTime, setFormDailyTime] = useState(() => {
    const hh = String(subtask.dailyReminderHour ?? 9).padStart(2, '0');
    const mm = String(subtask.dailyReminderMinute ?? 0).padStart(2, '0');
    return `${hh}:${mm}`;
  });
  const [formDailyRandomReminder, setFormDailyRandomReminder] = useState(
    Boolean(subtask.dailyReminderRandomEnabled),
  );
  const [formDailyRandomCount, setFormDailyRandomCount] = useState(
    subtask.dailyReminderRandomCount ?? 2,
  );
  const [formDailyRandomStartHour, setFormDailyRandomStartHour] = useState(
    subtask.dailyReminderRandomStartHour ?? 9,
  );
  const [formDailyRandomEndHour, setFormDailyRandomEndHour] = useState(
    subtask.dailyReminderRandomEndHour ?? 21,
  );
  const [formCompleted, setFormCompleted] = useState(Boolean(subtask.completed));
  const [formChildren, setFormChildren] = useState<SubtaskChildItem[]>(() =>
    (subtask.children ?? []).map((c) => ({ ...c })),
  );
  const [newChildTitle, setNewChildTitle] = useState('');
  const [editingChildId, setEditingChildId] = useState<string | null>(null);
  const [draggedChildIdx, setDraggedChildIdx] = useState<number | null>(null);
  const [dragOverChildIdx, setDragOverChildIdx] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const previewRandomSlots = useMemo(() => {
    if (!formDailyRandomReminder) return [];
    return computeDailyRandomReminderSlots(
      subtask.id,
      getTodayDayKey(),
      formDailyRandomCount,
      formDailyRandomStartHour,
      formDailyRandomEndHour,
    );
  }, [
    subtask.id,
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
        formDueDate,
        formDueTime,
        formReminder,
        formDailyReminder,
        formDailyTime,
        formDailyRandomReminder,
        formDailyRandomCount,
        formDailyRandomStartHour,
        formDailyRandomEndHour,
        formCompleted,
        formChildren,
        newChildTitle,
      }),
    [
      formTitle,
      formNotes,
      formPriority,
      formCategory,
      formDueDate,
      formDueTime,
      formReminder,
      formDailyReminder,
      formDailyTime,
      formDailyRandomReminder,
      formDailyRandomCount,
      formDailyRandomStartHour,
      formDailyRandomEndHour,
      formCompleted,
      formChildren,
      newChildTitle,
    ],
  );
  const [initialSnapshot] = useState(currentSnapshot);
  const isDirty = currentSnapshot !== initialSnapshot;

  const dismissGuard = useModalDismissGuard({
    isDirty,
    onClose,
    busy: isSaving,
  });

  function buildCandidateSubtask(): SubtaskItem | null {
    const trimmed = capitalizeLeadingLetter(formTitle.trim()).slice(
      0,
      CADENCE_LIMITS.SUBTASK_TITLE_MAX,
    );
    if (!trimmed) return null;

    const dueAtMillis = combineDateTimeDefaultEndOfDay(formDueDate, formDueTime);
    const [dailyH, dailyM] = formDailyTime.split(':').map(Number);
    const parsedDailyH = Number.isFinite(dailyH) ? Math.max(0, Math.min(23, dailyH)) : 9;
    const parsedDailyM = Number.isFinite(dailyM) ? Math.max(0, Math.min(59, dailyM)) : 0;
    const normalizedRandomStart = Math.max(0, Math.min(23, formDailyRandomStartHour));
    const normalizedRandomEnd = Math.max(
      normalizedRandomStart,
      Math.min(23, formDailyRandomEndHour),
    );
    const normalizedRandomCount = Math.max(1, Math.min(6, formDailyRandomCount));
    const cleanNotes = capitalizeLeadingLetter(formNotes.trim()).slice(
      0,
      CADENCE_LIMITS.SUBTASK_NOTES_MAX,
    );
    const cleanCategory =
      capitalizeLeadingLetter(formCategory.trim()).slice(0, CADENCE_LIMITS.CATEGORY_MAX) ||
      parentTaskCategory ||
      'Personal';

    const cleanChildren: SubtaskChildItem[] = formChildren
      .map((c) => {
        const cTitle = capitalizeLeadingLetter(c.title.trim()).slice(
          0,
          CADENCE_LIMITS.SUBTASK_TITLE_MAX,
        );
        if (!cTitle) return null;
        const cleanedChild: SubtaskChildItem = {
          id: c.id,
          title: cTitle,
          completed: Boolean(c.completed),
        };
        const cNotes = capitalizeLeadingLetter((c.notes ?? '').trim()).slice(
          0,
          CADENCE_LIMITS.SUBTASK_CHILD_NOTES_MAX,
        );
        if (cNotes) cleanedChild.notes = cNotes;
        if (c.priority) cleanedChild.priority = c.priority;
        const cCat = capitalizeLeadingLetter((c.category ?? '').trim()).slice(
          0,
          CADENCE_LIMITS.CATEGORY_MAX,
        );
        if (cCat) cleanedChild.category = cCat;
        if (c.dueAtMillis != null && Number.isFinite(c.dueAtMillis) && c.dueAtMillis >= 0) {
          cleanedChild.dueAtMillis = Math.round(c.dueAtMillis);
        }
        if (cleanedChild.completed) {
          cleanedChild.completedAtMillis = c.completedAtMillis ?? Date.now();
        }
        return cleanedChild;
      })
      .filter((item): item is SubtaskChildItem => item !== null)
      .slice(0, CADENCE_LIMITS.SUBTASK_CHILDREN_MAX);

    const hasIncompleteChild = cleanChildren.some((c) => !c.completed);
    const effectiveCompleted = hasIncompleteChild ? false : formCompleted;

    const next: SubtaskItem = {
      id: subtask.id,
      title: trimmed,
      completed: effectiveCompleted,
      priority: formPriority,
      category: cleanCategory,
      dueAtMillis,
      reminderEnabled: formReminder,
      dailyReminderEnabled: formDailyReminder,
      dailyReminderHour: parsedDailyH,
      dailyReminderMinute: parsedDailyM,
      dailyReminderRandomEnabled: formDailyRandomReminder,
      dailyReminderRandomCount: normalizedRandomCount,
      dailyReminderRandomStartHour: normalizedRandomStart,
      dailyReminderRandomEndHour: normalizedRandomEnd,
    };

    if (cleanNotes) {
      next.notes = cleanNotes;
    }
    if (effectiveCompleted) {
      next.completedAtMillis = subtask.completedAtMillis ?? Date.now();
    }
    if (cleanChildren.length > 0) {
      next.children = cleanChildren;
    }

    return next;
  }

  function handleAddChildSubtask() {
    const clean = capitalizeLeadingLetter(newChildTitle.trim()).slice(
      0,
      CADENCE_LIMITS.SUBTASK_TITLE_MAX,
    );
    if (!clean || formChildren.length >= CADENCE_LIMITS.SUBTASK_CHILDREN_MAX) return;
    const child: SubtaskChildItem = {
      id: `ch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: clean,
      completed: false,
      priority: formPriority,
      category:
        capitalizeLeadingLetter(formCategory.trim()).slice(0, CADENCE_LIMITS.CATEGORY_MAX) ||
        parentTaskCategory ||
        'Personal',
    };
    setFormChildren((prev) => [...prev, child]);
    setNewChildTitle('');
    if (formCompleted) setFormCompleted(false);
  }

  function updateChild(childId: string, patch: Partial<SubtaskChildItem>) {
    setFormChildren((prev) =>
      prev.map((c) => (c.id === childId ? { ...c, ...patch } : c)),
    );
    if (patch.completed === false && formCompleted) {
      setFormCompleted(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const candidate = buildCandidateSubtask();
    if (!candidate || isSaving) return;
    setIsSaving(true);
    try {
      await onSave(candidate);
      onClose();
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    if (!onDelete || isSaving) return;
    setIsSaving(true);
    try {
      await onDelete(subtask.id);
      onClose();
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Subtask"
      onMouseDown={(e) => {
        e.stopPropagation();
        dismissGuard.handleBackdropMouseDown(e);
      }}
      onClick={(e) => {
        e.stopPropagation();
        dismissGuard.handleBackdropClick(e);
      }}
      className="cadence-backdrop fixed inset-0 z-[70] bg-[#111318]/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
    >
      <div className="cadence-modal w-full max-w-lg bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2E3442] rounded-2xl shadow-xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 flex items-start justify-between gap-3 border-b border-[#E3E8F0] dark:border-[#272D3B] shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#4772FA] dark:text-[#6C92FF] truncate">
              Subtask of {parentTaskTitle}
            </p>
            <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8] mt-0.5">
              Edit Subtask
            </h2>
          </div>
          <button
            type="button"
            onClick={dismissGuard.handleRequestClose}
            aria-label="Close subtask editor"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#9CA5B4] hover:bg-[#EDF0F7] dark:hover:bg-[#232834] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="px-6 py-4 space-y-4 overflow-y-auto flex-1">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 cursor-pointer shrink-0 mt-5">
              <input
                type="checkbox"
                checked={formCompleted}
                onChange={(e) => setFormCompleted(e.target.checked)}
                className="w-4 h-4 accent-[#149E73] cursor-pointer"
                aria-label="Mark subtask completed"
              />
            </label>
            <label className="block flex-1 space-y-1">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Title</span>
              <input
                type="text"
                autoFocus
                required
                autoCapitalize="sentences"
                value={formTitle}
                maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                onChange={(e) => setFormTitle(capitalizeLeadingLetter(e.target.value))}
                placeholder="Subtask title"
                className={`w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 focus:border-[#4772FA] focus:outline-none ${
                  formCompleted
                    ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                    : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                }`}
              />
            </label>
          </div>

          <label className="block space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Description / Progress Notes
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                {formNotes.length}/{CADENCE_LIMITS.SUBTASK_NOTES_MAX}
              </span>
            </div>
            <textarea
              rows={3}
              autoCapitalize="sentences"
              value={formNotes}
              maxLength={CADENCE_LIMITS.SUBTASK_NOTES_MAX}
              onChange={(e) => setFormNotes(capitalizeLeadingLetter(e.target.value))}
              placeholder="Details, sets/reps, daily progress, or acceptance criteria..."
              className="w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />
          </label>

          {/* Nested Sub-tasks of this Subtask */}
          <div className="bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                Sub-tasks of this subtask ({formChildren.length}/{CADENCE_LIMITS.SUBTASK_CHILDREN_MAX})
              </span>
              {formChildren.length > 1 && (
                <span className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                  Drag or use arrows to order
                </span>
              )}
            </div>

            {formChildren.length > 0 && (
              <ul className="space-y-1.5 max-h-60 overflow-y-auto">
                {formChildren.map((child, idx) => {
                  const childPriority: TaskPriority = child.priority ?? formPriority;
                  const childCategory =
                    (child.category ?? '').trim() || formCategory || parentTaskCategory || 'Personal';
                  const childDueText = formatDueAtMillis(child.dueAtMillis);
                  const isEditingThis = editingChildId === child.id;
                  const childHasNotes = Boolean((child.notes ?? '').trim());

                  return (
                    <li
                      key={child.id}
                      draggable={formChildren.length > 1 && !isEditingThis}
                      onDragStart={() => setDraggedChildIdx(idx)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverChildIdx !== idx) setDragOverChildIdx(idx);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (draggedChildIdx !== null && draggedChildIdx !== idx) {
                          setFormChildren((prev) => reorderListItems(prev, draggedChildIdx, idx));
                        }
                        setDraggedChildIdx(null);
                        setDragOverChildIdx(null);
                      }}
                      onDragEnd={() => {
                        setDraggedChildIdx(null);
                        setDragOverChildIdx(null);
                      }}
                      className={`rounded-lg bg-white dark:bg-[#1C2029] border transition-colors ${
                        dragOverChildIdx === idx && draggedChildIdx !== idx
                          ? 'border-[#4772FA] dark:border-[#6C92FF]'
                          : 'border-[#E7ECF3] dark:border-[#343A48]'
                      }`}
                    >
                      <div
                        onDoubleClick={() => setEditingChildId(isEditingThis ? null : child.id)}
                        className="flex items-start justify-between gap-2 text-xs px-2 py-2 cursor-pointer select-none"
                      >
                        <div className="flex items-start gap-1.5 min-w-0 flex-1">
                          {formChildren.length > 1 && (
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
                            checked={child.completed}
                            onDoubleClick={(e) => e.stopPropagation()}
                            onChange={() => {
                              const nextCompleted = !child.completed;
                              updateChild(child.id, {
                                completed: nextCompleted,
                                completedAtMillis: nextCompleted ? Date.now() : null,
                              });
                            }}
                            aria-label={`Toggle nested subtask "${child.title}"`}
                            className="mt-0.5 w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <p
                              className={`truncate font-medium ${
                                child.completed
                                  ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              {child.title}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                              <span className={`font-medium ${CHILD_PRIORITY_TEXT[childPriority]}`}>
                                {childPriority}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[100px]">{childCategory}</span>
                              {childDueText && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">{childDueText}</span>
                                </>
                              )}
                              {childHasNotes && (
                                <FileText className="w-3 h-3 shrink-0 opacity-75" aria-label="Has description" />
                              )}
                            </div>
                          </div>
                        </div>

                        <div
                          className="flex items-center gap-0.5 shrink-0"
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          {formChildren.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  setFormChildren((prev) => reorderListItems(prev, idx, idx - 1))
                                }
                                aria-label={`Move "${child.title}" up`}
                                className="p-1 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === formChildren.length - 1}
                                onClick={() =>
                                  setFormChildren((prev) => reorderListItems(prev, idx, idx + 1))
                                }
                                aria-label={`Move "${child.title}" down`}
                                className="p-1 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => setEditingChildId(isEditingThis ? null : child.id)}
                            aria-label={`Edit details for "${child.title}"`}
                            title="Edit nested subtask details"
                            className={`p-1 rounded cursor-pointer ${
                              isEditingThis
                                ? 'text-[#4772FA] dark:text-[#6C92FF]'
                                : 'text-[#5E6678] hover:text-[#4772FA] dark:text-[#A2ABB9] dark:hover:text-[#6C92FF]'
                            }`}
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setFormChildren((prev) => prev.filter((c) => c.id !== child.id));
                              if (editingChildId === child.id) setEditingChildId(null);
                            }}
                            aria-label={`Remove "${child.title}"`}
                            className="p-1 rounded text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {isEditingThis && (
                        <div className="px-3 pb-3 pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-2.5 text-xs">
                          <input
                            type="text"
                            autoCapitalize="sentences"
                            value={child.title}
                            maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                            onChange={(e) =>
                              updateChild(child.id, {
                                title: capitalizeLeadingLetter(e.target.value),
                              })
                            }
                            placeholder="Nested subtask title"
                            className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                          />
                          <textarea
                            rows={2}
                            autoCapitalize="sentences"
                            value={child.notes ?? ''}
                            maxLength={CADENCE_LIMITS.SUBTASK_CHILD_NOTES_MAX}
                            onChange={(e) =>
                              updateChild(child.id, {
                                notes: capitalizeLeadingLetter(e.target.value),
                              })
                            }
                            placeholder="Description or progress details..."
                            className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg p-2 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={child.priority ?? formPriority}
                              onChange={(e) =>
                                updateChild(child.id, {
                                  priority: e.target.value as TaskPriority,
                                })
                              }
                              aria-label="Nested subtask priority"
                              className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                            >
                              <option value="HIGH">HIGH</option>
                              <option value="MEDIUM">MEDIUM</option>
                              <option value="LOW">LOW</option>
                            </select>
                            <input
                              type="text"
                              autoCapitalize="sentences"
                              list="cadence-subtask-categories"
                              value={child.category ?? formCategory}
                              maxLength={CADENCE_LIMITS.CATEGORY_MAX}
                              onChange={(e) =>
                                updateChild(child.id, {
                                  category: capitalizeLeadingLetter(e.target.value),
                                })
                              }
                              placeholder="Category"
                              className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="date"
                              value={toDateInput(child.dueAtMillis)}
                              onChange={(e) => {
                                const nextDate = e.target.value;
                                const nextTime = toTimeInput(child.dueAtMillis);
                                updateChild(child.id, {
                                  dueAtMillis: nextDate
                                    ? combineDateTimeDefaultEndOfDay(nextDate, nextTime)
                                    : null,
                                });
                              }}
                              aria-label="Nested subtask due date"
                              className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                            />
                            <input
                              type="time"
                              value={toTimeInput(child.dueAtMillis)}
                              onChange={(e) => {
                                const curDate = toDateInput(child.dueAtMillis) || getTodayDayKey();
                                updateChild(child.id, {
                                  dueAtMillis: combineDateTimeDefaultEndOfDay(
                                    curDate,
                                    e.target.value,
                                  ),
                                });
                              }}
                              aria-label="Nested subtask due time"
                              className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                            />
                          </div>
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setEditingChildId(null)}
                              className="text-[11px] font-medium text-[#4772FA] dark:text-[#6C92FF] cursor-pointer"
                            >
                              Done editing sub-task
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {formChildren.length < CADENCE_LIMITS.SUBTASK_CHILDREN_MAX && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  autoCapitalize="sentences"
                  value={newChildTitle}
                  maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                  onChange={(e) => setNewChildTitle(capitalizeLeadingLetter(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddChildSubtask();
                    }
                  }}
                  placeholder="Add sub-task for this subtask..."
                  className="flex-1 text-xs bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
                <button
                  type="button"
                  onClick={handleAddChildSubtask}
                  disabled={!newChildTitle.trim()}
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
                list="cadence-subtask-categories"
                value={formCategory}
                maxLength={CADENCE_LIMITS.CATEGORY_MAX}
                onChange={(e) => setFormCategory(capitalizeLeadingLetter(e.target.value))}
                className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
              <datalist id="cadence-subtask-categories">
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
          </div>

          </div>

          <div className="px-6 py-3.5 border-t border-[#E3E8F0] dark:border-[#272D3B] bg-[#F8F9FC] dark:bg-[#181B22] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <div className="flex items-center gap-2">
              {onDelete && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleDelete()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#E13B44] dark:text-[#FF6B72] hover:bg-[#FDE8E9]/60 dark:hover:bg-[#561B21]/40 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
              {onScheduleBlock && (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                    const candidate = buildCandidateSubtask() ?? subtask;
                    onClose();
                    onScheduleBlock(candidate);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232834] transition-colors cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-[#149E73]" />
                  <span>Block Time</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={dismissGuard.handleRequestClose}
                className="px-4 py-2 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!formTitle.trim() || isSaving}
                className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:hover:bg-[#80A2FF] dark:text-[#0B2066] disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {isSaving ? 'Saving...' : 'Save Subtask'}
              </button>
            </div>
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
