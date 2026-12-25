-- Neovim LSP & filetype configuration for Nexus-IO / Nexus-UX / NexusDb
-- Drop into your Neovim config (`require('nexus')`) with `nvim-lspconfig` installed.

vim.filetype.add({
  extension = {
    surql = "surql",
    gql = "graphql",
  },
  filename = {
    ["nexus.toml"] = "toml",
  },
})

local ok_configs, configs = pcall(require, "lspconfig.configs")
local ok_lsp, lspconfig = pcall(require, "lspconfig")

if ok_configs and ok_lsp then
  if not configs.nexus_lsp then
    configs.nexus_lsp = {
      default_config = {
        cmd = { "nexus", "lsp" },
        filetypes = { "toml", "html", "surql", "graphql" },
        root_dir = lspconfig.util.root_pattern("nexus.toml", ".git"),
        settings = {},
      },
      docs = {
        description = "Nexus-IO unified Language Server (nexus.toml, Nexus-UX HTML directives, SurrealQL/GQL).",
      },
    }
  end
  lspconfig.nexus_lsp.setup({})
end
