import { reportError } from './debug.ts';

interface PendingRequest {
  resolve: (res: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Standardized MCP Client for Nexus-UX.
 * Implements JSON-RPC 2.0 over SSE + HTTP POST transport with request timeouts,
 * error cleanup, and bounded exponential-backoff reconnect.
 */
export class MCPClient {
  private url: string;
  private eventSource: EventSource | null = null;
  private requestId = 0;
  private pendingRequests = new Map<number, PendingRequest>();
  private onConnectCallback?: () => void;
  private notificationListeners = new Set<(event: string, data: unknown) => void>();
  private disconnected = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private requestTimeoutMs: number;

  constructor(serverUrl: string, options?: { requestTimeoutMs?: number }) {
    this.url = serverUrl;
    this.requestTimeoutMs = options?.requestTimeoutMs ?? 30_000;
  }

  public get isConnected(): boolean {
    return this.eventSource !== null && this.eventSource.readyState === 1;
  }

  /**
   * Connect to the MCP server via SSE.
   */
  public connect(): Promise<void> {
    this.disconnected = false;
    return new Promise((resolve, reject) => {
      let settled = false;
      try {
        this.eventSource?.close();
        this.eventSource = new EventSource(this.url);

        this.eventSource.onopen = () => {
          this.reconnectAttempts = 0;
          if (this.onConnectCallback) this.onConnectCallback();
          if (!settled) {
            settled = true;
            resolve();
          }
        };

        this.eventSource.onerror = (err) => {
          if (!settled) {
            settled = true;
            reportError(new Error(`MCP Connection failed: ${this.url}`));
            reject(err);
          }
          if (!this.disconnected && this.reconnectAttempts < 5) {
            const delay = Math.min(1000 * (2 ** this.reconnectAttempts++), 16_000);
            if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
            this.reconnectTimer = setTimeout(() => {
              if (!this.disconnected) this.connect().catch(() => {});
            }, delay);
          }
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
        if (!settled) {
          settled = true;
          reject(e);
        }
      }
    });
  }

  /**
   * Send a JSON-RPC 2.0 request to the MCP server via POST.
   * Supports both immediate HTTP JSON-RPC responses and async SSE-delivered responses.
   */
  public sendRequest<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const id = ++this.requestId;
    const body = JSON.stringify({
      jsonrpc: '2.0',
      id,
      method,
      params,
    });

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pendingRequests.delete(id)) {
          reject(new Error(`MCP request "${method}" timed out after ${this.requestTimeoutMs}ms`));
        }
      }, this.requestTimeoutMs);

      this.pendingRequests.set(id, {
        resolve: (res: unknown) => resolve(res as T),
        reject,
        timer,
      });

      fetch(this.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }).then(async (resp) => {
        if (!resp.ok) {
          const entry = this.pendingRequests.get(id);
          if (entry) {
            clearTimeout(entry.timer);
            this.pendingRequests.delete(id);
            entry.reject(new Error(`MCP HTTP ${resp.status} for "${method}"`));
          }
          return;
        }
        const contentType = resp.headers?.get?.('content-type') || '';
        if (contentType.includes('application/json')) {
          try {
            const json = await resp.json();
            if (json && typeof json === 'object' && 'id' in json) {
              this.handleIncoming(json);
            }
          } catch {
            // Response may arrive asynchronously over SSE
          }
        }
      }).catch((err) => {
        const entry = this.pendingRequests.get(id);
        if (entry) {
          clearTimeout(entry.timer);
          this.pendingRequests.delete(id);
          entry.reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
  }

  /**
   * Handle incoming JSON-RPC messages (Responses or Notifications).
   */
  public handleIncoming(payload: { id?: number; method?: string; params?: unknown; result?: unknown; error?: { message?: string } | unknown }): void {
    if (payload.id !== undefined) {
      const entry = this.pendingRequests.get(payload.id);
      if (entry) {
        clearTimeout(entry.timer);
        this.pendingRequests.delete(payload.id);
        if (payload.error) {
          const msg = typeof payload.error === 'object' && payload.error && 'message' in payload.error
            ? String((payload.error as { message?: unknown }).message)
            : String(payload.error);
          entry.reject(new Error(msg));
        } else {
          entry.resolve(payload.result);
        }
      }
    } else if (payload.method) {
      for (const listener of this.notificationListeners) {
        try {
          listener(payload.method, payload.params);
        } catch { /* isolate listener error */ }
      }
    }
  }

  public onConnect(cb: () => void) { this.onConnectCallback = cb; }

  public onNotification(cb: (event: string, data: unknown) => void): () => void;
  public onNotification(topic: string, cb: (data: unknown) => void): () => void;
  public onNotification(
    topicOrCb: string | ((event: string, data: unknown) => void),
    maybeCb?: (data: unknown) => void
  ): () => void {
    const wrapped: (event: string, data: unknown) => void =
      typeof topicOrCb === 'string' && typeof maybeCb === 'function'
        ? (event, data) => { if (event === topicOrCb) maybeCb(data); }
        : (topicOrCb as (event: string, data: unknown) => void);
    this.notificationListeners.add(wrapped);
    return () => {
      this.notificationListeners.delete(wrapped);
    };
  }

  public disconnect() {
    this.disconnected = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.eventSource?.close();
    this.eventSource = null;
    for (const [id, entry] of this.pendingRequests.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('MCP client disconnected'));
      this.pendingRequests.delete(id);
    }
  }
}
