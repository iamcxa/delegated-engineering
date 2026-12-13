import test from 'node:test'
import assert from 'node:assert/strict'
import { cardChips, prerequisites } from './tech-tree.mjs'
import { addDependency } from './product-map.mjs'
import { Unpublished, chainOf, listRows, openBlockers, pathOf, runBatch, undoBatch, viewCounts, viewRows } from './blueprint-list.mjs'

const card = (id, text, state = null) => ({ id, text, state })
const model = () => ({
  title: 'Greenhouse',
  cards: [
    card('o1', '園丁｜Greens'), card('o2', 'Stall'),
    card('b1', 'Beds'), card('b2', 'Pump'),
    card('s1', 'Order seeds', 'person-observed'), card('s2', 'Fill trays', 'agent-observed'), card('s3', 'Water', 'waiting'),
    card('s4', 'Lamps', 'in-progress'), card('s5', 'Doors'), card('s6', 'Sign'),
  ],
  placements: [
    ['star', 'o1'], ['star', 'o2'], ['o1', 'b1'], ['o1', 'b2'], ['b1', 's1'], ['b1', 's2'], ['b1', 's3'], ['b2', 's4'], ['b2', 's5'], ['o2', 's6'],
  ].map(([board, c], i) => ({ board, card: c, rank: i })),
  // b2 waits for s2 (inherited by s4 and s5); s5 waits for s4 directly.
  dependencies: [{ blocker: 's2', blocked: 'b2' }, { blocker: 's4', blocked: 's5' }],
})

test('rows come in board order with parent, role and open blockers', () => {
  const m = model()
  const rows = listRows(m)
  assert.deepEqual(rows.map(r => r.id), ['o1', 'b1', 's1', 's2', 's3', 'b2', 's4', 's5', 'o2', 's6'])
  const s5 = rows.find(r => r.id === 's5')
  assert.equal(s5.parentTitle, 'Pump')
  assert.equal(s5.role, '園丁')
  assert.equal(s5.blockers, 2)
  assert.equal(rows.find(r => r.id === 's6').role, '')
  assert.equal(rows.find(r => r.id === 's1').blockers, 0)
})

test('three views hold the bottom-level cards the chips name', () => {
  const m = model()
  const chips = cardChips(m)
  const rows = listRows(m, chips)
  assert.deepEqual(viewRows(rows, 'waiting').map(r => r.id), ['s2', 's3'])
  assert.deepEqual(viewRows(rows, 'ready').map(r => r.id), ['s6'])
  assert.equal(viewRows(rows, 'all').length, 10)
  assert.deepEqual(viewCounts(rows), { waiting: 2, ready: 1, all: 10 })
  assert.deepEqual(viewRows(rows, 'all', 'FILL').map(r => r.id), ['s2'])
})

test('the chain is exactly what prerequisites returns, inherited blockers included', () => {
  const m = model()
  const chips = cardChips(m)
  const { chain, notDone, direct, inherited, waiting } = chainOf(m, chips, 's5')
  const lib = prerequisites(m, ['s5'])
  assert.deepEqual([...chain].sort(), [...lib.ranked, ...lib.done].map(e => e.card).sort())
  assert.deepEqual(chain.sort(), ['s2', 's4'])
  assert.deepEqual(notDone.sort(), ['s2', 's4'])
  assert.deepEqual(direct, ['s4'])
  assert.deepEqual(inherited, ['s2'])
  assert.deepEqual(chainOf(m, chips, 's2').waiting, ['b2'])
  assert.deepEqual(waiting, [])
  assert.deepEqual(openBlockers(m, chips, 's1'), { direct: [], inherited: [] })
})

test('an inherited blocker that waits on the card is not counted, as prerequisites excludes it', () => {
  // x waits on leaf, and leaf sits under p, which x blocks. prerequisites ranks only z, so the row counts one blocker.
  const m = {
    title: 'Inherited',
    cards: ['p', 'b', 'leaf', 'other', 'x', 'z'].map(id => ({ id, text: id, type: 'slice', state: null })),
    placements: [['star', 'p'], ['p', 'b'], ['b', 'leaf'], ['b', 'other'], ['b', 'x'], ['b', 'z']].map(([board, card], rank) => ({ board, card, rank: rank + 1 })),
    dependencies: [],
  }
  addDependency(m, 'x', 'p')
  addDependency(m, 'leaf', 'x')
  addDependency(m, 'z', 'leaf')
  const chips = cardChips(m)
  assert.deepEqual(prerequisites(m, ['leaf']).ranked.map(e => e.card), ['z'])
  assert.deepEqual(openBlockers(m, chips, 'leaf'), { direct: ['z'], inherited: [] })
  assert.equal(listRows(m, chips).find(r => r.id === 'leaf').blockers, 1)
})

test('an inherited blocker that does not wait on the card still counts beside the direct ones', () => {
  const m = model()
  const chips = cardChips(m)
  assert.deepEqual(openBlockers(m, chips, 's5'), { direct: ['s4'], inherited: ['s2'] })
  assert.equal(listRows(m, chips).find(r => r.id === 's5').blockers, 2)
})

test('a batch keeps a card whose save persisted but whose publish failed, so undo restores it', async () => {
  const batch = await runBatch(['a', 'b', 'c'], async id => {
    if (id === 'b') throw new Unpublished(new Error('503'), { before: 'waiting', saved: { card: 'b', text: 't-b', revision: 3 } })
    return { before: 'agent-observed', saved: { card: id, text: `t-${id}`, revision: 2 } }
  })
  assert.deepEqual(batch.written.map(w => w.card), ['a', 'b'])
  assert.equal(batch.stopped.card, 'b')
  assert.equal(batch.stopped.persisted, true)
  assert.equal(batch.stopped.error.message, '503')
  const sent = []
  const undone = await undoBatch(batch.written, async entry => { sent.push([entry.card, entry.before, entry.saved.revision]) })
  assert.deepEqual(sent, [['a', 'agent-observed', 2], ['b', 'waiting', 3]])
  assert.deepEqual(undone.restored, ['a', 'b'])
})

test('path is the titles above the card, without the star', () => {
  assert.deepEqual(pathOf(model(), 's4'), ['Greens', 'Pump'])
  assert.deepEqual(pathOf(model(), 'o2'), [])
})

test('a batch writes in order, stops at the first refusal and names it', async () => {
  const calls = []
  const seen = []
  const result = await runBatch(['a', 'b', 'c', 'd'], async id => {
    calls.push(id)
    if (id === 'c') throw Object.assign(new Error('conflict'), { code: 'conflict' })
    return { before: 'agent-observed', saved: { card: id, text: id, revision: 5 } }
  }, (n, total) => seen.push([n, total]))
  assert.deepEqual(calls, ['a', 'b', 'c'])
  assert.deepEqual(result.written.map(w => w.card), ['a', 'b'])
  assert.equal(result.stopped.card, 'c')
  assert.equal(result.stopped.error.code, 'conflict')
  assert.deepEqual(seen, [[0, 4], [1, 4], [2, 4]])
})

test('a finished batch reports all of them done', async () => {
  const seen = []
  const result = await runBatch(['a', 'b'], async id => ({ before: 'waiting', saved: { card: id, text: id, revision: 2 } }), (n, t) => seen.push([n, t]))
  assert.equal(result.stopped, null)
  assert.deepEqual(seen.at(-1), [2, 2])
})

test('undo restores only what was written, with each write’s revision', async () => {
  const batch = await runBatch(['a', 'b', 'c'], async id => {
    if (id === 'c') throw new Error('x')
    return { before: id === 'a' ? 'agent-observed' : 'waiting', saved: { card: id, text: `t-${id}`, revision: id === 'a' ? 7 : 9 } }
  })
  const sent = []
  const undone = await undoBatch(batch.written, async entry => { sent.push([entry.card, entry.before, entry.saved.revision, entry.saved.text]) })
  assert.deepEqual(sent, [['a', 'agent-observed', 7, 't-a'], ['b', 'waiting', 9, 't-b']])
  assert.deepEqual(undone.restored, ['a', 'b'])
  assert.equal(undone.stopped, null)
  const refused = await undoBatch(batch.written, async entry => { if (entry.card === 'a') throw new Error('stale') })
  assert.equal(refused.stopped.card, 'a')
})
