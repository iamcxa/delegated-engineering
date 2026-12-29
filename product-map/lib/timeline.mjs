import { NEW_GOAL, piecesOf, readGoals, readIdea, seenBy } from './goals.mjs'
import { hierarchy, revisionOf, star } from './product-map.mjs'
import { openBlockers } from './blueprint-list.mjs'
import { cardChips, effectiveBlockers } from './tech-tree.mjs'

export { NEW_GOAL, today } from './goals.mjs'

// The record as the page shows it. `seen` is what a yes sends back with it: the pieces for taking a bet, the terms for a trade.
export function readRecord(model) {
  const levels = hierarchy(model)
  const chips = cardChips(model)
  const effective = effectiveBlockers(model)
  const cards = new Map(model.cards.map((card) => [card.id, card]))
  const statusOf = (id) => chips[id]?.status ?? 'not-started'
  const under = (board, level) => piecesOf(model, board).filter(({ id }) => levels.get(id) === level)
  const inside = (id, seen = new Set([id])) => piecesOf(model, id).flatMap((piece) => seen.has(piece.id) ? [] : (seen.add(piece.id), [piece, ...inside(piece.id, seen)]))
  const named = (ids) => ids.map((id) => ({ id, text: cards.get(id)?.text ?? id }))
  // Only what is recorded on the card itself: a blocker of the goal is said once, at the goal, not on every bet under it.
  const blockersOf = (id) => named(openBlockers(model, chips, id, effective).direct)
  const readBet = ({ id, text }) => {
    const { bet = {}, waits = null } = readGoals(model, id)
    const pieces = piecesOf(model, id).map((piece) => ({ ...piece, status: statusOf(piece.id) }))
    const { plan = {} } = cards.get(id)
    return {
      ...bet, id, text, revision: revisionOf(cards.get(id)), status: statusOf(id), waits, pieces,
      start: plan.start ?? null, end: plan.target_day ?? plan.end ?? null, days: bet.days ?? null, taken: bet.taken ?? null,
      waiting: inside(id).flatMap((piece) => cards.get(piece.id)?.waits && statusOf(piece.id) !== 'done' ? [{ ...piece, status: statusOf(piece.id), ...cards.get(piece.id).waits }] : []),
      blockers: blockersOf(id), above: named(openBlockers(model, chips, id, effective).inherited),
      ...(bet.taken ? {} : { seen: seenBy(model, { kind: 'card', card: id, set: { taken: true } }) }),
      trades: (bet.trades ?? []).map((trade) => trade.back ? trade : { ...trade, seen: seenBy(model, { kind: 'trade', bet: id, [trade.agreed ? 'back' : 'agree']: trade.id }) }),
    }
  }
  const goals = under(star, 'outcome').map(({ id, text }) => ({
    id, text, revision: revisionOf(cards.get(id)), status: statusOf(id), day: cards.get(id).plan?.target_day ?? cards.get(id).plan?.end ?? null, reached: null, stands: null, agreed: null, run: null, ...readGoals(model, id).goal,
    blockers: blockersOf(id), bets: under(id, 'bet').map((bet) => bet.id),
  }))
  const bets = [...new Map(goals.flatMap((goal) => under(goal.id, 'bet')).map((bet) => [bet.id, bet])).values()].map(readBet)
  // Done as an agent reports it, and only his word is missing: a card that waits for somebody else is not for him.
  const toConfirm = model.cards.filter(({ id, state, waits }) => state === 'agent-observed' && !piecesOf(model, id).length && (!waits || waits.for === 'owner')).length
  return { rules: model.product?.rules ?? [], goals, bets, ideas: (model.ideas ?? []).map(readIdea), toConfirm }
}

// What a bet nobody has taken cannot be reached without: whom it waits for itself, and each piece of it that waits for somebody. `going` is work begun all the same.
export const lacks = (bet) => bet.taken || bet.status === 'done' ? [] : [...(bet.waits ? [{ id: bet.id, status: bet.status, ...bet.waits }] : []), ...bet.waiting].map(({ id, text: name, for: who, since, status }) => {
  const [key, values] = [name ? 'time.lacks' : 'time.waits', { ...(name ? { name } : {}), day: monthDay(since) }]
  return { id, for: who, going: status === 'in-progress', line: who === 'owner' ? [`${key}You`, values, 'owner'] : [key, { ...values, who }] }
})

// How a bet stands that has no days to show: taken, done, worked on without ever being taken, or not taken yet.
export const standing = (bet) => bet.status === 'done' ? 'done' : bet.taken ? 'taken' : bet.status === 'not-started' ? 'open' : 'older'

// What should go on now: a bet somebody took whose first day has come or was never said, and whatever was begun.
export const shouldMove = (bet, state) => ['running', 'over', 'taken'].includes(state) || (state !== 'done' && bet.status === 'in-progress')

const DAY = 864e5
const BEFORE = 6
const AFTER = 7
const FURTHEST_BACK = 20
const LONGEST = 42
const dayNumber = (day) => Date.parse(`${day}T00:00:00Z`) / DAY
const dayText = (number) => new Date(number * DAY).toISOString().slice(0, 10)

const startOf = (bet) => bet.start ?? (bet.end && bet.end < bet.taken.day ? bet.end : bet.taken.day)

function stateOf(bet, now) {
  if (!bet.taken) return bet.status === 'done' ? 'done' : 'open'
  if (bet.status === 'done') return 'done'
  if (bet.end && dayNumber(bet.end) < now) return 'over'
  return dayNumber(startOf(bet)) > now ? 'next' : 'running'
}

// Where everything stands on `today`: days are counted from the first day shown, and a bar without `from` lies outside the days shown.
export function timeline(record, today) {
  const now = dayNumber(today)
  const bets = new Map(record.bets.map((bet) => [bet.id, { bet, state: stateOf(bet, now) }]))
  const live = ({ bet, state }) => Boolean(bet.taken) && state !== 'done'
  // Only a bet that says a day of its own has a place on the days.
  const drawn = (item) => live(item) && Boolean(item.bet.start || item.bet.end)
  const runs = (goal) => goal.run === 'running' || (goal.run !== 'aside' && goal.bets.some((id) => live(bets.get(id))))
  const running = record.goals.filter(runs)
  const span = (bet) => {
    const start = dayNumber(startOf(bet))
    return { start, end: Math.max(start, bet.end ? dayNumber(bet.end) : now) }
  }
  const spans = running.flatMap((goal) => goal.bets.map((id) => bets.get(id)).filter(drawn).map(({ bet }) => span(bet)))
  const first = Math.max(now - FURTHEST_BACK, Math.min(now - BEFORE, ...spans.map(({ start }) => start)))
  const last = Math.min(first + LONGEST - 1, Math.max(now + AFTER, ...spans.map(({ end }) => end + 1)))
  const cut = (start, end) => end < first || start > last ? {} : { from: Math.max(start, first) - first, to: Math.min(end, last) - first }
  const row = (goal) => {
    const mine = goal.bets.map((id) => bets.get(id))
    return {
      goal,
      bars: mine.filter(drawn).map(({ bet, state }) => {
        const { start, end } = span(bet)
        return {
          bet, state, start: startOf(bet), ...cut(start, end), before: start < first, after: end > last,
          left: bet.end ? dayNumber(bet.end) - now : null,
          stuck: shouldMove(bet, state) && (bet.blockers.length > 0 || Boolean(bet.waits && bet.waits.for !== 'owner')),
        }
      }),
      others: mine.filter((item) => !drawn(item)).map((item) => live(item) ? { ...item, state: 'taken' } : item),
    }
  }
  // The oldest first; a goal set aside asks nothing.
  const asks = record.goals.filter((goal) => goal.run !== 'aside').flatMap((goal) => goal.bets)
  const yours = [...new Set(asks)].map((id) => bets.get(id)).flatMap(({ bet, state }) => [
    ...(state === 'over' ? [{ kind: 'over', bet, day: bet.end }] : []),
    ...bet.trades.filter((trade) => !trade.agreed).map((trade) => ({ kind: 'trade', bet, trade, day: trade.proposed })),
    ...[...(bet.waits && state !== 'done' ? [{ ...bet.waits, text: bet.text }] : []), ...bet.waiting].filter((wait) => wait.for === 'owner').map(({ text, since }) => ({ kind: 'wait', bet, name: text, day: since })),
  ]).sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : 0)
  for (const goal of running) if (goal.reached && !goal.agreed) yours.push({ kind: 'goal', goal })
  const goals = new Map(record.goals.map((goal) => [goal.id, goal]))
  const placeOf = ({ about }) => {
    if (about === NEW_GOAL) return 'goal'
    if (goals.has(about)) return running.includes(goals.get(about)) ? 'bet' : 'goal'
    if (!bets.has(about)) return 'unsaid'
    return !running.some((goal) => goal.bets.includes(about)) ? 'goal' : live(bets.get(about)) ? 'into' : 'bet'
  }
  const kept = record.ideas.filter((idea) => idea.became.state === 'kept')
  return {
    yours,
    ideas: ['into', 'bet', 'goal', 'unsaid'].map((place) => ({ place, ideas: kept.filter((idea) => placeOf(idea) === place) })).filter(({ ideas }) => ideas.length),
    gone: record.ideas.filter((idea) => idea.became.state !== 'kept'),
    days: Array.from({ length: last - first + 1 }, (_, index) => dayText(first + index)),
    today: now - first,
    // A goal that runs although nobody took a bet of it has no days to show, and says why.
    running: running.map((goal) => ({ ...row(goal), noneTaken: !goal.bets.some((id) => bets.get(id).bet.taken) })),
    other: record.goals.filter((goal) => !runs(goal)).map(row),
  }
}

const monthDay = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`
export const partsWords = (statuses) => {
  const done = statuses.filter((status) => status === 'done').length
  return done === statuses.length ? ['card.allDone', { n: done }] : ['card.parts', { n: statuses.length, done }]
}

// He has only just begun on a goal: it was not set aside, and nothing under it was taken or worked on.
const isFresh = ({ goal, bars, others }) => goal.run !== 'aside' && goal.status === 'not-started' && [...bars, ...others].every(({ bet }) => standing(bet) === 'open')

// What a goal, a bet and a waiting piece say on their card, as the timeline reads the record: [words, values, tone].
// A bet somebody took is filled, one that nobody took is an outline, and one that was never taken but worked on is older and quiet.
export function faces(record, today) {
  const { running, other } = timeline(record, today)
  const out = {}
  const waits = (who, since, moves) => who === 'owner' ? ['time.waitsYou', { day: monthDay(since) }, 'owner'] : ['time.waits', { who, day: monthDay(since) }, moves ? 'stuck' : undefined]
  const after = (blockers, moves) => blockers.map(({ text }) => ['time.after', { name: text }, moves ? 'stuck' : undefined])
  for (const row of [...other, ...running]) {
    const { goal } = row
    out[goal.id] = { look: 'goal', inSight: running.includes(row) || isFresh(row), lines: [goal.reached ? [goal.agreed ? 'time.reached' : 'time.notAgreed', { text: goal.reached }] : ['time.noReached', {}, 'blank'], ...after(goal.blockers)] }
    const aside = goal.run === 'aside'
    for (const { bet, state, left = null, start } of [...row.bars, ...row.others]) {
      const parts = bet.pieces.map(({ status }) => status)
      const taken = Boolean(bet.taken) && state !== 'done'
      const red = !aside && shouldMove(bet, state)
      // The pieces of a bet should move with it only once somebody took it.
      const moves = red && Boolean(bet.taken) && state !== 'next'
      const older = ['done', 'older'].includes(standing(bet))
      // Its card, unlike the timeline, stands without its goal in sight, so what holds up only the goal is said there too.
      const turns = after(bet.blockers.length ? bet.blockers : bet.above ?? [], red)
      const holds = state === 'done' ? [] : [...(bet.waits && bet.taken ? [waits(bet.waits.for, bet.waits.since, red)] : []), ...lacks(bet).map(({ going, line: [key, values, tone] }) => [key, values, tone ?? (red && going ? 'stuck' : undefined)]), ...turns]
      // The card has one line for it: the first, the first card it comes after, and how many more there are.
      const said = holds.filter((line, at) => at === 0 || line === turns[0]), rest = holds.filter((line) => !said.includes(line))
      const time = aside || state === 'taken' ? [] : state === 'over' ? [['time.over', { n: -left }, 'owner']] : state === 'next' ? [['time.starts', { day: monthDay(start) }]]
        : left === null ? [] : left === 0 ? [['time.lastDay', {}]] : [['time.left', { n: left }]]
      out[bet.id] = {
        look: taken ? 'taken' : older ? 'older' : 'open',
        lines: [
          ...(taken ? [bet.end ? ['card.until', { day: monthDay(bet.end) }] : ['time.noEnd', {}], ...time] : older ? [] : [bet.days ? ['time.days', { n: bet.days }] : ['time.noDays', {}]]),
        ],
        more: holds.length ? [...said, ...(rest.length ? [[said.length > 1 ? 'card.plus' : 'card.more', { n: rest.length }, (rest.find(([, , tone]) => tone === 'stuck') ?? rest[0])[2]]] : [])]
          : parts.length ? [partsWords(parts)] : state === 'done' ? [['status.done', {}]] : [],
        moves, aside,
      }
      for (const piece of bet.waiting) out[piece.id] = { look: 'piece', lines: [waits(piece.for, piece.since)] }
    }
  }
  return out
}

// How a card stands, said once for every view. Whom it waits for hides no card it comes after: with one of them gone it would still not go on.
function cardSays({ face, chips, blockers = [], moves }) {
  if (face && face.look !== 'piece') return { chips: { ...chips, startable: false }, lines: face.look === 'goal' ? face.lines.slice(1) : chips?.status === 'done' ? [] : face.more ?? [] }
  const red = moves ? 'stuck' : undefined
  const after = blockers.map((name) => ['time.after', { name }, red])
  if (face) return { lines: [...face.lines.map(([key, values, tone]) => [key, values, tone ?? red]), ...after] }
  if (chips?.status === 'not-started' && !chips.startable) return { lines: after.length ? after : [['status.notStarted']] }
  return { chips, lines: after }
}

// The same for every card of the map. A card, however deep, should move when one of the bets it is under should, or once it was begun; under a goal set aside nothing should.
export function mapSays({ model, chips }, seen) {
  const effective = effectiveBlockers(model), texts = new Map(model.cards.map(({ id, text }) => [id, text]))
  // What holds up only a card above it holds it up as well.
  const blockers = (id) => {
    const { direct, inherited } = openBlockers(model, chips, id, effective)
    return (direct.length ? direct : inherited).map((blocker) => texts.get(blocker) ?? blocker)
  }
  const boards = new Map()
  for (const { board, card } of model.placements) boards.set(card, [...boards.get(card) ?? [], board])
  const moves = (id) => {
    const bets = [], past = new Set([id])
    for (const at of past) for (const board of boards.get(at) ?? []) if (seen[board]?.moves === undefined) past.add(board); else bets.push(seen[board])
    return bets.some((bet) => bet.moves) || (chips[id]?.status === 'in-progress' && !(bets.length && bets.every((bet) => bet.aside)))
  }
  return Object.fromEntries(model.cards.map(({ id }) => [id, cardSays({ face: seen[id], chips: chips[id], blockers: blockers(id), moves: moves(id) })]))
}
