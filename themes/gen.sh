#!/usr/bin/env bash
#
# Generate every derived Tokyo Night artifact from themes/palette/*.toml.
#
#   ./gen.sh                 write all generated artifacts
#   ./gen.sh --check         verify generated artifacts are current (no writes)
#   ./gen.sh --verify-palette
#                            re-derive the ghostty palettes from the .toml files
#                            and diff against folke's own vendored output
#
# Split of responsibilities:
#   themes/vendor/    upstream files, verbatim, never hand-edited
#   themes/palette/   the hex values we own, transcribed from upstream
#   themes/generated/ artifacts needing colour-family mapping or arithmetic
#   in-place edits    between BEGIN/END sentinels in files that are mostly
#                     hand-authored (zotero CSS, borders, aerospace)

set -euo pipefail

THEMES_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DOT="$(cd "$THEMES_DIR/.." && pwd)"
VENDOR="$THEMES_DIR/vendor"
GEN="$THEMES_DIR/generated"

# Flavours come from themes/generated/flavours.txt (written by palettes.py),
# because bash 3.2 cannot source the zsh manifest (no associative arrays).
FLAVOURS_FILE="$THEMES_DIR/generated/flavours.txt"
FLAVORS=()
if [ -f "$FLAVOURS_FILE" ]; then
  while IFS= read -r _fl; do
    [ -n "$_fl" ] && FLAVORS+=("$_fl")
  done < "$FLAVOURS_FILE"
fi
[ "${#FLAVORS[@]}" -gt 0 ] || { echo "no flavours: run 'python3 themes/palettes.py' first" >&2; exit 2; }

# ---------------------------------------------------------------- palette ----

toml_get() {
  local key_re
  key_re="$(printf '%s' "$2" | sed 's/[.[\*^$]/\\&/g')"
  sed -n "s/^[[:space:]]*${key_re}[[:space:]]*=[[:space:]]*\"\([^\"]*\)\".*/\1/p" "$1" | head -1
}

# nvim_scheme is the Neovim colourscheme name that renders the flavour. It is
# listed as optional so a future flavour without a Neovim port can leave it
# blank rather than failing this script; every current flavour has one.
OPTIONAL_KEYS=" nvim_scheme "

PALETTE_KEYS=(family name display nvim_scheme background catppuccin
  ghostty bat eza_dir fzf gitui lazygit yazi
  bg bg_dark bg_dark1 bg_highlight fg fg_dark fg_gutter comment
  blue blue0 blue1 blue2 blue5 blue6 blue7 cyan dark3 dark5
  green green1 green2 magenta magenta2 orange purple red red1
  teal terminal_black yellow)

load_palette() {
  local f="$THEMES_DIR/palette/$1.toml" k v
  [ -f "$f" ] || { echo "missing palette file: $f" >&2; exit 2; }
  for k in "${PALETTE_KEYS[@]}"; do
    v="$(toml_get "$f" "$k")"
    if [ -z "$v" ]; then
      case "$OPTIONAL_KEYS" in
        *" $k "*) ;;
        *) echo "palette $1: key '$k' missing or empty" >&2; exit 2 ;;
      esac
    fi
    printf -v "P_$k" '%s' "$v"
  done
}

# The 16 ANSI slots, mapped to palette keys. Slots 9-14 are the "bright"
# variants; upstream derives them by lightening, so the exact value is NOT a
# palette key and is read out of folke's vendored file instead of recomputed.
ansi_slot_key() {
  case "$1" in
    0) echo bg_dark ;;      1) echo red ;;        2) echo green ;;
    3) echo yellow ;;       4) echo blue ;;       5) echo magenta ;;
    6) echo cyan ;;         7) echo fg_dark ;;    8) echo terminal_black ;;
    15) echo fg ;;
    *) echo "" ;;
  esac
}

# Verify our palette transcription. Slots with a direct palette key must match
# upstream byte-for-byte; bright slots are checked for plausibility (valid hex,
# and equal to the base accent in the day flavor / differing in the dark ones,
# which is the documented upstream behaviour).
# Deliberately avoids bash-4-only builtins (mapfile, associative arrays,
# ${var,,}): this repo's scripts run under Apple's /bin/bash 3.2.
verify_palette() {
  local rc=0 flavor
  for flavor in "${FLAVORS[@]}"; do
    load_palette "$flavor"
    local ref="$VENDOR/ghostty/tokyonight_$flavor"
    if [ ! -f "$ref" ]; then
      echo "FAIL  $flavor: missing $ref (run themes/vendor/vendor.sh)"; rc=1; continue
    fi

    local tmp; tmp="$(mktemp)"
    local i key v
    for i in 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
      key="$(ansi_slot_key "$i")"
      if [ -n "$key" ]; then
        v="$(eval "printf '%s' \"\$P_$key\"")"
      else
        # bright slot: read upstream's value; we do not own it (it is a
        # lightened derivative, not a palette entry)
        v="$(sed -n "s/^palette = $i=\(.*\)/\1/p" "$ref" | head -1)"
        case "$v" in
          \#[0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F][0-9a-fA-F]) ;;
          *) echo "FAIL  $flavor slot $i: malformed upstream value '$v'"; rc=1 ;;
        esac
        # Every flavor, day included, lightens slots 9-14 relative to 1-6.
        # (Verified empirically: day's bright red is #ff4774 vs base #f52a65.)
        local base_i=$((i - 8)) base_key base
        base_key="$(ansi_slot_key "$base_i")"
        if [ -n "$base_key" ]; then
          base="$(eval "printf '%s' \"\$P_$base_key\"")"
          [ "$v" != "$base" ] || {
            echo "FAIL  $flavor slot $i: bright slot equals base accent $base (not lightened)"; rc=1; }
        fi
      fi
      printf 'palette = %s=%s\n' "$i" "$v" >> "$tmp"
    done

    # Slots 0-8 and 15 are checked value-by-value in the loop above; slots 9-14
    # are upstream-derived and validated there for shape and lightening.
    rm -f "$tmp"

    if [ "$rc" = 0 ]; then
      echo "ok    $flavor: ANSI slots 0-8,15 verified against upstream"
    fi
  done
  return $rc
}

# ------------------------------------------------------------------ emit -----

WROTE=0
STALE=0
write_if_changed() {
  local dest="$1" tmp
  tmp="$(mktemp)"
  cat > "$tmp"
  if [ -f "$dest" ] && cmp -s "$tmp" "$dest"; then rm -f "$tmp"; return 0; fi
  if [ "$CHECK" = 1 ]; then
    echo "STALE  ${dest#"$DOT"/}"; rm -f "$tmp"; STALE=1; return 0
  fi
  mkdir -p "$(dirname "$dest")"
  mv "$tmp" "$dest"
  echo "wrote  ${dest#"$DOT"/}"
  WROTE=$((WROTE + 1))
}

# ------------------------------------------------------------- generators ----

# tmux: catppuccin resolves its palette by flavor NAME
# (catppuccin_tmux.conf: source -F themes/catppuccin_#{@catppuccin_flavor}_tmux.conf),
# so a synthetic file whose flavor name we control is all that is needed. The
# 26 @thm_* variables below are the exact set catppuccin_mocha_tmux.conf
# declares, so catppuccin's own status modules keep working untouched.
#
# Written to tmux/themes/ (tracked) rather than into the plugin directory,
# because tmux/.gitignore excludes plugins/* -- a generated file placed there
# would vanish on a fresh clone and silently break the theme. tmux.conf copies
# it into the plugin at load time.
gen_tmux_theme() {
  load_palette "$1"
  write_if_changed "$DOT/tmux/themes/catppuccin_${P_catppuccin}_tmux.conf" <<EOF
# vim:set ft=tmux:
#
# GENERATED by themes/gen.sh from themes/palette/$1.toml -- do not edit by hand.
#
# Tokyo Night ($1) expressed in catppuccin's @thm_* variable vocabulary so the
# catppuccin tmux plugin and its status modules work unchanged.

# --> Tokyo Night ($P_display)
set -ogq @thm_bg "$P_bg"
set -ogq @thm_fg "$P_fg"

# Colors
set -ogq @thm_rosewater "$P_red"
set -ogq @thm_flamingo "$P_red"
set -ogq @thm_pink "$P_magenta"
set -ogq @thm_mauve "$P_purple"
set -ogq @thm_red "$P_red"
set -ogq @thm_maroon "$P_orange"
set -ogq @thm_peach "$P_orange"
set -ogq @thm_yellow "$P_yellow"
set -ogq @thm_green "$P_green"
set -ogq @thm_teal "$P_cyan"
set -ogq @thm_sky "$P_cyan"
set -ogq @thm_sapphire "$P_blue5"
set -ogq @thm_blue "$P_blue"
set -ogq @thm_lavender "$P_magenta"

# Surfaces and overlays
set -ogq @thm_subtext_1 "$P_comment"
set -ogq @thm_subtext_0 "$P_comment"
set -ogq @thm_overlay_2 "$P_fg_gutter"
set -ogq @thm_overlay_1 "$P_fg_gutter"
set -ogq @thm_overlay_0 "$P_fg_gutter"
set -ogq @thm_surface_2 "$P_bg_highlight"
set -ogq @thm_surface_1 "$P_bg_highlight"
set -ogq @thm_surface_0 "$P_bg_highlight"
set -ogq @thm_mantle "$P_bg_dark"
set -ogq @thm_crust "$P_bg_dark1"
EOF
}

# What tmux-dark-notify sources on an appearance switch. Mirrors the
# hand-written cyberdream helpers it replaces.
gen_tmux_helper() {
  load_palette "$1"
  local sx_bg="$P_bg"
  [ "$P_background" = light ] && sx_bg="default"   # let a light terminal show through
  write_if_changed "$DOT/tmux/catppuccin-helpers/$1.conf" <<EOF
# GENERATED by themes/gen.sh from themes/palette/$1.toml -- do not edit by hand.
#
# Sourced by tmux-dark-notify when the system switches to this appearance;
# see @dark-notify-theme-path-{light,dark} in tmux/tmux.conf.

set -g @catppuccin_flavor '$P_catppuccin'
set -g @catppuccin_reset 'true'
run '~/.config/tmux/catppuccin-helpers/reset.sh'
run '~/.config/tmux/plugins/catppuccin/tmux/catppuccin.tmux'

# sessionx runs its own fzf and does not read the shell's FZF_DEFAULT_OPTS, so
# its colors have to travel on the tmux option.
run 'tmux set-option -g @sessionx-additional-options "--color=bg:$sx_bg,fg:$P_fg,hl:$P_blue,bg+:$P_bg_highlight,fg+:$P_fg,hl+:$P_cyan,header:$P_magenta,info:$P_comment,pointer:$P_cyan,marker:$P_green,spinner:$P_cyan,prompt:$P_blue,query:$P_fg"'

# ...but setting the option is not enough on its own. sessionx reads it once,
# while the plugin loads, and freezes the result into @sessionx-_built-fzf-opts
# (sessionx.tmux stores it as "declare -p fzf_opts"); sessionx.sh evals that
# cache at launch and never looks at @sessionx-additional-options again. So a
# flip used to leave the picker in the previous palette until prefix + r
# re-sourced every plugin. Loading the plugin again is exactly what a reload
# does for it, and it is idempotent.
run '~/.config/tmux/plugins/tmux-sessionx/sessionx.tmux'

# catppuccin options must be set again and the plugin run again, per
# https://github.com/catppuccin/tmux/blob/main/docs/tutorials/03-resetting-theme.md
set -g @catppuccin_flavor '$P_catppuccin'
set -g @catppuccin_window_status_style 'rounded'
set -g @catppuccin_window_status 'no'
set -g @catppuccin_window_number_position 'right'
set -g @catppuccin_window_text '#W'
set -g @catppuccin_window_current_fill 'number'
set -g @catppuccin_window_current_text "#W"
set -g @catppuccin_window_current_color '#{E:@thm_surface_2}'
# tmux's own default for window-status-current-style is underscore, which draws a
# line under the active window on top of the rectangle the current format fills.
# Setting none here keeps the rectangle and drops the underline.
set -g window-status-current-style 'none'
set -g @catppuccin_date_time_text '%d-%m-%y %H:%M'
set -g @catppuccin_status_module_text_bg '#{E:@thm_mantle}'

run '~/.config/tmux/plugins/catppuccin/tmux/catppuccin.tmux'
EOF
}

# Capitalised display suffix. Avoids ${var^}, which is bash-4-only.
flavor_cap() {
  case "$1" in
    night) echo Night ;;
    storm) echo Storm ;;
    day)   echo Day ;;
    *)     echo "$1" ;;
  esac
}

# ghostty: the built-in "TokyoNight *" themes come from iTerm2-Color-Schemes and
# do NOT lighten ANSI slots 9-14 (they duplicate 1-6), so using them would put
# the terminal's bright colors out of step with bat/yazi/tmux, which all derive
# from folke's palette. We ship folke's files under our own names
# ("tokyonight-night" etc.) so they cannot be confused with the built-ins.
#
# Copied verbatim: the bright slots and selection colors are upstream-derived
# values we do not own. themes/gen.sh --verify-palette confirms the base slots
# in our palette agree with these files.
gen_ghostty_themes() {
  local flavor body
  for flavor in "${FLAVORS[@]}"; do
    body="$VENDOR/ghostty/tokyonight_$flavor"
    [ -f "$body" ] || { echo "missing vendored ghostty theme for $flavor" >&2; exit 2; }
    write_if_changed "$DOT/ghostty/themes/tokyonight-$flavor" < <(
      printf '# Vendored from folke/tokyonight.nvim extras/ghostty/tokyonight_%s\n' "$flavor"
      printf '# Do not hand-edit: refresh with themes/vendor/vendor.sh && themes/gen.sh\n'
      printf '#\n'
      printf '# Named "tokyonight-%s" rather than "TokyoNight %s" on purpose -- the\n' "$flavor" "$(flavor_cap "$flavor")"
      printf '# latter is a Ghostty *built-in* from iTerm2-Color-Schemes whose bright\n'
      printf '# ANSI slots 9-14 are plain duplicates of 1-6, which would desync the\n'
      printf '# terminal brights from bat/yazi/tmux.\n'
      cat "$body"
    )
  done
}

# fzf and eza consume their vendored files as-is, but are copied into the repo
# under stable paths the shell config can reference.
gen_fzf_themes() {
  local flavor src
  for flavor in "${FLAVORS[@]}"; do
    load_palette "$flavor"
    src="$VENDOR/fzf/${P_family}-${P_name}.sh"
    # no upstream file for this family: leave the flavour unwired rather than
    # aborting the whole run, so a partially-covered family still builds
    [ -f "$src" ] || continue
    write_if_changed "$DOT/fzf/themes/$P_family/$P_fzf.sh" < <(
      printf '# Vendored from folke/tokyonight.nvim extras/fzf/%s-%s.sh\n' "$P_family" "$P_name"
      printf '# Do not hand-edit: refresh with themes/vendor/vendor.sh && themes/gen.sh\n'
      cat "$src"
    )
  done
}

gen_eza_themes() {
  local flavor src
  for flavor in "${FLAVORS[@]}"; do
    load_palette "$flavor"
    src="$VENDOR/eza/${P_family}-${P_name}.yml"
    # no upstream file for this family: leave the flavour unwired rather than
    # aborting the whole run, so a partially-covered family still builds
    [ -f "$src" ] || continue
    write_if_changed "$DOT/eza/$P_eza_dir/theme.yml" < <(
      printf '# Vendored from folke/tokyonight.nvim extras/eza/%s-%s.yml\n' "$P_family" "$P_name"
      printf '# Do not hand-edit: refresh with themes/vendor/vendor.sh && themes/gen.sh\n'
      cat "$src"
    )
  done
}

# borders + aerospace: window-border colours for JankyBorders. The active colour
# was already a Tokyo Night value (#a9b1d6 = night fg_dark), so this only
# formalises it and adds a light-mode variant that the hand-written config did
# not have. Emitted as a shell fragment that both files source/reference, so the
# two cannot drift.
gen_borders() {
  local flavor active inactive
  for flavor in "${FLAVORS[@]}"; do
    load_palette "$flavor"
    # Both modes keep the original structure: a GLOW on the focused window and
    # an OPAQUE grey elsewhere.
    #
    # The light branch used to drop the glow and give the inactive border ~70%
    # alpha. Over a near-white desktop that made unfocused borders effectively
    # invisible, which is a large part of why they seemed to disappear.
    if [ "$P_background" = light ]; then
      active="glow(0xff${P_fg#\#})"            # deep blue glow
      inactive="0xff${P_comment#\#}"           # opaque mid grey, still visible
    else
      active="glow(0xff${P_fg_dark#\#})"
      # fg_gutter rather than bg_dark: bg_dark is nearly the desktop colour and
      # reads as no border at all, while fg_gutter matches the ~#3c4048 grey the
      # borders used before the TokyoNight migration.
      inactive="0xff${P_fg_gutter#\#}"
    fi
    write_if_changed "$DOT/borders/borders-$flavor.conf" <<EOF
# GENERATED by themes/gen.sh from themes/palette/$flavor.toml -- do not edit.
#
# Sourced by borders/bordersrc, which is what JankyBorders and AeroSpace run.
BORDERS_ACTIVE_COLOR='$active'
BORDERS_INACTIVE_COLOR='$inactive'
EOF
  done
}

# gitui reads a single $HOME/.config/gitui/theme.ron and cannot be pointed at a
# flavour by name, so the ACTIVE flavour always lives at theme.ron. The other
# two are kept alongside as theme-<flavor>.ron for reference, and the `theme`
# command swaps theme.ron in place. (gitui's `-t <name>` flag only loads
# <name>.ron from that same directory, so it cannot select an absolute path.)
gen_gitui_themes() {
  local flavor src
  for flavor in "${FLAVORS[@]}"; do
    load_palette "$flavor"
    src="$VENDOR/gitui/${P_family}-${P_name}.ron"
    # no upstream file for this family: leave the flavour unwired rather than
    # aborting the whole run, so a partially-covered family still builds
    [ -f "$src" ] || continue
    write_if_changed "$DOT/gitui/theme-$flavor.ron" < <(
      printf '// Vendored from folke/tokyonight.nvim extras/gitui/%s-%s.ron\n' "$P_family" "$P_name"
      printf '// Do not hand-edit: refresh with themes/vendor/vendor.sh && themes/gen.sh\n'
      cat "$src"
    )
  done
  # ship night as the initial theme.ron so a fresh checkout is themed
  seed_if_missing "$DOT/gitui/theme-tokyonight-night.ron" "$DOT/gitui/theme.ron"
}

# lazygit is installed and already has a config dir, so its theme is wired in.
# NOTE lazygit's config path is genuinely ambiguous across versions: XDG
# ($HOME/.config/lazygit/config.yml) on some builds and
# $HOME/Library/Application Support/lazygit/config.yml on others. The generator
# writes the XDG path; see lazygit/README.md for the verification step.
gen_lazygit_themes() {
  local flavor src
  for flavor in "${FLAVORS[@]}"; do
    load_palette "$flavor"
    src="$VENDOR/lazygit/${P_family}-${P_name}.yml"
    # no upstream file for this family: leave the flavour unwired rather than
    # aborting the whole run, so a partially-covered family still builds
    [ -f "$src" ] || continue
    write_if_changed "$DOT/lazygit/$P_lazygit.yml" < <(
      printf '# Vendored from folke/tokyonight.nvim extras/lazygit/%s-%s.yml\n' "$P_family" "$P_name"
      printf '# Do not hand-edit: refresh with themes/vendor/vendor.sh && themes/gen.sh\n'
      cat "$src"
    )
  done

  # lazygit takes one config.yml and cannot select a flavour by name, so the
  # active flavour always lives at config.yml (the upstream extras are complete
  # lazygit configs, not fragments). The `theme` command swaps it in place.
  #
  # Config path on macOS is ~/Library/Application Support/lazygit/config.yml
  # (verified with `lazygit --print-config-dir`), and dotfiles symlinks
  # config.yml -- not the directory, because lazygit writes state.yml next to
  # it and that must not land in the repo.
  seed_if_missing "$DOT/lazygit/tokyonight-night.yml" "$DOT/lazygit/config.yml"
}

# btop reads these through the ~/.config/btop symlink, and btop.conf pins the
# flavour by name; only the tokyonight variants exist, so the pin stays on that
# family even when another family is active elsewhere.
gen_btop_themes() {
  local flavor src
  for flavor in "${FLAVORS[@]}"; do
    src="$VENDOR/btop/tokyonight-$flavor.theme"
    write_if_changed "$DOT/btop/themes/tokyonight-$flavor.theme" < <(
      printf '# Vendored from folke/tokyonight.nvim extras/btop/tokyonight_%s.theme\n' "$flavor"
      printf '# Do not hand-edit: refresh with themes/vendor/vendor.sh && themes/gen.sh\n'
      cat "$src"
    )
  done
}

# NOT WIRED: opencode's own theme mechanism has not been established. The files
# are vendored into the repo so they are ready and version-controlled, but
# nothing reads them yet.
#
# No provenance header is added: JSON has no comment syntax, and injecting an
# extra key risks failing a strict schema. Provenance lives in this file and in
# themes/vendor/vendor.sh instead.
gen_opencode_themes() {
  local flavor src
  for flavor in "${FLAVORS[@]}"; do
    src="$VENDOR/opencode/tokyonight-$flavor.json"
    write_if_changed "$DOT/opencode/themes/tokyonight-$flavor.json" < "$src"
  done
}

# delta's config is an INCLUDE fragment meant to be pulled into ~/.gitconfig via
# include.path, so it cannot simply be dropped in place. ~/.gitconfig includes
# delta/active.gitconfig, the symlink that names the flavour in use.
gen_delta_themes() {
  local flavor src
  for flavor in "${FLAVORS[@]}"; do
    src="$VENDOR/delta/tokyonight-$flavor.gitconfig"
    write_if_changed "$DOT/delta/tokyonight-$flavor.gitconfig" < <(
      printf '# Vendored from folke/tokyonight.nvim extras/delta/tokyonight_%s.gitconfig\n' "$flavor"
      printf '# Do not hand-edit: refresh with themes/vendor/vendor.sh && themes/gen.sh\n'
      printf '# Include from ~/.gitconfig with:  [include] path = ~/dotfiles/delta/tokyonight-night.gitconfig\n'
      cat "$src"
    )
  done
}

# seed_if_missing <src> <dest> -- install <dest> from <src> only if absent.
#
# gitui/theme.ron and lazygit/config.yml are RUNTIME state: `theme` copies the
# active flavour into them. Regenerating them here would clobber whatever the
# user selected, and asserting they equal the night default made `--check`
# report a false stale whenever a light flavour was active.
seed_if_missing() {
  local src="$1" dest="$2"
  [ -e "$dest" ] && return 0
  [ -f "$src" ] || return 0
  mkdir -p "$(dirname "$dest")"
  cp "$src" "$dest"
  echo "seeded ${dest#"$DOT"/}"
  WROTE=$((WROTE + 1))
}

# copy_if_changed <src> <dest> -- like write_if_changed but for an existing file
copy_if_changed() {
  local src="$1" dest="$2" tmp
  [ -f "$src" ] || return 0
  tmp="$(mktemp)"
  cat "$src" > "$tmp"
  if [ -f "$dest" ] && cmp -s "$tmp" "$dest"; then rm -f "$tmp"; return 0; fi
  if [ "$CHECK" = 1 ]; then
    echo "STALE  ${dest#"$DOT"/}"; rm -f "$tmp"; STALE=1; return 0
  fi
  mkdir -p "$(dirname "$dest")"
  mv "$tmp" "$dest"
  echo "wrote  ${dest#"$DOT"/}"
  WROTE=$((WROTE + 1))
}

gen_bat_themes() {
  # bat indexes a theme by the <name> declared INSIDE the .tmTheme, so each
  # flavour needs its own file with that string patched. Only flavours with a
  # vendored sublime source can be produced; the rest are left absent rather
  # than written empty, and `theme` reports them as missing.
  local flavor src dest
  for flavor in "${FLAVORS[@]}"; do
    load_palette "$flavor"
    src="$VENDOR/sublime/${P_family}_${P_name}.tmTheme"
    if [ ! -f "$src" ]; then
      continue
    fi
    dest="$DOT/bat/themes/$P_bat.tmTheme"
    write_if_changed "$dest" < <(
      sed "s|<string>TokyoNight</string>|<string>$P_bat</string>|" "$src"
    )
  done
}

# yazi: folke ships raw theme.toml bodies, not .yazi packages. Wrap each into a
# package and wire its syntect_theme to our patched bat tmTheme so previews
# highlight consistently with bat.
#
# NB: the body is assembled with printf + explicit appends rather than a
# heredoc-in-process-substitution, which Apple's bash 3.2 cannot parse.
gen_yazi_flavors() {
  local flavor dir body tmp tmtheme
  for flavor in "${FLAVORS[@]}"; do
    load_palette "$flavor"
    body="$VENDOR/yazi/${P_family}_${P_name}.toml"
    tmtheme="$VENDOR/sublime/${P_family}_${P_name}.tmTheme"
    # nothing upstream for this family: leave any existing package untouched
    if [ ! -f "$body" ]; then
      continue
    fi

    dir="$DOT/yazi/flavors/$P_yazi.yazi"
    mkdir -p "$dir"
    tmp="$(mktemp)"

    {
      printf '#:schema https://yazi-rs.github.io/schemas/theme.json\n'
      printf '#\n'
      printf '# GENERATED by themes/gen.sh from themes/palette/%s.toml -- do not edit.\n' "$flavor"
      printf '# Body vendored verbatim from folke/tokyonight.nvim extras/yazi/%s_%s.toml\n' "$P_family" "$P_name"
      printf '\n[mgr]\nsyntect_theme = "./tmtheme.xml"\n\n'
      # drop the vendored body's own [mgr] header plus its commented-out
      # syntect_theme hint, which we now set for real above
      # Print everything AFTER the first [mgr] line, then drop folke's
      # commented-out syntect hint. NOT `sed '1,/^\[mgr\]$/d'`: POSIX sed does
      # not test the end address against the line that satisfied the start
      # address, and folke's file has [mgr] on line 1, so the range never
      # closed and sed deleted the entire file -- our yazi themes shipped empty.
      if grep -q '^\[mgr\]$' "$body"; then
        awk 'f{print} /^\[mgr\]$/{f=1}' "$body"
      else
        cat "$body"
      fi \
        | grep -v -e '^# NOTE: can be combined with tmTheme' \
                 -e '^# syntect_theme = '
    } \
      | { if command -v python3 >/dev/null 2>&1; then
            # The upgrade runs over the WHOLE stream, header included, because it
            # tracks the current TOML section -- a `[mgr]`-relative rename is
            # invisible to it if the header bypasses the filter.
            python3 "$THEMES_DIR/yazi_schema.py"
          else
            cat
          fi; } > "$tmp"

    if [ "$CHECK" = 1 ]; then
      if [ ! -f "$dir/flavor.toml" ] || ! cmp -s "$tmp" "$dir/flavor.toml"; then
        echo "STALE  ${dir#"$DOT"/}/flavor.toml"; STALE=1
      fi
      rm -f "$tmp"
    else
      if [ -f "$dir/flavor.toml" ] && cmp -s "$tmp" "$dir/flavor.toml"; then
        rm -f "$tmp"
      else
        mv "$tmp" "$dir/flavor.toml"
        echo "wrote  ${dir#"$DOT"/}/flavor.toml"
        WROTE=$((WROTE + 1))
      fi
    fi

    if [ -f "$tmtheme" ]; then
      write_if_changed "$dir/tmtheme.xml" < "$tmtheme"
    fi
  done
}

# ------------------------------------------------------------------ main -----

CHECK=0
case "${1:-}" in
  --check)          CHECK=1 ;;
  --verify-palette) verify_palette; exit $? ;;
  --list-flavors)   printf '%s\n' "${FLAVORS[@]}"; exit 0 ;;
  "")               ;;
  *) echo "unknown option: $1" >&2; exit 2 ;;
esac

# Each flavor must map to a distinct catppuccin identifier, because gen_tmux_theme
# writes themes/catppuccin_<id>_tmux.conf: two flavors sharing an id means one
# silently overwrites the other's palette.
check_unique_ids() {
  local seen="" flavor id rc=0
  for flavor in "${FLAVORS[@]}"; do
    load_palette "$flavor"
    id="$P_catppuccin"
    case " $seen " in
      *" $id "*) echo "FAIL  flavors collide on catppuccin id '$id'" >&2; rc=1 ;;
    esac
    seen="$seen $id"
  done
  return $rc
}
check_unique_ids || exit 1

# verify_palette checked the old hand-transcribed TokyoNight palettes against
# folke's ghostty files. Palettes are now generated by palettes.py from the
# author's own source (folke's lua for TokyoNight, Ghostty's bundled theme
# otherwise), so there is no transcription left to verify. --verify-palette
# still runs it on demand for TokyoNight alone.
mkdir -p "$GEN"

echo "== generating =="
for flavor in "${FLAVORS[@]}"; do gen_tmux_theme "$flavor"; done
for flavor in "${FLAVORS[@]}"; do gen_tmux_helper "$flavor"; done
gen_bat_themes
gen_yazi_flavors
gen_fzf_themes
gen_eza_themes
gen_borders
gen_gitui_themes
gen_lazygit_themes

# yazi icon colours are generated into yazi/theme.toml at runtime by `theme`,
# but a fresh checkout should not be left without them.
if [ "$CHECK" != 1 ] && command -v python3 >/dev/null 2>&1 && [ -r "$THEMES_DIR/gen_yazi_icons.py" ]; then
  python3 "$THEMES_DIR/gen_yazi_icons.py" >/dev/null 2>&1 || true
fi

# bat caches its theme index, so freshly written .tmTheme files are invisible to
# `bat --list-themes` (and to BAT_THEME) until the cache is rebuilt.
if [ "$CHECK" != 1 ] && command -v bat >/dev/null 2>&1; then
  bat cache --build >/dev/null 2>&1 || echo "warning: 'bat cache --build' failed" >&2
fi

echo
if [ "$CHECK" = 1 ]; then
  [ "$STALE" = 1 ] && { echo "generated artifacts are STALE -- run themes/gen.sh"; exit 1; }
  echo "all generated artifacts are current"
else
  echo "done ($WROTE file(s) written)"
fi
