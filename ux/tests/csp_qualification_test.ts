import { assertEquals } from 'std/assert';
import { handleWorkerMessage } from '../src/engine/logic.worker.ts';
import executeScriptModule from '../src/modules/listeners/executeScript.ts';
import { evaluate } from '../src/engine/evaluator.ts';
import { addScopeToNode } from '../src/engine/scope.ts';
import { reactive } from '../src/engine/reactivity.ts';
import { createRuntimeStub } from './test_helpers.ts';

Deno.test('UX-A2: logic.worker executes EXECUTE_FN via CSP-safe NEG AST and shares SharedArrayBuffer heap', async () => {
  const posted: any[] = [];
  const origPostMessage = (globalThis as any).postMessage;
  (globalThis as any).postMessage = (msg: any) => posted.push(msg);

  try {
    // 1. Initialize shared heap
    const sab = new SharedArrayBuffer(64);
    handleWorkerMessage({ data: { type: 'INIT_HEAP', payload: sab } } as MessageEvent);

    // 2. Write & read via named tasks
    handleWorkerMessage({ data: { type: 'EXECUTE', id: 1, taskName: 'WRITE_HEAP', payload: { index: 2, value: 42.5 } } } as MessageEvent);
    handleWorkerMessage({ data: { type: 'EXECUTE', id: 2, taskName: 'READ_HEAP', payload: { index: 2 } } } as MessageEvent);
    assertEquals(posted.find((m) => m.id === 1)?.payload, true);
    assertEquals(posted.find((m) => m.id === 2)?.payload, 42.5);
    assertEquals(new Float64Array(sab)[2], 42.5);

    // 3. Execute arrow function off-thread via NEG AST (zero new Function)
    handleWorkerMessage({
      data: {
        type: 'EXECUTE_FN',
        id: 3,
        fn: '(a, b) => a * b + __heap[2]',
        args: [10, 2],
      },
    } as MessageEvent);
    await new Promise((r) => setTimeout(r, 10));
    assertEquals(posted.find((m) => m.id === 3)?.payload, 62.5);

    // 4. Reject dynamic code execution inside worker
    handleWorkerMessage({
      data: {
        type: 'EXECUTE_FN',
        id: 4,
        fn: '() => Function("return 1")()',
        args: [],
      },
    } as MessageEvent);
    await new Promise((r) => setTimeout(r, 10));
    assertEquals(posted.find((m) => m.id === 4)?.type, 'ERROR');
  } finally {
    (globalThis as any).postMessage = origPostMessage;
  }
});

Deno.test('UX-A2: executeScript listener runs through CSP-safe runtime.evaluate instead of new Function', () => {
  const runtime = createRuntimeStub();
  runtime.evaluate = (el, expr, extras) => evaluate(el, expr, runtime, extras);

  const listeners = new Map<string, EventListener>();
  const mockEl = {
    nodeType: 1,
    tagName: 'DIV',
    attributes: [],
    parentNode: null,
    addEventListener: (type: string, fn: EventListener) => listeners.set(type, fn),
    removeEventListener: (type: string) => listeners.delete(type),
  } as unknown as HTMLElement;

  const state = reactive({ ran: 0 });
  addScopeToNode(mockEl, state);

  const cleanup = executeScriptModule.listen(mockEl, runtime);
  const handler = listeners.get('execute-script')!;
  handler(new CustomEvent('execute-script', { detail: { script: 'ran = element.tagName === "DIV" ? 7 : 0' } }));
  assertEquals(state.ran, 7);

  cleanup?.();
  assertEquals(listeners.size, 0);
});

Deno.test('UX-A3: Zero new Function or eval() code calls exist anywhere in ux/src', async () => {
  const violations: string[] = [];

  async function scanDir(dir: string) {
    for await (const entry of Deno.readDir(dir)) {
      const full = `${dir}/${entry.name}`;
      if (entry.isDirectory) {
        await scanDir(full);
      } else if (entry.name.endsWith('.ts')) {
        const src = await Deno.readTextFile(full);
        // Strip single-line and multi-line comments before scanning
        const codeOnly = src
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/.*$/gm, '');
        if (/\bnew\s+Function\s*\(/.test(codeOnly) || /\beval\s*\(/.test(codeOnly)) {
          violations.push(full);
        }
      }
    }
  }

  await scanDir('ux/src');
  assertEquals(violations, [], `Found dynamic code execution in ux/src: ${violations.join(', ')}`);
});

Deno.test('UX-A3: Built production bundles contain zero new Function or eval() calls', async () => {
  const bundles = [
    'ux/dist/nexus-ux.js',
    'ux/dist/nexus-ux.min.js',
    'ux/dist/logic.worker.js',
    'ux/dist/logic.worker.min.js',
  ];
  for (const path of bundles) {
    let content: string;
    try {
      content = await Deno.readTextFile(path);
    } catch {
      continue;
    }
    const codeOnly = content
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assertEquals(
      /\bnew\s+Function\s*\(/.test(codeOnly),
      false,
      `Found "new Function(" in built artifact ${path}`
    );
    assertEquals(
      /(?:^|[^.$\w])eval\s*\(/.test(codeOnly),
      false,
      `Found direct "eval(" in built artifact ${path}`
    );
  }
});
