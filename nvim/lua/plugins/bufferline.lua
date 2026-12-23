-- Bufferline, declared in full.
--
-- LazyVim also ships a spec for this plugin
-- (lazy.nvim/LazyVim/lua/lazyvim/plugins/ui.lua) and that spec cannot be
-- removed without disabling the plugin itself, so this file restates every
-- value LazyVim sets and then overwrites the ones this config wants
-- differently. `opts` is a function on purpose: a plain table would deep-merge
-- with LazyVim's, and `offsets` is a list, where the merge order would decide
-- the result. The effective configuration is verified by dumping
-- `require("bufferline.config").options` after startup.
--
-- All keys live under <leader>B. LazyVim's own <leader>b bufferline keys are
-- purged in lua/config/keymaps.lua, and `[b` / `]b` / `[B` / `]B` / `<S-h>` /
-- `<S-l>` stay as LazyVim defines them.

-- Group matchers are evaluated in `pairs` order (lazy.nvim/bufferline.nvim/lua/
-- bufferline/groups.lua:195), so they must be mutually exclusive: only one of
-- the four below can ever claim a buffer, and `other` is what the first three
-- leave behind.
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

local function match(group)
  -- buf.path and buf.name are the non-deprecated fields; `filename`, which the
  -- plugin's own docs still use, triggers a vim.deprecate warning.
  return function(buf)
    return classify(buf.path) == group
  end
end

return {
  "akinsho/bufferline.nvim",
  version = "*",
  dependencies = "nvim-tree/nvim-web-devicons",
  keys = {
    { "<leader>Bp", "<Cmd>BufferLineTogglePin<CR>", desc = "Toggle Pin" },
    { "<leader>BP", "<Cmd>BufferLineGroupClose ungrouped<CR>", desc = "Delete Unpinned Buffers" },
    { "<leader>Bh", "<Cmd>BufferLineMovePrev<CR>", desc = "Move Buffer Left" },
    { "<leader>Bl", "<Cmd>BufferLineMoveNext<CR>", desc = "Move Buffer Right" },
    { "<leader>Bse", "<Cmd>BufferLineSortByExtension<CR>", desc = "Sort Buffers by Extension" },
    { "<leader>Bsd", "<Cmd>BufferLineSortByDirectory<CR>", desc = "Sort Buffers by Directory" },
    { "<leader>Bsr", "<Cmd>BufferLineSortByRelativeDirectory<CR>", desc = "Sort Buffers by Relative Directory" },
    { "<leader>Bsi", function() require("bufferline").sort_by("id") end, desc = "Sort Buffers by ID" },
    { "<leader>Bgm", "<Cmd>BufferLineGroupToggle main<CR>", desc = "Toggle Main Group" },
    { "<leader>Bgd", "<Cmd>BufferLineGroupToggle docs<CR>", desc = "Toggle Docs Group" },
    { "<leader>Bgt", "<Cmd>BufferLineGroupToggle tests<CR>", desc = "Toggle Tests Group" },
    { "<leader>Bgo", "<Cmd>BufferLineGroupToggle other<CR>", desc = "Toggle Other Group" },
  },
  opts = function(_, opts)
    local o = opts.options or {}
    o.mode = "buffers"
    o.separator_style = "thick"
    o.numbers = function(n)
      -- superscript digits: absent from SFMono, so ghostty/config falls back to
      -- JetBrainsMono Nerd Font for these five code points
      return n.raise(n.ordinal)
    end
    o.indicator = { style = "underline" }
    o.show_buffer_icons = true
    o.always_show_bufferline = true
    o.persist_buffer_sort = true
    o.close_command = function(n)
      Snacks.bufdelete(n)
    end
    o.right_mouse_command = function(n)
      Snacks.bufdelete(n)
    end
    o.diagnostics = "nvim_lsp"
    o.diagnostics_indicator = function(_, _, diag)
      -- restated from LazyVim's spec, so no value here depends on it
      local icons = LazyVim.config.icons.diagnostics
      local ret = (diag.error and icons.Error .. diag.error .. " " or "") .. (diag.warning and icons.Warn .. diag.warning or "")
      return vim.trim(ret)
    end
    o.offsets = {
      { filetype = "snacks_layout_box" },
      { filetype = "neo-tree", text = "Explorer", highlight = "Directory", text_align = "left" },
    }
    o.get_element_icon = function(x)
      return LazyVim.config.icons.ft[x.filetype]
    end
    o.groups = {
      options = { toggle_hidden_on_enter = true },
      items = {
        { name = "main", priority = 1, matcher = match("main") },
        { name = "docs", priority = 2, matcher = match("docs") },
        { name = "tests", priority = 3, matcher = match("tests") },
        { name = "other", priority = 4, matcher = match("other") },
      },
    }
    opts.options = o
    return opts
  end,
}
