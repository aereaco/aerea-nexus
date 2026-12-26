import { ref, type Ref } from '../../engine/reactivity.ts';
import { CLEANUP_FUNCTIONS_KEY } from '../../engine/consts.ts';
import { observeElementResize } from '../../engine/observers.ts';
import type { ScopeModule } from '../../engine/modules.ts';
import { getMediaSignal } from './media.ts';

interface ContainerConstraint {
  dim: 'width' | 'height';
  op: 'min' | 'max' | 'eq';
  px: number;
}

function parseContainerQuery(query: string): ContainerConstraint[] {
  const out: ContainerConstraint[] = [];
  const re = /\(\s*(min-width|max-width|width|min-height|max-height|height)\s*:\s*([0-9.]+)\s*(px|rem|em)?\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(query)) !== null) {
    const prop = m[1].toLowerCase();
    const rawVal = parseFloat(m[2]);
    const unit = (m[3] || 'px').toLowerCase();
    const px = unit === 'rem' || unit === 'em' ? rawVal * 16 : rawVal;
    const dim = prop.endsWith('height') ? 'height' : 'width';
    const op = prop.startsWith('min-') ? 'min' : prop.startsWith('max-') ? 'max' : 'eq';
    out.push({ dim, op, px });
  }
  return out;
}

function evaluateConstraints(constraints: ContainerConstraint[], width: number, height: number): boolean {
  if (constraints.length === 0) return false;
  for (const c of constraints) {
    const v = c.dim === 'width' ? width : height;
    if (c.op === 'min' && v < c.px) return false;
    if (c.op === 'max' && v > c.px) return false;
    if (c.op === 'eq' && Math.round(v) !== Math.round(c.px)) return false;
  }
  return true;
}

interface ContainerEntry {
  queries: Map<string, { constraints: ContainerConstraint[]; signal: Ref<boolean> }>;
  unobserve: () => void;
}

const containerRegistry = new WeakMap<Element, ContainerEntry>();
const activeCleanups = new Set<() => void>();

/**
 * Container Scope (`@container('(min-width: 300px)')`):
 * Uses the engine's single shared ResizeObserver (`observeElementResize`) with
 * deterministic per-element teardown bound to `CLEANUP_FUNCTIONS_KEY`.
 */
export const getContainerSignal = (query: string, element?: Element): Ref<boolean> => {
  if (!element || !(element instanceof Element)) {
    return getMediaSignal(query);
  }

  let entry = containerRegistry.get(element);
  if (!entry) {
    const queries = new Map<string, { constraints: ContainerConstraint[]; signal: Ref<boolean> }>();
    const unobserve = observeElementResize(element, (resizeEntry) => {
      const box = resizeEntry.contentRect;
      const w = box ? box.width : (element as HTMLElement).clientWidth || 0;
      const h = box ? box.height : (element as HTMLElement).clientHeight || 0;
      queries.forEach(({ constraints, signal }) => {
        const next = evaluateConstraints(constraints, w, h);
        if (signal.value !== next) signal.value = next;
      });
    });

    const cleanup = () => {
      unobserve();
      containerRegistry.delete(element);
      activeCleanups.delete(cleanup);
    };
    activeCleanups.add(cleanup);

    const enhanced = element as any;
    if (!enhanced[CLEANUP_FUNCTIONS_KEY]) enhanced[CLEANUP_FUNCTIONS_KEY] = new Map();
    enhanced[CLEANUP_FUNCTIONS_KEY].set('__containerScope__', cleanup);

    entry = { queries, unobserve: cleanup };
    containerRegistry.set(element, entry);
  }

  const existing = entry.queries.get(query);
  if (existing) return existing.signal;

  const constraints = parseContainerQuery(query);
  const rect = typeof element.getBoundingClientRect === 'function' ? element.getBoundingClientRect() : null;
  const initW = rect?.width || (element as HTMLElement).clientWidth || 0;
  const initH = rect?.height || (element as HTMLElement).clientHeight || 0;
  const signal = ref<boolean>(evaluateConstraints(constraints, initW, initH));
  entry.queries.set(query, { constraints, signal });
  return signal;
};

export const dispose = (): void => {
  activeCleanups.forEach((fn) => fn());
  activeCleanups.clear();
};

export const scopeRule = (q: string, body: () => any, el?: Element) =>
  getContainerSignal(q, el).value ? body() : undefined;

export const containerScopeModule: ScopeModule = {
  name: 'container',
  rule: 'container',
  scopeRule,
};

export default containerScopeModule;
