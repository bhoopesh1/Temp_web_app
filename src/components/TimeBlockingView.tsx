import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Combine,
  Link2,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatDayChipLabel,
  formatDurationShort,
  formatMinuteOfDay,
  formatNotesForTimeBlock,
  formatRange,
  getTodayDayKey,
  shiftDayKey,
} from '../lib/cadenceLogic';
import {
  BLOCK_SIZE_PRESETS,
  CADENCE_LIMITS,
  JUMP_HOURS,
  PRESET_CATEGORIES,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import type { TimeBlockInput } from '../lib/cadenceFirestore';

interface TimeBlockingViewProps {
  blocks: TimeBlockItem[];
  tasks: TaskItem[];
  selectedDayKey: string;
  onChangeDayKey: (dayKey: string) => void;
  prefillTask: TaskItem | null;
  onClearPrefillTask: () => void;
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
  onCombineTwoBlocks: (first: TimeBlockItem, second: TimeBlockItem) => Promise<void>;
  onDeleteBlock: (block: TimeBlockItem) => void;
}

const PRIORITY_STYLE: Record<TaskPriority, { text: string; border: string; bg: string }> = {
  HIGH: {
    text: 'text-[#E13B44] dark:text-[#FF6B72]',
    border: 'border-[#E13B44]/40 dark:border-[#FF6B72]/40',
    bg: 'bg-[#FDE8E9]/50 dark:bg-[#561B21]/40',
  },
  MEDIUM: {
    text: 'text-[#D97706] dark:text-[#FBBF24]',
    border: 'border-[#D97706]/40 dark:border-[#FBBF24]/40',
    bg: 'bg-[#FEF3C7]/50 dark:bg-[#4B3309]/40',
  },
  LOW: {
    text: 'text-[#4772FA] dark:text-[#6C92FF]',
    border: 'border-[#4772FA]/40 dark:border-[#6C92FF]/40',
    bg: 'bg-[#E7EEFF]/60 dark:bg-[#1D316C]/40',
  },
};

const WINDOW_PRESETS = [
  { label: 'Full 24h', start: 0, end: 1440 },
  { label: '6 AM – 10 PM', start: 360, end: 1320 },
  { label: '8 AM – 6 PM', start: 480, end: 1080 },
  { label: '9 AM – 5 PM', start: 540, end: 1020 },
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
  selectedDayKey,
  onChangeDayKey,
  prefillTask,
  onClearPrefillTask,
  slotMinutes,
  defaultStartMinute,
  dayStartMinute,
  dayEndMinute,
  onUpdateTimeBlockSettings,
  onResetTimeBlockSettings,
  onCreateBlock,
  onUpdateBlock,
  onToggleBlockCompleted,
  onCombineTwoBlocks,
  onDeleteBlock,
}: TimeBlockingViewProps) {
  const [combineMode, setCombineMode] = useState(false);
  const [combineIds, setCombineIds] = useState<string[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [customSlotMinutes, setCustomSlotMinutes] = useState(String(slotMinutes));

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
  const [isSaving, setIsSaving] = useState(false);

  const slotRefs = useRef<Record<number, HTMLDivElement | null>>({});

  // Sync when triggered from Tasks/Dashboard "Block Time"
  useEffect(() => {
    if (!prefillTask) return;
    setModalOpen(true);
    setEditingBlock(null);
    setFormTitle(prefillTask.title);
    setFormNotes(formatNotesForTimeBlock(prefillTask));
    setFormDayKey(selectedDayKey);
    setFormStartTime(minuteToTimeInput(defaultStartMinute));
    setFormDuration(Math.max(5, Math.min(2880, slotMinutes)));
    setFormPriority(prefillTask.priority);
    setFormCategory(prefillTask.category);
    setFormLinkedTaskId(prefillTask.id);
    onClearPrefillTask();
  }, [prefillTask, selectedDayKey, defaultStartMinute, slotMinutes, onClearPrefillTask]);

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

  const currentSizeLabel =
    BLOCK_SIZE_PRESETS.find((p) => p.minutes === slotMinutes)?.label ??
    formatDurationShort(slotMinutes);

  const effectiveStart = Math.max(0, Math.min(1435, dayStartMinute));
  const effectiveEnd = Math.max(effectiveStart + 5, Math.min(1440, dayEndMinute));

  const slots = useMemo(() => {
    const list: number[] = [];
    const step = Math.max(5, Math.min(1440, slotMinutes));
    for (let m = effectiveStart; m < effectiveEnd; m += step) {
      list.push(m);
    }
    return list.length > 0 ? list : [effectiveStart];
  }, [slotMinutes, effectiveStart, effectiveEnd]);

  const outsideWindowBlocks = useMemo(
    () =>
      dayBlocks.filter(
        (b) => b.startMinuteOfDay < effectiveStart || b.startMinuteOfDay >= effectiveEnd,
      ),
    [dayBlocks, effectiveStart, effectiveEnd],
  );

  function openNewBlockModal(startMinute = defaultStartMinute) {
    setEditingBlock(null);
    setFormTitle('');
    setFormNotes('');
    setFormDayKey(selectedDayKey);
    setFormStartTime(minuteToTimeInput(startMinute));
    setFormDuration(Math.max(5, Math.min(2880, slotMinutes)));
    setFormPriority('MEDIUM');
    setFormCategory('Focus');
    setFormLinkedTaskId('');
    setModalOpen(true);
  }

  function openEditBlockModal(block: TimeBlockItem) {
    setEditingBlock(block);
    setFormTitle(block.title);
    setFormNotes(block.notes);
    setFormDayKey(block.dayKey);
    setFormStartTime(minuteToTimeInput(block.startMinuteOfDay));
    setFormDuration(block.durationMinutes);
    setFormPriority(block.priority);
    setFormCategory(block.category);
    setFormLinkedTaskId(block.linkedTaskId ?? '');
    setModalOpen(true);
  }

  async function handleSaveBlock(e: FormEvent) {
    e.preventDefault();
    if (!formTitle.trim() || isSaving) return;
    setIsSaving(true);
    const payload: TimeBlockInput = {
      title: formTitle.trim(),
      notes: formNotes,
      dayKey: formDayKey,
      startMinuteOfDay: timeInputToMinute(formStartTime),
      durationMinutes: Math.max(
        CADENCE_LIMITS.DURATION_MIN,
        Math.min(CADENCE_LIMITS.DURATION_MAX, Number(formDuration) || 30),
      ),
      priority: formPriority,
      category: formCategory,
      linkedTaskId: formLinkedTaskId || null,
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

  function handleJumpHour(targetMinute: number) {
    const step = Math.max(5, slotMinutes);
    const nearestSlot =
      effectiveStart + Math.max(0, Math.floor((targetMinute - effectiveStart) / step)) * step;
    const el = slotRefs.current[nearestSlot] ?? slotRefs.current[slots[0]];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function toggleCombineSelect(blockId: string) {
    setCombineIds((prev) => {
      if (prev.includes(blockId)) return prev.filter((id) => id !== blockId);
      if (prev.length >= 2) return [prev[1], blockId];
      return [...prev, blockId];
    });
  }

  async function handleCombineSelected() {
    if (combineIds.length !== 2) return;
    const first = dayBlocks.find((b) => b.id === combineIds[0]);
    const second = dayBlocks.find((b) => b.id === combineIds[1]);
    if (!first || !second) return;
    await onCombineTwoBlocks(first, second);
    setCombineIds([]);
    setCombineMode(false);
  }

  function renderBlockCard(block: TimeBlockItem) {
    const pStyle = PRIORITY_STYLE[block.priority];
    const isCombineSelected = combineIds.includes(block.id);
    const linkedTask = block.linkedTaskId ? taskMap[block.linkedTaskId] : undefined;

    return (
      <div
        key={block.id}
        className={`rounded-2xl border p-4 flex items-start justify-between gap-4 transition-colors ${
          isCombineSelected
            ? 'border-[#4772FA] ring-2 ring-[#4772FA]/25 bg-[#E7EEFF]/70 dark:bg-[#1E326E]/60'
            : `${pStyle.border} ${pStyle.bg}`
        }`}
      >
        <div className="flex items-start gap-3 min-w-0 flex-1">
          {combineMode ? (
            <input
              type="checkbox"
              checked={isCombineSelected}
              onChange={() => toggleCombineSelect(block.id)}
              aria-label={`Select "${block.title}" to combine`}
              className="mt-1 accent-[#4772FA] w-4 h-4 cursor-pointer"
            />
          ) : (
            <button
              type="button"
              onClick={() => onToggleBlockCompleted(block)}
              aria-label={`Toggle "${block.title}" completed`}
              className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                block.completed
                  ? 'bg-[#149E73] border-[#149E73] text-white'
                  : 'bg-white dark:bg-[#1C2029] border-[#D5DCE6] dark:border-[#343A48]'
              }`}
            >
              {block.completed && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
            </button>
          )}

          <div className="min-w-0 flex-1">
            <p
              className={`text-sm font-semibold break-words ${
                block.completed
                  ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
              }`}
            >
              {block.title}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
              <span className="font-mono tabular-nums">
                {formatRange(block.startMinuteOfDay, block.durationMinutes)}
              </span>
              <span aria-hidden="true">·</span>
              <span className={`font-medium ${pStyle.text}`}>{block.priority}</span>
              <span aria-hidden="true">·</span>
              <span>{block.category}</span>
              {linkedTask && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Link2 className="w-3 h-3" />
                    <span className="truncate max-w-[160px]">{linkedTask.title}</span>
                  </span>
                </>
              )}
            </div>
            {block.notes && (
              <p className="mt-1.5 text-xs text-[#5E6678] dark:text-[#A2ABB9] whitespace-pre-wrap">
                {block.notes}
              </p>
            )}
          </div>
        </div>

        {!combineMode && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => openEditBlockModal(block)}
              aria-label={`Edit "${block.title}"`}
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
        )}
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Top Controls: Day Stepper + Combine 2 + Settings + New Block */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCombineIds([]);
              onChangeDayKey(shiftDayKey(selectedDayKey, -1));
            }}
            aria-label="Previous day"
            className="w-9 h-9 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] flex items-center justify-center text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setCombineIds([]);
              onChangeDayKey(getTodayDayKey());
            }}
            className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] whitespace-nowrap cursor-pointer"
          >
            {formatDayChipLabel(selectedDayKey)}
          </button>

          <button
            type="button"
            onClick={() => {
              setCombineIds([]);
              onChangeDayKey(shiftDayKey(selectedDayKey, 1));
            }}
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
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#4772FA]" />
            <span>Defaults</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCombineMode((prev) => !prev);
              setCombineIds([]);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              combineMode
                ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DDE6FF]'
                : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8]'
            }`}
          >
            <Combine className="w-3.5 h-3.5" />
            <span>{combineMode ? 'Cancel Combine' : 'Combine 2'}</span>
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
              Window {formatMinuteOfDay(effectiveStart)} –{' '}
              {effectiveEnd >= 1440 ? '12:00 AM' : formatMinuteOfDay(effectiveEnd)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#E7ECF3] dark:border-[#272C38]">
          <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] mr-1">
            Jump:
          </span>
          {JUMP_HOURS.map((jh) => (
            <button
              key={jh.label}
              type="button"
              onClick={() => handleJumpHour(jh.minute)}
              className="px-3 py-1 rounded-lg bg-[#EDF0F7] dark:bg-[#232732] hover:bg-[#E5E9F2] dark:hover:bg-[#2C3140] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
            >
              {jh.label}
            </button>
          ))}
        </div>
      </div>

      {/* Combine 2 Action Banner */}
      {combineMode && (
        <div className="bg-[#E7EEFF] dark:bg-[#1E326E] border border-[#4772FA]/30 rounded-2xl px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-[#153494] dark:text-[#DDE6FF]">
            Select 2 blocks below to combine their titles and duration ({combineIds.length}/2 selected).
          </span>
          <button
            type="button"
            disabled={combineIds.length !== 2}
            onClick={handleCombineSelected}
            className="px-4 py-1.5 rounded-lg bg-[#4772FA] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
          >
            Combine Selected
          </button>
        </div>
      )}

      {/* Empty Day Prompt Card */}
      {dayBlocks.length === 0 && (
        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl px-5 py-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              No time blocks yet
            </p>
            <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
              Tap any {currentSizeLabel} slot below to plan your day
            </p>
          </div>
          <button
            type="button"
            onClick={() => openNewBlockModal(defaultStartMinute)}
            className="px-4 py-2 rounded-full border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#181B22] hover:bg-[#F6F7FB] text-xs font-semibold text-[#4772FA] dark:text-[#6C92FF] whitespace-nowrap shrink-0 cursor-pointer"
          >
            + Add
          </button>
        </div>
      )}

      {/* Blocks scheduled outside current planning window */}
      {outsideWindowBlocks.length > 0 && (
        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-4 space-y-2.5">
          <p className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
            Outside active planning window ({outsideWindowBlocks.length})
          </p>
          <div className="space-y-2">{outsideWindowBlocks.map(renderBlockCard)}</div>
        </div>
      )}

      {/* Timeline Slots */}
      <div className="space-y-2.5 pb-6">
        {slots.map((slotStart) => {
          const slotEnd = slotStart + slotMinutes;
          const slotBlocks = dayBlocks.filter(
            (b) => b.startMinuteOfDay >= slotStart && b.startMinuteOfDay < slotEnd,
          );

          return (
            <div
              key={slotStart}
              ref={(el) => {
                slotRefs.current[slotStart] = el;
              }}
              className="flex items-stretch gap-4"
            >
              <div className="w-20 shrink-0 pt-3 text-right">
                <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  {formatMinuteOfDay(slotStart)}
                </span>
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                {slotBlocks.map(renderBlockCard)}

                {slotBlocks.length === 0 && (
                  <button
                    type="button"
                    onClick={() => openNewBlockModal(slotStart)}
                    className="w-full px-4 py-3 rounded-2xl bg-[#EDF0F7] dark:bg-[#181B22] hover:bg-[#E5E9F2] dark:hover:bg-[#232732] border border-transparent hover:border-[#D5DCE6] dark:hover:border-[#343A48] flex items-center justify-between text-xs text-[#5E6678] dark:text-[#A2ABB9] transition-colors cursor-pointer"
                  >
                    <span>Open {currentSizeLabel} slot</span>
                    <Plus className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF]" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Time Block Settings Modal (mirrors TimeBlockSettingsSheet.kt) */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Time Block Settings"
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
                onClick={() => setSettingsOpen(false)}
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
                  Default start time for &quot;+ New block&quot;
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
                onClick={() => setSettingsOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#4772FA] text-white text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Time Block Editor Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingBlock ? 'Edit Time Block' : 'New Time Block'}
          className="fixed inset-0 z-50 bg-[#1A1D24]/35 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                {editingBlock ? 'Edit Time Block' : 'Create Time Block'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveBlock} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Title</span>
                <input
                  type="text"
                  autoFocus
                  required
                  value={formTitle}
                  maxLength={CADENCE_LIMITS.TITLE_MAX}
                  onChange={(e) => setFormTitle(e.target.value)}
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
                  onChange={(e) => setFormLinkedTaskId(e.target.value)}
                  className="w-full text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                >
                  <option value="">No linked task</option>
                  {tasks
                    .filter((t) => !t.completed)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">Notes</span>
                <textarea
                  rows={3}
                  value={formNotes}
                  maxLength={CADENCE_LIMITS.NOTES_MAX}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Session focus..."
                  className="w-full text-sm bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8]"
                />
              </label>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!formTitle.trim() || isSaving}
                  className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                >
                  {isSaving ? 'Saving...' : editingBlock ? 'Save Changes' : 'Create Block'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
