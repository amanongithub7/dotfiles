# Upgrading to Neovim 0.13 — Plan

Written on **2026-12-21**, when this machine ran Neovim **0.12.5_1** and Homebrew
already offered **0.13.0** as `stable`. Every number and file reference below was
checked on that date; the "Sources" section lists what backs each claim and what
could not be confirmed without running 0.13.

The short version: the upgrade is worth doing, in the order in section 7, and **the
image plugin stays** — Neovim's own image support is still experimental and covers
PNG over the Kitty protocol only, so it does not replace `image.nvim` yet (section 6).

If you only want the commands, read section 7.

---

## 1. Where things stand today

| Component | Version | Pin / path | Note |
| --- | --- | --- | --- |
| Neovim (installed) | 0.12.5_1 | `/opt/homebrew/bin/nvim` | two point releases behind 0.12.7 (2026-12-01) |
| Neovim (Homebrew stable) | 0.13.0 | tag `v0.13.0`, commit `16d7f018`, released 2026-12-09 | bottle `arm64_golden_gate` exists for this macOS |
| LazyVim (vendored) | v16.0.2 | `lazy.nvim/LazyVim`, commit `0fa4a847`, 2026-11-08 | reported 9 commits behind `main`, so it lacks the newest 0.13 fixes |
| image.nvim | commit `365e2ace`, 2026-09-05 | `lazy.nvim/image.nvim` | also the newest commit on `main`; release v1.5.1 (2026-02-21) |
| nvim-treesitter | main branch, commit `19bdfc04`, 2026-11-07 | `lazy.nvim/nvim-treesitter` | README requires Neovim 0.12.0 or later |
| Compiled parsers | 44 | `~/.local/share/nvim/site/parser` | rebuilt by LazyVim's `build` hook via `TS.update` at `VeryLazy` |
| tree-sitter CLI | **absent** | — | nvim-treesitter main needs 0.26.1 or newer to rebuild parsers; the `tree-sitter` formula installed here is the library only, so the CLI comes from the separate `tree-sitter-cli` formula |

## 2. What the upgrade would pull

`brew upgrade -n neovim` plans four changes, not one:

```
luajit       2.1.1788856981 -> 2.1.1795877850
luv          1.52.1-0       -> 1.53.0-1
tree-sitter  0.27.0         -> 0.27.3
neovim       0.12.5_1       -> 0.13.0 (8.7MB)
```

The installed 0.12.5 keg is 33 MB, so keeping a copy of it is cheap.

## 3. What 0.13 changes that this config can feel

| Change in 0.13 | Where it lands here | Action |
| --- | --- | --- |
| `BufModifiedSet` event removed (breaking) | `lazy.nvim/barbecue/lua/barbecue/autocmd.lua:37` registers it whenever `show_modified` is on; `lua/plugins/barbecue.lua` passes `opts = {}` and the default is `false` | Safe today. Enabling `show_modified` later would raise `Invalid 'event'`. Barbecue is unmaintained (last commit 2024-08-20), so decide between a fork and dropping it |
| `%=` and `%<` now apply inside statusline/winbar item groups, and default truncation moved | winbar and statusline; `lua/plugins/barbecue.lua:19` empties `lualine_c`, so lualine has no `%=` | Visual check of the winbar after upgrading; nothing to edit |
| `vim.hl.on_yank()` deprecated in favour of `vim.hl.hl_op()` | `lazy.nvim/LazyVim/lua/lazyvim/config/autocmds.lua:21` already branches on `has("nvim-0.13")` | None — the pinned LazyVim is already prepared |
| `vim.treesitter.get_captures_at_pos()` deprecated | `snacks.nvim/lua/snacks/image/placement.lua`, `todo-comments.nvim/lua/todo-comments/highlight.lua` | Warning only, visible under `:checkhealth vim.deprecated` |
| `nvim_win_set_height/width` deprecated | `aerial.nvim/lua/aerial/render.lua`, `typr/lua/typr/api.lua`, `typr/lua/typr/utils.lua` | Warning only |
| `vim.uri_encode`, `vim.F.if_nil`, `vim.lsp.stop_client`, `vim.lsp.util.stylize_markdown` deprecated | codecompanion, noice, catppuccin, otter and others | Warning only; upstream mains still call them |
| Markdown inline escapes and hard breaks no longer use `@string.escape` | `lua/plugins/markdown.lua`, render-markdown, markdown-preview | Re-check how notes render |
| `<C-W>g<C-]>` no longer splits (neovim issue #43351, open since 2026-12-18) | help and tag jumps | Genuinely broken upstream; if this mapping matters, wait |
| `vim.o`/`vim.opt` expand `~` and environment variables; `nvim_create_autocmd`'s `buffer` key became `buf` | `lua/config/options.lua` sets plain options; `lua/config/autocmds.lua` uses plain string events | None |
| `vim.fs.find()` reports symlinks as `type = "link"` unless `follow = true` | no `vim.fs.find` call in this config | None |

## 4. Plugin compatibility

| Plugin | Pin | 0.13 status |
| --- | --- | --- |
| LazyVim | `0fa4a847` | 0.13 shim present; update to `main` before upgrading |
| nvim-treesitter | `19bdfc04` | supported (README: 0.12.0+); rebuild parsers after the jump |
| mini.nvim | `eab3e692` | CI moved to 0.13.0 as current stable on 2026-12-10 |
| snacks.nvim | `882c996c` | compatible; open issues are 0.13-era bugs, none blocking |
| blink.cmp | `78336bc8` (1.10.2) | open issue #2699 (2026-12-18): wrong text replacement with multicursor insert |
| noice, nui, which-key, barbecue, todo-comments, aerial, molten, typr, image.nvim, yazi, opencode, org.nvim, dsh, dooing, hardtime, vimtex | see `lazy-lock.json` | no 0.13-specific issue found; deprecation warnings only |

## 5. Treesitter: what actually needs work

The parser ABI did **not** change between 0.12.5 and 0.13.0 — both validate language
versions against the same `TREE_SITTER_MIN_COMPATIBLE_LANGUAGE_VERSION` and
`TREE_SITTER_LANGUAGE_VERSION` bounds, so the 44 installed parsers are not invalidated
by the version jump alone. What forces a rebuild is nvim-treesitter's own rule that
every installed parser must be updated when the plugin is upgraded, plus LazyVim's
`build` hook, which runs `TS.update` on startup.

Install `tree-sitter-cli` **before** upgrading. It is absent from `PATH` today, and
without it the rebuild either fails or leaves highlighting quietly broken, which
looks exactly like "0.13 broke everything".

## 6. The image plugin question

`image.nvim` is not replaced by 0.13. Neovim 0.13 does ship a real image API —
`runtime/lua/vim/ui/img.lua`, absent in every 0.12.x tag — but its own doc comment
calls it **experimental** and limits it to **PNG through the Kitty graphics protocol**.
It has no format conversion, no remote download, no markdown awareness and no tmux
envelope, which are the four things this config depends on.

| Capability | Core on 0.13 | `image.nvim` |
| --- | --- | --- |
| Render in buffer | yes, absolute row/col only, no window awareness | yes, inline or below, window-aware |
| SVG, GIF, anything not PNG | no conversion at all | yes, through `magick_cli` |
| Remote HTTP(S) with download and cache | no | yes, `download_remote_images` |
| Markdown cursor-only rendering | no markdown integration | `only_render_image_at_cursor = true` |
| Kitty inside tmux with `allow-passthrough all` | no DCS envelope | yes, from v1.2 |
| Known Ghostty bug | image vanishes after `CTRL-L`/resize (neovim issue #43268, 2026-12-16) | handles it |

So keep `lua/plugins/image.lua` unchanged, keep the ImageMagick font map at
`~/dotfiles/imagemagick/type.xml` (core never rasterises, so every non-PNG path still
shells out to `magick`), and treat `vim.ui.img` as something to adopt later. The only
optional change today is org.nvim's `ui.images.backend = "native"`, which uses core on
0.13 and skips the plugin's one-second capability query.

### Migration recipe for when core matures

1. Enable snacks' own renderer by adding `image = {}` to the snacks opts, since
   `snacks.image` has `needs_setup = true` and is not currently enabled.
2. Delete `lua/plugins/image.lua`, the `3rd/image.nvim` dependency at
   `lua/plugins/python.lua:133`, the `molten_image_provider` at
   `lua/plugins/python.lua:135` and the force-load at `lua/config/autocmds.lua:88-90`.
3. Re-check `:checkhealth`, and keep `magick` on the machine regardless.

## 7. The upgrade, in order

1. **Snapshot state** (about 2 minutes). Confirm `lazy-lock.json` is committed,
   copy `~/.local/state/nvim` and `~/.local/share/nvim/site/parser` aside, and
   record `nvim --version`.
2. **Keep a 0.12.5 binary** (about 1 minute). Homebrew replaces the binary in place,
   so fetch the official tarball:
   `mkdir -p ~/opt && curl -LO https://github.com/neovim/neovim/releases/download/v0.12.5/nvim-macos-arm64.tar.gz && tar xzf nvim-macos-arm64.tar.gz -C ~/opt`.
   Your rollback is then `~/opt/nvim-macos-arm64/bin/nvim`, independent of Homebrew.
3. **Update LazyVim first, still on 0.12.5** (about 2 minutes). `:Lazy update LazyVim`,
   restart, and only then continue. `:Lazy restore` returns every plugin to
   `lazy-lock.json` if this step goes wrong.
4. **Install `tree-sitter-cli`** (about 2 minutes). `brew install tree-sitter-cli`,
   because the parser rebuild in step 6 needs it; the `tree-sitter` package already
   present is the library, and it ships no `tree-sitter` binary.
5. **Upgrade Neovim** (about 1 minute). `brew upgrade neovim`, then confirm
   `nvim --version` reports 0.13.0.
6. **Rebuild parsers** (5 to 15 minutes). `:TSUpdate` inside Neovim.
7. **Health checks** (about 3 minutes). `:checkhealth`, `:checkhealth vim.deprecated`,
   `:checkhealth nvim-treesitter`.
8. **Rollback if needed** (about 1 minute). Run `~/opt/nvim-macos-arm64/bin/nvim`,
   then `:Lazy restore`.

Destructive steps to watch: `:Lazy sync` rewrites `lazy-lock.json`, and `:TSUpdate`
deletes and recompiles every installed parser.

## 8. When to revisit this document

- The upstream `<C-W>g<C-]>` regression (issue #43351) is fixed.
- blink.cmp issue #2699 is fixed, if multicursor editing starts to matter.
- LazyVim `main` gains more 0.13-specific fixes beyond the pinned `0fa4a847`.
- `vim.ui.img` leaves "experimental" and grows conversion, markdown integration or a
  tmux envelope, at which point section 6's migration recipe becomes the plan.
- Barbecue is abandoned or forked, which decides the `BufModifiedSet` question.

## 9. Sources and open questions

Verified locally on 2026-12-21:

- `brew info neovim` and `brew upgrade -n neovim` (versions, bottle, the three
  dependency bumps, the 33 MB keg).
- `git -C lazy.nvim/LazyVim log -1` (v16.0.2, `0fa4a847`, 2026-11-08) and
  `git -C lazy.nvim/image.nvim log -1` (`365e2ace`, 2026-09-05).
- `curl -s -o /dev/null -w '%{http_code}'` against
  `raw.githubusercontent.com/neovim/neovim/v0.13.0/runtime/lua/vim/ui/img.lua`
  (HTTP 200) and the same path on `v0.12.5` (HTTP 404).
- The installed 0.12.5 runtime contains no `lua/vim/image*.lua` and no image help page.

Taken from the investigations and their own sources:

- Release status and breaking changes: `gh api repos/neovim/neovim/releases`,
  `runtime/doc/news.txt` at `v0.13.0`, [release page](https://github.com/neovim/neovim/releases/tag/v0.13.0).
- Core image API: [PR #37914](https://github.com/neovim/neovim/pull/37914) (2026-04-26),
  [PR #39449](https://github.com/neovim/neovim/pull/39449) (2026-04-28),
  [PR #40782](https://github.com/neovim/neovim/pull/40782) (2026-07-17),
  [issue #43268](https://github.com/neovim/neovim/issues/43268) (2026-12-16),
  [org.nvim appearance manual](https://org-nvim.com/manual/org-appearance.html).
- Upstream bugs: [issue #43351](https://github.com/neovim/neovim/issues/43351),
  [blink.cmp issue #2699](https://github.com/saghen/blink.cmp/issues/2699).

Not verified, and worth knowing before you trust this document:

- Nobody executed 0.13 here; the warnings and deprecations are read from source and
  release notes, not observed on this machine.
- Whether `vim.ui.img` actually paints inside Ghostty 1.4.0 with tmux 3.8a and
  `set -gq allow-passthrough all` is untested in either direction.
- Scroll, split, resize and cleanup behaviour of core image support has no user
  reports beyond the Ghostty bug above.
- Reddit and Hacker News upgrade threads returned HTTP 403, so community signal here
  comes only from GitHub issues.
- `brew extract` of a historic 0.12.5 formula revision was not tested; the tarball in
  step 2 is the rollback that was checked.
