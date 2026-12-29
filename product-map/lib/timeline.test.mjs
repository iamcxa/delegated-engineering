import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyChange } from './goals.mjs'
import { validateProductMap } from './product-map.mjs'
import { cardChips } from './tech-tree.mjs'
import { faces, lacks, mapSays, readRecord, standing, timeline } from './timeline.mjs'

const made = (bets, extra = {}) => ({
  title: 'Lending library',
  schema_version: 2,
  cards: [{ id: 'goal', text: 'A reader borrows without asking', state: null }, ...Object.entries(bets).map(([id, fields]) => ({ id, text: id, state: null, ...fields })), ...(extra.cards ?? [])],
  placements: [['star', 'goal'], ...Object.keys(bets).map((id) => ['goal', id]), ...(extra.placements ?? [])].map(([board, card], rank) => ({ board, card, rank: rank + 1 })),
  dependencies: extra.dependencies ?? [],
  ideas: extra.ideas ?? [],
})
const taken = (start, end) => ({ bet: { reached: 'Ten loans', taken: { day: start, by: 'terminal' } }, plan: { start, target_day: end } })
const at = (model, today) => timeline(readRecord(model), today)

test('a goal that runs says that nobody took a bet of it, until somebody did', () => {
  const none = (bets) => { const model = made(bets); model.cards[0].goal = { run: 'running' }; return at(model, '2030-03-01').running[0].noneTaken }
  assert.deepEqual([none({}), none({ shelf: { state: 'in-progress' } }), none({ shelf: taken('2030-02-27', '2030-03-04'), door: {} }), none({ shelf: { ...taken('2030-02-20', '2030-02-25'), state: 'done' } })], [true, true, false, false])
})

test('a map without the new fields shows its goals and bets, and nothing runs', () => {
  const { running, other } = at(made({ shelf: { plan: { start: '2030-02-27', target_day: '2030-03-04' } } }), '2030-03-01')
  assert.deepEqual(running, [])
  assert.deepEqual(other.map(({ goal, bars, others }) => [goal.id, goal.reached, bars.length, others[0].bet.id, others[0].state]), [['goal', null, 0, 'shelf', 'open']])
  assert.deepEqual(at({ title: 'Empty', schema_version: 2, cards: [], placements: [], dependencies: [] }, '2030-03-01').other, [])
})

test('a taken bet covers its days, its last day included, and says when it is past', () => {
  const model = made({ shelf: taken('2030-02-26', '2030-03-02') })
  const seen = (today) => { const { days, today: now, running: [{ bars: [bar] }] } = at(model, today); return { from: days[bar.from], to: days[bar.to], now: days[now], left: bar.left, state: bar.state } }
  assert.deepEqual(seen('2030-03-01'), { from: '2030-02-26', to: '2030-03-02', now: '2030-03-01', left: 1, state: 'running' })
  assert.deepEqual(['2030-02-25', '2030-03-02', '2030-03-03'].map((day) => { const { state, left } = seen(day); return [state, left] }), [['next', 5], ['running', 0], ['over', -1]])
})

test('a goal runs when the record says so or a taken bet still runs, and a goal set aside never does', () => {
  const runs = (goal, bet) => { const model = made({ shelf: bet }); if (goal) model.cards[0].goal = goal; return at(model, '2030-03-01').running.length === 1 }
  const live = taken('2030-02-26', '2030-03-02')
  assert.deepEqual([runs(undefined, {}), runs({ run: 'running' }, {}), runs(undefined, live), runs({ run: 'aside' }, live), runs(undefined, { ...live, state: 'person-observed' })], [false, true, true, false, false])
})

test('a bet far away does not squeeze today out of view', () => {
  const { days, today, running: [{ bars }] } = at(made({ old: taken('2029-06-01', '2029-06-05'), far: taken('2030-03-01', '2031-01-01'), later: taken('2030-12-01', '2030-12-09') }), '2030-03-01')
  assert.equal(days[today], '2030-03-01')
  assert.ok(days.length <= 42)
  assert.deepEqual(bars.map(({ bet, from, to, before, after }) => [bet.id, from === undefined, to === days.length - 1, before, after]), [['old', true, false, true, false], ['far', false, true, false, true], ['later', true, false, false, true]])
})

test('only a taken bet that should move and cannot is stuck', () => {
  const live = taken('2030-02-26', '2030-03-04')
  const waits = (who) => ({ waits: { for: who, since: '2030-02-27' } })
  const model = made({ free: live, blocked: live, shop: { ...live, ...waits('the shop') }, mine: { ...live, ...waits('owner') }, soon: { ...taken('2030-03-03', '2030-03-05'), ...waits('the shop') }, open: waits('the shop') }, { dependencies: [{ blocker: 'open', blocked: 'blocked' }] })
  const [{ bars, others }] = at(model, '2030-03-01').running
  assert.deepEqual(bars.filter(({ stuck }) => stuck).map(({ bet }) => bet.id), ['blocked', 'shop'])
  model.dependencies = [{ blocker: 'open', blocked: 'goal' }]
  const [{ goal, bars: freed }] = at(model, '2030-03-01').running
  assert.deepEqual([goal.blockers.map(({ id }) => id), freed.filter(({ stuck }) => stuck).map(({ bet }) => bet.id)], [['open'], ['shop']])
  assert.deepEqual(others.map(({ bet }) => [bet.id, bet.waits.for]), [['open', 'the shop']])
})

test('a piece that waits is named with its bet, however deep it lies, until it is done', () => {
  const waits = { for: 'the shop', since: '2030-02-27' }
  const model = made({ shelf: {} }, {
    cards: [{ id: 'slice', text: 'slice', state: null }, { id: 'deep', text: 'deep', state: null, waits }, { id: 'done', text: 'done', state: 'person-observed', waits }],
    placements: [['shelf', 'slice'], ['slice', 'deep'], ['shelf', 'done']],
  })
  assert.deepEqual(readRecord(model).bets[0].waiting.map(({ id, for: who }) => [id, who]), [['deep', 'the shop']])
  const missing = () => lacks(readRecord(model).bets[0]).map(({ id, for: who }) => [id, who])
  model.cards[1].waits = { for: 'owner', since: '2030-02-27' }
  assert.deepEqual(missing(), [['shelf', 'owner'], ['deep', 'the shop']])
  Object.assign(model.cards[1], taken('2030-02-26', '2030-03-04'))
  assert.deepEqual(missing(), [])
})

test('what the page read is what a yes sends back', () => {
  const model = made({ shelf: { bet: { reached: 'Ten loans' } } }, {
    cards: [{ id: 'scan', text: 'Scan a book', state: null }], placements: [['shelf', 'scan']],
    ideas: [{ id: 'idea', revision: 0, words: 'Lend records too', day: '2030-02-01', place: 'chat', cost: { hours: 3 } }],
  })
  const bet = () => readRecord(model).bets[0]
  const send = (change) => applyChange(model, { card: 'shelf', bet: 'shelf', revision: bet().revision, day: '2030-02-26', ...change }, 'page')
  send({ kind: 'card', set: { taken: '2030-02-26', end: '2030-03-02' }, seen: bet().seen })
  send({ kind: 'trade', propose: { in: 'idea', out: 'scan', text: 'Lend a record' } })
  const [asked] = bet().trades
  send({ kind: 'trade', agree: asked.id, seen: asked.seen })
  assert.deepEqual(bet().pieces.map(({ text }) => text), ['Lend a record'])
  const [agreed] = bet().trades
  send({ kind: 'trade', back: agreed.id, seen: agreed.seen })
  assert.deepEqual(bet().pieces.map(({ id }) => id), ['scan'])
  assert.equal(bet().trades[0].seen, undefined)
})

test('what waits for him is a trade nobody answered, a bet past its end and a wait for the owner, not what is under a goal set aside', () => {
  const open = (day) => ({ trades: [{ id: 'trade-1', out: 'scan', proposed: day }] })
  const late = taken('2030-02-20', '2030-02-25')
  const model = made({ late, asked: { bet: open('2030-02-27') }, mine: { waits: { for: 'owner', since: '2030-02-26' } }, shop: { waits: { for: 'the shop', since: '2030-02-26' } }, fine: taken('2030-02-26', '2030-03-04') })
  const yours = () => at(model, '2030-03-01').yours.map(({ kind, bet }) => [kind, bet.id])
  assert.deepEqual(yours(), [['over', 'late'], ['wait', 'mine'], ['trade', 'asked']])
  model.cards[0].goal = { reached: 'Ten loans' }
  assert.deepEqual(at(model, '2030-03-01').yours.at(-1).goal.id, 'goal')
  model.cards[0].goal.agreed = { day: '2030-02-20', by: 'terminal' }
  assert.equal(yours().length, 3)
  model.cards[0].goal = { run: 'aside' }
  assert.deepEqual(yours(), [])
})

test('an idea is placed by what it is for and by what runs, and never guessed', () => {
  const ideas = { a: 'live', b: 'open', c: 'goal', d: 'quiet', e: 'far', f: 'new-goal', g: undefined, h: 'gone' }
  const model = made({ live: taken('2030-02-26', '2030-03-04'), open: {} }, {
    cards: ['quiet', 'far'].map((id) => ({ id, text: id, state: null })), placements: [['star', 'quiet'], ['quiet', 'far']],
    ideas: [...Object.entries(ideas).map(([id, about]) => ({ id, revision: 0, words: id, day: '2030-02-01', place: 'chat', about })), { id: 'x', revision: 0, words: 'x', day: '2030-02-01', place: 'chat', about: 'live', became: { state: 'dropped', day: '2030-02-02' } }],
  })
  const { ideas: groups, gone } = at(model, '2030-03-01')
  assert.deepEqual(groups.map(({ place, ideas: held }) => [place, held.map(({ id }) => id).join('')]), [['into', 'a'], ['bet', 'bc'], ['goal', 'def'], ['unsaid', 'gh']])
  assert.deepEqual(gone.map(({ id }) => id), ['x'])
})

test('every map the check accepts is drawn, and only a bet with a day of its own stands on the days', () => {
  const days = [undefined, '2030-02-20', '2030-03-01', '2030-03-20']
  for (const day of days) for (const start of days) for (const end of days) for (const state of [null, 'done']) {
    const model = made({ shelf: { state, ...(day ? { bet: { taken: { day, by: 'terminal' } } } : {}), ...(start || end ? { plan: { ...(start ? { start } : {}), ...(end ? { target_day: end } : {}) } } : {}) } })
    try { validateProductMap(model) } catch { continue }
    const { days: shown, running, other } = at(model, '2030-03-01')
    const [{ bars, others }] = [...running, ...other]
    assert.equal(bars.length + others.length, 1)
    assert.equal(bars.length, day && (start || end) && !state ? 1 : 0, JSON.stringify([day, start, end, state]))
    for (const bar of bars) assert.ok(shown[bar.from] && shown[bar.to] && bar.start, JSON.stringify([day, start, end]))
    if (day && !start && !end && !state) assert.equal(others[0].state, 'taken')
  }
})

test('a goal says its day, and a card waits for his word only when an agent reports it done and nobody else is waited for', () => {
  const model = made({ shelf: {} }, { cards: [
    { id: 'reported', text: 'reported', state: 'agent-observed' }, { id: 'printer', text: 'printer', state: 'agent-observed', waits: { for: 'the printer', since: '2030-02-27' } }, { id: 'waiting', text: 'waiting', state: 'waiting' },
  ], placements: [['shelf', 'reported'], ['shelf', 'printer'], ['shelf', 'waiting']] })
  assert.deepEqual([readRecord(model).toConfirm, readRecord(model).goals[0].day], [1, null])
  model.cards[0].plan = { target_day: '2036-03-14' }
  assert.equal(readRecord(model).goals[0].day, '2036-03-14')
})

test('a card says red only when something that should move cannot: a bet that waits its turn says it quietly', () => {
  const model = made({
    runs: taken('2030-02-26', '2030-03-02'), later: { bet: { days: 3 } }, old: {},
  }, {
    cards: [{ id: 'piece', text: 'Print the labels', state: 'not-started', waits: { for: 'the printer', since: '2030-02-27' } }, { id: 'half', text: 'Half', state: 'done' }, { id: 'rest', text: 'Rest', state: 'not-started' }],
    placements: [['runs', 'piece'], ['old', 'half'], ['old', 'rest']],
    dependencies: [{ blocker: 'old', blocked: 'runs' }, { blocker: 'runs', blocked: 'later' }],
  })
  const seen = faces(readRecord(model), '2030-03-01'), said = () => mapSays({ model, chips: cardChips(model) }, faces(readRecord(model), '2030-03-01')).piece.lines
  assert.deepEqual([seen.runs.look, seen.later.look, seen.old.look], ['taken', 'open', 'older'])
  const tone = (card, key) => [...seen[card].lines, ...seen[card].more ?? []].find(([name]) => name === key)?.[2]
  assert.equal(tone('runs', 'time.after'), 'stuck')
  assert.equal(said()[0][2], 'stuck')
  assert.equal(tone('later', 'time.after'), undefined)
  assert.ok(seen.later.more.some(([key]) => key === 'time.after'))
  assert.deepEqual(seen.old.more.at(-1), ['card.parts', { n: 2, done: 1 }])
  model.cards[0].goal = { run: 'aside' }
  const aside = faces(readRecord(model), '2030-03-01')
  assert.deepEqual([...aside.runs.lines, ...aside.runs.more, ...said()].filter(([, , tone]) => tone === 'stuck'), [])
})

test('a bet past its last day says so in the colour of what waits for him, and red stays for what holds it up', () => {
  const model = made({ late: taken('2030-02-20', '2030-02-25') })
  const said = () => { const { lines, more } = faces(readRecord(model), '2030-03-01').late; return [...lines, ...more].filter(([, , tone]) => tone).map(([key, , tone]) => [key, tone]) }
  assert.deepEqual(said(), [['time.over', 'owner']])
  assert.equal(at(model, '2030-03-01').running[0].bars[0].stuck, false)
  model.cards[1].waits = { for: 'the shop', since: '2030-02-27' }
  assert.deepEqual(said(), [['time.over', 'owner'], ['time.waits', 'stuck']])
})

test('a bet that was worked on without ever being taken is never said to be one nobody has placed yet', () => {
  const pieces = (id, states) => ({ cards: states.map((state, n) => ({ id: `${id}-${n}`, text: `${id}-${n}`, state })), placements: states.map((_, n) => [id, `${id}-${n}`]) })
  const [done, begun, fresh] = [pieces('done', ['done', 'done']), pieces('begun', ['done', 'not-started']), pieces('fresh', ['not-started'])]
  const model = made({ done: {}, begun: { bet: { days: 3 } }, fresh: {}, running: taken('2030-02-26', '2030-03-04') }, { cards: [done, begun, fresh].flatMap(({ cards }) => cards), placements: [done, begun, fresh].flatMap(({ placements }) => placements) })
  const { bets } = readRecord(model)
  assert.deepEqual(bets.map((bet) => [bet.id, standing(bet)]), [['done', 'done'], ['begun', 'older'], ['fresh', 'open'], ['running', 'taken']])
  const seen = faces(readRecord(model), '2030-03-01')
  assert.deepEqual(['done', 'begun', 'fresh'].map((id) => seen[id].look), ['older', 'older', 'open'])
})

test('a finished bet, taken or not, is done in its row, on its card and on its opened page, which does not say that it stops and asks', async () => {
  const { register } = await import('tsx/esm/api')
  register()
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { GoalsBet } = await import('../server/client/GoalsBet.tsx')
  const { PlainBet } = await import('../server/client/GoalsTimeline.tsx')
  const model = made({ was: { ...taken('2030-02-20', '2030-02-25'), state: 'done' }, never: { state: 'done' }, dated: { state: 'done', plan: { start: '2030-02-20', target_day: '2030-02-25' } }, begun: { state: 'in-progress', plan: { start: '2030-02-26', target_day: '2030-03-02' } }, agreed: { state: 'done', bet: { time_up: 'keep-half' } }, runs: taken('2030-02-26', '2030-03-04') })
  const record = readRecord(model), seen = faces(record, '2030-03-01'), rows = at(model, '2030-03-01')
  const keys = (key) => key
  const page = (id) => renderToStaticMarkup(createElement(GoalsBet, { bet: record.bets.find((bet) => bet.id === id), goals: [], mt: keys, main: {}, opener: {}, onClose() {} }))
  const state = (html) => /<b>(.*?)<\/b>/.exec(html)[1]
  const row = (id) => { const { bet, state } = [...rows.running, ...rows.other].flatMap(({ others }) => others).find((item) => item.bet.id === id); return renderToStaticMarkup(createElement(PlainBet, { bet, state, words: { mt: keys } })) }
  for (const id of ['was', 'never']) {
    assert.deepEqual([state(page(id)), seen[id].look, seen[id].more], ['status.done', 'older', [['status.done', {}]]])
    assert.ok(!page(id).includes('bet.time_up'))
  }
  // Without a day of its own a bet says so, and only one that somebody took stops on its last day.
  const says = (id) => /<span>(.*?)<\/span>/.exec(row(id))[1]
  assert.deepEqual(['was', 'dated', 'never', 'begun'].map(says), ['status.done', 'status.done', 'time.noDaysKept', 'time.planned'])
  assert.ok(page('was').includes('time.takenOn'))
  assert.ok(page('agreed').includes('keep-half'))
  assert.equal(state(page('runs')), 'time.takenOn')
  assert.ok(page('runs').includes('bet.time_upBlank'))
})

test('every view says of a card what the whiteboard says: a turn not come is no trouble, and what waits for the owner is not ready', () => {
  const model = made({ runs: taken('2030-02-26', '2030-03-02'), later: { bet: { days: 3 } } }, {
    cards: [['held', {}], ['inside', {}], ['yours', { waits: { for: 'owner', since: '2030-02-27' } }], ['free', {}]].map(([id, more]) => ({ id, text: id, state: 'not-started', ...more })),
    placements: [['runs', 'held'], ['later', 'inside'], ['later', 'yours'], ['runs', 'free']],
    dependencies: [{ blocker: 'runs', blocked: 'later' }, { blocker: 'free', blocked: 'held' }],
  })
  const chips = cardChips(model)
  const says = mapSays({ model, chips }, faces(readRecord(model), '2030-03-01'))
  const said = (id) => says[id].lines.map(([key, , tone]) => [key, tone])
  assert.equal(chips.inside.blocked && chips.yours.blocked, true)
  assert.deepEqual([said('held'), said('inside'), said('yours')], [[['time.after', 'stuck']], [['time.after', undefined]], [['time.waitsYou', 'owner'], ['time.after', undefined]]])
  assert.equal(says.later.lines.some(([, , tone]) => tone === 'stuck'), false)
  assert.deepEqual([says.free.chips.startable, says.free.lines], [true, []])
})

test('whom a card waits for does not hide the card it comes after: both are said, each in its own colour', () => {
  const owner = { for: 'owner', since: '2030-02-27' }
  const model = made({ runs: { ...taken('2030-02-26', '2030-03-02'), waits: owner }, first: {}, second: {} }, {
    cards: [{ id: 'piece', text: 'piece', state: 'not-started', waits: owner }, { id: 'before', text: 'before', state: 'not-started' }],
    placements: [['runs', 'piece'], ['runs', 'before']],
    dependencies: [{ blocker: 'before', blocked: 'piece' }, { blocker: 'first', blocked: 'runs' }, { blocker: 'second', blocked: 'runs' }],
  })
  const says = mapSays({ model, chips: cardChips(model) }, faces(readRecord(model), '2030-03-01'))
  assert.deepEqual(says.piece.lines.map(([key, , tone]) => [key, tone]), [['time.waitsYou', 'owner'], ['time.after', 'stuck']])
  assert.deepEqual(says.runs.lines.map(([key, { name, n }, tone]) => [key, name ?? n, tone]), [['time.waitsYou', undefined, 'owner'], ['time.after', 'first', 'stuck'], ['card.plus', 1, 'stuck']])
})

test('work that was begun, and a piece of a taken bet without days, should move: what holds it up is red, but not under a goal set aside', () => {
  const printer = { for: 'the printer', since: '2030-02-27' }, card = (id, state, waits) => ({ id, text: id, state, ...(waits && { waits }) })
  const model = made({ older: {}, undated: { bet: taken('2030-02-27').bet }, fresh: {} }, {
    cards: [card('begun', 'in-progress', printer), card('unbegun', 'not-started', printer), card('in-undated', 'not-started', printer), card('deep', 'not-started'), card('holder', 'not-started'), card('in-fresh', 'not-started', printer)],
    placements: [['older', 'begun'], ['older', 'unbegun'], ['undated', 'in-undated'], ['undated', 'holder'], ['holder', 'deep'], ['fresh', 'in-fresh']],
    dependencies: [{ blocker: 'fresh', blocked: 'older' }, { blocker: 'fresh', blocked: 'undated' }, { blocker: 'in-fresh', blocked: 'deep' }],
  })
  const red = () => { const says = mapSays({ model, chips: cardChips(model) }, faces(readRecord(model), '2030-03-01')); return Object.keys(says).filter((id) => says[id].lines.some(([, , tone]) => tone === 'stuck')).sort() }
  assert.deepEqual(red(), ['begun', 'deep', 'holder', 'in-undated', 'older', 'undated'])
  model.cards[0].goal = { run: 'aside' }
  assert.deepEqual(red(), [])
})

test('what holds up only the bet or the goal above is said on the card too, by name, in red where the card should move', () => {
  const card = (id, state = 'not-started') => ({ id, text: id, state })
  const model = made({ runs: taken('2030-02-26', '2030-03-02'), later: taken('2030-03-20', '2030-03-22'), labels: {} }, {
    cards: [card('begun', 'in-progress'), card('deep'), card('own'), card('finished', 'done'), card('soon'), card('other'), card('far')],
    placements: [['runs', 'begun'], ['begun', 'deep'], ['runs', 'own'], ['runs', 'finished'], ['later', 'soon'], ['star', 'other'], ['other', 'far']],
    dependencies: [{ blocker: 'labels', blocked: 'runs' }, { blocker: 'far', blocked: 'own' }, { blocker: 'labels', blocked: 'later' }],
  })
  const said = (...ids) => { const says = mapSays({ model, chips: cardChips(model) }, faces(readRecord(model), '2030-03-01')); return ids.map((id) => says[id].lines.filter(([key]) => key === 'time.after').map(([, { name }, tone]) => [name, tone])) }
  assert.deepEqual(said('begun', 'deep', 'own', 'finished', 'soon'), [[['labels', 'stuck']], [['labels', 'stuck']], [['far', 'stuck']], [], [['labels', undefined]]])
  model.dependencies = [{ blocker: 'other', blocked: 'goal' }]
  assert.deepEqual(said('runs', 'begun', 'later'), [[['other', 'stuck']], [['other', 'stuck']], [['other', undefined]]])
})
