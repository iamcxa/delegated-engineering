import { COMPACT_STACK_GAP } from './tech-tree.mjs'

// Dependency arrows run in the gap right of each column, each in its own lane; every arrow end has its own anchor.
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
    return { blocker: dep.blocker, blocked: dep.blocked, points }
  })
}

