import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { TLSocketRoom } from '@tldraw/sync-core'
import { TLDOCUMENT_ID } from '@tldraw/tlschema'
import { patchRoom, prepareDoc } from './host/core'
import type { NodeHost } from './host/node'
import {
 addDependency, hierarchy, removeDependency, noteText, pageId, placementId, ProductMapError, project, readEdit,
 reorderPlacements, requireCapacity, revisionOf, room, schemaVersion, seenOf,
 setBetParent, shapeId, star, validateBatchSettings, validateProductMap,
} from '../lib/product-map.mjs'
import { applyChange, heldBy, today } from '../lib/goals.mjs'
import { bringBack, takeAway } from '../lib/take-away.mjs'
import { clearOut, drawnOn, managed, putBack, requireUndrawn } from './taken-card'
import { workedOn } from '../cli/blueprint.mjs'
import { ask, askedAgents, openAnswers, questionsOf, whoAnswers } from './asking'
import { readRecord } from '../lib/timeline.mjs'
import { t } from '../lib/product-map-labels.mjs'
import { MAP_HEADER, mapName, readProductMap, recordRoomDir, withMapLock, writeProductMap } from '../lib/product-map-file.mjs'

type Card = { id: string; text: string; revision?: number; type?: string }
type CanvasRoom = TLSocketRoom<any, any>
type RequestFields = {
 id?: string; card?: string; board?: string; text?: string; revision?: number; seen?: string;
 ordered?: string[]; linked?: boolean; milestone_id?: string | null;
 blocker?: string; blocked?: string;
 change?: any; by?: string; back?: string;
 length_days?: number; working_days_per_week?: number; daily_minutes?: number;
}
const allRecords = (canvas: CanvasRoom) => new Map(canvas.getCurrentSnapshot().documents.map(
 ({ state }): [string, typeof state] => [state.id, state],
))

async function createCard(file: string, canvas: CanvasRoom, { id, board, text }: RequestFields) {
 if (typeof id !== 'string' || !/^card-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ||
     typeof board !== 'string' || typeof text !== 'string' || !text.trim()) {
  throw new ProductMapError('invalid-create', t('error.invalid-create'), 422)
 }
 const card = { id, text: text.trim(), state: null }
 await patchRoom(canvas, () => {
  const model = readProductMap(file)
  const records = allRecords(canvas)
  if ((board !== star && !model.cards.some(card => card.id === board)) || records.get(pageId(board))?.typeName !== 'page') {
   throw new ProductMapError('missing-board', t('error.missing-board'))
  }
  if (model.cards.some(card => card.id === id)) {
   if (!model.placements.some(edge => edge.board === board && edge.card === id)) {
    throw new ProductMapError('conflict', t('error.conflict-id'), 409, { messageCode: 'conflict-id' })
   }
   const missing = project(model, records, id).filter(record => !records.has(record.id))
   return prepareDoc('PATCH', { put: missing })
  }
  requireUndrawn(records, [id])

  const pages = new Set([pageId(star), ...model.cards.map(card => pageId(card.id)), pageId(id)])
  for (const record of records.values()) {
   if (record.typeName === 'page') pages.add(record.id)
  }
  requireCapacity(pages.size)
  model.cards.push(card)
  const rank = model.placements.filter((edge: { board: string }) => edge.board === board).length + 1
  model.placements.push({ board, card: id, rank })
  model.schema_version = schemaVersion
  const patch = prepareDoc('PATCH', { put: project(model, records, id) })
  writeProductMap(file, model)
  return patch
 })
 return { card: id, seen: seenOf(card) }
}

export function registerProductMap(app: FastifyInstance, host: NodeHost) {
 const configured = process.env.PRODUCT_MAP_FILE
 if (!configured) return
 if (process.env.JOURNEY_PRIVATE_DIR || process.env.JOURNEY_HUMAN_CONFIG) {
  throw new Error('Blueprint is available only in the local development canvas.')
 }
 // Settled once: a link pointed elsewhere while this runs changes nothing until it is started again.
 const file = existsSync(configured) ? realpathSync(configured) : resolve(configured)
 let queue: Promise<unknown> = Promise.resolve()
 const recorded = new Set<string>()
 // The last card a person took away on a page, until that person adds or takes away another or closes the page. It is out of the file already.
 let last: { key: string; card: ReturnType<typeof takeAway>; ties: ReturnType<typeof clearOut>['ties'] } | undefined

 // What each open page last said that he has open and selected there. It is never written anywhere.
 const looks = new Map<string, { tab: string; at: number; touched: number }>()
 // When each page last connected, and who waits for the pages to say it anew.
 const joined = new Map<string, number>(), asking = new Map<string, { left: Set<string>; done: () => void }>()
 // The one picture that is being made now, and the page that was asked for it.
 let asked: { key: string; tab: string; done: (made: { png: unknown; look?: unknown }) => void } | undefined
 const ASKING = ['asks', 'ask', 'questions', 'asked-agents', 'opened']
 const LOOK_LIMIT = 256 * 1024, ANSWER_MS = 2000
 // A page of another address that points its name at this computer reaches this service too, under that name.
 const here = (request: FastifyRequest) => [`127.0.0.1:${request.socket.localPort}`, `localhost:${request.socket.localPort}`, new URL(host.origin).host].includes(request.headers.host ?? '')

 // What a page said before its connection was replaced no longer stands, also when it comes in late; it says it anew.
 app.addHook('onRequest', async request => {
  const { pathname, searchParams } = new URL(request.url, host.origin)
  if (!pathname.startsWith('/connect/')) return
  const tab = searchParams.get('sessionId') ?? ''
  looks.delete(tab)
  joined.set(tab, Date.now())
  if (asked?.tab === tab) asked.done({ png: null })
 })

 // Checked on the request that writes: the address may have gone to another map's canvas since the command asked whose it is.
 app.addHook('onRequest', async (request, response) => {
  const meant = request.headers[MAP_HEADER]
  if (meant === undefined || meant === mapName(file) || request.url.endsWith('/product-map-api/identity')) return
  return response.code(409).send({ code: 'other-map', messageCode: 'unavailable', error: `This canvas serves ${file}, another map than the one the command names.` })
 })

 const act = async (request: FastifyRequest<{ Params: { action?: string } }>, response: FastifyReply) => {
  const origin = request.headers.origin
  if (origin && origin !== host.origin) {
   return response.code(403).send({ code: 'origin-forbidden', messageCode: 'origin-forbidden', error: t('error.origin-forbidden') })
  }
  const action = request.params.action ?? 'look'
  if (!['identity', 'load', 'save', 'publish', 'discard', 'create', 'reorder', 'project-parent', 'batch-settings', 'cycle-settings', 'depend', 'undepend', 'record', 'goals', 'take-away', 'bring-back', 'forget', 'look', 'looks', 'picture', 'pictured', ...ASKING].includes(action)) {
   return response.code(404).send()
  }
  // Only a browser names this page as its origin; the command says so itself after a person typed yes in a terminal.
  const page = origin ? 'page' : undefined
  if (action === 'identity') return { file, page: host.origin }
  if (['look', 'looks', 'picture', 'pictured', ...ASKING].includes(action)) {
   const refused = () => response.code(403).send({ code: 'origin-forbidden', messageCode: 'origin-forbidden', error: t('error.origin-forbidden') })
   // Only the page itself says what is on it: these words go to an agent.
   if (!here(request) || (!page && !['looks', 'picture'].includes(action))) return refused()
   // The page names the map it has loaded: what it shows may be of another one than this service holds by now.
   if (ASKING.includes(action) && !request.headers[MAP_HEADER]) return response.code(409).send({ code: 'other-map', messageCode: 'unavailable', error: 'The page does not say which map it has loaded.' })
   if (action === 'asks') return whoAnswers(file)
   if (action === 'ask') return ask(file, JSON.parse(String(request.body)))
   if (action === 'questions') return questionsOf(file)
   const said = request.body ? JSON.parse(String(request.body)) : {}
   if (action === 'asked-agents') return askedAgents(file, said)
   if (action === 'opened') { await openAnswers(file, said); return {} }
   const canvas = await host.openRoom(room)
   const connected = () => new Set(canvas.getSessions().flatMap(({ sessionId, isConnected }) => isConnected ? [sessionId] : []))
   let open = connected()
   if (action === 'looks') {
    // Each page is asked now: what it last said by itself may be behind what he sees.
    const key = randomUUID(), left = new Set(open), since = new Map(joined)
    if (left.size) await new Promise<void>(done => { asking.set(key, { left, done }); setTimeout(done, ANSWER_MS).unref(); for (const tab of open) canvas.sendCustomMessage(tab, { look: key }) })
    asking.delete(key)
    // An answer stands for the connection that was asked, not for one that has taken its place.
    const told = [...open].filter(tab => !left.has(tab) && since.get(tab) === joined.get(tab))
    open = connected()
    return { open: open.size, looks: [...looks.values()].filter(({ tab }) => open.has(tab)).sort((a, b) => b.touched - a.touched).map(look => ({ ...look, fresh: told.includes(look.tab) })) }
   }
   if (action === 'picture') {
    if (asked) return { png: null, busy: true }
    if (!open.has(said.tab)) return { png: null }
    const key = randomUUID()
    try {
     return await new Promise(done => { asked = { key, tab: said.tab, done }; setTimeout(done, 15000, { png: null }).unref(); canvas.sendCustomMessage(said.tab, { picture: key }) })
    } finally { asked = undefined }
   }
   if (action === 'pictured') {
    if (asked?.key === said.picture && asked?.tab === said.look?.tab && Buffer.byteLength(JSON.stringify(said.look)) <= LOOK_LIMIT) asked!.done({ png: said.png, look: said.look })
   }
   else {
    const known = new Set(canvas.getSessions().map(({ sessionId }) => sessionId))
    for (const tab of looks.keys()) if (!known.has(tab)) looks.delete(tab)
    // One that is connecting now is not known yet.
    for (const [tab, since] of joined) if (!known.has(tab) && Date.now() - since > 60_000) joined.delete(tab)
    if (!(said.at >= (joined.get(said.tab) ?? Infinity))) return {}
    if (said.at >= (looks.get(said.tab)?.at ?? 0)) looks.set(said.tab, said)
    const waiting = asking.get(said.asked)
    if (waiting?.left.delete(said.tab) && !waiting.left.size) waiting.done()
   }
   return {}
  }
  // A read of the file alone: it takes neither a turn in the queue nor the lock, so an open timeline never delays a write.
  const run = action === 'goals' ? Promise.resolve().then(() => ({ ...readRecord(readProductMap(file)), map: file })) : queue.then(async () => withMapLock(file, async (file: string) => {
   if (!recorded.has(file)) {
    try { recordRoomDir(file, host.roomsDir); recorded.add(file) } catch (error) { console.error(`The room store ${host.roomsDir} was not recorded for ${file} (${(error as Error).message}); an offline add may miss its pages.`) }
   }
   const input: RequestFields = request.body ? JSON.parse(String(request.body)) : {}
   if (action === 'discard' && (typeof input.card !== 'string' || typeof input.id !== 'string')) {
    throw new ProductMapError('missing-placement', t('error.missing-placement'), 422)
   }
   if (action === 'create') {
    const made = await createCard(file, await host.openRoom(room), input ?? {})
    if (page) last = undefined
    return made
   }
   if (action === 'forget') {
    if (last?.key === input.back) last = undefined
    return {}
   }
   const model = readProductMap(file)
   const canvas = await host.openRoom(room)
   if (action === 'record') {
    const { change } = input
    const by = page ?? (input.by === 'terminal' ? 'terminal' : undefined)
    const day = today(), before = new Set(model.cards.map(({ id }: Card) => id))
    const result = applyChange(model, change, by, day)
    if (result.unchanged) return { ...result, kept: heldBy(model, change), day }
    model.schema_version = schemaVersion
    validateProductMap(model)
    await patchRoom(canvas, () => {
     const records = allRecords(canvas)
     const made = model.cards.flatMap(({ id }: Card) => before.has(id) ? [] : [id])
     requireUndrawn(records, made)
     const all = project(model, records)
     const wanted = new Set(all.map(({ id }: { id: string }) => id))
     const target = change.card ?? change.bet
     const board = result.moved ? pageId(change.bet) : undefined
     const put = all.flatMap((record: any) => {
      const held: any = records.get(record.id)
      const meta = record.meta?.productMap
      if (!held || made.some((id: string) => record.id === pageId(id))) return [record]
      // Words typed on a note and not saved yet stay on it when a trade only moves the note.
      if (board && (record.parentId === board || meta?.unreachable)) return [noteText(held) === held.meta?.productMap?.renderedText ? record : { ...record, props: { ...record.props, richText: held.props.richText } }]
      return target && meta?.card === target ? [{ ...held, meta: record.meta }] : []
     })
     if (result.moved) requireCapacity(new Set([...wanted, ...records.keys()].filter(id => id.startsWith('page:'))).size)
     const patch = prepareDoc('PATCH', { put, remove: result.moved ? [...records.keys()].filter(id => managed(id) && !wanted.has(id) && records.get(id)?.typeName === 'shape') : [] })
     writeProductMap(file, model, { by })
     return patch
    })
    // The command reads from this that its write was kept, and on which day of this canvas; the file may hold a later one by then.
    return { ...result, kept: heldBy(model, change), day }
   }
   if (action === 'take-away') {
    if (typeof input.card !== 'string') throw new ProductMapError('gone-already', t('error.gone-already'), 422)
    const card = takeAway(model, { card: input.card, seen: input.seen as string }, workedOn)
    let ties: ReturnType<typeof clearOut>['ties'] = []
    await patchRoom(canvas, () => {
     const cleared = clearOut(model, allRecords(canvas), card.board)
     ties = cleared.ties
     const patch = prepareDoc('PATCH', cleared)
     writeProductMap(file, model, { by: page })
     return patch
    })
    if (!page) return { card: card.card, board: card.board }
    last = { key: randomUUID(), card, ties }
    return { card: card.card, board: card.board, back: last.key }
   }
   if (action === 'bring-back') {
    if (!page || !last || last.key !== input.back) throw new ProductMapError('back-late', t('error.back-late'), 409)
    const { card, ties } = last
    bringBack(model, card)
    await patchRoom(canvas, () => {
     const records = allRecords(canvas)
     requireCapacity(new Set([pageId(star), ...model.cards.map((item: Card) => pageId(item.id)), ...[...records.values()].filter(({ typeName }) => typeName === 'page').map(({ id }) => id)]).size)
     const patch = prepareDoc('PATCH', { put: putBack(model, records, card, ties) })
     writeProductMap(file, model, { by: page })
     return patch
    })
    last = undefined
    return { card: card.card, board: card.board }
   }
   if (action === 'batch-settings' || action === 'cycle-settings') {
    const batchSettings = {
     length_days: input.length_days as number,
     working_days_per_week: input.working_days_per_week as number,
     daily_minutes: input.daily_minutes as number,
    }
    validateBatchSettings(batchSettings)
    model.batch_settings = batchSettings
    delete model.cycle_settings
    model.schema_version = schemaVersion
    validateProductMap(model)
    await patchRoom(canvas, () => {
     const records = allRecords(canvas)
     const docPut = project(model, records).filter((record: { id: string }) => record.id === TLDOCUMENT_ID)
     writeProductMap(file, model)
     return prepareDoc('PATCH', { put: docPut })
    })
    return { batch_settings: batchSettings }
   }
   if (action === 'depend' || action === 'undepend') {
    const { blocker, blocked } = input
    if (typeof blocker !== 'string' || typeof blocked !== 'string') {
     throw new ProductMapError('invalid-dependency', t('error.invalid-dependencies'), 422, { messageCode: 'invalid-dependencies' })
    }
    if (action === 'depend') addDependency(model, blocker, blocked)
    else removeDependency(model, blocker, blocked)
    model.schema_version = schemaVersion
    await patchRoom(canvas, () => {
     const records = allRecords(canvas)
     const docPut = project(model, records).filter((record: { id: string }) => record.id === TLDOCUMENT_ID)
     writeProductMap(file, model)
     return prepareDoc('PATCH', { put: docPut })
    })
    return { dependencies: model.dependencies ?? [] }
   }
   if (action === 'project-parent') {
    const { card, board, linked } = input
    if (typeof card !== 'string' || typeof board !== 'string' || typeof linked !== 'boolean') {
     throw new ProductMapError('invalid-parents', t('error.invalid-parents'), 422)
    }
    await patchRoom(canvas, () => {
     const records = allRecords(canvas)
     const { changed } = setBetParent(model, card, board, linked)
     if (!changed) return prepareDoc('PATCH', {})
     const targetPage = pageId(board)
     const put = project(model, records).filter((record: { typeName?: string; parentId?: string; meta?: { productMap?: { card?: string } } }) =>
      record.meta?.productMap?.card === card || (record.typeName === 'shape' && record.parentId === targetPage))
     const removedShape = shapeId(placementId(board, card))
     const remove = !linked && records.has(removedShape) ? [removedShape] : []
     writeProductMap(file, model, { by: page })
     return prepareDoc('PATCH', { put, remove })
    })
    return { card, board, linked }
   }
   if (action === 'reorder') {
    const { board, ordered } = input
    if (typeof board !== 'string' || !Array.isArray(ordered) || ordered.some(item => typeof item !== 'string')) {
     throw new ProductMapError('invalid-reorder', t('error.invalid-reorder'), 422)
    }
    await patchRoom(canvas, () => {
     const records = allRecords(canvas)
     reorderPlacements(model, board, ordered)
     model.schema_version = schemaVersion
     validateProductMap(model)
     const targetPage = pageId(board)
     const put = project(model, records).filter((record: { typeName?: string; parentId?: string }) =>
      record.typeName === 'shape' && record.parentId === targetPage)
     writeProductMap(file, model)
     return prepareDoc('PATCH', { put })
    })
    return { board }
   }
   if (action === 'save') {
    const { card, changed } = readEdit(model, allRecords(canvas), input)
    if (changed) model.schema_version = schemaVersion
    validateProductMap(model)
    const types = hierarchy(model)
    const isNoopAssignment = !changed && input.milestone_id !== undefined
    if (!isNoopAssignment && (changed || model.schema_version !== schemaVersion || model.cards.some((entry: Card) => entry.type !== types.get(entry.id)))) {
     writeProductMap(file, model, { by: page })
    }
    return { card: card.id, text: card.text, revision: revisionOf(card) }
   }

   const card = model.cards.find((item: Card) => item.id === input.card)
   if (action === 'publish' && (!card || revisionOf(card) !== input.revision || card.text !== input.text)) {
    throw new ProductMapError('conflict', t('error.conflict'))
   }

   await patchRoom(canvas, () => {
    const records = allRecords(canvas)
    const putAll = project(model, records)
    const put = action === 'load' ? putAll : putAll.filter((record: { id: string; parentId?: string; meta?: { productMap?: { card?: string; board?: string } } }) => {
     if (record.meta?.productMap?.card === input.card) return true
     const boardMatch = model.placements.some((edge: { board: string; card: string }) => edge.card === input.card && pageId(edge.board) === record.parentId)
     return boardMatch
    })
    const wanted = new Set(putAll.map(({ id }: { id: string }) => id))
    if (action === 'discard') {
     return prepareDoc('PATCH', { put: putAll.filter((record: { id: string }) => record.id === input.id && managed(record.id)) })
    }
    const remove: string[] = []
    if (action === 'load') {
     const cleared = clearOut(model, records)
     put.push(...cleared.loosened)
     remove.push(...cleared.remove)
     requireCapacity(putAll.filter((record: { typeName: string }) => record.typeName === 'page').length +
      [...records.values()].filter(record => record.typeName === 'page' && !wanted.has(record.id) && (!managed(record.id) || drawnOn(records, record.id))).length)
    }
    return prepareDoc('PATCH', { put, remove })
   })
   return { card: card?.id, text: card?.text, revision: card ? revisionOf(card) : undefined, ...(action === 'load' && { map: mapName(file) }) }
  }, { timeoutMs: 5000 }))
  if (action !== 'goals') queue = run.catch(() => {})
  try {
   return await run
  } catch (error) {
   if (error instanceof ProductMapError) {
    return response.code(error.status).send({
     code: error.code,
     messageCode: error.messageCode,
     params: error.params,
     to: error.to,
     error: error.message,
    })
   }
   if ((error as { code?: string }).code === 'MAP_LOCKED') return response.code(409).send({ code: 'map-locked', messageCode: 'unavailable', error: (error as Error).message })
   request.log.error(error)
   return response.code(503).send({ code: 'unavailable', messageCode: 'unavailable', error: t('error.unavailable') })
  }
 }
 // What a page says of itself is small: a larger one is refused before it is read in.
 app.post('/product-map-api/look', { bodyLimit: LOOK_LIMIT }, act)
 app.post('/product-map-api/:action', act)
}
