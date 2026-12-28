import type { JournalEntryItem, TaskItem, TimeBlockItem } from '../types/cadence';

export type ReparentTarget =
  | {
      kind: 'ROOT_TASK';
      aimId: null;
      milestoneId: null;
      parentTaskId: null;
    }
  | {
      kind: 'ROOT_AIM';
      aimId: string;
      milestoneId: null;
      parentTaskId: null;
    }
  | {
      kind: 'ROOT_MILESTONE';
      aimId: string;
      milestoneId: string;
      parentTaskId: null;
    }
  | {
      kind: 'CHILD_TASK';
      aimId: string | null;
      milestoneId: string | null;
      parentTaskId: string;
    };

export interface ReparentTaskUpdate {
  taskId: string;
  aimId: string | null;
  milestoneId: string | null;
  parentTaskId: string | null;
  reopen?: boolean;
}

export interface ReparentJournalUpdate {
  entryId: string;
  aimId: string | null;
  milestoneId: string | null;
}

export interface ReparentBlockUpdate {
  blockId: string;
  aimId: string | null;
}

export interface ReparentPlan {
  valid: boolean;
  isSameLocation: boolean;
  errorMessage: string | null;
  taskUpdates: ReparentTaskUpdate[];
  journalUpdates: ReparentJournalUpdate[];
  blockUpdates: ReparentBlockUpdate[];
  descendantCount: number;
  reopenedAncestorCount: number;
}

export interface TaskTreeProgress {
  directDone: number;
  directTotal: number;
  subtreeDone: number;
  subtreeTotal: number;
  hasIncompleteChildren: boolean;
  hasIncompleteLegacySubtasks: boolean;
  hasIncompleteAny: boolean;
}

function getTaskCreatedMs(task: TaskItem): number {
  if (task.localCreatedAtMillis != null && Number.isFinite(task.localCreatedAtMillis)) {
    return task.localCreatedAtMillis;
  }
  const ts = task.createdAt as { toMillis?: () => number } | null | undefined;
  if (ts && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  return 0;
}

export function buildTaskByIdMap(tasks: TaskItem[]): Map<string, TaskItem> {
  const map = new Map<string, TaskItem>();
  for (const t of tasks) {
    map.set(t.id, t);
  }
  return map;
}

export function buildChildrenMap(tasks: TaskItem[]): Map<string, TaskItem[]> {
  const map = new Map<string, TaskItem[]>();
  for (const task of tasks) {
    const parentId = task.parentTaskId ?? null;
    if (!parentId || parentId === task.id) continue;
    const list = map.get(parentId);
    if (list) {
      list.push(task);
    } else {
      map.set(parentId, [task]);
    }
  }
  for (const list of map.values()) {
    list.sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      const aHasOrder = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder);
      const bHasOrder = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder);
      if (aHasOrder || bHasOrder) {
        const ao = aHasOrder ? (a.sortOrder as number) : Number.MAX_SAFE_INTEGER;
        const bo = bHasOrder ? (b.sortOrder as number) : Number.MAX_SAFE_INTEGER;
        if (ao !== bo) return ao - bo;
      }
      const diff = getTaskCreatedMs(a) - getTaskCreatedMs(b);
      if (diff !== 0) return diff;
      return a.title.localeCompare(b.title);
    });
  }
  return map;
}

/**
 * Cycle-safe BFS returning every descendant task ID (excludes `taskId` itself).
 */
export function collectDescendantIds(
  taskId: string,
  childrenMap: Map<string, TaskItem[]>,
): string[] {
  const visited = new Set<string>([taskId]);
  const result: string[] = [];
  const queue: string[] = [taskId];

  while (queue.length > 0) {
    const currentId = queue.shift()!;
    const children = childrenMap.get(currentId);
    if (!children) continue;
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      result.push(child.id);
      queue.push(child.id);
    }
  }
  return result;
}

/**
 * Cycle-safe ancestor chain from immediate parent up to root.
 */
export function getAncestorIds(
  task: TaskItem,
  taskById: Map<string, TaskItem>,
): string[] {
  const visited = new Set<string>([task.id]);
  const ancestors: string[] = [];
  let cursor = task.parentTaskId ?? null;

  while (cursor && !visited.has(cursor)) {
    visited.add(cursor);
    const parent = taskById.get(cursor);
    if (!parent) break;
    ancestors.push(parent.id);
    cursor = parent.parentTaskId ?? null;
  }
  return ancestors;
}

/**
 * Cycle-safe nesting depth (0 for top-level tasks).
 */
export function computeTaskDepth(
  task: TaskItem,
  taskById: Map<string, TaskItem>,
): number {
  return getAncestorIds(task, taskById).length;
}

/**
 * Cycle-safe progress rollup across direct children, full subtree, and legacy embedded subtasks.
 */
export function getTaskTreeProgress(
  task: TaskItem,
  childrenMap: Map<string, TaskItem[]>,
): TaskTreeProgress {
  const directChildren = childrenMap.get(task.id) ?? [];
  const directTotal = directChildren.length;
  const directDone = directChildren.filter((c) => c.completed).length;

  let subtreeTotal = 0;
  let subtreeDone = 0;
  let hasIncompleteChildren = false;

  const visited = new Set<string>([task.id]);
  const stack: TaskItem[] = [...directChildren];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (visited.has(node.id)) continue;
    visited.add(node.id);
    subtreeTotal += 1;
    if (node.completed) {
      subtreeDone += 1;
    } else {
      hasIncompleteChildren = true;
    }
    const legacySubs = node.subtasks ?? [];
    for (const s of legacySubs) {
      if (!s.completed) hasIncompleteChildren = true;
    }
    const next = childrenMap.get(node.id);
    if (next) {
      for (const ch of next) {
        if (!visited.has(ch.id)) stack.push(ch);
      }
    }
  }

  const hasIncompleteLegacySubtasks = (task.subtasks ?? []).some((s) => !s.completed);
  return {
    directDone,
    directTotal,
    subtreeDone,
    subtreeTotal,
    hasIncompleteChildren,
    hasIncompleteLegacySubtasks,
    hasIncompleteAny: hasIncompleteChildren || hasIncompleteLegacySubtasks,
  };
}

/**
 * Checks whether moving `sourceTask` to `target` is valid and builds an atomic,
 * zero-flattening reparent plan that preserves every property, child subtree,
 * journal entry link, and time block link.
 */
export function buildReparentPlan(
  sourceTask: TaskItem,
  target: ReparentTarget,
  allTasks: TaskItem[],
  allJournalEntries: JournalEntryItem[],
  allBlocks: TimeBlockItem[],
): ReparentPlan {
  const taskById = buildTaskByIdMap(allTasks);
  const childrenMap = buildChildrenMap(allTasks);
  const descendantIds = collectDescendantIds(sourceTask.id, childrenMap);
  const descendantSet = new Set(descendantIds);

  const curAimId = sourceTask.aimId ?? null;
  const curMilestoneId = sourceTask.milestoneId ?? null;
  const curParentId = sourceTask.parentTaskId ?? null;

  const nextAimId = target.aimId ?? null;
  const nextMilestoneId = target.aimId ? (target.milestoneId ?? null) : null;
  const nextParentId = target.kind === 'CHILD_TASK' ? target.parentTaskId : null;

  if (target.kind === 'CHILD_TASK') {
    if (target.parentTaskId === sourceTask.id || descendantSet.has(target.parentTaskId)) {
      return {
        valid: false,
        isSameLocation: false,
        errorMessage: 'A task cannot be moved inside itself or one of its own subtasks.',
        taskUpdates: [],
        journalUpdates: [],
        blockUpdates: [],
        descendantCount: descendantIds.length,
        reopenedAncestorCount: 0,
      };
    }
    if (!taskById.has(target.parentTaskId)) {
      return {
        valid: false,
        isSameLocation: false,
        errorMessage: 'Selected parent task is no longer available.',
        taskUpdates: [],
        journalUpdates: [],
        blockUpdates: [],
        descendantCount: descendantIds.length,
        reopenedAncestorCount: 0,
      };
    }
  }

  const isSameLocation =
    curAimId === nextAimId &&
    curMilestoneId === nextMilestoneId &&
    curParentId === nextParentId;

  if (isSameLocation) {
    return {
      valid: false,
      isSameLocation: true,
      errorMessage: 'This task is already in that location.',
      taskUpdates: [],
      journalUpdates: [],
      blockUpdates: [],
      descendantCount: descendantIds.length,
      reopenedAncestorCount: 0,
    };
  }

  const subtreeIds = [sourceTask.id, ...descendantIds];
  const subtreeSet = new Set(subtreeIds);

  let subtreeHasIncomplete = !sourceTask.completed || (sourceTask.subtasks ?? []).some((s) => !s.completed);
  if (!subtreeHasIncomplete) {
    for (const id of descendantIds) {
      const desc = taskById.get(id);
      if (!desc) continue;
      if (!desc.completed || (desc.subtasks ?? []).some((s) => !s.completed)) {
        subtreeHasIncomplete = true;
        break;
      }
    }
  }

  const taskUpdates: ReparentTaskUpdate[] = [
    {
      taskId: sourceTask.id,
      aimId: nextAimId,
      milestoneId: nextMilestoneId,
      parentTaskId: nextParentId,
    },
  ];

  const changedAimOrMilestoneIds = new Set<string>();
  const changedAimIds = new Set<string>();

  if (curAimId !== nextAimId || curMilestoneId !== nextMilestoneId) {
    changedAimOrMilestoneIds.add(sourceTask.id);
  }
  if (curAimId !== nextAimId) {
    changedAimIds.add(sourceTask.id);
  }

  for (const descId of descendantIds) {
    const desc = taskById.get(descId);
    if (!desc) continue;
    const descAimId = desc.aimId ?? null;
    const descMsId = desc.milestoneId ?? null;
    if (descAimId !== nextAimId || descMsId !== nextMilestoneId) {
      taskUpdates.push({
        taskId: desc.id,
        aimId: nextAimId,
        milestoneId: nextMilestoneId,
        parentTaskId: desc.parentTaskId ?? null,
      });
      changedAimOrMilestoneIds.add(desc.id);
      if (descAimId !== nextAimId) {
        changedAimIds.add(desc.id);
      }
    }
  }

  let reopenedAncestorCount = 0;
  if (target.kind === 'CHILD_TASK' && subtreeHasIncomplete) {
    const targetParent = taskById.get(target.parentTaskId);
    if (targetParent) {
      const ancestorChain = [targetParent.id, ...getAncestorIds(targetParent, taskById)];
      for (const ancId of ancestorChain) {
        const anc = taskById.get(ancId);
        if (!anc || !anc.completed || subtreeSet.has(anc.id)) continue;
        taskUpdates.push({
          taskId: anc.id,
          aimId: anc.aimId ?? null,
          milestoneId: anc.milestoneId ?? null,
          parentTaskId: anc.parentTaskId ?? null,
          reopen: true,
        });
        reopenedAncestorCount += 1;
      }
    }
  }

  const journalUpdates: ReparentJournalUpdate[] = [];
  if (changedAimOrMilestoneIds.size > 0) {
    for (const j of allJournalEntries) {
      if (!j.taskId || !changedAimOrMilestoneIds.has(j.taskId)) continue;
      if ((j.aimId ?? null) === nextAimId && (j.milestoneId ?? null) === nextMilestoneId) continue;
      journalUpdates.push({
        entryId: j.id,
        aimId: nextAimId,
        milestoneId: nextMilestoneId,
      });
    }
  }

  const blockUpdates: ReparentBlockUpdate[] = [];
  if (changedAimIds.size > 0) {
    for (const b of allBlocks) {
      if (!b.linkedTaskId || !changedAimIds.has(b.linkedTaskId)) continue;
      if ((b.aimId ?? null) === nextAimId) continue;
      blockUpdates.push({
        blockId: b.id,
        aimId: nextAimId,
      });
    }
  }

  return {
    valid: true,
    isSameLocation: false,
    errorMessage: null,
    taskUpdates,
    journalUpdates,
    blockUpdates,
    descendantCount: descendantIds.length,
    reopenedAncestorCount,
  };
}
