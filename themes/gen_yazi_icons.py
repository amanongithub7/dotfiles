#!/usr/bin/env python3
"""
Recolour yazi's built-in file icons into the active TokyoNight palette.

Yazi's icons come from its compiled-in preset `[icon]` table (725 entries, all
Material/brand hexes), so a theme that does not override them keeps Material
colours. folke ships no yazi icon port, so there is nothing to vendor per
flavour -- the icons have to be recoloured.

The mapping keeps HUE and takes everything else from the palette: a red icon
becomes TokyoNight red, a blue one TokyoNight blue. That keeps icons
recognisable by colour family while making them part of the theme. Near-grey
colours keep their lightness polarity and map to `fg` or `comment`, because
forcing them onto an accent would tint black text.

Output goes into `yazi/theme.toml`, not into a flavour: yazi merges the user
theme over the flavour and the user theme always wins, so one generated block
covers every flavour instead of 21 copies of a 740-line table.

Usage:
    python3 gen_yazi_icons.py            # write into yazi/theme.toml
    python3 gen_yazi_icons.py --check    # exit 1 if stale
    python3 gen_yazi_icons.py --dry-run  # print the block
"""

from __future__ import annotations

import colorsys
import os
import re
import sys
import tomllib
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
PALETTE = HERE / "palette"
PRESET = HERE / "vendor" / "yazi" / "icon-preset.toml"
THEME = REPO / "yazi" / "theme.toml"

BEGIN = "# >>> GENERATED ICONS by themes/gen_yazi_icons.py -- do not edit by hand"
END = "# <<< GENERATED ICONS"

# Accent roles, in the order used for hue matching.
ACCENTS = ["red", "orange", "yellow", "green", "teal", "cyan", "blue", "purple", "magenta"]

HEX = re.compile(r"#[0-9a-fA-F]{6}")


def active_palette() -> dict:
    """Palette of the slot matching the current macOS appearance."""
    state = Path(os.environ.get("XDG_STATE_HOME", Path.home() / ".local" / "state")) / "theme"
    dark = os.popen("defaults read -g AppleInterfaceStyle 2>/dev/null").read().strip() == "Dark"
    slot = "dark" if dark else "light"
    default = "tokyonight-night" if dark else "tokyonight-day"

    name = default
    p = state / slot
    if p.exists():
        cand = p.read_text().strip()
        if (PALETTE / f"{cand}.toml").exists():
            name = cand

    with open(PALETTE / f"{name}.toml", "rb") as fh:
        return tomllib.load(fh)


def hsl(hexs: str) -> tuple[float, float, float]:
    h = hexs.lstrip("#")
    r, g, b = (int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))
    hh, light, ss = colorsys.rgb_to_hls(r, g, b)
    return hh * 360, ss, light


def hue_gap(a: float, b: float) -> float:
    d = abs(a - b) % 360
    return min(d, 360 - d)


def build(pal: dict) -> str:
    role_hue = {k: hsl(pal[k])[0] for k in ACCENTS if k in pal}
    cache: dict[str, str] = {}

    def remap(m: re.Match) -> str:
        c = m.group(0).lower()
        if c in cache:
            return cache[c]
        hue, sat, light = hsl(c)
        if sat < 0.12:
            # neutral: preserve lightness polarity rather than tinting it
            out = pal["fg"] if light > 0.5 else pal["comment"]
        else:
            best = min(role_hue, key=lambda r: hue_gap(hue, role_hue[r]))
            out = pal[best]
        cache[c] = out
        return out

    text = PRESET.read_text()
    # only touch the [icon] table's own literals
    i = text.index("[icon]")
    head, body = text[:i], text[i:]
    return head + HEX.sub(remap, body)


def splice(theme: str, block: str) -> str:
    """Replace the generated region, or append it if there is none yet."""
    if BEGIN in theme and END in theme:
        pre = theme[: theme.index(BEGIN)].rstrip("\n")
        post = theme[theme.index(END) + len(END):].lstrip("\n")
        return f"{pre}\n\n{block.rstrip()}\n{post}".rstrip("\n") + "\n"
    return theme.rstrip("\n") + "\n\n" + block.rstrip() + "\n"


def main() -> int:
    pal = active_palette()
    block = f"{BEGIN}\n" + build(pal) + f"{END}\n\n"

    if "--dry-run" in sys.argv:
        sys.stdout.write(block)
        return 0

    current = THEME.read_text() if THEME.exists() else ""
    new = splice(current, block)

    if "--check" in sys.argv:
        if new != current:
            print("STALE: yazi/theme.toml icon block")
            return 1
        print("yazi icon colours current")
        return 0

    if new != current:
        THEME.write_text(new)
        print("yazi icons recoloured for the active palette")
    else:
        print("yazi icons already current")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
