// Writes a fictional greenhouse map with the shape tech-tree-browser.mjs needs.
// Usage: node checks/tech-tree-map.mjs NEW_MAP_JSON
import { writeFileSync } from 'node:fs'
const cards = [], placements = []
const add = (id, text, board, type) => { cards.push({ id, text, type, state: null }); placements.push({ board, card: id, rank: placements.filter(p => p.board === board).length + 1 }) }
add('o1', 'Greens all winter', 'star', 'outcome')
add('o2', 'A Saturday stall', 'star', 'outcome')
add('b1', 'Greenhouse beds', 'o1', 'bet')
;['Order the seeds', 'Fill the trays', 'Water the beds', 'Hang the lamps', 'Open the doors'].forEach((text, i) => add(`g${i + 1}`, text, 'b1', 'slice'))
add('b2', 'Market stall', 'o2', 'bet')
add('m1', 'Paint the sign', 'b2', 'slice')
add('m2', 'Book the pitch', 'b2', 'slice')
add('b3', 'Rain barrel', 'o1', 'bet')
add('r1', 'Fit the downpipe', 'b3', 'slice')
add('o0', 'Compost all year', 'star', 'outcome')
;['Heap', 'Worm bin', 'Leaf cage', 'Shredder', 'Sieve'].forEach((text, i) => {
  add(`x${i}`, text, 'o0', 'bet')
  add(`x${i}a`, `Build the ${text.toLowerCase()}`, `x${i}`, 'slice')
  add(`x${i}b`, `Try the ${text.toLowerCase()}`, `x${i}`, 'slice')
})
cards.find(card => card.id === 'x4b').state = 'waiting'
for (const p of placements.filter(p => p.board === 'star')) p.rank = p.card === 'o0' ? 1 : p.rank + 1
writeFileSync(process.argv[2], JSON.stringify({ title: 'Greenhouse', cards, placements }))
