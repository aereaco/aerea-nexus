import type { RuntimeContext } from '../src/engine/composition.ts';
import { reactive, unref } from '../src/engine/reactivity.ts';

export function createRuntimeStub(): RuntimeContext {
  const globals = reactive<Record<string, unknown>>({});
  const actions: Record<string, (...args: any[]) => unknown> = {};
  return {
    isDevMode: false,
    globalSignals: () => globals,
    setGlobalSignal: (k: string, v: unknown) => {
      globals[k] = v;
    },
    globalActions: () => actions,
    unref,
  } as unknown as RuntimeContext;
}
