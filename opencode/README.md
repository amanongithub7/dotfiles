# opencode — Tokyo Night themes (`NOT WIRED`)

**Nothing reads these files yet.** opencode is configured in this repo (see
`opencode/opencode.jsonc`), but its theme mechanism has not been established, so
the themes are vendored without being wired up rather than guessed at.

## Files

`themes/tokyonight-{night,storm,day}.json`, vendored verbatim from
`folke/tokyonight.nvim` `extras/opencode/` by `themes/gen.sh`.

These files deliberately carry **no provenance header**: JSON has no comment
syntax, and injecting an extra key risks failing a strict schema. Provenance is
in `themes/vendor/vendor.sh` and `themes/gen.sh` instead.

## To wire it up

1. Determine where opencode expects themes — check its documentation rather than
   assuming; `opencode/opencode.jsonc` may already have a theme key.
2. Point it at `~/.config/opencode/themes/tokyonight-night.json` (this repo's
   `opencode/` is symlinked to `~/.config/opencode`).
3. `night` and `storm` share all accents and differ only in background, so if
   opencode derives its own UI colours from the theme file there may be nothing
   visible to switch between them.
