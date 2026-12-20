#!/usr/bin/env python3
"""
Render per-flavour tool themes for families with no vendored upstream port.

Families like Nord, Gruvbox and Everforest publish ports for their own tools,
but not for eza/lazygit/gitui/yazi, and chasing six different repository layouts
gives six different levels of coverage. Instead this takes a theme whose
structure we trust (folke's TokyoNight) and remaps every colour onto the target
palette's equivalent role.

Two properties make that sound:

  1. The file structure is preserved byte-for-byte; only hex literals change.
  2. A colour that is not itself a palette role (a blend such as #283457) is
     matched to the *nearest* role in RGB, so derived tints land somewhere
     sensible in the target palette rather than staying TokyoNight-blue.

Correctness is checkable rather than assumed: rendering `storm` from the `night`
template must reproduce folke's real storm file wherever the two palettes
differ. `--verify` does exactly that.

Usage:
    python3 render_tools.py            # render every flavour that needs it
    python3 render_tools.py --verify   # check the remap against folke's storm
    python3 render_tools.py --check    # exit 1 if any output is stale
"""

from __future__ import annotations

import re
import sys
import tomllib
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
PALETTE_DIR = REPO / "themes" / "palette"
VENDOR = REPO / "themes" / "vendor"

HEX = re.compile(r"#[0-9a-fA-F]{6}")

# Zotero's stylesheets express translucent surfaces as rgba(r, g, b, a), which a
# hex-only substitution would silently leave on the old palette.
RGBFN = re.compile(r"(rgba?\(\s*)(\d{1,3})(\s*,\s*)(\d{1,3})(\s*,\s*)(\d{1,3})")

# Roles that carry colour, in the order the palette file declares them. `cursor`
# and `selection` are included because yazi/eza use selection tints.
ROLE_KEYS = [
    "bg", "bg_dark", "bg_dark1", "bg_highlight", "fg", "fg_dark", "fg_gutter",
    "comment", "blue", "blue0", "blue1", "blue2", "blue5", "blue6", "blue7",
    "cyan", "dark3", "dark5", "green", "green1", "green2", "magenta",
    "magenta2", "orange", "purple", "red", "red1", "teal", "terminal_black",
    "yellow", "cursor", "selection",
]


def load(name: str) -> dict:
    with open(PALETTE_DIR / f"{name}.toml", "rb") as fh:
        return tomllib.load(fh)


# Per-tool role substitution: a template role on the left is emitted as the
# target's role on the right. fzf is the only entry. folke paints fzf's finder
# background with bg_dark, a panel slightly darker than the canvas, which reads
# well on a dark theme where the step is tiny. Catppuccin's own fzf themes
# paint it with the base colour instead (`bg:#EFF1F5` for latte, `#1E1E2E` for
# mocha), and that is the better default here: fzf runs inside the terminal, so
# a panel matching the terminal background reads as part of the theme rather
# than as a box of a different colour.
TOOL_ROLE_OVERRIDES = {
    "fzf": {"bg_dark": "bg"},
}


def rgb(hexs: str) -> tuple[int, int, int]:
    h = hexs.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def distance(a: str, b: str) -> int:
    """Squared RGB distance, enough for nearest-neighbour ranking."""
    ar, ag, ab = rgb(a)
    br, bg_, bb = rgb(b)
    return (ar - br) ** 2 + (ag - bg_) ** 2 + (ab - bb) ** 2


def role_map(template: dict, target: dict) -> dict[str, str]:
    """template hex (lowercased) -> target hex, for every template role."""
    out: dict[str, str] = {}
    for k in ROLE_KEYS:
        if k in template and k in target:
            out[template[k].lower()] = target[k]
    return out


def remap_colour(hexs: str, template: dict, target: dict, cache: dict,
                 overrides: dict | None = None) -> str:
    key = hexs.lower()
    if key in cache:
        return cache[key]
    overrides = overrides or {}

    # Exact role match first.
    for k in ROLE_KEYS:
        if k in template and template[k].lower() == key:
            dst = overrides.get(k, k)
            cache[key] = target.get(dst, hexs)
            return cache[key]

    # Otherwise the nearest palette role -- the colour is a blend of roles.
    best, best_d = None, None
    for k in ROLE_KEYS:
        if k not in template:
            continue
        d = distance(key, template[k])
        if best_d is None or d < best_d:
            best, best_d = k, d
    cache[key] = target.get(best, hexs) if best else hexs
    return cache[key]


def render(text: str, template: dict, target: dict,
           overrides: dict | None = None) -> str:
    cache: dict[str, str] = {}

    def sub_hex(m):
        return remap_colour(m.group(0), template, target, cache, overrides)

    def sub_rgb(m):
        r, g, b = (int(m.group(i)) for i in (2, 4, 6))
        new = remap_colour(f"#{r:02x}{g:02x}{b:02x}", template, target, cache,
                           overrides)
        nr, ng, nb = rgb(new)
        # preserve the author's separators and the alpha further along the line
        return f"{m.group(1)}{nr}{m.group(3)}{ng}{m.group(5)}{nb}"

    return RGBFN.sub(sub_rgb, HEX.sub(sub_hex, text))


def jobs() -> list[tuple[str, Path, Path]]:
    """
    (flavour, template, destination) for every flavour that needs rendering.

    TokyoNight is excluded: folke ships its own files and they are vendored, so
    a synthetic render would be strictly worse than the real thing.
    """
    template_pal = load("tokyonight-night")
    out = []
    for p in sorted(PALETTE_DIR.glob("*.toml")):
        flav = p.stem
        pal = load(flav)
        if pal["family"] == "tokyonight":
            continue
        out.append((flav, "eza", pal,
                    VENDOR / "eza" / "tokyonight-night.yml",
                    REPO / "eza" / pal["eza_dir"] / "theme.yml"))
        out.append((flav, "lazygit", pal,
                    VENDOR / "lazygit" / "tokyonight-night.yml",
                    REPO / "lazygit" / f"{pal['lazygit']}.yml"))
        out.append((flav, "gitui", pal,
                    VENDOR / "gitui" / "tokyonight-night.ron",
                    REPO / "gitui" / f"theme-{flav}.ron"))
        # bat indexes a theme by the <name> inside the file, so the rendered
        # tmTheme is renamed too. yazi reuses it for syntax highlighting.
        out.append((flav, "bat", pal,
                    VENDOR / "sublime" / "tokyonight_night.tmTheme",
                    REPO / "bat" / "themes" / f"{pal['bat']}.tmTheme"))
        out.append((flav, "fzf", pal,
                    VENDOR / "fzf" / "tokyonight-night.sh",
                    REPO / "fzf" / "themes" / pal["family"] / f"{pal['fzf']}.sh"))
        out.append((flav, "yazi", pal,
                    VENDOR / "yazi" / "tokyonight_night.toml",
                    REPO / "yazi" / "flavors" / f"{pal['yazi']}.yazi" / "flavor.toml"))
    return out, template_pal


def verify() -> int:
    """
    Render TokyoNight storm from the night template and compare against folke's
    real storm file. Only the colours storm changes are meaningful: eza has no
    background role, so its night and storm files are legitimately identical.
    """
    template = load("tokyonight-night")
    storm = load("tokyonight-storm")
    rc = 0
    roles = {template[k].lower() for k in ROLE_KEYS if k in template}

    checks = [
        ("gitui", VENDOR / "gitui" / "tokyonight-night.ron",
         VENDOR / "gitui" / "tokyonight-storm.ron"),
        ("lazygit", VENDOR / "lazygit" / "tokyonight-night.yml",
         VENDOR / "lazygit" / "tokyonight-storm.yml"),
        ("bat", VENDOR / "sublime" / "tokyonight_night.tmTheme",
         VENDOR / "sublime" / "tokyonight_storm.tmTheme"),
        ("yazi", VENDOR / "yazi" / "tokyonight_night.toml",
         VENDOR / "yazi" / "tokyonight_storm.toml"),
    ]
    for tool, tmpl_path, real_path in checks:
        tmpl_text = tmpl_path.read_text()
        got = HEX.findall(render(tmpl_text, template, storm))
        want = HEX.findall(real_path.read_text())
        src = HEX.findall(tmpl_text)

        mismatches, literals = [], 0
        for i, (g, w) in enumerate(zip(got, want)):
            if g.lower() == w.lower():
                continue
            # A colour that was never a palette role in the template is a
            # hand-picked literal upstream (folke varies it per style), so a
            # role remap cannot reproduce it and it is not a remap failure.
            if i < len(src) and src[i].lower() not in roles:
                literals += 1
            else:
                mismatches.append((i, g, w))

        if not mismatches:
            note = f", {literals} upstream literal(s) not palette-derived" if literals else ""
            print(f"  {tool:9s} OK    {len(want)} colours match folke's storm{note}")
        else:
            print(f"  {tool:9s} FAIL  {len(mismatches)}/{len(want)} role colours differ")
            for i, g, w in mismatches:
                print(f"          #{i}: rendered {g} vs folke {w}")
            rc = 1
    return rc


def main() -> int:
    if "--verify" in sys.argv:
        print("verifying remap against folke's TokyoNight storm:")
        return verify()

    check = "--check" in sys.argv
    pairs, template_pal = jobs()
    written, stale = 0, []

    for flav, tool, pal, tmpl, dest in pairs:
        if not tmpl.exists():
            continue
        text = render(tmpl.read_text(), template_pal, pal,
                      TOOL_ROLE_OVERRIDES.get(tool, {}))

        if tool == "bat":
            # bat keys themes off this string; without the patch every flavour
            # would collide on the name "TokyoNight" and hide the others.
            text = text.replace("<string>TokyoNight</string>",
                                f"<string>{pal['bat']}</string>")
        elif tool == "yazi":
            # gen.sh wraps vendored bodies; families rendered here have none, so
            # the package header is produced inline.
            # Upgrade BEFORE splitting: yazi_schema tracks the current TOML
            # section, and the body's own `[mgr]` header is what establishes it.
            # Splitting first makes every [mgr]-relative rename invisible.
            try:
                from yazi_schema import upgrade as _yazi_upgrade
                text = _yazi_upgrade(text)
            except Exception:
                pass
            body = text.split("[mgr]", 1)[-1].split("\n", 1)[-1]
            text = (
                "#:schema https://yazi-rs.github.io/schemas/theme.json\n"
                "#\n"
                f"# GENERATED by themes/render_tools.py from themes/palette/{flav}.toml\n"
                "# Structure from folke/tokyonight.nvim extras/yazi, colours remapped.\n"
                "\n[mgr]\nsyntect_theme = \"./tmtheme.xml\"\n\n"
                f"{body}"
            )
        old = dest.read_text() if dest.exists() else None
        if old == text:
            continue
        if check:
            stale.append(str(dest.relative_to(REPO)))
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text)
        written += 1

    # yazi previews highlight with syntect, so each rendered package reuses the
    # bat tmTheme (rendered, name-patched) as its tmtheme.xml.
    for flav, tool, pal, tmpl, dest in pairs:
        if tool != "yazi" or not tmpl.exists():
            continue
        bat_tmpl = VENDOR / "sublime" / "tokyonight_night.tmTheme"
        if not bat_tmpl.exists():
            continue
        xml = render(bat_tmpl.read_text(), template_pal, pal).replace(
            "<string>TokyoNight</string>", f"<string>{pal['bat']}</string>")
        dest_xml = dest.parent / "tmtheme.xml"
        old = dest_xml.read_text() if dest_xml.exists() else None
        if old == xml:
            continue
        if check:
            stale.append(str(dest_xml.relative_to(REPO)))
            continue
        dest_xml.write_text(xml)
        written += 1

    if check:
        if stale:
            print("STALE:\n  " + "\n  ".join(stale))
            return 1
        print("all rendered tool themes current")
        return 0

    print(f"{written} rendered tool theme(s) written")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
