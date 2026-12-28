import type { Editor, TLShapeId } from 'tldraw'
import { projectedNoteMeta } from '../../lib/product-map.mjs'

// Where a card stands comes from the map: its order among its siblings, and the stage it is in.
export type CardPlace = { board: string; card: string; rank?: number; milestone: string | null }
const laying = new WeakSet<Editor>()

export function layCards(editor: Editor, updates: { id: TLShapeId; type: 'note'; x: number; y: number }[]) {
 if (!updates.length) return
 laying.add(editor)
 try { editor.run(() => editor.updateShapes(updates), { history: 'ignore' }) } finally { laying.delete(editor) }
}

// Only a drag moves a card. What the history would put back is an old copy of the card, so it is not put back:
// `onReplay` hears the place an undo or a redo asks for, and has it written to the map.
export function guardCards(editor: Editor, onReplay: (place: CardPlace) => void) {
 const undone = new Map<string, CardPlace>()
 return editor.sideEffects.registerBeforeChangeHandler('shape', (prev, next, source) => {
  const now = projectedNoteMeta(prev)
  if (!now || source !== 'user' || laying.has(editor)) return next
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
  return editor.isIn('select.idle') && (prev.x !== next.x || prev.y !== next.y) ? { ...next, x: prev.x, y: prev.y } : next
 })
}
