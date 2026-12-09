# 👻 My Ghostty Configuration

This directory contains my Ghostty configuration.
[Ghostty](https://github.com/ghostty-org/ghostty) is a modern, configurable,
cross-platform terminal emulator that supports GPU acceleration.

The Ghostty application expects user-defined configurations to reside inside the
`~/.config/ghostty/` directory, hence I have a symlink set up to link to my
local dotfiles version (`~/.config/ghostty/` -> `~/dotfiles/ghostty/`).

Themed files live in `themes/`. They are **generated** by `../themes/gen.sh`
(see [../themes/README.md](../themes/README.md)); do not hand-edit them. Ghostty
also ships its own `Catppuccin *` and `TokyoNight *` themes, but those come from
iTerm2-Color-Schemes and disagree with the theme authors' own ports, so we use
our own copies instead (see that README for the details).

## Themes

There are 21 flavours across 8 families. The active one is whichever of the two
slots in `themes/palette/` matches the macOS appearance; the `theme` command
picks the pair and rewrites the `theme` line.

The `theme` line in `config` is **managed by the `theme` command**, which
rewrites it and reloads Ghostty. Two things are worth knowing before editing:

1. It is normally written as a **pair**, e.g.
   `theme = light:catppuccin-latte,dark:tokyonight-storm`. Ghostty resolves that
   itself from the current desktop theme, so a light/dark switch needs no shell
   involvement and cannot desync from the rest of the desktop. A single name is
   written only for an explicitly pinned flavour.
2. It points at our vendored/generated files rather than Ghostty's built-in
   names. The built-ins are iTerm2-Color-Schemes conversions: for TokyoNight
   they do not lighten ANSI slots 9-14, and for Catppuccin Latte they swap the
   black/white greys, either of which would desync the terminal from
   bat/yazi/tmux (all derived from the same source file).

