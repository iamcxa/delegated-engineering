import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { pageId, placementId, project, shapeId, star } from './product-map.mjs'
import { testEditor } from './test-editor.mjs'

const model = {
  title: 'Sample', schema_version: 2,
  cards: [...['goal-a', 'goal-b', 'bet-a', 'bet-b', 'bet-c'].map((id) => ({ id, text: id, state: null })), { id: 'piece-a', text: 'piece-a', state: null }],
  placements: [[star, 'goal-a'], [star, 'goal-b'], ['goal-a', 'bet-a'], ['goal-a', 'bet-b'], ['goal-b', 'bet-c'], ['bet-a', 'piece-a']].map(([board, card]) => ({ board, card })),
}
const GOALS = pageId(star), BETS = pageId('goal-a'), OTHER_BETS = pageId('goal-b'), PIECES = pageId('bet-a')
const card = (board, id) => shapeId(placementId(board, id))

// What this screen sends to the others and to the saved room.
function writes(editor) {
  const seen = []
  editor.store.listen(({ changes }) => seen.push(...[changes.added, changes.updated, changes.removed].flatMap(Object.keys)), { source: 'user', scope: 'document' })
  return seen
}

async function board(on) {
  const { besideColumns, canMoveTo, isBesideColumns, joinLevels, levelShift, levelsOf, onReplayBeside, takeWay } = await import('../server/client/levels.ts')
  const levels = { besideColumns, canMoveTo, isBesideColumns, joinLevels, levelShift, levelsOf, onReplayBeside, takeWay }
  const { editor, container } = await testEditor({ getShapeVisibility: (shape, canvas) => levels.isBesideColumns(canvas, shape.id) ? 'hidden' : 'inherit' })
  const { way } = levels.levelsOf(editor)
  editor.store.mergeRemoteChanges(() => editor.store.put(project(model, new Map())))
  const stop = levels.joinLevels(editor, on)
  editor.setCurrentPage(GOALS)
  way.set([GOALS, BETS, PIECES])
  const x = (page) => levels.levelsOf(editor).levels().find((level) => level.page === page).x
  // Where a point of a page stands on the screen now.
  const seen = (page, point) => { const at = editor.pageToScreen({ x: point.x + levels.levelShift(editor, page), y: point.y }); return [Math.round(at.x), Math.round(at.y)] }
  // One stroke of the hand: it starts where the point of the page stands on the screen.
  const stroke = async (page, from, to, id, type = 'geo') => {
    const [clientX, clientY] = seen(page, from)
    container.listeners.get('pointerdown')({ target: container, button: 0, clientX, clientY })
    editor.markHistoryStoppingPoint()
    const start = editor.screenToPage({ x: clientX, y: clientY })
    editor.createShape({ id, type, x: start.x, y: start.y, props: { w: to.x - from.x, h: to.y - from.y } })
    editor.select(id)
    await wait(5)
  }
  const drawn = () => editor.getRenderingShapes().map(({ id }) => id)
  return { editor, levels, way, x, seen, stroke, drawn, stop }
}

test('the goals, the bets of the goal and the pieces of the bet are drawn together, by what tldraw 5.4 gives and asks for', async () => {
  const { editor, drawn, way, x } = await board()
  assert.deepEqual(drawn(), [card(star, 'goal-a'), card(star, 'goal-b'), card('goal-a', 'bet-a'), card('goal-a', 'bet-b'), card('bet-a', 'piece-a')].sort())
  assert.ok(x(GOALS) < x(BETS) && x(BETS) < x(PIECES))
  way.set([GOALS, OTHER_BETS])
  assert.deepEqual(drawn(), [card(star, 'goal-a'), card(star, 'goal-b'), card('goal-b', 'bet-c')].sort())
  const internal = editor.getUnorderedRenderingShapes(false)
  assert.deepEqual(new Set(internal.map(({ shape }) => editor.getAncestorPageId(shape))), new Set([GOALS, BETS, OTHER_BETS, PIECES]), 'the internal function no longer gives the shapes of every page')
  assert.deepEqual(Object.keys(internal[0]).sort(), Object.keys(editor.getRenderingShapes()[0]).sort())
  // The canvas itself: it still asks the editor what to draw, and draws all of it.
  const { ContainerProvider, DefaultCanvas, EditorProvider } = await import('tldraw')
  const { EditorComponentsProvider } = await import('../node_modules/@tldraw/editor/dist-esm/lib/hooks/useEditorComponents.mjs')
  const page = renderToStaticMarkup(createElement(ContainerProvider, { container: editor.getContainer() },
    createElement(EditorProvider, { editor }, createElement(EditorComponentsProvider, { overrides: {} }, createElement(DefaultCanvas)))))
  assert.deepEqual(drawn().filter((id) => !page.includes(`data-shape-id="${id}"`)), [])
})

test('a drawing from before that lies beside the columns is counted, not laid over them, and nothing is written', async () => {
  const { editor, levels, x, drawn } = await board()
  const usual = x(BETS)
  editor.store.mergeRemoteChanges(() => editor.createShapes([
    { id: 'shape:wide', type: 'geo', parentId: GOALS, x: 1200, y: 40, props: { w: 100, h: 50 } },
    { id: 'shape:near', type: 'geo', parentId: GOALS, x: 440, y: 40, props: { w: 20, h: 20 } },
  ]))
  const saved = JSON.stringify([editor.getShape('shape:wide'), editor.getShape('shape:near')])
  const written = writes(editor)
  assert.equal(x(BETS), usual)
  assert.deepEqual([drawn().includes('shape:wide'), drawn().includes('shape:near')], [false, true])
  assert.deepEqual(levels.besideColumns(editor, GOALS), ['shape:wide'])
  levels.takeWay(editor, [GOALS, OTHER_BETS], OTHER_BETS)
  // The board of the goals alone shows all of it.
  levels.takeWay(editor, [], GOALS)
  assert.ok(drawn().includes('shape:wide'))
  await wait(30)
  assert.equal(JSON.stringify([editor.getShape('shape:wide'), editor.getShape('shape:near')]), saved)
  assert.deepEqual(written, [])
  editor.updateShape({ id: 'shape:near', type: 'geo', y: 50 })
  await wait(30)
  assert.deepEqual(written, ['shape:near'])
})

test('an undo of what he did to a drawing beside the columns asks for the board where it can be seen', async () => {
  const { editor, levels } = await board()
  const asked = []
  levels.onReplayBeside(editor, (page) => asked.push(page))
  levels.takeWay(editor, [], GOALS)
  editor.markHistoryStoppingPoint()
  editor.createShape({ id: 'shape:wide', type: 'geo', x: 1200, y: 40, props: { w: 100, h: 50 } })
  levels.takeWay(editor, [GOALS, BETS, PIECES], GOALS)
  editor.undo()
  await wait(1)
  assert.deepEqual(asked, [GOALS])
})

test('a press works on the column under it, and undo goes back through the columns, while the board stands still', async () => {
  const { editor, stroke, seen } = await board()
  const places = () => [seen(GOALS, { x: 220, y: 0 }), seen(BETS, { x: 220, y: 0 }), seen(PIECES, { x: 220, y: 0 })]
  const still = places()
  await stroke(GOALS, { x: 430, y: 20 }, { x: 460, y: 40 }, 'shape:one')
  await stroke(PIECES, { x: 450, y: 20 }, { x: 500, y: 40 }, 'shape:two')
  assert.equal(editor.getShape('shape:one').parentId, GOALS)
  assert.equal(editor.getShape('shape:two').parentId, PIECES)
  assert.deepEqual(places(), still)
  editor.undo()
  assert.deepEqual([Boolean(editor.getShape('shape:one')), Boolean(editor.getShape('shape:two'))], [true, false])
  editor.undo()
  assert.equal(editor.getShape('shape:one'), undefined)
  assert.deepEqual(places(), still)
  editor.redo().redo()
  assert.equal(editor.getShape('shape:two').parentId, PIECES)
  assert.deepEqual(places(), still)
})

test('a drawing stays in the column it was started in and in his sight; past its room it is counted once he chooses another goal', async () => {
  const { editor, levels, stroke, seen, drawn } = await board()
  await stroke(GOALS, { x: 400, y: 30 }, { x: 600, y: 60 }, 'shape:across')
  await stroke(GOALS, { x: 430, y: 200 }, { x: 440, y: 230 }, 'shape:dragged')
  editor.markHistoryStoppingPoint()
  editor.updateShape({ id: 'shape:dragged', type: 'geo', x: 700 })
  const at = seen(GOALS, { x: 700, y: 200 })
  await wait(5)
  assert.deepEqual(['shape:across', 'shape:dragged'].map((id) => [editor.getShape(id).parentId, drawn().includes(id)]), [[GOALS, true], [GOALS, true]])
  assert.deepEqual(seen(GOALS, editor.getShape('shape:dragged')), at)
  levels.takeWay(editor, [GOALS, OTHER_BETS], OTHER_BETS)
  assert.deepEqual(['shape:across', 'shape:dragged'].map((id) => drawn().includes(id)), [true, false])
  assert.deepEqual(levels.besideColumns(editor, GOALS), ['shape:dragged'])
  editor.undo()
  assert.ok(drawn().includes('shape:dragged'))
  assert.equal(editor.getShape('shape:dragged').x, 430)
})

test('a drawing left of the bets, where the goals stand, is counted over the bets', async () => {
  const { editor, levels, drawn } = await board()
  editor.store.mergeRemoteChanges(() => editor.createShape({ id: 'shape:left', type: 'geo', parentId: BETS, x: 0, y: 40, props: { w: 100, h: 50 } }))
  assert.deepEqual([drawn().includes('shape:left'), levels.besideColumns(editor, BETS)], [false, ['shape:left']])
})

test('a frame round a goal that reaches into the bets lies under the cards of both', async () => {
  const { editor, stroke } = await board()
  await stroke(GOALS, { x: 210, y: -10 }, { x: 640, y: 150 }, 'shape:frame', 'frame')
  assert.deepEqual([editor.getShape('shape:frame').parentId, editor.getShape(card(star, 'goal-a')).parentId], [GOALS, GOALS])
  const place = (id) => editor.getRenderingShapes().find((entry) => entry.id === id).index
  for (const id of [card(star, 'goal-a'), card('goal-a', 'bet-a')]) assert.ok(place('shape:frame') < place(id))
})

test('a drawing he moves to a page that is not on the board is there and in his sight, and one undo brings it back', async () => {
  const asked = []
  const { editor, levels, drawn } = await board({ open: (page) => asked.push(page) })
  editor.createShape({ id: 'shape:note', type: 'geo', x: 1200, y: 40, props: { w: 100, h: 50 } })
  editor.select('shape:note')
  editor.markHistoryStoppingPoint()
  editor.moveShapesToPage(['shape:note'], OTHER_BETS)
  assert.deepEqual([editor.getShape('shape:note').parentId, editor.getCurrentPageId(), asked.splice(0)], [OTHER_BETS, GOALS, [OTHER_BETS]])
  levels.takeWay(editor, [GOALS, OTHER_BETS], OTHER_BETS)
  assert.ok(drawn().includes('shape:note'))
  editor.undo()
  assert.deepEqual([editor.getShape('shape:note').parentId, editor.getShape('shape:note').x], [GOALS, 1200])
  assert.ok(drawn().includes('shape:note'))
})

test('while a new card is being saved a drawing goes only to a board he sees, and to any other once the save is done', async () => {
  const asked = []
  const { editor, levels } = await board({ open: (page) => asked.push(page) })
  editor.createShape({ id: 'shape:note', type: 'geo', x: 1200, y: 40, props: { w: 100, h: 50 } })
  const { held } = levels.levelsOf(editor)
  const move = (page) => { editor.moveShapesToPage(['shape:note'], page); return editor.getShape('shape:note').parentId }
  held?.set(true)
  assert.deepEqual([move(OTHER_BETS), asked], [GOALS, []])
  assert.deepEqual([OTHER_BETS, BETS].map((page) => levels.canMoveTo(editor, page)), [false, true])
  assert.equal(move(BETS), BETS)
  held.set(false)
  assert.deepEqual([move(OTHER_BETS), asked], [OTHER_BETS, [OTHER_BETS]])
})

test('a bet that leaves the goal he sees takes its pieces along, also while he works on them, and the drawings stay where they are', async () => {
  const shown = []
  const { editor, way, drawn } = await board({ onward: (kept) => [...kept, pageId('bet-b')], relinked: (next, page) => shown.push([next, page]) })
  editor.store.mergeRemoteChanges(() => editor.createShape({ id: 'shape:beside-piece', type: 'geo', parentId: PIECES, x: 450, y: 20, props: { w: 20, h: 20 } }))
  editor.setCurrentPage(PIECES)
  const link = (gone, board) => editor.store.mergeRemoteChanges(() => {
    editor.store.remove([card(gone, 'bet-a')])
    editor.store.put(project({ ...model, placements: [...model.placements.filter((one) => one.card !== 'bet-a'), { board, card: 'bet-a' }] }, new Map()))
  })
  link('goal-a', 'goal-b')
  assert.deepEqual(way.get(), [GOALS, BETS, pageId('bet-b')])
  assert.deepEqual([editor.getCurrentPageId(), shown], [BETS, [[way.get(), BETS]]])
  assert.deepEqual([drawn().includes(card('bet-a', 'piece-a')), drawn().includes('shape:beside-piece')], [false, false])
  assert.equal(editor.getShape('shape:beside-piece').parentId, PIECES)
})

test('a new card goes to the column he works on, and once it is sent to none but the one it was sent to', async () => {
  const { addBoard, columnsOf } = await import('../server/client/columns.ts')
  const { editor, stroke } = await board()
  assert.equal(addBoard(editor), star)
  await stroke(BETS, { x: 430, y: 20 }, { x: 460, y: 40 }, 'shape:one')
  assert.equal(addBoard(editor), 'goal-a')
  columnsOf(editor).sent.set('goal-a')
  await stroke(PIECES, { x: 430, y: 20 }, { x: 460, y: 40 }, 'shape:two')
  assert.equal(addBoard(editor), 'goal-a')
  columnsOf(editor).sent.set(undefined)
  assert.equal(addBoard(editor), 'bet-a')
})
