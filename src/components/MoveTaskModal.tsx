import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  FolderInput,
  Layers,
  ListTree,
  X,
} from 'lucide-react';
import {
  buildMoveSummaryText,
  computeMoveTaskPreview,
  type MoveTaskDestination,
} from '../lib/moveTaskLogic';
import {
  CADENCE_LIMITS,
  type AimItem,
  type JournalEntryItem,
  type TaskItem,
  type TimeBlockItem,
} from '../types/cadence';

interface MoveTaskModalProps {
  open: boolean;
  aim: AimItem;
  sourceTask: TaskItem | null;
  tasks: TaskItem[];
  journalEntries: JournalEntryItem[];
  blocks: TimeBlockItem[];
  onClose: () => void;
  onConfirmMove: (sourceTask: TaskItem, destination: MoveTaskDestination) => Promise<void>;
}

type MoveStep = 'MILESTONE' | 'TARGET_TASK' | 'CONFIRM_SUBTASK' | 'TARGET_SUBTASK';

export function MoveTaskModal({
  open,
  aim,
  sourceTask,
  tasks,
  journalEntries,
  blocks,
  onClose,
  onConfirmMove,
}: MoveTaskModalProps) {
  const [step, setStep] = useState<MoveStep>('MILESTONE');
  const [selectedMilestoneId, setSelectedMilestoneId] = useState<string | null>(null);
  const [selectedMainTaskId, setSelectedMainTaskId] = useState<string | null>(null);
  const [pendingDestination, setPendingDestination] = useState<MoveTaskDestination | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const milestones = aim.milestones ?? [];

  useEffect(() => {
    if (!open) return;
    setStep('MILESTONE');
    setSelectedMilestoneId(null);
    setSelectedMainTaskId(null);
    setPendingDestination(null);
    setIsSubmitting(false);
    setSubmitError(null);
  }, [open, sourceTask?.id, aim.id]);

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

  const selectedMilestone = useMemo(
    () => milestones.find((m) => m.id === selectedMilestoneId) ?? null,
    [milestones, selectedMilestoneId],
  );

  const milestoneMainTasks = useMemo(() => {
    if (!selectedMilestoneId || !sourceTask) return [];
    return tasks.filter(
      (t) =>
        t.aimId === aim.id &&
        t.milestoneId === selectedMilestoneId &&
        t.id !== sourceTask.id,
    );
  }, [tasks, aim.id, selectedMilestoneId, sourceTask]);

  const selectedMainTask = useMemo(
    () => tasks.find((t) => t.id === selectedMainTaskId) ?? null,
    [tasks, selectedMainTaskId],
  );

  const sourceStats = useMemo(() => {
    if (!sourceTask) {
      return { subtaskCount: 0, deepCount: 0, journalCount: 0, blockCount: 0 };
    }
    const subs = sourceTask.subtasks ?? [];
    const deepCount = subs.reduce((acc, s) => acc + (s.children ?? []).length, 0);
    const journalCount = journalEntries.filter((j) => j.taskId === sourceTask.id).length;
    const blockCount = blocks.filter((b) => b.linkedTaskId === sourceTask.id).length;
    return { subtaskCount: subs.length, deepCount, journalCount, blockCount };
  }, [sourceTask, journalEntries, blocks]);

  const currentLocationLabel = useMemo(() => {
    if (!sourceTask) return '';
    if (!sourceTask.milestoneId) return 'Linked task';
    const ms = milestones.find((m) => m.id === sourceTask.milestoneId);
    return ms ? ms.title : 'Milestone';
  }, [sourceTask, milestones]);

  const mainDestinationPreview = useMemo(() => {
    if (!sourceTask || !selectedMilestoneId) return null;
    return computeMoveTaskPreview(
      sourceTask,
      { kind: 'MAIN', aimId: aim.id, milestoneId: selectedMilestoneId },
      tasks,
      journalEntries,
      blocks,
    );
  }, [sourceTask, aim.id, selectedMilestoneId, tasks, journalEntries, blocks]);

  const subtaskDestinationPreview = useMemo(() => {
    if (!sourceTask || !selectedMilestoneId || !selectedMainTaskId) return null;
    return computeMoveTaskPreview(
      sourceTask,
      {
        kind: 'SUBTASK',
        aimId: aim.id,
        milestoneId: selectedMilestoneId,
        targetMainTaskId: selectedMainTaskId,
      },
      tasks,
      journalEntries,
      blocks,
    );
  }, [sourceTask, aim.id, selectedMilestoneId, selectedMainTaskId, tasks, journalEntries, blocks]);

  const pendingPreview = useMemo(() => {
    if (!sourceTask || !pendingDestination) return null;
    return computeMoveTaskPreview(sourceTask, pendingDestination, tasks, journalEntries, blocks);
  }, [sourceTask, pendingDestination, tasks, journalEntries, blocks]);

  if (!open || !sourceTask) return null;

  function handleSelectMilestone(milestoneId: string) {
    setSubmitError(null);
    setSelectedMilestoneId(milestoneId);
    setSelectedMainTaskId(null);
    const isAlreadyMainHere =
      sourceTask!.aimId === aim.id && (sourceTask!.milestoneId ?? null) === milestoneId;
    setPendingDestination(
      isAlreadyMainHere ? null : { kind: 'MAIN', aimId: aim.id, milestoneId },
    );
    setStep('TARGET_TASK');
  }

  function handleSelectMainTask(mainTask: TaskItem) {
    if (!selectedMilestoneId) return;
    setSubmitError(null);
    setSelectedMainTaskId(mainTask.id);
    const dest: MoveTaskDestination = {
      kind: 'SUBTASK',
      aimId: aim.id,
      milestoneId: selectedMilestoneId,
      targetMainTaskId: mainTask.id,
    };
    const preview = computeMoveTaskPreview(sourceTask!, dest, tasks, journalEntries, blocks);
    setPendingDestination(preview.valid ? dest : null);
    setStep((mainTask.subtasks ?? []).length > 0 ? 'TARGET_SUBTASK' : 'CONFIRM_SUBTASK');
  }

  function handleBack() {
    setSubmitError(null);
    if (step === 'TARGET_SUBTASK' || step === 'CONFIRM_SUBTASK') {
      setSelectedMainTaskId(null);
      if (selectedMilestoneId) {
        const isAlreadyMainHere =
          sourceTask!.aimId === aim.id && (sourceTask!.milestoneId ?? null) === selectedMilestoneId;
        setPendingDestination(
          isAlreadyMainHere ? null : { kind: 'MAIN', aimId: aim.id, milestoneId: selectedMilestoneId },
        );
      } else {
        setPendingDestination(null);
      }
      setStep('TARGET_TASK');
      return;
    }
    if (step === 'TARGET_TASK') {
      setSelectedMilestoneId(null);
      setSelectedMainTaskId(null);
      setPendingDestination(null);
      setStep('MILESTONE');
    }
  }

  async function handleConfirm() {
    if (!sourceTask || !pendingDestination || !pendingPreview?.valid || isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onConfirmMove(sourceTask, pendingDestination);
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Could not move this task. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const summaryText =
    pendingDestination && pendingPreview
      ? buildMoveSummaryText(pendingPreview, pendingDestination.kind)
      : null;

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
              {sourceStats.subtaskCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {sourceStats.subtaskCount}{' '}
                    {sourceStats.subtaskCount === 1 ? 'subtask' : 'subtasks'}
                  </span>
                </>
              )}
              {sourceStats.deepCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {sourceStats.deepCount}{' '}
                    {sourceStats.deepCount === 1 ? 'sub-step' : 'sub-steps'}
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
        {step !== 'MILESTONE' && (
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
              className="flex items-center gap-1 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] min-w-0 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => {
                  if (isSubmitting) return;
                  setSelectedMilestoneId(null);
                  setSelectedMainTaskId(null);
                  setPendingDestination(null);
                  setSubmitError(null);
                  setStep('MILESTONE');
                }}
                className="hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] whitespace-nowrap shrink-0 cursor-pointer"
              >
                Milestones
              </button>
              {selectedMilestone && (
                <>
                  <ChevronRight className="w-3 h-3 shrink-0" />
                  <button
                    type="button"
                    onClick={() => {
                      if (isSubmitting || step === 'TARGET_TASK') return;
                      setSelectedMainTaskId(null);
                      const isAlreadyMainHere =
                        sourceTask.aimId === aim.id &&
                        (sourceTask.milestoneId ?? null) === selectedMilestone.id;
                      setPendingDestination(
                        isAlreadyMainHere
                          ? null
                          : { kind: 'MAIN', aimId: aim.id, milestoneId: selectedMilestone.id },
                      );
                      setSubmitError(null);
                      setStep('TARGET_TASK');
                    }}
                    className={`truncate max-w-[140px] cursor-pointer ${
                      step === 'TARGET_TASK'
                        ? 'font-medium text-[#1A1D24] dark:text-[#F2F4F8]'
                        : 'hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                    }`}
                  >
                    {selectedMilestone.title}
                  </button>
                </>
              )}
              {selectedMainTask && (step === 'TARGET_SUBTASK' || step === 'CONFIRM_SUBTASK') && (
                <>
                  <ChevronRight className="w-3 h-3 shrink-0" />
                  <span className="truncate font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    {selectedMainTask.title}
                  </span>
                </>
              )}
            </nav>
          </div>
        )}

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-3">
          {/* STEP 1: Choose Milestone */}
          {step === 'MILESTONE' && (
            <div className="space-y-2.5">
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                Choose a destination milestone inside <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">{aim.title}</span>.
              </p>
              {milestones.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D5DCE6] dark:border-[#343A48] p-5 text-center">
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                    No milestones yet. Create a milestone on this aim before moving tasks into it.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl border border-[#E7ECF3] dark:border-[#272C38] overflow-hidden">
                  {milestones.map((ms) => {
                    const count = tasks.filter(
                      (t) => t.aimId === aim.id && t.milestoneId === ms.id,
                    ).length;
                    const isCurrent = sourceTask.milestoneId === ms.id;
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

          {/* STEP 2: Move to main OR select another main task */}
          {step === 'TARGET_TASK' && selectedMilestone && (
            <div className="space-y-3.5">
              <button
                type="button"
                disabled={Boolean(mainDestinationPreview?.isSameLocation)}
                onClick={() => {
                  setSubmitError(null);
                  setPendingDestination({
                    kind: 'MAIN',
                    aimId: aim.id,
                    milestoneId: selectedMilestone.id,
                  });
                }}
                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                  mainDestinationPreview?.isSameLocation
                    ? 'border-[#E7ECF3] dark:border-[#272C38] bg-[#F8F9FC] dark:bg-[#171A22] opacity-65 cursor-not-allowed'
                    : pendingDestination?.kind === 'MAIN'
                      ? 'border-[#4772FA] dark:border-[#6C92FF] bg-[#4772FA]/8 dark:bg-[#6C92FF]/12 cursor-pointer'
                      : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] cursor-pointer'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <FolderInput className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                      Move to main
                    </p>
                    <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                      {mainDestinationPreview?.isSameLocation
                        ? 'Already a main task in this milestone.'
                        : `Place directly under "${selectedMilestone.title}" as a main task.`}
                    </p>
                  </div>
                </div>
                {pendingDestination?.kind === 'MAIN' && !mainDestinationPreview?.isSameLocation && (
                  <Check className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
                )}
              </button>

              <div className="flex items-center gap-2 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                <span className="h-px flex-1 bg-[#E7ECF3] dark:bg-[#272C38]" />
                <span>Or move inside a main task</span>
                <span className="h-px flex-1 bg-[#E7ECF3] dark:bg-[#272C38]" />
              </div>

              {milestoneMainTasks.length === 0 ? (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] py-2 text-center">
                  No other main tasks in this milestone yet.
                </p>
              ) : (
                <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl border border-[#E7ECF3] dark:border-[#272C38] overflow-hidden">
                  {milestoneMainTasks.map((mt) => {
                    const subs = mt.subtasks ?? [];
                    const doneSubs = subs.filter((s) => s.completed).length;
                    return (
                      <li key={mt.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectMainTask(mt)}
                          className="w-full min-h-[42px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F6F7FB] dark:hover:bg-[#232732] transition-colors cursor-pointer"
                        >
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-medium truncate ${
                                mt.completed
                                  ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              {mt.title}
                            </p>
                            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                              {subs.length > 0
                                ? `${doneSubs}/${subs.length} subtasks`
                                : 'No subtasks yet'}
                              {mt.completed ? ' · Completed' : ''}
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

          {/* STEP 2B: Confirm as subtask when selected main task has no subtasks */}
          {step === 'CONFIRM_SUBTASK' && selectedMilestone && selectedMainTask && (
            <div className="space-y-3">
              <div
                className={`rounded-xl border p-3.5 flex items-start gap-2.5 ${
                  subtaskDestinationPreview?.capacityExceeded
                    ? 'border-[#D97706]/60 bg-[#D97706]/8'
                    : 'border-[#4772FA] dark:border-[#6C92FF] bg-[#4772FA]/8 dark:bg-[#6C92FF]/12'
                }`}
              >
                <Layers className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] mt-0.5 shrink-0" />
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                    Move as subtask of &ldquo;{selectedMainTask.title}&rdquo;
                  </p>
                  <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                    {(selectedMainTask.subtasks ?? []).length}/{CADENCE_LIMITS.SUBTASKS_MAX} subtasks used
                  </p>
                  {subtaskDestinationPreview?.errorMessage && (
                    <p className="text-[11px] text-[#D97706] dark:text-[#FBBF24] flex items-start gap-1 pt-0.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{subtaskDestinationPreview.errorMessage}</span>
                    </p>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                This main task has no subtasks yet, so the moved task will be placed directly inside it as a subtask.
              </p>
            </div>
          )}

          {/* STEP 3: Move as subtask OR move inside an existing subtask as a sub-step */}
          {step === 'TARGET_SUBTASK' && selectedMilestone && selectedMainTask && (
            <div className="space-y-3.5">
              <button
                type="button"
                disabled={Boolean(subtaskDestinationPreview?.capacityExceeded)}
                onClick={() => {
                  setSubmitError(null);
                  setPendingDestination({
                    kind: 'SUBTASK',
                    aimId: aim.id,
                    milestoneId: selectedMilestone.id,
                    targetMainTaskId: selectedMainTask.id,
                  });
                }}
                className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors ${
                  subtaskDestinationPreview?.capacityExceeded
                    ? 'border-[#D97706]/60 bg-[#D97706]/5 opacity-75 cursor-not-allowed'
                    : pendingDestination?.kind === 'SUBTASK'
                      ? 'border-[#4772FA] dark:border-[#6C92FF] bg-[#4772FA]/8 dark:bg-[#6C92FF]/12 cursor-pointer'
                      : 'border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] cursor-pointer'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <Layers className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                      Move as subtask
                    </p>
                    <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                      {(selectedMainTask.subtasks ?? []).length}/{CADENCE_LIMITS.SUBTASKS_MAX} subtasks in &ldquo;{selectedMainTask.title}&rdquo;
                    </p>
                    {subtaskDestinationPreview?.errorMessage && (
                      <p className="text-[11px] text-[#D97706] dark:text-[#FBBF24] flex items-start gap-1 pt-0.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>{subtaskDestinationPreview.errorMessage}</span>
                      </p>
                    )}
                  </div>
                </div>
                {pendingDestination?.kind === 'SUBTASK' &&
                  !subtaskDestinationPreview?.capacityExceeded && (
                    <Check className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
                  )}
              </button>

              <div className="flex items-center gap-2 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                <span className="h-px flex-1 bg-[#E7ECF3] dark:bg-[#272C38]" />
                <span>Or move inside a subtask</span>
                <span className="h-px flex-1 bg-[#E7ECF3] dark:bg-[#272C38]" />
              </div>

              <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl border border-[#E7ECF3] dark:border-[#272C38] overflow-hidden">
                {(selectedMainTask.subtasks ?? []).map((sub) => {
                  const dest: MoveTaskDestination = {
                    kind: 'SUBSTEP',
                    aimId: aim.id,
                    milestoneId: selectedMilestone.id,
                    targetMainTaskId: selectedMainTask.id,
                    targetSubtaskId: sub.id,
                  };
                  const subPreview = computeMoveTaskPreview(
                    sourceTask,
                    dest,
                    tasks,
                    journalEntries,
                    blocks,
                  );
                  const isSelected =
                    pendingDestination?.kind === 'SUBSTEP' &&
                    pendingDestination.targetSubtaskId === sub.id;

                  return (
                    <li key={sub.id}>
                      <button
                        type="button"
                        disabled={subPreview.capacityExceeded}
                        onClick={() => {
                          setSubmitError(null);
                          setPendingDestination(dest);
                        }}
                        className={`w-full min-h-[42px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                          subPreview.capacityExceeded
                            ? 'bg-[#F8F9FC] dark:bg-[#171A22] opacity-70 cursor-not-allowed'
                            : isSelected
                              ? 'bg-[#4772FA]/10 dark:bg-[#6C92FF]/15 cursor-pointer'
                              : 'hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer'
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <ListTree className="w-3.5 h-3.5 text-[#5E6678] dark:text-[#A2ABB9] mt-0.5 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-medium truncate ${
                                sub.completed
                                  ? 'line-through text-[#5E6678] dark:text-[#8E97A6]'
                                  : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                              }`}
                            >
                              {sub.title}
                            </p>
                            <p
                              className={`text-[11px] font-mono tabular-nums ${
                                subPreview.capacityExceeded
                                  ? 'text-[#D97706] dark:text-[#FBBF24]'
                                  : 'text-[#5E6678] dark:text-[#A2ABB9]'
                              }`}
                            >
                              {subPreview.currentSlots}/{subPreview.maxSlots} sub-steps
                              {subPreview.capacityExceeded
                                ? ` · needs ${subPreview.slotsNeeded} ${subPreview.slotsNeeded === 1 ? 'slot' : 'slots'}`
                                : ''}
                              {sub.completed && !subPreview.capacityExceeded ? ' · Completed' : ''}
                            </p>
                          </div>
                        </div>
                        {isSelected && (
                          <Check className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {submitError && (
            <div className="rounded-xl border border-[#E13B44]/40 bg-[#E13B44]/8 px-3 py-2 text-xs text-[#E13B44] dark:text-[#FF6B72] flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}
        </div>

        {/* Footer with Impact Preview + Confirm */}
        <div className="px-5 py-3.5 border-t border-[#E7ECF3] dark:border-[#272C38] bg-[#F8F9FC] dark:bg-[#171A22] space-y-2.5">
          {summaryText && pendingPreview?.valid && (
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] leading-snug tabular-nums">
              {summaryText}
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
              disabled={!pendingDestination || !pendingPreview?.valid || isSubmitting}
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
