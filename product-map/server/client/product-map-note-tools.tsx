import { atom, computed, GeoShapeUtil, Group2d, NoteShapeUtil, Rectangle2d, react, type Editor, type SvgExportContext, type TLCreateShapePartial, type TLGeoShape, type TLShape, type TLShapeId, type TLNoteShape, type TLUiOverrides, type TldrawOptions } from 'tldraw'
import {
 cardStatus, cardWorkloadInfo, hierarchy,
 normalizeCardType, pageId, projectedNoteMeta, star, type BatchSettings, type CardPlan, type WorkloadInfo,
} from '../../lib/product-map.mjs'
import { cardTypeLabel, normalizeLocale, t, type LabelKey } from '../../lib/product-map-labels.mjs'
import { CardBox, CardFace, cardDoors } from './CardFace'
import { spaceOf } from './cards'
import { columnsOf } from './columns'
import { levelsOf } from './levels'
import { MapTypeIcon } from './ProductMapUI'
import { SharedParentsBadge } from './SharedParentsBadge'
import type { TreeModel } from './TechTreeView'
import { cardChips, type Chips } from '../../lib/tech-tree.mjs'
import { openBlockers } from '../../lib/blueprint-list.mjs'
import { mapSays, partsWords, type Says } from '../../lib/timeline.mjs'

const searchQueryByEditor = new WeakMap<Editor, ReturnType<typeof atom<string>>>()

export function productMapSearchQuery(editor: Editor) {
 let store = searchQueryByEditor.get(editor)
 if (!store) {
  store = atom<string>('product map search query', '')
  searchQueryByEditor.set(editor, store)
 }
 return store
}

export function readProjectedStoreGraph(editor: Editor) {
 const cards = new Map<string, { id: string; text: string; plan?: CardPlan; state?: string | null }>()
 const children = new Map<string, Set<string>>([[star, new Set()]])
 const types = new Map<string, string | undefined>()
 const ranks = new Map<string, number>()
 for (const record of editor.store.allRecords()) {
  if (record.typeName !== 'shape' || record.type !== 'note') continue
  const info = projectedNoteMeta(record)
  if (!info) continue
  if (!cards.has(info.card)) {
   cards.set(info.card, {
    id: info.card,
    text: info.renderedText,
    plan: info.plan,
    state: info.state ?? null,
   })
  }
  if (!children.has(info.card)) children.set(info.card, new Set())
  if (info.cardType) types.set(info.card, info.cardType)
  if (info.placement) {
   ranks.set(`${info.board}::${info.card}`, info.rank ?? Number.MAX_SAFE_INTEGER)
   const set = children.get(info.board) ?? new Set<string>()
   set.add(info.card)
   children.set(info.board, set)
  }
 }
 // Fall back to BFS types if any card lacks cardType
 if ([...cards.keys()].some(id => !types.has(id) && [...children.values()].some(s => s.has(id)))) {
  const derived = hierarchy({ cards: [...cards.values()], placements: [] }, children)
  for (const [id, t] of derived) if (t && !types.has(id)) types.set(id, t)
 }
 return { cards, children, types, ranks }
}

export function readBatchSettings(editor: Editor): BatchSettings | undefined {
 const meta = editor.getDocumentSettings().meta as { productMap?: { batch_settings?: BatchSettings; cycle_settings?: BatchSettings } } | undefined
 return meta?.productMap?.batch_settings ?? meta?.productMap?.cycle_settings
}

export const readCycleSettings = readBatchSettings

function readDependencies(editor: Editor): { blocker: string; blocked: string }[] {
 const meta = editor.getDocumentSettings().meta as { productMap?: { dependencies?: { blocker: string; blocked: string }[] } } | undefined
 return meta?.productMap?.dependencies ?? []
}

export type TreeData = { model: TreeModel; types: Record<string, string | undefined>; ranks: Record<string, number>; chips: Record<string, Chips>; blockers: Record<string, string[]> }

// One reactive read of the projected store for the 全圖 view and the card chips; it recomputes only when a record changes.
export function readTreeData(editor: Editor): TreeData {
 const graph = readProjectedStoreGraph(editor)
 const placements: TreeModel['placements'] = []
 const ranks: Record<string, number> = {}
 const types: Record<string, string | undefined> = {}
 const seen = new Set<string>()
 for (const record of editor.store.allRecords()) {
  if (record.typeName !== 'shape' || record.type !== 'note') continue
  const info = projectedNoteMeta(record)
  if (!info) continue
  if (info.cardType) types[info.card] = info.cardType
  if (!info.placement) continue
  const key = `${info.board}::${info.card}`
  if (seen.has(key)) continue
  seen.add(key)
  placements.push({ board: info.board, card: info.card, rank: info.rank })
  if (ranks[info.card] === undefined || (info.rank ?? Infinity) < ranks[info.card]) if (info.rank !== undefined) ranks[info.card] = info.rank
 }
 const model: TreeModel = {
  title: editor.getDocumentSettings().name || t('type.star'),
  cards: [...graph.cards.values()].map(card => ({ id: card.id, text: card.text, state: card.state ?? null })),
  placements,
  dependencies: readDependencies(editor),
 }
 const chips = cardChips(model) as Record<string, Chips>
 // Only what is recorded on the card itself, as the timeline says it.
 const nameOf = (id: string) => graph.cards.get(id)?.text ?? id
 const blockers = Object.fromEntries(model.cards.filter(({ id }) => chips[id]?.blocked).map(({ id }) => [id, openBlockers(model, chips, id).direct.map(nameOf)]))
 return { model, types, ranks, chips, blockers }
}

const treeDataByEditor = new WeakMap<Editor, { get: () => TreeData }>()
export function treeDataSignal(editor: Editor) {
 let signal = treeDataByEditor.get(editor)
 if (!signal) {
  const created = computed('product map tree data', () => readTreeData(editor)) as unknown as { get: () => TreeData }
  treeDataByEditor.set(editor, created)
  signal = created
 }
 return signal
}

// How every card stands, worked out once: the whiteboard, 全圖, the paths and the details all say this.
const saysByEditor = new WeakMap<Editor, { get: () => Record<string, Says> }>()
export function saysSignal(editor: Editor) {
 let signal = saysByEditor.get(editor)
 if (!signal) saysByEditor.set(editor, signal = computed('what the cards say', () => mapSays(treeDataSignal(editor).get(), columnsOf(editor).faces.get())))
 return signal
}

export function formatWorkloadDisplay(info: WorkloadInfo, cardType?: string, locale?: string | null) {
 if (info.kind === 'rollup') {
  if (info.appetite !== undefined) {
   const text = t(info.over ? 'workload.overCompact' : 'workload.compact', { sum: info.sum, appetite: info.appetite }, locale)
   const full = t(info.over ? 'workload.overFull' : 'workload.rollupFull', { sum: info.sum, appetite: info.appetite }, locale)
   return { text, full, over: info.over, hasValue: true }
  }
  if (info.sum > 0) {
   return {
    text: t('workload.sumNoAppetiteCompact', { sum: info.sum }, locale),
    full: t('workload.sumNoAppetiteFull', { sum: info.sum }, locale),
    over: false,
    hasValue: true,
   }
  }
  return {
   text: t('workload.noAppetite', undefined, locale),
   full: t('workload.noAppetiteFull', { type: cardType ? cardTypeLabel(cardType, locale) : t('type.cardFallback', undefined, locale) }, locale),
   over: false,
   hasValue: false,
  }
 }
 if (info.workload !== undefined) {
  return {
   text: t('workload.leafCompact', { minutes: info.workload }, locale),
   full: t('workload.leafFull', { minutes: info.workload }, locale),
   over: false,
   hasValue: true,
  }
 }
 return {
  text: t('workload.noWorkload', undefined, locale),
  full: t('workload.noWorkloadFull', undefined, locale),
  over: false,
  hasValue: false,
 }
}

export function cardMatchesSearchQuery(editor: Editor, cardId: string, rawQuery: string): boolean {
 const q = rawQuery.trim().toLowerCase()
 if (!q) return true
 const children = new Map<string, string[]>()
 const text = new Map<string, string>()
 for (const record of editor.store.allRecords()) {
  if (record.typeName !== 'shape' || record.type !== 'note') continue
  const info = projectedNoteMeta(record)
  if (!info) continue
  text.set(info.card, info.renderedText)
  if (info.placement) {
   const list = children.get(info.board) ?? []
   if (!list.includes(info.card)) list.push(info.card)
   children.set(info.board, list)
  }
 }
 const visit = (id: string, seen: Set<string>): boolean => {
  if ((text.get(id) ?? '').toLowerCase().includes(q)) return true
  if (seen.has(id)) return false
  const nextSeen = new Set(seen)
  nextSeen.add(id)
  return (children.get(id) ?? []).some(child => visit(child, nextSeen))
 }
 return visit(cardId, new Set())
}

export function containsNotes(editor: Editor, ids: readonly TLShapeId[]) {
 for (const id of editor.getShapeAndDescendantIds([...ids])) {
  if (editor.getShape(id)?.type === 'note') return true
 }
 return false
}

export const productMapClipboard: Partial<TldrawOptions> = {
 onBeforeCopyToClipboard({ content }) {
  if (content.shapes.some(shape => shape.type === 'note')) return false
 },
 onBeforePasteFromClipboard({ content }) {
  if (content.type === 'tldraw' && content.content.shapes.some(shape => shape.type === 'note')) return false
 },
}

export const productMapToolOverrides: TLUiOverrides = {
 tools(_editor, { note: _note, ...tools }) {
  return tools
 },
}

const statusColors = { 'not-started': 'var(--ia-st-todo)', 'in-progress': 'var(--ia-st-wip)', waiting: 'var(--ia-amber)', done: 'var(--ia-st-done)' } as const
const statusKeys = { 'not-started': 'status.notStarted', 'in-progress': 'status.inProgress', waiting: 'status.waiting', done: 'status.done' } as const
export function statusForId(graph: ReturnType<typeof readProjectedStoreGraph>, child: string, locale?: string | null) {
 const status = cardStatus(graph.cards, graph.children, child)
 return { color: statusColors[status], title: `${graph.cards.get(child)?.text ?? child}: ${t(statusKeys[status], undefined, locale)}` }
}
export function statusSegments(graph: ReturnType<typeof readProjectedStoreGraph>, id: string, locale?: string | null) {
 const children = [...(graph.children.get(id) ?? [])].sort((a, b) => (graph.ranks.get(`${id}::${a}`) ?? 0) - (graph.ranks.get(`${id}::${b}`) ?? 0))
 return (children.length ? children : [id]).map(child => statusForId(graph, child, locale))
}
export function AppetiteBar({ info, large = false }: { info: WorkloadInfo; large?: boolean }) {
 if (info.kind !== 'rollup' || !info.appetite) return null
 const max = Math.max(info.sum, info.appetite)
 const used = Math.min(info.sum, info.appetite) / max * 100
 const excess = Math.max(0, info.sum - info.appetite) / max * 100
 const label = `${info.sum} / ${info.appetite}`
 return <span className={`map-appetite${large ? ' map-appetite-large' : ''}`} title={label} aria-label={label}><span className="map-appetite-track"><span style={{ width: `${used}%` }} /><span className="map-appetite-excess" style={{ width: `${excess}%` }} /></span>{large && <span>{label}</span>}</span>
}
export function StatusBar({ segments }: { segments: { color: string; title: string }[] }) {
 return <span className="map-status-bar">{segments.map((segment, i) => <span key={i} style={{ background: segment.color }} title={segment.title} />)}</span>
}
export function StatusRing({ segments }: { segments: { color: string; title: string }[] }) {
 const length = 1000 / segments.length
 return <svg className="map-status-ring" viewBox="0 0 200 136" aria-label={segments.map(s => s.title).join(', ')}>{segments.map((segment, i) => <rect key={i} x="1" y="1" width="198" height="134" rx="10" fill="none" style={{ stroke: segment.color }} strokeWidth="2" pathLength="1000" strokeDasharray={`${segments.length === 1 ? length : Math.max(0, length - 4.6)} 1000`} strokeDashoffset={-i * length}><title>{segment.title}</title></rect>)}</svg>
}

export function parentNamesForCard(editor: Editor, cardId: string): string[] {
 const names: string[] = []
 const seen = new Set<string>()
 for (const record of editor.store.allRecords()) {
  if (record.typeName !== 'shape' || record.type !== 'note') continue
  const info = projectedNoteMeta(record)
  if (!info?.placement || info.card !== cardId || seen.has(info.board)) continue
  seen.add(info.board)
  names.push(editor.getPage(pageId(info.board) as never)?.name ?? info.board)
 }
 return names
}

class ProductMapNoteShapeUtil extends NoteShapeUtil {
 override getHandles() { return [] }

 override canEdit(shape: TLNoteShape) {
  return !projectedNoteMeta(shape)
 }

 override getGeometry(shape: TLNoteShape) {
  if (!projectedNoteMeta(shape)) return super.getGeometry(shape)
  const scale = shape.props.scale, { width, height } = spaceOf(this.editor, shape.parentId)
  return new Group2d({
   children: [new Rectangle2d({ width: width * scale, height: height * scale, isFilled: true })],
  })
 }

 override getIndicatorPath(shape: TLNoteShape): Path2D {
  if (!projectedNoteMeta(shape)) return super.getIndicatorPath(shape)
  // Alone, a card shows by itself that the pointer is on it or that it is selected; a line of a fixed size would cross the words of an open one.
  if (this.editor.getSelectedShapeIds().length < 2) return new Path2D()
  const scale = shape.props.scale, { width, height } = spaceOf(this.editor, shape.parentId)
  const path = new Path2D()
  path.rect(0, 0, width * scale, height * scale)
  return path
 }

 override onDoubleClick(shape: TLNoteShape) {
  // Consume tldraw's double click before it starts inline text editing.
  if (projectedNoteMeta(shape)) return { id: shape.id, type: shape.type }
 }

 // In a picture of the board a card looks as it does on the board; as a note it would be taller and cover the next one.
 override toSvg(shape: TLNoteShape, ctx: SvgExportContext) {
  if (!projectedNoteMeta(shape)) return super.toSvg(shape, ctx)
  const { width, height } = spaceOf(this.editor, shape.parentId)
  return <foreignObject className="tl-export-embed-styles" width={width} height={height}><div>{this.component(shape)}</div></foreignObject>
 }

 override component(shape: TLNoteShape) {
  const card = projectedNoteMeta(shape)
  if (!card) return super.component(shape)
  const locale = normalizeLocale(this.editor.user.getUserPreferences().locale)
  const storeGraph = readProjectedStoreGraph(this.editor)
  const workloadInfo = cardWorkloadInfo(storeGraph.cards, storeGraph.children, storeGraph.types, card.card)
  const cardType = normalizeCardType(card.cardType)
  const workload = formatWorkloadDisplay(workloadInfo, cardType, locale)
  const parents = parentNamesForCard(this.editor, card.card)
  const selected = this.editor.getOnlySelectedShape()?.id === shape.id
  const scale = shape.props.scale
  const { name: space, width, height } = spaceOf(this.editor, shape.parentId)
  const query = productMapSearchQuery(this.editor).get()
  const searchMatch = query.trim() ? cardMatchesSearchQuery(this.editor, card.card, query) : true
  const chosen = levelsOf(this.editor).way.get().slice(1).includes(pageId(card.card) as never)
  const { chips } = treeDataSignal(this.editor).get()
  const { faces, added, drafts } = columnsOf(this.editor), known = faces.get()
  const half = drafts.get()[card.card]?.trim()
  const face = known[card.card]
  const parts = [...storeGraph.children.get(card.card) ?? []].map(id => chips[id]?.status ?? 'not-started')
  return <CardBox width={width} height={height} scale={scale} data-type={cardType ?? 'unplaced'} data-selected={selected ? 'true' : undefined} data-chosen={chosen ? 'true' : undefined}
   data-look={face?.look} data-search-match={searchMatch ? undefined : 'false'} data-space={space}
   data-map-card={card.card}>
   <SharedParentsBadge parents={parents} className="product-map-card-shared" stopPropagation />
   <CardFace card={card.card} doors={cardDoors(this.editor)} title={card.renderedText} face={face} offer={half ? chosen ? undefined : 'half' : added.get()?.card === card.card ? 'undo' : undefined} parts={parts.length ? partsWords(parts) : undefined} says={saysSignal(this.editor).get()[card.card]}
    workload={workload} locale={locale} />
  </CardBox>
 }
}

function isUnreachableHeading(shape: TLGeoShape) {
 return shape.id === 'shape:product-unreachable' ||
  Boolean((shape.meta as { productMap?: { unreachableHeading?: boolean } })?.productMap?.unreachableHeading)
}

class ProductMapUnreachableGeoUtil extends GeoShapeUtil {
 override canEdit(shape: TLGeoShape) {
  if (isUnreachableHeading(shape)) return false
  return super.canEdit(shape)
 }

 override component(shape: TLGeoShape) {
  if (!isUnreachableHeading(shape)) return super.component(shape)
  const locale = normalizeLocale(this.editor.user.getUserPreferences().locale)
  return (
   <div className="ia-canvas-unplaced-heading" style={{ font: '600 18px/48px system-ui, sans-serif', color: 'var(--ia-ink)' }}>
    {t('app.unplacedHeading', undefined, locale)}
   </div>
  )
 }
}

export const productMapShapeUtils = [ProductMapNoteShapeUtil, ProductMapUnreachableGeoUtil]

export function preventCanvasNoteCreation(editor: Editor) {
 const { createShapes, duplicateShapes, putContentOntoCurrentPage, duplicatePage } = editor
 let movingExistingNotes = false
 const container = editor.getContainer()
 const stopMenu = react('hide note copy actions', () => {
  container.toggleAttribute('data-product-note-selection', containsNotes(editor, editor.getSelectedShapeIds()))
 })
 const stopAdjacentNote = (event: KeyboardEvent) => {
  const tab = event.key === 'Tab'
  if (!tab && !(event.key === 'Enter' && (event.metaKey || event.ctrlKey))) return
  const textEditor = editor.getRichTextEditor()
  if (!textEditor?.view.dom.contains(event.target as Node)) return
  const editing = editor.getEditingShapeId()
  if (!editing || editor.getShape(editing)?.type !== 'note') return
  if (tab && (textEditor.isActive('bulletList') || textEditor.isActive('orderedList'))) return
  event.preventDefault()
  event.stopPropagation()
 }
 container.addEventListener('keydown', stopAdjacentNote, true)

 // Creation and content insertion are separate seams: paste assumes its new shapes exist.
 editor.createShapes = function <Shape extends TLShape>(shapes: TLCreateShapePartial<Shape>[]) {
  if (!movingExistingNotes && shapes.some(shape => shape.type === 'note')) return editor
  return createShapes.call(editor, shapes)
 }
 editor.putContentOntoCurrentPage = (content, options) => {
  if (!content.shapes.some(shape => shape.type === 'note')) {
   return putContentOntoCurrentPage.call(editor, content, options)
  }
  if (!options?.preserveIds) return editor
  // Native move-to-page deletes and reinserts the same records.
  movingExistingNotes = true
  try {
   return putContentOntoCurrentPage.call(editor, content, options)
  } finally {
   movingExistingNotes = false
  }
 }
 editor.duplicateShapes = (shapes, offset) => {
  const ids = shapes.map(shape => typeof shape === 'string' ? shape : shape.id)
  if (!containsNotes(editor, ids)) return duplicateShapes.call(editor, shapes, offset)
  // Alt-drag moves the selection left by duplicateShapes. Leave it nothing to move.
  if (editor.isIn('select.translating')) editor.selectNone()
  return editor
 }
 editor.duplicatePage = (page, id) => {
  const pageId = typeof page === 'string' ? page : page.id
  if (containsNotes(editor, editor.getSortedChildIdsForParent(pageId))) return editor
  return duplicatePage.call(editor, page, id)
 }

 return () => {
  stopMenu()
  container.removeEventListener('keydown', stopAdjacentNote, true)
  container.removeAttribute('data-product-note-selection')
  Object.assign(editor, { createShapes, duplicateShapes, putContentOntoCurrentPage, duplicatePage })
 }
}
