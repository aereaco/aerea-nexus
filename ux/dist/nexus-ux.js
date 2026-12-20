(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res) => function __init() {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };

  // ux/src/engine/consts.ts
  var ROOT_SELECTOR, STATE, ATTRIBUTE_PREFIX, CUSTOM_EVENT_PREFIX, DATA_PRESERVE_ATTR, NEG_TOKENS, MODIFIER_DELIMITER, DATA_STACK_KEY, LOCAL_SCOPES_KEY, COMPONENT_CONTEXT_KEY, CLEANUP_FUNCTIONS_KEY, EFFECT_RUNNERS_KEY, RUN_EFFECT_RUNNERS_KEY, MARKER_KEY, IS_TEMPLATE_KEY, HYDRATING_KEY, TIMER_MAP_KEY, DEFAULT_DEBOUNCE_TIME, DEFAULT_THROTTLE_TIME;
  var init_consts = __esm({
    "ux/src/engine/consts.ts"() {
      ROOT_SELECTOR = "[data-init], [data-ux-init], [data-signal], [data-router], [data-import], [data-stylesheet], [data-ux-theme], body";
      STATE = "nexus";
      ATTRIBUTE_PREFIX = "data-";
      CUSTOM_EVENT_PREFIX = "ux-";
      DATA_PRESERVE_ATTR = "data-preserve";
      NEG_TOKENS = {
        INTENT: "-",
        PATH: ".",
        GLOBAL: "#",
        MODIFIER: "_",
        LOGIC: "$",
        RULE: "@",
        CONTEXT: "&",
        OVERRIDE: "!",
        PSEUDO: "::",
        GRID: "||"
      };
      MODIFIER_DELIMITER = NEG_TOKENS.MODIFIER;
      DATA_STACK_KEY = Symbol.for("__data_stack__");
      LOCAL_SCOPES_KEY = Symbol.for("__local_scopes__");
      COMPONENT_CONTEXT_KEY = Symbol.for("__component_context__");
      CLEANUP_FUNCTIONS_KEY = Symbol.for("__cleanup_functions__");
      EFFECT_RUNNERS_KEY = Symbol.for("__effect_runners__");
      RUN_EFFECT_RUNNERS_KEY = Symbol.for("__run_effect_runners__");
      MARKER_KEY = Symbol.for("__nexus_marker__");
      IS_TEMPLATE_KEY = Symbol.for("__nexus_is_template__");
      HYDRATING_KEY = Symbol.for("__nexus_hydrating__");
      TIMER_MAP_KEY = Symbol.for("__nexus_timer_map__");
      DEFAULT_DEBOUNCE_TIME = 250;
      DEFAULT_THROTTLE_TIME = 250;
    }
  });

  // ux/src/engine/mcp.ts
  var mcp_exports = {};
  __export(mcp_exports, {
    MCPClient: () => MCPClient
  });
  var MCPClient;
  var init_mcp = __esm({
    "ux/src/engine/mcp.ts"() {
      init_debug();
      MCPClient = class {
        url;
        eventSource = null;
        requestId = 0;
        pendingRequests = /* @__PURE__ */ new Map();
        onConnectCallback;
        notificationListeners = /* @__PURE__ */ new Set();
        constructor(serverUrl) {
          this.url = serverUrl;
        }
        /**
         * Connect to the MCP server via SSE.
         */
        connect() {
          return new Promise((resolve, reject) => {
            try {
              this.eventSource = new EventSource(this.url);
              this.eventSource.onopen = () => {
                if (this.onConnectCallback)
                  this.onConnectCallback();
                resolve();
              };
              this.eventSource.onerror = (err) => {
                reportError(new Error(`MCP Connection failed: ${this.url}`));
                reject(err);
              };
              this.eventSource.onmessage = (event) => {
                try {
                  const payload = JSON.parse(event.data);
                  this.handleIncoming(payload);
                } catch (_e) {
                  reportError(new Error(`MCP Malformed JSON: ${event.data}`));
                }
              };
            } catch (e) {
              reject(e);
            }
          });
        }
        /**
         * Send a JSON-RPC 2.0 request to the MCP server via POST.
         */
        sendRequest(method, params = {}) {
          const id = ++this.requestId;
          const body = JSON.stringify({
            jsonrpc: "2.0",
            id,
            method,
            params
          });
          return new Promise((resolve, reject) => {
            this.pendingRequests.set(id, (res) => resolve(res));
            fetch(this.url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body
            }).catch((err) => {
              this.pendingRequests.delete(id);
              reject(err);
            });
          });
        }
        /**
         * Handle incoming JSON-RPC messages (Responses or Notifications).
         */
        handleIncoming(payload) {
          if (payload.id !== void 0) {
            const resolve = this.pendingRequests.get(payload.id);
            if (resolve) {
              this.pendingRequests.delete(payload.id);
              resolve(payload.result || payload.error);
            }
          } else if (payload.method) {
            for (const listener of this.notificationListeners) {
              try {
                listener(payload.method, payload.params);
              } catch {
              }
            }
          }
        }
        onConnect(cb) {
          this.onConnectCallback = cb;
        }
        onNotification(cb) {
          this.notificationListeners.add(cb);
          return () => {
            this.notificationListeners.delete(cb);
          };
        }
        disconnect() {
          this.eventSource?.close();
        }
      };
    }
  });

  // ux/src/engine/debug.ts
  function reportError(error, element, expression) {
    const errorMessage = `[UX Error] ${error.message}`;
    console.error(errorMessage, { element, expression, originalError: error });
    const uxGlobal = globalThis.UX || globalThis.Nexus;
    const coordinator = uxGlobal?.coordinator;
    const runtime = uxGlobal?.runtime || coordinator?.runtimeContext;
    if (runtime?.mcp && runtime.isDevMode) {
      runtime.mcp.sendRequest("sampling/createMessage", {
        messages: [{
          role: "user",
          content: {
            type: "text",
            text: `Diagnose and suggest a fix for this Nexus-UX engine error:
Message: ${error.message}
Expression: ${expression || "N/A"}
Element: ${element?.outerHTML?.substring(0, 500) || "N/A"}
Stack: ${error.stack}`
          }
        }]
      }).then((res) => {
        const content = res?.content;
        const suggestion = content?.text || (Array.isArray(content) ? content[0]?.text : void 0);
        if (suggestion) {
          console.info(`[Nexus AI Diagnosis] \u2728 Suggested Fix:
${suggestion}`);
        }
      }).catch(() => {
      });
    }
    if (typeof CustomEvent !== "undefined") {
      const errorEvent = new CustomEvent(`${CUSTOM_EVENT_PREFIX}error`, {
        bubbles: true,
        cancelable: false,
        detail: {
          message: errorMessage,
          element,
          expression,
          originalError: error
        }
      });
      element?.dispatchEvent(errorEvent) || typeof document !== "undefined" && document.dispatchEvent(errorEvent);
    }
  }
  function initError(moduleName, message, element, expression) {
    const error = new UXError(`Initialization failed for ${moduleName}: ${message}`, element, expression);
    reportError(error, element, expression);
  }
  function syntaxError(directiveName, attributeValue, message, element) {
    const error = new UXError(
      `Syntax error in ${ATTRIBUTE_PREFIX}${directiveName}="${attributeValue}": ${message}`,
      element,
      attributeValue
    );
    reportError(error, element, attributeValue);
  }
  function evaluationError(expression, originalError, element) {
    const error = new UXError(
      `Expression evaluation failed: ${originalError.message}`,
      element,
      expression
    );
    error.stack = originalError.stack;
    reportError(error, element, expression);
  }
  function handleDebugAttributeChange(target, runtimeContext) {
    const debugValue = target.getAttribute("data-debug");
    runtimeContext.isDevMode = debugValue !== null;
    if (debugValue && debugValue.trim().startsWith("{")) {
      try {
        const config = new Function(`return (${debugValue})`)();
        if (config.mcp && !runtimeContext.mcp) {
          Promise.resolve().then(() => (init_mcp(), mcp_exports)).then(({ MCPClient: MCPClient2 }) => {
            runtimeContext.mcp = new MCPClient2(config.mcp);
            runtimeContext.mcp.connect().catch(() => {
              console.warn(`[UX Debug] MCP connection failed: ${config.mcp}`);
            });
          });
        }
      } catch {
      }
    }
  }
  function initSanitizingEngine(runtimeContext) {
    if (typeof document === "undefined" || !document.documentElement)
      return;
    try {
      if (document.documentElement.hasAttribute("data-debug")) {
        handleDebugAttributeChange(document.documentElement, runtimeContext);
      }
    } catch (e) {
      console.error("[UX Sanitizer] Failed to initialize:", e);
    }
  }
  function disposeSanitizingEngine() {
  }
  var errMsg, toError, UXError, logger;
  var init_debug = __esm({
    "ux/src/engine/debug.ts"() {
      init_consts();
      errMsg = (e) => e instanceof Error ? e.message : String(e);
      toError = (e) => e instanceof Error ? e : new Error(String(e));
      UXError = class _UXError extends Error {
        constructor(message, element, expression) {
          super(message);
          this.element = element;
          this.expression = expression;
          this.name = "UXError";
          Object.setPrototypeOf(this, _UXError.prototype);
        }
      };
      logger = {
        log: (context, ...args) => {
          if (context.isDevMode)
            /* @__PURE__ */ console.log(`[UX]`, ...args);
        },
        warn: (context, ...args) => {
          if (context.isDevMode)
            console.warn(`[UX]`, ...args);
        },
        info: (context, ...args) => {
          if (context.isDevMode)
            console.info(`[UX]`, ...args);
        },
        debug: (context, ...args) => {
          if (context.isDevMode)
            /* @__PURE__ */ console.debug(`[UX Debug]`, ...args);
        },
        error: (_context, ...args) => {
          console.error(`[UX Error]`, ...args);
        }
      };
    }
  });

  // ux/src/engine/modules.ts
  init_consts();

  // ux/src/engine/reactivity.ts
  init_consts();
  init_debug();

  // ux/src/engine/scheduler.ts
  var PRIORITY_RANK = {
    "user-blocking": 3,
    "user-visible": 2,
    "background": 1
  };
  var MAX_CONSECUTIVE_INTERACTIVE = 8;
  var MAX_CONSECUTIVE_VISIBLE = 16;
  var MAX_LONG_JOB_RECORDS = 20;
  var currentEvalFrame = 0;
  function getEvalFrame() {
    return currentEvalFrame;
  }
  function advanceEvalFrame() {
    return ++currentEvalFrame;
  }
  var yieldChannel = null;
  var yieldCallbacks = [];
  function yieldToMain(priority = "user-visible") {
    if (priority === "background") {
      return new Promise((resolve) => setTimeout(resolve, 0));
    }
    const nativeScheduler = globalThis.scheduler;
    if (nativeScheduler && typeof nativeScheduler.yield === "function") {
      return nativeScheduler.yield();
    }
    if (typeof MessageChannel !== "undefined" && typeof globalThis.Deno === "undefined") {
      if (!yieldChannel) {
        yieldChannel = new MessageChannel();
        yieldChannel.port1.onmessage = () => {
          const cbs = yieldCallbacks.splice(0, yieldCallbacks.length);
          for (let i = 0; i < cbs.length; i++)
            cbs[i]();
        };
      }
      return new Promise((resolve) => {
        yieldCallbacks.push(resolve);
        yieldChannel.port2.postMessage(null);
      });
    }
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  var Scheduler = class {
    queues = {
      "user-blocking": /* @__PURE__ */ new Set(),
      "user-visible": /* @__PURE__ */ new Set(),
      "background": /* @__PURE__ */ new Set()
    };
    queuedPriority = /* @__PURE__ */ new Map();
    queuedDomain = /* @__PURE__ */ new Map();
    domainCache = /* @__PURE__ */ new WeakMap();
    flushScheduled = false;
    isFlushing = false;
    nextTickScheduled = false;
    nextTickQueue = [];
    activePriority = "user-visible";
    sliceBudgetMs = 8;
    consecutiveInteractive = 0;
    consecutiveVisible = 0;
    metrics = {
      totalJobsRun: 0,
      totalFlushes: 0,
      totalYields: 0,
      maxJobDurationMs: 0,
      maxFlushDurationMs: 0,
      longJobs: []
    };
    /**
     * Returns the currently active priority context (defaults to 'user-visible').
     */
    getCurrentPriority() {
      return this.activePriority;
    }
    /**
     * Runs `fn` synchronously under the given priority context.
     * Restores the previous priority even if `fn` throws.
     * Note: synchronous propagation only; use `bindPriority()` across async boundaries.
     */
    runWithPriority(priority, fn) {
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
    bindPriority(priority, fn) {
      return (...args) => this.runWithPriority(priority, () => fn(...args));
    }
    /**
     * Cooperative yield helper exposed on the scheduler singleton.
     */
    yieldToMain(priority = "user-visible") {
      return yieldToMain(priority);
    }
    /**
     * Adjusts the cooperative frame slice target in milliseconds (default 8 ms).
     */
    setSliceBudgetMs(ms) {
      if (Number.isFinite(ms) && ms > 0) {
        this.sliceBudgetMs = ms;
      }
    }
    getSliceBudgetMs() {
      return this.sliceBudgetMs;
    }
    /**
     * Returns a snapshot of scheduler telemetry, including individual long jobs.
     */
    getMetrics() {
      return {
        ...this.metrics,
        longJobs: [...this.metrics.longJobs]
      };
    }
    resetMetrics() {
      this.metrics = {
        totalJobsRun: 0,
        totalFlushes: 0,
        totalYields: 0,
        maxJobDurationMs: 0,
        maxFlushDurationMs: 0,
        longJobs: []
      };
    }
    /**
     * Resolve an element or context to its semantic ownership domain key.
     * Memoized per evaluation frame so repeated bursts avoid redundant closest() walks
     * while DOM moves (which advance the eval frame) never use stale domains.
     */
    resolveDomain(target) {
      if (typeof target === "string")
        return target;
      if (target && typeof target.closest === "function") {
        const el = target;
        const frame = currentEvalFrame;
        const cached = this.domainCache.get(el);
        if (cached && cached.frame === frame) {
          return cached.domain;
        }
        let domain;
        if (el.closest("aside, .dashboard-sidebar"))
          domain = "sidebar";
        else if (el.closest('tab-content, [role="tabpanel"], .tab-content'))
          domain = "tab-content";
        else if (el.closest("header, .navbar"))
          domain = "header";
        else
          domain = el.tagName.toLowerCase();
        this.domainCache.set(el, { frame, domain });
        return domain;
      }
      return "default";
    }
    /**
     * Enqueue a job with O(1) deduplication and highest-priority coalescing.
     * Preserves FIFO insertion order within each lane.
     */
    enqueueEvaluate(job, domainTarget, priority) {
      const effectivePriority = priority ?? this.activePriority;
      const domain = this.resolveDomain(domainTarget);
      const existingPriority = this.queuedPriority.get(job);
      if (existingPriority !== void 0) {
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
    enqueueEffect(job, domain, priority) {
      this.enqueueEvaluate(job, domain, priority);
    }
    enqueueCapture(job, domain, priority) {
      this.enqueueEvaluate(job, domain, priority);
    }
    enqueueResolve(job, domain, priority) {
      this.enqueueEvaluate(job, domain, priority);
    }
    enqueuePaint(job, domain, priority) {
      this.enqueueEvaluate(job, domain, priority);
    }
    enqueueMorph(job, domain, priority) {
      this.enqueueEvaluate(job, domain, priority);
    }
    enqueueClean(job, domain, priority) {
      this.enqueueEvaluate(job, domain, priority);
    }
    nextTick(job) {
      this.nextTickQueue.push(job);
      if (!this.nextTickScheduled) {
        this.nextTickScheduled = true;
        queueMicrotask(() => this.flushNextTick());
      }
    }
    hasPendingJobs() {
      return this.queues["user-blocking"].size > 0 || this.queues["user-visible"].size > 0 || this.queues["background"].size > 0;
    }
    /**
     * Selects the next lane with interactive precedence and bounded anti-starvation fairness.
     */
    pickNextLane() {
      const hasBlocking = this.queues["user-blocking"].size > 0;
      const hasVisible = this.queues["user-visible"].size > 0;
      const hasBackground = this.queues["background"].size > 0;
      if (!hasBlocking && !hasVisible && !hasBackground)
        return null;
      if (hasBlocking) {
        if (this.consecutiveInteractive >= MAX_CONSECUTIVE_INTERACTIVE && (hasVisible || hasBackground)) {
          this.consecutiveInteractive = 0;
          if (hasVisible) {
            this.consecutiveVisible++;
            return "user-visible";
          }
          this.consecutiveVisible = 0;
          return "background";
        }
        this.consecutiveInteractive++;
        return "user-blocking";
      }
      this.consecutiveInteractive = 0;
      if (hasVisible) {
        if (this.consecutiveVisible >= MAX_CONSECUTIVE_VISIBLE && hasBackground) {
          this.consecutiveVisible = 0;
          return "background";
        }
        this.consecutiveVisible++;
        return "user-visible";
      }
      this.consecutiveVisible = 0;
      return "background";
    }
    shiftFromLane(lane) {
      const queue = this.queues[lane];
      const iter = queue.values().next();
      if (iter.done)
        return null;
      const job = iter.value;
      queue.delete(job);
      this.queuedPriority.delete(job);
      const domain = this.queuedDomain.get(job) ?? "default";
      this.queuedDomain.delete(job);
      return { job, domain };
    }
    /**
     * Drain queued jobs by priority lane with cooperative time-slicing.
     * Fast batches complete in one microtask; heavy batches yield to the browser
     * once the slice budget is exceeded so input and paint stay responsive.
     */
    flush() {
      this.flushScheduled = false;
      if (this.isFlushing || !this.hasPendingJobs())
        return;
      this.isFlushing = true;
      this.metrics.totalFlushes++;
      advanceEvalFrame();
      const sliceStart = performance.now();
      try {
        while (true) {
          const lane = this.pickNextLane();
          if (!lane)
            break;
          const entry = this.shiftFromLane(lane);
          if (!entry)
            continue;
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
              timestamp: jobStart
            });
          }
          if (this.hasPendingJobs()) {
            const elapsed = performance.now() - sliceStart;
            const nextIsBlocking = this.queues["user-blocking"].size > 0;
            const nextIsVisible = this.queues["user-visible"].size > 0;
            const effectiveBudget = nextIsBlocking ? this.sliceBudgetMs * 2 : this.sliceBudgetMs;
            if (elapsed >= effectiveBudget) {
              this.metrics.totalYields++;
              this.flushScheduled = true;
              const nextPriority = nextIsBlocking ? "user-blocking" : nextIsVisible ? "user-visible" : "background";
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
        if (this.hasPendingJobs() && !this.flushScheduled) {
          this.flushScheduled = true;
          queueMicrotask(() => this.flush());
        }
      }
    }
    flushNextTick() {
      this.nextTickScheduled = false;
      const ticks = this.nextTickQueue.splice(0, this.nextTickQueue.length);
      if (ticks.length > 0)
        advanceEvalFrame();
      for (let i = 0; i < ticks.length; i++) {
        try {
          ticks[i]();
        } catch (err) {
          console.error("[Nexus Scheduler] nextTick error:", err);
        }
      }
    }
  };
  var scheduler = new Scheduler();

  // ux/src/engine/reactivity.ts
  var ZCZS_SUPPORTED = typeof SharedArrayBuffer !== "undefined";
  var SignalHeap = class {
    _floatHeap;
    _intHeap;
    _boolHeap;
    _stringHeap;
    _stringPool;
    _objectHeap;
    _arrayHeap;
    _indexMap;
    _typeMap;
    _freeSlots = [];
    _nextIndex = 0;
    _shared = false;
    constructor(size = 1024, shared = false) {
      this._shared = shared && ZCZS_SUPPORTED;
      if (this._shared) {
        const sab = new SharedArrayBuffer(size * 16);
        this._floatHeap = new Float64Array(sab, 0, size);
        this._intHeap = new Int32Array(sab, size * 8, size);
        this._boolHeap = new Uint8Array(sab, size * 12, size);
      } else {
        this._floatHeap = new Float64Array(size);
        this._intHeap = new Int32Array(size);
        this._boolHeap = new Uint8Array(size);
      }
      this._stringHeap = /* @__PURE__ */ new Map();
      this._stringPool = /* @__PURE__ */ new Map();
      this._objectHeap = /* @__PURE__ */ new Map();
      this._arrayHeap = /* @__PURE__ */ new Map();
      this._indexMap = /* @__PURE__ */ new Map();
      this._typeMap = /* @__PURE__ */ new Map();
    }
    _allocateSlot(key, type) {
      if (this._indexMap.has(key)) {
        this._typeMap.set(key, type);
        return this._indexMap.get(key);
      }
      const index = this._freeSlots.length > 0 ? this._freeSlots.pop() : this._nextIndex++;
      this._indexMap.set(key, index);
      this._typeMap.set(key, type);
      return index;
    }
    allocateForValue(key, value) {
      if (typeof value === "number") {
        if (Number.isInteger(value))
          return this.allocateInt(key);
        return this.allocateNumeric(key);
      } else if (typeof value === "boolean") {
        return this.allocateBoolean(key);
      } else if (typeof value === "string") {
        return this.allocateString(key);
      } else if (Array.isArray(value)) {
        return this.allocateArray(key);
      } else if (typeof value === "object" && value !== null) {
        return this.allocateObject(key);
      }
      return this.allocateObject(key);
    }
    allocateNumeric(key) {
      return this._allocateSlot(key, "float");
    }
    allocateInt(key) {
      return this._allocateSlot(key, "int");
    }
    allocateBoolean(key) {
      return this._allocateSlot(key, "bool");
    }
    allocateString(key) {
      return this._allocateSlot(key, "string");
    }
    allocateObject(key) {
      return this._allocateSlot(key, "object");
    }
    allocateArray(key) {
      return this._allocateSlot(key, "array");
    }
    set(key, value) {
      if (typeof value === "number") {
        if (Number.isInteger(value))
          this.setInt(key, value);
        else
          this.setNumeric(key, value);
      } else if (typeof value === "boolean") {
        this.setBoolean(key, value);
      } else if (typeof value === "string") {
        this.setString(key, value);
      } else if (Array.isArray(value)) {
        this.setArray(key, value);
      } else if (typeof value === "object" && value !== null) {
        this.setObject(key, value);
      }
    }
    get(key) {
      const type = this._typeMap.get(key);
      switch (type) {
        case "float":
          return this.getNumeric(key);
        case "int":
          return this.getInt(key);
        case "bool":
          return this.getBoolean(key);
        case "string":
          return this.getString(key);
        case "array":
          return this.getArray(key);
        case "object":
          return this.getObject(key);
        default:
          return void 0;
      }
    }
    setNumeric(key, value) {
      const index = this.allocateNumeric(key);
      if (index < this._floatHeap.length)
        this._floatHeap[index] = value;
    }
    getNumeric(key) {
      const index = this._indexMap.get(key);
      return index !== void 0 && index < this._floatHeap.length ? this._floatHeap[index] : void 0;
    }
    setInt(key, value) {
      const index = this.allocateInt(key);
      if (index < this._intHeap.length)
        this._intHeap[index] = value;
    }
    getInt(key) {
      const index = this._indexMap.get(key);
      return index !== void 0 && index < this._intHeap.length ? this._intHeap[index] : void 0;
    }
    setBoolean(key, value) {
      const index = this.allocateBoolean(key);
      if (index < this._boolHeap.length)
        this._boolHeap[index] = value ? 1 : 0;
    }
    getBoolean(key) {
      const index = this._indexMap.get(key);
      return index !== void 0 && index < this._boolHeap.length ? this._boolHeap[index] === 1 : void 0;
    }
    setString(key, value) {
      this._allocateSlot(key, "string");
      if (!this._stringPool.has(value)) {
        this._stringPool.set(value, this._stringPool.size);
      }
      this._stringHeap.set(key, value);
    }
    getString(key) {
      return this._stringHeap.get(key);
    }
    setObject(key, value) {
      this._allocateSlot(key, "object");
      this._objectHeap.set(key, value);
    }
    getObject(key) {
      return this._objectHeap.get(key);
    }
    setArray(key, value) {
      this._allocateSlot(key, "array");
      this._arrayHeap.set(key, value);
    }
    getArray(key) {
      return this._arrayHeap.get(key);
    }
    has(key) {
      return this._indexMap.has(key);
    }
    getType(key) {
      return this._typeMap.get(key);
    }
    delete(key) {
      const idx = this._indexMap.get(key);
      if (idx !== void 0) {
        this._freeSlots.push(idx);
      }
      const strVal = this._stringHeap.get(key);
      this._indexMap.delete(key);
      this._typeMap.delete(key);
      this._stringHeap.delete(key);
      if (strVal !== void 0) {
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
    attachSharedBuffer(sab) {
      if (this._shared)
        return;
      const slotCount = Math.floor(sab.byteLength / 16);
      if (slotCount <= 0)
        return;
      const prevFloat = this._floatHeap;
      const prevInt = this._intHeap;
      const prevBool = this._boolHeap;
      const newFloat = new Float64Array(sab, 0, slotCount);
      const newInt = new Int32Array(sab, slotCount * 8, slotCount);
      const newBool = new Uint8Array(sab, slotCount * 12, slotCount);
      newFloat.set(prevFloat.subarray(0, Math.min(prevFloat.length, slotCount)));
      newInt.set(prevInt.subarray(0, Math.min(prevInt.length, slotCount)));
      newBool.set(prevBool.subarray(0, Math.min(prevBool.length, slotCount)));
      this._shared = true;
      this._floatHeap = newFloat;
      this._intHeap = newInt;
      this._boolHeap = newBool;
      /* @__PURE__ */ console.log("[SignalHeap] Attached SharedArrayBuffer");
    }
  };
  var heap = new SignalHeap();
  var OWNERSHIP_KEY = Symbol.for("nexus.ownership");
  var BORROW_KEY = Symbol.for("nexus.borrow");
  var OwnershipTracker = class {
    _ownerships = /* @__PURE__ */ new WeakMap();
    _borrows = /* @__PURE__ */ new WeakMap();
    acquire(value, ownerId) {
      const ownership2 = { ownerId, refCount: 1, acquiredAt: Date.now() };
      this._ownerships.set(value, ownership2);
      value[OWNERSHIP_KEY] = ownership2;
    }
    release(value, ownerId) {
      const ownership2 = this._ownerships.get(value);
      if (!ownership2 || ownership2.ownerId !== ownerId)
        return;
      ownership2.refCount--;
      if (ownership2.refCount <= 0) {
        this._ownerships.delete(value);
        delete value[OWNERSHIP_KEY];
      }
    }
    borrowImmutable(value, borrower) {
      const borrows = this._borrows.get(value) || [];
      if (borrows.some((b) => b.type === "mutable"))
        return false;
      borrows.push({ borrower, type: "immutable", borrowedAt: Date.now() });
      this._borrows.set(value, borrows);
      value[BORROW_KEY] = borrows[borrows.length - 1];
      return true;
    }
    borrowMutable(value, borrower) {
      const borrows = this._borrows.get(value);
      if (borrows && borrows.length > 0)
        return false;
      const borrow = { borrower, type: "mutable", borrowedAt: Date.now() };
      this._borrows.set(value, [borrow]);
      value[BORROW_KEY] = borrow;
      return true;
    }
    returnBorrow(value, borrower) {
      const borrows = this._borrows.get(value);
      if (!borrows)
        return;
      const idx = borrows.findIndex((b) => b.borrower === borrower);
      if (idx !== -1) {
        borrows.splice(idx, 1);
        if (borrows.length === 0)
          this._borrows.delete(value);
        delete value[BORROW_KEY];
      }
    }
    validateBorrow(value, type) {
      const borrows = this._borrows.get(value);
      if (type === "mutable" && borrows && borrows.length > 0) {
        throw new Error(`Mutable borrow denied for ${type}: active borrows exist`);
      }
      if (type === "immutable" && borrows?.some((b) => b.type === "mutable")) {
        throw new Error(`Immutable borrow denied for ${type}: mutable borrow exists`);
      }
    }
    getBorrowers(value) {
      return this._borrows.get(value) || [];
    }
  };
  var ownership = new OwnershipTracker();
  var ITERATE_KEY = Symbol.for("iterate");
  var targetMap = /* @__PURE__ */ new WeakMap();
  var activeEffect = null;
  function track(target, key) {
    if (!activeEffect)
      return;
    let depsMap = targetMap.get(target);
    if (!depsMap) {
      depsMap = /* @__PURE__ */ new Map();
      targetMap.set(target, depsMap);
    }
    let dep = depsMap.get(key);
    if (!dep) {
      dep = /* @__PURE__ */ new Set();
      depsMap.set(key, dep);
    }
    if (!dep.has(activeEffect)) {
      dep.add(activeEffect);
      activeEffect.deps.add(dep);
    }
  }
  function trigger(target, key) {
    const depsMap = targetMap.get(target);
    if (!depsMap)
      return;
    const effectsToRun = /* @__PURE__ */ new Set();
    const addEffects = (effects) => {
      if (effects) {
        for (const eff of effects) {
          if (eff !== activeEffect)
            effectsToRun.add(eff);
        }
      }
    };
    addEffects(depsMap.get(key));
    if (Array.isArray(target)) {
      if (key === "length") {
        depsMap.forEach((effects, k) => {
          if (k === "length" || typeof k === "string" && Number(k) >= target.length) {
            addEffects(effects);
          }
        });
      } else if (typeof key === "string" && !isNaN(Number(key))) {
        addEffects(depsMap.get("length"));
        addEffects(depsMap.get(ITERATE_KEY));
      }
    }
    for (const eff of effectsToRun) {
      if (eff.scheduler)
        eff.scheduler();
      else
        eff.run();
    }
  }
  var reactiveMap = /* @__PURE__ */ new WeakMap();
  var rawMap = /* @__PURE__ */ new WeakMap();
  function isReactive(value) {
    return rawMap.has(value);
  }
  function isProxy(value) {
    return isReactive(value);
  }
  function isReadonly(_value) {
    return false;
  }
  function toRaw(observed) {
    const raw = observed?.__v_raw;
    return raw ? toRaw(raw) : observed;
  }
  function canObserve(value) {
    if (!value || typeof value !== "object")
      return false;
    if (value.__v_skip)
      return false;
    if (rawMap.has(value))
      return false;
    if (typeof Node !== "undefined" && value instanceof Node)
      return false;
    if (typeof Window !== "undefined" && value instanceof Window)
      return false;
    if (typeof Event !== "undefined" && value instanceof Event)
      return false;
    if (value.nodeType !== void 0)
      return false;
    return true;
  }
  function reactive(target) {
    if (!canObserve(target))
      return target;
    let proxy = reactiveMap.get(target);
    if (proxy)
      return proxy;
    proxy = new Proxy(target, {
      get(t, key, receiver) {
        if (key === "__v_raw")
          return t;
        if (key === "__v_isReactive")
          return true;
        track(t, key);
        const res = Reflect.get(t, key, receiver);
        if (canObserve(res)) {
          return reactive(res);
        }
        return res;
      },
      set(t, key, value, receiver) {
        if (t !== toRaw(receiver)) {
          return Reflect.set(t, key, value, receiver);
        }
        const oldVal = Reflect.get(t, key, receiver);
        const oldLength = Array.isArray(t) ? t.length : 0;
        const isNewKey = !Object.prototype.hasOwnProperty.call(t, key);
        const rawVal = toRaw(value);
        const success = Reflect.set(t, key, rawVal);
        if (success) {
          if (oldVal !== rawVal || isNewKey || Array.isArray(t) && t.length !== oldLength) {
            trigger(t, key);
            if (isNewKey)
              trigger(t, ITERATE_KEY);
          }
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
        track(t, Array.isArray(t) ? "length" : ITERATE_KEY);
        return Reflect.ownKeys(t);
      }
    });
    reactiveMap.set(target, proxy);
    rawMap.set(proxy, target);
    return proxy;
  }
  var shallowReactiveMap = /* @__PURE__ */ new WeakMap();
  function shallowReactive(target) {
    if (!canObserve(target))
      return target;
    if (target.__v_isShallow && target.__v_isReactive)
      return target;
    let proxy = shallowReactiveMap.get(target);
    if (proxy)
      return proxy;
    proxy = new Proxy(target, {
      get(t, key, receiver) {
        if (key === "__v_raw")
          return t;
        if (key === "__v_isReactive")
          return true;
        if (key === "__v_isShallow")
          return true;
        track(t, key);
        return Reflect.get(t, key, receiver);
      },
      set(t, key, value, receiver) {
        if (t !== toRaw(receiver)) {
          return Reflect.set(t, key, value, receiver);
        }
        const oldVal = Reflect.get(t, key, receiver);
        const oldLength = Array.isArray(t) ? t.length : 0;
        const isNewKey = !Object.prototype.hasOwnProperty.call(t, key);
        const success = Reflect.set(t, key, value);
        if (success) {
          if (oldVal !== value || isNewKey || Array.isArray(t) && t.length !== oldLength) {
            trigger(t, key);
            if (isNewKey)
              trigger(t, ITERATE_KEY);
          }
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
        track(t, Array.isArray(t) ? "length" : ITERATE_KEY);
        return Reflect.ownKeys(t);
      }
    });
    shallowReactiveMap.set(target, proxy);
    rawMap.set(proxy, target);
    return proxy;
  }
  function readonly(target) {
    return reactive(target);
  }
  function shallowReadonly(target) {
    return reactive(target);
  }
  function effect(fn, options) {
    const effectRunner = {
      deps: /* @__PURE__ */ new Set(),
      scheduler: options?.scheduler,
      run() {
        if (!this.deps)
          return;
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
          this.deps = null;
        }
      }
    };
    if (!options?.lazy) {
      effectRunner.run();
    }
    const runner = effectRunner.run.bind(effectRunner);
    runner.effect = effectRunner;
    return runner;
  }
  function cleanupEffect(eff) {
    if (!eff.deps)
      return;
    for (const dep of eff.deps) {
      dep.delete(eff);
    }
    eff.deps.clear();
  }
  function stop(runner) {
    const eff = runner?.effect || runner;
    if (eff && typeof eff.stop === "function") {
      eff.stop();
    }
  }
  var RefImpl = class {
    _value;
    _rawValue;
    __v_isRef = true;
    constructor(value, shallow = false) {
      this._rawValue = shallow ? value : toRaw(value);
      this._value = shallow ? value : typeof value === "object" && value !== null ? reactive(value) : value;
    }
    get value() {
      track(this, "value");
      return this._value;
    }
    set value(newValue) {
      newValue = toRaw(newValue);
      if (newValue !== this._rawValue) {
        this._rawValue = newValue;
        this._value = typeof newValue === "object" && newValue !== null ? reactive(newValue) : newValue;
        trigger(this, "value");
      }
    }
  };
  function ref(value) {
    return new RefImpl(value);
  }
  function isRef(value) {
    return !!(value && value.__v_isRef === true);
  }
  function shallowRef(value) {
    return new RefImpl(value, true);
  }
  function triggerRef(r) {
    trigger(r, "value");
  }
  function unref(r) {
    return isRef(r) ? r.value : r;
  }
  function customRef(factory) {
    const { get, set } = factory(
      () => track(refObj, "value"),
      () => trigger(refObj, "value")
    );
    const refObj = {
      __v_isRef: true,
      get value() {
        return get();
      },
      set value(v) {
        set(v);
      }
    };
    return refObj;
  }
  var ComputedRefImpl = class {
    _value;
    _dirty = true;
    _runner;
    __v_isRef = true;
    __v_isReadonly = true;
    constructor(getter) {
      this._runner = effect(getter, {
        lazy: true,
        scheduler: () => {
          if (!this._dirty) {
            this._dirty = true;
            trigger(this, "value");
          }
        }
      });
    }
    get value() {
      track(this, "value");
      if (this._dirty) {
        this._value = this._runner();
        this._dirty = false;
      }
      return this._value;
    }
  };
  function computed(getter) {
    return new ComputedRefImpl(getter);
  }
  function watch(source, cb, options) {
    let getter;
    if (isRef(source))
      getter = () => source.value;
    else if (isReactive(source))
      getter = () => traverse(source);
    else if (typeof source === "function")
      getter = source;
    else if (Array.isArray(source)) {
      getter = () => source.map((s) => isRef(s) ? s.value : isReactive(s) ? traverse(s) : s);
    } else
      getter = () => {
      };
    let oldValue;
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
        if (options?.scheduler)
          options.scheduler(job);
        else
          job();
      }
    });
    if (options?.immediate)
      job();
    else
      oldValue = runner();
    return () => {
      stop(runner);
    };
  }
  function traverse(value, seen = /* @__PURE__ */ new Set()) {
    if (typeof value !== "object" || value === null || seen.has(value))
      return value;
    seen.add(value);
    if (isRef(value))
      traverse(value.value, seen);
    else if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i++)
        traverse(value[i], seen);
    } else {
      for (const key of Object.keys(value))
        traverse(value[key], seen);
    }
    return value;
  }
  var ObjectRefImpl = class {
    constructor(_object, _key, _defaultValue) {
      this._object = _object;
      this._key = _key;
      this._defaultValue = _defaultValue;
    }
    __v_isRef = true;
    get value() {
      const val = this._object[this._key];
      return val === void 0 ? this._defaultValue : val;
    }
    set value(newVal) {
      this._object[this._key] = newVal;
    }
  };
  function toRef(object, key, defaultValue) {
    const val = object[key];
    return isRef(val) ? val : new ObjectRefImpl(object, key, defaultValue);
  }
  function toRefs(object) {
    const ret = Array.isArray(object) ? new Array(object.length) : {};
    for (const key in object)
      ret[key] = toRef(object, key);
    return ret;
  }
  function onEffectCleanup(fn) {
    if (activeEffect) {
      let cleanupFns5 = activeEffect.cleanupFns;
      if (!cleanupFns5) {
        cleanupFns5 = [];
        activeEffect.cleanupFns = cleanupFns5;
        const originalRun = activeEffect.run;
        activeEffect.run = function() {
          for (const cleanup of cleanupFns5) {
            try {
              cleanup();
            } catch {
            }
          }
          cleanupFns5.length = 0;
          return originalRun.apply(this, arguments);
        };
      }
      cleanupFns5.push(fn);
    }
  }
  var effectIdCounter = 0;
  function elementBoundEffect(el, effectCallback, options) {
    const pendingPromises = /* @__PURE__ */ new WeakSet();
    let pendingCount = 0;
    let consecutiveFailures = 0;
    let lastErrorMessage = "";
    const suspenseWrappedCallback = () => {
      try {
        effectCallback();
        consecutiveFailures = 0;
        lastErrorMessage = "";
      } catch (err) {
        if (err instanceof Promise) {
          if (pendingPromises.has(err))
            return;
          if (window._nexusDebug)
            /* @__PURE__ */ console.debug(`[Nexus Suspense] <${el.tagName}> suspended pending network resolution.`);
          pendingCount++;
          pendingPromises.add(err);
          err.finally(() => {
            pendingCount--;
            pendingPromises.delete(err);
            if (window._nexusDebug)
              /* @__PURE__ */ console.debug(`[Nexus Suspense] <${el.tagName}> resumed.`);
            if (runner) {
              let reEntryCount = 0;
              const MAX_REENTRY = 10;
              const safeRun = () => {
                if (pendingCount > 0)
                  return;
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
          if (msg === lastErrorMessage)
            consecutiveFailures++;
          else {
            consecutiveFailures = 1;
            lastErrorMessage = msg;
          }
          if (consecutiveFailures >= 3) {
            console.error(`[Nexus Diagnostic] Persistent error on <${el.tagName}> (${consecutiveFailures}x):`, err);
            reportError(toError(err), el, `Persistent failure (${consecutiveFailures}x) \u2014 effect quarantined`);
            stop(runner);
            const enhanced = el;
            enhanced[EFFECT_RUNNERS_KEY]?.delete(runner);
          } else {
            if (globalThis.UX?.runtime?.isDevMode || globalThis.Nexus?.coordinator?.runtimeContext?.isDevMode) {
              /* @__PURE__ */ console.debug(`[UX Transient] <${el.tagName}> effect attempt ${consecutiveFailures}/3:`, msg);
            }
          }
        }
      }
    };
    let runner;
    const stableJob = () => {
      if (runner)
        runner();
    };
    try {
      const schedulerOptions = {
        scheduler: () => {
          scheduler.enqueueEvaluate(stableJob, el, scheduler.getCurrentPriority());
        },
        ...options
      };
      runner = effect(suspenseWrappedCallback, schedulerOptions);
    } catch (e) {
      console.error(`[Reactivity Error] effect() failed for <${el.tagName}>:`, e);
      throw e;
    }
    const enhancedEl = el;
    if (!enhancedEl[EFFECT_RUNNERS_KEY]) {
      enhancedEl[EFFECT_RUNNERS_KEY] = /* @__PURE__ */ new Set();
      if (!enhancedEl.nexus)
        enhancedEl.nexus = {};
      enhancedEl.nexus.effectRunners = enhancedEl[EFFECT_RUNNERS_KEY];
    }
    enhancedEl[EFFECT_RUNNERS_KEY].add(runner);
    if (!enhancedEl[RUN_EFFECT_RUNNERS_KEY]) {
      enhancedEl[RUN_EFFECT_RUNNERS_KEY] = () => {
        if (!enhancedEl[EFFECT_RUNNERS_KEY])
          return;
        for (const r of enhancedEl[EFFECT_RUNNERS_KEY]) {
          try {
            r();
          } catch (err) {
            console.error(`[Nexus Isolation] Effect failed on <${enhancedEl.tagName}>, isolated from ${enhancedEl[EFFECT_RUNNERS_KEY].size - 1} sibling effects:`, err);
            reportError(toError(err), enhancedEl, "Isolated effect failure");
          }
        }
      };
    }
    const cleanup = () => {
      stop(runner);
      const enhancedEl2 = el;
      if (enhancedEl2[EFFECT_RUNNERS_KEY]) {
        enhancedEl2[EFFECT_RUNNERS_KEY].delete(runner);
        if (enhancedEl2[EFFECT_RUNNERS_KEY].size === 0) {
          delete enhancedEl2[EFFECT_RUNNERS_KEY];
          delete enhancedEl2[RUN_EFFECT_RUNNERS_KEY];
        }
      }
    };
    if (!enhancedEl[CLEANUP_FUNCTIONS_KEY]) {
      enhancedEl[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
    }
    const cleanupKey = `effect-${effectIdCounter++}`;
    enhancedEl[CLEANUP_FUNCTIONS_KEY].set(cleanupKey, cleanup);
    return [runner, cleanup];
  }
  function unifiedRef(initialValue, key, typeHints) {
    const heapKey = key || `unified_${Math.random().toString(36).slice(2)}`;
    if (typeHints) {
      Object.entries(typeHints).forEach(([k, type]) => {
        const fullKey = `${heapKey}.${k}`;
        if (type === "number")
          heap.allocateNumeric(fullKey);
        else if (type === "boolean")
          heap.allocateBoolean(fullKey);
      });
    } else {
      Object.entries(initialValue).forEach(([k, v]) => {
        const fullKey = `${heapKey}.${k}`;
        if (typeof v === "number")
          heap.set(fullKey, v);
        else if (typeof v === "boolean")
          heap.set(fullKey, v);
      });
    }
    let state = reactive(initialValue);
    const ownerId = heapKey;
    ownership.acquire(state, ownerId);
    return customRef((track2, trigger2) => ({
      get() {
        track2();
        ownership.validateBorrow(state, "immutable");
        return state;
      },
      set(newValue) {
        ownership.validateBorrow(state, "mutable");
        if (newValue && typeof newValue === "object") {
          Object.entries(newValue).forEach(([k, v]) => {
            if (typeof v === "number" || typeof v === "boolean") {
              heap.set(`${heapKey}.${k}`, v);
            }
            state[k] = v;
          });
        } else {
          state = newValue;
        }
        trigger2();
      }
    }));
  }
  function unifiedComputed(getter, key) {
    const heapKey = key || `computed_${Math.random().toString(36).slice(2)}`;
    return computed(() => {
      const value = getter();
      if (typeof value === "number" || typeof value === "boolean") {
        heap.set(heapKey, value);
      }
      return value;
    });
  }

  // ux/src/engine/reconciler.ts
  init_consts();

  // ux/src/modules/attributes/stylesheet.ts
  var stylesheet_exports = {};
  __export(stylesheet_exports, {
    NexusStyleSheet: () => NexusStyleSheet,
    PACKED_COMPONENTS: () => PACKED_COMPONENTS,
    PREFLIGHT_CSS: () => PREFLIGHT_CSS,
    _setJitCompilerForTest: () => _setJitCompilerForTest,
    buildTailwindThemeBridge: () => buildTailwindThemeBridge,
    default: () => stylesheet_default,
    discoverColorTokens: () => discoverColorTokens,
    initializeJitEngine: () => initializeJitEngine,
    jitSheet: () => jitSheet,
    markExternalStylesSettled: () => markExternalStylesSettled,
    stylesheet: () => stylesheet
  });

  // ux/src/engine/cache.ts
  var DB_NAME = "nexus-media-cache";
  var DB_VERSION = 1;
  var STORE_NAME = "media_blobs";
  var dbPromise = null;
  function getIDB() {
    if (typeof window === "undefined" || typeof indexedDB === "undefined") {
      return Promise.resolve(null);
    }
    if (dbPromise)
      return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => {
          console.warn("[Nexus Cache] IndexedDB open failed, falling back.");
          resolve(null);
        };
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }
  async function getIDBItem(key) {
    const db = await getIDB();
    if (!db)
      return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, "readonly");
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  async function setIDBItem(key, entry) {
    const db = await getIDB();
    if (!db)
      return;
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(entry, key);
    } catch {
    }
  }
  var UniversalCacheEngine = class {
    inMemoryCache = /* @__PURE__ */ new Map();
    /**
     * Retrieves a resource with 0ms instant cache hit, followed by background
     * ETag revalidation.
     */
    async fetchWithCache(url, options = {}) {
      const {
        storage = url.startsWith("http") && !url.includes(location?.host || "") ? "local" : "session",
        responseType = "text",
        timeoutMs = 5e3,
        onUpdate
      } = options;
      const cacheKey = `nx_cache:${url}`;
      let cachedEntry = this.inMemoryCache.get(cacheKey) || null;
      if (!cachedEntry) {
        if (storage === "db" || responseType === "blob" || responseType === "arrayBuffer") {
          cachedEntry = await getIDBItem(cacheKey);
        } else if (typeof window !== "undefined") {
          try {
            const store = storage === "local" ? localStorage : sessionStorage;
            const raw = store.getItem(cacheKey);
            if (raw) {
              cachedEntry = JSON.parse(raw);
            }
          } catch {
          }
        }
      }
      if (cachedEntry) {
        this.inMemoryCache.set(cacheKey, cachedEntry);
        if (typeof document !== "undefined" && document.documentElement.hasAttribute("data-debug")) {
          /* @__PURE__ */ console.log(`[Cache Engine] INSTANT HIT (0ms): ${url}`);
        }
        this.revalidateInBackground(url, cacheKey, cachedEntry, options);
        return cachedEntry.content;
      }
      if (typeof document !== "undefined" && document.documentElement.hasAttribute("data-debug")) {
        /* @__PURE__ */ console.log(`[Cache Engine] MISS: Fetching ${url}`);
      }
      const freshEntry = await this.performNetworkFetch(url, options, void 0);
      await this.saveCacheEntry(cacheKey, freshEntry, storage, responseType);
      this.inMemoryCache.set(cacheKey, freshEntry);
      return freshEntry.content;
    }
    /**
     * Non-blocking background HTTP fetch with If-None-Match header
     */
    revalidateInBackground(url, cacheKey, cachedEntry, options) {
      setTimeout(async () => {
        try {
          const isSameOrigin = typeof location === "undefined" || !url.startsWith("http") || url.startsWith(location.origin);
          const headers = {};
          if (cachedEntry.etag && isSameOrigin) {
            headers["If-None-Match"] = cachedEntry.etag;
          }
          const res = await fetch(url, { headers, cache: isSameOrigin ? "no-cache" : "default" });
          if (res.status === 304) {
            if (typeof document !== "undefined" && document.documentElement.hasAttribute("data-debug")) {
              /* @__PURE__ */ console.log(`[Cache Engine] VERIFIED 304 (Not Modified): ${url}`);
            }
            return;
          }
          if (res.status === 200) {
            const etag = res.headers.get("ETag") || res.headers.get("etag") || void 0;
            let content;
            switch (options.responseType) {
              case "json":
                content = await res.json();
                break;
              case "blob":
                content = await res.blob();
                break;
              case "arrayBuffer":
                content = await res.arrayBuffer();
                break;
              case "text":
              default:
                content = await res.text();
                break;
            }
            const newEntry = { content, etag, timestamp: Date.now() };
            await this.saveCacheEntry(cacheKey, newEntry, options.storage || "session", options.responseType || "text");
            this.inMemoryCache.set(cacheKey, newEntry);
            if (typeof document !== "undefined" && document.documentElement.hasAttribute("data-debug")) {
              /* @__PURE__ */ console.log(`[Cache Engine] UPDATE DETECTED (200 OK): ${url}`);
            }
            if (options.onUpdate) {
              options.onUpdate(content);
            }
          }
        } catch {
        }
      }, 100);
    }
    async performNetworkFetch(url, options, etagHeader) {
      const isSameOrigin = typeof location === "undefined" || !url.startsWith("http") || url.startsWith(location.origin);
      const headers = {};
      if (etagHeader && isSameOrigin)
        headers["If-None-Match"] = etagHeader;
      let controller;
      let timer;
      if (options.timeoutMs) {
        controller = new AbortController();
        timer = setTimeout(() => controller?.abort(), options.timeoutMs);
      }
      let res;
      try {
        res = await fetch(url, { signal: controller?.signal, headers, cache: isSameOrigin ? "no-cache" : "default" });
      } finally {
        if (timer)
          clearTimeout(timer);
      }
      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
      }
      const etag = res.headers.get("ETag") || res.headers.get("etag") || void 0;
      let content;
      switch (options.responseType) {
        case "json":
          content = await res.json();
          break;
        case "blob":
          content = await res.blob();
          break;
        case "arrayBuffer":
          content = await res.arrayBuffer();
          break;
        case "text":
        default:
          content = await res.text();
          break;
      }
      return { content, etag, timestamp: Date.now() };
    }
    async saveCacheEntry(key, entry, storage, responseType) {
      if (storage === "db" || responseType === "blob" || responseType === "arrayBuffer") {
        await setIDBItem(key, entry);
      } else if (typeof window !== "undefined") {
        try {
          const store = storage === "local" ? localStorage : sessionStorage;
          store.setItem(key, JSON.stringify(entry));
        } catch {
        }
      }
    }
    clearMemoryCache() {
      this.inMemoryCache.clear();
    }
  };
  var cacheEngine = new UniversalCacheEngine();

  // ux/src/modules/attributes/assert.ts
  var assert_exports = {};
  __export(assert_exports, {
    default: () => assert_default
  });
  init_debug();
  var assertModule = {
    name: "assert",
    attribute: "assert",
    handle: (el, value, runtime) => {
      try {
        const result = runtime.evaluate(el, value);
        if (!result) {
          const msg = `Assertion failed: "${value}" evaluated to falsy value based on ${result}`;
          console.error(msg, el);
          initError("assert", msg, el, value);
        }
      } catch (e) {
        initError("assert", `Assertion error: ${errMsg(e)}`, el, value);
      }
    }
  };
  var assert_default = assertModule;

  // ux/src/modules/attributes/bind.ts
  var bind_exports = {};
  __export(bind_exports, {
    default: () => bind_default
  });
  init_debug();
  function setValuePreservingCursor(el, value) {
    if (el.value === value)
      return;
    const isFocused = typeof document !== "undefined" && document.activeElement === el;
    if (isFocused && typeof el.selectionStart === "number" && typeof el.selectionEnd === "number") {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      el.value = value;
      try {
        el.setSelectionRange(start, end);
      } catch (_) {
      }
    } else {
      el.value = value;
    }
  }
  function applyBindingResult(result, el) {
    if (typeof result === "object" && result !== null && !Array.isArray(result)) {
      Object.entries(result).forEach(([param, val]) => {
        if (param in el) {
          if (el[param] !== val)
            el[param] = val;
        } else {
          if (val === false || val === null || val === void 0) {
            if (el.hasAttribute(param))
              el.removeAttribute(param);
          } else {
            const strVal2 = String(val);
            if (el.getAttribute(param) !== strVal2)
              el.setAttribute(param, strVal2);
          }
        }
      });
      return;
    }
    const strVal = result !== void 0 && result !== null ? String(result) : "";
    if (el instanceof HTMLInputElement) {
      if (el.type === "checkbox") {
        el.checked = Boolean(result);
      } else if (el.type === "radio") {
        el.checked = result !== void 0 && result !== null && el.value === strVal;
      } else {
        setValuePreservingCursor(el, strVal);
      }
    } else if (el instanceof HTMLSelectElement) {
      const options = Array.from(el.options);
      const found = options.some((opt) => opt.value === strVal);
      if (found || strVal === "") {
        if (el.value !== strVal) {
          el.value = strVal;
        }
      }
    } else if (el instanceof HTMLTextAreaElement) {
      setValuePreservingCursor(el, strVal);
    } else {
      if (el.textContent !== strVal) {
        el.textContent = strVal;
      }
    }
  }
  var bindModule = {
    name: "bind",
    attribute: "bind",
    handle: (el, value, runtime, parsedAttr) => {
      if (!value)
        return;
      const parsed = parsedAttr || runtime.parseAttribute("data-bind", runtime, el);
      const target = parsed?.argument;
      if (!target) {
        const cleanupFns6 = [];
        try {
          const [runner, cleanup2] = runtime.elementBoundEffect(el, () => {
            const result = runtime.evaluate(el, value);
            applyBindingResult(result, el);
          });
          cleanupFns6.push(cleanup2);
          if (value.includes("innerWidth") || value.includes("innerHeight")) {
            const onResize = () => {
              runner();
            };
            globalThis.addEventListener("resize", onResize);
            cleanupFns6.push(() => globalThis.removeEventListener("resize", onResize));
          } else if (value.includes("scrollX") || value.includes("scrollY")) {
            const onScroll = () => {
              runner();
            };
            globalThis.addEventListener("scroll", onScroll);
            cleanupFns6.push(() => globalThis.removeEventListener("scroll", onScroll));
          }
          const isFormInput = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || el.isContentEditable;
          if (isFormInput) {
            const isLazy = el.hasAttribute("data-bind_lazy") || parsed?.modifiers?.includes("lazy") === true;
            const eventName = isLazy ? "change" : el instanceof HTMLSelectElement || el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? "change" : "input";
            const inputHandler = (_e) => {
              let newValue;
              if (el instanceof HTMLInputElement && el.type === "checkbox") {
                newValue = el.checked;
              } else if (el instanceof HTMLInputElement && el.type === "radio") {
                newValue = el.checked ? el.value : void 0;
                if (newValue === void 0)
                  return;
              } else if (el instanceof HTMLSelectElement && el.multiple) {
                newValue = Array.from(el.selectedOptions).map((opt) => opt.value);
              } else if (el instanceof HTMLInputElement && (el.type === "range" || el.type === "number")) {
                newValue = el.value === "" ? "" : Number(el.value);
              } else if ("value" in el) {
                newValue = el.value;
              }
              const trimmedVal = value.trim();
              const isValidLValue = /^#?[a-zA-Z_$][a-zA-Z0-9_$]*(\.[a-zA-Z_$][a-zA-Z0-9_$]*|\[[^\]]+\])*$/.test(trimmedVal);
              if (isValidLValue) {
                try {
                  const current = runtime.evaluate(el, value);
                  if (current && typeof current === "object" && "value" in current) {
                    runtime.evaluate(el, `${value}.value = $newValue`, { $newValue: newValue });
                  } else {
                    runtime.evaluate(el, `${value} = $newValue`, { $newValue: newValue });
                  }
                } catch {
                }
              }
            };
            el.addEventListener(eventName, inputHandler);
            cleanupFns6.push(() => el.removeEventListener(eventName, inputHandler));
          }
        } catch (e) {
          runtime.reportError(toError(e), el, `Auto-bind failed: ${value}`);
        }
        return () => cleanupFns6.forEach((fn) => fn());
      }
      const cleanupFns5 = [];
      const cleanup = runtime.bind(el, value, (result) => {
        const attrValue = result !== void 0 && result !== null ? String(result) : "";
        if (target === "value" || target === "checked") {
          if (el instanceof HTMLInputElement && el.type === "checkbox") {
            if (el.checked !== Boolean(result))
              el.checked = Boolean(result);
          } else if (el instanceof HTMLInputElement && el.type === "radio") {
            if (target === "checked") {
              if (el.checked !== Boolean(result))
                el.checked = Boolean(result);
            } else {
              if (el.value !== attrValue)
                el.value = attrValue;
            }
          } else if ("value" in el) {
            setValuePreservingCursor(el, attrValue);
          }
        } else if (target === "text") {
          if (el.textContent !== attrValue)
            el.textContent = attrValue;
        } else if (target === "html") {
          if (el.innerHTML !== attrValue)
            el.innerHTML = attrValue;
        } else if (target === "style") {
          runtime.reconcileStyle(el, result);
        } else if (target === "draggable") {
          const newVal = result ? "true" : "false";
          if (el.getAttribute("draggable") !== newVal) {
            el.setAttribute("draggable", newVal);
          }
        } else if (target === "dir") {
          if (el.getAttribute("dir") !== attrValue) {
            el.setAttribute("dir", attrValue);
          }
          if (document.documentElement.getAttribute("dir") !== attrValue) {
            document.documentElement.setAttribute("dir", attrValue);
          }
        } else {
          if (result === false || result === null || result === void 0) {
            if (el.hasAttribute(target))
              el.removeAttribute(target);
          } else {
            if (el.getAttribute(target) !== attrValue)
              el.setAttribute(target, attrValue);
          }
        }
      });
      if (cleanup)
        cleanupFns5.push(cleanup);
      if (target === "value" || target === "checked") {
        const isLazy = el.hasAttribute("data-bind_lazy") || parsed?.modifiers?.includes("lazy") === true;
        const eventName = isLazy ? "change" : el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") || el instanceof HTMLSelectElement ? "change" : "input";
        const inputHandler = (e) => {
          let newValue;
          if (el instanceof HTMLInputElement && el.type === "checkbox") {
            newValue = el.checked;
          } else if (el instanceof HTMLInputElement && el.type === "radio") {
            newValue = el.checked ? el.value : void 0;
          } else if (el instanceof HTMLInputElement && (el.type === "range" || el.type === "number")) {
            const raw = e.target.value;
            newValue = raw === "" ? "" : Number(raw);
          } else {
            newValue = e.target.value;
          }
          runtime.evaluate(el, `${value} = $newValue`, { $newValue: newValue });
        };
        el.addEventListener(eventName, inputHandler);
        cleanupFns5.push(() => el.removeEventListener(eventName, inputHandler));
      }
      return () => cleanupFns5.forEach((fn) => fn());
    }
  };
  var bind_default = bindModule;

  // ux/src/modules/attributes/build.ts
  var build_exports = {};
  __export(build_exports, {
    default: () => build_default
  });
  init_debug();

  // ux/src/engine/scope.ts
  init_consts();

  // ux/src/engine/reflect.ts
  function createStorageProxy(storage) {
    const ITERATE_KEY2 = Symbol.for("iterate");
    return new Proxy(storage, {
      has(target, prop) {
        if (typeof prop === "string") {
          if (prop in target || typeof target[prop] === "function")
            return true;
          return target.getItem(prop) !== null;
        }
        return Reflect.has(target, prop);
      },
      get(target, prop) {
        if (prop === Symbol.unscopables)
          return void 0;
        if (typeof prop === "string") {
          if (prop === "getItem") {
            return (key) => {
              track(storage, key);
              return target.getItem(key);
            };
          }
          if (prop === "setItem") {
            return (key, value) => {
              const strVal = String(value);
              target.setItem(key, strVal);
              trigger(storage, key);
            };
          }
          if (prop === "removeItem") {
            return (key) => {
              target.removeItem(key);
              trigger(storage, key);
            };
          }
          if (prop === "clear") {
            return () => {
              target.clear();
              trigger(storage, ITERATE_KEY2);
            };
          }
          if (prop === "key") {
            return (index) => target.key(index);
          }
          if (prop === "length") {
            track(storage, "length");
            return target.length;
          }
          track(storage, prop);
          const item = target.getItem(prop);
          if (item !== null)
            return item;
          if (prop in target)
            return target[prop];
          return void 0;
        }
        return Reflect.get(target, prop);
      },
      set(target, prop, value) {
        if (typeof prop === "string") {
          if (typeof Storage.prototype[prop] === "function") {
            return false;
          }
          target.setItem(prop, String(value));
          trigger(storage, prop);
          return true;
        }
        return Reflect.set(target, prop, value);
      },
      deleteProperty(target, prop) {
        if (typeof prop === "string") {
          target.removeItem(prop);
          trigger(storage, prop);
          return true;
        }
        return Reflect.deleteProperty(target, prop);
      },
      ownKeys(target) {
        track(storage, ITERATE_KEY2);
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(target, prop) {
        return Reflect.getOwnPropertyDescriptor(target, prop);
      }
    });
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("storage", (e) => {
      if (typeof localStorage !== "undefined") {
        if (e.key) {
          trigger(localStorage, e.key);
        } else {
          trigger(localStorage, Symbol.for("iterate"));
        }
      }
    });
  }
  var reactiveLocalStorage = typeof localStorage !== "undefined" ? createStorageProxy(localStorage) : void 0;
  var reactiveSessionStorage = typeof sessionStorage !== "undefined" ? createStorageProxy(sessionStorage) : void 0;
  var DEFAULT_IDB_DATABASE = "nexus-store";
  var cachedIDB = null;
  var idbOpenLock = Promise.resolve();
  function openRawIDB(version, ensureStoreName) {
    return new Promise((resolve, reject) => {
      const req = version !== void 0 ? indexedDB.open(DEFAULT_IDB_DATABASE, version) : indexedDB.open(DEFAULT_IDB_DATABASE);
      req.onupgradeneeded = (e) => {
        const udb = e.target.result;
        if (ensureStoreName && !udb.objectStoreNames.contains(ensureStoreName)) {
          udb.createObjectStore(ensureStoreName);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          if (cachedIDB === db)
            cachedIDB = null;
        };
        db.onclose = () => {
          if (cachedIDB === db)
            cachedIDB = null;
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }
  async function openAndEnsureStore(storeName) {
    if (typeof indexedDB === "undefined") {
      throw new Error("IndexedDB is not supported in this environment");
    }
    if (cachedIDB && cachedIDB.objectStoreNames.contains(storeName)) {
      return cachedIDB;
    }
    let resultDb;
    const run = async () => {
      if (cachedIDB && cachedIDB.objectStoreNames.contains(storeName)) {
        resultDb = cachedIDB;
        return;
      }
      if (!cachedIDB) {
        cachedIDB = await openRawIDB(void 0, storeName);
      }
      if (cachedIDB.objectStoreNames.contains(storeName)) {
        resultDb = cachedIDB;
        return;
      }
      const nextVersion = cachedIDB.version + 1;
      cachedIDB.close();
      cachedIDB = null;
      cachedIDB = await openRawIDB(nextVersion, storeName);
      resultDb = cachedIDB;
    };
    const next = idbOpenLock.then(run, run);
    idbOpenLock = next.catch(() => {
    });
    await next;
    return resultDb;
  }
  function createStoreOperations(storeName) {
    const ITERATE_KEY2 = Symbol.for("iterate");
    const baseOps = {
      async all() {
        track(baseOps, ITERATE_KEY2);
        const db = await openAndEnsureStore(storeName);
        return new Promise((resolve) => {
          try {
            const tx = db.transaction(storeName, "readonly");
            const store = tx.objectStore(storeName);
            const req = store.getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
          } catch {
            resolve([]);
          }
        });
      },
      async keys(prefix) {
        track(baseOps, ITERATE_KEY2);
        const db = await openAndEnsureStore(storeName);
        return new Promise((resolve) => {
          try {
            const tx = db.transaction(storeName, "readonly");
            const store = tx.objectStore(storeName);
            const req = store.getAllKeys();
            req.onsuccess = () => {
              const rawKeys = (req.result || []).map(String);
              resolve(prefix ? rawKeys.filter((k) => k.startsWith(prefix)) : rawKeys);
            };
            req.onerror = () => resolve([]);
          } catch {
            resolve([]);
          }
        });
      },
      async list(prefix) {
        return baseOps.keys(prefix);
      },
      async get(key) {
        track(baseOps, String(key));
        const db = await openAndEnsureStore(storeName);
        return new Promise((resolve) => {
          try {
            const tx = db.transaction(storeName, "readonly");
            const store = tx.objectStore(storeName);
            const req = store.get(key);
            req.onsuccess = () => resolve(req.result ?? null);
            req.onerror = () => resolve(null);
          } catch {
            resolve(null);
          }
        });
      },
      async put(item, key) {
        const db = await openAndEnsureStore(storeName);
        return new Promise((resolve, reject) => {
          try {
            const tx = db.transaction(storeName, "readwrite");
            const store = tx.objectStore(storeName);
            if (store.keyPath) {
              if (key !== void 0 && typeof item === "object" && item !== null && typeof store.keyPath === "string" && !(store.keyPath in item)) {
                item[store.keyPath] = key;
              }
              store.put(item);
            } else {
              if (key !== void 0) {
                store.put(item, key);
              } else {
                store.put(item);
              }
            }
            tx.oncomplete = () => {
              if (key !== void 0)
                trigger(baseOps, String(key));
              trigger(baseOps, ITERATE_KEY2);
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          } catch (e) {
            reject(e);
          }
        });
      },
      async delete(key) {
        const db = await openAndEnsureStore(storeName);
        return new Promise((resolve, reject) => {
          try {
            const tx = db.transaction(storeName, "readwrite");
            const store = tx.objectStore(storeName);
            store.delete(key);
            tx.oncomplete = () => {
              trigger(baseOps, String(key));
              trigger(baseOps, ITERATE_KEY2);
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          } catch (e) {
            reject(e);
          }
        });
      },
      async clear() {
        const db = await openAndEnsureStore(storeName);
        return new Promise((resolve, reject) => {
          try {
            const tx = db.transaction(storeName, "readwrite");
            const store = tx.objectStore(storeName);
            store.clear();
            tx.oncomplete = () => {
              trigger(baseOps, ITERATE_KEY2);
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          } catch (e) {
            reject(e);
          }
        });
      }
    };
    return new Proxy(baseOps, {
      set(target, prop, value) {
        if (typeof prop === "string" && !(prop in target)) {
          target.put(value, prop).catch(() => {
          });
          return true;
        }
        target[prop] = value;
        return true;
      }
    });
  }
  var cachedIDBProxy = null;
  function getIndexedDBProxy() {
    if (cachedIDBProxy)
      return cachedIDBProxy;
    if (typeof indexedDB === "undefined")
      return globalThis.indexedDB;
    const storeOpsCache = /* @__PURE__ */ new Map();
    cachedIDBProxy = new Proxy(globalThis.indexedDB, {
      get(target, prop) {
        if (typeof prop === "symbol" || prop in target) {
          const val = target[prop];
          return typeof val === "function" ? val.bind(target) : val;
        }
        if (typeof prop === "string") {
          if (!storeOpsCache.has(prop)) {
            storeOpsCache.set(prop, createStoreOperations(prop));
          }
          return storeOpsCache.get(prop);
        }
        return void 0;
      }
    });
    return cachedIDBProxy;
  }
  var globalFnProxyCache = /* @__PURE__ */ new WeakMap();
  function wrapGlobalFunction(fn, globalContext) {
    let proxy = globalFnProxyCache.get(fn);
    if (!proxy) {
      proxy = new Proxy(fn, {
        apply(target, thisArg, args) {
          const isScopeReceiver = thisArg == null || thisArg === proxy || thisArg !== globalContext && typeof thisArg === "object" && !(typeof Window !== "undefined" && thisArg instanceof Window);
          return Reflect.apply(target, isScopeReceiver ? globalContext : thisArg, args);
        },
        construct(target, args, newTarget) {
          return Reflect.construct(target, args, newTarget === proxy ? target : newTarget);
        },
        get(target, prop) {
          if (prop === "prototype")
            return target.prototype;
          const val = Reflect.get(target, prop);
          return typeof val === "function" ? val.bind(target) : val;
        }
      });
      globalFnProxyCache.set(fn, proxy);
    }
    return proxy;
  }
  var elementReflectProxyCache = /* @__PURE__ */ new WeakMap();
  var defaultReflectProxy = null;
  function createReflectProxy(_runtime, el) {
    if (el && elementReflectProxyCache.has(el)) {
      return elementReflectProxyCache.get(el);
    }
    if (!el && defaultReflectProxy) {
      return defaultReflectProxy;
    }
    const proxy = new Proxy({}, {
      has(_, key) {
        if (typeof key !== "string")
          return false;
        return key === "localStorage" || key === "sessionStorage" || key === "indexedDB" || key === "fetch" || key in globalThis;
      },
      get(_, key) {
        if (typeof key !== "string")
          return void 0;
        if (key === "localStorage") {
          return reactiveLocalStorage || (typeof localStorage !== "undefined" ? localStorage : void 0);
        }
        if (key === "sessionStorage") {
          return reactiveSessionStorage || (typeof sessionStorage !== "undefined" ? sessionStorage : void 0);
        }
        if (key === "indexedDB") {
          return getIndexedDBProxy();
        }
        if (key === "fetch") {
          return typeof globalThis.fetch === "function" ? wrapGlobalFunction(globalThis.fetch, globalThis) : void 0;
        }
        if (key in globalThis) {
          const val = globalThis[key];
          return typeof val === "function" ? wrapGlobalFunction(val, globalThis) : val;
        }
        return void 0;
      },
      set(_, key, value) {
        if (typeof key === "string" && key in globalThis) {
          globalThis[key] = value;
          return true;
        }
        return false;
      }
    });
    if (el) {
      elementReflectProxyCache.set(el, proxy);
    } else {
      defaultReflectProxy = proxy;
    }
    return proxy;
  }

  // ux/src/engine/scope.ts
  var frameDataStackCache = /* @__PURE__ */ new WeakMap();
  function getDataStack(element) {
    const currentFrame = getEvalFrame();
    const cached = frameDataStackCache.get(element);
    if (cached && cached.frame === currentFrame) {
      return cached.stack;
    }
    const stack = [];
    let curr = element;
    while (curr) {
      if (curr !== element) {
        const cachedAncestor = frameDataStackCache.get(curr);
        if (cachedAncestor && cachedAncestor.frame === currentFrame) {
          stack.push(...cachedAncestor.stack);
          break;
        }
      }
      const enhanced = curr;
      if (enhanced[DATA_STACK_KEY] && enhanced[DATA_STACK_KEY].length > 0) {
        stack.push(...enhanced[DATA_STACK_KEY]);
        break;
      }
      if (enhanced[LOCAL_SCOPES_KEY] && enhanced[LOCAL_SCOPES_KEY].length > 0) {
        stack.push(...enhanced[LOCAL_SCOPES_KEY]);
      }
      if (typeof ShadowRoot !== "undefined" && curr instanceof ShadowRoot) {
        curr = curr.host;
      } else {
        const parent = curr.parentElement || curr.parentNode || curr.__scopeParent;
        if (typeof ShadowRoot !== "undefined" && parent instanceof ShadowRoot) {
          const shadow = parent;
          if (shadow[LOCAL_SCOPES_KEY] && shadow[LOCAL_SCOPES_KEY].length > 0) {
            stack.push(...shadow[LOCAL_SCOPES_KEY]);
          } else if (shadow[DATA_STACK_KEY] && shadow[DATA_STACK_KEY].length > 0) {
            stack.push(...shadow[DATA_STACK_KEY]);
          }
          curr = parent.host;
        } else if (typeof DocumentFragment !== "undefined" && parent instanceof DocumentFragment) {
          curr = parent.host || curr.__scopeParent || null;
        } else {
          curr = parent;
        }
      }
    }
    frameDataStackCache.set(element, { frame: currentFrame, stack });
    return stack;
  }
  function addScopeToNode(element, data, referenceNode) {
    const node = element;
    if (!node[LOCAL_SCOPES_KEY]) {
      node[LOCAL_SCOPES_KEY] = [];
    }
    node[LOCAL_SCOPES_KEY].unshift(data);
    if (referenceNode && !node.parentElement) {
      node.__scopeParent = referenceNode;
    }
    advanceEvalFrame();
    return () => {
      if (node[LOCAL_SCOPES_KEY]) {
        node[LOCAL_SCOPES_KEY] = node[LOCAL_SCOPES_KEY].filter((item) => item !== data);
        if (node[LOCAL_SCOPES_KEY].length === 0) {
          delete node[LOCAL_SCOPES_KEY];
        }
      }
      advanceEvalFrame();
    };
  }
  function disposeScope(target) {
    if (Array.isArray(target)) {
      for (const fn of target) {
        try {
          fn();
        } catch (err) {
          console.error("Error disposing scope:", err);
        }
      }
      target.length = 0;
      return;
    }
    if (target) {
      const node = target;
      if (node[LOCAL_SCOPES_KEY]) {
        delete node[LOCAL_SCOPES_KEY];
      }
      if (node[DATA_STACK_KEY]) {
        delete node[DATA_STACK_KEY];
      }
    }
    advanceEvalFrame();
  }
  var scopeProviderRegistry = /* @__PURE__ */ new Map();
  function registerScopeProvider(key, provider) {
    scopeProviderRegistry.set(key, provider);
  }
  function hasScopeProvider(key) {
    return scopeProviderRegistry.has(key);
  }
  function resolveScopeProvider(key, el, runtime) {
    const provider = scopeProviderRegistry.get(key);
    return provider ? provider(el, runtime) : void 0;
  }
  function parseGhostKeys(expression) {
    const ghostKeys = [];
    const typeHints = {};
    const trimmed = expression.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("({"))
      return { ghostKeys, typeHints };
    const start = trimmed.indexOf("{");
    let i = start + 1;
    const len = trimmed.length;
    while (i < len) {
      while (i < len && /\s/.test(trimmed[i]))
        i++;
      let key = "";
      if (trimmed[i] === '"' || trimmed[i] === "'") {
        const quote = trimmed[i++];
        while (i < len && trimmed[i] !== quote)
          key += trimmed[i++];
        i++;
      } else {
        while (i < len && /[\w$]/.test(trimmed[i]))
          key += trimmed[i++];
      }
      if (!key)
        break;
      while (i < len && /[\s:]/.test(trimmed[i]))
        i++;
      let value = "";
      let depth = 0;
      let inString = null;
      while (i < len) {
        const ch = trimmed[i];
        if (inString) {
          if (ch === "\\") {
            value += ch + (trimmed[i + 1] || "");
            i += 2;
            continue;
          }
          if (ch === inString)
            inString = null;
          value += ch;
          i++;
          continue;
        }
        if (ch === '"' || ch === "'" || ch === "`") {
          inString = ch;
          value += ch;
          i++;
          continue;
        }
        if (ch === "{" || ch === "[" || ch === "(") {
          depth++;
          value += ch;
          i++;
          continue;
        }
        if (ch === "}" || ch === "]" || ch === ")") {
          if (depth === 0)
            break;
          depth--;
          value += ch;
          i++;
          continue;
        }
        if (ch === "," && depth === 0) {
          i++;
          break;
        }
        value += ch;
        i++;
      }
      const valToken = value.trim();
      if (key) {
        ghostKeys.push(key);
        if (valToken.startsWith("true") || valToken.startsWith("false"))
          typeHints[key] = "boolean";
        else if (/^-?\d/.test(valToken))
          typeHints[key] = "number";
        else if (/^['"`]/.test(valToken))
          typeHints[key] = "string";
        else if (valToken.startsWith("[") || valToken.startsWith("{"))
          typeHints[key] = "object";
      }
    }
    return { ghostKeys, typeHints };
  }
  function createScopeProxy(stateRef, onSet, _onTrigger) {
    return new Proxy({}, {
      has(_, key) {
        const target = stateRef.value;
        if (typeof key === "string" && !target?.__v_isReactive)
          track(target, key);
        return Reflect.has(target, key);
      },
      get(_, key) {
        const target = stateRef.value;
        if (typeof key === "string" && !target?.__v_isReactive)
          track(target, key);
        return Reflect.get(target, key);
      },
      set(_, key, value) {
        const target = stateRef.value;
        const isReactiveTarget = Boolean(target?.__v_isReactive);
        const hadKey = typeof key === "string" && Reflect.has(target, key);
        const oldVal = Reflect.get(target, key);
        const res = Reflect.set(target, key, value);
        if (hadKey && Object.is(oldVal, value)) {
          return res;
        }
        if (typeof key === "string" && !isReactiveTarget) {
          trigger(target, key);
          if (!hadKey)
            trigger(target, Symbol.for("iterate"));
        }
        if (onSet)
          onSet(key, value);
        return res;
      },
      ownKeys() {
        const target = stateRef.value;
        if (!target?.__v_isReactive)
          track(target, Symbol.for("iterate"));
        return Reflect.ownKeys(target);
      },
      getOwnPropertyDescriptor(_, key) {
        const target = stateRef.value;
        return Reflect.getOwnPropertyDescriptor(target, key);
      }
    });
  }
  var elementScopeCache = /* @__PURE__ */ new WeakMap();
  var JS_BUILTIN_GLOBALS = /* @__PURE__ */ new Set([
    "Math",
    "Number",
    "String",
    "Boolean",
    "Array",
    "Object",
    "Date",
    "RegExp",
    "JSON",
    "console",
    "parseInt",
    "parseFloat",
    "isNaN",
    "isFinite",
    "undefined",
    "NaN",
    "Infinity",
    "window",
    "document",
    "globalThis",
    "Map",
    "Set",
    "WeakMap",
    "WeakSet",
    "Promise",
    "Symbol",
    "Error",
    "TypeError",
    "RangeError"
  ]);
  function getElementScope(el, runtime, initialExtras) {
    const hasExtras = initialExtras && Object.keys(initialExtras).length > 0;
    if (!hasExtras) {
      const cached = elementScopeCache.get(el);
      if (cached)
        return cached;
    }
    const reflectProxy = createReflectProxy(runtime, typeof Element !== "undefined" && el instanceof Element ? el : void 0);
    let cachedDataStack = null;
    let lastFrame = -1;
    const resolveStack = () => {
      const frame = getEvalFrame();
      if (frame !== lastFrame || !cachedDataStack) {
        cachedDataStack = getDataStack(el);
        lastFrame = frame;
      }
      return cachedDataStack;
    };
    const proxy = new Proxy({}, {
      has(target, key) {
        if (key === Symbol.unscopables)
          return false;
        if (typeof key === "string")
          return true;
        return Reflect.has(target, key);
      },
      get(target, key) {
        if (key === Symbol.unscopables)
          return void 0;
        if (typeof key === "string") {
          if (JS_BUILTIN_GLOBALS.has(key)) {
            const val = globalThis[key];
            if (val !== void 0)
              return val;
          }
          if (initialExtras && key in initialExtras) {
            return initialExtras[key];
          }
          if (hasScopeProvider(key)) {
            return resolveScopeProvider(key, el, runtime);
          }
          const dataStack = resolveStack();
          for (const data of dataStack) {
            if (key in data) {
              return runtime.unref(data[key]);
            }
          }
          const globalSignals = runtime.globalSignals();
          if (key in globalSignals) {
            return runtime.unref(globalSignals[key]);
          }
          const globalActions = runtime.globalActions();
          if (key in globalActions) {
            return globalActions[key];
          }
          if (key !== "fetch" && key in runtime) {
            return runtime[key];
          }
          if (key in reflectProxy) {
            return reflectProxy[key];
          }
        }
        return Reflect.get(target, key);
      },
      set(target, key, value) {
        if (typeof key === "string") {
          if (initialExtras && key in initialExtras) {
            initialExtras[key] = value;
            return true;
          }
          const dataStack = resolveStack();
          for (const data of dataStack) {
            if (key in data) {
              data[key] = value;
              return true;
            }
          }
          const globalSignals = runtime.globalSignals();
          if (key in globalSignals) {
            globalSignals[key] = value;
            return true;
          }
          if (dataStack.length > 0) {
            dataStack[0][key] = value;
            return true;
          }
          if (key in reflectProxy) {
            reflectProxy[key] = value;
            return true;
          }
          globalSignals[key] = value;
          return true;
        }
        return Reflect.set(target, key, value);
      }
    });
    if (!hasExtras) {
      elementScopeCache.set(el, proxy);
    }
    return proxy;
  }

  // ux/src/modules/attributes/build.ts
  var BUILD_STORE = "builds";
  async function writeToIDB(key, data, meta) {
    await getIndexedDBProxy()[BUILD_STORE].put({ id: key, data, meta, updatedAt: Date.now() }, key);
  }
  function minifyCSS(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{}:;,])\s*/g, "$1").replace(/;}/g, "}").trim();
  }
  function minifyJS(js) {
    return js.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim();
  }
  function collectStyles(root, shouldMinify) {
    const sheets = [];
    const managedRules = stylesheet.collectRules();
    if (managedRules)
      sheets.push(managedRules);
    document.querySelectorAll("head style").forEach((style) => {
      if (style.textContent)
        sheets.push(style.textContent);
    });
    root.querySelectorAll("style").forEach((style) => {
      if (style.textContent)
        sheets.push(style.textContent);
    });
    const combined = sheets.join("\n\n");
    return shouldMinify ? minifyCSS(combined) : combined;
  }
  function collectScripts(root, shouldMinify) {
    const scripts = [];
    root.querySelectorAll("script:not([src])").forEach((script) => {
      if (script.textContent)
        scripts.push(script.textContent);
    });
    const combined = scripts.join("\n\n");
    return shouldMinify ? minifyJS(combined) : combined;
  }
  function serializeDOM(root) {
    const clone = root.cloneNode(true);
    clone.querySelectorAll("[data-nexus-loading]").forEach((el) => el.removeAttribute("data-nexus-loading"));
    clone.querySelectorAll("[data-nexus-ready]").forEach((el) => el.removeAttribute("data-nexus-ready"));
    clone.querySelectorAll(".nexus-loading").forEach((el) => el.classList.remove("nexus-loading"));
    clone.querySelectorAll(".nexus-ready").forEach((el) => el.classList.remove("nexus-ready"));
    clone.querySelectorAll('[class=""]').forEach((el) => el.removeAttribute("class"));
    return clone.innerHTML;
  }
  function buildStandaloneDocument(htmlContent, styles, scripts, config, title) {
    const nexusSrc = config.nexusSrc || "https://cdn.nexus-ux.dev/nexus-ux.js";
    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${title}</title>
    <script type="module" src="${nexusSrc}"><\/script>
${styles ? `    <style>
${styles}
    </style>` : ""}
</head>
<body data-init>
${htmlContent}
${scripts ? `<script>
${scripts}
<\/script>` : ""}
</body>
</html>`;
  }
  var buildModule = {
    name: "build",
    attribute: "build",
    handle: (el, expression, runtime) => {
      const doBuild = async () => {
        let config;
        try {
          const evaluated = runtime.evaluate(el, expression);
          if (typeof evaluated === "string") {
            config = { target: evaluated };
          } else if (typeof evaluated === "object" && evaluated !== null) {
            config = evaluated;
          } else {
            throw new Error("Invalid build configuration");
          }
        } catch (e) {
          reportError(new Error(`Build: Failed to evaluate configuration: ${e}`), el);
          return { success: false, error: String(e) };
        }
        if (!config.target) {
          reportError(new Error("Build: Missing target URI"), el);
          return { success: false, error: "Missing target URI" };
        }
        const shouldMinify = config.minify ?? false;
        const includeStyles = config.includeStyles ?? true;
        const includeScripts = config.includeScripts ?? true;
        const standalone = config.standalone ?? true;
        try {
          const scopeSelector = config.scope || "html";
          const scopeRoot = scopeSelector === "html" ? document.documentElement : document.querySelector(scopeSelector) || document.documentElement;
          const htmlContent = serializeDOM(scopeRoot);
          const styles = includeStyles ? collectStyles(scopeRoot, shouldMinify) : "";
          const scripts = includeScripts ? collectScripts(scopeRoot, shouldMinify) : "";
          let output;
          if (standalone) {
            const title = document.title || "Nexus-UX Application";
            output = buildStandaloneDocument(htmlContent, styles, scripts, config, title);
          } else {
            output = htmlContent;
          }
          const targetKey = config.target.replace(/^idb:\/\//, "");
          await writeToIDB(targetKey, output, {
            builtAt: Date.now(),
            scope: config.scope || "html",
            minified: shouldMinify,
            standalone,
            size: output.length
          });
          runtime.log(`Nexus Build: Bundle written to ${config.target} (${output.length} bytes)`);
          return {
            success: true,
            target: config.target,
            size: output.length,
            timestamp: Date.now()
          };
        } catch (e) {
          const msg = errMsg(e);
          reportError(new Error(`Build failed: ${msg}`), el);
          return { success: false, error: msg };
        }
      };
      runtime.setGlobalSignal("$build", doBuild);
      return () => {
      };
    }
  };
  var build_default = buildModule;

  // ux/src/modules/attributes/class.ts
  var class_exports = {};
  __export(class_exports, {
    default: () => class_default
  });
  var classModule = {
    name: "class",
    attribute: "class",
    handle: (el, value, runtime, parsedAttr) => {
      const parsed = parsedAttr || runtime.parseAttribute("data-class", runtime, el);
      if (!parsed)
        return;
      return runtime.bind(el, value, (result) => {
        if (parsed.argument) {
          if (result) {
            stylesheet.adoptClass(parsed.argument, el, runtime);
            el.classList.add(parsed.argument);
          } else {
            el.classList.remove(parsed.argument);
          }
        } else {
          runtime.reconcileClass(el, result);
        }
      });
    }
  };
  var class_default = classModule;

  // ux/src/modules/attributes/component.ts
  var component_exports = {};
  __export(component_exports, {
    BaseComponent: () => BaseComponent,
    default: () => component_default
  });
  init_consts();
  init_debug();
  async function hydrateChildrenCooperative(root, runtime, isCancelled) {
    const children = Array.from(root.children);
    const budgetMs = scheduler.getSliceBudgetMs();
    let sliceStart = performance.now();
    for (let i = 0; i < children.length; i++) {
      if (isCancelled())
        return false;
      const child = children[i];
      if (child instanceof HTMLElement || child instanceof SVGElement) {
        runtime.processElement(child);
      }
      if (i + 1 < children.length && performance.now() - sliceStart >= budgetMs) {
        await scheduler.yieldToMain();
        if (isCancelled())
          return false;
        sliceStart = performance.now();
      }
    }
    return !isCancelled();
  }
  var ElementBase = typeof HTMLElement !== "undefined" ? HTMLElement : class {
  };
  var BaseComponent = class extends ElementBase {
    root;
    internals;
    _templateContent;
    _styles;
    _scripts;
    _cleanupFunctions = [];
    _componentSrc = null;
    _isRendered = false;
    constructor(isShadowDOM) {
      super();
      if (isShadowDOM) {
        this.root = this.attachShadow({ mode: "open" });
      } else {
        this.root = this;
      }
      if (typeof this.attachInternals === "function") {
        try {
          this.internals = this.attachInternals();
        } catch {
        }
      }
    }
    connectedCallback() {
      this._isRendered = true;
    }
    disconnectedCallback() {
      this._cleanupFunctions.forEach((fn) => fn());
      this._cleanupFunctions = [];
    }
    registerCleanup(fn) {
      this._cleanupFunctions.push(fn);
    }
  };
  function clearComponentRoot(root) {
    Array.from(root.childNodes).forEach((child) => teardownSubtree(child, true));
    if (root instanceof Element) {
      root.replaceChildren();
    } else {
      while (root.firstChild)
        root.removeChild(root.firstChild);
    }
  }
  function executeComponentScripts(container) {
    try {
      const scripts = Array.from(container.querySelectorAll("script"));
      for (const oldScript of scripts) {
        const newScript = document.createElement("script");
        Array.from(oldScript.attributes).forEach((attr) => newScript.setAttribute(attr.name, attr.value));
        newScript.textContent = oldScript.textContent;
        if (oldScript.closest("head") || !oldScript.parentNode) {
          document.head.appendChild(newScript);
          oldScript.remove();
        } else {
          oldScript.parentNode.replaceChild(newScript, oldScript);
        }
      }
    } catch (err) {
      console.warn("[Nexus Component] Failed to execute component scripts:", err);
    }
  }
  function extractResourceMetadata(htmlText, path, runtime) {
    const meta = {};
    if (!htmlText || typeof htmlText !== "string")
      return meta;
    try {
      const fmMatch = htmlText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      let hasFmTitle = false;
      if (fmMatch) {
        const lines = fmMatch[1].split(/\r?\n/);
        for (const l of lines) {
          const idx = l.indexOf(":");
          if (idx > 0) {
            const k = l.substring(0, idx).trim().toLowerCase();
            const v = l.substring(idx + 1).trim().replace(/^['"]|['"]$/g, "");
            meta[k] = v;
            if (k === "title")
              hasFmTitle = true;
          }
        }
      }
      if (!hasFmTitle) {
        const parser = new DOMParser();
        const parsedDoc = parser.parseFromString(htmlText, "text/html");
        const titles = Array.from(parsedDoc.querySelectorAll("title"));
        const titleEl = titles.find((t) => !t.closest("svg"));
        if (titleEl && titleEl.textContent) {
          meta.title = titleEl.textContent.trim();
        }
        parsedDoc.querySelectorAll("meta").forEach((metaEl) => {
          const key = metaEl.getAttribute("name") || metaEl.getAttribute("property");
          const content = metaEl.getAttribute("content");
          if (key && content && !meta[key]) {
            meta[key] = content.trim();
          }
        });
      }
      const globals = runtime.globalSignals ? runtime.globalSignals() : {};
      if (globals) {
        const norm = path.startsWith("/") ? path : "/" + path;
        const unnorm = path.startsWith("/") ? path.slice(1) : path;
        const curMeta = globals.meta || {};
        const nextMeta = {
          ...curMeta,
          [path]: meta,
          [norm]: meta,
          [unnorm]: meta
        };
        if (runtime.setGlobalSignal) {
          runtime.setGlobalSignal("meta", nextMeta);
        }
        const routerState = globals.router || globals.appRouter;
        if (routerState) {
          routerState.meta = nextMeta;
          if (Array.isArray(routerState.routes)) {
            const routeRecord = routerState.routes.find((r) => r.path === path || r.path === norm || r.path === unnorm);
            if (routeRecord) {
              routeRecord.meta = { ...routeRecord.meta || {}, ...meta };
            }
          }
        }
      }
    } catch (e) {
      console.error(`[Component] Failed to extract metadata for ${path}:`, e);
    }
    return meta;
  }
  function ensureCustomElementRegistered(tagName) {
    if (typeof customElements === "undefined")
      return;
    const tag = tagName.toLowerCase();
    if (tag.includes("-") && !customElements.get(tag)) {
      try {
        customElements.define(
          tag,
          class extends BaseComponent {
            constructor() {
              super();
            }
          }
        );
      } catch {
      }
    }
  }
  function createInheritedShadowScope(host, ctx) {
    return new Proxy(ctx, {
      has(target, key) {
        if (key in target)
          return true;
        return getDataStack(host).some((scope) => key in scope);
      },
      get(target, key) {
        if (key in target)
          return Reflect.get(target, key);
        const stack = getDataStack(host);
        for (const scope of stack) {
          if (key in scope)
            return scope[key];
        }
        return void 0;
      },
      set(target, key, value) {
        const stack = getDataStack(host);
        for (const scope of stack) {
          if (key in scope) {
            scope[key] = value;
            return true;
          }
        }
        return Reflect.set(target, key, value);
      },
      ownKeys(target) {
        const keys = new Set(Reflect.ownKeys(target));
        for (const scope of getDataStack(host)) {
          for (const k of Object.keys(scope))
            keys.add(k);
        }
        return Array.from(keys);
      },
      getOwnPropertyDescriptor(target, key) {
        if (key in target)
          return Reflect.getOwnPropertyDescriptor(target, key);
        for (const scope of getDataStack(host)) {
          if (key in scope) {
            return {
              configurable: true,
              enumerable: true,
              writable: true,
              value: scope[key]
            };
          }
        }
        return void 0;
      }
    });
  }
  var componentModule = {
    name: "component",
    attribute: "component",
    handle: (el, value, runtime) => {
      try {
        if (el.hasAttribute("data-route"))
          return;
        if (el.hasAttribute("data-nx-cmp-done"))
          return;
        if (el.__component_init)
          return;
        el.__component_init = true;
        ensureCustomElementRegistered(el.tagName);
        const componentState = runtime.reactive({
          isConnected: false,
          isLoading: false,
          hasError: false,
          errorMessage: "",
          templateContent: "",
          meta: {}
        });
        const ctx = componentState;
        ctx.element = el;
        el[COMPONENT_CONTEXT_KEY] = ctx;
        let tabObj = null;
        const isTabOutlet = el.tagName.toLowerCase() === "tab-content";
        if (isTabOutlet) {
          const dataStack = getDataStack(el);
          for (const scope of dataStack) {
            if (scope && typeof scope === "object" && "tab" in scope) {
              const t = scope.tab;
              if (t && typeof t === "object") {
                tabObj = t;
                if (tabObj.linkedContent !== componentState) {
                  tabObj.linkedContent = componentState;
                }
              }
              break;
            }
          }
        }
        const scopeCleanup = addScopeToNode(el, ctx);
        let __lastPath;
        let __loadSeq = 0;
        const [, effectCleanup] = runtime.elementBoundEffect(el, () => {
          let config;
          const evaluated = runtime.evaluate(el, value);
          if (typeof evaluated === "object" && evaluated !== null) {
            config = evaluated;
          } else if (typeof evaluated === "string") {
            try {
              config = JSON.parse(evaluated);
            } catch {
              config = { path: evaluated };
            }
          } else {
            return;
          }
          if (!config.path || config.path === "none" || config.path === "undefined" || config.path === "null")
            return;
          if (config.path === __lastPath)
            return;
          const previousPath = __lastPath;
          __lastPath = config.path;
          const currentSeq = ++__loadSeq;
          const load = async () => {
            componentState.isLoading = true;
            componentState.hasError = false;
            if (isTabOutlet && tabObj && typeof tabObj === "object") {
              if (tabObj.isLoading !== true) {
                tabObj.isLoading = true;
              }
              if (tabObj.linkedContent !== componentState) {
                tabObj.linkedContent = componentState;
              }
            }
            try {
              let html = "";
              let targetPath = config.path.trim();
              if (targetPath.startsWith("'") && targetPath.endsWith("'") || targetPath.startsWith('"') && targetPath.endsWith('"')) {
                targetPath = targetPath.slice(1, -1).trim();
              }
              if (targetPath.startsWith("<")) {
                html = targetPath;
              } else {
                /* @__PURE__ */ console.log("[Component load]:", targetPath, "tag:", el.tagName);
              }
              if (targetPath.startsWith("<")) {
              } else if (targetPath.startsWith("#")) {
                const rootNode = el.getRootNode();
                const template = (rootNode?.querySelector ? rootNode.querySelector(targetPath) : null) || document.querySelector(targetPath);
                if (!template)
                  throw new Error(`Template ${targetPath} not found`);
                html = template.innerHTML;
              } else {
                const result = await cacheEngine.fetchWithCache(targetPath, {
                  storage: "session",
                  responseType: "text",
                  onUpdate: (fresh) => {
                    if (currentSeq !== __loadSeq)
                      return;
                    if (typeof fresh === "string" && fresh !== componentState.templateContent) {
                      componentState.templateContent = fresh;
                      const extracted2 = extractResourceMetadata(fresh, targetPath, runtime);
                      componentState.meta = extracted2;
                      if (tabObj && extracted2) {
                        tabObj.meta = { ...tabObj.meta || {}, ...extracted2 };
                      }
                    }
                  }
                });
                html = typeof result === "string" ? result : String(result);
              }
              if (currentSeq !== __loadSeq)
                return;
              const rawText = html;
              const isMarkdown = targetPath.endsWith(".md") || targetPath.endsWith(".markdown");
              if (isMarkdown) {
                const fmMatch = rawText.match(/^---\r?\n([\s\S]*?)\r?\n---/);
                let cleanMd = rawText;
                if (fmMatch) {
                  cleanMd = rawText.slice(fmMatch[0].length).trim();
                }
                const escapedMd = cleanMd.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
                html = `<div style="padding: 1.5rem; max-width: 64rem; margin-inline: auto;"><article data-markdown>${escapedMd}</article></div>`;
              } else if (rawText.includes("<!DOCTYPE") || rawText.includes("data-init") && el.tagName.toLowerCase() !== "html") {
                throw new Error(`Invalid component fragment returned for "${targetPath}": received full HTML shell.`);
              } else if (!rawText.includes("<html") && !rawText.includes("<body")) {
                html = rawText.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "").trim();
              }
              if (runtime.isDevMode) {
                /* @__PURE__ */ console.log(`[Component] Template loaded for <${el.tagName}>, length: ${html.length}`);
              }
              componentState.templateContent = html;
              const extracted = extractResourceMetadata(rawText, config.path, runtime);
              componentState.meta = extracted;
              if (tabObj && extracted && (extracted.title || extracted.icon)) {
                tabObj.meta = { ...tabObj.meta || {}, ...extracted };
              }
              const isPathChange = previousPath !== void 0 && previousPath !== targetPath;
              if (isPathChange) {
                const targetRoot = config.shadowrootmode ? el.shadowRoot : el;
                if (targetRoot)
                  clearComponentRoot(targetRoot);
              }
              const isCancelled = () => currentSeq !== __loadSeq || !el.isConnected || !el.__component_init;
              if (isCancelled())
                return;
              if (config.shadowrootmode) {
                if (!el.shadowRoot)
                  el.attachShadow({ mode: config.shadowrootmode });
                const shadow = el.shadowRoot;
                const scopeExpr = el.getAttribute("data-scope");
                let shadowScope;
                if (scopeExpr && scopeExpr.trim()) {
                  const declared = runtime.evaluate(el, scopeExpr);
                  const declaredObj = declared && typeof declared === "object" ? declared : {};
                  shadowScope = Object.assign(/* @__PURE__ */ Object.create(null), ctx, declaredObj);
                } else {
                  shadowScope = createInheritedShadowScope(el, ctx);
                }
                shadow[DATA_STACK_KEY] = [shadowScope];
                shadow[HYDRATING_KEY] = true;
                try {
                  if (isPathChange) {
                    shadow.innerHTML = html;
                  } else {
                    runtime.morphDOM(shadow, html);
                  }
                  stylesheet.adoptElementSubtree(shadow);
                  const completed = await hydrateChildrenCooperative(shadow, runtime, isCancelled);
                  if (!completed)
                    return;
                  executeComponentScripts(shadow);
                } finally {
                  delete shadow[HYDRATING_KEY];
                }
              } else {
                el[HYDRATING_KEY] = true;
                try {
                  if (isPathChange) {
                    el.innerHTML = html;
                  } else {
                    runtime.morphDOM(el, html);
                  }
                  stylesheet.adoptElementSubtree(el);
                  const completed = await hydrateChildrenCooperative(el, runtime, isCancelled);
                  if (!completed)
                    return;
                  executeComponentScripts(el);
                  el.setAttribute("data-nx-cmp-done", "true");
                } finally {
                  delete el[HYDRATING_KEY];
                }
              }
              const focusable = (config.shadowrootmode ? el.shadowRoot : el)?.querySelector("[autofocus], [data-autofocus]");
              if (focusable instanceof HTMLElement) {
                focusable.focus();
              }
            } catch (e) {
              componentState.hasError = true;
              componentState.errorMessage = errMsg(e);
              initError("component", componentState.errorMessage, el, value);
              if (config.fallback) {
                const fb = runtime.evaluate(el, config.fallback);
                runtime.morphDOM(el, String(fb));
              }
            } finally {
              if (currentSeq === __loadSeq) {
                componentState.isLoading = false;
                if (isTabOutlet && tabObj && typeof tabObj === "object") {
                  if (tabObj.isLoading !== false) {
                    tabObj.isLoading = false;
                  }
                  if (componentState.meta?.title && (!tabObj.meta || !tabObj.meta.title)) {
                    tabObj.meta = Object.assign(tabObj.meta || {}, { title: componentState.meta.title });
                  }
                  if (componentState.meta?.icon && (!tabObj.meta || !tabObj.meta.icon)) {
                    tabObj.meta = Object.assign(tabObj.meta || {}, { icon: componentState.meta.icon });
                  }
                }
              }
            }
          };
          load();
        });
        return () => {
          __loadSeq++;
          delete el[HYDRATING_KEY];
          if (el.shadowRoot) {
            delete el.shadowRoot[HYDRATING_KEY];
            clearComponentRoot(el.shadowRoot);
          }
          effectCleanup?.();
          scopeCleanup?.();
          teardownSubtree(el, false);
          delete el.__component_init;
          if (el instanceof BaseComponent) {
            el.disconnectedCallback();
          }
        };
      } catch (e) {
        initError(
          "component",
          `Failed to init component: ${errMsg(e)}`,
          el,
          value
        );
      }
    }
  };
  var component_default = componentModule;

  // ux/src/modules/attributes/computed.ts
  var computed_exports = {};
  __export(computed_exports, {
    default: () => computed_default
  });
  var attrComputedStateMap = /* @__PURE__ */ new WeakMap();
  var computedModule = {
    name: "computed",
    attribute: "computed",
    metadata: { after: ["signal"] },
    handle: (el, value, runtime, parsedAttr) => {
      const computedCleanup = [];
      const isGlobal = el.hasAttribute("data-computed_global") || !!parsedAttr?.modifiers?.includes("global");
      const propArg = parsedAttr?.argument;
      if (!propArg && el.hasAttribute("data-computed")) {
        const { ghostKeys } = parseGhostKeys(value);
        const initialGhostState = {};
        ghostKeys.forEach((key) => initialGhostState[key] = void 0);
        const stateRef = unifiedRef(initialGhostState);
        const scopeProxy = createScopeProxy(stateRef);
        const addCleanup = addScopeToNode(el, scopeProxy);
        computedCleanup.push(addCleanup);
        let activeWatchers = [];
        computedCleanup.push(() => {
          activeWatchers.forEach((stop2) => stop2());
          activeWatchers = [];
        });
        const effectCleanup = runtime.bind(el, value || "{}", (computedDefs) => {
          activeWatchers.forEach((stop2) => stop2());
          activeWatchers = [];
          if (typeof computedDefs === "object" && computedDefs !== null) {
            Object.entries(computedDefs).forEach(([propName, getter]) => {
              if (typeof getter !== "function")
                return;
              const computedVal = unifiedComputed(() => {
                try {
                  return getter();
                } catch (e) {
                  if (runtime.isDevMode)
                    runtime.warn(`[Computed Error] Failed to evaluate getter for "${propName}":`, e);
                  return null;
                }
              }, propName);
              const stop2 = runtime.watch(computedVal, (val) => {
                stateRef.value[propName] = val;
              }, { immediate: true });
              activeWatchers.push(stop2);
            });
          }
        });
        if (effectCleanup)
          computedCleanup.push(effectCleanup);
      }
      if (propArg) {
        let stateObj = attrComputedStateMap.get(el);
        if (!isGlobal && !stateObj) {
          const scopeId = el.id || `computed_${Math.random().toString(36).slice(2)}`;
          const attrStateRef = unifiedRef({}, `computed_${scopeId}`);
          const scopeProxy = new Proxy({}, {
            has(_, key) {
              return Reflect.has(attrStateRef.value, key);
            },
            get(_, key) {
              return Reflect.get(attrStateRef.value, key);
            },
            set(_, key, val) {
              return Reflect.set(attrStateRef.value, key, val);
            },
            ownKeys() {
              return Reflect.ownKeys(attrStateRef.value);
            },
            getOwnPropertyDescriptor(_, key) {
              return Reflect.getOwnPropertyDescriptor(attrStateRef.value, key);
            }
          });
          stateObj = attrStateRef.value;
          attrComputedStateMap.set(el, stateObj);
          const addCleanup = addScopeToNode(el, scopeProxy);
          computedCleanup.push(addCleanup);
        }
        const expression = value;
        const computedVal = runtime.computed(() => {
          try {
            return runtime.evaluate(el, expression);
          } catch (e) {
            if (runtime.isDevMode)
              runtime.warn(`[Computed Error] Failed to evaluate expression for "${propArg}":`, e);
            return null;
          }
        });
        if (isGlobal || !stateObj) {
          const stop2 = runtime.watch(computedVal, (val) => {
            runtime.setGlobalSignal(propArg, val);
          }, { immediate: true });
          computedCleanup.push(stop2);
        } else {
          const targetState = stateObj;
          const stop2 = runtime.watch(computedVal, (val) => {
            targetState[propArg] = val;
          }, { immediate: true });
          computedCleanup.push(stop2);
        }
      }
      return () => {
        computedCleanup.forEach((c) => c());
      };
    }
  };
  var computed_default = computedModule;

  // ux/src/modules/attributes/debug.ts
  var debug_exports = {};
  __export(debug_exports, {
    default: () => debug_default
  });
  var debugModule = {
    name: "debug",
    attribute: "debug",
    handle: (el, value, runtime) => {
      const stack = getDataStack(el);
      console.group(`[Nexus Debug] Element:`, el);
      /* @__PURE__ */ console.log("Value:", value);
      /* @__PURE__ */ console.log("Data Stack:", stack);
      /* @__PURE__ */ console.log("Global Signals:", runtime.globalSignals());
      console.groupEnd();
      if (value) {
        try {
          const result = runtime.evaluate(el, value);
          /* @__PURE__ */ console.log(`[Nexus Debug] Expression "${value}" result:`, result);
        } catch (e) {
          console.error(`[Nexus Debug] Evaluation failed:`, e);
        }
      }
    }
  };
  var debug_default = debugModule;

  // ux/src/modules/attributes/drag.ts
  var drag_exports2 = {};
  __export(drag_exports2, {
    CONTAINER_SELECTOR: () => CONTAINER_SELECTOR,
    DragReorderEngine: () => DragReorderEngine,
    Draggable: () => Draggable,
    buildReorderContext: () => buildReorderContext,
    default: () => drag_default2,
    dragAttribute: () => dragAttribute,
    dragHandleAttribute: () => dragHandleAttribute,
    dragItemAttribute: () => dragItemAttribute,
    dragNoDragAttribute: () => dragNoDragAttribute,
    ensureDragStyles: () => ensureDragStyles,
    getClosestContainer: () => getClosestContainer,
    isContainerElement: () => isContainerElement
  });
  init_debug();

  // ux/src/engine/animation.ts
  async function flip(targets, changeCallback, options = {}) {
    const { duration = 300, easing = "ease-out" } = options;
    let targetArray = [];
    if (typeof targets === "string") {
      targetArray = Array.from(document.querySelectorAll(targets));
    } else if (targets instanceof Element) {
      targetArray = [targets];
    } else if (targets && (Array.isArray(targets) || typeof targets[Symbol.iterator] === "function")) {
      targetArray = Array.from(targets);
    }
    const initialRects = /* @__PURE__ */ new Map();
    targetArray.forEach((el) => {
      if (el && typeof el.getBoundingClientRect === "function") {
        initialRects.set(el, el.getBoundingClientRect());
      }
    });
    await changeCallback();
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    targetArray.forEach((el) => {
      const initialRect = initialRects.get(el);
      if (!initialRect || !el || typeof el.getBoundingClientRect !== "function")
        return;
      const finalRect = el.getBoundingClientRect();
      const dx = initialRect.left - finalRect.left;
      const dy = initialRect.top - finalRect.top;
      if (dx !== 0 || dy !== 0) {
        if (typeof el.animate === "function") {
          el.animate([
            { transform: `translate3d(${dx}px, ${dy}px, 0)` },
            { transform: "translate3d(0, 0, 0)" }
          ], {
            duration,
            easing
          });
        } else {
          el.style.transition = "none";
          el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
          el.offsetWidth;
          el.style.transition = `transform ${duration}ms ${easing}`;
          el.style.transform = "translate3d(0, 0, 0)";
          el.addEventListener(
            "transitionend",
            () => {
              el.style.transition = "";
              el.style.transform = "";
            },
            { once: true }
          );
        }
      }
    });
  }

  // ux/src/modules/attributes/drag.ts
  init_consts();

  // ux/src/modules/sprites/drag.ts
  var drag_exports = {};
  __export(drag_exports, {
    $drag: () => $drag,
    default: () => drag_default,
    dragSprite: () => dragSprite,
    dragState: () => dragState
  });
  var dragState = reactive({
    isDragging: false,
    activeItem: null,
    sourceList: "",
    targetList: "",
    fromIndex: -1,
    toIndex: -1
  });
  var $drag = {
    get isDragging() {
      return dragState.isDragging;
    },
    get activeItem() {
      return dragState.activeItem;
    },
    get sourceList() {
      return dragState.sourceList;
    },
    get targetList() {
      return dragState.targetList;
    },
    get fromIndex() {
      return dragState.fromIndex;
    },
    get toIndex() {
      return dragState.toIndex;
    },
    /** Programmatic in-place list reordering */
    move(list, fromIndex, toIndex) {
      if (!Array.isArray(list) || fromIndex < 0 || fromIndex >= list.length || toIndex < 0 || toIndex >= list.length) {
        return list;
      }
      const [item] = list.splice(fromIndex, 1);
      list.splice(toIndex, 0, item);
      return list;
    },
    /** Programmatic cross-list transfer */
    transfer(fromList, toList, fromIndex, toIndex) {
      if (!Array.isArray(fromList) || !Array.isArray(toList) || fromIndex < 0 || fromIndex >= fromList.length) {
        return false;
      }
      const [item] = fromList.splice(fromIndex, 1);
      const dest = typeof toIndex === "number" && toIndex >= 0 ? toIndex : toList.length;
      toList.splice(dest, 0, item);
      return true;
    },
    /** Abort active drag */
    cancel() {
      dragState.isDragging = false;
      dragState.activeItem = null;
      dragState.sourceList = "";
      dragState.targetList = "";
      dragState.fromIndex = -1;
      dragState.toIndex = -1;
    }
  };
  var dragSprite = {
    name: "drag",
    key: "$drag",
    sprites: (_runtime) => $drag
  };
  var drag_default = dragSprite;

  // ux/src/engine/utils/styles.ts
  function minifyCSS2(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").replace(/\s*([{:;,>+~])\s*/g, "$1").replace(/;}/g, "}").trim();
  }
  function ensureAdoptedStylesheet(css, ref2, root) {
    if (typeof CSSStyleSheet === "undefined")
      return void 0;
    if (!ref2.sheet) {
      ref2.sheet = new CSSStyleSheet();
      ref2.sheet.replaceSync(minifyCSS2(css));
    }
    const sheet = ref2.sheet;
    const targetRoot = root && "adoptedStyleSheets" in root ? root : null;
    if (targetRoot) {
      if (!targetRoot.adoptedStyleSheets.includes(sheet)) {
        targetRoot.adoptedStyleSheets = [...targetRoot.adoptedStyleSheets, sheet];
      }
    }
    if (typeof document !== "undefined" && "adoptedStyleSheets" in document) {
      if (!document.adoptedStyleSheets.includes(sheet)) {
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      }
    }
    return sheet;
  }

  // ux/src/modules/attributes/drag.ts
  var DRAG_CSS = `[data-drag-item],[data-drag]:not([data-drag*="{"]):not([data-drag*="="]):not([data-drag-container]){user-select:none;-webkit-user-select:none;touch-action:none}[data-drag-item]:not([data-drag-handle]),[data-drag]:not([data-drag-handle]):not([data-drag*="{"]):not([data-drag*="="]):not([data-drag-container]){cursor:grab}[data-drag-item]:not([data-drag-handle]):active,[data-drag]:not([data-drag-handle]):not([data-drag*="{"]):not([data-drag*="="]):not([data-drag-container]):active{cursor:grabbing}[data-drag-handle],.handle{cursor:grab;touch-action:none}[data-drag-handle]:active,.handle:active{cursor:grabbing}[data-drag-nodrag]{cursor:default !important;touch-action:auto !important;pointer-events:auto !important}.draggable-drag,.drag-active{opacity:1 !important;box-shadow:0 25px 50px -12px rgba(0,0,0,0.35) !important;transform:scale(1.03) !important;cursor:grabbing !important;z-index:9999 !important;pointer-events:none !important}.draggable-ghost,.drag-ghost{opacity:0.4 !important;pointer-events:none !important;border:2px dashed color-mix(in srgb,currentColor 25%,transparent) !important;background-color:color-mix(in srgb,currentColor 10%,transparent) !important}.draggable-chosen,.drag-chosen{cursor:grabbing !important;opacity:0.85}.draggable-selected,[data-drag-item].selected{outline:2px solid var(--color-primary,#3b82f6) !important;outline-offset:2px !important}.draggable-swap-highlight{outline:2px dashed var(--color-warning,#f59e0b) !important;outline-offset:2px !important;transition:outline 0.15s ease !important}`;
  var dragSheetRef = { sheet: null };
  function ensureDragStyles(root) {
    ensureAdoptedStylesheet(DRAG_CSS, dragSheetRef, root);
  }
  if (typeof document !== "undefined") {
    ensureDragStyles();
  }
  var CONTAINER_SELECTOR = "[data-drag], [data-drag-container], [data-teleport_drop], [data-teleport\\:drop]";
  function isContainerElement(el) {
    if (!el)
      return false;
    if (el.hasAttribute("data-drag-item"))
      return false;
    if (el.hasAttribute("data-drag-container") || el.hasAttribute("data-teleport_drop")) {
      return true;
    }
    if (el.hasAttribute("data-drag")) {
      const val = el.getAttribute("data-drag");
      if (val && (val.includes("{") || val.includes(".") || val.trim().length > 0)) {
        return true;
      }
      return !!el.__draggable;
    }
    return false;
  }
  function getClosestContainer(el) {
    let curr = el;
    while (curr) {
      if (isContainerElement(curr))
        return curr;
      curr = curr.parentElement;
    }
    return null;
  }
  function getScrollParent(el) {
    let current = el;
    while (current) {
      const style = getComputedStyle(current);
      const overflowY = style.overflowY;
      const overflowX = style.overflowX;
      const isScrollableY = overflowY === "auto" || overflowY === "scroll";
      const isScrollableX = overflowX === "auto" || overflowX === "scroll";
      if (isScrollableY || isScrollableX) {
        return current;
      }
      current = current.parentElement;
    }
    return document.documentElement;
  }
  function getBoundItemFromElement(el, runtime) {
    if (!el)
      return null;
    if (runtime) {
      try {
        const itm = runtime.evaluate(el, "item");
        if (itm && typeof itm === "object")
          return itm;
        const tab = runtime.evaluate(el, "tab");
        if (tab && typeof tab === "object")
          return tab;
      } catch {
      }
    }
    const stack = getDataStack(el);
    for (const s of stack) {
      if (s && typeof s === "object") {
        if ("item" in s && s.item)
          return s.item;
        if ("tab" in s && s.tab)
          return s.tab;
        for (const key of Object.keys(s)) {
          if (key !== "index" && s[key] && typeof s[key] === "object") {
            return s[key];
          }
        }
      }
    }
    return null;
  }
  function matchesItemIdentity(a, b) {
    if (!a || !b)
      return false;
    if (a === b)
      return true;
    if (typeof a !== "object" || typeof b !== "object")
      return false;
    const idA = a.id ?? a.href ?? a.key ?? a.path ?? a.name;
    const idB = b.id ?? b.href ?? b.key ?? b.path ?? b.name;
    return idA !== void 0 && idB !== void 0 && idA === idB;
  }
  var Draggable = class _Draggable {
    static active = null;
    static ghost = null;
    static clone = null;
    el;
    options;
    _pointerDownBound;
    _pointerMoveBound;
    _pointerUpBound;
    dragEl = null;
    parentEl = null;
    nextEl = null;
    lastTarget = null;
    lastDirection = 0;
    _swapHighlightTarget = null;
    tapEvt = null;
    dragStarted = false;
    multiDragElements = [];
    originalIndices = /* @__PURE__ */ new Map();
    scrollParent = null;
    _lastActiveItemScope = null;
    _lastSourceItemScope = null;
    _dockedContainer = null;
    scrollParentBounds = null;
    _runtime;
    constructor(el, options, runtime) {
      this.el = el;
      this._runtime = runtime;
      this.options = {
        animation: 150,
        ghostClass: "draggable-ghost",
        dragClass: "draggable-drag",
        chosenClass: "draggable-chosen",
        selectedClass: "draggable-selected",
        swapClass: "draggable-swap-highlight",
        fallbackOnBody: true,
        swapThreshold: 1,
        invertedSwapThreshold: 1,
        invertSwap: false,
        draggable: '[data-drag-item], [data-drag]:not([data-drag*="{"]):not([data-drag*="="]):not([data-drag-container])',
        sort: true,
        ...options
      };
      this._pointerDownBound = this._onPointerDown.bind(this);
      this._pointerMoveBound = this._onPointerMove.bind(this);
      this._pointerUpBound = this._onPointerUp.bind(this);
      if (this.options.handle) {
        const handles = this.el.querySelectorAll(this.options.handle);
        for (let i = 0; i < handles.length; i++) {
          if (!handles[i].style.touchAction)
            handles[i].style.touchAction = "none";
        }
      }
      this.el.addEventListener("pointerdown", this._pointerDownBound);
    }
    destroy() {
      this.el.removeEventListener("pointerdown", this._pointerDownBound);
      this._cleanupDragListeners();
    }
    _onPointerDown(e) {
      if (e.button !== 0)
        return;
      if (_Draggable.active)
        return;
      const target = e.target;
      const dragEl = target.closest(this.options.draggable);
      if (!dragEl || !this.el.contains(dragEl))
        return;
      const closestDraggableContainer = getClosestContainer(dragEl);
      if (closestDraggableContainer !== this.el) {
        return;
      }
      if (dragEl.getAttribute("draggable") === "false") {
        return;
      }
      if (target.closest("[data-drag-nodrag]")) {
        return;
      }
      const itemHasHandle = dragEl.querySelector("[data-drag-handle]");
      if (this.options.handle) {
        if (!target.closest(this.options.handle))
          return;
      } else if (itemHasHandle) {
        if (!target.closest("[data-drag-handle]"))
          return;
      }
      if (this.options.filter) {
        if (target.closest(this.options.filter)) {
          return;
        }
      }
      const targetTag = target.tagName.toUpperCase();
      if (["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(targetTag)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      this.dragEl = dragEl;
      this.tapEvt = e;
      this.dragStarted = false;
      this.dragEl.classList.add(this.options.chosenClass);
      document.addEventListener("pointermove", this._pointerMoveBound);
      document.addEventListener("pointerup", this._pointerUpBound);
      document.addEventListener("pointercancel", this._pointerUpBound);
    }
    _onPointerMove(e) {
      if (!this.tapEvt || !this.dragEl)
        return;
      const dx = e.clientX - this.tapEvt.clientX;
      const dy = e.clientY - this.tapEvt.clientY;
      if (!this.dragStarted) {
        const threshold = e.pointerType === "touch" ? 8 : 3;
        if (Math.sqrt(dx * dx + dy * dy) > threshold) {
          this._startDrag(e);
        }
        return;
      }
      if (_Draggable.ghost) {
        _Draggable.ghost.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      }
      this._maybeAutoScroll(e.clientX, e.clientY);
      this._onDragOver(e);
    }
    _startDrag(e) {
      this.dragStarted = true;
      _Draggable.active = this;
      this.parentEl = this.dragEl.parentElement;
      this.nextEl = this.dragEl.nextElementSibling;
      if (this.parentEl) {
        const stack = getDataStack(this.parentEl);
        this._lastSourceItemScope = stack.find((s) => s && "item" in s && s.item && typeof s.item === "object");
      }
      this.originalIndices.clear();
      let draggableIdx = 0;
      Array.from(this.el.children).forEach((child) => {
        if (child.matches(this.options.draggable) && child.getAttribute("draggable") !== "false" && !child[IS_TEMPLATE_KEY]) {
          child.draggableIndex = draggableIdx;
          this.originalIndices.set(child, draggableIdx);
          draggableIdx++;
        }
      });
      dragState.isDragging = true;
      dragState.activeItem = getBoundItemFromElement(this.dragEl, this._runtime);
      dragState.sourceList = this.el.__dragListExpr || "";
      dragState.targetList = this.el.__dragListExpr || "";
      const startIdx = this.originalIndices.get(this.dragEl) ?? -1;
      dragState.fromIndex = startIdx;
      dragState.toIndex = startIdx;
      if (this.options.multiDrag) {
        if (this.dragEl.classList.contains(this.options.selectedClass)) {
          this.multiDragElements = Array.from(this.el.children).filter(
            (c) => c.matches(this.options.draggable) && c.classList.contains(this.options.selectedClass)
          );
        } else {
          Array.from(this.el.children).forEach((c) => {
            const stack = getDataStack(c);
            const scope = stack.find((s) => s && "item" in s && s.item && typeof s.item === "object");
            if (scope && scope.item) {
              scope.item.selected = c === this.dragEl;
            }
          });
          this.multiDragElements = [this.dragEl];
        }
      }
      const pull = typeof this.options.group === "object" && this.options.group.pull === "clone";
      if (pull) {
        _Draggable.clone = this.dragEl.cloneNode(true);
        this.dragEl.parentNode.insertBefore(_Draggable.clone, this.dragEl);
      }
      const rect = this.dragEl.getBoundingClientRect();
      _Draggable.ghost = this.dragEl.cloneNode(true);
      _Draggable.ghost.style.position = "fixed";
      _Draggable.ghost.style.top = `${rect.top}px`;
      _Draggable.ghost.style.left = `${rect.left}px`;
      _Draggable.ghost.style.width = `${rect.width}px`;
      _Draggable.ghost.style.height = `${rect.height}px`;
      _Draggable.ghost.style.maskImage = "linear-gradient(to bottom right, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0) 100%)";
      _Draggable.ghost.style.webkitMaskImage = "linear-gradient(to bottom right, rgba(0,0,0,0.6) 0%, rgba(0,0,0,0) 100%)";
      _Draggable.ghost.style.pointerEvents = "none";
      _Draggable.ghost.style.zIndex = "100000";
      _Draggable.ghost.classList.add(this.options.ghostClass);
      const originalMarker = this.dragEl[MARKER_KEY];
      if (originalMarker)
        _Draggable.ghost[MARKER_KEY] = originalMarker;
      const originalStack = getDataStack(this.dragEl);
      if (originalStack.length)
        _Draggable.ghost[DATA_STACK_KEY] = originalStack;
      document.body.appendChild(_Draggable.ghost);
      this.dragEl.classList.add(this.options.chosenClass);
      this.dragEl.classList.add(this.options.dragClass);
      if (this.options.multiDrag && this.multiDragElements.length > 0) {
        this.multiDragElements.forEach((el) => {
          if (el !== this.dragEl) {
            el.style.display = "none";
          }
        });
      }
      this.scrollParent = getScrollParent(this.el);
      this.scrollParentBounds = this.scrollParent.getBoundingClientRect();
      if (this.options.onStart) {
        this.options.onStart({
          item: this.dragEl,
          oldIndex: this.originalIndices.get(this.dragEl),
          originalEvent: e
        });
      }
    }
    _onDragOver(e) {
      if (!this.dragEl)
        return;
      if (this.parentEl && this._lastSourceItemScope && this._lastSourceItemScope.item) {
        if (this.dragEl.parentElement !== this.parentEl) {
          this._lastSourceItemScope.item.isDraggedOut = true;
        } else {
          const rect = this.parentEl.getBoundingClientRect();
          const isOutside = e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
          this._lastSourceItemScope.item.isDraggedOut = isOutside;
        }
      }
      const target = this._findTargetUnderCursor(e.clientX, e.clientY);
      if (!target || target === this.dragEl) {
        this._clearDragOverState();
        return;
      }
      if (this.dragEl.contains(target)) {
        this._clearDragOverState();
        return;
      }
      const targetParent = isContainerElement(target) ? target : getClosestContainer(target);
      if (!targetParent) {
        this._clearDragOverState();
        return;
      }
      let targetDraggable = null;
      const reorderEngine = targetParent.__draggable;
      if (reorderEngine && reorderEngine.draggable) {
        targetDraggable = reorderEngine.draggable;
      }
      const isSameContainer = targetParent === this.el;
      if (!isSameContainer) {
        if (!targetDraggable || !this._canPullPut(targetDraggable)) {
          this._clearDocked();
          this._clearDragOverState();
          return;
        }
      }
      dragState.targetList = targetParent.__dragListExpr || "";
      this._updateDragOverState(targetParent, e);
      if (isContainerElement(target)) {
        if (this.dragEl.parentElement !== target) {
          const srcBefore = this._captureRects(this.dragEl.parentElement);
          const destBefore = this._captureRects(target);
          target.appendChild(this.dragEl);
          this._animateShift(this.dragEl.parentElement, srcBefore);
          this._animateShift(target, destBefore);
        }
        this._updateDocked();
        return;
      }
      const targetRect = target.getBoundingClientRect();
      const dragRect = this.dragEl.getBoundingClientRect();
      const vertical = this._detectDirection(targetParent) === "vertical";
      const differentLevel = this.dragEl.parentNode !== targetParent;
      const differentRowCol = !this._dragElInRowColumn(dragRect, targetRect, vertical);
      const direction = this._getSwapDirection(
        e,
        targetRect,
        vertical,
        differentRowCol ? 1 : this.options.swapThreshold,
        this.options.invertedSwapThreshold,
        differentLevel || !differentRowCol && !!this.options.invertSwap
      );
      if (this.options.swap) {
        if (direction !== 0 && target !== this.dragEl) {
          this._setSwapHighlight(target);
        } else if (target === this.dragEl) {
          this._clearSwapHighlight();
        }
        this._updateDocked();
        return;
      }
      if (direction !== 0) {
        let sibling = null;
        let dragIndex = Array.from(this.dragEl.parentElement.children).indexOf(this.dragEl);
        if (dragIndex !== -1) {
          do {
            dragIndex -= direction;
            sibling = this.dragEl.parentElement.children[dragIndex];
          } while (sibling && (getComputedStyle(sibling).display === "none" || sibling === _Draggable.ghost));
        }
        if (sibling === target) {
          return;
        }
        this.lastTarget = target;
        this.lastDirection = direction;
        const srcBefore = this._captureRects(this.dragEl.parentElement);
        const destBefore = isSameContainer ? srcBefore : this._captureRects(targetParent);
        const nextSibling = target.nextElementSibling;
        const after = direction === 1;
        if (after && !nextSibling) {
          targetParent.appendChild(this.dragEl);
        } else {
          targetParent.insertBefore(this.dragEl, after ? nextSibling : target);
        }
        this._animateShift(this.dragEl.parentElement, srcBefore);
        if (!isSameContainer) {
          this._animateShift(targetParent, destBefore);
        }
        this._updateDocked();
      }
    }
    _onPointerUp(e) {
      this._cleanupDragListeners();
      const swapTarget = this._swapHighlightTarget;
      this._clearSwapHighlight();
      if (this.dragEl) {
        this.dragEl.classList.remove(this.options.chosenClass);
        if (this.dragStarted) {
          this.dragEl.classList.remove(this.options.dragClass);
          if (this.options.multiDrag && this.multiDragElements.length > 0) {
            this.multiDragElements.forEach((el) => {
              el.style.display = "";
            });
          }
          if (this.dragEl)
            this.dragEl.style.display = "";
          if (_Draggable.clone) {
            _Draggable.clone.parentNode?.removeChild(_Draggable.clone);
            _Draggable.clone = null;
          }
          if (_Draggable.ghost) {
            _Draggable.ghost.parentNode?.removeChild(_Draggable.ghost);
            _Draggable.ghost = null;
          }
          const oldIndex = this.originalIndices.get(this.dragEl);
          if (this.options.swap) {
            if (swapTarget && swapTarget !== this.dragEl) {
              const targetIndex = this.originalIndices.get(swapTarget);
              const srcContainer = this.dragEl.parentElement;
              const destContainer = swapTarget.parentElement;
              const isSame = srcContainer === destContainer;
              const srcBefore = this._captureRects(srcContainer);
              const destBefore = isSame ? srcBefore : this._captureRects(destContainer);
              this._swapNodes(this.dragEl, swapTarget);
              this._animateShift(srcContainer, srcBefore);
              if (!isSame) {
                this._animateShift(destContainer, destBefore);
              }
              if (this.options.onEnd) {
                this.options.onEnd({
                  item: this.dragEl,
                  from: this.parentEl,
                  to: destContainer,
                  oldIndex,
                  newIndex: targetIndex,
                  originalEvent: e,
                  items: [],
                  oldIndicies: [],
                  swapItem: swapTarget
                });
              }
            } else {
              if (this.options.onEnd) {
                this.options.onEnd({
                  item: this.dragEl,
                  from: this.parentEl,
                  to: this.dragEl.parentElement,
                  oldIndex,
                  newIndex: oldIndex,
                  originalEvent: e,
                  items: [],
                  oldIndicies: []
                });
              }
            }
          } else {
            let finalIndex = 0;
            const children = Array.from(this.dragEl.parentElement.children);
            for (let i = 0; i < children.length; i++) {
              const child = children[i];
              if (child === this.dragEl)
                break;
              if (child.classList.contains(this.options.selectedClass))
                continue;
              if (child.nodeName.toUpperCase() === "TEMPLATE")
                continue;
              if (child[IS_TEMPLATE_KEY])
                continue;
              if (child.getAttribute("draggable") === "false")
                continue;
              if (child.matches(this.options.draggable)) {
                finalIndex++;
              }
            }
            if (this.options.onEnd) {
              this.options.onEnd({
                item: this.dragEl,
                from: this.parentEl,
                to: this.dragEl.parentElement,
                oldIndex,
                newIndex: finalIndex,
                originalEvent: e,
                items: [...this.multiDragElements],
                oldIndicies: this.multiDragElements.map((el) => ({
                  multiDragElement: el,
                  index: this.originalIndices.get(el) ?? -1
                }))
              });
            }
          }
          if (this.options.multiDrag) {
            this.multiDragElements = [];
          }
        } else {
          if (this.options.multiDrag) {
            const stack = getDataStack(this.dragEl);
            const scope = stack.find((s) => s && "item" in s && s.item && typeof s.item === "object");
            if (scope && scope.item) {
              scope.item.selected = !scope.item.selected;
            }
          }
        }
      }
      this._clearDragOverState();
      if (this._lastSourceItemScope && this._lastSourceItemScope.item) {
        this._lastSourceItemScope.item.isDraggedOut = false;
        this._lastSourceItemScope = null;
      }
      this._clearDocked();
      dragState.isDragging = false;
      dragState.activeItem = null;
      dragState.sourceList = "";
      dragState.targetList = "";
      dragState.fromIndex = -1;
      dragState.toIndex = -1;
      _Draggable.active = null;
      this.dragEl = null;
      this.tapEvt = null;
      this.dragStarted = false;
      this._clearDocked();
    }
    _cleanupDragListeners() {
      document.removeEventListener("pointermove", this._pointerMoveBound);
      document.removeEventListener("pointerup", this._pointerUpBound);
      document.removeEventListener("pointercancel", this._pointerUpBound);
    }
    _clearDocked() {
      if (this._dockedContainer) {
        this._dockedContainer.removeAttribute("data-dropzone-state");
        this._dockedContainer = null;
      }
    }
    _updateDocked() {
      if (!this.dragEl)
        return;
      const container = getClosestContainer(this.dragEl);
      if (container !== this._dockedContainer) {
        if (this._dockedContainer) {
          this._dockedContainer.removeAttribute("data-dropzone-state");
        }
        if (container) {
          container.setAttribute("data-dropzone-state", "docked");
        }
        this._dockedContainer = container;
      }
    }
    _clearDragOverState() {
      if (this._lastActiveItemScope && this._lastActiveItemScope.item) {
        this._lastActiveItemScope.item.isDragOver = false;
        this._lastActiveItemScope = null;
      }
      this._clearSwapHighlight();
    }
    _setSwapHighlight(target) {
      if (this._swapHighlightTarget && this._swapHighlightTarget !== target) {
        this._swapHighlightTarget.classList.remove(this.options.swapClass);
      }
      target.classList.add(this.options.swapClass);
      this._swapHighlightTarget = target;
    }
    _clearSwapHighlight() {
      if (this._swapHighlightTarget) {
        this._swapHighlightTarget.classList.remove(this.options.swapClass);
        this._swapHighlightTarget = null;
      }
    }
    _updateDragOverState(targetParent, e) {
      const stack = getDataStack(targetParent);
      const targetItemScope = stack.find((s) => s && "item" in s && s.item && typeof s.item === "object");
      if (this._lastActiveItemScope !== targetItemScope) {
        this._clearDragOverState();
        this._lastActiveItemScope = targetItemScope || null;
      }
      if (targetItemScope && targetItemScope.item) {
        const rect = targetParent.getBoundingClientRect();
        const isInside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
        targetItemScope.item.isDragOver = isInside;
      }
    }
    _findTargetUnderCursor(clientX, clientY) {
      const el = document.elementFromPoint(clientX, clientY);
      if (!el)
        return null;
      const container = getClosestContainer(el);
      if (!container || !container.__draggable)
        return null;
      const children = Array.from(container.children).filter(
        (c) => c.nodeName.toUpperCase() !== "TEMPLATE" && c !== this.dragEl && c !== _Draggable.ghost && c.style.display !== "none" && !c[IS_TEMPLATE_KEY] && !c.classList.contains("draggable-ghost")
      );
      if (children.length === 0)
        return container;
      let closest = null;
      let minDistance = Infinity;
      for (const child of children) {
        const rect = child.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const dx = clientX - centerX;
        const dy = clientY - centerY;
        const dist = dx * dx + dy * dy;
        if (dist < minDistance) {
          minDistance = dist;
          closest = child;
        }
      }
      return closest;
    }
    _detectDirection(container) {
      if (this.options.direction)
        return this.options.direction === "grid" ? "vertical" : this.options.direction;
      const style = getComputedStyle(container);
      if (style.display === "flex") {
        return style.flexDirection === "column" || style.flexDirection === "column-reverse" ? "vertical" : "horizontal";
      }
      if (style.display === "grid") {
        return style.gridTemplateColumns.split(" ").length <= 1 ? "vertical" : "horizontal";
      }
      const children = Array.from(container.children).filter((c) => c.nodeName.toUpperCase() !== "TEMPLATE");
      if (children.length >= 2) {
        const rect1 = children[0].getBoundingClientRect();
        const rect2 = children[1].getBoundingClientRect();
        return Math.abs(rect1.top - rect2.top) < 4 ? "horizontal" : "vertical";
      }
      return "vertical";
    }
    _dragElInRowColumn(dragRect, targetRect, vertical) {
      const dragElS1Opp = vertical ? dragRect.left : dragRect.top;
      const dragElS2Opp = vertical ? dragRect.right : dragRect.bottom;
      const dragElOppLength = vertical ? dragRect.width : dragRect.height;
      const targetS1Opp = vertical ? targetRect.left : targetRect.top;
      const targetS2Opp = vertical ? targetRect.right : targetRect.bottom;
      const targetOppLength = vertical ? targetRect.width : targetRect.height;
      const EPS = 1;
      return Math.abs(dragElS1Opp - targetS1Opp) < EPS || Math.abs(dragElS2Opp - targetS2Opp) < EPS || Math.abs(dragElS1Opp + dragElOppLength / 2 - (targetS1Opp + targetOppLength / 2)) < EPS;
    }
    _getSwapDirection(evt, targetRect, vertical, swapThreshold, invertedSwapThreshold, invertSwap) {
      const mouseOnAxis = vertical ? evt.clientY : evt.clientX;
      const targetLength = vertical ? targetRect.height : targetRect.width;
      const targetS1 = vertical ? targetRect.top : targetRect.left;
      const targetS2 = vertical ? targetRect.bottom : targetRect.right;
      if (invertSwap) {
        const margin2 = targetLength * invertedSwapThreshold / 2;
        if (mouseOnAxis < targetS1 + margin2 || mouseOnAxis > targetS2 - margin2) {
          return mouseOnAxis > targetS1 + targetLength / 2 ? 1 : -1;
        }
        return 0;
      }
      const margin = targetLength * (1 - swapThreshold) / 2;
      if (mouseOnAxis >= targetS1 + margin && mouseOnAxis <= targetS2 - margin) {
        return mouseOnAxis > targetS1 + targetLength / 2 ? 1 : -1;
      }
      return 0;
    }
    _swapNodes(n1, n2) {
      if (!n1 || !n2 || n1 === n2)
        return;
      const p1 = n1.parentNode;
      const p2 = n2.parentNode;
      if (!p1 || !p2)
        return;
      const tempMarker = document.createComment("swap-marker");
      p1.insertBefore(tempMarker, n1);
      p2.insertBefore(n1, n2);
      p1.insertBefore(n2, tempMarker);
      p1.removeChild(tempMarker);
    }
    _maybeAutoScroll(clientX, clientY) {
      if (!this.scrollParent || !this.scrollParentBounds)
        return;
      const { left, top, width, height } = this.scrollParentBounds;
      const edgeScrollThreshold = 40;
      const autoScrollSpeed = 15;
      const dl = clientX - left;
      const dr = left + width - clientX;
      const dt = clientY - top;
      const db = top + height - clientY;
      let dx = 0;
      let dy = 0;
      const canScrollLeft = this.scrollParent.scrollLeft > 0;
      const canScrollRight = this.scrollParent.scrollLeft < this.scrollParent.scrollWidth - this.scrollParent.clientWidth;
      const canScrollTop = this.scrollParent.scrollTop > 0;
      const canScrollBottom = this.scrollParent.scrollTop < this.scrollParent.scrollHeight - this.scrollParent.clientHeight;
      if (dl < edgeScrollThreshold && canScrollLeft) {
        dx = -autoScrollSpeed * (1 - dl / edgeScrollThreshold);
      } else if (dr < edgeScrollThreshold && canScrollRight) {
        dx = autoScrollSpeed * (1 - dr / edgeScrollThreshold);
      }
      if (dt < edgeScrollThreshold && canScrollTop) {
        dy = -autoScrollSpeed * (1 - dt / edgeScrollThreshold);
      } else if (db < edgeScrollThreshold && canScrollBottom) {
        dy = autoScrollSpeed * (1 - db / edgeScrollThreshold);
      }
      if (dx !== 0 || dy !== 0) {
        this.scrollParent.scrollBy({ left: dx, top: dy });
      }
    }
    _canPullPut(toDraggable) {
      const fromGroup = this.options.group;
      const toGroup = toDraggable.options.group;
      if (!fromGroup || !toGroup)
        return false;
      const fromName = typeof fromGroup === "object" ? fromGroup.name : fromGroup;
      const toName = typeof toGroup === "object" ? toGroup.name : toGroup;
      if (fromName && toName && fromName === toName) {
        const fromPull = typeof fromGroup === "object" && fromGroup.pull !== void 0 ? fromGroup.pull : true;
        const toPut = typeof toGroup === "object" && toGroup.put !== void 0 ? toGroup.put : true;
        return !!fromPull && !!toPut;
      }
      return false;
    }
    _captureRects(container) {
      const rects = /* @__PURE__ */ new Map();
      Array.from(container.children).forEach((child) => {
        if (child.nodeName.toUpperCase() !== "TEMPLATE") {
          rects.set(child, child.getBoundingClientRect());
        }
      });
      return rects;
    }
    _animateShift(container, beforeRects) {
      const animMs = this.options.animation || 150;
      Array.from(container.children).forEach((child) => {
        if (child.nodeName.toUpperCase() === "TEMPLATE" || child === this.dragEl)
          return;
        const beforeRect = beforeRects.get(child);
        if (!beforeRect)
          return;
        const afterRect = child.getBoundingClientRect();
        const dx = beforeRect.left - afterRect.left;
        const dy = beforeRect.top - afterRect.top;
        if (dx !== 0 || dy !== 0) {
          if (typeof child.animate === "function") {
            child.animate(
              [{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: "translate3d(0, 0, 0)" }],
              { duration: animMs, easing: "ease-out" }
            );
          } else {
            child.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
            requestAnimationFrame(() => {
              child.style.transition = `transform ${animMs}ms ease-out`;
              child.style.transform = "";
            });
          }
        }
      });
    }
  };
  var DragReorderEngine = class {
    constructor(ctx, runtime) {
      this.ctx = ctx;
      this.runtime = runtime;
      if (this.ctx.container) {
        this.init();
      }
    }
    draggable = null;
    finalToIndex = -1;
    init() {
      const container = this.ctx.container;
      const rawDragVal = container.getAttribute("data-drag");
      let config = {};
      if (rawDragVal && rawDragVal.trim()) {
        try {
          const evaluated = this.runtime?.evaluate(container, rawDragVal);
          if (evaluated && typeof evaluated === "object" && !Array.isArray(evaluated)) {
            config = evaluated;
          } else if (typeof evaluated === "string") {
            config = { list: evaluated };
          }
        } catch {
          try {
            config = JSON.parse(rawDragVal);
          } catch {
            config = { list: rawDragVal.trim() };
          }
        }
      }
      const isMulti = config.multiDrag ?? config.multi ?? container.getAttribute("data-drag-multi") === "true";
      const selectedClass = config.selectedClass || container.getAttribute("data-drag-selected-class") || "draggable-selected";
      const swap = config.swap ?? (container.hasAttribute("data-drag-swap") || container.getAttribute("data-drag-swap") === "true");
      const swapClass = config.swapClass || container.getAttribute("data-drag-swap-class") || "draggable-swap-highlight";
      const groupOpt = config.group || container.getAttribute("data-drag-group");
      let group = void 0;
      if (groupOpt) {
        if (typeof groupOpt === "object") {
          group = { ...groupOpt };
        } else {
          group = { name: String(groupOpt) };
        }
        const pullAttr = container.getAttribute("data-drag-pull");
        const pull = group.pull !== void 0 ? group.pull : pullAttr !== "false" ? container.hasAttribute("data-drag-clone") || container.getAttribute("data-drag-clone") === "true" ? "clone" : true : false;
        const put = group.put !== void 0 ? group.put : container.getAttribute("data-drag-put") !== "false";
        const revertClone = group.revertClone ?? container.getAttribute("data-drag-revert-clone") === "true";
        group.pull = pull;
        group.put = put;
        group.revertClone = revertClone;
      }
      const directionOpt = config.direction || container.getAttribute("data-drag-direction");
      const direction = directionOpt === "grid" ? void 0 : directionOpt;
      const isNested = (typeof groupOpt === "string" ? groupOpt : groupOpt?.name) === "nested";
      const swapThresholdAttr = container.getAttribute("data-drag-swap-threshold");
      const swapThreshold = config.swapThreshold !== void 0 ? Number(config.swapThreshold) : swapThresholdAttr ? parseFloat(swapThresholdAttr) : isNested ? 0.65 : 1;
      const invertSwapAttr = container.getAttribute("data-drag-invert-swap");
      const invertSwap = config.invertSwap ?? (invertSwapAttr === "true" || isNested);
      this.draggable = new Draggable(container, {
        animation: config.animation ?? this.ctx.animationDuration ?? 150,
        ghostClass: config.ghostClass ?? this.ctx.ghostClass ?? "draggable-ghost",
        dragClass: config.dragClass ?? this.ctx.dragClass ?? "draggable-drag",
        ghostOpacity: config.ghostOpacity ?? this.ctx.ghostOpacity ?? 0.4,
        fallbackOnBody: config.fallbackOnBody ?? this.ctx.fallbackOnBody !== false,
        swapThreshold,
        invertSwap,
        direction,
        handle: config.handle || container.getAttribute("data-drag-handle") || void 0,
        filter: config.filter || container.getAttribute("data-drag-filter") || void 0,
        draggable: config.draggable || "[data-drag-item], [data-drag]:not([data-drag*='{']):not([data-drag*='=']):not([data-drag-container])",
        multiDrag: isMulti,
        selectedClass,
        swap,
        swapClass,
        group,
        sort: config.sort ?? this.ctx.sort !== false,
        onStart: (evt) => {
          const globalSignals = this.runtime?.globalSignals();
          if (globalSignals) {
            globalSignals["drag:start"] = {
              element: evt.item,
              originalEvent: evt.originalEvent,
              fromIndex: evt.oldIndex
            };
          }
          const fromContainer = evt.from;
          if (this.runtime && fromContainer) {
            this.updateEmptyState(fromContainer);
          }
        },
        onEnd: (evt) => {
          this.finalToIndex = evt.newIndex;
          const globalSignals = this.runtime?.globalSignals();
          if (globalSignals) {
            globalSignals["drag:end"] = {
              element: evt.item,
              originalEvent: evt.originalEvent,
              cancelled: false
            };
          }
          const fromContainer = evt.from;
          const toContainer = evt.to;
          const fromExpr = fromContainer.__dragListExpr || fromContainer.getAttribute("data-drag-container") || fromContainer.getAttribute("data-teleport_drop") || fromContainer.getAttribute("data-drag") || "";
          const toExpr = toContainer.__dragListExpr || toContainer.getAttribute("data-drag-container") || toContainer.getAttribute("data-teleport_drop") || toContainer.getAttribute("data-drag") || "";
          if (!fromExpr || !this.runtime)
            return;
          const oldIndex = evt.oldIndex;
          const newIndex = evt.newIndex;
          const isMultiDrag = isMulti && evt.items && evt.items.length > 0;
          const childrenToAnimate = Array.from(toContainer.children);
          const flipFn = this.runtime.sprites?.$animate?.flip || flip;
          if (toContainer !== fromContainer && toExpr) {
            const targetList = this.runtime.evaluate(toContainer, toExpr);
            const sourceList = this.runtime.evaluate(fromContainer, fromExpr);
            if (Array.isArray(targetList) && Array.isArray(sourceList)) {
              if (swap) {
                if (typeof oldIndex === "number" && typeof newIndex === "number" && oldIndex >= 0 && newIndex >= 0) {
                  const temp = sourceList[oldIndex];
                  sourceList[oldIndex] = targetList[newIndex];
                  targetList[newIndex] = temp;
                }
                if (this.runtime) {
                  this.updateEmptyState(fromContainer);
                  this.updateEmptyState(toContainer);
                }
                return;
              }
              const isClone = group?.pull === "clone" || (toContainer.hasAttribute("data-drag-clone") || toContainer.getAttribute("data-drag-clone") === "true");
              let itemsToInsert = [];
              let indicesToRemove = [];
              if (isMultiDrag) {
                const sortedIndices = (evt.oldIndicies || []).slice().sort((a, b) => b.index - a.index);
                const sortedOldAsc = (evt.oldIndicies || []).slice().sort((a, b) => a.index - b.index);
                itemsToInsert = sortedOldAsc.map((x) => {
                  const item = sourceList[x.index];
                  return isClone ? { ...item, id: `${item.id}-clone-${Date.now()}-${Math.random().toString(36).substr(2, 5)}` } : item;
                });
                if (!isClone) {
                  indicesToRemove = sortedIndices.map((x) => x.index);
                }
              } else {
                const item = sourceList[oldIndex];
                itemsToInsert = [isClone ? { ...item, id: `${item.id}-clone-${Date.now()}-${Math.random().toString(36).substr(2, 5)}` } : item];
                if (!isClone) {
                  indicesToRemove = [oldIndex];
                }
              }
              if (isClone) {
                if (Draggable.clone && Draggable.clone.parentNode) {
                  Draggable.clone.parentNode.removeChild(Draggable.clone);
                  Draggable.clone = null;
                }
                if (isMultiDrag) {
                  const sortedOldAsc = (evt.oldIndicies || []).slice().sort((a, b) => a.index - b.index);
                  sortedOldAsc.forEach((x) => {
                    const el = x.multiDragElement;
                    const sib = fromContainer.children[x.index];
                    if (sib) {
                      fromContainer.insertBefore(el, sib);
                    } else {
                      fromContainer.appendChild(el);
                    }
                  });
                } else {
                  const sib = fromContainer.children[oldIndex];
                  if (sib) {
                    fromContainer.insertBefore(evt.item, sib);
                  } else {
                    fromContainer.appendChild(evt.item);
                  }
                }
              } else {
                if (isMultiDrag) {
                  evt.items.forEach((item) => {
                    if (item.parentNode === fromContainer) {
                      fromContainer.removeChild(item);
                    }
                  });
                } else {
                  if (evt.item.parentNode === fromContainer) {
                    fromContainer.removeChild(evt.item);
                  }
                }
              }
              if (isClone) {
                this.ctx.updateList((src) => {
                  targetList.splice(newIndex, 0, ...itemsToInsert);
                });
              } else {
                flipFn(childrenToAnimate, () => {
                  this.ctx.updateList((list) => {
                    for (const idx of indicesToRemove) {
                      list.splice(idx, 1);
                    }
                    targetList.splice(newIndex, 0, ...itemsToInsert);
                  });
                }, { duration: this.ctx.animationDuration ?? 150 });
              }
              if (this.runtime) {
                this.updateEmptyState(fromContainer);
                this.updateEmptyState(toContainer);
              }
            }
          } else {
            const sourceList = this.runtime.evaluate(fromContainer, fromExpr);
            if (Array.isArray(sourceList)) {
              flipFn(childrenToAnimate, () => {
                this.ctx.updateList((list) => {
                  if (swap) {
                    if (isMultiDrag) {
                      const oldInd = evt.oldIndicies || [];
                      const newInd = evt.newIndicies || [];
                      for (let i = 0; i < oldInd.length; i++) {
                        const oIdx = oldInd[i].index;
                        const nIdx = newInd[i].index;
                        if (oIdx !== -1 && nIdx !== -1) {
                          const temp = list[nIdx];
                          list[nIdx] = list[oIdx];
                          list[oIdx] = temp;
                        }
                      }
                    } else {
                      const temp = list[newIndex];
                      list[newIndex] = list[oldIndex];
                      list[oldIndex] = temp;
                    }
                  } else {
                    if (isMultiDrag) {
                      const sortedOldDesc = (evt.oldIndicies || []).slice().sort((a, b) => b.index - a.index);
                      const sortedOldAsc = (evt.oldIndicies || []).slice().sort((a, b) => a.index - b.index);
                      const itemsToInsert = sortedOldAsc.map((x) => sourceList[x.index]);
                      for (const x of sortedOldDesc) {
                        list.splice(x.index, 1);
                      }
                      list.splice(newIndex, 0, ...itemsToInsert);
                    } else {
                      const draggedItem = getBoundItemFromElement(evt.item, this.runtime);
                      let srcIndex = -1;
                      if (draggedItem) {
                        srcIndex = list.findIndex((x) => matchesItemIdentity(x, draggedItem));
                      }
                      if (srcIndex === -1 && typeof oldIndex === "number" && oldIndex >= 0 && oldIndex < list.length) {
                        srcIndex = oldIndex;
                      }
                      let destIndex = typeof newIndex === "number" ? newIndex : -1;
                      const nextSib = evt.item.nextElementSibling;
                      if (nextSib) {
                        const nextItem = getBoundItemFromElement(nextSib, this.runtime);
                        if (nextItem) {
                          const targetIdx = list.findIndex((x) => matchesItemIdentity(x, nextItem));
                          if (targetIdx !== -1) {
                            destIndex = srcIndex < targetIdx ? targetIdx - 1 : targetIdx;
                          }
                        }
                      } else {
                        destIndex = list.length - 1;
                      }
                      if (srcIndex >= 0 && srcIndex < list.length && destIndex >= 0 && destIndex < list.length) {
                        if (srcIndex !== destIndex) {
                          const [moved] = list.splice(srcIndex, 1);
                          if (moved !== void 0) {
                            list.splice(destIndex, 0, moved);
                          }
                        }
                      }
                    }
                  }
                });
              }, { duration: this.ctx.animationDuration ?? 150 });
              if (this.runtime) {
                this.updateEmptyState(fromContainer);
              }
            }
          }
        }
      });
      this.draggable._runtime = this.runtime;
    }
    updateEmptyState(container) {
      const stack = getDataStack(container);
      if (stack.length > 0) {
        const scope = stack[0];
        const hasChildren = container.querySelector(":scope > [data-drag-item], :scope > [data-drag]:not([data-for])") != null;
        scope.dragEmpty = !hasChildren;
      }
    }
    startDrag() {
    }
    updateDrag() {
    }
    endDrag() {
    }
    getFinalToIndex() {
      return this.finalToIndex;
    }
  };
  function buildReorderContext(container, listExpr, runtime, options) {
    const getList = () => {
      try {
        const result = runtime.evaluate(container, listExpr);
        return Array.isArray(result) ? result : [];
      } catch {
        return [];
      }
    };
    return {
      getList,
      updateList: (mutate) => {
        const list = getList();
        mutate(list);
        try {
          if (listExpr.startsWith("#")) {
            const sigName = listExpr.slice(1);
            if (runtime.setGlobalSignal) {
              runtime.setGlobalSignal(sigName, [...list]);
            }
          } else if (listExpr.includes(".")) {
            const parts = listExpr.split(".");
            const prop = parts.pop();
            const targetObj = runtime.evaluate(container, parts.join("."));
            if (targetObj && typeof targetObj === "object") {
              targetObj[prop] = [...list];
            }
          } else {
            const stack = getDataStack(container);
            for (const s of stack) {
              if (s && typeof s === "object" && listExpr in s) {
                s[listExpr] = [...list];
                break;
              }
            }
            if (runtime.setGlobalSignal && runtime.globalSignals && listExpr in runtime.globalSignals()) {
              runtime.setGlobalSignal(listExpr, [...list]);
            }
          }
        } catch {
        }
      },
      container,
      direction: options?.direction,
      ghostClass: options?.ghostClass,
      dragClass: options?.dragClass,
      ghostOpacity: options?.ghostOpacity,
      group: options?.group,
      sort: options?.sort !== false,
      swap: options?.swap,
      swapClass: options?.swapClass,
      fallbackOnBody: options?.fallbackOnBody,
      swapThreshold: options?.swapThreshold,
      edgeScrollThreshold: options?.edgeScrollThreshold ?? 40,
      autoScrollSpeed: options?.autoScrollSpeed ?? 15,
      animationDuration: options?.animationDuration ?? 150,
      onReorder: options?.onReorder
    };
  }
  var dragItemAttribute = {
    name: "dragItem",
    attribute: "drag-item",
    handle: (element) => {
      ensureDragStyles(element.getRootNode());
    }
  };
  var dragHandleAttribute = {
    name: "dragHandle",
    attribute: "drag-handle",
    handle: (element) => {
      ensureDragStyles(element.getRootNode());
    }
  };
  var dragNoDragAttribute = {
    name: "dragNoDrag",
    attribute: "drag-nodrag",
    handle: () => {
    }
  };
  var dragAttribute = {
    name: "drag",
    attribute: "drag",
    handle: (element, value, runtime, parsedAttr) => {
      ensureDragStyles(element.getRootNode());
      const arg = parsedAttr?.argument;
      if (arg === "item" || element.hasAttribute("data-drag-item")) {
        return dragItemAttribute.handle(element, value, runtime, parsedAttr);
      }
      if (arg === "handle" || element.hasAttribute("data-drag-handle")) {
        return dragHandleAttribute.handle(element, value, runtime, parsedAttr);
      }
      if (arg === "nodrag" || element.hasAttribute("data-drag-nodrag")) {
        return dragNoDragAttribute.handle(element, value, runtime, parsedAttr);
      }
      const isContainer = isContainerElement(element);
      if (!isContainer && !value) {
        return dragItemAttribute.handle(element, value, runtime, parsedAttr);
      }
      if (element.__nexusDragBound)
        return element.__nexusDragCleanup;
      element.__nexusDragBound = true;
      const container = element;
      let cleanupEffect2 = void 0;
      let listExpr = "";
      if (value && value.trim()) {
        try {
          const evaluated = runtime.evaluate(container, value);
          if (evaluated && typeof evaluated === "object" && !Array.isArray(evaluated) && evaluated.list) {
            listExpr = evaluated.list;
          } else if (typeof evaluated === "string") {
            listExpr = evaluated;
          } else {
            listExpr = value.trim();
          }
        } catch {
          listExpr = value.trim();
        }
      }
      if (!listExpr) {
        listExpr = container.getAttribute("data-drag-container") || container.getAttribute("data-teleport_drop") || "";
      }
      container.__dragListExpr = listExpr;
      const [_, stopEffect] = runtime.elementBoundEffect(container, () => {
        const swapThreshExpr = container.getAttribute("data-bind-data-drag-swap-threshold") || container.getAttribute("data-bind_data-drag-swap-threshold");
        const swapThreshVal = swapThreshExpr ? runtime.evaluate(container, swapThreshExpr) : void 0;
        const invertThreshExpr = container.getAttribute("data-bind-data-drag-invert-swap-threshold") || container.getAttribute("data-bind_data-drag-invert-swap-threshold");
        const invertThreshVal = invertThreshExpr ? runtime.evaluate(container, invertThreshExpr) : void 0;
        if (!container.__draggable) {
          try {
            const ghostOpacityAttr = container.getAttribute("data-drag-ghost-opacity");
            const ghostOpacity = ghostOpacityAttr ? parseFloat(ghostOpacityAttr) : void 0;
            const ctx = buildReorderContext(container, listExpr, runtime, {
              ghostOpacity
            });
            const engine = new DragReorderEngine(ctx, runtime);
            container.__draggable = engine;
            const enhancedContainer = container;
            if (!enhancedContainer[CLEANUP_FUNCTIONS_KEY]) {
              enhancedContainer[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
            }
            const containerCleanups = enhancedContainer[CLEANUP_FUNCTIONS_KEY];
            const cleanupFn = () => {
              if (engine.draggable) {
                engine.draggable.destroy();
              }
              delete container.__draggable;
              delete container.__dragListExpr;
            };
            if (containerCleanups instanceof Map) {
              containerCleanups.set("draggable-cleanup", cleanupFn);
            } else if (Array.isArray(containerCleanups)) {
              containerCleanups.push(cleanupFn);
            }
          } catch (err) {
            runtime.reportError(toError(err), container, "drag-init");
          }
        }
        const engineNow = container.__draggable;
        if (engineNow && engineNow.draggable) {
          if (swapThreshVal !== void 0 && swapThreshVal !== null && swapThreshVal !== "") {
            engineNow.draggable.options.swapThreshold = Number(swapThreshVal);
          }
          if (invertThreshVal !== void 0 && invertThreshVal !== null && invertThreshVal !== "") {
            engineNow.draggable.options.invertedSwapThreshold = Number(invertThreshVal);
          }
        }
      });
      cleanupEffect2 = () => {
        stopEffect();
        delete element.__nexusDragBound;
        delete element.__nexusDragCleanup;
      };
      element.__nexusDragCleanup = cleanupEffect2;
      return cleanupEffect2;
    }
  };
  var drag_default2 = dragAttribute;

  // ux/src/modules/attributes/effect.ts
  var effect_exports = {};
  __export(effect_exports, {
    default: () => effect_default
  });
  var effectModule = {
    name: "effect",
    attribute: "effect",
    handle: (el, value, runtime) => {
      let isEvaluating = false;
      return runtime.bind(el, value, () => {
        if (isEvaluating)
          return;
        isEvaluating = true;
        try {
          runtime.evaluate(el, value);
        } finally {
          isEvaluating = false;
        }
      }, { raw: true });
    }
  };
  var effect_default = effectModule;

  // ux/src/modules/attributes/flow.ts
  var flow_exports = {};
  __export(flow_exports, {
    default: () => flow_default,
    flowAttribute: () => flowAttribute,
    flowEdgeReconnectAttribute: () => flowEdgeReconnectAttribute,
    flowEdgeToolbarAttribute: () => flowEdgeToolbarAttribute,
    flowEdgesAttribute: () => flowEdgesAttribute,
    flowGridAttribute: () => flowGridAttribute,
    flowHandleAttribute: () => flowHandleAttribute,
    flowMinimapAttribute: () => flowMinimapAttribute,
    flowNoDragAttribute: () => flowNoDragAttribute,
    flowNodeAttribute: () => flowNodeAttribute,
    flowNodeToolbarAttribute: () => flowNodeToolbarAttribute,
    flowResizerAttribute: () => flowResizerAttribute,
    flowSideAttribute: () => flowSideAttribute,
    flowSnapAttribute: () => flowSnapAttribute,
    flowViewportAttribute: () => flowViewportAttribute,
    sharedViewport: () => sharedViewport,
    simpleBezier: () => simpleBezier,
    toFlowCoords: () => toFlowCoords
  });

  // ux/src/engine/utils/pointer.ts
  function trackPointerDrag(element, callbacks) {
    let isTracking = false;
    let startX = 0;
    let startY = 0;
    let currentPointerId = null;
    const onPointerMove = (e) => {
      if (!isTracking)
        return;
      callbacks.onMove?.(e, {
        dx: e.clientX - startX,
        dy: e.clientY - startY,
        startX,
        startY
      });
    };
    const onPointerUp = (e) => {
      if (!isTracking)
        return;
      isTracking = false;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      if (callbacks.capture && currentPointerId !== null) {
        try {
          element.releasePointerCapture(currentPointerId);
        } catch {
        }
      }
      callbacks.onEnd?.(e, {
        dx: e.clientX - startX,
        dy: e.clientY - startY,
        startX,
        startY
      });
      currentPointerId = null;
    };
    const onPointerDown = (e) => {
      if (callbacks.onStart) {
        const allowed = callbacks.onStart(e);
        if (allowed === false)
          return;
      }
      isTracking = true;
      startX = e.clientX;
      startY = e.clientY;
      currentPointerId = e.pointerId;
      if (callbacks.capture) {
        try {
          element.setPointerCapture(e.pointerId);
        } catch {
        }
      }
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerUp);
    };
    element.addEventListener("pointerdown", onPointerDown);
    return () => {
      element.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }

  // ux/src/modules/attributes/flow.ts
  var SVG_NS = "http://www.w3.org/2000/svg";
  var MIN_ZOOM = 0.2;
  var MAX_ZOOM = 4;
  var NO_PAN = "[data-flow-node],[data-flow-handle],[data-flow-nodrag],[data-flow-resizer],[data-flow-minimap],.flow-edge,.flow-edge-interaction,.flow-edge-label-group,button,a,input,textarea,select,label";
  var sharedViewport = (el) => {
    const flow = el?.closest("[data-flow]");
    const vp = flow?.__flowViewport;
    if (vp) {
      const _t = vp.tick;
      return vp;
    }
    return { x: 0, y: 0, zoom: 1 };
  };
  var toFlowCoords = (container, clientX, clientY, vp) => {
    const r = container.getBoundingClientRect();
    const v = vp || sharedViewport(container);
    const z = v.zoom || 1;
    return { x: (clientX - r.left - (v.x || 0)) / z, y: (clientY - r.top - (v.y || 0)) / z };
  };
  var simpleBezier = (x1, y1, x2, y2) => {
    const dx = Math.abs(x1 - x2) / 2;
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  };
  var FLOW_CSS = `[data-flow]{position:relative;overflow:hidden;user-select:none;cursor:grab}[data-flow]:active{cursor:grabbing}[data-flow-viewport],[data-flow]>.flow-viewport,[data-flow]>[data-flow="viewport"]{position:absolute;inset:0;width:100%;height:100%;transform-origin:0 0}[data-flow-edges],.flow-edges{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;z-index:10}[data-flow-node]{position:absolute;top:0;left:0;cursor:grab;user-select:none}[data-flow-node]:active{cursor:grabbing}[data-flow-node].selected>*:first-child{box-shadow:0 0 0 2px var(--color-primary,#3b82f6),0 20px 25px -5px rgba(0,0,0,0.25)}[data-flow-handle]{position:absolute;width:0.75rem;height:0.75rem;border-radius:9999px;background-color:var(--color-primary,currentColor);border:2px solid var(--color-base-100,#ffffff);cursor:crosshair;z-index:20;box-sizing:border-box;transition:transform 0.15s ease}[data-flow-handle]:hover{transform:scale(1.25)}[data-flow-handle-side="left"],[data-flow-side="left"],[data-flow-handle="target"]:not([data-flow-side]):not([data-flow-handle-side]){left:0;top:50%;transform:translate(-50%,-50%)}[data-flow-handle-side="left"]:hover,[data-flow-side="left"]:hover,[data-flow-handle="target"]:not([data-flow-side]):not([data-flow-handle-side]):hover{transform:translate(-50%,-50%) scale(1.25)}[data-flow-handle-side="right"],[data-flow-side="right"],[data-flow-handle="source"]:not([data-flow-side]):not([data-flow-handle-side]){right:0;top:50%;transform:translate(50%,-50%)}[data-flow-handle-side="right"]:hover,[data-flow-side="right"]:hover,[data-flow-handle="source"]:not([data-flow-side]):not([data-flow-handle-side]):hover{transform:translate(50%,-50%) scale(1.25)}[data-flow-handle-side="top"],[data-flow-side="top"]{top:0;left:50%;transform:translate(-50%,-50%)}[data-flow-handle-side="top"]:hover,[data-flow-side="top"]:hover{transform:translate(-50%,-50%) scale(1.25)}[data-flow-handle-side="bottom"],[data-flow-side="bottom"]{bottom:0;left:50%;transform:translate(-50%,50%)}[data-flow-handle-side="bottom"]:hover,[data-flow-side="bottom"]:hover{transform:translate(-50%,50%) scale(1.25)}.flow-edge-interaction{fill:none;stroke:transparent;stroke-width:20px;cursor:pointer;pointer-events:stroke}.flow-edge{fill:none;stroke:currentColor;stroke-width:2px;opacity:0.75;cursor:pointer;pointer-events:stroke;transition:opacity 0.15s ease,stroke-width 0.15s ease,stroke 0.15s ease}.flow-edge:hover,.flow-edge-interaction:hover + .flow-edge{opacity:1;stroke-width:3.5px;stroke:var(--color-primary,#3b82f6)}.flow-edge.selected{opacity:1;stroke:var(--color-accent,#00cdb7) !important;stroke-width:4px !important;filter:drop-shadow(0 0 6px var(--color-accent,#00cdb7))}.flow-edge-label-group.selected .flow-edge-label-bg{stroke:var(--color-accent,#00cdb7) !important;stroke-width:2px !important;fill:var(--color-base-200,#334155)}.flow-node-toolbar{position:absolute;z-index:40;pointer-events:auto;transition:opacity 0.15s ease,transform 0.15s ease}.flow-node-toolbar-top{bottom:100%;left:50%;transform:translate(-50%,-8px)}.flow-node-toolbar-bottom{top:100%;left:50%;transform:translate(-50%,8px)}.flow-edge-reconnect-handle{width:12px;height:12px;border-radius:9999px;background-color:var(--color-accent,#00cdb7);border:2px solid var(--color-base-100,#1e293b);cursor:grab;position:absolute;transform:translate(-50%,-50%);z-index:60;box-shadow:0 0 8px var(--color-accent,#00cdb7);pointer-events:auto}.flow-edge-reconnect-handle:active{cursor:grabbing}.flow-edge-animated{stroke-dasharray:6 4;animation:flow-edge-dash 0.8s linear infinite}@keyframes flow-edge-dash{from{stroke-dashoffset:20}to{stroke-dashoffset:0}}.flow-edge-preview{pointer-events:none;stroke-dasharray:4 4}.flow-selection-rect{position:absolute;border:1.5px dashed var(--color-primary,#3b82f6);background-color:color-mix(in srgb,var(--color-primary,#3b82f6) 12%,transparent);pointer-events:none;z-index:50;border-radius:4px}[data-flow-node].selected>*{outline:2px solid var(--color-primary,#3b82f6);outline-offset:2px}.flow-resizer{position:absolute;inset:-2px;pointer-events:none;opacity:0;transition:opacity 0.15s ease}[data-flow-node]:hover .flow-resizer,[data-flow-node].selected .flow-resizer{opacity:1}.flow-resize-handle{position:absolute;width:8px;height:8px;background-color:var(--color-base-100,#ffffff);border:1.5px solid var(--color-primary,#3b82f6);border-radius:2px;z-index:30;box-sizing:border-box;pointer-events:all}.flow-resize-handle.top-left{top:-4px;left:-4px;cursor:nwse-resize}.flow-resize-handle.top-right{top:-4px;right:-4px;cursor:nesw-resize}.flow-resize-handle.bottom-left{bottom:-4px;left:-4px;cursor:nesw-resize}.flow-resize-handle.bottom-right{bottom:-4px;right:-4px;cursor:nwse-resize}.flow-resize-handle.top{top:-4px;left:50%;transform:translateX(-50%);cursor:ns-resize}.flow-resize-handle.bottom{bottom:-4px;left:50%;transform:translateX(-50%);cursor:ns-resize}.flow-resize-handle.left{left:-4px;top:50%;transform:translateY(-50%);cursor:ew-resize}.flow-resize-handle.right{right:-4px;top:50%;transform:translateY(-50%);cursor:ew-resize}.flow-minimap{position:absolute;bottom:1rem;right:1rem;width:160px;height:100px;background-color:color-mix(in srgb,var(--color-base-100,#ffffff) 85%,transparent);backdrop-filter:blur(8px);border:1px solid color-mix(in srgb,var(--color-base-content,#000) 15%,transparent);border-radius:0.75rem;overflow:hidden;box-shadow:0 4px 6px -1px rgba(0,0,0,0.1);z-index:35}.flow-minimap-svg{width:100%;height:100%}.flow-minimap-node{fill:var(--color-primary,#3b82f6);opacity:0.7}.flow-minimap-lens{fill:color-mix(in srgb,var(--color-primary,#3b82f6) 15%,transparent);stroke:var(--color-primary,#3b82f6);stroke-width:1.5px;cursor:grab}.flow-minimap-lens:active{cursor:grabbing}.flow-edge-label-group{pointer-events:all;cursor:pointer}.flow-edge-label-bg{fill:var(--color-base-100,#1e293b);stroke:color-mix(in srgb,currentColor 15%,transparent);stroke-width:1px;rx:4px}.flow-edge-label-text{fill:currentColor;font-size:10px;font-weight:600;text-anchor:middle;dominant-baseline:central}`;
  var flowSheetRef = { sheet: null };
  var activeFlowElement = null;
  function ensureFlowStyles(root) {
    ensureAdoptedStylesheet(FLOW_CSS, flowSheetRef, root);
  }
  var flowViewportAttribute = {
    name: "flowViewport",
    attribute: "flow-viewport",
    handle: (element) => {
      ensureFlowStyles(element.getRootNode());
    }
  };
  var flowAttribute = {
    name: "flow",
    attribute: "flow",
    handle: (element, value, runtime, parsedAttr) => {
      const arg = parsedAttr?.argument;
      if (arg === "viewport")
        return flowViewportAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "node")
        return flowNodeAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "handle")
        return flowHandleAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "edges")
        return flowEdgesAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "minimap")
        return flowMinimapAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "resizer")
        return flowResizerAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "side")
        return flowSideAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "nodrag")
        return flowNoDragAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "grid")
        return flowGridAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "snap")
        return flowSnapAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "node-toolbar" || arg === "toolbar")
        return flowNodeToolbarAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "edge-toolbar" || arg === "edge-dock")
        return flowEdgeToolbarAttribute.handle(element, value, runtime, parsedAttr);
      if (arg === "reconnect" || arg === "edge-reconnect")
        return flowEdgeReconnectAttribute.handle(element, value, runtime, parsedAttr);
      if (arg)
        return;
      if (!element.hasAttribute("data-flow"))
        return;
      ensureFlowStyles(element.getRootNode());
      let config = {};
      if (value && value.trim()) {
        try {
          config = runtime.evaluate(element, value);
        } catch {
          config = {};
        }
      }
      const isViewportObj = config && typeof config === "object" && !Array.isArray(config) && ("zoom" in config || "x" in config || "y" in config);
      let state;
      if (isViewportObj) {
        state = config;
      } else {
        let inScopeVp = null;
        try {
          inScopeVp = runtime.evaluate(element, "viewport");
        } catch {
        }
        if (inScopeVp && typeof inScopeVp === "object" && ("zoom" in inScopeVp || "x" in inScopeVp || "y" in inScopeVp)) {
          state = inScopeVp;
        } else {
          state = reactive({ x: 0, y: 0, zoom: 1 });
        }
      }
      if (state.zoom === void 0)
        state.zoom = 1;
      if (state.x === void 0)
        state.x = 0;
      if (state.y === void 0)
        state.y = 0;
      const content = element.querySelector("[data-flow-viewport], .flow-viewport") || element.firstElementChild || element;
      element.__flowViewport = state;
      const gridAttr = element.getAttribute("data-flow-grid");
      const gridSize = config?.grid ?? (gridAttr !== null ? parseFloat(gridAttr) || 0 : 0);
      let isPanning = false;
      let startX = 0;
      let startY = 0;
      let isSelecting = false;
      let selStartX = 0;
      let selStartY = 0;
      let selRectEl = null;
      let didMove = false;
      const canPan = (e) => {
        if (e.button === 1)
          return true;
        if (e.button === 0 && e.altKey)
          return true;
        if (e.button === 0)
          return !e.target.closest(NO_PAN);
        return false;
      };
      const stopCanvasDrag = trackPointerDrag(element, {
        capture: true,
        onStart: (e) => {
          if (!canPan(e))
            return false;
          didMove = false;
          if (e.button === 0 && e.shiftKey) {
            isSelecting = true;
            const pt = toFlowCoords(element, e.clientX, e.clientY, state);
            selStartX = pt.x;
            selStartY = pt.y;
            selRectEl = document.createElement("div");
            selRectEl.className = "flow-selection-rect";
            content.appendChild(selRectEl);
            return true;
          }
          isPanning = true;
          startX = e.clientX - state.x;
          startY = e.clientY - state.y;
          element.style.cursor = "grabbing";
          return true;
        },
        onMove: (e) => {
          if (isSelecting && selRectEl) {
            didMove = true;
            const pt = toFlowCoords(element, e.clientX, e.clientY, state);
            const minX = Math.min(selStartX, pt.x);
            const minY = Math.min(selStartY, pt.y);
            const w = Math.abs(pt.x - selStartX);
            const h = Math.abs(pt.y - selStartY);
            selRectEl.style.left = `${minX}px`;
            selRectEl.style.top = `${minY}px`;
            selRectEl.style.width = `${w}px`;
            selRectEl.style.height = `${h}px`;
            const nodes = runtime.evaluate(element, "nodes");
            if (Array.isArray(nodes)) {
              nodes.forEach((n) => {
                const p = n.position || n;
                const nx = p.x || 0;
                const ny = p.y || 0;
                const nw = n.w || n.width || 176;
                const nh = n.h || n.height || 90;
                const inside = nx < minX + w && nx + nw > minX && ny < minY + h && ny + nh > minY;
                n.selected = inside;
              });
            }
            return;
          }
          if (!isPanning)
            return;
          didMove = true;
          state.x = e.clientX - startX;
          state.y = e.clientY - startY;
        },
        onEnd: (e) => {
          if (isSelecting) {
            isSelecting = false;
            selRectEl?.remove();
            selRectEl = null;
            return;
          }
          if (!isPanning)
            return;
          isPanning = false;
          element.style.cursor = "";
          if (!didMove && !e.shiftKey) {
            const nodes = runtime.evaluate(element, "nodes");
            if (Array.isArray(nodes) && nodes.some((n) => n.selected)) {
              nodes.forEach((n) => {
                n.selected = false;
              });
            }
            try {
              runtime.evaluate(element, `
              if (typeof activeEdge !== 'undefined') activeEdge = null;
              if (typeof edges !== 'undefined' && Array.isArray(edges)) {
                edges.forEach(ed => { ed.selected = false; });
                edges = [...edges];
              }
            `);
            } catch {
            }
          }
        }
      });
      const onWheel = (e) => {
        e.preventDefault();
        const rect = element.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        const factor = Math.exp(-e.deltaY * 15e-4);
        const prevZoom = state.zoom || 1;
        const nextZoom = Math.min(Math.max(prevZoom * factor, MIN_ZOOM), MAX_ZOOM);
        if (nextZoom === prevZoom)
          return;
        const fx = (px - state.x) / prevZoom;
        const fy = (py - state.y) / prevZoom;
        state.x = px - fx * nextZoom;
        state.y = py - fy * nextZoom;
        state.zoom = nextZoom;
      };
      const onActivate = () => {
        activeFlowElement = element;
      };
      element.addEventListener("pointerdown", onActivate, { passive: true });
      element.addEventListener("focusin", onActivate, { passive: true });
      const onKeyDown = (e) => {
        const active = document.activeElement;
        if (!element.isConnected)
          return;
        const isTargeted = active && element.contains(active) || element.matches(":hover") || activeFlowElement === element;
        if (!isTargeted)
          return;
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)) {
          return;
        }
        let nodes = [];
        try {
          nodes = runtime.evaluate(element, "nodes") || [];
        } catch {
          nodes = [];
        }
        if (!Array.isArray(nodes))
          return;
        if (e.key === "Delete" || e.key === "Backspace") {
          const hasSelected = nodes.some((n) => n.selected);
          let edges = [];
          try {
            edges = runtime.evaluate(element, "edges") || [];
          } catch {
          }
          const hasSelectedEdge = Array.isArray(edges) && edges.some((ed) => ed.selected);
          if (hasSelected || hasSelectedEdge) {
            e.preventDefault();
            try {
              runtime.evaluate(element, `
              edges = (typeof edges !== 'undefined' && Array.isArray(edges)) ? edges.filter(e => !e.selected && !nodes.some(n => n.selected && (String(n.id) === String(e.source) || String(n.id) === String(e.target)))) : [];
              nodes = nodes.filter(n => !n.selected);
              if (typeof activeEdge !== 'undefined') activeEdge = null;
            `);
            } catch {
              if (hasSelected) {
                const selectedIds = new Set(nodes.filter((n) => n.selected).map((n) => String(n.id)));
                const remaining = nodes.filter((n) => !selectedIds.has(String(n.id)));
                nodes.length = 0;
                nodes.push(...remaining);
              }
              if (hasSelectedEdge && Array.isArray(edges)) {
                const remainingEdges = edges.filter((ed) => !ed.selected);
                edges.length = 0;
                edges.push(...remainingEdges);
              }
            }
          }
        } else if (e.key.startsWith("Arrow")) {
          const selectedNodes = nodes.filter((n) => n.selected);
          if (selectedNodes.length > 0) {
            e.preventDefault();
            const step = e.shiftKey ? 10 : 1;
            selectedNodes.forEach((n) => {
              const p = n.position || n;
              if (e.key === "ArrowLeft")
                p.x = (p.x || 0) - step;
              if (e.key === "ArrowRight")
                p.x = (p.x || 0) + step;
              if (e.key === "ArrowUp")
                p.y = (p.y || 0) - step;
              if (e.key === "ArrowDown")
                p.y = (p.y || 0) + step;
            });
          }
        } else if (e.key === "Escape") {
          nodes.forEach((n) => {
            n.selected = false;
          });
          try {
            runtime.evaluate(element, `
            if (typeof activeEdge !== 'undefined') activeEdge = null;
            if (typeof edges !== 'undefined' && Array.isArray(edges)) {
              edges.forEach(ed => { ed.selected = false; });
              edges = [...edges];
            }
          `);
          } catch {
          }
        }
      };
      element.addEventListener("wheel", onWheel, { passive: false });
      window.addEventListener("keydown", onKeyDown);
      const stop2 = runtime.effect(() => {
        const zoom = state.zoom || 1;
        const x = state.x || 0;
        const y = state.y || 0;
        if (content !== element && !content.hasAttribute("data-flow-viewport")) {
          content.setAttribute("data-flow-viewport", "");
        }
        content.style.transformOrigin = "0 0";
        content.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
        if (gridSize > 0 && element.style.backgroundImage) {
          const scaled = gridSize * zoom;
          element.style.backgroundSize = `${scaled}px ${scaled}px`;
          element.style.backgroundPosition = `${x}px ${y}px`;
        }
      });
      return () => {
        stop2();
        stopCanvasDrag();
        element.removeEventListener("wheel", onWheel);
        element.removeEventListener("pointerdown", onActivate);
        element.removeEventListener("focusin", onActivate);
        window.removeEventListener("keydown", onKeyDown);
        if (activeFlowElement === element)
          activeFlowElement = null;
        delete element.__flowViewport;
      };
    }
  };
  var flowNodeAttribute = {
    name: "flowNode",
    attribute: "flow-node",
    handle: (element, value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      const nodeState = runtime.evaluate(element, value);
      if (!nodeState || typeof nodeState !== "object")
        return;
      const readPos = (n = nodeState) => {
        const p = n.position;
        return p ? { x: p.x || 0, y: p.y || 0 } : { x: n.x || 0, y: n.y || 0 };
      };
      const writePos = (n, x, y) => {
        if (n.position) {
          n.position.x = x;
          n.position.y = y;
        } else {
          n.x = x;
          n.y = y;
        }
      };
      const resolveSnap = () => {
        const local = element.getAttribute("data-flow-snap");
        if (local !== null)
          return parseFloat(local) || 0;
        const flowEl = element.closest("[data-flow]");
        const grid = flowEl?.getAttribute("data-flow-grid");
        if (grid !== null && grid !== void 0)
          return parseFloat(grid) || 0;
        return 0;
      };
      const snapPoint = (x, y, s) => s > 0 ? { x: Math.round(x / s) * s, y: Math.round(y / s) * s } : { x, y };
      let dragGroup = [];
      const stopNodeDrag = trackPointerDrag(element, {
        capture: true,
        onStart: (e) => {
          if (e.button !== 0 || e.altKey)
            return false;
          if (e.target.closest(
            "[data-flow-handle],[data-flow-nodrag],[data-flow-resizer],button,a,input,textarea,select,label"
          ))
            return false;
          e.stopPropagation();
          const flowEl = element.closest("[data-flow]");
          let allNodes = [];
          try {
            allNodes = runtime.evaluate(flowEl || element, "nodes") || [];
          } catch {
            allNodes = [];
          }
          if (e.shiftKey) {
            nodeState.selected = !nodeState.selected;
          } else {
            if (!nodeState.selected) {
              allNodes.forEach((n) => {
                n.selected = false;
              });
              nodeState.selected = true;
            }
          }
          try {
            runtime.evaluate(flowEl || element, `
            if (typeof activeEdge !== 'undefined') activeEdge = null;
            if (typeof edges !== 'undefined' && Array.isArray(edges)) {
              edges.forEach(ed => { ed.selected = false; });
              edges = [...edges];
            }
          `);
          } catch {
          }
          const selectedNodes = allNodes.filter((n) => n.selected);
          const movingNodes = selectedNodes.length > 0 && nodeState.selected ? selectedNodes : [nodeState];
          const groupSet = new Set(movingNodes);
          allNodes.forEach((n) => {
            if (n.parentId && movingNodes.some((p) => String(p.id) === String(n.parentId))) {
              groupSet.add(n);
            }
          });
          dragGroup = Array.from(groupSet).map((n) => {
            const p = readPos(n);
            return { node: n, initialX: p.x, initialY: p.y };
          });
          element.style.zIndex = "1000";
        },
        onMove: (_e, delta) => {
          const flowEl = element.closest("[data-flow]");
          const vp = flowEl?.__flowViewport;
          const zoom = vp?.zoom || 1;
          const dx = delta.dx / zoom;
          const dy = delta.dy / zoom;
          const snap = resolveSnap();
          dragGroup.forEach((item) => {
            const snapped = snapPoint(item.initialX + dx, item.initialY + dy, snap);
            writePos(item.node, snapped.x, snapped.y);
          });
        },
        onEnd: () => {
          element.style.zIndex = "";
        }
      });
      const stop2 = runtime.effect(() => {
        element.style.position = "absolute";
        element.style.left = "0";
        element.style.top = "0";
        const p = readPos();
        const s = snapPoint(p.x, p.y, resolveSnap());
        element.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
        if (nodeState.width !== void 0) {
          element.style.width = typeof nodeState.width === "number" ? `${nodeState.width}px` : nodeState.width;
        }
        if (nodeState.height !== void 0) {
          element.style.height = typeof nodeState.height === "number" ? `${nodeState.height}px` : nodeState.height;
        }
        if (nodeState.selected) {
          element.classList.add("selected");
        } else {
          element.classList.remove("selected");
        }
      });
      return () => {
        stop2();
        stopNodeDrag();
      };
    }
  };
  var flowHandleAttribute = {
    name: "flowHandle",
    attribute: "flow-handle",
    handle: (element, value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      let kind = "source";
      const raw = value.trim();
      if (raw === "source" || raw === "target") {
        kind = raw;
      } else if (raw) {
        try {
          const resolved = runtime.evaluate(element, raw);
          if (resolved === "source" || resolved === "target")
            kind = resolved;
        } catch {
        }
      }
      element.setAttribute("data-flow-handle-type", kind);
      const sideAttr = element.getAttribute("data-flow-side");
      if (sideAttr) {
        element.setAttribute("data-flow-handle-side", sideAttr);
      }
      const viewport = () => element.closest("[data-flow]");
      const toFlow = (cx, cy) => toFlowCoords(viewport(), cx, cy);
      const anchorFlow = (el) => {
        const r = el.getBoundingClientRect();
        return toFlow(r.left + r.width / 2, r.top + r.height / 2);
      };
      const edgesArray = () => {
        const vp2 = viewport();
        if (!vp2)
          return null;
        const svg = vp2.querySelector("[data-flow-edges]");
        const expr = svg?.getAttribute("data-flow-edges-expr") || svg?.getAttribute("data-flow-edges") || "edges";
        try {
          const arr = runtime.evaluate(vp2, expr);
          return Array.isArray(arr) ? arr : null;
        } catch {
          return null;
        }
      };
      let preview = null;
      let srcId = "";
      let start = { x: 0, y: 0 };
      let vp = null;
      const stopHandleDrag = trackPointerDrag(element, {
        onStart: (e) => {
          if (e.button !== 0)
            return false;
          e.stopPropagation();
          e.preventDefault();
          vp = viewport();
          const svg = vp?.querySelector("[data-flow-edges]");
          if (!vp || !svg)
            return false;
          const srcNode = element.closest("[data-flow-node]");
          srcId = srcNode?.id || srcNode?.getAttribute("data-bind-id")?.replace(/^['"]|['"]$/g, "").replace(/^node-/, "") || element.id || "";
          start = anchorFlow(element);
          preview = document.createElementNS(SVG_NS, "path");
          preview.setAttribute("class", "flow-edge flow-edge-preview");
          preview.setAttribute("fill", "none");
          preview.setAttribute("stroke", "currentColor");
          preview.setAttribute("stroke-width", "2");
          preview.setAttribute("stroke-dasharray", "4 4");
          preview.style.pointerEvents = "none";
          svg.appendChild(preview);
        },
        onMove: (ev) => {
          if (!preview)
            return;
          const pt = toFlow(ev.clientX, ev.clientY);
          preview.setAttribute("d", simpleBezier(start.x, start.y, pt.x, pt.y));
        },
        onEnd: (ev) => {
          if (preview) {
            preview.remove();
            preview = null;
          }
          const target = document.elementFromPoint(ev.clientX, ev.clientY);
          const targetNode = target?.closest("[data-flow-node]");
          const tgtId = targetNode?.id || targetNode?.getAttribute("data-bind-id")?.replace(/^['"]|['"]$/g, "").replace(/^node-/, "") || "";
          if (tgtId && tgtId !== srcId) {
            const edges = edgesArray();
            if (edges && !edges.some((ed) => String(ed.source) === String(srcId) && String(ed.target) === String(tgtId))) {
              edges.push({ source: srcId, target: tgtId });
            }
          }
        }
      });
      return () => {
        stopHandleDrag();
      };
    }
  };
  var flowEdgesAttribute = {
    name: "flowEdges",
    attribute: "flow-edges",
    handle: (element, value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      const expr = value.trim() || "edges";
      element.setAttribute("data-flow-edges-expr", expr);
      const flowEl = element.closest("[data-flow]");
      const content = flowEl?.querySelector("[data-flow-viewport], .flow-viewport");
      if (content && element.parentElement !== content) {
        content.insertBefore(element, content.firstChild);
      }
      if (!element.querySelector("#flow-defs")) {
        const defs = document.createElementNS(SVG_NS, "defs");
        defs.id = "flow-defs";
        defs.innerHTML = `
        <marker id="flow-arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <polyline points="0,0 10,5 0,10" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        </marker>
        <marker id="flow-arrow-closed" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" stroke="none" />
        </marker>
      `;
        element.insertBefore(defs, element.firstChild);
      }
      const hasCustomTemplate = element.querySelector("template, path[data-for], path[data-effect]");
      if (hasCustomTemplate)
        return;
      const stop2 = runtime.effect(() => {
        const currentFlow = element.closest("[data-flow]");
        let edgeList = [];
        let nodesList = [];
        try {
          const evaluated = runtime.evaluate(element, expr);
          if (Array.isArray(evaluated))
            edgeList = evaluated;
        } catch {
        }
        try {
          const nodesVal = runtime.evaluate(currentFlow || element, "nodes");
          if (Array.isArray(nodesVal))
            nodesList = nodesVal;
        } catch {
        }
        const nodeMap = /* @__PURE__ */ new Map();
        nodesList.forEach((n) => {
          if (n && n.id !== void 0)
            nodeMap.set(String(n.id), n);
        });
        const existingPaths = /* @__PURE__ */ new Map();
        const existingHitPaths = /* @__PURE__ */ new Map();
        const existingLabels = /* @__PURE__ */ new Map();
        element.querySelectorAll("path.flow-edge[data-edge-key]").forEach((p) => {
          existingPaths.set(p.getAttribute("data-edge-key"), p);
        });
        element.querySelectorAll("path.flow-edge-interaction[data-edge-hit-key]").forEach((p) => {
          existingHitPaths.set(p.getAttribute("data-edge-hit-key"), p);
        });
        element.querySelectorAll("g[data-edge-label-key]").forEach((g) => {
          existingLabels.set(g.getAttribute("data-edge-label-key"), g);
        });
        const activeKeys = /* @__PURE__ */ new Set();
        edgeList.forEach((edge) => {
          const srcId = String(edge.source ?? "");
          const tgtId = String(edge.target ?? "");
          if (!srcId || !tgtId)
            return;
          const key = edge.id || `${srcId}->${tgtId}`;
          activeKeys.add(key);
          let hitPathEl = existingHitPaths.get(key);
          if (!hitPathEl) {
            hitPathEl = document.createElementNS(SVG_NS, "path");
            hitPathEl.setAttribute("class", "flow-edge-interaction");
            hitPathEl.setAttribute("data-edge-hit-key", key);
            hitPathEl.setAttribute("data-flow-nodrag", "");
            hitPathEl.setAttribute("fill", "none");
            hitPathEl.setAttribute("stroke", "transparent");
            hitPathEl.setAttribute("stroke-width", "20");
            element.appendChild(hitPathEl);
          }
          let pathEl = existingPaths.get(key);
          if (!pathEl) {
            pathEl = document.createElementNS(SVG_NS, "path");
            pathEl.setAttribute("class", "flow-edge");
            pathEl.setAttribute("data-edge-key", key);
            pathEl.setAttribute("data-flow-nodrag", "");
            pathEl.setAttribute("fill", "none");
            pathEl.setAttribute("stroke", "currentColor");
            pathEl.setAttribute("stroke-width", "2");
            element.appendChild(pathEl);
          }
          const isAnimated = !!edge.animated;
          if (isAnimated && !pathEl.classList.contains("flow-edge-animated")) {
            pathEl.classList.add("flow-edge-animated");
          } else if (!isAnimated && pathEl.classList.contains("flow-edge-animated")) {
            pathEl.classList.remove("flow-edge-animated");
          }
          const edgeRes = runtime.$flow?.edge?.(srcId, tgtId, {
            type: edge.type || "bezier",
            curvature: edge.curvature,
            borderRadius: edge.borderRadius,
            offset: edge.offset,
            container: currentFlow || void 0,
            nodeMap,
            nodes: nodesList,
            sourceHandle: edge.sourceHandle,
            targetHandle: edge.targetHandle
          });
          if (edgeRes) {
            edge.labelX = edgeRes.labelX;
            edge.labelY = edgeRes.labelY;
            edge.sourceX = edgeRes.sourceX;
            edge.sourceY = edgeRes.sourceY;
            edge.targetX = edgeRes.targetX;
            edge.targetY = edgeRes.targetY;
            edge.sourceSide = edgeRes.sourceSide;
            edge.targetSide = edgeRes.targetSide;
          }
          const isSelected = !!edge.selected;
          if (isSelected && !pathEl.classList.contains("selected")) {
            pathEl.classList.add("selected");
          } else if (!isSelected && pathEl.classList.contains("selected")) {
            pathEl.classList.remove("selected");
          }
          const handleEdgeClick = (ev) => {
            ev.stopPropagation();
            ev.preventDefault();
            if (Array.isArray(nodesList)) {
              nodesList.forEach((n) => {
                n.selected = false;
              });
            }
            try {
              let found = false;
              let curr = element;
              while (curr) {
                const sym = Object.getOwnPropertySymbols(curr).find((s) => s.toString().includes("local_scopes"));
                if (sym && Array.isArray(curr[sym])) {
                  for (const scope of curr[sym]) {
                    if (scope && Array.isArray(scope.edges)) {
                      scope.edges.forEach((item) => {
                        item.selected = item.id === edge.id;
                      });
                      scope.edges = [...scope.edges];
                      if ("activeEdge" in scope) {
                        const matched = scope.edges.find((e) => e.id === edge.id) || edge;
                        scope.activeEdge = {
                          ...matched,
                          labelX: edge.labelX ?? matched.labelX,
                          labelY: edge.labelY ?? matched.labelY,
                          sourceX: edge.sourceX ?? matched.sourceX,
                          sourceY: edge.sourceY ?? matched.sourceY,
                          targetX: edge.targetX ?? matched.targetX,
                          targetY: edge.targetY ?? matched.targetY,
                          sourceSide: edge.sourceSide ?? matched.sourceSide,
                          targetSide: edge.targetSide ?? matched.targetSide,
                          selected: true
                        };
                      }
                      if (Array.isArray(scope.nodes)) {
                        scope.nodes.forEach((n) => {
                          n.selected = false;
                        });
                      }
                      found = true;
                      break;
                    }
                  }
                }
                if (found)
                  break;
                curr = curr.parentElement;
              }
            } catch {
            }
            const edgePayload = {
              ...edge,
              labelX: edge.labelX ?? 0,
              labelY: edge.labelY ?? 0,
              sourceX: edge.sourceX ?? 0,
              sourceY: edge.sourceY ?? 0,
              targetX: edge.targetX ?? 0,
              targetY: edge.targetY ?? 0,
              sourceSide: edge.sourceSide,
              targetSide: edge.targetSide,
              selected: true
            };
            try {
              const targetEl = element.closest("[data-signal]") || currentFlow || element;
              runtime.evaluate(targetEl, `
              if (typeof activeEdge !== 'undefined') {
                activeEdge = activeEdgePayload;
              }
              if (typeof edges !== 'undefined' && Array.isArray(edges)) {
                edges.forEach(e => { e.selected = (e.id === activeEdgePayload.id); });
                edges = [...edges];
              }
            `, { activeEdgePayload: edgePayload });
            } catch {
            }
          };
          if (!hitPathEl.__flowEdgeClickBound) {
            hitPathEl.__flowEdgeClickBound = true;
            hitPathEl.addEventListener("click", handleEdgeClick);
            hitPathEl.addEventListener("pointerdown", (e) => e.stopPropagation());
          }
          if (!pathEl.__flowEdgeClickBound) {
            pathEl.__flowEdgeClickBound = true;
            pathEl.addEventListener("click", handleEdgeClick);
            pathEl.addEventListener("pointerdown", (e) => e.stopPropagation());
          }
          const d = edgeRes?.d || (typeof edgeRes === "string" ? edgeRes : "");
          if (d && hitPathEl.getAttribute("d") !== d) {
            hitPathEl.setAttribute("d", d);
          }
          if (d && pathEl.getAttribute("d") !== d) {
            pathEl.setAttribute("d", d);
          }
          if (edge.markerEnd) {
            const markerId = edge.markerEnd === "arrowclosed" ? "url(#flow-arrow-closed)" : "url(#flow-arrow)";
            if (pathEl.getAttribute("marker-end") !== markerId) {
              pathEl.setAttribute("marker-end", markerId);
            }
          } else if (pathEl.hasAttribute("marker-end")) {
            pathEl.removeAttribute("marker-end");
          }
          if (edge.label && edgeRes?.labelX !== void 0) {
            let labelG = existingLabels.get(key);
            if (!labelG) {
              labelG = document.createElementNS(SVG_NS, "g");
              labelG.setAttribute("class", "flow-edge-label-group");
              labelG.setAttribute("data-edge-label-key", key);
              labelG.setAttribute("data-flow-nodrag", "");
              const labelBg = document.createElementNS(SVG_NS, "rect");
              labelBg.setAttribute("class", "flow-edge-label-bg");
              labelBg.setAttribute("x", "-32");
              labelBg.setAttribute("y", "-10");
              labelBg.setAttribute("width", "64");
              labelBg.setAttribute("height", "20");
              const labelText = document.createElementNS(SVG_NS, "text");
              labelText.setAttribute("class", "flow-edge-label-text");
              labelText.textContent = String(edge.label);
              labelG.appendChild(labelBg);
              labelG.appendChild(labelText);
              element.appendChild(labelG);
            } else {
              const textEl = labelG.querySelector("text");
              if (textEl && textEl.textContent !== edge.label)
                textEl.textContent = edge.label;
            }
            if (isSelected && !labelG.classList.contains("selected")) {
              labelG.classList.add("selected");
            } else if (!isSelected && labelG.classList.contains("selected")) {
              labelG.classList.remove("selected");
            }
            if (!labelG.__flowLabelClickBound) {
              labelG.__flowLabelClickBound = true;
              labelG.addEventListener("click", handleEdgeClick);
              labelG.addEventListener("pointerdown", (e) => e.stopPropagation());
            }
            const transformStr = `translate(${edgeRes.labelX}, ${edgeRes.labelY})`;
            if (labelG.getAttribute("transform") !== transformStr) {
              labelG.setAttribute("transform", transformStr);
            }
          }
        });
        existingHitPaths.forEach((p, k) => {
          if (!activeKeys.has(k))
            p.remove();
        });
        existingPaths.forEach((p, k) => {
          if (!activeKeys.has(k))
            p.remove();
        });
        existingLabels.forEach((g, k) => {
          if (!activeKeys.has(k))
            g.remove();
        });
      });
      return () => {
        stop2();
        element.removeAttribute("data-flow-edges-expr");
      };
    }
  };
  var flowResizerAttribute = {
    name: "flowResizer",
    attribute: "flow-resizer",
    handle: (element, _value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      const nodeEl = element.closest("[data-flow-node]");
      if (!nodeEl)
        return;
      element.classList.add("flow-resizer");
      const directions = ["nw", "ne", "se", "sw", "n", "s", "e", "w"];
      const handleClassMap = {
        nw: "top-left",
        ne: "top-right",
        se: "bottom-right",
        sw: "bottom-left",
        n: "top",
        s: "bottom",
        e: "right",
        w: "left"
      };
      directions.forEach((dir2) => {
        if (!element.querySelector(`.flow-resize-handle.${handleClassMap[dir2]}`)) {
          const h = document.createElement("div");
          h.className = `flow-resize-handle ${handleClassMap[dir2]}`;
          h.setAttribute("data-flow-nodrag", "");
          h.setAttribute("data-direction", dir2);
          element.appendChild(h);
        }
      });
      let dir = "se";
      let zoom = 1;
      let nodeState = null;
      let initialPos = { x: 0, y: 0 };
      let initialWidth = 176;
      let initialHeight = 90;
      let vp = void 0;
      const stopResizerDrag = trackPointerDrag(element, {
        onStart: (e) => {
          const handle = e.target.closest(".flow-resize-handle");
          if (!handle || e.button !== 0)
            return false;
          e.stopPropagation();
          e.preventDefault();
          dir = handle.getAttribute("data-direction") || "se";
          const flowEl = element.closest("[data-flow]");
          vp = flowEl?.__flowViewport;
          zoom = vp?.zoom || 1;
          const nodeExpr = nodeEl.getAttribute("data-flow-node") || "";
          try {
            nodeState = runtime.evaluate(nodeEl, nodeExpr);
          } catch {
            nodeState = null;
          }
          if (!nodeState)
            return false;
          initialPos = nodeState.position ? { ...nodeState.position } : { x: nodeState.x || 0, y: nodeState.y || 0 };
          initialWidth = nodeState.width || nodeEl.offsetWidth || 176;
          initialHeight = nodeState.height || nodeEl.offsetHeight || 90;
        },
        onMove: (_ev, delta) => {
          if (!nodeState)
            return;
          const dx = delta.dx / zoom;
          const dy = delta.dy / zoom;
          let newW = initialWidth;
          let newH = initialHeight;
          let newX = initialPos.x;
          let newY = initialPos.y;
          if (dir.includes("e"))
            newW = Math.max(80, initialWidth + dx);
          if (dir.includes("w")) {
            const clamped = Math.max(80, initialWidth - dx);
            newX = initialPos.x + (initialWidth - clamped);
            newW = clamped;
          }
          if (dir.includes("s"))
            newH = Math.max(40, initialHeight + dy);
          if (dir.includes("n")) {
            const clamped = Math.max(40, initialHeight - dy);
            newY = initialPos.y + (initialHeight - clamped);
            newH = clamped;
          }
          nodeState.width = newW;
          nodeState.height = newH;
          if (nodeState.position) {
            nodeState.position.x = newX;
            nodeState.position.y = newY;
          } else {
            nodeState.x = newX;
            nodeState.y = newY;
          }
        }
      });
      return () => {
        stopResizerDrag();
      };
    }
  };
  var flowMinimapAttribute = {
    name: "flowMinimap",
    attribute: "flow-minimap",
    handle: (element, _value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      let svg;
      if (element instanceof SVGSVGElement) {
        svg = element;
      } else {
        element.classList.add("flow-minimap");
        let existing = element.querySelector("svg.flow-minimap-svg");
        if (!existing) {
          existing = document.createElementNS(SVG_NS, "svg");
          existing.setAttribute("class", "flow-minimap-svg");
          element.appendChild(existing);
        }
        svg = existing;
      }
      const flowEl = element.closest("[data-flow]");
      let minimapBounds = null;
      let currentViewScale = 1;
      let minX = 0;
      let minY = 0;
      const updatePanFromMinimap = (clientX, clientY) => {
        if (!minimapBounds || !flowEl)
          return;
        const vp = flowEl.__flowViewport;
        if (!vp)
          return;
        const px = clientX - minimapBounds.left;
        const py = clientY - minimapBounds.top;
        const flowX = minX + px * currentViewScale;
        const flowY = minY + py * currentViewScale;
        const containerW = flowEl.clientWidth || 800;
        const containerH = flowEl.clientHeight || 600;
        vp.x = containerW / 2 - flowX * (vp.zoom || 1);
        vp.y = containerH / 2 - flowY * (vp.zoom || 1);
      };
      const stopMinimapDrag = trackPointerDrag(svg, {
        onStart: (e) => {
          if (e.button !== 0)
            return false;
          e.stopPropagation();
          e.preventDefault();
          minimapBounds = svg.getBoundingClientRect();
          updatePanFromMinimap(e.clientX, e.clientY);
        },
        onMove: (e) => {
          updatePanFromMinimap(e.clientX, e.clientY);
        }
      });
      const stop2 = runtime.effect(() => {
        if (!flowEl)
          return;
        const vp = flowEl.__flowViewport;
        let nodesList = [];
        try {
          nodesList = runtime.evaluate(flowEl, "nodes") || [];
        } catch {
          nodesList = [];
        }
        const containerW = flowEl.clientWidth || 800;
        const containerH = flowEl.clientHeight || 600;
        const z = vp?.zoom || 1;
        const viewBB = {
          x: -(vp?.x || 0) / z,
          y: -(vp?.y || 0) / z,
          width: containerW / z,
          height: containerH / z
        };
        let bMinX = viewBB.x;
        let bMinY = viewBB.y;
        let bMaxX = viewBB.x + viewBB.width;
        let bMaxY = viewBB.y + viewBB.height;
        nodesList.forEach((n) => {
          const p = n.position || n;
          const nx = p.x || 0;
          const ny = p.y || 0;
          const nw = n.w || n.width || 176;
          const nh = n.h || n.height || 90;
          bMinX = Math.min(bMinX, nx);
          bMinY = Math.min(bMinY, ny);
          bMaxX = Math.max(bMaxX, nx + nw);
          bMaxY = Math.max(bMaxY, ny + nh);
        });
        const pad = 40;
        minX = bMinX - pad;
        minY = bMinY - pad;
        const totalW = bMaxX - bMinX + pad * 2;
        const totalH = bMaxY - bMinY + pad * 2;
        svg.setAttribute("viewBox", `${minX} ${minY} ${totalW} ${totalH}`);
        currentViewScale = totalW / (svg.clientWidth || 200);
        const existingNodeRects = /* @__PURE__ */ new Map();
        svg.querySelectorAll("rect.flow-minimap-node").forEach((r) => {
          const id = r.getAttribute("data-node-id");
          if (id)
            existingNodeRects.set(id, r);
        });
        const activeIds = /* @__PURE__ */ new Set();
        let lens = svg.querySelector("rect.flow-minimap-lens");
        nodesList.forEach((n) => {
          const id = String(n.id ?? "");
          if (!id)
            return;
          activeIds.add(id);
          const p = n.position || n;
          const nx = p.x || 0;
          const ny = p.y || 0;
          const nw = n.w || n.width || 176;
          const nh = n.h || n.height || 90;
          let rect = existingNodeRects.get(id);
          if (!rect) {
            rect = document.createElementNS(SVG_NS, "rect");
            rect.setAttribute("class", "flow-minimap-node");
            rect.setAttribute("data-node-id", id);
            svg.insertBefore(rect, lens || null);
          }
          rect.setAttribute("x", String(nx));
          rect.setAttribute("y", String(ny));
          rect.setAttribute("width", String(nw));
          rect.setAttribute("height", String(nh));
        });
        existingNodeRects.forEach((r, id) => {
          if (!activeIds.has(id))
            r.remove();
        });
        if (!lens) {
          lens = document.createElementNS(SVG_NS, "rect");
          lens.setAttribute("class", "flow-minimap-lens");
          svg.appendChild(lens);
        }
        lens.setAttribute("x", String(viewBB.x));
        lens.setAttribute("y", String(viewBB.y));
        lens.setAttribute("width", String(viewBB.width));
        lens.setAttribute("height", String(viewBB.height));
      });
      return () => {
        stop2();
        stopMinimapDrag();
      };
    }
  };
  var flowSideAttribute = {
    name: "flowSide",
    attribute: "flow-side",
    handle: (element, value, runtime) => {
      let side = value.trim();
      if (side) {
        try {
          const resolved = runtime.evaluate(element, side);
          if (typeof resolved === "string")
            side = resolved;
        } catch {
        }
      }
      if (side) {
        element.setAttribute("data-flow-handle-side", side);
      }
    }
  };
  var flowNoDragAttribute = {
    name: "flowNoDrag",
    attribute: "flow-nodrag",
    handle: () => {
    }
  };
  var flowGridAttribute = {
    name: "flowGrid",
    attribute: "flow-grid",
    handle: () => {
    }
  };
  var flowSnapAttribute = {
    name: "flowSnap",
    attribute: "flow-snap",
    handle: () => {
    }
  };
  var flowNodeToolbarAttribute = {
    name: "flowNodeToolbar",
    attribute: "flow-node-toolbar",
    handle: (element, value) => {
      ensureFlowStyles(element.getRootNode());
      const position = value ? value.trim() : "top";
      element.classList.add("flow-node-toolbar", `flow-node-toolbar-${position}`);
      element.setAttribute("data-flow-nodrag", "");
    }
  };
  var flowEdgeToolbarAttribute = {
    name: "flowEdgeToolbar",
    attribute: "flow-edge-toolbar",
    handle: (element, _value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      element.setAttribute("data-flow-nodrag", "");
      const stop2 = runtime.effect(() => {
        let active = null;
        try {
          active = runtime.evaluate(element, "activeEdge");
        } catch {
        }
        if (active && (active.labelX !== void 0 || active.labelY !== void 0)) {
          const lx = Number(active.labelX) || 0;
          const ly = Number(active.labelY) || 0;
          element.style.left = `${lx}px`;
          element.style.top = `${ly}px`;
          element.style.transform = "translate(-50%, -140%)";
        }
      });
      return () => {
        stop2();
      };
    }
  };
  var flowEdgeReconnectAttribute = {
    name: "flowEdgeReconnect",
    attribute: "flow-edge-reconnect",
    handle: (element, value, runtime) => {
      ensureFlowStyles(element.getRootNode());
      const terminal = value ? value.trim() : "target";
      element.classList.add("flow-edge-reconnect-handle");
      element.setAttribute("data-flow-nodrag", "");
      let preview = null;
      let staticPt = { x: 0, y: 0 };
      let flowEl = null;
      const stopDrag = trackPointerDrag(element, {
        onStart: (e) => {
          if (e.button !== 0)
            return false;
          e.stopPropagation();
          e.preventDefault();
          flowEl = element.closest("[data-flow]");
          const svg = flowEl?.querySelector("[data-flow-edges]");
          if (!flowEl || !svg)
            return false;
          let edge = null;
          try {
            edge = runtime.evaluate(element, "activeEdge");
          } catch {
            edge = null;
          }
          if (!edge)
            return false;
          staticPt = terminal === "target" ? { x: edge.sourceX || 0, y: edge.sourceY || 0 } : { x: edge.targetX || 0, y: edge.targetY || 0 };
          preview = document.createElementNS(SVG_NS, "path");
          preview.setAttribute("class", "flow-edge flow-edge-preview selected");
          preview.setAttribute("fill", "none");
          preview.setAttribute("stroke", "currentColor");
          preview.setAttribute("stroke-width", "2.5");
          preview.setAttribute("stroke-dasharray", "4 4");
          preview.style.pointerEvents = "none";
          svg.appendChild(preview);
          return true;
        },
        onMove: (ev) => {
          if (!preview || !flowEl)
            return;
          const pt = toFlowCoords(flowEl, ev.clientX, ev.clientY);
          const s = terminal === "target" ? staticPt : pt;
          const t = terminal === "target" ? pt : staticPt;
          preview.setAttribute("d", simpleBezier(s.x, s.y, t.x, t.y));
        },
        onEnd: (ev) => {
          if (preview) {
            preview.remove();
            preview = null;
          }
          const target = document.elementFromPoint(ev.clientX, ev.clientY);
          const targetNode = target?.closest("[data-flow-node]");
          const newId = targetNode?.id || targetNode?.getAttribute("data-bind-id")?.replace(/^['"]|['"]$/g, "").replace(/^node-/, "") || "";
          if (newId) {
            try {
              const edge = runtime.evaluate(element, "activeEdge");
              if (edge) {
                if (terminal === "target" && String(edge.source) !== String(newId)) {
                  edge.target = newId;
                } else if (terminal === "source" && String(edge.target) !== String(newId)) {
                  edge.source = newId;
                }
              }
            } catch {
            }
          }
        }
      });
      const stopPos = runtime.effect(() => {
        let active = null;
        try {
          active = runtime.evaluate(element, "activeEdge");
        } catch {
        }
        if (active) {
          const x = Number(terminal === "target" ? active.targetX : active.sourceX) || 0;
          const y = Number(terminal === "target" ? active.targetY : active.sourceY) || 0;
          element.style.left = `${x}px`;
          element.style.top = `${y}px`;
        }
      });
      return () => {
        stopPos();
        stopDrag();
      };
    }
  };
  var flow_default = flowAttribute;

  // ux/src/modules/attributes/for.ts
  var for_exports = {};
  __export(for_exports, {
    default: () => for_default
  });
  init_debug();
  init_consts();
  var isFlowNode = (n) => n instanceof HTMLElement || n instanceof SVGElement;
  function copyNexusMetadata(src, dest) {
    const srcClasses = nexusClassMap.get(src);
    if (srcClasses) {
      nexusClassMap.set(dest, new Set(srcClasses));
    }
    const srcStyles = nexusStyleMap.get(src);
    if (srcStyles) {
      nexusStyleMap.set(dest, new Set(srcStyles));
    }
    const srcChildren = Array.from(src.children);
    const destChildren = Array.from(dest.children);
    for (let i = 0; i < srcChildren.length; i++) {
      if (srcChildren[i] && destChildren[i]) {
        copyNexusMetadata(srcChildren[i], destChildren[i]);
      }
    }
  }
  var forModule = {
    name: "for",
    attribute: "for",
    handle: (el, value, runtime) => {
      const templateRef = el.getAttribute("data-template");
      const targetTemplate = templateRef ? document.querySelector(templateRef) : null;
      const isTemplate = el instanceof HTMLTemplateElement || !!targetTemplate;
      const blueprint = targetTemplate ? targetTemplate.content : isTemplate ? el.content : el;
      let itemKey = "";
      let indexKey = void 0;
      let itemsExpr = "";
      const inIdx = value.indexOf(" in ");
      if (inIdx === -1) {
        initError("for", `Invalid syntax: ${value}. Expected "item in items"`, el, value);
        return;
      }
      const lhs = value.substring(0, inIdx).trim();
      itemsExpr = value.substring(inIdx + 4).trim();
      if (lhs.startsWith("(") && lhs.endsWith(")")) {
        const inner = lhs.substring(1, lhs.length - 1);
        const commaIdx = inner.indexOf(",");
        if (commaIdx !== -1) {
          itemKey = inner.substring(0, commaIdx).trim();
          indexKey = inner.substring(commaIdx + 1).trim();
        } else {
          itemKey = inner.trim();
        }
      } else {
        itemKey = lhs;
      }
      const anchor = document.createComment(` for: ${value} `);
      el.parentNode?.insertBefore(anchor, el);
      if (!isTemplate) {
        el.style.display = "none";
        el[IS_TEMPLATE_KEY] = true;
      }
      const rawKeyExpr = el.getAttribute("data-key") || el.getAttribute(":key");
      const keyExpr = rawKeyExpr ? rawKeyExpr.trim() : null;
      let fastKeyExtractor = null;
      if (keyExpr) {
        if (keyExpr === itemKey) {
          fastKeyExtractor = (item) => item;
        } else if (indexKey && keyExpr === indexKey) {
          fastKeyExtractor = (_item, index) => index;
        } else if (keyExpr.startsWith(`${itemKey}.`)) {
          const prop = keyExpr.slice(itemKey.length + 1);
          if (/^[a-zA-Z_$][\w$]*$/.test(prop)) {
            fastKeyExtractor = (item) => item != null && typeof item === "object" ? item[prop] : void 0;
          }
        }
      }
      const disposeNodes = (nodes) => {
        nodes.forEach((n) => {
          teardownSubtree(n, true);
          n.parentNode?.removeChild(n);
        });
      };
      const mountedMap = /* @__PURE__ */ new Map();
      const cleanup = runtime.bind(el, itemsExpr, (evaluated) => {
        const items = evaluated;
        if (!Array.isArray(items))
          return;
        const currentKeys = /* @__PURE__ */ new Set();
        const nextNodes = [];
        const newlyCreatedNodes = [];
        for (let index = 0; index < items.length; index++) {
          const item = items[index];
          let key;
          if (fastKeyExtractor) {
            const extracted = fastKeyExtractor(item, index);
            if (extracted !== void 0 && extracted !== null) {
              key = extracted;
            }
          } else if (keyExpr) {
            try {
              const extras = { [itemKey]: item };
              if (indexKey)
                extras[indexKey] = index;
              const evaluatedKey = runtime.evaluate(el, keyExpr, extras);
              if (evaluatedKey !== void 0 && evaluatedKey !== null) {
                key = evaluatedKey;
              }
            } catch {
            }
          }
          if (key === void 0 || key === null) {
            key = item?.id ?? (typeof item === "object" && item !== null ? index : item);
          }
          if (currentKeys.has(key)) {
            key = `${String(key)}__${index}`;
          }
          currentKeys.add(key);
          let nodes = mountedMap.get(key);
          if (!nodes) {
            const clone = isTemplate ? blueprint.cloneNode(true) : blueprint.cloneNode(true);
            if (!isTemplate) {
              copyNexusMetadata(blueprint, clone);
            } else {
              const srcChildren = Array.from(blueprint.childNodes).filter((n) => n instanceof HTMLElement);
              const destChildren = Array.from(clone.childNodes).filter((n) => n instanceof HTMLElement);
              for (let i = 0; i < srcChildren.length; i++) {
                if (srcChildren[i] && destChildren[i]) {
                  copyNexusMetadata(srcChildren[i], destChildren[i]);
                }
              }
            }
            nodes = isTemplate ? Array.from(clone.childNodes).filter(isFlowNode) : [clone];
            for (let ni = 0; ni < nodes.length; ni++) {
              const n = nodes[ni];
              if (isFlowNode(n)) {
                n._ux_key = key;
                n._nexus_key = key;
                const scope = { [itemKey]: item };
                if (indexKey)
                  scope[indexKey] = index;
                addScopeToNode(n, runtime.shallowReactive(scope), el);
                if (!isTemplate) {
                  n.style.display = "";
                  n.removeAttribute("data-for");
                  delete n[IS_TEMPLATE_KEY];
                  if (n[MARKER_KEY] || n[CLEANUP_FUNCTIONS_KEY]) {
                    const cleanClonedMarkers = (target) => {
                      delete target[MARKER_KEY];
                      delete target[CLEANUP_FUNCTIONS_KEY];
                      if (target.childNodes) {
                        target.childNodes.forEach(cleanClonedMarkers);
                      }
                    };
                    cleanClonedMarkers(n);
                  }
                }
                newlyCreatedNodes.push(n);
              }
            }
            mountedMap.set(key, nodes);
          } else {
            for (let ni = 0; ni < nodes.length; ni++) {
              const n = nodes[ni];
              if (isFlowNode(n)) {
                const enhanced = n;
                const stack = enhanced[LOCAL_SCOPES_KEY] || enhanced[DATA_STACK_KEY] || enhanced[Symbol.for("__nexus_local_scopes__")] || enhanced[Symbol.for("__data_stack__")];
                if (stack && stack.length > 0) {
                  const scope = stack[0];
                  if (scope[itemKey] !== item) {
                    scope[itemKey] = item;
                  }
                  if (indexKey && scope[indexKey] !== index) {
                    scope[indexKey] = index;
                  }
                } else {
                  const scope = { [itemKey]: item };
                  if (indexKey)
                    scope[indexKey] = index;
                  addScopeToNode(n, runtime.shallowReactive(scope), el);
                }
              }
            }
          }
          for (let ni = 0; ni < nodes.length; ni++) {
            nextNodes.push(nodes[ni]);
          }
        }
        for (const [key, nodes] of mountedMap.entries()) {
          if (!currentKeys.has(key)) {
            disposeNodes(nodes);
            mountedMap.delete(key);
          }
        }
        const isInitialMount = nextNodes.length === newlyCreatedNodes.length && newlyCreatedNodes.length > 1;
        if (isInitialMount) {
          const fragment = document.createDocumentFragment();
          for (let i = 0; i < nextNodes.length; i++) {
            fragment.appendChild(nextNodes[i]);
          }
          anchor.parentNode?.insertBefore(fragment, anchor);
        } else {
          let expectedBefore = anchor;
          for (let i = nextNodes.length - 1; i >= 0; i--) {
            const node = nextNodes[i];
            if (node.nextSibling !== expectedBefore) {
              if (typeof anchor.parentNode?.moveBefore === "function" && node.parentNode === anchor.parentNode) {
                anchor.parentNode.moveBefore(node, expectedBefore);
              } else {
                anchor.parentNode?.insertBefore(node, expectedBefore);
              }
            }
            expectedBefore = node;
          }
        }
        for (let i = 0; i < newlyCreatedNodes.length; i++) {
          runtime.processElement(newlyCreatedNodes[i], false);
        }
      });
      return () => {
        cleanup?.();
        for (const nodes of mountedMap.values())
          disposeNodes(nodes);
        mountedMap.clear();
        anchor.remove();
      };
    }
  };
  var for_default = forModule;

  // ux/src/modules/attributes/highlight.ts
  var highlight_exports = {};
  __export(highlight_exports, {
    collectHighlightRanges: () => collectHighlightRanges,
    default: () => highlight_default,
    tokenizeSearchQuery: () => tokenizeSearchQuery
  });
  function tokenizeSearchQuery(query) {
    const q = (query || "").trim();
    if (!q)
      return [];
    try {
      const IntlAny = Intl;
      if (typeof Intl !== "undefined" && IntlAny.Segmenter) {
        const seg = new IntlAny.Segmenter("en", { granularity: "word" });
        const out = [];
        for (const s of seg.segment(q)) {
          if (s.isWordLike)
            out.push(s.segment.toLowerCase());
        }
        return out;
      }
    } catch {
    }
    return q.toLowerCase().split(/\s+/).filter(Boolean);
  }
  function normalizeTokens(input, minLength) {
    if (!input)
      return [];
    const raw = Array.isArray(input) ? input : tokenizeSearchQuery(String(input));
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const t = String(raw[i] ?? "").trim().toLowerCase();
      if (t.length >= minLength)
        out.push(t);
    }
    return out;
  }
  function computeScrollTicks(container, ranges) {
    if (ranges.length === 0)
      return [];
    const scrollEl = container.closest(".overflow-y-auto") || container;
    if (!scrollEl)
      return [];
    const scrollRect = scrollEl.getBoundingClientRect();
    const scrollH = scrollEl.scrollHeight;
    if (scrollH <= 0)
      return [];
    const scrollT = scrollEl.scrollTop;
    const ticks = [];
    for (let i = 0; i < ranges.length; i++) {
      const rect = ranges[i].getBoundingClientRect();
      if (!rect || rect.width === 0 && rect.height === 0)
        continue;
      const topInScroll = rect.top - scrollRect.top + scrollT;
      const pct = Math.min(99.5, Math.max(0.5, topInScroll / scrollH * 100));
      if (!ticks.some((t) => Math.abs(t - pct) < 0.8)) {
        ticks.push(Number(pct.toFixed(1)));
      }
    }
    return ticks;
  }
  function collectHighlightRanges(container, tokens) {
    if (typeof document === "undefined" || typeof Range === "undefined" || tokens.length === 0) {
      return [];
    }
    const ranges = [];
    const showText = typeof NodeFilter !== "undefined" ? NodeFilter.SHOW_TEXT : 4;
    const walker = document.createTreeWalker(container, showText, null);
    let node;
    while (node = walker.nextNode()) {
      const text = node.textContent;
      if (!text || !text.trim())
        continue;
      const lowerText = text.toLowerCase();
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        let pos = 0;
        while ((pos = lowerText.indexOf(token, pos)) !== -1) {
          const range = new Range();
          range.setStart(node, pos);
          range.setEnd(node, pos + token.length);
          ranges.push(range);
          pos += token.length;
        }
      }
    }
    return ranges;
  }
  var highlightModule = {
    name: "highlight",
    attribute: "highlight",
    metadata: {
      after: ["signal", "for", "if", "component"]
    },
    handle: (el, value, runtime, parsedAttr) => {
      const defaultName = parsedAttr?.argument || "search-match";
      let timerId = null;
      let activeHighlightName = defaultName;
      let disposed = false;
      const clearHighlight = (name) => {
        try {
          const cssAny = globalThis.CSS;
          cssAny?.highlights?.delete(name);
        } catch {
        }
      };
      const [, effectCleanup] = runtime.elementBoundEffect(el, () => {
        const evaluated = runtime.evaluate(el, value);
        let highlightName = defaultName;
        let rawTokens;
        let includeTicks = false;
        let delayMs = 60;
        let minLength = 2;
        let onUpdate;
        if (typeof evaluated === "string" || Array.isArray(evaluated)) {
          rawTokens = evaluated;
        } else if (evaluated && typeof evaluated === "object") {
          const cfg = evaluated;
          if (cfg.name)
            highlightName = cfg.name;
          rawTokens = cfg.tokens !== void 0 ? cfg.tokens : cfg.query;
          includeTicks = Boolean(cfg.ticks);
          if (typeof cfg.delay === "number" && cfg.delay >= 0)
            delayMs = cfg.delay;
          if (typeof cfg.minLength === "number" && cfg.minLength >= 1)
            minLength = cfg.minLength;
          if (typeof cfg.onUpdate === "function")
            onUpdate = cfg.onUpdate;
        }
        activeHighlightName = highlightName;
        const tokens = normalizeTokens(rawTokens, minLength);
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        if (tokens.length === 0) {
          clearHighlight(highlightName);
          if (onUpdate)
            onUpdate(0, []);
          return;
        }
        const cssAny = globalThis;
        if (!cssAny.CSS?.highlights || typeof cssAny.Highlight !== "function") {
          return;
        }
        const runScan = () => {
          timerId = null;
          if (disposed || !el.isConnected)
            return;
          try {
            const ranges = collectHighlightRanges(el, tokens);
            if (ranges.length > 0) {
              cssAny.CSS.highlights.set(highlightName, new cssAny.Highlight(...ranges));
              const ticks = includeTicks ? computeScrollTicks(el, ranges) : [];
              if (onUpdate)
                onUpdate(ranges.length, ticks);
              el.dispatchEvent(
                new CustomEvent("ux:highlight", {
                  bubbles: true,
                  detail: { name: highlightName, count: ranges.length, ticks }
                })
              );
            } else {
              clearHighlight(highlightName);
              if (onUpdate)
                onUpdate(0, []);
            }
          } catch {
          }
        };
        if (delayMs === 0) {
          runScan();
        } else {
          timerId = setTimeout(runScan, delayMs);
        }
      });
      return () => {
        disposed = true;
        if (timerId !== null) {
          clearTimeout(timerId);
          timerId = null;
        }
        clearHighlight(activeHighlightName);
        effectCleanup?.();
      };
    }
  };
  var highlight_default = highlightModule;

  // ux/src/modules/attributes/html.ts
  var html_exports = {};
  __export(html_exports, {
    default: () => html_default
  });
  var htmlModule = {
    name: "html",
    attribute: "html",
    handle: (el, value, runtime) => {
      let lastContent = Symbol();
      return runtime.bind(el, value, (content) => {
        if (content !== lastContent) {
          lastContent = content;
          const html = content === void 0 || content === null ? "" : String(content);
          teardownSubtree(el, false);
          el.innerHTML = html;
          Array.from(el.children).forEach((child) => {
            if (child instanceof HTMLElement || child instanceof SVGElement) {
              runtime.processElement(child, true);
            }
          });
        }
      });
    }
  };
  var html_default = htmlModule;

  // ux/src/modules/attributes/if.ts
  var if_exports = {};
  __export(if_exports, {
    default: () => if_default
  });
  init_consts();
  var ifModule = {
    name: "if",
    attribute: "if",
    handle: (el, value, runtime) => {
      const parent = el.parentNode;
      if (!parent || parent instanceof DocumentFragment)
        return;
      const anchor = document.createComment(` if: ${value} `);
      parent.insertBefore(anchor, el);
      const isTemplate = el instanceof HTMLTemplateElement;
      const blueprint = isTemplate ? el.content : el;
      if (!isTemplate) {
        el.style.display = "none";
        el[IS_TEMPLATE_KEY] = true;
      }
      let currentNodes = [];
      let isMounted = false;
      const disposeNodes = (nodes) => {
        nodes.forEach((n) => {
          teardownSubtree(n, true);
          n.parentNode?.removeChild(n);
        });
      };
      const mount = () => {
        const clone = blueprint.cloneNode(true);
        if (clone instanceof Element) {
          clone.removeAttribute("data-if");
          delete clone[IS_TEMPLATE_KEY];
          if (clone instanceof HTMLElement || clone instanceof SVGElement) {
            clone.style.removeProperty("display");
          }
          currentNodes = [clone];
        } else {
          currentNodes = Array.from(clone.childNodes);
        }
        currentNodes.forEach((n) => {
          anchor.parentNode?.insertBefore(n, anchor);
          if (n instanceof Element)
            runtime.processElement(n);
        });
      };
      const cleanup = runtime.bind(el, value, (result) => {
        const condition = Boolean(result);
        if (condition) {
          if (!isMounted) {
            mount();
            isMounted = true;
          }
        } else {
          if (isMounted) {
            disposeNodes(currentNodes);
            currentNodes = [];
            isMounted = false;
          }
        }
      });
      return () => {
        cleanup?.();
        disposeNodes(currentNodes);
        currentNodes = [];
        if (anchor.parentNode)
          anchor.remove();
      };
    }
  };
  var if_default = ifModule;

  // ux/src/modules/attributes/import.ts
  var import_exports = {};
  __export(import_exports, {
    default: () => import_default
  });
  init_debug();
  async function readFromIDB(key) {
    const storeName = key.split("/")[0] || "files";
    const result = await getIndexedDBProxy()[storeName].get(key);
    if (!result)
      return null;
    if (typeof result === "string")
      return result;
    if (result.data && typeof result.data === "string")
      return result.data;
    if (result.data instanceof ArrayBuffer)
      return new TextDecoder().decode(result.data);
    return null;
  }
  var assetCache = /* @__PURE__ */ new Map();
  function isVFSUri(str) {
    return /^(idb|fs|https?|wss?):\/\//.test(str);
  }
  async function resolveContent(uri) {
    if (isVFSUri(uri) && uri.startsWith("idb://")) {
      const key = uri.replace(/^idb:\/\//, "");
      return readFromIDB(key);
    }
    try {
      const result = await cacheEngine.fetchWithCache(uri, {
        storage: "local",
        responseType: "text",
        onUpdate: (fresh) => {
          if (typeof fresh === "string") {
            assetCache.set(uri, fresh);
          }
        }
      });
      const text = typeof result === "string" ? result : String(result);
      assetCache.set(uri, text);
      return text;
    } catch {
      return null;
    }
  }
  function parseInlineAttrs(raw) {
    const attrs = {};
    const regex = /([a-z-]+)=["']([^"']+)["']/gi;
    let match;
    while ((match = regex.exec(raw)) !== null) {
      attrs[match[1]] = match[2];
    }
    return attrs;
  }
  function applyAttributes(el, attrs) {
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === "content" || key === "innerText" || key === "textContent" || key === "href" || key === "src")
        return;
      if (value === true)
        el.setAttribute(key, "");
      else if (value === false)
        el.removeAttribute(key);
      else
        el.setAttribute(key, String(value));
    });
  }
  async function importLink(id, payload, cleanupFns5, runtime, el) {
    const items = Array.isArray(payload) ? payload : [payload];
    const tasks = items.map(async (item) => {
      let attrs;
      if (typeof item === "string") {
        const parsed = parseInlineAttrs(item);
        attrs = parsed.href ? parsed : { href: item, rel: "stylesheet" };
      } else {
        attrs = { rel: "stylesheet", ...item };
      }
      const href = attrs.href;
      if (!href)
        return;
      if (href.startsWith("idb://")) {
        const cssText = await resolveContent(href);
        if (cssText) {
          const cleanup = await stylesheet.adoptRawCSS(cssText, `import-${id}-${href}`);
          cleanupFns5.push(cleanup);
          runtime.log(`Nexus Import [${id}]: CSS adopted (idb): ${href}`);
          return;
        }
      }
      await new Promise((resolve) => {
        const existing = document.querySelector(`link[href="${href}"]`);
        if (existing) {
          resolve();
          return;
        }
        const timer = setTimeout(() => {
          resolve();
        }, 2500);
        const link = document.createElement("link");
        applyAttributes(link, attrs);
        link.href = href;
        link.onload = () => {
          clearTimeout(timer);
          resolve();
        };
        link.onerror = () => {
          clearTimeout(timer);
          reportError(new Error(`Nexus Import: Failed to load ${href}`), el);
          resolve();
        };
        (document.head || document.documentElement).appendChild(link);
        runtime.log(`Nexus Import [${id}]: Link tag injected: ${href}`);
      });
    });
    await Promise.all(tasks);
  }
  async function importAdopt(id, payload, cleanupFns5, runtime, _el) {
    const items = Array.isArray(payload) ? payload : [payload];
    const tasks = items.map(async (item) => {
      let href;
      if (typeof item === "string") {
        href = item;
      } else {
        href = item.href;
      }
      if (!href)
        return;
      const cssText = await resolveContent(href);
      if (!cssText)
        return;
      const cleanup = await stylesheet.adoptRawCSS(cssText, `import-adopt-${id}-${href}`);
      cleanupFns5.push(cleanup);
      runtime.log(`Nexus Import [${id}]: CSS adopted (constructable): ${href}`);
    });
    await Promise.all(tasks);
  }
  async function importScript(id, payload, cleanupFns5, runtime, el) {
    const items = Array.isArray(payload) ? payload : [payload];
    const tasks = items.map(async (item) => {
      let attrs = typeof item === "string" ? { src: item } : item;
      if (typeof item === "string" && !attrs.src) {
        attrs = parseInlineAttrs(item);
        if (!attrs.src)
          attrs = { src: item };
      }
      const src = attrs.src;
      if (!src)
        return;
      let finalSrc = src;
      if (src.startsWith("idb://")) {
        const content = await resolveContent(src);
        if (content) {
          const blob = new Blob([content], { type: attrs.type || "text/javascript" });
          const url = URL.createObjectURL(blob);
          finalSrc = url;
          cleanupFns5.push(() => URL.revokeObjectURL(url));
        }
      }
      if (src.includes("tailwindcss/browser") && !document.querySelector("style[data-nexus-tailwind-bridge]")) {
        const tokens = discoverColorTokens();
        const bridge = buildTailwindThemeBridge(tokens);
        if (bridge) {
          const bridgeStyle = document.createElement("style");
          bridgeStyle.setAttribute("type", "text/tailwindcss");
          bridgeStyle.setAttribute("data-nexus-tailwind-bridge", "");
          bridgeStyle.textContent = bridge;
          document.head.appendChild(bridgeStyle);
          cleanupFns5.push(() => bridgeStyle.remove());
          runtime.log(`Nexus Import [${id}]: Tailwind theme bridge injected (${tokens.size} color tokens discovered)`);
        }
      }
      await new Promise((resolve) => {
        const existing = document.querySelector(`script[src="${finalSrc}"]`);
        if (existing) {
          resolve();
          return;
        }
        const script = document.createElement("script");
        applyAttributes(script, attrs);
        script.onload = () => resolve();
        script.onerror = () => {
          reportError(new Error(`Nexus Import: Failed to load script ${src}`), el);
          resolve();
        };
        script.src = finalSrc;
        (document.head || document.documentElement).appendChild(script);
        runtime.log(`Nexus Import [${id}]: Script injected: ${src}`);
      });
    });
    await Promise.all(tasks);
  }
  async function importESModule(id, payload, cleanupFns5, runtime, el) {
    const globalWin = globalThis;
    const targetObj = {};
    try {
      if (Array.isArray(payload)) {
        const modules = await Promise.all(
          payload.map(async (url) => {
            try {
              return await import(
                /* @vite-ignore */
                url
              );
            } catch (err) {
              reportError(new Error(`Nexus Import [${id}]: Failed to import module ${url}: ${err}`), el);
              return {};
            }
          })
        );
        modules.forEach((mod) => {
          Object.assign(targetObj, mod);
        });
      } else if (typeof payload === "object" && payload !== null) {
        const entries = Object.entries(payload);
        await Promise.all(
          entries.map(async ([key, url]) => {
            try {
              const mod = await import(
                /* @vite-ignore */
                url
              );
              targetObj[key] = mod[key] !== void 0 ? mod[key] : mod.default || mod;
            } catch (err) {
              reportError(new Error(`Nexus Import [${id}]: Failed to import module ${url}: ${err}`), el);
            }
          })
        );
      } else if (typeof payload === "string") {
        try {
          const mod = await import(
            /* @vite-ignore */
            payload
          );
          Object.assign(targetObj, mod);
        } catch (err) {
          reportError(new Error(`Nexus Import [${id}]: Failed to import module ${payload}: ${err}`), el);
        }
      }
      globalWin[id] = Object.assign(globalWin[id] || {}, targetObj);
      cleanupFns5.push(() => {
      });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(`nexus:${id.toLowerCase()}-ready`, { detail: globalWin[id] }));
        if (id.toLowerCase() === "cm" || id.toLowerCase() === "codemirror") {
          window.dispatchEvent(new CustomEvent("nexus:cm-ready", { detail: globalWin[id] }));
        }
      }
      runtime.log(`Nexus Import [${id}]: ES module(s) imported into window.${id}`);
    } catch (err) {
      reportError(new Error(`Nexus Import [${id}]: Module import error: ${err}`), el);
    }
  }
  async function importStyle(id, payload, cleanupFns5, runtime, el) {
    const items = Array.isArray(payload) ? payload : [payload];
    const tasks = items.map(async (item) => {
      const attrs = typeof item === "string" ? { content: item } : item;
      const content = attrs.content || (typeof item === "string" ? item : "");
      if (!content && !attrs.href)
        return;
      if (attrs.href) {
        await importLink(id, attrs, cleanupFns5, runtime, el);
        return;
      }
      const cssText = isVFSUri(content) ? await resolveContent(content) : content;
      if (!cssText)
        return;
      const cleanup = await stylesheet.adoptCSS(cssText, `import-style-${id}`);
      cleanupFns5.push(cleanup);
      runtime.log(`Nexus Import [${id}]: Style adopted (ZCZS)`);
    });
    await Promise.all(tasks);
  }
  async function importPattern(id, uri, el, item, cleanupFns5, runtime) {
    const content = await resolveContent(uri);
    if (!content)
      throw new Error(`Pattern not found: ${uri}`);
    const target = item.target ? el.querySelector(item.target) || el : el;
    const position = item.position || "append";
    const wrapper = document.createElement("div");
    wrapper.setAttribute("data-import-pattern", id);
    wrapper.innerHTML = content;
    switch (position) {
      case "replace":
        target.innerHTML = "";
        target.appendChild(wrapper);
        break;
      case "prepend":
        target.insertBefore(wrapper, target.firstChild);
        break;
      case "append":
        target.appendChild(wrapper);
        break;
      case "before":
        target.parentElement?.insertBefore(wrapper, target);
        break;
      case "after":
        target.parentElement?.insertBefore(wrapper, target.nextSibling);
        break;
    }
    cleanupFns5.push(() => wrapper.remove());
    runtime.log(`Nexus Import [${id}]: Pattern loaded from ${uri}`);
  }
  async function importComponent(id, uri, cleanupFns5, runtime) {
    const content = await resolveContent(uri);
    if (!content)
      throw new Error(`Component template not found: ${uri}`);
    const parser = new DOMParser();
    const doc = parser.parseFromString(content, "text/html");
    const templates = doc.querySelectorAll("template[data-component-name]");
    if (templates.length > 0) {
      templates.forEach((template) => {
        const name = template.getAttribute("data-component-name");
        const templateEl = document.createElement("template");
        templateEl.id = `component-${name}`;
        templateEl.innerHTML = template.innerHTML;
        document.body.appendChild(templateEl);
        cleanupFns5.push(() => templateEl.remove());
        runtime.log(`Nexus Import [${id}]: Component "${name}" registered from ${uri}`);
      });
    } else {
      const templateEl = document.createElement("template");
      templateEl.id = `component-${id}`;
      templateEl.innerHTML = content;
      document.body.appendChild(templateEl);
      cleanupFns5.push(() => templateEl.remove());
      runtime.log(`Nexus Import [${id}]: Component registered from ${uri}`);
    }
  }
  var importModule = {
    name: "import",
    attribute: "import",
    handle: (el, expression, runtime) => {
      let activeCleanup = null;
      let hasLastConfig = false;
      let lastConfig = void 0;
      const cloneSnapshot = (v) => {
        if (Array.isArray(v))
          return v.map(cloneSnapshot);
        if (v && typeof v === "object") {
          const out = {};
          for (const [k, val] of Object.entries(v))
            out[k] = cloneSnapshot(val);
          return out;
        }
        return v;
      };
      const stopEffect = runtime.effect(() => {
        const attrExpr = el.getAttribute("data-import") || expression;
        const config = runtime.evaluate(el, attrExpr);
        if (hasLastConfig && deepEqual(config, lastConfig)) {
          el.classList.remove("nexus-loading");
          el.classList.add("nexus-ready");
          el.removeAttribute("data-nexus-loading");
          el.setAttribute("data-nexus-ready", "");
          return;
        }
        hasLastConfig = true;
        lastConfig = cloneSnapshot(config);
        if (activeCleanup) {
          activeCleanup();
          activeCleanup = null;
        }
        const finalize = () => {
          el.classList.remove("nexus-loading");
          el.classList.add("nexus-ready");
          el.removeAttribute("data-nexus-loading");
          el.setAttribute("data-nexus-ready", "");
          runtime.log(`Nexus Import: Assets synchronized.`);
          markExternalStylesSettled();
        };
        el.classList.add("nexus-loading");
        el.setAttribute("data-nexus-loading", "");
        if (!config || typeof config !== "object") {
          finalize();
          return;
        }
        const ids = Object.keys(config);
        if (ids.length === 0) {
          finalize();
          return;
        }
        const iterationCleanupFns = [];
        activeCleanup = () => iterationCleanupFns.forEach((fn) => fn());
        const runImports = async () => {
          const tasks = ids.map(async (id) => {
            const item = config[id];
            try {
              const itemTasks = [];
              if (item.link) {
                itemTasks.push(importLink(id, item.link, iterationCleanupFns, runtime, el));
              }
              if (item.adopt) {
                itemTasks.push(importAdopt(id, item.adopt, iterationCleanupFns, runtime, el));
              }
              if (item.module) {
                itemTasks.push(importESModule(id, item.module, iterationCleanupFns, runtime, el));
              }
              if (item.script) {
                itemTasks.push(importScript(id, item.script, iterationCleanupFns, runtime, el).catch(() => {
                }));
              }
              const stylePayload = item.style || item.theme;
              if (stylePayload) {
                itemTasks.push(importStyle(id, stylePayload, iterationCleanupFns, runtime, el));
              }
              if (item.pattern)
                itemTasks.push(importPattern(id, item.pattern, el, item, iterationCleanupFns, runtime));
              if (item.component)
                itemTasks.push(importComponent(id, item.component, iterationCleanupFns, runtime));
              await Promise.all(itemTasks);
            } catch (e) {
              reportError(new Error(`Nexus Import [${id}]: Error ${e}`), el);
            }
          });
          await Promise.all(tasks);
        };
        runImports().then(finalize).catch(() => finalize());
      });
      return () => {
        stopEffect();
        if (activeCleanup)
          activeCleanup();
      };
    }
  };
  var import_default = importModule;

  // ux/src/modules/attributes/markdown.ts
  var markdown_exports = {};
  __export(markdown_exports, {
    default: () => markdown_default,
    ensureMarkdownStyles: () => ensureMarkdownStyles,
    parseMarkdown: () => parseMarkdown
  });
  var MARKDOWN_BASE_CSS = `[data-markdown]{line-height:1.65;color:inherit;word-break:break-word}[data-markdown] h1,[data-markdown] .nexus-h1{font-size:2rem;font-weight:800;margin-top:2rem;margin-bottom:1rem;letter-spacing:-0.025em;border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent);padding-bottom:0.5rem}[data-markdown] h2,[data-markdown] .nexus-h2{font-size:1.5rem;font-weight:700;margin-top:1.75rem;margin-bottom:0.75rem;border-bottom:1px solid color-mix(in srgb,currentColor 10%,transparent);padding-bottom:0.375rem}[data-markdown] h3,[data-markdown] .nexus-h3{font-size:1.25rem;font-weight:700;margin-top:1.5rem;margin-bottom:0.625rem}[data-markdown] h4,[data-markdown] .nexus-h4{font-size:1.1rem;font-weight:600;margin-top:1.25rem;margin-bottom:0.5rem}[data-markdown] h5,[data-markdown] .nexus-h5{font-size:1rem;font-weight:600;margin-top:1rem;margin-bottom:0.375rem}[data-markdown] h6,[data-markdown] .nexus-h6{font-size:0.875rem;font-weight:600;margin-top:0.75rem;margin-bottom:0.25rem;text-transform:uppercase;letter-spacing:0.05em;opacity:0.7}[data-markdown] .nexus-heading{display:flex;align-items:center}[data-markdown] .nexus-anchor-link{opacity:0;margin-left:0.5rem;text-decoration:none;color:var(--color-primary,#3b82f6);font-family:ui-monospace,monospace;font-size:0.875rem;transition:opacity 0.15s ease}[data-markdown] .nexus-heading:hover .nexus-anchor-link{opacity:0.45}[data-markdown] .nexus-heading .nexus-anchor-link:hover{opacity:1 !important}[data-markdown] p,[data-markdown] .nexus-p{margin-bottom:0.75rem;line-height:1.65;font-size:0.875rem}[data-markdown] a.nexus-link,[data-markdown] a:not([class]){color:var(--color-primary,#3b82f6);text-decoration:underline;text-underline-offset:3px;font-weight:500;transition:color 0.15s ease}[data-markdown] code.nexus-inline-code{font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:0.875em;padding:0.15em 0.35em;border-radius:0.25rem;background-color:color-mix(in srgb,currentColor 8%,transparent);border:1px solid color-mix(in srgb,currentColor 12%,transparent);color:var(--color-primary,#3b82f6)}[data-markdown] .nexus-code-block{position:relative;margin:1rem 0;border-radius:0.75rem;overflow:hidden;border:1px solid color-mix(in srgb,currentColor 12%,transparent);background-color:color-mix(in srgb,currentColor 5%,transparent)}[data-markdown] .nexus-code-header{display:flex;align-items:center;justify-content:space-between;padding:0.375rem 1rem;font-family:ui-monospace,monospace;font-size:0.75rem;background-color:color-mix(in srgb,currentColor 8%,transparent);border-bottom:1px solid color-mix(in srgb,currentColor 8%,transparent);opacity:0.8}[data-markdown] .nexus-code-lang{font-weight:600;text-transform:uppercase;letter-spacing:0.05em}[data-markdown] .nexus-copy-btn{display:inline-flex;align-items:center;gap:0.25rem;background:transparent;border:1px solid color-mix(in srgb,currentColor 15%,transparent);border-radius:0.25rem;padding:0.2rem 0.5rem;font-size:0.75rem;font-family:inherit;color:inherit;cursor:pointer;transition:background 0.15s ease,border-color 0.15s ease}[data-markdown] .nexus-copy-btn:hover{background:color-mix(in srgb,currentColor 10%,transparent)}[data-markdown] .nexus-code-pre{margin:0;padding:1rem;overflow-x:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;font-size:0.875rem;line-height:1.6}[data-markdown] .nexus-blockquote{border-left:4px solid var(--color-primary,#3b82f6);background-color:color-mix(in srgb,var(--color-primary,#3b82f6) 6%,transparent);padding:0.625rem 1rem;margin:1rem 0;font-style:italic;border-radius:0 0.5rem 0.5rem 0;opacity:0.95}[data-markdown] .nexus-alert{display:flex;align-items:flex-start;gap:0.75rem;margin:1rem 0;padding:0.875rem 1rem;border-radius:0.75rem;border:1px solid;box-shadow:0 1px 2px rgba(0,0,0,0.05)}[data-markdown] .nexus-alert-icon{font-size:1.5rem;flex-shrink:0;margin-top:0.125rem}[data-markdown] .nexus-alert-body{flex:1;min-width:0;font-size:0.875rem}[data-markdown] .nexus-alert-title{font-weight:700;margin-bottom:0.125rem}[data-markdown] .nexus-alert-content{line-height:1.6;opacity:0.9}[data-markdown] .nexus-alert-note{background-color:color-mix(in srgb,var(--color-info,#0284c7) 10%,transparent);border-color:color-mix(in srgb,var(--color-info,#0284c7) 30%,transparent);color:var(--color-info-content,inherit)}[data-markdown] .nexus-alert-tip{background-color:color-mix(in srgb,var(--color-success,#16a34a) 10%,transparent);border-color:color-mix(in srgb,var(--color-success,#16a34a) 30%,transparent);color:var(--color-success-content,inherit)}[data-markdown] .nexus-alert-important{background-color:color-mix(in srgb,var(--color-secondary,#9333ea) 10%,transparent);border-color:color-mix(in srgb,var(--color-secondary,#9333ea) 30%,transparent);color:var(--color-secondary-content,inherit)}[data-markdown] .nexus-alert-warning{background-color:color-mix(in srgb,var(--color-warning,#d97706) 10%,transparent);border-color:color-mix(in srgb,var(--color-warning,#d97706) 30%,transparent);color:var(--color-warning-content,inherit)}[data-markdown] .nexus-alert-caution{background-color:color-mix(in srgb,var(--color-error,#dc2626) 10%,transparent);border-color:color-mix(in srgb,var(--color-error,#dc2626) 30%,transparent);color:var(--color-error-content,inherit)}[data-markdown] .nexus-table-wrapper{overflow-x:auto;margin:1rem 0;border-radius:0.75rem;border:1px solid color-mix(in srgb,currentColor 12%,transparent)}[data-markdown] .nexus-table{width:100%;border-collapse:collapse;text-align:left;font-size:0.875rem}[data-markdown] .nexus-table thead tr{background-color:color-mix(in srgb,currentColor 6%,transparent);border-bottom:1px solid color-mix(in srgb,currentColor 12%,transparent)}[data-markdown] .nexus-table th{padding:0.625rem 1rem;font-weight:600;font-size:0.75rem;text-transform:uppercase;letter-spacing:0.05em}[data-markdown] .nexus-table td{padding:0.5rem 1rem;border-bottom:1px solid color-mix(in srgb,currentColor 6%,transparent)}[data-markdown] .nexus-table tbody tr:hover{background-color:color-mix(in srgb,currentColor 4%,transparent)}[data-markdown] .nexus-align-left{text-align:left}[data-markdown] .nexus-align-center{text-align:center}[data-markdown] .nexus-align-right{text-align:right}[data-markdown] ul.nexus-list-ul,[data-markdown] ol.nexus-list-ol{margin:0.75rem 0;padding-left:1.5rem}[data-markdown] li.nexus-list-item,[data-markdown] li.nexus-list-item-ordered{margin-bottom:0.25rem;font-size:0.875rem;line-height:1.6}[data-markdown] ul.nexus-task-list{list-style:none;padding-left:0;margin:0.75rem 0}[data-markdown] .nexus-task-item{display:flex;align-items:flex-start;gap:0.625rem;padding:0.25rem 0;font-size:0.875rem}[data-markdown] .nexus-checkbox{margin-top:0.2rem;accent-color:var(--color-primary,#3b82f6)}[data-markdown] .nexus-task-done{text-decoration:line-through;opacity:0.6}[data-markdown] hr.nexus-divider,[data-markdown] .nexus-divider{border:none;border-top:1px solid color-mix(in srgb,currentColor 12%,transparent);margin:1.5rem 0}[data-markdown] .nexus-img{max-width:100%;height:auto;border-radius:0.75rem;margin:1rem 0;border:1px solid color-mix(in srgb,currentColor 12%,transparent)}`;
  var markdownSheetRef = { sheet: null };
  function ensureMarkdownStyles(root) {
    ensureAdoptedStylesheet(MARKDOWN_BASE_CSS, markdownSheetRef, root);
  }
  var ALERT_CONFIGS = {
    NOTE: ["nexus-alert-note", "material-symbols-light:info-outline", "Note"],
    TIP: ["nexus-alert-tip", "material-symbols-light:lightbulb-outline", "Tip"],
    IMPORTANT: ["nexus-alert-important", "material-symbols-light:priority-high", "Important"],
    WARNING: ["nexus-alert-warning", "material-symbols-light:warning-outline", "Warning"],
    CAUTION: ["nexus-alert-caution", "material-symbols-light:dangerous-outline", "Caution"]
  };
  var escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  var sanitizeMarkdownUrl = (rawUrl) => {
    const trimmed = rawUrl.trim();
    const normalized = trimmed.replace(/[\u0000-\u0020]+/g, "").toLowerCase();
    if (normalized.startsWith("javascript:") || normalized.startsWith("vbscript:") || normalized.startsWith("data:text/html")) {
      return "#";
    }
    return trimmed.replace(/"/g, "&quot;");
  };
  function slugify(text) {
    return text.toLowerCase().replace(/<[^>]*>/g, "").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");
  }
  function parseMarkdown(md) {
    let html = (md || "").replace(/\r\n/g, "\n");
    const codeBlocks = [];
    const inlineCodes = [];
    html = html.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/gim, (_match, rawLang, code) => {
      const id = `%%NEXUS_CODE_BLOCK_${codeBlocks.length}%%`;
      const lang = (rawLang || "text").trim();
      const escaped = escapeHtml(code);
      codeBlocks.push(
        `<div class="nexus-code-block"><div class="nexus-code-header"><span class="nexus-code-lang">${lang}</span><button type="button" class="nexus-copy-btn" data-on-click="navigator.clipboard?.writeText($el.closest('.nexus-code-block')?.querySelector('code')?.textContent || '').then(() => { const s = $el.querySelector('span'); if (s) { s.textContent = 'Copied!'; setTimeout(() => s.textContent = 'Copy', 1500); } })"><svg width="14" height="14" style="display:inline-block; vertical-align: middle;" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg> <span>Copy</span></button></div><pre data-ignore class="nexus-code-pre"><code data-ignore class="language-${lang}">${escaped}</code></pre></div>`
      );
      return id;
    });
    html = html.replace(/`([^`]+)`/g, (_m, code) => {
      const id = `%%NEXUS_INLINE_CODE_${inlineCodes.length}%%`;
      inlineCodes.push(`<code data-ignore class="nexus-inline-code">${escapeHtml(code)}</code>`);
      return id;
    });
    html = html.replace(/(?:^>[^\n]*(?:\n>[^\n]*)*)/gm, (block) => {
      const lines = block.split("\n").map((l) => l.replace(/^>\s?/, ""));
      const alertMatch = lines[0].trim().match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i);
      if (alertMatch) {
        const type = alertMatch[1].toUpperCase();
        const content = lines.slice(1).join("\n").trim();
        const [cls, icon, title] = ALERT_CONFIGS[type] || ALERT_CONFIGS.NOTE;
        return `<div class="nexus-alert ${cls}"><iconify-icon icon="${icon}" class="nexus-alert-icon"></iconify-icon><div class="nexus-alert-body"><div class="nexus-alert-title">${title}</div><div class="nexus-alert-content">${content}</div></div></div>`;
      }
      return `<blockquote class="nexus-blockquote">${lines.join("\n").trim()}</blockquote>`;
    });
    html = html.replace(/(?:^|\n)(\|[^\n]+\|\r?\n\|[ \t\-:|]+\|\r?\n(?:\|[^\n]+\|\r?\n?)+)/g, (_fullMatch, tableBlock) => {
      const rows = tableBlock.trim().split("\n").map((r) => r.trim());
      if (rows.length < 2)
        return tableBlock;
      const parseCells = (row) => row.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
      const headers = parseCells(rows[0]);
      const alignments = parseCells(rows[1]).map(
        (d) => d.startsWith(":") && d.endsWith(":") ? "center" : d.endsWith(":") ? "right" : "left"
      );
      const thead = `<thead><tr>${headers.map((h, i) => `<th class="nexus-align-${alignments[i]}">${h}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${rows.slice(2).map((row) => `<tr>${parseCells(row).map((c, i) => `<td class="nexus-align-${alignments[i]}">${c || ""}</td>`).join("")}</tr>`).join("")}</tbody>`;
      return `

<div class="nexus-table-wrapper"><table class="nexus-table">${thead}${tbody}</table></div>

`;
    });
    html = html.replace(/^(#{1,6})\s+(.*$)/gm, (_m, hashes, title) => {
      const level = hashes.length;
      const cleanTitle = title.trim();
      const slug = slugify(cleanTitle);
      return `

<h${level} id="${slug}" class="nexus-heading nexus-h${level}"><span>${cleanTitle}</span><a href="#${slug}" class="nexus-anchor-link" aria-label="Permalink to ${cleanTitle}">#</a></h${level}>

`;
    });
    html = html.replace(/^(?:---|[*]{3}|_{3})\s*$/gm, '\n\n<hr class="nexus-divider" />\n\n');
    html = html.replace(/^\s*-\s+\[([ xX])\]\s+(.*$)/gm, (_m, check, text) => {
      const isChecked = check.toLowerCase() === "x";
      return `<li class="nexus-task-item"><input type="checkbox" ${isChecked ? "checked" : ""} disabled class="nexus-checkbox" /><span class="${isChecked ? "nexus-task-done" : ""}">${text}</span></li>`;
    });
    html = html.replace(/^\s*[-*+]\s+(.*$)/gm, '<li class="nexus-list-item">$1</li>');
    html = html.replace(/^\s*(\d+)\.\s+(.*$)/gm, '<li class="nexus-list-item-ordered">$2</li>');
    html = html.replace(/(<li class="nexus-list-item">[\s\S]*?<\/li>\s*)+/g, (match) => `

<ul class="nexus-list-ul">
${match}</ul>

`);
    html = html.replace(/(<li class="nexus-list-item-ordered">[\s\S]*?<\/li>\s*)+/g, (match) => `

<ol class="nexus-list-ol">
${match}</ol>

`);
    html = html.replace(/(<li class="nexus-task-item">[\s\S]*?<\/li>\s*)+/g, (match) => `

<ul class="nexus-task-list">
${match}</ul>

`);
    html = html.replace(/~~(.*?)~~/g, '<del class="nexus-del">$1</del>');
    html = html.replace(/\*\*\*(.*?)\*\*\*/g, "<strong><em>$1</em></strong>");
    html = html.replace(/(\*\*|__)(.*?)\1/g, "<strong>$2</strong>");
    html = html.replace(/\*(.*?)\*/g, "<em>$1</em>");
    html = html.replace(/(^|\s)_(.*?)_(\s|$)/g, "$1<em>$2</em>$3");
    html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_m, alt, url) => `<img src="${sanitizeMarkdownUrl(url)}" alt="${escapeHtml(alt)}" class="nexus-img" loading="lazy" />`);
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, text, url) => {
      const safeUrl = sanitizeMarkdownUrl(url);
      const isExt = safeUrl.startsWith("http://") || safeUrl.startsWith("https://");
      return `<a href="${safeUrl}" class="nexus-link"${isExt ? ' target="_blank" rel="noopener noreferrer"' : ""}>${text}</a>`;
    });
    html = html.replace(/(^|[^"'])(https?:\/\/[^\s<]+)/g, '$1<a href="$2" class="nexus-link" target="_blank" rel="noopener noreferrer">$2</a>');
    html = html.split("\n\n").map((block) => {
      const trimmed = block.trim();
      if (!trimmed)
        return "";
      if (/^<(\/?(?:div|h[1-6]|ul|ol|li|table|blockquote|pre|p|hr)|%%NEXUS_CODE_BLOCK_)/i.test(trimmed)) {
        return trimmed;
      }
      return `<p class="nexus-p">${trimmed.replace(/\n/g, "<br />")}</p>`;
    }).filter(Boolean).join("\n\n");
    html = html.replace(/%%NEXUS_INLINE_CODE_(\d+)%%/g, (_match, idx) => inlineCodes[parseInt(idx, 10)]);
    html = html.replace(/%%NEXUS_CODE_BLOCK_(\d+)%%/g, (_match, idx) => codeBlocks[parseInt(idx, 10)]);
    return html;
  }
  var markdownModule = {
    name: "markdown",
    attribute: "markdown",
    handle: (el, value, runtime) => {
      ensureMarkdownStyles(el.getRootNode());
      const cleanupState = () => {
        delete el.__nexusMarkdownDone;
        delete el.__nexusRawSource;
      };
      if (!value && el.__nexusMarkdownDone)
        return cleanupState;
      if (!value)
        el.__nexusMarkdownDone = true;
      if (!el.__nexusRawSource) {
        el.__nexusRawSource = value ? null : el.textContent || el.innerText;
      }
      const initialSource = el.__nexusRawSource;
      const render = (content) => {
        const raw = value ? content : initialSource;
        const mdText = String(raw || "").trim();
        if (!el.classList.contains("nexus-markdown-body")) {
          el.classList.add("nexus-markdown-body");
        }
        const transpiled = parseMarkdown(mdText);
        if (el.innerHTML !== transpiled) {
          el.innerHTML = transpiled;
          el.querySelectorAll(".nexus-copy-btn").forEach((btn) => {
            if (btn instanceof HTMLElement)
              runtime.processElement(btn, true);
          });
        }
      };
      if (value) {
        const effectCleanup = runtime.bind(el, value, render);
        return () => {
          cleanupState();
          if (effectCleanup)
            effectCleanup();
        };
      }
      render();
      return cleanupState;
    }
  };
  var markdown_default = markdownModule;

  // ux/src/modules/attributes/mask.ts
  var mask_exports2 = {};
  __export(mask_exports2, {
    default: () => mask_default2,
    maskModule: () => maskModule
  });

  // ux/src/modules/sprites/mask.ts
  var mask_exports = {};
  __export(mask_exports, {
    default: () => mask_default,
    format: () => format,
    mask: () => mask,
    maskSpriteModule: () => maskSpriteModule
  });
  function stripDown(template, input) {
    const regexes = {
      "9": /[0-9]/,
      "a": /[a-zA-Z]/,
      "*": /[a-zA-Z0-9]/
    };
    let inputIdx = 0;
    let result = "";
    for (let i = 0; i < template.length && inputIdx < input.length; i++) {
      const char = template[i];
      const regex = regexes[char];
      if (regex) {
        while (inputIdx < input.length) {
          if (regex.test(input[inputIdx])) {
            result += input[inputIdx];
            inputIdx++;
            break;
          }
          inputIdx++;
        }
      } else {
        if (input[inputIdx] === char) {
          inputIdx++;
        }
      }
    }
    return result;
  }
  function buildUp(template, stripped) {
    if (!stripped)
      return "";
    let strippedIdx = 0;
    let result = "";
    for (let i = 0; i < template.length && strippedIdx < stripped.length; i++) {
      const char = template[i];
      if (["9", "a", "*"].includes(char)) {
        result += stripped[strippedIdx];
        strippedIdx++;
      } else {
        result += char;
      }
    }
    return result;
  }
  function format(value, template) {
    if (!value || !template)
      return value;
    const stripped = stripDown(template, value);
    return buildUp(template, stripped);
  }
  var mask = {
    format
  };
  var maskSpriteModule = {
    name: "mask",
    key: "$mask",
    sprites: () => mask
  };
  var mask_default = maskSpriteModule;

  // ux/src/modules/attributes/mask.ts
  var maskModule = {
    name: "mask",
    handle(el, value, runtime) {
      if (!(el instanceof HTMLInputElement)) {
        runtime.warn("data-mask only supported on <input> elements.", el);
        return;
      }
      let lastValue = el.value;
      let template = runtime.evaluate(el, value) || value;
      const onInput = () => {
        if (!template) {
          template = runtime.evaluate(el, value) || value;
        }
        if (!template)
          return;
        const cursor = el.selectionStart;
        const unformatted = el.value;
        if (lastValue.length > unformatted.length) {
          lastValue = unformatted;
          return;
        }
        const formatted = format(unformatted, template);
        el.value = formatted;
        lastValue = formatted;
        if (cursor !== null) {
          const newPos = format(unformatted.slice(0, cursor), template).length;
          el.setSelectionRange(newPos, newPos);
        }
      };
      el.addEventListener("input", onInput);
      onInput();
      return () => {
        el.removeEventListener("input", onInput);
      };
    }
  };
  var mask_default2 = maskModule;

  // ux/src/modules/attributes/on.ts
  var on_exports = {};
  __export(on_exports, {
    default: () => on_default
  });
  init_debug();
  var INTERACTIVE_EVENTS = /* @__PURE__ */ new Set([
    "click",
    "dblclick",
    "input",
    "change",
    "submit",
    "keydown",
    "keyup",
    "keypress",
    "pointerdown",
    "pointerup",
    "mousedown",
    "mouseup",
    "touchstart",
    "touchend"
  ]);
  var onModule = {
    name: "on",
    attribute: "on",
    handle: (el, value, runtime, parsedAttr) => {
      const parsed = parsedAttr || runtime.parseAttribute("data-on", runtime, el);
      if (!parsed || !parsed.argument)
        return;
      const eventName = parsed.argument;
      const modifiers = parsed.modifiers;
      try {
        const isInteractive = INTERACTIVE_EVENTS.has(eventName);
        let handler = (e) => {
          const detail = e.detail;
          const extras = {
            $evt: e,
            $detail: detail,
            $newValue: e.target?.value ?? e.target?.checked ?? detail
          };
          if (isInteractive) {
            return scheduler.runWithPriority("user-blocking", () => runtime.evaluate(el, value, extras));
          }
          return runtime.evaluate(el, value, extras);
        };
        let target = el;
        let options = {};
        const targetModifiers = /* @__PURE__ */ new Set(["window", "document", "outside"]);
        const optionModifiers = /* @__PURE__ */ new Set(["passive", "capture"]);
        modifiers.forEach((mod) => {
          const dotIdx = mod.indexOf(".");
          const dashIdx = mod.indexOf("-");
          let modName = mod;
          let fullArg = "";
          if (dotIdx !== -1) {
            modName = mod.slice(0, dotIdx);
            fullArg = mod.slice(dotIdx + 1);
          } else if (dashIdx !== -1) {
            modName = mod.slice(0, dashIdx);
            fullArg = mod.slice(dashIdx + 1);
          }
          if (targetModifiers.has(modName)) {
            if (modName === "window")
              target = window;
            if (modName === "document" || modName === "outside")
              target = document;
            if (modName !== "outside")
              return;
          }
          if (optionModifiers.has(modName)) {
            if (modName === "passive")
              options.passive = true;
            if (modName === "capture")
              options.capture = true;
            return;
          }
          const modifierModule = runtime.getModifier(modName);
          if (modifierModule) {
            const wrapped = modifierModule.handle(handler, el, fullArg, runtime);
            if (typeof wrapped === "function") {
              handler = wrapped;
            }
          }
        });
        target.addEventListener(eventName, handler, options);
        if (eventName === "load" && document.readyState !== "loading" || eventName === "DOMContentLoaded" && document.readyState !== "loading") {
          if (target === window || target === document || target === el) {
            try {
              handler(new Event(eventName));
            } catch {
            }
          }
        }
        return () => target.removeEventListener(eventName, handler, options);
      } catch (e) {
        initError("on", `Failed to attach listener ${eventName}: ${errMsg(e)}`, el, value);
      }
    }
  };
  var on_default = onModule;

  // ux/src/modules/attributes/preserve.ts
  var preserve_exports = {};
  __export(preserve_exports, {
    default: () => preserve_default
  });
  init_consts();
  var preserveModule = {
    name: "preserve",
    attribute: "preserve",
    handle: (el, _value, _runtime) => {
      el.setAttribute(DATA_PRESERVE_ATTR, "true");
      return () => {
      };
    }
  };
  var preserve_default = preserveModule;

  // ux/src/modules/attributes/pwa.ts
  var pwa_exports = {};
  __export(pwa_exports, {
    default: () => pwa_default
  });
  init_debug();
  var pwaModule = {
    name: "pwa",
    attribute: "pwa",
    handle: (el, expression, runtime) => {
      let config;
      try {
        config = runtime.evaluate(el, expression);
      } catch (e) {
        reportError(new Error(`PWA: Evaluation error: ${e}`), el);
        return;
      }
      if (!config)
        return;
      const pwaState = runtime.reactive({
        isOnline: navigator.onLine,
        isInstalled: false,
        updateAvailable: false,
        deferredPrompt: null,
        _waitingWorker: null,
        install: async () => {
          if (!pwaState.deferredPrompt) {
            runtime.log("PWA: No install prompt available yet.");
            return false;
          }
          pwaState.deferredPrompt.prompt();
          const { outcome } = await pwaState.deferredPrompt.userChoice;
          if (outcome === "accepted") {
            pwaState.deferredPrompt = null;
            return true;
          }
          return false;
        },
        update: () => {
          if (pwaState._waitingWorker) {
            pwaState._waitingWorker.postMessage({ type: "SKIP_WAITING" });
            window.location.reload();
          }
        }
      });
      runtime.setGlobalSignal("$pwa", pwaState);
      const cleanupFns5 = [];
      const updateOnlineStatus = () => {
        pwaState.isOnline = navigator.onLine;
      };
      globalThis.addEventListener("online", updateOnlineStatus);
      globalThis.addEventListener("offline", updateOnlineStatus);
      cleanupFns5.push(
        () => globalThis.removeEventListener("online", updateOnlineStatus),
        () => globalThis.removeEventListener("offline", updateOnlineStatus)
      );
      if (config.sw && "serviceWorker" in navigator) {
        navigator.serviceWorker.register(config.sw).then((reg) => {
          runtime.log(`PWA: ServiceWorker registered for scope: ${reg.scope}`);
          if (reg.waiting) {
            pwaState.updateAvailable = true;
            pwaState._waitingWorker = reg.waiting;
          }
          reg.onupdatefound = () => {
            const installingWorker = reg.installing;
            if (installingWorker) {
              installingWorker.onstatechange = () => {
                if (installingWorker.state === "installed" && navigator.serviceWorker.controller) {
                  pwaState.updateAvailable = true;
                  pwaState._waitingWorker = installingWorker;
                }
              };
            }
          };
        }).catch((err) => reportError(new Error(`PWA: ServiceWorker registration failed: ${err}`), el));
        let refreshing = false;
        const onControllerChange = () => {
          if (!refreshing) {
            refreshing = true;
            window.location.reload();
          }
        };
        navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
        cleanupFns5.push(() => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange));
      }
      if (config.themeColor) {
        let meta = document.querySelector('meta[name="theme-color"]');
        if (!meta) {
          meta = document.createElement("meta");
          meta.setAttribute("name", "theme-color");
          document.head.appendChild(meta);
        }
        meta.setAttribute("content", config.themeColor);
      }
      if (config.manifest) {
        let manifestLink = document.querySelector('link[rel="manifest"]');
        if (!manifestLink) {
          manifestLink = document.createElement("link");
          manifestLink.setAttribute("rel", "manifest");
          document.head.appendChild(manifestLink);
        }
        manifestLink.setAttribute("href", config.manifest);
      }
      if (config.icon) {
        let appleIcon = document.querySelector('link[rel="apple-touch-icon"]');
        if (!appleIcon) {
          appleIcon = document.createElement("link");
          appleIcon.setAttribute("rel", "apple-touch-icon");
          document.head.appendChild(appleIcon);
        }
        appleIcon.setAttribute("href", config.icon);
      }
      const onBeforeInstall = (e) => {
        e.preventDefault();
        pwaState.deferredPrompt = e;
      };
      globalThis.addEventListener("beforeinstallprompt", onBeforeInstall);
      cleanupFns5.push(() => globalThis.removeEventListener("beforeinstallprompt", onBeforeInstall));
      const onAppInstalled = () => {
        pwaState.isInstalled = true;
        pwaState.deferredPrompt = null;
      };
      globalThis.addEventListener("appinstalled", onAppInstalled);
      cleanupFns5.push(() => globalThis.removeEventListener("appinstalled", onAppInstalled));
      return () => cleanupFns5.forEach((fn) => fn());
    }
  };
  var pwa_default = pwaModule;

  // ux/src/modules/attributes/raf.ts
  var raf_exports = {};
  __export(raf_exports, {
    default: () => raf_default
  });
  init_debug();
  var rafModule = {
    name: "raf",
    attribute: "on-raf",
    handle: (el, expression, runtime) => {
      let frame;
      let lastTime = performance.now();
      const extras = { $time: 0, $delta: 0 };
      const loop = (time) => {
        const delta = time - lastTime;
        lastTime = time;
        extras.$time = time;
        extras.$delta = delta;
        try {
          runtime.evaluate(el, expression, extras);
        } catch (e) {
          reportError(new Error(`RAF error: ${e}`), el);
          return;
        }
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(frame);
    }
  };
  var raf_default = rafModule;

  // ux/src/modules/attributes/route.ts
  var route_exports = {};
  __export(route_exports, {
    default: () => route_default,
    routeAttributeModule: () => routeAttributeModule
  });
  init_debug();
  var routeAttributeModule = {
    name: "route-attribute",
    attribute: "route",
    // maps to data-route
    handle: (el, routePath, runtime, parsed) => {
      try {
        if (parsed?.argument)
          return;
        const registerOrQueue = (record) => {
          const router = runtime.globalSignals()["router"];
          if (router && router.addRoute) {
            router.addRoute(record);
          } else {
            const pending = runtime._pendingDeclaredRoutes || [];
            pending.push(record);
            runtime._pendingDeclaredRoutes = pending;
          }
        };
        let jsonConfig = null;
        if (routePath && routePath.trim().startsWith("{")) {
          try {
            const evaluated = runtime.evaluate(el, routePath);
            if (evaluated && typeof evaluated === "object") {
              jsonConfig = evaluated;
            }
          } catch {
          }
        }
        if (jsonConfig && Array.isArray(jsonConfig.routes)) {
          const addedRecords = [];
          jsonConfig.routes.forEach((item) => {
            const path = item.route || item.path || "/";
            const component2 = item.path || item.component;
            const isProtected = item.protected === true || item.protected === "yes" || item.shadow === true || item.internal === true;
            const record = {
              path,
              element: el,
              name: item.name,
              component: component2,
              redirect: item.redirect,
              layout: item.layout,
              meta: item.meta || {},
              internal: isProtected,
              source: "declared"
            };
            registerOrQueue(record);
            addedRecords.push(record);
          });
          return () => {
            const router = runtime.globalSignals()["router"];
            if (router && router.removeRoute) {
              addedRecords.forEach((r) => router.removeRoute(r));
            }
          };
        }
        const name = el.getAttribute("data-route-name") || void 0;
        const redirect = el.getAttribute("data-route-redirect") || void 0;
        const layout = el.getAttribute("data-route-layout") || void 0;
        const component = el.getAttribute("data-component") || void 0;
        const metaStr = el.getAttribute("data-route-meta");
        const beforeEnterExpr = el.getAttribute("data-route-before-enter");
        const afterEnterExpr = el.getAttribute("data-route-after-enter");
        const beforeLeaveExpr = el.getAttribute("data-route-before-leave");
        const afterLeaveExpr = el.getAttribute("data-route-after-leave");
        const handlerExpr = el.getAttribute("data-route-handler");
        const shadowAttr = el.getAttribute("data-route-shadow") || el.getAttribute("data-route-protected");
        const internal = el.hasAttribute("data-route-shadow") || el.hasAttribute("data-route-protected") || shadowAttr === "" || shadowAttr === "true" || shadowAttr === "shadow" || shadowAttr === "yes";
        let meta = {};
        if (metaStr) {
          try {
            meta = runtime.evaluate(el, metaStr);
          } catch (e) {
            reportError(new Error(`Invalid data-route-meta: ${e}`), el);
          }
        }
        const readSignal = (dotted) => {
          const parts = String(dotted).split(".");
          let cur = runtime.globalSignals();
          for (const p of parts) {
            if (cur && typeof cur === "object" && p in cur) {
              cur = cur[p];
            } else {
              return void 0;
            }
          }
          return cur;
        };
        const makeHook = (expr) => expr ? (to, from) => runtime.evaluate(el, expr, {
          $to: to,
          $from: from,
          ctx: { to, from, signals: { value: readSignal } }
        }) : void 0;
        const routeRecord = {
          path: routePath,
          element: el,
          name,
          redirect,
          layout,
          component,
          meta,
          internal,
          source: "declared",
          beforeEnter: makeHook(beforeEnterExpr),
          afterEnter: makeHook(afterEnterExpr),
          beforeLeave: makeHook(beforeLeaveExpr),
          afterLeave: makeHook(afterLeaveExpr),
          handler: makeHook(handlerExpr)
        };
        registerOrQueue(routeRecord);
        return () => {
          const router = runtime.globalSignals()["router"];
          if (router && router.removeRoute) {
            router.removeRoute(routeRecord);
          }
        };
      } catch (e) {
        reportError(toError(e), el);
      }
    }
  };
  var route_default = routeAttributeModule;

  // ux/src/modules/attributes/router.ts
  var router_exports = {};
  __export(router_exports, {
    default: () => router_default,
    routerAttributeModule: () => routerAttributeModule
  });
  init_debug();
  init_consts();
  function pathToRegex(path) {
    const keys = [];
    let hasWildcard = false;
    let pattern = path.replace(/:([a-zA-Z0-9_]+)\?/g, (_, key) => {
      keys.push(key);
      return "(?:/([^/]+))?";
    }).replace(/:([a-zA-Z0-9_]+)/g, (_, key) => {
      keys.push(key);
      return "([^/]+)";
    });
    if (pattern.endsWith("*")) {
      hasWildcard = true;
      pattern = pattern.slice(0, -1) + "(.*)";
    } else {
      pattern = pattern.replace(/\*/g, ".*");
    }
    return { regex: new RegExp(`^${pattern}$`), keys, hasWildcard };
  }
  function fillPath(pattern, params) {
    let out = pattern.replace(/:([a-zA-Z0-9_]+)\??/g, (_, key) => params[key] != null ? String(params[key]) : "").replace(/\*$/, () => params.wildcard != null ? String(params.wildcard) : "");
    out = out.replace(/\/{2,}/g, "/");
    if (out.length > 1 && out.endsWith("/"))
      out = out.slice(0, -1);
    return out || "/";
  }
  function findRoute(path, routeList, matchMeta, params) {
    const exact = routeList.find((r) => !r.internal && r.path === path);
    if (exact)
      return exact;
    for (const route of routeList) {
      if (route.internal || !route.path)
        continue;
      const meta = matchMeta.get(route);
      if (!meta || !meta.keys.length && !meta.hasWildcard)
        continue;
      const m = path.match(meta.regex);
      if (m) {
        meta.keys.forEach((key, i) => {
          params[key] = m[i + 1] || "";
        });
        if (meta.hasWildcard)
          params.wildcard = m[meta.keys.length + 1] || "";
        return route;
      }
    }
    return null;
  }
  function autoDetectBasePath() {
    const baseEl = document.querySelector("base[href]");
    if (baseEl && baseEl.href) {
      try {
        const u = new URL(baseEl.href, globalThis.location.href);
        const p = u.pathname;
        return p.endsWith("/") ? p : p + "/";
      } catch {
      }
    }
    const pathname = globalThis.location.pathname;
    const lastSlash = pathname.lastIndexOf("/");
    const lastSeg = pathname.substring(lastSlash + 1);
    if (lastSeg.includes(".")) {
      return pathname.substring(0, lastSlash + 1);
    }
    return "/";
  }
  var routerAttributeModule = {
    name: "router-attribute",
    attribute: "router",
    handle: (el, initConfig, runtime) => {
      try {
        runtime.debug("Initializing data-router on", el);
        const appBase = globalThis.location.href;
        let cfg = {};
        if (initConfig && initConfig.trim()) {
          try {
            const evaluated = runtime.evaluate(el, initConfig);
            if (evaluated && typeof evaluated === "object") {
              cfg = evaluated;
            }
          } catch {
          }
        }
        const mode = cfg.mode === "static" || cfg.mode === "hybrid" ? cfg.mode : "signal";
        const defaultPath = typeof cfg.default === "string" && cfg.default ? cfg.default : null;
        const initialFile = globalThis.location.pathname.split("/").pop() || "";
        const manualBase = document.documentElement.getAttribute("data-router.base-path");
        const basePath = manualBase !== null && manualBase !== "" ? manualBase.endsWith("/") ? manualBase : manualBase + "/" : autoDetectBasePath();
        const pagesDir = typeof cfg.pagesDir === "string" && cfg.pagesDir ? cfg.pagesDir.replace(/\/+$/, "") : "_pages";
        const resolvePagesPath = (ref2, fallback) => {
          const raw = ref2 && ref2.trim() ? ref2.trim() : fallback;
          if (raw.startsWith("/") || raw.startsWith("http"))
            return raw;
          return `/${pagesDir}/${raw.replace(/^\/+/, "")}`;
        };
        const errorPage = resolvePagesPath(cfg.error, "error.html");
        const routerConfig = {
          mode,
          default: defaultPath,
          basePath,
          manifest: typeof cfg.manifest === "string" && cfg.manifest ? cfg.manifest : void 0,
          dynamic: cfg.dynamic === true,
          shadow: cfg.shadow ?? void 0,
          pagesDir,
          error: errorPage
        };
        const stripBase = (pathname) => {
          let p = pathname;
          if (basePath !== "/" && p.startsWith(basePath)) {
            p = p.substring(basePath.length - 1);
          }
          if (!p.startsWith("/"))
            p = "/" + p;
          return p;
        };
        const applyBase = (path) => {
          if (basePath === "/" || basePath === "")
            return path;
          if (path.startsWith("/"))
            return basePath + path.substring(1);
          return basePath + path;
        };
        const normalizeHref = (href) => {
          let resolved;
          try {
            resolved = new URL(href, appBase);
          } catch {
            return href;
          }
          return resolved.pathname + resolved.search + resolved.hash;
        };
        const globToRegex = (glob) => {
          let pattern = glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*\/?/g, "::globstar::").replace(/\*/g, "[^/]*").replace(/::globstar::/g, ".*");
          return new RegExp(`^${pattern}$`);
        };
        const shadowMatch = (path) => {
          const shadows = state.config.shadow;
          if (!shadows)
            return false;
          const globs = Array.isArray(shadows) ? shadows : [shadows];
          return globs.some((g) => globToRegex(g).test(path));
        };
        let cachedManifestUrl = null;
        let cachedManifestList = null;
        const loadManifestEntries = async (manifestUrl) => {
          if (!manifestUrl)
            return [];
          const resolvedManifestUrl = applyBase(manifestUrl);
          if (cachedManifestList && cachedManifestUrl === resolvedManifestUrl) {
            return cachedManifestList;
          }
          try {
            let raw;
            if (runtime.fetch) {
              raw = await runtime.fetch.request(resolvedManifestUrl, { responseType: "text" }, el);
            } else {
              const res = await fetch(resolvedManifestUrl);
              if (!res.ok)
                return [];
              raw = await res.text();
            }
            const parsed = JSON.parse(raw);
            const list = Array.isArray(parsed) ? parsed : parsed.routes ?? [];
            cachedManifestUrl = resolvedManifestUrl;
            cachedManifestList = list;
            return list;
          } catch (e) {
            reportError(new Error(`router: failed to load manifest "${manifestUrl}": ${e}`), el);
            return [];
          }
        };
        const upsertRouteRecord = (rec, entries) => {
          if (rec.path && !rec.matcher) {
            const meta = pathToRegex(rec.path);
            Object.assign(rec, meta);
            rec.matcher = meta.regex;
          }
          if (entries)
            entries.push(rec);
          const existing = routeList.find((r) => rec.name && r.name === rec.name || rec.path && r.path === rec.path);
          const targetRec = existing || rec;
          if (!existing) {
            routeList.push(rec);
          }
          if (rec.matcher && !matchMeta.has(targetRec)) {
            matchMeta.set(targetRec, {
              regex: rec.matcher,
              keys: rec.keys || [],
              hasWildcard: rec.hasWildcard || false
            });
          }
        };
        const buildManifest = async () => {
          const entries = routeList.slice();
          const list = await loadManifestEntries(state.config.manifest);
          for (const entry of list) {
            if (!entry || typeof entry !== "object")
              continue;
            const routePath = entry.route !== void 0 ? entry.route : entry.path || "";
            const compPath = entry.path || entry.component || "";
            const id = entry.id || entry.name || "";
            const isInternal = entry.internal === true || !routePath || shadowMatch(routePath) || shadowMatch(compPath);
            upsertRouteRecord({
              path: routePath,
              element: document.documentElement,
              name: id,
              redirect: entry.redirect,
              layout: entry.layout,
              component: compPath,
              category: entry.category,
              keywords: entry.keywords,
              meta: {
                title: entry.title,
                icon: entry.icon,
                order: entry.order,
                category: entry.category,
                keywords: entry.keywords,
                ...entry.meta || {}
              },
              internal: isInternal,
              source: "manifest"
            }, entries);
          }
          state.manifest = entries.filter((r) => !r.internal).slice();
          state.routes = entries.slice();
        };
        const routeList = [];
        const matchMeta = /* @__PURE__ */ new WeakMap();
        if (Array.isArray(cfg.routes)) {
          for (const r of cfg.routes) {
            if (r && (r.route || r.path)) {
              upsertRouteRecord({
                path: r.route || r.path || "/",
                element: el,
                name: r.id || r.name,
                redirect: r.redirect,
                layout: r.layout,
                component: r.path || r.component,
                meta: r.meta,
                source: "declared"
              });
            }
          }
        }
        const initialRoutes = routeList.map((r) => ({
          id: r.name || r.path,
          name: r.name,
          route: r.path,
          path: r.component || r.path,
          meta: r.meta || {},
          layout: r.layout
        }));
        let state;
        const resolveStaticComponent = (path) => {
          const clean = path.replace(/^\/+/, "");
          if (clean.startsWith("_internal/") || clean.startsWith("_pages/")) {
            const withExt2 = clean.endsWith(".html") || clean.endsWith(".md") ? clean : clean + ".html";
            return applyBase("/" + withExt2);
          }
          const dir = (routerConfig.pagesDir || pagesDir || "_pages").replace(/^\/+|\/+$/g, "");
          const defaultIndex = routerConfig.index || cfg.index || "home.html";
          if (path === "/" || path === "") {
            return applyBase(`/${dir}/${defaultIndex}`);
          }
          const allRoutes = state && state.routes ? state.routes : routeList;
          const matchedRec = allRoutes.find((r) => r.path === path || r.path === "/" + clean);
          if (matchedRec?.component) {
            return applyBase(matchedRec.component);
          }
          if (state && state.pages) {
            const matchedPage = state.pages.find((p) => p.href === path || p.href === "/" + clean);
            if (matchedPage?.path) {
              return applyBase(matchedPage.path);
            }
          }
          if (clean.startsWith("docs/")) {
            const withExt2 = clean.endsWith(".md") ? clean : clean + ".md";
            return applyBase(`/${dir}/${withExt2}`);
          }
          const withExt = clean.endsWith(".html") || clean.endsWith(".md") ? clean : clean + ".html";
          return applyBase(`/${dir}/${withExt}`);
        };
        const buildInfo = (route, path, params, query, hash) => ({
          path,
          params,
          query,
          hash,
          name: route?.name,
          meta: route?.meta,
          component: route?.component,
          layout: route?.layout
        });
        const initialPath = stripBase(globalThis.location.pathname) || "/";
        const initialMatched = routeList.find((r) => r.path === initialPath);
        const hasPendingManifest = Boolean(routerConfig.manifest || cfg.manifest);
        const initialSource = initialMatched?.component || (hasPendingManifest && initialPath !== "/" ? "" : resolveStaticComponent(initialPath));
        const syncTabState = (tabId, source, route, meta) => {
          const curPageTab = state.pageTabs?.find((t) => t && t.id === tabId);
          if (curPageTab) {
            if (source && curPageTab.source !== source) {
              curPageTab.source = source;
              curPageTab.isLoading = true;
              if (curPageTab.linkedContent)
                curPageTab.linkedContent.isLoading = true;
            }
            if (route && curPageTab.route !== route)
              curPageTab.route = route;
            if (meta && Object.keys(meta).length > 0) {
              curPageTab.meta = { ...curPageTab.meta || {}, ...meta };
            }
            state.pageTabs = [...state.pageTabs];
          }
          if (meta && (meta.title !== void 0 || meta.icon !== void 0)) {
            state.tabMeta[tabId] = {
              ...state.tabMeta[tabId] || {},
              ...meta.title !== void 0 ? { title: meta.title } : {},
              ...meta.icon !== void 0 ? { icon: meta.icon } : {}
            };
          }
          const g = runtime.globalSignals ? runtime.globalSignals() : null;
          if (g && Array.isArray(g.tabs)) {
            const tab = g.tabs.find((t) => t && t.id === tabId);
            if (tab) {
              if (source && tab.source !== source)
                tab.source = source;
              if (route && tab.route !== route)
                tab.route = route;
              if (meta && Object.keys(meta).length > 0) {
                tab.meta = { ...tab.meta || {}, ...meta };
              }
            }
          }
        };
        const formatRouteTitle = (path, fallback) => {
          if (!path || path === "/")
            return "Home";
          return path.replace(/^\/+/, "").replace(/\.html$/, "").replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) || (fallback || "Home");
        };
        const findPageDeep = (pages, predicate) => {
          for (const p of pages) {
            if (predicate(p))
              return p;
            if (p.children) {
              const ch = findPageDeep(p.children, predicate);
              if (ch)
                return ch;
            }
          }
          return null;
        };
        state = runtime.reactive({
          path: initialPath,
          params: {},
          query: {},
          hash: globalThis.location.hash,
          loading: false,
          error: null,
          errorCode: null,
          basePath,
          mode,
          route: initialSource,
          layout: initialMatched?.layout ?? null,
          outlet: initialSource,
          meta: initialMatched?.meta || {},
          name: initialMatched?.name ?? null,
          previous: null,
          scrollPosition: { x: 0, y: 0 },
          currentRoute: initialMatched || null,
          routes: initialRoutes,
          pages: [],
          async discoverPages() {
            const pDir = (state.config.pagesDir || pagesDir || "_pages").replace(/^\/+|\/+$/g, "");
            const manifestUrl = state.config.manifest || `/${pDir}/manifest.json`;
            const rawList = await loadManifestEntries(manifestUrl);
            const discovered = [];
            const compareByOrderAndTitle = (a, b) => {
              const aOrder = a.meta?.order;
              const bOrder = b.meta?.order;
              if (aOrder !== void 0 && bOrder !== void 0)
                return aOrder - bOrder;
              if (aOrder !== void 0)
                return -1;
              if (bOrder !== void 0)
                return 1;
              return (a.title || a.href).localeCompare(b.title || b.href);
            };
            const ensureStateRoute = (path, component, name, meta) => {
              if (path && !state.routes.find((r) => r.path === path)) {
                const rec = { path, component, name, meta };
                state.routes.push(rec);
                upsertRouteRecord(rec);
              }
            };
            if (rawList.length > 0) {
              for (const item of rawList) {
                const isObj = typeof item === "object" && item !== null;
                if (isObj && (item.internal === true || item.id === "admin" || item.id === "error")) {
                  continue;
                }
                const isSubmenu = isObj && (item.isSubmenu || item.path === "" || item.route === "");
                const fname = isObj ? item.path?.split("/").pop() || item.id || "" : item;
                const cleanName = isObj ? item.id || item.name || fname.replace(/\.(html|htm|md|markdown)$/i, "") : fname.replace(/\.(html|htm|md|markdown)$/i, "");
                const parent = isObj ? item.parent !== void 0 ? item.parent : item.meta?.parent !== void 0 ? item.meta.parent : cleanName === "home" ? null : "/" : cleanName === "home" ? null : "/";
                const defaultRoute = parent && parent !== "/" ? `${parent.replace(/\/+$/, "")}/${cleanName}` : cleanName === "home" ? "/" : `/${cleanName}`;
                const href = isSubmenu ? "" : isObj ? item.route !== void 0 ? item.route : defaultRoute : defaultRoute;
                const compPath = isSubmenu ? "" : isObj ? item.path || `/${pDir}/${fname}` : `/${pDir}/${fname}`;
                const title = isObj ? item.title || item.meta?.title || "" : "";
                const icon = isObj ? item.icon || item.meta?.icon || "" : "";
                const order = isObj ? item.order !== void 0 ? item.order : item.meta?.order : void 0;
                const category = isObj ? item.category !== void 0 ? item.category : item.meta?.category : void 0;
                const finalTitle = title || formatRouteTitle(href, cleanName);
                const finalIcon = icon || (parent ? void 0 : "material-symbols-light:article-outline");
                const children = [];
                if (isObj && Array.isArray(item.children)) {
                  for (const ch of item.children) {
                    const chObj = typeof ch === "object" && ch !== null;
                    const chName = chObj ? ch.id || ch.name || ch.title || "" : ch;
                    const chHref = chObj ? ch.route || `/${chName}` : `/${chName}`;
                    const chPath = chObj ? ch.path || `/${pDir}/${chName}.html` : `/${pDir}/${chName}.html`;
                    const chTitle = chObj ? ch.title || chName : chName;
                    const chParent = chObj ? ch.parent || href : href;
                    const chMeta = { title: chTitle, parent: chParent };
                    children.push({
                      id: chName,
                      href: chHref,
                      title: chTitle,
                      tabTitle: chTitle,
                      path: chPath,
                      parent: chParent,
                      meta: chMeta
                    });
                    ensureStateRoute(chHref, chPath, chName, chMeta);
                  }
                }
                const itemMeta = { title: finalTitle, icon: finalIcon, order, parent, category: category || void 0, isSubmenu, hidden: isObj && item.hidden === true };
                if (!(isObj && item.hidden === true)) {
                  discovered.push({
                    id: item.id || cleanName,
                    href,
                    title: finalTitle,
                    icon: finalIcon || "",
                    tabTitle: finalTitle,
                    tabIcon: finalIcon || "",
                    path: compPath,
                    parent,
                    category: category || void 0,
                    children: children.length > 0 ? children : void 0,
                    meta: itemMeta
                  });
                }
                ensureStateRoute(href, compPath, cleanName, itemMeta);
              }
              const rootPages = [];
              const attachChild = (nodes, item, targetParentRoute) => {
                const cleanTargetId = targetParentRoute.replace(/^\/+/, "");
                for (const node of nodes) {
                  const nodeId = node.id;
                  if (node.href && node.href === targetParentRoute || nodeId === targetParentRoute || nodeId === cleanTargetId) {
                    node.children = node.children || [];
                    if (!node.children.some((c) => c.href && item.href && c.href === item.href || c.id === item.id)) {
                      node.children.push(item);
                      node.children.sort(compareByOrderAndTitle);
                    }
                    return true;
                  }
                  if (node.children && attachChild(node.children, item, targetParentRoute)) {
                    return true;
                  }
                }
                return false;
              };
              for (const p of discovered) {
                if (!p.parent || p.parent === "/" || p.parent === "") {
                  rootPages.push(p);
                }
              }
              let unattached = discovered.filter((p) => p.parent && p.parent !== "/" && p.parent !== "");
              let maxPasses = 10;
              while (unattached.length > 0 && maxPasses-- > 0) {
                const remaining = [];
                for (const p of unattached) {
                  const parentRoute = p.parent.startsWith("/") ? p.parent : "/" + p.parent;
                  if (!attachChild(rootPages, p, parentRoute) && !attachChild(discovered, p, parentRoute)) {
                    remaining.push(p);
                  }
                }
                if (remaining.length === unattached.length) {
                  rootPages.push(...remaining);
                  break;
                }
                unattached = remaining;
              }
              rootPages.sort(compareByOrderAndTitle);
              discovered.length = 0;
              discovered.push(...rootPages);
            } else {
              const publicRoutes = routeList.filter((r) => {
                const p = r.path || "";
                const comp = r.component || "";
                if (p.startsWith("/_internal") || comp.startsWith("/_internal") || comp.startsWith("_internal/"))
                  return false;
                if (r.name === "error" || r.name === "admin" || r.protected)
                  return false;
                return true;
              });
              for (const r of publicRoutes) {
                const href = r.path || "/";
                const compPath = r.component || (href === "/" ? `/${pDir}/home.html` : `/${pDir}/${href.replace(/^\/+/, "")}.html`);
                const finalTitle = r.meta?.title || r.name || formatRouteTitle(href);
                const finalIcon = r.meta?.icon || "material-symbols-light:article-outline";
                discovered.push({
                  href,
                  title: finalTitle,
                  icon: finalIcon,
                  tabTitle: finalTitle,
                  tabIcon: finalIcon,
                  path: compPath,
                  parent: href === "/" ? null : "/",
                  meta: { title: finalTitle, icon: finalIcon, parent: href === "/" ? null : "/" }
                });
              }
            }
            state.pages = discovered;
            state.lineage = state.getLineage(state.route || state.path);
            const activeTab = state.pageTabs.find((t) => t.id === state.activePageTabId);
            if (activeTab && activeTab.route) {
              const resolvedPage = findPageDeep(state.pages, (p) => p.href === activeTab.route);
              if (resolvedPage && resolvedPage.path && activeTab.source !== resolvedPage.path) {
                activeTab.source = resolvedPage.path;
                if (resolvedPage.title && !activeTab.title)
                  activeTab.title = resolvedPage.title;
                if (resolvedPage.icon && !activeTab.icon)
                  activeTab.icon = resolvedPage.icon;
                state.pageTabs = [...state.pageTabs];
              }
            }
          },
          lineage: [],
          getLineage(targetHref) {
            const raw = targetHref || state.path || state.route || "/";
            const stripped = raw.startsWith("/_pages/") ? raw.slice(8).replace(/\.html$/, "") : raw;
            const currentHref = stripped === "home" || stripped === "/home" || stripped === "" ? "/" : stripped.startsWith("/") ? stripped : `/${stripped}`;
            const chain = [];
            const visited = /* @__PURE__ */ new Set();
            let curr = currentHref;
            while (curr && !visited.has(curr)) {
              visited.add(curr);
              let found = findPageDeep(state.pages, (p) => p.href === curr || p.path === curr);
              if (!found) {
                found = state.routes.find((r) => r.path === curr);
              }
              if (!found && curr === state.route) {
                found = state.activePageTab;
              }
              const title = found?.tabTitle || found?.title || found?.meta?.title || formatRouteTitle(curr);
              const icon = found?.tabIcon || found?.icon || found?.meta?.icon || (curr === "/" ? "material-symbols-light:home-outline" : void 0);
              const parent = found?.parent !== void 0 ? found.parent : found?.meta?.parent !== void 0 ? found.meta.parent : curr === "/" ? null : "/";
              chain.unshift({ title, href: curr, icon });
              if (!parent || curr === "/" || parent === curr) {
                break;
              }
              curr = parent;
            }
            if (chain.length > 0 && chain[0].href !== "/") {
              const homePage = state.pages.find((p) => p.href === "/");
              chain.unshift({
                title: homePage?.title || "Home",
                href: "/",
                icon: homePage?.icon || "material-symbols-light:home-outline"
              });
            }
            return chain.length > 0 ? chain : [{ title: "Home", href: "/", icon: "material-symbols-light:home-outline" }];
          },
          setPageMeta(meta) {
            if (state.activePageTab) {
              state.activePageTab.meta = { ...state.activePageTab.meta, ...meta };
              if (meta.title)
                state.activePageTab.tabTitle = meta.title;
              if (meta.icon)
                state.activePageTab.tabIcon = meta.icon;
            }
            state.lineage = state.getLineage(state.path);
          },
          // Declarative strategy snapshot + resolved manifest.
          config: routerConfig,
          manifest: [],
          // --- First-Class Page Tab Workspaces ---
          pageTabs: [
            {
              id: "tab-0",
              source: initialSource,
              route: initialPath,
              meta: initialMatched?.meta || {},
              isLoading: true
            }
          ],
          activePageTabId: "tab-0",
          pinnedPageTabs: [],
          tabSeq: 0,
          get activePageTab() {
            return this.pageTabs?.find((t) => t && t.id === this.activePageTabId) || null;
          },
          createPageTab(source, route) {
            if (!source && !route)
              return;
            state.tabSeq++;
            const id = "tab-" + state.tabSeq;
            const rawSource = (source || "").trim();
            const rawRoute = (route !== void 0 ? route : "").trim();
            const candidatePath = rawRoute || (!rawSource.endsWith(".html") && !rawSource.endsWith(".md") && !rawSource.startsWith("_components/") ? rawSource : "");
            const matched = candidatePath ? routeList.find((r) => r.path === candidatePath || r.path === stripBase(candidatePath)) || null : rawSource ? routeList.find((r) => r.path === rawSource || r.component === rawSource || r.path === stripBase(rawSource)) || null : null;
            let resolvedSource = rawSource;
            let resolvedRoute = rawRoute;
            let resolvedMeta = {};
            if (matched) {
              resolvedSource = matched.component || resolvedSource || resolveStaticComponent(matched.path);
              resolvedRoute = matched.path;
              resolvedMeta = matched.meta || {};
            } else if (rawSource.startsWith("_components/")) {
              resolvedSource = rawSource;
              resolvedRoute = rawRoute || "";
              resolvedMeta = rawRoute ? routeList.find((r) => r.path === rawRoute)?.meta || {} : { title: "New Tab" };
            } else {
              resolvedSource = rawSource || state.config.newPageTab || "_components/tab-new.html";
              resolvedRoute = rawRoute || (resolvedSource.startsWith("_components/") ? "" : resolvedSource);
            }
            state.tabPaths[id] = resolvedSource.startsWith("_components/") ? "custom-component" : resolvedRoute || resolvedSource;
            if (resolvedMeta.title || resolvedMeta.icon) {
              state.tabMeta[id] = { title: resolvedMeta.title, icon: resolvedMeta.icon };
            }
            state.pageTabs = [...state.pageTabs, { id, source: resolvedSource, route: resolvedRoute, meta: resolvedMeta, isLoading: true }];
            state.activePageTabId = id;
            state.setActiveTab(id);
          },
          switchPageTab(id) {
            state.activePageTabId = id;
            state.setActiveTab(id);
            const tab = state.pageTabs.find((t) => t.id === id);
            if (tab && tab.route && typeof globalThis.history !== "undefined") {
              globalThis.history.replaceState({ pageTabId: id, tabId: id }, "", tab.route);
            }
          },
          closePageTab(id) {
            const wasActive = state.activePageTabId === id;
            state.pageTabs = state.pageTabs.filter((t) => t.id !== id);
            state.pinnedPageTabs = state.pinnedPageTabs.filter((p) => p !== id);
            if (wasActive && state.pageTabs.length > 0) {
              state.switchPageTab(state.pageTabs[0].id);
            }
          },
          duplicatePageTab(id) {
            const srcTab = state.pageTabs.find((t) => t.id === id);
            if (!srcTab)
              return;
            state.tabSeq++;
            const newId = "tab-" + state.tabSeq;
            const source = srcTab.source;
            const route = srcTab.route || "";
            state.tabPaths[newId] = source.startsWith("_components/") ? "custom-component" : state.tabPaths[id] || route;
            state.pageTabs = [...state.pageTabs, { id: newId, source, route, meta: { ...srcTab.meta || {} }, isLoading: true }];
            state.activePageTabId = newId;
            state.setActiveTab(newId);
          },
          pinPageTab(id) {
            if (state.pinnedPageTabs.includes(id)) {
              state.pinnedPageTabs = state.pinnedPageTabs.filter((p) => p !== id);
            } else {
              state.pinnedPageTabs = [...state.pinnedPageTabs, id];
            }
          },
          // Per-tab history bookkeeping (native history is the single store).
          activeTabId: null,
          tabPaths: {},
          tabMeta: {},
          navigate(url, opts) {
            if (url.startsWith("http") || url.startsWith("//")) {
              globalThis.location.href = url;
              return;
            }
            const target = applyBase(url);
            const tabId = opts?.tabId || state.activePageTabId || getActiveTabId() || state.activeTabId || null;
            const cleanPath = stripBase(target);
            const cleanPathname = (cleanPath.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
            const matched = findRoute(cleanPathname, routeList, matchMeta, {}) || routeList.find((r) => r.path === cleanPathname || r.path === cleanPath || r.path === url) || state.routes?.find((r) => r.path === cleanPathname || r.path === cleanPath);
            const isShadow = matched?.internal || shadowMatch(cleanPathname);
            if (tabId) {
              state.tabPaths[tabId] = cleanPathname;
              if (opts?.title !== void 0 || opts?.icon !== void 0) {
                state.tabMeta[tabId] = {
                  ...state.tabMeta[tabId] || {},
                  ...opts?.title !== void 0 ? { title: opts.title } : {},
                  ...opts?.icon !== void 0 ? { icon: opts.icon } : {}
                };
              }
            }
            const _activeId = tabId || state.activePageTabId || getActiveTabId();
            if (_activeId) {
              state.tabPaths[_activeId] = cleanPathname;
              const resolvedSource = matched?.component || resolveStaticComponent(cleanPathname);
              const routeMeta = matched?.meta;
              syncTabState(_activeId, resolvedSource, cleanPathname, {
                ...routeMeta || {},
                ...opts?.title !== void 0 ? { title: opts.title } : {},
                ...opts?.icon !== void 0 ? { icon: opts.icon } : {}
              });
            }
            if (isShadow) {
              updateRoute(target);
              return;
            }
            if ("navigation" in globalThis) {
              globalThis.navigation.navigate(target, {
                history: opts?.replace ? "replace" : "push",
                state: { tabId, scrollY: globalThis.scrollY, title: opts?.title, icon: opts?.icon }
              });
            } else {
              const histState = { tabId, scrollY: globalThis.scrollY, title: opts?.title, icon: opts?.icon };
              if (opts?.replace)
                globalThis.history.replaceState(histState, "", target);
              else
                globalThis.history.pushState(histState, "", target);
              updateRoute(target);
            }
          },
          // Back/forward for a tab. Drives the native history; the popstate /
          // navigation handler resolves which tab the destination belongs to and
          // switches the active tab if it lands on another tab's entry.
          back(_opts) {
            if ("navigation" in globalThis)
              globalThis.navigation.back();
            else
              globalThis.history.back();
          },
          forward(_opts) {
            if ("navigation" in globalThis)
              globalThis.navigation.forward();
            else
              globalThis.history.forward();
          },
          canBack(_tabId) {
            if ("navigation" in globalThis) {
              const nav = globalThis.navigation;
              return nav && typeof nav.canGoBack === "function" ? nav.canGoBack : true;
            }
            return globalThis.history.length > 1;
          },
          canForward(_tabId) {
            if ("navigation" in globalThis) {
              const nav = globalThis.navigation;
              return nav && typeof nav.canGoForward === "function" ? nav.canGoForward : true;
            }
            return globalThis.history.length > 1;
          },
          navigateByName(name, params = {}, query, opts) {
            const route = routeList.find((r) => r.name === name);
            if (!route) {
              reportError(new Error(`navigateByName: no route named "${name}"`), el);
              return;
            }
            let target = fillPath(route.path, params);
            if (query && Object.keys(query).length) {
              target += "?" + state.buildQuery(query);
            }
            state.navigate(target, opts);
          },
          isActive(path, exact = false) {
            const current = state.path;
            if (exact)
              return current === path;
            if (path === "/")
              return current === "/";
            return current === path || current.startsWith(path + "/");
          },
          buildQuery(obj) {
            const usp = new URLSearchParams();
            for (const [k, v] of Object.entries(obj)) {
              if (v != null)
                usp.append(k, String(v));
            }
            return usp.toString();
          },
          addRoute(route) {
            runtime.debug("addRoute called with path:", route.path);
            upsertRouteRecord(route);
            state.routes = routeList.slice();
            queueMicrotask(() => {
              buildManifest();
              updateRoute(globalThis.location.href);
            });
          },
          removeRoute(route) {
            const idx = routeList.indexOf(route);
            if (idx > -1)
              routeList.splice(idx, 1);
            matchMeta.delete(route);
            state.routes = routeList.slice();
            queueMicrotask(() => buildManifest());
          },
          // Intuitive navigate: resolve an ID/name via the manifest or route registry.
          go(target, opts) {
            if (!target)
              return;
            const named = routeList.find((r) => r.name === target || r.path === target) || (Array.isArray(state.routes) ? state.routes.find((r) => r.name === target || r.id === target || r.path === target) : null);
            if (!named) {
              reportError(new Error(`router.go: no route with id "${target}"`), el);
              return;
            }
            if (named.internal || !named.path || named.path === "") {
              const _activeId = opts?.tabId ?? getActiveTabId() ?? state.activePageTabId ?? state.activeTabId ?? null;
              if (_activeId) {
                const comp = named.component || named.path;
                const title = named.meta?.title || named.name;
                const icon = named.meta?.icon;
                syncTabState(_activeId, comp, null, {
                  ...title ? { title } : {},
                  ...icon ? { icon } : {}
                });
              }
              return;
            }
            state.navigate(named.path || named.route, opts);
          },
          // Match a path (default: current) and return the RouteInfo the router
          // would use — without navigating. Useful for guards/preview UI.
          match(path) {
            const p = path ? stripBase(path) : state.path;
            const params = {};
            const matched = findRoute(p, routeList, matchMeta, params);
            if (matched) {
              return buildInfo(matched, p, params, state.query, state.hash);
            }
            if (mode === "static" || mode === "hybrid") {
              return buildInfo(null, p, {}, state.query, state.hash);
            }
            return null;
          },
          // Render the active tab's stored path through the outlet. Tab switching
          // uses a direct synchronous state commit — it skips ALL lifecycle hooks
          // (beforeLeave, beforeEnter, handler, afterEnter) to avoid cascading
          // re-renders and clobbering.
          renderActiveTab() {
            const id = getActiveTabId();
            if (!id)
              return;
            let path = state.tabPaths[id];
            if (!path) {
              path = stripBase(globalThis.location.pathname) || "/";
              state.tabPaths[id] = path;
            }
            if (path === "custom-component") {
              state.route = null;
              state.layout = null;
              publishOutlet(null);
              const _ct = globals.tabs?.find((t) => t.id === id);
              const url = globalThis.location.pathname + globalThis.location.search + globalThis.location.hash;
              suppressNavIntercept = true;
              globalThis.history.replaceState({ tabId: id, scrollY: globalThis.scrollY }, "", url);
              suppressNavIntercept = false;
              return;
            }
            const fakeUrl = new URL(applyBase(path), globalThis.location.origin);
            const switchPath = path;
            const query = {};
            fakeUrl.searchParams.forEach((val, key) => query[key] = val);
            const params = {};
            let matched = findRoute(switchPath, routeList, matchMeta, params);
            let staticComponent = null;
            if (!matched && (mode === "static" || mode === "hybrid")) {
              staticComponent = resolveStaticComponent(switchPath);
            }
            state.path = switchPath;
            state.hash = fakeUrl.hash;
            state.query = query;
            state.params = params;
            state.currentRoute = matched;
            state.meta = matched?.meta ?? {};
            state.name = matched?.name ?? null;
            state.route = matched?.component ?? staticComponent ?? null;
            state.layout = matched?.layout ?? null;
            publishOutlet(state.layout ?? state.route);
            state.error = null;
            commitVisibility(matched);
            if (!matched?.internal && !shadowMatch(switchPath)) {
              const target = applyBase(switchPath);
              const meta = state.tabMeta[id] || {};
              suppressNavIntercept = true;
              globalThis.history.replaceState(
                { tabId: id, scrollY: globalThis.scrollY, title: meta.title, icon: meta.icon },
                "",
                target
              );
              suppressNavIntercept = false;
            }
          },
          // Switch the active tab (also updates the layout's global signal so the
          // tab bar + panels react).
          setActiveTab(id) {
            setActiveTabId(id);
            state.renderActiveTab();
          },
          // Surface a server/HTTP error and render the generic `error` page.
          // A numeric/string code (500/502/503/504…) is published to
          // `#router.errorCode` so a single error page can present the right
          // message. Omit or pass null to clear the error and resume routing.
          setError(code) {
            if (code === void 0 || code === null || code === "") {
              state.error = null;
              state.errorCode = null;
              return;
            }
            state.errorCode = String(code);
            const onErr = globalThis.location.pathname === applyBase("/error");
            if (!onErr) {
              state.navigate("/error", { replace: true });
            }
          },
          // Map an href / name / component URL to its component file URL and
          // fire a (de-duplicated, sticky-cached) fetch so the panel swap is
          // instant on arrival. Driven by the predictive engine for hover-intent
          // pre-warming, and at boot for the known route surface.
          prewarm(ref2) {
            if (!ref2)
              return;
            let url = null;
            if (ref2.startsWith("_") || ref2.startsWith("/_")) {
              url = applyBase(ref2.replace(/^\/+/, ""));
            } else {
              const named = routeList.find((r) => r.name === ref2);
              if (named?.component) {
                url = applyBase(named.component.replace(/^\/+/, ""));
              } else {
                try {
                  const resolved = resolveStaticComponent(stripBase(ref2));
                  const maps = routeList.some(
                    (r) => r.component && r.component.endsWith(resolved.replace(/^\/+/, ""))
                  );
                  if (maps)
                    url = resolved;
                } catch {
                }
              }
            }
            if (!url)
              return;
            try {
              runtime.fetch.request(url, { responseType: "text" }, el);
            } catch {
            }
          }
        });
        const routerSignalName = cfg.signal || "router";
        runtime.setGlobalSignal(routerSignalName, state);
        const pendingRoutes = runtime._pendingDeclaredRoutes;
        if (pendingRoutes && pendingRoutes.length > 0) {
          pendingRoutes.forEach((rec) => state.addRoute(rec));
          runtime._pendingDeclaredRoutes = [];
        }
        const globals = runtime.globalSignals();
        const getActiveTabId = () => typeof globals.activePageTabId === "string" && globals.activePageTabId || typeof globals.activeTabId === "string" && globals.activeTabId || null;
        const setActiveTabId = (id) => {
          runtime.setGlobalSignal("activePageTabId", id);
          runtime.setGlobalSignal("activeTabId", id);
        };
        let tabSwitching = false;
        const stopTabWatch = runtime.watch(
          () => globals.activePageTabId || globals.activeTabId,
          () => {
            if (tabSwitching)
              return;
            try {
              state.renderActiveTab();
            } catch (_e) {
            }
          }
        );
        let suppressNavIntercept = false;
        let previousInfo = null;
        let navToken = 0;
        const runHook = async (hook, to, from) => {
          if (!hook)
            return {};
          try {
            const result = await Promise.resolve(hook(to, from));
            if (result === false)
              return { abort: true };
            if (typeof result === "string")
              return { redirect: result };
            return {};
          } catch (e) {
            state.error = { type: "hook_error", error: e };
            reportError(toError(e), el);
            return { abort: true };
          }
        };
        const shownDisplay = /* @__PURE__ */ new WeakMap();
        const commitVisibility = (matched) => {
          routeList.forEach((r) => {
            if (!r.element || r.element === document.documentElement || r.element === document.body) {
              return;
            }
            const showable = r === matched && !r.component;
            if (showable) {
              if (!shownDisplay.has(r.element)) {
                const inline = r.element.style.display;
                shownDisplay.set(r.element, inline === "none" ? "" : inline);
              }
              runtime.reconcileStyle(r.element, { display: shownDisplay.get(r.element) || "" });
            } else {
              if (!shownDisplay.has(r.element)) {
                const inline = r.element.style.display;
                shownDisplay.set(r.element, inline === "none" ? "" : inline);
              }
              runtime.reconcileStyle(r.element, { display: "none" });
            }
          });
        };
        const restoreScroll = (hash) => {
          const savedScrollY = globalThis.history.state?.scrollY;
          if (savedScrollY !== void 0 && savedScrollY !== null) {
            globalThis.scrollTo(0, savedScrollY);
          } else if (hash) {
            const targetEl = document.getElementById(hash.substring(1));
            if (targetEl)
              targetEl.scrollIntoView();
            else
              globalThis.scrollTo(0, 0);
          } else {
            globalThis.scrollTo(0, 0);
          }
          state.scrollPosition = { x: globalThis.scrollX, y: globalThis.scrollY };
        };
        const publishOutlet = (url) => {
          state.outlet = url;
        };
        const updateRoute = async (fullPath) => {
          const token = ++navToken;
          const url = new URL(fullPath, globalThis.location.origin);
          let path = stripBase(url.pathname);
          if (url.hash && url.hash.startsWith("#/")) {
            path = url.hash.substring(1);
          } else if (!url.hash && initialFile && initialFile !== "404.html" && // Only collapse when the served document is an actual HTML file
          // (e.g. /router.html). A clean route like /profile must NOT be
          // collapsed to "/", or deep links lose their path.
          /\.html?$/i.test(initialFile) && path === "/" + initialFile) {
            path = "/";
          }
          if (defaultPath && path === "/" && defaultPath !== "/") {
            state.navigate(defaultPath, { replace: true });
            return;
          }
          const query = {};
          url.searchParams.forEach((val, key) => query[key] = val);
          const params = {};
          let matched = findRoute(path, routeList, matchMeta, params);
          if (matched) {
            runtime.debug(`Matched route: ${matched.path} via path ${path}`);
          }
          const errorPage2 = state.config.error ?? resolvePagesPath(void 0, "error.html");
          const cleanErrorPath = "/error";
          let staticComponent = null;
          if (!matched && (mode === "static" || mode === "hybrid")) {
            staticComponent = resolveStaticComponent(path);
            if (staticComponent) {
              matched = {
                path,
                component: staticComponent,
                name: path.replace(/^\/+/, "").replace(/[-_]/g, " "),
                meta: {},
                source: "dynamic"
              };
            }
          }
          if (matched && matched.internal && path !== "/") {
            const isDirectAddressBarNav = !suppressNavIntercept && typeof globalThis.location !== "undefined" && stripBase(globalThis.location.pathname) === matched.path;
            if (isDirectAddressBarNav) {
              state.errorCode = "404";
              staticComponent = errorPage2;
              if (typeof globalThis.history !== "undefined") {
                try {
                  globalThis.history.replaceState(null, "", applyBase(cleanErrorPath));
                } catch {
                }
              }
            }
          }
          if (matched && matched.redirect) {
            state.navigate(matched.redirect, { replace: true });
            return;
          }
          if (!matched) {
            matched = routeList.find((r) => r.path === cleanErrorPath) || {
              path: cleanErrorPath,
              name: "error",
              component: errorPage2,
              meta: { title: "Error", icon: "material-symbols-light:error-outline" },
              source: "declared"
            };
            state.errorCode = "404";
            path = cleanErrorPath;
            if (typeof globalThis.history !== "undefined") {
              try {
                globalThis.history.replaceState(null, "", applyBase(cleanErrorPath));
              } catch {
              }
            }
          }
          const toInfo = buildInfo(matched, path, params, query, url.hash);
          const fromRoute = state.currentRoute;
          const fromInfo = previousInfo;
          const prevPath = state.path;
          if (path !== cleanErrorPath && url.pathname !== applyBase(cleanErrorPath)) {
            state.error = null;
            state.errorCode = null;
          }
          state.loading = true;
          if (fromRoute?.beforeLeave) {
            const r = await runHook(fromRoute.beforeLeave, toInfo, fromInfo);
            if (token !== navToken) {
              state.loading = false;
              return;
            }
            if (r.abort) {
              state.loading = false;
              return;
            }
            if (r.redirect) {
              state.loading = false;
              state.navigate(r.redirect, { replace: true });
              return;
            }
          }
          if (matched) {
            if (matched.beforeEnter) {
              const r = await runHook(matched.beforeEnter, toInfo, fromInfo);
              if (token !== navToken) {
                state.loading = false;
                return;
              }
              if (r.abort) {
                state.loading = false;
                return;
              }
              if (r.redirect) {
                state.loading = false;
                state.navigate(r.redirect, { replace: true });
                return;
              }
            }
            if (matched.handler) {
              const h = await runHook(matched.handler, toInfo, fromInfo);
              if (token !== navToken) {
                state.loading = false;
                return;
              }
              if (h.abort) {
                state.loading = false;
                return;
              }
              if (h.redirect) {
                state.loading = false;
                state.navigate(h.redirect, { replace: true });
                return;
              }
            }
          }
          if (token !== navToken) {
            state.loading = false;
            return;
          }
          const outgoingPrevious = fromRoute ? { path: prevPath, meta: fromRoute.meta } : previousInfo ? { path: previousInfo.path, meta: previousInfo.meta } : null;
          state.path = path;
          state.hash = url.hash;
          state.query = query;
          state.params = params;
          state.currentRoute = matched;
          state.meta = matched?.meta ?? {};
          state.name = matched?.name ?? null;
          state.previous = outgoingPrevious;
          state.route = matched?.component ?? null;
          state.layout = matched?.layout ?? null;
          state.lineage = state.getLineage(path);
          publishOutlet(state.layout ?? state.route);
          const _at = state.activePageTabId || getActiveTabId();
          if (_at) {
            const isCustomComp = state.tabPaths[_at] === "custom-component";
            if (!isCustomComp) {
              state.tabPaths[_at] = path;
              const resolvedSource = matched?.component ?? null;
              if (resolvedSource) {
                syncTabState(_at, resolvedSource, path, matched?.meta);
              }
            }
          }
          if (matched || staticComponent) {
            commitVisibility(matched);
            state.error = null;
            state.errorCode = null;
            state.loading = false;
            restoreScroll(url.hash);
            if (path && path !== "/index.html" && path !== errorPage2 && !path.startsWith("/_internal/")) {
              const recent = globals.recent || [];
              const curTab = state.pageTabs.find((t) => t.id === _at);
              const routeTitle = curTab?.meta?.title || curTab?.linkedContent?.meta?.title || matched?.meta?.title || path.replace(/^\//, "").replace(/-/g, " ");
              const routeIcon = curTab?.meta?.icon || curTab?.linkedContent?.meta?.icon || matched?.meta?.icon || "material-symbols-light:article-outline";
              const entry = { path, title: routeTitle, icon: routeIcon };
              const next = [entry, ...recent.filter((r) => r.path !== path && r.path !== "/index.html")].slice(0, 5);
              runtime.setGlobalSignal("recent", next);
            }
            if (matched) {
              queueMicrotask(async () => {
                await runHook(matched.afterEnter, toInfo, fromInfo);
                if (fromRoute && fromRoute !== matched) {
                  await runHook(fromRoute.afterLeave, toInfo, fromInfo);
                }
              });
            }
            previousInfo = toInfo;
          } else {
            state.loading = false;
            const onErrorPage = path === cleanErrorPath || url.pathname === applyBase(cleanErrorPath);
            if (onErrorPage) {
              staticComponent = errorPage2;
              commitVisibility(null);
              state.route = staticComponent;
              publishOutlet(staticComponent);
            }
          }
        };
        const onNavigate = (e) => {
          if (suppressNavIntercept)
            return;
          if (!e.canIntercept || e.hashChange || e.downloadRequest !== null) {
            return;
          }
          const url = new URL(e.destination.url);
          if (url.origin !== globalThis.location.origin)
            return;
          const destState = e.destination?.state;
          const destTab = destState && (typeof destState.pageTabId === "string" ? destState.pageTabId : typeof destState.tabId === "string" ? destState.tabId : null);
          if (destTab && destTab !== state.activePageTabId) {
            state.switchPageTab(destTab);
          }
          if (destTab && destState && (destState.title !== void 0 || destState.icon !== void 0)) {
            syncTabState(destTab, null, null, { title: destState.title, icon: destState.icon });
          }
          e.intercept({
            async handler() {
              await updateRoute(url.href);
            }
          });
        };
        if ("navigation" in globalThis) {
          globalThis.navigation.addEventListener("navigate", onNavigate);
        }
        const onPopState = (event) => {
          const st = event?.detail && event.detail.state !== void 0 ? event.detail.state : event && event.state;
          const tab = st && (typeof st.pageTabId === "string" ? st.pageTabId : typeof st.tabId === "string" ? st.tabId : null);
          if (tab && tab !== state.activePageTabId) {
            state.switchPageTab(tab);
          }
          if (tab && st && (st.title !== void 0 || st.icon !== void 0)) {
            syncTabState(tab, null, null, { title: st.title, icon: st.icon });
          }
          updateRoute(globalThis.location.href);
        };
        const popStateEvent = `${CUSTOM_EVENT_PREFIX}popstate`;
        document.addEventListener(popStateEvent, onPopState);
        queueMicrotask(async () => {
          await buildManifest();
          await state.discoverPages();
          updateRoute(globalThis.location.href);
        });
        const stopRecentEffect = runtime.effect(() => {
          const activeTab = state.activePageTab;
          if (!activeTab || !activeTab.route || activeTab.route.startsWith("/_internal"))
            return;
          const meta = activeTab.meta || activeTab.linkedContent?.meta;
          const title = meta?.title;
          const icon = meta?.icon;
          if (title || icon) {
            const globals2 = runtime.globalSignals ? runtime.globalSignals() : {};
            const recent = globals2.recent || [];
            const idx = recent.findIndex((r) => r.path === activeTab.route);
            if (idx >= 0 && (recent[idx].title !== title || recent[idx].icon !== icon)) {
              const updated = [...recent];
              updated[idx] = {
                ...updated[idx],
                title: title || updated[idx].title,
                icon: icon || updated[idx].icon || "material-symbols-light:article-outline"
              };
              runtime.setGlobalSignal("recent", updated);
            }
          }
        });
        const stopTitleEffect = runtime.effect(() => {
          const activeTab = state.activePageTab;
          if (!activeTab || typeof document === "undefined")
            return;
          const meta = activeTab.meta || activeTab.linkedContent?.meta;
          const title = meta?.title || (activeTab.source?.includes("tab-new.html") ? "New Tab" : "") || (activeTab.route && activeTab.route !== "/" ? activeTab.route.replace(/^\//, "").replace(/-/g, " ") : "") || "Nexus-UX";
          if (title && document.title !== title) {
            document.title = title;
          }
        });
        return () => {
          stopTabWatch?.();
          stopRecentEffect?.();
          stopTitleEffect?.();
          if ("navigation" in globalThis) {
            globalThis.navigation.removeEventListener("navigate", onNavigate);
          }
          document.removeEventListener(popStateEvent, onPopState);
        };
      } catch (e) {
        reportError(toError(e), el);
      }
    }
  };
  var router_default = routerAttributeModule;

  // ux/src/modules/attributes/scrollbar.ts
  var scrollbar_exports = {};
  __export(scrollbar_exports, {
    OverlayScrollbarInstance: () => OverlayScrollbarInstance,
    attachOverlayScrollbar: () => attachOverlayScrollbar,
    buildScrollbarCSS: () => buildScrollbarCSS,
    default: () => scrollbar_default,
    ensureOverlayInstance: () => ensureOverlayInstance,
    ensureScrollbarStyles: () => ensureScrollbarStyles,
    isScrollContainer: () => isScrollContainer,
    scanScrollContainers: () => scanScrollContainers,
    syncAllOverlayScrollbars: () => syncAllOverlayScrollbars,
    triggerContainerMotion: () => triggerContainerMotion
  });
  var globalConfig = {
    mode: "overlay",
    autohide: 800,
    thin: true,
    width: "0.625rem",
    height: "0.625rem",
    fade: "0.4s",
    fadeIn: "0.2s",
    fadeOut: "0.4s"
  };
  function buildScrollbarCSS(config) {
    const cfg = { ...globalConfig, ...config };
    const width = typeof cfg.width === "number" ? `${cfg.width * 0.25}rem` : cfg.width || "0.625rem";
    const height = typeof cfg.height === "number" ? `${cfg.height * 0.25}rem` : cfg.height || width;
    const fadeOut = typeof cfg.fadeOut === "number" ? `${cfg.fadeOut}ms` : cfg.fadeOut || cfg.fade || "0.4s";
    const fadeIn = typeof cfg.fadeIn === "number" ? `${cfg.fadeIn}ms` : cfg.fadeIn || "0.2s";
    return `[style*="overflow"],[data-scrollbar],.overflow-y-auto,.overflow-x-auto,.overflow-auto,.scrollbar-none,.scrollbar-overlay-active{scrollbar-width:none !important}[style*="overflow"]::-webkit-scrollbar,[data-scrollbar]::-webkit-scrollbar,.overflow-y-auto::-webkit-scrollbar,.overflow-x-auto::-webkit-scrollbar,.overflow-auto::-webkit-scrollbar,.scrollbar-none::-webkit-scrollbar,.scrollbar-overlay-active::-webkit-scrollbar{display:none !important;width:0 !important;height:0 !important}[data-scrollbar]::-webkit-scrollbar-thumb,.overflow-y-auto::-webkit-scrollbar-thumb,.overflow-x-auto::-webkit-scrollbar-thumb,.overflow-auto::-webkit-scrollbar-thumb,.scrollbar-none::-webkit-scrollbar-thumb,.scrollbar-overlay-active::-webkit-scrollbar-thumb{display:none !important;background-color:transparent !important}:root,:host,[data-scrollbar_global]{--scrollbar-width:${width};--scrollbar-height:${height};--scrollbar-thumb:color-mix(in srgb,currentColor 30%,transparent);--scrollbar-thumb-hover:color-mix(in srgb,currentColor 50%,transparent);--scrollbar-thumb-active:color-mix(in srgb,currentColor 70%,transparent);--scrollbar-track:transparent;--scrollbar-thumb-radius:9999px;--scrollbar-fade-in:${fadeIn};--scrollbar-fade-out:${fadeOut}}.scrollbar-track-v{display:none;position:absolute;inset-block-start:0;inset-block-end:0;inset-inline-end:0;width:var(--scrollbar-width,0.625rem);overflow:visible;pointer-events:auto;z-index:50}.scrollbar-thumb-v{position:absolute;inset-block-start:0;inset-inline-start:0;width:100%;min-height:1.5rem;background-color:var(--scrollbar-thumb);border-radius:var(--scrollbar-thumb-radius,9999px);opacity:0;pointer-events:auto;cursor:grab;will-change:transform,opacity;transition:opacity var(--scrollbar-fade-out,0.4s) cubic-bezier(0.4,0,0.2,1),background-color 0.2s ease-out}.scrollbar-track-h{display:none;position:absolute;inset-block-end:0;inset-inline-start:0;inset-inline-end:0;height:var(--scrollbar-height,0.625rem);overflow:visible;pointer-events:auto;z-index:50}.scrollbar-thumb-h{position:absolute;inset-block-start:0;inset-inline-start:0;height:100%;min-width:1.5rem;background-color:var(--scrollbar-thumb);border-radius:var(--scrollbar-thumb-radius,9999px);opacity:0;pointer-events:auto;cursor:grab;will-change:transform,opacity;transition:opacity var(--scrollbar-fade-out,0.4s) cubic-bezier(0.4,0,0.2,1),background-color 0.2s ease-out}.scrollbar-track-v[style*="display:none"],.scrollbar-track-h[style*="display:none"]{display:none !important;pointer-events:none !important}.is-scrolling>.scrollbar-track-v>.scrollbar-thumb-v,.is-scrolling>.scrollbar-track-h>.scrollbar-thumb-h,.is-scrolling.scrollbar-track-v>.scrollbar-thumb-v,.is-scrolling.scrollbar-track-h>.scrollbar-thumb-h,.scrollbar-overlay-active.scrollbar-no-autohide>.scrollbar-track-v>.scrollbar-thumb-v,.scrollbar-overlay-active.scrollbar-no-autohide>.scrollbar-track-h>.scrollbar-thumb-h,.scrollbar-track-v:not([style*="display:none"]):hover>.scrollbar-thumb-v,.scrollbar-track-h:not([style*="display:none"]):hover>.scrollbar-thumb-h,.scrollbar-thumb-v.is-dragging,.scrollbar-thumb-h.is-dragging{opacity:1 !important;transition:opacity var(--scrollbar-fade-in,0.2s) ease-out,background-color 0.2s ease-out !important}.scrollbar-thumb-v:hover,.scrollbar-thumb-h:hover{background-color:var(--scrollbar-thumb-hover) !important}.scrollbar-thumb-v.is-dragging,.scrollbar-thumb-h.is-dragging{cursor:grabbing !important;background-color:var(--scrollbar-thumb-active) !important}`;
  }
  var scrollbarSheetRef = { sheet: null };
  function ensureScrollbarStyles(root, config) {
    const css = buildScrollbarCSS(config || globalConfig);
    if (scrollbarSheetRef.sheet && config) {
      scrollbarSheetRef.sheet.replaceSync(css);
    }
    ensureAdoptedStylesheet(css, scrollbarSheetRef, root);
  }
  var overlayInstances = /* @__PURE__ */ new WeakMap();
  var activeInstances = /* @__PURE__ */ new Set();
  var elementTimers = /* @__PURE__ */ new WeakMap();
  var OverlayScrollbarInstance = class {
    el;
    host;
    trackV = null;
    thumbV = null;
    trackH = null;
    thumbH = null;
    rafId = null;
    scrollHandler = null;
    cleanups = [];
    constructor(el) {
      this.el = el;
      this.host = el.parentElement || document.body;
      activeInstances.add(this);
      this.init();
    }
    init() {
      if (this.host !== document.body && window.getComputedStyle(this.host).position === "static") {
        this.host.style.position = "relative";
      }
      this.el.classList.add("scrollbar-overlay-active");
      if (globalConfig.autohide === false) {
        this.el.classList.add("scrollbar-no-autohide");
      }
      this.el.__scrollbarInstance = this;
      this.trackV = document.createElement("div");
      this.trackV.className = "scrollbar-track-v";
      this.thumbV = document.createElement("div");
      this.thumbV.className = "scrollbar-thumb-v";
      this.trackV.appendChild(this.thumbV);
      this.host.appendChild(this.trackV);
      this.trackH = document.createElement("div");
      this.trackH.className = "scrollbar-track-h";
      this.thumbH = document.createElement("div");
      this.thumbH.className = "scrollbar-thumb-h";
      this.trackH.appendChild(this.thumbH);
      this.host.appendChild(this.trackH);
      this.bindEvents();
      this.update();
    }
    setScrolling(active) {
      if (active) {
        this.trackV?.classList.add("is-scrolling");
        this.trackH?.classList.add("is-scrolling");
      } else {
        this.trackV?.classList.remove("is-scrolling");
        this.trackH?.classList.remove("is-scrolling");
      }
    }
    hide() {
      if (this.trackV)
        this.trackV.style.display = "none";
      if (this.trackH)
        this.trackH.style.display = "none";
    }
    show() {
      this.update();
    }
    scheduleUpdate() {
      if (this.rafId !== null)
        return;
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.update();
      });
    }
    update() {
      if (!this.el.isConnected) {
        this.destroy();
        return;
      }
      const { clientHeight, scrollHeight, clientWidth, scrollWidth, scrollTop, scrollLeft } = this.el;
      if (this.el.getAttribute("data-scrollbar") === "none" || this.el.classList.contains("scrollbar-none") || clientHeight === 0 || this.el.style.display === "none") {
        this.hide();
        return;
      }
      const s = window.getComputedStyle(this.el);
      const isRTL = s.direction === "rtl";
      const isScrollableY = s.overflowY === "auto" || s.overflowY === "scroll";
      const canScrollY = isScrollableY && scrollHeight - clientHeight > 1 && clientHeight > 0;
      if (canScrollY && this.trackV && this.thumbV) {
        if (this.trackV.style.display !== "block")
          this.trackV.style.display = "block";
        if (this.host !== this.el) {
          this.trackV.style.top = `${this.el.offsetTop}px`;
          this.trackV.style.height = `${this.el.clientHeight}px`;
          this.trackV.style.bottom = "auto";
          if (isRTL) {
            this.trackV.style.left = `${this.el.offsetLeft}px`;
            this.trackV.style.right = "auto";
          } else {
            const offsetRight = this.host.clientWidth - (this.el.offsetLeft + this.el.clientWidth);
            this.trackV.style.right = `${Math.max(0, offsetRight)}px`;
            this.trackV.style.left = "auto";
          }
        }
        const thumbHeight = Math.max(24, clientHeight / scrollHeight * clientHeight);
        const maxScroll = scrollHeight - clientHeight;
        const maxThumb = clientHeight - thumbHeight;
        const thumbTop = maxScroll > 0 ? scrollTop / maxScroll * maxThumb : 0;
        this.thumbV.style.height = `${thumbHeight}px`;
        this.thumbV.style.transform = `translateY(${thumbTop}px)`;
      } else if (this.trackV && this.trackV.style.display !== "none") {
        this.trackV.style.display = "none";
      }
      const isScrollableX = s.overflowX === "auto" || s.overflowX === "scroll";
      const canScrollX = isScrollableX && scrollWidth - clientWidth > 1 && clientWidth > 0;
      if (canScrollX && this.trackH && this.thumbH) {
        if (this.trackH.style.display !== "block")
          this.trackH.style.display = "block";
        if (this.host !== this.el) {
          this.trackH.style.left = `${this.el.offsetLeft}px`;
          this.trackH.style.width = `${this.el.clientWidth}px`;
          this.trackH.style.right = "auto";
          const offsetBottom = this.host.clientHeight - (this.el.offsetTop + this.el.clientHeight);
          this.trackH.style.bottom = `${Math.max(0, offsetBottom)}px`;
          this.trackH.style.top = "auto";
        }
        const thumbWidth = Math.max(24, clientWidth / scrollWidth * clientWidth);
        const maxScroll = scrollWidth - clientWidth;
        const maxThumb = clientWidth - thumbWidth;
        const thumbLeft = maxScroll > 0 ? Math.abs(scrollLeft) / maxScroll * maxThumb : 0;
        const thumbX = isRTL ? -thumbLeft : thumbLeft;
        this.thumbH.style.width = `${thumbWidth}px`;
        this.thumbH.style.transform = `translateX(${thumbX}px)`;
      } else if (this.trackH && this.trackH.style.display !== "none") {
        this.trackH.style.display = "none";
      }
    }
    bindEvents() {
      this.scrollHandler = () => {
        this.update();
        triggerContainerMotion(this.el);
      };
      this.el.addEventListener("scroll", this.scrollHandler, { passive: true });
      if (this.thumbV) {
        let startScrollTop = 0;
        this.cleanups.push(
          trackPointerDrag(this.thumbV, {
            capture: true,
            onStart: (e) => {
              if (e.button !== 0)
                return false;
              e.stopPropagation();
              e.preventDefault();
              this.thumbV.classList.add("is-dragging");
              startScrollTop = this.el.scrollTop;
            },
            onMove: (_e, delta) => {
              const { clientHeight, scrollHeight } = this.el;
              const thumbH = Math.max(24, clientHeight / scrollHeight * clientHeight);
              const maxThumb = clientHeight - thumbH;
              const maxScroll = scrollHeight - clientHeight;
              if (maxThumb > 0) {
                this.el.scrollTop = startScrollTop + delta.dy / maxThumb * maxScroll;
              }
            },
            onEnd: () => {
              this.thumbV?.classList.remove("is-dragging");
            }
          })
        );
      }
      if (this.thumbH) {
        let startScrollLeft = 0;
        this.cleanups.push(
          trackPointerDrag(this.thumbH, {
            capture: true,
            onStart: (e) => {
              if (e.button !== 0)
                return false;
              e.stopPropagation();
              e.preventDefault();
              this.thumbH.classList.add("is-dragging");
              startScrollLeft = this.el.scrollLeft;
            },
            onMove: (_e, delta) => {
              const isRTL = window.getComputedStyle(this.el).direction === "rtl";
              const { clientWidth, scrollWidth } = this.el;
              const thumbW = Math.max(24, clientWidth / scrollWidth * clientWidth);
              const maxThumb = clientWidth - thumbW;
              const maxScroll = scrollWidth - clientWidth;
              if (maxThumb > 0) {
                const dx = isRTL ? -delta.dx : delta.dx;
                this.el.scrollLeft = startScrollLeft + dx / maxThumb * maxScroll;
              }
            },
            onEnd: () => {
              this.thumbH?.classList.remove("is-dragging");
            }
          })
        );
      }
      if (this.trackV) {
        this.trackV.addEventListener("pointerdown", (e) => {
          if (e.target === this.thumbV)
            return;
          e.stopPropagation();
          e.preventDefault();
          const rect = this.trackV.getBoundingClientRect();
          const clickY = e.clientY - rect.top;
          const { clientHeight, scrollHeight } = this.el;
          const thumbH = Math.max(24, clientHeight / scrollHeight * clientHeight);
          const maxThumb = clientHeight - thumbH;
          const maxScroll = scrollHeight - clientHeight;
          if (maxThumb > 0) {
            this.el.scrollTop = Math.max(0, Math.min(maxScroll, (clickY - thumbH / 2) / maxThumb * maxScroll));
          }
        });
      }
      if (this.trackH) {
        this.trackH.addEventListener("pointerdown", (e) => {
          if (e.target === this.thumbH)
            return;
          e.stopPropagation();
          e.preventDefault();
          const isRTL = window.getComputedStyle(this.el).direction === "rtl";
          const rect = this.trackH.getBoundingClientRect();
          const clickX = isRTL ? rect.right - e.clientX : e.clientX - rect.left;
          const { clientWidth, scrollWidth } = this.el;
          const thumbW = Math.max(24, clientWidth / scrollWidth * clientWidth);
          const maxThumb = clientWidth - thumbW;
          const maxScroll = scrollWidth - clientWidth;
          if (maxThumb > 0) {
            const targetScroll = Math.max(0, Math.min(maxScroll, (clickX - thumbW / 2) / maxThumb * maxScroll));
            this.el.scrollLeft = isRTL ? -targetScroll : targetScroll;
          }
        });
      }
    }
    destroy() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.scrollHandler) {
        this.el.removeEventListener("scroll", this.scrollHandler);
        this.scrollHandler = null;
      }
      this.cleanups.forEach((fn) => fn());
      this.cleanups = [];
      if (this.trackV) {
        this.trackV.remove();
        this.trackV = null;
      }
      if (this.trackH) {
        this.trackH.remove();
        this.trackH = null;
      }
      this.el.classList.remove("scrollbar-overlay-active", "scrollbar-no-autohide");
      activeInstances.delete(this);
      overlayInstances.delete(this.el);
      delete this.el.__scrollbarInstance;
    }
  };
  function ensureOverlayInstance(el) {
    let inst = el.__scrollbarInstance || overlayInstances.get(el);
    if (!inst) {
      inst = new OverlayScrollbarInstance(el);
      overlayInstances.set(el, inst);
    }
    return inst;
  }
  function syncAllOverlayScrollbars() {
    activeInstances.forEach((inst) => inst.scheduleUpdate());
  }
  function isScrollContainer(el) {
    if (!el || !(el instanceof HTMLElement) || !el.isConnected)
      return false;
    if (el.hasAttribute("data-scrollbar_ignore") || el.getAttribute("data-scrollbar") === "none" || el.classList.contains("scrollbar-none")) {
      return false;
    }
    if (el === document.documentElement || el === document.body) {
      const s2 = window.getComputedStyle(el);
      if (s2.overflow === "hidden" || s2.overflowX === "hidden" && s2.overflowY === "hidden") {
        return false;
      }
    }
    const s = window.getComputedStyle(el);
    if (s.display === "none" || s.visibility === "hidden")
      return false;
    if (el.hasAttribute("data-scrollbar") && el.getAttribute("data-scrollbar") !== "native" && el.getAttribute("data-scrollbar") !== "none")
      return true;
    const hasScrollY = (s.overflowY === "auto" || s.overflowY === "scroll") && el.scrollHeight - el.clientHeight > 1;
    const hasScrollX = (s.overflowX === "auto" || s.overflowX === "scroll") && el.scrollWidth - el.clientWidth > 1;
    return hasScrollY || hasScrollX;
  }
  function attachOverlayScrollbar(el, triggerMotion = true) {
    if (!el || !(el instanceof HTMLElement) || !isScrollContainer(el))
      return null;
    const inst = ensureOverlayInstance(el);
    inst.scheduleUpdate();
    if (triggerMotion) {
      triggerContainerMotion(el);
    }
    return inst;
  }
  function triggerContainerMotion(target) {
    const autohideMs = typeof globalConfig.autohide === "number" ? globalConfig.autohide : 800;
    if (globalConfig.autohide === false || autohideMs <= 0)
      return;
    target.classList.add("is-scrolling");
    if (target instanceof HTMLElement) {
      const inst = overlayInstances.get(target);
      if (inst)
        inst.setScrolling(true);
    }
    const existingTimer = elementTimers.get(target);
    if (existingTimer !== void 0)
      clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      target.classList.remove("is-scrolling");
      if (target instanceof HTMLElement) {
        const inst = overlayInstances.get(target);
        if (inst)
          inst.setScrolling(false);
      }
      elementTimers.delete(target);
    }, autohideMs);
    elementTimers.set(target, timer);
  }
  var globalListenerRegistered = false;
  var scanFrameId = null;
  function scanScrollContainers() {
    scanFrameId = null;
    if (typeof document === "undefined")
      return;
    const candidates = document.querySelectorAll(
      '[data-scrollbar], .overflow-y-auto, .overflow-x-auto, .overflow-auto, [role="tabpanel"], .cm-scroller, .sidebar-content'
    );
    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];
      if (!(el instanceof HTMLElement))
        continue;
      if (el.__scrollbarInstance || overlayInstances.has(el))
        continue;
      if (el.hidden || el.style.display === "none")
        continue;
      if (isScrollContainer(el)) {
        attachOverlayScrollbar(el, false);
      }
    }
  }
  function scheduleScanScrollContainers() {
    if (scanFrameId !== null || typeof requestAnimationFrame === "undefined")
      return;
    scanFrameId = requestAnimationFrame(scanScrollContainers);
  }
  function setupGlobalListeners() {
    if (globalListenerRegistered || typeof document === "undefined")
      return;
    globalListenerRegistered = true;
    window.addEventListener("resize", () => syncAllOverlayScrollbars(), { passive: true });
    const onGlobalScroll = (e) => {
      const target = e.target;
      if (target instanceof HTMLElement && isScrollContainer(target)) {
        attachOverlayScrollbar(target, true);
      }
    };
    document.addEventListener("scroll", onGlobalScroll, { capture: true, passive: true });
    const onPointerOver = (e) => {
      let target = e.target;
      let depth = 0;
      while (target && depth < 5 && target !== document.body && target !== document.documentElement) {
        if (isScrollContainer(target)) {
          if (!overlayInstances.has(target)) {
            attachOverlayScrollbar(target, false);
          } else {
            overlayInstances.get(target)?.scheduleUpdate();
          }
          break;
        }
        target = target.parentElement;
        depth++;
      }
    };
    document.addEventListener("pointerover", onPointerOver, { capture: true, passive: true });
    document.addEventListener("ux:dom-mutated", () => {
      scheduleScanScrollContainers();
    }, { passive: true });
    window.addEventListener("hashchange", () => {
      setTimeout(scheduleScanScrollContainers, 50);
    }, { passive: true });
    window.addEventListener("popstate", () => {
      setTimeout(scheduleScanScrollContainers, 50);
    }, { passive: true });
    scheduleScanScrollContainers();
    setTimeout(scheduleScanScrollContainers, 300);
  }
  var scrollbarModule = {
    name: "scrollbar",
    attribute: "scrollbar",
    onRegister() {
      if (typeof document !== "undefined") {
        ensureScrollbarStyles(document);
        setupGlobalListeners();
      }
    },
    handle: (el, value, runtime, parsedAttr) => {
      const isIgnore = el.hasAttribute("data-scrollbar_ignore") || parsedAttr?.modifiers && parsedAttr.modifiers.includes("ignore");
      if (isIgnore) {
        el.setAttribute("data-scrollbar_ignore", "true");
        const inst = overlayInstances.get(el);
        if (inst) {
          inst.destroy();
        }
        return;
      }
      ensureScrollbarStyles(el.getRootNode(), globalConfig);
      setupGlobalListeners();
      const isGlobal = el.hasAttribute("data-scrollbar_global") || parsedAttr?.modifiers && parsedAttr.modifiers.includes("global") || el.tagName.toLowerCase() === "html";
      let config = {};
      if (value && value.trim()) {
        const trimmed = value.trim();
        try {
          const expr = trimmed.startsWith("{") && trimmed.endsWith("}") ? `(${trimmed})` : trimmed;
          const evaluated = runtime.evaluate(el, expr);
          if (typeof evaluated === "object" && evaluated !== null) {
            config = evaluated;
          } else if (typeof evaluated === "string") {
            if (evaluated === "overlay" || evaluated === "native" || evaluated === "none") {
              config = { mode: evaluated };
            }
          }
        } catch {
          if (trimmed === "overlay" || trimmed === "none")
            config = { mode: trimmed };
        }
      }
      if (isGlobal) {
        globalConfig = { ...globalConfig, ...config };
        el.setAttribute("data-scrollbar_global", "true");
        ensureScrollbarStyles(el.getRootNode(), globalConfig);
        setupGlobalListeners();
        syncAllOverlayScrollbars();
        return;
      }
      const merged = { ...globalConfig, ...config };
      if (merged.mode === "none") {
        el.classList.add("scrollbar-none");
        return;
      }
      if (merged.mode === "overlay") {
        const overlayInst = ensureOverlayInstance(el);
        overlayInst.scheduleUpdate();
        requestAnimationFrame(() => overlayInst.update());
        setTimeout(() => overlayInst.update(), 100);
        return () => {
          overlayInst.destroy();
        };
      }
    }
  };
  var scrollbar_default = scrollbarModule;

  // ux/src/modules/attributes/show.ts
  var show_exports = {};
  __export(show_exports, {
    default: () => show_default
  });
  var showModule = {
    name: "show",
    attribute: "show",
    handle: (el, value, runtime) => {
      const originalDisplay = el.style.display === "none" ? "" : el.style.display;
      return runtime.bind(el, value, (result) => {
        if (typeof HTMLDialogElement !== "undefined" && el instanceof HTMLDialogElement) {
          if (result) {
            if (!el.open && typeof el.showModal === "function") {
              try {
                el.showModal();
              } catch {
                el.setAttribute("open", "");
              }
            }
          } else if (el.open && typeof el.close === "function") {
            el.close();
          }
          return;
        }
        if (result) {
          if (originalDisplay) {
            el.style.display = originalDisplay;
          } else {
            el.style.removeProperty("display");
          }
        } else {
          el.style.display = "none";
        }
      });
    }
  };
  var show_default = showModule;

  // ux/src/modules/attributes/signal.ts
  var signal_exports = {};
  __export(signal_exports, {
    default: () => signal_default
  });
  init_debug();
  var signalModule = {
    name: "signal",
    attribute: "signal",
    metadata: {
      after: ["ingest"],
      before: ["class", "bind", "component", "router", "on", "show", "style"]
    },
    handle: (el, value, runtime, parsedAttr) => {
      runtime.log(`[Nexus Signal] Handling signal on <${el.tagName}> with value:`, value.substring(0, 50) + "...");
      let expression = value;
      if (!expression && el.tagName === "SCRIPT") {
        expression = el.textContent || "";
      }
      if (!expression.trim())
        return;
      const parsed = parsedAttr || runtime.parseAttribute("data-signal", runtime, el);
      const isSrcModule = parsed?.argument === "src" || parsed?.modifiers.includes("src");
      const isGlobal = parsed?.argument === "global" || parsed?.modifiers.includes("global") || el.hasAttribute("data-init") || el.hasAttribute("data-ux-init");
      if (isSrcModule) {
        const rawPath = expression.trim().replace(/^['"]|['"]$/g, "");
        if (!rawPath)
          return;
        const scopeId2 = el.id || `el_${Math.random().toString(36).slice(2)}`;
        const stateRef2 = isGlobal ? runtime.ref(runtime.globalSignals()) : unifiedRef({}, scopeId2);
        const scopeProxy2 = createScopeProxy(
          stateRef2,
          (key, val) => {
            if (isGlobal) {
              runtime.globalSignals()[key] = val;
            }
          },
          () => runtime.triggerRef(stateRef2)
        );
        let addCleanup2;
        if (!isGlobal) {
          addCleanup2 = addScopeToNode(el, scopeProxy2);
        }
        const resolvedUrl = typeof window !== "undefined" ? new URL(rawPath, window.location.href).href : rawPath;
        import(resolvedUrl).then((mod) => {
          const exported = mod?.default ?? mod;
          const nextState = typeof exported === "function" ? exported(scopeProxy2, runtime, el) : exported;
          if (nextState && typeof nextState === "object") {
            if (isGlobal) {
              const globals = runtime.globalSignals();
              Object.keys(nextState).forEach((key) => {
                const v = nextState[key];
                if (!(key in globals) || globals[key] === void 0 && v !== void 0) {
                  globals[key] = v;
                }
              });
              stateRef2.value = globals;
            } else {
              Object.assign(stateRef2.value, nextState);
            }
            runtime.triggerRef(stateRef2);
          }
        }).catch((err) => {
          runtime.reportError(toError(err), el, `data-signal-src="${rawPath}"`);
        });
        return () => {
          if (addCleanup2)
            addCleanup2();
        };
      }
      const { ghostKeys, typeHints } = parseGhostKeys(expression);
      const initialGhostState = {};
      ghostKeys.forEach((key) => initialGhostState[key] = void 0);
      const scopeId = el.id || `el_${Math.random().toString(36).slice(2)}`;
      const stateRef = isGlobal ? runtime.ref(runtime.globalSignals()) : unifiedRef(initialGhostState, scopeId, typeHints);
      const scopeProxy = createScopeProxy(
        stateRef,
        (key, value2) => {
          if (isGlobal) {
            const globals = runtime.globalSignals();
            globals[key] = value2;
          }
        },
        () => runtime.triggerRef(stateRef)
      );
      let addCleanup;
      try {
        const newState = runtime.evaluate(el, expression);
        if (typeof newState === "object" && newState !== null) {
          if (isGlobal) {
            const globals = runtime.globalSignals();
            Object.keys(newState).forEach((key) => {
              const nextVal = newState[key];
              if (!(key in globals) || globals[key] === void 0 && nextVal !== void 0) {
                globals[key] = nextVal;
              }
            });
            stateRef.value = globals;
          } else {
            stateRef.value = newState;
          }
        }
      } catch (e) {
        const err = toError(e);
        const trimmed = expression.trim();
        if (trimmed.startsWith("{") && !trimmed.endsWith("}")) {
          const tag = el.id ? `<${el.tagName.toLowerCase()}#${el.id}>` : `<${el.tagName.toLowerCase()}>`;
          console.error(
            `[Nexus Signal] Possible unescaped double-quote (") truncated data-signal on ${tag}. Use single quotes ('...'), \\x22, or move complex state/actions into an external module with data-signal-src="/path/to/state.js".`
          );
        }
        runtime.reportError(err, el, expression);
        return;
      }
      if (!isGlobal) {
        addCleanup = addScopeToNode(el, scopeProxy);
      }
      return () => {
        if (addCleanup)
          addCleanup();
      };
    }
  };
  var signal_default = signalModule;

  // ux/src/modules/attributes/style.ts
  var style_exports = {};
  __export(style_exports, {
    default: () => style_default
  });
  var styleModule = {
    name: "style",
    attribute: "style",
    handle: (el, value, runtime, parsedAttr) => {
      const parsed = parsedAttr || runtime.parseAttribute("data-style", runtime, el);
      if (!parsed || parsed.argument)
        return;
      return runtime.bind(el, value, (result) => runtime.reconcileStyle(el, result));
    }
  };
  var style_default = styleModule;

  // ux/src/modules/attributes/switcher.ts
  var switcher_exports = {};
  __export(switcher_exports, {
    default: () => switcher_default
  });
  init_debug();
  var switcherModule = {
    name: "switcher",
    attribute: "switcher",
    metadata: {
      after: ["for", "signal"]
    },
    handle: (el, expression, runtime, parsedAttr) => {
      if (parsedAttr?.argument)
        return;
      runtime.log(`Nexus Switcher [${expression}]: Initializing on`, el);
      const optionsAttr = el.getAttribute("data-switcher-options");
      if (!optionsAttr) {
        initError("switcher", "Missing data-switcher-options attribute", el, expression);
        return;
      }
      const helpers = {
        $switch: () => {
          const items = runtime.evaluate(el, optionsAttr);
          const current = runtime.evaluate(el, expression);
          if (!Array.isArray(items)) {
            runtime.warn(`Nexus Switcher [${expression}]: Options "${optionsAttr}" is not an array`, items);
            return;
          }
          const idx = items.findIndex((item) => (item.id || item) === current);
          const nextIdx = (idx + 1) % items.length;
          const nextItem = items[nextIdx];
          const nextValue = nextItem.id || nextItem;
          runtime.log(`Nexus Switcher [${expression}]: Cycling ${current} -> ${nextValue}`);
          try {
            runtime.evaluate(el, `${expression} = $next`, { $next: nextValue });
          } catch (e) {
            console.error("UX Switcher: Failed to update signal", expression, e);
          }
        },
        $isActive: (id) => {
          const current = runtime.evaluate(el, expression);
          const isActive = current === id;
          return isActive;
        },
        get $activeItem() {
          const items = runtime.evaluate(el, optionsAttr);
          const current = runtime.evaluate(el, expression);
          if (!Array.isArray(items))
            return null;
          return items.find((item) => (item.id || item) === current) || null;
        }
      };
      runtime.log(`UX Switcher [${expression}]: Injecting helpers on`, el);
      const removeScope = addScopeToNode(el, helpers);
      const unbind = runtime.bind(el, expression, (currentVal) => {
        const items = runtime.evaluate(el, optionsAttr);
        runtime.log(`UX Switcher [${expression}]: Active state changed to:`, currentVal, "options:", items);
        Array.from(el.children).forEach((child) => {
          if (child instanceof HTMLElement) {
            child.classList.add("switcher-transitioning");
            const onEnd = () => {
              child.classList.remove("switcher-transitioning");
              child.removeEventListener("transitionend", onEnd);
              clearTimeout(fallback);
            };
            child.addEventListener("transitionend", onEnd, { once: true });
            const fallback = setTimeout(onEnd, 1e3);
          }
        });
      });
      return () => {
        if (typeof unbind === "function")
          unbind();
        removeScope();
      };
    }
  };
  var switcher_default = switcherModule;

  // ux/src/modules/attributes/teleport.ts
  var teleport_exports = {};
  __export(teleport_exports, {
    default: () => teleport_default,
    teleportAttribute: () => teleportAttribute
  });
  init_consts();
  init_debug();
  var teleportAttribute = {
    name: "teleport",
    attribute: "teleport",
    handle: (element, value, runtime, parsed) => {
      const modifiers = parsed?.modifiers ?? [];
      if (parsed?.argument === "mode" && !modifiers.length)
        return;
      if (modifiers.includes("drop") || parsed?.argument === "drop") {
        const mode = element.getAttribute("data-teleport-mode") || "move";
        const onDragOver = (e) => {
          e.preventDefault();
          if (e.dataTransfer) {
            e.dataTransfer.dropEffect = mode === "clone" ? "copy" : "move";
          }
        };
        const onDrop = (e) => {
          try {
            e.preventDefault();
            e.stopPropagation();
            const dragState2 = globalThis._dragState;
            if (!dragState2) {
              console.warn("[teleport] No drag state \u2014 was the source dragged?");
              return;
            }
            const { fromIndex, sourceContainer, element: draggedEl, sourceList, reorderEngine } = dragState2;
            if (!Array.isArray(sourceList)) {
              console.warn("[teleport] sourceList is not an array - check expression evaluation");
              return;
            }
            const targetList = runtime.evaluate(element, value);
            if (!Array.isArray(targetList)) {
              console.warn("[teleport] targetList expression did not evaluate to an array");
              return;
            }
            const isSameList = sourceList === targetList;
            let toIndex;
            if (reorderEngine && isSameList) {
              toIndex = reorderEngine.getFinalToIndex();
              if (toIndex === -1) {
                console.warn("[teleport] Reorder engine active but no final index available");
                return;
              }
            } else {
              const dropTarget = e.target.closest("[data-drag]");
              const draggableChildren = [];
              for (let i = 0; i < element.children.length; i++) {
                const child = element.children[i];
                if (child.hasAttribute("data-drag") && child.getAttribute("draggable") === "true" && getComputedStyle(child).display !== "none" && !child[IS_TEMPLATE_KEY] && child.closest("[data-teleport\\:drop]") === element) {
                  draggableChildren.push(child);
                }
              }
              if (dropTarget && draggableChildren.includes(dropTarget)) {
                toIndex = draggableChildren.indexOf(dropTarget);
                const rect = dropTarget.getBoundingClientRect();
                const cursorY = e.clientY - rect.top;
                if (cursorY > rect.height / 2) {
                  toIndex += 1;
                }
              } else {
                toIndex = draggableChildren.length;
              }
            }
            const doMutate = () => {
              try {
                if (reorderEngine && isSameList) {
                  return;
                }
                if (mode === "clone") {
                  const item = sourceList[fromIndex];
                  if (item !== void 0) {
                    targetList.splice(toIndex, 0, { ...item });
                  }
                } else if (mode === "swap") {
                  if (sourceList !== targetList)
                    return;
                  if (fromIndex === toIndex)
                    return;
                  const tmp = sourceList[fromIndex];
                  sourceList[fromIndex] = targetList[toIndex];
                  targetList[toIndex] = tmp;
                } else {
                  if (sourceList === targetList) {
                    if (fromIndex === toIndex)
                      return;
                    const [item] = sourceList.splice(fromIndex, 1);
                    const insertIndex = fromIndex < toIndex ? toIndex - 1 : toIndex;
                    sourceList.splice(insertIndex, 0, item);
                  } else {
                    const [item] = sourceList.splice(fromIndex, 1);
                    if (item !== void 0) {
                      targetList.splice(toIndex, 0, item);
                    }
                  }
                }
              } catch (err) {
                runtime.reportError(toError(err), element, "teleport-mutate");
              }
            };
            if ("startViewTransition" in document && doMutate) {
              document.startViewTransition(doMutate);
            } else {
              doMutate();
            }
            runtime.globalSignals()["drag:drop"] = {
              sourceList,
              targetList,
              fromIndex,
              toIndex,
              mode,
              item: targetList[toIndex]
            };
          } catch (err) {
            runtime.reportError(toError(err), element, "teleport-drop");
          }
        };
        element.addEventListener("dragover", onDragOver);
        element.addEventListener("drop", onDrop);
        return () => {
          element.removeEventListener("dragover", onDragOver);
          element.removeEventListener("drop", onDrop);
        };
      }
      if (element.tagName.toLowerCase() !== "template") {
        runtime.warn?.("[Teleport] DOM teleportation should be used on <template> tags.", element);
      }
      let clone = null;
      if (element instanceof HTMLTemplateElement || element.tagName.toLowerCase() === "template") {
        const templateEl = element;
        let targetChild = null;
        if (templateEl.content) {
          targetChild = templateEl.content.firstElementChild || templateEl.content.children && templateEl.content.children[0];
          if (!targetChild && templateEl.content.childNodes) {
            for (let i = 0; i < templateEl.content.childNodes.length; i++) {
              const node = templateEl.content.childNodes[i];
              if (node instanceof HTMLElement || node.nodeType === 1) {
                targetChild = node;
                break;
              }
            }
          }
        }
        if (!targetChild) {
          targetChild = templateEl.firstElementChild || templateEl.children && templateEl.children[0];
        }
        if (!targetChild && templateEl.innerHTML && templateEl.innerHTML.trim()) {
          const temp = document.createElement("div");
          temp.innerHTML = templateEl.innerHTML.trim();
          targetChild = temp.firstElementChild;
        }
        if (targetChild instanceof HTMLElement) {
          clone = targetChild.cloneNode(true);
        }
      } else {
        clone = element.cloneNode(true);
        clone.removeAttribute("data-teleport");
      }
      if (!clone)
        return;
      const stack = element[DATA_STACK_KEY] || getDataStack(element);
      if (stack && stack.length) {
        clone[DATA_STACK_KEY] = stack;
      }
      let isInitialized = false;
      const resolveTargetSelector = () => {
        try {
          const evaluated = runtime.evaluate(element, value);
          if (typeof evaluated === "string" && evaluated.trim()) {
            return evaluated.trim();
          }
        } catch {
        }
        const raw = value.trim();
        if (raw && typeof document !== "undefined") {
          try {
            if (document.querySelector(raw))
              return raw;
          } catch {
          }
        }
        return "body";
      };
      const updateTarget = () => {
        const targetSelector = resolveTargetSelector();
        if (!targetSelector)
          return;
        const target = document.querySelector(targetSelector);
        if (!target) {
          runtime.warn?.(`[Teleport] Target "${targetSelector}" not found.`);
          return;
        }
        if (clone.parentNode !== target) {
          const wasOpen = typeof clone.matches === "function" && clone.matches(":popover-open");
          if (modifiers.includes("prepend")) {
            target.insertBefore(clone, target.firstChild);
          } else {
            target.appendChild(clone);
          }
          if (wasOpen && typeof clone.showPopover === "function") {
            try {
              clone.showPopover();
            } catch {
            }
          }
        }
        if (!isInitialized) {
          isInitialized = true;
          runtime.processElement?.(clone);
        }
      };
      const cleanup = runtime.bind(element, value, () => updateTarget(), { raw: true });
      return () => {
        cleanup?.();
        teardownSubtree(clone, true);
        if (clone.parentNode) {
          clone.parentNode.removeChild(clone);
        }
      };
    }
  };
  var teleport_default = teleportAttribute;

  // ux/src/modules/attributes/theme.ts
  var theme_exports = {};
  __export(theme_exports, {
    default: () => theme_default
  });
  var ALL_DAISYUI_THEMES = [
    "light",
    "dark",
    "cupcake",
    "bumblebee",
    "emerald",
    "corporate",
    "synthwave",
    "retro",
    "cyberpunk",
    "valentine",
    "halloween",
    "garden",
    "forest",
    "aqua",
    "lofi",
    "pastel",
    "fantasy",
    "wireframe",
    "black",
    "luxury",
    "dracula",
    "cmyk",
    "autumn",
    "business",
    "acid",
    "lemonade",
    "night",
    "coffee",
    "winter",
    "dim",
    "nord",
    "sunset"
  ];
  var themeModule = {
    name: "theme",
    attribute: "theme",
    metadata: {
      before: ["signal", "switcher", "class", "style", "attr", "on", "text", "html"]
    },
    handle: (el, expression, runtime) => {
      if (el.hasAttribute("data-bind-data-theme") || el.hasAttribute(":data-theme")) {
        return;
      }
      const trimmed = (expression || "").trim();
      const isRoot = el === document.documentElement || el.tagName === "HTML";
      const hasObjectConfig = trimmed.startsWith("{");
      if (!isRoot && !hasObjectConfig) {
        return;
      }
      let rawConfig = {};
      if (trimmed) {
        try {
          rawConfig = runtime.evaluate(el, expression);
        } catch (_) {
          rawConfig = { default: trimmed };
        }
      }
      if (!rawConfig || typeof rawConfig !== "object") {
        if (!isRoot)
          return;
        rawConfig = { default: "auto" };
      }
      let initialModeState = 2;
      if (rawConfig.default === "light" || rawConfig.default === 0)
        initialModeState = 0;
      else if (rawConfig.default === "dark" || rawConfig.default === 1)
        initialModeState = 1;
      let savedLight = rawConfig.light?.theme || "light";
      let savedDark = rawConfig.dark?.theme || "dark";
      if (isRoot && reactiveLocalStorage) {
        try {
          const savedState = reactiveLocalStorage.getItem("ux_theme_state");
          if (savedState !== null)
            initialModeState = Number(savedState);
          const l = reactiveLocalStorage.getItem("ux_theme_light");
          if (l)
            savedLight = String(l);
          const d = reactiveLocalStorage.getItem("ux_theme_dark");
          if (d)
            savedDark = String(d);
        } catch (_) {
        }
      }
      const modeState = runtime.ref(initialModeState);
      const lightSelected = runtime.ref(savedLight);
      const darkSelected = runtime.ref(savedDark);
      const systemDark = runtime.ref(false);
      let mq = null;
      let listener = null;
      if (typeof window !== "undefined" && window.matchMedia) {
        mq = window.matchMedia("(prefers-color-scheme: dark)");
        systemDark.value = mq.matches;
        listener = (e) => {
          systemDark.value = e.matches;
        };
        mq.addEventListener("change", listener);
      }
      const currentTheme = runtime.computed(() => {
        const s = modeState.value;
        if (s === 2) {
          return systemDark.value ? darkSelected.value : lightSelected.value;
        }
        return s === 1 ? darkSelected.value : lightSelected.value;
      });
      const activeModeName = runtime.computed(() => {
        const s = modeState.value;
        if (s === 0)
          return "light";
        if (s === 1)
          return "dark";
        return "system";
      });
      const themeIcon = runtime.computed(() => {
        const s = modeState.value;
        if (s === 0)
          return "material-symbols-light:light-mode-outline";
        if (s === 1)
          return "material-symbols-light:dark-mode-outline";
        return "material-symbols-light:light-mode-auto-outline";
      });
      const themeTypesComputed = runtime.computed(() => [
        { type: "light", title: "Light", selected: lightSelected.value },
        { type: "dark", title: "Dark", selected: darkSelected.value },
        { type: "system", title: "System", selected: "system" }
      ]);
      const helpers = {
        $theme: {
          get state() {
            return modeState.value;
          },
          set state(v) {
            modeState.value = v;
          },
          get current() {
            return currentTheme.value;
          },
          get mode() {
            return activeModeName.value;
          },
          get isSystem() {
            return modeState.value === 2;
          },
          get themes() {
            return ALL_DAISYUI_THEMES;
          },
          get types() {
            return themeTypesComputed.value;
          }
        },
        get $activeTheme() {
          return currentTheme.value;
        },
        get $activeMode() {
          return activeModeName.value;
        },
        get $themeIcon() {
          return themeIcon.value;
        },
        $switchTheme: () => {
          modeState.value = (modeState.value + 1) % 3;
          if (isRoot && reactiveLocalStorage) {
            try {
              reactiveLocalStorage.setItem("ux_theme_state", String(modeState.value));
            } catch (_) {
            }
          }
        },
        $setTheme: (t) => {
          const isDark = modeState.value === 1 || modeState.value === 2 && systemDark.value;
          if (isDark) {
            darkSelected.value = t;
            if (isRoot && reactiveLocalStorage) {
              try {
                reactiveLocalStorage.setItem("ux_theme_dark", t);
              } catch (_) {
              }
            }
          } else {
            lightSelected.value = t;
            if (isRoot && reactiveLocalStorage) {
              try {
                reactiveLocalStorage.setItem("ux_theme_light", t);
              } catch (_) {
              }
            }
          }
        }
      };
      addScopeToNode(el, helpers);
      const cleanupEffect2 = runtime.bind(el, "", () => {
        const themeToApply = currentTheme.value;
        const isDark = activeModeName.value === "dark" || activeModeName.value === "system" && systemDark.value;
        if (themeToApply) {
          el.setAttribute("data-theme", themeToApply);
        }
        if (isDark) {
          el.classList.add("dark");
          el.classList.remove("light");
        } else {
          el.classList.add("light");
          el.classList.remove("dark");
        }
      }, { raw: true });
      return () => {
        if (mq && listener)
          mq.removeEventListener("change", listener);
        if (cleanupEffect2)
          cleanupEffect2();
      };
    }
  };
  var theme_default = themeModule;

  // ux/src/modules/sprites/animate.ts
  var animate_exports = {};
  __export(animate_exports, {
    animate: () => animate,
    animateSpriteModule: () => animateSpriteModule,
    default: () => animate_default,
    flip: () => flip
  });
  function animate(el, keyframesOrState, optionsOrConfig = {}, callback) {
    if (typeof globalThis.window === "undefined") {
      if (callback)
        callback();
      return;
    }
    if (Array.isArray(keyframesOrState)) {
      const anim = el.animate(keyframesOrState, optionsOrConfig);
      if (callback)
        anim.onfinish = callback;
      return anim;
    }
    return $animate_legacy(el, keyframesOrState, optionsOrConfig, callback);
  }
  animate.flip = flip;
  animate.out = (el, config, cb) => animate(el, "leave", config, cb);
  function $animate_legacy(el, state, config = {}, callback) {
    const base = state === "enter" ? config.enter : config.leave;
    const start = state === "enter" ? config.enterStart : config.leaveStart;
    const end = state === "enter" ? config.enterEnd : config.leaveEnd;
    applyClasses(el, base || "");
    applyClasses(el, start || "");
    void el.offsetHeight;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        removeClasses(el, start || "");
        applyClasses(el, end || "");
        const duration = getEffectDurations(el);
        let finished = false;
        const cleanup = () => {
          if (finished)
            return;
          finished = true;
          removeClasses(el, base || "");
          removeClasses(el, end || "");
          if (callback)
            callback();
        };
        if (duration > 0) {
          el.addEventListener("transitionend", (e) => {
            if (e.target === el)
              cleanup();
          }, { once: true });
          setTimeout(cleanup, duration + 50);
        } else {
          cleanup();
        }
      });
    });
  }
  var getEffectDurations = (el) => {
    const styles = globalThis.window.getComputedStyle(el);
    const parse = (str) => str.split(",").map((s) => parseFloat(s) * 1e3 || 0);
    const trans = parse(styles.transitionDuration);
    const delay = parse(styles.transitionDelay);
    const anim = parse(styles.animationDuration);
    let max = 0;
    trans.forEach((d, i) => max = Math.max(max, d + (delay[i] || 0)));
    return Math.max(max, ...anim, 0);
  };
  var applyClasses = (el, s) => s.split(" ").filter(Boolean).forEach((c) => el.classList.add(c));
  var removeClasses = (el, s) => s.split(" ").filter(Boolean).forEach((c) => el.classList.remove(c));
  var animateSpriteModule = {
    name: "animate",
    key: "$animate",
    sprites: () => animate
  };
  var animate_default = animateSpriteModule;

  // ux/src/modules/sprites/bgFetch.ts
  var bgFetch_exports = {};
  __export(bgFetch_exports, {
    bgFetchSpriteModule: () => bgFetchSpriteModule,
    createBgFetchApi: () => createBgFetchApi,
    default: () => bgFetch_default
  });

  // ux/src/engine/utils/pwa.ts
  init_debug();
  function hasServiceWorker() {
    return typeof navigator !== "undefined" && "serviceWorker" in navigator;
  }
  function createPwaAsyncOp(runtime, initial = {}) {
    return runtime.reactive({
      status: initial.status ?? "pending",
      error: initial.error ?? null,
      ...initial.data !== void 0 ? { data: initial.data } : {}
    });
  }
  function runPwaOp(runtime, fn, options = {}) {
    const initialStatus = options.initialStatus ?? "pending";
    const successStatus = options.successStatus ?? (initialStatus === "loading" ? "ready" : "done");
    const op = runtime.reactive({
      status: initialStatus,
      error: null,
      ...options.initialData !== void 0 ? { data: options.initialData } : {}
    });
    if (!hasServiceWorker()) {
      op.error = options.missingServiceWorkerMsg ?? "Service Worker not available";
      op.status = "error";
      return op;
    }
    (async () => {
      try {
        const result = await fn();
        if (result !== void 0) {
          op.data = result;
        }
        op.status = successStatus;
      } catch (e) {
        op.error = errMsg(e);
        op.status = "error";
      }
    })();
    return op;
  }
  function runPwaRegistrationOp(runtime, requiredFeature, fn, options = {}) {
    return runPwaOp(
      runtime,
      async () => {
        const reg = await navigator.serviceWorker.ready;
        if (requiredFeature && !(requiredFeature in reg)) {
          const label = options.featureLabel || `${requiredFeature} API`;
          throw new Error(`${label} not supported`);
        }
        return await fn(reg);
      },
      options
    );
  }

  // ux/src/modules/sprites/bgFetch.ts
  function createBgFetchApi(runtime) {
    return {
      /**
       * Start a background fetch.
       * Returns reactive { data: BackgroundFetchRegistration | null, status, error }.
       */
      fetch(id, requests, options) {
        let opRef;
        opRef = runPwaRegistrationOp(
          runtime,
          "backgroundFetch",
          async (reg) => {
            const bgFetch = await reg.backgroundFetch.fetch(id, requests, options || {});
            bgFetch.addEventListener("progress", () => {
              opRef.data = { ...bgFetch, downloaded: bgFetch.downloaded, downloadTotal: bgFetch.downloadTotal };
            });
            return bgFetch;
          },
          { featureLabel: "Background Fetch API" }
        );
        return opRef;
      },
      /**
       * Get an existing background fetch registration.
       */
      get(id) {
        return runPwaRegistrationOp(
          runtime,
          "backgroundFetch",
          async (reg) => {
            return await reg.backgroundFetch.get(id);
          },
          { initialStatus: "loading", featureLabel: "Background Fetch API" }
        );
      },
      /**
       * Abort a background fetch.
       */
      abort(id) {
        return runPwaRegistrationOp(
          runtime,
          "backgroundFetch",
          async (reg) => {
            const bgFetch = await reg.backgroundFetch.get(id);
            if (bgFetch) {
              await bgFetch.abort();
            } else {
              throw new Error(`No background fetch with id '${id}'`);
            }
          },
          { featureLabel: "Background Fetch API" }
        );
      }
    };
  }
  var bgFetchSpriteModule = {
    name: "bgFetch",
    key: "$bgFetch",
    sprites: (runtime) => createBgFetchApi(runtime)
  };
  var bgFetch_default = bgFetchSpriteModule;

  // ux/src/modules/sprites/bgSync.ts
  var bgSync_exports = {};
  __export(bgSync_exports, {
    bgSyncSpriteModule: () => bgSyncSpriteModule,
    createBgSyncApi: () => createBgSyncApi,
    default: () => bgSync_default
  });
  function createBgSyncApi(runtime) {
    return {
      /**
       * Register a one-time background sync.
       * Returns reactive { status, error }.
       */
      register(tag) {
        return runPwaRegistrationOp(
          runtime,
          "sync",
          async (reg) => {
            await reg.sync.register(tag);
          },
          { featureLabel: "Background Sync API" }
        );
      },
      /**
       * Get all registered sync tags.
       * Returns reactive { data: string[], status, error }.
       */
      get tags() {
        return runPwaRegistrationOp(
          runtime,
          "sync",
          async (reg) => {
            return await reg.sync.getTags();
          },
          { initialStatus: "loading", initialData: [], featureLabel: "Background Sync API" }
        );
      }
    };
  }
  var bgSyncSpriteModule = {
    name: "bgSync",
    key: "$bgSync",
    sprites: (runtime) => createBgSyncApi(runtime)
  };
  var bgSync_default = bgSyncSpriteModule;

  // ux/src/modules/sprites/flow.ts
  var flow_exports2 = {};
  __export(flow_exports2, {
    default: () => flow_default2,
    flowModule: () => flowModule
  });
  init_consts();
  var flowModule = {
    name: "flow",
    key: "$flow",
    sprites: (context) => {
      const calculateControlOffset = (distance, curvature) => distance >= 0 ? 0.5 * distance : curvature * 25 * Math.sqrt(-distance);
      const controlWithCurvature = (side, x1, y1, x2, y2, c) => {
        switch (side) {
          case "left":
            return [x1 - calculateControlOffset(x1 - x2, c), y1];
          case "right":
            return [x1 + calculateControlOffset(x2 - x1, c), y1];
          case "top":
            return [x1, y1 - calculateControlOffset(y1 - y2, c)];
          case "bottom":
            return [x1, y1 + calculateControlOffset(y2 - y1, c)];
        }
      };
      const handleDirections = {
        left: { x: -1, y: 0 },
        right: { x: 1, y: 0 },
        top: { x: 0, y: -1 },
        bottom: { x: 0, y: 1 }
      };
      const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
      const getBend = (a, b, c, size) => {
        const bendSize = Math.min(dist(a, b) / 2, dist(b, c) / 2, size);
        const { x, y } = b;
        if (bendSize <= 0 || a.x === x && x === c.x || a.y === y && y === c.y) {
          return `L ${x} ${y}`;
        }
        if (a.y === y) {
          const xDir2 = a.x < c.x ? -1 : 1;
          const yDir2 = a.y < c.y ? 1 : -1;
          return `L ${x + bendSize * xDir2},${y} Q ${x},${y} ${x},${y + bendSize * yDir2}`;
        }
        const xDir = a.x < c.x ? 1 : -1;
        const yDir = a.y < c.y ? -1 : 1;
        return `L ${x},${y + bendSize * yDir} Q ${x},${y} ${x + bendSize * xDir},${y}`;
      };
      const smoothStepPath = (sx, sy, sSide, tx, ty, tSide, borderRadius = 5, offset = 20, stepPosition = 0.5) => {
        const source = { x: sx, y: sy };
        const target = { x: tx, y: ty };
        const sourceDir = handleDirections[sSide];
        const targetDir = handleDirections[tSide];
        const sourceGapped = { x: source.x + sourceDir.x * offset, y: source.y + sourceDir.y * offset };
        const targetGapped = { x: target.x + targetDir.x * offset, y: target.y + targetDir.y * offset };
        const dir = sSide === "left" || sSide === "right" ? sourceGapped.x < targetGapped.x ? { x: 1, y: 0 } : { x: -1, y: 0 } : sourceGapped.y < targetGapped.y ? { x: 0, y: 1 } : { x: 0, y: -1 };
        const dirAccessor = dir.x !== 0 ? "x" : "y";
        const currDir = dir[dirAccessor];
        let points = [];
        let centerX = (sx + tx) / 2;
        let centerY = (sy + ty) / 2;
        if (sourceDir[dirAccessor] * targetDir[dirAccessor] === -1) {
          centerX = dirAccessor === "x" ? sourceGapped.x + (targetGapped.x - sourceGapped.x) * stepPosition : (sourceGapped.x + targetGapped.x) / 2;
          centerY = dirAccessor === "y" ? sourceGapped.y + (targetGapped.y - sourceGapped.y) * stepPosition : (sourceGapped.y + targetGapped.y) / 2;
          const isVert = sourceDir[dirAccessor] === currDir === (dirAccessor === "x");
          points = isVert ? [{ x: centerX, y: sourceGapped.y }, { x: centerX, y: targetGapped.y }] : [{ x: sourceGapped.x, y: centerY }, { x: targetGapped.x, y: centerY }];
        } else {
          const useTargetSource = (dirAccessor === "x" ? sourceDir.x : sourceDir.y) === currDir;
          points = useTargetSource ? [{ x: targetGapped.x, y: sourceGapped.y }] : [{ x: sourceGapped.x, y: targetGapped.y }];
        }
        const pathPoints = [source, sourceGapped, ...points, targetGapped, target];
        const deduped = [];
        for (let i = 0; i < pathPoints.length; i++) {
          const p = pathPoints[i];
          const prev = deduped[deduped.length - 1];
          if (!prev || prev.x !== p.x || prev.y !== p.y)
            deduped.push(p);
        }
        let path = `M ${deduped[0].x} ${deduped[0].y}`;
        for (let i = 1; i < deduped.length - 1; i++) {
          path += " " + getBend(deduped[i - 1], deduped[i], deduped[i + 1], borderRadius);
        }
        path += ` L ${deduped[deduped.length - 1].x} ${deduped[deduped.length - 1].y}`;
        return { path, labelX: centerX, labelY: centerY };
      };
      const bezierPath = (sx, sy, ssIde, tx, ty, tSide, curvature = 0.25) => {
        const [scx, scy] = controlWithCurvature(ssIde, sx, sy, tx, ty, curvature);
        const [tcx, tcy] = controlWithCurvature(tSide, tx, ty, sx, sy, curvature);
        const path = `M${sx},${sy} C${scx},${scy} ${tcx},${tcy} ${tx},${ty}`;
        const labelX = sx * 0.125 + scx * 0.375 + tcx * 0.375 + tx * 0.125;
        const labelY = sy * 0.125 + scy * 0.375 + tcy * 0.375 + ty * 0.125;
        return { path, labelX, labelY };
      };
      const straightPath = (x1, y1, x2, y2) => `M ${x1} ${y1} L ${x2} ${y2}`;
      const computeEdgePath = (type, sx, sy, sSide, tx, ty, tSide, opts = {}) => {
        if (type === "straight")
          return { path: straightPath(sx, sy, tx, ty), labelX: (sx + tx) / 2, labelY: (sy + ty) / 2 };
        if (type === "step")
          return smoothStepPath(sx, sy, sSide, tx, ty, tSide, 0, opts.offset ?? 20, opts.stepPosition ?? 0.5);
        if (type === "smoothstep")
          return smoothStepPath(sx, sy, sSide, tx, ty, tSide, opts.borderRadius ?? 5, opts.offset ?? 20, opts.stepPosition ?? 0.5);
        return bezierPath(sx, sy, sSide, tx, ty, tSide, opts.curvature ?? 0.25);
      };
      const flowContainer = (el) => el?.closest("[data-flow]") || null;
      const anchorFlow = (el, container, vp) => {
        const r = el.getBoundingClientRect();
        return toFlowCoords(container, r.left + r.width / 2, r.top + r.height / 2, vp);
      };
      const getVp = (target) => {
        const container = target instanceof Element ? flowContainer(target) || document.querySelector("[data-flow]") : document.querySelector("[data-flow]");
        return { container, vp: container?.__flowViewport || null };
      };
      const inferSide = (handle, node) => {
        const declared = (handle.getAttribute("data-flow-side") || "").toLowerCase();
        if (declared === "left" || declared === "right" || declared === "top" || declared === "bottom") {
          return declared;
        }
        const h = handle.getBoundingClientRect();
        const n = node.getBoundingClientRect();
        const relX = (h.left + h.width / 2 - n.left) / (n.width || 1);
        const relY = (h.top + h.height / 2 - n.top) / (n.height || 1);
        const dl = relX, dr = 1 - relX, dt = relY, db = 1 - relY;
        const min = Math.min(dl, dr, dt, db);
        return min === dl ? "left" : min === dr ? "right" : min === dt ? "top" : "bottom";
      };
      const findNode = (id, container) => {
        if (!id)
          return null;
        let el = document.getElementById(id) || document.getElementById(`node-${id}`);
        if (el)
          return el;
        if (id.startsWith("node-")) {
          el = document.getElementById(id.slice(5));
          if (el)
            return el;
        }
        return (container || document).querySelector(`[data-id="${id}"], [data-node-id="${id}"]`);
      };
      const findHandle = (node, role) => {
        const real = (sel) => Array.from(node.querySelectorAll(sel)).find((el) => !el[IS_TEMPLATE_KEY] && !el.hasAttribute("data-for")) || null;
        return real(`[data-flow-handle="${role}"]`) || real(`[data-flow-handle-type="${role}"]`) || real("[data-flow-handle]");
      };
      const resolveNodeEndpoint = (node, handleId, defaultType, defaultSide) => {
        const p = node.position || node;
        const pos = { x: Number(p.x) || 0, y: Number(p.y) || 0 };
        const w = Number(node.width || node.w) || 192;
        const h = Number(node.height || node.h) || 90;
        let handle = null;
        let side = defaultSide;
        if (Array.isArray(node.handles) && node.handles.length > 0) {
          handle = handleId ? node.handles.find((item) => item.id === handleId) : node.handles.find((item) => item.type === defaultType) || node.handles[0];
          if (handle?.side)
            side = handle.side;
        }
        const sameSide = (node.handles || []).filter((item) => (item.side || (item.type === "source" ? "right" : "left")) === side);
        const idx = Math.max(0, sameSide.indexOf(handle));
        const count = Math.max(1, sameSide.length);
        const fraction = count === 1 ? 0.5 : (idx + 1) / (count + 1);
        let pt;
        if (side === "left")
          pt = { x: pos.x, y: pos.y + h * fraction };
        else if (side === "right")
          pt = { x: pos.x + w, y: pos.y + h * fraction };
        else if (side === "top")
          pt = { x: pos.x + w * fraction, y: pos.y };
        else
          pt = { x: pos.x + w * fraction, y: pos.y + h };
        return { pt, side };
      };
      const $flow = {
        /** Screen coordinates -> flow-space (public, xyflow pointToRendererPoint). */
        screenToFlow: (container, x, y, state) => toFlowCoords(container, x, y, state),
        /** Bounding box of a node collection in flow-space (supports parentId sub-flows). */
        getBounds: (nodes) => {
          if (!nodes || nodes.length === 0)
            return { x: 0, y: 0, w: 0, h: 0 };
          const nodeMap = /* @__PURE__ */ new Map();
          nodes.forEach((n) => {
            if (n.id)
              nodeMap.set(String(n.id), n);
          });
          const getAbsolutePos = (n) => {
            const p = n.position || n;
            let x = p.x || 0;
            let y = p.y || 0;
            if (n.parentId && nodeMap.has(String(n.parentId))) {
              const parentPos = getAbsolutePos(nodeMap.get(String(n.parentId)));
              x += parentPos.x;
              y += parentPos.y;
            }
            return { x, y };
          };
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          nodes.forEach((n) => {
            const abs = getAbsolutePos(n);
            const w = n.w || n.width || 160, h = n.h || n.height || 90;
            minX = Math.min(minX, abs.x);
            minY = Math.min(minY, abs.y);
            maxX = Math.max(maxX, abs.x + w);
            maxY = Math.max(maxY, abs.y + h);
          });
          return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
        },
        /** Center + zoom the viewport to fit all nodes (mutates viewport state). */
        fitView: (container, state, nodes, padding = 40) => {
          const bounds = $flow.getBounds(nodes);
          if (bounds.w <= 0 || bounds.h <= 0)
            return;
          const rect = container.getBoundingClientRect();
          const zoom = Math.min(
            (rect.width - padding * 2) / bounds.w,
            (rect.height - padding * 2) / bounds.h,
            1.5
          );
          state.x = (rect.width - bounds.w * zoom) / 2 - bounds.x * zoom;
          state.y = (rect.height - bounds.h * zoom) / 2 - bounds.y * zoom;
          state.zoom = zoom;
        },
        /** Zoom in on canvas viewport */
        zoomIn: (target, delta = 0.2) => {
          const { vp } = getVp(target);
          if (vp)
            vp.zoom = Math.min(4, (vp.zoom || 1) + delta);
        },
        /** Zoom out on canvas viewport */
        zoomOut: (target, delta = 0.2) => {
          const { vp } = getVp(target);
          if (vp)
            vp.zoom = Math.max(0.2, (vp.zoom || 1) - delta);
        },
        /** Reset canvas viewport position and zoom */
        reset: (target) => {
          const { vp } = getVp(target);
          if (vp) {
            vp.x = 0;
            vp.y = 0;
            vp.zoom = 1;
          }
        },
        /** Fit canvas view to current nodes */
        fit: (target, nodes, padding = 40) => {
          const { container, vp } = getVp(target);
          if (!container || !vp)
            return;
          let list = nodes;
          if (!list || list.length === 0) {
            try {
              list = context.evaluate(container, "nodes");
            } catch {
            }
          }
          if (list && list.length > 0)
            $flow.fitView(container, vp, list, padding);
        },
        /** Return SVG marker URL reference for arrowhead ends */
        marker: (type = "arrow") => `url(#flow-${type === "arrowclosed" ? "arrow-closed" : "arrow"})`,
        /**
         * Edge path string between two nodes computed in flow-space.
         * Fast-path: computes endpoints directly from reactive node proxies in memory
         * (Zero-Copy ZCZS, zero DOM reflows). Fallback: reads DOM node geometry.
         */
        edge: (sourceId, targetId, options = {}) => {
          let nodeA = null;
          let nodeB = null;
          if (options.nodeMap) {
            if (options.nodeMap instanceof Map) {
              nodeA = options.nodeMap.get(String(sourceId));
              nodeB = options.nodeMap.get(String(targetId));
            } else {
              nodeA = options.nodeMap[String(sourceId)];
              nodeB = options.nodeMap[String(targetId)];
            }
          } else if (Array.isArray(options.nodes)) {
            nodeA = options.nodes.find((n) => String(n.id) === String(sourceId));
            nodeB = options.nodes.find((n) => String(n.id) === String(targetId));
          }
          let s = null;
          let t = null;
          let sSide = "right";
          let tSide = "left";
          if (nodeA && nodeB) {
            const epA = resolveNodeEndpoint(nodeA, options.sourceHandle, "source", "right");
            const epB = resolveNodeEndpoint(nodeB, options.targetHandle, "target", "left");
            s = epA.pt;
            sSide = epA.side;
            t = epB.pt;
            tSide = epB.side;
          }
          if (!s || !t) {
            const a = findNode(sourceId, options.container);
            const b = findNode(targetId, options.container);
            if (!a || !b)
              return "";
            const container = options.container || flowContainer(a) || flowContainer(b);
            if (!container)
              return "";
            const vp = sharedViewport(a);
            const srcHandle = findHandle(a, "source");
            const tgtHandle = findHandle(b, "target");
            s = anchorFlow(srcHandle || a, container, vp);
            t = anchorFlow(tgtHandle || b, container, vp);
            sSide = srcHandle ? inferSide(srcHandle, a) : "right";
            tSide = tgtHandle ? inferSide(tgtHandle, b) : "left";
          }
          const res = computeEdgePath(options.type || "bezier", s.x, s.y, sSide, t.x, t.y, tSide, options);
          return {
            d: res.path,
            labelX: res.labelX,
            labelY: res.labelY,
            sourceX: s.x,
            sourceY: s.y,
            targetX: t.x,
            targetY: t.y,
            sourceSide: sSide,
            targetSide: tSide,
            toString() {
              return this.d;
            },
            valueOf() {
              return this.d;
            }
          };
        },
        /**
         * Reactive edge attached to two live DOM elements. Returns a reactive
         * `{ d, labelX, labelY }` computed on demand.
         */
        connect: (elA, elB, options = {}) => {
          const pathData = reactive({ d: "", labelX: 0, labelY: 0 });
          const update = () => {
            if (!elA || !elB || typeof elA.getBoundingClientRect !== "function")
              return;
            const container = flowContainer(elA) || flowContainer(elB);
            if (!container)
              return;
            const vp = sharedViewport(elA);
            const s = anchorFlow(elA, container, vp);
            const t = anchorFlow(elB, container, vp);
            const sSide = inferSide(elA, elA.parentElement || elA);
            const tSide = inferSide(elB, elB.parentElement || elB);
            const res = computeEdgePath(options.type || "bezier", s.x, s.y, sSide, t.x, t.y, tSide, options);
            pathData.d = res.path;
            pathData.labelX = res.labelX;
            pathData.labelY = res.labelY;
          };
          update();
          return pathData;
        }
      };
      context.$flow = $flow;
      return $flow;
    }
  };
  var flow_default2 = flowModule;

  // ux/src/modules/sprites/gql.ts
  var gql_exports = {};
  __export(gql_exports, {
    configureGqlClient: () => configureGqlClient,
    default: () => gql_default,
    gqlSprite: () => gqlSprite,
    gqlSpriteModule: () => gqlSpriteModule
  });
  init_debug();
  var defaultEndpoint = "/graphql";
  function configureGqlClient(config) {
    if (config.endpoint)
      defaultEndpoint = config.endpoint;
  }
  async function executeGraphQL(endpoint, query, variables, operationName) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        query,
        variables: variables || {},
        operationName
      })
    });
    if (!response.ok) {
      throw new Error(`GraphQL request failed: ${response.status} ${response.statusText}`);
    }
    const result = await response.json();
    if (result.errors) {
      return result;
    }
    return result;
  }
  function gqlSprite(runtime) {
    const endpoint = runtime.config?.gqlEndpoint || defaultEndpoint;
    return async (query, variables, options) => {
      const actualEndpoint = options?.endpoint || endpoint;
      const operationName = options?.operationName;
      const result = runtime.reactive({
        data: null,
        errors: null,
        loading: true,
        status: "loading"
      });
      try {
        const numericFields = [];
        const fieldMatch = query.match(/\{[\s\S]*?\}\s*$/m);
        if (fieldMatch) {
          const queryBody = fieldMatch[0];
          const topLevelFields = queryBody.match(/(?:query|mutation)\s*(?:\([^)]*\))?\s*\{([^{}]+)\{/);
          if (topLevelFields) {
            const fields = topLevelFields[1].split(",").map((f) => f.trim().split(" ")[0]);
            fields.forEach((f) => {
              if (/_id|_count|_amount|_price|_qty|num|age|year$/i.test(f)) {
                numericFields.push(f);
                heap.allocateNumeric(f);
              }
            });
          }
        }
        const response = await executeGraphQL(actualEndpoint, query, variables, operationName);
        if (response.data && typeof response.data === "object" && numericFields.length > 0) {
          const dataObj = response.data;
          Object.entries(dataObj).forEach(([key, value]) => {
            if (value && typeof value === "object" && !Array.isArray(value)) {
              const nested = value;
              Object.entries(nested).forEach(([field, fieldValue]) => {
                if (typeof fieldValue === "number" && numericFields.includes(field)) {
                  heap.setNumeric(`${field}_0`, fieldValue);
                }
              });
            }
          });
        }
        result.data = response.data;
        result.errors = response.errors || null;
        result.status = response.errors ? "error" : "success";
      } catch (err) {
        result.errors = [{
          message: errMsg(err)
        }];
        result.status = "error";
      } finally {
        result.loading = false;
      }
      return result;
    };
  }
  var gqlSpriteModule = {
    name: "gql",
    key: "$gql",
    sprites: (runtime) => gqlSprite(runtime)
  };
  var gql_default = gqlSpriteModule;

  // ux/src/modules/sprites/mcp.ts
  var mcp_exports2 = {};
  __export(mcp_exports2, {
    default: () => mcp_default,
    mcpModule: () => mcpModule
  });
  var mcpModule = {
    name: "mcp",
    key: "$mcp",
    sprites: (context) => {
      const client = context.mcp;
      class StreamBuffer {
        buffer = "";
        lastFlush = 0;
        signal;
        constructor(targetSignal) {
          this.signal = targetSignal;
        }
        append(chunk) {
          this.buffer += chunk;
          const now = performance.now();
          if (now - this.lastFlush > 16) {
            this.flush();
          }
        }
        flush() {
          this.signal.value = this.buffer;
          this.lastFlush = performance.now();
        }
      }
      return {
        /**
         * AI Sampling: $mcp.ask(prompt)
         */
        ask: (prompt) => {
          if (!client)
            return "Error: No MCP Server configured.";
          const output = reactive({ value: "" });
          const buffer = new StreamBuffer(output);
          const unsubscribe = client.onNotification("notifications/sampling/delta", (params) => {
            if (params.delta?.text) {
              buffer.append(params.delta.text);
            }
          });
          client.sendRequest("sampling/createMessage", {
            messages: [{ role: "user", content: { type: "text", text: prompt } }]
          }).then((res) => {
            if (res?.content?.text) {
              buffer.append(res.content.text);
              buffer.flush();
            }
          }).finally(() => {
            unsubscribe?.();
          });
          return output;
        },
        /**
         * Resource Reading: $mcp.read(uri)
         */
        read: async (uri) => {
          if (!client)
            throw new Error("No MCP Server configured.");
          const res = await client.sendRequest("resources/read", { uri });
          return res?.contents?.[0]?.text || null;
        },
        /**
         * Tool Calling: $mcp.call(name, args)
         */
        call: async (name, args = {}) => {
          if (!client)
            throw new Error("No MCP Server configured.");
          const res = await client.sendRequest("tools/call", { name, arguments: args });
          return res?.content?.[0] || null;
        }
      };
    }
  };
  var mcp_default = mcpModule;

  // ux/src/modules/sprites/periodicSync.ts
  var periodicSync_exports = {};
  __export(periodicSync_exports, {
    createPeriodicSyncApi: () => createPeriodicSyncApi,
    default: () => periodicSync_default,
    periodicSyncSpriteModule: () => periodicSyncSpriteModule
  });
  function createPeriodicSyncApi(runtime) {
    return {
      /**
       * Register a periodic background sync.
       * Returns reactive { status, error }.
       */
      register(tag, options) {
        return runPwaRegistrationOp(
          runtime,
          "periodicSync",
          async (reg) => {
            await reg.periodicSync.register(tag, options || {});
          },
          { featureLabel: "Periodic Background Sync API" }
        );
      },
      /**
       * Unregister a periodic sync tag.
       */
      unregister(tag) {
        return runPwaRegistrationOp(
          runtime,
          "periodicSync",
          async (reg) => {
            await reg.periodicSync.unregister(tag);
          },
          { featureLabel: "Periodic Background Sync API" }
        );
      },
      /**
       * Get all registered periodic sync tags.
       */
      get tags() {
        return runPwaRegistrationOp(
          runtime,
          "periodicSync",
          async (reg) => {
            return await reg.periodicSync.getTags();
          },
          { initialStatus: "loading", initialData: [], featureLabel: "Periodic Background Sync API" }
        );
      }
    };
  }
  var periodicSyncSpriteModule = {
    name: "periodicSync",
    key: "$periodicSync",
    sprites: (runtime) => createPeriodicSyncApi(runtime)
  };
  var periodicSync_default = periodicSyncSpriteModule;

  // ux/src/modules/sprites/predictive.ts
  var predictive_exports = {};
  __export(predictive_exports, {
    default: () => predictive_default,
    predictive: () => predictive,
    predictiveModule: () => predictiveModule
  });

  // ux/src/engine/topology.ts
  var TIER_CONFIGS = {
    0: {
      level: 0,
      name: "Mono-Thread (Fallback)",
      threads: 1,
      usesSharedArrayBuffer: false,
      usesWorkers: false,
      predictiveEngineDedicated: false
    },
    1: {
      level: 1,
      name: "Dual-Thread (Standard)",
      threads: 2,
      usesSharedArrayBuffer: ZCZS_SUPPORTED,
      usesWorkers: true,
      predictiveEngineDedicated: false
    },
    2: {
      level: 2,
      name: "Tri-Thread (Performance)",
      threads: 3,
      usesSharedArrayBuffer: ZCZS_SUPPORTED,
      usesWorkers: true,
      predictiveEngineDedicated: false
    },
    3: {
      level: 3,
      name: "Quad-Thread (Sovereign)",
      threads: 4,
      usesSharedArrayBuffer: ZCZS_SUPPORTED,
      usesWorkers: true,
      predictiveEngineDedicated: true
    }
  };
  var EngineTopology = class {
    currentTier = 0;
    workers = [];
    sharedBuffer = null;
    lagHistory = [];
    LAG_SAMPLE_SIZE = 60;
    LAG_THRESHOLD = 0.4;
    // 40% of frame budget
    FRAME_BUDGET = 16.67;
    // 60fps = 16.67ms per frame
    SCALE_COOLDOWN_MS = 5e3;
    // ignore lag spikes within 5s of a tier change
    MIN_SAMPLES_FOR_SCALE_UP = 5;
    // require history before scaling up
    autoScaleEnabled = true;
    monitoringInterval = null;
    lastScaleTime = 0;
    constructor() {
    }
    start() {
      this.boot();
    }
    /**
     * Boot probe - determines optimal tier based on environment
     * Spec 5.2.1: Auto-Adaptation Logic
     */
    boot() {
      const isCrossOriginIsolated = typeof crossOriginIsolated !== "undefined" && crossOriginIsolated;
      const cores = navigator.hardwareConcurrency || 2;
      const hasNexusIO = typeof globalThis.__NEXUS_IO__ !== "undefined";
      if (cores >= 4 && (isCrossOriginIsolated || hasNexusIO)) {
        this.currentTier = 3;
      } else if (cores >= 3 && (isCrossOriginIsolated || hasNexusIO)) {
        this.currentTier = 2;
      } else if (cores >= 2 && typeof Worker !== "undefined") {
        this.currentTier = 1;
      } else {
        this.currentTier = 0;
      }
      /* @__PURE__ */ console.log(`[Nexus Topology] Boot: Detected ${cores} cores, SAB: ${isCrossOriginIsolated}, NexusIO: ${hasNexusIO}`);
      /* @__PURE__ */ console.log(`[Nexus Topology] Selected Tier: ${this.currentTier} (${TIER_CONFIGS[this.currentTier].name})`);
      this.initializeTier();
    }
    /**
     * Initialize resources for the selected tier
     */
    async initializeTier() {
      const config = TIER_CONFIGS[this.currentTier];
      if (config.usesSharedArrayBuffer && ZCZS_SUPPORTED) {
        try {
          this.sharedBuffer = new SharedArrayBuffer(1024 * 1024);
          if (heap) {
            heap.attachSharedBuffer(this.sharedBuffer);
          }
          /* @__PURE__ */ console.log("[Nexus Topology] SharedArrayBuffer initialized");
        } catch (e) {
          console.warn("[Nexus Topology] Failed to initialize SAB, falling back:", e);
          this.currentTier = Math.max(0, this.currentTier - 1);
          this.initializeTier();
          return;
        }
      }
      this.terminateWorkers();
      if (this.autoScaleEnabled && this.currentTier > 0) {
        this.startMonitoring();
      } else {
        this.stopMonitoring();
      }
    }
    /**
     * Lazily ensure workers are spawned for the current tier.
     * Defers worker thread creation until runInWorker() or an off-thread task is invoked.
     */
    async ensureWorkers() {
      const config = TIER_CONFIGS[this.currentTier];
      if (config.usesWorkers && this.currentTier > 0 && this.workers.length === 0) {
        await this.spawnWorkers(this.currentTier);
      }
    }
    /**
     * Spawn worker threads based on tier
     */
    async spawnWorkers(tier) {
      const config = TIER_CONFIGS[tier];
      const workerCount = config.threads - 1;
      this.terminateWorkers();
      for (let i = 0; i < workerCount; i++) {
        try {
          let scriptSrc = "/dist/logic.worker.js";
          if (typeof document !== "undefined") {
            let current = null;
            if (document.currentScript instanceof HTMLScriptElement) {
              current = document.currentScript.src;
            } else {
              const scriptEl = document.querySelector('script[src*="nexus-ux"]');
              if (scriptEl instanceof HTMLScriptElement) {
                current = scriptEl.src;
              }
            }
            if (current) {
              const isMin = current.includes(".min.js");
              const base = current.substring(0, current.lastIndexOf("/"));
              scriptSrc = `${base}/logic.worker.${isMin ? "min.js" : "js"}`;
            }
          }
          const worker = new Worker(scriptSrc, { type: "module" });
          worker.onmessage = (e) => {
            const data = e.data;
            if (data && typeof data === "object" && "id" in data) {
              const pending = pendingWorkerTasks.get(data.id);
              if (pending) {
                pendingWorkerTasks.delete(data.id);
                if (data.type === "RESULT" || data.type === "FN_RESULT") {
                  pending.resolve(data.payload);
                } else if (data.type === "ERROR" || data.type === "FN_ERROR") {
                  pending.reject(new Error(data.error || "Worker task execution failed"));
                }
              }
            }
          };
          if (this.sharedBuffer) {
            worker.postMessage({ type: "INIT_HEAP", payload: this.sharedBuffer });
          }
          this.workers.push(worker);
        } catch (e) {
          console.warn(`[Nexus Topology] Failed to spawn worker ${i}:`, e);
        }
      }
      /* @__PURE__ */ console.log(`[Nexus Topology] Spawned ${this.workers.length} worker(s) for Tier ${tier}`);
    }
    /**
     * Terminate all worker threads
     */
    terminateWorkers() {
      this.workers.forEach((w) => w.terminate());
      this.workers = [];
      pendingWorkerTasks.forEach((p) => p.reject(new Error("Worker terminated")));
      pendingWorkerTasks.clear();
    }
    /**
     * Start lag variance monitoring for auto-scaling
     * Spec 5.1.2: The Autoscale Mechanism
     */
    startMonitoring() {
      if (this.monitoringInterval)
        return;
      this.monitoringInterval = setInterval(() => {
        this.measureLag();
      }, 1e3);
    }
    stopMonitoring() {
      if (this.monitoringInterval) {
        clearInterval(this.monitoringInterval);
        this.monitoringInterval = null;
      }
    }
    /**
     * Measure frame lag and trigger scale up/down
     */
    measureLag() {
      requestAnimationFrame((t1) => {
        requestAnimationFrame((t2) => {
          const frameTime = t2 - t1;
          const lag = Math.max(0, frameTime - this.FRAME_BUDGET);
          const lagRatio = lag / this.FRAME_BUDGET;
          this.lagHistory.push(lagRatio);
          if (this.lagHistory.length > this.LAG_SAMPLE_SIZE) {
            this.lagHistory.shift();
          }
          const avgLag = this.lagHistory.reduce((a, b) => a + b, 0) / this.lagHistory.length;
          const now = performance.now();
          if (now - this.lastScaleTime < this.SCALE_COOLDOWN_MS) {
            return;
          }
          if (avgLag > this.LAG_THRESHOLD && this.currentTier < 3 && this.lagHistory.length >= this.MIN_SAMPLES_FOR_SCALE_UP) {
            this.scaleUp();
          } else if (avgLag < 0.1 && this.currentTier > 0 && this.lagHistory.length >= this.LAG_SAMPLE_SIZE) {
            this.scaleDown();
          }
        });
      });
    }
    /**
     * Scale up to higher tier
     */
    async scaleUp() {
      const newTier = this.currentTier + 1;
      /* @__PURE__ */ console.log(`[UX Topology] Scaling UP from Tier ${this.currentTier} to Tier ${newTier}`);
      this.lagHistory = [];
      this.lastScaleTime = performance.now();
      this.currentTier = newTier;
      await this.initializeTier();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("ux:topology-scale", {
          detail: { tier: this.currentTier, direction: "up" }
        }));
      }
    }
    /**
     * Scale down to lower tier
     */
    async scaleDown() {
      const newTier = this.currentTier - 1;
      if (newTier < 0)
        return;
      /* @__PURE__ */ console.log(`[UX Topology] Scaling DOWN from Tier ${this.currentTier} to Tier ${newTier}`);
      this.lagHistory = [];
      this.lastScaleTime = performance.now();
      this.currentTier = newTier;
      await this.initializeTier();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("ux:topology-scale", {
          detail: { tier: this.currentTier, direction: "down" }
        }));
      }
    }
    /**
     * Get current tier configuration
     */
    getTier() {
      return this.currentTier;
    }
    /**
     * Get tier configuration
     */
    getTierConfig() {
      return TIER_CONFIGS[this.currentTier];
    }
    /**
     * Get number of active workers
     */
    getActiveWorkers() {
      return this.workers.length;
    }
    /**
     * Check if SAB is available
     */
    isSABAvailable() {
      return !!this.sharedBuffer;
    }
    /**
     * Get lag variance
     */
    getLagVariance() {
      if (this.lagHistory.length === 0)
        return 0;
      return this.lagHistory.reduce((a, b) => a + b, 0) / this.lagHistory.length;
    }
    /**
     * Get SharedArrayBuffer for cross-thread communication
     */
    getSharedBuffer() {
      return this.sharedBuffer;
    }
    /**
     * Enable/disable auto-scaling
     */
    setAutoScale(enabled) {
      this.autoScaleEnabled = enabled;
      if (enabled && this.currentTier > 0) {
        this.startMonitoring();
      } else if (this.monitoringInterval) {
        clearInterval(this.monitoringInterval);
        this.monitoringInterval = null;
      }
    }
    /**
     * Force specific tier (for testing or manual override)
     */
    async setTier(tier) {
      if (tier === this.currentTier)
        return;
      /* @__PURE__ */ console.log(`[Nexus Topology] Manual tier change: ${this.currentTier} -> ${tier}`);
      this.currentTier = tier;
      await this.initializeTier();
    }
    /**
     * Get worker for task distribution
     */
    getWorker(index) {
      return this.workers[index % this.workers.length] || null;
    }
    /**
     * Get all active workers
     */
    getWorkers() {
      return this.workers;
    }
    /**
     * Dispatches a named task to a worker thread from the pool.
     */
    async executeTask(taskName, payload) {
      await this.ensureWorkers();
      if (this.workers.length === 0) {
        throw new Error(`No workers available to execute task: ${taskName}`);
      }
      const id = ++taskIdCounter;
      const worker = this.workers[workerRoundRobin % this.workers.length];
      workerRoundRobin = (workerRoundRobin + 1) % this.workers.length;
      return new Promise((resolve, reject) => {
        pendingWorkerTasks.set(id, { resolve, reject });
        try {
          worker.postMessage({
            type: "EXECUTE",
            id,
            taskName,
            payload
          });
        } catch (err) {
          pendingWorkerTasks.delete(id);
          reject(err);
        }
      });
    }
    /**
     * Cleanup resources
     */
    dispose() {
      if (this.monitoringInterval) {
        clearInterval(this.monitoringInterval);
        this.monitoringInterval = null;
      }
      this.terminateWorkers();
      this.sharedBuffer = null;
    }
  };
  var topology = new EngineTopology();
  var taskIdCounter = 0;
  var pendingWorkerTasks = /* @__PURE__ */ new Map();
  var workerRoundRobin = 0;
  async function runInWorker(fn, args, transferable) {
    const callArgs = args ? Array.from(args) : [];
    await topology.ensureWorkers();
    const workers = topology.getWorkers();
    if (workers.length === 0) {
      return await fn(...callArgs);
    }
    const id = ++taskIdCounter;
    const worker = workers[workerRoundRobin % workers.length];
    workerRoundRobin = (workerRoundRobin + 1) % workers.length;
    return new Promise((resolve, reject) => {
      pendingWorkerTasks.set(id, { resolve, reject });
      try {
        worker.postMessage({
          type: "EXECUTE_FN",
          id,
          fn: fn.toString(),
          args: callArgs
        }, transferable || []);
      } catch (err) {
        pendingWorkerTasks.delete(id);
        reject(err);
      }
    });
  }

  // ux/src/engine/predictive.ts
  var Quadtree = class _Quadtree {
    bounds;
    capacity;
    depth = 0;
    points = [];
    divided = false;
    northeast = null;
    northwest = null;
    southeast = null;
    southwest = null;
    constructor(bounds, capacity = 10) {
      this.bounds = bounds;
      this.capacity = capacity;
    }
    insert(el, x, y) {
      if (!this.contains(x, y))
        return false;
      if (this.points.length < this.capacity) {
        this.points.push({ el, x, y });
        return true;
      }
      let allIdentical = true;
      for (let i = 0; i < this.points.length; i++) {
        if (this.points[i].x !== x || this.points[i].y !== y) {
          allIdentical = false;
          break;
        }
      }
      if (allIdentical || this.depth >= 8) {
        this.points.push({ el, x, y });
        return true;
      }
      if (!this.divided) {
        this.subdivide();
      }
      return this.northeast.insert(el, x, y) || this.northwest.insert(el, x, y) || this.southeast.insert(el, x, y) || this.southwest.insert(el, x, y);
    }
    subdivide() {
      const { x, y, width, height } = this.bounds;
      const w = width / 2;
      const h = height / 2;
      this.northeast = new _Quadtree({ x: x + w, y, width: w, height: h }, this.capacity);
      this.northwest = new _Quadtree({ x, y, width: w, height: h }, this.capacity);
      this.southeast = new _Quadtree({ x: x + w, y: y + h, width: w, height: h }, this.capacity);
      this.southwest = new _Quadtree({ x, y: y + h, width: w, height: h }, this.capacity);
      this.northeast.depth = this.depth + 1;
      this.northwest.depth = this.depth + 1;
      this.southeast.depth = this.depth + 1;
      this.southwest.depth = this.depth + 1;
      this.divided = true;
    }
    contains(x, y) {
      return x >= this.bounds.x && x <= this.bounds.x + this.bounds.width && y >= this.bounds.y && y <= this.bounds.y + this.bounds.height;
    }
    query(range, found = /* @__PURE__ */ new Set()) {
      if (range.x > this.bounds.x + this.bounds.width || range.x + range.width < this.bounds.x || range.y > this.bounds.y + this.bounds.height || range.y + range.height < this.bounds.y) {
        return found;
      }
      for (const p of this.points) {
        if (p.x >= range.x && p.x <= range.x + range.width && p.y >= range.y && p.y <= range.y + range.height) {
          found.add(p.el);
        }
      }
      if (this.divided) {
        this.northwest.query(range, found);
        this.northeast.query(range, found);
        this.southwest.query(range, found);
        this.southeast.query(range, found);
      }
      return found;
    }
    clear() {
      this.points = [];
      if (this.divided) {
        this.northwest?.clear();
        this.northeast?.clear();
        this.southwest?.clear();
        this.southeast?.clear();
        this.divided = false;
      }
    }
  };
  var CorePredictiveEngine = class {
    history = [];
    quadtree;
    candidateMap = /* @__PURE__ */ new Map();
    candidateRects = [];
    viewportWidth = 1920;
    viewportHeight = 1080;
    cleanupFns = [];
    prewarmHook = null;
    activePredictiveNodes = /* @__PURE__ */ new Set();
    eyeTrackingActive = false;
    voiceIntentActive = false;
    debugTracker;
    fadeTimer = null;
    velocity = { x: 0, y: 0, z: 0, t: 1 };
    quadtreeDebounce = null;
    scheduleQuadtreeRebuild() {
      if (this.quadtreeDebounce !== null)
        return;
      if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
        this.quadtreeDebounce = window.requestIdleCallback(() => {
          this.quadtreeDebounce = null;
          this.rebuildQuadtree();
        }, { timeout: 1e3 });
      } else if (typeof window !== "undefined") {
        this.quadtreeDebounce = window.setTimeout(() => {
          this.quadtreeDebounce = null;
          this.rebuildQuadtree();
        }, 200);
      }
    }
    constructor() {
      if (typeof window !== "undefined") {
        this.viewportWidth = window.innerWidth;
        this.viewportHeight = window.innerHeight;
        this.init();
      }
    }
    init() {
      this.rebuildQuadtree();
      if (typeof window === "undefined")
        return;
      const setupDebugTracker = () => {
        if (typeof document !== "undefined" && document.body && document.documentElement.hasAttribute("data-debug") && !this.debugTracker) {
          const svgNS = "http://www.w3.org/2000/svg";
          const svg = document.createElementNS(svgNS, "svg");
          svg.setAttribute("class", "nexus-predictive-tracker");
          svg.style.position = "fixed";
          svg.style.pointerEvents = "none";
          svg.style.zIndex = "999999";
          svg.style.overflow = "visible";
          svg.style.transform = "translate(-50%, -50%)";
          svg.style.width = "200px";
          svg.style.height = "200px";
          svg.style.left = "-1000px";
          svg.style.top = "-1000px";
          const halo = document.createElementNS(svgNS, "circle");
          halo.setAttribute("cx", "100");
          halo.setAttribute("cy", "100");
          halo.setAttribute("r", "20");
          halo.setAttribute("fill", "rgba(99, 102, 241, 0.15)");
          halo.setAttribute("stroke", "rgba(99, 102, 241, 0.6)");
          halo.setAttribute("stroke-width", "1.5");
          svg.appendChild(halo);
          const line = document.createElementNS(svgNS, "line");
          line.setAttribute("x1", "100");
          line.setAttribute("y1", "100");
          line.setAttribute("x2", "100");
          line.setAttribute("y2", "100");
          line.setAttribute("stroke", "rgba(99, 102, 241, 0.6)");
          line.setAttribute("stroke-width", "2");
          line.setAttribute("stroke-dasharray", "3 3");
          line.style.opacity = "0";
          svg.appendChild(line);
          const targetLine = document.createElementNS(svgNS, "line");
          targetLine.setAttribute("x1", "100");
          targetLine.setAttribute("y1", "100");
          targetLine.setAttribute("x2", "100");
          targetLine.setAttribute("y2", "100");
          targetLine.setAttribute("stroke", "rgba(34, 197, 94, 0.8)");
          targetLine.setAttribute("stroke-width", "2");
          targetLine.style.opacity = "0";
          svg.appendChild(targetLine);
          document.body.appendChild(svg);
          this.debugTracker = { svg, halo, line, targetLine };
        }
      };
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", setupDebugTracker);
      } else {
        setupDebugTracker();
      }
      const onDomMutated = () => this.scheduleQuadtreeRebuild();
      document.addEventListener("ux:dom-mutated", onDomMutated, { passive: true });
      let predictionRaf = null;
      const schedulePrediction = () => {
        if (predictionRaf !== null)
          return;
        predictionRaf = requestAnimationFrame(() => {
          predictionRaf = null;
          this.processPrediction();
        });
      };
      const onMouseMove = (e) => {
        setupDebugTracker();
        this.recordPoint(e.clientX, e.clientY, 0, performance.now());
        schedulePrediction();
      };
      const onTouchStart = (e) => {
        if (e.touches.length > 0) {
          const touch = e.touches[0];
          this.prewarmElementAtPoint(touch.clientX, touch.clientY);
          this.recordPoint(touch.clientX, touch.clientY, 0, performance.now());
        }
      };
      const onTouchMove = (e) => {
        if (e.touches.length > 0) {
          const touch = e.touches[0];
          this.recordPoint(touch.clientX, touch.clientY, 0, performance.now());
          schedulePrediction();
        }
      };
      const onPointerMove = (e) => {
        if (e.pointerType === "pen") {
          const z = e.pressure ? e.pressure * 10 : 1;
          this.recordPoint(e.clientX, e.clientY, z, performance.now());
          schedulePrediction();
        }
      };
      const onFocusIn = (e) => {
        if (e.target instanceof HTMLElement && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) {
          this.prewarmElement(e.target);
        }
      };
      let gamepadTimer = null;
      let connectedGamepadsCount = 0;
      const pollGamepad = () => {
        if (connectedGamepadsCount <= 0) {
          gamepadTimer = null;
          return;
        }
        if (typeof navigator !== "undefined" && navigator.getGamepads) {
          const gamepads = navigator.getGamepads();
          for (const gp of gamepads) {
            if (gp && (gp.buttons.some((b) => b.pressed) || gp.axes.some((a) => Math.abs(a) > 0.2))) {
              const active = document.activeElement;
              if (active instanceof HTMLElement) {
                this.prewarmElement(active);
              }
            }
          }
        }
        gamepadTimer = requestAnimationFrame(pollGamepad);
      };
      const onGamepadConnected = () => {
        connectedGamepadsCount++;
        if (gamepadTimer === null) {
          gamepadTimer = requestAnimationFrame(pollGamepad);
        }
      };
      const onGamepadDisconnected = () => {
        connectedGamepadsCount = Math.max(0, connectedGamepadsCount - 1);
      };
      window.addEventListener("gamepadconnected", onGamepadConnected, { passive: true });
      window.addEventListener("gamepaddisconnected", onGamepadDisconnected, { passive: true });
      window.addEventListener("mousemove", onMouseMove, { passive: true });
      window.addEventListener("touchstart", onTouchStart, { passive: true });
      window.addEventListener("touchmove", onTouchMove, { passive: true });
      window.addEventListener("pointermove", onPointerMove, { passive: true });
      window.addEventListener("focusin", onFocusIn, { passive: true });
      this.cleanupFns.push(() => {
        document.removeEventListener("ux:dom-mutated", onDomMutated);
        window.removeEventListener("gamepadconnected", onGamepadConnected);
        window.removeEventListener("gamepaddisconnected", onGamepadDisconnected);
        window.removeEventListener("mousemove", onMouseMove);
        window.removeEventListener("touchstart", onTouchStart);
        window.removeEventListener("touchmove", onTouchMove);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("focusin", onFocusIn);
        if (predictionRaf !== null)
          cancelAnimationFrame(predictionRaf);
        if (gamepadTimer)
          cancelAnimationFrame(gamepadTimer);
        if (this.quadtreeDebounce !== null) {
          if (typeof window.cancelIdleCallback === "function") {
            window.cancelIdleCallback(this.quadtreeDebounce);
          } else {
            clearTimeout(this.quadtreeDebounce);
          }
        }
      });
    }
    recordPoint(x, y, z, t) {
      this.history.push({ x, y, z, t });
      if (this.history.length > 5)
        this.history.shift();
    }
    prewarmManifest = /* @__PURE__ */ new Set();
    parseSrcset(value) {
      const urls = [];
      if (!value)
        return urls;
      const candidates = value.split(",");
      for (const cand of candidates) {
        const trimmed = cand.trim();
        if (!trimmed)
          continue;
        const urlToken = trimmed.split(/\s+/)[0];
        if (urlToken)
          urls.push(urlToken);
      }
      return urls;
    }
    extractTargetUrls(el) {
      const urls = [];
      const href = el.getAttribute("href");
      if (href)
        urls.push(href);
      const src = el.getAttribute("src");
      if (src)
        urls.push(src);
      const action = el.getAttribute("action");
      if (action)
        urls.push(action);
      const dataAttr = el.getAttribute("data");
      if (dataAttr && el.tagName === "OBJECT")
        urls.push(dataAttr);
      const srcset = el.getAttribute("srcset");
      if (srcset)
        urls.push(...this.parseSrcset(srcset));
      const comp = el.getAttribute("data-component") || el.getAttribute("data-component-path");
      if (comp && !el.hasAttribute("data-route")) {
        const trimmed = comp.trim();
        if (trimmed.startsWith("'") && trimmed.endsWith("'") || trimmed.startsWith('"') && trimmed.endsWith('"')) {
          urls.push(trimmed.slice(1, -1).trim());
        } else if (!trimmed.includes(" ") && !trimmed.includes("||") && !trimmed.includes("&&") && (trimmed.startsWith("/") || trimmed.endsWith(".html") || trimmed.endsWith(".md"))) {
          urls.push(trimmed);
        }
      }
      const routeLink = el.getAttribute("data-route-link");
      if (routeLink)
        urls.push(routeLink);
      const isWarmableLocalTarget = (rawUrl) => {
        const cleaned = rawUrl.trim();
        return cleaned.startsWith("/_pages/") || cleaned.startsWith("/_components/") || cleaned.startsWith("/_assets/") || cleaned.startsWith("_pages/") || cleaned.startsWith("_components/") || cleaned.startsWith("_assets/");
      };
      return Array.from(new Set(urls.filter(isWarmableLocalTarget)));
    }
    rebuildQuadtree() {
      this.quadtree = new Quadtree({
        x: 0,
        y: 0,
        width: this.viewportWidth,
        height: this.viewportHeight
      });
      this.candidateMap.clear();
      this.candidateRects = [];
      let nextId = 1;
      if (typeof document === "undefined")
        return;
      const candidates = document.querySelectorAll(
        "a, button, input, [href], [data-route-link], [data-component], [data-on-click]"
      );
      const len = candidates.length;
      const isLowTier = topology.getTier() < 2;
      for (let i = 0; i < len; i++) {
        const el = candidates[i];
        if (el instanceof HTMLElement) {
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const id = nextId++;
            this.candidateMap.set(id, el);
            this.candidateRects.push({
              id,
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height
            });
            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            this.quadtree.insert(el, centerX, centerY);
            if (isLowTier && !el.__nxsPrewarmAttached) {
              el.__nxsPrewarmAttached = true;
              el.addEventListener("pointerenter", () => this.prewarmElement(el), { passive: true });
            }
          }
        }
      }
    }
    async processPrediction() {
      if (this.history.length < 3)
        return;
      const isLowTier = topology.getTier() < 2;
      if (isLowTier) {
        return;
      }
      try {
        const result = await topology.executeTask("PREDICT_TRAJECTORY", {
          history: this.history,
          candidates: this.candidateRects
        });
        if (!result || !result.matchedIds)
          return;
        if (this.debugTracker && result.snappedTarget) {
          const p22 = this.history[this.history.length - 1];
          const targetX = 100 + (result.snappedTarget.cx - p22.x);
          const targetY = 100 + (result.snappedTarget.cy - p22.y);
          this.debugTracker.targetLine.setAttribute("x2", targetX.toString());
          this.debugTracker.targetLine.setAttribute("y2", targetY.toString());
          this.debugTracker.targetLine.style.opacity = "1";
        }
        const newPredictiveNodes2 = /* @__PURE__ */ new Set();
        const matchedLen = result.matchedIds.length;
        for (let i = 0; i < matchedLen; i++) {
          const el = this.candidateMap.get(result.matchedIds[i]);
          if (el)
            newPredictiveNodes2.add(el);
        }
        newPredictiveNodes2.forEach((node) => {
          if (!this.activePredictiveNodes.has(node)) {
            this.prewarmElement(node);
          }
        });
        this.activePredictiveNodes.forEach((node) => {
          if (!newPredictiveNodes2.has(node)) {
            node.classList.remove("nexus-predictive-warm");
            node.dispatchEvent(new CustomEvent("nexus:predictive-cool"));
          }
        });
        this.activePredictiveNodes = newPredictiveNodes2;
        return;
      } catch (_err) {
      }
      const p0 = this.history[this.history.length - 3];
      const p2 = this.history[this.history.length - 1];
      const dt = (p2.t - p0.t) / 1e3;
      if (dt <= 0)
        return;
      const vx = (p2.x - p0.x) / dt;
      const vy = (p2.y - p0.y) / dt;
      const speed = Math.sqrt(vx * vx + vy * vy);
      this.velocity = { x: vx, y: vy, z: 0, t: dt };
      if (this.debugTracker) {
        this.debugTracker.svg.style.left = `${p2.x}px`;
        this.debugTracker.svg.style.top = `${p2.y}px`;
        const targetR = Math.min(80, Math.max(20, 20 + speed * 0.05));
        this.debugTracker.halo.setAttribute("r", targetR.toString());
        const trajX = 100 + vx * 0.1;
        const trajY = 100 + vy * 0.1;
        this.debugTracker.line.setAttribute("x2", trajX.toString());
        this.debugTracker.line.setAttribute("y2", trajY.toString());
        this.debugTracker.line.style.opacity = speed > 30 ? "1" : "0";
      }
      if (this.fadeTimer)
        clearTimeout(this.fadeTimer);
      this.fadeTimer = setTimeout(() => {
        this.velocity = { x: 0, y: 0, z: 0, t: 1 };
        if (this.debugTracker) {
          this.debugTracker.line.style.opacity = "0";
          this.debugTracker.targetLine.style.opacity = "0";
        }
      }, 150);
      if (speed < 50)
        return;
      const timeHorizon = 0.15;
      const projX = p2.x + vx * timeHorizon;
      const projY = p2.y + vy * timeHorizon;
      const minX = Math.min(p2.x, projX) - 20;
      const minY = Math.min(p2.y, projY) - 20;
      const maxX = Math.max(p2.x, projX) + 20;
      const maxY = Math.max(p2.y, projY) + 20;
      const range = {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY
      };
      const newPredictiveNodes = this.quadtree.query(range);
      let snappedTarget = void 0;
      let minD = Infinity;
      newPredictiveNodes.forEach((target) => {
        const rect = target.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const d = Math.hypot(cx - projX, cy - projY);
        if (d < minD) {
          minD = d;
          snappedTarget = { cx, cy };
        }
      });
      if (this.debugTracker) {
        if (snappedTarget) {
          const target = snappedTarget;
          const targetX = 100 + (target.cx - p2.x);
          const targetY = 100 + (target.cy - p2.y);
          this.debugTracker.targetLine.setAttribute("x2", targetX.toString());
          this.debugTracker.targetLine.setAttribute("y2", targetY.toString());
          this.debugTracker.targetLine.style.opacity = "1";
        } else {
          this.debugTracker.targetLine.style.opacity = "0";
        }
      }
      newPredictiveNodes.forEach((node) => {
        if (!this.activePredictiveNodes.has(node)) {
          this.prewarmElement(node);
        }
      });
      this.activePredictiveNodes.forEach((node) => {
        if (!newPredictiveNodes.has(node)) {
          node.classList.remove("nexus-predictive-warm");
          node.dispatchEvent(new CustomEvent("nexus:predictive-cool"));
        }
      });
      this.activePredictiveNodes = newPredictiveNodes;
    }
    prewarmElementAtPoint(x, y) {
      if (typeof document === "undefined")
        return;
      const el = document.elementFromPoint(x, y);
      if (el instanceof HTMLElement) {
        this.prewarmElement(el);
      }
    }
    prewarmElement(el) {
      el.classList.add("nexus-predictive-warm");
      el.dispatchEvent(
        new CustomEvent("nexus:predictive-warm", {
          detail: { velocity: this.velocity }
        })
      );
      const targets = this.extractTargetUrls(el);
      targets.forEach((url) => {
        if (!this.prewarmManifest.has(url)) {
          this.prewarmManifest.add(url);
          cacheEngine.fetchWithCache(url, { storage: "session", responseType: "text" }).catch(() => {
          });
        }
      });
    }
    /**
     * Reactive Real-Time DOM Integration:
     * Called by the central MutationObserver when new DOM nodes are mounted or morphed.
     * Defers execution to queueMicrotask to ensure synchronous layout thrashing (getBoundingClientRect)
     * never interrupts DOM element rendering or component adoption.
     */
    onNodesAdded(nodes) {
      if (typeof document === "undefined")
        return;
      const nodeList = Array.from(nodes);
      if (nodeList.length === 0)
        return;
      queueMicrotask(() => {
        const processElement = (el) => {
          const urls = this.extractTargetUrls(el);
          urls.forEach((url) => {
            if (!this.prewarmManifest.has(url)) {
              this.prewarmManifest.add(url);
              cacheEngine.fetchWithCache(url, { storage: "session", responseType: "text" }).catch(() => {
              });
            }
          });
        };
        nodeList.forEach((node) => {
          if (node instanceof HTMLElement) {
            processElement(node);
            node.querySelectorAll("*").forEach((child) => {
              if (child instanceof HTMLElement)
                processElement(child);
            });
          }
        });
        this.scheduleQuadtreeRebuild();
      });
    }
    setPrewarmHook(fn) {
      this.prewarmHook = fn;
    }
    // Opt-In Hardware Permission API Methods
    enableEyeTracking(options = {}) {
      this.eyeTrackingActive = true;
      if (typeof document !== "undefined" && document.documentElement.hasAttribute("data-debug")) {
        /* @__PURE__ */ console.log("[Predictive Core] Opt-In Eye-Tracking activated with options:", options);
      }
    }
    enableVoiceIntent(options = {}) {
      this.voiceIntentActive = true;
      if (typeof document !== "undefined" && document.documentElement.hasAttribute("data-debug")) {
        /* @__PURE__ */ console.log("[Predictive Core] Opt-In Voice Intent activated with options:", options);
      }
    }
    dispose() {
      this.cleanupFns.forEach((fn) => fn());
      this.quadtree.clear();
      if (this.debugTracker && this.debugTracker.svg.parentNode) {
        this.debugTracker.svg.parentNode.removeChild(this.debugTracker.svg);
      }
    }
  };
  var corePredictiveEngine = new CorePredictiveEngine();

  // ux/src/modules/sprites/predictive.ts
  var predictive = corePredictiveEngine;
  var predictiveModule = {
    name: "predictive",
    key: "$predictive",
    sprites: (context) => {
      context.predictive = corePredictiveEngine;
      return corePredictiveEngine;
    }
  };
  var predictive_default = predictiveModule;

  // ux/src/modules/sprites/push.ts
  var push_exports = {};
  __export(push_exports, {
    createPushApi: () => createPushApi,
    default: () => push_default,
    pushSpriteModule: () => pushSpriteModule
  });
  init_debug();
  function urlBase64ToUint8Array(base64String) {
    const padding = "=".repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
    const rawData = atob(base64);
    const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
    for (let i = 0; i < rawData.length; ++i) {
      outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
  }
  function createPushApi(runtime) {
    const state = runtime.reactive({
      subscription: null,
      status: "idle",
      error: null
    });
    if (hasServiceWorker()) {
      navigator.serviceWorker.ready.then((reg) => {
        reg.pushManager.getSubscription().then((sub) => {
          if (sub) {
            state.subscription = sub;
            state.status = "active";
          }
        }).catch(() => {
        });
      }).catch(() => {
      });
    }
    return {
      get subscription() {
        return state.subscription;
      },
      get status() {
        return state.status;
      },
      /**
       * Subscribe to push notifications.
       * @param applicationServerKey - VAPID public key (base64 or Uint8Array)
       */
      subscribe(applicationServerKey) {
        const op = createPwaAsyncOp(runtime, { data: null });
        if (!hasServiceWorker()) {
          op.error = "Service Worker not available";
          op.status = "error";
          return op;
        }
        state.status = "subscribing";
        (async () => {
          try {
            const reg = await navigator.serviceWorker.ready;
            const keyBytes = typeof applicationServerKey === "string" ? urlBase64ToUint8Array(applicationServerKey) : applicationServerKey;
            const sub = await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: keyBytes
            });
            state.subscription = sub;
            state.status = "active";
            op.data = sub;
            op.status = "success";
          } catch (err) {
            const message = errMsg(err);
            state.error = message;
            state.status = "error";
            op.error = message;
            op.status = "error";
          }
        })();
        return op;
      },
      /**
       * Unsubscribe from push notifications.
       */
      unsubscribe() {
        if (!state.subscription) {
          return createPwaAsyncOp(runtime, { status: "error", error: "No active subscription" });
        }
        return runPwaOp(runtime, async () => {
          await state.subscription.unsubscribe();
          state.subscription = null;
          state.status = "idle";
        });
      }
    };
  }
  var pushSpriteModule = {
    name: "push",
    key: "$push",
    sprites: (runtime) => createPushApi(runtime)
  };
  var push_default = pushSpriteModule;

  // ux/src/modules/sprites/selector.ts
  var selector_exports = {};
  __export(selector_exports, {
    default: () => selector_default,
    resolveSelector: () => resolveSelector,
    resolveTargetElements: () => resolveTargetElements
  });

  // ux/src/engine/agent.ts
  init_debug();
  init_consts();
  var DEFAULT_CONFIG = {
    enabled: true,
    captureHeap: true,
    captureStack: true,
    maxStackDepth: 20,
    emitToConsole: true,
    emitToPlatform: false
    // Disabled by default - requires platform endpoint
  };
  var SelfHealAgent = class {
    config;
    beaconHistory = [];
    maxHistorySize = 10;
    heapSnapshot = null;
    isCapturing = false;
    globalErrorHandler = null;
    globalRejectionHandler = null;
    runtime = null;
    constructor(runtime, config = {}) {
      if (runtime) {
        this.runtime = runtime;
        this.runtime.agent = this;
      }
      this.config = { ...DEFAULT_CONFIG, ...config };
      this.setupGlobalHandlers();
    }
    /**
     * Setup global error handlers for automatic beacon capture
     */
    setupGlobalHandlers() {
      if (typeof window === "undefined")
        return;
      this.globalErrorHandler = (eventOrError, context) => {
        const error = eventOrError instanceof Error ? eventOrError : eventOrError?.error instanceof Error ? eventOrError.error : new Error(eventOrError?.message || String(eventOrError));
        this.captureBeacon(error, "error", context ?? eventOrError);
      };
      globalThis.addEventListener("error", this.globalErrorHandler);
      this.globalRejectionHandler = (eventOrReason, promise) => {
        const isRejectionEvent = typeof PromiseRejectionEvent !== "undefined" && eventOrReason instanceof PromiseRejectionEvent;
        const reason = isRejectionEvent ? eventOrReason.reason : eventOrReason?.reason ?? eventOrReason;
        const rejectionPromise = isRejectionEvent ? eventOrReason.promise : promise;
        const error = toError(reason);
        this.captureBeacon(error, "unhandledRejection", { promise: rejectionPromise });
      };
      globalThis.addEventListener("unhandledrejection", this.globalRejectionHandler);
    }
    /**
     * Capture a crash beacon with full state snapshot
     */
    captureBeacon(error, type, context) {
      if (this.isCapturing) {
        return this.createMinimalBeacon(error, type);
      }
      this.isCapturing = true;
      const _startTime = performance.now();
      try {
        const beacon = {
          id: this.generateBeaconId(),
          timestamp: Date.now(),
          tier: topology.getTier(),
          signalHeap: this.config.captureHeap ? this.captureSignalHeap() : this.createEmptyHeapSnapshot(),
          callStack: this.config.captureStack ? this.captureCallStack(error) : [],
          navigator: this.captureNavigator(),
          memory: this.captureMemory()
        };
        this.beaconHistory.push(beacon);
        if (this.beaconHistory.length > this.maxHistorySize) {
          this.beaconHistory.shift();
        }
        if (this.config.emitToConsole) {
          this.emitToConsole(beacon, type, context);
        }
        if (this.config.emitToPlatform && this.config.platformEndpoint) {
          this.emitToPlatform(beacon);
        }
        return beacon;
      } catch (e) {
        return this.createMinimalBeacon(error, type);
      } finally {
        this.isCapturing = false;
      }
    }
    /**
     * Create a minimal beacon when full capture fails
     */
    createMinimalBeacon(error, type) {
      return {
        id: this.generateBeaconId(),
        timestamp: Date.now(),
        tier: topology.getTier(),
        signalHeap: this.createEmptyHeapSnapshot(),
        callStack: [{ function: error.message, file: error.stack?.split("\n")[0] || "unknown", line: 0, column: 0 }],
        navigator: this.captureNavigator(),
        memory: this.captureMemory()
      };
    }
    /**
     * Capture Signal Heap snapshot (Zero-Copy optimized)
     */
    captureSignalHeap() {
      let numericSignals = null;
      let booleanSignals = null;
      let objectSignals = [];
      let signalIndexMap = {};
      try {
        if (this.runtime) {
          if (heap) {
            const h = heap;
            if (h._floatHeap instanceof Float64Array)
              numericSignals = new Float64Array(h._floatHeap);
            if (h._boolHeap instanceof Uint8Array)
              booleanSignals = new Uint8Array(h._boolHeap);
            signalIndexMap = h._indexMap instanceof Map ? Object.fromEntries(h._indexMap) : { ...h._indexMap || {} };
          }
          const globalState = this.runtime.globalSignals();
          if (globalState) {
            objectSignals = [globalState];
          }
        }
      } catch (_e) {
      }
      const size = (numericSignals?.byteLength || 0) + (booleanSignals?.byteLength || 0);
      return {
        numericSignals,
        booleanSignals,
        objectSignals,
        signalIndexMap,
        size
      };
    }
    /**
     * Capture call stack from error
     */
    captureCallStack(error) {
      const frames = [];
      if (!error.stack)
        return frames;
      const stackLines = error.stack.split("\n").slice(1);
      const maxDepth = Math.min(stackLines.length, this.config.maxStackDepth);
      for (let i = 0; i < maxDepth; i++) {
        const line = stackLines[i].trim();
        if (!line)
          continue;
        let match = line.match(/at\s+(?:(.+?)\s+)?\(?(.+?):(\d+):(\d+)\)?/);
        if (match) {
          frames.push({
            function: match[1] || "anonymous",
            file: match[2],
            line: parseInt(match[3], 10),
            column: parseInt(match[4], 10)
          });
        } else {
          match = line.match(/(?:(.+?)@)?(.+?):(\d+):(\d+)/);
          if (match) {
            frames.push({
              function: match[1] || "anonymous",
              file: match[2],
              line: parseInt(match[3], 10),
              column: parseInt(match[4], 10)
            });
          }
        }
      }
      return frames;
    }
    /**
     * Capture navigator info
     */
    captureNavigator() {
      if (typeof navigator === "undefined") {
        return { userAgent: "", language: "", hardwareConcurrency: 0 };
      }
      return {
        userAgent: navigator.userAgent,
        language: navigator.language,
        hardwareConcurrency: navigator.hardwareConcurrency || 0,
        deviceMemory: navigator.deviceMemory
      };
    }
    /**
     * Capture memory info if available
     */
    captureMemory() {
      if (typeof performance.memory === "undefined") {
        return void 0;
      }
      const mem = performance.memory;
      return {
        usedJSHeapSize: mem.usedJSHeapSize,
        totalJSHeapSize: mem.totalJSHeapSize,
        jsHeapSizeLimit: mem.jsHeapSizeLimit
      };
    }
    /**
     * Create empty heap snapshot
     */
    createEmptyHeapSnapshot() {
      return {
        numericSignals: null,
        booleanSignals: null,
        objectSignals: [],
        signalIndexMap: {},
        size: 0
      };
    }
    /**
     * Generate unique beacon ID
     */
    generateBeaconId() {
      return `beacon_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
    }
    /**
     * Emit beacon to console
     */
    emitToConsole(beacon, type, context) {
      console.error("[Nexus Self-Heal] Crash Beacon captured", {
        id: beacon.id,
        type,
        timestamp: new Date(beacon.timestamp).toISOString(),
        tier: beacon.tier,
        memory: beacon.memory,
        error: beacon.callStack[0]?.function || "Unknown",
        stack: beacon.callStack
      });
      if (context) {
        console.error("[Nexus Self-Heal] Context:", context);
      }
    }
    /**
     * Emit beacon to Aerea platform for AI analysis
     */
    async emitToPlatform(beacon) {
      if (!this.config.platformEndpoint)
        return;
      try {
        await fetch(this.config.platformEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(beacon)
        });
      } catch (e) {
      }
    }
    /**
     * Get beacon history
     */
    getBeaconHistory() {
      return [...this.beaconHistory];
    }
    /**
     * Get latest beacon
     */
    getLatestBeacon() {
      return this.beaconHistory[this.beaconHistory.length - 1] || null;
    }
    /**
     * Get beacon by ID
     */
    getBeaconById(id) {
      return this.beaconHistory.find((b) => b.id === id) || null;
    }
    /**
     * Clear beacon history
     */
    clearHistory() {
      this.beaconHistory = [];
    }
    /**
     * Update configuration
     */
    updateConfig(config) {
      this.config = { ...this.config, ...config };
    }
    /**
     * Manually trigger a beacon capture
     */
    manualCapture(message, context) {
      const error = new Error(message);
      return this.captureBeacon(error, "manual", context);
    }
    /**
     * Report a non-breaking resolution failure to the Agentic Host.
     * This is used for missing selectors or failed expression evaluations
     * that don't throw but impede framework functionality.
     */
    reportResolutionFailure(type, identifier, context) {
      if (!this.config.enabled)
        return;
      const emitBeacon = () => {
        const errMsg2 = context?.error ? ` (Error: ${context.error})` : "";
        console.warn(`[Nexus Resolution Beacon] ${type.toUpperCase()} Failure: "${identifier}"${errMsg2}`, {
          context,
          timestamp: (/* @__PURE__ */ new Date()).toISOString()
        });
        if (this.config.emitToPlatform && this.config.platformEndpoint) {
          const resolutionBeacon = {
            id: `res_${this.generateBeaconId()}`,
            timestamp: Date.now(),
            type: "resolution_failure",
            failureType: type,
            identifier,
            context,
            tier: topology.getTier(),
            navigator: this.captureNavigator()
          };
          this.emitToPlatform(resolutionBeacon);
        }
      };
      if (type === "expression" && context && context.node instanceof Element) {
        const el = context.node;
        requestAnimationFrame(() => {
          if (el[IS_TEMPLATE_KEY])
            return;
          if (!el.isConnected)
            return;
          if (this.runtime) {
            let resolved = false;
            try {
              const res = this.runtime.evaluate(el, identifier);
              if (res !== void 0)
                resolved = true;
            } catch (_e) {
              resolved = false;
            }
            if (resolved)
              return;
          }
          emitBeacon();
        });
      } else {
        emitBeacon();
      }
    }
    /**
     * Cleanup - remove global handlers
     */
    dispose() {
      if (typeof globalThis === "undefined")
        return;
      if (this.globalErrorHandler) {
        globalThis.removeEventListener("error", this.globalErrorHandler);
      }
      if (this.globalRejectionHandler) {
        globalThis.removeEventListener("unhandledrejection", this.globalRejectionHandler);
      }
      this.beaconHistory = [];
    }
  };
  var agentInstance = null;
  function getSelfHealAgent(runtime, config) {
    if (!agentInstance) {
      agentInstance = new SelfHealAgent(runtime, config);
    }
    return agentInstance;
  }
  function initSelfHeal(runtime, config) {
    if (agentInstance) {
      agentInstance.updateConfig(config || {});
      return agentInstance;
    }
    agentInstance = new SelfHealAgent(runtime, config);
    return agentInstance;
  }
  function getBeaconHistory() {
    return getSelfHealAgent().getBeaconHistory();
  }

  // ux/src/modules/sprites/selector.ts
  function resolveSelector(contextEl, selector) {
    if (!selector)
      return null;
    if (typeof selector !== "string")
      return createReactiveElementProxy(selector);
    let current = contextEl;
    let targetSelector = "";
    if (selector.startsWith("^")) {
      const match = selector.match(/^\^([.#a-zA-Z0-9_-]+)(.*)/);
      if (match) {
        current = contextEl.closest(match[1]);
        targetSelector = match[2].trim();
      }
    } else if (selector.startsWith("-")) {
      const match = selector.match(/^-([.#a-zA-Z0-9_-]+)(.*)/);
      if (match) {
        const sel = match[1];
        const rest = match[2];
        current = contextEl.previousElementSibling;
        while (current && sel && !current.matches(sel)) {
          current = current.previousElementSibling;
        }
        targetSelector = rest.trim();
      }
    } else if (selector.startsWith("+")) {
      const match = selector.match(/^\+([.#a-zA-Z0-9_-]+)(.*)/);
      if (match) {
        const sel = match[1];
        const rest = match[2];
        current = contextEl.nextElementSibling;
        while (current && sel && !current.matches(sel)) {
          current = current.nextElementSibling;
        }
        targetSelector = rest.trim();
      }
    } else if (selector.startsWith("~")) {
      const match = selector.match(/^~([.#a-zA-Z0-9_-]+)(.*)/);
      if (match) {
        const sel = match[1];
        const rest = match[2];
        current = contextEl.parentElement?.querySelector(sel);
        targetSelector = rest.trim();
      }
    } else if (selector.startsWith(">")) {
      current = contextEl.querySelector(selector);
      targetSelector = "";
    } else if (selector.startsWith("*")) {
      current = document.querySelector(selector.substring(1).trim());
      targetSelector = "";
    } else {
      const items = Array.from(contextEl.querySelectorAll(selector));
      if (items.length > 0)
        return createNexusCollection(items);
      const globalItems = Array.from(document.querySelectorAll(selector));
      if (globalItems.length === 0) {
        try {
          getSelfHealAgent().reportResolutionFailure("selector", selector, { contextEl });
        } catch (e) {
        }
      }
      return createNexusCollection(globalItems);
    }
    if (current && targetSelector) {
      const refined = Array.from(current.querySelectorAll(targetSelector));
      return createNexusCollection(refined);
    }
    if (!current)
      return createNexusCollection([]);
    const root = current || document;
    const cleanSelector = selector.replace(/^[*^>~+-]/, "").trim() || "*";
    const results = Array.from(root.querySelectorAll(cleanSelector));
    return createNexusCollection(results);
  }
  function createNexusCollection(elements) {
    const proxies = elements.map((el) => createReactiveElementProxy(el));
    return new Proxy(proxies, {
      get(target, key, receiver) {
        if (typeof key === "symbol")
          return Reflect.get(target, key, receiver);
        const val = target[key];
        if (val !== void 0) {
          return typeof val === "function" ? val.bind(target) : val;
        }
        if (target.length > 0) {
          const head = target[0];
          const headVal = head[key];
          return typeof headVal === "function" ? headVal.bind(head) : headVal;
        }
        return void 0;
      },
      set(target, key, value, receiver) {
        if (typeof key === "symbol")
          return Reflect.set(target, key, value, receiver);
        if (!isNaN(Number(key))) {
          target[Number(key)] = value;
          return true;
        }
        if (target.length > 0) {
          target[0][key] = value;
          return true;
        }
        return false;
      }
    });
  }
  var reactiveElementProxyCache = /* @__PURE__ */ new WeakMap();
  function createReactiveElementProxy(el) {
    const cached = reactiveElementProxyCache.get(el);
    if (cached)
      return cached;
    const proxy = new Proxy(el, {
      get(target, key) {
        if (typeof key === "symbol")
          return target[key];
        const val = target[key];
        if (val !== void 0) {
          return typeof val === "function" ? val.bind(target) : val;
        }
        const stack = getDataStack(target);
        for (const data of stack) {
          if (key in data)
            return data[key];
        }
        return void 0;
      },
      set(target, key, value) {
        if (typeof key === "symbol") {
          target[key] = value;
          return true;
        }
        const stack = getDataStack(target);
        for (const data of stack) {
          if (key in data) {
            data[key] = value;
            return true;
          }
        }
        target[key] = value;
        return true;
      }
    });
    reactiveElementProxyCache.set(el, proxy);
    return proxy;
  }
  function resolveTargetElements(contextEl, selector) {
    if (!selector || !selector.trim())
      return [contextEl];
    const clean = selector.trim();
    const res = resolveSelector(contextEl, clean);
    if (!res)
      return [];
    if (Array.isArray(res)) {
      return res.map((item) => item && typeof item === "object" && item.nodeType ? item : item?.$el || item).filter(Boolean);
    }
    const raw = res?.$el || res;
    return raw && raw.nodeType ? [raw] : [];
  }
  var selectorSpriteModule = {
    name: "selector",
    key: "$",
    onRegister(runtime) {
      runtime._selectorResolver = (selector) => {
        if (typeof document === "undefined")
          return null;
        return resolveSelector(document.body, selector);
      };
    },
    sprites(runtime) {
      const fn = (selector) => {
        if (typeof document === "undefined")
          return null;
        return resolveSelector(document.body, selector);
      };
      return fn;
    }
  };
  var selector_default = selectorSpriteModule;

  // ux/src/modules/sprites/sql.ts
  var sql_exports = {};
  __export(sql_exports, {
    configureSqlClient: () => configureSqlClient,
    default: () => sql_default,
    resetSqlConnections: () => resetSqlConnections,
    sqlSprite: () => sqlSprite,
    sqlSpriteModule: () => sqlSpriteModule
  });
  init_debug();
  var connectionPool = /* @__PURE__ */ new Map();
  var pendingRequests = /* @__PURE__ */ new Map();
  var liveQueries = /* @__PURE__ */ new Map();
  var requestId = 0;
  var defaultUrl = null;
  var defaultNs = "nexus";
  var defaultDb = "system";
  var authToken = null;
  function resolveDefaultUrl(runtime) {
    const runtimeUrl = runtime?.config?.sqlUrl;
    if (typeof runtimeUrl === "string" && runtimeUrl.trim())
      return runtimeUrl.trim();
    if (defaultUrl)
      return defaultUrl;
    if (typeof globalThis.location !== "undefined" && globalThis.location.host) {
      const proto = globalThis.location.protocol === "https:" ? "wss:" : "ws:";
      return `${proto}//${globalThis.location.host}/rpc`;
    }
    return "ws://localhost:8000/rpc";
  }
  function getConnection(url, ns, db) {
    let conn = connectionPool.get(url);
    if (!conn) {
      conn = {
        url,
        ws: null,
        connected: false,
        ready: false,
        connectPromise: null,
        ns,
        db,
        reconnectAttempts: 0,
        reconnectTimer: null,
        subscriptions: /* @__PURE__ */ new Set()
      };
      connectionPool.set(url, conn);
    }
    return conn;
  }
  function sendRequest(ws, method, params = []) {
    return new Promise((resolve, reject) => {
      if (ws.readyState !== WebSocket.OPEN) {
        reject(new Error(`WebSocket is not open for method "${method}"`));
        return;
      }
      const id = String(++requestId);
      const timer = setTimeout(() => {
        if (pendingRequests.has(id)) {
          pendingRequests.delete(id);
          reject(new Error(`RPC request "${method}" timed out`));
        }
      }, 3e4);
      pendingRequests.set(id, { ws, resolve, reject, timer });
      const payload = JSON.stringify({
        id,
        method,
        params
      });
      ws.send(payload);
    });
  }
  function dispatchLiveNotification(notif) {
    const sub = liveQueries.get(notif.id);
    if (!sub || sub.closed)
      return;
    if (sub.buffering) {
      sub.buffer.push(notif);
    } else {
      sub.onEvent(notif);
    }
  }
  function scheduleReconnect(conn) {
    if (conn.subscriptions.size === 0 || conn.reconnectTimer !== null)
      return;
    const delayMs = Math.min(15e3, 500 * Math.pow(2, conn.reconnectAttempts));
    conn.reconnectAttempts++;
    conn.reconnectTimer = setTimeout(async () => {
      conn.reconnectTimer = null;
      if (conn.subscriptions.size === 0)
        return;
      try {
        await connect(conn.url, conn.ns, conn.db);
        conn.reconnectAttempts = 0;
        await restoreSubscriptions(conn);
      } catch {
        scheduleReconnect(conn);
      }
    }, delayMs);
  }
  function connect(url, ns, db) {
    const targetNs = ns || defaultNs;
    const targetDb = db || defaultDb;
    const conn = getConnection(url, targetNs, targetDb);
    if (conn.ready && conn.ws && conn.ws.readyState === WebSocket.OPEN) {
      if (conn.ns !== targetNs || conn.db !== targetDb) {
        return sendRequest(conn.ws, "use", [targetNs, targetDb]).then(() => {
          conn.ns = targetNs;
          conn.db = targetDb;
          return true;
        });
      }
      return Promise.resolve(true);
    }
    if (conn.connectPromise) {
      return conn.connectPromise;
    }
    conn.connectPromise = new Promise((resolve, reject) => {
      if (conn.ws && conn.ws.readyState === WebSocket.OPEN) {
        conn.ws.close();
      }
      let settled = false;
      const settleResolve = (val) => {
        if (!settled) {
          settled = true;
          conn.connectPromise = null;
          resolve(val);
        }
      };
      const settleReject = (err) => {
        if (!settled) {
          settled = true;
          conn.connectPromise = null;
          reject(err);
        }
      };
      const ws = new WebSocket(url);
      conn.ws = ws;
      conn.connected = false;
      conn.ready = false;
      ws.onopen = async () => {
        conn.connected = true;
        try {
          if (authToken) {
            await sendRequest(ws, "authenticate", [authToken]);
          }
          if (targetNs || targetDb) {
            await sendRequest(ws, "use", [targetNs, targetDb]);
            conn.ns = targetNs;
            conn.db = targetDb;
          }
          conn.ready = true;
          conn.reconnectAttempts = 0;
          settleResolve(true);
        } catch (err) {
          conn.ready = false;
          try {
            ws.close();
          } catch {
          }
          settleReject(err instanceof Error ? err : new Error(errMsg(err)));
        }
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(typeof event.data === "string" ? event.data : String(event.data));
          if (msg.id !== void 0 && msg.id !== null) {
            const reqKey = String(msg.id);
            const pending = pendingRequests.get(reqKey);
            if (pending) {
              clearTimeout(pending.timer);
              pendingRequests.delete(reqKey);
              if (msg.error) {
                pending.reject(new Error(msg.error.message || "RPC error"));
              } else {
                pending.resolve(msg.result);
              }
              return;
            }
          }
          if ((msg.id === void 0 || msg.id === null) && msg.result && typeof msg.result === "object" && typeof msg.result.id === "string" && typeof msg.result.action === "string") {
            dispatchLiveNotification({
              id: msg.result.id,
              action: msg.result.action.toUpperCase(),
              result: msg.result.result
            });
            return;
          }
          if (msg.method === "notify" && Array.isArray(msg.params) && msg.params[0]) {
            const n = msg.params[0];
            if (typeof n.id === "string") {
              dispatchLiveNotification({
                id: n.id,
                action: String(n.action || "UPDATE").toUpperCase(),
                result: n.result
              });
            }
          }
        } catch (e) {
          console.error("[UX SQL] Failed to parse WebSocket message:", e);
        }
      };
      ws.onerror = () => {
        conn.connected = false;
        conn.ready = false;
        settleReject(new Error(`WebSocket connection failed (${url})`));
      };
      ws.onclose = () => {
        const wasCurrent = conn.ws === ws;
        if (wasCurrent) {
          conn.connected = false;
          conn.ready = false;
          conn.ws = null;
        }
        for (const [id, pending] of Array.from(pendingRequests.entries())) {
          if (pending.ws === ws) {
            clearTimeout(pending.timer);
            pendingRequests.delete(id);
            pending.reject(new Error("WebSocket connection closed"));
          }
        }
        settleReject(new Error("WebSocket connection closed during handshake"));
        if (wasCurrent && conn.subscriptions.size > 0) {
          for (const sub of conn.subscriptions) {
            if (!sub.closed)
              sub.onStatus("reconnecting");
          }
          scheduleReconnect(conn);
        }
      };
    });
    return conn.connectPromise;
  }
  function extractQueryRows(rpcResult) {
    if (Array.isArray(rpcResult)) {
      const first = rpcResult[0];
      if (first && typeof first === "object" && "status" in first && "result" in first) {
        if (first.status && first.status !== "OK") {
          throw new Error(typeof first.result === "string" ? first.result : `Query failed (${first.status})`);
        }
        return Array.isArray(first.result) ? first.result : first.result !== void 0 && first.result !== null ? [first.result] : [];
      }
      return rpcResult;
    }
    return rpcResult !== void 0 && rpcResult !== null ? [rpcResult] : [];
  }
  function recordKey(row) {
    if (row && typeof row === "object" && "id" in row) {
      const id = row.id;
      if (id !== void 0 && id !== null)
        return String(id);
    }
    return null;
  }
  function applyLiveEventToRows(rows, event) {
    const action = event.action.toUpperCase();
    const payload = event.result;
    const key = recordKey(payload);
    if (action === "DELETE") {
      if (key !== null) {
        return rows.filter((r) => recordKey(r) !== key);
      }
      if (typeof payload === "string") {
        return rows.filter((r) => recordKey(r) !== payload);
      }
      return rows;
    }
    if (action === "CREATE" || action === "UPDATE") {
      if (key !== null) {
        const idx = rows.findIndex((r) => recordKey(r) === key);
        if (idx >= 0) {
          const next = rows.slice();
          next[idx] = payload;
          return next;
        }
        return [...rows, payload];
      }
      return payload !== void 0 ? [...rows, payload] : rows;
    }
    return rows;
  }
  function parseLiveTableAndSeed(query) {
    const trimmed = query.trim();
    const seedSql = trimmed.replace(/^LIVE\s+/i, "");
    const tableMatch = seedSql.match(/\bFROM\s+([a-zA-Z0-9_:`-]+)/i);
    const table = tableMatch ? tableMatch[1].replace(/`/g, "") : "";
    if (!table) {
      throw new Error(`Unable to determine table name from LIVE query: "${query}"`);
    }
    return { table, seedSql };
  }
  async function activateSubscription(conn, sub) {
    if (sub.closed)
      return "";
    await connect(conn.url, sub.ns, sub.db);
    if (!conn.ws || conn.ws.readyState !== WebSocket.OPEN) {
      throw new Error("WebSocket unavailable for LIVE subscription");
    }
    if (sub.liveId) {
      liveQueries.delete(sub.liveId);
      sub.liveId = null;
    }
    sub.buffering = true;
    sub.buffer.length = 0;
    const liveIdRaw = await sendRequest(conn.ws, "live", [sub.table]);
    const liveId = typeof liveIdRaw === "string" ? liveIdRaw : String(liveIdRaw || "");
    if (!liveId) {
      sub.buffering = false;
      throw new Error(`LIVE subscription on "${sub.table}" did not return a subscription ID`);
    }
    if (sub.closed) {
      try {
        await sendRequest(conn.ws, "kill", [liveId]);
      } catch {
      }
      return "";
    }
    sub.liveId = liveId;
    liveQueries.set(liveId, sub);
    const seedResp = await sendRequest(conn.ws, "query", [sub.seedSql, sub.vars || {}]);
    let rows = extractQueryRows(seedResp);
    for (const bufferedEvent of sub.buffer) {
      rows = applyLiveEventToRows(rows, bufferedEvent);
    }
    sub.buffer.length = 0;
    sub.buffering = false;
    if (!sub.closed) {
      sub.onRows(rows);
      sub.onStatus("live", null);
    }
    return liveId;
  }
  async function restoreSubscriptions(conn) {
    for (const sub of Array.from(conn.subscriptions)) {
      if (sub.closed) {
        conn.subscriptions.delete(sub);
        continue;
      }
      try {
        await activateSubscription(conn, sub);
      } catch (err) {
        sub.onStatus("error", errMsg(err));
      }
    }
  }
  async function executeQuery(url, query, vars, ns, db) {
    await connect(url, ns, db);
    const conn = getConnection(url, ns || defaultNs, db || defaultDb);
    return sendRequest(conn.ws, "query", [query, vars || {}]);
  }
  async function unsubscribeLive(sub) {
    if (sub.closed)
      return;
    sub.closed = true;
    sub.buffering = false;
    sub.buffer.length = 0;
    const conn = connectionPool.get(sub.url);
    if (conn) {
      conn.subscriptions.delete(sub);
      if (conn.subscriptions.size === 0 && conn.reconnectTimer !== null) {
        clearTimeout(conn.reconnectTimer);
        conn.reconnectTimer = null;
      }
    }
    const liveId = sub.liveId;
    sub.liveId = null;
    if (liveId) {
      liveQueries.delete(liveId);
      if (conn?.ws && conn.ready && conn.ws.readyState === WebSocket.OPEN) {
        try {
          await sendRequest(conn.ws, "kill", [liveId]);
        } catch {
        }
      }
    }
  }
  function configureSqlClient(config) {
    if (config.url !== void 0)
      defaultUrl = config.url;
    if (config.namespace !== void 0)
      defaultNs = config.namespace;
    if (config.database !== void 0)
      defaultDb = config.database;
    if (config.token !== void 0)
      authToken = config.token;
  }
  function syncNumericFieldsToHeap(rows, numericFields) {
    if (numericFields.length === 0)
      return;
    rows.forEach((row, idx) => {
      if (row && typeof row === "object") {
        const rec = row;
        numericFields.forEach((field) => {
          if (typeof rec[field] === "number") {
            heap.setNumeric(`${field}_${idx}`, rec[field]);
          }
        });
      }
    });
  }
  function sqlSprite(runtime) {
    return async (query, vars, opts) => {
      const url = opts?.url || resolveDefaultUrl(runtime);
      const ns = opts?.namespace || runtime.config?.sqlNs || defaultNs;
      const db = opts?.database || runtime.config?.sqlDb || defaultDb;
      const isLive = /^LIVE\s+/i.test(query.trim());
      let activeSub = null;
      const result = runtime.reactive({
        data: [],
        status: isLive ? "connecting" : "loading",
        error: null,
        liveId: null,
        unsubscribe: async () => {
          if (activeSub) {
            await unsubscribeLive(activeSub);
            result.liveId = null;
            result.status = "closed";
          }
        }
      });
      try {
        if (isLive) {
          const numericFields = [];
          const fieldMatch = query.match(/SELECT\s+(.+?)\s+FROM/i);
          if (fieldMatch) {
            fieldMatch[1].split(",").map((f) => f.trim()).forEach((f) => {
              if (f !== "*" && !f.includes("(")) {
                const fieldName = f.split(/\s+AS\s+/i).pop()?.trim() || f.trim();
                if (/_id|_count|_at|_time|_amount|_price|_qty$/.test(fieldName.toLowerCase())) {
                  numericFields.push(fieldName);
                  heap.allocateNumeric(fieldName);
                }
              }
            });
          }
          const { table, seedSql } = parseLiveTableAndSeed(query);
          const conn = getConnection(url, ns, db);
          const sub = {
            url,
            ns,
            db,
            table,
            seedSql,
            vars,
            liveId: null,
            buffering: true,
            buffer: [],
            closed: false,
            onRows: (rows) => {
              syncNumericFieldsToHeap(rows, numericFields);
              result.data = rows;
            },
            onEvent: (event) => {
              const next = applyLiveEventToRows(result.data, event);
              syncNumericFieldsToHeap(next, numericFields);
              result.data = next;
              result.status = "live";
            },
            onStatus: (status, error) => {
              result.status = status;
              if (error !== void 0)
                result.error = error;
            }
          };
          activeSub = sub;
          conn.subscriptions.add(sub);
          if (typeof runtime.onEffectCleanup === "function") {
            runtime.onEffectCleanup(() => {
              void unsubscribeLive(sub);
            });
          }
          const liveId = await activateSubscription(conn, sub);
          result.liveId = liveId || null;
        } else {
          const response = await executeQuery(url, query, vars, ns, db);
          const queryResult = extractQueryRows(response);
          if (Array.isArray(queryResult) && queryResult.length > 10) {
            const sample = queryResult[0];
            if (sample && typeof sample === "object") {
              const keys = Object.keys(sample);
              const numericCount = keys.filter((k) => typeof sample[k] === "number").length;
              if (keys.length > 0 && numericCount / keys.length >= 0.5) {
                const numKeys = keys.filter((k) => typeof sample[k] === "number");
                numKeys.forEach((k) => heap.allocateNumeric(k));
                syncNumericFieldsToHeap(queryResult, numKeys);
              }
            }
          }
          result.data = queryResult;
          result.status = "ready";
        }
      } catch (err) {
        result.error = errMsg(err);
        result.status = "error";
      }
      return result;
    };
  }
  function resetSqlConnections() {
    for (const [, conn] of connectionPool.entries()) {
      if (conn.reconnectTimer !== null) {
        clearTimeout(conn.reconnectTimer);
        conn.reconnectTimer = null;
      }
      for (const sub of conn.subscriptions) {
        sub.closed = true;
        if (sub.liveId) {
          liveQueries.delete(sub.liveId);
        }
      }
      conn.subscriptions.clear();
      try {
        conn.ws?.close(1e3, "auth-changed");
      } catch {
      }
    }
    connectionPool.clear();
  }
  var authListenerBound = false;
  function ensureAuthChangeListener() {
    if (authListenerBound || typeof window === "undefined")
      return;
    authListenerBound = true;
    window.addEventListener("nexus:auth-changed", () => {
      resetSqlConnections();
    });
  }
  var sqlSpriteModule = {
    name: "sql",
    key: "$sql",
    sprites: (runtime) => {
      ensureAuthChangeListener();
      return sqlSprite(runtime);
    }
  };
  var sql_default = sqlSpriteModule;

  // ux/src/modules/sprites/svg.ts
  var svg_exports = {};
  __export(svg_exports, {
    default: () => svg_default,
    svgModule: () => svgModule
  });
  var svgModule = {
    name: "svg",
    key: "$svg",
    sprites: (context) => {
      const generators = {
        straight: (x1, y1, x2, y2) => `M ${x1} ${y1} L ${x2} ${y2}`,
        bezier: (x1, y1, x2, y2) => {
          const dx = Math.abs(x1 - x2) / 2;
          return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
        },
        step: (x1, y1, x2, y2) => {
          const mx = x1 + (x2 - x1) / 2;
          return `M ${x1} ${y1} L ${mx} ${y1} L ${mx} ${y2} L ${x2} ${y2}`;
        }
      };
      return {
        /**
         * Connects two elements with a reactive SVG path.
         */
        connect: (elA, elB, options = {}) => {
          const type = options.type || "bezier";
          let rafId = 0;
          let stopped = false;
          const disconnect = () => {
            stopped = true;
            if (rafId && typeof cancelAnimationFrame === "function") {
              cancelAnimationFrame(rafId);
              rafId = 0;
            }
          };
          const pathData = reactive({ d: "", disconnect });
          const update = () => {
            if (!elA || !elB)
              return;
            try {
              const rA = typeof elA.getBoundingClientRect === "function" ? elA.getBoundingClientRect() : null;
              const rB = typeof elB.getBoundingClientRect === "function" ? elB.getBoundingClientRect() : null;
              if (!rA || !rB)
                return;
              const x1 = rA.left + rA.width / 2;
              const y1 = rA.top + rA.height / 2;
              const x2 = rB.left + rB.width / 2;
              const y2 = rB.top + rB.height / 2;
              const generator = generators[type] || generators.bezier;
              pathData.d = generator(x1, y1, x2, y2);
            } catch (e) {
            }
          };
          const ticker = () => {
            if (stopped || !elA?.isConnected || !elB?.isConnected) {
              disconnect();
              return;
            }
            update();
            if (!stopped && typeof requestAnimationFrame === "function") {
              rafId = requestAnimationFrame(ticker);
            }
          };
          update();
          if (!stopped && elA?.isConnected && elB?.isConnected && typeof requestAnimationFrame === "function") {
            rafId = requestAnimationFrame(ticker);
          }
          return pathData;
        },
        /**
         * Generates a reactive path string from a point array.
         */
        path: (points, closed = false) => {
          if (points.length < 2)
            return "";
          let d = `M ${points[0].x} ${points[0].y}`;
          for (let i = 1; i < points.length; i++) {
            d += ` L ${points[i].x} ${points[i].y}`;
          }
          if (closed)
            d += " Z";
          return d;
        },
        /**
         * Animates any SVG attribute using native WAAPI.
         */
        animate: (el, keyframes, options) => {
          return el.animate(keyframes, options);
        },
        /**
         * Pulse an element using a native scale transform.
         */
        pulse: (el, options = {}) => {
          return el.animate([
            { transform: "scale(1)" },
            { transform: `scale(${options.scale || 1.1})` },
            { transform: "scale(1)" }
          ], {
            duration: options.duration || 1e3,
            iterations: Infinity,
            easing: "ease-in-out"
          });
        },
        /**
         * Morph one path into another.
         * Uses path() notation for WAAPI support in modern browsers.
         */
        morph: (el, targetD, options = {}) => {
          const currentD = el.getAttribute("d") || "";
          return el.animate([
            { d: `path("${currentD}")` },
            { d: `path("${targetD}")` }
          ], {
            duration: options.duration || 500,
            easing: options.easing || "ease-in-out",
            fill: "forwards"
          });
        }
      };
    }
  };
  var svg_default = svgModule;

  // ux/src/modules/sprites/sw.ts
  var sw_exports = {};
  __export(sw_exports, {
    createSwApi: () => createSwApi,
    default: () => sw_default,
    swSpriteModule: () => swSpriteModule
  });
  init_debug();
  function createSwApi(runtime) {
    const state = runtime.reactive({
      status: "idle",
      controller: null,
      registration: null,
      error: null,
      updateAvailable: false
    });
    if (hasServiceWorker()) {
      const sw = navigator.serviceWorker;
      if (sw.controller) {
        state.status = "active";
        state.controller = sw.controller;
      }
      sw.addEventListener("controllerchange", () => {
        state.controller = sw.controller;
        state.status = sw.controller ? "active" : "idle";
      });
      sw.addEventListener("message", (event) => {
        const target = document.body || document.documentElement;
        target?.dispatchEvent(new CustomEvent("sw:message", { bubbles: true, cancelable: true, detail: event.data }));
      });
    }
    return {
      /**
       * Reactive status of the service worker.
       */
      get status() {
        return state.status;
      },
      /**
       * Reactive reference to the active controller.
       */
      get controller() {
        return state.controller;
      },
      /**
       * Whether an update is waiting to be activated.
       */
      get updateAvailable() {
        return state.updateAvailable;
      },
      /**
       * Register a service worker.
       * Returns reactive { status, error } container.
       */
      register(scriptURL, options) {
        const op = createPwaAsyncOp(runtime);
        if (!hasServiceWorker()) {
          op.error = "Service Worker API not available";
          op.status = "error";
          return op;
        }
        state.status = "registering";
        (async () => {
          try {
            const registration = await navigator.serviceWorker.register(scriptURL, options);
            state.registration = registration;
            if (registration.waiting) {
              state.updateAvailable = true;
              state.status = "waiting";
            }
            registration.addEventListener("updatefound", () => {
              const installing = registration.installing;
              if (installing) {
                installing.addEventListener("statechange", () => {
                  if (installing.state === "installed") {
                    if (navigator.serviceWorker.controller) {
                      state.updateAvailable = true;
                      state.status = "waiting";
                    } else {
                      state.status = "active";
                    }
                  }
                });
              }
            });
            op.status = "done";
          } catch (e) {
            op.error = errMsg(e);
            op.status = "error";
            state.error = op.error;
            state.status = "error";
          }
        })();
        return op;
      },
      /**
       * Check for service worker updates.
       */
      update() {
        if (!state.registration) {
          return createPwaAsyncOp(runtime, { status: "error", error: "No service worker registered" });
        }
        return runPwaOp(runtime, () => state.registration.update());
      },
      /**
       * Unregister the active service worker.
       */
      unregister() {
        if (!state.registration) {
          return createPwaAsyncOp(runtime, { status: "error", error: "No service worker registered" });
        }
        return runPwaOp(runtime, async () => {
          const success = await state.registration.unregister();
          if (success) {
            state.status = "idle";
            state.controller = null;
            state.registration = null;
            state.updateAvailable = false;
          }
        });
      },
      /**
       * Send a message to the active service worker.
       */
      postMessage(data) {
        if (state.controller) {
          state.controller.postMessage(data);
        }
      },
      /**
       * Skip waiting — activate the waiting worker immediately.
       */
      skipWaiting() {
        if (state.registration?.waiting) {
          state.registration.waiting.postMessage({ type: "SKIP_WAITING" });
        }
      }
    };
  }
  var swSpriteModule = {
    name: "sw",
    key: "$sw",
    sprites: (runtime) => createSwApi(runtime)
  };
  var sw_default = swSpriteModule;

  // ux/src/modules/scopes/auth.ts
  var auth_exports = {};
  __export(auth_exports, {
    authScope: () => authScope,
    authScopeModule: () => authScopeModule,
    default: () => auth_default,
    scopeRule: () => scopeRule
  });
  function dispatchAuthChanged(authenticated, actor) {
    if (typeof window !== "undefined" && typeof CustomEvent === "function") {
      window.dispatchEvent(
        new CustomEvent("nexus:auth-changed", {
          detail: { authenticated, actor }
        })
      );
    }
  }
  var authScope = reactive({
    user: null,
    actor: null,
    identity_id: null,
    org_id: null,
    level: "anonymous",
    isAuthenticated: false,
    roles: [],
    capabilities: [],
    permissions: [],
    authorized_orgs: [],
    token: null,
    loading: false,
    hydrated: false,
    initialized: true,
    error: null,
    endpoint: "/_nexus/auth/me",
    setupStatusEndpoint: "/_nexus/setup/status",
    bootstrapEndpoint: "/_nexus/setup/bootstrap",
    signinEndpoint: "/signin",
    signoutEndpoint: "/signout",
    hasRole: (role) => {
      const target = String(role || "").trim().toUpperCase();
      if (!target)
        return false;
      return (authScope.roles || []).some((r) => String(r).toUpperCase() === target);
    },
    can: (capability) => {
      const target = String(capability || "").trim().toLowerCase();
      if (!target)
        return false;
      return (authScope.capabilities || []).some((c) => String(c).toLowerCase() === target);
    },
    hasPermission: (permission) => {
      const target = String(permission || "").trim().toLowerCase();
      if (!target)
        return false;
      if ((authScope.roles || []).some((r) => String(r).toUpperCase() === "OWNER"))
        return true;
      return (authScope.permissions || []).some((p) => {
        const lp = String(p).toLowerCase();
        return lp === "*" || lp === target;
      });
    },
    refresh: async () => {
      if (typeof fetch !== "function") {
        authScope.hydrated = true;
        return null;
      }
      authScope.loading = true;
      try {
        const res = await fetch(authScope.endpoint, {
          method: "GET",
          credentials: "same-origin",
          headers: { "Accept": "application/json" }
        });
        if (!res.ok) {
          authScope.user = null;
          authScope.actor = null;
          authScope.level = "anonymous";
          authScope.isAuthenticated = false;
          authScope.roles = [];
          authScope.capabilities = [];
          authScope.hydrated = true;
          return null;
        }
        const data = await res.json();
        if (data && data.authenticated) {
          const roles = Array.isArray(data.roles) ? data.roles.map(String) : [];
          const capabilities = Array.isArray(data.capabilities) ? data.capabilities.map(String) : [];
          const permissions = Array.isArray(data.permissions) ? data.permissions.map(String) : [];
          const authorized_orgs = Array.isArray(data.authorized_orgs) ? data.authorized_orgs : [];
          const actor = data.actor ? String(data.actor) : null;
          const identity_id = data.identity_id ? String(data.identity_id) : actor;
          const org_id = data.org_id ? String(data.org_id) : "default";
          const level = data.level ? String(data.level) : "database";
          authScope.actor = actor;
          authScope.identity_id = identity_id;
          authScope.org_id = org_id;
          authScope.level = level;
          authScope.roles = roles;
          authScope.capabilities = capabilities;
          authScope.permissions = permissions;
          authScope.authorized_orgs = authorized_orgs;
          authScope.isAuthenticated = true;
          authScope.user = {
            actor,
            identity_id,
            org_id,
            name: actor,
            level,
            ns: data.ns || "nexus",
            db: data.db || "system",
            roles,
            capabilities,
            permissions,
            authorized_orgs
          };
          authScope.error = null;
          authScope.hydrated = true;
          return {
            authenticated: true,
            actor,
            identity_id,
            org_id,
            level,
            ns: data.ns,
            db: data.db,
            roles,
            capabilities,
            permissions,
            authorized_orgs
          };
        }
        authScope.user = null;
        authScope.actor = null;
        authScope.level = "anonymous";
        authScope.isAuthenticated = false;
        authScope.roles = [];
        authScope.capabilities = [];
        try {
          const setupRes = await fetch(authScope.setupStatusEndpoint, {
            method: "GET",
            credentials: "same-origin",
            headers: { "Accept": "application/json" }
          });
          if (setupRes.ok) {
            const setupData = await setupRes.json().catch(() => ({}));
            if (typeof setupData?.initialized === "boolean") {
              authScope.initialized = setupData.initialized;
            }
          }
        } catch {
        }
        authScope.hydrated = true;
        return {
          authenticated: false,
          actor: null,
          level: "anonymous",
          roles: [],
          capabilities: []
        };
      } catch {
        authScope.user = null;
        authScope.actor = null;
        authScope.level = "anonymous";
        authScope.isAuthenticated = false;
        authScope.roles = [];
        authScope.capabilities = [];
        authScope.hydrated = true;
        return null;
      } finally {
        authScope.loading = false;
      }
    },
    bootstrap: async (credentials) => {
      if (typeof fetch !== "function")
        return false;
      authScope.loading = true;
      authScope.error = null;
      try {
        const payload = {
          user: (credentials?.user || "").trim(),
          pass: credentials?.pass || ""
        };
        if (!payload.user || payload.pass.length < 4) {
          authScope.error = "Username and password (min 4 chars) are required";
          return false;
        }
        const res = await fetch(authScope.bootstrapEndpoint, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "Accept": "application/json"
          },
          body: JSON.stringify(payload)
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          authScope.error = body?.details || `Setup failed (${res.status})`;
          return false;
        }
        authScope.initialized = true;
        const identity = await authScope.refresh();
        const ok = Boolean(identity?.authenticated);
        if (ok) {
          dispatchAuthChanged(true, authScope.actor);
        }
        return ok;
      } catch (err) {
        authScope.error = err instanceof Error ? err.message : "Network error during setup";
        return false;
      } finally {
        authScope.loading = false;
      }
    },
    signin: async (credentials) => {
      if (typeof fetch !== "function")
        return false;
      authScope.loading = true;
      authScope.error = null;
      try {
        const payload = {
          user: (credentials?.user || "").trim(),
          pass: credentials?.pass || "",
          ns: credentials?.ns || "nexus",
          db: credentials?.db || "system"
        };
        if (!payload.user || !payload.pass) {
          authScope.error = "Username and password are required";
          return false;
        }
        const res = await fetch(authScope.signinEndpoint, {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "Accept": "application/json"
          },
          body: JSON.stringify(payload)
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          authScope.error = body?.details || `Sign-in failed (${res.status})`;
          return false;
        }
        const identity = await authScope.refresh();
        const ok = Boolean(identity?.authenticated);
        if (!ok) {
          authScope.error = "Session could not be verified after sign-in";
          return false;
        }
        dispatchAuthChanged(true, authScope.actor);
        return true;
      } catch (err) {
        authScope.error = err instanceof Error ? err.message : "Network error during sign-in";
        return false;
      } finally {
        authScope.loading = false;
      }
    },
    signout: async () => {
      if (typeof fetch === "function") {
        try {
          await fetch(authScope.signoutEndpoint, {
            method: "POST",
            credentials: "same-origin"
          });
        } catch {
        }
      }
      authScope.user = null;
      authScope.actor = null;
      authScope.level = "anonymous";
      authScope.isAuthenticated = false;
      authScope.roles = [];
      authScope.capabilities = [];
      authScope.token = null;
      authScope.error = null;
      dispatchAuthChanged(false, null);
    },
    // Backwards-compatible local helpers for offline labs/tests
    login: (userData) => {
      const roles = Array.isArray(userData?.roles) ? userData.roles.map(String) : [];
      const capabilities = Array.isArray(userData?.capabilities) ? userData.capabilities.map(String) : [];
      authScope.user = userData;
      authScope.actor = String(userData?.actor || userData?.name || userData?.email || "user");
      authScope.isAuthenticated = true;
      authScope.roles = roles;
      authScope.capabilities = capabilities;
      authScope.hydrated = true;
    },
    logout: () => {
      void authScope.signout();
    }
  });
  var scopeRule = (q, body) => {
    const query = String(q || "").trim();
    if (query === "isAuthenticated" || query === "authenticated") {
      return authScope.isAuthenticated ? body() : void 0;
    }
    if (query === "anonymous" || query === "!isAuthenticated") {
      return !authScope.isAuthenticated ? body() : void 0;
    }
    if (authScope.hasRole(query) || authScope.can(query)) {
      return body();
    }
    return void 0;
  };
  var bootHydrationScheduled = false;
  var authScopeModule = {
    name: "auth",
    rule: "auth",
    scopeRule,
    onRegister: () => {
      registerScopeProvider("$auth", () => authScope);
      if (!bootHydrationScheduled && typeof window !== "undefined" && typeof fetch === "function") {
        bootHydrationScheduled = true;
        void authScope.refresh();
      }
    }
  };
  var auth_default = authScopeModule;

  // ux/src/modules/scopes/container.ts
  var container_exports = {};
  __export(container_exports, {
    containerScopeModule: () => containerScopeModule,
    default: () => container_default,
    dispose: () => dispose,
    getContainerSignal: () => getContainerSignal,
    scopeRule: () => scopeRule2
  });
  var containerSignals = /* @__PURE__ */ new Map();
  var cleanupFns = [];
  function getContainerSignal(query, _element) {
    if (containerSignals.has(query)) {
      return containerSignals.get(query);
    }
    if (typeof globalThis.matchMedia !== "function") {
      const s2 = ref(false);
      containerSignals.set(query, s2);
      return s2;
    }
    const mql = globalThis.matchMedia(query);
    const s = ref(mql.matches);
    const listener = (e) => {
      s.value = e.matches;
    };
    mql.addEventListener("change", listener);
    cleanupFns.push(() => mql.removeEventListener("change", listener));
    containerSignals.set(query, s);
    return s;
  }
  function dispose() {
    while (cleanupFns.length > 0) {
      cleanupFns.pop()?.();
    }
    containerSignals.clear();
  }
  var scopeRule2 = (q, body) => getContainerSignal(q).value ? body() : void 0;
  var containerScopeModule = {
    name: "container",
    rule: "container",
    scopeRule: scopeRule2
  };
  var container_default = containerScopeModule;

  // ux/src/modules/scopes/media.ts
  var media_exports = {};
  __export(media_exports, {
    default: () => media_default,
    dispose: () => dispose2,
    getMediaSignal: () => getMediaSignal,
    mediaScopeModule: () => mediaScopeModule,
    scopeRule: () => scopeRule3
  });
  var mediaSignals = /* @__PURE__ */ new Map();
  var cleanupFns2 = [];
  function getMediaSignal(query) {
    if (mediaSignals.has(query)) {
      return mediaSignals.get(query);
    }
    if (typeof window === "undefined") {
      mediaSignals.set(query, computed(() => false));
      return mediaSignals.get(query);
    }
    const mql = globalThis.matchMedia(query);
    const s = ref(mql.matches);
    const listener = (e) => {
      s.value = e.matches;
    };
    mql.addEventListener("change", listener);
    cleanupFns2.push(() => mql.removeEventListener("change", listener));
    mediaSignals.set(query, s);
    return s;
  }
  var scopeRule3 = (q, body) => getMediaSignal(q).value ? body() : void 0;
  function dispose2() {
    disposeScope(cleanupFns2);
  }
  var mediaScopeModule = {
    name: "media",
    rule: "media",
    scopeRule: scopeRule3
  };
  var media_default = mediaScopeModule;

  // ux/src/modules/scopes/native.ts
  var native_exports = {};
  __export(native_exports, {
    NXHB_ABI_VERSION: () => NXHB_ABI_VERSION,
    NXHB_FLAG_BINARY: () => NXHB_FLAG_BINARY,
    NXHB_FLAG_JSON: () => NXHB_FLAG_JSON,
    NXHB_HEADER_SIZE: () => NXHB_HEADER_SIZE,
    NXHB_OP: () => NXHB_OP,
    decodeNxhbFrame: () => decodeNxhbFrame,
    default: () => native_default,
    encodeNxhbFrame: () => encodeNxhbFrame,
    nativeScope: () => nativeScope,
    nativeScopeModule: () => nativeScopeModule,
    nextNxhbReqId: () => nextNxhbReqId,
    scopeRule: () => scopeRule4
  });
  var NXHB_ABI_VERSION = 1;
  var NXHB_HEADER_SIZE = 24;
  var NXHB_FLAG_BINARY = 1 << 0;
  var NXHB_FLAG_JSON = 1 << 1;
  var NXHB_OP = {
    PING: 1,
    PLATFORM_CAPABILITIES: 2,
    PRESENT_NATIVE_UI: 3,
    INVOKE_OS_CAPABILITY: 4,
    COMMIT_UI_OPS: 5,
    LIST_PERIPHERALS: 6,
    CHECK_CONSENT: 7,
    AUTHORIZED_DB_QUERY: 8,
    NOTIFY_LIFECYCLE: 9,
    POLL_EVENTS: 10,
    VAULT_GENERATE_KEYS: 11,
    VAULT_SEAL: 12,
    VAULT_OPEN: 13,
    MESH_LIST_DEVICES: 14,
    MESH_ACQUIRE_PERIPHERAL_LEASE: 15,
    MESH_RELEASE_PERIPHERAL_LEASE: 16,
    MESH_SEND_DEVICE_FRAME: 17,
    MESH_RECV_DEVICE_FRAME: 18
  };
  var textEncoder = new TextEncoder();
  var textDecoder = new TextDecoder();
  var nextReqId = 1;
  function nextNxhbReqId() {
    const id = nextReqId;
    nextReqId = nextReqId >= 4294967294 ? 1 : nextReqId + 1;
    return id;
  }
  function encodeNxhbFrame(opcode, payload, flags, reqId) {
    const isRawBytes = payload instanceof Uint8Array;
    const payloadBytes = isRawBytes ? payload : textEncoder.encode(JSON.stringify(payload));
    const resolvedFlags = flags ?? (isRawBytes ? NXHB_FLAG_BINARY : NXHB_FLAG_JSON);
    const resolvedReqId = reqId ?? nextNxhbReqId();
    const out = new Uint8Array(NXHB_HEADER_SIZE + payloadBytes.byteLength);
    const view = new DataView(out.buffer);
    out[0] = 78;
    out[1] = 88;
    out[2] = 72;
    out[3] = 66;
    view.setUint16(4, NXHB_ABI_VERSION, true);
    view.setUint16(6, opcode, true);
    view.setUint32(8, 0, true);
    view.setUint32(12, resolvedReqId >>> 0, true);
    view.setUint32(16, payloadBytes.byteLength >>> 0, true);
    view.setUint32(20, resolvedFlags >>> 0, true);
    out.set(payloadBytes, NXHB_HEADER_SIZE);
    return out;
  }
  function decodeNxhbFrame(raw, expected) {
    const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    if (bytes.byteLength < NXHB_HEADER_SIZE) {
      throw new Error(`Truncated NXHB frame header (${bytes.byteLength} < ${NXHB_HEADER_SIZE} bytes)`);
    }
    if (bytes[0] !== 78 || bytes[1] !== 88 || bytes[2] !== 72 || bytes[3] !== 66) {
      throw new Error("Invalid NXHB magic header");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const abiVersion = view.getUint16(4, true);
    if (abiVersion !== NXHB_ABI_VERSION) {
      throw new Error(`Unsupported NXHB ABI version ${abiVersion} (expected ${NXHB_ABI_VERSION})`);
    }
    const opcode = view.getUint16(6, true);
    const status = view.getUint32(8, true);
    const reqId = view.getUint32(12, true);
    const payloadLen = view.getUint32(16, true);
    const flags = view.getUint32(20, true);
    const expectedTotal = NXHB_HEADER_SIZE + payloadLen;
    if (bytes.byteLength < expectedTotal) {
      throw new Error(
        `Truncated NXHB payload: header declares ${payloadLen} bytes (${expectedTotal} total), received ${bytes.byteLength}`
      );
    }
    if (bytes.byteLength > expectedTotal) {
      throw new Error(
        `Unexpected trailing bytes in NXHB frame: expected ${expectedTotal} bytes, received ${bytes.byteLength}`
      );
    }
    if (expected?.opcode !== void 0 && opcode !== expected.opcode) {
      throw new Error(`NXHB opcode mismatch: expected ${expected.opcode}, received ${opcode}`);
    }
    if (expected?.reqId !== void 0 && reqId !== expected.reqId >>> 0) {
      throw new Error(`NXHB req_id mismatch: expected ${expected.reqId >>> 0}, received ${reqId}`);
    }
    return {
      abiVersion,
      opcode,
      status,
      reqId,
      flags,
      payload: bytes.subarray(NXHB_HEADER_SIZE, expectedTotal)
    };
  }
  var nativeScope = reactive({
    isPresent: false,
    platform: "web",
    bridge: null,
    cachedCapabilities: null,
    /**
     * Dispatch a binary `NXHB` v1 frame to the native Rust runtime and strictly enforce
     * header integrity, ABI version, exact length, and `(opcode, reqId)` correlation.
     */
    async dispatchFrame(opcode, payload = {}, flags) {
      const bridge = this.bridge;
      if (!bridge)
        return null;
      const reqId = nextNxhbReqId();
      const reqBytes = encodeNxhbFrame(opcode, payload, flags, reqId);
      if (typeof bridge.dispatchBinary === "function") {
        const respRaw = await bridge.dispatchBinary(reqBytes);
        return decodeNxhbFrame(respRaw, { opcode, reqId });
      }
      if (typeof bridge.binaryEndpoint === "string" && bridge.binaryEndpoint.length > 0) {
        const resp = await fetch(bridge.binaryEndpoint, {
          method: "POST",
          headers: { "content-type": "application/octet-stream" },
          body: reqBytes
        });
        if (!resp.ok) {
          throw new Error(`Native host binary endpoint returned HTTP ${resp.status}`);
        }
        const buf = await resp.arrayBuffer();
        return decodeNxhbFrame(buf, { opcode, reqId });
      }
      return null;
    },
    async capabilities() {
      if (this.bridge && typeof this.bridge.capabilities === "function") {
        const caps = await this.bridge.capabilities();
        this.cachedCapabilities = caps;
        return caps;
      }
      try {
        const frame = await this.dispatchFrame(NXHB_OP.PLATFORM_CAPABILITIES, {});
        if (frame && frame.status === 0) {
          const parsed = JSON.parse(textDecoder.decode(frame.payload));
          const data = parsed?.data ?? parsed;
          this.cachedCapabilities = data;
          return data;
        }
      } catch {
      }
      try {
        const resp = await fetch("/_nexus/hardware/call", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "platform.capabilities", payload: {} })
        });
        if (resp.ok) {
          const json = await resp.json();
          const data = json?.data ?? json;
          this.cachedCapabilities = data;
          return data;
        }
      } catch {
      }
      return {
        adapter_id: "browser-web-fallback",
        platform: "web",
        headless: false,
        native_ui: [],
        native_os_ops: []
      };
    },
    async present(options) {
      const strategy = options.strategy ?? "auto";
      if (strategy === "web") {
        return {
          capability: options.capability,
          requested_strategy: "web",
          resolution: "html_fallback",
          cancelled: false,
          value: null,
          adapter_id: this.isPresent ? this.platform : "browser-web",
          platform: this.platform
        };
      }
      if (this.bridge && typeof this.bridge.present === "function") {
        return await this.bridge.present(options);
      }
      const reqPayload = {
        capability: options.capability,
        strategy,
        params: options.params ?? {},
        fallback_allowed: options.fallbackAllowed ?? true
      };
      try {
        const frame = await this.dispatchFrame(NXHB_OP.PRESENT_NATIVE_UI, reqPayload);
        if (frame && frame.status === 0) {
          const parsed = JSON.parse(textDecoder.decode(frame.payload));
          if (parsed?.data && typeof parsed.data === "object") {
            return parsed.data;
          }
        }
      } catch {
      }
      try {
        const resp = await fetch("/_nexus/hardware/call", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ op: "ui.present", payload: reqPayload })
        });
        if (resp.ok) {
          const json = await resp.json();
          if (json?.status === "ok" && json?.data) {
            return json.data;
          }
        }
      } catch {
      }
      const fallbackAllowed = options.fallbackAllowed ?? true;
      return {
        capability: options.capability,
        requested_strategy: strategy,
        resolution: strategy === "native" || !fallbackAllowed ? "unavailable" : "html_fallback",
        cancelled: false,
        value: null,
        adapter_id: "browser-web-fallback",
        platform: "web"
      };
    }
  });
  if (typeof window !== "undefined") {
    const win = window;
    if (win.nexusNative) {
      const native = win.nexusNative;
      nativeScope.isPresent = true;
      nativeScope.platform = typeof native.platform === "function" ? native.platform() : native.platform || "unknown";
      nativeScope.bridge = native;
    }
  }
  var scopeRule4 = (q, body) => {
    if (q === "isPresent")
      return nativeScope.isPresent ? body() : void 0;
    return nativeScope.platform === q ? body() : void 0;
  };
  var nativeScopeModule = {
    name: "native",
    rule: "native",
    scopeRule: scopeRule4
  };
  var native_default = nativeScopeModule;

  // ux/src/modules/scopes/os.ts
  var os_exports = {};
  __export(os_exports, {
    default: () => os_default,
    dispose: () => dispose3,
    getOSScope: () => getOSScope,
    onGlobalInit: () => onGlobalInit,
    osScope: () => osScope,
    osScopeModule: () => osScopeModule,
    scopeRule: () => scopeRule5
  });
  var getOS = () => {
    if (typeof navigator === "undefined")
      return "unknown";
    const ua = navigator.userAgent;
    if (/Mac/.test(ua))
      return "macos";
    if (/Win/.test(ua))
      return "windows";
    if (/Linux/.test(ua))
      return "linux";
    if (/Android/.test(ua))
      return "android";
    if (/iPhone|iPad|iPod/.test(ua))
      return "ios";
    return "unknown";
  };
  var getTheme = () => {
    if (typeof window === "undefined")
      return "light";
    return globalThis.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };
  var getUserAgent = () => typeof navigator !== "undefined" ? navigator.userAgent : "";
  var osScope = reactive({
    platform: getOS(),
    theme: getTheme(),
    isMobile: /Android|iPhone|iPad|iPod/i.test(getUserAgent()),
    isDesktop: !/Android|iPhone|iPad|iPod/i.test(getUserAgent())
  });
  var cleanupFns3 = [];
  function onGlobalInit() {
    if (typeof window !== "undefined") {
      const mq = globalThis.matchMedia("(prefers-color-scheme: dark)");
      const onThemeChange = (e) => {
        osScope.theme = e.matches ? "dark" : "light";
      };
      mq.addEventListener("change", onThemeChange);
      cleanupFns3.push(() => mq.removeEventListener("change", onThemeChange));
    }
  }
  function getOSScope() {
    return osScope;
  }
  var scopeRule5 = (q, body) => {
    if (q in osScope)
      return osScope[q] ? body() : void 0;
    return osScope.platform === q ? body() : void 0;
  };
  function dispose3() {
    disposeScope(cleanupFns3);
  }
  var osScopeModule = {
    name: "os",
    rule: "os",
    onGlobalInit,
    scopeRule: scopeRule5
  };
  var os_default = osScopeModule;

  // ux/src/modules/scopes/view.ts
  var view_exports = {};
  __export(view_exports, {
    default: () => view_default,
    dispose: () => dispose4,
    onGlobalInit: () => onGlobalInit2,
    scopeRule: () => scopeRule6,
    viewScope: () => viewScope,
    viewScopeModule: () => viewScopeModule
  });
  var viewScope = reactive({
    width: typeof window !== "undefined" ? globalThis.innerWidth : 1024,
    height: typeof window !== "undefined" ? globalThis.innerHeight : 768,
    scrollX: typeof window !== "undefined" ? globalThis.scrollX : 0,
    scrollY: typeof window !== "undefined" ? globalThis.scrollY : 0,
    orientation: typeof window !== "undefined" && globalThis.screen.orientation ? globalThis.screen.orientation.type : "landscape-primary",
    devicePixelRatio: typeof window !== "undefined" ? globalThis.devicePixelRatio : 1,
    isPortrait: typeof window !== "undefined" ? globalThis.innerHeight > globalThis.innerWidth : false,
    isLandscape: typeof window !== "undefined" ? globalThis.innerWidth >= globalThis.innerHeight : true
  });
  var cleanupFns4 = [];
  var viewRafScheduled = false;
  function scheduleViewUpdate(apply) {
    if (viewRafScheduled)
      return;
    viewRafScheduled = true;
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        viewRafScheduled = false;
        apply();
      });
    } else {
      queueMicrotask(() => {
        viewRafScheduled = false;
        apply();
      });
    }
  }
  function onGlobalInit2() {
    if (typeof window !== "undefined") {
      const updateView = () => {
        viewScope.width = globalThis.innerWidth;
        viewScope.height = globalThis.innerHeight;
        viewScope.scrollX = globalThis.scrollX;
        viewScope.scrollY = globalThis.scrollY;
        viewScope.isPortrait = globalThis.innerHeight > globalThis.innerWidth;
        viewScope.isLandscape = globalThis.innerWidth >= globalThis.innerHeight;
        viewScope.devicePixelRatio = globalThis.devicePixelRatio;
      };
      const updateViewCoalesced = () => scheduleViewUpdate(updateView);
      globalThis.addEventListener("resize", updateViewCoalesced);
      globalThis.addEventListener("scroll", updateViewCoalesced);
      cleanupFns4.push(
        () => globalThis.removeEventListener("resize", updateViewCoalesced),
        () => globalThis.removeEventListener("scroll", updateViewCoalesced)
      );
    }
    if (typeof window !== "undefined" && globalThis.screen.orientation) {
      const onOrientationChange = () => {
        viewScope.orientation = globalThis.screen.orientation.type;
      };
      globalThis.screen.orientation.addEventListener("change", onOrientationChange);
      cleanupFns4.push(() => globalThis.screen.orientation.removeEventListener("change", onOrientationChange));
    }
  }
  var scopeRule6 = (q, body) => {
    if (q in viewScope)
      return viewScope[q] ? body() : void 0;
    return void 0;
  };
  function dispose4() {
    disposeScope(cleanupFns4);
  }
  var viewScopeModule = {
    name: "view",
    rule: "view",
    onGlobalInit: onGlobalInit2,
    scopeRule: scopeRule6
  };
  var view_default = viewScopeModule;

  // ux/src/modules/modifiers/debounce.ts
  var debounce_exports = {};
  __export(debounce_exports, {
    debounceModifier: () => debounceModifier,
    default: () => debounce_default
  });
  init_consts();

  // ux/src/engine/utils/timer.ts
  init_consts();
  function getTimerMap(el) {
    let map = el[TIMER_MAP_KEY];
    if (!map) {
      map = /* @__PURE__ */ new Map();
      el[TIMER_MAP_KEY] = map;
    }
    return map;
  }
  function parseCommandArg(arg) {
    if (!arg)
      return {};
    const trimmed = arg.trim();
    const match = trimmed.match(/^([a-zA-Z]+)(?:\((.*)\))?$/i);
    if (match) {
      return {
        command: match[1].toLowerCase(),
        targetSelector: match[2]?.trim()
      };
    }
    return {};
  }
  function resolveTimerDuration(runtime, el, arg, defaultDuration) {
    if (!arg)
      return defaultDuration;
    if (arg.startsWith("#")) {
      const val = runtime.evaluate(el, arg);
      const num = typeof val === "number" ? val : parseInt(String(val), 10);
      return Number.isNaN(num) ? defaultDuration : num;
    }
    return parseInt(arg, 10) || defaultDuration;
  }
  function clearTimer(rec) {
    if (rec) {
      if (rec.cleanup) {
        rec.cleanup();
        rec.cleanup = void 0;
      }
      if (typeof rec.timer === "number") {
        clearTimeout(rec.timer);
        rec.timer = null;
      }
    }
  }
  function createTimerModifier(name, defaultDuration, executor, options) {
    return {
      name,
      handle: (payload, el, arg, runtime) => {
        const cmd = parseCommandArg(arg);
        if (cmd.command === "cancel" || cmd.command === "reset") {
          const handleCancel = () => {
            const targets = resolveTargetElements(el, cmd.targetSelector);
            targets.forEach((target) => {
              const map = getTimerMap(target);
              if (options?.onCancel) {
                options.onCancel(target, map);
              } else {
                const rec = map.get(name);
                if (rec) {
                  clearTimer(rec);
                  map.delete(name);
                }
              }
            });
          };
          if (typeof payload === "function") {
            return (e) => {
              handleCancel();
              return payload(e);
            };
          }
          return (...args) => {
            handleCancel();
            return typeof payload === "function" ? payload(...args) : payload;
          };
        }
        if (options?.supportsFlush && cmd.command === "flush") {
          const handleFlush = () => {
            const targets = resolveTargetElements(el, cmd.targetSelector);
            targets.forEach((target) => {
              const map = getTimerMap(target);
              const rec = map.get(name);
              if (rec) {
                clearTimer(rec);
                map.delete(name);
                if (rec.fn)
                  rec.fn();
              }
            });
          };
          if (typeof payload === "function") {
            return (e) => {
              handleFlush();
              return payload(e);
            };
          }
          return (...args) => {
            handleFlush();
            return typeof payload === "function" ? payload(...args) : payload;
          };
        }
        const wait = resolveTimerDuration(runtime, el, arg, defaultDuration);
        if (typeof payload === "function") {
          return (e) => {
            const map = getTimerMap(el);
            const rec = map.get(name) || { timer: null };
            executor(() => payload(e), wait, el, rec, map);
          };
        }
        if (options?.supportsNonFunctionPromise) {
          return (...args) => {
            return new Promise((resolve) => {
              const map = getTimerMap(el);
              const rec = map.get(name) || { timer: null };
              executor(
                () => resolve(typeof payload === "function" ? payload(...args) : payload),
                wait,
                el,
                rec,
                map
              );
            });
          };
        }
        return payload;
      }
    };
  }

  // ux/src/modules/modifiers/debounce.ts
  var debounceModifier = createTimerModifier(
    "debounce",
    DEFAULT_DEBOUNCE_TIME,
    (run, wait, _el, rec, map) => {
      clearTimer(rec);
      const runner = () => {
        map.delete("debounce");
        run();
      };
      rec.timer = setTimeout(runner, wait);
      rec.fn = runner;
      map.set("debounce", rec);
    },
    { supportsFlush: true, supportsNonFunctionPromise: true }
  );
  var debounce_default = debounceModifier;

  // ux/src/modules/modifiers/delay.ts
  var delay_exports = {};
  __export(delay_exports, {
    default: () => delay_default,
    delayModifier: () => delayModifier
  });
  init_consts();
  var delayModifier = createTimerModifier(
    "delay",
    DEFAULT_DEBOUNCE_TIME,
    (run, wait, _el, rec, map) => {
      const runner = () => {
        map.delete("delay");
        run();
      };
      rec.timer = setTimeout(runner, wait);
      rec.fn = runner;
      map.set("delay", rec);
    },
    { supportsNonFunctionPromise: true }
  );
  var delay_default = delayModifier;

  // ux/src/modules/modifiers/document.ts
  var document_exports = {};
  __export(document_exports, {
    default: () => document_default,
    documentModifier: () => documentModifier
  });

  // ux/src/engine/utils/modifier.ts
  function createModifier(name, handle) {
    return { name, handle };
  }
  function createGuardModifier(name, wrap) {
    return {
      name,
      handle: (payload, el, arg, runtime) => {
        if (typeof payload === "function") {
          return wrap(payload, el, arg, runtime);
        }
        return payload;
      }
    };
  }

  // ux/src/modules/modifiers/document.ts
  var documentModifier = createModifier("document", (payload) => payload);
  var document_default = documentModifier;

  // ux/src/modules/modifiers/drag.ts
  var drag_exports3 = {};
  __export(drag_exports3, {
    default: () => drag_default3,
    dragModifier: () => dragModifier
  });
  var dragModifier = {
    name: "drag",
    handle: (payload, _element, _argument, _runtime) => {
      return payload;
    },
    interceptPipeline: (evaluate2, element, _argument, _runtime) => {
      let startX = 0;
      let startY = 0;
      let isDragging = false;
      return (el, expression, extras) => {
        return evaluate2(el, expression, {
          ...extras,
          $drag: {
            start: (e) => {
              element.setPointerCapture(e.pointerId);
              startX = e.clientX;
              startY = e.clientY;
              isDragging = true;
            },
            move: (e) => {
              if (!isDragging)
                return null;
              return {
                dx: e.clientX - startX,
                dy: e.clientY - startY,
                x: e.clientX,
                y: e.clientY
              };
            },
            stop: (e) => {
              isDragging = false;
              element.releasePointerCapture(e.pointerId);
            }
          }
        });
      };
    }
  };
  var drag_default3 = dragModifier;

  // ux/src/modules/modifiers/hold.ts
  var hold_exports = {};
  __export(hold_exports, {
    default: () => hold_default,
    holdModifier: () => holdModifier
  });
  var holdModifier = createTimerModifier(
    "hold",
    500,
    (run, wait, _el, rec, map) => {
      clearTimer(rec);
      const cleanup = () => {
        if (rec.timer) {
          clearTimeout(rec.timer);
          rec.timer = null;
        }
        map.delete("hold");
        window.removeEventListener("pointerup", cleanup);
        window.removeEventListener("pointercancel", cleanup);
        window.removeEventListener("pointerleave", cleanup);
        window.removeEventListener("touchend", cleanup);
        window.removeEventListener("touchcancel", cleanup);
      };
      rec.timer = setTimeout(() => {
        cleanup();
        run();
      }, wait);
      rec.cleanup = cleanup;
      map.set("hold", rec);
      window.addEventListener("pointerup", cleanup, { once: true });
      window.addEventListener("pointercancel", cleanup, { once: true });
      window.addEventListener("pointerleave", cleanup, { once: true });
      window.addEventListener("touchend", cleanup, { once: true });
      window.addEventListener("touchcancel", cleanup, { once: true });
    },
    {
      onCancel: (_target, map) => {
        const rec = map.get("hold");
        if (rec?.cleanup) {
          rec.cleanup();
        }
        map.delete("hold");
      }
    }
  );
  var hold_default = holdModifier;

  // ux/src/modules/modifiers/keys.ts
  var keys_exports = {};
  __export(keys_exports, {
    KEY_MODIFIERS: () => KEY_MODIFIERS,
    altModifier: () => altModifier,
    ctrlModifier: () => ctrlModifier,
    default: () => keys_default,
    deleteModifier: () => deleteModifier,
    downModifier: () => downModifier,
    enterModifier: () => enterModifier,
    escModifier: () => escModifier,
    escapeModifier: () => escapeModifier,
    keysModifier: () => keysModifier,
    leftModifier: () => leftModifier,
    metaModifier: () => metaModifier,
    rightModifier: () => rightModifier,
    shiftModifier: () => shiftModifier,
    spaceModifier: () => spaceModifier,
    tabModifier: () => tabModifier,
    upModifier: () => upModifier
  });
  var isKeyboardEvent = (e) => "key" in e;
  var createKeyModifier = (name, check) => createGuardModifier(name, (fn) => (e) => {
    if (isKeyboardEvent(e) && check(e)) {
      return fn(e);
    }
  });
  var enterModifier = createKeyModifier("enter", (e) => e.key === "Enter");
  var escapeModifier = createKeyModifier("escape", (e) => e.key === "Escape");
  var escModifier = createKeyModifier("esc", (e) => e.key === "Escape");
  var spaceModifier = createKeyModifier("space", (e) => e.key === " " || e.key === "Spacebar");
  var upModifier = createKeyModifier("up", (e) => e.key === "ArrowUp" || e.key === "Up");
  var downModifier = createKeyModifier("down", (e) => e.key === "ArrowDown" || e.key === "Down");
  var leftModifier = createKeyModifier("left", (e) => e.key === "ArrowLeft" || e.key === "Left");
  var rightModifier = createKeyModifier("right", (e) => e.key === "ArrowRight" || e.key === "Right");
  var tabModifier = createKeyModifier("tab", (e) => e.key === "Tab");
  var deleteModifier = createKeyModifier("delete", (e) => e.key === "Delete" || e.key === "Backspace");
  var ctrlModifier = createKeyModifier("ctrl", (e) => e.ctrlKey);
  var altModifier = createKeyModifier("alt", (e) => e.altKey);
  var shiftModifier = createKeyModifier("shift", (e) => e.shiftKey);
  var metaModifier = createKeyModifier("meta", (e) => e.metaKey);
  var KEY_MODIFIERS = {
    enter: enterModifier,
    escape: escapeModifier,
    esc: escModifier,
    space: spaceModifier,
    up: upModifier,
    down: downModifier,
    left: leftModifier,
    right: rightModifier,
    tab: tabModifier,
    delete: deleteModifier,
    ctrl: ctrlModifier,
    alt: altModifier,
    shift: shiftModifier,
    meta: metaModifier
  };
  var keysModifier = {
    name: "keys",
    onRegister(context) {
      if (context.registerModifier) {
        Object.entries(KEY_MODIFIERS).forEach(([name, mod]) => {
          context.registerModifier(name, mod);
        });
      }
    },
    handle(payload) {
      return payload;
    }
  };
  var keys_default = keysModifier;

  // ux/src/modules/modifiers/morph.ts
  var morph_exports = {};
  __export(morph_exports, {
    default: () => morph_default,
    morphModifier: () => morphModifier
  });
  var morphModifier = {
    name: "morph",
    handle: (payload, _el, _arg, _runtime) => {
      return payload;
    },
    interceptPipeline: (evaluate2, element, arg, runtime) => {
      return (evalEl, expression, extras) => {
        const result = evaluate2(evalEl, expression, extras);
        const applyMorph = (htmlString) => {
          const target = arg ? resolveSelector(element, arg) : element;
          const realTarget = Array.isArray(target) ? target[0] : target;
          if (realTarget)
            morphDOM(realTarget, htmlString);
        };
        if (result instanceof Promise) {
          return result.then((res) => {
            if (typeof res === "string")
              applyMorph(res);
            return res;
          });
        } else if (typeof result === "string") {
          applyMorph(result);
        }
        return result;
      };
    }
  };
  var morph_default = morphModifier;

  // ux/src/modules/modifiers/once.ts
  var once_exports = {};
  __export(once_exports, {
    default: () => once_default,
    onceModifier: () => onceModifier
  });
  var onceModifier = createModifier("once", (payload) => {
    let fired = false;
    if (typeof payload === "function") {
      return (e) => {
        if (!fired) {
          fired = true;
          return payload(e);
        }
      };
    }
    return (...args) => {
      if (!fired) {
        fired = true;
        return typeof payload === "function" ? payload(...args) : payload;
      }
    };
  });
  var once_default = onceModifier;

  // ux/src/modules/modifiers/outside.ts
  var outside_exports = {};
  __export(outside_exports, {
    default: () => outside_default,
    outsideModifier: () => outsideModifier
  });
  var outsideModifier = createGuardModifier("outside", (fn, el) => (e) => {
    if (e.target && !el.contains(e.target)) {
      return fn(e);
    }
  });
  var outside_default = outsideModifier;

  // ux/src/modules/modifiers/prevent.ts
  var prevent_exports = {};
  __export(prevent_exports, {
    default: () => prevent_default,
    preventModifier: () => preventModifier
  });
  var preventModifier = createGuardModifier("prevent", (fn) => (e) => {
    e.preventDefault();
    return fn(e);
  });
  var prevent_default = preventModifier;

  // ux/src/modules/modifiers/self.ts
  var self_exports = {};
  __export(self_exports, {
    default: () => self_default,
    selfModifier: () => selfModifier
  });
  var selfModifier = createGuardModifier("self", (fn, el) => (e) => {
    if (e.target === el)
      return fn(e);
  });
  var self_default = selfModifier;

  // ux/src/modules/modifiers/stop.ts
  var stop_exports = {};
  __export(stop_exports, {
    default: () => stop_default,
    stopModifier: () => stopModifier
  });
  var stopModifier = createGuardModifier("stop", (fn) => (e) => {
    e.stopPropagation();
    return fn(e);
  });
  var stop_default = stopModifier;

  // ux/src/modules/modifiers/throttle.ts
  var throttle_exports = {};
  __export(throttle_exports, {
    default: () => throttle_default,
    throttleModifier: () => throttleModifier
  });
  init_consts();
  var throttleModifier = createTimerModifier(
    "throttle",
    DEFAULT_THROTTLE_TIME,
    (run, wait, _el, rec, map) => {
      const now = performance.now();
      const last = rec.last ?? 0;
      if (now - last > wait) {
        rec.last = now;
        map.set("throttle", rec);
        run();
      }
    },
    {
      supportsNonFunctionPromise: true,
      onCancel: (_target, map) => {
        map.delete("throttle");
      }
    }
  );
  var throttle_default = throttleModifier;

  // ux/src/modules/modifiers/window.ts
  var window_exports = {};
  __export(window_exports, {
    default: () => window_default,
    windowModifier: () => windowModifier
  });
  var windowModifier = createModifier("window", (payload) => payload);
  var window_default = windowModifier;

  // ux/src/modules/modifiers/zoom.ts
  var zoom_exports = {};
  __export(zoom_exports, {
    default: () => zoom_default,
    zoomModifier: () => zoomModifier
  });
  var zoomModifier = {
    name: "zoom",
    handle: (payload, _element, _argument, _runtime) => {
      return payload;
    },
    interceptPipeline: (evaluate2, _element, _argument, _runtime) => {
      return (el, expression, extras) => {
        return evaluate2(el, expression, {
          ...extras,
          $zoom: (e) => {
            if (e instanceof WheelEvent) {
              const delta = e.deltaY;
              return {
                delta: delta > 0 ? 0.9 : 1.1,
                x: e.clientX,
                y: e.clientY
              };
            }
            return { delta: 1, x: 0, y: 0 };
          }
        });
      };
    }
  };
  var zoom_default = zoomModifier;

  // ux/src/modules/listeners/bfcache.ts
  var bfcache_exports = {};
  __export(bfcache_exports, {
    default: () => bfcache_default
  });
  var bfcacheListener = {
    name: "bfcache",
    event: "pageshow",
    listen(element, runtime) {
      if (typeof globalThis.window === "undefined")
        return;
      const handlePageShow = (event) => {
        if (event.persisted) {
          if (runtime.isDevMode) {
            runtime.debug("[bfcache] Page restored from bfcache, dispatching bfcache:restore");
          }
          element.dispatchEvent(new CustomEvent("bfcache:restore", {
            bubbles: true,
            detail: {
              timestamp: Date.now(),
              persisted: true
            }
          }));
        }
      };
      const handlePageHide = (event) => {
        if (runtime.isDevMode) {
          runtime.debug(`[bfcache] pagehide - persisted: ${event.persisted}`);
        }
        element.dispatchEvent(new CustomEvent("bfcache:freeze", {
          bubbles: true,
          detail: {
            timestamp: Date.now(),
            persisted: event.persisted
          }
        }));
      };
      const handleFreeze = () => {
        if (runtime.isDevMode) {
          runtime.debug("[bfcache] Page frozen");
        }
        element.dispatchEvent(new CustomEvent("bfcache:freeze", {
          bubbles: true,
          detail: { timestamp: Date.now() }
        }));
      };
      const handleResume = () => {
        if (runtime.isDevMode) {
          runtime.debug("[bfcache] Page resumed from freeze");
        }
        element.dispatchEvent(new CustomEvent("bfcache:restore", {
          bubbles: true,
          detail: { timestamp: Date.now(), fromFreeze: true }
        }));
      };
      globalThis.addEventListener("pageshow", handlePageShow);
      globalThis.addEventListener("pagehide", handlePageHide);
      if ("onfreeze" in document) {
        document.addEventListener("freeze", handleFreeze);
        document.addEventListener("resume", handleResume);
      }
      return () => {
        globalThis.removeEventListener("pageshow", handlePageShow);
        globalThis.removeEventListener("pagehide", handlePageHide);
        if ("onfreeze" in document) {
          document.removeEventListener("freeze", handleFreeze);
          document.removeEventListener("resume", handleResume);
        }
      };
    }
  };
  var bfcache_default = bfcacheListener;

  // ux/src/modules/listeners/executeScript.ts
  var executeScript_exports = {};
  __export(executeScript_exports, {
    default: () => executeScript_default
  });
  init_debug();
  var executeScriptModule = {
    name: "executeScript",
    event: "execute-script",
    listen: (el, runtime) => {
      const handler = (event) => {
        if (event instanceof CustomEvent && event.detail && typeof event.detail.script === "string") {
          try {
            new Function("element", "runtime", event.detail.script)(el, runtime);
          } catch (e) {
            reportError(new Error(`Execute script error: ${errMsg(e)}`), el);
          }
        }
      };
      el.addEventListener("execute-script", handler);
      return () => el.removeEventListener("execute-script", handler);
    }
  };
  var executeScript_default = executeScriptModule;

  // ux/src/modules/listeners/history.ts
  var history_exports = {};
  __export(history_exports, {
    default: () => history_default
  });
  init_debug();
  init_consts();
  var historyModule = {
    name: "history",
    event: "popstate",
    listen: (_el, _context) => {
      if ("navigation" in globalThis) {
        return () => {
        };
      }
      const popStateEvent = `${CUSTOM_EVENT_PREFIX}popstate`;
      const handler = (event) => {
        try {
          if (event instanceof PopStateEvent) {
            document.dispatchEvent(
              new CustomEvent(popStateEvent, {
                detail: { url: globalThis.location.href, state: event.state }
              })
            );
          }
        } catch (e) {
          reportError(
            new Error(`History listener error: ${errMsg(e)}`),
            document.body
          );
        }
      };
      globalThis.addEventListener("popstate", handler);
      return () => globalThis.removeEventListener("popstate", handler);
    }
  };
  var history_default = historyModule;

  // ux/src/modules/listeners/linkRewriter.ts
  var linkRewriter_exports = {};
  __export(linkRewriter_exports, {
    default: () => linkRewriter_default
  });
  init_debug();
  init_consts();
  var linkRewriterModule = {
    name: "linkRewriter",
    event: "click",
    listen: (el, context) => {
      const appBase = globalThis.location.href;
      const handler = (event) => {
        try {
          if (event.defaultPrevented)
            return;
          if (event.button !== 0)
            return;
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
            return;
          const anchor = event.target.closest("a");
          if (!anchor)
            return;
          if (anchor.origin !== globalThis.location.origin)
            return;
          if (anchor.target && anchor.target !== "_self")
            return;
          if (anchor.hasAttribute("download") || anchor.hasAttribute("data-ignore"))
            return;
          const rawHref = anchor.getAttribute("href") || "";
          let sameOrigin = true;
          try {
            sameOrigin = new URL(rawHref, appBase).origin === globalThis.location.origin;
          } catch {
          }
          if (!sameOrigin)
            return;
          const path = rawHref + anchor.search + anchor.hash;
          anchor.dispatchEvent(
            new CustomEvent(`${CUSTOM_EVENT_PREFIX}navigate`, {
              bubbles: true,
              cancelable: false,
              detail: { path, anchor }
            })
          );
          event.preventDefault();
          const title = anchor.getAttribute("data-tab-title") || void 0;
          const icon = anchor.getAttribute("data-tab-icon") || void 0;
          const signals = context.globalSignals();
          const router = signals["router"];
          if (router && typeof router.navigate === "function") {
            router.navigate(path, { title, icon });
          } else {
            globalThis.history.pushState({ scrollY: globalThis.scrollY }, "", path);
            document.dispatchEvent(
              new CustomEvent(`${CUSTOM_EVENT_PREFIX}popstate`, {
                detail: { url: globalThis.location.href }
              })
            );
          }
        } catch (e) {
          reportError(
            new Error(`LinkRewriter error: ${errMsg(e)}`),
            el
          );
        }
      };
      el.addEventListener("click", handler);
      return () => el.removeEventListener("click", handler);
    }
  };
  var linkRewriter_default = linkRewriterModule;

  // ux/src/engine/mutation.ts
  var mutation_exports = {};
  __export(mutation_exports, {
    default: () => mutation_default
  });
  init_debug();
  init_consts();
  var movedNodes = /* @__PURE__ */ new WeakSet();
  var movedNodeTimers = /* @__PURE__ */ new Map();
  function isExternalOverlay(node) {
    if (typeof node.closest === "function") {
      return Boolean(node.closest('[id*="preact-"], [id*="jetski"], [id*="webpack-"], [id*="chrome-extension"]'));
    }
    return false;
  }
  function shouldIgnoreNode(node) {
    return Boolean(node.closest && node.closest("[data-ignore], pre, code"));
  }
  var mutationObserverModule = {
    name: "mutationObserver",
    observerType: "MutationObserver",
    observe: (el, context) => {
      try {
        let isProcessing = false;
        const observer = new MutationObserver((mutationsList) => {
          if (isProcessing)
            return;
          isProcessing = true;
          const addedThisBatch = /* @__PURE__ */ new Set();
          let hasChildListMutations = false;
          const now = performance.now();
          for (const mutation of mutationsList) {
            if (mutation.type === "childList") {
              hasChildListMutations = true;
              if (mutation.target?.[HYDRATING_KEY])
                continue;
              const added = mutation.addedNodes;
              for (let i = 0; i < added.length; i++) {
                const node = added[i];
                if (node instanceof HTMLElement) {
                  if (addedThisBatch.has(node))
                    continue;
                  if (isExternalOverlay(node))
                    continue;
                  if (shouldIgnoreNode(node))
                    continue;
                  addedThisBatch.add(node);
                }
              }
            }
          }
          if (hasChildListMutations) {
            advanceEvalFrame();
          }
          if (addedThisBatch.size > 0) {
            corePredictiveEngine.onNodesAdded(addedThisBatch);
          }
          for (const [node, ts] of movedNodeTimers) {
            if (now - ts > 32) {
              movedNodeTimers.delete(node);
              movedNodes.delete(node);
            }
          }
          try {
            addedThisBatch.forEach((node) => {
              const enhancedTarget = node;
              if (enhancedTarget[MARKER_KEY] && enhancedTarget[CLEANUP_FUNCTIONS_KEY]) {
                stylesheet.adoptSingleElement(node);
                return;
              }
              context.processElement(node);
            });
            for (const mutation of mutationsList) {
              if (mutation.type === "childList") {
                if (mutation.removedNodes.length > 0) {
                  mutation.removedNodes.forEach((node) => {
                    if (node instanceof Element) {
                      if (node instanceof HTMLElement && isExternalOverlay(node))
                        return;
                      if (node.isConnected || addedThisBatch.has(node) || movedNodes.has(node))
                        return;
                      teardownSubtree(node, true);
                    }
                  });
                }
              } else if (mutation.type === "attributes") {
                const target = mutation.target;
                if (!target)
                  return;
                if (shouldIgnoreNode(target))
                  return;
                const attrName = mutation.attributeName;
                if (attrName === "class" || attrName === "data-theme") {
                  context.adoptStyle(target);
                  if (target === document.documentElement) {
                    markExternalStylesSettled();
                  }
                }
                if (attrName === "data-debug") {
                  handleDebugAttributeChange(target, context);
                }
                if (attrName === "style" || attrName === "draggable" || attrName?.startsWith("data-") || attrName?.startsWith("nexus-"))
                  return;
                const borrows = ownership.getBorrowers(target);
                borrows.forEach((borrow) => {
                  const borrower = borrow.borrower;
                  try {
                    borrower[RUN_EFFECT_RUNNERS_KEY]?.();
                  } catch (err) {
                    console.error(
                      `[Nexus Isolation] Borrower <${borrower.tagName}> failed during ownership pulse from <${target.tagName}>:`,
                      err
                    );
                  }
                });
              }
            }
            if (hasChildListMutations) {
              document.dispatchEvent(new CustomEvent("ux:dom-mutated", { bubbles: true }));
            }
            addedThisBatch.forEach((node) => {
              movedNodes.add(node);
              movedNodeTimers.set(node, performance.now());
            });
          } finally {
            isProcessing = false;
          }
        });
        observer.observe(el, { childList: true, subtree: true, attributes: true });
        return () => observer.disconnect();
      } catch (e) {
        reportError(new Error(`Failed to init MutationObserver: ${errMsg(e)}`), el);
      }
    }
  };
  var mutation_default = mutationObserverModule;

  // ux/src/engine/styleConstants.ts
  var PACKED_COMPONENTS = ".draggable-chosen{background-color:var(--color-base-300,#d4d4d8);box-shadow:inset 0 0 0 2px var(--color-primary,#3b82f6)}.draggable-drag{opacity:1;background-color:var(--color-base-300,#d4d4d8);box-shadow:0 25px 50px -12px rgba(0,0,0,.25);transform:scale(1.05);cursor:grabbing;z-index:9999}.draggable-ghost{opacity:1;background-color:var(--color-base-300,#d4d4d8);border:2px solid var(--color-primary,#3b82f6);box-shadow:0 25px 50px -12px rgba(0,0,0,.25)}.draggable-selected{box-shadow:inset 0 0 0 2px var(--color-accent,var(--color-secondary,#ec4899))}.draggable-swap-highlight{background-color:color-mix(in srgb,var(--color-warning,#eab308) 20%,transparent);box-shadow:inset 0 0 0 2px var(--color-warning,#eab308)}.drop-target-before{background:linear-gradient(to bottom,color-mix(in srgb,var(--color-primary,#3b82f6) 30%,transparent) 0%,transparent 20%);box-shadow:inset 0 2px 0 0 var(--color-primary,#3b82f6)}.drop-target-after{background:linear-gradient(to top,color-mix(in srgb,var(--color-primary,#3b82f6) 30%,transparent) 0%,transparent 20%);box-shadow:inset 0 -2px 0 0 var(--color-primary,#3b82f6)}";
  var PACKED_KEYFRAMES = "@keyframes spin{to{transform:rotate(360deg)}}@keyframes ping{75%,100%{transform:scale(2);opacity:0}}@keyframes pulse{50%{opacity:.5}}@keyframes bounce{0%,100%{transform:translateY(-25%);animation-timing-function:cubic-bezier(.8,0,1,1)}50%{transform:none;animation-timing-function:cubic-bezier(0,0,.2,1)}}";

  // ux/src/manifest.ts
  var autoAttributes = [
    { name: "assert", module: assert_exports },
    { name: "bind", module: bind_exports },
    { name: "build", module: build_exports },
    { name: "class", module: class_exports },
    { name: "component", module: component_exports },
    { name: "computed", module: computed_exports },
    { name: "debug", module: debug_exports },
    { name: "drag", module: drag_exports2 },
    { name: "effect", module: effect_exports },
    { name: "flow", module: flow_exports },
    { name: "for", module: for_exports },
    { name: "highlight", module: highlight_exports },
    { name: "html", module: html_exports },
    { name: "if", module: if_exports },
    { name: "import", module: import_exports },
    { name: "markdown", module: markdown_exports },
    { name: "mask", module: mask_exports2 },
    { name: "on", module: on_exports },
    { name: "preserve", module: preserve_exports },
    { name: "pwa", module: pwa_exports },
    { name: "raf", module: raf_exports },
    { name: "route", module: route_exports },
    { name: "router", module: router_exports },
    { name: "scrollbar", module: scrollbar_exports },
    { name: "show", module: show_exports },
    { name: "signal", module: signal_exports },
    { name: "style", module: style_exports },
    { name: "stylesheet", module: stylesheet_exports },
    { name: "switcher", module: switcher_exports },
    { name: "teleport", module: teleport_exports },
    { name: "theme", module: theme_exports }
  ];
  var autoSprites = [
    { name: "animate", module: animate_exports },
    { name: "bgFetch", module: bgFetch_exports },
    { name: "bgSync", module: bgSync_exports },
    { name: "drag", module: drag_exports },
    { name: "flow", module: flow_exports2 },
    { name: "gql", module: gql_exports },
    { name: "mask", module: mask_exports },
    { name: "mcp", module: mcp_exports2 },
    { name: "periodicSync", module: periodicSync_exports },
    { name: "predictive", module: predictive_exports },
    { name: "push", module: push_exports },
    { name: "selector", module: selector_exports },
    { name: "sql", module: sql_exports },
    { name: "svg", module: svg_exports },
    { name: "sw", module: sw_exports }
  ];
  var autoScopes = [
    { name: "auth", module: auth_exports },
    { name: "container", module: container_exports },
    { name: "media", module: media_exports },
    { name: "native", module: native_exports },
    { name: "os", module: os_exports },
    { name: "view", module: view_exports }
  ];
  var autoModifiers = [
    { name: "debounce", module: debounce_exports },
    { name: "delay", module: delay_exports },
    { name: "document", module: document_exports },
    { name: "drag", module: drag_exports3 },
    { name: "hold", module: hold_exports },
    { name: "keys", module: keys_exports },
    { name: "morph", module: morph_exports },
    { name: "once", module: once_exports },
    { name: "outside", module: outside_exports },
    { name: "prevent", module: prevent_exports },
    { name: "self", module: self_exports },
    { name: "stop", module: stop_exports },
    { name: "throttle", module: throttle_exports },
    { name: "window", module: window_exports },
    { name: "zoom", module: zoom_exports }
  ];
  var autoListeners = [
    { name: "bfcache", module: bfcache_exports },
    { name: "executeScript", module: executeScript_exports },
    { name: "history", module: history_exports },
    { name: "linkRewriter", module: linkRewriter_exports }
  ];
  var autoObservers = [{ name: "mutation", module: mutation_exports }];

  // ux/src/modules/attributes/stylesheet.ts
  var PREFLIGHT_CSS = PACKED_COMPONENTS;
  async function resolveImports(cssText, baseUrl, onUpdate) {
    const defaultBase = typeof window !== "undefined" ? window.location.href : "http://localhost";
    const currentBase = baseUrl || defaultBase;
    const imports = [];
    if (typeof document !== "undefined") {
      try {
        const parserDoc = document.implementation.createHTMLDocument("");
        const styleEl = parserDoc.createElement("style");
        styleEl.textContent = cssText;
        parserDoc.head.appendChild(styleEl);
        const sheet = styleEl.sheet;
        if (sheet) {
          for (const rule of sheet.cssRules) {
            if (rule instanceof CSSImportRule) {
              imports.push({
                href: rule.href,
                media: rule.media ? rule.media.mediaText : "",
                layer: rule.layerName || ""
              });
            }
          }
        }
      } catch {
      }
    }
    const importRegex = /@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*[^;]*;/g;
    let m;
    while ((m = importRegex.exec(cssText)) !== null) {
      const href = m[1];
      if (!imports.some((i) => href.endsWith(i.href) || i.href.endsWith(href))) {
        imports.push({ href, media: "", layer: "" });
      }
    }
    let resolved = cssText;
    for (const imp of imports) {
      try {
        const absoluteUrl = new URL(imp.href, currentBase).href;
        const content = await fetchWithCache(absoluteUrl, 3e3, () => {
          if (onUpdate)
            onUpdate();
        });
        const nestedResolved = await resolveImports(content, absoluteUrl, onUpdate);
        let wrapper = nestedResolved;
        if (imp.media)
          wrapper = `@media ${imp.media} { ${nestedResolved} }`;
        else if (imp.layer)
          wrapper = `@layer ${imp.layer} { ${nestedResolved} }`;
        const escaped = imp.href.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const targetRegex = new RegExp(`@import\\s+(?:url\\()?['"]?${escaped}['"]?\\)?[^;]*;`, "g");
        resolved = resolved.replace(targetRegex, wrapper);
      } catch (err) {
        console.warn(`[NexusStyleSheet] Failed to resolve import "${imp.href}" relative to "${currentBase}":`, err);
      }
    }
    return resolved;
  }
  var NexusStyleSheet = class extends (typeof CSSStyleSheet !== "undefined" ? CSSStyleSheet : class {
  }) {
    _rawCSSText = "";
    constructor() {
      super();
    }
    async replace(cssText) {
      this._rawCSSText = cssText;
      if (typeof super.replace === "function") {
        const resolved = await resolveImports(cssText, void 0, async () => {
          const freshResolved = await resolveImports(this._rawCSSText);
          if (typeof super.replace === "function") {
            await super.replace(freshResolved);
          }
        });
        return await super.replace(resolved);
      }
      return this;
    }
    replaceSync(cssText) {
      this._rawCSSText = cssText;
      const hasImports = /@import\s+(?:url\()?['"]([^'"]+)['"]\)?\s*[^;]*;/g.test(cssText);
      if (typeof super.replaceSync === "function") {
        try {
          super.replaceSync(cssText);
        } catch (err) {
          if (!hasImports)
            throw err;
        }
      }
      if (hasImports) {
        resolveImports(cssText, void 0, async () => {
          const freshResolved = await resolveImports(this._rawCSSText);
          if (typeof super.replace === "function") {
            super.replace(freshResolved).catch((err) => console.error(err));
          }
        }).then((resolved) => {
          if (typeof super.replace === "function") {
            super.replace(resolved).catch((err) => {
              console.error("[NexusStyleSheet] Dynamic replace of resolved imports failed:", err);
            });
          }
        }).catch((err) => {
          console.error("[NexusStyleSheet] Failed to resolve imports in background:", err);
        });
      }
    }
  };
  var jitSheet = typeof CSSStyleSheet !== "undefined" ? new CSSStyleSheet() : {};
  function discoverColorTokens() {
    const tokens = /* @__PURE__ */ new Set();
    try {
      const style = window.getComputedStyle(document.documentElement);
      for (let i = 0; i < style.length; i++) {
        const prop = style[i];
        if (prop.startsWith("--color-")) {
          tokens.add(prop.slice(8));
        }
      }
    } catch {
    }
    return tokens;
  }
  function buildTailwindThemeBridge(tokens) {
    if (tokens.size === 0)
      return "";
    const decls = Array.from(tokens).map((name) => `  --color-${name}: var(--color-${name});`).join("\n");
    return `@theme {
${decls}
}`;
  }
  var compileFn = null;
  var coreCss = null;
  var tailwindCompiler = null;
  var compilerReadyPromise = null;
  var externalStylesSettled = false;
  var _rebuildingBridge = false;
  var compiledClassesSet = /* @__PURE__ */ new Set();
  var pendingClasses = [];
  var jitDirtyGeneration = 0;
  var jitFlushedGeneration = 0;
  var jitFlushScheduled = false;
  function scheduleJitFlush() {
    if (jitFlushScheduled || !tailwindCompiler)
      return;
    jitFlushScheduled = true;
    queueMicrotask(() => {
      jitFlushScheduled = false;
      flushJitSync();
    });
  }
  function flushJitSync() {
    if (!tailwindCompiler)
      return;
    if (jitDirtyGeneration === jitFlushedGeneration)
      return;
    const targetGen = jitDirtyGeneration;
    try {
      const compiledCSS = tailwindCompiler.build(Array.from(compiledClassesSet));
      if (typeof jitSheet.replaceSync === "function") {
        jitSheet.replaceSync(compiledCSS);
      }
      jitFlushedGeneration = targetGen;
    } catch (err) {
      /* @__PURE__ */ console.debug("[Nexus] Tailwind JIT batch compile error:", err);
    }
    if (jitDirtyGeneration !== jitFlushedGeneration) {
      scheduleJitFlush();
    }
  }
  function _setJitCompilerForTest(compiler) {
    tailwindCompiler = compiler;
    compiledClassesSet.clear();
    pendingClasses.length = 0;
    jitDirtyGeneration = 0;
    jitFlushedGeneration = 0;
    jitFlushScheduled = false;
  }
  function coreLoadStylesheet(id) {
    if (!coreCss)
      return { path: id, base: "/", content: "" };
    if (id === "tailwindcss" || id === "tailwindcss/index.css") {
      return { path: "tailwindcss/index.css", base: "/", content: coreCss.indexCss };
    }
    if (id === "./theme.css" || id === "tailwindcss/theme.css") {
      return { path: "tailwindcss/theme.css", base: "/", content: coreCss.themeCss };
    }
    if (id === "./preflight.css" || id === "tailwindcss/preflight.css") {
      return { path: "tailwindcss/preflight.css", base: "/", content: coreCss.preflightCss };
    }
    if (id === "./utilities.css" || id === "tailwindcss/utilities.css") {
      return { path: "tailwindcss/utilities.css", base: "/", content: coreCss.utilitiesCss };
    }
    return { path: id, base: "/", content: "" };
  }
  async function ensureCompiler() {
    if (compilerReadyPromise)
      return compilerReadyPromise;
    compilerReadyPromise = (async () => {
      const [indexCss, themeCss, preflightCss, utilitiesCss, compilerJs] = await Promise.all([
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/index.css"),
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/theme.css"),
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/preflight.css"),
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/utilities.css"),
        fetchWithCache("https://cdn.jsdelivr.net/npm/tailwindcss@4/+esm")
      ]);
      coreCss = { indexCss, themeCss, preflightCss, utilitiesCss };
      const blob = new Blob([compilerJs], { type: "text/javascript" });
      const blobUrl = URL.createObjectURL(blob);
      const mod = await import(blobUrl);
      URL.revokeObjectURL(blobUrl);
      compileFn = mod.compile;
      if (!compileFn)
        throw new Error("Failed to load Tailwind compile function");
      tailwindCompiler = await compileFn(`@import "tailwindcss";`, {
        base: "/",
        loadStylesheet: coreLoadStylesheet
      });
      const initialBatch = pendingClasses.splice(0);
      for (let i = 0; i < initialBatch.length; i++) {
        const { className, el, runtime } = initialBatch[i];
        stylesheet.adoptClass(className, el, runtime);
      }
      await refreshThemeBridge();
      if (pendingClasses.length > 0) {
        const lateBatch = pendingClasses.splice(0);
        for (let i = 0; i < lateBatch.length; i++) {
          const { className, el, runtime } = lateBatch[i];
          stylesheet.adoptClass(className, el, runtime);
        }
        flushJitSync();
      }
      globalThis.__nexusJitReady = true;
      if (typeof document !== "undefined") {
        document.dispatchEvent(new CustomEvent("ux-jit-ready"));
      }
    })().catch((err) => {
      compilerReadyPromise = null;
      globalThis.__nexusJitReady = true;
      if (typeof document !== "undefined") {
        document.dispatchEvent(new CustomEvent("ux-jit-ready"));
      }
      console.error("[Nexus] Tailwind JIT init failed:", err);
      throw err;
    });
    return compilerReadyPromise;
  }
  async function refreshThemeBridge() {
    if (!tailwindCompiler || !compileFn || !coreCss)
      return;
    if (_rebuildingBridge)
      return;
    _rebuildingBridge = true;
    try {
      const tokens = discoverColorTokens();
      const bridge = buildTailwindThemeBridge(tokens);
      tailwindCompiler = await compileFn(`@import "tailwindcss";
${bridge}`, {
        base: "/",
        loadStylesheet: coreLoadStylesheet
      });
      const targetGen = jitDirtyGeneration;
      const compiledCSS = tailwindCompiler.build(Array.from(compiledClassesSet));
      jitSheet.replaceSync(compiledCSS);
      jitFlushedGeneration = targetGen;
      if (jitDirtyGeneration !== jitFlushedGeneration) {
        scheduleJitFlush();
      }
    } catch (err) {
      console.error("[Nexus] Theme bridge refresh failed:", err);
    } finally {
      _rebuildingBridge = false;
    }
  }
  async function fetchWithCache(url, timeoutMs = 3e3, onUpdate) {
    const result = await cacheEngine.fetchWithCache(url, {
      storage: "local",
      responseType: "text",
      timeoutMs,
      onUpdate: (fresh) => {
        if (typeof fresh === "string" && onUpdate) {
          onUpdate(fresh);
        }
        refreshThemeBridge().catch(() => {
        });
      }
    });
    return typeof result === "string" ? result : String(result);
  }
  var StyleSheetManager = class {
    _adoptedSheets = /* @__PURE__ */ new Map();
    _knownClasses = /* @__PURE__ */ new Set();
    _nextId = 0;
    _preflightEmitted = false;
    _getJitSheet() {
      return jitSheet;
    }
    clearCache() {
      this._knownClasses.clear();
    }
    emitPreflightAndTheme(rootEl) {
      if (typeof document === "undefined")
        return;
      if (this._preflightEmitted)
        return;
      initializeJitEngine();
      if (PACKED_COMPONENTS.length > 0) {
        this.adoptCSSSync(PACKED_COMPONENTS, "nexus-components");
      }
      if (PACKED_KEYFRAMES.length > 0) {
        this.adoptCSSSync(PACKED_KEYFRAMES, "nexus-keyframes");
      }
      this._preflightEmitted = true;
      if (rootEl) {
        this.adoptElementSubtree(rootEl);
      }
    }
    adoptSingleElement(el) {
      if (!el || typeof document === "undefined")
        return;
      if (el.classList) {
        el.classList.forEach((cls) => this.adoptClass(cls, el));
      }
      const dataClass = el.getAttribute("data-class");
      if (dataClass) {
        const matches = dataClass.match(/['"]([^'"]+)['"]/g);
        if (matches) {
          matches.forEach((m) => {
            const raw = m.slice(1, -1);
            raw.split(/\s+/).filter(Boolean).forEach((cls) => {
              this.adoptClass(cls, el);
            });
          });
        }
      }
      if (el.attributes) {
        const attrs = el.attributes;
        const len = attrs.length;
        for (let i = 0; i < len; i++) {
          const attr = attrs[i];
          if (attr.name.startsWith("data-class-")) {
            const cls = attr.name.slice(11);
            if (cls)
              this.adoptClass(cls, el);
          }
        }
      }
      if (el instanceof HTMLTemplateElement && el.content) {
        this.adoptElementSubtree(el.content);
      }
    }
    adoptElementSubtree(rootEl) {
      if (!rootEl || typeof document === "undefined")
        return;
      if ("getAttribute" in rootEl && rootEl.getAttribute) {
        this.adoptSingleElement(rootEl);
      }
      const all = rootEl.querySelectorAll ? rootEl.querySelectorAll("*") : [];
      const len = all.length;
      for (let i = 0; i < len; i++) {
        const el = all[i];
        if (el instanceof Element) {
          this.adoptSingleElement(el);
        }
      }
    }
    isKnownClass(className) {
      return this._knownClasses.has(className);
    }
    adoptClass(className, el, runtime) {
      if (!className || className.trim() === "")
        return;
      if (this._knownClasses.has(className))
        return;
      if (el && el.closest && el.closest("[data-ignore-style]"))
        return;
      const hasSignalMatch = className.match(/^[a-z]+-\$([a-zA-Z_$][\w$]*)$/);
      if (hasSignalMatch && el && runtime) {
        this.adoptSignalBinding(el, hasSignalMatch[1], runtime);
        this._knownClasses.add(className);
        return;
      }
      if (el && !el.ownerDocument?.documentElement?.hasAttribute("data-stylesheet") && !el.closest("[data-stylesheet]")) {
        return;
      }
      if (className.includes("{") || className.includes("}") || className.includes("$") || className.includes("?") || className.includes("<") || className.includes(">") || className.includes("&") || className.includes("=")) {
        return;
      }
      if (!tailwindCompiler) {
        pendingClasses.push({ className, el, runtime });
        ensureCompiler().catch((err) => console.error("[Nexus] JIT init failed:", err));
        return;
      }
      compiledClassesSet.add(className);
      this._knownClasses.add(className);
      jitDirtyGeneration++;
      scheduleJitFlush();
    }
    flushJitSync() {
      flushJitSync();
    }
    adoptSignalBinding(el, signalName, runtime) {
      if (!el.hasAttribute("data-class")) {
        const currentBindings = el._signalBindings || [];
        if (!currentBindings.includes(signalName)) {
          currentBindings.push(signalName);
          el._signalBindings = currentBindings;
          const varName = signalName.replace(/[#.]/g, "-");
          runtime.elementBoundEffect(el, () => {
            const val = runtime.evaluate(el, signalName);
            el.style.setProperty(`--nx-${varName}`, String(val !== void 0 ? val : ""));
          });
        }
      }
    }
    ensureRule(className, cssText) {
      if (this._knownClasses.has(className))
        return;
      const sheet = this._getJitSheet();
      try {
        sheet.insertRule(cssText, sheet.cssRules.length);
        this._knownClasses.add(className);
      } catch {
      }
    }
    collectRules() {
      const sheets = [];
      this._adoptedSheets.forEach((sheet) => {
        const rules2 = [];
        try {
          for (const rule of sheet.cssRules)
            rules2.push(rule.cssText);
        } catch {
        }
        if (rules2.length)
          sheets.push(rules2.join("\n"));
      });
      const rules = [];
      try {
        for (const rule of jitSheet.cssRules)
          rules.push(rule.cssText);
      } catch {
      }
      if (rules.length)
        sheets.push(rules.join("\n"));
      return sheets.join("\n\n");
    }
    adoptCSSSync(cssText, id, root = document) {
      const processedCSS = this.processAtRules(cssText);
      const sheetId = id || `_auto_${this._nextId++}`;
      const existing = this._adoptedSheets.get(sheetId);
      if (existing) {
        existing.replaceSync(processedCSS);
        return () => this.removeSheet(sheetId, root);
      }
      if (typeof CSSStyleSheet === "undefined")
        return () => {
        };
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(processedCSS);
      this._adoptedSheets.set(sheetId, sheet);
      if (root && "adoptedStyleSheets" in root) {
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      }
      return () => this.removeSheet(sheetId, root);
    }
    async adoptCSS(cssText, id, root = document) {
      const processedCSS = this.processAtRules(cssText);
      const sheetId = id || `_auto_${this._nextId++}`;
      const existing = this._adoptedSheets.get(sheetId);
      if (existing) {
        await existing.replace(processedCSS);
        return () => this.removeSheet(sheetId, root);
      }
      if (typeof CSSStyleSheet === "undefined")
        return () => {
        };
      const sheet = new NexusStyleSheet();
      await sheet.replace(processedCSS);
      this._adoptedSheets.set(sheetId, sheet);
      if (root && "adoptedStyleSheets" in root) {
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      }
      return () => this.removeSheet(sheetId, root);
    }
    async adoptRawCSS(cssText, id, root = document) {
      const sheetId = id || `_auto_${this._nextId++}`;
      const existing = this._adoptedSheets.get(sheetId);
      if (existing) {
        await existing.replace(cssText);
        return () => this.removeSheet(sheetId, root);
      }
      if (typeof CSSStyleSheet === "undefined")
        return () => {
        };
      const sheet = new NexusStyleSheet();
      await sheet.replace(cssText);
      this._adoptedSheets.set(sheetId, sheet);
      if (root && "adoptedStyleSheets" in root) {
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      }
      return () => this.removeSheet(sheetId, root);
    }
    processAtRules(css) {
      return css;
    }
    removeSheet(id, root = document) {
      const sheet = this._adoptedSheets.get(id);
      if (!sheet)
        return;
      if (root && "adoptedStyleSheets" in root) {
        root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
      }
      this._adoptedSheets.delete(id);
    }
    dispose() {
      this._adoptedSheets.forEach((_sheet, id) => this.removeSheet(id));
      this._adoptedSheets.clear();
      this._knownClasses.clear();
      this._nextId = 0;
    }
  };
  var stylesheet = new StyleSheetManager();
  var _isJitEngineBooted = false;
  function initializeJitEngine() {
    if (_isJitEngineBooted)
      return;
    _isJitEngineBooted = true;
    ensureCompiler().catch((err) => console.error("[Nexus] JIT init failed:", err));
  }
  function markExternalStylesSettled() {
    externalStylesSettled = true;
    if (compilerReadyPromise) {
      refreshThemeBridge().catch((err) => console.error("[Nexus] bridge refresh failed:", err));
    }
  }
  var stylesheetModule = {
    name: "stylesheet",
    attribute: "stylesheet",
    onRegister(runtime) {
      runtime._styleAdopter = (el) => {
        if (el.classList && el.classList.length > 0) {
          el.classList.forEach((cls) => stylesheet.adoptClass(cls, el, runtime));
        }
      };
      if (typeof document !== "undefined" && !document.querySelector("style[data-nexus-tailwind-bridge]") && document.querySelector('script[src*="tailwindcss/browser"]')) {
        const tokens = discoverColorTokens();
        const bridge = buildTailwindThemeBridge(tokens);
        if (bridge) {
          const bridgeStyle = document.createElement("style");
          bridgeStyle.setAttribute("type", "text/tailwindcss");
          bridgeStyle.setAttribute("data-nexus-tailwind-bridge", "");
          bridgeStyle.textContent = bridge;
          document.head.appendChild(bridgeStyle);
        }
      }
    },
    handle(el, expression, _runtime) {
      const cleanupFns5 = [];
      if (expression && expression.trim()) {
        const css = expression.trim();
        cleanupFns5.push(stylesheet.adoptCSSSync(css, void 0, document));
      }
      const root = el.getRootNode();
      if (root && "adoptedStyleSheets" in root) {
        const sheetsList = Array.from(root.adoptedStyleSheets);
        if (!sheetsList.includes(jitSheet)) {
          root.adoptedStyleSheets = [...sheetsList, jitSheet];
        }
      }
      stylesheet.emitPreflightAndTheme(el);
      return () => cleanupFns5.forEach((fn) => fn());
    }
  };
  var stylesheet_default = stylesheetModule;

  // ux/src/engine/utils/hash.ts
  init_consts();
  var Hash = class {
    #value = 0;
    #prefix;
    constructor(prefix = STATE) {
      this.#prefix = prefix;
    }
    /**
     * Incorporates a value into the hash.
     */
    with(x) {
      if (typeof x === "string") {
        const len = x.length;
        for (let i = 0; i < len; i++) {
          this.with(x.charCodeAt(i));
        }
      } else if (typeof x === "boolean") {
        this.with(1 << (x ? 7 : 3));
      } else {
        this.#value = this.#value * 33 ^ x;
      }
      return this;
    }
    get value() {
      return this.#value;
    }
    /**
     * Returns the hash as a base36 string prefixed with the state key.
     */
    get string() {
      return this.#prefix + Math.abs(this.#value).toString(36);
    }
  };
  function elUniqId(el) {
    if (el.id)
      return el.id;
    const key = el.getAttribute("data-ux-id") || el.getAttribute("data-id");
    if (key) {
      const hash2 = new Hash();
      hash2.with(el.tagName).with(key);
      return hash2.string;
    }
    const hash = new Hash();
    let currentEl = el;
    while (currentEl) {
      hash.with(currentEl.tagName || "");
      if (currentEl.id) {
        hash.with(currentEl.id);
        break;
      }
      const p = currentEl?.parentNode || null;
      if (p && (p instanceof Element || p instanceof DocumentFragment || typeof ShadowRoot !== "undefined" && p instanceof ShadowRoot)) {
        const children = p.children || [];
        if (children.length > 0) {
          hash.with(Array.from(children).indexOf(currentEl));
        }
      }
      currentEl = p instanceof Element ? p : typeof ShadowRoot !== "undefined" && p instanceof ShadowRoot ? p.host : p instanceof DocumentFragment ? null : null;
      if (p instanceof DocumentFragment && !currentEl) {
      }
    }
    return hash.string;
  }
  function attrHash(key, val) {
    return new Hash().with(key).with(val).value;
  }
  function hashString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return String(hash);
  }

  // ux/src/engine/reconciler.ts
  function teardownSubtree(root, includeRoot = true) {
    if (!(root instanceof Element))
      return;
    const children = root.children;
    for (let i = 0; i < children.length; i++) {
      teardownSubtree(children[i], true);
    }
    if (!includeRoot)
      return;
    const enhanced = root;
    const cleanups = enhanced[CLEANUP_FUNCTIONS_KEY];
    if (cleanups) {
      cleanups.forEach((cleanup) => {
        try {
          cleanup();
        } catch {
        }
      });
      cleanups.clear();
      delete enhanced[CLEANUP_FUNCTIONS_KEY];
    }
    delete enhanced[LOCAL_SCOPES_KEY];
    delete enhanced[DATA_STACK_KEY];
    delete enhanced[COMPONENT_CONTEXT_KEY];
    delete enhanced[MARKER_KEY];
    delete enhanced.__component_init;
    if (root.hasAttribute("data-nx-cmp-done")) {
      root.removeAttribute("data-nx-cmp-done");
    }
    advanceEvalFrame();
  }
  var noOp = () => true;
  var defaults = {
    morphStyle: "innerHTML",
    ignoreActiveValue: true,
    // Never clobber what the user is currently typing
    callbacks: {
      beforeNodeAdded: noOp,
      afterNodeAdded: noOp,
      beforeNodeMorphed: (from, to) => {
        if (from instanceof Element && from.hasAttribute(DATA_PRESERVE_ATTR)) {
          return false;
        }
        if (from instanceof HTMLInputElement || from instanceof HTMLTextAreaElement || from instanceof HTMLSelectElement) {
          if (from === document.activeElement) {
            if (to instanceof HTMLInputElement || to instanceof HTMLTextAreaElement || to instanceof HTMLSelectElement) {
              to.value = from.value;
              if (from instanceof HTMLInputElement || from instanceof HTMLTextAreaElement) {
                to.selectionStart = from.selectionStart;
                to.selectionEnd = from.selectionEnd;
              }
            }
          }
        }
        if (from instanceof HTMLElement && to instanceof HTMLElement) {
          if (from.style.viewTransitionName) {
            to.style.viewTransitionName = from.style.viewTransitionName;
          }
          if ("_ux_key" in from) {
            to._ux_key = from._ux_key;
          }
          if ("_nexus_key" in from) {
            to._nexus_key = from._nexus_key;
          }
        }
        if (from instanceof Element) {
          const enhancedFrom = from;
          if (enhancedFrom[CLEANUP_FUNCTIONS_KEY]) {
            enhancedFrom[CLEANUP_FUNCTIONS_KEY].forEach((cleanup) => cleanup());
            enhancedFrom[CLEANUP_FUNCTIONS_KEY].clear();
          }
          delete enhancedFrom[MARKER_KEY];
          delete enhancedFrom.__component_init;
          if (from.hasAttribute("data-nx-cmp-done")) {
            from.removeAttribute("data-nx-cmp-done");
          }
          advanceEvalFrame();
        }
        return true;
      },
      afterNodeMorphed: noOp,
      beforeNodeRemoved: (node) => {
        teardownSubtree(node, true);
        return true;
      },
      afterNodeRemoved: noOp,
      beforeAttributeUpdated: noOp
    }
  };
  function runCallback(config, name, ...args) {
    if (config.callbacks && typeof config.callbacks[name] === "function") {
      return config.callbacks[name](...args);
    }
    return true;
  }
  function parseHTML(html) {
    if (html.includes("<html") || html.includes("<body")) {
      const parser = new DOMParser();
      return parser.parseFromString(html, "text/html").documentElement;
    }
    const template = document.createElement("template");
    template.innerHTML = html.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "");
    return template.content;
  }
  function getHeadElementKey(node) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node;
      if (el.tagName === "LINK") {
        return `link:${el.getAttribute("href") || ""}:${el.getAttribute("rel") || ""}`;
      }
      if (el.tagName === "STYLE") {
        return `style:${hashString(el.textContent || "")}`;
      }
      if (el.tagName === "SCRIPT") {
        return `script:${el.getAttribute("src") || ""}:${hashString(el.textContent || "")}`;
      }
      if (el.tagName === "TITLE") {
        return "title";
      }
    }
    return null;
  }
  function morphHead(fromHead, toHead, config) {
    const toTitle = toHead.querySelector("title");
    if (toTitle) {
      document.title = toTitle.textContent || "";
    }
    const fromChildren = Array.from(fromHead.childNodes);
    const toChildren = Array.from(toHead.childNodes);
    const fromMap = /* @__PURE__ */ new Map();
    fromChildren.forEach((child) => {
      const key = getHeadElementKey(child);
      if (key)
        fromMap.set(key, child);
    });
    toChildren.forEach((toChild) => {
      const key = getHeadElementKey(toChild);
      if (!key)
        return;
      if (fromMap.has(key)) {
        const fromChild = fromMap.get(key);
        fromMap.delete(key);
        if (fromChild.nodeType === Node.ELEMENT_NODE && toChild.nodeType === Node.ELEMENT_NODE) {
          if (fromChild.textContent !== toChild.textContent) {
            fromChild.textContent = toChild.textContent;
          }
        }
      } else {
        const newNode = toChild.cloneNode(true);
        if (newNode instanceof HTMLScriptElement) {
          const activeScript = document.createElement("script");
          Array.from(newNode.attributes).forEach((attr) => activeScript.setAttribute(attr.name, attr.value));
          activeScript.textContent = newNode.textContent;
          fromHead.appendChild(activeScript);
        } else {
          fromHead.appendChild(newNode);
        }
      }
    });
    fromMap.forEach((node) => {
      if (node instanceof HTMLLinkElement || node instanceof HTMLStyleElement) {
        node.parentNode?.removeChild(node);
      }
    });
  }
  function morphScript(fromScript, toScript) {
    if (fromScript.textContent === toScript.textContent && fromScript.getAttribute("src") === toScript.getAttribute("src")) {
      return;
    }
    const activeScript = document.createElement("script");
    Array.from(toScript.attributes).forEach((attr) => activeScript.setAttribute(attr.name, attr.value));
    activeScript.textContent = toScript.textContent;
    fromScript.parentNode?.replaceChild(activeScript, fromScript);
  }
  function getElementKey(node) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node;
      const internalKey = el._ux_key ?? el._nexus_key;
      if (internalKey !== void 0 && internalKey !== null && internalKey !== "") {
        return String(internalKey);
      }
      return el.getAttribute("data-key") || el.id || null;
    }
    return null;
  }
  function removeNode(node, config) {
    if (runCallback(config, "beforeNodeRemoved", node) === false)
      return;
    node.parentNode?.removeChild(node);
    runCallback(config, "afterNodeRemoved", node);
  }
  function morphChildren(fromParent, toParent, config) {
    const fromChildren = Array.from(fromParent.childNodes);
    const toChildren = Array.from(toParent.childNodes);
    const fromKeyMap = /* @__PURE__ */ new Map();
    const fromNoKeyList = [];
    fromChildren.forEach((child) => {
      const key = getElementKey(child);
      if (key) {
        fromKeyMap.set(key, child);
      } else {
        fromNoKeyList.push(child);
      }
    });
    let currentFromChild = fromParent.firstChild;
    toChildren.forEach((toChild) => {
      const isIframe = toChild instanceof HTMLIFrameElement;
      const key = getElementKey(toChild);
      let matchedFromChild = null;
      if (key) {
        matchedFromChild = fromKeyMap.get(key) || null;
        if (matchedFromChild) {
          fromKeyMap.delete(key);
        }
      } else {
        const matchIdx = fromNoKeyList.findIndex(
          (node) => node.nodeType === toChild.nodeType && (node.nodeType !== Node.ELEMENT_NODE || node.tagName === toChild.tagName)
        );
        if (matchIdx !== -1) {
          matchedFromChild = fromNoKeyList.splice(matchIdx, 1)[0];
        }
      }
      if (matchedFromChild) {
        if (isIframe && matchedFromChild instanceof HTMLIFrameElement) {
          const fromEl = matchedFromChild;
          const toEl = toChild;
          Array.from(fromEl.attributes).forEach((attr) => {
            if (!toEl.hasAttribute(attr.name))
              fromEl.removeAttribute(attr.name);
          });
          Array.from(toEl.attributes).forEach((attr) => {
            if (attr.name === "src" && fromEl.getAttribute("src") === attr.value)
              return;
            fromEl.setAttribute(attr.name, attr.value);
          });
        } else {
          if (matchedFromChild !== currentFromChild) {
            if (typeof fromParent.moveBefore === "function" && matchedFromChild.parentNode === fromParent) {
              fromParent.moveBefore(matchedFromChild, currentFromChild);
            } else {
              fromParent.insertBefore(matchedFromChild, currentFromChild);
            }
          } else {
            currentFromChild = currentFromChild.nextSibling;
          }
          morphNodes(matchedFromChild, toChild, config);
        }
      } else {
        const newNode = toChild.cloneNode(true);
        if (runCallback(config, "beforeNodeAdded", newNode) !== false) {
          fromParent.insertBefore(newNode, currentFromChild);
          runCallback(config, "afterNodeAdded", newNode);
          if (newNode instanceof HTMLElement) {
            const scripts = newNode.querySelectorAll("script");
            scripts.forEach((script) => {
              if (script.closest("[data-ignore], [data-markdown], pre, code"))
                return;
              const activeScript = document.createElement("script");
              Array.from(script.attributes).forEach((attr) => activeScript.setAttribute(attr.name, attr.value));
              activeScript.textContent = script.textContent;
              script.parentNode?.replaceChild(activeScript, script);
            });
          }
        }
      }
    });
    fromKeyMap.forEach((node) => {
      removeNode(node, config);
    });
    fromNoKeyList.forEach((node) => {
      removeNode(node, config);
    });
  }
  function morphNodes(from, to, config) {
    if (runCallback(config, "beforeNodeMorphed", from, to) === false) {
      return;
    }
    if (from instanceof HTMLHeadElement && to instanceof HTMLHeadElement) {
      morphHead(from, to, config);
      return;
    }
    if (from instanceof HTMLScriptElement && to instanceof HTMLScriptElement) {
      morphScript(from, to);
      return;
    }
    if (from.nodeType !== to.nodeType) {
      teardownSubtree(from, true);
      from.parentElement?.replaceChild(to.cloneNode(true), from);
      return;
    }
    if (from.nodeType === Node.TEXT_NODE || from.nodeType === Node.COMMENT_NODE) {
      if (from.nodeValue !== to.nodeValue) {
        from.nodeValue = to.nodeValue;
      }
      return;
    }
    if (from.nodeType !== Node.ELEMENT_NODE)
      return;
    const fromEl = from;
    const toEl = to;
    if (fromEl.tagName !== toEl.tagName) {
      teardownSubtree(fromEl, true);
      fromEl.parentElement?.replaceChild(toEl.cloneNode(true), fromEl);
      return;
    }
    const fromAttrs = fromEl.attributes;
    const toAttrs = toEl.attributes;
    for (let i = fromAttrs.length - 1; i >= 0; i--) {
      const attr = fromAttrs[i];
      if (!toEl.hasAttribute(attr.name)) {
        fromEl.removeAttribute(attr.name);
      }
    }
    for (let i = 0; i < toAttrs.length; i++) {
      const attr = toAttrs[i];
      if (fromEl.getAttribute(attr.name) !== attr.value) {
        fromEl.setAttribute(attr.name, attr.value);
      }
    }
    if (fromEl instanceof HTMLInputElement && toEl instanceof HTMLInputElement) {
      if (fromEl.type === "checkbox" || fromEl.type === "radio") {
        fromEl.checked = toEl.checked;
      } else if (fromEl.type !== "file") {
        if (fromEl !== document.activeElement || !config.ignoreActiveValue) {
          fromEl.value = toEl.value;
        }
      }
    } else if (fromEl instanceof HTMLTextAreaElement && toEl instanceof HTMLTextAreaElement) {
      if (fromEl !== document.activeElement || !config.ignoreActiveValue) {
        fromEl.value = toEl.value;
      }
    } else if (fromEl instanceof HTMLSelectElement && toEl instanceof HTMLSelectElement) {
      fromEl.value = toEl.value;
    }
    morphChildren(fromEl, toEl, config);
    runCallback(config, "afterNodeMorphed", fromEl, toEl);
  }
  function morphDOM(from, to, options = {}) {
    const config = { ...defaults, ...options };
    let toNode;
    if (typeof to === "string") {
      toNode = parseHTML(to);
    } else {
      toNode = to;
    }
    if (from === document.documentElement || from.tagName === "HTML") {
      const fromHTML = from;
      const toHTML = toNode;
      const fromHead = fromHTML.querySelector("head");
      const toHead = toHTML.querySelector("head");
      if (fromHead && toHead) {
        morphHead(fromHead, toHead, config);
      }
      const fromBody = fromHTML.querySelector("body");
      const toBody = toHTML.querySelector("body");
      if (fromBody && toBody) {
        morphNodes(fromBody, toBody, config);
      }
      const fromAttrs = fromHTML.attributes;
      const toAttrs = toHTML.attributes;
      for (let i = fromAttrs.length - 1; i >= 0; i--) {
        const attr = fromAttrs[i];
        if (!toHTML.hasAttribute(attr.name))
          fromHTML.removeAttribute(attr.name);
      }
      for (let i = 0; i < toAttrs.length; i++) {
        const attr = toAttrs[i];
        fromHTML.setAttribute(attr.name, attr.value);
      }
    } else {
      if (config.morphStyle === "innerHTML") {
        const toParent = toNode.nodeType === Node.DOCUMENT_FRAGMENT_NODE || toNode.nodeType === Node.ELEMENT_NODE ? toNode : parseHTML(`<div>${to}</div>`);
        morphChildren(from, toParent, config);
      } else {
        const targetNode = toNode.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? toNode.firstChild || toNode : toNode;
        morphNodes(from, targetNode, config);
        if (toNode.nodeType === Node.DOCUMENT_FRAGMENT_NODE && toNode.childNodes.length > 1) {
          let sibling = from.nextSibling;
          const parent = from.parentNode;
          if (parent) {
            Array.from(toNode.childNodes).slice(1).forEach((node) => {
              parent.insertBefore(node.cloneNode(true), sibling);
            });
          }
        }
      }
    }
    from.dispatchEvent(new CustomEvent("ux:dom-morphed", { bubbles: true }));
  }
  var nexusClassMap = /* @__PURE__ */ new WeakMap();
  function reconcileClass(el, value) {
    const currentAdded = nexusClassMap.get(el) || /* @__PURE__ */ new Set();
    const toAdd = /* @__PURE__ */ new Set();
    const process = (val) => {
      if (!val)
        return;
      if (typeof val === "string") {
        val.split(/\s+/).filter(Boolean).forEach((c) => toAdd.add(c));
      } else if (Array.isArray(val)) {
        val.forEach(process);
      } else if (typeof val === "object") {
        Object.entries(val).forEach(([cls, cond]) => {
          let isMatch = false;
          if (typeof cond === "object" && cond !== null) {
            isMatch = Object.values(cond).every((v) => !!v);
          } else {
            isMatch = !!cond;
          }
          if (isMatch)
            cls.split(/\s+/).filter(Boolean).forEach((c) => toAdd.add(c));
        });
      }
    };
    process(value);
    currentAdded.forEach((cls) => {
      if (!toAdd.has(cls)) {
        el.classList.remove(cls);
        currentAdded.delete(cls);
      }
    });
    toAdd.forEach((cls) => {
      if (!el.classList.contains(cls)) {
        stylesheet.adoptClass(cls, el);
        el.classList.add(cls);
      }
      currentAdded.add(cls);
    });
    if (currentAdded.size > 0)
      nexusClassMap.set(el, currentAdded);
  }
  var nexusStyleMap = /* @__PURE__ */ new WeakMap();
  function reconcileStyle(el, value) {
    const currentAdded = nexusStyleMap.get(el) || /* @__PURE__ */ new Set();
    let styleObj = {};
    if (!value) {
      styleObj = {};
    } else if (typeof value === "string") {
      value.split(";").forEach((pair) => {
        const colonIdx = pair.indexOf(":");
        if (colonIdx !== -1) {
          const prop = pair.slice(0, colonIdx).trim();
          const val = pair.slice(colonIdx + 1).trim();
          if (prop && val)
            styleObj[prop] = val;
        }
      });
    } else if (typeof value === "object") {
      styleObj = value;
    } else {
      styleObj = {};
    }
    Object.entries(styleObj).forEach(([prop, val]) => {
      const cssProp = prop.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
      if (val !== null && val !== void 0 && val !== false) {
        el.style.setProperty(cssProp, String(val));
        currentAdded.add(cssProp);
      } else {
        el.style.removeProperty(cssProp);
        currentAdded.delete(cssProp);
      }
    });
    currentAdded.forEach((prop) => {
      if (!(prop in styleObj) && !(prop.replace(/-([a-z])/g, (_m, c) => c.toUpperCase()) in styleObj)) {
        el.style.removeProperty(prop);
        currentAdded.delete(prop);
      }
    });
    if (currentAdded.size > 0) {
      nexusStyleMap.set(el, currentAdded);
    } else {
      nexusStyleMap.delete(el);
    }
  }
  function deepEqual(a, b) {
    if (a === b)
      return true;
    if (typeof a !== "object" || a === null || typeof b !== "object" || b === null)
      return false;
    if (Array.isArray(a)) {
      if (!Array.isArray(b) || a.length !== b.length)
        return false;
      for (let i = 0; i < a.length; i++) {
        if (!deepEqual(a[i], b[i]))
          return false;
      }
      return true;
    }
    if (Array.isArray(b))
      return false;
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length)
      return false;
    for (let i = 0; i < keysA.length; i++) {
      const key = keysA[i];
      if (!Object.prototype.hasOwnProperty.call(b, key) || !deepEqual(a[key], b[key])) {
        return false;
      }
    }
    return true;
  }

  // ux/src/engine/fetch.ts
  init_debug();
  init_consts();
  var fetchCache = /* @__PURE__ */ new Map();
  var fetchUtilities = {
    request: (url, options, el) => {
      const isGetOrHead = !options.method || options.method.toUpperCase() === "GET" || options.method.toUpperCase() === "HEAD";
      if (isGetOrHead) {
        return cacheEngine.fetchWithCache(url, {
          storage: "session",
          responseType: options.responseType || "text",
          onUpdate: (freshData) => {
            el.dispatchEvent(new CustomEvent(`${CUSTOM_EVENT_PREFIX}fetch-success`, {
              bubbles: true,
              cancelable: false,
              detail: { url, options, data: freshData }
            }));
          }
        });
      }
      const cacheKey = `${url}:${options.method || "POST"}:${options.responseType || "text"}`;
      if (!options.body && fetchCache.has(cacheKey)) {
        return fetchCache.get(cacheKey);
      }
      const promise = (async () => {
        let controller;
        try {
          controller = new AbortController();
          const signal = controller.signal;
          const fetchOptions = {
            ...options,
            signal
          };
          const response = await fetch(url, fetchOptions);
          if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
          }
          let data;
          switch (options.responseType) {
            case "json":
              data = await response.json();
              break;
            case "blob":
              data = await response.blob();
              break;
            case "arrayBuffer":
              data = await response.arrayBuffer();
              break;
            case "formData":
              data = await response.formData();
              break;
            case "text":
            default:
              data = await response.text();
              break;
          }
          el.dispatchEvent(new CustomEvent(`${CUSTOM_EVENT_PREFIX}fetch-success`, {
            bubbles: true,
            cancelable: false,
            detail: { url, options, data, response }
          }));
          return data;
        } catch (e) {
          if (e instanceof DOMException && e.name === "AbortError") {
            if (document.documentElement.hasAttribute("data-debug")) {
              console.warn(`Fetch request to ${url} was aborted.`);
            }
          } else {
            reportError(new Error(`Failed to fetch from ${url}: ${errMsg(e)}`), el);
          }
          el.dispatchEvent(new CustomEvent(`${CUSTOM_EVENT_PREFIX}fetch-error`, {
            bubbles: true,
            cancelable: false,
            detail: { url, options, error: e }
          }));
          throw e;
        }
      })();
      if (!options.body) {
        fetchCache.set(cacheKey, promise);
        promise.finally(() => {
          fetchCache.delete(cacheKey);
        });
      }
      return promise;
    },
    /**
     * Creates a deeply reactive Suspense proxy that throws its pending Promise when accessed.
     * This allows UX to gracefully pause elementBoundEffect until the fetch completes.
     */
    createSuspenseProxy: (promise) => {
      let isResolved = false;
      let isRejected = false;
      let parsedResult = void 0;
      let error;
      promise.then(
        (res) => {
          isResolved = true;
          if (typeof res === "string") {
            try {
              parsedResult = JSON.parse(res);
            } catch {
              parsedResult = res;
            }
          } else {
            parsedResult = res;
          }
          if (parsedResult && typeof parsedResult === "object") {
            const obj = parsedResult;
            const envelopes = ["data", "results", "items", "value", "_embedded", "entries"];
            for (const envelope of envelopes) {
              if (obj[envelope] !== void 0) {
                parsedResult = obj[envelope];
                break;
              }
            }
          }
        },
        (err) => {
          isRejected = true;
          error = err;
        }
      );
      return new Proxy(promise, {
        get(target, prop) {
          if (prop === "then")
            return target.then.bind(target);
          if (prop === "catch")
            return target.catch.bind(target);
          if (prop === "finally")
            return target.finally.bind(target);
          if (prop === "__v_isRef" || prop === "__v_isReactive")
            return false;
          if (isRejected)
            throw error;
          if (!isResolved)
            throw promise;
          if (parsedResult === void 0 || parsedResult === null)
            return void 0;
          const val = typeof parsedResult === "object" ? parsedResult[prop] : void 0;
          return typeof val === "function" ? val.bind(parsedResult) : val;
        }
      });
    }
  };
  var fetchModule = {
    name: "fetch",
    install: (context) => {
      context.fetch = fetchUtilities;
    }
  };

  // ux/src/engine/evaluator.ts
  init_debug();
  registerScopeProvider("__global", (_, runtime) => runtime.globalSignals());
  var currentEvalDepth = 0;
  var MAX_EVAL_DEPTH = 50;
  function evaluate(el, expression, runtime, extras) {
    if (typeof expression !== "string" || !expression || expression.trim() === "")
      return {};
    const func = compileExpression(expression, el);
    const scope = getElementScope(el, runtime);
    return executeCompiledExpression(func, el, expression, scope, runtime, extras);
  }
  function replaceScopeRules(expr) {
    if (!expr.includes("@"))
      return expr;
    let out = "";
    let i = 0;
    let inQuote = null;
    let escape = false;
    while (i < expr.length) {
      const ch = expr[i];
      if (escape) {
        out += ch;
        escape = false;
        i++;
        continue;
      }
      if (inQuote) {
        out += ch;
        if (ch === "\\")
          escape = true;
        else if (ch === inQuote)
          inQuote = null;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        inQuote = ch;
        out += ch;
        i++;
        continue;
      }
      if (ch === "@") {
        const rest = expr.slice(i);
        const header = /^@(\w+)\s*\(/.exec(rest);
        if (header) {
          const name = header[1];
          let j = i + header[0].length;
          let parenDepth = 1;
          let q = null;
          let esc = false;
          while (j < expr.length && parenDepth > 0) {
            const c = expr[j];
            if (esc) {
              esc = false;
              j++;
              continue;
            }
            if (q) {
              if (c === "\\")
                esc = true;
              else if (c === q)
                q = null;
              j++;
              continue;
            }
            if (c === "'" || c === '"' || c === "`")
              q = c;
            else if (c === "(")
              parenDepth++;
            else if (c === ")")
              parenDepth--;
            j++;
          }
          if (parenDepth === 0) {
            const rawArg = expr.slice(i + header[0].length, j - 1);
            let k = j;
            while (k < expr.length && /\s/.test(expr[k]))
              k++;
            if (expr[k] === "{") {
              k++;
              const bodyStart = k;
              let braceDepth = 1;
              let bq = null;
              let besc = false;
              while (k < expr.length && braceDepth > 0) {
                const c = expr[k];
                if (besc) {
                  besc = false;
                  k++;
                  continue;
                }
                if (bq) {
                  if (c === "\\")
                    besc = true;
                  else if (c === bq)
                    bq = null;
                  k++;
                  continue;
                }
                if (c === "'" || c === '"' || c === "`")
                  bq = c;
                else if (c === "{")
                  braceDepth++;
                else if (c === "}")
                  braceDepth--;
                k++;
              }
              if (braceDepth === 0) {
                let safeArg = rawArg.trim();
                if (safeArg.startsWith("'") && safeArg.endsWith("'") || safeArg.startsWith('"') && safeArg.endsWith('"')) {
                  safeArg = safeArg.slice(1, -1);
                }
                safeArg = safeArg.replace(/`/g, "\\`");
                const innerBody = replaceScopeRules(expr.slice(bodyStart, k - 1).trim());
                out += `_scopes.${name}(\`${safeArg}\`, () => { return ${innerBody} })`;
                i = k;
                continue;
              }
            }
          }
        }
      }
      out += ch;
      i++;
    }
    return out;
  }
  function replaceGlobalShorthand(expr) {
    if (!expr.includes("#"))
      return expr;
    let out = "";
    let i = 0;
    let inQuote = null;
    let escape = false;
    const templateBraceDepths = [];
    let braceDepth = 0;
    while (i < expr.length) {
      const ch = expr[i];
      if (escape) {
        out += ch;
        escape = false;
        i++;
        continue;
      }
      if (inQuote) {
        out += ch;
        if (ch === "\\") {
          escape = true;
        } else if (inQuote === "`" && ch === "$" && expr[i + 1] === "{") {
          out += "{";
          i += 2;
          templateBraceDepths.push(braceDepth);
          braceDepth++;
          inQuote = null;
          continue;
        } else if (ch === inQuote) {
          inQuote = null;
        }
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") {
        inQuote = ch;
        out += ch;
        i++;
        continue;
      }
      if (ch === "{") {
        braceDepth++;
        out += ch;
        i++;
        continue;
      }
      if (ch === "}") {
        braceDepth--;
        out += ch;
        if (templateBraceDepths.length > 0 && templateBraceDepths[templateBraceDepths.length - 1] === braceDepth) {
          templateBraceDepths.pop();
          inQuote = "`";
        }
        i++;
        continue;
      }
      if (ch === "#") {
        const prev = i > 0 ? expr[i - 1] : "";
        if (!prev || !/[a-zA-Z0-9_$]/.test(prev)) {
          const match = /^#([a-zA-Z_$][\w$]*)/.exec(expr.slice(i));
          if (match) {
            out += `__global.${match[1]}`;
            i += match[0].length;
            continue;
          }
        }
      }
      out += ch;
      i++;
    }
    return out;
  }
  function preProcessExpression(expression) {
    let processed = expression;
    if (processed.includes("@")) {
      processed = replaceScopeRules(processed);
    }
    if (processed.includes("#")) {
      processed = replaceGlobalShorthand(processed);
    }
    return processed;
  }
  function checkBalanced(expr) {
    const stack = [];
    const pairs = { "{": "}", "[": "]", "(": ")" };
    let inString = null;
    let escape = false;
    for (let i = 0; i < expr.length; i++) {
      const char = expr[i];
      if (escape) {
        escape = false;
        continue;
      }
      if (char === "\\") {
        escape = true;
        continue;
      }
      if (inString) {
        if (char === inString)
          inString = null;
        continue;
      }
      if (char === '"' || char === "'" || char === "`") {
        inString = char;
        continue;
      }
      if (pairs[char]) {
        stack.push({ char, pos: i });
      } else if (char === "}" || char === "]" || char === ")") {
        const last = stack.pop();
        if (!last || pairs[last.char] !== char) {
          return { type: "bracket", expected: last ? pairs[last.char] : "none", position: i };
        }
      }
    }
    if (inString) {
      return { type: "quote", expected: inString, position: expr.length };
    }
    if (stack.length > 0) {
      const last = stack[stack.length - 1];
      return { type: "bracket", expected: pairs[last.char], position: last.pos };
    }
    return null;
  }
  function validateExpression(expression, el) {
    const trimmed = expression.trim();
    let attrName = "";
    if (typeof Element !== "undefined" && el instanceof Element) {
      for (const attr of Array.from(el.attributes)) {
        if (attr.value === expression) {
          attrName = attr.name;
          break;
        }
      }
    }
    if (attrName === "data-for") {
      if (!trimmed.includes(" in ")) {
        return {
          severity: "error",
          message: `Invalid data-for syntax: "${trimmed}". Expected "item in items".`,
          suggestion: trimmed.includes(" of ") ? `Replace 'of' with 'in': "${trimmed.replace(" of ", " in ")}"` : `Use pattern: "(item, index) in list"`,
          element: el,
          expression: trimmed
        };
      }
    }
    const balanced = checkBalanced(trimmed);
    if (balanced) {
      return {
        severity: "error",
        message: `Unbalanced ${balanced.type} in expression: "${trimmed.substring(0, 60)}..."`,
        suggestion: `Check for missing closing '${balanced.expected}' near position ${balanced.position}`,
        element: el,
        expression: trimmed
      };
    }
    return null;
  }
  var MAX_COMPILED_CACHE_SIZE = 2048;
  var compiledExpressionCache = /* @__PURE__ */ new Map();
  var LRU_REFRESH_THRESHOLD = Math.floor(MAX_COMPILED_CACHE_SIZE * 0.75);
  function compileExpression(expression, el) {
    let func = compiledExpressionCache.get(expression);
    if (func) {
      if (compiledExpressionCache.size > LRU_REFRESH_THRESHOLD) {
        compiledExpressionCache.delete(expression);
        compiledExpressionCache.set(expression, func);
      }
      return func;
    }
    const processedExpression = preProcessExpression(expression);
    const diagnostic = validateExpression(expression, el);
    if (diagnostic) {
      syntaxError(
        diagnostic.element ? diagnostic.element.tagName.toLowerCase() : "unknown",
        expression,
        `${diagnostic.message}
\u{1F4A1} Suggestion: ${diagnostic.suggestion}`,
        el instanceof HTMLElement ? el : void 0
      );
    }
    try {
      func = new Function("scope", `with (scope) { return (${processedExpression}) }`);
    } catch (e) {
      if (e instanceof SyntaxError) {
        try {
          func = new Function("scope", `with (scope) { ${processedExpression} }`);
        } catch (e2) {
          if (e2 instanceof SyntaxError) {
            syntaxError("eval", expression, e2.message, el instanceof HTMLElement ? el : void 0);
          }
          throw e2;
        }
      } else {
        throw e;
      }
    }
    if (compiledExpressionCache.size >= MAX_COMPILED_CACHE_SIZE) {
      const oldestKey = compiledExpressionCache.keys().next().value;
      if (oldestKey !== void 0) {
        compiledExpressionCache.delete(oldestKey);
      }
    }
    compiledExpressionCache.set(expression, func);
    return func;
  }
  function executeCompiledExpression(func, el, expression, scope, runtime, callExtras) {
    if (currentEvalDepth > MAX_EVAL_DEPTH) {
      console.warn(`[Nexus Loop Guard] Stopped runaway evaluation at depth ${currentEvalDepth} for expression: "${expression}"`);
      return void 0;
    }
    currentEvalDepth++;
    try {
      const currentScope = callExtras && hasOwnKeys(callExtras) ? Object.assign(Object.create(scope), callExtras) : scope;
      const result = func.call(el, currentScope);
      if (typeof result === "function") {
        return result.call(el, currentScope);
      }
      return result;
    } catch (e) {
      if (e instanceof Promise)
        throw e;
      if (e instanceof TypeError && e.message.includes("Cannot read properties of") || e instanceof ReferenceError) {
        if (runtime.isDevMode) {
          try {
            getSelfHealAgent().reportResolutionFailure("expression", expression, {
              error: e.message,
              node: el
            });
          } catch (_err) {
          }
        }
        return void 0;
      } else {
        console.error(`[Evaluator Error] Expression "${expression}" failed:`, e);
        evaluationError(expression, toError(e), el);
        return void 0;
      }
    } finally {
      currentEvalDepth--;
    }
  }
  function hasOwnKeys(obj) {
    for (const _ in obj)
      return true;
    return false;
  }

  // ux/src/engine/attributeParser.ts
  init_consts();
  var parsedAttributeStructureCache = /* @__PURE__ */ new Map();
  function parseAttribute(name, _runtime, element) {
    const cached = parsedAttributeStructureCache.get(name);
    if (cached === null)
      return null;
    if (cached !== void 0) {
      return {
        name,
        value: element.getAttribute(name) || "",
        directive: cached.directive,
        argument: cached.argument,
        modifiers: [...cached.modifiers],
        target: cached.target
      };
    }
    let rawName = "";
    let isNexus = false;
    if (name.startsWith(ATTRIBUTE_PREFIX)) {
      rawName = name.slice(ATTRIBUTE_PREFIX.length);
      isNexus = true;
    } else if (name.startsWith(":")) {
      rawName = `bind-${name.slice(1)}`;
      isNexus = true;
    } else if (name.startsWith("@")) {
      rawName = `on-${name.slice(1)}`;
      isNexus = true;
    }
    if (!isNexus) {
      parsedAttributeStructureCache.set(name, null);
      return null;
    }
    let directive = void 0;
    let argument = void 0;
    const modifiers = [];
    let target = void 0;
    let state = 0;
    const rest = rawName;
    let currentTokenStart = 0;
    const len = rest.length;
    for (let i = 0; i <= len; i++) {
      const isEnd = i === len;
      const char = isEnd ? "" : rest[i];
      const isModifierDelim = char === MODIFIER_DELIMITER || char === "_" || char === ":";
      const isArgDelim = char === "-" && state < 2;
      const isDelim = isModifierDelim || isArgDelim;
      if (isDelim || isEnd) {
        if (i > currentTokenStart) {
          const token = rest.slice(currentTokenStart, i);
          if (state === 0) {
            directive = token;
          } else if (state === 1) {
            argument = argument ? argument + "-" + token : token;
          } else {
            if (token.startsWith("$(") && token.endsWith(")")) {
              target = token.slice(2, -1);
            } else {
              modifiers.push(token);
            }
          }
        }
        if (isDelim) {
          if (isModifierDelim) {
            state = 2;
          } else if (isArgDelim && state === 0) {
            state = 1;
          }
        }
        currentTokenStart = i + 1;
      }
    }
    const structure = {
      directive,
      argument,
      modifiers,
      target
    };
    parsedAttributeStructureCache.set(name, structure);
    return {
      name,
      value: element.getAttribute(name) || "",
      ...structure,
      modifiers: [...structure.modifiers]
    };
  }

  // ux/src/engine/modules.ts
  init_debug();
  init_debug();
  init_consts();

  // ux/src/engine/observers.ts
  var registry = /* @__PURE__ */ new Map();
  function registerObserver(name, module) {
    registry.set(name, {
      module,
      activeCleanups: /* @__PURE__ */ new Map()
    });
  }
  function attachObserver(name, el, runtime) {
    const entry = registry.get(name);
    if (!entry)
      return void 0;
    if (entry.activeCleanups.has(el))
      return void 0;
    const cleanup = entry.module.observe(el, runtime);
    if (cleanup) {
      entry.activeCleanups.set(el, cleanup);
      return () => {
        cleanup();
        entry.activeCleanups.delete(el);
      };
    }
    return void 0;
  }
  function disposeObservers() {
    registry.forEach((entry) => {
      entry.activeCleanups.forEach((cleanup) => cleanup());
      entry.activeCleanups.clear();
    });
    registry.clear();
  }

  // ux/src/engine/modules.ts
  init_debug();
  var globalReactiveState = reactive({});
  var ModuleCoordinator = class {
    attributeModules = /* @__PURE__ */ new Map();
    actionModules = /* @__PURE__ */ new Map();
    modifierModules = /* @__PURE__ */ new Map();
    listenerModules = /* @__PURE__ */ new Map();
    observerModules = /* @__PURE__ */ new Map();
    utilityModules = /* @__PURE__ */ new Map();
    spriteModules = /* @__PURE__ */ new Map();
    scopeModules = /* @__PURE__ */ new Map();
    _scopesRegistry = {};
    directiveOrder = [];
    runtimeContext;
    initContext;
    markerDispenser = 1;
    isBooting = true;
    constructor() {
      registerScopeProvider("_scopes", () => this._scopesRegistry);
      this.runtimeContext = {
        effect,
        stop,
        reactive,
        toRaw,
        isReactive,
        isReadonly,
        isProxy,
        readonly,
        shallowReactive,
        shallowReadonly,
        customRef,
        triggerRef,
        unref,
        ref,
        shallowRef,
        isRef,
        toRefs,
        toRef,
        computed,
        watch,
        onEffectCleanup,
        elementBoundEffect,
        bind: (el, value, handler, options) => {
          try {
            const [, cleanup] = elementBoundEffect(el, () => {
              const res = options?.raw ? void 0 : evaluate(el, value, this.runtimeContext);
              handler(res);
            });
            return cleanup;
          } catch (e) {
            initError("bind", `Reactive bind failed on <${el.tagName}>: ${errMsg(e)}`, el, value);
          }
        },
        morphDOM,
        fetch: fetchUtilities,
        evaluate: (el, expression, extras) => evaluate(el, expression, this.runtimeContext, extras),
        globalSignals: getGlobalSignals.bind(this),
        setGlobalSignal: setGlobalSignal.bind(this),
        localSignals: getLocalSignals.bind(this),
        localActions: getLocalActions.bind(this),
        globalActions: getGlobalActions.bind(this),
        getModifier: (name) => this.modifierModules.get(name),
        processElement: this.processElement.bind(this),
        reconcileClass,
        reconcileStyle,
        adoptStyle: (el) => {
          if (typeof this.runtimeContext._styleAdopter === "function") {
            this.runtimeContext._styleAdopter(el);
          }
        },
        parseAttribute,
        scheduler,
        reportError: (err, el, expr) => logger.error(this.runtimeContext, err.message, el, expr),
        $: (selector) => {
          if (typeof document === "undefined")
            return null;
          if (typeof this.runtimeContext._selectorResolver === "function") {
            return this.runtimeContext._selectorResolver(selector);
          }
          return document.querySelector(selector);
        },
        isDevMode: typeof document !== "undefined" ? document.documentElement.hasAttribute("data-debug") : false,
        elUniqId,
        attrHash,
        // Engine Topology (Tier 0-3)
        topology: {
          getTier: () => topology.getTier(),
          getConfig: () => topology.getTierConfig(),
          getActiveWorkers: () => topology.getActiveWorkers(),
          isSABAvailable: () => topology.isSABAvailable(),
          getLagVariance: () => topology.getLagVariance()
        },
        log: (...args) => logger.log(this.runtimeContext, ...args),
        warn: (...args) => logger.warn(this.runtimeContext, ...args),
        info: (...args) => logger.info(this.runtimeContext, ...args),
        debug: (...args) => logger.debug(this.runtimeContext, ...args),
        mcp: void 0,
        // Placeholder for initialization below
        sprites: {},
        // Namespace for all registered sprites
        registerModifier: this.registerModifierModule.bind(this),
        update: (fn) => fn()
        // Immediate execution for now
      };
      if (typeof document !== "undefined") {
        const mcpUrl = document.querySelector('meta[name="nexus-mcp-server"]')?.getAttribute("content");
        if (mcpUrl) {
          Promise.resolve().then(() => (init_mcp(), mcp_exports)).then(({ MCPClient: MCPClient2 }) => {
            this.runtimeContext.mcp = new MCPClient2(mcpUrl);
            this.runtimeContext.mcp.connect().catch(() => {
              this.runtimeContext.debug(`[Coordinator] MCP Connection skipped: ${mcpUrl}`);
            });
          }).catch(() => {
          });
        }
      }
      initSanitizingEngine(this.runtimeContext);
      this.initContext = {
        registerAttributeModule: this.registerAttributeModule.bind(this),
        registerActionModule: this.registerActionModule.bind(this),
        registerModifierModule: this.registerModifierModule.bind(this),
        registerListenerModule: this.registerListenerModule.bind(this),
        registerObserverModule: this.registerObserverModule.bind(this),
        registerUtilityModule: this.registerUtilityModule.bind(this),
        registerSpriteModule: this.registerSpriteModule.bind(this),
        registerScopeModule: this.registerScopeModule.bind(this),
        runtime: this.runtimeContext
      };
    }
    dispose() {
      disposeSanitizingEngine();
      this.attributeModules.clear();
      this.actionModules.clear();
      this.modifierModules.clear();
      this.listenerModules.clear();
      this.observerModules.clear();
      this.utilityModules.clear();
      disposeObservers();
    }
    initializeModules(rootElement) {
      this.utilityModules.forEach((module, name) => {
        if (module.onGlobalInit) {
          try {
            module.onGlobalInit(this.runtimeContext);
          } catch (e) {
            this.runtimeContext.reportError(
              toError(e),
              void 0,
              `Failed to initialize module: ${name}`
            );
          }
        }
      });
      this.processElement(rootElement);
      const cleanup = attachObserver("mutationObserver", rootElement, this.runtimeContext);
      if (cleanup) {
        const enhanced = rootElement;
        if (!enhanced[CLEANUP_FUNCTIONS_KEY])
          enhanced[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
        enhanced[CLEANUP_FUNCTIONS_KEY].set("__rootMutationObserver__", cleanup);
      }
      this.listenerModules.forEach((module, name) => {
        try {
          const cleanupFn = module.listen(rootElement, this.runtimeContext);
          if (typeof cleanupFn === "function") {
            const enhanced = rootElement;
            if (!enhanced[CLEANUP_FUNCTIONS_KEY])
              enhanced[CLEANUP_FUNCTIONS_KEY] = /* @__PURE__ */ new Map();
            enhanced[CLEANUP_FUNCTIONS_KEY].set(`__listener_${name}__`, cleanupFn);
          }
        } catch (e) {
          this.runtimeContext.reportError(
            toError(e),
            void 0,
            `Failed to start listener module: ${name}`
          );
        }
      });
      this.isBooting = false;
    }
    finishBooting() {
      this.isBooting = false;
    }
    registerModifierModule(name, module) {
      this.modifierModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerAttributeModule(name, module) {
      const key = module.attribute || name;
      this.attributeModules.set(key, module);
      if (name && name !== key) {
        this.attributeModules.set(name, module);
      }
      module.onRegister?.(this.runtimeContext);
      const index = this.directiveOrder.indexOf(key);
      if (index === -1) {
        if (module.metadata?.after?.[0]) {
          const afterIndex = this.directiveOrder.indexOf(module.metadata.after[0]);
          if (afterIndex !== -1)
            this.directiveOrder.splice(afterIndex + 1, 0, key);
          else
            this.directiveOrder.push(key);
        } else if (module.metadata?.before?.[0]) {
          let placed = false;
          for (const target of module.metadata.before) {
            const beforeIndex = this.directiveOrder.indexOf(target);
            if (beforeIndex !== -1) {
              this.directiveOrder.splice(beforeIndex, 0, key);
              placed = true;
              break;
            }
          }
          if (!placed)
            this.directiveOrder.unshift(key);
        } else if (key === "signal") {
          this.directiveOrder.unshift(key);
        } else {
          this.directiveOrder.push(key);
        }
      }
      if (!this.isBooting) {
        this.triggerScan();
      }
    }
    registerActionModule(name, module) {
      this.actionModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerListenerModule(name, module) {
      this.listenerModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerObserverModule(name, module) {
      this.observerModules.set(name, module);
      registerObserver(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerUtilityModule(name, module) {
      this.utilityModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
    }
    registerSpriteModule(name, module) {
      this.spriteModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
      const sprites = module.sprites(this.runtimeContext);
      const spriteKey = module.key || `$${name}`;
      this.runtimeContext.sprites[spriteKey] = sprites;
      registerScopeProvider(spriteKey, () => sprites);
      if (sprites && typeof sprites === "object") {
        Object.entries(sprites).forEach(([spriteName, handler]) => {
          this.registerActionModule(spriteName, {
            name: spriteName,
            handle: (_el, ...args) => typeof handler === "function" ? handler(...args) : handler
          });
        });
      }
    }
    registerScopeModule(name, module) {
      this.scopeModules.set(name, module);
      module.onRegister?.(this.runtimeContext);
      const ruleKey = module.rule || name;
      const handler = module.scopeRule || (module.evaluate ? (q, body) => module.evaluate(q, this.runtimeContext) ? body() : void 0 : void 0);
      if (handler) {
        this._scopesRegistry[ruleKey] = handler;
      }
    }
    scanTimeout = null;
    triggerScan() {
      if (typeof window === "undefined" || typeof requestAnimationFrame === "undefined")
        return;
      if (this.scanTimeout !== null)
        cancelAnimationFrame(this.scanTimeout);
      this.scanTimeout = requestAnimationFrame(() => {
        const roots = document.querySelectorAll(ROOT_SELECTOR);
        roots.forEach((root) => {
          if (root instanceof HTMLElement) {
            this.processElement(root, true);
          }
        });
        this.scanTimeout = null;
      });
    }
    getInitContext() {
      return this.initContext;
    }
    /**
     * Processes a DOM element and its children, applying directive modules.
     * Now supports recursive Isolation Firewalls via data-ignore.
     */
    processElement(element, forceReWalk = false, isolationLevel = "none") {
      let currentIsolation = isolationLevel;
      if (element.hasAttribute("data-ignore-off")) {
        currentIsolation = "none";
      } else if (element.hasAttribute("data-ignore")) {
        currentIsolation = "total";
      } else if (element.hasAttribute("data-ignore-ux")) {
        currentIsolation = "ux";
      } else if (element.hasAttribute("data-ignore-style")) {
        currentIsolation = "style";
      }
      if (currentIsolation === "total")
        return;
      if (!forceReWalk && element[MARKER_KEY])
        return;
      if (this.runtimeContext.isDevMode && !forceReWalk)
        this.runtimeContext.debug(`[Coordinator] Processing <${element.tagName}> (Isolation: ${currentIsolation})`, element);
      element[MARKER_KEY] = this.markerDispenser++;
      if (currentIsolation !== "style" && element.classList && element.classList.length > 0) {
        this.runtimeContext.adoptStyle?.(element);
      }
      if (currentIsolation !== "ux") {
        const handlersToExecute = [];
        const rawAttributes = element.attributes;
        const attrLen = rawAttributes.length;
        for (let index = 0; index < attrLen; index++) {
          const attr = rawAttributes[index];
          const attrName = attr.name;
          const c0 = attrName.charCodeAt(0);
          if (c0 !== 58 && c0 !== 64 && !attrName.startsWith(ATTRIBUTE_PREFIX))
            continue;
          try {
            const parsedAttr = this.runtimeContext.parseAttribute(attrName, this.runtimeContext, element);
            if (parsedAttr?.directive) {
              const compoundKey = parsedAttr.argument ? `${parsedAttr.directive}-${parsedAttr.argument}` : parsedAttr.directive;
              const module = this.attributeModules.get(compoundKey) || this.attributeModules.get(parsedAttr.directive);
              if (module) {
                const attrValue = attr.value;
                handlersToExecute.push({
                  directiveName: parsedAttr.directive,
                  attrName,
                  attrValue,
                  handle: () => {
                    let scopedRuntime = this.runtimeContext;
                    if (parsedAttr.modifiers && parsedAttr.modifiers.length > 0) {
                      scopedRuntime = { ...this.runtimeContext };
                      let currentEvaluate = scopedRuntime.evaluate;
                      parsedAttr.modifiers.forEach((modFull) => {
                        const dotIdx = modFull.indexOf(".");
                        const dashIdx = modFull.indexOf("-");
                        let modName = modFull;
                        let modArg = "";
                        if (dotIdx !== -1) {
                          modName = modFull.slice(0, dotIdx);
                          modArg = modFull.slice(dotIdx + 1);
                        } else if (dashIdx !== -1) {
                          modName = modFull.slice(0, dashIdx);
                          modArg = modFull.slice(dashIdx + 1);
                        }
                        const modModule = this.modifierModules.get(modName);
                        if (modModule && typeof modModule.interceptPipeline === "function") {
                          currentEvaluate = modModule.interceptPipeline(currentEvaluate, element, modArg || parsedAttr.target || "", scopedRuntime);
                        }
                      });
                      scopedRuntime.evaluate = currentEvaluate;
                    }
                    return module.handle(element, attrValue, scopedRuntime, parsedAttr);
                  },
                  originalIndex: index
                });
              }
            }
          } catch (err) {
            logger.warn(this.runtimeContext, `[Directive Isolation] Fault in attribute parse for '${attrName}' on <${element.tagName}>:`, err);
          }
        }
        if (handlersToExecute.length > 1) {
          handlersToExecute.sort((a, b) => {
            if (a.directiveName === "signal" && b.directiveName !== "signal")
              return -1;
            if (b.directiveName === "signal" && a.directiveName !== "signal")
              return 1;
            const indexA = this.directiveOrder.indexOf(a.directiveName);
            const indexB = this.directiveOrder.indexOf(b.directiveName);
            const effA = indexA === -1 ? this.directiveOrder.length : indexA;
            const effB = indexB === -1 ? this.directiveOrder.length : indexB;
            return effA === effB ? a.originalIndex - b.originalIndex : effA - effB;
          });
        }
        handlersToExecute.forEach((handler) => {
          const enhancedEl = element;
          const fullAttrName = handler.attrName;
          const hashKey = `${fullAttrName}:${this.runtimeContext.attrHash(handler.directiveName, handler.attrValue)}`;
          let elRemovals = enhancedEl[CLEANUP_FUNCTIONS_KEY];
          if (elRemovals?.has(hashKey))
            return;
          try {
            const cleanup = handler.handle();
            if (cleanup) {
              if (!elRemovals) {
                elRemovals = /* @__PURE__ */ new Map();
                enhancedEl[CLEANUP_FUNCTIONS_KEY] = elRemovals;
              }
              elRemovals.set(hashKey, cleanup);
            }
          } catch (err) {
            logger.warn(this.runtimeContext, `[Directive Isolation] Fault in execution of directive '${fullAttrName}' on <${element.tagName}>:`, err);
          }
        });
      }
      if (element[IS_TEMPLATE_KEY]) {
        return;
      }
      let child = element.firstElementChild;
      while (child) {
        const next = child.nextElementSibling;
        if (child instanceof HTMLElement || child instanceof SVGElement) {
          this.processElement(child, forceReWalk, currentIsolation);
        } else if (child instanceof Element && child.classList && child.classList.length > 0) {
          if (currentIsolation !== "style") {
            this.runtimeContext.adoptStyle(child);
            let grandchild = child.firstElementChild;
            while (grandchild) {
              const nextGc = grandchild.nextElementSibling;
              if (grandchild instanceof Element && grandchild.classList && grandchild.classList.length > 0) {
                this.runtimeContext.adoptStyle(grandchild);
              }
              grandchild = nextGc;
            }
          }
        }
        child = next;
      }
    }
  };
  function getGlobalSignals() {
    return globalReactiveState;
  }
  function setGlobalSignal(key, value) {
    globalReactiveState[key] = value;
  }
  function getLocalSignals(el) {
    const dataStack = getDataStack(el);
    return dataStack.length > 0 ? dataStack[0] : reactive({});
  }
  function getLocalActions(_el) {
    return {};
  }
  function getGlobalActions() {
    const actions = {};
    this.actionModules.forEach((module, name) => {
      const action = (...args) => module.handle(document.body, ...args);
      const proxyAction = new Proxy(action, {
        get(target, key) {
          if (key in target)
            return target[key];
          const val = module.handle[key];
          return typeof val === "function" ? val.bind(module.handle) : val;
        }
      });
      actions[name] = proxyAction;
    });
    return actions;
  }

  // ux/src/index.ts
  init_consts();
  var _idCounters = {};
  function $id(groupName = "default") {
    if (!_idCounters[groupName]) {
      _idCounters[groupName] = 1;
    } else {
      _idCounters[groupName]++;
    }
    return `${groupName}-${_idCounters[groupName]}`;
  }
  function $nextTick(cb) {
    return new Promise((resolve) => {
      scheduler.nextTick(() => {
        cb?.();
        resolve();
      });
    });
  }
  var UX = class _UX {
    _coordinator;
    reactive = reactive;
    ref = ref;
    computed = computed;
    effect = effect;
    elementBoundEffect = elementBoundEffect;
    watch = watch;
    nextTick = $nextTick;
    id = $id;
    storage = {
      local: reactiveLocalStorage,
      session: reactiveSessionStorage
    };
    predictive = corePredictiveEngine;
    cache = cacheEngine;
    topology = topology;
    selfHeal = { getHistory: getBeaconHistory };
    runInWorker = runInWorker;
    UX = _UX;
    constructor() {
      this._coordinator = new ModuleCoordinator();
      registerScopeProvider("$el", (el) => el);
      registerScopeProvider("$dispatch", (el) => (eventName, detail) => {
        if (!(el instanceof Element))
          return;
        el.dispatchEvent(new CustomEvent(eventName, { detail, bubbles: true, cancelable: true }));
      });
      registerScopeProvider("$global", (_el, runtime) => runtime.globalSignals());
      registerScopeProvider("$actions", (_el, runtime) => runtime.globalActions());
      this._coordinator.registerActionModule("$id", {
        name: "$id",
        handle: (_el, ...args) => $id(...args)
      });
      this._coordinator.registerActionModule("$nextTick", {
        name: "$nextTick",
        handle: (_el, ...args) => $nextTick(...args)
      });
      this.registerFromManifest();
      this._coordinator.finishBooting();
      this._coordinator.runtimeContext.setGlobalSignal("$predictive", corePredictiveEngine);
      this._coordinator.registerUtilityModule("fetch", fetchModule);
      initSelfHeal(this._coordinator.runtimeContext, {
        enabled: true,
        emitToConsole: this._coordinator.runtimeContext.isDevMode ?? false,
        emitToPlatform: false
      });
      this.init();
      if (typeof document !== "undefined") {
        document.dispatchEvent(new CustomEvent("ux:ready", { bubbles: true }));
        document.dispatchEvent(new CustomEvent("nexus-ready", { bubbles: true }));
      }
    }
    registerFromManifest() {
      autoAttributes.forEach(({ name, module }) => {
        this._coordinator.registerAttributeModule(name, module.default || module);
      });
      autoSprites.forEach(({ name, module }) => {
        const spriteMod = module.default || Object.values(module).find((m) => m && typeof m.sprites === "function");
        if (spriteMod && typeof spriteMod.sprites === "function") {
          this._coordinator.registerSpriteModule(spriteMod.name || name, spriteMod);
        }
      });
      autoScopes.forEach(({ name, module }) => {
        const scopeMod = module.default || Object.values(module)[0];
        if (scopeMod) {
          this._coordinator.registerScopeModule(scopeMod.name || name, scopeMod);
        }
      });
      autoModifiers.forEach(({ name, module }) => {
        this._coordinator.registerModifierModule(name, module.default || module);
      });
      autoObservers.forEach(({ name, module }) => {
        const obsMod = module.default || Object.values(module)[0];
        if (obsMod) {
          this._coordinator.registerObserverModule(obsMod.name || name, obsMod);
        }
      });
      autoListeners.forEach(({ name, module }) => {
        const listenerMod = module.default || Object.values(module)[0];
        if (listenerMod) {
          this._coordinator.registerListenerModule(listenerMod.name || name, listenerMod);
        }
      });
    }
    init() {
      if (typeof window === "undefined")
        return;
      if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", () => this.scan());
      } else {
        this.scan();
      }
    }
    scan() {
      const roots = document.querySelectorAll(ROOT_SELECTOR);
      roots.forEach((root) => {
        if (root instanceof HTMLElement) {
          this._coordinator.initializeModules(root);
        }
      });
    }
    get coordinator() {
      return this._coordinator;
    }
    get coordinate() {
      return this._coordinator;
    }
    get runtime() {
      return this._coordinator.runtimeContext;
    }
    get signals() {
      return this._coordinator.runtimeContext.globalSignals();
    }
    get sprites() {
      return this._coordinator.runtimeContext.sprites;
    }
    get idb() {
      return getIndexedDBProxy();
    }
    getSignal(key) {
      return this._coordinator.runtimeContext.globalSignals()[key];
    }
    setSignal(key, value) {
      this._coordinator.runtimeContext.setGlobalSignal(key, value);
    }
    scope(el, extras) {
      return getElementScope(el, this._coordinator.runtimeContext, extras);
    }
    localSignals(el) {
      return this._coordinator.runtimeContext.localSignals(el);
    }
    evaluate(el, expr, extras) {
      return this._coordinator.runtimeContext.evaluate(el, expr, extras);
    }
    process(el, forceReWalk = false) {
      return this._coordinator.processElement(el, forceReWalk);
    }
    teardown(el, includeRoot = true) {
      return teardownSubtree(el, includeRoot);
    }
    morph(el, htmlOrNode, options) {
      return morphDOM(el, htmlOrNode, options);
    }
    action(name, fn) {
      this._coordinator.registerActionModule(name, {
        name,
        handle: (_el, ...args) => fn(...args)
      });
    }
    register(type, name, module) {
      const c = this._coordinator;
      switch (type) {
        case "attribute":
          c.registerAttributeModule(name, module);
          break;
        case "action":
          c.registerActionModule(name, module);
          break;
        case "modifier":
          c.registerModifierModule(name, module);
          break;
        case "listener":
          c.registerListenerModule(name, module);
          break;
        case "observer":
          c.registerObserverModule(name, module);
          break;
        case "utility":
          c.registerUtilityModule(name, module);
          break;
      }
    }
  };
  var uxInstance = typeof document !== "undefined" ? new UX() : null;
  var Nexus = uxInstance;
  var src_default = uxInstance;
  if (typeof document !== "undefined") {
    topology.start();
  }
  var elementUxBridgeCache = /* @__PURE__ */ new WeakMap();
  if (typeof Element !== "undefined" && !Object.getOwnPropertyDescriptor(Element.prototype, "ux")) {
    Object.defineProperty(Element.prototype, "ux", {
      configurable: true,
      get() {
        let bridge = elementUxBridgeCache.get(this);
        if (!bridge && uxInstance) {
          const el = this;
          bridge = {
            get state() {
              return el instanceof HTMLElement ? uxInstance.localSignals(el) : {};
            },
            get scope() {
              return uxInstance.scope(el);
            },
            evaluate: (expr, extras) => uxInstance.evaluate(el, expr, extras),
            morph: (htmlOrNode, options) => uxInstance.morph(el, htmlOrNode, options),
            process: (forceReWalk = false) => {
              if (el instanceof HTMLElement)
                uxInstance.process(el, forceReWalk);
            },
            teardown: (includeRoot = true) => uxInstance.teardown(el, includeRoot)
          };
          elementUxBridgeCache.set(el, bridge);
        }
        return bridge;
      }
    });
  }
  if (typeof window !== "undefined" && uxInstance) {
    globalThis.UX = uxInstance;
    globalThis.Nexus = uxInstance;
    if (globalThis.NexusHighlights && !uxInstance.Highlights) {
      uxInstance.Highlights = globalThis.NexusHighlights;
    }
    globalThis._UX_RUNTIME = uxInstance.runtime;
    globalThis._NEXUS_RUNTIME = uxInstance.runtime;
  }
})();
