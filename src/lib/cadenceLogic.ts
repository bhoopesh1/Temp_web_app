import type {
  AimHorizon,
  AimItem,
  AimStatus,
  JournalEntryItem,
  JournalMood,
  SubtaskItem,
  TaskFilterScope,
  TaskItem,
  TaskPriority,
  TimeBlockItem,
} from '../types/cadence';
import { CADENCE_LIMITS } from '../types/cadence';

export function formatDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayDayKey(): string {
  return formatDayKey(new Date());
}

export function parseDayKey(dayKey: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return null;
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function shiftDayKey(dayKey: string, deltaDays: number): string {
  const base = parseDayKey(dayKey) ?? new Date();
  base.setDate(base.getDate() + deltaDays);
  return formatDayKey(base);
}

export function shiftMonthKey(dayKey: string, deltaMonths: number): string {
  const base = parseDayKey(dayKey) ?? new Date();
  const targetMonth = base.getMonth() + deltaMonths;
  const d = new Date(base.getFullYear(), targetMonth, 1);
  return formatDayKey(d);
}

export function formatDayChipLabel(dayKey: string): string {
  const date = parseDayKey(dayKey);
  if (!date) return dayKey;
  const today = getTodayDayKey();
  const tomorrow = shiftDayKey(today, 1);
  const yesterday = shiftDayKey(today, -1);

  const shortDate = date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  if (dayKey === today) return `Today · ${shortDate}`;
  if (dayKey === tomorrow) return `Tomorrow · ${shortDate}`;
  if (dayKey === yesterday) return `Yesterday · ${shortDate}`;
  return shortDate;
}

export function formatMinuteOfDay(minuteOfDay: number): string {
  const clamped = ((minuteOfDay % 1440) + 1440) % 1440;
  const hour24 = Math.floor(clamped / 60);
  const minute = clamped % 60;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

export function formatRange(startMinuteOfDay: number, durationMinutes: number): string {
  const endTotal = startMinuteOfDay + durationMinutes;
  const endFormatted = formatMinuteOfDay(endTotal);
  const dayOverflow = endTotal > 1440 ? ' (+1d)' : '';
  return `${formatMinuteOfDay(startMinuteOfDay)} - ${endFormatted}${dayOverflow}`;
}

export function formatIntervalRange(startMinuteOfDay: number, endMinuteOfDay: number): string {
  return formatRange(startMinuteOfDay, Math.max(0, endMinuteOfDay - startMinuteOfDay));
}

export function formatDurationShort(totalMinutes: number): string {
  const clamped = Math.max(1, Math.round(totalMinutes));
  const days = Math.floor(clamped / 1440);
  const remAfterDays = clamped % 1440;
  const hours = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0 || parts.length === 0) parts.push(`${mins}m`);
  return parts.join(' ');
}

export function formatDueAtMillis(dueAtMillis?: number | null): string {
  if (dueAtMillis == null) return '';
  const d = new Date(dueAtMillis);
  const dk = formatDayKey(d);
  const today = getTodayDayKey();
  const tomorrow = shiftDayKey(today, 1);
  const timeStr = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (dk === today) return `Today · ${timeStr}`;
  if (dk === tomorrow) return `Tomorrow · ${timeStr}`;
  const dateStr = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
  return `${dateStr} · ${timeStr}`;
}

export function formatNotesForTimeBlock(
  task: Pick<TaskItem, 'notes' | 'subtasks'>,
  maxLength = CADENCE_LIMITS.NOTES_MAX,
): string {
  const cleanNotes = (task.notes ?? '').trim();
  const subtasks: SubtaskItem[] = task.subtasks ?? [];
  const checklistLines = subtasks
    .map((sub) => {
      const title = sub.title.trim();
      if (!title) return null;
      return sub.completed ? `[x] ${title}` : `[ ] ${title}`;
    })
    .filter((line): line is string => line !== null);

  let combined = cleanNotes;
  if (checklistLines.length > 0) {
    if (combined.length > 0) combined += '\n\n';
    combined += checklistLines.join('\n');
  }
  return combined.slice(0, maxLength);
}

export function startOfDayMillis(nowMillis: number): number {
  const d = new Date(nowMillis);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function endOfDayMillis(nowMillis: number): number {
  const d = new Date(nowMillis);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

export function isTaskOverdue(task: TaskItem, nowMillis = Date.now()): boolean {
  return !task.completed && task.dueAtMillis != null && task.dueAtMillis < nowMillis;
}

export function isTaskToday(task: TaskItem, nowMillis = Date.now()): boolean {
  if (task.completed) return false;
  if (task.dailyReminderEnabled || task.dailyReminderRandomEnabled) return true;
  if (task.dueAtMillis == null) return true;
  const endToday = endOfDayMillis(nowMillis);
  return task.dueAtMillis <= endToday;
}

export function isTaskUpcoming(task: TaskItem, nowMillis = Date.now()): boolean {
  if (task.completed) return false;
  if (task.dueAtMillis == null) return false;
  return task.dueAtMillis > endOfDayMillis(nowMillis);
}

export function computeScopeCounts(
  tasks: TaskItem[],
  nowMillis = Date.now(),
): Record<TaskFilterScope, number> {
  let today = 0;
  let upcoming = 0;
  let overdue = 0;
  let completed = 0;

  for (const t of tasks) {
    if (t.completed) {
      completed += 1;
      continue;
    }
    if (isTaskToday(t, nowMillis)) today += 1;
    if (isTaskUpcoming(t, nowMillis)) upcoming += 1;
    if (isTaskOverdue(t, nowMillis)) overdue += 1;
  }

  return {
    TODAY: today,
    UPCOMING: upcoming,
    OVERDUE: overdue,
    ALL: tasks.length,
    COMPLETED: completed,
  };
}

export function filterAndSortTasks(
  tasks: TaskItem[],
  scope: TaskFilterScope,
  selectedPriority: TaskPriority | null,
  selectedCategory: string | null,
  searchQuery: string,
  nowMillis = Date.now(),
  selectedAimId: string | null = null,
): TaskItem[] {
  const q = searchQuery.trim().toLowerCase();
  const priorityOrder: Record<TaskPriority, number> = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2,
  };

  return tasks
    .filter((t) => {
      if (scope === 'TODAY' && !isTaskToday(t, nowMillis)) return false;
      if (scope === 'UPCOMING' && !isTaskUpcoming(t, nowMillis)) return false;
      if (scope === 'OVERDUE' && !isTaskOverdue(t, nowMillis)) return false;
      if (scope === 'COMPLETED' && !t.completed) return false;
      if (selectedPriority && t.priority !== selectedPriority) return false;
      if (selectedCategory && t.category.toLowerCase() !== selectedCategory.toLowerCase()) {
        return false;
      }
      if (selectedAimId === '__UNASSIGNED__') {
        if (t.aimId) return false;
      } else if (selectedAimId) {
        if (t.aimId !== selectedAimId) return false;
      }
      if (q) {
        const match =
          t.title.toLowerCase().includes(q) ||
          t.notes.toLowerCase().includes(q) ||
          t.category.toLowerCase().includes(q) ||
          (t.subtasks ?? []).some((sub) => sub.title.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      const aOver = isTaskOverdue(a, nowMillis) ? 0 : 1;
      const bOver = isTaskOverdue(b, nowMillis) ? 0 : 1;
      if (aOver !== bOver) return aOver - bOver;
      if (priorityOrder[a.priority] !== priorityOrder[b.priority]) {
        return priorityOrder[a.priority] - priorityOrder[b.priority];
      }
      const aDue = a.dueAtMillis ?? Number.MAX_SAFE_INTEGER;
      const bDue = b.dueAtMillis ?? Number.MAX_SAFE_INTEGER;
      return aDue - bDue;
    });
}

export interface WeeklyBarPoint {
  dayKey: string;
  label: string;
  completedCount: number;
}

export interface DashboardMetrics {
  todayTotal: number;
  todayCompleted: number;
  todayPercentage: number;
  activeTotal: number;
  completedTotal: number;
  overdueCount: number;
  highPriorityActive: number;
  mediumPriorityActive: number;
  lowPriorityActive: number;
  weeklySeries: WeeklyBarPoint[];
  focusTasks: TaskItem[];
}

export function computeDashboardMetrics(
  tasks: TaskItem[],
  nowMillis = Date.now(),
): DashboardMetrics {
  const todayStart = startOfDayMillis(nowMillis);
  const todayEnd = endOfDayMillis(nowMillis);

  let activeTotal = 0;
  let completedTotal = 0;
  let overdueCount = 0;
  let highPriorityActive = 0;
  let mediumPriorityActive = 0;
  let lowPriorityActive = 0;

  const todayPoolIds = new Set<string>();
  let todayCompleted = 0;

  const todayKey = formatDayKey(new Date(nowMillis));
  const weekKeys: string[] = [];
  for (let i = 6; i >= 0; i--) {
    weekKeys.push(shiftDayKey(todayKey, -i));
  }
  const countsByDay: Record<string, number> = {};
  for (const k of weekKeys) countsByDay[k] = 0;

  for (const t of tasks) {
    const dueToday = t.dueAtMillis != null && t.dueAtMillis >= todayStart && t.dueAtMillis <= todayEnd;
    if (t.completed) {
      completedTotal += 1;
      const doneAt =
        t.completedAtMillis ??
        t.updatedAt?.toDate().getTime() ??
        t.localUpdatedAtMillis ??
        null;
      if (doneAt != null) {
        const completedKey = formatDayKey(new Date(doneAt));
        if (completedKey in countsByDay) {
          countsByDay[completedKey] += 1;
        }
      }
      if (dueToday || (doneAt != null && doneAt >= todayStart && doneAt <= todayEnd)) {
        todayPoolIds.add(t.id);
        todayCompleted += 1;
      }
    } else {
      activeTotal += 1;
      if (isTaskOverdue(t, nowMillis)) overdueCount += 1;
      if (t.priority === 'HIGH') highPriorityActive += 1;
      if (t.priority === 'MEDIUM') mediumPriorityActive += 1;
      if (t.priority === 'LOW') lowPriorityActive += 1;
      if (
        dueToday ||
        t.dailyReminderEnabled ||
        t.dailyReminderRandomEnabled ||
        t.dueAtMillis == null
      ) {
        todayPoolIds.add(t.id);
      }
    }
  }

  const todayTotal = todayPoolIds.size;
  const todayPercentage =
    todayTotal === 0
      ? completedTotal > 0 && activeTotal === 0
        ? 100
        : 0
      : Math.round((todayCompleted / todayTotal) * 100);

  const weeklySeries: WeeklyBarPoint[] = weekKeys.map((dayKey) => {
    const d = parseDayKey(dayKey);
    const label = d ? d.toLocaleDateString('en-US', { weekday: 'short' }) : dayKey;
    return {
      dayKey,
      label,
      completedCount: countsByDay[dayKey] ?? 0,
    };
  });

  const focusTasks = filterAndSortTasks(tasks, 'ALL', null, null, '', nowMillis)
    .filter((t) => !t.completed)
    .slice(0, 5);

  return {
    todayTotal,
    todayCompleted,
    todayPercentage,
    activeTotal,
    completedTotal,
    overdueCount,
    highPriorityActive,
    mediumPriorityActive,
    lowPriorityActive,
    weeklySeries,
    focusTasks,
  };
}

export interface JournalMetrics {
  totalEntries: number;
  currentStreak: number;
  longestStreak: number;
  entriesThisWeek: number;
  hasTodayEntry: boolean;
  pinnedCount: number;
  moodCounts: Partial<Record<JournalMood, number>>;
}

export function computeJournalMetrics(
  entries: JournalEntryItem[],
  todayKey = getTodayDayKey(),
): JournalMetrics {
  const uniqueDays = Array.from(new Set(entries.map((e) => e.dayKey))).sort();
  const daySet = new Set(uniqueDays);

  let currentStreak = 0;
  let cursor = daySet.has(todayKey) ? todayKey : shiftDayKey(todayKey, -1);
  while (daySet.has(cursor)) {
    currentStreak += 1;
    cursor = shiftDayKey(cursor, -1);
  }

  let longestStreak = 0;
  let run = 0;
  let prevDay = '';
  for (const dk of uniqueDays) {
    if (prevDay && shiftDayKey(prevDay, 1) === dk) {
      run += 1;
    } else {
      run = 1;
    }
    longestStreak = Math.max(longestStreak, run);
    prevDay = dk;
  }

  const weekStartKey = shiftDayKey(todayKey, -6);
  let entriesThisWeek = 0;
  let pinnedCount = 0;
  const moodCounts: Partial<Record<JournalMood, number>> = {};

  for (const e of entries) {
    if (e.dayKey >= weekStartKey && e.dayKey <= todayKey) {
      entriesThisWeek += 1;
    }
    if (e.pinned) pinnedCount += 1;
    moodCounts[e.mood] = (moodCounts[e.mood] ?? 0) + 1;
  }

  return {
    totalEntries: entries.length,
    currentStreak,
    longestStreak,
    entriesThisWeek,
    hasTodayEntry: daySet.has(todayKey),
    pinnedCount,
    moodCounts,
  };
}

export function filterAndSortJournalEntries(
  entries: JournalEntryItem[],
  selectedMood: JournalMood | null = null,
  searchQuery = '',
): JournalEntryItem[] {
  const q = searchQuery.trim().toLowerCase();
  return [...entries]
    .filter((e) => {
      if (selectedMood && e.mood !== selectedMood) return false;
      if (q) {
        const match =
          e.title.toLowerCase().includes(q) ||
          e.content.toLowerCase().includes(q) ||
          e.gratitude.toLowerCase().includes(q) ||
          e.promptAnswer.toLowerCase().includes(q) ||
          e.tags.some((tag) => tag.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.dayKey.localeCompare(a.dayKey);
    });
}

export interface MonthGridCell {
  dayKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}

export function buildMonthGrid(year: number, monthIndex: number): MonthGridCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const mondayFirstOffset = (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - mondayFirstOffset);

  const cells: MonthGridCell[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    cells.push({
      dayKey: formatDayKey(d),
      dayNumber: d.getDate(),
      inCurrentMonth: d.getMonth() === monthIndex,
    });
  }
  return cells;
}

export function buildCalendarTasksByDay(
  tasks: TaskItem[],
  todayKey = getTodayDayKey(),
): Record<string, TaskItem[]> {
  const grouped: Record<string, TaskItem[]> = {};
  const horizonKey = shiftDayKey(todayKey, 60);

  for (const task of tasks) {
    const deadlineKey = task.dueAtMillis != null ? formatDayKey(new Date(task.dueAtMillis)) : null;
    if (deadlineKey) {
      if (!grouped[deadlineKey]) grouped[deadlineKey] = [];
      if (!grouped[deadlineKey].some((t) => t.id === task.id)) {
        grouped[deadlineKey].push(task);
      }
    }
    if ((task.dailyReminderEnabled || task.dailyReminderRandomEnabled) && !task.completed) {
      const endKey =
        deadlineKey && deadlineKey < todayKey
          ? null
          : deadlineKey && deadlineKey < horizonKey
            ? deadlineKey
            : horizonKey;
      if (endKey) {
        let cursor = todayKey;
        let guard = 0;
        while (guard <= 60) {
          if (!grouped[cursor]) grouped[cursor] = [];
          if (!grouped[cursor].some((t) => t.id === task.id)) {
            grouped[cursor].push(task);
          }
          if (cursor === endKey) break;
          cursor = shiftDayKey(cursor, 1);
          guard += 1;
        }
      }
    }
  }
  return grouped;
}

// ==========================================
// SUBTASK COMPLETION LOCK HELPERS
// ==========================================

export function getSubtaskProgress(task: Pick<TaskItem, 'subtasks'>): {
  done: number;
  total: number;
} {
  const list = task.subtasks ?? [];
  const done = list.filter((s) => s.completed).length;
  return { done, total: list.length };
}

export function hasIncompleteSubtasks(task: Pick<TaskItem, 'subtasks'>): boolean {
  return (task.subtasks ?? []).some((s) => !s.completed);
}

export function canCompleteTask(task: Pick<TaskItem, 'completed' | 'subtasks'>): boolean {
  if (task.completed) return true;
  return !hasIncompleteSubtasks(task);
}

// ==========================================
// TIME BLOCK OVERLAP & TIMELINE HELPERS
// ==========================================

function dayKeyToEpochDays(dayKey: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return 0;
  const [y, m, d] = dayKey.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function findOverlappingTimeBlock(
  candidateDayKey: string,
  startMinuteOfDay: number,
  durationMinutes: number,
  blocks: TimeBlockItem[],
  excludeBlockId?: string | null,
): TimeBlockItem | null {
  const candStartAbs = dayKeyToEpochDays(candidateDayKey) * 1440 + startMinuteOfDay;
  const candEndAbs = candStartAbs + Math.max(CADENCE_LIMITS.DURATION_MIN, durationMinutes);

  const sorted = [...blocks].sort((a, b) => {
    if (a.dayKey !== b.dayKey) return a.dayKey.localeCompare(b.dayKey);
    return a.startMinuteOfDay - b.startMinuteOfDay;
  });

  for (const existing of sorted) {
    if (excludeBlockId && existing.id === excludeBlockId) continue;
    const exStartAbs = dayKeyToEpochDays(existing.dayKey) * 1440 + existing.startMinuteOfDay;
    const exEndAbs = exStartAbs + Math.max(CADENCE_LIMITS.DURATION_MIN, existing.durationMinutes);
    if (candStartAbs < exEndAbs && exStartAbs < candEndAbs) {
      return existing;
    }
  }
  return null;
}

export function findNextBlockStartAfter(
  candidateDayKey: string,
  startMinuteOfDay: number,
  blocks: TimeBlockItem[],
  excludeBlockId?: string | null,
): number | null {
  const candStartAbs = dayKeyToEpochDays(candidateDayKey) * 1440 + startMinuteOfDay;
  const dayStartAbs = dayKeyToEpochDays(candidateDayKey) * 1440;
  let earliestRelEnd: number | null = null;

  for (const b of blocks) {
    if (excludeBlockId && b.id === excludeBlockId) continue;
    const bStartAbs = dayKeyToEpochDays(b.dayKey) * 1440 + b.startMinuteOfDay;
    if (bStartAbs > candStartAbs) {
      const relStart = bStartAbs - dayStartAbs;
      if (earliestRelEnd === null || relStart < earliestRelEnd) {
        earliestRelEnd = relStart;
      }
    }
  }
  return earliestRelEnd;
}

export function findFirstAvailableSlot(
  dayKey: string,
  preferredStartMinute: number,
  desiredDurationMinutes: number,
  blocks: TimeBlockItem[],
  windowStart = 0,
  windowEnd = 1440,
  excludeBlockId?: string | null,
): { startMinute: number; durationMinutes: number } | null {
  const dur = Math.max(CADENCE_LIMITS.DURATION_MIN, desiredDurationMinutes);
  if (
    !findOverlappingTimeBlock(dayKey, preferredStartMinute, dur, blocks, excludeBlockId)
  ) {
    return { startMinute: preferredStartMinute, durationMinutes: dur };
  }

  const entries = buildDayTimelineEntries(dayKey, blocks, windowStart, windowEnd, dur);
  const gaps = entries.filter((e): e is TimelineGapEntry => e.kind === 'gap');

  // Prefer gaps at or after preferredStartMinute first, then earlier gaps in the day
  const exactFitLater = gaps.find(
    (g) => g.startMinute >= preferredStartMinute && g.durationMinutes >= dur,
  );
  if (exactFitLater) {
    return { startMinute: exactFitLater.startMinute, durationMinutes: dur };
  }

  const exactFitAny = gaps.find((g) => g.durationMinutes >= dur);
  if (exactFitAny) {
    return { startMinute: exactFitAny.startMinute, durationMinutes: dur };
  }

  // Fallback to largest available gap in the planning window
  const largest = [...gaps].sort((a, b) => b.durationMinutes - a.durationMinutes)[0];
  if (largest) {
    return { startMinute: largest.startMinute, durationMinutes: largest.durationMinutes };
  }

  return null;
}

export interface TimelineGapEntry {
  kind: 'gap';
  key: string;
  startMinute: number;
  endMinute: number;
  durationMinutes: number;
  isPartialGap: boolean;
}

export interface TimelineBlockEntry {
  kind: 'block';
  key: string;
  block: TimeBlockItem;
  visibleStart: number;
  visibleEnd: number;
  isCarryOver: boolean;
  overlapsPrevious: boolean;
}

export type TimelineEntry = TimelineGapEntry | TimelineBlockEntry;

export function buildDayTimelineEntries(
  dayKey: string,
  blocks: TimeBlockItem[],
  windowStart: number,
  windowEnd: number,
  slotMinutes: number,
): TimelineEntry[] {
  const step = Math.max(CADENCE_LIMITS.DURATION_MIN, Math.min(1440, Math.round(slotMinutes)));
  const effStart = Math.max(0, Math.min(1435, windowStart));
  const effEnd = Math.max(effStart + CADENCE_LIMITS.DURATION_MIN, Math.min(1440, windowEnd));
  const targetDayAbs = dayKeyToEpochDays(dayKey) * 1440;

  interface PositionedBlock {
    block: TimeBlockItem;
    relStart: number;
    relEnd: number;
    isCarryOver: boolean;
  }

  const overlappingWindow: PositionedBlock[] = [];
  for (const b of blocks) {
    const bStartAbs = dayKeyToEpochDays(b.dayKey) * 1440 + b.startMinuteOfDay;
    const bEndAbs = bStartAbs + Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
    const relStart = bStartAbs - targetDayAbs;
    const relEnd = bEndAbs - targetDayAbs;
    if (relEnd > effStart && relStart < effEnd) {
      overlappingWindow.push({
        block: b,
        relStart,
        relEnd,
        isCarryOver: b.dayKey !== dayKey,
      });
    }
  }

  overlappingWindow.sort((a, b) => a.relStart - b.relStart || a.relEnd - b.relEnd);

  const entries: TimelineEntry[] = [];
  let cursor = effStart;

  const emitGaps = (fromMinute: number, toMinute: number) => {
    let g = Math.max(effStart, fromMinute);
    const limit = Math.min(effEnd, toMinute);
    while (g < limit) {
      const nextGrid = effStart + (Math.floor((g - effStart) / step) + 1) * step;
      const sliceEnd = Math.min(limit, nextGrid, effEnd);
      const dur = sliceEnd - g;
      if (dur >= CADENCE_LIMITS.DURATION_MIN) {
        entries.push({
          kind: 'gap',
          key: `gap_${g}_${sliceEnd}`,
          startMinute: g,
          endMinute: sliceEnd,
          durationMinutes: dur,
          isPartialGap: dur < step,
        });
      }
      g = sliceEnd;
    }
  };

  for (const item of overlappingWindow) {
    const visStart = Math.max(effStart, item.relStart);
    const visEnd = Math.min(effEnd, item.relEnd);

    if (visStart > cursor) {
      emitGaps(cursor, visStart);
    }

    entries.push({
      kind: 'block',
      key: `blk_${item.block.id}_${item.isCarryOver ? 'carry' : 'day'}`,
      block: item.block,
      visibleStart: visStart,
      visibleEnd: visEnd,
      isCarryOver: item.isCarryOver,
      overlapsPrevious: item.relStart < cursor,
    });

    cursor = Math.max(cursor, visEnd);
  }

  if (cursor < effEnd) {
    emitGaps(cursor, effEnd);
  }

  return entries;
}

export function findTimelineEntryForMinute(
  entries: TimelineEntry[],
  targetMinute: number,
): TimelineEntry | null {
  if (entries.length === 0) return null;
  for (const entry of entries) {
    const start = entry.kind === 'gap' ? entry.startMinute : entry.visibleStart;
    const end = entry.kind === 'gap' ? entry.endMinute : entry.visibleEnd;
    if (targetMinute >= start && targetMinute < end) {
      return entry;
    }
  }
  for (const entry of entries) {
    const start = entry.kind === 'gap' ? entry.startMinute : entry.visibleStart;
    if (start >= targetMinute) {
      return entry;
    }
  }
  return entries[entries.length - 1] ?? null;
}

// ==========================================
// AIMS (LONG-TERM GOALS) HELPERS
// ==========================================

export interface AimProgressMetrics {
  doneMilestones: number;
  totalMilestones: number;
  totalTasks: number;
  completedTasks: number;
  activeTasks: number;
  overdueTasks: number;
  doneSubtasks: number;
  totalSubtasks: number;
  blockCount: number;
  scheduledMinutes: number;
  completedMinutes: number;
  overallPercent: number;
}

export function computeAimProgress(
  aim: AimItem,
  tasks: TaskItem[],
  blocks: TimeBlockItem[],
  nowMillis = Date.now(),
): AimProgressMetrics {
  const milestones = aim.milestones ?? [];
  const doneMilestones = milestones.filter((m) => m.completed).length;
  const totalMilestones = milestones.length;

  const linkedTasks = tasks.filter((t) => t.aimId === aim.id);
  const linkedTaskIdSet = new Set(linkedTasks.map((t) => t.id));

  let completedTasks = 0;
  let activeTasks = 0;
  let overdueTasks = 0;
  let doneSubtasks = 0;
  let totalSubtasks = 0;

  for (const t of linkedTasks) {
    if (t.completed) {
      completedTasks += 1;
    } else {
      activeTasks += 1;
      if (isTaskOverdue(t, nowMillis)) overdueTasks += 1;
    }
    const subProg = getSubtaskProgress(t);
    doneSubtasks += subProg.done;
    totalSubtasks += subProg.total;
  }

  const linkedBlocks = blocks.filter(
    (b) => b.aimId === aim.id || (b.linkedTaskId != null && linkedTaskIdSet.has(b.linkedTaskId)),
  );
  let scheduledMinutes = 0;
  let completedMinutes = 0;
  for (const b of linkedBlocks) {
    const dur = Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
    scheduledMinutes += dur;
    if (b.completed) completedMinutes += dur;
  }

  let overallPercent = 0;
  if (aim.status === 'ACHIEVED') {
    overallPercent = 100;
  } else {
    const totalUnits = totalMilestones + linkedTasks.length;
    const doneUnits = doneMilestones + completedTasks;
    if (totalUnits > 0) {
      overallPercent = Math.round((doneUnits / totalUnits) * 100);
    } else if (scheduledMinutes > 0) {
      overallPercent = Math.round((completedMinutes / scheduledMinutes) * 100);
    }
  }

  return {
    doneMilestones,
    totalMilestones,
    totalTasks: linkedTasks.length,
    completedTasks,
    activeTasks,
    overdueTasks,
    doneSubtasks,
    totalSubtasks,
    blockCount: linkedBlocks.length,
    scheduledMinutes,
    completedMinutes,
    overallPercent,
  };
}

export function normalizeAimHorizonYears(
  horizon: AimHorizon,
  rawYears?: number | null,
): number | null {
  if (horizon !== 'YEARS') return null;
  const parsed =
    typeof rawYears === 'number' && Number.isFinite(rawYears) ? Math.round(rawYears) : 5;
  return Math.max(
    CADENCE_LIMITS.AIM_YEARS_MIN,
    Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, parsed),
  );
}

export function formatAimHorizonLabel(
  horizon: AimHorizon,
  horizonYears?: number | null,
): string {
  switch (horizon) {
    case '1M':
      return '1 Month';
    case '3M':
      return '3 Months';
    case '6M':
      return '6 Months';
    case '1Y':
      return '1 Year';
    case 'YEARS': {
      const yrs = normalizeAimHorizonYears('YEARS', horizonYears) ?? 5;
      return `${yrs} Years`;
    }
    case 'ONGOING':
      return 'Ongoing Vision';
  }
}

export function formatAimHorizonShort(
  horizon: AimHorizon,
  horizonYears?: number | null,
): string {
  switch (horizon) {
    case '1M':
      return '1M';
    case '3M':
      return '3M';
    case '6M':
      return '6M';
    case '1Y':
      return '1Y';
    case 'YEARS': {
      const yrs = normalizeAimHorizonYears('YEARS', horizonYears) ?? 5;
      return `${yrs}Y`;
    }
    case 'ONGOING':
      return 'Ongoing';
  }
}

export function filterAndSortAims(
  aims: AimItem[],
  statusFilter: AimStatus | 'ALL' = 'ALL',
  categoryFilter: string | null = null,
  horizonFilter: AimHorizon | 'ALL' = 'ALL',
  searchQuery = '',
  maxHorizonYears: number | null = null,
): AimItem[] {
  const q = searchQuery.trim().toLowerCase();
  const statusOrder: Record<AimStatus, number> = {
    ACTIVE: 0,
    PAUSED: 1,
    ACHIEVED: 2,
  };
  const priorityOrder: Record<TaskPriority, number> = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2,
  };
  const horizonOrder: Record<AimHorizon, number> = {
    '1M': 0,
    '3M': 1,
    '6M': 2,
    '1Y': 3,
    YEARS: 4,
    ONGOING: 5,
  };

  return [...aims]
    .filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (categoryFilter && a.category.trim().toLowerCase() !== categoryFilter.trim().toLowerCase()) {
        return false;
      }
      if (horizonFilter !== 'ALL' && a.horizon !== horizonFilter) return false;
      if (horizonFilter === 'YEARS' && maxHorizonYears != null) {
        const yrs = normalizeAimHorizonYears('YEARS', a.horizonYears) ?? 5;
        if (yrs > maxHorizonYears) return false;
      }
      if (q) {
        const horizonText = formatAimHorizonLabel(a.horizon, a.horizonYears).toLowerCase();
        const horizonShort = formatAimHorizonShort(a.horizon, a.horizonYears).toLowerCase();
        const match =
          a.title.toLowerCase().includes(q) ||
          a.description.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          horizonText.includes(q) ||
          horizonShort.includes(q) ||
          (a.milestones ?? []).some((m) => m.title.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (statusOrder[a.status] !== statusOrder[b.status]) {
        return statusOrder[a.status] - statusOrder[b.status];
      }
      if (priorityOrder[a.priority] !== priorityOrder[b.priority]) {
        return priorityOrder[a.priority] - priorityOrder[b.priority];
      }
      if (horizonOrder[a.horizon] !== horizonOrder[b.horizon]) {
        return horizonOrder[a.horizon] - horizonOrder[b.horizon];
      }
      if (a.horizon === 'YEARS' && b.horizon === 'YEARS') {
        const aYrs = normalizeAimHorizonYears('YEARS', a.horizonYears) ?? 5;
        const bYrs = normalizeAimHorizonYears('YEARS', b.horizonYears) ?? 5;
        if (aYrs !== bYrs) return aYrs - bYrs;
      }
      const aDate = a.targetDateKey ?? '9999-12-31';
      const bDate = b.targetDateKey ?? '9999-12-31';
      if (aDate !== bDate) return aDate.localeCompare(bDate);
      return a.title.localeCompare(b.title);
    });
}

export interface AimCategoryGroup {
  category: string;
  aims: AimItem[];
  activeCount: number;
  achievedCount: number;
  avgProgressPercent: number;
}

export function groupAimsByCategory(
  aims: AimItem[],
  progressByAimId: Record<string, AimProgressMetrics>,
): AimCategoryGroup[] {
  const map = new Map<string, { label: string; aims: AimItem[] }>();
  for (const aim of aims) {
    const label = aim.category.trim() || 'Personal';
    const key = label.toLowerCase();
    const bucket = map.get(key);
    if (bucket) {
      bucket.aims.push(aim);
    } else {
      map.set(key, { label, aims: [aim] });
    }
  }

  return Array.from(map.values())
    .map(({ label, aims: groupAims }) => {
      let activeCount = 0;
      let achievedCount = 0;
      let sumPct = 0;
      for (const a of groupAims) {
        if (a.status === 'ACTIVE') activeCount += 1;
        if (a.status === 'ACHIEVED') achievedCount += 1;
        sumPct += progressByAimId[a.id]?.overallPercent ?? 0;
      }
      return {
        category: label,
        aims: groupAims,
        activeCount,
        achievedCount,
        avgProgressPercent: groupAims.length > 0 ? Math.round(sumPct / groupAims.length) : 0,
      };
    })
    .sort((a, b) => b.activeCount - a.activeCount || a.category.localeCompare(b.category));
}

// ==========================================
// INPUT FORMATTING, REORDER, CHECKLIST & RANDOM REMINDER HELPERS
// ==========================================

export function capitalizeLeadingLetter(value: string): string {
  if (!value) return value;
  return value.replace(/^(\s*)(\p{Ll})/u, (_, ws: string, letter: string) => `${ws}${letter.toUpperCase()}`);
}

export function reorderListItems<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function computeDailyRandomReminderSlots(
  taskId: string,
  dayKey: string,
  count = 2,
  startHour = 9,
  endHour = 21,
): number[] {
  const safeCount = Math.max(1, Math.min(6, Math.round(count)));
  const safeStartHr = Math.max(0, Math.min(23, Math.round(startHour)));
  const safeEndHr = Math.max(safeStartHr, Math.min(23, Math.round(endHour)));

  const startMin = safeStartHr * 60;
  const endMin =
    safeEndHr > safeStartHr
      ? Math.min(1439, safeEndHr * 60)
      : Math.min(1439, safeStartHr * 60 + 59);
  const totalSpan = Math.max(1, endMin - startMin + 1);

  const seedStr = `${taskId}|${dayKey}|${safeCount}|${safeStartHr}|${safeEndHr}`;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }

  const nextRand = () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const slots: number[] = [];
  const used = new Set<number>();

  for (let i = 0; i < safeCount; i++) {
    const bucketStart = startMin + Math.floor((i * totalSpan) / safeCount);
    const bucketEnd = Math.max(
      bucketStart,
      startMin + Math.floor(((i + 1) * totalSpan) / safeCount) - 1,
    );
    const bucketLen = Math.max(1, bucketEnd - bucketStart + 1);
    let candidate = Math.min(endMin, bucketStart + Math.floor(nextRand() * bucketLen));
    while (used.has(candidate) && candidate < endMin) {
      candidate += 1;
    }
    while (used.has(candidate) && candidate > startMin) {
      candidate -= 1;
    }
    if (!used.has(candidate)) {
      used.add(candidate);
      slots.push(candidate);
    }
  }

  return slots.sort((a, b) => a - b);
}

export interface NoteChecklistLine {
  lineIndex: number;
  text: string;
  isChecklist: boolean;
  checked: boolean;
  rawLine: string;
}

const NOTE_CHECKLIST_RE = /^(\s*(?:[-*]\s*)?)\[([ xX]?)\]\s*(.*)$/;

export function parseNoteChecklistLines(notes: string): NoteChecklistLine[] {
  if (!notes) return [];
  return notes.split(/\r?\n/).map((rawLine, lineIndex) => {
    const match = NOTE_CHECKLIST_RE.exec(rawLine);
    if (match) {
      const marker = match[2] ?? '';
      return {
        lineIndex,
        text: match[3] ?? '',
        isChecklist: true,
        checked: marker.toLowerCase() === 'x',
        rawLine,
      };
    }
    return {
      lineIndex,
      text: rawLine,
      isChecklist: false,
      checked: false,
      rawLine,
    };
  });
}

export function toggleNoteChecklistLine(notes: string, lineIndex: number): string {
  const lines = (notes || '').split(/\r?\n/);
  if (lineIndex < 0 || lineIndex >= lines.length) return notes;
  const match = NOTE_CHECKLIST_RE.exec(lines[lineIndex]);
  if (!match) return notes;
  const prefix = match[1] ?? '';
  const currentlyChecked = (match[2] ?? '').toLowerCase() === 'x';
  const body = match[3] ?? '';
  lines[lineIndex] = `${prefix}[${currentlyChecked ? ' ' : 'x'}] ${body}`;
  return lines.join('\n');
}

export function appendNoteChecklistLine(
  notes: string,
  text: string,
  maxLength = CADENCE_LIMITS.NOTES_MAX,
): string {
  const clean = text.trim();
  if (!clean) return notes;
  const entry = `[ ] ${clean}`;
  const trimmedNotes = (notes ?? '').trimEnd();
  const next = trimmedNotes ? `${trimmedNotes}\n${entry}` : entry;
  return next.slice(0, maxLength);
}


