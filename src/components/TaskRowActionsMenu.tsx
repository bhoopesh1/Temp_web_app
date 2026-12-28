import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';

export interface TaskRowActionItem {
  key: string;
  label: string;
  icon: ReactNode;
  badge?: string | number | null;
  tone?: 'default' | 'accent' | 'warning' | 'danger';
  disabled?: boolean;
  onSelect: () => void;
}

interface TaskRowActionsMenuProps {
  items: TaskRowActionItem[];
  ariaLabel: string;
  size?: 'sm' | 'md';
}

export function TaskRowActionsMenu({
  items,
  ariaLabel,
  size = 'md',
}: TaskRowActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });

  const visibleItems = items.filter(Boolean);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const updatePosition = () => {
      const btn = triggerRef.current;
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      const menuWidth = 208;
      const estimatedHeight = visibleItems.length * 36 + 12;
      const spaceBelow = window.innerHeight - rect.bottom;
      const openUp = spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight + 12;
      const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
      const top = openUp ? rect.top - 6 : rect.bottom + 6;
      setPos({ top, left, openUp });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, visibleItems.length]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown, true);
    document.addEventListener('touchstart', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown, true);
      document.removeEventListener('touchstart', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  const btnPadding = size === 'sm' ? 'p-1.5' : 'p-2';
  const iconSize = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  const toneClasses: Record<NonNullable<TaskRowActionItem['tone']>, string> = {
    default:
      'text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#F1F4FA] dark:hover:bg-[#272D3B]',
    accent:
      'text-[#4772FA] dark:text-[#6C92FF] hover:bg-[#EDF2FF] dark:hover:bg-[#1E2A4A]',
    warning:
      'text-[#D97706] dark:text-[#FBBF24] hover:bg-[#FEF3C7]/70 dark:hover:bg-[#3B2E12]',
    danger:
      'text-[#E13B44] dark:text-[#FF6B72] hover:bg-[#FDE8E9] dark:hover:bg-[#491C22]',
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Task options"
        className={`${btnPadding} rounded-lg transition-colors cursor-pointer ${
          open
            ? 'bg-[#E5E9F2] dark:bg-[#2E3442] text-[#4772FA] dark:text-[#6C92FF]'
            : 'text-[#5E6678] dark:text-[#9CA5B4] hover:bg-[#E5E9F2] dark:hover:bg-[#2E3442] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
        }`}
      >
        <MoreVertical className={iconSize} />
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: `${pos.top}px`,
              left: `${pos.left}px`,
              transform: pos.openUp ? 'translateY(-100%)' : 'none',
            }}
            className="z-[90] w-52 rounded-xl border border-[#DCE2EC] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] shadow-xl py-1.5"
          >
            {visibleItems.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={(e) => {
                  e.stopPropagation();
                  if (item.disabled) return;
                  setOpen(false);
                  item.onSelect();
                }}
                className={`w-full px-3 py-2 text-left text-xs font-medium flex items-center justify-between gap-2.5 transition-colors ${
                  item.disabled
                    ? 'opacity-40 cursor-not-allowed text-[#5E6678] dark:text-[#9CA5B4]'
                    : `cursor-pointer ${toneClasses[item.tone ?? 'default']}`
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <span className="shrink-0 opacity-85">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge !== null && item.badge !== '' && (
                  <span className="text-[10px] font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] shrink-0">
                    {item.badge}
                  </span>
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
