# Phase 0 Source-Level Codebase Audit (`aerea-nexus/io`)

**Status:** Phase 0 Observational Baseline  
**Date:** 2026-12-03  
**Audited Commit:** `46d1ee445bd6fe7050318286d9686b2fd5855ead` (`aereaco/aerea-nexus`, `main`)  
**Document Authority:** This audit records **what the repository source code actually implements today** and maps existing modules against the target contracts in [implementation-plan.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/implementation-plan.md) and `adr-001` through `adr-003`. **This audit does not redefine the architecture**; where current code conflicts with an accepted ADR, the gap is recorded for future phased remediation.

---

## 1. Current Phase 1 Coordination Status (Important Verification Qualification)

- **Milestones 1–3 (`0893af22`):** Signed off after independent source review (CFT durable membership transitions, Paxos adoption, dual-quorum activation, WAN quorum-eager client, Iroh/QUIC behind `storage-p2p`, fail-closed `ClockSkewPolicy`, linearizable voter-authorized lease install, fail-closed `ExecLocalNow`).
- **Milestone 4.1.1 (`46d1ee44`, mirror `nexus-io@3a4d183`):** Implemented in `io/src/mesh/{consensus,resources,transport}.rs` with 9/9 local verification gates passing (`core` = 422 unique crates, 0 new dependencies). **Status: Awaiting independent source-level verification and sign-off.** Reported test passes are not treated as equivalent to independent source sign-off.
- **Milestone 5 (`BftSigned`):** **Deferred under Path B** until multi-organization federation or an explicitly Byzantine threat model requires it. Current mesh coordination is **CFT only** and must not be described as Byzantine-secure.

---

## 2. Existing Implementation Boundaries to Preserve

The audit confirms that the following subsystems are substantial, tested, and should be **evolved in place** rather than replaced:

1. **`CasStore`** (`io/src/storage/cas_store.rs`) — remains the underlying BLAKE3 content-addressed storage engine with its 3-state durable ownership ledger (`Live` / `Tombstoned` / `Deleting`) and boot reconciliation.
2. **`BlobBridge`** (`io/src/storage/blob_bridge.rs`) — remains part of the P2P blob distribution infrastructure (with Iroh strictly isolated behind `storage-p2p`).
3. **`io/src/registry/`** (`io/src/registry/mod.rs`) — evolves into the Native OCI Artifact Manager rather than being replaced by a second registry subsystem.
4. **`io/src/compute/manifest.rs`** — evolves into the versioned Nexus Deployment Specification (`nexus.io/v1`) rather than introducing a competing manifest system.
5. **Existing Wasmtime runtime** (`io/src/compute/crystal.rs`, `io/src/js/cell.rs`) — wrapped behind the versioned `ExecutionBackend` contract *before* extracting its dependencies behind `exec-wasm`.
6. **Consensus & Capacity Authority** (`io/src/mesh/{consensus,resources,transport}.rs`) — `VoterNode`, `CoordinationGroup`, `FencedResourceGuard`, `ExecutionStopSupervisor`, `ResourceMeshCrdt`, and `NodeCapacityAuthority` remain the authoritative coordination layer.

---

## 3. Module-by-Module Mapping Against Target Contracts

| Subsystem | Source Files | Observed Status | What Exists Today | Gaps vs. Target Architecture | Target Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Build Profiles & Cargo Features** | [io/Cargo.toml](file:///c:/Users/verno/Development/aerea-nexus/io/Cargo.toml), [io/scripts/check-footprint.ps1](file:///c:/Users/verno/Development/aerea-nexus/io/scripts/check-footprint.ps1) | **Needs Extraction** | `runtime-wasm` (`wasmtime`, `wasmtime-wasi`), `runtime-oci`, `storage-p2p` (`iroh`, `iroh-blobs`), `iam-webauthn`, and granular `db-*` flags exist. `core` currently measures 422 unique crates. | `core` currently enables `runtime-wasm`, pulling Wasmtime + Cranelift into every node. Must extract Wasmtime behind optional `exec-wasm` and empirically verify zero Wasmtime/Cranelift crates in `core` via `cargo tree` and `check-footprint.ps1`. | Phase 2 |
| **Consensus, Membership & Fencing** | [io/src/mesh/consensus.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/mesh/consensus.rs) | **Implemented (CFT; 4.1.1 Pending Sign-Off)** | `VoterNode`, `CoordinationGroup`, `FencedResourceGuard`, `ExecutionStopSupervisor`, `LocalFenceInstallReceipt`, `HostExecutionStopAttestation`, `VerifiedGroupRecoverySnapshot`, `ClockSkewPolicy::Untrusted` default. | Independent source review of `46d1ee44`. `BftSigned` deferred (Path B). | Phase 1 Gate |
| **Resource Observation & Capacity Authority** | [io/src/mesh/resources.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/mesh/resources.rs) | **Implemented (CFT; 4.1.1 Pending Sign-Off)** | `ResourceMeshCrdt`, `NodeCapacityAuthority` with single-transaction `BEGIN/COMMIT` revision+block CAS + atomic `sys_mesh_capacity_ops` deduplication, `VerifiedReleaseProof`, exact `LeaseResourceSpec` recovery, `reconcile_all_groups_now(&[VerifiedGroupRecoverySnapshot])`. | Independent source review of `46d1ee44`. Extend node advertisements with versioned typed capability descriptors & `EnforcementLevel` in Phase 2. | Phase 1 Gate / Phase 2 |
| **Mesh Transport** | [io/src/mesh/transport.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/mesh/transport.rs) | **Implemented (CFT; 4.1.1 Pending Sign-Off)** | Bounded versioned framing (`WIRE_PROTOCOL_VERSION = 1`, `MAX_RPC_FRAME_BYTES`), 4 wire boundaries (`Bootstrap`, `Consensus`, `Execution`, `Capacity`), `MeshConsensusClient`, `FramedPeerTransport`, `IrohConsensusTransport` (`storage-p2p`), signed `CapacityRpc` with `operation_id`. | Independent source review of `46d1ee44`. Add host-provisioning & Cell lifecycle RPCs in Phases 3–5. | Phase 1 Gate / Phase 3–5 |
| **CAS & P2P Blob Storage** | [io/src/storage/cas_store.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/storage/cas_store.rs), [io/src/storage/blob_bridge.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/storage/blob_bridge.rs) | **Implemented / Partial** | Immutable `blake3` CAS, 3-state durable ownership (`Live` / `Tombstoned` / `Deleting`), boot reconciliation, `BlobBridge` + `SharedConsensusSlot`. | Needs bounded-memory streaming ingest/verify, explicit optional chunked-storage capability for large artifacts, and active-deployment GC pinning. | Phase 4 / Phase 6 |
| **OCI Artifact Manager & Registry** | [io/src/registry/mod.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/registry/mod.rs) | **Partial** | `PackageRef::parse` (`oci://`, `github:`, `blake3:`, short namespace), digest verification, `CasStore` + `nexus-db` persistence, zero install-script execution, `Capability::RuntimeInstall` guard. | Needs `ArtifactDigest` (`Sha256` / `Blake3`) mapping record `(oci_digest ↔ blake3_cid, byte_length, media_type)`, streaming ingest, OCI 1.1 Referrers/provenance verification against Nexus IAM trust roots, and resumable transfers. | Phase 4 |
| **Cell Model & Wasmtime Runtime** | [io/src/js/cell.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/js/cell.rs), [io/src/compute/crystal.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/compute/crystal.rs) | **Partial / Needs Extraction** | `CellManager`, `CellPolicy`, `CellResourceLimits`, `CellDbConfig`, Wasmtime 51 AOT instantiation, WASI capability enforcement. | Currently located under `src/js/cell.rs`, assumes Wasmtime implicitly, collapses Cell / Replica / Execution-Instance identities, lacks versioned `ExecutionBackend` trait + testable `EnforcementLevel` + real `ExecutionStopSupervisor` implementation. | Phase 2 / Phase 3 |
| **Declarative Manifest & Deployment** | [io/src/compute/manifest.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/compute/manifest.rs) | **Partial** | `AppManifest` (`api_version = "nexus.io/v1"`), deterministic typed charts, `validate()` / `plan()` / `apply()`, `requested ∩ operator_policy ∩ iam_caps`, rejects `replicas > 1` on single-writer stateful cells. | Declares *"Wasmtime is implicit"*, executes one-shot `apply()` instead of restartable desired-state reconciliation, not yet wired end-to-end into `NodeCapacityAuthority` + remote host provisioning acknowledgements + replica ownership. | Phase 5 |
| **Hardware & Capability Discovery** | [io/src/hardware/mod.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/hardware/mod.rs), [io/src/compute/telemetry.rs](file:///c:/Users/verno/Development/aerea-nexus/io/src/compute/telemetry.rs) | **Implemented / Partial** | Separates `HardwareClass` discovery from `Capability` authorization and live OS `ConsentProvider`. | Needs typed versioned node capability descriptors (execution backends, `EnforcementLevel`, locality/topology) feeding `ResourceMeshCrdt` and scheduling. | Phase 2 |
| **IAM & Cryptographic Identity** | [io/src/iam/](file:///c:/Users/verno/Development/aerea-nexus/io/src/iam/mod.rs) | **Implemented** | Identity-first hierarchy, Ed25519 keys & rotation, OIDC/PKCE, MFA, SCIM, WebAuthn (`iam-webauthn`), `CapabilitySet` non-escalation (16/16 unit tests). | Needs explicit separation of node / device / operator / workload identities and identity-to-network policy enforcement. | Phase 6 |
| **Embedded Database (`nexus-db`)** | [io/crates/nexus-db/](file:///c:/Users/verno/Development/aerea-nexus/io/crates/nexus-db/Cargo.toml) | **Implemented** | 100% MIT embedded DB with granular `db-*` feature flags, atomic multi-statement transactions (`BEGIN`/`COMMIT`/`THROW`), auth/CBOR core. | Phase 6: keep native Nexus-DB model; avoid retaining SQLite compatibility layers solely for SQLite interchangeability. | Phase 6 |
| **Native Container Manager (`exec-container`)** | *(none yet)* | **Missing** | — | Wrap an existing OCI-compliant host runtime (`crun`/`runc`/`youki` or `containerd`) behind `ExecutionBackend` + narrow authenticated host interface + testable `HardIsolated` enforcement. | Phase 4 |
| **Native VM Manager (`exec-vm`)** | *(none yet)* | **Missing** | — | Wrap proven hypervisor APIs (Firecracker / Cloud Hypervisor / QEMU / libvirt) behind `ExecutionBackend` + narrow authenticated host interface + testable `HardIsolated` enforcement. | Phase 4 |

---

## 4. Recommended Next Execution Gate

1. **Complete independent source review of Milestone 4.1.1 (`46d1ee44`)** to formally sign off Phase 1 (CFT).
2. **Phase 2 implementation plan** (requiring explicit pre-edit alignment before code changes): wrap existing Wasmtime behind the versioned `ExecutionBackend` contract, extract `exec-wasm` cleanly out of `core` (empirically verified via `cargo tree` and `check-footprint.ps1`), and introduce typed node capability descriptors with testable `EnforcementLevel`.
