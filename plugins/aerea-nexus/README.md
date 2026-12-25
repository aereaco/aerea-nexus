# Aerea-Nexus Antigravity Plugin

Bundles the native `nexus mcp serve --stdio` MCP server and the `nexus-platform` skill for operating Nexus-IO clusters, querying NexusDb, and building Nexus-UX applications.

## Installation
Copy or symlink `plugins/aerea-nexus` into `~/.gemini/config/plugins/aerea-nexus` (Windows: `%USERPROFILE%\.gemini\config\plugins\aerea-nexus`) and enable it in Antigravity's Plugins Manager.

Ensure the `nexus` binary is on your `PATH` (or update `command` in `mcp_config.json` to the absolute path of `nexus`).
