/**
 * vim-nav — browser half.
 *
 * A modal keyboard layer for the DeepSeek Harness web GUI. Vimium is the
 * inspiration for hint mode; everything else (the row cursor, the mode) comes
 * from Vim's own model of an explicit normal mode.
 *
 * WHY IT DOES NOT USE ctx.shortcuts FOR THE KEYS
 *
 * An earlier build of this plugin registered configurable commands with
 * `ctx.shortcuts.register` and measured what happened when the user pressed
 * them: the registry accepted both, and neither ever fired. That build is
 * documented in README.md under "Measurements". So this file owns its keys
 * directly: one capture-phase `keydown` listener on the window, reading
 * modifiers off the event itself and mapping them for as long as the plugin is
 * loaded.

 *
 * The listener runs from the moment the plugin loads, in normal mode, so the
 * window has exactly two modes rather than a layer that comes and goes: `i`
 * starts typing, `Esc` stops, and the entry chord is kept only as a panic switch
 * that hands every key back to the application. Normal mode never types: a
 * character key that would land in the focused field is swallowed, and the caret
 * is hidden so the field does not invite it.
 */

window.__ModuleLoader__.load({
  id: '@aman/dsh-vim-nav',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /* ------------------------------------------------------------------ *
     * Options. These mirror VIM_NAV_DEFAULTS in index.js; the client half
     * has no host Config service to read, so they live here too.
     * ------------------------------------------------------------------ */

    const OPTIONS = {
      keys: 'ctrl+space',
      hints: true,
      rows: true,
      scroll: true,
      hud: true,
      leap: true,
      hintScope: 'root',
    }

    const MAX_HINTS = 400

    /* ------------------------------------------------------------------ *
     * State and a tiny subscription so React sees changes.
     * ------------------------------------------------------------------ */

    const listeners = new Set()
    let tick = 0

    const state = {
      // The layer is on from the moment the plugin loads. There is no arm step,
      // because a navigation mode you enter and leave around every action is a
      // mode you fight; `suspended` is the opposite of that, a panic switch on the
      // same chord for the moment when the layer is in the way of the app's keys.
      suspended: false,
      // The key mode. `normal` maps keys and keeps the composer focused with the
      // caret hidden, `insert` hands every key to that field, and `hint`, `help`
      // and `leap` are screens drawn over normal until they back out.
      mode: 'normal', // 'normal' | 'insert' | 'hint' | 'help' | 'leap'
      ready: false,
      // When the last message was published. The pill is not furniture in normal
      // mode, so it shows itself for a moment after something happens and then
      // gets out of the way; the badge in the composer dock is what says the mode.
      publishedAt: 0,
      sequence: '',
      rows: [],
      rowsLabel: 'rows 0',
      lastAction: '',
      hints: [],
      hintTyped: '',
      hintTotal: 0,
      // Leap: the translucent index of every row, over the top of the window.
      leapMode: 'browse', // 'browse' | 'goto' | 'mark' | 'jump'
      leapItems: [],
      leapIndex: 0,
      leapTotal: 0,
      leapQuery: '',
      leapMarks: [],
      leapHistory: [],
      leapHistoryIndex: -1,
      // A workspace delete, a session archive or a rename waits here while the
      // leap asks for the confirmation: the card draws the question and the
      // keyboard answers it.
      leapAction: null,
      // The row the cursor owes its position to once the app has re-rendered.
      // Folding a workspace replaces the row under the cursor, and without this
      // the cursor drops to the top of the list instead of staying where the
      // user put it.
      followKey: '',
      // Which column owns the keys: the left sidebar, the right one, or the
      // conversation in the middle. It decides what `j`/`k` mean, because the
      // same two keys walk a list in a column and read the session in a session.
      region: 'left', // 'left' | 'session' | 'right'
      // Which half of the session holds the keys: the composer at the bottom, or
      // the messages above it. `j`/`k` scroll either way, so this is what the
      // focus marker and the bottom-bar mode label read, and what `C-k`/`C-j`
      // and `i` move.
      focus: 'composer', // 'composer' | 'transcript'
      // The Vim cursor inside the input box, as an index into the draft's
      // flattened characters. The bar is drawn from it and every motion writes
      // it, so `null` means the layer has not placed it since it took the keys.
      cursor: null,
      // What the input box is in the middle of: a count being typed, an operator
      // waiting for its motion, or `r` waiting for the character it replaces. Each
      // is cleared by anything that is not a step of it, the way Vim does, so a
      // half-typed command cannot leak into the next one.
      count: '',
      op: '', // '' | 'd' | 'c' | 'y'
      opCount: 1,
      replace: false,
      // The last text an operator took, for `p` and `P`. One register is enough
      // for a chat box; Vim's named registers are not what this is for.
      register: '',
    }

    function subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }

    function currentVersion() {
      return tick
    }

    function publish(message) {
      if (message !== undefined) state.lastAction = message
      state.publishedAt = Date.now()
      tick += 1
      for (const listener of Array.from(listeners)) listener()
    }

    function useVimNavState() {
      const [, force] = React.useReducer((n) => n + 1, 0)
      React.useEffect(() => subscribe(force), [])
      return state
    }

    /* ------------------------------------------------------------------ *
     * Keys.
     * ------------------------------------------------------------------ */

    const NAMED_CODES = {
      space: 'Space',
      esc: 'Escape',
      escape: 'Escape',
      enter: 'Enter',
      tab: 'Tab',
      slash: 'Slash',
      '?': 'Slash',
      ';': 'Semicolon',
      "'": 'Quote',
      ',': 'Comma',
      '.': 'Period',
      '/': 'Slash',
      '[': 'BracketLeft',
      ']': 'BracketRight',
      '\\': 'Backslash',
      '`': 'Backquote',
      '-': 'Minus',
      '=': 'Equal',
    }

    /**
     * Parse 'ctrl+space' or 'ctrl+alt+v' into a matcher. A bare letter produces
     * a binding that matches the letter with no modifiers held.
     */
    function parseKeySpec(spec) {
      const parts = String(spec || '')
        .toLowerCase()
        .split('+')
        .map((part) => part.trim())
        .filter(Boolean)
      const key = parts.pop()
      if (key === undefined) return null

      let code = NAMED_CODES[key]
      if (code === undefined) {
        if (key.length === 1 && key >= 'a' && key <= 'z') code = 'Key' + key.toUpperCase()
        else if (key.length === 1 && key >= '0' && key <= '9') code = 'Digit' + key
        else return null
      }

      return {
        code,
        ctrl: parts.includes('ctrl') || parts.includes('control'),
        alt: parts.includes('alt') || parts.includes('option'),
        shift: parts.includes('shift'),
        meta: parts.includes('meta') || parts.includes('cmd') || parts.includes('command'),
        raw: String(spec || ''),
      }
    }

    function matchesSpec(event, spec) {
      if (spec === null) return false
      return (
        event.code === spec.code &&
        event.ctrlKey === spec.ctrl &&
        event.altKey === spec.alt &&
        event.shiftKey === spec.shift &&
        event.metaKey === spec.meta
      )
    }

    /* ------------------------------------------------------------------ *
     * DOM helpers.
     * ------------------------------------------------------------------ */

    function isTextTarget(element) {
      if (element === null || typeof element !== 'object') return false
      const name = element.tagName
      if (name === 'INPUT' || name === 'TEXTAREA' || name === 'SELECT') return true
      if (element.isContentEditable === true) return true
      const role = element.getAttribute?.('role')
      return role === 'textbox'
    }

    function isVisible(element) {
      if (!element.isConnected) return false
      const rect = element.getBoundingClientRect()
      if (rect.width < 4 || rect.height < 4) return false
      const style = window.getComputedStyle(element)
      if (style.visibility === 'hidden' || style.display === 'none') return false
      if (parseFloat(style.opacity) < 0.1) return false
      return true
    }

    function isOurUi(element) {
      return element.closest?.('[data-vimnav-ui]') !== null
    }

    function describeElement(element) {
      if (!element) return 'nothing'
      const label =
        element.getAttribute?.('aria-label') ||
        element.getAttribute?.('title') ||
        element.textContent?.trim() ||
        ''
      const short = label.length > 34 ? label.slice(0, 32) + '…' : label
      const tag = element.tagName?.toLowerCase() || '?'
      const role = element.getAttribute?.('role')
      return short ? `${tag}${role ? `[${role}]` : ''} “${short}”` : `${tag}${role ? `[${role}]` : ''}`
    }

    /** Vimium-style labels: home row first, then two letters for the overflow. */
    function makeLabels(count) {
      const first = 'asdfghjklqwertyuiopzxcvbnm'.split('')
      const rest = 'asdfghjklqwertyuiopzxcvbnm'.split('')
      const labels = []
      for (const a of first) {
        labels.push(a)
        if (labels.length >= count) return labels
      }
      for (const a of rest) {
        for (const b of rest) {
          labels.push(a + b)
          if (labels.length >= count) return labels
        }
      }
      return labels
    }

    /* ------------------------------------------------------------------ *
     * Hints: every visible click target in scope, labelled.
     * ------------------------------------------------------------------ */

    const HINT_SELECTOR = [
      'button',
      'a[href]',
      '[role="button"]',
      '[role="tab"]',
      '[role="menuitem"]',
      '[role="option"]',
      '[role="treeitem"]',
      'li[class]',
      'summary',
      '[onclick]',
      '[data-vimnav-hint]',
    ].join(',')

    function hintRoot() {
      if (OPTIONS.hintScope === 'sidebar') {
        return (
          document.querySelector('[data-vimnav-sidebar]') ||
          document.querySelector('aside') ||
          document.body
        )
      }
      if (OPTIONS.hintScope === 'conversation') {
        return document.querySelector('main') || document.body
      }
      return document.body
    }

    function collectHints() {
      const root = hintRoot()
      const found = []
      const seen = new Set()
      const candidates = root.querySelectorAll(HINT_SELECTOR)

      for (const element of candidates) {
        if (found.length >= MAX_HINTS) break
        if (seen.has(element)) continue
        if (isOurUi(element)) continue
        if (!isVisible(element)) continue
        const style = window.getComputedStyle(element)
        if (style.pointerEvents === 'none') continue
        if (element.hasAttribute('disabled')) continue
        // Skip a target whose own ancestor is already a target: the nearest one
        // is what a click would actually hit.
        let duplicate = false
        for (const other of found) {
          if (other.contains(element)) {
            duplicate = true
            break
          }
        }
        if (duplicate) continue
        seen.add(element)
        found.push(element)
      }

      const labels = makeLabels(found.length)
      return found.map((element, index) => ({ element, label: labels[index] }))
    }

    function refreshHints() {
      const hints = collectHints()
      state.hints = hints
      state.hintTotal = hints.length
      state.hintTyped = ''
      return hints
    }

    function matchingHints() {
      // A target can vanish between the label and the key, because a popover
      // closes or a turn collapses, and a stale entry would keep a prefix
      // ambiguous: one letter would have two candidates, only one of them real.
      state.hints = state.hints.filter((hint) => isVisible(hint.element))
      const typed = state.hintTyped
      if (typed === '') return state.hints
      return state.hints.filter((hint) => hint.label.startsWith(typed))
    }

    /* ------------------------------------------------------------------ *
     * The row cursor.
     * ------------------------------------------------------------------ */

    const ROW_SELECTOR = [
      '[role="treeitem"]',
      '[role="tab"]',
      '[role="option"]',
      '[role="listitem"]',
      '[data-vimnav-row]',
    ].join(',')

    const CURSOR_ATTRIBUTE = 'data-vimnav-current'

    let cursorElement = null
    // The row the cursor is on, by name rather than by node. The app re-sorts a
    // Workspace's sessions by how recently each one answered and rebuilds the rows
    // as it does, so the element under the cursor is replaced with a different node
    // holding the same session. Remembering the key is what keeps the cursor on
    // that session while the list moves around it.
    let cursorKey = ''

    const ROW_KEY_ATTRIBUTE = 'data-row-key'
    const EXPANDED_ATTRIBUTE = 'aria-expanded'

    /**
     * The name of a row as a person reads it, with the whitespace flattened so
     * the leap list does not draw a two-line entry for a three-word title.
     */
    function labelOf(element) {
      const label =
        element.getAttribute?.('aria-label') ||
        element.getAttribute?.('title') ||
        element.textContent ||
        ''
      return String(label).replace(/\s+/g, ' ').trim().slice(0, 90)
    }

    /**
     * What kind of row this is. The app labels its own rows with
     * `data-row-key="workspace:…"` and `data-row-key="session:…"`, which is
     * both the nearest thing to a stable identity the DOM offers and a better
     * answer than the ARIA role, because every row in this tree is a `treeitem`.
     */
    function rowKindOf(element) {
      const key = element.getAttribute?.(ROW_KEY_ATTRIBUTE)
      if (typeof key === 'string' && key.includes(':')) return key.slice(0, key.indexOf(':'))
      const role = element.getAttribute?.('role')
      if (typeof role === 'string' && role !== '') return role
      return String(element.tagName || 'row').toLowerCase()
    }

    /**
     * A row's identity that survives a re-render. `data-row-key` is written by
     * the app; the fallback is the kind plus the label, which is stable while
     * the list order is.
     */
    function rowKeyOf(element) {
      const key = element.getAttribute?.(ROW_KEY_ATTRIBUTE)
      if (typeof key === 'string' && key !== '') return key
      return `${rowKindOf(element)}:${labelOf(element)}`
    }

    /**
     * The twisty of an expandable row, or null when the row does not fold. A
     * workspace and a sub-workspace are `div[role="treeitem"][aria-expanded]`
     * whose own click handler toggles them, so the row is its own toggle.
     *
     * Only the row's own attribute counts. Searching inside it for
     * `aria-expanded` was a mistake worth recording: the app's context-menu
     * trigger (`ContextMenuButton` in `@deepseek-ai/dsh-client-ui-context-menu`)
     * sets `aria-expanded` from its open state unconditionally, so the "..." 
     * button that ships inside every session row reads as a collapsed
     * disclosure control, and clicking it opens the session's settings menu
     * instead of the session.
     */
    function toggleOf(element) {
      if (element === null || element === undefined) return null
      if (element.hasAttribute?.('aria-haspopup') === true) return null
      if (element.hasAttribute?.(EXPANDED_ATTRIBUTE) === true) return element
      return null
    }

    /** True, false, or null when the row does not fold at all. */
    function rowExpanded(element) {
      const toggle = toggleOf(element)
      if (toggle === null) return null
      return toggle.getAttribute?.(EXPANDED_ATTRIBUTE) !== 'false'
    }

    function collectRows() {
      const found = []
      const seen = new Set()
      for (const element of document.querySelectorAll(ROW_SELECTOR)) {
        if (seen.has(element)) continue
        if (isOurUi(element)) continue
        if (!isVisible(element)) continue
        // A row inside another row is the inner detail of the same thing.
        let nested = false
        for (const other of found) {
          if (other.contains(element)) {
            nested = true
            break
          }
        }
        if (nested) continue
        seen.add(element)
        found.push(element)
      }
      return found
    }

    function clearCursor() {
      if (cursorElement !== null) {
        cursorElement.removeAttribute?.(CURSOR_ATTRIBUTE)
        cursorElement = null
      }
      cursorKey = ''
    }

    function setCursor(element) {
      if (cursorElement === element) {
        if (element !== null && element !== undefined) cursorKey = rowKeyOf(element)
        return
      }
      // Placing the cursor deliberately is what the remembered fold key was for, so
      // it retires here. Without this a row folded earlier keeps steering the cursor:
      // `C-h` into the list would land on the open session and the next `j` would
      // jump back to the folded row instead of walking on from where the user is.
      state.followKey = ''
      clearCursor()
      cursorElement = element
      if (element !== null && element !== undefined) {
        cursorKey = rowKeyOf(element)
        element.setAttribute?.(CURSOR_ATTRIBUTE, '')
        element.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      }
    }

    /**
     * The session row the app is showing as open. Its rows carry
     * `aria-selected="true"` while their id matches the session the main area is
     * displaying, which is the only thing in the DOM that names the conversation
     * being read.
     */
    function currentSessionRow(rows) {
      for (const row of rows) {
        if (rowKindOf(row) !== 'session') continue
        if (row.getAttribute?.('aria-selected') === 'true') return row
      }
      return null
    }

    /** Where the cursor starts: the session you are in, or the top of the list. */
    function startRow(rows) {
      return currentSessionRow(rows) || rows[0] || null
    }

    /** The rows of one window: the left list, the session, or the right column. */
    function rowsInWindow(rows, where) {
      const root = where === 'right' ? rightSidebarRoot() : where === 'left' ? leftSidebarRoot() : null
      if (root === null || root === undefined) return rows
      return rows.filter((row) => root.contains(row))
    }

    function ensureCursor() {
      const rows = collectRows()
      state.rows = rows
      state.rowsLabel = `rows ${rows.length}`
      // A fold re-renders the row it happened on. Following the key rather than
      // the node keeps the cursor on the workspace the user just collapsed,
      // which is where they asked to remain.
      if (state.followKey !== '') {
        const wanted = rows.find((row) => rowKeyOf(row) === state.followKey)
        if (wanted !== undefined) {
          state.followKey = ''
          setCursor(wanted)
          return rows
        }
      }
      if (cursorElement !== null && !rows.includes(cursorElement)) {
        // The app rebuilt the row rather than moving it. The session under the
        // cursor is still the same session, so the cursor follows its key instead
        // of falling back to whichever row the app happens to be showing: a
        // re-sort used to put the cursor back on the open session, which left a
        // session that had just answered sitting above the cursor and reachable
        // only by walking up to it. When the row is gone for good the cursor falls
        // back inside the *window* it was in, so losing a row still cannot move
        // the keys into another column.
        const wanted = cursorKey
        clearCursor()
        const same = wanted === '' ? undefined : rows.find((row) => rowKeyOf(row) === wanted)
        const home = same === undefined ? rowsInWindow(rows, state.region) : []
        const landing = same !== undefined ? same : home.length > 0 ? home[0] : startRow(rows)
        if (landing !== null && landing !== undefined) setCursor(landing)
      }
      if (cursorElement === null && rows.length > 0) setCursor(startRow(rows))
      return rows
    }

    function moveRow(delta) {
      const rows = ensureCursor()
      if (rows.length === 0) {
        publish('no rows here')
        return
      }
      const index = cursorElement === null ? -1 : rows.indexOf(cursorElement)
      const next = index < 0 ? (delta > 0 ? 0 : rows.length - 1) : index + delta
      const clamped = Math.max(0, Math.min(rows.length - 1, next))
      const target = rows[clamped]
      setCursor(target)
      publish(`${clamped + 1}/${rows.length} · ${describeElement(target)}`)
    }

    function activate(element) {
      if (element === null || element === undefined) return false
      // A press is replayed in order, and pointer events come first: React
      // handlers listen on them as often as on `click`, and a lone click skips
      // the pressed state many components switch on before they open anything.
      const base = { bubbles: true, cancelable: true, view: window, button: 0 }
      const held = { ...base, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: 1 }
      const PointerCtor = typeof window.PointerEvent === 'function' ? window.PointerEvent : MouseEvent
      const pressed = [
        [PointerCtor, 'pointerdown', held],
        [MouseEvent, 'mousedown', held],
        [PointerCtor, 'pointerup', { ...held, buttons: 0 }],
        [MouseEvent, 'mouseup', { ...held, buttons: 0 }],
        [MouseEvent, 'click', base],
      ]
      for (const [Ctor, type, options] of pressed) {
        try {
          element.dispatchEvent(new Ctor(type, options))
        } catch {
          /* an element that refuses one event still gets the rest */
        }
      }
      // A synthetic click does not move focus. Nudge it when the target wants it.
      if (typeof element.focus === 'function') {
        try {
          element.focus({ preventScroll: true })
        } catch {
          /* an unfocusable div is fine */
        }
      }
      return true
    }

    /**
     * Open one row under the cursor.
     *
     * A workspace or a sub-workspace folds where it stands, and the layer stays
     * standing on that row, because collapsing one level is a step of browsing the
     * tree rather than the end of the journey. Everything else is a
     * destination: the click has been made, so the layer leaves and the view it
     * opened keeps the keyboard.
     */
    function openRow(element) {
      const label = labelOf(element) || describeElement(element)
      const toggle = toggleOf(element)
      if (toggle !== null) {
        const wasOpen = rowExpanded(element) === true
        state.followKey = rowKeyOf(element)
        activate(toggle)
        publish(`${wasOpen ? 'collapsed' : 'expanded'} ${label} — normal`)
        return
      }
      leapRemember(element, label, rowKindOf(element))
      settleAfterOpen(element, label)
      activate(element)
    }

    /**
     * Where the keys stand after an activation has opened something. The layer
     * stays in normal mode, because the alternative is a layer that has to be
     * started again for the next row, which is the one thing this mode exists to
     * avoid. What changes is the region: opening a workspace or a session puts a
     * conversation on screen, so the keys follow the user there and `j`/`k` scroll
     * it instead of walking a list the user has just left.
     */
    function settleAfterOpen(element, label) {
      const kind = rowKindOf(element)
      state.mode = 'normal'
      state.sequence = ''
      state.focus = 'composer'
      if (kind === 'session' || kind === 'workspace') {
        state.region = 'session'
        publish(`opened ${label} — normal · j/k scroll · C-h back to the list`)
      } else {
        publish(`opened ${label} — normal`)
      }
      // The application focuses the composer as the new session settles, and the
      // caret would blink there in a mode that does not type.
      setCaretHidden(true)
      markFocusedElement()
    }

    /**
     * The workspace a sidebar row sits in. The tree nests sessions under the
     * workspace that owns them, so the row's own key names it when the cursor is
     * on a workspace, and the nearest ancestor carrying a workspace key names it
     * when the cursor is on a session. A tree that renders flat answers null, and
     * the caller then lets the app inherit the current or most recent workspace.
     */
    function workspaceIdOfRow(row) {
      if (row === null || row === undefined) return null
      const PREFIX = 'workspace:'
      const fromKey = (key) =>
        typeof key === 'string' && key.slice(0, PREFIX.length) === PREFIX ? key.slice(PREFIX.length) : null
      if (rowKindOf(row) === 'workspace') return fromKey(rowKeyOf(row))
      let node = row.parentElement || null
      while (node !== null && node !== undefined) {
        if (typeof node.matches === 'function' && node.matches('[data-row-key]') && rowKindOf(node) === 'workspace') {
          const id = fromKey(rowKeyOf(node))
          if (id !== null) return id
        }
        node = node.parentElement || null
      }
      return null
    }

    /**
     * `i` in the sidebar: a new session in the workspace the cursor is standing
     * in. The application's own `uiWorkspace.startSession` is preferred over
     * `sessions.create`, because it is the path the app's own New Session button
     * takes: it resolves the blank the workspace already expects and puts the new
     * session on screen. `sessions.create` stays as the fallback for a build whose
     * UI layer does not expose it.
     */
    function newSessionHere() {
      if (cursorElement === null) ensureCursor()
      const row = cursorElement
      // The key belongs to the list, so it only acts when the cursor really is a row
      // in the sidebar. Without that check a stale cursor, or one left in the
      // conversation, made `i` open a session in whatever workspace the app
      // happened to be in, which is a session the user did not ask for.
      const left = leftSidebarRoot()
      if (row === null || left === null || left.contains(row) === false) {
        publish('i needs a row in the list — C-h to the sidebar first')
        return
      }
      const label = labelOf(row) || describeElement(row)
      const workspaceId = workspaceIdOfRow(row)
      const where = workspaceId === null ? 'new session' : `new session in ${label}`
      const ui = clientService('uiWorkspace')
      if (ui !== undefined && typeof ui.startSession === 'function') {
        try {
          if (workspaceId === null) ui.startSession()
          else ui.startSession(workspaceId)
          publish(where)
        } catch (error) {
          publish(`the app refused a new session: ${messageOf(error)}`)
        }
        return
      }
      const sessions = clientService('sessions')
      if (sessions !== undefined && typeof sessions.create === 'function') {
        Promise.resolve(sessions.create(workspaceId === null ? undefined : { workspaceId }))
          .then((id) => {
            if (ui !== undefined && typeof ui.openSession === 'function' && id !== null && id !== undefined) {
              ui.openSession(id)
            }
            publish(where)
          })
          .catch((error) => publish(`the app refused a new session: ${messageOf(error)}`))
        return
      }
      publish('this build has no new-session entry point')
    }

    /* The columns, as the running app actually marks them: the centre column
     * carries `data-conversation-session` plus `data-conversation-region` and
     * `data-conversation-scroll` inside it
     * (`dsh-client-ui-conversation/src/client/skeleton/ConversationContent.tsx:187-204`);
     * the right column carries `data-rightbar-col`
     * (`dsh-client-ui-layout/src/client/AppFrame.tsx:61`); the left column ships
     * no attribute of its own, so a tree row or its own scroll port stands in.
     */
    const RIGHT_COLUMN_MARKER = '[data-vimnav-sidebar-right],[data-rightbar-col]'
    const LEFT_COLUMN_MARKER = '[data-vimnav-sidebar],[data-sidebar-scrollport],[data-sidebar-list-area]'
    const SESSION_COLUMN_MARKER =
      '[data-conversation-session],[data-conversation-scroll],[data-conversation-region]'

    /**
     * The left column has no marker of its own in the app frame, and its scroll
     * port is only rendered while it is wide
     * (`dsh-client-ui-sidebar/src/client/SidebarRoot.tsx:416`), so the tree rows
     * are the dependable answer and these two are the fast one.
     */
    function leftSidebarRoot() {
      return (
        document.querySelector('[data-vimnav-sidebar]') ||
        document.querySelector('[data-sidebar-scrollport]') ||
        document.querySelector('[data-sidebar-list-area]') ||
        null
      )
    }

    function rightSidebarRoot() {
      return (
        document.querySelector('[data-vimnav-sidebar-right]') ||
        document.querySelector('[data-rightbar-col]') ||
        null
      )
    }

    /** The sidebar tree row an element sits in, if it sits in one at all. */
    function rowOf(element) {
      if (element === null || element === undefined || typeof element.closest !== 'function') return null
      const row = element.closest('[data-row-key]')
      if (row === null) return null
      const kind = rowKindOf(row)
      return kind === 'workspace' || kind === 'session' ? row : null
    }

    /** Which column an element belongs to, or null when nothing claims it. */
    function columnOf(element) {
      if (element === null || element === undefined || typeof element.closest !== 'function') return null
      if (element.closest(RIGHT_COLUMN_MARKER) !== null) return 'right'
      if (element.closest(LEFT_COLUMN_MARKER) !== null) return 'left'
      if (element.closest(SESSION_COLUMN_MARKER) !== null) return 'session'
      return null
    }

    /** Whether a conversation is on screen at all. */
    function sessionOpen() {
      return (
        document.querySelector('[data-conversation-session]') !== null ||
        document.querySelector('[data-conversation-content]') !== null ||
        document.querySelector('[data-conversation-scroll]') !== null
      )
    }

    /**
     * Where the keys land when the layer arms. The layer follows the user rather
     * than resetting to the sidebar: start from the list and `j`/`k` walk it, start
     * with a conversation on screen and `j`/`k` read it, which is the reason the
     * region exists at all. `h`/`C-h` and `l`/`C-l` move it afterwards.
     */
    function initialRegion() {
      const active = document.activeElement
      if (rowOf(active) !== null) return 'left'
      const column = columnOf(active)
      if (column !== null) return column
      if (sessionOpen()) return 'session'
      return 'left'
    }

    /**
     * Move the cursor into a column and remember that the column owns the keys,
     * because that is what `j`/`k` read to decide whether they walk a list or
     * scroll the conversation.
     */
    /**
     * The windows the frame has, in the order they sit on screen: the left sidebar,
     * the conversation, then the right column. Neovim's window model is the reason
     * `C-h` and `C-l` exist as a pair: every other key stays inside the window the
     * keys are in, and only those two chords change which window that is.
     */
    const WINDOW_ORDER = ['left', 'session', 'right']

    /** Whether the frame is showing that window at all. */
    function windowOpen(where) {
      if (where === 'session') return sessionOpen()
      if (where === 'right') return rightSidebarRoot() !== null
      return leftSidebarRoot() !== null
    }

    /**
     * `C-h` / `C-l`: the next window in that direction, skipping the ones the frame
     * does not have. Left to right this is the list, the conversation and the other
     * column, so `C-l` out of the list lands on the session being read instead of
     * jumping over it to the right column.
     */
    function stepWindow(direction) {
      let index = WINDOW_ORDER.indexOf(state.region)
      if (index < 0) index = 1
      for (let next = index + direction; next >= 0 && next < WINDOW_ORDER.length; next += direction) {
        if (windowOpen(WINDOW_ORDER[next]) === false) continue
        focusRegion(WINDOW_ORDER[next])
        return
      }
      publish(`no window ${direction > 0 ? 'to the right' : 'to the left'}`)
    }

    /**
     * The conversation's window. The caret stays out of the way, the marker lands on
     * the box or on the messages, and the row of the session being read keeps the
     * cursor so `C-h` returns to it. This is the state opening a row from the list
     * leaves behind, which is what makes `C-l` out of that list the same move.
     */
    function focusSession() {
      const from = state.region
      const input = composerInput()
      if (input !== null) focusQuietly(input)
      state.region = 'session'
      state.focus = 'composer'
      setCaretHidden(true)
      markFocusedElement()
      if (from !== 'session') {
        const row = currentSessionRow(collectRows())
        if (row !== null) setCursor(row)
      }
      publish('session · normal — i types, j/k scroll, C-h and C-l move windows')
    }

    function focusRegion(where) {
      if (where === 'session') {
        focusSession()
        return
      }
      const right = where === 'right'
      const name = right ? 'right sidebar' : 'left sidebar'
      const from = state.region
      state.region = right ? 'right' : 'left'
      markFocusedElement()
      const root = right ? rightSidebarRoot() : leftSidebarRoot()
      let first = root?.querySelector(ROW_SELECTOR) || null
      // The left column ships no marker of its own in the app frame, and its
      // scrollport is only rendered while the panel is expanded. So rather than
      // trust a container, take the first visible row that is not in the right
      // column: that is the sidebar list.
      if (first === null && !right) {
        const rightbar = rightSidebarRoot()
        first = collectRows().find((row) => rightbar === null || !rightbar.contains(row)) || null
      }
      // Arriving from the session, the cursor lands on the session being read, so
      // `j`/`k` walk the tree from where the user actually is rather than from the
      // top of a list they then have to search. A cursor already in the column is
      // left where it stood.
      if (from === 'session' && !right) {
        first = currentSessionRow(collectRows()) || first
      } else if (cursorElement !== null && root !== null && root.contains?.(cursorElement) === true) {
        first = cursorElement
      }
      if (first) {
        setCursor(first)
        publish(`${name} · ${describeElement(first)}`)
      } else {
        publish(`no ${name} row`)
      }
    }

    /** Scroll the transcript. Walks up to the first scrollable ancestor of the turns. */
    function transcriptScroller() {
      const seed =
        document.querySelector('[data-conversation-scroll]') ||
        document.querySelector('[data-vimnav-transcript]') ||
        document.querySelector('main') ||
        document.body
      let node = seed
      while (node !== null && node !== undefined && node !== document.body) {
        const style = window.getComputedStyle(node)
        const overflow = style.overflowY
        if ((overflow === 'auto' || overflow === 'scroll') && node.scrollHeight > node.clientHeight + 4) {
          return node
        }
        node = node.parentElement
      }
      return document.scrollingElement || document.documentElement
    }

    function scrollTranscript(where) {
      const scroller = transcriptScroller()
      if (where === 'top') scroller.scrollTo({ top: 0, behavior: 'smooth' })
      else if (where === 'bottom') scroller.scrollTo({ top: scroller.scrollHeight, behavior: 'smooth' })
      else scroller.scrollBy({ top: where * (scroller.clientHeight || 400), behavior: 'smooth' })
      publish(where === 'top' ? 'top' : where === 'bottom' ? 'newest' : 'scrolled')
    }

    /** Pixels one `j`/`k` press moves the transcript: a line, near enough. */
    const TRANSCRIPT_LINE = 48

    /**
     * One line of transcript per press. `j`/`k` mean this once the session owns
     * the keys, which is the whole reason the layer tracks a region: the same two
     * keys walk a list in a column and read a conversation in the session.
     */
    function scrollTranscriptLine(direction) {
      const scroller = transcriptScroller()
      scroller.scrollBy({ top: direction * TRANSCRIPT_LINE, behavior: 'auto' })
      publish(direction > 0 ? 'a line down' : 'a line up')
    }

    /**
     * The message composer: a `contenteditable` that ships `data-composer-input`
     * with `role="textbox"` on it. Focus in this app is imperative rather than
     * declarative, so the layer has to ask for it instead of expecting the app to
     * have focused it already.
     */
    function composerInput() {
      // A pane can be kept mounted while another is on screen, and `querySelector`
      // answers with the first match in document order rather than the one the user
      // is looking at — so the composer that holds the focus wins and the first
      // match is only the fallback.
      const focused = composerFrom(document.activeElement)
      if (focused !== null) return focused
      return composerFrom(null)
    }

    /**
     * The composer `element` belongs to, or the first in the document when it is
     * given nothing. A control in the composer's own card (a model picker, an
     * attachment button) still answers with that card's editor, so the keys stay
     * with the box the control sits under.
     */
    function composerFrom(element) {
      if (element === null || element === undefined) {
        return (
          document.querySelector('[data-composer-input]') ||
          document.querySelector('[role="textbox"][aria-multiline="true"]') ||
          document.querySelector('textarea') ||
          null
        )
      }
      if (typeof element.closest === 'function') {
        const inside = element.closest('[data-composer-input]')
        if (inside !== null && inside !== undefined) return inside
        const card = element.closest('[data-composer-card]')
        if (card !== null && card !== undefined && typeof card.querySelector === 'function') {
          const inCard = card.querySelector('[data-composer-input]')
          if (inCard !== null && inCard !== undefined) return inCard
        }
      }
      if (element.tagName === 'TEXTAREA' || element.tagName === 'INPUT') return element
      return null
    }

    /**
     * The caret as the editor itself reports it, in the draft's own coordinates,
     * or `null` when no input machine has been handed to the layer. The token also
     * carries the draft revision an edit has to be made against, so it is kept
     * whole rather than reduced to its start.
     */
    function composerInsertion() {
      const actions = composerActions
      if (actions === null || actions === undefined) return null
      if (typeof actions.captureInsertion !== 'function') return null
      try {
        const span = actions.captureInsertion()
        if (span === null || span === undefined || typeof span.start !== 'number') return null
        return span
      } catch {
        return null
      }
    }

    /**
     * Move the editor's own selection to `index`, so the caret the user sees and
     * the caret the editor holds are the same thing. A collapsed span with no text
     * only selects the position: making the edit real through the editor is what
     * the hand-built DOM range could never do, because Lexical reconciles its
     * selection on the next render and would put the caret back.
     *
     * Returns `true` when the editor accepted the move, `false` when it refused
     * (the revision moved on, the span did not resolve) and `null` when there is
     * no input machine to ask.
     */
    function composerMachineMove(index) {
      const token = composerInsertion()
      if (token === null || typeof composerActions.insertText !== 'function') return null
      try {
        return composerActions.insertText('', { start: index, end: index, draftRev: token.draftRev }) === true
      } catch {
        return false
      }
    }

    /**
     * Make an edit through the editor. Empty `text` over a range deletes it, which
     * is what the editor's own span replacement does with a collapsed selection.
     * Returns `true` on acceptance, `false` on refusal and `null` with no machine.
     */
    function composerMachineEdit(from, to, text) {
      const token = composerInsertion()
      if (token === null || typeof composerActions.insertText !== 'function') return null
      try {
        return composerActions.insertText(text, { start: from, end: to, draftRev: token.draftRev }) === true
      } catch {
        return false
      }
    }

    /**
     * `i`: the caret goes into the composer and the layer becomes insert, so a
     * message can be typed without leaving the layer. `Esc` comes back to normal
     * without giving the field up, and the region moves to the session with it,
     * because that is where the user now is.
     */
    function focusComposer() {
      const foreign = document.activeElement
      if (isTextTarget(foreign) && composerOwns(foreign) === false) {
        // The field that already holds the focus is not the composer, so it belongs
        // to something the user opened: a dialog's input, a rename box, a search
        // field. `i` gives that field its caret back rather than pulling the focus
        // to a composer the user is not looking at, which would also leave the
        // dialog open and typing into nothing.
        state.mode = 'insert'
        state.region = 'session'
        state.cursor = null
        hideComposerBar()
        setCaretHidden(false)
        markFocusedElement()
        publish('insert — typing in the field that has the focus · Esc returns to normal')
        return true
      }
      const input = composerInput()
      if (input === null) {
        publish('no composer here')
        return false
      }
      if (!focusQuietly(input)) {
        publish('the composer refused focus')
        return false
      }
      state.mode = 'insert'
      state.region = 'session'
      state.focus = 'composer'
      state.cursor = null
      hideComposerBar()
      clearComposerPending()
      setCaretHidden(false)
      markFocusedElement()
      publish('insert — a message can be typed · Esc returns to normal')
      return true
    }

    /* ------------------------------------------------------------------ *
     * Normal and insert, and the two marks that make the mode visible.
     *
     * Normal keeps the composer focused and takes the caret away, which is the
     * modal contract at its cheapest: nothing is blurred, so no draft is
     * interrupted, but a key that maps to nothing is swallowed rather than typed.
     * `insert` is the other half, and only `i` or a click into a field enters it.
     * ------------------------------------------------------------------ */

    const CARET_ATTRIBUTE = 'data-vimnav-caret'
    const FOCUS_ATTRIBUTE = 'data-vimnav-focus'

    /** The field whose caret this layer is hiding, and the value it had before. */
    let caretElement = null
    let caretPrevious = ''

    /** The element marked as focused in normal mode. */
    let focusedElement = null

    /**
     * The session's own hand on the draft, captured from the composer-dock props.
     * The composer is Lexical's, and its DOM is not a contract in two ways that
     * bite: a DOM range set by hand does not move Lexical's own selection (its
     * next reconciliation puts the caret back where it was), and an `execCommand`
     * edit never enters the editor's state. The input machine is the contract —
     * `captureInsertion` reports the caret in the draft's own coordinates and
     * `insertText` makes an edit over one — so the layer asks it first and keeps
     * the DOM walk as the fallback for a slot that hands no machine over.
     */
    let composerActions = null

    /**
     * The Vim cursor's bar, and the timers that watch for a send. They live here
     * rather than beside the cursor code because `markFocusedElement` is the seam
     * every mode change already goes through, and the bar is placed or withdrawn
     * from there.
     */
    let caretBar = null
    let sendWatch = []

    /**
     * Events this layer dispatched itself, counted rather than flagged so a nested
     * dispatch cannot end the guard early. Anything in flight belongs to the
     * application: re-reading the Enter that was just sent to it is how one send
     * becomes a loop.
     */
    let syntheticKeys = 0

    /**
     * Raised while the layer focuses something itself. `focus()` fires `focusin`
     * synchronously, and the listener that turns a focused field into insert mode
     * must not read the layer's own call as a click, or `C-j` would land in
     * insert mode and contradict the key it came from.
     */
    let quietFocus = 0

    /**
     * Hide the caret of whichever field holds focus, or give it back. The style
     * is written inline and with priority because the application's own rule for
     * the composer is more specific than any selector this bundle could ship, and
     * the attribute stays as the fallback for a build that strips inline styles.
     */
    function setCaretHidden(hidden) {
      if (hidden !== true) {
        if (caretElement === null) return
        if (caretPrevious === '') caretElement.style?.removeProperty?.('caret-color')
        else caretElement.style?.setProperty?.('caret-color', caretPrevious)
        caretElement.removeAttribute?.(CARET_ATTRIBUTE)
        caretElement = null
        caretPrevious = ''
        return
      }
      const active = document.activeElement
      if (!isTextTarget(active)) return
      if (caretElement === active) return
      setCaretHidden(false)
      caretElement = active
      caretPrevious = active.style?.getPropertyValue?.('caret-color') || ''
      active.style?.setProperty?.('caret-color', 'transparent', 'important')
      active.setAttribute?.(CARET_ATTRIBUTE, 'hidden')
    }

    /** Focus a field without letting the layer's own `focusin` listener read it as a click. */
    function focusQuietly(element) {
      if (element === null || element === undefined) return false
      if (typeof element.focus !== 'function') return false
      quietFocus += 1
      try {
        element.focus({ preventScroll: true })
      } catch {
        try {
          element.focus()
        } catch {
          return false
        }
      } finally {
        quietFocus -= 1
      }
      return true
    }

    /** Whether an element is the composer or lives inside it. */
    function composerOwns(element) {
      if (element === null || element === undefined) return false
      const input = composerInput()
      if (input === null) return false
      if (element === input) return true
      if (typeof input.contains === 'function' && input.contains(element) === true) return true
      // A control in the composer's own card (a model picker, an attachment button)
      // is part of the box the user is typing in, so the keys stay with it. The card
      // must be the SAME card, or a second pane's control would claim them.
      if (typeof element.closest === 'function' && typeof input.closest === 'function') {
        const card = element.closest('[data-composer-card]')
        if (card !== null && card !== undefined && input.closest('[data-composer-card]') === card) return true
      }
      return false
    }

    /**
     * The one element normal mode marks as focused. The messages are marked on
     * their scrollport rather than on a turn, because a turn is replaced on every
     * streamed token and a box around one would flicker.
     */
    /**
     * `h` / `l`: a move inside the window the keys are in, which is what Neovim's
     * `h` and `l` are, and never a move between windows — that is `C-h` and `C-l`
     * and nothing else. In a column the move is the fold under the cursor, `l`
     * opening it and `h` closing it. In the session it is the transcript's sideways
     * scroll, the only honest horizontal motion a conversation has.
     */
    function withinWindow(direction) {
      if (state.region === 'session') {
        const scroller = transcriptScroller()
        const before = scroller.scrollLeft || 0
        scroller.scrollBy({ left: direction * TRANSCRIPT_LINE, behavior: 'auto' })
        const after = scroller.scrollLeft || 0
        if (after === before) {
          publish(`nothing to the ${direction > 0 ? 'right' : 'left'} here — C-h and C-l move windows`)
        } else {
          publish(direction > 0 ? 'sideways right' : 'sideways left')
        }
        return true
      }
      ensureCursor()
      const row = cursorElement
      if (row === null) {
        publish('no row here')
        return true
      }
      const label = labelOf(row) || describeElement(row)
      const toggle = toggleOf(row)
      const expanded = rowExpanded(row)
      if (toggle === null || expanded === null) {
        publish(`${label} does not fold — C-h and C-l move windows`)
        return true
      }
      if (direction > 0 && expanded === false) {
        state.followKey = rowKeyOf(row)
        activate(toggle)
        publish(`expanded ${label}`)
        return true
      }
      if (direction < 0 && expanded === true) {
        state.followKey = rowKeyOf(row)
        activate(toggle)
        publish(`collapsed ${label}`)
        return true
      }
      publish(direction > 0 ? `${label} is already open` : `${label} is already closed`)
      return true
    }

    /**
     * The element the composer's focus ring is drawn on. The layer's own idea of
     * "the composer" is the Lexical editor, which is a box inside the card that
     * carries the border the user reads as the input box, so a ring there sits
     * inside that border. The card now carries the frame, but it also carries the
     * dock, so the ring is drawn on the entry section alone; the editor is the
     * fallback for a frame without a card.
     */
    function composerRing() {
      const input = composerInput()
      if (input === null) return null
      if (typeof input.closest !== 'function') return input
      const card = input.closest('[data-composer-card]')
      if (card === null || card === undefined) return input
      // The card is not only the input box: it also holds the dock with the model,
      // access and permission controls, and a ring around the card would draw a box
      // around those, which is what the user reported. The ring belongs on the
      // text-entry section, so it climbs from the editor to the highest ancestor
      // that is still inside the card and does NOT contain the dock.
      let reached = input
      for (
        let node = input.parentElement;
        node !== null && node !== undefined && node !== card;
        node = node.parentElement
      ) {
        if (typeof node.querySelector === 'function' && node.querySelector('[data-composer-dock]') !== null) break
        reached = node
      }
      return reached
    }

    function markFocusedElement() {
      // Which window has the keys, written where the drawing can read it. The row
      // cursor and the composer ring are two different markers, and both used to be
      // drawn at once: the row is remembered while the session has the keys, so the
      // list wore a ring it was not answering for. The attribute names the window,
      // and the row cursor's outline is scoped to the two columns.
      const documentBody = document.body
      if (documentBody !== null && documentBody !== undefined) {
        if (state.suspended === true) documentBody.removeAttribute?.('data-vimnav-region')
        else documentBody.setAttribute?.('data-vimnav-region', state.region)
      }
      // The Vim cursor in the input box belongs to the focus this function is
      // about to mark, so it is placed or withdrawn here instead of at each of the
      // callers that move the keys.
      positionComposerBar()
      // The send subscription follows the session on screen, and every mode and
      // region change comes through here, so this is where it is armed.
      watchInputPhase()
      let target = null
      let kind = ''
      if (state.suspended === false && state.region === 'session') {
        kind = state.focus === 'transcript' ? 'transcript' : 'composer'
        target = kind === 'transcript' ? transcriptScroller() : composerRing()
      }
      if (focusedElement !== null && focusedElement !== target) {
        focusedElement.removeAttribute?.(FOCUS_ATTRIBUTE)
        focusedElement = null
      }
      if (target === null || target === undefined) return
      if (typeof target.setAttribute !== 'function') return
      focusedElement = target
      target.setAttribute(FOCUS_ATTRIBUTE, kind)
    }

    /** `normal`: the keys are the layer's and the caret stays out of the way. */
    function enterNormal(message) {
      state.mode = 'normal'
      state.sequence = ''
      clearComposerPending()
      setCaretHidden(true)
      markFocusedElement()
      syncComposerCursor()
      publish(message || 'normal')
    }

    /**
     * `C-j`: the input box takes focus back inside normal mode, so the caret is
     * not there and `i` is still the key that starts typing.
     */
    function focusComposerNormal() {
      const input = composerInput()
      if (input === null) {
        publish('no composer here')
        return
      }
      focusQuietly(input)
      state.mode = 'normal'
      state.region = 'session'
      state.focus = 'composer'
      clearComposerPending()
      setCaretHidden(true)
      markFocusedElement()
      syncComposerCursor()
      publish('input box · normal — i to type, j/k to scroll, Esc leaves')
    }

    /**
     * `C-k`: the keys go up to the messages. The composer gives up the live focus
     * with them, so the application's own idea of where the caret is agrees with
     * the marker this layer draws.
     */
    function focusTranscript() {
      const scroller = transcriptScroller()
      if (scroller === null) {
        publish('no messages here')
        return
      }
      clearComposerPending()
      const active = document.activeElement
      if (isTextTarget(active) && composerOwns(active)) {
        setCaretHidden(false)
        try {
          active.blur?.()
        } catch {
          /* a field that cannot blur still loses the keys */
        }
      }
      state.mode = 'normal'
      state.region = 'session'
      state.focus = 'transcript'
      state.cursor = null
      hideComposerBar()
      markFocusedElement()
      publish('messages · j/k scroll · C-j back to the input box · i to type')
    }

    /* ------------------------------------------------------------------ *
     * A Vim cursor inside the composer.
     *
     * The composer is a contenteditable owned by Lexical, so its draft lives in
     * text nodes and every change has to travel through the live Selection. The
     * cursor is one bar drawn outside the editor, because a node appended inside
     * the Lexical root is reconciled away on the next render.
     * ------------------------------------------------------------------ */

    /**
     * The children of a node, as an array. A browser hands back a live `NodeList`,
     * which is array-like and not an Array, so `Array.isArray(node.childNodes)` is
     * false there: reading it that way made every node look like a leaf and the
     * composer's draft look empty, which cost a round of the cursor and every
     * operator in it. The test harness now stores its children in a plain array and
     * hands back the same `NodeList` shape, so the two cannot drift again.
     */
    function childNodesOf(node) {
      const children = node === null || node === undefined ? null : node.childNodes
      if (children === null || children === undefined) return []
      if (Array.isArray(children) === true) return children
      if (typeof children.length !== 'number') return []
      const list = []
      for (let at = 0; at < children.length; at += 1) list.push(children[at])
      return list
    }

    function composerSurface() {
      const input = composerInput()
      if (input === null || input === undefined) return null
      const tag = typeof input.tagName === 'string' ? input.tagName : ''
      return tag === 'TEXTAREA' || tag === 'INPUT' ? null : input
    }

    /**
     * The draft, flattened: one string, plus one caret point per character. A
     * `<br>` and a block boundary both read as a newline, so a Lexical document
     * becomes the text a user typed and `points.length === text.length + 1` holds.
     */
    function composerDraft() {
      const surface = composerSurface()
      if (surface === null) {
        const field = composerInput()
        const value = field !== null && field !== undefined && typeof field.value === 'string' ? field.value : ''
        return { surface: null, field, text: value, points: null }
      }
      const characters = []
      const points = []
      const visit = (node) => {
        const children = childNodesOf(node)
        if (children.length === 0) {
          if (node.nodeType === 3) {
            const data = typeof node.data === 'string' ? node.data : ''
            for (let at = 0; at < data.length; at += 1) {
              characters.push(data[at])
              points.push([node, at])
            }
          } else if (node.tagName === 'BR') {
            characters.push('\n')
            points.push([node, 0])
          }
          return
        }
        const block = node.tagName === 'P' || node.tagName === 'DIV' || node.tagName === 'LI'
        if (block === true && characters.length > 0 && characters[characters.length - 1] !== '\n') {
          characters.push('\n')
          points.push([node, 0])
        }
        for (const child of children) visit(child)
      }
      const roots = childNodesOf(surface)
      for (const child of roots) visit(child)
      points.push([surface, null])
      return { surface, field: null, text: characters.join(''), points }
    }

    /** Where the caret sits, as an index into that flattened draft. */
    function composerCaret() {
      const draft = composerDraft()
      const last = draft.points === null ? draft.text.length : Math.max(0, draft.points.length - 1)
      // The app's own caret is the authoritative reading. It is what the editor
      // reconciles to, and the DOM selection can lag behind it or be a position the
      // flattened points cannot name exactly.
      const token = composerInsertion()
      if (token !== null) return { ...draft, index: Math.max(0, Math.min(token.start, last)) }
      if (draft.points === null) {
        const field = draft.field
        const raw = field !== null && field !== undefined && typeof field.selectionStart === 'number' ? field.selectionStart : draft.text.length
        return { ...draft, index: Math.max(0, Math.min(raw, draft.text.length)) }
      }
      const selection = typeof window.getSelection === 'function' ? window.getSelection() : null
      if (selection === null || selection.rangeCount === 0) return { ...draft, index: 0 }
      const range = selection.getRangeAt(0)
      for (let at = 0; at < draft.points.length; at += 1) {
        const point = draft.points[at]
        if (point[0] !== range.startContainer) continue
        const wanted = point[1] === null ? (point[0].childNodes?.length ?? 0) : point[1]
        if (wanted === range.startOffset) return { ...draft, index: at }
      }
      // Nothing matched. A caret at the END of a text run carries an offset equal to
      // the run's length, and a run of n characters only contributes offsets 0..n-1,
      // so the position after its last character is the point that follows it — the
      // common case for a caret where typing stopped, and the one that used to fall
      // through to index 0 and look like "the cursor jumped to the start".
      const container = range.startContainer
      if (container !== null && container !== undefined && typeof container.data === 'string') {
        let tail = -1
        for (let at = 0; at < draft.points.length; at += 1) {
          if (draft.points[at][0] === container) tail = at
        }
        if (tail >= 0) return { ...draft, index: Math.min(tail + 1, last) }
      }
      return { ...draft, index: 0 }
    }

    /** Put the caret on one of those points. The focus never moves. */
    function setComposerCaret(index) {
      const draft = composerDraft()
      const last = draft.points === null ? draft.text.length : Math.max(0, draft.points.length - 1)
      const at = Math.max(0, Math.min(index, last))
      // The editor's own selection comes first: a range built by hand here is
      // invisible to Lexical, which reconciles its caret back on the next render,
      // and that is why the motions appeared dead in the running app.
      const moved = composerMachineMove(at)
      if (moved === true) {
        state.cursor = at
        positionComposerBar()
        return true
      }
      if (moved === false) {
        // The editor refused the span, which a revision that moved on explains. A
        // DOM range would be undone by the same reconciliation, so nothing is
        // claimed as done.
        return false
      }
      if (draft.surface === null) {
        const field = draft.field
        if (field === null || field === undefined || typeof field.setSelectionRange !== 'function') return false
        field.setSelectionRange(at, at)
        state.cursor = at
        return true
      }
      const point = draft.points === null ? undefined : draft.points[at]
      if (point === undefined) return false
      const end = point[1] === null ? (point[0].childNodes?.length ?? 0) : point[1]
      const range = document.createRange()
      try {
        range.setStart(point[0], end)
        range.collapse(true)
      } catch {
        return false
      }
      const selection = typeof window.getSelection === 'function' ? window.getSelection() : null
      if (selection === null) return false
      selection.removeAllRanges()
      selection.addRange(range)
      state.cursor = at
      positionComposerBar()
      return true
    }

    /* The motions, over the flat draft, where a word is a Vim word. */
    function isDraftWord(character) {
      return character !== undefined && /[\w\u00c0-\uffff]/.test(character)
    }
    function draftLineStart(text, at) {
      const found = text.lastIndexOf('\n', Math.max(0, at - 1))
      return found === -1 ? 0 : found + 1
    }
    function draftLineEnd(text, at) {
      const found = text.indexOf('\n', at)
      return found === -1 ? text.length : found
    }
    function draftLineStep(text, at, step) {
      const start = draftLineStart(text, at)
      const column = at - start
      if (step < 0) {
        if (start === 0) return 0
        const above = draftLineStart(text, start - 1)
        return Math.min(above + column, draftLineEnd(text, above))
      }
      const end = draftLineEnd(text, at)
      if (end >= text.length) return text.length
      const below = end + 1
      return Math.min(below + column, draftLineEnd(text, below))
    }
    function draftWordForward(text, at) {
      let cursor = at
      while (cursor < text.length && isDraftWord(text[cursor])) cursor += 1
      while (cursor < text.length && isDraftWord(text[cursor]) === false) cursor += 1
      return cursor
    }
    function draftWordBackward(text, at) {
      let cursor = at
      while (cursor > 0 && isDraftWord(text[cursor - 1]) === false) cursor -= 1
      while (cursor > 0 && isDraftWord(text[cursor - 1])) cursor -= 1
      return cursor
    }
    function draftWordEnd(text, at) {
      let cursor = Math.min(at, text.length)
      while (cursor < text.length && isDraftWord(text[cursor]) === false) cursor += 1
      while (cursor < text.length - 1 && isDraftWord(text[cursor + 1])) cursor += 1
      return cursor
    }
    function draftFirstWord(text, at) {
      const end = draftLineEnd(text, at)
      let cursor = draftLineStart(text, at)
      while (cursor < end && (text[cursor] === ' ' || text[cursor] === '\t')) cursor += 1
      return cursor
    }

    /** The cursor belongs to normal mode over a focused composer. */
    function composerCursorVisible() {
      return (
        state.suspended === false &&
        state.mode === 'normal' &&
        state.region === 'session' &&
        state.focus === 'composer' &&
        composerInput() !== null
      )
    }

    function composerBar() {
      if (caretBar === null) {
        caretBar = document.createElement('div')
        caretBar.setAttribute('data-vimnav-ui', '')
        caretBar.setAttribute('data-vimnav-caret-bar', '')
      }
      return caretBar
    }

    function hideComposerBar() {
      if (caretBar !== null) caretBar.style.display = 'none'
    }

    /**
     * Draw the bar where the caret is. A collapsed range in a contenteditable has
     * no box of its own, so the point is measured with a range and the element is
     * only the fallback for an empty block.
     */
    function positionComposerBar() {
      if (composerCursorVisible() === false) {
        hideComposerBar()
        return null
      }
      const draft = composerDraft()
      if (draft.surface === null) {
        hideComposerBar()
        return null
      }
      const at = typeof state.cursor === 'number' ? state.cursor : 0
      const points = draft.points
      const measure = (from, to) => {
        const head = points === null ? undefined : points[from]
        if (head === undefined) return null
        const tail = to === undefined || points === null ? undefined : points[to]
        const offsetOf = (point) => (point[1] === null ? (point[0].childNodes?.length ?? 0) : point[1])
        const range = document.createRange()
        try {
          range.setStart(head[0], offsetOf(head))
          if (tail === undefined) range.collapse(true)
          else range.setEnd(tail[0], offsetOf(tail))
          return typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null
        } catch {
          return null
        }
      }
      const measured = points === null ? null : measure(Math.min(at, points.length - 1), undefined)
      const glyph = points === null ? null : measure(at, at + 1)
      const box = draft.surface.getBoundingClientRect()
      const line = measured !== null && measured.height > 0 ? measured : box
      const height = Math.max(12, Math.round(line.height))
      // A block only makes sense over one glyph on the caret's own line: past the
      // end of a line there is nothing to cover, and a selection would draw a box
      // the width of the paragraph.
      const covers = glyph !== null &&
        glyph.width > 0 &&
        glyph.width <= Math.max(24, height * 1.5) &&
        Math.abs(glyph.top - line.top) < 2
      const bar = composerBar()
      bar.style.top = `${Math.round(line.top)}px`
      bar.style.height = `${height}px`
      if (covers === true) {
        bar.style.left = `${Math.round(glyph.left)}px`
        bar.style.width = `${Math.round(glyph.width)}px`
        bar.setAttribute('data-vimnav-caret-shape', 'block')
      } else {
        bar.style.left = `${Math.round(measured !== null && measured.height > 0 ? measured.left : box.left)}px`
        bar.style.width = '2px'
        bar.setAttribute('data-vimnav-caret-shape', 'bar')
      }
      bar.style.display = 'block'
      if (bar.parentNode !== document.body && typeof document.body.appendChild === 'function') {
        document.body.appendChild(bar)
      }
      return bar
    }

    /** Entering normal mode over the composer starts the cursor where the caret is. */
    function syncComposerCursor() {
      if (composerCursorVisible() === false) {
        hideComposerBar()
        return
      }
      state.cursor = composerCaret().index
      positionComposerBar()
    }

    /** `x`: delete the character under the cursor, through the editor's own path. */
    function deleteComposerCharacter(at, text) {
      if (at >= text.length) return true
      // The editor first. An `execCommand` deletion never enters Lexical's state,
      // so its next render puts the character back — which is the "dd does nothing"
      // in the report, seen one character at a time.
      const throughEditor = composerMachineEdit(at, at + 1, '')
      if (throughEditor === true) {
        setComposerCaret(at)
        return true
      }
      if (throughEditor === false) return false
      const draft = composerDraft()
      if (draft.surface === null) {
        const field = draft.field
        if (field === null || field === undefined) return false
        if (typeof field.setSelectionRange === 'function') field.setSelectionRange(at, at + 1)
        let done = false
        try {
          done = document.execCommand?.('delete') === true
        } catch {
          done = false
        }
        if (done === false && typeof field.value === 'string') {
          field.value = `${field.value.slice(0, at)}${field.value.slice(at + 1)}`
        }
        setComposerCaret(at)
        return true
      }
      const first = draft.points?.[at]
      const second = draft.points?.[at + 1]
      if (first === undefined || second === undefined) return true
      const start = first[1] === null ? (first[0].childNodes?.length ?? 0) : first[1]
      const end = second[1] === null ? (second[0].childNodes?.length ?? 0) : second[1]
      const range = document.createRange()
      try {
        range.setStart(first[0], start)
        range.setEnd(second[0], end)
      } catch {
        return false
      }
      const selection = typeof window.getSelection === 'function' ? window.getSelection() : null
      if (selection === null) return false
      selection.removeAllRanges()
      selection.addRange(range)
      let done = false
      try {
        done = document.execCommand?.('delete') === true
      } catch {
        done = false
      }
      if (done === false) return false
      setComposerCaret(at)
      return true
    }

    /** `i` and its relatives put the caret somewhere and then start typing there. */
    function openInsertAt(index) {
      setComposerCaret(index)
      return focusComposer()
    }

    /* ------------------------------------------------------------------
     * Editing the draft
     *
     * The operators are Vim's, over the same flat draft the motions use: a
     * motion is a pure function from one index to the next, an operator is the
     * span between two of them, and every change travels through the editor's
     * own command interface, because Lexical owns that document and reverts a
     * write made behind its back.
     * ------------------------------------------------------------------ */

    /**
     * Replace a span of the draft. The span is selected and the editor is asked
     * to apply the change, so its model, its undo history and the caret all stay
     * in step. A plain field that takes no command interface is the fallback, and
     * there the value is written directly.
     */
    function editComposerRange(from, to, text) {
      const draft = composerDraft()
      if (Number.isFinite(from) === false || Number.isFinite(to) === false) return false
      const length = draft.text.length
      const high = Math.max(from, to)
      const start = Math.max(0, Math.min(from, high, length))
      const end = Math.max(0, Math.min(high, length))
      if (end === start && text === '') return true
      // The editor's own span replacement first, in the draft's coordinates. This is
      // the only edit path that updates the editor's model, its undo history and its
      // caret together; the selection-and-`execCommand` path below stays for the
      // hosts that hand no input machine over, such as the test harness.
      const throughEditor = composerMachineEdit(start, end, text)
      if (throughEditor === true) {
        setComposerCaret(start + text.length)
        return true
      }
      if (throughEditor === false) return false
      const ask = () => {
        try {
          if (text !== '') return document.execCommand?.('insertText', false, text) === true
          return document.execCommand?.('delete') === true
        } catch {
          return false
        }
      }
      if (draft.surface === null) {
        const field = draft.field
        if (field === null || field === undefined) return false
        if (typeof field.setSelectionRange === 'function') field.setSelectionRange(start, end)
        if (ask() === false && typeof field.value === 'string') {
          field.value = `${field.value.slice(0, start)}${text}${field.value.slice(end)}`
        }
        setComposerCaret(start + text.length)
        return true
      }
      const points = draft.points
      const head = points === null ? undefined : points[start]
      const tail = points === null ? undefined : points[end]
      if (head === undefined || tail === undefined) return false
      const offsetOf = (point) => (point[1] === null ? (point[0].childNodes?.length ?? 0) : point[1])
      const range = document.createRange()
      try {
        range.setStart(head[0], offsetOf(head))
        range.setEnd(tail[0], offsetOf(tail))
      } catch {
        return false
      }
      const selection = typeof window.getSelection === 'function' ? window.getSelection() : null
      if (selection === null) return false
      selection.removeAllRanges()
      selection.addRange(range)
      if (ask() === false) return false
      setComposerCaret(start + text.length)
      return true
    }

    /** The index a motion points at, or null when the key is not one here. */
    function draftMotion(key, text, at) {
      switch (key) {
        case 'h':
          return at - 1
        case 'l':
          return at + 1
        case '0':
          return draftLineStart(text, at)
        case '^':
          return draftFirstWord(text, at)
        case '$':
          return draftLineEnd(text, at)
        case 'w':
          return draftWordForward(text, at)
        case 'b':
          return draftWordBackward(text, at)
        case 'e':
          return draftWordEnd(text, at)
        case 'G':
          return text.length
        // H and L are deliberately not motions here: they are the fold keys, and
        // a composer that swallowed them would make folding unreachable from this
        // window. A one-line draft has nowhere to go, so j and k keep scrolling
        // the messages, which is the same reason.
        case 'j':
          return text.includes('\n') ? draftLineStep(text, at, 1) : null
        case 'k':
          return text.includes('\n') ? draftLineStep(text, at, -1) : null
        default:
          return null
      }
    }

    /**
     * Where a motion lands after a count. Each motion is a pure function of the
     * draft, so a count is that same function applied again from where the last
     * step stopped, which is what makes `3w` land where three `w`s do.
     */
    function motionFar(key, text, at, count) {
      let cursor = at
      for (let step = 0; step < count; step += 1) {
        const next = draftMotion(key, text, cursor)
        if (next === null) return null
        if (next === cursor) break
        cursor = next
      }
      return cursor
    }

    /**
     * The span an operator takes. A doubled operator is linewise, the whole line
     * with its newline, so a paste adds a line rather than joining two. Any other
     * motion makes a span from where the operator was pressed to where the motion
     * lands, with `e` inclusive because it is the one motion that points at a
     * character instead of at the gap before one.
     */
    function operatorSpan(key, text, at, count) {
      if (key === state.op) {
        const from = draftLineStart(text, at)
        let cursor = at
        for (let step = 1; step < count; step += 1) {
          const beyond = draftLineEnd(text, cursor)
          if (beyond >= text.length) break
          cursor = beyond + 1
        }
        const end = draftLineEnd(text, cursor)
        return { from, to: end < text.length ? end + 1 : end }
      }
      const far = motionFar(key, text, at, count)
      if (far === null) return null
      const to = key === 'e' ? Math.min(far + 1, text.length) : far
      return { from: Math.min(at, to), to: Math.max(at, to) }
    }

    /** How a taken span reads in the pill: short, with its line breaks shown. */
    function describeTaken(taken) {
      const flat = taken.replace(/\n/g, '⏎')
      return flat.length > 16 ? `${flat.slice(0, 16)}…` : flat
    }

    /** What an operator does with a span: it yanks it, or it takes it away. */
    function applyOperator(span) {
      const op = state.op
      const taken = composerDraft().text.slice(span.from, span.to)
      state.op = ''
      state.opCount = 1
      state.count = ''
      state.register = taken
      if (op === 'y') {
        setComposerCaret(span.from)
        publish(taken === '' ? 'nothing to yank' : `yanked ${taken.length} · ${describeTaken(taken)}`)
        return true
      }
      if (editComposerRange(span.from, span.to, '') === false) {
        publish('the editor refused the change')
        return true
      }
      if (op === 'c') return focusComposer()
      publish(taken === '' ? 'nothing to delete' : `deleted ${taken.length} · ${describeTaken(taken)}`)
      return true
    }

    /** `D` and `C`: an operator, a span, and no motion left to wait for. */
    function applySpan(op, from, to) {
      state.op = op
      state.opCount = 1
      state.count = ''
      return applyOperator({ from, to })
    }

    /** `p` and `P`: the register into the draft, after the cursor or before it. */
    function pasteComposerRegister(after) {
      if (state.register === '') {
        publish('the register is empty')
        return true
      }
      const draft = composerCaret()
      const where = after === true ? Math.min(draft.index + 1, draft.text.length) : draft.index
      if (editComposerRange(where, where, state.register) === false) {
        publish('the editor refused the paste')
        return true
      }
      publish(`pasted ${state.register.length}`)
      return true
    }

    /** `o` and `O`: a new line below or above the cursor, and the keys type in it. */
    function openDraftLine(below) {
      const draft = composerCaret()
      const from = below === true ? draftLineEnd(draft.text, draft.index) : draftLineStart(draft.text, draft.index)
      setComposerCaret(from)
      let split = false
      try {
        split = document.execCommand?.('insertParagraph') === true
      } catch {
        split = false
      }
      if (split === false) editComposerRange(from, from, '\n')
      focusComposer()
      // A split leaves the caret in the block below it, so `O` steps back up into
      // the line it just made: Vim's `O` is the one that puts it above.
      if (below === false && split === true) {
        setComposerCaret(draftLineStep(composerDraft().text, composerCaret().index, -1))
      }
      return true
    }

    /** `r`: the next key replaces the character under the cursor. */
    function replaceComposerCharacter(at, text, character) {
      if (at >= text.length) return true
      if (editComposerRange(at, at + 1, character) === true) setComposerCaret(at)
      return true
    }

    /** `~`: swap the case of the character under the cursor and move past it. */
    function toggleComposerCase(at, text) {
      if (at >= text.length) return true
      const character = text[at]
      const swapped = character === character.toUpperCase() ? character.toLowerCase() : character.toUpperCase()
      if (swapped === character) {
        setComposerCaret(at + 1)
        return true
      }
      if (editComposerRange(at, at + 1, swapped) === true) setComposerCaret(at + 1)
      return true
    }

    /** `u` and `C-r`: the editor's own history, asked for through the DOM. */
    function stepComposerHistory(name) {
      let done = false
      try {
        done = document.execCommand?.(name) === true
      } catch {
        done = false
      }
      if (done === false) {
        publish('the editor has no history to step')
        return true
      }
      state.cursor = composerCaret().index
      positionComposerBar()
      publish(name)
      return true
    }

    /**
     * The composer's keys: Vim's motions, counts, operators and edits over the
     * flat draft. Returning false hands the key back, which is how Space, `f`,
     * `?` and the control chords keep working while the input box holds the keys.
     */
    function composerMotion(key) {
      const draft = composerCaret()
      if (draft.surface === null && (draft.field === null || draft.field === undefined)) return false
      const text = draft.text
      const at = draft.index
      const to = (index) => {
        setComposerCaret(index)
        return true
      }

      // `r` waits for the character it replaces, and the very next key is it.
      if (state.replace === true) {
        state.replace = false
        if (key.length !== 1) {
          publish('r needs a character')
          return true
        }
        return replaceComposerCharacter(at, text, key)
      }

      // An operator waits for its motion. A key that is not a motion ends the
      // command with a word instead of reaching the application, because a `d`
      // followed by Space must not open the leap.
      if (state.op !== '') {
        const span = operatorSpan(key, text, at, state.opCount)
        if (span === null) {
          const waiting = state.op
          state.op = ''
          state.opCount = 1
          state.count = ''
          publish(`${waiting} needs a motion`)
          return true
        }
        return applyOperator(span)
      }

      // A count is a prefix, and `0` is a digit inside one and a motion outside.
      if (/^[0-9]$/.test(key) && (key !== '0' || state.count !== '')) {
        state.count = `${state.count}${key}`.slice(0, 4)
        publish(`${state.count}…`)
        return true
      }
      const count = state.count === '' ? 1 : Math.max(1, Math.min(999, Number.parseInt(state.count, 10) || 1))
      state.count = ''

      switch (key) {
        case 'd':
        case 'c':
        case 'y':
          state.op = key
          state.opCount = count
          publish(`${key}…`)
          return true
        case 'D':
          return applySpan('d', at, draftLineEnd(text, at))
        case 'C':
          return applySpan('c', at, draftLineEnd(text, at))
        case 'S': {
          const span = operatorSpan('c', text, at, count)
          if (span === null) return true
          state.op = 'c'
          state.opCount = 1
          return applyOperator(span)
        }
        case 's':
          if (editComposerRange(at, Math.min(at + 1, text.length), '') === false) return true
          return focusComposer()
        case 'x': {
          // A count takes that many characters, which is the one operator that
          // needs no motion to say how far it goes.
          if (count > 1) {
            if (editComposerRange(at, Math.min(at + count, text.length), '') === false) return true
            return to(at)
          }
          return deleteComposerCharacter(at, text)
        }
        case 'X':
          if (at <= 0) return true
          return editComposerRange(at - 1, at, '') === true ? to(at - 1) : true
        case 'p':
          return pasteComposerRegister(true)
        case 'P':
          return pasteComposerRegister(false)
        case 'o':
          return openDraftLine(true)
        case 'O':
          return openDraftLine(false)
        case 'r':
          state.replace = true
          publish('r…')
          return true
        case '~':
          return toggleComposerCase(at, text)
        case 'u':
          return stepComposerHistory('undo')
        case 'i':
          return openInsertAt(at)
        case 'a':
          return openInsertAt(Math.min(at + 1, text.length))
        case 'I':
          return openInsertAt(draftLineStart(text, at))
        case 'A':
          return openInsertAt(draftLineEnd(text, at))
        case 'g':
          if (state.sequence === 'g') {
            state.sequence = ''
            return to(0)
          }
          state.sequence = 'g'
          publish('g…')
          return true
        default: {
          const far = motionFar(key, text, at, count)
          if (far === null) return false
          return to(far)
        }
      }
    }

    /**
     * Enter over the input box in normal mode sends the draft. The layer dispatches
     * the composer's own Enter instead of submitting through a service, so the
     * application keeps every rule it already has: an empty draft cannot go, an
     * open menu takes the Enter first, and a busy session keeps its own policy.
     * The dispatch is counted, and the key handler ignores anything under that
     * count, so the synthetic Enter cannot come back as a second send.
     */
    function sendFromComposer() {
      if (composerDraft().text.trim() === '') {
        publish('nothing to send')
        return true
      }
      const surface = composerSurface() ?? composerInput()
      if (surface === null || surface === undefined) {
        publish('no input box')
        return true
      }
      syntheticKeys += 1
      try {
        const Event = typeof KeyboardEvent === 'function' ? KeyboardEvent : null
        if (Event === null) throw new Error('no KeyboardEvent in this page')
        surface.dispatchEvent(
          new Event('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
            composed: true,
          }),
        )
        publish('sent')
      } catch {
        publish('the composer did not take the send')
      } finally {
        syntheticKeys -= 1
      }
      return true
    }

    /** Anything that is not a step of a half-typed command ends it. */
    function clearComposerPending() {
      state.count = ''
      state.op = ''
      state.opCount = 1
      state.replace = false
    }

    /**
     * The session the composer on screen belongs to, read from the mark the app
     * writes on the centre column rather than from a service call, so it is the
     * session the user is actually looking at and not the last one the layer
     * happened to touch.
     */
    function composerSessionId() {
      const root = document.querySelector('[data-conversation-session]')
      if (root === null || typeof root.getAttribute !== 'function') return null
      const id = root.getAttribute('data-conversation-session')
      return typeof id === 'string' && id !== '' ? id : null
    }

    /**
     * The store the session's input machine publishes. Its `phase` moves off
     * `plain` the moment a submission is claimed and stays busy until it lands,
     * which is the fact the layer needs: the application only empties the composer
     * once the Host has taken the message, and that can be many ticks after Enter.
     * Both routes are guarded, because a profile that wires fewer services has to
     * fall back to the draft watch instead of failing the fiber.
     */
    function inputStateStore(sessionId) {
      const conversation = clientService('conversation')
      const input = conversation === null || conversation === undefined ? undefined : conversation.input
      if (input === null || input === undefined) return undefined
      try {
        if (typeof input.shell === 'function') {
          const shell = input.shell(sessionId)
          if (shell !== null && shell !== undefined && shell.state !== undefined) return shell.state
        }
      } catch (error) {
        // No retained binding for that id, so the scoped route is the only one.
      }
      try {
        const sessions = clientService('sessions')
        const scope =
          sessions === null || sessions === undefined || typeof sessions.scope !== 'function'
            ? undefined
            : sessions.scope(sessionId)
        if (scope === undefined || typeof input.for !== 'function') return undefined
        const machine = input.for(scope)
        return machine === null || machine === undefined ? undefined : machine.state
      } catch (error) {
        return undefined
      }
    }

    /** The phase subscription, one session at a time, replaced when the session changes. */
    let inputWatch = null

    function stopInputWatch() {
      const watch = inputWatch
      if (watch === null) return
      inputWatch = null
      try {
        if (typeof watch.off === 'function') watch.off()
      } catch (error) {
        // The store went away with its session, which needs no unwinding.
      }
    }

    /**
     * A send the application has claimed. It only moves the layer when the layer
     * holds the keys in the box: a message sent while the layer is in normal mode,
     * one sent while it is suspended, and one that leaves while the caret is in the
     * messages are each not the layer's business. Normal mode is one reading rather
     * than two because suspension always leaves the layer there.
     */
    function sendClaimed() {
      if (state.mode !== 'insert') return
      if (composerOwns(document.activeElement) !== true) return
      enterNormal('sent · normal — i to type again')
    }

    function watchInputPhase() {
      const sessionId = composerSessionId()
      if (sessionId === null) return stopInputWatch()
      if (inputWatch !== null && inputWatch.sessionId === sessionId) return
      stopInputWatch()
      const store = inputStateStore(sessionId)
      if (store === null || store === undefined || typeof store.getSnapshot !== 'function') return
      const read = () => {
        try {
          const snapshot = store.getSnapshot()
          const phase = snapshot === null || snapshot === undefined ? undefined : snapshot.phase
          return typeof phase === 'string' ? phase : 'plain'
        } catch (error) {
          return 'plain'
        }
      }
      const watch = { sessionId, phase: read(), off: null }
      inputWatch = watch
      const onChange = () => {
        const previous = watch.phase
        const phase = read()
        watch.phase = phase
        // Only a transition out of `plain` is a new send. A session that is already
        // busy when the layer starts watching must not switch the mode under the
        // user, and the phases the machine walks through while busy are not new ones.
        if (previous !== 'plain' || phase === 'plain') return
        sendClaimed()
      }
      try {
        watch.off = typeof store.subscribe === 'function' ? store.subscribe(onChange) : null
      } catch (error) {
        inputWatch = null
      }
    }

    /**
     * The fallback, for a profile where the input machine cannot be reached: the
     * box itself is watched, several times, because the draft empties a tick or a
     * second after the key.
     */
    function watchComposerSend() {
      if (state.suspended === true || state.mode !== 'insert') return
      if (composerCaret().text.trim() === '') return
      // The subscription is the real signal; this is what runs if it could not be
      // made. It looks twice and then stops, because a later look cannot tell a
      // box that has not emptied yet from one the user has emptied themselves.
      watchInputPhase()
      for (const timer of sendWatch) clearTimeout(timer)
      sendWatch = []
      const look = () => {
        if (state.suspended === true || state.mode !== 'insert') return
        if (composerCaret().text.trim() !== '') return
        enterNormal('sent · normal — i to type again')
      }
      sendWatch = [setTimeout(look, 60), setTimeout(look, 180)]
    }

    /* ------------------------------------------------------------------ *
     * Arming, and the key handler itself.
     * ------------------------------------------------------------------ */

    /* ------------------------------------------------------------------ *
     * Leap.
     *
     * The sidebar is a tree, and a tree hides things: which workspaces exist,
     * which sessions belong to them, and which one you were in ten minutes ago.
     * The leap reads the whole tree flat and lets you travel by typing part of a
     * name, which is the one thing the tree cannot do from the keyboard.
     * ------------------------------------------------------------------ */

    const LEAP_STORAGE_KEY = 'vim-nav.leap'
    const LEAP_HISTORY_LIMIT = 40
    const LEAP_VISIBLE_ROWS = 9

    /** Every reachable row, carrying the identity a mark or a visit can store. */
    function leapCollect() {
      const items = []
      const seen = new Map()
      for (const element of collectRows()) {
        let key = rowKeyOf(element)
        const repeats = (seen.get(key) || 0) + 1
        seen.set(key, repeats)
        // Two rows can share a key when the fallback derived it from a label.
        // Suffixing keeps both reachable instead of letting one win silently.
        if (repeats > 1) key = `${key}#${repeats}`
        items.push({
          element,
          key,
          kind: rowKindOf(element),
          label: labelOf(element) || describeElement(element),
        })
      }
      return items
    }

    function leapRefresh() {
      state.leapItems = leapCollect()
      state.leapTotal = state.leapItems.length
      return state.leapItems
    }

    /**
     * The app's own session list, by title.
     *
     * The DOM can only answer for rows that are on screen: a folded workspace
     * renders none, and the app re-sorts its sessions by recency, so the one you
     * want can sit below the fold. `sessions.list` is the same feed the sidebar
     * draws from, which is what makes a title reachable while its row is not.
     */
    function sessionCatalog() {
      const sessions = clientService('sessions')
      if (sessions === undefined || sessions === null) return []
      try {
        const list = sessions.list
        const snapshot =
          list === undefined || list === null || typeof list.getSnapshot !== 'function'
            ? undefined
            : list.getSnapshot()
        const byId = snapshot === null || typeof snapshot !== 'object' ? undefined : snapshot.byId
        if (byId === null || typeof byId !== 'object') return []
        const items = []
        for (const id of Object.keys(byId)) {
          const entry = byId[id]
          if (entry === null || typeof entry !== 'object') continue
          const title =
            typeof entry.displayTitle === 'string' && entry.displayTitle.trim() !== ''
              ? entry.displayTitle.trim()
              : id
          items.push({
            id,
            key: `session:${id}`,
            label: title,
            tag:
              entry.origin === 'subagent'
                ? 'subagent'
                : entry.running === true
                  ? 'running'
                  : 'session',
          })
        }
        return items
      } catch {
        // A catalog that cannot answer yet simply offers nothing; the rows below
        // still cover everything that is on screen.
      }
      return []
    }

    /**
     * Search mode's items: every session the app knows, each paired with its row
     * when that row happens to be on screen, so opening a visible result still
     * boxes it exactly as opening it from the list would. Rows the catalog does
     * not know about (a workspace header, or a session the list has not published
     * yet) follow, which is what keeps the search from hiding anything the tree
     * was showing.
     */
    function leapSearchItems() {
      const rows = collectRows()
      const byKey = new Map()
      for (const row of rows) byKey.set(rowKeyOf(row), row)
      const items = []
      const seen = new Set()
      for (const entry of sessionCatalog()) {
        if (seen.has(entry.key)) continue
        seen.add(entry.key)
        const element = byKey.get(entry.key)
        items.push({
          element: element === undefined ? null : element,
          id: entry.id,
          key: entry.key,
          kind: 'session',
          tag: entry.tag,
          label: entry.label,
        })
      }
      const repeats = new Map()
      for (const row of rows) {
        let key = rowKeyOf(row)
        const count = (repeats.get(key) || 0) + 1
        repeats.set(key, count)
        // Two rows can share a key when the fallback derived it from a label.
        if (count > 1) key = `${key}#${count}`
        if (seen.has(key)) continue
        seen.add(key)
        items.push({
          element: row,
          key,
          kind: rowKindOf(row),
          label: labelOf(row) || describeElement(row),
        })
      }
      return items
    }

    /**
     * Open a session that has no row to click. `uiWorkspace.openSession` is the
     * app's own "open this session" action, the one its sidebar rows call; the
     * mirrored `sessions.open` is the fallback underneath it.
     */
    function openSessionById(id) {
      // A session with no id has nothing to open, and handing `undefined` to the
      // app's own action would select whatever it treats a missing target as.
      if (typeof id !== 'string' || id === '') return false
      const ui = clientService('uiWorkspace')
      if (ui !== undefined && ui !== null && typeof ui.openSession === 'function') {
        try {
          ui.openSession(id)
          return true
        } catch {
          /* the app face refused; the mirrored one may still take it */
        }
      }
      const sessions = clientService('sessions')
      if (sessions !== undefined && sessions !== null && typeof sessions.open === 'function') {
        try {
          sessions.open(id)
          return true
        } catch {
          /* fall through to the refusal the caller reports */
        }
      }
      return false
    }

    /**
     * Subsequence match with a nudge towards word starts and adjacency, so
     * "alp" ranks "session alpha" above a row that merely contains those three
     * letters far apart. Returns null when the query is not a subsequence.
     */
    function fuzzyScore(haystack, needle) {
      if (needle === '') return 0
      let at = -1
      let score = 0
      for (const character of needle) {
        const next = haystack.indexOf(character, at + 1)
        if (next < 0) return null
        if (next === at + 1) score += 3
        if (next === 0 || /[\s/._-]/.test(haystack[next - 1] || '')) score += 2
        score += 1
        at = next
      }
      // Between two rows that both match, the shorter one is the closer match.
      return score - Math.min(haystack.length, 80) * 0.05
    }

    function leapMatches() {
      const query = state.leapQuery.trim().toLowerCase()
      if (query === '') return state.leapItems
      const scored = []
      for (const item of state.leapItems) {
        const score = fuzzyScore(item.label.toLowerCase(), query)
        if (score !== null) scored.push({ item, score })
      }
      scored.sort((left, right) => right.score - left.score)
      return scored.map((entry) => entry.item)
    }

    function leapSelected() {
      const matches = leapMatches()
      if (matches.length === 0) return null
      const index = Math.max(0, Math.min(matches.length - 1, state.leapIndex))
      return matches[index]
    }

    function leapSelect(index) {
      const matches = leapMatches()
      if (matches.length === 0) {
        state.leapIndex = 0
        publish('nothing here matches')
        return
      }
      state.leapIndex = Math.max(0, Math.min(matches.length - 1, index))
      setCursor(matches[state.leapIndex].element)
      publish()
    }

    function leapMove(delta) {
      const matches = leapMatches()
      if (matches.length === 0) {
        publish('nothing to leap to')
        return
      }
      // The ends wrap: a browse key that dead-ends makes the list feel shorter
      // than it is.
      const next = state.leapIndex + delta
      leapSelect(next < 0 ? matches.length - 1 : next >= matches.length ? 0 : next)
    }

    function leapType(character) {
      state.leapQuery += character
      state.leapIndex = 0
      const matches = leapMatches()
      if (matches.length > 0) setCursor(matches[0].element)
      publish(
        matches.length === 0
          ? `nothing matches “${state.leapQuery}”`
          : `“${state.leapQuery}” → ${matches[0].label}`,
      )
    }

    function leapBackspace() {
      state.leapQuery = state.leapQuery.slice(0, -1)
      state.leapIndex = 0
      const matches = leapMatches()
      if (matches.length > 0) setCursor(matches[0].element)
      publish(state.leapQuery === '' ? 'browse' : `“${state.leapQuery}” → ${matches.length} left`)
    }

    function openLeap(start) {
      if (OPTIONS.leap === false) {
        publish('leap is off')
        return
      }
      state.mode = 'leap'
      state.leapMode = 'browse'
      state.leapQuery = ''
      state.leapHistoryIndex = -1
      state.leapAction = null
      if (start === 'search') {
        beginSearch()
        return
      }
      const items = leapRefresh()
      const matches = leapMatches()
      // Start on the row the cursor already occupies: the leap is a way to
      // travel from where you are, not a way to lose your place. With no cursor
      // yet, "where you are" is the session the app has open.
      const elements = matches.map((item) => item.element)
      const here =
        cursorElement !== null && elements.includes(cursorElement)
          ? cursorElement
          : currentSessionRow(elements)
      const at = here === null ? -1 : elements.indexOf(here)
      state.leapIndex = at >= 0 ? at : 0
      if (matches.length > 0) setCursor(matches[state.leapIndex].element)
      publish(`${items.length} rows — j/k to move, g to filter, Enter to open`)
    }

    /**
     * Search mode: the app's session list instead of the rows, so a title behind
     * a fold is one keystroke away. The list is built once on entry because
     * typing cannot change which sessions exist, and Esc puts the rows back.
     */
    function beginSearch() {
      state.mode = 'leap'
      state.leapMode = 'search'
      state.leapQuery = ''
      state.leapHistoryIndex = -1
      state.leapAction = null
      state.leapItems = leapSearchItems()
      state.leapTotal = state.leapItems.length
      // Start on the session you are in when the list knows it, so the search
      // opens where you are instead of at whatever the list happens to answer
      // first with.
      const current = currentSessionRow(collectRows())
      const hereKey = current === null ? '' : rowKeyOf(current)
      const at = state.leapItems.findIndex((item) => item.key === hereKey)
      state.leapIndex = at < 0 ? 0 : at
      leapSelect(state.leapIndex)
      publish(
        `${state.leapItems.length} sessions — type part of a title, Enter opens, Esc back to the rows`,
      )
    }

    /** Back to the rows: searching is a detour, not a mode you get stuck in. */
    function endSearch() {
      state.leapMode = 'browse'
      state.leapQuery = ''
      const items = leapRefresh()
      const current = currentSessionRow(collectRows())
      const at = current === null ? -1 : items.findIndex((item) => item.element === current)
      state.leapIndex = at < 0 ? 0 : at
      leapSelect(state.leapIndex)
      publish(`${items.length} rows — j/k to move, g to filter, Enter to open`)
    }

    function closeLeap(reason) {
      state.mode = 'normal'
      state.leapMode = 'browse'
      state.leapQuery = ''
      state.leapAction = null
      publish(reason || 'normal')
    }

    /** Open from the leap, honouring the fold rule the normal cursor follows. */
    function leapOpen() {
      const item = leapSelected()
      if (item === null) {
        publish('nothing to open')
        return
      }
      if (item.element === null) {
        // A session the list knows but the sidebar is not showing: there is no
        // row to click, so it opens through the call the app's own rows make.
        leapRemember(item.key, item.label, item.kind)
        const opened = openSessionById(item.id)
        closeLeap(opened ? `opened ${item.label}` : 'this session cannot be opened from here')
        return
      }
      state.leapMode = 'browse'
      state.leapQuery = ''
      if (toggleOf(item.element) !== null) {
        openRow(item.element)
        leapRefresh()
        const matches = leapMatches()
        const at = matches.findIndex((entry) => entry.key === item.key)
        state.leapIndex = at >= 0 ? at : 0
        return
      }
      leapRemember(item.key, item.label, item.kind)
      closeLeap()
      settleAfterOpen(item.element, item.label)
      activate(item.element)
    }

    /**
     * Space: open in one keystroke, whatever the row is, so there is always one
     * key that ends the journey even when the row folds. The card closes behind it
     * and the layer stays in normal mode.
     */
    function leapCommit() {
      const item = leapSelected()
      if (item === null) {
        publish('nothing to open')
        return
      }
      if (item.element === null) {
        leapRemember(item.key, item.label, item.kind)
        const opened = openSessionById(item.id)
        closeLeap(opened ? `opened ${item.label}` : 'this session cannot be opened from here')
        return
      }
      const toggle = toggleOf(item.element)
      leapRemember(item.key, item.label, item.kind)
      if (toggle !== null && toggle !== item.element) activate(toggle)
      closeLeap()
      settleAfterOpen(item.element, item.label)
      activate(item.element)
    }

    function leapMark(letter) {
      const item = leapSelected()
      state.leapMode = 'browse'
      if (item === null) {
        publish('nothing to mark')
        return
      }
      const marks = state.leapMarks.filter((mark) => mark.letter !== letter)
      marks.push({ letter, key: item.key, label: item.label, kind: item.kind })
      marks.sort((left, right) => (left.letter < right.letter ? -1 : 1))
      state.leapMarks = marks
      leapPersist()
      publish(`mark ${letter} → ${item.label}`)
    }

    function leapJump(letter) {
      state.leapMode = 'browse'
      const mark = state.leapMarks.find((entry) => entry.letter === letter)
      if (mark === undefined) {
        publish(`no mark ${letter}`)
        return
      }
      state.leapQuery = ''
      const items = leapRefresh()
      const match = items.find((item) => item.key === mark.key)
      if (match === undefined) {
        publish(`mark ${letter} points at a row that is folded away`)
        return
      }
      const at = leapMatches().indexOf(match)
      leapSelect(at < 0 ? 0 : at)
      publish(`'${letter} → ${match.label}`)
    }

    function leapClearMarks() {
      const count = state.leapMarks.length
      state.leapMarks = []
      state.leapMode = 'browse'
      leapPersist()
      publish(count === 0 ? 'no marks to clear' : `cleared ${count} mark(s)`)
    }

    /**
     * Remember a visit. History and marks travel by this key, and search results
     * hand it in already because they have no row to derive it from.
     */
    function leapRemember(target, label, kind) {
      const key = typeof target === 'string' ? target : rowKeyOf(target)
      const entry = { key, label, kind, at: Date.now() }
      state.leapHistory = [
        entry,
        ...state.leapHistory.filter((item) => item.key !== key),
      ].slice(0, LEAP_HISTORY_LIMIT)
      leapPersist()
    }

    /**
     * `i` walks back through the rows you opened, `o` walks forward. The row is
     * only selected here, never clicked: history is a place to look, and opening
     * is still one Enter away.
     */
    function leapHistoryStep(step) {
      const history = state.leapHistory
      if (history.length === 0) {
        publish('no history yet')
        return
      }
      const base = state.leapHistoryIndex < 0 ? 0 : state.leapHistoryIndex + step
      const index = Math.max(0, Math.min(history.length - 1, base))
      state.leapHistoryIndex = index
      const entry = history[index]
      const item = state.leapItems.find((candidate) => candidate.key === entry.key)
      if (item === undefined) {
        publish(`history ${index + 1}/${history.length} · ${entry.label} is off screen`)
        return
      }
      state.leapQuery = ''
      const at = leapMatches().indexOf(item)
      leapSelect(at < 0 ? 0 : at)
      publish(`history ${index + 1}/${history.length} · ${entry.label}`)
    }

    /* ------------------------------------------------------------------ *
     * Acting on a row.
     *
     * The leap is where a row is found, so it is also where a workspace is
     * deleted and a session is archived or renamed. These calls go to the same
     * services the app's own row menu calls rather than to the menu itself: a
     * menu would need a synthetic click, a label matched in whatever locale is
     * loaded, and a second synthetic text entry for a rename, whereas a service
     * call is the operation the menu was going to invoke anyway.
     *
     * `ctx.get` is the accessor that may answer undefined, so a profile that
     * wires fewer services makes these keys refuse politely instead of failing
     * the fiber. That read stays inside one helper whose catch body touches no
     * service, for the same reason.
     * ------------------------------------------------------------------ */

    let pluginContext = null

    function clientService(name) {
      try {
        const get = pluginContext === null ? undefined : pluginContext.get
        if (typeof get !== 'function') return undefined
        const found = get.call(pluginContext, name)
        return found === null || found === undefined ? undefined : found
      } catch (error) {
        return undefined
      }
    }

    /** The app's own id for a row, read from the key the app writes on it. */
    function rowIdOf(item) {
      if (item === null || item === undefined) return null
      if (item.kind !== 'workspace' && item.kind !== 'session') return null
      const prefix = item.kind + ':'
      if (typeof item.key !== 'string' || item.key.slice(0, prefix.length) !== prefix) return null
      const id = item.key.slice(prefix.length)
      // `leapCollect` suffixes a duplicate key with `#2`, and no id carries one.
      if (id === '' || id.includes('#')) return null
      return id
    }

    /**
     * Whether the Host would allow this operation here. A missing service, or a
     * source that cannot say, answers true: the call itself is the authority,
     * and this only saves a round trip whose answer is already known.
     */
    function actionAllowed(target, id, endpoint) {
      const access = clientService('remoteAccess')
      if (access === undefined || typeof access.source !== 'function') return true
      try {
        const source = access.source(target, id, endpoint)
        if (source === null || source === undefined) return true
        if (typeof source.getSnapshot !== 'function') return true
        return source.getSnapshot() !== false
      } catch (error) {
        return true
      }
    }

    /** What a refusal says when it means "this session still has running work". */
    function activityRefusal(reason) {
      if (!(reason instanceof Error) || reason.name !== 'WorkspaceArchiveError') return null
      const rpc = reason.rpcError
      if (rpc === null || typeof rpc !== 'object' || rpc.code !== 'workspace/session-active') return null
      const details = rpc.details === null || typeof rpc.details !== 'object' ? undefined : rpc.details
      const activity = details === undefined ? undefined : details.activity
      if (!Array.isArray(activity)) return null
      let running = 0
      for (const entry of activity) {
        if (entry !== null && typeof entry === 'object' && Array.isArray(entry.items)) running += entry.items.length
      }
      if (running === 0) return 'running work'
      return running + ' running ' + (running === 1 ? 'entry' : 'entries')
    }

    function messageOf(reason) {
      if (reason instanceof Error && reason.message !== '') return reason.message
      const text = String(reason === undefined || reason === null ? '' : reason)
      return text === '' ? 'no reason given' : text
    }

    /** One line naming what an action would do, for the question and the report. */
    function describeAction(action) {
      const verb =
        action.kind === 'delete'
          ? 'delete'
          : action.kind === 'archive'
            ? 'archive'
            : action.kind === 'stop-archive'
              ? 'stop and archive'
              : action.kind === 'unarchive'
                ? 'unarchive'
                : String(action.kind)
      return verb + ' ' + action.target + ' “' + action.label + '”'
    }

    function clearLeapAction() {
      state.leapAction = null
      state.leapMode = 'browse'
    }

    /** The selected row as an id a service understands, or null with a note. */
    function leapTarget() {
      const item = leapSelected()
      const id = rowIdOf(item)
      if (id === null) {
        publish('this row is not a workspace or a session, so it has no action')
        return null
      }
      return { item, id }
    }

    function askBefore(action, question) {
      state.leapAction = {
        kind: action.kind,
        target: action.target,
        id: action.id,
        label: action.label,
        draft: '',
        busy: false,
      }
      state.leapMode = 'confirm'
      publish(question + ' · y confirm · Esc or any other key cancels')
    }

    /**
     * `d`: the destructive thing this row can actually do. A session has no
     * delete in DSH and a workspace has no archive, so the key asks the row what
     * it is and the question says which of the two is about to happen.
     */
    function leapRemove() {
      const target = leapTarget()
      if (target === null) return
      if (target.item.kind === 'workspace') {
        if (!actionAllowed('workspace', target.id, 'workspace/delete')) {
          publish('deleting a workspace is not allowed here')
          return
        }
        askBefore(
          { kind: 'delete', target: 'workspace', id: target.id, label: target.item.label },
          'delete workspace “' + target.item.label + '”? this removes the registration, not the sessions or the files',
        )
        return
      }
      leapArchive()
    }

    /** `a` on a session is archive, or unarchive when it already is archived. */
    function leapArchive() {
      const target = leapTarget()
      if (target === null) return
      if (target.item.kind === 'workspace') {
        publish('a workspace has no archive — d removes its registration instead')
        return
      }
      if (isArchived(target.id)) {
        // Unarchiving is the reversible direction, so it asks nothing.
        runLeapAction({
          kind: 'unarchive',
          target: 'session',
          id: target.id,
          label: target.item.label,
          draft: '',
          busy: false,
        })
        return
      }
      if (!actionAllowed('session', target.id, 'workspace/archiveSession')) {
        publish('archiving a session is not allowed here')
        return
      }
      askBefore(
        { kind: 'archive', target: 'session', id: target.id, label: target.item.label },
        'archive session “' + target.item.label + '”?',
      )
    }

    /** Whether the app currently reports this session as archived. */
    function isArchived(id) {
      const workspaces = clientService('workspaces')
      try {
        const list = workspaces === undefined ? undefined : workspaces.list
        const snapshot = list === undefined || typeof list.getSnapshot !== 'function' ? undefined : list.getSnapshot()
        const ids = snapshot === null || typeof snapshot !== 'object' ? undefined : snapshot.archivedSessionIds
        if (Array.isArray(ids)) return ids.includes(id)
      } catch (error) {
        /* a service that cannot answer yet is not an archived row */
      }
      return false
    }

    /** The app's own workspace list, for the two rename rules it enforces. */
    function workspaceList() {
      const workspaces = clientService('workspaces')
      try {
        const list = workspaces === undefined ? undefined : workspaces.list
        const snapshot = list === undefined || typeof list.getSnapshot !== 'function' ? undefined : list.getSnapshot()
        const items = snapshot === null || typeof snapshot !== 'object' ? undefined : snapshot.items
        if (Array.isArray(items)) return items
      } catch (error) {
        /* an unreadable list has no titles to compare against */
      }
      return []
    }

    /** `r`: a name line in the card, applied on Enter and dropped on Esc. */
    function leapRename() {
      const target = leapTarget()
      if (target === null) return
      const endpoint = target.item.kind === 'workspace' ? 'workspace/rename' : 'session/rename'
      if (!actionAllowed(target.item.kind, target.id, endpoint)) {
        publish('renaming this ' + target.item.kind + ' is not allowed here')
        return
      }
      const stored = workspaceList().find((entry) => entry.workspaceId === target.id)
      state.leapAction = {
        kind: 'rename',
        target: target.item.kind,
        id: target.id,
        label: target.item.label,
        // The stored title, not the row's text: the row is a button whose text
        // carries counts, so it is not the name to compare against.
        storedTitle: stored === undefined ? target.item.label : stored.title,
        draft: '',
        busy: false,
      }
      state.leapMode = 'rename'
      publish(
        'rename ' +
          target.item.kind +
          ' “' +
          target.item.label +
          '” — type the new name, Enter to apply, Esc to cancel',
      )
    }

    /**
     * Run one action and report it in the pill. Every path ends with the leap
     * still open, because a delete and an archive change the list under the
     * selection and the user should see what happened rather than land
     * somewhere else.
     */
    async function runLeapAction(action) {
      if (action === null || action === undefined || action.busy) return
      action.busy = true
      const described = describeAction(action)
      publish(described + '…')
      let note = described + ' — done'
      try {
        await performLeapAction(action)
      } catch (error) {
        const running = action.kind === 'archive' ? activityRefusal(error) : null
        if (running !== null) {
          // The app answers this refusal with a second dialog whose action is
          // the same archive with the running work stopped.
          state.leapAction = { ...action, kind: 'stop-archive', busy: false }
          state.leapMode = 'confirm'
          publish('this session has ' + running + ' — y stops the work and archives it · Esc cancels')
          return
        }
        note = described + ' — refused: ' + messageOf(error)
      }
      state.leapAction = null
      state.leapMode = 'browse'
      // A deleted workspace and an archived session both leave the list, so the
      // selection is clamped onto whatever is still there.
      leapRefresh()
      const matches = leapMatches()
      state.leapIndex = Math.max(0, Math.min(matches.length - 1, state.leapIndex))
      if (matches.length > 0) setCursor(matches[state.leapIndex].element)
      publish(note)
    }

    async function performLeapAction(action) {
      if (action.kind === 'delete') {
        const workspaces = clientService('workspaces')
        if (workspaces === undefined || typeof workspaces.delete !== 'function') {
          throw new Error('the workspaces service is not available')
        }
        await workspaces.delete(action.id)
        return
      }
      if (action.kind === 'archive' || action.kind === 'stop-archive') {
        const stop = action.kind === 'stop-archive' ? { stopActivity: true } : undefined
        // `uiWorkspace` is what the app's own archive button calls, and the
        // workspaces service is the same operation one layer down, so the
        // wrapper is preferred and the fallback keeps the key working.
        const uiWorkspace = clientService('uiWorkspace')
        if (uiWorkspace !== undefined && typeof uiWorkspace.archiveSession === 'function') {
          await uiWorkspace.archiveSession(action.id, stop)
          return
        }
        const workspaces = clientService('workspaces')
        if (workspaces !== undefined && typeof workspaces.archiveSession === 'function') {
          await workspaces.archiveSession(action.id, stop)
          return
        }
        throw new Error('no service offers archiveSession')
      }
      if (action.kind === 'unarchive') {
        const uiWorkspace = clientService('uiWorkspace')
        if (uiWorkspace !== undefined && typeof uiWorkspace.unarchiveSession === 'function') {
          await uiWorkspace.unarchiveSession(action.id)
          return
        }
        const workspaces = clientService('workspaces')
        if (workspaces !== undefined && typeof workspaces.unarchiveSession === 'function') {
          await workspaces.unarchiveSession(action.id)
          return
        }
        throw new Error('no service offers unarchiveSession')
      }
      if (action.kind === 'rename') {
        await performRename(action)
        return
      }
      throw new Error('the leap does not know how to ' + String(action.kind))
    }

    async function performRename(action) {
      const title = action.draft.trim()
      if (title === '') throw new Error('a name cannot be empty')
      if (action.target === 'workspace') {
        const workspaces = clientService('workspaces')
        if (workspaces === undefined || typeof workspaces.rename !== 'function') {
          throw new Error('the workspaces service is not available')
        }
        // The two rules the app's own rename dialog enforces, so the leap
        // refuses in the same words instead of spending a round trip on it.
        if (title === action.storedTitle) throw new Error('that is already its name')
        const clash = workspaceList().some(
          (entry) => entry.workspaceId !== action.id && entry.title === title,
        )
        if (clash) throw new Error('another workspace is already called “' + title + '”')
        await workspaces.rename(action.id, title)
        return
      }
      const sessions = clientService('sessions')
      if (sessions === undefined || typeof sessions.using !== 'function') {
        throw new Error('the sessions service is not available')
      }
      // The app renames a session through its own reference (`sessions.using`),
      // and the source string is accounting only, so this is the app's call.
      const result = await sessions.using(action.id, { source: 'workspaceOperation' }, (reference) =>
        reference.binding.session.rename(title),
      )
      if (result !== null && result !== undefined && result.ok === false) {
        throw new Error(messageOf(result.error))
      }
    }

    function leapLoad() {
      try {
        const raw = window.localStorage?.getItem(LEAP_STORAGE_KEY)
        if (typeof raw !== 'string' || raw === '') return
        const saved = JSON.parse(raw)
        if (Array.isArray(saved?.marks)) {
          state.leapMarks = saved.marks.filter(
            (mark) =>
              mark &&
              typeof mark.letter === 'string' &&
              typeof mark.key === 'string' &&
              typeof mark.label === 'string',
          )
        }
        if (Array.isArray(saved?.history)) {
          state.leapHistory = saved.history
            .filter(
              (entry) =>
                entry &&
                typeof entry.key === 'string' &&
                typeof entry.label === 'string',
            )
            .slice(0, LEAP_HISTORY_LIMIT)
        }
      } catch (error) {
        console.warn('vim-nav: the leap marks were not restored', error)
      }
    }

    function leapPersist() {
      try {
        window.localStorage?.setItem(
          LEAP_STORAGE_KEY,
          JSON.stringify({ marks: state.leapMarks, history: state.leapHistory }),
        )
      } catch {
        /* a blocked or full store is not worth failing the layer over */
      }
    }

    function handleLeapKey(key) {
      if (state.leapMode === 'confirm') {
        const action = state.leapAction
        if (action === null || action.busy) return
        if (key === 'y' || key === 'Y' || key === 'Enter') {
          runLeapAction(action)
          return
        }
        // Any other key cancels: a confirmation a stray keystroke can answer is
        // not a confirmation.
        publish(describeAction(action) + ' — cancelled')
        clearLeapAction()
        return
      }
      if (state.leapMode === 'rename') {
        const action = state.leapAction
        if (action === null || action.busy) return
        if (key === 'Backspace') action.draft = action.draft.slice(0, -1)
        else if (key === 'Enter') {
          runLeapAction(action)
          return
        } else if (key === 'Escape' || key === 'x') {
          publish('rename ' + action.target + ' “' + action.label + '” — cancelled')
          clearLeapAction()
          return
        } else if (key === ' ') action.draft += ' '
        else if (key.length === 1) action.draft += key
        else return
        publish('rename ' + action.target + ' “' + action.label + '” → “' + action.draft + '”')
        return
      }
      if (state.leapMode === 'mark') {
        if (key.length === 1) leapMark(key.toLowerCase())
        return
      }
      if (state.leapMode === 'jump') {
        if (key.length === 1) leapJump(key.toLowerCase())
        return
      }
      if (state.leapMode === 'goto') {
        if (key === 'Backspace') {
          leapBackspace()
          return
        }
        if (key === 'Enter') {
          leapOpen()
          return
        }
        if (key.length === 1) leapType(key)
        return
      }
      if (state.leapMode === 'search') {
        // Escape is decided in one place for every mode (`escapeStep`), so it is
        // deliberately absent here.
        if (key === 'Backspace') {
          leapBackspace()
          return
        }
        if (key === 'Enter') {
          leapOpen()
          return
        }
        // A space is part of a title, so it types like any other character here.
        if (key.length === 1) leapType(key)
        return
      }
      switch (key) {
        case 'j':
          leapMove(1)
          return
        case 'k':
          leapMove(-1)
          return
        case '/':
          beginSearch()
          return
        case 'g':
          state.leapMode = 'goto'
          state.leapQuery = ''
          state.leapIndex = 0
          publish('goto — type a name, Enter to open, Backspace to erase')
          return
        case 'm':
          state.leapMode = 'mark'
          publish('mark — press a letter to store this row')
          return
        case 'M':
          leapClearMarks()
          return
        case "'":
          state.leapMode = 'jump'
          publish('jump — press a mark letter')
          return
        case 'i':
          leapHistoryStep(1)
          return
        case 'o':
          leapHistoryStep(-1)
          return
        case 'Enter':
          leapOpen()
          return
        case ' ':
          leapCommit()
          return
        case 'd':
          leapRemove()
          return
        case 'r':
          leapRename()
          return
        case 'A':
          leapArchive()
          return
        case 'x':
          closeLeap('leap closed — normal')
          return
        default:
          return
      }
    }

    /**
     * The layer's on switch, and the only way the mode is ever set from outside a
     * key. There is no user-facing "arm": the plugin starts here, and the entry
     * chord only ever resumes from a suspend. The mode is normal, except under a
     * text field that is not the composer, where taking the keys would eat what
     * the field is for: a dialog's input is not the composer's business.
     */
    function startLayer(message) {
      state.suspended = false
      state.mode = 'normal'
      state.sequence = ''
      state.hintTyped = ''
      state.hints = []
      state.leapQuery = ''
      state.leapMode = 'browse'
      state.leapHistoryIndex = -1
      state.leapAction = null
      state.focus = 'composer'
      state.region = initialRegion()
      // Starting is also what resumes a suspended layer, and the cursor box left
      // behind there belongs to wherever the user was before the pause. Drop it so
      // the start always lands on the session the app marks open, which is the one
      // place the user is known to be.
      clearCursor()
      const active = document.activeElement
      if (isTextTarget(active) && composerOwns(active) === false) {
        state.mode = 'insert'
        state.region = 'session'
        setCaretHidden(false)
        markFocusedElement()
        publish('a text field has focus — insert · Esc returns to normal')
        return
      }
      setCaretHidden(true)
      markFocusedElement()
      ensureCursor()
      publish(message || `${state.region} · normal — i types, j/k moves, ? keys`)
    }

    /**
     * The panic switch, not a step in a ladder. Every mapped key goes back to the
     * application, the caret comes back, and the entry chord is the way in again.
     * `Esc` never reaches it, because a layer that turns itself off on the same
     * key it uses to back out is a layer that has to be armed again afterwards.
     */
    function suspend(message) {
      state.suspended = true
      state.mode = 'normal'
      state.sequence = ''
      clearComposerPending()
      state.hintTyped = ''
      state.hints = []
      state.leapMode = 'browse'
      state.leapQuery = ''
      state.followKey = ''
      state.leapAction = null
      state.focus = 'composer'
      state.cursor = null
      hideComposerBar()
      clearCursor()
      // The caret comes back, so a user who stayed in the composer can type the
      // moment the layer is out of the way.
      setCaretHidden(false)
      markFocusedElement()
      publish(message || 'off — C-Space returns')
    }

    function openHints() {
      // Hint mode swallows single letters, so it must not open in insert mode:
      // the layer would look active while the field silently ignored its keys.
      // Normal mode may hold focus in the composer and still take hints, because
      // normal is the mode that owns the keys.
      if (state.mode === 'insert') {
        publish('insert has the keys, so Esc first, then f')
        return
      }
      const hints = refreshHints()
      if (hints.length === 0) {
        publish('no click targets found')
        return
      }
      state.mode = 'hint'
      publish(`${hints.length} targets — type a label`)
    }

    function pressHintKey(letter) {
      state.hintTyped += letter
      const typed = state.hintTyped
      const matches = matchingHints()
      if (matches.length === 0) {
        state.mode = 'normal'
        state.hintTyped = ''
        state.hints = []
        publish(`no target starts with “${typed}” — cancelled`)
        return
      }
      if (matches.length === 1) {
        // Type the label and you are there: no confirm key, and hint mode closes
        // behind the click. The layer itself stays, because the target is a
        // keystroke away from being navigated again and re-arming it every time is
        // the thing this mode exists to avoid.
        const chosen = matches[0]
        const what = describeElement(chosen.element)
        state.mode = 'normal'
        state.hints = []
        state.hintTyped = ''
        settleAfterOpen(chosen.element, what)
        activate(chosen.element)
        return
      }
      publish(`…${state.hintTyped} (${matches.length} left)`)
    }

    /**
     * One `Esc`, one step back, and the ladder no longer ends at "off": the layer
     * is on by default, so insert goes back to normal and the screens above normal
     * close. In normal mode itself the answer is false, which hands the key to the
     * application — popovers, dialogs and the transcript's own selection all close
     * on `Esc`, and a layer that swallowed it there would be a trap rather than a
     * convenience.
     */
    function escapeStep() {
      // Insert mode is the only thing standing between the keys and the layer.
      if (state.mode === 'insert') {
        enterNormal('normal — i types')
        return true
      }
      if (state.mode === 'hint' || state.mode === 'help') {
        state.mode = 'normal'
        state.hints = []
        state.hintTyped = ''
        publish('normal')
        return true
      }
      if (state.mode === 'leap') {
        // Esc backs out of the leap one step at a time: the filter first, then
        // a pending mark or jump, then the list itself, so a mistyped key never
        // costs the whole card.
        if (state.leapQuery !== '') {
          state.leapQuery = ''
          state.leapIndex = 0
          publish('browse — filter cleared')
          return true
        }
        if (state.leapMode === 'confirm' || state.leapMode === 'rename') {
          // A pending action is the one thing Esc still has to cancel, and the
          // question is what names it.
          const pending = state.leapAction
          publish((pending === null ? 'the action' : describeAction(pending)) + ' — cancelled')
          clearLeapAction()
          return true
        }
        if (state.leapMode === 'search') {
          // Out of the search and back onto the rows, which is one step and not
          // the end of the card: the rows are where the leap started.
          endSearch()
          return true
        }
        if (state.leapMode !== 'browse') {
          state.leapMode = 'browse'
          publish('browse')
          return true
        }
        closeLeap('leap closed — normal')
        return true
      }
      return false
    }

    function isEntryEvent(event, spec) {
      return matchesSpec(event, spec)
    }

    /**
     * The Ctrl chords the layer adds: `C-h`/`C-l` move the cursor to a column,
     * `C-k` takes the keys up to the messages, `C-j` brings them back to the input
     * box without insert mode, and `C-u`/`C-d` page the transcript. They are read
     * before the modifier guard so they reach the layer at all, and anything else
     * answers false, which leaves the app's own chords untouched.
     */
    function handleControlKey(key) {
      if (key === 'h' || key === 'l') {
        // From the leap this is the way out to a window: the card would otherwise
        // keep swallowing the keys the window now needs.
        if (state.mode === 'leap') closeLeap('leap closed — normal')
        stepWindow(key === 'h' ? -1 : 1)
        return true
      }
      if (key === 'k') {
        if (state.mode === 'leap') closeLeap('leap closed — normal')
        focusTranscript()
        return true
      }
      if (key === 'j') {
        if (state.mode === 'leap') closeLeap('leap closed — normal')
        focusComposerNormal()
        return true
      }
      if (key === 'u' || key === 'd') {
        scrollTranscript(key === 'd' ? 0.5 : -0.5)
        return true
      }
      // C-r is the other half of undo, and the editor owns that history, so the
      // layer asks it rather than keeping a history of its own.
      if (key === 'r' && state.mode === 'normal' && state.focus === 'composer' && composerCursorVisible() === true) {
        return stepComposerHistory('redo')
      }
      return false
    }

    function handleKeyDown(event) {
      // An event this layer dispatched belongs to the application. The guard is
      // first and unconditional: a synthetic Enter is the composer's own send, and
      // reading it back here is what would turn one send into a loop.
      if (syntheticKeys > 0) return
      const spec = parseKeySpec(OPTIONS.keys)

      // The entry chord is the panic switch now. It works from every mode,
      // including insert, because it is the one key that has to be there when the
      // layer is in the way: one press hands the application every mapped key, one
      // press takes them back. It is a modifier chord, so it cannot collide with
      // typing.
      if (isEntryEvent(event, spec)) {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (state.suspended) startLayer(`${state.region} · normal — i types, j/k moves, ? keys`)
        else suspend('off — C-Space returns')
        return
      }
      if (state.suspended) return

      // Insert mode is the field's: every key is a letter, the caret is drawn, and
      // the one key the layer keeps is Esc, which returns to normal without giving
      // the field up.
      if (state.mode === 'insert') {
        if (event.key === 'Escape' && escapeStep()) {
          event.preventDefault()
          event.stopImmediatePropagation()
          return
        }
        // Sending is the one insert-mode key that changes the mode on its own: the
        // application clears the composer after a plain Enter and nothing it
        // publishes says so, so the box itself is watched.
        if (event.key === 'Enter' && event.shiftKey !== true && event.altKey !== true && event.metaKey !== true) {
          watchComposerSend()
        }
        return
      }

      // The mapped keys stay the layer's even with focus in a text field: normal
      // mode is the mode the application lives in, and `j`/`k` moving the cursor or
      // `Space` opening the leap is what it exists for. Every unmapped key still
      // reaches the field, `i` is what starts typing, and `Esc` in normal mode
      // belongs to the application.
      if (event.metaKey || event.ctrlKey || event.altKey) {
        if (event.key === 'Escape') {
          if (escapeStep()) {
            event.preventDefault()
            event.stopImmediatePropagation()
          }
          return
        }
        if (event.ctrlKey && !event.metaKey && !event.altKey) {
          if (handleControlKey(String(event.key || '').toLowerCase())) {
            event.preventDefault()
            event.stopImmediatePropagation()
          }
        }
        return
      }

      const key = event.key
      const code = event.code

      if (key === 'Escape') {
        // In normal mode this is false and the key goes through to the
        // application: the model picker, the stat dialog and the context menu all
        // close on their own Esc, and there is no "off" left for the layer to go
        // to.
        if (escapeStep()) {
          event.preventDefault()
          event.stopImmediatePropagation()
        }
        return
      }

      if (state.mode === 'help') {
        event.preventDefault()
        event.stopImmediatePropagation()
        state.mode = 'normal'
        publish('normal')
        return
      }

      if (state.mode === 'hint') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (key === 'Backspace') {
          state.hintTyped = state.hintTyped.slice(0, -1)
          publish(`…${state.hintTyped}`)
          return
        }
        if (key.length === 1) pressHintKey(key.toLowerCase())
        return
      }

      if (state.mode === 'leap') {
        // The leap is modal all the way down: every key belongs to it, because
        // a stray letter is a filter and a stray `j` is a move, and the way out
        // is Esc or `x` rather than a key that might also be a name.
        event.preventDefault()
        event.stopImmediatePropagation()
        handleLeapKey(key)
        return
      }

      // Normal mode. A key that maps to something is the layer's, and so is a key
      // that would have gone into the composer: the field is focused but not
      // listening, and a `j` that typed a j behind a hidden caret would be the
      // worst of both modes.
      const handled = handleNormalKey(key, code)
      if (handled || isTypedCharacter(event)) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }

    /**
     * A key that would put a character into the focused field. Normal mode
     * swallows these, because the composer keeps focus there while the caret is
     * hidden, and a modal layer that silently typed would be worse than none.
     */
    function isTypedCharacter(event) {
      if (event.ctrlKey || event.metaKey || event.altKey) return false
      const key = event.key
      if (typeof key !== 'string') return false
      if (key.length === 1) return true
      return key === 'Backspace' || key === 'Delete'
    }

    function handleNormalKey(key, code) {
      // The input box is a window with a cursor of its own: while it holds the
      // keys, its motions win over the ones the window keys would otherwise mean,
      // and everything it does not claim falls through to the switch below.
      if (state.region === 'session' && state.focus === 'composer' && composerCursorVisible() === true) {
        if (key === 'Enter') return sendFromComposer()
        if (composerMotion(key) === true) return true
      }
      // A pending 'g' makes the next key a sequence.
      if (state.sequence === 'g' && key === 'g') {
        state.sequence = ''
        scrollTranscript('top')
        return true
      }
      state.sequence = ''

      switch (key) {
        case 'j':
        case 'k': {
          // The same two keys mean "next row" in a column and "one line down" in
          // the session, which is why the region is tracked at all.
          const step = key === 'j' ? 1 : -1
          if (state.region === 'session') scrollTranscriptLine(step)
          else moveRow(step)
          return true
        }
        case 'g':
          state.sequence = 'g'
          publish('g…')
          return true
        case 'G':
          scrollTranscript('bottom')
          return true
        case 'Enter':
        case 'o':
          if (cursorElement === null) ensureCursor()
          if (cursorElement !== null) openRow(cursorElement)
          else publish('no row selected')
          return true
        case 'i':
          // One key, two meanings, decided by the column that owns the keys: a
          // new session where the cursor stands in the sidebar, and the caret into
          // the composer everywhere else.
          if (state.region === 'left') {
            newSessionHere()
            return true
          }
          if (state.region === 'session') {
            focusComposer()
            return true
          }
          publish('i makes a session in the sidebar, and types in a session')
          return true
        case '/':
          // The leap's other door. `Space` opens the tree and `/` inside it lands
          // in the same list, so the key that searches works whether or not the
          // table of contents is already on screen.
          if (OPTIONS.leap) openLeap('search')
          else publish('leap is off')
          return true
        case ' ':
          // Space is the leap everywhere in this layer, focused composer or not.
          // A key that means one thing in one state and another thing in another
          // state is worse than a stolen space, and the pill advertises
          // `Space leap` in every state; Esc gets the caret back in one stroke.
          if (OPTIONS.leap) openLeap()
          else publish('leap is off')
          return true
        case 'h':
          withinWindow(-1)
          return true
        case 'l':
          withinWindow(1)
          return true
        case 'H':
          withinWindow(-1)
          return true
        case 'L':
          withinWindow(1)
          return true
        case 'f':
          if (OPTIONS.hints) openHints()
          else publish('hints are off')
          return true
        case 'F':
          if (OPTIONS.hints) openHints()
          else publish('hints are off')
          return true
        case '?':
          state.mode = 'help'
          publish('keys')
          return true
        case 'd':
          scrollTranscript(0.5)
          return true
        case 'u':
          scrollTranscript(-0.5)
          return true
        default:
          return false
      }
    }

    /* ------------------------------------------------------------------ *
     * The HUD and the hint overlay.
     * ------------------------------------------------------------------ */

    const CURSOR_CSS = `
/* The row cursor, drawn only while a column has the keys. It stays on its row and
   keeps that row through a re-sort, because C-h has to land somewhere, but the ring
   belongs to the window that would answer j and k: the session does not wear one at
   the same time as the list. */
body[data-vimnav-region='left'] [data-vimnav-current],
body[data-vimnav-region='right'] [data-vimnav-current] {
  outline: 2px solid var(--dsw-alias-brand-primary, #4c8dff) !important;
  outline-offset: -2px;
  border-radius: 4px;
  background: color-mix(in oklab, var(--dsw-alias-brand-primary, #4c8dff) 12%, transparent);
}
/* Which half of the session normal mode has the keys on. The composer takes a
   solid ring and the messages a dashed one, both drawn inside the element so
   nothing in the layout moves when the focus does. */
[data-vimnav-focus='composer'] {
  outline: 2px solid var(--dsw-alias-brand-primary, #4c8dff) !important;
  outline-offset: -2px;
  border-radius: 8px;
}
[data-vimnav-focus='transcript'] {
  outline: 1px dashed color-mix(in oklab, var(--dsw-alias-brand-primary, #4c8dff) 65%, transparent) !important;
  outline-offset: -1px;
}
[data-vimnav-caret='hidden'] { caret-color: transparent !important; }
/* The Vim cursor in the input box. It is fixed, so it can sit over the draft
   without joining the editor's own tree, and inert, so it never eats a click. */
[data-vimnav-caret-bar] {
  position: fixed;
  width: 2px;
  background: var(--dsw-alias-brand-primary, #4c8dff);
  pointer-events: none;
  z-index: 2147483000;
  display: none;
  border-radius: 1px;
}
/* A block that covers the character under the cursor, rather than a caret line
   beside it. It is translucent so the glyph it covers stays readable. */
[data-vimnav-caret-bar][data-vimnav-caret-shape='block'] {
  opacity: 0.65;
}
[data-vimnav-ui] { font-family: var(--dsw-font-family, ui-sans-serif, system-ui, sans-serif); }
`

    const KEYMAP = [
      ['j / k', 'next / previous row, or one line of transcript while the keys are on the session'],
      ['C-k / C-j', 'up to the messages / back down to the input box, without insert mode'],
      ['i', 'type: a new session in the sidebar, or the caret into the composer in a session'],
      ['Enter or o', 'open the row: a workspace folds and you stay, a session opens and the keys follow it'],
      ['Space', 'the leap: the whole tree as one translucent list'],
      ['/', 'search every session by title, including the ones a fold is hiding'],
      ['g g / G', 'top / newest turn'],
      ['d / u or C-d / C-u', 'half page down / up'],
      ['h / l', 'inside the window: fold the row under the cursor, or scroll the transcript sideways'],
      ['in the input box', 'the keys edit the draft like a buffer: h l w b e 0 ^ $ move, j / k step its lines, x X s S D C r ~ change it, d c y take a span with a motion (dd cc yy take whole lines), p P put it back, o O open a line, u and C-r step the editor history, and Enter sends'],
      ['Enter in the input box', 'sends the draft, and only from the input box: the messages keep their own keys'],
      ['C-h / C-l', 'the window to the left / right — the list, the session, the other column'],
      ['f', 'type a label to go there, and the layer stays in normal mode'],
      ['?', 'this list'],
      ['Esc', 'one step back: insert to normal, or close the screen that is open'],
      ['C-Space', 'suspend the layer, or take the keys back'],
    ]

    /** The keys the leap adds once it is open, for the help panel. */
    const LEAP_KEYMAP = [
      ['j / k', 'move the selection'],
      ['/', 'search the session list, including sessions a fold is hiding'],
      ['g', 'type part of a name to filter'],
      ['Enter', 'open: a workspace folds and the leap stays, a session opens and the leap closes'],
      ['Space', 'open and leave in one key, whatever the row is'],
      ['m', 'store the selected row under a letter'],
      ["'", 'go to a stored mark'],
      ['M', 'clear every mark'],
      ['i / o', 'walk back / forward through what you opened'],
      ['C-h / C-l', 'close the leap and go to the left / right sidebar'],
      ['d', 'delete the selected workspace, or archive the selected session'],
      ['r', 'rename the selected workspace or session'],
      ['A', 'archive the selected session, or unarchive it when it already is'],
      ['x / Esc', 'close the leap'],
    ]

    function HintLayer() {
      const view = useVimNavState()
      const [, bump] = React.useReducer((n) => n + 1, 0)

      React.useEffect(() => {
        const onMove = () => bump()
        window.addEventListener('scroll', onMove, true)
        window.addEventListener('resize', onMove)
        return () => {
          window.removeEventListener('scroll', onMove, true)
          window.removeEventListener('resize', onMove)
        }
      }, [])

      if (view.suspended || view.mode !== 'hint') return null

      const typed = view.hintTyped
      const shown = typed === '' ? view.hints : view.hints.filter((hint) => hint.label.startsWith(typed))

      const children = []
      for (const hint of shown) {
        if (!hint.element.isConnected) continue
        const rect = hint.element.getBoundingClientRect()
        if (rect.width < 2 || rect.height < 2) continue
        if (rect.bottom < 0 || rect.top > window.innerHeight) continue
        children.push(
          h('div', {
            key: hint.label,
            style: {
              position: 'fixed',
              left: Math.max(0, rect.left),
              top: Math.max(0, rect.top),
              padding: '1px 5px',
              fontSize: '11px',
              lineHeight: '15px',
              fontWeight: 600,
              letterSpacing: '0.04em',
              textTransform: 'uppercase',
              color: '#111',
              background: 'var(--dsw-alias-brand-primary, #ffd66b)',
              border: '1px solid rgba(0,0,0,0.5)',
              borderRadius: '3px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.35)',
              pointerEvents: 'none',
              zIndex: 2147483000,
            },
          }, hint.label),
        )
      }

      return h(
        'div',
        { 'data-vimnav-ui': 'hints', style: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 2147483000 } },
        children,
      )
    }

    /**
     * The leap: every row in the tree, over the top of the window.
     *
     * It floats at the top centre and stays translucent, so the tree it indexes
     * is still readable underneath it. The card takes the pointer and the
     * wrapper does not, because a full-window layer that swallowed clicks would
     * make the app unclickable the moment the leap opened.
     */
    function LeapLayer() {
      const view = useVimNavState()
      if (view.suspended || view.mode !== 'leap') return null

      const matches = leapMatches()
      const selected = Math.max(0, Math.min(matches.length - 1, view.leapIndex))
      const first = Math.max(
        0,
        Math.min(matches.length - LEAP_VISIBLE_ROWS, selected - Math.floor(LEAP_VISIBLE_ROWS / 2)),
      )
      const visible = matches.slice(first, first + LEAP_VISIBLE_ROWS)

      const marksByKey = new Map()
      for (const mark of view.leapMarks) {
        if (!marksByKey.has(mark.key)) marksByKey.set(mark.key, mark.letter)
      }

      const heading =
        view.leapMode === 'goto'
          ? 'GOTO'
          : view.leapMode === 'search'
            ? 'SEARCH'
            : view.leapMode === 'mark'
              ? 'MARK'
              : view.leapMode === 'jump'
                ? 'JUMP'
                : view.leapMode === 'confirm'
                  ? 'CONFIRM'
                  : view.leapMode === 'rename'
                    ? 'RENAME'
                    : 'LEAP'

      const legend =
        view.leapMode === 'goto'
          ? 'type to filter · Enter open · Backspace erase · Esc back'
          : view.leapMode === 'search'
            ? 'type part of a title · Enter open · Backspace erase · Esc back to the rows'
            : view.leapMode === 'mark'
              ? 'press a letter to store the selected row'
              : view.leapMode === 'jump'
                ? 'press a mark letter'
                : view.leapMode === 'confirm'
                  ? 'y confirms · any other key cancels'
                  : view.leapMode === 'rename'
                    ? 'type the new name · Enter applies · Backspace erases · Esc cancels'
                    : "j/k move · / search · g filter · Enter open · Space open+leave · m mark · ' jump · i/o history · x close"

      const rows = visible.map((item, offset) => {
        const index = first + offset
        const isSelected = index === selected
        return h(
          'div',
          {
            key: item.key,
            // Clicking a row is the mouse's way into the same door: the leap is
            // usable without the keyboard, which is what makes it a UI rather
            // than a key sequence that happens to draw something.
            onMouseDown: (event) => {
              event.preventDefault()
              state.leapIndex = index
              leapOpen()
            },
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '5px 8px',
              borderRadius: '7px',
              cursor: 'pointer',
              background: isSelected
                ? 'color-mix(in oklab, var(--dsw-alias-brand-primary, #ffd66b) 20%, transparent)'
                : 'transparent',
              boxShadow: isSelected
                ? 'inset 2px 0 0 var(--dsw-alias-brand-primary, #ffd66b)'
                : 'none',
            },
          },
          h(
            'span',
            {
              style: {
                flex: '0 0 14px',
                fontWeight: 700,
                color: 'var(--dsw-alias-brand-primary, #ffd66b)',
                opacity: marksByKey.has(item.key) ? 1 : 0,
              },
            },
            marksByKey.get(item.key) || '·',
          ),
          h(
            'span',
            {
              style: {
                flex: '0 0 76px',
                fontSize: '10px',
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                opacity: 0.55,
              },
            },
            item.tag === undefined ? item.kind : item.tag,
          ),
          h(
            'span',
            { style: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
            item.label,
          ),
          h(
            'span',
            { style: { flex: '0 0 auto', fontSize: '10px', opacity: 0.45 } },
            toggleOf(item.element) === null ? '' : rowExpanded(item.element) ? 'open' : 'folded',
          ),
        )
      })

      const empty = rows.length === 0
        ? [
            h(
              'div',
              { key: 'empty', style: { padding: '8px', opacity: 0.7 } },
              matches.length === 0 ? 'no row matches' : 'no rows are reachable right now',
            ),
          ]
        : rows

      return h(
        'div',
        {
          'data-vimnav-ui': 'leap',
          style: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 2147483002 },
        },
        h(
          'div',
          {
            style: {
              position: 'fixed',
              left: '50%',
              top: '52px',
              transform: 'translateX(-50%)',
              width: 'min(680px, calc(100vw - 48px))',
              padding: '10px 12px 8px',
              fontSize: '12px',
              color: 'var(--dsw-alias-label-primary, #eaeaea)',
              // Translucent on purpose: the leap is a lens over the sidebar, not
              // a dialog that hides it, so the theme's overlay colour is mixed
              // down rather than used at full strength.
              background:
                'color-mix(in oklab, var(--dsw-alias-bg-overlay, #1f1f24) 76%, transparent)',
              backdropFilter: 'blur(18px) saturate(160%)',
              WebkitBackdropFilter: 'blur(18px) saturate(160%)',
              border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.16))',
              borderRadius: '14px',
              boxShadow: '0 18px 48px rgba(0,0,0,0.5)',
              pointerEvents: 'auto',
              overflow: 'hidden',
            },
          },
          h(
            'div',
            {
              style: {
                display: 'flex',
                alignItems: 'baseline',
                gap: '10px',
                padding: '0 8px 8px',
              },
            },
            h(
              'span',
              {
                style: {
                  fontSize: '11px',
                  fontWeight: 700,
                  letterSpacing: '0.14em',
                  color: 'var(--dsw-alias-brand-primary, #ffd66b)',
                },
              },
              heading,
            ),
            h(
              'span',
              { style: { fontSize: '11px', opacity: 0.6 } },
              `${matches.length}/${view.leapTotal}`,
            ),
            h(
              'span',
              {
                style: {
                  flex: '1 1 auto',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              },
              view.leapMode === 'goto' ? `“${view.leapQuery}”` : view.lastAction,
            ),
          ),
          empty,
          h(
            'div',
            {
              style: {
                marginTop: '6px',
                padding: '6px 8px 0',
                borderTop: '1px solid var(--dsw-alias-border-l1, rgba(255,255,255,0.1))',
                fontSize: '10px',
                opacity: 0.6,
              },
            },
            legend,
            view.leapMode === 'browse'
              ? h(
                  'div',
                  { style: { marginTop: '2px', opacity: 0.85 } },
                  'd delete a workspace / archive a session · r rename · a unarchive a session',
                )
              : null,
            view.leapMode === 'browse'
              ? h(
                  'div',
                  { style: { marginTop: '2px', opacity: 0.6 } },
                  'C-h / C-l leave for the left / right sidebar',
                )
              : null,
          ),
        ),
      )
    }

    function HelpPanel() {
      const view = useVimNavState()
      if (view.suspended || view.mode !== 'help') return null
      const keyRows = (list) =>
        list.map(([key, meaning]) =>
          h(
            'div',
            { key, style: { display: 'flex', gap: '10px', padding: '1px 0' } },
            h('span', { style: { flex: '0 0 84px', fontWeight: 600, opacity: 0.95 } }, key),
            h('span', { style: { opacity: 0.8 } }, meaning),
          ),
        )
      const rows = keyRows(KEYMAP)
      return h(
        'div',
        {
          'data-vimnav-ui': 'help',
          style: {
            position: 'fixed',
            left: '50%',
            bottom: '96px',
            transform: 'translateX(-50%)',
            minWidth: '300px',
            maxHeight: '70vh',
            overflowY: 'auto',
            padding: '10px 14px',
            fontSize: '12px',
            color: 'var(--dsw-alias-label-primary, #eaeaea)',
            background: 'var(--dsw-alias-bg-layer-2, #1b1b1e)',
            border: '1px solid var(--dsw-alias-border-l2, rgba(255,255,255,0.18))',
            borderRadius: '8px',
            boxShadow: '0 6px 24px rgba(0,0,0,0.45)',
            zIndex: 2147483001,
          },
        },
        h('div', { style: { marginBottom: '6px', fontWeight: 700 } }, 'vim-nav keys'),
        rows,
        h(
          'div',
          { style: { marginTop: '8px', marginBottom: '4px', fontWeight: 700 } },
          'in the leap',
        ),
        keyRows(LEAP_KEYMAP),
        h('div', { style: { marginTop: '6px', opacity: 0.6 } }, 'any key closes this'),
      )
    }

    // The legend is the keys and their one-word meanings, in the order the hand
    // meets them, and insert mode is a single key wide because there is only one
    // thing to say in it.
    const LEGEND_NORMAL = [
      ['Space', 'leap'],
      ['f', 'hints'],
      ['?', 'keys'],
    ]
    const LEGEND_INSERT = [['Esc', 'normal']]

    /**
     * One accent colour per reading of the mode, resolved by the theme that is up.
     *
     * Insert is the app's brand accent, the same blue the caret mode reads in.
     * Normal is the theme's warning amber pulled toward the theme's own text colour,
     * because the theme authors that amber once for both themes and `#f59e0b` is
     * about 2:1 against the light background: mixing it toward the text colour
     * darkens it on the light theme and lightens it on the dark one, so a single
     * declaration stays legible in both. At 65% that lands on `#9c6926` in the light
     * theme (4.7:1 on the `#fff` base) and `#f9c07d` in the dark one (11.1:1 on
     * `#151517`). Off is the theme's secondary label grey, which is its legible
     * grey, unlike `state-idle-primary`, which is a light grey on a light theme by
     * design because it is meant to read as disabled chrome.
     */
    const INSERT_ACCENT = 'var(--dsw-alias-brand-primary, #4c8dff)'
    const NORMAL_ACCENT =
      'color-mix(in oklab, var(--dsw-alias-state-warn-primary, #f59e0b) 65%, var(--dsw-alias-label-primary, #eaeaea))'
    const OFF_ACCENT = 'var(--dsw-alias-label-secondary, #8a8a8a)'

    function modeAccent(view) {
      if (view.suspended) return OFF_ACCENT
      return view.mode === 'insert' ? INSERT_ACCENT : NORMAL_ACCENT
    }

    /**
     * The status line: one translucent pill at the top centre of the window.
     *
     * It is a standing legend rather than a narration. The earlier pill re-animated
     * on every `publish`, and the layer publishes whenever the app renders or focus
     * moves — which is every few seconds while a session streams — so a bar whose
     * job was to say what just happened blinked constantly. Nothing here reads
     * `publishedAt`: the line is the same line in the same place for as long as the
     * mode holds, it names no mode and describes none, and the mode word itself
     * stays in the badge under the composer, where the last key's outcome is also
     * kept as that badge's tooltip.
     */
    function HudLayer() {
      const view = useVimNavState()
      if (!OPTIONS.hud) return null
      if (view.ready !== true) return null
      // The leap draws its own card above this spot and carries its own legend, the
      // hint labels are drawn on the targets themselves, the help screen is already
      // a full list, and a suspended layer says so in the badge under the composer.
      if (view.suspended) return null
      if (view.mode === 'leap' || view.mode === 'hint' || view.mode === 'help') return null
      const legend = view.mode === 'insert' ? LEGEND_INSERT : LEGEND_NORMAL
      const accent = modeAccent(view)

      // Two levels, like the hint labels and the leap: a fixed full-window
      // wrapper carries the z-index that keeps the overlay above the
      // application's own content.
      //
      // It shares the leap's top offset because the leap is the layer that was
      // measured in a running window, and the two never draw at once.
      return h(
        'div',
        {
          'data-vimnav-ui': 'hud',
          style: { position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 2147483002 },
        },
        h(
          'div',
          {
            style: {
              position: 'fixed',
              left: '50%',
              top: '52px',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: '9px',
              maxWidth: 'calc(100vw - 32px)',
              padding: '5px 12px',
              borderRadius: '999px',
              border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,0.25))',
              background: 'color-mix(in oklab, var(--dsw-alias-bg-overlay, #1f1f24) 74%, transparent)',
              backdropFilter: 'blur(18px) saturate(160%)',
              WebkitBackdropFilter: 'blur(18px) saturate(160%)',
              boxShadow: '0 8px 24px rgba(0,0,0,0.28)',
              color: 'var(--dsw-alias-label-primary, #e8e8ea)',
              fontSize: '11px',
              lineHeight: '16px',
              // One line, always: this is a status strip, not a paragraph.
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              userSelect: 'none',
              pointerEvents: 'none',
            },
          },
          h('span', {
            style: {
              width: '7px',
              height: '7px',
              flexShrink: 0,
              borderRadius: '50%',
              background: accent,
            },
          }),
          // Each entry is its own pair: the key in the mode's accent, the word it
          // stands for in the quiet grey the ground already carries.
          legend.map(([key, meaning]) =>
            h(
              'span',
              { key, style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } },
              h('span', { style: { fontWeight: 600, color: accent } }, key),
              h('span', { style: { opacity: 0.6 } }, meaning),
            ),
          ),
        ),
      )
    }

    /* ------------------------------------------------------------------ *
     * The mode label, in the row the app already draws under the composer.
     * ------------------------------------------------------------------ */

    /**
     * NORMAL, INSERT, or the screen standing over them, beside the token and cost
     * readouts. That row is where the eye already goes for the state of a session,
     * so the mode belongs in it rather than floating over the message it is about,
     * and because the layer is on from the moment it loads the label is always
     * there — a standing "NORMAL" is the point, and only the panic switch turns it
     * into "OFF".
     */
    function ModeBadge(props) {
      // The dock hands the session's input machine to its occupants, and this is the
      // plugin's only hand inside the session. It is kept because it is what makes a
      // caret move or an edit real to the editor: `captureInsertion` reads the caret
      // in the draft's own coordinates and `insertText` applies an edit over one,
      // while a DOM range and `execCommand` are both invisible to Lexical.
      if (
        props !== null &&
        props !== undefined &&
        props.inputActions !== null &&
        props.inputActions !== undefined
      ) {
        composerActions = props.inputActions
      }
      const view = useVimNavState()
      if (view.ready !== true) return null
      const mode = view.suspended
        ? 'OFF'
        : view.mode === 'insert'
          ? 'INSERT'
          : view.mode === 'hint'
            ? 'HINT'
            : view.mode === 'help'
              ? 'HELP'
              : view.mode === 'leap'
                ? 'LEAP'
                : 'NORMAL'
      const where = view.suspended
        ? 'the layer is suspended · C-Space takes the keys back'
        : view.mode === 'insert'
          ? 'the keys go to the composer · Esc returns to normal'
          : view.region === 'session'
            ? `the keys go to the ${view.focus === 'transcript' ? 'messages' : 'input box'} · i types`
            : `the keys go to the ${view.region === 'right' ? 'right' : 'left'} sidebar · i makes a session`
      // The pill no longer narrates what the last key did, so the badge's tooltip is
      // where that line lives now: hovering the mode reads back why the layer refused.
      const title = view.lastAction === '' ? where : `${where}\n${view.lastAction}`
      // One accent per reading, declared once above and shared with the pill's dot,
      // so the two places that show the mode can never disagree about it.
      const accent = modeAccent(view)
      return h(
        'span',
        {
          'data-vimnav-ui': 'mode',
          title,
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            padding: '1px 7px',
            border: `1px solid ${accent}`,
            borderRadius: '999px',
            fontSize: '10px',
            fontWeight: 600,
            letterSpacing: '0.08em',
            lineHeight: '16px',
            whiteSpace: 'nowrap',
            // Off is quieter than the two live readings, but not so faint that the
            // word disappears: the colour already says grey, so the opacity only
            // has to say asleep.
            opacity: view.suspended ? 0.65 : 1,
            color: accent,
            background: 'transparent',
          },
        },
        h('span', {
          style: {
            width: '5px',
            height: '5px',
            borderRadius: '999px',
            background: 'currentColor',
            flex: '0 0 auto',
          },
        }),
        mode,
      )
    }

    /* ------------------------------------------------------------------ *
     * Wiring.
     * ------------------------------------------------------------------ */

    function apply(ctx) {
      const disposers = []
      // The leap reaches the workspace and session services through this, which
      // is how it deletes a workspace, archives a session and renames either one
      // without going near the app's own menus.
      pluginContext = ctx

      // Every layer is an overlay fixed to the window. The status pill used to
      // live in `conversation.composer.dock`, which allocates space under the
      // composer but is a narrow strip: the one-line legend wrapped there and
      // pushed the composer's own row around.
      //
      // The list-slot catalog accepts `id`, `order` and `label`; `name` repeats
      // the slot key exactly as the shipped plugins and the decoration template
      // write it, and an extra field is ignored. Cordis resolves `ctx.slots`
      // because the returned object declares `inject: ['slots']`, while reading
      // any service this bundle did not declare throws
      // `cannot get property "<name>" without inject` and fails the whole
      // fiber, so this file never touches `ctx.logger`, and the one optional
      // `ctx.shortcuts` read is contained in a try/catch whose catch body
      // touches no service either.
      if (ctx.slots?.inject !== undefined && ctx.slots?.register !== undefined) {
        disposers.push(
          ctx.slots.inject('shell.overlay', () =>
            ctx.slots.register({ name: 'shell.overlay', id: 'vim-nav.hud', order: 899 }, HudLayer),
          ),
        )
      } else {
        console.warn('vim-nav: the slots service is missing, so no overlay is registered')
      }

      // The hint labels and the key list are fixed overlays, which the dock
      // slot explicitly cannot hold, so they go through the shell overlay.
      disposers.push(
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'vim-nav.hints', order: 900 }, HintLayer),
        ),
      )
      disposers.push(
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'vim-nav.help', order: 901 }, HelpPanel),
        ),
      )
      disposers.push(
        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register({ name: 'shell.overlay', id: 'vim-nav.leap', order: 902 }, LeapLayer),
        ),
      )

      // The mode label rides the row the app already draws under the composer,
      // which is where the token and cost readouts live, so the mode sits beside
      // them instead of floating over the message it is about. The slot is
      // session-scoped, so it appears with a conversation and stays out of the
      // way when there is none.
      disposers.push(
        ctx.slots.inject('conversation.composer.dock', () =>
          ctx.slots.register({ name: 'conversation.composer.dock', id: 'vim-nav.mode', order: 3 }, ModeBadge),
        ),
      )

      // Marks and the visit history outlive a reload, because a mark you have to
      // set again after every restart is not a mark.
      leapLoad()

      // The cursor box and the overlay chrome are real document rules rather
      // than inline styles, because `outline` and the theme's custom properties
      // only resolve from a rule that lives in the document. Without this the
      // `j`/`k` cursor sets its attribute on a row that never shows a box.
      disposers.push(
        ctx.effect(() => {
          if (typeof document.createElement !== 'function') return undefined
          const style = document.createElement('style')
          style.setAttribute('data-vimnav', 'style')
          style.textContent = CURSOR_CSS
          const host = document.head || document.body
          host?.appendChild(style)
          return () => {
            try {
              style.remove()
            } catch {
              /* a harness element without remove() keeps the node; harmless */
            }
          }
        }),
      )

      // A field that takes focus outside the composer means the user wants to type
      // there, whether they clicked it or tabbed into it, so the layer goes to
      // insert instead of swallowing the first letters of a dialog's input. The
      // composer is the exception, because normal mode is the mode the app lives
      // in and the composer is the field it stands in front of: focus there keeps
      // the mode and hides the caret, and only a click or `i` starts typing. The
      // `quietFocus` counter is what stops this listener from reading the layer's
      // own focus call as a click and contradicting `C-j`.
      disposers.push(
        ctx.effect(() => {
          if (typeof document.addEventListener !== 'function') return undefined
          const onFocusIn = (event) => {
            if (state.suspended) return
            if (state.mode === 'insert') return
            if (quietFocus > 0) return
            const target = event.target
            if (!isTextTarget(target)) return
            if (isOurUi(target)) return
            if (composerOwns(target)) {
              // The application moved focus to the composer by itself (a session
              // opened, a panel closed). The mode does not change; the caret goes.
              // Nothing is published here: this fires whenever the app re-focuses
              // the composer, which during a streaming session is every few
              // seconds, and the line it used to announce was the reason the status
              // bar blinked.
              setCaretHidden(true)
              markFocusedElement()
              return
            }
            state.mode = 'insert'
            state.region = 'session'
            state.focus = 'composer'
            setCaretHidden(false)
            markFocusedElement()
            publish('insert — a message can be typed · Esc returns to normal')
          }
          document.addEventListener('focusin', onFocusIn, true)
          return () => document.removeEventListener('focusin', onFocusIn, true)
        }),
      )

      // A click into a text field is the other way to ask for insert mode, and it
      // is the one the focus listener cannot see: a click and the application's own
      // focus call look identical once the event is `focusin`, so the pointer is
      // read before the focus happens.
      disposers.push(
        ctx.effect(() => {
          if (typeof document.addEventListener !== 'function') return undefined
          const onPointerDown = (event) => {
            if (state.suspended) return
            if (state.mode === 'insert') return
            const target = event.target
            if (!isTextTarget(target)) return
            if (isOurUi(target)) return
            clearComposerPending()
            state.mode = 'insert'
            state.region = 'session'
            if (composerOwns(target)) state.focus = 'composer'
            setCaretHidden(false)
            markFocusedElement()
            publish('insert — typing · Esc returns to normal')
          }
          document.addEventListener('pointerdown', onPointerDown, true)
          return () => document.removeEventListener('pointerdown', onPointerDown, true)
        }),
      )

      // The keyboard itself.
      disposers.push(
        ctx.effect(() => {
          const listener = (event) => handleKeyDown(event)
          window.addEventListener('keydown', listener, true)
          return () => window.removeEventListener('keydown', listener, true)
        }),
      )

      // Keep the row list honest while the app renders around us, and keep the two
      // mode markers on the elements the app has just replaced: a session that
      // opens mid-stream rebuilds the composer, and a caret rule that is not
      // re-applied would leave a blinking caret in a mode that does not type.
      //
      // Nothing is published from here. Every streamed token mutates the DOM, so a
      // publish in this observer re-rendered the mode label and re-flashed the pill
      // every few seconds for as long as a session was answering.
      disposers.push(
        ctx.effect(() => {
          let timer = 0
          const observer = new MutationObserver(() => {
            if (state.suspended) return
            window.clearTimeout(timer)
            timer = window.setTimeout(() => {
              if (state.suspended) return
              ensureCursor()
              if (state.mode === 'normal') setCaretHidden(true)
              markFocusedElement()
            }, 150)
          })
          observer.observe(document.body, { childList: true, subtree: true })
          return () => {
            window.clearTimeout(timer)
            observer.disconnect()
          }
        }),
      )

      // The bar follows the caret, and the caret moves without the layer being
      // asked: a click, a selection, a scroll and a resize all move it, so the bar
      // is re-measured from the live range rather than from the last motion.
      disposers.push(
        ctx.effect(() => {
          const follow = () => {
            if (composerCursorVisible()) syncComposerCursor()
          }
          document.addEventListener('selectionchange', follow)
          window.addEventListener('scroll', follow, true)
          window.addEventListener('resize', follow)
          return () => {
            document.removeEventListener('selectionchange', follow)
            window.removeEventListener('scroll', follow, true)
            window.removeEventListener('resize', follow)
          }
        }),
      )

      // The command palette entry is optional, and `shortcuts` is a sibling
      // plugin's service that this bundle does not declare. The read is
      // therefore contained here, and the catch body touches no service, since
      // a throw from the catch would fail the fiber the same way.
      try {
        ctx.shortcuts?.register?.({
          id: 'vimNav.toggle',
          keys: ['V'],
          group: 'application',
          defaults: [{ code: 'KeyV', modifiers: ['primary', 'alt'] }],
          run: () => {
            if (state.suspended) startLayer()
            else suspend('off — C-Space returns')
          },
        })
      } catch (error) {
        console.warn('vim-nav: the optional toggle command was not registered', error)
      }

      state.ready = true
      // The layer starts here rather than on a chord: this is the whole change the
      // always-on mode is, and the entry chord is only left as the panic switch.
      startLayer()

      return () => {
        suspend('disposed')
        for (const dispose of disposers) {
          try {
            dispose?.()
          } catch {
            /* nothing useful to do while tearing down */
          }
        }
      }
    }

    return {
      inject: ['slots'],
      apply,
      __vimnav: {
        state,
        startLayer,
        suspend,
        collectRows,
        collectHints,
        publish,
        currentVersion,
        openLeap,
        leapRefresh,
        leapSearchItems,
        sessionCatalog,
        beginSearch,
        endSearch,
        openSessionById,
        leapMatches,
        leapSelected,
        leapSelect,
        rowKeyOf,
        toggleOf,
        ensureCursor,
        setCursor,
        cursorKeyOf: () => cursorKey,
        focusComposer,
        focusComposerNormal,
        focusTranscript,
        focusSession,
        stepWindow,
        withinWindow,
        enterNormal,
        composerMotion,
        sendFromComposer,
        clearComposerPending,
        editComposerRange,
        operatorSpan,
        motionFar,
        composerDraft,
        composerCaret,
        setComposerCaret,
        composerCursorVisible,
        positionComposerBar,
        composerBarElement: () => caretBar,
        watchComposerSend,
        newSessionHere,
        workspaceIdOfRow,
        ModeBadge,
      },
    }
  },
})
