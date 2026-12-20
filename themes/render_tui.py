#!/usr/bin/env python3
"""Render the DeepSeek Harness TUI's themes from the active light and dark slots.

The TUI (`dsh --profile dsh-tui`) is the one program in the stack that cannot be
themed by pointing it at a file it already reads. Two things stand in the way.

First, it decides light-or-dark from a single OSC 11 background query sent at
startup with a 400 ms timeout, and every failure path lands on its DARK palette
-- no querier, timeout, or a reply that is not a colour. Nothing answers OSC 11
inside Neovim's :terminal or under this tmux setup, so the query always fails
and the TUI always paints its dark palette, which is near-white text on a light
background. `zsh/theme.zsh` writes ~/.dsh-tui/theme.json to force the right
half; this script writes the palettes that file names.

Second, the built-in light palette's own chrome is low contrast on white:
`promptBorder` is #ABC2EC (a pale blue), `subtle` is #A6ADBA and `inactive` is
#8991A0. Those are the colours of the input-box border and the hint text. Rather
than accept them, the two halves are rendered from the flavour each slot holds,
so the TUI uses the same palette as Ghostty, tmux, nvim, bat and the rest.

The theme file shape is `{"base": ..., "name": ..., "colors": {...}}`, matching
`parseCustomTheme` in the package's lib/bundle/chunks/chunk-7NRAMAZU.js: `base`
is required and must be `light`, `dark` or `dark-ansi`; `name` must equal the
file stem for `loadCustomTheme` to find it; and every entry in `colors` is
validated against `normalizeThemeKey`, which accepts only keys that already
exist in the built-in `darkTheme`. Unknown keys are skipped with a warning, so
only keys from that palette are emitted here.

Usage:
    python3 themes/render_tui.py            # write both themes
    python3 themes/render_tui.py --check    # report staleness, change nothing
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PALETTE_DIR = REPO / "themes" / "palette"
STATE_DIR = Path(
    os.environ.get("XDG_STATE_HOME", str(Path.home() / ".local" / "state"))
) / "theme"

# Where the TUI looks: CUSTOM_THEME_DIR = join(DATA_DIR, "themes") with DATA_DIR
# = ~/.dsh-tui, and each theme is read as <dir>/<name>.json.
TUI_DIR = Path.home() / ".dsh-tui"
TUI_THEME_DIR = TUI_DIR / "themes"

# The two themes are named by the half they serve, not by the flavour, because
# these names are also what ~/.dsh-tui/theme.json writes and what `theme` writes
# on every switch. The flavour goes in `displayName` so /theme shows which one
# is behind the name.
NAMES = {"light": "dotfiles-light", "dark": "dotfiles-dark"}
BASES = {"light": "light", "dark": "dark"}

# Role -> TUI colour keys. Every key here exists in the built-in darkTheme (81
# keys) and so passes normalizeThemeKey. Keys deliberately NOT overridden keep
# the built-in value from `base`: the warm neutral panel fills (diffAdded,
# diffRemoved, presentCard*, messageActionsBackground, memoryBackgroundColor,
# bashMessageBackgroundColor), the shimmer duplicates whose base colour is
# already overridden, and the mascot.
COLOUR_MAP = {
    "text": "fg",
    "syntaxVariable": "fg",
    "subagentDescription": "fg",
    "inactive": "fg_gutter",
    "syntaxPunctuation": "fg_gutter",
    "syntaxOperator": "fg_gutter",
    "subagentModel": "fg_gutter",
    "subagentElapsed": "fg_gutter",
    "inactiveShimmer": "dark3",
    "subtle": "dark5",
    "syntaxComment": "comment",
    "promptBorder": "blue",
    "promptBorderShimmer": "cyan",
    "accent": "blue",
    "activity": "blue",
    "permission": "blue",
    "suggestion": "blue",
    "ide": "blue",
    "professionalBlue": "blue",
    "ignition": "blue",
    "background": "blue",
    "subagentToolName": "blue",
    "subagentStatusRunning": "blue",
    "syntaxKeyword": "blue",
    "toolDotWeb": "blue",
    "remember": "blue2",
    "bashBorder": "magenta",
    "merged": "purple",
    "autoAccept": "purple",
    "syntaxType": "purple",
    "toolDotWrite": "purple",
    "subagentBullet": "magenta",
    "syntaxConstant": "magenta",
    "planMode": "green",
    "success": "green",
    "syntaxString": "green",
    "toolDotExec": "green",
    "subagentStatusCompleted": "green",
    "error": "red",
    "subagentStatusFailed": "red",
    "toolDotTask": "red",
    "warning": "yellow",
    "chromeYellow": "yellow",
    "toolNameMutate": "orange",
    "fastMode": "orange",
    "syntaxNumber": "orange",
    "toolNameExec": "cyan",
    "syntaxFunction": "cyan",
    "toolDotRead": "cyan",
    "rate_limit_fill": "blue",
    "inputBackground": "bg_highlight",
    "toolCardBackgroundDim": "bg_highlight",
    "toolCardBackground": "bg",
    "selectionBg": "bg_dark",
    "userMessageBackgroundHover": "bg_dark",
}

# Keys whose value is read as text, so their contrast against the canvas is what
# decides whether the TUI is legible. Used by --check to warn rather than to
# refuse: a flavour is allowed to be soft, but a regression should be visible.
READABILITY_KEYS = (
    "text",
    "inactive",
    "subtle",
    "syntaxComment",
    "syntaxPunctuation",
    "syntaxOperator",
    "subagentModel",
    "subagentElapsed",
)
MIN_CONTRAST = 3.0

# The palette roles are shared with the rest of the stack, where `comment` and
# `fg_gutter` are deliberately low contrast because they draw borders and
# dividers rather than words. Tokyo Night's are especially dim -- storm's
# fg_gutter is #3b4261, which is 1.48:1 on its own #24283b -- and the TUI uses
# those same roles for hint text, so the raw value is not good enough.
#
# Rather than substitute an unrelated grey, each text colour is blended toward
# the flavour's own foreground until it clears a target, which keeps the hue and
# only moves the lightness. `blend(a, b, w)` keeps `w` of `a`, matching the
# palette generator's own convention (themes/palettes.py).
TEXT_TARGET = 4.5
SECONDARY_TARGET = 3.5
TEXT_KEYS = {"text", "syntaxVariable", "subagentDescription"}
# Keys that are painted as fills rather than read as words, so a low ratio
# against the canvas is correct and must not be "corrected".
FILL_KEYS = {
    "background",
    "inputBackground",
    "toolCardBackground",
    "toolCardBackgroundDim",
    "selectionBg",
    "userMessageBackgroundHover",
    "rate_limit_fill",
}


def read_palette(flavour: str) -> dict[str, str]:
    """Parse `key = "value"` lines. The palettes are flat, so this is the whole
    format."""
    path = PALETTE_DIR / f"{flavour}.toml"
    if not path.is_file():
        raise SystemExit(f"render_tui: no palette for flavour {flavour!r} ({path})")
    values: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if "=" not in line or line.lstrip().startswith("#"):
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"')
        if key and value:
            values[key] = value
    return values


def read_slot(name: str) -> str | None:
    path = STATE_DIR / name
    if not path.is_file():
        return None
    flavour = path.read_text(encoding="utf-8").strip()
    return flavour or None


def rgb(hexcolour: str) -> tuple[float, float, float]:
    h = hexcolour.lstrip("#")
    return tuple(int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))  # type: ignore[return-value]


def relative_luminance(hexcolour: str) -> float:
    """WCAG relative luminance, which is what the contrast ratio is built from."""

    def channel(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (channel(c) for c in rgb(hexcolour))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def contrast(a: str, b: str) -> float:
    la, lb = relative_luminance(a), relative_luminance(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)


def blend(a: str, b: str, keep_a: float) -> str:
    """`keep_a` is how much of `a` survives, so 1.0 is all of `a`."""
    ra, ga, ba = rgb(a)
    rb, gb, bb = rgb(b)
    out = (
        ra * keep_a + rb * (1 - keep_a),
        ga * keep_a + gb * (1 - keep_a),
        ba * keep_a + bb * (1 - keep_a),
    )
    return "#" + "".join(f"{round(c * 255):02x}" for c in out)


def ensure_contrast(colour: str, canvas: str, toward: str, target: float) -> str:
    """Return `colour`, or the same hue pushed toward `toward` until it clears
    `target` against `canvas`.

    The search is a bisection on the blend weight, 16 steps, and it stops at the
    last weight that is still AT OR UNDER the target -- the same shape as
    `clamp_contrast` in nvim/lua/config/theme-highlights.lua, including the
    direction of the two branches: contrast rises with the weight, so a ratio
    above the target must lower the upper bound, not raise the lower one.
    """
    if contrast(colour, canvas) >= target:
        return colour
    lo, hi = 0.0, 1.0
    if contrast(toward, canvas) < target:
        return toward
    for _ in range(16):
        mid = (lo + hi) / 2
        if contrast(blend(toward, colour, mid), canvas) > target:
            hi = mid
        else:
            lo = mid
    return blend(toward, colour, lo)


def build(mode: str, flavour: str, palette: dict[str, str]) -> dict:
    """Compose the theme document for one half."""
    canvas = palette["bg"]
    missing = sorted({role for role in COLOUR_MAP.values() if role not in palette})
    if missing:
        raise SystemExit(
            f"render_tui: palette {flavour!r} has no {', '.join(missing)}"
        )
    colours = {}
    adjustments = []
    for key, role in sorted(COLOUR_MAP.items()):
        value = palette[role].lower()
        if key not in FILL_KEYS:
            target = (
                TEXT_TARGET if key in TEXT_KEYS else SECONDARY_TARGET
            )
            fixed = ensure_contrast(value, canvas, palette["fg"].lower(), target)
            if fixed != value:
                adjustments.append((key, value, fixed))
                value = fixed
        colours[key] = value
    return {
        "base": BASES[mode],
        "name": NAMES[mode],
        "displayName": f"{palette['display']} ({mode})",
        "_comment": (
            "Generated by themes/render_tui.py from themes/palette/"
            f"{flavour}.toml -- do not edit; rerun after `theme`."
        ),
        "_canvas": canvas,
        "_adjustments": adjustments,
        "colors": colours,
    }


def serialise(doc: dict) -> str:
    """Hand-rolled so the two underscore fields can carry a note the parser
    ignores (parseCustomTheme only reads base, name, displayName and colors)."""
    lines = ["{"]
    lines.append(f'  "base": "{doc["base"]}",')
    lines.append(f'  "name": "{doc["name"]}",')
    lines.append(f'  "displayName": "{doc["displayName"]}",')
    lines.append(f'  "_comment": "{doc["_comment"]}",')
    lines.append(f'  "_canvas": "{doc["_canvas"]}",')
    if doc["_adjustments"]:
        notes = ", ".join(
            f"{key} {old}->{new}" for key, old, new in doc["_adjustments"]
        )
        lines.append(f'  "_contrast_fixes": "{notes}",')
    lines.append('  "colors": {')
    items = list(doc["colors"].items())
    for i, (key, value) in enumerate(items):
        comma = "," if i < len(items) - 1 else ""
        lines.append(f'    "{key}": "{value}"{comma}')
    lines.append("  }")
    lines.append("}")
    return "\n".join(lines) + "\n"


def report(mode: str, flavour: str, doc: dict) -> None:
    canvas = doc["_canvas"]
    ratios = [
        (key, doc["colors"][key], contrast(doc["colors"][key], canvas))
        for key in READABILITY_KEYS
    ]
    print(f"{NAMES[mode]}: {flavour} on {canvas}")
    for key, value, ratio in ratios:
        flag = "  <-- below target" if ratio < MIN_CONTRAST else ""
        print(f"    {key:20s} {value}  {ratio:5.2f}:1{flag}")
    print(
        f"    promptBorder        {doc['colors']['promptBorder']}"
        f"  {contrast(doc['colors']['promptBorder'], canvas):5.2f}:1"
    )
    for key, old, new in doc["_adjustments"]:
        print(f"    adjusted {key}: {old} -> {new}")


def main() -> int:
    check = "--check" in sys.argv[1:]
    state_light = read_slot("light")
    state_dark = read_slot("dark")
    if not state_light or not state_dark:
        raise SystemExit(
            "render_tui: the light and dark slots are not both set; run `theme` first"
        )

    TUI_THEME_DIR.mkdir(parents=True, exist_ok=True)
    stale: list[str] = []
    for mode, flavour in (("light", state_light), ("dark", state_dark)):
        doc = build(mode, flavour, read_palette(flavour))
        text = serialise(doc)
        path = TUI_THEME_DIR / f"{NAMES[mode]}.json"
        if check:
            current = path.read_text(encoding="utf-8") if path.is_file() else None
            if current != text:
                stale.append(str(path))
        else:
            path.write_text(text, encoding="utf-8")
        report(mode, flavour, doc)

    if check:
        if stale:
            print(f"stale: {', '.join(stale)}")
            return 1
        print("tui themes current")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
