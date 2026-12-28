import { hierarchy, ProductMapError, reorderPlacements, revisionOf, star, validDay } from './product-map.mjs'

export const BET_TEXTS = ['why', 'reached', 'time_up', 'approach', 'not_now', 'traps']
// What an idea is for when it is for a goal that is not on the map yet.
export const NEW_GOAL = 'new-goal'
const AGREED = [...BET_TEXTS, 'days', 'start', 'end', 'appetite_minutes', 'taken']

export const today = () => new Date().toLocaleDateString('sv-SE')

const object = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const filled = (value) => typeof value === 'string' && value.trim().length > 0
const whole = (value, least) => Number.isSafeInteger(value) && value >= least
const optional = (value, test) => value === undefined || test(value)
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const yes = (value) => object(value) && validDay(value.day) && filled(value.by)
const refuse = (message, status = 422, code = 'invalid-record') => { throw new ProductMapError(code, message, status) }
const cardOf = (model, id) => model.cards.find((card) => card.id === id)
// An idea and the piece it became are one thing, so either id finds it.
export const ideaOf = (model, id) => id === undefined ? undefined : model.ideas?.find((idea) => idea.id === id) ?? model.ideas?.find((idea) => idea.card === id)
const nameOf = (model, id) => cardOf(model, id)?.text ?? ideaOf(model, id)?.words ?? id
const boardsOf = (model, id) => model.placements.filter((edge) => edge.card === id).map((edge) => edge.board)
export const piecesOf = (model, id) => model.placements.map((edge, index) => ({ ...edge, index })).filter((edge) => edge.board === id)
  .sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || a.index - b.index).map(({ card }) => ({ id: card, text: nameOf(model, card) }))
const inForce = (trade) => Boolean(trade.agreed && !trade.back)
const allTrades = (model) => model.cards.flatMap((card) => (card.bet?.trades ?? []).map((trade) => ({ bet: card.id, ...trade })))
const byTurn = (trades) => [...trades].sort((a, b) => (a.turn ?? 0) - (b.turn ?? 0))
const lastMove = (model, piece) => byTurn(allTrades(model).filter((trade) => inForce(trade) && (trade.out === piece || trade.in_card === piece))).at(-1)

export function validateGoals(model) {
  const check = (ok, where) => { if (!ok) throw new ProductMapError('invalid-map', `The map holds an unreadable value in ${where}.`, 422) }
  const changes = (list) => optional(list, (value) => Array.isArray(value) && value.every((item) => yes(item) && filled(item.field)))
  if (model.product !== undefined) check(object(model.product) && whole(model.product.revision, 0) && Array.isArray(model.product.rules) && model.product.rules.every(filled), 'product')
  if (model.ideas !== undefined) {
    check(Array.isArray(model.ideas) && new Set(model.ideas.map((idea) => idea?.id)).size === model.ideas.length, 'ideas')
    for (const idea of model.ideas) {
      const { cost, became } = idea ?? {}
      check(filled(idea?.id) && whole(idea.revision, 0) && filled(idea.words) && validDay(idea.day) && filled(idea.place) && optional(idea.about, filled) &&
        optional(cost, (value) => object(value) && optional(value.hours, (hours) => Number.isFinite(hours) && hours > 0) && optional(value.pushes_out, filled) && optional(value.fits, (fits) => typeof fits === 'boolean')) &&
        optional(became, (value) => object(value) && validDay(value.day) && (value.state === 'dropped' || (value.state === 'bet' && filled(value.bet)))), `the idea ${idea?.id}`)
    }
  }
  for (const { id, goal, bet, waits } of model.cards) {
    check(optional(goal, (value) => object(value) && optional(value.reached, filled) && optional(value.stands, (stands) => object(stands) && filled(stands.text) && validDay(stands.day) && filled(stands.source)) && optional(value.agreed, yes) && optional(value.run, (run) => ['running', 'aside'].includes(run)) && changes(value.changes)), `goal of the card ${id}`)
    check(optional(waits, (value) => object(value) && filled(value.for) && validDay(value.since)), `waits of the card ${id}`)
    check(optional(bet, (value) => object(value) && BET_TEXTS.every((name) => optional(value[name], filled)) && optional(value.days, (days) => whole(days, 1)) && optional(value.taken, (taken) => yes(taken) && optional(taken.pieces, (list) => Array.isArray(list) && list.every((piece) => filled(piece?.id) && typeof piece.text === 'string')) && optional(taken.trades, Array.isArray)) && changes(value.changes) &&
      optional(value.trades, (trades) => Array.isArray(trades) && new Set(trades.map((trade) => trade?.id)).size === trades.length &&
        trades.every((trade) => filled(trade?.id) && validDay(trade.proposed) && (filled(trade.in) || filled(trade.out)) && optional(trade.agreed, yes) && optional(trade.back, yes) && (trade.agreed || !trade.back) && optional(trade.turn, (turn) => whole(turn, 1)) && optional(trade.behind, (piece) => piece === null || filled(piece))))), `bet of the card ${id}`)
  }
}

function agreedFields(card) {
  const { bet = {}, plan = {} } = card
  return {
    ...Object.fromEntries(BET_TEXTS.map((name) => [name, bet[name] ?? null])),
    days: bet.days ?? null,
    start: plan.start ?? null,
    end: plan.target_day ?? plan.end ?? null,
    appetite_minutes: plan.appetite_minutes ?? plan.workload_minutes ?? null,
    taken: bet.taken ?? null,
  }
}

// What differs between two versions of a map that only the owner of the map may decide.
export function ownerChanges(before, after) {
  const found = []
  const old = new Map(before.cards.map((card) => [card.id, card]))
  const now = new Map(after.cards.map((card) => [card.id, card]))
  for (const id of new Set([...old.keys(), ...now.keys()])) {
    const was = old.get(id) ?? {}
    const is = now.get(id) ?? {}
    const add = (kind, field, from, to) => found.push({ card: id, kind, field, from: from ?? null, to: to ?? null })
    if (was.bet?.taken || is.bet?.taken) {
      const [from, to] = [agreedFields(was), agreedFields(is)]
      for (const field of was.bet?.taken ? AGREED : ['taken']) if (!same(from[field], to[field])) add('bet', field, from[field], to[field])
      const [stood, stands] = [before, after].map((model) => boardsOf(model, id).sort())
      if (was.bet?.taken && !same(stood, stands)) add('bet', 'under', stood, stands)
    }
    if (was.goal?.agreed || is.goal?.agreed) {
      for (const field of was.goal?.agreed ? ['reached', 'agreed'] : ['agreed']) if (!same(was.goal?.[field], is.goal?.[field])) add('goal', field, was.goal?.[field], is.goal?.[field])
    }
    const trades = (card) => new Map((card.bet?.trades ?? []).map((trade) => [trade.id, trade]))
    const [from, to] = [trades(was), trades(is)]
    for (const trade of new Set([...from.keys(), ...to.keys()])) {
      if ((from.get(trade)?.agreed || to.get(trade)?.agreed) && !same(from.get(trade), to.get(trade))) add('trade', trade, from.get(trade), to.get(trade))
    }
  }
  return found
}

// Every write of the map file passes here: an agent's word on the owner's matters stops, and the owner's own change of what was agreed keeps what stood there.
export function keepAgreed(before, after, by) {
  const owners = ownerChanges(before, after)
  if (!owners.length) return owners
  if (!by) refuse(`Only the owner of this map decides this: ${owners.map(({ card, kind, field }) => `${kind} ${field} of ${card}`).join(', ')}.`, 403, 'owner-only')
  for (const { card: id, kind, field, from } of owners) {
    const was = cardOf(before, id)
    const card = cardOf(after, id)
    if (kind === 'bet' && card?.bet?.taken) {
      const { reached, start, end } = agreedFields(card)
      if (!reached || !start || !end) throw new ProductMapError('invalid-record', 'A taken bet says how it is reached and has an end day: give --reached and --end.', 422, { messageCode: 'taken-bet-blank' })
    }
    if (kind === 'goal' && card?.goal?.agreed && !card.goal.reached) refuse('A goal is agreed by how it is reached, and that is blank: give --reached.')
    if (kind === 'trade' || !card || !(kind === 'bet' ? was?.bet?.taken : was?.goal?.agreed)) continue
    card[kind] = { ...card[kind], changes: [...(card[kind]?.changes ?? []), { day: today(), by, field, from }] }
  }
  return owners
}

const current = (held, given) => {
  if (held !== given) refuse(`Revision ${given} is stale: it is at revision ${held} now. Read it again.`, 409, 'conflict')
}
const put = (target, name, value) => { if (value === null || value === undefined) delete target[name]; else target[name] = value }
const stillSeen = (seen, now) => {
  if (!same(seen, now)) refuse(seen ? 'The words, the cost or the pieces this covers changed since they were shown. Show it again.' : 'A yes to a trade says what was shown: send it as seen.', 409, 'conflict')
}
const keep = (card, name, value) => put(card, name, value && Object.keys(value).length ? value : undefined)

function changeCard(model, { card: id, revision, set, seen }, { day, by }) {
  const card = cardOf(model, id)
  if (!card) refuse(`No card with id ${id}.`, 404)
  current(revisionOf(card), revision)
  const level = hierarchy(model).get(id)
  const only = (levels, names) => {
    const given = names.filter((name) => Object.hasOwn(set, name))
    if (given.length && !levels.includes(level)) refuse(`${given.join(', ')} belong${given.length > 1 ? '' : 's'} to a card of level ${levels.join(' or ')}; ${id} is ${level ?? 'unreachable'}.`)
  }
  only(['outcome', 'bet'], ['reached'])
  only(['outcome'], ['agreed', 'run', 'stands', 'source', 'day'])
  only(['bet'], ['why', 'time_up', 'approach', 'not_now', 'traps', 'days', 'start', 'end', 'taken'])
  only(['bet', 'slice', 'sub-slice'], ['waits_for', 'since'])
  const before = JSON.stringify(card)
  if (level === 'outcome') {
    const goal = { ...card.goal }
    for (const name of ['reached', 'run']) if (Object.hasOwn(set, name)) put(goal, name, set[name])
    if (set.stands) {
      if (!filled(set.source)) refuse('Where a goal stands says where that was read: give --source.')
      goal.stands = { text: set.stands, day: set.day ?? day, source: set.source }
    } else if (set.source || set.day) refuse('--source and --day belong to a sentence on where the goal stands: give --stands.')
    else if (set.stands === null) delete goal.stands
    if (Object.hasOwn(set, 'agreed')) put(goal, 'agreed', set.agreed && { day: set.agreed, by })
    keep(card, 'goal', goal)
  } else if (level === 'bet') {
    const bet = { ...card.bet }
    const plan = { ...card.plan }
    for (const name of [...BET_TEXTS, 'days']) if (Object.hasOwn(set, name)) put(bet, name, set[name])
    if (Object.hasOwn(set, 'start')) put(plan, 'start', set.start)
    if (Object.hasOwn(set, 'end')) { delete plan.end; put(plan, 'target_day', set.end) }
    if (Object.hasOwn(set, 'taken')) {
      if (set.taken && seen !== undefined) stillSeen(seen, piecesOf(model, id))
      if (set.taken && !plan.start) plan.start = set.taken
      const trades = (bet.trades ?? []).filter(inForce).map((trade) => trade.id)
      put(bet, 'taken', set.taken && { day: set.taken, by, pieces: piecesOf(model, id), ...(trades.length ? { trades } : {}) })
    }
    keep(card, 'bet', bet)
    keep(card, 'plan', plan)
  }
  if (Object.hasOwn(set, 'waits_for') || Object.hasOwn(set, 'since')) {
    const who = Object.hasOwn(set, 'waits_for') ? set.waits_for : card.waits?.for
    if (!who && set.since) refuse('--since needs --waits-for: whom the card waits for.')
    put(card, 'waits', who && { ...card.waits, for: who, since: set.since ?? (who === card.waits?.for ? card.waits.since : day) })
  }
  if (JSON.stringify(card) === before) return { unchanged: true }
  card.revision = revision + 1
  return {}
}

function changeProduct(model, { revision, add_rule, drop_rule }) {
  const held = model.product ?? { rules: [], revision: 0 }
  current(held.revision, revision)
  let rules = held.rules
  if (drop_rule !== undefined) {
    if (!rules.includes(drop_rule)) refuse(`The product holds no line ${JSON.stringify(drop_rule)}; give it exactly as levels prints it.`)
    rules = rules.filter((rule) => rule !== drop_rule)
  }
  if (add_rule !== undefined && !rules.includes(add_rule)) rules = [...rules, add_rule]
  if (same(rules, held.rules)) return { unchanged: true }
  model.product = { ...held, rules, revision: revision + 1 }
  return {}
}

function changeIdea(model, { idea: id, revision, words, set }, { day }) {
  let idea = ideaOf(model, id)
  const made = !idea
  if (words !== undefined) {
    if (idea && idea.words !== words) refuse(`This key already holds other words: ${JSON.stringify(idea.words)}.`, 409, 'conflict')
    if (idea) return { unchanged: true }
    idea = { id, revision: 0, words, day: set.day ?? day, place: set.place }
    if (!filled(idea.place)) refuse('An idea says where the words were said: give --place.')
    model.ideas = [...(model.ideas ?? []), idea]
  } else {
    if (!idea) refuse(`No idea with id ${id}.`, 404)
    current(idea.revision, revision)
  }
  const before = JSON.stringify(idea)
  const cost = { ...idea.cost }
  for (const name of ['hours', 'pushes_out', 'fits']) if (Object.hasOwn(set, name)) put(cost, name, set[name])
  keep(idea, 'cost', cost)
  if (set.about && set.about !== NEW_GOAL && !['bet', 'outcome'].includes(hierarchy(model).get(set.about))) refuse(`--about takes the id of a bet, the id of a goal or ${NEW_GOAL}, not ${set.about}.`)
  if (Object.hasOwn(set, 'about')) put(idea, 'about', set.about)
  if (set.became !== undefined) {
    const holder = idea.card && lastMove(model, idea.card)
    if (holder && holder.in_card === idea.card) refuse(`The idea came into the bet ${holder.bet} by ${holder.id}; it leaves again when that trade is taken back.`)
    if (set.became === 'kept') delete idea.became
    else if (set.became === 'dropped') idea.became = { state: 'dropped', day }
    else {
      const bet = cardOf(model, set.became)
      if (!bet || hierarchy(model).get(set.became) !== 'bet') refuse(`--became takes kept, dropped or the id of a bet, not ${set.became}.`)
      if (bet.bet?.taken) refuse(`The bet ${set.became} is taken: an idea comes into it only by a trade the owner says yes to.`)
      idea.became = { state: 'bet', bet: set.became, day }
    }
  }
  if (made) return {}
  if (JSON.stringify(idea) === before) return { unchanged: true }
  idea.revision += 1
  return {}
}

function pieceOrder(model, board, change) {
  const before = piecesOf(model, board).map(({ id }) => id)
  const after = change([...before])
  model.placements = model.placements.filter((edge) => edge.board !== board || after.includes(edge.card))
  for (const card of after) if (!before.includes(card)) model.placements.push({ board, card, rank: after.length })
  reorderPlacements(model, board, after)
  return before
}

function comingIn(model, trade) {
  const idea = ideaOf(model, trade.in)
  if (idea) {
    if (idea.became) refuse(`The idea ${idea.id} is not in the folder any more: ${idea.became.state === 'bet' ? `it is in the bet ${idea.became.bet}` : 'it was dropped'}.`)
    if (!idea.card && !trade.text) refuse('An idea becomes a piece with a short name: give --text.')
  } else if (!cardOf(model, trade.in)) refuse(`No card or idea with id ${trade.in}.`, 404)
  const card = idea ? idea.card : trade.in
  const boards = card ? boardsOf(model, card) : []
  if (boards.length) refuse(`${card} is already on ${boards.join(', ')}. A piece comes in only when no board holds it: trade it out there first.`)
  if (card === trade.bet) refuse('A bet cannot come into itself.')
  return { idea, card }
}

function changeTrade(model, { bet: id, revision, propose, withdraw, agree, back, seen, day: given }, { day: now, by }) {
  const day = given ?? now
  const card = cardOf(model, id)
  if (!card || hierarchy(model).get(id) !== 'bet') refuse(`No bet with id ${id}.`, 404)
  current(revisionOf(card), revision)
  const trades = card.bet?.trades ?? []
  const save = (next) => { keep(card, 'bet', { ...card.bet, trades: next.length ? next : undefined }); card.revision = revision + 1 }
  const outOn = (trade) => { if (trade.out && !boardsOf(model, trade.out).includes(id)) refuse(`${trade.out} is not a piece of the bet ${id}.`) }
  if (propose) {
    const { in: given, out, text, ...other } = propose
    if (Object.keys(other).length || [given, out, text].some((value) => value !== undefined && !filled(value))) refuse('A proposal holds in, out and text only.')
    const comes = ideaOf(model, given)?.id ?? given
    const goes = ideaOf(model, out)?.card ?? out
    const asked = { ...(comes ? { in: comes } : {}), ...(goes ? { out: goes } : {}), ...(text ? { text } : {}) }
    if (text && !ideaOf(model, comes)) refuse('--text names the piece an idea becomes; a card comes in under its own text.')
    const open = trades.find((trade) => !trade.agreed && trade.in === comes && trade.out === goes)
    if (open && open.text === text) return { unchanged: true, trade: open.id }
    if (!comes && !goes) refuse('A trade names what comes in, what goes out, or both: give --in and --out.')
    outOn(asked)
    if (comes) comingIn(model, { ...asked, bet: id })
    const trade = { id: `trade-${1 + Math.max(0, ...trades.map((item) => Number(item.id.slice(6)) || 0))}`, ...asked, proposed: day }
    save([...trades, trade])
    return { trade: trade.id }
  }
  const name = withdraw ?? agree ?? back
  const held = trades.find((trade) => trade.id === name)
  if (!held) refuse(`The bet ${id} holds no trade ${name}.`, 404)
  if (withdraw) {
    if (held.agreed) refuse(`${name} is agreed; it can be taken back, not withdrawn.`)
    save(trades.filter((trade) => trade !== held))
    return { trade: name }
  }
  stillSeen(seen, termsOf(model, held))
  const trade = { ...held }
  const named = () => ({ ...(trade.in ? { in: nameOf(model, trade.in_card) } : {}), ...(trade.out ? { out: nameOf(model, trade.out) } : {}) })
  if (agree) {
    if (held.agreed) return { unchanged: true, trade: name }
    outOn(trade)
    if (trade.in) {
      const { idea, card: known } = comingIn(model, { ...trade, bet: id })
      trade.in_card = known ?? `card-${idea.id}`
      if (!known) model.cards.push({ id: trade.in_card, text: trade.text, state: null })
      else if (idea && trade.text && trade.text !== cardOf(model, known).text) Object.assign(cardOf(model, known), { text: trade.text, revision: revisionOf(cardOf(model, known)) + 1 })
      if (idea) { idea.card = trade.in_card; idea.became = { state: 'bet', bet: id, day }; idea.revision += 1 }
    }
    trade.turn = 1 + Math.max(0, ...allTrades(model).map((other) => other.turn ?? 0))
    const before = pieceOrder(model, id, (cards) => trade.out ? cards.flatMap((piece) => piece === trade.out ? (trade.in ? [trade.in_card] : []) : [piece]) : [...cards, trade.in_card])
    if (trade.out) {
      if (!trade.in) trade.behind = before[before.indexOf(trade.out) - 1] ?? null
      // A milestone belongs to a piece only while a bet holds it, so the trade carries it until the piece is back.
      const out = cardOf(model, trade.out)
      if (out.milestone_id && !boardsOf(model, trade.out).length) {
        trade.milestone_id = out.milestone_id
        delete out.milestone_id
        out.revision = revisionOf(out) + 1
      }
      const left = ideaOf(model, trade.out)
      if (left?.became) { trade.became = left.became; delete left.became; left.revision += 1 }
    }
    trade.agreed = { day, by, ...named() }
  } else {
    if (!held.agreed) refuse(`${name} is not agreed yet, so there is nothing to take back.`)
    if (held.back) return { unchanged: true, trade: name }
    const blocked = (piece, what) => refuse(`${piece} ${what}, so ${name} cannot be taken back.`, 409, 'conflict')
    for (const piece of [trade.in_card, trade.out].filter(Boolean)) {
      const other = lastMove(model, piece)
      if (other.bet !== id || other.id !== name) refuse(`${other.id} of the bet ${other.bet} moved ${piece} later, so ${name} cannot be taken back before ${other.id} of the bet ${other.bet} is.`, 409, 'conflict')
    }
    if (trade.in && !boardsOf(model, trade.in_card).includes(id)) blocked(trade.in_card, `is no longer in the bet ${id}`)
    if (trade.out && boardsOf(model, trade.out).length) blocked(trade.out, `now stands on ${boardsOf(model, trade.out).join(', ')}`)
    if (trade.out && !cardOf(model, trade.out)) refuse(`The map no longer holds the card ${trade.out}.`, 409, 'conflict')
    pieceOrder(model, id, (cards) => {
      if (trade.in) return cards.flatMap((piece) => piece !== trade.in_card ? [piece] : trade.out ? [trade.out] : [])
      const at = trade.behind === null ? 0 : cards.indexOf(trade.behind) + 1 || cards.length
      return [...cards.slice(0, at), trade.out, ...cards.slice(at)]
    })
    const came = trade.in && cardOf(model, trade.in_card)
    if (came?.milestone_id && !boardsOf(model, came.id).length) { delete came.milestone_id; came.revision = revisionOf(came) + 1 }
    if (trade.milestone_id && card.milestones?.some((milestone) => milestone.id === trade.milestone_id)) {
      const out = cardOf(model, trade.out)
      out.milestone_id = trade.milestone_id
      out.revision = revisionOf(out) + 1
    }
    const idea = ideaOf(model, trade.in)
    if (idea) { delete idea.became; idea.revision += 1 }
    const returned = trade.became && ideaOf(model, trade.out)
    if (returned) { returned.became = trade.became; returned.revision += 1 }
    trade.back = { day, by, ...named() }
  }
  save(trades.map((item) => item === held ? trade : item))
  return { trade: name, moved: true }
}

const CHANGES = { card: changeCard, product: changeProduct, idea: changeIdea, trade: changeTrade }

// What a trade says that the revision of its bet does not cover: the words and the cost of the idea, and the names of the pieces.
const termsOf = (model, trade) => ({
  in: trade.in ? nameOf(model, trade.in) : null,
  cost: ideaOf(model, trade.in)?.cost ?? null,
  piece: ideaOf(model, trade.in)?.card ? nameOf(model, ideaOf(model, trade.in).card) : null,
  out: trade.out ? nameOf(model, trade.out) : null,
})

// What a yes to this change covers beside the card's own revision. It is sent back as `seen`: a yes counts only while it still holds, and a yes to a trade without it is refused.
export function seenBy(model, change) {
  if (change.kind === 'card') return change.set?.taken ? piecesOf(model, change.card) : undefined
  const trade = change.kind === 'trade' && cardOf(model, change.bet)?.bet?.trades?.find((item) => item.id === (change.agree ?? change.back))
  return trade ? termsOf(model, trade) : undefined
}

export function applyChange(model, change, by, day = today()) {
  if (!Object.hasOwn(CHANGES, change?.kind ?? '')) refuse('Unknown kind of change.')
  for (const value of [change.day, ...['day', 'start', 'end', 'since', 'taken', 'agreed'].map((name) => change.set?.[name])]) {
    if (value !== undefined && value !== null && !validDay(value)) refuse(`${value} is not a day written as YYYY-MM-DD.`)
  }
  return CHANGES[change.kind](model, change, { day, by: by ?? 'agent' })
}

// The part of the map a change is written on.
export const heldBy = (model, change) => change.kind === 'product' ? model.product : change.kind === 'idea' ? ideaOf(model, change.idea) : cardOf(model, change.card ?? change.bet)

// Every value of a card or an idea by its place, so that two versions can be compared field by field.
const leaves = (held) => new Map(Object.entries(held ?? {}).flatMap(([name, value]) => name === 'revision' ? [] : object(value) ? Object.entries(value).map(([key, part]) => [`${name}.${key}`, part]) : [[name, value]]))

// The fields a change was to alter, from `before` to `wanted`, that `held` does not show. In a version somebody wrote later, a field that holds a third value was kept first and then changed.
export function notKept(before, wanted, held) {
  const [was, asked, now] = [before, wanted, held].map(leaves)
  const later = held && held.revision > wanted.revision
  return [...new Set([...was.keys(), ...asked.keys()])].filter((name) => !same(was.get(name), asked.get(name)) && !same(now.get(name), asked.get(name)) && !(later && !same(now.get(name), was.get(name))))
}

const readTrade = (model, trade) => ({
  id: trade.id,
  in: trade.in ? { id: trade.in, text: nameOf(model, trade.in), ...(ideaOf(model, trade.in) ? { as: trade.in_card ? nameOf(model, trade.in_card) : trade.text ?? termsOf(model, trade).piece } : {}), ...(trade.in_card && trade.in_card !== trade.in ? { card: trade.in_card } : {}) } : null,
  out: trade.out ? { id: trade.out, text: nameOf(model, trade.out) } : null,
  ...(ideaOf(model, trade.in) ? { cost: ideaOf(model, trade.in).cost ?? 'not counted' } : {}),
  proposed: trade.proposed,
  agreed: trade.agreed ?? null,
  back: trade.back ?? null,
})

// The pieces that came into a taken bet, left it or were renamed since that day without a trade. A bet taken before its pieces were kept says nothing.
export function sinceTaken(model, id) {
  const { taken, trades = [] } = cardOf(model, id).bet ?? {}
  if (!taken?.pieces) return undefined
  const due = new Map(taken.pieces.map((piece) => [piece.id, piece.text]))
  const move = (from, to, name) => { due.delete(from); if (to) due.set(to, name) }
  const agreed = byTurn(trades.filter((trade) => trade.agreed))
  const then = (trade) => Boolean(taken.trades?.includes(trade.id))
  for (const trade of [...agreed].reverse()) if (then(trade) && trade.back) move(trade.in_card, trade.out, trade.back.out)
  for (const trade of agreed) if (!then(trade) && !trade.back) move(trade.out, trade.in_card, trade.agreed.in)
  const now = piecesOf(model, id)
  const found = {
    came: now.filter((piece) => !due.has(piece.id)),
    went: [...due].filter(([piece]) => !now.some((item) => item.id === piece)).map(([piece, text]) => ({ id: piece, text })),
    renamed: now.filter((piece) => due.has(piece.id) && due.get(piece.id) !== piece.text).map((piece) => ({ ...piece, was: due.get(piece.id) })),
  }
  const said = Object.entries(found).filter(([, list]) => list.length)
  return said.length ? Object.fromEntries(said) : undefined
}

export function readGoals(model, id) {
  const { goal, bet, waits, plan } = cardOf(model, id)
  const traded = allTrades(model).filter((trade) => trade.agreed && [trade.in_card, trade.out].includes(id))
  const { appetite_minutes, taken, ...agreed } = agreedFields({ bet, plan })
  const since = bet && sinceTaken(model, id)
  return {
    ...(goal ? { goal: { reached: goal.reached ?? null, stands: goal.stands ?? null, agreed: goal.agreed ?? null, run: goal.run ?? null, ...(goal.changes ? { changes: goal.changes } : {}) } } : {}),
    ...(bet ? { bet: { ...agreed, taken, ...(since ? { since_taken: since } : {}), ...(bet.changes ? { changes: bet.changes } : {}), ...(bet.trades ? { trades: bet.trades.map((trade) => readTrade(model, trade)) } : {}) } } : {}),
    ...(waits ? { waits } : {}),
    ...(traded.length ? { traded: traded.map((trade) => ({ bet: trade.bet, trade: trade.id, went: trade.out === id ? 'out' : 'in', for: trade.out === id ? trade.in_card ?? null : trade.out ?? null, day: trade.agreed.day, back: trade.back?.day ?? null })) } : {}),
  }
}

export const readIdea = (idea) => ({ ...idea, cost: idea.cost ?? 'not counted', about: idea.about ?? null, became: idea.became ?? { state: 'kept' } })

export function readChanged(model, change) {
  if (change.kind === 'product') return { rules: model.product?.rules ?? [] }
  if (change.kind === 'idea') return ideaOf(model, change.idea) ? readIdea(ideaOf(model, change.idea)) : {}
  return readGoals(model, change.kind === 'trade' ? change.bet : change.card)
}
