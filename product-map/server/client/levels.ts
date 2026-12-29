import { atom, Box, computed, react, unsafe__withoutCapture, type Editor, type TLPageId, type TLShapeId, type VecLike } from 'tldraw'
import { MINDMAP_CARD_X, pageId, projectedNoteMeta } from '../../lib/product-map.mjs'
import { spaceOf } from './cards.ts'

// Goals, bets and pieces stand on one board, yet each level keeps a page of its own with the drawings made on it.
// The canvas works on one page at a time; the other levels of the way are drawn beside it, and a press moves the work to the level pressed.
// `x` is how far right a point of the page stands on the board, `start` where the column of the level begins.
export type Level = { page: TLPageId; x: number; start: number }

const GAP = 60

function make(editor: Editor) {
 const way = atom<TLPageId[]>('levels of the way', [])
 const shown = atom<Level[]>('levels on the board', [])
 const staged = (page: TLPageId) => editor.store.allRecords().some(record => {
  const meta = record.typeName === 'shape' ? projectedNoteMeta(record) : undefined
  return Boolean(meta?.milestones?.length) && pageId(meta!.card) === page
 })
 const width = (page: TLPageId) => {
  const { width, frameWidth } = spaceOf(editor, page)
  const [left, right] = staged(page) ? [0, frameWidth] : [MINDMAP_CARD_X, MINDMAP_CARD_X + width]
  return { page, left, right }
 }
 const widths = computed('level widths', () => way.get().filter(page => editor.getPage(page)).map(width), {
  isEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b),
 })
 const laid = computed<Level[]>('levels laid', () => {
  let start = 0
  return widths.get().map(({ page, left, right }) => {
   const level = { page, x: start - left, start }
   start += right + GAP - left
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
  // A frame is a sheet: that of one column goes under the cards of all of them.
  const sheet = editor.options.maxShapesPerPage
  const under = ({ shape }: (typeof own)[number]) => [shape, ...editor.getShapeAncestors(shape)].some(({ type }) => type === 'frame')
  // Sorted by id as tldraw does it: a shape whose element moves in the document loads again.
  return [...own, ...everywhere.filter(({ shape }) => pages.has(editor.getAncestorPageId(shape)!))]
   .map(entry => under(entry) ? { ...entry, index: entry.index - sheet } : entry).sort((a, b) => a.id > b.id ? 1 : -1)
 })
 editor.getRenderingShapes = () => drawn.get()
 // The first column is where the board begins: when a column widens, the board stands still and the page worked on moves.
 const lay = (next = laid.get()) => {
  const page = editor.getCurrentPageId()
  const from = shown.get().find(level => level.page === page), to = next.find(level => level.page === page)
  shown.set(next)
  if (from && to) carryCamera(editor, from, to)
 }
 return { way, laid, shown, levels, lay, free: false, held: atom('no other board can open now', false), touched: atom<ReadonlySet<TLShapeId>>('drawings he has just made or moved', new Set()) }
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
  const bounds = editor.isShapeHidden(id) ? undefined : editor.getShapePageBounds(id)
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
  return editor.getSortedChildIdsForParent(page).some(id => !editor.isShapeHidden(id) && editor.isPointInShape(id, here, { hitInside: !isDrawing(editor, id), margin: 4 }))
 })
 return (hit ?? levels.filter(({ start }) => point.x + worked.x >= start).at(-1) ?? levels[0]).page
}

// Another choice of goal or bet. What he drew or moved until then stands where its column has room for it;
// what he sent to a board that was not shown is new to him there.
export function choosePages(editor: Editor, next: TLPageId[]) {
 const { way, touched, levels } = levelsOf(editor)
 const seen = levels().map(({ page }) => page)
 if (next.join() !== way.get().join()) touched.set(new Set([...touched.get()].filter(id => editor.getShape(id) && !seen.includes(editor.getAncestorPageId(id)!))))
 way.set(next)
}

// The way as far as each level still stands under the one before it.
export function linked(editor: Editor, way: TLPageId[]) {
 const holds = (board: TLPageId, page: TLPageId) => !page.startsWith('page:product-') || [...editor.getPageShapeIds(board)].some(id => {
  const card = projectedNoteMeta(editor.getShape(id))?.card
  return card !== undefined && pageId(card) === page
 })
 const end = way.findIndex((page, at) => !editor.getPage(page) || at > 0 && !holds(way[at - 1], page))
 return end < 0 ? way : way.slice(0, end)
}

// Only from here the canvas goes to a page that is not on the board.
function freely(editor: Editor, run: () => void) {
 const own = levelsOf(editor), before = own.free
 own.free = true
 try { run() } finally { own.free = before }
}

// Another way through the levels, and the level to work on; the board does not move.
export function takeWay(editor: Editor, next: TLPageId[], page: TLPageId) {
 const { shown, lay } = levelsOf(editor)
 const from = levelOf(editor, editor.getCurrentPageId())
 choosePages(editor, next)
 lay()
 freely(editor, () => editor.setCurrentPage(page))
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

// The same for one piece of a column, such as a card he has just added.
export function showBox(editor: Editor, page: TLPageId, y: number, height: number) {
 const view = editor.getViewportPageBounds(), zoom = editor.getZoomLevel(), { width } = spaceOf(editor, page)
 const top = view.y + 72 / zoom, bottom = view.maxY - 84 / zoom, left = MINDMAP_CARD_X + levelShift(editor, page) - 24 / zoom, right = left + width + 48 / zoom
 const down = y + height > bottom ? Math.min(y + height - bottom, y - top) : y < top ? y - top : 0
 const along = right > view.maxX ? Math.min(right - view.maxX, left - view.x) : left < view.x ? left - view.x : 0
 if (down || along) { const camera = editor.getCamera(); editor.setCamera({ ...camera, x: camera.x - along, y: camera.y - down }) }
}

export function workOn(editor: Editor, page: TLPageId) {
 if (page === editor.getCurrentPageId()) return
 editor.complete()
 editor.selectNone()
 editor.setCurrentPage(page)
}

// A drawing belongs to the column it was started in, however far it reaches. One that stands wholly outside the room of its column,
// where it would lie over the cards of another, is not drawn there: its column says that it is there, and shows it on its own board.
// What he has just made or moved stays in his sight until he chooses something else.
export function isBesideColumns(editor: Editor, id: TLShapeId): boolean {
 const { levels, touched } = levelsOf(editor)
 const at = levels().findIndex(level => level.page === editor.getShape(id)?.parentId)
 if (at < 0 || !isDrawing(editor, id) || touched.get().has(id)) return false
 const bounds = editor.getShapePageBounds(id), { x, start } = levels()[at], next = levels()[at + 1]
 return Boolean(bounds) && (Boolean(next) && bounds!.x + x >= next.start || at > 0 && bounds!.maxX + x <= start - GAP)
}
export const besideColumns = (editor: Editor, page: TLPageId) => editor.getSortedChildIdsForParent(page).filter(id => isBesideColumns(editor, id))

// Tells of an undo or a redo that did something to a drawing which is not drawn between the columns.
export function onReplayBeside(editor: Editor, show: (page: TLPageId) => void) {
 let page: TLPageId | undefined
 const look = ({ id }: { id: TLShapeId }) => {
  if (page || !(editor as any).isReplayingHistory() || !isBesideColumns(editor, id)) return
  page = editor.getShape(id)!.parentId as TLPageId
  queueMicrotask(() => { show(page!); page = undefined })
 }
 const { sideEffects } = editor
 const stops = [
  sideEffects.registerAfterCreateHandler('shape', look),
  sideEffects.registerAfterChangeHandler('shape', (_prev, next) => look(next)),
  sideEffects.registerBeforeDeleteHandler('shape', look),
 ]
 return () => stops.forEach(stop => stop())
}

// A drawing goes only where he sees it arrive: while a save keeps another board from opening, that is a board already shown.
export function canMoveTo(editor: Editor, page: TLPageId) {
 const { way, held } = levelsOf(editor)
 return !held.get() || way.get().includes(page)
}

export type On = {
 // How a way goes on after a level of it is gone, and what is shown and worked on now.
 onward?: (way: TLPageId[]) => TLPageId[]
 relinked?: (way: TLPageId[], page: TLPageId) => void
 // He works on another column of the board he sees.
 worked?: (path: TLPageId[]) => void
 // Something asks for a page that is not on the board; `sent` are the drawings he moved there.
 open?: (page: TLPageId, sent?: TLShapeId[]) => void
}

export function joinLevels(editor: Editor, on: On = {}) {
 const { way, laid, shown, levels, lay, touched } = levelsOf(editor)
 const container = editor.getContainer()
 const stopGuard = editor.sideEffects.registerBeforeChangeHandler('instance', (prev, next) => {
  if (levelsOf(editor).free || prev.currentPageId === next.currentPageId) return next
  const level = way.get().indexOf(next.currentPageId)
  if (level >= 0) {
   on.worked?.(way.get().slice(0, level + 1))
   return next
  }
  queueMicrotask(() => on.open?.(next.currentPageId))
  return { ...next, currentPageId: prev.currentPageId }
 })
 // tldraw moves shapes by way of the page they go to. The board is opened there only after that: until then he works where he was.
 const { moveShapesToPage } = editor
 editor.moveShapesToPage = (shapes, page) => {
  const from = editor.getCurrentPageId(), ids = shapes.map(shape => typeof shape === 'string' ? shape : shape.id)
  if (!canMoveTo(editor, page)) return editor
  if (way.get().includes(page)) return moveShapesToPage.call(editor, ids, page)
  freely(editor, () => editor.run(() => { moveShapesToPage.call(editor, ids, page); editor.setCurrentPage(from) }))
  const sent = ids.filter(id => editor.getShape(id)?.parentId === page)
  if (page === from || !sent.length) return editor
  touched.set(new Set([...touched.get(), ...sent]))
  on.open?.(page, sent)
  return editor
 }
 // A card that leaves its parent takes the columns after it along, whoever moved it. The drawings stay on their pages.
 const stopLinks = react('follow the links', () => {
  const now = way.get(), kept = linked(editor, now)
  if (!kept.length || kept.length === now.length) return
  unsafe__withoutCapture(() => {
   const next = on.onward?.(kept) ?? kept, at = editor.getCurrentPageId(), page = next.includes(at) ? at : kept.at(-1)!
   if (page !== at) editor.complete().selectNone()
   editor.run(() => takeWay(editor, next, page), { history: 'ignore' })
   on.relinked?.(next, page)
  })
 })
 // Each page has a camera of its own: whatever changes the page, a press or an undo, the board stays where it is on the screen.
 const stopPage = editor.sideEffects.registerAfterChangeHandler('instance', (prev, next) => {
  if (prev.currentPageId === next.currentPageId) return
  const from = levelOf(editor, prev.currentPageId), to = levelOf(editor, next.currentPageId)
  if (from && to) carryCamera(editor, from, to)
 })
 const stopLayout = react('lay the levels', () => {
  const next = laid.get()
  unsafe__withoutCapture(() => lay(next))
 })
 const touch = ({ id }: { id: TLShapeId }, source: string) => {
  if (source !== 'user' || !levels().length || (editor as any).isReplayingHistory()) return
  const whole = editor.getShapeAncestors(id)[0]?.id ?? id
  if (!touched.get().has(whole) && isDrawing(editor, whole)) touched.set(new Set([...touched.get(), whole]))
 }
 const stopCreate = editor.sideEffects.registerAfterCreateHandler('shape', touch)
 const stopChange = editor.sideEffects.registerAfterChangeHandler('shape', (_prev, next, source) => touch(next, source))

 const onCanvas = (event: Event) => Boolean((event.target as HTMLElement).closest('.tl-canvas'))
 const work = (event: MouseEvent) => workOn(editor, levelAt(editor, editor.screenToPage({ x: event.clientX, y: event.clientY }))!)
 const press = (event: PointerEvent) => {
  if (!levels().length || !onCanvas(event) || event.button === 1 || editor.isIn('hand') || editor.inputs.keys.has('Space')) return
  // With Shift he adds to what is selected, and that is on the page he works on.
  if (!(event.shiftKey && editor.isIn('select'))) work(event)
 }
 const drop = (event: DragEvent) => { if (levels().length && onCanvas(event)) work(event) }
 container.addEventListener('pointerdown', press, true)
 container.addEventListener('drop', drop, true)
 return () => {
  stopGuard()
  editor.moveShapesToPage = moveShapesToPage
  stopLinks()
  stopPage()
  stopLayout()
  shown.set([])
  stopCreate()
  stopChange()
  container.removeEventListener('pointerdown', press, true)
  container.removeEventListener('drop', drop, true)
 }
}
