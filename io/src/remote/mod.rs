//! Unified Native Nexus-IO Mesh Remote Control Engine.
//!
//! Architectural guarantees:
//! 1. **Single authoritative engine for BOTH frontends:**
//!    - Native Nexus HTTP/WebSocket management plane (`/api/v1/node/{exec,shell,fs,self-update,restart,audit}`)
//!    - Pure-Rust RFC 4251-4254 SSH-2 wire frontend (`russh`, `ops-ssh`, PQ ML-KEM-768+X25519 KEX)
//! 2. **Strict platform isolation:** PTY/ConPTY (`pty.rs`) and SSH-2 (`ssh.rs`) are compiled out on
//!    Android and iOS mobile targets (`#[cfg(not(any(target_os = "android", target_os = "ios")))]`).
//! 3. **Fail-closed security:** Remote execution, interactive shell, file copy, and SSH are OFF by
//!    default unless explicitly opted in (`--allow-remote-exec`). Every operation requires a
//!    non-revoked `ClusterAdmin` principal verified against OpenRaft's `KeyRegistry` with live
//!    quorum freshness, and writes an immutable audit record to `NexusDb` (`nexus_remote_audit`).

#[cfg(all(feature = "ops-remote", not(any(target_os = "android", target_os = "ios"))))]
pub mod pty;

#[cfg(all(feature = "ops-ssh", not(any(target_os = "android", target_os = "ios"))))]
pub mod ssh;

use anyhow::{anyhow, Context, Result};
use base64::{
    engine::general_purpose::{STANDARD as B64, STANDARD_NO_PAD, URL_SAFE_NO_PAD},
    Engine as _,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::security::{now_ms, KeyLifecycleStatus, KeyRegistryEntry, OperatorRole, PrincipalKind};

/// Default one-shot remote execution timeout (60 seconds).
pub const DEFAULT_EXEC_TIMEOUT_MS: u64 = 60_000;
/// Hard upper bound for one-shot remote execution timeout (5 minutes).
pub const MAX_EXEC_TIMEOUT_MS: u64 = 300_000;
/// Default captured stdout/stderr byte limit per stream (4 MiB).
pub const DEFAULT_EXEC_MAX_OUTPUT_BYTES: usize = 4 * 1024 * 1024;
/// Hard upper bound for captured stdout/stderr byte limit per stream (16 MiB).
pub const MAX_EXEC_MAX_OUTPUT_BYTES: usize = 16 * 1024 * 1024;
/// Default SSH-2 port when `--enable-ssh` is specified without `--ssh-bind`.
pub const DEFAULT_SSH_PORT: u16 = 2222;

/// Binary WebSocket framing opcodes for `GET /api/v1/node/shell` (`NXSH` v1 — zero JSON/base64).
pub const NXSH_FRAME_DATA: u8 = 0x01;
pub const NXSH_FRAME_RESIZE: u8 = 0x02;
pub const NXSH_FRAME_EXIT: u8 = 0x03;
pub const NXSH_FRAME_ERROR: u8 = 0x04;

/// Structured one-shot remote execution request (`POST /api/v1/node/exec`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteExecRequest {
    pub program: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default)]
    pub stdin_b64: Option<String>,
    #[serde(default)]
    pub timeout_ms: Option<u64>,
    #[serde(default)]
    pub max_output_bytes: Option<usize>,
}

/// Structured one-shot remote execution response (`POST /api/v1/node/exec`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteExecResponse {
    pub ok: bool,
    pub node_id: String,
    pub audit_id: String,
    pub program: String,
    pub args: Vec<String>,
    pub exit_code: i32,
    pub timed_out: bool,
    pub duration_ms: u64,
    pub stdout: String,
    pub stderr: String,
    pub stdout_truncated: bool,
    pub stderr_truncated: bool,
}

/// Immutable audit record stored in `NexusDb` (`ns="nexus"`, `db="system"`, table `nexus_remote_audit`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteAuditRecord {
    pub audit_id: String,
    pub node_id: String,
    pub actor_key_id: String,
    pub transport: String,
    pub operation: String,
    pub summary: String,
    pub peer_addr: Option<String>,
    pub started_at_ms: u64,
    pub finished_at_ms: u64,
    pub exit_code: Option<i32>,
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Persist an immutable remote-control audit record into local `NexusDb` (`nexus/system`).
pub fn record_remote_audit(db: &nexus_db::NexusDb, rec: &RemoteAuditRecord) {
    let key = format!("{:020}_{}", rec.started_at_ms, rec.audit_id);
    if let Ok(val) = serde_json::to_value(rec) {
        let _ = db.kv_put(
            "nexus",
            "system",
            &format!("remote_audit/{}", key),
            nexus_db::Value::from_json(&val),
        );
    }
}

/// Query recent remote-control audit records from local `NexusDb` (most recent first).
pub fn list_remote_audit(db: &nexus_db::NexusDb, limit: usize) -> Result<Vec<RemoteAuditRecord>> {
    let pairs = db.kv_list("nexus", "system", Some("remote_audit/"))?;
    let mut records: Vec<RemoteAuditRecord> = pairs
        .into_iter()
        .filter_map(|(_, val)| serde_json::from_value::<RemoteAuditRecord>(val.to_json()).ok())
        .collect();
    records.sort_by(|a, b| b.started_at_ms.cmp(&a.started_at_ms));
    records.truncate(limit.clamp(1, 500));
    Ok(records)
}

/// Decode a Nexus Ed25519 key string (canonical RFC 8037 `URL_SAFE_NO_PAD`, with fallback to standard base64).
pub fn decode_nexus_b64_bytes(raw: &str) -> Result<Vec<u8>> {
    let trimmed = raw.trim();
    URL_SAFE_NO_PAD
        .decode(trimmed.as_bytes())
        .or_else(|_| B64.decode(trimmed.as_bytes()))
        .or_else(|_| STANDARD_NO_PAD.decode(trimmed.as_bytes()))
        .context("Invalid base64url/base64 key encoding")
}

/// Parse an OpenSSH `ssh-ed25519 AAAA... [comment]` public key string into raw 32-byte Ed25519
/// public key encoded in Nexus's canonical `URL_SAFE_NO_PAD` format (exact format stored in OpenRaft `KeyRegistry`).
pub fn parse_openssh_ed25519_pubkey_to_b64(line: &str) -> Result<String> {
    let trimmed = line.trim();
    let mut parts = trimmed.split_whitespace();
    let key_type = parts
        .next()
        .ok_or_else(|| anyhow!("Empty OpenSSH public key"))?;
    if key_type != "ssh-ed25519" {
        anyhow::bail!(
            "Unsupported OpenSSH public key type '{}' (expected 'ssh-ed25519')",
            key_type
        );
    }
    let blob_b64 = parts
        .next()
        .ok_or_else(|| anyhow!("Missing base64 key blob in OpenSSH public key"))?;
    let blob = B64
        .decode(blob_b64.as_bytes())
        .context("Invalid base64 in OpenSSH public key")?;
    // RFC 8709 wire layout: string("ssh-ed25519") || string(32-byte pubkey)
    fn read_slice<'a>(buf: &'a [u8], pos: &mut usize) -> Result<&'a [u8]> {
        if *pos + 4 > buf.len() {
            anyhow::bail!("Truncated OpenSSH key length prefix");
        }
        let len = u32::from_be_bytes([buf[*pos], buf[*pos + 1], buf[*pos + 2], buf[*pos + 3]])
            as usize;
        *pos += 4;
        if *pos + len > buf.len() {
            anyhow::bail!("Truncated OpenSSH key payload");
        }
        let out = &buf[*pos..*pos + len];
        *pos += len;
        Ok(out)
    }
    let mut cur = 0usize;
    let wire_type = read_slice(&blob, &mut cur)?;
    if wire_type != b"ssh-ed25519" {
        anyhow::bail!("OpenSSH key blob type mismatch");
    }
    let pub_bytes = read_slice(&blob, &mut cur)?;
    if pub_bytes.len() != 32 {
        anyhow::bail!(
            "Expected 32-byte Ed25519 public key in OpenSSH blob, got {}",
            pub_bytes.len()
        );
    }
    Ok(URL_SAFE_NO_PAD.encode(pub_bytes))
}

/// Format a raw 32-byte Ed25519 public key (base64url/base64) into standard OpenSSH `ssh-ed25519 AAAA... comment`.
pub fn format_ed25519_b64_as_openssh_pubkey(pubkey_b64: &str, comment: &str) -> Result<String> {
    let raw = decode_nexus_b64_bytes(pubkey_b64)
        .context("Invalid Ed25519 public key")?;
    if raw.len() != 32 {
        anyhow::bail!("Expected 32-byte Ed25519 public key, got {}", raw.len());
    }
    let mut wire = Vec::with_capacity(4 + 11 + 4 + 32);
    wire.extend_from_slice(&(11u32.to_be_bytes()));
    wire.extend_from_slice(b"ssh-ed25519");
    wire.extend_from_slice(&(32u32.to_be_bytes()));
    wire.extend_from_slice(&raw);
    if comment.trim().is_empty() {
        Ok(format!("ssh-ed25519 {}", B64.encode(&wire)))
    } else {
        Ok(format!("ssh-ed25519 {} {}", B64.encode(&wire), comment.trim()))
    }
}

/// Format a Nexus 32-byte Ed25519 private seed (base64url/base64) + 32-byte public key as a standard
/// OpenSSH unencrypted private key PEM block, usable directly with `ssh -i <file>` on Linux,
/// macOS, and Windows OpenSSH clients.
pub fn format_ed25519_b64_as_openssh_privkey_pem(
    privkey_b64: &str,
    pubkey_b64: &str,
    comment: &str,
) -> Result<String> {
    let seed = decode_nexus_b64_bytes(privkey_b64)
        .context("Invalid Ed25519 private seed")?;
    let pub_raw = decode_nexus_b64_bytes(pubkey_b64)
        .context("Invalid Ed25519 public key")?;
    if seed.len() != 32 || pub_raw.len() != 32 {
        anyhow::bail!(
            "Expected 32-byte Ed25519 seed and public key (got {} / {})",
            seed.len(),
            pub_raw.len()
        );
    }
    let push_str = |buf: &mut Vec<u8>, s: &[u8]| {
        buf.extend_from_slice(&(s.len() as u32).to_be_bytes());
        buf.extend_from_slice(s);
    };
    let mut pub_blob = Vec::with_capacity(51);
    push_str(&mut pub_blob, b"ssh-ed25519");
    push_str(&mut pub_blob, &pub_raw);

    let check_int: u32 = 0x4E58_5348; // "NXSH"
    let mut priv_section = Vec::with_capacity(192);
    priv_section.extend_from_slice(&check_int.to_be_bytes());
    priv_section.extend_from_slice(&check_int.to_be_bytes());
    push_str(&mut priv_section, b"ssh-ed25519");
    push_str(&mut priv_section, &pub_raw);
    let mut sk64 = Vec::with_capacity(64);
    sk64.extend_from_slice(&seed);
    sk64.extend_from_slice(&pub_raw);
    push_str(&mut priv_section, &sk64);
    push_str(&mut priv_section, comment.as_bytes());
    // OpenSSH deterministic padding 1, 2, 3, ... to 8-byte boundary
    let mut pad: u8 = 1;
    while priv_section.len() % 8 != 0 {
        priv_section.push(pad);
        pad = pad.wrapping_add(1);
    }

    let mut outer = Vec::with_capacity(256);
    outer.extend_from_slice(b"openssh-key-v1\0");
    push_str(&mut outer, b"none"); // ciphername
    push_str(&mut outer, b"none"); // kdfname
    push_str(&mut outer, b""); // kdfoptions
    outer.extend_from_slice(&1u32.to_be_bytes()); // number of keys
    push_str(&mut outer, &pub_blob);
    push_str(&mut outer, &priv_section);

    let b64 = B64.encode(&outer);
    const PEM_KIND: &str = "OPENSSH PRIVATE KEY";
    let mut pem = format!("-----{} {}-----\n", "BEGIN", PEM_KIND);
    for chunk in b64.as_bytes().chunks(70) {
        pem.push_str(std::str::from_utf8(chunk).unwrap_or(""));
        pem.push('\n');
    }
    pem.push_str(&format!("-----{} {}-----\n", "END", PEM_KIND));
    Ok(pem)
}

/// Match a presented 32-byte Ed25519 SSH public key against active, non-revoked `ClusterAdmin`
/// entries in OpenRaft's authoritative `KeyRegistry`.
pub fn match_ed25519_cluster_admin(
    key_registry: &BTreeMap<String, KeyRegistryEntry>,
    revoked_keys: &BTreeMap<String, (u64, String)>,
    presented_pubkey_32: &[u8; 32],
) -> Option<KeyRegistryEntry> {
    for entry in key_registry.values() {
        if entry.principal_kind != PrincipalKind::Operator {
            continue;
        }
        if entry.operator_role != Some(OperatorRole::ClusterAdmin) {
            continue;
        }
        if entry.status != KeyLifecycleStatus::Active {
            continue;
        }
        if revoked_keys.contains_key(&entry.key_id) {
            continue;
        }
        if let Ok(decoded) = decode_nexus_b64_bytes(&entry.pubkey_b64) {
            if decoded.len() == 32 && decoded.as_slice() == presented_pubkey_32.as_slice() {
                return Some(entry.clone());
            }
        }
    }
    None
}

/// Execute a bounded, non-interactive `argv` command directly via `tokio::process::Command`
/// (zero shell interpolation by default; enforces hard timeout and output caps).
pub async fn run_oneshot_exec(
    node_id: &str,
    audit_id: &str,
    req: &RemoteExecRequest,
) -> Result<RemoteExecResponse> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (node_id, audit_id, req);
        anyhow::bail!("Remote command execution is permanently disabled on mobile sandbox hosts");
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::process::Command;

        if req.program.trim().is_empty() {
            anyhow::bail!("Remote exec 'program' cannot be empty");
        }
        let timeout_ms = req
            .timeout_ms
            .unwrap_or(DEFAULT_EXEC_TIMEOUT_MS)
            .clamp(500, MAX_EXEC_TIMEOUT_MS);
        let max_out = req
            .max_output_bytes
            .unwrap_or(DEFAULT_EXEC_MAX_OUTPUT_BYTES)
            .clamp(1024, MAX_EXEC_MAX_OUTPUT_BYTES);

        let started = now_ms();
        let mut cmd = Command::new(&req.program);
        cmd.args(&req.args);
        if let Some(ref dir) = req.cwd {
            cmd.current_dir(dir);
        }
        for (k, v) in &req.env {
            cmd.env(k, v);
        }
        cmd.stdout(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());
        if req.stdin_b64.is_some() {
            cmd.stdin(std::process::Stdio::piped());
        } else {
            cmd.stdin(std::process::Stdio::null());
        }
        cmd.kill_on_drop(true);

        let mut child = cmd
            .spawn()
            .with_context(|| format!("Failed spawning remote command '{}'", req.program))?;

        if let Some(ref b64) = req.stdin_b64 {
            let input_bytes = B64
                .decode(b64.as_bytes())
                .context("Invalid base64 in stdin_b64")?;
            if let Some(mut stdin) = child.stdin.take() {
                let _ = stdin.write_all(&input_bytes).await;
                let _ = stdin.shutdown().await;
            }
        }

        let mut stdout_pipe = child.stdout.take();
        let mut stderr_pipe = child.stderr.take();

        async fn read_bounded<R: tokio::io::AsyncRead + Unpin>(
            mut reader: Option<R>,
            limit: usize,
        ) -> (Vec<u8>, bool) {
            let Some(ref mut r) = reader else {
                return (Vec::new(), false);
            };
            let mut out = Vec::new();
            let mut truncated = false;
            let mut chunk = [0u8; 8192];
            loop {
                match r.read(&mut chunk).await {
                    Ok(0) => break,
                    Ok(n) => {
                        if out.len() < limit {
                            let take = n.min(limit - out.len());
                            out.extend_from_slice(&chunk[..take]);
                            if take < n {
                                truncated = true;
                            }
                        } else {
                            truncated = true;
                        }
                    }
                    Err(_) => break,
                }
            }
            (out, truncated)
        }

        let out_fut = read_bounded(stdout_pipe.take(), max_out);
        let err_fut = read_bounded(stderr_pipe.take(), max_out);

        let wait_fut = async {
            let (out_res, err_res, status_res) = tokio::join!(out_fut, err_fut, child.wait());
            (out_res, err_res, status_res)
        };

        let (timed_out, exit_code, (stdout_bytes, stdout_trunc), (stderr_bytes, stderr_trunc)) =
            match tokio::time::timeout(Duration::from_millis(timeout_ms), wait_fut).await {
                Ok(((out_b, out_t), (err_b, err_t), status_res)) => {
                    let code = status_res
                        .ok()
                        .and_then(|s| s.code())
                        .unwrap_or(-1);
                    (false, code, (out_b, out_t), (err_b, err_t))
                }
                Err(_) => {
                    let _ = child.kill().await;
                    let _ = child.wait().await;
                    (
                        true,
                        124,
                        (Vec::new(), false),
                        (
                            format!("Command timed out after {} ms", timeout_ms).into_bytes(),
                            false,
                        ),
                    )
                }
            };

        let duration_ms = now_ms().saturating_sub(started);
        Ok(RemoteExecResponse {
            ok: !timed_out && exit_code == 0,
            node_id: node_id.to_string(),
            audit_id: audit_id.to_string(),
            program: req.program.clone(),
            args: req.args.clone(),
            exit_code,
            timed_out,
            duration_ms,
            stdout: String::from_utf8_lossy(&stdout_bytes).to_string(),
            stderr: String::from_utf8_lossy(&stderr_bytes).to_string(),
            stdout_truncated: stdout_trunc,
            stderr_truncated: stderr_trunc,
        })
    }
}

/// Default interactive OS shell `(program, args)` for the local host platform.
pub fn default_os_shell() -> (String, Vec<String>) {
    #[cfg(windows)]
    {
        // Prefer PowerShell 7 if installed, else Windows PowerShell 5.1, else cmd.exe
        if std::process::Command::new("pwsh.exe")
            .arg("-Version")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok()
        {
            return ("pwsh.exe".to_string(), vec!["-NoLogo".to_string()]);
        }
        if std::process::Command::new("powershell.exe")
            .arg("-NoLogo")
            .arg("-Command")
            .arg("$PSVersionTable.PSVersion.Major")
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
            .is_ok()
        {
            return ("powershell.exe".to_string(), vec!["-NoLogo".to_string()]);
        }
        ("cmd.exe".to_string(), Vec::new())
    }
    #[cfg(not(windows))]
    {
        if let Ok(sh) = std::env::var("SHELL") {
            let trimmed = sh.trim();
            if !trimmed.is_empty() && Path::new(trimmed).is_file() {
                return (trimmed.to_string(), Vec::new());
            }
        }
        if Path::new("/bin/bash").is_file() {
            ("/bin/bash".to_string(), Vec::new())
        } else {
            ("/bin/sh".to_string(), Vec::new())
        }
    }
}

/// Execute an SSH `exec` command line string via the platform shell (`sh -c` on Unix,
/// `powershell.exe -NoLogo -NoProfile -Command` or `cmd /C` on Windows).
pub fn shell_command_for_exec_line(command_line: &str) -> (String, Vec<String>) {
    #[cfg(windows)]
    {
        (
            "powershell.exe".to_string(),
            vec![
                "-NoLogo".to_string(),
                "-NoProfile".to_string(),
                "-Command".to_string(),
                command_line.to_string(),
            ],
        )
    }
    #[cfg(not(windows))]
    {
        (
            "/bin/sh".to_string(),
            vec!["-c".to_string(), command_line.to_string()],
        )
    }
}

/// Resolve the default mesh-only SSH listen address from the node's own overlay IPv4 or `api_addr`
/// host IP (NEVER `0.0.0.0` unless explicitly requested via `--ssh-bind`).
pub fn resolve_default_mesh_ssh_bind(
    overlay_ipv4: Option<&str>,
    api_addr: &str,
    port: u16,
) -> String {
    if let Some(ip) = overlay_ipv4.map(str::trim).filter(|s| !s.is_empty()) {
        return format!("{}:{}", ip, port);
    }
    if let Some((host, _)) = api_addr.rsplit_once(':') {
        let host_clean = host.trim().trim_matches(['[', ']']);
        if !host_clean.is_empty() && host_clean != "0.0.0.0" && host_clean != "::" {
            return format!("{}:{}", host_clean, port);
        }
    }
    format!("127.0.0.1:{}", port)
}

/// Build an atomic path next to `dst` for crash-safe file writes.
pub fn temp_path_for_atomic_write(dst: &Path) -> PathBuf {
    let mut name = dst
        .file_name()
        .map(|n| n.to_os_string())
        .unwrap_or_else(|| std::ffi::OsString::from("nexus-file"));
    name.push(format!(".tmp.{}", uuid::Uuid::new_v4()));
    dst.with_file_name(name)
}
