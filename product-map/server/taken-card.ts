import { cardSpace, hierarchy, orphanShapeId, pageId, placementId, ProductMapError, project, shapeId, star } from '../lib/product-map.mjs'
import { t } from '../lib/product-map-labels.mjs'

type Records = Map<string, any>
export const managed = (id: string) => id.startsWith('page:product-') || id.startsWith('shape:product-')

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

// Whether a board holds something that he drew himself.
export const drawnOn = (records: Records, page: string) => [...records.values()].some(record => record.typeName === 'shape' && record.parentId === page && !managed(record.id))

// What was drawn on a card that is gone belongs to that card. Every way of making a card asks here first, so that a new one of the same id does not get it.
export function requireUndrawn(records: Records, ids: string[]) {
 if (ids.some(id => drawnOn(records, pageId(id)))) throw new ProductMapError('kept-drawings', t('error.kept-drawings'))
}

// What the canvas holds of cards that the map no longer has. The board of such a card stays while something he drew is on it, so that it is there again when the card is.
// An arrow tied to such a card is let loose where it ends; `ties` is what putBack needs to tie it again.
export function clearOut(model: any, records: Records, board?: string) {
 const all = project(model, records), wanted = new Set(all.map(({ id }: any) => id))
 const remove = [...records.keys()].filter(id => managed(id) && !wanted.has(id) && !drawnOn(records, id))
 const gone = new Set(remove), arrows = new Map<string, any>(), ties: { tie: any; arrow: any; was: Point }[] = []
 const bindings = [...records.values()].filter(record => record.typeName === 'binding')
 for (const tie of bindings) {
  if (!gone.has(tie.toId)) continue
  remove.push(tie.id)
  const arrow = arrows.get(tie.fromId) ?? records.get(tie.fromId)
  if (arrow?.type !== 'arrow') continue
  const { terminal } = tie.props
  const loose = { ...arrow, props: { ...arrow.props, [terminal]: arrowEnd(model, records, bindings.filter(({ fromId }) => fromId === arrow.id), records.get(arrow.id), terminal) } }
  arrows.set(arrow.id, loose)
  ties.push({ tie, arrow: loose, was: arrow.props[terminal] })
 }
 const page = pageId(board ?? star), loosened = [...arrows.values()]
 return { put: [...all.filter((record: any) => record.typeName === 'shape' && record.parentId === page), ...loosened], loosened, remove, ties }
}

// The card, its board and what was tied to it. An arrow he moved, tied to something else or deleted since stays as it is.
export function putBack(model: any, records: Records, { card, board }: { card: any; board?: string }, ties: ReturnType<typeof clearOut>['ties']) {
 const arrows = new Map<string, any>(), own = pageId(card.id), note = board ? shapeId(placementId(board, card.id)) : orphanShapeId(card.id)
 return [
  ...project(model, records).filter((record: any) => record.id === own || record.id === note || record.typeName === 'shape' && record.parentId === pageId(board ?? star)),
  ...ties.flatMap(({ tie, arrow, was }) => {
   const now = records.get(arrow.id), { terminal } = tie.props, end = arrow.props[terminal]
   const tied = [...records.values()].some(other => other.typeName === 'binding' && other.fromId === arrow.id && other.props.terminal === terminal)
   if (tied || tie.toId !== note || now?.parentId !== arrow.parentId || now.x !== arrow.x || now.y !== arrow.y || now.props[terminal].x !== end.x || now.props[terminal].y !== end.y) return []
   arrows.set(arrow.id, { ...now, props: { ...(arrows.get(arrow.id) ?? now).props, [terminal]: was } })
   return [tie]
  }),
  ...arrows.values(),
 ]
}
