import { useEffect } from 'react';
import { Trash2, X } from 'lucide-react';
import { useBulkSelect } from './BulkSelectContext';

interface BulkSelectBarProps {
  /** Total nested descendant count included under selected tasks/subtasks (when scope === 'tasks'). */
  nestedDescendantCount?: number;
  /** True when a confirmation dialog is open so Escape closes that dialog instead of canceling selection. */
  confirmDialogOpen: boolean;
  onRequestDelete: () => void;
}

const SCOPE_NOUN: Record<string, { singular: string; plural: string }> = {
  tasks: { singular: 'item', plural: 'items' },
  aims: { singular: 'aim', plural: 'aims' },
  milestones: { singular: 'milestone', plural: 'milestones' },
  legacySubtasks: { singular: 'subtask', plural: 'subtasks' },
  legacySubtaskChildren: { singular: 'subtask', plural: 'subtasks' },
};

export function BulkSelectBar({
  nestedDescendantCount = 0,
  confirmDialogOpen,
  onRequestDelete,
}: BulkSelectBarProps) {
  const {
    session,
    visibleIds,
    selectAll,
    clearSelected,
    cancelSelection,
  } = useBulkSelect();

  useEffect(() => {
    if (!session) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmDialogOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        cancelSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session, confirmDialogOpen, cancelSelection]);

  if (!session) return null;

  const selectedCount = session.selectedIds.size;
  const totalWithNested = selectedCount + (session.scope === 'tasks' ? nestedDescendantCount : 0);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => session.selectedIds.has(id));
  const nouns = SCOPE_NOUN[session.scope] ?? { singular: 'item', plural: 'items' };

  return (
    <div
      role="region"
      aria-label="Multiple selection actions"
      className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[65] w-[calc(100%-24px)] max-w-2xl bg-white/95 dark:bg-[#1C2029]/95 backdrop-blur-md border border-[#CBD4E3] dark:border-[#343C4E] rounded-2xl shadow-xl px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-3 transition-opacity duration-150"
    >
      <div className="min-w-0 flex items-baseline gap-x-2 flex-wrap">
        <span className="font-display text-xs sm:text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] tabular-nums whitespace-nowrap">
          {selectedCount} selected
        </span>
        {nestedDescendantCount > 0 && session.scope === 'tasks' && (
          <span className="text-[11px] text-[#5E6678] dark:text-[#9CA5B4] tabular-nums whitespace-nowrap">
            · {totalWithNested} total incl. nested
          </span>
        )}
        {selectedCount === 0 && (
          <span className="text-[11px] text-[#7C8596] dark:text-[#8E97A8] whitespace-nowrap">
            Tap {nouns.plural} to select
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {visibleIds.length > 0 && (
          <button
            type="button"
            onClick={() => (allVisibleSelected ? clearSelected() : selectAll(visibleIds))}
            className="px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-[#F6F7FB] dark:bg-[#14171E] hover:bg-[#EDF0F7] dark:hover:bg-[#232834] text-[11px] sm:text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors duration-150 cursor-pointer"
          >
            {allVisibleSelected ? 'Clear' : 'Select all'}
          </button>
        )}

        <button
          type="button"
          onClick={cancelSelection}
          aria-label="Cancel multiple selection"
          className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#181B22] hover:bg-[#F3F5FA] dark:hover:bg-[#232834] text-[11px] sm:text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9] whitespace-nowrap transition-colors duration-150 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Cancel</span>
        </button>

        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={onRequestDelete}
          className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-1.5 rounded-xl bg-[#E13B44] hover:bg-[#C82E36] text-white text-[11px] sm:text-xs font-semibold tabular-nums whitespace-nowrap transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>
            Delete{selectedCount > 0 ? ` (${totalWithNested})` : ''}
          </span>
        </button>
      </div>
    </div>
  );
}
