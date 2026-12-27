import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Check } from 'lucide-react';

export type BulkSelectScope =
  | 'tasks'
  | 'aims'
  | 'milestones'
  | 'legacySubtasks'
  | 'legacySubtaskChildren';

export interface BulkSelectSession {
  scope: BulkSelectScope;
  /** Optional parent owner ID (e.g., aimId for milestones, taskId for legacy subtasks). */
  containerId: string | null;
  /** Optional secondary owner ID (e.g., subtaskId for legacy subtask children). */
  subContainerId?: string | null;
  /** Human-readable container label for confirmation messages (e.g., Aim or Task title). */
  containerLabel?: string | null;
  selectedIds: Set<string>;
}

interface BulkSelectContextValue {
  session: BulkSelectSession | null;
  visibleIds: string[];
  startSelection: (params: {
    scope: BulkSelectScope;
    initialId: string;
    containerId?: string | null;
    subContainerId?: string | null;
    containerLabel?: string | null;
  }) => void;
  toggleItem: (id: string) => void;
  selectAll: (ids?: string[]) => void;
  clearSelected: () => void;
  cancelSelection: () => void;
  isScopeActive: (
    scope: BulkSelectScope,
    containerId?: string | null,
    subContainerId?: string | null,
  ) => boolean;
  isSelected: (
    scope: BulkSelectScope,
    id: string,
    containerId?: string | null,
    subContainerId?: string | null,
  ) => boolean;
  registerVisibleIds: (
    scope: BulkSelectScope,
    ids: string[],
    containerId?: string | null,
    subContainerId?: string | null,
    sourceKey?: string,
  ) => void;
  unregisterVisibleIds: (sourceKey: string) => void;
}

const BulkSelectContext = createContext<BulkSelectContextValue | null>(null);

function matchesScope(
  session: BulkSelectSession | null,
  scope: BulkSelectScope,
  containerId?: string | null,
  subContainerId?: string | null,
): boolean {
  if (!session || session.scope !== scope) return false;
  if (containerId !== undefined && (session.containerId ?? null) !== (containerId ?? null)) {
    return false;
  }
  if (
    subContainerId !== undefined &&
    (session.subContainerId ?? null) !== (subContainerId ?? null)
  ) {
    return false;
  }
  return true;
}

function mergeVisibleSources(sources: Map<string, string[]>): string[] {
  const merged = new Set<string>();
  for (const list of sources.values()) {
    for (const id of list) {
      if (id) merged.add(id);
    }
  }
  return Array.from(merged);
}

export function BulkSelectProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<BulkSelectSession | null>(null);
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const visibleSourcesRef = useRef<Map<string, string[]>>(new Map());
  const visibleSigRef = useRef<string>('');

  const syncMergedVisibleIds = useCallback(() => {
    const merged = mergeVisibleSources(visibleSourcesRef.current);
    const sig = merged.join('\x1f');
    if (visibleSigRef.current === sig) return;
    visibleSigRef.current = sig;
    setVisibleIds(merged);
  }, []);

  const startSelection = useCallback(
    ({
      scope,
      initialId,
      containerId = null,
      subContainerId = null,
      containerLabel = null,
    }: {
      scope: BulkSelectScope;
      initialId: string;
      containerId?: string | null;
      subContainerId?: string | null;
      containerLabel?: string | null;
    }) => {
      visibleSourcesRef.current.clear();
      visibleSigRef.current = '';
      setVisibleIds([]);
      setSession({
        scope,
        containerId: containerId ?? null,
        subContainerId: subContainerId ?? null,
        containerLabel: containerLabel ?? null,
        selectedIds: new Set(initialId ? [initialId] : []),
      });
    },
    [],
  );

  const toggleItem = useCallback((id: string) => {
    setSession((prev) => {
      if (!prev) return null;
      const next = new Set(prev.selectedIds);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return { ...prev, selectedIds: next };
    });
  }, []);

  const selectAll = useCallback(
    (explicitIds?: string[]) => {
      setSession((prev) => {
        if (!prev) return null;
        const target = explicitIds ?? visibleIds;
        return { ...prev, selectedIds: new Set(target) };
      });
    },
    [visibleIds],
  );

  const clearSelected = useCallback(() => {
    setSession((prev) => (prev ? { ...prev, selectedIds: new Set() } : null));
  }, []);

  const cancelSelection = useCallback(() => {
    visibleSourcesRef.current.clear();
    visibleSigRef.current = '';
    setVisibleIds([]);
    setSession(null);
  }, []);

  const isScopeActive = useCallback(
    (scope: BulkSelectScope, containerId?: string | null, subContainerId?: string | null) =>
      matchesScope(session, scope, containerId, subContainerId),
    [session],
  );

  const isSelected = useCallback(
    (
      scope: BulkSelectScope,
      id: string,
      containerId?: string | null,
      subContainerId?: string | null,
    ) => {
      if (!matchesScope(session, scope, containerId, subContainerId)) return false;
      return session!.selectedIds.has(id);
    },
    [session],
  );

  const registerVisibleIds = useCallback(
    (
      scope: BulkSelectScope,
      ids: string[],
      containerId?: string | null,
      subContainerId?: string | null,
      sourceKey?: string,
    ) => {
      if (!matchesScope(session, scope, containerId, subContainerId)) return;
      const unique = Array.from(new Set(ids.filter(Boolean)));
      const key = sourceKey ?? `${scope}|${containerId ?? ''}|${subContainerId ?? ''}`;
      visibleSourcesRef.current.set(key, unique);
      syncMergedVisibleIds();
    },
    [session, syncMergedVisibleIds],
  );

  const unregisterVisibleIds = useCallback(
    (sourceKey: string) => {
      if (!visibleSourcesRef.current.has(sourceKey)) return;
      visibleSourcesRef.current.delete(sourceKey);
      syncMergedVisibleIds();
    },
    [syncMergedVisibleIds],
  );

  const value = useMemo<BulkSelectContextValue>(
    () => ({
      session,
      visibleIds,
      startSelection,
      toggleItem,
      selectAll,
      clearSelected,
      cancelSelection,
      isScopeActive,
      isSelected,
      registerVisibleIds,
      unregisterVisibleIds,
    }),
    [
      session,
      visibleIds,
      startSelection,
      toggleItem,
      selectAll,
      clearSelected,
      cancelSelection,
      isScopeActive,
      isSelected,
      registerVisibleIds,
      unregisterVisibleIds,
    ],
  );

  return (
    <BulkSelectContext.Provider value={value}>{children}</BulkSelectContext.Provider>
  );
}

export function useBulkSelect(): BulkSelectContextValue {
  const ctx = useContext(BulkSelectContext);
  if (!ctx) {
    throw new Error('useBulkSelect must be used inside BulkSelectProvider.');
  }
  return ctx;
}

/**
 * Registers the visible item IDs of an active list container so the sticky bottom bar's
 * "Select all" button targets every item currently shown on screen across nested lists.
 */
export function useRegisterBulkVisibleIds(
  scope: BulkSelectScope,
  ids: string[],
  containerId: string | null = null,
  subContainerId: string | null = null,
  enabled = true,
) {
  const sourceKey = useId();
  const { session, registerVisibleIds, unregisterVisibleIds } = useBulkSelect();
  const active = enabled && matchesScope(session, scope, containerId, subContainerId);
  const sig = active ? ids.join('\x1f') : '';
  useEffect(() => {
    if (!active) {
      unregisterVisibleIds(sourceKey);
      return;
    }
    registerVisibleIds(scope, ids, containerId, subContainerId, sourceKey);
    return () => {
      unregisterVisibleIds(sourceKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, scope, containerId, subContainerId, sig, sourceKey, registerVisibleIds, unregisterVisibleIds]);
}

interface BulkSelectCheckboxProps {
  checked: boolean;
  onToggle: () => void;
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function BulkSelectCheckbox({
  checked,
  onToggle,
  label,
  size = 'md',
  className = '',
}: BulkSelectCheckboxProps) {
  const boxClass = size === 'sm' ? 'w-4 h-4 rounded-[5px]' : 'w-5 h-5 rounded-md';
  const iconClass = size === 'sm' ? 'w-2.5 h-2.5 stroke-[3]' : 'w-3 h-3 stroke-[3]';
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={checked ? `Deselect ${label}` : `Select ${label}`}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`${boxClass} border-[1.5px] flex items-center justify-center shrink-0 transition-colors duration-150 cursor-pointer ${
        checked
          ? 'bg-[#4772FA] border-[#4772FA] dark:bg-[#6C92FF] dark:border-[#6C92FF] text-white dark:text-[#0B2066]'
          : 'bg-white dark:bg-[#181B22] border-[#9AA5B8] dark:border-[#566074] hover:border-[#4772FA] dark:hover:border-[#6C92FF]'
      } ${className}`}
    >
      {checked && <Check className={iconClass} />}
    </button>
  );
}
