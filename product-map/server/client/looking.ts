import { useEffect, useMemo, useRef } from 'react'
import { Box, getArrowBindings, react, renderPlaintextFromRichText, TAB_ID, type Editor, type TLArrowShape, type TLPageId, type TLShape, type TLShapeId } from 'tldraw'
import { projectedNoteMeta, star } from '../../lib/product-map.mjs'
import { levelShift, levelsOf } from './levels.ts'

// A drawing says what it is, its words, what an arrow joins, what a frame or a group holds, and what it lies over: a ring round a card has no words of its own.
export type Shown = { card: string; board?: string }
export type Thing = Shown | { drawing: string; text: string; from?: Thing; to?: Thing; holds?: Thing[]; over?: Thing[] }
type Place = { x: number; y: number; h: number }

// Row by row from the top, and each row from the left: what begins above the middle of the first of a row stands in that row.
export function inReadingOrder<T>(items: T[], placeOf: (item: T) => Place): T[] {
 const rows: { middle: number; items: { item: T; x: number }[] }[] = []
 for (const { item, box } of items.map(item => ({ item, box: placeOf(item) })).sort((a, b) => a.box.y - b.box.y)) {
  const last = rows.at(-1)
  if (last && box.y < last.middle) last.items.push({ item, x: box.x })
  else rows.push({ middle: box.y + box.h / 2, items: [{ item, x: box.x }] })
 }
 return rows.flatMap(row => row.items.sort((a, b) => a.x - b.x).map(({ item }) => item))
}

const inOrder = (editor: Editor, ids: readonly TLShapeId[]) => inReadingOrder([...ids], id => editor.getShapePageBounds(id) ?? { x: 0, y: 0, h: 0 })

export const wordsOf = (editor: Editor, shape: TLShape) => {
 const { richText, name, altText, url } = shape.props as { richText?: Parameters<typeof renderPlaintextFromRichText>[1]; name?: string; altText?: string; url?: string }
 return (richText ? renderPlaintextFromRichText(editor, richText) : name || altText || url || '').slice(0, 2000)
}

// What lies in a part of the board, in every column he sees. A ring round one card also reaches the edge of the next: less than a fifth of the smaller of the two does not count.
function inside(editor: Editor, page: TLPageId, box: Box, of: TLShapeId) {
 const but = editor.getShapeAncestors(of)[0]?.id ?? of
 const { way } = levelsOf(editor), pages = way.get().includes(page) ? levelsOf(editor).levels().map(level => level.page) : [page]
 return pages.flatMap(other => {
  const here = box.clone().expandBy(1).translate({ x: levelShift(editor, page) - levelShift(editor, other), y: 0 })
  return inOrder(editor, editor.getSortedChildIdsForParent(other).filter(id => {
   const bounds = id === but || editor.isShapeHidden(id) ? undefined : editor.getShapePageBounds(id)
   if (!bounds) return false
   const w = Math.min(here.maxX, bounds.maxX) - Math.max(here.minX, bounds.minX), h = Math.min(here.maxY, bounds.maxY) - Math.max(here.minY, bounds.minY)
   return w > 0 && h > 0 && w * h >= Math.min(here.w * here.h, bounds.w * bounds.h) / 5
  }))
 })
}

function thingOf(editor: Editor, id: TLShapeId, deep = true, most = 50): Thing {
 const shape = editor.getShape(id)!, meta = projectedNoteMeta(shape)
 if (meta) return { card: meta.card, board: meta.board }
 const thing = { drawing: shape.type === 'geo' ? (shape.props as { geo: string }).geo : shape.type, text: wordsOf(editor, shape) }
 if (!deep) return thing
 const list = (ids: TLShapeId[], deep: boolean) => ids.length ? ids.slice(0, most).map(at => thingOf(editor, at, deep, most)) : undefined
 const holds = list(inOrder(editor, editor.getSortedChildIdsForParent(id)), true), page = editor.getAncestorPageId(id)!
 if (shape.type !== 'arrow') return { ...thing, holds, over: list(inside(editor, page, editor.getShapePageBounds(id)!, id), false) }
 // An arrow is tied only to things of its own column; what it points at in another is found where it ends.
 const arrow = shape as TLArrowShape, ties = getArrowBindings(editor, arrow)
 const end = (which: 'start' | 'end') => {
  const { x, y } = editor.getShapePageTransform(id).applyToPoint(arrow.props[which])
  const at = ties[which]?.toId ?? inside(editor, page, new Box(x, y, 0, 0), id)[0]
  return at && editor.getShape(at) ? thingOf(editor, at, false) : undefined
 }
 return { ...thing, from: end('start'), to: end('end') }
}

// `most`: how many at each place. What an agent is told is bounded.
export const selectedThings = (editor: Editor, most?: number) => inOrder(editor, editor.getSelectedShapeIds().filter(id => editor.getShape(id))).slice(0, most ?? 200).map(id => thingOf(editor, id, true, most))

// What the service asks of this page alone comes in beside the drawings.
export const ASKED = 'blueprint-asked'

// The selected things, with what a drawing lies over, or what he sees of the board he works on. The canvas can draw only one board at a time.
async function takePicture(editor: Editor) {
 const page = editor.getCurrentPageId(), seen = editor.getViewportPageBounds(), chosen = editor.getSelectedShapeIds()
 const ids = chosen.length ? new Set(chosen.flatMap(id => [id, ...projectedNoteMeta(editor.getShape(id)) ? [] : inside(editor, page, editor.getShapePageBounds(id)!, id).filter(at => editor.getAncestorPageId(at) === page)]))
  : new Set(editor.getSortedChildIdsForParent(page).filter(id => !editor.isShapeHidden(id) && editor.getShapePageBounds(id)?.collides(seen)))
 if (!ids.size) return null
 const { blob } = await editor.toImage([...ids], { format: 'png', background: true, padding: 24 })
 return new Promise<string>((done, failed) => {
  const reader = new FileReader()
  reader.onload = () => done(String(reader.result).split(',')[1])
  reader.onerror = failed
  reader.readAsDataURL(blob)
 })
}

// What the page sends stays below what the service takes.
const LIMIT = 250_000
type Open = { view: string; boards: string[]; beside: string[]; focus: string | null; targets: string[]; detail: string | null; selected: Shown[]; [key: string]: unknown }
type Card = { id: string; text: string; state?: string | null }

// Each view tells the words it draws: the timeline reads the map file itself, and the list is ahead of the canvas after his yes.
export function drawnCards(view: string, { model, list, record }: { model: { title: string; cards: Card[] }; list: { cards: Card[] }; record: { goals: Card[]; bets: Card[] } | null }): Card[] {
 const cards = view === 'time' ? [...record?.goals ?? [], ...record?.bets ?? []].map(({ id, text }) => ({ id, text })) : view === 'list' ? list.cards : model.cards
 return [{ id: star, text: model.title }, ...cards]
}

// What he has open and selected at this moment, with the words the open view draws for every card it names: the map file may say something else by now. A view that draws no state names none.
export function lookOf(editor: Editor, open: Open, cards: Card[]) {
 const board = open.view === 'board', all: Thing[] = board ? selectedThings(editor) : open.selected
 const total = board ? editor.getSelectedShapeIds().length : all.length, byId = new Map(cards.map(card => [card.id, card]))
 for (let n = all.length; ; n >>= 1) {
  const words: Record<string, { text: string; state?: string | null }> = {}
  const name = (id?: string | null) => { const card = id && byId.get(id); if (card) words[card.id] = { text: card.text, state: card.state } }
  const names = (thing?: Thing) => { if (!thing) return; if ('card' in thing) { name(thing.card); name(thing.board) } else [thing.from, thing.to, ...thing.holds ?? [], ...thing.over ?? []].forEach(names) }
  const selected = all.slice(0, n)
  selected.forEach(names);
  [...open.boards, ...open.beside, ...open.targets, open.focus, open.detail].forEach(name)
  const look = { ...open, tab: TAB_ID, at: Date.now(), selected, words, ...(n < total && { left_out: total - n }) }
  if (!n || new Blob([JSON.stringify(look)]).size < LIMIT) return look
 }
}

// `map`: the one this page has loaded. A service that holds another refuses.
export function post(action: string, body: unknown, { map, keepalive }: { map?: string; keepalive?: boolean } = {}) {
 return fetch('/product-map-api/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(map && { 'x-blueprint-map': map }) }, body: JSON.stringify(body), keepalive })
}

// Tells the service what he has open and selected, and when he last touched this page, so that an agent can ask what "this" is. The service keeps it in memory.
export function useLooking(editor: Editor, open: Open, cards: Card[]) {
 const said = JSON.stringify(open), words = useMemo(() => JSON.stringify(cards), [cards]), now = useRef({ open, cards })
 // A page that only loaded was not touched: it may have opened behind the one he looks at.
 const touched = useRef<number | null>(null), older = useRef(false), timer = useRef<number>(undefined)
 now.current = { open, cards }
 const report = () => ({ ...lookOf(editor, now.current.open, now.current.cards), touched: touched.current })
 // Once he pauses: while he drags or types, nothing is worked out.
 const tell = () => {
  window.clearTimeout(timer.current)
  timer.current = window.setTimeout(() => {
   if (older.current) return
   void post('look', report()).then(({ status }) => { older.current = status === 404 }, () => {})
  }, 200)
 }
 useEffect(tell, [said, words])
 useEffect(() => react('tell what is selected', () => {
  // Read so that this runs again: the service may have been started anew, and a drawing he selected may change.
  editor.store.props.collaboration?.status?.get()
  for (const id of editor.getSelectedShapeIds()) editor.getShape(id)
  tell()
 }), [editor])
 useEffect(() => {
  const asked = (event: Event) => {
   const { look: key, picture } = (event as CustomEvent).detail ?? {}
   // At once, with what is on the screen now: an agent waits for it.
   if (typeof key === 'string') void post('look', { ...report(), asked: key }).catch(() => {})
   if (typeof picture !== 'string') return
   // Both of the same moment: he may go on while the picture is drawn.
   const look = report(), drawn = look.view === 'board' ? takePicture(editor) : Promise.resolve(null)
   void drawn.catch(() => null).then(png => post('pictured', { picture, png, look })).catch(() => {})
  }
  window.addEventListener(ASKED, asked)
  return () => window.removeEventListener(ASKED, asked)
 }, [editor])
 useEffect(() => {
  // The page itself puts the focus on a card or a panel when an agent switches the view; only the window coming to the front is his doing.
  const touch = (event: Event) => { if (event.type === 'focus' && event.target !== window) return; touched.current = Date.now(); tell() }
  const kinds = ['pointerdown', 'keydown', 'wheel', 'focus'] as const
  for (const kind of kinds) window.addEventListener(kind, touch, { capture: true, passive: true })
  return () => { window.clearTimeout(timer.current); for (const kind of kinds) window.removeEventListener(kind, touch, { capture: true }) }
 }, [])
 return report
}
