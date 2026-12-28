import {
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  CADENCE_LIMITS,
  type AimHorizon,
  type AimItem,
  type AimStatus,
  type DailyTaskLogEntry,
  type JournalEntryItem,
  type JournalMood,
  type LedgerEntryItem,
  type LedgerEntryType,
  type LedgerInterestPeriod,
  type LedgerInterestType,
  type LedgerItemKind,
  type LedgerPaymentCycle,
  type LedgerStatus,
  type MotivationItem,
  type SubtaskChildItem,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TaskType,
  type TimeBlockItem,
  type WeeklyProgressSnapshot,
} from '../types/cadence';
import type { SyncPayloadDto } from './lanSyncProtocol';
import { isValidMotivationDataUrl, normalizeMotivationImageUrl } from './motivationImage';

function cleanStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function cleanCategory(val: string): string {
  const trimmed = cleanStr(val, CADENCE_LIMITS.CATEGORY_MAX);
  return trimmed || 'Personal';
}

function cleanTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const t = raw.trim().replace(/^#/, '').slice(0, CADENCE_LIMITS.TAG_LEN_MAX);
    if (t && !seen.has(t.toLowerCase())) {
      seen.add(t.toLowerCase());
      result.push(t);
    }
    if (result.length >= CADENCE_LIMITS.TAGS_MAX) break;
  }
  return result;
}

export function cleanSubtaskChildren(children?: SubtaskChildItem[]): SubtaskChildItem[] {
  if (!Array.isArray(children) || children.length === 0) return [];
  const out: SubtaskChildItem[] = [];
  const seen = new Set<string>();
  const validPriorities = new Set<TaskPriority>(['HIGH', 'MEDIUM', 'LOW']);

  for (let i = 0; i < children.length && out.length < CADENCE_LIMITS.SUBTASK_CHILDREN_MAX; i++) {
    const c = children[i];
    const title = cleanStr(c?.title ?? '', CADENCE_LIMITS.SUBTASK_TITLE_MAX);
    if (!title) continue;
    const rawId = cleanStr(c?.id ?? '', CADENCE_LIMITS.SUBTASK_ID_MAX).replace(/[^a-zA-Z0-9_-]/g, '_');
    const id = rawId || `ch_${i + 1}_${Date.now()}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const item: SubtaskChildItem = {
      id,
      title,
      completed: Boolean(c?.completed),
    };
    if (typeof c?.notes === 'string') {
      const notes = cleanStr(c.notes, CADENCE_LIMITS.SUBTASK_CHILD_NOTES_MAX);
      if (notes) item.notes = notes;
    }
    if (typeof c?.priority === 'string' && validPriorities.has(c.priority as TaskPriority)) {
      item.priority = c.priority as TaskPriority;
    }
    if (typeof c?.category === 'string') {
      const cat = cleanStr(c.category, CADENCE_LIMITS.CATEGORY_MAX);
      if (cat) item.category = cat;
    }
    if (c?.dueAtMillis != null && Number.isFinite(c.dueAtMillis) && c.dueAtMillis >= 0) {
      item.dueAtMillis = Math.round(c.dueAtMillis);
    } else if (c?.dueAtMillis === null) {
      item.dueAtMillis = null;
    }
    if (item.completed && c?.completedAtMillis != null && Number.isFinite(c.completedAtMillis) && c.completedAtMillis >= 0) {
      item.completedAtMillis = Math.round(c.completedAtMillis);
    }
    out.push(item);
  }
  return out;
}

export function cleanDailyLogs(logs?: DailyTaskLogEntry[]): DailyTaskLogEntry[] {
  if (!Array.isArray(logs) || logs.length === 0) return [];
  const byDay = new Map<string, DailyTaskLogEntry>();
  for (const raw of logs) {
    const dayKey = typeof raw?.dayKey === 'string' ? raw.dayKey.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) continue;
    const note = cleanStr(typeof raw?.note === 'string' ? raw.note : '', CADENCE_LIMITS.DAILY_LOG_NOTE_MAX);
    const completed = Boolean(raw?.completed);
    const entry: DailyTaskLogEntry = {
      dayKey,
      note,
      completed,
    };
    if (Array.isArray(raw?.completedSubtaskIds)) {
      const uniqueSubIds = Array.from(
        new Set(
          raw.completedSubtaskIds
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            .map((v) => v.trim().slice(0, CADENCE_LIMITS.SUBTASK_ID_MAX)),
        ),
      ).slice(0, CADENCE_LIMITS.SUBTASKS_MAX);
      if (uniqueSubIds.length > 0) entry.completedSubtaskIds = uniqueSubIds;
    }
    if (Array.isArray(raw?.completedChildKeys)) {
      const uniqueChildKeys = Array.from(
        new Set(
          raw.completedChildKeys
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            .map((v) => v.trim().slice(0, 140)),
        ),
      ).slice(0, 120);
      if (uniqueChildKeys.length > 0) entry.completedChildKeys = uniqueChildKeys;
    }
    if (typeof raw?.updatedAtMillis === 'number' && Number.isFinite(raw.updatedAtMillis) && raw.updatedAtMillis >= 0) {
      entry.updatedAtMillis = Math.round(raw.updatedAtMillis);
    }
    byDay.set(dayKey, entry);
  }
  return Array.from(byDay.values())
    .sort((a, b) => b.dayKey.localeCompare(a.dayKey))
    .slice(0, CADENCE_LIMITS.DAILY_LOGS_MAX);
}

export function cleanSubtasks(subtasks?: SubtaskItem[]): SubtaskItem[] {
  if (!Array.isArray(subtasks) || subtasks.length === 0) return [];
  const out: SubtaskItem[] = [];
  const seen = new Set<string>();
  const validPriorities = new Set<TaskPriority>(['HIGH', 'MEDIUM', 'LOW']);

  for (let i = 0; i < subtasks.length && out.length < CADENCE_LIMITS.SUBTASKS_MAX; i++) {
    const s = subtasks[i];
    const title = cleanStr(s?.title ?? '', CADENCE_LIMITS.SUBTASK_TITLE_MAX);
    if (!title) continue;
    const rawId = cleanStr(s?.id ?? '', CADENCE_LIMITS.SUBTASK_ID_MAX).replace(/[^a-zA-Z0-9_-]/g, '_');
    const id = rawId || `sub_${i + 1}_${Date.now()}`;
    if (seen.has(id)) continue;
    seen.add(id);

    const item: SubtaskItem = {
      id,
      title,
      completed: Boolean(s?.completed),
    };

    if (typeof s?.notes === 'string') {
      const notes = cleanStr(s.notes, CADENCE_LIMITS.SUBTASK_NOTES_MAX);
      if (notes) item.notes = notes;
    }
    if (typeof s?.priority === 'string' && validPriorities.has(s.priority as TaskPriority)) {
      item.priority = s.priority as TaskPriority;
    }
    if (typeof s?.category === 'string') {
      const cat = cleanStr(s.category, CADENCE_LIMITS.CATEGORY_MAX);
      if (cat) item.category = cat;
    }
    if (s?.dueAtMillis != null && Number.isFinite(s.dueAtMillis) && s.dueAtMillis >= 0) {
      item.dueAtMillis = Math.round(s.dueAtMillis);
    } else if (s?.dueAtMillis === null) {
      item.dueAtMillis = null;
    }
    if (s?.reminderEnabled !== undefined) {
      item.reminderEnabled = Boolean(s.reminderEnabled);
    }
    if (s?.dailyReminderEnabled !== undefined) {
      item.dailyReminderEnabled = Boolean(s.dailyReminderEnabled);
      item.dailyReminderHour = Math.max(0, Math.min(23, Math.round(s.dailyReminderHour ?? 9)));
      item.dailyReminderMinute = Math.max(0, Math.min(59, Math.round(s.dailyReminderMinute ?? 0)));
    }
    if (s?.dailyReminderRandomEnabled !== undefined) {
      const startHr = Math.max(0, Math.min(23, Math.round(s.dailyReminderRandomStartHour ?? 9)));
      const endHr = Math.max(startHr, Math.min(23, Math.round(s.dailyReminderRandomEndHour ?? 21)));
      item.dailyReminderRandomEnabled = Boolean(s.dailyReminderRandomEnabled);
      item.dailyReminderRandomCount = Math.max(
        1,
        Math.min(6, Math.round(s.dailyReminderRandomCount ?? 2)),
      );
      item.dailyReminderRandomStartHour = startHr;
      item.dailyReminderRandomEndHour = endHr;
    }
    if (item.completed && s?.completedAtMillis != null && Number.isFinite(s.completedAtMillis) && s.completedAtMillis >= 0) {
      item.completedAtMillis = Math.round(s.completedAtMillis);
    }
    const cleanedChildren = cleanSubtaskChildren(s?.children);
    if (cleanedChildren.length > 0) {
      item.children = cleanedChildren;
    }

    out.push(item);
  }
  return out;
}

export function cleanMilestones(milestones?: SubtaskItem[]): SubtaskItem[] {
  if (!Array.isArray(milestones) || milestones.length === 0) return [];
  const out: SubtaskItem[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < milestones.length && out.length < CADENCE_LIMITS.AIM_MILESTONES_MAX; i++) {
    const m = milestones[i];
    const title = cleanStr(m?.title ?? '', CADENCE_LIMITS.SUBTASK_TITLE_MAX);
    if (!title) continue;
    const rawId = cleanStr(m?.id ?? '', CADENCE_LIMITS.SUBTASK_ID_MAX).replace(/[^a-zA-Z0-9_-]/g, '_');
    const id = rawId || `ms_${i + 1}_${Date.now()}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const entry: SubtaskItem = {
      id,
      title,
      completed: Boolean(m?.completed),
    };
    const notes = cleanStr(m?.notes ?? '', CADENCE_LIMITS.MILESTONE_NOTES_MAX);
    if (notes) {
      entry.notes = notes;
    }
    if (m?.targetDateKey && /^\d{4}-\d{2}-\d{2}$/.test(m.targetDateKey)) {
      entry.targetDateKey = m.targetDateKey;
    }
    if (typeof m?.completedAtMillis === 'number' && m.completedAtMillis >= 0) {
      entry.completedAtMillis = Math.round(m.completedAtMillis);
    }
    out.push(entry);
  }
  return out;
}

// ==========================================
// TASKS (/users/{userId}/tasks/{taskId})
// ==========================================

export interface TaskPayloadInput {
  title: string;
  notes?: string;
  priority: TaskPriority;
  category: string;
  dueAtMillis?: number | null;
  reminderEnabled: boolean;
  dailyReminderEnabled?: boolean;
  dailyReminderHour?: number;
  dailyReminderMinute?: number;
  dailyReminderRandomEnabled?: boolean;
  dailyReminderRandomCount?: number;
  dailyReminderRandomStartHour?: number;
  dailyReminderRandomEndHour?: number;
  taskType?: TaskType;
  priorityBySubtasks?: boolean;
  dailyLogs?: DailyTaskLogEntry[];
  subtasks?: SubtaskItem[];
  aimId?: string | null;
  milestoneId?: string | null;
  aimOnly?: boolean;
  manualActive?: boolean;
  parentTaskId?: string | null;
  sortOrder?: number | null;
}

export async function createCadenceTask(
  userId: string,
  input: TaskPayloadInput,
): Promise<string> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) throw new Error('Task title is required.');

  const taskRef = doc(collection(db, 'users', userId, 'tasks'));
  const path = `users/${userId}/tasks/${taskRef.id}`;

  const payload: Record<string, unknown> = {
    userId,
    title,
    notes: cleanStr(input.notes ?? '', CADENCE_LIMITS.NOTES_MAX),
    priority: input.priority,
    category: cleanCategory(input.category),
    reminderEnabled: Boolean(input.reminderEnabled),
    completed: false,
    taskType: input.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
    priorityBySubtasks: Boolean(input.priorityBySubtasks),
    dailyLogs: cleanDailyLogs(input.dailyLogs),
    subtasks: cleanSubtasks(input.subtasks),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.dueAtMillis != null && input.dueAtMillis >= 0) {
    payload.dueAtMillis = Math.round(input.dueAtMillis);
  }
  if (input.aimId) {
    payload.aimId = input.aimId.slice(0, 128);
  }
  if (input.milestoneId) {
    payload.milestoneId = input.milestoneId.slice(0, 128);
  }
  if (input.aimOnly !== undefined) {
    payload.aimOnly = Boolean(input.aimOnly);
  }
  if (input.manualActive !== undefined) {
    payload.manualActive = Boolean(input.manualActive);
  }
  if (input.parentTaskId) {
    payload.parentTaskId = input.parentTaskId.slice(0, 128);
  }
  if (typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)) {
    payload.sortOrder = Math.max(0, Math.min(1000000, Math.round(input.sortOrder)));
  }
  if (input.dailyReminderEnabled !== undefined) {
    payload.dailyReminderEnabled = Boolean(input.dailyReminderEnabled);
    payload.dailyReminderHour = Math.max(0, Math.min(23, Math.round(input.dailyReminderHour ?? 9)));
    payload.dailyReminderMinute = Math.max(
      0,
      Math.min(59, Math.round(input.dailyReminderMinute ?? 0)),
    );
  }
  if (input.dailyReminderRandomEnabled !== undefined) {
    const startHr = Math.max(0, Math.min(23, Math.round(input.dailyReminderRandomStartHour ?? 9)));
    const endHr = Math.max(startHr, Math.min(23, Math.round(input.dailyReminderRandomEndHour ?? 21)));
    payload.dailyReminderRandomEnabled = Boolean(input.dailyReminderRandomEnabled);
    payload.dailyReminderRandomCount = Math.max(
      1,
      Math.min(6, Math.round(input.dailyReminderRandomCount ?? 2)),
    );
    payload.dailyReminderRandomStartHour = startHr;
    payload.dailyReminderRandomEndHour = endHr;
  }

  try {
    await setDoc(taskRef, payload);
    return taskRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleCadenceTaskCompleted(
  userId: string,
  task: TaskItem,
): Promise<void> {
  const nextCompleted = !task.completed;
  const path = `users/${userId}/tasks/${task.id}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'tasks', task.id), {
      completed: nextCompleted,
      completedAtMillis: nextCompleted ? Date.now() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCadenceTaskSubtasks(
  userId: string,
  taskId: string,
  subtasks: SubtaskItem[],
  dailyLogs?: DailyTaskLogEntry[],
): Promise<void> {
  const path = `users/${userId}/tasks/${taskId}`;
  const patch: Record<string, unknown> = {
    subtasks: cleanSubtasks(subtasks),
    updatedAt: serverTimestamp(),
  };
  if (dailyLogs !== undefined) {
    patch.dailyLogs = cleanDailyLogs(dailyLogs);
  }
  try {
    await updateDoc(doc(db, 'users', userId, 'tasks', taskId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCadenceTaskDailyLogs(
  userId: string,
  taskId: string,
  dailyLogs: DailyTaskLogEntry[],
): Promise<void> {
  const path = `users/${userId}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'tasks', taskId), {
      dailyLogs: cleanDailyLogs(dailyLogs),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCadenceTask(
  userId: string,
  taskId: string,
  input: TaskPayloadInput & { completed: boolean; completedAtMillis?: number | null },
): Promise<void> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) return;

  const path = `users/${userId}/tasks/${taskId}`;
  const patch: Record<string, unknown> = {
    title,
    notes: cleanStr(input.notes ?? '', CADENCE_LIMITS.NOTES_MAX),
    priority: input.priority,
    category: cleanCategory(input.category),
    dueAtMillis: input.dueAtMillis != null && input.dueAtMillis >= 0 ? Math.round(input.dueAtMillis) : null,
    reminderEnabled: Boolean(input.reminderEnabled),
    dailyReminderEnabled: Boolean(input.dailyReminderEnabled),
    dailyReminderHour: Math.max(0, Math.min(23, Math.round(input.dailyReminderHour ?? 9))),
    dailyReminderMinute: Math.max(0, Math.min(59, Math.round(input.dailyReminderMinute ?? 0))),
    dailyReminderRandomEnabled: Boolean(input.dailyReminderRandomEnabled),
    dailyReminderRandomCount: Math.max(
      1,
      Math.min(6, Math.round(input.dailyReminderRandomCount ?? 2)),
    ),
    dailyReminderRandomStartHour: Math.max(
      0,
      Math.min(23, Math.round(input.dailyReminderRandomStartHour ?? 9)),
    ),
    dailyReminderRandomEndHour: Math.max(
      Math.max(0, Math.min(23, Math.round(input.dailyReminderRandomStartHour ?? 9))),
      Math.min(23, Math.round(input.dailyReminderRandomEndHour ?? 21)),
    ),
    completed: Boolean(input.completed),
    completedAtMillis: input.completed ? (input.completedAtMillis ?? Date.now()) : null,
    taskType: input.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
    priorityBySubtasks: Boolean(input.priorityBySubtasks),
    dailyLogs: cleanDailyLogs(input.dailyLogs),
    subtasks: cleanSubtasks(input.subtasks),
    aimId: input.aimId ? input.aimId.slice(0, 128) : null,
    milestoneId: input.milestoneId ? input.milestoneId.slice(0, 128) : null,
    ...(input.aimOnly !== undefined ? { aimOnly: Boolean(input.aimOnly) } : {}),
    ...(input.manualActive !== undefined ? { manualActive: Boolean(input.manualActive) } : {}),
    ...(input.parentTaskId !== undefined
      ? { parentTaskId: input.parentTaskId ? input.parentTaskId.slice(0, 128) : null }
      : {}),
    ...(input.sortOrder !== undefined
      ? {
          sortOrder:
            typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
              ? Math.max(0, Math.min(1000000, Math.round(input.sortOrder)))
              : null,
        }
      : {}),
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(doc(db, 'users', userId, 'tasks', taskId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCadenceTask(userId: string, taskId: string): Promise<void> {
  const path = `users/${userId}/tasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'tasks', taskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function restoreCadenceTask(userId: string, task: TaskItem): Promise<void> {
  const path = `users/${userId}/tasks/${task.id}`;
  const payload: Record<string, unknown> = {
    userId,
    title: cleanStr(task.title, CADENCE_LIMITS.TITLE_MAX),
    notes: cleanStr(task.notes, CADENCE_LIMITS.NOTES_MAX),
    priority: task.priority,
    category: cleanCategory(task.category),
    reminderEnabled: task.reminderEnabled,
    completed: task.completed,
    taskType: task.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
    priorityBySubtasks: Boolean(task.priorityBySubtasks),
    dailyLogs: cleanDailyLogs(task.dailyLogs),
    subtasks: cleanSubtasks(task.subtasks),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (task.dueAtMillis != null) payload.dueAtMillis = task.dueAtMillis;
  if (task.completedAtMillis != null) payload.completedAtMillis = task.completedAtMillis;
  if (task.aimId) payload.aimId = task.aimId.slice(0, 128);
  if (task.milestoneId) payload.milestoneId = task.milestoneId.slice(0, 128);
  if (task.aimOnly !== undefined) payload.aimOnly = Boolean(task.aimOnly);
  if (task.manualActive !== undefined) payload.manualActive = Boolean(task.manualActive);
  if (task.parentTaskId) payload.parentTaskId = task.parentTaskId.slice(0, 128);
  if (typeof task.sortOrder === 'number' && Number.isFinite(task.sortOrder)) {
    payload.sortOrder = Math.max(0, Math.min(1000000, Math.round(task.sortOrder)));
  }
  if (task.dailyReminderEnabled !== undefined) {
    payload.dailyReminderEnabled = task.dailyReminderEnabled;
    payload.dailyReminderHour = task.dailyReminderHour ?? 9;
    payload.dailyReminderMinute = task.dailyReminderMinute ?? 0;
  }
  if (task.dailyReminderRandomEnabled !== undefined) {
    const startHr = Math.max(0, Math.min(23, Math.round(task.dailyReminderRandomStartHour ?? 9)));
    const endHr = Math.max(startHr, Math.min(23, Math.round(task.dailyReminderRandomEndHour ?? 21)));
    payload.dailyReminderRandomEnabled = Boolean(task.dailyReminderRandomEnabled);
    payload.dailyReminderRandomCount = Math.max(
      1,
      Math.min(6, Math.round(task.dailyReminderRandomCount ?? 2)),
    );
    payload.dailyReminderRandomStartHour = startHr;
    payload.dailyReminderRandomEndHour = endHr;
  }

  try {
    await setDoc(doc(db, 'users', userId, 'tasks', task.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ==========================================
// TIME BLOCKS (/users/{userId}/timeBlocks/{blockId})
// ==========================================

export interface TimeBlockInput {
  title: string;
  notes?: string;
  dayKey: string;
  startMinuteOfDay: number;
  durationMinutes: number;
  priority: TaskPriority;
  category: string;
  linkedTaskId?: string | null;
  linkedSubtaskId?: string | null;
  aimId?: string | null;
}

export async function createTimeBlock(
  userId: string,
  input: TimeBlockInput,
): Promise<string> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) throw new Error('Block title is required.');

  const blockRef = doc(collection(db, 'users', userId, 'timeBlocks'));
  const path = `users/${userId}/timeBlocks/${blockRef.id}`;

  const payload: Record<string, unknown> = {
    userId,
    title,
    notes: cleanStr(input.notes ?? '', CADENCE_LIMITS.NOTES_MAX),
    dayKey: input.dayKey,
    startMinuteOfDay: Math.max(0, Math.min(1439, Math.round(input.startMinuteOfDay))),
    durationMinutes: Math.max(
      CADENCE_LIMITS.DURATION_MIN,
      Math.min(CADENCE_LIMITS.DURATION_MAX, Math.round(input.durationMinutes)),
    ),
    priority: input.priority,
    category: cleanCategory(input.category),
    completed: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.linkedTaskId) {
    payload.linkedTaskId = input.linkedTaskId.slice(0, 128);
  }
  if (input.linkedSubtaskId) {
    payload.linkedSubtaskId = input.linkedSubtaskId.slice(0, CADENCE_LIMITS.SUBTASK_ID_MAX);
  }
  if (input.aimId) {
    payload.aimId = input.aimId.slice(0, 128);
  }

  try {
    await setDoc(blockRef, payload);
    return blockRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTimeBlock(
  userId: string,
  blockId: string,
  input: TimeBlockInput & { completed: boolean },
): Promise<void> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) return;

  const path = `users/${userId}/timeBlocks/${blockId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'timeBlocks', blockId), {
      title,
      notes: cleanStr(input.notes ?? '', CADENCE_LIMITS.NOTES_MAX),
      dayKey: input.dayKey,
      startMinuteOfDay: Math.max(0, Math.min(1439, Math.round(input.startMinuteOfDay))),
      durationMinutes: Math.max(
        CADENCE_LIMITS.DURATION_MIN,
        Math.min(CADENCE_LIMITS.DURATION_MAX, Math.round(input.durationMinutes)),
      ),
      priority: input.priority,
      category: cleanCategory(input.category),
      linkedTaskId: input.linkedTaskId ? input.linkedTaskId.slice(0, 128) : null,
      linkedSubtaskId: input.linkedSubtaskId
        ? input.linkedSubtaskId.slice(0, CADENCE_LIMITS.SUBTASK_ID_MAX)
        : null,
      aimId: input.aimId ? input.aimId.slice(0, 128) : null,
      completed: Boolean(input.completed),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleTimeBlockCompleted(
  userId: string,
  block: TimeBlockItem,
): Promise<void> {
  const path = `users/${userId}/timeBlocks/${block.id}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'timeBlocks', block.id), {
      completed: !block.completed,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTimeBlock(userId: string, blockId: string): Promise<void> {
  const path = `users/${userId}/timeBlocks/${blockId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'timeBlocks', blockId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==========================================
// JOURNAL ENTRIES (/users/{userId}/journalEntries/{entryId})
// ==========================================

export interface JournalEntryInput {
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
}

export async function createJournalEntry(
  userId: string,
  input: JournalEntryInput,
): Promise<string> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) throw new Error('Journal entry title is required.');

  const entryRef = doc(collection(db, 'users', userId, 'journalEntries'));
  const path = `users/${userId}/journalEntries/${entryRef.id}`;

  const payload: Record<string, unknown> = {
    userId,
    dayKey: input.dayKey,
    title,
    content: cleanStr(input.content, CADENCE_LIMITS.JOURNAL_CONTENT_MAX),
    mood: input.mood,
    energyLevel: Math.max(1, Math.min(5, Math.round(input.energyLevel))),
    gratitude: cleanStr(input.gratitude, CADENCE_LIMITS.GRATITUDE_MAX),
    promptQuestion: cleanStr(input.promptQuestion, CADENCE_LIMITS.PROMPT_Q_MAX),
    promptAnswer: cleanStr(input.promptAnswer, CADENCE_LIMITS.PROMPT_A_MAX),
    tags: cleanTags(input.tags),
    pinned: Boolean(input.pinned),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.mood === 'OTHER' && input.customMood) {
    const cleanMood = cleanStr(input.customMood, CADENCE_LIMITS.CUSTOM_MOOD_MAX);
    if (cleanMood) payload.customMood = cleanMood;
  }
  if (input.aimId) {
    payload.aimId = input.aimId.slice(0, 128);
  }
  if (input.milestoneId) {
    payload.milestoneId = input.milestoneId.slice(0, 128);
  }
  if (input.taskId) {
    payload.taskId = input.taskId.slice(0, 128);
  }
  if (input.subtaskId) {
    payload.subtaskId = input.subtaskId.slice(0, 64);
  }
  if (typeof input.progressPercent === 'number' && Number.isFinite(input.progressPercent)) {
    payload.progressPercent = Math.max(0, Math.min(100, Math.round(input.progressPercent)));
  }

  try {
    await setDoc(entryRef, payload);
    return entryRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateJournalEntry(
  userId: string,
  entryId: string,
  input: JournalEntryInput,
): Promise<void> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) return;

  const path = `users/${userId}/journalEntries/${entryId}`;
  const patch: Record<string, unknown> = {
    dayKey: input.dayKey,
    title,
    content: cleanStr(input.content, CADENCE_LIMITS.JOURNAL_CONTENT_MAX),
    mood: input.mood,
    energyLevel: Math.max(1, Math.min(5, Math.round(input.energyLevel))),
    gratitude: cleanStr(input.gratitude, CADENCE_LIMITS.GRATITUDE_MAX),
    promptQuestion: cleanStr(input.promptQuestion, CADENCE_LIMITS.PROMPT_Q_MAX),
    promptAnswer: cleanStr(input.promptAnswer, CADENCE_LIMITS.PROMPT_A_MAX),
    tags: cleanTags(input.tags),
    pinned: Boolean(input.pinned),
    updatedAt: serverTimestamp(),
  };
  if (input.mood === 'OTHER') {
    const cleanMood = input.customMood
      ? cleanStr(input.customMood, CADENCE_LIMITS.CUSTOM_MOOD_MAX)
      : '';
    patch.customMood = cleanMood || null;
  } else {
    patch.customMood = null;
  }
  if (input.aimId !== undefined) {
    patch.aimId = input.aimId ? input.aimId.slice(0, 128) : null;
  }
  if (input.milestoneId !== undefined) {
    patch.milestoneId = input.milestoneId ? input.milestoneId.slice(0, 128) : null;
  }
  if (input.taskId !== undefined) {
    patch.taskId = input.taskId ? input.taskId.slice(0, 128) : null;
  }
  if (input.subtaskId !== undefined) {
    patch.subtaskId = input.subtaskId ? input.subtaskId.slice(0, 64) : null;
  }
  if (input.progressPercent !== undefined) {
    patch.progressPercent =
      typeof input.progressPercent === 'number' && Number.isFinite(input.progressPercent)
        ? Math.max(0, Math.min(100, Math.round(input.progressPercent)))
        : null;
  }
  try {
    await updateDoc(doc(db, 'users', userId, 'journalEntries', entryId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleJournalPin(
  userId: string,
  entry: JournalEntryItem,
): Promise<void> {
  const path = `users/${userId}/journalEntries/${entry.id}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'journalEntries', entry.id), {
      pinned: !entry.pinned,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteJournalEntry(userId: string, entryId: string): Promise<void> {
  const path = `users/${userId}/journalEntries/${entryId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'journalEntries', entryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==========================================
// AIMS (/users/{userId}/aims/{aimId})
// ==========================================

export interface AimPayloadInput {
  title: string;
  description?: string;
  category: string;
  priority: TaskPriority;
  horizon: AimHorizon;
  horizonYears?: number | null;
  targetDateKey?: string | null;
  status?: AimStatus;
  achievedAtMillis?: number | null;
  milestones?: SubtaskItem[];
}

export async function createCadenceAim(
  userId: string,
  input: AimPayloadInput,
): Promise<string> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) throw new Error('Aim title is required.');

  const aimRef = doc(collection(db, 'users', userId, 'aims'));
  const path = `users/${userId}/aims/${aimRef.id}`;
  const status: AimStatus = input.status ?? 'ACTIVE';

  const horizonYears =
    input.horizon === 'YEARS'
      ? Math.max(
          CADENCE_LIMITS.AIM_YEARS_MIN,
          Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, Math.round(input.horizonYears ?? 5)),
        )
      : null;

  const payload: Record<string, unknown> = {
    userId,
    title,
    description: cleanStr(input.description ?? '', CADENCE_LIMITS.AIM_DESC_MAX),
    category: cleanCategory(input.category),
    priority: input.priority,
    horizon: input.horizon,
    status,
    milestones: cleanMilestones(input.milestones),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (horizonYears !== null) {
    payload.horizonYears = horizonYears;
  }
  if (input.targetDateKey && /^\d{4}-\d{2}-\d{2}$/.test(input.targetDateKey)) {
    payload.targetDateKey = input.targetDateKey;
  }
  if (status === 'ACHIEVED') {
    payload.achievedAtMillis = input.achievedAtMillis ?? Date.now();
  }

  try {
    await setDoc(aimRef, payload);
    return aimRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCadenceAim(
  userId: string,
  aimId: string,
  input: AimPayloadInput,
): Promise<void> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) return;

  const status: AimStatus = input.status ?? 'ACTIVE';
  const horizonYears =
    input.horizon === 'YEARS'
      ? Math.max(
          CADENCE_LIMITS.AIM_YEARS_MIN,
          Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, Math.round(input.horizonYears ?? 5)),
        )
      : null;
  const path = `users/${userId}/aims/${aimId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'aims', aimId), {
      title,
      description: cleanStr(input.description ?? '', CADENCE_LIMITS.AIM_DESC_MAX),
      category: cleanCategory(input.category),
      priority: input.priority,
      horizon: input.horizon,
      horizonYears,
      targetDateKey:
        input.targetDateKey && /^\d{4}-\d{2}-\d{2}$/.test(input.targetDateKey)
          ? input.targetDateKey
          : null,
      status,
      achievedAtMillis: status === 'ACHIEVED' ? (input.achievedAtMillis ?? Date.now()) : null,
      milestones: cleanMilestones(input.milestones),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateCadenceAimMilestones(
  userId: string,
  aimId: string,
  milestones: SubtaskItem[],
): Promise<void> {
  const path = `users/${userId}/aims/${aimId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'aims', aimId), {
      milestones: cleanMilestones(milestones),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setCadenceAimStatus(
  userId: string,
  aimId: string,
  status: AimStatus,
): Promise<void> {
  const path = `users/${userId}/aims/${aimId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'aims', aimId), {
      status,
      achievedAtMillis: status === 'ACHIEVED' ? Date.now() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCadenceAim(userId: string, aimId: string): Promise<void> {
  const path = `users/${userId}/aims/${aimId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'aims', aimId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==========================================
// LEDGER ENTRIES (/users/{userId}/ledgerEntries/{entryId})
// ==========================================

export interface LedgerEntryInput {
  type: LedgerEntryType;
  itemKind: LedgerItemKind;
  title: string;
  counterparty?: string;
  notes?: string;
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
}

function buildLedgerFirestorePayload(
  input: LedgerEntryInput,
  userId?: string,
): Record<string, unknown> {
  const data: Record<string, unknown> = {
    type: input.type,
    itemKind: input.itemKind,
    title: cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX),
    counterparty: cleanStr(input.counterparty ?? '', CADENCE_LIMITS.LEDGER_COUNTERPARTY_MAX),
    notes: cleanStr(input.notes ?? '', CADENCE_LIMITS.NOTES_MAX),
    principalAmount: Math.max(
      0,
      Math.min(CADENCE_LIMITS.LEDGER_AMOUNT_MAX, Number(input.principalAmount) || 0),
    ),
    currencySymbol: input.currencySymbol
      ? cleanStr(input.currencySymbol, CADENCE_LIMITS.LEDGER_CURRENCY_MAX) || null
      : null,
    startDateKey: input.startDateKey,
    dueDateKey: input.dueDateKey,
    dueTimeMinutes:
      input.dueTimeMinutes != null && Number.isFinite(input.dueTimeMinutes)
        ? Math.max(0, Math.min(1439, Math.round(input.dueTimeMinutes)))
        : null,
    dueAtMillis: Math.max(0, Math.round(input.dueAtMillis)),
    returnedDateKey:
      input.status === 'RETURNED' && input.returnedDateKey && /^\d{4}-\d{2}-\d{2}$/.test(input.returnedDateKey)
        ? input.returnedDateKey
        : null,
    status: input.status,
    paymentCycle: input.paymentCycle,
    interestEnabled: Boolean(input.interestEnabled),
    interestType: input.interestType,
    interestRatePercent: Math.max(
      0,
      Math.min(CADENCE_LIMITS.LEDGER_RATE_MAX, Number(input.interestRatePercent) || 0),
    ),
    interestRatePeriod: input.interestRatePeriod,
    compoundFrequency: input.compoundFrequency,
    reminderEnabled: Boolean(input.reminderEnabled),
  };
  if (userId) data.userId = userId;
  return data;
}

export async function createLedgerEntry(
  userId: string,
  input: LedgerEntryInput,
): Promise<string> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) throw new Error('Entry title is required.');
  const ref = doc(collection(db, 'users', userId, 'ledgerEntries'));
  const path = `users/${userId}/ledgerEntries/${ref.id}`;
  try {
    await setDoc(ref, {
      ...buildLedgerFirestorePayload(input, userId),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateLedgerEntry(
  userId: string,
  entryId: string,
  input: LedgerEntryInput,
): Promise<void> {
  const title = cleanStr(input.title, CADENCE_LIMITS.TITLE_MAX);
  if (!title) return;
  const path = `users/${userId}/ledgerEntries/${entryId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'ledgerEntries', entryId), {
      ...buildLedgerFirestorePayload(input),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markLedgerEntryReturned(
  userId: string,
  entryId: string,
  returnedDateKey: string | null,
): Promise<void> {
  const path = `users/${userId}/ledgerEntries/${entryId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'ledgerEntries', entryId), {
      status: returnedDateKey ? 'RETURNED' : 'ACTIVE',
      returnedDateKey: returnedDateKey || null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteLedgerEntry(userId: string, entryId: string): Promise<void> {
  const path = `users/${userId}/ledgerEntries/${entryId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'ledgerEntries', entryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function restoreLedgerEntry(
  userId: string,
  entry: LedgerEntryItem,
): Promise<void> {
  const path = `users/${userId}/ledgerEntries/${entry.id}`;
  try {
    await setDoc(doc(db, 'users', userId, 'ledgerEntries', entry.id), {
      ...buildLedgerFirestorePayload(entry, userId),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// ============================================================================
// WEEKLY PROGRESS SNAPSHOTS (/users/{userId}/weeklySnapshots/{snapshotId})
// ============================================================================

export async function upsertWeeklySnapshot(
  userId: string,
  snapshot: WeeklyProgressSnapshot,
): Promise<void> {
  const path = `users/${userId}/weeklySnapshots/${snapshot.id}`;
  const docData: Record<string, unknown> = {
    userId,
    weekStartKey: cleanStr(snapshot.weekStartKey, 16),
    weekEndKey: cleanStr(snapshot.weekEndKey, 16),
    createdAtMillis: Math.max(0, Math.round(snapshot.createdAtMillis)),
    completionRate: Math.max(0, Math.min(100, Math.round(snapshot.completionRate))),
    stats: {
      completedTasksCount: Math.max(0, Math.round(snapshot.stats.completedTasksCount)),
      overdueTasksCount: Math.max(0, Math.round(snapshot.stats.overdueTasksCount)),
      dailyTasksCount: Math.max(0, Math.round(snapshot.stats.dailyTasksCount)),
      dailyCheckInsCount: Math.max(0, Math.round(snapshot.stats.dailyCheckInsCount)),
      blocksTotalCount: Math.max(0, Math.round(snapshot.stats.blocksTotalCount)),
      blocksCompletedCount: Math.max(0, Math.round(snapshot.stats.blocksCompletedCount)),
      focusedMinutes: Math.max(0, Math.round(snapshot.stats.focusedMinutes)),
      reflectionsCount: Math.max(0, Math.round(snapshot.stats.reflectionsCount)),
    },
    completedTasks: (snapshot.completedTasks ?? []).slice(0, 200).map((t) => ({
      id: cleanStr(t.id, 128),
      title: cleanStr(t.title, CADENCE_LIMITS.TITLE_MAX),
      notes: cleanStr(t.notes ?? '', CADENCE_LIMITS.NOTES_MAX),
      priority: t.priority,
      category: cleanCategory(t.category),
      aimId: t.aimId ?? null,
      dueAtMillis: typeof t.dueAtMillis === 'number' ? Math.round(t.dueAtMillis) : null,
      completedAtMillis:
        typeof t.completedAtMillis === 'number' ? Math.round(t.completedAtMillis) : null,
      subtaskDone: Math.max(0, Math.round(t.subtaskDone)),
      subtaskTotal: Math.max(0, Math.round(t.subtaskTotal)),
      subtasks: cleanSubtasks(t.subtasks ?? []),
    })),
    overdueTasks: (snapshot.overdueTasks ?? []).slice(0, 200).map((t) => ({
      id: cleanStr(t.id, 128),
      title: cleanStr(t.title, CADENCE_LIMITS.TITLE_MAX),
      notes: cleanStr(t.notes ?? '', CADENCE_LIMITS.NOTES_MAX),
      priority: t.priority,
      category: cleanCategory(t.category),
      aimId: t.aimId ?? null,
      dueAtMillis: typeof t.dueAtMillis === 'number' ? Math.round(t.dueAtMillis) : null,
      completedAtMillis:
        typeof t.completedAtMillis === 'number' ? Math.round(t.completedAtMillis) : null,
      subtaskDone: Math.max(0, Math.round(t.subtaskDone)),
      subtaskTotal: Math.max(0, Math.round(t.subtaskTotal)),
      subtasks: cleanSubtasks(t.subtasks ?? []),
    })),
    dailySummary: (snapshot.dailySummary ?? []).slice(0, 100).map((d) => ({
      taskId: cleanStr(d.taskId, 128),
      title: cleanStr(d.title, CADENCE_LIMITS.TITLE_MAX),
      category: cleanCategory(d.category),
      daysCompleted: Math.max(0, Math.min(7, Math.round(d.daysCompleted))),
      streak: Math.max(0, Math.round(d.streak)),
      completedDayKeys: (d.completedDayKeys ?? []).slice(0, 7).map((k) => cleanStr(k, 16)),
      notes: (d.notes ?? []).slice(0, 7).map((n) => ({
        dayKey: cleanStr(n.dayKey, 16),
        note: cleanStr(n.note ?? '', CADENCE_LIMITS.DAILY_LOG_NOTE_MAX),
      })),
    })),
    timeBlocks: (snapshot.timeBlocks ?? []).slice(0, 200).map((b) => ({
      id: cleanStr(b.id, 128),
      title: cleanStr(b.title, CADENCE_LIMITS.TITLE_MAX),
      dayKey: cleanStr(b.dayKey, 16),
      startMinuteOfDay: Math.max(0, Math.min(1439, Math.round(b.startMinuteOfDay))),
      durationMinutes: Math.max(5, Math.min(1440, Math.round(b.durationMinutes))),
      category: cleanCategory(b.category),
      completed: Boolean(b.completed),
    })),
    reflections: (snapshot.reflections ?? []).slice(0, 50).map((r) => ({
      id: cleanStr(r.id, 128),
      dayKey: cleanStr(r.dayKey, 16),
      title: cleanStr(r.title, CADENCE_LIMITS.TITLE_MAX),
      mood: r.mood,
      ...(r.mood === 'OTHER' && r.customMood
        ? { customMood: cleanStr(r.customMood, CADENCE_LIMITS.CUSTOM_MOOD_MAX) }
        : {}),
      energyLevel: Math.max(1, Math.min(5, Math.round(r.energyLevel))),
    })),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'users', userId, 'weeklySnapshots', snapshot.id), docData);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteWeeklySnapshot(userId: string, snapshotId: string): Promise<void> {
  const path = `users/${userId}/weeklySnapshots/${snapshotId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'weeklySnapshots', snapshotId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCadenceTasksBatch(userId: string, taskIds: string[]): Promise<void> {
  if (taskIds.length === 0) return;
  const path = `users/${userId}/tasks`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < taskIds.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const taskId of taskIds.slice(i, i + chunkSize)) {
        batch.delete(doc(db, 'users', userId, 'tasks', taskId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteCadenceAimsBatch(userId: string, aimIds: string[]): Promise<void> {
  if (aimIds.length === 0) return;
  const path = `users/${userId}/aims`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < aimIds.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const aimId of aimIds.slice(i, i + chunkSize)) {
        batch.delete(doc(db, 'users', userId, 'aims', aimId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function commitMoveTaskBatch(
  userId: string,
  plan: {
    updatedTargetTask: TaskItem;
    deletedSourceTaskId: string | null;
    journalUpdates: Array<{
      entryId: string;
      aimId: string;
      milestoneId: string;
      taskId: string;
      subtaskId: string | null;
    }>;
    blockUpdates: Array<{
      blockId: string;
      aimId: string;
      linkedTaskId: string;
      linkedSubtaskId: string | null;
    }>;
  },
): Promise<void> {
  const totalWrites =
    1 +
    plan.journalUpdates.length +
    plan.blockUpdates.length +
    (plan.deletedSourceTaskId ? 1 : 0);
  if (totalWrites > 450) {
    throw new Error(
      `This task has too many linked items (${totalWrites}) to move in a single update.`,
    );
  }

  const target = plan.updatedTargetTask;
  const targetTitle = cleanStr(target.title, CADENCE_LIMITS.TITLE_MAX);
  if (!targetTitle) {
    throw new Error('Target task title cannot be empty.');
  }

  const path = `users/${userId}/tasks/${target.id}`;
  const batch = writeBatch(db);

  batch.update(doc(db, 'users', userId, 'tasks', target.id), {
    title: targetTitle,
    notes: cleanStr(target.notes ?? '', CADENCE_LIMITS.NOTES_MAX),
    priority: target.priority,
    category: cleanCategory(target.category),
    dueAtMillis:
      target.dueAtMillis != null && target.dueAtMillis >= 0
        ? Math.round(target.dueAtMillis)
        : null,
    reminderEnabled: Boolean(target.reminderEnabled),
    dailyReminderEnabled: Boolean(target.dailyReminderEnabled),
    dailyReminderHour: Math.max(0, Math.min(23, Math.round(target.dailyReminderHour ?? 9))),
    dailyReminderMinute: Math.max(0, Math.min(59, Math.round(target.dailyReminderMinute ?? 0))),
    dailyReminderRandomEnabled: Boolean(target.dailyReminderRandomEnabled),
    dailyReminderRandomCount: Math.max(
      1,
      Math.min(6, Math.round(target.dailyReminderRandomCount ?? 2)),
    ),
    dailyReminderRandomStartHour: Math.max(
      0,
      Math.min(23, Math.round(target.dailyReminderRandomStartHour ?? 9)),
    ),
    dailyReminderRandomEndHour: Math.max(
      Math.max(0, Math.min(23, Math.round(target.dailyReminderRandomStartHour ?? 9))),
      Math.min(23, Math.round(target.dailyReminderRandomEndHour ?? 21)),
    ),
    completed: Boolean(target.completed),
    completedAtMillis: target.completed ? (target.completedAtMillis ?? Date.now()) : null,
    taskType: target.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
    priorityBySubtasks: Boolean(target.priorityBySubtasks),
    dailyLogs: cleanDailyLogs(target.dailyLogs),
    subtasks: cleanSubtasks(target.subtasks),
    aimId: target.aimId ? target.aimId.slice(0, 128) : null,
    milestoneId: target.milestoneId ? target.milestoneId.slice(0, 128) : null,
    ...(target.aimOnly !== undefined ? { aimOnly: Boolean(target.aimOnly) } : {}),
    ...(target.manualActive !== undefined ? { manualActive: Boolean(target.manualActive) } : {}),
    ...(target.parentTaskId !== undefined
      ? { parentTaskId: target.parentTaskId ? target.parentTaskId.slice(0, 128) : null }
      : {}),
    updatedAt: serverTimestamp(),
  });

  for (const j of plan.journalUpdates) {
    batch.update(doc(db, 'users', userId, 'journalEntries', j.entryId), {
      aimId: j.aimId.slice(0, 128),
      milestoneId: j.milestoneId.slice(0, 128),
      taskId: j.taskId.slice(0, 128),
      subtaskId: j.subtaskId ? j.subtaskId.slice(0, CADENCE_LIMITS.SUBTASK_ID_MAX) : null,
      updatedAt: serverTimestamp(),
    });
  }

  for (const b of plan.blockUpdates) {
    batch.update(doc(db, 'users', userId, 'timeBlocks', b.blockId), {
      aimId: b.aimId.slice(0, 128),
      linkedTaskId: b.linkedTaskId.slice(0, 128),
      linkedSubtaskId: b.linkedSubtaskId
        ? b.linkedSubtaskId.slice(0, CADENCE_LIMITS.SUBTASK_ID_MAX)
        : null,
      updatedAt: serverTimestamp(),
    });
  }

  if (plan.deletedSourceTaskId) {
    batch.delete(doc(db, 'users', userId, 'tasks', plan.deletedSourceTaskId));
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function reparentTasksBatch(
  userId: string,
  updates: Array<{
    taskId: string;
    aimId: string | null;
    milestoneId: string | null;
    parentTaskId: string | null;
    reopen?: boolean;
  }>,
  journalUpdates: Array<{
    entryId: string;
    aimId: string | null;
    milestoneId: string | null;
  }> = [],
  blockUpdates: Array<{
    blockId: string;
    aimId: string | null;
  }> = [],
): Promise<void> {
  const totalWrites = updates.length + journalUpdates.length + blockUpdates.length;
  if (totalWrites === 0) return;
  if (totalWrites > 450) {
    throw new Error(`Too many linked items (${totalWrites}) to move in a single update.`);
  }
  const path = `users/${userId}/tasks`;
  const batch = writeBatch(db);
  for (const u of updates) {
    batch.update(doc(db, 'users', userId, 'tasks', u.taskId), {
      aimId: u.aimId ? u.aimId.slice(0, 128) : null,
      milestoneId: u.milestoneId ? u.milestoneId.slice(0, 128) : null,
      parentTaskId: u.parentTaskId ? u.parentTaskId.slice(0, 128) : null,
      ...(u.reopen ? { completed: false, completedAtMillis: null } : {}),
      updatedAt: serverTimestamp(),
    });
  }
  for (const j of journalUpdates) {
    batch.update(doc(db, 'users', userId, 'journalEntries', j.entryId), {
      aimId: j.aimId ? j.aimId.slice(0, 128) : null,
      milestoneId: j.milestoneId ? j.milestoneId.slice(0, 128) : null,
      updatedAt: serverTimestamp(),
    });
  }
  for (const b of blockUpdates) {
    batch.update(doc(db, 'users', userId, 'timeBlocks', b.blockId), {
      aimId: b.aimId ? b.aimId.slice(0, 128) : null,
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function batchUpdateTaskSortOrders(
  userId: string,
  updates: Array<{ taskId: string; sortOrder: number }>,
): Promise<void> {
  if (updates.length === 0) return;
  const path = `users/${userId}/tasks`;
  const chunkSize = 400;
  try {
    for (let i = 0; i < updates.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const u of updates.slice(i, i + chunkSize)) {
        batch.update(doc(db, 'users', userId, 'tasks', u.taskId), {
          sortOrder: Math.max(0, Math.min(1000000, Math.round(u.sortOrder))),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function commitLegacySubtaskMigrationBatch(
  userId: string,
  plan: {
    newTasks: TaskItem[];
    parentTaskIdsToClear: string[];
    journalUpdates: Array<{ entryId: string; taskId: string; subtaskId: null }>;
    blockUpdates: Array<{ blockId: string; linkedTaskId: string; linkedSubtaskId: null }>;
  },
): Promise<void> {
  type Op = (batch: ReturnType<typeof writeBatch>) => void;
  const ops: Op[] = [];

  for (const t of plan.newTasks) {
    const payload: Record<string, unknown> = {
      userId,
      title: cleanStr(t.title, CADENCE_LIMITS.TITLE_MAX) || 'Subtask',
      notes: cleanStr(t.notes ?? '', CADENCE_LIMITS.NOTES_MAX),
      priority: t.priority,
      category: cleanCategory(t.category),
      reminderEnabled: Boolean(t.reminderEnabled),
      completed: Boolean(t.completed),
      taskType: t.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
      priorityBySubtasks: Boolean(t.priorityBySubtasks),
      dailyLogs: cleanDailyLogs(t.dailyLogs),
      subtasks: [],
      manualActive: Boolean(t.manualActive),
      aimOnly: Boolean(t.aimOnly),
      aimId: t.aimId ? t.aimId.slice(0, 128) : null,
      milestoneId: t.milestoneId ? t.milestoneId.slice(0, 128) : null,
      parentTaskId: t.parentTaskId ? t.parentTaskId.slice(0, 128) : null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (t.dueAtMillis != null && t.dueAtMillis >= 0) {
      payload.dueAtMillis = Math.round(t.dueAtMillis);
    }
    if (t.completedAtMillis != null && t.completedAtMillis >= 0) {
      payload.completedAtMillis = Math.round(t.completedAtMillis);
    }
    if (t.dailyReminderEnabled !== undefined) {
      payload.dailyReminderEnabled = Boolean(t.dailyReminderEnabled);
      payload.dailyReminderHour = Math.max(0, Math.min(23, Math.round(t.dailyReminderHour ?? 9)));
      payload.dailyReminderMinute = Math.max(0, Math.min(59, Math.round(t.dailyReminderMinute ?? 0)));
    }
    if (t.dailyReminderRandomEnabled !== undefined) {
      const startHr = Math.max(0, Math.min(23, Math.round(t.dailyReminderRandomStartHour ?? 9)));
      const endHr = Math.max(startHr, Math.min(23, Math.round(t.dailyReminderRandomEndHour ?? 21)));
      payload.dailyReminderRandomEnabled = Boolean(t.dailyReminderRandomEnabled);
      payload.dailyReminderRandomCount = Math.max(
        1,
        Math.min(6, Math.round(t.dailyReminderRandomCount ?? 2)),
      );
      payload.dailyReminderRandomStartHour = startHr;
      payload.dailyReminderRandomEndHour = endHr;
    }
    ops.push((b) => b.set(doc(db, 'users', userId, 'tasks', t.id), payload));
  }

  for (const j of plan.journalUpdates) {
    ops.push((b) =>
      b.update(doc(db, 'users', userId, 'journalEntries', j.entryId), {
        taskId: j.taskId.slice(0, 128),
        subtaskId: null,
        updatedAt: serverTimestamp(),
      }),
    );
  }

  for (const blk of plan.blockUpdates) {
    ops.push((b) =>
      b.update(doc(db, 'users', userId, 'timeBlocks', blk.blockId), {
        linkedTaskId: blk.linkedTaskId.slice(0, 128),
        linkedSubtaskId: null,
        updatedAt: serverTimestamp(),
      }),
    );
  }

  // Clear legacy embedded subtasks[] last so a partial interruption stays resumable
  for (const parentId of plan.parentTaskIdsToClear) {
    ops.push((b) =>
      b.update(doc(db, 'users', userId, 'tasks', parentId), {
        subtasks: [],
        updatedAt: serverTimestamp(),
      }),
    );
  }

  if (ops.length === 0) return;
  const CHUNK_SIZE = 250;
  const path = `users/${userId}/tasks`;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      for (const apply of ops.slice(i, i + CHUNK_SIZE)) {
        apply(batch);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function importCadenceTasksBatch(
  userId: string,
  rawTasks: Array<Partial<TaskItem> & { title?: string }>,
): Promise<number> {
  const valid = rawTasks
    .filter((t) => typeof t?.title === 'string' && t.title.trim().length > 0)
    .slice(0, 50);

  if (valid.length === 0) return 0;

  const path = `users/${userId}/tasks`;
  const batch = writeBatch(db);
  const priorities = new Set<TaskPriority>(['HIGH', 'MEDIUM', 'LOW']);

  for (const t of valid) {
    const ref = doc(collection(db, 'users', userId, 'tasks'));
    const priority: TaskPriority =
      typeof t.priority === 'string' && priorities.has(t.priority.toUpperCase() as TaskPriority)
        ? (t.priority.toUpperCase() as TaskPriority)
        : 'MEDIUM';

    const docData: Record<string, unknown> = {
      userId,
      title: cleanStr(t.title ?? '', CADENCE_LIMITS.TITLE_MAX),
      notes: cleanStr(typeof t.notes === 'string' ? t.notes : '', CADENCE_LIMITS.NOTES_MAX),
      priority,
      category: cleanCategory(typeof t.category === 'string' ? t.category : 'Personal'),
      reminderEnabled: Boolean(t.reminderEnabled),
      completed: Boolean(t.completed),
      taskType: t.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
      priorityBySubtasks: Boolean(t.priorityBySubtasks),
      dailyLogs: cleanDailyLogs(Array.isArray(t.dailyLogs) ? t.dailyLogs : []),
      subtasks: cleanSubtasks(Array.isArray(t.subtasks) ? t.subtasks : []),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof t.aimId === 'string' && t.aimId.trim()) {
      docData.aimId = t.aimId.trim().slice(0, 128);
    }
    if (typeof t.milestoneId === 'string' && t.milestoneId.trim()) {
      docData.milestoneId = t.milestoneId.trim().slice(0, 128);
    }
    if (t.aimOnly !== undefined) {
      docData.aimOnly = Boolean(t.aimOnly);
    }
    if (t.manualActive !== undefined) {
      docData.manualActive = Boolean(t.manualActive);
    }
    if (typeof t.parentTaskId === 'string' && t.parentTaskId.trim()) {
      docData.parentTaskId = t.parentTaskId.trim().slice(0, 128);
    }
    if (typeof t.dueAtMillis === 'number' && t.dueAtMillis >= 0) {
      docData.dueAtMillis = Math.round(t.dueAtMillis);
    }
    if (t.completed && typeof t.completedAtMillis === 'number' && t.completedAtMillis >= 0) {
      docData.completedAtMillis = Math.round(t.completedAtMillis);
    }
    batch.set(ref, docData);
  }

  try {
    await batch.commit();
    return valid.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface MotivationPayloadInput {
  title: string;
  body: string;
  imageDataUrl?: string | null;
  imageUrl?: string | null;
  slotOrder: number;
}

function buildMotivationFirestorePayload(
  input: MotivationPayloadInput,
  userId?: string,
): Record<string, unknown> {
  const cleanTitle = cleanStr(input.title, CADENCE_LIMITS.MOTIVATION_TITLE_MAX);
  const cleanBody = cleanStr(input.body ?? '', CADENCE_LIMITS.MOTIVATION_BODY_MAX);
  const cleanDataUrl = isValidMotivationDataUrl(input.imageDataUrl)
    ? input.imageDataUrl!
    : null;
  const cleanImageUrl = normalizeMotivationImageUrl(input.imageUrl);
  const slotOrder = Math.max(
    0,
    Math.min(CADENCE_LIMITS.MOTIVATIONS_MAX - 1, Math.round(Number(input.slotOrder) || 0)),
  );
  const data: Record<string, unknown> = {
    title: cleanTitle,
    body: cleanBody,
    imageDataUrl: cleanDataUrl,
    imageUrl: cleanImageUrl,
    slotOrder,
  };
  if (userId) data.userId = userId;
  return data;
}

export async function createCadenceMotivation(
  userId: string,
  input: MotivationPayloadInput,
): Promise<string> {
  const title = cleanStr(input.title, CADENCE_LIMITS.MOTIVATION_TITLE_MAX);
  if (!title) throw new Error('Purpose title is required.');
  const ref = doc(collection(db, 'users', userId, 'motivations'));
  const path = `users/${userId}/motivations/${ref.id}`;
  try {
    await setDoc(ref, {
      ...buildMotivationFirestorePayload(input, userId),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCadenceMotivation(
  userId: string,
  motivationId: string,
  input: MotivationPayloadInput,
): Promise<void> {
  const title = cleanStr(input.title, CADENCE_LIMITS.MOTIVATION_TITLE_MAX);
  if (!title) throw new Error('Purpose title is required.');
  const path = `users/${userId}/motivations/${motivationId}`;
  try {
    await updateDoc(doc(db, 'users', userId, 'motivations', motivationId), {
      ...buildMotivationFirestorePayload(input),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCadenceMotivation(
  userId: string,
  motivationId: string,
): Promise<void> {
  const path = `users/${userId}/motivations/${motivationId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'motivations', motivationId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Applies a merged LAN/Wi-Fi Host SyncPayloadDto into Firestore for an authenticated user.
 */
export async function applyMergedLanPayloadToFirestore(
  userId: string,
  currentTasks: TaskItem[],
  currentBlocks: TimeBlockItem[],
  currentJournal: JournalEntryItem[],
  merged: SyncPayloadDto,
  currentAims: AimItem[] = [],
  currentLedger: LedgerEntryItem[] = [],
  currentMotivations: MotivationItem[] = [],
): Promise<number> {
  const existingTaskMap = new Map(currentTasks.map((t) => [t.id, t]));
  const existingBlockMap = new Map(currentBlocks.map((b) => [b.id, b]));
  const existingJournalMap = new Map(currentJournal.map((j) => [j.id, j]));
  const existingAimMap = new Map(currentAims.map((a) => [a.id, a]));
  const existingLedgerMap = new Map(currentLedger.map((l) => [l.id, l]));
  const existingMotivationMap = new Map(currentMotivations.map((m) => [m.id, m]));

  let batch = writeBatch(db);
  let opCount = 0;
  let totalMutations = 0;

  const flushIfNeeded = async () => {
    if (opCount >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      opCount = 0;
    }
  };

  for (const t of merged.tasks) {
    const existing = existingTaskMap.get(t.id);
    const localUpdated = existing?.updatedAt?.toDate().getTime() ?? 0;
    if (existing && t.updatedAtMillis <= localUpdated) continue;

    const ref = doc(db, 'users', userId, 'tasks', t.id);
    if (existing) {
      batch.update(ref, {
        title: cleanStr(t.title, CADENCE_LIMITS.TITLE_MAX),
        notes: cleanStr(t.notes, CADENCE_LIMITS.NOTES_MAX),
        priority: t.priority,
        category: cleanCategory(t.category),
        dueAtMillis: t.dueAtMillis ?? null,
        reminderEnabled: Boolean(t.reminderEnabled),
        dailyReminderEnabled: Boolean(t.dailyReminderEnabled),
        dailyReminderHour: t.dailyReminderHour ?? 9,
        dailyReminderMinute: t.dailyReminderMinute ?? 0,
        dailyReminderRandomEnabled: Boolean(t.dailyReminderRandomEnabled),
        dailyReminderRandomCount: Math.max(
          1,
          Math.min(6, Math.round(t.dailyReminderRandomCount ?? 2)),
        ),
        dailyReminderRandomStartHour: Math.max(
          0,
          Math.min(23, Math.round(t.dailyReminderRandomStartHour ?? 9)),
        ),
        dailyReminderRandomEndHour: Math.max(
          Math.max(0, Math.min(23, Math.round(t.dailyReminderRandomStartHour ?? 9))),
          Math.min(23, Math.round(t.dailyReminderRandomEndHour ?? 21)),
        ),
        completed: Boolean(t.completed),
        completedAtMillis: t.completed ? (t.completedAtMillis ?? Date.now()) : null,
        taskType: t.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
        priorityBySubtasks: Boolean(t.priorityBySubtasks),
        dailyLogs: cleanDailyLogs(t.dailyLogs),
        subtasks: cleanSubtasks(t.subtasks),
        aimId: t.aimId ? t.aimId.slice(0, 128) : null,
        milestoneId: t.milestoneId ? t.milestoneId.slice(0, 128) : null,
        ...(t.aimOnly !== undefined ? { aimOnly: Boolean(t.aimOnly) } : {}),
        ...(t.manualActive !== undefined ? { manualActive: Boolean(t.manualActive) } : {}),
        ...(t.parentTaskId !== undefined
          ? { parentTaskId: t.parentTaskId ? t.parentTaskId.slice(0, 128) : null }
          : {}),
        ...(typeof t.sortOrder === 'number' && Number.isFinite(t.sortOrder)
          ? { sortOrder: Math.max(0, Math.min(1000000, Math.round(t.sortOrder))) }
          : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      const data: Record<string, unknown> = {
        userId,
        title: cleanStr(t.title, CADENCE_LIMITS.TITLE_MAX),
        notes: cleanStr(t.notes, CADENCE_LIMITS.NOTES_MAX),
        priority: t.priority,
        category: cleanCategory(t.category),
        reminderEnabled: Boolean(t.reminderEnabled),
        dailyReminderEnabled: Boolean(t.dailyReminderEnabled),
        dailyReminderHour: t.dailyReminderHour ?? 9,
        dailyReminderMinute: t.dailyReminderMinute ?? 0,
        dailyReminderRandomEnabled: Boolean(t.dailyReminderRandomEnabled),
        dailyReminderRandomCount: Math.max(
          1,
          Math.min(6, Math.round(t.dailyReminderRandomCount ?? 2)),
        ),
        dailyReminderRandomStartHour: Math.max(
          0,
          Math.min(23, Math.round(t.dailyReminderRandomStartHour ?? 9)),
        ),
        dailyReminderRandomEndHour: Math.max(
          Math.max(0, Math.min(23, Math.round(t.dailyReminderRandomStartHour ?? 9))),
          Math.min(23, Math.round(t.dailyReminderRandomEndHour ?? 21)),
        ),
        completed: Boolean(t.completed),
        taskType: t.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
        priorityBySubtasks: Boolean(t.priorityBySubtasks),
        dailyLogs: cleanDailyLogs(t.dailyLogs),
        subtasks: cleanSubtasks(t.subtasks),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (t.dueAtMillis != null) data.dueAtMillis = t.dueAtMillis;
      if (t.completed && t.completedAtMillis != null) data.completedAtMillis = t.completedAtMillis;
      if (t.aimId) data.aimId = t.aimId.slice(0, 128);
      if (t.milestoneId) data.milestoneId = t.milestoneId.slice(0, 128);
      if (t.aimOnly !== undefined) data.aimOnly = Boolean(t.aimOnly);
      if (t.manualActive !== undefined) data.manualActive = Boolean(t.manualActive);
      if (t.parentTaskId) data.parentTaskId = t.parentTaskId.slice(0, 128);
      if (typeof t.sortOrder === 'number' && Number.isFinite(t.sortOrder)) {
        data.sortOrder = Math.max(0, Math.min(1000000, Math.round(t.sortOrder)));
      }
      batch.set(ref, data);
    }
    opCount += 1;
    totalMutations += 1;
    await flushIfNeeded();
  }

  for (const id of Object.keys(merged.deletedTaskIds)) {
    if (existingTaskMap.has(id)) {
      batch.delete(doc(db, 'users', userId, 'tasks', id));
      opCount += 1;
      totalMutations += 1;
      await flushIfNeeded();
    }
  }

  for (const b of merged.timeBlocks) {
    const existing = existingBlockMap.get(b.id);
    const localUpdated = existing?.updatedAt?.toDate().getTime() ?? 0;
    if (existing && b.updatedAtMillis <= localUpdated) continue;

    const ref = doc(db, 'users', userId, 'timeBlocks', b.id);
    if (existing) {
      batch.update(ref, {
        title: cleanStr(b.title, CADENCE_LIMITS.TITLE_MAX),
        notes: cleanStr(b.notes, CADENCE_LIMITS.NOTES_MAX),
        dayKey: b.dayKey,
        startMinuteOfDay: b.startMinuteOfDay,
        durationMinutes: b.durationMinutes,
        priority: b.priority,
        category: cleanCategory(b.category),
        linkedTaskId: b.linkedTaskId ?? null,
        linkedSubtaskId: b.linkedSubtaskId
          ? b.linkedSubtaskId.slice(0, CADENCE_LIMITS.SUBTASK_ID_MAX)
          : null,
        aimId: b.aimId ? b.aimId.slice(0, 128) : null,
        completed: Boolean(b.completed),
        updatedAt: serverTimestamp(),
      });
    } else {
      const data: Record<string, unknown> = {
        userId,
        title: cleanStr(b.title, CADENCE_LIMITS.TITLE_MAX),
        notes: cleanStr(b.notes, CADENCE_LIMITS.NOTES_MAX),
        dayKey: b.dayKey,
        startMinuteOfDay: b.startMinuteOfDay,
        durationMinutes: b.durationMinutes,
        priority: b.priority,
        category: cleanCategory(b.category),
        completed: Boolean(b.completed),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (b.linkedTaskId) data.linkedTaskId = b.linkedTaskId;
      if (b.linkedSubtaskId) {
        data.linkedSubtaskId = b.linkedSubtaskId.slice(0, CADENCE_LIMITS.SUBTASK_ID_MAX);
      }
      if (b.aimId) data.aimId = b.aimId.slice(0, 128);
      batch.set(ref, data);
    }
    opCount += 1;
    totalMutations += 1;
    await flushIfNeeded();
  }

  for (const id of Object.keys(merged.deletedBlockIds)) {
    if (existingBlockMap.has(id)) {
      batch.delete(doc(db, 'users', userId, 'timeBlocks', id));
      opCount += 1;
      totalMutations += 1;
      await flushIfNeeded();
    }
  }

  for (const j of merged.journalEntries) {
    const existing = existingJournalMap.get(j.id);
    const localUpdated = existing?.updatedAt?.toDate().getTime() ?? 0;
    if (existing && j.updatedAtMillis <= localUpdated) continue;

    const ref = doc(db, 'users', userId, 'journalEntries', j.id);
    if (existing) {
      batch.update(ref, {
        dayKey: j.dayKey,
        title: cleanStr(j.title, CADENCE_LIMITS.TITLE_MAX),
        content: cleanStr(j.content, CADENCE_LIMITS.JOURNAL_CONTENT_MAX),
        mood: j.mood,
        customMood:
          j.mood === 'OTHER' && j.customMood
            ? cleanStr(j.customMood, CADENCE_LIMITS.CUSTOM_MOOD_MAX)
            : null,
        energyLevel: j.energyLevel,
        gratitude: cleanStr(j.gratitude, CADENCE_LIMITS.GRATITUDE_MAX),
        promptQuestion: cleanStr(j.promptQuestion, CADENCE_LIMITS.PROMPT_Q_MAX),
        promptAnswer: cleanStr(j.promptAnswer, CADENCE_LIMITS.PROMPT_A_MAX),
        tags: cleanTags(j.tags),
        pinned: Boolean(j.pinned),
        aimId: j.aimId ? j.aimId.slice(0, 128) : null,
        milestoneId: j.milestoneId ? j.milestoneId.slice(0, 128) : null,
        taskId: j.taskId ? j.taskId.slice(0, 128) : null,
        subtaskId: j.subtaskId ? j.subtaskId.slice(0, CADENCE_LIMITS.SUBTASK_ID_MAX) : null,
        progressPercent:
          typeof j.progressPercent === 'number' && Number.isFinite(j.progressPercent)
            ? Math.max(0, Math.min(100, Math.round(j.progressPercent)))
            : null,
        updatedAt: serverTimestamp(),
      });
    } else {
      const journalData: Record<string, unknown> = {
        userId,
        dayKey: j.dayKey,
        title: cleanStr(j.title, CADENCE_LIMITS.TITLE_MAX),
        content: cleanStr(j.content, CADENCE_LIMITS.JOURNAL_CONTENT_MAX),
        mood: j.mood,
        energyLevel: j.energyLevel,
        gratitude: cleanStr(j.gratitude, CADENCE_LIMITS.GRATITUDE_MAX),
        promptQuestion: cleanStr(j.promptQuestion, CADENCE_LIMITS.PROMPT_Q_MAX),
        promptAnswer: cleanStr(j.promptAnswer, CADENCE_LIMITS.PROMPT_A_MAX),
        tags: cleanTags(j.tags),
        pinned: Boolean(j.pinned),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (j.mood === 'OTHER' && j.customMood) {
        const cleanMood = cleanStr(j.customMood, CADENCE_LIMITS.CUSTOM_MOOD_MAX);
        if (cleanMood) journalData.customMood = cleanMood;
      }
      if (j.aimId) journalData.aimId = j.aimId.slice(0, 128);
      if (j.milestoneId) journalData.milestoneId = j.milestoneId.slice(0, 128);
      if (j.taskId) journalData.taskId = j.taskId.slice(0, 128);
      if (j.subtaskId) {
        journalData.subtaskId = j.subtaskId.slice(0, CADENCE_LIMITS.SUBTASK_ID_MAX);
      }
      if (typeof j.progressPercent === 'number' && Number.isFinite(j.progressPercent)) {
        journalData.progressPercent = Math.max(0, Math.min(100, Math.round(j.progressPercent)));
      }
      batch.set(ref, journalData);
    }
    opCount += 1;
    totalMutations += 1;
    await flushIfNeeded();
  }

  for (const id of Object.keys(merged.deletedJournalIds)) {
    if (existingJournalMap.has(id)) {
      batch.delete(doc(db, 'users', userId, 'journalEntries', id));
      opCount += 1;
      totalMutations += 1;
      await flushIfNeeded();
    }
  }

  for (const a of merged.aims ?? []) {
    const existing = existingAimMap.get(a.id);
    const localUpdated = existing?.updatedAt?.toDate().getTime() ?? 0;
    if (existing && a.updatedAtMillis <= localUpdated) continue;

    const aimHorizonYears =
      a.horizon === 'YEARS'
        ? Math.max(
            CADENCE_LIMITS.AIM_YEARS_MIN,
            Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, Math.round(a.horizonYears ?? 5)),
          )
        : null;

    const ref = doc(db, 'users', userId, 'aims', a.id);
    if (existing) {
      batch.update(ref, {
        title: cleanStr(a.title, CADENCE_LIMITS.TITLE_MAX),
        description: cleanStr(a.description, CADENCE_LIMITS.AIM_DESC_MAX),
        category: cleanCategory(a.category),
        priority: a.priority,
        horizon: a.horizon,
        horizonYears: aimHorizonYears,
        targetDateKey:
          a.targetDateKey && /^\d{4}-\d{2}-\d{2}$/.test(a.targetDateKey)
            ? a.targetDateKey
            : null,
        status: a.status,
        achievedAtMillis: a.status === 'ACHIEVED' ? (a.achievedAtMillis ?? Date.now()) : null,
        milestones: cleanMilestones(a.milestones),
        updatedAt: serverTimestamp(),
      });
    } else {
      const data: Record<string, unknown> = {
        userId,
        title: cleanStr(a.title, CADENCE_LIMITS.TITLE_MAX),
        description: cleanStr(a.description, CADENCE_LIMITS.AIM_DESC_MAX),
        category: cleanCategory(a.category),
        priority: a.priority,
        horizon: a.horizon,
        status: a.status,
        milestones: cleanMilestones(a.milestones),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (aimHorizonYears !== null) {
        data.horizonYears = aimHorizonYears;
      }
      if (a.targetDateKey && /^\d{4}-\d{2}-\d{2}$/.test(a.targetDateKey)) {
        data.targetDateKey = a.targetDateKey;
      }
      if (a.status === 'ACHIEVED' && a.achievedAtMillis != null) {
        data.achievedAtMillis = a.achievedAtMillis;
      }
      batch.set(ref, data);
    }
    opCount += 1;
    totalMutations += 1;
    await flushIfNeeded();
  }

  for (const id of Object.keys(merged.deletedAimIds ?? {})) {
    if (existingAimMap.has(id)) {
      batch.delete(doc(db, 'users', userId, 'aims', id));
      opCount += 1;
      totalMutations += 1;
      await flushIfNeeded();
    }
  }

  for (const l of merged.ledgerEntries ?? []) {
    const existing = existingLedgerMap.get(l.id);
    const localUpdated = existing?.updatedAt?.toDate().getTime() ?? 0;
    if (existing && l.updatedAtMillis <= localUpdated) continue;

    const ref = doc(db, 'users', userId, 'ledgerEntries', l.id);
    const data = buildLedgerFirestorePayload(l, existing ? undefined : userId);
    if (existing) {
      batch.update(ref, {
        ...data,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    opCount += 1;
    totalMutations += 1;
    await flushIfNeeded();
  }

  for (const id of Object.keys(merged.deletedLedgerIds ?? {})) {
    if (existingLedgerMap.has(id)) {
      batch.delete(doc(db, 'users', userId, 'ledgerEntries', id));
      opCount += 1;
      totalMutations += 1;
      await flushIfNeeded();
    }
  }

  const mergedMotivations = (merged.motivations ?? []).slice(0, CADENCE_LIMITS.MOTIVATIONS_MAX);
  const keptMotivationIds = new Set(mergedMotivations.map((m) => m.id));
  for (const m of mergedMotivations) {
    const existing = existingMotivationMap.get(m.id);
    const localUpdated = existing?.updatedAt?.toDate().getTime() ?? 0;
    if (existing && m.updatedAtMillis <= localUpdated) continue;

    const ref = doc(db, 'users', userId, 'motivations', m.id);
    const data = buildMotivationFirestorePayload(m, existing ? undefined : userId);
    if (existing) {
      batch.update(ref, {
        ...data,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(ref, {
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    opCount += 1;
    totalMutations += 1;
    await flushIfNeeded();
  }

  for (const id of Object.keys(merged.deletedMotivationIds ?? {})) {
    if (existingMotivationMap.has(id)) {
      batch.delete(doc(db, 'users', userId, 'motivations', id));
      opCount += 1;
      totalMutations += 1;
      await flushIfNeeded();
    }
  }

  // Also prune any local motivations dropped by the deterministic max-3 cap when remote pushed motivations
  if (merged.motivations !== undefined && mergedMotivations.length > 0) {
    for (const m of currentMotivations) {
      if (!keptMotivationIds.has(m.id) && !(merged.deletedMotivationIds ?? {})[m.id]) {
        batch.delete(doc(db, 'users', userId, 'motivations', m.id));
        opCount += 1;
        totalMutations += 1;
        await flushIfNeeded();
      }
    }
  }

  if (opCount > 0) {
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${userId}`);
    }
  }

  return totalMutations;
}
