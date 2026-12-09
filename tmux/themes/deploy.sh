#!/bin/bash
#
# Deploy the generated palettes into the catppuccin tmux plugin.
#
# Why this exists: catppuccin resolves its palette purely by flavor NAME
# (catppuccin_tmux.conf does `source -F themes/catppuccin_#{@catppuccin_flavor}_tmux.conf`),
# so our synthetic palettes have to sit inside the plugin's themes/ directory.
# They are generated into tmux/themes/ -- which is tracked by git -- rather than
# written there directly, because tmux/.gitignore excludes plugins/* and a fresh
# clone (or a `tpm update` that replaces the plugin) would lose them and
# silently fall back to an unthemed status bar.
#
# Every flavour gets a file, not just the Tokyo Night ones: the helper scripts in
# catppuccin-helpers/ set @catppuccin_flavor to names like `rosepinemain` and
# `nordnord`, and if the matching file is missing the plugin fails its source and
# leaves the PREVIOUS flavour's @thm_* values in place -- the status bar then
# keeps the old colours while everything else changes. That is worse than no
# theme at all because it looks deliberate.
#
# Invoked from tmux/tmux.conf on every config load, which is what makes the
# deployment self-healing.

set -uo pipefail

SRC="${1:-$HOME/.config/tmux/themes}"
DEST="${2:-$HOME/.config/tmux/plugins/catppuccin/tmux/themes}"

[ -d "$SRC" ] || exit 0

# The plugin may not be installed yet (first launch before tpm has run); that is
# not an error worth aborting a tmux start over.
[ -d "$DEST" ] || exit 0

# The four real Catppuccin flavours are the exception: the plugin ships authentic
# palettes for those, and ours are derived from the ghostty port, so copying
# would replace the genuine article with an approximation.
NATIVE="latte frappe macchiato mocha"

deployed=0
for f in "$SRC"/catppuccin_*_tmux.conf; do
  [ -e "$f" ] || continue
  name="$(basename "$f")"

  skip=0
  for native in $NATIVE; do
    [ "$name" = "catppuccin_${native}_tmux.conf" ] && skip=1
  done
  [ "$skip" -eq 1 ] && continue

  cp -f "$f" "$DEST/" && deployed=$((deployed + 1))
done

exit 0
