import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { applyChange, ideaOf, readGoals, seenBy } from '../lib/goals.mjs'
import { writeProductMap } from '../lib/product-map-file.mjs'
import { noteText, reorderPlacements, validateProductMap } from '../lib/product-map.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'blueprint-goals-'))
const children = []
after(() => { for (const child of children) child.kill('SIGTERM'); rmSync(dir, { recursive: true, force: true }) })

const fixture = () => ({
  title: 'Lending library',
  cards: [
    { id: 'goal', text: 'A reader borrows without asking', state: null },
    { id: 'bet', text: 'One shelf, one week', state: null, milestones: [{ id: 'first', name: 'First' }] },
    { id: 'scan', text: 'Scan a book', state: null },
    { id: 'remind', text: 'Send a reminder', state: null, milestone_id: 'first' },
    { id: 'later', text: 'Second shelf', state: null },
    { id: 'move', text: 'Move the shelf', state: null },
  ],
  placements: [['star', 'goal'], ['goal', 'bet'], ['goal', 'later'], ['bet', 'scan'], ['bet', 'remind'], ['later', 'move']].map(([board, card]) => ({ board, card })),
})
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const card = (file, id) => read(file).cards.find((item) => item.id === id)
const pieces = (file, bet = 'bet') => read(file).placements.filter((edge) => edge.board === bet).sort((a, b) => a.rank - b.rank).map((edge) => edge.card)
const freePort = () => new Promise((done) => { const probe = createServer(); probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)) }) })

// A change made as the library makes it, by an agent (no name) or by the owner.
function change(file, body, by) {
  const model = read(file)
  const target = body.kind === 'idea' ? ideaOf(model, body.idea) : body.kind === 'product' ? model.product : model.cards.find((item) => item.id === (body.card ?? body.bet))
  const result = applyChange(model, { revision: target?.revision ?? 0, seen: seenBy(model, body), ...body }, by)
  validateProductMap(model)
  writeProductMap(file, model, { by })
  return result
}
const ownerOnly = { code: 'owner-only' }
const invalid = { status: 422, code: 'invalid-record' }
const conflict = { status: 409, code: 'conflict' }
function refuses(file, body, error, by) {
  const stood = readFileSync(file, 'utf8')
  assert.throws(() => change(file, body, by), error, JSON.stringify(body))
  assert.equal(readFileSync(file, 'utf8'), stood)
}
const newMap = (name) => { const file = join(dir, `${name}.json`); writeProductMap(file, fixture(), { create: true }); return file }
const bet = (set) => ({ kind: 'card', card: 'bet', set })
const taken = (file) => {
  change(file, bet({ why: 'Queues', reached: 'Ten loans, no question', days: 7 }))
  change(file, bet({ taken: '2030-01-01', end: '2030-01-08' }), 'terminal')
}

test('only the owner takes a bet or changes one that is taken, and what stood there is kept', () => {
  const file = newMap('taken')
  change(file, bet({ why: 'Queues', reached: 'Ten loans, no question', end: '2030-01-07', start: '2030-01-01' }))
  assert.throws(() => change(file, bet({ taken: '2030-01-01' })), ownerOnly)
  change(file, bet({ taken: '2030-01-01' }), 'terminal')
  for (const set of [{ end: '2030-02-01' }, { start: '2029-12-01' }, { reached: 'Nine loans' }, { why: null }, { traps: 'New' }, { days: 9 }, { taken: null }]) {
    const stood = readFileSync(file, 'utf8')
    assert.throws(() => change(file, bet(set)), ownerOnly, JSON.stringify(set))
    assert.equal(readFileSync(file, 'utf8'), stood)
  }
  change(file, bet({ waits_for: 'the printer', since: '2030-01-02' }))
  change(file, bet({ end: '2030-01-09' }), 'terminal')
  const { changes } = card(file, 'bet').bet
  assert.deepEqual(changes.map(({ by, field, from }) => [by, field, from]), [['terminal', 'end', '2030-01-07']])
  const gone = read(file)
  gone.cards.find((item) => item.id === 'bet').bet = undefined
  assert.throws(() => writeProductMap(file, gone), ownerOnly)
})

test('an agreed goal keeps how it is reached until the owner changes it', () => {
  const file = newMap('goal')
  const goal = (set) => ({ kind: 'card', card: 'goal', set })
  change(file, goal({ reached: 'Fifty loans', run: 'running' }))
  assert.throws(() => change(file, goal({ agreed: '2030-01-01' })), ownerOnly)
  change(file, goal({ agreed: '2030-01-01' }), 'terminal')
  assert.throws(() => change(file, goal({ reached: 'Five loans' })), ownerOnly)
  change(file, goal({ run: 'aside' }))
  assert.equal(card(file, 'goal').goal.run, 'aside')
})

test('a map that says neither where a goal stands nor what an idea is for is written back as it was', () => {
  const file = newMap('older')
  change(file, { kind: 'card', card: 'goal', set: { reached: 'Fifty loans', run: 'running' } })
  change(file, { kind: 'idea', idea: 'idea-a', words: 'Lend games', set: { place: 'chat 3', hours: 2 } })
  const stood = readFileSync(file, 'utf8')
  writeProductMap(file, read(file))
  assert.equal(readFileSync(file, 'utf8'), stood)
  const [goal, idea] = [card(file, 'goal').goal, read(file).ideas[0]]
  assert.deepEqual([Object.keys(goal), Object.keys(idea)], [['reached', 'run'], ['id', 'revision', 'words', 'day', 'place', 'cost']])
  change(file, { kind: 'card', card: 'goal', set: { stands: 'Six loans', source: 'chat 4' } })
  change(file, { kind: 'idea', idea: 'idea-a', set: { about: 'bet' } })
  change(file, { kind: 'card', card: 'goal', set: { stands: null } })
  change(file, { kind: 'idea', idea: 'idea-a', set: { about: null } })
  assert.deepEqual([card(file, 'goal').goal, read(file).ideas[0]], [goal, { ...idea, revision: 2 }])
})

test('an agent says what an idea is for: a bet, a goal or a new goal, and nothing else', () => {
  const file = newMap('about')
  const about = (value) => ({ kind: 'idea', idea: 'idea-a', set: { about: value } })
  refuses(file, { kind: 'idea', idea: 'idea-a', words: 'Lend games', set: { place: 'chat 3', about: 'gone' } }, invalid)
  change(file, { kind: 'idea', idea: 'idea-a', words: 'Lend games', set: { place: 'chat 3' } })
  const { cards, placements } = read(file)
  for (const wrong of ['gone', 'scan', 'star', 'idea-a']) refuses(file, about(wrong), invalid)
  for (const right of ['bet', 'goal', 'new-goal']) { change(file, about(right)); assert.equal(read(file).ideas[0].about, right) }
  assert.deepEqual([read(file).cards, read(file).placements], [cards, placements])
})

test('an agent says where an agreed goal stands, never without a source and a day', () => {
  const file = newMap('stands')
  const goal = (set, id = 'goal') => ({ kind: 'card', card: id, set })
  change(file, goal({ reached: 'Fifty loans', agreed: '2030-01-01' }), 'terminal')
  for (const set of [{ stands: 'Six loans' }, { source: 'chat 4' }, { day: '2030-01-04' }]) refuses(file, goal(set), invalid)
  refuses(file, goal({ stands: 'Six loans', source: 'chat 4' }, 'bet'), invalid)
  change(file, goal({ stands: 'Six loans', source: 'chat 4', day: '2030-01-04' }))
  assert.equal(card(file, 'goal').goal.stands.day, '2030-01-04')
  change(file, goal({ stands: 'Nine loans', source: 'chat 5' }))
  assert.notEqual(card(file, 'goal').goal.stands.day, '2030-01-04')
})

test('a trade moves pieces only by a yes of the owner and can be taken back long after', () => {
  const file = newMap('trade')
  taken(file)
  const words = ' lend  games too\n'
  const drop = { kind: 'idea', idea: 'idea-a', set: { became: 'dropped' } }
  change(file, { kind: 'idea', idea: 'idea-a', words, set: { place: 'chat 3', day: '2030-01-03' } })
  const { trade } = change(file, { kind: 'trade', bet: 'bet', propose: { in: 'idea-a', out: 'remind', text: 'Games' } })
  assert.deepEqual(pieces(file), ['scan', 'remind'])
  assert.throws(() => change(file, { kind: 'trade', bet: 'bet', agree: trade }), ownerOnly)
  change(file, { kind: 'trade', bet: 'bet', agree: trade }, 'terminal')
  assert.deepEqual(pieces(file), ['scan', 'card-idea-a'])
  assert.equal(card(file, 'remind').milestone_id, undefined)
  refuses(file, drop, invalid)

  change(file, bet({ waits_for: 'the printer' }))
  assert.throws(() => change(file, { kind: 'trade', bet: 'bet', back: trade }), ownerOnly)
  change(file, { kind: 'trade', bet: 'bet', back: trade }, 'terminal')
  assert.deepEqual(pieces(file), ['scan', 'remind'])
  assert.equal(card(file, 'remind').milestone_id, 'first')
  const [idea] = read(file).ideas
  assert.equal(idea.words, words)
  assert.equal(idea.became, undefined)
  change(file, drop)
  assert.equal(read(file).ideas[0].became.state, 'dropped')
})

test('a trade waits to be taken back until the later trade that moved its piece is', () => {
  const file = newMap('chain')
  change(file, { kind: 'trade', bet: 'bet', propose: { out: 'scan' } })
  change(file, { kind: 'trade', bet: 'bet', agree: 'trade-1' }, 'terminal')
  change(file, { kind: 'trade', bet: 'later', propose: { in: 'scan' } })
  change(file, { kind: 'trade', bet: 'later', agree: 'trade-1' }, 'terminal')
  assert.deepEqual(pieces(file, 'later'), ['move', 'scan'])
  refuses(file, { kind: 'trade', bet: 'bet', back: 'trade-1' }, conflict, 'terminal')
  change(file, { kind: 'trade', bet: 'later', back: 'trade-1' }, 'terminal')
  change(file, { kind: 'trade', bet: 'bet', back: 'trade-1' }, 'terminal')
  assert.deepEqual(pieces(file), ['scan', 'remind'])
})

test('a proposal is refused for a piece another bet holds, a field it does not know and a new name for a card', () => {
  const file = newMap('proposal')
  const propose = (what) => ({ kind: 'trade', bet: 'bet', propose: what })
  refuses(file, propose({ in: 'move' }), invalid)
  agree(file, 'later', { out: 'move' })
  assert.equal(change(file, propose({ in: 'move' })).trade, 'trade-1')
  for (const extra of [{ in_card: 'move' }, { text: 'Something else' }]) refuses(file, propose({ out: 'scan', ...extra }), invalid)
  assert.equal(change(file, propose({ out: 'scan' })).trade, 'trade-2')
})

const trade = (file, bet, what, by) => change(file, { kind: 'trade', bet, ...what }, by)
const agree = (file, bet, propose) => { const { trade: id } = trade(file, bet, { propose }); trade(file, bet, { agree: id }, 'terminal'); return id }
const back = (file, bet, id) => trade(file, bet, { back: id }, 'terminal')
const three = (name) => {
  const file = newMap(name)
  const model = read(file)
  model.cards.push({ id: 'sort', text: 'Sort the returns', state: null })
  model.placements.push({ board: 'bet', card: 'sort', rank: 3 })
  writeProductMap(file, model)
  return file
}

test('taking back: a replaced piece returns where its replacement stands', () => {
  const file = three('replaced')
  const model = read(file)
  model.cards.push({ id: 'spare', text: 'Spare', state: null })
  writeProductMap(file, model)
  const id = agree(file, 'bet', { out: 'remind', in: 'spare' })
  const moved = read(file)
  reorderPlacements(moved, 'bet', ['spare', 'scan', 'sort'])
  writeProductMap(file, moved)
  back(file, 'bet', id)
  assert.deepEqual(pieces(file), ['remind', 'scan', 'sort'])
})

test('taking back: a piece that only went out returns behind the piece that stood before it', () => {
  const file = three('behind')
  const id = agree(file, 'bet', { out: 'remind' })
  const moved = read(file)
  reorderPlacements(moved, 'bet', ['sort', 'scan'])
  writeProductMap(file, moved)
  back(file, 'bet', id)
  assert.deepEqual(pieces(file), ['sort', 'scan', 'remind'])
})

test('taking back: a piece that only went out and was first returns first', () => {
  const file = three('first')
  back(file, 'bet', agree(file, 'bet', { out: 'scan' }))
  assert.deepEqual(pieces(file), ['scan', 'remind', 'sort'])
})

test('taking back: a piece that only went out returns last when the piece before it is gone', () => {
  const file = three('last')
  const id = agree(file, 'bet', { out: 'remind' })
  agree(file, 'bet', { out: 'scan' })
  back(file, 'bet', id)
  assert.deepEqual(pieces(file), ['sort', 'remind'])
})

test('a trade is not taken back while a later one moved the same piece, though the piece stands right again', () => {
  const file = three('later')
  const ids = [{ out: 'scan' }, { in: 'scan' }, { out: 'scan' }].map((what) => agree(file, 'bet', what))
  refuses(file, { kind: 'trade', bet: 'bet', back: ids[0] }, conflict, 'terminal')
  for (const id of ids.reverse()) back(file, 'bet', id)
  assert.deepEqual(pieces(file), ['scan', 'remind', 'sort'])
})

test('a taken bet moves to another goal only by the owner', () => {
  const file = newMap('under')
  taken(file)
  const model = read(file)
  model.cards.push({ id: 'second', text: 'A reader returns alone', state: null })
  model.placements.push({ board: 'star', card: 'second', rank: 2 })
  writeProductMap(file, model)
  const moved = read(file)
  moved.placements.find((edge) => edge.card === 'bet').board = 'second'
  assert.throws(() => writeProductMap(file, moved), ownerOnly)
  writeProductMap(file, moved, { by: 'page' })
  assert.deepEqual(card(file, 'bet').bet.changes.map(({ by, field, from }) => [by, field, from]), [['page', 'under', ['goal']]])
})

test('no write leaves a taken bet without how it is reached or its days', () => {
  const file = newMap('blank')
  taken(file)
  for (const spoil of [(item) => { delete item.plan }, (item) => { delete item.bet.reached }]) {
    const broken = read(file)
    spoil(broken.cards.find((item) => item.id === 'bet'))
    assert.throws(() => writeProductMap(file, broken, { by: 'page' }), { status: 422, messageCode: 'taken-bet-blank' })
  }
})

test('a yes to a trade counts only for the words, the cost and the pieces that were shown', () => {
  const file = newMap('seen')
  change(file, { kind: 'idea', idea: 'idea-a', words: 'Lend games', set: { place: 'chat 3' } })
  const { trade: id } = trade(file, 'bet', { propose: { in: 'idea-a', out: 'remind', text: 'Games' } })
  const seen = seenBy(read(file), { kind: 'trade', bet: 'bet', agree: id })
  change(file, { kind: 'idea', idea: 'idea-a', set: { hours: 120 } })
  assert.throws(() => trade(file, 'bet', { agree: id, seen }, 'terminal'), { code: 'conflict' })
  const again = seenBy(read(file), { kind: 'trade', bet: 'bet', agree: id })
  change(file, { kind: 'idea', idea: 'idea-a', set: { hours: 120 } })
  trade(file, 'bet', { agree: id, seen: again }, 'terminal')
  assert.deepEqual(pieces(file), ['scan', 'card-idea-a'])
})

test('a yes to a trade or to its take-back that does not say what was shown is refused', () => {
  const file = newMap('unsaid')
  const { trade: id } = trade(file, 'bet', { propose: { out: 'remind' } })
  for (const verb of ['agree', 'back']) {
    for (const by of ['terminal', 'page']) assert.throws(() => trade(file, 'bet', { [verb]: id, seen: undefined }, by), { code: 'conflict' }, verb)
    trade(file, 'bet', { [verb]: id }, 'page')
  }
  assert.deepEqual(pieces(file), ['scan', 'remind'])
})

test('an idea that is no piece is dropped and kept again', () => {
  const file = newMap('drop')
  change(file, { kind: 'idea', idea: 'idea-a', words: 'Lend games', set: { place: 'chat 3' } })
  change(file, { kind: 'card', card: 'bet', set: { why: 'Queues' } })
  agree(file, 'bet', { out: 'scan' })
  const drop = (became) => { const { status, stdout } = spawnSync(process.execPath, [join(root, 'cli/blueprint.mjs'), '--map', file, 'idea', '--idea', 'idea-a', '--became', became], { encoding: 'utf8' }); assert.equal(status, 0); return JSON.parse(stdout) }
  assert.equal(drop('dropped').change.to.became.state, 'dropped')
  change(file, { kind: 'idea', idea: 'idea-a', set: { became: 'dropped' } })
  assert.equal(drop('kept').change.to.became.state, 'kept')
})

test('a rename of a piece that came in, or came back, by a trade is said too', () => {
  const file = three('renamed')
  const before = agree(file, 'bet', { out: 'sort' })
  taken(file)
  change(file, { kind: 'idea', idea: 'idea-a', words: 'Lend games', set: { place: 'chat 3' } })
  agree(file, 'bet', { in: 'idea-a', text: 'Games' })
  back(file, 'bet', before)
  assert.equal(readGoals(read(file), 'bet').bet.since_taken, undefined)
  const model = read(file)
  for (const [id, text] of [['card-idea-a', 'Toys'], ['sort', 'Sort all']]) model.cards.find((item) => item.id === id).text = text
  writeProductMap(file, model)
  assert.deepEqual(readGoals(read(file), 'bet').bet.since_taken.renamed.map(({ text, was }) => [text, was]).sort(), [['Sort all', 'Sort the returns'], ['Toys', 'Games']])
})

test('the terminal shows the name a piece has now, and the one it had when the trade was agreed', () => {
  const file = newMap('names')
  const [words, agreed, now, letter] = ['Lend games', 'Games', 'Toys', 'Send a letter']
  const reminder = card(file, 'remind').text
  change(file, { kind: 'idea', idea: 'idea-a', words, set: { place: 'chat 3' } })
  agree(file, 'bet', { in: 'idea-a', out: 'remind', text: agreed })
  const model = read(file)
  for (const [id, text] of [['card-idea-a', now], ['remind', letter]]) model.cards.find((item) => item.id === id).text = text
  writeProductMap(file, model)
  const { PASEO_AGENT_ID, CLAUDECODE, CODEX_THREAD_ID, ...env } = process.env
  const script = `process.stdin.isTTY = process.stderr.isTTY = true; const { run } = await import(${JSON.stringify(join(root, 'cli/blueprint.mjs'))}); await run(${JSON.stringify(['--map', file, 'trade', '--bet', 'bet', '--take-back', 'trade-1', '--revision', '2', '--apply'])})`
  const { stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8', input: 'no\n', env })
  const quoted = stderr.split('\n').map((line) => [...line.matchAll(/"([^"]*)"/g)].map(([, name]) => name))
  assert.deepEqual(quoted.slice(1, 3), [[letter, 'remind', reminder], [words, 'idea-a', now, agreed]], stderr)
})

test('an idea and the piece it became are one thing, whichever id a trade names', () => {
  const file = newMap('one')
  const idea = () => read(file).ideas[0].became
  change(file, { kind: 'idea', idea: 'idea-a', words: 'Lend games', set: { place: 'chat 3' } })
  const first = agree(file, 'bet', { in: 'idea-a', text: 'Games' })
  const out = agree(file, 'bet', { out: 'card-idea-a' })
  assert.equal(idea(), undefined)
  const into = agree(file, 'later', { in: 'card-idea-a' })
  assert.equal(idea().bet, 'later')
  back(file, 'later', into)
  back(file, 'bet', out)
  assert.equal(idea().bet, 'bet')
  const drop = { kind: 'idea', idea: 'card-idea-a', set: { became: 'dropped' } }
  refuses(file, drop, invalid)
  back(file, 'bet', first)
  change(file, drop)
  assert.equal(idea().state, 'dropped')
})

test('a repeated create of an idea leaves what was written since', () => {
  const file = newMap('repeat')
  const create = { kind: 'idea', idea: 'idea-a', words: 'Lend games', set: { place: 'chat 3', hours: 1 } }
  change(file, create)
  change(file, { kind: 'idea', idea: 'idea-a', set: { hours: 5 } })
  const stood = read(file)
  assert.equal(change(file, create).unchanged, true)
  assert.deepEqual(read(file), stood)
})

test('a field of a wait this writer does not know stays', () => {
  const file = newMap('wait')
  const model = read(file)
  model.cards.find((item) => item.id === 'scan').waits = { for: 'the printer', since: '2030-01-01', note: 'Keep' }
  writeProductMap(file, model)
  change(file, { kind: 'card', card: 'scan', set: { since: '2030-01-02' } })
  assert.deepEqual(card(file, 'scan').waits, { for: 'the printer', since: '2030-01-02', note: 'Keep' })
})

test('what was agreed and who cleared it stays when every field is cleared', () => {
  const file = newMap('cleared')
  change(file, bet({ reached: 'Ten loans', taken: '2030-01-01', end: '2030-01-08' }), 'terminal')
  // The terminal prompt prints this side of the change, so it is there also when nothing else is left of the bet.
  const { stdout } = spawnSync(process.execPath, [join(root, 'cli/blueprint.mjs'), '--map', file, 'edit', '--card', 'bet', '--reached', '', '--start', '', '--end', '', '--taken', 'no'], { encoding: 'utf8' })
  assert.equal(JSON.parse(stdout).change.to.bet?.taken, null, stdout)
  assert.ok(JSON.parse(stdout).change.to.bet)
  change(file, bet({ reached: null, start: null, end: null, taken: null }), 'page')
  const { bet: held } = card(file, 'bet')
  assert.deepEqual(held.changes.map(({ by, field, from }) => [by, field, from.day ?? from]), [['page', 'reached', 'Ten loans'], ['page', 'start', '2030-01-01'], ['page', 'end', '2030-01-08'], ['page', 'taken', '2030-01-01']])
  change(file, { kind: 'card', card: 'goal', set: { reached: 'Fifty loans', agreed: '2030-01-01' } }, 'terminal')
  change(file, { kind: 'card', card: 'goal', set: { reached: null, agreed: null } }, 'page')
  assert.deepEqual(card(file, 'goal').goal.changes.map(({ field }) => field), ['reached', 'agreed'])
})

test('a taken bet says which pieces came, went or were renamed since that day without a trade', () => {
  const file = three('since')
  const before = agree(file, 'bet', { out: 'sort' })
  taken(file)
  assert.deepEqual(card(file, 'bet').bet.taken.pieces, [{ id: 'scan', text: 'Scan a book' }, { id: 'remind', text: 'Send a reminder' }])
  back(file, 'bet', before)
  agree(file, 'bet', { out: 'remind' })
  const since = () => readGoals(read(file), 'bet').bet.since_taken
  assert.equal(since(), undefined)
  const model = read(file)
  model.cards.find((item) => item.id === 'scan').text = 'Scan a box'
  model.cards.push({ id: 'extra', text: 'Extra', state: null })
  model.placements = [...model.placements.filter((edge) => edge.card !== 'sort'), { board: 'bet', card: 'extra', rank: 9 }]
  writeProductMap(file, model)
  const expected = { came: [{ id: 'extra', text: 'Extra' }], went: [{ id: 'sort', text: 'Sort the returns' }], renamed: [{ id: 'scan', text: 'Scan a box', was: 'Scan a book' }] }
  assert.deepEqual(since(), expected)
  const { stdout } = spawnSync(process.execPath, [join(root, 'cli/blueprint.mjs'), '--map', file, 'levels'], { encoding: 'utf8' })
  assert.deepEqual(JSON.parse(stdout).changed_bets, [{ id: 'bet', text: 'One shelf, one week', ...expected }])

  const old = read(file)
  delete old.cards.find((item) => item.id === 'bet').bet.taken.pieces
  writeProductMap(file, old, { by: 'terminal' })
  assert.equal(since(), undefined)
})

const run = (file, service, ...args) => runWith({}, file, service, ...args)
const runWith = (env, file, service, ...args) => new Promise((done) => {
  const child = spawn(process.execPath, [join(root, 'cli/blueprint.mjs'), '--map', file, '--service', service, ...args], { env: { ...process.env, HOME: join(dir, 'home'), ...env } })
  let text = ''
  child.stdout.on('data', (chunk) => { text += chunk })
  child.on('close', (code) => done({ code, out: JSON.parse(text) }))
})
const post = async (action, body, headers = {}) => {
  const response = await fetch(`${live.service}/product-map-api/${action}`, { method: 'POST', body: JSON.stringify(body), headers })
  return { status: response.status, body: await response.json() }
}
const live = {}
const yesTo = (change) => post('record', { by: 'terminal', change: { ...change, seen: seenBy(read(live.file), change) } })
const records = async () => (await (await fetch(`${live.service}/doc?room=product-map`)).json()).snapshot.documents.map(({ state }) => state)
before(async () => {
  live.file = newMap('live')
  live.link = join(dir, 'link.json')
  symlinkSync(live.file, live.link)
  const port = await freePort()
  live.service = `http://127.0.0.1:${port}`
  live.page = `http://127.0.0.1:${port + 1}`
  children.push(spawn(join(root, 'node_modules/.bin/tsx'), ['server/canvas-server.ts'], {
    cwd: root, stdio: 'ignore',
    env: { ...process.env, HOME: join(dir, 'home'), PRODUCT_MAP_FILE: live.link, JOURNEY_API_PORT: String(port), JOURNEY_ROOMS_DIR: join(dir, 'rooms'), JOURNEY_ASSETS_DIR: join(dir, 'assets'), JOURNEY_ORIGIN: live.page },
  }))
  for (let waited = 0; ; waited += 200) {
    if (waited > 40000) throw new Error('the service did not answer')
    try { if ((await post('identity', {})).status === 200) break } catch { await new Promise((done) => setTimeout(done, 200)) }
  }
  await post('load', {})
})

test('through the running service the fields survive every other write, and the page may move the end day', async () => {
  const { file, service } = live
  assert.equal((await run(file, service, 'edit', '--card', 'star', '--add-rule', 'No fines', '--revision', '0', '--apply')).code, 0)
  assert.equal((await run(file, service, 'idea', '--words', 'Lend games', '--place', 'chat 3', '--key', 'games', '--apply')).code, 0)
  assert.equal((await run(file, service, 'edit', '--card', 'goal', '--reached', 'Fifty loans', '--revision', '0', '--apply')).code, 0)
  assert.equal((await run(file, service, 'edit', '--card', 'scan', '--waits-for', 'the printer', '--revision', '0', '--apply')).code, 0)
  const reached = 'Ten loans'
  const wrote = await run(file, service, 'edit', '--card', 'bet', '--reached', reached, '--end', '2030-01-08', '--start', '2030-01-01', '--revision', '0', '--apply')
  assert.equal(wrote.code, 0, JSON.stringify(wrote.out))

  const stood = readFileSync(file, 'utf8')
  const refused = await run(file, service, 'edit', '--card', 'bet', '--taken', 'yes', '--revision', '1', '--apply')
  assert.equal(refused.code, 1)
  assert.equal(refused.out.present.bet.reached, reached)
  const [owners, look] = [refused.out.forOwner, refused.out.next].map((command) => command.split(' '))
  const given = (command, flag) => command[command.indexOf(flag) + 1]
  assert.deepEqual(['--card', '--taken', '--revision'].map((flag) => given(owners, flag)), ['bet', 'yes', '1'])
  assert.ok(owners.includes('edit') && owners.includes('--apply'))
  assert.ok(look.includes('show') && given(look, '--card') === 'bet')
  assert.equal((await post('record', { change: { kind: 'card', card: 'bet', revision: 1, set: { taken: '2030-01-01' } } })).body.code, 'owner-only')
  assert.equal((await run(file, service, 'edit', '--card', 'bet', '--why', 'Old', '--revision', '0', '--apply')).code, 1)
  assert.equal(readFileSync(file, 'utf8'), stood)
  assert.equal((await post('record', { by: 'terminal', change: { kind: 'card', card: 'bet', revision: 1, set: { taken: '2030-01-01' } } })).status, 200)

  const kept = () => { const { product, ideas, cards } = read(file); return [product, ideas, ...['goal', 'bet', 'scan'].map((id) => { const { goal, bet, waits } = cards.find((item) => item.id === id); return { goal, bet, waits } })] }
  const before = kept()
  const save = (revision, plan, headers) => post('save', { id: 'shape:product-goal--bet', card: 'bet', board: 'goal', text: 'One shelf, one week', baseText: 'One shelf, one week', revision, form: true, plan }, headers)
  assert.equal((await save(2, { start: '2030-01-01', target_day: '2030-03-01' })).body.code, 'owner-only')
  const move = card(file, 'move')
  for (const [action, body] of [
    ['load', {}],
    ['create', { id: `card-${randomUUID()}`, board: 'bet', text: 'Return a book' }],
    ['reorder', { board: 'goal', ordered: ['later', 'bet'] }],
    ['project-parent', { card: 'later', board: 'goal', linked: true }],
    ['batch-settings', { length_days: 7, working_days_per_week: 5, daily_minutes: 60 }],
    ['depend', { blocker: 'scan', blocked: 'move' }],
    ['undepend', { blocker: 'scan', blocked: 'move' }],
    ['save', { id: 'shape:product-later--move', card: 'move', board: 'later', text: 'Moved', baseText: move.text, revision: 0, form: true }],
  ]) assert.equal((await post(action, body)).status, 200, action)
  assert.deepEqual(kept(), before)

  // The revision on the drawing follows a record write, so the page's own save is not refused as stale.
  const moved = await save(2, { start: '2030-01-01', target_day: '2030-01-10' }, { Origin: live.page })
  assert.equal(moved.status, 200, JSON.stringify(moved.body))
  assert.deepEqual(card(file, 'bet').bet.changes.map(({ by, field, from }) => [by, field, from]), [['page', 'end', '2030-01-08']])
  await post('publish', moved.body)

  const [{ id: idea }] = read(file).ideas
  assert.equal((await run(file, service, 'trade', '--bet', 'bet', '--in', idea, '--text', 'Games', '--out', 'remind', '--revision', '3', '--apply')).code, 0)
  const drawn = async () => (await records()).map(({ id }) => id)
  assert.equal((await yesTo({ kind: 'trade', bet: 'bet', revision: 4, agree: 'trade-1' })).status, 200)
  assert.ok((await drawn()).includes(`shape:product-bet--card-${idea}`))
  assert.ok(!(await drawn()).includes('shape:product-bet--remind'))
  assert.equal((await yesTo({ kind: 'trade', bet: 'bet', revision: 5, back: 'trade-1' })).status, 200)
  assert.ok((await drawn()).includes('shape:product-bet--remind'))
})

test('a trade leaves words typed on another note and not saved yet', async () => {
  const note = async () => (await records()).find((record) => record.id === 'shape:product-later--move')
  const at = () => card(live.file, 'later').revision ?? 0
  const { card: extra } = (await post('create', { id: `card-${randomUUID()}`, board: 'later', text: 'Paint the shelf' })).body
  const typed = await note()
  const unsaved = 'Typed, not saved'
  typed.props.richText.content[0].content[0].text = unsaved
  assert.equal((await fetch(`${live.service}/doc?room=product-map`, { method: 'PATCH', body: JSON.stringify({ put: [typed] }) })).status, 200)
  const { trade: id } = (await post('record', { change: { kind: 'trade', bet: 'later', revision: at(), propose: { out: extra } } })).body
  for (const verb of ['agree', 'back']) {
    assert.equal((await yesTo({ kind: 'trade', bet: 'later', revision: at(), [verb]: id })).status, 200)
    assert.equal(noteText(await note()), unsaved, verb)
  }
})

test('the page cannot leave a taken bet without its days, and the service links it to another goal only for the owner', async () => {
  const { text, revision, bet: held } = card(live.file, 'bet')
  assert.ok(held.taken)
  const cleared = await post('save', { id: 'shape:product-goal--bet', card: 'bet', board: 'goal', text, baseText: text, revision, form: true, plan: { start: null, target_day: null } }, { Origin: live.page })
  assert.equal(cleared.body.messageCode, 'taken-bet-blank', JSON.stringify(cleared.body))
  const { card: second } = (await post('create', { id: `card-${randomUUID()}`, board: 'star', text: 'A reader returns alone' })).body
  const link = { card: 'bet', board: second, linked: true }
  assert.equal((await post('project-parent', link)).body.code, 'owner-only')
  assert.equal((await post('project-parent', link, { Origin: live.page })).status, 200)
  assert.deepEqual(card(live.file, 'bet').bet.changes.at(-1).from, ['goal'])
})

// Stands between the command and the running test service: `identity` answers for it, `older` hides what a service of an earlier version does not know, and `meanwhile` runs after the write and before its answer.
async function between({ identity = live.file, older = false, meanwhile = async () => {} } = {}) {
  const relay = createServer((request, response) => {
    let text = ''
    request.on('data', (chunk) => { text += chunk }).on('end', async () => {
      if (request.url.endsWith('/identity')) return response.end(JSON.stringify({ file: identity }))
      const { host, connection, ...headers } = request.headers
      if (older) delete headers['x-blueprint-map']
      const answer = await fetch(`${live.service}${request.url}`, { method: request.method, headers, ...(text ? { body: text } : {}) })
      const body = await answer.json()
      if (older) delete body.kept
      if (request.url.endsWith('/record')) await meanwhile()
      response.writeHead(answer.status).end(JSON.stringify(body))
    })
  })
  await new Promise((done) => relay.listen(0, '127.0.0.1', done))
  after(() => relay.close())
  return `http://127.0.0.1:${relay.address().port}`
}
const revisionOn = (id) => String(card(live.file, id).revision ?? 0)
const stands = (text, ...more) => ['edit', '--card', 'goal', '--stands', text, '--source', 'chat 5', ...more, '--revision', revisionOn('goal'), '--apply']

test('no write reaches the map of a canvas that took the address after the command asked whose it is', async () => {
  const file = join(dir, 'named.json')
  writeFileSync(file, readFileSync(live.file))
  const service = await between({ identity: file })
  const [stood, drawn] = [readFileSync(file, 'utf8'), JSON.stringify(await records())]
  for (const args of [
    stands('Six loans'),
    ['edit', '--card', 'star', '--add-rule', 'No cards', '--revision', String(read(file).product?.revision ?? 0), '--apply'],
    ['idea', '--words', 'Lend maps', '--place', 'chat 5', '--key', 'maps', '--apply'],
    ['trade', '--bet', 'later', '--out', 'move', '--revision', revisionOn('later'), '--apply'],
    ['edit', '--card', 'scan', '--text', 'Scan a card', '--revision', revisionOn('scan'), '--apply'],
    ['add', '--parent', 'bet', '--text', 'Print a card', '--key', 'print', '--apply'],
    ['depend', 'scan', 'move'],
    ['view', 'tree'],
  ]) {
    const { code, out } = await run(file, service, ...args)
    assert.equal(code, 1, JSON.stringify([args, out]))
    assert.deepEqual([readFileSync(file, 'utf8') === stood, readFileSync(live.file, 'utf8') === stood], [true, true], args.join(' '))
  }
  assert.equal(JSON.stringify(await records()), drawn)
})

test('a canvas started on a link keeps the map it was started on when the link is pointed elsewhere', async () => {
  const other = join(dir, 'elsewhere.json')
  const stood = readFileSync(live.file, 'utf8')
  writeFileSync(other, stood)
  const { map } = (await post('goals', {})).body
  rmSync(live.link)
  symlinkSync(other, live.link)
  assert.equal((await post('goals', {})).body.map, map)
  const { code, out } = await run(live.file, live.service, ...stands('Six loans'))
  assert.equal(code, 0, JSON.stringify(out))
  assert.deepEqual([card(live.file, 'goal').goal.stands.text, readFileSync(other, 'utf8') === stood], ['Six loans', true])
  assert.equal((await run(live.link, live.service, ...stands('Seven loans'))).code, 1)
})

test('a write that was kept is believed though the field changed again before the answer, or the day did', async () => {
  const day = join(dir, 'tomorrow')
  const clock = `import { existsSync } from 'node:fs'; const Real = Date; globalThis.Date = class extends Real { constructor(...given) { given.length ? super(...given) : super(Real.now() + (existsSync(${JSON.stringify(day)}) ? 864e5 : 0)) } }`
  const later = async () => { assert.equal((await post('record', { change: { kind: 'card', card: 'goal', revision: Number(revisionOn('goal')), set: { stands: 'Later', source: 'chat 6' } } })).status, 200) }
  for (const older of [false, true]) {
    const again = await run(live.file, await between({ older, meanwhile: later }), ...stands('Six loans'))
    assert.equal(again.code, older ? 1 : 0, JSON.stringify([older, again.out]))
    const midnight = await runWith({ NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(clock)}` }, live.file, await between({ older, meanwhile: async () => writeFileSync(day, '') }), ...stands('Seven loans'))
    rmSync(day)
    assert.equal(midnight.code, 0, JSON.stringify([older, midnight.out]))
  }
  // At every moment one of these two zones has another day than the canvas.
  for (const TZ of ['Etc/GMT+12', 'Etc/GMT-14']) {
    const { code, out } = await runWith({ TZ }, live.file, live.service, ...stands(`Loans in ${TZ}`))
    assert.equal(code, 0, JSON.stringify(out))
  }
})

test('a canvas of an older version that leaves a field out is not believed', async () => {
  const file = newMap('older-canvas')
  change(file, { kind: 'idea', idea: 'idea-a', words: 'Lend games', set: { place: 'chat 3' } })
  let leavesOut = true
  let meanwhile = () => {}
  const canvas = createServer((request, response) => {
    let text = ''
    request.on('data', (chunk) => { text += chunk }).on('end', () => {
      if (request.url.endsWith('/identity')) return response.end(JSON.stringify({ file }))
      const { change: asked } = JSON.parse(text)
      if (leavesOut) delete asked.set.about
      const answer = change(file, asked)
      meanwhile()
      response.end(JSON.stringify(answer))
    })
  })
  await new Promise((done) => canvas.listen(0, '127.0.0.1', done))
  after(() => canvas.close())
  const say = (revision, ...more) => run(file, `http://127.0.0.1:${canvas.address().port}`, 'idea', '--idea', 'idea-a', '--about', 'bet', ...more, '--revision', String(revision), '--apply')
  assert.equal((await say(0, '--hours', '3')).code, 1)
  meanwhile = () => change(file, { kind: 'idea', idea: 'idea-a', set: { hours: 5 } })
  assert.equal((await say(1, '--hours', '4')).code, 1)
  meanwhile = () => change(file, { kind: 'idea', idea: 'idea-a', set: { about: 'goal' } })
  assert.equal((await say(3, '--hours', '6')).code, 1)
  meanwhile = () => {}
  leavesOut = false
  assert.equal((await say(5)).code, 0)
})

test('a flag the record does not know is refused, not left out', () => {
  const file = newMap('flags')
  const { status, stdout } = spawnSync(process.execPath, [join(root, 'cli/blueprint.mjs'), '--map', file, 'edit', '--card', 'bet', '--why', 'Queues', '--trap', 'Dust'], { encoding: 'utf8' })
  assert.equal(status, 1)
  assert.match(JSON.parse(stdout).error, /--trap\b/)
})
