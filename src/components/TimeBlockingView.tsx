import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Link2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildDayTimelineEntries,
  capitalizeLeadingLetter,
  findFirstAvailableSlot,
  findNextBlockStartAfter,
  findOverlappingTimeBlock,
  findTimelineEntryForMinute,
  formatAimHorizonShort,
  formatDayChipLabel,
  formatDurationShort,
  formatIntervalRange,
  formatMinuteOfDay,
  formatNotesForSubtaskBlock,
  formatNotesForTimeBlock,
  formatRange,
  getSubtaskProgress,
  getTodayDayKey,
  hasIncompleteSubtasks,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
  shiftDayKey,
} from '../lib/cadenceLogic';
import {
  BLOCK_SIZE_PRESETS,
  CADENCE_LIMITS,
  JUMP_HOURS,
  PRESET_CATEGORIES,
  type AimItem,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import type { TimeBlockInput } from '../lib/cadenceFirestore';
import { TimeBlockPopover } from './TimeBlockPopover';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

interface TimeBlockingViewProps {
  blocks: TimeBlockItem[];
  tasks: TaskItem[];
  aims?: AimItem[];
  selectedDayKey: string;
  onChangeDayKey: (dayKey: string) => void;
  prefillTask: TaskItem | null;
  onClearPrefillTask: () => void;
  prefillSubtask?: { parentTask: TaskItem; subtask: SubtaskItem } | null;
  onClearPrefillSubtask?: () => void;
  slotMinutes: number;
  defaultStartMinute: number;
  dayStartMinute: number;
  dayEndMinute: number;
  onUpdateTimeBlockSettings: (patch: {
    timeBlockSlotMinutes?: number;
    timeBlockDefaultStartMinute?: number;
    timeBlockDayStartMinute?: number;
    timeBlockDayEndMinute?: number;
  }) => void;
  onResetTimeBlockSettings: () => void;
  onCreateBlock: (input: TimeBlockInput) => Promise<void>;
  onUpdateBlock: (
    blockId: string,
    input: TimeBlockInput & { completed: boolean },
  ) => Promise<void>;
  onToggleBlockCompleted: (block: TimeBlockItem) => void;
  onDeleteBlock: (block: TimeBlockItem) => void;
  onToggleTask: (task: TaskItem) => void;
  onToggleSubtask: (task: TaskItem, subtaskId: string) => Promise<void>;
  onAddSubtask: (task: TaskItem, title: string) => Promise<void>;
  onDeleteSubtask?: (task: TaskItem, subtaskId: string) => Promise<void>;
  onReorderSubtasks?: (task: TaskItem, fromIndex: number, toIndex: number) => Promise<void>;
  onOpenTaskEditor: (task: TaskItem) => void;
  onOpenSubtaskEditor?: (task: TaskItem, subtask: SubtaskItem) => void;
}

const PRIORITY_STYLE: Record<TaskPriority, { text: string; border: string; bg: string }> = {
  HIGH: {
    text: 'text-[#E13B44] dark:text-[#FF6B72]',
    border: 'border-[#E13B44]/40 dark:border-[#FF6B72]/40',
    bg: 'bg-[#FDE8E9]/45 dark:bg-[#561B21]/35',
  },
  MEDIUM: {
    text: 'text-[#D97706] dark:text-[#FBBF24]',
    border: 'border-[#D97706]/40 dark:border-[#FBBF24]/40',
    bg: 'bg-[#FEF3C7]/45 dark:bg-[#4B3309]/35',
  },
  LOW: {
    text: 'text-[#4772FA] dark:text-[#6C92FF]',
    border: 'border-[#4772FA]/40 dark:border-[#6C92FF]/40',
    bg: 'bg-[#E7EEFF]/55 dark:bg-[#1D316C]/35',
  },
};

const WINDOW_PRESETS = [
  { label: 'Full 24h', start: 0, end: 1440 },
  { label: '6:00 AM - 10:00 PM', start: 360, end: 1320 },
  { label: '8:00 AM - 6:00 PM', start: 480, end: 1080 },
  { label: '9:00 AM - 5:00 PM', start: 540, end: 1020 },
] as const;

function minuteToTimeInput(minute: number): string {
  const clamped = ((minute % 1440) + 1440) % 1440;
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function timeInputToMinute(val: string): number {
  const [hh, mm] = val.split(':').map(Number);
  return Math.max(0, Math.min(1439, (hh || 0) * 60 + (mm || 0)));
}

export function TimeBlockingView({
  blocks,
  tasks,
  aims = [],
  selectedDayKey,
  onChangeDayKey,
  prefillTask,
  onClearPrefillTask,
  prefillSubtask = null,
  onClearPrefillSubtask,
  slotMinutes,
  defaultStartMinute,
  dayStartMinute,
  dayEndMinute,
  onUpdateTimeBlockSettings,
  onResetTimeBlockSettings,
  onCreateBlock,
  onUpdateBlock,
  onToggleBlockCompleted,
  onDeleteBlock,
  onToggleTask,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  onReorderSubtasks,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
}: TimeBlockingViewProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customSlotMinutes, setCustomSlotMinutes] = useState(String(slotMinutes));

  // Aligned block popover for viewing/checking off subtasks & block lists
  const [activePopover, setActivePopover] = useState<{
    blockId: string;
    anchorEl: HTMLElement;
  } | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState<boolean>(Boolean(prefillTask));
  const [editingBlock, setEditingBlock] = useState<TimeBlockItem | null>(null);
  const [formTitle, setFormTitle] = useState(prefillTask?.title ?? '');
  const [formNotes, setFormNotes] = useState(
    prefillTask ? formatNotesForTimeBlock(prefillTask) : '',
  );
  const [formDayKey, setFormDayKey] = useState(selectedDayKey);
  const [formStartTime, setFormStartTime] = useState(minuteToTimeInput(defaultStartMinute));
  const [formDuration, setFormDuration] = useState(slotMinutes);
  const [formPriority, setFormPriority] = useState<TaskPriority>(
    prefillTask?.priority ?? 'MEDIUM',
  );
  const [formCategory, setFormCategory] = useState(prefillTask?.category ?? 'Focus');
  const [formLinkedTaskId, setFormLinkedTaskId] = useState<string>(prefillTask?.id ?? '');
  const [formLinkedSubtaskId, setFormLinkedSubtaskId] = useState<string>('');
  const [formAimId, setFormAimId] = useState<string>(prefillTask?.aimId ?? '');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const buildBlockSnapshot = (vals: {
    title: string;
    notes: string;
    dayKey: string;
    startTime: string;
    duration: number;
    priority: TaskPriority;
    category: string;
    linkedTaskId: string;
    linkedSubtaskId: string;
    aimId: string;
  }) => JSON.stringify(vals);

  const [initialBlockSnapshot, setInitialBlockSnapshot] = useState(() =>
    buildBlockSnapshot({
      title: prefillTask?.title ?? '',
      notes: prefillTask ? formatNotesForTimeBlock(prefillTask) : '',
      dayKey: selectedDayKey,
      startTime: minuteToTimeInput(defaultStartMinute),
      duration: slotMinutes,
      priority: prefillTask?.priority ?? 'MEDIUM',
      category: prefillTask?.category ?? 'Focus',
      linkedTaskId: prefillTask?.id ?? '',
      linkedSubtaskId: '',
      aimId: prefillTask?.aimId ?? '',
    }),
  );

  const currentBlockSnapshot = useMemo(
    () =>
      buildBlockSnapshot({
        title: formTitle,
        notes: formNotes,
        dayKey: formDayKey,
        startTime: formStartTime,
        duration: formDuration,
        priority: formPriority,
        category: formCategory,
        linkedTaskId: formLinkedTaskId,
        linkedSubtaskId: formLinkedSubtaskId,
        aimId: formAimId,
      }),
    [
      formTitle,
      formNotes,
      formDayKey,
      formStartTime,
      formDuration,
      formPriority,
      formCategory,
      formLinkedTaskId,
      formLinkedSubtaskId,
      formAimId,
    ],
  );

  const settingsDismissGuard = useModalDismissGuard({
    isDirty: settingsOpen && customSlotMinutes !== String(slotMinutes),
    onClose: () => setSettingsOpen(false),
    enabled: settingsOpen && !modalOpen,
  });

  const blockDismissGuard = useModalDismissGuard({
    isDirty: modalOpen && currentBlockSnapshot !== initialBlockSnapshot,
    onClose: () => setModalOpen(false),
    enabled: modalOpen,
    busy: isSaving,
  });

  const slotElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const highlightTimerRef = useRef<number | null>(null);
  const [activeJumpMinute, setActiveJumpMinute] = useState<number | null>(null);
  const [highlightedEntryKey, setHighlightedEntryKey] = useState<string | null>(null);

  const effectiveStart = Math.max(0, Math.min(1435, dayStartMinute));
  const effectiveEnd = Math.max(effectiveStart + 5, Math.min(1440, dayEndMinute));

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  // Sync when triggered from Tasks/Dashboard "Block Time"
  useEffect(() => {
    if (!prefillTask) return;
    const desiredDuration = Math.max(5, Math.min(2880, slotMinutes));
    const available = findFirstAvailableSlot(
      selectedDayKey,
      defaultStartMinute,
      desiredDuration,
      blocks,
      effectiveStart,
      effectiveEnd,
    );
    const startTimeStr = minuteToTimeInput(available?.startMinute ?? defaultStartMinute);
    const dur = available?.durationMinutes ?? desiredDuration;
    const notesStr = formatNotesForTimeBlock(prefillTask);
    const aimStr = prefillTask.aimId ?? '';
    setModalOpen(true);
    setEditingBlock(null);
    setFormTitle(prefillTask.title);
    setFormNotes(notesStr);
    setFormDayKey(selectedDayKey);
    setFormStartTime(startTimeStr);
    setFormDuration(dur);
    setFormPriority(prefillTask.priority);
    setFormCategory(prefillTask.category);
    setFormLinkedTaskId(prefillTask.id);
    setFormLinkedSubtaskId('');
    setFormAimId(aimStr);
    setInitialBlockSnapshot(
      buildBlockSnapshot({
        title: prefillTask.title,
        notes: notesStr,
        dayKey: selectedDayKey,
        startTime: startTimeStr,
        duration: dur,
        priority: prefillTask.priority,
        category: prefillTask.category,
        linkedTaskId: prefillTask.id,
        linkedSubtaskId: '',
        aimId: aimStr,
      }),
    );
    setFormError(null);
    onClearPrefillTask();
  }, [
    prefillTask,
    selectedDayKey,
    defaultStartMinute,
    slotMinutes,
    blocks,
    effectiveStart,
    effectiveEnd,
    onClearPrefillTask,
  ]);

  // Sync when triggered from a subtask "Block Time" button
  useEffect(() => {
    if (!prefillSubtask) return;
    const { parentTask, subtask } = prefillSubtask;
    const desiredDuration = Math.max(5, Math.min(2880, slotMinutes));
    const available = findFirstAvailableSlot(
      selectedDayKey,
      defaultStartMinute,
      desiredDuration,
      blocks,
      effectiveStart,
      effectiveEnd,
    );
    const startTimeStr = minuteToTimeInput(available?.startMinute ?? defaultStartMinute);
    const dur = available?.durationMinutes ?? desiredDuration;
    const notesStr = formatNotesForSubtaskBlock(parentTask, subtask);
    const prio = resolveSubtaskPriority(subtask, parentTask);
    const cat = resolveSubtaskCategory(subtask, parentTask);
    const aimStr = parentTask.aimId ?? '';

    setModalOpen(true);
    setEditingBlock(null);
    setFormTitle(subtask.title);
    setFormNotes(notesStr);
    setFormDayKey(selectedDayKey);
    setFormStartTime(startTimeStr);
    setFormDuration(dur);
    setFormPriority(prio);
    setFormCategory(cat);
    setFormLinkedTaskId(parentTask.id);
    setFormLinkedSubtaskId(subtask.id);
    setFormAimId(aimStr);
    setInitialBlockSnapshot(
      buildBlockSnapshot({
        title: subtask.title,
        notes: notesStr,
        dayKey: selectedDayKey,
        startTime: startTimeStr,
        duration: dur,
        priority: prio,
        category: cat,
        linkedTaskId: parentTask.id,
        linkedSubtaskId: subtask.id,
        aimId: aimStr,
      }),
    );
    setFormError(null);
    onClearPrefillSubtask?.();
  }, [
    prefillSubtask,
    selectedDayKey,
    defaultStartMinute,
    slotMinutes,
    blocks,
    effectiveStart,
    effectiveEnd,
    onClearPrefillSubtask,
  ]);

  const dayBlocks = useMemo(
    () =>
      blocks
        .filter((b) => b.dayKey === selectedDayKey)
        .sort((a, b) => a.startMinuteOfDay - b.startMinuteOfDay),
    [blocks, selectedDayKey],
  );

  const taskMap = useMemo(() => {
    const map: Record<string, TaskItem> = {};
    for (const t of tasks) map[t.id] = t;
    return map;
  }, [tasks]);

  const aimMap = useMemo(() => {
    const map: Record<string, AimItem> = {};
    for (const a of aims) map[a.id] = a;
    return map;
  }, [aims]);

  const currentSizeLabel =
    BLOCK_SIZE_PRESETS.find((p) => p.minutes === slotMinutes)?.label ??
    formatDurationShort(slotMinutes);

  const timelineEntries = useMemo(
    () =>
      buildDayTimelineEntries(
        selectedDayKey,
        blocks,
        effectiveStart,
        effectiveEnd,
        slotMinutes,
      ),
    [selectedDayKey, blocks, effectiveStart, effectiveEnd, slotMinutes],
  );

  const outsideWindowBlocks = useMemo(
    () =>
      dayBlocks.filter((b) => {
        const bEnd = b.startMinuteOfDay + Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
        return bEnd <= effectiveStart || b.startMinuteOfDay >= effectiveEnd;
      }),
    [dayBlocks, effectiveStart, effectiveEnd],
  );

  // Live overlap check inside Create / Edit modal
  const parsedStartMinute = timeInputToMinute(formStartTime);
  const parsedDuration = Math.max(
    CADENCE_LIMITS.DURATION_MIN,
    Math.min(CADENCE_LIMITS.DURATION_MAX, Number(formDuration) || 30),
  );

  const overlappingBlock = useMemo(() => {
    if (!modalOpen) return null;
    return findOverlappingTimeBlock(
      formDayKey,
      parsedStartMinute,
      parsedDuration,
      blocks,
      editingBlock?.id,
    );
  }, [modalOpen, formDayKey, parsedStartMinute, parsedDuration, blocks, editingBlock?.id]);

  const maxFitDurationAtStart = useMemo(() => {
    if (!overlappingBlock) return null;
    const nextStart = findNextBlockStartAfter(
      formDayKey,
      parsedStartMinute,
      blocks,
      editingBlock?.id,
    );
    if (nextStart === null) return null;
    const maxRoom = nextStart - parsedStartMinute;
    if (
      maxRoom >= CADENCE_LIMITS.DURATION_MIN &&
      !findOverlappingTimeBlock(formDayKey, parsedStartMinute, maxRoom, blocks, editingBlock?.id)
    ) {
      return maxRoom;
    }
    return null;
  }, [overlappingBlock, formDayKey, parsedStartMinute, blocks, editingBlock?.id]);

  const suggestedFreeSlot = useMemo(() => {
    if (!overlappingBlock) return null;
    return findFirstAvailableSlot(
      formDayKey,
      parsedStartMinute,
      parsedDuration,
      blocks,
      effectiveStart,
      effectiveEnd,
      editingBlock?.id,
    );
  }, [
    overlappingBlock,
    formDayKey,
    parsedStartMinute,
    parsedDuration,
    blocks,
    effectiveStart,
    effectiveEnd,
    editingBlock?.id,
  ]);

  function openNewBlockModal(preferredStart = defaultStartMinute, gapAvailableMinutes?: number) {
    const desired =
      gapAvailableMinutes !== undefined
        ? Math.max(
            CADENCE_LIMITS.DURATION_MIN,
            Math.min(slotMinutes, gapAvailableMinutes),
          )
        : Math.max(CADENCE_LIMITS.DURATION_MIN, Math.min(2880, slotMinutes));

    const slot =
      gapAvailableMinutes !== undefined
        ? { startMinute: preferredStart, durationMinutes: desired }
        : findFirstAvailableSlot(
            selectedDayKey,
            preferredStart,
            desired,
            blocks,
            effectiveStart,
            effectiveEnd,
          ) ?? { startMinute: preferredStart, durationMinutes: desired };

    const startTimeStr = minuteToTimeInput(slot.startMinute);
    setEditingBlock(null);
    setFormTitle('');
    setFormNotes('');
    setFormDayKey(selectedDayKey);
    setFormStartTime(startTimeStr);
    setFormDuration(slot.durationMinutes);
    setFormPriority('MEDIUM');
    setFormCategory('Focus');
    setFormLinkedTaskId('');
    setFormLinkedSubtaskId('');
    setFormAimId('');
    setInitialBlockSnapshot(
      buildBlockSnapshot({
        title: '',
        notes: '',
        dayKey: selectedDayKey,
        startTime: startTimeStr,
        duration: slot.durationMinutes,
        priority: 'MEDIUM',
        category: 'Focus',
        linkedTaskId: '',
        linkedSubtaskId: '',
        aimId: '',
      }),
    );
    setFormError(null);
    setModalOpen(true);
  }

  function openEditBlockModal(block: TimeBlockItem) {
    const startTimeStr = minuteToTimeInput(block.startMinuteOfDay);
    const linkedTaskId = block.linkedTaskId ?? '';
    const linkedSubtaskId = block.linkedSubtaskId ?? '';
    const aimId = block.aimId ?? (block.linkedTaskId ? taskMap[block.linkedTaskId]?.aimId ?? '' : '');
    setEditingBlock(block);
    setFormTitle(block.title);
    setFormNotes(block.notes);
    setFormDayKey(block.dayKey);
    setFormStartTime(startTimeStr);
    setFormDuration(block.durationMinutes);
    setFormPriority(block.priority);
    setFormCategory(block.category);
    setFormLinkedTaskId(linkedTaskId);
    setFormLinkedSubtaskId(linkedSubtaskId);
    setFormAimId(aimId);
    setInitialBlockSnapshot(
      buildBlockSnapshot({
        title: block.title,
        notes: block.notes,
        dayKey: block.dayKey,
        startTime: startTimeStr,
        duration: block.durationMinutes,
        priority: block.priority,
        category: block.category,
        linkedTaskId,
        linkedSubtaskId,
        aimId,
      }),
    );
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSaveBlock(e: FormEvent) {
    e.preventDefault();
    if (!formTitle.trim() || isSaving) return;

    const conflict = findOverlappingTimeBlock(
      formDayKey,
      parsedStartMinute,
      parsedDuration,
      blocks,
      editingBlock?.id,
    );
    if (conflict) {
      setFormError(
        `Cannot overlap "${conflict.title}" (${formatRange(
          conflict.startMinuteOfDay,
          conflict.durationMinutes,
        )}).`,
      );
      return;
    }

    setFormError(null);
    setIsSaving(true);
    const payload: TimeBlockInput = {
      title: formTitle.trim(),
      notes: formNotes,
      dayKey: formDayKey,
      startMinuteOfDay: parsedStartMinute,
      durationMinutes: parsedDuration,
      priority: formPriority,
      category: formCategory,
      linkedTaskId: formLinkedTaskId || null,
      linkedSubtaskId: formLinkedTaskId && formLinkedSubtaskId ? formLinkedSubtaskId : null,
      aimId: formAimId || null,
    };
    try {
      if (editingBlock) {
        await onUpdateBlock(editingBlock.id, {
          ...payload,
          completed: editingBlock.completed,
        });
      } else {
        await onCreateBlock(payload);
      }
      setModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  }

  function scrollElementSmoothly(el: HTMLElement) {
    let parent: HTMLElement | null = el.parentElement;
    let scrollContainer: HTMLElement | null = null;
    while (parent) {
      const style = window.getComputedStyle(parent);
      const isScrollableY =
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        parent.scrollHeight > parent.clientHeight;
      if (isScrollableY) {
        scrollContainer = parent;
        break;
      }
      parent = parent.parentElement;
    }

    if (scrollContainer) {
      const containerRect = scrollContainer.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const rawTop = scrollContainer.scrollTop + (elRect.top - containerRect.top) - 20;
      const maxTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
      const clampedTop = Math.max(0, Math.min(maxTop, rawTop));
      scrollContainer.scrollTo({ top: clampedTop, behavior: 'smooth' });
    } else {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function handleJumpHour(targetMinute: number) {
    setActiveJumpMinute(targetMinute);

    const targetEntry = findTimelineEntryForMinute(timelineEntries, targetMinute);
    if (!targetEntry) return;

    setHighlightedEntryKey(targetEntry.key);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedEntryKey(null);
    }, 2000);

    window.requestAnimationFrame(() => {
      const el =
        slotElementsRef.current.get(targetEntry.key) ??
        document.querySelector<HTMLDivElement>(`[data-slot-key="${CSS.escape(targetEntry.key)}"]`);
      if (el) {
        scrollElementSmoothly(el);
      }
    });
  }

  const activeJumpEntry = useMemo(
    () =>
      activeJumpMinute !== null
        ? findTimelineEntryForMinute(timelineEntries, activeJumpMinute)
        : null,
    [timelineEntries, activeJumpMinute],
  );

  const activeJumpOutsideWindow =
    activeJumpMinute !== null &&
    (activeJumpMinute < effectiveStart || activeJumpMinute >= effectiveEnd);

  const activePopoverBlock = activePopover
    ? blocks.find((b) => b.id === activePopover.blockId) ?? null
    : null;
  const activePopoverTask = activePopoverBlock?.linkedTaskId
    ? taskMap[activePopoverBlock.linkedTaskId]
    : undefined;
  const activePopoverSubtask =
    activePopoverBlock?.linkedSubtaskId && activePopoverTask
      ? (activePopoverTask.subtasks ?? []).find(
          (s) => s.id === activePopoverBlock.linkedSubtaskId,
        )
      : undefined;
  const activePopoverAimId =
    activePopoverBlock?.aimId ?? activePopoverTask?.aimId ?? null;
  const activePopoverAim = activePopoverAimId ? aimMap[activePopoverAimId] : undefined;

  function openBlockPopover(blockId: string, anchorEl: HTMLElement) {
    setActivePopover((prev) =>
      prev?.blockId === blockId ? null : { blockId, anchorEl },
    );
  }

  function renderBlockCard(
    block: TimeBlockItem,
    options?: {
      visibleStart?: number;
      visibleEnd?: number;
      isCarryOver?: boolean;
      overlapsPrevious?: boolean;
    },
  ) {
    const pStyle = PRIORITY_STYLE[block.priority];
    const linkedTask = block.linkedTaskId ? taskMap[block.linkedTaskId] : undefined;
    const linkedSubtask =
      block.linkedSubtaskId && linkedTask
        ? (linkedTask.subtasks ?? []).find((s) => s.id === block.linkedSubtaskId)
        : undefined;
    const resolvedAimId = block.aimId ?? linkedTask?.aimId ?? null;
    const linkedAim = resolvedAimId ? aimMap[resolvedAimId] : undefined;
    const isPopoverOpen = activePopover?.blockId === block.id;
    const subProgress = linkedTask ? getSubtaskProgress(linkedTask) : { done: 0, total: 0 };
    const blockLockedBySubtasks = Boolean(
      linkedTask && !block.completed && hasIncompleteSubtasks(linkedTask),
    );

    const spanMinutes =
      options?.visibleStart !== undefined && options?.visibleEnd !== undefined
        ? Math.max(CADENCE_LIMITS.DURATION_MIN, options.visibleEnd - options.visibleStart)
        : block.durationMinutes;

    const minCardHeight = Math.min(200, Math.max(78, Math.round(spanMinutes * 1.15)));

    return (
      <div
        key={block.id}
        style={{ minHeight: `${minCardHeight}px` }}
        onClick={(e) => openBlockPopover(block.id, e.currentTarget)}
        onDoubleClick={() => {
          setActivePopover(null);
          if (linkedTask && linkedSubtask && onOpenSubtaskEditor) {
            onOpenSubtaskEditor(linkedTask, linkedSubtask);
          } else if (linkedTask) {
            onOpenTaskEditor(linkedTask);
          } else {
            openEditBlockModal(block);
          }
        }}
        title={
          linkedSubtask
            ? 'Single-tap to view list · Double-tap to edit subtask'
            : linkedTask
              ? 'Single-tap to open subtask list · Double-tap to edit task'
              : 'Single-tap to view block list · Double-tap to edit time block'
        }
        className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 transition-colors select-none cursor-pointer ${
          pStyle.border
        } ${pStyle.bg} ${isPopoverOpen ? 'ring-1 ring-[#4772FA]/55' : ''}`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (blockLockedBySubtasks) {
                  const cardEl = e.currentTarget.closest('[title]') as HTMLElement | null;
                  if (cardEl) openBlockPopover(block.id, cardEl);
                }
                onToggleBlockCompleted(block);
              }}
              onDoubleClick={(e) => e.stopPropagation()}
              title={
                blockLockedBySubtasks
                  ? `Complete all subtasks first (${subProgress.done}/${subProgress.total} done)`
                  : `Toggle "${block.title}" completed`
              }
              aria-label={`Toggle "${block.title}" completed`}
              className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                block.completed
                  ? 'bg-[#149E73] border-[#149E73] text-white'
                  : blockLockedBySubtasks
                    ? 'bg-[#F6F7FB] dark:bg-[#181B22] border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                    : 'bg-white dark:bg-[#1C2029] border-[#D5DCE6] dark:border-[#343A48]'
              }`}
            >
              {block.completed ? (
                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              ) : blockLockedBySubtasks ? (
                <Lock className="w-3 h-3" />
              ) : null}
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p
                  className={`text-sm font-semibold break-words ${
                    block.completed
                      ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                      : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                  }`}
                >
                  {block.title}
                </p>
                {options?.isCarryOver && (
                  <span className="text-[11px] font-medium text-[#D97706] dark:text-[#FBBF24]">
                    Continues from previous day
                  </span>
                )}
                {options?.overlapsPrevious && (
                  <span className="text-[11px] font-medium text-[#E13B44] dark:text-[#FF6B72]">
                    Overlap detected
                  </span>
                )}
              </div>

              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                <span className="font-mono tabular-nums font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                  {formatRange(block.startMinuteOfDay, block.durationMinutes)}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatDurationShort(block.durationMinutes)}
                </span>
                <span aria-hidden="true">·</span>
                <span className={`font-medium ${pStyle.text}`}>{block.priority}</span>
                <span aria-hidden="true">·</span>
                <span>{block.category}</span>
                {linkedAim && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#149E73] dark:text-[#34D399] font-medium">
                      <Target className="w-3 h-3" />
                      <span className="truncate max-w-[160px]">{linkedAim.title}</span>
                    </span>
                  </>
                )}
                {linkedTask && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] font-medium">
                      <Link2 className="w-3 h-3" />
                      <span className="truncate max-w-[180px]">
                        {linkedSubtask
                          ? `${linkedSubtask.title} (${linkedTask.title})`
                          : linkedTask.title}
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
                      <CheckSquare className="w-3 h-3 text-[#149E73]" />
                      <span>
                        {subProgress.total > 0
                          ? `${subProgress.done}/${subProgress.total} subtasks`
                          : 'Subtasks'}
                      </span>
                    </span>
                  </>
                )}
              </div>

              {block.notes && !linkedTask && (
                <p className="mt-1.5 text-xs text-[#5E6678] dark:text-[#A2ABB9] whitespace-pre-wrap">
                  {block.notes}
                </p>
              )}
              {!isPopoverOpen && (
                <p className="mt-1.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                  {linkedTask
                    ? 'Tap to view subtask list · Double-tap to edit task'
                    : 'Tap to view block list · Double-tap to edit block'}
                </p>
              )}
            </div>
          </div>

          <div
            className="flex items-center gap-1 shrink-0"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => openEditBlockModal(block)}
              aria-label={`Edit "${block.title}"`}
              title="Edit block schedule"
              className="p-1.5 rounded-lg text-[#5E6678] hover:bg-white/70 dark:hover:bg-[#232732] cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteBlock(block)}
              aria-label={`Delete "${block.title}"`}
              className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] hover:bg-white/70 dark:hover:bg-[#232732] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Top Controls: Day Stepper + Settings + New Block */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeDayKey(shiftDayKey(selectedDayKey, -1))}
            aria-label="Previous day"
            className="w-9 h-9 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] flex items-center justify-center text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onChangeDayKey(getTodayDayKey())}
            className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] whitespace-nowrap cursor-pointer"
          >
            {formatDayChipLabel(selectedDayKey)}
          </button>

          <button
            type="button"
            onClick={() => onChangeDayKey(shiftDayKey(selectedDayKey, 1))}
            aria-label="Next day"
            className="w-9 h-9 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] flex items-center justify-center text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCustomSlotMinutes(String(slotMinutes));
              setSettingsOpen(true);
            }}
            aria-label="Time blocking settings"
            title="Slot size, default start & planning window"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#4772FA]" />
            <span>Defaults</span>
          </button>

          <button
            type="button"
            onClick={() => openNewBlockModal(defaultStartMinute)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New block</span>
          </button>
        </div>
      </div>

      {/* Block Size Selector & Jump Bar */}
      <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] mr-1">
            Block size:
          </span>
          {BLOCK_SIZE_PRESETS.map((preset) => {
            const active = slotMinutes === preset.minutes;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() =>
                  onUpdateTimeBlockSettings({ timeBlockSlotMinutes: preset.minutes })
                }
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#DDF5EC] dark:bg-[#113F31] text-[#0A4D38] dark:text-[#C5F7E3] border border-[#149E73]/30'
                    : 'bg-[#F6F7FB] dark:bg-[#181B22] text-[#1A1D24] dark:text-[#F2F4F8] border border-[#D5DCE6] dark:border-[#343A48] hover:bg-[#EDF0F7] dark:hover:bg-[#232732]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
          {(effectiveStart !== 0 || effectiveEnd !== 1440) && (
            <span className="ml-auto text-[11px] font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
              Window {formatMinuteOfDay(effectiveStart)} -{' '}
              {effectiveEnd >= 1440 ? '12:00 AM' : formatMinuteOfDay(effectiveEnd)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E7ECF3] dark:border-[#272C38]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] mr-1">
              Jump:
            </span>
            {JUMP_HOURS.map((jh) => {
              const isActiveJump = activeJumpMinute === jh.minute;
              return (
                <button
                  key={jh.label}
                  type="button"
                  onClick={() => handleJumpHour(jh.minute)}
                  className={`px-3 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActiveJump
                      ? 'border-[#4772FA] bg-[#4772FA] text-white dark:bg-[#6C92FF] dark:border-[#6C92FF] dark:text-[#0B2066]'
                      : 'border-[#D5DCE6] dark:border-[#343A48] bg-[#EDF0F7] dark:bg-[#232732] hover:border-[#4772FA] hover:bg-[#E5E9F2] dark:hover:bg-[#2C3140] text-[#1A1D24] dark:text-[#F2F4F8]'
                  }`}
                >
                  {jh.label}
                </button>
              );
            })}
          </div>

          {activeJumpMinute !== null && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {activeJumpOutsideWindow ? (
                <>
                  <span className="text-[#D97706] dark:text-[#FBBF24]">
                    {formatMinuteOfDay(activeJumpMinute)} is outside your window
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateTimeBlockSettings({
                        timeBlockDayStartMinute: 0,
                        timeBlockDayEndMinute: 1440,
                      });
                    }}
                    className="px-2.5 py-1 rounded-lg border border-[#4772FA]/40 bg-[#E7EEFF] dark:bg-[#1E3272] text-[#153494] dark:text-[#DCE6FF] font-medium whitespace-nowrap cursor-pointer"
                  >
                    Show full 24h
                  </button>
                </>
              ) : activeJumpEntry?.kind === 'gap' ? (
                <button
                  type="button"
                  onClick={() => {
                    const remainingInGap = Math.max(
                      CADENCE_LIMITS.DURATION_MIN,
                      activeJumpEntry.endMinute - activeJumpMinute,
                    );
                    openNewBlockModal(
                      activeJumpMinute,
                      Math.min(slotMinutes, remainingInGap),
                    );
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#149E73]/40 bg-[#DDF5EC]/60 dark:bg-[#0D4D3A]/60 text-[#0A4D38] dark:text-[#C4FAEA] font-medium whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>Block at {formatMinuteOfDay(activeJumpMinute)}</span>
                </button>
              ) : activeJumpEntry?.kind === 'block' ? (
                <span className="text-[#5E6678] dark:text-[#A2ABB9] truncate max-w-[220px]">
                  At {formatMinuteOfDay(activeJumpMinute)}: {activeJumpEntry.block.title}
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Blocks scheduled outside current planning window */}
      {outsideWindowBlocks.length > 0 && (
        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-4 space-y-2.5">
          <p className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
            Outside active planning window ({outsideWindowBlocks.length})
          </p>
          <div className="space-y-2">{outsideWindowBlocks.map((b) => renderBlockCard(b))}</div>
        </div>
      )}

      {/* Continuous Full-Duration Timeline with Remaining Free Gaps */}
      <div className="space-y-2.5 pb-6">
        {timelineEntries.map((entry) => {
          const entryStart = entry.kind === 'gap' ? entry.startMinute : entry.visibleStart;
          const entryEnd = entry.kind === 'gap' ? entry.endMinute : entry.visibleEnd;
          const isHighlighted = highlightedEntryKey === entry.key;
          const railLabel =
            entry.kind === 'gap'
              ? formatIntervalRange(entry.startMinute, entry.endMinute)
              : formatRange(entry.block.startMinuteOfDay, entry.block.durationMinutes);

          return (
            <div
              key={entry.key}
              data-slot-key={entry.key}
              data-start-minute={entryStart}
              data-end-minute={entryEnd}
              ref={(el) => {
                if (el) {
                  slotElementsRef.current.set(entry.key, el);
                } else {
                  slotElementsRef.current.delete(entry.key);
                }
              }}
              className={`flex flex-col sm:flex-row sm:items-stretch gap-2 sm:gap-4 rounded-2xl transition-shadow ${
                isHighlighted ? 'ring-2 ring-[#4772FA] dark:ring-[#6C92FF] ring-offset-2 ring-offset-[#F6F7FB] dark:ring-offset-[#121419]' : ''
              }`}
            >
              <div className="sm:w-40 shrink-0 sm:pt-3 sm:text-right">
                <span
                  className={`text-xs font-mono tabular-nums whitespace-nowrap ${
                    isHighlighted
                      ? 'font-semibold text-[#4772FA] dark:text-[#6C92FF]'
                      : 'text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  {railLabel}
                </span>
              </div>

              <div className="flex-1 min-w-0">
                {entry.kind === 'gap' ? (
                  <button
                    type="button"
                    onClick={() => openNewBlockModal(entry.startMinute, entry.durationMinutes)}
                    className={`w-full px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-xs transition-colors cursor-pointer ${
                      entry.isPartialGap
                        ? 'bg-[#DDF5EC]/45 dark:bg-[#0D4D3A]/25 border-dashed border-[#149E73]/40 hover:border-[#149E73] text-[#0A4D38] dark:text-[#C4FAEA]'
                        : 'bg-[#EDF0F7] dark:bg-[#181B22] border-transparent hover:bg-[#E5E9F2] dark:hover:bg-[#232732] hover:border-[#D5DCE6] dark:hover:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9]'
                    }`}
                  >
                    <span className="truncate font-medium">
                      {entry.isPartialGap
                        ? `Free ${formatDurationShort(entry.durationMinutes)} gap`
                        : `Open ${formatDurationShort(entry.durationMinutes)} slot`}
                    </span>
                    <span className="inline-flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-[11px] opacity-80 hidden md:inline">
                        {formatIntervalRange(entry.startMinute, entry.endMinute)}
                      </span>
                      <Plus className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF]" />
                    </span>
                  </button>
                ) : (
                  renderBlockCard(entry.block, {
                    visibleStart: entry.visibleStart,
                    visibleEnd: entry.visibleEnd,
                    isCarryOver: entry.isCarryOver,
                    overlapsPrevious: entry.overlapsPrevious,
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Time Block Settings Modal */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Time Block Settings"
          onMouseDown={settingsDismissGuard.handleBackdropMouseDown}
          onClick={settingsDismissGuard.handleBackdropClick}
          className="fixed inset-0 z-50 bg-[#1A1D24]/35 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <div>
                <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  Time Blocking Defaults
                </h2>
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  Slot size, default start time, and visible planning window
                </p>
              </div>
              <button
                type="button"
                onClick={settingsDismissGuard.handleRequestClose}
                aria-label="Close time blocking defaults"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Default Block Duration
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {BLOCK_SIZE_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        onUpdateTimeBlockSettings({ timeBlockSlotMinutes: p.minutes });
                        setCustomSlotMinutes(String(p.minutes));
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                        slotMinutes === p.minutes
                          ? 'bg-[#4772FA] text-white'
                          : 'bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] text-[#1A1D24] dark:text-[#F2F4F8]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="number"
                    min={5}
                    max={1440}
                    value={customSlotMinutes}
                    onChange={(e) => setCustomSlotMinutes(e.target.value)}
                    className="w-28 text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = Math.max(5, Math.min(1440, Number(customSlotMinutes) || 30));
                      setCustomSlotMinutes(String(val));
                      onUpdateTimeBlockSettings({ timeBlockSlotMinutes: val });
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                  >
                    Apply custom (min)
                  </button>
                </div>
              </div>

              <label className="flex items-center justify-between bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-4 py-2.5 text-xs">
                <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                  Default start time for &quot;New block&quot;
                </span>
                <input
                  type="time"
                  value={minuteToTimeInput(defaultStartMinute)}
                  onChange={(e) =>
                    onUpdateTimeBlockSettings({
                      timeBlockDefaultStartMinute: timeInputToMinute(e.target.value),
                    })
                  }
                  className="font-mono tabular-nums bg-transparent text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </label>

              <div className="space-y-2">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Day Planning Window
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {WINDOW_PRESETS.map((wp) => {
                    const active =
                      dayStartMinute === wp.start && dayEndMinute === wp.end;
                    return (
                      <button
                        key={wp.label}
                        type="button"
                        onClick={() =>
                          onUpdateTimeBlockSettings({
                            timeBlockDayStartMinute: wp.start,
                            timeBlockDayEndMinute: wp.end,
                          })
                        }
                        className={`px-3 py-2 rounded-xl text-xs font-medium text-left cursor-pointer ${
                          active
                            ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA] border border-[#149E73]/40'
                            : 'bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] text-[#1A1D24] dark:text-[#F2F4F8]'
                        }`}
                      >
                        {wp.label}
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="flex items-center justify-between bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-xs">
                    <span className="text-[#5E6678] dark:text-[#A2ABB9]">Start</span>
                    <input
                      type="time"
                      value={minuteToTimeInput(effectiveStart)}
                      onChange={(e) => {
                        const m = timeInputToMinute(e.target.value);
                        onUpdateTimeBlockSettings({
                          timeBlockDayStartMinute: Math.min(m, effectiveEnd - 30),
                        });
                      }}
                      className="font-mono tabular-nums bg-transparent text-[#1A1D24] dark:text-[#F2F4F8]"
                    />
                  </label>
                  <label className="flex items-center justify-between bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2 text-xs">
                    <span className="text-[#5E6678] dark:text-[#A2ABB9]">End</span>
                    <input
                      type="time"
                      value={minuteToTimeInput(effectiveEnd === 1440 ? 1439 : effectiveEnd)}
                      onChange={(e) => {
                        const m = timeInputToMinute(e.target.value);
                        const nextEnd = m <= 0 ? 1440 : Math.max(effectiveStart + 30, m);
                        onUpdateTimeBlockSettings({
                          timeBlockDayEndMinute: nextEnd,
                        });
                      }}
                      className="font-mono tabular-nums bg-transparent text-[#1A1D24] dark:text-[#F2F4F8]"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="pt-2 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  onResetTimeBlockSettings();
                  setCustomSlotMinutes('60');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset defaults</span>
              </button>
              <button
                type="button"
                onClick={settingsDismissGuard.handleRequestClose}
                className="px-4 py-2 rounded-xl bg-[#4772FA] text-white text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>

          <DiscardConfirmDialog
            open={settingsDismissGuard.isConfirmOpen}
            title="Discard unapplied duration?"
            message="You typed a custom block duration without applying it. Closing now will discard it."
            onCancel={settingsDismissGuard.cancelClose}
            onConfirm={settingsDismissGuard.confirmDiscard}
          />
        </div>
      )}

      {/* Time Block Editor Modal with Overlap Guard */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingBlock ? 'Edit Time Block' : 'New Time Block'}
          onMouseDown={blockDismissGuard.handleBackdropMouseDown}
          onClick={blockDismissGuard.handleBackdropClick}
          className="fixed inset-0 z-50 bg-[#1A1D24]/35 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <div>
                <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  {editingBlock ? 'Edit Time Block' : 'Create Time Block'}
                </h2>
                <p className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                  {formatRange(parsedStartMinute, parsedDuration)} ({formatDurationShort(parsedDuration)})
                </p>
              </div>
              <button
                type="button"
                onClick={blockDismissGuard.handleRequestClose}
                aria-label="Close time block editor"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBlock} className="space-y-4">
              {(overlappingBlock || formError) && (
                <div className="rounded-xl border border-[#E13B44]/50 bg-[#FDE8E9]/70 dark:bg-[#561B21]/50 p-3.5 space-y-2.5 text-xs">
                  <div className="flex items-start gap-2 text-[#9B1C24] dark:text-[#FFB3B7]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">Time overlap not allowed</p>
                      <p className="mt-0.5">
                        {overlappingBlock
                          ? `Overlaps with "${overlappingBlock.title}" (${formatRange(
                              overlappingBlock.startMinuteOfDay,
                              overlappingBlock.durationMinutes,
                            )}).`
                          : formError}
                      </p>
                    </div>
                  </div>
                  {(maxFitDurationAtStart !== null || suggestedFreeSlot !== null) && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {maxFitDurationAtStart !== null && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormDuration(maxFitDurationAtStart);
                            setFormError(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] text-[#1A1D24] dark:text-[#F2F4F8] font-medium whitespace-nowrap cursor-pointer"
                        >
                          Shorten to {formatDurationShort(maxFitDurationAtStart)}
                        </button>
                      )}
                      {suggestedFreeSlot && (
                        <button
                          type="button"
                          onClick={() => {
                            setFormStartTime(minuteToTimeInput(suggestedFreeSlot.startMinute));
                            setFormDuration(suggestedFreeSlot.durationMinutes);
                            setFormError(null);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-[#4772FA] text-white font-medium whitespace-nowrap cursor-pointer"
                        >
                          Move to open{' '}
                          {formatRange(
                            suggestedFreeSlot.startMinute,
                            suggestedFreeSlot.durationMinutes,
                          )}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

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
                  placeholder="Deep work sprint"
                  className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Date
                  </span>
                  <input
                    type="date"
                    required
                    value={formDayKey}
                    onChange={(e) => setFormDayKey(e.target.value)}
                    className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Start Time
                  </span>
                  <input
                    type="time"
                    required
                    value={formStartTime}
                    onChange={(e) => setFormStartTime(e.target.value)}
                    className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Duration (min)
                  </span>
                  <input
                    type="number"
                    min={CADENCE_LIMITS.DURATION_MIN}
                    max={CADENCE_LIMITS.DURATION_MAX}
                    step={5}
                    value={formDuration}
                    onChange={(e) => setFormDuration(Number(e.target.value))}
                    className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Priority
                  </span>
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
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
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    {PRESET_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Link to Task (optional)
                </span>
                <select
                  value={formLinkedTaskId}
                  onChange={(e) => {
                    const nextTaskId = e.target.value;
                    setFormLinkedTaskId(nextTaskId);
                    setFormLinkedSubtaskId('');
                    if (nextTaskId && taskMap[nextTaskId]?.aimId) {
                      setFormAimId(taskMap[nextTaskId].aimId ?? '');
                    }
                  }}
                  className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                >
                  <option value="">No linked task</option>
                  {tasks
                    .filter((t) => !t.completed || t.id === formLinkedTaskId)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                </select>
              </label>

              {formLinkedTaskId && (taskMap[formLinkedTaskId]?.subtasks ?? []).length > 0 && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Link to Subtask (optional)
                  </span>
                  <select
                    value={formLinkedSubtaskId}
                    onChange={(e) => setFormLinkedSubtaskId(e.target.value)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    <option value="">Whole task</option>
                    {(taskMap[formLinkedTaskId]?.subtasks ?? []).map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {aims.length > 0 && (
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Link to Aim / Long-Term Goal (optional)
                  </span>
                  <select
                    value={formAimId}
                    onChange={(e) => setFormAimId(e.target.value)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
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

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Notes</span>
                <textarea
                  rows={3}
                  autoCapitalize="sentences"
                  value={formNotes}
                  maxLength={CADENCE_LIMITS.NOTES_MAX}
                  onChange={(e) => setFormNotes(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Session focus..."
                  className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </label>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={blockDismissGuard.handleRequestClose}
                  className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!formTitle.trim() || isSaving || Boolean(overlappingBlock)}
                  className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                >
                  {isSaving ? 'Saving...' : editingBlock ? 'Save Changes' : 'Create Block'}
                </button>
              </div>
            </form>
          </div>

          <DiscardConfirmDialog
            open={blockDismissGuard.isConfirmOpen}
            onCancel={blockDismissGuard.cancelClose}
            onConfirm={blockDismissGuard.confirmDiscard}
          />
        </div>
      )}

      {/* Viewport-Aware Aligned Block List Popover */}
      <TimeBlockPopover
        anchorEl={activePopover?.anchorEl ?? null}
        block={activePopoverBlock}
        linkedTask={activePopoverTask}
        linkedSubtask={activePopoverSubtask}
        linkedAim={activePopoverAim}
        onClose={() => setActivePopover(null)}
        onToggleBlockCompleted={onToggleBlockCompleted}
        onUpdateBlock={onUpdateBlock}
        onDeleteBlock={onDeleteBlock}
        onEditBlock={openEditBlockModal}
        onToggleTask={onToggleTask}
        onToggleSubtask={onToggleSubtask}
        onAddSubtask={onAddSubtask}
        onDeleteSubtask={onDeleteSubtask}
        onReorderSubtasks={onReorderSubtasks}
        onOpenTaskEditor={onOpenTaskEditor}
        onOpenSubtaskEditor={onOpenSubtaskEditor}
      />
    </div>
  );
}
