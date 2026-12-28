import type {
  AimHorizon,
  AimItem,
  AimStatus,
  DailyTaskLogEntry,
  JournalEntryItem,
  JournalMood,
  LedgerEntryItem,
  LedgerEntryType,
  ProjectedSubtaskEntry,
  SubtaskChildItem,
  SubtaskItem,
  TaskFilterScope,
  TaskItem,
  TaskPriority,
  TimeBlockItem,
  WeeklyArchivedTask,
  WeeklyDailySummary,
  WeeklyProgressSnapshot,
  WeeklyReflectionSummary,
  WeeklyTimeBlockSummary,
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

export const DEFAULT_DEADLINE_MINUTE = 1439; // 11:59 PM

export function combineDateTimeDefaultEndOfDay(
  dateStr: string,
  timeStr?: string | null,
): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) return null;
  const [y, m, d] = dateStr.trim().split('-').map(Number);
  const cleanTime = (timeStr ?? '').trim();
  let hours = 23;
  let minutes = 59;
  if (cleanTime) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(cleanTime);
    if (match) {
      hours = Math.max(0, Math.min(23, Number(match[1])));
      minutes = Math.max(0, Math.min(59, Number(match[2])));
    }
  }
  return new Date(y, m - 1, d, hours, minutes, 0, 0).getTime();
}

export function minutesToTimeInput(minuteOfDay?: number | null): string {
  if (minuteOfDay == null || !Number.isFinite(minuteOfDay)) return '';
  const clamped = Math.max(0, Math.min(1439, Math.round(minuteOfDay)));
  const h = String(Math.floor(clamped / 60)).padStart(2, '0');
  const m = String(clamped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function timeInputToMinutes(timeStr?: string | null): number | null {
  const clean = (timeStr ?? '').trim();
  if (!clean) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(clean);
  if (!match) return null;
  const h = Math.max(0, Math.min(23, Number(match[1])));
  const m = Math.max(0, Math.min(59, Number(match[2])));
  return h * 60 + m;
}

export function isAimInternalTask(task: TaskItem): boolean {
  if (task.manualActive || task.dueAtMillis != null) return false;
  return Boolean(task.aimOnly || task.milestoneId);
}

export function isTaskOverdue(task: TaskItem, nowMillis = Date.now()): boolean {
  if (isGeneralTask(task)) return false;
  return !task.completed && task.dueAtMillis != null && task.dueAtMillis < nowMillis;
}

export function isTaskToday(task: TaskItem, nowMillis = Date.now()): boolean {
  const dayKey = formatDayKey(new Date(nowMillis));
  if (isGeneralTask(task)) return !isTaskCompletedForDay(task, dayKey);
  if (task.completed) return false;
  if (isTaskOverdue(task, nowMillis)) return false;
  if (task.dailyReminderEnabled || task.dailyReminderRandomEnabled) return true;
  if (task.dueAtMillis == null) return Boolean(task.manualActive);
  const endToday = endOfDayMillis(nowMillis);
  return task.dueAtMillis <= endToday;
}

export function isTaskUpcoming(task: TaskItem, nowMillis = Date.now()): boolean {
  if (isGeneralTask(task)) return false;
  if (task.completed) return false;
  if (isTaskOverdue(task, nowMillis)) return false;
  if (task.dueAtMillis == null) return false;
  return task.dueAtMillis > endOfDayMillis(nowMillis);
}

export function computeScopeCounts(
  tasks: TaskItem[],
  nowMillis = Date.now(),
): Record<TaskFilterScope, number> {
  const todayKey = formatDayKey(new Date(nowMillis));
  let today = 0;
  let general = 0;
  let upcoming = 0;
  let overdue = 0;
  let completed = 0;

  for (const t of tasks) {
    if (isGeneralTask(t)) {
      general += 1;
      if (isTaskCompletedForDay(t, todayKey)) {
        completed += 1;
      } else {
        today += 1;
      }
      continue;
    }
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
    GENERAL: general,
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

  const todayKey = formatDayKey(new Date(nowMillis));
  return tasks
    .filter((t) => {
      const doneForToday = isTaskCompletedForDay(t, todayKey);
      if (scope === 'TODAY' && !isTaskToday(t, nowMillis)) return false;
      if (scope === 'GENERAL' && !isGeneralTask(t)) return false;
      if (scope === 'UPCOMING' && !isTaskUpcoming(t, nowMillis)) return false;
      if (scope === 'OVERDUE' && !isTaskOverdue(t, nowMillis)) return false;
      if (scope === 'COMPLETED' && !doneForToday) return false;
      const effPrio = resolveEffectiveTaskPriority(t);
      if (selectedPriority && effPrio !== selectedPriority) return false;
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
          (t.subtasks ?? []).some(
            (sub) =>
              sub.title.toLowerCase().includes(q) ||
              (sub.children ?? []).some((ch) => ch.title.toLowerCase().includes(q)),
          );
        if (!match) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const aDone = isTaskCompletedForDay(a, todayKey);
      const bDone = isTaskCompletedForDay(b, todayKey);
      if (aDone !== bDone) return aDone ? 1 : -1;
      const aHasOrder = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder);
      const bHasOrder = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder);
      if (aHasOrder || bHasOrder) {
        const ao = aHasOrder ? (a.sortOrder as number) : Number.MAX_SAFE_INTEGER;
        const bo = bHasOrder ? (b.sortOrder as number) : Number.MAX_SAFE_INTEGER;
        if (ao !== bo) return ao - bo;
      }
      const aOver = isTaskOverdue(a, nowMillis) ? 0 : 1;
      const bOver = isTaskOverdue(b, nowMillis) ? 0 : 1;
      if (aOver !== bOver) return aOver - bOver;
      const aPrio = resolveEffectiveTaskPriority(a);
      const bPrio = resolveEffectiveTaskPriority(b);
      if (priorityOrder[aPrio] !== priorityOrder[bPrio]) {
        return priorityOrder[aPrio] - priorityOrder[bPrio];
      }
      if (usesPriorityBySubtasks(a) || usesPriorityBySubtasks(b)) {
        const aCount = countTaskSubtaskSteps(a).total;
        const bCount = countTaskSubtaskSteps(b).total;
        if (aCount !== bCount) return bCount - aCount;
      }
      const aDue = a.dueAtMillis ?? Number.MAX_SAFE_INTEGER;
      const bDue = b.dueAtMillis ?? Number.MAX_SAFE_INTEGER;
      return aDue - bDue;
    });
}

export function sortTasksBySharedOrder(tasks: TaskItem[]): TaskItem[] {
  return [...tasks].sort((a, b) => {
    if (a.completed !== b.completed) return a.completed ? 1 : -1;
    const aHasOrder = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder);
    const bHasOrder = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder);
    if (aHasOrder || bHasOrder) {
      const ao = aHasOrder ? (a.sortOrder as number) : Number.MAX_SAFE_INTEGER;
      const bo = bHasOrder ? (b.sortOrder as number) : Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
    }
    const aCreated = a.localCreatedAtMillis ?? a.createdAt?.toDate().getTime() ?? 0;
    const bCreated = b.localCreatedAtMillis ?? b.createdAt?.toDate().getTime() ?? 0;
    if (aCreated !== bCreated) return aCreated - bCreated;
    return a.title.localeCompare(b.title);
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
  activeTodayCount: number;
  upcomingCount: number;
  completedTotal: number;
  overdueCount: number;
  highPriorityActive: number;
  mediumPriorityActive: number;
  lowPriorityActive: number;
  highPriorityToday: number;
  mediumPriorityToday: number;
  lowPriorityToday: number;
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
  let activeTodayCount = 0;
  let upcomingCount = 0;
  let completedTotal = 0;
  let overdueCount = 0;
  let highPriorityActive = 0;
  let mediumPriorityActive = 0;
  let lowPriorityActive = 0;
  let highPriorityToday = 0;
  let mediumPriorityToday = 0;
  let lowPriorityToday = 0;

  const todayPoolIds = new Set<string>();
  let todayCompleted = 0;

  const todayKey = formatDayKey(new Date(nowMillis));
  const currentWeekStart = getWeekStartSundayKey(todayKey);
  const weekKeys: string[] = [];
  for (let i = 0; i < 7; i++) {
    weekKeys.push(shiftDayKey(currentWeekStart, i));
  }
  const countsByDay: Record<string, number> = {};
  for (const k of weekKeys) countsByDay[k] = 0;

  for (const t of tasks) {
    const isGen = isGeneralTask(t);
    const doneToday = isTaskCompletedForDay(t, todayKey);
    const effPrio = resolveEffectiveTaskPriority(t);
    const dueToday = t.dueAtMillis != null && t.dueAtMillis >= todayStart && t.dueAtMillis <= todayEnd;
    if (isGen) {
      for (const lg of t.dailyLogs ?? []) {
        if (lg.completed && lg.dayKey in countsByDay) {
          countsByDay[lg.dayKey] += 1;
        }
      }
      todayPoolIds.add(t.id);
      if (doneToday) {
        todayCompleted += 1;
      } else {
        activeTodayCount += 1;
        if (effPrio === 'HIGH') highPriorityToday += 1;
        if (effPrio === 'MEDIUM') mediumPriorityToday += 1;
        if (effPrio === 'LOW') lowPriorityToday += 1;
      }
      continue;
    }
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
      const overdue = isTaskOverdue(t, nowMillis);
      const todayActive = isTaskToday(t, nowMillis);
      if (overdue) {
        overdueCount += 1;
      } else if (todayActive) {
        activeTodayCount += 1;
        if (effPrio === 'HIGH') highPriorityToday += 1;
        if (effPrio === 'MEDIUM') mediumPriorityToday += 1;
        if (effPrio === 'LOW') lowPriorityToday += 1;
        todayPoolIds.add(t.id);
      } else if (isTaskUpcoming(t, nowMillis)) {
        upcomingCount += 1;
      }
      if (effPrio === 'HIGH') highPriorityActive += 1;
      if (effPrio === 'MEDIUM') mediumPriorityActive += 1;
      if (effPrio === 'LOW') lowPriorityActive += 1;
    }
  }

  const todayTotal = todayPoolIds.size;
  const todayPercentage =
    todayTotal === 0 ? 0 : Math.min(100, Math.round((todayCompleted / todayTotal) * 100));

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
    .filter((t) => !isTaskCompletedForDay(t, todayKey))
    .slice(0, 5);

  return {
    todayTotal,
    todayCompleted,
    todayPercentage,
    activeTotal,
    activeTodayCount,
    upcomingCount,
    completedTotal,
    overdueCount,
    highPriorityActive,
    mediumPriorityActive,
    lowPriorityActive,
    highPriorityToday,
    mediumPriorityToday,
    lowPriorityToday,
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

  const weekStartKey = getWeekStartSundayKey(todayKey);
  const weekEndKey = getWeekEndSaturdayKey(todayKey);
  let entriesThisWeek = 0;
  let pinnedCount = 0;
  const moodCounts: Partial<Record<JournalMood, number>> = {};

  for (const e of entries) {
    if (e.dayKey >= weekStartKey && e.dayKey <= weekEndKey) {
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
  selectedCustomMood: string | null = null,
): JournalEntryItem[] {
  const q = searchQuery.trim().toLowerCase();
  const customFilter = selectedCustomMood?.trim().toLowerCase() ?? null;
  return [...entries]
    .filter((e) => {
      if (customFilter) {
        if (e.mood !== 'OTHER' || (e.customMood ?? '').trim().toLowerCase() !== customFilter) {
          return false;
        }
      } else if (selectedMood && e.mood !== selectedMood) {
        return false;
      }
      if (q) {
        const match =
          e.title.toLowerCase().includes(q) ||
          e.content.toLowerCase().includes(q) ||
          e.gratitude.toLowerCase().includes(q) ||
          (e.customMood?.toLowerCase().includes(q) ?? false) ||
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

export function buildMonthGrid(
  year: number,
  monthIndex: number,
  weekStartsOnSunday = true,
): MonthGridCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const offset = weekStartsOnSunday ? firstOfMonth.getDay() : (firstOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(year, monthIndex, 1 - offset);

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
  options?: { includeDailyFuture?: boolean },
): Record<string, TaskItem[]> {
  const grouped: Record<string, TaskItem[]> = {};
  const includeDailyFuture = Boolean(options?.includeDailyFuture);
  const horizonKey = shiftDayKey(todayKey, 60);
  const reminderHorizonKey = shiftDayKey(todayKey, 14);

  const addTask = (dk: string, task: TaskItem) => {
    if (!grouped[dk]) grouped[dk] = [];
    if (!grouped[dk].some((t) => t.id === task.id)) {
      grouped[dk].push(task);
    }
  };

  for (const task of tasks) {
    if (isGeneralTask(task)) {
      // Show Daily tasks on Today and on past dates with recorded activity
      addTask(todayKey, task);
      for (const lg of task.dailyLogs ?? []) {
        if (lg.completed || (lg.note && lg.note.trim().length > 0)) {
          addTask(lg.dayKey, task);
        }
      }
      if (includeDailyFuture) {
        let cursor = shiftDayKey(todayKey, 1);
        let guard = 0;
        while (guard < 60) {
          addTask(cursor, task);
          if (cursor === horizonKey) break;
          cursor = shiftDayKey(cursor, 1);
          guard += 1;
        }
      }
      continue;
    }

    const deadlineKey = task.dueAtMillis != null ? formatDayKey(new Date(task.dueAtMillis)) : null;
    if (deadlineKey) {
      addTask(deadlineKey, task);
    }
    const repeatsDailyReminder =
      (task.dailyReminderEnabled || task.dailyReminderRandomEnabled) && !task.completed;
    if (repeatsDailyReminder) {
      const endKey =
        deadlineKey && deadlineKey < todayKey
          ? null
          : deadlineKey && deadlineKey < reminderHorizonKey
            ? deadlineKey
            : reminderHorizonKey;
      if (endKey) {
        let cursor = todayKey;
        let guard = 0;
        while (guard <= 14) {
          addTask(cursor, task);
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
  const clampedStart = Math.max(
    windowStart,
    Math.min(Math.max(windowStart, windowEnd - dur), preferredStartMinute),
  );
  if (
    clampedStart >= windowStart &&
    clampedStart + dur <= Math.min(1440, windowEnd) &&
    !findOverlappingTimeBlock(dayKey, clampedStart, dur, blocks, excludeBlockId)
  ) {
    return { startMinute: clampedStart, durationMinutes: dur };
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

export interface MilestoneProgressMetrics {
  milestoneId: string;
  totalTasks: number;
  completedTasks: number;
  activeTasks: number;
  overdueTasks: number;
  doneSubtasks: number;
  totalSubtasks: number;
  scheduledMinutes: number;
  completedMinutes: number;
  logCount: number;
  latestProgressPercent: number | null;
  progressPercent: number;
}

export function computeMilestoneProgress(
  milestone: SubtaskItem,
  tasks: TaskItem[],
  blocks: TimeBlockItem[],
  journalEntries: JournalEntryItem[],
  nowMillis = Date.now(),
): MilestoneProgressMetrics {
  const linkedTasks = tasks.filter((t) => t.milestoneId === milestone.id);
  const linkedTaskIdSet = new Set(linkedTasks.map((t) => t.id));
  const todayKey = formatDayKey(new Date(nowMillis));

  let completedTasks = 0;
  let activeTasks = 0;
  let overdueTasks = 0;
  let doneSubtasks = 0;
  let totalSubtasks = 0;
  let taskFractionSum = 0;

  for (const t of linkedTasks) {
    const isDone = isTaskCompletedForDay(t, todayKey);
    const subProg = isGeneralTask(t) ? getSubtaskProgressForDay(t, todayKey) : getSubtaskProgress(t);
    doneSubtasks += subProg.done;
    totalSubtasks += subProg.total;

    if (isDone) {
      completedTasks += 1;
      taskFractionSum += 1;
    } else {
      activeTasks += 1;
      if (isTaskOverdue(t, nowMillis)) overdueTasks += 1;
      if (subProg.total > 0) {
        taskFractionSum += subProg.done / subProg.total;
      }
    }
  }

  const linkedBlocks = blocks.filter(
    (b) => b.linkedTaskId != null && linkedTaskIdSet.has(b.linkedTaskId),
  );
  let scheduledMinutes = 0;
  let completedMinutes = 0;
  for (const b of linkedBlocks) {
    const dur = Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
    scheduledMinutes += dur;
    if (b.completed) completedMinutes += dur;
  }

  const logs = journalEntries
    .filter((j) => j.milestoneId === milestone.id)
    .sort((a, b) => {
      if (a.dayKey !== b.dayKey) return b.dayKey.localeCompare(a.dayKey);
      const aTs = a.createdAt?.toDate().getTime() ?? a.localCreatedAtMillis ?? 0;
      const bTs = b.createdAt?.toDate().getTime() ?? b.localCreatedAtMillis ?? 0;
      return bTs - aTs;
    });

  const latestLoggedPct =
    logs.find((l) => typeof l.progressPercent === 'number')?.progressPercent ?? null;

  let progressPercent = 0;
  if (milestone.completed) {
    progressPercent = 100;
  } else if (linkedTasks.length > 0) {
    progressPercent = Math.round((taskFractionSum / linkedTasks.length) * 100);
  } else if (latestLoggedPct != null) {
    progressPercent = Math.max(0, Math.min(100, Math.round(latestLoggedPct)));
  }

  return {
    milestoneId: milestone.id,
    totalTasks: linkedTasks.length,
    completedTasks,
    activeTasks,
    overdueTasks,
    doneSubtasks,
    totalSubtasks,
    scheduledMinutes,
    completedMinutes,
    logCount: logs.length,
    latestProgressPercent: latestLoggedPct,
    progressPercent,
  };
}

export interface MilestoneTimelineEvent {
  id: string;
  kind: 'journal' | 'task_done' | 'milestone_done';
  dayKey: string;
  timestampMillis: number;
  title: string;
  subtitle?: string;
  progressPercent?: number | null;
  journalEntry?: JournalEntryItem;
  task?: TaskItem;
}

export function buildMilestoneTimeline(
  milestone: SubtaskItem,
  tasks: TaskItem[],
  journalEntries: JournalEntryItem[],
): MilestoneTimelineEvent[] {
  const events: MilestoneTimelineEvent[] = [];

  for (const j of journalEntries) {
    if (j.milestoneId !== milestone.id) continue;
    const ts =
      j.createdAt?.toDate().getTime() ??
      j.localCreatedAtMillis ??
      parseDayKey(j.dayKey)?.getTime() ??
      0;
    events.push({
      id: `j_${j.id}`,
      kind: 'journal',
      dayKey: j.dayKey,
      timestampMillis: ts,
      title: j.title,
      subtitle: j.content.trim() || undefined,
      progressPercent: typeof j.progressPercent === 'number' ? j.progressPercent : null,
      journalEntry: j,
    });
  }

  for (const t of tasks) {
    if (t.milestoneId !== milestone.id || !t.completed) continue;
    const doneMs =
      t.completedAtMillis ??
      t.updatedAt?.toDate().getTime() ??
      t.localUpdatedAtMillis ??
      0;
    const dk = doneMs > 0 ? formatDayKey(new Date(doneMs)) : getTodayDayKey();
    events.push({
      id: `t_${t.id}`,
      kind: 'task_done',
      dayKey: dk,
      timestampMillis: doneMs,
      title: t.title,
      subtitle: t.category,
      task: t,
    });
  }

  if (milestone.completed && milestone.completedAtMillis) {
    events.push({
      id: `ms_done_${milestone.id}`,
      kind: 'milestone_done',
      dayKey: formatDayKey(new Date(milestone.completedAtMillis)),
      timestampMillis: milestone.completedAtMillis,
      title: `Completed milestone: ${milestone.title}`,
      progressPercent: 100,
    });
  }

  return events.sort((a, b) => {
    if (a.dayKey !== b.dayKey) return b.dayKey.localeCompare(a.dayKey);
    return b.timestampMillis - a.timestampMillis;
  });
}

export interface TaskJournalProgressMetrics {
  taskId: string;
  subtaskId: string | null;
  isCompleted: boolean;
  doneSteps: number;
  totalSteps: number;
  scheduledMinutes: number;
  completedMinutes: number;
  logCount: number;
  childLogCount: number;
  latestProgressPercent: number | null;
  progressPercent: number;
}

export function getTaskJournalLogCount(
  journalEntries: JournalEntryItem[],
  taskId: string,
  subtaskId?: string | null,
): number {
  let count = 0;
  for (const j of journalEntries) {
    if (j.taskId !== taskId) continue;
    if (subtaskId) {
      if (j.subtaskId === subtaskId) count += 1;
    } else if (!j.subtaskId) {
      count += 1;
    }
  }
  return count;
}

export function computeTaskJournalProgress(
  task: TaskItem,
  subtask: SubtaskItem | null,
  blocks: TimeBlockItem[],
  journalEntries: JournalEntryItem[],
  nowMillis = Date.now(),
  targetDayKey?: string,
): TaskJournalProgressMetrics {
  const todayKey = targetDayKey || formatDayKey(new Date(nowMillis));
  const daily = isGeneralTask(task);

  let isCompleted = false;
  let doneSteps = 0;
  let totalSteps = 0;
  let progressPercent = 0;

  if (subtask) {
    isCompleted = daily
      ? isSubtaskCompletedForDay(task, subtask, todayKey)
      : Boolean(subtask.completed);
    const childProg = getSubtaskChildProgress(subtask, task, daily ? todayKey : undefined);
    doneSteps = childProg.done;
    totalSteps = childProg.total;
    if (isCompleted) {
      progressPercent = 100;
    } else if (totalSteps > 0) {
      progressPercent = Math.round((doneSteps / totalSteps) * 100);
    }
  } else {
    isCompleted = isTaskCompletedForDay(task, todayKey);
    const subs = task.subtasks ?? [];
    totalSteps = subs.length;
    let fracSum = 0;
    for (const s of subs) {
      const sDone = daily ? isSubtaskCompletedForDay(task, s, todayKey) : Boolean(s.completed);
      if (sDone) {
        doneSteps += 1;
        fracSum += 1;
      } else {
        const cp = getSubtaskChildProgress(s, task, daily ? todayKey : undefined);
        if (cp.total > 0) {
          fracSum += cp.done / cp.total;
        }
      }
    }
    if (isCompleted) {
      progressPercent = 100;
    } else if (totalSteps > 0) {
      progressPercent = Math.round((fracSum / totalSteps) * 100);
    }
  }

  let scheduledMinutes = 0;
  let completedMinutes = 0;
  for (const b of blocks) {
    if (b.linkedTaskId !== task.id) continue;
    if (subtask && b.linkedSubtaskId !== subtask.id) continue;
    const dur = Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
    scheduledMinutes += dur;
    if (b.completed) completedMinutes += dur;
  }

  const matchingLogs = journalEntries
    .filter((j) => {
      if (j.taskId !== task.id) return false;
      if (subtask) return j.subtaskId === subtask.id;
      return !j.subtaskId;
    })
    .sort((a, b) => {
      if (a.dayKey !== b.dayKey) return b.dayKey.localeCompare(a.dayKey);
      const aTs = a.createdAt?.toDate().getTime() ?? a.localCreatedAtMillis ?? 0;
      const bTs = b.createdAt?.toDate().getTime() ?? b.localCreatedAtMillis ?? 0;
      return bTs - aTs;
    });

  const childLogCount = subtask
    ? 0
    : journalEntries.filter((j) => j.taskId === task.id && Boolean(j.subtaskId)).length;

  const latestLoggedPct =
    matchingLogs.find((l) => typeof l.progressPercent === 'number')?.progressPercent ?? null;

  if (!isCompleted && totalSteps === 0 && latestLoggedPct !== null) {
    progressPercent = Math.max(0, Math.min(100, Math.round(latestLoggedPct)));
  }

  return {
    taskId: task.id,
    subtaskId: subtask?.id ?? null,
    isCompleted,
    doneSteps,
    totalSteps,
    scheduledMinutes,
    completedMinutes,
    logCount: matchingLogs.length,
    childLogCount,
    latestProgressPercent: latestLoggedPct,
    progressPercent,
  };
}

export interface TaskJournalTimelineEvent {
  id: string;
  kind: 'journal' | 'subtask_journal' | 'completed';
  dayKey: string;
  timestampMillis: number;
  title: string;
  subtitle?: string;
  subtaskLabel?: string;
  progressPercent?: number | null;
  journalEntry?: JournalEntryItem;
}

export function buildTaskJournalTimeline(
  task: TaskItem,
  subtask: SubtaskItem | null,
  journalEntries: JournalEntryItem[],
): TaskJournalTimelineEvent[] {
  const events: TaskJournalTimelineEvent[] = [];
  const subtaskById = new Map((task.subtasks ?? []).map((s) => [s.id, s]));

  for (const j of journalEntries) {
    if (j.taskId !== task.id) continue;
    const isDirectSubtask = Boolean(j.subtaskId);
    if (subtask) {
      if (j.subtaskId !== subtask.id) continue;
    }

    const ts =
      j.createdAt?.toDate().getTime() ??
      j.localCreatedAtMillis ??
      parseDayKey(j.dayKey)?.getTime() ??
      0;
    const linkedSub = j.subtaskId ? subtaskById.get(j.subtaskId) : undefined;
    events.push({
      id: `tj_${j.id}`,
      kind: !subtask && isDirectSubtask ? 'subtask_journal' : 'journal',
      dayKey: j.dayKey,
      timestampMillis: ts,
      title: j.title,
      subtitle: j.content.trim() || undefined,
      subtaskLabel: !subtask && isDirectSubtask ? (linkedSub?.title ?? 'Subtask') : undefined,
      progressPercent: typeof j.progressPercent === 'number' ? j.progressPercent : null,
      journalEntry: j,
    });
  }

  if (subtask && subtask.completed && subtask.completedAtMillis) {
    events.push({
      id: `tdone_sub_${subtask.id}`,
      kind: 'completed',
      dayKey: formatDayKey(new Date(subtask.completedAtMillis)),
      timestampMillis: subtask.completedAtMillis,
      title: `Completed subtask: ${subtask.title}`,
      progressPercent: 100,
    });
  } else if (!subtask && task.completed && task.completedAtMillis) {
    events.push({
      id: `tdone_${task.id}`,
      kind: 'completed',
      dayKey: formatDayKey(new Date(task.completedAtMillis)),
      timestampMillis: task.completedAtMillis,
      title: `Completed task: ${task.title}`,
      progressPercent: 100,
    });
  }

  return events.sort((a, b) => {
    if (a.dayKey !== b.dayKey) return b.dayKey.localeCompare(a.dayKey);
    return b.timestampMillis - a.timestampMillis;
  });
}

export function computeAimProgress(
  aim: AimItem,
  tasks: TaskItem[],
  blocks: TimeBlockItem[],
  nowMillis = Date.now(),
  journalEntries: JournalEntryItem[] = [],
): AimProgressMetrics {
  const milestones = aim.milestones ?? [];
  const doneMilestones = milestones.filter((m) => m.completed).length;
  const totalMilestones = milestones.length;

  const linkedTasks = tasks.filter((t) => t.aimId === aim.id);
  const linkedTaskIdSet = new Set(linkedTasks.map((t) => t.id));
  const milestoneIdSet = new Set(milestones.map((m) => m.id));

  let completedTasks = 0;
  let activeTasks = 0;
  let overdueTasks = 0;
  let doneSubtasks = 0;
  let totalSubtasks = 0;
  let unmilestonedTasksCount = 0;
  let unmilestonedTasksFractionSum = 0;

  const todayKey = formatDayKey(new Date(nowMillis));
  for (const t of linkedTasks) {
    const isDone = isTaskCompletedForDay(t, todayKey);
    const subProg = isGeneralTask(t) ? getSubtaskProgressForDay(t, todayKey) : getSubtaskProgress(t);
    doneSubtasks += subProg.done;
    totalSubtasks += subProg.total;

    if (isDone) {
      completedTasks += 1;
    } else {
      activeTasks += 1;
      if (isTaskOverdue(t, nowMillis)) overdueTasks += 1;
    }

    if (!t.milestoneId || !milestoneIdSet.has(t.milestoneId)) {
      unmilestonedTasksCount += 1;
      if (isDone) {
        unmilestonedTasksFractionSum += 1;
      } else if (subProg.total > 0) {
        unmilestonedTasksFractionSum += subProg.done / subProg.total;
      }
    }
  }

  let milestoneFractionSum = 0;
  for (const ms of milestones) {
    const mp = computeMilestoneProgress(ms, linkedTasks, blocks, journalEntries, nowMillis);
    milestoneFractionSum += mp.progressPercent / 100;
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
    const totalUnits = totalMilestones + unmilestonedTasksCount;
    const doneUnits = milestoneFractionSum + unmilestonedTasksFractionSum;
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

function getSafeMillis(
  ts: { toMillis?: () => number; toDate?: () => Date } | null | undefined,
  fallback?: number | null,
): number {
  if (ts) {
    if (typeof ts.toMillis === 'function') {
      const m = ts.toMillis();
      if (Number.isFinite(m)) return m;
    }
    if (typeof ts.toDate === 'function') {
      const m = ts.toDate().getTime();
      if (Number.isFinite(m)) return m;
    }
  }
  return typeof fallback === 'number' && Number.isFinite(fallback) ? fallback : 0;
}

export function computeAimRecencyMap(
  aims: AimItem[],
  tasks: TaskItem[],
  journalEntries: JournalEntryItem[],
  lastVisitedByAimId: Record<string, number> = {},
): Record<string, number> {
  const map: Record<string, number> = {};
  const taskToAimId = new Map<string, string>();

  for (const aim of aims) {
    const visited = lastVisitedByAimId[aim.id] ?? 0;
    const updated = getSafeMillis(aim.updatedAt, aim.localUpdatedAtMillis);
    const created = getSafeMillis(aim.createdAt, aim.localCreatedAtMillis);
    const achieved = typeof aim.achievedAtMillis === 'number' ? aim.achievedAtMillis : 0;
    map[aim.id] = Math.max(visited, updated, created, achieved);
  }

  for (const task of tasks) {
    if (!task.aimId) continue;
    taskToAimId.set(task.id, task.aimId);
    if (map[task.aimId] === undefined) continue;
    const taskTime = Math.max(
      getSafeMillis(task.updatedAt, task.localUpdatedAtMillis),
      getSafeMillis(task.createdAt, task.localCreatedAtMillis),
      typeof task.completedAtMillis === 'number' ? task.completedAtMillis : 0,
    );
    if (taskTime > map[task.aimId]) {
      map[task.aimId] = taskTime;
    }
  }

  for (const entry of journalEntries) {
    const targetAimId = entry.aimId || (entry.taskId ? taskToAimId.get(entry.taskId) : undefined);
    if (!targetAimId || map[targetAimId] === undefined) continue;
    const entryTime = Math.max(
      getSafeMillis(entry.updatedAt, entry.localUpdatedAtMillis),
      getSafeMillis(entry.createdAt, entry.localCreatedAtMillis),
    );
    if (entryTime > map[targetAimId]) {
      map[targetAimId] = entryTime;
    }
  }

  return map;
}

export function filterAndSortAims(
  aims: AimItem[],
  statusFilter: AimStatus | 'ALL' = 'ALL',
  categoryFilter: string | null = null,
  horizonFilter: AimHorizon | 'ALL' = 'ALL',
  searchQuery = '',
  maxHorizonYears: number | null = null,
  recencyByAimId?: Record<string, number>,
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
      if (recencyByAimId) {
        const aRec = recencyByAimId[a.id] ?? 0;
        const bRec = recencyByAimId[b.id] ?? 0;
        if (aRec !== bRec) return bRec - aRec;
      }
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
  latestActivityMillis: number;
}

export function groupAimsByCategory(
  aims: AimItem[],
  progressByAimId: Record<string, AimProgressMetrics>,
  recencyByAimId?: Record<string, number>,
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
      let latestActivityMillis = 0;
      for (const a of groupAims) {
        if (a.status === 'ACTIVE') activeCount += 1;
        if (a.status === 'ACHIEVED') achievedCount += 1;
        sumPct += progressByAimId[a.id]?.overallPercent ?? 0;
        const rec = recencyByAimId?.[a.id] ?? 0;
        if (rec > latestActivityMillis) latestActivityMillis = rec;
      }
      return {
        category: label,
        aims: groupAims,
        activeCount,
        achievedCount,
        avgProgressPercent: groupAims.length > 0 ? Math.round(sumPct / groupAims.length) : 0,
        latestActivityMillis,
      };
    })
    .sort((a, b) => {
      if (recencyByAimId && a.latestActivityMillis !== b.latestActivityMillis) {
        return b.latestActivityMillis - a.latestActivityMillis;
      }
      return b.activeCount - a.activeCount || a.category.localeCompare(b.category);
    });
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

// ==========================================
// LENDING, BORROWING, LEASING & RENTING LEDGER HELPERS
// ==========================================

export const LEDGER_TYPE_META: Record<
  LedgerEntryType,
  { label: string; shortLabel: string; counterpartyLabel: string; toneClass: string }
> = {
  LEND: {
    label: 'Lend',
    shortLabel: 'Lent',
    counterpartyLabel: 'Lent to',
    toneClass: 'text-[#149E73] dark:text-[#34D399]',
  },
  BORROW: {
    label: 'Borrow',
    shortLabel: 'Borrowed',
    counterpartyLabel: 'Borrowed from',
    toneClass: 'text-[#E13B44] dark:text-[#FF6B72]',
  },
  LEASE: {
    label: 'Lease',
    shortLabel: 'Leased',
    counterpartyLabel: 'Leased with',
    toneClass: 'text-[#4772FA] dark:text-[#6C92FF]',
  },
  RENT: {
    label: 'Rent',
    shortLabel: 'Rented',
    counterpartyLabel: 'Rented with',
    toneClass: 'text-[#D97706] dark:text-[#FBBF24]',
  },
};

export function resolveLedgerCurrencySymbol(
  entryCurrency?: string | null,
  defaultCurrencySymbol = '',
): string {
  const custom = (entryCurrency ?? '').trim();
  if (custom) return custom;
  return (defaultCurrencySymbol ?? '').trim();
}

export function formatLedgerAmount(amount: number, currencySymbol = ''): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = safe.toLocaleString('en-US', {
    minimumFractionDigits: Number.isInteger(safe) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  const sym = (currencySymbol ?? '').trim();
  if (!sym) return formatted;
  return sym.length > 2 ? `${sym} ${formatted}` : `${sym}${formatted}`;
}

export function computeLedgerDueAtMillis(
  dueDateKey: string,
  dueTimeMinutes?: number | null,
): number {
  const timeStr =
    dueTimeMinutes != null && Number.isFinite(dueTimeMinutes)
      ? minutesToTimeInput(dueTimeMinutes)
      : '';
  return (
    combineDateTimeDefaultEndOfDay(dueDateKey, timeStr) ??
    combineDateTimeDefaultEndOfDay(getTodayDayKey(), '') ??
    Date.now()
  );
}

export function isLedgerEntryOverdue(entry: LedgerEntryItem, nowMillis = Date.now()): boolean {
  if (entry.status === 'RETURNED') return false;
  return entry.dueAtMillis < nowMillis;
}

function addMonthsClamped(date: Date, months: number): Date {
  const targetYear = date.getFullYear();
  const targetMonth = date.getMonth() + months;
  const day = date.getDate();
  const firstOfTarget = new Date(targetYear, targetMonth, 1);
  const lastDay = new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth() + 1, 0).getDate();
  return new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), Math.min(day, lastDay));
}

function daysBetweenDayKeys(startKey: string, endKey: string): number {
  const startDays = dayKeyToEpochDays(startKey);
  const endDays = dayKeyToEpochDays(endKey);
  return Math.max(0, endDays - startDays);
}

function computeExactMonthsElapsed(startKey: string, endKey: string): number {
  const start = parseDayKey(startKey);
  const end = parseDayKey(endKey);
  if (!start || !end || end.getTime() <= start.getTime()) return 0;

  let fullMonths =
    (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
  let anchor = addMonthsClamped(start, fullMonths);
  if (anchor.getTime() > end.getTime()) {
    fullMonths -= 1;
    anchor = addMonthsClamped(start, fullMonths);
  }
  const nextAnchor = addMonthsClamped(start, fullMonths + 1);
  const spanMs = Math.max(86_400_000, nextAnchor.getTime() - anchor.getTime());
  const frac = Math.max(0, Math.min(1, (end.getTime() - anchor.getTime()) / spanMs));
  return Math.max(0, fullMonths + frac);
}

function computeExactYearsElapsed(startKey: string, endKey: string): number {
  const start = parseDayKey(startKey);
  const end = parseDayKey(endKey);
  if (!start || !end || end.getTime() <= start.getTime()) return 0;
  return computeExactMonthsElapsed(startKey, endKey) / 12;
}

export interface LedgerInterestPeriodRow {
  index: number;
  label: string;
  startDateKey: string;
  endDateKey: string;
  openingBalance: number;
  interestAmount: number;
  closingBalance: number;
  isPartial: boolean;
}

export interface LedgerInterestSummary {
  enabled: boolean;
  principal: number;
  accruedInterest: number;
  totalWithInterest: number;
  monthlyRatePercent: number;
  annualRatePercent: number;
  elapsedDays: number;
  elapsedMonths: number;
  elapsedYears: number;
  effectiveEndDateKey: string;
  projectedDueInterest: number;
  projectedDueTotal: number;
  monthlySchedule: LedgerInterestPeriodRow[];
  yearlySchedule: LedgerInterestPeriodRow[];
}

export function computeInterestForDates(
  principal: number,
  ratePercent: number,
  ratePeriod: 'MONTHLY' | 'YEARLY',
  interestType: 'SIMPLE' | 'COMPOUND',
  compoundFrequency: 'MONTHLY' | 'YEARLY',
  startDateKey: string,
  endDateKey: string,
): number {
  if (principal <= 0 || ratePercent <= 0) return 0;
  const elapsedMonths = computeExactMonthsElapsed(startDateKey, endDateKey);
  if (elapsedMonths <= 0) return 0;
  const elapsedYears = elapsedMonths / 12;

  const monthlyRate = ratePeriod === 'MONTHLY' ? ratePercent / 100 : ratePercent / 1200;
  const annualRate = ratePeriod === 'YEARLY' ? ratePercent / 100 : (ratePercent * 12) / 100;

  let interest = 0;
  if (interestType === 'SIMPLE') {
    interest = ratePeriod === 'MONTHLY'
      ? principal * monthlyRate * elapsedMonths
      : principal * annualRate * elapsedYears;
  } else {
    if (compoundFrequency === 'MONTHLY') {
      interest = principal * (Math.pow(1 + monthlyRate, elapsedMonths) - 1);
    } else {
      interest = principal * (Math.pow(1 + annualRate, elapsedYears) - 1);
    }
  }
  return Math.max(0, Math.round(interest * 100) / 100);
}

export function computeLedgerInterestSchedule(
  entry: Pick<
    LedgerEntryItem,
    | 'principalAmount'
    | 'startDateKey'
    | 'dueDateKey'
    | 'returnedDateKey'
    | 'status'
    | 'interestEnabled'
    | 'interestType'
    | 'interestRatePercent'
    | 'interestRatePeriod'
    | 'compoundFrequency'
  >,
  asOfDateKey = getTodayDayKey(),
): LedgerInterestSummary {
  const principal = Math.max(0, Number.isFinite(entry.principalAmount) ? entry.principalAmount : 0);
  const rate = Math.max(0, Number.isFinite(entry.interestRatePercent) ? entry.interestRatePercent : 0);
  const effectiveEndDateKey =
    entry.status === 'RETURNED' && entry.returnedDateKey ? entry.returnedDateKey : asOfDateKey;

  const monthlyRatePercent =
    entry.interestRatePeriod === 'MONTHLY' ? rate : Math.round((rate / 12) * 10000) / 10000;
  const annualRatePercent =
    entry.interestRatePeriod === 'YEARLY' ? rate : Math.round(rate * 12 * 10000) / 10000;

  const elapsedDays = daysBetweenDayKeys(entry.startDateKey, effectiveEndDateKey);
  const elapsedMonths = Math.round(computeExactMonthsElapsed(entry.startDateKey, effectiveEndDateKey) * 100) / 100;
  const elapsedYears = Math.round(computeExactYearsElapsed(entry.startDateKey, effectiveEndDateKey) * 100) / 100;

  if (!entry.interestEnabled || principal <= 0 || rate <= 0) {
    return {
      enabled: Boolean(entry.interestEnabled),
      principal,
      accruedInterest: 0,
      totalWithInterest: principal,
      monthlyRatePercent,
      annualRatePercent,
      elapsedDays,
      elapsedMonths,
      elapsedYears,
      effectiveEndDateKey,
      projectedDueInterest: 0,
      projectedDueTotal: principal,
      monthlySchedule: [],
      yearlySchedule: [],
    };
  }

  const accruedInterest = computeInterestForDates(
    principal,
    rate,
    entry.interestRatePeriod,
    entry.interestType,
    entry.compoundFrequency,
    entry.startDateKey,
    effectiveEndDateKey,
  );
  const totalWithInterest = Math.round((principal + accruedInterest) * 100) / 100;

  const projectedDueInterest = computeInterestForDates(
    principal,
    rate,
    entry.interestRatePeriod,
    entry.interestType,
    entry.compoundFrequency,
    entry.startDateKey,
    entry.dueDateKey,
  );
  const projectedDueTotal = Math.round((principal + projectedDueInterest) * 100) / 100;

  const scheduleEndKey =
    entry.status === 'RETURNED' && entry.returnedDateKey
      ? entry.returnedDateKey
      : entry.dueDateKey > effectiveEndDateKey
        ? entry.dueDateKey
        : effectiveEndDateKey;

  const startDate = parseDayKey(entry.startDateKey) ?? new Date();
  const scheduleEndDate = parseDayKey(scheduleEndKey) ?? startDate;

  // Build monthly breakdown rows (max 60)
  const monthlySchedule: LedgerInterestPeriodRow[] = [];
  let prevInterest = 0;
  let prevBalance = principal;
  let cursorDate = startDate;
  for (let m = 1; m <= 60; m++) {
    if (cursorDate.getTime() >= scheduleEndDate.getTime()) break;
    const nextMonthDate = addMonthsClamped(startDate, m);
    const isPartial = nextMonthDate.getTime() > scheduleEndDate.getTime();
    const rowEndDate = isPartial ? scheduleEndDate : nextMonthDate;
    const rowStartKey = formatDayKey(cursorDate);
    const rowEndKey = formatDayKey(rowEndDate);

    const cumulativeInterest = computeInterestForDates(
      principal,
      rate,
      entry.interestRatePeriod,
      entry.interestType,
      entry.compoundFrequency,
      entry.startDateKey,
      rowEndKey,
    );
    const periodInterest = Math.max(0, Math.round((cumulativeInterest - prevInterest) * 100) / 100);
    const closingBalance = Math.round((principal + cumulativeInterest) * 100) / 100;
    const monthLabel = cursorDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

    monthlySchedule.push({
      index: m,
      label: `Month ${m} · ${monthLabel}`,
      startDateKey: rowStartKey,
      endDateKey: rowEndKey,
      openingBalance: prevBalance,
      interestAmount: periodInterest,
      closingBalance,
      isPartial,
    });

    prevInterest = cumulativeInterest;
    prevBalance = closingBalance;
    cursorDate = rowEndDate;
  }

  // Build yearly breakdown rows (max 25)
  const yearlySchedule: LedgerInterestPeriodRow[] = [];
  let prevYrInterest = 0;
  let prevYrBalance = principal;
  let yrCursorDate = startDate;
  for (let y = 1; y <= 25; y++) {
    if (yrCursorDate.getTime() >= scheduleEndDate.getTime()) break;
    const nextYearDate = addMonthsClamped(startDate, y * 12);
    const isPartial = nextYearDate.getTime() > scheduleEndDate.getTime();
    const rowEndDate = isPartial ? scheduleEndDate : nextYearDate;
    const rowStartKey = formatDayKey(yrCursorDate);
    const rowEndKey = formatDayKey(rowEndDate);

    const cumulativeInterest = computeInterestForDates(
      principal,
      rate,
      entry.interestRatePeriod,
      entry.interestType,
      entry.compoundFrequency,
      entry.startDateKey,
      rowEndKey,
    );
    const periodInterest = Math.max(0, Math.round((cumulativeInterest - prevYrInterest) * 100) / 100);
    const closingBalance = Math.round((principal + cumulativeInterest) * 100) / 100;

    yearlySchedule.push({
      index: y,
      label: `Year ${y}${isPartial ? ' (partial)' : ''}`,
      startDateKey: rowStartKey,
      endDateKey: rowEndKey,
      openingBalance: prevYrBalance,
      interestAmount: periodInterest,
      closingBalance,
      isPartial,
    });

    prevYrInterest = cumulativeInterest;
    prevYrBalance = closingBalance;
    yrCursorDate = rowEndDate;
  }

  return {
    enabled: true,
    principal,
    accruedInterest,
    totalWithInterest,
    monthlyRatePercent,
    annualRatePercent,
    elapsedDays,
    elapsedMonths,
    elapsedYears,
    effectiveEndDateKey,
    projectedDueInterest,
    projectedDueTotal,
    monthlySchedule,
    yearlySchedule,
  };
}

export type LedgerCalendarEventKind = 'START' | 'DUE' | 'PAYMENT' | 'RETURNED';

export interface LedgerCalendarEvent {
  key: string;
  entryId: string;
  dayKey: string;
  kind: LedgerCalendarEventKind;
  label: string;
  entry: LedgerEntryItem;
}

export function getLedgerPaymentCycleDates(
  entry: LedgerEntryItem,
  rangeStartKey: string,
  rangeEndKey: string,
): string[] {
  if (entry.paymentCycle === 'ONE_TIME') return [];
  const startDate = parseDayKey(entry.startDateKey);
  if (!startDate) return [];
  const stepMonths = entry.paymentCycle === 'MONTHLY' ? 1 : 12;
  const maxDateKey =
    entry.status === 'RETURNED' && entry.returnedDateKey
      ? entry.returnedDateKey < rangeEndKey
        ? entry.returnedDateKey
        : rangeEndKey
      : entry.dueDateKey < rangeEndKey
        ? entry.dueDateKey
        : rangeEndKey;

  const dates: string[] = [];
  for (let i = 1; i <= 240; i++) {
    const nextDate = addMonthsClamped(startDate, i * stepMonths);
    const dk = formatDayKey(nextDate);
    if (dk > maxDateKey) break;
    if (dk >= rangeStartKey && dk !== entry.dueDateKey) {
      dates.push(dk);
    }
  }
  return dates;
}

export function buildLedgerCalendarEventsByDay(
  entries: LedgerEntryItem[],
  rangeStartKey: string,
  rangeEndKey: string,
): Record<string, LedgerCalendarEvent[]> {
  const byDay: Record<string, LedgerCalendarEvent[]> = {};
  const pushEvent = (evt: LedgerCalendarEvent) => {
    if (!byDay[evt.dayKey]) byDay[evt.dayKey] = [];
    byDay[evt.dayKey].push(evt);
  };

  for (const entry of entries) {
    const typeLabel = LEDGER_TYPE_META[entry.type].shortLabel;
    if (entry.startDateKey >= rangeStartKey && entry.startDateKey <= rangeEndKey) {
      pushEvent({
        key: `${entry.id}_start_${entry.startDateKey}`,
        entryId: entry.id,
        dayKey: entry.startDateKey,
        kind: 'START',
        label: `${typeLabel} started`,
        entry,
      });
    }
    if (entry.dueDateKey >= rangeStartKey && entry.dueDateKey <= rangeEndKey) {
      pushEvent({
        key: `${entry.id}_due_${entry.dueDateKey}`,
        entryId: entry.id,
        dayKey: entry.dueDateKey,
        kind: 'DUE',
        label: `${typeLabel} due`,
        entry,
      });
    }
    const cycleDates = getLedgerPaymentCycleDates(entry, rangeStartKey, rangeEndKey);
    for (const dk of cycleDates) {
      pushEvent({
        key: `${entry.id}_pay_${dk}`,
        entryId: entry.id,
        dayKey: dk,
        kind: 'PAYMENT',
        label: `${entry.paymentCycle === 'MONTHLY' ? 'Monthly' : 'Yearly'} payment`,
        entry,
      });
    }
    if (
      entry.status === 'RETURNED' &&
      entry.returnedDateKey &&
      entry.returnedDateKey >= rangeStartKey &&
      entry.returnedDateKey <= rangeEndKey
    ) {
      pushEvent({
        key: `${entry.id}_ret_${entry.returnedDateKey}`,
        entryId: entry.id,
        dayKey: entry.returnedDateKey,
        kind: 'RETURNED',
        label: 'Returned',
        entry,
      });
    }
  }

  return byDay;
}

export type LedgerReminderStage = '7D' | '3D' | '1D' | '12H' | 'DUE_DAY';

export interface LedgerReminderCheckpoint {
  dedupKey: string;
  entryId: string;
  targetDateKey: string;
  isPaymentCycle: boolean;
  stage: LedgerReminderStage;
  stageLabel: string;
  triggerAtMillis: number;
  windowEndMillis: number;
  targetDueMillis: number;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function computeLedgerReminderCheckpoints(
  entry: LedgerEntryItem,
  nowMillis = Date.now(),
): LedgerReminderCheckpoint[] {
  if (entry.status !== 'ACTIVE' || !entry.reminderEnabled) return [];

  const todayKey = formatDayKey(new Date(nowMillis));
  const rangeStart = shiftDayKey(todayKey, -1);
  const rangeEnd = shiftDayKey(todayKey, 8);

  const targets: Array<{ dateKey: string; isPaymentCycle: boolean }> = [];
  if (entry.dueDateKey >= rangeStart && entry.dueDateKey <= rangeEnd) {
    targets.push({ dateKey: entry.dueDateKey, isPaymentCycle: false });
  }
  const cycleDates = getLedgerPaymentCycleDates(entry, rangeStart, rangeEnd);
  for (const dk of cycleDates) {
    if (!targets.some((t) => t.dateKey === dk)) {
      targets.push({ dateKey: dk, isPaymentCycle: true });
    }
  }

  const checkpoints: LedgerReminderCheckpoint[] = [];
  for (const target of targets) {
    const dueMillis = computeLedgerDueAtMillis(target.dateKey, entry.dueTimeMinutes);
    const dueDayStart = startOfDayMillis(dueMillis);

    const t7d = dueMillis - 7 * DAY_MS;
    const t3d = dueMillis - 3 * DAY_MS;
    const t1d = dueMillis - 1 * DAY_MS;
    const t12h = dueMillis - 12 * HOUR_MS;
    const tDueDay = dueDayStart;

    const unsortedStages: Array<{
      stage: LedgerReminderStage;
      stageLabel: string;
      triggerAtMillis: number;
    }> = [
      { stage: '7D', stageLabel: '7 days before', triggerAtMillis: t7d },
      { stage: '3D', stageLabel: '3 days before', triggerAtMillis: t3d },
      { stage: '1D', stageLabel: '1 day before', triggerAtMillis: t1d },
      { stage: '12H', stageLabel: '12 hours before', triggerAtMillis: t12h },
      { stage: 'DUE_DAY', stageLabel: 'On due day', triggerAtMillis: tDueDay },
    ];
    const rawStages = unsortedStages.sort((a, b) => a.triggerAtMillis - b.triggerAtMillis);

    for (let i = 0; i < rawStages.length; i++) {
      const curr = rawStages[i];
      const next = rawStages[i + 1];
      const windowEndMillis = next ? next.triggerAtMillis : endOfDayMillis(dueMillis);
      checkpoints.push({
        dedupKey: `ledger_${entry.id}_${target.dateKey}_${curr.stage}`,
        entryId: entry.id,
        targetDateKey: target.dateKey,
        isPaymentCycle: target.isPaymentCycle,
        stage: curr.stage,
        stageLabel: curr.stageLabel,
        triggerAtMillis: curr.triggerAtMillis,
        windowEndMillis,
        targetDueMillis: dueMillis,
      });
    }
  }

  return checkpoints;
}

// ==========================================
// FULL-DETAIL SUBTASK PROJECTION HELPERS
// ==========================================

export function resolveSubtaskPriority(
  subtask: Pick<SubtaskItem, 'priority'>,
  parentTask: Pick<TaskItem, 'priority'>,
): TaskPriority {
  return subtask.priority ?? parentTask.priority;
}

export function resolveSubtaskCategory(
  subtask: Pick<SubtaskItem, 'category'>,
  parentTask: Pick<TaskItem, 'category'>,
): string {
  const clean = (subtask.category ?? '').trim();
  return clean || parentTask.category || 'Personal';
}

export function createInheritedSubtask(
  parentTask: Pick<TaskItem, 'priority' | 'category'>,
  title: string,
): SubtaskItem {
  const cleanTitle = title.trim().slice(0, CADENCE_LIMITS.SUBTASK_TITLE_MAX);
  return {
    id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    completed: false,
    priority: parentTask.priority,
    category: (parentTask.category || 'Personal').trim().slice(0, CADENCE_LIMITS.CATEGORY_MAX),
  };
}

export function isSubtaskScheduled(subtask: SubtaskItem): boolean {
  return (
    subtask.dueAtMillis != null ||
    Boolean(subtask.dailyReminderEnabled) ||
    Boolean(subtask.dailyReminderRandomEnabled)
  );
}

export function hasSubtaskRichDetails(subtask: SubtaskItem): boolean {
  return (
    Boolean((subtask.notes ?? '').trim()) ||
    subtask.dueAtMillis != null ||
    Boolean(subtask.reminderEnabled) ||
    Boolean(subtask.dailyReminderEnabled) ||
    Boolean(subtask.dailyReminderRandomEnabled)
  );
}

export function formatNotesForSubtaskBlock(
  parentTask: Pick<TaskItem, 'title'>,
  subtask: Pick<SubtaskItem, 'notes'>,
  maxLength = CADENCE_LIMITS.NOTES_MAX,
): string {
  const subNotes = (subtask.notes ?? '').trim();
  const header = `Subtask of: ${parentTask.title.trim()}`;
  const combined = subNotes ? `${subNotes}\n\n${header}` : header;
  return combined.slice(0, maxLength);
}

export function projectSubtaskEntries(
  tasks: TaskItem[],
  options?: { includeRecurringWithoutDue?: boolean; includeUnscheduled?: boolean },
): ProjectedSubtaskEntry[] {
  const includeRecurring = options?.includeRecurringWithoutDue ?? true;
  const includeUnscheduled = options?.includeUnscheduled ?? false;
  const projected: ProjectedSubtaskEntry[] = [];

  for (const parentTask of tasks) {
    for (const subtask of parentTask.subtasks ?? []) {
      const hasDue = subtask.dueAtMillis != null;
      const hasRecurring = Boolean(
        subtask.dailyReminderEnabled || subtask.dailyReminderRandomEnabled,
      );
      if (!includeUnscheduled && !hasDue && !(includeRecurring && hasRecurring)) {
        continue;
      }
      projected.push({
        kind: 'subtask',
        key: `sub_${parentTask.id}_${subtask.id}`,
        parentTask,
        subtask,
        title: subtask.title,
        notes: subtask.notes ?? '',
        priority: resolveSubtaskPriority(subtask, parentTask),
        category: resolveSubtaskCategory(subtask, parentTask),
        aimId: parentTask.aimId ?? null,
        dueAtMillis: subtask.dueAtMillis ?? null,
        reminderEnabled: Boolean(subtask.reminderEnabled),
        dailyReminderEnabled: Boolean(subtask.dailyReminderEnabled),
        dailyReminderHour: subtask.dailyReminderHour ?? 9,
        dailyReminderMinute: subtask.dailyReminderMinute ?? 0,
        dailyReminderRandomEnabled: Boolean(subtask.dailyReminderRandomEnabled),
        dailyReminderRandomCount: Math.max(
          1,
          Math.min(6, Math.round(subtask.dailyReminderRandomCount ?? 2)),
        ),
        dailyReminderRandomStartHour: Math.max(
          0,
          Math.min(23, Math.round(subtask.dailyReminderRandomStartHour ?? 9)),
        ),
        dailyReminderRandomEndHour: Math.max(
          Math.max(0, Math.min(23, Math.round(subtask.dailyReminderRandomStartHour ?? 9))),
          Math.min(23, Math.round(subtask.dailyReminderRandomEndHour ?? 21)),
        ),
        completed: Boolean(subtask.completed),
        completedAtMillis: subtask.completedAtMillis ?? null,
      });
    }
  }

  return projected;
}

export function isProjectedSubtaskOverdue(
  entry: ProjectedSubtaskEntry,
  nowMillis = Date.now(),
): boolean {
  return (
    !entry.completed &&
    !entry.parentTask.completed &&
    entry.dueAtMillis != null &&
    entry.dueAtMillis < nowMillis
  );
}

export function isProjectedSubtaskToday(
  entry: ProjectedSubtaskEntry,
  nowMillis = Date.now(),
): boolean {
  if (entry.completed || entry.parentTask.completed) return false;
  if (isProjectedSubtaskOverdue(entry, nowMillis)) return false;
  if (entry.dailyReminderEnabled || entry.dailyReminderRandomEnabled) return true;
  if (entry.dueAtMillis == null) return false;
  return entry.dueAtMillis <= endOfDayMillis(nowMillis);
}

export function isProjectedSubtaskUpcoming(
  entry: ProjectedSubtaskEntry,
  nowMillis = Date.now(),
): boolean {
  if (entry.completed || entry.parentTask.completed) return false;
  if (isProjectedSubtaskOverdue(entry, nowMillis)) return false;
  if (entry.dueAtMillis == null) return false;
  return entry.dueAtMillis > endOfDayMillis(nowMillis);
}

export function buildCalendarSubtasksByDay(
  tasks: TaskItem[],
  todayKey = getTodayDayKey(),
): Record<string, ProjectedSubtaskEntry[]> {
  const grouped: Record<string, ProjectedSubtaskEntry[]> = {};
  const horizonKey = shiftDayKey(todayKey, 60);
  const projected = projectSubtaskEntries(tasks, { includeRecurringWithoutDue: true });

  for (const entry of projected) {
    const deadlineKey =
      entry.dueAtMillis != null ? formatDayKey(new Date(entry.dueAtMillis)) : null;
    if (deadlineKey) {
      if (!grouped[deadlineKey]) grouped[deadlineKey] = [];
      if (!grouped[deadlineKey].some((item) => item.key === entry.key)) {
        grouped[deadlineKey].push(entry);
      }
    }
    if (
      (entry.dailyReminderEnabled || entry.dailyReminderRandomEnabled) &&
      !entry.completed &&
      !entry.parentTask.completed
    ) {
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
          if (!grouped[cursor].some((item) => item.key === entry.key)) {
            grouped[cursor].push(entry);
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

export type TaskOrSubtaskEntry =
  | { kind: 'task'; key: string; task: TaskItem }
  | ProjectedSubtaskEntry;

export function computeScopeCountsWithSubtasks(
  tasks: TaskItem[],
  nowMillis = Date.now(),
  options?: { excludeGeneral?: boolean },
): Record<TaskFilterScope, number> {
  const scopedTasks = options?.excludeGeneral ? tasks.filter((t) => !isGeneralTask(t)) : tasks;
  const base = computeScopeCounts(scopedTasks, nowMillis);
  const scheduledSubs = projectSubtaskEntries(scopedTasks, { includeRecurringWithoutDue: true });

  let today = base.TODAY;
  let upcoming = base.UPCOMING;
  let overdue = base.OVERDUE;
  let completed = base.COMPLETED;

  for (const entry of scheduledSubs) {
    if (entry.completed) {
      completed += 1;
      continue;
    }
    if (isProjectedSubtaskOverdue(entry, nowMillis)) {
      overdue += 1;
    } else if (isProjectedSubtaskToday(entry, nowMillis)) {
      today += 1;
    } else if (isProjectedSubtaskUpcoming(entry, nowMillis)) {
      upcoming += 1;
    }
  }

  return {
    TODAY: today,
    GENERAL: base.GENERAL,
    UPCOMING: upcoming,
    OVERDUE: overdue,
    ALL: base.ALL + scheduledSubs.length,
    COMPLETED: completed,
  };
}

export function filterAndSortTaskEntries(
  tasks: TaskItem[],
  scope: TaskFilterScope,
  selectedPriority: TaskPriority | null,
  selectedCategory: string | null,
  searchQuery: string,
  nowMillis = Date.now(),
  selectedAimId: string | null = null,
  options?: { excludeGeneral?: boolean },
): TaskOrSubtaskEntry[] {
  const q = searchQuery.trim().toLowerCase();
  const todayKey = formatDayKey(new Date(nowMillis));
  const priorityOrder: Record<TaskPriority, number> = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2,
  };
  const scopedTasks = options?.excludeGeneral ? tasks.filter((t) => !isGeneralTask(t)) : tasks;

  const taskEntries: TaskOrSubtaskEntry[] = scopedTasks
    .filter((t) => {
      const doneForToday = isTaskCompletedForDay(t, todayKey);
      if (scope === 'TODAY' && !isTaskToday(t, nowMillis)) return false;
      if (scope === 'GENERAL' && !isGeneralTask(t)) return false;
      if (scope === 'UPCOMING' && !isTaskUpcoming(t, nowMillis)) return false;
      if (scope === 'OVERDUE' && !isTaskOverdue(t, nowMillis)) return false;
      if (scope === 'COMPLETED' && !doneForToday) return false;
      const effPrio = resolveEffectiveTaskPriority(t);
      if (selectedPriority && effPrio !== selectedPriority) return false;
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
          (t.dailyLogs ?? []).some((lg) => lg.note.toLowerCase().includes(q)) ||
          (t.subtasks ?? []).some(
            (sub) =>
              sub.title.toLowerCase().includes(q) ||
              (sub.notes ?? '').toLowerCase().includes(q) ||
              (sub.category ?? '').toLowerCase().includes(q) ||
              (sub.children ?? []).some(
                (ch) =>
                  ch.title.toLowerCase().includes(q) ||
                  (ch.notes ?? '').toLowerCase().includes(q),
              ),
          );
        if (!match) return false;
      }
      return true;
    })
    .map((task) => ({ kind: 'task', key: `task_${task.id}`, task }));

  const subtaskEntries: TaskOrSubtaskEntry[] =
    scope === 'GENERAL'
      ? []
      : projectSubtaskEntries(scopedTasks, {
          includeRecurringWithoutDue: true,
        }).filter((entry) => {
          if (scope === 'TODAY' && !isProjectedSubtaskToday(entry, nowMillis)) return false;
          if (scope === 'UPCOMING' && !isProjectedSubtaskUpcoming(entry, nowMillis)) return false;
          if (scope === 'OVERDUE' && !isProjectedSubtaskOverdue(entry, nowMillis)) return false;
          if (scope === 'COMPLETED' && !entry.completed) return false;
          if (selectedPriority && entry.priority !== selectedPriority) return false;
          if (selectedCategory && entry.category.toLowerCase() !== selectedCategory.toLowerCase()) {
            return false;
          }
          if (selectedAimId === '__UNASSIGNED__') {
            if (entry.aimId) return false;
          } else if (selectedAimId) {
            if (entry.aimId !== selectedAimId) return false;
          }
          if (q) {
            const match =
              entry.title.toLowerCase().includes(q) ||
              entry.notes.toLowerCase().includes(q) ||
              entry.category.toLowerCase().includes(q) ||
              entry.parentTask.title.toLowerCase().includes(q) ||
              (entry.subtask.children ?? []).some(
                (ch) =>
                  ch.title.toLowerCase().includes(q) ||
                  (ch.notes ?? '').toLowerCase().includes(q),
              );
            if (!match) return false;
          }
          return true;
        });

  const getCompleted = (item: TaskOrSubtaskEntry) =>
    item.kind === 'task' ? isTaskCompletedForDay(item.task, todayKey) : item.completed;
  const getOverdue = (item: TaskOrSubtaskEntry) =>
    item.kind === 'task'
      ? isTaskOverdue(item.task, nowMillis)
      : isProjectedSubtaskOverdue(item, nowMillis);
  const getPriority = (item: TaskOrSubtaskEntry) =>
    item.kind === 'task' ? resolveEffectiveTaskPriority(item.task) : item.priority;
  const getSubtaskWeight = (item: TaskOrSubtaskEntry) =>
    item.kind === 'task'
      ? countTaskSubtaskSteps(item.task).total
      : (item.subtask.children?.length ?? 0);
  const getUsesSubtaskOrder = (item: TaskOrSubtaskEntry) =>
    item.kind === 'task' && usesPriorityBySubtasks(item.task);
  const getDue = (item: TaskOrSubtaskEntry) =>
    item.kind === 'task'
      ? (item.task.dueAtMillis ?? Number.MAX_SAFE_INTEGER)
      : (item.dueAtMillis ?? Number.MAX_SAFE_INTEGER);

  return [...taskEntries, ...subtaskEntries].sort((a, b) => {
    const aDone = getCompleted(a);
    const bDone = getCompleted(b);
    if (aDone !== bDone) return aDone ? 1 : -1;
    const aOrder =
      a.kind === 'task' && typeof a.task.sortOrder === 'number' && Number.isFinite(a.task.sortOrder)
        ? a.task.sortOrder
        : null;
    const bOrder =
      b.kind === 'task' && typeof b.task.sortOrder === 'number' && Number.isFinite(b.task.sortOrder)
        ? b.task.sortOrder
        : null;
    if (aOrder !== null || bOrder !== null) {
      const ao = aOrder ?? Number.MAX_SAFE_INTEGER;
      const bo = bOrder ?? Number.MAX_SAFE_INTEGER;
      if (ao !== bo) return ao - bo;
    }
    const aOver = getOverdue(a) ? 0 : 1;
    const bOver = getOverdue(b) ? 0 : 1;
    if (aOver !== bOver) return aOver - bOver;
    const aPrio = priorityOrder[getPriority(a)];
    const bPrio = priorityOrder[getPriority(b)];
    if (aPrio !== bPrio) return aPrio - bPrio;
    if (getUsesSubtaskOrder(a) || getUsesSubtaskOrder(b)) {
      const aW = getSubtaskWeight(a);
      const bW = getSubtaskWeight(b);
      if (aW !== bW) return bW - aW;
    }
    return getDue(a) - getDue(b);
  });
}

// ==========================================
// DAILY (PERSISTED AS 'GENERAL'), SUBTASK-PRIORITY & NESTED SUB-SUBTASK HELPERS
// ==========================================

export function isGeneralTask(task: Pick<TaskItem, 'taskType'>): boolean {
  return task.taskType === 'GENERAL';
}

export function formatTaskCategoryDisplay(
  category: string,
  taskType?: TaskItem['taskType'],
): string {
  const trimmed = (category ?? '').trim();
  if (taskType === 'GENERAL' && (!trimmed || trimmed.toLowerCase() === 'general')) {
    return 'Daily';
  }
  return trimmed || (taskType === 'GENERAL' ? 'Daily' : 'Personal');
}

export function usesPriorityBySubtasks(
  task: Pick<TaskItem, 'taskType' | 'priorityBySubtasks'>,
): boolean {
  return Boolean(task.priorityBySubtasks);
}

export function countTaskSubtaskSteps(
  source: Pick<TaskItem, 'subtasks'> | SubtaskItem[],
): { topLevel: number; nested: number; total: number } {
  const list = Array.isArray(source) ? source : (source.subtasks ?? []);
  let nested = 0;
  for (const s of list) {
    nested += s.children?.length ?? 0;
  }
  return {
    topLevel: list.length,
    nested,
    total: list.length + nested,
  };
}

export function derivePriorityFromSubtaskCount(totalSteps: number): TaskPriority {
  if (totalSteps >= 5) return 'HIGH';
  if (totalSteps >= 2) return 'MEDIUM';
  return 'LOW';
}

export function resolveEffectiveTaskPriority(
  task: Pick<TaskItem, 'priority' | 'taskType' | 'priorityBySubtasks' | 'subtasks'>,
): TaskPriority {
  if (usesPriorityBySubtasks(task)) {
    return derivePriorityFromSubtaskCount(countTaskSubtaskSteps(task).total);
  }
  return task.priority;
}

export function getDailyLogForDay(
  task: Pick<TaskItem, 'dailyLogs'>,
  dayKey = getTodayDayKey(),
): DailyTaskLogEntry | null {
  return (task.dailyLogs ?? []).find((lg) => lg.dayKey === dayKey) ?? null;
}

export function upsertDailyLogEntry(
  logs: DailyTaskLogEntry[] | undefined,
  nextEntry: DailyTaskLogEntry,
): DailyTaskLogEntry[] {
  const clean = (logs ?? []).filter((lg) => lg.dayKey !== nextEntry.dayKey);
  return [
    {
      ...nextEntry,
      updatedAtMillis: nextEntry.updatedAtMillis ?? Date.now(),
    },
    ...clean,
  ]
    .sort((a, b) => b.dayKey.localeCompare(a.dayKey))
    .slice(0, CADENCE_LIMITS.DAILY_LOGS_MAX);
}

export function isTaskCompletedForDay(
  task: Pick<TaskItem, 'completed' | 'taskType' | 'dailyLogs'>,
  dayKey = getTodayDayKey(),
): boolean {
  if (isGeneralTask(task)) {
    return Boolean(getDailyLogForDay(task, dayKey)?.completed);
  }
  return Boolean(task.completed);
}

export function isSubtaskCompletedForDay(
  task: Pick<TaskItem, 'taskType' | 'dailyLogs'>,
  subtask: Pick<SubtaskItem, 'id' | 'completed'>,
  dayKey = getTodayDayKey(),
): boolean {
  if (isGeneralTask(task)) {
    const log = getDailyLogForDay(task, dayKey);
    return Boolean(log?.completedSubtaskIds?.includes(subtask.id));
  }
  return Boolean(subtask.completed);
}

export function makeSubtaskChildKey(subtaskId: string, childId: string): string {
  return `${subtaskId}:${childId}`;
}

export function isChildCompletedForDay(
  task: Pick<TaskItem, 'taskType' | 'dailyLogs'>,
  subtaskId: string,
  child: Pick<SubtaskChildItem, 'id' | 'completed'>,
  dayKey = getTodayDayKey(),
): boolean {
  if (isGeneralTask(task)) {
    const log = getDailyLogForDay(task, dayKey);
    return Boolean(log?.completedChildKeys?.includes(makeSubtaskChildKey(subtaskId, child.id)));
  }
  return Boolean(child.completed);
}

export function getSubtaskProgressForDay(
  task: Pick<TaskItem, 'taskType' | 'dailyLogs' | 'subtasks'>,
  dayKey = getTodayDayKey(),
): { done: number; total: number } {
  const list = task.subtasks ?? [];
  const done = list.filter((s) => isSubtaskCompletedForDay(task, s, dayKey)).length;
  return { done, total: list.length };
}

export function hasIncompleteSubtasksForDay(
  task: Pick<TaskItem, 'taskType' | 'dailyLogs' | 'subtasks'>,
  dayKey = getTodayDayKey(),
): boolean {
  return (task.subtasks ?? []).some((s) => !isSubtaskCompletedForDay(task, s, dayKey));
}

export function getSubtaskChildProgress(
  subtask: Pick<SubtaskItem, 'id' | 'children'>,
  parentTask?: Pick<TaskItem, 'taskType' | 'dailyLogs'>,
  dayKey = getTodayDayKey(),
): { done: number; total: number } {
  const children = subtask.children ?? [];
  if (children.length === 0) return { done: 0, total: 0 };
  const done = parentTask
    ? children.filter((ch) => isChildCompletedForDay(parentTask, subtask.id, ch, dayKey)).length
    : children.filter((ch) => ch.completed).length;
  return { done, total: children.length };
}

export function computeGeneralTaskStreak(
  task: Pick<TaskItem, 'dailyLogs'>,
  todayKey = getTodayDayKey(),
): number {
  const completedDays = new Set(
    (task.dailyLogs ?? []).filter((lg) => lg.completed).map((lg) => lg.dayKey),
  );
  if (completedDays.size === 0) return 0;
  let streak = 0;
  let cursor = completedDays.has(todayKey) ? todayKey : shiftDayKey(todayKey, -1);
  while (completedDays.has(cursor)) {
    streak += 1;
    cursor = shiftDayKey(cursor, -1);
  }
  return streak;
}

// ==========================================
// SUNDAY–SATURDAY WEEKLY REFRESH & SNAPSHOT HELPERS
// ==========================================

export function getWeekStartSundayKey(dayKey = getTodayDayKey()): string {
  const d = parseDayKey(dayKey) ?? new Date();
  const offset = d.getDay(); // Sunday = 0, Saturday = 6
  const sun = new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset);
  return formatDayKey(sun);
}

export function getWeekEndSaturdayKey(dayKey = getTodayDayKey()): string {
  return shiftDayKey(getWeekStartSundayKey(dayKey), 6);
}

export function getLastCompletedWeekRange(nowMillis = Date.now()): {
  weekStartKey: string;
  weekEndKey: string;
  weekStartMillis: number;
  weekEndMillis: number;
} {
  const todayKey = formatDayKey(new Date(nowMillis));
  const currentSunday = getWeekStartSundayKey(todayKey);
  const lastSaturdayKey = shiftDayKey(currentSunday, -1);
  const lastSundayKey = shiftDayKey(lastSaturdayKey, -6);
  const startDate = parseDayKey(lastSundayKey) ?? new Date(nowMillis);
  const endDate = parseDayKey(lastSaturdayKey) ?? new Date(nowMillis);
  startDate.setHours(0, 0, 0, 0);
  endDate.setHours(23, 59, 59, 999);
  return {
    weekStartKey: lastSundayKey,
    weekEndKey: lastSaturdayKey,
    weekStartMillis: startDate.getTime(),
    weekEndMillis: endDate.getTime(),
  };
}

export function formatWeekRangeLabel(weekStartKey: string, weekEndKey: string): string {
  const s = parseDayKey(weekStartKey);
  const e = parseDayKey(weekEndKey);
  if (!s || !e) return `${weekStartKey} – ${weekEndKey}`;
  const sameYear = s.getFullYear() === e.getFullYear();
  const sText = s.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const eText = e.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  return `${sText} – ${eText}`;
}

function toWeeklyArchivedTask(task: TaskItem): WeeklyArchivedTask {
  const { done, total } = getSubtaskProgress(task);
  return {
    id: task.id,
    title: task.title,
    notes: task.notes ?? '',
    priority: resolveEffectiveTaskPriority(task),
    category: formatTaskCategoryDisplay(task.category, task.taskType),
    aimId: task.aimId ?? null,
    dueAtMillis: task.dueAtMillis ?? null,
    completedAtMillis: task.completedAtMillis ?? null,
    subtaskDone: done,
    subtaskTotal: total,
    subtasks: (task.subtasks ?? []).map((s) => ({ ...s })),
  };
}

export interface BuildWeeklySnapshotResult {
  snapshot: WeeklyProgressSnapshot;
  archivedTaskIds: string[];
  hasMeaningfulData: boolean;
}

export function buildWeeklyProgressSnapshot(params: {
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  weekStartKey: string;
  weekEndKey: string;
  userId: string;
  nowMillis?: number;
}): BuildWeeklySnapshotResult {
  const { tasks, blocks, journalEntries, weekStartKey, weekEndKey, userId } = params;
  const nowMillis = params.nowMillis ?? Date.now();
  const endDate = parseDayKey(weekEndKey) ?? new Date(nowMillis);
  endDate.setHours(23, 59, 59, 999);
  const weekEndMillis = endDate.getTime();

  const completedTasks: WeeklyArchivedTask[] = [];
  const overdueTasks: WeeklyArchivedTask[] = [];
  const archivedTaskIds: string[] = [];
  const dailySummary: WeeklyDailySummary[] = [];
  let dailyCheckInsCount = 0;

  for (const t of tasks) {
    if (isGeneralTask(t)) {
      const weekLogs = (t.dailyLogs ?? []).filter(
        (lg) => lg.dayKey >= weekStartKey && lg.dayKey <= weekEndKey,
      );
      const completedDayKeys = weekLogs
        .filter((lg) => lg.completed)
        .map((lg) => lg.dayKey)
        .sort();
      const notes = weekLogs
        .filter((lg) => lg.note.trim().length > 0)
        .map((lg) => ({ dayKey: lg.dayKey, note: lg.note.trim() }))
        .sort((a, b) => a.dayKey.localeCompare(b.dayKey));
      dailyCheckInsCount += completedDayKeys.length;
      dailySummary.push({
        taskId: t.id,
        title: t.title,
        category: formatTaskCategoryDisplay(t.category, t.taskType),
        daysCompleted: completedDayKeys.length,
        streak: computeGeneralTaskStreak(t, weekEndKey),
        completedDayKeys,
        notes,
      });
      continue;
    }

    if (t.completed) {
      const doneAt =
        t.completedAtMillis ??
        t.updatedAt?.toDate().getTime() ??
        t.localUpdatedAtMillis ??
        weekEndMillis;
      if (doneAt <= weekEndMillis) {
        completedTasks.push(toWeeklyArchivedTask(t));
        archivedTaskIds.push(t.id);
      }
      continue;
    }

    if (t.dueAtMillis != null && t.dueAtMillis <= weekEndMillis) {
      overdueTasks.push(toWeeklyArchivedTask(t));
      archivedTaskIds.push(t.id);
    }
  }

  const weekBlocks: WeeklyTimeBlockSummary[] = blocks
    .filter((b) => b.dayKey >= weekStartKey && b.dayKey <= weekEndKey)
    .sort((a, b) => {
      if (a.dayKey !== b.dayKey) return a.dayKey.localeCompare(b.dayKey);
      return a.startMinuteOfDay - b.startMinuteOfDay;
    })
    .map((b) => ({
      id: b.id,
      title: b.title,
      dayKey: b.dayKey,
      startMinuteOfDay: b.startMinuteOfDay,
      durationMinutes: b.durationMinutes,
      category: b.category,
      completed: Boolean(b.completed),
    }));

  const blocksCompletedCount = weekBlocks.filter((b) => b.completed).length;
  const focusedMinutes = weekBlocks.reduce((sum, b) => sum + Math.max(0, b.durationMinutes), 0);

  const weekReflections: WeeklyReflectionSummary[] = journalEntries
    .filter((e) => e.dayKey >= weekStartKey && e.dayKey <= weekEndKey)
    .sort((a, b) => b.dayKey.localeCompare(a.dayKey))
    .map((e) => ({
      id: e.id,
      dayKey: e.dayKey,
      title: e.title,
      mood: e.mood,
      ...(e.mood === 'OTHER' && e.customMood ? { customMood: e.customMood } : {}),
      energyLevel: e.energyLevel,
    }));

  const taskDenom = completedTasks.length + overdueTasks.length;
  const dailyPossible = dailySummary.length * 7;
  const completionRate =
    taskDenom > 0
      ? Math.round((completedTasks.length / taskDenom) * 100)
      : dailyPossible > 0
        ? Math.round((dailyCheckInsCount / dailyPossible) * 100)
        : 0;

  const hasMeaningfulData =
    completedTasks.length > 0 ||
    overdueTasks.length > 0 ||
    dailyCheckInsCount > 0 ||
    dailySummary.some((d) => d.notes.length > 0) ||
    weekBlocks.length > 0 ||
    weekReflections.length > 0;

  const snapshot: WeeklyProgressSnapshot = {
    id: `week_${weekStartKey}_${weekEndKey}`,
    userId,
    weekStartKey,
    weekEndKey,
    createdAtMillis: nowMillis,
    completionRate,
    stats: {
      completedTasksCount: completedTasks.length,
      overdueTasksCount: overdueTasks.length,
      dailyTasksCount: dailySummary.length,
      dailyCheckInsCount,
      blocksTotalCount: weekBlocks.length,
      blocksCompletedCount,
      focusedMinutes,
      reflectionsCount: weekReflections.length,
    },
    completedTasks,
    overdueTasks,
    dailySummary,
    timeBlocks: weekBlocks,
    reflections: weekReflections,
  };

  return { snapshot, archivedTaskIds, hasMeaningfulData };
}

export function formatWeeklySnapshotMarkdown(snapshot: WeeklyProgressSnapshot): string {
  const lines: string[] = [
    `# Weekly Progress (${formatWeekRangeLabel(snapshot.weekStartKey, snapshot.weekEndKey)})`,
    '',
    `- Completion Rate: ${snapshot.completionRate}%`,
    `- Completed Tasks: ${snapshot.stats.completedTasksCount}`,
    `- Overdue Tasks Archived: ${snapshot.stats.overdueTasksCount}`,
    `- Daily Check-ins: ${snapshot.stats.dailyCheckInsCount} (${snapshot.stats.dailyTasksCount} routines)`,
    `- Time Blocks: ${snapshot.stats.blocksCompletedCount}/${snapshot.stats.blocksTotalCount} (${formatDurationShort(snapshot.stats.focusedMinutes || 0)})`,
    `- Reflections: ${snapshot.stats.reflectionsCount}`,
    '',
  ];

  if (snapshot.completedTasks.length > 0) {
    lines.push('## Completed Tasks');
    for (const t of snapshot.completedTasks) {
      lines.push(`- [x] ${t.title} (${t.priority} · ${t.category})`);
    }
    lines.push('');
  }

  if (snapshot.overdueTasks.length > 0) {
    lines.push('## Overdue Tasks');
    for (const t of snapshot.overdueTasks) {
      lines.push(`- [ ] ${t.title} (${t.priority} · ${t.category})`);
    }
    lines.push('');
  }

  if (snapshot.dailySummary.length > 0) {
    lines.push('## Daily Habits');
    for (const d of snapshot.dailySummary) {
      lines.push(`- ${d.title}: ${d.daysCompleted}/7 days (streak: ${d.streak}d)`);
      for (const n of d.notes) {
        lines.push(`  - ${n.dayKey}: ${n.note}`);
      }
    }
    lines.push('');
  }

  if (snapshot.timeBlocks.length > 0) {
    lines.push('## Time Blocks');
    for (const b of snapshot.timeBlocks) {
      lines.push(
        `- ${b.completed ? '[x]' : '[ ]'} ${b.dayKey} ${formatRange(b.startMinuteOfDay, b.durationMinutes)} — ${b.title}`,
      );
    }
    lines.push('');
  }

  if (snapshot.reflections.length > 0) {
    lines.push('## Reflections');
    for (const r of snapshot.reflections) {
      lines.push(`- ${r.dayKey}: ${r.title} (${r.mood}, Energy ${r.energyLevel}/5)`);
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

// ==========================================
// PER-TASK PROGRESS CALENDAR HELPERS
// ==========================================

export type TaskCalendarColorState = 'overdue' | 'active' | 'upcoming' | 'daily' | 'neutral';

export interface TaskCalendarCell {
  dayKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  colorState: TaskCalendarColorState;
  isCompleted: boolean;
  isCreationDay: boolean;
  isDueDay: boolean;
  logCount: number;
  hasNote: boolean;
  blockMinutes: number;
  accessibilityLabel: string;
}

export interface TaskCalendarMonthData {
  monthAnchorKey: string;
  monthLabel: string;
  year: number;
  monthIndex: number;
  isDaily: boolean;
  isOverdue: boolean;
  isCompleted: boolean;
  creationDayKey: string;
  dueDayKey: string | null;
  completedDayKey: string | null;
  streak: number;
  monthCompletedCount: number;
  monthDaysElapsed: number;
  monthTotalDays: number;
  monthLoggedDaysCount: number;
  overdueDaysCount: number;
  daysUntilDue: number | null;
  daysSinceCreation: number;
  cells: TaskCalendarCell[];
}

export function diffDaysBetweenKeys(fromDayKey: string, toDayKey: string): number {
  const from = parseDayKey(fromDayKey);
  const to = parseDayKey(toDayKey);
  if (!from || !to) return 0;
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function getTaskCreationDayKey(
  task: Pick<TaskItem, 'createdAt' | 'localCreatedAtMillis'>,
  fallbackDayKey = getTodayDayKey(),
): string {
  const millis = task.createdAt?.toDate().getTime() ?? task.localCreatedAtMillis ?? null;
  if (millis != null && Number.isFinite(millis) && millis > 0) {
    return formatDayKey(new Date(millis));
  }
  return fallbackDayKey;
}

export function buildTaskCalendarMonthData(params: {
  task: TaskItem;
  subtask: SubtaskItem | null;
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  monthAnchorKey: string;
  selectedDayKey: string;
  nowMillis?: number;
}): TaskCalendarMonthData {
  const { task, subtask, blocks, journalEntries, monthAnchorKey, selectedDayKey } = params;
  const nowMillis = params.nowMillis ?? Date.now();
  const todayKey = formatDayKey(new Date(nowMillis));
  const isDaily = isGeneralTask(task);

  const anchorDate = parseDayKey(monthAnchorKey) ?? parseDayKey(todayKey) ?? new Date(nowMillis);
  const year = anchorDate.getFullYear();
  const monthIndex = anchorDate.getMonth();
  const firstOfMonth = new Date(year, monthIndex, 1);
  const monthTotalDays = new Date(year, monthIndex + 1, 0).getDate();
  const monthLabel = firstOfMonth.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  // Collect log counts per day for this exact task (or subtask)
  const logsByDay = new Map<string, number>();
  for (const j of journalEntries) {
    if (j.taskId !== task.id) continue;
    if (subtask) {
      if (j.subtaskId !== subtask.id) continue;
    } else if (j.subtaskId) {
      continue;
    }
    logsByDay.set(j.dayKey, (logsByDay.get(j.dayKey) ?? 0) + 1);
  }

  // Collect time-block minutes per day for this task (or subtask)
  const blockMinsByDay = new Map<string, number>();
  for (const b of blocks) {
    if (b.linkedTaskId !== task.id) continue;
    if (subtask && b.linkedSubtaskId !== subtask.id) continue;
    const dur = Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
    blockMinsByDay.set(b.dayKey, (blockMinsByDay.get(b.dayKey) ?? 0) + dur);
  }

  // Map daily logs for fast lookup
  const dailyLogByDay = new Map<string, DailyTaskLogEntry>();
  for (const lg of task.dailyLogs ?? []) {
    dailyLogByDay.set(lg.dayKey, lg);
  }

  const targetDueMillis = subtask ? (subtask.dueAtMillis ?? null) : (task.dueAtMillis ?? null);
  const targetCompleted = subtask ? Boolean(subtask.completed) : Boolean(task.completed);
  const targetCompletedMillis = subtask
    ? (subtask.completedAtMillis ?? null)
    : (task.completedAtMillis ?? null);

  const creationDayKey = getTaskCreationDayKey(task, todayKey);
  const dueDayKey = targetDueMillis != null ? formatDayKey(new Date(targetDueMillis)) : null;
  const completedDayKey =
    !isDaily && targetCompleted && targetCompletedMillis != null
      ? formatDayKey(new Date(targetCompletedMillis))
      : !isDaily && targetCompleted
        ? dueDayKey ?? todayKey
        : null;

  const isOverdue = !isDaily && !targetCompleted && targetDueMillis != null && targetDueMillis < nowMillis;
  const overdueDaysCount =
    isOverdue && dueDayKey ? Math.max(1, diffDaysBetweenKeys(dueDayKey, todayKey) || 1) : 0;
  const daysUntilDue =
    !isDaily && dueDayKey && !targetCompleted ? diffDaysBetweenKeys(todayKey, dueDayKey) : null;
  const daysSinceCreation = Math.max(1, diffDaysBetweenKeys(creationDayKey, todayKey) + 1);

  const streak = isDaily ? computeGeneralTaskStreak(task, todayKey) : 0;

  // Build 6-week (42 cells) or 5-week (35 cells) Sunday-start grid
  const startDow = firstOfMonth.getDay(); // 0 = Sun
  const totalGridCells = startDow + monthTotalDays > 35 ? 42 : 35;

  const overdueRangeStart =
    isOverdue && dueDayKey
      ? creationDayKey <= dueDayKey
        ? creationDayKey
        : dueDayKey
      : null;

  let monthCompletedCount = 0;
  let monthDaysElapsed = 0;
  let monthLoggedDaysCount = 0;

  const cells: TaskCalendarCell[] = [];
  for (let i = 0; i < totalGridCells; i++) {
    const cellDate = new Date(year, monthIndex, 1 - startDow + i);
    const dayKey = formatDayKey(cellDate);
    const inCurrentMonth = cellDate.getMonth() === monthIndex;
    const isToday = dayKey === todayKey;
    const isSelected = dayKey === selectedDayKey;
    const dailyLog = dailyLogByDay.get(dayKey);
    const logCount = logsByDay.get(dayKey) ?? 0;
    const hasNote = isDaily && Boolean(dailyLog?.note?.trim());
    const blockMinutes = blockMinsByDay.get(dayKey) ?? 0;

    let isCompleted = false;
    if (isDaily) {
      isCompleted = subtask
        ? isSubtaskCompletedForDay(task, subtask, dayKey)
        : Boolean(dailyLog?.completed);
    } else if (targetCompleted && completedDayKey === dayKey) {
      isCompleted = true;
    }

    if (inCurrentMonth) {
      if (isCompleted) monthCompletedCount += 1;
      if (dayKey <= todayKey) monthDaysElapsed += 1;
      if (logCount > 0 || hasNote) monthLoggedDaysCount += 1;
    }

    // Color state strictly honoring user's exact specification:
    // - Daily task: all days Blue (selected day overrides visually to Green in UI)
    // - Standard task:
    //   - Overdue & not completed: creation day through deadline = Red
    //   - Active task days = Blue
    //   - Upcoming task days = Yellow
    let colorState: TaskCalendarColorState = 'neutral';
    if (isDaily) {
      colorState = 'daily';
    } else if (isOverdue && dueDayKey && overdueRangeStart) {
      if (dayKey >= overdueRangeStart && dayKey <= dueDayKey) {
        colorState = 'overdue';
      }
    } else if (!targetCompleted) {
      if (dueDayKey) {
        const rangeStart = creationDayKey <= dueDayKey ? creationDayKey : dueDayKey;
        if (dayKey > todayKey && dayKey <= dueDayKey) {
          colorState = 'upcoming';
        } else if (creationDayKey > todayKey && dayKey >= rangeStart && dayKey <= dueDayKey) {
          colorState = 'upcoming';
        } else if (dayKey >= creationDayKey && dayKey <= todayKey) {
          colorState = 'active';
        }
      } else {
        // Active ongoing standard task without deadline
        if (dayKey >= creationDayKey && dayKey <= todayKey) {
          colorState = 'active';
        } else if (creationDayKey > todayKey && dayKey === creationDayKey) {
          colorState = 'upcoming';
        }
      }
    } else if (completedDayKey) {
      const doneStart = creationDayKey <= completedDayKey ? creationDayKey : completedDayKey;
      if (dayKey >= doneStart && dayKey <= completedDayKey) {
        colorState = 'active';
      }
    }

    const readableDate = cellDate.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    const statusParts: string[] = [];
    if (isSelected) statusParts.push('Selected day');
    if (isToday) statusParts.push('Today');
    if (colorState === 'overdue') statusParts.push('Overdue window');
    else if (colorState === 'upcoming') statusParts.push('Upcoming');
    else if (colorState === 'active') statusParts.push('Active');
    else if (colorState === 'daily') statusParts.push('Daily');
    if (isCompleted) statusParts.push('Completed');
    if (logCount > 0) statusParts.push(`${logCount} journal ${logCount === 1 ? 'log' : 'logs'}`);
    if (hasNote) statusParts.push('Has note');
    if (blockMinutes > 0) statusParts.push(`${formatDurationShort(blockMinutes)} focused`);

    cells.push({
      dayKey,
      dayNumber: cellDate.getDate(),
      inCurrentMonth,
      isToday,
      isSelected,
      colorState,
      isCompleted,
      isCreationDay: dayKey === creationDayKey,
      isDueDay: dueDayKey === dayKey,
      logCount,
      hasNote,
      blockMinutes,
      accessibilityLabel: `${readableDate}${statusParts.length > 0 ? ` — ${statusParts.join(', ')}` : ''}`,
    });
  }

  return {
    monthAnchorKey: formatDayKey(firstOfMonth),
    monthLabel,
    year,
    monthIndex,
    isDaily,
    isOverdue,
    isCompleted: targetCompleted,
    creationDayKey,
    dueDayKey,
    completedDayKey,
    streak,
    monthCompletedCount,
    monthDaysElapsed,
    monthTotalDays,
    monthLoggedDaysCount,
    overdueDaysCount,
    daysUntilDue,
    daysSinceCreation,
    cells,
  };
}

// ==========================================
// AIM TIMELINE, ENTITY PROGRESS CALENDAR & JOURNAL ALLOTMENT HELPERS
// ==========================================

export interface AimTimelineEvent {
  id: string;
  kind: 'journal' | 'milestone_journal' | 'task_journal' | 'milestone_done' | 'aim_achieved';
  dayKey: string;
  timestampMillis: number;
  title: string;
  subtitle?: string;
  contextLabel?: string;
  progressPercent?: number | null;
  journalEntry?: JournalEntryItem;
}

export function buildAimTimeline(
  aim: AimItem,
  tasks: TaskItem[],
  journalEntries: JournalEntryItem[],
): AimTimelineEvent[] {
  const events: AimTimelineEvent[] = [];
  const milestoneById = new Map((aim.milestones ?? []).map((m) => [m.id, m]));
  const aimTaskIds = new Set(tasks.filter((t) => t.aimId === aim.id).map((t) => t.id));
  const taskById = new Map(tasks.map((t) => [t.id, t]));

  for (const j of journalEntries) {
    const matchesAim = j.aimId === aim.id;
    const matchesTask = Boolean(j.taskId && aimTaskIds.has(j.taskId));
    if (!matchesAim && !matchesTask) continue;

    const ts =
      j.createdAt?.toDate().getTime() ??
      j.localCreatedAtMillis ??
      parseDayKey(j.dayKey)?.getTime() ??
      0;

    if (j.taskId) {
      const linkedTask = taskById.get(j.taskId);
      events.push({
        id: `aj_${j.id}`,
        kind: 'task_journal',
        dayKey: j.dayKey,
        timestampMillis: ts,
        title: j.title,
        subtitle: j.content.trim() || undefined,
        contextLabel: linkedTask ? `Task: ${linkedTask.title}` : 'Task log',
        progressPercent: typeof j.progressPercent === 'number' ? j.progressPercent : null,
        journalEntry: j,
      });
    } else if (j.milestoneId) {
      const ms = milestoneById.get(j.milestoneId);
      events.push({
        id: `aj_${j.id}`,
        kind: 'milestone_journal',
        dayKey: j.dayKey,
        timestampMillis: ts,
        title: j.title,
        subtitle: j.content.trim() || undefined,
        contextLabel: ms ? `Milestone: ${ms.title}` : 'Milestone log',
        progressPercent: typeof j.progressPercent === 'number' ? j.progressPercent : null,
        journalEntry: j,
      });
    } else {
      events.push({
        id: `aj_${j.id}`,
        kind: 'journal',
        dayKey: j.dayKey,
        timestampMillis: ts,
        title: j.title,
        subtitle: j.content.trim() || undefined,
        progressPercent: typeof j.progressPercent === 'number' ? j.progressPercent : null,
        journalEntry: j,
      });
    }
  }

  for (const ms of aim.milestones ?? []) {
    if (ms.completed && ms.completedAtMillis) {
      events.push({
        id: `ams_done_${ms.id}`,
        kind: 'milestone_done',
        dayKey: formatDayKey(new Date(ms.completedAtMillis)),
        timestampMillis: ms.completedAtMillis,
        title: `Completed milestone: ${ms.title}`,
        progressPercent: 100,
      });
    }
  }

  if (aim.status === 'ACHIEVED' && aim.achievedAtMillis) {
    events.push({
      id: `a_achieved_${aim.id}`,
      kind: 'aim_achieved',
      dayKey: formatDayKey(new Date(aim.achievedAtMillis)),
      timestampMillis: aim.achievedAtMillis,
      title: `Achieved aim: ${aim.title}`,
      progressPercent: 100,
    });
  }

  return events.sort((a, b) => {
    if (a.dayKey !== b.dayKey) return b.dayKey.localeCompare(a.dayKey);
    return b.timestampMillis - a.timestampMillis;
  });
}

export function buildEntityProgressCalendarMonthData(params: {
  creationDayKey: string;
  targetDayKey: string | null;
  isCompleted: boolean;
  completedDayKey: string | null;
  logsByDay: Map<string, number>;
  blockMinsByDay: Map<string, number>;
  monthAnchorKey: string;
  selectedDayKey: string;
  nowMillis?: number;
}): TaskCalendarMonthData {
  const {
    creationDayKey,
    targetDayKey,
    isCompleted,
    completedDayKey,
    logsByDay,
    blockMinsByDay,
    monthAnchorKey,
    selectedDayKey,
  } = params;
  const nowMillis = params.nowMillis ?? Date.now();
  const todayKey = formatDayKey(new Date(nowMillis));

  const anchorDate = parseDayKey(monthAnchorKey) ?? parseDayKey(todayKey) ?? new Date(nowMillis);
  const year = anchorDate.getFullYear();
  const monthIndex = anchorDate.getMonth();
  const firstOfMonth = new Date(year, monthIndex, 1);
  const monthTotalDays = new Date(year, monthIndex + 1, 0).getDate();
  const monthLabel = firstOfMonth.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const isOverdue = !isCompleted && targetDayKey != null && targetDayKey < todayKey;
  const overdueDaysCount =
    isOverdue && targetDayKey ? Math.max(1, diffDaysBetweenKeys(targetDayKey, todayKey) || 1) : 0;
  const daysUntilDue =
    targetDayKey && !isCompleted ? diffDaysBetweenKeys(todayKey, targetDayKey) : null;
  const daysSinceCreation = Math.max(1, diffDaysBetweenKeys(creationDayKey, todayKey) + 1);

  const startDow = firstOfMonth.getDay();
  const totalGridCells = startDow + monthTotalDays > 35 ? 42 : 35;

  const overdueRangeStart =
    isOverdue && targetDayKey
      ? creationDayKey <= targetDayKey
        ? creationDayKey
        : targetDayKey
      : null;

  let monthCompletedCount = 0;
  let monthDaysElapsed = 0;
  let monthLoggedDaysCount = 0;

  const cells: TaskCalendarCell[] = [];
  for (let i = 0; i < totalGridCells; i++) {
    const cellDate = new Date(year, monthIndex, 1 - startDow + i);
    const dayKey = formatDayKey(cellDate);
    const inCurrentMonth = cellDate.getMonth() === monthIndex;
    const isToday = dayKey === todayKey;
    const isSelected = dayKey === selectedDayKey;
    const logCount = logsByDay.get(dayKey) ?? 0;
    const blockMinutes = blockMinsByDay.get(dayKey) ?? 0;
    const cellCompleted = isCompleted && completedDayKey === dayKey;

    if (inCurrentMonth) {
      if (cellCompleted) monthCompletedCount += 1;
      if (dayKey <= todayKey) monthDaysElapsed += 1;
      if (logCount > 0) monthLoggedDaysCount += 1;
    }

    let colorState: TaskCalendarColorState = 'neutral';
    if (isOverdue && targetDayKey && overdueRangeStart) {
      if (dayKey >= overdueRangeStart && dayKey <= targetDayKey) {
        colorState = 'overdue';
      }
    } else if (!isCompleted) {
      if (targetDayKey) {
        const rangeStart = creationDayKey <= targetDayKey ? creationDayKey : targetDayKey;
        if (dayKey > todayKey && dayKey <= targetDayKey) {
          colorState = 'upcoming';
        } else if (creationDayKey > todayKey && dayKey >= rangeStart && dayKey <= targetDayKey) {
          colorState = 'upcoming';
        } else if (dayKey >= creationDayKey && dayKey <= todayKey) {
          colorState = 'active';
        }
      } else {
        if (dayKey >= creationDayKey && dayKey <= todayKey) {
          colorState = 'active';
        } else if (creationDayKey > todayKey && dayKey === creationDayKey) {
          colorState = 'upcoming';
        }
      }
    } else if (completedDayKey) {
      const doneStart = creationDayKey <= completedDayKey ? creationDayKey : completedDayKey;
      if (dayKey >= doneStart && dayKey <= completedDayKey) {
        colorState = 'active';
      }
    }

    const readableDate = cellDate.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    const statusParts: string[] = [];
    if (isSelected) statusParts.push('Selected day');
    if (isToday) statusParts.push('Today');
    if (colorState === 'overdue') statusParts.push('Overdue window');
    else if (colorState === 'upcoming') statusParts.push('Upcoming');
    else if (colorState === 'active') statusParts.push('Active');
    if (cellCompleted) statusParts.push('Completed');
    if (logCount > 0) statusParts.push(`${logCount} journal ${logCount === 1 ? 'log' : 'logs'}`);
    if (blockMinutes > 0) statusParts.push(`${formatDurationShort(blockMinutes)} focused`);

    cells.push({
      dayKey,
      dayNumber: cellDate.getDate(),
      inCurrentMonth,
      isToday,
      isSelected,
      colorState,
      isCompleted: cellCompleted,
      isCreationDay: dayKey === creationDayKey,
      isDueDay: targetDayKey === dayKey,
      logCount,
      hasNote: false,
      blockMinutes,
      accessibilityLabel: `${readableDate}${statusParts.length > 0 ? ` — ${statusParts.join(', ')}` : ''}`,
    });
  }

  return {
    monthAnchorKey: formatDayKey(firstOfMonth),
    monthLabel,
    year,
    monthIndex,
    isDaily: false,
    isOverdue,
    isCompleted,
    creationDayKey,
    dueDayKey: targetDayKey,
    completedDayKey,
    streak: 0,
    monthCompletedCount,
    monthDaysElapsed,
    monthTotalDays,
    monthLoggedDaysCount,
    overdueDaysCount,
    daysUntilDue,
    daysSinceCreation,
    cells,
  };
}

export interface JournalAllotmentCell {
  dayKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  isSelected: boolean;
  reflectionsCount: number;
  taskLogsCount: number;
  dailyDoneCount: number;
  dailyTotalCount: number;
  dailyNotesCount: number;
  blocksCount: number;
  blocksDoneCount: number;
  blockMinutes: number;
  totalActivity: number;
  accessibilityLabel: string;
}

export interface JournalAllotmentMonthData {
  monthAnchorKey: string;
  monthLabel: string;
  monthReflectionsCount: number;
  monthDailyCheckInsCount: number;
  monthTaskLogsCount: number;
  monthBlocksCount: number;
  monthBlockMinutes: number;
  cells: JournalAllotmentCell[];
}

export function buildJournalAllotmentMonthData(params: {
  entries: JournalEntryItem[];
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  monthAnchorKey: string;
  selectedDayKey: string;
  nowMillis?: number;
}): JournalAllotmentMonthData {
  const { entries, tasks, blocks, monthAnchorKey, selectedDayKey } = params;
  const nowMillis = params.nowMillis ?? Date.now();
  const todayKey = formatDayKey(new Date(nowMillis));

  const anchorDate = parseDayKey(monthAnchorKey) ?? parseDayKey(todayKey) ?? new Date(nowMillis);
  const year = anchorDate.getFullYear();
  const monthIndex = anchorDate.getMonth();
  const firstOfMonth = new Date(year, monthIndex, 1);
  const monthTotalDays = new Date(year, monthIndex + 1, 0).getDate();
  const monthLabel = firstOfMonth.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  const reflectionsByDay = new Map<string, number>();
  const taskLogsByDay = new Map<string, number>();
  for (const e of entries) {
    if (e.taskId || e.milestoneId || e.aimId) {
      taskLogsByDay.set(e.dayKey, (taskLogsByDay.get(e.dayKey) ?? 0) + 1);
    } else {
      reflectionsByDay.set(e.dayKey, (reflectionsByDay.get(e.dayKey) ?? 0) + 1);
    }
  }

  const dailyTasksList = tasks.filter((t) => isGeneralTask(t));
  const dailyDoneByDay = new Map<string, number>();
  const dailyNotesByDay = new Map<string, number>();
  for (const t of dailyTasksList) {
    for (const lg of t.dailyLogs ?? []) {
      if (lg.completed) {
        dailyDoneByDay.set(lg.dayKey, (dailyDoneByDay.get(lg.dayKey) ?? 0) + 1);
      }
      if (lg.note?.trim()) {
        dailyNotesByDay.set(lg.dayKey, (dailyNotesByDay.get(lg.dayKey) ?? 0) + 1);
      }
    }
  }

  const blocksByDay = new Map<string, { total: number; done: number; minutes: number }>();
  for (const b of blocks) {
    const prev = blocksByDay.get(b.dayKey) ?? { total: 0, done: 0, minutes: 0 };
    prev.total += 1;
    if (b.completed) prev.done += 1;
    prev.minutes += Math.max(CADENCE_LIMITS.DURATION_MIN, b.durationMinutes);
    blocksByDay.set(b.dayKey, prev);
  }

  const startDow = firstOfMonth.getDay();
  const totalGridCells = startDow + monthTotalDays > 35 ? 42 : 35;

  let monthReflectionsCount = 0;
  let monthDailyCheckInsCount = 0;
  let monthTaskLogsCount = 0;
  let monthBlocksCount = 0;
  let monthBlockMinutes = 0;

  const cells: JournalAllotmentCell[] = [];
  for (let i = 0; i < totalGridCells; i++) {
    const cellDate = new Date(year, monthIndex, 1 - startDow + i);
    const dayKey = formatDayKey(cellDate);
    const inCurrentMonth = cellDate.getMonth() === monthIndex;
    const isToday = dayKey === todayKey;
    const isSelected = dayKey === selectedDayKey;

    const reflectionsCount = reflectionsByDay.get(dayKey) ?? 0;
    const taskLogsCount = taskLogsByDay.get(dayKey) ?? 0;
    const dailyDoneCount = dailyDoneByDay.get(dayKey) ?? 0;
    const dailyNotesCount = dailyNotesByDay.get(dayKey) ?? 0;
    const blockStat = blocksByDay.get(dayKey) ?? { total: 0, done: 0, minutes: 0 };

    if (inCurrentMonth) {
      monthReflectionsCount += reflectionsCount;
      monthDailyCheckInsCount += dailyDoneCount;
      monthTaskLogsCount += taskLogsCount;
      monthBlocksCount += blockStat.total;
      monthBlockMinutes += blockStat.minutes;
    }

    const totalActivity =
      reflectionsCount + taskLogsCount + dailyDoneCount + dailyNotesCount + blockStat.total;

    const readable = cellDate.toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
    const parts: string[] = [];
    if (isSelected) parts.push('Selected day');
    if (isToday) parts.push('Today');
    if (reflectionsCount > 0) parts.push(`${reflectionsCount} reflection${reflectionsCount === 1 ? '' : 's'}`);
    if (dailyDoneCount > 0) parts.push(`${dailyDoneCount}/${dailyTasksList.length} daily done`);
    if (blockStat.total > 0) parts.push(`${blockStat.total} time block${blockStat.total === 1 ? '' : 's'}`);
    if (taskLogsCount > 0) parts.push(`${taskLogsCount} task/milestone log${taskLogsCount === 1 ? '' : 's'}`);

    cells.push({
      dayKey,
      dayNumber: cellDate.getDate(),
      inCurrentMonth,
      isToday,
      isSelected,
      reflectionsCount,
      taskLogsCount,
      dailyDoneCount,
      dailyTotalCount: dailyTasksList.length,
      dailyNotesCount,
      blocksCount: blockStat.total,
      blocksDoneCount: blockStat.done,
      blockMinutes: blockStat.minutes,
      totalActivity,
      accessibilityLabel: `${readable}${parts.length > 0 ? ` — ${parts.join(', ')}` : ' — No entries'}`,
    });
  }

  return {
    monthAnchorKey: formatDayKey(firstOfMonth),
    monthLabel,
    monthReflectionsCount,
    monthDailyCheckInsCount,
    monthTaskLogsCount,
    monthBlocksCount,
    monthBlockMinutes,
    cells,
  };
}

export interface CompletedSubtaskForDay {
  key: string;
  parentTask: TaskItem;
  subtask: SubtaskItem;
  source: 'standard' | 'daily';
  completedAtMillis?: number | null;
}

export interface CompletedDayBreakdown {
  dayKey: string;
  completedTasks: TaskItem[];
  dailyCheckIns: Array<{ task: TaskItem; note: string; updatedAtMillis?: number }>;
  completedSubtasks: CompletedSubtaskForDay[];
}

export function buildCompletedItemsForDay(
  tasks: TaskItem[],
  dayKey: string,
): CompletedDayBreakdown {
  const completedTasks: TaskItem[] = [];
  const dailyCheckIns: Array<{ task: TaskItem; note: string; updatedAtMillis?: number }> = [];
  const completedSubtasks: CompletedSubtaskForDay[] = [];
  const seenSubtaskKeys = new Set<string>();

  for (const t of tasks) {
    const isGen = isGeneralTask(t);
    const subtasks = t.subtasks ?? [];

    if (isGen) {
      const log = (t.dailyLogs ?? []).find((lg) => lg.dayKey === dayKey);
      if (log?.completed) {
        dailyCheckIns.push({
          task: t,
          note: (log.note ?? '').trim(),
          updatedAtMillis: log.updatedAtMillis,
        });
      }
      if (log?.completedSubtaskIds && log.completedSubtaskIds.length > 0) {
        const subMap = new Map(subtasks.map((s) => [s.id, s]));
        for (const subId of log.completedSubtaskIds) {
          const sub = subMap.get(subId);
          if (!sub) continue;
          const key = `${t.id}::${sub.id}`;
          if (seenSubtaskKeys.has(key)) continue;
          seenSubtaskKeys.add(key);
          completedSubtasks.push({
            key,
            parentTask: t,
            subtask: sub,
            source: 'daily',
            completedAtMillis: log.updatedAtMillis ?? null,
          });
        }
      }
      continue;
    }

    if (t.completed) {
      const doneAt =
        t.completedAtMillis ??
        t.updatedAt?.toDate().getTime() ??
        t.localUpdatedAtMillis ??
        null;
      if (doneAt != null && formatDayKey(new Date(doneAt)) === dayKey) {
        completedTasks.push(t);
      }
    }

    for (const sub of subtasks) {
      if (sub.completed && sub.completedAtMillis != null) {
        if (formatDayKey(new Date(sub.completedAtMillis)) === dayKey) {
          const key = `${t.id}::${sub.id}`;
          if (seenSubtaskKeys.has(key)) continue;
          seenSubtaskKeys.add(key);
          completedSubtasks.push({
            key,
            parentTask: t,
            subtask: sub,
            source: 'standard',
            completedAtMillis: sub.completedAtMillis,
          });
        }
      }
    }
  }

  completedTasks.sort((a, b) => {
    const aDone =
      a.completedAtMillis ?? a.updatedAt?.toDate().getTime() ?? a.localUpdatedAtMillis ?? 0;
    const bDone =
      b.completedAtMillis ?? b.updatedAt?.toDate().getTime() ?? b.localUpdatedAtMillis ?? 0;
    return bDone - aDone;
  });

  dailyCheckIns.sort((a, b) => (b.updatedAtMillis ?? 0) - (a.updatedAtMillis ?? 0));
  completedSubtasks.sort((a, b) => (b.completedAtMillis ?? 0) - (a.completedAtMillis ?? 0));

  return {
    dayKey,
    completedTasks,
    dailyCheckIns,
    completedSubtasks,
  };
}

// ==========================================
// FULL-PAGE DAY JOURNAL AGGREGATOR
// ==========================================

export interface DayJournalAimLogItem {
  entry: JournalEntryItem;
  aim: AimItem | null;
  milestone: SubtaskItem | null;
}

export interface DayJournalTaskLogItem {
  entry: JournalEntryItem;
  task: TaskItem | null;
  aim: AimItem | null;
}

export interface DayJournalSubtaskLogItem {
  entry: JournalEntryItem;
  task: TaskItem | null;
  subtask: SubtaskItem | null;
  aim: AimItem | null;
}

export interface DayJournalDailyTaskItem {
  task: TaskItem;
  log: DailyTaskLogEntry | null;
  completed: boolean;
  note: string;
  streak: number;
  subtaskDoneCount: number;
  subtaskTotalCount: number;
}

export interface DayJournalSnapshot {
  dayKey: string;
  mainReflections: JournalEntryItem[];
  aimAndMilestoneLogs: DayJournalAimLogItem[];
  taskLogs: DayJournalTaskLogItem[];
  subtaskLogs: DayJournalSubtaskLogItem[];
  dailyTasks: DayJournalDailyTaskItem[];
  dailyDoneCount: number;
  dailyTotalCount: number;
}

export function buildDayJournalData(
  dayKey: string,
  tasks: TaskItem[],
  journalEntries: JournalEntryItem[],
  aims: AimItem[],
): DayJournalSnapshot {
  const aimMap = new Map<string, AimItem>();
  for (const a of aims) aimMap.set(a.id, a);

  const taskMap = new Map<string, TaskItem>();
  for (const t of tasks) taskMap.set(t.id, t);

  const mainReflections: JournalEntryItem[] = [];
  const aimAndMilestoneLogs: DayJournalAimLogItem[] = [];
  const taskLogs: DayJournalTaskLogItem[] = [];
  const subtaskLogs: DayJournalSubtaskLogItem[] = [];

  for (const entry of journalEntries) {
    if (entry.dayKey !== dayKey) continue;

    if (entry.taskId && entry.subtaskId) {
      const task = taskMap.get(entry.taskId) ?? null;
      const subtask = task
        ? (task.subtasks ?? []).find((s) => s.id === entry.subtaskId) ?? null
        : null;
      const aim = entry.aimId
        ? aimMap.get(entry.aimId) ?? null
        : task?.aimId
          ? aimMap.get(task.aimId) ?? null
          : null;
      subtaskLogs.push({ entry, task, subtask, aim });
    } else if (entry.taskId && !entry.subtaskId) {
      const task = taskMap.get(entry.taskId) ?? null;
      const aim = entry.aimId
        ? aimMap.get(entry.aimId) ?? null
        : task?.aimId
          ? aimMap.get(task.aimId) ?? null
          : null;
      taskLogs.push({ entry, task, aim });
    } else if (entry.aimId || entry.milestoneId) {
      const aim = entry.aimId ? aimMap.get(entry.aimId) ?? null : null;
      const milestone =
        aim && entry.milestoneId
          ? (aim.milestones ?? []).find((m) => m.id === entry.milestoneId) ?? null
          : null;
      aimAndMilestoneLogs.push({ entry, aim, milestone });
    } else {
      mainReflections.push(entry);
    }
  }

  const byNewest = (a: JournalEntryItem, b: JournalEntryItem) =>
    Math.max(getSafeMillis(b.updatedAt, b.localUpdatedAtMillis), getSafeMillis(b.createdAt, b.localCreatedAtMillis)) -
    Math.max(getSafeMillis(a.updatedAt, a.localUpdatedAtMillis), getSafeMillis(a.createdAt, a.localCreatedAtMillis));

  mainReflections.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return byNewest(a, b);
  });
  aimAndMilestoneLogs.sort((a, b) => byNewest(a.entry, b.entry));
  taskLogs.sort((a, b) => byNewest(a.entry, b.entry));
  subtaskLogs.sort((a, b) => byNewest(a.entry, b.entry));

  const priorityOrder: Record<TaskPriority, number> = {
    HIGH: 0,
    MEDIUM: 1,
    LOW: 2,
  };

  const dailyTasks: DayJournalDailyTaskItem[] = [];
  let dailyDoneCount = 0;

  for (const task of tasks) {
    if (!isGeneralTask(task)) continue;
    const log = getDailyLogForDay(task, dayKey);
    const completed = isTaskCompletedForDay(task, dayKey);
    if (completed) dailyDoneCount += 1;
    const subProg = getSubtaskProgressForDay(task, dayKey);
    dailyTasks.push({
      task,
      log,
      completed,
      note: log?.note ?? '',
      streak: computeGeneralTaskStreak(task, dayKey),
      subtaskDoneCount: subProg.done,
      subtaskTotalCount: subProg.total,
    });
  }

  dailyTasks.sort((a, b) => {
    const aP = priorityOrder[resolveEffectiveTaskPriority(a.task)];
    const bP = priorityOrder[resolveEffectiveTaskPriority(b.task)];
    if (aP !== bP) return aP - bP;
    return a.task.title.localeCompare(b.task.title);
  });

  return {
    dayKey,
    mainReflections,
    aimAndMilestoneLogs,
    taskLogs,
    subtaskLogs,
    dailyTasks,
    dailyDoneCount,
    dailyTotalCount: dailyTasks.length,
  };
}
