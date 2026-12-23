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
--
-- The current-buffer indicator is left at the plugin default (the "▎" block
-- icon). An underline indicator was tried and rejected: at this font size a
-- hairline under the whole tab reads worse than a solid edge.
local groups = require("config.buffer-groups")

return {
  "akinsho/bufferline.nvim",
  version = "*",
  dependencies = "nvim-tree/nvim-web-devicons",
  keys = {
    { "<leader>BG", function() groups.toggle() end, desc = "Toggle Buffer Groups" },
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
      items = groups.items,
    }
    opts.options = o
    return opts
  end,
}
