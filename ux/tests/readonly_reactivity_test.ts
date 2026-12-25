import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  computed,
  effect,
  isProxy,
  isReactive,
  isReadonly,
  reactive,
  readonly,
  ref,
  shallowReadonly,
  toRaw,
} from "../src/engine/reactivity.ts";

Deno.test("readonly() enforces deep immutability, caches proxy via WeakMap, and preserves ZCZS toRaw()", () => {
  const raw = { count: 1, nested: { label: "initial" } };
  const ro = readonly(raw);
  const roAgain = readonly(raw);

  // Zero-allocation WeakMap cache reuse
  assertEquals(ro, roAgain);
  assert(isReadonly(ro));
  assert(isProxy(ro));
  assertEquals(isReactive(ro), false);
  assertEquals(toRaw(ro), raw);

  // Nested objects are also deeply readonly
  assert(isReadonly(ro.nested));
  assertThrows(() => {
    (ro as any).count = 99;
  }, TypeError);
  assertThrows(() => {
    (ro.nested as any).label = "mutated";
  }, TypeError);
  assertThrows(() => {
    delete (ro as any).count;
  }, TypeError);
  assertThrows(() => {
    Object.defineProperty(ro, "extra", { value: 123 });
  }, TypeError);

  assertEquals(raw.count, 1);
  assertEquals(raw.nested.label, "initial");
});

Deno.test("readonly(reactive(obj)) tracks reactive updates while blocking mutations through readonly handle", () => {
  const state = reactive({ count: 10, nested: { value: "a" } });
  const ro = readonly(state);

  assert(isReadonly(ro));
  assert(isReactive(ro));
  assert(isProxy(ro));

  let observed = 0;
  let observedNested = "";
  effect(() => {
    observed = ro.count;
    observedNested = ro.nested.value;
  });

  assertEquals(observed, 10);
  assertEquals(observedNested, "a");

  // Mutating the underlying reactive state triggers effects watching the readonly handle
  state.count = 25;
  state.nested.value = "b";
  assertEquals(observed, 25);
  assertEquals(observedNested, "b");

  // Mutating through readonly handle throws TypeError and leaves state untouched
  assertThrows(() => {
    (ro as any).count = 999;
  }, TypeError);
  assertEquals(state.count, 25);
});

Deno.test("shallowReadonly() blocks root mutations while allowing nested object mutation", () => {
  const raw = { top: 1, nested: { inner: "ok" } };
  const sro = shallowReadonly(raw);

  assert(isReadonly(sro));
  assertEquals(isReadonly(sro.nested), false);

  assertThrows(() => {
    (sro as any).top = 2;
  }, TypeError);

  // Nested object is intentionally not deeply wrapped by shallowReadonly
  sro.nested.inner = "updated";
  assertEquals(raw.nested.inner, "updated");
});

Deno.test("isReadonly() returns true for computed() refs and false for mutable refs", () => {
  const base = ref(5);
  const doubled = computed(() => base.value * 2);

  assertEquals(isReadonly(base), false);
  assertEquals(isReadonly(doubled), true);
  assertEquals(doubled.value, 10);
  base.value = 7;
  assertEquals(doubled.value, 14);
});
