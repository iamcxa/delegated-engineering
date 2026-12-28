import { atom, Box, computed, react, unsafe__withoutCapture, type Editor, type TLPageId, type TLShapeId, type VecLike } from 'tldraw'
import { MINDMAP_CARD_WIDTH, MINDMAP_CARD_X, pageId, PROJECT_FRAME_WIDTH, projectedNoteMeta } from '../../lib/product-map.mjs'

// Goals, bets and pieces stand on one board, yet each level keeps a page of its own with the drawings made on it.
// The canvas works on one page at a time; the other levels of the way are drawn beside it, and a press moves the work to the level pressed.
// `x` is how far right a point of the page stands on the board, `start` where the column of the level begins.
export type Level = { page: TLPageId; x: number; start: number }

const GAP = 110
const NEAR = 20

function make(editor: Editor) {
 const way = atom<TLPageId[]>('levels of the way', [])
 const shown = atom<Level[]>('levels on the board', [])
 const staged = (page: TLPageId) => editor.store.allRecords().some(record => {
  const meta = record.typeName === 'shape' ? projectedNoteMeta(record) : undefined
  return Boolean(meta?.milestones?.length) && pageId(meta!.card) === page
 })
 const width = (page: TLPageId) => {
  const [left, right] = staged(page) ? [0, PROJECT_FRAME_WIDTH] : [MINDMAP_CARD_X, MINDMAP_CARD_X + MINDMAP_CARD_WIDTH]
  const drawings = editor.getSortedChildIdsForParent(page).filter(id => isDrawing(editor, id)).map(id => editor.getShapePageBounds(id)?.maxX ?? 0)
  return { page, left, right, drawn: Math.max(0, ...drawings) }
 }
 const widths = computed('level widths', () => way.get().filter(page => editor.getPage(page)).map(width), {
  isEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b),
 })
 const laid = computed<Level[]>('levels laid', () => {
  let start = 0
  return widths.get().map(({ page, left, right, drawn }) => {
   const level = { page, x: start - left, start }
   // Only a drawing from the time when each level had the board to itself reaches this far; the next column makes room for it.
   start += (drawn < right + GAP ? right + GAP : drawn + NEAR) - left
   return level
  })
 })
 const levels = () => shown.get()

 const native = editor.getRenderingShapes.bind(editor)
 const drawn = computed('shapes of every level', () => {
  const own = native()
  const pages = new Set(levels().map(level => level.page))
  if (!pages.delete(editor.getCurrentPageId())) return own
  const everywhere: typeof own = (editor as any).getUnorderedRenderingShapes(false)
  // Sorted by id as tldraw does it: a shape whose element moves in the document loads again.
  return [...own, ...everywhere.filter(({ shape }) => pages.has(editor.getAncestorPageId(shape)!))].sort((a, b) => a.id > b.id ? 1 : -1)
 })
 editor.getRenderingShapes = () => drawn.get()
 // The first column is where the board begins: when a column widens, the board stands still and the page worked on moves.
 const lay = (next = laid.get()) => {
  const page = editor.getCurrentPageId()
  const from = shown.get().find(level => level.page === page), to = next.find(level => level.page === page)
  shown.set(next)
  if (from && to) carryCamera(editor, from, to)
 }
 return { way, laid, shown, levels, lay }
}

// Never a step of the history: an undo would bring back where the board stood, too.
function carryCamera(editor: Editor, from: Level, to: Level) {
 const camera = editor.store.get(`camera:${from.page}` as never) as { x: number } | undefined
 if (camera && (from.page !== to.page || from.x !== to.x)) editor.run(() => editor.store.put([{ ...camera, id: `camera:${to.page}`, x: camera.x + to.x - from.x } as never]), { history: 'ignore' })
}

const byEditor = new WeakMap<Editor, ReturnType<typeof make>>()
// Called before the canvas draws for the first time; as long as the way is empty nothing differs from a canvas of one page.
export function levelsOf(editor: Editor) {
 let own = byEditor.get(editor)
 if (!own) byEditor.set(editor, own = make(editor))
 return own
}

export const isDrawing = (editor: Editor, id: TLShapeId) => !projectedNoteMeta(editor.getShape(id)) && !id.startsWith('shape:product-')
const levelOf = (editor: Editor, page: TLPageId) => levelsOf(editor).levels().find(level => level.page === page)
// How far right a page stands from the page the canvas works on.
export function levelShift(editor: Editor, page: TLPageId) {
 const from = levelOf(editor, editor.getCurrentPageId()), to = levelOf(editor, page)
 return from && to ? to.x - from.x : 0
}

export function levelsBounds(editor: Editor) {
 const boxes = levelsOf(editor).levels().flatMap(({ page }) => editor.getSortedChildIdsForParent(page).flatMap(id => {
  const bounds = editor.getShapePageBounds(id)
  return bounds ? [bounds.clone().translate({ x: levelShift(editor, page), y: 0 })] : []
 }))
 return boxes.length ? Box.Common(boxes) : undefined
}

// The level under a point of the worked page: that of the shape there, or that of the column.
export function levelAt(editor: Editor, point: VecLike): TLPageId | undefined {
 const levels = levelsOf(editor).levels()
 const worked = levels.find(level => level.page === editor.getCurrentPageId())
 if (!worked) return
 const hit = [worked, ...levels.filter(level => level !== worked)].find(({ page }) => {
  const here = { x: point.x - levelShift(editor, page), y: point.y }
  return editor.getSortedChildIdsForParent(page).some(id => editor.isPointInShape(id, here, { hitInside: !isDrawing(editor, id), margin: 4 }))
 })
 return (hit ?? levels.filter(({ start }) => point.x + worked.x >= start - NEAR).at(-1) ?? levels[0]).page
}

// Another way through the levels, and the level to work on; the board does not move.
export function takeWay(editor: Editor, next: TLPageId[], page: TLPageId) {
 const { way, shown, lay } = levelsOf(editor)
 const from = levelOf(editor, editor.getCurrentPageId())
 way.set(next)
 lay()
 editor.setCurrentPage(page)
 const to = shown.get().find(level => level.page === page)
 if (from && to) carryCamera(editor, from, to)
}

// The board moves only as far as it must to show the column and the card it belongs to.
export function showColumn(editor: Editor, page: TLPageId) {
 const levels = levelsOf(editor).levels(), at = levels.findIndex(level => level.page === page)
 if (at < 1) return
 const boxes = (level: Level, only?: (id: TLShapeId) => boolean) => editor.getSortedChildIdsForParent(level.page).filter(id => !isDrawing(editor, id) && (!only || only(id)))
  .map(id => editor.getShapePageBounds(id)!.clone().translate({ x: levelShift(editor, level.page), y: 0 }))
 const [card] = boxes(levels[at - 1], id => pageId(projectedNoteMeta(editor.getShape(id))?.card ?? '') === page)
 const column = boxes(levels[at])
 if (!card || !column.length) return
 const view = editor.getViewportPageBounds(), zoom = editor.getZoomLevel(), inset = { side: 24 / zoom, top: 72 / zoom, bottom: 84 / zoom }
 const all = Box.Common([card, ...column])
 const room = { x: view.x + inset.side, y: view.y + inset.top, maxX: view.maxX - inset.side, maxY: view.maxY - inset.bottom }
 const x = all.maxX > room.maxX ? Math.min(all.maxX - room.maxX, card.x - room.x) : card.x < room.x ? card.x - room.x : 0
 const y = all.y < room.y ? Math.max(all.y - room.y, card.maxY - room.maxY) : card.maxY > room.maxY ? card.maxY - room.maxY : 0
 if (x || y) { const camera = editor.getCamera(); editor.setCamera({ ...camera, x: camera.x - x, y: camera.y - y }) }
}

export function workOn(editor: Editor, page: TLPageId) {
 if (page === editor.getCurrentPageId()) return
 editor.complete()
 editor.selectNone()
 editor.setCurrentPage(page)
}

// A drawing belongs to the last column it touches, so it leaves the board, and returns, together with the cards it stands beside.
export function settleDrawings(editor: Editor, ids: TLShapeId[]) {
 const levels = levelsOf(editor).levels()
 const worked = levels.find(level => level.page === editor.getCurrentPageId())
 if (!worked) return
 const selected = editor.getSelectedShapeIds(), moved = new Map<TLShapeId, TLPageId>()
 for (const id of ids) {
  const shape = editor.getShape(id)
  if (!shape || shape.parentId !== worked.page || !isDrawing(editor, id)) continue
  const right: number = editor.getShapePageBounds(id)!.maxX + worked.x
  const owner: Level = levels.filter(({ start }) => right >= start).at(-1) ?? worked
  if (owner === worked) continue
  editor.run(() => {
   editor.deleteBindings(editor.getBindingsInvolvingShape(id))
   editor.store.update(id, record => ({ ...record, parentId: owner.page, x: record.x + worked.x - owner.x, index: editor.getHighestIndexForParent(owner.page) }))
  })
  moved.set(id, owner.page)
 }
 // What he has just drawn or moved stays selected, and the work goes with it.
 const follow = moved.get(selected[0])
 if (follow && selected.every(id => moved.get(id) === follow)) editor.setCurrentPage(follow).setSelectedShapes(selected)
}

export function joinLevels(editor: Editor) {
 const { laid, shown, levels, lay } = levelsOf(editor)
 const container = editor.getContainer()
 // Each page has a camera of its own: whatever changes the page, a press or an undo, the board stays where it is on the screen.
 const stopPage = editor.sideEffects.registerAfterChangeHandler('instance', (prev, next) => {
  if (prev.currentPageId === next.currentPageId) return
  const from = levelOf(editor, prev.currentPageId), to = levelOf(editor, next.currentPageId)
  if (from && to) carryCamera(editor, from, to)
 })
 let pressed = false
 const touched = new Set<TLShapeId>()
 // The columns stand still under his hand, and a drawing finds its owner by the columns he saw while he made it.
 const stopLayout = react('lay the levels', () => {
  const next = laid.get()
  if (!pressed && !touched.size) unsafe__withoutCapture(() => lay(next))
 })
 let waiting = 0
 const settle = () => {
  window.clearTimeout(waiting)
  // After the canvas is through with the event: a stroke ends, and its history closes, in the same turn.
  waiting = window.setTimeout(() => {
   const editing = editor.getEditingShapeId()
   settleDrawings(editor, [...touched].filter(id => id !== editing))
   touched.clear()
   if (editing) touched.add(editing)
   if (!pressed) lay()
  })
 }
 const touch = (id: TLShapeId) => {
  // An undo puts a drawing back where it was, and with whom.
  if (!levels().length || !isDrawing(editor, id) || (editor as any).isReplayingHistory()) return
  touched.add(id)
  if (!pressed) settle()
 }
 const stopCreate = editor.sideEffects.registerAfterCreateHandler('shape', (shape, source) => { if (source === 'user') touch(shape.id) })
 const stopChange = editor.sideEffects.registerAfterChangeHandler('shape', (_prev, next, source) => { if (source === 'user') touch(next.id) })
 const stopEditing = editor.sideEffects.registerAfterChangeHandler('instance_page_state', (prev, next) => { if (prev.editingShapeId && !next.editingShapeId) touch(prev.editingShapeId) })

 const onCanvas = (event: Event) => Boolean((event.target as HTMLElement).closest('.tl-canvas'))
 const levelUnder = (event: MouseEvent) => levelAt(editor, editor.screenToPage({ x: event.clientX, y: event.clientY }))
 const press = (event: PointerEvent) => {
  if (!levels().length || !onCanvas(event) || event.button === 1 || editor.isIn('hand') || editor.inputs.keys.has('Space')) return
  // With Shift he adds to what is selected, and that is on the page he works on.
  if (!(event.shiftKey && editor.isIn('select'))) workOn(editor, levelUnder(event)!)
  pressed = true
 }
 const release = () => { if (pressed) { pressed = false; settle() } }
 const drop = (event: DragEvent) => { if (levels().length && onCanvas(event)) workOn(editor, levelUnder(event)!) }
 container.addEventListener('pointerdown', press, true)
 container.addEventListener('drop', drop, true)
 window.addEventListener('pointerup', release)
 window.addEventListener('pointercancel', release)
 return () => {
  stopPage()
  stopLayout()
  shown.set([])
  stopCreate()
  stopChange()
  stopEditing()
  window.clearTimeout(waiting)
  container.removeEventListener('pointerdown', press, true)
  container.removeEventListener('drop', drop, true)
  window.removeEventListener('pointerup', release)
  window.removeEventListener('pointercancel', release)
 }
}
