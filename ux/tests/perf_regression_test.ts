import { stylesheet, _setJitCompilerForTest } from '../src/modules/attributes/stylesheet.ts';
import { evaluate } from '../src/engine/evaluator.ts';
import { addScopeToNode, createScopeProxy, getDataStack } from '../src/engine/scope.ts';
import { scheduler, getEvalFrame, advanceEvalFrame } from '../src/engine/scheduler.ts';
import { reactive, shallowReactive, effect, ref, unref } from '../src/engine/reactivity.ts';
import { tokenizeSearchQuery } from '../src/modules/attributes/highlight.ts';
import { hydrateChildrenCooperative } from '../src/modules/attributes/component.ts';
import { HYDRATING_KEY } from '../src/engine/consts.ts';
import type { RuntimeContext } from '../src/engine/composition.ts';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

Deno.test('Wave 1.1: Tailwind JIT batches 100 unseen classes into a single compiler build', async () => {
  let buildCalls = 0;
  let lastClassCount = 0;

  stylesheet.clearCache();
  _setJitCompilerForTest({
    build(classes: string[]) {
      buildCalls++;
      lastClassCount = classes.length;
      return classes.map((c) => `.${c}{}`).join('\n');
    },
  });

  try {
    for (let i = 1; i <= 100; i++) {
      stylesheet.adoptClass(`w-[${i}px]`);
    }

    // Synchronous phase must not have triggered 100 rebuilds
    assert(buildCalls === 0, `expected 0 sync builds before microtask flush, got ${buildCalls}`);

    // Flush microtask queue
    await Promise.resolve();

    assert(buildCalls === 1, `expected exactly 1 batched JIT build for 100 classes, got ${buildCalls}`);
    assert(lastClassCount === 100, `expected 100 compiled classes in batch, got ${lastClassCount}`);

    // Re-adopting known classes must trigger 0 builds
    for (let i = 1; i <= 100; i++) {
      stylesheet.adoptClass(`w-[${i}px]`);
    }
    await Promise.resolve();
    assert(buildCalls === 1, `expected known classes to trigger 0 extra builds, got ${buildCalls}`);
  } finally {
    _setJitCompilerForTest(null);
    stylesheet.clearCache();
  }
});

Deno.test('Wave 1.1: Tailwind JIT reschedules if new classes arrive during build', async () => {
  let buildCalls = 0;
  let lastClasses: string[] = [];

  stylesheet.clearCache();
  _setJitCompilerForTest({
    build(classes: string[]) {
      buildCalls++;
      lastClasses = [...classes];
      if (buildCalls === 1) {
        // Simulate a class arriving mid-compilation
        stylesheet.adoptClass('late-arrived-class');
      }
      return '';
    },
  });

  try {
    stylesheet.adoptClass('initial-class');
    await Promise.resolve();
    await Promise.resolve();

    assert(buildCalls === 2, `expected follow-up flush for mid-build class, got ${buildCalls}`);
    assert(lastClasses.includes('initial-class'), 'expected initial-class in compiled set');
    assert(lastClasses.includes('late-arrived-class'), 'expected late-arrived-class in compiled set');
  } finally {
    _setJitCompilerForTest(null);
    stylesheet.clearCache();
  }
});

Deno.test('Wave 1.2: evaluate() preserves evalFrame for scope cache reuse; addScopeToNode invalidates', () => {
  // Minimal mock element hierarchy (parent -> child)
  const parent: Record<string, unknown> = { parentNode: null, tagName: 'DIV' };
  const child: Record<string, unknown> = { parentNode: parent, tagName: 'SPAN' };

  const runtime = {
    isDevMode: false,
    globalSignals: () => ({}),
    actions: {},
    unref,
  } as unknown as RuntimeContext;

  const cleanupParent = addScopeToNode(parent as unknown as Element, { count: 41 });
  try {
    const frameBefore = getEvalFrame();
    for (let i = 0; i < 20; i++) {
      const val = evaluate(child as unknown as Element, 'count + 1', runtime);
      assert(val === 42, `expected 42, got ${String(val)}`);
    }
    const frameAfter = getEvalFrame();
    assert(
      frameBefore === frameAfter,
      `evaluate() must not invalidate evalFrame (before=${frameBefore}, after=${frameAfter})`,
    );

    // Attaching a closer scope MUST advance evalFrame and shadow parent scope
    const cleanupChild = addScopeToNode(child as unknown as Element, { count: 99 });
    try {
      assert(getEvalFrame() > frameAfter, 'addScopeToNode() must advance evalFrame');
      const shadowed = evaluate(child as unknown as Element, 'count + 1', runtime);
      assert(shadowed === 100, `expected shadowed value 100, got ${String(shadowed)}`);
    } finally {
      cleanupChild();
    }
  } finally {
    cleanupParent();
  }
});

Deno.test('Wave 1.2: createScopeProxy triggers fine-grained property effects without waking unrelated keys', () => {
  const stateRef = ref<Record<string, unknown>>({ a: 1, b: 10 });
  const proxy = createScopeProxy(stateRef);

  let aRuns = 0;
  let bRuns = 0;

  const runnerA = effect(() => {
    void proxy.a;
    aRuns++;
  });
  const runnerB = effect(() => {
    void proxy.b;
    bRuns++;
  });

  try {
    assert(aRuns === 1 && bRuns === 1, 'initial effect runs');
    proxy.a = 2;
    assert(aRuns === 2, `expected effect A to re-run (got ${aRuns})`);
    assert(bRuns === 1, `expected effect B NOT to re-run when only A changed (got ${bRuns})`);
  } finally {
    runnerA.effect.stop();
    runnerB.effect.stop();
  }
});

Deno.test('Wave 1.3: scheduler deduplicates in O(1), preserves order, and invalidates domain cache on frame advance', async () => {
  const order: number[] = [];
  const job1 = () => order.push(1);
  const job2 = () => order.push(2);

  // Enqueue job1 500 times and job2 500 times
  for (let i = 0; i < 500; i++) {
    scheduler.enqueueEvaluate(job1, 'perf-test-domain');
    scheduler.enqueueEvaluate(job2, 'perf-test-domain');
  }

  await Promise.resolve();
  assert(order.length === 2, `expected 2 deduplicated executions, got ${order.length}`);
  assert(order[0] === 1 && order[1] === 2, `expected insertion order [1, 2], got [${order.join(', ')}]`);

  // Verify domain cache re-evaluates after advanceEvalFrame() (e.g. DOM move)
  let inSidebar = false;
  let closestCalls = 0;
  const mockEl = {
    tagName: 'DIV',
    closest(selector: string) {
      closestCalls++;
      if (inSidebar && selector.includes('aside')) return mockEl;
      return null;
    },
  } as unknown as Element;

  const noop = () => {};
  scheduler.enqueueEvaluate(noop, mockEl);
  const callsAfterFirst = closestCalls;
  scheduler.enqueueEvaluate(noop, mockEl);
  assert(
    closestCalls === callsAfterFirst,
    `expected cached domain within same frame (calls ${callsAfterFirst} -> ${closestCalls})`,
  );

  // Move element into sidebar & advance eval frame
  inSidebar = true;
  advanceEvalFrame();
  scheduler.enqueueEvaluate(noop, mockEl);
  assert(
    closestCalls > callsAfterFirst,
    'expected domain cache to invalidate after advanceEvalFrame()',
  );

  await Promise.resolve();
});

Deno.test('Wave 1.4: shallowReactive preserves nested object identity and reactive() triggers ITERATE_KEY on new keys', () => {
  const nested = { value: 1 };
  const shallow = shallowReactive({ item: nested, index: 0 });

  assert(shallow.item === nested, 'shallowReactive must preserve exact nested object identity (ZCZS)');

  let topRuns = 0;
  const runner = effect(() => {
    void shallow.index;
    topRuns++;
  });
  try {
    assert(topRuns === 1, 'initial shallow effect run');
    shallow.index = 1;
    assert(topRuns === 2, `shallow top-level mutation must trigger effect (got ${topRuns})`);
  } finally {
    runner.effect.stop();
  }

  // reactive() must fire ITERATE_KEY when adding a brand-new key
  const obj = reactive<Record<string, number>>({ existing: 1 });
  let keyCount = 0;
  let iterRuns = 0;
  const iterRunner = effect(() => {
    keyCount = Object.keys(obj).length;
    iterRuns++;
  });
  try {
    assert(iterRuns === 1 && keyCount === 1, 'initial Object.keys tracking');
    obj.brandNewKey = 2;
    assert(iterRuns === 2, `adding a new key must trigger ITERATE_KEY (got ${iterRuns} runs)`);
    assert(keyCount === 2, `expected keyCount === 2, got ${keyCount}`);
  } finally {
    iterRunner.effect.stop();
  }
});

Deno.test('Wave 2.1: scheduler priority lanes, FIFO ordering, and highest-priority deduplication', async () => {
  const order: string[] = [];

  const promotedJob = () => order.push('promoted');

  // Enqueue background first, then user-visible, then user-blocking, and promote a duplicate
  scheduler.enqueueEvaluate(() => order.push('bg-1'), 'd', 'background');
  scheduler.enqueueEvaluate(promotedJob, 'd', 'background');
  scheduler.enqueueEvaluate(() => order.push('vis-1'), 'd', 'user-visible');
  scheduler.enqueueEvaluate(() => order.push('vis-2'), 'd', 'user-visible');
  scheduler.enqueueEvaluate(() => order.push('blk-1'), 'd', 'user-blocking');
  // Re-enqueue promotedJob at user-blocking: must coalesce and run ONCE at user-blocking
  scheduler.enqueueEvaluate(promotedJob, 'd', 'user-blocking');
  scheduler.enqueueEvaluate(() => order.push('bg-2'), 'd', 'background');

  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 10));

  assert(
    JSON.stringify(order) === JSON.stringify(['blk-1', 'promoted', 'vis-1', 'vis-2', 'bg-1', 'bg-2']),
    `unexpected priority order: ${JSON.stringify(order)}`,
  );
});

Deno.test('Wave 2.1: anti-starvation fairness gives bounded progress to lower-priority lanes', async () => {
  const order: string[] = [];

  // Enqueue 12 interactive jobs and 1 visible job
  for (let i = 0; i < 12; i++) {
    scheduler.enqueueEvaluate(() => order.push(`blk-${i}`), 'd', 'user-blocking');
  }
  scheduler.enqueueEvaluate(() => order.push('vis-fair'), 'd', 'user-visible');

  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 10));

  const visIdx = order.indexOf('vis-fair');
  assert(visIdx !== -1, 'expected vis-fair to execute');
  assert(
    visIdx <= 9,
    `expected vis-fair to execute before all 12 interactive jobs finished (index=${visIdx})`,
  );
});

Deno.test('Wave 2.1: runWithPriority restores context on throw, bindPriority preserves across await, and errors are isolated', async () => {
  const baseline = scheduler.getCurrentPriority();
  let threw = false;
  try {
    scheduler.runWithPriority('user-blocking', () => {
      assert(scheduler.getCurrentPriority() === 'user-blocking', 'inside runWithPriority');
      throw new Error('boom');
    });
  } catch {
    threw = true;
  }
  assert(threw, 'expected error to propagate');
  assert(scheduler.getCurrentPriority() === baseline, 'priority must be restored after throw');

  // bindPriority preserves priority across async boundary
  let observedAfterAwait = '';
  const bound = scheduler.bindPriority('user-blocking', () => {
    observedAfterAwait = scheduler.getCurrentPriority();
  });
  await new Promise((r) => setTimeout(r, 1));
  bound();
  assert(observedAfterAwait === 'user-blocking', `expected user-blocking after await, got ${observedAfterAwait}`);

  // Error isolation: a throwing job must not stop subsequent jobs
  const ran: string[] = [];
  const origErr = console.error;
  console.error = () => {};
  try {
    scheduler.enqueueEvaluate(() => {
      ran.push('before');
      throw new Error('isolated failure');
    }, 'err-domain', 'user-visible');
    scheduler.enqueueEvaluate(() => {
      ran.push('after');
    }, 'err-domain', 'user-visible');

    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 10));
  } finally {
    console.error = origErr;
  }
  assert(
    JSON.stringify(ran) === JSON.stringify(['before', 'after']),
    `expected both jobs to run despite throw, got ${JSON.stringify(ran)}`,
  );
});

Deno.test('Wave 2.1: cooperative yielding splits over-budget batches and records long jobs', async () => {
  const prevBudget = scheduler.getSliceBudgetMs();
  scheduler.setSliceBudgetMs(2);
  scheduler.resetMetrics();

  try {
    const ran: number[] = [];
    const busyWait = (ms: number) => {
      const end = performance.now() + ms;
      while (performance.now() < end) { /* burn */ }
    };

    for (let i = 0; i < 4; i++) {
      scheduler.enqueueEvaluate(() => {
        busyWait(3);
        ran.push(i);
      }, 'heavy-domain', 'user-visible');
    }

    // After first microtask, only a subset should have run before yielding
    await Promise.resolve();
    const midCount = ran.length;

    // Wait for cooperative continuations to finish
    await new Promise((r) => setTimeout(r, 40));

    const metrics = scheduler.getMetrics();
    assert(ran.length === 4, `expected all 4 jobs to complete, got ${ran.length}`);
    assert(midCount < 4, `expected cooperative yield before all 4 jobs ran (midCount=${midCount})`);
    assert(metrics.totalYields >= 1, `expected >= 1 cooperative yield, got ${metrics.totalYields}`);
    assert(metrics.longJobs.length >= 1, `expected long individual jobs to be recorded, got ${metrics.longJobs.length}`);
  } finally {
    scheduler.setSliceBudgetMs(prevBudget);
  }
});

Deno.test('Wave 3: data-highlight tokenizeSearchQuery splits words cleanly via Intl.Segmenter', () => {
  const tokens = tokenizeSearchQuery('  Reactive   Signal, data-for!  ');
  assert(
    JSON.stringify(tokens) === JSON.stringify(['reactive', 'signal', 'data', 'for']) ||
    JSON.stringify(tokens) === JSON.stringify(['reactive', 'signal', 'data-for']),
    `unexpected tokens: ${JSON.stringify(tokens)}`,
  );
  assert(tokenizeSearchQuery('   ').length === 0, 'empty query yields empty token list');
});

Deno.test('Wave 2.3: hydrateChildrenCooperative halts on mid-yield cancellation and clears HYDRATING_KEY', async () => {
  const g = globalThis as Record<string, unknown>;
  const origHTMLElement = g.HTMLElement;
  const origSVGElement = g.SVGElement;
  class MockHTMLElement {
    constructor(public id: string) {}
  }
  class MockSVGElement {}
  g.HTMLElement = MockHTMLElement;
  g.SVGElement = MockSVGElement;

  const prevBudget = scheduler.getSliceBudgetMs();
  scheduler.setSliceBudgetMs(1);

  try {
    const children = [
      new MockHTMLElement('sec-0'),
      new MockHTMLElement('sec-1'),
      new MockHTMLElement('sec-2'),
      new MockHTMLElement('sec-3'),
    ];
    const root: Record<string | symbol, unknown> = { children };
    const processed: string[] = [];
    let cancelled = false;

    const runtime = {
      processElement(el: unknown) {
        const m = el as MockHTMLElement;
        processed.push(m.id);
        // Burn > 1ms so cooperative hydration yields after sec-0
        const end = performance.now() + 3;
        while (performance.now() < end) { /* burn */ }
        if (m.id === 'sec-0') {
          // Simulate component disconnect / cancellation while yielded
          cancelled = true;
        }
      },
    } as unknown as RuntimeContext;

    root[HYDRATING_KEY] = true;
    let completed = true;
    try {
      completed = await hydrateChildrenCooperative(
        root as unknown as Element,
        runtime,
        () => cancelled,
      );
    } finally {
      delete root[HYDRATING_KEY];
    }

    assert(completed === false, `expected hydration to return false when cancelled, got ${completed}`);
    assert(
      JSON.stringify(processed) === JSON.stringify(['sec-0']),
      `expected hydration to halt after sec-0, processed: ${JSON.stringify(processed)}`,
    );
    assert(root[HYDRATING_KEY] === undefined, 'HYDRATING_KEY must be cleared after cancellation');

    // Also verify HYDRATING_KEY is cleared if processElement throws
    root[HYDRATING_KEY] = true;
    let threw = false;
    try {
      await hydrateChildrenCooperative(
        root as unknown as Element,
        {
          processElement() {
            throw new Error('hydration boom');
          },
        } as unknown as RuntimeContext,
        () => false,
      );
    } catch {
      threw = true;
    } finally {
      delete root[HYDRATING_KEY];
    }
    assert(threw, 'expected hydration error to propagate');
    assert(root[HYDRATING_KEY] === undefined, 'HYDRATING_KEY must be cleared after throw');
  } finally {
    scheduler.setSliceBudgetMs(prevBudget);
    g.HTMLElement = origHTMLElement;
    g.SVGElement = origSVGElement;
  }
});

Deno.test('RC1: moving an element between different scope parents invalidates cached data stack', () => {
  const parentA: Record<string | symbol, unknown> = { parentNode: null, tagName: 'DIV' };
  const parentB: Record<string | symbol, unknown> = { parentNode: null, tagName: 'DIV' };
  const child: Record<string | symbol, unknown> = { parentNode: parentA, tagName: 'SPAN' };

  const cleanupA = addScopeToNode(parentA as unknown as Element, { owner: 'A' });
  const cleanupB = addScopeToNode(parentB as unknown as Element, { owner: 'B' });

  try {
    const stackBefore = getDataStack(child as unknown as Element);
    assert(stackBefore.length === 1 && stackBefore[0].owner === 'A', `expected scope A, got ${JSON.stringify(stackBefore)}`);

    // Move child to parentB and advance frame (as MutationObserver does on DOM reparenting)
    child.parentNode = parentB;
    advanceEvalFrame();

    const stackAfter = getDataStack(child as unknown as Element);
    assert(stackAfter.length === 1 && stackAfter[0].owner === 'B', `expected scope B after DOM move, got ${JSON.stringify(stackAfter)}`);
  } finally {
    cleanupA();
    cleanupB();
  }
});
