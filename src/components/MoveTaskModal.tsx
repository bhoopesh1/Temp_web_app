import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  FolderInput,
  GitBranchPlus,
  Layers,
  Target,
  X,
} from 'lucide-react';
import {
  buildChildrenMap,
  buildReparentPlan,
  buildTaskByIdMap,
  collectDescendantIds,
  type ReparentTarget,
} from '../lib/taskTreeLogic';
import type {
  AimItem,
  JournalEntryItem,
  TaskItem,
  TimeBlockItem,
} from '../types/cadence';

interface MoveTaskModalProps {
  open: boolean;
  /** When opened inside an Aim/Milestone view, scopes initially to this Aim. */
  aim?: AimItem | null;
  /** Optional list of all Aims so TasksView can also move tasks into any Aim/Milestone. */
  aims?: AimItem[];
  sourceTask: TaskItem | null;
  tasks: TaskItem[];
  journalEntries: JournalEntryItem[];
  blocks: TimeBlockItem[];
  onClose: () => void;
  onConfirmReparent: (sourceTask: TaskItem, target: ReparentTarget) => Promise<void>;
}

export function MoveTaskModal({
  open,
  aim: initialAim = null,
  aims = [],
  sourceTask,
  tasks,
  journalEntries,
  blocks,
  onClose,
  onConfirmReparent,
}: MoveTaskModalProps) {
  const [selectedAimId, setSelectedAimId] = useState<string | null>(initialAim?.id ?? null);
  const [selectedMilestoneId, setSelectedMilestoneId] = useState<string | null>(null);
  const [taskPath, setTaskPath] = useState<string[]>([]);
  const [pendingTarget, setPendingTarget] = useState<ReparentTarget | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const taskById = useMemo(() => buildTaskByIdMap(tasks), [tasks]);
  const childrenMap = useMemo(() => buildChildrenMap(tasks), [tasks]);

  const allAims = useMemo(() => {
    if (aims.length > 0) return aims;
    return initialAim ? [initialAim] : [];
  }, [aims, initialAim]);

  const activeAim = useMemo(() => {
    if (selectedAimId) return allAims.find((a) => a.id === selectedAimId) ?? initialAim ?? null;
    return null;
  }, [allAims, selectedAimId, initialAim]);

  useEffect(() => {
    if (!open) return;
    setSelectedAimId(initialAim?.id ?? null);
    setSelectedMilestoneId(null);
    setTaskPath([]);
    setPendingTarget(null);
    setIsSubmitting(false);
    setSubmitError(null);
  }, [open, sourceTask?.id, initialAim?.id]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, isSubmitting, onClose]);

  const excludedIds = useMemo(() => {
    if (!sourceTask) return new Set<string>();
    const descendants = collectDescendantIds(sourceTask.id, childrenMap);
    return new Set([sourceTask.id, ...descendants]);
  }, [sourceTask, childrenMap]);

  const sourceStats = useMemo(() => {
    if (!sourceTask) {
      return { descendantCount: 0, journalCount: 0, blockCount: 0 };
    }
    const descendants = collectDescendantIds(sourceTask.id, childrenMap);
    const subtreeSet = new Set([sourceTask.id, ...descendants]);
    const journalCount = journalEntries.filter((j) => j.taskId && subtreeSet.has(j.taskId)).length;
    const blockCount = blocks.filter((b) => b.linkedTaskId && subtreeSet.has(b.linkedTaskId)).length;
    return {
      descendantCount: descendants.length,
      journalCount,
      blockCount,
    };
  }, [sourceTask, childrenMap, journalEntries, blocks]);

  const currentTaskId = taskPath.length > 0 ? taskPath[taskPath.length - 1] : null;
  const currentTask = currentTaskId ? (taskById.get(currentTaskId) ?? null) : null;

  const selectedMilestone = useMemo(() => {
    if (!activeAim || !selectedMilestoneId) return null;
    return (activeAim.milestones ?? []).find((m) => m.id === selectedMilestoneId) ?? null;
  }, [activeAim, selectedMilestoneId]);

  const currentLocationLabel = useMemo(() => {
    if (!sourceTask) return '';
    if (sourceTask.parentTaskId) {
      const parent = taskById.get(sourceTask.parentTaskId);
      if (parent) return `Inside "${parent.title}"`;
    }
    if (sourceTask.aimId) {
      const a = allAims.find((item) => item.id === sourceTask.aimId);
      if (sourceTask.milestoneId) {
        const ms = a?.milestones?.find((m) => m.id === sourceTask.milestoneId);
        return ms ? ms.title : 'Milestone';
      }
      return a ? `Linked to ${a.title}` : 'Linked task';
    }
    return 'Top-level tasks';
  }, [sourceTask, taskById, allAims]);

  // Visible child candidates at current drill level
  const drillCandidates = useMemo(() => {
    if (!sourceTask) return [];
    if (currentTask) {
      return (childrenMap.get(currentTask.id) ?? []).filter((t) => !excludedIds.has(t.id));
    }
    if (activeAim && selectedMilestoneId) {
      const msTasks = tasks.filter(
        (t) =>
          t.aimId === activeAim.id &&
          t.milestoneId === selectedMilestoneId &&
          !excludedIds.has(t.id),
      );
      const msIds = new Set(msTasks.map((t) => t.id));
      return msTasks.filter((t) => !t.parentTaskId || !msIds.has(t.parentTaskId));
    }
    if (!activeAim) {
      // Top-level tasks view mode
      return tasks.filter(
        (t) => !t.aimId && !t.parentTaskId && !excludedIds.has(t.id),
      );
    }
    return [];
  }, [sourceTask, currentTask, childrenMap, excludedIds, activeAim, selectedMilestoneId, tasks]);

  // Compute plan for currently highlighted destination
  const pendingPlan = useMemo(() => {
    if (!sourceTask || !pendingTarget) return null;
    return buildReparentPlan(sourceTask, pendingTarget, tasks, journalEntries, blocks);
  }, [sourceTask, pendingTarget, tasks, journalEntries, blocks]);

  // Pre-compute main action target for the current level
  const primaryHereTarget: ReparentTarget | null = useMemo(() => {
    if (!sourceTask) return null;
    if (currentTask) {
      return {
        kind: 'CHILD_TASK',
        aimId: currentTask.aimId ?? null,
        milestoneId: currentTask.aimId ? (currentTask.milestoneId ?? null) : null,
        parentTaskId: currentTask.id,
      };
    }
    if (activeAim && selectedMilestoneId) {
      return {
        kind: 'ROOT_MILESTONE',
        aimId: activeAim.id,
        milestoneId: selectedMilestoneId,
        parentTaskId: null,
      };
    }
    if (activeAim && !selectedMilestoneId) {
      return {
        kind: 'ROOT_AIM',
        aimId: activeAim.id,
        milestoneId: null,
        parentTaskId: null,
      };
    }
    return {
      kind: 'ROOT_TASK',
      aimId: null,
      milestoneId: null,
      parentTaskId: null,
    };
  }, [sourceTask, currentTask, activeAim, selectedMilestoneId]);

  const primaryHerePlan = useMemo(() => {
    if (!sourceTask || !primaryHereTarget) return null;
    return buildReparentPlan(sourceTask, primaryHereTarget, tasks, journalEntries, blocks);
  }, [sourceTask, primaryHereTarget, tasks, journalEntries, blocks]);

  if (!open || !sourceTask) return null;

  const isAtRootLevel = !selectedAimId && !selectedMilestoneId && taskPath.length === 0;
  const isAtAimLevel = Boolean(activeAim && !selectedMilestoneId && taskPath.length === 0);
  const canShowBack =
    taskPath.length > 0 ||
    Boolean(selectedMilestoneId) ||
    (!initialAim && Boolean(selectedAimId));

  function handleSelectAim(aimId: string) {
    setSubmitError(null);
    setSelectedAimId(aimId);
    setSelectedMilestoneId(null);
    setTaskPath([]);
    const candidate: ReparentTarget = {
      kind: 'ROOT_AIM',
      aimId,
      milestoneId: null,
      parentTaskId: null,
    };
    const plan = buildReparentPlan(sourceTask!, candidate, tasks, journalEntries, blocks);
    setPendingTarget(plan.valid ? candidate : null);
  }

  function handleSelectMilestone(milestoneId: string) {
    if (!activeAim) return;
    setSubmitError(null);
    setSelectedMilestoneId(milestoneId);
    setTaskPath([]);
    const candidate: ReparentTarget = {
      kind: 'ROOT_MILESTONE',
      aimId: activeAim.id,
      milestoneId,
      parentTaskId: null,
    };
    const plan = buildReparentPlan(sourceTask!, candidate, tasks, journalEntries, blocks);
    setPendingTarget(plan.valid ? candidate : null);
  }

  function handleDrillIntoTask(targetTask: TaskItem) {
    setSubmitError(null);
    setTaskPath((prev) => [...prev, targetTask.id]);
    const candidate: ReparentTarget = {
      kind: 'CHILD_TASK',
      aimId: targetTask.aimId ?? null,
      milestoneId: targetTask.aimId ? (targetTask.milestoneId ?? null) : null,
      parentTaskId: targetTask.id,
    };
    const plan = buildReparentPlan(sourceTask!, candidate, tasks, journalEntries, blocks);
    setPendingTarget(plan.valid ? candidate : null);
  }

  function handleBack() {
    setSubmitError(null);
    if (taskPath.length > 0) {
      const nextPath = taskPath.slice(0, -1);
      setTaskPath(nextPath);
      const nextParentId = nextPath.length > 0 ? nextPath[nextPath.length - 1] : null;
      if (nextParentId) {
        const nextParent = taskById.get(nextParentId);
        if (nextParent) {
          const cand: ReparentTarget = {
            kind: 'CHILD_TASK',
            aimId: nextParent.aimId ?? null,
            milestoneId: nextParent.aimId ? (nextParent.milestoneId ?? null) : null,
            parentTaskId: nextParent.id,
          };
          const plan = buildReparentPlan(sourceTask!, cand, tasks, journalEntries, blocks);
          setPendingTarget(plan.valid ? cand : null);
          return;
        }
      }
      if (activeAim && selectedMilestoneId) {
        const cand: ReparentTarget = {
          kind: 'ROOT_MILESTONE',
          aimId: activeAim.id,
          milestoneId: selectedMilestoneId,
          parentTaskId: null,
        };
        const plan = buildReparentPlan(sourceTask!, cand, tasks, journalEntries, blocks);
        setPendingTarget(plan.valid ? cand : null);
        return;
      }
      setPendingTarget(null);
      return;
    }
    if (selectedMilestoneId) {
      setSelectedMilestoneId(null);
      setPendingTarget(null);
      return;
    }
    if (!initialAim && selectedAimId) {
      setSelectedAimId(null);
      setPendingTarget(null);
    }
  }

  function handleJumpToPathIndex(index: number) {
    setSubmitError(null);
    const nextPath = taskPath.slice(0, index + 1);
    setTaskPath(nextPath);
    const target = taskById.get(nextPath[nextPath.length - 1]);
    if (target) {
      const cand: ReparentTarget = {
        kind: 'CHILD_TASK',
        aimId: target.aimId ?? null,
        milestoneId: target.aimId ? (target.milestoneId ?? null) : null,
        parentTaskId: target.id,
      };
      const plan = buildReparentPlan(sourceTask!, cand, tasks, journalEntries, blocks);
      setPendingTarget(plan.valid ? cand : null);
    }
  }

  async function handleConfirm() {
    if (!sourceTask || !pendingTarget || !pendingPlan?.valid || isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onConfirmReparent(sourceTask, pendingTarget);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not move this task. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const summaryParts: string[] = [];
  if (pendingPlan?.valid && pendingTarget) {
    if (pendingTarget.kind === 'ROOT_TASK') {
      summaryParts.push('Moves to top-level Tasks');
    } else if (pendingTarget.kind === 'ROOT_AIM') {
      summaryParts.push(`Moves to "${activeAim?.title ?? 'aim'}" as a linked task`);
    } else if (pendingTarget.kind === 'ROOT_MILESTONE') {
      summaryParts.push(`Moves to "${selectedMilestone?.title ?? 'milestone'}" as a main task`);
    } else {
      const destTitle = taskById.get(pendingTarget.parentTaskId)?.title ?? 'task';
      summaryParts.push(`Nests inside "${destTitle}"`);
    }
    if (pendingPlan.descendantCount > 0) {
      summaryParts.push(
        `${pendingPlan.descendantCount} nested ${pendingPlan.descendantCount === 1 ? 'subtask' : 'subtasks'} kept intact`,
      );
    }
    if (pendingPlan.journalUpdates.length > 0) {
      summaryParts.push(
        `${pendingPlan.journalUpdates.length} journal ${pendingPlan.journalUpdates.length === 1 ? 'log' : 'logs'} updated`,
      );
    }
    if (pendingPlan.blockUpdates.length > 0) {
      summaryParts.push(
        `${pendingPlan.blockUpdates.length} time ${pendingPlan.blockUpdates.length === 1 ? 'block' : 'blocks'} updated`,
      );
    }
    if (pendingPlan.reopenedAncestorCount > 0) {
      summaryParts.push('Completed parent will reopen');
    }
  }

  const isPrimarySelected =
    pendingTarget !== null &&
    primaryHereTarget !== null &&
    pendingTarget.kind === primaryHereTarget.kind &&
    pendingTarget.aimId === primaryHereTarget.aimId &&
    pendingTarget.milestoneId === primaryHereTarget.milestoneId &&
    pendingTarget.parentTaskId === primaryHereTarget.parentTaskId;

  const milestones = activeAim?.milestones ?? [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="move-task-modal-title"
        className="w-full max-w-lg rounded-2xl border border-[#E7ECF3] dark:border-[#272C38] bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8] flex flex-col max-h-[85vh] overflow-hidden cadence-fade-in"
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3.5 border-b border-[#E7ECF3] dark:border-[#272C38] flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2
              id="move-task-modal-title"
              className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]"
            >
              Move Task
            </h2>
            <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
              {sourceTask.title}
            </p>
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-x-1.5 tabular-nums">
              <span>From {currentLocationLabel}</span>
              {sourceStats.descendantCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {sourceStats.descendantCount} nested{' '}
                    {sourceStats.descendantCount === 1 ? 'subtask' : 'subtasks'}
                  </span>
                </>
              )}
              {sourceStats.journalCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {sourceStats.journalCount}{' '}
                    {sourceStats.journalCount === 1 ? 'log' : 'logs'}
                  </span>
                </>
              )}
              {sourceStats.blockCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {sourceStats.blockCount}{' '}
                    {sourceStats.blockCount === 1 ? 'block' : 'blocks'}
                  </span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close move dialog"
            className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] hover:bg-[#F6F7FB] dark:hover:bg-[#272C38] disabled:opacity-45 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Back & Breadcrumb Bar */}
        {canShowBack && (
          <div className="px-5 py-2.5 border-b border-[#E7ECF3] dark:border-[#272C38] bg-[#F8F9FC] dark:bg-[#171A22] flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={handleBack}
              disabled={isSubmitting}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
            <span className="text-[#CBD2DF] dark:text-[#3A4150]" aria-hidden="true">
              |
            </span>
            <nav
              aria-label="Move destination breadcrumb"
              className="flex items-center gap-1 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] min-w-0 overflow-x-auto"
            >
              {!initialAim && (
                <button
                  type="button"
                  onClick={() => {
                    if (isSubmitting) return;
                    setSelectedAimId(null);
                    setSelectedMilestoneId(null);
                    setTaskPath([]);
                    setPendingTarget(null);
                  }}
                  className="hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Tasks
                </button>
              )}
              {activeAim && (
                <>
                  {!initialAim && <ChevronRight className="w-3 h-3 shrink-0" />}
                  <button
                    type="button"
                    onClick={() => {
                      if (isSubmitting) return;
                      setSelectedMilestoneId(null);
                      setTaskPath([]);
                      setPendingTarget(null);
                    }}
                    className={`truncate max-w-[110px] shrink-0 cursor-pointer ${
                      isAtAimLevel
                        ? 'font-medium text-[#1A1D24] dark:text-[#F2F4F8]'
                        : 'hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                    }`}
                  >
                    {initialAim ? 'Milestones' : activeAim.title}
                  </button>
                </>
              )}
              {selectedMilestone && (
                <>
                  <ChevronRight className="w-3 h-3 shrink-0" />
                  <button
                    type="button"
                    onClick={() => {
                      if (isSubmitting) return;
                      setTaskPath([]);
                      const cand: ReparentTarget = {
                        kind: 'ROOT_MILESTONE',
                        aimId: activeAim!.id,
                        milestoneId: selectedMilestone.id,
                        parentTaskId: null,
                      };
                      const plan = buildReparentPlan(sourceTask, cand, tasks, journalEntries, blocks);
                      setPendingTarget(plan.valid ? cand : null);
                    }}
                    className={`truncate max-w-[120px] shrink-0 cursor-pointer ${
                      taskPath.length === 0
                        ? 'font-medium text-[#1A1D24] dark:text-[#F2F4F8]'
                        : 'hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                    }`}
                  >
                    {selectedMilestone.title}
                  </button>
                </>
              )}
              {taskPath.map((tid, idx) => {
                const node = taskById.get(tid);
                if (!node) return null;
                const isLast = idx === taskPath.length - 1;
                return (
                  <span key={tid} className="inline-flex items-center gap-1 shrink-0">
                    <ChevronRight className="w-3 h-3 shrink-0" />
                    <button
                      type="button"
                      onClick={() => {
                        if (!isSubmitting && !isLast) handleJumpToPathIndex(idx);
                      }}
                      className={`truncate max-w-[120px] cursor-pointer ${
                        isLast
                          ? 'font-medium text-[#1A1D24] dark:text-[#F2F4F8]'
                          : 'hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                      }`}
                    >
                      {node.title}
                    </button>
                  </span>
                );
              })}
            </nav>
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-3.5">
          {/* LEVEL: Root Tasks Picker (when opened from TasksView) */}
          {isAtRootLevel && (
            <>
              <button
                type="button"
                disabled={Boolean(primaryHerePlan?.isSameLocation)}
                onClick={() => {
                  if (!primaryHereTarget) return;
                  setSubmitError(null);
                  setPendingTarget(primaryHereTarget);
                }}
                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                  primaryHerePlan?.isSameLocation
                    ? 'border-[#E7ECF3] dark:border-[#272C38] bg-[#F8F9FC] dark:bg-[#171A22] opacity-65 cursor-not-allowed'
                    : isPrimarySelected
                      ? 'border-[#4772FA] dark:border-[#6C92FF] bg-[#4772FA]/8 dark:bg-[#6C92FF]/12 cursor-pointer'
                      : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] cursor-pointer'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <FolderInput className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                      Move to top-level Tasks
                    </p>
                    <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                      {primaryHerePlan?.isSameLocation
                        ? 'Already a top-level task.'
                        : 'Promote to a standalone root task with all nested subtasks kept.'}
                    </p>
                  </div>
                </div>
                {isPrimarySelected && !primaryHerePlan?.isSameLocation && (
                  <Check className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
                )}
              </button>

              {allAims.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Or move into an Aim / Milestone
                  </p>
                  <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl border border-[#E7ECF3] dark:border-[#272C38] overflow-hidden">
                    {allAims.map((a) => (
                      <li key={a.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectAim(a.id)}
                          className="w-full min-h-[42px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FB] dark:hover:bg-[#232732] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <Target className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                                {a.title}
                              </p>
                              <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                                {(a.milestones ?? []).length} milestones
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#5E6678] shrink-0" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Or nest inside another task (any depth)
                </p>
                {drillCandidates.length === 0 ? (
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] py-2 text-center">
                    No other top-level tasks available.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl border border-[#E7ECF3] dark:border-[#272C38] overflow-hidden">
                    {drillCandidates.map((t) => {
                      const kidCount = (childrenMap.get(t.id) ?? []).filter((c) => !excludedIds.has(c.id)).length;
                      return (
                        <li key={t.id}>
                          <button
                            type="button"
                            onClick={() => handleDrillIntoTask(t)}
                            className="w-full min-h-[42px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FB] dark:hover:bg-[#232732] transition-colors cursor-pointer"
                          >
                            <div className="min-w-0 flex-1">
                              <p className={`text-xs font-medium truncate ${t.completed ? 'line-through text-[#8E97A6]' : 'text-[#1A1D24] dark:text-[#F2F4F8]'}`}>
                                {t.title}
                              </p>
                              <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                                {kidCount > 0 ? `${kidCount} nested` : 'No nested subtasks'}
                                {t.completed ? ' · Completed' : ''}
                              </p>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[#5E6678] shrink-0" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </>
          )}

          {/* LEVEL: Choose Milestone inside activeAim */}
          {isAtAimLevel && activeAim && (
            <div className="space-y-3">
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                Choose a destination inside{' '}
                <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">{activeAim.title}</span>.
              </p>

              <button
                type="button"
                disabled={Boolean(primaryHerePlan?.isSameLocation)}
                onClick={() => {
                  if (!primaryHereTarget) return;
                  setSubmitError(null);
                  setPendingTarget(primaryHereTarget);
                }}
                className={`w-full min-h-[46px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                  primaryHerePlan?.isSameLocation
                    ? 'border-[#E7ECF3] dark:border-[#272C38] bg-[#F8F9FC] dark:bg-[#171A22] opacity-65 cursor-not-allowed'
                    : isPrimarySelected
                      ? 'border-[#4772FA] dark:border-[#6C92FF] bg-[#4772FA]/8 dark:bg-[#6C92FF]/12 cursor-pointer'
                      : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] cursor-pointer'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Target className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                      Keep as Linked Task on Aim
                    </p>
                    <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                      {primaryHerePlan?.isSameLocation
                        ? 'Already a linked task on this aim.'
                        : 'Place directly on this aim without a milestone.'}
                    </p>
                  </div>
                </div>
                {isPrimarySelected && !primaryHerePlan?.isSameLocation && (
                  <Check className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
                )}
              </button>

              {milestones.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D5DCE6] dark:border-[#343A48] p-5 text-center">
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                    No milestones yet. Create a milestone on this aim to organize tasks inside it.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl border border-[#E7ECF3] dark:border-[#272C38] overflow-hidden">
                  {milestones.map((ms) => {
                    const count = tasks.filter(
                      (t) => t.aimId === activeAim.id && t.milestoneId === ms.id,
                    ).length;
                    const isCurrent =
                      sourceTask.milestoneId === ms.id && !sourceTask.parentTaskId;
                    return (
                      <li key={ms.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectMilestone(ms.id)}
                          className="w-full min-h-[42px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FB] dark:hover:bg-[#232732] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                              {ms.title}
                            </p>
                            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                              {count} {count === 1 ? 'task' : 'tasks'}
                              {isCurrent ? ' · Current' : ''}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#5E6678] shrink-0" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {/* LEVEL: Inside a Milestone OR Inside any Task (unlimited recursive depth!) */}
          {(currentTask !== null || (activeAim && selectedMilestoneId)) && (
            <div className="space-y-3.5">
              <button
                type="button"
                disabled={Boolean(primaryHerePlan?.isSameLocation)}
                onClick={() => {
                  if (!primaryHereTarget) return;
                  setSubmitError(null);
                  setPendingTarget(primaryHereTarget);
                }}
                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                  primaryHerePlan?.isSameLocation
                    ? 'border-[#E7ECF3] dark:border-[#272C38] bg-[#F8F9FC] dark:bg-[#171A22] opacity-65 cursor-not-allowed'
                    : isPrimarySelected
                      ? 'border-[#4772FA] dark:border-[#6C92FF] bg-[#4772FA]/8 dark:bg-[#6C92FF]/12 cursor-pointer'
                      : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] cursor-pointer'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {currentTask ? (
                    <GitBranchPlus className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] mt-0.5 shrink-0" />
                  ) : (
                    <Layers className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] mt-0.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                      {currentTask ? `Move inside "${currentTask.title}"` : 'Move to main'}
                    </p>
                    <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                      {primaryHerePlan?.isSameLocation
                        ? currentTask
                          ? 'Already directly inside this task.'
                          : 'Already a main task in this milestone.'
                        : currentTask
                          ? 'Nests as a full subtask with all properties and children preserved.'
                          : `Place directly under "${selectedMilestone?.title ?? 'milestone'}" as a main task.`}
                    </p>
                  </div>
                </div>
                {isPrimarySelected && !primaryHerePlan?.isSameLocation && (
                  <Check className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
                )}
              </button>

              <div className="flex items-center gap-2 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                <span className="h-px flex-1 bg-[#E7ECF3] dark:bg-[#272C38]" />
                <span>
                  {currentTask ? 'Or nest deeper inside a subtask' : 'Or move inside a main task'}
                </span>
                <span className="h-px flex-1 bg-[#E7ECF3] dark:bg-[#272C38]" />
              </div>

              {drillCandidates.length === 0 ? (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] py-2 text-center">
                  {currentTask
                    ? 'No nested subtasks here yet.'
                    : 'No other main tasks in this milestone yet.'}
                </p>
              ) : (
                <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl border border-[#E7ECF3] dark:border-[#272C38] overflow-hidden">
                  {drillCandidates.map((cand) => {
                    const kidCount = (childrenMap.get(cand.id) ?? []).filter(
                      (c) => !excludedIds.has(c.id),
                    ).length;
                    return (
                      <li key={cand.id}>
                        <button
                          type="button"
                          onClick={() => handleDrillIntoTask(cand)}
                          className="w-full min-h-[42px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FB] dark:hover:bg-[#232732] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-medium truncate ${
                                cand.completed
                                  ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              {cand.title}
                            </p>
                            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                              {kidCount > 0
                                ? `${kidCount} nested ${kidCount === 1 ? 'subtask' : 'subtasks'}`
                                : 'No nested subtasks yet'}
                              {cand.completed ? ' · Completed' : ''}
                            </p>
                          </div>
                          <ChevronRight className="w-4 h-4 text-[#5E6678] shrink-0" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {submitError && (
            <div className="rounded-xl border border-[#E13B44]/40 bg-[#E13B44]/8 px-3 py-2 text-xs text-[#E13B44] dark:text-[#FF6B72] flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#E7ECF3] dark:border-[#272C38] bg-[#F8F9FC] dark:bg-[#171A22] space-y-2.5">
          {summaryParts.length > 0 && (
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] leading-snug tabular-nums">
              {summaryParts.join(' · ')}
            </p>
          )}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3.5 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] whitespace-nowrap cursor-pointer disabled:opacity-45"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!pendingTarget || !pendingPlan?.valid || isSubmitting}
              onClick={() => void handleConfirm()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3A63E6] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
            >
              <span>{isSubmitting ? 'Moving...' : 'Move Task'}</span>
              {!isSubmitting && <ArrowRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
