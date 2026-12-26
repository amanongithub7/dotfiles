-- org.nvim: Emacs Org mode in Neovim. Pure Lua, no dependencies, and it reads
-- and writes standard .org files, so the same file works in Emacs and in any
-- iOS org app later.
--
-- Pinned to releases (`version = "*"`, as markdown.lua and yazi.lua do): the
-- plugin has been public only since 2026-09-24 and ships releases weekly, so
-- tracking `main` would move the config under you between sessions.
return {
  {
    "xheisenbugx/org.nvim",
    main = "org",
    -- `lazy = false` so the keymaps exist before an .org file is ever opened,
    -- the same reason dsh.lua loads at startup.
    lazy = false,
    version = "*",
    -- index.org is regenerated from the tree whenever an org file is written;
    -- see lua/config/org-index.lua for the shape and the event it listens to.
    init = function()
      require("config.org-index").setup()
    end,
    opts = {
      -- `~/org` is a symlink to beorg's iCloud container
      --   ~/Library/Mobile Documents/iCloud~com~appsonthemove~beorg/Documents/org
      -- so this Mac and the iPhone (beorg) edit the same files. The paths stay
      -- spelled `~/org` (glob included) and resolve through the link.
      org_directory = "~/org",
      -- Everything the agenda, the global TODO list and the kanban board read.
      -- This one glob is the "global view across every project" this plugin was
      -- chosen for: drop a <project>/tasks.org anywhere under ~/org and it
      -- shows up in the agenda.
      agenda_files = { "~/org/**/*.org" },
      -- Plumbed into `~/org/.config/`, which every glob skips because it starts
      -- with a dot (`org.utils/fs.lua:464-473`), so it stays out of the agenda,
      -- search and the kanban board while remaining inside org_directory.
      default_notes_file = "~/org/.config/refile.org",
      -- Global TODO keyword set, in Emacs `org-todo-keywords` syntax. A file
      -- that declares its own `#+TODO:`/`#+SEQ_TODO:`/`#+TYP_TODO:` line
      -- overrides this one; every file that does not gets these seven states,
      -- because the parser falls back to this option (lua/org/parser.lua:1087).
      -- `(x)` are the fast-selection keys (`C-c C-t`, <leader>oS); everything
      -- after the `|` is a done state, so the kanban treats DONE and CANCELLED
      -- as done columns. No `!`/`@` flags, so a state change logs nothing yet.
      todo_keywords = { "TODO(t) NEXT(n) FOCUS(f) BLOCKED(b) WAITING(w) | DONE(d) CANCELLED(c)" },
      mappings = {
        -- The plugin prefixes every description with "org: " and appends hints
        -- such as "(count: 4 go to target, 16 last stored, 1 ask date)".
        -- short_desc drops both, but only in which-key popups - `g?` still
        -- shows the full text (org.nvim lua/org/mappings.lua:231-237).
        short_desc = true,
      },
      -- Kanban board of the agenda files: `:Org kanban`, or <leader>oVk.
      -- Five columns rather than the default one-per-keyword, because seven
      -- keyword columns do not fit a 0.94-wide float. A card moved into a
      -- column takes that column's first keyword its file knows (so Doing
      -- sets NEXT, FOCUS needs `choose_keyword` or a manual state change);
      -- `wip` turns the header counter into `count/limit` and colours it when
      -- the column is over. show_done keeps DONE and CANCELLED visible.
      extensions = {
        kanban = {
          columns = {
            "TODO",
            { "NEXT", "FOCUS", name = "Doing", wip = 3 },
            { "BLOCKED", "WAITING", name = "Waiting" },
            "DONE",
            "CANCELLED",
          },
          show_done = true,
          source = "agenda",
          sort = "priority",
        },
      },
      -- `mappings.prefix` stays at its default <leader>o: opencode vacated the
      -- namespace (lua/plugins/opencode.lua sets keymap_prefix = "<leader>ao"),
      -- which is what the <leader>a reorganisation was for. Thus:
      --   <leader>oa   agenda dispatcher (week/day, t all TODOs, m match, s search)
      --   <leader>oc   capture
      --   <leader>og   go to any heading in the agenda files
      --   <leader>oVk  kanban board
    },
  },
}
