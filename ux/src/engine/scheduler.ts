/**
 * Unified Nexus Scheduler — Priority-Aware Cooperative Execution Engine
 *
 * Implements three priority lanes ('user-blocking', 'user-visible', 'background')
 * with bounded anti-starvation fairness, O(1) highest-priority job deduplication,
 * frame-memoized domain attribution, individual job duration telemetry, and
 * portable cooperative yielding (scheduler.yield() -> MessageChannel -> setTimeout).
 */

export type Job = () => void;
export type TaskPriority = 'user-blocking' | 'user-visible' | 'background';

export interface LongJobRecord {
  domain: string;
  priority: TaskPriority;
  durationMs: number;
  timestamp: number;
}

export interface SchedulerMetrics {
  totalJobsRun: number;
  totalFlushes: number;
  totalYields: number;
  maxJobDurationMs: number;
  maxFlushDurationMs: number;
  longJobs: LongJobRecord[];
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  'user-blocking': 3,
  'user-visible': 2,
  'background': 1,
};

const MAX_CONSECUTIVE_INTERACTIVE = 8;
const MAX_CONSECUTIVE_VISIBLE = 16;
const MAX_LONG_JOB_RECORDS = 20;

let currentEvalFrame = 0;
export function getEvalFrame(): number {
  return currentEvalFrame;
}
export function advanceEvalFrame(): number {
  return ++currentEvalFrame;
}

// Runtime-level cooperative yielding abstraction (browser-API independent)
let yieldChannel: MessageChannel | null = null;
const yieldCallbacks: (() => void)[] = [];

export function yieldToMain(priority: TaskPriority = 'user-visible'): Promise<void> {
  // Background continuations must yield below rAF paint frames and normal timers
  // so background work never starves rendering or interactive events.
  if (priority === 'background') {
    return new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  const nativeScheduler = (globalThis as unknown as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (nativeScheduler && typeof nativeScheduler.yield === 'function') {
    return nativeScheduler.yield();
  }
  if (typeof MessageChannel !== 'undefined' && typeof (globalThis as unknown as { Deno?: unknown }).Deno === 'undefined') {
    if (!yieldChannel) {
      yieldChannel = new MessageChannel();
      yieldChannel.port1.onmessage = () => {
        const cbs = yieldCallbacks.splice(0, yieldCallbacks.length);
        for (let i = 0; i < cbs.length; i++) cbs[i]();
      };
    }
    return new Promise<void>((resolve) => {
      yieldCallbacks.push(resolve);
      yieldChannel!.port2.postMessage(null);
    });
  }
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

class Scheduler {
  private queues: Record<TaskPriority, Set<Job>> = {
    'user-blocking': new Set<Job>(),
    'user-visible': new Set<Job>(),
    'background': new Set<Job>(),
  };
  private queuedPriority = new Map<Job, TaskPriority>();
  private queuedDomain = new Map<Job, string>();
  private domainCache = new WeakMap<Element, { frame: number; domain: string }>();

  private flushScheduled = false;
  private isFlushing = false;
  private nextTickScheduled = false;
  private nextTickQueue: Job[] = [];

  private activePriority: TaskPriority = 'user-visible';
  private sliceBudgetMs = 8;
  private consecutiveInteractive = 0;
  private consecutiveVisible = 0;

  private metrics: SchedulerMetrics = {
    totalJobsRun: 0,
    totalFlushes: 0,
    totalYields: 0,
    maxJobDurationMs: 0,
    maxFlushDurationMs: 0,
    longJobs: [],
  };

  /**
   * Returns the currently active priority context (defaults to 'user-visible').
   */
  getCurrentPriority(): TaskPriority {
    return this.activePriority;
  }

  /**
   * Runs `fn` synchronously under the given priority context.
   * Restores the previous priority even if `fn` throws.
   * Note: synchronous propagation only; use `bindPriority()` across async boundaries.
   */
  runWithPriority<T>(priority: TaskPriority, fn: () => T): T {
    const prev = this.activePriority;
    this.activePriority = priority;
    try {
      return fn();
    } finally {
      this.activePriority = prev;
    }
  }

  /**
   * Explicitly binds a callback to execute under `priority` (e.g. after `await`).
   */
  bindPriority<T extends (...args: any[]) => any>(priority: TaskPriority, fn: T): T {
    return ((...args: Parameters<T>) => this.runWithPriority(priority, () => fn(...args))) as T;
  }

  /**
   * Cooperative yield helper exposed on the scheduler singleton.
   */
  yieldToMain(priority: TaskPriority = 'user-visible'): Promise<void> {
    return yieldToMain(priority);
  }

  /**
   * Adjusts the cooperative frame slice target in milliseconds (default 8 ms).
   */
  setSliceBudgetMs(ms: number): void {
    if (Number.isFinite(ms) && ms > 0) {
      this.sliceBudgetMs = ms;
    }
  }

  getSliceBudgetMs(): number {
    return this.sliceBudgetMs;
  }

  /**
   * Returns a snapshot of scheduler telemetry, including individual long jobs.
   */
  getMetrics(): SchedulerMetrics {
    return {
      ...this.metrics,
      longJobs: [...this.metrics.longJobs],
    };
  }

  resetMetrics(): void {
    this.metrics = {
      totalJobsRun: 0,
      totalFlushes: 0,
      totalYields: 0,
      maxJobDurationMs: 0,
      maxFlushDurationMs: 0,
      longJobs: [],
    };
  }

  /**
   * Resolve an element or context to its semantic ownership domain key.
   * Memoized per evaluation frame so repeated bursts avoid redundant closest() walks
   * while DOM moves (which advance the eval frame) never use stale domains.
   */
  private resolveDomain(target?: string | Element | object): string {
    if (typeof target === 'string') return target;
    if (target && typeof (target as Element).closest === 'function') {
      const el = target as Element;
      const frame = currentEvalFrame;
      const cached = this.domainCache.get(el);
      if (cached && cached.frame === frame) {
        return cached.domain;
      }
      let domain: string;
      if (el.closest('aside, .dashboard-sidebar')) domain = 'sidebar';
      else if (el.closest('tab-content, [role="tabpanel"], .tab-content')) domain = 'tab-content';
      else if (el.closest('header, .navbar')) domain = 'header';
      else domain = el.tagName.toLowerCase();
      this.domainCache.set(el, { frame, domain });
      return domain;
    }
    return 'default';
  }

  /**
   * Enqueue a job with O(1) deduplication and highest-priority coalescing.
   * Preserves FIFO insertion order within each lane.
   */
  enqueueEvaluate(
    job: Job,
    domainTarget?: string | Element | object,
    priority?: TaskPriority
  ): void {
    const effectivePriority = priority ?? this.activePriority;
    const domain = this.resolveDomain(domainTarget);
    const existingPriority = this.queuedPriority.get(job);

    if (existingPriority !== undefined) {
      // Coalesce duplicate without losing highest effective priority
      if (PRIORITY_RANK[effectivePriority] > PRIORITY_RANK[existingPriority]) {
        this.queues[existingPriority].delete(job);
        this.queues[effectivePriority].add(job);
        this.queuedPriority.set(job, effectivePriority);
        this.queuedDomain.set(job, domain);
      }
    } else {
      this.queues[effectivePriority].add(job);
      this.queuedPriority.set(job, effectivePriority);
      this.queuedDomain.set(job, domain);
    }

    if (!this.flushScheduled && !this.isFlushing) {
      this.flushScheduled = true;
      queueMicrotask(() => this.flush());
    }
  }

  // Compatibility aliases across the framework
  enqueueEffect(job: Job, domain?: string | Element | object, priority?: TaskPriority): void {
    this.enqueueEvaluate(job, domain, priority);
  }
  enqueueCapture(job: Job, domain?: string | Element | object, priority?: TaskPriority): void {
    this.enqueueEvaluate(job, domain, priority);
  }
  enqueueResolve(job: Job, domain?: string | Element | object, priority?: TaskPriority): void {
    this.enqueueEvaluate(job, domain, priority);
  }
  enqueuePaint(job: Job, domain?: string | Element | object, priority?: TaskPriority): void {
    this.enqueueEvaluate(job, domain, priority);
  }
  enqueueMorph(job: Job, domain?: string | Element | object, priority?: TaskPriority): void {
    this.enqueueEvaluate(job, domain, priority);
  }
  enqueueClean(job: Job, domain?: string | Element | object, priority?: TaskPriority): void {
    this.enqueueEvaluate(job, domain, priority);
  }

  nextTick(job: Job): void {
    this.nextTickQueue.push(job);
    if (!this.nextTickScheduled) {
      this.nextTickScheduled = true;
      queueMicrotask(() => this.flushNextTick());
    }
  }

  private hasPendingJobs(): boolean {
    return (
      this.queues['user-blocking'].size > 0 ||
      this.queues['user-visible'].size > 0 ||
      this.queues['background'].size > 0
    );
  }

  /**
   * Selects the next lane with interactive precedence and bounded anti-starvation fairness.
   */
  private pickNextLane(): TaskPriority | null {
    const hasBlocking = this.queues['user-blocking'].size > 0;
    const hasVisible = this.queues['user-visible'].size > 0;
    const hasBackground = this.queues['background'].size > 0;

    if (!hasBlocking && !hasVisible && !hasBackground) return null;

    if (hasBlocking) {
      if (this.consecutiveInteractive >= MAX_CONSECUTIVE_INTERACTIVE && (hasVisible || hasBackground)) {
        this.consecutiveInteractive = 0;
        if (hasVisible) {
          this.consecutiveVisible++;
          return 'user-visible';
        }
        this.consecutiveVisible = 0;
        return 'background';
      }
      this.consecutiveInteractive++;
      return 'user-blocking';
    }

    this.consecutiveInteractive = 0;

    if (hasVisible) {
      if (this.consecutiveVisible >= MAX_CONSECUTIVE_VISIBLE && hasBackground) {
        this.consecutiveVisible = 0;
        return 'background';
      }
      this.consecutiveVisible++;
      return 'user-visible';
    }

    this.consecutiveVisible = 0;
    return 'background';
  }

  private shiftFromLane(lane: TaskPriority): { job: Job; domain: string } | null {
    const queue = this.queues[lane];
    const iter = queue.values().next();
    if (iter.done) return null;
    const job = iter.value;
    queue.delete(job);
    this.queuedPriority.delete(job);
    const domain = this.queuedDomain.get(job) ?? 'default';
    this.queuedDomain.delete(job);
    return { job, domain };
  }

  /**
   * Drain queued jobs by priority lane with cooperative time-slicing.
   * Fast batches complete in one microtask; heavy batches yield to the browser
   * once the slice budget is exceeded so input and paint stay responsive.
   */
  private flush(): void {
    this.flushScheduled = false;
    if (this.isFlushing || !this.hasPendingJobs()) return;

    this.isFlushing = true;
    this.metrics.totalFlushes++;
    advanceEvalFrame();

    const sliceStart = performance.now();

    try {
      while (true) {
        const lane = this.pickNextLane();
        if (!lane) break;

        const entry = this.shiftFromLane(lane);
        if (!entry) continue;

        const jobStart = performance.now();
        try {
          this.runWithPriority(lane, entry.job);
        } catch (err) {
          console.error(`[Nexus Scheduler] Error in domain '${entry.domain}' (${lane}):`, err);
        }
        const jobDuration = performance.now() - jobStart;

        this.metrics.totalJobsRun++;
        if (jobDuration > this.metrics.maxJobDurationMs) {
          this.metrics.maxJobDurationMs = jobDuration;
        }
        if (jobDuration > this.sliceBudgetMs) {
          if (this.metrics.longJobs.length >= MAX_LONG_JOB_RECORDS) {
            this.metrics.longJobs.shift();
          }
          this.metrics.longJobs.push({
            domain: entry.domain,
            priority: lane,
            durationMs: jobDuration,
            timestamp: jobStart,
          });
        }

        // Check cooperative slice budget only when more jobs remain
        if (this.hasPendingJobs()) {
          const elapsed = performance.now() - sliceStart;
          const nextIsBlocking = this.queues['user-blocking'].size > 0;
          const nextIsVisible = this.queues['user-visible'].size > 0;
          const effectiveBudget = nextIsBlocking ? this.sliceBudgetMs * 2 : this.sliceBudgetMs;
          if (elapsed >= effectiveBudget) {
            this.metrics.totalYields++;
            this.flushScheduled = true;
            const nextPriority: TaskPriority = nextIsBlocking
              ? 'user-blocking'
              : nextIsVisible
                ? 'user-visible'
                : 'background';
            yieldToMain(nextPriority).then(() => this.flush());
            break;
          }
        }
      }
    } finally {
      const flushDuration = performance.now() - sliceStart;
      if (flushDuration > this.metrics.maxFlushDurationMs) {
        this.metrics.maxFlushDurationMs = flushDuration;
      }
      this.isFlushing = false;

      // If new jobs arrived during cleanup and no continuation is scheduled yet
      if (this.hasPendingJobs() && !this.flushScheduled) {
        this.flushScheduled = true;
        queueMicrotask(() => this.flush());
      }
    }
  }

  private flushNextTick(): void {
    this.nextTickScheduled = false;
    const ticks = this.nextTickQueue.splice(0, this.nextTickQueue.length);
    if (ticks.length > 0) advanceEvalFrame();
    for (let i = 0; i < ticks.length; i++) {
      try {
        ticks[i]();
      } catch (err) {
        console.error('[Nexus Scheduler] nextTick error:', err);
      }
    }
  }
}

export const scheduler = new Scheduler();
