/**
 * Nexus-UX Native Highlight Directive (`data-highlight` / `data-highlight-<name>`)
 *
 * Declaratively wraps the browser's native CSS Custom Highlight API (`CSS.highlights`,
 * `Highlight`, `TreeWalker`, and `Intl.Segmenter`) inside the reactive ownership graph.
 *
 * Usage:
 *   data-highlight="searchQuery"
 *   data-highlight-search-match="searchTokens"
 *   data-highlight-page-match="{ tokens: activeTokens, ticks: true, onUpdate: (count, ticks) => ... }"
 *
 * ZCZS & Lifecycle Guarantees:
 *   - Zero DOM mutation: highlights are painted directly by the browser's CSS
 *     Custom Highlight API (`::highlight(<name>)`) without wrapping text in <mark> spans.
 *   - Deterministic cleanup: clears timers and removes the CSS highlight entry when
 *     tokens empty or the element is torn down.
 */

import { AttributeModule } from '../../engine/modules.ts';
import { RuntimeContext } from '../../engine/composition.ts';
import { ParsedAttribute } from '../../engine/attributeParser.ts';
import { untrack } from '../../engine/reactivity.ts';

export interface HighlightConfig {
  tokens?: string[] | string;
  query?: string;
  name?: string;
  ticks?: boolean;
  delay?: number;
  minLength?: number;
  onUpdate?: (count: number, ticks: number[]) => void;
}

/**
 * Tokenizes a search query using the native Intl.Segmenter word boundary API,
 * falling back to whitespace splitting when Intl.Segmenter is unavailable.
 */
export function tokenizeSearchQuery(query: string): string[] {
  const q = (query || '').trim();
  if (!q) return [];
  try {
    const IntlAny = Intl as unknown as {
      Segmenter?: new (locale: string, opts: { granularity: string }) => {
        segment(input: string): Iterable<{ segment: string; isWordLike?: boolean }>;
      };
    };
    if (typeof Intl !== 'undefined' && IntlAny.Segmenter) {
      const seg = new IntlAny.Segmenter('en', { granularity: 'word' });
      const out: string[] = [];
      for (const s of seg.segment(q)) {
        if (s.isWordLike) out.push(s.segment.toLowerCase());
      }
      return out;
    }
  } catch {
    // Fallback below
  }
  return q.toLowerCase().split(/\s+/).filter(Boolean);
}

/**
 * Normalizes a string, string[], or HighlightConfig into a clean token array.
 */
function normalizeTokens(input: string | string[] | undefined, minLength: number): string[] {
  if (!input) return [];
  const raw = Array.isArray(input) ? input : tokenizeSearchQuery(String(input));
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const t = String(raw[i] ?? '').trim().toLowerCase();
    if (t.length >= minLength) out.push(t);
  }
  return out;
}

/**
 * Computes scrollbar percentage tick positions for a set of matched Ranges.
 */
function computeScrollTicks(container: HTMLElement, ranges: Range[]): number[] {
  if (ranges.length === 0) return [];
  const scrollEl = container.closest('.overflow-y-auto') || container;
  if (!scrollEl) return [];

  const scrollRect = scrollEl.getBoundingClientRect();
  const scrollH = scrollEl.scrollHeight;
  if (scrollH <= 0) return [];
  const scrollT = scrollEl.scrollTop;

  const ticks: number[] = [];
  for (let i = 0; i < ranges.length; i++) {
    const rect = ranges[i].getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) continue;
    const topInScroll = (rect.top - scrollRect.top) + scrollT;
    const pct = Math.min(99.5, Math.max(0.5, (topInScroll / scrollH) * 100));
    if (!ticks.some((t) => Math.abs(t - pct) < 0.8)) {
      ticks.push(Number(pct.toFixed(1)));
    }
  }
  return ticks;
}

/**
 * Scans text nodes inside `container` and builds native DOM Ranges for all token matches.
 */
export function collectHighlightRanges(container: Node, tokens: string[]): Range[] {
  if (typeof document === 'undefined' || typeof Range === 'undefined' || tokens.length === 0) {
    return [];
  }
  const ranges: Range[] = [];
  const showText = typeof NodeFilter !== 'undefined' ? NodeFilter.SHOW_TEXT : 4;
  const walker = document.createTreeWalker(container, showText, null);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const text = node.textContent;
    if (!text || !text.trim()) continue;
    const lowerText = text.toLowerCase();
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      let pos = 0;
      while ((pos = lowerText.indexOf(token, pos)) !== -1) {
        const range = new Range();
        range.setStart(node, pos);
        range.setEnd(node, pos + token.length);
        ranges.push(range);
        pos += token.length;
      }
    }
  }
  return ranges;
}

const highlightModule: AttributeModule = {
  name: 'highlight',
  attribute: 'highlight',
  metadata: {
    after: ['signal', 'for', 'if', 'component'],
  },
  handle: (
    el: HTMLElement,
    value: string,
    runtime: RuntimeContext,
    parsedAttr?: ParsedAttribute
  ): (() => void) | void => {
    const defaultName = parsedAttr?.argument || 'search-match';
    let timerId: number | null = null;
    let activeHighlightName = defaultName;
    let ownedHighlight: unknown = null;
    let lastCount = 0;
    let lastTicksKey = '';
    let disposed = false;

    const clearHighlight = (name: string) => {
      if (!ownedHighlight) return;
      const mine = ownedHighlight;
      ownedHighlight = null;
      try {
        const cssAny = (globalThis as unknown as { CSS?: { highlights?: Map<string, unknown> } }).CSS;
        // Only delete if our Highlight instance is still the active entry (prevents cross-tab clobbering)
        if (cssAny?.highlights?.get(name) === mine) {
          cssAny.highlights.delete(name);
        }
      } catch {
        // Ignore unsupported environments
      }
    };

    const emitUpdate = (
      cb: ((count: number, ticks: number[]) => void) | undefined,
      count: number,
      ticks: number[],
    ) => {
      if (!cb) return;
      const ticksKey = ticks.length === 0 ? '' : ticks.join(',');
      if (count === lastCount && ticksKey === lastTicksKey) return;
      lastCount = count;
      lastTicksKey = ticksKey;
      // Run side-effect callback untracked so writing global signals inside `with (scope)`
      // never subscribes this highlight effect via Proxy `has` traps (prevents multi-tab ping-pong).
      untrack(() => cb(count, ticks));
    };

    const [, effectCleanup] = runtime.elementBoundEffect(el, () => {
      const evaluated = runtime.evaluate(el, value);

      let highlightName = defaultName;
      let rawTokens: string | string[] | undefined;
      let includeTicks = false;
      let delayMs = 60;
      let minLength = 2;
      let onUpdate: ((count: number, ticks: number[]) => void) | undefined;

      if (typeof evaluated === 'string' || Array.isArray(evaluated)) {
        rawTokens = evaluated as string | string[];
      } else if (evaluated && typeof evaluated === 'object') {
        const cfg = evaluated as HighlightConfig;
        if (cfg.name) highlightName = cfg.name;
        rawTokens = cfg.tokens !== undefined ? cfg.tokens : cfg.query;
        includeTicks = Boolean(cfg.ticks);
        if (typeof cfg.delay === 'number' && cfg.delay >= 0) delayMs = cfg.delay;
        if (typeof cfg.minLength === 'number' && cfg.minLength >= 1) minLength = cfg.minLength;
        if (typeof cfg.onUpdate === 'function') onUpdate = cfg.onUpdate;
      }

      if (activeHighlightName !== highlightName) {
        clearHighlight(activeHighlightName);
        activeHighlightName = highlightName;
      }
      const tokens = normalizeTokens(rawTokens, minLength);

      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }

      if (tokens.length === 0) {
        clearHighlight(highlightName);
        emitUpdate(onUpdate, 0, []);
        return;
      }

      const cssAny = (globalThis as unknown as {
        CSS?: { highlights?: Map<string, unknown> };
        Highlight?: new (...ranges: Range[]) => unknown;
      });
      if (!cssAny.CSS?.highlights || typeof cssAny.Highlight !== 'function') {
        return;
      }

      const runScan = () => {
        timerId = null;
        if (disposed || !el.isConnected) return;
        try {
          const ranges = collectHighlightRanges(el, tokens);
          if (ranges.length > 0) {
            const nextHighlight = new cssAny.Highlight!(...ranges);
            cssAny.CSS!.highlights!.set(highlightName, nextHighlight);
            ownedHighlight = nextHighlight;
            const ticks = includeTicks ? computeScrollTicks(el, ranges) : [];
            emitUpdate(onUpdate, ranges.length, ticks);
            el.dispatchEvent(
              new CustomEvent('ux:highlight', {
                bubbles: true,
                detail: { name: highlightName, count: ranges.length, ticks },
              })
            );
          } else {
            clearHighlight(highlightName);
            emitUpdate(onUpdate, 0, []);
          }
        } catch {
          // Ignore transient Range calculation errors during DOM morphs
        }
      };

      if (delayMs === 0) {
        runScan();
      } else {
        timerId = setTimeout(runScan, delayMs) as unknown as number;
      }
    });

    return () => {
      disposed = true;
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
      clearHighlight(activeHighlightName);
      effectCleanup?.();
    };
  },
};

export default highlightModule;
