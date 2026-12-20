/**
 * Unified Nexus Scheduler — Domain-Isolated Microtask Queue Engine
 * 
 * Implements fine-grained borrower/domain microtask isolation.
 * Each DOM and reactive domain (e.g. 'sidebar', 'tab-content', 'header')
 * maintains its own independent microtask queue. Heavy route parsing
 * or DOM hydration in 'tab-content' never blocks or serializes UI interaction
 * effects in 'sidebar'.
 */

export type Job = () => void;

let currentEvalFrame = 0;
export function getEvalFrame(): number {
  return currentEvalFrame;
}
export function advanceEvalFrame(): number {
  return ++currentEvalFrame;
}

class Scheduler {
  private domainQueues = new Map<string, Set<Job>>();
  private pendingDomains = new Set<string>();
  private nextTickQueue: Job[] = [];
  private domainCache = new WeakMap<Element, { frame: number; domain: string }>();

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
   * Enqueue a job into its specific domain microtask queue.
   * O(1) deduplication via Set while preserving insertion order.
   */
  enqueueEvaluate(job: Job, domainTarget?: string | Element | object): void {
    const domain = this.resolveDomain(domainTarget);
    let queue = this.domainQueues.get(domain);
    if (!queue) {
      queue = new Set<Job>();
      this.domainQueues.set(domain, queue);
    }

    queue.add(job);

    if (!this.pendingDomains.has(domain)) {
      this.pendingDomains.add(domain);
      queueMicrotask(() => this.flushDomain(domain));
    }
  }

  // Compatibility aliases across the framework
  enqueueEffect(job: Job, domain?: string | Element | object): void { this.enqueueEvaluate(job, domain); }
  enqueueCapture(job: Job, domain?: string | Element | object): void { this.enqueueEvaluate(job, domain); }
  enqueueResolve(job: Job, domain?: string | Element | object): void { this.enqueueEvaluate(job, domain); }
  enqueuePaint(job: Job, domain?: string | Element | object): void { this.enqueueEvaluate(job, domain); }
  enqueueMorph(job: Job, domain?: string | Element | object): void { this.enqueueEvaluate(job, domain); }
  enqueueClean(job: Job, domain?: string | Element | object): void { this.enqueueEvaluate(job, domain); }

  nextTick(job: Job): void {
    this.nextTickQueue.push(job);
    if (!this.pendingDomains.has('__nextTick__')) {
      this.pendingDomains.add('__nextTick__');
      queueMicrotask(() => this.flushNextTick());
    }
  }

  /**
   * Drain an isolated domain's microtask queue deterministically.
   */
  private flushDomain(domain: string): void {
    this.pendingDomains.delete(domain);
    const queue = this.domainQueues.get(domain);
    if (!queue || queue.size === 0) return;

    advanceEvalFrame();

    // Snapshot and clear this domain's queue
    const jobs = Array.from(queue);
    queue.clear();
    for (let i = 0; i < jobs.length; i++) {
      try {
        jobs[i]();
      } catch (err) {
        console.error(`[Nexus Scheduler] Error in domain '${domain}':`, err);
      }
    }

    // If new jobs were scheduled for this domain during execution, schedule next turn
    if (queue.size > 0 && !this.pendingDomains.has(domain)) {
      this.pendingDomains.add(domain);
      queueMicrotask(() => this.flushDomain(domain));
    }
  }

  private flushNextTick(): void {
    this.pendingDomains.delete('__nextTick__');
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
