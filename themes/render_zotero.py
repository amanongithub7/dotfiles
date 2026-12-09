#!/usr/bin/env python3
"""
Render Zotero's stylesheets from the two active theme slots.

Zotero already follows light/dark on its own: the stylesheets are split into
`@media (prefers-color-scheme: dark)` and `(light)` blocks, and Zotero drives
those from the OS appearance. That is why `theme` historically did not touch it.

What it could NOT do is follow a different *family*. Both blocks had TokyoNight
hex baked in, so choosing catppuccin left Zotero on TokyoNight forever.

This renders the stylesheets from the light and dark slots instead, by remapping
every colour literal in the template through the same role logic used for the
other tools. The output is still one file with two media blocks -- Zotero keeps
choosing between them; we only change what colours are in them.

Zotero loads userChrome.css at startup, so a restart (or Tools > Developer >
Reload `chrome`) is needed afterwards. There is no automation hook for that.

Usage:
    python3 render_zotero.py            # render from the current slots
    python3 render_zotero.py --verify   # identity check against the template
    python3 render_zotero.py --check    # exit 1 if output is stale
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from render_tools import load, render  # noqa: E402  (shared remap logic)

HERE = Path(__file__).resolve().parent
REPO = HERE.parent
TEMPLATE = HERE / "zotero-template"
ZOTERO = REPO / "zotero"

# The two stylesheets select their light/dark halves differently: userChrome
# is a chrome document and uses media queries, userContent styles the PDF
# reader and is scoped to an attribute Zotero sets on <html>.
MARKERS = {
    "userChrome.css": ("@media (prefers-color-scheme: dark)",
                       "@media (prefers-color-scheme: light)"),
    "userContent.css": (':root[data-color-scheme="dark"]',
                        ':root[data-color-scheme="light"]'),
}

# The template was authored against TokyoNight, so its dark block speaks
# "night" and its light block speaks "day".
TEMPLATE_DARK = "tokyonight-night"
TEMPLATE_LIGHT = "tokyonight-day"


def state() -> tuple[str, str]:
    """The two active slots, falling back to the TokyoNight defaults."""
    base = Path(__import__("os").environ.get(
        "XDG_STATE_HOME", Path.home() / ".local" / "state")) / "theme"

    def slot(name: str, default: str) -> str:
        p = base / name
        if p.exists():
            v = p.read_text().strip()
            if (HERE / "palette" / f"{v}.toml").exists():
                return v
        return default

    return slot("light", "tokyonight-day"), slot("dark", "tokyonight-night")


def runs(text: str, name: str) -> tuple[str, list[tuple[str, str]]]:
    """(header, [(scheme, chunk), ...]) for a stylesheet.

    Every marker in the file opens a run, and that run belongs to the scheme
    whose marker opened it. This cannot be a fixed three-way split, because
    userContent.css opens a SECOND pair of markers after the light block for
    the PDF viewer surrounds. Cutting at the first light marker (which is what
    this used to do) puts those trailing overrides inside the light run, so the
    dark one gets rendered with the light palette -- which is how the reader
    ended up with a bright aqua backdrop, and why the value looked like a
    colour from a palette that was not even active.
    """
    dark_mark, light_mark = MARKERS[name]
    found: list[tuple[int, str]] = []
    for mark, scheme in ((dark_mark, "dark"), (light_mark, "light")):
        at = text.find(mark)
        while at != -1:
            found.append((at, scheme))
            at = text.find(mark, at + len(mark))
    if not found:
        return text, []
    found.sort()
    head = text[: found[0][0]]
    out: list[tuple[str, str]] = []
    for i, (at, scheme) in enumerate(found):
        end = found[i + 1][0] if i + 1 < len(found) else len(text)
        out.append((scheme, text[at:end]))
    return head, out


def render_stylesheet(text: str, light_pal: dict, dark_pal: dict, name: str) -> str:
    t_dark = load(TEMPLATE_DARK)
    t_light = load(TEMPLATE_LIGHT)
    head, chunks = runs(text, name)
    # Each run is remapped against its own reference palette, so a light run
    # never picks up a dark role and vice versa.
    body = "".join(
        render(chunk, t_dark if scheme == "dark" else t_light,
               dark_pal if scheme == "dark" else light_pal)
        for scheme, chunk in chunks
    )
    return head + body


def main() -> int:
    check = "--check" in sys.argv

    if "--verify" in sys.argv:
        # Identity test: rendering with the template's own palettes must
        # reproduce it, except for colour literals that are blends of several
        # roles (those have no exact role to map back to and are reported).
        import re
        from render_tools import ROLE_KEYS
        hexre = re.compile(r"#[0-9a-fA-F]{6}")
        rc = 0
        for name in ("userChrome.css", "userContent.css"):
            tpl = (TEMPLATE / name).read_text()
            out = render_stylesheet(tpl, load(TEMPLATE_LIGHT), load(TEMPLATE_DARK), name)
            if out == tpl:
                print(f"  {name:18s} OK    identity (no colour drift)")
                continue
            got, want = hexre.findall(out), hexre.findall(tpl)
            roles = {load(TEMPLATE_DARK)[k].lower() for k in ROLE_KEYS
                     if k in load(TEMPLATE_DARK)}
            roles |= {load(TEMPLATE_LIGHT)[k].lower() for k in ROLE_KEYS
                      if k in load(TEMPLATE_LIGHT)}
            bad = [i for i, (g, w) in enumerate(zip(got, want))
                   if g.lower() != w.lower() and w.lower() in roles]
            literals = sum(1 for g, w in zip(got, want)
                           if g.lower() != w.lower()) - len(bad)
            if not bad:
                print(f"  {name:18s} OK    identity, {literals} blend literal(s) "
                      f"remapped to nearest role")
            else:
                print(f"  {name:18s} FAIL  {len(bad)} role colour(s) changed")
                rc = 1
        return rc

    light_name, dark_name = state()

    # TokyoNight is the palette these stylesheets were hand-authored against,
    # so for it we restore the ORIGINAL bytes rather than remapping the file to
    # itself (which would swap a few blend literals for their nearest role --
    # a small, pointless degradation). This also means switching back to
    # TokyoNight properly restores the authored file instead of leaving the
    # previous family's colours in place.
    authored = (light_name, dark_name) == (TEMPLATE_LIGHT, TEMPLATE_DARK)

    light_pal, dark_pal = load(light_name), load(dark_name)
    stale, written = [], 0

    for name in ("userChrome.css", "userContent.css"):
        tpl = (TEMPLATE / name).read_text()
        out = tpl if authored else render_stylesheet(tpl, light_pal, dark_pal, name)
        dest = ZOTERO / name
        if dest.exists() and dest.read_text() == out:
            continue
        if check:
            stale.append(name)
            continue
        dest.write_text(out)
        written += 1

    if check:
        if stale:
            print("STALE: " + ", ".join(stale))
            return 1
        print(f"zotero stylesheets current ({light_name} / {dark_name})")
        return 0

    print(f"{written} zotero stylesheet(s) written for {light_name} / {dark_name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
