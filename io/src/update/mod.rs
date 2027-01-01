//! Cryptographically verified CDN self-update and release manifest signing for Nexus-IO.
//!
//! Architecture & Security Guarantees:
//! 1. **Zero external HTTP crate bloat**: uses the existing `tokio::net::TcpStream` + `tokio-rustls`
//!    + `webpki-roots` stack already present in `core` (supports HTTP/1.1, TLS 1.3/1.2, chunked
//!    transfer encoding, and bounded HTTPS redirect following for GitHub Releases / Cloudflare CDN).
//! 2. **Fail-closed verification**: never trusts transport alone. Verifies `manifest.json.sig`
//!    against pinned release keys (`trust.rs`) over the exact raw `manifest.json` bytes, enforces
//!    channel match and monotonic `published_at_ms` anti-rollback, streams the target binary directly
//!    to a staging file on disk (ZCZS — no full-binary RAM buffering), and verifies exact byte length,
//!    **BLAKE3**, and **SHA-256** before running a pre-swap `<staging> version` probe and atomic swap.
//! 3. **Safe rollback**: preserves `<exe>.old` alongside the updated binary so `nexus self-update --rollback`
//!    can cleanly revert at any time.

pub mod trust;

use anyhow::{anyhow, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::TcpStream;

use crate::security::{build_rustls_provider_for_profile, CryptoProfile, SignatureAlgorithm};
use trust::{ReleaseManifestSignature, ReleaseTrustStore};

/// Default public CDN base URL (GitHub Releases rolling channel tags: `beta`, `stable`).
/// Can be overridden via `--base-url` or `NEXUS_UPDATE_BASE_URL` (e.g. `https://releases.aerea.co/channels`).
pub const DEFAULT_RELEASE_BASE_URL: &str =
    "https://github.com/aereaco/aerea-nexus/releases/download";

/// Default release channel during Beta rollout.
pub const DEFAULT_RELEASE_CHANNEL: &str = "beta";

/// Maximum manifest or signature download size (2 MiB).
const MAX_MANIFEST_BYTES: usize = 2 * 1024 * 1024;
/// Maximum binary download size (512 MiB).
const MAX_ARTIFACT_BYTES: u64 = 512 * 1024 * 1024;
/// Maximum HTTP redirect hops (GitHub Releases uses 1-2 hops to `release-assets.githubusercontent.com`).
const MAX_REDIRECTS: usize = 8;
/// Streaming copy chunk size (64 KiB).
const STREAM_BUF_SIZE: usize = 64 * 1024;

/// Per-target artifact entry inside a signed `manifest.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReleaseTargetArtifact {
    /// File name inside the release tag / CDN channel directory (e.g. `nexus-windows-x86_64.exe`).
    pub filename: String,
    /// Optional explicit HTTPS download URL; if omitted, resolves to `{base_url}/{channel}/{filename}`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    /// Exact artifact size in bytes.
    pub size_bytes: u64,
    /// Lowercase hex BLAKE3 digest of the exact artifact bytes.
    pub blake3: String,
    /// Lowercase hex SHA-256 digest of the exact artifact bytes.
    pub sha256: String,
    /// Optional monotonic package version code (e.g. Android `versionCode`) for fail-closed
    /// downgrade prevention before downloading.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version_code: Option<u64>,
    /// Compiled Cargo feature summary (informational).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub features: Vec<String>,
}

/// Signed release channel manifest (`manifest.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReleaseManifest {
    pub schema_version: u32,
    pub channel: String,
    pub version: String,
    pub git_sha: String,
    pub published_at_ms: u64,
    /// Optional explicit manifest expiration timestamp (UTC ms); fail-closed if expired.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at_ms: Option<u64>,
    pub targets: BTreeMap<String, ReleaseTargetArtifact>,
}

/// Persisted local installation state stored next to the executable (`.nexus-update-state.json`)
/// so subsequent `self-update` runs enforce anti-rollback and skip redundant downloads.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstalledReleaseState {
    pub channel: String,
    pub version: String,
    pub git_sha: String,
    pub published_at_ms: u64,
    pub target: String,
    pub blake3: String,
    pub updated_at_ms: u64,
}

/// Options governing `nexus self-update`.
#[derive(Debug, Clone)]
pub struct SelfUpdateOptions {
    pub channel: String,
    pub base_url: String,
    pub check_only: bool,
    pub force: bool,
    pub allow_downgrade: bool,
    pub target_override: Option<String>,
    pub exe_path_override: Option<PathBuf>,
    /// Skip executing `<staging> version` probe (for cross-target or synthetic unit tests ONLY).
    pub skip_exec_probe: bool,
}

impl Default for SelfUpdateOptions {
    fn default() -> Self {
        Self {
            channel: DEFAULT_RELEASE_CHANNEL.to_string(),
            base_url: std::env::var("NEXUS_UPDATE_BASE_URL")
                .unwrap_or_else(|_| DEFAULT_RELEASE_BASE_URL.to_string()),
            check_only: false,
            force: false,
            allow_downgrade: false,
            target_override: None,
            exe_path_override: None,
            skip_exec_probe: false,
        }
    }
}

/// Structured outcome returned by `run_self_update`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SelfUpdateReport {
    pub ok: bool,
    pub action: String,
    pub channel: String,
    pub target: String,
    pub version: String,
    pub git_sha: String,
    pub published_at_ms: u64,
    pub artifact_blake3: String,
    pub artifact_size_bytes: u64,
    pub installed_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backup_path: Option<String>,
    pub signer_key_id: String,
}

/// Canonical target triple key for the currently running OS & CPU architecture.
pub fn current_host_target() -> &'static str {
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "windows-x86_64"
    }
    #[cfg(all(target_os = "windows", target_arch = "aarch64"))]
    {
        "windows-aarch64"
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "linux-x86_64"
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        "linux-aarch64"
    }
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "macos-aarch64"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "macos-x86_64"
    }
    #[cfg(all(target_os = "android", target_arch = "aarch64"))]
    {
        "android-arm64"
    }
    #[cfg(not(any(
        all(target_os = "windows", target_arch = "x86_64"),
        all(target_os = "windows", target_arch = "aarch64"),
        all(target_os = "linux", target_arch = "x86_64"),
        all(target_os = "linux", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "aarch64"),
        all(target_os = "macos", target_arch = "x86_64"),
        all(target_os = "android", target_arch = "aarch64"),
    )))]
    {
        "unknown"
    }
}

/// Well-known release artifact filenames mapped to canonical target keys.
pub const KNOWN_RELEASE_TARGETS: &[(&str, &str)] = &[
    ("windows-x86_64", "nexus-windows-x86_64.exe"),
    ("linux-x86_64", "nexus-linux-x86_64"),
    ("linux-aarch64", "nexus-linux-aarch64"),
    ("macos-aarch64", "nexus-macos-aarch64"),
    ("macos-x86_64", "nexus-macos-x86_64"),
    ("android-arm64", "nexus-android-arm64.apk"),
];

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn state_path_for_exe(exe_path: &Path) -> PathBuf {
    let parent = exe_path.parent().unwrap_or_else(|| Path::new("."));
    parent.join(".nexus-update-state.json")
}

fn backup_path_for_exe(exe_path: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        if exe_path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
        {
            if let Some(stem) = exe_path.file_stem() {
                let mut name = stem.to_os_string();
                name.push(".old.exe");
                return exe_path.with_file_name(name);
            }
        }
    }
    let mut os = exe_path.as_os_str().to_os_string();
    os.push(".old");
    PathBuf::from(os)
}

/// Compute streaming `(size_bytes, blake3_hex, sha256_hex)` for any file on disk (ZCZS — constant 64 KiB RAM).
pub fn hash_file_streaming(path: &Path) -> Result<(u64, String, String)> {
    use std::io::Read;
    let mut f = std::fs::File::open(path)
        .with_context(|| format!("Failed opening '{}' for hashing", path.display()))?;
    let mut buf = vec![0u8; STREAM_BUF_SIZE];
    let mut b3 = blake3::Hasher::new();
    let mut sha = Sha256::new();
    let mut total: u64 = 0;
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        b3.update(&buf[..n]);
        sha.update(&buf[..n]);
        total = total.saturating_add(n as u64);
    }
    Ok((
        total,
        b3.finalize().to_hex().to_string(),
        hex::encode(sha.finalize()),
    ))
}

/// Build and sign `manifest.json` + `manifest.json.sig` from all recognized target artifacts in `artifacts_dir`.
/// Immediately self-verifies the generated signature against `verify_pubkey_b64` if supplied.
pub fn build_and_sign_release_manifest(
    channel: &str,
    version: &str,
    git_sha: &str,
    artifacts_dir: &Path,
    out_dir: &Path,
    key_id: &str,
    algorithm: SignatureAlgorithm,
    private_key_b64: &str,
    published_at_ms: Option<u64>,
    features: Vec<String>,
) -> Result<(ReleaseManifest, ReleaseManifestSignature)> {
    if channel.trim().is_empty() {
        anyhow::bail!("Release channel must not be empty");
    }
    let mut targets = BTreeMap::new();
    for (target_key, filename) in KNOWN_RELEASE_TARGETS {
        let candidate = artifacts_dir.join(filename);
        if !candidate.is_file() {
            continue;
        }
        let (size_bytes, b3_hex, sha_hex) = hash_file_streaming(&candidate)?;
        if size_bytes == 0 {
            anyhow::bail!("Refusing to sign zero-byte release artifact '{}'", candidate.display());
        }
        let android_vc = if target_key.starts_with("android-") {
            std::env::var("ANDROID_VERSION_CODE")
                .ok()
                .and_then(|s| s.trim().parse::<u64>().ok())
        } else {
            None
        };
        targets.insert(
            (*target_key).to_string(),
            ReleaseTargetArtifact {
                filename: (*filename).to_string(),
                url: None,
                size_bytes,
                blake3: b3_hex,
                sha256: sha_hex,
                version_code: android_vc,
                features: features.clone(),
            },
        );
    }
    if targets.is_empty() {
        anyhow::bail!(
            "No recognized release artifacts found in '{}' (expected one or more of: {})",
            artifacts_dir.display(),
            KNOWN_RELEASE_TARGETS
                .iter()
                .map(|(_, f)| *f)
                .collect::<Vec<_>>()
                .join(", ")
        );
    }

    let manifest = ReleaseManifest {
        schema_version: 1,
        channel: channel.to_string(),
        version: version.to_string(),
        git_sha: git_sha.to_string(),
        published_at_ms: published_at_ms.unwrap_or_else(now_ms),
        expires_at_ms: None,
        targets,
    };

    std::fs::create_dir_all(out_dir)?;
    let raw_manifest = serde_json::to_vec_pretty(&manifest)?;
    let sig = ReleaseTrustStore::sign_manifest_bytes(
        key_id,
        algorithm,
        private_key_b64,
        &raw_manifest,
    )?;
    let raw_sig = serde_json::to_vec_pretty(&sig)?;

    std::fs::write(out_dir.join("manifest.json"), &raw_manifest)?;
    std::fs::write(out_dir.join("manifest.json.sig"), &raw_sig)?;
    Ok((manifest, sig))
}

/// Verify raw `manifest.json` + `manifest.json.sig` bytes against `trust_store`, validate schema
/// and channel match, and return the parsed `ReleaseManifest` + `ReleaseManifestSignature`.
pub fn verify_and_parse_manifest(
    trust_store: &ReleaseTrustStore,
    expected_channel: &str,
    raw_manifest_bytes: &[u8],
    raw_sig_bytes: &[u8],
) -> Result<(ReleaseManifest, ReleaseManifestSignature)> {
    let sig: ReleaseManifestSignature = serde_json::from_slice(raw_sig_bytes)
        .context("Failed parsing release manifest signature JSON (manifest.json.sig)")?;
    // Strictly verify cryptographic signature over the EXACT raw manifest bytes BEFORE JSON parsing!
    trust_store.verify_manifest_bytes(raw_manifest_bytes, &sig)?;
    let manifest: ReleaseManifest = serde_json::from_slice(raw_manifest_bytes)
        .context("Failed parsing verified release manifest JSON (manifest.json)")?;
    if manifest.schema_version != 1 {
        anyhow::bail!(
            "Unsupported release manifest schema_version: {} (expected 1)",
            manifest.schema_version
        );
    }
    if manifest.channel != expected_channel {
        anyhow::bail!(
            "Release manifest channel mismatch: expected '{}', got '{}'",
            expected_channel,
            manifest.channel
        );
    }
    if manifest.published_at_ms == 0 {
        anyhow::bail!("Release manifest has invalid published_at_ms == 0");
    }
    let current_ms = now_ms();
    // Reject manifests more than 24h in the future (protects against forged future timestamps
    // permanently pinning anti-rollback state).
    const MAX_FUTURE_SKEW_MS: u64 = 24 * 60 * 60 * 1000;
    if current_ms > 0 && manifest.published_at_ms > current_ms.saturating_add(MAX_FUTURE_SKEW_MS) {
        anyhow::bail!(
            "Release manifest published_at_ms {} exceeds allowed clock skew from current time {}",
            manifest.published_at_ms,
            current_ms
        );
    }
    if let Some(exp_ms) = manifest.expires_at_ms {
        if current_ms > 0 && current_ms > exp_ms {
            anyhow::bail!(
                "Release manifest expired at {} (current time {})",
                exp_ms,
                current_ms
            );
        }
    }
    for (target_name, art) in &manifest.targets {
        validate_safe_artifact_filename(&art.filename).with_context(|| {
            format!("Invalid artifact filename for target '{}'", target_name)
        })?;
    }
    Ok((manifest, sig))
}

fn validate_safe_artifact_filename(filename: &str) -> Result<()> {
    if filename.is_empty()
        || filename.len() > 128
        || filename.contains("..")
        || filename.contains('/')
        || filename.contains('\\')
        || !filename
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    {
        anyhow::bail!("Unsafe release artifact filename '{}'", filename);
    }
    Ok(())
}

fn sync_parent_dir(path: &Path) {
    #[cfg(unix)]
    {
        if let Some(parent) = path.parent() {
            if let Ok(dir) = std::fs::File::open(parent) {
                let _ = dir.sync_all();
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}

/// Result of startup/pre-update interrupted-update recovery.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UpdateRecoveryReport {
    pub cleaned_staging_files: usize,
    pub restored_from_backup: bool,
}

fn cleanup_stale_staging_files(dir: &Path) -> usize {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut cleaned = 0usize;
    for entry in entries.flatten() {
        let name = entry.file_name();
        let s = name.to_string_lossy();
        if s.starts_with(".nexus-update-") && (s.ends_with(".tmp") || s.ends_with(".exe")) {
            if std::fs::remove_file(entry.path()).is_ok() {
                cleaned += 1;
            }
        }
    }
    cleaned
}

/// Recover cleanly from an interrupted or hard-killed update process:
/// 1. Removes stale `.nexus-update-*` partial download / state staging files.
/// 2. If the process crashed in the narrow window after moving `<exe> -> <exe>.old` and before
///    committing `<staged> -> <exe>`, atomically restores `<exe>.old -> <exe>`.
pub fn recover_interrupted_update(exe_path: &Path) -> Result<UpdateRecoveryReport> {
    let exe_dir = exe_path.parent().unwrap_or_else(|| Path::new("."));
    let cleaned_staging_files = if exe_dir.is_dir() {
        cleanup_stale_staging_files(exe_dir)
    } else {
        0
    };
    let backup_path = backup_path_for_exe(exe_path);
    let mut restored_from_backup = false;
    if !exe_path.exists() && backup_path.is_file() {
        std::fs::rename(&backup_path, exe_path).with_context(|| {
            format!(
                "Failed restoring interrupted update backup '{}' -> '{}'",
                backup_path.display(),
                exe_path.display()
            )
        })?;
        sync_parent_dir(exe_path);
        restored_from_backup = true;
    }
    Ok(UpdateRecoveryReport {
        cleaned_staging_files,
        restored_from_backup,
    })
}

/// Execute fail-closed self-update (or `--check` dry-run) using `trust_store`.
pub async fn run_self_update(
    opts: &SelfUpdateOptions,
    trust_store: &ReleaseTrustStore,
) -> Result<SelfUpdateReport> {
    let exe_path = match &opts.exe_path_override {
        Some(p) => p.clone(),
        None => std::env::current_exe().context("Failed resolving current executable path")?,
    };
    // Always heal any prior interrupted swap or stale staging artifacts before evaluating state.
    let _ = recover_interrupted_update(&exe_path)?;
    let target = opts
        .target_override
        .clone()
        .unwrap_or_else(|| current_host_target().to_string());

    let base = opts.base_url.trim_end_matches('/');
    let channel_base = format!("{}/{}", base, opts.channel);
    let manifest_url = format!("{}/manifest.json", channel_base);
    let sig_url = format!("{}/manifest.json.sig", channel_base);

    let raw_manifest = http_fetch_bytes(&manifest_url, MAX_MANIFEST_BYTES).await
        .with_context(|| format!("Failed downloading release manifest from {}", manifest_url))?;
    let raw_sig = http_fetch_bytes(&sig_url, MAX_MANIFEST_BYTES).await
        .with_context(|| format!("Failed downloading release signature from {}", sig_url))?;

    let (manifest, sig) =
        verify_and_parse_manifest(trust_store, &opts.channel, &raw_manifest, &raw_sig)?;

    let artifact = manifest.targets.get(&target).ok_or_else(|| {
        anyhow!(
            "Release '{}' ({}) does not publish an artifact for target '{}' (available: {})",
            manifest.version,
            manifest.channel,
            target,
            manifest
                .targets
                .keys()
                .cloned()
                .collect::<Vec<_>>()
                .join(", ")
        )
    })?;

    if artifact.size_bytes == 0 || artifact.size_bytes > MAX_ARTIFACT_BYTES {
        anyhow::bail!(
            "Release artifact '{}' size {} is out of safe bounds",
            artifact.filename,
            artifact.size_bytes
        );
    }

    // Anti-rollback & already-up-to-date checks against local installed state + live executable digest.
    // Fail closed if `.nexus-update-state.json` exists on disk but is corrupt/unreadable (prevents
    // anti-rollback bypass via state-file corruption) unless `--allow-downgrade` is explicitly passed.
    let state_path = state_path_for_exe(&exe_path);
    let installed_state: Option<InstalledReleaseState> = if state_path.exists() {
        let raw = std::fs::read(&state_path).with_context(|| {
            format!(
                "Failed reading installed update state '{}' (fail-closed anti-rollback)",
                state_path.display()
            )
        })?;
        match serde_json::from_slice::<InstalledReleaseState>(&raw) {
            Ok(st) => Some(st),
            Err(e) if !opts.allow_downgrade => {
                anyhow::bail!(
                    "Corrupted update state '{}' ({}); refusing update to protect anti-rollback (pass --allow-downgrade to reset)",
                    state_path.display(),
                    e
                );
            }
            Err(_) => None,
        }
    } else {
        None
    };

    if let Some(ref prev) = installed_state {
        if !opts.allow_downgrade && manifest.published_at_ms < prev.published_at_ms {
            anyhow::bail!(
                "Anti-rollback check failed: remote manifest timestamp {} is older than installed {} (pass --allow-downgrade to override)",
                manifest.published_at_ms,
                prev.published_at_ms
            );
        }
    }

    let current_blake3 = if exe_path.is_file() {
        hash_file_streaming(&exe_path).ok().map(|(_, b3, _)| b3)
    } else {
        None
    };
    let already_current = current_blake3
        .as_deref()
        .is_some_and(|h| h.eq_ignore_ascii_case(&artifact.blake3));

    if opts.check_only || (already_current && !opts.force) {
        return Ok(SelfUpdateReport {
            ok: true,
            action: if already_current {
                "up_to_date".to_string()
            } else {
                "update_available".to_string()
            },
            channel: manifest.channel,
            target,
            version: manifest.version,
            git_sha: manifest.git_sha,
            published_at_ms: manifest.published_at_ms,
            artifact_blake3: artifact.blake3.clone(),
            artifact_size_bytes: artifact.size_bytes,
            installed_path: exe_path.display().to_string(),
            backup_path: None,
            signer_key_id: sig.key_id,
        });
    }

    let artifact_url = match &artifact.url {
        Some(u) if u.starts_with("https://") || u.starts_with("http://") => u.clone(),
        Some(rel) => format!("{}/{}", channel_base, rel.trim_start_matches('/')),
        None => format!("{}/{}", channel_base, artifact.filename),
    };

    let exe_dir = exe_path.parent().unwrap_or_else(|| Path::new("."));
    std::fs::create_dir_all(exe_dir)?;
    let _ = cleanup_stale_staging_files(exe_dir);
    let staging_ext = if cfg!(windows) { "exe" } else { "tmp" };
    let staging_path = exe_dir.join(format!(
        ".nexus-update-{}-{}.{}",
        std::process::id(),
        now_ms(),
        staging_ext
    ));

    // Stream download directly to disk while computing BLAKE3 + SHA-256 on the fly!
    let download_res =
        http_stream_to_file_verified(&artifact_url, &staging_path, artifact.size_bytes).await;
    let (actual_size, actual_b3, actual_sha) = match download_res {
        Ok(v) => v,
        Err(e) => {
            let _ = std::fs::remove_file(&staging_path);
            return Err(e);
        }
    };

    if actual_size != artifact.size_bytes {
        let _ = std::fs::remove_file(&staging_path);
        anyhow::bail!(
            "Downloaded artifact size mismatch: expected {} bytes, got {}",
            artifact.size_bytes,
            actual_size
        );
    }
    if !actual_b3.eq_ignore_ascii_case(&artifact.blake3) {
        let _ = std::fs::remove_file(&staging_path);
        anyhow::bail!(
            "Downloaded artifact BLAKE3 digest mismatch: expected {}, got {}",
            artifact.blake3,
            actual_b3
        );
    }
    if !actual_sha.eq_ignore_ascii_case(&artifact.sha256) {
        let _ = std::fs::remove_file(&staging_path);
        anyhow::bail!(
            "Downloaded artifact SHA-256 digest mismatch: expected {}, got {}",
            artifact.sha256,
            actual_sha
        );
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&staging_path, std::fs::Permissions::from_mode(0o755))?;
    }

    // Pre-swap binary sanity probe (`<staging> version` must exit 0) before touching live binary.
    if !opts.skip_exec_probe {
        let probe = tokio::time::timeout(
            Duration::from_secs(10),
            tokio::process::Command::new(&staging_path)
                .arg("version")
                .output(),
        )
        .await;
        match probe {
            Ok(Ok(out)) if out.status.success() => {}
            Ok(Ok(out)) => {
                let _ = std::fs::remove_file(&staging_path);
                anyhow::bail!(
                    "Pre-swap sanity check failed (`version` exited {:?}): {}",
                    out.status.code(),
                    String::from_utf8_lossy(&out.stderr)
                );
            }
            Ok(Err(e)) => {
                let _ = std::fs::remove_file(&staging_path);
                anyhow::bail!("Pre-swap sanity check failed to launch staging binary: {}", e);
            }
            Err(_) => {
                let _ = std::fs::remove_file(&staging_path);
                anyhow::bail!("Pre-swap sanity check timed out after 10s");
            }
        }
    }

    // Atomic swap with automatic rollback if final rename fails.
    let backup_path = backup_path_for_exe(&exe_path);
    let had_existing = exe_path.exists();
    if had_existing {
        let _ = std::fs::remove_file(&backup_path);
        std::fs::rename(&exe_path, &backup_path).with_context(|| {
            format!(
                "Failed moving current binary '{}' to backup '{}'",
                exe_path.display(),
                backup_path.display()
            )
        })?;
    }
    if let Err(e) = std::fs::rename(&staging_path, &exe_path) {
        if had_existing {
            let _ = std::fs::rename(&backup_path, &exe_path);
        }
        let _ = std::fs::remove_file(&staging_path);
        return Err(e).with_context(|| {
            format!(
                "Failed atomically swapping staged binary into '{}'",
                exe_path.display()
            )
        });
    }
    sync_parent_dir(&exe_path);

    // Persist installed release state atomically with fsync durability.
    let state = InstalledReleaseState {
        channel: manifest.channel.clone(),
        version: manifest.version.clone(),
        git_sha: manifest.git_sha.clone(),
        published_at_ms: manifest.published_at_ms,
        target: target.clone(),
        blake3: actual_b3.clone(),
        updated_at_ms: now_ms(),
    };
    let state_tmp = exe_dir.join(format!(".nexus-update-state-{}.tmp", std::process::id()));
    {
        use std::io::Write;
        let mut f = std::fs::File::create(&state_tmp).with_context(|| {
            format!("Failed creating update state staging file '{}'", state_tmp.display())
        })?;
        f.write_all(&serde_json::to_vec_pretty(&state)?)?;
        f.sync_all()?;
    }
    std::fs::rename(&state_tmp, &state_path).with_context(|| {
        format!("Failed committing update state '{}'", state_path.display())
    })?;
    sync_parent_dir(&state_path);

    Ok(SelfUpdateReport {
        ok: true,
        action: "updated".to_string(),
        channel: manifest.channel,
        target,
        version: manifest.version,
        git_sha: manifest.git_sha,
        published_at_ms: manifest.published_at_ms,
        artifact_blake3: actual_b3,
        artifact_size_bytes: actual_size,
        installed_path: exe_path.display().to_string(),
        backup_path: if had_existing {
            Some(backup_path.display().to_string())
        } else {
            None
        },
        signer_key_id: sig.key_id,
    })
}

/// Atomically roll back to `<exe>.old` saved by the most recent `nexus self-update`.
pub async fn rollback_self_update(
    exe_path_override: Option<&Path>,
    skip_exec_probe: bool,
) -> Result<serde_json::Value> {
    let exe_path = match exe_path_override {
        Some(p) => p.to_path_buf(),
        None => std::env::current_exe().context("Failed resolving current executable path")?,
    };
    let backup_path = backup_path_for_exe(&exe_path);
    if !backup_path.is_file() {
        anyhow::bail!(
            "No rollback backup found at '{}' — cannot roll back",
            backup_path.display()
        );
    }
    if !skip_exec_probe {
        let out = tokio::time::timeout(
            Duration::from_secs(10),
            tokio::process::Command::new(&backup_path)
                .arg("version")
                .output(),
        )
        .await
        .map_err(|_| anyhow!("Rollback binary sanity probe timed out"))?
        .context("Failed executing rollback backup binary")?;
        if !out.status.success() {
            anyhow::bail!(
                "Rollback backup '{}' failed `version` sanity check (exit {:?})",
                backup_path.display(),
                out.status.code()
            );
        }
    }
    let failed_slot = PathBuf::from(format!("{}.failed", exe_path.display()));
    let _ = std::fs::remove_file(&failed_slot);
    if exe_path.exists() {
        std::fs::rename(&exe_path, &failed_slot)?;
    }
    if let Err(e) = std::fs::rename(&backup_path, &exe_path) {
        let _ = std::fs::rename(&failed_slot, &exe_path);
        return Err(e).context("Failed restoring backup binary during rollback");
    }
    let _ = std::fs::remove_file(state_path_for_exe(&exe_path));
    Ok(serde_json::json!({
        "ok": true,
        "action": "rolled_back",
        "installed_path": exe_path.display().to_string(),
        "previous_path": failed_slot.display().to_string(),
    }))
}

/// Options for checking or downloading a cryptographically verified platform artifact (e.g. Android
/// APK via `NXHB` v1 `HostOpCode::HostUpdate`). Keeps 100% of TLS, Ed25519 manifest signature,
/// anti-rollback, BLAKE3, and SHA-256 verification inside the authoritative Rust runtime.
#[derive(Debug, Clone)]
pub struct VerifiedArtifactUpdateOptions {
    pub channel: String,
    pub base_url: String,
    pub target: String,
    pub check_only: bool,
    pub force: bool,
    /// Optional path to the currently installed package/APK (e.g. Android `applicationInfo.sourceDir`)
    /// so exact BLAKE3 digest comparison accurately determines `up_to_date` vs `update_available`.
    pub installed_artifact_path: Option<PathBuf>,
    /// Optional current version label reported by the host OS (e.g. `0.1.0-beta.6ff8ad3b`).
    pub current_version: Option<String>,
    /// Optional monotonic host package version code (e.g. Android `longVersionCode`) so updates
    /// never attempt an OS-rejected downgrade when installed > published channel.
    pub current_version_code: Option<u64>,
    /// Destination directory for verified downloaded artifacts (required when `check_only == false`).
    pub dest_dir: Option<PathBuf>,
}

/// Structured result returned by `check_or_download_verified_artifact()`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VerifiedArtifactUpdateReport {
    pub ok: bool,
    pub action: String,
    pub update_available: bool,
    pub channel: String,
    pub target: String,
    pub current_version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub current_version_code: Option<u64>,
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remote_version_code: Option<u64>,
    pub git_sha: String,
    pub published_at_ms: u64,
    pub filename: String,
    pub size_bytes: u64,
    pub blake3: String,
    pub sha256: String,
    pub signer_key_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub saved_path: Option<String>,
}

/// Verify the signed release manifest against `trust_store` (pinned `aerea-release-2026-v1`), check
/// whether `opts.target` has an update, and (when `!opts.check_only`) stream the artifact directly
/// to `opts.dest_dir` with fail-closed `size_bytes` + BLAKE3 + SHA-256 verification and `fsync`.
pub async fn check_or_download_verified_artifact(
    opts: VerifiedArtifactUpdateOptions,
    trust_store: &ReleaseTrustStore,
) -> Result<VerifiedArtifactUpdateReport> {
    if opts.channel.trim().is_empty() {
        anyhow::bail!("Update channel must not be empty");
    }
    if opts.target.trim().is_empty() {
        anyhow::bail!("Update target must not be empty");
    }

    let channel_base = format!(
        "{}/{}",
        opts.base_url.trim_end_matches('/'),
        opts.channel.trim_matches('/')
    );
    let manifest_url = format!("{}/manifest.json", channel_base);
    let sig_url = format!("{}/manifest.json.sig", channel_base);

    let raw_manifest = http_fetch_bytes(&manifest_url, MAX_MANIFEST_BYTES)
        .await
        .with_context(|| format!("Failed downloading release manifest from '{}'", manifest_url))?;
    let raw_sig = http_fetch_bytes(&sig_url, MAX_MANIFEST_BYTES)
        .await
        .with_context(|| format!("Failed downloading release signature from '{}'", sig_url))?;

    let (manifest, sig) =
        verify_and_parse_manifest(trust_store, &opts.channel, &raw_manifest, &raw_sig)?;

    let artifact = manifest.targets.get(&opts.target).ok_or_else(|| {
        anyhow!(
            "Release manifest for channel '{}' does not publish target '{}' (available: {})",
            manifest.channel,
            opts.target,
            manifest
                .targets
                .keys()
                .cloned()
                .collect::<Vec<_>>()
                .join(", ")
        )
    })?;
    if artifact.size_bytes == 0 || artifact.size_bytes > MAX_ARTIFACT_BYTES {
        anyhow::bail!(
            "Release artifact '{}' size {} is out of safe bounds",
            artifact.filename,
            artifact.size_bytes
        );
    }

    let current_blake3 = opts
        .installed_artifact_path
        .as_deref()
        .filter(|p| p.is_file())
        .and_then(|p| hash_file_streaming(p).ok().map(|(_, b3, _)| b3));
    let matches_blake3 = current_blake3
        .as_deref()
        .is_some_and(|h| h.eq_ignore_ascii_case(&artifact.blake3));
    let matches_version = opts
        .current_version
        .as_deref()
        .is_some_and(|v| v.trim() == manifest.version.trim());
    let ahead_of_channel = match (opts.current_version_code, artifact.version_code) {
        (Some(cur_vc), Some(rem_vc)) => cur_vc > rem_vc,
        _ => false,
    };
    let same_version_code = match (opts.current_version_code, artifact.version_code) {
        (Some(cur_vc), Some(rem_vc)) => cur_vc == rem_vc,
        _ => false,
    };
    let already_current =
        matches_blake3 || same_version_code || (current_blake3.is_none() && matches_version);

    if ahead_of_channel && !opts.force {
        return Ok(VerifiedArtifactUpdateReport {
            ok: true,
            action: "ahead_of_channel".to_string(),
            update_available: false,
            channel: manifest.channel,
            target: opts.target,
            current_version: opts.current_version,
            current_version_code: opts.current_version_code,
            version: manifest.version,
            remote_version_code: artifact.version_code,
            git_sha: manifest.git_sha,
            published_at_ms: manifest.published_at_ms,
            filename: artifact.filename.clone(),
            size_bytes: artifact.size_bytes,
            blake3: artifact.blake3.clone(),
            sha256: artifact.sha256.clone(),
            signer_key_id: sig.key_id,
            saved_path: None,
        });
    }

    if opts.check_only || (already_current && !opts.force) {
        return Ok(VerifiedArtifactUpdateReport {
            ok: true,
            action: if already_current {
                "up_to_date".to_string()
            } else {
                "update_available".to_string()
            },
            update_available: !already_current,
            channel: manifest.channel,
            target: opts.target,
            current_version: opts.current_version,
            current_version_code: opts.current_version_code,
            version: manifest.version,
            remote_version_code: artifact.version_code,
            git_sha: manifest.git_sha,
            published_at_ms: manifest.published_at_ms,
            filename: artifact.filename.clone(),
            size_bytes: artifact.size_bytes,
            blake3: artifact.blake3.clone(),
            sha256: artifact.sha256.clone(),
            signer_key_id: sig.key_id,
            saved_path: None,
        });
    }

    let dest_dir = opts
        .dest_dir
        .as_deref()
        .ok_or_else(|| anyhow!("dest_dir is required when downloading a verified update artifact"))?;
    std::fs::create_dir_all(dest_dir)?;
    cleanup_stale_staging_files(dest_dir);

    let ext = Path::new(&artifact.filename)
        .extension()
        .and_then(|e| e.to_str())
        .filter(|e| !e.is_empty() && e.chars().all(|c| c.is_ascii_alphanumeric()))
        .unwrap_or("bin");
    let short_sha: String = manifest
        .git_sha
        .chars()
        .filter(|c| c.is_ascii_hexdigit())
        .take(8)
        .collect();
    let short_tag = if short_sha.is_empty() {
        "latest".to_string()
    } else {
        short_sha
    };
    let final_path = dest_dir.join(format!("nexus-update-{}.{}", short_tag, ext));
    let staging_path = dest_dir.join(format!(
        ".nexus-update-{}-{}.tmp",
        std::process::id(),
        now_ms()
    ));

    // If an already-downloaded file at `final_path` matches exact size + BLAKE3 + SHA-256, reuse it!
    let cached_valid = if final_path.is_file() {
        hash_file_streaming(&final_path).ok().is_some_and(|(sz, b3, sha)| {
            sz == artifact.size_bytes
                && b3.eq_ignore_ascii_case(&artifact.blake3)
                && sha.eq_ignore_ascii_case(&artifact.sha256)
        })
    } else {
        false
    };

    if !cached_valid {
        let artifact_url = match &artifact.url {
            Some(u) if u.starts_with("https://") || u.starts_with("http://") => u.clone(),
            Some(rel) => format!("{}/{}", channel_base, rel.trim_start_matches('/')),
            None => format!("{}/{}", channel_base, artifact.filename),
        };
        let download_res =
            http_stream_to_file_verified(&artifact_url, &staging_path, artifact.size_bytes).await;
        let (actual_size, actual_b3, actual_sha) = match download_res {
            Ok(v) => v,
            Err(e) => {
                let _ = std::fs::remove_file(&staging_path);
                return Err(e);
            }
        };
        if actual_size != artifact.size_bytes
            || !actual_b3.eq_ignore_ascii_case(&artifact.blake3)
            || !actual_sha.eq_ignore_ascii_case(&artifact.sha256)
        {
            let _ = std::fs::remove_file(&staging_path);
            anyhow::bail!(
                "Downloaded artifact integrity mismatch (expected size={}, blake3={}, sha256={}; got size={}, blake3={}, sha256={})",
                artifact.size_bytes,
                artifact.blake3,
                artifact.sha256,
                actual_size,
                actual_b3,
                actual_sha
            );
        }
        if final_path.exists() {
            let _ = std::fs::remove_file(&final_path);
        }
        std::fs::rename(&staging_path, &final_path)?;
        sync_parent_dir(&final_path);

        // Clean up older verified update artifacts in `dest_dir` so cache never grows unbounded
        if let Ok(entries) = std::fs::read_dir(dest_dir) {
            for ent in entries.flatten() {
                let p = ent.path();
                if p != final_path {
                    if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                        if name.starts_with("nexus-update-") {
                            let _ = std::fs::remove_file(&p);
                        }
                    }
                }
            }
        }
    }

    Ok(VerifiedArtifactUpdateReport {
        ok: true,
        action: "downloaded".to_string(),
        update_available: true,
        channel: manifest.channel,
        target: opts.target,
        current_version: opts.current_version,
        current_version_code: opts.current_version_code,
        version: manifest.version,
        remote_version_code: artifact.version_code,
        git_sha: manifest.git_sha,
        published_at_ms: manifest.published_at_ms,
        filename: artifact.filename.clone(),
        size_bytes: artifact.size_bytes,
        blake3: artifact.blake3.clone(),
        sha256: artifact.sha256.clone(),
        signer_key_id: sig.key_id,
        saved_path: Some(final_path.display().to_string()),
    })
}

// =============================================================================
// Zero-dependency HTTPS/HTTP Streaming Client (TLS 1.3/1.2 + Mozilla WebPKI Roots)
// =============================================================================

#[derive(Debug, Clone)]
struct ParsedUrl {
    https: bool,
    host: String,
    port: u16,
    path_and_query: String,
}

fn parse_http_url(url: &str) -> Result<ParsedUrl> {
    let (https, rest) = if let Some(r) = url.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = url.strip_prefix("http://") {
        (false, r)
    } else {
        anyhow::bail!("Unsupported URL scheme in '{}' (expected https://)", url);
    };
    let (authority, path_and_query) = match rest.find('/') {
        Some(idx) => (&rest[..idx], rest[idx..].to_string()),
        None => (rest, "/".to_string()),
    };
    let (host, port) = if authority.starts_with('[') {
        // IPv6 literal: [::1]:8080
        let end = authority
            .find(']')
            .ok_or_else(|| anyhow!("Malformed IPv6 host in '{}'", url))?;
        let h = &authority[1..end];
        let p = if let Some(pstr) = authority[end + 1..].strip_prefix(':') {
            pstr.parse::<u16>()
                .with_context(|| format!("Invalid port in '{}'", url))?
        } else if https {
            443
        } else {
            80
        };
        (h.to_string(), p)
    } else if let Some((h, pstr)) = authority.rsplit_once(':') {
        let p = pstr
            .parse::<u16>()
            .with_context(|| format!("Invalid port in '{}'", url))?;
        (h.to_string(), p)
    } else {
        (authority.to_string(), if https { 443 } else { 80 })
    };
    if host.is_empty() {
        anyhow::bail!("Missing host in URL '{}'", url);
    }
    Ok(ParsedUrl {
        https,
        host,
        port,
        path_and_query,
    })
}

fn is_loopback_host(host: &str) -> bool {
    host.eq_ignore_ascii_case("localhost") || host == "127.0.0.1" || host == "::1"
}

fn resolve_redirect(current: &ParsedUrl, location: &str) -> Result<String> {
    if location.starts_with("https://") || location.starts_with("http://") {
        return Ok(location.to_string());
    }
    let scheme = if current.https { "https" } else { "http" };
    let default_port = if current.https { 443 } else { 80 };
    let authority = if current.port == default_port {
        current.host.clone()
    } else {
        format!("{}:{}", current.host, current.port)
    };
    if location.starts_with('/') {
        Ok(format!("{}://{}{}", scheme, authority, location))
    } else {
        Ok(format!("{}://{}/{}", scheme, authority, location))
    }
}

fn build_webpki_tls_connector() -> Result<tokio_rustls::TlsConnector> {
    let mut root_store = rustls::RootCertStore::empty();
    root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    // Public internet CDNs (GitHub Releases / Fastly / Cloudflare) require hybrid PQ preference
    // with standard X25519/P-256 fallback (`MigrationHybrid`), unlike internal mesh PQ-only mTLS.
    let provider = Arc::new(build_rustls_provider_for_profile(
        CryptoProfile::MigrationHybrid,
    ));
    let client_cfg = rustls::ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .context("Failed configuring TLS protocol versions")?
        .with_root_certificates(root_store)
        .with_no_client_auth();
    Ok(tokio_rustls::TlsConnector::from(Arc::new(client_cfg)))
}

enum HttpStream {
    Plain(TcpStream),
    Tls(Box<tokio_rustls::client::TlsStream<TcpStream>>),
}

impl AsyncRead for HttpStream {
    fn poll_read(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
        buf: &mut tokio::io::ReadBuf<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        match self.get_mut() {
            HttpStream::Plain(s) => std::pin::Pin::new(s).poll_read(cx, buf),
            HttpStream::Tls(s) => std::pin::Pin::new(s.as_mut()).poll_read(cx, buf),
        }
    }
}

impl AsyncWrite for HttpStream {
    fn poll_write(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
        buf: &[u8],
    ) -> std::task::Poll<std::io::Result<usize>> {
        match self.get_mut() {
            HttpStream::Plain(s) => std::pin::Pin::new(s).poll_write(cx, buf),
            HttpStream::Tls(s) => std::pin::Pin::new(s.as_mut()).poll_write(cx, buf),
        }
    }
    fn poll_flush(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        match self.get_mut() {
            HttpStream::Plain(s) => std::pin::Pin::new(s).poll_flush(cx),
            HttpStream::Tls(s) => std::pin::Pin::new(s.as_mut()).poll_flush(cx),
        }
    }
    fn poll_shutdown(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<std::io::Result<()>> {
        match self.get_mut() {
            HttpStream::Plain(s) => std::pin::Pin::new(s).poll_shutdown(cx),
            HttpStream::Tls(s) => std::pin::Pin::new(s.as_mut()).poll_shutdown(cx),
        }
    }
}

struct OpenedHttpResponse {
    stream: HttpStream,
    preface_bytes: Vec<u8>,
    content_length: Option<u64>,
    is_chunked: bool,
}

async fn open_http_get_following_redirects(url: &str) -> Result<OpenedHttpResponse> {
    let mut current_url = url.to_string();
    let mut started_https = current_url.starts_with("https://");

    for hop in 0..=MAX_REDIRECTS {
        let parsed = parse_http_url(&current_url)?;
        if !parsed.https && !is_loopback_host(&parsed.host) {
            anyhow::bail!(
                "Refusing insecure non-HTTPS update URL '{}' (HTTPS required for non-loopback hosts)",
                current_url
            );
        }
        if started_https && !parsed.https {
            anyhow::bail!(
                "Refusing HTTPS -> HTTP downgrade redirect to '{}'",
                current_url
            );
        }
        started_https |= parsed.https;

        let tcp = tokio::time::timeout(
            Duration::from_secs(20),
            TcpStream::connect((parsed.host.as_str(), parsed.port)),
        )
        .await
        .map_err(|_| anyhow!("TCP connect timed out for {}:{}", parsed.host, parsed.port))?
        .with_context(|| format!("TCP connect failed for {}:{}", parsed.host, parsed.port))?;

        let mut stream = if parsed.https {
            let connector = build_webpki_tls_connector()?;
            let server_name = rustls::pki_types::ServerName::try_from(parsed.host.clone())
                .map_err(|_| anyhow!("Invalid TLS SNI host '{}'", parsed.host))?;
            let tls = tokio::time::timeout(
                Duration::from_secs(20),
                connector.connect(server_name, tcp),
            )
            .await
            .map_err(|_| anyhow!("TLS handshake timed out for {}", parsed.host))?
            .with_context(|| format!("TLS handshake failed for {}", parsed.host))?;
            HttpStream::Tls(Box::new(tls))
        } else {
            HttpStream::Plain(tcp)
        };

        let host_hdr = if (parsed.https && parsed.port == 443) || (!parsed.https && parsed.port == 80)
        {
            parsed.host.clone()
        } else {
            format!("{}:{}", parsed.host, parsed.port)
        };
        let req = format!(
            "GET {} HTTP/1.1\r\nHost: {}\r\nUser-Agent: nexus-io-updater/{}\r\nAccept: */*\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n",
            parsed.path_and_query,
            host_hdr,
            env!("CARGO_PKG_VERSION")
        );
        stream.write_all(req.as_bytes()).await?;
        stream.flush().await?;

        // Read HTTP response headers (bounded to 64 KiB)
        let mut head_buf = Vec::with_capacity(4096);
        let mut tmp = [0u8; 4096];
        let header_end = loop {
            if let Some(pos) = head_buf.windows(4).position(|w| w == b"\r\n\r\n") {
                break pos;
            }
            if head_buf.len() > 64 * 1024 {
                anyhow::bail!("HTTP response header exceeded 64 KiB from {}", current_url);
            }
            let n = tokio::time::timeout(Duration::from_secs(30), stream.read(&mut tmp))
                .await
                .map_err(|_| anyhow!("Timed out reading HTTP response headers from {}", current_url))??;
            if n == 0 {
                anyhow::bail!("Unexpected EOF reading HTTP headers from {}", current_url);
            }
            head_buf.extend_from_slice(&tmp[..n]);
        };

        let header_str = String::from_utf8_lossy(&head_buf[..header_end]);
        let mut lines = header_str.lines();
        let status_line = lines.next().unwrap_or("");
        let status_code: u16 = status_line
            .split_whitespace()
            .nth(1)
            .and_then(|s| s.parse().ok())
            .ok_or_else(|| anyhow!("Malformed HTTP status line: {}", status_line))?;

        let mut location: Option<String> = None;
        let mut content_length: Option<u64> = None;
        let mut is_chunked = false;
        for line in lines {
            if let Some((k, v)) = line.split_once(':') {
                let key = k.trim();
                let val = v.trim();
                if key.eq_ignore_ascii_case("location") {
                    location = Some(val.to_string());
                } else if key.eq_ignore_ascii_case("content-length") {
                    content_length = val.parse::<u64>().ok();
                } else if key.eq_ignore_ascii_case("transfer-encoding")
                    && val.to_ascii_lowercase().contains("chunked")
                {
                    is_chunked = true;
                }
            }
        }

        if matches!(status_code, 301 | 302 | 303 | 307 | 308) {
            let loc = location
                .ok_or_else(|| anyhow!("HTTP {} redirect missing Location header", status_code))?;
            if hop == MAX_REDIRECTS {
                anyhow::bail!("Exceeded maximum {} HTTP redirects", MAX_REDIRECTS);
            }
            current_url = resolve_redirect(&parsed, &loc)?;
            continue;
        }
        if status_code != 200 {
            anyhow::bail!("HTTP {} fetching {}", status_code, current_url);
        }

        let preface_bytes = head_buf[header_end + 4..].to_vec();
        return Ok(OpenedHttpResponse {
            stream,
            preface_bytes,
            content_length,
            is_chunked,
        });
    }
    anyhow::bail!("Exceeded maximum {} HTTP redirects", MAX_REDIRECTS)
}

async fn read_http_body_streaming<F>(
    mut resp: OpenedHttpResponse,
    max_bytes: u64,
    mut on_chunk: F,
) -> Result<u64>
where
    F: FnMut(&[u8]) -> Result<()>,
{
    if let Some(cl) = resp.content_length {
        if cl > max_bytes {
            anyhow::bail!(
                "Remote Content-Length {} exceeds allowed maximum {} bytes",
                cl,
                max_bytes
            );
        }
    }

    if !resp.is_chunked {
        let mut total: u64 = 0;
        if !resp.preface_bytes.is_empty() {
            total = total.saturating_add(resp.preface_bytes.len() as u64);
            if total > max_bytes {
                anyhow::bail!("Response exceeded max {} bytes", max_bytes);
            }
            on_chunk(&resp.preface_bytes)?;
        }
        let mut buf = vec![0u8; STREAM_BUF_SIZE];
        loop {
            if let Some(cl) = resp.content_length {
                if total >= cl {
                    break;
                }
            }
            let n = tokio::time::timeout(Duration::from_secs(60), resp.stream.read(&mut buf))
                .await
                .map_err(|_| anyhow!("Timed out streaming response body"))??;
            if n == 0 {
                break;
            }
            total = total.saturating_add(n as u64);
            if total > max_bytes {
                anyhow::bail!("Response exceeded max {} bytes", max_bytes);
            }
            on_chunk(&buf[..n])?;
        }
        if let Some(cl) = resp.content_length {
            if total != cl {
                anyhow::bail!("Truncated HTTP response: expected {} bytes, got {}", cl, total);
            }
        }
        return Ok(total);
    }

    // Streaming HTTP/1.1 chunked transfer decoder (zero full-body buffering)
    let mut pending = resp.preface_bytes;
    let mut read_buf = vec![0u8; STREAM_BUF_SIZE];
    let mut total: u64 = 0;
    loop {
        let crlf_pos = loop {
            if let Some(pos) = pending.windows(2).position(|w| w == b"\r\n") {
                break pos;
            }
            if pending.len() > 1024 {
                anyhow::bail!("HTTP chunk header line exceeded 1 KiB limit");
            }
            let n = tokio::time::timeout(Duration::from_secs(60), resp.stream.read(&mut read_buf))
                .await
                .map_err(|_| anyhow!("Timed out reading chunk header"))??;
            if n == 0 {
                anyhow::bail!("Unexpected EOF reading chunked header");
            }
            pending.extend_from_slice(&read_buf[..n]);
        };
        let len_str = std::str::from_utf8(&pending[..crlf_pos])
            .map_err(|_| anyhow!("Invalid UTF-8 in chunk size line"))?
            .split(';')
            .next()
            .unwrap_or("")
            .trim();
        let chunk_len = usize::from_str_radix(len_str, 16)
            .with_context(|| format!("Invalid hex chunk size '{}'", len_str))?;
        pending.drain(..crlf_pos + 2);
        if chunk_len == 0 {
            break;
        }
        let mut remaining = chunk_len;
        while remaining > 0 {
            if pending.is_empty() {
                let n = tokio::time::timeout(
                    Duration::from_secs(60),
                    resp.stream.read(&mut read_buf),
                )
                .await
                .map_err(|_| anyhow!("Timed out reading chunk payload"))??;
                if n == 0 {
                    anyhow::bail!("Unexpected EOF inside HTTP chunk payload");
                }
                pending.extend_from_slice(&read_buf[..n]);
            }
            let take = remaining.min(pending.len());
            total = total.saturating_add(take as u64);
            if total > max_bytes {
                anyhow::bail!("Chunked response exceeded max {} bytes", max_bytes);
            }
            on_chunk(&pending[..take])?;
            pending.drain(..take);
            remaining -= take;
        }
        // Consume trailing `\r\n` after chunk payload
        while pending.len() < 2 {
            let n = tokio::time::timeout(Duration::from_secs(60), resp.stream.read(&mut read_buf))
                .await
                .map_err(|_| anyhow!("Timed out reading chunk terminator"))??;
            if n == 0 {
                anyhow::bail!("Unexpected EOF reading chunk terminator");
            }
            pending.extend_from_slice(&read_buf[..n]);
        }
        if &pending[..2] != b"\r\n" {
            anyhow::bail!("Malformed HTTP chunk terminator");
        }
        pending.drain(..2);
    }
    Ok(total)
}

async fn http_fetch_bytes(url: &str, max_bytes: usize) -> Result<Vec<u8>> {
    let resp = open_http_get_following_redirects(url).await?;
    let mut out = Vec::new();
    read_http_body_streaming(resp, max_bytes as u64, |chunk| {
        out.extend_from_slice(chunk);
        Ok(())
    })
    .await?;
    Ok(out)
}

async fn http_stream_to_file_verified(
    url: &str,
    dest_path: &Path,
    expected_size_bytes: u64,
) -> Result<(u64, String, String)> {
    use std::io::Write;
    let resp = open_http_get_following_redirects(url).await?;
    let mut file = std::fs::File::create(dest_path)
        .with_context(|| format!("Failed creating staging file '{}'", dest_path.display()))?;
    let mut b3 = blake3::Hasher::new();
    let mut sha = Sha256::new();
    let total = read_http_body_streaming(resp, expected_size_bytes, |chunk| {
        file.write_all(chunk)?;
        b3.update(chunk);
        sha.update(chunk);
        Ok(())
    })
    .await?;
    file.sync_all()?;
    Ok((
        total,
        b3.finalize().to_hex().to_string(),
        hex::encode(sha.finalize()),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::security::crypto::generate_signing_keypair;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_mock_cdn(files: BTreeMap<String, Vec<u8>>) -> String {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let files = Arc::new(files);
        tokio::spawn(async move {
            loop {
                let Ok((mut sock, _)) = listener.accept().await else {
                    break;
                };
                let files = files.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let n = sock.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let path = req
                        .lines()
                        .next()
                        .and_then(|l| l.split_whitespace().nth(1))
                        .unwrap_or("/");
                    if let Some(redirect_target) = path.strip_prefix("/redirect") {
                        let resp = format!(
                            "HTTP/1.1 302 Found\r\nLocation: {}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                            redirect_target
                        );
                        let _ = sock.write_all(resp.as_bytes()).await;
                        return;
                    }
                    if let Some(body) = files.get(path) {
                        let hdr = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len()
                        );
                        let _ = sock.write_all(hdr.as_bytes()).await;
                        let _ = sock.write_all(body).await;
                    } else {
                        let _ = sock
                            .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                            .await;
                    }
                });
            }
        });
        format!("http://{}", addr)
    }

    #[tokio::test]
    async fn test_signed_release_update_rollback_and_fail_closed_security() {
        let tmp = std::env::temp_dir().join(format!("nexus-upd-test-{}", uuid::Uuid::new_v4()));
        let artifacts_dir = tmp.join("artifacts");
        let out_dir = tmp.join("signed");
        let install_dir = tmp.join("install");
        std::fs::create_dir_all(&artifacts_dir).unwrap();
        std::fs::create_dir_all(&install_dir).unwrap();

        let (sk, pk) = generate_signing_keypair(SignatureAlgorithm::Ed25519).unwrap();
        let trust = ReleaseTrustStore::from_keys(vec![trust::ReleaseTrustKey {
            key_id: "test-key-v1".to_string(),
            algorithm: SignatureAlgorithm::Ed25519,
            public_key_b64: pk.clone(),
            revoked: false,
        }]);

        let target_key = current_host_target();
        let filename = KNOWN_RELEASE_TARGETS
            .iter()
            .find(|(k, _)| *k == target_key)
            .map(|(_, f)| *f)
            .unwrap_or("nexus-windows-x86_64.exe");
        let new_bytes = b"NEXUS-NEW-BINARY-PAYLOAD-V2".to_vec();
        std::fs::write(artifacts_dir.join(filename), &new_bytes).unwrap();

        let (manifest, sig) = build_and_sign_release_manifest(
            "beta",
            "0.2.0-beta.1",
            "deadbeef",
            &artifacts_dir,
            &out_dir,
            "test-key-v1",
            SignatureAlgorithm::Ed25519,
            &sk,
            Some(2_000_000),
            vec!["core".to_string(), "exec-gpu".to_string()],
        )
        .unwrap();

        let raw_manifest = std::fs::read(out_dir.join("manifest.json")).unwrap();
        let raw_sig = std::fs::read(out_dir.join("manifest.json.sig")).unwrap();

        // 1. Negative test: tampered manifest must fail closed
        let mut tampered_manifest = raw_manifest.clone();
        tampered_manifest.push(b' ');
        assert!(
            verify_and_parse_manifest(&trust, "beta", &tampered_manifest, &raw_sig).is_err(),
            "Tampered manifest must fail closed"
        );

        // 2. Negative test: wrong channel must fail closed
        assert!(
            verify_and_parse_manifest(&trust, "stable", &raw_manifest, &raw_sig).is_err(),
            "Channel mismatch must fail closed"
        );

        // 3. Negative test: revoked signer must fail closed
        let revoked_trust = ReleaseTrustStore::from_keys(vec![trust::ReleaseTrustKey {
            key_id: "test-key-v1".to_string(),
            algorithm: SignatureAlgorithm::Ed25519,
            public_key_b64: pk.clone(),
            revoked: true,
        }]);
        assert!(
            verify_and_parse_manifest(&revoked_trust, "beta", &raw_manifest, &raw_sig).is_err(),
            "Revoked signer must fail closed"
        );

        // 4. Live mock CDN with HTTP 302 redirect + full atomic swap + idempotency + rollback
        let mut cdn_files = BTreeMap::new();
        cdn_files.insert("/beta/manifest.json".to_string(), raw_manifest.clone());
        cdn_files.insert("/beta/manifest.json.sig".to_string(), raw_sig.clone());
        cdn_files.insert(format!("/beta/{}", filename), new_bytes.clone());
        let base_url = format!("{}/redirect", spawn_mock_cdn(cdn_files).await);

        let exe_path = install_dir.join("nexus.exe");
        std::fs::write(&exe_path, b"OLD-BINARY-V1").unwrap();

        let opts = SelfUpdateOptions {
            channel: "beta".to_string(),
            base_url: base_url.clone(),
            check_only: false,
            force: false,
            allow_downgrade: false,
            target_override: Some(target_key.to_string()),
            exe_path_override: Some(exe_path.clone()),
            skip_exec_probe: true,
        };
        let rep = run_self_update(&opts, &trust).await.unwrap();
        assert_eq!(rep.action, "updated");
        assert_eq!(rep.signer_key_id, sig.key_id);
        assert_eq!(std::fs::read(&exe_path).unwrap(), new_bytes);
        assert_eq!(
            std::fs::read(backup_path_for_exe(&exe_path)).unwrap(),
            b"OLD-BINARY-V1"
        );

        // Second run must report up_to_date
        let rep2 = run_self_update(&opts, &trust).await.unwrap();
        assert_eq!(rep2.action, "up_to_date");

        // 5. Anti-rollback: older published_at_ms must be rejected without --allow-downgrade
        let older_out = tmp.join("older_signed");
        let _ = build_and_sign_release_manifest(
            "beta",
            "0.1.0-beta.0",
            "11111111",
            &artifacts_dir,
            &older_out,
            "test-key-v1",
            SignatureAlgorithm::Ed25519,
            &sk,
            Some(1_000_000),
            vec!["core".to_string()],
        )
        .unwrap();
        let mut older_files = BTreeMap::new();
        older_files.insert(
            "/beta/manifest.json".to_string(),
            std::fs::read(older_out.join("manifest.json")).unwrap(),
        );
        older_files.insert(
            "/beta/manifest.json.sig".to_string(),
            std::fs::read(older_out.join("manifest.json.sig")).unwrap(),
        );
        let older_url = spawn_mock_cdn(older_files).await;
        let mut downgrade_opts = opts.clone();
        downgrade_opts.base_url = older_url;
        assert!(
            run_self_update(&downgrade_opts, &trust).await.is_err(),
            "Downgrade to older published_at_ms must fail closed"
        );

        // 6. Negative test: corrupted binary bytes served by CDN must fail BLAKE3 check & leave live binary intact
        let mut corrupt_files = BTreeMap::new();
        corrupt_files.insert("/beta/manifest.json".to_string(), raw_manifest);
        corrupt_files.insert("/beta/manifest.json.sig".to_string(), raw_sig);
        corrupt_files.insert(
            format!("/beta/{}", filename),
            b"CORRUPTED-PAYLOAD-SAME-LEN!".to_vec(),
        );
        assert_eq!(
            b"CORRUPTED-PAYLOAD-SAME-LEN!".len(),
            manifest.targets[target_key].size_bytes as usize
        );
        let corrupt_url = spawn_mock_cdn(corrupt_files).await;
        let mut corrupt_opts = opts.clone();
        corrupt_opts.base_url = corrupt_url;
        corrupt_opts.force = true;
        assert!(
            run_self_update(&corrupt_opts, &trust).await.is_err(),
            "Corrupted artifact bytes must fail BLAKE3 verification"
        );
        assert_eq!(std::fs::read(&exe_path).unwrap(), new_bytes);

        // 7. Rollback restores OLD-BINARY-V1 cleanly
        let rb = rollback_self_update(Some(&exe_path), true).await.unwrap();
        assert_eq!(rb["action"], "rolled_back");
        assert_eq!(std::fs::read(&exe_path).unwrap(), b"OLD-BINARY-V1");

        // 8. Security hardening: corrupt update state fails closed unless --allow-downgrade
        let state_file = state_path_for_exe(&exe_path);
        std::fs::write(&state_file, b"{corrupt json").unwrap();
        assert!(
            run_self_update(&opts, &trust).await.is_err(),
            "Corrupt .nexus-update-state.json must fail closed"
        );
        let _ = std::fs::remove_file(&state_file);

        // 9. Security hardening: expired manifest and path-traversal filename fail closed
        let mut expired = manifest.clone();
        expired.expires_at_ms = Some(1);
        let exp_raw = serde_json::to_vec_pretty(&expired).unwrap();
        let exp_sig = serde_json::to_vec_pretty(
            &ReleaseTrustStore::sign_manifest_bytes("test-key-v1", SignatureAlgorithm::Ed25519, &sk, &exp_raw).unwrap(),
        ).unwrap();
        assert!(
            verify_and_parse_manifest(&trust, "beta", &exp_raw, &exp_sig).is_err(),
            "Expired manifest must fail closed"
        );

        let mut traversal = manifest.clone();
        traversal.targets.get_mut(target_key).unwrap().filename = "../evil.exe".to_string();
        let trav_raw = serde_json::to_vec_pretty(&traversal).unwrap();
        let trav_sig = serde_json::to_vec_pretty(
            &ReleaseTrustStore::sign_manifest_bytes("test-key-v1", SignatureAlgorithm::Ed25519, &sk, &trav_raw).unwrap(),
        ).unwrap();
        assert!(
            verify_and_parse_manifest(&trust, "beta", &trav_raw, &trav_sig).is_err(),
            "Path-traversal artifact filename must fail closed"
        );

        // 10. Crash recovery: stale `.nexus-update-*.tmp` files are cleaned up automatically
        let stale = install_dir.join(".nexus-update-99999-1.tmp");
        std::fs::write(&stale, b"stale-partial-download").unwrap();
        let rep_clean = run_self_update(&opts, &trust).await.unwrap();
        assert_eq!(rep_clean.action, "updated");
        assert!(!stale.exists(), "Stale staging file must be cleaned up on update");

        // 11. Android / HostOpCode::HostUpdate verified artifact check + streaming download + cache reuse
        let apk_dir = tmp.join("android_artifacts");
        let apk_signed = tmp.join("android_signed");
        std::fs::create_dir_all(&apk_dir).unwrap();
        let apk_bytes = b"PK\x03\x04FAKE-SIGNED-ANDROID-APK-V2";
        std::fs::write(apk_dir.join("nexus-android-arm64.apk"), apk_bytes).unwrap();
        build_and_sign_release_manifest(
            "beta",
            "0.1.0-beta.cafebabe",
            "cafebabecafebabecafebabecafebabecafebabe",
            &apk_dir,
            &apk_signed,
            "test-key-v1",
            SignatureAlgorithm::Ed25519,
            &sk,
            Some(now_ms().saturating_add(1000)),
            vec!["core".into(), "net-vpn".into()],
        )
        .unwrap();
        let mut apk_cdn_files = BTreeMap::new();
        apk_cdn_files.insert(
            "/beta/manifest.json".to_string(),
            std::fs::read(apk_signed.join("manifest.json")).unwrap(),
        );
        apk_cdn_files.insert(
            "/beta/manifest.json.sig".to_string(),
            std::fs::read(apk_signed.join("manifest.json.sig")).unwrap(),
        );
        apk_cdn_files.insert(
            "/beta/nexus-android-arm64.apk".to_string(),
            apk_bytes.to_vec(),
        );
        let apk_base_url = spawn_mock_cdn(apk_cdn_files).await;
        let installed_apk = tmp.join("installed-v1.apk");
        std::fs::write(&installed_apk, b"PK\x03\x04OLD-APK-V1").unwrap();
        let updates_cache = tmp.join("android-cache-updates");

        let chk = check_or_download_verified_artifact(
            VerifiedArtifactUpdateOptions {
                channel: "beta".into(),
                base_url: apk_base_url.clone(),
                target: "android-arm64".into(),
                check_only: true,
                force: false,
                installed_artifact_path: Some(installed_apk.clone()),
                current_version: Some("0.1.0-beta.old".into()),
                current_version_code: Some(1060),
                dest_dir: None,
            },
            &trust,
        )
        .await
        .unwrap();
        assert!(chk.update_available);
        assert_eq!(chk.action, "update_available");
        assert_eq!(chk.filename, "nexus-android-arm64.apk");

        let dl = check_or_download_verified_artifact(
            VerifiedArtifactUpdateOptions {
                channel: "beta".into(),
                base_url: apk_base_url.clone(),
                target: "android-arm64".into(),
                check_only: false,
                force: false,
                installed_artifact_path: Some(installed_apk.clone()),
                current_version: Some("0.1.0-beta.old".into()),
                current_version_code: Some(1060),
                dest_dir: Some(updates_cache.clone()),
            },
            &trust,
        )
        .await
        .unwrap();
        assert_eq!(dl.action, "downloaded");
        let saved_apk = PathBuf::from(dl.saved_path.expect("must return saved_path"));
        assert!(saved_apk.is_file());
        assert_eq!(std::fs::read(&saved_apk).unwrap(), apk_bytes);

        // Once installed APK matches the downloaded bytes, check reports up_to_date
        let chk2 = check_or_download_verified_artifact(
            VerifiedArtifactUpdateOptions {
                channel: "beta".into(),
                base_url: apk_base_url,
                target: "android-arm64".into(),
                check_only: true,
                force: false,
                installed_artifact_path: Some(saved_apk),
                current_version: Some("0.1.0-beta.cafebabe".into()),
                current_version_code: Some(1067),
                dest_dir: None,
            },
            &trust,
        )
        .await
        .unwrap();
        assert!(!chk2.update_available);
        assert_eq!(chk2.action, "up_to_date");

        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// Child-process entrypoint for `rc1_5_updater_real_process_crash_recovery_and_key_rotation_drills`.
    /// When run normally under `cargo test`, exits immediately unless `NEXUS_RC1_5_CRASH_CHILD=1`.
    #[tokio::test]
    async fn rc1_5_crash_drill_child_entry() {
        if std::env::var("NEXUS_RC1_5_CRASH_CHILD").as_deref() != Ok("1") {
            return;
        }
        let base_url = std::env::var("NEXUS_RC1_5_BASE_URL").unwrap();
        let exe_path = PathBuf::from(std::env::var("NEXUS_RC1_5_EXE_PATH").unwrap());
        let pub_b64 = std::env::var("NEXUS_RC1_5_PUBKEY_B64").unwrap();
        let trust = ReleaseTrustStore::from_keys(vec![trust::ReleaseTrustKey {
            key_id: "drill-key-v1".to_string(),
            algorithm: SignatureAlgorithm::Ed25519,
            public_key_b64: pub_b64,
            revoked: false,
        }]);
        let opts = SelfUpdateOptions {
            channel: "beta".to_string(),
            base_url,
            target_override: None,
            check_only: false,
            force: true,
            allow_downgrade: true,
            exe_path_override: Some(exe_path),
            skip_exec_probe: true,
        };
        let _ = run_self_update(&opts, &trust).await;
    }

    /// Spawn a mock HTTP server that sends manifest + sig cleanly, and stalls mid-body while
    /// streaming the artifact so a real child updater process writes partial bytes to disk
    /// and can be hard-killed (`child.kill()`) mid-download!
    async fn spawn_stalling_mock_cdn(
        manifest_bytes: Vec<u8>,
        sig_bytes: Vec<u8>,
        artifact_path: String,
        artifact_total_len: usize,
        partial_prefix: Vec<u8>,
    ) -> (String, Arc<tokio::sync::Notify>) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let sent_notify = Arc::new(tokio::sync::Notify::new());
        let sent_clone = sent_notify.clone();
        tokio::spawn(async move {
            loop {
                let Ok((mut stream, _)) = listener.accept().await else {
                    break;
                };
                let m = manifest_bytes.clone();
                let s = sig_bytes.clone();
                let ap = artifact_path.clone();
                let pp = partial_prefix.clone();
                let notify = sent_clone.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 4096];
                    let n = stream.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let path = req
                        .lines()
                        .next()
                        .and_then(|l| l.split_whitespace().nth(1))
                        .unwrap_or("/");
                    if path == "/beta/manifest.json" {
                        let hdr = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            m.len()
                        );
                        let _ = stream.write_all(hdr.as_bytes()).await;
                        let _ = stream.write_all(&m).await;
                    } else if path == "/beta/manifest.json.sig" {
                        let hdr = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            s.len()
                        );
                        let _ = stream.write_all(hdr.as_bytes()).await;
                        let _ = stream.write_all(&s).await;
                    } else if path == ap {
                        // Send headers with full Content-Length, flush partial bytes to disk,
                        // then hold socket open until parent kills the child process!
                        let hdr = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            artifact_total_len
                        );
                        let _ = stream.write_all(hdr.as_bytes()).await;
                        let _ = stream.write_all(&pp).await;
                        let _ = stream.flush().await;
                        notify.notify_waiters();
                        tokio::time::sleep(Duration::from_secs(30)).await;
                    } else {
                        let _ = stream
                            .write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n")
                            .await;
                    }
                });
            }
        });
        (format!("http://{}", addr), sent_notify)
    }

    #[tokio::test]
    async fn rc1_5_updater_real_process_crash_recovery_and_key_rotation_drills() {
        let tmp = std::env::temp_dir().join(format!(
            "nexus_updater_rc1_5_drill_{}_{}",
            std::process::id(),
            now_ms()
        ));
        let artifacts_dir = tmp.join("artifacts");
        let signed_v1_dir = tmp.join("signed_v1");
        let signed_v2_dir = tmp.join("signed_v2");
        let install_dir = tmp.join("install");
        std::fs::create_dir_all(&artifacts_dir).unwrap();
        std::fs::create_dir_all(&install_dir).unwrap();

        let target_key = current_host_target();
        let filename = KNOWN_RELEASE_TARGETS
            .iter()
            .find(|(k, _)| *k == target_key)
            .map(|(_, f)| *f)
            .unwrap_or("nexus-windows-x86_64.exe");
        let new_bytes = b"NEW-SIGNED-BINARY-V2-RC1-5-PAYLOAD-0123456789ABCDEF".to_vec();
        std::fs::write(artifacts_dir.join(filename), &new_bytes).unwrap();

        let (sk_v1, pk_v1) = generate_signing_keypair(SignatureAlgorithm::Ed25519).unwrap();
        let (sk_v2, pk_v2) = generate_signing_keypair(SignatureAlgorithm::Ed25519).unwrap();

        build_and_sign_release_manifest(
            "beta",
            "0.1.0-beta.rc15v1",
            "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            &artifacts_dir,
            &signed_v1_dir,
            "drill-key-v1",
            SignatureAlgorithm::Ed25519,
            &sk_v1,
            Some(now_ms().saturating_add(1_000)),
            vec!["core".into()],
        )
        .unwrap();

        let exe_path = install_dir.join(if cfg!(windows) { "nexus.exe" } else { "nexus" });
        std::fs::write(&exe_path, b"OLD-BINARY-V1").unwrap();

        // ---------------------------------------------------------------------
        // DRILL 1: Real OS child process killed mid-download -> startup recovery
        // ---------------------------------------------------------------------
        let (stalling_url, chunk_sent) = spawn_stalling_mock_cdn(
            std::fs::read(signed_v1_dir.join("manifest.json")).unwrap(),
            std::fs::read(signed_v1_dir.join("manifest.json.sig")).unwrap(),
            format!("/beta/{}", filename),
            new_bytes.len(),
            new_bytes[..16].to_vec(),
        )
        .await;

        let self_test_bin = std::env::current_exe().unwrap();
        let mut child = std::process::Command::new(&self_test_bin)
            .arg("update::tests::rc1_5_crash_drill_child_entry")
            .arg("--exact")
            .arg("--nocapture")
            .env("NEXUS_RC1_5_CRASH_CHILD", "1")
            .env("NEXUS_RC1_5_BASE_URL", &stalling_url)
            .env("NEXUS_RC1_5_EXE_PATH", exe_path.as_os_str())
            .env("NEXUS_RC1_5_PUBKEY_B64", &pk_v1)
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .expect("Failed spawning real updater child process");

        let child_pid = child.id();
        let expected_prefix = format!(".nexus-update-{}-", child_pid);
        let _ = tokio::time::timeout(Duration::from_secs(10), chunk_sent.notified()).await;
        let mut observed_partial: Option<PathBuf> = None;
        let deadline = std::time::Instant::now() + Duration::from_secs(10);
        while std::time::Instant::now() < deadline {
            if let Ok(rd) = std::fs::read_dir(&install_dir) {
                for entry in rd.flatten() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if name.starts_with(&expected_prefix)
                        && std::fs::read(entry.path())
                            .map(|b| !b.is_empty())
                            .unwrap_or(false)
                    {
                        observed_partial = Some(entry.path());
                        break;
                    }
                }
            }
            if observed_partial.is_some() {
                break;
            }
            if let Ok(Some(st)) = child.try_wait() {
                let out = child.wait_with_output().unwrap();
                panic!(
                    "Child updater exited prematurely ({:?}) stdout={} stderr={}",
                    st,
                    String::from_utf8_lossy(&out.stdout),
                    String::from_utf8_lossy(&out.stderr)
                );
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let partial_path = observed_partial
            .expect("Real child updater process must create and write partial staging file before kill");

        // Hard-kill the real OS child process mid-download!
        child.kill().expect("Failed hard-killing updater child process");
        let exit_status = child.wait().expect("Failed waiting on killed child process");
        assert!(
            !exit_status.success(),
            "Killed child process must terminate abnormally"
        );
        assert!(
            partial_path.exists(),
            "Partial staging file from killed child must still exist on disk prior to recovery"
        );
        assert_eq!(
            std::fs::read(&exe_path).unwrap(),
            b"OLD-BINARY-V1",
            "Live binary must remain intact after mid-download process crash"
        );

        // Startup recovery cleans up the crashed child's partial staging artifact!
        let rec1 = recover_interrupted_update(&exe_path).unwrap();
        assert!(
            rec1.cleaned_staging_files >= 1,
            "Startup recovery must clean up orphaned partial staging file"
        );
        assert!(!rec1.restored_from_backup);
        assert!(!partial_path.exists());

        // ---------------------------------------------------------------------
        // DRILL 2: Interrupted mid-swap window (exe moved to .old, crash before commit)
        // ---------------------------------------------------------------------
        let backup_path = backup_path_for_exe(&exe_path);
        std::fs::rename(&exe_path, &backup_path).unwrap();
        let orphan_staged = install_dir.join(".nexus-update-424242-999.tmp");
        let orphan_state = install_dir.join(".nexus-update-state-424242.tmp");
        std::fs::write(&orphan_staged, b"uncommitted-new-bin").unwrap();
        std::fs::write(&orphan_state, b"{\"partial\":true").unwrap();
        assert!(!exe_path.exists());

        let rec2 = recover_interrupted_update(&exe_path).unwrap();
        assert!(
            rec2.restored_from_backup,
            "Interrupted mid-swap must restore live binary from backup automatically"
        );
        assert_eq!(rec2.cleaned_staging_files, 2);
        assert!(exe_path.is_file());
        assert_eq!(std::fs::read(&exe_path).unwrap(), b"OLD-BINARY-V1");

        // ---------------------------------------------------------------------
        // DRILL 3: Revoked valid signature vs rotated active signing key
        // ---------------------------------------------------------------------
        build_and_sign_release_manifest(
            "beta",
            "0.1.0-beta.rc15v2",
            "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            &artifacts_dir,
            &signed_v2_dir,
            "aerea-release-2027-v2",
            SignatureAlgorithm::Ed25519,
            &sk_v2,
            Some(now_ms().saturating_add(2_000)),
            vec!["core".into()],
        )
        .unwrap();

        let rotated_trust = ReleaseTrustStore::from_keys(vec![
            trust::ReleaseTrustKey {
                key_id: "drill-key-v1".to_string(),
                algorithm: SignatureAlgorithm::Ed25519,
                public_key_b64: pk_v1.clone(),
                revoked: true, // Revoked old key!
            },
            trust::ReleaseTrustKey {
                key_id: "aerea-release-2027-v2".to_string(),
                algorithm: SignatureAlgorithm::Ed25519,
                public_key_b64: pk_v2.clone(),
                revoked: false, // Active rotated key!
            },
        ]);

        // 3a. Valid cryptographic signature from REVOKED key `drill-key-v1` MUST fail closed!
        let mut revoked_files = BTreeMap::new();
        revoked_files.insert(
            "/beta/manifest.json".to_string(),
            std::fs::read(signed_v1_dir.join("manifest.json")).unwrap(),
        );
        revoked_files.insert(
            "/beta/manifest.json.sig".to_string(),
            std::fs::read(signed_v1_dir.join("manifest.json.sig")).unwrap(),
        );
        revoked_files.insert(format!("/beta/{}", filename), new_bytes.clone());
        let revoked_cdn = spawn_mock_cdn(revoked_files).await;
        let revoked_opts = SelfUpdateOptions {
            channel: "beta".to_string(),
            base_url: revoked_cdn,
            target_override: None,
            check_only: false,
            force: true,
            allow_downgrade: true,
            exe_path_override: Some(exe_path.clone()),
            skip_exec_probe: true,
        };
        let err_revoked = run_self_update(&revoked_opts, &rotated_trust)
            .await
            .unwrap_err();
        assert!(
            err_revoked.to_string().to_lowercase().contains("revoked"),
            "Expected revoked-signer error, got: {}",
            err_revoked
        );
        assert_eq!(std::fs::read(&exe_path).unwrap(), b"OLD-BINARY-V1");

        // 3b. Spoofing active `key_id` with revoked key's signature MUST fail closed!
        let mut spoofed_sig: ReleaseManifestSignature =
            serde_json::from_slice(&std::fs::read(signed_v1_dir.join("manifest.json.sig")).unwrap())
                .unwrap();
        spoofed_sig.key_id = "aerea-release-2027-v2".to_string();
        let mut spoof_files = BTreeMap::new();
        spoof_files.insert(
            "/beta/manifest.json".to_string(),
            std::fs::read(signed_v1_dir.join("manifest.json")).unwrap(),
        );
        spoof_files.insert(
            "/beta/manifest.json.sig".to_string(),
            serde_json::to_vec_pretty(&spoofed_sig).unwrap(),
        );
        spoof_files.insert(format!("/beta/{}", filename), new_bytes.clone());
        let spoof_cdn = spawn_mock_cdn(spoof_files).await;
        let mut spoof_opts = revoked_opts.clone();
        spoof_opts.base_url = spoof_cdn;
        assert!(
            run_self_update(&spoof_opts, &rotated_trust).await.is_err(),
            "Spoofed key_id with wrong key signature must fail closed"
        );
        assert_eq!(std::fs::read(&exe_path).unwrap(), b"OLD-BINARY-V1");

        // 3c. Valid signature from rotated active key `aerea-release-2027-v2` SUCCEEDS end-to-end!
        let mut rotated_files = BTreeMap::new();
        rotated_files.insert(
            "/beta/manifest.json".to_string(),
            std::fs::read(signed_v2_dir.join("manifest.json")).unwrap(),
        );
        rotated_files.insert(
            "/beta/manifest.json.sig".to_string(),
            std::fs::read(signed_v2_dir.join("manifest.json.sig")).unwrap(),
        );
        rotated_files.insert(format!("/beta/{}", filename), new_bytes.clone());
        let rotated_cdn = spawn_mock_cdn(rotated_files).await;
        let mut rotated_opts = revoked_opts;
        rotated_opts.base_url = rotated_cdn;
        let rep = run_self_update(&rotated_opts, &rotated_trust)
            .await
            .unwrap();
        assert_eq!(rep.action, "updated");
        assert_eq!(rep.signer_key_id, "aerea-release-2027-v2");
        assert_eq!(std::fs::read(&exe_path).unwrap(), new_bytes);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
