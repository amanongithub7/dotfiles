# vim-nav

Mouseless navigation for the DeepSeek Harness desktop window: one modal layer
over the UI, so the sidebar, the tabs, the message list and the transcript can
be driven from the home row instead of the trackpad. Vimium is the inspiration
for the hint mode; the row cursor and the explicit normal mode come from Vim.

Press `Ctrl+Space` to arm the layer. The HUD under the composer turns blue and
starts reporting what it is doing, and every key in the table below becomes live
until `Esc` disarms it. While the layer is off it touches nothing at all.

## Keys

| Key | Action |
| --- | --- |
| `Ctrl+Space` | arm or disarm the layer |
| `j` / `k` | move the row cursor down / up |
| `Enter`, `o` | activate the row under the cursor, then leave the layer |
| `g g` | scroll the transcript to the newest turn |
| `G` | jump to the oldest turn |
| `d` / `u` | half-page down / up in the transcript |
| `h` / `H`, `l` / `L` | move focus to the left or right column |
| `f` | open hint mode: every visible target gets a label, type its label to go there and leave the layer |
| `?` | show the key list |
| `Esc` | leave hint or help mode; from normal mode, disarm the layer |

Hint labels are assigned in home-row order — `s`, `d`, `f`, `g`, `h`, `j`,
`k`, `l`, `a`, … — and the alphabet continues with two-letter labels once the
single letters run out, which is the same scheme Vimium uses. Only visible,
enabled targets qualify, and the list is capped so a long transcript cannot
produce a thousand labels.

Type a label and the layer goes there and leaves, because there is no confirm
key: the click is done, so an armed layer would only swallow the keys the opened
view expects. The `j`/`k` cursor is marked with `data-vimnav-current`, and the
bundle paints it from a `<style>` rule it inserts into the document head, so the
selected row carries an outline in the theme's brand colour while the transcript
scrolls under it.

While the layer is armed its mapped keys stay its own even with focus inside a
text field or a contenteditable region, so `j`/`k` move the cursor rather than
typing those letters into the field. Every unmapped key still reaches the field,
and `Esc` leaves the layer so ordinary typing comes back in one keystroke. The
HUD says `text field has focus, Esc to type` in that state, and `f` still refuses
to open hint mode there, so the label letters can never be typed into the field
by accident.

## Why it does not use `ctx.shortcuts`

An earlier diagnostic build of this same bundle measured the seam before the
navigation layer was designed, and the readings are still the reason the design
looks the way it does. Run on the desktop profile, 2026-12-13, with the JSON
report copied out of the diagnostics card:

| Probe | Result |
| --- | --- |
| `ctx.shortcuts` reachable from a third-party client half | yes — `desktop:macos`, 24 members exposed |
| `shell.overlay` registration renders | yes — the card was live in the running app |
| `register` accepts a chord (`Cmd+Shift+V`) | accepted, no conflict reported |
| `register` accepts a sequence (`g g`) | accepted, no conflict reported |
| Pressing that chord dispatches our command | no |
| `observeFixedInput` callback | throws `TypeError: Cannot read properties of undefined (reading 'fixedListeners')` |
| Raw `keydown` reaches a window bubble listener | yes — `defaultPrevented: false` for `Meta`, `Shift`, `KeyV`, `KeyG` |
| Capture-phase listener can consume a key | yes — `preventDefault` and `stopImmediatePropagation` both took effect |

The last two rows are the ones that matter. Because raw keystrokes reach the page
un-suppressed and a capture listener can stop them, a navigation layer does not
need `ctx.shortcuts` at all: it can own a modal key state, intercept bare
letters before the composer sees them, and release everything on `Esc`.

Two readings were settled by checking the app's own behaviour rather than the
card. Pressing Enter in the composer still sends the message, so the service's
fixed commands are healthy and `installKeyboard` did run. The throw therefore
sits on the path a third-party client half uses to subscribe, not on the
service's internal path, which leaves `observeFixedInput` as a seam worth
avoiding rather than debugging. `Cmd+T` and the other menu accelerators work
through the desktop menu layer, which is unrelated to the web dispatch above.

The one registration this file still attempts is the optional
`vimNav.toggle` command (`Cmd+Alt+V`), inside a `try`/`catch`, and it is inert
for the reason the table shows: it exists so the gesture is visible in the
app's shortcut settings, not because it fires.

## What the running app confirms

The desktop build has no DevTools console attached, so the client half is
verified from outside the page: the Client `Slots` inspect provider is a live
read of the running window, and it answers "did the bundle register" without a
screenshot or a restart.

```
cordis_inspect_query {
  platform: "client", provider: "Slots", method: "listSubTree",
  input: { root: "conversation.composer.dock" }
}
```

After the restart on 2026-12-17 it returned `conversation.composer.dock` with
`vim-nav.hud` at `order: 40` and `active: true`, and `shell.overlay` with
`vim-nav.hints` at `order: 900` and `vim-nav.help` at `order: 901`, both
`active: true`. `conversation.composer.dock` is a `session`-scoped list slot
declared by `conversation.composer.bar`, and `shell.overlay` is the frame-wide
floating layer; the catalog for both accepts `id`, `order` and `label`, so the
`name` field in the registrations only mirrors the shipped call sites.

Three rules come from the same source, and they are why `client.js` reads no
other service:

- A browser bundle resolves services through its own `inject` array. Reading a
  service it did not declare throws `cannot get property "<name>" without
  inject`, and a throw out of `apply` fails the whole fiber rather than one
  call, which is why the returned object declares `inject: ['slots']` and the
  optional `ctx.shortcuts` read sits inside a `try`/`catch` whose catch body
  touches no service.
- No shipped client bundle in the application reads `ctx.logger`, and no
  shipped `inject` array names `logger`, so the client surface has no logger
  service: the browser half logs with the plain `console`.
- Sibling services do exist — `@deepseek-ai/dsh-client-ui-sidebar-right`
  declares `shortcuts` and reads `shortcuts.closeWindow` — so a bundle that
  does not declare one has to contain the read, which is what the
  `vimNav.toggle` registration does.

One delivery detail is worth keeping: the served artifact always follows the
file on disk, but the boot graph's `rev` for that row only changes when the
Host restarts, so a window reload can keep serving a cached bundle and a
restart is what makes an edit visible.

## Layout

- `index.js` — host half. Imports nothing and registers no service; it only logs
  that it loaded, because the browser half owns the keyboard.
- `client.js` — the layer: key handling, row cursor, hint labels, HUD, help
  panel.
- `client-smoke.mjs` — headless test of the browser half: a minimal DOM, window
  and React, then the key handler driven directly. `node client-smoke.mjs` in
  this directory checks the module id, the injection list, the three slot
  registrations, the entry chord, the row cursor, hint labels, the text-field
  pass-through, `Esc` and the transcript scroll, and renders each component once.
- `cordis.patch.yml` — the loader row. The row id is the loader key, so it must
  not change between installs.
- `README.md` — this file, including the measurements above.

Install from this directory rather than hand-editing the profile:

```
plugin_manager { action: install_bundle, target: "/Users/aman/dotfiles/dsh/plugins/vim-nav" }
```

Remove with `plugin_manager { action: remove_bundle, target: "@aman/dsh-vim-nav" }`.

## Where the design still holds together loosely

Two things are deliberate choices rather than measurements, and both are the
kind of thing that needs a session of real use before they are settled.

Activating a row dispatches synthetic `mousedown`, `mouseup` and `click` events
and then calls `focus()` on the element. A synthetic click does not always
grant focus the way a real one does, so a target that expects focus before it
reacts may need a second press; typing into a field still requires a real
click or a tab.

The row cursor looks for `role="treeitem"`, `role="tab"`, `role="option"`,
`role="listitem"` and `data-vimnav-row`. Session rows in the sidebar carry
`role="treeitem"` today, so they are picked up, but any surface that renders
rows without one of those roles is invisible to `j` and `k` until it is added
to the selector list.
