import { computed, getIndexBelow, type Editor, type TLPageId, type TLParentId, type TLShapeId } from 'tldraw'
import { cardSpace, pageId, projectedNoteMeta, star } from '../../lib/product-map.mjs'

// Where a card stands comes from the map: its order among its siblings, and the stage it is in.
export type CardPlace = { board: string; card: string; rank?: number; milestone: string | null }

type Kinds = ReadonlyMap<TLPageId, string | undefined>
const kindsByEditor = new WeakMap<Editor, { get: () => Kinds }>()
// What the card of each board is; it says how much room the cards on that board take.
function kindsOf(editor: Editor) {
 let kinds = kindsByEditor.get(editor)
 if (!kinds) kindsByEditor.set(editor, kinds = computed<Kinds>('kinds of the boards', () => new Map(editor.store.allRecords().flatMap(record => {
  const meta = record.typeName === 'shape' ? projectedNoteMeta(record) : undefined
  return meta ? [[pageId(meta.card) as TLPageId, meta.cardType]] : []
 })), { isEqual: (a, b) => a instanceof Map && a.size === b.size && [...a].every(([page, kind]) => b.get(page) === kind) }))
 return kinds
}
export const kindOf = (editor: Editor, page: TLParentId) => kindsOf(editor).get().get(page as TLPageId)
export const spaceOf = (editor: Editor, page: TLParentId) => page === pageId(star) ? cardSpace(star) : cardSpace(page, kindOf(editor, page))

const laying = new WeakSet<Editor>()
const dragged = new WeakMap<Editor, Set<TLShapeId>>()

// To look at a board changes nothing in it: a card that stands off its place is shown in it on this screen only.
// What he dragged himself has gone out to everybody already, so its way back does too.
export function layCards(editor: Editor, updates: { id: TLShapeId; x: number; y: number }[]) {
 const his = dragged.get(editor)
 const [back, seen] = [updates.filter(({ id }) => his?.has(id)), updates.filter(({ id }) => !his?.has(id))]
 if (seen.length) editor.store.mergeRemoteChanges(() => editor.store.put(seen.map(({ id, x, y }) => ({ ...editor.getShape(id)!, x, y }))))
 if (!back.length) return
 laying.add(editor)
 try { editor.run(() => editor.updateShapes(back.map(place => ({ ...place, type: 'note' }))), { history: 'ignore' }) } finally { laying.delete(editor) }
 if (!editor.isIn('select.translating')) for (const { id } of back) his!.delete(id)
}

// While a change of a card is on its way to the map, an undo or a redo waits for it: the card still says the old place, so either would ask for the wrong one.
export function waitWithReplays(editor: Editor, saving: () => boolean) {
 const { undo, redo } = editor
 const waiting: (() => unknown)[] = []
 const step = (run: () => unknown) => () => { if (saving()) waiting.push(run); else run.call(editor); return editor }
 editor.undo = step(undo)
 editor.redo = step(redo)
 return {
  saved: async () => {
   while (waiting.length && !saving()) {
    waiting.shift()!.call(editor)
    // What the step asks of the map is asked in the same turn, after it.
    await Promise.resolve()
   }
  },
  stop: () => { editor.undo = undo; editor.redo = redo },
 }
}

// Only a drag moves a card, and no drawing takes one in. What the history would put back is an old copy of the card, so it is not put back:
// `onReplay` hears the place an undo or a redo asks for, and has it written to the map.
export function guardCards(editor: Editor, onReplay: (place: CardPlace) => void) {
 const undone = new Map<string, CardPlace>()
 const his = new Set<TLShapeId>()
 dragged.set(editor, his)
 // A frame is a sheet that would cover the cards it is drawn round, since it may not hold them.
 const stopFrames = editor.sideEffects.registerBeforeCreateHandler('shape', (shape, source) => {
  if (source !== 'user' || shape.type !== 'frame') return shape
  const [lowest] = editor.getSortedChildIdsForParent(shape.parentId)
  return lowest ? { ...shape, index: getIndexBelow(editor.getShape(lowest)!.index) } : shape
 })
 const { groupShapes } = editor
 editor.groupShapes = (shapes, options) => groupShapes.call(editor, shapes.map(shape => typeof shape === 'string' ? shape : shape.id).filter(id => !projectedNoteMeta(editor.getShape(id))), options)
 const stopCards = editor.sideEffects.registerBeforeChangeHandler('shape', (prev, next, source) => {
  const now = projectedNoteMeta(prev)
  if (!now) return next
  if (source !== 'user') { his.delete(prev.id); return next }
  if (laying.has(editor)) return next
  if (prev.parentId !== next.parentId) return prev
  if ((editor as any).isReplayingHistory()) {
   const old = projectedNoteMeta(next)
   const place = (meta: typeof now): CardPlace => ({ board: meta.board, card: meta.card, rank: meta.rank, milestone: meta.milestone ?? null })
   const from = place(now), back = old && place(old)
   if (back && (back.rank !== from.rank || back.milestone !== from.milestone)) {
    undone.set(prev.id, from)
    queueMicrotask(() => onReplay(back))
   } else if (undone.has(prev.id) && (prev.x !== next.x || prev.y !== next.y)) {
    const again = undone.get(prev.id)!
    undone.delete(prev.id)
    queueMicrotask(() => onReplay(again))
   }
   return prev
  }
  if (prev.x === next.x && prev.y === next.y) return next
  if (editor.isIn('select.idle')) return { ...next, x: prev.x, y: prev.y }
  his.add(prev.id)
  return next
 })
 return () => { stopFrames(); stopCards(); editor.groupShapes = groupShapes; dragged.delete(editor) }
}
