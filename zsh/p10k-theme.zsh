# powerlevel10k colour overrides -- makes the prompt follow the active theme.
#
# HOW THIS WORKS. ~/.p10k.zsh draws almost everything with 256-colour INDICES.
# Indices 0-15 are resolved by the terminal from the active theme's ANSI
# palette, so most of its colour assignments already follow `theme` for free.
# The ones handled below use fixed indices 16-255, which the terminal renders
# from its immutable extended palette -- those never change, which is why the
# prompt kept its old colours.
#
# This file is a script rather than a list of assignments because the DIR
# family needs to consult the active palette and the current appearance.
#
# Sourced from ~/.zshrc AFTER ~/.p10k.zsh (and after theme.zsh, whose helpers it
# uses), and re-applied by `theme` on every switch.
#
# Numeric NON-colour settings were deliberately left alone: DIR_MAX_LENGTH,
# DIR_MIN_COMMAND_COLUMNS[_PCT], DISK_USAGE_*_LEVEL, BATTERY_LOW_THRESHOLD and
# GCLOUD_REFRESH_PROJECT_NAME_SECONDS all use the same `=NN` syntax but are not
# colours.

# --- colour maths -----------------------------------------------------------
# WCAG relative luminance / contrast, so the DIR segment's fill and text can be
# chosen by measurement instead of by a role name that means different things
# in different palettes.

# sRGB channel (0-255) -> linear light (0-1), in REPLY
_tn_srgb() {
  local -F c=$(( $1 / 255.0 ))
  if (( c <= 0.03928 )); then
    REPLY=$(( c / 12.92 ))
  else
    local -F p=$(( (c + 0.055) / 1.055 ))
    REPLY=$(( p ** 2.4 ))
  fi
}

# relative luminance of #rrggbb, in REPLY
_tn_lum() {
  local h="${1#\#}" r g b
  _tn_srgb $(( 16#${h[1,2]} )); r=$REPLY
  _tn_srgb $(( 16#${h[3,4]} )); g=$REPLY
  _tn_srgb $(( 16#${h[5,6]} )); b=$REPLY
  REPLY=$(( 0.2126 * r + 0.7152 * g + 0.0722 * b ))
}

# WCAG contrast ratio between two #rrggbb colours, in REPLY
_tn_contrast() {
  local -F la lb hi lo
  _tn_lum "$1"; la=$REPLY
  _tn_lum "$2"; lb=$REPLY
  if (( la > lb )); then hi=$la; lo=$lb; else hi=$lb; lo=$la; fi
  REPLY=$(( (hi + 0.05) / (lo + 0.05) ))
}

# HSL hue of #rrggbb in degrees (0-360), in REPLY; also sets _TN_SAT (0-1).
#
# The max/min channel is decided on the INTEGER values, not the normalised
# floats: comparing floats with == fails on precision (0.92 != 0.92), which sent
# warm colours down the blue branch and let a cream #ebdbb2 report hue 257.
_tn_hue() {
  local h="${1#\#}"
  local -i ri=$(( 16#${h[1,2]} )) gi=$(( 16#${h[3,4]} )) bi=$(( 16#${h[5,6]} ))
  local -F r=$(( ri / 255.0 )) g=$(( gi / 255.0 )) b=$(( bi / 255.0 ))

  local -i mx=$ri mn=$ri which=1
  (( gi > mx )) && { mx=$gi; which=2 }
  (( bi > mx )) && { mx=$bi; which=3 }
  (( gi < mn )) && mn=$gi
  (( bi < mn )) && mn=$bi

  local -i d=$(( mx - mn ))
  if (( mx == 0 || d == 0 )); then
    _TN_SAT=0
    REPLY=0
    return 0
  fi
  _TN_SAT=$(( d / 255.0 / (mx / 255.0) ))

  local -F hh
  case $which in
    1) hh=$(( (g - b) / (d / 255.0) )); (( hh < 0 )) && hh=$(( hh + 6 )) ;;
    2) hh=$(( (b - r) / (d / 255.0) + 2 )) ;;
    *) hh=$(( (r - g) / (d / 255.0) + 4 )) ;;
  esac
  REPLY=$(( hh * 60 ))
}

# Choose (fill, text, dim) for the DIR segment from one palette.
#
# Fills are restricted to the scheme's blue family so the segment still reads as
# a themed fill; the palette's extremes are the text candidates. The pair with
# the highest contrast wins, subject to the fill being visible against the
# terminal background. Sets _TN_DIR_FILL / _TN_DIR_TEXT / _TN_DIR_DIM.
_tn_dir_colours() {
  local pal="$1" bg
  bg="$(_pv_get "$pal" bg)"
  [[ -n "$bg" ]] || return 1

  # comment/dark3/dark5 are included because in some schemes they are the only
  # genuinely deep blue (Rose Pine's `blue` is actually cyan, hue 189).
  local -a fills=(blue7 blue0 blue blue1 comment dark3 dark5 fg fg_dark)
  local -a texts=(fg bg)
  local best_c=-1 best_fill="" best_text=""
  local fr tr fv tv
  local -F c vis

  for fr in $fills; do
    fv="$(_pv_get "$pal" $fr)"; [[ -n "$fv" ]] || continue
    # Keep the fill a genuine blue. Maximising contrast alone drifts to teal
    # (TokyoNight Day blue1 is #188092, hue 189) or pink (Rose Pine), which
    # stops looking like a themed blue segment.
    _tn_hue "$fv"
    (( REPLY >= 200 && REPLY <= 260 && _TN_SAT >= 0.20 )) || continue
    _tn_contrast "$fv" "$bg"; vis=$REPLY
    # The fill must stand out from the terminal background, but must not be an
    # extreme: in a dark scheme `fg` is near-white and would turn the segment
    # into a white block. The cap is what keeps "deep blue" rather than "the
    # lightest contradictory thing".
    (( vis >= 1.5 && vis <= 5.0 )) || continue
    for tr in $texts; do
      tv="$(_pv_get "$pal" $tr)"; [[ -n "$tv" ]] || continue
      [[ "$tv" == "$fv" ]] && continue
      _tn_contrast "$fv" "$tv"; c=$REPLY
      if (( c > best_c )); then best_c=$c; best_fill=$fv; best_text=$tv; fi
    done
  done
  (( best_c > 0 )) || return 1

  # A dimmer variant for the shortened/anchored forms: the palette role with the
  # best contrast against the fill that is still below the main text.
  local dim="$best_text" best_dim=0 r v
  for r in fg_dark comment dark3 dark5 bg_dark1 bg_dark fg bg; do
    v="$(_pv_get "$pal" $r)"; [[ -n "$v" ]] || continue
    [[ "$v" == "$best_text" ]] && continue
    _tn_contrast "$best_fill" "$v"; c=$REPLY
    if (( c >= 3.0 && c < best_c && c > best_dim )); then best_dim=$c; dim=$v; fi
  done

  typeset -g _TN_DIR_FILL="$best_fill"
  typeset -g _TN_DIR_TEXT="$best_text"
  typeset -g _TN_DIR_DIM="$dim"
  return 0
}

_p10k_apply_theme() {
  # ---- mode-independent remaps -------------------------------------------
  # These sit on the terminal's own background, so one theme-relative index
  # works for both appearances.
  typeset -g POWERLEVEL9K_MULTILINE_FIRST_PROMPT_GAP_FOREGROUND=2   # was 244
  typeset -g POWERLEVEL9K_OS_ICON_FOREGROUND=0                      # was 232
  typeset -g POWERLEVEL9K_ASDF_RUST_BACKGROUND=11                   # was 208
  typeset -g POWERLEVEL9K_TIMEWARRIOR_FOREGROUND=15                 # was 255
  typeset -g POWERLEVEL9K_GO_VERSION_FOREGROUND=15                  # was 255
  typeset -g POWERLEVEL9K_RUST_VERSION_BACKGROUND=11                # was 208
  typeset -g POWERLEVEL9K_RVM_BACKGROUND=8                          # was 240
  typeset -g POWERLEVEL9K_PERLBREW_FOREGROUND=4                     # was 67
  typeset -g POWERLEVEL9K_AWS_TEST_FOREGROUND=0                     # was 28
  typeset -g POWERLEVEL9K_GOOGLE_APP_CRED_TEST_FOREGROUND=0         # was 28

  # ---- the DIR family: a filled segment, chosen by measured contrast -------
  #
  # The config pairs DIR_BACKGROUND=4 (blue) with DIR_FOREGROUND=254, a
  # near-WHITE literal meaning "text on a coloured fill". Remapping 254 to base
  # index 15 works in the dark palette (slot 15 = #c0caf5) but collapses in the
  # light one, where slot 15 = #3760bf is itself a blue: blue on blue, 1.46:1.
  #
  # A fixed role cannot express this: `blue7` is a deep blue in TokyoNight but a
  # LIGHT blue in Catppuccin, so hardcoding it produced light-on-light there.
  # Instead the fill and text are chosen from the palette by measured WCAG
  # contrast, restricted to the scheme's blue family so the segment still looks
  # like a themed segment rather than a random colour block.
  local dark=0
  [[ "$(_tn_system_mode)" == dark ]] && dark=1

  local which flavour pal
  if (( dark )); then which=dark; else which=light; fi
  flavour="$(_tn_slot "$which")"
  pal="$DOTFILES/themes/palette/$flavour.toml"

  local fill text dim
  if (( $+functions[_pv_get] )) && [[ -r "$pal" ]]; then
    _tn_dir_colours "$pal" && { fill="$_TN_DIR_FILL"; text="$_TN_DIR_TEXT"; dim="$_TN_DIR_DIM"; }
  fi

  # Fallback when the palette cannot be read: base indices still follow the
  # terminal palette, even though they fit the design less well.
  if [[ -z "$fill" || -z "$text" ]]; then
    # Last resort: invert the scheme's own background/foreground pair, which is
    # by definition its body-text contrast. Base indices are worse than that.
    fill="$(_pv_get "$pal" fg 2>/dev/null)"
    text="$(_pv_get "$pal" bg 2>/dev/null)"
    dim="$text"
    if [[ -z "$fill" || -z "$text" ]]; then
      if (( dark )); then fill=8; text=15; dim=7; else fill=15; text=0; dim=7; fi
    fi
  fi

  typeset -g POWERLEVEL9K_DIR_BACKGROUND="$fill"
  typeset -g POWERLEVEL9K_DIR_FOREGROUND="$text"
  typeset -g POWERLEVEL9K_DIR_ANCHOR_FOREGROUND="$text"
  typeset -g POWERLEVEL9K_DIR_SHORTENED_FOREGROUND="$dim"

  # The WORK_* and status variants inherit DIR_BACKGROUND, so they need the
  # same text treatment or they invert badly in one mode.
  local prefix
  for prefix in DIR_WORK DIR_WORK_NOT_WRITABLE DIR_WORK_NON_EXISTENT; do
    typeset -g "POWERLEVEL9K_${prefix}_FOREGROUND=$text"
    typeset -g "POWERLEVEL9K_${prefix}_ANCHOR_FOREGROUND=$text"
    typeset -g "POWERLEVEL9K_${prefix}_SHORTENED_FOREGROUND=$dim"
  done

  # ---- segments drawn with index 0 on a coloured fill ---------------------
  #
  # Index 0 is the palette's near-black, and for a dark scheme that is exactly
  # right: TokyoNight Night's slot 0 is #16161e, which reads strongly on the
  # green, amber and magenta fills these segments use.
  #
  # Catppuccin Latte's slot 0 is #5c5f77, which is subtext1, a MID GREY, so the
  # git status came out grey on green (1.85:1, and 2.39:1 on the amber of the
  # modified state) and the nvm "system" badge grey on magenta (2.36:1). No
  # 16-colour index repairs that, because those fills are mid-tone: both ends of
  # the palette land near 2.4:1.
  #
  # So the text comes from the palette's background role instead -- near-white
  # on a light scheme, near-black on a dark one, which is the value p10k's
  # design intended, written so that it survives a light palette.
  local on_fill
  on_fill="$(_pv_get "$pal" bg 2>/dev/null)"
  if [[ -n "$on_fill" ]]; then
    # The version-manager badges are drawn by p10k itself, so two assignments
    # are enough. The underscore one matters: p10k resolves colours through
    # _p9k_param() (internal/p10k.zsh:475), which builds
    # `_POWERLEVEL9K_<SEG>_<SUFFIX>` and only reads it
    # `if (( $+parameters[$var] ))`. Those internals are copied from the public
    # names once, by _p9k_init_params() (line 7403), so setting only the public
    # variable after p10k has initialised would change nothing.
    typeset -g POWERLEVEL9K_NVM_FOREGROUND="$on_fill"
    typeset -g _POWERLEVEL9K_NVM_FOREGROUND="$on_fill"
    typeset -g POWERLEVEL9K_NVM_VISUAL_IDENTIFIER_COLOR="$on_fill"

    # The git segment needs a different route, because ~/.p10k.zsh switches
    # p10k's own VCS rendering off (POWERLEVEL9K_VCS_DISABLE_GITSTATUS_FORMATTING)
    # and draws it with my_git_formatter, which hardcodes `%0F` -- index 0 --
    # for the branch name and every counter. That is also why setting the
    # POWERLEVEL9K_VCS_*_FOREGROUND variables does nothing here: with that flag
    # set, the code that would read them is never reached. Instead the escape
    # the formatter emits is rewritten as the content is expanded, so the
    # formatter itself stays untouched and a `p10k configure` re-run keeps
    # working.
    #
    # Only `%0F` is rewritten. `%7F` (the separators) and `%1F` (conflicts) are
    # left alone, because white-on-amber is what this prompt deliberately uses
    # in a dark scheme.
    #
    # The replacement goes through a variable on purpose: zsh ends the
    # `${name//pat/repl}` expansion at the first `}`, so a literal `%F{#rrggbb}`
    # there is silently truncated to `%F{#rrggbb` and renders as garbage.
    #
    # Guarded on the formatter existing, so that a regenerated ~/.p10k.zsh which
    # dropped it cannot leave a broken expansion behind.
    if (( $+functions[my_git_formatter] )); then
      typeset -g _TN_GIT_ON_FILL="%F{$on_fill}"
      local expansion='${$((my_git_formatter()))+${my_git_format//\%0F/${_TN_GIT_ON_FILL}}}'
      typeset -g POWERLEVEL9K_VCS_CONTENT_EXPANSION="$expansion"
      typeset -g _POWERLEVEL9K_VCS_CONTENT_EXPANSION="$expansion"
    fi

    # _p9k_color()/_p9k_param() memoise into _p9k_cache with a key made only of
    # prefix+suffix (no value), and the expanded VCS content is memoised in
    # _p9k__cache_ephemeral, so a colour or string resolved before this ran
    # would stay stale for the life of the shell. Both are caches; every entry
    # is recomputed on demand.
    [[ -n "${_p9k_cache-}" ]] && _p9k_cache=()
    [[ -n "${_p9k__cache_ephemeral-}" ]] && _p9k__cache_ephemeral=()
  fi
}

_p10k_apply_theme
