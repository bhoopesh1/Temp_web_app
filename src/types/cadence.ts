import type { Timestamp } from 'firebase/firestore';

export type TaskPriority = 'HIGH' | 'MEDIUM' | 'LOW';
export type TaskType = 'STANDARD' | 'GENERAL';
export type TaskFilterScope = 'TODAY' | 'GENERAL' | 'UPCOMING' | 'OVERDUE' | 'ALL' | 'COMPLETED';
export type CalendarRange = '1D' | '3D' | '1W' | '2W' | '1M' | '3M' | '6M' | '1Y';
export type AimHorizon = '1M' | '3M' | '6M' | '1Y' | 'YEARS' | 'ONGOING';
export type AimStatus = 'ACTIVE' | 'PAUSED' | 'ACHIEVED';
export type JournalMood =
  | 'RADIANT'
  | 'GOOD'
  | 'CALM'
  | 'REFLECTIVE'
  | 'TIRED'
  | 'STRESSED'
  | 'OTHER';
export type IntervalNotificationMode = 'OFF' | 'SPECIFIED' | 'RANDOM';
export type DesktopStorageMode = 'local' | 'cloud';
export type CadenceTab =
  | 'dashboard'
  | 'aims'
  | 'tasks'
  | 'calendar'
  | 'blocks'
  | 'journal'
  | 'settings';

export interface SubtaskChildItem {
  id: string;
  title: string;
  completed: boolean;
  notes?: string;
  priority?: TaskPriority;
  category?: string;
  dueAtMillis?: number | null;
  completedAtMillis?: number | null;
}

export interface DailyTaskLogEntry {
  dayKey: string;
  note: string;
  completed: boolean;
  completedSubtaskIds?: string[];
  completedChildKeys?: string[];
  updatedAtMillis?: number;
}

export interface SubtaskItem {
  id: string;
  title: string;
  completed: boolean;
  notes?: string;
  priority?: TaskPriority;
  category?: string;
  dueAtMillis?: number | null;
  reminderEnabled?: boolean;
  dailyReminderEnabled?: boolean;
  dailyReminderHour?: number;
  dailyReminderMinute?: number;
  dailyReminderRandomEnabled?: boolean;
  dailyReminderRandomCount?: number;
  dailyReminderRandomStartHour?: number;
  dailyReminderRandomEndHour?: number;
  completedAtMillis?: number | null;
  targetDateKey?: string | null;
  children?: SubtaskChildItem[];
}

export interface ProjectedSubtaskEntry {
  kind: 'subtask';
  key: string;
  parentTask: TaskItem;
  subtask: SubtaskItem;
  title: string;
  notes: string;
  priority: TaskPriority;
  category: string;
  aimId?: string | null;
  dueAtMillis?: number | null;
  reminderEnabled: boolean;
  dailyReminderEnabled: boolean;
  dailyReminderHour: number;
  dailyReminderMinute: number;
  dailyReminderRandomEnabled: boolean;
  dailyReminderRandomCount: number;
  dailyReminderRandomStartHour: number;
  dailyReminderRandomEndHour: number;
  completed: boolean;
  completedAtMillis?: number | null;
}

export interface AimItem {
  id: string;
  userId: string;
  title: string;
  description: string;
  category: string;
  priority: TaskPriority;
  horizon: AimHorizon;
  horizonYears?: number | null;
  targetDateKey?: string | null;
  status: AimStatus;
  achievedAtMillis?: number | null;
  milestones?: SubtaskItem[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  localCreatedAtMillis?: number;
  localUpdatedAtMillis?: number;
}

export interface TaskItem {
  id: string;
  userId: string;
  title: string;
  notes: string;
  priority: TaskPriority;
  category: string;
  aimId?: string | null;
  milestoneId?: string | null;
  aimOnly?: boolean;
  manualActive?: boolean;
  parentTaskId?: string | null;
  sortOrder?: number | null;
  dueAtMillis?: number | null;
  reminderEnabled: boolean;
  dailyReminderEnabled?: boolean;
  dailyReminderHour?: number;
  dailyReminderMinute?: number;
  dailyReminderRandomEnabled?: boolean;
  dailyReminderRandomCount?: number;
  dailyReminderRandomStartHour?: number;
  dailyReminderRandomEndHour?: number;
  completed: boolean;
  completedAtMillis?: number | null;
  taskType?: TaskType;
  priorityBySubtasks?: boolean;
  dailyLogs?: DailyTaskLogEntry[];
  subtasks?: SubtaskItem[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  localCreatedAtMillis?: number;
  localUpdatedAtMillis?: number;
}

export interface TimeBlockItem {
  id: string;
  userId: string;
  title: string;
  notes: string;
  dayKey: string;
  startMinuteOfDay: number;
  durationMinutes: number;
  priority: TaskPriority;
  category: string;
  linkedTaskId?: string | null;
  linkedSubtaskId?: string | null;
  aimId?: string | null;
  completed: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  localCreatedAtMillis?: number;
  localUpdatedAtMillis?: number;
}

export interface JournalEntryItem {
  id: string;
  userId: string;
  dayKey: string;
  title: string;
  content: string;
  mood: JournalMood;
  customMood?: string | null;
  energyLevel: number;
  gratitude: string;
  promptQuestion: string;
  promptAnswer: string;
  tags: string[];
  pinned: boolean;
  aimId?: string | null;
  milestoneId?: string | null;
  taskId?: string | null;
  subtaskId?: string | null;
  progressPercent?: number | null;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  localCreatedAtMillis?: number;
  localUpdatedAtMillis?: number;
}

export type LedgerEntryType = 'LEND' | 'BORROW' | 'LEASE' | 'RENT';
export type LedgerItemKind = 'MONEY' | 'ITEM';
export type LedgerStatus = 'ACTIVE' | 'RETURNED';
export type LedgerPaymentCycle = 'ONE_TIME' | 'MONTHLY' | 'YEARLY';
export type LedgerInterestType = 'SIMPLE' | 'COMPOUND';
export type LedgerInterestPeriod = 'MONTHLY' | 'YEARLY';

export interface LedgerEntryItem {
  id: string;
  userId: string;
  type: LedgerEntryType;
  itemKind: LedgerItemKind;
  title: string;
  counterparty: string;
  notes: string;
  principalAmount: number;
  currencySymbol?: string | null;
  startDateKey: string;
  dueDateKey: string;
  dueTimeMinutes?: number | null;
  dueAtMillis: number;
  returnedDateKey?: string | null;
  status: LedgerStatus;
  paymentCycle: LedgerPaymentCycle;
  interestEnabled: boolean;
  interestType: LedgerInterestType;
  interestRatePercent: number;
  interestRatePeriod: LedgerInterestPeriod;
  compoundFrequency: LedgerInterestPeriod;
  reminderEnabled: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  localCreatedAtMillis?: number;
  localUpdatedAtMillis?: number;
}

export interface MotivationItem {
  id: string;
  userId: string;
  title: string;
  body: string;
  imageDataUrl?: string | null;
  imageUrl?: string | null;
  slotOrder: number;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
  localCreatedAtMillis?: number;
  localUpdatedAtMillis?: number;
}

export interface TombstoneMapSnapshot {
  deletedTasks: Record<string, number>;
  deletedBlocks: Record<string, number>;
  deletedJournalEntries: Record<string, number>;
  deletedAims?: Record<string, number>;
  deletedLedgerIds?: Record<string, number>;
  deletedMotivationIds?: Record<string, number>;
}

export interface WeeklyArchivedTask {
  id: string;
  title: string;
  notes: string;
  priority: TaskPriority;
  category: string;
  aimId?: string | null;
  dueAtMillis?: number | null;
  completedAtMillis?: number | null;
  subtaskDone: number;
  subtaskTotal: number;
  subtasks?: SubtaskItem[];
}

export interface WeeklyDailySummary {
  taskId: string;
  title: string;
  category: string;
  daysCompleted: number;
  streak: number;
  completedDayKeys: string[];
  notes: Array<{ dayKey: string; note: string }>;
}

export interface WeeklyTimeBlockSummary {
  id: string;
  title: string;
  dayKey: string;
  startMinuteOfDay: number;
  durationMinutes: number;
  category: string;
  completed: boolean;
}

export interface WeeklyReflectionSummary {
  id: string;
  dayKey: string;
  title: string;
  mood: JournalMood;
  customMood?: string | null;
  energyLevel: number;
}

export interface WeeklyProgressSnapshot {
  id: string;
  userId: string;
  weekStartKey: string; // Sunday YYYY-MM-DD
  weekEndKey: string;   // Saturday YYYY-MM-DD
  createdAtMillis: number;
  completionRate: number;
  stats: {
    completedTasksCount: number;
    overdueTasksCount: number;
    dailyTasksCount: number;
    dailyCheckInsCount: number;
    blocksTotalCount: number;
    blocksCompletedCount: number;
    focusedMinutes: number;
    reflectionsCount: number;
  };
  completedTasks: WeeklyArchivedTask[];
  overdueTasks: WeeklyArchivedTask[];
  dailySummary: WeeklyDailySummary[];
  timeBlocks: WeeklyTimeBlockSummary[];
  reflections: WeeklyReflectionSummary[];
}

export interface CadencePreferences {
  darkMode: boolean;
  storageMode: DesktopStorageMode;
  desktopAutoSaveToDisk: boolean;
  dueTimeAlertsEnabled: boolean;
  morningDigestEnabled: boolean;
  digestHour: number;
  digestMinute: number;
  intervalNotificationsEnabled: boolean;
  intervalNotificationMode: IntervalNotificationMode;
  specifiedIntervalMinutes: number;
  randomMinIntervalMinutes: number;
  randomMaxIntervalMinutes: number;
  intervalPauseOvernight: boolean;
  timeBlockSlotMinutes: number;
  timeBlockDefaultStartMinute: number;
  timeBlockDayStartMinute: number;
  timeBlockDayEndMinute: number;
  wifiPhoneUrl: string;
  wifiAutoSync: boolean;
  defaultCurrencySymbol: string;
  motivationLabel: string;
  customMoods: string[];
  lastRefreshedWeekEndKey?: string;
}

export const DEFAULT_CADENCE_PREFERENCES: CadencePreferences = {
  darkMode: false,
  storageMode: 'local',
  desktopAutoSaveToDisk: true,
  dueTimeAlertsEnabled: true,
  morningDigestEnabled: true,
  digestHour: 8,
  digestMinute: 0,
  intervalNotificationsEnabled: false,
  intervalNotificationMode: 'OFF',
  specifiedIntervalMinutes: 45,
  randomMinIntervalMinutes: 20,
  randomMaxIntervalMinutes: 60,
  intervalPauseOvernight: true,
  timeBlockSlotMinutes: 60,
  timeBlockDefaultStartMinute: 540,
  timeBlockDayStartMinute: 0,
  timeBlockDayEndMinute: 1440,
  wifiPhoneUrl: '',
  wifiAutoSync: true,
  defaultCurrencySymbol: '',
  motivationLabel: 'Motivation',
  customMoods: [],
  lastRefreshedWeekEndKey: '',
};

export const PRESET_CATEGORIES = ['Daily', 'Work', 'Personal', 'Health', 'Errands', 'Focus'] as const;

export const AIM_HORIZONS: { id: AimHorizon; label: string; shortLabel: string }[] = [
  { id: '1M', label: '1 Month', shortLabel: '1M' },
  { id: '3M', label: '3 Months', shortLabel: '3M' },
  { id: '6M', label: '6 Months', shortLabel: '6M' },
  { id: '1Y', label: '1 Year', shortLabel: '1Y' },
  { id: 'YEARS', label: '2–200 Years', shortLabel: '2–200Y' },
  { id: 'ONGOING', label: 'Ongoing Vision', shortLabel: 'Ongoing' },
];

export const CALENDAR_RANGES: { id: CalendarRange; label: string }[] = [
  { id: '1D', label: '1 Day' },
  { id: '3D', label: '3 Days' },
  { id: '1W', label: '1 Week' },
  { id: '2W', label: '2 Weeks' },
  { id: '1M', label: '1 Month' },
  { id: '3M', label: '3 Months' },
  { id: '6M', label: '6 Months' },
  { id: '1Y', label: '1 Year' },
];

export const BLOCK_SIZE_PRESETS = [
  { label: '5m', minutes: 5 },
  { label: '10m', minutes: 10 },
  { label: '15m', minutes: 15 },
  { label: '30m', minutes: 30 },
  { label: '1h', minutes: 60 },
  { label: '2h', minutes: 120 },
  { label: '3h', minutes: 180 },
  { label: '6h', minutes: 360 },
  { label: '12h', minutes: 720 },
  { label: '1d', minutes: 1440 },
] as const;

export const JUMP_HOURS = [
  { label: '6 AM', minute: 360 },
  { label: '9 AM', minute: 540 },
  { label: '12 PM', minute: 720 },
  { label: '3 PM', minute: 900 },
  { label: '6 PM', minute: 1080 },
  { label: '9 PM', minute: 1260 },
] as const;

export const PRESET_JOURNAL_MOODS: Exclude<JournalMood, 'OTHER'>[] = [
  'RADIANT',
  'GOOD',
  'CALM',
  'REFLECTIVE',
  'TIRED',
  'STRESSED',
];

export const JOURNAL_MOOD_META: Record<
  JournalMood,
  { label: string; toneClass: string }
> = {
  RADIANT: { label: 'Radiant', toneClass: 'text-[#D97706] dark:text-[#FBBF24]' },
  GOOD: { label: 'Good', toneClass: 'text-[#149E73] dark:text-[#34D399]' },
  CALM: { label: 'Calm', toneClass: 'text-[#4772FA] dark:text-[#6C92FF]' },
  REFLECTIVE: { label: 'Reflective', toneClass: 'text-[#5E6678] dark:text-[#A2ABB9]' },
  TIRED: { label: 'Tired', toneClass: 'text-[#5E6678] dark:text-[#A2ABB9]' },
  STRESSED: { label: 'Stressed', toneClass: 'text-[#E13B44] dark:text-[#FF6B72]' },
  OTHER: { label: 'Other', toneClass: 'text-[#7C3AED] dark:text-[#C4B5FD]' },
};

export function resolveJournalMoodMeta(
  mood: JournalMood,
  customMood?: string | null,
): { label: string; toneClass: string } {
  if (mood === 'OTHER') {
    const clean = (customMood ?? '').trim();
    return {
      label: clean || JOURNAL_MOOD_META.OTHER.label,
      toneClass: JOURNAL_MOOD_META.OTHER.toneClass,
    };
  }
  return JOURNAL_MOOD_META[mood] ?? JOURNAL_MOOD_META.CALM;
}

export function normalizeCustomMoodLabel(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ').slice(0, 32);
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export const GUIDED_PROMPTS = [
  'What gave you the most energy today?',
  'What is one small win worth celebrating from today?',
  'What felt heavy today, and what can you gently set down tonight?',
  'Who or what made your day noticeably brighter?',
  'Where did you spend your best focus, and how did it feel?',
  'What single priority deserves your calm attention tomorrow?',
  'What would make tomorrow feel lighter and more intentional?',
] as const;

export const CADENCE_LIMITS = {
  TITLE_MAX: 140,
  NOTES_MAX: 1000,
  CATEGORY_MAX: 40,
  SUBTASKS_MAX: 30,
  SUBTASK_ID_MAX: 64,
  SUBTASK_TITLE_MAX: 120,
  SUBTASK_NOTES_MAX: 600,
  SUBTASK_CHILDREN_MAX: 20,
  SUBTASK_CHILD_NOTES_MAX: 400,
  DAILY_LOGS_MAX: 60,
  DAILY_LOG_NOTE_MAX: 600,
  AIM_DESC_MAX: 1500,
  AIM_MILESTONES_MAX: 30,
  MILESTONE_NOTES_MAX: 600,
  AIM_YEARS_MIN: 2,
  AIM_YEARS_MAX: 200,
  JOURNAL_CONTENT_MAX: 5000,
  GRATITUDE_MAX: 600,
  PROMPT_Q_MAX: 220,
  PROMPT_A_MAX: 1500,
  TAGS_MAX: 10,
  TAG_LEN_MAX: 24,
  DURATION_MIN: 5,
  DURATION_MAX: 2880,
  LEDGER_COUNTERPARTY_MAX: 100,
  LEDGER_CURRENCY_MAX: 8,
  LEDGER_AMOUNT_MAX: 1_000_000_000_000,
  LEDGER_RATE_MAX: 1000,
  CUSTOM_MOOD_MAX: 32,
  CUSTOM_MOODS_MAX: 30,
  MOTIVATIONS_MAX: 3,
  MOTIVATION_TITLE_MAX: 100,
  MOTIVATION_BODY_MAX: 1000,
  MOTIVATION_IMAGE_DATA_URL_MAX: 260000,
  MOTIVATION_IMAGE_URL_MAX: 1000,
} as const;
