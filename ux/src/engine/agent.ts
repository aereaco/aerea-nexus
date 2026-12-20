/**
 * Nexus-UX Self-Heal Agent & Crash Beacon System
 *
 * Captures structured crash beacons (SignalHeap snapshot, call stack, environment)
 * and suppresses transient hydration resolution noise.
 */

import { topology } from './topology.ts';
import { toError } from './debug.ts';
import type { TierLevel } from './topology.ts';
import type { RuntimeContext } from './composition.ts';
import { heap } from './reactivity.ts';
import { IS_TEMPLATE_KEY } from './consts.ts';

export interface CrashBeacon {
  id: string;
  timestamp: number;
  tier: TierLevel;
  signalHeap: SignalHeapSnapshot;
  callStack: CallStackFrame[];
  navigator: NavigatorInfo;
  memory?: MemoryInfo;
}

export interface SignalHeapSnapshot {
  numericSignals: Float64Array | null;
  booleanSignals: Uint8Array | null;
  objectSignals: Record<string, unknown>[];
  signalIndexMap: Record<string, number>;
  size: number;
}

export interface CallStackFrame { function: string; file: string; line: number; column: number; }
export interface NavigatorInfo { userAgent: string; language: string; hardwareConcurrency: number; deviceMemory?: number; }
export interface MemoryInfo { usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number; }

export interface SelfHealConfig {
  enabled: boolean;
  captureHeap: boolean;
  captureStack: boolean;
  maxStackDepth: number;
  emitToConsole: boolean;
  emitToPlatform: boolean;
  platformEndpoint?: string;
}

const DEFAULT_CONFIG: SelfHealConfig = {
  enabled: true,
  captureHeap: true,
  captureStack: true,
  maxStackDepth: 20,
  emitToConsole: true,
  emitToPlatform: false,
};

const emptyHeap = (): SignalHeapSnapshot => ({
  numericSignals: null,
  booleanSignals: null,
  objectSignals: [],
  signalIndexMap: {},
  size: 0,
});

const captureNavigator = (): NavigatorInfo =>
  typeof navigator === 'undefined'
    ? { userAgent: '', language: '', hardwareConcurrency: 0 }
    : {
        userAgent: navigator.userAgent,
        language: navigator.language,
        hardwareConcurrency: navigator.hardwareConcurrency || 0,
        deviceMemory: (navigator as any).deviceMemory,
      };

const captureMemory = (): MemoryInfo | undefined => {
  const m = (performance as any).memory;
  return m ? { usedJSHeapSize: m.usedJSHeapSize, totalJSHeapSize: m.totalJSHeapSize, jsHeapSizeLimit: m.jsHeapSizeLimit } : undefined;
};

const genId = () => `beacon_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

export class SelfHealAgent {
  private config: SelfHealConfig;
  private beaconHistory: CrashBeacon[] = [];
  private isCapturing = false;
  private globalErrorHandler: EventListener | null = null;
  private globalRejectionHandler: EventListener | null = null;
  private runtime: RuntimeContext | null = null;

  constructor(runtime?: RuntimeContext, config: Partial<SelfHealConfig> = {}) {
    if (runtime) {
      this.runtime = runtime;
      runtime.agent = this;
    }
    this.config = { ...DEFAULT_CONFIG, ...config };
    if (typeof window !== 'undefined') {
      this.globalErrorHandler = (ev: Event) => {
        const e = ev as ErrorEvent;
        const err = e instanceof Error ? e : (e?.error instanceof Error ? e.error : new Error(e?.message || String(e)));
        this.captureBeacon(err, 'error', ev);
      };
      this.globalRejectionHandler = (ev: Event) => {
        const r = (ev as PromiseRejectionEvent)?.reason ?? ev;
        this.captureBeacon(toError(r), 'unhandledRejection', { promise: (ev as PromiseRejectionEvent)?.promise });
      };
      globalThis.addEventListener('error', this.globalErrorHandler);
      globalThis.addEventListener('unhandledrejection', this.globalRejectionHandler);
    }
  }

  public captureBeacon(error: Error, type: 'error' | 'unhandledRejection' | 'manual', context?: unknown): CrashBeacon {
    const minimal = (): CrashBeacon => ({
      id: genId(),
      timestamp: Date.now(),
      tier: topology.getTier(),
      signalHeap: emptyHeap(),
      callStack: [{ function: error.message, file: error.stack?.split('\n')[0] || 'unknown', line: 0, column: 0 }],
      navigator: captureNavigator(),
      memory: captureMemory(),
    });
    if (this.isCapturing) return minimal();
    this.isCapturing = true;
    try {
      const beacon: CrashBeacon = {
        id: genId(),
        timestamp: Date.now(),
        tier: topology.getTier(),
        signalHeap: this.config.captureHeap ? this.captureSignalHeap() : emptyHeap(),
        callStack: this.config.captureStack ? this.captureCallStack(error) : [],
        navigator: captureNavigator(),
        memory: captureMemory(),
      };
      this.beaconHistory.push(beacon);
      if (this.beaconHistory.length > 10) this.beaconHistory.shift();
      if (this.config.emitToConsole) {
        console.error('[Nexus Self-Heal]', beacon.id, type, beacon.callStack[0]?.function || 'Unknown', context ?? '');
      }
      if (this.config.emitToPlatform && this.config.platformEndpoint) this.emitToPlatform(beacon);
      return beacon;
    } catch {
      return minimal();
    } finally {
      this.isCapturing = false;
    }
  }

  private captureSignalHeap(): SignalHeapSnapshot {
    let numericSignals: Float64Array | null = null;
    let booleanSignals: Uint8Array | null = null;
    let objectSignals: Record<string, unknown>[] = [];
    let signalIndexMap: Record<string, number> = {};
    try {
      if (this.runtime) {
        const h = heap as any;
        if (h?._floatHeap instanceof Float64Array) numericSignals = new Float64Array(h._floatHeap);
        if (h?._boolHeap instanceof Uint8Array) booleanSignals = new Uint8Array(h._boolHeap);
        if (h?._indexMap) signalIndexMap = h._indexMap instanceof Map ? Object.fromEntries(h._indexMap) : { ...h._indexMap };
        const g = this.runtime.globalSignals();
        if (g) objectSignals = [g];
      }
    } catch { /* ignore */ }
    return { numericSignals, booleanSignals, objectSignals, signalIndexMap, size: (numericSignals?.byteLength || 0) + (booleanSignals?.byteLength || 0) };
  }

  private captureCallStack(error: Error): CallStackFrame[] {
    if (!error.stack) return [];
    const frames: CallStackFrame[] = [];
    const lines = error.stack.split('\n').slice(1, this.config.maxStackDepth + 1);
    for (const raw of lines) {
      const m = raw.trim().match(/(?:at\s+(?:(.+?)\s+)?\(?|(.+?)@)(.+?):(\d+):(\d+)\)?/);
      if (m) frames.push({ function: m[1] || m[2] || 'anonymous', file: m[3], line: +m[4], column: +m[5] });
    }
    return frames;
  }

  private async emitToPlatform(beacon: unknown): Promise<void> {
    if (!this.config.platformEndpoint) return;
    try {
      await fetch(this.config.platformEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(beacon),
      });
    } catch { /* ignore */ }
  }

  public getBeaconHistory(): CrashBeacon[] { return [...this.beaconHistory]; }
  public getLatestBeacon(): CrashBeacon | null { return this.beaconHistory[this.beaconHistory.length - 1] || null; }
  public getBeaconById(id: string): CrashBeacon | null { return this.beaconHistory.find((b) => b.id === id) || null; }
  public clearHistory(): void { this.beaconHistory = []; }
  public updateConfig(config: Partial<SelfHealConfig>): void { this.config = { ...this.config, ...config }; }
  public manualCapture(message: string, context?: unknown): CrashBeacon { return this.captureBeacon(new Error(message), 'manual', context); }

  public reportResolutionFailure(type: 'selector' | 'expression' | 'tier', identifier: string, context?: unknown): void {
    if (!this.config.enabled) return;
    const emit = () => {
      console.warn(`[Nexus Resolution Beacon] ${type}: "${identifier}"`, context);
      if (this.config.emitToPlatform && this.config.platformEndpoint) {
        this.emitToPlatform({ id: `res_${genId()}`, timestamp: Date.now(), type: 'resolution_failure', failureType: type, identifier, context, tier: topology.getTier(), navigator: captureNavigator() });
      }
    };
    const node = (context as any)?.node;
    if (type === 'expression' && typeof Element !== 'undefined' && node instanceof Element) {
      requestAnimationFrame(() => {
        if ((node as any)[IS_TEMPLATE_KEY] || !node.isConnected) return;
        try { if (this.runtime?.evaluate(node, identifier) !== undefined) return; } catch { /* unresolved */ }
        emit();
      });
    } else {
      emit();
    }
  }

  public dispose(): void {
    if (this.globalErrorHandler) globalThis.removeEventListener('error', this.globalErrorHandler);
    if (this.globalRejectionHandler) globalThis.removeEventListener('unhandledrejection', this.globalRejectionHandler);
    this.beaconHistory = [];
  }
}

let agentInstance: SelfHealAgent | null = null;
export const getSelfHealAgent = (runtime?: RuntimeContext, config?: Partial<SelfHealConfig>): SelfHealAgent =>
  agentInstance || (agentInstance = new SelfHealAgent(runtime, config));
export const initSelfHeal = (runtime?: RuntimeContext, config?: Partial<SelfHealConfig>): SelfHealAgent => {
  if (agentInstance) { agentInstance.updateConfig(config || {}); return agentInstance; }
  return (agentInstance = new SelfHealAgent(runtime, config));
};
export const captureCrashBeacon = (error: Error, context?: unknown): CrashBeacon => getSelfHealAgent().captureBeacon(error, 'manual', context);
export const getBeaconHistory = (): CrashBeacon[] => getSelfHealAgent().getBeaconHistory();
