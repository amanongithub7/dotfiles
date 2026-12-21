# 📟 NeoVim Configuration

This is my [LazyVim][] configuration for [NeoVim][].

NeoVim, a hyper-customizable [Vim][], has a steep learning curve but offers:

- rapid mouse-free buffer editing
- a rich open-source plugin ecosystem
- a deep understanding of code development utilities such as:
  - tree-sitters
  - linters
  - language server protocols

## 💻 Usage

If you are on MacOS, you may install some necessary dependencies by running `init.sh`:

```bash
chmod +x init.sh
./init.sh
```

Refer to the [LazyVim documentation][] to get started with your setup.

## 🎨 Theming

The colourscheme is not chosen here. It follows the `theme` shell function, which
keeps a light and a dark slot and picks whichever matches the macOS appearance.
`lua/config/theme-palette.lua` reads those slot files and the resulting flavour,
and `lua/plugins/theme.lua` applies it, so `theme catppuccin-latte` in a terminal
is what the next Neovim start renders.

Every family in the picker has a Neovim port, and `themes/palettes.py` maps each
of the 21 flavours to that port's colourscheme name:

| Flavour | Colourscheme |
| --- | --- |
| `tokyonight-night` `-storm` `-moon` `-day` | `tokyonight-night` `-storm` `-moon` `-day` |
| `catppuccin-latte` `-frappe` `-macchiato` `-mocha` | `catppuccin-latte` `-frappe` `-macchiato` `-mocha` |
| `cyberdream-dark` / `cyberdream-light` | `cyberdream` / `cyberdream-light` |
| `rose-pine-main` `-moon` `-dawn` | `rose-pine-main` `-moon` `-dawn` |
| `nord-nord` / `nord-light` | `nord` with `background=dark` / `background=light` |
| `gruvbox-dark` / `gruvbox-light` | `gruvbox` |
| `solarized-dark` / `solarized-light` | `solarized` |
| `everforest-dark` / `everforest-light` | `everforest` |

The last four families have no per-variant colourscheme of their own, so they
read `vim.o.background` instead; `lua/plugins/theme.lua` sets it from the
palette before loading them.

Two files carry the parts that a plugin's own defaults get wrong for a
light-background palette:

- `lua/config/theme-palette.lua` is the only place that reads the state files
  and the palette TOML. Anything else in this config that needs a colour should
  go through it rather than through a colourscheme-specific module.
- `lua/config/theme-highlights.lua` runs on the `ColorScheme` event. It pulls the
  float borders back toward the background when a palette's comment grey is too
  strong, and it re-derives the light-mode `render-markdown` prose greys.

Transparency is asked for in each plugin's own spelling — `transparent = true`,
`transparent_background = true`, `styles.transparency = true`,
`transparent_mode = true`, `g:everforest_transparent_background` — because there
is no shared option. `lazy.nvim`'s plugin directory is excluded from git, so a
fresh checkout needs `:Lazy sync` before the non-Tokyo-Night families will load.

## 🗂️ Directory Structure

The default installation of NeoVim expects its configuration files to live inside
`~/.config/nvim/`, where `~` is the root directory of a user with NeoVim installed.

I use a symlink to re-direct access of `~/.config/nvim/` to my local `dotfiles`
git repository.

```bash
nvim/
├─ lazy.nvim/    # DO NOT TOUCH: this directory is used by LazyVim to store
│                # downloaded plugins (and will be unique to your plugin setup)
├─ lua
│  ├─ config/    # configuration for LazyVim, keybinds, etc.
│  └─ plugins/   # 3rd party plugins and their configurations
├─ guides/       # long-form guides, also readable in Neovim (floating windows)
├─ future-plans/ # dated upgrade and migration plans, one file per subject
├─ lsp/          # language server notes
├─ init.lua      # LazyVim's starting point for the custom configuration
├─ init.sh       # custom script for installing command-line utilities like npm
├─ lazyvim.json
└─ stylua.toml
```

[LazyVim]: https://github.com/folke/lazy.nvim
[LazyVim documentation]: https://lazyvim.github.io/installation
[NeoVim]: https://github.com/neovim/neovim
[Vim]: https://github.com/vim/vim
