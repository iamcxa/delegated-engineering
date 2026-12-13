import test from 'node:test'
import assert from 'node:assert/strict'
import { project, validateProductMap } from './product-map.mjs'
import { cardChips, compactLayout, focusLayout, pathHighlight, prerequisites, treeLayout, COMPACT_MIN_W, COMPACT_MAX_W, LANE_LIMIT, STEP_Y } from './tech-tree.mjs'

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
  assert.deepEqual(ranked.map(e => [e.card, e.startable]), [['s1', true], ['s6', false], ['s4', false], ['s5', false]])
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
  assert.deepEqual(ranked.map(e => [e.card, e.distance]), [['c', 1], ['b', 1], ['a', 1], ['e', 2]])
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

const synthetic = (ids, edges, validate = true) => {
  const model = {
    title: 'synthetic',
    cards: ids.map(id => card(id, id)),
    placements: edges.map(([board, c, rank = 1]) => ({ board, card: c, rank })),
  }
  if (validate) validateProductMap(model)
  return model
}

test('focus keeps a shared card under its first parent by board order, as the tree does', () => {
  const model = synthetic(['outcome', 'focus', 'a', 'b', 'shared', 'solo-a', 'solo-b'], [
    ['star', 'outcome'], ['outcome', 'focus'], ['focus', 'a', 2], ['focus', 'b', 1],
    ['a', 'shared'], ['a', 'solo-a', 2], ['b', 'shared'], ['b', 'solo-b', 2],
  ])
  const tree = treeLayout(model)
  assert.equal(tree.shared.shared, 1)
  assert.equal(tree.positions.a.x, (tree.positions.shared.x + tree.positions['solo-a'].x) / 2)
  const { positions: p } = focusLayout(model, 'focus')
  assert.equal(p.a.x, (p.shared.x + p['solo-a'].x) / 2)
  assert.equal(p.b.x, p['solo-b'].x)
})

test('the tree keeps a reachable card whose first parent by board order is unplaced', () => {
  const model = synthetic(['unplaced', 'visible', 'shared'], [['star', 'visible'], ['unplaced', 'shared'], ['visible', 'shared']])
  const { positions, shared } = treeLayout(model)
  assert.ok(Object.hasOwn(positions, 'shared'))
  assert.equal(shared.shared, 1)
  assert.deepEqual(treeLayout({ ...model, cards: [model.cards[1], model.cards[0], model.cards[2]] }), treeLayout(model))
})

test('focus lays a shared subtree out once, with its child one row below', () => {
  const model = synthetic(['focus', 'direct', 'shared', 'work'], [
    ['star', 'focus'], ['focus', 'direct', 1], ['focus', 'shared', 2], ['direct', 'shared'], ['shared', 'work'],
  ])
  const { positions: p } = focusLayout(model, 'focus')
  assert.equal(p.work.y - p.shared.y, STEP_Y)
  assert.equal(p.work.x, p.shared.x)
})

test('ranking returns at once on 22 layers of two cards, each parent over both cards below', () => {
  const ids = ['target']
  const edges = []
  const layer = i => [`a${i}`, `b${i}`]
  for (let i = 0; i < 22; i++) ids.push(...layer(i))
  edges.push(['star', 'target'], ['target', 'a0', 1], ['target', 'b0', 2])
  for (let i = 0; i < 21; i++) for (const up of layer(i)) for (const down of layer(i + 1)) edges.push([up, down, down.startsWith('a') ? 1 : 2])
  const model = synthetic(ids, edges, false)
  const started = Date.now()
  const { ranked } = prerequisites(model, ['target'])
  assert.ok(Date.now() - started < 1000, 'ranking must not re-walk shared branches')
  assert.deepEqual(ranked.map(e => e.card), ['a21', 'b21'])
  assert.equal(treeLayout(model).positions.target.y, 48 + STEP_Y)
})

test('focus on the later parent of a shared card keeps the shared subtree and its outside blocker', () => {
  const model = synthetic(['outcome', 'bet', 'a', 'b', 'shared', 'work', 'outside'], [
    ['star', 'outcome'], ['outcome', 'bet'], ['bet', 'a'], ['bet', 'b', 2],
    ['a', 'shared'], ['b', 'shared'], ['shared', 'work'], ['bet', 'outside', 3],
  ])
  model.dependencies = [{ blocker: 'outside', blocked: 'work' }]
  assert.equal(treeLayout(model).shared.shared, 1)
  const focus = focusLayout(model, 'b')
  assert.deepEqual(Object.keys(focus.positions), ['b', 'shared', 'work'])
  assert.deepEqual(focus.lanes.left.cards.map(c => c.card), ['outside'])
  assert.equal(focus.positions.work.y - focus.positions.shared.y, STEP_Y)
  assert.deepEqual(Object.keys(treeLayout(model).positions).includes('shared'), true)
})

test('focus on the first parent of a shared card lays the shared card under it, as before', () => {
  const model = synthetic(['outcome', 'bet', 'a', 'b', 'shared', 'work'], [
    ['star', 'outcome'], ['outcome', 'bet'], ['bet', 'a'], ['bet', 'b', 2], ['a', 'shared'], ['b', 'shared'], ['shared', 'work'],
  ])
  const { positions: p } = focusLayout(model, 'a')
  assert.deepEqual(Object.keys(p), ['a', 'shared', 'work'])
  assert.equal(p.a.x, p.shared.x)
  const bet = focusLayout(model, 'bet').positions
  assert.equal(bet.shared.x, bet.work.x)
  assert.ok(bet.a.x === bet.shared.x && bet.b.x > bet.a.x)
})

test('compactLayout: same input gives the same coordinates, one column per bet, order kept', () => {
  const model = fixture()
  const first = compactLayout(model)
  assert.deepEqual(first, compactLayout(fixture()))
  assert.equal(first.columns, 3)
  const { positions } = first
  assert.deepEqual(['b1', 'b2', 'b3'].map(id => positions[id].column), [0, 1, 2])
  assert.ok(positions.b1.x < positions.b2.x && positions.b2.x < positions.b3.x)
  assert.ok(positions.s1.y < positions.s2.y && positions.s3.y < positions.s4.y && positions.s5.y < positions.s6.y)
  for (const [slice, bet] of [['s1', 'b1'], ['s2', 'b1'], ['s3', 'b2'], ['s5', 'b3']]) {
    assert.equal(positions[slice].stacked, bet)
    assert.equal(positions[slice].column, positions[bet].column)
    assert.ok(positions[slice].y > positions[bet].y + positions[bet].h)
  }
  assert.ok(positions.o1.x < positions.o2.x)
  assert.deepEqual([positions.o1.parent, positions.b2.parent, positions.s4.parent, positions.star.parent], ['star', 'o1', 'b2', undefined])
})

test('compactLayout: columnWidth scales the columns and is clamped; the grid keeps its order', () => {
  const model = fixture()
  const narrow = compactLayout(model, { columnWidth: 10 })
  const wide = compactLayout(model, { columnWidth: 9999 })
  assert.equal(narrow.columnWidth, COMPACT_MIN_W)
  assert.equal(wide.columnWidth, COMPACT_MAX_W)
  assert.deepEqual(Object.keys(narrow.positions), Object.keys(wide.positions))
  for (const id of Object.keys(narrow.positions)) {
    assert.equal(narrow.positions[id].column, wide.positions[id].column)
    assert.equal(narrow.positions[id].y, wide.positions[id].y)
  }
})

test('compactLayout: a card placed under two bets is drawn once, under its first parent', () => {
  const model = fixture()
  model.placements.push({ board: 'b3', card: 's1', rank: 9 })
  const { positions } = compactLayout(model)
  assert.equal(positions.s1.stacked, 'b1')
  assert.equal(compactLayout(model).columns, 3)
})

test('compactLayout: a map with only a star and no cards is one star in one column', () => {
  const { positions, columns } = compactLayout({ title: 't', cards: [], placements: [] })
  assert.deepEqual(Object.keys(positions), ['star'])
  assert.equal(columns, 1)
})

test('the projected room document carries the map dependencies, and none as an empty list', () => {
  const ranked = () => {
    const model = fixture()
    model.placements.forEach(p => { p.rank += 1 })
    return model
  }
  const doc = model => project(model, new Map()).find(record => record.typeName === 'document')
  assert.deepEqual(doc(ranked()).meta.productMap.dependencies, fixture().dependencies)
  const bare = ranked()
  delete bare.dependencies
  assert.deepEqual(doc(bare).meta.productMap.dependencies, [])
})

test('re-projecting the document record keeps the view an agent asked for', () => {
  const model = fixture()
  model.placements.forEach(p => { p.rank += 1 })
  const blueprintView = { view: 'tree', focus: 'b2', targets: [], at: '2026-01-01T00:00:00.000Z' }
  const held = new Map([['document:document', { meta: { blueprintView } }]])
  assert.deepEqual(project(model, held).find(record => record.typeName === 'document').meta.blueprintView, blueprintView)
})

test('cardChips: a card waiting for an unfinished card is blocked; only a childless unstarted unblocked card is startable', () => {
  const chips = cardChips(fixture())
  assert.deepEqual(chips.s1, { status: 'in-progress', blocked: false, startable: false })
  assert.deepEqual(chips.s2, { status: 'not-started', blocked: true, startable: false })
  assert.deepEqual(chips.s3, { status: 'done', blocked: false, startable: false })
  assert.deepEqual(chips.s6, { status: 'not-started', blocked: false, startable: true })
  assert.equal(chips.b3.startable, false)
  assert.equal(chips.b3.status, 'not-started')
  assert.equal(chips.b1.status, 'in-progress')
})

test('cardChips: finishing the blocker clears the chip, and an id like constructor is still a card', () => {
  const model = fixture()
  model.cards.find(c => c.id === 's1').state = 'done'
  assert.equal(cardChips(model).s2.blocked, true)
  model.cards.find(c => c.id === 's4').state = 'done'
  assert.equal(cardChips(model).s2.blocked, false)
  assert.equal(cardChips(model).s2.startable, true)
  const odd = { title: 't', cards: [card('constructor', 'C')], placements: [{ board: 'star', card: 'constructor', rank: 1 }] }
  assert.equal(Object.hasOwn(cardChips(odd), 'constructor'), true)
})

test('compactLayout with a root lays out that card and its subtree only, from column 0', () => {
  const { positions, columns } = compactLayout(fixture(), { root: 'o1' })
  assert.deepEqual(Object.keys(positions).sort(), ['b1', 'b2', 'o1', 's1', 's2', 's3', 's4'])
  assert.equal(columns, 2)
  assert.equal(positions.b1.column, 0)
  assert.equal(positions.o1.y, 0)
  assert.throws(() => compactLayout(fixture(), { root: 'nope' }))
})

test('no dependency route passes through a card that is not one of its two ends', async () => {
  const { dependencyRoutes } = await import('./tech-tree-lines.mjs')
  const model = fixture()
  model.dependencies.push({ blocker: 's3', blocked: 's5' }, { blocker: 's2', blocked: 's6' })
  const { positions } = compactLayout(model)
  const routes = dependencyRoutes(positions, model.dependencies)
  assert.equal(routes.length, model.dependencies.length)
  for (const { blocker, blocked, points } of routes) {
    for (let i = 0; i + 1 < points.length; i++) {
      const [x0, y0] = points[i]
      const [x1, y1] = points[i + 1]
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3))
      for (let k = 0; k <= steps; k++) {
        const x = x0 + (x1 - x0) * k / steps
        const y = y0 + (y1 - y0) * k / steps
        for (const [id, box] of Object.entries(positions)) {
          if (id === blocker || id === blocked) continue
          assert.ok(!(x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h), `${blocker}->${blocked} crosses ${id}`)
        }
      }
    }
  }
})

// Two outcomes, four bets and 14 slices; dependencies run between any two of them, parents included.
function randomMaps(count, seed = 7) {
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
  const cards = []
  const placements = []
  const add = (id, board, rank) => { cards.push({ id, text: id, state: null }); placements.push({ board, card: id, rank }) }
  add('o1', 'star', 1)
  add('o2', 'star', 2)
  for (let b = 0; b < 4; b++) {
    add(`b${b}`, b < 2 ? 'o1' : 'o2', b + 1)
    for (let s = 0; s < 3 + b % 2; s++) add(`s${b}_${s}`, `b${b}`, s + 1)
  }
  const ids = cards.map(c => c.id)
  return Array.from({ length: count }, () => {
    const dependencies = []
    for (let k = 0; k < 3; k++) {
      const blocker = ids[Math.floor(rnd() * ids.length)]
      const blocked = ids[Math.floor(rnd() * ids.length)]
      if (blocker !== blocked && !dependencies.some(d => d.blocker === blocker && d.blocked === blocked)) dependencies.push({ blocker, blocked })
    }
    return { title: 't', cards, placements, dependencies }
  })
}

function cardCrossed(boxes, points) {
  for (let i = 0; i + 1 < points.length; i++) {
    const [x0, y0] = points[i]
    const [x1, y1] = points[i + 1]
    for (const [id, box] of Object.entries(boxes)) {
      if (Math.max(x0, x1) > box.x && Math.min(x0, x1) < box.x + box.w && Math.max(y0, y1) > box.y && Math.min(y0, y1) < box.y + box.h) return id
    }
  }
  return null
}

const axisAligned = points => points.every((p, i) => !i || p[0] === points[i - 1][0] || p[1] === points[i - 1][1])

test('no dependency arrow crosses a card, whichever cards it joins', async () => {
  const { dependencyRoutes } = await import('./tech-tree-lines.mjs')
  for (const model of randomMaps(200)) {
    const { positions } = compactLayout(model)
    const routes = dependencyRoutes(positions, model.dependencies)
    assert.equal(routes.length, model.dependencies.length)
    for (const { blocker, blocked, points } of routes) {
      assert.ok(axisAligned(points))
      assert.equal(cardCrossed(positions, points), null, `${blocker}->${blocked}`)
      const box = positions[blocked]
      assert.equal(points.at(-1)[0], box.x + box.w + 2)
      assert.ok(points.at(-2)[0] > points.at(-1)[0], 'the arrow arrives from the right')
    }
  }
})

test('in 聚焦, no arrow to or from a lane card crosses a card', async () => {
  const { laneRoutes } = await import('./tech-tree-lines.mjs')
  let seen = 0
  for (const model of randomMaps(60)) {
    for (const root of ['o1', 'o2', 'b1']) {
      const boxes = { ...compactLayout(model, { root }).positions }
      for (const [id, p] of Object.entries(boxes)) boxes[id] = { ...p, x: p.x + 300 }
      const inside = new Set(Object.keys(boxes))
      const right = Math.max(...Object.values(boxes).map(p => p.x + p.w))
      const rows = { L: 0, R: 0 }
      for (const d of model.dependencies) {
        const side = inside.has(d.blocker) ? 'R' : 'L'
        if (inside.has(d.blocker) === inside.has(d.blocked)) continue
        const id = `lane:${side}:${side === 'R' ? d.blocked : d.blocker}`
        boxes[id] ??= { x: side === 'R' ? right + 90 : 12, y: 52 + 70 * rows[side]++, w: 180, h: 54, column: -1 }
      }
      for (const { blocker, blocked, points } of laneRoutes(boxes, model.dependencies)) {
        seen++
        assert.ok(axisAligned(points))
        assert.equal(cardCrossed(boxes, points), null, `${root}: ${blocker}->${blocked}`)
      }
    }
  }
  assert.ok(seen > 100)
})

test('a route ends at the right edge of the card done later, so its arrow points at it', async () => {
  const { dependencyRoutes } = await import('./tech-tree-lines.mjs')
  const { positions } = compactLayout(fixture())
  const [route] = dependencyRoutes(positions, [{ blocker: 's1', blocked: 's2' }])
  const end = route.points.at(-1)
  assert.equal(end[0], positions.s2.x + positions.s2.w + 2)
  assert.ok(end[1] > positions.s2.y && end[1] < positions.s2.y + positions.s2.h)
})

// Five slices of one bet: 2 waits for 1, 3 for 2, 4 for 1 and 3, 5 for 3 and 4. The fourth slice's name sorts
// before the third's, so an order that looks only at distance and name lists the fourth first.
const slices = () => {
  const model = {
    title: 't',
    cards: [card('bet', 'Greenhouse'), card('s1', 'Order the seeds', 'done'), card('s2', 'Fill the trays', 'in-progress'),
      card('s3', 'Water the beds'), card('s4', 'Hang the lamps'), card('s5', 'Open the doors')],
    placements: [{ board: 'star', card: 'bet' }, ...['s1', 's2', 's3', 's4', 's5'].map((id, i) => ({ board: 'bet', card: id, rank: i }))],
    dependencies: [['s1', 's2'], ['s2', 's3'], ['s1', 's4'], ['s3', 's4'], ['s3', 's5'], ['s4', 's5']]
      .map(([blocker, blocked]) => ({ blocker, blocked })),
  }
  return model
}

test('a card is listed before any card it blocks: the fifth slice waits for the second, third and fourth in that order', () => {
  const { ranked, done } = prerequisites(slices(), ['s5'])
  assert.deepEqual(ranked.map(e => e.card), ['s2', 's3', 's4'])
  assert.deepEqual(ranked.map(e => e.distance), [2, 1, 1])
  assert.deepEqual(done.map(e => e.card), ['s1'])
})

test('a card reaching more targets still comes first', () => {
  const { ranked } = prerequisites(slices(), ['s3', 's5'])
  assert.deepEqual(ranked.map(e => [e.card, e.targetsReached]), [['s2', 2], ['s4', 1]])
})

test('a card that waits for a card further down the chain is listed after it, not only after its direct blocker', () => {
  const model = slices()
  model.cards.push(card('s6', 'Apple stall'))
  model.placements.push({ board: 'bet', card: 's6', rank: 6 })
  model.dependencies.push({ blocker: 's6', blocked: 's2' })
  const { ranked } = prerequisites(model, ['s5'])
  assert.deepEqual(ranked.map(e => e.card), ['s6', 's2', 's3', 's4'])
})

test('the work under a blocking parent is listed before the card the parent blocks', () => {
  const model = {
    title: 't',
    cards: [card('t', 'T'), card('stall', 'Apple stall'), card('gate', 'Build'), card('frame', 'Zinc frame', 'waiting')],
    placements: [{ board: 'star', card: 't' }, { board: 'star', card: 'stall', rank: 1 }, { board: 'star', card: 'gate', rank: 2 },
      { board: 'gate', card: 'frame' }],
    dependencies: [{ blocker: 'stall', blocked: 't' }, { blocker: 'gate', blocked: 'stall' }],
  }
  assert.deepEqual(prerequisites(model, ['t']).ranked.map(e => e.card), ['frame', 'stall'])
})

test('pathHighlight: targets, their open and done work, the cards above them, and everything else faded', () => {
  const model = slices()
  model.cards.push(card('other', 'Beehive'), card('hive', 'Honey'))
  model.placements.push({ board: 'star', card: 'other', rank: 9 }, { board: 'other', card: 'hive' })
  const { looks, reached } = pathHighlight(model, ['s3'])
  assert.deepEqual(looks, { star: 'ctx', bet: 'ctx', s1: 'donec', s2: 'work', s3: 'target', s4: 'faded', s5: 'faded', other: 'faded', hive: 'faded' })
  assert.deepEqual([...reached].sort(), ['s1', 's2', 's3'])
})


// x blocks outcome p and bet q; p holds bet b with two slices.
const heldMap = () => ({
  ...synthetic(['x', 'p', 'b', 's1', 's2', 'r', 'q', 't1'], [
    ['star', 'x'], ['star', 'p', 2], ['p', 'b'], ['b', 's1'], ['b', 's2', 2], ['star', 'r', 3], ['r', 'q'], ['q', 't1'],
  ]),
  dependencies: [{ blocker: 'x', blocked: 'p' }, { blocker: 'x', blocked: 'q' }],
})

test('a blocker on an outcome blocks every card under it, and none of them is startable', () => {
  const chips = cardChips(heldMap())
  for (const id of ['p', 'b', 's1', 's2']) assert.deepEqual([chips[id].blocked, chips[id].startable], [true, false], id)
})

test('a blocker on a bet blocks the cards under it and not the cards above it', () => {
  const chips = cardChips(heldMap())
  assert.deepEqual([chips.t1.blocked, chips.t1.startable], [true, false])
  assert.equal(chips.r.blocked, false)
})

test('前置路徑 for a card under a blocked parent lists the blocker before the cards under that parent', () => {
  for (const target of ['p', 'b']) {
    const { ranked } = prerequisites(heldMap(), [target])
    assert.deepEqual(ranked.map(e => [e.card, e.startable]), [['x', true], ['s1', false], ['s2', false]], target)
  }
  assert.deepEqual(prerequisites(heldMap(), ['s1']).ranked.map(e => e.card), ['x'])
})

test('when the blocker on the parent is done the cards under it are free again', () => {
  const model = heldMap()
  const before = cardChips(model)
  model.cards.find(c => c.id === 'x').state = 'done'
  const chips = cardChips(model)
  for (const id of ['s1', 's2', 't1']) assert.deepEqual([before[id].blocked, chips[id].blocked, chips[id].startable], [true, false, true], id)
  assert.deepEqual(prerequisites(model, ['b']).ranked.map(e => [e.card, e.startable]), [['s1', true], ['s2', true]])
})

test('a card under either of two parents is blocked by that parent\'s blocker', () => {
  const model = heldMap()
  model.placements.push({ board: 'q', card: 's2', rank: 9 })
  model.dependencies = [{ blocker: 'x', blocked: 'q' }]
  const chips = cardChips(model)
  assert.deepEqual([chips.s1.blocked, chips.s2.blocked], [false, true])
})

test('an inherited blocker that waits for the card itself does not hold it', () => {
  const model = heldMap()
  model.dependencies = [{ blocker: 'p', blocked: 'b' }]
  assert.deepEqual([cardChips(model).s1.blocked, cardChips(model).s2.blocked], [false, false])
  model.dependencies = [{ blocker: 's1', blocked: 'p' }]
  let chips = cardChips(model)
  assert.deepEqual([chips.s1.blocked, chips.s1.startable, chips.s2.blocked], [false, true, true])
  model.dependencies = [{ blocker: 'x', blocked: 'p' }, { blocker: 's1', blocked: 'x' }]
  chips = cardChips(model)
  assert.deepEqual([chips.s1.blocked, chips.s1.startable, chips.x.blocked, chips.s2.blocked], [false, true, true, true])
  assert.deepEqual(prerequisites(model, ['b']).ranked.map(e => e.card), ['s1', 'x', 's2'])
})
