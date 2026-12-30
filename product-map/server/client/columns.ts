import { atom, computed, type Atom, type Computed, type Editor, type TLPageId, type TLShapeId } from 'tldraw'
import { MINDMAP_CARD_X, pageId, projectedNoteMeta, star } from '../../lib/product-map.mjs'
import type { Face } from '../../lib/timeline.mjs'
import type { Mark } from './talks.ts'
import { kindOf, spaceOf } from './cards.ts'
import { isDrawing, levelsOf } from './levels.ts'

type Item = { id: TLShapeId; card: string; rank: number; x: number; y: number; slot: number; second: boolean }
// The cards of a board from the top down. The goals that run stand first and the others are folded away under a line;
// of the bets the older ones, which were worked on without being taken, stand under a line of their own.
export type Column = { items: Item[]; folded: Item[]; ordered: string[]; line?: { kind: 'goals' | 'bets'; y: number; n: number; open: boolean }; add?: number; gone?: number; left?: number; end: number }
// A card he took away: the number of cards that stood above it, and the key that brings it back.
export type Gone = { card: string; name: string; board: string; at: number; back: string }
export type Added = { card: string; seen: string }
// What he saw when he said yes to 拿掉: the mark of the card, and the words that would go with it.
export type Shown = { seen: string; words: string }
// A card that stays, and what keeps it: the words, and the cards a press leads to. With `ask`, a question whether it goes.
export type Refused = { card: string; board: string; key: string; text: string; to: string[]; ask?: Shown }

const LINE = 34
const GAP = 12

type Own = { sent: Atom<string | undefined>; line: Atom<{ board: string; height: number } | undefined>; drafts: Atom<Record<string, string>>; added: Atom<Added | undefined>; gone: Atom<Gone | undefined>; refused: Atom<Refused | undefined>; faces: Atom<Record<string, Face>>; marks: Atom<Record<string, Mark>>; open: Atom<boolean>; seek: Atom<boolean>; goals: Computed<Column>; hidden: Computed<ReadonlySet<TLShapeId>> }
const byEditor = new WeakMap<Editor, Own>()
export function columnsOf(editor: Editor): Own {
 let own = byEditor.get(editor)
 if (!own) {
  const goals = computed<Column>('column of the goals', () => columnOf(editor, star))
  own = {
   // The board of a new card that is on its way to the map.
   sent: atom<string | undefined>('board of the card sent', undefined),
   // The line he writes a new goal or bet on, where its card will stand; `drafts` holds the words of each board that are not sent yet.
   line: atom<{ board: string; height: number } | undefined>('line of the new card', undefined),
   drafts: atom<Record<string, string>>('words of new cards', {}),
   // The card he added last, as it was then, as long as it can be taken back on the card itself.
   added: atom<Added | undefined>('card just added', undefined),
   gone: atom<Gone | undefined>('card taken away', undefined),
   refused: atom<Refused | undefined>('card that stays', undefined),
   // What each goal, bet and waiting piece says on its card, as the timeline reads it.
   faces: atom<Record<string, Face>>('card faces', {}),
   // Where he asked something on the whiteboard, and whether it is answered.
   marks: atom<Record<string, Mark>>('questions at cards', {}, { isEqual: (a, b) => JSON.stringify(a) === JSON.stringify(b) }),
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
// Goals and bets are added in their column; a board shown alone has the form.
export const takesLine = (editor: Editor, board: string) => {
 const page = pageId(board) as TLPageId
 return (board === star || kindOf(editor, page) === 'outcome') && levelsOf(editor).levels().some(level => level.page === page)
}
// The boards of cards that are not on the map any more, as long as something he drew is on them.
export const boardsLeft = (editor: Editor) => {
 const pages = editor.getPages().filter(({ id }) => id.startsWith('page:product-') && editor.getSortedChildIdsForParent(id).some(child => isDrawing(editor, child)))
 if (!pages.length) return pages
 const known = new Set(editor.store.allRecords().flatMap(record => { const meta = record.typeName === 'shape' ? projectedNoteMeta(record) : undefined; return meta ? [pageId(meta.card)] : [] }))
 return pages.filter(({ id }) => !known.has(id))
}
export const isFolded = (editor: Editor, id: TLShapeId) => columnsOf(editor).hidden.get().has(id)

export function columnOf(editor: Editor, board: string): Column {
 const { faces, open, seek, line, gone } = columnsOf(editor)
 const known = faces.get(), page = pageId(board) as TLPageId
 const cards = editor.getSortedChildIdsForParent(page).flatMap(id => {
  const shape = editor.getShape(id)!, meta = projectedNoteMeta(shape)
  if (!meta?.placement || meta.board !== board) return []
  const face = known[meta.card]
  return [{ id, card: meta.card, rank: meta.rank ?? Infinity, x: shape.x, y: shape.y, slot: 0, second: board === star ? Boolean(face && !face.inSight) : face?.look === 'older' }]
 }).sort((a, b) => a.rank - b.rank)
 const ordered = cards.map(({ card }) => card)
 const first = cards.filter(({ second }) => !second), second = cards.filter(({ second }) => second)
 const { stride, height } = spaceOf(editor, page)
 const lined = second.length > 0 && (board !== star || first.length > 0)
 // The goal whose bets he sees, or the one he has just gone to, never stands folded.
 const kept = (item: Item) => levelsOf(editor).way.get()[1] === pageId(item.card) || editor.getSelectedShapeIds().includes(item.id)
 const unfolded = board !== star || !lined || open.get() || seek.get()
 const [seen, folded] = [second.filter(item => unfolded || kept(item)), second.filter(item => !unfolded && !kept(item))]
 const gap = gone.get()?.board === board && gone.get()!.at >= 0 ? Math.min(gone.get()!.at, first.length) : undefined
 const add = first.length * stride + (gap === undefined ? 0 : LINE), written = line.get()?.board === board ? line.get()!.height + GAP : undefined
 const row = !takesLine(editor, board) ? 0 : written ?? (board === star ? 0 : LINE)
 const under = add + row + (lined ? LINE : 0)
 const items = [...first, ...seen], all = [...items, ...folded]
 all.forEach((item, at) => { item.slot = at < first.length ? at * stride + (gap !== undefined && at >= gap ? LINE : 0) : under + (at - first.length) * stride })
 const end = Math.max(items.length ? items.at(-1)!.slot + height : 0, row ? add + row - GAP : 0, gap === undefined ? 0 : gap * stride + LINE - GAP, folded.length ? under - GAP : 0)
 const boards = board === star && boardsLeft(editor).length > 0
 return {
  items, folded, ordered,
  ...(lined ? { line: { kind: board === star ? 'goals' : 'bets', y: add + row, n: second.length, open: open.get() } } : {}),
  ...(row ? { add } : {}),
  ...(gap === undefined ? {} : { gone: gap * stride }),
  ...(boards ? { left: end + GAP } : {}),
  end: end + (boards ? LINE : 0),
 }
}

// Whether a line stands right under a card in place of another card, and whether that card is the first of its column.
export function lineUnder(editor: Editor, id: TLShapeId): 'first' | 'later' | undefined {
 const meta = projectedNoteMeta(editor.getShape(id))
 if (!meta?.placement) return
 const { items, line, add, gone, left } = columnOf(editor, meta.board), at = items.findIndex(item => item.id === id)
 const { stride } = spaceOf(editor, pageId(meta.board) as TLPageId)
 return at >= 0 && [line?.y, add, gone, left].includes(items[at].slot + stride) ? at ? 'later' : 'first' : undefined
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
