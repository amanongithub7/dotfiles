#!/usr/bin/env python3
"""
Generate the Tokyo Night palettes for Zotero's userChrome.css / userContent.css.

There is no upstream Tokyo Night port for Zotero, so these stylesheets are
hand-authored (as they were for cyberdream). What this script does is the part
that must not drift: it rewrites every colour literal inside the dark and light
blocks from the cyberdream palette to the Tokyo Night equivalent, keeping the
hand-authored selectors, comments and structure intact.

Usage:
    python3 gen_zotero.py            # rewrite the two stylesheets in place
    python3 gen_zotero.py --check    # report colour literals with no mapping

The colour maps below are the whole story; everything else is mechanical. Where
a cyberdream value was itself a derived blend with no Tokyo Night counterpart,
the mapping says so and the replacement is a blend of two palette colours.
"""

import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
ZOTERO = REPO / "zotero"

# --- Tokyo Night palettes (must match themes/palette/*.toml) -----------------
NIGHT = {
    "bg": "#1a1b26", "bg_dark": "#16161e", "bg_dark1": "#0C0E14",
    "bg_highlight": "#292e42", "fg": "#c0caf5", "fg_dark": "#a9b1d6",
    "terminal_black": "#414868", "comment": "#565f89", "dark3": "#545c7e",
    "dark5": "#737aa2", "blue": "#7aa2f7", "cyan": "#7dcfff", "green": "#9ece6a",
    "green1": "#73daca", "magenta": "#bb9af7", "orange": "#ff9e64",
    "purple": "#9d7cd8", "red": "#f7768e", "red1": "#db4b4b", "teal": "#1abc9c",
    "yellow": "#e0af68", "blue5": "#89ddff",
}
DAY = {
    "bg": "#e1e2e7", "bg_dark": "#d0d5e3", "bg_dark1": "#c1c9df",
    "bg_highlight": "#c4c8da", "fg": "#3760bf", "fg_dark": "#6172b0",
    "terminal_black": "#a1a6c5", "comment": "#848cb5", "dark3": "#8990b3",
    "dark5": "#68709a", "blue": "#2e7de9", "cyan": "#007197", "green": "#587539",
    "green1": "#387068", "magenta": "#9854f1", "orange": "#b15c00",
    "purple": "#7847bd", "red": "#f52a65", "red1": "#c64343", "teal": "#118c74",
    "yellow": "#8c6c3e", "blue5": "#006a83",
}


def blend(a: str, b: str, weight: float) -> str:
    """`weight` is how much of `a` survives (1.0 = all a), over `b`."""
    a = a.lstrip("#"); b = b.lstrip("#")
    out = []
    for i in (0, 2, 4):
        x = int(a[i:i + 2], 16)
        y = int(b[i:i + 2], 16)
        out.append(int(round(x * weight + y * (1 - weight))))
    return "#%02x%02x%02x" % tuple(out)


# --- cyberdream -> Tokyo Night, dark ----------------------------------------
# value: palette key, or a callable taking the palette
DARK_MAP = {
    # surfaces
    "#16181a": "bg",                       # base background
    "#1b1e21": "bg_dark",                  # sidepane / toolbar
    "#1c1f23": lambda p: blend(p["bg"], p["bg_dark"], 0.5),
    "#1f2327": "bg_highlight",             # quinary-on-background
    "#23272c": "bg_highlight",
    "#262b31": "terminal_black",           # between surface and button
    "#2a2e33": "terminal_black",           # button
    "#2b3036": "terminal_black",
    "#2f343a": "comment",                  # pane divider
    "#3c4048": "comment",                  # scrollbar / bg_highlight
    # foregrounds
    "#ffffff": "fg",
    "#c8ccd4": "fg_dark",                  # control text
    "#6b7280": "dark5",                    # muted grey
    "#996b6f": "dark3",                    # desaturated red-brown
    "#c98a5e": "yellow",                   # desaturated orange
    # accents
    "#ff6e5e": "red",
    "#ff9d5e": "orange",
    "#f1ff5e": "yellow",
    "#5eff6c": "green",
    "#5ef1c8": "green1",
    "#5ef1ff": "cyan",
    "#5ea1ff": "blue",
    "#4d84ff": "blue",
    "#7c8cff": lambda p: blend(p["blue"], p["magenta"], 0.6),
    "#bd5eff": "magenta",
    "#d05eff": "purple",
    "#272727": "bg_dark1",                 # pdf.js viewer hardcoded dark
}

# --- cyberdream -> Tokyo Night, light ---------------------------------------
LIGHT_MAP = {
    # surfaces
    "#ffffff": "bg",
    "#f7f8f9": lambda p: blend(p["bg"], p["bg_highlight"], 0.25),
    "#f4f5f7": lambda p: blend(p["bg"], p["bg_highlight"], 0.3),
    "#f2f3f5": "bg_dark",
    "#f2f2f2": "bg_dark",                  # pdf.js viewer hardcoded light
    "#eef0f2": lambda p: blend(p["bg"], p["bg_highlight"], 0.5),
    "#e9ebee": "bg_highlight",
    "#e2e5e9": "bg_highlight",
    "#dde0e4": "bg_dark1",
    "#dce0e5": "bg_dark1",
    "#c2c6cc": "terminal_black",
    "#8c8fa1": "dark5",                    # muted grey
    # foregrounds
    "#16181a": "fg",
    "#996b6f": "dark3",
    "#a0522d": "orange",                   # dark orange
    # accents
    "#d11500": "red",
    "#b25a00": "orange",
    "#997b00": "yellow",
    "#008b0c": "green",
    "#008c99": "cyan",
    "#0057d1": "blue",
    "#3b3bd1": "purple",
    "#a018ff": "magenta",
}

HEX = re.compile(r"#([0-9a-fA-F]{6})\b")
RGBFN = re.compile(r"\brgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)([^)]*)\)")


def rewrite_block(text: str, mapping: dict, palette: dict):
    """Replace every colour literal in `text`. Returns (new_text, unmapped)."""
    unmapped = []

    def sub_hex(m):
        raw = "#" + m.group(1)
        key = raw.lower()
        # try both cases
        for candidate in (raw, key):
            if candidate in mapping:
                target = mapping[candidate]
                resolved = target(palette) if callable(target) else palette[target]
                return resolved
        unmapped.append(raw)
        return raw

    def sub_rgbfn(m):
        r, g, b, rest = m.group(1), m.group(2), m.group(3), m.group(4)
        raw = "#%02x%02x%02x" % (int(r), int(g), int(b))
        key = raw.lower()
        for candidate in (raw, key):
            if candidate in mapping:
                target = mapping[candidate]
                resolved = target(palette) if callable(target) else palette[target]
                rr, gg, bb = (int(resolved.lstrip("#")[i:i + 2], 16) for i in (0, 2, 4))
                return "rgba(%d, %d, %d%s)" % (rr, gg, bb, rest)
        # rgba() wrappers around a mapped base colour keep their alpha
        return m.group(0)

    out = HEX.sub(sub_hex, text)
    out = RGBFN.sub(sub_rgbfn, out)
    return out, unmapped


def process(path: Path, dark_span, light_span, check: bool):
    src = path.read_text()
    lines = src.split("\n")

    def span_text(span):
        a, b = span
        return "\n".join(lines[a - 1:b])

    all_unmapped = []
    for span, mapping, palette, label in (
        (dark_span, DARK_MAP, NIGHT, "dark"),
        (light_span, LIGHT_MAP, DAY, "light"),
    ):
        before = span_text(span)
        after, unmapped = rewrite_block(before, mapping, palette)
        all_unmapped.extend((label, u) for u in unmapped)
        a, b = span
        lines[a - 1:b] = after.split("\n")

    out = "\n".join(lines)
    if check:
        return all_unmapped, False
    if out != src:
        path.write_text(out)
        return all_unmapped, True
    return all_unmapped, False


def main():
    check = "--check" in sys.argv

    # 1-based inclusive line spans of the two palette blocks in each file.
    targets = [
        (ZOTERO / "userChrome.css", (22, 108), (112, 198)),
        (ZOTERO / "userContent.css", (17, 83), (87, 153)),
    ]

    total_unmapped = []
    for path, dark, light in targets:
        unmapped, wrote = process(path, dark, light, check)
        total_unmapped.extend((path.name, label, val) for label, val in unmapped)
        status = "rewrote" if wrote else ("would rewrite" if check else "unchanged")
        print(f"{path.name}: {status}")

    if total_unmapped:
        print("\nunmapped colour literals (left as-is; add a mapping):")
        seen = set()
        for name, label, val in total_unmapped:
            key = (name, label, val)
            if key in seen:
                continue
            seen.add(key)
            print(f"  {name} [{label}] {val}")
        return 1
    print("\nall colour literals mapped")
    return 0


if __name__ == "__main__":
    sys.exit(main())
