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
 * directly: one capture-phase `keydown` listener on the window, armed only
 * after the user asks for it, reading modifiers off the event itself.

 *
 * That listener is why the HUD says whether the layer is armed. It is never
 * silently swallowing keystrokes: it acts only while armed, and it stops mapping
 * keys the moment the composer owns the keyboard, so typing keeps working
 * exactly as before. `i` hands the composer the keyboard on purpose, and `Esc`
 * takes it back.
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
      armed: false,
      mode: 'normal', // 'normal' | 'hint' | 'help' | 'leap'
      ready: false,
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
      // True while `i` has handed the keyboard to the composer. The layer maps
      // nothing then, so a typed `j` is the letter j and `Esc` takes the keys
      // back.
      typing: false,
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
    }

    function setCursor(element) {
      if (cursorElement === element) return
      clearCursor()
      cursorElement = element
      if (element !== null && element !== undefined) {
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
      if (cursorElement !== null && !rows.includes(cursorElement)) clearCursor()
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
     * armed on that row, because collapsing one level is a step of browsing the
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
        publish(`${wasOpen ? 'collapsed' : 'expanded'} ${label} — still armed`)
        return
      }
      leapRemember(element, label, rowKindOf(element))
      disarm('opened ' + label)
      activate(element)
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
     * than resetting to the sidebar: arm from the list and `j`/`k` walk it, arm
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
    function focusRegion(where) {
      const right = where === 'right'
      const name = right ? 'right sidebar' : 'left sidebar'
      state.region = right ? 'right' : 'left'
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
      return (
        document.querySelector('[data-composer-input]') ||
        document.querySelector('[role="textbox"][aria-multiline="true"]') ||
        document.querySelector('textarea') ||
        null
      )
    }

    /**
     * `i`: hand the keyboard to the composer so a message can be typed without
     * leaving the layer. The region moves to the session with it, because that is
     * where the user now is.
     */
    function focusComposer() {
      const input = composerInput()
      if (input === null) {
        publish('no composer here')
        return
      }
      try {
        input.focus({ preventScroll: true })
      } catch {
        try {
          input.focus()
        } catch {
          publish('the composer refused focus')
          return
        }
      }
      state.typing = true
      state.region = 'session'
      publish('composer — typing · Esc gives the keys back')
    }

    /**
     * Whether the composer owns the keyboard because `i` handed it over. The flag
     * is re-checked against the live focus, so a click somewhere else does not
     * leave the layer deaf to its own keys.
     */
    function composerOwnsKeys() {
      if (state.typing === false) return false
      if (isTextTarget(document.activeElement)) return true
      state.typing = false
      return false
    }

    /**
     * The text field Esc is allowed to take the keys back from. A dialog's own
     * input is not it, because a modal owns its Esc, and the composer is the one
     * field the layer ever stands in front of. Focus counts whether or not `i`
     * put it there: clicking into the field must not become a trap.
     */
    function releaseableField() {
      const active = document.activeElement
      if (!isTextTarget(active)) return null
      if (
        typeof active.closest === 'function' &&
        active.closest('[role="dialog"],[role="alertdialog"],[data-modal]') !== null
      ) {
        return null
      }
      const input = composerInput()
      if (input === null) return null
      if (active === input) return active
      if (typeof input.contains === 'function' && input.contains(active)) return active
      if (typeof active.closest === 'function' && active.closest('[data-composer-input]') !== null) return active
      return null
    }

    /**
     * Esc gives the field its focus back and keeps the layer: one Esc releases
     * the composer, the next one leaves. `j`/`k` read the region rather than the
     * live focus, so scrolling still works when the app puts the caret back.
     */
    function releaseComposer(field) {
      state.typing = false
      state.region = 'session'
      try {
        field.blur?.()
      } catch {
        /* a field that cannot blur still loses the flag */
      }
      if (isTextTarget(document.activeElement)) {
        // Say it rather than pretend it worked, because the next report would
        // otherwise be "Esc does nothing" with no way to tell which half failed.
        publish('the field took the keys back — click away, then Esc')
        return
      }
      publish('field released — j/k read the session, Esc leaves')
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

    function openLeap() {
      if (OPTIONS.leap === false) {
        publish('leap is off')
        return
      }
      state.mode = 'leap'
      state.leapMode = 'browse'
      state.leapQuery = ''
      state.leapHistoryIndex = -1
      state.leapAction = null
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
      leapRemember(item.element, item.label, item.kind)
      disarm('opened ' + item.label)
      activate(item.element)
    }

    /**
     * Space: open and leave in one keystroke, whatever the row is, so there is
     * always one key that ends the journey even when the row folds.
     */
    function leapCommit() {
      const item = leapSelected()
      if (item === null) {
        publish('nothing to open')
        return
      }
      const toggle = toggleOf(item.element)
      leapRemember(item.element, item.label, item.kind)
      if (toggle !== null && toggle !== item.element) activate(toggle)
      disarm('opened ' + item.label)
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

    function leapRemember(element, label, kind) {
      const key = rowKeyOf(element)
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
      switch (key) {
        case 'j':
          leapMove(1)
          return
        case 'k':
          leapMove(-1)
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
        case 'a':
          leapArchive()
          return
        case 'x':
          closeLeap('leap closed — still armed')
          return
        default:
          return
      }
    }

    function arm() {
      state.armed = true
      state.mode = 'normal'
      state.hintTyped = ''
      state.hints = []
      state.leapQuery = ''
      state.leapMode = 'browse'
      state.leapHistoryIndex = -1
      state.leapAction = null
      state.typing = false
      state.region = initialRegion()
      ensureCursor()
      publish(`vim-nav on · ${state.region} — Esc leaves, Space for the leap, ? for keys`)
    }

    function disarm(reason) {
      state.armed = false
      state.mode = 'normal'
      state.hintTyped = ''
      state.hints = []
      state.leapMode = 'browse'
      state.leapQuery = ''
      state.followKey = ''
      state.leapAction = null
      state.typing = false
      state.region = 'left'
      clearCursor()
      publish(reason || 'off')
    }

    function openHints() {
      // Hint mode swallows single letters, so it must not open while the user is
      // typing: the layer would look armed while the composer silently ignored
      // its keys.
      if (isTextTarget(document.activeElement)) {
        publish('a text field has focus, so Esc first, then f')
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
        // Type the label and you are there: no confirm key, and the layer
        // leaves with the click so the target keeps the keyboard.
        const chosen = matches[0]
        const what = describeElement(chosen.element)
        disarm('clicked ' + what)
        activate(chosen.element)
        return
      }
      publish(`…${state.hintTyped} (${matches.length} left)`)
    }

    /**
     * Esc: leave a mode first, disarm second. Written once so the path taken
     * while a text field has focus behaves exactly like the ordinary one.
     */
    function leaveOrDisarm() {
      // The composer comes first: Esc backs out of one thing at a time, and the
      // thing the layer handed over is the keyboard itself.
      if (state.typing === true) {
        const field = composerInput()
        if (field === null) {
          state.typing = false
          publish('the composer is gone — Esc leaves')
          return
        }
        releaseComposer(field)
        return
      }
      if (state.mode === 'hint' || state.mode === 'help') {
        state.mode = 'normal'
        state.hints = []
        state.hintTyped = ''
        publish('normal')
        return
      }
      if (state.mode === 'leap') {
        // Esc backs out of the leap one step at a time: the filter first, then
        // a pending mark or jump, then the list itself. Only the Esc after
        // those leaves the layer, so a mistyped key never costs the whole mode.
        if (state.leapQuery !== '') {
          state.leapQuery = ''
          state.leapIndex = 0
          publish('browse — filter cleared')
          return
        }
        if (state.leapMode === 'confirm' || state.leapMode === 'rename') {
          // A pending action is the one thing Esc still has to cancel, and the
          // question is what names it.
          const pending = state.leapAction
          publish((pending === null ? 'the action' : describeAction(pending)) + ' — cancelled')
          clearLeapAction()
          return
        }
        if (state.leapMode !== 'browse') {
          state.leapMode = 'browse'
          publish('browse')
          return
        }
        closeLeap('leap closed — still armed')
        return
      }
      disarm('off')
    }

    function isEntryEvent(event, spec) {
      return matchesSpec(event, spec)
    }

    /**
     * The Ctrl chords the layer adds: `C-h`/`C-l` move the cursor to a column and
     * `C-u`/`C-d` page the transcript. They are read before the modifier guard so
     * they reach the layer at all, and anything else answers false, which leaves
     * the app's own chords untouched.
     */
    function handleControlKey(key) {
      if (key === 'h' || key === 'l') {
        // From the leap this is the way out to a column: the card would
        // otherwise keep swallowing the keys the column now needs.
        if (state.mode === 'leap') closeLeap('leap closed — still armed')
        focusRegion(key === 'h' ? 'left' : 'right')
        return true
      }
      if (key === 'u' || key === 'd') {
        scrollTranscript(key === 'd' ? 0.5 : -0.5)
        return true
      }
      return false
    }

    function handleKeyDown(event) {
      const spec = parseKeySpec(OPTIONS.keys)

      // Arming works from anywhere, including the composer: it is a modifier
      // chord, so it cannot collide with typing.
      if (!state.armed) {
        if (isEntryEvent(event, spec)) {
          event.preventDefault()
          event.stopImmediatePropagation()
          arm()
        }
        return
      }

      // Esc gives a text field back before it gives anything else back, and it
      // does so whether or not `i` handed the keys over: arming with the caret
      // already in the composer must not be a trap, and the user asked for the
      // field to go on Esc. A dialog's input is not that field, so a modal keeps
      // its own Esc, and the leap and the other modes are left to their own
      // back-out below.
      if (event.key === 'Escape' && state.mode === 'normal') {
        const field = releaseableField()
        if (field !== null) {
          event.preventDefault()
          event.stopImmediatePropagation()
          releaseComposer(field)
          return
        }
      }

      // `i` handed the composer the keyboard, so the layer stops mapping keys
      // until Esc takes them back: a typed `j` has to be the letter j, and a typed
      // `?` has to be a question mark.
      if (composerOwnsKeys()) {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopImmediatePropagation()
          leaveOrDisarm()
        }
        return
      }

      // While armed, the mapped keys stay the layer's even with focus in a text
      // field: the layer is a modal mode, and `j`/`k` moving the cursor or
      // `Space` opening the leap is what the mode exists for. Every unmapped key
      // still reaches the field, and `Esc` leaves the layer, so ordinary typing
      // comes back in one keystroke.
      if (event.metaKey || event.ctrlKey || event.altKey) {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopImmediatePropagation()
          leaveOrDisarm()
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
        event.preventDefault()
        event.stopImmediatePropagation()
        leaveOrDisarm()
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

      // Normal mode. Anything not in the map is swallowed: that is the point of
      // a modal layer, and Esc gets you out.
      const handled = handleNormalKey(key, code)
      if (handled) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }

    function handleNormalKey(key, code) {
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
          focusComposer()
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
          focusRegion('left')
          return true
        case 'l':
          focusRegion('right')
          return true
        case 'H':
          focusRegion('left')
          return true
        case 'L':
          focusRegion('right')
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
[data-vimnav-current] {
  outline: 2px solid var(--dsw-alias-brand-primary, #4c8dff) !important;
  outline-offset: -2px;
  border-radius: 4px;
  background: color-mix(in oklab, var(--dsw-alias-brand-primary, #4c8dff) 12%, transparent);
}
[data-vimnav-ui] { font-family: var(--dsw-font-family, ui-sans-serif, system-ui, sans-serif); }
`

    const KEYMAP = [
      ['j / k', 'next / previous row, or one line of transcript while the keys are on the session'],
      ['Enter or o', 'open the row: a workspace folds and you stay, anything else opens and the layer leaves'],
      ['i', 'hand the keyboard to the composer, so a message can be typed; Esc takes it back'],
      ['Space', 'the leap: the whole tree as one translucent list'],
      ['g g / G', 'top / newest turn'],
      ['d / u or C-d / C-u', 'half page down / up'],
      ['h / l or C-h / C-l', 'the left / right sidebar — and how the keys leave the session'],
      ['f', 'type a label to go there, then leave the layer'],
      ['?', 'this list'],
      ['Esc', 'release the composer if it has focus, otherwise leave the layer'],
    ]

    /** The keys the leap adds once it is open, for the help panel. */
    const LEAP_KEYMAP = [
      ['j / k', 'move the selection'],
      ['g', 'type part of a name to filter'],
      ['Enter', 'open: a workspace folds and the leap stays, anything else leaves'],
      ['Space', 'open and leave in one key, whatever the row is'],
      ['m', 'store the selected row under a letter'],
      ["'", 'go to a stored mark'],
      ['M', 'clear every mark'],
      ['i / o', 'walk back / forward through what you opened'],
      ['C-h / C-l', 'close the leap and go to the left / right sidebar'],
      ['d', 'delete the selected workspace, or archive the selected session'],
      ['r', 'rename the selected workspace or session'],
      ['a', 'archive the selected session, or unarchive it when it already is'],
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

      if (!view.armed || view.mode !== 'hint') return null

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
      if (!view.armed || view.mode !== 'leap') return null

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
          : view.leapMode === 'mark'
            ? 'press a letter to store the selected row'
            : view.leapMode === 'jump'
              ? 'press a mark letter'
              : view.leapMode === 'confirm'
                ? 'y confirms · any other key cancels'
                : view.leapMode === 'rename'
                  ? 'type the new name · Enter applies · Backspace erases · Esc cancels'
                  : "j/k move · g filter · Enter open · Space open+leave · m mark · ' jump · i/o history · x close"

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
            item.kind,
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
      if (!view.armed || view.mode !== 'help') return null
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

    /**
     * The armed indicator: one translucent line at the top centre of the
     * window. It used to live in the composer dock, which is a narrow strip, so
     * the legend wrapped there and pushed the composer's own row around.
     */
    function HudLayer() {
      const view = useVimNavState()
      if (!OPTIONS.hud || !view.armed) return null
      // The leap draws its own card above this spot and carries its own legend.
      if (view.mode === 'leap') return null

      const state =
        view.mode === 'hint' ? `hint · ${view.hintTyped || 'type a label'}` : view.mode === 'help' ? 'help' : 'on'
      // The pill has to say where the keys are going, because the same two keys
      // mean different things in a column and in the session.
      const focusNote =
        view.typing === true
          ? 'composer · Esc gives the keys back'
          : view.region === 'session'
            ? 'session · j/k scroll · i to type'
            : isTextTarget(document.activeElement)
              ? 'field has focus · Esc releases it'
              : ''
      const keys = `${view.rowsLabel} · j/k · Space leap · f hints · ? keys · Esc back`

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
              background: 'var(--dsw-alias-brand-primary, #4c8dff)',
            },
          }),
          h('span', { style: { fontWeight: 600 } }, 'vim-nav'),
          h('span', { style: { opacity: 0.85 } }, state),
          view.lastAction
            ? h(
                'span',
                {
                  style: {
                    opacity: 0.7,
                    minWidth: 0,
                    maxWidth: '36ch',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  },
                },
                view.lastAction,
              )
            : null,
          focusNote
            ? h('span', { style: { color: 'var(--dsw-alias-brand-primary, #4c8dff)' } }, focusNote)
            : null,
          h('span', { style: { opacity: 0.45, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' } }, keys),
        ),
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

      // Every layer is an overlay fixed to the window. The armed pill used to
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

      // The keyboard itself.
      disposers.push(
        ctx.effect(() => {
          const listener = (event) => handleKeyDown(event)
          window.addEventListener('keydown', listener, true)
          // Focus moves without a keystroke, and the HUD reports whether a text
          // field is holding the keyboard, so that line is refreshed on focus.
          const onFocus = () => {
            if (state.armed) publish()
          }
          window.addEventListener('focusin', onFocus, true)
          return () => {
            window.removeEventListener('keydown', listener, true)
            window.removeEventListener('focusin', onFocus, true)
          }
        }),
      )

      // Keep the row list honest while the app renders around us.
      disposers.push(
        ctx.effect(() => {
          let timer = 0
          const observer = new MutationObserver(() => {
            if (!state.armed) return
            window.clearTimeout(timer)
            timer = window.setTimeout(() => {
              if (!state.armed) return
              ensureCursor()
              publish()
            }, 150)
          })
          observer.observe(document.body, { childList: true, subtree: true })
          return () => {
            window.clearTimeout(timer)
            observer.disconnect()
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
            if (state.armed) disarm('off')
            else arm()
          },
        })
      } catch (error) {
        console.warn('vim-nav: the optional toggle command was not registered', error)
      }

      state.ready = true
      publish('ready')

      return () => {
        disarm('disposed')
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
        arm,
        disarm,
        collectRows,
        collectHints,
        publish,
        currentVersion,
        openLeap,
        leapRefresh,
        leapMatches,
        leapSelected,
        leapSelect,
        rowKeyOf,
        toggleOf,
      },
    }
  },
})
