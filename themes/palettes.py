#!/usr/bin/env python3
"""
Generate themes/palette/*.toml and themes/generated/manifest.zsh.

Hex values are READ from authoritative Ghostty-format theme files, never typed:
hand-transcribing 24 flavours x ~20 colours is a large silent-error surface.
Only the per-tool *names* are authored here.

Sources, in order of preference per family:
  1. Ghostty's own bundled themes (local, covers 7 of 8 families incl. all
     light variants)
  2. this repo's ghostty/themes/ (cyberdream, whose Ghostty theme is hand-made
     rather than bundled)

Usage:
    ./palettes.py            write palette files + manifest
    ./palettes.py --check    exit 1 if anything is out of date
    ./palettes.py --list     print the flavour table
"""

import os
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
PALETTE_DIR = HERE / "palette"
GEN_DIR = HERE / "generated"

GHOSTTY_BUILTIN = Path("/Applications/Ghostty.app/Contents/Resources/ghostty/themes")
GHOSTTY_LOCAL = REPO / "ghostty" / "themes"
GHOSTTY_VENDOR = REPO / "themes" / "vendor" / "ghostty"


# --------------------------------------------------------------------------
# colour helpers
# --------------------------------------------------------------------------
def _rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def blend(a: str, b: str, w: float) -> str:
    """`w` is how much of `a` survives (1.0 = all a)."""
    ar, ag, ab = _rgb(a)
    br, bg, bb = _rgb(b)
    return "#%02x%02x%02x" % tuple(
        int(round(x * w + y * (1 - w))) for x, y in ((ar, br), (ag, bg), (ab, bb))
    )


# --------------------------------------------------------------------------
# perceptual lightness
#
# blend() mixes in sRGB, where the channel values are gamma-encoded, so the
# same fraction of black is a barely visible step on a near-black canvas and a
# huge one on a near-white canvas. Measured on the derived surfaces: pulling
# TokyoNight Night's #1a1b26 18% toward black moves OKLCH lightness by 0.023,
# while pulling Catppuccin Latte's #eff1f5 the same 18% moves it by 0.132 --
# nearly six times as much. That is why every light flavour ended up with grey
# panels and a grey fzf box that no member of its family would use.
#
# The fix is to make the step perceptual: convert sRGB to OKLab (Ottosson
# 2020), move L by a fixed amount, and convert back. The amounts below are
# calibrated against the values the families publish -- a 0.030 drop
# reproduces Catppuccin's own mantle on all four of its flavours (Latte
# #e6e9ef, Frappe #292c3c, Macchiato #1e2030, Mocha #181825) and a 0.062 drop
# reproduces their crust (#dce0e8, #232634, #181926, #11111b). folke's own
# TokyoNight step is 0.021-0.031, so the same numbers hold for the dark
# families that do not publish a reference.
# --------------------------------------------------------------------------
def _srgb_to_linear(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _linear_to_srgb(c: float) -> float:
    return 12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055


def _srgb_to_oklab(h: str):
    r, g, b = (_srgb_to_linear(v / 255) for v in _rgb(h))
    l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
    m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
    s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
    l_, m_, s_ = l ** (1 / 3), m ** (1 / 3), s ** (1 / 3)
    return (
        0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
        1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
        0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
    )


def _oklab_to_srgb(L: float, A: float, B: float) -> str:
    l_ = L + 0.3963377774 * A + 0.2158037573 * B
    m_ = L - 0.1055613458 * A - 0.0638541728 * B
    s_ = L - 0.0894841775 * A - 1.2914855480 * B
    l, m, s = l_ ** 3, m_ ** 3, s_ ** 3
    r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    b = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    return "#%02x%02x%02x" % tuple(
        max(0, min(255, int(round(_linear_to_srgb(v) * 255)))) for v in (r, g, b)
    )


def shift_lightness(h: str, dL: float) -> str:
    """Move `h` along OKLCH lightness by `dL`, keeping both chroma axes."""
    L, A, B = _srgb_to_oklab(h)
    return _oklab_to_srgb(max(0.0, min(1.0, L + dL)), A, B)


UNHASHED_HEX = re.compile(r"^[0-9a-fA-F]{6}$")

# Human-readable provenance for the generated palette headers, keyed by the
# find_source() name. Anything absent is a Ghostty built-in. Kept here rather
# than derived because the pinned SHAs live in themes/vendor/vendor.sh.
SOURCE_LABELS = {
    "tokyonight_night": "folke/tokyonight.nvim:extras/ghostty/tokyonight_night",
    "tokyonight_storm": "folke/tokyonight.nvim:extras/ghostty/tokyonight_storm",
    "tokyonight_moon":  "folke/tokyonight.nvim:extras/ghostty/tokyonight_moon",
    "tokyonight_day":   "folke/tokyonight.nvim:extras/ghostty/tokyonight_day",
    "catppuccin_latte":     "catppuccin/ghostty:themes/catppuccin-latte.conf",
    "catppuccin_frappe":    "catppuccin/ghostty:themes/catppuccin-frappe.conf",
    "catppuccin_macchiato": "catppuccin/ghostty:themes/catppuccin-macchiato.conf",
    "catppuccin_mocha":     "catppuccin/ghostty:themes/catppuccin-mocha.conf",
}


def parse_theme(path: Path) -> dict:
    """
    Parse a Ghostty-format theme file.

    Note the palette lines: `palette = 0=#16181a` contains two `=`. Splitting on
    the LAST one keeps the slot in the key, giving `"palette = 0" -> "#16181a"`
    -- the same convention themes/gen.sh and gen_zotero.py already use.
    """
    out = {}
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, _, v = line.rpartition("=")
        v = v.strip()
        # Ghostty accepts both `#RRGGBB` and bare `RRGGBB`. Catppuccin's own
        # port uses the bare form for its scalar keys (background, foreground,
        # cursor-*, selection-*) while its palette lines carry `#`. Normalise
        # here rather than editing the vendored bytes, so that
        # `themes/vendor/vendor.sh --verify` can keep diffing those files
        # against upstream unchanged.
        if UNHASHED_HEX.match(v):
            v = "#" + v.lower()
        out[k.strip()] = v
    return out


def find_source(name: str) -> Path:
    # Vendor first: where we have the author's own file it beats Ghostty's
    # bundled copy, which for TokyoNight is the iTerm2 variant with different
    # bright slots.
    for base in (GHOSTTY_VENDOR, GHOSTTY_BUILTIN, GHOSTTY_LOCAL):
        p = base / name
        if p.exists():
            return p
    raise SystemExit(f"palette source not found: {name!r}")


# --------------------------------------------------------------------------
# the authored table: flavours, mode, source theme, and per-tool names
# --------------------------------------------------------------------------
def _tk(f):  # tokyonight names
    return dict(display=f"TokyoNight {f.capitalize()}", ghostty=f"tokyonight-{f}",
                bat=f"TokyoNight {f.capitalize()}", eza_dir=f"tokyonight-{f}",
                fzf=f"tokyonight-{f}", gitui=f"tokyonight-{f}",
                lazygit=f"tokyonight-{f}", yazi=f"tokyonight-{f}",
                # catppuccin has no tokyonight flavour, so gen.sh synthesises a
                # @thm_* palette under this id (matches the existing filenames).
                catppuccin=f"tokyonight{f}")


def _cc(f):
    c = f.capitalize()
    return dict(display=f"Catppuccin {c}", ghostty=f"catppuccin-{f}",
                bat=f"Catppuccin {c}", eza_dir=f"catppuccin-{f}",
                fzf=f"catppuccin-fzf-{f}", gitui=f"catppuccin-{f}",
                lazygit=f"catppuccin-{f}", yazi=f"catppuccin-{f}",
                catppuccin=f)


def _cd(f):
    c = f.capitalize()
    return dict(display=f"Cyberdream {c}",
                ghostty="cyberdream" if f == "dark" else "cyberdream-light",
                bat=f"Cyberdream {c}", eza_dir=f"cyberdream-{f}",
                fzf=f"cyberdream-fzf-{f}", gitui=f"cyberdream-{f}",
                lazygit=f"cyberdream-{f}", yazi=f"cyberdream-{f}",
                catppuccin="cyberdream" if f == "dark" else "cyberdreamlight")


def _simple(family, f):
    """Most families use one uniform name across tools."""
    disp = {"nord": "Nord" if f == "nord" else f"Nord {f.capitalize()}",
            "gruvbox": f"Gruvbox {f.capitalize()}",
            "solarized": f"Solarized {f.capitalize()}",
            "everforest": f"Everforest {f.capitalize()}",
            "rose-pine": f"Rosé Pine {f.capitalize()}"}[family]
    base = f"{family}-{f}"
    return dict(display=disp, ghostty=base, bat=disp, eza_dir=base,
                fzf=base, gitui=base, lazygit=base, yazi=base,
                # no upstream catppuccin flavour: synthesise one, unique per
                # flavour and hyphen-free to match catppuccin's filename rule
                catppuccin=f"{family.replace('-', '')}{f}")



# --------------------------------------------------------------------------
# TokyoNight: the author's exact semantic palette.
#
# Ghostty's bundled "TokyoNight *" themes come from iTerm2-Color-Schemes, which
# collapses the bright ANSI slots onto the base accents. folke's own schemes
# lighten them instead, so deriving roles from Ghostty for this family silently
# shifts every bright colour. These values are dumped from the pinned
# tokyonight.nvim in nvim/lazy.nvim (lua/tokyonight/colors/*.lua, day resolved
# through its hsluv inversion), so the palette is the author's, not a guess.
#
# Regenerate with:
#   nvim --headless --clean \
#     -c 'set rtp+=$PWD/nvim/lazy.nvim/tokyonight.nvim' \
#     -c 'lua ...(see themes/README.md)...' -c qa
TOKYONIGHT_EXACT = {
    "night": {
        "bg": "#1a1b26",
        "bg_dark": "#16161e",
        "bg_dark1": "#0c0e14",
        "bg_highlight": "#292e42",
        "fg": "#c0caf5",
        "fg_dark": "#a9b1d6",
        "fg_gutter": "#3b4261",
        "comment": "#565f89",
        "blue": "#7aa2f7",
        "blue0": "#3d59a1",
        "blue1": "#2ac3de",
        "blue2": "#0db9d7",
        "blue5": "#89ddff",
        "blue6": "#b4f9f8",
        "blue7": "#394b70",
        "cyan": "#7dcfff",
        "dark3": "#545c7e",
        "dark5": "#737aa2",
        "green": "#9ece6a",
        "green1": "#73daca",
        "green2": "#41a6b5",
        "magenta": "#bb9af7",
        "magenta2": "#ff007c",
        "orange": "#ff9e64",
        "purple": "#9d7cd8",
        "red": "#f7768e",
        "red1": "#db4b4b",
        "teal": "#1abc9c",
        "terminal_black": "#414868",
        "yellow": "#e0af68",
    },
    "storm": {
        "bg": "#24283b",
        "bg_dark": "#1f2335",
        "bg_dark1": "#1b1e2d",
        "bg_highlight": "#292e42",
        "fg": "#c0caf5",
        "fg_dark": "#a9b1d6",
        "fg_gutter": "#3b4261",
        "comment": "#565f89",
        "blue": "#7aa2f7",
        "blue0": "#3d59a1",
        "blue1": "#2ac3de",
        "blue2": "#0db9d7",
        "blue5": "#89ddff",
        "blue6": "#b4f9f8",
        "blue7": "#394b70",
        "cyan": "#7dcfff",
        "dark3": "#545c7e",
        "dark5": "#737aa2",
        "green": "#9ece6a",
        "green1": "#73daca",
        "green2": "#41a6b5",
        "magenta": "#bb9af7",
        "magenta2": "#ff007c",
        "orange": "#ff9e64",
        "purple": "#9d7cd8",
        "red": "#f7768e",
        "red1": "#db4b4b",
        "teal": "#1abc9c",
        "terminal_black": "#414868",
        "yellow": "#e0af68",
    },
    "moon": {
        "bg": "#222436",
        "bg_dark": "#1e2030",
        "bg_dark1": "#191b29",
        "bg_highlight": "#2f334d",
        "fg": "#c8d3f5",
        "fg_dark": "#828bb8",
        "fg_gutter": "#3b4261",
        "comment": "#636da6",
        "blue": "#82aaff",
        "blue0": "#3e68d7",
        "blue1": "#65bcff",
        "blue2": "#0db9d7",
        "blue5": "#89ddff",
        "blue6": "#b4f9f8",
        "blue7": "#394b70",
        "cyan": "#86e1fc",
        "dark3": "#545c7e",
        "dark5": "#737aa2",
        "green": "#c3e88d",
        "green1": "#4fd6be",
        "green2": "#41a6b5",
        "magenta": "#c099ff",
        "magenta2": "#ff007c",
        "orange": "#ff966c",
        "purple": "#fca7ea",
        "red": "#ff757f",
        "red1": "#c53b53",
        "teal": "#4fd6be",
        "terminal_black": "#444a73",
        "yellow": "#ffc777",
    },
    "day": {
        "bg": "#e1e2e7",
        "bg_dark": "#d0d5e3",
        "bg_dark1": "#c1c9df",
        "bg_highlight": "#c4c8da",
        "fg": "#3760bf",
        "fg_dark": "#6172b0",
        "fg_gutter": "#a8aecb",
        "comment": "#848cb5",
        "blue": "#2e7de9",
        "blue0": "#7890dd",
        "blue1": "#188092",
        "blue2": "#07879d",
        "blue5": "#006a83",
        "blue6": "#2e5857",
        "blue7": "#92a6d5",
        "cyan": "#007197",
        "dark3": "#8990b3",
        "dark5": "#68709a",
        "green": "#587539",
        "green1": "#387068",
        "green2": "#38919f",
        "magenta": "#9854f1",
        "magenta2": "#d20065",
        "orange": "#b15c00",
        "purple": "#7847bd",
        "red": "#f52a65",
        "red1": "#c64343",
        "teal": "#118c74",
        "terminal_black": "#a1a6c5",
        "yellow": "#8c6c3e",
    },
}


FAMILIES = {
    "tokyonight": {
        "night":  ("dark",  "tokyonight_night", _tk("night")),
        "storm":  ("dark",  "tokyonight_storm", _tk("storm")),
        "moon":   ("dark",  "tokyonight_moon",  _tk("moon")),
        "day":    ("light", "tokyonight_day",   _tk("day")),
    },
    "catppuccin": {
        # Source names point at catppuccin/ghostty's own port vendored under
        # themes/vendor/ghostty/ (see vendor.sh). Ghostty's bundled
        # "Catppuccin *" themes come from iTerm2-Color-Schemes and disagree
        # with Catppuccin's own file in 8-10 of the 16 ANSI slots -- on Latte
        # the black/white greys are effectively swapped. names['ghostty'] is
        # the OUTPUT artifact name and is deliberately left as
        # `catppuccin-<flavour>` so `theme = catppuccin-latte` keeps working.
        "latte":     ("light", "catppuccin_latte",     _cc("latte")),
        "frappe":    ("dark",  "catppuccin_frappe",    _cc("frappe")),
        "macchiato": ("dark",  "catppuccin_macchiato", _cc("macchiato")),
        "mocha":     ("dark",  "catppuccin_mocha",     _cc("mocha")),
    },
    "cyberdream": {
        "dark":  ("dark",  "cyberdream",       _cd("dark")),
        "light": ("light", "cyberdream-light", _cd("light")),
    },
    "rose-pine": {
        "main": ("dark",  "Rose Pine",      _simple("rose-pine", "main")),
        "moon": ("dark",  "Rose Pine Moon", _simple("rose-pine", "moon")),
        "dawn": ("light", "Rose Pine Dawn", _simple("rose-pine", "dawn")),
    },
    "nord": {
        "nord":  ("dark",  "Nord",       _simple("nord", "nord")),
        "light": ("light", "Nord Light", _simple("nord", "light")),
    },
    "gruvbox": {
        "dark":  ("dark",  "Gruvbox Dark",  _simple("gruvbox", "dark")),
        "light": ("light", "Gruvbox Light", _simple("gruvbox", "light")),
    },
    "solarized": {
        "dark":  ("dark",  "iTerm2 Solarized Dark",  _simple("solarized", "dark")),
        "light": ("light", "iTerm2 Solarized Light", _simple("solarized", "light")),
    },
    "everforest": {
        "dark":  ("dark",  "Everforest Dark Med",  _simple("everforest", "dark")),
        "light": ("light", "Everforest Light Med", _simple("everforest", "light")),
    },
}

# Family-level role overrides, for the few roles the ANSI-16 invariant cannot
# express. Without these, `orange`/`purple`/`blue5` fall back to reasonable
# neighbours -- the values below are what the terminal has no slot for.
ROLE_OVERRIDES = {
    # (family, flavour): {role: value}
    ("tokyonight", "night"): {},
}

DEFAULT_ORDER = [
    "bg", "bg_dark", "bg_dark1", "bg_highlight", "fg", "fg_dark", "fg_gutter",
    "comment", "blue", "blue0", "blue1", "blue2", "blue5", "blue6", "blue7",
    "cyan", "dark3", "dark5", "green", "green1", "green2", "magenta",
    "magenta2", "orange", "purple", "red", "red1", "teal", "terminal_black",
    "yellow",
]


def derive_roles(t: dict) -> dict:
    """
    Map a Ghostty-format palette onto the role names the generators consume.

    Ghostty gives us bg/fg plus 16 ANSI slots. The extra surface/derived roles
    that batyat-style configs expect are derived from those, documented inline.
    """
    bg = t["background"]
    fg = t["foreground"]
    slot = {i: t[f"palette = {i}"].lower() for i in range(16)}

    roles = {
        "bg": bg,
        "fg": fg,

        # The highlight surface: selected rows, tmux @thm_surface_*, Zotero
        # toolbars. Deliberately NOT ANSI slot 8. Slot 8 is the terminal's
        # "bright black", i.e. a *comment* grey, and only happens to be a
        # usable surface for families whose author tuned it that way: Catppuccin
        # Latte puts subtext0 #6c6f85 there (4.4:1 against its canvas) and
        # Solarized Light puts base03 #002b36 (13.9:1), both of which read as a
        # dark block on a light theme. Pulling the canvas 10% toward the text
        # instead lands every family in the 1.1-1.3:1 band folke hand-tuned
        # TokyoNight into (night's #292e42 is 1.27:1, moon's #2f334d 1.24:1).
        # TokyoNight itself is unaffected -- it takes the exact values above.
        # NB blend()'s weight is "how much of the FIRST colour survives", so
        # 0.90 here means 90% canvas + 10% text.
        "bg_highlight": blend(bg, fg, 0.90),
        # Surfaces darker than the base background, for tmux crust/mantle, the
        # fzf panel and the side panes. The step is taken in OKLCH lightness
        # rather than by blending toward black, because an sRGB blend toward
        # black is invisible on a dark canvas and enormous on a light one -- see
        # the note above shift_lightness(). The amounts are calibrated against
        # what the families publish: 0.030 lands on Catppuccin's own mantle for
        # all four of its flavours and 0.062 on their crust. TokyoNight is
        # unaffected because it takes the exact values in TOKYONIGHT_EXACT.
        "bg_dark": shift_lightness(bg, -0.030),
        "bg_dark1": shift_lightness(bg, -0.062),

        # slot 7 is the soft foreground; slots 8/dark3 are muted greys
        "fg_dark": slot[7],
        "comment": slot[8],
        "dark3": blend(slot[8], bg, 0.6),
        "dark5": blend(slot[8], fg, 0.35),
        "terminal_black": slot[0],
        "fg_gutter": slot[8],

        # accents come straight from the ANSI slots
        "red": slot[1], "red1": slot[9],
        "green": slot[2], "green1": slot[10], "green2": slot[2],
        "yellow": slot[3],
        "blue": slot[4], "blue0": slot[12], "blue1": slot[6],
        "blue2": slot[6], "blue5": slot[6], "blue6": slot[14], "blue7": slot[4],
        "magenta": slot[5], "magenta2": slot[13], "purple": slot[5],
        "cyan": slot[6], "teal": slot[6],
        # ANSI has no orange; yellow is the closest slot. Overridable above.
        "orange": slot[3],

        "cursor": t.get("cursor-color", fg),
        "selection": t.get("selection-background", slot[8]),
    }
    return roles


#: The Neovim colourscheme that renders each flavour, i.e. the name
#: `:colorscheme` takes. Eight families across seven plugins:
#:
#:   family       plugin                        variant selection
#:   tokyonight   folke/tokyonight.nvim         named, one per style
#:   catppuccin   catppuccin/nvim               named
#:   cyberdream   scottmckendry/cyberdream.nvim named
#:   rose-pine    rose-pine/neovim              named
#:   gruvbox      ellisonleao/gruvbox.nvim      from vim.o.background
#:   solarized    maxmx03/solarized.nvim        from vim.o.background
#:   everforest   sainnhe/everforest            from vim.o.background
#:   nord         dupeiran001/nord.nvim         from vim.o.background
#:
#: The four background-driven families need `vim.o.background` set from the
#: palette's `mode` before `:colorscheme` runs; nvim/lua/config/theme-schemes.lua
#: does that. nord uses dupeiran001/nord.nvim because it is the only Nord port
#: with a light variant; shaunsingh/nord.nvim is the better known one but is
#: dark-only, which would leave nord-light borrowing another family.
#:
#: An empty string would mean "no Neovim port wired up" and nvim would fall
#: back to Tokyo Night for that flavour. All 21 are mapped today.
NVIM_SCHEMES = {
    ("tokyonight", "night"): "tokyonight-night",
    ("tokyonight", "storm"): "tokyonight-storm",
    ("tokyonight", "moon"): "tokyonight-moon",
    ("tokyonight", "day"): "tokyonight-day",
    ("catppuccin", "latte"): "catppuccin-latte",
    ("catppuccin", "frappe"): "catppuccin-frappe",
    ("catppuccin", "macchiato"): "catppuccin-macchiato",
    ("catppuccin", "mocha"): "catppuccin-mocha",
    ("cyberdream", "dark"): "cyberdream",
    ("cyberdream", "light"): "cyberdream-light",
    ("rose-pine", "main"): "rose-pine-main",
    ("rose-pine", "moon"): "rose-pine-moon",
    ("rose-pine", "dawn"): "rose-pine-dawn",
    ("gruvbox", "dark"): "gruvbox",
    ("gruvbox", "light"): "gruvbox",
    ("solarized", "dark"): "solarized",
    ("solarized", "light"): "solarized",
    ("everforest", "dark"): "everforest",
    ("everforest", "light"): "everforest",
    ("nord", "nord"): "nord",
    ("nord", "light"): "nord",
}


def render_palette(family, flavour, mode, source_name, names, roles, source) -> str:
    L = [
        f"# {names['display']}",
        "#",
        "# GENERATED by themes/palettes.py -- do not edit by hand.",
        f"# Hex values read from {source}.",
        "# To change a colour, change that source theme (or ROLE_OVERRIDES in the",
        "# script); to change a tool's identifier, edit the names table there.",
        "",
        f'family      = "{family}"',
        f'flavour     = "{flavour}"',
        f'name        = "{flavour}"',
        f'display     = "{names["display"]}"',
        f'mode        = "{mode}"',
        # vim.o.background equivalent, and the Neovim colourscheme name that
        # renders this flavour. Empty nvim_scheme means "no Neovim port wired
        # up", which today never happens -- see NVIM_SCHEMES.
        f'background  = "{mode}"',
        f'nvim_scheme = "{NVIM_SCHEMES.get((family, flavour), "")}"',
        "",
        "# --- per-tool identifiers ---",
    ]
    for k in ("ghostty", "bat", "eza_dir", "fzf", "gitui", "lazygit", "yazi"):
        L.append(f'{k:11s} = "{names[k]}"')
    cp = names.get("catppuccin")
    # TOML has no null, so an absent catppuccin flavour is the empty string,
    # meaning "gen.sh must synthesise a @thm_* palette for this flavour".
    L.append(f'catppuccin  = "{cp}"' if cp else 'catppuccin  = ""')
    L.append("")
    L.append("# --- colours ---")
    for k in DEFAULT_ORDER:
        if k in roles:
            L.append(f'{k:13s} = "{roles[k]}"')
    for k in ("cursor", "selection"):
        L.append(f'{k:13s} = "{roles[k]}"')
    return "\n".join(L) + "\n"


def main():
    check = "--check" in sys.argv
    if "--list" in sys.argv:
        for fam, fl in FAMILIES.items():
            for f, (mode, src, _) in fl.items():
                print(f"{fam:12s} {f:11s} {mode:6s} {src}")
        return 0

    PALETTE_DIR.mkdir(parents=True, exist_ok=True)
    GEN_DIR.mkdir(parents=True, exist_ok=True)

    written, stale = 0, []
    manifest = []

    for family, flavours in FAMILIES.items():
        for flavour, (mode, source_name, names) in flavours.items():
            src = find_source(source_name)
            theme = parse_theme(src)
            # Derive first (this supplies cursor/selection from the terminal
            # theme), then let the author's exact table win for the semantic
            # roles and any family-specific override win over both.
            roles = derive_roles(theme)
            if family == "tokyonight":
                roles.update(TOKYONIGHT_EXACT[flavour])
            roles.update(ROLE_OVERRIDES.get((family, flavour), {}))

            # Install the Ghostty theme under the name `theme = <x>` expects.
            # This is a byte copy of the source we just read the palette from,
            # so the terminal and the preview can never disagree. It is why no
            # family needs a hand-written ghostty file.
            gname = names["ghostty"]
            gdest = REPO / "ghostty" / "themes" / gname
            gtext = src.read_text()
            gold = gdest.read_text() if gdest.exists() else None
            if gold != gtext:
                if check:
                    stale.append(f"ghostty/themes/{gname}")
                else:
                    gdest.parent.mkdir(parents=True, exist_ok=True)
                    gdest.write_text(gtext)

            rel = SOURCE_LABELS.get(source_name, f"ghostty:{source_name}")
            out = PALETTE_DIR / f"{family}-{flavour}.toml"
            new = render_palette(family, flavour, mode, source_name, names, roles, rel)
            old = out.read_text() if out.exists() else None
            if old != new:
                if check:
                    stale.append(out.name)
                else:
                    out.write_text(new)
                    written += 1

            manifest.append(dict(family=family, flavour=flavour, mode=mode,
                                 display=names["display"],
                                 nvim_scheme=NVIM_SCHEMES.get((family, flavour), ""),
                                 **{
                                     k: names[k] for k in
                                     ("ghostty", "bat", "eza_dir", "fzf", "gitui",
                                      "lazygit", "yazi", "catppuccin")
                                 }))

    # manifest consumed by zsh/theme.zsh: replaces per-flavour case statements
    mlines = [
        "# GENERATED by themes/palettes.py -- do not edit by hand.",
        "# Flavour table sourced by zsh/theme.zsh for the picker and for",
        "# resolving a flavour to the file each tool should load.",
        "#",
        "# TN_BAT / TN_GHOSTTY are NAMES (bat's registry key and ghostty's",
        "# `theme =` value); every other TN_* is a repo-relative PATH.",
        "",
        "typeset -ga TN_FLAVOURS=(",
    ]
    for m in manifest:
        mlines.append(f"  {m['family']}-{m['flavour']}")
    mlines += [
        ")",   # <- closes TN_FLAVOURS; without this zsh reports a parse error
        "",
        "typeset -gA TN_MODE TN_DISPLAY TN_BAT TN_GHOSTTY TN_EZA TN_FZF TN_GITUI TN_LAZYGIT TN_YAZI TN_CATPPUCCIN TN_NVIM",
        "",
    ]
    for m in manifest:
        key = f"{m['family']}-{m['flavour']}"
        mlines.append(f"TN_MODE[{key}]={m['mode']}")
        mlines.append(f"TN_DISPLAY[{key}]='{m['display']}'")
        mlines.append(f"TN_BAT[{key}]='{m['bat']}'")
        mlines.append(f"TN_GHOSTTY[{key}]='{m['ghostty']}'")
        # Repo-relative PATHS for the file-backed tools. Encoding the layout
        # here (rather than bare basenames) keeps every path decision in one
        # place: fzf nests scripts under a family directory, gitui uses a
        # theme-<flavour> filename, the rest use their flavour id verbatim.
        mlines.append(f"TN_EZA[{key}]='eza/{m['eza_dir']}'")
        mlines.append(f"TN_FZF[{key}]='fzf/themes/{m['family']}/{m['fzf']}.sh'")
        mlines.append(f"TN_GITUI[{key}]='gitui/theme-{key}.ron'")
        mlines.append(f"TN_LAZYGIT[{key}]='lazygit/{m['lazygit']}.yml'")
        mlines.append(f"TN_YAZI[{key}]='yazi/flavors/{m['yazi']}.yazi'")
        mlines.append(f"TN_CATPPUCCIN[{key}]='{m['catppuccin'] or ''}'")
        # The Neovim colourscheme NAME (not a path): nvim resolves it itself by
        # reading the palette TOML, so this copy exists for the picker's
        # "which tools have an artifact" line and for `theme status`.
        mlines.append(f"TN_NVIM[{key}]='{m['nvim_scheme']}'")

    mpath = GEN_DIR / "manifest.zsh"
    mtext = "\n".join(mlines) + "\n"
    if mpath.exists() and mpath.read_text() == mtext:
        pass
    elif check:
        stale.append("manifest.zsh")
    else:
        mpath.write_text(mtext)
        written += 1

    # Plain newline-separated list for gen.sh: it runs under bash 3.2, which
    # has no associative arrays and so cannot source the zsh manifest.
    fl_path = GEN_DIR / "flavours.txt"
    fl_text = "\n".join(f"{m['family']}-{m['flavour']}" for m in manifest) + "\n"
    if fl_path.exists() and fl_path.read_text() == fl_text:
        pass
    elif check:
        stale.append("flavours.txt")
    else:
        fl_path.write_text(fl_text)
        written += 1

    if check:
        if stale:
            print("STALE: " + ", ".join(stale))
            return 1
        print(f"all {len(manifest)} palettes current")
        return 0

    print(f"{written} file(s) written ({len(manifest)} flavours)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
