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

test('an undo and a redo pressed while a move is still saving wait for it, and the map ends where they lead', async () => {
  const { editor, asked, served, drag, rank } = await board()
  const { waitWithReplays } = await import('../server/client/cards.ts')
  let saving = false
  const replays = waitWithReplays(editor, () => saving)
  // The service answers the last question; the canvas is told that it is saved.
  const saved = async () => {
    const { rank } = asked.at(-1)
    served(rank === 1 ? ['goal-a', 'goal-b', 'goal-c'] : ['goal-b', 'goal-a', 'goal-c'])
    saving = false
    await replays.saved()
  }
  drag('goal-a', 110, ['goal-b', 'goal-a', 'goal-c'])
  editor.undo()
  await wait(1)
  saving = true
  editor.redo()
  await wait(1)
  assert.deepEqual(asked.map(({ rank }) => rank), [1])
  await saved()
  assert.deepEqual(asked.map(({ rank }) => rank), [1, 2])
  await saved()
  assert.equal(rank('goal-a'), 2)
})

test('an arrow key leaves a card in its place and moves a drawing', async () => {
  const { editor } = await board()
  editor.createShape({ id: 'shape:note', type: 'geo', x: 600, y: 0, props: { w: 50, h: 50 } })
  const { x } = editor.getShape(id('goal-a'))
  editor.nudgeShapes([id('goal-a'), 'shape:note'], { x: 10, y: 0 })
  assert.equal(editor.getShape(id('goal-a')).x, x)
  assert.equal(editor.getShape('shape:note').x, 610)
})

test('a frame drawn round a card, and a group with one, leave the card on its board; the frame lies under it', async () => {
  const { editor } = await board()
  const { parentId } = editor.getShape(id('goal-a'))
  editor.createShape({ id: 'shape:frame', type: 'frame', x: 200, y: -20, props: { w: 400, h: 200 } })
  editor.reparentShapes([id('goal-a')], 'shape:frame')
  assert.equal(editor.getShape(id('goal-a')).parentId, parentId)
  assert.ok(editor.getShape('shape:frame').index < editor.getShape(id('goal-a')).index)
  editor.createShape({ id: 'shape:note', type: 'geo', x: 600, y: 0, props: { w: 50, h: 50 } })
  editor.groupShapes([id('goal-a'), 'shape:note'])
  assert.equal(editor.getShape(id('goal-a')).parentId, parentId)
})

test('a card that stands off its place is shown in it without a word to the others; one he dragged goes back for everybody', async () => {
  const { editor, drag } = await board()
  const { layCards } = await import('../server/client/cards.ts')
  editor.store.mergeRemoteChanges(() => editor.store.put([{ ...editor.getShape(id('goal-b')), y: 777 }]))
  const sent = []
  editor.store.listen(({ changes }) => sent.push(...Object.keys(changes.updated)), { source: 'user', scope: 'document' })
  layCards(editor, [{ id: id('goal-b'), type: 'note', x: 220, y: 160 }])
  await wait(20)
  assert.equal(editor.getShape(id('goal-b')).y, 160)
  assert.deepEqual(sent, [])
  editor.setCurrentTool('hand')
  editor.updateShape({ id: id('goal-c'), type: 'note', y: 500 })
  editor.setCurrentTool('select')
  await wait(20)
  sent.length = 0
  layCards(editor, [{ id: id('goal-c'), type: 'note', x: 220, y: 320 }])
  await wait(20)
  assert.deepEqual(sent, [id('goal-c')])
})

test('on every board the cards of the service stand clear of each other at the size the screen gives them, unplaced ones too', async () => {
  const { editor } = await testEditor()
  const placed = [[star, 'goal-a'], [star, 'goal-b'], ['goal-a', 'bet-a'], ['goal-a', 'bet-b'], ['bet-a', 'piece-a'], ['bet-a', 'piece-b'], ['bet-b', 'piece-c'], ['bet-b', 'piece-d'], ['piece-a', 'part-a'], ['piece-a', 'part-b']]
  const cards = [...placed.map(([, card]) => card), 'loose-a', 'loose-b'].map((card) => ({ id: card, text: card, state: null }))
  cards.find((card) => card.id === 'bet-b').milestones = [{ id: 'first', name: 'First' }]
  const records = project({ title: 'Sample', schema_version: 2, cards, placements: placed.map(([board, card]) => ({ board, card })) }, new Map())
  editor.store.mergeRemoteChanges(() => editor.store.put(records))
  for (const { id: page } of editor.getPages()) {
    const boxes = editor.getSortedChildIdsForParent(page).map((shape) => editor.getShapePageBounds(shape)).sort((a, b) => a.y - b.y)
    for (const [at, box] of boxes.entries()) if (at) assert.ok(box.y >= boxes[at - 1].maxY + 6, page)
  }
})
