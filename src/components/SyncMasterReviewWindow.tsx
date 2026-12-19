import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Laptop,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { formatMinuteOfDay } from '../lib/cadenceLogic';
import type {
  PendingSyncSessionDto,
  SyncDiffItem,
  SyncMasterChoice,
  SyncTaskDto,
  SyncTimeBlockDto,
} from '../lib/lanSyncProtocol';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

interface SyncMasterReviewWindowProps {
  session: PendingSyncSessionDto | null;
  isCommitting: boolean;
  errorMessage: string | null;
  onCommit: (
    sessionId: string,
    decisions: Record<string, SyncMasterChoice>,
  ) => Promise<void>;
  onDismiss: () => Promise<void>;
}

type DiffFilterKind = 'all' | 'conflict' | 'desktop_only' | 'mobile_only' | 'deletions';
type DomainFilter = 'all' | 'task' | 'block';

function formatShortTimestamp(ms: number): string {
  if (!ms || ms <= 0) return 'No timestamp';
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDueDate(ms?: number | null): string {
  if (ms == null || ms <= 0) return 'No due date';
  return new Date(ms).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function TaskSnapshotDetails({ task }: { task: SyncTaskDto }) {
  const subtasksDone = (task.subtasks ?? []).filter((s) => s.completed).length;
  const subtasksTotal = (task.subtasks ?? []).length;

  return (
    <div className="space-y-1.5 text-xs">
      <p className="font-semibold text-[#1A1D24] dark:text-[#F2F4F8] leading-snug">
        {task.title}
      </p>
      <div className="flex flex-wrap items-center gap-1.5 text-[#5E6678] dark:text-[#A2ABB9]">
        <span className={task.completed ? 'text-[#149E73] dark:text-[#34D399] font-medium' : ''}>
          {task.completed ? 'Completed' : 'Active'}
        </span>
        <span aria-hidden="true">·</span>
        <span>{task.priority}</span>
        <span aria-hidden="true">·</span>
        <span>{task.category}</span>
        {task.dueAtMillis != null && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatDueDate(task.dueAtMillis)}</span>
          </>
        )}
      </div>
      {subtasksTotal > 0 && (
        <p className="text-[11px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
          Subtasks: {subtasksDone}/{subtasksTotal} done
        </p>
      )}
      {task.notes && (
        <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] line-clamp-2">
          {task.notes}
        </p>
      )}
    </div>
  );
}

function BlockSnapshotDetails({ block }: { block: SyncTimeBlockDto }) {
  const endMinute = (block.startMinuteOfDay + block.durationMinutes) % 1440;
  return (
    <div className="space-y-1.5 text-xs">
      <p className="font-semibold text-[#1A1D24] dark:text-[#F2F4F8] leading-snug">
        {block.title}
      </p>
      <div className="flex flex-wrap items-center gap-1.5 text-[#5E6678] dark:text-[#A2ABB9]">
        <span className="font-mono tabular-nums">
          {block.dayKey} · {formatMinuteOfDay(block.startMinuteOfDay)}–{formatMinuteOfDay(endMinute)}
        </span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums">{block.durationMinutes}m</span>
        <span aria-hidden="true">·</span>
        <span className={block.completed ? 'text-[#149E73] dark:text-[#34D399] font-medium' : ''}>
          {block.completed ? 'Done' : 'Scheduled'}
        </span>
      </div>
      <div className="flex items-center gap-1.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
        <span>{block.priority}</span>
        <span aria-hidden="true">·</span>
        <span>{block.category}</span>
      </div>
      {block.notes && (
        <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] line-clamp-2">
          {block.notes}
        </p>
      )}
    </div>
  );
}

function MissingSnapshotState({
  sideLabel,
  deleted,
}: {
  sideLabel: string;
  deleted: boolean;
}) {
  return (
    <div className="flex items-center gap-2 text-xs py-2 text-[#5E6678] dark:text-[#A2ABB9]">
      {deleted ? (
        <>
          <Trash2 className="w-3.5 h-3.5 text-[#E13B44] shrink-0" />
          <span className="text-[#E13B44] dark:text-[#FF6B72] font-medium">
            Deleted on {sideLabel} (choosing this deletes on both)
          </span>
        </>
      ) : (
        <span>Not present on {sideLabel} (choosing this removes item)</span>
      )}
    </div>
  );
}

export function SyncMasterReviewWindow({
  session,
  isCommitting,
  errorMessage,
  onCommit,
  onDismiss,
}: SyncMasterReviewWindowProps) {
  const [decisions, setDecisions] = useState<Record<string, SyncMasterChoice>>({});
  const [initialChoices, setInitialChoices] = useState<Record<string, SyncMasterChoice>>({});
  const [kindFilter, setKindFilter] = useState<DiffFilterKind>('all');
  const [domainFilter, setDomainFilter] = useState<DomainFilter>('all');

  useEffect(() => {
    if (!session) {
      setDecisions({});
      setInitialChoices({});
      return;
    }
    const initial: Record<string, SyncMasterChoice> = {};
    for (const item of session.diffReport.items) {
      initial[item.key] = item.suggestedChoice;
    }
    setDecisions(initial);
    setInitialChoices(initial);
    setKindFilter('all');
    setDomainFilter('all');
  }, [session?.sessionId]);

  const isDirty = useMemo(() => {
    if (!session) return false;
    return session.diffReport.items.some(
      (item) =>
        (decisions[item.key] ?? item.suggestedChoice) !==
        (initialChoices[item.key] ?? item.suggestedChoice),
    );
  }, [session, decisions, initialChoices]);

  const dismissGuard = useModalDismissGuard({
    isDirty,
    onClose: () => {
      void onDismiss();
    },
    enabled: Boolean(session),
    busy: isCommitting,
  });

  const filteredItems = useMemo(() => {
    if (!session) return [];
    return session.diffReport.items.filter((item) => {
      if (domainFilter !== 'all' && item.domain !== domainFilter) return false;
      if (kindFilter === 'conflict' && item.kind !== 'conflict') return false;
      if (kindFilter === 'desktop_only' && item.kind !== 'desktop_only') return false;
      if (kindFilter === 'mobile_only' && item.kind !== 'mobile_only') return false;
      if (
        kindFilter === 'deletions' &&
        item.kind !== 'deletion_desktop' &&
        item.kind !== 'deletion_mobile'
      ) {
        return false;
      }
      return true;
    });
  }, [session, kindFilter, domainFilter]);

  const tally = useMemo(() => {
    if (!session) return { desktop: 0, mobile: 0 };
    let desktop = 0;
    let mobile = 0;
    for (const item of session.diffReport.items) {
      const choice = decisions[item.key] ?? item.suggestedChoice;
      if (choice === 'desktop') desktop++;
      else mobile++;
    }
    return { desktop, mobile };
  }, [session, decisions]);

  if (!session) return null;

  const { diffReport } = session;

  function applyGlobalMaster(master: SyncMasterChoice) {
    if (!session) return;
    const next: Record<string, SyncMasterChoice> = {};
    for (const item of session.diffReport.items) {
      next[item.key] = master;
    }
    setDecisions(next);
  }

  function resetToLatest() {
    if (!session) return;
    const next: Record<string, SyncMasterChoice> = {};
    for (const item of session.diffReport.items) {
      next[item.key] = item.suggestedChoice;
    }
    setDecisions(next);
  }

  function setItemChoice(item: SyncDiffItem, choice: SyncMasterChoice) {
    setDecisions((prev) => ({ ...prev, [item.key]: choice }));
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Sync Master Review Window"
      onMouseDown={dismissGuard.handleBackdropMouseDown}
      onClick={dismissGuard.handleBackdropClick}
      className="fixed inset-0 z-[60] bg-[#111318]/60 flex items-center justify-center p-4 md:p-6"
    >
      <div className="w-full max-w-5xl max-h-[92vh] bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl flex flex-col overflow-hidden">
        {/* Window Title Bar */}
        <header className="px-6 py-4 border-b border-[#E7ECF3] dark:border-[#272C38] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#E7EEFF] dark:bg-[#1E326E] flex items-center justify-center text-[#153494] dark:text-[#DCE6FF] shrink-0">
              <ArrowLeftRight className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base md:text-lg font-bold text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                Choose Sync Master — Desktop vs. Mobile Android
              </h2>
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] truncate">
                {session.source === 'mobile'
                  ? `Incoming sync request from ${session.peerLabel} · Pick the winner for each task & block`
                  : `Side-by-side comparison with ${session.peerLabel} · Pick Desktop or Mobile item by item`}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isCommitting}
            onClick={dismissGuard.handleRequestClose}
            aria-label="Close sync review window"
            className="w-9 h-9 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] flex items-center justify-center text-[#5E6678] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Automatic Journal Sync Banner + Bulk Master Bar */}
        <div className="px-6 py-3.5 bg-[#F6F7FB] dark:bg-[#181B22] border-b border-[#E7ECF3] dark:border-[#272C38] space-y-3 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[#0A4D38] dark:text-[#C4FAEA]">
              <BookOpen className="w-4 h-4 text-[#149E73] shrink-0" />
              <span>
                <strong>Journal updates automatically</strong>
                <span aria-hidden="true"> · </span>
                {diffReport.autoMergedJournalCount > 0
                  ? `${diffReport.autoMergedJournalCount} journal change${diffReport.autoMergedJournalCount === 1 ? '' : 's'} merged with no manual step needed`
                  : 'All journal entries are already in sync'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isCommitting}
                onClick={() => applyGlobalMaster('desktop')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#4772FA]/40 bg-white dark:bg-[#1C2029] hover:bg-[#E7EEFF]/60 dark:hover:bg-[#1E326E]/50 text-xs font-semibold text-[#153494] dark:text-[#6C92FF] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Laptop className="w-3.5 h-3.5" />
                <span>All Desktop</span>
              </button>
              <button
                type="button"
                disabled={isCommitting}
                onClick={() => applyGlobalMaster('mobile')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#149E73]/40 bg-white dark:bg-[#1C2029] hover:bg-[#DDF5EC]/60 dark:hover:bg-[#0D4D3A]/50 text-xs font-semibold text-[#0A4D38] dark:text-[#34D399] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>All Mobile</span>
              </button>
              <button
                type="button"
                disabled={isCommitting}
                onClick={resetToLatest}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Latest Edited</span>
              </button>
            </div>
          </div>

          {/* Segmented Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EDF0F7] dark:bg-[#111318]">
              {(
                [
                  { id: 'all', label: `All (${diffReport.counts.total})` },
                  { id: 'conflict', label: `Modified (${diffReport.counts.conflicts})` },
                  { id: 'desktop_only', label: `Desktop Only (${diffReport.counts.desktopOnly})` },
                  { id: 'mobile_only', label: `Mobile Only (${diffReport.counts.mobileOnly})` },
                  { id: 'deletions', label: `Deletions (${diffReport.counts.deletions})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setKindFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    kindFilter === tab.id
                      ? 'bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8]'
                      : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#EDF0F7] dark:bg-[#111318]">
              {(
                [
                  { id: 'all', label: 'All Types' },
                  { id: 'task', label: `Tasks (${diffReport.counts.tasks})` },
                  { id: 'block', label: `Blocks (${diffReport.counts.blocks})` },
                ] as const
              ).map((dom) => (
                <button
                  key={dom.id}
                  type="button"
                  onClick={() => setDomainFilter(dom.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium font-mono tabular-nums whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    domainFilter === dom.id
                      ? 'bg-white dark:bg-[#1C2029] text-[#4772FA] dark:text-[#6C92FF]'
                      : 'text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  {dom.label}
                </button>
              ))}
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="px-4 py-2.5 rounded-xl bg-[#FDE8E9] dark:bg-[#561B21] border border-[#E13B44]/40 text-xs font-medium text-[#E13B44] dark:text-[#FF6B72]"
            >
              {errorMessage}
            </div>
          )}
        </div>

        {/* Column Header */}
        <div className="hidden md:grid grid-cols-2 gap-4 px-6 py-2.5 border-b border-[#E7ECF3] dark:border-[#272C38] text-xs font-semibold text-[#5E6678] dark:text-[#A2ABB9] shrink-0">
          <div className="flex items-center gap-2">
            <Laptop className="w-3.5 h-3.5 text-[#4772FA]" />
            <span>Desktop Version (This Computer)</span>
          </div>
          <div className="flex items-center gap-2">
            <Smartphone className="w-3.5 h-3.5 text-[#149E73]" />
            <span>Mobile Version ({session.peerLabel})</span>
          </div>
        </div>

        {/* Side-by-Side Diff List */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-4 space-y-4">
          {filteredItems.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#5E6678] dark:text-[#A2ABB9]">
              No items match the selected filter. Switch back to All to review remaining changes.
            </div>
          ) : (
            filteredItems.map((item) => {
              const selected = decisions[item.key] ?? item.suggestedChoice;
              const isDesktopSelected = selected === 'desktop';
              const isMobileSelected = selected === 'mobile';

              return (
                <div
                  key={item.key}
                  className="border border-[#D5DCE6] dark:border-[#343A48] rounded-xl overflow-hidden bg-white dark:bg-[#1C2029]"
                >
                  {/* Item Metadata Row (Clean Unboxed Text) */}
                  <div className="px-4 py-2.5 bg-[#F6F7FB] dark:bg-[#181B22] border-b border-[#E7ECF3] dark:border-[#272C38] flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 text-[#5E6678] dark:text-[#A2ABB9] min-w-0">
                      {item.domain === 'task' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#4772FA] shrink-0" />
                      ) : (
                        <CalendarClock className="w-3.5 h-3.5 text-[#149E73] shrink-0" />
                      )}
                      <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                        {item.domain === 'task' ? 'Task' : 'Time Block'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{item.changedFields.join(' · ')}</span>
                    </div>

                    <span className="font-mono text-[11px] font-semibold text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap">
                      Master: {isDesktopSelected ? 'Desktop' : 'Mobile'}
                    </span>
                  </div>

                  {/* Side-by-Side Desktop vs Mobile Comparison */}
                  <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-[#E7ECF3] dark:divide-[#272C38]">
                    {/* Left: Desktop Option */}
                    <button
                      type="button"
                      onClick={() => setItemChoice(item, 'desktop')}
                      className={`p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                        isDesktopSelected
                          ? 'bg-[#E7EEFF]/55 dark:bg-[#1E326E]/35'
                          : 'hover:bg-[#F6F7FB] dark:hover:bg-[#232732]/60'
                      }`}
                    >
                      <div className="space-y-2 w-full">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#153494] dark:text-[#6C92FF]">
                            <Laptop className="w-3.5 h-3.5" />
                            <span>Keep Desktop</span>
                          </span>
                          <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                            {formatShortTimestamp(item.desktopUpdatedAt)}
                          </span>
                        </div>

                        {item.desktopTask ? (
                          <TaskSnapshotDetails task={item.desktopTask} />
                        ) : item.desktopBlock ? (
                          <BlockSnapshotDetails block={item.desktopBlock} />
                        ) : (
                          <MissingSnapshotState
                            sideLabel="Desktop"
                            deleted={item.desktopDeleted}
                          />
                        )}
                      </div>

                      <div className="flex items-center justify-end pt-1">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            isDesktopSelected
                              ? 'text-[#153494] dark:text-[#6C92FF]'
                              : 'text-[#5E6678] dark:text-[#A2ABB9]'
                          }`}
                        >
                          {isDesktopSelected && <Check className="w-3.5 h-3.5" />}
                          <span>{isDesktopSelected ? 'Selected as Master' : 'Select Desktop'}</span>
                        </span>
                      </div>
                    </button>

                    {/* Right: Mobile Option */}
                    <button
                      type="button"
                      onClick={() => setItemChoice(item, 'mobile')}
                      className={`p-4 text-left transition-colors cursor-pointer flex flex-col justify-between gap-3 ${
                        isMobileSelected
                          ? 'bg-[#DDF5EC]/60 dark:bg-[#0D4D3A]/35'
                          : 'hover:bg-[#F6F7FB] dark:hover:bg-[#232732]/60'
                      }`}
                    >
                      <div className="space-y-2 w-full">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#0A4D38] dark:text-[#34D399]">
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>Use Mobile</span>
                          </span>
                          <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                            {formatShortTimestamp(item.mobileUpdatedAt)}
                          </span>
                        </div>

                        {item.mobileTask ? (
                          <TaskSnapshotDetails task={item.mobileTask} />
                        ) : item.mobileBlock ? (
                          <BlockSnapshotDetails block={item.mobileBlock} />
                        ) : (
                          <MissingSnapshotState
                            sideLabel="Mobile"
                            deleted={item.mobileDeleted}
                          />
                        )}
                      </div>

                      <div className="flex items-center justify-end pt-1">
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${
                            isMobileSelected
                              ? 'text-[#0A4D38] dark:text-[#34D399]'
                              : 'text-[#5E6678] dark:text-[#A2ABB9]'
                          }`}
                        >
                          {isMobileSelected && <Check className="w-3.5 h-3.5" />}
                          <span>{isMobileSelected ? 'Selected as Master' : 'Select Mobile'}</span>
                        </span>
                      </div>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Window Action Footer */}
        <footer className="px-6 py-4 border-t border-[#E7ECF3] dark:border-[#272C38] bg-[#F6F7FB] dark:bg-[#181B22] flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
            <span>{tally.desktop} Desktop master</span>
            <span aria-hidden="true"> · </span>
            <span>{tally.mobile} Mobile master</span>
            <span aria-hidden="true"> · </span>
            <span>Pre-sync backup saved automatically</span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={isCommitting}
              onClick={dismissGuard.handleRequestClose}
              className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isCommitting}
              onClick={() => void onCommit(session.sessionId, decisions)}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCommitting ? 'animate-spin' : ''}`} />
              <span>
                {isCommitting ? 'Updating Desktop & Mobile...' : 'Apply Master & Update Both'}
              </span>
            </button>
          </div>
        </footer>
      </div>

      <DiscardConfirmDialog
        open={dismissGuard.isConfirmOpen}
        onCancel={dismissGuard.cancelClose}
        onConfirm={dismissGuard.confirmDiscard}
      />
    </div>
  );
}
