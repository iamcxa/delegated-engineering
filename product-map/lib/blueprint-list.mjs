import { star } from './product-map.mjs'
import { cardChips, prerequisites } from './tech-tree.mjs'

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

export const LIST_VIEWS = ['waiting', 'ready', 'all']

// The cards the way the whiteboard lists them: depth first from the star, each board's cards by rank. A card in
// two boards is listed at its first place; a card the star does not reach comes last, in map order.
function layout(model) {
  const ids = new Set(model.cards.map(card => card.id))
  const byBoard = new Map()
  const parents = new Map()
  for (const placement of model.placements) {
    if (!ids.has(placement.card)) continue
    if (!byBoard.has(placement.board)) byBoard.set(placement.board, [])
    byBoard.get(placement.board).push(placement)
    if (!parents.has(placement.card)) parents.set(placement.card, [])
    parents.get(placement.card).push(placement.board)
  }
  const children = new Map()
  for (const [board, list] of byBoard) {
    list.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || cmp(a.card, b.card))
    children.set(board, list.map(p => p.card))
  }
  const order = []
  const seen = new Set()
  const walk = board => {
    for (const card of children.get(board) ?? []) {
      if (seen.has(card)) continue
      seen.add(card)
      order.push(card)
      walk(card)
    }
  }
  walk(star)
  for (const card of ids) if (!seen.has(card)) { seen.add(card); order.push(card); walk(card) }
  const place = new Map(order.map((card, i) => [card, i]))
  const owner = card => [...(parents.get(card) ?? [])].sort((a, b) => (place.get(a) ?? -1) - (place.get(b) ?? -1) || cmp(a, b))[0] ?? star
  return { order, children, parents, owner }
}

function above(parents, card) {
  const found = new Set()
  const queue = [...(parents.get(card) ?? [])]
  for (let i = 0; i < queue.length; i++) {
    if (found.has(queue[i]) || queue[i] === star) continue
    found.add(queue[i])
    queue.push(...(parents.get(queue[i]) ?? []))
  }
  return found
}

const split = text => (text.includes('｜') ? [text.slice(0, text.indexOf('｜')), text.slice(text.indexOf('｜') + 1)] : ['', text])

// The blockers of a card that are not done: its own, and the ones inherited from the cards above it. A card the
// library does not call blocked has none open, so the list never disagrees with the 全圖 chips.
export function openBlockers(model, chips, card) {
  if (!chips[card]?.blocked) return { direct: [], inherited: [] }
  const { parents } = layout(model)
  const open = owner => [...new Set(model.dependencies.filter(d => d.blocked === owner && d.blocker !== card && chips[d.blocker]?.status !== 'done').map(d => d.blocker))]
  const direct = open(card)
  const inherited = [...new Set([...above(parents, card)].flatMap(open))].filter(b => !direct.includes(b))
  return { direct, inherited }
}

export function listRows(model, chips = cardChips(model)) {
  const { order, children, owner, parents } = layout(model)
  const text = new Map(model.cards.map(card => [card.id, card.text]))
  const outcome = card => {
    let at = card
    for (let i = 0; i < model.cards.length && owner(at) !== star; i++) at = owner(at)
    return at
  }
  return order.map(id => {
    const board = owner(id)
    const { direct, inherited } = openBlockers(model, chips, id)
    return {
      id,
      title: split(text.get(id))[1],
      parent: board === star ? null : board,
      parentTitle: board === star ? '' : split(text.get(board))[1],
      role: split(text.get(outcome(id)))[0],
      status: chips[id]?.status ?? 'not-started',
      leaf: !(children.get(id)?.length),
      startable: Boolean(chips[id]?.startable),
      blockers: direct.length + inherited.length,
      known: parents.has(id),
    }
  })
}

const inView = {
  waiting: row => row.leaf && row.status === 'waiting',
  ready: row => row.leaf && row.startable,
  all: () => true,
}

export function viewRows(rows, view, query = '') {
  const q = query.trim().toLowerCase()
  return rows.filter(row => inView[view](row) && (!q || row.title.toLowerCase().includes(q)))
}

export function viewCounts(rows) {
  return Object.fromEntries(LIST_VIEWS.map(view => [view, rows.filter(inView[view]).length]))
}

// The detail panel reads the whole chain from the library's own ranking: leaves still open first, then the done ones.
export function chainOf(model, chips, card) {
  const { ranked, done } = prerequisites(model, [card])
  const chain = [...ranked, ...done].map(entry => entry.card)
  const { direct, inherited } = openBlockers(model, chips, card)
  return {
    chain,
    notDone: chain.filter(id => chips[id]?.status !== 'done'),
    direct,
    inherited,
    waiting: [...new Set(model.dependencies.filter(d => d.blocker === card).map(d => d.blocked))],
  }
}

export function pathOf(model, card) {
  const { owner } = layout(model)
  const text = new Map(model.cards.map(item => [item.id, item.text]))
  const trail = []
  for (let at = owner(card), n = 0; at !== star && n < model.cards.length; at = owner(at), n++) trail.unshift(split(text.get(at))[1])
  return trail
}

// One card at a time, in the order given. `write(card)` resolves to what undo needs; the first refusal stops the batch
// and names its card, and everything written before it stays written.
export async function runBatch(cards, write, onProgress) {
  const written = []
  for (const [i, card] of cards.entries()) {
    onProgress?.(i, cards.length)
    try {
      written.push({ card, ...(await write(card)) })
    } catch (error) {
      return { written, stopped: { card, error } }
    }
  }
  onProgress?.(cards.length, cards.length)
  return { written, stopped: null }
}

// Undo writes back only what was written, each with the revision its own write returned.
export async function undoBatch(written, restore) {
  const done = []
  for (const entry of written) {
    try {
      await restore(entry)
      done.push(entry.card)
    } catch (error) {
      return { restored: done, stopped: { card: entry.card, error } }
    }
  }
  return { restored: done, stopped: null }
}
