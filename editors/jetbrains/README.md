# JetBrains IDE Integration (IntelliJ IDEA, RustRover, WebStorm)

## 1. JSON Schema for `nexus.toml`
1. Open **Settings → Languages & Frameworks → Schemas and DTDs → JSON Schema Mappings**.
2. Add a new mapping pointing to `schemas/nexus.toml.schema.json`.
3. Add file path pattern `nexus.toml`.

## 2. Language Server (`nexus lsp`) via LSP4IJ
1. Install the official **LSP4IJ** plugin from JetBrains Marketplace.
2. Open **Settings → Languages & Frameworks → Language Servers → + Add**.
3. Configure:
   - **Name:** `Nexus-IO LSP`
   - **Command:** `nexus lsp`
   - **Mappings:** `*.surql`, `*.gql`, `*.graphql`, `nexus.toml`, `*.html`

## 3. MCP Server (`nexus mcp`)
Add `nexus mcp serve --stdio` under **Settings → Tools → AI Assistant → Model Context Protocol (MCP)** (or run `nexus mcp init-config`).
