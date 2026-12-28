import {
  Bell,
  BookOpen,
  CalendarClock,
  Check,
  Clock,
  FolderInput,
  Lock,
  Pencil,
  Repeat,
  Shuffle,
  Trash2,
  Unlink,
} from 'lucide-react';
import {
  formatDueAtMillis,
  isGeneralTask,
  isTaskCompletedForDay,
  resolveEffectiveTaskPriority,
} from '../lib/cadenceLogic';
import { useDoubleTapList } from '../lib/useDoubleTap';
import { getTaskTreeProgress } from '../lib/taskTreeLogic';
import type { TaskItem, TaskPriority } from '../types/cadence';
import { TaskRowActionsMenu, type TaskRowActionItem } from './TaskRowActionsMenu';
import {
  BulkSelectCheckbox,
  useBulkSelect,
  useRegisterBulkVisibleIds,
} from './BulkSelectContext';
import {
  DragGripHandle,
  buildReorderMenuItems,
  reorderIdsByIndex,
  useDragReorderList,
} from './DragReorder';

const PRIORITY_TEXT_TONE: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

export interface NestedTaskTreeProps {
  parentTask: TaskItem;
  childrenMap: Map<string, TaskItem[]>;
  depth?: number;
  todayKey: string;
  journalCountByTaskId?: Map<string, number>;
  blocksCountByTaskId?: Map<string, number>;
  onToggleTask: (task: TaskItem) => void;
  onCreateChildTask?: (parentTask: TaskItem, title: string) => Promise<void> | void;
  onOpenEditTask: (task: TaskItem) => void;
  onDeleteTask: (task: TaskItem) => void;
  onOpenTaskJournal: (task: TaskItem) => void;
  onScheduleTask?: (task: TaskItem) => void;
  onMoveTask?: (task: TaskItem) => void;
  onUnlinkTask?: (task: TaskItem) => void;
  onReorderChildTasks?: (orderedIds: string[]) => Promise<void> | void;
  /** Kept for API compatibility; flat list always renders without nested indentation */
  isRoot?: boolean;
  /** Track visited IDs to guarantee cycle-safe rendering */
  visitedIds?: Set<string>;
}

/**
 * Shared flat child-item list matching the Milestone "Tasks" card template.
 * Used at every level of the Task -> Subtask -> Sub-subtask hierarchy:
 * - No inline expand chevrons, no nested card branches, no inline composers.
 * - Double-tap any row to open that item's own full window and add subtasks inside.
 */
export function NestedTaskTree({
  parentTask,
  childrenMap,
  todayKey,
  journalCountByTaskId,
  blocksCountByTaskId,
  onToggleTask,
  onOpenEditTask,
  onDeleteTask,
  onOpenTaskJournal,
  onScheduleTask,
  onMoveTask,
  onUnlinkTask,
  onReorderChildTasks,
  visitedIds,
}: NestedTaskTreeProps) {
  const getDoubleTap = useDoubleTapList();
  const { isScopeActive, isSelected, toggleItem } = useBulkSelect();
  const isBulkTasksActive = isScopeActive('tasks');

  const safeVisited = visitedIds ?? new Set<string>([parentTask.id]);
  const children = (childrenMap.get(parentTask.id) ?? []).filter((c) => !safeVisited.has(c.id));
  const childIds = children.map((c) => c.id);
  const childById = new Map(children.map((c) => [c.id, c]));
  const isChildDone = (t: TaskItem) =>
    isGeneralTask(t) ? isTaskCompletedForDay(t, todayKey) : t.completed;

  const siblingDrag = useDragReorderList(
    childIds,
    (fromIdx, toIdx) => {
      if (!onReorderChildTasks) return;
      void onReorderChildTasks(reorderIdsByIndex(childIds, fromIdx, toIdx));
    },
    !isBulkTasksActive && Boolean(onReorderChildTasks),
    (fromId, toId) => {
      const a = childById.get(fromId);
      const b = childById.get(toId);
      if (!a || !b) return false;
      return isChildDone(a) === isChildDone(b);
    },
  );

  useRegisterBulkVisibleIds(
    'tasks',
    childIds,
    null,
    null,
    isBulkTasksActive && children.length > 0,
  );

  if (children.length === 0) {
    return null;
  }

  return (
    <div
      className="divide-y divide-[#E7ECF3] dark:divide-[#272C38]"
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {children.map((child, childIdx) => {
        const progress = getTaskTreeProgress(child, childrenMap);
        const isGeneral = isGeneralTask(child);
        const isDone = isGeneral ? isTaskCompletedForDay(child, todayKey) : child.completed;
        const isLocked = !isDone && progress.hasIncompleteAny;
        const displayPriority = resolveEffectiveTaskPriority(child);
        const dueLabel = formatDueAtMillis(child.dueAtMillis);
        const journalCount = journalCountByTaskId?.get(child.id) ?? 0;
        const blockCount = blocksCountByTaskId?.get(child.id) ?? 0;
        const legacySubCount = (child.subtasks ?? []).length;
        const legacySubDone = (child.subtasks ?? []).filter((s) => s.completed).length;
        const combinedDone = progress.directDone + legacySubDone;
        const combinedTotal = progress.directTotal + legacySubCount;

        const prevChild = childIdx > 0 ? children[childIdx - 1] : null;
        const nextChild = childIdx < children.length - 1 ? children[childIdx + 1] : null;
        const canMoveUp =
          !isBulkTasksActive &&
          Boolean(onReorderChildTasks) &&
          prevChild !== null &&
          isChildDone(prevChild) === isDone;
        const canMoveDown =
          !isBulkTasksActive &&
          Boolean(onReorderChildTasks) &&
          nextChild !== null &&
          isChildDone(nextChild) === isDone;

        const menuItems: TaskRowActionItem[] = [
          {
            key: 'open',
            label: 'Open window',
            icon: <BookOpen className="w-3.5 h-3.5" />,
            badge: journalCount > 0 ? journalCount : null,
            tone: 'accent',
            onSelect: () => onOpenTaskJournal(child),
          },
          ...(onScheduleTask && !isDone
            ? [
                {
                  key: 'schedule',
                  label: 'Schedule time block',
                  icon: <Clock className="w-3.5 h-3.5" />,
                  onSelect: () => onScheduleTask(child),
                } satisfies TaskRowActionItem,
              ]
            : []),
          ...(onReorderChildTasks && !isBulkTasksActive && children.length > 1
            ? buildReorderMenuItems({
                canMoveUp,
                canMoveDown,
                onMoveUp: () => {
                  if (!canMoveUp) return;
                  void onReorderChildTasks(reorderIdsByIndex(childIds, childIdx, childIdx - 1));
                },
                onMoveDown: () => {
                  if (!canMoveDown) return;
                  void onReorderChildTasks(reorderIdsByIndex(childIds, childIdx, childIdx + 1));
                },
              })
            : []),
          ...(onMoveTask
            ? [
                {
                  key: 'move',
                  label: 'Move task…',
                  icon: <FolderInput className="w-3.5 h-3.5" />,
                  onSelect: () => onMoveTask(child),
                } satisfies TaskRowActionItem,
              ]
            : []),
          {
            key: 'edit',
            label: 'Edit',
            icon: <Pencil className="w-3.5 h-3.5" />,
            onSelect: () => onOpenEditTask(child),
          },
          ...(onUnlinkTask
            ? [
                {
                  key: 'unlink',
                  label: 'Unlink',
                  icon: <Unlink className="w-3.5 h-3.5" />,
                  tone: 'warning',
                  onSelect: () => onUnlinkTask(child),
                } satisfies TaskRowActionItem,
              ]
            : []),
        ];

        const isBulkChecked = isBulkTasksActive && isSelected('tasks', child.id);
        const dragRow = siblingDrag.getRowProps(child.id, childIdx);
        const dragHandle = siblingDrag.getHandleProps(child.id);

        return (
          <div
            key={child.id}
            draggable={dragRow.draggable}
            onDragStart={dragRow.onDragStart}
            onDragOver={dragRow.onDragOver}
            onDragLeave={dragRow.onDragLeave}
            onDrop={dragRow.onDrop}
            onDragEnd={dragRow.onDragEnd}
            onClick={isBulkTasksActive ? () => toggleItem(child.id) : undefined}
            {...(!isBulkTasksActive
              ? getDoubleTap(`sub_tree_${child.id}`, () => onOpenTaskJournal(child))
              : {})}
            title={
              isBulkTasksActive
                ? 'Click to select or deselect'
                : 'Double-tap to open and manage subtasks'
            }
            className={`py-3.5 cursor-pointer select-none transition-colors ${
              isBulkChecked
                ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] -mx-2 px-2 rounded-xl'
                : 'hover:bg-[#F7F8FC] dark:hover:bg-[#20242F]/70'
            } ${dragRow.className}`}
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                {siblingDrag.isEnabled && (
                  <div className="mt-0.5">
                    <DragGripHandle
                      size="sm"
                      ariaLabel={`Reorder "${child.title}"`}
                      {...dragHandle}
                    />
                  </div>
                )}

                {isBulkTasksActive ? (
                  <BulkSelectCheckbox
                    size="sm"
                    checked={isBulkChecked}
                    onToggle={() => toggleItem(child.id)}
                    label={child.title}
                    className="mt-0.5"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleTask(child);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    aria-label={
                      isLocked
                        ? `Complete subtasks before finishing ${child.title}`
                        : isDone
                          ? `Mark ${child.title} incomplete`
                          : `Complete ${child.title}`
                    }
                    title={
                      isLocked
                        ? `Complete all subtasks first (${combinedDone}/${combinedTotal})`
                        : isDone
                          ? 'Mark incomplete'
                          : 'Mark complete'
                    }
                    className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      isDone
                        ? 'bg-[#149E73] border-[#149E73] text-white'
                        : isLocked
                          ? 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678]'
                          : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#149E73]'
                    }`}
                  >
                    {isDone ? (
                      <Check className="w-3 h-3" />
                    ) : isLocked ? (
                      <Lock className="w-2.5 h-2.5" />
                    ) : null}
                  </button>
                )}

                <div className="min-w-0 flex-1">
                  <p
                    className={`text-sm font-medium break-words ${
                      isDone
                        ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                        : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                    }`}
                  >
                    {child.title}
                  </p>

                  <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1.5 tabular-nums">
                    <span className={PRIORITY_TEXT_TONE[displayPriority]}>{displayPriority}</span>
                    <span aria-hidden="true">·</span>
                    <span>{child.category}</span>
                    {combinedTotal > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                          {combinedDone}/{combinedTotal}
                        </span>
                      </>
                    )}
                    {dueLabel && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{dueLabel}</span>
                      </>
                    )}
                    {child.reminderEnabled && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Bell className="w-2.5 h-2.5" />
                          Alert
                        </span>
                      </>
                    )}
                    {child.dailyReminderEnabled && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                          <Repeat className="w-2.5 h-2.5" />
                          {String(child.dailyReminderHour ?? 9).padStart(2, '0')}:
                          {String(child.dailyReminderMinute ?? 0).padStart(2, '0')}
                        </span>
                      </>
                    )}
                    {child.dailyReminderRandomEnabled && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5 font-mono tabular-nums">
                          <Shuffle className="w-2.5 h-2.5" />
                          {child.dailyReminderRandomCount ?? 2}x
                        </span>
                      </>
                    )}
                    {isGeneral && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#4772FA] dark:text-[#6C92FF]">Daily</span>
                      </>
                    )}
                    {blockCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-0.5 text-[#149E73] dark:text-[#34D399]">
                          <CalendarClock className="w-2.5 h-2.5" />
                          In blocks
                        </span>
                      </>
                    )}
                    {journalCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {journalCount} {journalCount === 1 ? 'log' : 'logs'}
                        </span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div
                className="flex items-center gap-1 shrink-0"
                onClick={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <TaskRowActionsMenu
                  items={menuItems}
                  ariaLabel={`Options for ${child.title}`}
                  size="sm"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteTask(child);
                  }}
                  aria-label={`Delete ${child.title}`}
                  title="Delete subtask"
                  className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#9CA5B4] hover:text-[#E13B44] dark:hover:text-[#FF6B72] hover:bg-[#FDE8E9] dark:hover:bg-[#491C22] transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
