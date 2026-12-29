import { boardOrder, ProductMapError, cardStatus, hierarchy, seenOf, star, validateProductMap } from './product-map.mjs'
import { t } from './product-map-labels.mjs'

const refuse = (messageCode, params, status = 409, code = messageCode) => { throw new ProductMapError(code, t(`error.${messageCode}`, params), status, { messageCode, params }) }

// The first thing that hangs on a card and so keeps it: its words, and the cards or ideas that a press leads to. Nothing when the card may go.
// `worked`: whether work outside the map file is recorded for the card.
export function heldOn(model, id, worked) {
  const { children } = validateProductMap(model, { allowBroken: true })
  const cards = new Map(model.cards.map((card) => [card.id, card]))
  const level = hierarchy(model, children).get(id)
  const { bet, plan } = cards.get(id)
  const say = (key, params, to = []) => ({ key: `held-${key}`, params, to })
  const text = (card) => cards.get(card).text
  const status = (card) => cardStatus(cards, children, card)
  const boards = model.placements.filter((edge) => edge.card === id).map(({ board }) => board)
  const inside = [...children.get(id)]
  if (bet?.taken) {
    if (status(id) === 'done') return say('taken-done', {}, [id])
    return plan?.target_day ?? plan?.end ? say('taken', { day: plan.target_day ?? plan.end }, [id]) : say('taken-open', {}, [id])
  }
  if (level === 'bet' && (plan?.start || plan?.target_day || plan?.end)) return say('days', { start: plan.start ?? plan.target_day ?? plan.end, end: plan.target_day ?? plan.end ?? plan.start }, [id])
  if (inside.length) {
    const begun = inside.some((card) => cards.get(card).bet?.taken || status(card) !== 'not-started')
    const done = inside.filter((card) => status(card) === 'done').length
    const many = inside.length > 1
    if (level === 'outcome') return say(`bet${many ? 's' : ''}${begun ? '-begun' : ''}`, many ? { n: inside.length } : { name: text(inside[0]) }, inside)
    if (!many) return say(begun ? 'piece-begun' : 'piece', { name: text(inside[0]) }, inside)
    return say(!begun ? 'pieces' : done === inside.length ? 'pieces-done' : 'pieces-begun', { n: inside.length, ...(begun && done < inside.length ? { done } : {}) }, inside)
  }
  const agreed = boards.find((board) => cards.get(board)?.bet?.taken)
  if (agreed) return say('agreed', { name: text(agreed) }, [agreed])
  if (status(id) !== 'not-started') return say('begun', {})
  if (boards.length > 1) return say('shared', { name: text(boards.find((board) => board !== star && board !== boards[0]) ?? boards.find((board) => board !== star)) }, boards)
  const link = (model.dependencies ?? []).find((pair) => pair.blocker === id || pair.blocked === id)
  if (link) { const other = link.blocker === id ? link.blocked : link.blocker; return say('link', { name: text(other) }, [other]) }
  const ideas = (model.ideas ?? []).filter((idea) => [idea.about, idea.card, idea.became?.bet].includes(id))
  if (ideas.length) return say('ideas', { n: ideas.length }, ideas.map((idea) => idea.id))
  const trades = model.cards.some((card) => card.bet?.trades?.some((trade) => card.id === id || [trade.in, trade.out, trade.in_card, trade.behind].includes(id)))
  if (trades) return say('trade', {})
  if (worked(id)) return say('work', {})
}

// Takes a card out of the map and gives what it takes to bring back the same card. `seen` says which card he saw.
export function takeAway(model, { card: id, seen }, worked) {
  const card = model.cards.find((item) => item.id === id)
  if (!card) refuse('gone-already', undefined, 404)
  if (seenOf(card) !== seen) refuse('changed-since', undefined, 409, 'conflict')
  const held = heldOn(model, id, worked)
  if (held) throw new ProductMapError('held', t(`error.${held.key}`, held.params), 409, { messageCode: held.key, params: held.params, to: held.to })
  const at = model.placements.findIndex((edge) => edge.card === id)
  const board = model.placements[at]?.board
  const taken = { card, level: hierarchy(model).get(id), cardAt: model.cards.indexOf(card), board, edgeAt: at, order: board && boardOrder(model, board) }
  model.cards = model.cards.filter((item) => item !== card)
  model.placements = model.placements.filter((_, index) => index !== at)
  return taken
}

// The same card, where it stood among those still there. What was written to the map since stays as it is.
export function bringBack(model, { card, level, cardAt, board, edgeAt, order }) {
  if (model.cards.some((item) => item.id === card.id)) refuse('back-exists')
  if (board && board !== star && !model.cards.some((item) => item.id === board)) refuse('back-no-board')
  model.cards.splice(cardAt, 0, card)
  if (board) {
    const now = boardOrder(model, board), was = order.indexOf(card.id)
    const before = order.slice(0, was).findLast((item) => now.includes(item)), after = order.slice(was + 1).find((item) => now.includes(item))
    now.splice(before ? now.indexOf(before) + 1 : after ? now.indexOf(after) : now.length, 0, card.id)
    model.placements.splice(edgeAt, 0, { board, card: card.id })
    model.placements = model.placements.map((edge) => edge.board === board ? { ...edge, rank: now.indexOf(edge.card) + 1 } : edge)
  }
  if (hierarchy(model).get(card.id) !== level) refuse('back-no-board')
}
