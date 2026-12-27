import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { AlertTriangle } from 'lucide-react';

interface UseModalDismissGuardOptions {
  isDirty: boolean;
  onClose: () => void;
  enabled?: boolean;
  busy?: boolean;
}

export interface ModalDismissGuard {
  isConfirmOpen: boolean;
  handleBackdropMouseDown: (e: MouseEvent<HTMLElement>) => void;
  handleBackdropClick: (e: MouseEvent<HTMLElement>) => void;
  handleRequestClose: () => void;
  cancelClose: () => void;
  confirmDiscard: () => void;
}

// Tracks open guarded dialogs in mount/enable order so Escape only affects the topmost one.
const activeGuardStack: symbol[] = [];

/**
 * Shared dismiss guard for modals, dialogs, and anchored popovers.
 * - Clean state (!isDirty): tapping outside, pressing Escape, or clicking X closes immediately.
 * - Dirty state (isDirty): tapping outside does nothing; clicking X/Cancel or pressing Escape
 *   opens an in-app confirmation prompt before discarding unsaved input.
 */
export function useModalDismissGuard({
  isDirty,
  onClose,
  enabled = true,
  busy = false,
}: UseModalDismissGuardOptions): ModalDismissGuard {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const mouseDownOnBackdropRef = useRef(false);
  const guardIdRef = useRef<symbol | null>(null);
  if (guardIdRef.current === null) {
    guardIdRef.current = Symbol('modal-dismiss-guard');
  }

  const isDirtyRef = useRef(isDirty);
  const busyRef = useRef(busy);
  const onCloseRef = useRef(onClose);
  const confirmOpenRef = useRef(isConfirmOpen);

  isDirtyRef.current = isDirty;
  busyRef.current = busy;
  onCloseRef.current = onClose;
  confirmOpenRef.current = isConfirmOpen;

  useEffect(() => {
    if (!enabled) {
      setIsConfirmOpen(false);
      mouseDownOnBackdropRef.current = false;
      return;
    }

    const id = guardIdRef.current!;
    activeGuardStack.push(id);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (activeGuardStack[activeGuardStack.length - 1] !== id) return;
      if (confirmOpenRef.current) {
        e.stopPropagation();
        setIsConfirmOpen(false);
        return;
      }
      if (busyRef.current) return;
      if (isDirtyRef.current) {
        e.stopPropagation();
        setIsConfirmOpen(true);
      } else {
        e.stopPropagation();
        onCloseRef.current();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      const idx = activeGuardStack.lastIndexOf(id);
      if (idx !== -1) activeGuardStack.splice(idx, 1);
    };
  }, [enabled]);

  const handleBackdropMouseDown = useCallback((e: MouseEvent<HTMLElement>) => {
    mouseDownOnBackdropRef.current = e.target === e.currentTarget;
  }, []);

  const handleBackdropClick = useCallback((e: MouseEvent<HTMLElement>) => {
    const startedOnBackdrop = mouseDownOnBackdropRef.current;
    mouseDownOnBackdropRef.current = false;
    if (!startedOnBackdrop || e.target !== e.currentTarget) return;
    if (busyRef.current || confirmOpenRef.current) return;
    // Only dismiss on backdrop tap when no input has been given
    if (!isDirtyRef.current) {
      onCloseRef.current();
    }
  }, []);

  const handleRequestClose = useCallback(() => {
    if (busyRef.current) return;
    if (isDirtyRef.current) {
      setIsConfirmOpen(true);
    } else {
      onCloseRef.current();
    }
  }, []);

  const cancelClose = useCallback(() => {
    setIsConfirmOpen(false);
  }, []);

  const confirmDiscard = useCallback(() => {
    setIsConfirmOpen(false);
    onCloseRef.current();
  }, []);

  return {
    isConfirmOpen,
    handleBackdropMouseDown,
    handleBackdropClick,
    handleRequestClose,
    cancelClose,
    confirmDiscard,
  };
}

interface DiscardConfirmDialogProps {
  open: boolean;
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  secondaryAction?: {
    label: string;
    onClick: () => void;
  };
  onCancel: () => void;
  onConfirm: () => void;
}

export function DiscardConfirmDialog({
  open,
  title = 'Discard unsaved changes?',
  message = 'You have entered changes in this window. If you close it now, your unsaved input will be lost.',
  confirmLabel = 'Discard & close',
  cancelLabel = 'Keep editing',
  secondaryAction,
  onCancel,
  onConfirm,
}: DiscardConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="discard-confirm-title"
      data-discard-confirm="true"
      onMouseDown={(e) => {
        e.stopPropagation();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onCancel();
      }}
      className="cadence-backdrop fixed inset-0 z-[80] bg-[#111318]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="cadence-modal w-full max-w-md bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2E3442] rounded-2xl shadow-xl p-5 space-y-4"
      >
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#FDE8E9] dark:bg-[#561B21] text-[#E13B44] dark:text-[#FF6B72] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div className="space-y-1 min-w-0">
            <h3
              id="discard-confirm-title"
              className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]"
            >
              {title}
            </h3>
            <p className="text-xs leading-relaxed text-[#5E6678] dark:text-[#A2ABB9]">
              {message}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              className="px-3.5 py-2 rounded-xl border border-[#C7D6FE] dark:border-[#3A4D7C] bg-[#EEF3FF] dark:bg-[#1E2A4A] hover:bg-[#E1EAFF] dark:hover:bg-[#26365E] text-xs font-medium text-[#2F5BE3] dark:text-[#A8C0FF] whitespace-nowrap cursor-pointer mr-auto"
            >
              {secondaryAction.label}
            </button>
          )}
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            className="px-3.5 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-3.5 py-2 rounded-xl bg-[#E13B44] hover:bg-[#C82E36] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
