-- Bufferline groups, off by default.
--
-- Grouping earns its keep in a long session inside one project and gets in the
-- way during a quick edit, so the four groups below start disabled and
-- <leader>BG (or :BufferGroups) turns them on for the rest of the Neovim
-- session. Nothing is written to disk, so the next start begins with them off.
--
-- The plugin registers groups once, at setup, and `groups.setup` only ever adds
-- to that registry, so the toggle cannot add or remove them. Instead every
-- matcher re-reads `M.enabled`: a disabled group claims no buffer, which leaves
-- every buffer ungrouped, exactly as if no groups were declared.
local M = { enabled = false }

-- Matchers run in `pairs` order (bufferline/groups.lua:195), so they must be
-- mutually exclusive; `other` is whatever the first three do not claim. The
-- matcher table exposes `id`, `name`, `path`, `modified` and `buftype` — the
-- `filename` field used in the plugin's own documentation is deprecated.
local function classify(path)
  local lower = (path or ""):lower()
  local file = lower:match("[^/]*$") or lower
  local is_test = lower:match("[/\\]tests?/") ~= nil
    or lower:match("[/\\]specs?/") ~= nil
    or file:match("^test_") ~= nil
    or file:match("_test%.") ~= nil
    or file:match("_spec%.") ~= nil
  if is_test then
    return "tests"
  end
  if lower:match("%.md$") or lower:match("%.rst$") or lower:match("%.org$") or lower:match("%.tex$") or lower:match("%.txt$") then
    return "docs"
  end
  if
    lower:match("%.py$")
    or lower:match("%.lua$")
    or lower:match("%.ipynb$")
    or lower:match("%.qmd$")
    or lower:match("%.sh$")
    or lower:match("%.r$")
  then
    return "main"
  end
  return "other"
end

local function matcher(name)
  return function(buf)
    return M.enabled and classify(buf.path) == name
  end
end

M.items = {
  { name = "main", priority = 1, matcher = matcher("main") },
  { name = "docs", priority = 2, matcher = matcher("docs") },
  { name = "tests", priority = 3, matcher = matcher("tests") },
  { name = "other", priority = 4, matcher = matcher("other") },
}

function M.set(value)
  M.enabled = value
  -- The command can be run before bufferline itself has loaded, in which case
  -- there is nothing on screen to refresh and the next render picks the state up.
  pcall(function()
    require("bufferline.ui").refresh()
  end)
  vim.notify("buffer groups " .. (value and "on" or "off"), vim.log.levels.INFO)
end

function M.toggle()
  M.set(not M.enabled)
end

vim.api.nvim_create_user_command("BufferGroups", function(a)
  if a.args == "on" then
    M.set(true)
  elseif a.args == "off" then
    M.set(false)
  else
    M.toggle()
  end
end, {
  nargs = "?",
  complete = function()
    return { "on", "off" }
  end,
  desc = "Enable or disable bufferline groups for this session",
})

return M
