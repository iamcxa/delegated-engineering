import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyChange } from './goals.mjs'
import { boardOrder, seenOf, validateProductMap, withHierarchy } from './product-map.mjs'
import { bringBack, takeAway } from './take-away.mjs'

const seen = (model, card) => seenOf(model.cards.find(({ id }) => id === card))

const never = () => false
const made = (change = {}) => withHierarchy({
  title: 'Lending library', schema_version: 2,
  cards: ['shelf', 'desk', 'door', 'sign', 'lamp', 'label'].map((id) => ({ id, text: `The ${id}`, state: null, ...change[id] })),
  placements: [['star', 'shelf'], ['star', 'desk'], ['shelf', 'door'], ['shelf', 'sign'], ['shelf', 'lamp'], ['sign', 'label'], ...(change.placements ?? [])].map(([board, card]) => ({ board, card })),
  dependencies: change.dependencies ?? [],
  ideas: change.ideas ?? [],
})
const held = (model, card, worked = never) => { try { takeAway(structuredClone(model), { card, seen: seen(model, card) }, worked) } catch (error) { return [error.messageCode, error.to] } }

test('a card goes only when nothing hangs on it, and the refusal leads to what does', () => {
  const taken = { reached: 'Ten loans', taken: { day: '2030-03-01', by: 'terminal' } }
  const plan = { start: '2030-03-01', target_day: '2030-03-04' }
  const idea = { id: 'idea-1', revision: 0, words: 'a bell', day: '2030-03-01', place: 'talk' }
  const cases = [
    [made(), 'lamp', undefined],
    [made(), 'desk', undefined],
    [made(), 'label', undefined],
    [made(), 'sign', ['held-piece', ['label']]],
    [made(), 'shelf', ['held-bets', ['door', 'sign', 'lamp']]],
    [made({ lamp: { bet: taken, plan } }), 'shelf', ['held-bets-begun', ['door', 'sign', 'lamp']]],
    [made({ label: { state: 'done' } }), 'sign', ['held-piece-begun', ['label']]],
    [made({ lamp: { bet: taken, plan } }), 'lamp', ['held-taken', ['lamp']]],
    [made({ lamp: { bet: taken, plan, state: 'done' } }), 'lamp', ['held-taken-done', ['lamp']]],
    [made({ sign: { bet: taken, plan } }), 'label', ['held-agreed', ['sign']]],
    [made({ lamp: { plan } }), 'lamp', ['held-days', ['lamp']]],
    [made({ lamp: { state: 'in-progress' } }), 'lamp', ['held-begun', []]],
    [made({ placements: [['desk', 'lamp']] }), 'lamp', ['held-shared', ['shelf', 'desk']]],
    [made({ dependencies: [{ blocker: 'lamp', blocked: 'door' }] }), 'door', ['held-link', ['lamp']]],
    [made({ ideas: [{ ...idea, about: 'lamp' }] }), 'lamp', ['held-ideas', ['idea-1']]],
    [made({ sign: { bet: { trades: [{ id: 'trade-1', out: 'label', proposed: '2030-03-01' }] } } }), 'label', ['held-trade', []]],
  ]
  for (const [model, card, want] of cases) assert.deepEqual(held(model, card), want, `${card} ${want}`)
  assert.deepEqual(held(made(), 'lamp', (id) => id === 'lamp'), ['held-work', []])
})

test('a card brought back is the same card in the same place, and what an agent wrote since stays', () => {
  const card = { bet: { why: 'Dark corner', days: 3 }, waits: { for: 'the shop', since: '2030-03-01' }, revision: 0 }
  const quiet = made({ sign: card }), before = structuredClone(quiet)
  quiet.placements = quiet.placements.filter((edge) => edge.card !== 'label')
  before.placements = structuredClone(quiet.placements)
  const alone = takeAway(quiet, { card: 'sign', seen: seen(quiet, 'sign') }, never)
  assert.equal(quiet.cards.some(({ id }) => id === 'sign'), false)
  bringBack(quiet, alone)
  assert.deepEqual(withHierarchy(quiet), withHierarchy(before))

  const model = made()
  const taken = takeAway(model, { card: 'lamp', seen: seen(model, 'lamp') }, never)
  applyChange(model, { kind: 'card', card: 'door', revision: 0, set: { why: 'Nobody finds it' } })
  model.cards.push({ id: 'bell', text: 'The bell', state: null })
  model.placements.push({ board: 'shelf', card: 'bell', rank: 3 })
  bringBack(model, taken)
  assert.deepEqual(boardOrder(model, 'shelf'), ['door', 'sign', 'lamp', 'bell'])
  assert.equal(model.cards.find(({ id }) => id === 'door').bet.why, 'Nobody finds it')
  validateProductMap(model)
  assert.throws(() => bringBack(model, taken), { code: 'back-exists' })
})

test('a card seen before somebody changed it does not go, and one whose place is gone does not come back', () => {
  const model = made()
  for (const other of [{ text: 'Another lamp, added under the same id' }, { revision: 2 }, { waits: { for: 'the shop', since: '2030-03-01' } }]) {
    assert.throws(() => takeAway(made({ lamp: other }), { card: 'lamp', seen: seen(model, 'lamp') }, never), { code: 'conflict' })
  }
  const bare = made()
  bare.cards.push({ id: 'bulb', text: 'The bulb', state: null })
  bare.placements.push({ board: 'lamp', card: 'bulb' })
  const bulb = takeAway(bare, { card: 'bulb', seen: seen(bare, 'bulb') }, never)
  takeAway(bare, { card: 'lamp', seen: seen(bare, 'lamp') }, never)
  assert.throws(() => bringBack(bare, bulb), { code: 'back-no-board' })
})
