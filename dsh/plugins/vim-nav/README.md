# vim-nav

Mouseless navigation for the DeepSeek Harness desktop window: one modal layer
over the UI, so the sidebar, the tabs, the message list and the transcript can
be driven from the home row instead of the trackpad. Vimium is the inspiration
for the hint mode; the row cursor and the explicit normal mode come from Vim.

Press `Ctrl+Space` to arm the layer. A translucent pill appears at the top centre
of the window, on the same line the leap uses, and starts reporting what it is
doing; every key in the table below becomes live until `Esc` disarms it. While
the layer is off it touches nothing at all and draws nothing, so the pill is the
only passive indicator and it is absent until the chord arrives.

## Keys

| Key | Action |
| --- | --- |
| `Ctrl+Space` | arm or disarm the layer |
| `j` / `k` | move the row cursor down / up |
| `Enter`, `o` | open the row under the cursor: a workspace or sub-workspace folds in place and the layer stays armed on it, anything else opens and the layer leaves |
| `Space` | open the leap, the translucent index of every row |
| `g g` | scroll the transcript to the newest turn |
| `G` | jump to the oldest turn |
| `d` / `u` | half-page down / up in the transcript |
| `h` / `H`, `l` / `L` | move focus to the left or right column |
| `f` | open hint mode: every visible target gets a label, type its label to go there and leave the layer |
| `?` | show the key list |
| `Esc` | leave hint, help or leap mode; from normal mode, disarm the layer |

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
typing those letters into the field, and `Space` opens the leap rather than the
field taking a space. Every unmapped key still reaches the field, and `Esc`
leaves the layer so ordinary typing comes back in one keystroke. The pill says
`text field has focus · Esc to type` in that state, and `f` still refuses to
open hint mode there, so the label letters can never be typed into the field by
accident. One consequence is deliberate: while the layer is armed you cannot
type a space into the composer, so writing a message with the layer on means
pressing `Esc` first and arming again afterwards. The alternative, letting one
key mean the leap in an empty field and a space in a filled one, was rejected
because the pill advertises `Space leap` in every state.

## When Enter folds instead of opening

`Enter` and `o` decide what to do from one question: does the row carry
`aria-expanded` itself? The workspace row does, and its own click handler
toggles it, so the plugin clicks the row, leaves the layer armed and keeps the
cursor on it. Nothing else folds.

The distinction has to be that strict, because the app puts `aria-expanded` on
other things inside a row. `ContextMenuButton` in
`@deepseek-ai/dsh-client-ui-context-menu` renders `"aria-expanded": expanded`
from the menu's own open state, so the "..." button that ships inside every
session row advertises `aria-expanded="false"` while its menu is closed. A rule
that searched the row for any `aria-expanded` click that button and opened the
session's settings menu instead of the session; reading only the row's own
attribute, and refusing any element that announces itself with
`aria-haspopup`, is what keeps the two apart.

## The leap

`Space` opens a translucent card at the top centre of the window: every
workspace, sub-workspace and session in the sidebar, flat, in reading order.
The card takes the pointer while the layer behind it does not, so clicking a row
travels there as well and the rest of the window stays clickable.

| Key | Action |
| --- | --- |
| `j` / `k` | move the selection; the row cursor follows it, so the tree scrolls to the same row |
| `g` | start filtering: type part of a name, `Backspace` to erase, `Enter` to open |
| `Enter` | open the selection, honouring the fold rule above |
| `Space` | open and leave in one key, whatever the row is |
| `m` | wait for a letter, then store the selected row under it |
| `'` | wait for a letter, then select the marked row |
| `M` | clear every mark |
| `d` | delete the selected workspace, or archive the selected session, after asking |
| `r` | rename the selected workspace or session, typing the new name into the card |
| `a` | archive the selected session, or unarchive one that already is archived |
| `i` / `o` | walk back / forward through the rows you opened, selecting each |
| `x` | close the leap, staying armed |
| `Esc` | the filter first, then a pending mark or jump, then the card itself |

Two things are worth knowing about how it finds rows. The header shows
`matches/total`, and the footer legend changes with the mode, so the card says
what the next key will do rather than expecting you to remember.

Marks and the visit history survive a reload, because a mark you have to set
again after every restart is not a mark. They are keyed by the app's own
`data-row-key` value and stored in `localStorage` under `vim-nav.leap`, so a mark
follows the session rather than the DOM node it was set on. A mark whose row has
folded away says so instead of jumping somewhere wrong.

Filtering is a subsequence match with a nudge towards word starts and adjacent
letters, so `alp` ranks `session alpha` above a row that merely contains those
three letters far apart.

### Acting on a row

Three keys change something instead of travelling: `d`, `r` and `a`. They write
through the same services the app's own row menu calls, so a delete, an archive
and a rename reached from the card are the same operation the pointer would have
run, and the app's rules apply unchanged. A rename is checked against the name in
the card's header, and a workspace rename refuses a name another workspace
already has before it spends a round trip.

The irreversible directions ask first. `d` on a workspace, `r` on either kind
and `a` on a live session put a question in the card, and only `y`, `Y` or
`Enter` answers yes, so a key pressed while browsing cannot remove anything.
When the app refuses to archive a session because it still has work running, the
question comes back naming that work and offers the stop-and-retry the app's own
dialog offers.

`a` on a session that already is archived needs no question, because that
direction is the reversible one. A workspace row answers that a workspace has no
archive at all, since `d` removes its registration rather than its sessions. If
your access does not allow the operation, the card says it is not allowed here
and leaves the row alone.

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
  input: { root: "shell.overlay" }
}
```

After the restart on 2026-12-17 it returned `shell.overlay` with `vim-nav.hints`
at `order: 900` and `vim-nav.help` at `order: 901`, and
`conversation.composer.dock` with `vim-nav.hud` at `order: 40` — the arrangement
from before the pill moved. `vim-nav.hud` registers in `shell.overlay` at
`order: 899` now, and two minutes after that edit the same query against the
window that was already open returned it there — beside `vim-nav.hints`, with
the composer dock no longer listing it, and with no Host restart in between. So a
local-path client bundle does not always need a restart to become live, which is
weaker than the rule stated under "Layout" below.

The two slot catalogs explain the move in the host's own words, and both
quotations are from the running window:

- `conversation.composer.dock` — "Ambient entries below the composer card; fixed
  overlays must portal to the document body because the docked composer contains
  them." A pill registered there is a dock row inside the composer, which is why
  the legend wrapped instead of floating.
- `shell.overlay` — "Frame-wide floating layer, above every column and outside
  their scroll containers. Deliberately generic and unowned by any feature: a
  badge, a toast stack or a status pill all belong here... The layer itself is
  click-through — entries opt back into pointer events — so an occupant never
  blocks the app underneath." That is the seat the pill wants, and it is why the
  pill needs no pointer handling of its own.

The catalog for both slots accepts `id`, `order` and `label`, so the `name` field
in the registrations only mirrors the shipped call sites.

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
Host restarts, so a window reload can keep serving a cached bundle. Measured
against that, the pill's move to `shell.overlay` was reported by the Slots
provider in the already-open window two minutes after the edit and with no
restart, so treat "a restart is what makes an edit visible" as the safe default
rather than as a rule.

## Layout

- `index.js` — host half. Imports nothing and registers no service; it only logs
  that it loaded, because the browser half owns the keyboard.
- `client.js` — the layer: key handling, row cursor, hint labels, leap, the
  armed pill, help panel.
- `client-smoke.mjs` — headless test of the browser half: a minimal DOM, window
  and React, then the key handler driven directly. `node client-smoke.mjs` in
  this directory checks the module id, the injection list, the four slot
  registrations, the entry chord, the row cursor, workspace folding in place,
  hint labels, the leap with its filter, marks and history, the text-field
  pass-through, `Esc` and the transcript scroll, the leap's delete, archive and
  rename keys against fake services that record what they were handed, and it
  renders each component once in every mode the leap card has, including the
  pill's one-line translucent geometry and its absence while disarmed.
- `cordis.patch.yml` — the loader row. The row id is the loader key, so it must
  not change between installs.
- `README.md` — this file, including the measurements above.

Install from this directory rather than hand-editing the profile:

```
plugin_manager { action: install_bundle, target: "/Users/aman/dotfiles/dsh/plugins/vim-nav" }
```

Remove with `plugin_manager { action: remove_bundle, target: "@aman/dsh-vim-nav" }`.

## Where the design still holds together loosely

Four things here are deliberate choices rather than measurements, and the fold
rule changed once real use contradicted the first guess.

Activating a row dispatches synthetic `pointerdown`, `mousedown`,
`pointerup`, `mouseup` and `click` events and then calls `focus()` on the
element. A synthetic click still does not always grant focus the way a real
one does, so a target that expects focus before it reacts may need a second
press; typing into a field still requires a real click or a tab.

The fold rule and the leap both read `aria-expanded` and `data-row-key` off the
rows the app renders, and both attributes come from the shipped bundles rather
than from a running window. The menu-button mistake described under "When Enter
folds instead of opening" is why the smoke test's fake sidebar now carries the
same "..." button the application ships, so a rule that reads too widely fails
the test rather than a real session.

The row cursor looks for `role="treeitem"`, `role="tab"`, `role="option"`,
`role="listitem"` and `data-vimnav-row`. Session rows in the sidebar carry
`role="treeitem"` today, so they are picked up, but any surface that renders
rows without one of those roles is invisible to `j` and `k` and absent from the
leap until it is added to the selector list.

Folding a workspace in place was confirmed in the running window on
2026-12-17; the leap, the menu-button fix and the pill's move out of the composer
dock are newer than the last restart and have not been used there yet, because
the smoke test exercises the key handler and not the application.

The delete, archive and rename keys talk to the app's services through
`ctx.get`, which is a guess about how a client plugin may reach a service at
all: the smoke test hands the layer a fake context, so it proves the calls and
their arguments rather than the app's willingness to answer them. If a service
is absent, or refuses because the session is running work, the card reports the
refusal in the footer instead of failing silently, so the first live use will
show which of the two it was.
