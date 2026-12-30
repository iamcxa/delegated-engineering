import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageId, placementId, project, shapeId, star } from './product-map.mjs'
import { faces, readRecord } from './timeline.mjs'
import { testEditor } from './test-editor.mjs'

const goals = ['old-a', 'run-a', 'old-b', 'run-b', 'old-c']
const model = {
  title: 'Sample', schema_version: 2,
  cards: [...goals.map((id) => ({ id, text: id, state: null, goal: { run: id.startsWith('run') ? 'running' : 'aside' } })), { id: 'loose', text: 'loose', state: null }],
  placements: goals.map((card, at) => ({ board: star, card, rank: at + 1 })),
}
const shape = (card) => shapeId(placementId(star, card))

async function board() {
  const { columnOf, columnsOf, isFolded, landing, lineUnder, orderAfter, unplacedPlaces } = await import('../server/client/columns.ts')
  const columns = { columnOf, columnsOf, isFolded, landing, lineUnder, orderAfter, unplacedPlaces }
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

test('a goal stays in sight until something under it was taken or worked on, or he set it aside', async () => {
  const under = (id, extra) => ({ cards: [{ id, text: id, state: null }, { id: `${id}-bet`, text: 'Bet', state: 'not-started', ...extra }], placements: [{ board: star, card: id }, { board: id, card: `${id}-bet` }] })
  const parts = [under('begun', { state: 'in-progress' }), under('done', { state: 'done' }), under('new'), { cards: [{ id: 'empty', text: 'empty', state: null }, { id: 'aside', text: 'aside', state: null, goal: { run: 'aside' } }], placements: ['empty', 'aside'].map((card) => ({ board: star, card })) }]
  const model = { title: 'Sample', schema_version: 2, cards: parts.flatMap(({ cards }) => cards), placements: parts.flatMap(({ placements }) => placements) }
  const seen = faces(readRecord(model), '2030-01-01')
  assert.deepEqual(['begun', 'done', 'new', 'empty', 'aside'].filter((goal) => seen[goal].inSight), ['new', 'empty'])
})

test('the line he writes on has room of its own between the bets and the older ones, and its row stays when it closes', async () => {
  const { columns, own, editor } = await board()
  const { levelsOf } = await import('../server/client/levels.ts')
  const bets = { title: 'Sample', schema_version: 2, cards: ['run-a', 'bet-a', 'bet-b'].map((id) => ({ id, text: id, state: null })), placements: [[star, 'run-a'], ['run-a', 'bet-a'], ['run-a', 'bet-b']].map(([board, card]) => ({ board, card })) }
  editor.store.mergeRemoteChanges(() => editor.store.put(project(bets, new Map())))
  own.faces.set({ 'bet-a': { look: 'open', lines: [] }, 'bet-b': { look: 'older', lines: [] } })
  const at = () => { const { add, line, items } = columns.columnOf(editor, 'run-a'); return [add, line.y, items[1].slot] }
  assert.equal(at()[0], undefined)
  const { way, shown } = levelsOf(editor)
  way.set([pageId(star), pageId('run-a')])
  shown.set(levelsOf(editor).laid.get())
  const [add, line, older] = at()
  assert.ok(add >= 100 && line > add && older > line)
  const under = (card) => columns.lineUnder(editor, shapeId(placementId('run-a', card)))
  assert.deepEqual([under('bet-a'), under('bet-b')], ['first', undefined])
  own.line.set({ board: 'run-a', height: 120 })
  const open = at()
  assert.equal(open[0], add)
  assert.ok(open[1] >= add + 120 && open[2] - open[1] === older - line)
})
