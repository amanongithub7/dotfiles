-- Neovim colourscheme wiring for all eight theme families.
--
-- The `theme` command (dotfiles/zsh/theme.zsh) writes the chosen slot to
-- $XDG_STATE_HOME/theme/{light,dark} and the mode to .../mode, then switches
-- every running Neovim server. This file reads that same state, resolves the
-- flavour to a colourscheme, and applies it.
--
-- Design note: this config owns flavour selection outright. The previous setup
-- delegated it to auto-dark-mode.nvim flipping 'background' and let the theme
-- plugin resolve a variant from that. That cannot express `storm` (a dark
-- flavour while macOS is light) or pin a dark flavour against a light system,
-- because anything reacting to 'background' will fight the pin. auto-dark-mode
-- is therefore disabled below rather than left half-wired.
--
-- Which colourscheme renders which flavour is decided in themes/palettes.py
-- (NVIM_SCHEMES) and lands in themes/palette/<flavour>.toml as `nvim_scheme`.
-- Four of the eight families -- gruvbox, solarized, everforest and nord --
-- have no per-variant colourscheme name and choose from 'background', so
-- M.apply sets that before loading.
--
-- Palette access for other config lives in lua/config/theme-palette.lua, and
-- the compensations that go with it in lua/config/theme-highlights.lua.

local theme = require("config.theme-palette")

local M = {}

--- Apply the flavour the state files resolve to.
---
--- Returns the flavour id it applied ("catppuccin-latte", "tokyonight-storm",
--- ...), or the empty string when no state has been written yet.
function M.apply()
  local flavour = theme.flavour() or ""
  vim.g.dotfiles_theme_flavour = flavour
  -- The flavour moved, so any cached palette is for the wrong scheme.
  theme.reset()

  local mode = theme.mode()
  local scheme = theme.nvim_scheme()

  -- gruvbox, solarized, everforest and nord pick their variant from
  -- 'background', not from the colourscheme name, so this has to land first.
  vim.o.background = mode

  -- Register the border/prose compensations before the scheme loads, so the
  -- ColorScheme event at the end of this function reaches them.
  require("config.theme-highlights")

  if not pcall(vim.cmd.colorscheme, scheme) then
    -- The plugin is not installed (a fresh clone before :Lazy sync, or a
    -- failed download). Tokyo Night is the one family declared non-lazy, so
    -- it is always present to fall back to.
    local fallback = mode == "light" and "tokyonight-day" or "tokyonight-night"
    if scheme ~= fallback then
      pcall(vim.cmd.colorscheme, fallback)
      vim.notify_once(
        ("theme: %q is not installed, so Neovim is showing %s instead. "):format(scheme, fallback)
          .. "Run :Lazy sync to fetch it.",
        vim.log.levels.WARN
      )
    end
  end

  -- Kept alongside the newer name: anything that still reads the old global
  -- (a shell from before this change, a stale session script) keeps working.
  vim.g.tokyonight_current_mode = flavour
  return flavour
end

return {
  {
    -- Disabled deliberately: see the design note above. Kept in the tree so the
    -- decision and its reason are visible rather than silently deleted.
    "f-person/auto-dark-mode.nvim",
    enabled = false,
  },

  {
    -- Non-lazy and highest priority: this is the one family guaranteed to be
    -- installed, so it is also the fallback when another is missing. Its
    -- `config` owns startup application and installs the entry point the
    -- `theme` command calls.
    "folke/tokyonight.nvim",
    lazy = false,
    priority = 1000,
    opts = {
      -- `night` for dark, `day` for light. `storm` and `moon` are reached by
      -- naming them explicitly (theme tokyonight-storm), which M.apply does.
      style = "night",
      light_style = "day",
      transparent = true,
      on_colors = function(colors)
        -- cyberdream exposed bg_solid and config/autocmds.lua used it; keep the
        -- name reading the same for anything that still asks.
        colors.bg_solid = colors.bg
      end,
    },
    config = function(_, opts)
      require("tokyonight").setup(opts)

      --- Entry point for the `theme` command. theme.zsh writes the slots and
      --- then calls this in every running server, so a live switch re-applies
      --- the colourscheme *and* re-runs the ColorScheme listeners (float
      --- borders, prose greys, agent badges, picker groups).
      _G.DotfilesApplyTheme = function()
        return M.apply()
      end

      -- The old name, so a shell running the pre-2026-12 version of
      -- zsh/theme.zsh can still switch a server started from this config.
      _G.TokyonightApplyMode = _G.DotfilesApplyTheme

      -- Startup: apply whatever the state files say. Deferred because LazyVim
      -- applies its own `colorscheme` after plugin config, and we want the
      -- last word. lua/config/lazy.lua also computes that option dynamically,
      -- so the normal path has LazyVim load the right scheme and this call
      -- simply confirm it.
      vim.schedule(function()
        M.apply()
      end)

      -- Poll the system appearance while in auto, matching the interval
      -- auto-dark-mode.nvim used to provide. Skipped entirely when a slot is
      -- pinned, so a pin is never overridden. Cheap: it reads one 9-byte file
      -- per tick and only calls `defaults` when the mode is auto.
      local timer = vim.uv.new_timer()
      timer:start(
        0,
        3000,
        vim.schedule_wrap(function()
          if theme.flavour() ~= vim.g.dotfiles_theme_flavour then
            M.apply()
          end
        end)
      )
    end,
  },

  -- The other seven families. Declared lazy so they cost nothing until their
  -- colourscheme is actually named; lazy.nvim loads the one that provides the
  -- scheme being requested.
  --
  -- Each `opts` below is that plugin's way of spelling `transparent = true`.
  -- How far a plugin's transparency reaches differs (tokyonight and solarized
  -- cover floats and sidebars, catppuccin covers the background only), so the
  -- terminal shows through a little differently per family; that is the
  -- plugins' design, not something this config can level out.
  {
    "catppuccin/nvim",
    name = "catppuccin",
    lazy = true,
    opts = {
      transparent_background = true,
      auto_integrations = true,
      -- Only a fallback for `:colorscheme catppuccin` with no suffix; the
      -- `theme` command names latte/frappe/macchiato/mocha explicitly.
      background = {
        light = "latte",
        dark = "mocha",
      },
    },
  },

  {
    "scottmckendry/cyberdream.nvim",
    lazy = true,
    opts = { transparent = true },
  },

  {
    -- `rose-pine/neovim` installs to a directory called `neovim`, so the name
    -- is pinned to the module the plugin actually provides.
    "rose-pine/neovim",
    name = "rose-pine",
    lazy = true,
    opts = { styles = { transparency = true } },
  },

  {
    "ellisonleao/gruvbox.nvim",
    lazy = true,
    opts = { transparent_mode = true },
  },

  {
    "maxmx03/solarized.nvim",
    lazy = true,
    opts = { transparent = { enabled = true } },
  },

  {
    -- sainnhe/everforest is a Vim plugin configured through globals, so the
    -- options are set in `init`: colors/everforest.vim reads them when it is
    -- sourced, which happens on the same `:colorscheme` call that loads it.
    "sainnhe/everforest",
    lazy = true,
    init = function()
      vim.g.everforest_background = "medium"
      vim.g.everforest_transparent_background = 2
    end,
  },

  {
    -- dupeiran001 rather than the better known shaunsingh/nord.nvim because
    -- this is the only Nord port with a light variant, and one plugin serving
    -- both nord and nord-light beats theming nord-light as something else.
    "dupeiran001/nord.nvim",
    lazy = true,
    opts = { transparent = true },
  },
}
