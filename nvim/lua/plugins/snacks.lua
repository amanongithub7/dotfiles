-- Cyan -> blue gradient for the dashboard header art, sourced from the active
-- Tokyo Night palette (see lua/config/theme-palette.lua). Returns
-- one styled chunk per line; "\n" prefixes make snacks start a new row.
-- The gradient flows while the dashboard is open and the UI is focused: a timer
-- rotates the per-line highlight groups. Press `a` on the dashboard to stop and
-- resume it (see `ANIMATE`, `AUTOSTART`, `anim`, and the autocmds in `init`).
-- Whether the dashboard is open is read from the windows on every event instead
-- of being trusted to the snacks dashboard events alone, because one missed or
-- out-of-order event used to leave the timer switched off until something else
-- re-opened the dashboard.
local function hex_mix(a, b, t)
  local ar, ag, ab = tonumber(a:sub(2, 3), 16), tonumber(a:sub(4, 5), 16), tonumber(a:sub(6, 7), 16)
  local br, bg, bb = tonumber(b:sub(2, 3), 16), tonumber(b:sub(4, 5), 16), tonumber(b:sub(6, 7), 16)
  return string.format(
    "#%02x%02x%02x",
    math.floor(ar + (br - ar) * t + 0.5),
    math.floor(ag + (bg - ag) * t + 0.5),
    math.floor(ab + (bb - ab) * t + 0.5)
  )
end

-- Set to `false` to opt out of the header animation completely: the gradient
-- stays static and the `a` toggle key is not offered.
local ANIMATE = true

-- With `ANIMATE` on, the gradient is painted as soon as the dashboard is on
-- screen, but it only *flows* once you press `a`. Set this to `true` if you
-- would rather have it flowing from the moment the dashboard opens.
local AUTOSTART = false

-- Animation state for the dashboard header gradient. `base` holds one color per
-- art row (symmetric cyan -> blue -> cyan so the wrap is seamless) and `phase`
-- is rotated through it on a timer to make the gradient flow. The timer only
-- runs when the feature is enabled, the animation is wanted, a dashboard window
-- is showing, and the UI is focused, so switching tmux sessions pauses it
-- automatically.
local anim = {
  enabled = ANIMATE,
  wanted = AUTOSTART,
  focused = true,
  phase = 0,
  timer = nil,
  fps = 12,
  n = 0,
  base = {},
}

local function anim_apply()
  if anim.n == 0 then
    return
  end
  local p = anim.phase % anim.n
  for i = 1, anim.n do
    local c = anim.base[((i - 1 + p) % anim.n) + 1]
    vim.api.nvim_set_hl(0, "SnacksDashboardHeader" .. i, { fg = c, bold = true })
  end
end

local function anim_stop()
  if anim.timer then
    anim.timer:stop()
    anim.timer:close()
    anim.timer = nil
  end
end

-- Is a dashboard buffer showing in a window right now? The snacks events are not
-- enough on their own: if `SnacksDashboardOpened` fires before this module has
-- registered its handler, or `SnacksDashboardClosed` is missed, a cached flag
-- disagrees with what is on screen. Reading the windows is authoritative.
local function dashboard_open()
  for _, win in ipairs(vim.api.nvim_list_wins()) do
    local buf = vim.api.nvim_win_get_buf(win)
    if vim.b[buf].snacks_main or vim.bo[buf].filetype == "snacks_dashboard" then
      return true
    end
  end
  return false
end

local function anim_start()
  if anim.timer or not anim.enabled or not anim.wanted or not anim.focused or anim.n == 0 then
    return
  end
  if not dashboard_open() then
    return
  end
  local interval = math.floor(1000 / anim.fps)
  anim.timer = vim.uv.new_timer()
  -- The first step waits one interval: starting it at 0 fires a tick while the
  -- dashboard is still being painted, which shows up as a jump on the first
  -- frames (the tick lands, then the render writes the frame's own colors).
  anim.timer:start(
    interval,
    interval,
    vim.schedule_wrap(function()
      anim.phase = anim.phase + 1
      anim_apply()
    end)
  )
end

-- Start or stop the timer so it matches the current state.
local function anim_sync()
  if not dashboard_open() then
    anim_stop()
    return
  end
  -- Repaint on every event. It is cheap while idle, and it repairs the header
  -- after a ColorScheme re-apply (which resets SnacksDashboardHeader1..N) or
  -- any other code that overwrites those groups. With `AUTOSTART` off this is
  -- also what leaves the resting gradient on screen, so the colours are there
  -- before the animation is ever started.
  anim_apply()
  if anim.enabled and anim.wanted and anim.focused and anim.n > 0 then
    anim_start()
  else
    anim_stop()
  end
end

-- Toggle between the idle gradient and the flowing animation (dashboard `a`).
local function anim_toggle()
  if not anim.enabled then
    return
  end
  anim.wanted = not anim.wanted
  anim_sync()
end

-- Pause while the nvim UI (tmux session/pane) is unfocused, resume on return.
local function anim_focus(focused)
  anim.focused = focused
  if focused then
    anim_sync()
  else
    anim_stop()
  end
end

local function dashboard_header_gradient(item)
  local theme = require("config.theme-palette")
  local colors = theme.palette()
  if not colors then
    return { { item.header, hl = "SnacksDashboardHeader" } }
  end
  local palette = theme.semantic(colors)
  local from, to = palette.cyan, palette.blue
  local lines = vim.split(item.header, "\n", { plain = true })
  -- drop leading/trailing blank lines so the gradient spans the visible art
  while #lines > 0 and lines[1]:find("^%s*$") do
    table.remove(lines, 1)
  end
  while #lines > 0 and lines[#lines]:find("^%s*$") do
    table.remove(lines)
  end
  local n = #lines
  -- symmetric cyan -> blue -> cyan curve so line 1 and line n meet seamlessly
  anim.base = {}
  for i = 1, n do
    local t = (i - 1) / n
    anim.base[i] = hex_mix(from, to, 1 - math.abs(2 * t - 1))
  end
  anim.n = n
  -- Paint the phase the timer is on, not phase 0: snacks re-renders the
  -- dashboard on resize and on Update, and painting the start of the cycle here
  -- snapped the gradient back whenever that happened, which is the hiccup seen
  -- in the first moments after startup.
  anim_apply()
  -- the timer needs `n`, so the first render is a start point too: the opening
  -- event can arrive before the header has been drawn.
  anim_sync()
  local out = {}
  for i, line in ipairs(lines) do
    local hl = "SnacksDashboardHeader" .. i
    out[#out + 1] = { (i == 1 and "" or "\n") .. line, hl = hl }
  end
  return out
end

-- Hidden and ignored entries, plus untracked files (`git_status_hl` colors the
-- filename itself), inherit highlight groups that Tokyo Night links to
-- `NonText` (near-invisible) - especially bad over a translucent background.
-- Map them to readable palette colors. Snacks re-applies its highlight groups
-- on every ColorScheme, so callers must run after that (see the hooks in
-- `init`).
local function set_picker_highlights()
  local theme = require("config.theme-palette")
  local colors = theme.palette()
  if not colors then
    return
  end
  local palette = theme.semantic(colors)
  local groups = {
    SnacksPickerPathHidden = palette.purple, -- hidden files/dirs (dotfiles)
    SnacksPickerPathIgnored = palette.grey, -- gitignored files/dirs
    SnacksPickerGitStatusUntracked = palette.green, -- untracked files/dirs + "?"
    SnacksPickerGitStatusIgnored = palette.grey, -- ignored "!" badge
  }
  for group, fg in pairs(groups) do
    vim.api.nvim_set_hl(0, group, { fg = fg })
  end
end

-- trimmed from LazyVim's set: drop Find File, Find Text, Config, Lazy Extras
-- and Lazy (all have <leader> maps already). The animation toggle is only
-- offered when `ANIMATE` is enabled.
---@type snacks.dashboard.Item[]
local dashboard_keys = {
  { icon = vim.fn.nr2char(0xf15b) .. " ", key = "n", desc = "New File", action = ":ene | startinsert" },
  {
    icon = vim.fn.nr2char(0xf0c5) .. " ",
    key = "r",
    desc = "Recent Files",
    action = ":lua Snacks.dashboard.pick('oldfiles')",
  },
  { icon = vim.fn.nr2char(0xe348) .. " ", key = "s", desc = "Restore Session", section = "session" },
  { icon = vim.fn.nr2char(0xf426) .. " ", key = "q", desc = "Quit", action = ":qa" },
}
if ANIMATE then
  table.insert(dashboard_keys, 4, {
    icon = vim.fn.nr2char(0xf04b) .. " ",
    key = "a",
    desc = "Toggle Animation",
    action = anim_toggle,
  })
end

return {
  "folke/snacks.nvim",
  priority = 1000,
  lazy = false,
  ---@type snacks.Config
  opts = {
    bigfile = { enabled = true },
    dashboard = {
      enabled = true,
      preset = {
        header = [[
                                                                     
       ████ ██████           █████      ██                     
      ███████████             █████                             
      █████████ ███████████████████ ███   ███████████   
     █████████  ███    █████████████ █████ ██████████████   
    █████████ ██████████ █████████ █████ █████ ████ █████   
  ███████████ ███    ███ █████████ █████ █████ ████ █████  
 ██████  █████████████████████ ████ █████ █████ ████ ██████ 
        ]],
        keys = dashboard_keys,
      },
      formats = {
        header = dashboard_header_gradient,
      },
    },
    explorer = { enabled = true },
    indent = { enabled = true },
    input = { enabled = true },
    notifier = {
      enabled = true,
      timeout = 3000,
    },
    picker = {
      enabled = true,
      layouts = {
        -- NOTE: match the telescope format but have the input field above the results
        telescope = {
          reverse = false,
          layout = {
            box = "horizontal",
            backdrop = false,
            width = 0.8,
            height = 0.9,
            border = "none",
            {
              box = "vertical",
              { win = "input", height = 1, border = "rounded", title = "{title} {live} {flags}", title_pos = "center" },
              { win = "list", title = " Results ", title_pos = "center", border = "rounded" },
            },
            {
              win = "preview",
              title = "{preview:Preview}",
              width = 0.45,
              border = "rounded",
              title_pos = "center",
            },
          },
        },
      },
      layout = "telescope",
      -- delete buffers from the picker with x (keeps snacks' <c-x>/dd defaults)
      sources = {
        buffers = {
          win = {
            input = {
              keys = {
                ["<c-x>"] = { "bufdelete", mode = { "n", "i" } },
                ["x"] = { "bufdelete", mode = { "n", "i" } },
              },
            },
            list = { keys = { ["dd"] = "bufdelete", ["x"] = "bufdelete" } },
          },
        },
      },
    },
    quickfile = { enabled = true },
    scope = { enabled = true },
    scroll = { enabled = false }, -- breaks gg/G jumps: interrupted smooth-scroll leaves cursor mid-flight
    statuscolumn = { enabled = true },
    words = { enabled = true },
    styles = {
      notification = {
        wo = { wrap = true }, -- Wrap notifications
      },
    },
    zen = {
      win = {
        style = "zen",
        width = vim.g.zen_width, -- fraction of terminal width (see options.lua)
      },
    },
  },
  keys = {
    -- Top Pickers & Explorer
    {
      "<leader><space>",
      function()
        Snacks.picker.smart()
      end,
      desc = "Files",
    },
    {
      "<leader>b",
      function()
        Snacks.picker.buffers()
      end,
      desc = "Buffers",
    },
    {
      "<leader>/",
      function()
        Snacks.picker.grep()
      end,
      desc = "Grep",
    },
    {
      "<leader>:",
      function()
        Snacks.picker.command_history()
      end,
      desc = "Vim Command History",
    },
    -- git
    {
      "<leader>gl",
      function()
        Snacks.picker.git_log()
      end,
      desc = "Git Log",
    },
    {
      "<leader>gL",
      function()
        Snacks.picker.git_log_line()
      end,
      desc = "Git Log Line",
    },
    {
      "<leader>gs",
      function()
        Snacks.picker.git_status()
      end,
      desc = "Git Status",
    },
    {
      "<leader>gS",
      function()
        Snacks.picker.git_stash()
      end,
      desc = "Git Stash",
    },
    {
      "<leader>gd",
      function()
        Snacks.picker.git_diff()
      end,
      desc = "Git Diff (Hunks)",
    },
    {
      "<leader>gf",
      function()
        Snacks.picker.git_log_file()
      end,
      desc = "Git Log File",
    },
    -- gitui replaces LazyVim's lazygit on <leader>gg / <leader>gG. Passing a
    -- command to Snacks.terminal opens a floating window (without one it takes a
    -- bottom split), and the root-dir variant mirrors LazyVim's convention of
    -- lower case = git root, capital = current directory.
    {
      "<leader>gg",
      function()
        Snacks.terminal("gitui", { cwd = LazyVim.root.git() })
      end,
      desc = "GitUI (Root Dir)",
    },
    {
      "<leader>gG",
      function()
        Snacks.terminal("gitui")
      end,
      desc = "GitUI (cwd)",
    },
    -- Grep
    {
      "<leader>sb",
      function()
        Snacks.picker.lines()
      end,
      desc = "Buffer Lines",
    },
    {
      "<leader>sB",
      function()
        Snacks.picker.grep_buffers()
      end,
      desc = "Grep Open Buffers",
    },
    {
      "<leader>sg",
      function()
        Snacks.picker.grep()
      end,
      desc = "Grep",
    },
    {
      "<leader>sw",
      function()
        Snacks.picker.grep_word()
      end,
      desc = "Visual Selection or Word",
      mode = { "n", "x" },
    },
    -- search
    {
      '<leader>s"',
      function()
        Snacks.picker.registers()
      end,
      desc = "Registers",
    },
    {
      "<leader>s/",
      function()
        Snacks.picker.search_history()
      end,
      desc = "Search History",
    },
    {
      "<leader>sC",
      function()
        Snacks.picker.commands()
      end,
      desc = "Commands",
    },
    {
      "<leader>sd",
      function()
        Snacks.picker.diagnostics()
      end,
      desc = "Diagnostics",
    },
    {
      "<leader>sD",
      function()
        Snacks.picker.diagnostics_buffer()
      end,
      desc = "Buffer Diagnostics",
    },
    {
      "<leader>sh",
      function()
        Snacks.picker.help()
      end,
      desc = "Help Pages",
    },
    {
      "<leader>sH",
      function()
        Snacks.picker.highlights()
      end,
      desc = "Highlights",
    },
    {
      "<leader>si",
      function()
        Snacks.picker.icons()
      end,
      desc = "Icons",
    },
    {
      "<leader>sj",
      function()
        Snacks.picker.jumps()
      end,
      desc = "Jumps",
    },
    {
      "<leader>sk",
      function()
        Snacks.picker.keymaps()
      end,
      desc = "Keymaps",
    },
    {
      "<leader>sl",
      function()
        Snacks.picker.loclist()
      end,
      desc = "Location List",
    },
    {
      "<leader>sm",
      function()
        Snacks.picker.marks()
      end,
      desc = "Marks",
    },
    {
      "<leader>sM",
      function()
        Snacks.picker.man()
      end,
      desc = "Man Pages",
    },
    {
      "<leader>sp",
      function()
        Snacks.picker.lazy()
      end,
      desc = "Search for Plugin Spec",
    },
    {
      "<leader>sq",
      function()
        Snacks.picker.qflist()
      end,
      desc = "Quickfix List",
    },
    {
      "<leader>sR",
      function()
        Snacks.picker.resume()
      end,
      desc = "Resume",
    },
    {
      "<leader>su",
      function()
        Snacks.picker.undo()
      end,
      desc = "Undo History",
    },
    {
      "<leader>uC",
      function()
        Snacks.picker.colorschemes()
      end,
      desc = "Colorschemes",
    },
    -- LSP
    {
      "gd",
      function()
        Snacks.picker.lsp_definitions()
      end,
      desc = "Goto Definition",
    },
    {
      "gD",
      function()
        Snacks.picker.lsp_declarations()
      end,
      desc = "Goto Declaration",
    },
    {
      "gr",
      function()
        Snacks.picker.lsp_references()
      end,
      nowait = true,
      desc = "References",
    },
    {
      "gI",
      function()
        Snacks.picker.lsp_implementations()
      end,
      desc = "Goto Implementation",
    },
    {
      "gy",
      function()
        Snacks.picker.lsp_type_definitions()
      end,
      desc = "Goto T[y]pe Definition",
    },
    {
      "<leader>ss",
      function()
        Snacks.picker.lsp_symbols()
      end,
      desc = "LSP Symbols",
    },
    {
      "<leader>sS",
      function()
        Snacks.picker.lsp_workspace_symbols()
      end,
      desc = "LSP Workspace Symbols",
    },
    -- Other
    {
      "<leader>.",
      function()
        Snacks.scratch()
      end,
      desc = "Toggle Scratch Buffer",
    },
    {
      "<leader>n",
      function()
        Snacks.notifier.show_history()
      end,
      desc = "Notification History",
    },
    {
      "<leader>bd",
      function()
        Snacks.bufdelete()
      end,
      desc = "Delete Buffer",
    },
    {
      "<leader>cR",
      function()
        Snacks.rename.rename_file()
      end,
      desc = "Rename File",
    },
    {
      "<leader>GB",
      function()
        Snacks.gitbrowse()
      end,
      desc = "Browse",
      mode = { "n", "v" },
    },
    {
      "<leader>un",
      function()
        Snacks.notifier.hide()
      end,
      desc = "Dismiss All Notifications",
    },
    {
      "<c-/>",
      function()
        Snacks.terminal()
      end,
      desc = "Toggle Terminal",
    },
    {
      "<c-_>",
      function()
        Snacks.terminal()
      end,
      desc = "which_key_ignore",
    },
    -- Floating shells. Terminal identity is {cmd, cwd, env, count} and the
    -- window options are not part of it, so the fixed counts keep these two
    -- apart from each other and from the <c-/> split.
    {
      "<leader>Tt",
      function()
        Snacks.terminal(nil, { count = 2, win = { position = "float" } })
      end,
      desc = "Terminal (Float)",
    },
    {
      "<leader>TT",
      function()
        Snacks.terminal(nil, { cwd = LazyVim.root(), count = 3, win = { position = "float" } })
      end,
      desc = "Terminal (Float, Project Root)",
    },
    {
      "]]",
      function()
        Snacks.words.jump(vim.v.count1)
      end,
      desc = "Next Reference",
      mode = { "n", "t" },
    },
    {
      "[[",
      function()
        Snacks.words.jump(-vim.v.count1)
      end,
      desc = "Prev Reference",
      mode = { "n", "t" },
    },
  },
  init = function()
    -- schedule so we win the race against snacks' own ColorScheme re-apply
    vim.api.nvim_create_autocmd("ColorScheme", {
      callback = function()
        vim.schedule(function()
          set_picker_highlights()
          -- the re-apply also resets the dashboard header groups, so put the
          -- gradient back (this is the "colours were missing" repair path)
          anim_sync()
        end)
      end,
    })
    vim.api.nvim_create_autocmd("User", {
      pattern = "VeryLazy",
      callback = function()
        set_picker_highlights()
        -- the dashboard can be opened before the theme has settled; repaint
        -- once the deferred events are done rather than waiting for a key
        anim_sync()
      end,
    })
    -- The dashboard events are the fast path; the window events are the safety
    -- net, because the gate for the timer is a live check of what is on screen
    -- (`dashboard_open`), not a cached flag.
    vim.api.nvim_create_autocmd("User", {
      pattern = { "SnacksDashboardOpened", "SnacksDashboardUpdate" },
      callback = anim_sync,
    })
    vim.api.nvim_create_autocmd("User", {
      pattern = "SnacksDashboardClosed",
      callback = anim_stop,
    })
    vim.api.nvim_create_autocmd({ "BufEnter", "WinEnter", "WinClosed", "BufWipeout" }, {
      callback = anim_sync,
    })
    vim.api.nvim_create_autocmd("FileType", {
      pattern = "snacks_dashboard",
      callback = anim_sync,
    })
    if ANIMATE then
      vim.api.nvim_create_autocmd("FocusGained", {
        callback = function()
          anim_focus(true)
        end,
      })
      vim.api.nvim_create_autocmd("FocusLost", {
        callback = function()
          anim_focus(false)
        end,
      })
      vim.api.nvim_create_autocmd("VimResume", {
        callback = function()
          anim_focus(true)
        end,
      })
      vim.api.nvim_create_autocmd("VimSuspend", {
        callback = function()
          anim_focus(false)
        end,
      })
    end
    vim.api.nvim_create_autocmd("User", {
      pattern = "VeryLazy",
      callback = function()
        -- Setup some globals for debugging (lazy-loaded)
        _G.dd = function(...)
          Snacks.debug.inspect(...)
        end
        _G.bt = function()
          Snacks.debug.backtrace()
        end
        vim.print = _G.dd -- Override print to use snacks for `:=` command
      end,
    })
  end,
}
