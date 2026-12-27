import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Check,
  FileText,
  Link2,
  ListChecks,
  Lock,
  Pencil,
  Repeat,
  Shuffle,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  appendNoteChecklistLine,
  capitalizeLeadingLetter,
  formatDueAtMillis,
  formatDurationShort,
  formatRange,
  getSubtaskChildProgress,
  getSubtaskProgressForDay,
  hasIncompleteSubtasksForDay,
  isSubtaskCompletedForDay,
  isTaskCompletedForDay,
  parseNoteChecklistLines,
  resolveEffectiveTaskPriority,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
  toggleNoteChecklistLine,
} from '../lib/cadenceLogic';
import type { TimeBlockInput } from '../lib/cadenceFirestore';
import {
  CADENCE_LIMITS,
  type AimItem,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';
import {
  BulkSelectCheckbox,
  useBulkSelect,
  useRegisterBulkVisibleIds,
} from './BulkSelectContext';

export type PopoverPlacement = 'side-right' | 'side-left' | 'down' | 'up';

interface TimeBlockPopoverProps {
  anchorEl: HTMLElement | null;
  block: TimeBlockItem | null;
  linkedTask?: TaskItem;
  linkedSubtask?: SubtaskItem;
  linkedAim?: AimItem;
  onClose: () => void;
  onToggleBlockCompleted?: (block: TimeBlockItem) => void;
  onUpdateBlock?: (
    blockId: string,
    input: TimeBlockInput & { completed: boolean },
  ) => Promise<void>;
  onDeleteBlock?: (block: TimeBlockItem) => void;
  onEditBlock?: (block: TimeBlockItem) => void;
  onToggleTask: (task: TaskItem, dayKey?: string) => void;
  onToggleSubtask: (task: TaskItem, subtaskId: string, dayKey?: string) => Promise<void>;
  onAddSubtask: (task: TaskItem, title: string) => Promise<void>;
  onDeleteSubtask?: (task: TaskItem, subtaskId: string) => Promise<void>;
  onReorderSubtasks?: (task: TaskItem, fromIndex: number, toIndex: number) => Promise<void>;
  onOpenTaskEditor: (task: TaskItem) => void;
  onOpenSubtaskEditor?: (task: TaskItem, subtask: SubtaskItem) => void;
}

const PRIORITY_BADGE: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#4772FA] dark:text-[#6C92FF]',
};

interface ComputedPosition {
  placement: PopoverPlacement;
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function TimeBlockPopover({
  anchorEl,
  block,
  linkedTask,
  linkedSubtask,
  linkedAim,
  onClose,
  onToggleBlockCompleted,
  onUpdateBlock,
  onDeleteBlock,
  onEditBlock,
  onToggleTask,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  onReorderSubtasks,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
}: TimeBlockPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<ComputedPosition | null>(null);
  const [subtaskDraft, setSubtaskDraft] = useState('');
  const [noteStepDraft, setNoteStepDraft] = useState('');

  useEffect(() => {
    setSubtaskDraft('');
    setNoteStepDraft('');
  }, [block?.id]);

  const {
    isScopeActive: isBulkScopeActive,
    isSelected: isBulkSelected,
    toggleItem: toggleBulkItem,
  } = useBulkSelect();
  const isSubBulkActive = Boolean(
    linkedTask && isBulkScopeActive('legacySubtasks', linkedTask.id),
  );
  useRegisterBulkVisibleIds(
    'legacySubtasks',
    (linkedTask?.subtasks ?? []).map((s) => s.id),
    linkedTask?.id ?? null,
    null,
    Boolean(anchorEl && block && isSubBulkActive),
  );

  const isDirty = subtaskDraft.length > 0 || noteStepDraft.length > 0;
  const dismissGuard = useModalDismissGuard({
    isDirty,
    onClose,
    enabled: Boolean(anchorEl && block),
  });

  useLayoutEffect(() => {
    if (!anchorEl || !block) {
      setPosition(null);
      return;
    }

    const computePosition = () => {
      if (!anchorEl.isConnected) {
        onClose();
        return;
      }
      const rect = anchorEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
        onClose();
        return;
      }

      const margin = 12;
      const gap = 8;
      const popWidth = Math.min(380, vw - margin * 2);
      const measuredHeight = popoverRef.current?.offsetHeight ?? 320;

      const rightSpace = vw - rect.right - margin - gap;
      const leftSpace = rect.left - margin - gap;
      const bottomSpace = vh - rect.bottom - margin - gap;
      const topSpace = rect.top - margin - gap;

      let placement: PopoverPlacement = 'down';
      let top = margin;
      let left = margin;
      let maxHeight = Math.min(440, vh - margin * 2);

      if (rightSpace >= 300) {
        placement = 'side-right';
        left = rect.right + gap;
        maxHeight = Math.min(460, vh - margin * 2);
        const clampedH = Math.min(measuredHeight, maxHeight);
        top = Math.max(margin, Math.min(vh - clampedH - margin, rect.top));
      } else if (leftSpace >= 300) {
        placement = 'side-left';
        left = rect.left - popWidth - gap;
        maxHeight = Math.min(460, vh - margin * 2);
        const clampedH = Math.min(measuredHeight, maxHeight);
        top = Math.max(margin, Math.min(vh - clampedH - margin, rect.top));
      } else if (bottomSpace >= 220 || bottomSpace >= topSpace) {
        placement = 'down';
        top = rect.bottom + gap;
        maxHeight = Math.max(180, Math.min(420, bottomSpace));
        left = Math.max(margin, Math.min(vw - popWidth - margin, rect.left));
      } else {
        placement = 'up';
        maxHeight = Math.max(180, Math.min(420, topSpace));
        const usedHeight = Math.min(measuredHeight, maxHeight);
        top = Math.max(margin, rect.top - usedHeight - gap);
        left = Math.max(margin, Math.min(vw - popWidth - margin, rect.left));
      }

      setPosition({
        placement,
        top: Math.round(top),
        left: Math.round(left),
        width: Math.round(popWidth),
        maxHeight: Math.round(maxHeight),
      });
    };

    computePosition();
    const raf = window.requestAnimationFrame(computePosition);
    window.addEventListener('resize', computePosition);
    window.addEventListener('scroll', computePosition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', computePosition);
      window.removeEventListener('scroll', computePosition, true);
    };
  }, [anchorEl, block, linkedTask?.subtasks?.length, block?.notes, onClose]);

  useEffect(() => {
    if (!anchorEl || !block) return;

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (anchorEl.contains(target)) return;
      if (target.closest('[data-discard-confirm="true"]')) return;
      // Do not dismiss when the user has unsaved draft input
      if (isDirty || dismissGuard.isConfirmOpen) return;
      onClose();
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [anchorEl, block, isDirty, dismissGuard.isConfirmOpen, onClose]);

  if (!anchorEl || !block) return null;

  const subtasks = linkedTask?.subtasks ?? [];
  const subProgress = linkedTask
    ? getSubtaskProgressForDay(linkedTask, block.dayKey)
    : { done: 0, total: 0 };
  const linkedTaskDone = linkedTask ? isTaskCompletedForDay(linkedTask, block.dayKey) : false;
  const mainTaskBlocked = linkedTask
    ? !linkedTaskDone && hasIncompleteSubtasksForDay(linkedTask, block.dayKey)
    : false;
  const effectiveLinkedParent = linkedTask
    ? { ...linkedTask, priority: resolveEffectiveTaskPriority(linkedTask) }
    : undefined;
  const noteLines = !linkedTask ? parseNoteChecklistLines(block.notes) : [];
  const checklistLines = noteLines.filter((l) => l.isChecklist);
  const plainNoteLines = noteLines.filter((l) => !l.isChecklist && l.text.trim().length > 0);

  async function handleAddTaskSubtask(e: FormEvent) {
    e.preventDefault();
    if (!linkedTask) return;
    const clean = capitalizeLeadingLetter(subtaskDraft.trim());
    if (!clean) return;
    setSubtaskDraft('');
    await onAddSubtask(linkedTask, clean);
  }

  async function handleToggleUnlinkedChecklist(lineIndex: number) {
    if (!block || !onUpdateBlock) return;
    const nextNotes = toggleNoteChecklistLine(block.notes, lineIndex);
    await onUpdateBlock(block.id, {
      title: block.title,
      notes: nextNotes,
      dayKey: block.dayKey,
      startMinuteOfDay: block.startMinuteOfDay,
      durationMinutes: block.durationMinutes,
      priority: block.priority,
      category: block.category,
      linkedTaskId: block.linkedTaskId ?? null,
      linkedSubtaskId: block.linkedSubtaskId ?? null,
      aimId: block.aimId ?? null,
      completed: block.completed,
    });
  }

  async function handleAddUnlinkedChecklistItem(e: FormEvent) {
    e.preventDefault();
    if (!block || !onUpdateBlock) return;
    const clean = capitalizeLeadingLetter(noteStepDraft.trim());
    if (!clean) return;
    setNoteStepDraft('');
    const nextNotes = appendNoteChecklistLine(block.notes, clean);
    await onUpdateBlock(block.id, {
      title: block.title,
      notes: nextNotes,
      dayKey: block.dayKey,
      startMinuteOfDay: block.startMinuteOfDay,
      durationMinutes: block.durationMinutes,
      priority: block.priority,
      category: block.category,
      linkedTaskId: block.linkedTaskId ?? null,
      linkedSubtaskId: block.linkedSubtaskId ?? null,
      aimId: block.aimId ?? null,
      completed: block.completed,
    });
  }

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={`${block.title} checklist`}
      data-placement={position?.placement ?? 'down'}
      style={
        position
          ? {
              position: 'fixed',
              top: `${position.top}px`,
              left: `${position.left}px`,
              width: `${position.width}px`,
              maxHeight: `${position.maxHeight}px`,
              zIndex: 60,
            }
          : {
              position: 'fixed',
              top: '-9999px',
              left: '-9999px',
              width: '360px',
              zIndex: 60,
            }
      }
      className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl shadow-lg flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#E7ECF3] dark:border-[#272C38] flex items-start justify-between gap-3 bg-[#F6F7FB] dark:bg-[#181B22] shrink-0">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] truncate">
            {block.title}
          </p>
          <p className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] mt-0.5 flex flex-wrap items-center gap-1.5">
            <span>{formatRange(block.startMinuteOfDay, block.durationMinutes)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatDurationShort(block.durationMinutes)}</span>
            <span aria-hidden="true">·</span>
            <span className={`font-semibold ${PRIORITY_BADGE[block.priority]}`}>
              {block.priority}
            </span>
          </p>
          {(linkedAim || linkedTask) && (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
              {linkedTask && (
                <span className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] font-medium truncate max-w-[180px]">
                  <Link2 className="w-3 h-3 shrink-0" />
                  <span className="truncate">{linkedTask.title}</span>
                </span>
              )}
              {linkedAim && (
                <span className="inline-flex items-center gap-1 text-[#149E73] dark:text-[#34D399] font-medium truncate max-w-[160px]">
                  <Target className="w-3 h-3 shrink-0" />
                  <span className="truncate">{linkedAim.title}</span>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onEditBlock && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditBlock(block);
              }}
              aria-label={`Edit "${block.title}" schedule`}
              title="Edit block schedule"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          {onDeleteBlock && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onDeleteBlock(block);
              }}
              aria-label={`Delete "${block.title}"`}
              title="Delete block"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-[#5E6678] hover:text-[#E13B44] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={dismissGuard.handleRequestClose}
            aria-label="Close block list"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="p-4 space-y-3 overflow-y-auto flex-1">
        {linkedTask ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                <ListChecks className="w-3.5 h-3.5 text-[#4772FA]" />
                <span>Subtasks</span>
                <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  ({subProgress.done}/{subProgress.total})
                </span>
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onToggleTask(linkedTask, block.dayKey)}
                  title={
                    mainTaskBlocked
                      ? 'Complete all subtasks before completing main task'
                      : linkedTaskDone
                        ? 'Reopen main task'
                        : 'Mark main task completed'
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                    linkedTaskDone
                      ? 'border-[#149E73] bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]'
                      : mainTaskBlocked
                        ? 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[#5E6678] dark:text-[#A2ABB9]'
                        : 'border-[#149E73]/50 bg-white dark:bg-[#1C2029] text-[#149E73] dark:text-[#34D399]'
                  }`}
                >
                  {mainTaskBlocked ? (
                    <Lock className="w-3 h-3" />
                  ) : (
                    <Check className="w-3 h-3" />
                  )}
                  <span>
                    {linkedTaskDone
                      ? 'Task Done'
                      : mainTaskBlocked
                        ? 'Finish subtasks'
                        : 'Complete Task'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenTaskEditor(linkedTask);
                  }}
                  className="px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#181B22] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#4772FA] whitespace-nowrap cursor-pointer"
                >
                  Edit Task
                </button>
              </div>
            </div>

            {linkedSubtask && (
              <div className="p-2.5 rounded-xl bg-[#E7EEFF]/50 dark:bg-[#1E326E]/35 border border-[#4772FA]/30 flex items-start justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                    {linkedSubtask.title}
                  </p>
                  <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                    <span className={`font-medium ${PRIORITY_BADGE[resolveSubtaskPriority(linkedSubtask, linkedTask)]}`}>
                      {resolveSubtaskPriority(linkedSubtask, linkedTask)}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{resolveSubtaskCategory(linkedSubtask, linkedTask)}</span>
                    {linkedSubtask.dueAtMillis != null && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums">
                          {formatDueAtMillis(linkedSubtask.dueAtMillis)}
                        </span>
                      </>
                    )}
                  </p>
                </div>
                {onOpenSubtaskEditor && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSubtaskEditor(linkedTask, linkedSubtask);
                    }}
                    className="px-2 py-1 rounded-lg border border-[#4772FA]/40 bg-white dark:bg-[#1C2029] text-[11px] font-medium text-[#4772FA] dark:text-[#6C92FF] whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Edit Subtask
                  </button>
                )}
              </div>
            )}

            {subtasks.length > 0 ? (
              <ul className="space-y-1.5">
                {subtasks.map((sub, idx) => {
                  const subDone = isSubtaskCompletedForDay(linkedTask, sub, block.dayKey);
                  const childProg = getSubtaskChildProgress(sub, linkedTask, block.dayKey);
                  const subPrio = resolveSubtaskPriority(sub, effectiveLinkedParent ?? linkedTask);
                  const subCat = resolveSubtaskCategory(sub, effectiveLinkedParent ?? linkedTask);
                  const subDue = formatDueAtMillis(sub.dueAtMillis);
                  const subOver =
                    !subDone && sub.dueAtMillis != null && sub.dueAtMillis < Date.now();
                  const isSubBulkSelected =
                    isSubBulkActive &&
                    isBulkSelected('legacySubtasks', sub.id, linkedTask.id);
                  return (
                    <li
                      key={sub.id}
                      onClick={isSubBulkActive ? () => toggleBulkItem(sub.id) : undefined}
                      onDoubleClick={() => {
                        if (isSubBulkActive) return;
                        if (onOpenSubtaskEditor) {
                          onClose();
                          onOpenSubtaskEditor(linkedTask, sub);
                        }
                      }}
                      className={`flex items-start justify-between gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border cursor-pointer ${
                        isSubBulkSelected
                          ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] border-[#4772FA] dark:border-[#6C92FF]'
                          : linkedSubtask?.id === sub.id
                            ? 'bg-[#E7EEFF]/45 dark:bg-[#1E326E]/30 border-[#4772FA]/45'
                            : 'bg-[#F6F7FB] dark:bg-[#181B22] border-[#E7ECF3] dark:border-[#272C38]'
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
                            onChange={() => void onToggleSubtask(linkedTask, sub.id, block.dayKey)}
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
                            <span className="font-mono tabular-nums text-[10px] text-[#5E6678] dark:text-[#A2ABB9] mr-1">
                              #{idx + 1}
                            </span>
                            {sub.title}
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-[#5E6678] dark:text-[#A2ABB9]">
                            <span className={`font-medium ${PRIORITY_BADGE[subPrio]}`}>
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
                                    subOver ? 'text-[#E13B44] dark:text-[#FF6B72] font-medium' : ''
                                  }`}
                                >
                                  {subDue}
                                </span>
                              </>
                            )}
                            {Boolean((sub.notes ?? '').trim()) && (
                              <FileText className="w-2.5 h-2.5 opacity-75" />
                            )}
                            {sub.reminderEnabled && <Bell className="w-2.5 h-2.5 opacity-75" />}
                            {sub.dailyReminderEnabled && (
                              <Repeat className="w-2.5 h-2.5 text-[#4772FA]" />
                            )}
                            {sub.dailyReminderRandomEnabled && (
                              <Shuffle className="w-2.5 h-2.5 text-[#149E73]" />
                            )}
                          </span>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        {onReorderSubtasks && subtasks.length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void onReorderSubtasks(linkedTask, idx, idx - 1)}
                              aria-label={`Move "${sub.title}" up`}
                              className="p-0.5 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === subtasks.length - 1}
                              onClick={() => void onReorderSubtasks(linkedTask, idx, idx + 1)}
                              aria-label={`Move "${sub.title}" down`}
                              className="p-0.5 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </>
                        )}
                        {onOpenSubtaskEditor && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenSubtaskEditor(linkedTask, sub);
                            }}
                            aria-label={`Edit details for "${sub.title}"`}
                            className="p-0.5 rounded text-[#5E6678] hover:text-[#4772FA] cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                        )}
                        {onDeleteSubtask && (
                          <button
                            type="button"
                            onClick={() => void onDeleteSubtask(linkedTask, sub.id)}
                            aria-label={`Remove "${sub.title}"`}
                            className="p-0.5 rounded text-[#5E6678] hover:text-[#E13B44] cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                No subtasks yet. Add your first step below or edit the task.
              </p>
            )}

            {subtasks.length < CADENCE_LIMITS.SUBTASKS_MAX && (
              <form onSubmit={(e) => void handleAddTaskSubtask(e)} className="flex items-center gap-2">
                <input
                  type="text"
                  autoCapitalize="sentences"
                  value={subtaskDraft}
                  maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                  onChange={(e) => setSubtaskDraft(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Add subtask step..."
                  className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!subtaskDraft.trim()}
                  className="px-3 py-1.5 rounded-lg bg-[#4772FA] disabled:opacity-40 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Add
                </button>
              </form>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                <ListChecks className="w-3.5 h-3.5 text-[#149E73]" />
                <span>Block Checklist &amp; Notes</span>
              </span>
              {onToggleBlockCompleted && (
                <button
                  type="button"
                  onClick={() => onToggleBlockCompleted(block)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                    block.completed
                      ? 'border-[#149E73] bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]'
                      : 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[#1A1D24] dark:text-[#F2F4F8]'
                  }`}
                >
                  <Check className="w-3 h-3" />
                  <span>{block.completed ? 'Completed' : 'Mark Done'}</span>
                </button>
              )}
            </div>

            {plainNoteLines.length > 0 && (
              <div className="text-xs text-[#5E6678] dark:text-[#A2ABB9] bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-2.5 whitespace-pre-wrap">
                {plainNoteLines.map((l) => l.text).join('\n')}
              </div>
            )}

            {checklistLines.length > 0 ? (
              <ul className="space-y-1.5">
                {checklistLines.map((item) => (
                  <li key={item.lineIndex}>
                    <label className="flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.checked}
                        disabled={!onUpdateBlock}
                        onChange={() => void handleToggleUnlinkedChecklist(item.lineIndex)}
                        className="w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                      />
                      <span
                        className={`break-words ${
                          item.checked
                            ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                            : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                        }`}
                      >
                        {item.text}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : (
              plainNoteLines.length === 0 && (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  No notes or checklist items in this block yet.
                </p>
              )
            )}

            {onUpdateBlock && (
              <form
                onSubmit={(e) => void handleAddUnlinkedChecklistItem(e)}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  autoCapitalize="sentences"
                  value={noteStepDraft}
                  maxLength={120}
                  onChange={(e) => setNoteStepDraft(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Add block checklist item..."
                  className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!noteStepDraft.trim()}
                  className="px-3 py-1.5 rounded-lg bg-[#149E73] disabled:opacity-40 text-white text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Add
                </button>
              </form>
            )}
          </>
        )}
      </div>

      <DiscardConfirmDialog
        open={dismissGuard.isConfirmOpen}
        onCancel={dismissGuard.cancelClose}
        onConfirm={dismissGuard.confirmDiscard}
      />
    </div>
  );
}
