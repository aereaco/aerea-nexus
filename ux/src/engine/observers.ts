/**
 * Observer Registry & Coordinator.
 * 
 * Serves as the centralized registry for observer services.
 * The mutation observer module defines itself here.
 * 
 * Note: IntersectionObserver and ResizeObserver are now handled dynamically
 * via singleton multiplexing via bare invocation.
 */

import { ObserverModule } from './modules.ts';
import { RuntimeContext } from './composition.ts';

/**
 * Registry entry: tracks the observer module and any active cleanup functions
 * for elements it has been attached to.
 */
interface ObserverRegistryEntry {
  module: ObserverModule;
  activeCleanups: Map<HTMLElement, () => void>;
}

/**
 * Central Observer Registry.
 * Observer modules register themselves here during engine init.
 * The engine can then attach/detach observers to DOM roots as needed.
 */
const registry = new Map<string, ObserverRegistryEntry>();

/**
 * Register an observer module with the registry.
 */
export function registerObserver(name: string, module: ObserverModule): void {
  registry.set(name, {
    module,
    activeCleanups: new Map(),
  });
}

/**
 * Retrieve a registered observer module by name.
 */
export function getObserver(name: string): ObserverModule | undefined {
  return registry.get(name)?.module;
}

/**
 * Attach a registered observer to an element (typically a root).
 * Enforces single-observer-per-tree semantics: if an ancestor already holds this
 * observer, skips attaching a duplicate; if a descendant held one, promotes it.
 */
export function attachObserver(name: string, el: HTMLElement, runtime: RuntimeContext): (() => void) | undefined {
  const entry = registry.get(name);
  if (!entry) return undefined;

  // Prevent double-attach on the same element or any descendant of an already-observed root
  for (const existing of entry.activeCleanups.keys()) {
    if (existing === el || existing.contains(el)) return undefined;
  }

  // If `el` encloses any previously observed descendant roots, detach them to keep strictly 1 observer
  for (const [existing, existingCleanup] of Array.from(entry.activeCleanups.entries())) {
    if (el.contains(existing)) {
      existingCleanup();
      entry.activeCleanups.delete(existing);
    }
  }

  const cleanup = entry.module.observe(el, runtime);
  if (cleanup) {
    entry.activeCleanups.set(el, cleanup);
    return () => {
      cleanup();
      entry.activeCleanups.delete(el);
    };
  }
  return undefined;
}

/**
 * Returns the number of active attachments for a named observer (for diagnostics & tests).
 */
export function getActiveObserverCount(name: string): number {
  return registry.get(name)?.activeCleanups.size ?? 0;
}

/**
 * Detach a registered observer from a specific element.
 */
export function detachObserver(name: string, el: HTMLElement): void {
  const entry = registry.get(name);
  if (!entry) return;
  const cleanup = entry.activeCleanups.get(el);
  if (cleanup) {
    cleanup();
    entry.activeCleanups.delete(el);
  }
}

// ---------------------------------------------------------------------------
// Engine-Owned Singleton ResizeObserver Registry (strictly owned by src/engine/*)
// ---------------------------------------------------------------------------

type ResizeCallback = (entry: ResizeObserverEntry) => void;
let sharedResizeObserver: ResizeObserver | null = null;
const resizeCallbacks = new Map<Element, Set<ResizeCallback>>();

function ensureSharedResizeObserver(): ResizeObserver | null {
  if (sharedResizeObserver) return sharedResizeObserver;
  if (typeof ResizeObserver === 'undefined') return null;
  sharedResizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const cbs = resizeCallbacks.get(entry.target);
      if (!cbs) continue;
      for (const cb of cbs) {
        try {
          cb(entry);
        } catch {
          // Isolate subscriber faults
        }
      }
    }
  });
  return sharedResizeObserver;
}

/**
 * Subscribes an element to the engine's single shared ResizeObserver.
 * Returns a deterministic per-subscriber teardown function.
 */
export function observeElementResize(el: Element, cb: ResizeCallback): () => void {
  let set = resizeCallbacks.get(el);
  if (!set) {
    set = new Set();
    resizeCallbacks.set(el, set);
    ensureSharedResizeObserver()?.observe(el);
  }
  set.add(cb);

  return () => {
    const existing = resizeCallbacks.get(el);
    if (!existing) return;
    existing.delete(cb);
    if (existing.size === 0) {
      resizeCallbacks.delete(el);
      sharedResizeObserver?.unobserve(el);
    }
  };
}

export function getObservedResizeElementCount(): number {
  return resizeCallbacks.size;
}

/**
 * Dispose of all registered observers, disconnecting everything.
 */
export function disposeObservers(): void {
  registry.forEach(entry => {
    entry.activeCleanups.forEach(cleanup => cleanup());
    entry.activeCleanups.clear();
  });
  registry.clear();

  if (sharedResizeObserver) {
    sharedResizeObserver.disconnect();
    sharedResizeObserver = null;
  }
  resizeCallbacks.clear();
}
