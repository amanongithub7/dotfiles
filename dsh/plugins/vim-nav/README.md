# vim-nav

Mouseless navigation for the DeepSeek Harness desktop window: one modal layer
over the UI, so the sidebar, the tabs, the message list and the transcript can
be driven from the home row instead of the trackpad. Vimium is the inspiration
for the hint mode; the row cursor and the explicit normal and insert modes come
from Vim.

The layer is on from the moment the plugin loads, in **normal mode**, and there is
no chord to enter it: a mode you arm and disarm around every action is a mode you
fight, so `i` is what starts typing and `Esc` is what steps back. Every key in the
table below is live until you type, which makes the window mouseless by default and
the mouse the exception rather than the switch. The keys land where you already are
rather than at the top of the sidebar: on the row the app marks as the open session,
and once a conversation is on screen `j`/`k` read that instead, which is what the
badge's tooltip reports as `left`, `session` or `right`.

`Ctrl+Space` is the panic switch rather than the entry: one press hands the
application every mapped key and the badge reads `OFF`, and one press takes them
back. Apart from disabling the plugin it is the only way the layer is ever out of
the way.

## Keys

| Key | Action |
| --- | --- |
| `Ctrl+Space` | suspend the layer, or take the keys back |
| `j` / `k` | move the row cursor down / up in a column; while the cursor is in the input box they walk the draft's lines when it has more than one, and otherwise scroll the conversation one line down / up |
| `Ctrl+j` | bring the keys back down to the input box, in normal mode, so the caret stays hidden |
| `Ctrl+k` | move the keys up from the input box to the messages above it. Together with `Ctrl+j` this is the only way the keys leave the input box, because the draft owns them while they are there |
| `Ctrl+h` / `Ctrl+l` | the window to the left / right: the list, the session, the other column. This is the only way the keys change window, because the three are Neovim windows rather than one surface |
| `o` | open the row under the cursor: a workspace or sub-workspace folds in place and the keys stay in the list, a session opens and the keys follow it onto the screen with the cursor left on its row |
| `Enter` | in the input box it sends the message; with the keys in the messages it never does, and it opens the row under the cursor as `o` does |
| `Space` | open the leap, the translucent index of every row, starting on the session you are in |
| `/` | search every session by title, including sessions a collapsed workspace is hiding |
| `i` | in a session, start typing in the composer or in whichever field already has the focus; in the sidebar, make a new session in the workspace of the selected row |
| `g g` | scroll the transcript to the newest turn, or in the input box go to the start of the draft |
| `G` | jump to the oldest turn, or in the input box go to the end of the draft |
| `d` / `u` or `Ctrl+d` / `Ctrl+u` | half-page down / up in the transcript |
| `h` / `l` | with the cursor in the input box, one character left / right in the draft; elsewhere the left and right columns fold the row under the cursor and the session scrolls the transcript sideways, which never leaves the window |
| `H` / `L` | the fold and the sideways scroll for the shift-hand pair. They are deliberately not draft motions, so folding stays reachable from the session window |
| `0` `^` `$` | in the input box: the start of the line, its first word, and its end |
| `w` `b` `e` | in the input box: forward a word, back a word, and to the end of the word |
| `x` `X` `r` `~` | in the input box: delete the character under the cursor, delete the one before it, replace it with the next key typed, and swap its case. All four go through the editor's own commands, so a reconciling render cannot put the character back |
| `d` `c` `y` then a motion | in the input box: delete, change or yank the span the motion covers. `dd`, `cc` and `yy` take the whole line with its break, and a count in front repeats the motion (`2w`, `3x`) |
| `p` / `P` | in the input box: put the yanked text down after / before the cursor |
| `o` / `O` | in the input box: open a line below / above and start typing on it |
| `u` / `Ctrl+r` | in the input box: undo / redo through the editor's own history, so Lexical's model stays the one that decides what the text is |
| `a` `I` `A` | in the input box: type after the cursor, at the start of the line, and at its end. `i` is the same key it always was, typing from the cursor |
| `f` | open hint mode: every visible target gets a label, type its label to go there and stay in normal mode |
| `?` | show the key list |
| `Esc` | one step back: out of insert, hint, help or leap — and in normal mode it goes to the application, which closes its own popovers with it |

Normal mode keeps the composer focused and hides its caret, so the box still
receives the caret back instantly when you press `i`, but nothing looks like a
place to type in the meantime. The mode is drawn twice: a ring marks the half of
the session that has the keys — solid on the composer card, dashed on the messages —
and the card is the frame the app draws the border on (`data-composer-card`), so the
ring sits on the box a person reads as the input box rather than on the Lexical editor
inside it, which is the fallback for a frame that has no card
and a `NORMAL`/`INSERT` badge sits in the row under the composer beside the token
and cost readouts, which is where the eye already goes for the state of a session.

Hiding the caret is not the same as giving the draft up, so while the input box
holds the keys the layer draws its own cursor and hands the motions to the text.
`h` and `l` move it a character, `w`, `b` and `e` move it by words, `0`, `^` and
`$` move it along its line, `j` and `k` walk its lines whenever the draft has more
than one, and `i`, `a`, `I` and `A` start typing from it. `x` deletes the character
under the cursor by asking the editor to delete the selection rather than by
rewriting the draft, because the composer is a Lexical contenteditable and any text
written around it would be undone by the next render. The cursor is a block over the character it is on and a two-pixel
caret once it is past the last character of a line, where there is nothing to sit on.
Both are one fixed element measured from the live selection with a range, because a
collapsed range in a contenteditable has no box of its own: the caret comes from the
collapsed range, and the block from the range that covers the character, which is only
drawn as a block while that box is no wider than one glyph and sits on the same line,
so a selection that wraps gets a caret instead. It is withdrawn the moment the focus
leaves the input box, so `Ctrl+k` to the messages and `Ctrl+l` to another column both
leave it behind. A plain `textarea` or `input` has no paragraphs to walk, so the same
keys read and write its selection directly; the app's composer is the contenteditable,
and that field path is only the fallback.

Editing follows the same rule as reading, because the operators go through the editor
too. `d`, `c` and `y` wait for a motion, then select the span and ask the editor to
apply it; `dd`, `cc` and `yy` take the line with its trailing break; a count in front
repeats the motion; and `p` and `P` put the yank register down after or before the
cursor. `o` and `O` use the editor's own paragraph insertion rather than writing a
newline into the draft, and `u` and `Ctrl+r` call the editor's history rather than
keeping one of our own, so an undo and a reconciling render can never disagree about
what the text is. Only `x`, `X` and `r` write a single character, and they take the
same range-and-command path. A half-typed command belongs to the mode it was typed
in: `Ctrl+k`, a click into the box, a pause, or `Esc` all drop it, so a later `x` is a
deletion rather than a motion for an operator that is no longer waiting.

`Enter` is the one key the layer dispatches rather than handles. It makes a real
`keydown` on the composer so the application's own Enter path decides whether the box
can submit, which keeps the arbitration with any menu the draft has opened, and it is
only dispatched from the input box, so a press with the keys in the messages never
sends anything. The dispatch is counted and the layer returns its own event untouched,
because an unguarded synthetic Enter is read back as a second one.

Sending a message ends insert mode on its own. The application only clears the
composer once the Host has taken the message, and how long that takes is not the
layer's to know, so the send is read from what the session publishes: the input
machine's `phase` leaves `plain` the moment a submission is claimed, and a
subscription to the session the composer is standing in turns that into
`sent · normal — i to type again` in the pill. Only a transition out of `plain`
counts, so a session that is already busy when the layer arrives in it does not
switch the mode under the reader, and the layer acts only while it holds the keys
in the box: a send in normal mode, one while the layer is suspended, and one that
leaves while the caret is in the messages are each left to the application. Where
the conversation service cannot be reached the box itself is watched instead,
twice, 60ms and 180ms after a plain `Enter`, and a box that has emptied by then is
a sent message. An empty box is not a send, and no other Enter is watched, so
`Shift+Enter` and the slower gestures are left entirely to the field.

Hint labels are assigned in home-row order — `s`, `d`, `f`, `g`, `h`, `j`,
`k`, `l`, `a`, … — and the alphabet continues with two-letter labels once the
single letters run out, which is the same scheme Vimium uses. Only visible,
enabled targets qualify, and the list is capped so a long transcript cannot
produce a thousand labels.

Type a label and the layer goes there and stays in normal mode, because there is
no confirm key and no reason to leave: hint mode closes behind the click, and the
layer itself stays, since the target is one keystroke away from being navigated
again. The `j`/`k` cursor is marked with `data-vimnav-current`, and the
bundle paints it from a `<style>` rule it inserts into the document head, so the
selected row carries an outline in the theme's brand colour while the transcript
scrolls under it.

While the layer is in normal mode its mapped keys stay its own, so `j`/`k` move
the cursor or scroll rather than typing those letters into a field. That is the
whole point of normal mode: the composer keeps the focus so `i` is instant, but its
caret is hidden, so nothing on screen offers a place to type while J and K mean
navigation.

The two modes are stated in the badge and drawn in the window, because a hidden
caret alone would be ambiguous. `NORMAL` and `INSERT` ride the row under the
composer beside the token and cost readouts, and each reading carries its own
colour in both themes. Insert is the app's brand accent, the same blue the caret's
mode already reads in. Normal is the theme's warning amber pulled toward that
theme's own text colour, because the theme authors its amber once for both themes
and `#f59e0b` is about 2:1 against a white background: at 65% the mix lands on
`#9c6926` in the light theme, 4.7:1 against its `#fff` base, and `#f9c07d` in the
dark one, 11.1:1 against `#151517`. Off is the theme's secondary label grey at
0.65 opacity, which is greyish and still readable, unlike the theme's
`state-idle-primary`, which is a light `#d4d4d4` on a light background by design
and would drop the word to 1.5:1. Every colour is an alias token rather than a
fixed hex, so whichever theme is active supplies the values and the layer never
has to know which one is up. A ring marks the half of the
session that has the keys: solid on the input box, dashed on the messages, drawn
on the scrollport rather than on a turn because a turn is replaced with every
streamed token. The pill at the top of the window is a standing legend rather than
a report: `Space leap · f hints · ? keys` while normal mode holds the keys, and
`Esc normal` in insert mode, which is the only thing there is to say while a field
has them. It names no mode and describes none, because the badge under the composer
already carries the mode word, and the last thing the layer did is that badge's
tooltip. Nothing in it reads the publish timestamp: the layer publishes whenever the
app renders or focus moves, which during a streaming session is every few seconds,
and a bar that re-animated on each of those blinked continuously.

`Esc` steps back one level per press: from insert it returns to normal mode with
the box still focused and the caret hidden, and from hint, help or the leap it
closes that screen. From normal mode it is **not consumed** — it goes to the
application, which closes its own popovers with it. That case matters because the
shipped UI closes the model picker, the stat dialog, the context menu and the
schedule menus on their own `Esc` (`ModelSelect.tsx:278`, `stat-dialog.ts:39`,
`index.ts:158`, `TaskMenu.tsx:188`), and a layer that swallowed it would be a trap
now that it is always on. Nothing is blurred on the insert step, because a blur can
commit or disturb a draft.

A click into any text field goes to insert mode, because a click is a request to
type; the click is read from `pointerdown` rather than `focusin`, because once an
event is `focusin` a click and the application refocusing the composer look
identical, and reading the second one as a request to type would flip the mode after
every re-render. The layer's own focus calls are kept quiet for the same reason, so
that `Ctrl+j`, which focuses the composer on purpose, cannot turn itself into insert
mode.

A dialog's own input is left alone: the mode the layer reports for a focused
element is only ever about the composer, and `Ctrl+h`/`Ctrl+l` are how the keys
reach the sidebars whatever the dialog has.

`f` opens hint mode from normal mode even with the composer focused, which it could
not while "the composer has focus" was the only thing the layer knew: normal mode
swallows typed letters, so a label letter can no longer land in the field.

## Columns, the region, and what `j`/`k` mean there

The layer tracks one extra piece of state, the region: the left sidebar, the
session in the middle, or the right column. It exists because the same two keys
have to mean two things, walking a list in a column and reading a conversation in
a session, and because the badge's tooltip can then say which one it is.

The three are treated as Neovim windows, and the rule that follows from that is
the one this plugin settled on last: **within a window the plain keys act on it,
and only `Ctrl+h` and `Ctrl+l` change window.** `j` and `k` walk rows in a column
and scroll in the session; `h` and `l` fold the row under the cursor in a column
and scroll the transcript sideways in the session, so the plain pair never moves
the keys out of the window they are in. `Ctrl+h` and `Ctrl+l` walk left and right
through the list, the session and the other column, skipping a window that is not
on screen, and they publish `no window to the left` (or `right`) at the end.

Where the region starts is a reading of the window rather than a fixed default.
Starting with the focus on a tree row keeps the keys in the list, because the user
was already walking it. Starting with the focus anywhere in the conversation
column, the composer included, or with a conversation on screen and the focus
nowhere in particular, puts the keys on the session. That order matters, because
the common case — the app focuses the composer by itself — has to scroll the
conversation rather than silently park the cursor on a sidebar row. `Ctrl+h` is the
one-key way back to the list, and the pill names whichever window won. Stepping
into the session puts the cursor on the row of the session that is open, and
stepping back into the list leaves it there, so the list picks up where you are
instead of at the top of it, and `j`/`k` walk sessions and workspaces from there.
The step is the same whether it came from `Enter` on that row or from `Ctrl+l`:
opening a session and stepping right onto it both land the keys on the session
with the cursor on its row, which is why `Ctrl+l` from the list takes two presses
to reach the right column.

The cursor remembers the **row key** rather than the node it sits on. The app orders
a Workspace's sessions by how recently each one answered and rebuilds the rows as
that order changes, so the element under the cursor is replaced by a different object
holding the same session. Following the key keeps the cursor on the session being
read while the list moves around it, which is what stops a session that has just
answered from ending up above the cursor and reachable only by walking *up* to it; a
row that disappears altogether falls back inside the window it was in, so a lost row
still cannot move the keys into another column. `state.followKey` is the same idea
for the narrower case of a row the layer itself redrew by folding it.

The cursor's outline is drawn only while a column has the keys. The marker itself
stays on its row even in the session, because that is where `Ctrl+h` has to land,
so the drawing is scoped to the two columns by an attribute on the document body
that names the region. Without that scoping both rings appeared at once, one on a
list row and one around the focused half, and the window that would actually
answer `j` and `k` could no longer be told from the screen.

The one case that is not normal mode is a text field that
is not the composer: starting with a dialog input focused goes straight to insert
mode, because taking the keys there would eat what the dialog is for, and `i` gives
that field its caret back rather than pulling the focus into a composer behind the
dialog. `i` in the list refuses when the cursor is not a row in it, because a stale
cursor would otherwise open a session in whichever workspace the app happened to be
in, which is a session nobody asked for.

`j`/`k` walk the row cursor while the region is a column. Once the region is the
session they scroll the transcript by 48 pixels a press, with no smooth
animation, because a key you hold down should move at the speed you press it.
`Ctrl+d` and `Ctrl+u` still page half a screen the way plain `d` and `u` do, so
the pairs agree. `Ctrl+h` and `Ctrl+l` change window from anywhere, including
from inside the leap, where they close the card on the way out rather than
letting it keep swallowing the keys the next window needs. All four are read
before the mode dispatch, which matters for one of them: `Ctrl+d` pages the
transcript instead of reaching the leap's `d`, so a modified key can never delete
a workspace or archive a session.

Those four chords are safe to take. Every registered letter binding in every
`dsh-client-ui-*` bundle that ships in the archive was read for this, and the
whole set is the `Cmd` family: `Cmd+B`, `Cmd+Alt+B`, `Cmd+Shift+B`, `Cmd+T`,
`Cmd+Alt+T`, `Cmd+P`, `Cmd+Alt+P`, `Cmd+O`, `Cmd+Alt+O` and `Cmd+Shift+O`. No
client package registers a bare `Ctrl` chord at all, so `Ctrl+H`, `Ctrl+L`,
`Ctrl+U` and `Ctrl+D` are free. `Ctrl+H` and `Ctrl+L` reach the layer at all
because the handler tests for them before the guard that hands modified keys back
to the app, and `Ctrl+H` is the one that has to, since the plain `H` is now a
fold rather than a second way into the list. `Ctrl+J` and `Ctrl+K` are the same family and are bound the same way:
they exist because a region is a layer concept rather than a DOM one, and moving
real focus between the composer and the scroller is what keeps the application's
own idea of the caret in step with the marker this plugin draws. `Ctrl+K` blurs
the composer on the way up, and `Ctrl+J` focuses it on the way down without
turning on insert mode — that is the whole difference between it and `i`.

Inside a session, `i` and `Esc` are the two ends of a ladder. `i` gives the caret
to the composer and switches to insert mode, where the layer maps nothing but
`Esc`; the first `Esc` returns to normal mode with the box still focused and the
caret hidden, and the second leaves the layer. Nothing is blurred on the way down
the ladder, because blurring can commit or disturb a draft, so the caret is hidden
instead — inline and with priority, since the application's own rule for the
composer is more specific than any selector this bundle could ship. Hint mode and
the leap are reachable in normal mode even with the composer focused, which they
were not while "the composer has focus" was the only thing the layer knew.

Finding the columns is easier on one side than on the other. The right column
ships a stable marker, `data-rightbar-col`, on `css.rightbarCol` in
`dsh-client-ui-layout/src/client/AppFrame.tsx:61`, and the conversation column
ships three: `data-conversation-region` and `data-conversation-session` on the
column itself, and `data-conversation-scroll` on the scroller inside it, all from
`dsh-client-ui-conversation/src/client/skeleton/ConversationContent.tsx:187-204`.
`columnOf` matches those as one selector list, the right column first so a nested
case cannot be read as the centre, and `rowOf` matches `[data-row-key]` and then
checks the key's prefix, which is what separates "the user was in the list" from
"the user was in the conversation".

The left column ships nothing of its own, so the layer tries its own
`data-vimnav-sidebar` attribute (which only the smoke test's fake uses), the
sidebar's `data-sidebar-scrollport` on `SidebarRoot.tsx:416`, and
`data-sidebar-list-area`; if none of them answers it takes the first visible row
that is not inside the right column. That fallback is a heuristic rather than a
measurement, because `data-sidebar-scrollport` is only rendered while the sidebar
panel is expanded (`data-sidebar-scrollport={wide ? '' : undefined}`), so a
collapsed sidebar has to be handled by inference. An earlier version also tried
`aside` and `nav` here; both were guesses, and neither element exists in the app
frame, so they were removed.

The transcript is found by walking up from `data-vimnav-transcript`, which the
smoke test's fake uses, or from the shipped `data-conversation-scroll` marker on
`css.scrollBody` in
`dsh-client-ui-conversation/src/client/skeleton/ConversationContent.tsx:204`,
until an ancestor actually scrolls. The shipped attribute is tried first, since
that is the element the app itself treats as the transcript: the conversation
package's own README describes it as the first `[data-conversation-scroll]`
element inside `body`, and `src/client/input/editor/view-binding.ts:92` already
looks it up by `closest()`.

The composer is a Lexical `contenteditable` that carries `data-composer-input`
and `role="textbox"` on it, rendered at
`dsh-client-ui-conversation/src/client/input/editor/ComposerContentEditable.tsx:48`.
Nothing autofocuses it; the app calls `focus()` imperatively from
`src/client/input/facade.ts:597`, `src/client/input/editor/view-binding.ts:77`
and `src/client/input/editor/runtime.ts:383`, which is why `i` asks the element
for focus itself and treats a refusal as a message rather than an error.

## When Enter folds instead of opening

`Enter` and `o` decide what to do from one question: does the row carry
`aria-expanded` itself? The workspace row does, and its own click handler
toggles it, so the plugin clicks the row, stays in normal mode and keeps the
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

The selection starts on the row you are already on, and with no row cursor yet
that means the session the app has open, so the card never opens at the top of
the tree and makes you walk back to where you were. The app marks that row
itself: `aria-selected={selected}` on `data-row-key="session:${node.id}"` in
`Rows.tsx:659`, where `selected` is `node.id === currentId` (`Rows.tsx:627`).

| Key | Action |
| --- | --- |
| `j` / `k` | move the selection; the row cursor follows it, so the tree scrolls to the same row |
| `g` | start filtering: type part of a name, `Backspace` to erase, `Enter` to open |
| `/` | search the sessions by title, including the ones no row is showing: type, `Backspace` to erase, `Enter` to open, `Esc` back to the rows |
| `Enter` | open the selection, honouring the fold rule above |
| `Space` | open and leave in one key, whatever the row is |
| `m` | wait for a letter, then store the selected row under it |
| `'` | wait for a letter, then select the marked row |
| `M` | clear every mark |
| `d` | delete the selected workspace, or archive the selected session, after asking |
| `r` | rename the selected workspace or session, typing the new name into the card |
| `A` | archive the selected session, or unarchive one that already is archived. Capital, because `/` took the lowercase key |
| `i` / `o` | walk back / forward through the rows you opened, selecting each |
| `Ctrl+h` / `Ctrl+l` | close the card and hand the keys to the left or right column |
| `x` | close the leap, staying in normal mode |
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

`/` searches the sessions themselves rather than the rows on screen. It asks the
session service for the catalog the sidebar draws from — every session a
workspace holds, each with the title the app shows, including the ones a
collapsed workspace or an off-screen row is hiding — and then re-attaches the
rows it does know, so opening a visible result still boxes it while a result with
no row opens through the app's own `openSession(id)`. `Enter` never guesses: an
entry carries the id the catalog published, and the key refuses an entry without
one instead of handing the app an empty target. The list is built once, when `/`
is pressed, because typing cannot change which sessions exist, while `Space` on
the same card still indexes the rows in front of you. `Esc` backs out one step at
a time — the query, then the search, then the card — and while a query is being
typed a printable key is a character, so `A` archives nothing until the rows are
back.

### Acting on a row

Three keys change something instead of travelling: `d`, `r` and `A`. They write
through the same services the app's own row menu calls, so a delete, an archive
and a rename reached from the card are the same operation the pointer would have
run, and the app's rules apply unchanged. A rename is checked against the name in
the card's header, and a workspace rename refuses a name another workspace
already has before it spends a round trip.

The irreversible directions ask first. `d` on a workspace, `r` on either kind
and `A` on a live session put a question in the card, and only `y`, `Y` or
`Enter` answers yes, so a key pressed while browsing cannot remove anything.
When the app refuses to archive a session because it still has work running, the
question comes back naming that work and offers the stop-and-retry the app's own
dialog offers.

`A` on a session that already is archived needs no question, because that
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
letters before the composer sees them, and hand the letters back by switching to
insert mode — one key per `Esc`, and never by giving up the focus it needs for
`i` to be instant.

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

The DOM selectors the layer leans on were read out of the shipped bundles rather
than inferred from a running window, and each one is quoted with its file and
line under "Columns, the region, and what `j`/`k` mean there": the composer's
`data-composer-input`, the transcript's `data-conversation-scroll`, the right
column's `data-rightbar-col` and the sidebar's `data-sidebar-scrollport`. The
claim that the four Ctrl chords are free is that same kind of reading: a scan of
every `dsh-client-ui-*` package in the archive finds ten registered letter
bindings, all of them `Cmd`-modified, and no `Ctrl`-only chord anywhere.

Three rules come from the same source, and they are why `client.js` reads no
other service:

- A browser bundle resolves services through the context proxy, and what it
  refuses is narrower than the first reading of it suggested. The proxy's `get`
  trap (`@deepseek-ai/cordis/src/reflect.ts:146-186`) returns anything already on
  the context, then an accessor's value, and otherwise walks the fiber chain
  looking for a provision whose name matches — without consulting `inject` at
  all. The message that started this rule, `cannot get property "<name>" without
  inject`, is what falls out when the walk runs out of fibers; the neighbouring
  `cannot get required service "<name>" in inactive context` is the one reserved
  for a dependency the caller did declare and that is not active yet. So an
  undeclared read succeeds whenever a plugin further up the chain provides the
  service, which is why the `conversation` service is reachable here through the
  guarded `clientService('conversation')` helper even though the object declares
  only `inject: ['slots']`. That helper keeps its `try`/`catch` because a throw
  out of `apply` fails the whole fiber rather than one call, and because a thinner
  profile may genuinely not have the service; the optional `ctx.shortcuts` read is
  guarded the same way.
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
  status pill, the mode badge, help panel.
- `client-smoke.mjs` — headless test of the browser half: a minimal DOM, window
  and React, then the key handler driven directly. `node client-smoke.mjs` in
  this directory checks the module id, the injection list, the six slot
  registrations, the always-on normal mode, the panic chord suspending and
  resuming, the row cursor, workspace folding in place, hint labels, the leap with
  its filter, marks and history, mapped keys winning over a focused text field,
  `Esc` released to the application in normal mode and consumed in every other
  mode, the transcript scroll, the window chords and the plain keys that stay
  inside one window, a row redrawn under the cursor, a row re-sorted under it,
  normal and
  insert modes with the caret hidden and the badge drawn and reading `OFF` while
  suspended, `Ctrl+j`/`Ctrl+k` between the input box and the messages, a
  `pointerdown` into a field becoming insert, `i` making a session in the sidebar,
  the region following the user into a conversation, starting on the session the
  app marks open, the leap's delete, archive and rename keys against fake services, the session search
  that reaches a title no row is showing and opens it by the id the list published,
  that record what they were handed, and it renders each component once in every
  mode the leap card has, including the pill's standing legend — the four keys in
  normal mode, `Esc normal` in insert mode — and the fact that no re-render and no
  focus move publishes anything.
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
2026-12-17. The layer went into live use on 2026-12-19 and came back with two
reports — `Esc` did not release a focused composer, and `j`/`k` did not scroll —
and both are explained by the same gate rather than by a DOM guess: the release
was wired only to the handover `i` performs, and the region reached the session
only through `i` or `Ctrl+l`, so a layer with the keys on and the caret in the
composer had neither. That fix shipped, and the modes below are what replaced it on the same
day, in the same shape: the caret is hidden rather than blurred, the region is
named by a marker and a badge, and `Ctrl+j`/`Ctrl+k` are the two keys that move
real focus between the input box and the messages. Neither has been seen in the
live window yet, because the smoke test drives the key handler against a fake DOM
rather than the application, so the next live session is the confirmation.

The chord was also taken out of the normal path on 2026-12-19, at the user's
request: a layer that is armed and disarmed around every action is a layer fought
with, so normal mode is now the resting state, `i` starts typing, `Esc` steps back
one level and then belongs to the application, and `Ctrl+Space` survives only as the
panic switch. That change has not been seen in the live window either. The keys it
frees up are the ones the old entry chord used to need: `Esc` closes the
application's own popovers while the layer is on, and the badge under the composer
is never absent, so a layer that is suspended cannot be mistaken for one that failed
to load.

The window rule followed on the same day, at the user's request: `Enter` on a
session already left the keys on it, and `Ctrl+l` had to do the same, while plain
`h` had to stop carrying the keys back to the list. The three regions are now
windows, so `j`/`k`/`h`/`l` act on the window they are in — walking rows and
folding them in a column, scrolling the transcript and moving it sideways in the
session — and `Ctrl+h`/`Ctrl+l` are the only way the keys change window, skipping
one that is not on screen and saying so when there is none in that direction.
That change has not been seen in the live window either. It did turn up one real
bug while the smoke test was being adapted: a row folded earlier left a
remembered key behind (`state.followKey`) that kept steering the cursor, so
`Ctrl+h` into the list landed on the open session and the next `j` jumped back to
the folded row. Placing the cursor deliberately now retires that key, and the
test walks the list on the session it landed on. Eight mutations of that code were
each caught by a named assertion: the plain `h` leaving the window, `Ctrl+l`
stepping past the session, `Ctrl-h` walking right, a placed cursor not retiring the
fold key, entering a session leaving the cursor where the list was, the fold key
being forgotten when a row opens or closes, and a window that is not on screen
being landed on instead of skipped. Two of those are what the re-render test is
for: it swaps the row node under the cursor for a fresh one, the way the app
redraws a row it folds, and checks the cursor is still on it — which meant teaching
the fake's `appendChild` to move a node out of its previous parent's child list,
since without that a re-parented fixture stayed in two lists at once and two rows
could carry the cursor marker.

The region model rests on DOM signals read from the shipped sources: the
conversation column's own `data-conversation-session`, `data-conversation-content`
and `data-conversation-scroll`, which decide what "a conversation is on screen"
means, and the `aria-selected` on the open session's row, which is what puts the
row cursor and the leap on the conversation you are reading. If a future build
marks the open session some other way, `j`/`k` keep working off the column
markers, but the cursor and the leap fall back to the top of the tree again,
because nothing else in the window names the conversation on screen. The left
column is the other soft spot: it has no marker of its own, so
`Ctrl+h` falls back to "the first visible row outside the right column" whenever
the sidebar's scrollport is absent, which it is while the sidebar panel is
collapsed.

Whether the composer accepts a programmatic focus from a plugin has not been seen
live. The application focuses that same element imperatively from its own input
facade, so the call should land, but the focus calls are the first thing worth
checking on a real window: `i` and `Ctrl+j` both report honestly when they fail,
`the composer refused focus` or `the messages refused the keys`, rather than
claiming a move that did not happen. The sibling unknown is the hidden caret,
because the application's own caret colour is set inline on the composer: the
layer sets `caret-color: transparent` with `!important` and marks the element as
well, so one of the two should hold, but only a live window shows which.

The delete, archive and rename keys talk to the app's services through
`ctx.get`, which is a guess about how a client plugin may reach a service at
all: the smoke test hands the layer a fake context, so it proves the calls and
their arguments rather than the app's willingness to answer them. If a service
is absent, or refuses because the session is running work, the card reports the
refusal in the footer instead of failing silently, so the first live use will
show which of the two it was.

## The re-sort under the cursor, and a status line that stopped blinking

Both of these came out of the same stretch of live use, and the blinking had two
causes rather than one.

The list the cursor walks is re-ordered by the app, because a Workspace's sessions
are sorted by how recently each one answered and the rows are rebuilt as that order
changes. The cursor used to hold the *node*, so a rebuilt row dropped it, and the
fallback was the row the app has open — which left the session that had just
answered sitting somewhere above the user, reachable only by walking up to it. The
cursor now holds the row *key*: the node is replaced, the key is not, so the cursor
stays on the session being read and `j`/`k` carry on from where the user is. A row
that is gone for good falls back inside the window it was in rather than into
another column.

The blinking bar had two sources, and both of them were the layer publishing when
nothing had been asked of it. The mutation observer published after its own 150 ms
debounce, and a streaming session mutates the DOM continuously, so the pill
re-animated every few seconds for as long as a reply was arriving; the `focusin`
listener published whenever the application moved focus by itself, which is after
most renders. Neither publishes now, and the observer still does its actual work —
re-reading the rows, re-applying the caret rule and the focus marker.

The bar itself is no longer a report. It used to flash the last action for 2.6
seconds, which is what made it both loud and blinking; it is now a standing legend
that says only the keys — `Space leap · f hints · ? keys` in normal mode, `Esc
normal` in insert mode — with no mode word and no description of the mode, because
the badge under the composer already carries the mode word and the last action is
that badge's tooltip.

Five mutations of this round's code were each caught by a named assertion: the
cursor falling back to the open session, the observer publishing again, the focus
listener publishing again, the pill narrating the last action, and the legend
naming the mode.

Seven more mutations of the session search were each caught by a named assertion:
`/` opening the tree instead of the search, a catalog result losing the id the
app published, the list dropping the rows the catalog does not know, a typed
character never reaching the query, `Esc` leaving the search without putting the
rows back, the archive key moved back to the lowercase `a`, and the mirrored
`sessions.open` fallback swallowing every open.

## The cursor in the composer

The composer is the one surface the layer does not own. Its text belongs to a
Lexical contenteditable, so the draft is read by walking the box's own paragraphs,
and every motion and edit goes through the session's input machine: `captureInsertion()`
names the caret as a span guarded by the editor's revision, and `insertText(text, span)`
applies the change with the editor's own selection. The alternative — building a DOM
range by hand and asking `execCommand` — is invisible to Lexical, which reconciles its
caret and its model on the next render, so the motions looked dead in the running app
while the suite, whose fake editor believed the DOM, stayed green. Two paths remain on
purpose: the machine when the dock hands one over, and the DOM walk as the fallback for
a host that wires fewer services.

The ring normal mode draws around the input box is deliberately not the whole card,
because the card also holds the dock with the model, access and permission controls, and
a ring around it boxes those in with the text. The marker climbs from the editor to the
highest ancestor that is still inside the card and does not contain the dock, which is
the entry box in the app's shape and the editor itself when the dock shares a wrapper
with it.

`H` and `L` are deliberately absent from the draft motions. They are the fold keys,
and because the input box holds the keys by default they would otherwise have made
folding unreachable from the session window, which is a feature that was already
committed and working. `j` and `k` are motions only when the draft actually has more
than one line, so the common one-line composer keeps the scrolling pair it had.

The send used to be inferred rather than observed, from two timed looks at the box
after a plain `Enter`, because the bundle publishes no event that names a submission.
That turned out to be a guess about the application's timing rather than about the
message: the composer is only cleared once the Host has taken it, which can be long
after the key while a reply streams, so the timed looks are now the fallback. What is
read instead is the session's own input machine — `phase` leaves `plain` when a
submission is claimed — reached through `clientService('conversation')`, with the
scoped `input.for(scope)` route kept behind the id-addressed one, and the session id
taken from the mark the app writes on the centre column so the subscription is always
to the session the reader is standing in. Only a transition out of `plain` counts:
reading the snapshot when the subscription is made, rather than when it changes, is
the difference between arriving in a busy session and watching one submit.

The first draft of the guards tested `state.armed`, a flag that no longer exists after
the always-on refactor. Nothing in the suite would have caught it, because the feature
would have been dead in both the code and the tests; it was found by reading the state
block, which is the argument for reading the state block before writing the guards.

Eight mutations of this round were each caught by a named assertion: the normal-mode
intercept dropped, the bar never shown, a sent message not ending insert, `a` typing
at the cursor instead of after it, `j` no longer walking the draft's lines, `x` never
reaching the editor, the cursor ignoring which window is focused, and `I` typing at
the cursor instead of the start of the line.

Six more mutations, of the send subscription that replaced the timed looks, were each
caught by a named assertion: the subscription never armed, any busy phase read as a new
send, a send in normal mode announcing itself, a send with the caret in the messages, a
session already busy when the layer arrives in it, and a new session keeping the old
subscription. The last of those was invisible until the test stopped resetting the
fake's listener list before it, because a mutation that leaks a listener has to be
measured where the leak happens.

Eighteen mutations of the editing round were each caught by a named assertion: the
synthetic Enter read back as a second key, a send with nothing typed, a count that
never repeats a motion, a doubled operator read as a motion, a linewise span stopping
before its break, `e` not inclusive, the cursor never drawn as a block, the block drawn
one caret wide, `~` leaving the case alone, `X` taking the character under the cursor,
`p` pasting before the cursor, `u` not reaching the editor's history, a click into the
box carrying a half-typed command with it, `C-k` leaving one behind, a pause leaving
one behind, Enter sending from outside the box, `x` ignoring its count, and the yank
never reaching the register. Two of those only bit after the tests were sharpened: the
paste test had put the cursor at the end of the draft, where before and after are the
same place, and the pending-command test had pressed a key the operator branch eats
before it could reach the mode change it was testing.

Four more mutations close the round that followed, each caught: reading the composer's
children only when `childNodes` is an Array, the same guard on the box's own roots, a
ring that never reaches the card, and a ring that assumes every frame ships one. The
first two are the bug that made normal mode look inert in a live window while the suite
stayed green: a browser hands back a live `NodeList`, for which `Array.isArray` is
false, so every node looked like a leaf, the draft read as empty, the cursor collapsed
to index zero and each operator became a no-op, and the fake agreed because it stored
its children in a plain array. It now hands back a `NodeList`-shaped view of that array,
which is what turns those two mutations into failing tests instead of a second report.

One mutation survives on purpose. `enterNormal` clears a pending command as well, and
that clear is unreachable, because the only key that starts insert mode from normal
mode is a click, which clears it on its own path. The call stays as an invariant rather
than as a behaviour with a test: reading the state block is what found the same class of
mistake once already, in the `state.armed` guards that named a flag the always-on
refactor had removed.

Eighteen mutations of the round that put the editing behind the input machine were each
caught by a named assertion: the focused composer no longer winning over the first match
in the document, the ring drawn round the whole card, the ring climbing past the dock,
a control in the composer's own card read as outside the box, the dock's machine never
captured, the draft walk reading `childNodes` directly, the same guard on the box's own
roots, the app's caret ignored in favour of the DOM selection, the caret move never
going through the editor, the machine move asking nothing, an edit applied to a
collapsed span, a busy phase waking normal mode as well, a send from outside the box
counting, the composer branch never sending, the box's own motions never tried, the
synthetic `Enter` never dispatched, the block never drawn, and a delete keeping no
register.

Two of those needed the fake to be corrected first, and both corrections are about the
harness, not the plugin. A detached fake field kept `document.activeElement` and its
marker, so it answered for the composer in every later block; a browser drops focus when
a focused node is removed, and the fake now does the same. The fake input machine's
`reset()` clears its listeners while the layer still believes it is subscribed, and
`watchInputPhase()` leaves an unchanged session alone, so a test that resets the machine
must also name another session to make the layer take its subscription again; the test
that covers a send from a control in the card does exactly that and asserts the listener
count, because a subscription that was never taken is silent in both directions.
