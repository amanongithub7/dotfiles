return {
  { -- provides editing features for tables and lists especially
    "yousefhadder/markdown-plus.nvim",
    ft = "markdown",
    opts = {},
  },
  {
    "iamcco/markdown-preview.nvim",
    cmd = { "MarkdownPreviewToggle", "MarkdownPreview", "MarkdownPreviewStop" },
    ft = { "markdown", "quarto" },
    build = function()
      vim.fn["mkdp#util#install"]()
    end,
    init = function()
      vim.g.mkdp_filetypes = { "markdown", "quarto" }
    end,
  },
  { -- plugin that provides rendering, linking and other Obsidian-related functionality
    "obsidian-nvim/obsidian.nvim",
    version = "*", -- recommended, use latest release instead of latest commit
    ft = "markdown",
    dependencies = {
      -- Required
      "nvim-lua/plenary.nvim",
      -- Optional
      "saghen/blink.cmp", -- completion
      "nvim-treesitter/nvim-treesitter", -- syntax highlighting
      "folke/snacks.nvim", -- snacks.image needed for image previews
    },
    ---@module 'obsidian'
    ---@type obsidian.config
    opts = {
      legacy_commands = false,
      ---@diagnostic disable: missing-fields
      ui = { enable = false },
      ---@diagnostic enable: missing-fields
      -- schemes that open without the "Open external link?" confirmation.
      -- NOTE: this replaces obsidian's default { "https", "http", "file", "mailto" }
      -- (it is not merged), so the defaults must be re-listed here.
      open = { schemes = { "zotero", "https", "http", "file", "mailto" } },
      workspaces = {
        {
          name = "personal",
          path = "~/vaults/personal",
        },
        {
          name = "climate-crisis",
          path = "~/vaults/climate-crisis",
        },
      },
    },
  },
  {
    "MeanderingProgrammer/render-markdown.nvim",
    dependencies = { "nvim-treesitter/nvim-treesitter", "nvim-mini/mini.icons" },
    ft = { "markdown", "quarto", "opencode_output", "codecompanion" },
    ---@module 'render-markdown'
    ---@type render.md.UserConfig
    opts = {
      anti_conceal = { enabled = false },
      file_types = { "markdown", "quarto", "opencode_output", "codecompanion" },
      completions = { lsp = { enabled = false } },
      -- conceal <u>...</u> and underline the enclosed text (pin links)
      html = { tag = { u = { scope_highlight = "Underlined" } } },
      code = {
        border = "none",
        conceal_delimiters = false,
      },
    },
  },
  { -- table of contents generator
    "hedyhli/markdown-toc.nvim",
    ft = "markdown", -- Lazy load on markdown filetype
    cmd = { "Mtoc" }, -- Or, lazy load on "Mtoc" command
    opts = {
      -- Your configuration here (optional)
    },
  },
}
