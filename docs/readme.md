---
id: doc-readme
title: Overview
route: /docs/readme
icon: material-symbols-light:info-outline
order: 4
category: Docs
---

# Aerea-Nexus Platform Overview

**Open-Source Distributed Application and Cloud Platform**

Aerea-Nexus unifies **Nexus-IO**, **Nexus-DB**, **Nexus-UX**, **Nexus-IAM**, **Nexus-MCP**, and **Nexus-LSP** into one cohesive open-source ecosystem designed around **Zero-Copy Zero-Serialization (ZCZS)** execution and post-quantum security.

---

## Core Runtimes & Components

| Component | Role | Key Capabilities |
| :--- | :--- | :--- |
| **Nexus-IO** | Distributed Infrastructure & Device Runtime | OpenRaft CFT consensus, peer-to-peer WireGuard mesh with PQ PSK, CPU & `wgpu` GPU compute fabric, unified Wasmtime/Container/VM `ExecutionManager`, BLAKE3 CAS storage, distributed hardware fabric (`NXDF` v1 / `NXHB` v1), desktop & mobile hosts. |
| **Nexus-DB** | Unified Multi-Model Database Engine | Single persistent `redb` ACID store & WAL per node; KV, Document, Relational, Graph (`RELATE`), Full-Text, HNSW Vector, `LIVE SELECT`, PG v3 Extended Query, MySQL v10 Prepared Statements, fail-closed voter-only WAL quorum & namespace sharding. |
| **Nexus-UX** | Reactive HTML-First Client Runtime | 30 declarative HTML directives, 15 event modifiers, `WeakMap`-cached ZCZS `reactive`/`readonly`/`shallowReadonly` proxies, `SignalHeap`, Tailwind v4 JIT via Constructable Stylesheets, and a single `MutationObserver`. |
| **Nexus-IAM** | Sovereign Identity & Federation | OAuth 2.1 / OIDC (PKCE S256, EdDSA JWKS), WebAuthn/FIDO2 Passkeys, SCIM 2.0 (`/Bulk`, weak ETags, sorting/pagination), SAML 2.0 XML-DSig Exc-C14N, Argon2id + XChaCha20-Poly1305 + ML-KEM/ML-DSA. |
| **Nexus-MCP** | Native Rust AI Agent Server | MCP 2025-03-26 over `stdio` & Streamable HTTP/SSE (`/mcp`), 19 tools, read-only by default with explicit `--allow-mutations` gate. |
| **Nexus-LSP** | Native Rust Multi-IDE Language Server | LSP 3.17 diagnostics & completions for `nexus.toml`, Nexus-DB SurrealQL, and Nexus-UX HTML directives across VS Code, Antigravity, Neovim, Zed, and JetBrains. |

---

## Nexus-UX Security & CSP Trust Boundary

Nexus-UX compiles declarative NEG attribute expressions (`data-signal`, `data-bind`, `data-on-*`, `data-effect`) in `ux/src/engine/evaluator.ts` using JavaScript `Function` constructors scoped via DOM `Proxy` lookup (`with (scope)`):

- **Authoring Rule:** Treat `data-*` attribute expressions as trusted application code. Always bind untrusted user input as reactive data (e.g. `data-bind="userBio"`) rather than interpolating untrusted strings into HTML attribute expressions.
- **CSP Requirement:** Dynamic runtime expression compilation requires `script-src 'unsafe-eval'` in browser Content-Security-Policy headers.

---

## Benchmarks & Verification

- **Nexus-UX Reactivity Benchmark:** Run `deno run -A scripts/bench-ux.ts` for reproducible local throughput and nanosecond-per-op measurements across `ref`, `reactive`, `computed`, `readonly`, and fan-out effects.
- **Nexus-UX Browser Smoke:** Run `deno run -A scripts/verify-ux.ts` to build `ux/dist/nexus-ux.min.js`, run Deno tests, and verify live browser routes with Playwright.
- **Capability Status:** See [Capability Maturity Matrix](/maturity-matrix) for per-capability guarantees and remaining limitations.
