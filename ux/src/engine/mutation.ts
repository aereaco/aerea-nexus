import { ObserverModule } from './modules.ts';
import { RuntimeContext } from './composition.ts';
import { NexusEnhancedElement, ownership } from './reactivity.ts';
import { reportError, errMsg, handleDebugAttributeChange } from './debug.ts';
import { CLEANUP_FUNCTIONS_KEY, RUN_EFFECT_RUNNERS_KEY, MARKER_KEY, HYDRATING_KEY } from './consts.ts';
import { teardownSubtree } from './reconciler.ts';
import { stylesheet, markExternalStylesSettled } from '../modules/attributes/stylesheet.ts';
import { corePredictiveEngine } from './predictive.ts';
import { advanceEvalFrame } from './scheduler.ts';

// Module-level state for cross-batch move detection
const movedNodes = new WeakSet<HTMLElement>();
const movedNodeTimers = new Map<HTMLElement, number>();

function isExternalOverlay(node: HTMLElement): boolean {
  if (typeof node.closest === 'function') {
    return Boolean(node.closest('[id*="preact-"], [id*="jetski"], [id*="webpack-"], [id*="chrome-extension"]'));
  }
  return false;
}

function shouldIgnoreNode(node: HTMLElement): boolean {
  return Boolean(node.closest && node.closest('[data-ignore], pre, code'));
}

const mutationObserverModule: ObserverModule = {
  name: 'mutationObserver',
  observerType: 'MutationObserver',
  observe: (el: HTMLElement, context: RuntimeContext) => {
    try {
      let isProcessing = false;
      const observer = new MutationObserver((mutationsList) => {
        if (isProcessing) return;
        isProcessing = true;

        const addedThisBatch = new Set<HTMLElement>();
        let hasChildListMutations = false;
        const now = performance.now();

        // Pre-pass: classify and collect all valid added nodes once per batch
        for (const mutation of mutationsList) {
          if (mutation.type === 'childList') {
            hasChildListMutations = true;
            // Skip children of a component root currently undergoing cooperative
            // hydration so MutationObserver cannot race or double-walk its subtree.
            if ((mutation.target as unknown as Record<symbol, unknown>)?.[HYDRATING_KEY]) continue;
            const added = mutation.addedNodes;
            for (let i = 0; i < added.length; i++) {
              const node = added[i];
              if (node instanceof HTMLElement) {
                if (addedThisBatch.has(node)) continue;
                if (isExternalOverlay(node)) continue;
                if (shouldIgnoreNode(node)) continue;
                addedThisBatch.add(node);
              }
            }
          }
        }

        // Invalidate scope-stack and scheduler-domain frame caches on DOM structure changes
        if (hasChildListMutations) {
          advanceEvalFrame();
        }

        if (addedThisBatch.size > 0) {
          corePredictiveEngine.onNodesAdded(addedThisBatch);
        }

        // Purge stale moved node entries (>2 frames old ≈ 32ms)
        for (const [node, ts] of movedNodeTimers) {
          if (now - ts > 32) {
            movedNodeTimers.delete(node);
            movedNodes.delete(node);
          }
        }

        try {
          // Process classified added nodes once (avoiding redundant closest() and style adoption)
          addedThisBatch.forEach(node => {
            const enhancedTarget = node as NexusEnhancedElement;
            if (enhancedTarget[MARKER_KEY] && enhancedTarget[CLEANUP_FUNCTIONS_KEY]) {
              // Moved/already-initialized node: only adopt styles if needed
              stylesheet.adoptSingleElement(node);
              return;
            }
            context.processElement(node);
          });

          for (const mutation of mutationsList) {
            if (mutation.type === 'childList') {
              if (mutation.removedNodes.length > 0) {
                mutation.removedNodes.forEach(node => {
                  if (node instanceof Element) {
                    if (node instanceof HTMLElement && isExternalOverlay(node)) return;
                    if (node.isConnected || addedThisBatch.has(node as HTMLElement) || movedNodes.has(node as HTMLElement)) return;

                    teardownSubtree(node, true);
                  }
                });
              }

              // NOTE: Removed RUN_EFFECT_RUNNERS_KEY pulse here.
              // Pulsing parent effects on childList mutations created microtask storms:
              //   textContent change → childList mutation → RUN_EFFECT_RUNNERS_KEY
              //   → effect re-runs → textContent change → childList mutation → ∞
              // The data-for module handles its own re-rendering via Vue effects.
              // New elements are processed by processElement() above (line 41).
              // Element cleanup is handled by the removedNodes loop above.
            } else if (mutation.type === 'attributes') {
              const target = mutation.target as HTMLElement;
              if (!target) return;
              if (shouldIgnoreNode(target)) return;
              const attrName = mutation.attributeName;

              if (attrName === 'class') {
                stylesheet.adoptClassListFast(target);
              } else if (attrName === 'data-theme') {
                context.adoptStyle(target);
                if (target === document.documentElement) {
                  markExternalStylesSettled();
                }
              }

              if (attrName === 'data-debug') {
                handleDebugAttributeChange(target, context);
              }

              // Skip framework-managed attributes entirely.
              // Effects that write these attributes are already scheduled via
              // Vue's reactive system. Re-running them here via
              // RUN_EFFECT_RUNNERS_KEY creates a dual-path feedback loop:
              //   effect → setAttribute → observer → RUN_EFFECT_RUNNERS_KEY
              //   → effect → setAttribute → observer → ∞
              if (attrName === 'style' || attrName === 'draggable' ||
                  attrName?.startsWith('data-') || attrName?.startsWith('nexus-')) return;

              // For non-framework attributes (e.g. third-party library changes),
              // notify borrowers only — NOT the element's own effects.
              // This preserves cross-element ownership tracking while avoiding
              // the setAttribute→observer→effect→setAttribute infinite loop.
              const borrows = ownership.getBorrowers(target);
              borrows.forEach(borrow => {
                const borrower = borrow.borrower as NexusEnhancedElement;
                try {
                  borrower[RUN_EFFECT_RUNNERS_KEY]?.();
                } catch (err) {
                  console.error(
                    `[Nexus Isolation] Borrower <${(borrower as HTMLElement).tagName}> ` +
                    `failed during ownership pulse from <${target.tagName}>:`, err
                  );
                }
              });
            }
          }

          // Dispatch event once per batch to notify modules (like Predictive Engine) that DOM structure has changed
          if (hasChildListMutations) {
            document.dispatchEvent(new CustomEvent('ux:dom-mutated', { bubbles: true }));
          }

          // Track moved nodes for cross-batch stability
          addedThisBatch.forEach(node => {
            movedNodes.add(node);
            movedNodeTimers.set(node, performance.now());
          });
        } finally {
          isProcessing = false;
        }
      });

      observer.observe(el, { childList: true, subtree: true, attributes: true });
      return () => observer.disconnect();

    } catch (e) {
      reportError(new Error(`Failed to init MutationObserver: ${errMsg(e)}`), el);
    }
  },
};

export default mutationObserverModule;
