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
      -- Window settings
      window = {
        -- Size of the floating window; may also be a function returning a
        -- table with these keys (see "Adaptive Window Size" below)
        window = {
          dimensions = function()
            return {
              width = math.max(40, math.floor(vim.o.columns * 0.6)),
              height = math.max(10, math.floor(vim.o.lines * 0.6)),
            }
          end,
        },
        border = "rounded", -- Border style: 'single', 'double', 'rounded', 'solid'
        zindex = 50, -- Base z-index for floating windows (uses zindex to zindex+5)
        position = "center", -- Window position: 'right', 'left', 'top', 'bottom', 'center',
        -- 'top-right', 'top-left', 'bottom-right', 'bottom-left'
        padding = {
          top = 1,
          bottom = 1,
          left = 2,
          right = 2,
        },
      },
    })
  end,
}
