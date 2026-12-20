return {
  "AlbinZhu/dsh.nvim",
  lazy = false, -- small enough to load at startup, so keymaps always exist
  config = function()
    require("dsh").setup({
      tui = { layout = "vsplit", vsplit = { size = 0.4 } },
      keymaps = {
        tui = "<leader>adc", -- toggle tui chat
        tui_file = "<leader>adf", -- add file to dsh context
        tui_visual = "<leader>ads", -- add selected file (visual/explorer)
        tui_resume = "<leader>adr", -- resume last session
        tui_focus = "<leader>ada", -- focus tui
        tui_tree = "<leader>adt", -- add files under cursor to file tree
      },
    })
  end,
}
