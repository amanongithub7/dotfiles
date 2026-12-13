return {
  "atiladefreitas/dooing",
  config = function()
    require("dooing").setup({
      ui = { style = "modern" },
      -- Stated explicitly (these are also this version's defaults) so the
      -- intent survives an upstream default change. <leader>td is exempted
      -- from the purge list in config/keymaps.lua, which used to delete it.
      keymaps = {
        toggle_window = "<leader>td",
        open_project_todo = "<leader>tD",
        show_due_notification = "<leader>tN",
      },
    })
  end,
}
