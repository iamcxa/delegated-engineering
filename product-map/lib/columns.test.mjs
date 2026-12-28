import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageId, placementId, project, shapeId, star } from './product-map.mjs'
import { faces, readRecord } from './timeline.mjs'
import { testEditor } from './test-editor.mjs'

const goals = ['old-a', 'run-a', 'old-b', 'run-b', 'old-c']
const model = {
  title: 'Sample', schema_version: 2,
  cards: [...goals.map((id) => ({ id, text: id, state: null, ...(id.startsWith('run') ? { goal: { run: 'running' } } : {}) })), { id: 'loose', text: 'loose', state: null }],
  placements: goals.map((card, at) => ({ board: star, card, rank: at + 1 })),
}
const shape = (card) => shapeId(placementId(star, card))

async function board() {
  const columns = await import('../server/client/columns.ts')
  const { editor } = await testEditor({ getShapeVisibility: (one, canvas) => columns.isFolded(canvas, one.id) ? 'hidden' : 'inherit' })
  editor.store.mergeRemoteChanges(() => editor.store.put(project(model, new Map())))
  editor.setCurrentPage(pageId(star))
  const own = columns.columnsOf(editor)
  const standing = () => own.goals.get().items.map(({ card }) => card)
  return { editor, columns, own, standing }
}

test('the goals that run stand first and the others fold away, but never the one he went to; without a goal that runs all stand as they are', async () => {
  const { editor, own, standing } = await board()
  assert.deepEqual(standing(), goals)
  own.faces.set(faces(readRecord(model), '2030-01-01'))
  assert.deepEqual(standing(), ['run-a', 'run-b'])
  assert.deepEqual(goals.filter((card) => editor.isShapeHidden(shape(card))), ['old-a', 'old-b', 'old-c'])
  editor.select(shape('old-b'))
  assert.deepEqual(standing(), ['run-a', 'run-b', 'old-b'])
  assert.equal(editor.isShapeHidden(shape('old-b')), false)
  editor.selectNone()
  own.open.set(true)
  assert.deepEqual(standing(), ['run-a', 'run-b', 'old-a', 'old-b', 'old-c'])
})

test('a goal dropped among those that run lands beside its neighbour in the order of all goals, and never across the line', async () => {
  const { columns, own } = await board()
  own.faces.set(faces(readRecord(model), '2030-01-01'))
  own.open.set(true)
  const column = own.goals.get(), at = (card) => column.items.findIndex((item) => item.card === card)
  assert.equal(columns.landing(column, 'run-b', -40), at('run-a'))
  assert.equal(columns.landing(column, 'run-a', 9999), at('run-b'))
  assert.equal(columns.landing(column, 'old-c', -40), at('old-a'))
  assert.deepEqual(columns.orderAfter(column, 'run-b', at('run-a')), ['old-a', 'run-b', 'run-a', 'old-b', 'old-c'])
  assert.deepEqual(columns.orderAfter(column, 'run-a', at('run-b')), ['old-a', 'old-b', 'run-b', 'run-a', 'old-c'])
})

test('cards that no goal holds stand below the goals he sees, folded or not', async () => {
  const { columns, own, editor } = await board()
  own.faces.set(faces(readRecord(model), '2030-01-01'))
  for (const open of [false, true]) {
    own.open.set(open)
    const places = columns.unplacedPlaces(editor)
    assert.equal(places.length, 2)
    for (const { y } of places) assert.ok(y > own.goals.get().end && y < own.goals.get().end + 200)
  }
})

test('the older bets of a goal stand under their line, also when it has no other', async () => {
  const { columns, own, editor } = await board()
  const bets = { title: 'Sample', schema_version: 2, cards: ['run-a', 'bet-a', 'bet-b'].map((id) => ({ id, text: id, state: null })), placements: [[star, 'run-a'], ['run-a', 'bet-a'], ['run-a', 'bet-b']].map(([board, card]) => ({ board, card })) }
  editor.store.mergeRemoteChanges(() => editor.store.put(project(bets, new Map())))
  const line = (looks) => { own.faces.set(Object.fromEntries(Object.entries(looks).map(([card, look]) => [card, { look, lines: [] }]))); return columns.columnOf(editor, 'run-a').line }
  assert.equal(line({ 'bet-a': 'older', 'bet-b': 'older' })?.y, 0)
  assert.ok(line({ 'bet-a': 'open', 'bet-b': 'older' }).y > 0)
  assert.equal(line({ 'bet-a': 'open', 'bet-b': 'open' }), undefined)
})
