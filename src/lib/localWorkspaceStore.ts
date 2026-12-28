import type {
  AimItem,
  DesktopStorageMode,
  JournalEntryItem,
  LedgerEntryItem,
  MotivationItem,
  TaskItem,
  TimeBlockItem,
  TombstoneMapSnapshot,
  WeeklyProgressSnapshot,
} from '../types/cadence';
import {
  normalizeSyncPayload,
  SYNC_PROTOCOL_VERSION,
  type SyncAimDto,
  type SyncJournalEntryDto,
  type SyncLedgerEntryDto,
  type SyncMotivationDto,
  type SyncPayloadDto,
  type SyncTaskDto,
  type SyncTimeBlockDto,
} from './lanSyncProtocol';

const LOCAL_DATA_KEY = 'cadence_local_workspace_v1';
const CLOUD_CACHE_KEY_PREFIX = 'cadence_cloud_cache_v1_';
const TOMBSTONE_STORAGE_KEY = 'cadence_sync_tombstones_v1';
const WEEKLY_SNAPSHOTS_STORAGE_KEY = 'cadence_weekly_snapshots_v1';
const STORAGE_MODE_KEY = 'cadence_storage_mode_v1';
const LAST_USER_META_KEY = 'cadence_last_user_v1';

export interface LocalWorkspaceData {
  tasks: TaskItem[];
  timeBlocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  aims: AimItem[];
  ledgerEntries: LedgerEntryItem[];
  motivations?: MotivationItem[];
}

export interface LastKnownUserMeta {
  uid: string;
  displayName: string;
  email: string;
}

export interface DesktopLinkedFileHandle {
  name: string;
  kind: 'file';
  getFile: () => Promise<File>;
  createWritable: () => Promise<{
    write: (data: string) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

export function loadStorageMode(): DesktopStorageMode {
  try {
    const raw = localStorage.getItem(STORAGE_MODE_KEY);
    if (raw === 'cloud' || raw === 'local') return raw;
    // Preserve backward compatibility with previous Guest flag
    if (localStorage.getItem('cadence_guest_mode_v1') === '1') return 'local';
    if (localStorage.getItem(LAST_USER_META_KEY)) return 'cloud';
    return 'local';
  } catch {
    return 'local';
  }
}

export function saveStorageMode(mode: DesktopStorageMode) {
  try {
    localStorage.setItem(STORAGE_MODE_KEY, mode);
    if (mode === 'local') {
      localStorage.setItem('cadence_guest_mode_v1', '1');
    } else {
      localStorage.removeItem('cadence_guest_mode_v1');
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLastKnownUser(): LastKnownUserMeta | null {
  try {
    const raw = localStorage.getItem(LAST_USER_META_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastKnownUserMeta>;
    if (typeof parsed.uid === 'string' && parsed.uid) {
      return {
        uid: parsed.uid,
        displayName: parsed.displayName ?? 'Cadence User',
        email: parsed.email ?? '',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastKnownUser(meta: LastKnownUserMeta | null) {
  try {
    if (!meta) {
      localStorage.removeItem(LAST_USER_META_KEY);
    } else {
      localStorage.setItem(LAST_USER_META_KEY, JSON.stringify(meta));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalWorkspaceData(): LocalWorkspaceData {
  try {
    const raw = localStorage.getItem(LOCAL_DATA_KEY);
    if (!raw) {
      return {
        tasks: [],
        timeBlocks: [],
        journalEntries: [],
        aims: [],
        ledgerEntries: [],
        motivations: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<LocalWorkspaceData>;
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      timeBlocks: Array.isArray(parsed.timeBlocks) ? parsed.timeBlocks : [],
      journalEntries: Array.isArray(parsed.journalEntries) ? parsed.journalEntries : [],
      aims: Array.isArray(parsed.aims) ? parsed.aims : [],
      ledgerEntries: Array.isArray(parsed.ledgerEntries) ? parsed.ledgerEntries : [],
      motivations: Array.isArray(parsed.motivations) ? parsed.motivations.slice(0, 3) : [],
    };
  } catch {
    return {
      tasks: [],
      timeBlocks: [],
      journalEntries: [],
      aims: [],
      ledgerEntries: [],
      motivations: [],
    };
  }
}

export function saveLocalWorkspaceData(data: LocalWorkspaceData) {
  try {
    localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCloudWarmCache(uid: string): LocalWorkspaceData | null {
  try {
    const raw = localStorage.getItem(`${CLOUD_CACHE_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SyncPayloadDto;
    return fromSyncPayload(normalizeSyncPayload(parsed), uid);
  } catch {
    return null;
  }
}

export function saveCloudWarmCache(
  uid: string,
  tasks: TaskItem[],
  blocks: TimeBlockItem[],
  journalEntries: JournalEntryItem[],
  tombstones: TombstoneMapSnapshot,
  aims: AimItem[] = [],
  ledgerEntries: LedgerEntryItem[] = [],
  motivations: MotivationItem[] = [],
) {
  try {
    const dto = toSyncPayload(
      tasks,
      blocks,
      journalEntries,
      tombstones,
      aims,
      ledgerEntries,
      motivations,
    );
    localStorage.setItem(`${CLOUD_CACHE_KEY_PREFIX}${uid}`, JSON.stringify(dto));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTombstones(scopeKey: string): TombstoneMapSnapshot {
  try {
    const raw = localStorage.getItem(`${TOMBSTONE_STORAGE_KEY}_${scopeKey}`);
    if (!raw) {
      return {
        deletedTasks: {},
        deletedBlocks: {},
        deletedJournalEntries: {},
        deletedAims: {},
        deletedLedgerIds: {},
        deletedMotivationIds: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<TombstoneMapSnapshot>;
    return {
      deletedTasks: parsed.deletedTasks ?? {},
      deletedBlocks: parsed.deletedBlocks ?? {},
      deletedJournalEntries: parsed.deletedJournalEntries ?? {},
      deletedAims: parsed.deletedAims ?? {},
      deletedLedgerIds: parsed.deletedLedgerIds ?? {},
      deletedMotivationIds: parsed.deletedMotivationIds ?? {},
    };
  } catch {
    return {
      deletedTasks: {},
      deletedBlocks: {},
      deletedJournalEntries: {},
      deletedAims: {},
      deletedLedgerIds: {},
      deletedMotivationIds: {},
    };
  }
}

export function saveTombstones(scopeKey: string, snapshot: TombstoneMapSnapshot) {
  try {
    localStorage.setItem(`${TOMBSTONE_STORAGE_KEY}_${scopeKey}`, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadWeeklySnapshots(scopeKey: string): WeeklyProgressSnapshot[] {
  try {
    const raw = localStorage.getItem(`${WEEKLY_SNAPSHOTS_STORAGE_KEY}_${scopeKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (s): s is WeeklyProgressSnapshot =>
          Boolean(s) &&
          typeof s.id === 'string' &&
          typeof s.weekStartKey === 'string' &&
          typeof s.weekEndKey === 'string',
      )
      .sort((a, b) => b.weekEndKey.localeCompare(a.weekEndKey));
  } catch {
    return [];
  }
}

export function saveWeeklySnapshots(scopeKey: string, snapshots: WeeklyProgressSnapshot[]) {
  try {
    const sorted = [...snapshots]
      .sort((a, b) => b.weekEndKey.localeCompare(a.weekEndKey))
      .slice(0, 104);
    localStorage.setItem(`${WEEKLY_SNAPSHOTS_STORAGE_KEY}_${scopeKey}`, JSON.stringify(sorted));
  } catch {
    // Ignore storage quota errors
  }
}

export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  );
}

export async function pickDesktopSaveFile(): Promise<DesktopLinkedFileHandle | null> {
  const picker = (
    window as unknown as {
      showSaveFilePicker?: (opts?: unknown) => Promise<DesktopLinkedFileHandle>;
    }
  ).showSaveFilePicker;
  if (!picker) return null;
  return picker({
    suggestedName: 'cadence-desktop-data.json',
    types: [
      {
        description: 'Cadence Desktop Database (.json)',
        accept: { 'application/json': ['.json'] },
      },
    ],
  });
}

export async function pickDesktopOpenFile(): Promise<DesktopLinkedFileHandle | null> {
  const picker = (
    window as unknown as {
      showOpenFilePicker?: (opts?: unknown) => Promise<DesktopLinkedFileHandle[]>;
    }
  ).showOpenFilePicker;
  if (!picker) return null;
  const handles = await picker({
    multiple: false,
    types: [
      {
        description: 'Cadence Desktop Database (.json)',
        accept: { 'application/json': ['.json'] },
      },
    ],
  });
  return handles[0] ?? null;
}

export async function writePayloadToDesktopFile(
  handle: DesktopLinkedFileHandle,
  payload: SyncPayloadDto,
): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(payload, null, 2));
  await writable.close();
}

export async function readPayloadFromDesktopFile(
  handle: DesktopLinkedFileHandle,
): Promise<SyncPayloadDto> {
  const file = await handle.getFile();
  const text = await file.text();
  return normalizeSyncPayload(JSON.parse(text));
}

export function toSyncPayload(
  tasks: TaskItem[],
  blocks: TimeBlockItem[],
  journalEntries: JournalEntryItem[],
  tombstones: TombstoneMapSnapshot,
  aims: AimItem[] = [],
  ledgerEntries: LedgerEntryItem[] = [],
  motivations: MotivationItem[] = [],
): SyncPayloadDto {
  const now = Date.now();
  const syncTasks: SyncTaskDto[] = tasks.map((t) => {
    const createdAtMillis = t.createdAt?.toDate().getTime() ?? t.localCreatedAtMillis ?? now;
    const updatedAtMillis = t.updatedAt?.toDate().getTime() ?? t.localUpdatedAtMillis ?? createdAtMillis;
    return {
      id: t.id,
      title: t.title,
      notes: t.notes,
      priority: t.priority,
      category: t.category,
      aimId: t.aimId ?? null,
      milestoneId: t.milestoneId ?? null,
      parentTaskId: t.parentTaskId ?? null,
      ...(typeof t.sortOrder === 'number' && Number.isFinite(t.sortOrder)
        ? { sortOrder: Math.max(0, Math.min(1000000, Math.round(t.sortOrder))) }
        : {}),
      ...(t.aimOnly !== undefined ? { aimOnly: Boolean(t.aimOnly) } : {}),
      ...(t.manualActive !== undefined ? { manualActive: Boolean(t.manualActive) } : {}),
      dueAtMillis: t.dueAtMillis ?? null,
      reminderEnabled: t.reminderEnabled,
      dailyReminderEnabled: Boolean(t.dailyReminderEnabled),
      dailyReminderHour: t.dailyReminderHour ?? 9,
      dailyReminderMinute: t.dailyReminderMinute ?? 0,
      dailyReminderRandomEnabled: Boolean(t.dailyReminderRandomEnabled),
      dailyReminderRandomCount: t.dailyReminderRandomCount ?? 2,
      dailyReminderRandomStartHour: t.dailyReminderRandomStartHour ?? 9,
      dailyReminderRandomEndHour: t.dailyReminderRandomEndHour ?? 21,
      completed: t.completed,
      completedAtMillis: t.completed ? (t.completedAtMillis ?? updatedAtMillis) : null,
      taskType: t.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
      priorityBySubtasks: Boolean(t.priorityBySubtasks),
      ...(t.dailyLogs && t.dailyLogs.length > 0 ? { dailyLogs: t.dailyLogs } : {}),
      subtasks: (t.subtasks ?? []).map((s) => ({
        id: s.id,
        title: s.title,
        completed: s.completed,
        ...(s.notes !== undefined ? { notes: s.notes } : {}),
        ...(s.priority !== undefined ? { priority: s.priority } : {}),
        ...(s.category !== undefined ? { category: s.category } : {}),
        ...(s.dueAtMillis !== undefined ? { dueAtMillis: s.dueAtMillis } : {}),
        ...(s.reminderEnabled !== undefined ? { reminderEnabled: s.reminderEnabled } : {}),
        ...(s.dailyReminderEnabled !== undefined ? { dailyReminderEnabled: s.dailyReminderEnabled } : {}),
        ...(s.dailyReminderHour !== undefined ? { dailyReminderHour: s.dailyReminderHour } : {}),
        ...(s.dailyReminderMinute !== undefined ? { dailyReminderMinute: s.dailyReminderMinute } : {}),
        ...(s.dailyReminderRandomEnabled !== undefined ? { dailyReminderRandomEnabled: s.dailyReminderRandomEnabled } : {}),
        ...(s.dailyReminderRandomCount !== undefined ? { dailyReminderRandomCount: s.dailyReminderRandomCount } : {}),
        ...(s.dailyReminderRandomStartHour !== undefined ? { dailyReminderRandomStartHour: s.dailyReminderRandomStartHour } : {}),
        ...(s.dailyReminderRandomEndHour !== undefined ? { dailyReminderRandomEndHour: s.dailyReminderRandomEndHour } : {}),
        ...(s.completedAtMillis !== undefined ? { completedAtMillis: s.completedAtMillis } : {}),
        ...(s.children && s.children.length > 0 ? { children: s.children } : {}),
      })),
      createdAtMillis,
      updatedAtMillis,
    };
  });

  const syncBlocks: SyncTimeBlockDto[] = blocks.map((b) => {
    const createdAtMillis = b.createdAt?.toDate().getTime() ?? b.localCreatedAtMillis ?? now;
    const updatedAtMillis = b.updatedAt?.toDate().getTime() ?? b.localUpdatedAtMillis ?? createdAtMillis;
    return {
      id: b.id,
      title: b.title,
      notes: b.notes,
      dayKey: b.dayKey,
      startMinuteOfDay: b.startMinuteOfDay,
      durationMinutes: b.durationMinutes,
      priority: b.priority,
      category: b.category,
      linkedTaskId: b.linkedTaskId ?? null,
      linkedSubtaskId: b.linkedSubtaskId ?? null,
      aimId: b.aimId ?? null,
      completed: b.completed,
      createdAtMillis,
      updatedAtMillis,
    };
  });

  const syncJournal: SyncJournalEntryDto[] = journalEntries.map((j) => {
    const createdAtMillis = j.createdAt?.toDate().getTime() ?? j.localCreatedAtMillis ?? now;
    const updatedAtMillis = j.updatedAt?.toDate().getTime() ?? j.localUpdatedAtMillis ?? createdAtMillis;
    return {
      id: j.id,
      dayKey: j.dayKey,
      title: j.title,
      content: j.content,
      mood: j.mood,
      customMood: j.mood === 'OTHER' ? (j.customMood ?? null) : null,
      energyLevel: j.energyLevel,
      gratitude: j.gratitude,
      promptQuestion: j.promptQuestion,
      promptAnswer: j.promptAnswer,
      tags: j.tags,
      pinned: j.pinned,
      aimId: j.aimId ?? null,
      milestoneId: j.milestoneId ?? null,
      taskId: j.taskId ?? null,
      subtaskId: j.subtaskId ?? null,
      progressPercent:
        typeof j.progressPercent === 'number' && Number.isFinite(j.progressPercent)
          ? Math.max(0, Math.min(100, Math.round(j.progressPercent)))
          : null,
      createdAtMillis,
      updatedAtMillis,
    };
  });

  const syncAims: SyncAimDto[] = aims.map((a) => {
    const createdAtMillis = a.createdAt?.toDate().getTime() ?? a.localCreatedAtMillis ?? now;
    const updatedAtMillis = a.updatedAt?.toDate().getTime() ?? a.localUpdatedAtMillis ?? createdAtMillis;
    return {
      id: a.id,
      title: a.title,
      description: a.description,
      category: a.category,
      priority: a.priority,
      horizon: a.horizon,
      horizonYears:
        a.horizon === 'YEARS'
          ? Math.max(2, Math.min(200, Math.round(a.horizonYears ?? 5)))
          : null,
      targetDateKey: a.targetDateKey ?? null,
      status: a.status,
      achievedAtMillis: a.status === 'ACHIEVED' ? (a.achievedAtMillis ?? updatedAtMillis) : null,
      milestones: (a.milestones ?? []).map((m) => ({
        id: m.id,
        title: m.title,
        completed: m.completed,
        ...(m.notes !== undefined ? { notes: m.notes } : {}),
        ...(m.targetDateKey !== undefined ? { targetDateKey: m.targetDateKey } : {}),
        ...(m.completedAtMillis !== undefined ? { completedAtMillis: m.completedAtMillis } : {}),
      })),
      createdAtMillis,
      updatedAtMillis,
    };
  });

  const syncLedger: SyncLedgerEntryDto[] = ledgerEntries.map((l) => {
    const createdAtMillis = l.createdAt?.toDate().getTime() ?? l.localCreatedAtMillis ?? now;
    const updatedAtMillis = l.updatedAt?.toDate().getTime() ?? l.localUpdatedAtMillis ?? createdAtMillis;
    return {
      id: l.id,
      type: l.type,
      itemKind: l.itemKind,
      title: l.title,
      counterparty: l.counterparty,
      notes: l.notes,
      principalAmount: l.principalAmount,
      currencySymbol: l.currencySymbol ?? null,
      startDateKey: l.startDateKey,
      dueDateKey: l.dueDateKey,
      dueTimeMinutes: l.dueTimeMinutes ?? null,
      dueAtMillis: l.dueAtMillis,
      returnedDateKey: l.returnedDateKey ?? null,
      status: l.status,
      paymentCycle: l.paymentCycle,
      interestEnabled: Boolean(l.interestEnabled),
      interestType: l.interestType,
      interestRatePercent: l.interestRatePercent,
      interestRatePeriod: l.interestRatePeriod,
      compoundFrequency: l.compoundFrequency,
      reminderEnabled: Boolean(l.reminderEnabled),
      createdAtMillis,
      updatedAtMillis,
    };
  });

  const syncMotivations: SyncMotivationDto[] = motivations.slice(0, 3).map((m, idx) => {
    const createdAtMillis = m.createdAt?.toDate().getTime() ?? m.localCreatedAtMillis ?? now;
    const updatedAtMillis = m.updatedAt?.toDate().getTime() ?? m.localUpdatedAtMillis ?? createdAtMillis;
    return {
      id: m.id,
      title: m.title,
      body: m.body,
      imageDataUrl: m.imageDataUrl ?? null,
      imageUrl: m.imageUrl ?? null,
      slotOrder: Math.max(0, Math.min(2, Math.round(Number.isFinite(m.slotOrder) ? m.slotOrder : idx))),
      createdAtMillis,
      updatedAtMillis,
    };
  });

  return {
    protocolVersion: SYNC_PROTOCOL_VERSION,
    clientDevice: 'CadenceWebHost',
    timestampMillis: now,
    tasks: syncTasks,
    timeBlocks: syncBlocks,
    journalEntries: syncJournal,
    aims: syncAims,
    ledgerEntries: syncLedger,
    motivations: syncMotivations,
    deletedTaskIds: tombstones.deletedTasks,
    deletedBlockIds: tombstones.deletedBlocks,
    deletedJournalIds: tombstones.deletedJournalEntries,
    deletedAimIds: tombstones.deletedAims ?? {},
    deletedLedgerIds: tombstones.deletedLedgerIds ?? {},
    deletedMotivationIds: tombstones.deletedMotivationIds ?? {},
    appliedChanges: 0,
  };
}

export function fromSyncPayload(payload: SyncPayloadDto, userId = 'guest'): LocalWorkspaceData {
  return {
    tasks: payload.tasks.map((t) => ({
      id: t.id,
      userId,
      title: t.title,
      notes: t.notes,
      priority: t.priority,
      category: t.category,
      aimId: t.aimId ?? null,
      milestoneId: t.milestoneId ?? null,
      parentTaskId: t.parentTaskId ?? null,
      sortOrder:
        typeof t.sortOrder === 'number' && Number.isFinite(t.sortOrder)
          ? Math.max(0, Math.min(1000000, Math.round(t.sortOrder)))
          : null,
      aimOnly: Boolean(t.aimOnly),
      manualActive: Boolean(t.manualActive),
      dueAtMillis: t.dueAtMillis ?? null,
      reminderEnabled: t.reminderEnabled,
      dailyReminderEnabled: Boolean(t.dailyReminderEnabled),
      dailyReminderHour: t.dailyReminderHour ?? 9,
      dailyReminderMinute: t.dailyReminderMinute ?? 0,
      dailyReminderRandomEnabled: Boolean(t.dailyReminderRandomEnabled),
      dailyReminderRandomCount: t.dailyReminderRandomCount ?? 2,
      dailyReminderRandomStartHour: t.dailyReminderRandomStartHour ?? 9,
      dailyReminderRandomEndHour: t.dailyReminderRandomEndHour ?? 21,
      completed: t.completed,
      completedAtMillis: t.completedAtMillis ?? null,
      taskType: t.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
      priorityBySubtasks: Boolean(t.priorityBySubtasks),
      dailyLogs: t.dailyLogs ?? [],
      subtasks: t.subtasks ?? [],
      createdAt: null,
      updatedAt: null,
      localCreatedAtMillis: t.createdAtMillis,
      localUpdatedAtMillis: t.updatedAtMillis,
    })),
    timeBlocks: payload.timeBlocks.map((b) => ({
      id: b.id,
      userId,
      title: b.title,
      notes: b.notes,
      dayKey: b.dayKey,
      startMinuteOfDay: b.startMinuteOfDay,
      durationMinutes: b.durationMinutes,
      priority: b.priority,
      category: b.category,
      linkedTaskId: b.linkedTaskId ?? null,
      linkedSubtaskId: b.linkedSubtaskId ?? null,
      aimId: b.aimId ?? null,
      completed: b.completed,
      createdAt: null,
      updatedAt: null,
      localCreatedAtMillis: b.createdAtMillis,
      localUpdatedAtMillis: b.updatedAtMillis,
    })),
    journalEntries: payload.journalEntries.map((j) => ({
      id: j.id,
      userId,
      dayKey: j.dayKey,
      title: j.title,
      content: j.content,
      mood: j.mood,
      customMood: j.mood === 'OTHER' ? (j.customMood ?? null) : null,
      energyLevel: j.energyLevel,
      gratitude: j.gratitude,
      promptQuestion: j.promptQuestion,
      promptAnswer: j.promptAnswer,
      tags: j.tags,
      pinned: j.pinned,
      aimId: j.aimId ?? null,
      milestoneId: j.milestoneId ?? null,
      taskId: j.taskId ?? null,
      subtaskId: j.subtaskId ?? null,
      progressPercent:
        typeof j.progressPercent === 'number' && Number.isFinite(j.progressPercent)
          ? Math.max(0, Math.min(100, Math.round(j.progressPercent)))
          : null,
      createdAt: null,
      updatedAt: null,
      localCreatedAtMillis: j.createdAtMillis,
      localUpdatedAtMillis: j.updatedAtMillis,
    })),
    aims: (payload.aims ?? []).map((a) => ({
      id: a.id,
      userId,
      title: a.title,
      description: a.description,
      category: a.category,
      priority: a.priority,
      horizon: a.horizon,
      horizonYears:
        a.horizon === 'YEARS'
          ? Math.max(2, Math.min(200, Math.round(a.horizonYears ?? 5)))
          : null,
      targetDateKey: a.targetDateKey ?? null,
      status: a.status,
      achievedAtMillis: a.achievedAtMillis ?? null,
      milestones: a.milestones ?? [],
      createdAt: null,
      updatedAt: null,
      localCreatedAtMillis: a.createdAtMillis,
      localUpdatedAtMillis: a.updatedAtMillis,
    })),
    ledgerEntries: (payload.ledgerEntries ?? []).map((l) => ({
      id: l.id,
      userId,
      type: l.type,
      itemKind: l.itemKind,
      title: l.title,
      counterparty: l.counterparty,
      notes: l.notes,
      principalAmount: l.principalAmount,
      currencySymbol: l.currencySymbol ?? null,
      startDateKey: l.startDateKey,
      dueDateKey: l.dueDateKey,
      dueTimeMinutes: l.dueTimeMinutes ?? null,
      dueAtMillis: l.dueAtMillis,
      returnedDateKey: l.returnedDateKey ?? null,
      status: l.status,
      paymentCycle: l.paymentCycle,
      interestEnabled: Boolean(l.interestEnabled),
      interestType: l.interestType,
      interestRatePercent: l.interestRatePercent,
      interestRatePeriod: l.interestRatePeriod,
      compoundFrequency: l.compoundFrequency,
      reminderEnabled: Boolean(l.reminderEnabled),
      createdAt: null,
      updatedAt: null,
      localCreatedAtMillis: l.createdAtMillis,
      localUpdatedAtMillis: l.updatedAtMillis,
    })),
    motivations: (payload.motivations ?? []).slice(0, 3).map((m, idx) => ({
      id: m.id,
      userId,
      title: m.title,
      body: m.body,
      imageDataUrl: m.imageDataUrl ?? null,
      imageUrl: m.imageUrl ?? null,
      slotOrder: Math.max(0, Math.min(2, Math.round(Number.isFinite(m.slotOrder) ? m.slotOrder : idx))),
      createdAt: null,
      updatedAt: null,
      localCreatedAtMillis: m.createdAtMillis,
      localUpdatedAtMillis: m.updatedAtMillis,
    })),
  };
}
