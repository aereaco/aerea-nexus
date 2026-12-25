#!/usr/bin/env -S deno run -A
/**
 * Reproducible Nexus-UX Reactivity Micro-Benchmark
 *
 * Run with:
 *   deno run -A scripts/bench-ux.ts
 */
import { computed, effect, reactive, readonly, ref, stop } from "../ux/src/engine/reactivity.ts";

interface BenchResult {
  name: string;
  iterations: number;
  totalMs: number;
  nsPerOp: number;
  opsPerSec: number;
}

function bench(name: string, iterations: number, fn: () => void): BenchResult {
  // Warmup
  for (let i = 0; i < Math.min(2_000, Math.floor(iterations / 10)); i++) fn();
  const start = performance.now();
  for (let i = 0; i < iterations; i++) fn();
  const totalMs = performance.now() - start;
  const nsPerOp = (totalMs * 1e6) / iterations;
  const opsPerSec = Math.round((iterations / totalMs) * 1000);
  return { name, iterations, totalMs, nsPerOp, opsPerSec };
}

const results: BenchResult[] = [];

// 1. Signal write + single reactive effect propagation
{
  const count = ref(0);
  let sink = 0;
  const runner = effect(() => {
    sink = count.value * 2;
  });
  results.push(bench("ref write -> 1 effect", 200_000, () => {
    count.value++;
  }));
  stop(runner);
  if (sink === -1) console.log(sink);
}

// 2. Reactive object property write + computed read
{
  const state = reactive({ a: 1, b: 2 });
  const sum = computed(() => state.a + state.b);
  let sink = 0;
  results.push(bench("reactive write -> computed read", 200_000, () => {
    state.a++;
    sink += sum.value;
  }));
  if (sink === -1) console.log(sink);
}

// 3. Readonly proxy read through WeakMap cache (ZCZS)
{
  const state = reactive({ metric: 42, nested: { fps: 60 } });
  const ro = readonly(state);
  let sink = 0;
  results.push(bench("readonly proxy nested read", 200_000, () => {
    sink += ro.metric + ro.nested.fps;
  }));
  if (sink === -1) console.log(sink);
}

// 4. Fan-out: 1 signal -> 10 reactive effects
{
  const sig = ref(0);
  let sink = 0;
  const runners = Array.from({ length: 10 }, (_, idx) =>
    effect(() => {
      sink += sig.value + idx;
    })
  );
  results.push(bench("ref write -> 10 effects fan-out", 50_000, () => {
    sig.value++;
  }));
  for (const r of runners) stop(r);
  if (sink === -1) console.log(sink);
}

console.log("\n=== Nexus-UX Reactivity Micro-Benchmark (Deno) ===");
console.log(
  `${"Benchmark".padEnd(36)} | ${"Iters".padStart(8)} | ${"Total ms".padStart(10)} | ${"ns/op".padStart(10)} | ${"ops/sec".padStart(12)}`
);
console.log("-".repeat(88));
for (const r of results) {
  console.log(
    `${r.name.padEnd(36)} | ${String(r.iterations).padStart(8)} | ${r.totalMs.toFixed(2).padStart(10)} | ${r.nsPerOp.toFixed(1).padStart(10)} | ${r.opsPerSec.toLocaleString().padStart(12)}`
  );
}
console.log("");
