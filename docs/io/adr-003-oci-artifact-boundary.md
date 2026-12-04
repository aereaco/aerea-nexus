# ADR-003: OCI Artifact Architecture, Digest Boundary, and CAS Integration

**Status:** Accepted (Phase 0 Freeze)  
**Date:** 2026-12-03  
**Related:** [implementation-plan.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/implementation-plan.md), [adr-002-cell-and-execution-contract.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/adr-002-cell-and-execution-contract.md)

---

## Context

Nexus-IO needs a single, interoperable software delivery mechanism capable of packaging and distributing WebAssembly modules/components, Linux container images, VM disk/boot artifacts, versioned configuration packages, deployment definitions, and Nexus's own modular components — without building a proprietary package format or confusing artifact distribution with workload orchestration or execution.

## Decision

> **Nexus-IO adopts OCI as its standard interoperable artifact packaging and distribution interface. All executable workloads, deployment definitions, configuration packages, component bundles, and infrastructure artifacts may be represented as OCI artifacts using appropriate media types. Nexus retains ownership of application semantics, dependency resolution, authorization, secret management, scheduling, resource authority, execution, reconciliation, and lifecycle. OCI artifacts are immutable delivery inputs, not mutable operational state or deployment authority.**

### 1. Explicit Separation of Responsibilities

| Layer | Authority |
| :--- | :--- |
| **Application & Deployment Model** | Nexus Deployment Specification (`nexus.io/v1`, evolving `io/src/compute/manifest.rs`) — authorable via API, local filesystem, Git, or OCI |
| **Deployment & Reconciliation** | Nexus deployment controller — dependency resolution, authorization, scheduling, `NodeCapacityAuthority` reservations, fencing, host acknowledgements |
| **OCI Artifact Manager** | Native Nexus subsystem (evolving `io/src/registry/`) — OCI Distribution v2/1.1 registries, manifests, indexes, layers, Referrers, signatures, provenance |
| **Nexus CAS / BlobBridge** | `CasStore` + `BlobBridge` — BLAKE3 identity, integrity verification, deduplication, P2P mesh hydration, verified locality |
| **Execution Backends** | Native Container Manager (`exec-container`), Wasmtime (`exec-wasm`), Native VM Manager (`exec-vm`) — completely separate from OCI artifact management |

### 2. Algorithm-Agnostic `ArtifactDigest` & SHA-256 ↔ BLAKE3 Mapping

OCI external registries standardize on `sha256` (while OCI also registers `blake3`), whereas Nexus's internal `CasStore` and `ResourceMeshCrdt` `verified_local_cas_cids` use `blake3`.

- Define an algorithm-agnostic digest abstraction:
  ```rust
  pub struct ArtifactDigest {
      pub algorithm: DigestAlgorithm,
      pub value: String,
  }

  pub enum DigestAlgorithm {
      Sha256,
      Blake3,
  }
  ```
- At ingest:
  1. Accept and verify OCI `sha256` (or `blake3`) descriptors while streaming.
  2. Compute the canonical Nexus `blake3` CID for the verified content.
  3. Persist a durable, integrity-protected mapping record containing `(oci_digest, nexus_blake3_cid, byte_length, media_type)` alongside preserved OCI descriptors.
  4. **Never treat the mapping table as an independent source of truth for integrity** — content retrieved from any untrusted source must be re-verified against its digest before activation.

### 3. Streaming, Atomic Publication, and Large-Artifact Readiness

To support large container layers and future VM disk images (raw/QCOW2) without building a premature custom storage engine:

- Bounded-memory streaming ingestion and retrieval (no mandatory full-artifact RAM buffering).
- Incremental digest verification during streaming.
- Resumable transfers and explicit artifact size/resource limits.
- **Atomic CAS publication** into `CasStore` only after complete digest and policy verification succeeds.
- Garbage collection (`CasStore` 3-state ownership ledger) must respect active deployment references.
- Chunked storage is modeled as an explicit optional `CasStore` capability rather than silently assumed by OCI callers.

### 4. Supply-Chain Trust, Secrets, and Host Upgrades

- **Availability ≠ Trust:** Committed desired state must pin immutable digests (`@sha256:...` / `blake3:...`), never mutable tags (`:latest`). Signatures, SBOMs, and provenance discovered via OCI 1.1 Referrers must be verified against Nexus IAM / operator trust roots before activation.
- **No secrets in OCI layers:** Secrets, credentials, and dynamic runtime values are resolved via Nexus IAM and authorized runtime configuration interfaces.
- **No install scripts:** OCI packages never execute arbitrary install hooks during fetch or resolution.
- **Host upgrades ≠ Workload deployment:** OCI may distribute node agent binaries or host packages, but host installation/upgrade remains a separately authorized and audited lifecycle distinct from Cell deployment.

## Consequences

- **Positive:** One interoperable artifact supply chain serves WASM, containers, VMs, config bundles, and Nexus platform components while keeping Nexus's existing `CasStore` and `BlobBridge` intact.
- **Positive:** Evolving `io/src/registry/` and `io/src/compute/manifest.rs` avoids parallel storage or manifest stacks.
- **Trade-off:** External HTTP OCI registry interoperability requires maintaining the dual-digest mapping and streaming verifier at the Artifact Manager boundary.
