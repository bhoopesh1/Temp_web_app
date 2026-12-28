import { useCallback, useRef, useState, type DragEvent } from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import type { TaskRowActionItem } from './TaskRowActionsMenu';

export function reorderIdsByIndex<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export interface DragReorderController {
  draggingId: string | null;
  isEnabled: boolean;
  getRowProps: (id: string, index: number) => {
    draggable: boolean;
    onDragStart: (e: DragEvent<HTMLElement>) => void;
    onDragOver: (e: DragEvent<HTMLElement>) => void;
    onDragLeave: (e: DragEvent<HTMLElement>) => void;
    onDrop: (e: DragEvent<HTMLElement>) => void;
    onDragEnd: () => void;
    className: string;
  };
  getHandleProps: (id: string) => {
    onPointerDown: () => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
  };
  getDropPosition: (id: string) => 'before' | 'after' | null;
}

export function useDragReorderList(
  ids: string[],
  onReorder: (fromIndex: number, toIndex: number) => void,
  enabled = true,
  canPair?: (fromId: string, toId: string) => boolean,
): DragReorderController {
  const isEnabled = enabled && ids.length > 1;
  const armedIdRef = useRef<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: 'before' | 'after';
  } | null>(null);

  const reset = useCallback(() => {
    armedIdRef.current = null;
    setDraggingId(null);
    setDropTarget(null);
  }, []);

  const getHandleProps = useCallback(
    (id: string) => ({
      onPointerDown: () => {
        if (!isEnabled) return;
        armedIdRef.current = id;
      },
      onPointerUp: () => {
        armedIdRef.current = null;
      },
      onPointerCancel: () => {
        armedIdRef.current = null;
      },
    }),
    [isEnabled],
  );

  const getDropPosition = useCallback(
    (id: string): 'before' | 'after' | null => {
      if (!dropTarget || dropTarget.id !== id) return null;
      return dropTarget.position;
    },
    [dropTarget],
  );

  const getRowProps = useCallback(
    (id: string, index: number) => {
      const isDragging = draggingId === id;
      const pos = dropTarget?.id === id ? dropTarget.position : null;
      const dropIndicatorClass =
        pos === 'before'
          ? 'shadow-[inset_0_2px_0_0_#4772FA] dark:shadow-[inset_0_2px_0_0_#6C92FF]'
          : pos === 'after'
            ? 'shadow-[inset_0_-2px_0_0_#4772FA] dark:shadow-[inset_0_-2px_0_0_#6C92FF]'
            : '';

      return {
        draggable: isEnabled,
        onDragStart: (e: DragEvent<HTMLElement>) => {
          if (!isEnabled || armedIdRef.current !== id) {
            e.preventDefault();
            return;
          }
          e.stopPropagation();
          setDraggingId(id);
          e.dataTransfer.effectAllowed = 'move';
          try {
            e.dataTransfer.setData('text/plain', id);
          } catch {
            // Some browsers restrict setData in certain contexts
          }
        },
        onDragOver: (e: DragEvent<HTMLElement>) => {
          if (!isEnabled || !draggingId || draggingId === id) return;
          if (canPair && !canPair(draggingId, id)) return;
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'move';
          const rect = e.currentTarget.getBoundingClientRect();
          const position: 'before' | 'after' =
            e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
          setDropTarget((prev) =>
            prev && prev.id === id && prev.position === position ? prev : { id, position },
          );
        },
        onDragLeave: (e: DragEvent<HTMLElement>) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDropTarget((prev) => (prev?.id === id ? null : prev));
          }
        },
        onDrop: (e: DragEvent<HTMLElement>) => {
          if (!isEnabled || !draggingId || draggingId === id) {
            reset();
            return;
          }
          if (canPair && !canPair(draggingId, id)) {
            reset();
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          const fromIndex = ids.indexOf(draggingId);
          const rect = e.currentTarget.getBoundingClientRect();
          const position: 'before' | 'after' =
            dropTarget?.id === id
              ? dropTarget.position
              : e.clientY < rect.top + rect.height / 2
                ? 'before'
                : 'after';
          const rawToIndex = position === 'before' ? index : index + 1;
          const toIndex = fromIndex < rawToIndex ? rawToIndex - 1 : rawToIndex;
          reset();
          if (fromIndex !== -1 && toIndex !== -1 && fromIndex !== toIndex) {
            onReorder(fromIndex, toIndex);
          }
        },
        onDragEnd: () => {
          reset();
        },
        className: `${isDragging ? 'opacity-45' : ''} ${dropIndicatorClass}`,
      };
    },
    [canPair, draggingId, dropTarget, ids, isEnabled, onReorder, reset],
  );

  return {
    draggingId,
    isEnabled,
    getRowProps,
    getHandleProps,
    getDropPosition,
  };
}

interface DragGripHandleProps {
  ariaLabel: string;
  onPointerDown: () => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  size?: 'sm' | 'md';
}

export function DragGripHandle({
  ariaLabel,
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  size = 'sm',
}: DragGripHandleProps) {
  const iconCls = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <button
      type="button"
      tabIndex={-1}
      onPointerDown={(e) => {
        e.stopPropagation();
        onPointerDown();
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        onPointerUp();
      }}
      onPointerCancel={() => {
        onPointerCancel();
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      aria-label={ariaLabel}
      title="Drag to reorder"
      className="p-0.5 rounded text-[#8E97A6] hover:text-[#1A1D24] dark:text-[#6B7385] dark:hover:text-[#F2F4F8] cursor-grab active:cursor-grabbing shrink-0 transition-colors duration-150 touch-none"
    >
      <GripVertical className={iconCls} />
    </button>
  );
}

export function buildReorderMenuItems(opts: {
  canMoveUp: boolean;
  canMoveDown: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
}): TaskRowActionItem[] {
  return [
    {
      key: 'move-up',
      label: 'Move up',
      icon: <ArrowUp className="w-3.5 h-3.5" />,
      disabled: !opts.canMoveUp,
      onSelect: opts.onMoveUp,
    },
    {
      key: 'move-down',
      label: 'Move down',
      icon: <ArrowDown className="w-3.5 h-3.5" />,
      disabled: !opts.canMoveDown,
      onSelect: opts.onMoveDown,
    },
  ];
}
