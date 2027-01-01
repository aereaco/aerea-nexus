/**
 * Universal Native + Overlay Scrollbar Engine for Nexus-UX
 *
 * Zero-copy modern architecture:
 * - Constructable StyleSheets for 100% pre-paint certainty.
 * - CSS Logical Properties (`inset-inline`, `inset-block`) for automatic LTR/RTL mirroring.
 * - Hardware-accelerated GPU transforms (`translateY`/`translateX`).
 * - Self-contained pointer-capture drag coordination.
 * - Exact gutter alignment for search match location ticks.
 * - Instance API (`show`, `hide`, `update`) for tabpanel state management.
 */

import { AttributeModule } from '../../engine/modules.ts';
import { RuntimeContext } from '../../engine/composition.ts';
import { CLEANUP_FUNCTIONS_KEY } from '../../engine/consts.ts';
import { ensureAdoptedStylesheet } from '../../engine/utils/styles.ts';
import { trackPointerDrag } from '../../engine/utils/pointer.ts';

export type ScrollbarMode = 'native' | 'overlay' | 'none';

export interface ScrollbarConfig {
  mode?: ScrollbarMode;
  autohide?: number | boolean;
  thin?: boolean;
  width?: string | number;
  height?: string | number;
  fade?: number | string;
  fadeIn?: number | string;
  fadeOut?: number | string;
  global?: boolean;
}

let globalConfig: ScrollbarConfig = {
  mode: 'overlay',
  autohide: 800,
  thin: true,
  width: '0.625rem',
  height: '0.625rem',
  fade: '0.4s',
  fadeIn: '0.2s',
  fadeOut: '0.4s',
};

export function buildScrollbarCSS(config?: Partial<ScrollbarConfig>): string {
  const cfg = { ...globalConfig, ...config };
  const width = typeof cfg.width === 'number' ? `${cfg.width * 0.25}rem` : (cfg.width || '0.625rem');
  const height = typeof cfg.height === 'number' ? `${cfg.height * 0.25}rem` : (cfg.height || width);
  const fadeOut = typeof cfg.fadeOut === 'number' ? `${cfg.fadeOut}ms` : (cfg.fadeOut || cfg.fade || '0.4s');
  const fadeIn = typeof cfg.fadeIn === 'number' ? `${cfg.fadeIn}ms` : (cfg.fadeIn || '0.2s');

  const S = ':is([style*="overflow"],[data-scrollbar],.overflow-y-auto,.overflow-x-auto,.overflow-auto,.scrollbar-none,.scrollbar-overlay-active)';
  return `${S}{scrollbar-width:none!important}${S}::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}${S}::-webkit-scrollbar-thumb{display:none!important;background:0 0!important}:root,:host,[data-scrollbar_global]{--scrollbar-width:${width};--scrollbar-height:${height};--scrollbar-thumb:color-mix(in srgb,currentColor 30%,transparent);--scrollbar-thumb-hover:color-mix(in srgb,currentColor 50%,transparent);--scrollbar-thumb-active:color-mix(in srgb,currentColor 70%,transparent);--scrollbar-track:transparent;--scrollbar-thumb-radius:9999px;--scrollbar-fade-in:${fadeIn};--scrollbar-fade-out:${fadeOut}}.scrollbar-track-v,.scrollbar-track-h{display:none;position:absolute;inset-block-end:0;inset-inline-end:0;overflow:visible;pointer-events:auto;z-index:50}.scrollbar-track-v{inset-block-start:0;width:var(--scrollbar-width,.625rem)}.scrollbar-track-h{inset-inline-start:0;height:var(--scrollbar-height,.625rem)}.scrollbar-thumb-v,.scrollbar-thumb-h{position:absolute;inset-block-start:0;inset-inline-start:0;background:var(--scrollbar-thumb);border-radius:var(--scrollbar-thumb-radius,9999px);opacity:0;pointer-events:auto;touch-action:none;cursor:grab;will-change:transform,opacity;transition:opacity var(--scrollbar-fade-out,.4s) cubic-bezier(.4,0,.2,1),background-color .2s ease-out}@media (pointer:coarse){.scrollbar-track-v,.scrollbar-track-h,.scrollbar-thumb-v,.scrollbar-thumb-h{pointer-events:none!important}}.scrollbar-thumb-v{width:100%;min-height:1.5rem}.scrollbar-thumb-h{height:100%;min-width:1.5rem}:is(.scrollbar-track-v,.scrollbar-track-h)[style*="display:none"]{display:none!important;pointer-events:none!important}:is(.is-scrolling,.scrollbar-overlay-active.scrollbar-no-autohide)>:is(.scrollbar-track-v,.scrollbar-track-h)>:is(.scrollbar-thumb-v,.scrollbar-thumb-h),:is(.is-scrolling,:not([style*="display:none"]):hover):is(.scrollbar-track-v,.scrollbar-track-h)>:is(.scrollbar-thumb-v,.scrollbar-thumb-h),:is(.scrollbar-thumb-v,.scrollbar-thumb-h).is-dragging{opacity:1!important;transition:opacity var(--scrollbar-fade-in,.2s) ease-out,background-color .2s ease-out!important}:is(.scrollbar-thumb-v,.scrollbar-thumb-h):hover{background:var(--scrollbar-thumb-hover)!important}:is(.scrollbar-thumb-v,.scrollbar-thumb-h).is-dragging{cursor:grabbing!important;background:var(--scrollbar-thumb-active)!important}`;
}

const scrollbarSheetRef: { sheet: CSSStyleSheet | null } = { sheet: null };

export function ensureScrollbarStyles(root?: Document | ShadowRoot | null, config?: Partial<ScrollbarConfig>): void {
  const css = buildScrollbarCSS(config || globalConfig);
  if (scrollbarSheetRef.sheet && config) {
    scrollbarSheetRef.sheet.replaceSync(css);
  }
  ensureAdoptedStylesheet(css, scrollbarSheetRef, root);
}

// Lazy-initialized on first [data-scrollbar] directive handle() call.

const activeInstances = new Set<OverlayScrollbarInstance>();
const elementTimers = new WeakMap<Element, number>();
const getInst = (el: Element): OverlayScrollbarInstance | undefined => (el as any).__scrollbarInstance;

export class OverlayScrollbarInstance {
  public el: HTMLElement;
  public host: HTMLElement;
  private trackV: HTMLElement | null = null;
  private thumbV: HTMLElement | null = null;
  private trackH: HTMLElement | null = null;
  private thumbH: HTMLElement | null = null;
  private rafId: number | null = null;
  private scrollHandler: (() => void) | null = null;
  private cleanups: (() => void)[] = [];

  constructor(el: HTMLElement) {
    this.el = el;
    this.host = (el.parentElement || document.body) as HTMLElement;
    activeInstances.add(this);
    this.init();
  }

  public init(): void {
    if (this.host !== document.body && window.getComputedStyle(this.host).position === 'static') {
      this.host.style.position = 'relative';
    }
    this.el.classList.add('scrollbar-overlay-active');
    if (globalConfig.autohide === false) {
      this.el.classList.add('scrollbar-no-autohide');
    }

    (this.el as any).__scrollbarInstance = this;

    // Vertical Overlay Sprite
    this.trackV = document.createElement('div');
    this.trackV.className = 'scrollbar-track-v';
    this.thumbV = document.createElement('div');
    this.thumbV.className = 'scrollbar-thumb-v';
    this.trackV.appendChild(this.thumbV);
    this.host.appendChild(this.trackV);

    // Horizontal Overlay Sprite
    this.trackH = document.createElement('div');
    this.trackH.className = 'scrollbar-track-h';
    this.thumbH = document.createElement('div');
    this.thumbH.className = 'scrollbar-thumb-h';
    this.trackH.appendChild(this.thumbH);
    this.host.appendChild(this.trackH);

    this.bindEvents();
    this.update();
  }

  public setScrolling(active: boolean): void {
    if (active) {
      this.trackV?.classList.add('is-scrolling');
      this.trackH?.classList.add('is-scrolling');
    } else {
      this.trackV?.classList.remove('is-scrolling');
      this.trackH?.classList.remove('is-scrolling');
    }
  }

  public hide(): void {
    if (this.trackV) this.trackV.style.display = 'none';
    if (this.trackH) this.trackH.style.display = 'none';
  }

  public show(): void {
    this.update();
  }

  public scheduleUpdate(): void {
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.update();
    });
  }

  public update(): void {
    if (!this.el.isConnected) {
      this.destroy();
      return;
    }

    const { clientHeight, scrollHeight, clientWidth, scrollWidth, scrollTop, scrollLeft } = this.el;

    if (
      this.el.getAttribute('data-scrollbar') === 'none' ||
      this.el.classList.contains('scrollbar-none') ||
      clientHeight === 0 ||
      this.el.style.display === 'none'
    ) {
      this.hide();
      return;
    }

    const s = window.getComputedStyle(this.el);
    const isRTL = s.direction === 'rtl';

    const updateAxis = (isV: boolean, track: HTMLElement | null, thumb: HTMLElement | null) => {
      const ov = isV ? s.overflowY : s.overflowX;
      const client = isV ? clientHeight : clientWidth;
      const scroll = isV ? scrollHeight : scrollWidth;
      if ((ov === 'auto' || ov === 'scroll') && scroll - client > 1 && client > 0 && track && thumb) {
        if (track.style.display !== 'block') track.style.display = 'block';
        if (this.host !== this.el) {
          if (isV) {
            track.style.top = `${this.el.offsetTop}px`;
            track.style.height = `${this.el.clientHeight}px`;
            track.style.bottom = 'auto';
            if (isRTL) {
              track.style.left = `${this.el.offsetLeft}px`;
              track.style.right = 'auto';
            } else {
              track.style.right = `${Math.max(0, this.host.clientWidth - (this.el.offsetLeft + this.el.clientWidth))}px`;
              track.style.left = 'auto';
            }
          } else {
            track.style.left = `${this.el.offsetLeft}px`;
            track.style.width = `${this.el.clientWidth}px`;
            track.style.right = 'auto';
            track.style.bottom = `${Math.max(0, this.host.clientHeight - (this.el.offsetTop + this.el.clientHeight))}px`;
            track.style.top = 'auto';
          }
        }
        const thumbSize = Math.max(24, (client / scroll) * client);
        const maxScroll = scroll - client;
        const pos = maxScroll > 0 ? ((isV ? scrollTop : Math.abs(scrollLeft)) / maxScroll) * (client - thumbSize) : 0;
        if (isV) {
          thumb.style.height = `${thumbSize}px`;
          thumb.style.transform = `translateY(${pos}px)`;
        } else {
          thumb.style.width = `${thumbSize}px`;
          thumb.style.transform = `translateX(${isRTL ? -pos : pos}px)`;
        }
      } else if (track && track.style.display !== 'none') {
        track.style.display = 'none';
      }
    };

    updateAxis(true, this.trackV, this.thumbV);
    updateAxis(false, this.trackH, this.thumbH);
  }

  private bindEvents(): void {
    this.scrollHandler = () => {
      this.update();
      triggerContainerMotion(this.el);
    };
    this.el.addEventListener('scroll', this.scrollHandler, { passive: true });

    const bindAxis = (track: HTMLElement | null, thumb: HTMLElement | null, isV: boolean) => {
      if (thumb) {
        let startScroll = 0;
        this.cleanups.push(
          trackPointerDrag(thumb, {
            capture: true,
            onStart: (e) => {
              if (e.button !== 0) return false;
              e.stopPropagation();
              e.preventDefault();
              thumb.classList.add('is-dragging');
              startScroll = isV ? this.el.scrollTop : this.el.scrollLeft;
            },
            onMove: (_e, delta) => {
              const client = isV ? this.el.clientHeight : this.el.clientWidth;
              const scroll = isV ? this.el.scrollHeight : this.el.scrollWidth;
              const maxThumb = client - Math.max(24, (client / scroll) * client);
              if (maxThumb <= 0) return;
              const isRTL = !isV && window.getComputedStyle(this.el).direction === 'rtl';
              const d = isV ? delta.dy : (isRTL ? -delta.dx : delta.dx);
              const next = startScroll + (d / maxThumb) * (scroll - client);
              if (isV) this.el.scrollTop = next; else this.el.scrollLeft = next;
            },
            onEnd: () => thumb.classList.remove('is-dragging'),
          })
        );
      }

      if (track) {
        track.addEventListener('pointerdown', (e: PointerEvent) => {
          if (e.target === thumb) return;
          e.stopPropagation();
          e.preventDefault();
          const rect = track.getBoundingClientRect();
          const isRTL = !isV && window.getComputedStyle(this.el).direction === 'rtl';
          const clickPos = isV ? e.clientY - rect.top : (isRTL ? rect.right - e.clientX : e.clientX - rect.left);
          const client = isV ? this.el.clientHeight : this.el.clientWidth;
          const scroll = isV ? this.el.scrollHeight : this.el.scrollWidth;
          const thumbSize = Math.max(24, (client / scroll) * client);
          const maxThumb = client - thumbSize;
          const maxScroll = scroll - client;
          if (maxThumb > 0) {
            const target = Math.max(0, Math.min(maxScroll, ((clickPos - thumbSize / 2) / maxThumb) * maxScroll));
            if (isV) this.el.scrollTop = target; else this.el.scrollLeft = isRTL ? -target : target;
          }
        });
      }
    };

    bindAxis(this.trackV, this.thumbV, true);
    bindAxis(this.trackH, this.thumbH, false);
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.scrollHandler) {
      this.el.removeEventListener('scroll', this.scrollHandler);
      this.scrollHandler = null;
    }
    this.cleanups.forEach((fn) => fn());
    this.cleanups = [];
    if (this.trackV) {
      this.trackV.remove();
      this.trackV = null;
    }
    if (this.trackH) {
      this.trackH.remove();
      this.trackH = null;
    }
    this.el.classList.remove('scrollbar-overlay-active', 'scrollbar-no-autohide');
    activeInstances.delete(this);
    delete (this.el as any).__scrollbarInstance;
  }
}

export function ensureOverlayInstance(el: HTMLElement): OverlayScrollbarInstance {
  let inst = getInst(el);
  if (!inst) {
    inst = new OverlayScrollbarInstance(el);
    const enhanced = el as any;
    if (!enhanced[CLEANUP_FUNCTIONS_KEY]) enhanced[CLEANUP_FUNCTIONS_KEY] = new Map();
    enhanced[CLEANUP_FUNCTIONS_KEY].set('__overlayScrollbar__', () => {
      inst?.destroy();
    });
  }
  return inst;
}

export function syncAllOverlayScrollbars(): void {
  activeInstances.forEach((inst) => inst.scheduleUpdate());
}

export function isScrollContainer(el: HTMLElement): boolean {
  if (!el || !(el instanceof HTMLElement) || !el.isConnected) return false;
  if (el.hasAttribute('data-scrollbar_ignore') || el.getAttribute('data-scrollbar') === 'none' || el.classList.contains('scrollbar-none')) {
    return false;
  }
  if (el === document.documentElement || el === document.body) {
    const s = window.getComputedStyle(el);
    if (s.overflow === 'hidden' || (s.overflowX === 'hidden' && s.overflowY === 'hidden')) {
      return false;
    }
  }
  const s = window.getComputedStyle(el);
  if (s.display === 'none' || s.visibility === 'hidden') return false;
  if (el.hasAttribute('data-scrollbar') && el.getAttribute('data-scrollbar') !== 'native' && el.getAttribute('data-scrollbar') !== 'none') return true;
  const hasScrollY = (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight - el.clientHeight > 1;
  const hasScrollX = (s.overflowX === 'auto' || s.overflowX === 'scroll') && el.scrollWidth - el.clientWidth > 1;
  return hasScrollY || hasScrollX;
}

export function attachOverlayScrollbar(el: HTMLElement, triggerMotion: boolean = true): OverlayScrollbarInstance | null {
  if (!el || !(el instanceof HTMLElement) || !isScrollContainer(el)) return null;
  const inst = ensureOverlayInstance(el);
  inst.scheduleUpdate();
  if (triggerMotion) {
    triggerContainerMotion(el);
  }
  return inst;
}

export function triggerContainerMotion(target: Element): void {
  const autohideMs = typeof globalConfig.autohide === 'number' ? globalConfig.autohide : 800;
  if (globalConfig.autohide === false || autohideMs <= 0) return;

  target.classList.add('is-scrolling');
  getInst(target)?.setScrolling(true);

  const existingTimer = elementTimers.get(target);
  if (existingTimer !== undefined) clearTimeout(existingTimer);

  const timer = setTimeout(() => {
    target.classList.remove('is-scrolling');
    getInst(target)?.setScrolling(false);
    elementTimers.delete(target);
  }, autohideMs) as unknown as number;

  elementTimers.set(target, timer);
}

let scanFrameId: number | null = null;

export function scanScrollContainers(): void {
  scanFrameId = null;
  if (typeof document === 'undefined') return;
  const candidates = document.querySelectorAll(
    '[data-scrollbar], .overflow-y-auto, .overflow-x-auto, .overflow-auto, [role="tabpanel"], .cm-scroller, .sidebar-content'
  );
  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    if (!(el instanceof HTMLElement)) continue;
    // Fast-path skip containers that already have an overlay scrollbar or are explicitly hidden
    // without reading offsetParent (which forces a synchronous layout reflow inside rAF).
    if (getInst(el)) continue;
    if (el.hidden || el.style.display === 'none') continue;
    if (isScrollContainer(el)) {
      attachOverlayScrollbar(el, false);
    }
  }
}

function scheduleScanScrollContainers(): void {
  if (scanFrameId !== null || typeof requestAnimationFrame === 'undefined') return;
  scanFrameId = requestAnimationFrame(scanScrollContainers);
}

let globalListenerCleanups: (() => void)[] = [];
let globalListenerRefCount = 0;

function setupGlobalListeners(): () => void {
  globalListenerRefCount++;
  if (globalListenerCleanups.length === 0 && typeof document !== 'undefined') {
    const onResize = () => syncAllOverlayScrollbars();
    const onGlobalScroll = (e: Event) => {
      const target = e.target;
      if (target instanceof HTMLElement && isScrollContainer(target)) {
        attachOverlayScrollbar(target, true);
      }
    };
    const onPointerOver = (e: Event) => {
      let target = e.target as HTMLElement | null;
      let depth = 0;
      while (target && depth < 5 && target !== document.body && target !== document.documentElement) {
        if (isScrollContainer(target)) {
          const inst = getInst(target);
          if (!inst) attachOverlayScrollbar(target, false);
          else inst.scheduleUpdate();
          break;
        }
        target = target.parentElement;
        depth++;
      }
    };
    const onMutated = () => scheduleScanScrollContainers();
    const onNav = () => setTimeout(scheduleScanScrollContainers, 50);

    window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('scroll', onGlobalScroll, { capture: true, passive: true });
    document.addEventListener('pointerover', onPointerOver, { capture: true, passive: true });
    document.addEventListener('ux:dom-mutated', onMutated, { passive: true });
    window.addEventListener('hashchange', onNav, { passive: true });
    window.addEventListener('popstate', onNav, { passive: true });

    const bootTimer = setTimeout(scheduleScanScrollContainers, 300);
    globalListenerCleanups = [
      () => window.removeEventListener('resize', onResize),
      () => document.removeEventListener('scroll', onGlobalScroll, { capture: true }),
      () => document.removeEventListener('pointerover', onPointerOver, { capture: true }),
      () => document.removeEventListener('ux:dom-mutated', onMutated),
      () => window.removeEventListener('hashchange', onNav),
      () => window.removeEventListener('popstate', onNav),
      () => clearTimeout(bootTimer),
      () => { if (scanFrameId !== null) { cancelAnimationFrame(scanFrameId); scanFrameId = null; } },
    ];
    scheduleScanScrollContainers();
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    globalListenerRefCount = Math.max(0, globalListenerRefCount - 1);
    if (globalListenerRefCount === 0) {
      globalListenerCleanups.forEach((fn) => fn());
      globalListenerCleanups = [];
    }
  };
}

const scrollbarModule: AttributeModule = {
  name: 'scrollbar',
  attribute: 'scrollbar',
  handle: (el: HTMLElement, value: string, runtime: RuntimeContext, parsedAttr?: any): (() => void) | void => {
    const isIgnore = el.hasAttribute('data-scrollbar_ignore') ||
      (parsedAttr?.modifiers && parsedAttr.modifiers.includes('ignore'));

    if (isIgnore) {
      el.setAttribute('data-scrollbar_ignore', 'true');
      getInst(el)?.destroy();
      return;
    }

    ensureScrollbarStyles(el.getRootNode() as Document | ShadowRoot, globalConfig);
    const releaseGlobalListeners = setupGlobalListeners();

    const isGlobal = el.hasAttribute('data-scrollbar_global') || 
      (parsedAttr?.modifiers && parsedAttr.modifiers.includes('global')) ||
      el.tagName.toLowerCase() === 'html';

    let config: ScrollbarConfig = {};
    if (value && value.trim()) {
      const trimmed = value.trim();
      try {
        const expr = (trimmed.startsWith('{') && trimmed.endsWith('}')) ? `(${trimmed})` : trimmed;
        const evaluated = runtime.evaluate(el, expr);
        if (typeof evaluated === 'object' && evaluated !== null) {
          config = evaluated as ScrollbarConfig;
        } else if (typeof evaluated === 'string') {
          if (evaluated === 'overlay' || evaluated === 'native' || evaluated === 'none') {
            config = { mode: evaluated };
          }
        }
      } catch {
        if (trimmed === 'overlay' || trimmed === 'none') config = { mode: trimmed };
      }
    }

    if (isGlobal) {
      globalConfig = { ...globalConfig, ...config };
      el.setAttribute('data-scrollbar_global', 'true');
      ensureScrollbarStyles(el.getRootNode() as Document | ShadowRoot, globalConfig);
      syncAllOverlayScrollbars();
      return () => releaseGlobalListeners();
    }

    const merged = { ...globalConfig, ...config };
    if (merged.mode === 'none') {
      el.classList.add('scrollbar-none');
      return () => releaseGlobalListeners();
    }

    if (merged.mode === 'overlay') {
      const overlayInst = ensureOverlayInstance(el);
      overlayInst.scheduleUpdate();
      requestAnimationFrame(() => overlayInst.update());
      const initTimer = setTimeout(() => overlayInst.update(), 100);
      return () => {
        clearTimeout(initTimer);
        overlayInst.destroy();
        releaseGlobalListeners();
      };
    }
    return () => releaseGlobalListeners();
  }
};

export default scrollbarModule;
