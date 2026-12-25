# Aerea-Nexus VS Code / Antigravity / Cursor Extension

Thin, zero-bloat editor extension backed directly by the authoritative Rust `nexus` binary (`nexus lsp` + `nexus mcp`).

## Features
- **LSP 3.17 (`nexus lsp`)**: Real parser diagnostics, hover docs, and completions for `nexus.toml`, Nexus-UX HTML directives (`data-*`, `:modifiers`, `$` sprites, `#globals`), and NexusDb `.surql`/`.gql`/`.graphql`.
- **Native HTML Interop**: Uses VS Code's `html.customData` (`schemas/nexus-html-data.json`) so Nexus-UX directives coexist seamlessly with built-in HTML & Tailwind CSS IntelliSense.
- **SurrealQL TextMate Grammar & Snippets**: Syntax highlighting for `.surql` and snippets for Nexus-UX (`nx-*`) and NexusDb.
- **Nexus Explorer Sidebar**: Inspect live OpenRaft cluster quorum and mesh nodes, run SurrealQL queries, validate `nexus.toml`, and generate `.vscode/mcp.json`.

## Build
```bash
cd editors/vscode
npm install && npm run compile
```
