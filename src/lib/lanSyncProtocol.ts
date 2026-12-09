export const SYNC_PROTOCOL_VERSION = 1;
export const DEFAULT_CADENCE_LAN_PORT = 8765;

export interface SyncSubtaskDto {
  id: string;
  title: string;
  completed: boolean;
}

export interface SyncTaskDto {
  id: string;
  title: string;
  notes: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  category: string;
  dueAtMillis?: number | null;
  reminderEnabled: boolean;
  dailyReminderEnabled?: boolean;
  dailyReminderHour?: number;
  dailyReminderMinute?: number;
  completed: boolean;
  completedAtMillis?: number | null;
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
  completed: boolean;
  createdAtMillis: number;
  updatedAtMillis: number;
}

export interface SyncJournalEntryDto {
  id: string;
  dayKey: string;
  title: string;
  content: string;
  mood: 'RADIANT' | 'GOOD' | 'CALM' | 'REFLECTIVE' | 'TIRED' | 'STRESSED';
  energyLevel: number;
  gratitude: string;
  promptQuestion: string;
  promptAnswer: string;
  tags: string[];
  pinned: boolean;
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
  deletedTaskIds: Record<string, number>;
  deletedBlockIds: Record<string, number>;
  deletedJournalIds: Record<string, number>;
  appliedChanges?: number;
}

export interface HostNetworkInterfaceInfo {
  name: string;
  address: string;
  isHotspot: boolean;
  lanUrl: string;
  webUrl: string;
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
  isCloudHosted?: boolean;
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

function clampMood(
  raw: unknown,
): 'RADIANT' | 'GOOD' | 'CALM' | 'REFLECTIVE' | 'TIRED' | 'STRESSED' {
  if (typeof raw !== 'string') return 'CALM';
  const upper = raw.trim().toUpperCase();
  if (
    upper === 'RADIANT' ||
    upper === 'GOOD' ||
    upper === 'CALM' ||
    upper === 'REFLECTIVE' ||
    upper === 'TIRED' ||
    upper === 'STRESSED'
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
          subtasks.push({
            id: sId,
            title: sTitle,
            completed: Boolean(s.completed),
          });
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
        completed,
        completedAtMillis,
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
        createdAtMillis,
        updatedAtMillis,
      });
    }
  }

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
    deletedTaskIds: normalizeTombstones(obj.deletedTaskIds),
    deletedBlockIds: normalizeTombstones(obj.deletedBlockIds),
    deletedJournalIds: normalizeTombstones(obj.deletedJournalIds),
    appliedChanges: typeof obj.appliedChanges === 'number' ? Math.round(obj.appliedChanges) : 0,
  };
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

  const localMutationCount =
    taskPlan.upsertsFromRemote.length +
    taskPlan.deletesLocally.length +
    blockPlan.upsertsFromRemote.length +
    blockPlan.deletesLocally.length +
    journalPlan.upsertsFromRemote.length +
    journalPlan.deletesLocally.length;

  return {
    mergedPayload: {
      protocolVersion: SYNC_PROTOCOL_VERSION,
      clientDevice,
      timestampMillis: Date.now(),
      tasks: taskPlan.mergedItems,
      timeBlocks: blockPlan.mergedItems,
      journalEntries: journalPlan.mergedItems,
      deletedTaskIds: taskPlan.mergedTombstones,
      deletedBlockIds: blockPlan.mergedTombstones,
      deletedJournalIds: journalPlan.mergedTombstones,
      appliedChanges: localMutationCount,
    },
    taskPlan,
    blockPlan,
    journalPlan,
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
    deletedTaskIds: {},
    deletedBlockIds: {},
    deletedJournalIds: {},
    appliedChanges: 0,
  };
}
