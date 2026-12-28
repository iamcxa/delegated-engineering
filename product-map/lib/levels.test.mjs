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

async function board() {
  const { editor, container } = await testEditor()
  const levels = await import('../server/client/levels.ts')
  const { way } = levels.levelsOf(editor)
  editor.store.mergeRemoteChanges(() => editor.store.put(project(model, new Map())))
  const stop = levels.joinLevels(editor)
  editor.setCurrentPage(GOALS)
  way.set([GOALS, BETS, PIECES])
  const x = (page) => levels.levelsOf(editor).levels().find((level) => level.page === page).x
  // Where a point of a page stands on the screen now.
  const seen = (page, point) => { const at = editor.pageToScreen({ x: point.x + levels.levelShift(editor, page), y: point.y }); return [Math.round(at.x), Math.round(at.y)] }
  // One stroke of the hand: it starts where the point of the page stands on the screen.
  const stroke = async (page, from, to, id) => {
    const [clientX, clientY] = seen(page, from)
    container.listeners.get('pointerdown')({ target: container, button: 0, clientX, clientY })
    editor.markHistoryStoppingPoint()
    const start = editor.screenToPage({ x: clientX, y: clientY })
    editor.createShape({ id, type: 'geo', x: start.x, y: start.y, props: { w: to.x - from.x, h: to.y - from.y } })
    editor.select(id)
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

test('drawings from before stay where they were saved, and the next column makes room for a wide one', async () => {
  const { editor, levels, x } = await board()
  const usual = x(BETS)
  editor.store.mergeRemoteChanges(() => editor.createShape({ id: 'shape:old', type: 'geo', parentId: GOALS, x: 1200, y: 40, props: { w: 100, h: 50 } }))
  const saved = JSON.stringify(editor.getShape('shape:old'))
  assert.ok(x(GOALS) + 1300 < x(BETS) + 220, 'the bets stand under the old drawing')
  levels.takeWay(editor, [GOALS, OTHER_BETS], OTHER_BETS)
  levels.takeWay(editor, [GOALS, BETS, PIECES], GOALS)
  await wait(5)
  assert.equal(JSON.stringify(editor.getShape('shape:old')), saved)
  editor.markHistoryStoppingPoint()
  editor.updateShape({ id: 'shape:old', type: 'geo', x: 500 })
  await wait(5)
  editor.undo()
  await wait(5)
  assert.equal(JSON.stringify(editor.getShape('shape:old')), saved, 'the undo gave the drawing to another column')
  editor.deleteShapes(['shape:old'])
  await wait(5)
  assert.equal(x(BETS), usual)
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

test('an arrow tied to a goal lets go of it when it reaches into the bets, and stays where it was drawn', async () => {
  const { editor, stroke, seen } = await board()
  await stroke(GOALS, { x: 430, y: 20 }, { x: 440, y: 30 }, 'shape:near')
  editor.createShape({ id: 'shape:arrow', type: 'arrow', x: 0, y: 0, props: { start: { x: 420, y: 60 }, end: { x: 470, y: 60 } } })
  editor.createBinding({ type: 'arrow', fromId: 'shape:arrow', toId: card(star, 'goal-a'), props: { terminal: 'start', normalizedAnchor: { x: 0.5, y: 0.5 }, isExact: true, isPrecise: true } })
  await wait(5)
  assert.equal(editor.getBindingsFromShape('shape:arrow', 'arrow').length, 1)
  const end = editor.getShapePageBounds('shape:arrow').maxX
  editor.updateShape({ id: 'shape:arrow', type: 'arrow', props: { end: { x: 640, y: 60 } } })
  const at = seen(GOALS, { x: editor.getShapePageBounds('shape:arrow').maxX, y: 0 })
  assert.ok(end < 500)
  await wait(5)
  assert.equal(editor.getShape('shape:arrow').parentId, BETS)
  assert.equal(editor.getBindingsFromShape('shape:arrow', 'arrow').length, 0)
  assert.deepEqual(seen(BETS, { x: editor.getShapePageBounds('shape:arrow').maxX, y: 0 }), at)
})
