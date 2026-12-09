#!/bin/bash
#
# Point a freshly started tmux server at the flavour `theme` has resolved.
#
# Why this exists: tmux.conf is evaluated once, when the server boots, and a
# server outlives every shell that talks to it. The config used to decide the
# flavour itself, from the macOS appearance, which meant a new server ignored
# the light/dark slots entirely -- it could come up in Tokyo Night Day while the
# light slot said Catppuccin Latte, and nothing short of running `theme` again
# would correct it. Reading the state here, rather than in the config, is the
# fix.
#
# Invoked from tmux/tmux.conf on every config load, and from `theme` in
# zsh/theme.zsh, so there is exactly one place that decides which flavour tmux
# wears.

set -uo pipefail

STATE="${XDG_STATE_HOME:-$HOME/.local/state}/theme"
HELPERS="${1:-$HOME/.config/tmux/catppuccin-helpers}"

# Without this the plugin keeps the previous flavour's @thm_* values when it is
# asked to change. See catppuccin/tmux's "resetting theme" documentation.
tmux set-option -g @catppuccin_reset 'true' 2>/dev/null

light="$(cat "$STATE/light" 2>/dev/null)"
dark="$(cat "$STATE/dark" 2>/dev/null)"

# tmux-dark-notify only understands the system appearance toggle, so it always
# needs the pair, never the single resolved flavour. Absolute paths, because the
# plugin passes these straight to tmux without expanding a leading tilde.
if [ -n "$light" ] && [ -r "$HELPERS/$light.conf" ]; then
  tmux set-option -g @dark-notify-theme-path-light "$HELPERS/$light.conf" 2>/dev/null
fi
if [ -n "$dark" ] && [ -r "$HELPERS/$dark.conf" ]; then
  tmux set-option -g @dark-notify-theme-path-dark "$HELPERS/$dark.conf" 2>/dev/null
fi

# The active flavour is whichever slot the appearance selects; `theme` records
# that answer in `resolved`. Falling back to the appearance ourselves covers a
# fresh machine, and a server started before the first `theme` run.
flavour="$(cat "$STATE/resolved" 2>/dev/null)"
if [ ! -r "$HELPERS/${flavour:-none}.conf" ]; then
  if [ "$(defaults read -g AppleInterfaceStyle 2>/dev/null)" = "Dark" ]; then
    flavour="${dark:-tokyonight-night}"
  else
    flavour="${light:-tokyonight-day}"
  fi
fi

# The helper sets @catppuccin_flavor, re-runs the plugin, and carries the
# sessionx colours on a tmux option because sessionx runs its own fzf.
if [ -r "$HELPERS/$flavour.conf" ]; then
  tmux source-file "$HELPERS/$flavour.conf"
fi

exit 0
