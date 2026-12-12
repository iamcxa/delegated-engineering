import { COMPACT_STACK_GAP } from './tech-tree.mjs'

// Dependency arrows run in the gap right of each column, each in its own lane; every arrow end has its own anchor.
// A route that would run through a card is searched again around all of them.
// A box is {x, y, w, h, column, stacked?}. Routes are lists of points; roundedPath turns one into an SVG path.

export function roundedPath(points, radius = 6) {
  let d = `M${points[0][0]},${points[0][1]}`
  for (let i = 1; i < points.length - 1; i++) {
    const [x0, y0] = points[i - 1]
    const [x1, y1] = points[i]
    const [x2, y2] = points[i + 1]
    const l1 = Math.hypot(x1 - x0, y1 - y0)
    const l2 = Math.hypot(x2 - x1, y2 - y1)
    const k = Math.min(radius, l1 / 2, l2 / 2)
    if (!k) { d += ` L${x1},${y1}`; continue }
    d += ` L${x1 - (x1 - x0) / l1 * k},${y1 - (y1 - y0) / l1 * k} Q${x1},${y1} ${x1 + (x2 - x1) / l2 * k},${y1 + (y2 - y1) / l2 * k}`
  }
  const end = points[points.length - 1]
  return d + ` L${end[0]},${end[1]}`
}

export function containmentPath(parent, box) {
  if (box.stacked) {
    const x = parent.x + 7
    const y = box.y + box.h / 2
    return `M ${x} ${parent.y + parent.h} V ${y - 6} Q ${x} ${y} ${x + 6} ${y} H ${box.x}`
  }
  const x1 = parent.x + parent.w / 2
  const y1 = parent.y + parent.h
  const x2 = box.x + box.w / 2
  const y2 = box.y
  const my = (y1 + y2) / 2
  return `M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`
}

export function dependencyRoutes(boxes, dependencies) {
  const live = dependencies.filter(d => boxes[d.blocker] && boxes[d.blocked] && d.blocker !== d.blocked)
  const outs = id => live.filter(d => d.blocker === id).sort((a, b) =>
    boxes[a.blocked].x - boxes[b.blocked].x || boxes[a.blocked].y - boxes[b.blocked].y)
  const ins = id => live.filter(d => d.blocked === id).sort((a, b) =>
    boxes[a.blocker].x - boxes[b.blocker].x || boxes[a.blocker].y - boxes[b.blocker].y)
  const ends = dep => {
    const a = boxes[dep.blocker]
    const b = boxes[dep.blocked]
    const o = outs(dep.blocker)
    const i = ins(dep.blocked)
    return { a, b, ya: a.y + a.h * (0.52 + 0.4 * (o.indexOf(dep) + 1) / (o.length + 1)), yb: b.y + b.h * (0.08 + 0.4 * (i.indexOf(dep) + 1) / (i.length + 1)) }
  }
  const firstStacked = id => {
    const b = boxes[id]
    return Boolean(b.stacked) && !Object.values(boxes).some(o => o.stacked === b.stacked && o.y < b.y)
  }
  const laneOf = new Map()
  const used = {}
  live.map(dep => ({ dep, e: ends(dep) }))
    .filter(({ e }) => e.a.column === e.b.column && Math.abs(e.a.x + e.a.w - e.b.x - e.b.w) < 2)
    .sort((p, q) => Math.abs(p.e.yb - p.e.ya) - Math.abs(q.e.yb - q.e.ya))
    .forEach(({ dep, e }) => {
      const lo = Math.min(e.ya, e.yb) - 4
      const hi = Math.max(e.ya, e.yb) + 4
      const col = used[e.a.column] = used[e.a.column] || []
      let n = 0
      while ((col[n] || []).some(([l, h]) => lo < h && l < hi)) n++
      ;(col[n] = col[n] || []).push([lo, hi])
      laneOf.set(dep, n)
    })
  return live.map((dep, n) => {
    const { a, b, ya, yb } = ends(dep)
    const ar = a.x + a.w
    const br = b.x + b.w
    let points
    if (laneOf.has(dep)) {
      const bx = ar + 9 + laneOf.get(dep) * 7
      points = [[ar, ya], [bx, ya], [bx, yb], [br + 2, yb]]
    } else {
      const ch = b.y - (firstStacked(dep.blocked) ? 7 : COMPACT_STACK_GAP / 2)
      const gA = ar + 27 + (n % 3) * 4
      const gB = br + 27 + (n % 3) * 4
      points = [[ar, ya], [gA, ya], [gA, ch], [gB, ch], [gB, yb], [br + 2, yb]]
    }
    return { blocker: dep.blocker, blocked: dep.blocked, points: avoidCards(boxes, points, n) }
  })
}

// 聚焦 draws the cards outside the subtree in side lanes, as boxes named lane:L:<card> and lane:R:<card>.
export function laneRoutes(boxes, dependencies) {
  const inside = Object.keys(boxes).filter(id => !id.startsWith('lane:'))
  const left = Math.min(...inside.map(id => boxes[id].x))
  const right = Math.max(...inside.map(id => boxes[id].x + boxes[id].w))
  const routes = []
  for (const d of dependencies) {
    const n = routes.length
    let points
    if (inside.includes(d.blocker) && boxes[`lane:R:${d.blocked}`]) {
      const a = boxes[d.blocker]
      const b = boxes[`lane:R:${d.blocked}`]
      const x = right + 44 + n * 6
      points = [[a.x + a.w, a.y + a.h * 0.72], [x, a.y + a.h * 0.72], [x, b.y + b.h / 2], [b.x - 3, b.y + b.h / 2]]
    } else if (inside.includes(d.blocked) && boxes[`lane:L:${d.blocker}`]) {
      const a = boxes[`lane:L:${d.blocker}`]
      const b = boxes[d.blocked]
      const x = left - 22 - n * 6
      points = [[a.x + a.w, a.y + a.h / 2], [x, a.y + a.h / 2], [x, b.y + b.h * 0.3], [b.x - 3, b.y + b.h * 0.3]]
    } else continue
    routes.push({ blocker: d.blocker, blocked: d.blocked, points: avoidCards(boxes, points, n) })
  }
  return routes
}

const crosses = (all, [x0, y0], [x1, y1]) => all.some(b =>
  Math.max(x0, x1) > b.x && Math.min(x0, x1) < b.x + b.w && Math.max(y0, y1) > b.y && Math.min(y0, y1) < b.y + b.h)

// Keeps the two ends and the direction the line leaves and arrives in; n spreads parallel detours.
function avoidCards(boxes, points, n) {
  const all = Object.values(boxes)
  if (points.every((p, i) => !i || !crosses(all, points[i - 1], p))) return points
  const start = points[0]
  const end = points[points.length - 1]
  const out = Math.sign(points[1][0] - start[0])
  const into = Math.sign(end[0] - points[points.length - 2][0])
  const from = [start[0] + 6 * out, start[1]]
  const to = [end[0] - 6 * into, end[1]]
  const across = 8 + (n % 3) * 4
  const down = 3 + (n % 3) * 2
  const sorted = values => [...new Set(values)].sort((a, b) => a - b)
  const xs = sorted([from[0], to[0], ...all.flatMap(b => [b.x - across, b.x + b.w + across])])
  const ys = sorted([from[1], to[1], ...all.flatMap(b => [b.y - down, b.y + b.h + down])])
  const middle = search(all, xs, ys, from, to)
  if (!middle) return points
  const path = [start, ...middle, end]
  return path.filter((p, i) => {
    const a = path[i - 1]
    const c = path[i + 1]
    return !a || !c || !((a[0] === p[0] && p[0] === c[0]) || (a[1] === p[1] && p[1] === c[1]))
  })
}

// Shortest right-angled path over the grid, each turn costing as much as 40px of line.
function search(all, xs, ys, from, to) {
  const key = (i, j, dir) => (i * ys.length + j) * 2 + dir
  const heap = []
  const push = item => {
    let k = heap.push(item) - 1
    for (let up; k && heap[up = (k - 1) >> 1].cost > item.cost; k = up) heap[k] = heap[up]
    heap[k] = item
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()
    if (heap.length) {
      let k = 0
      for (let down; (down = 2 * k + 1) < heap.length; k = down) {
        if (down + 1 < heap.length && heap[down + 1].cost < heap[down].cost) down++
        if (heap[down].cost >= last.cost) break
        heap[k] = heap[down]
      }
      heap[k] = last
    }
    return top
  }
  const best = new Map()
  push({ cost: 0, i: xs.indexOf(from[0]), j: ys.indexOf(from[1]), dir: 0, back: null })
  while (heap.length) {
    const at = pop()
    if (xs[at.i] === to[0] && ys[at.j] === to[1]) {
      const path = []
      for (let p = at; p; p = p.back) path.unshift([xs[p.i], ys[p.j]])
      return path
    }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i = at.i + di
      const j = at.j + dj
      if (i < 0 || j < 0 || i >= xs.length || j >= ys.length) continue
      if (crosses(all, [xs[at.i], ys[at.j]], [xs[i], ys[j]])) continue
      const dir = dj ? 1 : 0
      const cost = at.cost + Math.abs(xs[i] - xs[at.i]) + Math.abs(ys[j] - ys[at.j]) + (dir === at.dir ? 0 : 40)
      if (cost >= (best.get(key(i, j, dir)) ?? Infinity)) continue
      best.set(key(i, j, dir), cost)
      push({ cost, i, j, dir, back: at })
    }
  }
  return null
}

