import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageId, placementId, project, shapeId, star } from './product-map.mjs'
import { testEditor } from './test-editor.mjs'

test('what is selected is told in reading order, and a drawing with the cards it is about, also in another column', async () => {
  const { inReadingOrder, selectedThings } = await import('../server/client/looking.ts')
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
  assert.deepEqual(selectedThings(editor), [{ card: 'lamp' }, { card: 'bell' }])

  // Reaches 14 beyond the card on every side, and so a little over the next one.
  const box = editor.getShapePageBounds(lamp), ring = 'shape:ring'
  editor.createShape({ id: ring, type: 'frame', x: box.x - 14, y: box.y - 14, props: { w: box.w + 28, h: box.h + 28, name: 'this one' } })
  assert.ok(editor.getShapePageBounds(ring).collides(editor.getShapePageBounds(bell)))
  editor.select(ring)
  const [told] = selectedThings(editor)
  assert.equal(told.text, 'this one')
  assert.deepEqual(told.over, [{ card: 'lamp' }])

  editor.setCurrentPage(pageId('lamp'))
  const to = levelsOf(editor).levels(), away = to[1].x - to[2].x, at = editor.getShapePageBounds(bell).center
  editor.createShape({ id: 'shape:arrow', type: 'arrow', x: 0, y: 0, props: { start: { x: 900, y: 900 }, end: { x: at.x + away, y: at.y } } })
  editor.select('shape:arrow')
  const [arrow] = selectedThings(editor)
  assert.deepEqual([arrow.from, arrow.to], [undefined, { card: 'bell' }])
})
