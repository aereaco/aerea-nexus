---
name: nexus-platform
description: Operate, query, and build applications with Nexus-IO (distributed runtime & mesh), NexusDb (unified multi-model database), and Nexus-UX (HTML-first reactive client runtime) using the `nexus` CLI, `nexus mcp`, and `nexus lsp`.
---

# Aerea-Nexus Platform Skill

Use this skill when developing or operating applications on **Nexus-IO**, **NexusDb**, and **Nexus-UX**.

## Core Architectural Rules
- **One Unified `NexusDb`:** KV, documents, relational tables, graph edges (`RELATE`), FTS, HNSW vectors, `LIVE SELECT`, GraphQL, ISO GQL, `pgwire`, and `mysqlwire` all run on one persistent `NexusDb` engine per node.
- **Control vs. Data Plane:** OpenRaft CFT owns cluster consensus, membership, fencing, and key registry; `NexusDb` owns ACID WAL replication; `CasStore` owns BLAKE3 binary blobs; PQ-WireGuard (`X-Wing-768`) owns the encrypted peer-to-peer mesh overlay.
- **Zero-Copy Zero-Serialization (ZCZS):** Share ownership and binary slices across local & mesh boundaries.
- **Nexus-UX:** HTML-declarative reactive runtime (`data-signal`, `data-bind`, `data-on-*`, `$` sprites, `#` globals) with a single `MutationObserver` and strict Deno project integrity.

## MCP Tools Available (`nexus mcp serve`)
- **Mesh & Cluster:** `mesh_status`, `cluster_members`, `overlay_status`, `node_capabilities`
- **NexusDb:** `db_query`, `db_schema`, `db_status`
- **Storage & Compute:** `storage_list`, `storage_get`, `storage_put`, `compute_pool`
- **Cells & Plugins:** `cell_list`, `cell_inspect`, `cell_deploy`, `cell_terminate`, `plugin_list`
- **Hardware, Keys & Economy:** `devices_list`, `keys_list`, `economy_summary`
- **Developer & Nexus-UX Diagnostics:** `manifest_validate`, `ux_list_directives`, `ux_validate_html`, `ux_diagnose_error`

## Quick CLI Commands
- `nexus check -m nexus.toml` — validate declarative manifest
- `nexus mcp serve --stdio` — start MCP server for local AI IDEs (read-only by default; pass `--allow-mutations` to enable mutating tools)
- `nexus mcp serve --http 127.0.0.1:8787` — start Streamable HTTP + SSE MCP server (also supports Nexus-UX `$mcp` & `data-debug`)
- `nexus mcp init-config` — generate MCP configs for Antigravity, VS Code, Cursor, Claude Desktop, and Zed
- `nexus lsp` — start unified LSP 3.17 language server (`nexus.toml`, `.surql`, `.gql`, `.graphql`, Nexus-UX HTML)
