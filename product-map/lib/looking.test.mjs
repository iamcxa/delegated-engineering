import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageId, placementId, project, shapeId, star } from './product-map.mjs'
import { testEditor } from './test-editor.mjs'

test('what is selected is told in reading order, and a drawing with the cards it is about, also in another column', async () => {
  const { inReadingOrder, lookOf, selectedThings } = await import('../server/client/looking.ts')
  const { levelsOf } = await import('../server/client/levels.ts')
  const places = { right: { x: 300, y: 4, h: 100 }, below: { x: 0, y: 120, h: 100 }, left: { x: 0, y: 10, h: 20 } }
  assert.deepEqual(inReadingOrder(Object.keys(places), (name) => places[name]), ['left', 'right', 'below'])

  const { editor } = await testEditor()
  const model = { title: 'Sample', schema_version: 2, cards: ['goal', 'lamp', 'bell'].map((id) => ({ id, text: id, state: null })), placements: [[star, 'goal'], ['goal', 'lamp'], ['goal', 'bell']].map(([board, card], at) => ({ board, card, rank: at || 1 })) }
  editor.store.mergeRemoteChanges(() => editor.store.put(project(model, new Map())))
  const { way, laid, shown } = levelsOf(editor), lamp = shapeId(placementId('goal', 'lamp')), bell = shapeId(placementId('goal', 'bell'))
  way.set([star, 'goal', 'lamp'].map(pageId))
  shown.set(laid.get())
  editor.setCurrentPage(pageId('goal'))
  editor.select(bell, lamp)
  assert.deepEqual(selectedThings(editor), [{ card: 'lamp', board: 'goal' }, { card: 'bell', board: 'goal' }])

  // Reaches 14 beyond the card on every side, and so a little over the next one.
  const box = editor.getShapePageBounds(lamp), ring = 'shape:ring'
  editor.createShape({ id: ring, type: 'frame', x: box.x - 14, y: box.y - 14, props: { w: box.w + 28, h: box.h + 28, name: 'this one' } })
  assert.ok(editor.getShapePageBounds(ring).collides(editor.getShapePageBounds(bell)))
  editor.select(ring)
  const [told] = selectedThings(editor)
  assert.equal(told.text, 'this one')
  assert.deepEqual(told.over, [{ card: 'lamp', board: 'goal' }])
  // The words are those the page shows, also of a card that a drawing is about.
  const open = { view: 'board', boards: [star, 'goal'], beside: [], focus: null, targets: [], detail: null, selected: [] }
  const seen = lookOf(editor, open, model.cards.map((card) => ({ ...card, text: `${card.id} as shown` })))
  assert.deepEqual(Object.fromEntries(Object.entries(seen.words).map(([id, { text }]) => [id, text])), { lamp: 'lamp as shown', goal: 'goal as shown' })
  const many = lookOf(editor, { ...open, view: 'list', selected: Array.from({ length: 900 }, (_, at) => ({ card: `c${at}` })) }, Array.from({ length: 900 }, (_, at) => ({ id: `c${at}`, text: '字'.repeat(300), state: null })))
  assert.ok(new Blob([JSON.stringify(many)]).size < 256 * 1024 && many.selected.length > 100)
  assert.equal(many.selected.length + many.left_out, 900)

  // An agent is told of so many at most; what a question is about is counted whole.
  const crowd = Array.from({ length: 210 }, (_, at) => `shape:crowd${at}`)
  editor.createShapes(crowd.map((id, at) => ({ id, type: 'geo', x: 5000 + at * 200, y: 5000 })))
  editor.select(...crowd)
  assert.deepEqual([selectedThings(editor).length, selectedThings(editor, Infinity).length], [200, 210])
  editor.deleteShapes(crowd)

  editor.setCurrentPage(pageId('lamp'))
  const to = levelsOf(editor).levels(), away = to[1].x - to[2].x, at = editor.getShapePageBounds(bell).center
  editor.createShape({ id: 'shape:arrow', type: 'arrow', x: 0, y: 0, props: { start: { x: 900, y: 900 }, end: { x: at.x + away, y: at.y } } })
  editor.select('shape:arrow')
  const [arrow] = selectedThings(editor)
  assert.deepEqual([arrow.from, arrow.to], [undefined, { card: 'bell', board: 'goal' }])
})

test('each view tells the words it draws: the timeline those of its own read of the file, the list those after his yes', async () => {
  const { drawnCards } = await import('../server/client/looking.ts')
  const card = (text, state = null) => ({ id: 'bet', text, state })
  const from = { model: { title: 'Sample', cards: [card('drawn')] }, list: { cards: [card('drawn', 'done')] }, record: { goals: [], bets: [{ ...card('read anew'), status: 'done' }] } }
  assert.deepEqual(['board', 'tree', 'list', 'time'].map((view) => drawnCards(view, from).at(-1)), [card('drawn'), card('drawn'), card('drawn', 'done'), { id: 'bet', text: 'read anew' }])
})
