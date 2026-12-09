-- Highlight groups the palette alone does not get right, re-derived for
-- whichever flavour is active.
--
-- Two families of group need help:
--
--   * Float borders. Every plugin defaults FloatBorder to something close to
--     the float background, which is invisible over the translucent ghostty
--     window. cyberdream used fg = bg_highlight (~1.6:1) and Tokyo Night used
--     `colors.border`, a near-black blend (~1.1:1).
--   * Prose furniture in light flavours. Ordered-list numbers, quote markers
--     and table rules paint in muted greys that read as a wash on a
--     near-white translucent window.
--
-- This used to live in tokyonight's `on_highlights`, which only exists for
-- Tokyo Night and decided "am I in light mode?" by comparing colors.bg against
-- Tokyo Night Day's exact background -- meaningless for the other 20 flavours.
-- It now asks the palette TOML for its `mode` and measures contrast, because a
-- palette slot does not mean the same thing in every family: Solarized Light's
-- ANSI 8 is base03, a near-black, where Tokyo Night's is a mid grey. Applying
-- the old rule unchanged would have put a 13.9:1 border around every float on
-- Solarized Light.
--
-- Tokyo Night's own numbers are preserved exactly: its border already sits at
-- 2.91:1 (night) and 2.5:1 (day), both under BORDER_TARGET, and its day grey
-- `dark5` #68709a measures under PROSE_TARGET on #e1e2e7, so neither is
-- touched.

local theme = require("config.theme-palette")

local M = {}

-- Where a float border should land, in WCAG contrast against the palette's own
-- background. The previous hand-tune targeted ~3:1: visible without turning
-- into a bright frame.
local BORDER_TARGET = 3.0

-- The same idea for light-mode prose furniture. The previous hand-tune held
-- about 4.8:1; these groups are decorative, so they have no business reaching
-- body-text contrast.
local PROSE_TARGET = 5.5

local FLOAT_BORDER_GROUPS = {
  "FloatBorder",
  "SnacksPickerBorder",
  "SnacksPickerInputBorder",
  "SnacksPickerListBorder",
  "SnacksPickerPreviewBorder",
  "SnacksPickerBoxBorder",
}

local NOTIFIER_BORDER_GROUPS = {
  "SnacksNotifierBorderDebug",
  "SnacksNotifierBorderInfo",
  "SnacksNotifierBorderWarn",
  "SnacksNotifierBorderError",
  "SnacksNotifierBorderTrace",
}

-- Groups whose fill is the point of the group rather than a window surface.
-- A statusline or a tab bar is a deliberate band and is not what "transparent
-- background" means, so the surface pass below leaves them alone. Without this
-- it would strip them too on any palette where they share the float colour --
-- Tokyo Night, for instance, paints StatusLine with the same `bg_dark` it uses
-- for floats.
local KEEP_FILL = {
  "StatusLine",
  "StatusLineNC",
  "TabLine",
  "TabLineFill",
  "TabLineSel",
  "WinBar",
  "WinBarNC",
}

-- Names that mark a row inside a surface rather than the surface itself, plus
-- the separators and shadows that need a colour to be visible at all.
local KEEP_FILL_PATTERN = "Sel\\|Selection\\|Current\\|Active\\|Match\\|Cursor\\|Shadow\\|Separator"

--- The colours the active theme paints its floating surfaces with.
---
--- Read from the groups that define a surface, not from the palette, because a
--- colourscheme is free to put anything there -- Catppuccin Latte uses its
--- mantle `#e6e9ef` where Tokyo Night uses `bg_dark` -- and every other group
--- on that surface is painted to match. Collected before anything is modified,
--- so the references do not move as the pass runs.
local function surface_colours()
  local refs = {}
  for _, name in ipairs({ "NormalFloat", "Pmenu", "SnacksPicker", "TelescopeNormal" }) do
    local bg = vim.api.nvim_get_hl(0, { name = name, link = false }).bg
    if bg then
      refs[bg] = true
    end
  end
  return refs
end

--- Let the terminal's transparency show through every floating surface.
---
--- Ghostty is translucent, but a colourscheme still fills its own popups,
--- pickers and side panels with an opaque colour, so the window looks solid the
--- moment anything floats over it. Clearing that fill is what makes the whole
--- thing read as one translucent window.
---
--- Expressed as a colour comparison rather than a list of group names so it
--- covers plugins that did not exist when this was written. A group is a
--- surface when its background is the same colour the colourscheme already
--- chose for `NormalFloat` or `Pmenu`, which is a property of the theme rather
--- than of any one plugin.
local function transparent_surfaces()
  local refs = surface_colours()
  if not next(refs) then
    return
  end
  for _, name in ipairs(vim.fn.getcompletion("", "highlight")) do
    local keep = vim.tbl_contains(KEEP_FILL, name) or name:find(KEEP_FILL_PATTERN) ~= nil
    if not keep then
      local hl = vim.api.nvim_get_hl(0, { name = name, link = false })
      if hl.bg and refs[hl.bg] then
        hl.bg = nil
        -- nvim_get_hl reports `default = true` for a group a plugin set with
        -- `default`, and nvim_set_hl would then refuse to override it, leaving
        -- the fill in place.
        hl.default = false
        vim.api.nvim_set_hl(0, name, hl)
      end
    end
  end
end

--- Blend `colour` toward `bg` until its contrast against `bg` is at or below
--- `target`. Returns `colour` unchanged when it already is, or when the inputs
--- are not usable.
local function clamp_contrast(colour, bg, target)
  local ratio = theme.contrast(colour, bg)
  if not ratio or ratio <= target then
    return colour
  end
  -- Bisect on the blend weight. theme.blend(c, bg, w) keeps w of `c`, so w = 1
  -- is the original and w = 0 is the bare background. Contrast rises with w,
  -- so `lo` tracks the largest weight known to be at or under the target and
  -- `hi` the smallest known to be over it.
  local lo, hi = 0, 1
  for _ = 1, 16 do
    local mid = (lo + hi) / 2
    local r = theme.contrast(theme.blend(colour, bg, mid), bg)
    if not r then
      return colour
    end
    if r > target then
      hi = mid
    else
      lo = mid
    end
  end
  -- `lo` is the last weight under the target; the result is a hair weaker than
  -- the target rather than a hair stronger, which is the safe direction for a
  -- border.
  return theme.blend(colour, bg, lo)
end

--- Re-derive the compensations for the active flavour.
function M.apply()
  local palette = theme.palette()
  if not palette or not palette.bg then
    return
  end
  local bg = palette.bg

  transparent_surfaces()

  local border = clamp_contrast(palette.comment or palette.fg_gutter, bg, BORDER_TARGET)
  for _, group in ipairs(FLOAT_BORDER_GROUPS) do
    vim.api.nvim_set_hl(0, group, { fg = border, bg = "NONE" })
  end
  for _, group in ipairs(NOTIFIER_BORDER_GROUPS) do
    vim.api.nvim_set_hl(0, group, { fg = border })
  end

  if palette.background ~= "light" then
    return
  end

  local grey = clamp_contrast(palette.dark5 or palette.comment, bg, PROSE_TARGET)
  --- Deeper quote nesting fades toward the background; `w` is the weight of
  --- the grey, so 0.9 is the brightest step (upstream fades 0.9 -> 0.5).
  local function fade(w)
    return theme.blend(grey, bg, w)
  end

  vim.api.nvim_set_hl(0, "RenderMarkdownBullet", { fg = grey })
  vim.api.nvim_set_hl(0, "RenderMarkdownQuote", { fg = grey })
  vim.api.nvim_set_hl(0, "@markup.quote", { fg = grey }) -- quote text; links otherwise Comment
  vim.api.nvim_set_hl(0, "RenderMarkdownQuote1", { fg = grey })
  vim.api.nvim_set_hl(0, "RenderMarkdownQuote2", { fg = fade(0.9) })
  vim.api.nvim_set_hl(0, "RenderMarkdownQuote3", { fg = fade(0.8) })
  vim.api.nvim_set_hl(0, "RenderMarkdownQuote4", { fg = fade(0.7) })
  vim.api.nvim_set_hl(0, "RenderMarkdownQuote5", { fg = fade(0.6) })
  vim.api.nvim_set_hl(0, "RenderMarkdownQuote6", { fg = fade(0.5) })
  vim.api.nvim_set_hl(0, "RenderMarkdownDash", { fg = grey })
  vim.api.nvim_set_hl(0, "RenderMarkdownTableHead", { fg = grey })
  vim.api.nvim_set_hl(0, "RenderMarkdownTableRow", { fg = fade(0.7) })
end

-- Re-run on every scheme change rather than once: plugins re-apply their own
-- groups on ColorScheme, so these have to come after them.
vim.api.nvim_create_autocmd("ColorScheme", { callback = M.apply })

return M
