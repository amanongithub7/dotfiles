# Zotero — Tokyo Night theme

`userChrome.css` themes Zotero's main interface and `userContent.css` themes the
PDF **reader** (a `type="content"` document, so it needs the content stylesheet)
with the Tokyo Night palette. Both files contain **dark** and **light** variants
and pick automatically from Zotero's appearance
(*Settings → General → Appearance: Light / Dark / Auto*).

- `userChrome.css` switches via `@media (prefers-color-scheme: …)` (the main
  window's vars are defined that way).
- `userContent.css` switches via `:root[data-color-scheme="…"]`, because the
  reader sets a `data-color-scheme` attribute on its `<html>`.

## How Zotero loads it

Zotero is Firefox-based and loads `userChrome.css` from the profile's `chrome/`
directory, but only when the pref
`toolkit.legacyUserProfileCustomizations.stylesheets` is `true` (default `false`).
`user.js` sets that pref on every startup.

## Install (files are symlinked into the profile)

Profile: `~/Library/Application Support/Zotero/Profiles/<id>.default`

```sh
PROFILE="$HOME/Library/Application Support/Zotero/Profiles/pb04htiz.default"
mkdir -p "$PROFILE/chrome"
ln -sfn ~/dotfiles/zotero/userChrome.css  "$PROFILE/chrome/userChrome.css"
ln -sfn ~/dotfiles/zotero/userContent.css  "$PROFILE/chrome/userContent.css"
ln -sfn ~/dotfiles/zotero/user.js          "$PROFILE/user.js"
```

Then **restart Zotero**.

Alternative to `user.js`: set the pref manually in
*Settings → Advanced → General → Config Editor* →
`toolkit.legacyUserProfileCustomizations.stylesheets` → `true`, then restart.

## Editing

**Do not hand-edit the colour values.** They are generated from
`themes/palette/*.toml` by `themes/gen_zotero.py`, which rewrites only the colour
literals inside the dark and light blocks and leaves the selectors and comments
untouched.

- To change a *palette* colour: edit `themes/palette/*.toml` and run
  `themes/gen_zotero.py`. To add a colour that has no equivalent yet, add a line
  to `DARK_MAP` / `LIGHT_MAP` in `gen_zotero.py`; `--check` reports anything it
  could not map.
- Everything outside the two colour blocks (selectors, module overrides, the
  reader scoping) is hand-authored and safe to edit directly.
- `!important` is required: `userChrome.css` is a *user* stylesheet and otherwise
  loses to Zotero's author-origin `:root` rules.
- Zotero has no Tokyo Night port upstream, unlike the terminal tools, so this
  mapping is bespoke: dark uses `night`, light uses `day`. `storm` is not
  representable here (Zotero offers only Light/Dark/Auto).
- Reload without restarting Zotero: **Tools → Developer → Reload `chrome`**
  (if available), otherwise restart.
