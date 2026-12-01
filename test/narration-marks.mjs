// Unit tests for the narration row-marks decision.
//
// The decision is pure DOM bookkeeping, so it is tested against a fake DOM with
// the same shape the host produces: one flat list of turn nodes where a turn's
// response rows appear in order and the reply is always the last of them. This
// is the regression guard for the streaming flicker: the trailing row of a live
// turn must never be marked, because that row is the reply being written.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const clientPath = new URL('../lib/client.js', import.meta.url)
const source = readFileSync(clientPath, 'utf8')
assert.ok(source.includes('window.__ModuleLoader__.load('), 'client bundle must be a ModuleLoader bundle')

const loaded = []
globalThis.window = { __ModuleLoader__: { load: (entry) => loaded.push(entry) } }
await import(clientPath.href)
const entry = loaded[0]

/** Minimal element: enough of the DOM surface the decision touches. */
function makeRow({ turn, kind = 'assistant-step', part = 'response', member = null }) {
  const attrs = new Map()
  attrs.set('data-chat-turn', String(turn))
  attrs.set('data-chat-flow-kind', kind)
  attrs.set('data-chat-group-part', part)
  if (member !== null) attrs.set('data-turn-process-member', member)
  return {
    getAttribute: (name) => (attrs.has(name) ? attrs.get(name) : null),
    hasAttribute: (name) => attrs.has(name),
    setAttribute: (name, value) => { attrs.set(name, value) },
    removeAttribute: (name) => { attrs.delete(name) },
  }
}

/** Install a fake document that answers the turn-node query. */
function withRows(rows, run) {
  const previous = globalThis.document
  globalThis.document = {
    querySelectorAll: (selector) => {
      if (selector === '[data-chat-turn]') return rows
      if (selector === '[data-interim-narration-note]') return rows.filter((r) => r.hasAttribute('data-interim-narration-note'))
      return []
    },
  }
  try {
    run()
  } finally {
    globalThis.document = previous
  }
}

/** Build the module exports with just enough React for the factory to run. */
function buildExports() {
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('Fragment'),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: (factory) => factory(),
    useCallback: (fn) => fn,
    useRef: (value) => ({ current: value }),
    useSyncExternalStore: () => undefined,
  }
  return entry.factory((name) => {
    if (name === 'react') return react
    throw new Error(`unexpected client require: ${name}`)
  })
}

const NOTE = 'data-interim-narration-note'

const mod = buildExports()
const sync = mod.__syncNarrationMarks
const noteAttr = mod.__narrationNoteAttr
assert.equal(noteAttr, NOTE, 'the mark attribute name must stay stable')
assert.equal(typeof sync, 'function', 'the decision must be exported for testing')

/** Rows of a turn that is still streaming: nothing may be marked yet as settled. */
{
  const rows = [
    makeRow({ turn: 1, member: 'true' }),
    makeRow({ turn: 1, member: 'true' }),
    makeRow({ turn: 1, member: 'true' }),
  ]
  withRows(rows, () => {
    sync()
    assert.equal(rows[0].getAttribute(noteAttr), '1', 'an earlier note may be styled while streaming')
    assert.equal(rows[1].getAttribute(noteAttr), '1', 'an earlier note may be styled while streaming')
    assert.equal(rows[2].hasAttribute(noteAttr), false, 'the trailing row of a live turn is the reply being written')
  })
}

/** A single response row in a live turn: the reply itself, never a note. */
{
  const rows = [makeRow({ turn: 2, member: 'true' })]
  withRows(rows, () => {
    sync()
    assert.equal(rows[0].hasAttribute(noteAttr), false, 'a lone streaming row must not be styled')
  })
}

/** The settled turn: every process row is a note, the answer row is not. */
{
  const rows = [
    makeRow({ turn: 3, member: 'true' }),
    makeRow({ turn: 3, member: 'true' }),
    makeRow({ turn: 3, member: null }),
  ]
  withRows(rows, () => {
    sync()
    assert.equal(rows[0].getAttribute(noteAttr), '1')
    assert.equal(rows[1].getAttribute(noteAttr), '1')
    assert.equal(rows[2].hasAttribute(noteAttr), false, 'the reply never carries the note mark')
  })
}

/** An earlier turn's answer must not settle a later turn that is still live. */
{
  const rows = [
    makeRow({ turn: 4, member: 'true' }),
    makeRow({ turn: 4, member: null }),
    makeRow({ turn: 5, member: 'true' }),
  ]
  withRows(rows, () => {
    sync()
    assert.equal(rows[0].getAttribute(noteAttr), '1', 'settled turn keeps its note marks')
    assert.equal(rows[1].hasAttribute(noteAttr), false)
    assert.equal(rows[2].hasAttribute(noteAttr), false, 'the live turn must be judged on its own rows')
  })
}

/** Reasoning rows are ignored: only response rows carry the visual distinction. */
{
  const rows = [
    makeRow({ turn: 6, part: 'reasoning', member: 'true' }),
    makeRow({ turn: 6, member: 'true' }),
    makeRow({ turn: 6, member: null }),
  ]
  withRows(rows, () => {
    sync()
    assert.equal(rows[0].hasAttribute(noteAttr), false, 'reasoning rows are not narration notes')
    assert.equal(rows[1].getAttribute(noteAttr), '1')
  })
}

/** Marks are retracted when a row turns out to be the answer after all. */
{
  const rows = [
    makeRow({ turn: 7, member: 'true' }),
    makeRow({ turn: 7, member: 'true' }),
  ]
  withRows(rows, () => {
    sync()
    assert.equal(rows[1].hasAttribute(noteAttr), false)
    // The trailing row settles as the answer: the earlier one stays a note.
    rows[1].removeAttribute('data-turn-process-member')
    sync()
    assert.equal(rows[0].getAttribute(noteAttr), '1')
    assert.equal(rows[1].hasAttribute(noteAttr), false)
  })
}

console.log('narration marks: all assertions passed')
