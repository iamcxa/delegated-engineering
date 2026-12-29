import { getIndicesAbove, sortByIndex } from '@tldraw/utils'
import { cardSpace, hierarchy, MINDMAP_CARD_X, pageId, placementId, project, orphanShapeId, shapeId, star } from '../lib/product-map.mjs'

type Records = Map<string, any>
type Moved = { id: string; from: string; to: string; by: number; index: string }
export const managed = (id: string) => id.startsWith('page:product-') || id.startsWith('shape:product-')

// How far right of the board of `card` the column of the cards inside it stands: a drawing moved by this stays where he saw it.
function columnStep(model: any, board: string, card: any) {
 const space = cardSpace(board, hierarchy(model).get(board))
 const staged = Boolean(model.cards.find((item: any) => item.id === board)?.milestones?.length)
 return (staged ? space.frameWidth : MINDMAP_CARD_X + space.width) + 60 - (card?.meta?.productMap?.milestones?.length ? 0 : MINDMAP_CARD_X)
}

// What the canvas holds of cards that the map no longer has. What he drew on the board of such a card goes to the board the card stood on.
// `kept` is what the map file does not know and putBack needs.
export function clearOut(model: any, records: Records, board?: string) {
 const all = project(model, records), wanted = new Set(all.map(({ id }: any) => id))
 const remove = [...records.keys()].filter(id => managed(id) && !wanted.has(id))
 const gone = new Set(remove), notes = new Map<string, any>()
 for (const id of remove) { const note = records.get(id), card = note.meta?.productMap?.card; if (card && gone.has(pageId(card))) notes.set(pageId(card), note) }
 const moved: any[] = [], drawings: Moved[] = []
 const above = new Map<string, string>()
 for (const from of remove.filter(id => id.startsWith('page:'))) {
  const own = [...records.values()].filter(record => record.typeName === 'shape' && record.parentId === from && !managed(record.id)).sort(sortByIndex)
  if (!own.length) continue
  let by = 0, to = from
  for (const seen = new Set<string>(); gone.has(to) && !seen.has(to);) {
   seen.add(to)
   const note = notes.get(to), next = note?.meta.productMap.board ?? star
   by += columnStep(model, next, note)
   to = pageId(next)
  }
  if (!wanted.has(to)) to = pageId(star)
  const top = above.get(to) ?? [...records.values(), ...all].filter(record => record.parentId === to).map(({ index }) => index).sort().at(-1)
  const places = getIndicesAbove(top as any, own.length)
  above.set(to, places.at(-1)!)
  own.forEach((shape, at) => {
   moved.push({ ...shape, parentId: to, x: shape.x + by, index: places[at] })
   drawings.push({ id: shape.id, from, to, by, index: shape.index })
  })
 }
 const ties = [...records.values()].filter(record => record.typeName === 'binding' && (gone.has(record.toId) || gone.has(record.fromId)))
 const page = pageId(board ?? star)
 return {
  put: [...all.filter((record: any) => record.typeName === 'shape' && record.parentId === page), ...moved],
  moved, remove, kept: { drawings, ties },
 }
}

// The card, its board and what was tied to it. A drawing he moved elsewhere or deleted since stays as it is.
export function putBack(model: any, records: Records, { card, board }: { card: any; board?: string }, { drawings, ties }: ReturnType<typeof clearOut>['kept']) {
 const own = pageId(card.id), note = board ? shapeId(placementId(board, card.id)) : orphanShapeId(card.id)
 return [
  ...project(model, records).filter((record: any) => record.id === own || record.id === note || record.typeName === 'shape' && record.parentId === pageId(board ?? star)),
  ...drawings.filter(({ from }) => from === own).flatMap(({ id, from, to, by, index }) => { const now = records.get(id); return now?.parentId === to ? [{ ...now, parentId: from, x: now.x - by, index }] : [] }),
  ...ties.filter(tie => [tie.fromId, tie.toId].includes(note) && records.has(tie.fromId === note ? tie.toId : tie.fromId) && ![...records.values()].some(other => other.typeName === 'binding' && other.fromId === tie.fromId && other.props.terminal === tie.props.terminal)),
 ]
}
