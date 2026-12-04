# ADR-001: Fabric-First Core Boundary, Node Profiles, and Verified Cargo Feature Isolation

**Status:** Accepted (Phase 0 Freeze)  
**Date:** 2026-12-03  
**Supersedes:** Prior framing of Nexus-IO as a Wasmtime-mandatory microkernel  
**Related:** [implementation-plan.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/implementation-plan.md), [adr-002-cell-and-execution-contract.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/adr-002-cell-and-execution-contract.md)

---

## Context

Previously, `io/Cargo.toml` defined `core = ["runtime-wasm", "db-auth", "db-cbor"]`, which pulled `wasmtime`, `wasmtime-wasi`, and Cranelift into every Nexus-IO node build. That created an implicit architectural assumption that every node in the Nexus mesh must execute WebAssembly workloads.

Nexus-IO's target architecture is a **unified distributed computing fabric** in which storage providers, GPU providers, consensus voters, network relays, edge endpoints, workstations, and servers all participate under one coordination and security model — regardless of whether a given node hosts application workloads.

## Decision

1. **Fabric-First Core:**
   - The Nexus-IO `core` profile represents **pure fabric participation**: cryptographic identity & IAM, membership, consensus & fencing (`io/src/mesh/`), authoritative capacity accounting (`NodeCapacityAuthority`), embedded `nexus-db` (`db-auth`, `db-cbor`), `CasStore` / `BlobBridge` abstractions, observability, and secure peer/gateway transport.
   - **No application execution runtime is mandatory in `core`.**

2. **Optional, Composable Execution Feature Flags:**
   - Execution backends are opt-in build-profile capabilities (illustrative feature names subject to final Phase 2 Cargo design):
     - `core` — Pure fabric participant (zero execution backends)
     - `core,exec-wasm` — Fabric + Wasmtime backend
     - `core,exec-container` — Fabric + native OCI container execution manager
     - `core,exec-vm` — Fabric + native hypervisor/VM execution manager
   - P2P transport (`storage-p2p` / Iroh) and other domain flags (`storage-s3`, `net-*`, `ops-*`, `gui-*`, `iam-webauthn`) remain independently composable.

3. **Real, Empirically Verified Cargo Feature Boundary:**
   - Adding a feature flag name is insufficient; `core` must **not** enable `wasmtime`, `wasmtime-wasi`, or Cranelift directly or transitively.
   - Extraction must be empirically verified using `cargo tree --no-default-features --features core` and `io/scripts/check-footprint.ps1`, confirming zero Wasmtime/Cranelift crates in `core`.

4. **Wrap-First, Then Extract Migration Sequence:**
   - Do **not** rewrite or discard existing working Wasmtime functionality.
   - First wrap the existing Wasmtime runtime behind the versioned `ExecutionBackend` contract (ADR-002).
   - Second, isolate `wasmtime` / `wasmtime-wasi` dependencies and Wasmtime-specific modules behind the `exec-wasm` feature flag while keeping all existing Wasmtime tests green under `core,exec-wasm`.

5. **Node Capability Profiles vs. Architecture:**
   - Profiles (*Mesh participant*, *Edge*, *Workstation*, *Server*, *Specialized provider*) are combinations of build features, detected host hardware/OS facilities, and operator authorization policy — never separate architectures or incompatible wire protocols.
   - Nodes must advertise only capabilities that are simultaneously *build-profile included*, *node-capability available*, and *policy authorized*.

## Consequences

- **Positive:** Storage nodes, voters, relays, GPU providers, and constrained edge devices can join the Nexus fabric with a significantly smaller binary, compile footprint, and attack surface.
- **Positive:** Adding container and VM execution backends in Phase 4 follows the exact same dependency and capability boundary as WASM.
- **Trade-off:** Code that currently assumes Wasmtime is unconditionally present (such as `io/src/compute/manifest.rs` and `io/src/js/cell.rs`) must cleanly separate backend-neutral Cell/Deployment orchestration from `#[cfg(feature = "exec-wasm")]` runtime execution.
