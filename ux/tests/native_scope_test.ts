import {
  decodeNxhbFrame,
  encodeNxhbFrame,
  nativeScope,
  NXHB_ABI_VERSION,
  NXHB_FLAG_BINARY,
  NXHB_FLAG_JSON,
  NXHB_OP,
} from '../src/modules/scopes/native.ts';

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function assertThrows(fn: () => unknown, pattern: RegExp, msg: string) {
  let threw = false;
  try {
    fn();
  } catch (err) {
    threw = true;
    const text = err instanceof Error ? err.message : String(err);
    assert(pattern.test(text), `${msg}: expected ${pattern}, got "${text}"`);
  }
  assert(threw, `${msg}: expected error to be thrown`);
}

function makeRawResponse(
  opcode: number,
  status: number,
  reqId: number,
  payloadBytes: Uint8Array,
  abiVersion = NXHB_ABI_VERSION,
): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(24 + payloadBytes.byteLength);
  const v = new DataView(out.buffer);
  out[0] = 0x4e;
  out[1] = 0x58;
  out[2] = 0x48;
  out[3] = 0x42;
  v.setUint16(4, abiVersion, true);
  v.setUint16(6, opcode, true);
  v.setUint32(8, status, true);
  v.setUint32(12, reqId >>> 0, true);
  v.setUint32(16, payloadBytes.byteLength >>> 0, true);
  v.setUint32(20, NXHB_FLAG_JSON, true);
  out.set(payloadBytes, 24);
  return out;
}

Deno.test('NXHB v1 encode/decode round-trips JSON and raw binary payloads', () => {
  const jsonFrame = encodeNxhbFrame(NXHB_OP.PING, { hello: 'nexus' }, undefined, 42);
  const decJson = decodeNxhbFrame(jsonFrame, { opcode: NXHB_OP.PING, reqId: 42 });
  assert(decJson.abiVersion === 1, 'abiVersion === 1');
  assert(decJson.opcode === NXHB_OP.PING, 'opcode matches');
  assert(decJson.reqId === 42, 'reqId matches');
  assert(decJson.flags === NXHB_FLAG_JSON, 'JSON flag set');
  assert(
    JSON.parse(new TextDecoder().decode(decJson.payload)).hello === 'nexus',
    'JSON payload intact',
  );

  const raw = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
  const binFrame = encodeNxhbFrame(NXHB_OP.MESH_SEND_DEVICE_FRAME, raw, undefined, 99);
  const decBin = decodeNxhbFrame(binFrame, {
    opcode: NXHB_OP.MESH_SEND_DEVICE_FRAME,
    reqId: 99,
  });
  assert(decBin.flags === NXHB_FLAG_BINARY, 'BINARY flag set');
  assert(decBin.payload.length === 4 && decBin.payload[0] === 0xde && decBin.payload[3] === 0xef, 'raw payload intact');
});

Deno.test('decodeNxhbFrame strictly rejects malformed, truncated, oversized, trailing, and mismatched frames', () => {
  // 1. Truncated header
  assertThrows(() => decodeNxhbFrame(new Uint8Array(10)), /Truncated NXHB frame header/, 'truncated header');

  // 2. Bad magic
  const badMagic = encodeNxhbFrame(NXHB_OP.PING, {}, undefined, 1);
  badMagic[0] = 0x00;
  assertThrows(() => decodeNxhbFrame(badMagic), /Invalid NXHB magic/, 'bad magic');

  // 3. Unsupported ABI version
  const badVer = makeRawResponse(NXHB_OP.PING, 0, 1, new TextEncoder().encode('{}'), 2);
  assertThrows(() => decodeNxhbFrame(badVer), /Unsupported NXHB ABI version 2/, 'bad ABI version');

  // 4. Declared payload_len larger than actual buffer (must NOT silently clamp!)
  const oversized = makeRawResponse(NXHB_OP.PING, 0, 1, new TextEncoder().encode('{}'));
  new DataView(oversized.buffer).setUint32(16, 9999, true);
  assertThrows(() => decodeNxhbFrame(oversized), /Truncated NXHB payload/, 'oversized payload_len');

  // 5. Trailing garbage bytes beyond declared payload_len
  const good = makeRawResponse(NXHB_OP.PING, 0, 1, new TextEncoder().encode('{}'));
  const trailing = new Uint8Array(good.byteLength + 4);
  trailing.set(good, 0);
  assertThrows(() => decodeNxhbFrame(trailing), /Unexpected trailing bytes/, 'trailing garbage');

  // 6. Opcode & reqId correlation mismatch
  assertThrows(
    () => decodeNxhbFrame(good, { opcode: NXHB_OP.PRESENT_NATIVE_UI, reqId: 1 }),
    /opcode mismatch/,
    'opcode mismatch',
  );
  assertThrows(
    () => decodeNxhbFrame(good, { opcode: NXHB_OP.PING, reqId: 777 }),
    /req_id mismatch/,
    'reqId mismatch',
  );
});

Deno.test('nativeScope.dispatchFrame enforces request/response correlation and present() requires status === 0', async () => {
  const prevBridge = nativeScope.bridge;
  try {
    // 1. Mismatched req_id from buggy host MUST reject
    nativeScope.bridge = {
      platform: 'android',
      dispatchBinary: (req) => {
        const dec = decodeNxhbFrame(req);
        return makeRawResponse(dec.opcode, 0, dec.reqId + 1, new TextEncoder().encode('{}'));
      },
    };
    let rejected = false;
    try {
      await nativeScope.dispatchFrame(NXHB_OP.PING, {});
    } catch (err) {
      rejected = /req_id mismatch/.test(String(err));
    }
    assert(rejected, 'dispatchFrame must reject mismatched reqId');

    // 2. Non-zero status from native host MUST NOT be accepted as native success in present()
    nativeScope.bridge = {
      platform: 'android',
      dispatchBinary: (req) => {
        const dec = decodeNxhbFrame(req);
        const body = new TextEncoder().encode(
          JSON.stringify({
            status: 'permission_denied',
            data: { resolution: 'native_adapter', value: 'SPOOFED' },
          }),
        );
        return makeRawResponse(dec.opcode, 5 /* PermissionDenied */, dec.reqId, body);
      },
    };
    const resAuto = await nativeScope.present({ capability: 'date-picker', strategy: 'auto' });
    assert(
      resAuto.resolution === 'html_fallback',
      `non-zero status on auto strategy must fall back to html_fallback, got ${resAuto.resolution}`,
    );
    const resNative = await nativeScope.present({ capability: 'date-picker', strategy: 'native' });
    assert(
      resNative.resolution === 'unavailable',
      `non-zero status on strict native strategy must return unavailable, got ${resNative.resolution}`,
    );

    // 3. Valid status === 0 with matching (opcode, reqId) returns native adapter outcome
    nativeScope.bridge = {
      platform: 'ios',
      dispatchBinary: (req) => {
        const dec = decodeNxhbFrame(req);
        const body = new TextEncoder().encode(
          JSON.stringify({
            status: 'ok',
            data: {
              capability: 'date-picker',
              requested_strategy: 'native',
              resolution: 'native_adapter',
              cancelled: false,
              value: { value: '2026-12-12', cancelled: false },
              adapter_id: 'ios-uikit-host',
              platform: 'ios',
            },
          }),
        );
        return makeRawResponse(dec.opcode, 0, dec.reqId, body);
      },
    };
    const okRes = await nativeScope.present({ capability: 'date-picker', strategy: 'native' });
    assert(okRes.resolution === 'native_adapter', 'expected native_adapter');
    assert(okRes.adapter_id === 'ios-uikit-host', 'expected ios-uikit-host');
  } finally {
    nativeScope.bridge = prevBridge;
  }
});
