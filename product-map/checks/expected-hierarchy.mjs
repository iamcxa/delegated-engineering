// The fixture oracle independently walks placements so a wrong saved type fails the comparison.
export function expectedHierarchy(model) {
 const depths = new Map([['star', 0]])
 for (let frontier = ['star']; frontier.length;) {
  const next = []
  for (const parent of frontier) for (const edge of model.placements) {
   if (edge.board !== parent || depths.has(edge.card)) continue
   depths.set(edge.card, depths.get(parent) + 1)
   next.push(edge.card)
  }
  frontier = next
 }
 return { ...model, cards: model.cards.map(({ type, ...card }) => {
  const depth = depths.get(card.id)
  return depth ? { ...card, type: ['Initiative', 'Project', 'Issue'][depth - 1] ?? 'Sub-issue' } : card
 }) }
}
