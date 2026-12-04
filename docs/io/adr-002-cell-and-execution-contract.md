# ADR-002: Cell Identity, State Domains, and Versioned Execution Backend Contract

**Status:** Accepted (Phase 0 Freeze)  
**Date:** 2026-12-03  
**Related:** [implementation-plan.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/implementation-plan.md), [adr-001-fabric-and-profiles.md](file:///c:/Users/verno/Development/aerea-nexus/docs/io/adr-001-fabric-and-profiles.md)

---

## Context

In the current repository, cell management lives under `io/src/js/cell.rs`, assumes Wasmtime implicitly, and couples logical workload identity closely to concrete runtime execution state. To support heterogeneous execution environments (WASM, OCI containers, VMs, and future backends) under one coordination model without creating a leaky lowest-common-denominator abstraction, the Cell boundary and the backend contract must be formally separated.

## Decision

### 1. Dependency Direction

```
Cell & Deployment Layer (backend-neutral identity, lifecycle, desired state, coordination)
        │
        ▼  Versioned ExecutionBackend Contract (+ typed capability extensions)
┌───────────────┬──────────────────────┬──────────────────────────┐
│ WASM Backend  │ Container Manager    │ VM Manager               │
│ (Wasmtime)    │ (OCI host runtime)   │ (Hypervisor integration) │
└───────────────┴──────────────────────┴──────────────────────────┘
        │
        ▼
Nexus Computing Fabric (Identity, Membership, Consensus, Capacity, Storage, Networking, Security)
```

Wasmtime is an optional execution backend implementing the contract — never the foundation of the Cell system.

### 2. Six Distinct Identity and State Domains

Nexus-IO must keep the following six domains separate and never collapse them into a single identifier or state record:

1. **Cell identity:** Stable logical workload identity persisting across restarts, execution-instance replacement, relocation, and supported transitions.
2. **Replica identity:** Identity of an individual logical replica where replication is explicitly defined and authorized.
3. **Execution-instance identity:** Concrete runtime instance (WASM instance, container ID, OS process, or VM instance).
4. **Durable application state:** Persistent data (e.g., Nexus-DB, CAS/storage volumes) surviving execution-instance replacement.
5. **Backend execution state:** Runtime-specific volatile or checkpoint state (linear memory, process memory, VM memory, open handles, runtime snapshots).
6. **Ownership and lease state:** Quorum-certified authority (`FencedLease`, `fencing_epoch`) governing which node is authorized to act for a cell or replica.

### 3. Common Lifecycle Vocabulary & Explicit Unsupported Operations

All backends participate in one common lifecycle vocabulary:
`Create` · `Configure` · `Place` · `Prepare` · `Activate` · `Ready` · `Suspend/Hibernate` · `Resume` · `Migrate` *(when supported)* · `Terminate` · `Recover`.

- The contract defines idempotency, cancellation, timeout, error taxonomy, retry classification, and durable intent persistence.
- **No false equivalence:** A WASM module suspension, a Linux container CRIU checkpoint, and a VM memory hibernation are fundamentally different operations. Backends must declare supported lifecycle capabilities explicitly and return typed `UnsupportedOperation` errors rather than silently degrading.
- **Cross-backend transitions** are out of scope for initial lifecycle work and are permitted only when workload compatibility, ABI/host interfaces, durable state handling, resource reservation, policy authorization, and rollback semantics are explicitly satisfied.

### 4. Versioned `ExecutionBackend` Contract & Testable `EnforcementLevel`

The versioned `ExecutionBackend` contract exposes:
- Backend identity, version, supported workload artifact media types / ABIs, and required host capabilities.
- Typed capability extensions (snapshots, live migration, GPU/device passthrough, network namespace attachment).
- **`EnforcementLevel` (actual enforcement guarantee, not merely declared capability):**
  - `HardIsolated`: Demonstrable OS/kernel/hypervisor resource & isolation enforcement (e.g., Linux cgroups v2 + namespaces + seccomp, or hardware-virtualized hypervisor vCPU/RAM pinning), **verified by automated conformance tests**.
  - `SoftLimit`: Runtime-level resource metering/bounds (e.g., Wasmtime fuel, linear-memory reservation caps, concurrency slots), **verified by runtime tests**.
  - `Advisory`: Accounting-only or best-effort limits without hard host isolation; scheduling and policy must treat this explicitly and never mistake it for `HardIsolated`.
- **Host Stop Verification (`ExecutionStopSupervisor`):** Every backend must integrate with `FencedResourceGuard::attest_execution_stopped()` by confirming termination of the concrete execution instance bound to the exact `(resource_key, workload_id, lease_id, lease_digest, fencing_epoch)` **before** execution authorization is revoked and capacity is reclaimed.

## Consequences

- **Positive:** Cells remain stable across backend restarts and future backend additions without bloating the Cell abstraction with runtime-specific details.
- **Positive:** Capacity authority (`NodeCapacityAuthority`) and fencing (`FencedResourceGuard`) receive truthful, lease-bound stop confirmations and truthful enforcement levels across all backends.
- **Trade-off:** Backends cannot claim `HardIsolated` without implementing and testing actual host enforcement mechanisms.
