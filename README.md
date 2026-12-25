# Aerea-Nexus

**Open-Source Distributed Application and Cloud Platform**

Aerea-Nexus unifies **Nexus-IO**, **Nexus-DB**, **Nexus-UX**, **Nexus-IAM**, **Nexus-MCP**, and **Nexus-LSP** into one coherent, sovereign, open-source platform — built around **Zero-Copy Zero-Serialization (ZCZS)** data paths, **post-quantum cryptographic agility**, and **zero proprietary runtime lock-in**.

---

## Architecture Overview

| Component | Role | Directory / Entrypoint |
| :--- | :--- | :--- |
| **Aerea-Nexus** | Integrated open-source application & cloud platform | Repository root (`aereaco/aerea-nexus`) |
| **Nexus-IO** | Distributed infrastructure & device runtime (OpenRaft CFT consensus, peer-to-peer WireGuard mesh, CPU/GPU compute fabric, Wasmtime/Container/VM execution, BLAKE3 CAS storage, distributed hardware fabric `NXDF`/`NXHB`, mobile & desktop native hosts) | [`io/`](./io/) (read-only mirror: `aereaco/nexus-io`) |
| **Nexus-DB** | Single native persistent multi-model database engine (KV, Document, Relational, Graph, Full-Text, HNSW Vector, `LIVE SELECT`, PostgreSQL v3 Extended Query, MySQL v10 Prepared Statements, atomic `redb` WAL & sharding) | [`io/crates/nexus-db/`](./io/crates/nexus-db/) |
| **Nexus-UX** | Reactive HTML-first client-side application framework runtime (30 declarative attribute directives, 15 event modifiers, `WeakMap`-cached ZCZS `reactive`/`readonly` proxies, Tailwind v4 JIT, single `MutationObserver`) | [`ux/`](./ux/) |
| **Nexus-IAM** | Sovereign identity & federation control plane (OAuth 2.1/OIDC, WebAuthn Passkeys, SCIM 2.0, SAML 2.0 XML-DSig Exc-C14N, Argon2id + XChaCha20-Poly1305, ML-KEM/ML-DSA) | [`io/src/iam/`](./io/src/iam/) |
| **Nexus-MCP** | Native Rust MCP 2025-03-26 server (`stdio` + Streamable HTTP/SSE `/mcp`, 19 tools, read-only default with `--allow-mutations`) | [`io/crates/nexus-mcp/`](./io/crates/nexus-mcp/) |
| **Nexus-LSP** | Native Rust LSP 3.17 language server (`nexus.toml`, Nexus-DB SurrealQL, and Nexus-UX HTML directives) + multi-IDE extensions | [`io/crates/nexus-lsp/`](./io/crates/nexus-lsp/), [`editors/`](./editors/) |

---

## Quickstart

### 1. Install and Run **Nexus-IO**

Checksum-verified one-command installers (fail-closed against `SHA256SUMS.txt`):

```bash
# Linux / macOS
curl -fsSL https://raw.githubusercontent.com/aereaco/aerea-nexus/main/io/scripts/install.sh | sh

# Start a node
nexus start --node-id node-1 --bind 0.0.0.0:8080
```

```powershell
# Windows PowerShell
irm https://raw.githubusercontent.com/aereaco/aerea-nexus/main/io/scripts/install.ps1 | iex
```

Generate shell completions (`bash`, `zsh`, `fish`, `powershell`):

```bash
nexus completions bash
```

### 2. Build From Source

```bash
# Lean core fabric node (strictly isolated from optional heavy runtimes)
cd io && cargo build --no-default-features --features core

# Full node with Nexus-DB, Wasmtime, GPU compute, IAM, Nexus-MCP & Nexus-LSP
cd io && cargo build --no-default-features --features "full,ops-mcp,ops-lsp"
```

### 3. Run **Nexus-UX** & Platform Web Shell Locally (Deno)

```bash
# Run Nexus-UX unit tests & production browser smoke verification
deno test -A ux/tests/
deno run -A scripts/verify-ux.ts

# Run reproducible Nexus-UX reactivity micro-benchmark
deno run -A scripts/bench-ux.ts

# Serve the Aerea-Nexus web shell locally
deno task serve
```

### 4. Connect IDEs & AI Agents (**Nexus-MCP** & **Nexus-LSP**)

```bash
# Generate MCP client configuration (antigravity, claude, cursor, vscode)
nexus mcp init-config --client antigravity

# Run Nexus-MCP over stdio (read-only by default; pass --allow-mutations to enable write tools)
nexus mcp serve --stdio

# Run Nexus-LSP over stdio
nexus lsp serve --stdio
```

IDE integrations are included under [`editors/`](./editors/) (`vscode`, `neovim`, `zed`, `jetbrains`) alongside canonical JSON schemas in [`schemas/`](./schemas/) and the Antigravity plugin bundle in [`plugins/aerea-nexus/`](./plugins/aerea-nexus/).

---

## Security & Trust Boundaries

- **Control-Plane vs. Data-Plane Separation:** OpenRaft CFT owns cluster membership, leadership, fencing epochs, and key registry; Nexus-DB owns its atomic `redb` ACID WAL with fail-closed voter-only write quorum; `CasStore` owns BLAKE3 content-addressed blobs with bit-rot scrubbing.
- **Post-Quantum Agility:** Argon2id + XChaCha20-Poly1305 vault encryption, hybrid X25519 + ML-KEM-768/1024 key establishment, and Ed25519 + ML-DSA-65/87 signatures.
- **Nexus-UX Expression Evaluator CSP Trust Boundary (`ux/src/engine/evaluator.ts`):** Nexus-UX evaluates declarative HTML attribute expressions (`data-signal`, `data-bind`, `data-on-*`, `data-effect`) via JavaScript `Function` compilation inside a DOM-scoped `Proxy` (`with (scope)`). Applications must **never** inject untrusted user-supplied strings into `data-*` expression attributes (bind untrusted data as text via `data-bind` rather than interpolating into expression code), and browser Content-Security-Policy headers for dynamic Nexus-UX apps must account for `script-src 'unsafe-eval'` until an AOT expression pre-compiler mode is enabled.

---

## Documentation & Verification

- [Per-Capability Maturity Matrix](./docs/maturity-matrix.md) — Transparent per-capability maturity labels and known limitations.
- [Nexus-IO Architecture & ADRs](./docs/io/architecture.md) — Core fabric boundary, execution contract, and OCI/CAS boundaries.
- [Nexus-UX Specification & Reference](./docs/ux/nexus-ux-spec.md) — Directives, modifiers, sprites, and reactivity contract.
- [Changelog](./docs/changelog.md) & [License](./LICENSE).
