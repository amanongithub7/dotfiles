return {
  "mikavilpas/yazi.nvim",
  version = "*", -- use the latest stable version
  event = "VeryLazy",
  dependencies = {
    { "nvim-lua/plenary.nvim", lazy = true },
  },
  keys = {
    {
      -- open in the current file
      "<leader>sy",
      mode = { "n", "v" },
      "<cmd>Yazi<cr>",
      desc = "Open Yazi at the Current File",
    },
  },
  opts = {
    -- Yazi opens on demand with <leader>sy. When this was true, yazi hooked
    -- BufAdd and hijacked every directory buffer, so an operation in the
    -- snacks explorer that calls bufadd on a directory (renaming a folder, for
    -- example) opened yazi inside Neovim. Leaving it false lets the snacks
    -- explorer own directory buffers, and yazi stays behind its key.
    open_for_directories = false,
    keymaps = {
      show_help = "<f1>",
    },
  },
  init = function()
    -- netrw stays disabled; the snacks explorer is what handles "nvim <dir>".
    -- More details: https://github.com/mikavilpas/yazi.nvim/issues/802
    vim.g.loaded_netrwPlugin = 1
  end,
}
