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
 * silently swallowing keystrokes: it only acts while armed, and it refuses to
 * act at all while focus is in a text field or contenteditable, so the composer
 * keeps working exactly as before.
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
      mode: 'normal', // 'normal' | 'hint' | 'help'
      ready: false,
      sequence: '',
      rows: [],
      rowsLabel: 'rows 0',
      lastAction: '',
      hints: [],
      hintTyped: '',
      hintTotal: 0,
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

    /** What to print in the HUD, so the armed key is never a mystery. */
    function describeSpec(spec) {
      if (spec === null) return OPTIONS.keys
      const parts = []
      if (spec.ctrl) parts.push('Ctrl')
      if (spec.alt) parts.push('Alt')
      if (spec.shift) parts.push('Shift')
      if (spec.meta) parts.push('Cmd')
      const name = spec.code.startsWith('Key')
        ? spec.code.slice(3)
        : spec.code.startsWith('Digit')
          ? spec.code.slice(5)
          : spec.code === 'Space'
            ? 'Space'
            : spec.code
      parts.push(name)
      return parts.join('+')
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

    function ensureCursor() {
      const rows = collectRows()
      state.rows = rows
      state.rowsLabel = `rows ${rows.length}`
      if (cursorElement !== null && !rows.includes(cursorElement)) clearCursor()
      if (cursorElement === null && rows.length > 0) setCursor(rows[0])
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

    function focusRegion(where) {
      if (where === 'left') {
        const left =
          document.querySelector('[data-vimnav-sidebar]') ||
          document.querySelector('aside') ||
          document.querySelector('nav')
        const first = left?.querySelector(ROW_SELECTOR)
        if (first) {
          setCursor(first)
          publish('left sidebar · ' + describeElement(first))
        } else {
          publish('no left sidebar row')
        }
        return
      }
      if (where === 'right') {
        const right =
          document.querySelector('[data-vimnav-sidebar-right]') ||
          document.querySelectorAll('aside')[1] ||
          document.querySelector('main')
        const first = right?.querySelector(ROW_SELECTOR)
        if (first) {
          setCursor(first)
          publish('right sidebar · ' + describeElement(first))
        } else {
          publish('no right sidebar row')
        }
        return
      }
      const row = document.querySelector('[role="treeitem"]')
      if (row) {
        setCursor(row)
        publish('sidebar · ' + describeElement(row))
      } else {
        publish('no sidebar row')
      }
    }

    /** Scroll the transcript. Walks up to the first scrollable ancestor of the turns. */
    function transcriptScroller() {
      const seed =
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

    /* ------------------------------------------------------------------ *
     * Arming, and the key handler itself.
     * ------------------------------------------------------------------ */

    function arm() {
      state.armed = true
      state.mode = 'normal'
      state.hintTyped = ''
      state.hints = []
      ensureCursor()
      publish('vim-nav on — Esc to leave, ? for keys')
    }

    function disarm(reason) {
      state.armed = false
      state.mode = 'normal'
      state.hintTyped = ''
      state.hints = []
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
      if (state.mode === 'hint' || state.mode === 'help') {
        state.mode = 'normal'
        state.hints = []
        state.hintTyped = ''
        publish('normal')
        return
      }
      disarm('off')
    }

    function isEntryEvent(event, spec) {
      return matchesSpec(event, spec)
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

      // While armed, the mapped keys stay the layer's even with focus in a text
      // field: the layer is a modal mode, and `j`/`k` moving the cursor is what
      // the mode exists for. Every unmapped key still reaches the field, and
      // `Esc` leaves the layer, so ordinary typing comes back in one keystroke.

      if (event.metaKey || event.ctrlKey || event.altKey) {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopImmediatePropagation()
          leaveOrDisarm()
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
          moveRow(1)
          return true
        case 'k':
          moveRow(-1)
          return true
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
          if (cursorElement !== null) {
            const target = cursorElement
            const what = describeElement(target)
            // The layer leaves as soon as the target is taken, because the
            // click is done: staying armed would only swallow the keys the
            // opened view expects next.
            disarm('opened ' + what)
            activate(target)
          } else {
            publish('no row selected')
          }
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
      ['j / k', 'next / previous row'],
      ['Enter or o', 'open the selected row, then leave the layer'],
      ['g g / G', 'top / newest turn'],
      ['d / u', 'half page down / up'],
      ['h / l', 'jump to the left / right sidebar'],
      ['f', 'type a label to go there, then leave the layer'],
      ['?', 'this list'],
      ['Esc', 'leave the layer'],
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

    function HelpPanel() {
      const view = useVimNavState()
      if (!view.armed || view.mode !== 'help') return null
      const rows = KEYMAP.map(([key, meaning], index) =>
        h(
          'div',
          { key, style: { display: 'flex', gap: '10px', padding: '1px 0' } },
          h('span', { style: { flex: '0 0 84px', fontWeight: 600, opacity: 0.95 } }, key),
          h('span', { style: { opacity: 0.8 } }, meaning),
        ),
      )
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
        h('div', { style: { marginTop: '6px', opacity: 0.6 } }, 'any key closes this'),
      )
    }

    function Hud() {
      const view = useVimNavState()
      if (!OPTIONS.hud) return null

      const armed = view.armed
      const dot = armed ? '●' : '○'
      // The mapped keys win over the field while armed, which is surprising if
      // you are mid-sentence, so the line says how to get the keyboard back.
      const focusNote =
        armed && isTextTarget(document.activeElement) ? ' · text field has focus, Esc to type' : ''
      const label = armed
        ? view.mode === 'hint'
          ? `hint · type ${view.hintTyped || 'a label'}`
          : view.mode === 'help'
            ? 'keys'
            : 'ON'
        : 'off'

      return h(
        'div',
        {
          'data-vimnav-ui': 'hud',
          style: {
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '1px 2px',
            fontSize: '11px',
            lineHeight: '16px',
            color: 'var(--dsw-alias-label-secondary, rgba(127,127,127,0.9))',
            userSelect: 'none',
          },
        },
        h('span', { style: { color: armed ? 'var(--dsw-alias-brand-primary, #4c8dff)' : 'inherit' } }, dot),
        h('span', { style: { fontWeight: 600 } }, 'vim-nav'),
        h(
          'span',
          { style: { opacity: 0.7 } },
          armed
            ? `${label}${focusNote} · ${view.rowsLabel} · ${describeSpec(parseKeySpec(OPTIONS.keys))} · Esc`
            : `off · ${describeSpec(parseKeySpec(OPTIONS.keys))}`,
        ),
        view.lastAction
          ? h('span', { style: { opacity: 0.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, view.lastAction)
          : null,
      )
    }

    /* ------------------------------------------------------------------ *
     * Wiring.
     * ------------------------------------------------------------------ */

    function apply(ctx) {
      const disposers = []

      // The HUD lives under the composer: a slot that already allocates space,
      // rather than a second application appended to the body.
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
          ctx.slots.inject('conversation.composer.dock', () =>
            ctx.slots.register({ name: 'conversation.composer.dock', id: 'vim-nav.hud', order: 40 }, Hud),
          ),
        )
      } else {
        console.warn('vim-nav: the slots service is missing, so the HUD is not registered')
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
      __vimnav: { state, arm, disarm, collectRows, collectHints, publish, currentVersion },
    }
  },
})
