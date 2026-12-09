-- Shared theme state and palette access.
--
-- Two jobs, in one place so they cannot disagree:
--
--   1. Work out WHICH flavour is active ("catppuccin-latte",
--      "tokyonight-storm", ...). See M.flavour.
--   2. Read that flavour's colours. See M.palette.
--
-- The colours come from themes/palette/<family>-<flavour>.toml, the file
-- themes/palettes.py generates from the terminal theme. Reading the same file
-- the rest of the stack reads is what keeps nvim from disagreeing with
-- ghostty, tmux, bat and fzf about what "blue" is -- and it is why every one
-- of the 21 flavours works, not just Tokyo Night. The previous version called
-- `require("tokyonight.colors").setup()`, which silently returned Tokyo Night
-- colours no matter which colourscheme was on screen.
--
-- The three call sites are lua/config/autocmds.lua (agent-mode badges),
-- lua/plugins/snacks.lua (dashboard gradient, picker groups) and
-- lua/plugins/python.lua (molten cell tint).

local M = {}

local uv = vim.uv or vim.loop

--- $XDG_STATE_HOME/theme, the directory zsh/theme.zsh owns.
function M.state_dir()
  local base = vim.env.XDG_STATE_HOME
  if not base or base == "" then
    base = (vim.env.HOME or "") .. "/.local/state"
  end
  return base .. "/theme"
end

--- First line of a file, whitespace-stripped, or nil.
local function read_line(path)
  local f = io.open(path, "r")
  if not f then
    return nil
  end
  local data = f:read("*l")
  f:close()
  if not data then
    return nil
  end
  data = data:gsub("%s+", "")
  return data ~= "" and data or nil
end

--- Whether macOS is in dark mode. Mirrors `_tn_system_mode` in zsh/theme.zsh.
---
--- Off macOS there is nothing to ask, so 'background' is the best answer. The
--- only caller sets 'background' before applying a scheme, and never consults
--- this function to do so, so this cannot feed back on itself.
local function system_is_dark()
  if vim.fn.has("mac") == 1 then
    vim.fn.system({ "defaults", "read", "-g", "AppleInterfaceStyle" })
    return vim.v.shell_error == 0
  end
  return vim.o.background == "dark"
end

--- The flavour id that should be active, or nil if no state has been written.
---
--- Resolution order:
---   1. vim.g.dotfiles_theme_flavour -- set by lua/plugins/theme.lua when it
---      applies a scheme, so later callers agree with what is on screen.
---   2. $XDG_STATE_HOME/theme/{mode,light,dark} plus the system appearance,
---      mirroring zsh/theme.zsh: `auto` follows the system, anything else
---      pins.
---   3. $XDG_STATE_HOME/theme/resolved -- the file zsh/theme.zsh also uses.
---      Third rather than first because it is only rewritten when a shell
---      runs, so it goes stale when the appearance flips with no terminal
---      open; the slot files do not.
function M.flavour()
  local forced = vim.g.dotfiles_theme_flavour
  if type(forced) == "string" and forced ~= "" then
    return forced
  end

  local dir = M.state_dir()
  local mode = read_line(dir .. "/mode") or "auto"

  -- The first version of zsh/theme.zsh wrote "night"/"storm"/"day" here rather
  -- than a flavour id. Map them so an upgrade in place does not silently fall
  -- back to auto.
  local legacy = { night = "tokyonight-night", storm = "tokyonight-storm", day = "tokyonight-day" }
  if legacy[mode] then
    return legacy[mode]
  end

  local want
  if mode == "light" or mode == "dark" then
    want = mode
  else
    want = system_is_dark() and "dark" or "light"
  end

  return read_line(dir .. "/" .. want) or read_line(dir .. "/resolved")
end

--- The dotfiles checkout, as an absolute path.
---
--- `stdpath("config")` is ~/.config/nvim, a SYMLINK into the repo, so it has
--- to be realpath'd before walking up: `fnamemodify("~/.config/nvim", ":h")`
--- would give ~/.config and miss themes/ entirely.
function M.repo_root()
  local cfg = uv.fs_realpath(vim.fn.stdpath("config"))
  if not cfg then
    return nil
  end
  return vim.fn.fnamemodify(cfg, ":h")
end

--- Parse themes/palette/<flavour>.toml into a flat table.
---
--- The file is machine-generated and flat -- `key = "value"` lines and
--- comments, no tables, no arrays -- so a line scan is the whole parser. Every
--- palette key is a string, including the hex colours.
function M.read_palette(flavour)
  local root = M.repo_root()
  if not root then
    return nil
  end
  local f = io.open(root .. "/themes/palette/" .. flavour .. ".toml", "r")
  if not f then
    return nil
  end
  local palette = {}
  for line in f:lines() do
    local k, v = line:match('^%s*([%w_]+)%s*=%s*"(.-)"%s*$')
    if k then
      palette[k] = v
    end
  end
  f:close()
  return palette
end

local cache = {}

--- The active flavour's palette, or nil if it cannot be read.
---
--- Cached because ColorScheme fires often and the three call sites each ask
--- for it; M.reset clears it when the flavour changes.
function M.palette()
  local flavour = M.flavour()
  if not flavour then
    return nil
  end
  if cache[flavour] == nil then
    cache[flavour] = M.read_palette(flavour) or false
  end
  return cache[flavour] or nil
end

--- Drop the palette cache. Call after vim.g.dotfiles_theme_flavour moves.
function M.reset()
  cache = {}
end

--- The Neovim colourscheme name for the active flavour, i.e. what
--- `:colorscheme` takes. Falls back to Tokyo Night for a flavour that has no
--- Neovim port (nvim_scheme = "" in the palette TOML).
function M.nvim_scheme()
  local palette = M.palette()
  local scheme = palette and palette.nvim_scheme
  if type(scheme) == "string" and scheme ~= "" then
    return scheme
  end
  local light = palette and palette.background == "light"
  return light and "tokyonight-day" or "tokyonight-night"
end

--- Whether any installed plugin provides `scheme` as a colourscheme.
---
--- lua/config/lazy.lua calls this before handing the name to LazyVim: LazyVim
--- runs `:colorscheme` itself, and a missing plugin there produces an error on
--- every startup rather than the quiet fallback lua/plugins/theme.lua does.
--- Matches the same place lazy.nvim looks, `colors/` in each installed plugin.
function M.scheme_installed(scheme)
  if type(scheme) ~= "string" or scheme == "" then
    return false
  end
  local root = M.repo_root()
  if not root then
    return false
  end
  local pattern = root .. "/nvim/lazy.nvim/*/colors/" .. scheme
  return #vim.fn.glob(pattern .. ".lua", false, true) > 0 or #vim.fn.glob(pattern .. ".vim", false, true) > 0
end

--- 'light' or 'dark' for the active flavour.
function M.mode()
  local palette = M.palette()
  if palette and palette.background then
    return palette.background
  end
  return vim.o.background == "light" and "light" or "dark"
end

--- Blend two hex colours. `weight` is how much of `a` ends up in the result
--- (1.0 = all a, 0.0 = all b), matching the convention the previous
--- cyberdream.util.blend used at these call sites.
function M.blend(a, b, weight)
  local function parts(hex)
    hex = hex:gsub("^#", "")
    if #hex == 3 then
      hex = hex:gsub("(.)", "%1%1")
    end
    return tonumber(hex:sub(1, 2), 16), tonumber(hex:sub(3, 4), 16), tonumber(hex:sub(5, 6), 16)
  end

  if type(a) ~= "string" or type(b) ~= "string" then
    return a
  end
  if not a:match("^#%x%x%x") or not b:match("^#%x%x%x") then
    return a
  end

  local ar, ag, ab = parts(a)
  local br, bg, bb = parts(b)
  if not ar or not br then
    return a
  end

  local function mix(x, y)
    return math.floor(x * weight + y * (1 - weight) + 0.5)
  end
  return string.format("#%02x%02x%02x", mix(ar, br), mix(ag, bg), mix(ab, bb))
end

--- WCAG relative-luminance contrast ratio between two hex colours, or nil.
---
--- Used by lua/config/theme-highlights.lua to nudge border and prose colours
--- into a legible band rather than trusting a palette slot to mean the same
--- thing in all 21 flavours (Solarized Light's ANSI 8 is base03, a near-black,
--- where Tokyo Night's is a mid grey).
function M.contrast(a, b)
  local function luminance(hex)
    if type(hex) ~= "string" or not hex:match("^#%x%x%x") then
      return nil
    end
    hex = hex:gsub("^#", "")
    if #hex == 3 then
      hex = hex:gsub("(.)", "%1%1")
    end
    local channels = {}
    for i = 1, 3 do
      local c = tonumber(hex:sub((i - 1) * 2 + 1, i * 2), 16)
      if not c then
        return nil
      end
      c = c / 255
      channels[i] = c <= 0.03928 and c / 12.92 or ((c + 0.055) / 1.055) ^ 2.4
    end
    return 0.2126 * channels[1] + 0.7152 * channels[2] + 0.0722 * channels[3]
  end

  local la, lb = luminance(a), luminance(b)
  if not la or not lb then
    return nil
  end
  local hi, lo = math.max(la, lb), math.min(la, lb)
  return (hi + 0.05) / (lo + 0.05)
end

--- Semantic aliases, so call sites read in intent rather than in palette keys.
--- Mirrors the role names the cyberdream call sites used (grey, purple, ...).
function M.semantic(palette)
  if not palette then
    return nil
  end
  return {
    bg = palette.bg,
    fg = palette.fg,
    grey = palette.comment, -- cyberdream's `grey`: dimmed/secondary text
    purple = palette.purple,
    blue = palette.blue,
    cyan = palette.cyan,
    green = palette.green,
    red = palette.red,
    yellow = palette.yellow,
    magenta = palette.magenta,
    orange = palette.orange,
  }
end

return M
