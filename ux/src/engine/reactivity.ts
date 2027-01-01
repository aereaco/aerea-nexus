/// <reference path="./composition.ts" />
import { CLEANUP_FUNCTIONS_KEY, EFFECT_RUNNERS_KEY, RUN_EFFECT_RUNNERS_KEY, DATA_STACK_KEY, LOCAL_SCOPES_KEY, MARKER_KEY } from './consts.ts';
import { reportError, errMsg, toError } from './debug.ts';
import { scheduler } from './scheduler.ts';

// =============================================================================
// ZCZS: Zero-Copy Zero-Serialization Infrastructure (Embedded)
// =============================================================================
export const ZCZS_SUPPORTED = typeof SharedArrayBuffer !== 'undefined';

// Reusable 8-byte scratch buffer for IEEE-754 Float64 <-> BigInt64 bit-reinterpretation.
// Note: Atomics on BigInt64Array guarantees tear-free 64-bit shared float reads/writes across
// threads, though JS engines box BigInt values at the API boundary (not zero-allocation).
const _f64BitBuf = new ArrayBuffer(8);
const _f64BitView = new Float64Array(_f64BitBuf);
const _i64BitView = new BigInt64Array(_f64BitBuf);
const _ATOMIC_F64_SUPPORTED =
  typeof Atomics !== 'undefined' && typeof BigInt64Array !== 'undefined';

interface HeapSegment {
  float: Float64Array;
  floatBits: BigInt64Array | null;
  int: Int32Array;
  bool: Uint8Array;
  capacity: number;
  shared: boolean;
}

const OVERFLOW_SEGMENT_SIZE = 1024;

function isInt32(v: number): boolean {
  return Number.isInteger(v) && v >= -2147483648 && v <= 2147483647;
}

class SignalHeap {
  private _segments: HeapSegment[];
  private _seg0Capacity: number;
  private _totalCapacity: number;
  private _stringHeap: Map<string, string>;
  private _stringPool: Map<string, number>;
  private _objectHeap: Map<string, unknown>;
  private _arrayHeap: Map<string, unknown[]>;
  private _indexMap: Map<string, number>;
  private _typeMap: Map<string, 'float' | 'int' | 'bool' | 'string' | 'object' | 'array'>;
  private _freeSlots: number[] = [];
  private _nextIndex: number = 0;
  private _shared: boolean = false;
  private _sharedBuffer: SharedArrayBuffer | null = null;

  constructor(size: number = 1024, shared: boolean = false) {
    this._shared = shared && ZCZS_SUPPORTED;
    this._seg0Capacity = size;
    this._totalCapacity = size;
    if (this._shared) {
      // Partition segment 0 into non-overlapping aligned slots (16 bytes/slot: 8 Float64 + 4 Int32 + 4 Uint8/pad)
      const sab = new SharedArrayBuffer(size * 16);
      this._sharedBuffer = sab;
      this._segments = [{
        float: new Float64Array(sab, 0, size),
        floatBits: _ATOMIC_F64_SUPPORTED ? new BigInt64Array(sab, 0, size) : null,
        int: new Int32Array(sab, size * 8, size),
        bool: new Uint8Array(sab, size * 12, size),
        capacity: size,
        shared: true,
      }];
    } else {
      this._segments = [{
        float: new Float64Array(size),
        floatBits: null,
        int: new Int32Array(size),
        bool: new Uint8Array(size),
        capacity: size,
        shared: false,
      }];
    }
    this._stringHeap = new Map();
    this._stringPool = new Map();
    this._objectHeap = new Map();
    this._arrayHeap = new Map();
    this._indexMap = new Map();
    this._typeMap = new Map();
  }

  private _ensureCapacityFor(index: number): void {
    while (index >= this._totalCapacity) {
      const cap = OVERFLOW_SEGMENT_SIZE;
      // Overflow segments are intentionally local-only (not mapped into segment-0 SharedArrayBuffer).
      // Callers must check `isSlotShared(slot)` before sharing slots with off-thread workers.
      this._segments.push({
        float: new Float64Array(cap),
        floatBits: null,
        int: new Int32Array(cap),
        bool: new Uint8Array(cap),
        capacity: cap,
        shared: false,
      });
      this._totalCapacity += cap;
    }
  }

  private _locate(index: number): { seg: HeapSegment; offset: number } | null {
    if (index < 0 || index >= this._totalCapacity) return null;
    if (index < this._seg0Capacity) {
      return { seg: this._segments[0], offset: index };
    }
    const rel = index - this._seg0Capacity;
    const segIdx = 1 + Math.floor(rel / OVERFLOW_SEGMENT_SIZE);
    const seg = this._segments[segIdx];
    return seg ? { seg, offset: rel % OVERFLOW_SEGMENT_SIZE } : null;
  }

  private _allocateSlot(key: string, type: 'float' | 'int' | 'bool' | 'string' | 'object' | 'array'): number {
    if (this._indexMap.has(key)) {
      this._typeMap.set(key, type);
      return this._indexMap.get(key)!;
    }
    const index = this._freeSlots.length > 0 ? this._freeSlots.pop()! : this._nextIndex++;
    this._ensureCapacityFor(index);
    this._indexMap.set(key, index);
    this._typeMap.set(key, type);
    return index;
  }

  get capacity(): number { return this._totalCapacity; }
  get sharedCapacity(): number { return this._shared ? this._seg0Capacity : 0; }
  get activeCount(): number { return this._indexMap.size; }
  get freeSlotCount(): number { return this._freeSlots.length; }
  get segmentCount(): number { return this._segments.length; }
  get isShared(): boolean { return this._shared; }
  getSharedBuffer(): SharedArrayBuffer | null { return this._sharedBuffer; }
  getSlot(key: string): number | undefined { return this._indexMap.get(key); }
  /**
   * Returns true strictly when `slot` resides inside the SharedArrayBuffer-backed segment 0
   * visible to off-thread workers. Overflow segments (>= seg0Capacity) always return false.
   */
  isSlotShared(slot: number): boolean {
    return this._shared && Number.isInteger(slot) && slot >= 0 && slot < this._seg0Capacity;
  }
  /** Returns true strictly when `key` is mapped to a worker-visible SharedArrayBuffer slot. */
  isKeyShared(key: string): boolean {
    const slot = this._indexMap.get(key);
    return slot !== undefined && this.isSlotShared(slot);
  }
  getLayout(): { slotCount: number; shared: boolean } {
    return { slotCount: this._seg0Capacity, shared: this._shared };
  }

  allocateForValue(key: string, value: unknown): number {
    if (typeof value === 'number') {
      if (isInt32(value)) return this.allocateInt(key);
      return this.allocateNumeric(key);
    } else if (typeof value === 'boolean') {
      return this.allocateBoolean(key);
    } else if (typeof value === 'string') {
      return this.allocateString(key);
    } else if (Array.isArray(value)) {
      return this.allocateArray(key);
    } else if (typeof value === 'object' && value !== null) {
      return this.allocateObject(key);
    }
    return this.allocateObject(key);
  }

  allocateNumeric(key: string): number { return this._allocateSlot(key, 'float'); }
  allocateInt(key: string): number { return this._allocateSlot(key, 'int'); }
  allocateBoolean(key: string): number { return this._allocateSlot(key, 'bool'); }
  allocateString(key: string): number { return this._allocateSlot(key, 'string'); }
  allocateObject(key: string): number { return this._allocateSlot(key, 'object'); }
  allocateArray(key: string): number { return this._allocateSlot(key, 'array'); }

  set(key: string, value: unknown): void {
    if (typeof value === 'number') {
      const existing = this._typeMap.get(key);
      if (existing === 'float') {
        // Keep float-typed slots stable even when assigned whole numbers (e.g. 0, 2, 1e150)
        // so cross-thread worker float views never diverge from main-thread reads.
        this.setNumeric(key, value);
      } else if (isInt32(value)) {
        this.setInt(key, value);
      } else {
        this.setNumeric(key, value);
      }
    } else if (typeof value === 'boolean') {
      this.setBoolean(key, value);
    } else if (typeof value === 'string') {
      this.setString(key, value);
    } else if (Array.isArray(value)) {
      this.setArray(key, value);
    } else if (typeof value === 'object' && value !== null) {
      this.setObject(key, value);
    }
  }

  get(key: string): unknown {
    const type = this._typeMap.get(key);
    switch (type) {
      case 'float': return this.getNumeric(key);
      case 'int': return this.getInt(key);
      case 'bool': return this.getBoolean(key);
      case 'string': return this.getString(key);
      case 'array': return this.getArray(key);
      case 'object': return this.getObject(key);
      default: return undefined;
    }
  }

  setNumeric(key: string, value: number): void {
    const index = this.allocateNumeric(key);
    const loc = this._locate(index);
    if (!loc) return;
    if (loc.seg.shared && loc.seg.floatBits && _ATOMIC_F64_SUPPORTED) {
      _f64BitView[0] = value;
      Atomics.store(loc.seg.floatBits, loc.offset, _i64BitView[0]);
    } else {
      loc.seg.float[loc.offset] = value;
    }
  }
  getNumeric(key: string): number | undefined {
    const index = this._indexMap.get(key);
    const loc = index !== undefined ? this._locate(index) : null;
    if (!loc) return undefined;
    if (loc.seg.shared && loc.seg.floatBits && _ATOMIC_F64_SUPPORTED) {
      _i64BitView[0] = Atomics.load(loc.seg.floatBits, loc.offset);
      return _f64BitView[0];
    }
    return loc.seg.float[loc.offset];
  }
  setInt(key: string, value: number): void {
    const index = this.allocateInt(key);
    const loc = this._locate(index);
    if (!loc) return;
    if (loc.seg.shared && typeof Atomics !== 'undefined') {
      Atomics.store(loc.seg.int, loc.offset, value | 0);
    } else {
      loc.seg.int[loc.offset] = value | 0;
    }
  }
  getInt(key: string): number | undefined {
    const index = this._indexMap.get(key);
    const loc = index !== undefined ? this._locate(index) : null;
    if (!loc || index === undefined) return undefined;
    if (loc.seg.shared && typeof Atomics !== 'undefined') {
      return Atomics.load(loc.seg.int, loc.offset);
    }
    return loc.seg.int[loc.offset];
  }
  setBoolean(key: string, value: boolean): void {
    const index = this.allocateBoolean(key);
    const loc = this._locate(index);
    if (!loc) return;
    const bit = value ? 1 : 0;
    if (loc.seg.shared && typeof Atomics !== 'undefined') {
      Atomics.store(loc.seg.bool, loc.offset, bit);
    } else {
      loc.seg.bool[loc.offset] = bit;
    }
  }
  getBoolean(key: string): boolean | undefined {
    const index = this._indexMap.get(key);
    const loc = index !== undefined ? this._locate(index) : null;
    if (!loc || index === undefined) return undefined;
    if (loc.seg.shared && typeof Atomics !== 'undefined') {
      return Atomics.load(loc.seg.bool, loc.offset) === 1;
    }
    return loc.seg.bool[loc.offset] === 1;
  }
  setString(key: string, value: string): void {
    this._allocateSlot(key, 'string');
    if (!this._stringPool.has(value)) {
      this._stringPool.set(value, this._stringPool.size);
    }
    this._stringHeap.set(key, value);
  }
  getString(key: string): string | undefined { return this._stringHeap.get(key); }
  setObject(key: string, value: unknown): void {
    this._allocateSlot(key, 'object');
    this._objectHeap.set(key, value);
  }
  getObject(key: string): unknown | undefined { return this._objectHeap.get(key); }
  setArray(key: string, value: unknown[]): void {
    this._allocateSlot(key, 'array');
    this._arrayHeap.set(key, value);
  }
  getArray(key: string): unknown[] | undefined { return this._arrayHeap.get(key); }
  has(key: string): boolean { return this._indexMap.has(key); }
  getType(key: string): string | undefined { return this._typeMap.get(key); }
  delete(key: string): void {
    const idx = this._indexMap.get(key);
    if (idx !== undefined) {
      const loc = this._locate(idx);
      if (loc) {
        if (loc.seg.shared && typeof Atomics !== 'undefined') {
          if (loc.seg.floatBits && _ATOMIC_F64_SUPPORTED) {
            Atomics.store(loc.seg.floatBits, loc.offset, 0n);
          } else {
            loc.seg.float[loc.offset] = 0;
          }
          Atomics.store(loc.seg.int, loc.offset, 0);
          Atomics.store(loc.seg.bool, loc.offset, 0);
        } else {
          loc.seg.float[loc.offset] = 0;
          loc.seg.int[loc.offset] = 0;
          loc.seg.bool[loc.offset] = 0;
        }
      }
      this._freeSlots.push(idx);
    }
    const strVal = this._stringHeap.get(key);
    this._indexMap.delete(key);
    this._typeMap.delete(key);
    this._stringHeap.delete(key);
    if (strVal !== undefined) {
      let stillReferenced = false;
      for (const existing of this._stringHeap.values()) {
        if (existing === strVal) {
          stillReferenced = true;
          break;
        }
      }
      if (!stillReferenced) {
        this._stringPool.delete(strVal);
      }
    }
    this._objectHeap.delete(key);
    this._arrayHeap.delete(key);
  }
  attachSharedBuffer(sab: SharedArrayBuffer): void {
    if (this._shared) return;
    const slotCount = Math.floor(sab.byteLength / 16);
    if (slotCount <= 0) return;
    if (this._segments.length > 1 && slotCount !== this._seg0Capacity) {
      throw new RangeError(
        `[SignalHeap] Cannot attach SharedArrayBuffer of ${slotCount} slots after overflow segments were allocated for seg0=${this._seg0Capacity}`
      );
    }
    if (slotCount < this._nextIndex) {
      throw new RangeError(
        `[SignalHeap] Cannot attach SharedArrayBuffer of ${slotCount} slots: ${this._nextIndex} slots already allocated`
      );
    }

    const prevSeg0 = this._segments[0];
    const newFloat = new Float64Array(sab, 0, slotCount);
    const newFloatBits = _ATOMIC_F64_SUPPORTED ? new BigInt64Array(sab, 0, slotCount) : null;
    const newInt = new Int32Array(sab, slotCount * 8, slotCount);
    const newBool = new Uint8Array(sab, slotCount * 12, slotCount);

    // Preserve boot-time heap writes before swapping segment 0 views; overflow segments stay intact
    newFloat.set(prevSeg0.float.subarray(0, Math.min(prevSeg0.float.length, slotCount)));
    newInt.set(prevSeg0.int.subarray(0, Math.min(prevSeg0.int.length, slotCount)));
    newBool.set(prevSeg0.bool.subarray(0, Math.min(prevSeg0.bool.length, slotCount)));

    this._shared = true;
    this._sharedBuffer = sab;
    const delta = slotCount - this._seg0Capacity;
    this._seg0Capacity = slotCount;
    this._totalCapacity += delta;
    this._segments[0] = {
      float: newFloat,
      floatBits: newFloatBits,
      int: newInt,
      bool: newBool,
      capacity: slotCount,
      shared: true,
    };
    console.log('[SignalHeap] Attached SharedArrayBuffer');
  }
}

export { SignalHeap };
export const heap = new SignalHeap();

// =============================================================================
// Ownership & Borrow Tracker
// =============================================================================
const OWNERSHIP_KEY = Symbol.for('nexus.ownership');
const BORROW_KEY = Symbol.for('nexus.borrow');

export interface Ownership {
  ownerId: string;
  refCount: number;
  acquiredAt: number;
}
export interface Borrow {
  borrower: object;
  type: 'immutable' | 'mutable';
  borrowedAt: number;
}

class OwnershipTracker {
  private _ownerships = new WeakMap<object, Ownership>();
  private _borrows = new WeakMap<object, Borrow[]>();

  acquire(value: object, ownerId: string): void {
    const ownership = { ownerId, refCount: 1, acquiredAt: Date.now() };
    this._ownerships.set(value, ownership);
    (value as any)[OWNERSHIP_KEY] = ownership;
  }
  release(value: object, ownerId: string): void {
    const ownership = this._ownerships.get(value);
    if (!ownership || ownership.ownerId !== ownerId) return;
    ownership.refCount--;
    if (ownership.refCount <= 0) {
      this._ownerships.delete(value);
      delete (value as any)[OWNERSHIP_KEY];
    }
  }
  borrowImmutable(value: object, borrower: object): boolean {
    const borrows = this._borrows.get(value) || [];
    if (borrows.some(b => b.type === 'mutable')) return false;
    borrows.push({ borrower, type: 'immutable', borrowedAt: Date.now() });
    this._borrows.set(value, borrows);
    (value as any)[BORROW_KEY] = borrows[borrows.length - 1];
    return true;
  }
  borrowMutable(value: object, borrower: object): boolean {
    const borrows = this._borrows.get(value);
    if (borrows && borrows.length > 0) return false;
    const borrow = { borrower, type: 'mutable' as const, borrowedAt: Date.now() };
    this._borrows.set(value, [borrow]);
    (value as any)[BORROW_KEY] = borrow;
    return true;
  }
  returnBorrow(value: object, borrower: object): void {
    const borrows = this._borrows.get(value);
    if (!borrows) return;
    const idx = borrows.findIndex(b => b.borrower === borrower);
    if (idx !== -1) {
      borrows.splice(idx, 1);
      if (borrows.length === 0) this._borrows.delete(value);
      delete (value as any)[BORROW_KEY];
    }
  }
  validateBorrow(value: object, type: 'immutable' | 'mutable'): void {
    const borrows = this._borrows.get(value);
    if (type === 'mutable' && borrows && borrows.length > 0) {
      throw new Error(`Mutable borrow denied for ${type}: active borrows exist`);
    }
    if (type === 'immutable' && borrows?.some(b => b.type === 'mutable')) {
      throw new Error(`Immutable borrow denied for ${type}: mutable borrow exists`);
    }
  }
  getBorrowers(value: object): Borrow[] { return this._borrows.get(value) || []; }
}

export const ownership = new OwnershipTracker();

// =============================================================================
// Native Proxy-based Reactivity Core
// =============================================================================
export interface ActiveEffect {
  run(): void;
  stop(): void;
  deps: Set<Set<ActiveEffect>>;
  scheduler?: () => void;
}

export type ReactiveEffectRunner<T = any> = (() => T) & { effect: ActiveEffect };

export interface ReactiveEffectOptions {
  lazy?: boolean;
  scheduler?: (...args: any[]) => any;
}

export interface Ref<T = any> { value: T; }
export interface ComputedRef<T = any> extends Ref<T> { readonly value: T; }

export const ITERATE_KEY = Symbol.for('iterate');
const targetMap = new WeakMap<object, Map<string | symbol, Set<ActiveEffect>>>();
let activeEffect: ActiveEffect | null = null;

/**
 * Execute `fn` without tracking any reactive reads/has-traps against the
 * currently active effect. Prevents side-effect callbacks (e.g. `onUpdate`)
 * from accidentally subscribing their enclosing effect to signals they mutate.
 */
export function untrack<T>(fn: () => T): T {
  const prev = activeEffect;
  activeEffect = null;
  try {
    return fn();
  } finally {
    activeEffect = prev;
  }
}

export function track(target: object, key: string | symbol) {
  if (!activeEffect) return;
  let depsMap = targetMap.get(target);
  if (!depsMap) {
    depsMap = new Map();
    targetMap.set(target, depsMap);
  }
  let dep = depsMap.get(key);
  if (!dep) {
    dep = new Set();
    depsMap.set(key, dep);
  }
  if (!dep.has(activeEffect)) {
    dep.add(activeEffect);
    activeEffect.deps.add(dep);
  }
}

export function trigger(target: object, key: string | symbol) {
  const depsMap = targetMap.get(target);
  if (!depsMap) return;

  const effectsToRun = new Set<ActiveEffect>();
  const addEffects = (effects?: Set<ActiveEffect>) => {
    if (effects) {
      for (const eff of effects) {
        if (eff !== activeEffect) effectsToRun.add(eff);
      }
    }
  };

  addEffects(depsMap.get(key));

  if (Array.isArray(target)) {
    if (key === 'length') {
      depsMap.forEach((effects, k) => {
        if (k === 'length' || (typeof k === 'string' && Number(k) >= (target as any).length)) {
          addEffects(effects);
        }
      });
    } else if (typeof key === 'string' && !isNaN(Number(key))) {
      addEffects(depsMap.get('length'));
      addEffects(depsMap.get(ITERATE_KEY));
    }
  }

  for (const eff of effectsToRun) {
    if (eff.scheduler) eff.scheduler();
    else eff.run();
  }
}

const reactiveMap = new WeakMap<object, any>();
const shallowReactiveMap = new WeakMap<object, any>();
const readonlyMap = new WeakMap<object, any>();
const shallowReadonlyMap = new WeakMap<object, any>();
const rawMap = new WeakMap<object, any>();
const readonlyProxySet = new WeakSet<object>();

export function isReactive(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if (readonlyProxySet.has(value as object)) {
    return isReactive((value as any).__v_raw);
  }
  return rawMap.has(value as object) && !readonlyProxySet.has(value as object);
}
export function isReadonly(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return readonlyProxySet.has(value as object) || (value as any).__v_isReadonly === true;
}
export function isProxy(value: unknown): boolean {
  return isReactive(value) || isReadonly(value);
}
export function toRaw<T>(observed: T): T {
  const raw = (observed as any)?.__v_raw;
  return raw ? toRaw(raw) : observed;
}

export function canObserve(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if ((value as any).__v_skip) return false;
  if (rawMap.has(value as object)) return false;
  if (typeof Node !== 'undefined' && value instanceof Node) return false;
  if (typeof Window !== 'undefined' && value instanceof Window) return false;
  if (typeof Event !== 'undefined' && value instanceof Event) return false;
  if ((value as any).nodeType !== undefined) return false;
  return true;
}

function canWrapReadonly(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  if ((value as any).__v_skip) return false;
  if (readonlyProxySet.has(value as object)) return false;
  if (typeof Node !== 'undefined' && value instanceof Node) return false;
  if (typeof Window !== 'undefined' && value instanceof Window) return false;
  if (typeof Event !== 'undefined' && value instanceof Event) return false;
  if ((value as any).nodeType !== undefined) return false;
  return true;
}

function createReactive<T extends object>(target: T, isShallow: boolean, map: WeakMap<object, any>): T {
  if (!canObserve(target)) return target;
  if (isShallow && (target as any).__v_isShallow && (target as any).__v_isReactive) return target;

  let proxy = map.get(target);
  if (proxy) return proxy;

  proxy = new Proxy(target, {
    get(t, key, receiver) {
      if (key === '__v_raw') return t;
      if (key === '__v_isReactive') return true;
      if (key === '__v_isReadonly') return false;
      if (isShallow && key === '__v_isShallow') return true;
      track(t, key);
      const res = Reflect.get(t, key, receiver);
      return !isShallow && canObserve(res) ? reactive(res as object) : res;
    },
    set(t, key, value, receiver) {
      if (t !== toRaw(receiver)) return Reflect.set(t, key, value, receiver);
      const oldVal = Reflect.get(t, key, receiver);
      const oldLength = Array.isArray(t) ? t.length : 0;
      const isNewKey = !Object.prototype.hasOwnProperty.call(t, key);
      const nextVal = isShallow ? value : toRaw(value);
      const success = Reflect.set(t, key, nextVal);
      if (success && (oldVal !== nextVal || isNewKey || (Array.isArray(t) && t.length !== oldLength))) {
        trigger(t, key);
        if (isNewKey) trigger(t, ITERATE_KEY);
      }
      return success;
    },
    deleteProperty(t, key) {
      const hasKey = Object.prototype.hasOwnProperty.call(t, key);
      const success = Reflect.deleteProperty(t, key);
      if (success && hasKey) {
        trigger(t, key);
        trigger(t, ITERATE_KEY);
      }
      return success;
    },
    has(t, key) {
      track(t, key);
      return Reflect.has(t, key);
    },
    ownKeys(t) {
      track(t, Array.isArray(t) ? 'length' : ITERATE_KEY);
      return Reflect.ownKeys(t);
    }
  });

  map.set(target, proxy);
  rawMap.set(proxy, target);
  return proxy;
}

function createReadonly<T extends object>(target: T, isShallow: boolean, map: WeakMap<object, any>): Readonly<T> {
  if (!canWrapReadonly(target)) return target;
  if (isShallow && (target as any).__v_isShallow && (target as any).__v_isReadonly) return target;

  let proxy = map.get(target);
  if (proxy) return proxy;

  const rawTarget = toRaw(target) as object;

  proxy = new Proxy(target, {
    get(t, key, receiver) {
      if (key === '__v_raw') return t;
      if (key === '__v_isReadonly') return true;
      if (key === '__v_isReactive') return isReactive(t);
      if (isShallow && key === '__v_isShallow') return true;
      // Track reads on the canonical raw target so reactive effects re-run when underlying mutable state changes
      track(rawTarget, key);
      const res = Reflect.get(t, key, receiver);
      if (!isShallow && res !== null && typeof res === 'object' && canWrapReadonly(res)) {
        return readonly(res as object);
      }
      return res;
    },
    set(_t, _key, _value) {
      // Strict-mode writes throw TypeError; sloppy-mode writes are blocked without mutating state
      return false;
    },
    deleteProperty(_t, _key) {
      return false;
    },
    defineProperty(_t, _key, _descriptor) {
      return false;
    },
    setPrototypeOf(_t, _proto) {
      return false;
    },
    has(t, key) {
      track(rawTarget, key);
      return Reflect.has(t, key);
    },
    ownKeys(t) {
      track(rawTarget, Array.isArray(rawTarget) ? 'length' : ITERATE_KEY);
      return Reflect.ownKeys(t);
    }
  });

  map.set(target, proxy);
  rawMap.set(proxy, target);
  readonlyProxySet.add(proxy);
  return proxy;
}

export function reactive<T extends object>(target: T): T {
  return createReactive(target, false, reactiveMap);
}

export function shallowReactive<T extends object>(target: T): T {
  return createReactive(target, true, shallowReactiveMap);
}
export function readonly<T extends object>(target: T): Readonly<T> {
  return createReadonly(target, false, readonlyMap);
}
export function shallowReadonly<T extends object>(target: T): Readonly<T> {
  return createReadonly(target, true, shallowReadonlyMap);
}

export function effect<T = any>(fn: () => T, options?: ReactiveEffectOptions): ReactiveEffectRunner {
  const effectRunner: ActiveEffect = {
    deps: new Set(),
    scheduler: options?.scheduler,
    run() {
      if (!this.deps) return;
      cleanupEffect(this);
      const lastActiveEffect = activeEffect;
      activeEffect = this;
      try {
        return fn();
      } finally {
        activeEffect = lastActiveEffect;
      }
    },
    stop() {
      cleanupEffect(this);
      if (this.deps) {
        this.deps.clear();
        (this as any).deps = null;
      }
    }
  };

  if (!options?.lazy) {
    effectRunner.run();
  }

  const runner = effectRunner.run.bind(effectRunner) as any;
  runner.effect = effectRunner;
  return runner;
}

function cleanupEffect(eff: ActiveEffect) {
  if (!eff.deps) return;
  for (const dep of eff.deps) {
    dep.delete(eff);
  }
  eff.deps.clear();
}

export function stop(runner: any) {
  const eff = runner?.effect || runner;
  if (eff && typeof eff.stop === 'function') {
    eff.stop();
  }
}

class RefImpl<T> {
  private _value: T;
  private _rawValue: T;
  public readonly __v_isRef = true;

  constructor(value: T, shallow = false) {
    this._rawValue = shallow ? value : toRaw(value);
    this._value = shallow ? value : (typeof value === 'object' && value !== null ? reactive(value as any) : value);
  }

  get value() {
    track(this, 'value');
    return this._value;
  }

  set value(newValue) {
    newValue = toRaw(newValue);
    if (newValue !== this._rawValue) {
      this._rawValue = newValue;
      this._value = typeof newValue === 'object' && newValue !== null ? reactive(newValue as any) : newValue;
      trigger(this, 'value');
    }
  }
}

export function ref<T>(value?: T): Ref<T> { return new RefImpl(value) as any; }
export function isRef(value: any): value is Ref { return !!(value && value.__v_isRef === true); }
export function shallowRef<T>(value?: T): Ref<T> { return new RefImpl(value, true) as any; }
export function triggerRef(r: any) { trigger(r, 'value'); }
export function unref<T>(r: T | Ref<T>): T { return isRef(r) ? (r.value as any) : r; }

export function customRef<T>(factory: (track: () => void, trigger: () => void) => { get: () => T; set: (value: T) => void }): Ref<T> {
  const { get, set } = factory(
    () => track(refObj, 'value'),
    () => trigger(refObj, 'value')
  );
  const refObj = {
    __v_isRef: true,
    get value() { return get(); },
    set value(v) { set(v); }
  };
  return refObj as any;
}

class ComputedRefImpl<T> {
  private _value!: T;
  private _dirty = true;
  private _runner: any;
  public readonly __v_isRef = true;
  public readonly __v_isReadonly = true;

  constructor(getter: () => T) {
    this._runner = effect(getter, {
      lazy: true,
      scheduler: () => {
        if (!this._dirty) {
          this._dirty = true;
          trigger(this, 'value');
        }
      }
    });
  }

  get value() {
    track(this, 'value');
    if (this._dirty) {
      this._value = this._runner();
      this._dirty = false;
    }
    return this._value;
  }

  stop(): void {
    stop(this._runner);
  }
}

export function computed<T>(getter: () => T): ComputedRef<T> { return new ComputedRefImpl(getter) as any; }

export function watch(source: any, cb: any, options?: any) {
  let getter: () => any;
  if (isRef(source)) getter = () => source.value;
  else if (isReactive(source)) getter = () => traverse(source);
  else if (typeof source === 'function') getter = source;
  else if (Array.isArray(source)) {
    getter = () => source.map(s => isRef(s) ? s.value : (isReactive(s) ? traverse(s) : s));
  } else getter = () => {};

  let oldValue: any;
  const job = () => {
    const newValue = runner();
    if (cb) {
      cb(newValue, oldValue);
      oldValue = newValue;
    }
  };

  const runner = effect(getter, {
    lazy: true,
    scheduler: () => {
      if (options?.scheduler) options.scheduler(job);
      else job();
    }
  });

  if (options?.immediate) job();
  else oldValue = runner();

  return () => { stop(runner); };
}

function traverse(value: any, seen = new Set<any>()): any {
  if (typeof value !== 'object' || value === null || seen.has(value)) return value;
  seen.add(value);
  if (isRef(value)) traverse(value.value, seen);
  else if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) traverse(value[i], seen);
  } else {
    for (const key of Object.keys(value)) traverse(value[key], seen);
  }
  return value;
}

class ObjectRefImpl<T extends object, K extends keyof T> {
  public readonly __v_isRef = true;
  constructor(private _object: T, private _key: K, private _defaultValue?: T[K]) {}
  get value() {
    const val = this._object[this._key];
    return val === undefined ? this._defaultValue! : val;
  }
  set value(newVal) { this._object[this._key] = newVal; }
}

export function toRef<T extends object, K extends keyof T>(object: T, key: K, defaultValue?: T[K]): Ref<T[K]> {
  const val = object[key];
  return isRef(val) ? val : (new ObjectRefImpl(object, key, defaultValue) as any);
}

export function toRefs<T extends object>(object: T): { [K in keyof T]: Ref<T[K]> } {
  const ret: any = Array.isArray(object) ? new Array(object.length) : {};
  for (const key in object) ret[key] = toRef(object, key);
  return ret;
}

export function onEffectCleanup(fn: () => void) {
  if (activeEffect) {
    let cleanupFns = (activeEffect as any).cleanupFns;
    if (!cleanupFns) {
      cleanupFns = [];
      (activeEffect as any).cleanupFns = cleanupFns;
      const originalRun = activeEffect.run;
      activeEffect.run = function() {
        for (const cleanup of cleanupFns) {
          try { cleanup(); } catch {}
        }
        cleanupFns.length = 0;
        return originalRun.apply(this, arguments as any);
      };
    }
    cleanupFns.push(fn);
  }
}

let effectIdCounter = 0;

export function elementBoundEffect(
  el: HTMLElement,
  effectCallback: () => void,
  options?: ReactiveEffectOptions
): [ReactiveEffectRunner<void>, () => void] {
  const pendingPromises = new WeakSet<Promise<any>>();
  let pendingCount = 0;
  let consecutiveFailures = 0;
  let lastErrorMessage = '';

  const suspenseWrappedCallback = () => {
    try {
      effectCallback();
      consecutiveFailures = 0;
      lastErrorMessage = '';
    } catch (err) {
      if (err instanceof Promise) {
        if (pendingPromises.has(err)) return;
        if ((window as any)._nexusDebug) console.debug(`[Nexus Suspense] <${el.tagName}> suspended pending network resolution.`);
        pendingCount++;
        pendingPromises.add(err);
        err.finally(() => {
          pendingCount--;
          pendingPromises.delete(err);
          if ((window as any)._nexusDebug) console.debug(`[Nexus Suspense] <${el.tagName}> resumed.`);
          if (runner) {
            let reEntryCount = 0;
            const MAX_REENTRY = 10;
            const safeRun = () => {
              if (pendingCount > 0) return;
              if (reEntryCount++ > MAX_REENTRY) {
                console.warn(`[Nexus Loop Guard] Stopped runaway effect on <${el.tagName}> after ${MAX_REENTRY} re-entries.`);
                return;
              }
              runner();
            };
            queueMicrotask(safeRun);
          }
        });
      } else {
        const msg = errMsg(err);
        if (msg === lastErrorMessage) consecutiveFailures++;
        else {
          consecutiveFailures = 1;
          lastErrorMessage = msg;
        }

        if (consecutiveFailures >= 3) {
          console.error(`[Nexus Diagnostic] Persistent error on <${el.tagName}> (${consecutiveFailures}x):`, err);
          reportError(toError(err), el, `Persistent failure (${consecutiveFailures}x) — effect quarantined`);
          stop(runner);
          const enhanced = el as NexusEnhancedElement;
          enhanced[EFFECT_RUNNERS_KEY]?.delete(runner);
        } else {
          if ((globalThis as any).UX?.runtime?.isDevMode || (globalThis as any).Nexus?.coordinator?.runtimeContext?.isDevMode) {
            console.debug(`[UX Transient] <${el.tagName}> effect attempt ${consecutiveFailures}/3:`, msg);
          }
        }
      }
    }
  };

  let runner: ReactiveEffectRunner<void>;
  const stableJob = () => { if (runner) runner(); };
  try {
    const schedulerOptions: ReactiveEffectOptions = {
      scheduler: () => { scheduler.enqueueEvaluate(stableJob, el, scheduler.getCurrentPriority()); },
      ...options
    };
    runner = effect(suspenseWrappedCallback, schedulerOptions);
  } catch (e) {
    console.error(`[Reactivity Error] effect() failed for <${el.tagName}>:`, e);
    throw e;
  }

  const enhancedEl = el as NexusEnhancedElement;
  if (!enhancedEl[EFFECT_RUNNERS_KEY]) {
    enhancedEl[EFFECT_RUNNERS_KEY] = new Set();
    if (!(enhancedEl as any).nexus) (enhancedEl as any).nexus = {};
    (enhancedEl as any).nexus.effectRunners = enhancedEl[EFFECT_RUNNERS_KEY];
  }
  enhancedEl[EFFECT_RUNNERS_KEY].add(runner);

  if (!enhancedEl[RUN_EFFECT_RUNNERS_KEY]) {
    enhancedEl[RUN_EFFECT_RUNNERS_KEY] = () => {
      if (!enhancedEl[EFFECT_RUNNERS_KEY]) return;
      for (const r of enhancedEl[EFFECT_RUNNERS_KEY]) {
        try {
          r();
        } catch (err) {
          console.error(`[Nexus Isolation] Effect failed on <${enhancedEl.tagName}>, isolated from ${enhancedEl[EFFECT_RUNNERS_KEY]!.size - 1} sibling effects:`, err);
          reportError(toError(err), enhancedEl, 'Isolated effect failure');
        }
      }
    };
  }

  const cleanup = () => {
    stop(runner);
    const enhancedEl = el as NexusEnhancedElement;
    if (enhancedEl[EFFECT_RUNNERS_KEY]) {
      enhancedEl[EFFECT_RUNNERS_KEY].delete(runner);
      if (enhancedEl[EFFECT_RUNNERS_KEY].size === 0) {
        delete enhancedEl[EFFECT_RUNNERS_KEY];
        delete enhancedEl[RUN_EFFECT_RUNNERS_KEY];
      }
    }
  };

  if (!enhancedEl[CLEANUP_FUNCTIONS_KEY]) {
    enhancedEl[CLEANUP_FUNCTIONS_KEY] = new Map();
  }
  const cleanupKey = `effect-${effectIdCounter++}`;
  enhancedEl[CLEANUP_FUNCTIONS_KEY].set(cleanupKey, cleanup);

  return [runner, cleanup];
}

// ZCZS woven unifiedRef implementation:
// Numeric & boolean primitives are stored AUTHORITATIVELY in `SignalHeap` (SharedArrayBuffer-backed
// typed arrays with `Atomics.load`/`Atomics.store` when cross-origin isolated), so reads and
// worker-side mutations share one zero-copy memory slot without duplicating state across threads.
export function unifiedRef<T extends Record<string, unknown>>(
  initialValue: T,
  key?: string,
  typeHints?: Record<string, 'number' | 'boolean' | 'string' | 'object'>
): ReturnType<typeof customRef<T>> & {
  dispose: () => void;
  heapSlot: (prop: string) => number | undefined;
  isPropShared: (prop: string) => boolean;
  notifyHeapChange: (prop?: string) => void;
} {
  const allocatedKeys = new Set<string>();
  const heapBackedProps = new Set<string>();
  const heapKey = key || `unified_${Math.random().toString(36).slice(2)}`;
  if (typeHints) {
    Object.entries(typeHints).forEach(([k, type]) => {
      const fullKey = `${heapKey}.${k}`;
      if (type === 'number') {
        const init = (initialValue as Record<string, unknown>)[k];
        if (typeof init === 'number') heap.set(fullKey, init);
        else heap.allocateNumeric(fullKey);
        allocatedKeys.add(fullKey);
        heapBackedProps.add(k);
      } else if (type === 'boolean') {
        const init = (initialValue as Record<string, unknown>)[k];
        if (typeof init === 'boolean') heap.setBoolean(fullKey, init);
        else heap.allocateBoolean(fullKey);
        allocatedKeys.add(fullKey);
        heapBackedProps.add(k);
      }
    });
  } else {
    Object.entries(initialValue).forEach(([k, v]) => {
      const fullKey = `${heapKey}.${k}`;
      if (typeof v === 'number' || typeof v === 'boolean') {
        heap.set(fullKey, v);
        allocatedKeys.add(fullKey);
        heapBackedProps.add(k);
      }
    });
  }

  let state = reactive(initialValue);
  const ownerId = heapKey;
  ownership.acquire(state, ownerId);

  // Authoritative heap-backed Proxy: primitive reads come directly from `SignalHeap` (so
  // off-thread worker `Atomics.store` writes are immediately visible with zero copy/serialization).
  const createHeapProxy = (targetState: T): T =>
    new Proxy(targetState as Record<string, unknown>, {
      get(target, prop, receiver) {
        if (typeof prop === 'string' && heapBackedProps.has(prop)) {
          track(target, prop);
          const val = heap.get(`${heapKey}.${prop}`);
          if (val !== undefined) return val;
        }
        return Reflect.get(target, prop, receiver);
      },
      set(target, prop, value, receiver) {
        if (typeof prop === 'string') {
          const fullKey = `${heapKey}.${prop}`;
          if (typeof value === 'number' || typeof value === 'boolean') {
            const prev = heapBackedProps.has(prop) ? heap.get(fullKey) : target[prop];
            heap.set(fullKey, value);
            allocatedKeys.add(fullKey);
            heapBackedProps.add(prop);
            if (!Object.is(prev, value)) {
              target[prop] = value;
              trigger(target, prop);
            }
            return true;
          } else if (heapBackedProps.has(prop)) {
            heap.delete(fullKey);
            allocatedKeys.delete(fullKey);
            heapBackedProps.delete(prop);
          }
        }
        return Reflect.set(target, prop, value, receiver);
      },
    }) as T;

  let proxiedState = createHeapProxy(state as T);

  const uRef = customRef<T>((trackRef, triggerRefFn) => ({
    get() {
      trackRef();
      ownership.validateBorrow(state, 'immutable');
      return proxiedState;
    },
    set(newValue) {
      ownership.validateBorrow(state, 'mutable');
      if (newValue && typeof newValue === 'object') {
        Object.entries(newValue).forEach(([k, v]) => {
          (proxiedState as Record<string, unknown>)[k] = v;
        });
      } else {
        state = newValue as any;
        proxiedState = state as T;
      }
      triggerRefFn();
    }
  })) as ReturnType<typeof customRef<T>> & {
    dispose: () => void;
    heapSlot: (prop: string) => number | undefined;
    isPropShared: (prop: string) => boolean;
    notifyHeapChange: (prop?: string) => void;
  };

  uRef.heapSlot = (prop: string) => heap.getSlot(`${heapKey}.${prop}`);
  uRef.isPropShared = (prop: string) => heap.isKeyShared(`${heapKey}.${prop}`);

  uRef.notifyHeapChange = (prop?: string) => {
    if (prop) {
      trigger(state as object, prop);
    } else {
      for (const p of heapBackedProps) {
        trigger(state as object, p);
      }
    }
    trigger(uRef, 'value');
  };

  uRef.dispose = () => {
    ownership.release(state, ownerId);
    for (const fullKey of allocatedKeys) {
      heap.delete(fullKey);
    }
    allocatedKeys.clear();
    heapBackedProps.clear();
  };

  return uRef;
}

// ZCZS woven unifiedComputed implementation
export function unifiedComputed<T>(getter: () => T, key?: string): ComputedRef<T> {
  const heapKey = key || `computed_${Math.random().toString(36).slice(2)}`;
  return computed<any>(() => {
    const value = getter();
    // Only mirror numeric/boolean primitives into binary SAB heap
    if (typeof value === 'number' || typeof value === 'boolean') {
      heap.set(heapKey, value);
    }
    return value;
  });
}

export interface NexusEnhancedElement extends HTMLElement {
  [EFFECT_RUNNERS_KEY]?: Set<ReactiveEffectRunner<void>>;
  [RUN_EFFECT_RUNNERS_KEY]?: () => void;
  [CLEANUP_FUNCTIONS_KEY]?: Map<string, () => void>;
  [DATA_STACK_KEY]?: Record<string, unknown>[];
  [LOCAL_SCOPES_KEY]?: Record<string, unknown>[];
  [MARKER_KEY]?: number;
}
