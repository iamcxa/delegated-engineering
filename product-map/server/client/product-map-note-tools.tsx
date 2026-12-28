import { atom, computed, GeoShapeUtil, Group2d, NoteShapeUtil, Rectangle2d, react, type Editor, type TLCreateShapePartial, type TLGeoShape, type TLShape, type TLShapeId, type TLNoteShape, type TLUiOverrides, type TldrawOptions } from 'tldraw'
import {
 cardStatus, cardWorkloadInfo, hierarchy, MINDMAP_CARD_HEIGHT, MINDMAP_CARD_WIDTH,
 normalizeCardType, pageId, projectedNoteMeta, star, type BatchSettings, type CardPlan, type WorkloadInfo,
} from '../../lib/product-map.mjs'
import { cardTypeLabel, normalizeLocale, t, type LabelKey } from '../../lib/product-map-labels.mjs'
import { levelsOf } from './levels'
import { MapTypeIcon } from './ProductMapUI'
import { SharedParentsBadge } from './SharedParentsBadge'
import { CardChips } from './TechTreeChips'
import type { TreeModel } from './TechTreeView'
import { cardChips, type Chips } from '../../lib/tech-tree.mjs'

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

export type TreeData = { model: TreeModel; types: Record<string, string | undefined>; ranks: Record<string, number>; chips: Record<string, Chips> }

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
 return { model, types, ranks, chips: cardChips(model) as Record<string, Chips> }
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

export const CARD_WIDTH = MINDMAP_CARD_WIDTH
export const CARD_HEIGHT = MINDMAP_CARD_HEIGHT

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
  const scale = shape.props.scale
  return new Group2d({
   children: [new Rectangle2d({ width: CARD_WIDTH * scale, height: CARD_HEIGHT * scale, isFilled: true })],
  })
 }

 override getIndicatorPath(shape: TLNoteShape): Path2D {
  if (!projectedNoteMeta(shape)) return super.getIndicatorPath(shape)
  const scale = shape.props.scale
  const path = new Path2D()
  path.rect(0, 0, CARD_WIDTH * scale, CARD_HEIGHT * scale)
  return path
 }

 override onDoubleClick(shape: TLNoteShape) {
  // Consume tldraw's double click before it starts inline text editing.
  if (projectedNoteMeta(shape)) return { id: shape.id, type: shape.type }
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
  const typeKey = cardType ?? 'unplaced'
  const query = productMapSearchQuery(this.editor).get()
  const searchMatch = query.trim() ? cardMatchesSearchQuery(this.editor, card.card, query) : true
  const chosen = levelsOf(this.editor).way.get().slice(1).includes(pageId(card.card) as never)
  return <div className="ia-canvas-card" data-type={typeKey} data-selected={selected ? 'true' : undefined} data-chosen={chosen ? 'true' : undefined}
   data-search-match={searchMatch ? undefined : 'false'}
   data-map-card={card.card} style={scale !== 1 ? { transform: `scale(${scale})`, transformOrigin: 'top left' } : undefined}>
   <StatusRing segments={statusSegments(storeGraph, card.card, locale)} />
   <div className="ia-canvas-card-head">
    <MapTypeIcon type={cardType} label={cardTypeLabel(cardType, locale)} showLabel className="ia-canvas-type" />
    <div className="ia-canvas-card-head-meta">
     {card.rank !== undefined && <span className="ia-canvas-rank" aria-label={t('card.rankAria', { rank: card.rank }, locale)}>#{card.rank}</span>}
     <SharedParentsBadge parents={parents} className="product-map-card-shared" stopPropagation />
    </div>
   </div>
   <strong className="ia-canvas-title" title={card.renderedText}>{card.renderedText}</strong>
   <AppetiteBar info={workloadInfo} />
   <span className="product-map-card-plan"
    data-focused={selected && workload.hasValue && Boolean(card.placement)}
    data-over-appetite={workload.over ? 'true' : undefined}
    role={workload.over ? 'status' : undefined}
    title={workload.full} aria-label={workload.full}>{workload.text}</span>
   <div className="ia-canvas-card-foot"><CardChips chips={treeDataSignal(this.editor).get().chips[card.card]} locale={locale} /></div>
  </div>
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
   <div className="ia-canvas-unplaced-heading" style={{ font: '600 18px/48px system-ui, sans-serif', color: 'var(--color-text, #22262b)' }}>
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
