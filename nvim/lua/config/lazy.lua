local lazypath = vim.fn.stdpath("data") .. "/lazy/lazy.nvim"
if not (vim.uv or vim.loop).fs_stat(lazypath) then
  local lazyrepo = "https://github.com/folke/lazy.nvim.git"
  local out = vim.fn.system({ "git", "clone", "--filter=blob:none", "--branch=stable", lazyrepo, lazypath })
  if vim.v.shell_error ~= 0 then
    vim.api.nvim_echo({
      { "Failed to clone lazy.nvim:\n", "ErrorMsg" },
      { out, "WarningMsg" },
      { "\nPress any key to exit..." },
    }, true, {})
    vim.fn.getchar()
    os.exit(1)
  end
end
vim.opt.rtp:prepend(lazypath)

-- Which colourscheme LazyVim loads during startup. LazyVim calls
-- `:colorscheme` itself, so this has to be the real answer rather than a fixed
-- name: it is resolved from the same state files `theme` writes, and falls
-- back to Tokyo Night only when the plugin for that family is not installed
-- yet (LazyVim errors on every startup otherwise, where lua/plugins/theme.lua
-- would have degraded quietly).
--
-- lua/plugins/theme.lua still re-applies on startup and on every appearance
-- flip, so this is the first word, not the only one.
local init_theme = require("config.theme-palette")
local init_colorscheme = init_theme.nvim_scheme()
if not init_theme.scheme_installed(init_colorscheme) then
  init_colorscheme = init_theme.mode() == "light" and "tokyonight-day" or "tokyonight-night"
end

require("lazy").setup({
  root = "~/.config/nvim/lazy.nvim",
  spec = {
    -- add LazyVim and import its plugins
    {
      "LazyVim/LazyVim",
      opts = {
        colorscheme = init_colorscheme, -- see lua/plugins/theme.lua
      },
      import = "lazyvim.plugins",
    },

    -- UI improvements
    { import = "lazyvim.plugins.extras.formatting.prettier" },
    { import = "lazyvim.plugins.extras.ui.mini-animate" },

    -- import/override with your plugins
    { import = "plugins" },
  },
  defaults = {
    -- By default, only LazyVim plugins will be lazy-loaded. Your custom plugins will load during startup.
    -- If you know what you're doing, you can set this to `true` to have all your custom plugins lazy-loaded by default.
    lazy = false,
    -- It's recommended to leave version=false for now, since a lot the plugin that support versioning,
    -- have outdated releases, which may break your Neovim install.
    version = false, -- always use the latest git commit
    -- version = "*", -- try installing the latest stable version for plugins that support semver
  },
  checker = {
    enabled = true, -- check for plugin updates periodically
    notify = false, -- notify on update
  }, -- automatically check for plugin updates
  -- lazy.nvim's manager is a floating window and passes its border to
  -- nvim_open_win explicitly, so 'winborder' does not apply to it: without this
  -- it draws border = "none". The border colour comes from FloatBorder, which
  -- lua/config/theme-highlights.lua re-derives for the active flavour.
  ui = {
    border = "rounded",
  },
  plugins = {
    "nvim-lua/plenary.nvim",

    -- Git related plugins
    { "tpope/vim-fugitive" },
    { "tpope/vim-rhubarb" },
    { "lewis6991/gitsigns.nvim", opts = {} },
  },
  performance = {
    rtp = {
      -- disable some rtp plugins
      disabled_plugins = {
        "gzip",
        -- "matchit",
        -- "matchparen",
        -- "netrwPlugin",
        "tarPlugin",
        "tohtml",
        "tutor",
        "zipPlugin",
      },
    },
  },
  -- limit parallel git jobs
  git = {
    max_concurrent = 4, -- increase only if it stays stable
    timeout = 120, -- seconds, gives slower links more breathing room
  },
})

-- ensure the LazyVim utilities are loaded early
if not _G.LazyVim then
  _G.LazyVim = require("lazyvim.util")
end
