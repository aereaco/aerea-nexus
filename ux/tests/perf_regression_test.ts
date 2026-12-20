import { stylesheet, _setJitCompilerForTest } from '../src/modules/attributes/stylesheet.ts';
import { evaluate } from '../src/engine/evaluator.ts';
import { addScopeToNode, createScopeProxy } from '../src/engine/scope.ts';
import { scheduler, getEvalFrame, advanceEvalFrame } from '../src/engine/scheduler.ts';
import { reactive, shallowReactive, effect, ref, unref } from '../src/engine/reactivity.ts';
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
