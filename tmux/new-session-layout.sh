#!/bin/sh
# Layout for a freshly created tmux session, run from the after-new-session hook
# in tmux.conf.
#
# Why a hook at all: sessionx names a new session's window after the absolute
# path of the shell process, so every session gets one fresh window whose name
# comes from the running process instead (that is the `else` branch below).
#
# `home` -- the session zsh/.zshrc always attaches to -- gets a layout on top of
# that: window 1 is Neovim on the org directory and window 2 a plain shell in
# $HOME. Keying off `home` here rather than in the zshrc keeps the work on the
# creation path; `-A` would rebuild the layout on every attach.
#
# Usage: new-session-layout.sh <session-name> <current-path>
#   HOME_SESSION   which session name gets the org layout (default: home)
#   ORG_DIR        the directory Neovim opens (default: $HOME/org)
set -eu

sess="${1:?session name required}"
path="${2:-$HOME}"
org="${ORG_DIR:-$HOME/org}"
layout_for="${HOME_SESSION:-home}"

if [ "$sess" = "$layout_for" ]; then
  # Window 1 currently holds a shell at the launching directory; respawn it as
  # Neovim on the org directory, then open the spare shell beside it.
  tmux rename-window -t "$sess:1" org
  tmux respawn-window -k -t "$sess:1" -c "$org" "nvim $org"
  tmux new-window -t "$sess" -c "$HOME"
  tmux select-window -t "$sess:1"
else
  tmux new-window -t "$sess" -c "$path" && tmux kill-window -t "$sess:1"
fi
