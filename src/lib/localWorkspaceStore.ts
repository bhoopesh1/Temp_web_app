import type {
  JournalEntryItem,
  TaskItem,
  TimeBlockItem,
  TombstoneMapSnapshot,
} from '../types/cadence';
import {
  SYNC_PROTOCOL_VERSION,
  type SyncJournalEntryDto,
  type SyncPayloadDto,
  type SyncTaskDto,
  type SyncTimeBlockDto,
} from './lanSyncProtocol';

const LOCAL_DATA_KEY = 'cadence_local_workspace_v1';
const TOMBSTONE_STORAGE_KEY = 'cadence_sync_tombstones_v1';

export interface LocalWorkspaceData {
  tasks: TaskItem[];
  timeBlocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
}

export function loadLocalWorkspaceData(): LocalWorkspaceData {
  try {
    const raw = localStorage.getItem(LOCAL_DATA_KEY);
    if (!raw) return { tasks: [], timeBlocks: [], journalEntries: [] };
    const parsed = JSON.parse(raw) as Partial<LocalWorkspaceData>;
    return {
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      timeBlocks: Array.isArray(parsed.timeBlocks) ? parsed.timeBlocks : [],
      journalEntries: Array.isArray(parsed.journalEntries) ? parsed.journalEntries : [],
    };
  } catch {
    return { tasks: [], timeBlocks: [], journalEntries: [] };
  }
}

export function saveLocalWorkspaceData(data: LocalWorkspaceData) {
  try {
    localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadTombstones(scopeKey: string): TombstoneMapSnapshot {
  try {
    const raw = localStorage.getItem(`${TOMBSTONE_STORAGE_KEY}_${scopeKey}`);
    if (!raw) {
      return { deletedTasks: {}, deletedBlocks: {}, deletedJournalEntries: {} };
    }
    const parsed = JSON.parse(raw) as Partial<TombstoneMapSnapshot>;
    return {
      deletedTasks: parsed.deletedTasks ?? {},
      deletedBlocks: parsed.deletedBlocks ?? {},
      deletedJournalEntries: parsed.deletedJournalEntries ?? {},
    };
  } catch {
    return { deletedTasks: {}, deletedBlocks: {}, deletedJournalEntries: {} };
  }
}

export function saveTombstones(scopeKey: string, snapshot: TombstoneMapSnapshot) {
  try {
    localStorage.setItem(`${TOMBSTONE_STORAGE_KEY}_${scopeKey}`, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function toSyncPayload(
  tasks: TaskItem[],
  blocks: TimeBlockItem[],
  journalEntries: JournalEntryItem[],
  tombstones: TombstoneMapSnapshot,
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
      dueAtMillis: t.dueAtMillis ?? null,
      reminderEnabled: t.reminderEnabled,
      dailyReminderEnabled: Boolean(t.dailyReminderEnabled),
      dailyReminderHour: t.dailyReminderHour ?? 9,
      dailyReminderMinute: t.dailyReminderMinute ?? 0,
      completed: t.completed,
      completedAtMillis: t.completed ? (t.completedAtMillis ?? updatedAtMillis) : null,
      subtasks: (t.subtasks ?? []).map((s) => ({
        id: s.id,
        title: s.title,
        completed: s.completed,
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
      energyLevel: j.energyLevel,
      gratitude: j.gratitude,
      promptQuestion: j.promptQuestion,
      promptAnswer: j.promptAnswer,
      tags: j.tags,
      pinned: j.pinned,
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
    deletedTaskIds: tombstones.deletedTasks,
    deletedBlockIds: tombstones.deletedBlocks,
    deletedJournalIds: tombstones.deletedJournalEntries,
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
      dueAtMillis: t.dueAtMillis ?? null,
      reminderEnabled: t.reminderEnabled,
      dailyReminderEnabled: Boolean(t.dailyReminderEnabled),
      dailyReminderHour: t.dailyReminderHour ?? 9,
      dailyReminderMinute: t.dailyReminderMinute ?? 0,
      completed: t.completed,
      completedAtMillis: t.completedAtMillis ?? null,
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
      energyLevel: j.energyLevel,
      gratitude: j.gratitude,
      promptQuestion: j.promptQuestion,
      promptAnswer: j.promptAnswer,
      tags: j.tags,
      pinned: j.pinned,
      createdAt: null,
      updatedAt: null,
      localCreatedAtMillis: j.createdAtMillis,
      localUpdatedAtMillis: j.updatedAtMillis,
    })),
  };
}
