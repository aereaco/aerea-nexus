import { assertEquals, assertThrows } from 'std/assert';
import { parseNegProgram, executeNegProgram } from '../src/engine/negAst.ts';
import { evaluate, evaluateStandaloneNeg, clearExpressionCache, getCompiledExpressionCacheSize } from '../src/engine/evaluator.ts';
import { reactive, effect, stop } from '../src/engine/reactivity.ts';
import { addScopeToNode } from '../src/engine/scope.ts';
import { createRuntimeStub } from './test_helpers.ts';

Deno.test('UX-A1: NEG AST handles expressions, optional chaining, nullish, spread, templates, regex', () => {
  const scope: Record<string, unknown> = {
    a: { b: { c: (x: number) => x * 2 } },
    missing: null,
    items: [1, 2, 3],
    base: { x: 10 },
    name: 'Nexus',
    num: 12,
    div: 4,
    CSS: undefined,
    Set,
  };

  assertEquals(evaluateStandaloneNeg('a?.b?.c?.(5)', scope), 10);
  assertEquals(evaluateStandaloneNeg('missing?.b.c(5)', scope), undefined);
  assertEquals(evaluateStandaloneNeg('missing?.x ?? 42', scope), 42);
  assertEquals(evaluateStandaloneNeg('[...items, 4]', scope), [1, 2, 3, 4]);
  assertEquals(evaluateStandaloneNeg('{ ...base, y: 20 }', scope), { x: 10, y: 20 });
  assertEquals(evaluateStandaloneNeg('`Hello ${name} (${num / div})!`', scope), 'Hello Nexus (3)!');
  assertEquals(evaluateStandaloneNeg('typeof CSS === "undefined"', scope), true);
  assertEquals(evaluateStandaloneNeg('"foo   bar_baz".split(/\\s+|_/)', scope), ['foo', 'bar', 'baz']);
  assertEquals(evaluateStandaloneNeg('new Set([1, 2, 2, 3]).size', scope), 3);
  assertEquals(evaluateStandaloneNeg('`\\x3Cdiv\\x3E`', scope), '<div>');
});

Deno.test('UX-A1: NEG AST handles statements, closures, destructuring, loops, try/catch, delete', () => {
  const scope: Record<string, unknown> = {
    total: 0,
    map: { a: 1, b: 2 } as Record<string, number>,
    rows: [{ k: 'x', v: 3 }, { k: 'y', v: 7 }],
    Array,
    Math,
    Error,
  };

  evaluateStandaloneNeg(`
    let sum = 0;
    for (const { k, v } of rows) {
      if (k === 'x') {
        sum += v * 2;
      } else {
        sum += v;
      }
    }
    const add = (x, y = 5) => x + y;
    total = add(sum);
    delete map['a'];
  `, scope);

  assertEquals(scope.total, 18); // (3*2 + 7) + 5
  assertEquals(scope.map, { b: 2 });

  const caught = evaluateStandaloneNeg(`
    let msg = '';
    try {
      throw new Error('boom');
    } catch (e) {
      msg = e.message;
    }
    return msg;
  `, scope);
  assertEquals(caught, 'boom');
});

Deno.test('UX-A1: NEG AST security boundary blocks eval, Function, constructor escape, proto pollution, string timers', () => {
  const scope: Record<string, unknown> = {
    obj: { a: 1 },
    fn: () => 1,
    window: globalThis,
    globalThis,
    setTimeout: globalThis.setTimeout,
  };

  // eval / Function identifiers resolve to undefined and cannot be invoked
  assertThrows(() => evaluateStandaloneNeg('eval("1+1")', scope), TypeError);
  assertThrows(() => evaluateStandaloneNeg('new Function("return 1")()', scope), TypeError);
  assertThrows(() => evaluateStandaloneNeg('window.eval("1+1")', scope), TypeError);
  assertThrows(() => evaluateStandaloneNeg('globalThis.Function("return 1")', scope), TypeError);

  // Function constructor escape blocked
  assertEquals(evaluateStandaloneNeg('fn.constructor', scope), undefined);
  assertThrows(() => evaluateStandaloneNeg('(() => {}).constructor("return 1")()', scope), TypeError);

  // Prototype pollution blocked
  assertEquals(evaluateStandaloneNeg('obj.__proto__', scope), undefined);
  assertThrows(() => evaluateStandaloneNeg('obj.__proto__ = {}', scope), TypeError);
  assertEquals(({} as Record<string, unknown>).polluted, undefined);

  // Bare delete blocked
  assertThrows(() => evaluateStandaloneNeg('delete obj', scope), TypeError);

  // String setTimeout blocked under strict CSP
  assertThrows(() => evaluateStandaloneNeg('setTimeout("1+1", 0)', scope), TypeError);

  // Infinite loop guard
  assertThrows(() => evaluateStandaloneNeg('let i = 0; while (true) { i++; }', scope), RangeError);
});

Deno.test('UX-A1: NEG AST preserves live Proxy reactivity, caching, and Suspense Promise propagation', () => {
  clearExpressionCache();
  const runtime = createRuntimeStub();
  const el = { nodeType: 1, tagName: 'DIV', attributes: [], parentNode: null } as unknown as Element;
  const state = reactive({ count: 1, multiplier: 3 });
  addScopeToNode(el, state);

  let observed = 0;
  const runner = effect(() => {
    observed = evaluate(el, 'count * multiplier', runtime) as number;
  });
  assertEquals(observed, 3);
  assertEquals(getCompiledExpressionCacheSize() >= 1, true);

  // Mutate via NEG assignment expression
  evaluate(el, 'count += 4', runtime);
  assertEquals(state.count, 5);
  assertEquals(observed, 15);
  stop(runner);

  // Suspense Promise must propagate out of evaluate() untouched
  const pending = Promise.resolve('loaded');
  addScopeToNode(el, {
    suspenseRead() {
      throw pending;
    },
  });
  let caughtPromise: unknown = null;
  try {
    evaluate(el, 'suspenseRead()', runtime);
  } catch (p) {
    caughtPromise = p;
  }
  assertEquals(caughtPromise, pending);
});

Deno.test('UX-A1: Real Shell inline blocks (layout-search-modal.html & layout-floating-bookmarks.html) parse & execute unchanged', async () => {
  const searchHtml = await Deno.readTextFile('shell/_components/layout-search-modal.html');
  const searchMatch = searchHtml.match(/data-signal_global="([\s\S]*?)"\s*\n\s*data-class=/);
  assertEquals(searchMatch !== null, true, 'Expected data-signal_global in layout-search-modal.html');

  const searchSignals = evaluateStandaloneNeg(searchMatch![1], {
    window: {
      UX: {
        signals: {
          router: {
            pages: [
              { id: 'platform', title: 'Platform', category: 'Platform', children: [{ id: 'io', title: 'Nexus-IO', href: '/platform/io' }] },
            ],
            manifest: [
              { path: '/platform/io', name: 'io', meta: { title: 'Nexus-IO Runtime', keywords: ['mesh', 'db'] } },
            ],
          },
          searchIndex: [
            { route: '/labs/db', id: 'db-lab', title: 'DB Lab', content: 'Distributed Nexus-DB query guide' },
          ],
        },
      },
    },
    Intl,
    Array,
    Set,
    Math,
    Boolean,
    Error,
    encodeURIComponent,
  }) as Record<string, any>;

  // Attach evaluated helpers onto mock global signals so methods call each other
  const mockSignals = (searchSignals as any);
  const tokens = mockSignals.getSearchTokens('Nexus-IO Mesh');
  assertEquals(tokens, ['nexus', 'io', 'mesh']);

  // Verify getRouteCategory with nested walk + destructuring + template literals
  const cat = mockSignals.getRouteCategory({ path: '/platform/io' });
  assertEquals(cat, 'Platform');

  // Verify searchResultGroups scoring, sorting, content matching
  const groups = mockSignals.searchResultGroups('nexus', [
    { route: '/labs/db', id: 'db-lab', title: 'DB Lab', content: 'Distributed Nexus-DB query guide' },
  ]);
  assertEquals(Array.isArray(groups), true);
  assertEquals(groups.length, 2);
  assertEquals(groups[0].type, 'nav');
  assertEquals(groups[0].items[0].path, '/platform/io');
  assertEquals(groups[1].type, 'content');
  assertEquals(groups[1].items[0].path, '/labs/db');

  // Verify layout-floating-bookmarks.html inline data-signal parses and executes
  const bmHtml = await Deno.readTextFile('shell/_components/layout-floating-bookmarks.html');
  const bmMatch = bmHtml.match(/data-signal="([\s\S]*?)"\s*\n\s*data-style=/);
  assertEquals(bmMatch !== null, true, 'Expected data-signal in layout-floating-bookmarks.html');

  const store = new Map<string, string>();
  const bmScope: Record<string, unknown> = {
    Number,
    Math,
    String,
    localStorage: {
      bookmarkTop: '40',
      setItem: (k: string, v: string) => store.set(k, v),
    },
  };
  const bmObj = evaluateStandaloneNeg(bmMatch![1], bmScope) as Record<string, any>;
  assertEquals(bmObj.bookmarkTop, 40);
  assertEquals(typeof bmObj.onPointerDown, 'function');
  assertEquals(typeof bmObj.onPointerMove, 'function');
  assertEquals(typeof bmObj.onPointerUp, 'function');
  assertEquals(typeof bmObj.clampPosition, 'function');
});

Deno.test('UX-A1: NEG AST executes async arrows, async functions, and await inside try/catch & destructuring', async () => {
  const scope: Record<string, unknown> = {
    Promise,
    Error,
    resVal: 0,
    fetchMock: (n: number) => Promise.resolve({ ok: true, json: () => Promise.resolve({ value: n * 3 }) }),
  };

  const obj = evaluateStandaloneNeg(`{
    run: async (x) => {
      const [a, b] = await Promise.all([fetchMock(x), fetchMock(x + 1)]);
      const da = await a.json();
      const db = await b.json();
      resVal = da.value + db.value;
      return resVal;
    },
    async failSafe() {
      try {
        await Promise.reject(new Error('nope'));
        return 'ok';
      } catch (e) {
        return 'caught:' + e.message;
      }
    }
  }`, scope) as Record<string, (...a: any[]) => Promise<any>>;

  assertEquals(await obj.run(4), 27); // 4*3 + 5*3 = 27
  assertEquals(scope.resVal, 27);
  assertEquals(await obj.failSafe(), 'caught:nope');
});

Deno.test('UX-A1: Every NEG directive expression across shell/, site/, platform/, apps/, labs/, and Android host assets parses cleanly with zero errors', async () => {
  const dirs = ['shell', 'site', 'platform', 'apps', 'labs', 'io/mobile/android/app/src/main/assets'];
  const skipDirectives = new Set([
    'data-for', 'data-key', 'data-route', 'data-component', 'data-teleport',
    'data-preserve', 'data-stylesheet', 'data-pwa', 'data-mask', 'data-build',
    'data-theme', 'data-scrollbar', 'data-drag-group', 'data-drag-handle',
    'data-drag-item', 'data-drag-container', 'data-import', 'data-debug',
  ]);
  let parsedCount = 0;
  const failures: string[] = [];

  async function walk(dir: string) {
    for await (const entry of Deno.readDir(dir)) {
      const full = `${dir}/${entry.name}`;
      if (entry.isDirectory) {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
        await walk(full);
      } else if (entry.name.endsWith('.html')) {
        const html = await Deno.readTextFile(full);
        const attrRe = /\b(data-(?:signal|bind|if|show|on|class|style|effect|computed|html|markdown|highlight|assert|switcher)[a-zA-Z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
        let m: RegExpExecArray | null;
        while ((m = attrRe.exec(html)) !== null) {
          const attr = m[1];
          const raw = (m[2] ?? m[3] ?? '').trim();
          if (!raw) continue;
          if (skipDirectives.has(attr) || attr.endsWith('-src') || attr.startsWith('data-signal-src')) continue;
          // Decode common HTML entities in attribute values just like the browser DOM parser does
          const decoded = raw
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'")
            .replace(/&apos;/g, "'")
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&amp;/g, '&');
          try {
            // Preprocess #global shorthand the same way evaluator.ts does
            const pre = decoded.replace(/(^|[^a-zA-Z0-9_$])#([a-zA-Z_$][\w$]*)/g, '$1__global.$2');
            parseNegProgram(pre);
            parsedCount++;
          } catch (err) {
            failures.push(`${full} [${attr}]: ${(err as Error).message} -> ${decoded.slice(0, 80)}`);
          }
        }
      }
    }
  }

  for (const d of dirs) {
    try {
      await walk(d);
    } catch {
      // ignore missing dir
    }
  }

  assertEquals(failures, [], `Failed to parse ${failures.length} expressions:\n${failures.join('\n')}`);
  assertEquals(parsedCount > 100, true, `Expected > 100 parsed expressions across shell/ & site/, got ${parsedCount}`);
});
