import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { pageId, placementId, project, shapeId, star } from './product-map.mjs'
import { testEditor } from './test-editor.mjs'

const model = (order) => ({
  title: 'Sample', schema_version: 2, cards: ['goal-a', 'goal-b', 'goal-c'].map((id) => ({ id, text: id, state: null })),
  placements: order.map((card, at) => ({ board: star, card, rank: at + 1 })),
})
const id = (card) => shapeId(placementId(star, card))

async function board() {
  const { editor } = await testEditor()
  const { guardCards } = await import('../server/client/cards.ts')
  const served = (order) => editor.store.mergeRemoteChanges(() => editor.store.put(project(model(order), new Map())))
  served(['goal-a', 'goal-b', 'goal-c'])
  editor.setCurrentPage(pageId(star))
  const asked = []
  guardCards(editor, (place) => asked.push(place))
  // What a drag leaves behind once the service has answered with the new order; the select tool at rest moves no card.
  const drag = (card, y, order) => {
    editor.markHistoryStoppingPoint()
    editor.setCurrentTool('hand')
    editor.updateShape({ id: id(card), type: 'note', y })
    editor.setCurrentTool('select')
    served(order)
  }
  const rank = (card) => editor.getShape(id(card)).meta.productMap.rank
  return { editor, asked, served, drag, rank }
}

test('an undo of a move asks for the old place and shows nothing the map does not say; a redo asks for the new one', async () => {
  const { editor, asked, served, drag, rank } = await board()
  drag('goal-a', 170, ['goal-b', 'goal-a', 'goal-c'])
  assert.equal(rank('goal-a'), 2)
  editor.undo()
  await wait(1)
  assert.deepEqual(asked, [{ board: star, card: 'goal-a', rank: 1, milestone: null }])
  assert.equal(rank('goal-a'), 2, 'the screen says the old order before the map does')
  served(['goal-a', 'goal-b', 'goal-c'])
  editor.redo()
  await wait(1)
  assert.deepEqual(asked[1], { board: star, card: 'goal-a', rank: 2, milestone: null })
  assert.equal(rank('goal-a'), 1)
})

test('an arrow key leaves a card in its place and moves a drawing', async () => {
  const { editor } = await board()
  editor.createShape({ id: 'shape:note', type: 'geo', x: 600, y: 0, props: { w: 50, h: 50 } })
  const { x } = editor.getShape(id('goal-a'))
  editor.nudgeShapes([id('goal-a'), 'shape:note'], { x: 10, y: 0 })
  assert.equal(editor.getShape(id('goal-a')).x, x)
  assert.equal(editor.getShape('shape:note').x, 610)
})
