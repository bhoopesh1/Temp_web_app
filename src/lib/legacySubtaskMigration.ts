import {
  CADENCE_LIMITS,
  type DailyTaskLogEntry,
  type JournalEntryItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import {
  makeSubtaskChildKey,
  resolveEffectiveTaskPriority,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
} from './cadenceLogic';

export interface LegacySubtaskMigrationPlan {
  newTasks: TaskItem[];
  parentTaskIdsToClear: string[];
  journalUpdates: Array<{ entryId: string; taskId: string; subtaskId: null }>;
  blockUpdates: Array<{ blockId: string; linkedTaskId: string; linkedSubtaskId: null }>;
  subtaskIdToNewTaskId: Map<string, string>;
  convertedCount: number;
}

function sanitizeIdPart(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').replace(/_+/g, '_');
  return cleaned || 'x';
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Deterministic, Firestore-valid document ID (^[a-zA-Z0-9_-]{1,128}$)
 * so re-running migration after a refresh or LAN sync never duplicates tasks.
 */
export function makeMigratedTaskId(
  parentTaskId: string,
  subtaskId: string,
  childId?: string,
): string {
  const p = sanitizeIdPart(parentTaskId);
  const s = sanitizeIdPart(subtaskId);
  const c = childId ? sanitizeIdPart(childId) : '';
  const rawKey = childId ? `${parentTaskId}::${subtaskId}::${childId}` : `${parentTaskId}::${subtaskId}`;
  const candidate = childId ? `mig_${p}_${s}_${c}` : `mig_${p}_${s}`;
  if (candidate.length <= 128) return candidate;
  const hash = fnv1aHex(rawKey);
  const prefix = `mig_${p.slice(0, 36)}_${s.slice(0, 36)}${c ? `_${c.slice(0, 32)}` : ''}_${hash}`;
  return prefix.slice(0, 128);
}

function normalizeTitle(raw: string | undefined, fallback: string): string {
  const clean = (raw ?? '').trim().slice(0, CADENCE_LIMITS.TITLE_MAX);
  return clean || fallback;
}

function normalizeNotes(raw: string | undefined): string {
  return (raw ?? '').trim().slice(0, CADENCE_LIMITS.NOTES_MAX);
}

function normalizeCategory(raw: string | undefined): string {
  const clean = (raw ?? '').trim().slice(0, CADENCE_LIMITS.CATEGORY_MAX);
  return clean || 'General';
}

function normalizePriority(raw: TaskPriority | undefined, fallback: TaskPriority): TaskPriority {
  if (raw === 'HIGH' || raw === 'MEDIUM' || raw === 'LOW') return raw;
  return fallback;
}

function buildDailyLogsForLegacySubtask(
  parentTask: TaskItem,
  subtaskId: string,
): DailyTaskLogEntry[] {
  const logs = parentTask.dailyLogs ?? [];
  const out: DailyTaskLogEntry[] = [];
  for (const log of logs) {
    if ((log.completedSubtaskIds ?? []).includes(subtaskId)) {
      out.push({
        dayKey: log.dayKey,
        note: '',
        completed: true,
        updatedAtMillis: log.updatedAtMillis ?? Date.now(),
      });
    }
  }
  return out;
}

function buildDailyLogsForLegacyChild(
  parentTask: TaskItem,
  subtaskId: string,
  childId: string,
): DailyTaskLogEntry[] {
  const logs = parentTask.dailyLogs ?? [];
  const childKey = makeSubtaskChildKey(subtaskId, childId);
  const out: DailyTaskLogEntry[] = [];
  for (const log of logs) {
    if ((log.completedChildKeys ?? []).includes(childKey)) {
      out.push({
        dayKey: log.dayKey,
        note: '',
        completed: true,
        updatedAtMillis: log.updatedAtMillis ?? Date.now(),
      });
    }
  }
  return out;
}

/**
 * Inspects every task in the workspace and builds an idempotent migration plan
 * that promotes legacy embedded `subtasks[]` and `children[]` (sub-steps) into
 * real, infinitely nestable `TaskItem` records linked via `parentTaskId`.
 */
export function buildLegacySubtaskMigrationPlan(
  tasks: TaskItem[],
  journalEntries: JournalEntryItem[],
  blocks: TimeBlockItem[],
  userId: string,
  nowMillis: number = Date.now(),
): LegacySubtaskMigrationPlan {
  const existingIds = new Set(tasks.map((t) => t.id));
  const plannedIds = new Set<string>();
  const newTasks: TaskItem[] = [];
  const parentTaskIdsToClear: string[] = [];
  const subtaskIdToNewTaskId = new Map<string, string>();
  let seq = 0;

  for (const parent of tasks) {
    const legacySubtasks = parent.subtasks ?? [];
    if (legacySubtasks.length === 0) continue;

    parentTaskIdsToClear.push(parent.id);
    const parentPriority = resolveEffectiveTaskPriority(parent);
    const isDailyParent = parent.taskType === 'GENERAL';
    const baseCreatedMs =
      parent.localCreatedAtMillis != null && Number.isFinite(parent.localCreatedAtMillis)
        ? parent.localCreatedAtMillis
        : nowMillis;

    for (const sub of legacySubtasks) {
      if (!sub || !sub.id) continue;
      const newSubTaskId = makeMigratedTaskId(parent.id, sub.id);
      subtaskIdToNewTaskId.set(`${parent.id}::${sub.id}`, newSubTaskId);

      const subPriority = normalizePriority(
        resolveSubtaskPriority(sub, { priority: parentPriority }),
        parentPriority,
      );
      const subCategory = normalizeCategory(
        resolveSubtaskCategory(sub, { category: parent.category }),
      );

      if (!existingIds.has(newSubTaskId) && !plannedIds.has(newSubTaskId)) {
        plannedIds.add(newSubTaskId);
        const createdMs = baseCreatedMs + ++seq;
        const startHr = Math.max(
          0,
          Math.min(23, Math.round(sub.dailyReminderRandomStartHour ?? 9)),
        );
        const endHr = Math.max(
          startHr,
          Math.min(23, Math.round(sub.dailyReminderRandomEndHour ?? 21)),
        );

        const promotedSub: TaskItem = {
          id: newSubTaskId,
          userId: parent.userId || userId,
          title: normalizeTitle(sub.title, 'Subtask'),
          notes: normalizeNotes(sub.notes),
          priority: subPriority,
          category: subCategory,
          aimId: parent.aimId ?? null,
          milestoneId: parent.milestoneId ?? null,
          aimOnly: Boolean(parent.aimOnly),
          manualActive: false,
          parentTaskId: parent.id,
          dueAtMillis:
            sub.dueAtMillis != null && Number.isFinite(sub.dueAtMillis) && sub.dueAtMillis >= 0
              ? Math.round(sub.dueAtMillis)
              : null,
          reminderEnabled: Boolean(sub.reminderEnabled),
          completed: Boolean(sub.completed),
          completedAtMillis:
            sub.completed && sub.completedAtMillis != null && sub.completedAtMillis >= 0
              ? Math.round(sub.completedAtMillis)
              : sub.completed
                ? nowMillis
                : null,
          taskType: isDailyParent ? 'GENERAL' : 'STANDARD',
          priorityBySubtasks: false,
          dailyLogs: isDailyParent ? buildDailyLogsForLegacySubtask(parent, sub.id) : [],
          subtasks: [],
          createdAt: null,
          updatedAt: null,
          localCreatedAtMillis: createdMs,
          localUpdatedAtMillis: nowMillis,
        };

        if (sub.dailyReminderEnabled !== undefined) {
          promotedSub.dailyReminderEnabled = Boolean(sub.dailyReminderEnabled);
          promotedSub.dailyReminderHour = Math.max(
            0,
            Math.min(23, Math.round(sub.dailyReminderHour ?? 9)),
          );
          promotedSub.dailyReminderMinute = Math.max(
            0,
            Math.min(59, Math.round(sub.dailyReminderMinute ?? 0)),
          );
        }
        if (sub.dailyReminderRandomEnabled !== undefined) {
          promotedSub.dailyReminderRandomEnabled = Boolean(sub.dailyReminderRandomEnabled);
          promotedSub.dailyReminderRandomCount = Math.max(
            1,
            Math.min(6, Math.round(sub.dailyReminderRandomCount ?? 2)),
          );
          promotedSub.dailyReminderRandomStartHour = startHr;
          promotedSub.dailyReminderRandomEndHour = endHr;
        }

        newTasks.push(promotedSub);
      }

      // Promote every legacy child ("sub-step") under the newly promoted subtask task
      const legacyChildren = sub.children ?? [];
      for (const ch of legacyChildren) {
        if (!ch || !ch.id) continue;
        const newChildTaskId = makeMigratedTaskId(parent.id, sub.id, ch.id);
        if (existingIds.has(newChildTaskId) || plannedIds.has(newChildTaskId)) continue;
        plannedIds.add(newChildTaskId);
        const createdMs = baseCreatedMs + ++seq;

        newTasks.push({
          id: newChildTaskId,
          userId: parent.userId || userId,
          title: normalizeTitle(ch.title, 'Subtask'),
          notes: normalizeNotes(ch.notes),
          priority: normalizePriority(ch.priority, subPriority),
          category: normalizeCategory(ch.category || subCategory),
          aimId: parent.aimId ?? null,
          milestoneId: parent.milestoneId ?? null,
          aimOnly: Boolean(parent.aimOnly),
          manualActive: false,
          parentTaskId: newSubTaskId,
          dueAtMillis:
            ch.dueAtMillis != null && Number.isFinite(ch.dueAtMillis) && ch.dueAtMillis >= 0
              ? Math.round(ch.dueAtMillis)
              : null,
          reminderEnabled: false,
          completed: Boolean(ch.completed),
          completedAtMillis:
            ch.completed && ch.completedAtMillis != null && ch.completedAtMillis >= 0
              ? Math.round(ch.completedAtMillis)
              : ch.completed
                ? nowMillis
                : null,
          taskType: isDailyParent ? 'GENERAL' : 'STANDARD',
          priorityBySubtasks: false,
          dailyLogs: isDailyParent ? buildDailyLogsForLegacyChild(parent, sub.id, ch.id) : [],
          subtasks: [],
          createdAt: null,
          updatedAt: null,
          localCreatedAtMillis: createdMs,
          localUpdatedAtMillis: nowMillis,
        });
      }
    }
  }

  const journalUpdates: LegacySubtaskMigrationPlan['journalUpdates'] = [];
  if (subtaskIdToNewTaskId.size > 0) {
    for (const entry of journalEntries) {
      if (!entry.taskId || !entry.subtaskId) continue;
      const mapped = subtaskIdToNewTaskId.get(`${entry.taskId}::${entry.subtaskId}`);
      if (mapped) {
        journalUpdates.push({
          entryId: entry.id,
          taskId: mapped,
          subtaskId: null,
        });
      }
    }
  }

  const blockUpdates: LegacySubtaskMigrationPlan['blockUpdates'] = [];
  if (subtaskIdToNewTaskId.size > 0) {
    for (const block of blocks) {
      if (!block.linkedTaskId || !block.linkedSubtaskId) continue;
      const mapped = subtaskIdToNewTaskId.get(`${block.linkedTaskId}::${block.linkedSubtaskId}`);
      if (mapped) {
        blockUpdates.push({
          blockId: block.id,
          linkedTaskId: mapped,
          linkedSubtaskId: null,
        });
      }
    }
  }

  return {
    newTasks,
    parentTaskIdsToClear,
    journalUpdates,
    blockUpdates,
    subtaskIdToNewTaskId,
    convertedCount: newTasks.length,
  };
}
