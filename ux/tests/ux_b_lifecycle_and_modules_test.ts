import { assertEquals, assertRejects } from 'std/assert';
import {
  registerObserver,
  attachObserver,
  getActiveObserverCount,
  disposeObservers,
  observeElementResize,
  getObservedResizeElementCount,
} from '../src/engine/observers.ts';
import {
  SignalHeap,
  reactive,
  effect,
  stop,
  computed,
  unifiedRef,
  ownership,
  heap,
} from '../src/engine/reactivity.ts';
import { teardownSubtree } from '../src/engine/reconciler.ts';
import { TIMER_MAP_KEY, CLEANUP_FUNCTIONS_KEY } from '../src/engine/consts.ts';
import { MCPClient } from '../src/engine/mcp.ts';
import mcpSprite from '../src/modules/sprites/mcp.ts';
import nativeScopeModule, { nativeScope } from '../src/modules/scopes/native.ts';
import { getContainerSignal, dispose as disposeContainer } from '../src/modules/scopes/container.ts';
import { parseMarkdown } from '../src/modules/attributes/markdown.ts';
import { resolveScopeProvider, hasScopeProvider } from '../src/engine/scope.ts';
import { ModuleCoordinator } from '../src/engine/modules.ts';
import { trackPointerDrag } from '../src/engine/utils/pointer.ts';
import { zoomModifier } from '../src/modules/modifiers/zoom.ts';
import { createRuntimeStub } from './test_helpers.ts';

Deno.test('UX-B1: attachObserver enforces strictly one observer across nested roots', () => {
  disposeObservers();
  let observeCalls = 0;
  let disconnectCalls = 0;

  registerObserver('testMut', {
    name: 'testMut',
    observe: () => {
      observeCalls++;
      return () => { disconnectCalls++; };
    },
  });

  const child = { contains: (n: unknown) => n === child } as unknown as HTMLElement;
  const parent = { contains: (n: unknown) => n === parent || n === child } as unknown as HTMLElement;
  const rt = createRuntimeStub();

  // Attaching parent then descendant must NOT create a second observer
  const c1 = attachObserver('testMut', parent, rt);
  const c2 = attachObserver('testMut', child, rt);
  assertEquals(typeof c1, 'function');
  assertEquals(c2, undefined);
  assertEquals(observeCalls, 1);
  assertEquals(getActiveObserverCount('testMut'), 1);

  // Detaching parent, attaching child first, then promoting parent must detach child and keep count === 1
  c1!();
  assertEquals(disconnectCalls, 1);
  assertEquals(getActiveObserverCount('testMut'), 0);

  attachObserver('testMut', child, rt);
  assertEquals(getActiveObserverCount('testMut'), 1);
  attachObserver('testMut', parent, rt);
  assertEquals(disconnectCalls, 2);
  assertEquals(getActiveObserverCount('testMut'), 1);

  disposeObservers();
  assertEquals(getActiveObserverCount('testMut'), 0);
});

Deno.test('UX-B1: stop(runner) stops effects without re-executing them, and ComputedRef.stop() halts recomputation', () => {
  const state = reactive({ count: 0 });
  let runs = 0;
  const runner = effect(() => {
    void state.count;
    runs++;
  });
  assertEquals(runs, 1);

  // Stopping via stop(runner) must NOT re-execute the effect
  stop(runner);
  assertEquals(runs, 1);

  state.count = 10;
  assertEquals(runs, 1);

  // ComputedRef.stop() stops tracking
  let compRuns = 0;
  const doubled = computed(() => {
    compRuns++;
    return state.count * 2;
  }) as any;
  assertEquals(doubled.value, 20);
  assertEquals(compRuns, 1);
  doubled.stop();
  state.count = 50;
  // Calling .value after stop should not have been invalidated by scheduler
  assertEquals(doubled.value, 20);
});

Deno.test('UX-B1: SignalHeap grows via segments without invalidating segment-0 SharedArrayBuffer views and reclaims slots', () => {
  const h = new SignalHeap(16, false);
  const sab = new SharedArrayBuffer(16 * 16); // 16 slots in segment 0
  const externalFloatView = new Float64Array(sab, 0, 16);
  h.attachSharedBuffer(sab);

  // Write slots in segment 0
  for (let i = 0; i < 16; i++) {
    h.setNumeric(`s0_${i}`, i * 1.5);
  }
  assertEquals(externalFloatView[0], 0);
  assertEquals(externalFloatView[15], 22.5);
  assertEquals(h.segmentCount, 1);

  // Overflow into segment 1 (> 16 slots) without breaking segment-0 SAB view!
  for (let i = 0; i < 1200; i++) {
    h.setNumeric(`ov_${i}`, i + 1000.25);
  }
  assertEquals(h.segmentCount >= 2, true);
  assertEquals(h.getNumeric('ov_0'), 1000.25);
  assertEquals(h.getNumeric('ov_1199'), 2199.25);
  // Original external SAB view is still 100% live and synchronized!
  h.setNumeric('s0_3', 99.5);
  assertEquals(externalFloatView[3], 99.5);

  // Delete & reclaim slots without growing capacity
  const capBefore = h.capacity;
  h.delete('ov_500');
  h.delete('ov_501');
  assertEquals(h.freeSlotCount, 2);
  h.setNumeric('reused_a', 777);
  h.setNumeric('reused_b', 888);
  assertEquals(h.freeSlotCount, 0);
  assertEquals(h.capacity, capBefore);
  assertEquals(h.getNumeric('reused_a'), 777);
  assertEquals(h.getNumeric('reused_b'), 888);

  // unifiedRef.dispose() releases ownership and frees heap keys
  const OWNERSHIP_KEY = Symbol.for('nexus.ownership');
  const uRef = unifiedRef({ x: 12, ok: true }, 'test_dispose_ref');
  const rawState = uRef.value as any;
  assertEquals(heap.has('test_dispose_ref.x'), true);
  assertEquals(rawState[OWNERSHIP_KEY]?.ownerId, 'test_dispose_ref');
  uRef.dispose();
  assertEquals(heap.has('test_dispose_ref.x'), false);
  assertEquals(rawState[OWNERSHIP_KEY], undefined);
});

Deno.test('UX-B1: teardownSubtree clears pending modifier timers on TIMER_MAP_KEY', async () => {
  const origElement = (globalThis as any).Element;
  class MockElement {}
  (globalThis as any).Element = MockElement;
  try {
    let fired = false;
    const mockEl: any = new MockElement();
    mockEl.children = [];
    mockEl.hasAttribute = () => false;
    const timer = setTimeout(() => { fired = true; }, 30) as unknown as number;
    mockEl[TIMER_MAP_KEY] = new Map([['delay', { timer }]]);

    teardownSubtree(mockEl, true);
    assertEquals(mockEl[TIMER_MAP_KEY], undefined);

    await new Promise((r) => setTimeout(r, 60));
    assertEquals(fired, false);
  } finally {
    (globalThis as any).Element = origElement;
  }
});

Deno.test('UX-B2: ModuleCoordinator invokes scopeModules.onGlobalInit and nativeScope registers $native', () => {
  const coordinator = new ModuleCoordinator();
  let scopeInitCalled = 0;
  coordinator.registerScopeModule('testScope', {
    name: 'testScope',
    onGlobalInit: () => { scopeInitCalled++; },
  });
  coordinator.registerScopeModule('native', nativeScopeModule);

  assertEquals(hasScopeProvider('$native'), true);
  const el = { nodeType: 1, tagName: 'DIV', attributes: [], parentNode: null } as unknown as Element;
  assertEquals(resolveScopeProvider('$native', el, coordinator.runtimeContext), nativeScope);

  const mockRoot = {
    nodeType: 1,
    tagName: 'DIV',
    attributes: [],
    classList: { length: 0 },
    hasAttribute: () => false,
    firstElementChild: null,
    contains: (n: unknown) => n === mockRoot,
  } as unknown as HTMLElement;

  coordinator.initializeModules(mockRoot);
  coordinator.initializeModules(mockRoot); // second call must not re-run global init
  assertEquals(scopeInitCalled, 1);
  coordinator.dispose();
});

Deno.test('UX-B2: $mcp resolves context.mcp lazily, supports 2-arg onNotification, handles direct JSON responses & timeouts', async () => {
  const rt = createRuntimeStub();
  rt.mcp = undefined as any;
  const sprite = mcpSprite.sprites(rt) as any;

  // Before lazy connect, reports not configured
  assertEquals(sprite.ask('hi'), 'Error: No MCP Server configured.');

  // Now attach MCPClient lazily AFTER sprite registration (the exact boot order!)
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: any, init: any) => {
    const req = JSON.parse(init.body);
    if (req.method === 'tools/call') {
      return new Response(JSON.stringify({
        jsonrpc: '2.0',
        id: req.id,
        result: { content: [{ type: 'text', text: 'tool-ok' }] },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (req.method === 'fail/500') {
      return new Response('err', { status: 500 });
    }
    // Hang forever for timeout test
    return new Response('', { status: 202 });
  }) as typeof fetch;

  try {
    const client = new MCPClient('http://127.0.0.1:9999/mcp', { requestTimeoutMs: 40 });
    rt.mcp = client;

    // 2-arg topic-filtered onNotification works
    let gotDelta = '';
    const unsub = sprite.onNotification('notifications/sampling/delta', (params: any) => {
      gotDelta += params.delta.text;
    });
    client.handleIncoming({ method: 'notifications/other', params: { delta: { text: 'NO' } } });
    client.handleIncoming({ method: 'notifications/sampling/delta', params: { delta: { text: 'YES' } } });
    assertEquals(gotDelta, 'YES');
    unsub();

    // Direct JSON-RPC HTTP response resolves immediately
    const res = await sprite.call('cluster_status', {});
    assertEquals(res, { type: 'text', text: 'tool-ok' });

    // HTTP 500 rejects cleanly
    await assertRejects(() => client.sendRequest('fail/500'), Error, 'MCP HTTP 500');

    // Timeout rejects cleanly
    await assertRejects(() => client.sendRequest('slow/op'), Error, 'timed out');
    client.disconnect();
  } finally {
    globalThis.fetch = origFetch;
  }
});

Deno.test('UX-B2: @container uses engine-owned ResizeObserver singleton and tears down on element cleanup', () => {
  disposeObservers();
  disposeContainer();

  let resizeCb: ((entries: ResizeObserverEntry[]) => void) | null = null;
  let observedCount = 0;
  let unobservedCount = 0;
  const origElement = (globalThis as any).Element;
  class MockElement {}
  (globalThis as any).Element = MockElement;
  const origRO = (globalThis as any).ResizeObserver;
  (globalThis as any).ResizeObserver = class MockResizeObserver {
    constructor(cb: (entries: ResizeObserverEntry[]) => void) { resizeCb = cb; }
    observe() { observedCount++; }
    unobserve() { unobservedCount++; }
    disconnect() {}
  };

  try {
    const mockEl: any = new MockElement();
    mockEl.clientWidth = 250;
    mockEl.clientHeight = 100;
    mockEl.getBoundingClientRect = () => ({ width: 250, height: 100 });

    const sig = getContainerSignal('(min-width: 300px)', mockEl);
    assertEquals(sig.value, false);
    assertEquals(observedCount, 1);
    assertEquals(getObservedResizeElementCount(), 1);

    // Simulate resize past 300px
    resizeCb!([{ target: mockEl, contentRect: { width: 420, height: 100 } } as unknown as ResizeObserverEntry]);
    assertEquals(sig.value, true);

    // Element teardown cleanly unsubscribes from singleton ResizeObserver
    const cleanups: Map<string, () => void> = mockEl[CLEANUP_FUNCTIONS_KEY];
    assertEquals(cleanups.has('__containerScope__'), true);
    cleanups.get('__containerScope__')!();
    assertEquals(unobservedCount, 1);
    assertEquals(getObservedResizeElementCount(), 0);
  } finally {
    disposeObservers();
    disposeContainer();
    (globalThis as any).ResizeObserver = origRO;
    (globalThis as any).Element = origElement;
  }
});

Deno.test('UX-B2: parseMarkdown escapes raw HTML/XSS in prose while preserving GFM blocks', () => {
  const md = [
    '# Title',
    '',
    'Hello <script>alert(1)</script> and <img src=x onerror=alert(2)>!',
    '',
    '> [!NOTE]',
    '> Safe note body',
    '',
    '```js',
    'const x = "<a>";',
    '```',
  ].join('\n');

  const html = parseMarkdown(md);
  assertEquals(html.includes('<script>'), false);
  assertEquals(html.includes('<img src=x'), false);
  assertEquals(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assertEquals(html.includes('nexus-alert-note'), true);
  assertEquals(html.includes('&lt;a&gt;'), true);
});

Deno.test('Touch: trackPointerDrag filters secondary pointers and unrelated pointerId events', () => {
  const listeners = new Map<string, Set<EventListener>>();
  const winListeners = new Map<string, Set<EventListener>>();
  const origAdd = globalThis.addEventListener;
  const origRemove = globalThis.removeEventListener;
  globalThis.addEventListener = ((type: string, fn: EventListener) => {
    if (!winListeners.has(type)) winListeners.set(type, new Set());
    winListeners.get(type)!.add(fn);
  }) as any;
  globalThis.removeEventListener = ((type: string, fn: EventListener) => {
    winListeners.get(type)?.delete(fn);
  }) as any;

  const mockEl: any = {
    addEventListener: (t: string, fn: EventListener) => {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)!.add(fn);
    },
    removeEventListener: (t: string, fn: EventListener) => listeners.get(t)?.delete(fn),
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  };

  const moves: number[] = [];
  let ends = 0;
  const cleanup = trackPointerDrag(mockEl, {
    capture: true,
    onMove: (_e, d) => moves.push(d.dx),
    onEnd: () => { ends++; },
  });

  try {
    const emitEl = (t: string, ev: any) => listeners.get(t)?.forEach((fn) => fn(ev));
    const emitWin = (t: string, ev: any) => winListeners.get(t)?.forEach((fn) => fn(ev));

    // Secondary pointer down must be ignored
    emitEl('pointerdown', { pointerId: 99, isPrimary: false, clientX: 50, clientY: 50 });
    assertEquals(winListeners.get('pointermove')?.size || 0, 0);

    // Primary pointer down begins tracking pointerId=1
    emitEl('pointerdown', { pointerId: 1, isPrimary: true, clientX: 100, clientY: 100 });
    // Unrelated pointerId=2 move & up must be ignored
    emitWin('pointermove', { pointerId: 2, clientX: 300, clientY: 100 });
    emitWin('pointerup', { pointerId: 2, clientX: 300, clientY: 100 });
    assertEquals(moves.length, 0);
    assertEquals(ends, 0);

    // Primary pointerId=1 move & up must fire cleanly
    emitWin('pointermove', { pointerId: 1, clientX: 125, clientY: 100 });
    emitWin('pointerup', { pointerId: 1, clientX: 130, clientY: 100 });
    assertEquals(moves, [25]);
    assertEquals(ends, 1);
  } finally {
    cleanup();
    globalThis.addEventListener = origAdd;
    globalThis.removeEventListener = origRemove;
  }
});

Deno.test('Touch: zoomModifier computes two-finger pinch ratio and midpoint cleanly', () => {
  const rt = createRuntimeStub();
  const mockEl: any = {};
  let capturedZoomFn: ((e: any) => any) | null = null;
  const wrapped = zoomModifier.interceptPipeline!(
    (_el, _expr, extras) => {
      capturedZoomFn = extras?.$zoom as any;
      return null;
    },
    mockEl,
    '',
    rt
  );
  wrapped(mockEl, '', {});
  assertEquals(typeof capturedZoomFn, 'function');

  // First two-finger touch establishes baseline distance = 100 at midpoint (50, 100)
  const r1 = capturedZoomFn!({
    touches: [
      { clientX: 0, clientY: 100 },
      { clientX: 100, clientY: 100 },
    ],
  });
  assertEquals(r1, { delta: 1, x: 50, y: 100 });

  // Spreading fingers to distance = 150 yields ratio = 1.5 at midpoint (50, 100)
  const r2 = capturedZoomFn!({
    touches: [
      { clientX: -25, clientY: 100 },
      { clientX: 125, clientY: 100 },
    ],
  });
  assertEquals(r2, { delta: 1.5, x: 50, y: 100 });

  // Lifting to single finger resets baseline cleanly
  const r3 = capturedZoomFn!({ touches: [{ clientX: 10, clientY: 10 }] });
  assertEquals(r3, { delta: 1, x: 0, y: 0 });
});

Deno.test('RC1 ZCZS: unifiedRef reads authoritatively from SharedArrayBuffer SignalHeap mutated by logic.worker', async () => {
  const { handleWorkerMessage } = await import('../src/engine/logic.worker.ts');

  const sab = heap.getSharedBuffer() ?? new SharedArrayBuffer(1024 * 16);
  if (!heap.isShared) {
    heap.attachSharedBuffer(sab);
  }

  // Initialize worker with the EXACT same SharedArrayBuffer
  const posted: any[] = [];
  const origPost = (globalThis as any).postMessage;
  (globalThis as any).postMessage = (msg: any) => posted.push(msg);

  try {
    handleWorkerMessage({ data: { type: 'INIT_HEAP', payload: sab } } as MessageEvent);

    const state = unifiedRef({ count: 10, active: false, ratio: 1.5 }, 'rc1_sab_test');
    const countSlot = state.heapSlot('count')!;
    const activeSlot = state.heapSlot('active')!;
    const ratioSlot = state.heapSlot('ratio')!;
    assertEquals(typeof countSlot, 'number');
    assertEquals(typeof activeSlot, 'number');
    assertEquals(typeof ratioSlot, 'number');

    let observedCount = 0;
    const stopEff = effect(() => {
      observedCount = state.value.count;
    });
    assertEquals(observedCount, 10);

    // Worker mutates Int32, Bool, and Float64 slots DIRECTLY inside SharedArrayBuffer (zero serialization!)
    handleWorkerMessage({ data: { type: 'EXECUTE', id: 1, taskName: 'WRITE_INT', payload: { index: countSlot, value: 42 } } } as MessageEvent);
    handleWorkerMessage({ data: { type: 'EXECUTE', id: 2, taskName: 'WRITE_BOOL', payload: { index: activeSlot, value: true } } } as MessageEvent);
    handleWorkerMessage({ data: { type: 'EXECUTE', id: 3, taskName: 'WRITE_HEAP', payload: { index: ratioSlot, value: 3.25 } } } as MessageEvent);

    // Main-thread unifiedRef reads the worker's direct SAB mutations authoritatively!
    assertEquals(state.value.count, 42);
    assertEquals(state.value.active, true);
    assertEquals(state.value.ratio, 3.25);

    // Signaling heap change triggers dependent reactive effects immediately
    state.notifyHeapChange('count');
    assertEquals(observedCount, 42);

    stop(stopEff);
    state.dispose();
  } finally {
    (globalThis as any).postMessage = origPost;
  }
});

Deno.test('RC1-4: SignalHeap enforces explicit isSlotShared boundary across overflow segments', () => {
  const h = new SignalHeap(4, true);
  assertEquals(h.isShared, true);
  assertEquals(h.sharedCapacity, 4);
  assertEquals(h.isSlotShared(-1), false);
  assertEquals(h.isSlotShared(0), true);
  assertEquals(h.isSlotShared(3), true);
  assertEquals(h.isSlotShared(4), false);

  // Allocate 4 shared slots (segment 0) + 3 overflow slots (segment 1, local-only)
  for (let i = 0; i < 7; i++) {
    h.setNumeric(`f${i}`, i + 0.5);
  }
  assertEquals(h.segmentCount, 2);
  for (let i = 0; i < 4; i++) {
    assertEquals(h.isKeyShared(`f${i}`), true);
    assertEquals(h.getNumeric(`f${i}`), i + 0.5);
  }
  for (let i = 4; i < 7; i++) {
    assertEquals(h.isKeyShared(`f${i}`), false, `Overflow slot f${i} must NOT be reported as shared`);
    assertEquals(h.getNumeric(`f${i}`), i + 0.5);
  }

  // Releasing a shared slot returns it to the free pool and zeros it atomically
  h.delete('f1');
  assertEquals(h.isKeyShared('f1'), false);
  h.setNumeric('f_reused', 99.75);
  assertEquals(h.getSlot('f_reused'), 1);
  assertEquals(h.isKeyShared('f_reused'), true);
  assertEquals(h.getNumeric('f_reused'), 99.75);

  // Large integers outside Int32 (e.g. epoch timestamps) and whole-number writes to float slots
  // must stay Float64 without 32-bit truncation or silent slot-type drift!
  const ts = 1798820000123;
  h.set('epoch_ms', ts);
  assertEquals(h.getType('epoch_ms'), 'float');
  assertEquals(h.get('epoch_ms'), ts);
  h.set('f_reused', 0);
  assertEquals(h.getType('f_reused'), 'float');
  assertEquals(h.get('f_reused'), 0);
});

Deno.test('RC1-4: Real spawned Web Worker bidirectional SignalHeap concurrency, tear-free Float64 Atomics, and disposal', async () => {
  const sab = heap.getSharedBuffer() ?? new SharedArrayBuffer(1024 * 16);
  if (!heap.isShared) {
    heap.attachSharedBuffer(sab);
  }

  const worker = new Worker(
    new URL('../src/engine/logic.worker.ts', import.meta.url).href,
    { type: 'module' },
  );

  const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  let nextReqId = 1;

  const initDone = new Promise<void>((resolve) => {
    worker.onmessage = (ev: MessageEvent) => {
      const msg = ev.data || {};
      if (msg.type === 'LOG' && Array.isArray(msg.payload) && msg.payload[0] === 'Heap initialized in worker') {
        resolve();
        return;
      }
      if (msg.type === 'RESULT' && pending.has(msg.id)) {
        const p = pending.get(msg.id)!;
        pending.delete(msg.id);
        p.resolve(msg.payload);
      } else if (msg.type === 'ERROR' && pending.has(msg.id)) {
        const p = pending.get(msg.id)!;
        pending.delete(msg.id);
        p.reject(new Error(String(msg.error)));
      }
    };
  });

  const callWorker = (taskName: string, payload: unknown): Promise<unknown> => {
    const id = nextReqId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ type: 'EXECUTE', id, taskName, payload });
    });
  };

  const runWorkerFn = (fn: string, args: unknown[]): Promise<unknown> => {
    const id = nextReqId++;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage({ type: 'EXECUTE_FN', id, fn, args });
    });
  };

  try {
    worker.postMessage({ type: 'INIT_HEAP', payload: sab });
    await initDone;

    const state = unifiedRef(
      { counter: 100, ready: false, metric: Math.PI },
      'rc1_4_real_worker_test',
    );
    const counterSlot = state.heapSlot('counter')!;
    const readySlot = state.heapSlot('ready')!;
    const metricSlot = state.heapSlot('metric')!;

    assertEquals(state.isPropShared('counter'), true);
    assertEquals(state.isPropShared('ready'), true);
    assertEquals(state.isPropShared('metric'), true);

    // Direction 1: Main thread writes -> Real OS-thread worker observes exact values
    state.value.counter = 777;
    state.value.ready = true;
    state.value.metric = -123456.789012345;
    assertEquals(await callWorker('READ_INT', { index: counterSlot }), 777);
    assertEquals(await callWorker('READ_BOOL', { index: readySlot }), true);
    assertEquals(await callWorker('READ_HEAP', { index: metricSlot }), -123456.789012345);

    // Out-of-bounds overflow slot must be rejected cleanly by worker
    assertEquals(await callWorker('READ_HEAP', { index: 1024 }), undefined);
    assertEquals(await callWorker('WRITE_HEAP', { index: 1024, value: 1.0 }), false);

    // Direction 2: Real OS-thread worker writes -> Main thread unifiedRef observes exact values
    assertEquals(await callWorker('WRITE_INT', { index: counterSlot, value: 9001 }), true);
    assertEquals(await callWorker('WRITE_BOOL', { index: readySlot, value: false }), true);
    assertEquals(await callWorker('WRITE_HEAP', { index: metricSlot, value: 2.718281828459045 }), true);

    assertEquals(state.value.counter, 9001);
    assertEquals(state.value.ready, false);
    assertEquals(state.value.metric, 2.718281828459045);

    // Concurrent stress: worker alternates two maximally-opposite IEEE-754 Float64 bit patterns
    // AND atomically increments counter while main thread concurrently reads Float64!
    // Every single observed Float64 MUST be tear-free (strictly valA, valB, or initial value).
    const valA = 1.7976931348623157e+150;
    const valB = -3.141592653589793e-150;
    state.value.metric = valA;
    state.value.counter = 0;

    const iterations = 1500;
    const workerStress = runWorkerFn(
      `(cSlot, fSlot, a, b, n) => {
        for (let i = 0; i < n; i++) {
          __writeFloat(fSlot, (i % 2 === 0) ? a : b);
          Atomics.add(__heapInt, cSlot, 1);
        }
        return Atomics.load(__heapInt, cSlot);
      }`,
      [counterSlot, metricSlot, valA, valB, iterations],
    );

    let mainReads = 0;
    let tornReads = 0;
    while (state.value.counter < iterations && mainReads < 50_000) {
      const observed = state.value.metric;
      mainReads++;
      if (observed !== valA && observed !== valB) {
        tornReads++;
      }
      if (mainReads % 250 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    const finalWorkerCount = await workerStress;
    assertEquals(finalWorkerCount, iterations);
    assertEquals(state.value.counter, iterations);
    assertEquals(tornReads, 0, 'BigInt64Array Atomics must prevent torn 64-bit Float64 reads');

    // Disposal: frees slots, zeros SAB atomically, and worker observes cleared values
    state.dispose();
    assertEquals(await callWorker('READ_INT', { index: counterSlot }), 0);
    assertEquals(await callWorker('READ_BOOL', { index: readySlot }), false);
    assertEquals(await callWorker('READ_HEAP', { index: metricSlot }), 0);
  } finally {
    worker.terminate();
  }
});
