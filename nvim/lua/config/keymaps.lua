-- Keymaps for Neovim

----------------------------------------------------------------------------------------------------
-- Purge LazyVim / plugin default maps (superseded or unused)
--
-- Plugins register their maps at different stages (lazy.nvim setup,
-- VeryLazy, DeferredUIEnter), so we run the purge after each of those
-- windows. Idempotent (runs once) and pcall-guarded, so absent maps are
-- skipped and upstream changes never break startup.
----------------------------------------------------------------------------------------------------
local purge_maps
purge_maps = vim.schedule_wrap(function()
  local purge = {
    "<leader>`", -- switch buffer (native <C-^> is faster)
    "<leader>K", -- Keywordprg (native K; LSP hover)
    "<leader>L", -- LazyVim changelog
    "<leader>,", -- duplicate of <leader>b buffers picker
    "<leader>-",
    "<leader>|", -- splits moved into <leader>w group
    "<leader>t", -- LazyVim's empty +test marker (group relabelled "todo" below)
    "<leader>bb",
    -- <leader>bd goes now that nothing re-declares it. <leader>b opens the
    -- buffers picker, which deletes with `dd` in the list and <C-x> elsewhere,
    -- so the standalone "Delete Buffer" key had no job left.
    "<leader>bd",
    "<leader>bD",
    "<leader>bi", -- buffer menu -> <leader>b picker
    "<leader>bj",
    "<leader>bl",
    "<leader>bo",
    "<leader>bP",
    "<leader>bp",
    "<leader>br",
    "<leader>qq",
    "<leader>qd",
    "<leader>ql",
    "<leader>qs",
    "<leader>qS", -- sessions unused
    -- <leader>gG is deliberately NOT purged: it now opens gitui (the git keys in
    -- lua/plugins/snacks.lua), and deleting it here would kill that map two
    -- seconds after startup (same reasoning as <leader>td).
    "<leader>gY",
    "<leader>gD", -- git duplicates
    "<leader>gi",
    "<leader>gI",
    "<leader>gp",
    "<leader>gP",
    "<leader>gB", -- GitHub -> <leader>G group
    "<leader>wd",
    "<leader>wm", -- window menu gone (nav/resize on <C-*> keys)
    "<leader>xl",
    "<leader>xL",
    "<leader>xQ",
    "<leader>xt",
    "<leader>xT", -- trouble/picker duplicates
    "<leader>sG",
    "<leader>sW",
    "<leader>sc", -- search menu duplicates (<leader>/, sw, <leader>:)
    "<leader>uS", -- toggle for disabled snacks.scroll
    "<leader>E",
    "<leader>fe",
    "<leader>fE", -- explorer: keep only <leader>e
    "<leader>ff",
    "<leader>fF",
    "<leader>fb",
    "<leader>fB",
    "<leader>fn", -- find menu gone
    "<leader>fc",
    "<leader>fp",
    "<leader>fr",
    "<leader>fR",
    "<leader>fP",
    "<leader>fg",
    "<leader>ft",
    "<leader>fT",
    "<leader><tab>[",
    "<leader><tab>]",
    "<leader><tab><tab>",
    "<leader><tab>d",
    "<leader><tab>f",
    "<leader><tab>l",
    "<leader><tab>o", -- tabs unused
    -- neotest keys are kept clear here even though LazyVim's test extra is not
    -- enabled; the scenario maps live on <localleader>t in python buffers.
    -- <leader>td is deliberately NOT purged: dooing owns it (global todo
    -- window), and deleting it here killed the plugin's map 2s after startup.
    "<leader>ta",
    "<leader>to",
    "<leader>tO",
    "<leader>tr",
    "<leader>tS",
    "<leader>tw",
    "<leader>tt",
    "<leader>tT",
    "<leader>tl",
    "<leader>ts",
    -- (opencode's old <leader>o1..<leader>o9 session tabs are gone: the plugin
    -- now lives on keymap_prefix <leader>ao and disables those keys itself in
    -- lua/plugins/opencode.lua, and <leader>o belongs to org.nvim.)
  }
  for _, lhs in ipairs(purge) do
    pcall(vim.keymap.del, "n", lhs)
  end
end)

-- LazyVim loads this file on the VeryLazy event. Plugins are on the rtp by
-- then, but which-key may not be *loaded* yet, so its require stays deferred.

local purged = false
local function purge_once(delay)
  if purged then
    return
  end
  vim.defer_fn(function()
    if purged then
      return
    end
    purged = true
    purge_maps()
  end, delay)
end

-- Interactive sessions: UI attaches within ~100ms and all plugin map
-- registrations (setup, VeryLazy, DeferredUIEnter) settle well under 2s.
-- Registered plugin maps keep appearing through the first seconds of startup
-- (lazy setup, VeryLazy, DeferredUIEnter); run the purge once they settled.
vim.defer_fn(function()
  purge_once(0)
end, 2000)

----------------------------------------------------------------------------------------------------
-- Set Keymaps
----------------------------------------------------------------------------------------------------

-- LSP restart (code menu)
vim.keymap.set("n", "<leader>cl", "<cmd>LspRestart<cr>", { desc = "LSP Restart" })

-- explorer: LazyVim only defines <leader>e as a remap to <leader>fe (purged),
-- so map it directly. Keeps a single explorer key as preferred.
vim.keymap.set("n", "<leader>e", function()
  Snacks.explorer({ cwd = LazyVim.root() })
end, { desc = "Explorer" })

-- window splits (moved into the <leader>w group)
vim.keymap.set("n", "<leader>w-", "<cmd>split<cr>", { desc = "Split Window Below" })
vim.keymap.set("n", "<leader>w|", "<cmd>vsplit<cr>", { desc = "Split Window Right" })

-- yank history (same behavior as LazyVim's yanky extra, renamed desc)
vim.keymap.set({ "n", "x" }, "<leader>p", function()
  Snacks.picker.yanky()
end, { desc = "Yank History" })

-- GitHub (moved out of <leader>g into <leader>G); GB lives in snacks.lua
vim.keymap.set("n", "<leader>Gi", function()
  Snacks.picker.gh_issue()
end, { desc = "Issues (Open)" })
vim.keymap.set("n", "<leader>GI", function()
  Snacks.picker.gh_issue({ state = "all" })
end, { desc = "Issues (All)" })
vim.keymap.set("n", "<leader>Gp", function()
  Snacks.picker.gh_pr()
end, { desc = "Pull Requests (Open)" })
vim.keymap.set("n", "<leader>GP", function()
  Snacks.picker.gh_pr({ state = "all" })
end, { desc = "Pull Requests (All)" })

-- Zotero (<leader>z) — see opencode/guides/zotero.md
-- Global: the Literature Menu (picker) + citation insert + reload. Everything
-- else is scoped to literature notes (below), where it actually applies.
-- <leader>zl opens the menu in "both" mode: <CR> opens the PDF and the note,
-- while p/n/c narrow it to one action. Insertion has its own key so that <CR>
-- is never a surprise.
vim.keymap.set("n", "<leader>zl", function()
  require("zotero").pick()
end, { desc = "Literature Menu" })
vim.keymap.set("n", "<leader>zc", function()
  require("zotero").pick_citation()
end, { desc = "Insert Citation" })
vim.keymap.set("n", "<leader>zr", function()
  require("zotero").reload()
end, { desc = "Reload Bibliography" })

-- Literature-note-only Zotero actions (buffer-local, so which-key only shows
-- them under <leader>z inside .../research-papers-🔬/notes/*.md).
vim.api.nvim_create_autocmd({ "BufEnter", "FileType" }, {
  callback = function(args)
    local buf = args.buf
    if not vim.api.nvim_buf_is_valid(buf) or vim.b[buf].zotero_note_maps then
      return
    end
    if not require("zotero").is_note_path(vim.api.nvim_buf_get_name(buf)) then
      return
    end
    vim.b[buf].zotero_note_maps = true
    local map = function(lhs, rhs, desc)
      vim.keymap.set("n", lhs, rhs, { buffer = buf, desc = desc })
    end
    map("<leader>zo", function()
      require("zotero").open_pdf_at_cursor()
    end, "Open in Zotero")
    map("<leader>zn", function()
      require("zotero").open_note_at_cursor()
    end, "Open/Create Note")
    map("<leader>zy", function()
      local z = require("zotero")
      local key = z.current_citekey()
      if key then
        z.copy_key(key)
      else
        z.pick({ action = "yank" })
      end
    end, "Yank Citekey")
    map("<leader>za", function()
      require("zotero").insert_annotations()
    end, "Insert Annotations")
    map("<leader>zN", function()
      require("zotero").create_note()
    end, "New/Refresh Note")
    map("<leader>zq", function()
      require("zotero").ask_opencode()
    end, "Ask opencode (Paper Agent)")
    map("<leader>zh", function()
      require("zotero").guide()
    end, "Guide (Colors & Keys)")
  end,
})

-- nvim tabs
-- ctrl+tab: next tab
vim.keymap.set("!", "<C-Tab>", ":tabnext<CR>", { silent = true, desc = "Next Tab" })
-- ctrl+shift+tab: previous tab
vim.keymap.set("!", "<C-S-Tab>", ":tabprevious<CR>", { silent = true, desc = "Previous Tab" })

-- bookmarks
vim.keymap.set({ "n", "v" }, "<leader>mm", "<cmd>BookmarksMark<cr>", { desc = "Bookmark Line" })
vim.keymap.set({ "n", "v" }, "<leader>mo", "<cmd>BookmarksGoto<cr>", { desc = "Open Bookmark" })
vim.keymap.set({ "n", "v" }, "<leader>mc", "<cmd>BookmarksCommands<cr>", { desc = "Bookmark Commands" })
vim.keymap.set({ "n", "v" }, "<leader>md", "<cmd>BookmarksDesc<cr>", { desc = "Add Bookmark Description" })
vim.keymap.set({ "n", "v" }, "<leader>mt", "<cmd>BookmarksTree<cr>", { desc = "Bookmarks Tree" })

-- neotest: only exist in python buffers, on <localleader>t so the global
-- <leader>t group stays dooing's
vim.api.nvim_create_autocmd("FileType", {
  pattern = "python",
  callback = function(args)
    local map = function(lhs, rhs, desc)
      vim.keymap.set("n", lhs, rhs, { buffer = args.buf, desc = desc })
    end
    map("<localleader>tr", function()
      require("neotest").run.run()
    end, "Run Nearest Test")
    map("<localleader>tT", function()
      require("neotest").run.run(vim.fn.expand("%"))
    end, "Run All Tests in File")
    map("<localleader>tl", function()
      require("neotest").run.run_last()
    end, "Re-run Last Test")
    map("<localleader>ts", function()
      require("neotest").summary.toggle()
    end, "Toggle Test Summary")
    map("<localleader>ta", function()
      require("neotest").run.attach()
    end, "Attach to Test")
    map("<localleader>td", function()
      require("neotest").run.run({ strategy = "dap" })
    end, "Debug Nearest Test")
    map("<localleader>to", function()
      require("neotest").output.open()
    end, "Show Test Output")
    map("<localleader>tO", function()
      require("neotest").output_panel.toggle()
    end, "Toggle Output Panel")
    map("<localleader>tS", function()
      require("neotest").run.stop()
    end, "Stop Test")
    map("<localleader>tw", function()
      require("neotest").watch.toggle()
    end, "Toggle Watch")
    -- LazyVim's test extra (lazyvim.json) re-registers its global <leader>t*
    -- keys when neotest loads on the first python buffer, which happens after
    -- the one-shot startup purge; run it once more so <leader>t stays dooing's.
    -- Its <leader>td ("Debug Nearest") lands on dooing's global toggle too, so
    -- that one is replaced with dooing's map after the purge.
    vim.defer_fn(function()
      purge_maps()
      local existing = vim.fn.maparg("<leader>td", "n", false, true)
      if existing.desc == "Debug Nearest" then
        vim.keymap.set("n", "<leader>td", function()
          require("dooing").open_global_todo()
        end, { desc = "Toggle Global Todo List" })
      end
    end, 200)
    vim.schedule(function()
      require("which-key").add({
        { "<localleader>t", group = "test", icon = "󰙨", buffer = args.buf },
      })
    end)
  end,
})

-- which-key group docs.
-- Deferred: plugins aren't on the rtp yet when LazyVim loads this file,
-- so a top-level require("which-key") would abort the rest of the file.
vim.schedule(function()
  local wk = require("which-key")
  wk.add({
    { "<leader>a", group = "AI", icon = "󰚩" },
    -- one sub-namespace per AI plugin, nothing else directly under <leader>a
    -- icons: md-dolphin (nerd font has no whale), md-console, md-message_processing
    { "<leader>ac", group = "codecompanion", icon = { icon = "󰍦", color = "green" } },
    { "<leader>ad", group = "deepseek", icon = "󱢴" },
    { "<leader>ao", group = "opencode", icon = { icon = "󰆍", color = "green" } },
    { "<leader>aod", group = "diff", icon = "󰊢" },
    -- dsh.nvim ships its own labels ("dsh: toggle dsh-TUI"); they are renamed
    -- here. The strings live in lazy.nvim/dsh.nvim/lua/dsh/init.lua:54,78-82.
    { "<leader>ada", desc = "Focus/Hide DSH TUI" },
    { "<leader>adc", desc = "Toggle DSH TUI" },
    { "<leader>adf", desc = "Add File to DSH TUI" },
    { "<leader>adr", desc = "Resume DSH TUI Session" },
    { "<leader>ads", desc = "Add Selection to DSH TUI" },
    { "<leader>adt", desc = "Add File Under Cursor to DSH TUI" },
    { "<leader>b", desc = "buffers", icon = "󰈔" },
    -- bufferline's namespace. LazyVim's <leader>b bufferline keys are purged
    -- above, so everything the bar offers lives under <leader>B.
    { "<leader>B", group = "bufferline" },
    { "<leader>Bs", group = "sort" },
    { "<leader>Bg", group = "buffer groups" },
    { "<leader>m", group = "bookmarks", icon = "󰂺" },
    { "<leader>o", group = "org", icon = "󱇗" },
    -- org.nvim calls its own keys "org: ..." and leaves its groups bare; the
    -- spec below shortens the titles and adds icons. which-key applies specs
    -- after the real keymaps (which-key/buf.lua:134-138), so these win.
    -- First the keys that exist outside an org buffer:
    { "<leader>oa", desc = "Agenda Dispatcher", icon = "󰃶" },
    { "<leader>oc", desc = "Capture", icon = "󰷬" },
    { "<leader>og", desc = "Go to Heading", icon = "󱎸" },
    { "<leader>oH", desc = "Keymap Cheatsheet", icon = "󰥻" },
    { "<leader>ol", group = "links", icon = "󰌹" },
    { "<leader>ols", desc = "Store Link", icon = "󰲔" },
    { "<leader>ot", desc = "Set Tags" },
    { "<leader>o?", desc = "Tutor", icon = "󰑴" },
    { "<leader>ox", group = "clock & effort", icon = "󰅐" },
    { "<leader>oxj", desc = "Go to Clocked Task", icon = "󱑎" },
    { "<leader>oxo", desc = "Clock Out", icon = "󰔛" },
    { "<leader>oxq", desc = "Cancel Clock", icon = "󰭜" },
    { "<leader>oV", group = "views & boards", icon = "󰨝" },
    { "<leader>oVk", desc = "Kanban Board", icon = "󰔲" },
    -- then the families that only exist inside org buffers. `oh` itself is the
    -- cheatsheet above, so which-key keeps that label; the plugin's heading
    -- keys stay on oh<c>, oh<p>, oh<s> and so on.
    { "<leader>oi", group = "insert", icon = "󰜄" },
    { "<leader>on", group = "narrow", icon = "󰍉" },
    { "<leader>ob", group = "source blocks", icon = "󰅩" },
    { "<leader>oT", group = "tables", icon = "󰓫" },
    { "<leader>G", group = "GitHub", icon = "󰊤" },
    { "<leader>z", group = "Zotero", icon = vim.fn.nr2char(0xf02d) },
    { "<leader>t", group = "todo", icon = "󰄱" },
    { "<leader>?", desc = "Buffer Local Keymaps", icon = "󰋗" },
    { "<leader>w", group = "windows", icon = "󰖲" },
    { "<leader>v", desc = "V-env Selector", icon = "" },
    { "<leader>T", group = "terminal", icon = "\u{f120}" },
    -- groups whose maps were removed: hide the empty menu entries
    { "<leader>f", hidden = true },
    { "<leader>q", hidden = true },
    { "<leader><tab>", hidden = true },
  })
  require("zotero").setup()
end)

-- The org cheatsheet, on <leader>oH as asked. Lower-case `oh` cannot carry it:
-- inside an org buffer that prefix belongs to the plugin's heading/subtree keys
-- (ohc, ohp, ohs, ...), so the cheatsheet would sit out `timeoutlen` and race
-- the group it is meant to describe. The capital H keeps it clear of the
-- plugin's namespace and therefore fires at once, in an org buffer and outside
-- one. `g?` inside an org buffer opens the same sheet; `:help org-keymaps` is
-- the manual's full keymap list.
vim.keymap.set("n", "<leader>oH", "<cmd>Org help<cr>", { desc = "Keymap Cheatsheet" })

-- Org-buffer extras: the tutor, and the AeroSpace-proof subtree moves.
--
-- The tutor keeps a global map, because it opens its own lesson buffer and is
-- useful from anywhere. It sits on `<leader>o?` and not on `<leader>ot`, because
-- in an org buffer the plugin already owns `ot` for "Set tags" (config/mappings
-- .lua sets `set_tags = "<prefix>t"`), and `?` was free globally and in org
-- buffers (checked with maparg in both). Set tags keeps its Emacs alias
-- `<C-c><C-q>` (`:help org-emacs-keys`) plus `:Org set_tags`.
vim.keymap.set("n", "<leader>o?", "<cmd>Org tutor<cr>", { desc = "Tutor" })
--
-- AeroSpace owns alt-h/j/k/l (and every alt-<letter> workspace binding) at the
-- OS level, so org.nvim's Emacs meta aliases never reach Neovim: the plugin
-- binds the subtree moves on <M-k>/<M-j> and <M-Up>/<M-Down>
-- (config/mappings.lua:64-71) and on <leader>oK/<leader>oJ
-- (config/mappings.lua:79-80). The lower-case aliases below give the j/k habit
-- inside the org namespace, where no other program can take them;
-- `:Org move_subtree_down` and `:Org move_subtree_up` are the same actions by
-- name, and `:Org meta_down` / `:Org meta_up` are the context-sensitive ones.
--
-- A FileType autocommand alone misses the first buffer: when Neovim starts with
-- an org file as its argument (`nvim ~/org/tasks.org`) the FileType event fires
-- before this file is loaded, so neither `oj` nor `ok` was mapped (verified:
-- `nvim --headless --` on that file then `maparg("<leader>oj")` came back
-- empty). The check after the autocommand covers exactly that buffer.
local ORG_FTS = { "org", "orgagenda", "orgcolumns", "orgcustomize", "orgformulas", "orglog" }
local function is_org_filetype(ft)
  for _, v in ipairs(ORG_FTS) do
    if v == ft then
      return true
    end
  end
  return false
end
local function map_org_extras(buf)
  vim.keymap.set("n", "<leader>oj", "<cmd>Org move_subtree_down<cr>", { buffer = buf, desc = "Move Subtree Down" })
  vim.keymap.set("n", "<leader>ok", "<cmd>Org move_subtree_up<cr>", { buffer = buf, desc = "Move Subtree Up" })
end
vim.api.nvim_create_autocmd("FileType", {
  pattern = ORG_FTS,
  callback = function(args)
    vim.schedule(function()
      map_org_extras(args.buf)
    end)
  end,
})
if is_org_filetype(vim.bo.filetype) then
  map_org_extras(0)
end

-- markdown-only headings/markdown-plus group
vim.api.nvim_create_autocmd("FileType", {
  pattern = "markdown",
  callback = function(args)
    vim.schedule(function()
      require("which-key").add({
        { "<leader>h", group = "headings", icon = "󰎚", buffer = args.buf },
      })
    end)
  end,
})
