# themes

One palette source, 21 flavours, one command.

`theme` (defined in `zsh/theme.zsh`) switches ghostty, tmux, Neovim, bat, eza,
fzf, yazi, lazygit, gitui, JankyBorders and the powerlevel10k prompt together. `theme help` prints a
usage summary from the shell; this file explains the machinery.

The picker is single-press: `l` light, `d` dark, `b` both-from-one-family,
`q` quit -- no Enter. Flavour lists take a number plus Enter, since a family can
offer more choices than there are single keys.

`l` and `d` set one slot and then offer to set the other. `b` sets both, so it
finishes straight away rather than asking anything further.

```
theme                     interactive picker
theme <flavour>           set the slot matching that flavour's mode
theme preview <flavour>   draw one palette, change nothing
theme list                every flavour, with mode
theme status              current slots, active theme, artefact coverage
theme help                usage
```

Legacy `theme night|storm|day` still works.

## The slot model

There are two independent slots. The active flavour is whichever slot matches
the macOS appearance, so families can be mixed:

```
light slot -> catppuccin-latte
dark  slot -> tokyonight-storm
```

That is why there is no third "mode-agnostic" state: it would have to
contradict these two. "One family for both modes" is picker option 3, which
fills both slots from a single family in one step.

Setting a flavour for the mode you are *not* currently in writes that slot and
stops there. bat, eza and fzf can only carry one active theme, so repainting
them for an inactive mode would be wrong; the change lands when the appearance
flips.

State lives in `${XDG_STATE_HOME:-~/.local/state}/theme/`:

```
light      flavour id for the light slot
dark       flavour id for the dark slot
mode       legacy pin (night|storm|day) or "auto"
resolved   flavour last actually applied (read by borders-reload)
```

## Families

| family | flavours | mode |
|---|---|---|
| TokyoNight | night, storm, moon, day | 3 dark, 1 light |
| Catppuccin | latte, frappe, macchiato, mocha | 1 light, 3 dark |
| Cyberdream | dark, light | 1 each |
| Rosé Pine | main, moon, dawn | 2 dark, 1 light |
| Nord | nord, light | 1 each |
| Gruvbox | dark, light | 1 each |
| Solarized | dark, light | 1 each |
| Everforest | dark, light | 1 each |

## Where the colours come from

`themes/palette/<family>-<flavour>.toml` is the single source of hex truth.
It is **generated**, never hand-edited, by `themes/palettes.py`.

Three kinds of family -- TokyoNight and Catppuccin ship a Ghostty theme written
by the theme's own authors, and those are used; everything else only has
Ghostty's bundled copy, and that is used instead:

- **TokyoNight** -- the author's exact semantic palette, dumped from the pinned
  `tokyonight.nvim` in `nvim/lazy.nvim` via headless Neovim (including `day`,
  which upstream computes through an HSLuv inversion). Ghostty themes come from
  `themes/vendor/ghostty/`, which is folke's own file.

  This matters: Ghostty ships its *own* TokyoNight themes, but they come from
  iTerm2-Color-Schemes, which collapses the bright ANSI slots onto the base
  accents (slot 9 `#f7768e` instead of `#ff899d`). Using them would mute every
  bright colour, so they are deliberately not used.

- **Catppuccin** -- roles come from Catppuccin's own `catppuccin/ghostty` port,
  vendored at `themes/vendor/ghostty/catppuccin_<flavour>`
  (`themes/catppuccin-<flavour>.conf`). Ghostty's bundled `Catppuccin *` themes
  are iTerm2-Color-Schemes conversions too, and they disagree with Catppuccin's
  own port in 8-10 of the 16 ANSI slots. On Latte the black/white greys come out
  effectively swapped -- ANSI 0 lands on `surface1` (the palest thing on screen,
  1.61:1 against the canvas) and ANSI 7 on `subtext1` (the darkest, 5.53:1) --
  which is backwards for anything that reads slot 0 as "black"; Catppuccin's own
  file keeps the standard order. `vendor.sh --verify` diffs them against
  upstream.

  The vendored files write their scalar keys bare (`background = eff1f5`)
  while their `palette = N=` lines carry the `#`. `palettes.py` accepts both
  and normalises, rather than editing the vendored bytes -- which would break
  that `--verify`.

- **Everything else** -- roles derived from the Ghostty bundled theme's 16 ANSI
  slots, since that is the only machine-readable unified source those families
  ship. Ghostty theme files are a byte copy of that same source, so terminal
  and preview cannot disagree. (Gruvbox Light and Rosé Pine Dawn also put a
  light colour in slot 0, but there that *is* what those projects' own terminal
  ports do -- Rosé Pine's kitty port sets `color0 #f2e9e1`, gruvbox-contrib's
  light itermcolors sets `Ansi 0 #faefbb`. Catppuccin is the one case where an
  official port exists and contradicts what Ghostty ships.)

## Shared roles

Every palette carries the same role names, because bat, gitui, yazi, lazygit,
eza and fzf all need more than 16 colours. `derive_roles()` fills them from the
source file's `background`/`foreground`/ANSI slots:

| role | source | why |
|---|---|---|
| `bg`, `fg` | the file's `background`/`foreground` | |
| `bg_dark`, `bg_dark1` | `blend(bg, black, 0.82)` / `0.62` | surfaces *darker* than the canvas (tmux crust/mantle, inactive borders). Blended toward black, not toward slot 8, so the ordering `bg > bg_dark > bg_dark1` survives on light themes |
| `bg_highlight` | `blend(bg, fg, 0.90)` | the highlight surface: selected rows, tmux `@thm_surface_*`, Zotero toolbars. See below |
| `selection` | the file's `selection-background` | |
| `comment` | ANSI 8 | the terminal's "bright black" is a comment grey |
| `fg_gutter` | ANSI 8 | |
| `fg_dark` | ANSI 7 | the soft foreground |
| `terminal_black` | ANSI 0 | |
| `dark3`, `dark5` | `blend(ANSI 8, bg, 0.6)` / `blend(ANSI 8, fg, 0.35)` | muted greys |
| accents | ANSI 1-6 and 9-14 | `red`/`red1`, `green`/`green1`, `blue`…, `magenta`/`magenta2`, `cyan`, `teal`, `yellow`, `orange` |

`bg_highlight` deliberately does **not** come from ANSI 8. Slot 8 is a comment
grey, and only happens to be usable as a surface for families whose author tuned
it that way -- Catppuccin Latte puts `subtext0 #6c6f85` there (4.4:1 against its
canvas) and Solarized Light puts `base03 #002b36` (13.9:1), either of which
reads as a dark block on a light theme, and both were showing up as exactly that
in gitui's selected row and Zotero's toolbar. Pulling the canvas 10% toward the
text instead lands **every** family in the 1.12-1.32:1 band that folke hand-tuned
TokyoNight into (night's `#292e42` over `#1a1b26` is 1.27:1). TokyoNight is
unaffected: its four flavours take the exact values from `TOKYONIGHT_EXACT`.

Note `blend(a, b, w)` in `palettes.py` means *"`w` is how much of `a`
survives"*, so `blend(bg, fg, 0.90)` is 90% canvas + 10% text.

### Surface steps are perceptual, not sRGB blends

`bg_dark` (the tmux mantle, fzf's panel, the side panes) and `bg_dark1` (the
crust) are derived with `shift_lightness()`, not with a blend toward black,
because blending in sRGB is nonlinear in perceived lightness. Pulling 18% toward
black moves OKLCH lightness by 0.023 on TokyoNight Night's `#1a1b26` and by
0.132 on Catppuccin Latte's `#eff1f5`, nearly six times as much, so every light
flavour ended up with a grey panel that no member of its family would use --
Latte's fzf box was `#c4c6c9` against a `#eff1f5` canvas -- while the dark
flavours happened to land close to the right value anyway.

`shift_lightness(h, dL)` converts sRGB to OKLab (Ottosson 2020), moves L by a
fixed amount and converts back. The amounts are calibrated against published
family values rather than guessed: `-0.030` reproduces Catppuccin's own
**mantle** for all four of its flavours (Latte `#e6e9ef`, Frappe `#292c3c`,
Macchiato `#1e2030`, Mocha `#181825`) and `-0.062` their **crust** (`#dce0e8`,
`#232634`, `#181926`, `#11111b`). folke's own TokyoNight step is 0.021-0.031,
so the same numbers hold for the families that publish no reference.

When adding a surface role, check it the same way: generate the value, then
compare it against whatever the family publishes for that surface. One that
matches within a unit or two per channel is right; one that differs by a visible
amount is the sign that an sRGB blend is standing in for a lightness step.

### fzf takes colours only, and paints its panel with the canvas

The flavour's fzf file is read for its `--color=` tokens alone. Its layout flags
(`--layout=reverse`, `--border=none`, `--info=inline-right`, `--ansi`,
`--highlight-line`) are deliberately dropped, because they are folke's opinions
and sourcing them appended a second copy of every flag on top of the settings
written in `.zshrc`, where the later value wins -- so the theme's
`--border=none` was silently replacing the user's `--border`. Those flags are
also absolute in `.zshrc` rather than appended to the inherited
`$FZF_DEFAULT_OPTS`, since that variable is exported and appending to it
stacked another copy in every nested shell.

`bg` and `gutter` are additionally remapped from `bg_dark` to `bg` through
`TOOL_ROLE_OVERRIDES` in `render_tools.py`, so the finder's background is the
terminal canvas rather than a panel a shade darker than it. That is what
upstream does for the families that publish an fzf theme of their own
(Catppuccin's latte is `bg:#EFF1F5`, its mocha `#1E1E2E`), and it is what makes
fzf read as part of the theme instead of as a box of a different colour.
TokyoNight is unaffected: its files are folke's vendored originals, and only
their `--color=` tokens are taken.

## Neovim

Neovim is the one tool here that does not read a generated artifact. It loads a
real colourscheme plugin, so `palettes.py` only records *which* one each flavour
needs, in the `nvim_scheme` field (`NVIM_SCHEMES` in that file holds the map, and
the manifest exposes it as `TN_NVIM`). `nvim/lua/config/theme-palette.lua` reads
the palette TOML for everything else, which is why the config no longer depends
on `tokyonight.colors`.

The consequence to keep in mind when adding a flavour: `nvim_scheme` points at
somebody else's port, so Neovim's exact hexes are that port's, not ours. Where
both exist and agree (TokyoNight, Catppuccin) the values match; where a family
has an independent Neovim port the greys can differ by a few percent —
`rose-pine-dawn` renders `#464261` text in Neovim against our `#575279`,
`nord-light` `#707e9a` against our `#414858`. Reconciling those means feeding our
palette through the plugin's own override hook (`options.palette` for rose-pine,
`on_colors` elsewhere), which is not wired up.

## The TUI (dsh --profile dsh-tui)

DeepSeek Harness's terminal UI is the one program that cannot be pointed at a
file it already reads, so `zsh/theme.zsh` writes two things for it instead, and
`themes/render_tui.py` generates the palettes behind them.

`~/.dsh-tui/theme.json` is read once, at startup. `_tn_set_tui` in
[`zsh/theme.zsh`](../zsh/theme.zsh) writes `{"theme": "dotfiles-light"}` or
`{"theme": "dotfiles-dark"}` from the mode of the active flavour, and falls back
to the built-in `light`/`dark` name when the generated file is not on disk,
because naming a theme that is missing makes the TUI print a warning and re-run
its own auto-detection.

That fallback matters more than it looks. The TUI decides light-or-dark from a
single OSC 11 background query sent at startup with a 400 ms timeout, and every
failure path -- no querier, timeout, or a reply that is not a colour -- lands on
its **DARK** palette. Nothing answers OSC 11 inside Neovim's `:terminal` or under
tmux, so left alone the TUI always paints near-white text (`#E8E6E0`) on whatever
background it has, which on a light terminal is unreadable. It also never
re-detects: there is no appearance watcher in the bundle, and `redetectAutoBase`
only runs when you set the theme to `auto`.

The generated files are the TUI's own custom-theme format, read from
`~/.dsh-tui/themes/<name>.json`:

```json
{ "base": "light", "name": "dotfiles-light", "colors": { "text": "#4c4f69", ... } }
```

`base` must be `light`, `dark` or `dark-ansi` and fills every key that `colors`
does not override; `name` must equal the file stem or the lookup misses; and
every key in `colors` must already exist in the built-in `darkTheme` (82 keys),
because unknown keys are skipped with a warning. `render_tui.py` emits keys only
from that set, and `_`-prefixed fields (`_comment`, `_canvas`,
`_contrast_fixes`) are ignored by the parser and exist for the regenerated diff.

### Why the palette roles are not used raw

The built-in light palette's chrome is too faint on white: its `promptBorder`
is `#ABC2EC` and its `subtle` grey `#A6ADBA`, which is what made the input-box
border look washed out next to a readable body. Our own roles have the opposite
problem in dark mode, because `comment` and `fg_gutter` draw borders elsewhere
in the stack and are deliberately dim there — TokyoNight storm's `fg_gutter` is
`#3b4261`, only 1.48:1 on its own `#24283b`.

So every text-bearing key is passed through `ensure_contrast`, which blends the
colour toward the flavour's own foreground until it clears a target and otherwise
leaves it alone. Blend toward the foreground keeps the hue and moves only the
lightness, unlike substituting an unrelated grey. Targets are 4.5:1 for body
text (`text`, `syntaxVariable`, `subagentDescription`) and 3.5:1 for secondary
and hint text, and the fill keys (`inputBackground`, `toolCardBackground`,
`selectionBg`, `background`, `rate_limit_fill`) are excluded entirely because a
low ratio against the canvas is their job. `_contrast_fixes` records what moved.

## Artefact coverage

Not every tool has an upstream port in every family, and the repo is explicit
about it rather than silently applying half a theme. `theme status` ends with a
`coverage:` line naming anything missing for the active flavour.

Three sources of truth, in order of preference:

1. **Vendored upstream** -- `themes/vendor/`, from two upstreams, both pinned in
   `vendor.sh`: `folke/tokyonight.nvim` at the same commit
   `nvim/lazy-lock.json` pins, and `catppuccin/ghostty` at a commit (that repo
   has no releases). Used where the author ships a file (TokyoNight for
   every tool; cyberdream for bat/eza/fzf/yazi; Catppuccin for the Ghostty
   palette).
2. **Rendered** -- `themes/render_tools.py` for families with no port. It takes
   TokyoNight's file as a *structural template* and remaps every colour onto the
   target palette's equivalent role, falling back to nearest-role in RGB for
   blend tints. Only hex literals change; structure is preserved.
3. **Generated from the palette** -- ghostty (copy), tmux `@thm_*` helpers,
   window borders.

The renderer is validated rather than assumed: `render_tools.py --verify`
renders `storm` from the `night` template and compares against folke's real
storm file.

```
gitui     OK  21 colours match folke's storm
lazygit   OK  11 colours match, 1 upstream literal not palette-derived
bat       OK 132 colours match, 36 upstream literals
yazi      OK  95 colours match, 13 upstream literals
```

"Upstream literals" are colours folke hand-picks per style that exist in no
palette (e.g. lazygit's `#27a1b9` vs `#29a4bd`); a role remap cannot reproduce
them, and they are reported rather than counted as failures.

## Regenerating

Run in order; all three are idempotent and support staleness checks.

```sh
python3 themes/palettes.py       # palettes, manifest, ghostty themes
python3 themes/render_tools.py   # eza/lazygit/gitui/bat/yazi for non-folke families
python3 themes/render_zotero.py  # Zotero stylesheets
python3 themes/render_tui.py     # ~/.dsh-tui/themes/*.json for the Harness TUI
bash    themes/gen.sh            # tmux, borders, vendored-artefact copies
```

`palettes.py`, `render_tools.py`, `render_zotero.py` and `render_tui.py` each
take `--check` and report staleness instead of writing; the TUI one reads the two
slot files, so it needs `theme` to have run at least once.

yazi's theme schema moves independently of folke's extras, so the bodies are
upgraded by `themes/yazi_schema.py` on the way out:

- `filetype.rules` entries: `name` -> `url`, and mime globs gain the `**/` prefix
  (without it they parse but silently match nothing)
- `help.on` -> `help.chord`; `help.run`/`desc`/`footer` dropped
- `confirm.content` -> `confirm.body`
- `mgr.hovered` and `mgr.preview_hovered` dropped

### yazi icons

Yazi's file icons do not come from the flavour: they are baked into its
compiled-in `[icon]` preset (725 entries, Material/brand hexes), so a flavour
that does not override them keeps Material colours.

`themes/gen_yazi_icons.py` recolours that preset into `yazi/theme.toml`, which
overrides the flavour because the user theme always wins. Hue is preserved and
everything else comes from the palette -- a red icon becomes TokyoNight red, a
blue one TokyoNight blue -- so icons stay recognisable by colour family. Near-grey
colours keep their lightness polarity and map to `fg`/`comment` instead of being
tinted.

It emits one block, not 21: `theme.toml` is a single file that switches with
`theme`, exactly like lazygit's `config.yml` and gitui's `theme.ron`. `theme`
regenerates it on every switch, so icons follow the palette even though yazi
itself has no runtime flavour switch.

The preset is vendored at `themes/vendor/yazi/icon-preset.toml`, pinned to the
installed yazi tag (`v26.9.1`) because yazi compiles presets in and there is no
file on disk to read.

Validate against yazi's own schema at any time:

```sh
taplo check --schema https://yazi-rs.github.io/schemas/theme.json \
  yazi/flavors/*/flavor.toml
```

Checks that exit non-zero when out of date (suitable for CI):

```sh
python3 themes/palettes.py --check
python3 themes/render_tools.py --check
bash    themes/gen.sh --check
python3 themes/render_tools.py --verify   # remap fidelity vs folke
```

`gen.sh` also runs `bat cache --build`, because bat caches its theme index and
otherwise cannot see a freshly written `.tmTheme`.

## Adding a flavour

1. Add it to `FAMILIES` in `themes/palettes.py` with its mode and source theme.
2. `python3 themes/palettes.py` -- writes the palette, the manifest and the
   ghostty theme.
3. If upstream ships tool files, drop them into `themes/vendor/`; otherwise
   `render_tools.py` covers it.
4. `bash themes/gen.sh && python3 themes/render_tools.py`.

`zsh/theme.zsh` needs no edit: it reads `themes/generated/manifest.zsh`, which
maps a flavour to each tool's identifier or file path.

## Ghostty's light/dark pair

`theme` writes Ghostty's native pair rather than one theme name:

```
theme = light:tokyonight-day,dark:tokyonight-night
```

Ghostty resolves that pair itself from the desktop appearance, so the terminal
follows macOS with no shell, hook or reload involved -- including before any
shell has started, and while no shell is open at all.

Writing a single name was a real bug: the config kept whichever appearance was
current when `theme` last ran, so switching macOS to light left the terminal
dark until something rewrote the line. A single name is still written when a
legacy `night|storm|day` pin is active, because that is an explicit request to
force one flavour regardless of appearance.

Every shell start re-writes this line (one idempotent `sed`), so a stale config
self-heals without running `theme`.

## Reloading ghostty

After changing the *slots*, `theme` sends **SIGUSR2** to the running Ghostty
process so it re-reads the config. It deliberately does
*not* run `ghostty +reload_config`: on this build that helper traps (SIGTRAP)
as it exits, so macOS shows a "ghostty quit unexpectedly" dialog while the app
is fine -- and because the helper dies, the config is not actually reloaded.
SIGUSR2 is Ghostty's documented reload signal and is delivered to the app that
is already running.

This mattered for more than the terminal: powerlevel10k resolves its colours
through the terminal's ANSI palette, so while ghostty silently failed to
reload, the prompt kept resolving to the *old* palette even though
`~/.p10k.zsh` had been updated correctly.

## Known limits

- yazi, lazygit and gitui read their config only at startup, so an
  already-running instance keeps its old colours until restarted.
- Zotero's stylesheets contain both light and dark halves and select between
  them themselves (`prefers-color-scheme` in `userChrome.css`,
  `data-color-scheme` in `userContent.css`), so the mode needs no help from
  `theme`. What `theme` does do is re-render the colours when the active slots
  are a different family, via `render_zotero.py`. Zotero reads these at
  startup, so reload with *Tools → Developer → Reload `chrome`* or restart.
- `sioyek` is intentionally unthemed.
- `__pycache__` may appear next to `palettes.py` / `render_tools.py`; it is
  ignored by Python's own machinery and need not be committed.

## The prompt (powerlevel10k)

`~/.p10k.zsh` is generated by `p10k configure` and is not versioned here. It
draws with 256-colour *indices*, and 205 of its 227 colour assignments use
indices 0-15 -- which the terminal resolves from the active theme's ANSI
palette, so those already follow `theme` for free.

The remaining assignments use fixed indices 16-255; the terminal renders those
from its immutable extended palette, which is why the prompt kept its old
colours. Most are remapped to a base index.

The **DIR family** needs more than that. The config pairs
`DIR_BACKGROUND=4` (blue) with `DIR_FOREGROUND=254`, a near-white literal
meaning "text on a coloured fill". Mapping 254 to base index 15 is right in the
dark palette (slot 15 = `#c0caf5`) but collapses in the light one, where slot
15 = `#3760bf` is itself a blue -- blue on blue, 1.46:1.

Neither palette can put light text on its own *bright* blue, so the fill and
text are chosen from the palette by measured WCAG contrast, in
`_tn_dir_colours`:

- candidate fills are the scheme's blue family (`blue7 blue0 blue blue1`) plus
  `comment`/`dark3`/`dark5`, because in some schemes the only deep blue is the
  comment colour
- a fill must have HSL hue 200-260 and saturation >= 0.20 (contrast alone drifts
  to TokyoNight Day's teal `blue1` `#188092`, or Rose Pine's pink)
- and must sit 1.5-5.0:1 from the terminal background -- the upper bound is what
  stops a dark scheme's near-white `fg` becoming a white block
- the text is whichever of `fg`/`bg` maximises contrast against the chosen fill

```
tokyonight-day    fill #3760bf (fg)    text #e1e2e7 (bg)   4.52:1
tokyonight-night  fill #394b70 (blue7) text #c0caf5 (fg)   5.39:1
```

Schemes with no blue at all (Gruvbox, Cyberdream) fall back to inverting their
own `fg`/`bg` pair, which is readable but not blue. `zsh/p10k-theme.zsh` remaps each to the nearest base index (nearest by
RGB against TokyoNight night). Base indices are theme-relative, so the same 22
lines work for dark and light alike -- no per-flavour prompt files.

It is sourced from `~/.zshrc` *after* `~/.p10k.zsh`, and `theme` re-applies it.
Numeric non-colour settings that share the `=NN` syntax (`DIR_MAX_LENGTH`,
`BATTERY_LOW_THRESHOLD`, `DISK_USAGE_*_LEVEL`, …) are deliberately excluded.

Re-applying it does **not** call `p10k reload`. p10k hot-reloads
`POWERLEVEL9K_*` options, so setting them is enough; `p10k reload` re-runs p10k's
setup, which calls `gitstatus_stop_p9k_` and `zle -F <fd>`. That is only valid
inside p10k's own initialisation, and from the precmd hook it produced:

```
gitstatus_stop_p9k_:zle:41: No handler installed for fd 15
gitstatus_stop_p9k_:49: failed to close file descriptor 15: bad file descriptor
```

p10k already calls `p10k reload` once at the end of `~/.p10k.zsh`, which is the
supported place for it.
