import { useRef, type MouseEvent, type TouchEvent } from 'react';

interface DoubleTapOptions {
  /** Maximum milliseconds between two taps on touch devices. Default: 320ms. */
  delayMs?: number;
  /** Ignore double-taps originating inside nested interactive controls. */
  ignoreInteractiveTargets?: boolean;
}

const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, label, [role="button"], [role="checkbox"]';

function isIgnoredTarget(target: EventTarget | null, ignoreInteractive: boolean): boolean {
  if (!ignoreInteractive) return false;
  const el = target as HTMLElement | null;
  return Boolean(el?.closest?.(INTERACTIVE_SELECTOR));
}

/**
 * List-safe double-tap hook that tracks per-item touch taps in a single ref map
 * so it can be called once per component and reused across any `.map()` rows.
 */
export function useDoubleTapList(options: DoubleTapOptions = {}) {
  const delayMs = options.delayMs ?? 320;
  const ignoreInteractive = options.ignoreInteractiveTargets ?? true;
  const lastTapMapRef = useRef<Map<string, { time: number; x: number; y: number }>>(new Map());

  return function getHandlers<T extends HTMLElement = HTMLElement>(
    itemKey: string,
    onDoubleTap: (() => void) | undefined,
  ): {
    onDoubleClick?: (e: MouseEvent<T>) => void;
    onTouchEnd?: (e: TouchEvent<T>) => void;
  } {
    if (!onDoubleTap) return {};

    return {
      onDoubleClick: (e: MouseEvent<T>) => {
        if (isIgnoredTarget(e.target, ignoreInteractive)) return;
        e.stopPropagation();
        onDoubleTap();
      },
      onTouchEnd: (e: TouchEvent<T>) => {
        if (isIgnoredTarget(e.target, ignoreInteractive)) return;
        if (e.changedTouches.length !== 1) return;
        const touch = e.changedTouches[0];
        const now = Date.now();
        const prev = lastTapMapRef.current.get(itemKey);
        if (
          prev &&
          now - prev.time > 40 &&
          now - prev.time <= delayMs &&
          Math.abs(touch.clientX - prev.x) < 28 &&
          Math.abs(touch.clientY - prev.y) < 28
        ) {
          lastTapMapRef.current.delete(itemKey);
          e.preventDefault();
          e.stopPropagation();
          onDoubleTap();
        } else {
          lastTapMapRef.current.set(itemKey, { time: now, x: touch.clientX, y: touch.clientY });
        }
      },
    };
  };
}
