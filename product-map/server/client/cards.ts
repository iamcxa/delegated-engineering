import { getIndexBelow, type Editor, type TLShapeId } from 'tldraw'
import { projectedNoteMeta } from '../../lib/product-map.mjs'

// Where a card stands comes from the map: its order among its siblings, and the stage it is in.
export type CardPlace = { board: string; card: string; rank?: number; milestone: string | null }
const laying = new WeakSet<Editor>()
const dragged = new WeakMap<Editor, Set<TLShapeId>>()

// To look at a board changes nothing in it: a card that stands off its place is shown in it on this screen only.
// What he dragged himself has gone out to everybody already, so its way back does too.
export function layCards(editor: Editor, updates: { id: TLShapeId; type: 'note'; x: number; y: number }[]) {
 const his = dragged.get(editor)
 const [back, seen] = [updates.filter(({ id }) => his?.has(id)), updates.filter(({ id }) => !his?.has(id))]
 if (seen.length) editor.store.mergeRemoteChanges(() => editor.store.put(seen.map(({ id, x, y }) => ({ ...editor.getShape(id)!, x, y }))))
 if (!back.length) return
 laying.add(editor)
 try { editor.run(() => editor.updateShapes(back), { history: 'ignore' }) } finally { laying.delete(editor) }
 if (!editor.isIn('select.translating')) for (const { id } of back) his!.delete(id)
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
