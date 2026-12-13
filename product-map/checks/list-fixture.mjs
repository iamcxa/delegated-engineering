// A generated Blueprint map of 335 cards for checks/list-browser.mjs: 5 outcomes, 20 bets, 80 slices, 230 sub-slices.
// The wording is made up here; nothing comes from a real map.
import { addDependency } from '../lib/product-map.mjs'

const roles = ['設計', '施工', '採購', '營運', '品質']

export function listFixture() {
  const cards = []
  const placements = []
  const add = (id, text, board, type) => {
    cards.push({ id, text, type, state: null })
    placements.push({ board, card: id, rank: placements.filter(p => p.board === board).length + 1 })
  }
  let slices = 0
  for (let o = 1; o <= 5; o++) {
    add(`o${o}`, `${roles[o - 1]}｜成果 ${o}`, 'star', 'outcome')
    for (let b = 1; b <= 4; b++) {
      const bet = `b${o}-${b}`
      add(bet, `賭注 ${o}.${b}`, `o${o}`, 'bet')
      for (let s = 1; s <= 4; s++) {
        const slice = `s${o}-${b}-${s}`
        add(slice, `切片 ${o}.${b}.${s}`, bet, 'slice')
        slices++
        if (slices <= 46) for (let u = 1; u <= 5; u++) add(`u${o}-${b}-${s}-${u}`, `子切片 ${o}.${b}.${s}.${u}`, slice, 'sub-slice')
      }
    }
  }
  const has = new Set(placements.map(p => p.board))
  const bottom = cards.filter(card => !has.has(card.id))
  bottom.forEach((card, k) => {
    card.state = k % 5 === 0 ? 'agent-observed' : k % 11 === 3 ? 'waiting' : k % 7 === 1 ? 'person-observed' : k % 9 === 2 ? 'in-progress' : null
  })
  const model = { title: '清單檢查', cards, placements, dependencies: [] }
  const order = cards.map(card => card.id)
  let made = 0
  const link = (blocker, blocked) => {
    try { addDependency(model, blocker, blocked); made++ } catch { /* a refused pair is simply skipped */ }
  }
  for (let i = 0; i < bottom.length; i += 2) for (const gap of [7, 19]) if (bottom[i + gap]) link(bottom[i].id, bottom[i + gap].id)
  // Some blockers sit on a parent card, so every card under it inherits them.
  for (const id of order) if (id.startsWith('b') && order.indexOf(id) > 40 && made < 400) link(bottom[order.indexOf(id) % 40].id, id)
  return model
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { writeProductMap } = await import('../lib/product-map-file.mjs')
  writeProductMap(process.argv[2], listFixture(), { create: true })
}
