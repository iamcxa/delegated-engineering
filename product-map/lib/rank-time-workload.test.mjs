import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import * as pm from './product-map.mjs'
import * as pmFile from './product-map-file.mjs'

const dir = () => mkdtempSync(join(tmpdir(), 'pm-rank-time-'))
const card = (id, extra = {}) => ({ id, text: `Text ${id}`, state: null, ...extra })

const planningModel = () => ({
  title: 'Star',
  cards: [
    card('outcome-a', { type: 'outcome' }),
    card('outcome-b', { type: 'outcome' }),
    card('outcome-c', { type: 'outcome' }),
  ],
  placements: [
    { board: 'star', card: 'outcome-a' },
    { board: 'star', card: 'outcome-b' },
    { board: 'star', card: 'outcome-c' },
  ],
})

test('AC-1 list reorder writes ranks 1..n in the new order and leaves other boards alone', () => {
  const model = planningModel()
  model.placements.push({ board: 'outcome-a', card: 'slice-1' })
  pm.reorderPlacements(model, 'star', ['outcome-c', 'outcome-a', 'outcome-b'])
  assert.deepEqual(model.placements.filter(p => p.board === 'star'), [
    { board: 'star', card: 'outcome-c', rank: 1 },
    { board: 'star', card: 'outcome-a', rank: 2 },
    { board: 'star', card: 'outcome-b', rank: 3 },
  ])
  assert.deepEqual(model.placements.filter(p => p.board === 'outcome-a'), [{ board: 'outcome-a', card: 'slice-1' }])
})

test('AC-1 canvas move renumbers ranks 1..n on the board in the stored rank order', () => {
  const model = planningModel()
  model.placements = [
    { board: 'star', card: 'outcome-a', rank: 3 },
    { board: 'star', card: 'outcome-b', rank: 1 },
    { board: 'star', card: 'outcome-c', rank: 2 },
  ]
  pm.normalizeRanks(model)
  assert.deepEqual(model.placements.map(p => [p.card, p.rank]), [
    ['outcome-a', 3], ['outcome-b', 1], ['outcome-c', 2],
  ])
})

test('AC-1 the map file states in its schema that rank among siblings is priority', () => {
  assert.match(pm.schemaDocumentation?.rank ?? '', /priority/i)
  const out = join(dir(), 'map.json')
  pmFile.writeProductMap(out, planningModel())
  const written = JSON.parse(readFileSync(out, 'utf8'))
  assert.match(written.schema?.rank ?? '', /priority/i)
})

test('AC-2 batch settings save to the file under batch_settings and read back unchanged', () => {
  const model = { ...planningModel(), schema_version: 2, batch_settings: { length_days: 14, working_days_per_week: 5, daily_minutes: 480 } }
  const out = join(dir(), 'map.json')
  pmFile.writeProductMap(out, model)
  const written = JSON.parse(readFileSync(out, 'utf8'))
  assert.deepEqual(written.batch_settings, { length_days: 14, working_days_per_week: 5, daily_minutes: 480 })
  assert.equal(Object.hasOwn(written, 'cycle_settings'), false)
})

test('AC-3 a Bet shows the sum of its Slices workload over its appetite and flags over-appetite', () => {
  const cards = new Map([
    ['bet-a', { id: 'bet-a', plan: { appetite_minutes: 120 } }],
    ['slice-1', { id: 'slice-1', plan: { workload_minutes: 60 } }],
    ['slice-2', { id: 'slice-2', plan: { workload_minutes: 90 } }],
  ])
  const children = new Map([['bet-a', new Set(['slice-1', 'slice-2'])]])
  const types = new Map([['bet-a', 'bet'], ['slice-1', 'slice'], ['slice-2', 'slice']])
  assert.deepEqual(pm.cardWorkloadInfo(cards, children, types, 'bet-a'), { kind: 'rollup', sum: 150, appetite: 120, over: true })
  cards.get('bet-a').plan.appetite_minutes = 200
  assert.deepEqual(pm.cardWorkloadInfo(cards, children, types, 'bet-a'), { kind: 'rollup', sum: 150, appetite: 200, over: false })
})

test('AC-3 an Outcome sums its Bets Slices and its direct Slices against its appetite', () => {
  const cards = new Map([
    ['outcome-a', { id: 'outcome-a', plan: { appetite_minutes: 100 } }],
    ['bet-1', { id: 'bet-1', plan: {} }],
    ['slice-1', { id: 'slice-1', plan: { workload_minutes: 60 } }],
    ['slice-2', { id: 'slice-2', plan: { workload_minutes: 30 } }],
    ['slice-3', { id: 'slice-3', plan: { workload_minutes: 20 } }],
  ])
  const children = new Map([
    ['outcome-a', new Set(['bet-1', 'slice-3'])],
    ['bet-1', new Set(['slice-1', 'slice-2'])],
  ])
  const types = new Map([['outcome-a', 'outcome'], ['bet-1', 'bet'], ['slice-1', 'slice'], ['slice-2', 'slice'], ['slice-3', 'slice']])
  assert.deepEqual(pm.cardWorkloadInfo(cards, children, types, 'outcome-a'), { kind: 'rollup', sum: 110, appetite: 100, over: true })
})

test('AC-3 a Slice shows its own workload as a leaf', () => {
  const cards = new Map([['slice-1', { id: 'slice-1', plan: { workload_minutes: 60 } }]])
  const types = new Map([['slice-1', 'slice']])
  assert.deepEqual(pm.cardWorkloadInfo(cards, new Map(), types, 'slice-1'), { kind: 'leaf', workload: 60 })
})

const legacyFile = () => ({
  schema_version: 1,
  title: 'Star',
  cycle_settings: { length_days: 14, working_days_per_week: 5, daily_minutes: 480 },
  cards: [
    card('outcome-a', { type: 'Initiative' }),
    card('bet-b', { type: 'Project', plan: { cycle: 'Cycle 1' } }),
    card('slice-c', { type: 'Issue', plan: { workload_minutes: 60, cycle: 'Cycle 1' } }),
    card('sub-d', { type: 'Sub-issue', plan: { workload_minutes: 15 } }),
  ],
  placements: [
    { board: 'star', card: 'outcome-a', order: 1 },
    { board: 'outcome-a', card: 'bet-b', order: 1 },
    { board: 'bet-b', card: 'slice-c', order: 1 },
    { board: 'slice-c', card: 'sub-d', order: 1 },
  ],
})

test('AC-5 loading a legacy planning board writes nothing and reads the settled names', () => {
  const path = join(dir(), 'legacy.json')
  const raw = JSON.stringify(legacyFile(), null, 2) + '\n'
  writeFileSync(path, raw)
  const model = pmFile.readProductMap(path)
  assert.equal(readFileSync(path, 'utf8'), raw)
  assert.deepEqual(model.cards.map(c => c.type), ['outcome', 'bet', 'slice', 'sub-slice'])
  assert.equal(model.cards[1].plan.batch, 'Cycle 1')
  assert.equal(Object.hasOwn(model.cards[1].plan, 'cycle'), false)
  assert.deepEqual(model.batch_settings, { length_days: 14, working_days_per_week: 5, daily_minutes: 480 })
  assert.equal(Object.hasOwn(model, 'cycle_settings'), false)
})

test('AC-5 one save of a legacy planning board keeps card text and order and converts only names', () => {
  const src = join(dir(), 'legacy.json')
  writeFileSync(src, JSON.stringify(legacyFile(), null, 2) + '\n')
  const before = pmFile.readProductMap(src)
  const out = join(dir(), 'saved.json')
  pmFile.writeProductMap(out, before)
  const saved = JSON.parse(readFileSync(out, 'utf8'))
  assert.deepEqual(saved.cards.map(c => c.id), ['outcome-a', 'bet-b', 'slice-c', 'sub-d'])
  assert.deepEqual(saved.cards.map(c => c.text), ['Text outcome-a', 'Text bet-b', 'Text slice-c', 'Text sub-d'])
  assert.deepEqual(saved.cards.map(c => c.type), ['outcome', 'bet', 'slice', 'sub-slice'])
  assert.equal(saved.cards[1].plan.batch, 'Cycle 1')
  assert.equal(Object.hasOwn(saved, 'cycle_settings'), false)
  assert.equal(Object.hasOwn(saved.cards[1].plan, 'cycle'), false)
})

test('AC-5 a file already in the settled names round-trips byte for byte', () => {
  const first = join(dir(), 'first.json')
  pmFile.writeProductMap(first, planningModel())
  const second = join(dir(), 'second.json')
  pmFile.writeProductMap(second, pmFile.readProductMap(first))
  assert.equal(readFileSync(second, 'utf8'), readFileSync(first, 'utf8'))
})

test('amendment 5 a card with children gets its status from its children, not its own state', () => {
  const cards = new Map([
    ['outcome-a', card('outcome-a', { state: 'done' })],
    ['slice-1', card('slice-1', { state: 'done' })],
    ['slice-2', card('slice-2', { state: 'not-started' })],
  ])
  const children = new Map([['outcome-a', new Set(['slice-1', 'slice-2'])]])
  assert.equal(pm.cardStatus(cards, children, 'outcome-a'), 'in-progress')
  cards.get('slice-2').state = 'done'
  assert.equal(pm.cardStatus(cards, children, 'outcome-a'), 'done')
  cards.get('slice-2').state = 'waiting'
  assert.equal(pm.cardStatus(cards, children, 'outcome-a'), 'waiting')
})

test('amendment 5 a card without children keeps the status set by hand', () => {
  const cards = new Map([
    ['slice-1', card('slice-1', { state: 'in-progress' })],
    ['slice-2', card('slice-2', { state: 'done' })],
  ])
  const children = new Map()
  assert.equal(pm.cardStatus(cards, children, 'slice-1'), 'in-progress')
  assert.equal(pm.cardStatus(cards, children, 'slice-2'), 'done')
})
