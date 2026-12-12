import { reactive } from '../../engine/reactivity.ts';

export type PresentationStrategy = 'web' | 'native' | 'auto' | 'fallback';

export interface NativeUiPresentOptions {
  capability: string;
  strategy?: PresentationStrategy;
  params?: Record<string, unknown>;
  fallbackAllowed?: boolean;
}

export interface NativeUiPresentResult {
  capability: string;
  requested_strategy: PresentationStrategy;
  resolution: 'native_adapter' | 'html_fallback' | 'unavailable';
  cancelled: boolean;
  value: unknown;
  fallback_hint?: string;
  adapter_id: string;
  platform: string;
}

/** `NXHB` v1 Host ABI opcodes (matches `io/include/nexus_host_abi.h`). */
export const NXHB_ABI_VERSION = 1;
export const NXHB_HEADER_SIZE = 24;
export const NXHB_FLAG_BINARY = 1 << 0;
export const NXHB_FLAG_JSON = 1 << 1;

export const NXHB_OP = {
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
  MESH_RECV_DEVICE_FRAME: 18,
} as const;

export interface DecodedNxhbFrame {
  abiVersion: number;
  opcode: number;
  status: number;
  reqId: number;
  flags: number;
  payload: Uint8Array;
}

export interface NxhbExpectation {
  opcode?: number;
  reqId?: number;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
let nextReqId = 1;

/** Allocate a monotonic non-zero `u32` request correlation ID. */
export function nextNxhbReqId(): number {
  const id = nextReqId;
  nextReqId = nextReqId >= 0xFFFF_FFFE ? 1 : nextReqId + 1;
  return id;
}

/** Raw binary `NXHB` v1 frame encoder (`24`-byte LE header + payload). */
export function encodeNxhbFrame(
  opcode: number,
  payload: Uint8Array | Record<string, unknown>,
  flags?: number,
  reqId?: number,
): Uint8Array<ArrayBuffer> {
  const isRawBytes = payload instanceof Uint8Array;
  const payloadBytes = isRawBytes
    ? payload
    : textEncoder.encode(JSON.stringify(payload));
  const resolvedFlags = flags ?? (isRawBytes ? NXHB_FLAG_BINARY : NXHB_FLAG_JSON);
  const resolvedReqId = reqId ?? nextNxhbReqId();

  const out = new Uint8Array(NXHB_HEADER_SIZE + payloadBytes.byteLength);
  const view = new DataView(out.buffer);
  out[0] = 0x4e; // 'N'
  out[1] = 0x58; // 'X'
  out[2] = 0x48; // 'H'
  out[3] = 0x42; // 'B'
  view.setUint16(4, NXHB_ABI_VERSION, true);
  view.setUint16(6, opcode, true);
  view.setUint32(8, 0, true); // status
  view.setUint32(12, resolvedReqId >>> 0, true);
  view.setUint32(16, payloadBytes.byteLength >>> 0, true);
  view.setUint32(20, resolvedFlags >>> 0, true);
  out.set(payloadBytes, NXHB_HEADER_SIZE);
  return out;
}

/**
 * Strict borrowed `NXHB` v1 frame decoder.
 * Validates magic, ABI version, exact frame length (rejecting both truncated payloads and
 * unexpected trailing bytes), and optional `(opcode, reqId)` request correlation BEFORE
 * exposing the borrowed `subarray` payload view.
 */
export function decodeNxhbFrame(
  raw: ArrayBuffer | Uint8Array,
  expected?: NxhbExpectation,
): DecodedNxhbFrame {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < NXHB_HEADER_SIZE) {
    throw new Error(`Truncated NXHB frame header (${bytes.byteLength} < ${NXHB_HEADER_SIZE} bytes)`);
  }
  if (bytes[0] !== 0x4e || bytes[1] !== 0x58 || bytes[2] !== 0x48 || bytes[3] !== 0x42) {
    throw new Error('Invalid NXHB magic header');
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
      `Truncated NXHB payload: header declares ${payloadLen} bytes (${expectedTotal} total), received ${bytes.byteLength}`,
    );
  }
  if (bytes.byteLength > expectedTotal) {
    throw new Error(
      `Unexpected trailing bytes in NXHB frame: expected ${expectedTotal} bytes, received ${bytes.byteLength}`,
    );
  }
  if (expected?.opcode !== undefined && opcode !== expected.opcode) {
    throw new Error(`NXHB opcode mismatch: expected ${expected.opcode}, received ${opcode}`);
  }
  if (expected?.reqId !== undefined && reqId !== (expected.reqId >>> 0)) {
    throw new Error(`NXHB req_id mismatch: expected ${expected.reqId >>> 0}, received ${reqId}`);
  }

  return {
    abiVersion,
    opcode,
    status,
    reqId,
    flags,
    payload: bytes.subarray(NXHB_HEADER_SIZE, expectedTotal),
  };
}

interface NexusNativeHostBridge {
  platform?: string | (() => string);
  abiVersion?: number | (() => number);
  /** Raw binary endpoint (e.g. `nexus-host://nxhb` on iOS WKURLSchemeHandler). */
  binaryEndpoint?: string;
  /** Direct raw-binary `ArrayBuffer`/`Uint8Array` dispatcher (Desktop / Android WebMessageCompat ARRAY_BUFFER). */
  dispatchBinary?: (frame: Uint8Array<ArrayBuffer>) => Promise<ArrayBuffer | Uint8Array> | ArrayBuffer | Uint8Array;
  present?: (req: NativeUiPresentOptions) => Promise<NativeUiPresentResult>;
  capabilities?: () => Promise<Record<string, unknown>>;
  [key: string]: unknown;
}

/**
 * Universal Native Platform & UI Delegation Bridge for Nexus-UX.
 *
 * - Keeps HTML/browser-native controls as default in standard browsers.
 * - Speaks strictly validated binary `NXHB` v1 frames (`Uint8Array` / `ArrayBuffer`) with
 *   request/response `(opcode, reqId)` correlation across Desktop, Android, and iOS hosts.
 * - Falls back cleanly to `/_nexus/hardware/call` when backed by the Nexus-IO HTTP gateway.
 */
export const nativeScope = reactive({
  isPresent: false,
  platform: 'web',
  bridge: null as NexusNativeHostBridge | null,
  cachedCapabilities: null as Record<string, unknown> | null,

  /**
   * Dispatch a binary `NXHB` v1 frame to the native Rust runtime and strictly enforce
   * header integrity, ABI version, exact length, and `(opcode, reqId)` correlation.
   */
  async dispatchFrame(
    opcode: number,
    payload: Uint8Array | Record<string, unknown> = {},
    flags?: number,
  ): Promise<DecodedNxhbFrame | null> {
    const bridge = this.bridge;
    if (!bridge) return null;

    const reqId = nextNxhbReqId();
    const reqBytes = encodeNxhbFrame(opcode, payload, flags, reqId);

    if (typeof bridge.dispatchBinary === 'function') {
      const respRaw = await bridge.dispatchBinary(reqBytes);
      return decodeNxhbFrame(respRaw, { opcode, reqId });
    }

    if (typeof bridge.binaryEndpoint === 'string' && bridge.binaryEndpoint.length > 0) {
      const resp = await fetch(bridge.binaryEndpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: reqBytes,
      });
      if (!resp.ok) {
        throw new Error(`Native host binary endpoint returned HTTP ${resp.status}`);
      }
      const buf = await resp.arrayBuffer();
      return decodeNxhbFrame(buf, { opcode, reqId });
    }

    return null;
  },

  async capabilities(): Promise<Record<string, unknown>> {
    if (this.bridge && typeof this.bridge.capabilities === 'function') {
      const caps = await this.bridge.capabilities();
      this.cachedCapabilities = caps;
      return caps;
    }

    // 1. Direct binary NXHB v1 dispatch to native Rust runtime (Android/iOS/Desktop)
    try {
      const frame = await this.dispatchFrame(NXHB_OP.PLATFORM_CAPABILITIES, {});
      if (frame && frame.status === 0) {
        const parsed = JSON.parse(textDecoder.decode(frame.payload));
        const data = (parsed?.data ?? parsed) as Record<string, unknown>;
        this.cachedCapabilities = data;
        return data;
      }
    } catch {
      // Fall through to HTTP gateway fallback
    }

    // 2. Nexus-IO HTTP gateway fallback
    try {
      const resp = await fetch('/_nexus/hardware/call', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'platform.capabilities', payload: {} }),
      });
      if (resp.ok) {
        const json = await resp.json();
        const data = (json?.data ?? json) as Record<string, unknown>;
        this.cachedCapabilities = data;
        return data;
      }
    } catch {
      // Standard web browser without local Nexus-IO gateway
    }
    return {
      adapter_id: 'browser-web-fallback',
      platform: 'web',
      headless: false,
      native_ui: [],
      native_os_ops: [],
    };
  },

  async present(options: NativeUiPresentOptions): Promise<NativeUiPresentResult> {
    const strategy: PresentationStrategy = options.strategy ?? 'auto';
    if (strategy === 'web') {
      return {
        capability: options.capability,
        requested_strategy: 'web',
        resolution: 'html_fallback',
        cancelled: false,
        value: null,
        adapter_id: this.isPresent ? this.platform : 'browser-web',
        platform: this.platform,
      };
    }

    if (this.bridge && typeof this.bridge.present === 'function') {
      return await this.bridge.present(options);
    }

    const reqPayload = {
      capability: options.capability,
      strategy,
      params: options.params ?? {},
      fallback_allowed: options.fallbackAllowed ?? true,
    };

    // 1. Direct binary NXHB v1 dispatch to native Rust runtime (require status === 0!)
    try {
      const frame = await this.dispatchFrame(NXHB_OP.PRESENT_NATIVE_UI, reqPayload);
      if (frame && frame.status === 0) {
        const parsed = JSON.parse(textDecoder.decode(frame.payload));
        if (parsed?.data && typeof parsed.data === 'object') {
          return parsed.data as NativeUiPresentResult;
        }
      }
    } catch {
      // Fall through to HTTP gateway / HTML fallback
    }

    // 2. Nexus-IO HTTP gateway fallback
    try {
      const resp = await fetch('/_nexus/hardware/call', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ op: 'ui.present', payload: reqPayload }),
      });
      if (resp.ok) {
        const json = await resp.json();
        if (json?.status === 'ok' && json?.data) {
          return json.data as NativeUiPresentResult;
        }
      }
    } catch {
      // Fall through to HTML fallback when allowed
    }

    const fallbackAllowed = options.fallbackAllowed ?? true;
    return {
      capability: options.capability,
      requested_strategy: strategy,
      resolution: strategy === 'native' || !fallbackAllowed ? 'unavailable' : 'html_fallback',
      cancelled: false,
      value: null,
      adapter_id: 'browser-web-fallback',
      platform: 'web',
    };
  },
});

if (typeof window !== 'undefined') {
  const win = window as unknown as Window & { nexusNative?: NexusNativeHostBridge };
  if (win.nexusNative) {
    const native = win.nexusNative;
    nativeScope.isPresent = true;
    nativeScope.platform =
      typeof native.platform === 'function'
        ? native.platform()
        : native.platform || 'unknown';
    nativeScope.bridge = native;
  }
}

export const scopeRule = (q: string, body: () => unknown) => {
  if (q === 'isPresent') return nativeScope.isPresent ? body() : undefined;
  return nativeScope.platform === q ? body() : undefined;
};

import type { ScopeModule } from '../../engine/modules.ts';

export const nativeScopeModule: ScopeModule = {
  name: 'native',
  rule: 'native',
  scopeRule,
};

export default nativeScopeModule;
