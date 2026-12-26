//! Pinned cryptographic release-signing trust roots for `nexus self-update`.
//!
//! Fail-closed contract:
//! - Release manifests MUST be verified against an active, non-revoked pinned public key BEFORE
//!   parsing or trusting any artifact URL, size, or digest.
//! - Signatures cover the domain-separated raw bytes of `manifest.json` (`NEXUS-RELEASE-MANIFEST-v1\n`
//!   || raw_manifest_bytes) so canonicalization discrepancies or duplicate-key attacks are impossible.

use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};

use crate::security::crypto::{sign_message, verify_message, SignatureAlgorithm};

/// Domain separation prefix prepended before signing/verifying raw `manifest.json` bytes.
pub const RELEASE_MANIFEST_DOMAIN_V1: &[u8] = b"NEXUS-RELEASE-MANIFEST-v1\n";

/// A pinned release signing public key compiled into Nexus-IO.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PinnedReleaseKey {
    pub key_id: &'static str,
    pub algorithm: SignatureAlgorithm,
    pub public_key_b64: &'static str,
    pub revoked: bool,
}

/// Official Aerea-Nexus release signing public keys.
/// Rotate by appending a new active key before marking an older key `revoked: true`.
pub const PINNED_RELEASE_KEYS: &[PinnedReleaseKey] = &[PinnedReleaseKey {
    key_id: "aerea-release-2026-v1",
    algorithm: SignatureAlgorithm::Ed25519,
    public_key_b64: "5ii2gvJ+5gUfc2ZJ9alpDV97hAT76QR7rIW7En0FenQ=",
    revoked: false,
}];

/// Detached cryptographic signature envelope stored in `manifest.json.sig`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ReleaseManifestSignature {
    pub schema_version: u32,
    pub key_id: String,
    pub algorithm: String,
    pub manifest_blake3: String,
    pub signature_b64: String,
}

/// Owned trust entry used at runtime (allows deterministic unit tests with ephemeral keys
/// while production `ReleaseTrustStore::pinned()` strictly loads `PINNED_RELEASE_KEYS`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReleaseTrustKey {
    pub key_id: String,
    pub algorithm: SignatureAlgorithm,
    pub public_key_b64: String,
    pub revoked: bool,
}

/// Authoritative trust store for verifying signed release manifests.
#[derive(Debug, Clone)]
pub struct ReleaseTrustStore {
    keys: Vec<ReleaseTrustKey>,
}

impl ReleaseTrustStore {
    /// Load the compiled-in pinned Aerea-Nexus release trust roots.
    pub fn pinned() -> Self {
        Self {
            keys: PINNED_RELEASE_KEYS
                .iter()
                .map(|k| ReleaseTrustKey {
                    key_id: k.key_id.to_string(),
                    algorithm: k.algorithm,
                    public_key_b64: k.public_key_b64.to_string(),
                    revoked: k.revoked,
                })
                .collect(),
        }
    }

    /// Construct a custom trust store (used by unit tests and offline mirror verification).
    pub fn from_keys(keys: Vec<ReleaseTrustKey>) -> Self {
        Self { keys }
    }

    /// Build the exact domain-separated signing payload for raw `manifest.json` bytes.
    pub fn signing_payload(raw_manifest_bytes: &[u8]) -> Vec<u8> {
        let mut buf = Vec::with_capacity(RELEASE_MANIFEST_DOMAIN_V1.len() + raw_manifest_bytes.len());
        buf.extend_from_slice(RELEASE_MANIFEST_DOMAIN_V1);
        buf.extend_from_slice(raw_manifest_bytes);
        buf
    }

    /// Sign raw `manifest.json` bytes with the given key ID, algorithm, and base64/base64url private seed.
    pub fn sign_manifest_bytes(
        key_id: &str,
        algorithm: SignatureAlgorithm,
        private_key_b64: &str,
        raw_manifest_bytes: &[u8],
    ) -> Result<ReleaseManifestSignature> {
        use base64::{
            engine::general_purpose::{STANDARD, STANDARD_NO_PAD, URL_SAFE, URL_SAFE_NO_PAD},
            Engine as _,
        };
        if key_id.trim().is_empty() {
            anyhow::bail!("Release signing key_id must not be empty");
        }
        let normalized_sk = if algorithm == SignatureAlgorithm::Ed25519 {
            let trimmed = private_key_b64.trim();
            let raw = URL_SAFE_NO_PAD
                .decode(trimmed)
                .or_else(|_| URL_SAFE.decode(trimmed))
                .or_else(|_| STANDARD.decode(trimmed))
                .or_else(|_| STANDARD_NO_PAD.decode(trimmed))
                .map_err(|e| anyhow!("Invalid Ed25519 release signing seed encoding: {}", e))?;
            URL_SAFE_NO_PAD.encode(raw)
        } else {
            private_key_b64.trim().to_string()
        };
        let manifest_blake3 = blake3::hash(raw_manifest_bytes).to_hex().to_string();
        let payload = Self::signing_payload(raw_manifest_bytes);
        let signature_b64 = sign_message(algorithm, &normalized_sk, &payload)?;
        Ok(ReleaseManifestSignature {
            schema_version: 1,
            key_id: key_id.to_string(),
            algorithm: algorithm.as_str().to_string(),
            manifest_blake3,
            signature_b64,
        })
    }

    /// Fail-closed verification of raw `manifest.json` bytes against `manifest.json.sig`.
    pub fn verify_manifest_bytes(
        &self,
        raw_manifest_bytes: &[u8],
        sig: &ReleaseManifestSignature,
    ) -> Result<()> {
        if sig.schema_version != 1 {
            anyhow::bail!(
                "Unsupported release signature schema_version: {} (expected 1)",
                sig.schema_version
            );
        }
        let trusted = self
            .keys
            .iter()
            .find(|k| k.key_id == sig.key_id)
            .ok_or_else(|| {
                anyhow!(
                    "Release manifest signed by unknown untrusted key_id '{}'",
                    sig.key_id
                )
            })?;
        if trusted.revoked {
            anyhow::bail!(
                "Release manifest signer '{}' has been revoked — refusing update",
                sig.key_id
            );
        }
        let claimed_alg = SignatureAlgorithm::parse(&sig.algorithm)
            .map_err(|_| anyhow!("Unsupported release signature algorithm '{}'", sig.algorithm))?;
        if claimed_alg != trusted.algorithm {
            anyhow::bail!(
                "Release signature algorithm mismatch for '{}': manifest claims '{}', pinned key requires '{}'",
                sig.key_id,
                claimed_alg.as_str(),
                trusted.algorithm.as_str()
            );
        }
        let actual_blake3 = blake3::hash(raw_manifest_bytes).to_hex().to_string();
        if actual_blake3 != sig.manifest_blake3.to_ascii_lowercase() {
            anyhow::bail!(
                "Release manifest BLAKE3 digest mismatch: expected {}, computed {}",
                sig.manifest_blake3,
                actual_blake3
            );
        }
        let payload = Self::signing_payload(raw_manifest_bytes);
        verify_message(
            trusted.algorithm,
            &trusted.public_key_b64,
            &payload,
            &sig.signature_b64,
        )
        .map_err(|e| {
            anyhow!(
                "Release manifest cryptographic signature verification failed for '{}': {}",
                sig.key_id,
                e
            )
        })?;
        Ok(())
    }
}
