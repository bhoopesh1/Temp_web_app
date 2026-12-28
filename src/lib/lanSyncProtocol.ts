export const SYNC_PROTOCOL_VERSION = 1;
export const DEFAULT_CADENCE_LAN_PORT = 8765;

export interface SyncSubtaskChildDto {
  id: string;
  title: string;
  completed: boolean;
  notes?: string;
  priority?: 'HIGH' | 'MEDIUM' | 'LOW';
  category?: string;
  dueAtMillis?: number | null;
  completedAtMillis?: number | null;
}

export interface SyncDailyTaskLogDto {
  dayKey: string;
  note: string;
  completed: boolean;
  completedSubtaskIds?: string[];
  completedChildKeys?: string[];
  updatedAtMillis?: number;
}

export interface SyncSubtaskDto {
  id: string;
  title: string;
  completed: boolean;
  notes?: string;
  priority?: 'HIGH' | 'MEDIUM' | 'LOW';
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
  children?: SyncSubtaskChildDto[];
}

export interface SyncTaskDto {
  id: string;
  title: string;
  notes: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  category: string;
  aimId?: string | null;
  milestoneId?: string | null;
  parentTaskId?: string | null;
  sortOrder?: number | null;
  aimOnly?: boolean;
  manualActive?: boolean;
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
  taskType?: 'STANDARD' | 'GENERAL';
  priorityBySubtasks?: boolean;
  dailyLogs?: SyncDailyTaskLogDto[];
  subtasks?: SyncSubtaskDto[];
  createdAtMillis: number;
  updatedAtMillis: number;
}

export interface SyncTimeBlockDto {
  id: string;
  title: string;
  notes: string;
  dayKey: string;
  startMinuteOfDay: number;
  durationMinutes: number;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  category: string;
  linkedTaskId?: string | null;
  linkedSubtaskId?: string | null;
  aimId?: string | null;
  completed: boolean;
  createdAtMillis: number;
  updatedAtMillis: number;
}

export interface SyncAimDto {
  id: string;
  title: string;
  description: string;
  category: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  horizon: '1M' | '3M' | '6M' | '1Y' | 'YEARS' | 'ONGOING';
  horizonYears?: number | null;
  targetDateKey?: string | null;
  status: 'ACTIVE' | 'PAUSED' | 'ACHIEVED';
  achievedAtMillis?: number | null;
  milestones?: Array<SyncSubtaskDto & { targetDateKey?: string | null }>;
  createdAtMillis: number;
  updatedAtMillis: number;
}

export interface SyncJournalEntryDto {
  id: string;
  dayKey: string;
  title: string;
  content: string;
  mood: 'RADIANT' | 'GOOD' | 'CALM' | 'REFLECTIVE' | 'TIRED' | 'STRESSED' | 'OTHER';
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
  createdAtMillis: number;
  updatedAtMillis: number;
}

export interface SyncLedgerEntryDto {
  id: string;
  type: 'LEND' | 'BORROW' | 'LEASE' | 'RENT';
  itemKind: 'MONEY' | 'ITEM';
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
  status: 'ACTIVE' | 'RETURNED';
  paymentCycle: 'ONE_TIME' | 'MONTHLY' | 'YEARLY';
  interestEnabled: boolean;
  interestType: 'SIMPLE' | 'COMPOUND';
  interestRatePercent: number;
  interestRatePeriod: 'MONTHLY' | 'YEARLY';
  compoundFrequency: 'MONTHLY' | 'YEARLY';
  reminderEnabled: boolean;
  createdAtMillis: number;
  updatedAtMillis: number;
}

export interface SyncMotivationDto {
  id: string;
  title: string;
  body: string;
  imageDataUrl?: string | null;
  imageUrl?: string | null;
  slotOrder: number;
  createdAtMillis: number;
  updatedAtMillis: number;
}

export interface SyncPayloadDto {
  protocolVersion: number;
  clientDevice: string;
  timestampMillis: number;
  tasks: SyncTaskDto[];
  timeBlocks: SyncTimeBlockDto[];
  journalEntries: SyncJournalEntryDto[];
  aims?: SyncAimDto[];
  ledgerEntries?: SyncLedgerEntryDto[];
  motivations?: SyncMotivationDto[];
  deletedTaskIds: Record<string, number>;
  deletedBlockIds: Record<string, number>;
  deletedJournalIds: Record<string, number>;
  deletedAimIds?: Record<string, number>;
  deletedLedgerIds?: Record<string, number>;
  deletedMotivationIds?: Record<string, number>;
  appliedChanges?: number;
}

export interface HostNetworkInterfaceInfo {
  name: string;
  address: string;
  isHotspot: boolean;
  lanUrl: string;
  webUrl: string;
}

export type SyncMasterChoice = 'desktop' | 'mobile';

export type SyncDiffKind =
  | 'conflict'
  | 'desktop_only'
  | 'mobile_only'
  | 'deletion_desktop'
  | 'deletion_mobile';

export interface SyncDiffItem {
  key: string;
  domain: 'task' | 'block';
  id: string;
  title: string;
  kind: SyncDiffKind;
  changedFields: string[];
  desktopUpdatedAt: number;
  mobileUpdatedAt: number;
  suggestedChoice: SyncMasterChoice;
  desktopTask: SyncTaskDto | null;
  mobileTask: SyncTaskDto | null;
  desktopBlock: SyncTimeBlockDto | null;
  mobileBlock: SyncTimeBlockDto | null;
  desktopDeleted: boolean;
  mobileDeleted: boolean;
}

export interface SyncDiffCounts {
  total: number;
  tasks: number;
  blocks: number;
  conflicts: number;
  desktopOnly: number;
  mobileOnly: number;
  deletions: number;
}

export interface SyncDiffReport {
  items: SyncDiffItem[];
  counts: SyncDiffCounts;
  autoMergedJournalCount: number;
  autoMergedAimCount: number;
  autoMergedLedgerCount?: number;
  autoMergedMotivationCount?: number;
}

export interface PendingSyncSessionDto {
  sessionId: string;
  source: 'desktop' | 'mobile';
  peerLabel: string;
  phoneUrl: string;
  createdAtMillis: number;
  diffReport: SyncDiffReport;
}

export interface SyncHistoryRecord {
  id: string;
  timestampMillis: number;
  source: 'desktop' | 'mobile';
  summary: string;
  tasksTotal: number;
  blocksTotal: number;
  journalTotal: number;
  desktopWins: number;
  mobileWins: number;
  journalAutoMerged: number;
  backupFile?: string;
}

export interface DiscoveredLanPhone {
  address: string;
  port: number;
  url: string;
  app: string;
  platform: string;
}

export interface BackupFileInfo {
  fileName: string;
  createdAtMillis: number;
  sizeBytes: number;
}

export interface LanHostStatusDto {
  hostRunning: boolean;
  primaryPort: number;
  lanSyncPort: number;
  lanSyncPortBound: boolean;
  pairingToken: string;
  interfaces: HostNetworkInterfaceInfo[];
  suggestedHotspotUrl: string;
  lastSyncAtMillis: number;
  lastSyncSummary: string;
  connectedBrowserClients: number;
  storageFilePath?: string;
  dataDirPath?: string;
  isCloudHosted?: boolean;
  requireMasterEachTime?: boolean;
  pendingSession?: PendingSyncSessionDto | null;
  syncHistory?: SyncHistoryRecord[];
}

export interface ValidatedPeerEndpoint {
  scheme: 'http' | 'https';
  host: string;
  port: number;
  baseUrl: string;
}

const VALID_ID_REPLACE_RE = /[^a-zA-Z0-9_-]/g;
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const PAIRING_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generatePairingToken(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * PAIRING_ALPHABET.length);
    out += PAIRING_ALPHABET[idx];
  }
  return out;
}

export function sanitizeSyncId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().replace(VALID_ID_REPLACE_RE, '_').slice(0, 128);
  return clean.length > 0 ? clean : null;
}

function clampPriority(raw: unknown): 'HIGH' | 'MEDIUM' | 'LOW' {
  if (typeof raw !== 'string') return 'MEDIUM';
  const upper = raw.trim().toUpperCase();
  if (upper === 'HIGH' || upper === 'MEDIUM' || upper === 'LOW') return upper;
  return 'MEDIUM';
}

function clampHorizon(raw: unknown): '1M' | '3M' | '6M' | '1Y' | 'YEARS' | 'ONGOING' {
  if (typeof raw !== 'string') return '3M';
  const upper = raw.trim().toUpperCase();
  if (
    upper === '1M' ||
    upper === '3M' ||
    upper === '6M' ||
    upper === '1Y' ||
    upper === 'YEARS' ||
    upper === 'ONGOING'
  ) {
    return upper;
  }
  return '3M';
}

function clampHorizonYears(horizon: string, rawYears: unknown): number | null {
  if (horizon !== 'YEARS') return null;
  const parsed =
    typeof rawYears === 'number' && Number.isFinite(rawYears) ? Math.round(rawYears) : 5;
  return Math.max(2, Math.min(200, parsed));
}

function clampAimStatus(raw: unknown): 'ACTIVE' | 'PAUSED' | 'ACHIEVED' {
  if (typeof raw !== 'string') return 'ACTIVE';
  const upper = raw.trim().toUpperCase();
  if (upper === 'ACTIVE' || upper === 'PAUSED' || upper === 'ACHIEVED') {
    return upper;
  }
  return 'ACTIVE';
}

function clampMood(
  raw: unknown,
): 'RADIANT' | 'GOOD' | 'CALM' | 'REFLECTIVE' | 'TIRED' | 'STRESSED' | 'OTHER' {
  if (typeof raw !== 'string') return 'CALM';
  const upper = raw.trim().toUpperCase();
  if (
    upper === 'RADIANT' ||
    upper === 'GOOD' ||
    upper === 'CALM' ||
    upper === 'REFLECTIVE' ||
    upper === 'TIRED' ||
    upper === 'STRESSED' ||
    upper === 'OTHER'
  ) {
    return upper;
  }
  return 'CALM';
}

function todayDayKeyFallback(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isPrivateOrLocalHost(host: string): boolean {
  const clean = host.trim().toLowerCase();
  if (clean === 'localhost' || clean.endsWith('.local')) return true;
  const match = IPV4_RE.exec(clean);
  if (!match) return false;
  const a = Number(match[1]);
  const b = Number(match[2]);
  const c = Number(match[3]);
  const d = Number(match[4]);
  if (
    a < 0 || a > 255 ||
    b < 0 || b > 255 ||
    c < 0 || c > 255 ||
    d < 0 || d > 255
  ) {
    return false;
  }
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 127) return true;
  // Link-local private addresses allowed except AWS/GCP metadata 169.254.169.254
  if (a === 169 && b === 254 && !(c === 169 && d === 254)) return true;
  return false;
}

export function validateLocalPeerUrl(rawUrl: string): ValidatedPeerEndpoint {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Enter your Android phone Wi-Fi sync address.');
  }
  const normalized = trimmed.includes('://') ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new Error('Invalid sync URL format.');
  }
  const scheme = parsed.protocol.replace(':', '').toLowerCase();
  if (scheme !== 'http' && scheme !== 'https') {
    throw new Error('Sync URL must start with http:// or https://.');
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('Sync URL must be a plain host and port (no query or credentials).');
  }
  const host = parsed.hostname.trim();
  if (!host) {
    throw new Error('Invalid host address.');
  }
  const port = parsed.port ? Number(parsed.port) : scheme === 'https' ? 443 : DEFAULT_CADENCE_LAN_PORT;
  if (!Number.isInteger(port) || (port < 1024 && !(scheme === 'https' && port === 443)) || port > 65535) {
    throw new Error('Port must be between 1024 and 65535.');
  }
  if (!isPrivateOrLocalHost(host)) {
    throw new Error('Only local Wi-Fi or Windows Hotspot IP addresses (such as 192.168.137.x) are allowed.');
  }
  return {
    scheme: scheme as 'http' | 'https',
    host,
    port,
    baseUrl: `${scheme}://${host}:${port}`,
  };
}

function normalizeTombstones(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = sanitizeSyncId(key);
    if (!id) continue;
    const ts = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
    if (ts > 0) out[id] = ts;
  }
  return out;
}

export function normalizeSyncPayload(raw: unknown): SyncPayloadDto {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const now = Date.now();
  const version = typeof obj.protocolVersion === 'number' ? Math.round(obj.protocolVersion) : 1;
  if (version < 1 || version > 10) {
    throw new Error(`Unsupported sync protocol version: ${version}`);
  }

  const tasks: SyncTaskDto[] = [];
  if (Array.isArray(obj.tasks)) {
    for (const item of obj.tasks) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Record<string, unknown>;
      const id = sanitizeSyncId(t.id);
      const title = typeof t.title === 'string' ? t.title.trim().slice(0, 140) : '';
      if (!id || !title) continue;

      const createdAtMillis =
        typeof t.createdAtMillis === 'number' && t.createdAtMillis > 0 ? Math.round(t.createdAtMillis) : now;
      const updatedAtMillis =
        typeof t.updatedAtMillis === 'number' && t.updatedAtMillis > 0
          ? Math.round(t.updatedAtMillis)
          : createdAtMillis;

      const subtasks: SyncSubtaskDto[] = [];
      if (Array.isArray(t.subtasks)) {
        for (let i = 0; i < t.subtasks.length && subtasks.length < 30; i++) {
          const rawSub = t.subtasks[i];
          if (!rawSub || typeof rawSub !== 'object') continue;
          const s = rawSub as Record<string, unknown>;
          const sTitle = typeof s.title === 'string' ? s.title.trim().slice(0, 120) : '';
          if (!sTitle) continue;
          const sId = sanitizeSyncId(s.id)?.slice(0, 64) ?? `sub_${i + 1}`;
          const subDto: SyncSubtaskDto = {
            id: sId,
            title: sTitle,
            completed: Boolean(s.completed),
          };
          if (typeof s.notes === 'string' && s.notes.trim()) {
            subDto.notes = s.notes.trim().slice(0, 600);
          }
          if (typeof s.priority === 'string') {
            const pUpper = s.priority.trim().toUpperCase();
            if (pUpper === 'HIGH' || pUpper === 'MEDIUM' || pUpper === 'LOW') {
              subDto.priority = pUpper;
            }
          }
          if (typeof s.category === 'string' && s.category.trim()) {
            subDto.category = s.category.trim().slice(0, 40);
          }
          if (typeof s.dueAtMillis === 'number' && Number.isFinite(s.dueAtMillis) && s.dueAtMillis >= 0) {
            subDto.dueAtMillis = Math.round(s.dueAtMillis);
          } else if (s.dueAtMillis === null) {
            subDto.dueAtMillis = null;
          }
          if (s.reminderEnabled !== undefined) {
            subDto.reminderEnabled = Boolean(s.reminderEnabled);
          }
          if (s.dailyReminderEnabled !== undefined) {
            subDto.dailyReminderEnabled = Boolean(s.dailyReminderEnabled);
            subDto.dailyReminderHour =
              typeof s.dailyReminderHour === 'number'
                ? Math.max(0, Math.min(23, Math.round(s.dailyReminderHour)))
                : 9;
            subDto.dailyReminderMinute =
              typeof s.dailyReminderMinute === 'number'
                ? Math.max(0, Math.min(59, Math.round(s.dailyReminderMinute)))
                : 0;
          }
          if (s.dailyReminderRandomEnabled !== undefined) {
            const rStart =
              typeof s.dailyReminderRandomStartHour === 'number'
                ? Math.max(0, Math.min(23, Math.round(s.dailyReminderRandomStartHour)))
                : 9;
            const rEnd =
              typeof s.dailyReminderRandomEndHour === 'number'
                ? Math.max(rStart, Math.min(23, Math.round(s.dailyReminderRandomEndHour)))
                : Math.max(rStart, 21);
            subDto.dailyReminderRandomEnabled = Boolean(s.dailyReminderRandomEnabled);
            subDto.dailyReminderRandomCount =
              typeof s.dailyReminderRandomCount === 'number'
                ? Math.max(1, Math.min(6, Math.round(s.dailyReminderRandomCount)))
                : 2;
            subDto.dailyReminderRandomStartHour = rStart;
            subDto.dailyReminderRandomEndHour = rEnd;
          }
          if (
            subDto.completed &&
            typeof s.completedAtMillis === 'number' &&
            Number.isFinite(s.completedAtMillis) &&
            s.completedAtMillis >= 0
          ) {
            subDto.completedAtMillis = Math.round(s.completedAtMillis);
          }
          if (Array.isArray(s.children)) {
            const children: SyncSubtaskChildDto[] = [];
            for (let j = 0; j < s.children.length && children.length < 20; j++) {
              const rawCh = s.children[j];
              if (!rawCh || typeof rawCh !== 'object') continue;
              const ch = rawCh as Record<string, unknown>;
              const chTitle = typeof ch.title === 'string' ? ch.title.trim().slice(0, 120) : '';
              if (!chTitle) continue;
              const chId = sanitizeSyncId(ch.id)?.slice(0, 64) ?? `ch_${j + 1}`;
              const childDto: SyncSubtaskChildDto = {
                id: chId,
                title: chTitle,
                completed: Boolean(ch.completed),
              };
              if (typeof ch.notes === 'string' && ch.notes.trim()) {
                childDto.notes = ch.notes.trim().slice(0, 400);
              }
              if (typeof ch.priority === 'string') {
                const cp = ch.priority.trim().toUpperCase();
                if (cp === 'HIGH' || cp === 'MEDIUM' || cp === 'LOW') childDto.priority = cp;
              }
              if (typeof ch.category === 'string' && ch.category.trim()) {
                childDto.category = ch.category.trim().slice(0, 40);
              }
              if (typeof ch.dueAtMillis === 'number' && Number.isFinite(ch.dueAtMillis) && ch.dueAtMillis >= 0) {
                childDto.dueAtMillis = Math.round(ch.dueAtMillis);
              } else if (ch.dueAtMillis === null) {
                childDto.dueAtMillis = null;
              }
              if (
                childDto.completed &&
                typeof ch.completedAtMillis === 'number' &&
                Number.isFinite(ch.completedAtMillis) &&
                ch.completedAtMillis >= 0
              ) {
                childDto.completedAtMillis = Math.round(ch.completedAtMillis);
              }
              children.push(childDto);
            }
            if (children.length > 0) subDto.children = children;
          }
          subtasks.push(subDto);
        }
      }

      const dailyLogs: SyncDailyTaskLogDto[] = [];
      if (Array.isArray(t.dailyLogs)) {
        for (let k = 0; k < t.dailyLogs.length && dailyLogs.length < 60; k++) {
          const rawLog = t.dailyLogs[k];
          if (!rawLog || typeof rawLog !== 'object') continue;
          const lg = rawLog as Record<string, unknown>;
          const dKey = typeof lg.dayKey === 'string' ? lg.dayKey.trim() : '';
          if (!DAY_KEY_RE.test(dKey)) continue;
          const logDto: SyncDailyTaskLogDto = {
            dayKey: dKey,
            note: typeof lg.note === 'string' ? lg.note.trim().slice(0, 600) : '',
            completed: Boolean(lg.completed),
          };
          if (Array.isArray(lg.completedSubtaskIds)) {
            const ids = lg.completedSubtaskIds
              .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
              .map((v) => v.trim().slice(0, 64))
              .slice(0, 30);
            if (ids.length > 0) logDto.completedSubtaskIds = ids;
          }
          if (Array.isArray(lg.completedChildKeys)) {
            const keys = lg.completedChildKeys
              .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
              .map((v) => v.trim().slice(0, 140))
              .slice(0, 120);
            if (keys.length > 0) logDto.completedChildKeys = keys;
          }
          if (typeof lg.updatedAtMillis === 'number' && Number.isFinite(lg.updatedAtMillis) && lg.updatedAtMillis >= 0) {
            logDto.updatedAtMillis = Math.round(lg.updatedAtMillis);
          }
          dailyLogs.push(logDto);
        }
      }

      const dueAtMillis =
        typeof t.dueAtMillis === 'number' && t.dueAtMillis >= 0 ? Math.round(t.dueAtMillis) : null;
      const completed = Boolean(t.completed);
      const completedAtMillis =
        completed && typeof t.completedAtMillis === 'number' && t.completedAtMillis >= 0
          ? Math.round(t.completedAtMillis)
          : null;

      tasks.push({
        id,
        title,
        notes: typeof t.notes === 'string' ? t.notes.trim().slice(0, 1000) : '',
        priority: clampPriority(t.priority),
        category:
          (typeof t.category === 'string' ? t.category.trim().slice(0, 40) : '') || 'Personal',
        aimId: sanitizeSyncId(t.aimId),
        milestoneId: sanitizeSyncId(t.milestoneId),
        parentTaskId: sanitizeSyncId(t.parentTaskId),
        ...(typeof t.sortOrder === 'number' && Number.isFinite(t.sortOrder)
          ? { sortOrder: Math.max(0, Math.min(1000000, Math.round(t.sortOrder))) }
          : {}),
        ...(t.aimOnly !== undefined ? { aimOnly: Boolean(t.aimOnly) } : {}),
        ...(t.manualActive !== undefined ? { manualActive: Boolean(t.manualActive) } : {}),
        dueAtMillis,
        reminderEnabled: Boolean(t.reminderEnabled) && dueAtMillis !== null && !completed,
        dailyReminderEnabled: Boolean(t.dailyReminderEnabled),
        dailyReminderHour:
          typeof t.dailyReminderHour === 'number'
            ? Math.max(0, Math.min(23, Math.round(t.dailyReminderHour)))
            : 9,
        dailyReminderMinute:
          typeof t.dailyReminderMinute === 'number'
            ? Math.max(0, Math.min(59, Math.round(t.dailyReminderMinute)))
            : 0,
        dailyReminderRandomEnabled: Boolean(t.dailyReminderRandomEnabled),
        dailyReminderRandomCount:
          typeof t.dailyReminderRandomCount === 'number'
            ? Math.max(1, Math.min(6, Math.round(t.dailyReminderRandomCount)))
            : 2,
        dailyReminderRandomStartHour:
          typeof t.dailyReminderRandomStartHour === 'number'
            ? Math.max(0, Math.min(23, Math.round(t.dailyReminderRandomStartHour)))
            : 9,
        dailyReminderRandomEndHour: (() => {
          const startHr =
            typeof t.dailyReminderRandomStartHour === 'number'
              ? Math.max(0, Math.min(23, Math.round(t.dailyReminderRandomStartHour)))
              : 9;
          const endHr =
            typeof t.dailyReminderRandomEndHour === 'number'
              ? Math.max(0, Math.min(23, Math.round(t.dailyReminderRandomEndHour)))
              : 21;
          return Math.max(startHr, endHr);
        })(),
        completed,
        completedAtMillis,
        taskType:
          typeof t.taskType === 'string' && t.taskType.trim().toUpperCase() === 'GENERAL'
            ? 'GENERAL'
            : 'STANDARD',
        priorityBySubtasks: Boolean(t.priorityBySubtasks),
        ...(dailyLogs.length > 0 ? { dailyLogs } : {}),
        subtasks,
        createdAtMillis,
        updatedAtMillis,
      });
    }
  }

  const timeBlocks: SyncTimeBlockDto[] = [];
  if (Array.isArray(obj.timeBlocks)) {
    for (const item of obj.timeBlocks) {
      if (!item || typeof item !== 'object') continue;
      const b = item as Record<string, unknown>;
      const id = sanitizeSyncId(b.id);
      const title = typeof b.title === 'string' ? b.title.trim().slice(0, 140) : '';
      if (!id || !title) continue;

      const rawDay = typeof b.dayKey === 'string' ? b.dayKey.trim() : '';
      const dayKey = DAY_KEY_RE.test(rawDay) ? rawDay : todayDayKeyFallback();
      const createdAtMillis =
        typeof b.createdAtMillis === 'number' && b.createdAtMillis > 0 ? Math.round(b.createdAtMillis) : now;
      const updatedAtMillis =
        typeof b.updatedAtMillis === 'number' && b.updatedAtMillis > 0
          ? Math.round(b.updatedAtMillis)
          : createdAtMillis;

      timeBlocks.push({
        id,
        title,
        notes: typeof b.notes === 'string' ? b.notes.trim().slice(0, 1000) : '',
        dayKey,
        startMinuteOfDay:
          typeof b.startMinuteOfDay === 'number'
            ? Math.max(0, Math.min(1439, Math.round(b.startMinuteOfDay)))
            : 540,
        durationMinutes:
          typeof b.durationMinutes === 'number'
            ? Math.max(5, Math.min(2880, Math.round(b.durationMinutes)))
            : 60,
        priority: clampPriority(b.priority),
        category:
          (typeof b.category === 'string' ? b.category.trim().slice(0, 40) : '') || 'Work',
        linkedTaskId: sanitizeSyncId(b.linkedTaskId),
        linkedSubtaskId: sanitizeSyncId(b.linkedSubtaskId)?.slice(0, 64) ?? null,
        aimId: sanitizeSyncId(b.aimId),
        completed: Boolean(b.completed),
        createdAtMillis,
        updatedAtMillis,
      });
    }
  }

  const journalEntries: SyncJournalEntryDto[] = [];
  if (Array.isArray(obj.journalEntries)) {
    for (const item of obj.journalEntries) {
      if (!item || typeof item !== 'object') continue;
      const j = item as Record<string, unknown>;
      const id = sanitizeSyncId(j.id);
      const title = typeof j.title === 'string' ? j.title.trim().slice(0, 140) : '';
      if (!id || !title) continue;

      const rawDay = typeof j.dayKey === 'string' ? j.dayKey.trim() : '';
      const dayKey = DAY_KEY_RE.test(rawDay) ? rawDay : todayDayKeyFallback();
      const createdAtMillis =
        typeof j.createdAtMillis === 'number' && j.createdAtMillis > 0 ? Math.round(j.createdAtMillis) : now;
      const updatedAtMillis =
        typeof j.updatedAtMillis === 'number' && j.updatedAtMillis > 0
          ? Math.round(j.updatedAtMillis)
          : createdAtMillis;

      const tags: string[] = [];
      if (Array.isArray(j.tags)) {
        const seen = new Set<string>();
        for (const rawTag of j.tags) {
          if (typeof rawTag !== 'string') continue;
          const t = rawTag.trim().slice(0, 24);
          if (t && !seen.has(t.toLowerCase())) {
            seen.add(t.toLowerCase());
            tags.push(t);
          }
          if (tags.length >= 10) break;
        }
      }

      journalEntries.push({
        id,
        dayKey,
        title,
        content: typeof j.content === 'string' ? j.content.trim().slice(0, 5000) : '',
        mood: clampMood(j.mood),
        customMood:
          clampMood(j.mood) === 'OTHER' && typeof j.customMood === 'string' && j.customMood.trim()
            ? j.customMood.trim().slice(0, 32)
            : null,
        energyLevel:
          typeof j.energyLevel === 'number'
            ? Math.max(1, Math.min(5, Math.round(j.energyLevel)))
            : 3,
        gratitude: typeof j.gratitude === 'string' ? j.gratitude.trim().slice(0, 600) : '',
        promptQuestion:
          typeof j.promptQuestion === 'string' ? j.promptQuestion.trim().slice(0, 220) : '',
        promptAnswer: typeof j.promptAnswer === 'string' ? j.promptAnswer.trim().slice(0, 1500) : '',
        tags,
        pinned: Boolean(j.pinned),
        aimId: sanitizeSyncId(j.aimId),
        milestoneId: sanitizeSyncId(j.milestoneId),
        taskId: sanitizeSyncId(j.taskId),
        subtaskId: sanitizeSyncId(j.subtaskId)?.slice(0, 64) ?? null,
        progressPercent:
          typeof j.progressPercent === 'number' && Number.isFinite(j.progressPercent)
            ? Math.max(0, Math.min(100, Math.round(j.progressPercent)))
            : null,
        createdAtMillis,
        updatedAtMillis,
      });
    }
  }

  const aims: SyncAimDto[] = [];
  if (Array.isArray(obj.aims)) {
    for (const item of obj.aims) {
      if (!item || typeof item !== 'object') continue;
      const a = item as Record<string, unknown>;
      const id = sanitizeSyncId(a.id);
      const title = typeof a.title === 'string' ? a.title.trim().slice(0, 140) : '';
      if (!id || !title) continue;

      const createdAtMillis =
        typeof a.createdAtMillis === 'number' && a.createdAtMillis > 0 ? Math.round(a.createdAtMillis) : now;
      const updatedAtMillis =
        typeof a.updatedAtMillis === 'number' && a.updatedAtMillis > 0
          ? Math.round(a.updatedAtMillis)
          : createdAtMillis;

      const milestones: Array<SyncSubtaskDto & { targetDateKey?: string | null }> = [];
      if (Array.isArray(a.milestones)) {
        for (let i = 0; i < a.milestones.length && milestones.length < 30; i++) {
          const rawM = a.milestones[i];
          if (!rawM || typeof rawM !== 'object') continue;
          const m = rawM as Record<string, unknown>;
          const mTitle = typeof m.title === 'string' ? m.title.trim().slice(0, 120) : '';
          if (!mTitle) continue;
          const mId = sanitizeSyncId(m.id)?.slice(0, 64) ?? `ms_${i + 1}`;
          const msDto: SyncSubtaskDto & { targetDateKey?: string | null } = {
            id: mId,
            title: mTitle,
            completed: Boolean(m.completed),
          };
          if (typeof m.notes === 'string' && m.notes.trim()) {
            msDto.notes = m.notes.trim().slice(0, 600);
          }
          if (typeof m.targetDateKey === 'string' && DAY_KEY_RE.test(m.targetDateKey.trim())) {
            msDto.targetDateKey = m.targetDateKey.trim();
          }
          if (
            typeof m.completedAtMillis === 'number' &&
            Number.isFinite(m.completedAtMillis) &&
            m.completedAtMillis >= 0
          ) {
            msDto.completedAtMillis = Math.round(m.completedAtMillis);
          }
          milestones.push(msDto);
        }
      }

      const rawTarget =
        typeof a.targetDateKey === 'string'
          ? a.targetDateKey.trim()
          : typeof a.targetDayKey === 'string'
            ? a.targetDayKey.trim()
            : '';
      const targetDateKey = DAY_KEY_RE.test(rawTarget) ? rawTarget : null;
      const status = clampAimStatus(a.status);
      const achievedAtMillis =
        status === 'ACHIEVED' && typeof a.achievedAtMillis === 'number' && a.achievedAtMillis >= 0
          ? Math.round(a.achievedAtMillis)
          : null;

      const horizon = clampHorizon(a.horizon);
      const horizonYears = clampHorizonYears(horizon, a.horizonYears);

      aims.push({
        id,
        title,
        description: typeof a.description === 'string' ? a.description.trim().slice(0, 1500) : '',
        category:
          (typeof a.category === 'string' ? a.category.trim().slice(0, 40) : '') || 'Personal',
        priority: clampPriority(a.priority),
        horizon,
        horizonYears,
        targetDateKey,
        status,
        achievedAtMillis,
        milestones,
        createdAtMillis,
        updatedAtMillis,
      });
    }
  }

  const ledgerEntries: SyncLedgerEntryDto[] = [];
  if (Array.isArray(obj.ledgerEntries)) {
    for (const item of obj.ledgerEntries) {
      if (!item || typeof item !== 'object') continue;
      const l = item as Record<string, unknown>;
      const id = sanitizeSyncId(l.id);
      const title = typeof l.title === 'string' ? l.title.trim().slice(0, 140) : '';
      if (!id || !title) continue;

      const createdAtMillis =
        typeof l.createdAtMillis === 'number' && l.createdAtMillis > 0
          ? Math.round(l.createdAtMillis)
          : now;
      const updatedAtMillis =
        typeof l.updatedAtMillis === 'number' && l.updatedAtMillis > 0
          ? Math.round(l.updatedAtMillis)
          : createdAtMillis;

      const rawType = typeof l.type === 'string' ? l.type.trim().toUpperCase() : 'LEND';
      const type: SyncLedgerEntryDto['type'] =
        rawType === 'LEND' || rawType === 'BORROW' || rawType === 'LEASE' || rawType === 'RENT'
          ? rawType
          : 'LEND';
      const rawKind = typeof l.itemKind === 'string' ? l.itemKind.trim().toUpperCase() : 'MONEY';
      const itemKind: SyncLedgerEntryDto['itemKind'] = rawKind === 'ITEM' ? 'ITEM' : 'MONEY';
      const rawStatus = typeof l.status === 'string' ? l.status.trim().toUpperCase() : 'ACTIVE';
      const status: SyncLedgerEntryDto['status'] = rawStatus === 'RETURNED' ? 'RETURNED' : 'ACTIVE';
      const rawCycle =
        typeof l.paymentCycle === 'string' ? l.paymentCycle.trim().toUpperCase() : 'ONE_TIME';
      const paymentCycle: SyncLedgerEntryDto['paymentCycle'] =
        rawCycle === 'MONTHLY' || rawCycle === 'YEARLY' ? rawCycle : 'ONE_TIME';
      const rawIntType =
        typeof l.interestType === 'string' ? l.interestType.trim().toUpperCase() : 'SIMPLE';
      const interestType: SyncLedgerEntryDto['interestType'] =
        rawIntType === 'COMPOUND' ? 'COMPOUND' : 'SIMPLE';
      const rawIntPeriod =
        typeof l.interestRatePeriod === 'string'
          ? l.interestRatePeriod.trim().toUpperCase()
          : 'MONTHLY';
      const interestRatePeriod: SyncLedgerEntryDto['interestRatePeriod'] =
        rawIntPeriod === 'YEARLY' ? 'YEARLY' : 'MONTHLY';
      const rawCompFreq =
        typeof l.compoundFrequency === 'string'
          ? l.compoundFrequency.trim().toUpperCase()
          : 'MONTHLY';
      const compoundFrequency: SyncLedgerEntryDto['compoundFrequency'] =
        rawCompFreq === 'YEARLY' ? 'YEARLY' : 'MONTHLY';

      const fallbackDay = todayDayKeyFallback();
      const startDateKey =
        typeof l.startDateKey === 'string' && DAY_KEY_RE.test(l.startDateKey.trim())
          ? l.startDateKey.trim()
          : fallbackDay;
      const dueDateKey =
        typeof l.dueDateKey === 'string' && DAY_KEY_RE.test(l.dueDateKey.trim())
          ? l.dueDateKey.trim()
          : startDateKey;
      const dueTimeMinutes =
        typeof l.dueTimeMinutes === 'number' && Number.isFinite(l.dueTimeMinutes)
          ? Math.max(0, Math.min(1439, Math.round(l.dueTimeMinutes)))
          : null;
      const dueAtMillis =
        typeof l.dueAtMillis === 'number' && l.dueAtMillis >= 0
          ? Math.round(l.dueAtMillis)
          : createdAtMillis;
      const returnedDateKey =
        typeof l.returnedDateKey === 'string' && DAY_KEY_RE.test(l.returnedDateKey.trim())
          ? l.returnedDateKey.trim()
          : null;

      const principalAmount =
        typeof l.principalAmount === 'number' && Number.isFinite(l.principalAmount)
          ? Math.max(0, Math.min(1_000_000_000_000, l.principalAmount))
          : 0;
      const interestRatePercent =
        typeof l.interestRatePercent === 'number' && Number.isFinite(l.interestRatePercent)
          ? Math.max(0, Math.min(1000, l.interestRatePercent))
          : 0;
      const currencySymbol =
        typeof l.currencySymbol === 'string' ? l.currencySymbol.trim().slice(0, 8) || null : null;

      ledgerEntries.push({
        id,
        type,
        itemKind,
        title,
        counterparty:
          typeof l.counterparty === 'string' ? l.counterparty.trim().slice(0, 100) : '',
        notes: typeof l.notes === 'string' ? l.notes.trim().slice(0, 1000) : '',
        principalAmount,
        currencySymbol,
        startDateKey,
        dueDateKey,
        dueTimeMinutes,
        dueAtMillis,
        returnedDateKey,
        status,
        paymentCycle,
        interestEnabled: Boolean(l.interestEnabled),
        interestType,
        interestRatePercent,
        interestRatePeriod,
        compoundFrequency,
        reminderEnabled: l.reminderEnabled === undefined ? true : Boolean(l.reminderEnabled),
        createdAtMillis,
        updatedAtMillis,
      });
    }
  }

  const motivationsRaw: SyncMotivationDto[] = [];
  if (Array.isArray(obj.motivations)) {
    for (const rawMot of obj.motivations) {
      if (!rawMot || typeof rawMot !== 'object') continue;
      const m = rawMot as Record<string, unknown>;
      const id = typeof m.id === 'string' ? m.id.trim().slice(0, 128) : '';
      const title = typeof m.title === 'string' ? m.title.trim().slice(0, 100) : '';
      if (!id || !title) continue;
      const body = typeof m.body === 'string' ? m.body.trim().slice(0, 1000) : '';
      const rawDataUrl = typeof m.imageDataUrl === 'string' ? m.imageDataUrl.trim() : '';
      const imageDataUrl =
        rawDataUrl &&
        rawDataUrl.length <= 260_000 &&
        /^data:image\/(jpeg|jpg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(rawDataUrl)
          ? rawDataUrl
          : null;
      const rawImageUrl = typeof m.imageUrl === 'string' ? m.imageUrl.trim() : '';
      const imageUrl =
        rawImageUrl &&
        rawImageUrl.length <= 1000 &&
        /^https?:\/\/.+$/i.test(rawImageUrl)
          ? rawImageUrl
          : null;
      const slotOrder =
        typeof m.slotOrder === 'number' && Number.isFinite(m.slotOrder)
          ? Math.max(0, Math.min(2, Math.round(m.slotOrder)))
          : motivationsRaw.length % 3;
      const createdAtMillis =
        typeof m.createdAtMillis === 'number' && m.createdAtMillis > 0
          ? Math.round(m.createdAtMillis)
          : now;
      const updatedAtMillis =
        typeof m.updatedAtMillis === 'number' && m.updatedAtMillis > 0
          ? Math.round(m.updatedAtMillis)
          : createdAtMillis;

      motivationsRaw.push({
        id,
        title,
        body,
        imageDataUrl,
        imageUrl,
        slotOrder,
        createdAtMillis,
        updatedAtMillis,
      });
    }
  }
  const motivations = capMergedMotivations(motivationsRaw);

  return {
    protocolVersion: version,
    clientDevice:
      typeof obj.clientDevice === 'string' ? obj.clientDevice.slice(0, 64) : 'UnknownPeer',
    timestampMillis:
      typeof obj.timestampMillis === 'number' && obj.timestampMillis > 0
        ? Math.round(obj.timestampMillis)
        : now,
    tasks,
    timeBlocks,
    journalEntries,
    aims,
    ledgerEntries,
    motivations,
    deletedTaskIds: normalizeTombstones(obj.deletedTaskIds),
    deletedBlockIds: normalizeTombstones(obj.deletedBlockIds),
    deletedJournalIds: normalizeTombstones(obj.deletedJournalIds),
    deletedAimIds: normalizeTombstones(obj.deletedAimIds),
    deletedLedgerIds: normalizeTombstones(obj.deletedLedgerIds),
    deletedMotivationIds: normalizeTombstones(obj.deletedMotivationIds),
    appliedChanges: typeof obj.appliedChanges === 'number' ? Math.round(obj.appliedChanges) : 0,
  };
}

export function capMergedMotivations(items: SyncMotivationDto[]): SyncMotivationDto[] {
  const deduped = new Map<string, SyncMotivationDto>();
  for (const item of items) {
    if (!item.id || !item.title) continue;
    const prev = deduped.get(item.id);
    if (!prev || item.updatedAtMillis >= prev.updatedAtMillis) {
      deduped.set(item.id, item);
    }
  }
  const winners = [...deduped.values()]
    .sort((a, b) => {
      if (b.updatedAtMillis !== a.updatedAtMillis) {
        return b.updatedAtMillis - a.updatedAtMillis;
      }
      return a.slotOrder - b.slotOrder;
    })
    .slice(0, 3);
  return winners.sort((a, b) => {
    if (a.slotOrder !== b.slotOrder) return a.slotOrder - b.slotOrder;
    return a.createdAtMillis - b.createdAtMillis;
  });
}

export interface DomainMergeResult<T> {
  upsertsFromRemote: Array<{ item: T; existsLocally: boolean }>;
  deletesLocally: string[];
  mergedTombstones: Record<string, number>;
  mergedItems: T[];
}

export function mergeSyncDomain<T extends { id: string; updatedAtMillis: number; createdAtMillis: number }>(
  localItems: T[],
  remoteItems: T[],
  localTombstones: Record<string, number>,
  remoteTombstones: Record<string, number>,
): DomainMergeResult<T> {
  const localById = new Map<string, T>();
  for (const item of localItems) {
    if (item.id) localById.set(item.id, item);
  }
  const remoteById = new Map<string, T>();
  for (const item of remoteItems) {
    if (item.id) remoteById.set(item.id, item);
  }

  const allIds = new Set<string>([
    ...localById.keys(),
    ...remoteById.keys(),
    ...Object.keys(localTombstones),
    ...Object.keys(remoteTombstones),
  ]);

  const upsertsFromRemote: Array<{ item: T; existsLocally: boolean }> = [];
  const deletesLocally: string[] = [];
  const mergedTombstones: Record<string, number> = {};
  const mergedItems: T[] = [];

  for (const id of allIds) {
    const local = localById.get(id);
    const remote = remoteById.get(id);
    const localUpdated = local ? local.updatedAtMillis || local.createdAtMillis || 0 : 0;
    const remoteUpdated = remote ? remote.updatedAtMillis || remote.createdAtMillis || 0 : 0;
    const deletedAt = Math.max(localTombstones[id] ?? 0, remoteTombstones[id] ?? 0);
    const latestUpdate = Math.max(localUpdated, remoteUpdated);

    if (deletedAt > 0 && deletedAt >= latestUpdate) {
      mergedTombstones[id] = deletedAt;
      if (local) {
        deletesLocally.push(id);
      }
      continue;
    }

    if (remote && !local) {
      upsertsFromRemote.push({ item: remote, existsLocally: false });
      mergedItems.push(remote);
    } else if (local && !remote) {
      mergedItems.push(local);
    } else if (local && remote) {
      if (remoteUpdated > localUpdated) {
        upsertsFromRemote.push({ item: remote, existsLocally: true });
        mergedItems.push(remote);
      } else {
        mergedItems.push(local);
      }
    }
  }

  return {
    upsertsFromRemote,
    deletesLocally,
    mergedTombstones,
    mergedItems,
  };
}

export interface MergedSyncResult {
  mergedPayload: SyncPayloadDto;
  taskPlan: DomainMergeResult<SyncTaskDto>;
  blockPlan: DomainMergeResult<SyncTimeBlockDto>;
  journalPlan: DomainMergeResult<SyncJournalEntryDto>;
  aimPlan: DomainMergeResult<SyncAimDto>;
  ledgerPlan: DomainMergeResult<SyncLedgerEntryDto>;
  motivationPlan: DomainMergeResult<SyncMotivationDto>;
  localMutationCount: number;
}

export function mergeSyncPayloads(
  localPayload: SyncPayloadDto,
  remotePayload: SyncPayloadDto,
  clientDevice = 'CadenceWebHost',
): MergedSyncResult {
  const taskPlan = mergeSyncDomain(
    localPayload.tasks,
    remotePayload.tasks,
    localPayload.deletedTaskIds,
    remotePayload.deletedTaskIds,
  );
  const blockPlan = mergeSyncDomain(
    localPayload.timeBlocks,
    remotePayload.timeBlocks,
    localPayload.deletedBlockIds,
    remotePayload.deletedBlockIds,
  );
  const journalPlan = mergeSyncDomain(
    localPayload.journalEntries,
    remotePayload.journalEntries,
    localPayload.deletedJournalIds,
    remotePayload.deletedJournalIds,
  );
  const aimPlan = mergeSyncDomain(
    localPayload.aims ?? [],
    remotePayload.aims ?? [],
    localPayload.deletedAimIds ?? {},
    remotePayload.deletedAimIds ?? {},
  );
  const ledgerPlan = mergeSyncDomain(
    localPayload.ledgerEntries ?? [],
    remotePayload.ledgerEntries ?? [],
    localPayload.deletedLedgerIds ?? {},
    remotePayload.deletedLedgerIds ?? {},
  );
  const motivationPlanRaw = mergeSyncDomain(
    localPayload.motivations ?? [],
    remotePayload.motivations ?? [],
    localPayload.deletedMotivationIds ?? {},
    remotePayload.deletedMotivationIds ?? {},
  );
  const cappedMotivations = capMergedMotivations(motivationPlanRaw.mergedItems);
  const motivationPlan: DomainMergeResult<SyncMotivationDto> = {
    ...motivationPlanRaw,
    mergedItems: cappedMotivations,
  };

  const localTaskMetaById = new Map<
    string,
    {
      aimId: string | null;
      milestoneId: string | null;
      parentTaskId: string | null;
      sortOrder?: number | null;
      aimOnly?: boolean;
      manualActive?: boolean;
    }
  >(
    localPayload.tasks.map((t) => [
      t.id,
      {
        aimId: t.aimId ?? null,
        milestoneId: t.milestoneId ?? null,
        parentTaskId: t.parentTaskId ?? null,
        sortOrder: t.sortOrder,
        aimOnly: t.aimOnly,
        manualActive: t.manualActive,
      },
    ]),
  );
  const localBlockAimById = new Map<string, string | null>(
    localPayload.timeBlocks.map((b) => [b.id, b.aimId ?? null]),
  );

  const localBlockSubtaskById = new Map<string, string | null>(
    localPayload.timeBlocks.map((b) => [b.id, b.linkedSubtaskId ?? null]),
  );

  const preservedTasks = taskPlan.mergedItems.map((t) => {
    const fallback = localTaskMetaById.get(t.id);
    const nextAimId = t.aimId ?? fallback?.aimId ?? null;
    return {
      ...t,
      aimId: nextAimId,
      milestoneId:
        t.milestoneId ?? (nextAimId === fallback?.aimId ? (fallback?.milestoneId ?? null) : null),
      parentTaskId: t.parentTaskId !== undefined ? t.parentTaskId : (fallback?.parentTaskId ?? null),
      ...(typeof t.sortOrder === 'number' && Number.isFinite(t.sortOrder)
        ? { sortOrder: Math.max(0, Math.min(1000000, Math.round(t.sortOrder))) }
        : typeof fallback?.sortOrder === 'number' && Number.isFinite(fallback.sortOrder)
          ? { sortOrder: Math.max(0, Math.min(1000000, Math.round(fallback.sortOrder))) }
          : {}),
      ...(t.aimOnly !== undefined
        ? { aimOnly: Boolean(t.aimOnly) }
        : fallback?.aimOnly !== undefined
          ? { aimOnly: Boolean(fallback.aimOnly) }
          : {}),
      ...(t.manualActive !== undefined
        ? { manualActive: Boolean(t.manualActive) }
        : fallback?.manualActive !== undefined
          ? { manualActive: Boolean(fallback.manualActive) }
          : {}),
    };
  });
  const preservedBlocks = blockPlan.mergedItems.map((b) => ({
    ...b,
    aimId: b.aimId ?? localBlockAimById.get(b.id) ?? null,
    linkedSubtaskId: b.linkedSubtaskId ?? localBlockSubtaskById.get(b.id) ?? null,
  }));

  const localMutationCount =
    taskPlan.upsertsFromRemote.length +
    taskPlan.deletesLocally.length +
    blockPlan.upsertsFromRemote.length +
    blockPlan.deletesLocally.length +
    journalPlan.upsertsFromRemote.length +
    journalPlan.deletesLocally.length +
    aimPlan.upsertsFromRemote.length +
    aimPlan.deletesLocally.length +
    ledgerPlan.upsertsFromRemote.length +
    ledgerPlan.deletesLocally.length +
    motivationPlan.upsertsFromRemote.length +
    motivationPlan.deletesLocally.length;

  return {
    mergedPayload: {
      protocolVersion: SYNC_PROTOCOL_VERSION,
      clientDevice,
      timestampMillis: Date.now(),
      tasks: preservedTasks,
      timeBlocks: preservedBlocks,
      journalEntries: journalPlan.mergedItems,
      aims: aimPlan.mergedItems,
      ledgerEntries: ledgerPlan.mergedItems,
      motivations: motivationPlan.mergedItems,
      deletedTaskIds: taskPlan.mergedTombstones,
      deletedBlockIds: blockPlan.mergedTombstones,
      deletedJournalIds: journalPlan.mergedTombstones,
      deletedAimIds: aimPlan.mergedTombstones,
      deletedLedgerIds: ledgerPlan.mergedTombstones,
      deletedMotivationIds: motivationPlan.mergedTombstones,
      appliedChanges: localMutationCount,
    },
    taskPlan: { ...taskPlan, mergedItems: preservedTasks },
    blockPlan: { ...blockPlan, mergedItems: preservedBlocks },
    journalPlan,
    aimPlan,
    ledgerPlan,
    motivationPlan,
    localMutationCount,
  };
}

export function createEmptySyncPayload(clientDevice = 'CadenceWebHost'): SyncPayloadDto {
  return {
    protocolVersion: SYNC_PROTOCOL_VERSION,
    clientDevice,
    timestampMillis: Date.now(),
    tasks: [],
    timeBlocks: [],
    journalEntries: [],
    aims: [],
    ledgerEntries: [],
    motivations: [],
    deletedTaskIds: {},
    deletedBlockIds: {},
    deletedJournalIds: {},
    deletedAimIds: {},
    deletedLedgerIds: {},
    deletedMotivationIds: {},
    appliedChanges: 0,
  };
}

function areSubtasksEqual(a: SyncSubtaskDto[] = [], b: SyncSubtaskDto[] = []): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.id !== y.id ||
      x.title.trim() !== y.title.trim() ||
      Boolean(x.completed) !== Boolean(y.completed) ||
      (x.notes ?? '').trim() !== (y.notes ?? '').trim() ||
      (x.priority ?? null) !== (y.priority ?? null) ||
      (x.category ?? '').trim() !== (y.category ?? '').trim() ||
      (x.dueAtMillis ?? null) !== (y.dueAtMillis ?? null) ||
      Boolean(x.reminderEnabled) !== Boolean(y.reminderEnabled) ||
      Boolean(x.dailyReminderEnabled) !== Boolean(y.dailyReminderEnabled) ||
      (x.dailyReminderHour ?? 9) !== (y.dailyReminderHour ?? 9) ||
      (x.dailyReminderMinute ?? 0) !== (y.dailyReminderMinute ?? 0) ||
      Boolean(x.dailyReminderRandomEnabled) !== Boolean(y.dailyReminderRandomEnabled) ||
      (x.dailyReminderRandomCount ?? 2) !== (y.dailyReminderRandomCount ?? 2) ||
      (x.dailyReminderRandomStartHour ?? 9) !== (y.dailyReminderRandomStartHour ?? 9) ||
      (x.dailyReminderRandomEndHour ?? 21) !== (y.dailyReminderRandomEndHour ?? 21) ||
      JSON.stringify(x.children ?? []) !== JSON.stringify(y.children ?? [])
    ) {
      return false;
    }
  }
  return true;
}

function getTaskChangedFields(a: SyncTaskDto, b: SyncTaskDto): string[] {
  const changed: string[] = [];
  if (a.title.trim() !== b.title.trim()) changed.push('Title');
  if (a.notes.trim() !== b.notes.trim()) changed.push('Notes');
  if (a.priority !== b.priority) changed.push('Priority');
  if (a.category.trim() !== b.category.trim()) changed.push('Category');
  if ((a.dueAtMillis ?? null) !== (b.dueAtMillis ?? null)) changed.push('Due date');
  if ((a.aimId ?? null) !== (b.aimId ?? null)) changed.push('Aim');
  if ((a.milestoneId ?? null) !== (b.milestoneId ?? null)) changed.push('Milestone');
  if ((a.parentTaskId ?? null) !== (b.parentTaskId ?? null)) changed.push('Parent task');
  if (Boolean(a.aimOnly) !== Boolean(b.aimOnly)) changed.push('Aim visibility');
  if (Boolean(a.manualActive) !== Boolean(b.manualActive)) changed.push('Active flag');
  if (Boolean(a.completed) !== Boolean(b.completed)) changed.push('Status');
  if ((a.taskType ?? 'STANDARD') !== (b.taskType ?? 'STANDARD')) changed.push('Task type');
  if (Boolean(a.priorityBySubtasks) !== Boolean(b.priorityBySubtasks)) {
    changed.push('Priority mode');
  }
  if (JSON.stringify(a.dailyLogs ?? []) !== JSON.stringify(b.dailyLogs ?? [])) {
    changed.push('Daily progress');
  }
  if (Boolean(a.reminderEnabled) !== Boolean(b.reminderEnabled)) changed.push('Reminder');
  if (
    Boolean(a.dailyReminderEnabled) !== Boolean(b.dailyReminderEnabled) ||
    (a.dailyReminderHour ?? 9) !== (b.dailyReminderHour ?? 9) ||
    (a.dailyReminderMinute ?? 0) !== (b.dailyReminderMinute ?? 0)
  ) {
    changed.push('Daily reminder');
  }
  if (
    Boolean(a.dailyReminderRandomEnabled) !== Boolean(b.dailyReminderRandomEnabled) ||
    (a.dailyReminderRandomCount ?? 2) !== (b.dailyReminderRandomCount ?? 2) ||
    (a.dailyReminderRandomStartHour ?? 9) !== (b.dailyReminderRandomStartHour ?? 9) ||
    (a.dailyReminderRandomEndHour ?? 21) !== (b.dailyReminderRandomEndHour ?? 21)
  ) {
    changed.push('Random reminder');
  }
  if (!areSubtasksEqual(a.subtasks, b.subtasks)) changed.push('Subtasks');
  return changed;
}

function getBlockChangedFields(a: SyncTimeBlockDto, b: SyncTimeBlockDto): string[] {
  const changed: string[] = [];
  if (a.title.trim() !== b.title.trim()) changed.push('Title');
  if (a.notes.trim() !== b.notes.trim()) changed.push('Notes');
  if (
    a.dayKey !== b.dayKey ||
    a.startMinuteOfDay !== b.startMinuteOfDay ||
    a.durationMinutes !== b.durationMinutes
  ) {
    changed.push('Schedule');
  }
  if (a.priority !== b.priority) changed.push('Priority');
  if (a.category.trim() !== b.category.trim()) changed.push('Category');
  if (
    (a.linkedTaskId ?? null) !== (b.linkedTaskId ?? null) ||
    (a.linkedSubtaskId ?? null) !== (b.linkedSubtaskId ?? null)
  ) {
    changed.push('Linked task');
  }
  if (Boolean(a.completed) !== Boolean(b.completed)) changed.push('Status');
  return changed;
}

export interface ComputedSyncDiffResult {
  diffReport: SyncDiffReport;
  journalPlan: DomainMergeResult<SyncJournalEntryDto>;
  aimPlan: DomainMergeResult<SyncAimDto>;
  ledgerPlan: DomainMergeResult<SyncLedgerEntryDto>;
  motivationPlan: DomainMergeResult<SyncMotivationDto>;
}

export function buildSyncDiffReport(
  desktopPayload: SyncPayloadDto,
  mobilePayload: SyncPayloadDto,
): ComputedSyncDiffResult {
  // Journal Entries, Long-Term Aims, Ledger Entries, and Motivations auto-merge cleanly without blocking task/block review
  const journalPlan = mergeSyncDomain(
    desktopPayload.journalEntries,
    mobilePayload.journalEntries,
    desktopPayload.deletedJournalIds,
    mobilePayload.deletedJournalIds,
  );
  const aimPlan = mergeSyncDomain(
    desktopPayload.aims ?? [],
    mobilePayload.aims ?? [],
    desktopPayload.deletedAimIds ?? {},
    mobilePayload.deletedAimIds ?? {},
  );
  const ledgerPlan = mergeSyncDomain(
    desktopPayload.ledgerEntries ?? [],
    mobilePayload.ledgerEntries ?? [],
    desktopPayload.deletedLedgerIds ?? {},
    mobilePayload.deletedLedgerIds ?? {},
  );
  const motivationPlanRaw = mergeSyncDomain(
    desktopPayload.motivations ?? [],
    mobilePayload.motivations ?? [],
    desktopPayload.deletedMotivationIds ?? {},
    mobilePayload.deletedMotivationIds ?? {},
  );
  const motivationPlan: DomainMergeResult<SyncMotivationDto> = {
    ...motivationPlanRaw,
    mergedItems: capMergedMotivations(motivationPlanRaw.mergedItems),
  };

  const items: SyncDiffItem[] = [];

  // 1. Compare Tasks
  const dTasks = new Map<string, SyncTaskDto>(desktopPayload.tasks.map((t) => [t.id, t]));
  const mTasks = new Map<string, SyncTaskDto>(mobilePayload.tasks.map((t) => [t.id, t]));
  const allTaskIds = new Set<string>([
    ...dTasks.keys(),
    ...mTasks.keys(),
    ...Object.keys(desktopPayload.deletedTaskIds),
    ...Object.keys(mobilePayload.deletedTaskIds),
  ]);

  for (const id of allTaskIds) {
    const dt = dTasks.get(id) ?? null;
    const mt = mTasks.get(id) ?? null;
    const dDelTs = desktopPayload.deletedTaskIds[id] ?? 0;
    const mDelTs = mobilePayload.deletedTaskIds[id] ?? 0;
    const dUpd = dt ? dt.updatedAtMillis || dt.createdAtMillis || 0 : 0;
    const mUpd = mt ? mt.updatedAtMillis || mt.createdAtMillis || 0 : 0;
    const dDeleted = !dt && dDelTs > 0;
    const mDeleted = !mt && mDelTs > 0;

    // Both deleted or absent
    if (!dt && !mt) continue;

    if (dt && mt) {
      const changedFields = getTaskChangedFields(dt, mt);
      if (changedFields.length === 0) continue;
      items.push({
        key: `task:${id}`,
        domain: 'task',
        id,
        title: dt.title || mt.title,
        kind: 'conflict',
        changedFields,
        desktopUpdatedAt: dUpd,
        mobileUpdatedAt: mUpd,
        suggestedChoice: mUpd > dUpd ? 'mobile' : 'desktop',
        desktopTask: dt,
        mobileTask: mt,
        desktopBlock: null,
        mobileBlock: null,
        desktopDeleted: false,
        mobileDeleted: false,
      });
    } else if (dt && !mt) {
      const kind: SyncDiffKind = mDeleted ? 'deletion_mobile' : 'desktop_only';
      const suggestedChoice: SyncMasterChoice =
        mDeleted && mDelTs > dUpd ? 'mobile' : 'desktop';
      items.push({
        key: `task:${id}`,
        domain: 'task',
        id,
        title: dt.title,
        kind,
        changedFields: [mDeleted ? 'Deleted on Mobile' : 'Only on Desktop'],
        desktopUpdatedAt: dUpd,
        mobileUpdatedAt: mDelTs,
        suggestedChoice,
        desktopTask: dt,
        mobileTask: null,
        desktopBlock: null,
        mobileBlock: null,
        desktopDeleted: false,
        mobileDeleted: mDeleted,
      });
    } else if (!dt && mt) {
      const kind: SyncDiffKind = dDeleted ? 'deletion_desktop' : 'mobile_only';
      const suggestedChoice: SyncMasterChoice =
        dDeleted && dDelTs > mUpd ? 'desktop' : 'mobile';
      items.push({
        key: `task:${id}`,
        domain: 'task',
        id,
        title: mt.title,
        kind,
        changedFields: [dDeleted ? 'Deleted on Desktop' : 'Only on Mobile'],
        desktopUpdatedAt: dDelTs,
        mobileUpdatedAt: mUpd,
        suggestedChoice,
        desktopTask: null,
        mobileTask: mt,
        desktopBlock: null,
        mobileBlock: null,
        desktopDeleted: dDeleted,
        mobileDeleted: false,
      });
    }
  }

  // 2. Compare Time Blocks
  const dBlocks = new Map<string, SyncTimeBlockDto>(desktopPayload.timeBlocks.map((b) => [b.id, b]));
  const mBlocks = new Map<string, SyncTimeBlockDto>(mobilePayload.timeBlocks.map((b) => [b.id, b]));
  const allBlockIds = new Set<string>([
    ...dBlocks.keys(),
    ...mBlocks.keys(),
    ...Object.keys(desktopPayload.deletedBlockIds),
    ...Object.keys(mobilePayload.deletedBlockIds),
  ]);

  for (const id of allBlockIds) {
    const dbItem = dBlocks.get(id) ?? null;
    const mbItem = mBlocks.get(id) ?? null;
    const dDelTs = desktopPayload.deletedBlockIds[id] ?? 0;
    const mDelTs = mobilePayload.deletedBlockIds[id] ?? 0;
    const dUpd = dbItem ? dbItem.updatedAtMillis || dbItem.createdAtMillis || 0 : 0;
    const mUpd = mbItem ? mbItem.updatedAtMillis || mbItem.createdAtMillis || 0 : 0;
    const dDeleted = !dbItem && dDelTs > 0;
    const mDeleted = !mbItem && mDelTs > 0;

    if (!dbItem && !mbItem) continue;

    if (dbItem && mbItem) {
      const changedFields = getBlockChangedFields(dbItem, mbItem);
      if (changedFields.length === 0) continue;
      items.push({
        key: `block:${id}`,
        domain: 'block',
        id,
        title: dbItem.title || mbItem.title,
        kind: 'conflict',
        changedFields,
        desktopUpdatedAt: dUpd,
        mobileUpdatedAt: mUpd,
        suggestedChoice: mUpd > dUpd ? 'mobile' : 'desktop',
        desktopTask: null,
        mobileTask: null,
        desktopBlock: dbItem,
        mobileBlock: mbItem,
        desktopDeleted: false,
        mobileDeleted: false,
      });
    } else if (dbItem && !mbItem) {
      const kind: SyncDiffKind = mDeleted ? 'deletion_mobile' : 'desktop_only';
      const suggestedChoice: SyncMasterChoice =
        mDeleted && mDelTs > dUpd ? 'mobile' : 'desktop';
      items.push({
        key: `block:${id}`,
        domain: 'block',
        id,
        title: dbItem.title,
        kind,
        changedFields: [mDeleted ? 'Deleted on Mobile' : 'Only on Desktop'],
        desktopUpdatedAt: dUpd,
        mobileUpdatedAt: mDelTs,
        suggestedChoice,
        desktopTask: null,
        mobileTask: null,
        desktopBlock: dbItem,
        mobileBlock: null,
        desktopDeleted: false,
        mobileDeleted: mDeleted,
      });
    } else if (!dbItem && mbItem) {
      const kind: SyncDiffKind = dDeleted ? 'deletion_desktop' : 'mobile_only';
      const suggestedChoice: SyncMasterChoice =
        dDeleted && dDelTs > mUpd ? 'desktop' : 'mobile';
      items.push({
        key: `block:${id}`,
        domain: 'block',
        id,
        title: mbItem.title,
        kind,
        changedFields: [dDeleted ? 'Deleted on Desktop' : 'Only on Mobile'],
        desktopUpdatedAt: dDelTs,
        mobileUpdatedAt: mUpd,
        suggestedChoice,
        desktopTask: null,
        mobileTask: null,
        desktopBlock: null,
        mobileBlock: mbItem,
        desktopDeleted: dDeleted,
        mobileDeleted: false,
      });
    }
  }

  // Conflicts first, then newest activity first
  items.sort((a, b) => {
    const aRank = a.kind === 'conflict' ? 0 : 1;
    const bRank = b.kind === 'conflict' ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;
    return Math.max(b.desktopUpdatedAt, b.mobileUpdatedAt) - Math.max(a.desktopUpdatedAt, a.mobileUpdatedAt);
  });

  const counts: SyncDiffCounts = {
    total: items.length,
    tasks: items.filter((i) => i.domain === 'task').length,
    blocks: items.filter((i) => i.domain === 'block').length,
    conflicts: items.filter((i) => i.kind === 'conflict').length,
    desktopOnly: items.filter((i) => i.kind === 'desktop_only').length,
    mobileOnly: items.filter((i) => i.kind === 'mobile_only').length,
    deletions: items.filter(
      (i) => i.kind === 'deletion_desktop' || i.kind === 'deletion_mobile',
    ).length,
  };

  const autoMergedJournalCount =
    journalPlan.upsertsFromRemote.length + journalPlan.deletesLocally.length;
  const autoMergedAimCount =
    aimPlan.upsertsFromRemote.length + aimPlan.deletesLocally.length;
  const autoMergedLedgerCount =
    ledgerPlan.upsertsFromRemote.length + ledgerPlan.deletesLocally.length;
  const autoMergedMotivationCount =
    motivationPlan.upsertsFromRemote.length + motivationPlan.deletesLocally.length;

  return {
    diffReport: {
      items,
      counts,
      autoMergedJournalCount,
      autoMergedAimCount,
      autoMergedLedgerCount,
      autoMergedMotivationCount,
    },
    journalPlan,
    aimPlan,
    ledgerPlan,
    motivationPlan,
  };
}

export interface CommittedMasterResult {
  mergedPayload: SyncPayloadDto;
  desktopWins: number;
  mobileWins: number;
  journalAutoMerged: number;
}

export function commitMasterChoices(
  desktopPayload: SyncPayloadDto,
  mobilePayload: SyncPayloadDto,
  decisions: Record<string, SyncMasterChoice>,
  clientDevice = 'CadenceDesktopHost',
): CommittedMasterResult {
  const { diffReport, journalPlan, aimPlan, ledgerPlan, motivationPlan } = buildSyncDiffReport(
    desktopPayload,
    mobilePayload,
  );
  const diffByKey = new Map<string, SyncDiffItem>(diffReport.items.map((i) => [i.key, i]));

  const now = Date.now();
  let desktopWins = 0;
  let mobileWins = 0;

  // Resolve Tasks
  const dTasks = new Map<string, SyncTaskDto>(desktopPayload.tasks.map((t) => [t.id, t]));
  const mTasks = new Map<string, SyncTaskDto>(mobilePayload.tasks.map((t) => [t.id, t]));
  const allTaskIds = new Set<string>([
    ...dTasks.keys(),
    ...mTasks.keys(),
    ...Object.keys(desktopPayload.deletedTaskIds),
    ...Object.keys(mobilePayload.deletedTaskIds),
  ]);

  const resolvedTasks: SyncTaskDto[] = [];
  const resolvedDeletedTaskIds: Record<string, number> = {};

  for (const id of allTaskIds) {
    const key = `task:${id}`;
    const dt = dTasks.get(id) ?? null;
    const mt = mTasks.get(id) ?? null;
    const dDelTs = desktopPayload.deletedTaskIds[id] ?? 0;
    const mDelTs = mobilePayload.deletedTaskIds[id] ?? 0;

    if (!dt && !mt) {
      const ts = Math.max(dDelTs, mDelTs);
      if (ts > 0) resolvedDeletedTaskIds[id] = ts;
      continue;
    }

    const diff = diffByKey.get(key);
    if (!diff && dt) {
      resolvedTasks.push(dt);
      continue;
    }

    const choice: SyncMasterChoice = decisions[key] ?? diff?.suggestedChoice ?? 'desktop';
    if (choice === 'desktop') desktopWins++;
    else mobileWins++;

    const chosenTask = choice === 'desktop' ? dt : mt;
    const dUpd = dt ? dt.updatedAtMillis || dt.createdAtMillis || 0 : dDelTs;
    const mUpd = mt ? mt.updatedAtMillis || mt.createdAtMillis || 0 : mDelTs;
    // Stamp strictly newer than both sides so Android deterministically accepts the chosen master
    const authoritativeTs = Math.max(now, dUpd + 1000, mUpd + 1000);

    if (chosenTask) {
      const nextAimId = chosenTask.aimId ?? dt?.aimId ?? null;
      const nextMilestoneId =
        chosenTask.milestoneId ??
        (nextAimId && nextAimId === dt?.aimId ? (dt?.milestoneId ?? null) : null);
      resolvedTasks.push({
        ...chosenTask,
        aimId: nextAimId,
        milestoneId: nextMilestoneId,
        parentTaskId: chosenTask.parentTaskId !== undefined ? chosenTask.parentTaskId : (dt?.parentTaskId ?? null),
        ...(typeof chosenTask.sortOrder === 'number' && Number.isFinite(chosenTask.sortOrder)
          ? { sortOrder: Math.max(0, Math.min(1000000, Math.round(chosenTask.sortOrder))) }
          : typeof dt?.sortOrder === 'number' && Number.isFinite(dt.sortOrder)
            ? { sortOrder: Math.max(0, Math.min(1000000, Math.round(dt.sortOrder))) }
            : {}),
        ...(chosenTask.aimOnly !== undefined
          ? { aimOnly: Boolean(chosenTask.aimOnly) }
          : dt?.aimOnly !== undefined
            ? { aimOnly: Boolean(dt.aimOnly) }
            : {}),
        ...(chosenTask.manualActive !== undefined
          ? { manualActive: Boolean(chosenTask.manualActive) }
          : dt?.manualActive !== undefined
            ? { manualActive: Boolean(dt.manualActive) }
            : {}),
        updatedAtMillis: authoritativeTs,
      });
    } else {
      resolvedDeletedTaskIds[id] = authoritativeTs;
    }
  }

  // Resolve Time Blocks
  const dBlocks = new Map<string, SyncTimeBlockDto>(desktopPayload.timeBlocks.map((b) => [b.id, b]));
  const mBlocks = new Map<string, SyncTimeBlockDto>(mobilePayload.timeBlocks.map((b) => [b.id, b]));
  const allBlockIds = new Set<string>([
    ...dBlocks.keys(),
    ...mBlocks.keys(),
    ...Object.keys(desktopPayload.deletedBlockIds),
    ...Object.keys(mobilePayload.deletedBlockIds),
  ]);

  const resolvedBlocks: SyncTimeBlockDto[] = [];
  const resolvedDeletedBlockIds: Record<string, number> = {};

  for (const id of allBlockIds) {
    const key = `block:${id}`;
    const dbItem = dBlocks.get(id) ?? null;
    const mbItem = mBlocks.get(id) ?? null;
    const dDelTs = desktopPayload.deletedBlockIds[id] ?? 0;
    const mDelTs = mobilePayload.deletedBlockIds[id] ?? 0;

    if (!dbItem && !mbItem) {
      const ts = Math.max(dDelTs, mDelTs);
      if (ts > 0) resolvedDeletedBlockIds[id] = ts;
      continue;
    }

    const diff = diffByKey.get(key);
    if (!diff && dbItem) {
      resolvedBlocks.push(dbItem);
      continue;
    }

    const choice: SyncMasterChoice = decisions[key] ?? diff?.suggestedChoice ?? 'desktop';
    if (choice === 'desktop') desktopWins++;
    else mobileWins++;

    const chosenBlock = choice === 'desktop' ? dbItem : mbItem;
    const dUpd = dbItem ? dbItem.updatedAtMillis || dbItem.createdAtMillis || 0 : dDelTs;
    const mUpd = mbItem ? mbItem.updatedAtMillis || mbItem.createdAtMillis || 0 : mDelTs;
    const authoritativeTs = Math.max(now, dUpd + 1000, mUpd + 1000);

    if (chosenBlock) {
      resolvedBlocks.push({
        ...chosenBlock,
        aimId: chosenBlock.aimId ?? dbItem?.aimId ?? null,
        linkedSubtaskId: chosenBlock.linkedSubtaskId ?? dbItem?.linkedSubtaskId ?? null,
        updatedAtMillis: authoritativeTs,
      });
    } else {
      resolvedDeletedBlockIds[id] = authoritativeTs;
    }
  }

  return {
    mergedPayload: {
      protocolVersion: SYNC_PROTOCOL_VERSION,
      clientDevice,
      timestampMillis: now,
      tasks: resolvedTasks,
      timeBlocks: resolvedBlocks,
      journalEntries: journalPlan.mergedItems,
      aims: aimPlan.mergedItems,
      ledgerEntries: ledgerPlan.mergedItems,
      motivations: motivationPlan.mergedItems,
      deletedTaskIds: resolvedDeletedTaskIds,
      deletedBlockIds: resolvedDeletedBlockIds,
      deletedJournalIds: journalPlan.mergedTombstones,
      deletedAimIds: aimPlan.mergedTombstones,
      deletedLedgerIds: ledgerPlan.mergedTombstones,
      deletedMotivationIds: motivationPlan.mergedTombstones,
      appliedChanges:
        desktopWins +
        mobileWins +
        diffReport.autoMergedJournalCount +
        diffReport.autoMergedAimCount +
        (diffReport.autoMergedLedgerCount ?? 0) +
        (diffReport.autoMergedMotivationCount ?? 0),
    },
    desktopWins,
    mobileWins,
    journalAutoMerged: diffReport.autoMergedJournalCount,
  };
}

