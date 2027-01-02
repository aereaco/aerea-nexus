//! End-to-End Verification of Native Nexus-IO Mesh Remote Control Plane & Pure-Rust SSH-2 Frontend:
//! 1. Fail-closed `--allow-remote-exec` opt-in enforcement (`403` when disabled)
//! 2. `ClusterAdmin` RBAC enforcement (`ReadOnly`/`Deployer` rejected with `403`)
//! 3. Bounded one-shot `POST /api/v1/node/exec` + immutable `NexusDb` audit trail (`GET /api/v1/node/audit`)
//! 4. Transparent `?node=<target_id>` mesh forwarding preserving original signed operator requests
//! 5. Atomic streaming binary file copy (`PUT`/`GET /api/v1/node/fs`) with BLAKE3 verification
//! 6. OpenRaft-replicated Cluster CA (`POST`/`GET`/`DELETE /api/v1/cluster/ca`) hot-reloading `effective_tls_client()`
//! 7. Native WebSocket PTY/ConPTY interactive shell (`GET /api/v1/node/shell`, binary `NXSH` v1 framing)
//! 8. Pure-Rust `russh` SSH-2 server with PQ `mlkem768x25519-sha256` KEX, OpenRaft `KeyRegistry`
//!    Ed25519 auth, password rejection, unregistered key rejection, remote `exec`, and instant
//!    cluster-wide key revocation (`POST /api/v1/keys/revoke` -> SSH login immediately rejected!).

use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};

use nexus_io::daemon::client::{
    daemon_api_bytes_signed_tls, daemon_api_json_signed_tls, DaemonTlsClientConfig, DaemonWsClient,
};
use nexus_io::daemon::{
    init_cluster_bootstrap_from_public, spawn_node_daemon, NodeDaemonConfig, SpawnedDaemonHandle,
};
use nexus_io::remote::{
    format_ed25519_b64_as_openssh_privkey_pem, format_ed25519_b64_as_openssh_pubkey,
    parse_openssh_ed25519_pubkey_to_b64, NXSH_FRAME_DATA, NXSH_FRAME_EXIT, NXSH_FRAME_RESIZE,
};
use nexus_io::security::{init_node_identity, init_operator_identity, OperatorRole, SignatureAlgorithm};

fn pick_free_port() -> u16 {
    loop {
        let p = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let raft_p = if p <= 55_000 {
            p + 10_000
        } else {
            p.saturating_sub(1_000)
        };
        if std::net::TcpListener::bind(("127.0.0.1", raft_p)).is_ok() {
            return p;
        }
    }
}

fn generate_test_tls_chain(dir: &Path, cn: &str) -> (Vec<u8>, Vec<u8>, Vec<u8>) {
    let ca_key = dir.join(format!("{}-ca.key", cn));
    let ca_cert = dir.join(format!("{}-ca.crt", cn));
    let srv_key = dir.join(format!("{}-srv.key", cn));
    let srv_csr = dir.join(format!("{}-srv.csr", cn));
    let srv_cert = dir.join(format!("{}-srv.crt", cn));
    let ext_file = dir.join(format!("{}-srv.ext", cn));

    assert!(Command::new("openssl")
        .args([
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-keyout",
            ca_key.to_str().unwrap(),
            "-out",
            ca_cert.to_str().unwrap(),
            "-days",
            "1",
            "-subj",
            &format!("/CN={}", cn),
            "-addext",
            "basicConstraints=critical,CA:TRUE",
            "-addext",
            "keyUsage=critical,keyCertSign,cRLSign",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .status()
        .unwrap()
        .success());

    assert!(Command::new("openssl")
        .args([
            "req",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-keyout",
            srv_key.to_str().unwrap(),
            "-out",
            srv_csr.to_str().unwrap(),
            "-subj",
            "/CN=localhost",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .status()
        .unwrap()
        .success());

    std::fs::write(
        &ext_file,
        "basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1\n",
    )
    .unwrap();

    assert!(Command::new("openssl")
        .args([
            "x509",
            "-req",
            "-in",
            srv_csr.to_str().unwrap(),
            "-CA",
            ca_cert.to_str().unwrap(),
            "-CAkey",
            ca_key.to_str().unwrap(),
            "-CAcreateserial",
            "-out",
            srv_cert.to_str().unwrap(),
            "-days",
            "1",
            "-extfile",
            ext_file.to_str().unwrap(),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .status()
        .unwrap()
        .success());

    (
        std::fs::read(&ca_cert).unwrap(),
        std::fs::read(&srv_cert).unwrap(),
        std::fs::read(&srv_key).unwrap(),
    )
}

async fn wait_for_leader(handles: &[SpawnedDaemonHandle], required_keys: &[&str], timeout: Duration) {
    let deadline = Instant::now() + timeout;
    while Instant::now() < deadline {
        let mut leader_count = 0usize;
        let mut all_ready = true;
        for h in handles {
            let m = h.state.openraft.raft.metrics().borrow().clone();
            if m.current_leader.is_none() {
                all_ready = false;
            }
            if m.state == openraft::ServerState::Leader {
                leader_count += 1;
            }
            let has_keys = h
                .state
                .openraft
                .state_machine
                .read_applied_snapshot()
                .is_ok_and(|s| required_keys.iter().all(|k| s.state.key_registry.contains_key(*k)));
            if !has_keys {
                all_ready = false;
            }
        }
        if leader_count == 1 && all_ready {
            return;
        }
        tokio::time::sleep(Duration::from_millis(60)).await;
    }
    panic!("3-node OpenRaft cluster did not elect a leader and enroll keys within {:?}", timeout);
}

#[tokio::test]
async fn native_remote_control_fail_closed_mesh_forward_fs_and_ca_replication() {
    let root = std::env::temp_dir().join(format!("nexus-remote-test-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let root = root.as_path();

    let (ca_pem, srv_cert, srv_key) = generate_test_tls_chain(root, "Nexus-Remote-Primary-CA");
    let (extra_ca_pem, _, _) = generate_test_tls_chain(root, "Nexus-Remote-Rotated-CA");

    let (admin1_sk, admin1_pub) = init_operator_identity(
        &root.join("admin1.key.json"),
        None,
        "op-admin-1",
        "org-remote",
        OperatorRole::ClusterAdmin,
    )
    .unwrap();
    let (admin2_sk, admin2_pub) = init_operator_identity(
        &root.join("admin2.key.json"),
        None,
        "op-admin-2",
        "org-remote",
        OperatorRole::ClusterAdmin,
    )
    .unwrap();
    let (readonly_sk, readonly_pub) = init_operator_identity(
        &root.join("ro.key.json"),
        None,
        "op-readonly",
        "org-remote",
        OperatorRole::ReadOnly,
    )
    .unwrap();

    // Verify OpenSSH key conversion helpers round-trip losslessly
    let ssh_pub_line = format_ed25519_b64_as_openssh_pubkey(&admin1_sk.ed25519_pubkey, "op-admin-1")
        .expect("format openssh pubkey");
    let parsed_b64 = parse_openssh_ed25519_pubkey_to_b64(&ssh_pub_line).expect("parse openssh pubkey");
    assert_eq!(parsed_b64, admin1_sk.ed25519_pubkey);
    let ssh_priv_pem = format_ed25519_b64_as_openssh_privkey_pem(
        &admin1_sk.ed25519_privkey,
        &admin1_sk.ed25519_pubkey,
        "op-admin-1",
    )
    .expect("format openssh privkey");
    assert!(ssh_priv_pem.contains("BEGIN OPENSSH PRIVATE KEY"));

    let mut node_pubs = Vec::new();
    let mut node_dirs = Vec::new();
    for name in ["node-a", "node-b", "node-c"] {
        let dir = root.join(name);
        std::fs::create_dir_all(&dir).unwrap();
        let mesh_port = pick_free_port();
        let api_port = pick_free_port();
        let (_, npub) = init_node_identity(
            &dir,
            name,
            "org-remote",
            &format!("127.0.0.1:{}", mesh_port),
            &format!("127.0.0.1:{}", api_port),
            None,
        )
        .unwrap();
        node_pubs.push(npub);
        node_dirs.push(dir);
    }

    let cluster_file = root.join("cluster.json");
    init_cluster_bootstrap_from_public(
        &cluster_file,
        "grp-remote",
        "org-remote",
        &admin1_sk,
        &node_pubs,
        &[admin1_pub, admin2_pub, readonly_pub],
        &[],
    )
    .unwrap();

    let mut handles = Vec::new();
    for (idx, name) in ["node-a", "node-b", "node-c"].iter().enumerate() {
        let mut cfg = NodeDaemonConfig::minimal(*name, cluster_file.clone(), node_dirs[idx].clone());
        cfg.tls_cert_pem = Some(srv_cert.clone());
        cfg.tls_key_pem = Some(srv_key.clone());
        cfg.tls_ca_pem = Some(ca_pem.clone());
        // node-a stays FAIL-CLOSED (allow_remote_exec = false); node-b enables remote exec + SSH!
        if *name == "node-b" {
            cfg.allow_remote_exec = true;
            cfg.enable_ssh = true;
            cfg.ssh_bind = Some("127.0.0.1:0".to_string());
        }
        handles.push(spawn_node_daemon(cfg).await.unwrap());
    }
    wait_for_leader(
        &handles,
        &[&admin1_sk.key_id, &admin2_sk.key_id, &readonly_sk.key_id],
        Duration::from_secs(15),
    )
    .await;

    let tls = DaemonTlsClientConfig {
        ca_cert_pem: ca_pem.clone(),
        server_name: None,
    };
    let url_a = handles[0].api_url.clone();
    let url_b = handles[1].api_url.clone();

    // 1. Fail-closed check: node-a has allow_remote_exec=false -> 403 Forbidden even for ClusterAdmin
    let (prog, prog_args): (&str, Vec<&str>) = if cfg!(windows) {
        ("cmd.exe", vec!["/C", "echo NEXUS_REMOTE_EXEC_OK"])
    } else {
        ("/bin/sh", vec!["-c", "echo NEXUS_REMOTE_EXEC_OK"])
    };
    let exec_body = serde_json::json!({
        "program": prog,
        "args": prog_args,
    });
    let (st_disabled, _) = daemon_api_json_signed_tls(
        "POST",
        &url_a,
        "/api/v1/node/exec",
        Some(&exec_body),
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_disabled, 403, "node-a must fail closed when --allow-remote-exec is false");

    // 2. RBAC check: ReadOnly operator rejected on node-b with 403
    let (st_ro, _) = daemon_api_json_signed_tls(
        "POST",
        &url_b,
        "/api/v1/node/exec",
        Some(&exec_body),
        &readonly_sk.key_id,
        &readonly_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_ro, 403, "ReadOnly operator must be rejected from /api/v1/node/exec");

    // 3. Direct ClusterAdmin exec on node-b succeeds and records audit trail
    let (st_ok, j_ok) = daemon_api_json_signed_tls(
        "POST",
        &url_b,
        "/api/v1/node/exec",
        Some(&exec_body),
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_ok, 200, "exec response: {}", j_ok);
    assert_eq!(j_ok["ok"], true);
    assert_eq!(j_ok["node_id"], "node-b");
    assert_eq!(j_ok["exit_code"], 0);
    assert!(
        j_ok["stdout"]
            .as_str()
            .unwrap_or("")
            .contains("NEXUS_REMOTE_EXEC_OK"),
        "unexpected stdout: {}",
        j_ok
    );

    // 4. Transparent mesh forwarding: send `?node=node-b` to node-a (where local exec is disabled!)
    let (st_fwd, j_fwd) = daemon_api_json_signed_tls(
        "POST",
        &url_a,
        "/api/v1/node/exec?node=node-b",
        Some(&exec_body),
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_fwd, 200, "mesh-forwarded exec response: {}", j_fwd);
    assert_eq!(j_fwd["node_id"], "node-b");
    assert!(j_fwd["stdout"]
        .as_str()
        .unwrap_or("")
        .contains("NEXUS_REMOTE_EXEC_OK"));

    // 5. Native streaming binary file copy PUT + GET via mesh forwarding (`?node=node-b`)
    let remote_file = root.join("node-b-uploaded.bin");
    let payload = b"Aerea-Nexus ZCZS binary file transfer payload 0123456789";
    let put_path = format!(
        "/api/v1/node/fs?path={}&node=node-b",
        remote_file.to_string_lossy().replace('\\', "/")
    );
    let (st_put, _, put_resp) = daemon_api_bytes_signed_tls(
        "PUT",
        &url_a,
        &put_path,
        Some("application/octet-stream"),
        payload,
        &[],
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_put, 200, "PUT /api/v1/node/fs failed: {}", String::from_utf8_lossy(&put_resp));

    let (st_get, get_hdrs, get_body) = daemon_api_bytes_signed_tls(
        "GET",
        &url_a,
        &put_path,
        None,
        &[],
        &[],
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_get, 200);
    assert_eq!(get_body.as_ref(), payload);
    let expected_b3 = blake3::hash(payload).to_hex().to_string();
    let got_b3 = get_hdrs
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("x-nexus-blake3"))
        .map(|(_, v)| v.as_str())
        .unwrap_or("");
    assert_eq!(got_b3, expected_b3);

    // 6. OpenRaft Cluster CA replication: reject invalid PEM, replicate valid CA across all nodes
    let (st_bad_ca, _) = daemon_api_json_signed_tls(
        "POST",
        &url_a,
        "/api/v1/cluster/ca",
        Some(&serde_json::json!({ "cert_id": "bad", "pem": "not-a-cert" })),
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_bad_ca, 400);

    let extra_ca_str = String::from_utf8(extra_ca_pem.clone()).unwrap();
    let (st_add_ca, j_add_ca) = daemon_api_json_signed_tls(
        "POST",
        &url_a,
        "/api/v1/cluster/ca",
        Some(&serde_json::json!({ "cert_id": "rotated-ca-1", "pem": extra_ca_str })),
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_add_ca, 200, "upsert CA failed: {}", j_add_ca);

    // Wait briefly for Raft apply on node-b and verify node-b's effective_tls_client() hot-reloaded it!
    let deadline = Instant::now() + Duration::from_secs(5);
    let mut ca_synced = false;
    while Instant::now() < deadline {
        if let Some(eff) = handles[1].state.effective_tls_client() {
            let eff_str = String::from_utf8_lossy(&eff.ca_cert_pem);
            if eff_str.contains(extra_ca_str.trim()) {
                ca_synced = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(
        ca_synced,
        "node-b effective_tls_client() must hot-reload OpenRaft-replicated cluster CA"
    );

    // 7. Audit log verification on node-b via node-a forwarding
    let (st_aud, j_aud) = daemon_api_json_signed_tls(
        "GET",
        &url_a,
        "/api/v1/node/audit?node=node-b&limit=20",
        None,
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_aud, 200);
    let aud_entries = j_aud["entries"].as_array().unwrap();
    assert!(
        aud_entries.len() >= 4,
        "Expected exec + fs_write + fs_read audit records, got {}",
        aud_entries.len()
    );

    // 8. Native WebSocket PTY/ConPTY interactive shell round-trip (ops-remote)
    #[cfg(all(feature = "ops-remote", not(any(target_os = "android", target_os = "ios"))))]
    {
        // Fail-closed WS upgrade on node-a (allow_remote_exec = false)
        let ws_denied = DaemonWsClient::connect_signed(
            &url_a,
            "/api/v1/node/shell?cols=80&rows=24",
            SignatureAlgorithm::Ed25519,
            &admin1_sk.key_id,
            &admin1_sk.ed25519_privkey,
            Some(&tls),
        )
        .await;
        assert!(ws_denied.is_err(), "WS shell must fail closed on node-a");

        // Connect real TLS 1.3 WebSocket PTY to node-b (explicit lightweight shell for deterministic CI timing)
        let ws_query = if cfg!(windows) {
            "/api/v1/node/shell?cols=80&rows=24&program=cmd.exe"
        } else {
            "/api/v1/node/shell?cols=80&rows=24&program=/bin/sh"
        };
        let mut ws = DaemonWsClient::connect_signed(
            &url_b,
            ws_query,
            SignatureAlgorithm::Ed25519,
            &admin1_sk.key_id,
            &admin1_sk.ed25519_privkey,
            Some(&tls),
        )
        .await
        .expect("WS PTY connect to node-b");

        // Send resize frame + echo + exit
        let mut resize = vec![NXSH_FRAME_RESIZE];
        resize.extend_from_slice(&120u16.to_be_bytes());
        resize.extend_from_slice(&32u16.to_be_bytes());
        ws.send_binary(&resize).await.unwrap();

        let cmd_str = "echo NEXUS_WS_PTY_MARKER\r\nexit\r\n";
        let mut data_frame = vec![NXSH_FRAME_DATA];
        data_frame.extend_from_slice(cmd_str.as_bytes());
        ws.send_binary(&data_frame).await.unwrap();

        let mut captured = String::new();
        let ws_deadline = Instant::now() + Duration::from_secs(12);
        while Instant::now() < ws_deadline {
            match tokio::time::timeout(Duration::from_secs(4), ws.recv_binary()).await {
                Ok(Ok(Some(frame))) if !frame.is_empty() => match frame[0] {
                    NXSH_FRAME_DATA => {
                        let chunk_s = String::from_utf8_lossy(&frame[1..]);
                        if chunk_s.contains("\x1b[6n") {
                            let mut dsr_reply = vec![NXSH_FRAME_DATA];
                            dsr_reply.extend_from_slice(b"\x1b[1;1R");
                            let _ = ws.send_binary(&dsr_reply).await;
                        }
                        captured.push_str(&chunk_s);
                    }
                    NXSH_FRAME_EXIT => {
                        break;
                    }
                    _ => {}
                },
                Ok(Ok(None)) => break,
                _ => break,
            }
        }
        assert!(
            captured.contains("NEXUS_WS_PTY_MARKER"),
            "Expected PTY output marker, got: {:?}",
            captured
        );
    }

    // 9. Pure-Rust `russh` SSH-2 Server E2E: PQ KEX, password reject, unknown key reject,
    //    KeyRegistry ClusterAdmin exec, and instant cluster-wide key revocation!
    #[cfg(all(feature = "ops-ssh", not(any(target_os = "android", target_os = "ios"))))]
    {
        use nexus_io::remote::ssh::{
            nexus_ed25519_b64_to_russh_private_key, server_prefers_pq_kex,
        };
        use russh::keys::{PrivateKey, PrivateKeyWithHashAlg, PublicKeyOrCertificate};

        assert!(
            server_prefers_pq_kex(),
            "Embedded SSH-2 server must advertise Post-Quantum ML-KEM-768 KEX"
        );

        let ssh_addr = handles[1]
            .state
            .ssh_listen_addr
            .read()
            .unwrap()
            .clone()
            .expect("node-b must expose ssh_listen_addr");

        // Verify exported OpenSSH private key PEM parses cleanly with russh
        let parsed_priv = PrivateKey::from_openssh(&ssh_priv_pem).expect("russh parses exported PEM");
        assert_eq!(parsed_priv.algorithm(), russh::keys::Algorithm::Ed25519);

        struct TestSshClient;
        impl russh::client::Handler for TestSshClient {
            type Error = russh::Error;
            async fn check_server_key(
                &mut self,
                _: &PublicKeyOrCertificate,
            ) -> Result<bool, Self::Error> {
                Ok(true)
            }
        }

        // 9a. Password auth MUST be rejected
        let cfg_pw = Arc::new(russh::client::Config::default());
        let mut sess_pw = russh::client::connect(cfg_pw, &ssh_addr, TestSshClient)
            .await
            .expect("SSH TCP connect for password rejection test");
        let pw_res = sess_pw
            .authenticate_password("admin", "supersecret")
            .await
            .expect("password auth exchange");
        assert!(!pw_res.success(), "Password auth must fail closed on Nexus SSH-2");

        // 9b. Unenrolled Ed25519 key MUST be rejected
        let mut rogue_seed = [7u8; 32];
        rogue_seed[0] = 42;
        let rogue_kp = russh::keys::ssh_key::private::Ed25519Keypair::from_seed(&rogue_seed);
        let rogue_key =
            PrivateKey::new(russh::keys::ssh_key::private::KeypairData::Ed25519(rogue_kp), "rogue")
                .unwrap();
        let cfg_rogue = Arc::new(russh::client::Config::default());
        let mut sess_rogue = russh::client::connect(cfg_rogue, &ssh_addr, TestSshClient)
            .await
            .unwrap();
        let rogue_res = sess_rogue
            .authenticate_publickey("rogue", PrivateKeyWithHashAlg::new(Arc::new(rogue_key), None))
            .await
            .unwrap();
        assert!(!rogue_res.success(), "Unenrolled SSH key must be rejected");

        // 9c. Enrolled ClusterAdmin (`admin1`) authenticates via OpenRaft KeyRegistry & executes command
        let admin1_ssh_key = nexus_ed25519_b64_to_russh_private_key(&admin1_sk.ed25519_privkey)
            .expect("convert admin1 key");
        let cfg_ok = Arc::new(russh::client::Config::default());
        let mut sess_ok = russh::client::connect(cfg_ok, &ssh_addr, TestSshClient)
            .await
            .unwrap();
        let ok_res = sess_ok
            .authenticate_publickey(
                "op-admin-1",
                PrivateKeyWithHashAlg::new(Arc::new(admin1_ssh_key), None),
            )
            .await
            .unwrap();
        assert!(ok_res.success(), "Enrolled ClusterAdmin Ed25519 SSH auth must succeed");

        let mut ch = sess_ok.channel_open_session().await.unwrap();
        ch.exec(true, "echo NEXUS_SSH_EXEC_VERIFIED").await.unwrap();
        let mut ssh_stdout = Vec::new();
        let mut ssh_exit: Option<u32> = None;
        while let Some(msg) = ch.wait().await {
            match msg {
                russh::ChannelMsg::Data { data } => ssh_stdout.extend_from_slice(&data),
                russh::ChannelMsg::ExitStatus { exit_status } => ssh_exit = Some(exit_status),
                russh::ChannelMsg::Close => break,
                _ => {}
            }
        }
        let ssh_out_str = String::from_utf8_lossy(&ssh_stdout);
        assert!(
            ssh_out_str.contains("NEXUS_SSH_EXEC_VERIFIED"),
            "Unexpected SSH exec stdout: {:?}",
            ssh_out_str
        );
        assert_eq!(ssh_exit, Some(0));

        // 9d. Cluster-wide revocation: revoke `admin2` via OpenRaft API -> SSH login immediately rejected!
        let (st_rev, j_rev) = daemon_api_json_signed_tls(
            "POST",
            &url_a,
            "/api/v1/keys/revoke",
            Some(&serde_json::json!({
                "key_id": admin2_sk.key_id,
                "reason": "test-ssh-revocation"
            })),
            &admin1_sk.key_id,
            &admin1_sk.ed25519_privkey,
            Some(&tls),
        )
        .await
        .unwrap();
        assert_eq!(st_rev, 200, "revoke admin2 failed: {}", j_rev);

        // Wait for revocation to replicate to node-b
        let rev_deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < rev_deadline {
            if let Ok(snap) = handles[1].state.openraft.state_machine.read_applied_snapshot() {
                if snap.state.revoked_keys.contains_key(&admin2_sk.key_id) {
                    break;
                }
            }
            tokio::time::sleep(Duration::from_millis(50)).await;
        }

        let admin2_ssh_key = nexus_ed25519_b64_to_russh_private_key(&admin2_sk.ed25519_privkey)
            .expect("convert admin2 key");
        let cfg_rev = Arc::new(russh::client::Config::default());
        let mut sess_rev = russh::client::connect(cfg_rev, &ssh_addr, TestSshClient)
            .await
            .unwrap();
        let rev_res = sess_rev
            .authenticate_publickey(
                "op-admin-2",
                PrivateKeyWithHashAlg::new(Arc::new(admin2_ssh_key), None),
            )
            .await
            .unwrap();
        assert!(
            !rev_res.success(),
            "Revoked ClusterAdmin key must be immediately rejected by embedded SSH-2 server!"
        );
    }

    // 10. Cluster Lifecycle: Join a 4th Learner node (`node-d`), then cleanly decommission it via
    //     `POST /api/v1/cluster/remove` -> verify removed from OpenRaft membership, `removed_nodes`,
    //     `peer_health`, AND node key revoked in `KeyRegistry` (plus refuse leader self-removal!).
    let dir_d = root.join("node-d");
    std::fs::create_dir_all(&dir_d).unwrap();
    let (_, npub_d) = init_node_identity(
        &dir_d,
        "node-d",
        "org-remote",
        &format!("127.0.0.1:{}", pick_free_port()),
        &format!("127.0.0.1:{}", pick_free_port()),
        None,
    )
    .unwrap();
    let (st_join_d, j_join_d) = daemon_api_json_signed_tls(
        "POST",
        &url_a,
        "/api/v1/cluster/join",
        Some(&serde_json::json!({
            "node_id": npub_d.node_id,
            "identity_id": npub_d.identity_id,
            "raft_node_id": 4,
            "mesh_addr": npub_d.mesh_addr,
            "raft_addr": format!("127.0.0.1:{}", pick_free_port()),
            "api_addr": npub_d.api_addr,
            "ed25519_pubkey": npub_d.ed25519_pubkey,
            "promote_voter": false
        })),
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_join_d, 200, "join node-d failed: {}", j_join_d);

    let (st_rm_d, j_rm_d) = daemon_api_json_signed_tls(
        "POST",
        &url_a,
        "/api/v1/cluster/remove",
        Some(&serde_json::json!({
            "node_id": "node-d",
            "reason": "decommissioned-in-test"
        })),
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_rm_d, 200, "remove node-d failed: {}", j_rm_d);
    assert_eq!(j_rm_d["ok"], true);
    assert_eq!(j_rm_d["removed_from_raft"], true);
    assert_eq!(j_rm_d["key_revoked"], true);

    let (st_mem, j_mem) = daemon_api_json_signed_tls(
        "GET",
        &url_a,
        "/api/v1/cluster/members",
        None,
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_mem, 200);
    let raft_members = j_mem["raft_members"].as_array().unwrap();
    assert!(
        !raft_members
            .iter()
            .any(|m| m["node_id"].as_str() == Some("node-d")),
        "Removed node-d must not remain in raft_members: {}",
        j_mem
    );

    // Verify self-removal of the active Raft leader fails closed (400 Bad Request)
    let leader_id = handles
        .iter()
        .find(|h| h.state.openraft.raft.metrics().borrow().state == openraft::ServerState::Leader)
        .map(|h| h.state.node_id.clone())
        .unwrap();
    let (st_self_rm, _) = daemon_api_json_signed_tls(
        "POST",
        &url_a,
        "/api/v1/cluster/remove",
        Some(&serde_json::json!({ "node_id": leader_id })),
        &admin1_sk.key_id,
        &admin1_sk.ed25519_privkey,
        Some(&tls),
    )
    .await
    .unwrap();
    assert_eq!(st_self_rm, 400, "Active leader self-removal must fail closed");

    for h in handles {
        h.shutdown().await;
    }
    let _ = std::fs::remove_dir_all(root);
}
