import type {
  JournalEntryItem,
  JournalMood,
  SubtaskItem,
  TaskFilterScope,
  TaskItem,
  TaskPriority,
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
  const dayOverflow = endTotal >= 1440 ? ' (+1d)' : '';
  return `${formatMinuteOfDay(startMinuteOfDay)} – ${endFormatted}${dayOverflow}`;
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
  if (task.dailyReminderEnabled) return true;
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
      if (dueToday || t.dailyReminderEnabled || t.dueAtMillis == null) {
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
    if (task.dailyReminderEnabled && !task.completed) {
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
