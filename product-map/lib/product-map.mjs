import { DocumentRecordType, TLDOCUMENT_ID } from '@tldraw/tlschema'
import { indexes, label, note, page, pageIndex } from './records.mjs'
import { formatWarningInfo, t } from './product-map-labels.mjs'
import { validateGoals } from './goals.mjs'

export const schemaVersion = 2
export const schemaDocumentation = {
  rank: 'Priority among siblings under the same parent (1 = highest priority, first is most important).',
}

export const MINDMAP_ROOT_WIDTH = 160
export const MINDMAP_CARD_X = 220

export const FRAME_PAD_X = 24
export const FRAME_PAD_TOP = 54
export const FRAME_PAD_BOTTOM = 20
export const FRAME_GAP_Y = 28
export const FRAME_COLS = 1

// The room a card takes on the board it stands on, by what the board belongs to.
const CARD_SPACES = {
  goals: { name: 'goals', width: 200, height: 88, stride: 100, frameWidth: 248, frameGap: 12 },
  bets: { name: 'bets', width: 236, height: 100, stride: 112, frameWidth: 284, frameGap: 12 },
  pieces: { name: 'pieces', width: 340, height: 50, stride: 58, frameWidth: 388, frameGap: 8 },
}
export const cardSpace = (board, type) => CARD_SPACES[board === star ? 'goals' : type === 'outcome' ? 'bets' : 'pieces']

const LEGACY_TYPE_MAP = {
  Initiative: 'outcome',
  Project: 'bet',
  Issue: 'slice',
  'Sub-issue': 'sub-slice',
}

export function normalizeCardType(type) {
  if (typeof type !== 'string') return type
  return LEGACY_TYPE_MAP[type] ?? type
}

export function convertLegacyModelInMemory(model) {
  if (!model || typeof model !== 'object' || Array.isArray(model)) return model
  if (model.schema_version === schemaVersion) return model
  if (Object.hasOwn(model, 'cycle_settings')) {
    if (model.batch_settings === undefined) model.batch_settings = model.cycle_settings
    delete model.cycle_settings
  }
  if (Array.isArray(model.cards)) {
    for (const card of model.cards) {
      if (!card || typeof card !== 'object') continue
      if (typeof card.type === 'string' && Object.hasOwn(LEGACY_TYPE_MAP, card.type)) {
        card.type = LEGACY_TYPE_MAP[card.type]
      }
      if (card.plan && typeof card.plan === 'object' && Object.hasOwn(card.plan, 'cycle')) {
        if (card.plan.batch === undefined) card.plan.batch = card.plan.cycle
        delete card.plan.cycle
      }
    }
  }
  return model
}

export function validDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(value)
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value
}

export function validateBatchSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new ProductMapError('invalid-batch_settings', t('error.invalid-batch_settings'), 422)
  }
  if (!Number.isSafeInteger(settings.length_days) || settings.length_days < 1) {
    throw new ProductMapError('invalid-length_days', t('error.invalid-length_days'), 422)
  }
  if (!Number.isSafeInteger(settings.working_days_per_week) || settings.working_days_per_week < 1 || settings.working_days_per_week > 7) {
    throw new ProductMapError('invalid-working_days_per_week', t('error.invalid-working_days_per_week'), 422)
  }
  if (!Number.isSafeInteger(settings.daily_minutes) || settings.daily_minutes < 1) {
    throw new ProductMapError('invalid-daily_minutes', t('error.invalid-daily_minutes'), 422)
  }
}

export const validateCycleSettings = validateBatchSettings

function validatePlan(plan, cardType) {
  const normalizedType = normalizeCardType(cardType)
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new ProductMapError('invalid-plan', t('error.invalid-plan'), 422)
  }
  if (plan.workload_minutes !== undefined && (!Number.isSafeInteger(plan.workload_minutes) || plan.workload_minutes < 1)) {
    throw new ProductMapError('invalid-workload_minutes', t('error.invalid-workload_minutes'), 422)
  }
  if (plan.appetite_minutes !== undefined && (!Number.isSafeInteger(plan.appetite_minutes) || plan.appetite_minutes < 1)) {
    throw new ProductMapError('invalid-appetite_minutes', t('error.invalid-appetite_minutes'), 422)
  }
  const batchName = plan.batch !== undefined ? plan.batch : plan.cycle
  if (batchName !== undefined && (typeof batchName !== 'string' || !batchName.trim())) {
    throw new ProductMapError('invalid-batch', t('error.invalid-batch'), 422)
  }
  if (plan.start !== undefined && !validDay(plan.start)) {
    throw new ProductMapError('invalid-start', t('error.invalid-start'), 422)
  }
  if (plan.end !== undefined && !validDay(plan.end)) {
    throw new ProductMapError('invalid-end', t('error.invalid-end'), 422)
  }
  if (plan.target_day !== undefined && !validDay(plan.target_day)) {
    throw new ProductMapError('invalid-target_day', t('error.invalid-target_day'), 422)
  }
  if (normalizedType === 'bet') {
    const target = plan.target_day ?? plan.end
    if (plan.start !== undefined || target !== undefined) {
      if (plan.start === undefined) throw new ProductMapError('invalid-start', t('error.invalid-start'), 422)
      if (target === undefined) throw new ProductMapError('invalid-target_day', t('error.invalid-target_day'), 422)
      if (target < plan.start) throw new ProductMapError('invalid-target_day', t('error.target-before-start'), 422, { messageCode: 'target-before-start' })
    }
  } else if (plan.start !== undefined && plan.end !== undefined && plan.end < plan.start) {
    throw new ProductMapError('invalid-end', t('error.end-before-start'), 422, { messageCode: 'end-before-start' })
  }
}

const PLAN_KEYS = ['workload_minutes', 'appetite_minutes', 'batch', 'start', 'end', 'target_day']

function readPlanField(plan, key) {
  if (key === 'batch') return plan.batch ?? plan.cycle
  return plan[key]
}

function samePlan(a, b) {
  if (!a || !b) return !a && !b
  return PLAN_KEYS.every(key => readPlanField(a, key) === readPlanField(b, key))
}

export const star = 'star'
export const room = 'product-map'
export const pageLimit = 500
export const pageId = (card) => card === star ? 'page:page' : `page:product-${card}`
export const outcomeId = (sourceId) => `outcome-${Buffer.from(sourceId, 'utf8').toString('hex')}`
export const placementId = (board, card) => `${board}--${card}`
export const shapeId = (placement) => `shape:product-${placement}`
export const orphanShapeId = (card) => `shape:product-unplaced-${card}`
export const revisionOf = (card) => card.revision ?? 0
// Which card somebody saw, with all its fields as they were. The same id and revision can be another card: one taken away and added again.
export function seenOf({ type: _derived, ...card }) {
  let hash = 0x811c9dc5
  for (const letter of JSON.stringify(card)) hash = Math.imul(hash ^ letter.codePointAt(0), 0x01000193)
  return `${revisionOf(card)}-${(hash >>> 0).toString(36)}`
}

export function projectedNoteMeta(shape) {
  if (shape?.type !== 'note') return
  const meta = shape.meta?.productMap
  if (!meta?.card) return
  const projectedId = meta.placement ? shapeId(meta.placement) : orphanShapeId(meta.card)
  if (shape.id === projectedId) return meta
}

const states = new Set([null, 'no-acceptance-method', 'incomplete', 'agent-observed', 'evidence-observed', 'person-observed', 'not-started', 'in-progress', 'waiting', 'done'])
const validId = (id) => typeof id === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)
const validText = (text) => typeof text === 'string' && text.trim().length > 0

export class ProductMapError extends Error {
  constructor(code, message, status = 409, detail) {
    super(message)
    this.code = code
    this.status = status
    this.messageCode = detail?.messageCode ?? code
    this.params = detail?.params
    this.to = detail?.to
  }
}

export function requireCapacity(pages) {
  if (pages > pageLimit) {
    throw new ProductMapError('capacity', t('error.capacity', { limit: pageLimit }), 422, {
      messageCode: 'capacity',
      params: { limit: pageLimit },
    })
  }
}

function sortedBoardEdges(placements) {
  const byBoard = new Map()
  for (let index = 0; index < placements.length; index++) {
    const edge = placements[index]
    const list = byBoard.get(edge.board) ?? []
    list.push({ edge, index })
    byBoard.set(edge.board, list)
  }
  for (const list of byBoard.values()) {
    list.sort((a, b) => (a.edge.rank ?? Infinity) - (b.edge.rank ?? Infinity) || a.index - b.index)
  }
  return byBoard
}

export const boardOrder = (model, board) => (sortedBoardEdges(model.placements).get(board) ?? []).map(({ edge }) => edge.card)

export function normalizeRanks(model) {
  const byBoard = sortedBoardEdges(model.placements)
  const nextPlacements = [...model.placements]
  for (const list of byBoard.values()) {
    list.forEach(({ edge, index }, rankIndex) => {
      const rank = rankIndex + 1
      const keys = Object.keys(edge)
      if (edge.rank === rank && keys.length === 3 && keys[0] === 'board' && keys[1] === 'card' && keys[2] === 'rank') {
        nextPlacements[index] = edge
      } else {
        nextPlacements[index] = { board: edge.board, card: edge.card, rank }
      }
    })
  }
  model.placements = nextPlacements
  return model
}

export function descendantCount(children, cardId) {
  const seen = new Set()
  const queue = [...(children.get(cardId) ?? [])]
  for (const id of queue) {
    if (id === cardId || seen.has(id)) continue
    seen.add(id)
    for (const next of children.get(id) ?? []) queue.push(next)
  }
  return seen.size
}

export function cardWorkloadInfo(cards, children, types, cardId) {
  const card = cards.get(cardId)
  const type = normalizeCardType(types.get(cardId))
  const plan = card?.plan
  if (type === 'bet') {
    let sum = 0
    for (const childId of children.get(cardId) ?? []) {
      sum += cards.get(childId)?.plan?.workload_minutes ?? 0
    }
    const appetite = plan?.appetite_minutes ?? plan?.workload_minutes
    return { kind: 'rollup', sum, appetite, over: appetite !== undefined && sum > appetite }
  }
  if (type === 'outcome') {
    let sum = 0
    for (const childId of children.get(cardId) ?? []) {
      if (normalizeCardType(types.get(childId)) === 'bet') {
        for (const sliceId of children.get(childId) ?? []) {
          sum += cards.get(sliceId)?.plan?.workload_minutes ?? 0
        }
      } else {
        sum += cards.get(childId)?.plan?.workload_minutes ?? 0
      }
    }
    const appetite = plan?.appetite_minutes ?? plan?.workload_minutes
    return { kind: 'rollup', sum, appetite, over: appetite !== undefined && sum > appetite }
  }
  return { kind: 'leaf', workload: plan?.workload_minutes }
}

function dependencyCycle(pairs, blocker, blocked) {
  const parent = new Map([[blocked, null]])
  const queue = [blocked]
  for (const id of queue) {
    if (id === blocker) {
      const path = [id]
      for (let at = parent.get(id); at !== null; at = parent.get(at)) path.unshift(at)
      return [...path, blocked]
    }
    for (const pair of pairs) {
      if (pair.blocker === id && !parent.has(pair.blocked)) {
        parent.set(pair.blocked, id)
        queue.push(pair.blocked)
      }
    }
  }
  return undefined
}

function validateDependencies(dependencies, cards, invalid) {
  if (!Array.isArray(dependencies)) invalid('invalid-dependencies')
  const seen = new Set()
  const accepted = []
  for (const pair of dependencies) {
    if (!pair || typeof pair.blocker !== 'string' || typeof pair.blocked !== 'string') invalid('invalid-dependencies')
    for (const id of [pair.blocker, pair.blocked]) {
      if (id === star || !cards.has(id)) invalid('dependency-unknown-card', { card: id })
    }
    if (pair.blocker === pair.blocked) invalid('dependency-self')
    const key = JSON.stringify([pair.blocker, pair.blocked])
    if (seen.has(key)) invalid('dependency-duplicate')
    if (dependencyCycle(accepted, pair.blocker, pair.blocked)) invalid('dependency-cycle')
    seen.add(key)
    accepted.push(pair)
  }
}

const dependencyError = (code, status, messageCode, params) =>
  new ProductMapError(code, t(`error.${messageCode}`, params), status, { messageCode, params })

export function addDependency(model, blocker, blocked) {
  const known = (id) => id !== star && model.cards.some(card => card.id === id)
  for (const id of [blocker, blocked]) {
    if (!known(id)) throw dependencyError('unknown-card', 404, 'dependency-unknown-card', { card: id })
  }
  if (blocker === blocked) throw dependencyError('invalid-dependency', 422, 'dependency-self')
  const pairs = model.dependencies ?? []
  if (pairs.some(pair => pair.blocker === blocker && pair.blocked === blocked)) {
    throw dependencyError('invalid-dependency', 409, 'dependency-duplicate')
  }
  const loop = dependencyCycle(pairs, blocker, blocked)
  if (loop) {
    const text = (id) => model.cards.find(card => card.id === id).text
    throw dependencyError('cycle', 409, 'dependency-cycle-path', { cards: loop.map(id => `${text(id)} (${id})`).join(' -> ') })
  }
  model.dependencies = [...pairs, { blocker, blocked }]
}

export function removeDependency(model, blocker, blocked) {
  const pairs = model.dependencies ?? []
  if (!pairs.some(pair => pair.blocker === blocker && pair.blocked === blocked)) {
    throw dependencyError('unknown-card', 404, 'dependency-missing', { blocker, blocked })
  }
  model.dependencies = pairs.filter(pair => !(pair.blocker === blocker && pair.blocked === blocked))
}

export function validateProductMap(model, { allowBroken = false } = {}) {
  const invalid = (messageCode, params) => {
    throw new ProductMapError('invalid-map', t(`error.${messageCode}`, params), 422, { messageCode, params })
  }
  if (!validText(model?.title) || !Array.isArray(model.cards) || !Array.isArray(model.placements)) {
    invalid('invalid-map-structure')
  }
  const hasVersion = Object.hasOwn(model, 'schema_version')
  if (hasVersion && model.schema_version !== 1 && model.schema_version !== schemaVersion) {
    invalid('unsupported-version')
  }
  const versioned = hasVersion && (model.schema_version === 1 || model.schema_version === schemaVersion)
  if (model.schema_version === schemaVersion && model.cycle_settings !== undefined) {
    invalid('invalid-map')
  }
  if (model.schema !== undefined && (!model.schema || typeof model.schema !== 'object' || Array.isArray(model.schema))) {
    invalid('invalid-schema')
  }
  const batchSettings = model.batch_settings ?? model.cycle_settings
  if (batchSettings !== undefined) {
    if (!versioned) invalid('batch-settings-version')
    validateBatchSettings(batchSettings)
  }
  requireCapacity(model.cards.length + 1)
  const children = new Map([[star, new Set()]])
  for (const card of model.cards) {
    if (!validId(card?.id) || !validText(card.text) || !states.has(card.state) || children.has(card.id) ||
        !Number.isSafeInteger(revisionOf(card)) || revisionOf(card) < 0) {
      invalid('invalid-card')
    }
    if (model.schema_version === schemaVersion) {
      if (typeof card.type === 'string' && Object.hasOwn(LEGACY_TYPE_MAP, card.type)) invalid('invalid-map')
      if (card.plan && Object.hasOwn(card.plan, 'cycle')) invalid('invalid-map')
    }
    if (card.plan !== undefined && !versioned) {
      invalid('plan-version')
    }
    children.set(card.id, new Set())
  }
  const seenEdges = new Map([[star, new Set()], ...model.cards.map(card => [card.id, new Set()])])
  for (const edge of model.placements) {
    const targets = seenEdges.get(edge?.board)
    if (!targets || edge.card === star || !children.has(edge.card) || targets.has(edge.card)) {
      invalid('invalid-edge')
    }
    if (edge.rank !== undefined && (!Number.isSafeInteger(edge.rank) || edge.rank < 1)) {
      invalid('invalid-rank')
    }
    targets.add(edge.card)
  }
  for (const [board, list] of sortedBoardEdges(model.placements)) {
    const targets = children.get(board)
    for (const { edge } of list) targets.add(edge.card)
  }

  if (model.dependencies !== undefined) validateDependencies(model.dependencies, children, invalid)
  validateGoals(model)

  const visiting = new Set()
  const visited = new Set()
  function visit(id) {
    if (visiting.has(id)) invalid('cycle-edge')
    if (visited.has(id)) return
    visiting.add(id)
    for (const next of children.get(id)) visit(next)
    visiting.delete(id)
    visited.add(id)
  }
  visit(star)
  const unreachable = model.cards.filter(({ id }) => !visited.has(id))
  for (const { id } of unreachable) visit(id)
  const types = hierarchy(model, children)
  const bets = new Map()
  for (const card of model.cards) {
    if (card.plan !== undefined) validatePlan(card.plan, types.get(card.id))
    if (types.get(card.id) === 'bet') bets.set(card.id, card)
    if (card.milestones !== undefined) {
      if (!bets.has(card.id) || !Array.isArray(card.milestones)) invalid('milestone-bet-only')
      const ids = new Set()
      for (const milestone of card.milestones) {
        if (!validId(milestone?.id) || ids.has(milestone.id) || !validText(milestone.name) ||
            (milestone.target_day !== undefined && !validDay(milestone.target_day))) invalid('milestone-invalid')
        ids.add(milestone.id)
      }
    }
  }
  const warnings = new Map()
  const warn = (card, info) => {
    if (!warnings.has(card.id)) warnings.set(card.id, info)
    if (!allowBroken) throw new ProductMapError('invalid-map', formatWarningInfo(info), 422)
  }
  for (const card of model.cards) {
    if (types.get(card.id) !== 'slice') {
      if (card.milestone_id !== undefined) invalid('milestone-slice-only')
      continue
    }
    const owners = [...bets.values()].filter(bet => children.get(bet.id).has(card.id))
    if (owners.length !== 1) {
      const info = { code: 'slice-owner-count', slice: card.text, owners: owners.map(owner => owner.text) }
      warn(card, info)
      for (const owner of owners) if (!warnings.has(owner.id)) warnings.set(owner.id, info)
    }
    if (card.milestone_id !== undefined && !owners.some(owner => owner.milestones?.some(milestone => milestone.id === card.milestone_id))) {
      warn(card, { code: 'slice-milestone-mismatch', slice: card.text, owners: owners.map(owner => owner.text) })
    }
  }
  return { children, unreachable, warnings }
}

export function hierarchy(model, children = validateProductMap(model, { allowBroken: true }).children) {
  const cards = new Map(model.cards.map(card => [card.id, card]))
  const depths = new Map([[star, 0]])
  const queue = [star]
  for (const parent of queue) {
    for (const id of children.get(parent)) {
      if (depths.has(id)) continue
      depths.set(id, depths.get(parent) + 1)
      queue.push(id)
    }
  }
  return new Map([...cards].map(([id]) => [id,
    depths.has(id) ? ['outcome', 'bet', 'slice'][depths.get(id) - 1] ?? 'sub-slice' : undefined,
  ]))
}

function migrateCardToV2(card, nextType) {
  const hasLegacyCycle = Boolean(card.plan && Object.hasOwn(card.plan, 'cycle'))
  if (card.type === nextType && !hasLegacyCycle) return card
  const { type: _oldType, ...rest } = card
  let nextPlan = card.plan
  if (hasLegacyCycle) {
    const { cycle, ...planRest } = card.plan
    nextPlan = planRest.batch !== undefined ? planRest : { ...planRest, batch: cycle }
  }
  return {
    ...rest,
    ...(nextPlan !== undefined ? { plan: nextPlan } : {}),
    ...(nextType ? { type: nextType } : {}),
  }
}

export function withHierarchy(source) {
  const ids = new Set(Array.isArray(source.cards) ? source.cards.map(card => card?.id) : [])
  const wellFormed = (pair) => pair && typeof pair.blocker === 'string' && typeof pair.blocked === 'string'
  const model = Array.isArray(source.dependencies) && Array.isArray(source.cards)
    ? { ...source, dependencies: source.dependencies.filter(pair => !wellFormed(pair) || (ids.has(pair.blocker) && ids.has(pair.blocked))) }
    : source
  const types = hierarchy(model)
  const { cycle_settings, ...restModel } = model
  const copy = {
    ...restModel,
    ...(restModel.batch_settings === undefined && cycle_settings !== undefined ? { batch_settings: cycle_settings } : {}),
    cards: model.cards.map(card => migrateCardToV2(card, types.get(card.id))),
    placements: [...model.placements],
  }
  normalizeRanks(copy)
  return copy
}

export function importBoard(input) {
  const outcomeIds = new Map(input.outcomes.map(({ id }) => [id, outcomeId(id)]))
  const cards = [
    ...input.outcomes.map(({ id, title, result, mark, position }) => ({
      id: outcomeIds.get(id), text: title, state: null, source: { id, result, mark, position },
    })),
    ...input.slices.map(({ id, title, status, cls, owner }) => ({
      id: `slice-${id}`, text: title, state: null, source: { id, status, cls, owner },
    })),
  ]
  const model = {
    title: input.star,
    cards,
    placements: [
      ...input.outcomes.map(({ id }) => ({ board: star, card: outcomeIds.get(id) })),
      ...input.slices.flatMap(({ id, serves }) =>
        serves.map((parent) => ({ board: outcomeIds.get(parent), card: `slice-${id}` }))),
    ],
  }
  const { children } = validateProductMap(model)
  for (const { id, slices } of input.outcomes) {
    const linked = children.get(outcomeIds.get(id))
    if (slices.length !== linked.size || new Set(slices).size !== linked.size ||
        slices.some((slice) => !linked.has(`slice-${slice}`))) {
      throw new ProductMapError('invalid-map', t('error.import-mismatch'), 422, { messageCode: 'import-mismatch' })
    }
  }
  return model
}

export function reorderPlacements(model, board, orderedCards) {
  if (board !== star && !model.cards.some(card => card.id === board)) {
    throw new ProductMapError('missing-board', t('error.missing-board'))
  }
  const slots = []
  for (let index = 0; index < model.placements.length; index++) {
    if (model.placements[index].board === board) slots.push(index)
  }
  const existingCards = slots.map(index => model.placements[index].card)
  if (!Array.isArray(orderedCards) || orderedCards.length !== existingCards.length ||
      new Set(orderedCards).size !== existingCards.length ||
      orderedCards.some(card => !existingCards.includes(card))) {
    throw new ProductMapError('conflict', t('error.conflict-list'), 409, { messageCode: 'conflict-list' })
  }
  for (let index = 0; index < slots.length; index++) {
    model.placements[slots[index]] = { board, card: orderedCards[index], rank: index + 1 }
  }
  return model
}

export function setBetParent(model, betId, outcomeIdArg, linked) {
  const types = hierarchy(model)
  if (!model.cards.some(card => card.id === betId) || types.get(betId) !== 'bet') {
    throw new ProductMapError('invalid-parents', t('error.invalid-parents-bet'), 422, { messageCode: 'invalid-parents-bet' })
  }
  if (!model.cards.some(card => card.id === outcomeIdArg) || types.get(outcomeIdArg) !== 'outcome') {
    throw new ProductMapError('invalid-parents', t('error.invalid-parents-outcome'), 422, { messageCode: 'invalid-parents-outcome' })
  }
  const index = model.placements.findIndex(edge => edge.board === outcomeIdArg && edge.card === betId)
  if (linked) {
    if (index !== -1) return { changed: false }
    const siblingCount = model.placements.filter(edge => edge.board === outcomeIdArg).length
    model.placements.push({ board: outcomeIdArg, card: betId, rank: siblingCount + 1 })
  } else {
    if (index === -1) return { changed: false }
    const remaining = model.placements.filter((edge, i) => i !== index && edge.card === betId)
    if (!remaining.some(edge => types.get(edge.board) === 'outcome')) {
      throw new ProductMapError('invalid-parents', t('error.invalid-parents-min'), 422, { messageCode: 'invalid-parents-min' })
    }
    model.placements.splice(index, 1)
    normalizeRanks(model)
  }
  model.schema_version = schemaVersion
  validateProductMap(model)
  return { changed: true }
}

export const setProjectParent = setBetParent

function layoutMilestoneSlots(boardCard, ordered, cards, types, space) {
  const milestones = boardCard?.milestones ?? []
  const validIds = new Set(milestones.map(item => item.id))
  const groups = [...milestones, { id: '' }]
  const slices = ordered.filter(id => types.get(id) === 'slice')
  const nonSlices = ordered.filter(id => types.get(id) !== 'slice')
  const positions = new Map()
  let cursorY = 0
  for (const group of groups) {
    const members = slices.filter(id => {
      const ms = cards.get(id)?.milestone_id
      const normalized = ms && validIds.has(ms) ? ms : ''
      return normalized === group.id
    })
    const rows = Math.max(1, Math.ceil(members.length / FRAME_COLS))
    const h = FRAME_PAD_TOP + rows * space.height + Math.max(0, rows - 1) * space.frameGap + FRAME_PAD_BOTTOM
    members.forEach((id, slot) => {
      positions.set(id, {
        x: FRAME_PAD_X + (slot % FRAME_COLS) * (space.width + 24),
        y: cursorY + FRAME_PAD_TOP + Math.floor(slot / FRAME_COLS) * (space.height + space.frameGap),
      })
    })
    cursorY += h + FRAME_GAP_Y
  }
  nonSlices.forEach((id, slot) => {
    positions.set(id, { x: FRAME_PAD_X, y: cursorY + slot * space.stride })
  })
  return positions
}

export function project(model, existing, onlyCard) {
  const { children, unreachable, warnings } = validateProductMap(model, { allowBroken: true })
  const cards = new Map(model.cards.map((card) => [card.id, card]))
  const types = hierarchy(model, children)
  const boards = [{ id: star, text: model.title }, ...model.cards]
  const batchSettings = model.batch_settings ?? model.cycle_settings
  // The view an agent asked for lives only in the room, so every re-projection of the document record carries it.
  const blueprintView = existing.get(TLDOCUMENT_ID)?.meta?.blueprintView
  const docRecord = DocumentRecordType.create({
    id: TLDOCUMENT_ID,
    name: model.title,
    meta: { productMap: { ...(batchSettings ? { batch_settings: batchSettings } : {}), dependencies: model.dependencies ?? [] }, ...(blueprintView ? { blueprintView } : {}) },
  })
  const put = onlyCard ? [] : [docRecord]

  function addNote(indexKey, card, board, x, y, placement, rank) {
    if (onlyCard && onlyCard !== card.id) return
    const key = placement ? shapeId(placement) : orphanShapeId(card.id)
    const targetPage = pageId(board)
    const fresh = note({
      id: key, text: card.text, parentId: targetPage, index: indexKey,
      x, y, size: 's', color: 'grey',
    })
    const cardPlan = card.plan
      ? (Object.hasOwn(card.plan, 'cycle')
          ? (() => { const { cycle, ...rest } = card.plan; return { ...rest, batch: rest.batch ?? cycle } })()
          : card.plan)
      : undefined
    put.push({
      ...fresh,
      x,
      y,
      rotation: 0,
      index: indexKey,
      meta: { productMap: {
        card: card.id, board, renderedText: card.text, revision: revisionOf(card), seen: seenOf(card), state: card.state,
        ...(cardPlan ? { plan: cardPlan } : {}),
        ...(warnings.has(card.id) ? { warning: warnings.get(card.id) } : {}),
        ...(types.get(card.id) ? { cardType: types.get(card.id) } : {}),
        ...(card.milestones ? { milestones: card.milestones } : {}),
        ...(card.milestone_id ? { milestone: card.milestone_id } : {}),
        ...(rank !== undefined ? { rank } : {}),
        ...(placement ? { placement } : { unreachable: true }),
      } },
    })
  }

  for (const [index, { id, text }] of boards.entries()) {
    if (!onlyCard || onlyCard === id) put.push(page({ id: pageId(id), name: text, index: pageIndex(index, 'a1') }))
    const ordered = [...children.get(id)]
    const keys = indexes(ordered.length + 1)
    const boardCard = cards.get(id)
    const space = cardSpace(id, types.get(id))
    const isMilestoneBoard = types.get(id) === 'bet' && Boolean(boardCard?.milestones?.length)
    const milestonePositions = isMilestoneBoard ? layoutMilestoneSlots(boardCard, ordered, cards, types, space) : null
    for (const [slot, cardId] of ordered.entries()) {
      const rank = slot + 1
      const pos = milestonePositions?.get(cardId) ?? { x: MINDMAP_CARD_X, y: slot * space.stride }
      addNote(keys[slot], cards.get(cardId), id, pos.x, pos.y, placementId(id, cardId), rank)
    }
  }
  if (unreachable.length) {
    const { stride, height } = cardSpace(star)
    const goals = children.get(star).size
    const y = goals ? (goals - 1) * stride + height + 45 : 0
    if (!onlyCard) {
      put.push({
        ...label({
          id: 'shape:product-unreachable', text: '',
          parentId: pageId(star), x: MINDMAP_CARD_X, y, w: 300, h: 48, align: 'start', color: 'black',
        }),
        meta: { productMap: { unreachableHeading: true } },
      })
    }
    const keys = indexes(unreachable.length + 1)
    for (const [index, card] of unreachable.entries()) {
      addNote(keys[index], card, star, MINDMAP_CARD_X, y + 60 + index * stride)
    }
  }
  return put
}

export function noteText(shape) {
  return shape.props.richText.content
    .map(({ content }) => (content ?? []).map(({ text }) => text ?? '').join(''))
    .join('\n')
}

function mergePlan(existingPlan, patchPlan, cardType) {
  const normalizedType = normalizeCardType(cardType)
  if (patchPlan === undefined) return existingPlan
  const base = existingPlan
    ? (Object.hasOwn(existingPlan, 'cycle')
        ? (() => { const { cycle, ...rest } = existingPlan; return { ...rest, batch: rest.batch ?? cycle } })()
        : { ...existingPlan })
    : {}
  if (patchPlan === null) {
    if (normalizedType === 'slice' || normalizedType === 'sub-slice') {
      const kept = {}
      if (base.start !== undefined) kept.start = base.start
      if (base.end !== undefined) kept.end = base.end
      return Object.keys(kept).length ? kept : undefined
    }
    return undefined
  }
  const next = base
  if (normalizedType === 'bet') {
    if (Object.hasOwn(patchPlan, 'appetite_minutes')) {
      delete next.workload_minutes
      if (patchPlan.appetite_minutes === null || patchPlan.appetite_minutes === undefined) delete next.appetite_minutes
      else next.appetite_minutes = patchPlan.appetite_minutes
    }
    if (Object.hasOwn(patchPlan, 'start') || Object.hasOwn(patchPlan, 'target_day')) {
      delete next.end
      if (patchPlan.start === null && patchPlan.target_day === null) {
        delete next.start
        delete next.target_day
      } else {
        if (Object.hasOwn(patchPlan, 'start')) {
          if (patchPlan.start === null || patchPlan.start === undefined) delete next.start
          else next.start = patchPlan.start
        }
        if (Object.hasOwn(patchPlan, 'target_day')) {
          if (patchPlan.target_day === null || patchPlan.target_day === undefined) delete next.target_day
          else next.target_day = patchPlan.target_day
        }
      }
    }
  } else if (normalizedType === 'outcome') {
    if (Object.hasOwn(patchPlan, 'appetite_minutes')) {
      delete next.workload_minutes
      if (patchPlan.appetite_minutes === null || patchPlan.appetite_minutes === undefined) delete next.appetite_minutes
      else next.appetite_minutes = patchPlan.appetite_minutes
    }
    if (Object.hasOwn(patchPlan, 'target_day')) {
      if (patchPlan.target_day === null || patchPlan.target_day === undefined || patchPlan.target_day === '') delete next.target_day
      else next.target_day = patchPlan.target_day
    }
  } else {
    // Slice / Sub-slice: edit only workload_minutes and batch; preserve legacy start and end untouched.
    if (Object.hasOwn(patchPlan, 'workload_minutes')) {
      if (patchPlan.workload_minutes === null || patchPlan.workload_minutes === undefined) delete next.workload_minutes
      else next.workload_minutes = patchPlan.workload_minutes
    }
    const hasBatch = Object.hasOwn(patchPlan, 'batch')
    const hasCycle = Object.hasOwn(patchPlan, 'cycle')
    if (hasBatch || hasCycle) {
      const nextBatch = hasBatch ? patchPlan.batch : patchPlan.cycle
      delete next.cycle
      if (nextBatch === null || nextBatch === undefined || !String(nextBatch).trim()) delete next.batch
      else next.batch = String(nextBatch).trim()
    }
  }
  return Object.keys(next).length ? next : undefined
}

export function cardStatus(cards, children, id, seen = new Set()) {
  if (seen.has(id)) return 'not-started'
  const next = new Set(seen).add(id)
  const childIds = [...(children.get(id) ?? [])]
  if (childIds.length) {
    const statuses = childIds.map(child => cardStatus(cards, children, child, next))
    if (statuses.every(status => status === 'done')) return 'done'
    if (statuses.includes('waiting')) return 'waiting'
    if (statuses.some(status => status !== 'not-started')) return 'in-progress'
    return 'not-started'
  }
  const state = cards.get(id)?.state
  if (state === 'done' || state === 'evidence-observed' || state === 'person-observed') return 'done'
  if (state === 'waiting' || state === 'agent-observed') return 'waiting'
  return state === 'in-progress' ? 'in-progress' : 'not-started'
}

export function readEdit(model, records, input) {
  const { id, card: cardId, board, text, baseText, revision, form, plan, milestones, milestone_id, state } = input ?? {}
  if (!validText(text) || typeof baseText !== 'string' || !Number.isSafeInteger(revision)) {
    throw new ProductMapError('invalid-text', t('error.invalid-text'), 422)
  }
  const card = model.cards.find(({ id }) => id === cardId)
  const shape = records.get(id)
  const meta = shape?.meta.productMap
  const placement = placementId(board, cardId)
  if (!card || id !== shapeId(placement) || shape?.type !== 'note' || shape.parentId !== pageId(board) ||
      meta?.card !== cardId || meta.board !== board || meta.placement !== placement ||
      !model.placements.some((edge) => edge.board === board && edge.card === cardId)) {
    throw new ProductMapError('missing-placement', t('error.missing-placement'))
  }
  const types = hierarchy(model, validateProductMap(model, { allowBroken: true }).children)
  const cardType = types.get(cardId)
  const proposed = form && plan !== undefined ? mergePlan(card.plan, plan, cardType) : card.plan
  if (form && plan !== undefined && proposed !== undefined) validatePlan(proposed, cardType)
  if (state !== undefined && (!['not-started', 'in-progress', 'waiting', 'done', 'agent-observed', 'evidence-observed', 'person-observed'].includes(state) || (validateProductMap(model, { allowBroken: true }).children.get(cardId)?.size ?? 0) > 0)) throw new ProductMapError('invalid-state', 'Invalid status', 422)
  const stateChanged = state !== undefined && state !== card.state
  const planChanged = !samePlan(card.plan, proposed)
  const milestonesChanged = milestones !== undefined && JSON.stringify(milestones) !== JSON.stringify(card.milestones)
  const assignmentChanged = milestone_id !== undefined && (milestone_id ?? undefined) !== card.milestone_id
  const hierarchyChanged = milestonesChanged || assignmentChanged
  const pending = revisionOf(card) === revision + 1 && card.text === text && !planChanged && !hierarchyChanged && !stateChanged && (form || text !== baseText || milestones !== undefined || milestone_id !== undefined)
  if (pending) return { card, changed: false }
  if (card.text !== baseText || revisionOf(card) !== revision || meta.renderedText !== baseText || meta.revision !== revision) {
    throw new ProductMapError('conflict', t('error.conflict'))
  }
  if (noteText(shape) !== (form ? baseText : text)) {
    throw new ProductMapError('waiting-for-sync', t('error.waiting-for-sync'))
  }
  const opposed = [...records.values()].some((other) => {
    const otherMeta = projectedNoteMeta(other)
    return other.id !== id && otherMeta?.placement && otherMeta.card === cardId && noteText(other) !== baseText
  })
  if (opposed) throw new ProductMapError('conflict', t('error.conflict-draft'), 409, { messageCode: 'conflict-draft' })
  const changed = text !== card.text || planChanged || hierarchyChanged || stateChanged
  if (changed) {
    card.text = text
    if (stateChanged) card.state = state
    if (proposed) card.plan = proposed
    else delete card.plan
    if (milestonesChanged) card.milestones = milestones
    if (assignmentChanged) {
      if (milestone_id === null) delete card.milestone_id
      else card.milestone_id = milestone_id
    }
    card.revision = revision + 1
  }
  return { card, changed }
}
