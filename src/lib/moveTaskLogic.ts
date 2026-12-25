import {
  CADENCE_LIMITS,
  type JournalEntryItem,
  type SubtaskChildItem,
  type SubtaskItem,
  type TaskItem,
  type TimeBlockItem,
} from '../types/cadence';

export type MoveTaskDestination =
  | {
      kind: 'MAIN';
      aimId: string;
      milestoneId: string;
    }
  | {
      kind: 'SUBTASK';
      aimId: string;
      milestoneId: string;
      targetMainTaskId: string;
    }
  | {
      kind: 'SUBSTEP';
      aimId: string;
      milestoneId: string;
      targetMainTaskId: string;
      targetSubtaskId: string;
    };

export interface MoveTaskPreview {
  valid: boolean;
  isSameLocation: boolean;
  slotsNeeded: number;
  currentSlots: number;
  maxSlots: number;
  capacityExceeded: boolean;
  errorMessage: string | null;
  directChildrenCount: number;
  flattenedDeepCount: number;
  journalRelinkCount: number;
  blockRelinkCount: number;
  willReopenTargetTask: boolean;
  willReopenTargetSubtask: boolean;
  hasIncompleteItems: boolean;
}

export interface JournalRelinkUpdate {
  entryId: string;
  aimId: string;
  milestoneId: string;
  taskId: string;
  subtaskId: string | null;
}

export interface BlockRelinkUpdate {
  blockId: string;
  aimId: string;
  linkedTaskId: string;
  linkedSubtaskId: string | null;
}

export interface MoveTaskExecutionPlan {
  preview: MoveTaskPreview;
  updatedTargetTask: TaskItem;
  deletedSourceTaskId: string | null;
  journalUpdates: JournalRelinkUpdate[];
  blockUpdates: BlockRelinkUpdate[];
}

function sanitizeId(raw: string | undefined, fallback: string, maxLen: number): string {
  const cleaned = (raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback.slice(0, maxLen);
}

function makeUniqueId(
  preferred: string | undefined,
  existingIds: Set<string>,
  maxLen: number,
  prefix: string,
  nowMillis: number,
): string {
  const base = sanitizeId(preferred, `${prefix}_${nowMillis}`, maxLen);
  if (!existingIds.has(base)) {
    existingIds.add(base);
    return base;
  }
  for (let i = 2; i < 9999; i++) {
    const suffix = `_${i}`;
    const candidate = `${base.slice(0, Math.max(1, maxLen - suffix.length))}${suffix}`;
    if (!existingIds.has(candidate)) {
      existingIds.add(candidate);
      return candidate;
    }
  }
  const fallback = `${prefix}_${nowMillis}_${Math.floor(Math.random() * 10000)}`.slice(0, maxLen);
  existingIds.add(fallback);
  return fallback;
}

function countFlattenedFromSourceAsSubtask(sourceTask: TaskItem): {
  directChildrenCount: number;
  flattenedDeepCount: number;
  totalChildItems: number;
} {
  const sourceSubs = sourceTask.subtasks ?? [];
  let flattenedDeepCount = 0;
  for (const sub of sourceSubs) {
    flattenedDeepCount += (sub.children ?? []).length;
  }
  return {
    directChildrenCount: sourceSubs.length,
    flattenedDeepCount,
    totalChildItems: sourceSubs.length + flattenedDeepCount,
  };
}

function countFlattenedFromSourceAsSubstep(sourceTask: TaskItem): {
  directChildrenCount: number;
  flattenedDeepCount: number;
  totalNewSubsteps: number;
} {
  const sourceSubs = sourceTask.subtasks ?? [];
  let flattenedDeepCount = 0;
  for (const sub of sourceSubs) {
    flattenedDeepCount += (sub.children ?? []).length;
  }
  return {
    directChildrenCount: sourceSubs.length,
    flattenedDeepCount,
    // The source task itself becomes 1 sub-step, plus all its subtasks and deepest sub-steps.
    totalNewSubsteps: 1 + sourceSubs.length + flattenedDeepCount,
  };
}

function sourceHasIncompleteItems(sourceTask: TaskItem): boolean {
  if (!sourceTask.completed) return true;
  for (const sub of sourceTask.subtasks ?? []) {
    if (!sub.completed) return true;
    for (const ch of sub.children ?? []) {
      if (!ch.completed) return true;
    }
  }
  return false;
}

function toChildItem(
  raw: {
    id?: string;
    title: string;
    completed: boolean;
    notes?: string;
    priority?: TaskItem['priority'];
    category?: string;
    dueAtMillis?: number | null;
    completedAtMillis?: number | null;
  },
  existingIds: Set<string>,
  nowMillis: number,
  prefix: string,
): SubtaskChildItem {
  const item: SubtaskChildItem = {
    id: makeUniqueId(raw.id, existingIds, CADENCE_LIMITS.SUBTASK_ID_MAX, prefix, nowMillis),
    title: raw.title.trim().slice(0, CADENCE_LIMITS.SUBTASK_TITLE_MAX) || 'Untitled step',
    completed: Boolean(raw.completed),
  };
  const cleanNotes = (raw.notes ?? '').trim().slice(0, CADENCE_LIMITS.SUBTASK_CHILD_NOTES_MAX);
  if (cleanNotes) item.notes = cleanNotes;
  if (raw.priority === 'HIGH' || raw.priority === 'MEDIUM' || raw.priority === 'LOW') {
    item.priority = raw.priority;
  }
  const cleanCat = (raw.category ?? '').trim().slice(0, CADENCE_LIMITS.CATEGORY_MAX);
  if (cleanCat) item.category = cleanCat;
  if (raw.dueAtMillis != null && Number.isFinite(raw.dueAtMillis) && raw.dueAtMillis >= 0) {
    item.dueAtMillis = Math.round(raw.dueAtMillis);
  }
  if (item.completed) {
    item.completedAtMillis =
      raw.completedAtMillis != null && Number.isFinite(raw.completedAtMillis) && raw.completedAtMillis >= 0
        ? Math.round(raw.completedAtMillis)
        : nowMillis;
  }
  return item;
}

export function computeMoveTaskPreview(
  sourceTask: TaskItem,
  destination: MoveTaskDestination,
  allTasks: TaskItem[],
  allJournalEntries: JournalEntryItem[],
  allBlocks: TimeBlockItem[],
): MoveTaskPreview {
  const matchingJournals = allJournalEntries.filter((j) => j.taskId === sourceTask.id);
  const matchingBlocks = allBlocks.filter((b) => b.linkedTaskId === sourceTask.id);
  const hasIncompleteItems = sourceHasIncompleteItems(sourceTask);

  if (destination.kind === 'MAIN') {
    const isSameLocation =
      sourceTask.aimId === destination.aimId &&
      (sourceTask.milestoneId ?? null) === destination.milestoneId;
    const journalRelinkCount = matchingJournals.filter(
      (j) =>
        (j.aimId ?? null) !== destination.aimId ||
        (j.milestoneId ?? null) !== destination.milestoneId,
    ).length;
    const blockRelinkCount = matchingBlocks.filter(
      (b) => (b.aimId ?? null) !== destination.aimId,
    ).length;

    return {
      valid: !isSameLocation,
      isSameLocation,
      slotsNeeded: 0,
      currentSlots: 0,
      maxSlots: 0,
      capacityExceeded: false,
      errorMessage: isSameLocation ? 'This task is already a main task in this milestone.' : null,
      directChildrenCount: (sourceTask.subtasks ?? []).length,
      flattenedDeepCount: 0,
      journalRelinkCount,
      blockRelinkCount,
      willReopenTargetTask: false,
      willReopenTargetSubtask: false,
      hasIncompleteItems,
    };
  }

  const targetMainTask = allTasks.find((t) => t.id === destination.targetMainTaskId);
  if (!targetMainTask || targetMainTask.id === sourceTask.id) {
    return {
      valid: false,
      isSameLocation: false,
      slotsNeeded: 0,
      currentSlots: 0,
      maxSlots: 0,
      capacityExceeded: false,
      errorMessage: 'Selected main task is no longer available.',
      directChildrenCount: 0,
      flattenedDeepCount: 0,
      journalRelinkCount: 0,
      blockRelinkCount: 0,
      willReopenTargetTask: false,
      willReopenTargetSubtask: false,
      hasIncompleteItems,
    };
  }

  if (destination.kind === 'SUBTASK') {
    const existingSubs = targetMainTask.subtasks ?? [];
    const counts = countFlattenedFromSourceAsSubtask(sourceTask);
    const subLimitExceeded = existingSubs.length + 1 > CADENCE_LIMITS.SUBTASKS_MAX;
    const childLimitExceeded = counts.totalChildItems > CADENCE_LIMITS.SUBTASK_CHILDREN_MAX;
    const capacityExceeded = subLimitExceeded || childLimitExceeded;

    let errorMessage: string | null = null;
    if (subLimitExceeded) {
      errorMessage = `This main task already has ${existingSubs.length}/${CADENCE_LIMITS.SUBTASKS_MAX} subtasks.`;
    } else if (childLimitExceeded) {
      errorMessage = `Moving this task creates ${counts.totalChildItems} sub-steps, exceeding the ${CADENCE_LIMITS.SUBTASK_CHILDREN_MAX}-step limit per subtask.`;
    }

    return {
      valid: !capacityExceeded,
      isSameLocation: false,
      slotsNeeded: 1,
      currentSlots: existingSubs.length,
      maxSlots: CADENCE_LIMITS.SUBTASKS_MAX,
      capacityExceeded,
      errorMessage,
      directChildrenCount: counts.directChildrenCount,
      flattenedDeepCount: counts.flattenedDeepCount,
      journalRelinkCount: matchingJournals.length,
      blockRelinkCount: matchingBlocks.length,
      willReopenTargetTask: targetMainTask.completed && hasIncompleteItems,
      willReopenTargetSubtask: false,
      hasIncompleteItems,
    };
  }

  // SUBSTEP
  const targetSubtask = (targetMainTask.subtasks ?? []).find(
    (s) => s.id === destination.targetSubtaskId,
  );
  if (!targetSubtask) {
    return {
      valid: false,
      isSameLocation: false,
      slotsNeeded: 0,
      currentSlots: 0,
      maxSlots: CADENCE_LIMITS.SUBTASK_CHILDREN_MAX,
      capacityExceeded: false,
      errorMessage: 'Selected subtask is no longer available.',
      directChildrenCount: 0,
      flattenedDeepCount: 0,
      journalRelinkCount: 0,
      blockRelinkCount: 0,
      willReopenTargetTask: false,
      willReopenTargetSubtask: false,
      hasIncompleteItems,
    };
  }

  const existingChildren = targetSubtask.children ?? [];
  const counts = countFlattenedFromSourceAsSubstep(sourceTask);
  const nextCount = existingChildren.length + counts.totalNewSubsteps;
  const capacityExceeded = nextCount > CADENCE_LIMITS.SUBTASK_CHILDREN_MAX;

  return {
    valid: !capacityExceeded,
    isSameLocation: false,
    slotsNeeded: counts.totalNewSubsteps,
    currentSlots: existingChildren.length,
    maxSlots: CADENCE_LIMITS.SUBTASK_CHILDREN_MAX,
    capacityExceeded,
    errorMessage: capacityExceeded
      ? `This subtask has ${existingChildren.length}/${CADENCE_LIMITS.SUBTASK_CHILDREN_MAX} sub-steps and needs ${counts.totalNewSubsteps} ${counts.totalNewSubsteps === 1 ? 'slot' : 'slots'}.`
      : null,
    directChildrenCount: counts.directChildrenCount,
    flattenedDeepCount: counts.flattenedDeepCount,
    journalRelinkCount: matchingJournals.length,
    blockRelinkCount: matchingBlocks.length,
    willReopenTargetTask: targetMainTask.completed && hasIncompleteItems,
    willReopenTargetSubtask: targetSubtask.completed && hasIncompleteItems,
    hasIncompleteItems,
  };
}

export function buildMoveTaskExecutionPlan(
  sourceTask: TaskItem,
  destination: MoveTaskDestination,
  allTasks: TaskItem[],
  allJournalEntries: JournalEntryItem[],
  allBlocks: TimeBlockItem[],
  nowMillis: number = Date.now(),
): MoveTaskExecutionPlan {
  const preview = computeMoveTaskPreview(
    sourceTask,
    destination,
    allTasks,
    allJournalEntries,
    allBlocks,
  );
  if (!preview.valid) {
    throw new Error(preview.errorMessage || 'Cannot move task to the selected destination.');
  }

  const matchingJournals = allJournalEntries.filter((j) => j.taskId === sourceTask.id);
  const matchingBlocks = allBlocks.filter((b) => b.linkedTaskId === sourceTask.id);

  if (destination.kind === 'MAIN') {
    const updatedTargetTask: TaskItem = {
      ...sourceTask,
      aimId: destination.aimId,
      milestoneId: destination.milestoneId,
      localUpdatedAtMillis: nowMillis,
    };

    const journalUpdates: JournalRelinkUpdate[] = matchingJournals
      .filter(
        (j) =>
          (j.aimId ?? null) !== destination.aimId ||
          (j.milestoneId ?? null) !== destination.milestoneId,
      )
      .map((j) => ({
        entryId: j.id,
        aimId: destination.aimId,
        milestoneId: destination.milestoneId,
        taskId: sourceTask.id,
        subtaskId: j.subtaskId ?? null,
      }));

    const blockUpdates: BlockRelinkUpdate[] = matchingBlocks
      .filter((b) => (b.aimId ?? null) !== destination.aimId)
      .map((b) => ({
        blockId: b.id,
        aimId: destination.aimId,
        linkedTaskId: sourceTask.id,
        linkedSubtaskId: b.linkedSubtaskId ?? null,
      }));

    return {
      preview,
      updatedTargetTask,
      deletedSourceTaskId: null,
      journalUpdates,
      blockUpdates,
    };
  }

  const targetMainTask = allTasks.find((t) => t.id === destination.targetMainTaskId)!;
  const existingSubtasks = targetMainTask.subtasks ?? [];

  if (destination.kind === 'SUBTASK') {
    const existingSubIds = new Set(existingSubtasks.map((s) => s.id));
    const newSubtaskId = makeUniqueId(
      sourceTask.id,
      existingSubIds,
      CADENCE_LIMITS.SUBTASK_ID_MAX,
      'sub_mv',
      nowMillis,
    );

    // Flatten source subtasks -> children, and any deepest sub-steps right beneath them.
    const childIds = new Set<string>();
    const children: SubtaskChildItem[] = [];
    for (const sub of sourceTask.subtasks ?? []) {
      children.push(toChildItem(sub, childIds, nowMillis, 'ch_mv'));
      for (const ch of sub.children ?? []) {
        children.push(toChildItem(ch, childIds, nowMillis, 'ch_mv'));
      }
    }

    const newSubtask: SubtaskItem = {
      id: newSubtaskId,
      title: sourceTask.title.trim().slice(0, CADENCE_LIMITS.SUBTASK_TITLE_MAX) || 'Moved task',
      completed: Boolean(sourceTask.completed) && !children.some((c) => !c.completed),
    };
    const cleanNotes = (sourceTask.notes ?? '').trim().slice(0, CADENCE_LIMITS.SUBTASK_NOTES_MAX);
    if (cleanNotes) newSubtask.notes = cleanNotes;
    if (sourceTask.priority === 'HIGH' || sourceTask.priority === 'MEDIUM' || sourceTask.priority === 'LOW') {
      newSubtask.priority = sourceTask.priority;
    }
    const cleanCat = (sourceTask.category ?? '').trim().slice(0, CADENCE_LIMITS.CATEGORY_MAX);
    if (cleanCat) newSubtask.category = cleanCat;
    if (sourceTask.dueAtMillis != null && Number.isFinite(sourceTask.dueAtMillis) && sourceTask.dueAtMillis >= 0) {
      newSubtask.dueAtMillis = Math.round(sourceTask.dueAtMillis);
    }
    if (sourceTask.reminderEnabled !== undefined) {
      newSubtask.reminderEnabled = Boolean(sourceTask.reminderEnabled);
    }
    if (sourceTask.dailyReminderEnabled !== undefined) {
      newSubtask.dailyReminderEnabled = Boolean(sourceTask.dailyReminderEnabled);
      newSubtask.dailyReminderHour = Math.max(0, Math.min(23, Math.round(sourceTask.dailyReminderHour ?? 9)));
      newSubtask.dailyReminderMinute = Math.max(0, Math.min(59, Math.round(sourceTask.dailyReminderMinute ?? 0)));
    }
    if (sourceTask.dailyReminderRandomEnabled !== undefined) {
      const startHr = Math.max(0, Math.min(23, Math.round(sourceTask.dailyReminderRandomStartHour ?? 9)));
      const endHr = Math.max(startHr, Math.min(23, Math.round(sourceTask.dailyReminderRandomEndHour ?? 21)));
      newSubtask.dailyReminderRandomEnabled = Boolean(sourceTask.dailyReminderRandomEnabled);
      newSubtask.dailyReminderRandomCount = Math.max(
        1,
        Math.min(6, Math.round(sourceTask.dailyReminderRandomCount ?? 2)),
      );
      newSubtask.dailyReminderRandomStartHour = startHr;
      newSubtask.dailyReminderRandomEndHour = endHr;
    }
    if (newSubtask.completed) {
      newSubtask.completedAtMillis =
        sourceTask.completedAtMillis != null && Number.isFinite(sourceTask.completedAtMillis) && sourceTask.completedAtMillis >= 0
          ? Math.round(sourceTask.completedAtMillis)
          : nowMillis;
    }
    if (children.length > 0) {
      newSubtask.children = children;
    }

    const shouldReopenTask = targetMainTask.completed && preview.hasIncompleteItems;
    const updatedTargetTask: TaskItem = {
      ...targetMainTask,
      completed: shouldReopenTask ? false : targetMainTask.completed,
      completedAtMillis: shouldReopenTask ? null : (targetMainTask.completedAtMillis ?? null),
      subtasks: [...existingSubtasks, newSubtask],
      localUpdatedAtMillis: nowMillis,
    };

    const journalUpdates: JournalRelinkUpdate[] = matchingJournals.map((j) => ({
      entryId: j.id,
      aimId: destination.aimId,
      milestoneId: destination.milestoneId,
      taskId: targetMainTask.id,
      subtaskId: newSubtask.id,
    }));

    const blockUpdates: BlockRelinkUpdate[] = matchingBlocks.map((b) => ({
      blockId: b.id,
      aimId: destination.aimId,
      linkedTaskId: targetMainTask.id,
      linkedSubtaskId: newSubtask.id,
    }));

    return {
      preview,
      updatedTargetTask,
      deletedSourceTaskId: sourceTask.id,
      journalUpdates,
      blockUpdates,
    };
  }

  // SUBSTEP
  const targetSubtask = existingSubtasks.find((s) => s.id === destination.targetSubtaskId)!;
  const existingChildren = targetSubtask.children ?? [];
  const childIds = new Set(existingChildren.map((c) => c.id));
  const addedChildren: SubtaskChildItem[] = [];

  addedChildren.push(toChildItem(sourceTask, childIds, nowMillis, 'ch_mv'));
  for (const sub of sourceTask.subtasks ?? []) {
    addedChildren.push(toChildItem(sub, childIds, nowMillis, 'ch_mv'));
    for (const ch of sub.children ?? []) {
      addedChildren.push(toChildItem(ch, childIds, nowMillis, 'ch_mv'));
    }
  }

  const shouldReopenSub = targetSubtask.completed && preview.hasIncompleteItems;
  const shouldReopenTask = targetMainTask.completed && preview.hasIncompleteItems;

  const updatedSubtasks = existingSubtasks.map((s) => {
    if (s.id !== targetSubtask.id) return s;
    const nextCompleted = shouldReopenSub ? false : s.completed;
    return {
      ...s,
      completed: nextCompleted,
      ...(nextCompleted
        ? s.completedAtMillis != null
          ? { completedAtMillis: s.completedAtMillis }
          : {}
        : { completedAtMillis: undefined }),
      children: [...existingChildren, ...addedChildren],
    };
  });

  const updatedTargetTask: TaskItem = {
    ...targetMainTask,
    completed: shouldReopenTask ? false : targetMainTask.completed,
    completedAtMillis: shouldReopenTask ? null : (targetMainTask.completedAtMillis ?? null),
    subtasks: updatedSubtasks,
    localUpdatedAtMillis: nowMillis,
  };

  const journalUpdates: JournalRelinkUpdate[] = matchingJournals.map((j) => ({
    entryId: j.id,
    aimId: destination.aimId,
    milestoneId: destination.milestoneId,
    taskId: targetMainTask.id,
    subtaskId: targetSubtask.id,
  }));

  const blockUpdates: BlockRelinkUpdate[] = matchingBlocks.map((b) => ({
    blockId: b.id,
    aimId: destination.aimId,
    linkedTaskId: targetMainTask.id,
    linkedSubtaskId: targetSubtask.id,
  }));

  return {
    preview,
    updatedTargetTask,
    deletedSourceTaskId: sourceTask.id,
    journalUpdates,
    blockUpdates,
  };
}

export function buildMoveSummaryText(preview: MoveTaskPreview, kind: MoveTaskDestination['kind']): string {
  const parts: string[] = [];
  if (kind === 'MAIN') {
    parts.push('Moves task to milestone');
    if (preview.directChildrenCount > 0) {
      parts.push(
        `${preview.directChildrenCount} ${preview.directChildrenCount === 1 ? 'subtask' : 'subtasks'} kept intact`,
      );
    }
  } else if (kind === 'SUBTASK') {
    parts.push('Moves as subtask');
    if (preview.directChildrenCount > 0) {
      parts.push(
        `${preview.directChildrenCount} ${preview.directChildrenCount === 1 ? 'subtask' : 'subtasks'} kept as sub-steps`,
      );
    }
    if (preview.flattenedDeepCount > 0) {
      parts.push(
        `${preview.flattenedDeepCount} deepest ${preview.flattenedDeepCount === 1 ? 'item' : 'items'} flattened`,
      );
    }
  } else {
    parts.push('Moves as sub-step');
    const nestedCount = preview.directChildrenCount + preview.flattenedDeepCount;
    if (nestedCount > 0) {
      parts.push(
        `${nestedCount} nested ${nestedCount === 1 ? 'item' : 'items'} flattened below`,
      );
    }
  }

  if (preview.journalRelinkCount > 0) {
    parts.push(
      `${preview.journalRelinkCount} journal ${preview.journalRelinkCount === 1 ? 'entry' : 'entries'} re-linked`,
    );
  }
  if (preview.blockRelinkCount > 0) {
    parts.push(
      `${preview.blockRelinkCount} time ${preview.blockRelinkCount === 1 ? 'block' : 'blocks'} re-linked`,
    );
  }
  if (preview.willReopenTargetSubtask) {
    parts.push('Target subtask will reopen');
  } else if (preview.willReopenTargetTask) {
    parts.push('Target main task will reopen');
  }
  return parts.join(' · ');
}
