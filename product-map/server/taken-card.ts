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

type Point = { x: number; y: number }
const turn = ({ x, y }: Point, by: number) => ({ x: x * Math.cos(by) - y * Math.sin(by), y: x * Math.sin(by) + y * Math.cos(by) })
const holders = (records: Records, shape: any) => { const all: any[] = []; for (let at = shape; at?.typeName === 'shape'; at = records.get(at.parentId)) all.push(at); return all }
const onPage = (records: Records, shape: any, point: Point) => holders(records, shape).reduce((at, { x, y, rotation }) => { const by = turn(at, rotation); return { x: by.x + x, y: by.y + y } }, point)
const onShape = (records: Records, shape: any, point: Point) => holders(records, shape).reduceRight((at, { x, y, rotation }) => turn({ x: at.x - x, y: at.y - y }, -rotation), point)

// Where an arrow tied to `note` ends on the page: on the edge of the card, seen from the other end. The canvas does this only for a card he deletes himself.
function arrowEnd(model: any, records: Records, ties: any[], arrow: any, terminal: string) {
 const types = hierarchy(model)
 const aim = (end: string) => {
  const tie = ties.find(({ props }) => props.terminal === end), to = tie && records.get(tie.toId)
  if (!to) return { point: onPage(records, arrow, arrow.props[end]) }
  const held = to.meta?.productMap, space = held?.card ? cardSpace(held.board, types.get(held.board)) : { width: to.props.w ?? 0, height: to.props.h ?? 0 }
  const { x, y } = tie.props.isPrecise ? tie.props.normalizedAnchor : { x: .5, y: .5 }
  return { point: onPage(records, to, { x: x * space.width, y: y * space.height }), box: { x: to.x, y: to.y, w: space.width, h: space.height } }
 }
 const { point, box } = aim(terminal), from = aim(terminal === 'start' ? 'end' : 'start').point
 if (!box) return onShape(records, arrow, point)
 const dx = from.x - point.x, dy = from.y - point.y
 const out = Math.min(1, dx ? ((dx > 0 ? box.x + box.w : box.x) - point.x) / dx : 1, dy ? ((dy > 0 ? box.y + box.h : box.y) - point.y) / dy : 1)
 return onShape(records, arrow, { x: point.x + dx * out, y: point.y + dy * out })
}

// What the canvas holds of cards that the map no longer has. What he drew on the board of such a card goes to the board the card stood on.
// `kept` is what the map file does not know and putBack needs.
export function clearOut(model: any, records: Records, board?: string) {
 const all = project(model, records), wanted = new Set(all.map(({ id }: any) => id))
 const remove = [...records.keys()].filter(id => managed(id) && !wanted.has(id))
 const gone = new Set(remove), notes = new Map<string, any>()
 for (const id of remove) { const note = records.get(id), card = note.meta?.productMap?.card; if (card && gone.has(pageId(card))) notes.set(pageId(card), note) }
 const changed = new Map<string, any>(), drawings: Moved[] = [], ties: { tie: any; arrow: any; was: Point }[] = []
 const bindings = [...records.values()].filter(record => record.typeName === 'binding')
 for (const tie of bindings) {
  if (!gone.has(tie.toId)) continue
  remove.push(tie.id)
  const arrow = changed.get(tie.fromId) ?? records.get(tie.fromId)
  if (arrow?.type !== 'arrow') continue
  const { terminal } = tie.props
  const loose = { ...arrow, props: { ...arrow.props, [terminal]: arrowEnd(model, records, bindings.filter(({ fromId }) => fromId === arrow.id), records.get(arrow.id), terminal) } }
  changed.set(arrow.id, loose)
  ties.push({ tie, arrow: loose, was: arrow.props[terminal] })
 }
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
   changed.set(shape.id, { ...shape, ...changed.get(shape.id), parentId: to, x: shape.x + by, index: places[at] })
   drawings.push({ id: shape.id, from, to, by, index: shape.index })
  })
 }
 const page = pageId(board ?? star), moved = [...changed.values()]
 return {
  put: [...all.filter((record: any) => record.typeName === 'shape' && record.parentId === page), ...moved],
  moved, remove, kept: { drawings, ties },
 }
}

// The card, its board and what was tied to it. A drawing he moved or deleted since stays as it is.
export function putBack(model: any, records: Records, { card, board }: { card: any; board?: string }, { drawings, ties }: ReturnType<typeof clearOut>['kept']) {
 const own = pageId(card.id), note = board ? shapeId(placementId(board, card.id)) : orphanShapeId(card.id)
 return [
  ...project(model, records).filter((record: any) => record.id === own || record.id === note || record.typeName === 'shape' && record.parentId === pageId(board ?? star)),
  ...drawings.filter(({ from }) => from === own).flatMap(({ id, from, to, by, index }) => { const now = records.get(id); return now?.parentId === to ? [{ ...now, parentId: from, x: now.x - by, index }] : [] }),
  ...ties.flatMap(({ tie, arrow, was }) => {
   const now = records.get(arrow.id), { terminal } = tie.props, end = arrow.props[terminal]
   if (tie.toId !== note || now?.parentId !== arrow.parentId || now.x !== arrow.x || now.y !== arrow.y || now.props[terminal].x !== end.x || now.props[terminal].y !== end.y) return []
   return [{ ...now, props: { ...now.props, [terminal]: was } }, tie]
  }),
 ]
}
