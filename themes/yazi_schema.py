#!/usr/bin/env python3
"""
Upgrade folke's yazi theme bodies to the schema current yazi expects.

folke/tokyonight.nvim targets an older yazi. Two things changed upstream:

  * `filetype.rules` entries no longer accept `name`; the key is `url`.
    Yazi 26.x rejects a rule with neither `url` nor `mime` outright, which is
    the "at least 1 of url or mime must be specified" parse error.

  * mime patterns are matched against the whole url, and yazi's own presets
    write them as `**/image/*` rather than `image/*`. Without the prefix the
    rule still parses but silently matches nothing, so filetype colours
    disappear -- a quieter failure than the parse error, and worse.

Both are mechanical, so this runs over the vendored body rather than
hand-patching it, and the same upgrade applies to every family's rendered
output.

Usage:
    python3 yazi_schema.py < in.toml > out.toml
"""

from __future__ import annotations

import re
import sys

# A rule object on one line: "{ ... }". Only these are rewritten; a bare `name =`
# elsewhere in a theme file means something else.
RULE = re.compile(r"^\s*\{\s*(.*?)\s*\}\s*,?\s*$")
NAME_KEY = re.compile(r"\bname\s*=")
MIME = re.compile(r'\bmime\s*=\s*"([^"]*)"')

# Key renames yazi made in its theme schema. `help.on` became `help.chord`;
# `run`, `desc` and `footer` were removed from [help], and `mgr.preview_hovered`
# went away entirely. Validated with:
#   taplo check --schema https://yazi-rs.github.io/schemas/theme.json flavor.toml
SECTION = re.compile(r"^\s*\[([^\]]+)\]\s*$")
KEY_LINE = re.compile(r"^\s*([a-z_0-9]+)\s*=")

# (section, old key) -> new key. Validated against yazi's published schema.
RENAME = {
    ("help", "on"): "chord",        # help.on  -> help.chord
    ("confirm", "content"): "body", # confirm.content -> confirm.body
}
# (section, key); section None means "in any section".
DROP = {
    ("help", "run"),
    ("help", "desc"),
    ("help", "footer"),
    # yazi 26 dropped both of these outright; hovering falls back to the preset
    # style. (None, key) means "in any section".
    ("mgr", "preview_hovered"),
    ("mgr", "hovered"),
    (None, "preview_hovered"),
}


def upgrade(text: str) -> str:
    out = []
    section = ""
    for line in text.splitlines():
        # --- schema drift that is a whole-key rename/removal -----------------
        sm = SECTION.match(line)
        if sm:
            section = sm.group(1)
            out.append(line)
            continue

        km = KEY_LINE.match(line)
        if km:
            key = km.group(1)
            if (None, key) in DROP or (section, key) in DROP:
                continue
            newkey = RENAME.get((section, key))
            if newkey:
                line = re.sub(rf"^(\s*){re.escape(key)}(\s*=)", rf"\1{newkey}\2", line, count=1)
            out.append(line)
            continue

        m = RULE.match(line)
        if not m:
            out.append(line)
            continue

        body = m.group(1)
        # `name` -> `url` only inside a rule object
        body = NAME_KEY.sub("url =", body)

        # prefix mime globs so they match the whole url
        def fix_mime(mm: re.Match) -> str:
            pat = mm.group(1)
            if pat.startswith("**/") or pat.startswith("*"):
                return mm.group(0)
            return f'mime = "**/{pat}"'

        body = MIME.sub(fix_mime, body)

        # rebuild preserving the original indentation and trailing comma
        indent = line[: len(line) - len(line.lstrip())]
        trailing = "," if line.rstrip().endswith(",") else ""
        out.append(f"{indent}{{ {body} }}{trailing}")

    return "\n".join(out) + "\n"


def main() -> int:
    sys.stdout.write(upgrade(sys.stdin.read()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
