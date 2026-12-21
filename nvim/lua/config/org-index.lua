-- index.org for the org tree: one heading per directory and per .org file under
-- `org_root`, with each file's level-1 headings listed under it. The nesting is
-- exactly directory -> directory -> file -> that file's main headings, so the
-- deepest entry is a heading that lives inside an org file.
--
-- Wired from lua/plugins/org.lua (`init`). Regeneration is driven by the
-- `User OrgFileWritten` event, which org.nvim fires for `:w` *and* for its own
-- saves (those run with `:noautocmd`, so a plain BufWritePost misses them),
-- with a BufWritePost fallback for org files written while org.nvim is not
-- loaded. Both feed one coalesced request, and the file is rewritten only when
-- the content changed, so saving inside the tree does not churn iCloud.

local M = {}

---@class OrgIndexOpts
---@field root? string                Directory to index.
---@field index? string               Output file; defaults to `<root>/.config/index.org`.
---@field ignore? string[]            Basenames never listed and never read.
---@field skip_empty_dirs? boolean    Leave out directories with nothing under them.
---@field refresh_buffer? boolean     Reload an unmodified index.org buffer after a write.
---@field debounce_ms? integer        Coalescing window for the write events.

local defaults = {
  root = vim.fn.expand("~/org"),
  index = nil,
  -- The index itself, and beorg's auto-generated settings snapshot, which is
  -- not a note and would otherwise show up as a file with one heading.
  ignore = { "index.org", "beorg-customize-init.org" },
  skip_empty_dirs = false,
  refresh_buffer = true,
  debounce_ms = 60,
}

---@param o? table
---@return OrgIndexOpts
local function resolve(o)
  local t = vim.tbl_deep_extend("force", {}, defaults, o or {})
  -- Written into `.config/` so the generated file is invisible to the agenda
  -- globs (`**` skips dot directories; org.utils/fs.lua:464-473) and cannot
  -- list itself.
  t.index = t.index or (t.root .. "/.config/index.org")
  return t
end

---@param o OrgIndexOpts
---@param name string
---@return boolean
local function is_ignored(o, name)
  return vim.tbl_contains(o.ignore, name)
end

--- The text a `file:x.org::*Heading` search has to match: no trailing tags, no
--- TODO keyword, no priority cookie in the position Emacs puts it. It is also
--- what the index displays, after `link_text` reduces the markup. A title that
--- still contains brackets or a pipe (link markup, or a `[#A]` the parser keeps
--- because it is not where Emacs wants it) cannot be matched, so callers list
--- it without a link instead of as a link that lands nowhere.
---@param raw string
---@param words table<string, boolean> TODO keywords to drop (per file, when it declares its own)
---@return string
local function clean_text(raw, words)
  local t = raw
  t = t:gsub("%s+:[%w_@#%%:]+:%s*$", "") -- trailing tags
  -- Lua patterns have no alternation, so the keyword is matched as a word and
  -- then looked up. `%u` alone would eat acronyms such as "NASA data pipeline".
  local word, rest = t:match("^([A-Z][A-Z0-9_%-]*)%s+(.*)$")
  if word and words[word] then
    t = rest
  end
  -- The cookie follows the keyword in Org (`* NEXT [#A] Title`), so this strip
  -- has to run after the keyword is gone.
  t = t:gsub("^%[#%a%]%s*", "")
  return vim.trim((t:gsub("%s+", " ")))
end

--- The TODO keywords in effect for one file: its own `#+TODO:`/`#+SEQ_TODO:`
--- line when it has one, else the common defaults.
---@param lines string[]
---@return table<string, boolean>
local function todo_words(lines)
  local words = { TODO = true, DONE = true, NEXT = true, WAITING = true }
  for _, line in ipairs(lines) do
    local value = line:match("^%s*#%+[A-Z_]*TODO:%s*(.+)$")
    if value then
      for token in value:gmatch("[^%s|]+") do
        local word = token:gsub("%(.*$", ""):gsub("[!@].*$", "")
        if word ~= "" then
          words[word] = true
        end
      end
    end
  end
  return words
end

--- Level-1 headings of one file. `text` is the cleaned title, which is what a
--- `file:x.org::*Heading` search has to match and what the index displays after
--- `link_text` reduces markup; `raw` is the whole headline line, used only to
--- reject titles a search cannot resolve. Headings inside
--- `#+begin_…`/`#+end_…` blocks are skipped.
---@param path string
---@return { raw: string, text: string }[]
local function read_headings(path)
  local ok, lines = pcall(vim.fn.readfile, path)
  if not ok or type(lines) ~= "table" then
    return {}
  end
  local out, in_block = {}, false
  local words = todo_words(lines)
  for _, line in ipairs(lines) do
    if line:match("^%s*#%+begin_") then
      in_block = true
    elseif line:match("^%s*#%+end_") then
      in_block = false
    elseif not in_block then
      local raw = line:match("^%*%s+(.+)$")
      if raw then
        raw = vim.trim(raw)
        local text = clean_text(raw, words)
        if text ~= "" then
          out[#out + 1] = { raw = raw, text = text }
        end
      end
    end
  end
  return out
end

--- Walk the tree, collecting directories and .org files. Symlinked directories
--- are followed once, tracked by their real path, so a link back up the tree
--- cannot make this loop.
---@param dir string
---@param node table
---@param o OrgIndexOpts
---@param seen table<string, boolean>
local function scan(dir, node, o, seen)
  local real = vim.uv.fs_realpath(dir) or dir
  if seen[real] then
    return
  end
  seen[real] = true
  local fd = vim.uv.fs_scandir(dir)
  if not fd then
    return
  end
  local entries = {}
  while true do
    local name, typ = vim.uv.fs_scandir_next(fd)
    if not name then
      break
    end
    -- Hidden entries are skipped for the same reason org's globs skip them
    -- (`**` does not enter dot directories; org/utils/fs.lua:464-473): `.config/`
    -- holds the plumbing, so indexing it would list files the agenda cannot see.
    if not is_ignored(o, name) and name:byte(1) ~= 46 then
      entries[#entries + 1] = { name = name, typ = typ }
    end
  end
  table.sort(entries, function(a, b)
    return a.name < b.name
  end)
  for _, entry in ipairs(entries) do
    local path = dir .. "/" .. entry.name
    local is_dir = entry.typ == "directory" or (entry.typ == "link" and vim.fn.isdirectory(path) == 1)
    if is_dir then
      node.dirs[entry.name] = node.dirs[entry.name] or { dirs = {}, files = {} }
      scan(path, node.dirs[entry.name], o, seen)
    elseif entry.name:match("%.org$") then
      node.files[entry.name] = { rel = path:sub(#o.root + 2), headings = read_headings(path) }
    end
  end
end

--- A `file:` link target, with the characters org would misread encoded.
---@param rel string
---@return string
local function link_target(rel)
  return "file:" .. rel:gsub("%%", "%%25"):gsub(" ", "%%20")
end

--- Display form of a heading or file name: link markup reduced to its
--- description, then any remaining brackets dropped, so nothing inside it can
--- break the link that contains it.
---@param s string
---@return string
local function link_text(s)
  local t = s:gsub("%[%[.-%]%[([^%]]*)%]%]", "%1") -- [[target][desc]] -> desc
  t = t:gsub("%[%[([^%]]*)%]%]", "%1") -- [[target]] -> target
  return (t:gsub("[%[%]]", ""))
end

---@param node table
---@param level integer
---@param o OrgIndexOpts
---@param lines string[]
local function render(node, level, o, lines)
  local dirs = vim.tbl_keys(node.dirs)
  table.sort(dirs)
  for _, name in ipairs(dirs) do
    local child = node.dirs[name]
    local empty = vim.tbl_isempty(child.dirs) and vim.tbl_isempty(child.files)
    if not (empty and o.skip_empty_dirs) then
      lines[#lines + 1] = string.rep("*", level) .. " " .. name .. "/"
      render(child, level + 1, o, lines)
    end
  end
  local files = vim.tbl_keys(node.files)
  table.sort(files)
  for _, name in ipairs(files) do
    local file = node.files[name]
    local target = link_target(file.rel)
    lines[#lines + 1] = string.rep("*", level)
      .. " [["
      .. target
      .. "]["
      .. link_text(name:gsub("%.org$", ""))
      .. "]]"
    for _, h in ipairs(file.headings) do
      local stars = string.rep("*", level + 1)
      -- The `::*` search matches the parsed headline title, which is `h.text`.
      -- A title that still holds brackets or a pipe (link markup, or a priority
      -- cookie the parser keeps because it is not where Emacs wants it) cannot
      -- be matched, so it is listed without a link rather than as one that lands
      -- nowhere.
      if h.text:find("[%[%]|]") then
        lines[#lines + 1] = stars .. " " .. link_text(h.text)
      else
        lines[#lines + 1] = stars .. " [[" .. target .. "::*" .. h.text .. "][" .. link_text(h.text) .. "]]"
      end
    end
  end
end

--- The index as a list of lines, without touching the disk.
---@param opts? table
---@return string[]? lines, OrgIndexOpts o
function M.generate(opts)
  local o = resolve(opts)
  if vim.fn.isdirectory(o.root) == 0 then
    return nil, o
  end
  local tree = { dirs = {}, files = {} }
  scan(o.root, tree, o, {})
  local lines = {
    "#+TITLE: Index",
    -- Opens with only the top-level entries visible (Emacs' overview); the
    -- plugin's own default, `startup_folded = "showeverything"`, would expand
    -- every file's headings instead. `S-TAB` cycles overview -> contents -> all.
    "#+STARTUP: overview",
    "# Generated by config/org-index.lua; edits are overwritten on the next save.",
    "",
  }
  render(tree, 1, o, lines)
  return lines, o
end

--- Write the index when its content changed. Returns whether it wrote.
---@param opts? table
---@return boolean wrote, string index
function M.write(opts)
  local lines, o = M.generate(opts)
  if not lines then
    return false, o.index
  end
  local existing = vim.fn.filereadable(o.index) == 1 and vim.fn.readfile(o.index) or nil
  if existing and table.concat(existing, "\n") == table.concat(lines, "\n") then
    return false, o.index
  end
  vim.fn.mkdir(vim.fn.fnamemodify(o.index, ":h"), "p")
  vim.fn.writefile(lines, o.index)
  if o.refresh_buffer then
    local buf = vim.fn.bufnr(o.index)
    if buf ~= -1 and vim.api.nvim_buf_is_loaded(buf) and not vim.bo[buf].modified then
      vim.api.nvim_buf_call(buf, function()
        vim.cmd("silent! edit!")
      end)
    end
  end
  return true, o.index
end

--- Register the write events. Idempotent: the augroup is cleared first.
---@param opts? table
---@return OrgIndexOpts
function M.setup(opts)
  local o = resolve(opts)
  local group = vim.api.nvim_create_augroup("OrgIndex", { clear = true })
  local pending = false
  local function request()
    if pending then
      return
    end
    pending = true
    vim.defer_fn(function()
      pending = false
      local wrote, index = M.write(o)
      if wrote and vim.g.org_index_verbose then
        vim.notify("index.org updated: " .. index, vim.log.levels.INFO)
      end
    end, o.debounce_ms)
  end

  -- org.nvim fires this for `:w` and for its own noautocmd saves.
  vim.api.nvim_create_autocmd("User", {
    group = group,
    pattern = "OrgFileWritten",
    callback = request,
  })
  -- Fallback for an org buffer written while org.nvim is not loaded.
  vim.api.nvim_create_autocmd("BufWritePost", {
    group = group,
    pattern = "*.org",
    callback = function(args)
      if vim.fn.fnamemodify(args.file, ":p") ~= o.index then
        request()
      end
    end,
  })
  return o
end

return M
