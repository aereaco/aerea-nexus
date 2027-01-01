import { ModifierModule } from '../../engine/modules.ts';
import { RuntimeContext } from '../../engine/composition.ts';

const lastPinchDist = new WeakMap<HTMLElement, number>();

/**
 * Universal _zoom Modifier.
 * Injects $zoom delta and origin into the evaluation scope for wheel and two-finger touch pinch events.
 */
export const zoomModifier: ModifierModule = {
  name: 'zoom',
  handle: (payload: any, _element: HTMLElement, _argument: string, _runtime: RuntimeContext) => { return payload; },

  interceptPipeline: (evaluate: RuntimeContext['evaluate'], element: HTMLElement, _argument: string, _runtime: RuntimeContext) => {
    return (el, expression, extras) => {
      return evaluate(el, expression, {
        ...extras,
        $zoom: (e: WheelEvent | TouchEvent) => {
          if (typeof WheelEvent !== 'undefined' && e instanceof WheelEvent) {
            const delta = e.deltaY;
            return {
              delta: delta > 0 ? 0.9 : 1.1,
              x: e.clientX,
              y: e.clientY
            };
          }
          const touches = (e as TouchEvent)?.touches;
          if (touches && touches.length >= 2) {
            const t0 = touches[0];
            const t1 = touches[1];
            const dx = t1.clientX - t0.clientX;
            const dy = t1.clientY - t0.clientY;
            const dist = Math.hypot(dx, dy);
            const prev = lastPinchDist.get(element);
            lastPinchDist.set(element, dist);
            const ratio = prev && prev > 0 ? Math.max(0.5, Math.min(2.0, dist / prev)) : 1;
            return {
              delta: ratio,
              x: (t0.clientX + t1.clientX) / 2,
              y: (t0.clientY + t1.clientY) / 2
            };
          }
          lastPinchDist.delete(element);
          return { delta: 1, x: 0, y: 0 };
        }
      });
    };
  }
};

export default zoomModifier;
