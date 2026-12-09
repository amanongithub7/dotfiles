#!/usr/bin/env bash
#
# Vendor the upstream theme artifacts this dotfiles repo consumes.
#
# Two upstreams, each pinned to a SHA:
#
#   tokyonight   folke/tokyonight.nvim, pinned to the SAME commit that
#                nvim/lazy-lock.json already pins, so the terminal-side themes
#                and the Neovim colorscheme can never drift apart silently.
#
#   catppuccin   catppuccin/ghostty, Catppuccin's OWN Ghostty port. Ghostty's
#                bundled "Catppuccin *" themes come from iTerm2-Color-Schemes
#                and disagree with Catppuccin's own port in 8-10 of the 16 ANSI
#                slots -- on Latte the black/white greys are effectively
#                swapped, so ANSI 0 lands on surface1 (invisible on the Latte
#                canvas) while ANSI 7 lands on subtext1. Catppuccin's own file
#                keeps the standard order. Same reasoning as the TokyoNight
#                entry below: prefer the author's file over a conversion.
#
#   ./vendor.sh            download missing files
#   ./vendor.sh --force     re-download everything
#   ./vendor.sh --verify    check local files against upstream (no writes)
#
# Generated artifacts are NOT written here; run ../gen.sh for those.

set -euo pipefail

# Kept in sync with nvim/lazy-lock.json -> tokyonight.nvim.commit
TOKYONIGHT_REPO="folke/tokyonight.nvim"
TOKYONIGHT_SHA="cdc07ac78467a233fd62c493de29a17e0cf2b2b6"

# catppuccin/ghostty has no releases; this is main as of 2026-11-14.
CATPPUCCIN_REPO="catppuccin/ghostty"
CATPPUCCIN_SHA="92b40c1137b647bdc21f999c098d19d3f59a0227"

VENDOR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

base_url() {
  case "$1" in
    tokyonight) echo "https://raw.githubusercontent.com/$TOKYONIGHT_REPO/$TOKYONIGHT_SHA" ;;
    catppuccin) echo "https://raw.githubusercontent.com/$CATPPUCCIN_REPO/$CATPPUCCIN_SHA" ;;
    *) echo "unknown upstream: $1" >&2; exit 2 ;;
  esac
}

MODE="download"
case "${1:-}" in
  --force)  MODE="force" ;;
  --verify) MODE="verify" ;;
  "")       ;;
  *) echo "unknown option: $1" >&2; exit 2 ;;
esac

# <upstream> <local relative path> <upstream path under that repo root>
FILES=(
  # ghostty terminal palettes. We vendor the authors' copies rather than
  # relying on ghostty's built-ins, which are iTerm2-Color-Schemes
  # conversions: for TokyoNight their bright ANSI slots 9-14 are plain
  # duplicates of 1-6 (folke's lighten them), and for Catppuccin the grey
  # slots disagree with Catppuccin's own port. Mixing sources would desync the
  # terminal's colours from bat/yazi/tmux, which all derive from these files.
  "tokyonight" "ghostty/tokyonight_night:extras/ghostty/tokyonight_night"
  "tokyonight" "ghostty/tokyonight_storm:extras/ghostty/tokyonight_storm"
  "tokyonight" "ghostty/tokyonight_moon:extras/ghostty/tokyonight_moon"
  "tokyonight" "ghostty/tokyonight_day:extras/ghostty/tokyonight_day"
  "catppuccin" "ghostty/catppuccin_latte:themes/catppuccin-latte.conf"
  "catppuccin" "ghostty/catppuccin_frappe:themes/catppuccin-frappe.conf"
  "catppuccin" "ghostty/catppuccin_macchiato:themes/catppuccin-macchiato.conf"
  "catppuccin" "ghostty/catppuccin_mocha:themes/catppuccin-mocha.conf"
  # eza, fzf, gitui, btop, lazygit, opencode, delta: consumed as-is.
  "tokyonight" "eza/tokyonight-night.yml:extras/eza/tokyonight_night.yml"
  "tokyonight" "eza/tokyonight-storm.yml:extras/eza/tokyonight_storm.yml"
  "tokyonight" "eza/tokyonight-day.yml:extras/eza/tokyonight_day.yml"
  "tokyonight" "fzf/tokyonight-night.sh:extras/fzf/tokyonight_night.sh"
  "tokyonight" "fzf/tokyonight-storm.sh:extras/fzf/tokyonight_storm.sh"
  "tokyonight" "fzf/tokyonight-day.sh:extras/fzf/tokyonight_day.sh"
  "tokyonight" "gitui/tokyonight-night.ron:extras/gitui/tokyonight_night.ron"
  "tokyonight" "gitui/tokyonight-storm.ron:extras/gitui/tokyonight_storm.ron"
  "tokyonight" "gitui/tokyonight-day.ron:extras/gitui/tokyonight_day.ron"
  "tokyonight" "btop/tokyonight-night.theme:extras/btop/tokyonight_night.theme"
  "tokyonight" "btop/tokyonight-storm.theme:extras/btop/tokyonight_storm.theme"
  "tokyonight" "btop/tokyonight-day.theme:extras/btop/tokyonight_day.theme"
  "tokyonight" "lazygit/tokyonight-night.yml:extras/lazygit/tokyonight_night.yml"
  "tokyonight" "lazygit/tokyonight-storm.yml:extras/lazygit/tokyonight_storm.yml"
  "tokyonight" "lazygit/tokyonight-day.yml:extras/lazygit/tokyonight_day.yml"
  "tokyonight" "opencode/tokyonight-night.json:extras/opencode/tokyonight_night.json"
  "tokyonight" "opencode/tokyonight-storm.json:extras/opencode/tokyonight_storm.json"
  "tokyonight" "opencode/tokyonight-day.json:extras/opencode/tokyonight_day.json"
  "tokyonight" "delta/tokyonight-night.gitconfig:extras/delta/tokyonight_night.gitconfig"
  "tokyonight" "delta/tokyonight-storm.gitconfig:extras/delta/tokyonight_storm.gitconfig"
  "tokyonight" "delta/tokyonight-day.gitconfig:extras/delta/tokyonight_day.gitconfig"
  # yazi flavor bodies (raw theme.toml contents, wrapped into .yazi packages
  # by ../gen.sh) and the sublime TextMate themes bat consumes.
  "tokyonight" "yazi/tokyonight_night.toml:extras/yazi/tokyonight_night.toml"
  "tokyonight" "yazi/tokyonight_storm.toml:extras/yazi/tokyonight_storm.toml"
  "tokyonight" "yazi/tokyonight_day.toml:extras/yazi/tokyonight_day.toml"
  "tokyonight" "sublime/tokyonight_night.tmTheme:extras/sublime/tokyonight_night.tmTheme"
  "tokyonight" "sublime/tokyonight_storm.tmTheme:extras/sublime/tokyonight_storm.tmTheme"
  "tokyonight" "sublime/tokyonight_day.tmTheme:extras/sublime/tokyonight_day.tmTheme"
)

fail=0
i=0
while [ "$i" -lt "${#FILES[@]}" ]; do
  upstream="${FILES[$i]}"
  entry="${FILES[$((i + 1))]}"
  i=$((i + 2))

  dest="$VENDOR/${entry%%:*}"
  src="${entry##*:}"
  url="$(base_url "$upstream")/$src"
  pin="$TOKYONIGHT_SHA"; [ "$upstream" = catppuccin ] && pin="$CATPPUCCIN_SHA"

  case "$MODE" in
    verify)
      if [ ! -f "$dest" ]; then
        echo "MISSING  $dest"; fail=1; continue
      fi
      if diff -q <(curl -fsSL "$url") "$dest" >/dev/null 2>&1; then
        echo "ok       ${entry%%:*}"
      else
        echo "DRIFT    ${entry%%:*} (differs from $upstream@${pin:0:7})"; fail=1
      fi
      ;;
    download)
      if [ -f "$dest" ]; then
        echo "skip     ${entry%%:*} (exists)"
        continue
      fi
      mkdir -p "$(dirname "$dest")"
      curl -fsSL "$url" -o "$dest"
      echo "fetched  ${entry%%:*}"
      ;;
    force)
      mkdir -p "$(dirname "$dest")"
      curl -fsSL "$url" -o "$dest"
      echo "fetched  ${entry%%:*}"
      ;;
  esac
done

echo
if [ "$MODE" = verify ]; then
  if [ "$fail" = 0 ]; then
    echo "all vendored files match upstream"
    echo "  $TOKYONIGHT_REPO @ $TOKYONIGHT_SHA"
    echo "  $CATPPUCCIN_REPO @ $CATPPUCCIN_SHA"
  fi
fi
exit "$fail"
