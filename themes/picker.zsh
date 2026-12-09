#!/usr/bin/env zsh
#
# Palette reading + visual preview + flavour picker for the Tokyo Night stack.
#
# Sourced by zsh/theme.zsh. Split out because it is self-contained: it reads
# themes/palette/*.toml and draws, and knows nothing about how a flavour is
# applied to any tool.
#
# A preview is drawn with real 24-bit colour, so it is an actual sample of the
# palette rather than a label.

: "${DOTFILES:=$HOME/dotfiles}"
typeset -g _PV_DIR="$DOTFILES/themes/palette"
typeset -gA _PV_CACHE

# Read one "key = \"value\"" from a palette file.
_pv_get() {
  local file="$1" key="$2"
  [[ -r "$file" ]] || return 1
  sed -n "s/^[[:space:]]*${key}[[:space:]]*=[[:space:]]*\"\([^\"]*\)\".*/\1/p" "$file" | head -1
}

# Print the preview roles for a flavour, space separated, caching the result.
_pv_roles() {
  local flavour="$1"
  if [[ -n "${_PV_CACHE[$flavour]:-}" ]]; then
    print -r -- "${_PV_CACHE[$flavour]}"
    return 0
  fi
  local file="$_PV_DIR/$flavour.toml"
  [[ -r "$file" ]] || return 1
  local -a out
  local k v
  for k in bg fg red green yellow blue magenta cyan; do
    v="$(_pv_get "$file" "$k")"
    out+=("${v:-#808080}")
  done
  _PV_CACHE[$flavour]="${(j: :)out}"
  print -r -- "${_PV_CACHE[$flavour]}"
}

# _pv_block <hex> <width> -- a solid run of `width` cells in `hex`.
_pv_block() {
  local hex="$1" n="${2:-1}"
  local r=$((16#${hex[2,3]})) g=$((16#${hex[4,5]})) b=$((16#${hex[6,7]}))
  local s=""
  local i
  for (( i = 0; i < n; i++ )); do s+=" "; done
  print -rn -- $'\e[48;2;'"$r"';'"$g"';'"$b"'m'"$s"$'\e[0m'
}

# _pv_fg <hex> <text> -- text drawn in `hex` over the current background.
_pv_fg() {
  local hex="$1" text="$2"
  local r=$((16#${hex[2,3]})) g=$((16#${hex[4,5]})) b=$((16#${hex[6,7]}))
  print -rn -- $'\e[38;2;'"$r"';'"$g"';'"$b"'m'"$text"$'\e[39m'
}

# _pv_bar <flavour> [label-width]
#
# One preview line: the theme's own background, its accents as swatches, then
# sample text in the theme's foreground. The background is painted behind the
# whole row so light themes read as light, which is the point of a preview.
_pv_bar() {
  local flavour="$1" labelw="${2:-22}"
  local roles; roles="$(_pv_roles "$flavour")" || return 1
  local -a c; c=(${=roles})
  local bg="${c[1]}" fg="${c[2]}"
  local r=$((16#${bg[2,3]})) g=$((16#${bg[4,5]})) b=$((16#${bg[6,7]}))
  local bgseq=$'\e[48;2;'"$r"';'"$g"';'"$b"'m'
  print -rn -- "$bgseq"

  # label, in the theme's own foreground
  local disp="${TN_DISPLAY[$flavour]:-$flavour}"
  local pad=$(( labelw - ${#disp} ))
  (( pad < 0 )) && pad=0
  _pv_fg "$fg" "$disp"
  print -rn -- "$bgseq"
  local i; for (( i = 0; i < pad + 2; i++ )); do print -rn -- " "; done

  # accent swatches, two cells each
  for (( i = 3; i <= 8; i++ )); do _pv_block "${c[$i]}" 2; print -rn -- "$bgseq"; done

  print -rn -- "  "
  _pv_fg "$fg" "AaBbCc 0123"
  print -rn -- $'\e[0m'
  print -r -- ""
}

# _pv_show <flavour> -- a labelled multi-line preview, for `theme preview`.
_pv_show() {
  local flavour="$1"
  local roles; roles="$(_pv_roles "$flavour")" || {
    print -r -- "unknown flavour: $flavour" >&2; return 2
  }
  local -a c; c=(${=roles})
  print -r -- ""
  _pv_bar "$flavour" 26
  print -r -- ""
  print -rn -- "   bg "
  _pv_block "${c[1]}" 6
  print -rn -- "  fg "
  _pv_block "${c[2]}" 6
  print -r -- ""
  local -a names=(red green yellow blue magenta cyan)
  print -rn -- "   "
  local i
  for (( i = 1; i <= 6; i++ )); do
    printf '%-9s' "${names[$i]}"
  done
  print -r -- ""
  print -rn -- "   "
  for (( i = 3; i <= 8; i++ )); do
    _pv_block "${c[$i]}" 7
    print -rn -- "  "
  done
  print -r -- ""
  print -r -- ""
}

# ---------------------------------------------------------------- picker ----

# Print the flavours eligible for a slot, one per line.
_pv_eligible() {
  local want="$1" f
  for f in "${TN_FLAVOURS[@]}"; do
    [[ "${TN_MODE[$f]}" == "$want" ]] && print -r -- "$f"
  done
}

# Numbered menu of eligible flavours with previews. Echoes the chosen flavour.
_pv_choose_flavour() {
  local want="$1" slotname="$2"
  local -a cands; cands=( ${(f)"$(_pv_eligible "$want")"} )

  print -r -- "" >&2
  print -r -- "  $slotname flavours (${want}):" >&2
  print -r -- "" >&2
  local i
  for (( i = 1; i <= ${#cands}; i++ )); do
    printf '  %2d) ' "$i" >&2
    _pv_bar "${cands[$i]}" 22 >&2
  done

  local reply
  while true; do
    print -rn -- "  choose 1-${#cands}, or q to go back: " >&2
    read -r reply
    [[ "$reply" == (q|Q) ]] && return 1
    if [[ "$reply" == <-> ]] && (( reply >= 1 && reply <= ${#cands} )); then
      print -r -- "${cands[$reply]}"
      return 0
    fi
    print -r -- "  ?" >&2
  done
}

# Group flavours by family, newest-first order preserved.
_pv_families() {
  local f fam
  local -a seen
  for f in "${TN_FLAVOURS[@]}"; do
    fam="${f%%-*}"
    # rose-pine and tokyonight contain a hyphen, so recover the family by
    # stripping the known suffixes rather than splitting blindly
    case "$f" in
      tokyonight-*) fam=tokyonight ;;
      catppuccin-*) fam=catppuccin ;;
      cyberdream-*) fam=cyberdream ;;
      rose-pine-*)  fam=rose-pine ;;
      nord-*)       fam=nord ;;
      gruvbox-*)    fam=gruvbox ;;
      solarized-*)  fam=solarized ;;
      everforest-*) fam=everforest ;;
    esac
    [[ " ${seen[*]} " == *" $fam "* ]] || { seen+=("$fam"); print -r -- "$fam"; }
  done
}

# Read ONE key without waiting for Enter. Stray newlines are swallowed so a
# script piping input cannot desynchronise the menu. Returns 1 on EOF.
_pv_read_key() {
  local k
  while true; do
    # -u 0 is load-bearing: without it zsh tries to reopen the terminal and
    # fails with "not interactive and can't open terminal" when input is piped.
    IFS= read -r -s -k 1 -u 0 k || return 1
    case "$k" in
      ''|$'\n'|$'\r') continue ;;
      *) REPLY="$k"; return 0 ;;
    esac
  done
}

# Numbered menu over an explicit flavour list, each drawn with its preview.
# Echoes the chosen flavour id; returns 1 if the user backs out.
_pv_choose_list() {
  local slotname="$1"; shift
  local -a cands=( "$@" )
  (( ${#cands} )) || return 1

  print -r -- "" >&2
  print -r -- "  $slotname" >&2
  print -r -- "" >&2
  local i
  for (( i = 1; i <= ${#cands}; i++ )); do
    printf '  %2d) ' "$i" >&2
    _pv_bar "${cands[$i]}" 22 >&2
  done

  local reply
  while true; do
    print -rn -- "  choose 1-${#cands}, or q to go back: " >&2
    read -r reply || return 1
    [[ "$reply" == (q|Q) ]] && return 1
    if [[ "$reply" == <-> ]] && (( reply >= 1 && reply <= ${#cands} )); then
      print -r -- "${cands[$reply]}"
      return 0
    fi
    print -r -- "  ?" >&2
  done
}

# Every flavour whose mode matches, previewed.
_pv_choose_flavour() {
  local want="$1" slotname="$2"
  local -a cands=( ${(f)"$(_pv_eligible "$want")"} )
  _pv_choose_list "$slotname" "${cands[@]}"
}

# One mode within one family. Returns 0 with the flavour on stdout, 1 if the
# user backed out, 2 if the family simply has no flavour in that mode.
_pv_family_mode() {
  local fam="$1" want="$2" slotname="$3" f
  local -a cands
  for f in "${TN_FLAVOURS[@]}"; do
    [[ "$f" == ${fam}-* && "${TN_MODE[$f]}" == "$want" ]] && cands+=("$f")
  done
  (( ${#cands} )) || return 2
  # only ask when the family actually offers a choice, but say what was picked
  (( ${#cands} == 1 )) && {
    print -r -- "  $slotname: ${cands[1]} (only option)" >&2
    print -r -- "${cands[1]}"
    return 0
  }
  _pv_choose_list "$slotname" "${cands[@]}"
}

# The whole picker. Returns 0 if a change was made, 1 if nothing changed.
_pv_picker() {
  local lslot dslot changed=0
  lslot="$(_tn_slot light)"
  dslot="$(_tn_slot dark)"

  while true; do
    print -r -- ""
    print -r -- "  current"
    print -r -- ""
    _pv_bar "$lslot" 22
    _pv_bar "$dslot" 22
    print -r -- ""
    print -r -- "  l) change light slot"
    print -r -- "  d) change dark slot"
    print -r -- "  b) set both slots from one family"
    print -r -- "  q) quit"
    print -r -- ""

    local reply
    print -rn -- "  > "
    _pv_read_key || { (( changed )) && return 0 || return 1; }
    reply="$REPLY"
    print -r -- ""

    case "$reply" in
      l|L|1)
        local pick
        if pick="$(_pv_choose_flavour light "light mode flavours")"; then
          _tn_set_slot light "$pick"
          lslot="$pick"
          changed=1
        fi
        ;;
      d|D|2)
        local pickd
        if pickd="$(_pv_choose_flavour dark "dark mode flavours")"; then
          _tn_set_slot dark "$pickd"
          dslot="$pickd"
          changed=1
        fi
        ;;
      b|B|3)
        local -a fams; fams=( ${(f)"$(_pv_families)"} )
        print -r -- "" >&2
        print -r -- "  families" >&2
        local i
        for (( i = 1; i <= ${#fams}; i++ )); do
          printf '  %2d) %s\n' "$i" "${fams[$i]}" >&2
        done
        print -rn -- "  family 1-${#fams}, or q: " >&2
        local fr
        _pv_read_key || continue
        fr="$REPLY"
        print -r -- "" >&2
        [[ "$fr" == (q|Q) ]] && continue
        if [[ "$fr" != <-> ]] || (( fr < 1 || fr > ${#fams} )); then
          print -r -- "  ?" >&2
          continue
        fi

        local fam="${fams[$fr]}" lp dp
        # ask per mode, because a family can offer several dark flavours
        if lp="$(_pv_family_mode "$fam" light "light flavour from $fam")"; then
          :
        else
          (( $? == 2 )) && print -r -- "  $fam has no light flavour" >&2
          continue
        fi
        if dp="$(_pv_family_mode "$fam" dark "dark flavour from $fam")"; then
          :
        else
          (( $? == 2 )) && print -r -- "  $fam has no dark flavour" >&2
          continue
        fi

        _tn_set_slot light "$lp"
        _tn_set_slot dark "$dp"
        lslot="$lp"
        dslot="$dp"
        changed=1
        # Selecting a family sets BOTH slots, so there is nothing left to
        # change -- finish instead of asking "change something else?".
        return 0
        ;;
      q|Q|4)
        (( changed )) && return 0 || return 1
        ;;
      *)
        print -r -- "  ?" >&2
        ;;
    esac

    # Only offer to continue when something actually changed: quitting, or
    # backing out of a submenu, must return straight away.
    if (( changed )); then
      print -r -- ""
      print -rn -- "  change something else? [Y/n] "
      local again
      _pv_read_key || return 0
      again="$REPLY"
      print -r -- ""
      [[ "$again" == (n|N) ]] && return 0
    fi
  done
}
