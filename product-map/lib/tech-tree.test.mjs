import test from 'node:test'
import assert from 'node:assert/strict'
import { focusLayout, prerequisites, treeLayout, LANE_LIMIT } from './tech-tree.mjs'

const card = (id, text, state = null) => ({ id, text, state })
const fixture = () => ({
  title: '藍圖',
  cards: [
    card('o1', '發射火箭'), card('o2', '回收助推器'),
    card('b1', '引擎'), card('b2', '導航'), card('b3', '著陸腳'),
    card('s1', '燃料泵', 'in-progress'), card('s2', '點火'),
    card('s3', '星圖校正與慣性量測單元整合', 'done'), card('s4', '姿態控制'),
    card('s5', '緩衝'), card('s6', '展開機構'),
  ],
  placements: [
    ['star', 'o1'], ['o1', 'b1'], ['b1', 's1'], ['b1', 's2'], ['o1', 'b2'], ['b2', 's3'], ['b2', 's4'],
    ['star', 'o2'], ['o2', 'b3'], ['b3', 's5'], ['b3', 's6'],
  ].map(([board, c], i) => ({ board, card: c, rank: i })),
  dependencies: [['s1', 's2'], ['s3', 's4'], ['s4', 's5'], ['s4', 's2'], ['s1', 's4']].map(([blocker, blocked]) => ({ blocker, blocked })),
})
const names = (model, list) => list.map(e => model.cards.find(c => c.id === e.card).text)

test('ranking for 回收助推器 and 點火 prints 燃料泵, 姿態控制, 展開機構, 緩衝', () => {
  const model = fixture()
  const { ranked, done } = prerequisites(model, ['o2', 's2'])
  assert.deepEqual(names(model, ranked), ['燃料泵', '姿態控制', '展開機構', '緩衝'])
  assert.deepEqual(ranked.map(e => e.targetsReached), [2, 2, 1, 1])
  assert.deepEqual(ranked.map(e => e.startable), [true, false, true, false])
  assert.deepEqual(names(model, done), ['星圖校正與慣性量測單元整合'])
})

test('a waiting card is not startable and ranks after the startable ones', () => {
  const model = fixture()
  model.cards.find(c => c.id === 's6').state = 'waiting'
  const { ranked } = prerequisites(model, ['o2'])
  assert.deepEqual(ranked.map(e => [e.card, e.startable]), [['s1', true], ['s6', false], ['s5', false], ['s4', false]])
})

test('equal reach and startable go to the shorter distance, then the name', () => {
  const model = {
    title: 't',
    cards: [card('t', 'T'), card('a', 'B'), card('b', 'A'), card('c', 'C'), card('g', 'G'), card('e', 'A')],
    placements: [
      { board: 'star', card: 't' }, { board: 't', card: 'a', rank: 0 }, { board: 't', card: 'b', rank: 1 },
      { board: 't', card: 'g', rank: 2 }, { board: 'g', card: 'e', rank: 0 },
    ],
    dependencies: [{ blocker: 'c', blocked: 't' }],
  }
  const { ranked } = prerequisites(model, ['t'])
  assert.deepEqual(ranked.map(e => [e.card, e.distance]), [['b', 1], ['a', 1], ['c', 1], ['e', 2]])
})

test('two calls give identical coordinates', () => {
  const model = fixture()
  assert.deepEqual(treeLayout(model), treeLayout(fixture()))
  assert.deepEqual(focusLayout(model, 'b2'), focusLayout(fixture(), 'b2'))
  assert.deepEqual(prerequisites(model, ['o2', 's2']), prerequisites(fixture(), ['o2', 's2']))
})

test('focusLayout for 導航 puts 燃料泵 left and 緩衝, 點火 right', () => {
  const { positions, lanes, owners } = focusLayout(fixture(), 'b2')
  const ids = lane => lane.cards.map(c => c.card)
  assert.deepEqual(ids(lanes.left), ['s1'])
  assert.deepEqual(ids(lanes.right).sort(), ['s2', 's5'])
  assert.deepEqual(owners, ['o1'])
  assert.ok(lanes.left.cards[0].x < positions.b2.x && lanes.right.cards.every(c => c.x > positions.s4.x))
  assert.equal(positions.b2.y < positions.s4.y, true)
})

test('a lane shows at most 5 cards and counts the rest', () => {
  const model = { title: 't', cards: [card('f', 'F'), ...Array.from({ length: 8 }, (_, i) => card(`x${i}`, `X${i}`))],
    placements: [{ board: 'star', card: 'f' }, ...Array.from({ length: 8 }, (_, i) => ({ board: 'star', card: `x${i}`, rank: i + 1 }))],
    dependencies: Array.from({ length: 8 }, (_, i) => ({ blocker: 'f', blocked: `x${i}` })) }
  const { lanes } = focusLayout(model, 'f')
  assert.equal(lanes.right.cards.length, LANE_LIMIT)
  assert.equal(lanes.right.more, 3)
})

test('a card in both lanes keeps a position in each', () => {
  const model = {
    title: 't',
    cards: [card('focus', 'F'), card('leaf', 'L'), card('outside', 'O')],
    placements: [{ board: 'star', card: 'focus' }, { board: 'focus', card: 'leaf' }, { board: 'star', card: 'outside', rank: 1 }],
    dependencies: [{ blocker: 'focus', blocked: 'outside' }, { blocker: 'outside', blocked: 'leaf' }],
  }
  const { lanes, positions } = focusLayout(model, 'focus')
  assert.deepEqual(lanes.left.cards.map(c => c.card), ['outside'])
  assert.deepEqual(lanes.right.cards.map(c => c.card), ['outside'])
  assert.equal(lanes.left.cards[0].x, lanes.left.x)
  assert.equal(lanes.right.cards[0].x, lanes.right.x)
  assert.notEqual(lanes.left.cards[0].x, lanes.right.cards[0].x)
  assert.equal('outside' in positions, false)
})

test('a card with children is not ranked; its leaves are, with the distance through it', () => {
  const model = {
    title: 't',
    cards: [card('target', 'T'), card('gate', 'G'), card('work', 'W')],
    placements: [{ board: 'star', card: 'target' }, { board: 'star', card: 'gate', rank: 1 }, { board: 'gate', card: 'work' }],
    dependencies: [{ blocker: 'gate', blocked: 'target' }],
  }
  const { ranked } = prerequisites(model, ['target'])
  assert.deepEqual(ranked, [{ card: 'work', targetsReached: 1, distance: 2, startable: true }])
})

test('ids that are Object.prototype names behave like any other id in all three functions', () => {
  const ids = ['constructor', '__proto__', 'toString', 'hasOwnProperty']
  const model = {
    title: 't',
    cards: [card('focus', 'F'), ...ids.map(id => card(id, id)), card('out', 'O')],
    placements: [
      { board: 'star', card: 'focus', rank: 1 }, { board: 'star', card: 'out', rank: 2 },
      ...ids.map((id, i) => ({ board: 'focus', card: id, rank: i + 1 })),
      { board: 'out', card: 'constructor', rank: 9 },
    ],
    dependencies: [{ blocker: '__proto__', blocked: 'out' }, { blocker: 'out', blocked: 'toString' }],
  }
  const own = (obj, key) => Object.hasOwn(obj, key)
  const tree = treeLayout(model)
  for (const id of ['star', 'focus', ...ids, 'out']) assert.ok(own(tree.positions, id), `tree position for ${id}`)
  assert.ok(own(tree.shared, 'constructor') && tree.shared.constructor === 1)
  const focus = focusLayout(model, 'focus')
  for (const id of ['focus', ...ids]) assert.ok(own(focus.positions, id), `focus position for ${id}`)
  assert.deepEqual(focus.lanes.left.cards.map(c => c.card), ['out'])
  assert.deepEqual(focus.lanes.right.cards.map(c => c.card), ['out'])
  assert.ok(own(focus.otherBlockers, 'out'))
  const { ranked } = prerequisites(model, ['out'])
  assert.deepEqual(ranked.map(e => e.card).sort(), ['__proto__', 'constructor'].sort())
  const proto = prerequisites(model, ['__proto__', 'constructor', 'toString', 'hasOwnProperty'])
  assert.equal(proto.ranked.length + proto.done.length, 0)
})

test('a card with two parents is laid out once under its first parent and carries the shared count', () => {
  const model = fixture()
  model.placements.push({ board: 'b3', card: 's1', rank: 9 })
  const { positions, shared } = treeLayout(model)
  assert.deepEqual(shared, { s1: 1 })
  assert.equal(Object.keys(positions).filter(id => id === 's1').length, 1)
  assert.equal(positions.s1.x, treeLayout(fixture()).positions.s1.x)
  assert.equal(positions.s1.y, positions.s2.y)
})

test('treeLayout puts parents above and centred over their children', () => {
  const { positions } = treeLayout(fixture())
  assert.equal(positions.b1.x, (positions.s1.x + positions.s2.x) / 2)
  assert.ok(positions.o1.y < positions.b1.y && positions.b1.y < positions.s1.y)
  assert.equal(Object.keys(positions).length, 12)
})
