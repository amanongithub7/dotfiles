/**
 * Headless smoke test for the vim-nav browser half.
 *
 * It does not pretend to be a browser. It builds just enough of one — a window
 * with an event bus, a document with a body, a handful of elements, and a
 * React whose createElement returns the element tree instead of rendering it —
 * then drives the key handler directly and checks that the layer does what the
 * README claims.
 *
 *   node client-smoke.mjs
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, 'client.js'), 'utf8')

/* ---------------------------------------------------------------- *
 * A very small DOM.
 * ---------------------------------------------------------------- */

let nextId = 0

/**
 * A NodeList, as far as the layer can tell: array-like rather than an array, with
 * `item` and a length. A real `childNodes` is live and indexable and is NOT an
 * Array, and a fake that hands back a plain array is friendlier than the browser
 * in the one way that matters here.
 */
function nodeListOf(list) {
  const view = { length: list.length, item: (at) => (at >= 0 && at < list.length ? list[at] : null) }
  for (let at = 0; at < list.length; at += 1) view[at] = list[at]
  return view
}

class FakeElement {
  constructor(tag, attributes = {}) {
    this.tagName = tag.toUpperCase()
    this.attributes = { ...attributes }
    this.children = []
    // A real node is reachable both ways, and `childNodes` is the one the layer
    // walks when it reads the composer's draft. It is a live `NodeList` there and
    // was a plain array here, which is how an empty-draft read stayed green for a
    // round: the fake handed the layer a collection that answered `Array.isArray`
    // the way no browser does.
    Object.defineProperty(this, 'childNodes', {
      get: () => nodeListOf(this.children),
      set: (value) => {
        this.children = value
      },
    })
    this.parentElement = null
    this.ownerDocument = null
    this.isConnected = true
    this.isContentEditable = false
    this.listeners = new Map()
    this.textContent = ''
    this.scrollTop = 0
    this.scrollLeft = 0
    this.scrollHeight = 1000
    this.clientHeight = 500
    this.scrollCalls = []
    this.id = ++nextId
    this.dispatched = []
    // Inline styles are how the layer hides the caret in normal mode, so the fake
    // keeps what was written and what it overwrote.
    this.style = (() => {
      const values = new Map()
      const store = {
        setProperty: (name, value) => values.set(name, value),
        removeProperty: (name) => values.delete(name),
        getPropertyValue: (name) => (values.has(name) ? values.get(name) : ''),
        get values() {
          return values
        },
      }
      // A real style object is one store whether the layer writes
      // `style.display = 'none'` or `style.setProperty('display', ...)`, so the
      // fake sends both through the same map instead of only the second one.
      return new Proxy(store, {
        set: (target, property, value) => {
          if (typeof property === 'string' && property in target === false) values.set(property, String(value))
          else target[property] = value
          return true
        },
        get: (target, property) => {
          if (typeof property === 'string' && property in target) return target[property]
          return values.has(property) ? values.get(property) : ''
        },
      })
    })()
  }
  getAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null
  }
  setAttribute(name, value) {
    this.attributes[name] = value
  }
  removeAttribute(name) {
    delete this.attributes[name]
  }
  hasAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, name)
  }
  appendChild(child) {
    // A real appendChild moves the node: it leaves its previous parent's child list
    // rather than appearing in two of them at once, which is what the fixtures rely
    // on when a row is handed from one column to another.
    if (child.parentElement !== null && child.parentElement !== this) {
      const list = child.parentElement.children
      const at = list.indexOf(child)
      if (at >= 0) list.splice(at, 1)
    }
    child.parentElement = this
    // A parent without a document must not erase the one the child was built
    // with: `add()` gives every fixture the real document, and blur needs it.
    if (this.ownerDocument !== null && this.ownerDocument !== undefined) {
      child.ownerDocument = this.ownerDocument
    }
    this.children.push(child)
    return child
  }
  contains(other) {
    let node = other
    while (node) {
      if (node === this) return true
      node = node.parentElement
    }
    return false
  }
  /** Real `closest` takes a selector list, and the layer matches columns by list. */
  closest(selector) {
    const parts = selector.split(',').map((part) => part.trim())
    let node = this
    while (node) {
      if (matches(node, parts)) return node
      node = node.parentElement
    }
    return null
  }
  getBoundingClientRect() {
    return { width: 120, height: 32, top: 0, left: 0, right: 120, bottom: 32 }
  }
  focus() {
    this.focused = true
    // A real focus moves the document's active element, and the layer reads that
    // to decide whether a field it focused actually has the caret.
    if (this.ownerDocument) this.ownerDocument.activeElement = this
  }
  blur() {
    this.focused = false
    // A real blur moves focus, and the layer reads the live focus to decide
    // whether the field it released stayed released.
    if (this.ownerDocument && this.ownerDocument.activeElement === this) {
      this.ownerDocument.activeElement = this.ownerDocument.body
    }
  }
  scrollIntoView() {
    this.scrolledIntoView = true
  }
  scrollTo(options) {
    this.scrollCalls.push(['to', options])
    if (options && options.top !== undefined) this.scrollTop = options.top
  }
  scrollBy(options) {
    this.scrollCalls.push(['by', options])
    if (options.top !== undefined) this.scrollTop += options.top
    // A real scroller cannot go past its own edge, and the layer's sideways message
    // depends on that: clamped here so the fake behaves like the browser.
    if (options.left !== undefined) this.scrollLeft = Math.max(0, this.scrollLeft + options.left)
  }
  dispatchEvent(event) {
    this.dispatched.push(event.type)
    event.target = this
    if (typeof this.onEvent === 'function') this.onEvent(event)
    return true
  }
  addEventListener() {}
  removeEventListener() {}
  /** Every descendant, plus itself, matching a comma-separated selector list. */
  querySelectorAll(selector) {
    const parts = selector.split(',').map((part) => part.trim())
    const out = []
    const visit = (node) => {
      for (const child of node.children) {
        if (matches(child, parts)) out.push(child)
        visit(child)
      }
    }
    visit(this)
    return out
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null
  }
}

function matches(element, parts) {
  for (const part of parts) {
    if (part === 'button' && element.tagName === 'BUTTON') return true
    if (part === 'a[href]' && element.tagName === 'A' && element.hasAttribute('href')) return true
    if (part === 'li[class]' && element.tagName === 'LI' && element.hasAttribute('class')) return true
    if (part === 'summary' && element.tagName === 'SUMMARY') return true
    // Every attribute selector a browser understands, understood here too:
    // `[attr]` asks whether the attribute is there and `[attr="value"]` whether it
    // holds exactly that. Teaching these one at a time is what left the sidebar
    // fixture invisible to a lookup, and what made `[data-vimnav-current]`
    // unfindable in the very test that checks the row cursor, so the generic form
    // replaces the list that used to live here.
    const attributeMatch = /^\[([A-Za-z0-9_:.-]+)(?:="([^"]*)")?\]$/.exec(part)
    if (attributeMatch !== null) {
      const value = element.getAttribute(attributeMatch[1])
      if (value !== null && value !== undefined) {
        if (attributeMatch[2] === undefined || value === attributeMatch[2]) return true
      }
      continue
    }
  }
  return false
}

/* ---------------------------------------------------------------- *
 * Text, ranges and the selection, because the composer is a real
 * contenteditable in the app and its cursor travels through them.
 * ---------------------------------------------------------------- */

/** A text node. It is an element too, so every existing tree walk still works. */
class FakeText extends FakeElement {
  constructor(data) {
    super('#text')
    this.nodeType = 3
    this.data = data
  }
}

/** The first text node inside a node, or the node itself when it is text. */
function firstText(node) {
  if (node === null || node === undefined) return null
  if (node.nodeType === 3) return node
  for (const child of node.children || []) {
    const found = firstText(child)
    if (found !== null) return found
  }
  return null
}

/** The last text node inside a node, or the node itself when it is text. */
function lastText(node) {
  if (node === null || node === undefined) return null
  if (node.nodeType === 3) return node
  const children = node.children || []
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const found = lastText(children[index])
    if (found !== null) return found
  }
  return null
}

/**
 * Turn a range end into a character position. An element offset addresses a
 * child, so the character at that point is the end of the text just before it,
 * or the start of the text just after it. That is how a caret at the end of the
 * editor, or at the break between two paragraphs, becomes a real position.
 */
function textPointAt(container, offset) {
  if (container === null || container === undefined) return null
  if (container.nodeType === 3) return { node: container, offset }
  const children = Array.isArray(container.children) ? container.children : []
  for (let index = Math.min(offset, children.length) - 1; index >= 0; index -= 1) {
    const found = lastText(children[index])
    if (found !== null) return { node: found, offset: found.data.length }
  }
  for (let index = Math.max(0, offset); index < children.length; index += 1) {
    const found = firstText(children[index])
    if (found !== null) return { node: found, offset: 0 }
  }
  return null
}

/** A collapsed range is how the layer reads and writes a caret. */
class FakeRange {
  constructor() {
    this.startContainer = null
    this.startOffset = 0
    this.endContainer = null
    this.endOffset = 0
  }
  setStart(node, offset) {
    this.startContainer = node
    this.startOffset = offset
    return this
  }
  setEnd(node, offset) {
    this.endContainer = node
    this.endOffset = offset
    return this
  }
  collapse() {
    this.endContainer = this.startContainer
    this.endOffset = this.startOffset
  }
  /**
   * A caret box: the bar is drawn from this, not from the whole field. A range
   * that spans characters measures them, which is what makes a block cursor a
   * different box from a caret.
   */
  getBoundingClientRect() {
    const span = this.startContainer === this.endContainer && Number.isFinite(this.endOffset - this.startOffset)
      ? this.endOffset - this.startOffset
      : 0
    // A collapsed range has no glyph in it, so a real browser measures it as a
    // zero-width box: that is what tells a block cursor from a caret here.
    const width = span > 0 ? span * 8 : 0
    return { width, height: 18, top: 40, left: 10 + this.startOffset, right: 10 + this.startOffset + width, bottom: 58 }
  }
  toString() {
    return ''
  }
}

class FakeSelection {
  constructor() {
    this.ranges = []
  }
  get rangeCount() {
    return this.ranges.length
  }
  getRangeAt(index) {
    return this.ranges[index]
  }
  removeAllRanges() {
    this.ranges = []
  }
  addRange(range) {
    this.ranges = [range]
  }
}

const selection = new FakeSelection()
/** Every edit the layer asked the editor to perform. */
const execCommands = []

const body = new FakeElement('body')
const documentElement = new FakeElement('html')
/** Style elements the layer inserts, so the cursor rule can be asserted. */
const styleNodes = []
const document = {
  body,
  documentElement,
  scrollingElement: documentElement,
  createElement: (tag) => {
    const element = new FakeElement(tag)
    element.ownerDocument = document
    if (tag === 'style') styleNodes.push(element)
    return element
  },
  querySelector: (selector) => body.querySelector(selector),
  querySelectorAll: (selector) => body.querySelectorAll(selector),
  createRange: () => new FakeRange(),
  /**
   * The editor's own edit path. The layer never writes text itself; it selects and
   * asks the editor, which is the only way an edit survives a reconciling render.
   */
  execCommand: (name, _showUI, value) => {
    execCommands.push(name)
    // History belongs to the editor, and the layer only asks for a step of it.
    if (name === 'undo' || name === 'redo') return true
    const range = selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    if (range === null) return false
    const head = textPointAt(range.startContainer, range.startOffset)
    const tail = textPointAt(range.endContainer, range.endOffset)
    if (head === null || tail === null) return false
    const text = typeof value === 'string' ? value : ''
    const one = head.node === tail.node
    const from = one ? Math.min(head.offset, tail.offset) : head.offset
    const to = one ? Math.max(head.offset, tail.offset) : tail.offset
    if (one === true) {
      const data = head.node.data
      if (name === 'delete') {
        if (to <= from) return false
        head.node.data = `${data.slice(0, from)}${data.slice(to)}`
      } else if (name === 'insertParagraph') {
        head.node.data = `${data.slice(0, from)}\n${data.slice(to)}`
      } else if (name === 'insertText') {
        head.node.data = `${data.slice(0, from)}${text}${data.slice(to)}`
      } else {
        return false
      }
      selection.removeAllRanges()
      return true
    }
    // A range that crosses blocks: the ends are trimmed and the block structure
    // itself carries the newlines, so the flattening reads the result.
    if (name === 'delete') head.node.data = head.node.data.slice(0, from)
    else if (name === 'insertText') head.node.data = `${head.node.data.slice(0, from)}${text}`
    else if (name === 'insertParagraph') head.node.data = `${head.node.data.slice(0, from)}\n`
    else return false
    tail.node.data = tail.node.data.slice(to)
    selection.removeAllRanges()
    return true
  },
  // The layer listens for `focusin` on the document to notice a click into a
  // field, so the fake has to keep the listener and be able to fire it.
  listeners: new Map(),
  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, [])
    this.listeners.get(type).push(listener)
  },
  removeEventListener(type, listener) {
    const list = this.listeners.get(type) || []
    const index = list.indexOf(listener)
    if (index >= 0) list.splice(index, 1)
  },
}

/** Fire a document-level event the way the browser does, with `target` set. */
function fireDocument(type, target) {
  const event = { type, target, defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
  for (const listener of document.listeners.get(type) || []) listener(event)
  return event
}

// Real enough for the layer: a sidebar tree, a transcript, a composer field.
function add(tag, attributes, text = '') {
  const element = new FakeElement(tag, attributes)
  element.ownerDocument = document
  element.textContent = text
  body.appendChild(element)
  return element
}

const sidebar = add('div', { 'data-vimnav-sidebar': '' })
const rowA = new FakeElement('div', { role: 'treeitem', 'data-row-key': 'session:a' })
rowA.textContent = 'session alpha'
// The shape the app actually ships for a session: the row itself does not fold,
// but the "..." button inside its action strip carries aria-expanded, because
// the context-menu trigger reports its own open state there.
const menuButton = new FakeElement('button', {
  'data-context-menu-trigger': '',
  'aria-haspopup': 'menu',
  'aria-expanded': 'false',
})
menuButton.textContent = '...'
rowA.appendChild(menuButton)
sidebar.appendChild(rowA)
// `aria-selected` is what the app writes on the row of the session it has open,
// so this row is the one the layer is expected to start on.
const rowB = new FakeElement('div', { role: 'treeitem', 'data-row-key': 'session:b', 'aria-selected': 'true' })
rowB.textContent = 'session beta'
sidebar.appendChild(rowB)
// The shape the app actually ships: a workspace is a treeitem whose own click
// handler toggles it, and `aria-expanded` is the flag that says so.
const rowWorkspace = new FakeElement('div', {
  role: 'treeitem',
  'data-row-key': 'workspace:w1',
  'aria-expanded': 'true',
})
rowWorkspace.textContent = 'workspace climate runs'
sidebar.appendChild(rowWorkspace)
// The app's own conversation marker rides the same element, because `sessionOpen()`
// and the window list both read it: without it the fake frame has no session window
// for Ctrl-h and Ctrl-l to step into.
const transcript = add('main', { 'data-vimnav-transcript': '', 'data-conversation-scroll': '' })
transcript.scrollHeight = 2000
transcript.clientHeight = 400
const button = add('button', { 'aria-label': 'send' }, 'Send')
// The app's composer is a Lexical contenteditable, so the fake is one too: a
// paragraph holding a text node, which is where the layer reads its draft from.
const composer = add('div', { 'data-composer-input': '', role: 'textbox', 'aria-multiline': 'true' })
composer.isContentEditable = true
const clickLog = []
button.onEvent = (event) => clickLog.push(event.type)
/** Every key event the layer dispatched into the editor, to send a draft. */
composer.sentKeys = []
composer.dispatchEvent = (event) => {
  composer.dispatched.push(event.type)
  composer.sentKeys.push(event)
  // A real dispatch on a contenteditable bubbles up to the window, where the
  // layer's own capture listener sees it again: the fake does the same, so the
  // guard that keeps a synthetic Enter from being read back is tested rather
  // than assumed.
  const listeners = windowListeners.get('keydown') || []
  for (const listener of listeners) listener(event)
  return true
}

/** The first line's text node, so a test can read what the draft became. */
let draftText = new FakeText('')

/** Set the draft the way a render would, one paragraph per line. */
function setDraft(value) {
  const paragraphs = String(value)
    .split('\n')
    .map((line) => {
      const paragraph = new FakeElement('p')
      paragraph.ownerDocument = document
      const text = new FakeText(line)
      text.ownerDocument = document
      paragraph.children = [text]
      text.parentElement = paragraph
      paragraph.parentElement = composer
      return paragraph
    })
  composer.children = paragraphs
  draftText = paragraphs[0].children[0]
  return paragraphs
}
setDraft('')

/** Put the fake selection on a draft index, the way a render would. */
function placeDraftCaret(index) {
  const paragraphs = composer.children || []
  let at = index
  for (const paragraph of paragraphs) {
    const text = paragraph.children[0]
    const length = text !== undefined && typeof text.data === 'string' ? text.data.length : 0
    if (at <= length) {
      const range = new FakeRange()
      range.setStart(text, at)
      range.collapse()
      selection.removeAllRanges()
      selection.addRange(range)
      return
    }
    at -= length + 1
  }
}

/* ---------------------------------------------------------------- *
 * The session's input machine, which the composer dock hands over.
 *
 * The app's composer is Lexical's, and two of its properties decide how the
 * layer has to edit it: a DOM range set by hand never moves Lexical's own
 * selection, because the next reconciliation puts the caret back, and an
 * `execCommand` change never enters its state. The machine is the contract —
 * `captureInsertion` reports the caret in the draft's own coordinates and
 * `insertText` applies a change over one — so the fake keeps that shape and
 * mirrors every accepted edit back into the DOM the way a render would.
 * ---------------------------------------------------------------- */

let machineArmed = false
let machineText = ''
let machineCaret = 0
let machineRev = 1
let machineRefuses = false
const machineCalls = []
const composerActions = {
  captureInsertion() {
    if (machineArmed !== true) return undefined
    return { start: machineCaret, end: machineCaret, draftRev: machineRev }
  },
  insertText(text, span) {
    machineCalls.push({
      text,
      start: span === null || span === undefined ? null : span.start,
      end: span === null || span === undefined ? null : span.end,
      rev: span === null || span === undefined ? null : span.draftRev,
    })
    if (machineArmed !== true) return false
    if (machineRefuses === true) return false
    if (span === null || span === undefined || span.draftRev !== machineRev) return false
    machineText = `${machineText.slice(0, span.start)}${text}${machineText.slice(span.end)}`
    machineCaret = span.start + text.length
    machineRev += 1
    setDraft(machineText)
    placeDraftCaret(machineCaret)
    return true
  },
}

/* ---------------------------------------------------------------- *
 * A very small React, plus the window and the event bus.
 * ---------------------------------------------------------------- */

const rendered = []

const React = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children }
  },
  useReducer(_reducer, initial) {
    return [initial, () => {}]
  },
  useEffect() {},
  useMemo(fn) {
    return fn()
  },
  useCallback(fn) {
    return fn
  },
  useRef(value) {
    return { current: value }
  },
  useState(initial) {
    return [initial, () => {}]
  },
  Fragment: 'Fragment',
}

const windowListeners = new Map()

const window = {
  __ModuleLoader__: {
    load(entry) {
      window.loadedEntry = entry
    },
  },
  addEventListener(type, listener) {
    const list = windowListeners.get(type) || []
    list.push(listener)
    windowListeners.set(type, list)
  },
  removeEventListener(type, listener) {
    const list = windowListeners.get(type) || []
    windowListeners.set(
      type,
      list.filter((entry) => entry !== listener),
    )
  },
  getComputedStyle: () => ({
    visibility: 'visible',
    display: 'block',
    opacity: '1',
    pointerEvents: 'auto',
    overflowY: 'scroll',
  }),
  getSelection: () => selection,
  setTimeout,
  clearTimeout,
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  localStorage: {
    store: new Map(),
    getItem(key) {
      return this.store.has(key) ? this.store.get(key) : null
    },
    setItem(key, value) {
      this.store.set(key, String(value))
    },
    removeItem(key) {
      this.store.delete(key)
    },
  },
}

globalThis.window = window
globalThis.document = document
globalThis.MouseEvent = class MouseEvent {
  constructor(type, init) {
    this.type = type
    Object.assign(this, init)
  }
}
/** A key event the layer can dispatch itself, which is how it sends a draft. */
globalThis.KeyboardEvent = class KeyboardEvent {
  constructor(type, init = {}) {
    this.type = type
    this.key = init.key ?? ''
    this.code = init.code ?? ''
    this.keyCode = init.keyCode ?? 0
    this.which = init.which ?? 0
    this.bubbles = init.bubbles === true
    this.cancelable = init.cancelable === true
    this.ctrlKey = false
    this.altKey = false
    this.shiftKey = false
    this.metaKey = false
    this.repeat = false
    this.defaultPrevented = false
    this.target = null
  }
  preventDefault() {
    this.defaultPrevented = true
  }
  stopImmediatePropagation() {}
}
/** Every observer the layer opens, so a mutation can be replayed without a render. */
const observers = []
globalThis.MutationObserver = class MutationObserver {
  constructor(callback) {
    this.callback = callback
    observers.push(this)
  }
  observe() {}
  disconnect() {}
}
globalThis.Node = FakeElement
globalThis.Element = FakeElement

/** Walk the element tree React produced and collect the component nodes. */
function collectComponents(node, out) {
  if (node === null || node === undefined || typeof node === 'string') return out
  if (Array.isArray(node)) {
    for (const child of node) collectComponents(child, out)
    return out
  }
  if (typeof node.type === 'function') out.push(node)
  if (Array.isArray(node.children)) for (const child of node.children) collectComponents(child, out)
  return out
}

function fireKey(event) {
  const listeners = windowListeners.get('keydown') || []
  let prevented = false
  let stopped = false
  const full = {
    preventDefault: () => {
      prevented = true
      event.defaultPrevented = true
    },
    stopImmediatePropagation: () => {
      stopped = true
    },
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    target: body,
    ...event,
  }
  for (const listener of listeners) listener(full)
  return { prevented, stopped }
}

/* ---------------------------------------------------------------- *
 * Run the module and drive it.
 * ---------------------------------------------------------------- */

const evaluated = new Function('window', 'document', 'React', source)
const captured = {}
window.__ModuleLoader__ = { load: (entry) => Object.assign(captured, entry) }
evaluated(window, document, React)

assert.equal(captured.id, '@aman/dsh-vim-nav', 'the module id must match the bundle name')
assert.equal(typeof captured.factory, 'function', 'the module must export a factory')

const registered = []

/* The services the leap writes through. The leap calls the same services the
 * app's own row menu calls, so the arguments recorded here are the assertion
 * surface: no menu is clicked anywhere in this file. */
const calls = {
  deleted: [],
  archived: [],
  unarchived: [],
  renamedWorkspace: [],
  renamedSession: [],
  started: [],
  opened: [],
  // `sessions.open`, the mirrored fallback; `uiWorkspace.openSession` has its own
  // list above, so a test can tell which face the leap reached for.
  openedHere: [],
}
/* The session's input machine, which is where a send is a published fact rather
 * than a guess: `phase` leaves `plain` the moment a submission is claimed. The
 * fake keeps its listeners so a test can drive a phase change and read back what
 * the layer did about it. */
const inputMachine = {
  phase: 'plain',
  listeners: [],
  getSnapshot: () => ({ phase: inputMachine.phase, draft: '' }),
  subscribe(listener) {
    inputMachine.listeners.push(listener)
    return () => {
      const at = inputMachine.listeners.indexOf(listener)
      if (at !== -1) inputMachine.listeners.splice(at, 1)
    }
  },
  setPhase(phase) {
    inputMachine.phase = phase
    for (const listener of inputMachine.listeners.slice()) listener()
  },
  reset() {
    inputMachine.phase = 'plain'
    inputMachine.listeners.length = 0
  },
}
const serviceData = {
  items: [
    { workspaceId: 'w1', title: 'workspace climate runs' },
    { workspaceId: 'w2', title: 'other' },
  ],
  archivedSessionIds: [],
  deny: [],
  refuseArchive: false,
}
const services = {
  // The conversation service is how the layer reads a send: the session's input
  // machine publishes its phase, and the id-addressed shell is the route the app
  // documents for a binding the provide channel has already made.
  conversation: {
    input: {
      shell: (id) => ({ id, state: inputMachine }),
    },
  },
  workspaces: {
    list: {
      getSnapshot: () => ({
        items: serviceData.items,
        archivedSessionIds: serviceData.archivedSessionIds,
      }),
    },
    delete: async (id) => {
      calls.deleted.push(id)
    },
    rename: async (id, title) => {
      calls.renamedWorkspace.push({ id, title })
      return { workspaceId: id, title }
    },
    // The fallback path: the leap prefers uiWorkspace, so this must stay unused.
    archiveSession: async (id, options) => {
      calls.archived.push({ id, options, via: 'workspaces' })
    },
  },
  uiWorkspace: {
    // The app's own New Session button goes through this face, so `i` in the
    // sidebar records the call the button would have made.
    startSession: (workspaceId, options) => {
      calls.started.push({ workspaceId, options })
      return 'session:new'
    },
    openSession: (target) => {
      calls.opened.push(target)
    },
    archiveSession: async (id, options) => {
      calls.archived.push({ id, options, via: 'uiWorkspace' })
      if (serviceData.refuseArchive === true && options === undefined) {
        const error = new Error('the session still has running work')
        error.name = 'WorkspaceArchiveError'
        error.rpcError = {
          code: 'workspace/session-active',
          details: { activity: [{ kind: 'turn', items: [{ id: 't1', label: 'a turn' }] }] },
        }
        throw error
      }
    },
    unarchiveSession: async (id) => {
      calls.unarchived.push(id)
    },
  },
  sessions: {
    // The app's session list, which is the one feed that knows about a session
    // whose row is folded away: `z` has no row anywhere in this fake frame, and
    // `s` is a subagent child, which is the other shape the list publishes.
    list: {
      getSnapshot: () => ({
        byId: {
          a: { id: 'a', displayTitle: 'session alpha', running: true },
          b: { id: 'b', displayTitle: 'session beta' },
          z: { id: 'z', displayTitle: 'zenith budget review' },
          s: { id: 's', displayTitle: 'subagent child', origin: 'subagent' },
        },
      }),
    },
    open: (id) => {
      calls.openedHere.push(id)
    },
    // The app renames a session through its own reference, so the fake takes the
    // same three arguments and calls the operation it was handed.
    using: async (id, options, operation) =>
      operation({
        binding: {
          session: {
            rename: async (title) => {
              calls.renamedSession.push({ id, title })
              return { ok: true }
            },
          },
        },
      }),
  },
  remoteAccess: {
    source: (target, id, endpoint) => ({
      getSnapshot: () => !serviceData.deny.includes(`${target}:${id}:${endpoint}`),
    }),
  },
}
let injectKey = ''
const context = {
  logger: { info() {}, warn() {}, error() {} },
  effect(fn) {
    const dispose = fn()
    return () => dispose && dispose()
  },
  slots: {
    inject(key, callback) {
      injectKey = key
      const dispose = callback()
      injectKey = ''
      return () => dispose && dispose()
    },
    register(options, component) {
      registered.push({ slot: injectKey, options, component })
      return () => {}
    },
  },
  get(name) {
    return services[name]
  },
  shortcuts: {
    register(command) {
      registered.push({ command })
      return () => {}
    },
  },
}

const plugin = captured.factory((name) => {
  if (name === 'react') return React
  throw new Error(`the client half required an unexpected module: ${name}`)
})

// A mark and a visit are stored across a reload, so the seam is exercised here:
// the store is seeded before the plugin applies and read back by it.
window.localStorage.setItem(
  'vim-nav.leap',
  JSON.stringify({
    marks: [{ letter: 'z', key: 'session:a', label: 'session alpha', kind: 'session' }],
    history: [{ key: 'session:beta', label: 'session beta', kind: 'session', at: 1 }],
  }),
)

assert.deepEqual(plugin.inject, ['slots'], 'the declared injection list')

plugin.apply(context)

assert.equal(registered.length, 6, 'five slot registrations and one optional command')
const hud = registered.find((entry) => entry.options && entry.options.id === 'vim-nav.hud')
const hints = registered.find((entry) => entry.options && entry.options.id === 'vim-nav.hints')
const help = registered.find((entry) => entry.options && entry.options.id === 'vim-nav.help')
const leap = registered.find((entry) => entry.options && entry.options.id === 'vim-nav.leap')
const badge = registered.find((entry) => entry.options && entry.options.id === 'vim-nav.mode')
assert.ok(hud, 'the HUD registers')
assert.ok(hints, 'the hint layer registers')
assert.ok(help, 'the help panel registers')
assert.ok(leap, 'the leap registers')
assert.ok(badge, 'the mode badge registers')
// The badge goes in the row the app already draws under the composer, where the
// token and cost readouts are, so the mode sits beside them.
assert.equal(badge.slot, 'conversation.composer.dock', 'the badge rides the composer dock')
assert.equal(badge.options.order, 3, 'between the usage and cost readouts the app puts there')
// The pill sits in the window overlay, not in the composer dock: the dock
// is a one-row strip, and a wrapped legend there pushed the composer around.
assert.equal(hud.slot, 'shell.overlay')
assert.equal(hints.slot, 'shell.overlay')
assert.equal(leap.slot, 'shell.overlay')
assert.ok(registered.some((entry) => entry.command), 'the optional toggle command is attempted')

// The cursor box is a document rule rather than an inline style, so it has to
// actually land in the document: the j/k cursor is otherwise invisible.
assert.equal(styleNodes.length, 1, 'the layer inserts one style element')
assert.equal(styleNodes[0].parentElement, body, 'and puts it in the document')
assert.match(styleNodes[0].textContent, /\[data-vimnav-current\]/, 'carrying the cursor rule')

const { state, startLayer, suspend, collectRows, collectHints, leapMatches, leapSelected, leapSelect } =
  plugin.__vimnav

// The layer runs the window from the moment it loads, in normal mode. There is no
// chord to enter it, because a mode you arm and disarm around every action is a
// mode you fight; the keys are the layer's until it is told otherwise.
assert.equal(state.mode, 'normal', 'the layer starts in normal mode')
assert.equal(state.suspended, false, 'and it is not suspended')
// The frame is showing a conversation and nothing holds the focus, so the keys start
// on the session rather than in the list: j/k scroll what the user is reading, and
// Ctrl-h is the way into the tree.
assert.equal(state.region, 'session', 'with the keys on the conversation the frame is showing')
transcript.scrollCalls.length = 0
let result = fireKey({ key: 'j', code: 'KeyJ' })
assert.equal(result.prevented, true, 'a bare j belongs to the layer from the start')
assert.ok(transcript.scrollCalls.length > 0, 'and scrolls the conversation the keys are on')
result = fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(result.prevented, true, 'Ctrl-h is consumed')
assert.equal(state.region, 'left', 'and moves the keys into the tree')

// Rows are found, and j/k move the cursor over them. The cursor is parked on the row
// the app marks as the open session, so it is where the user is rather than at the
// top of the list, and the first j advances from there.
assert.equal(collectRows().length, 3, 'the sidebar rows are visible to the cursor')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'the cursor starts on the open session')
result = fireKey({ key: 'j', code: 'KeyJ' })
assert.ok(rowWorkspace.hasAttribute('data-vimnav-current'), 'j moves the cursor to the next row')
fireKey({ key: 'k', code: 'KeyK' })
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'k moves it back up')
fireKey({ key: 'k', code: 'KeyK' })
assert.ok(rowA.hasAttribute('data-vimnav-current'), 'and a second k reaches the row above')

// The entry chord is the panic switch now: one press hands the application every
// mapped key, one press takes them back. It is the only way the layer is ever off.
result = fireKey({ key: ' ', code: 'Space', ctrlKey: true })
assert.equal(result.prevented, true, 'the chord is consumed going out')
assert.equal(state.suspended, true, 'and suspends the layer')
assert.equal(rowA.hasAttribute('data-vimnav-current'), false, 'which lets the cursor box go')
result = fireKey({ key: 'j', code: 'KeyJ' })
assert.equal(result.prevented, false, 'a suspended layer maps nothing')
assert.equal(state.mode, 'normal', 'while the mode it returns to stays normal')
result = fireKey({ key: ' ', code: 'Space', ctrlKey: true })
assert.equal(result.prevented, true, 'the chord is consumed coming back')
assert.equal(state.suspended, false, 'and the layer resumes')
assert.equal(state.mode, 'normal', 'in normal mode')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'with the cursor back on the open session')
fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(state.region, 'left', 'and Ctrl-h puts the keys back in the tree')
fireKey({ key: 'j', code: 'KeyJ' })
assert.ok(rowWorkspace.hasAttribute('data-vimnav-current'), 'where the next j walks again')
fireKey({ key: 'k', code: 'KeyK' })
fireKey({ key: 'k', code: 'KeyK' })
assert.ok(rowA.hasAttribute('data-vimnav-current'), 'k walks back up to the session row above')

// Enter opens whatever the cursor is on, and the layer stays: a layer that turned
// itself off on the key that opened a row would have to be entered again for the
// next one, which is the thing this mode exists to avoid. What changes instead is
// the region, because a session that has opened puts a conversation on the screen
// and the keys follow the user there. The point of the menu button here is that it
// must not be clicked: it is inside the row and it carries
// aria-expanded="false", and reading that as "this row folds" opened the session's
// settings menu instead.
rowA.onEvent = null
fireKey({ key: 'Enter', code: 'Enter' })
assert.ok(rowA.dispatched.includes('click'), 'Enter clicks the row under the cursor')
assert.deepEqual(menuButton.dispatched, [], 'and never the context-menu button inside it')
assert.equal(state.suspended, false, 'the layer is still there after the row opens')
assert.equal(state.mode, 'normal', 'in normal mode')
assert.equal(state.region, 'session', 'and the keys have followed the session onto the screen')
assert.ok(rowA.hasAttribute('data-vimnav-current'), 'with the cursor still on the row it opened')

// f opens hint mode, and a label clicks its target. The layer stays in normal mode
// behind it, so the next row is one keystroke away rather than a chord away.
fireKey({ key: 'f', code: 'KeyF' })
assert.equal(state.mode, 'hint', 'f opens hint mode')
const hintCount = state.hints.length
assert.ok(hintCount >= 3, `hints are collected (got ${hintCount})`)
const wanted = state.hints.find((hint) => hint.element === button)
assert.ok(wanted, 'the send button gets a label')
for (const character of wanted.label) fireKey({ key: character, code: `Key${character.toUpperCase()}` })
assert.equal(state.mode, 'normal', 'picking a label leaves hint mode')
assert.equal(state.suspended, false, 'and the layer is still in place')
assert.ok(clickLog.includes('click'), 'the label clicked its target')
assert.equal(clickLog.filter((type) => type === 'click').length, 1, 'and clicked it once')

// Normal mode keeps the composer focused and the caret hidden: the box holds the
// focus because that is what the mode stands in front of, the caret is hidden so
// nothing looks like a place to type, j/k navigate, and `f` opens hint mode from
// here too, since a label letter can no longer land in the field.
document.activeElement = composer
startLayer()
assert.equal(state.mode, 'normal', 'starting with the composer focused stays in normal mode')
assert.equal(
  composer.getAttribute('data-vimnav-caret'),
  'hidden',
  'and hides the caret rather than blurring the box',
)
result = fireKey({ key: 'j', code: 'KeyJ', target: composer })
assert.equal(result.prevented, true, 'a normal-mode j navigates instead of typing into the field')
result = fireKey({ key: 'x', code: 'KeyX', target: composer })
assert.equal(result.prevented, true, 'and an unmapped letter is not typed into it either')
fireKey({ key: 'f', code: 'KeyF', target: composer })
assert.equal(state.mode, 'hint', 'f opens hint mode from the composer in normal mode')
result = fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(result.prevented, true, 'and Esc is consumed to back out of it')
assert.equal(state.mode, 'normal', 'leaving normal mode')
result = fireKey({ key: ' ', code: 'Space', target: composer })
assert.equal(result.prevented, true, 'Space is the leap, not a space typed into the field')
assert.equal(state.mode, 'leap', 'because the pill advertises Space in every state')
fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(state.mode, 'normal', 'and one Esc backs out of the leap')
assert.equal(state.suspended, false, 'with the layer still in place')
document.activeElement = body

// Esc in normal mode belongs to the application. The model picker, the stat
// dialog, the context menu and the schedule menus all close on their own Esc, and
// a layer that swallowed it would be a trap now that it is always on.
fireKey({ key: 'f', code: 'KeyF' })
assert.equal(state.mode, 'hint', 'f reopens hint mode')
result = fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(result.prevented, true, 'the first Esc leaves hint mode')
assert.equal(state.mode, 'normal', 'and lands in normal mode')
result = fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(result.prevented, false, 'a second Esc goes through to the application')
assert.equal(state.suspended, false, 'which leaves the layer in place')
assert.equal(state.mode, 'normal', 'still in normal mode')

// The transcript keys scroll the scroller they found. Ctrl-k is how the focus
// gets there now that the input box owns the keys whenever it is focused.
startLayer()
fireKey({ key: 'k', code: 'KeyK', ctrlKey: true })
assert.equal(state.focus, 'transcript', 'Ctrl-k moves the focus to the messages')
transcript.scrollCalls.length = 0
fireKey({ key: 'G', code: 'KeyG' })
assert.ok(transcript.scrollCalls.length > 0, 'G scrolls the transcript')
fireKey({ key: 'g', code: 'KeyG' })
fireKey({ key: 'g', code: 'KeyG' })
assert.ok(
  transcript.scrollCalls.some(([, options]) => options && options.top === 0),
  'g g scrolls back to the top',
)

// --- A workspace folds in place instead of ending the layer ---------------
document.activeElement = body
startLayer()
fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
fireKey({ key: 'j', code: 'KeyJ' })
assert.ok(rowWorkspace.hasAttribute('data-vimnav-current'), 'j walks the cursor onto the workspace row')
rowWorkspace.dispatched.length = 0
result = fireKey({ key: 'Enter', code: 'Enter' })
assert.equal(result.prevented, true, 'Enter on a workspace is consumed')
assert.equal(state.suspended, false, 'and leaves the layer in place, because folding is not a destination')
assert.equal(state.mode, 'normal', 'the mode stays ordinary')
assert.ok(rowWorkspace.dispatched.includes('click'), 'having clicked the row, which is its own toggle')
assert.ok(rowWorkspace.hasAttribute('data-vimnav-current'), 'with the cursor still on that workspace')

// --- The leap ------------------------------------------------------------
result = fireKey({ key: ' ', code: 'Space' })
assert.equal(result.prevented, true, 'Space opens the leap while the layer is on')
assert.equal(state.mode, 'leap', 'and the mode becomes the leap')
assert.equal(state.leapTotal, 3, 'with every row in the tree in it')
assert.equal(state.leapIndex, 2, 'opening on the row the cursor already occupies')
assert.equal(leapMatches().length, 3, 'and no filter yet')

const leapTree = leap.component({ useVimNavState: () => state })
assert.equal(leapTree.props['data-vimnav-ui'], 'leap', 'the leap draws itself over the window')
rendered.push('vim-nav.leap')

fireKey({ key: 'k', code: 'KeyK' })
assert.equal(state.leapIndex, 1, 'k moves the leaping selection up')
fireKey({ key: 'j', code: 'KeyJ' })
assert.equal(state.leapIndex, 2, 'j moves it down again')
fireKey({ key: 'g', code: 'KeyG' })
assert.equal(state.leapMode, 'goto', 'g starts a filter')
for (const character of 'beta') fireKey({ key: character, code: `Key${character.toUpperCase()}` })
assert.equal(leapMatches().length, 1, 'typing a name filters to one row')
assert.equal(leapMatches()[0].element, rowB, 'and it is the right row')
fireKey({ key: 'Backspace', code: 'Backspace' })
assert.equal(state.leapQuery, 'bet', 'Backspace erases one character')
fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(state.leapQuery, '', 'the first Esc clears the filter')
assert.equal(state.leapMode, 'goto', 'and leaves the filter open for another word')
fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(state.leapMode, 'browse', 'the second Esc returns to browsing the list')
assert.equal(state.mode, 'leap', 'with the leap still open')

// Marks, including one written before this run and read back from storage.
assert.ok(
  state.leapMarks.some((mark) => mark.letter === 'z'),
  'a mark stored before the plugin applied is restored',
)
fireKey({ key: 'j', code: 'KeyJ' })
fireKey({ key: 'm', code: 'KeyM' })
assert.equal(state.leapMode, 'mark', 'm waits for a letter')
fireKey({ key: 'b', code: 'KeyB' })
assert.equal(state.leapMode, 'browse', 'the letter completes the mark')
const markB = state.leapMarks.find((mark) => mark.letter === 'b')
assert.ok(markB, 'mark b is stored')
assert.equal(markB.key, 'session:b', 'keyed by the row key the app itself wrote')
assert.match(window.localStorage.getItem('vim-nav.leap'), /"letter":"b"/, 'and written to storage')
fireKey({ key: "'", code: 'Quote' })
assert.equal(state.leapMode, 'jump', "' waits for a mark letter")
fireKey({ key: 'z', code: 'KeyZ' })
assert.equal(leapSelected().element, rowA, 'jumping to z selects the restored row')

// History: i walks back through what was opened, o forward again.
fireKey({ key: 'j', code: 'KeyJ' })
fireKey({ key: 'j', code: 'KeyJ' })
assert.equal(leapSelected().element, rowWorkspace, 'the selection has moved away')
fireKey({ key: 'i', code: 'KeyI' })
assert.equal(leapSelected().element, rowA, 'i walks back to the row opened earlier')
fireKey({ key: 'o', code: 'KeyO' })
assert.equal(state.leapHistoryIndex, 0, 'o walks forward again')

fireKey({ key: 'M', code: 'KeyM' })
assert.equal(state.leapMarks.length, 0, 'M clears every mark')
fireKey({ key: 'x', code: 'KeyX' })
assert.equal(state.mode, 'normal', 'x closes the leap')
assert.equal(state.suspended, false, 'leaving the layer in place, as Escape does')

// --- Acting on a row: delete, archive and rename -------------------------
// The leap writes through the same services the app's own row menu calls, so
// every check below reads the arguments those services were handed.
const settle = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve()
}

fireKey({ key: ' ', code: 'Space' })
assert.equal(state.mode, 'leap', 'the leap reopens for the action keys')
leapSelect(2)
assert.equal(leapSelected().element, rowWorkspace, 'parked on the workspace row')

// d asks before it deletes, and anything but y cancels.
fireKey({ key: 'd', code: 'KeyD' })
assert.equal(state.leapMode, 'confirm', 'd asks first on a workspace')
assert.equal(state.leapAction.kind, 'delete')
assert.equal(state.leapAction.id, 'w1', 'the id is the one the app wrote on the row')
assert.equal(calls.deleted.length, 0, 'nothing is deleted before the answer')
assert.match(state.lastAction, /delete workspace “workspace climate runs”\?/, 'and the question names the row')
fireKey({ key: 'n', code: 'KeyN' })
assert.equal(state.leapMode, 'browse', 'another key cancels the question')
assert.equal(state.leapAction, null, 'leaving no pending action behind')
assert.equal(calls.deleted.length, 0, 'and the delete never ran')

// Browsing has no confirm key of its own.
fireKey({ key: 'y', code: 'KeyY' })
assert.equal(calls.deleted.length, 0, 'y outside a question is not a confirmation')

fireKey({ key: 'd', code: 'KeyD' })
fireKey({ key: 'y', code: 'KeyY' })
await settle()
assert.deepEqual(calls.deleted, ['w1'], 'y deletes the workspace through the service')
assert.equal(state.leapMode, 'browse', 'and the leap stays open afterwards')
assert.equal(state.mode, 'leap', 'still on the list it just changed')

// a on a live session asks, then archives through the app's own entry point.
leapSelect(0)
assert.equal(leapSelected().element, rowA)
fireKey({ key: 'A', code: 'KeyA' })
assert.equal(state.leapMode, 'confirm', 'archiving a live session asks first')
fireKey({ key: 'y', code: 'KeyY' })
await settle()
assert.deepEqual(
  calls.archived,
  [{ id: 'a', options: undefined, via: 'uiWorkspace' }],
  'and it uses the wrapper the app itself calls',
)

// An archived session unarchives without a question, because that direction is
// the reversible one.
serviceData.archivedSessionIds.push('b')
leapSelect(1)
assert.equal(leapSelected().element, rowB)
fireKey({ key: 'A', code: 'KeyA' })
await settle()
assert.deepEqual(calls.unarchived, ['b'], 'a unarchives a session that already is archived')
assert.equal(state.leapMode, 'browse', 'with no question in the way')

// A refusal that names running work becomes the stop-and-retry the app's own
// dialog offers, rather than a dead end.
serviceData.refuseArchive = true
leapSelect(0)
fireKey({ key: 'A', code: 'KeyA' })
fireKey({ key: 'y', code: 'KeyY' })
await settle()
assert.equal(state.leapMode, 'confirm', 'the refusal asks again instead of giving up')
assert.equal(state.leapAction.kind, 'stop-archive', 'with the stop-and-archive form')
assert.match(state.lastAction, /1 running entry/, 'naming what is running')
fireKey({ key: 'y', code: 'KeyY' })
await settle()
assert.deepEqual(
  calls.archived[calls.archived.length - 1],
  { id: 'a', options: { stopActivity: true }, via: 'uiWorkspace' },
  'and the second y stops the work and archives',
)
serviceData.refuseArchive = false

// r types a name in the card and applies it on Enter.
leapSelect(1)
fireKey({ key: 'r', code: 'KeyR' })
assert.equal(state.leapMode, 'rename', 'r opens the name line')
assert.equal(state.leapAction.draft, '', 'starting empty rather than prefilled')
for (const character of 'renamed') fireKey({ key: character, code: `Key${character.toUpperCase()}` })
assert.equal(state.leapAction.draft, 'renamed', 'the name is typed into the card')
fireKey({ key: 'Backspace', code: 'Backspace' })
assert.equal(state.leapAction.draft, 'rename', 'Backspace erases one character')
fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(state.leapMode, 'browse', 'Esc drops the rename')
assert.equal(state.leapAction, null, 'with nothing pending')
assert.equal(calls.renamedSession.length, 0, 'and nothing was renamed')

fireKey({ key: 'r', code: 'KeyR' })
for (const character of 'second') fireKey({ key: character, code: `Key${character.toUpperCase()}` })
fireKey({ key: 'Enter', code: 'Enter' })
await settle()
assert.deepEqual(
  calls.renamedSession,
  [{ id: 'b', title: 'second' }],
  'Enter renames the session through its own reference',
)

// A workspace rename goes through the workspaces service, refuses a duplicate
// name the way the app's own dialog does, and takes a space while typing.
leapSelect(2)
fireKey({ key: 'r', code: 'KeyR' })
for (const character of 'other') fireKey({ key: character, code: `Key${character.toUpperCase()}` })
fireKey({ key: 'Enter', code: 'Enter' })
await settle()
assert.equal(calls.renamedWorkspace.length, 0, 'a duplicate name is refused before the call')
assert.match(state.lastAction, /already called “other”/)

fireKey({ key: 'r', code: 'KeyR' })
for (const character of 'new name') {
  fireKey(
    character === ' '
      ? { key: ' ', code: 'Space' }
      : { key: character, code: `Key${character.toUpperCase()}` },
  )
}
assert.equal(state.leapAction.draft, 'new name', 'a space is a character while typing a name')
fireKey({ key: 'Enter', code: 'Enter' })
await settle()
assert.deepEqual(calls.renamedWorkspace, [{ id: 'w1', title: 'new name' }], 'and Enter renames it')

// A denied operation is reported instead of opening a question that cannot be
// answered.
serviceData.deny.push('session:a:workspace/archiveSession')
leapSelect(0)
fireKey({ key: 'A', code: 'KeyA' })
assert.equal(state.leapMode, 'browse', 'a denied operation never opens a question')
assert.match(state.lastAction, /not allowed here/)
serviceData.deny.length = 0

fireKey({ key: 'x', code: 'KeyX' })
assert.equal(state.mode, 'normal', 'the leap closes again after the actions')

// Every registered component renders without throwing. The status line is a
// standing legend rather than a flash of what just happened: it draws in normal
// and in insert mode, it names no mode and describes none, and it stays on one
// translucent line instead of wrapping under the composer. Nothing in it reads
// `publishedAt`, which is what used to make it blink whenever the app rendered or
// focus moved.
startLayer()
assert.equal(state.mode, 'normal', 'the quiet mode is normal')
const pill = hud.component({})
assert.equal(pill.props['data-vimnav-ui'], 'hud', 'normal mode draws the legend')
assert.equal(pill.props.style.position, 'fixed', 'inside a fixed full-window wrapper')
assert.equal(pill.props.style.inset, 0, 'that covers the window')
// The wrapper is a plain div, so walk the tree rather than collecting only the
// function components the render pass below needs.
const pillNodes = []
const walkPill = (node) => {
  if (node === null || node === undefined || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const child of node) walkPill(child)
    return
  }
  pillNodes.push(node)
  if (Array.isArray(node.children)) for (const child of node.children) walkPill(child)
}
walkPill(pill)
const pillRow = pillNodes.find((node) => node.props && node.props.style && node.props.style.whiteSpace === 'nowrap')
assert.ok(pillRow, 'holding one row')
assert.match(pillRow.props.style.background, /transparent/, 'over a translucent ground')
const normalLegend = JSON.stringify(pill)
// The rendered entry, not a bare substring: `whiteSpace` in the pill's own style
// contains "Space" too.
assert.match(normalLegend, /\["Space"\]/, 'the legend names the leap key')
assert.match(normalLegend, /\["leap"\]/, 'and what it opens')
assert.match(normalLegend, /\["f"\]/, 'the hint key')
assert.match(normalLegend, /\["hints"\]/, 'and what it opens')
assert.match(normalLegend, /\["\?"\]/, 'the help key')
assert.match(normalLegend, /\["keys"\]/, 'and what it opens')
assert.doesNotMatch(normalLegend, /\["NORMAL"\]|\["INSERT"\]|\["OFF"\]/, 'with no mode word riding in it')
assert.doesNotMatch(normalLegend, /j\/k/, 'and no description of the mode')
assert.match(normalLegend, /--dsw-alias-state-warn-primary/, 'drawn in the normal accent')
// Insert mode is one key wide, because there is only one thing to say in it: the
// way back to normal.
state.mode = 'insert'
const insertLegend = JSON.stringify(hud.component({}))
assert.match(insertLegend, /\["Esc"\]/, 'insert offers the way back')
assert.match(insertLegend, /\["normal"\]/, 'and names the mode it returns to')
assert.doesNotMatch(insertLegend, /\["Space"\]|\["leap"\]/, 'without the normal-mode keys')
assert.match(insertLegend, /--dsw-alias-brand-primary/, 'and in the insert accent')
// The screens that already speak for themselves draw no legend of their own.
state.mode = 'hint'
assert.equal(hud.component({}), null, 'the hint labels speak for themselves')
state.mode = 'help'
assert.equal(hud.component({}), null, 'the key list speaks for itself')
state.mode = 'normal'
assert.equal(leap.component({ useVimNavState: () => state }), null, 'and the leap card is closed here')

// Every mode of the leap card draws, including the question the action keys add
// and the name line a rename types into.
const collectNodes = (node, out) => {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) collectNodes(child, out)
    return out
  }
  out.push(node)
  if (Array.isArray(node.children)) for (const child of node.children) collectNodes(child, out)
  return out
}
const savedMode = state.mode
state.mode = 'leap'
const pendingDelete = {
  kind: 'delete',
  target: 'workspace',
  id: 'w1',
  label: 'workspace climate runs',
  draft: '',
  busy: false,
}
const modes = [
  ['browse', null],
  ['goto', null],
  ['mark', null],
  ['jump', null],
  ['confirm', pendingDelete],
  ['rename', { ...pendingDelete, kind: 'rename', target: 'session', label: 'session beta', draft: 'typed' }],
]
for (const [mode, action] of modes) {
  state.leapMode = mode
  state.leapAction = action
  const tree = leap.component({ useVimNavState: () => state })
  assert.equal(tree.props['data-vimnav-ui'], 'leap', `the leap card draws in ${mode} mode`)
  const nodes = collectNodes(tree, [])
  const heading = mode === 'confirm' ? 'CONFIRM' : mode === 'rename' ? 'RENAME' : null
  if (heading !== null) {
    assert.ok(
      nodes.some((node) => Array.isArray(node.children) && node.children.includes(heading)),
      `and names itself ${heading}`,
    )
  }
  if (mode === 'browse') {
    assert.ok(
      nodes.some(
        (node) =>
          Array.isArray(node.children) &&
          node.children.some((child) => typeof child === 'string' && child.includes('d delete a workspace')),
      ),
      'with the action keys on their own line',
    )
  }
}
state.leapMode = 'browse'
state.leapAction = null
state.mode = savedMode

/* ---------------------------------------------------------------- *
 * Columns, the composer handover and j/k in the session.
 * ---------------------------------------------------------------- */

// The right column is built here rather than beside the sidebar on purpose: the
// assertions above count the rows the cursor walks and the rows the leap lists,
// so a fixture added early would have moved those numbers.
const rightbar = add('div', { 'data-rightbar-col': '' })
const rowRight = new FakeElement('div', { role: 'treeitem', 'data-row-key': 'session:r1' })
rowRight.textContent = 'inspector row'
rightbar.appendChild(rowRight)

// The block above leaves the layer in place with a cursor of its own, and
// starting again keeps that cursor. Suspend it and start once more, so this block
// really does begin at the beginning rather than wherever the last one stopped.
suspend('test')
assert.equal(state.suspended, true, 'the layer can be suspended from anywhere')
startLayer()
assert.equal(state.suspended, false, 'and starting again resumes it')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'starting puts the cursor on the session the app marks open')
assert.equal(state.region, 'left', 'and the left sidebar owns the keys')

// And Space lands the leap on that row, so the card opens on the session you are
// in rather than at the top of the tree.
fireKey({ key: ' ', code: 'Space' })
assert.equal(state.mode, 'leap', 'Space opens the leap')
assert.equal(leapSelected().element, rowB, 'which starts on the session the app marks open')
fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(state.mode, 'normal', 'Esc closes the leap')
assert.equal(state.suspended, false, 'leaving the layer in place')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'with the cursor where it was')

// Ctrl-l and Ctrl-h step through the windows the way Neovim's do, in the order the
// frame lays them out: the session first, then the right column, and back through
// the session to the list. The app binds neither chord, so nothing its own stops
// working.
// The cursor is walked off the open session first, because stepping into the session
// window has to put it back on the screen's own session, the way `Enter` on that row
// does — the two ways into the middle window leave the same state behind.
fireKey({ key: 'j', code: 'KeyJ' })
assert.ok(rowWorkspace.hasAttribute('data-vimnav-current'), 'starting a press away from the open session')
result = fireKey({ key: 'l', code: 'KeyL', ctrlKey: true })
assert.equal(result.prevented, true, 'Ctrl-l is consumed')
assert.equal(state.region, 'session', 'and steps out of the list into the session')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'putting the cursor on the session being read')
result = fireKey({ key: 'l', code: 'KeyL', ctrlKey: true })
assert.equal(state.region, 'right', 'a second Ctrl-l steps on to the right column')
assert.ok(rowRight.hasAttribute('data-vimnav-current'), 'with the cursor in it')
result = fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(result.prevented, true, 'Ctrl-h is consumed')
assert.equal(state.region, 'session', 'and steps back into the session first')
result = fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(state.region, 'left', 'a second Ctrl-h reaches the left column')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'on the row of the session being read')

// A window the frame is not showing is stepped over rather than landed on: with the
// left sidebar's marker gone, Ctrl-h from the session has nowhere to go and says so
// instead of moving the keys into a column that is not on screen.
sidebar.removeAttribute('data-vimnav-sidebar')
fireKey({ key: 'l', code: 'KeyL', ctrlKey: true })
assert.equal(state.region, 'session', 'Ctrl-l comes back through the session')
fireKey({ key: 'l', code: 'KeyL', ctrlKey: true })
assert.ok(rowRight.hasAttribute('data-vimnav-current'), 'and out into the right column')
fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(state.region, 'session', 'Ctrl-h returns to the session')
result = fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(result.prevented, true, 'and the next Ctrl-h is still consumed')
assert.equal(state.region, 'session', 'while the keys stay where they are')
assert.match(state.lastAction, /no window to the left/, 'because there is no window that way')
sidebar.setAttribute('data-vimnav-sidebar', '')
// The lookup inside the column still has its fallback, so with the sidebar back the
// chord reaches the list and lands where the user is.
fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(state.region, 'left', 'with the sidebar back the keys reach the list')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'on the row of the session being read')

// `h` and `l` move inside the window rather than between windows, which is what
// Neovim's `h` and `l` do: in a column it is the fold under the cursor, and the
// chord that changes windows is Ctrl-h and Ctrl-l.
rowWorkspace.onEvent = () => {
  rowWorkspace.setAttribute(
    'aria-expanded',
    rowWorkspace.getAttribute('aria-expanded') === 'true' ? 'false' : 'true',
  )
}
fireKey({ key: 'j', code: 'KeyJ' })
assert.ok(rowWorkspace.hasAttribute('data-vimnav-current'), 'the cursor walks onto the workspace row')
assert.equal(rowWorkspace.getAttribute('aria-expanded'), 'true', 'which is open')
result = fireKey({ key: 'h', code: 'KeyH' })
assert.equal(result.prevented, true, 'plain h belongs to the layer')
assert.equal(rowWorkspace.getAttribute('aria-expanded'), 'false', 'and closes the row the cursor is on')
assert.equal(state.region, 'left', 'without moving the keys to another window')
fireKey({ key: 'l', code: 'KeyL' })
assert.equal(rowWorkspace.getAttribute('aria-expanded'), 'true', 'and strict l opens it again')

// In the session the same two keys stay inside the conversation, where the only
// honest sideways motion is the transcript's own scroll.
plugin.__vimnav.focusTranscript()
assert.equal(state.region, 'session', 'the keys are on the session')
const sidewaysStart = transcript.scrollLeft
fireKey({ key: 'l', code: 'KeyL' })
assert.equal(state.region, 'session', 'plain l does not leave the session')
assert.equal(transcript.scrollLeft, sidewaysStart + 48, 'it scrolls the transcript sideways instead')
fireKey({ key: 'h', code: 'KeyH' })
assert.equal(transcript.scrollLeft, sidewaysStart, 'and plain h scrolls it back')
fireKey({ key: 'h', code: 'KeyH' })
assert.equal(state.region, 'session', 'while neither of them steps into the sidebar')
assert.match(state.lastAction, /nothing to the left/, 'saying so rather than moving silently')

// The leap swallows every key while it is open, so Ctrl-h and Ctrl-l have to
// close it on their way out: a window cannot use keys the card is eating.
fireKey({ key: ' ', code: 'Space' })
assert.equal(state.mode, 'leap', 'Space opens the leap')
result = fireKey({ key: 'l', code: 'KeyL', ctrlKey: true })
assert.equal(state.mode, 'normal', 'Ctrl-l closes the leap')
assert.equal(state.region, 'right', 'and lands in the next window along')

// Normal mode is the rule rather than a special case: the keys are the layer's
// while the caret stays out of the way. `i` is what starts typing, and in the
// sidebar the same key makes a session instead, so the way back from a column is
// Ctrl-j, which focuses the input box in normal mode.
fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(state.region, 'session', 'Ctrl-h comes back through the session first')
document.activeElement = composer
result = fireKey({ key: 'j', code: 'KeyJ', ctrlKey: true })
assert.equal(result.prevented, true, 'Ctrl-j is consumed')
assert.equal(state.region, 'session', 'and returns the keys to the session')
assert.equal(state.mode, 'normal', 'still in normal mode')
assert.equal(composer.focused, true, 'with the input box focused')
assert.equal(composer.getAttribute('data-vimnav-caret'), 'hidden', 'and the caret hidden')
assert.equal(composer.getAttribute('data-vimnav-focus'), 'composer', 'and the marker on the input box')

// Ctrl-k goes up to the messages that sit above it. The composer gives up the
// live focus with the keys, so the application's own idea of the caret agrees
// with the marker the layer draws, and the mode stays normal either way.
result = fireKey({ key: 'k', code: 'KeyK', ctrlKey: true })
assert.equal(result.prevented, true, 'Ctrl-k is consumed')
assert.equal(state.focus, 'transcript', 'and puts the keys on the messages')
assert.equal(state.mode, 'normal', 'still in normal mode')
assert.equal(composer.focused, false, 'with the composer blurred')
assert.equal(composer.hasAttribute('data-vimnav-caret'), false, 'and the hidden caret handed back with it')
assert.equal(transcript.getAttribute('data-vimnav-focus'), 'transcript', 'while the marker moves to the messages')
transcript.scrollCalls.length = 0
result = fireKey({ key: 'j', code: 'KeyJ' })
assert.equal(result.prevented, true, 'j is consumed')
assert.deepEqual(transcript.scrollCalls.at(-1), ['by', { top: 48, behavior: 'auto' }], 'and scrolls the messages')
result = fireKey({ key: 'j', code: 'KeyJ', ctrlKey: true })
assert.equal(state.focus, 'composer', 'Ctrl-j brings the keys back down to the input box')
assert.equal(composer.focused, true, 'with the box focused')
assert.equal(composer.getAttribute('data-vimnav-caret'), 'hidden', 'and the caret hidden again')
assert.equal(transcript.hasAttribute('data-vimnav-focus'), false, 'with the messages left unmarked')
fireKey({ key: 'i', code: 'KeyI' })
assert.equal(state.mode, 'insert', 'i is what starts typing')
assert.equal(composer.focused, true, 'with the composer still focused')
assert.equal(composer.hasAttribute('data-vimnav-caret'), false, 'and the caret back')
document.activeElement = composer
result = fireKey({ key: 'j', code: 'KeyJ', target: composer })
assert.equal(result.prevented, false, 'a typed j reaches the composer in insert mode')
result = fireKey({ key: 'u', code: 'KeyU', ctrlKey: true, target: composer })
assert.equal(result.prevented, false, 'and Ctrl-u stays with the composer too')

// Esc walks the ladder backwards, one step per press: insert, then normal, then
// the application's own. Normal mode keeps the composer focused, because a box
// that stays focused with no caret is exactly what normal mode means here.
result = fireKey({ key: 'Escape', code: 'Escape', target: composer })
assert.equal(result.prevented, true, 'Esc is consumed')
assert.equal(state.mode, 'normal', 'and returns to normal mode')
assert.equal(state.suspended, false, 'leaving the layer in place')
assert.equal(state.region, 'session', 'on the session')
assert.equal(composer.focused, true, 'with the composer still focused')
assert.equal(composer.getAttribute('data-vimnav-caret'), 'hidden', 'and the caret hidden')
document.activeElement = body

transcript.scrollCalls.length = 0
result = fireKey({ key: 'j', code: 'KeyJ' })
assert.equal(result.prevented, true, 'j in the session is consumed')
assert.deepEqual(
  transcript.scrollCalls.at(-1),
  ['by', { top: 48, behavior: 'auto' }],
  'and scrolls the transcript one line down',
)
result = fireKey({ key: 'k', code: 'KeyK' })
assert.deepEqual(
  transcript.scrollCalls.at(-1),
  ['by', { top: -48, behavior: 'auto' }],
  'while k scrolls it one line up',
)
result = fireKey({ key: 'd', code: 'KeyD', ctrlKey: true })
assert.equal(result.prevented, true, 'Ctrl-d is consumed')
assert.deepEqual(
  transcript.scrollCalls.at(-1),
  ['by', { top: 200, behavior: 'smooth' }],
  'and pages down like the plain d it shadows',
)
result = fireKey({ key: 'u', code: 'KeyU', ctrlKey: true })
assert.deepEqual(
  transcript.scrollCalls.at(-1),
  ['by', { top: -200, behavior: 'smooth' }],
  'while Ctrl-u pages back up',
)

// Back to the sidebar with Ctrl-h, where j/k walk the rows again. The cursor lands
// on the row of the session that is open, so the list picks up where the user is
// rather than at the top of it, and plain h is left to the window it is in.
fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(state.region, 'left', 'Ctrl-h returns the region to the sidebar')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'landing on the row of the session that is open')
result = fireKey({ key: 'j', code: 'KeyJ' })
assert.equal(result.prevented, true, 'j is still consumed')
assert.ok(rowWorkspace.hasAttribute('data-vimnav-current'), 'and moves the row cursor instead of scrolling')

result = fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(result.prevented, false, 'a normal-mode Esc goes to the application')
assert.equal(state.suspended, false, 'and the block ends with the layer still running')

// --- The layer follows you into the conversation ---------------------------
// A conversation is on screen when the centre column marks itself, which the app
// does with `data-conversation-session` and `data-conversation-scroll`
// (`ConversationContent.tsx:197` and `:204`). Starting there has to land the keys
// on the session, because `j`/`k` reading the conversation is the reason the
// region exists at all; Ctrl-h is how the list gets them back.
const conversation = add('div', { 'data-conversation-session': 'session:b' })
document.activeElement = body
startLayer()
assert.equal(state.region, 'session', 'starting with a conversation on screen puts the keys on the session')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'and the cursor still starts on the open session')
transcript.scrollCalls.length = 0
result = fireKey({ key: 'j', code: 'KeyJ' })
assert.equal(result.prevented, true, 'j is consumed')
assert.ok(transcript.scrollCalls.length > 0, 'and scrolls the conversation instead of walking the sidebar')
fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(state.region, 'left', 'Ctrl-h hands the keys back to the list')
assert.ok(rowB.hasAttribute('data-vimnav-current'), 'putting the cursor on the session that is open')
result = fireKey({ key: 'j', code: 'KeyJ' })
assert.ok(rowWorkspace.hasAttribute('data-vimnav-current'), 'where j walks rows again rather than scrolling')

// Starting from a tree row keeps the keys in the sidebar, because that is where the
// user already was.
document.activeElement = rowB
startLayer()
assert.equal(state.region, 'left', 'starting from a tree row keeps the keys in the list')
document.activeElement = body
fireKey({ key: 'Escape', code: 'Escape' })

// --- A click into a field is a request to type ------------------------------
// The layer follows a click into insert mode, so the first letters of a message
// are not eaten while normal mode holds the keys, but it follows the pointer
// rather than the focus: once the event is `focusin`, a click and the
// application refocusing the composer look identical, and reading the second as a
// request to type would flip the mode under `C-j` and after every re-render.
document.activeElement = body
startLayer()
assert.equal(state.mode, 'normal', 'the layer starts in normal mode')
fireDocument('focusin', composer)
assert.equal(state.mode, 'normal', 'the app focusing the box does not turn on insert mode')
document.activeElement = composer
fireDocument('pointerdown', composer)
assert.equal(state.mode, 'insert', 'a click into the composer switches to insert')
assert.equal(composer.hasAttribute('data-vimnav-caret'), false, 'with the caret back')
assert.equal(composer.getAttribute('data-vimnav-focus'), 'composer', 'and the marker on the input box')

// The listener must not contradict `C-j`, which focuses the box on purpose and
// leaves the mode alone, so the layer's own focus calls are kept quiet.
fireKey({ key: 'Escape', code: 'Escape', target: composer })
assert.equal(state.mode, 'normal', 'Esc returns to normal')
result = fireKey({ key: 'j', code: 'KeyJ', ctrlKey: true })
assert.equal(state.mode, 'normal', 'C-j focuses the box without turning on insert mode')
assert.equal(composer.focused, true, 'with the box focused')
assert.equal(composer.getAttribute('data-vimnav-caret'), 'hidden', 'and the caret still hidden')

// --- `i` in the sidebar makes a session ------------------------------------
// Ctrl-h puts the keys in the list, where `i` is the app's own New Session button
// rather than the composer handover it is inside a conversation.
const { workspaceIdOfRow } = plugin.__vimnav
// The block below moves a row out of the sidebar, so it needs the sidebar element
// and the conversation column by name.
const conversationColumn = conversation
assert.equal(workspaceIdOfRow(rowWorkspace), 'w1', 'a workspace row names its own workspace')
assert.equal(workspaceIdOfRow(rowB), null, 'and a session row names none, so the app inherits one')
fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(state.region, 'left', 'Ctrl-h takes the keys back to the sidebar')
calls.started.length = 0
calls.opened.length = 0
result = fireKey({ key: 'i', code: 'KeyI' })
assert.equal(result.prevented, true, 'i is consumed')
assert.equal(calls.started.length, 1, 'and asks the app for a session')
assert.equal(calls.started.at(-1).workspaceId, undefined, 'inheriting the workspace of a session row')
assert.equal(calls.opened.length, 0, 'through the app entry point rather than a hand-built session')

// Walk the cursor onto the workspace row and the same key names that workspace.
let guard = 0
while (rowWorkspace.hasAttribute('data-vimnav-current') === false && guard < 6) {
  fireKey({ key: 'j', code: 'KeyJ' })
  guard += 1
}
assert.equal(rowWorkspace.hasAttribute('data-vimnav-current'), true, 'the cursor reaches the workspace row')
calls.started.length = 0
fireKey({ key: 'i', code: 'KeyI' })
assert.equal(calls.started.at(-1).workspaceId, 'w1', 'and i names the workspace the cursor is in')

// `i` refuses when the cursor is not a row in the list: a cursor left somewhere in
// the conversation would otherwise open a session in whichever workspace the app
// happened to be in, which is a session nobody asked for.
assert.equal(rowWorkspace.hasAttribute('data-vimnav-current'), true, 'the cursor is on the workspace row')
conversation.appendChild(rowWorkspace)
calls.started.length = 0
fireKey({ key: 'i', code: 'KeyI' })
assert.equal(calls.started.length, 0, 'i makes no session when the cursor is outside the list')
assert.match(state.lastAction, /needs a row in the list/, 'and says why instead of guessing a workspace')
sidebar.appendChild(rowWorkspace)

// `i` also refuses to steal the focus from a field the application opened: the
// field that already has the focus keeps it and the mode becomes insert, so the
// caret comes back where the user is looking rather than in a composer behind a
// dialog nobody can type into.
plugin.__vimnav.focusTranscript()
assert.equal(state.region, 'session', 'the keys are on the session')
const dialogField = new FakeElement('textarea', {})
dialogField.textContent = ''
document.activeElement = dialogField
fireKey({ key: 'i', code: 'KeyI' })
assert.equal(state.mode, 'insert', 'i turns on insert mode for the field that has the focus')
assert.equal(document.activeElement, dialogField, 'and leaves the focus where it was')
assert.equal(composer.hasAttribute('data-vimnav-caret'), false, 'with the composer caret released')
result = fireKey({ key: 'Escape', code: 'Escape', target: dialogField })
assert.equal(state.mode, 'normal', 'Esc returns to normal for that field as well')
assert.equal(document.activeElement, dialogField, 'still without moving the focus')
document.activeElement = body

// --- The mode badge --------------------------------------------------------
// It renders the mode beside the app's own readouts whenever the layer is
// running, and says OFF while the layer is suspended, because a badge that
// disappeared would leave no way to tell a suspended layer from a broken one.
assert.equal(state.suspended, false, 'the layer is still running here')
const badgeTree = plugin.__vimnav.ModeBadge()
const badgeText = JSON.stringify(badgeTree)
assert.match(badgeText, /NORMAL/, 'the badge names the mode')
assert.match(badgeText, /data-vimnav-ui/, "and is marked as the layer's own chrome")
// The reading is carried by colour as well as by the word, and every colour is a
// theme token rather than a fixed hex, so the badge keeps its contrast whichever
// theme is up: normal is the amber mixed toward the theme's own text colour (the
// theme authors that amber once for both themes, and #f59e0b is about 2:1 on white,
// so the mix is what makes it readable there), insert is the brand accent, and off
// is the grey the theme already uses for secondary text.
assert.match(badgeText, /--dsw-alias-state-warn-primary/, 'normal mode reads in the amber accent')
assert.match(badgeText, /--dsw-alias-label-primary/, 'pulled toward the theme text colour to stay legible on a light background')
assert.match(badgeText, /65%/, 'at the ratio measured to clear 4.5:1 against the light theme background')
assert.doesNotMatch(badgeText, /--dsw-alias-brand-primary/, 'and not in the insert blue')
state.mode = 'insert'
const insertBadge = JSON.stringify(plugin.__vimnav.ModeBadge())
assert.match(insertBadge, /--dsw-alias-brand-primary/, 'insert reads in the brand accent')
assert.doesNotMatch(insertBadge, /--dsw-alias-state-warn-primary/, 'which is not the normal amber')
state.mode = 'normal'
suspend('test')
assert.equal(state.suspended, true, 'the layer can be suspended here')
const offBadge = JSON.stringify(plugin.__vimnav.ModeBadge())
assert.match(offBadge, /OFF/, 'and the badge says so')
assert.match(offBadge, /--dsw-alias-label-secondary/, 'in the grey the theme uses for secondary text')
assert.match(offBadge, /"opacity":0.65/, 'and quieter than a live reading, without losing the word')

body.children.splice(body.children.indexOf(conversation), 1)
conversation.parentElement = null

/**
 * The app re-renders the row it folds, so the node the cursor was sitting on is
 * replaced. The plugin keeps the row's key rather than its node for exactly this,
 * and the fake swaps the node the way React would: same attributes, same place in
 * the parent, a new object.
 */
function reRenderRow(row) {
  const parent = row.parentElement
  const clone = new FakeElement(row.tagName.toLowerCase(), { ...row.attributes })
  // The app builds the row from its own props, so the marker the layer writes
  // imperatively onto a live node is not on the redrawn one; only the remembered key
  // can put it back.
  clone.removeAttribute('data-vimnav-current')
  // A redrawn row is drawn from the same props, so its label comes back with it;
  // only the imperative cursor marker is missing.
  clone.textContent = row.textContent
  clone.ownerDocument = document
  clone.parentElement = parent
  parent.children[parent.children.indexOf(row)] = clone
  return clone
}

// The row under the cursor is redrawn, and only the remembered key keeps the cursor
// on it: with the node gone, everything else would drop the cursor to the top of the
// tree on the next keystroke that re-reads the rows.
startLayer()
// Whatever the run above left behind, this block needs the layer on and in normal
// mode, because `l` only folds from there.
plugin.__vimnav.enterNormal('test')
plugin.__vimnav.stepWindow(-1)
assert.equal(state.region, 'left', 'and with the list as the window under the keys')
plugin.__vimnav.setCursor(rowWorkspace)
rowWorkspace.setAttribute('aria-expanded', 'false')
const folded = fireKey({ key: 'l', code: 'KeyL' })
assert.equal(folded.prevented, true, 'the plain pair folds the row the cursor is on')
assert.equal(rowWorkspace.getAttribute('aria-expanded'), 'true', 'which opens that row')
const redrawn = reRenderRow(rowWorkspace)
plugin.__vimnav.ensureCursor()
assert.ok(redrawn.hasAttribute('data-vimnav-current'), 'a re-rendered row keeps the cursor through its key')
assert.equal(rowWorkspace.hasAttribute('data-vimnav-current'), false, 'and the node it replaced is let go')

// Closing the row uses the same memory, so the redrawn row keeps the cursor that way
// too: a fold is a fold in either direction.
redrawn.setAttribute('aria-expanded', 'true')
fireKey({ key: 'h', code: 'KeyH' })
const closedAgain = reRenderRow(redrawn)
plugin.__vimnav.ensureCursor()
assert.ok(closedAgain.hasAttribute('data-vimnav-current'), 'and a collapsed row keeps it through its key as well')

// --- The list re-sorts under the cursor -------------------------------------
// The app orders a Workspace's sessions by how recently each one answered, and it
// rebuilds the rows as that order changes. The cursor has to stay on the session
// the user is standing on: falling back to the row the app has open would strand a
// session that just answered, so it could only be reached by walking *up* to it.
startLayer()
plugin.__vimnav.stepWindow(-1)
plugin.__vimnav.setCursor(rowA)
assert.ok(rowA.hasAttribute('data-vimnav-current'), 'the cursor can stand on a session that is not the open one')
assert.equal(rowB.hasAttribute('data-vimnav-current'), false, 'which is what tells the two apart')
const resorted = reRenderRow(rowA)
plugin.__vimnav.ensureCursor()
assert.ok(resorted.hasAttribute('data-vimnav-current'), 'a re-sorted row keeps the cursor on its own session')
assert.equal(rowB.hasAttribute('data-vimnav-current'), false, 'instead of dropping back to the session the app has open')
assert.equal(plugin.__vimnav.cursorKeyOf(), 'session:a', 'and the rememberance is the row key, not the node')

// The row leaves the DOM entirely: the cursor falls back inside the window it was
// already in, so a row that disappears cannot move the keys into the session.
sidebar.children.splice(sidebar.children.indexOf(resorted), 1)
resorted.parentElement = null
plugin.__vimnav.ensureCursor()
assert.equal(plugin.__vimnav.cursorKeyOf(), 'session:b', 'a row that is gone leaves the cursor in the list, not in the session')
assert.equal(state.region, 'left', 'and the keys stay in that window')
// Put the fixture back the way the rest of the file expects to find it.
sidebar.appendChild(resorted)

// --- Nothing publishes on its own -------------------------------------------
// The app renders constantly while a session streams, and it moves focus with it.
// The status line used to re-animate on every one of those, which is what made it
// blink every few seconds; a mutation and a focus move must now publish nothing.
// `settle` drains microtasks; the observer debounces on a real timer, so this
// waits past it instead.
const waitPastDebounce = () => new Promise((resolve) => setTimeout(resolve, 220))
const stampBefore = state.publishedAt
for (const observer of observers) observer.callback()
await waitPastDebounce()
assert.equal(state.publishedAt, stampBefore, 'a re-render alone publishes nothing')
fireDocument('focusin', composer)
assert.equal(state.publishedAt, stampBefore, 'and the app moving focus to the box publishes nothing either')

// --- The legend is the same line whatever just happened ----------------------
// The pill narrated the last action and re-animated on every publish; both are
// gone, so publishing cannot change what the bar draws. Insert mode is the mode
// the old pill drew in, which is where a regression would show first.
state.mode = 'insert'
const legendBefore = JSON.stringify(hud.component({}))
plugin.__vimnav.publish('a keystroke just happened')
const legendAfter = JSON.stringify(hud.component({}))
assert.equal(legendAfter, legendBefore, 'a publish leaves the status line exactly as it was')
state.mode = 'normal'

// --- The session search ------------------------------------------------------
// The sidebar shows the rows the app chose to draw; the app's session list is
// everything it knows. The search reads the list, so a title behind a fold is one
// keystroke away, and a result with no row opens through the same call the app's
// own rows make.
startLayer()
plugin.__vimnav.enterNormal('test')
assert.equal(state.leapMode, 'browse', 'the layer starts with no leap on screen')

const searched = plugin.__vimnav.leapSearchItems()
assert.ok(
  searched.some((item) => item.key === 'session:z' && item.element === null),
  'a session the sidebar is not showing is still a result, with no row to open',
)
assert.ok(
  searched.some(
    (item) => item.key === 'session:a' && item.element !== null && sidebar.contains(item.element),
  ),
  'a session that is on screen keeps its row, so opening it still boxes it',
)
assert.ok(
  searched.some((item) => item.kind === 'workspace'),
  'and a row the list does not know about stays reachable rather than vanishing',
)
const child = searched.find((item) => item.key === 'session:s')
assert.equal(child.tag, 'subagent', 'a subagent child is labelled as one')
assert.equal(child.kind, 'session', 'while still counting as a session for archive and rename')

// `/` in normal mode opens the leap already searching.
const slash = fireKey({ key: '/', code: 'Slash' })
assert.equal(slash.prevented, true, '/ belongs to the layer while it is armed')
assert.equal(state.mode, 'leap', '/ opens the leap')
assert.equal(state.leapMode, 'search', 'straight into the session search')
assert.match(state.lastAction, /sessions — type part of a title/, 'and the line says what to do')

// Typing narrows by title, and Backspace widens again.
for (const character of 'zenith') {
  fireKey({ key: character, code: `Key${character.toUpperCase()}` })
}
assert.equal(state.leapQuery, 'zenith', 'the query is the title fragment that was typed')
assert.equal(plugin.__vimnav.leapSelected().key, 'session:z', 'and the match lands on the off-screen session')
fireKey({ key: 'Backspace', code: 'Backspace' })
assert.equal(state.leapQuery, 'zenit', 'Backspace erases one character')

// Enter opens a result that has no row, through the app's own open call.
plugin.__vimnav.beginSearch()
plugin.__vimnav.leapSelect(
  plugin.__vimnav.leapMatches().findIndex((item) => item.key === 'session:z'),
)
const openedBefore = calls.opened.length
fireKey({ key: 'Enter', code: 'Enter' })
await settle()
assert.equal(calls.opened.length, openedBefore + 1, 'Enter opens the session the search selected')
assert.equal(calls.opened[calls.opened.length - 1], 'z', 'by the id the list published')
assert.deepEqual(calls.openedHere, [], 'and never through the mirrored fallback the app face makes unnecessary')
assert.equal(state.mode, 'normal', 'with the leap closed behind it')

// Esc goes back to the rows rather than out of the leap.
plugin.__vimnav.beginSearch()
fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(state.leapMode, 'browse', 'Esc in the search returns to the rows')
assert.equal(state.leapQuery, '', 'with the query cleared')
assert.equal(
  state.leapTotal,
  plugin.__vimnav.collectRows().length,
  'and the list is the rows again, not the catalog',
)

// The same door from inside the leap, and the card says which mode it is in.
plugin.__vimnav.openLeap()
assert.equal(state.leapMode, 'browse', 'Space opens the tree first')
fireKey({ key: '/', code: 'Slash' })
assert.equal(state.leapMode, 'search', 'and / reaches the search without leaving the leap')
const searchCard = JSON.stringify(leap.component({ useVimNavState: () => state }))
assert.match(searchCard, /SEARCH/, 'the card names the mode it is in')
assert.match(searchCard, /type part of a title/, 'and says what typing does')
assert.match(searchCard, /zenith budget review/, 'the result column shows titles, including off-screen ones')
assert.match(searchCard, /workspace climate runs/, 'and a row the catalog does not know is not hidden by the search')

// Search mode is a text prompt, so a printable key types instead of firing a
// command: while a query is being written, `A` is a capital letter and not the
// archive key. The commands stay in browse, which is one Esc away.
calls.archived.length = 0
plugin.__vimnav.beginSearch()
fireKey({ key: 'A', code: 'KeyA' })
assert.equal(state.leapQuery, 'A', 'A is an ordinary title character while the query is being typed')
assert.equal(calls.archived.length, 0, 'so the archive key does not fire inside the search')

fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(state.leapQuery, '', 'Esc clears the query first, so a mistyped letter costs one key')
assert.equal(state.leapMode, 'search', 'and the search is still on screen')
fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(state.leapMode, 'browse', 'the next Esc puts the rows back')
// A session the archive test above left archived would take the unarchive path,
// so this block stands on one the fake list reports as live.
serviceData.archivedSessionIds = serviceData.archivedSessionIds.filter((id) => id !== 'a')
plugin.__vimnav.leapSelect(
  plugin.__vimnav.leapMatches().findIndex((item) => item.key === 'session:a'),
)
assert.equal(plugin.__vimnav.leapSelected().key, 'session:a', 'on the row the app wrote the id on')
calls.archived.length = 0
fireKey({ key: 'A', code: 'KeyA' })
assert.equal(state.leapMode, 'confirm', 'where A is the archive key again')
assert.equal(state.leapAction.id, 'a', 'and the row id is the one the app wrote on it')
fireKey({ key: 'n', code: 'KeyN' })
assert.equal(state.leapAction, null, 'and the question is cancelled, leaving nothing pending')
state.mode = 'normal'
state.leapMode = 'browse'
state.leapQuery = ''

/* ------------------------------------------------------------------ *
 * A Vim cursor inside the input box.
 *
 * The composer is the one surface the layer does not own: the draft belongs to
 * the editor, so every motion is a read of the live selection and every edit is
 * one range handed back to the editor to apply.
 * ------------------------------------------------------------------ */

const VN = plugin.__vimnav
state.suspended = false

// Enter sends, so Enter is the last insert key there is: a box that empties
// right after one means the message went out, and the layer returns to normal by
// itself rather than leaving the reader in a mode they did not choose.
setDraft('a message')
state.mode = 'insert'
state.region = 'session'
state.focus = 'composer'
fireKey({ key: 'Enter', code: 'Enter' })
assert.equal(state.mode, 'insert', 'Enter itself is the field key, so the mode has not moved yet')
setDraft('')
await new Promise((resolve) => setTimeout(resolve, 260))
assert.equal(state.mode, 'normal', 'an emptied box after an Enter is a sent message')
assert.equal(state.lastAction, 'sent · normal — i to type again', 'and the pill says how to get back')

// An empty box is not a send, so the mode is left exactly as it was.
state.mode = 'insert'
setDraft('')
fireKey({ key: 'Enter', code: 'Enter' })
await new Promise((resolve) => setTimeout(resolve, 260))
assert.equal(state.mode, 'insert', 'Enter on an empty box is not a send')

/* ------------------------------------------------------------------ *
 * The send the application announces rather than the layer guessing it.
 *
 * Watching for the box to empty is a guess about the application's timing: the
 * composer is only cleared once the Host has taken the message, and how long
 * that takes is not the layer's to know. The session's input machine publishes
 * what happened — `phase` leaves `plain` when a submission is claimed — so that
 * is read instead, and the guess stays only as the fallback above.
 * ------------------------------------------------------------------ */
inputMachine.reset()
setDraft('a slower message')
// An earlier block detaches the conversation on purpose, to stand in the window
// with no session in it, so this block brings its own: the layer reads the session
// from the mark the app writes on the centre column, and a mark that is not in the
// document is a window it has nothing to subscribe to.
const sendSession = add('div', { 'data-conversation-session': 'session:send' })
VN.focusComposerNormal()
fireKey({ key: 'i', code: 'KeyI' })
assert.equal(state.mode, 'insert', 'i is how the box is typed in')
assert.equal(inputMachine.listeners.length, 1, 'and the session it stands in is subscribed to')

inputMachine.setPhase('sending')
assert.equal(state.mode, 'normal', 'a claimed submission puts the layer back in normal')
assert.equal(state.lastAction, 'sent · normal — i to type again', 'and the pill says how to get back')
assert.equal(state.focus, 'composer', 'with the box still holding the keys')
assert.equal(
  VN.composerCaret().text,
  'a slower message',
  'even though the application has not cleared the draft yet',
)

// The phases the machine walks through while it is busy are not new sends, and
// neither is arriving back at plain.
fireKey({ key: 'i', code: 'KeyI' })
inputMachine.setPhase('submitting')
assert.equal(state.mode, 'insert', 'a phase change inside a busy session is not a send')
inputMachine.setPhase('plain')
assert.equal(state.mode, 'insert', 'and coming back to plain is not one either')
inputMachine.setPhase('sending')
assert.equal(state.mode, 'normal', 'while the next claimed submission is')

// A send in normal mode, and a send while the layer is off, are not its business.
setDraft('typed by hand')
VN.focusComposerNormal()
// The mode is already normal here, so the reading that tells these two apart is
// what the layer announced: a send it acted on would have said so.
state.lastAction = 'untouched'
inputMachine.setPhase('plain')
inputMachine.setPhase('sending')
assert.equal(state.mode, 'normal', 'a send while the layer holds normal mode leaves it there')
assert.equal(state.lastAction, 'untouched', 'and nothing was announced as sent')
suspend('test')
const suspendedAt = state.lastAction
inputMachine.setPhase('plain')
inputMachine.setPhase('sending')
assert.equal(state.suspended, true, 'the layer is still off')
assert.equal(state.lastAction, suspendedAt, 'and a send does not wake it')
startLayer()
// A send that leaves while the caret is somewhere else is not the layer's to react
// to either: a message the user sent from the messages, or from a dialog, must not
// take the keys out of the box they are standing in.
setDraft('a message sent from elsewhere')
VN.focusComposerNormal()
fireKey({ key: 'i', code: 'KeyI' })
document.activeElement = transcript
inputMachine.setPhase('plain')
inputMachine.setPhase('sending')
assert.equal(state.mode, 'insert', 'a send with the caret in the messages leaves insert alone')
VN.focusComposerNormal()

// A session that is already busy when the layer starts watching is not a send:
// the mode must not move under a user who has just arrived in the window. The
// phase is set without a notification, because what is being read here is the
// snapshot taken when the subscription is made, not a change to it.
inputMachine.phase = 'sending'
sendSession.setAttribute('data-conversation-session', 'session:slow')
VN.focusComposerNormal()
assert.equal(
  inputMachine.listeners.length,
  1,
  'a new session replaces the subscription instead of adding one',
)
fireKey({ key: 'i', code: 'KeyI' })
inputMachine.setPhase('submitting')
assert.equal(state.mode, 'insert', 'and a busy session moving on does not switch the mode')
sendSession.setAttribute('data-conversation-session', 'session:b')
inputMachine.reset()
VN.focusComposerNormal()
assert.equal(state.mode, 'normal', 'the layer is back in normal for what follows')
body.children.splice(body.children.indexOf(sendSession), 1)
sendSession.parentElement = null

setDraft('the quick brown fox')
VN.setComposerCaret(0)
VN.focusComposerNormal()
assert.equal(state.mode, 'normal', 'the input box holds the keys in normal mode')
assert.equal(state.focus, 'composer', 'with the focus on the composer')
assert.equal(VN.composerCursorVisible(), true, 'so the Vim cursor is up')

const bar = VN.composerBarElement()
assert.equal(bar.parentElement, body, 'the bar lives in the document rather than inside the editor')
assert.equal(bar.style.getPropertyValue('display'), 'block', 'and it is visible')
assert.equal(bar.style.getPropertyValue('top'), '40px', 'on the caret line')
assert.equal(bar.style.getPropertyValue('left'), '10px', "at the caret's own column")
assert.equal(bar.style.getPropertyValue('height'), '18px', 'sized to the line')

fireKey({ key: 'l', code: 'KeyL' })
assert.equal(VN.composerCaret().index, 1, 'l steps one character to the right')
assert.equal(bar.style.getPropertyValue('left'), '11px', 'and the bar follows it')
assert.equal(state.region, 'session', 'l does not leave the window')
fireKey({ key: 'w', code: 'KeyW' })
assert.equal(VN.composerCaret().index, 4, 'w jumps to the start of the next word')
fireKey({ key: 'e', code: 'KeyE' })
assert.equal(VN.composerCaret().index, 8, 'e to the end of that word')
fireKey({ key: '$', code: 'Digit4' })
assert.equal(VN.composerCaret().index, 19, '$ to the end of the line')
fireKey({ key: '0', code: 'Digit0' })
assert.equal(VN.composerCaret().index, 0, '0 back to the start of the line')
fireKey({ key: 'h', code: 'KeyH' })
assert.equal(VN.composerCaret().index, 0, 'h at the start of the line stays put')
fireKey({ key: 'w', code: 'KeyW' })
fireKey({ key: 'b', code: 'KeyB' })
assert.equal(VN.composerCaret().index, 0, 'b walks back to the start of the word')

// One line has nowhere to step down to, so j keeps scrolling the messages.
transcript.scrollTop = 0
fireKey({ key: 'j', code: 'KeyJ' })
assert.ok(transcript.scrollTop > 0, 'j still scrolls the messages while the draft is one line')

execCommands.length = 0
fireKey({ key: 'x', code: 'KeyX' })
assert.equal(execCommands.join(','), 'delete', 'x asks the editor to delete the selection')
assert.equal(draftText.data, 'he quick brown fox', 'and the character under the cursor is gone')
assert.equal(VN.composerCaret().index, 0, 'with the cursor where the deletion happened')

// Several lines give j and k something of their own to do.
setDraft('alpha\nbeta')
VN.setComposerCaret(2)
fireKey({ key: 'j', code: 'KeyJ' })
assert.equal(VN.composerCaret().index, 8, 'j steps down a line in a multi-line draft')
fireKey({ key: 'k', code: 'KeyK' })
assert.equal(VN.composerCaret().index, 2, 'and k steps back up')
fireKey({ key: 'G', code: 'KeyG' })
assert.equal(VN.composerCaret().index, 10, 'G to the end of the draft')
fireKey({ key: 'g', code: 'KeyG' })
fireKey({ key: 'g', code: 'KeyG' })
assert.equal(VN.composerCaret().index, 0, 'g g back to the start of the draft')

// i and its relatives start typing where the cursor is, and Esc is the way back.
setDraft('the quick brown fox')
VN.setComposerCaret(2)
fireKey({ key: 'i', code: 'KeyI' })
assert.equal(state.mode, 'insert', 'i types from the cursor')
assert.equal(VN.composerCaret().index, 2, 'leaving the caret where the cursor was')
assert.equal(bar.style.getPropertyValue('display'), 'none', 'and the bar withdrawn')
fireKey({ key: 'Escape', code: 'Escape' })
assert.equal(state.mode, 'normal', 'Esc is the way back to normal')
assert.equal(VN.composerCursorVisible(), true, 'with the cursor again')
assert.equal(bar.style.getPropertyValue('display'), 'block', 'and the bar back on the line')
fireKey({ key: 'a', code: 'KeyA' })
assert.equal(state.mode, 'insert', 'a types after the cursor')
assert.equal(VN.composerCaret().index, 3, 'one character along from it')
fireKey({ key: 'Escape', code: 'Escape' })
VN.setComposerCaret(0)
fireKey({ key: 'A', code: 'KeyA' })
assert.equal(VN.composerCaret().index, 19, 'A types at the end of the line')
fireKey({ key: 'Escape', code: 'Escape' })
VN.setComposerCaret(2)
fireKey({ key: 'I', code: 'KeyI' })
assert.equal(VN.composerCaret().index, 0, 'I types at the start of the line')
fireKey({ key: 'Escape', code: 'Escape' })

// The chords are still the only way between windows, and the cursor leaves with
// the focus rather than lingering where it was.
setDraft('hello world')
VN.setComposerCaret(0)
VN.focusComposerNormal()
assert.equal(bar.style.getPropertyValue('display'), 'block', 'the bar is up before the chord')
fireKey({ key: 'l', code: 'KeyL', ctrlKey: true })
assert.equal(state.region, 'right', 'Ctrl-l is the window to the right')
assert.equal(VN.composerCursorVisible(), false, 'and the cursor goes with the focus')
assert.equal(bar.style.getPropertyValue('display'), 'none', 'so the bar is withdrawn')
fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
assert.equal(state.region, 'session', 'Ctrl-h steps back through the session')
fireKey({ key: 'k', code: 'KeyK', ctrlKey: true })
assert.equal(state.focus, 'transcript', 'Ctrl-k is the messages')
fireKey({ key: 'j', code: 'KeyJ', ctrlKey: true })
assert.equal(state.focus, 'composer', 'and Ctrl-j is back in the input box')
assert.equal(VN.composerCursorVisible(), true, 'with the cursor again')

/* ------------------------------------------------------------------ *
 * The editor's own input machine is the seam an edit has to cross.
 *
 * The composer is Lexical's, and two of its properties decide the design: a DOM
 * range set by hand never moves Lexical's own selection, because the next
 * reconciliation puts the caret back, and an `execCommand` change never enters its
 * state at all. The composer dock hands the session's input machine to its
 * occupants, so the badge keeps it and every motion and edit goes through it —
 * `captureInsertion` for the caret in the draft's own coordinates, `insertText`
 * over a span for a change. These tests arm it the way the app does, through the
 * badge's props.
 * ------------------------------------------------------------------ */

machineArmed = true
machineRefuses = false
machineRev = 1
machineCaret = 0
machineText = 'alpha beta'
setDraft('alpha beta')
badge.component({ useVimNavState: () => state, inputActions: composerActions })

// The editor's caret beats the DOM selection. The reading the layer used came from
// a range it had written itself, which Lexical reconciled away, and at the end of a
// run that range matched no point at all — so the cursor read as index 0, which is
// the reported jump to the start of the box.
machineCaret = 6
placeDraftCaret(0)
VN.focusComposerNormal()
assert.equal(VN.composerCaret().index, 6, 'the caret is read from the editor, not from the DOM selection')

machineCalls.length = 0
fireKey({ key: 'h', code: 'KeyH' })
assert.deepEqual(
  machineCalls[0],
  { text: '', start: 5, end: 5, rev: 1 },
  'a motion asks the editor for a collapsed span at the target',
)
assert.equal(machineCaret, 5, 'and the editor moved its own caret')
assert.deepEqual(
  [machineCalls.at(-1).start, machineCalls.at(-1).end],
  [5, 5],
  'with the move itself made through the editor, not through a DOM range',
)

machineCalls.length = 0
execCommands.length = 0
fireKey({ key: 'x', code: 'KeyX' })
assert.deepEqual(machineCalls[0], { text: '', start: 5, end: 6, rev: 2 }, 'x deletes through the editor')
assert.equal(machineText, 'alphabeta', 'which applies the deletion')
assert.equal(execCommands.length, 0, 'and the DOM path is not touched at all')
assert.equal(VN.composerCaret().index, 5, 'with the caret where the character was')

// A pane can stay mounted behind the one on screen, so the field the user is in wins
// over whichever composer comes first in the document.
const decoyField = new FakeElement('div', { 'data-composer-input': '', role: 'textbox', 'aria-multiline': 'true' })
decoyField.ownerDocument = document
decoyField.isContentEditable = true
body.children.unshift(decoyField)
VN.focusComposerNormal()
assert.equal(VN.composerCaret().index, 5, 'the composer that holds the focus is the one the keys read')
body.children.splice(body.children.indexOf(decoyField), 1)
decoyField.parentElement = null

// The dock's own controls sit inside the same card as the editor, so a control there
// is not "outside the box": a send from it still ends insert mode. The session mark
// belongs to this block, because the send block above took its own away.
const machineCard = new FakeElement('div')
machineCard.ownerDocument = document
machineCard.setAttribute('data-composer-card', '')
const machineDock = new FakeElement('div')
machineDock.ownerDocument = document
machineDock.setAttribute('data-composer-dock', '')
body.children.splice(body.children.indexOf(composer), 1)
machineCard.children = [composer, machineDock]
composer.parentElement = machineCard
machineDock.parentElement = machineCard
machineCard.parentElement = body
body.children.push(machineCard)
const dockSession = add('div', { 'data-conversation-session': 'session:dock' })
inputMachine.setPhase('plain')
VN.focusComposerNormal()
assert.equal(inputMachine.listeners.length, 1, 'the session with a card open is subscribed to')
fireKey({ key: 'i', code: 'KeyI' })
assert.equal(state.mode, 'insert', 'i is how the box is typed in, in a card')
machineDock.focus()
inputMachine.setPhase('sending')
assert.equal(state.mode, 'normal', 'a send with a control in the card focused still ends insert')
body.children.splice(body.children.indexOf(machineCard), 1)
body.children.push(composer)
composer.parentElement = body
machineCard.children = []
machineDock.children = []
body.children.splice(body.children.indexOf(dockSession), 1)
dockSession.parentElement = null
VN.focusComposerNormal()

setDraft('alpha\nbeta')
machineText = 'alpha\nbeta'
machineCaret = 1
machineRev = 1
VN.setComposerCaret(1)
machineCalls.length = 0
fireKey({ key: 'd', code: 'KeyD' })
fireKey({ key: 'd', code: 'KeyD' })
assert.deepEqual(
  [machineCalls[0].start, machineCalls[0].end],
  [0, 6],
  'dd takes the line with its break, in the editor',
)
assert.equal(machineText, 'beta', 'leaving the line below as the draft')
assert.equal(state.lastAction, 'deleted 6 · alpha⏎', 'and reads the same as the fallback path')

// A refusal is reported rather than worked around: a revision the edit no longer
// matches cannot be repaired with a DOM write, which the editor would revert.
machineRefuses = true
machineCalls.length = 0
execCommands.length = 0
fireKey({ key: 'x', code: 'KeyX' })
assert.equal(machineCalls.length, 1, 'x still asks the editor once')
assert.equal(execCommands.length, 0, 'and does not fall back to the DOM when the editor refuses')

// With no machine armed, the DOM path is the fallback — and a caret at the end of a
// text run has to read as the end of the draft, not as its start.
machineArmed = false
machineRefuses = false
setDraft('the quick brown fox')
placeDraftCaret(19)
VN.focusComposerNormal()
assert.equal(VN.composerCaret().index, 19, 'a caret at the end of a run reads as the end of the draft')
execCommands.length = 0
VN.setComposerCaret(18)
fireKey({ key: 'x', code: 'KeyX' })
assert.equal(execCommands.join(','), 'delete', 'and with no machine the DOM path still deletes')

// The ring is the entry box, not the whole card. The card also holds the dock with
// the model and access controls, and a ring around the card drew a box around those.
const ringCard = new FakeElement('div')
ringCard.setAttribute('data-composer-card', '')
const ringEntry = new FakeElement('div')
const ringDock = new FakeElement('div')
ringDock.setAttribute('data-composer-dock', '')
ringCard.children = [ringEntry, ringDock]
ringEntry.children = [composer]
ringDock.children = []
composer.parentElement = ringEntry
ringEntry.parentElement = ringCard
ringDock.parentElement = ringCard
body.children.splice(body.children.indexOf(composer), 1)
ringCard.parentElement = body
body.children.push(ringCard)
VN.focusComposerNormal()
assert.equal(ringCard.getAttribute('data-vimnav-focus'), null, 'the card, with the dock inside it, wears no ring')
assert.equal(ringEntry.getAttribute('data-vimnav-focus'), 'composer', 'the entry box around the editor does')
assert.equal(composer.getAttribute('data-vimnav-focus'), null, 'and the editor inside it does not')

// The other shape: the dock sits inside the same wrapper as the editor, so the ring
// has to stop at the editor itself rather than box the controls in with it.
const nestedCard = new FakeElement('div')
nestedCard.setAttribute('data-composer-card', '')
const nestedPanel = new FakeElement('div')
const nestedDock = new FakeElement('div')
nestedDock.setAttribute('data-composer-dock', '')
nestedPanel.children = [composer, nestedDock]
nestedDock.children = []
nestedCard.children = [nestedPanel]
ringEntry.children = []
ringDock.children = []
body.children.splice(body.children.indexOf(ringCard), 1)
body.children.push(nestedCard)
composer.parentElement = nestedPanel
nestedPanel.parentElement = nestedCard
nestedDock.parentElement = nestedPanel
nestedCard.parentElement = body
VN.focusComposerNormal()
assert.equal(nestedPanel.getAttribute('data-vimnav-focus'), null, 'a wrapper holding the dock wears no ring')
assert.equal(composer.getAttribute('data-vimnav-focus'), 'composer', 'the editor inside it wears the ring instead')
nestedCard.children = []
nestedPanel.children = []
body.children.splice(body.children.indexOf(nestedCard), 1)
body.children.push(composer)
composer.parentElement = body

// A plain field has no paragraphs to walk, so the motions read and write its
// selection instead. This is the fallback path, not the one the app uses.
composer.removeAttribute('data-composer-input')
composer.removeAttribute('role')
composer.isContentEditable = false
const field = add('textarea', { 'data-composer-input': '' })
field.value = 'abcdef'
field.selectionStart = 0
field.selectionEnd = 0
field.setSelectionRange = (start, end) => {
  field.selectionStart = start
  field.selectionEnd = end
}
selection.removeAllRanges()
VN.focusComposerNormal()
assert.equal(VN.composerDraft().text, 'abcdef', 'the draft is read from the field value')
assert.equal(VN.composerCaret().index, 0, 'and the cursor from its selection')
fireKey({ key: 'l', code: 'KeyL' })
assert.equal(field.selectionStart, 1, 'l moves the field caret')
fireKey({ key: '$', code: 'Digit4' })
assert.equal(field.selectionStart, 6, '$ is the end of the line')
VN.setComposerCaret(1)
fireKey({ key: 'x', code: 'KeyX' })
assert.equal(field.value, 'acdef', 'x deletes the character under the cursor in a plain field')
assert.equal(field.selectionStart, 1, 'leaving the caret where the deletion happened')

// Put the contenteditable back, because the render checks below need it. Removing a
// focused element takes the focus with it in a browser, so the fake gives it up too,
// and the field stops answering for the composer's own attribute.
field.blur()
field.removeAttribute('data-composer-input')
field.parentElement = null
body.children = body.children.filter((node) => node !== field)
composer.setAttribute('data-composer-input', '')
composer.setAttribute('role', 'textbox')
composer.isContentEditable = true
setDraft('')

/* ------------------------------------------------------------------ *
 * One ring, on the window that has the keys.
 *
 * The row cursor and the composer ring are different markers, and both used to
 * be drawn at the same time: the row is remembered while the session holds the
 * keys, so the list wore a ring it was not answering for.
 * ------------------------------------------------------------------ */

assert.match(
  styleNodes[0].textContent,
  /body\[data-vimnav-region='left'\] \[data-vimnav-current\]/,
  'the row cursor is drawn only while a column has the keys',
)

setDraft('')
state.suspended = false
state.mode = 'normal'
VN.focusComposerNormal()
assert.equal(body.getAttribute('data-vimnav-region'), 'session', 'the body names the window that has the keys')
assert.equal(composer.getAttribute('data-vimnav-focus'), 'composer', 'and the box wears the ring for it')

fireKey({ key: 'h', code: 'KeyH', ctrlKey: true })
for (const r of document.querySelectorAll('[role="treeitem"],[role="tab"]')) {
}
assert.equal(state.region, 'left', 'Ctrl-h is the list')
assert.equal(body.getAttribute('data-vimnav-region'), 'left', 'and the name follows the keys there')
assert.equal(composer.getAttribute('data-vimnav-focus'), null, 'so the box gives its ring up')
assert.ok(
  document.querySelector('[data-vimnav-current]') !== null,
  'while the row keeps the cursor that Ctrl-l will return to',
)

fireKey({ key: 'l', code: 'KeyL', ctrlKey: true })
assert.equal(state.region, 'session', 'Ctrl-l comes back to the session')
assert.equal(body.getAttribute('data-vimnav-region'), 'session', 'and the body names the session again')
assert.equal(composer.getAttribute('data-vimnav-focus'), 'composer', 'with the ring back on the box')

// The ring belongs on the box the user types in, which is a section of the card
// rather than the card itself: the app puts `data-composer-card` on the frame that
// holds the editor, the dock and the attachment row, and a ring around all of that
// drew a box around the model and access controls as well.
const composerCard = new FakeElement('div', { 'data-composer-card': '' })
composerCard.ownerDocument = document
body.appendChild(composerCard)
composerCard.appendChild(composer)
VN.focusComposerNormal()
assert.equal(
  composer.getAttribute('data-vimnav-focus'),
  'composer',
  'a card that holds the editor directly rings the editor',
)
assert.equal(composerCard.hasAttribute('data-vimnav-focus'), false, 'and never the card around it')
body.appendChild(composer)
body.children.splice(body.children.indexOf(composerCard), 1)
composerCard.parentElement = null
VN.focusComposerNormal()
assert.equal(composer.getAttribute('data-vimnav-focus'), 'composer', 'and the ring is back on the box')

suspend('test')
assert.equal(body.getAttribute('data-vimnav-region'), null, 'and off takes the name away with the rest')
startLayer()

/* ---------------------------------------------------------------- *
 * The draft as a buffer: a block cursor, counts, operators, and the
 * Enter that sends and does not send.
 * ---------------------------------------------------------------- */

// The cursor is a block over a character and a caret past the last one, because
// a collapsed range has no glyph to cover and has to fall back to a line.
setDraft('the quick brown fox')
VN.setComposerCaret(0)
VN.focusComposerNormal()
const blockBar = VN.composerBarElement()
assert.equal(blockBar.getAttribute('data-vimnav-caret-shape'), 'block', 'a cursor over a character is a block')
assert.equal(blockBar.style.getPropertyValue('width'), '8px', 'as wide as the character it covers')
assert.equal(blockBar.style.getPropertyValue('left'), '10px', 'and it starts at that character')
fireKey({ key: '$', code: 'Digit4' })
assert.equal(blockBar.getAttribute('data-vimnav-caret-shape'), 'bar', 'past the last character there is nothing to cover')
assert.equal(blockBar.style.getPropertyValue('width'), '2px', 'so the cursor is a caret there')

// A count is typed before the motion and repeats it.
setDraft('alpha beta gamma')
VN.setComposerCaret(0)
VN.focusComposerNormal()
fireKey({ key: '2', code: 'Digit2' })
assert.equal(state.lastAction, '2…', 'a count shows in the pill while it is being typed')
fireKey({ key: 'w', code: 'KeyW' })
assert.equal(VN.composerCaret().index, 11, '2w is two words along')
fireKey({ key: '0', code: 'Digit0' })
fireKey({ key: 'w', code: 'KeyW' })
assert.equal(VN.composerCaret().index, 6, 'and 0 is a motion of its own rather than a count')

// A count is held until a key claims it, and a key that falls through ends it.
fireKey({ key: '2', code: 'Digit2' })
assert.equal(state.count, '2', 'a count is held while it is being typed')
fireKey({ key: '?', code: 'Slash' })
assert.equal(state.count, '', 'and a key the composer does not claim ends the half-typed command')

// A count takes that many characters with x.
setDraft('alpha beta')
VN.setComposerCaret(0)
VN.focusComposerNormal()
fireKey({ key: '3', code: 'Digit3' })
fireKey({ key: 'x', code: 'KeyX' })
assert.equal(draftText.data, 'ha beta', '3x takes three characters')
fireKey({ key: 'x', code: 'KeyX' })
assert.equal(draftText.data, 'a beta', 'and the count is gone, so the next x takes one')

// x, X, ~ and r each change one character.
setDraft('alpha beta')
VN.setComposerCaret(6)
VN.focusComposerNormal()
fireKey({ key: 'X', code: 'KeyX' })
assert.equal(draftText.data, 'alphabeta', 'X takes the character before the cursor')
assert.equal(VN.composerCaret().index, 5, 'and the cursor steps back with it')
fireKey({ key: '~', code: 'Backquote' })
assert.equal(draftText.data, 'alphaBeta', '~ swaps the case of the character under the cursor')
assert.equal(VN.composerCaret().index, 6, 'and steps past it')
fireKey({ key: 'r', code: 'KeyR' })
assert.equal(state.lastAction, 'r…', 'r waits for the character to put there')
fireKey({ key: 'z', code: 'KeyZ' })
assert.equal(draftText.data, 'alphaBzta', 'and the very next key replaces the character')

// dd on the first of two lines takes the line and its break, which is what
// makes a line a line rather than a run of characters.
setDraft('alpha\nbeta')
VN.setComposerCaret(1)
VN.focusComposerNormal()
fireKey({ key: 'd', code: 'KeyD' })
fireKey({ key: 'd', code: 'KeyD' })
assert.equal(state.lastAction, 'deleted 6 · alpha⏎', 'dd takes the line with its break')
assert.equal(VN.composerDraft().text, 'beta', 'and leaves the line below as the draft')

// y takes a span into the register, and p puts it down after the cursor.
setDraft('alpha beta')
VN.setComposerCaret(0)
VN.focusComposerNormal()
fireKey({ key: 'y', code: 'KeyY' })
assert.equal(state.lastAction, 'y…', 'y waits for a motion')
fireKey({ key: 'e', code: 'KeyE' })
assert.equal(state.lastAction, 'yanked 5 · alpha', 'ye yanks to the end of the word and says what it took')
assert.equal(draftText.data, 'alpha beta', 'yanking changes nothing')
assert.equal(VN.composerCaret().index, 0, 'and leaves the cursor where it was')
VN.setComposerCaret(5)
fireKey({ key: 'p', code: 'KeyP' })
assert.equal(draftText.data, 'alpha alphabeta', 'p puts the register down after the cursor')
assert.equal(VN.composerCaret().index, 11, 'and leaves the cursor on the last character it put there')

// A half-typed command belongs to the mode it was typed in.
setDraft('alpha beta')
VN.setComposerCaret(0)
VN.focusComposerNormal()
fireKey({ key: 'd', code: 'KeyD' })
assert.equal(state.op, 'd', 'd waits for a motion')
document.activeElement = composer
fireDocument('pointerdown', composer)
assert.equal(state.mode, 'insert', 'a click into the box starts typing')
assert.equal(state.op, '', 'and the half-typed command does not follow it there')
fireKey({ key: 'Escape', code: 'Escape', target: composer })
assert.equal(state.mode, 'normal', 'Esc comes back to normal')
fireKey({ key: 'x', code: 'KeyX' })
assert.equal(draftText.data, 'lpha beta', 'so the next command is read on its own')

// C-k leaves it behind too, because the messages are another window.
setDraft('alpha beta')
VN.setComposerCaret(0)
VN.focusComposerNormal()
fireKey({ key: 'd', code: 'KeyD' })
fireKey({ key: 'k', code: 'KeyK', ctrlKey: true })
assert.equal(state.focus, 'transcript', 'C-k goes up to the messages')
assert.equal(state.op, '', 'and a half-typed command stays in the box it was typed in')
fireKey({ key: 'j', code: 'KeyJ', ctrlKey: true })
assert.equal(state.focus, 'composer', 'C-j comes back to the box')
fireKey({ key: 'x', code: 'KeyX' })
assert.equal(draftText.data, 'lpha beta', 'where the next command is read on its own')

// And the panic switch takes it too.
VN.focusComposerNormal()
fireKey({ key: 'd', code: 'KeyD' })
suspend('test')
assert.equal(state.op, '', 'a pause leaves nothing half-typed behind')
startLayer()

// dd is linewise, c leaves the keys typing, and u asks the editor to undo.
setDraft('alpha beta')
VN.setComposerCaret(2)
VN.focusComposerNormal()
fireKey({ key: 'd', code: 'KeyD' })
assert.equal(state.lastAction, 'd…', 'd waits for a motion')
fireKey({ key: 'd', code: 'KeyD' })
assert.equal(draftText.data, '', 'dd takes the whole line')
assert.equal(state.lastAction, 'deleted 10 · alpha beta', 'and says how much it took')
fireKey({ key: 'u', code: 'KeyU' })
assert.equal(state.lastAction, 'undo', 'u asks the editor to step its own history back')
setDraft('alpha beta')
VN.setComposerCaret(0)
VN.focusComposerNormal()
fireKey({ key: 'c', code: 'KeyC' })
fireKey({ key: 'w', code: 'KeyW' })
assert.equal(draftText.data, 'beta', 'cw takes the word and the space after it')
assert.equal(state.mode, 'insert', 'and c leaves the keys typing')
assert.equal(state.focus, 'composer', 'in the input box')

// Enter over the input box sends, and only from the input box.
inputMachine.reset()
setDraft('a message to send')
// An earlier block detaches the conversation fixture on purpose, so this block
// brings its own session mark: the composer's session is read from the mark the
// app writes on the centre column.
const enterSession = add('div', { 'data-conversation-session': 'session:enter' })
VN.focusComposerNormal()
assert.equal(state.mode, 'normal', 'the input box holds the keys in normal mode')
composer.dispatched.length = 0
const sentBefore = composer.sentKeys.length
fireKey({ key: 'Enter', code: 'Enter' })
assert.equal(state.lastAction, 'sent', 'Enter hands the message to the composer')
assert.equal(composer.dispatched.join(','), 'keydown', 'by dispatching exactly one key event, never two')
assert.equal(composer.sentKeys.length, sentBefore + 1, 'and the dispatch is the composer own Enter')
assert.equal(composer.sentKeys[sentBefore].key, 'Enter', 'with the key the editor sends on')
assert.equal(state.mode, 'normal', 'the mode waits for the session to claim the submission')

// The messages keep their own Enter: sending is the input box's alone.
composer.dispatched.length = 0
VN.focusTranscript()
assert.equal(state.focus, 'transcript', 'the keys are on the messages')
fireKey({ key: 'Enter', code: 'Enter' })
assert.equal(composer.dispatched.length, 0, 'Enter over the messages never sends the draft')

// An empty draft has nothing to hand over.
VN.focusComposerNormal()
setDraft('')
composer.dispatched.length = 0
fireKey({ key: 'Enter', code: 'Enter' })
assert.equal(state.lastAction, 'nothing to send', 'an empty draft does not go anywhere')
assert.equal(composer.dispatched.length, 0, 'and nothing is dispatched')

body.children.splice(body.children.indexOf(enterSession), 1)
enterSession.parentElement = null
inputMachine.reset()
suspend('test')
startLayer()

for (const entry of [hud, hints, help]) {
  const tree = entry.component({ useVimNavState: () => state })
  const nodes = []
  collectComponents(tree, nodes)
  for (const node of nodes) node.type(node.props)
  rendered.push(entry.options.id)
}
suspend('test')
assert.equal(state.suspended, true, 'the layer ends the test suspended, which is its only off')

assert.equal(state.ready, true, 'the layer reports itself ready')

console.log('client.js smoke test passed: module id, injection, hud/hint/help/leap overlay registration,')
console.log('the mode badge in the composer dock and its OFF reading while suspended,')
console.log('the one-line translucent pill and its absence in a quiet normal mode,')
console.log('cursor rule in the document, always-on normal mode, row cursor, workspace folding in place,')
console.log('Enter and label leaving the layer, the leap with filter, marks and history,')
console.log('columns and their Ctrl chords, one ring on the window that has the keys,')
console.log('normal and insert modes with the caret hidden in normal,')
console.log('the two places i refuses to guess: a cursor outside the list, a field the app opened,')
console.log('Ctrl-j/Ctrl-k between the input box and the messages, a click into a field becoming insert,')
console.log('i making a session in the sidebar, session j/k scrolling,')
console.log('the keys following the user into a conversation, Esc stepping insert to normal to off,')
console.log('mapped keys winning over a focused text field, Esc, transcript scroll,')
console.log('the Vim cursor in the composer: its motions, its block, and the send that ends insert,')
console.log('the draft edited like a buffer: operators with motions, counts, the register, o/O and u/C-r,')
console.log('the session search that reaches a title behind a fold and opens it by id,')
console.log(`and component render (${rendered.join(', ')}, ${state.rowsLabel}).`)
