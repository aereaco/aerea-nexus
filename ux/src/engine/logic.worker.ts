/**
 * Logic Worker
 * Executes heavy logic off the main thread without `new Function` / `unsafe-eval`.
 * Shares numeric state via SharedArrayBuffer (`_heapView`) when available.
 */

import { parseNegProgram, executeNegProgram, type CompiledNegProgram } from './negAst.ts';

let _heapView: Float64Array | null = null;
let _heapFloatBits: BigInt64Array | null = null;
let _heapIntView: Int32Array | null = null;
let _heapBoolView: Uint8Array | null = null;
let _heapShared = false;
const compiledFnCache = new Map<string, CompiledNegProgram>();

// Reusable 8-byte scratch buffer for tear-free IEEE-754 Float64 <-> BigInt64 Atomics.
const _workerF64Buf = new ArrayBuffer(8);
const _workerF64View = new Float64Array(_workerF64Buf);
const _workerI64View = new BigInt64Array(_workerF64Buf);
const _WORKER_ATOMIC_F64 =
  typeof Atomics !== 'undefined' && typeof BigInt64Array !== 'undefined';

function readSharedFloat(index: number): number | undefined {
  if (!_heapView || index < 0 || index >= _heapView.length) return undefined;
  if (_heapShared && _heapFloatBits && _WORKER_ATOMIC_F64) {
    _workerI64View[0] = Atomics.load(_heapFloatBits, index);
    return _workerF64View[0];
  }
  return _heapView[index];
}

function writeSharedFloat(index: number, value: number): boolean {
  if (!_heapView || index < 0 || index >= _heapView.length) return false;
  if (_heapShared && _heapFloatBits && _WORKER_ATOMIC_F64) {
    _workerF64View[0] = value;
    Atomics.store(_heapFloatBits, index, _workerI64View[0]);
  } else {
    _heapView[index] = value;
  }
  return true;
}

const WORKER_SAFE_GLOBALS: Record<string, unknown> = {
  Math,
  Number,
  String,
  Boolean,
  Array,
  Object,
  Date,
  RegExp,
  JSON,
  Map,
  Set,
  Error,
  TypeError,
  RangeError,
  Float64Array,
  BigInt64Array: typeof BigInt64Array !== 'undefined' ? BigInt64Array : undefined,
  Int32Array,
  Uint8Array,
  Atomics: typeof Atomics !== 'undefined' ? Atomics : undefined,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  Infinity,
  NaN,
  undefined,
};

function describeWorkerFnError(err: unknown): string {
  if (err instanceof ReferenceError) {
    return `${err.message} — runInWorker() cannot see variables closed over from the caller's scope; pass them explicitly via the "args" parameter instead.`;
  }
  return err instanceof Error ? err.message : String(err);
}

export function handleWorkerMessage(e: MessageEvent): void {
  const { type, payload, id, taskName, fn, args } = e.data || {};

  switch (type) {
    case 'INIT_HEAP':
      if (payload instanceof SharedArrayBuffer || payload instanceof ArrayBuffer) {
        // Match SignalHeap's exact 16-byte-per-slot layout (8B Float64 + 4B Int32 + 4B Uint8/pad)
        const slotCount = Math.floor(payload.byteLength / 16);
        if (slotCount > 0) {
          _heapShared = typeof SharedArrayBuffer !== 'undefined' && payload instanceof SharedArrayBuffer;
          _heapView = new Float64Array(payload, 0, slotCount);
          _heapFloatBits = _heapShared && _WORKER_ATOMIC_F64 ? new BigInt64Array(payload, 0, slotCount) : null;
          _heapIntView = new Int32Array(payload, slotCount * 8, slotCount);
          _heapBoolView = new Uint8Array(payload, slotCount * 12, slotCount);
          postLog('Heap initialized in worker');
        }
      }
      break;

    case 'EXECUTE':
      try {
        const result = executeTask(taskName, payload);
        self.postMessage({ type: 'RESULT', id, payload: result });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        self.postMessage({ type: 'ERROR', id, error: message });
      }
      break;

    case 'EXECUTE_FN':
      (async () => {
        try {
          if (typeof fn !== 'string' || !fn.trim()) {
            throw new TypeError('Invalid worker function source');
          }
          let program = compiledFnCache.get(fn);
          if (!program) {
            program = parseNegProgram(fn);
            if (compiledFnCache.size > 256) {
              const firstKey = compiledFnCache.keys().next().value;
              if (firstKey !== undefined) compiledFnCache.delete(firstKey);
            }
            compiledFnCache.set(fn, program);
          }
          const workerScope = _heapView
            ? {
                ...WORKER_SAFE_GLOBALS,
                __heap: _heapView,
                __heapFloatBits: _heapFloatBits,
                __heapInt: _heapIntView,
                __heapBool: _heapBoolView,
                __readFloat: readSharedFloat,
                __writeFloat: writeSharedFloat,
              }
            : WORKER_SAFE_GLOBALS;
          const evaluated = executeNegProgram(program, undefined, workerScope);
          if (typeof evaluated !== 'function') {
            throw new TypeError('Worker EXECUTE_FN payload must evaluate to a function');
          }
          const callArgs = Array.isArray(args) ? args : [];
          const result = await (evaluated as (...a: unknown[]) => unknown)(...callArgs);
          self.postMessage({ type: 'RESULT', id, payload: result });
        } catch (err: unknown) {
          const message = describeWorkerFnError(err);
          self.postMessage({ type: 'ERROR', id, error: message });
        }
      })();
      break;
  }
}

const isWorkerScope = typeof (globalThis as Record<string, unknown>).WorkerGlobalScope !== 'undefined' && typeof document === 'undefined';
if (isWorkerScope) {
  self.onmessage = handleWorkerMessage;
}

function postLog(...args: unknown[]) {
  if (isWorkerScope) {
    self.postMessage({ type: 'LOG', payload: args });
  }
}

// Registry of tasks available to the worker
const tasks: Record<string, (data: unknown) => unknown> = {
  'READ_HEAP': (data: unknown) => {
    const { index } = (data || {}) as { index: number };
    if (typeof index !== 'number') return undefined;
    return readSharedFloat(index);
  },

  'WRITE_HEAP': (data: unknown) => {
    const { index, value } = (data || {}) as { index: number; value: number };
    if (typeof index !== 'number' || typeof value !== 'number') return false;
    return writeSharedFloat(index, value);
  },

  'READ_INT': (data: unknown) => {
    const { index } = (data || {}) as { index: number };
    if (!_heapIntView || typeof index !== 'number' || index < 0 || index >= _heapIntView.length) {
      return undefined;
    }
    return _heapShared && typeof Atomics !== 'undefined'
      ? Atomics.load(_heapIntView, index)
      : _heapIntView[index];
  },

  'WRITE_INT': (data: unknown) => {
    const { index, value } = (data || {}) as { index: number; value: number };
    if (!_heapIntView || typeof index !== 'number' || index < 0 || index >= _heapIntView.length) {
      return false;
    }
    if (_heapShared && typeof Atomics !== 'undefined') {
      Atomics.store(_heapIntView, index, value | 0);
    } else {
      _heapIntView[index] = value | 0;
    }
    return true;
  },

  'READ_BOOL': (data: unknown) => {
    const { index } = (data || {}) as { index: number };
    if (!_heapBoolView || typeof index !== 'number' || index < 0 || index >= _heapBoolView.length) {
      return undefined;
    }
    const raw = _heapShared && typeof Atomics !== 'undefined'
      ? Atomics.load(_heapBoolView, index)
      : _heapBoolView[index];
    return raw === 1;
  },

  'WRITE_BOOL': (data: unknown) => {
    const { index, value } = (data || {}) as { index: number; value: boolean };
    if (!_heapBoolView || typeof index !== 'number' || index < 0 || index >= _heapBoolView.length) {
      return false;
    }
    const bit = value ? 1 : 0;
    if (_heapShared && typeof Atomics !== 'undefined') {
      Atomics.store(_heapBoolView, index, bit);
    } else {
      _heapBoolView[index] = bit;
    }
    return true;
  },

  'PREDICT_TRAJECTORY': (data: unknown) => {
    const { history, candidates } = data as {
      history: { x: number; y: number; z: number; t: number }[];
      candidates: { id: number; left: number; top: number; width: number; height: number }[];
    };
    if (!history || history.length < 3) return { matchedIds: [] };

    const p0 = history[history.length - 3];
    const p2 = history[history.length - 1];
    const dt = (p2.t - p0.t) / 1000;
    if (dt <= 0) return { matchedIds: [] };

    const vx = (p2.x - p0.x) / dt;
    const vy = (p2.y - p0.y) / dt;
    const speed = Math.sqrt(vx * vx + vy * vy);

    if (speed < 50) return { matchedIds: [], speed };

    const timeHorizon = 0.15; // 150ms prediction
    const projX = p2.x + vx * timeHorizon;
    const projY = p2.y + vy * timeHorizon;

    const minX = Math.min(p2.x, projX) - 20;
    const minY = Math.min(p2.y, projY) - 20;
    const maxX = Math.max(p2.x, projX) + 20;
    const maxY = Math.max(p2.y, projY) + 20;

    const matchedIds: number[] = [];
    let minD = Infinity;
    let snappedId: number | undefined = undefined;
    let snappedCx = 0;
    let snappedCy = 0;

    const len = candidates ? candidates.length : 0;
    for (let i = 0; i < len; i++) {
      const c = candidates[i];
      const cx = c.left + c.width / 2;
      const cy = c.top + c.height / 2;

      if (cx >= minX && cx <= maxX && cy >= minY && cy <= maxY) {
        matchedIds.push(c.id);
        const d = Math.hypot(cx - projX, cy - projY);
        if (d < minD) {
          minD = d;
          snappedId = c.id;
          snappedCx = cx;
          snappedCy = cy;
        }
      }
    }

    return {
      matchedIds,
      snappedId,
      snappedTarget: snappedId ? { cx: snappedCx, cy: snappedCy } : undefined,
      speed,
      vx,
      vy,
      projX,
      projY
    };
  }
};

function executeTask(taskName: string, data: unknown): unknown {
  if (taskName in tasks) {
    return tasks[taskName](data);
  }
  throw new Error(`Unknown task: ${taskName}`);
}

// Signal readiness when inside dedicated worker
postLog('Worker ready');
