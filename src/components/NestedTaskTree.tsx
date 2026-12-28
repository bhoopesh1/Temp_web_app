import { useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  FolderInput,
  Lock,
  Pencil,
  Plus,
  Repeat,
  Shuffle,
  Trash2,
  Unlink,
} from 'lucide-react';
import {
  capitalizeLeadingLetter,
  formatDueAtMillis,
  isGeneralTask,
  isTaskCompletedForDay,
  resolveEffectiveTaskPriority,
} from '../lib/cadenceLogic';
import { useDoubleTapList } from '../lib/useDoubleTap';
import { getTaskTreeProgress } from '../lib/taskTreeLogic';
import { CADENCE_LIMITS, type TaskItem, type TaskPriority } from '../types/cadence';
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

const MAX_INDENT_DEPTH = 5;

export interface NestedTaskTreeProps {
  parentTask: TaskItem;
  childrenMap: Map<string, TaskItem[]>;
  depth?: number;
  todayKey: string;
  journalCountByTaskId?: Map<string, number>;
  blocksCountByTaskId?: Map<string, number>;
  onToggleTask: (task: TaskItem) => void;
  onCreateChildTask: (parentTask: TaskItem, title: string) => Promise<void> | void;
  onOpenEditTask: (task: TaskItem) => void;
  onDeleteTask: (task: TaskItem) => void;
  onOpenTaskJournal: (task: TaskItem) => void;
  onScheduleTask?: (task: TaskItem) => void;
  onMoveTask?: (task: TaskItem) => void;
  onUnlinkTask?: (task: TaskItem) => void;
  onReorderChildTasks?: (orderedIds: string[]) => Promise<void> | void;
  /** When true (root level inside full window), omit left guide border and let parent render bottom composer */
  isRoot?: boolean;
  /** Track visited IDs to guarantee cycle-safe rendering */
  visitedIds?: Set<string>;
}

/**
 * Unified recursive Subtasks list for the full Task Progress & Journal window.
 * - Single-click expands/collapses a subtask's own Subtasks inline (with an "Add subtask…" box inside).
 * - Double-tap opens that exact subtask in the same full Task Progress & Journal window.
 */
export function NestedTaskTree({
  parentTask,
  childrenMap,
  depth = 1,
  todayKey,
  journalCountByTaskId,
  blocksCountByTaskId,
  onToggleTask,
  onCreateChildTask,
  onOpenEditTask,
  onDeleteTask,
  onOpenTaskJournal,
  onScheduleTask,
  onMoveTask,
  onUnlinkTask,
  onReorderChildTasks,
  isRoot = false,
  visitedIds,
}: NestedTaskTreeProps) {
  const getDoubleTap = useDoubleTapList();
  const { isScopeActive, isSelected, toggleItem } = useBulkSelect();
  const isBulkTasksActive = isScopeActive('tasks');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [draftTitle, setDraftTitle] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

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

  if (children.length === 0 && isRoot) {
    return null;
  }

  function toggleExpanded(taskId: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }

  async function submitChild() {
    const clean = capitalizeLeadingLetter(draftTitle.trim()).slice(0, CADENCE_LIMITS.TITLE_MAX);
    if (!clean || isAdding) return;
    setIsAdding(true);
    try {
      await onCreateChildTask(parentTask, clean);
      setDraftTitle('');
      inputRef.current?.focus();
    } finally {
      setIsAdding(false);
    }
  }

  // Cap left indent after depth 5 so very deep chains remain clean and readable
  const shouldIndent = depth <= MAX_INDENT_DEPTH;
  const containerClass = isRoot
    ? 'space-y-1.5'
    : shouldIndent
      ? 'mt-2 pl-3 sm:pl-4 border-l border-[#DCE2EC] dark:border-[#2E3442] space-y-1.5'
      : 'mt-2 pl-2 border-l-2 border-[#4772FA]/40 dark:border-[#6C92FF]/40 space-y-1.5';

  return (
    <div
      className={containerClass}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {children.map((child, childIdx) => {
        const progress = getTaskTreeProgress(child, childrenMap);
        const isExpanded = expandedIds.has(child.id);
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

        const nextVisited = new Set(safeVisited);
        nextVisited.add(child.id);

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
            className={`rounded-xl border px-3 py-2.5 transition-colors ${dragRow.className} ${
              isBulkChecked
                ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A]/70 border-[#4772FA] dark:border-[#6C92FF]'
                : isDone
                  ? 'bg-[#F8F9FC] dark:bg-[#161922] border-[#E7ECF3] dark:border-[#242936]'
                  : 'bg-white dark:bg-[#1A1E27] border-[#E3E8F0] dark:border-[#272D3B] hover:border-[#4772FA]/45 dark:hover:border-[#6C92FF]/45'
            }`}
          >
            <div className="flex items-start gap-2">
              {siblingDrag.isEnabled && (
                <div className="mt-0.5 -ml-1">
                  <DragGripHandle
                    size="sm"
                    ariaLabel={`Reorder ${child.title}`}
                    {...dragHandle}
                  />
                </div>
              )}
              {/* Bulk select checkbox OR completion Checkbox / Lock */}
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
                    if (isLocked) {
                      setExpandedIds((prev) => {
                        const next = new Set(prev);
                        next.add(child.id);
                        return next;
                      });
                    }
                    onToggleTask(child);
                  }}
                  aria-label={
                    isLocked
                      ? `Complete subtasks before finishing ${child.title}`
                      : isDone
                        ? `Mark ${child.title} incomplete`
                        : `Complete ${child.title}`
                  }
                  title={
                    isLocked
                      ? 'Complete subtasks first'
                      : isDone
                        ? 'Mark incomplete'
                        : 'Mark complete'
                  }
                  className={`mt-0.5 w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                    isDone
                      ? 'bg-[#149E73] border-[#149E73] text-white'
                      : isLocked
                        ? 'border-[#CBD2DF] dark:border-[#3A4150] text-[#8E97A6] dark:text-[#6B7484] bg-[#F1F4FA] dark:bg-[#232834]'
                        : 'border-[#CBD2DF] dark:border-[#3A4150] hover:border-[#4772FA] dark:hover:border-[#6C92FF]'
                  }`}
                >
                  {isDone ? (
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  ) : isLocked ? (
                    <Lock className="w-2.5 h-2.5" />
                  ) : null}
                </button>
              )}

              {/* Row body: single click expands inline (or toggles bulk selection), double-tap opens full window */}
              <div
                className="flex-1 min-w-0 cursor-pointer select-none"
                title={
                  isBulkTasksActive
                    ? 'Click to select or deselect'
                    : 'Click to expand subtasks · Double-tap to open full window'
                }
                onClick={() => (isBulkTasksActive ? toggleItem(child.id) : toggleExpanded(child.id))}
                {...(isBulkTasksActive
                  ? {}
                  : getDoubleTap(`sub_tree_${child.id}`, () => onOpenTaskJournal(child)))}
              >
                <div className="flex items-center gap-1 min-w-0">
                  <span
                    className="text-[#5E6678] dark:text-[#9CA5B4] shrink-0"
                    aria-hidden="true"
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <p
                    className={`text-xs font-medium leading-snug break-words ${
                      isDone
                        ? 'line-through text-[#8E97A6] dark:text-[#6B7484]'
                        : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                    }`}
                  >
                    {child.title}
                  </p>
                  {depth >= 4 && (
                    <span className="text-[10px] font-mono tabular-nums text-[#8E97A6] dark:text-[#6B7484] shrink-0 ml-1">
                      L{depth}
                    </span>
                  )}
                </div>

                {child.notes && (
                  <p className="text-[11px] text-[#5E6678] dark:text-[#9CA5B4] line-clamp-1 mt-0.5 pl-4">
                    {child.notes}
                  </p>
                )}

                <div className="mt-1 pl-4 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-[#5E6678] dark:text-[#9CA5B4]">
                  <span className={`font-semibold tracking-wide ${PRIORITY_TEXT_TONE[displayPriority]}`}>
                    {displayPriority}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{child.category}</span>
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
                  {combinedTotal > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
                        {combinedDone}/{combinedTotal} subtasks
                      </span>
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
                </div>
              </div>

              {/* Vertical 3-dots menu + Delete */}
              <div className="flex items-center gap-0.5 shrink-0">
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

            {/* Recursive inline Subtasks (expanded on single-click) */}
            {isExpanded && (
              <NestedTaskTree
                parentTask={child}
                childrenMap={childrenMap}
                depth={depth + 1}
                todayKey={todayKey}
                journalCountByTaskId={journalCountByTaskId}
                blocksCountByTaskId={blocksCountByTaskId}
                onToggleTask={onToggleTask}
                onCreateChildTask={onCreateChildTask}
                onOpenEditTask={onOpenEditTask}
                onDeleteTask={onDeleteTask}
                onOpenTaskJournal={onOpenTaskJournal}
                onScheduleTask={onScheduleTask}
                onMoveTask={onMoveTask}
                onUnlinkTask={onUnlinkTask}
                onReorderChildTasks={onReorderChildTasks}
                visitedIds={nextVisited}
              />
            )}
          </div>
        );
      })}

      {/* Inline Add subtask composer inside expanded branches */}
      {!isRoot && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitChild();
          }}
          className="flex items-center gap-1.5 pt-1"
        >
          <input
            ref={inputRef}
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            maxLength={CADENCE_LIMITS.TITLE_MAX}
            placeholder={`Add subtask inside "${parentTask.title}"…`}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#171A22] text-xs text-[#1A1D24] dark:text-[#F2F4F8] placeholder:text-[#8E97A6] focus:outline-none focus:border-[#4772FA] dark:focus:border-[#6C92FF]"
          />
          <button
            type="submit"
            disabled={!draftTitle.trim() || isAdding}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3A63E6] disabled:opacity-45 text-white text-xs font-medium whitespace-nowrap cursor-pointer transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>Add</span>
          </button>
        </form>
      )}
    </div>
  );
}
