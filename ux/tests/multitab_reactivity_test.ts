import { assert, assertEquals } from "jsr:@std/assert@1";
import { effect, reactive, untrack } from "../src/engine/reactivity.ts";
import { scheduler } from "../src/engine/scheduler.ts";

Deno.test("untrack() prevents reads and Proxy `in` checks from subscribing the enclosing effect", () => {
  const globals = reactive<{ query: string; searchTicks: number[] }>({
    query: "",
    searchTicks: [],
  });

  let runs = 0;
  effect(() => {
    runs++;
    // Track only `query`
    void globals.query;

    // Simulate `with (scope)` assignment (`in` trap + set) inside an untracked callback
    untrack(() => {
      if ("searchTicks" in globals) {
        globals.searchTicks = [1, 2, 3];
      }
    });
  });

  assertEquals(runs, 1);

  // Mutating `searchTicks` externally must NOT re-trigger the effect
  globals.searchTicks = [4, 5, 6];
  assertEquals(runs, 1);

  // Mutating the tracked `query` signal MUST still re-trigger the effect
  globals.query = "nexus";
  assertEquals(runs, 2);
});

Deno.test("two competing tab effects using untrack() do not ping-pong on fresh array writes", async () => {
  const globals = reactive<{ query: string; searchTicks: number[] }>({
    query: "",
    searchTicks: [],
  });

  let tab0Runs = 0;
  let tab1Runs = 0;

  const scheduleHighlight = (onRun: () => void) => {
    const runner = effect(
      () => {
        onRun();
        void globals.query;
        // Write a fresh [] reference inside untrack(), mirroring highlight.ts onUpdate(0, [])
        untrack(() => {
          void ("searchTicks" in globals);
          globals.searchTicks = [];
        });
      },
      {
        scheduler: () => {
          scheduler.enqueueEvaluate(runner, "highlight-test", "user-visible");
        },
      },
    );
    return runner;
  };

  scheduleHighlight(() => tab0Runs++);
  scheduleHighlight(() => tab1Runs++);

  await new Promise<void>((r) => scheduler.nextTick(r));
  assertEquals(tab0Runs, 1);
  assertEquals(tab1Runs, 1);

  globals.query = "mesh";
  await new Promise<void>((r) => scheduler.nextTick(r));
  // Wait one extra macrotask to ensure no deferred ping-pong reschedules
  await new Promise((r) => setTimeout(r, 20));
  assertEquals(tab0Runs, 2);
  assertEquals(tab1Runs, 2);
});

Deno.test("scheduler breaks runaway reactive ping-pong loops instead of hanging", async () => {
  const state = reactive({ a: 0, b: 0 });
  let countA = 0;
  let countB = 0;

  const origError = console.error;
  const logged: string[] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };

  try {
    const jobA = effect(
      () => {
        countA++;
        void state.a;
        state.b = countA;
      },
      {
        scheduler: () => scheduler.enqueueEvaluate(jobA, "cycle-test", "user-visible"),
      },
    );

    const jobB = effect(
      () => {
        countB++;
        void state.b;
        state.a = countB;
      },
      {
        scheduler: () => scheduler.enqueueEvaluate(jobB, "cycle-test", "user-visible"),
      },
    );

    // Wait for cooperative flush + breaker termination
    await new Promise((r) => setTimeout(r, 150));

    // Must have bounded itself at MAX_RUNS_PER_DRAIN (100) + initial sync run
    assert(countA <= 105, `Expected runaway jobA to be bounded, got ${countA}`);
    assert(countB <= 105, `Expected runaway jobB to be bounded, got ${countB}`);
    assert(
      logged.some((m) => m.includes("Runaway reactive cycle detected")),
      `Expected scheduler breaker diagnostic log, got: ${JSON.stringify(logged)}`,
    );
  } finally {
    console.error = origError;
  }
});
