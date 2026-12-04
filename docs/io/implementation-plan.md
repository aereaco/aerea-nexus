# Nexus-IO: Unified Distributed Computing Architecture

## Architecture and Implementation Plan

**Status:** Phase 0 Architecture Freeze (Approved with Path B — CFT First, BFT Deferred)  
**Date:** 2026-12-03  
**Scope:** Nexus-IO platform architecture and phased implementation direction  
**Audience:** Aerea-Nexus architecture and engineering  
**Document Authority:** This document defines the **intended architecture and phased implementation roadmap**. Individual architectural decisions are recorded in `adr-001` through `adr-003`. Actual current repository status is recorded separately in `phase0-codebase-audit.md` (which observes code reality and never redefines architecture).

---

## 1. Executive Summary

Nexus-IO is developed as a **unified distributed computing architecture**, not as a WASM platform, container platform, virtual-machine platform, or single application runtime.

Its purpose is to allow heterogeneous devices and systems to participate in one secure, distributed computing fabric — from a single node to a network of millions of nodes. Nodes may contribute compute, memory, storage, networking, or other capabilities without being required to execute application workloads.

The platform standardizes how nodes identify themselves, discover one another, coordinate resources, enforce security, represent workloads, manage lifecycle, distribute artifacts, and recover from failures. It remains flexible about the technologies used to execute workloads.

Governing principles:

> **One computing architecture. One coordination model. Multiple execution environments.**

> **Participation in the Nexus mesh must not require participation in any particular execution model.**

> **OCI is the standard artifact packaging and distribution interface; Nexus owns deployment semantics, orchestration, security, resource authority, and lifecycle.**

---

## 2. Architectural Goals & Non-Goals

### 2.1 Primary Goals

1. **Universal mesh participation:** Enable supported devices to join the Nexus fabric regardless of whether they execute application workloads (resource-contributing nodes, workload-executing nodes, hybrid nodes, and endpoint-only participants).
2. **Distributed and decentralized operation:** Distribute workloads and resources across independent nodes and failure domains without unnecessary central control points, with explicit consistency, authority, quorum, ownership, and recovery guarantees.
3. **Execution-model neutrality:** Support WebAssembly, OCI containers, virtual machines, and future execution environments through one versioned coordination contract without making any execution backend mandatory for mesh participation.
4. **Unified workload model:** Represent workloads via a backend-independent `Cell` identity and lifecycle boundary distinct from replicas, concrete execution instances, durable application state, and runtime execution state.
5. **Secure-by-identity networking:** Make cryptographic node/workload identity, mutual authentication, encryption, and explicit capabilities the primary logical security boundary, while retaining VLAN/physical segmentation where operationally useful.
6. **Developer simplicity with inspectability:** Let developers declare components, interfaces, data, capabilities, resources, and policies while keeping placement, fencing, reservation, and lifecycle decisions inspectable.
7. **Technology and language flexibility:** Support multiple languages and legacy workloads (VMs, containers, WASM where compatible) without requiring wholesale rewrites.

### 2.2 Non-Goals

- Replacing every operating system, hypervisor, container runtime, database, or programming language.
- Requiring every node to execute workloads or requiring every workload to use WASM.
- Treating OCI as an execution environment (OCI is artifact packaging and distribution).
- Emulating a complete Linux system inside WASM as a general backend strategy.
- Promising transparent live migration between fundamentally incompatible execution environments.
- Eliminating VLANs or physical segmentation in every deployment.
- Reimplementing existing standards (OCI registries, container runtimes, hypervisors) without a concrete interoperability or platform requirement.
- Describing the initial CFT fabric as Byzantine-secure.

---

## 3. Core Architectural Model

### 3.1 The Nexus Computing Fabric

The fabric is the enduring foundation of Nexus-IO, independent of any application runtime:

- Node identity, enrollment, membership, and trust
- Peer discovery, secure peer transport, and network fabric
- Capability advertisement and advisory resource observation
- Authoritative capacity reservation (`NodeCapacityAuthority`) and ownership/fencing
- Scheduling, placement, and deployment reconciliation
- Artifact discovery, retrieval, verification, and CAS locality
- Storage coordination, failure detection, recovery, policy enforcement, and audit

### 3.2 Node Capability Model & Terminology

A node advertises only capabilities it can actually provide. Capability advertisements are **advisory observations**, never reservations or guarantees.

| Term | Meaning |
| :--- | :--- |
| **Architecturally supported** | Nexus defines the contract for a capability or backend |
| **Build-profile included** | The selected node distribution compiles in the implementation |
| **Node-capability available** | The host has the hardware, OS, and runtime facilities needed |
| **Workload compatible** | The workload can execute with the available backend and interfaces |
| **Authorized** | Policy permits this node or workload to use the capability |

### 3.3 Node Profiles & Real Cargo Feature Boundaries

Build profiles produce different node distributions without altering mesh or coordination contracts (see [adr-001-fabric-and-profiles.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/adr-001-fabric-and-profiles.md)):

| Illustrative Profile | Intended Capability |
| :--- | :--- |
| `core` (Mesh participant) | Fabric participation (identity, membership, consensus, capacity, CAS, networking, IAM) with **zero** mandatory execution backend |
| `core,exec-wasm` | Fabric + optional Wasmtime execution backend |
| `core,exec-container` | Fabric + native OCI container execution manager |
| `core,exec-vm` | Fabric + native hypervisor/VM execution manager |

The Cargo feature boundary must be **empirically verified** (`core` must not pull `wasmtime`, `wasmtime-wasi`, or Cranelift transitively). Existing Wasmtime functionality must be wrapped behind the versioned execution contract *before* dependency extraction.

---

## 4. Workload and Cell Model

See [adr-002-cell-and-execution-contract.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/adr-002-cell-and-execution-contract.md) for the binding contract.

- **Cell** is the backend-independent logical identity, policy, ownership, and lifecycle boundary. It survives execution-instance replacement, restart, and supported relocation.
- **Six distinct identity/state domains** (never collapsed into one record):
  1. Cell identity
  2. Replica identity
  3. Execution-instance identity (concrete WASM instance, container, process, or VM)
  4. Durable application state
  5. Backend execution state (memory, handles, snapshots)
  6. Ownership and lease state
- **Common lifecycle vocabulary:** `Create`, `Configure`, `Place`, `Prepare`, `Activate`, `Ready`, `Suspend/Hibernate`, `Resume`, `Migrate` (when supported), `Terminate`, `Recover`. Unsupported backend operations must fail explicitly.
- **Cross-backend transitions** are never assumed transparent and require explicit compatibility, state handling, reservation, policy authorization, and rollback semantics.

---

## 5. Execution Environments, OCI Artifact Architecture & Native Managers

### 5.1 Execution Backends & `EnforcementLevel`

- **WASM (`exec-wasm`):** Wasmtime wrapped as the first reference backend implementing the versioned `ExecutionBackend` contract, extracted behind an optional feature flag.
- **OCI Containers (`exec-container`):** Native Container Manager wrapping an existing OCI-compliant host runtime (`crun`/`runc`/`youki` or `containerd`) behind narrow, authenticated, auditable host interfaces.
- **Virtual Machines (`exec-vm`):** Native VM Manager wrapping proven hypervisor APIs (e.g. Firecracker, Cloud Hypervisor, QEMU/libvirt) without turning the hypervisor into the coordination authority.
- **`EnforcementLevel` contract:** Every backend capability descriptor must declare its **actual, testable host enforcement guarantee** (`HardIsolated`, `SoftLimit`, or `Advisory`). A backend claiming `HardIsolated` must have a demonstrable host enforcement mechanism and conformance tests (e.g. cgroups v2 / hypervisor pinning), never merely a declared capability string.

### 5.2 Native OCI Artifact Manager

See [adr-003-oci-artifact-boundary.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/adr-003-oci-artifact-boundary.md) for the binding contract.

- **OCI 1.1** is Nexus-IO's standard interoperable artifact packaging and distribution interface across WASM modules, container images, VM disk/boot artifacts, versioned configuration packages, deployment specs, and independently versioned Nexus components.
- **Evolves `io/src/registry/` directly over `CasStore` and `BlobBridge`** (no parallel storage stack).
- Uses an algorithm-agnostic `ArtifactDigest` (`Sha256` / `Blake3`) with an integrity-protected `(oci_digest ↔ nexus_blake3_cid, byte_length, media_type)` mapping; always re-verifies bytes retrieved from untrusted sources.
- Enforces bounded-memory streaming ingestion, digest verification while streaming, atomic CAS publication after verification, size limits, and active-deployment GC pinning.
- Uses OCI 1.1 Referrers for signatures/provenance verified against Nexus IAM trust roots.
- **OCI is a delivery interface, not the only authoring surface** — Nexus Deployment Specifications may enter via API, local filesystem, Git, or OCI. Secrets and live mutable config remain in Nexus IAM and authorized runtime config, never baked into immutable OCI layers.

---

## 6. Deployment, Authority Separation & Consistency Model

### 6.1 Five-Way Authority Separation

1. **Observation:** Advisory CRDT/gossip view (`ResourceMeshCrdt`).
2. **Scheduling:** Placement decision selecting eligible nodes.
3. **Reservation:** Durable physical capacity commitment (`NodeCapacityAuthority`).
4. **Ownership / Fencing:** Quorum-certified lease & host fencing (`CoordinationGroup`, `FencedResourceGuard`).
5. **Host Enforcement:** Actual OS/runtime/hypervisor isolation and verified execution stop (`ExecutionStopSupervisor`).

### 6.2 Declarative Deployment & Reconciliation

- Evolve `io/src/compute/manifest.rs` (`api_version = "nexus.io/v1"`) into the Nexus Deployment Specification rather than introducing a competing manifest system.
- Transition from one-shot `apply()` to durable, restartable desired-state reconciliation tracking desired spec, observed generation, assignments, reservations, active execution instances, remote host acknowledgements, readiness, blocking conditions, and compensation/recovery state.

### 6.3 Fault-Tolerance Model: CFT vs. BFT (Path B Decision)

Nexus-IO explicitly distinguishes two fault models and **never conflates them**:

- **CFT (Crash Fault Tolerance — Phase 1 baseline):** Tolerates node crashes, restarts, clock skew within explicit bounds, and network partitions under authenticated organizational membership and stated quorum assumptions. **The initial CFT fabric must not be described as Byzantine-secure.**
- **BFT (Byzantine Fault Tolerance — Deferred via Path B):** Tolerates arbitrary/malicious (Byzantine) participants under a separately defined threat model, quorum intersection (`3f + 1`), and protocol specification.

**Sequencing Decision (Path B):** Complete **Milestone 4.1.1** (`46d1ee44`, pending independent source verification) as the **Phase 1 CFT sign-off gate**, then defer **Milestone 5 (`BftSigned`)** until multi-organization federation or an explicitly Byzantine threat model requires it. All Phase 2–5 contracts (Cell identity, `NodeCapacityAuthority`, `ExecutionBackend`, OCI Artifact Manager, Deployment Reconciliation) must remain consensus-protocol-agnostic so BFT can be introduced later without breaking them.

---

## 7. Phased Implementation Roadmap

### Phase 0 — Architecture & Contract Freeze *(Current Phase)*
- Freeze `implementation-plan.md`, `adr-001`, `adr-002`, `adr-003`, and `phase0-codebase-audit.md` under `aerea-nexus/docs/io/`.
- **Exit criteria:** Consistent terminology and authority boundaries; no document describes Wasmtime as mandatory `core`; OCI separated from execution and deployment authority; CFT vs. BFT explicitly separated; existing repository boundaries mapped honestly.

### Phase 1 — Distributed Coordination Foundation (CFT Baseline)
- **Status:** Milestones 1–4.1.1 implemented in `io/src/mesh/` (`46d1ee44`, 9/9 verification gates passing); **awaiting independent source-level sign-off** of Milestone 4.1.1 before marking Phase 1 CFT complete.
- **Deferred (Path B):** Milestone 5 (`BftSigned`) deferred until multi-org untrusted-operator federation requires a Byzantine threat model.

### Phase 2 — Node Capabilities, Profiles & Pure-Fabric `core` Extraction
- Wrap existing Wasmtime implementation behind the versioned `ExecutionBackend` contract first.
- Extract Wasmtime/Cranelift dependencies behind optional `exec-wasm` and verify via `cargo tree` and `scripts/check-footprint.ps1` that `core` compiles with zero execution-backend crates.
- Implement versioned, typed node capability descriptors (CPU, RAM, GPU, storage, network, execution backends, testable `EnforcementLevel`, locality/topology) so non-executing nodes participate fully in the fabric.

### Phase 3 — Formalize Cells & Durable Lifecycle
- Formalize distinct Cell, Replica, and Execution-Instance identifiers and durable lifecycle state machine (`Create` → `Recover`).
- Integrate `ExecutionStopSupervisor` with real host backend termination and explicit unsupported-operation reporting.

### Phase 4 — Native OCI Artifact Manager & Execution Backends
- Evolve `io/src/registry/` into the streaming, digest-verified OCI Artifact Manager over `CasStore` + `BlobBridge` (`ArtifactDigest`, Referrers/IAM trust, GC pinning).
- Validate Wasmtime as the reference `exec-wasm` backend.
- Add `exec-container` (native Container Manager wrapping an OCI runtime) and `exec-vm` (native VM Manager wrapping a hypervisor) behind narrow, authenticated, auditable host interfaces.

### Phase 5 — Declarative Deployment & Continuous Reconciliation
- Evolve `io/src/compute/manifest.rs` into the versioned Nexus Deployment Specification and restartable reconciliation loop wired into scheduling, `NodeCapacityAuthority`, remote host provisioning acknowledgements, partial-failure compensation, and explicit replica semantics.

### Phase 6 — Distributed Storage & Identity-Based Workload Networking
- Integrate Nexus-DB natively (avoid retaining SQLite compatibility layers solely for interchangeability; run SQLite/other DBs as deployable workloads where appropriate).
- Map workload identity to mutual authentication, capability-based network policy, and data-locality-aware placement.

### Phase 7 — Resilience, Scale & Operational Maturity
- Multi-node / multi-site fault injection, crash/partition/clock-skew/upgrade validation, reproducible benchmarks, and end-to-end audit correlation across Deployment → Cell → Replica → Execution Instance → Reservation → Lease → Artifact Digest.

### Phase 8 — Developer Experience & Application Platform
- Multi-language SDKs, inspectable deployment plans and placement explanations, and HTML/CSS/JS (`Nexus-UX` / `Nexus-Shell`) as a preferred (non-mandatory) cross-platform presentation layer.

---

## 8. Key Preservation Rules for Existing Codebase

As implementation progresses from Phase 0 into Phases 2–5, preserve existing proven boundaries unless a concrete defect or architectural conflict is demonstrated:

1. `CasStore` remains the underlying content-addressed storage engine.
2. `BlobBridge` remains part of the P2P distribution infrastructure.
3. `io/src/registry/` evolves into the OCI Artifact Manager rather than being replaced.
4. `io/src/compute/manifest.rs` evolves into the Nexus Deployment Specification rather than introducing a competing manifest system.
5. Existing Wasmtime functionality is wrapped by `ExecutionBackend` before dependency extraction.
6. `NodeCapacityAuthority`, `CoordinationGroup`, `VoterNode`, and `FencedResourceGuard` remain the authoritative coordination layer.
