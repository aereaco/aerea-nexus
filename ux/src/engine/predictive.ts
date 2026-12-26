/**
 * Nexus-UX Core 4D Predictive Engine
 *
 * Tracks 4D trajectory velocity across mouse, touch, stylus, keyboard focus,
 * and connected gamepads, offloading trajectory projection to the Web Worker
 * on Tier 2/3 devices with a zero-allocation AABB fallback.
 */

import { cacheEngine } from './cache.ts';
import { topology } from './topology.ts';

interface Point { x: number; y: number; z: number; t: number; }
interface CandidateRect { id: number; left: number; top: number; width: number; height: number; }

const WARM_PREFIXES = ['/_pages/', '/_components/', '/_assets/', '_pages/', '_components/', '_assets/'];

export class CorePredictiveEngine {
  private history: Point[] = [];
  private candidateMap = new Map<number, HTMLElement>();
  private candidateRects: CandidateRect[] = [];
  private cleanupFns: (() => void)[] = [];
  private activePredictiveNodes = new Set<HTMLElement>();
  private prewarmManifest = new Set<string>();
  private velocity = { x: 0, y: 0, z: 0, t: 1 };
  private quadtreeDebounce: number | null = null;
  private fadeTimer: number | null = null;
  private prewarmHook: ((ref: string) => void) | null = null;

  constructor() {
    if (typeof window !== 'undefined') this.init();
  }

  private scheduleCandidateRebuild() {
    if (this.quadtreeDebounce !== null || typeof window === 'undefined') return;
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    const run = () => { this.quadtreeDebounce = null; this.rebuildCandidates(); };
    this.quadtreeDebounce = ric ? ric(run, { timeout: 1000 }) : (window.setTimeout(run, 200) as unknown as number);
  }

  private init() {
    this.rebuildCandidates();
    if (typeof window === 'undefined') return;

    const onDomMutated = () => this.scheduleCandidateRebuild();
    document.addEventListener('ux:dom-mutated', onDomMutated, { passive: true });

    let predictionRaf: number | null = null;
    const schedulePrediction = () => {
      if (predictionRaf !== null) return;
      predictionRaf = requestAnimationFrame(() => {
        predictionRaf = null;
        this.processPrediction();
      });
    };

    const record = (x: number, y: number, z = 0) => {
      this.history.push({ x, y, z, t: performance.now() });
      if (this.history.length > 5) this.history.shift();
      schedulePrediction();
    };

    const onMouseMove = (e: MouseEvent) => record(e.clientX, e.clientY);
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      const el = document.elementFromPoint(t.clientX, t.clientY);
      if (el instanceof HTMLElement) this.prewarmElement(el);
      record(t.clientX, t.clientY);
    };
    const onTouchMove = (e: TouchEvent) => { const t = e.touches[0]; if (t) record(t.clientX, t.clientY); };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'pen') record(e.clientX, e.clientY, e.pressure ? e.pressure * 10 : 1);
    };
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (t instanceof HTMLElement && !(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement)) {
        this.prewarmElement(t);
      }
    };

    let gamepadTimer: number | null = null;
    let connectedGamepads = 0;
    const pollGamepad = () => {
      if (connectedGamepads <= 0) { gamepadTimer = null; return; }
      for (const gp of navigator.getGamepads?.() || []) {
        if (gp && (gp.buttons.some((b) => b.pressed) || gp.axes.some((a) => Math.abs(a) > 0.2))) {
          if (document.activeElement instanceof HTMLElement) this.prewarmElement(document.activeElement);
        }
      }
      gamepadTimer = requestAnimationFrame(pollGamepad);
    };
    const onGamepadConnected = () => { if (++connectedGamepads > 0 && gamepadTimer === null) gamepadTimer = requestAnimationFrame(pollGamepad); };
    const onGamepadDisconnected = () => { connectedGamepads = Math.max(0, connectedGamepads - 1); };

    const winEvents: [string, EventListener][] = [
      ['gamepadconnected', onGamepadConnected],
      ['gamepaddisconnected', onGamepadDisconnected],
      ['mousemove', onMouseMove as EventListener],
      ['touchstart', onTouchStart as EventListener],
      ['touchmove', onTouchMove as EventListener],
      ['pointermove', onPointerMove as EventListener],
      ['focusin', onFocusIn as EventListener],
    ];
    for (const [ev, fn] of winEvents) window.addEventListener(ev, fn, { passive: true });

    this.cleanupFns.push(() => {
      document.removeEventListener('ux:dom-mutated', onDomMutated);
      for (const [ev, fn] of winEvents) window.removeEventListener(ev, fn);
      if (predictionRaf !== null) cancelAnimationFrame(predictionRaf);
      if (gamepadTimer !== null) cancelAnimationFrame(gamepadTimer);
      if (this.quadtreeDebounce !== null) {
        const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
        cic ? cic(this.quadtreeDebounce) : clearTimeout(this.quadtreeDebounce);
      }
    });
  }

  extractTargetUrls(el: HTMLElement): string[] {
    const urls: string[] = [];
    for (const attr of ['href', 'src', 'action', 'data-route-link']) {
      const v = el.getAttribute(attr);
      if (v) urls.push(v);
    }
    if (el.tagName === 'OBJECT') {
      const d = el.getAttribute('data');
      if (d) urls.push(d);
    }
    const srcset = el.getAttribute('srcset');
    if (srcset) {
      for (const part of srcset.split(',')) {
        const tok = part.trim().split(/\s+/)[0];
        if (tok) urls.push(tok);
      }
    }
    const comp = el.getAttribute('data-component') || el.getAttribute('data-component-path');
    if (comp && !el.hasAttribute('data-route')) {
      const t = comp.trim();
      if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) {
        urls.push(t.slice(1, -1).trim());
      } else if (!/[ |&]/.test(t) && (t.startsWith('/') || t.endsWith('.html') || t.endsWith('.md'))) {
        urls.push(t);
      }
    }
    const out = new Set<string>();
    for (const raw of urls) {
      const c = raw.trim();
      if (WARM_PREFIXES.some((p) => c.startsWith(p))) out.add(c);
    }
    return Array.from(out);
  }

  private rebuildCandidates() {
    this.candidateMap.clear();
    this.candidateRects = [];
    if (typeof document === 'undefined') return;
    const candidates = document.querySelectorAll('a,button,input,[href],[data-route-link],[data-component],[data-on-click]');
    const isLowTier = topology.getTier() < 2;
    let nextId = 1;
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (!(el instanceof HTMLElement)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const id = nextId++;
      this.candidateMap.set(id, el);
      this.candidateRects.push({ id, left: r.left, top: r.top, width: r.width, height: r.height });
      if (isLowTier && !(el as any).__nxsPrewarmAttached) {
        const onEnter = () => this.prewarmElement(el);
        (el as any).__nxsPrewarmAttached = true;
        el.addEventListener('pointerenter', onEnter, { passive: true });
        this.cleanupFns.push(() => {
          el.removeEventListener('pointerenter', onEnter);
          delete (el as any).__nxsPrewarmAttached;
        });
      }
    }
  }

  private applyPredictiveNodes(next: Set<HTMLElement>) {
    next.forEach((n) => { if (!this.activePredictiveNodes.has(n)) this.prewarmElement(n); });
    this.activePredictiveNodes.forEach((n) => {
      if (!next.has(n)) {
        n.classList.remove('nexus-predictive-warm');
        n.dispatchEvent(new CustomEvent('nexus:predictive-cool'));
      }
    });
    this.activePredictiveNodes = next;
  }

  private async processPrediction() {
    if (this.history.length < 3 || topology.getTier() < 2) return;

    try {
      const result = await topology.executeTask<{ matchedIds: number[] }>('PREDICT_TRAJECTORY', {
        history: this.history,
        candidates: this.candidateRects,
      });
      if (result?.matchedIds) {
        const next = new Set<HTMLElement>();
        for (let i = 0; i < result.matchedIds.length; i++) {
          const el = this.candidateMap.get(result.matchedIds[i]);
          if (el) next.add(el);
        }
        this.applyPredictiveNodes(next);
        return;
      }
    } catch { /* fallback to local AABB */ }

    const p0 = this.history[this.history.length - 3];
    const p2 = this.history[this.history.length - 1];
    const dt = (p2.t - p0.t) / 1000;
    if (dt <= 0) return;

    const vx = (p2.x - p0.x) / dt;
    const vy = (p2.y - p0.y) / dt;
    const speed = Math.hypot(vx, vy);
    this.velocity = { x: vx, y: vy, z: 0, t: dt };

    if (this.fadeTimer) clearTimeout(this.fadeTimer);
    this.fadeTimer = setTimeout(() => { this.velocity = { x: 0, y: 0, z: 0, t: 1 }; }, 150) as unknown as number;
    if (speed < 50) return;

    const projX = p2.x + vx * 0.15;
    const projY = p2.y + vy * 0.15;
    const minX = Math.min(p2.x, projX) - 20;
    const minY = Math.min(p2.y, projY) - 20;
    const maxX = Math.max(p2.x, projX) + 20;
    const maxY = Math.max(p2.y, projY) + 20;

    const next = new Set<HTMLElement>();
    for (let i = 0; i < this.candidateRects.length; i++) {
      const c = this.candidateRects[i];
      const cx = c.left + c.width / 2;
      const cy = c.top + c.height / 2;
      if (cx >= minX && cx <= maxX && cy >= minY && cy <= maxY) {
        const el = this.candidateMap.get(c.id);
        if (el) next.add(el);
      }
    }
    this.applyPredictiveNodes(next);
  }

  private prewarmElement(el: HTMLElement) {
    el.classList.add('nexus-predictive-warm');
    el.dispatchEvent(new CustomEvent('nexus:predictive-warm', { detail: { velocity: this.velocity } }));
    for (const url of this.extractTargetUrls(el)) {
      if (!this.prewarmManifest.has(url)) {
        this.prewarmManifest.add(url);
        this.prewarmHook?.(url);
        cacheEngine.fetchWithCache(url, { storage: 'session', responseType: 'text' }).catch(() => {});
      }
    }
  }

  onNodesAdded(nodes: ArrayLike<Node> | Iterable<Node>) {
    if (typeof document === 'undefined') return;
    const list = Array.from(nodes);
    if (list.length === 0) return;
    queueMicrotask(() => {
      const warm = (el: HTMLElement) => {
        for (const url of this.extractTargetUrls(el)) {
          if (!this.prewarmManifest.has(url)) {
            this.prewarmManifest.add(url);
            cacheEngine.fetchWithCache(url, { storage: 'session', responseType: 'text' }).catch(() => {});
          }
        }
      };
      for (const node of list) {
        if (node instanceof HTMLElement) {
          warm(node);
          node.querySelectorAll('[href],[src],[data-component],[data-route-link]').forEach((c) => {
            if (c instanceof HTMLElement) warm(c);
          });
        }
      }
      this.scheduleCandidateRebuild();
    });
  }

  setPrewarmHook(fn: (ref: string) => void) { this.prewarmHook = fn; }

  dispose() {
    if (this.fadeTimer) {
      clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    this.activePredictiveNodes.forEach((n) => n.classList.remove('nexus-predictive-warm'));
    this.activePredictiveNodes.clear();
    this.cleanupFns.forEach((fn) => fn());
    this.cleanupFns = [];
    this.candidateMap.clear();
    this.candidateRects = [];
  }
}

export const corePredictiveEngine = new CorePredictiveEngine();
