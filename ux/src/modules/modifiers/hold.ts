/**
 * Nexus-UX Hold Modifier (_hold)
 *
 * Delays event handler execution until the element is held down for a specified duration (default 500ms).
 * Cancels automatically if released (pointerup, touchend) or moved away (pointerleave, touchcancel) before wait.
 *
 * Usage:
 *   `data-on-pointerdown_hold="expression"` — default 500ms hold
 *   `data-on-pointerdown_hold-750="expression"` — 750ms hold
 *   `data-on-click_hold.cancel="expression"` — cancel active hold timer
 */

import { createTimerModifier, clearTimer } from '../../engine/utils/timer.ts';

export const holdModifier = createTimerModifier(
  'hold',
  500,
  (run, wait, _el, rec, map, e?: Event) => {
    clearTimer(rec);

    const startX = (e as PointerEvent | undefined)?.clientX ?? (e as TouchEvent | undefined)?.touches?.[0]?.clientX ?? null;
    const startY = (e as PointerEvent | undefined)?.clientY ?? (e as TouchEvent | undefined)?.touches?.[0]?.clientY ?? null;
    const TOUCH_SLOP_PX = 10;

    const onMove = (moveEvt: Event) => {
      if (startX === null || startY === null) return;
      const cx = (moveEvt as PointerEvent).clientX ?? (moveEvt as TouchEvent).touches?.[0]?.clientX;
      const cy = (moveEvt as PointerEvent).clientY ?? (moveEvt as TouchEvent).touches?.[0]?.clientY;
      if (typeof cx === 'number' && typeof cy === 'number') {
        if (Math.hypot(cx - startX, cy - startY) > TOUCH_SLOP_PX) {
          cleanup();
        }
      }
    };

    const cleanup = () => {
      if (rec.timer) {
        clearTimeout(rec.timer);
        rec.timer = null;
      }
      map.delete('hold');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('pointerup', cleanup);
      window.removeEventListener('pointercancel', cleanup);
      window.removeEventListener('pointerleave', cleanup);
      window.removeEventListener('touchend', cleanup);
      window.removeEventListener('touchcancel', cleanup);
    };

    rec.timer = setTimeout(() => {
      cleanup();
      run();
    }, wait) as unknown as number;
    rec.cleanup = cleanup;
    map.set('hold', rec);

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('pointerup', cleanup, { once: true });
    window.addEventListener('pointercancel', cleanup, { once: true });
    window.addEventListener('pointerleave', cleanup, { once: true });
    window.addEventListener('touchend', cleanup, { once: true });
    window.addEventListener('touchcancel', cleanup, { once: true });
  },
  {
    onCancel: (_target, map) => {
      const rec = map.get('hold');
      if (rec?.cleanup) {
        rec.cleanup();
      }
      map.delete('hold');
    }
  }
);

export default holdModifier;
