//! Workstream IO-D (D4) Modular Acceptance Suite:
//! Mobile Runtime Parity (Android Unified Config + iOS Packet Tunnel C-ABI):
//! 1. Existing NXHB v1 `Ping` & `PlatformCapabilities` remain 100% backward compatible AND
//!    advertise `"nxhb.v1.ios_packet_tunnel"` in `abi_capabilities`.
//! 2. Full C-ABI iOS `NEPacketTunnelProvider` bridge lifecycle (`nexus_host_tunnel_attach`,
//!    `nexus_host_tunnel_push_outbound`, `nexus_host_tunnel_pop_inbound`,
//!    `nexus_host_tunnel_notify_network_transition`, `nexus_host_tunnel_detach`):
//!    - Rejects unattached calls, invalid IPv4/IPv6 headers, and undersized pop buffers fail-closed.
//!    - Transfers valid IPv4 & IPv6 packets bidirectionally across the C-ABI boundary.
//!    - Records Wi-Fi -> Cellular roaming transitions and emits observable `PollEvents` events.
//!    - Idempotent detach + shutdown.
//! 3. Canonical single-DB `HostInitConfig` persistence (`nexus.db`) with scoped DB enforcement.

#![cfg(feature = "core")]

use nexus_io::ffi::{
    advertised_abi_capabilities, decode_host_frame, dispatch_host_binary_frame, encode_host_frame,
    host_tunnel_enqueue_inbound, host_tunnel_pop_outbound, host_tunnel_snapshot,
    nexus_host_abi_version, nexus_host_init, nexus_host_shutdown, nexus_host_tunnel_attach,
    nexus_host_tunnel_detach, nexus_host_tunnel_notify_network_transition,
    nexus_host_tunnel_pop_inbound, nexus_host_tunnel_push_outbound, HostAbiStatus, HostOpCode,
    HOST_FLAG_JSON,
};
use std::path::PathBuf;

struct TestDir(PathBuf);
impl TestDir {
    fn new(prefix: &str) -> Self {
        let p = std::env::temp_dir().join(format!(
            "nexus-iod4-{}-{}",
            prefix,
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&p).expect("create test temp dir");
        Self(p)
    }
}
impl Drop for TestDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn io_d4_nxhb_v1_compat_and_ios_packet_tunnel_c_abi_lifecycle() {
    assert_eq!(nexus_host_abi_version(), 1);
    assert!(advertised_abi_capabilities().contains(&"nxhb.v1.ios_packet_tunnel"));

    let dir = TestDir::new("mobile-abi");
    let db_path = dir.0.join("nexus.db");
    let cfg = serde_json::json!({
        "app_id": "io.aerea.nexus.mobile.test",
        "db_path": db_path.to_string_lossy(),
        "allowed_db_ns": "mobile",
        "allowed_db_name": "app",
        "granted_capabilities": ["hw.info", "db.read", "db.write"]
    });
    let cfg_bytes = serde_json::to_vec(&cfg).unwrap();

    let handle_i64 = unsafe { nexus_host_init(cfg_bytes.as_ptr(), cfg_bytes.len()) };
    assert!(handle_i64 > 0, "nexus_host_init must return valid handle");
    let h = handle_i64 as u64;

    // 1. Existing NXHB v1 Ping frame works unchanged and advertises `nxhb.v1.ios_packet_tunnel`
    let ping_req = encode_host_frame(HostOpCode::Ping, HostAbiStatus::Ok, 7, HOST_FLAG_JSON, b"{}");
    let ping_resp = dispatch_host_binary_frame(h, &ping_req);
    let (hdr, body) = decode_host_frame(&ping_resp).expect("valid NXHB v1 ping response");
    assert_eq!(hdr.status, HostAbiStatus::Ok as u32);
    assert_eq!(hdr.req_id, 7);
    let ping_json: serde_json::Value = serde_json::from_slice(body).unwrap();
    let caps = ping_json["abi_capabilities"].as_array().unwrap();
    assert!(caps.iter().any(|v| v == "nxhb.v1.ios_packet_tunnel"));

    // 2. Pushing outbound packet BEFORE attach MUST fail closed!
    let mut ipv4_pkt = vec![0u8; 28];
    ipv4_pkt[0] = 0x45; // IPv4, IHL=5
    ipv4_pkt[2..4].copy_from_slice(&(28u16).to_be_bytes());
    let rc_unattached = unsafe {
        nexus_host_tunnel_push_outbound(h, ipv4_pkt.as_ptr(), ipv4_pkt.len(), 2 /* AF_INET */)
    };
    assert!(rc_unattached < 0, "Push before attach must fail closed");

    // 3. Attach tunnel with overlay route config
    let tun_cfg = serde_json::json!({
        "meshIpv4": "100.64.0.4",
        "meshIpv6": "fd12:3456:789a::4",
        "mtu": 1380,
        "peerIpv4Routes": ["100.64.0.1"],
        "peerIpv6Routes": ["fd12:3456:789a::1"]
    });
    let tun_cfg_bytes = serde_json::to_vec(&tun_cfg).unwrap();
    let rc_attach = unsafe { nexus_host_tunnel_attach(h, tun_cfg_bytes.as_ptr(), tun_cfg_bytes.len()) };
    assert_eq!(rc_attach, 0);

    // 4. Malformed short packet MUST be rejected fail-closed!
    let bad_pkt = [0x45u8; 8];
    let rc_bad = unsafe { nexus_host_tunnel_push_outbound(h, bad_pkt.as_ptr(), bad_pkt.len(), 2) };
    assert!(rc_bad < 0, "Truncated IPv4 packet must fail closed");

    // 5. Valid IPv4 & IPv6 outbound packets push cleanly and are popped by Rust data plane!
    let mut ipv6_pkt = vec![0u8; 48];
    ipv6_pkt[0] = 0x60; // IPv6
    assert_eq!(
        unsafe { nexus_host_tunnel_push_outbound(h, ipv4_pkt.as_ptr(), ipv4_pkt.len(), 2) },
        0
    );
    assert_eq!(
        unsafe { nexus_host_tunnel_push_outbound(h, ipv6_pkt.as_ptr(), ipv6_pkt.len(), 30) },
        0
    );
    let (af1, out1) = host_tunnel_pop_outbound(h).unwrap().expect("IPv4 outbound");
    assert_eq!(af1, 2);
    assert_eq!(out1, ipv4_pkt);
    let (af2, out2) = host_tunnel_pop_outbound(h).unwrap().expect("IPv6 outbound");
    assert_eq!(af2, 30);
    assert_eq!(out2, ipv6_pkt);

    // 6. Inbound decrypted packet delivery across C-ABI (including undersized buffer rejection!)
    host_tunnel_enqueue_inbound(h, 2, ipv4_pkt.clone()).unwrap();
    let mut tiny = [0u8; 8];
    let mut out_len = 0usize;
    let mut out_af = 0i32;
    let rc_small = unsafe {
        nexus_host_tunnel_pop_inbound(h, tiny.as_mut_ptr(), tiny.len(), &mut out_len, &mut out_af)
    };
    assert!(rc_small < 0, "Undersized buffer must fail closed without dropping packet");
    assert_eq!(out_len, 28);

    let mut scratch = [0u8; 128];
    let rc_pop = unsafe {
        nexus_host_tunnel_pop_inbound(
            h,
            scratch.as_mut_ptr(),
            scratch.len(),
            &mut out_len,
            &mut out_af,
        )
    };
    assert_eq!(rc_pop, 0);
    assert_eq!(out_af, 2);
    assert_eq!(&scratch[..out_len], ipv4_pkt.as_slice());

    // Empty queue returns 1
    let rc_empty = unsafe {
        nexus_host_tunnel_pop_inbound(
            h,
            scratch.as_mut_ptr(),
            scratch.len(),
            &mut out_len,
            &mut out_af,
        )
    };
    assert_eq!(rc_empty, 1);

    // 7. Network transition (`wifi` -> `cellular`) records state and emits PollEvents notification!
    let tr = b"cellular";
    assert_eq!(
        unsafe { nexus_host_tunnel_notify_network_transition(h, tr.as_ptr(), tr.len()) },
        0
    );
    let snap = host_tunnel_snapshot(h).unwrap();
    assert!(snap.attached);
    assert_eq!(snap.last_transport.as_deref(), Some("cellular"));
    assert_eq!(snap.network_transitions, 1);

    let poll_req =
        encode_host_frame(HostOpCode::PollEvents, HostAbiStatus::Ok, 9, HOST_FLAG_JSON, b"{}");
    let poll_resp = dispatch_host_binary_frame(h, &poll_req);
    let (phdr, pbody) = decode_host_frame(&poll_resp).unwrap();
    assert_eq!(phdr.status, 0);
    assert!(
        String::from_utf8_lossy(pbody).contains("tunnel.network_transition"),
        "Network transition must emit observable host event: {}",
        String::from_utf8_lossy(pbody)
    );

    // 8. Canonical single-DB (`nexus.db`) AuthorizedDbQuery works and persists on disk!
    let db_req = encode_host_frame(
        HostOpCode::AuthorizedDbQuery,
        HostAbiStatus::Ok,
        10,
        HOST_FLAG_JSON,
        serde_json::to_vec(&serde_json::json!({
            "ns": "mobile",
            "db": "app",
            "surql": "CREATE note:1 SET text = 'canonical-nexus-db';"
        }))
        .unwrap()
        .as_slice(),
    );
    let db_resp = dispatch_host_binary_frame(h, &db_req);
    let (dhdr, dbody) = decode_host_frame(&db_resp).unwrap();
    assert_eq!(dhdr.status, 0, "AuthorizedDbQuery failed: {}", String::from_utf8_lossy(dbody));
    assert!(db_path.exists(), "Canonical nexus.db file must exist on disk");

    // 9. Clean idempotent detach + adapter unregister + shutdown
    assert_eq!(nexus_host_tunnel_detach(h), 0);
    assert_eq!(nexus_host_tunnel_detach(h), 0);
    assert!(!host_tunnel_snapshot(h).unwrap().attached);
    assert_eq!(nexus_io::ffi::nexus_host_unregister_adapter(h), 0);
    assert_eq!(nexus_host_shutdown(h), 0);
}

#[test]
fn m1_adapter_unregister_and_os_capability_layer_separation() {
    use nexus_io::ffi::{
        nexus_host_register_adapter, nexus_host_unregister_adapter, NexusPlatformAdapterVTable,
        NEXUS_HOST_ABI_VERSION,
    };
    use std::ffi::c_void;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static INVOCATIONS: AtomicUsize = AtomicUsize::new(0);

    unsafe extern "C" fn mock_invoke(
        _user_data: *mut c_void,
        op_ptr: *const u8,
        op_len: usize,
        _payload_ptr: *const u8,
        _payload_len: usize,
        out_ptr: *mut *mut u8,
        out_len: *mut usize,
    ) -> i32 {
        INVOCATIONS.fetch_add(1, Ordering::SeqCst);
        let op = std::str::from_utf8(std::slice::from_raw_parts(op_ptr, op_len)).unwrap_or("");
        if op == "os.haptics" || op == "os.clipboard.write" {
            let body = serde_json::to_vec(&serde_json::json!({ "ok": true, "op": op })).unwrap();
            let mut boxed = body.into_boxed_slice();
            *out_len = boxed.len();
            *out_ptr = boxed.as_mut_ptr();
            std::mem::forget(boxed);
            0
        } else {
            -1 // Fail closed on unrecognized ops
        }
    }

    unsafe extern "C" fn mock_free(_user_data: *mut c_void, ptr: *mut u8, len: usize) {
        if !ptr.is_null() && len > 0 {
            let _ = Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len));
        }
    }

    let cfg = serde_json::json!({
        "app_id": "io.aerea.nexus.m1.test",
        "granted_capabilities": ["hw.info", "os.ui", "os.clipboard"]
    });
    let cfg_bytes = serde_json::to_vec(&cfg).unwrap();
    let h = unsafe { nexus_host_init(cfg_bytes.as_ptr(), cfg_bytes.len()) } as u64;
    assert!(h > 0);

    let name = b"android-m1-mock";
    let vtable = NexusPlatformAdapterVTable {
        abi_version: NEXUS_HOST_ABI_VERSION,
        target_platform: 3,
        adapter_name_ptr: name.as_ptr(),
        adapter_name_len: name.len(),
        user_data: std::ptr::null_mut(),
        invoke_native: Some(mock_invoke),
        check_consent: None,
        request_consent: None,
        free_result: Some(mock_free),
    };
    assert_eq!(unsafe { nexus_host_register_adapter(h, vtable) }, 0);

    // 1. Real InvokeOsCapability (`os.haptics` & `os.clipboard.write`) routes to adapter!
    let before = INVOCATIONS.load(Ordering::SeqCst);
    let haptics_req = encode_host_frame(
        HostOpCode::InvokeOsCapability,
        HostAbiStatus::Ok,
        101,
        HOST_FLAG_JSON,
        br#"{"op":"os.haptics","payload":{"style":"medium"}}"#,
    );
    let resp = dispatch_host_binary_frame(h, &haptics_req);
    let (hdr, body) = decode_host_frame(&resp).unwrap();
    assert_eq!(hdr.status, 0, "os.haptics failed: {}", String::from_utf8_lossy(body));
    assert_eq!(INVOCATIONS.load(Ordering::SeqCst), before + 1);

    // 2. Unrecognized op fails closed (never fake ok)
    let bad_req = encode_host_frame(
        HostOpCode::InvokeOsCapability,
        HostAbiStatus::Ok,
        102,
        HOST_FLAG_JSON,
        br#"{"op":"os.unknown_op","payload":{}}"#,
    );
    let bad_resp = dispatch_host_binary_frame(h, &bad_req);
    let (bhdr, _) = decode_host_frame(&bad_resp).unwrap();
    assert_ne!(bhdr.status, 0, "Unrecognized os.* op must fail closed");

    // 3. Unregister adapter detaches mock cleanly and restores default built-in Rust adapter
    assert_eq!(nexus_host_unregister_adapter(h), 0);
    let caps_req = encode_host_frame(
        HostOpCode::PlatformCapabilities,
        HostAbiStatus::Ok,
        103,
        HOST_FLAG_JSON,
        b"{}",
    );
    let caps_resp = dispatch_host_binary_frame(h, &caps_req);
    let (chdr, cbody) = decode_host_frame(&caps_resp).unwrap();
    assert_eq!(chdr.status, 0);
    assert!(
        !String::from_utf8_lossy(cbody).contains("android-m1-mock"),
        "Unregistered adapter must no longer be active: {}",
        String::from_utf8_lossy(cbody)
    );

    assert_eq!(nexus_host_shutdown(h), 0);
}
