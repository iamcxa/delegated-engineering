import { atom, computed, type Atom, type Computed, type Editor, type TLPageId, type TLShapeId } from 'tldraw'
import { MINDMAP_CARD_X, pageId, projectedNoteMeta, star } from '../../lib/product-map.mjs'
import type { Face } from '../../lib/timeline.mjs'
import { spaceOf } from './cards.ts'
import { levelsOf } from './levels.ts'

type Item = { id: TLShapeId; card: string; rank: number; x: number; y: number; slot: number; second: boolean }
// The cards of a board from the top down. The goals that run stand first and the others are folded away under a line;
// of the bets the older ones, which were worked on without being taken, stand under a line of their own.
export type Column = { items: Item[]; folded: Item[]; ordered: string[]; line?: { kind: 'goals' | 'bets'; y: number; n: number; open: boolean }; end: number }

const LINE = 34

type Own = { sent: Atom<string | undefined>; faces: Atom<Record<string, Face>>; open: Atom<boolean>; seek: Atom<boolean>; goals: Computed<Column>; hidden: Computed<ReadonlySet<TLShapeId>> }
const byEditor = new WeakMap<Editor, Own>()
export function columnsOf(editor: Editor): Own {
 let own = byEditor.get(editor)
 if (!own) {
  const goals = computed<Column>('column of the goals', () => columnOf(editor, star))
  own = {
   // The board of a new card that is on its way to the map.
   sent: atom<string | undefined>('board of the card sent', undefined),
   // What each goal, bet and waiting piece says on its card, as the timeline reads it.
   faces: atom<Record<string, Face>>('card faces', {}),
   open: atom('the other goals are unfolded', false),
   seek: atom('he looks for a card', false),
   goals,
   hidden: computed('folded goals', () => new Set(goals.get().folded.map(({ id }) => id)), { isEqual: (a, b) => a instanceof Set && [...a].join() === [...b].join() }),
  }
  byEditor.set(editor, own)
 }
 return own
}
// The board a new card goes to: that of the column he works on, and once it is sent the one it was sent to.
export function addBoard(editor: Editor): string | undefined {
 const page = editor.getCurrentPageId()
 return columnsOf(editor).sent.get() ?? (page === pageId(star) ? star : page.startsWith('page:product-') ? page.slice('page:product-'.length) : undefined)
}
export const isFolded = (editor: Editor, id: TLShapeId) => columnsOf(editor).hidden.get().has(id)

export function columnOf(editor: Editor, board: string): Column {
 const { faces, open, seek } = columnsOf(editor)
 const known = faces.get(), page = pageId(board) as TLPageId
 const cards = editor.getSortedChildIdsForParent(page).flatMap(id => {
  const shape = editor.getShape(id)!, meta = projectedNoteMeta(shape)
  if (!meta?.placement || meta.board !== board) return []
  const face = known[meta.card]
  return [{ id, card: meta.card, rank: meta.rank ?? Infinity, x: shape.x, y: shape.y, slot: 0, second: board === star ? !face?.runs : face?.look === 'older' }]
 }).sort((a, b) => a.rank - b.rank)
 const ordered = cards.map(({ card }) => card)
 const first = cards.filter(({ second }) => !second), second = cards.filter(({ second }) => second)
 const { stride, height } = spaceOf(editor, page)
 const lined = second.length > 0 && (board !== star || first.length > 0)
 // The goal whose bets he sees, or the one he has just gone to, never stands folded.
 const kept = (item: Item) => levelsOf(editor).way.get()[1] === pageId(item.card) || editor.getSelectedShapeIds().includes(item.id)
 const unfolded = board !== star || !lined || open.get() || seek.get()
 const [seen, folded] = [second.filter(item => unfolded || kept(item)), second.filter(item => !unfolded && !kept(item))]
 const under = first.length * stride + (lined ? LINE : 0)
 const items = [...first, ...seen], all = [...items, ...folded]
 all.forEach((item, at) => { item.slot = at < first.length ? at * stride : under + (at - first.length) * stride })
 return {
  items, folded, ordered,
  ...(lined ? { line: { kind: board === star ? 'goals' : 'bets', y: first.length * stride, n: second.length, open: open.get() } } : {}),
  end: items.length ? items.at(-1)!.slot + height : 0,
 }
}

// The place a card lands on: the nearest one among those it stands with, since what it says decides on which side of the line it is.
export function landing({ items }: Column, card: string, y: number): number {
 const from = items.findIndex(item => item.card === card)
 return items.reduce((best, item, at) => item.second === items[from].second && Math.abs(item.slot - y) < Math.abs(items[best].slot - y) ? at : best, from)
}
// The order of all its cards when a card lands on that place, the folded ones included.
export function orderAfter({ items, ordered }: Column, card: string, to: number): string[] {
 const from = items.findIndex(item => item.card === card)
 if (from === to) return ordered
 const rest = ordered.filter(id => id !== card)
 rest.splice(rest.indexOf(items[to].card) + (to > from ? 1 : 0), 0, card)
 return rest
}

// Cards that no goal holds stand under the column of the goals, below their heading.
export function unplacedPlaces(editor: Editor): { id: TLShapeId; x: number; y: number }[] {
 const page = pageId(star) as TLPageId, { end } = columnsOf(editor).goals.get(), { stride } = spaceOf(editor, page)
 const top = end ? end + 45 : 0
 const loose = editor.getSortedChildIdsForParent(page).filter(id => { const meta = projectedNoteMeta(editor.getShape(id)); return meta && !meta.placement })
 const heading = 'shape:product-unreachable' as TLShapeId
 return !loose.length || !editor.getShape(heading) ? [] : [{ id: heading, x: MINDMAP_CARD_X, y: top }, ...loose.map((id, at) => ({ id, x: MINDMAP_CARD_X, y: top + 60 + at * stride }))]
}
