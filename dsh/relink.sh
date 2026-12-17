#!/usr/bin/env bash
# Version the DeepSeek Harness config from this dotfiles directory.
#
# The tracked copies live under dsh/; the paths the Harness reads are symlinks
# to them. Re-run this after a tool rewrites one of the files: pnpm rewrites
# package.json on install, the desktop settings UI rewrites cordis.patch.yml
# when the model or the default preset changes, and the TUI's /provider wizard
# rewrites the dsh-tui profile patch when a route is added or edited. A rewrite
# can replace the symlink with a regular file.
#
# It also re-applies the dsh-tui kernel-corner patch: that package is vendor
# code, so hiding the Claude and Codex rows from the header is an edit to
# plugin.js rather than a setting, and a `dsh-tui update` reinstalls the package
# and drops it. See dsh/tui/patch-kernel-rows.mjs.
#
#   ./relink.sh          report and repair the links
#   ./relink.sh --adopt  copy a drifted live file back into the repo first
set -euo pipefail

DOT="${DOTFILES:-$HOME/dotfiles}"
PROFILE="$HOME/.dsh/profiles/desktop"
SRC="$DOT/dsh/desktop"
TUI_PROFILE="$HOME/.dsh/profiles/dsh-tui"
TUI_SRC="$DOT/dsh/tui"
ADOPT=0
if [ "${1:-}" = "--adopt" ]; then ADOPT=1; fi

links=(
  "$HOME/.dsh/AGENTS.md:$DOT/dsh/AGENTS.md"
  "$PROFILE/cordis.patch.yml:$SRC/cordis.patch.yml"
  "$PROFILE/cordis.yml:$SRC/cordis.yml"
  "$PROFILE/package.json:$SRC/package.json"
  "$PROFILE/pnpm-workspace.yaml:$SRC/pnpm-workspace.yaml"
  "$TUI_PROFILE/cordis.patch.yml:$TUI_SRC/cordis.patch.yml"
  "$TUI_PROFILE/cordis.yml:$TUI_SRC/cordis.yml"
  "$TUI_PROFILE/package.json:$TUI_SRC/package.json"
  "$TUI_PROFILE/pnpm-workspace.yaml:$TUI_SRC/pnpm-workspace.yaml"
  "$HOME/.dsh/skills:$DOT/agent-config/skills"
)

rc=0
for pair in "${links[@]}"; do
  live="${pair%%:*}"; target="${pair#*:}"
  name="${live#"$HOME"/}"
  if [ ! -e "$target" ]; then
    echo "MISSING SOURCE  $target" >&2; rc=1; continue
  fi
  if [ -L "$live" ] && [ "$(readlink "$live")" = "$target" ]; then
    echo "ok       $name"; continue
  fi
  if [ -e "$live" ] && [ ! -L "$live" ]; then
    echo "DRIFT    $name was replaced by a regular file"
    diff -u "$target" "$live" | sed 's/^/         /' || true
    if [ "$ADOPT" = 1 ]; then
      cp "$live" "$target"; echo "adopted  $name into the repo"
    else
      echo "         re-run with --adopt to copy the live file into the repo, then relink"
      rc=1; continue
    fi
  fi
  tmp="$(dirname "$live")/.relink.$$"
  ln -s "$target" "$tmp"
  mv -f "$tmp" "$live"
  echo "linked   $name -> $target"
done

# The dsh-tui package is vendor code, so hiding the Claude and Codex rows from
# the header kernel corner is an edit to its bundle rather than a setting. A
# `dsh-tui update` reinstalls the package and takes the patch with it, and this
# is where it comes back. Cosmetic, so a failure warns instead of failing a run.
if ! node "$DOT/dsh/tui/patch-kernel-rows.mjs"; then
  echo "NOTE     dsh-tui kernel-row patch not applied (see above)" >&2
fi

exit $rc
