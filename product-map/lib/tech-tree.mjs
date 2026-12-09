import { cardStatus, star } from './product-map.mjs'

export const CARD_W = 148
export const CARD_H = 58
export const STEP_X = 176
export const STEP_Y = 112
export const PAD = 48
export const LANE_GAP = 96
export const LANE_LIMIT = 5

// Card ids are free text, so a plain object keyed by id would lose `constructor` or `__proto__`; keep Maps inside and
// build the returned records with own properties only.
const record = entries => {
  const out = {}
  for (const [key, value] of entries) Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true })
  return out
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

function index(model) {
  const cards = new Map(model.cards.map(card => [card.id, card]))
  const boardOrder = new Map([[star, -1], ...model.cards.map((card, i) => [card.id, i])])
  const byBoard = new Map()
  for (const placement of model.placements) {
    if (!cards.has(placement.card)) continue
    if (!byBoard.has(placement.board)) byBoard.set(placement.board, [])
    byBoard.get(placement.board).push(placement)
  }
  const children = new Map()
  const parents = new Map()
  for (const [board, list] of byBoard) {
    list.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0) || cmp(a.card, b.card))
    children.set(board, list.map(p => p.card))
    for (const { card } of list) {
      if (!parents.has(card)) parents.set(card, [])
      parents.get(card).push(board)
    }
  }
  for (const list of parents.values()) list.sort((a, b) => (boardOrder.get(a) ?? Infinity) - (boardOrder.get(b) ?? Infinity) || cmp(a, b))
  return { cards, children, parents, dependencies: model.dependencies ?? [] }
}

function tidy(root, ix, x0, y0, owns) {
  const positions = new Map()
  let leaves = 0
  const walk = (id, depth) => {
    const kids = (ix.children.get(id) ?? []).filter(child => owns(id, child) && !positions.has(child))
    if (!kids.length) {
      positions.set(id, { x: x0 + leaves++ * STEP_X, y: y0 + depth * STEP_Y })
      return
    }
    const own = { x: 0, y: y0 + depth * STEP_Y }
    positions.set(id, own)
    for (const kid of kids) walk(kid, depth + 1)
    const xs = kids.map(kid => positions.get(kid).x)
    own.x = (Math.min(...xs) + Math.max(...xs)) / 2
  }
  walk(root, 0)
  return positions
}

const firstParent = ix => (parent, child) => ix.parents.get(child)?.[0] === parent

export function treeLayout(model) {
  const ix = index(model)
  const positions = tidy(star, ix, PAD, PAD, firstParent(ix))
  const shared = []
  for (const [card, boards] of ix.parents) if (boards.length > 1 && positions.has(card)) shared.push([card, boards.length - 1])
  return { positions: record(positions), shared: record(shared) }
}

function ownersOf(ix, card) {
  const owners = []
  let at = ix.parents.get(card)?.[0]
  while (at && at !== star && !owners.includes(at)) {
    owners.unshift(at)
    at = ix.parents.get(at)?.[0]
  }
  return owners
}

// positions holds the subtree only; lane cards carry their own coordinates, because one outside card can sit in both lanes.
export function focusLayout(model, card) {
  const ix = index(model)
  if (!ix.cards.has(card)) throw new Error(`unknown card: ${card}`)
  const local = tidy(card, ix, 0, 0, () => true)
  const inside = new Set(local.keys())
  const outsideOf = pick => dep => inside.has(pick(dep).inside) && !inside.has(pick(dep).outside)
  const left = ix.dependencies.filter(outsideOf(d => ({ inside: d.blocked, outside: d.blocker })))
  const right = ix.dependencies.filter(outsideOf(d => ({ inside: d.blocker, outside: d.blocked })))
  const xs = [...local.values()].map(p => p.x)
  const top = PAD + 52
  const shift = (left.length ? PAD + CARD_W + LANE_GAP : PAD + 40) - Math.min(...xs)
  const positions = new Map([...local].map(([id, p]) => [id, { x: p.x + shift, y: p.y + top }]))

  const lane = (links, outsideKey, insideKey, x) => {
    const anchor = new Map()
    for (const link of links) {
      const y = positions.get(link[insideKey]).y
      anchor.set(link[outsideKey], Math.min(anchor.get(link[outsideKey]) ?? Infinity, y))
    }
    const sorted = [...anchor.keys()].sort((a, b) => anchor.get(a) - anchor.get(b) || cmp(a, b))
    const shown = sorted.slice(0, LANE_LIMIT)
    const cards = shown.map((id, i) => ({ card: id, x, y: top - 8 + 24 + i * (CARD_H + 20) }))
    return { x, cards, more: sorted.length - shown.length }
  }
  const rightX = Math.max(...xs) + shift + CARD_W + LANE_GAP
  const lanes = {
    left: left.length ? lane(left, 'blocker', 'blocked', PAD) : { x: null, cards: [], more: 0 },
    right: right.length ? lane(right, 'blocked', 'blocker', rightX) : { x: null, cards: [], more: 0 },
  }
  const otherBlockers = lanes.right.cards.map(({ card: id }) =>
    [id, new Set(ix.dependencies.filter(d => d.blocked === id && !inside.has(d.blocker)).map(d => d.blocker)).size])
  return { positions: record(positions), lanes, owners: ownersOf(ix, card), otherBlockers: record(otherBlockers) }
}

// Only leaves are ranked: a card with children has no work of its own, so its leaves are listed with the reach and distance through it.
export function prerequisites(model, targets) {
  const ix = index(model)
  const children = new Map([...ix.children].map(([id, list]) => [id, new Set(list)]))
  const status = new Map(model.cards.map(c => [c.id, cardStatus(ix.cards, children, c.id)]))
  const blockersOf = id => ix.dependencies.filter(d => d.blocked === id).map(d => d.blocker)
  const isBlocked = id => status.get(id) !== 'done' && blockersOf(id).some(b => status.get(b) !== 'done')
  const reach = new Map()
  const distance = new Map()
  for (const target of new Set(targets)) {
    if (!ix.cards.has(target)) continue
    const seen = new Map([[target, 0]])
    const queue = [target]
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i]
      for (const next of [...(ix.children.get(at) ?? []), ...blockersOf(at)]) {
        if (seen.has(next)) continue
        seen.set(next, seen.get(at) + 1)
        queue.push(next)
      }
    }
    for (const [id, d] of seen) {
      if (!reach.has(id)) reach.set(id, new Set())
      reach.get(id).add(target)
      distance.set(id, Math.min(distance.get(id) ?? Infinity, d))
    }
  }
  const isTarget = id => targets.includes(id)
  const leaf = id => !(ix.children.get(id)?.length)
  const reached = [...reach.keys()].filter(id => !isTarget(id) && leaf(id))
  const entry = id => ({
    card: id,
    targetsReached: reach.get(id).size,
    distance: distance.get(id),
    startable: (status.get(id) === 'not-started' || status.get(id) === 'in-progress') && !isBlocked(id),
  })
  const name = id => ix.cards.get(id).text
  const ranked = reached.filter(id => status.get(id) !== 'done').map(entry).sort((a, b) =>
    b.targetsReached - a.targetsReached || Number(b.startable) - Number(a.startable) ||
    a.distance - b.distance || cmp(name(a.card), name(b.card)) || cmp(a.card, b.card))
  const done = reached.filter(id => status.get(id) === 'done').map(entry).sort((a, b) =>
    a.distance - b.distance || cmp(name(a.card), name(b.card)) || cmp(a.card, b.card))
  return { ranked, done }
}
