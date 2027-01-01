import { ModifierModule } from '../../engine/modules.ts';
import { RuntimeContext } from '../../engine/composition.ts';

/**
 * Universal :drag Modifier.
 * Injects delta ($dx, $dy) and absolute ($x, $y) pointer coordinates into the evaluation scope.
 * Automatically handles pointer capture for robust off-element tracking.
 */
export const dragModifier: ModifierModule = {
  name: 'drag',
  handle: (payload: any, _element: HTMLElement, _argument: string, _runtime: RuntimeContext) => {
     return payload;
  },

  interceptPipeline: (evaluate: RuntimeContext['evaluate'], element: HTMLElement, _argument: string, _runtime: RuntimeContext) => {
    let startX = 0;
    let startY = 0;
    let isDragging = false;
    let activePointerId: number | null = null;

    return (el, expression, extras) => {
      // Injects $drag helper into the evaluation scope
      return evaluate(el, expression, {
        ...extras,
        $drag: {
          start: (e: PointerEvent) => {
            if (e.isPrimary === false) return;
            try { element.setPointerCapture(e.pointerId); } catch { /* ignore */ }
            startX = e.clientX;
            startY = e.clientY;
            activePointerId = e.pointerId;
            isDragging = true;
          },
          move: (e: PointerEvent) => {
            if (!isDragging || (activePointerId !== null && e.pointerId !== activePointerId)) return null;
            return {
              dx: e.clientX - startX,
              dy: e.clientY - startY,
              x: e.clientX,
              y: e.clientY
            };
          },
          stop: (e: PointerEvent) => {
            if (activePointerId !== null && e.pointerId !== activePointerId) return;
            isDragging = false;
            try { element.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
            activePointerId = null;
          }
        }
      });
    };
  }
};

export default dragModifier;
