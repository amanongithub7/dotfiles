# ⚙️ Dotfiles

This repository houses my configurations for:
- Z shell (with `fzf-tab` config, themes for `bat`, `eza` and `fzf`, etc.)
- ghostty (terminal emulator)
- Neovim (code editor)
- eza (`ls` with extra capabilities)
- fzf (for themes)
- tmux (a terminal multiplexer)
- yazi (terminal file manager)
- Zotero (research reference manager)
- ImageMagick (font map, so SVG figures in markdown notes render)

Refer to the READMEs within the relevant subdirectory for details.

## Theming

The whole stack runs **Tokyo Night** in four modes — `night`, `storm`, `day` and
`auto` (follow the macOS appearance) — switched with one command:

```sh
theme storm    # for example
```

Palette values live in one place (`themes/palette/*.toml`) and every derived
theme file is generated from them. See **[themes/README.md](themes/README.md)**
for the architecture, the full list of consumers, what updates live versus what
needs a restart, and how to add a flavour.

Neovim, tmux, ghostty, bat, eza, fzf, yazi, JankyBorders, lazygit, gitui and
Zotero are all wired up. btop, delta and opencode have vendored themes ready but
are not wired to anything yet.
