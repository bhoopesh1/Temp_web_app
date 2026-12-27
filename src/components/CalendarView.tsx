import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Lock,
  Pencil,
  Plus,
  Repeat,
  Shuffle,
} from 'lucide-react';
import {
  buildCalendarSubtasksByDay,
  buildCalendarTasksByDay,
  buildLedgerCalendarEventsByDay,
  buildMonthGrid,
  formatDayChipLabel,
  formatDayKey,
  formatDueAtMillis,
  formatLedgerAmount,
  formatRange,
  getSubtaskChildProgress,
  getSubtaskProgressForDay,
  getTodayDayKey,
  hasIncompleteSubtasksForDay,
  isGeneralTask,
  isSubtaskCompletedForDay,
  isTaskCompletedForDay,
  LEDGER_TYPE_META,
  parseDayKey,
  resolveEffectiveTaskPriority,
  resolveLedgerCurrencySymbol,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
  shiftDayKey,
  shiftMonthKey,
} from '../lib/cadenceLogic';
import {
  CALENDAR_RANGES,
  resolveJournalMoodMeta,
  type CalendarRange,
  type JournalEntryItem,
  type LedgerEntryItem,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import { useDoubleTapList } from '../lib/useDoubleTap';

const SUBTASK_PRIO_COLOR: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

interface CalendarViewProps {
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  ledgerEntries?: LedgerEntryItem[];
  defaultCurrencySymbol?: string;
  onToggleTask: (task: TaskItem, dayKey?: string) => void;
  onToggleSubtask: (task: TaskItem, subtaskId: string, dayKey?: string) => Promise<void>;
  onOpenTaskEditor: (task: TaskItem) => void;
  onOpenSubtaskEditor?: (task: TaskItem, subtask: SubtaskItem) => void;
  onCreateTaskForDay: (dayKey: string) => void;
  onQuickCreateTaskForDay?: (title: string, dayKey: string) => Promise<void> | void;
  onOpenBlocksForDay: (dayKey: string) => void;
  onOpenJournalForDay: (dayKey: string) => void;
  onOpenDayJournal?: (dayKey: string) => void;
  onOpenLedgerEntry?: (entryId: string) => void;
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

type CalendarLayer = 'tasks' | 'subtasks' | 'daily' | 'blocks' | 'journal' | 'ledger';

const CALENDAR_LAYER_META: Array<{
  id: CalendarLayer;
  label: string;
  dotClass: string;
  title?: string;
}> = [
  { id: 'tasks', label: 'Tasks', dotClass: 'bg-[#4772FA] dark:bg-[#6C92FF]' },
  {
    id: 'daily',
    label: 'Daily',
    dotClass: 'bg-[#4772FA]/75 dark:bg-[#6C92FF]/75',
    title: 'Daily tasks share the blue Tasks dot on the grid',
  },
  { id: 'subtasks', label: 'Subtasks', dotClass: 'bg-[#64748B] dark:bg-[#94A3B8]' },
  { id: 'blocks', label: 'Blocks', dotClass: 'bg-[#149E73] dark:bg-[#34D399]' },
  { id: 'journal', label: 'Journal', dotClass: 'bg-[#6366F1] dark:bg-[#818CF8]' },
  { id: 'ledger', label: 'Lending', dotClass: 'bg-[#D97706] dark:bg-[#FBBF24]' },
];

const CALENDAR_DOT_META = {
  tasks: { label: 'task', plural: 'tasks', dotClass: 'bg-[#4772FA] dark:bg-[#6C92FF]' },
  subtasks: { label: 'subtask', plural: 'subtasks', dotClass: 'bg-[#64748B] dark:bg-[#94A3B8]' },
  blocks: { label: 'block', plural: 'blocks', dotClass: 'bg-[#149E73] dark:bg-[#34D399]' },
  journal: { label: 'journal', plural: 'journal entries', dotClass: 'bg-[#6366F1] dark:bg-[#818CF8]' },
  ledger: { label: 'lending', plural: 'lending', dotClass: 'bg-[#D97706] dark:bg-[#FBBF24]' },
} as const;

function buildDayDotSummary(counts: {
  tasks: number;
  subtasks: number;
  blocks: number;
  journal: number;
  ledger: number;
}) {
  const dots: Array<{ key: string; dotClass: string; count: number; text: string }> = [];
  let total = 0;

  for (const key of ['tasks', 'subtasks', 'blocks', 'journal', 'ledger'] as const) {
    const count = counts[key];
    if (count > 0) {
      total += count;
      const meta = CALENDAR_DOT_META[key];
      dots.push({
        key,
        dotClass: meta.dotClass,
        count,
        text: `${count} ${count === 1 ? meta.label : meta.plural}`,
      });
    }
  }

  return {
    dots,
    total,
    summaryText: dots.length > 0 ? dots.map((d) => d.text).join(' · ') : 'No items',
  };
}

export function CalendarView({
  tasks,
  blocks,
  journalEntries,
  ledgerEntries = [],
  defaultCurrencySymbol = '',
  onToggleTask,
  onToggleSubtask,
  onOpenTaskEditor,
  onOpenSubtaskEditor,
  onCreateTaskForDay,
  onQuickCreateTaskForDay,
  onOpenBlocksForDay,
  onOpenJournalForDay,
  onOpenDayJournal,
  onOpenLedgerEntry,
}: CalendarViewProps) {
  const getDayDoubleTap = useDoubleTapList({ ignoreInteractiveTargets: false });
  const [expandedTaskIds, setExpandedTaskIds] = useState<Record<string, boolean>>({});
  const todayKey = getTodayDayKey();
  const [range, setRange] = useState<CalendarRange>('1M');
  const [selectedDayKey, setSelectedDayKey] = useState(todayKey);
  const [cursorDayKey, setCursorDayKey] = useState(todayKey);
  const [showDailyFuture, setShowDailyFuture] = useState(false);
  const [activeLayers, setActiveLayers] = useState<Record<CalendarLayer, boolean>>({
    tasks: true,
    daily: true,
    subtasks: true,
    blocks: true,
    journal: true,
    ledger: true,
  });
  const [quickTitle, setQuickTitle] = useState('');
  const [isQuickSaving, setIsQuickSaving] = useState(false);

  const cursorDate = useMemo(() => parseDayKey(cursorDayKey) ?? new Date(), [cursorDayKey]);
  const cursorYear = cursorDate.getFullYear();
  const cursorMonthIndex = cursorDate.getMonth();

  const rawTasksByDay = useMemo(
    () => buildCalendarTasksByDay(tasks, todayKey, { includeDailyFuture: showDailyFuture }),
    [tasks, todayKey, showDailyFuture],
  );

  const tasksByDay = useMemo(() => {
    const out: Record<string, TaskItem[]> = {};
    for (const [dk, list] of Object.entries(rawTasksByDay)) {
      const filtered = list.filter((t) => {
        if (isGeneralTask(t)) return activeLayers.daily;
        return activeLayers.tasks;
      });
      if (filtered.length > 0) out[dk] = filtered;
    }
    return out;
  }, [rawTasksByDay, activeLayers.tasks, activeLayers.daily]);

  const rawSubtasksByDay = useMemo(
    () => buildCalendarSubtasksByDay(tasks, todayKey),
    [tasks, todayKey],
  );

  const subtasksByDay = useMemo(
    () => (activeLayers.subtasks ? rawSubtasksByDay : {}),
    [rawSubtasksByDay, activeLayers.subtasks],
  );

  const unscheduledTasks = useMemo(
    () =>
      tasks.filter(
        (t) =>
          !t.completed &&
          !isGeneralTask(t) &&
          t.dueAtMillis == null &&
          !t.dailyReminderEnabled &&
          !t.dailyReminderRandomEnabled,
      ),
    [tasks],
  );

  const blocksByDay = useMemo(() => {
    if (!activeLayers.blocks) return {};
    const map: Record<string, TimeBlockItem[]> = {};
    for (const b of blocks) {
      if (!map[b.dayKey]) map[b.dayKey] = [];
      map[b.dayKey].push(b);
    }
    return map;
  }, [blocks, activeLayers.blocks]);

  const journalByDay = useMemo(() => {
    if (!activeLayers.journal) return {};
    const map: Record<string, JournalEntryItem[]> = {};
    for (const j of journalEntries) {
      if (!map[j.dayKey]) map[j.dayKey] = [];
      map[j.dayKey].push(j);
    }
    return map;
  }, [journalEntries, activeLayers.journal]);

  const ledgerEventsByDay = useMemo(() => {
    if (!activeLayers.ledger) return {};
    const startCandidates = [
      shiftDayKey(cursorDayKey, -45),
      shiftDayKey(selectedDayKey, -7),
    ].sort();
    const endCandidates = [
      shiftDayKey(cursorDayKey, 400),
      shiftDayKey(selectedDayKey, 7),
    ].sort();
    const rangeStart = startCandidates[0];
    const rangeEnd = endCandidates[endCandidates.length - 1];
    return buildLedgerCalendarEventsByDay(ledgerEntries, rangeStart, rangeEnd);
  }, [ledgerEntries, cursorDayKey, selectedDayKey, activeLayers.ledger]);

  function stepRange(direction: -1 | 1) {
    switch (range) {
      case '1D': {
        const next = shiftDayKey(selectedDayKey, direction);
        setSelectedDayKey(next);
        setCursorDayKey(next);
        break;
      }
      case '3D':
        setCursorDayKey((prev) => shiftDayKey(prev, direction * 3));
        break;
      case '1W':
        setCursorDayKey((prev) => shiftDayKey(prev, direction * 7));
        break;
      case '2W':
        setCursorDayKey((prev) => shiftDayKey(prev, direction * 14));
        break;
      case '1M':
        setCursorDayKey((prev) => shiftMonthKey(prev, direction));
        break;
      case '3M':
        setCursorDayKey((prev) => shiftMonthKey(prev, direction * 3));
        break;
      case '6M':
        setCursorDayKey((prev) => shiftMonthKey(prev, direction * 6));
        break;
      case '1Y':
        setCursorDayKey((prev) => shiftMonthKey(prev, direction * 12));
        break;
    }
  }

  function jumpToday() {
    setSelectedDayKey(todayKey);
    setCursorDayKey(todayKey);
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepRange(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepRange(1);
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        jumpToday();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  async function handleQuickAddSubmit(e: FormEvent) {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || !onQuickCreateTaskForDay || isQuickSaving) return;
    setIsQuickSaving(true);
    try {
      await onQuickCreateTaskForDay(title, selectedDayKey);
      setQuickTitle('');
    } finally {
      setIsQuickSaving(false);
    }
  }

  const headerTitle = useMemo(() => {
    if (range === '1D') return formatDayChipLabel(selectedDayKey);
    if (range === '3D' || range === '1W' || range === '2W') {
      const startKey =
        range === '3D'
          ? cursorDayKey
          : (() => {
              const base = parseDayKey(cursorDayKey) ?? new Date();
              return formatDayKey(
                new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay()),
              );
            })();
      const span = range === '3D' ? 2 : range === '1W' ? 6 : 13;
      const startDate = parseDayKey(startKey) ?? new Date();
      const endDate = parseDayKey(shiftDayKey(startKey, span)) ?? startDate;
      const s = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const e = endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      return `${s} – ${e}`;
    }
    if (range === '1Y') {
      return `${cursorYear}`;
    }
    if (range === '3M' || range === '6M') {
      const count = range === '3M' ? 3 : 6;
      const firstLabel = cursorDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      const lastDate = new Date(cursorYear, cursorMonthIndex + count - 1, 1);
      const lastLabel = lastDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
      return `${firstLabel} – ${lastLabel}`;
    }
    return cursorDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }, [range, selectedDayKey, cursorDayKey, cursorDate, cursorYear, cursorMonthIndex]);

  const multiDayKeys = useMemo(() => {
    if (range === '1D') return [selectedDayKey];
    if (range === '3D') return [0, 1, 2].map((d) => shiftDayKey(cursorDayKey, d));
    if (range === '1W') {
      const base = parseDayKey(cursorDayKey) ?? new Date();
      const sundayKey = formatDayKey(
        new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay()),
      );
      return Array.from({ length: 7 }, (_, i) => shiftDayKey(sundayKey, i));
    }
    if (range === '2W') {
      const base = parseDayKey(cursorDayKey) ?? new Date();
      const sundayKey = formatDayKey(
        new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay()),
      );
      return Array.from({ length: 14 }, (_, i) => shiftDayKey(sundayKey, i));
    }
    return [];
  }, [range, selectedDayKey, cursorDayKey]);

  const monthCells = useMemo(
    () => buildMonthGrid(cursorYear, cursorMonthIndex, true),
    [cursorYear, cursorMonthIndex],
  );

  const multiMonthList = useMemo(() => {
    if (range !== '3M' && range !== '6M' && range !== '1Y') return [];
    const count = range === '3M' ? 3 : range === '6M' ? 6 : 12;
    const startMonth = range === '1Y' ? 0 : cursorMonthIndex;
    const startYear = cursorYear;
    return Array.from({ length: count }, (_, idx) => {
      const d = new Date(startYear, startMonth + idx, 1);
      return {
        key: `${d.getFullYear()}-${d.getMonth()}`,
        title: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
        cells: buildMonthGrid(d.getFullYear(), d.getMonth(), true),
      };
    });
  }, [range, cursorYear, cursorMonthIndex]);

  const dayTasks = tasksByDay[selectedDayKey] ?? [];
  const daySubtasks = subtasksByDay[selectedDayKey] ?? [];
  const dayBlocks = [...(blocksByDay[selectedDayKey] ?? [])].sort(
    (a, b) => a.startMinuteOfDay - b.startMinuteOfDay,
  );
  const dayJournal = journalByDay[selectedDayKey] ?? [];
  const dayLedger = ledgerEventsByDay[selectedDayKey] ?? [];

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Main Multi-Range Calendar Panel */}
      <section className="lg:col-span-8 bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5">
        {/* Range Switcher (1D–1Y matching CalendarScreen.kt) */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Calendar range"
            className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EDF0F7] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48]"
          >
            {CALENDAR_RANGES.map((r) => {
              const active = range === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRange(r.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]'
                      : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                  }`}
                >
                  {r.id}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={jumpToday}
              className="px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => stepRange(-1)}
              aria-label="Previous period"
              className="w-8 h-8 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] flex items-center justify-center text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => stepRange(1)}
              aria-label="Next period"
              className="w-8 h-8 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] flex items-center justify-center text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-lg font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              {headerTitle}
            </h2>
            <span className="hidden sm:inline text-[11px] font-mono text-[#5E6678] dark:text-[#8E97A6]">
              Sun–Sat · ←/→/T
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {CALENDAR_LAYER_META.map((layer) => {
              const active = activeLayers[layer.id];
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() =>
                    setActiveLayers((prev) => ({ ...prev, [layer.id]: !prev[layer.id] }))
                  }
                  aria-pressed={active}
                  title={layer.title}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#232732] text-[#1A1D24] dark:text-[#F2F4F8]'
                      : 'border-transparent bg-[#F1F4F9] dark:bg-[#171A22] text-[#5E6678]/60 dark:text-[#8E97A6]/60 line-through'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${layer.dotClass} ${active ? '' : 'opacity-35'}`}
                    aria-hidden="true"
                  />
                  <span>{layer.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowDailyFuture((v) => !v)}
              aria-pressed={showDailyFuture}
              title="Toggle repeating Daily tasks on upcoming dates"
              className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                showDailyFuture
                  ? 'border-[#0D9488]/60 bg-[#CCFBF1]/60 dark:bg-[#0F3D39] text-[#0F766E] dark:text-[#5EEAD4]'
                  : 'border-[#D5DCE6] dark:border-[#343A48] bg-transparent text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
              }`}
            >
              Future Daily
            </button>
          </div>
        </div>

        {/* 1D View */}
        {range === '1D' && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  {formatDayChipLabel(selectedDayKey)}
                </p>
                <p className="text-xs text-[#5E6678] dark:text-[#8E97A6] mt-0.5 font-mono tabular-nums">
                  {dayTasks.length + daySubtasks.length}{' '}
                  {dayTasks.length + daySubtasks.length === 1 ? 'item' : 'items'} · {dayBlocks.length}{' '}
                  {dayBlocks.length === 1 ? 'block' : 'blocks'} · {dayJournal.length} journal
                  {dayLedger.length > 0 ? ` · ${dayLedger.length} ledger` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onCreateTaskForDay(selectedDayKey)}
                  className="px-3 py-1.5 rounded-lg bg-[#4772FA] text-white text-xs font-medium cursor-pointer"
                >
                  + Task
                </button>
                <button
                  type="button"
                  onClick={() => onOpenBlocksForDay(selectedDayKey)}
                  className="px-3 py-1.5 rounded-lg bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA] text-xs font-medium cursor-pointer"
                >
                  + Block
                </button>
              </div>
            </div>

            {dayBlocks.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Scheduled Time Blocks
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {dayBlocks.map((b) => (
                    <div
                      key={b.id}
                      className="p-3 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-xs"
                    >
                      <p className="font-semibold text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                        {b.title}
                      </p>
                      <p className="text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums mt-0.5">
                        {formatRange(b.startMinuteOfDay, b.durationMinutes)} · {b.category}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {dayTasks.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Tasks &amp; Daily Reminders
                </p>
                <div className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl overflow-hidden">
                  {dayTasks.map((t) => {
                    const isGeneral = isGeneralTask(t);
                    const doneOnDay = isTaskCompletedForDay(t, selectedDayKey);
                    const locked = !doneOnDay && hasIncompleteSubtasksForDay(t, selectedDayKey);
                    const subProgress = getSubtaskProgressForDay(t, selectedDayKey);
                    const expanded = Boolean(expandedTaskIds[t.id]);
                    const effectiveParent = { ...t, priority: resolveEffectiveTaskPriority(t) };
                    return (
                      <div
                        key={t.id}
                        onClick={() =>
                          setExpandedTaskIds((prev) => ({ ...prev, [t.id]: !prev[t.id] }))
                        }
                        onDoubleClick={() => onOpenTaskEditor(t)}
                        className="px-4 py-2.5 bg-[#F6F7FB] dark:bg-[#181B22] text-xs cursor-pointer select-none space-y-2"
                      >
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (locked) {
                                setExpandedTaskIds((prev) => ({ ...prev, [t.id]: true }));
                              }
                              onToggleTask(t, selectedDayKey);
                            }}
                            onDoubleClick={(e) => e.stopPropagation()}
                            title={
                              locked
                                ? `Complete all subtasks first (${subProgress.done}/${subProgress.total})`
                                : 'Toggle completed'
                            }
                            aria-label={`Toggle "${t.title}"`}
                            className="w-4 h-4 rounded border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            {doneOnDay ? (
                              <span className="w-2.5 h-2.5 rounded-xs bg-[#149E73]" />
                            ) : locked ? (
                              <Lock className="w-2.5 h-2.5 text-[#5E6678]" />
                            ) : null}
                          </button>
                          <span
                            className={`flex-1 truncate font-medium ${
                              doneOnDay
                                ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                            }`}
                          >
                            {t.title}
                          </span>
                          {subProgress.total > 0 && (
                            <span className="font-mono tabular-nums text-[11px] text-[#4772FA] dark:text-[#6C92FF]">
                              {subProgress.done}/{subProgress.total}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                            {isGeneral && <Repeat className="w-3 h-3 text-[#4772FA] dark:text-[#6C92FF]" />}
                            <span>
                              {isGeneral
                                ? 'Daily'
                                : t.dailyReminderEnabled && t.dailyReminderRandomEnabled
                                  ? 'Daily + Random'
                                  : t.dailyReminderEnabled
                                    ? 'Daily'
                                    : t.dailyReminderRandomEnabled
                                      ? `Random ${t.dailyReminderRandomCount ?? 2}×`
                                      : t.category}
                            </span>
                          </span>
                        </div>

                        {expanded && (t.subtasks ?? []).length > 0 && (
                          <ul
                            onClick={(e) => e.stopPropagation()}
                            onDoubleClick={(e) => e.stopPropagation()}
                            className="pl-7 space-y-1.5 cursor-default"
                          >
                            {(t.subtasks ?? []).map((sub, idx) => {
                              const subDone = isSubtaskCompletedForDay(t, sub, selectedDayKey);
                              const childProg = getSubtaskChildProgress(sub, t, selectedDayKey);
                              const sPrio = resolveSubtaskPriority(sub, effectiveParent);
                              const sCat = resolveSubtaskCategory(sub, effectiveParent);
                              const sDue = formatDueAtMillis(sub.dueAtMillis);
                              return (
                                <li
                                  key={sub.id}
                                  onDoubleClick={() => onOpenSubtaskEditor?.(t, sub)}
                                  className="flex items-start justify-between gap-2 text-xs cursor-pointer"
                                >
                                  <div className="flex items-start gap-2 min-w-0 flex-1">
                                    <input
                                      type="checkbox"
                                      checked={subDone}
                                      onDoubleClick={(e) => e.stopPropagation()}
                                      onChange={() => void onToggleSubtask(t, sub.id, selectedDayKey)}
                                      className="mt-0.5 w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <span
                                        className={`block truncate ${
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
                                      <span className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#5E6678] dark:text-[#A2ABB9]">
                                        <span className={`font-medium ${SUBTASK_PRIO_COLOR[sPrio]}`}>
                                          {sPrio}
                                        </span>
                                        <span aria-hidden="true">·</span>
                                        <span>{sCat}</span>
                                        {childProg.total > 0 && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                              {childProg.done}/{childProg.total} subtasks
                                            </span>
                                          </>
                                        )}
                                        {sDue && (
                                          <>
                                            <span aria-hidden="true">·</span>
                                            <span className="font-mono tabular-nums">{sDue}</span>
                                          </>
                                        )}
                                        {Boolean((sub.notes ?? '').trim()) && <FileText className="w-2.5 h-2.5 opacity-75" />}
                                        {sub.reminderEnabled && <Bell className="w-2.5 h-2.5 opacity-75" />}
                                        {sub.dailyReminderEnabled && <Repeat className="w-2.5 h-2.5 text-[#4772FA]" />}
                                        {sub.dailyReminderRandomEnabled && <Shuffle className="w-2.5 h-2.5 text-[#149E73]" />}
                                      </span>
                                    </div>
                                  </div>
                                  {onOpenSubtaskEditor && (
                                    <button
                                      type="button"
                                      onClick={() => onOpenSubtaskEditor(t, sub)}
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
                  })}
                </div>
              </div>
            )}

            {daySubtasks.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Scheduled Subtasks ({daySubtasks.length})
                </p>
                <div className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl overflow-hidden">
                  {daySubtasks.map((entry) => (
                    <div
                      key={entry.key}
                      onDoubleClick={() => onOpenSubtaskEditor?.(entry.parentTask, entry.subtask)}
                      className="px-4 py-2.5 bg-[#F6F7FB] dark:bg-[#181B22] text-xs cursor-pointer select-none flex items-center gap-3"
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onToggleSubtask(entry.parentTask, entry.subtask.id, selectedDayKey);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        aria-label={`Toggle subtask "${entry.title}"`}
                        className="w-4 h-4 rounded border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        {entry.completed ? (
                          <span className="w-2.5 h-2.5 rounded-xs bg-[#149E73]" />
                        ) : null}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate font-medium ${
                            entry.completed
                              ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                              : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                          }`}
                        >
                          {entry.title}
                        </p>
                        <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] truncate">
                          <span className={`font-medium ${SUBTASK_PRIO_COLOR[entry.priority]}`}>
                            {entry.priority}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{entry.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[#4772FA] dark:text-[#6C92FF]">
                            from {entry.parentTask.title}
                          </span>
                        </p>
                      </div>
                      {onOpenSubtaskEditor && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenSubtaskEditor(entry.parentTask, entry.subtask);
                          }}
                          aria-label={`Edit subtask "${entry.title}"`}
                          className="p-1 rounded text-[#5E6678] hover:text-[#4772FA] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {dayLedger.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Lending &amp; Rentals
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {dayLedger.map((evt) => {
                    const meta = LEDGER_TYPE_META[evt.entry.type];
                    const sym = resolveLedgerCurrencySymbol(
                      evt.entry.currencySymbol,
                      defaultCurrencySymbol,
                    );
                    const amountLabel =
                      evt.entry.principalAmount > 0
                        ? formatLedgerAmount(evt.entry.principalAmount, sym)
                        : 'Item';
                    return (
                      <button
                        key={evt.key}
                        type="button"
                        onClick={() => onOpenLedgerEntry?.(evt.entryId)}
                        className="p-3 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:bg-white dark:hover:bg-[#232732] text-left text-xs cursor-pointer transition-colors"
                      >
                        <p className="font-semibold text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                          {evt.entry.title}
                        </p>
                        <p className="text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums mt-0.5 truncate">
                          <span className={meta.toneClass}>{evt.label}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{amountLabel}</span>
                          {evt.entry.counterparty ? ` · ${evt.entry.counterparty}` : ''}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 3D / 1W / 2W Views */}
        {(range === '3D' || range === '1W' || range === '2W') && (
          <div
            className={`grid gap-2.5 ${
              range === '3D' ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4 md:grid-cols-7'
            }`}
          >
            {multiDayKeys.map((dk) => {
              const d = parseDayKey(dk);
              const isSelected = dk === selectedDayKey;
              const isToday = dk === todayKey;
              const summary = buildDayDotSummary({
                tasks: (tasksByDay[dk] ?? []).length,
                subtasks: (subtasksByDay[dk] ?? []).length,
                blocks: (blocksByDay[dk] ?? []).length,
                journal: (journalByDay[dk] ?? []).length,
                ledger: (ledgerEventsByDay[dk] ?? []).length,
              });
              return (
                <button
                  key={dk}
                  type="button"
                  onClick={() => setSelectedDayKey(dk)}
                  {...getDayDoubleTap<HTMLButtonElement>(
                    dk,
                    onOpenDayJournal ? () => onOpenDayJournal(dk) : undefined,
                  )}
                  title={`${formatDayChipLabel(dk)}: ${summary.summaryText}${onOpenDayJournal ? ' · Double-click to open Day Journal' : ''}`}
                  aria-label={`${formatDayChipLabel(dk)}, ${summary.summaryText}`}
                  className={`min-h-[96px] p-3 rounded-xl border text-left flex flex-col justify-between transition-colors duration-150 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[#4772FA] ${
                    isSelected
                      ? 'border-[#4772FA] bg-[#E7EEFF]/70 dark:bg-[#1E3272]/55'
                      : isToday
                        ? 'border-[#149E73] bg-[#DDF5EC]/55 dark:bg-[#0D4D3A]/45'
                        : 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:bg-white dark:hover:bg-[#232732]'
                  }`}
                >
                  <div>
                    <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                      {d?.toLocaleDateString('en-US', { weekday: 'short' })}
                    </p>
                    <p
                      className={`text-sm font-mono tabular-nums font-semibold ${
                        isToday ? 'text-[#149E73] dark:text-[#34D399]' : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                      }`}
                    >
                      {d?.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </p>
                  </div>

                  {summary.total > 0 ? (
                    <div className="flex items-center justify-between gap-2 pt-2">
                      <div className="flex items-center gap-1.5 flex-wrap" aria-hidden="true">
                        {summary.dots.map((dot) => (
                          <span
                            key={dot.key}
                            className={`w-2.5 h-2.5 rounded-full ${dot.dotClass}`}
                          />
                        ))}
                      </div>
                      <span className="text-xs font-mono tabular-nums font-semibold text-[#1A1D24] dark:text-[#F2F4F8] shrink-0">
                        {summary.total}
                      </span>
                    </div>
                  ) : (
                    <span className="text-[11px] font-mono tabular-nums text-[#5E6678]/40 dark:text-[#8E97A6]/40">
                      —
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {/* 1M Simplified Month Grid — Colored Type Dots + Single Total Count */}
        {range === '1M' && (
          <div className="space-y-2">
            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-[#5E6678] dark:text-[#A2ABB9]">
              {WEEKDAY_LABELS.map((wd) => (
                <div key={wd} className="py-1">
                  {wd}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 border-t border-l border-[#E3E8F0] dark:border-[#282E3B] rounded-xl overflow-hidden bg-white dark:bg-[#181B22]">
              {monthCells.map((cell) => {
                const isSelected = cell.dayKey === selectedDayKey;
                const isToday = cell.dayKey === todayKey;
                const summary = buildDayDotSummary({
                  tasks: (tasksByDay[cell.dayKey] ?? []).length,
                  subtasks: (subtasksByDay[cell.dayKey] ?? []).length,
                  blocks: (blocksByDay[cell.dayKey] ?? []).length,
                  journal: (journalByDay[cell.dayKey] ?? []).length,
                  ledger: (ledgerEventsByDay[cell.dayKey] ?? []).length,
                });

                return (
                  <div
                    key={cell.dayKey}
                    role="button"
                    tabIndex={0}
                    title={`${formatDayChipLabel(cell.dayKey)}: ${summary.summaryText}${onOpenDayJournal ? ' · Double-click to open Day Journal' : ''}`}
                    aria-label={`${formatDayChipLabel(cell.dayKey)}, ${summary.summaryText}`}
                    onClick={() => setSelectedDayKey(cell.dayKey)}
                    {...getDayDoubleTap<HTMLDivElement>(
                      cell.dayKey,
                      onOpenDayJournal ? () => onOpenDayJournal(cell.dayKey) : undefined,
                    )}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedDayKey(cell.dayKey);
                      }
                    }}
                    className={`group relative min-h-[82px] sm:min-h-[88px] p-2 border-r border-b border-[#E3E8F0] dark:border-[#282E3B] text-left flex flex-col justify-between transition-colors duration-150 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#4772FA] ${
                      isSelected
                        ? 'bg-[#EEF2FF] dark:bg-[#1E2A4A]/75 ring-1 ring-inset ring-[#4772FA]/70 dark:ring-[#6C92FF]/60'
                        : isToday
                          ? 'bg-[#F0FAF6] dark:bg-[#103028]/55'
                          : 'bg-white dark:bg-[#181B22] hover:bg-[#F8F9FC] dark:hover:bg-[#1F242E]'
                    } ${!cell.inCurrentMonth ? 'opacity-40 bg-[#F8F9FC] dark:bg-[#14171D]' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`inline-flex items-center justify-center min-w-[24px] h-[24px] px-1 rounded-full text-[11px] font-mono tabular-nums font-semibold transition-transform duration-150 ${
                          isToday
                            ? 'bg-[#149E73] text-white'
                            : isSelected
                              ? 'bg-[#4772FA] text-white'
                              : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedDayKey(cell.dayKey);
                          onCreateTaskForDay(cell.dayKey);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onTouchEnd={(e) => e.stopPropagation()}
                        aria-label={`Add task on ${cell.dayKey}`}
                        title={`Add task on ${cell.dayKey}`}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 w-6 h-6 rounded-md flex items-center justify-center text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E7EEFF] dark:hover:bg-[#232F55] hover:text-[#4772FA] dark:hover:text-[#6C92FF] transition-opacity duration-150 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {summary.total > 0 ? (
                      <div className="flex items-center justify-between gap-1.5 pt-2">
                        <div className="flex items-center gap-1.5 flex-wrap" aria-hidden="true">
                          {summary.dots.map((dot) => (
                            <span
                              key={dot.key}
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${dot.dotClass}`}
                            />
                          ))}
                        </div>
                        <span className="text-[11px] font-mono tabular-nums font-semibold text-[#1A1D24] dark:text-[#F2F4F8] shrink-0">
                          {summary.total}
                        </span>
                      </div>
                    ) : (
                      <div className="h-4" aria-hidden="true" />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3M / 6M / 1Y Multi-Month Overview */}
        {(range === '3M' || range === '6M' || range === '1Y') && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {multiMonthList.map((month) => (
              <div
                key={month.key}
                className="p-3.5 rounded-xl border border-[#E7ECF3] dark:border-[#272C38] bg-[#F6F7FB] dark:bg-[#181B22] space-y-2"
              >
                <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  {month.title}
                </p>
                <div className="grid grid-cols-7 gap-1 text-center text-[10px] text-[#5E6678] dark:text-[#A2ABB9]">
                  {WEEKDAY_LABELS.map((wd) => (
                    <span key={wd}>{wd[0]}</span>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {month.cells.map((cell) => {
                    const isSelected = cell.dayKey === selectedDayKey;
                    const isToday = cell.dayKey === todayKey;
                    const hasActivity =
                      (tasksByDay[cell.dayKey]?.length ?? 0) > 0 ||
                      (subtasksByDay[cell.dayKey]?.length ?? 0) > 0 ||
                      (blocksByDay[cell.dayKey]?.length ?? 0) > 0 ||
                      (journalByDay[cell.dayKey]?.length ?? 0) > 0 ||
                      (ledgerEventsByDay[cell.dayKey]?.length ?? 0) > 0;

                    return (
                      <button
                        key={cell.dayKey}
                        type="button"
                        onClick={() => setSelectedDayKey(cell.dayKey)}
                        {...getDayDoubleTap<HTMLButtonElement>(
                          `${month.key}-${cell.dayKey}`,
                          onOpenDayJournal ? () => onOpenDayJournal(cell.dayKey) : undefined,
                        )}
                        title={onOpenDayJournal ? `${formatDayChipLabel(cell.dayKey)} · Double-click to open Day Journal` : undefined}
                        className={`h-7 rounded-md text-[10px] font-mono tabular-nums flex flex-col items-center justify-center cursor-pointer ${
                          !cell.inCurrentMonth ? 'opacity-30' : ''
                        } ${
                          isSelected
                            ? 'bg-[#4772FA] text-white font-semibold'
                            : isToday
                              ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA] font-semibold'
                              : hasActivity
                                ? 'bg-white dark:bg-[#232732] text-[#1A1D24] dark:text-[#F2F4F8] border border-[#D5DCE6] dark:border-[#343A48]'
                                : 'text-[#5E6678] dark:text-[#A2ABB9] hover:bg-white/60 dark:hover:bg-[#232732]'
                        }`}
                      >
                        <span>{cell.dayNumber}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Selected Day Agenda + Unscheduled Active Tasks */}
      <aside className="lg:col-span-4 space-y-5">
        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5">
          <div className="pb-3 border-b border-[#E7ECF3] dark:border-[#272C38] flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                {selectedDayKey}
              </p>
              <h3 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                {formatDayChipLabel(selectedDayKey)}
              </h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onCreateTaskForDay(selectedDayKey)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DCE6FF] text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Task</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenBlocksForDay(selectedDayKey)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA] text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Block</span>
              </button>
            </div>
          </div>

          {onQuickCreateTaskForDay && (
            <form onSubmit={(e) => void handleQuickAddSubmit(e)} className="flex items-center gap-1.5">
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder={`Quick add task for ${formatDayChipLabel(selectedDayKey)}...`}
                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-[#F8F9FC] dark:bg-[#171A22] text-xs text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#5E6678]/75 focus:border-[#4772FA] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!quickTitle.trim() || isQuickSaving}
                className="px-3 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
              >
                Add
              </button>
            </form>
          )}

          {/* Tasks Due */}
          <div className="space-y-2">
            <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
              Tasks Due &amp; Daily ({dayTasks.length})
            </span>
            {dayTasks.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">No tasks on this day.</p>
            ) : (
              <ul className="space-y-2">
                {dayTasks.map((t) => {
                  const isGeneral = isGeneralTask(t);
                  const doneOnDay = isTaskCompletedForDay(t, selectedDayKey);
                  const locked = !doneOnDay && hasIncompleteSubtasksForDay(t, selectedDayKey);
                  const subProgress = getSubtaskProgressForDay(t, selectedDayKey);
                  const expanded = Boolean(expandedTaskIds[t.id]);
                  const effectiveParent = { ...t, priority: resolveEffectiveTaskPriority(t) };
                  return (
                    <li
                      key={t.id}
                      onClick={() =>
                        setExpandedTaskIds((prev) => ({ ...prev, [t.id]: !prev[t.id] }))
                      }
                      onDoubleClick={() => onOpenTaskEditor(t)}
                      className="space-y-1.5 text-sm cursor-pointer select-none"
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={doneOnDay}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onChange={() => {
                            if (locked) {
                              setExpandedTaskIds((prev) => ({ ...prev, [t.id]: true }));
                            }
                            onToggleTask(t, selectedDayKey);
                          }}
                          title={
                            locked
                              ? `Complete all subtasks first (${subProgress.done}/${subProgress.total})`
                              : undefined
                          }
                          className="accent-[#149E73] w-4 h-4 cursor-pointer"
                        />
                        <span
                          className={`truncate flex-1 ${
                            doneOnDay
                              ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                              : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                          }`}
                        >
                          {t.title}
                        </span>
                        {locked && <Lock className="w-3 h-3 text-[#5E6678] shrink-0" />}
                        {subProgress.total > 0 && (
                          <span className="text-[10px] font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF] shrink-0">
                            {subProgress.done}/{subProgress.total}
                          </span>
                        )}
                        {(isGeneral || t.dailyReminderEnabled || t.dailyReminderRandomEnabled) && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#4772FA] dark:text-[#6C92FF] shrink-0">
                            {isGeneral && <Repeat className="w-2.5 h-2.5" />}
                            <span>
                              {isGeneral
                                ? 'Daily'
                                : t.dailyReminderEnabled && t.dailyReminderRandomEnabled
                                  ? 'Daily+Rand'
                                  : t.dailyReminderEnabled
                                    ? 'Daily'
                                    : `Rand ${t.dailyReminderRandomCount ?? 2}×`}
                            </span>
                          </span>
                        )}
                      </div>

                      {expanded && (t.subtasks ?? []).length > 0 && (
                        <ul
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          className="pl-6 space-y-1.5 cursor-default"
                        >
                          {(t.subtasks ?? []).map((sub, idx) => {
                            const subDone = isSubtaskCompletedForDay(t, sub, selectedDayKey);
                            const childProg = getSubtaskChildProgress(sub, t, selectedDayKey);
                            const sPrio = resolveSubtaskPriority(sub, effectiveParent);
                            const sCat = resolveSubtaskCategory(sub, effectiveParent);
                            const sDue = formatDueAtMillis(sub.dueAtMillis);
                            return (
                              <li
                                key={sub.id}
                                onDoubleClick={() => onOpenSubtaskEditor?.(t, sub)}
                                className="flex items-start justify-between gap-2 text-xs cursor-pointer"
                              >
                                <div className="flex items-start gap-2 min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={subDone}
                                    onDoubleClick={(e) => e.stopPropagation()}
                                    onChange={() => void onToggleSubtask(t, sub.id, selectedDayKey)}
                                    className="mt-0.5 w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <span
                                      className={`block truncate ${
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
                                    <span className="flex flex-wrap items-center gap-1 text-[10px] text-[#5E6678] dark:text-[#A2ABB9]">
                                      <span className={`font-medium ${SUBTASK_PRIO_COLOR[sPrio]}`}>
                                        {sPrio}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span>{sCat}</span>
                                      {childProg.total > 0 && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                                            {childProg.done}/{childProg.total}
                                          </span>
                                        </>
                                      )}
                                      {sDue && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="font-mono tabular-nums">{sDue}</span>
                                        </>
                                      )}
                                    </span>
                                  </div>
                                </div>
                                {onOpenSubtaskEditor && (
                                  <button
                                    type="button"
                                    onClick={() => onOpenSubtaskEditor(t, sub)}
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
                    </li>
                  );
                })}
              </ul>
            )}

            {daySubtasks.length > 0 && (
              <div className="pt-2.5 mt-2.5 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-2">
                <span className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Subtasks Due &amp; Daily ({daySubtasks.length})
                </span>
                <ul className="space-y-2">
                  {daySubtasks.map((entry) => (
                    <li
                      key={entry.key}
                      onDoubleClick={() => onOpenSubtaskEditor?.(entry.parentTask, entry.subtask)}
                      className="flex items-start gap-2.5 text-xs cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        checked={entry.completed}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={(e) => e.stopPropagation()}
                        onChange={() =>
                          void onToggleSubtask(entry.parentTask, entry.subtask.id, selectedDayKey)
                        }
                        className="mt-0.5 accent-[#149E73] w-3.5 h-3.5 cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={`truncate font-medium ${
                            entry.completed
                              ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                              : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                          }`}
                        >
                          {entry.title}
                        </p>
                        <p className="text-[10px] text-[#5E6678] dark:text-[#A2ABB9] truncate">
                          <span className={`font-medium ${SUBTASK_PRIO_COLOR[entry.priority]}`}>
                            {entry.priority}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{entry.category}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[#4772FA] dark:text-[#6C92FF]">
                            from {entry.parentTask.title}
                          </span>
                        </p>
                      </div>
                      {onOpenSubtaskEditor && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenSubtaskEditor(entry.parentTask, entry.subtask);
                          }}
                          aria-label={`Edit subtask "${entry.title}"`}
                          className="p-0.5 rounded text-[#5E6678] hover:text-[#4772FA] shrink-0 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Time Blocks */}
          <div className="space-y-2 pt-3 border-t border-[#E7ECF3] dark:border-[#272C38]">
            <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
              Time Blocks ({dayBlocks.length})
            </span>
            {dayBlocks.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">No blocks scheduled.</p>
            ) : (
              <ul className="space-y-2">
                {dayBlocks.map((b) => (
                  <li
                    key={b.id}
                    className="p-2.5 rounded-xl bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] text-xs"
                  >
                    <p className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">{b.title}</p>
                    <p className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] mt-0.5 inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      <span>{formatRange(b.startMinuteOfDay, b.durationMinutes)}</span>
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Journal */}
          <div className="space-y-2 pt-3 border-t border-[#E7ECF3] dark:border-[#272C38]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                Journal ({dayJournal.length})
              </span>
              <button
                type="button"
                onClick={() => onOpenJournalForDay(selectedDayKey)}
                className="text-xs text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
              >
                {dayJournal.length > 0 ? 'View' : 'Write entry'}
              </button>
            </div>
            {dayJournal.map((j) => {
              const moodMeta = resolveJournalMoodMeta(j.mood, j.customMood);
              return (
                <div
                  key={j.id}
                  className="p-2.5 rounded-xl bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] text-xs"
                >
                  <p className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">{j.title}</p>
                  <p className={`mt-0.5 ${moodMeta.toneClass}`}>
                    {moodMeta.label} · Energy {j.energyLevel}/5
                  </p>
                </div>
              );
            })}
          </div>

          {/* Lending & Rentals */}
          <div className="space-y-2 pt-3 border-t border-[#E7ECF3] dark:border-[#272C38]">
            <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
              Lending &amp; Rentals ({dayLedger.length})
            </span>
            {dayLedger.length === 0 ? (
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                No lending, borrowing, or rental dates.
              </p>
            ) : (
              <ul className="space-y-2">
                {dayLedger.map((evt) => {
                  const meta = LEDGER_TYPE_META[evt.entry.type];
                  const sym = resolveLedgerCurrencySymbol(
                    evt.entry.currencySymbol,
                    defaultCurrencySymbol,
                  );
                  const amountLabel =
                    evt.entry.principalAmount > 0
                      ? formatLedgerAmount(evt.entry.principalAmount, sym)
                      : evt.entry.itemKind === 'ITEM'
                        ? 'Item'
                        : '0';
                  return (
                    <li key={evt.key}>
                      <button
                        type="button"
                        onClick={() => onOpenLedgerEntry?.(evt.entryId)}
                        className="w-full text-left p-2.5 rounded-xl bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] transition-colors text-xs cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                            {evt.entry.title}
                          </span>
                          <span className="font-mono tabular-nums font-medium text-[#1A1D24] dark:text-[#F2F4F8] shrink-0">
                            {amountLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] truncate">
                          <span className={meta.toneClass}>{evt.label}</span>
                          {evt.entry.counterparty ? ` · ${evt.entry.counterparty}` : ''}
                          {evt.entry.status === 'RETURNED' ? ' · Returned' : ''}
                        </p>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* Unscheduled Tasks Queue */}
        {unscheduledTasks.length > 0 && (
          <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 space-y-2.5">
            <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
              Unscheduled Active Tasks ({unscheduledTasks.length})
            </span>
            <ul className="space-y-2 max-h-48 overflow-y-auto">
              {unscheduledTasks.map((t) => {
                const locked = !t.completed && hasIncompleteSubtasksForDay(t, selectedDayKey);
                const subProgress = getSubtaskProgressForDay(t, selectedDayKey);
                return (
                  <li
                    key={t.id}
                    onDoubleClick={() => onOpenTaskEditor(t)}
                    className="flex items-center gap-2.5 text-xs cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={t.completed}
                      onChange={() => onToggleTask(t)}
                      title={
                        locked
                          ? `Complete all subtasks first (${subProgress.done}/${subProgress.total})`
                          : undefined
                      }
                      className="accent-[#149E73] w-3.5 h-3.5 cursor-pointer"
                    />
                    <span className="truncate flex-1 text-[#1A1D24] dark:text-[#F2F4F8]">
                      {t.title}
                    </span>
                    {locked && <Lock className="w-3 h-3 text-[#5E6678] shrink-0" />}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}
