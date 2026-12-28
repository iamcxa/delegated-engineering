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

async function board() {
  const levels = await import('../server/client/levels.ts')
  const { editor, container } = await testEditor({ getShapeVisibility: (shape, canvas) => levels.isBesideColumns(canvas, shape.id) ? 'hidden' : 'inherit' })
  const { way } = levels.levelsOf(editor)
  editor.store.mergeRemoteChanges(() => editor.store.put(project(model, new Map())))
  const stop = levels.joinLevels(editor)
  editor.setCurrentPage(GOALS)
  way.set([GOALS, BETS, PIECES])
  const x = (page) => levels.levelsOf(editor).levels().find((level) => level.page === page).x
  // Where a point of a page stands on the screen now.
  const seen = (page, point) => { const at = editor.pageToScreen({ x: point.x + levels.levelShift(editor, page), y: point.y }); return [Math.round(at.x), Math.round(at.y)] }
  // One stroke of the hand: it starts where the point of the page stands on the screen.
  const stroke = async (page, from, to, id, during = () => {}, type = 'geo') => {
    const [clientX, clientY] = seen(page, from)
    container.listeners.get('pointerdown')({ target: container, button: 0, clientX, clientY })
    editor.markHistoryStoppingPoint()
    const start = editor.screenToPage({ x: clientX, y: clientY })
    editor.createShape({ id, type, x: start.x, y: start.y, props: { w: to.x - from.x, h: to.y - from.y } })
    editor.select(id)
    await during()
    window.dispatchEvent(new Event('pointerup'))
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

test('a drawing belongs to the last column it touches: it goes with those cards and comes back to the same place', async () => {
  const { editor, levels, stroke, seen, drawn } = await board()
  const from = { x: 400, y: 30 }
  const at = seen(GOALS, from)
  await stroke(GOALS, from, { x: 600, y: 60 }, 'shape:across')
  const { parentId, x, y } = editor.getShape('shape:across')
  assert.deepEqual(editor.getSelectedShapeIds(), ['shape:across'])
  assert.equal(parentId, BETS)
  assert.deepEqual(seen(BETS, { x, y }), at)
  levels.takeWay(editor, [GOALS, OTHER_BETS], GOALS)
  assert.ok(!drawn().includes('shape:across'))
  levels.takeWay(editor, [GOALS, BETS, PIECES], GOALS)
  assert.ok(drawn().includes('shape:across'))
  assert.deepEqual(seen(BETS, { x, y }), at)
  editor.undo()
  assert.equal(editor.getShape('shape:across'), undefined)
})

const tie = (editor, arrow, terminal, toId) => editor.createBinding({ type: 'arrow', fromId: arrow, toId, props: { terminal, normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: true, isPrecise: true } })
const ties = (editor, arrow) => editor.getBindingsFromShape(arrow, 'arrow').map(({ toId }) => toId).sort()

test('an arrow tied to a goal stays with the goal however far it reaches, and stays in sight', async () => {
  const { editor, drawn } = await board()
  editor.createShape({ id: 'shape:arrow', type: 'arrow', x: 0, y: 0, props: { start: { x: 420, y: 60 }, end: { x: 640, y: 60 } } })
  tie(editor, 'shape:arrow', 'start', card(star, 'goal-a'))
  await wait(5)
  assert.equal(editor.getShape('shape:arrow').parentId, GOALS)
  assert.deepEqual(ties(editor, 'shape:arrow'), [card(star, 'goal-a')])
  assert.ok(drawn().includes('shape:arrow'))
})

test('an arrow keeps its tie to a drawing that moves with it, and one step of the undo brings both back', async () => {
  const { editor, seen } = await board()
  editor.createShape({ id: 'shape:box', type: 'geo', x: 430, y: 20, props: { w: 40, h: 40 } })
  editor.createShape({ id: 'shape:arrow', type: 'arrow', x: 0, y: 0, props: { start: { x: 430, y: 150 }, end: { x: 450, y: 60 } } })
  tie(editor, 'shape:arrow', 'end', 'shape:box')
  await wait(5)
  assert.equal(editor.getShape('shape:arrow').parentId, GOALS)
  editor.markHistoryStoppingPoint()
  editor.updateShape({ id: 'shape:box', type: 'geo', x: 600 })
  const at = seen(GOALS, { x: 600, y: 20 })
  await wait(5)
  assert.deepEqual([editor.getShape('shape:box').parentId, editor.getShape('shape:arrow').parentId], [BETS, BETS])
  assert.deepEqual(ties(editor, 'shape:arrow'), ['shape:box'])
  assert.deepEqual(seen(BETS, editor.getShape('shape:box')), at)
  editor.undo()
  assert.deepEqual([editor.getShape('shape:box').parentId, editor.getShape('shape:arrow').parentId], [GOALS, GOALS])
  assert.deepEqual(ties(editor, 'shape:arrow'), ['shape:box'])
  editor.redo()
  assert.deepEqual([editor.getShape('shape:box').parentId, ...ties(editor, 'shape:arrow')], [BETS, 'shape:box'])
})

test('a column that is taken away while he draws gets nothing, and one taken away just after gives it back', async () => {
  const { editor, levels, stroke, drawn } = await board()
  const gone = () => editor.store.mergeRemoteChanges(() => editor.store.remove([card('bet-a', 'piece-a'), PIECES]))
  await stroke(BETS, { x: 430, y: 200 }, { x: 640, y: 230 }, 'shape:during', gone)
  assert.equal(editor.getShape('shape:during').parentId, BETS)
  assert.ok(drawn().includes('shape:during'))
  levels.takeWay(editor, [GOALS, BETS], GOALS)
  const from = { x: 400, y: 30 }
  await stroke(GOALS, from, { x: 600, y: 60 }, 'shape:after')
  assert.equal(editor.getShape('shape:after').parentId, BETS)
  const free = editor.getSortedChildIdsForParent(BETS).filter((id) => id.startsWith('shape:product-'))
  editor.store.mergeRemoteChanges(() => editor.store.remove([...free, BETS]))
  await wait(5)
  assert.deepEqual([editor.getShape('shape:after').parentId, editor.getShape('shape:after').x], [GOALS, from.x])
  assert.deepEqual(editor.store.allRecords().filter((record) => record.typeName === 'shape' && !editor.getAncestorPageId(record)), [])
})

test('a frame round a goal that reaches into the bets goes with the bets, without the goal and not over it', async () => {
  const { editor, stroke } = await board()
  await stroke(GOALS, { x: 210, y: -10 }, { x: 640, y: 150 }, 'shape:frame', undefined, 'frame')
  assert.equal(editor.getShape('shape:frame').parentId, BETS)
  assert.equal(editor.getShape(card(star, 'goal-a')).parentId, GOALS)
  const place = (id) => editor.getRenderingShapes().find((entry) => entry.id === id).index
  for (const id of [card(star, 'goal-a'), card('goal-a', 'bet-a')]) assert.ok(place('shape:frame') < place(id))
})
