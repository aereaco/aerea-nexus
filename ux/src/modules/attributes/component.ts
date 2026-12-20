import { AttributeModule } from '../../engine/modules.ts';
import { RuntimeContext } from '../../engine/composition.ts';
import { addScopeToNode, getDataStack } from '../../engine/scope.ts';
import { COMPONENT_CONTEXT_KEY, DATA_STACK_KEY, HYDRATING_KEY } from '../../engine/consts.ts';
import { teardownSubtree } from '../../engine/reconciler.ts';
import { cacheEngine } from '../../engine/cache.ts';
import type { NexusEnhancedElement } from '../../engine/reactivity.ts';
import { initError, errMsg } from '../../engine/debug.ts';
import { stylesheet } from './stylesheet.ts';
import { scheduler } from '../../engine/scheduler.ts';

/**
 * Hydrates direct children of a mounted component root in strict document order,
 * yielding cooperatively between top-level sections when the current frame slice
 * exceeds the scheduler budget. Small components finish synchronously without yielding.
 */
async function hydrateChildrenCooperative(
  root: Element | ShadowRoot,
  runtime: RuntimeContext,
  isCancelled: () => boolean
): Promise<boolean> {
  const children = Array.from(root.children);
  const budgetMs = scheduler.getSliceBudgetMs();
  let sliceStart = performance.now();

  for (let i = 0; i < children.length; i++) {
    if (isCancelled()) return false;
    const child = children[i];
    if (child instanceof HTMLElement || child instanceof SVGElement) {
      runtime.processElement(child as unknown as HTMLElement);
    }
    if (i + 1 < children.length && (performance.now() - sliceStart) >= budgetMs) {
      await scheduler.yieldToMain();
      if (isCancelled()) return false;
      sliceStart = performance.now();
    }
  }
  return !isCancelled();
}

export interface ComponentConfig {
  path: string;
  lazy?: boolean;
  shadowrootmode?: 'open' | 'closed';
  fallback?: string;
}

const ElementBase: typeof HTMLElement =
  typeof HTMLElement !== 'undefined'
    ? HTMLElement
    : (class {} as typeof HTMLElement);

/**
 * Base class for all Web Component elements managed by Nexus-UX.
 * Provides native custom element capabilities, Shadow DOM / Light DOM root
 * isolation, form-association hooks, and cleanup registration.
 */
export class BaseComponent extends ElementBase {
  root: ShadowRoot | this;
  internals?: ElementInternals;
  _templateContent?: DocumentFragment;
  _styles?: (HTMLStyleElement | HTMLLinkElement)[];
  _scripts?: HTMLScriptElement[];
  _cleanupFunctions: (() => void)[] = [];
  _componentSrc: string | null = null;
  _isRendered = false;

  constructor(isShadowDOM?: boolean) {
    super();
    if (isShadowDOM) {
      this.root = this.attachShadow({ mode: 'open' });
    } else {
      this.root = this;
    }
    if (typeof this.attachInternals === 'function') {
      try {
        this.internals = this.attachInternals();
      } catch {
        // Ignored if not form-associated
      }
    }
  }

  connectedCallback() {
    this._isRendered = true;
  }

  disconnectedCallback() {
    this._cleanupFunctions.forEach((fn) => fn());
    this._cleanupFunctions = [];
  }

  registerCleanup(fn: () => void): void {
    this._cleanupFunctions.push(fn);
  }
}

function clearComponentRoot(root: Element | ShadowRoot): void {
  Array.from(root.childNodes).forEach(child => teardownSubtree(child, true));
  if (root instanceof Element) {
    root.replaceChildren();
  } else {
    while (root.firstChild) root.removeChild(root.firstChild);
  }
}

/**
 * Replaces static/inert <script> elements injected via innerHTML with newly
 * created script DOM nodes to ensure component scripts execute cleanly.
 */
function executeComponentScripts(container: Element | ShadowRoot): void {
  try {
    const scripts = Array.from(container.querySelectorAll('script'));
    for (const oldScript of scripts) {
      const newScript = document.createElement('script');
      Array.from(oldScript.attributes).forEach((attr) => newScript.setAttribute(attr.name, attr.value));
      newScript.textContent = oldScript.textContent;
      if (oldScript.closest('head') || !oldScript.parentNode) {
        document.head.appendChild(newScript);
        oldScript.remove();
      } else {
        oldScript.parentNode.replaceChild(newScript, oldScript);
      }
    }
  } catch (err) {
    console.warn('[Nexus Component] Failed to execute component scripts:', err);
  }
}

/**
 * Extracts resource metadata (<title>, <meta name="..." content="...">)
 * from fetched component HTML text and publishes it to the global router signal.
 */
function extractResourceMetadata(
  htmlText: string,
  path: string,
  runtime: RuntimeContext
): Record<string, string> {
  const meta: Record<string, string> = {};
  if (!htmlText || typeof htmlText !== 'string') return meta;

  try {
    // Support YAML frontmatter for .md components
    const fmMatch = htmlText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    let hasFmTitle = false;
    if (fmMatch) {
      const lines = fmMatch[1].split(/\r?\n/);
      for (const l of lines) {
        const idx = l.indexOf(':');
        if (idx > 0) {
          const k = l.substring(0, idx).trim().toLowerCase();
          const v = l.substring(idx + 1).trim().replace(/^['"]|['"]$/g, '');
          meta[k] = v;
          if (k === 'title') hasFmTitle = true;
        }
      }
    }

    if (!hasFmTitle) {
      const parser = new DOMParser();
      const parsedDoc = parser.parseFromString(htmlText, 'text/html');

      const titles = Array.from(parsedDoc.querySelectorAll('title'));
      const titleEl = titles.find((t) => !t.closest('svg'));
      if (titleEl && titleEl.textContent) {
        meta.title = titleEl.textContent.trim();
      }

      parsedDoc.querySelectorAll('meta').forEach((metaEl) => {
        const key = metaEl.getAttribute('name') || metaEl.getAttribute('property');
        const content = metaEl.getAttribute('content');
        if (key && content && !meta[key]) {
          meta[key] = content.trim();
        }
      });
    }

    const globals = runtime.globalSignals ? runtime.globalSignals() : {};
    if (globals) {
      const norm = path.startsWith('/') ? path : '/' + path;
      const unnorm = path.startsWith('/') ? path.slice(1) : path;
      const curMeta = globals.meta || {};
      const nextMeta = {
        ...curMeta,
        [path]: meta,
        [norm]: meta,
        [unnorm]: meta
      };
      if (runtime.setGlobalSignal) {
        runtime.setGlobalSignal('meta', nextMeta);
      }
      const routerState = (globals.router || globals.appRouter) as any;
      if (routerState) {
        routerState.meta = nextMeta;
        if (Array.isArray(routerState.routes)) {
          const routeRecord = routerState.routes.find((r: any) => r.path === path || r.path === norm || r.path === unnorm);
          if (routeRecord) {
            routeRecord.meta = { ...(routeRecord.meta || {}), ...meta };
          }
        }
      }
    }
  } catch (e) {
    console.error(`[Component] Failed to extract metadata for ${path}:`, e);
  }
  return meta;
}

/**
 * Dynamically registers custom element tag if not already registered.
 */
function ensureCustomElementRegistered(tagName: string): void {
  if (typeof customElements === 'undefined') return;
  const tag = tagName.toLowerCase();
  if (tag.includes('-') && !customElements.get(tag)) {
    try {
      customElements.define(
        tag,
        class extends BaseComponent {
          constructor() {
            super();
          }
        }
      );
    } catch {
      // Custom element already registered or name conflict
    }
  }
}

/**
 * Builds a single reactive-ish object that reads/writes through the host's
 * merged data stack (most-local scope wins), then layers the component ctx on
 * top. This is the "implicit inherit" scope seeded onto a shadow root so that
 * data-bind inside the shadow tree behaves exactly like light DOM.
 */
function createInheritedShadowScope(
  host: HTMLElement,
  ctx: ComponentContext
): Record<string, unknown> {
  return new Proxy(ctx, {
    has(target, key) {
      if (key in target) return true;
      return getDataStack(host).some((scope) => key in scope);
    },
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      const stack = getDataStack(host);
      for (const scope of stack) {
        if (key in scope) return scope[key as string];
      }
      return undefined;
    },
    set(target, key, value) {
      const stack = getDataStack(host);
      for (const scope of stack) {
        if (key in scope) {
          scope[key as string] = value;
          return true;
        }
      }
      return Reflect.set(target, key, value);
    },
    ownKeys(target) {
      const keys = new Set<string | symbol>(Reflect.ownKeys(target));
      for (const scope of getDataStack(host)) {
        for (const k of Object.keys(scope)) keys.add(k);
      }
      return Array.from(keys);
    },
    getOwnPropertyDescriptor(target, key) {
      if (key in target) return Reflect.getOwnPropertyDescriptor(target, key);
      for (const scope of getDataStack(host)) {
        if (key in scope) {
          return {
            configurable: true,
            enumerable: true,
            writable: true,
            value: scope[key as string]
          };
        }
      }
      return undefined;
    }
  });
}

export interface ComponentContext {
  element: HTMLElement | ShadowRoot;
  isConnected: boolean;
  isLoading: boolean;
  hasError: boolean;
  errorMessage: string;
  templateContent: string;
  [key: string]: unknown;
}

declare global {
  interface HTMLElement {
    [COMPONENT_CONTEXT_KEY]?: ComponentContext;
  }
}

const componentModule: AttributeModule = {
  name: 'component',
  attribute: 'component',
  handle: (el: HTMLElement, value: string, runtime: RuntimeContext): (() => void) | void => {
    try {
      if (el.hasAttribute('data-route')) return;
      if (el.hasAttribute('data-nx-cmp-done')) return;
      if ((el as any).__component_init) return;
      (el as any).__component_init = true;

      ensureCustomElementRegistered(el.tagName);

      const componentState = runtime.reactive({
        isConnected: false,
        isLoading: false,
        hasError: false,
        errorMessage: '',
        templateContent: '',
        meta: {} as Record<string, string>
      });

      const ctx: ComponentContext = componentState as unknown as ComponentContext;
      ctx.element = el;

      el[COMPONENT_CONTEXT_KEY] = ctx;

      let tabObj: Record<string, unknown> | null = null;
      const isTabOutlet = el.tagName.toLowerCase() === 'tab-content';
      if (isTabOutlet) {
        const dataStack = getDataStack(el);
        for (const scope of dataStack) {
          if (scope && typeof scope === 'object' && 'tab' in scope) {
            const t = (scope as any).tab;
            if (t && typeof t === 'object') {
              tabObj = t as Record<string, unknown>;
              if (tabObj.linkedContent !== componentState) {
                tabObj.linkedContent = componentState;
              }
            }
            break;
          }
        }
      }

      const scopeCleanup = addScopeToNode(el, ctx);

      let __lastPath: string | undefined;
      let __loadSeq = 0;
      const [, effectCleanup] = runtime.elementBoundEffect(el, () => {
        let config: ComponentConfig;
        const evaluated = runtime.evaluate(el, value);
        if (typeof evaluated === 'object' && evaluated !== null) {
          config = evaluated as ComponentConfig;
        } else if (typeof evaluated === 'string') {
          try {
            config = JSON.parse(evaluated);
          } catch {
            config = { path: evaluated };
          }
        } else {
          return;
        }

        if (!config.path || config.path === 'none' || config.path === 'undefined' || config.path === 'null') return;

        if (config.path === __lastPath) return;
        const previousPath = __lastPath;
        __lastPath = config.path;
        const currentSeq = ++__loadSeq;

        const load = async () => {
          componentState.isLoading = true;
          componentState.hasError = false;
          if (isTabOutlet && tabObj && typeof tabObj === 'object') {
            if ((tabObj as any).isLoading !== true) {
              (tabObj as any).isLoading = true;
            }
            if ((tabObj as any).linkedContent !== componentState) {
              (tabObj as any).linkedContent = componentState;
            }
          }
          try {
            let html = '';
            let targetPath = config.path.trim();
            if ((targetPath.startsWith("'") && targetPath.endsWith("'")) || (targetPath.startsWith('"') && targetPath.endsWith('"'))) {
              targetPath = targetPath.slice(1, -1).trim();
            }
            if (targetPath.startsWith('<')) {
              html = targetPath;
            } else {
              console.log('[Component load]:', targetPath, 'tag:', el.tagName);
            }
            if (targetPath.startsWith('<')) {
            } else if (targetPath.startsWith('#')) {
              const rootNode = el.getRootNode() as Document | ShadowRoot | HTMLElement;
              const template = (rootNode?.querySelector ? rootNode.querySelector(targetPath) : null) || document.querySelector(targetPath);
              if (!template) throw new Error(`Template ${targetPath} not found`);
              html = (template as HTMLTemplateElement).innerHTML;
            } else {
              const result = await cacheEngine.fetchWithCache(targetPath, {
                storage: 'session',
                responseType: 'text',
                onUpdate: (fresh) => {
                  if (currentSeq !== __loadSeq) return;
                  if (typeof fresh === 'string' && fresh !== componentState.templateContent) {
                    componentState.templateContent = fresh;
                    const extracted = extractResourceMetadata(fresh, targetPath, runtime);
                    componentState.meta = extracted;
                    if (tabObj && extracted) {
                      tabObj.meta = { ...(tabObj.meta || {}), ...extracted };
                    }
                  }
                }
              });
              html = typeof result === 'string' ? result : String(result);
            }

            if (currentSeq !== __loadSeq) return;

            const rawText = html;
            const isMarkdown = targetPath.endsWith('.md') || targetPath.endsWith('.markdown');
            if (isMarkdown) {
              const fmMatch = rawText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
              let cleanMd = rawText;
              if (fmMatch) {
                cleanMd = rawText.slice(fmMatch[0].length).trim();
              }
              const escapedMd = cleanMd
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;');
              html = `<div style="padding: 1.5rem; max-width: 64rem; margin-inline: auto;"><article data-markdown>${escapedMd}</article></div>`;
            } else if (rawText.includes('<!DOCTYPE') || (rawText.includes('data-init') && el.tagName.toLowerCase() !== 'html')) {
              throw new Error(`Invalid component fragment returned for "${targetPath}": received full HTML shell.`);
            } else if (!rawText.includes('<html') && !rawText.includes('<body')) {
              html = rawText.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '').trim();
            }

            if (runtime.isDevMode) {
              console.log(`[Component] Template loaded for <${el.tagName}>, length: ${html.length}`);
            }

            componentState.templateContent = html;
            const extracted = extractResourceMetadata(rawText, config.path, runtime);
            componentState.meta = extracted;

            // Sync resolved metadata back to the reactive tab object so the tab
            // header binding (tab.meta?.title / tab.meta?.icon) updates immediately.
            if (tabObj && extracted && (extracted.title || extracted.icon)) {
              tabObj.meta = { ...(tabObj.meta || {}), ...extracted };
            }

            const isPathChange = previousPath !== undefined && previousPath !== targetPath;
            if (isPathChange) {
              const targetRoot = config.shadowrootmode ? el.shadowRoot : el;
              if (targetRoot) clearComponentRoot(targetRoot);
            }

            const isCancelled = () => currentSeq !== __loadSeq || !el.isConnected || !(el as any).__component_init;
            if (isCancelled()) return;

            if (config.shadowrootmode) {
              if (!el.shadowRoot) el.attachShadow({ mode: config.shadowrootmode });
              const shadow = el.shadowRoot!;

              const scopeExpr = el.getAttribute('data-scope');
              let shadowScope: Record<string, unknown>;
              if (scopeExpr && scopeExpr.trim()) {
                const declared = runtime.evaluate(el, scopeExpr);
                const declaredObj =
                  declared && typeof declared === 'object'
                    ? (declared as Record<string, unknown>)
                    : {};
                shadowScope = Object.assign(Object.create(null), ctx, declaredObj);
              } else {
                shadowScope = createInheritedShadowScope(el, ctx);
              }
              (shadow as unknown as NexusEnhancedElement)[DATA_STACK_KEY] = [shadowScope];

              (shadow as unknown as Record<symbol, unknown>)[HYDRATING_KEY] = true;
              try {
                if (isPathChange) {
                  shadow.innerHTML = html;
                } else {
                  runtime.morphDOM(shadow as unknown as HTMLElement, html);
                }
                stylesheet.adoptElementSubtree(shadow);
                const completed = await hydrateChildrenCooperative(shadow, runtime, isCancelled);
                if (!completed) return;
                executeComponentScripts(shadow);
              } finally {
                delete (shadow as unknown as Record<symbol, unknown>)[HYDRATING_KEY];
              }
            } else {
              (el as unknown as Record<symbol, unknown>)[HYDRATING_KEY] = true;
              try {
                if (isPathChange) {
                  el.innerHTML = html;
                } else {
                  runtime.morphDOM(el, html);
                }
                stylesheet.adoptElementSubtree(el);
                const completed = await hydrateChildrenCooperative(el, runtime, isCancelled);
                if (!completed) return;
                executeComponentScripts(el);
                el.setAttribute('data-nx-cmp-done', 'true');
              } finally {
                delete (el as unknown as Record<symbol, unknown>)[HYDRATING_KEY];
              }
            }

            const focusable = (config.shadowrootmode ? el.shadowRoot : el)?.querySelector('[autofocus], [data-autofocus]');
            if (focusable instanceof HTMLElement) {
              focusable.focus();
            }
          } catch (e) {
            componentState.hasError = true;
            componentState.errorMessage = errMsg(e);
            initError('component', componentState.errorMessage, el, value);
            if (config.fallback) {
              const fb = runtime.evaluate(el, config.fallback);
              runtime.morphDOM(el, String(fb));
            }
          } finally {
            if (currentSeq === __loadSeq) {
              componentState.isLoading = false;
              if (isTabOutlet && tabObj && typeof tabObj === 'object') {
                if ((tabObj as any).isLoading !== false) {
                  (tabObj as any).isLoading = false;
                }
                if (componentState.meta?.title && (!tabObj.meta || !(tabObj.meta as any).title)) {
                  tabObj.meta = Object.assign(tabObj.meta || {}, { title: componentState.meta.title });
                }
                if (componentState.meta?.icon && (!tabObj.meta || !(tabObj.meta as any).icon)) {
                  tabObj.meta = Object.assign(tabObj.meta || {}, { icon: componentState.meta.icon });
                }
              }
            }
          }
        };

        load();
      });

      return () => {
        __loadSeq++;
        delete (el as unknown as Record<symbol, unknown>)[HYDRATING_KEY];
        if (el.shadowRoot) {
          delete (el.shadowRoot as unknown as Record<symbol, unknown>)[HYDRATING_KEY];
          clearComponentRoot(el.shadowRoot);
        }
        effectCleanup?.();
        scopeCleanup?.();
        teardownSubtree(el, false);
        delete (el as any).__component_init;
        if (el instanceof BaseComponent) {
          el.disconnectedCallback();
        }
      };
    } catch (e) {
      initError(
        'component',
        `Failed to init component: ${errMsg(e)}`,
        el,
        value
      );
    }
  }
};

export default componentModule;
