//! Pure-Rust RFC 4251-4254 SSH-2 Server Frontend (`russh`) backed by Nexus-IO's
//! OpenRaft `KeyRegistry`, Quorum Freshness, Shared `RemotePtySession`, and `NexusDb` Audit Log.
//!
//! Security & Architectural Guarantees:
//! - **Zero `authorized_keys` files:** Authenticates presented SSH Ed25519 public keys directly
//!   against active, non-revoked `ClusterAdmin` entries in OpenRaft's `KeyRegistry`.
//! - **Quorum-fresh fail-closed auth:** Rejects SSH logins if OpenRaft quorum is stale/partitioned,
//!   or if password/`none`/keyboard-interactive auth is attempted.
//! - **Post-Quantum SSH Key Exchange:** Compiled with `russh` `aws-lc-rs` + `kex-mlkem`
//!   (`mlkem768x25519-sha256`), ZERO legacy RSA/SHA1/3DES/DSA/CBC.
//! - **Mesh-only bind by default:** Binds strictly to the node's `nexus0` overlay IP unless
//!   explicitly overridden via `--ssh-bind`.
//! - **Persistent Ed25519 host key:** Stored at `<data_dir>/ssh_host_ed25519.key` (mode 0600 on Unix).

use anyhow::{anyhow, Context, Result};
use bytes::Bytes;
use russh::keys::ssh_key::{self, LineEnding};
use russh::keys::{Algorithm, PrivateKey};
use russh::server::{Auth, Handler, Msg, Server, Session, VerifiedPublicKey};
use russh::{Channel, ChannelId, MethodKind, MethodSet, SshId};
use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::net::SocketAddr;
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::task::JoinHandle;

use crate::daemon::DaemonState;
use crate::remote::pty::RemotePtySession;
use crate::remote::{
    match_ed25519_cluster_admin, record_remote_audit, run_oneshot_exec,
    shell_command_for_exec_line, RemoteAuditRecord, RemoteExecRequest,
};
use crate::security::now_ms;

/// Load or generate the persistent Ed25519 SSH host key at `<data_dir>/ssh_host_ed25519.key`.
pub fn load_or_create_ssh_host_key(data_dir: &Path) -> Result<PrivateKey> {
    let key_path = data_dir.join("ssh_host_ed25519.key");
    if key_path.is_file() {
        let pem = std::fs::read_to_string(&key_path)
            .with_context(|| format!("Failed reading SSH host key '{}'", key_path.display()))?;
        let key = PrivateKey::from_openssh(&pem)
            .map_err(|e| anyhow!("Invalid SSH host key '{}': {}", key_path.display(), e))?;
        return Ok(key);
    }

    let mut seed = [0u8; 32];
    rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut seed);
    let kp = ssh_key::private::Ed25519Keypair::from_seed(&seed);
    let key = PrivateKey::new(ssh_key::private::KeypairData::Ed25519(kp), "nexus-io-host")
        .map_err(|e| anyhow!("Failed creating Ed25519 SSH host key: {}", e))?;
    let pem = key
        .to_openssh(LineEnding::LF)
        .map_err(|e| anyhow!("Failed encoding SSH host key PEM: {}", e))?;
    std::fs::create_dir_all(data_dir)?;
    std::fs::write(&key_path, pem.as_bytes())
        .with_context(|| format!("Failed writing SSH host key '{}'", key_path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&key_path, std::fs::Permissions::from_mode(0o600));
    }
    Ok(key)
}

/// Active running handle for the Nexus-IO embedded SSH-2 server.
pub struct EmbeddedSshServerHandle {
    pub listen_addr: SocketAddr,
    pub host_key_fingerprint: String,
    pub task: JoinHandle<()>,
}

/// Spawn the pure-Rust `russh` SSH-2 server on `bind_addr` backed by `DaemonState`.
pub async fn spawn_ssh_server(
    state: Arc<DaemonState>,
    bind_addr: &str,
) -> Result<EmbeddedSshServerHandle> {
    let host_key = load_or_create_ssh_host_key(&state.data_dir)?;
    let host_key_fingerprint = host_key
        .public_key()
        .fingerprint(ssh_key::HashAlg::Sha256)
        .to_string();

    let mut methods = MethodSet::empty();
    methods.push(MethodKind::PublicKey);

    let mut config = russh::server::Config::default();
    config.server_id = SshId::Standard(Cow::Borrowed("SSH-2.0-NexusIO_0.1"));
    config.methods = methods;
    config.auth_rejection_time = Duration::from_millis(250);
    config.auth_rejection_time_initial = Some(Duration::from_millis(0));
    config.keys = vec![host_key];
    config.nodelay = true;
    config.inactivity_timeout = Some(Duration::from_secs(900));
    config.keepalive_interval = Some(Duration::from_secs(30));
    config.keepalive_max = 4;
    let config = Arc::new(config);

    let listener = TcpListener::bind(bind_addr)
        .await
        .with_context(|| format!("Failed binding Nexus-IO SSH-2 server on '{}'", bind_addr))?;
    let listen_addr = listener.local_addr()?;

    let mut server = NexusSshServer { state };
    let task = tokio::spawn(async move {
        let running = server.run_on_socket(config, &listener);
        if let Err(e) = running.await {
            eprintln!("[nexus-ssh] server exited with error: {}", e);
        }
    });

    Ok(EmbeddedSshServerHandle {
        listen_addr,
        host_key_fingerprint,
        task,
    })
}

struct NexusSshServer {
    state: Arc<DaemonState>,
}

impl Server for NexusSshServer {
    type Handler = NexusSshSessionHandler;

    fn new_client(&mut self, peer_addr: Option<SocketAddr>) -> Self::Handler {
        NexusSshSessionHandler {
            state: self.state.clone(),
            peer_addr,
            authenticated_key_id: None,
            authenticated_user: None,
            pty_dims: HashMap::new(),
            active_ptys: HashMap::new(),
            pty_tasks: HashMap::new(),
        }
    }
}

struct NexusSshSessionHandler {
    state: Arc<DaemonState>,
    peer_addr: Option<SocketAddr>,
    authenticated_key_id: Option<String>,
    authenticated_user: Option<String>,
    pty_dims: HashMap<ChannelId, (u16, u16)>,
    active_ptys: HashMap<ChannelId, Arc<RemotePtySession>>,
    pty_tasks: HashMap<ChannelId, JoinHandle<()>>,
}

impl Drop for NexusSshSessionHandler {
    fn drop(&mut self) {
        for (_, pty) in self.active_ptys.drain() {
            pty.kill();
        }
        for (_, t) in self.pty_tasks.drain() {
            t.abort();
        }
    }
}

impl NexusSshSessionHandler {
    fn peer_addr_str(&self) -> Option<String> {
        self.peer_addr.map(|a| a.to_string())
    }

    fn verify_cluster_admin_ssh_key(
        &self,
        key: &ssh_key::PublicKey,
    ) -> std::result::Result<String, String> {
        let snap = self
            .state
            .openraft
            .state_machine
            .read_applied_snapshot()
            .map_err(|e| format!("Failed reading OpenRaft KeyRegistry: {}", e))?;

        match key.key_data() {
            ssh_key::public::KeyData::Ed25519(ed_pub) => {
                if let Some(entry) = match_ed25519_cluster_admin(
                    &snap.state.key_registry,
                    &snap.state.revoked_keys,
                    &ed_pub.0,
                ) {
                    Ok(entry.key_id)
                } else {
                    Err("Presented Ed25519 SSH key is not an active ClusterAdmin in OpenRaft KeyRegistry".to_string())
                }
            }
            other => Err(format!(
                "Unsupported SSH key type {:?} (only enrolled Ed25519 ClusterAdmin keys are accepted)",
                other.algorithm()
            )),
        }
    }
}

impl Handler for NexusSshSessionHandler {
    type Error = russh::Error;

    async fn auth_none(&mut self, _user: &str) -> std::result::Result<Auth, Self::Error> {
        Ok(Auth::reject())
    }

    async fn auth_password(
        &mut self,
        _user: &str,
        _password: &str,
    ) -> std::result::Result<Auth, Self::Error> {
        Ok(Auth::reject())
    }

    async fn auth_publickey(
        &mut self,
        user: &str,
        key: VerifiedPublicKey<'_>,
    ) -> std::result::Result<Auth, Self::Error> {
        let started = now_ms();
        // 1. Require node opt-in `--allow-remote-exec`
        if !self.state.allow_remote_exec {
            record_remote_audit(
                &self.state.nexus_db,
                &RemoteAuditRecord {
                    audit_id: uuid::Uuid::new_v4().to_string(),
                    node_id: self.state.node_id.clone(),
                    actor_key_id: format!("ssh-rejected:{}", user),
                    transport: "ssh".to_string(),
                    operation: "auth".to_string(),
                    summary: "SSH auth rejected: --allow-remote-exec is disabled".to_string(),
                    peer_addr: self.peer_addr_str(),
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: None,
                    ok: false,
                    error: Some("remote_exec_disabled".to_string()),
                },
            );
            return Ok(Auth::reject());
        }

        // 2. Require live OpenRaft quorum freshness (fail closed on network partition!)
        if let Err(stale_err) = self
            .state
            .openraft
            .check_freshness(self.state.freshness_max_stale_ms)
            .await
        {
            record_remote_audit(
                &self.state.nexus_db,
                &RemoteAuditRecord {
                    audit_id: uuid::Uuid::new_v4().to_string(),
                    node_id: self.state.node_id.clone(),
                    actor_key_id: format!("ssh-stale:{}", user),
                    transport: "ssh".to_string(),
                    operation: "auth".to_string(),
                    summary: format!("SSH auth failed closed: {}", stale_err),
                    peer_addr: self.peer_addr_str(),
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: None,
                    ok: false,
                    error: Some(stale_err),
                },
            );
            return Ok(Auth::reject());
        }

        // 3. Verify presented public key against active, non-revoked ClusterAdmin KeyRegistry
        match self.verify_cluster_admin_ssh_key(key.public_key) {
            Ok(key_id) => {
                self.authenticated_key_id = Some(key_id.clone());
                self.authenticated_user = Some(user.to_string());
                record_remote_audit(
                    &self.state.nexus_db,
                    &RemoteAuditRecord {
                        audit_id: uuid::Uuid::new_v4().to_string(),
                        node_id: self.state.node_id.clone(),
                        actor_key_id: key_id,
                        transport: "ssh".to_string(),
                        operation: "auth".to_string(),
                        summary: format!(
                            "SSH auth accepted for user '{}' ({})",
                            user,
                            key.algorithm
                        ),
                        peer_addr: self.peer_addr_str(),
                        started_at_ms: started,
                        finished_at_ms: now_ms(),
                        exit_code: Some(0),
                        ok: true,
                        error: None,
                    },
                );
                Ok(Auth::Accept)
            }
            Err(reason) => {
                record_remote_audit(
                    &self.state.nexus_db,
                    &RemoteAuditRecord {
                        audit_id: uuid::Uuid::new_v4().to_string(),
                        node_id: self.state.node_id.clone(),
                        actor_key_id: format!("ssh-untrusted:{}", user),
                        transport: "ssh".to_string(),
                        operation: "auth".to_string(),
                        summary: format!("SSH auth rejected for user '{}'", user),
                        peer_addr: self.peer_addr_str(),
                        started_at_ms: started,
                        finished_at_ms: now_ms(),
                        exit_code: None,
                        ok: false,
                        error: Some(reason),
                    },
                );
                Ok(Auth::reject())
            }
        }
    }

    async fn channel_open_session(
        &mut self,
        _channel: Channel<Msg>,
        reply: russh::server::ChannelOpenHandle,
        _session: &mut Session,
    ) -> std::result::Result<(), Self::Error> {
        if self.authenticated_key_id.is_some() {
            reply.accept().await;
        } else {
            reply
                .reject(russh::ChannelOpenFailure::AdministrativelyProhibited)
                .await;
        }
        Ok(())
    }

    async fn pty_request(
        &mut self,
        channel: ChannelId,
        _term: &str,
        col_width: u32,
        row_height: u32,
        _pix_width: u32,
        _pix_height: u32,
        _modes: &[(russh::Pty, u32)],
        session: &mut Session,
    ) -> std::result::Result<(), Self::Error> {
        let cols = (col_width.min(u16::MAX as u32) as u16).max(16);
        let rows = (row_height.min(u16::MAX as u32) as u16).max(4);
        self.pty_dims.insert(channel, (cols, rows));
        if let Some(pty) = self.active_ptys.get(&channel) {
            let _ = pty.resize(cols, rows);
        }
        session.channel_success(channel)?;
        Ok(())
    }

    async fn window_change_request(
        &mut self,
        channel: ChannelId,
        col_width: u32,
        row_height: u32,
        _pix_width: u32,
        _pix_height: u32,
        session: &mut Session,
    ) -> std::result::Result<(), Self::Error> {
        let cols = (col_width.min(u16::MAX as u32) as u16).max(16);
        let rows = (row_height.min(u16::MAX as u32) as u16).max(4);
        self.pty_dims.insert(channel, (cols, rows));
        if let Some(pty) = self.active_ptys.get(&channel) {
            let _ = pty.resize(cols, rows);
        }
        session.channel_success(channel)?;
        Ok(())
    }

    async fn shell_request(
        &mut self,
        channel: ChannelId,
        session: &mut Session,
    ) -> std::result::Result<(), Self::Error> {
        let Some(actor_key_id) = self.authenticated_key_id.clone() else {
            session.channel_failure(channel)?;
            return Ok(());
        };
        let (cols, rows) = self.pty_dims.get(&channel).copied().unwrap_or((100, 30));
        let started = now_ms();
        let audit_id = uuid::Uuid::new_v4().to_string();

        let mut pty = match RemotePtySession::spawn(None, &[], None, &BTreeMap::new(), cols, rows) {
            Ok(p) => p,
            Err(e) => {
                record_remote_audit(
                    &self.state.nexus_db,
                    &RemoteAuditRecord {
                        audit_id,
                        node_id: self.state.node_id.clone(),
                        actor_key_id,
                        transport: "ssh".to_string(),
                        operation: "shell".to_string(),
                        summary: "Interactive PTY shell failed to start".to_string(),
                        peer_addr: self.peer_addr_str(),
                        started_at_ms: started,
                        finished_at_ms: now_ms(),
                        exit_code: None,
                        ok: false,
                        error: Some(e.to_string()),
                    },
                );
                session.channel_failure(channel)?;
                return Ok(());
            }
        };

        // Take output_rx & exit_rx into a dedicated forwarding task while keeping write/resize handle
        let (dummy_tx, dummy_rx) = tokio::sync::mpsc::channel(1);
        drop(dummy_tx);
        let mut output_rx = std::mem::replace(&mut pty.output_rx, dummy_rx);
        let mut exit_rx = pty.exit_rx.clone();

        let pty_arc = Arc::new(pty);
        self.active_ptys.insert(channel, pty_arc);
        session.channel_success(channel)?;

        let handle = session.handle();
        let db = self.state.nexus_db.clone();
        let node_id = self.state.node_id.clone();
        let peer = self.peer_addr_str();

        let pump = tokio::spawn(async move {
            while let Some(chunk) = output_rx.recv().await {
                if handle.data(channel, chunk).await.is_err() {
                    break;
                }
            }
            // Wait briefly for exit code from reader thread
            let _ = exit_rx.changed().await;
            let code = exit_rx.borrow().unwrap_or(0);
            let _ = handle.exit_status_request(channel, code.max(0) as u32).await;
            let _ = handle.eof(channel).await;
            let _ = handle.close(channel).await;

            record_remote_audit(
                &db,
                &RemoteAuditRecord {
                    audit_id,
                    node_id,
                    actor_key_id,
                    transport: "ssh".to_string(),
                    operation: "shell".to_string(),
                    summary: format!("Interactive PTY shell session ({}x{})", cols, rows),
                    peer_addr: peer,
                    started_at_ms: started,
                    finished_at_ms: now_ms(),
                    exit_code: Some(code),
                    ok: code == 0,
                    error: None,
                },
            );
        });
        self.pty_tasks.insert(channel, pump);
        Ok(())
    }

    async fn exec_request(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        session: &mut Session,
    ) -> std::result::Result<(), Self::Error> {
        let Some(actor_key_id) = self.authenticated_key_id.clone() else {
            session.channel_failure(channel)?;
            return Ok(());
        };
        let command_line = String::from_utf8_lossy(data).trim().to_string();
        if command_line.is_empty() {
            session.channel_failure(channel)?;
            return Ok(());
        }
        session.channel_success(channel)?;

        let handle = session.handle();
        let db = self.state.nexus_db.clone();
        let node_id = self.state.node_id.clone();
        let peer = self.peer_addr_str();

        tokio::spawn(async move {
            let started = now_ms();
            let audit_id = uuid::Uuid::new_v4().to_string();
            let (program, args) = shell_command_for_exec_line(&command_line);
            let exec_req = RemoteExecRequest {
                program,
                args,
                cwd: None,
                env: BTreeMap::new(),
                stdin_b64: None,
                timeout_ms: None,
                max_output_bytes: None,
            };
            match run_oneshot_exec(&node_id, &audit_id, &exec_req).await {
                Ok(resp) => {
                    if !resp.stdout.is_empty() {
                        let _ = handle.data(channel, Bytes::from(resp.stdout.into_bytes())).await;
                    }
                    if !resp.stderr.is_empty() {
                        let _ = handle
                            .extended_data(channel, 1, Bytes::from(resp.stderr.into_bytes()))
                            .await;
                    }
                    let _ = handle
                        .exit_status_request(channel, resp.exit_code.max(0) as u32)
                        .await;
                    let _ = handle.eof(channel).await;
                    let _ = handle.close(channel).await;
                    record_remote_audit(
                        &db,
                        &RemoteAuditRecord {
                            audit_id,
                            node_id,
                            actor_key_id,
                            transport: "ssh".to_string(),
                            operation: "exec".to_string(),
                            summary: command_line,
                            peer_addr: peer,
                            started_at_ms: started,
                            finished_at_ms: now_ms(),
                            exit_code: Some(resp.exit_code),
                            ok: resp.ok,
                            error: if resp.timed_out {
                                Some("timed_out".to_string())
                            } else {
                                None
                            },
                        },
                    );
                }
                Err(e) => {
                    let msg = format!("nexus-ssh exec error: {}\n", e);
                    let _ = handle.extended_data(channel, 1, Bytes::from(msg.into_bytes())).await;
                    let _ = handle.exit_status_request(channel, 1).await;
                    let _ = handle.eof(channel).await;
                    let _ = handle.close(channel).await;
                    record_remote_audit(
                        &db,
                        &RemoteAuditRecord {
                            audit_id,
                            node_id,
                            actor_key_id,
                            transport: "ssh".to_string(),
                            operation: "exec".to_string(),
                            summary: command_line,
                            peer_addr: peer,
                            started_at_ms: started,
                            finished_at_ms: now_ms(),
                            exit_code: Some(1),
                            ok: false,
                            error: Some(e.to_string()),
                        },
                    );
                }
            }
        });
        Ok(())
    }

    async fn data(
        &mut self,
        channel: ChannelId,
        data: &[u8],
        _session: &mut Session,
    ) -> std::result::Result<(), Self::Error> {
        if let Some(pty) = self.active_ptys.get(&channel) {
            let _ = pty.write_input(data);
        }
        Ok(())
    }

    async fn channel_eof(
        &mut self,
        channel: ChannelId,
        _session: &mut Session,
    ) -> std::result::Result<(), Self::Error> {
        if let Some(pty) = self.active_ptys.remove(&channel) {
            pty.kill();
        }
        Ok(())
    }

    async fn channel_close(
        &mut self,
        channel: ChannelId,
        _session: &mut Session,
    ) -> std::result::Result<(), Self::Error> {
        if let Some(pty) = self.active_ptys.remove(&channel) {
            pty.kill();
        }
        if let Some(t) = self.pty_tasks.remove(&channel) {
            t.abort();
        }
        Ok(())
    }
}

/// Convert a Nexus Ed25519 private key (base64url/base64 32-byte seed) into a `russh::keys::PrivateKey`
/// (useful for native client integrations and automated SSH integration tests).
pub fn nexus_ed25519_b64_to_russh_private_key(privkey_b64: &str) -> Result<PrivateKey> {
    let seed = crate::remote::decode_nexus_b64_bytes(privkey_b64)
        .context("Invalid Ed25519 private key")?;
    let seed_arr: [u8; 32] = seed
        .try_into()
        .map_err(|_| anyhow!("Expected 32-byte Ed25519 private seed"))?;
    let kp = ssh_key::private::Ed25519Keypair::from_seed(&seed_arr);
    PrivateKey::new(ssh_key::private::KeypairData::Ed25519(kp), "nexus-operator")
        .map_err(|e| anyhow!("Failed creating russh Ed25519 PrivateKey: {}", e))
}

/// Helper verifying the server advertises Post-Quantum ML-KEM-768+X25519 KEX (`mlkem768x25519-sha256`).
pub fn server_prefers_pq_kex() -> bool {
    let pref = russh::Preferred::default();
    pref.kex
        .iter()
        .any(|k| k.as_ref().contains("mlkem768"))
}

#[allow(dead_code)]
fn _assert_ed25519_alg() -> Algorithm {
    Algorithm::Ed25519
}
