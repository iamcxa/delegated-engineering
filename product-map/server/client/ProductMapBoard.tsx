import { createPortal } from 'react-dom'
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
 Box, renderPlaintextFromRichText, useValue,
 type Editor, type TLPageId, type TLShape, type TLShapeId, type TLStore,
} from 'tldraw'
import {
 cardStatus, cardWorkloadInfo, normalizeCardType, pageId, pageLimit, placementId, projectedNoteMeta, room, shapeId, star,
 type BatchSettings, type Milestone,
} from '../../lib/product-map.mjs'
import {
 cardTypeLabel, formatWarningInfo, LANGUAGE_OPTIONS, normalizeLocale, t,
} from '../../lib/product-map-labels.mjs'
import { MAX_ZOOM, MIN_ZOOM, TechTreeView, type TreeViewHandle } from './TechTreeView'
import { CardSays } from './CardFace'
import { CardRelations } from './TechTreeRelations'
import { ProductMapPathPanel } from './TechTreePath'
import { BlueprintList } from './BlueprintList'
import { GoalsTimeline, type TimelinePlace } from './GoalsTimeline'
import { keptIdeas } from './GoalsFolder'
import { cardChips, compactLayout } from '../../lib/tech-tree.mjs'
import { listRows, Unpublished, viewCounts, type ListView, type Written } from '../../lib/blueprint-list.mjs'
import { refusalLine, type Link } from './dependency-lines'
import {
 formatWorkloadDisplay, saysSignal, treeDataSignal, statusSegments, statusForId, parentNamesForCard, productMapSearchQuery, readBatchSettings, readProjectedStoreGraph,
} from './product-map-note-tools'
import {
 normalView, productMapControls, ProductMapBatchPanel, ProductMapCommandPalette,
 type CommandPaletteCardItem, type CommandPaletteCommandItem,
} from './ProductMapControls'
import {
 ProductMapDetail, ProductMapMenu, type DetailChange, type DetailSaveState, type MenuAction, type PlanPatch,
} from './ProductMapDetail'
import { ProductMapMilestoneFrames, ProductMapMindMap, syncProjectFrames, type LiveCanvasDrag } from './ProductMapFrames'
import { ProductMapOutline, type OutlineCreate } from './ProductMapOutline'
import { BesideColumns } from './BesideColumns'
import { AddButton, AddLine, short, type Adding } from './AddLine'
import { addBoard, columnOf, columnsOf, takesLine, type Added, type Gone, type Refused, type Shown } from './columns'
import { cardDoors } from './CardFace'
import { GoalsBet, monthDay } from './GoalsBet'
import { guardCards, waitWithReplays } from './cards'
import { choosePages, joinLevels, levelsOf, linked, onReplayBeside, showBox, showColumn, takeWay, workOn, type On } from './levels'
import { drawnCards, selectedThings, useLooking, wordsOf, type Shown as Told } from './looking'
import { cardsOf } from './talks'
import { AskPanel, HeldQuestion, useAsking, type About } from './AskPanel'
import { LevelHeading } from './LevelHeading'
import { GoneLine, HeldNote, LeftLine, type Taking } from './TakenAway'
import { MapButton, MapInput, MapLocaleProvider, MapPanel, type MapIconName } from './ProductMapUI'
import { useGoalsRecord } from './goals-record'
import { ProductMapRequestError, forgetTaken, mapRequest, type SavedRevision } from './product-map-api'
import './product-map.css'
import './tech-tree.css'
import './blueprint-list.css'
import './goals-timeline.css'

const root = 'page:page' as TLPageId
const cardOfPage = (id: TLPageId) => id === root ? star : id.replace(/^page:product-/, '')
const orphanHeading = 'shape:product-unreachable' as TLShapeId
type SavePayload = {
 state?: string
 milestones?: Milestone[]
 milestone_id?: string | null
 cardType?: string
 form?: boolean
 plan?: PlanPatch | null
 id: TLShapeId
 card: string
 board: string
 text: string
 baseText: string
 revision: number
}
type NewCard = { id: string; board: string; text: string }
// `column`: written on the line in its column, which keeps the words; this is only their way to the map.
type CreateForm = { card: NewCard; failure?: { text: string; retry: boolean }; pending?: boolean; column?: boolean }
type View = 'board' | 'tree' | 'list' | 'time'
type AgentView = { view: 'tree' | 'list' | 'canvas'; focus: string | null; targets: string[]; at: string }
type BoardPath = TLPageId[]
// Below this width one level has the whole screen, as a page of its own.
const NARROW = '(max-width: 700px)'
type Feedback = { kind: 'saving' | 'error' | 'pending' | 'saved'; text: string; code?: string }
// `path` leads to the level to work on; `way` goes on from there, when a card further down is what he asked for.
// `alone` shows the board of one level with everything on it.
type Intent = { path: BoardPath; way?: BoardPath; alone?: boolean; history?: 'push' | 'replace' | 'none' } | { confirm: (allowed: boolean) => void }
type DetailTarget = { id: TLShapeId; card: string; board: string; field?: string; nonce: number }
type MenuTarget = { id: TLShapeId; x: number; y: number; boards: BoardPath; chain?: string[]; trigger?: HTMLElement | null }

const childTypeMap: Record<string, string> = {
 outcome: 'bet',
 bet: 'slice',
 slice: 'sub-slice',
 'sub-slice': 'sub-slice',
}

export function protectProductMapNotes(store: TLStore) {
 function containsProjectedNote(shape: TLShape): boolean {
  if (shape.type === 'note') return Boolean(projectedNoteMeta(shape))
  if (shape.type !== 'group' && shape.type !== 'frame') return false
  return store.query.exec('shape', { parentId: { eq: shape.id } }).some(containsProjectedNote)
 }
 // Removing a containing shape without its note would leave the note without a parent.
 return store.sideEffects.registerBeforeDeleteHandler('shape', (shape, source) => {
  if (source === 'user' && containsProjectedNote(shape)) return false
 })
}

function readHistory() {
 const path = window.history.state?.productMapTrail
 return Array.isArray(path) && path.length > 0 ? path as BoardPath : [root]
}

const readAlone = () => window.history.state?.productMapAlone === true
const readWay = () => Array.isArray(window.history.state?.productMapWay) ? window.history.state.productMapWay as BoardPath : undefined

function writeHistory(path: BoardPath, mode: 'push' | 'replace', way?: BoardPath, alone = false) {
 window.history[mode === 'push' ? 'pushState' : 'replaceState']({ ...window.history.state, productMapTrail: path, productMapWay: way, productMapAlone: alone }, '')
}

function hasRevision(editor: Editor, id: TLShapeId, saved: SavedRevision) {
 const shape = editor.getShape(id)
 const seen = projectedNoteMeta(shape)
 return shape?.type === 'note' && seen?.revision === saved.revision && seen.renderedText === saved.text &&
  renderPlaintextFromRichText(editor, shape.props.richText) === saved.text
}

function waitForProjection(editor: Editor, isVisible: () => boolean, timeoutMessage: string) {
 return new Promise<void>((resolve, reject) => {
  const timer = window.setTimeout(() => {
   stop()
   reject(new Error(timeoutMessage))
  }, 4000)
  const observe = () => {
   if (!isVisible()) return
   window.clearTimeout(timer)
   stop()
   resolve()
  }
  const stop = editor.store.listen(observe, { scope: 'document' })
  observe()
 })
}

export function ProductMapBoard({ editor, switching, loadError, reload, map, bindRoomGuard }: {
 editor: Editor
 switching: boolean
 loadError: string
 reload: () => void
 map?: string
 bindRoomGuard: (guard: (() => Promise<boolean>) | null) => void
}) {
 const userLocale = useValue('product map locale', () => normalizeLocale(editor.user.getUserPreferences().locale), [editor])
 const localeRef = useRef(userLocale)
 localeRef.current = userLocale
 const mt = (key: string, values?: Record<string, string | number | undefined>) => t(key, values, userLocale)
 const page = useValue('product map page', () => editor.getCurrentPage(), [editor])
 const selection = useValue('product map selection', () => editor.getOnlySelectedShape(), [editor])
 const storeGraph = useValue('product map graph', () => readProjectedStoreGraph(editor), [editor])
 const batchSettings = useValue('product map batch settings', () => readBatchSettings(editor), [editor])
 const [leftPanel, setLeftPanel] = useState<'list' | 'batch' | null>(null)
 const outlineOpen = leftPanel === 'list'
 const batchOpen = leftPanel === 'batch'
 const collapsedLeftForDetailRef = useRef<'list' | 'batch' | null>(null)
 const [commandPaletteOpen, setCommandPaletteOpen] = useState(false)
 const [liveCanvasDrag, setLiveCanvasDrag] = useState<LiveCanvasDrag | null>(null)
 const [detail, setDetailState] = useState<DetailTarget | null>(null)
 const detailRef = useRef<DetailTarget | null>(null)
 const setDetail = useCallback((value: DetailTarget | null) => {
  detailRef.current = value
  setDetailState(value)
 }, [])
 const detailTriggerRef = useRef<HTMLElement | null>(null)
 const detailDirtyRef = useRef(false)
 const detailNonce = useRef(0)
 const [detailSaveByCard, setDetailSaveByCard] = useState<Record<string, DetailSaveState>>({})
 // What would lose his unsaved changes in the details, until he says yes.
 const [pendingSwitch, setPendingSwitch] = useState<{ run: () => void } | null>(null)
 const [menu, setMenu] = useState<MenuTarget | null>(null)
 const [listCreate, setListCreate] = useState<{ key: string; trigger?: HTMLElement | null } | null>(null)
 const [expandTrigger, setExpandTrigger] = useState<{ chain: string[]; nonce: number } | null>(null)
 const [pendingAssignCard, setPendingAssignCard] = useState<string | null>(null)
 const [searchQuery, setSearchQuery] = useState('')
 const [batchSettingsError, setBatchSettingsError] = useState('')
 const [view, setView] = useState<View>('board')
 const viewRef = useRef(view)
 viewRef.current = view
 const [listStart, setListStart] = useState<ListView>()
 const timelinePlace = useRef<TimelinePlace>({ page: 'goals', scroll: { goals: 0, ideas: 0 } })
 // What is selected on 清單, or open on 時間軸.
 const [covering, setCovering] = useState<Told[]>([])
 const [timelineFrom, setTimelineFrom] = useState<string[]>([])
 const [treeSel, setTreeSel] = useState<string | null>(null)
 const [focusCard, setFocusCard] = useState<string | null>(null)
 const [focusHist, setFocusHist] = useState<string[]>([])
 const [treeTool, setTreeTool] = useState<'select' | 'hand'>('select')
 const [spaceHeld, setSpaceHeld] = useState(false)
 const [pick, setPick] = useState<'path' | 'focus' | null>(null)
 const [pickedTargets, setTargets] = useState<string[]>([])
 const [treeZoom, setTreeZoom] = useState(1)
 const treeRef = useRef<TreeViewHandle>(null)
 const returnSelRef = useRef<string | null>(null)
 const goalsRead = useGoalsRecord(editor)
 const treeData = useValue('product map tree data', () => treeDataSignal(editor).get(), [editor])
 // A target removed from the map by someone else drops out of the mode.
 const targets = pickedTargets.filter(id => treeData.model.cards.some(card => card.id === id))

 const setOutlineOpen = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
  setLeftPanel(prev => {
   const want = typeof next === 'function' ? next(prev === 'list') : next
   if (want) collapsedLeftForDetailRef.current = null
   return want ? 'list' : prev === 'list' ? null : prev
  })
 }, [])

 const canvasWidthWithPanels = (withLeft: boolean, withDetail: boolean) => {
  const total = editor.getContainer().closest('.product-map-room')?.clientWidth ?? window.innerWidth
  const leftW = withLeft ? Math.max(280, Math.min(376, total * 0.28)) : 0
  const detailW = withDetail ? Math.max(310, Math.min(380, total * 0.32)) : 0
  return total - leftW - detailW
 }

 const keepRootInView = useCallback(() => {
  if (levelsOf(editor).levels().length) return
  requestAnimationFrame(() => {
   const roomEl = editor.getContainer().closest('.product-map-room')
   const canvasEl = editor.getContainer().closest('.product-map-canvas')
   const rootEl = canvasEl?.querySelector<HTMLElement>('.ia-mindmap-root, .ia-frame')
   if (!canvasEl || !rootEl) return
   const cRect = canvasEl.getBoundingClientRect()
   const rRect = rootEl.getBoundingClientRect()
   if (cRect.width < 100 || !roomEl) return
   if (rRect.left < cRect.left + 8 || rRect.right > cRect.right - 8 || rRect.top < cRect.top + 52) {
    normalView(editor)
   }
  })
 }, [editor])

 useEffect(() => {
  const enforceFit = () => {
   if (matchMedia('(max-width: 700px)').matches) return
   if (leftPanel && detailRef.current && canvasWidthWithPanels(true, true) < 480) {
    collapsedLeftForDetailRef.current = leftPanel
    setLeftPanel(null)
   }
  }
  enforceFit()
  window.addEventListener('resize', enforceFit)
  return () => window.removeEventListener('resize', enforceFit)
 }, [leftPanel, detail?.card, editor])

 useEffect(() => {
  keepRootInView()
 }, [leftPanel, Boolean(detail), keepRootInView])

 useEffect(() => {
  const onKeyDown = (event: KeyboardEvent) => {
   if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    event.stopPropagation()
    setCommandPaletteOpen(prev => !prev)
   }
  }
  window.addEventListener('keydown', onKeyDown, true)
  return () => window.removeEventListener('keydown', onKeyDown, true)
 }, [])

 useEffect(() => {
  productMapSearchQuery(editor).set(searchQuery)
  columnsOf(editor).seek.set(Boolean(searchQuery.trim()))
  return () => { productMapSearchQuery(editor).set(''); columnsOf(editor).seek.set(false) }
 }, [editor, searchQuery])

 const detailMeta = useValue('detail metadata', () => {
  if (!detail) return undefined
  const direct = projectedNoteMeta(editor.getShape(detail.id))
  if (direct) return direct
  for (const record of editor.store.allRecords()) {
   if (record.typeName !== 'shape' || record.type !== 'note') continue
   const info = projectedNoteMeta(record)
   if (info?.placement && info.card === detail.card) return info
  }
  return undefined
 }, [editor, detail])
 const detailParents = useValue('detail parents', () => detailMeta ? parentNamesForCard(editor, detailMeta.card) : [], [editor, detailMeta?.card])
 const empty = useValue('product map empty', () => editor.getCurrentPageShapeIds().size === 0, [editor])
 const readonly = useValue('product map read only', () => editor.getIsReadonly(), [editor])
 const unlinked = useValue('unlinked cards', () => page.id === root && editor.getCurrentPageShapes().filter(shape => projectedNoteMeta(shape)?.unreachable).length, [editor, page.id])
 const atCapacity = useValue('whiteboard capacity', () => editor.getPages().length >= pageLimit, [editor])
 const [path, setPath] = useState<BoardPath>(readHistory)
 const pathRef = useRef(path)
 const levels = useValue('levels shown', () => levelsOf(editor).levels().map(level => level.page), [editor])
 const committedMapRef = useRef(new Map<string, { saved: SavedRevision; id: TLShapeId; board: string }>())
 const [intent, setIntentValue] = useState<Intent | null>(null)
 const intentRef = useRef<Intent | null>(null)
 const setIntent = useCallback((value: Intent | null) => {
  intentRef.current = value
  setIntentValue(value)
 }, [])
 const errorRef = useRef(loadError)
 errorRef.current = loadError
 const [feedback, setFeedback] = useState<Feedback | null>(null)
 useEffect(() => {
  if (!feedback || feedback.kind === 'saving') return
  const timer = window.setTimeout(() => setFeedback(current => current === feedback ? null : current), 5000)
  return () => window.clearTimeout(timer)
 }, [feedback])
 const [createForm, setCreateForm] = useState<CreateForm | null>(null)
 const createFormRef = useRef<CreateForm | null>(null)
 createFormRef.current = createForm
 // The form on the board belongs to the column he works on; a card that was sent, or a row of the list, keeps its place.
 const listCreateRef = useRef(listCreate)
 listCreateRef.current = listCreate
 const typed = () => Boolean(createFormRef.current?.card.text.trim())
 const line = useValue('line of the new card', () => columnsOf(editor).line.get()?.board, [editor])
 const left = () => typed() || Object.entries(columnsOf(editor).drafts.get()).some(([board, text]) => text.trim() && editor.getPage(pageId(board) as TLPageId))
 const sentForm = () => { const form = createFormRef.current; return form && !listCreateRef.current && (form.pending || form.failure) ? form : undefined }
 const sentTo = sentForm()?.card.board
 useLayoutEffect(() => { columnsOf(editor).sent.set(sentTo) }, [editor, sentTo])
 const [capacityRefused, setCapacityRefused] = useState(false)
 const creating = useRef(false)
 const busy = useRef(false)
 const [isBusy, setIsBusy] = useState(false)
 useLayoutEffect(() => { levelsOf(editor).held.set(isBusy || Boolean(sentTo)) }, [editor, isBusy, sentTo])
 const replays = useRef<ReturnType<typeof waitWithReplays> | null>(null)
 const setBusy = (value: boolean) => { busy.current = value; setIsBusy(value); if (!value) void replays.current?.saved() }
 useEffect(() => {
  replays.current = waitWithReplays(editor, () => busy.current)
  return () => replays.current?.stop()
 }, [editor])
 const meta = projectedNoteMeta(selection)
 useEffect(() => {
  if (view === 'tree' || !detail || !selection || !meta?.placement || meta.card === detail.card) return
  if (detailDirtyRef.current || isBusy || editor.isIn('select.translating')) return
  setDetail({ id: selection.id, card: meta.card, board: meta.board, nonce: ++detailNonce.current })
 }, [view, detail?.card, selection?.id, meta?.card, meta?.placement, meta?.board, isBusy, editor, setDetail])
 // An undo reaches the drawings beside the columns as well: he sees what it did.
 const openAlone = useRef((_page: TLPageId) => {})
 openAlone.current = page => { const { way } = levelsOf(editor); request({ path: way.get().slice(0, way.get().indexOf(page) + 1), alone: true }) }
 useEffect(() => onReplayBeside(editor, page => openAlone.current(page)), [editor])
 const target = useValue('selected card board', () => {
  const id = meta && pageId(meta.card) as TLPageId
  return id && editor.getPage(id) ? id : undefined
 }, [editor, meta])
 const previous = path.length > 1 ? path[path.length - 2] : root
 const projected = editor.store.allRecords()
  .filter(record => record.typeName === 'shape' && record.type === 'note')
  .map(record => projectedNoteMeta(record))
  .filter(info => info !== undefined)

 const clearMobileDetailHistory = () => {
  if (window.history.state?.productMapMobileDetail) {
   window.history.back()
  }
 }

 const restoreDetailFocus = () => {
  const trigger = detailTriggerRef.current
  requestAnimationFrame(() => {
   if (trigger?.isConnected) trigger.focus()
  })
 }

 const closeDetail = useCallback(() => {
  setDetail(null)
  setPendingSwitch(null)
  detailDirtyRef.current = false
  clearMobileDetailHistory()
  if (collapsedLeftForDetailRef.current) {
   setLeftPanel(collapsedLeftForDetailRef.current)
   collapsedLeftForDetailRef.current = null
  }
  if (viewRef.current === 'tree') setTreeSel(null)
  restoreDetailFocus()
 }, [setDetail])

 const join = useRef<Required<On>>(null!)
 join.current = {
  onward: way => wayFrom(way),
  relinked: (way, page) => {
   pathRef.current = way.slice(0, way.indexOf(page) + 1)
   setPath(pathRef.current)
   writeHistory(pathRef.current, 'replace', way)
  },
  // Another column of the board he sees, not another board.
  worked: path => { pathRef.current = path; queueMicrotask(() => setPath(pathRef.current)) },
  open: (page, sent) => {
   const at = pathRef.current.indexOf(page), path = at >= 0 ? pathRef.current.slice(0, at + 1) : page.startsWith('page:product-') ? pageTrailForBoard(cardOfPage(page)) : [root, page]
   if (sent) showShapes(path, path, sent)
   else request({ path })
  },
 }
 useLayoutEffect(() => joinLevels(editor, {
  onward: way => join.current.onward(way),
  relinked: (way, page) => join.current.relinked(way, page),
  worked: path => join.current.worked(path),
  open: (page, sent) => join.current.open(page, sent),
 }), [editor])
 // From the goal or bet he chose the way goes on to the card he last chose below it, or to the bet that is taken, or to the first, down to the pieces.
 const lastBelow = useRef(new Map<TLPageId, string>())
 const wayFrom = useCallback((path: BoardPath): BoardPath => {
  const way = [...linked(editor, path)]
  while (way.length < 3) {
   const page = way.at(-1) ?? root
   const { items, folded } = columnOf(editor, cardOfPage(page))
   const last = lastBelow.current.get(page)
   const faces = columnsOf(editor).faces.get()
   const next = [...items, ...folded].find(({ card }) => card === last) ?? items.find(({ card }) => faces[card]?.look === 'taken') ?? items[0]
   if (!next || !editor.getPage(pageId(next.card) as TLPageId)) break
   way.push(pageId(next.card) as TLPageId)
  }
  way.slice(1).forEach((page, at) => lastBelow.current.set(way[at], cardOfPage(page)))
  return way
 }, [editor])

 const perform = useCallback((next: Intent) => {
  if ('confirm' in next) {
   setCreateForm(null)
   columnsOf(editor).drafts.set({})
   columnsOf(editor).line.set(undefined)
   setListCreate(null)
   setDetail(null)
   setPendingSwitch(null)
   detailDirtyRef.current = false
   next.confirm(true)
   return
  }
  if (!editor.getPage(next.path.at(-1) ?? root)) {
   setFeedback({ kind: 'error', text: t('board.pageUnavailable', undefined, localeRef.current) })
   return
  }
  // A step back can ask for a bet under the goal it has left.
  const path = linked(editor, next.path), id = path.at(-1) ?? root
  const boardId = id === root ? star : id.startsWith('page:product-') ? id.slice('page:product-'.length) : null
  const currentDetail = detailRef.current
  if (currentDetail) {
   const shown = next.alone || matchMedia(NARROW).matches ? [id] : [...path, ...next.way ?? []]
   const stillOnBoard = shown.some(page => editor.getSortedChildIdsForParent(page).some(childId => {
    const info = projectedNoteMeta(editor.getShape(childId))
    return info?.placement && info.card === currentDetail.card
   }))
   if (!stillOnBoard) {
    setDetail(null)
    setPendingSwitch(null)
    detailDirtyRef.current = false
    if (collapsedLeftForDetailRef.current) {
     setLeftPanel(collapsedLeftForDetailRef.current)
     collapsedLeftForDetailRef.current = null
    }
   }
  }
  // A name he typed goes along with him.
  if (!typed() || sentForm()) {
   setCreateForm(null)
   setListCreate(null)
  }
  editor.selectNone()
  const stood = levelsOf(editor).levels().length > 0
  const way = next.alone || matchMedia(NARROW).matches ? undefined : wayFrom(next.way ?? path)
  takeWay(editor, way ?? [], id)
  pathRef.current = path
  setPath(path)
  if (next.history !== 'none') writeHistory(path, next.history ?? 'push', way, next.alone)
  if (boardId) syncProjectFrames(editor, boardId)
  const all = next.alone ? editor.getCurrentPageBounds() : undefined
  // He asked for the drawings on this board: all of it is in view.
  if (all) editor.zoomToBounds(all, { targetZoom: Math.min(1, ...[[editor.getViewportScreenBounds().w, all.w], [editor.getViewportScreenBounds().h, all.h]].map(([room, size]) => (room - 200) / size)) })
  else if (!way || !stood) normalView(editor)
  else showColumn(editor, way[Math.min(path.length, way.length - 1)])
 }, [editor, setDetail, wayFrom])

 // One press on a goal or a bet chooses it: the columns after it change, and nothing else moves. To drag it is not to choose it.
 const choose = useCallback(() => {
  const info = projectedNoteMeta(editor.getOnlySelectedShape())
  // A card on its way keeps its column on the board until it is there.
  if (columnsOf(editor).sent.get() || !info?.placement || !['outcome', 'bet'].includes(normalizeCardType(info.cardType) ?? '')) return
  const { way } = levelsOf(editor)
  const at = way.get().indexOf(pageId(info.board) as TLPageId), own = pageId(info.card) as TLPageId
  if (at < 0 || way.get()[at + 1] === own || !editor.getPage(own)) return
  const next = wayFrom([...way.get().slice(0, at + 1), own])
  choosePages(editor, next)
  writeHistory(pathRef.current, 'push', next)
 }, [editor, wayFrom])
 useEffect(() => {
  if (!editor.inputs.getIsPointing()) choose()
 }, [choose, selection?.id, sentTo])
 useEffect(() => {
  const release = (event: PointerEvent) => { if ((event.target as Element).closest?.('.tl-canvas') && !editor.inputs.getIsDragging()) window.setTimeout(choose) }
  window.addEventListener('pointerup', release, true)
  return () => window.removeEventListener('pointerup', release, true)
 }, [editor, choose])
 useEffect(() => {
  if (levels.length && !editor.isIn('select.translating')) showColumn(editor, levels[Math.min(path.length, levels.length - 1)])
 }, [editor, levels.join()])
 const unsaved = () => busy.current || committedMapRef.current.size > 0 || detailDirtyRef.current || Boolean(sentForm())
 const request = useCallback((next: Intent) => {
  if (creating.current) {
   if ('confirm' in next) next.confirm(false)
   return
  }
  editor.complete()
  editor.menus.clearOpenMenus()
  if (unsaved() || 'confirm' in next && left()) {
   const previousIntent = intentRef.current
   if (previousIntent && 'confirm' in previousIntent) previousIntent.confirm(false)
   setIntent(next)
  } else {
   perform(next)
  }
 }, [editor, perform, setIntent])

 // The board opens once it is known which goals run and which bet is taken, or a moment later without that.
 const opened = useRef(false)
 const read = Boolean(goalsRead.record || goalsRead.error)
 useEffect(() => {
  const canvas = editor.getContainer().closest<HTMLElement>('.product-map-canvas')!
  // The first look at the board, in place of one that turns into another under his eyes.
  const open = () => {
   if (opened.current) return
   opened.current = true
   const currentPath = readHistory().filter(id => editor.getPage(id))
   perform({ path: currentPath.length ? currentPath : [root], way: readWay(), alone: readAlone(), history: 'replace' })
   delete canvas.dataset.opening
  }
  if (read) { open(); return }
  if (!opened.current) canvas.dataset.opening = ''
  const late = window.setTimeout(open, 1500)
  return () => window.clearTimeout(late)
 }, [read, editor, perform])

 useLayoutEffect(() => {
  const stopEdit = editor.sideEffects.registerBeforeChangeHandler('instance_page_state', (prev, next) => {
   if (!next.editingShapeId || next.editingShapeId === prev.editingShapeId) return next
   const nextMeta = projectedNoteMeta(editor.getShape(next.editingShapeId))
   if (!nextMeta) return next
   return { ...next, editingShapeId: prev.editingShapeId }
  })
  function historyChanged() {
   if (new URLSearchParams(window.location.search).get('room') !== room) return
   if (detailRef.current && !window.history.state?.productMapMobileDetail) {
    setDetail(null)
    setPendingSwitch(null)
    detailDirtyRef.current = false
    restoreDetailFocus()
    return
   }
   const next = readHistory(), way = readWay()
   if (next.at(-1) === pathRef.current.at(-1) && readAlone() === (!levelsOf(editor).levels().length && !matchMedia(NARROW).matches) && (way ?? []).join() === levelsOf(editor).way.get().join()) return
   if (unsaved()) writeHistory(pathRef.current, 'push')
   request({ path: next, way, alone: readAlone(), history: unsaved() ? 'replace' : 'none' })
  }
  function beforeUnload(event: BeforeUnloadEvent) {
   if (unsaved() || left()) event.preventDefault()
  }
  bindRoomGuard(() => new Promise<boolean>(confirm => request({ confirm })))
  const container = editor.getContainer()
  function openDoubleClickedCard(event: MouseEvent) {
   const element = event.target as HTMLElement
   if (event.button !== 0 || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey ||
    !element.closest('.tl-canvas') || element.closest('button, a, [contenteditable="true"]') ||
    editor.getInstanceState().isCoarsePointer || !editor.isIn('select')) return
   const point = editor.screenToPage({ x: event.clientX, y: event.clientY })
   const card = projectedNoteMeta(editor.getShapeAtPoint(point, { hitInside: true }))
   const targetPage = card && pageId(card.card) as TLPageId
   if (!targetPage || !editor.getPage(targetPage)) return
   event.preventDefault()
   request({ path: [...pathRef.current, targetPage] })
  }
  function rightClick(event: MouseEvent) {
   if (!(event.target as HTMLElement).closest('.tl-canvas')) return
   const point = editor.screenToPage({ x: event.clientX, y: event.clientY })
   const shape = editor.getShapeAtPoint(point, { hitInside: true })
   if (!shape || !projectedNoteMeta(shape)?.placement) return
   event.preventDefault()
   event.stopPropagation()
   editor.select(shape.id)
   setMenu({ id: shape.id, x: event.clientX, y: event.clientY, boards: pathRef.current })
  }
  container.addEventListener('dblclick', openDoubleClickedCard, true)
  container.addEventListener('contextmenu', rightClick, true)
  window.addEventListener('popstate', historyChanged)
  window.addEventListener('beforeunload', beforeUnload)
  return () => {
   bindRoomGuard(null)
   container.removeEventListener('dblclick', openDoubleClickedCard, true)
   container.removeEventListener('contextmenu', rightClick, true)
   productMapControls(editor).set({})
   stopEdit()
   window.removeEventListener('popstate', historyChanged)
   window.removeEventListener('beforeunload', beforeUnload)
  }
 }, [editor, request, perform, bindRoomGuard, setDetail])

 function completeIntent(next: Intent | null) {
  if (next && next === intentRef.current) {
   setIntent(null)
   perform(next)
  }
 }

 const setCardSaveState = (card: string, state: DetailSaveState) => {
  setDetailSaveByCard(previousState => ({ ...previousState, [card]: state }))
 }

 async function saveDetail(
  targetDetail: DetailTarget,
  targetMeta: NonNullable<typeof detailMeta>,
  change: DetailChange,
  options?: { successText?: string },
 ): Promise<boolean> {
  if (busy.current || readonly || loadError || !targetMeta.placement) return false
  editor.complete()
  setFeedback(null)
  setBusy(true)
  const item: SavePayload = {
   id: targetDetail.id,
   card: targetMeta.card,
   board: targetMeta.board,
   text: change.text !== undefined ? change.text : targetMeta.renderedText,
   baseText: targetMeta.renderedText,
   revision: targetMeta.revision,
   form: true,
   ...(change.plan !== undefined ? { plan: change.plan } : {}),
   ...(change.state !== undefined ? { state: change.state } : {}),
   cardType: targetMeta.cardType,
   ...(change.milestones !== undefined ? { milestones: change.milestones } : {}),
   ...(change.milestone_id !== undefined ? { milestone_id: change.milestone_id } : {}),
  }
  const priorCommit = committedMapRef.current.get(item.card)
  setCardSaveState(item.card, { busy: true, pendingPublish: Boolean(priorCommit) })
  try {
   const saved = priorCommit?.saved ?? await mapRequest('save', item)
   committedMapRef.current.set(item.card, { saved, id: targetDetail.id, board: targetMeta.board })
   await mapRequest('publish', saved)
   await waitForProjection(editor, () => hasRevision(editor, targetDetail.id, saved), mt('board.syncTimeout'))
   committedMapRef.current.delete(item.card)
   setCardSaveState(item.card, { busy: false, pendingPublish: false })
   if (change.milestones !== undefined) {
    syncProjectFrames(editor, targetMeta.card)
   } else if (change.milestone_id !== undefined) {
    syncProjectFrames(editor, targetMeta.board)
   }
   const defaultSuccess = (() => {
    if (change.milestone_id === undefined) return mt('board.saved')
    if (change.milestone_id === null) return mt('board.milestoneCleared', { card: item.text })
    const betInfo = projected.find(entry => entry.card === targetMeta.board && normalizeCardType(entry.cardType) === 'bet')
    const ms = betInfo?.milestones?.find(m => m.id === change.milestone_id)
    return ms ? mt('board.milestoneAssigned', { card: item.text, milestone: ms.name }) : mt('board.saved')
   })()
   setFeedback({ kind: 'saved', text: options?.successText ?? defaultSuccess })
   return true
  } catch (error) {
   const conflict = error instanceof ProductMapRequestError && error.code === 'conflict'
   if (committedMapRef.current.has(item.card) && !conflict) {
    const pendingMessage = mt('detail.pendingPublish')
    setCardSaveState(item.card, { busy: false, pendingPublish: true, error: pendingMessage })
    setFeedback({ kind: 'pending', text: mt('board.boardNotUpdated') })
   } else {
    committedMapRef.current.delete(item.card)
    const message = error instanceof ProductMapRequestError ? error.localizedMessage(userLocale) : mt('board.saveFailed')
    const code = error instanceof ProductMapRequestError ? error.code : undefined
    setCardSaveState(item.card, { busy: false, pendingPublish: false, error: message, code })
    setFeedback({ kind: 'error', text: message, code })
   }
   return false
  } finally {
   setBusy(false)
  }
 }

 async function retryDetailPublish(card: string, id?: TLShapeId) {
  const pending = committedMapRef.current.get(card)
  if (!pending || busy.current || readonly || loadError) return
  setBusy(true)
  setCardSaveState(card, { busy: true, pendingPublish: true })
  const shapeTarget = id ?? pending.id
  try {
   await mapRequest('publish', pending.saved)
   await waitForProjection(editor, () => hasRevision(editor, shapeTarget, pending.saved), mt('board.syncTimeout'))
   committedMapRef.current.delete(card)
   setCardSaveState(card, { busy: false, pendingPublish: false })
   syncProjectFrames(editor, pending.board)
   setFeedback({ kind: 'saved', text: mt('board.saved') })
   if (committedMapRef.current.size === 0 && !detailDirtyRef.current) completeIntent(intentRef.current)
  } catch {
   setCardSaveState(card, { busy: false, pendingPublish: true, error: mt('detail.pendingPublish') })
   setFeedback({ kind: 'pending', text: mt('board.boardNotUpdated') })
  } finally {
   setBusy(false)
  }
 }

 async function refreshFromFile(card: string) {
  if (busy.current || loadError) return
  setBusy(true)
  try {
   await mapRequest('load')
   setCardSaveState(card, { busy: false, pendingPublish: false })
   setFeedback({ kind: 'saved', text: mt('board.reloaded') })
  } catch (error) {
   const message = error instanceof ProductMapRequestError ? error.localizedMessage(userLocale) : mt('board.reloadFailed')
   setCardSaveState(card, { busy: false, pendingPublish: false, error: message })
   setFeedback({ kind: 'error', text: message })
  } finally {
   setBusy(false)
  }
 }

 async function saveBatchSettings(next: BatchSettings): Promise<boolean> {
  if (locked || switching || busy.current) return false
  setFeedback(null)
  setBusy(true)
  setBatchSettingsError('')
  try {
   await mapRequest('batch-settings', next)
   await waitForProjection(editor, () => {
    const synced = readBatchSettings(editor)
    return Boolean(synced && synced.length_days === next.length_days &&
     synced.working_days_per_week === next.working_days_per_week &&
     synced.daily_minutes === next.daily_minutes)
   }, mt('board.syncTimeout'))
   setFeedback({ kind: 'saved', text: mt('board.batchSettingsSaved') })
   return true
  } catch (error) {
   const message = error instanceof ProductMapRequestError ? error.localizedMessage(userLocale) : mt('board.batchSettingsSaveFailed')
   setBatchSettingsError(message)
   setFeedback({ kind: 'error', text: message })
   return false
  } finally {
   setBusy(false)
  }
 }

 function closeCreateForm() {
  const restore = listCreate?.trigger
  const inColumn = createFormRef.current?.column
  setCreateForm(null)
  setListCreate(null)
  if (inColumn) return
  requestAnimationFrame(() => {
   if (restore?.isConnected) restore.focus()
   else editor.getContainer().querySelector<HTMLButtonElement>('[data-testid="product-map.add"]')?.focus()
  })
 }

 // The words of a new goal or bet, and the one line they are typed on.
 const write = (board: string, text?: string) => columnsOf(editor).drafts.update(({ [board]: _old, ...rest }) => text === undefined ? rest : { ...rest, [board]: text })
 const closeLine = (board: string) => { write(board); if (columnsOf(editor).line.get()?.board === board) columnsOf(editor).line.set(undefined) }
 function openLine(board: string) {
  if (addUnavailable || busy.current || locked || sentForm()) return
  const { line, drafts } = columnsOf(editor)
  if (line.get()?.board === board) { document.querySelector<HTMLTextAreaElement>('.add-line textarea')?.focus({ preventScroll: true }); return }
  setFeedback(null)
  // Words from the form of another column come along to the line, as they do between boards.
  if (typed() && !drafts.get()[board]) write(board, createFormRef.current!.card.text)
  setCreateForm(null)
  setListCreate(null)
  const page = pageId(board) as TLPageId, { way } = levelsOf(editor)
  if (!way.get().includes(page)) {
   const next = wayFrom([root, page])
   choosePages(editor, next)
   writeHistory(pathRef.current, 'push', next)
  }
  workOn(editor, page)
  line.set({ board, height: 0 })
 }
 // A press elsewhere closes a line without words. One of a goal he no longer looks at closes too, and its words wait there.
 useEffect(() => {
  const { line: open, drafts } = columnsOf(editor)
  if (line && !levels.includes(pageId(line) as TLPageId)) { open.set(undefined); return }
  const press = (event: PointerEvent) => {
   if (line && !drafts.get()[line]?.trim() && !(event.target as Element).closest('.add-line, .add-card, .map-tool-shelf, .map-canvas-header')) closeLine(line)
  }
  window.addEventListener('pointerdown', press, true)
  return () => window.removeEventListener('pointerdown', press, true)
 }, [editor, line, levels.join()])

 const before = useRef<BoardPath>([])
 const showAgain = () => {
  const next = wayFrom(before.current)
  if (!levelsOf(editor).levels().length || next.join() === levelsOf(editor).way.get().join()) return
  choosePages(editor, next)
  writeHistory(pathRef.current, 'replace', next)
 }
 // A press on 復原 while the page still writes or opens something runs as soon as that is over, for the card that he pressed.
 const pressed = useRef<Added | Gone>(undefined)
 const later = (press: Added | Gone) => {
  if (locked) setFeedback({ kind: 'error', text: mt('error.unavailable') })
  else if (busy.current || switching) pressed.current = press
  else return false
  return true
 }
 useEffect(() => {
  const { current } = pressed
  if (!current || isBusy || switching) return
  pressed.current = undefined
  void ('back' in current ? bringBack(current) : undoAdd(current))
 }, [isBusy, switching])
 // Takes back the card he added last, and shows again what he saw before it.
 async function undoAdd(press: Added) {
  const { card } = press, found = liveMeta(card), { added } = columnsOf(editor)
  if (!found || later(press)) return
  if (added.get() !== press) { setFeedback({ kind: 'error', text: mt('card.undoLate') }); return }
  setFeedback(null)
  setBusy(true)
  try {
   await mapRequest('take-away', press)
   await waitForProjection(editor, () => !editor.getShape(found.id), mt('board.syncTimeout'))
   added.set(undefined)
   write(card)
   showAgain()
  } catch (error) {
   if (error instanceof ProductMapRequestError && error.code === 'conflict') added.set(undefined)
   setFeedback({ kind: 'error', text: error instanceof ProductMapRequestError ? error.localizedMessage(userLocale) : mt('board.saveFailed') })
  } finally {
   if (pressed.current === press) pressed.current = undefined
   setBusy(false)
  }
 }

 // `yes` is what he saw when he agreed. Where that is no longer so, he is asked again, or the service refuses.
 async function takeCard(id: TLShapeId, yes?: Shown) {
  const info = projectedNoteMeta(editor.getShape(id))
  if (!info?.placement || locked || switching || busy.current) return
  const { line, drafts, refused } = columnsOf(editor)
  refused.set(undefined)
  const { card, board, renderedText: name } = info, seen = info.seen!, own = pageId(card) as TLPageId
  if (detailRef.current?.card === card && detailDirtyRef.current) {
   setPendingSwitch({ run: () => { closeDetail(); void takeCard(id, yes ?? { seen, words: '' }) } })
   return
  }
  const wordsUnder = () => { const form = createFormRef.current?.card; return drafts.get()[card]?.trim() || (form?.board === card ? form.text.trim() : '') }
  const words = wordsUnder()
  if (words && (words !== yes?.words || seen !== yes.seen)) {
   refused.set({ card, board, key: '', text: mt('gone.half', { name: short(name), text: short(words, 24) }), to: [], ask: { seen, words } })
   return
  }
  // Nothing more is written under a card on its way out.
  if (line.get()?.board === card) line.set(undefined)
  const { items } = columnOf(editor, board), at = items.findIndex(item => item.card === card), was = levelsOf(editor).way.get()
  const last = lastBelow.current.get(root)
  setFeedback(null)
  setBusy(true)
  // With the goal he looks at gone, he looks at the one beside it.
  if (was[1] === own) lastBelow.current.set(root, (items[at + 1] ?? items[at - 1])?.card ?? '')
  try {
   const { back } = await mapRequest('take-away', { card, seen: yes?.seen ?? seen })
   before.current = was
   columnsOf(editor).added.set(undefined)
   columnsOf(editor).gone.set({ card, name, board, at, back })
   if (words && words === wordsUnder()) { closeLine(card); if (createFormRef.current?.card.board === card) closeCreateForm() }
   if (detailRef.current?.card === card) closeDetail()
   await waitForProjection(editor, () => !editor.getShape(id), mt('board.syncTimeout'))
   syncProjectFrames(editor, board)
  } catch (error) {
   if (last) lastBelow.current.set(root, last)
   const refusal = error instanceof ProductMapRequestError ? error : undefined
   if (refusal?.code === 'held') columnsOf(editor).refused.set({ card, board, key: refusal.messageCode!, text: mt(`error.${refusal.messageCode}`, Object.fromEntries(Object.entries(refusal.params ?? {}).map(([name, value]) => [name, ['day', 'start', 'end'].includes(name) ? monthDay(String(value)) : value]))), to: refusal.to })
   else setFeedback({ kind: 'error', text: refusal?.localizedMessage(userLocale) ?? mt('board.saveFailed') })
  } finally {
   setBusy(false)
  }
 }

 async function bringBack(taken: Gone) {
  if (later(taken)) return
  setFeedback(null)
  setBusy(true)
  try {
   await mapRequest('bring-back', { back: taken.back })
   columnsOf(editor).gone.set(undefined)
   await waitForProjection(editor, () => Boolean(editor.getPage(pageId(taken.card) as TLPageId) && editor.getShape(shapeId(placementId(taken.board, taken.card)) as TLShapeId)), mt('board.syncTimeout'))
   syncProjectFrames(editor, taken.board)
   showAgain()
  } catch (error) {
   const refusal = error instanceof ProductMapRequestError ? error : undefined
   if (refusal?.messageCode?.startsWith('back-') && columnsOf(editor).gone.get() === taken) columnsOf(editor).gone.set(undefined)
   setFeedback({ kind: 'error', text: refusal?.localizedMessage(userLocale) ?? mt('board.saveFailed') })
  } finally {
   if (pressed.current === taken) pressed.current = undefined
   setBusy(false)
  }
 }
 useEffect(() => {
  const close = () => { const taken = columnsOf(editor).gone.get(); if (taken) forgetTaken(taken.back) }
  window.addEventListener('pagehide', close)
  return () => window.removeEventListener('pagehide', close)
 }, [editor])

 async function createCard(card: NewCard, column = false) {
  if (locked || switching || editor.getIsReadonly() || busy.current || !card.text.trim()) return
  setBusy(true)
  creating.current = true
  setCreateForm({ card, pending: true, column })
  try {
   const { seen } = await mapRequest('create', card)
   const createdPage = pageId(card.id) as TLPageId
   const placement = placementId(card.board, card.id)
   const createdShape = shapeId(placement) as TLShapeId
   await waitForProjection(editor, () => Boolean(editor.getPage(createdPage) &&
    projectedNoteMeta(editor.getShape(createdShape))?.placement === placement), mt('board.syncTimeout'))
   syncProjectFrames(editor, card.board)
   columnsOf(editor).added.set({ card: card.id, seen })
   columnsOf(editor).gone.set(undefined)
   before.current = levelsOf(editor).way.get()
   if (column) {
    closeLine(card.board)
    // The next thing he adds is a bet of this goal.
    if (card.board === star) { const next = [root, createdPage]; choosePages(editor, next); writeHistory(pathRef.current, 'push', next) }
    const stands = columnOf(editor, card.board).items.find(item => item.card === card.id)
    if (stands) showBox(editor, pageId(card.board) as TLPageId, stands.slot, 100)
   }
   if (createFormRef.current?.card.id === card.id) closeCreateForm()
   // In a column the card itself stands there and says 復原.
   if (!column) setFeedback({ kind: 'saved', text: mt('board.cardCreated') })
  } catch (error) {
   const response = error instanceof ProductMapRequestError ? error : null
   if (response?.code === 'capacity') {
    setCapacityRefused(true)
    if (createFormRef.current?.card.id === card.id) closeCreateForm()
   } else if (createFormRef.current?.card.id === card.id) {
    const retry = !response || response.code === 'unavailable'
    setCreateForm({
     card,
     column,
     failure: {
      retry,
      text: retry ? mt('board.createConfirmFailed') : response.localizedMessage(userLocale),
     },
    })
    if (column) return
   }
   setFeedback({ kind: 'error', text: response ? response.localizedMessage(userLocale) : mt('board.createFailed') })
  } finally {
   creating.current = false
   setBusy(false)
  }
 }

 async function toggleBetParent(targetDetail: DetailTarget, betCardId: string, outcomeCardId: string, linked: boolean): Promise<boolean> {
  if (locked || switching || busy.current || loadError) return false
  const fallback = !linked
   ? projected.find(info => info.card === betCardId && info.board !== outcomeCardId && info.placement)
   : undefined
  setBusy(true)
  setCardSaveState(betCardId, { busy: true, pendingPublish: false })
  try {
   await mapRequest('project-parent', { card: betCardId, board: outcomeCardId, linked })
   if (!linked && detailRef.current?.id === targetDetail.id && fallback?.placement) {
    setDetail({ ...targetDetail, id: shapeId(fallback.placement) as TLShapeId, board: fallback.board })
   }
   const placementShape = shapeId(placementId(outcomeCardId, betCardId)) as TLShapeId
   await waitForProjection(editor, () => linked
    ? Boolean(projectedNoteMeta(editor.getShape(placementShape))?.placement)
    : !editor.getShape(placementShape), mt('board.syncTimeout'))
   setCardSaveState(betCardId, { busy: false, pendingPublish: false })
   setFeedback({ kind: 'saved', text: mt(linked ? 'board.parentAdded' : 'board.parentRemoved') })
   return true
  } catch (error) {
   const message = error instanceof ProductMapRequestError ? error.localizedMessage(userLocale) : mt('board.parentFailed')
   const code = error instanceof ProductMapRequestError ? error.code : undefined
   setCardSaveState(betCardId, { busy: false, pendingPublish: false, error: message, code })
   setFeedback({ kind: 'error', text: message, code })
   return false
  } finally {
   setBusy(false)
  }
 }

 const reorderSiblings = useCallback(async (boardId: string, ordered: string[]) => {
  if (readonly || Boolean(loadError) || switching || busy.current) return
  setFeedback(null)
  setBusy(true)
  try {
   await mapRequest('reorder', { board: boardId, ordered })
   await waitForProjection(editor, () => ordered.every((id, index) =>
    projectedNoteMeta(editor.getShape(shapeId(placementId(boardId, id)) as TLShapeId))?.rank === index + 1), t('board.syncTimeout', undefined, localeRef.current))
   syncProjectFrames(editor, boardId)
   setFeedback({ kind: 'saved', text: t('board.rankUpdated', undefined, localeRef.current) })
  } catch (error) {
   const message = error instanceof ProductMapRequestError
    ? error.localizedMessage(localeRef.current)
    : t('board.rankFailed', undefined, localeRef.current)
   setFeedback({ kind: 'error', text: message })
  } finally {
   setBusy(false)
  }
 }, [editor, loadError, readonly, switching])

 const locked = readonly || Boolean(loadError)
 const full = atCapacity || capacityRefused
 const board = page.id === root ? star : page.id.startsWith('page:product-') ? page.id.slice('page:product-'.length) : null

 function openDetail(id: TLShapeId, field?: string, trigger?: HTMLElement | null, afterOpen?: () => void) {
  const shapeMeta = projectedNoteMeta(editor.getShape(id))
  if (!shapeMeta?.placement || loadError) return
  const performOpen = () => {
   detailTriggerRef.current = trigger ?? (document.activeElement as HTMLElement | null)
   if (matchMedia('(max-width: 700px)').matches) {
    if (leftPanel) collapsedLeftForDetailRef.current = leftPanel
    setLeftPanel(null)
    if (!window.history.state?.productMapMobileDetail) {
     window.history.pushState({ ...window.history.state, productMapMobileDetail: true }, '')
    }
   } else if (leftPanel && canvasWidthWithPanels(true, true) < 480) {
    collapsedLeftForDetailRef.current = leftPanel
    setLeftPanel(null)
   }
   setPendingSwitch(null)
   detailDirtyRef.current = false
   setFeedback(null)
   if (editor.getShape(id)?.parentId === editor.getCurrentPageId() && editor.getOnlySelectedShapeId() !== id) {
    editor.select(id)
   }
   setDetail({ id, card: shapeMeta.card, board: shapeMeta.board, field, nonce: ++detailNonce.current })
   afterOpen?.()
  }
  const current = detailRef.current
  if (current && detailDirtyRef.current) {
   const sameCardSameField = current.card === shapeMeta.card && field && current.field === field
   if (sameCardSameField) {
    setDetail({ ...current, field, nonce: ++detailNonce.current })
    afterOpen?.()
    return
   }
   setPendingSwitch({ run: performOpen })
   return
  }
  performOpen()
 }

 async function assignMilestone(project: string, card: string, milestone: string | null) {
  if (busy.current || switching || locked) return
  if (detailDirtyRef.current) {
   setFeedback({ kind: 'error', text: mt('board.resolveDirtyBeforeMilestone') })
   return
  }
  const id = shapeId(placementId(project, card)) as TLShapeId
  const info = projectedNoteMeta(editor.getShape(id))
  const projectInfo = projected.find(entry => entry.card === project && normalizeCardType(entry.cardType) === 'bet')
  if (normalizeCardType(info?.cardType) !== 'slice' || !projectInfo || !info) return
  const targetMilestone = milestone ? projectInfo.milestones?.find(value => value.id === milestone) : null
  if (milestone && !targetMilestone) return
  if ((info.milestone ?? null) === milestone) return
  setFeedback(null)
  setPendingAssignCard(card)
  try {
   const successText = targetMilestone
    ? mt('board.milestoneAssigned', { card: info.renderedText, milestone: targetMilestone.name })
    : mt('board.milestoneCleared', { card: info.renderedText })
   await saveDetail(
    { id, card, board: project, nonce: 0 },
    info,
    { milestone_id: milestone },
    { successText },
   )
  } finally {
   setPendingAssignCard(null)
  }
 }

 function startListCreate(key: string, parent: string, trigger?: HTMLElement | null) {
  if (full || locked || busy.current) return
  setPendingSwitch(null)
  setFeedback(null)
  setListCreate({ key, trigger })
  setCreateForm({ card: { id: 'card-' + crypto.randomUUID(), board: parent, text: createForm?.card.text ?? '' } })
 }

 const buildMenuActions = (
  shapeTarget: TLShapeId,
  shapeMeta: NonNullable<ReturnType<typeof projectedNoteMeta>>,
  boards: BoardPath,
  chain?: string[],
  trigger?: HTMLElement | null,
 ): MenuAction[] => {
  const targetChain = chain ?? [...boards.map(id => id === root ? star : id.replace(/^page:product-/, '')), shapeMeta.card]
  const cardType = normalizeCardType(shapeMeta.cardType)
  const childTypeKey = cardType && childTypeMap[cardType]
  const childTypeText = childTypeKey ? cardTypeLabel(childTypeKey, userLocale) : undefined
  const childIcon: MapIconName = childTypeKey === 'bet' || childTypeKey === 'slice' || childTypeKey === 'sub-slice'
   ? childTypeKey
   : 'add'
  const timeActions: MenuAction[] = cardType === 'bet'
   ? [
      { id: 'range', label: mt('menu.editRange'), icon: 'schedule', disabled: locked, run: locked ? undefined : () => openDetail(shapeTarget, 'range', trigger) },
      { id: 'appetite', label: mt('menu.editAppetite'), icon: 'workload', disabled: locked, run: locked ? undefined : () => openDetail(shapeTarget, 'appetite', trigger) },
     ]
   : cardType === 'outcome'
    ? [
       { id: 'target', label: mt('menu.editTarget'), icon: 'schedule', disabled: locked, run: locked ? undefined : () => openDetail(shapeTarget, 'target', trigger) },
       { id: 'appetite', label: mt('menu.editAppetite'), icon: 'workload', disabled: locked, run: locked ? undefined : () => openDetail(shapeTarget, 'appetite', trigger) },
      ]
    : [
       { id: 'workload', label: mt('menu.editWorkload'), icon: 'workload', disabled: locked, run: locked ? undefined : () => openDetail(shapeTarget, 'workload', trigger) },
       { id: 'batch', label: mt('menu.assignBatch'), icon: 'batch', disabled: locked, run: locked ? undefined : () => openDetail(shapeTarget, 'batch', trigger) },
      ]
  const treeOnly: MenuAction[] = viewRef.current === 'tree'
   ? [
      { id: 'focus', label: mt('focus.label'), icon: 'focus' as const, disabled: shapeMeta.card === focusCard, run: () => enterFocus(shapeMeta.card) },
      { id: 'path', label: pathActionLabel(shapeMeta.card), icon: 'path' as const, run: () => pathAction(shapeMeta.card) },
     ]
   : []
  const actions: MenuAction[] = [
   ...treeOnly,
   {
    id: 'open',
    label: mt('icon.board'),
    icon: 'board',
    run: () => {
     if (detailRef.current) {
      setDetail(null)
      setPendingSwitch(null)
      detailDirtyRef.current = false
      clearMobileDetailHistory()
     }
     if (viewRef.current !== 'board') leaveTree()
     request({ path: [...boards, pageId(shapeMeta.card) as TLPageId] })
    },
   },
   {
    id: 'text',
    label: mt('icon.text'),
    icon: 'text',
    disabled: locked,
    run: locked ? undefined : () => openDetail(shapeTarget, 'text', trigger),
   },
   ...timeActions,
   ...(cardType === 'slice' ? [{
    id: 'milestone',
    label: mt('menu.assignMilestone'),
    icon: 'milestone' as const,
    disabled: locked,
    run: locked ? undefined : () => openDetail(shapeTarget, 'assignment', trigger),
   }] : []),
   ...(cardType === 'bet' ? [
    {
     id: 'parents',
     label: mt('menu.parentOutcomes'),
     icon: 'parents' as const,
     disabled: locked,
     run: locked ? undefined : () => openDetail(shapeTarget, 'parents', trigger),
    },
    {
     id: 'milestones',
     label: mt('menu.manageMilestones'),
     icon: 'milestone' as const,
     disabled: locked,
     run: locked ? undefined : () => openDetail(shapeTarget, 'milestones', trigger),
    },
   ] : []),
   {
    id: 'add-child',
    label: childTypeText ? mt('outline.addType', { type: childTypeText }) : mt('outline.addChild'),
    icon: childIcon,
    disabled: locked || full || !childTypeKey,
    run: !locked && !full && childTypeKey ? () => {
     if (childTypeKey === 'bet' && viewRef.current === 'board' && !chain && levels.length) { openLine(shapeMeta.card); return }
     setOutlineOpen(true)
     setExpandTrigger({ chain: targetChain, nonce: ++detailNonce.current })
     startListCreate(targetChain.join('>'), shapeMeta.card, trigger)
    } : undefined,
   },
  ]
  actions.push({ id: 'take-away', label: mt('menu.takeAway'), icon: 'delete', apart: true, disabled: locked, run: locked ? undefined : () => void takeCard(shapeTarget) })
  return viewRef.current === 'tree' ? actions.filter(action => !['add-child', 'take-away'].includes(action.id)) : actions
 }

 useEffect(() => {
  if (feedback?.code?.startsWith('invalid-')) requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
 }, [feedback])

 const addUnavailable = full || switching || Boolean(createForm?.pending)
 const adding: Adding = {
  unavailable: addUnavailable,
  sending: createForm?.column ? createForm : undefined,
  open: openLine,
  write: (board, text) => { if (createForm?.column) setCreateForm(null); write(board, text) },
  put: board => {
   const text = (columnsOf(editor).drafts.get()[board] ?? '').replace(/\s+/g, ' ').trim()
   if (text) void createCard(createForm?.column ? createForm.card : { id: 'card-' + crypto.randomUUID(), board, text }, true)
  },
  cancel: board => { if (!creating.current) { if (createForm?.column) setCreateForm(null); closeLine(board) } },
 }
 const toggleLeftPanel = (targetPanel: 'list' | 'batch') => {
  setLeftPanel(prev => {
   const next = prev === targetPanel ? null : targetPanel
   collapsedLeftForDetailRef.current = null
   if (next && detailRef.current) {
    if (matchMedia('(max-width: 700px)').matches || canvasWidthWithPanels(true, true) < 480) {
     setDetail(null)
     setPendingSwitch(null)
     detailDirtyRef.current = false
    }
   }
   return next
  })
 }

 const pageTrailForBoard = (targetBoard: string): TLPageId[] => {
  if (targetBoard === star) return [root]
  const seen = new Set<string>([targetBoard])
  const chain: string[] = [targetBoard]
  let cur = targetBoard
  while (cur !== star) {
   const parentInfo = projected.find(entry => entry.card === cur && entry.placement && !seen.has(entry.board))
   if (!parentInfo) break
   seen.add(parentInfo.board)
   chain.unshift(parentInfo.board)
   cur = parentInfo.board
  }
  if (chain[0] !== star) chain.unshift(star)
  return chain.map(c => (c === star ? root : pageId(c) as TLPageId))
 }

 const knownBatches = [...new Set(projected.map(info => info.plan?.batch).filter((v): v is string => Boolean(v)))]

 const paletteCards: CommandPaletteCardItem[] = (() => {
  const seen = new Set<string>()
  const list: CommandPaletteCardItem[] = []
  for (const info of projected) {
   if (!info.placement || seen.has(info.card)) continue
   seen.add(info.card)
   const boardPage = info.board === star ? root : pageId(info.board) as TLPageId
   const boardLabel = info.board === star
    ? (editor.getPage(root)?.name ?? mt('type.star'))
    : (projected.find(p => p.card === info.board)?.renderedText ?? editor.getPage(boardPage)?.name ?? info.board)
   list.push({
    id: info.card,
    board: info.board,
    text: info.renderedText,
    cardType: normalizeCardType(info.cardType),
    boardLabel,
    pages: pageTrailForBoard(info.board),
    shapeId: shapeId(info.placement) as TLShapeId,
   })
  }
  return list
 })()

 // The board of a card that is not on the map: only what he drew on it is left.
 const withoutCard = Boolean(board && board !== star && !storeGraph.cards.has(board))
 const addTo = useValue('where a new card goes', () => addBoard(editor), [editor])
 const columnName = (of: string) => of === star ? mt('level.goals') : normalizeCardType(storeGraph.types.get(of)) === 'outcome' ? mt('level.bets') : storeGraph.cards.get(of)?.text ?? ''
 // What a new card there is, and under which card it goes.
 const newCardIn = (of: string) => {
  if (of === star) return mt('level.goals')
  const type = normalizeCardType(storeGraph.types.get(of)), child = type && childTypeMap[type]
  return mt('add.to', { kind: child === 'bet' ? mt('level.bets') : child ? cardTypeLabel(child, userLocale) : mt('add.card'), name: short(storeGraph.cards.get(of)?.text ?? '') })
 }
 const newCard = createForm && { ...createForm.card, board: addTo ?? createForm.card.board }
 const openAddForm = () => {
  if (addUnavailable || busy.current || locked || !board || withoutCard) return
  if (takesLine(editor, addTo ?? board)) { openLine(addTo ?? board); return }
  if (createForm && !listCreate) {
   if (typed()) document.getElementById('product-map-new-text')?.focus()
   else closeCreateForm()
  } else {
   setFeedback(null)
   setListCreate(null)
   setCreateForm({ card: { id: 'card-' + crypto.randomUUID(), board, text: createForm?.card.text ?? '' } })
  }
 }

 const placementOf = (card: string) => projected.find(info => info.card === card && info.placement)
 const liveMeta = (card: string) => {
  for (const record of editor.store.allRecords()) {
   if (record.typeName !== 'shape' || record.type !== 'note') continue
   const info = projectedNoteMeta(record)
   if (info?.card === card && info.placement) return { id: record.id as TLShapeId, info }
  }
  return undefined
 }
 // What the server returned for the list's writes, so neither the next write nor the list's rows depend on the canvas being current.
 const aheadRef = useRef(new Map<string, SavedRevision & { state: string }>())
 const [aheadCount, setAheadCount] = useState(0)
 const aheadOf = (card: string, canvasRevision: number) => {
  const ahead = aheadRef.current.get(card)
  return ahead && ahead.revision > canvasRevision ? ahead : undefined
 }
 const says = useValue('what the cards say', () => saysSignal(editor).get(), [editor])
 // 可直接做 is said of no card that says itself what it waits for.
 const ready = (chips: typeof treeData.chips) => Object.fromEntries(Object.entries(chips).map(([id, card]) => [id, card.startable && says[id]?.lines.length ? { ...card, startable: false } : card]))
 const listData = useMemo(() => {
  let changed = false
  const cards = treeData.model.cards.map(item => {
   const ahead = aheadRef.current.has(item.id) ? aheadOf(item.id, liveMeta(item.id)?.info.revision ?? 0) : undefined
   if (!ahead) return item
   changed = true
   return { ...item, state: ahead.state }
  })
  if (!changed) return { ...treeData, chips: ready(treeData.chips) }
  const model = { ...treeData.model, cards }
  return { ...treeData, model, chips: ready(cardChips(model) as typeof treeData.chips) }
 }, [treeData, says, aheadCount, editor])
 const revisionOfListCard = (card: string) => {
  const revision = liveMeta(card)?.info.revision ?? 0
  return aheadOf(card, revision)?.revision ?? revision
 }
 const writeCardState = async (card: string, state: string, saved?: SavedRevision): Promise<{ saved: SavedRevision; before: string | null }> => {
  const found = liveMeta(card)
  if (!found) throw new ProductMapRequestError(mt('board.saveFailed'), 'missing')
  const { id, info } = found
  const from: { text: string; revision: number; state: string | null } = saved
   ? { text: saved.text, revision: saved.revision, state: null }
   : aheadOf(card, info.revision) ?? { text: info.renderedText, revision: info.revision, state: info.state ?? null }
  const result = await mapRequest('save', {
   id, card, board: info.board, text: from.text, baseText: from.text, revision: from.revision, form: true, state, cardType: info.cardType,
  } satisfies SavePayload)
  try {
   await mapRequest('publish', result)
  } catch (error) {
   // The save persisted: the card changed even though publish failed, so the caller keeps the revision for undo.
   throw new Unpublished(error, { before: from.state, saved: result, unpublished: true })
  }
  aheadRef.current.set(card, { ...result, state })
  return { saved: result, before: from.state }
 }
 const confirmListCard = async (card: string, onWritten: () => void): Promise<Omit<Written, 'card'>> => {
  const { saved, before } = await writeCardState(card, 'person-observed')
  onWritten()
  setAheadCount(count => count + 1)
  return { before, saved }
 }
 const restoreListCard = async (entry: Written) => {
  // A save that persisted but never published is refused a write back until it is published.
  if (entry.unpublished) await mapRequest('publish', entry.saved)
  const { saved } = await writeCardState(entry.card, entry.before ?? 'not-started', entry.saved)
  setAheadCount(count => count + 1)
  return saved
 }
 // Only tells the list whether the canvas caught up; no write waits for this.
 const canvasShows = (writes: SavedRevision[]) => waitForProjection(editor,
  () => writes.every(write => (liveMeta(write.card)?.info.revision ?? 0) >= write.revision), mt('board.syncTimeout')).then(() => true, () => false)
 const selectTreeCard = (card: string | null) => {
  if (card === null) {
   setTreeSel(null)
   closeDetail()
   return
  }
  const info = placementOf(card)
  if (!info?.placement) return
  setTreeSel(card)
  openDetail(shapeId(info.placement) as TLShapeId)
 }
 const enterFocus = (card: string) => {
  if (!placementOf(card)) return
  if (focusCard === null && !targets.length) returnSelRef.current = treeSel
  else if (focusCard !== null && focusCard !== card) setFocusHist(hist => [...hist, focusCard])
  setTargets([])
  setFocusCard(card)
  selectTreeCard(card)
 }
 // 前置路徑 opens on its list: no card selected, and the targets are the whole state of the mode.
 const enterPath = (next: string[]) => {
  const cards = next.filter(card => placementOf(card))
  if (!cards.length) return
  if (focusCard === null && !targets.length) returnSelRef.current = treeSel
  if (viewRef.current !== 'tree') switchView('tree')
  setFocusCard(null)
  setFocusHist([])
  setTargets(cards)
  setTreeSel(null)
  closeDetail()
 }
 const toggleTarget = (card: string) => {
  const next = targets.includes(card) ? targets.filter(id => id !== card) : [...targets, card]
  if (next.length) enterPath(next)
  else backToTree()
 }
 const backToTree = () => {
  const sel = returnSelRef.current
  setTargets([])
  setFocusCard(null)
  setFocusHist([])
  returnSelRef.current = null
  selectTreeCard(sel)
 }
 const stepBack = () => {
  const previous = focusHist.at(-1)
  if (!previous) return
  setFocusHist(hist => hist.slice(0, -1))
  setFocusCard(previous)
  selectTreeCard(previous)
 }
 useEffect(() => {
  if (view !== 'tree' || !targets.length) return
  const timer = window.setTimeout(() => treeRef.current?.reveal(targets[targets.length - 1]), 60)
  return () => window.clearTimeout(timer)
 }, [view, targets.join('\n')])
 useEffect(() => {
  if (view !== 'tree' || !detail) return
  setTreeSel(detail.card)
 }, [view, detail?.card])
 useEffect(() => {
  if (view !== 'tree' || !treeSel) return
  // after the panel has taken its width, slide the tree just far enough to uncover the selected card
  const timer = window.setTimeout(() => treeRef.current?.reveal(treeSel), 60)
  return () => window.clearTimeout(timer)
 }, [view, treeSel])
 const canFocus = view === 'tree' && treeSel !== null && treeSel !== focusCard
 const focusSelected = () => { if (canFocus && treeSel) enterFocus(treeSel) }
 const hand = view === 'tree' && (treeTool === 'hand' || spaceHeld)
 const selectTool = () => { setPick(null); setTreeTool('select') }
 const handTool = () => { setPick(null); setTreeTool('hand') }
 const startPick = (kind: 'path' | 'focus') => { setTreeTool('select'); setPick(current => current === kind ? null : kind) }
 const focusKey = () => { if (treeSel) focusSelected(); else startPick('focus') }
 const pathKey = () => {
  if (targets.length) { if (treeSel) toggleTarget(treeSel); else startPick('path'); return }
  const card = treeSel ?? focusCard
  if (card) enterPath([card])
  else startPick('path')
 }
 const choosePick = (card: string) => {
  setPick(null)
  if (pick === 'focus') enterFocus(card)
  else toggleTarget(card)
 }
 useEffect(() => setPick(null), [view, treeSel, focusCard, targets.join('\n')])
 useEffect(() => {
  if (view === 'tree') return
  setTreeTool('select')
  setSpaceHeld(false)
 }, [view])
 const leaveTree = () => {
  viewRef.current = 'board'
  setView('board')
  setTargets([])
  setFocusCard(null)
  setFocusHist([])
  returnSelRef.current = null
 }
 // 清單 and 時間軸 cover the whiteboard: nothing on it stays open or selected behind them.
 const enterCover = (next: 'list' | 'time', start?: ListView, bet?: string) => {
  const { current } = viewRef
  setTimelineFrom([bet, detailRef.current?.card, meta?.card, ...(current === 'board' ? [...levelsOf(editor).way.get().length ? levelsOf(editor).way.get() : path].reverse().map(id => id.replace(/^page:product-/, '')) : [])].filter(card => card !== undefined))
  setListStart(start)
  closeDetail()
  setTargets([])
  setFocusCard(null)
  setFocusHist([])
  returnSelRef.current = null
  editor.selectNone()
  viewRef.current = next
  setView(next)
 }
 const showDays = (bet: string) => { timelinePlace.current.page = 'goals'; enterCover('time', undefined, bet) }
 // What the card of a taken bet opens: what was agreed, here, and its days, on the timeline.
 const [agreed, setAgreed] = useState<{ bet: string; by: HTMLElement } | null>(null)
 const overBoard = useRef<HTMLDivElement>(null)
 const agreedBet = agreed ? goalsRead.record?.bets.find(bet => bet.id === agreed.bet) : undefined
 cardDoors(editor).current = { agreed: (bet, by) => setAgreed(now => now?.bet === bet ? null : { bet, by }), days: bet => { setAgreed(null); showDays(bet) }, undo: card => { const added = columnsOf(editor).added.get(); if (added?.card === card) void undoAdd(added) }, half: openLine, asked: openAsked }
 const switchView = (next: View) => {
  if (next === viewRef.current) return
  if (next === 'list' || next === 'time') {
   enterCover(next)
   return
  }
  if (next === 'tree') {
   const carried = detailRef.current?.card ?? meta?.card ?? null
   setTreeSel(carried && placementOf(carried) ? carried : null)
   editor.selectNone()
   setView('tree')
   return
  }
  showOnBoard(viewRef.current === 'tree' ? treeSel : null)
 }
 const showOnBoard = (card: string | null) => {
  leaveTree()
  const info = card ? placementOf(card) : undefined
  if (info?.placement) goTo(pageTrailForBoard(info.board), shapeId(info.placement) as TLShapeId, true)
 }
 const pathActionLabel = (card: string) => !targets.length ? mt('path.label') : targets.includes(card) ? mt('path.removeTarget') : mt('path.addTarget')
 const pathAction = (card: string) => { if (targets.length) toggleTarget(card); else enterPath([card]) }
 const treeMenu = (card: string, trigger: HTMLElement) => {
  const info = placementOf(card)
  if (!info?.placement) return
  const placement = info.placement
  selectTreeCard(card)
  // The menu is placed beside the card, once the panel has its width and the map has slid.
  window.setTimeout(() => {
   treeRef.current?.reveal(card, true)
   const at = trigger.getBoundingClientRect()
   const detailLeft = roomRoot?.querySelector('.product-map-detail')?.getBoundingClientRect().left ?? window.innerWidth
   const x = at.right + 240 <= detailLeft - 8 ? at.right + 12 : Math.max(8, at.left - 240)
   setMenu({ id: shapeId(placement) as TLShapeId, x, y: at.top, boards: pageTrailForBoard(info.board), trigger })
  }, 80)
 }
 const setZoomStep = (delta: number) => setTreeZoom(zoom => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round((zoom + delta) * 10) / 10)))
 const agentView = useValue('product map agent view', () => editor.getDocumentSettings().meta.blueprintView as AgentView | undefined, [editor])
 // Seeded with what the room already holds, so opening the page does not replay an earlier switch.
 const appliedAtRef = useRef(agentView?.at ?? '')
 const [detailHeld, setDetailHeld] = useState(false)
 const [agentNotice, setAgentNotice] = useState<{ label: string; before: {
  view: View; treeSel: string | null; focusCard: string | null; focusHist: string[]; targets: string[];
  leftPanel: 'list' | 'batch' | null; returnSel: string | null; detail: string | null
 } } | null>(null)
 const titleOf = (card: string) => placementOf(card)?.renderedText ?? card
 const applyAgentView = ({ view: next, focus, targets: wanted }: AgentView) => {
  const cards = (focus ? [focus] : wanted).filter(card => placementOf(card))
  if ((focus || wanted.length) && !cards.length) return
  const before = { view, treeSel, focusCard, focusHist, targets, leftPanel, returnSel: returnSelRef.current, detail: detailRef.current?.card ?? null }
  let label: string
  if (next === 'list') {
   if (leftPanel !== 'list') toggleLeftPanel('list')
   label = mt('outline.aria')
  } else if (next === 'canvas') {
   switchView('board')
   label = mt('view.board')
  } else if (focus) {
   switchView('tree')
   enterFocus(focus)
   label = mt('agent.focus', { name: titleOf(focus) })
  } else if (cards.length) {
   enterPath(cards)
   label = mt('agent.path', { name: cards.map(titleOf).join(userLocale === 'zh-TW' ? '、' : ', ') })
  } else {
   switchView('tree')
   setTargets([])
   setFocusCard(null)
   setFocusHist([])
   returnSelRef.current = null
   label = mt('view.tree')
  }
  setAgentNotice({ label, before })
 }
 // 全圖 draws a card once, under one of its boards.
 const treeUnder = useMemo(() => treeSel ? compactLayout(treeData.model).positions[treeSel]?.parent : undefined, [treeData.model, treeSel])
 const shownCards = useMemo(() => drawnCards(view, { model: treeData.model, list: listData.model, record: goalsRead.record }), [view, treeData, listData, goalsRead.record])
 const report = useLooking(editor, {
  view, panel: leftPanel, detail: detail?.card ?? null,
  boards: path.map(cardOfPage), beside: levels.slice(path.length).map(cardOfPage),
  focus: view === 'tree' ? focusCard : null, targets: view === 'tree' ? targets : [],
  selected: view === 'tree' ? treeSel ? [{ card: treeSel, board: treeUnder }] : [] : covering,
 }, shownCards)
 // What a question from the whiteboard is about: the selected cards or drawings, or the whole screen.
 const chosen = useValue('chosen for a question', () => editor.getSelectedShapeIds(), [editor])
 const about = (): About => {
  const names = (id: string) => storeGraph.cards.get(id)?.text ?? id
  const kindOf = (card: string) => cardTypeLabel(normalizeCardType(storeGraph.types.get(card)), userLocale)
  const rows = chosen.flatMap(id => {
   const shape = editor.getShape(id), card = projectedNoteMeta(shape)?.card
   return !shape ? [] : card ? [{ name: names(card), kind: kindOf(card), says: <CardSays says={says[card]} locale={userLocale} /> }] : [{ name: wordsOf(editor, shape) || mt('ask.wordless'), kind: '' }]
  })
  const cards = [...new Set(selectedThings(editor, Infinity).flatMap(cardsOf))]
  const n = rows.length, boards = path.map(cardOfPage).filter(id => id !== star).map(names), kinds = new Set(rows.map(({ kind }) => kind)), kind = kinds.size === 1 ? rows[0].kind : undefined
  const what = !n ? mt('ask.screen') : kind === '' ? mt('ask.drawing') : n > 1 ? mt('ask.several', { n, kind: kind ?? '' }) : mt('ask.one', { kind: kind! })
  return {
   board: path.at(-1)!, key: chosen.join(), cards: cards.length ? cards : [cardOfPage(path.at(-1)!)], chosen: cards, what, rows,
   kind: !n ? mt('type.boardFallback') : kind || mt(kind === '' ? 'ask.yourDrawing' : 'ask.yourPick'), name: n === 1 ? rows[0].name : n ? what : boards.at(-1) ?? what,
   where: boards.join(' › '),
  }
 }
 const asking = useAsking(about, report, map)
 useEffect(() => { if (view !== 'board' || detail) asking.close() }, [view, detail])
 useEffect(() => { columnsOf(editor).marks.set(asking.marks) }, [editor, asking.marks])
 const openAsk = (show = () => asking.show()) => {
  if (detailDirtyRef.current) { setPendingSwitch({ run: () => { closeDetail(); show() } }); return }
  if (detailRef.current) closeDetail()
  show()
 }
 function openAsked(id: TLShapeId) {
  const { card } = projectedNoteMeta(editor.getShape(id))!
  openAsk(() => {
   workOn(editor, editor.getAncestorPageId(id)!)
   editor.select(id)
   asking.show(card)
  })
 }
 const agentHeld = detailHeld || createForm !== null || line !== undefined || isBusy
 useEffect(() => {
  if (!agentView || agentHeld || agentView.at <= appliedAtRef.current) return
  appliedAtRef.current = agentView.at
  applyAgentView(agentView)
 }, [agentView, agentHeld])
 const undoAgentView = () => {
  if (!agentNotice) return
  const { before } = agentNotice
  setAgentNotice(null)
  if (before.view === 'board') {
   if (viewRef.current !== 'board') leaveTree()
  } else if (before.view !== 'tree') {
   switchView(before.view)
  } else if (viewRef.current !== 'tree') {
   editor.selectNone()
   viewRef.current = 'tree'
   setView('tree')
  }
  const info = before.detail ? placementOf(before.detail) : undefined
  if (info?.placement) openDetail(shapeId(info.placement) as TLShapeId)
  else closeDetail()
  if (before.view === 'tree') {
   setTargets(before.targets)
   setFocusCard(before.focusCard)
   setFocusHist(before.focusHist)
   setTreeSel(before.treeSel)
   returnSelRef.current = before.returnSel
  }
  setLeftPanel(before.leftPanel)
 }
 const treeControls = {
  mode: view,
  set: switchView,
  zoom: {
   percent: treeZoom * 100,
   floor: treeZoom <= 1,
   ceiling: treeZoom >= MAX_ZOOM,
   zoomIn: () => setZoomStep(0.1),
   zoomOut: () => setZoomStep(-0.1),
   fit: () => { setTreeZoom(1); treeRef.current?.fit() },
   toSelection: treeSel ? () => treeRef.current?.reveal(treeSel) : undefined,
  },
  path: targets.length > 0,
  tool: { hand, select: selectTool, move: handTool },
  focus: {
   disabled: treeSel !== null && !canFocus,
   picking: pick === 'focus',
   tooltip: pick === 'focus' ? mt('pick.prompt') : treeSel && !canFocus ? mt('focus.shelfAlready') : mt('focus.shelf'),
   run: focusKey,
  },
  pathTool: {
   picking: pick === 'path',
   tooltip: pick === 'path' ? mt('pick.prompt') : !targets.length ? mt('path.shelf') : treeSel && targets.includes(treeSel) ? mt('path.shelfRemove') : mt('path.shelfAdd'),
   run: pathKey,
  },
 }

 useEffect(() => {
  if (view !== 'tree') return
  const typing = (event: KeyboardEvent) => Boolean((event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]'))
  const textField = (event: KeyboardEvent) => Boolean((event.target as HTMLElement | null)?.closest('textarea, select, [contenteditable="true"], input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="reset"])'))
  // tldraw binds F, H, V and Space; the 全圖 view owns them while it is open, so they are taken before tldraw sees them.
  const onToolKey = (event: KeyboardEvent) => {
   const key = event.key.toLowerCase()
   if (event.isComposing || (key === ' ' ? textField : typing)(event) || event.metaKey || event.ctrlKey || event.altKey) return
   const run = key === ' ' ? () => setSpaceHeld(true) : key === 'v' ? selectTool : key === 'h' ? handTool : key === 'f' ? focusKey : key === 'p' ? pathKey
    : key === 'escape' && pick ? () => setPick(null) : null
   if (!run) return
   // A popup menu or a dialog covers the drawing: Space and Esc are its own, and the letters must not reach tldraw either.
   if ((event.target as HTMLElement | null)?.closest('.map-popover, [role="menu"], [role="listbox"], [aria-modal="true"], dialog, .tlui-dialog__content')) {
    if (key !== ' ' && key !== 'escape') event.stopPropagation()
    return
   }
   event.preventDefault()
   event.stopPropagation()
   if (!event.repeat) run()
  }
  const onKeyUp = (event: KeyboardEvent) => {
   if (event.key !== ' ' || !spaceHeld) return
   event.preventDefault()
   setSpaceHeld(false)
  }
  const onBlur = () => setSpaceHeld(false)
  const onEscape = (event: KeyboardEvent) => {
   if (event.defaultPrevented || event.isComposing || event.key !== 'Escape' || typing(event)) return
   if (treeTool === 'hand') { setTreeTool('select'); return }
   if (detailRef.current) { closeDetail(); return }
   if (targets.length) { backToTree(); return }
   if (!focusCard) return
   if (focusHist.length) stepBack()
   else backToTree()
  }
  window.addEventListener('keydown', onToolKey, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', onBlur)
  window.addEventListener('keydown', onEscape)
  return () => {
   window.removeEventListener('keydown', onToolKey, true)
   window.removeEventListener('keyup', onKeyUp, true)
   window.removeEventListener('blur', onBlur)
   window.removeEventListener('keydown', onEscape)
  }
 })

 const paletteCommands: CommandPaletteCommandItem[] = [
  {
   id: 'path-selected',
   label: treeSel ? mt('cmd.pathSelected', { action: pathActionLabel(treeSel) }) : mt('path.label'),
   icon: 'path',
   shortcut: 'P',
   disabled: view !== 'tree',
   run: pathKey,
  },
  {
   id: 'tool-hand',
   label: mt('tree.handName'),
   icon: 'move',
   shortcut: 'H',
   disabled: view !== 'tree',
   run: handTool,
  },
  {
   id: 'tool-select',
   label: mt('icon.select'),
   icon: 'select',
   shortcut: 'V',
   disabled: view !== 'tree',
   run: selectTool,
  },
  {
   id: 'view-tree',
   label: mt('cmd.viewTree'),
   icon: 'tree',
   disabled: view === 'tree',
   run: () => switchView('tree'),
  },
  {
   id: 'view-time',
   label: mt('cmd.viewTime'),
   icon: 'time',
   disabled: view === 'time',
   run: () => switchView('time'),
  },
  {
   id: 'view-board',
   label: mt('cmd.viewBoard'),
   icon: 'canvas',
   disabled: view === 'board',
   run: () => switchView('board'),
  },
  {
   id: 'focus-selected',
   label: mt('cmd.focusSelected'),
   icon: 'focus',
   shortcut: 'F',
   disabled: !canFocus,
   run: focusSelected,
  },
  {
   id: 'toggle-list',
   label: mt('cmd.toggleList'),
   icon: 'list',
   run: () => toggleLeftPanel('list'),
  },
  {
   id: 'toggle-batch',
   label: mt('cmd.toggleBatch'),
   icon: 'batch',
   run: () => toggleLeftPanel('batch'),
  },
  {
   id: 'add-slice',
   label: mt('cmd.addSlice'),
   icon: 'add',
   disabled: locked || addUnavailable || !board || withoutCard,
   run: openAddForm,
  },
  {
   id: 'go-star',
   label: mt('cmd.goStar'),
   icon: 'home',
   disabled: path.length <= 1,
   run: () => request({ path: [root] }),
  },
  {
   id: 'toggle-grid',
   label: mt('cmd.toggleGrid'),
   icon: 'prefs',
   shortcut: "⌃'",
   run: () => editor.updateInstanceState({ isGridMode: !editor.getInstanceState().isGridMode }),
  },
  {
   id: 'switch-language',
   label: mt('cmd.switchLanguage', { lang: userLocale === 'zh-TW' ? LANGUAGE_OPTIONS[1].label : LANGUAGE_OPTIONS[0].label }),
   icon: 'prefs',
   run: () => editor.user.updateUserPreferences({ locale: userLocale === 'zh-TW' ? 'en' : 'zh-tw' }),
  },
 ]

 const goToCard = (pages: BoardPath, id: TLShapeId) => {
  const path = pages.length ? pages : [root]
  const info = projectedNoteMeta(editor.getShape(id))
  showShapes(path, info && normalizeCardType(info.cardType) !== 'slice' ? [...path, pageId(info.card) as TLPageId] : path, [id])
 }
 const showShapes = (path: BoardPath, way: BoardPath, ids: TLShapeId[]) => {
  const zoom = Math.min(editor.getZoomLevel(), 0.85)
  request({ path, way })
  setTimeout(() => {
   const bounds = Box.Common(ids.flatMap(id => editor.getShapePageBounds(id) ?? []))
   if (!ids.length || editor.getShape(ids[0])?.parentId !== editor.getCurrentPageId()) return
   editor.select(...ids)
   if (!levelsOf(editor).levels().length) editor.zoomToBounds(bounds, { targetZoom: zoom, animation: { duration: 200 } })
   else if (!editor.getViewportPageBounds().contains(bounds)) editor.centerOnPoint(bounds.center)
  }, 150)
 }

 const selectCardFromPalette = (targetCard: CommandPaletteCardItem) => {
  if (detailRef.current && detailRef.current.card !== targetCard.id) {
   setDetail(null)
   setPendingSwitch(null)
   detailDirtyRef.current = false
  }
  if (viewRef.current === 'tree') {
   selectTreeCard(targetCard.id)
   return
  }
  goToCard(targetCard.pages, targetCard.shapeId)
 }

 // The server patches the room document on success, which redraws both views; '' means the map changed.
 const editDependency = async (action: 'depend' | 'undepend', link: Link, me?: string) => {
  try {
   await mapRequest(action, link)
   return ''
  } catch (error) {
   return refusalLine(error, link, treeData.model.cards, userLocale, me)
  }
 }

 // On a 白板 the open panel follows the canvas selection, so going to the card is enough.
 const selectRelated = (card: string) => {
  const item = paletteCards.find(entry => entry.id === card)
  if (!item) return
  if (viewRef.current === 'tree') selectTreeCard(card)
  else goTo(item.pages.length ? item.pages : [root], item.shapeId, true)
 }

 useLayoutEffect(() => {
  const cardActions = selection && meta && meta.placement && !switching && !createForm
   ? buildMenuActions(selection.id, meta, path)
   : undefined
  const breadcrumbPath = path[0] === root ? path : [root, ...path]
  const breadcrumbs = breadcrumbPath.map((crumbId, index) => {
   const isHome = crumbId === root
   const cardKey = isHome ? star : crumbId.replace(/^page:product-/, '')
   const cardInfo = isHome ? undefined : projected.find(info => info.card === cardKey)
   const pageName = editor.getPage(crumbId)?.name
   return {
    id: crumbId,
    label: isHome ? (pageName ?? mt('type.star')) : (cardInfo?.renderedText ?? pageName ?? cardKey),
    cardType: normalizeCardType(cardInfo?.cardType),
    isHome,
    run: () => request({ path: breadcrumbPath.slice(0, index + 1) }),
   }
  })
  const selectedWorkload = selection && meta && meta.placement
   ? formatWorkloadDisplay(cardWorkloadInfo(storeGraph.cards, storeGraph.children, storeGraph.types, meta.card), meta.cardType, userLocale)
   : undefined
  productMapControls(editor).set({
   add: !locked && board && !withoutCard ? {
    unavailable: addUnavailable, full, expanded: Boolean(createForm && !listCreate) || line !== undefined,
    open: openAddForm,
    where: columnName(addTo ?? board),
    what: newCardIn(addTo ?? board),
   } : undefined,
   ask: view === 'board' ? { word: mt('ask.about', { what: about().what }), open: asking.open, run: () => asking.open ? asking.close() : openAsk() } : undefined,
   card: selection && meta ? {
    id: selection.id,
    summary: selectedWorkload?.hasValue ? { compact: selectedWorkload.text, full: selectedWorkload.full } : undefined,
    open: target ? () => request({ path: [...path, target] }) : undefined,
    detail: meta.placement && !switching && !createForm ? () => {
     editor.menus.clearOpenMenus()
     openDetail(selection.id)
    } : undefined,
    menuActions: cardActions,
    more: meta.placement ? (x: number, y: number, trigger: HTMLElement) => {
     setMenu({ id: selection.id, x, y, boards: path, trigger })
    } : undefined,
   } : undefined,
   back: page.id !== root && (!levels.length || levels.length > 3) ? {
    name: editor.getPage(previous)?.name ?? mt('board.previousBoardFallback'),
    run: () => request({ path: path.length > 1 ? path.slice(0, -1) : [root] }),
   } : undefined,
   breadcrumbs: levels.length && levels.length <= 3 ? undefined : breadcrumbs,
   search: {
    query: searchQuery,
    setQuery: setSearchQuery,
   },
   outline: { open: outlineOpen, toggle: () => toggleLeftPanel('list') },
   view: treeControls,
   batch: {
    open: batchOpen,
    toggle: () => toggleLeftPanel('batch'),
    error: batchSettingsError,
    knownBatches,
    onSave: saveBatchSettings,
   },
   commandPalette: {
    open: commandPaletteOpen,
    setOpen: setCommandPaletteOpen,
    cards: paletteCards,
    commands: paletteCommands,
    onSelectCard: selectCardFromPalette,
   },
   locateUnlinked: unlinked ? {
    count: unlinked,
    run: () => {
     const bounds = editor.getShapePageBounds(orphanHeading)
     if (bounds) editor.zoomToBounds({ x: bounds.x, y: bounds.y, w: 300, h: 335 }, { targetZoom: 0.9, inset: 20 })
    },
   } : undefined,
  })
 })

 const roomRoot = editor.getContainer().closest('.product-map-room')
 const canvasRoot = editor.getContainer().closest('.product-map-canvas')
 const closeOutline = () => {
  setLeftPanel(null)
  requestAnimationFrame(() => roomRoot?.querySelector<HTMLElement>('[data-testid="product-map.outline"]')?.focus())
 }
 const closeBatch = () => {
  setLeftPanel(null)
  requestAnimationFrame(() => roomRoot?.querySelector<HTMLElement>('[data-testid="product-map.batch"]')?.focus())
 }

 const goTo = (next: TLPageId[], select?: TLShapeId, keepOutline = false) => {
  if (select && (busy.current || creating.current)) return
  if (viewRef.current === 'list' || viewRef.current === 'time') leaveTree()
  if (viewRef.current === 'tree') {
   const card = select ? projectedNoteMeta(editor.getShape(select))?.card : undefined
   if (card) { selectTreeCard(card); return }
   leaveTree()
  }
  if (!keepOutline && matchMedia('(max-width: 700px)').matches) setOutlineOpen(false)
  if (select) goToCard(next, select)
  else request({ path: next.length ? next : [root] })
 }

 const rowShape = (chain: string[]) => shapeId(placementId(chain.at(-2)!, chain.at(-1)!)) as TLShapeId
 const rowPages = (chain: string[]) => chain.slice(0, -1).map(id => (id === star ? root : pageId(id) as TLPageId))
 const selectedMenu = menu && projectedNoteMeta(editor.getShape(menu.id))

 const sliceOwner = normalizeCardType(detailMeta?.cardType) === 'slice'
  ? projected.find(info => info.card === detailMeta?.card &&
     projected.some(parent => parent.card === info.board && normalizeCardType(parent.cardType) === 'bet'))?.board
  : undefined
 const ownerMilestones = projected.find(info => info.card === sliceOwner)?.milestones ?? []
 const progress = (milestoneId: string) => {
  const slices = projected.filter(info => info.board === detailMeta?.card && normalizeCardType(info.cardType) === 'slice' && info.milestone === milestoneId)
  return slices.sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map(info => statusForId(storeGraph, info.card, userLocale))
 }

 const rowCreate: OutlineCreate | null = listCreate && createForm ? {
  key: listCreate.key,
  text: createForm.card.text,
  pending: createForm.pending,
  error: createForm.failure?.text,
  update: text => setCreateForm({ card: { ...createForm.card, text } }),
  submit: () => void createCard(createForm.card),
  cancel: closeCreateForm,
 } : null

 const allOutcomes = (() => {
  const seen = new Set<string>()
  const items: { id: string; text: string; rank: number }[] = []
  for (const info of projected) {
   if (normalizeCardType(info.cardType) !== 'outcome' || !info.placement || seen.has(info.card)) continue
   seen.add(info.card)
   items.push({ id: info.card, text: info.renderedText, rank: info.rank ?? Infinity })
  }
  return items.sort((a, b) => a.rank - b.rank).map(({ id, text }) => ({ id, text }))
 })()
 const detailParentIds = normalizeCardType(detailMeta?.cardType) === 'bet'
  ? [...new Set(projected.filter(info => info.card === detailMeta?.card && info.placement).map(info => info.board))]
  : []
 const detailWorkloadInfo = detailMeta
  ? cardWorkloadInfo(storeGraph.cards, storeGraph.children, storeGraph.types, detailMeta.card)
  : { kind: 'leaf' as const, workload: undefined }

 const activeDetailSave: DetailSaveState = {
  ...((detailMeta && detailSaveByCard[detailMeta.card]) ?? { busy: false, pendingPublish: false }),
  busy: isBusy || Boolean(detailMeta && detailSaveByCard[detailMeta.card]?.busy),
 }

 const closeMenu = (restoreFocus = false) => {
  const trigger = menu?.trigger
  setMenu(null)
  if (restoreFocus) requestAnimationFrame(() => { if (trigger?.isConnected) trigger.focus() })
 }

 const clearFeedbackCallback = useCallback(() => setFeedback(null), [])
 const reorderSiblingsRef = useRef(reorderSiblings)
 reorderSiblingsRef.current = reorderSiblings
 const assignMilestoneRef = useRef(assignMilestone)
 assignMilestoneRef.current = assignMilestone
 // An undo or a redo of a move is a move like any other: it goes to the map, and the board shows what the map says.
 const replayMove = useRef((_place: Parameters<Parameters<typeof guardCards>[1]>[0]) => {})
 replayMove.current = ({ board, card, rank, milestone }) => {
  const siblings = editor.getSortedChildIdsForParent(pageId(board) as TLPageId).map(id => projectedNoteMeta(editor.getShape(id))).filter(info => info !== undefined).filter(info => info.placement).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))
  const now = siblings.find(info => info.card === card)
  if (!now) return
  if ((now.milestone ?? null) !== milestone) { void assignMilestone(board, card, milestone); return }
  const ordered = siblings.map(info => info.card).filter(id => id !== card)
  ordered.splice((rank ?? ordered.length + 1) - 1, 0, card)
  void reorderSiblings(board, ordered)
 }
 useEffect(() => guardCards(editor, place => replayMove.current(place)), [editor])
 const handleBoardReorder = useCallback((boardId: string, ordered: string[]) => {
  void reorderSiblingsRef.current(boardId, ordered)
 }, [])
 const handleAssign = useCallback((project: string, card: string, milestone: string | null) => {
  void assignMilestoneRef.current(project, card, milestone)
 }, [])
 const updateLiveCanvasDrag = useCallback((next: LiveCanvasDrag | null) => {
  setLiveCanvasDrag(prev => {
   if (prev === next) return prev
   if (!prev || !next) return next
   if (
    prev.board === next.board &&
    prev.card === next.card &&
    prev.targetIndex === next.targetIndex &&
    prev.currentIndex === next.currentIndex &&
    prev.inSlotColumn === next.inSlotColumn &&
    prev.sticky === next.sticky &&
    prev.outOfBounds === next.outOfBounds &&
    prev.milestoneId === next.milestoneId
   ) {
    return prev
   }
   return next
  })
 }, [])

 const taking: Taking = {
  undo: gone => void bringBack(gone),
  yes: ({ card, board, ask }) => void takeCard(shapeId(placementId(board, card)) as TLShapeId, ask),
  lead: ({ card, board, key, to }: Refused) => {
   const name = short(storeGraph.cards.get(to[0])?.text ?? ''), own = shapeId(placementId(board, card)) as TLShapeId
   if (/^held-(bet|piece)/.test(key)) {
    const trail = pageTrailForBoard(card), ids = to.map(id => shapeId(placementId(card, id)) as TLShapeId)
    return to.length === 1 ? { label: mt('gone.see', { name }), run: () => goToCard(trail, ids[0]) }
     : { label: mt(key.startsWith('held-bet') ? 'gone.seeBets' : 'gone.seePieces', { n: to.length }), run: () => showShapes(trail, trail, ids) }
   }
   if (/^held-(taken|agreed)/.test(key)) return { label: mt('card.agreed'), run: by => setAgreed({ bet: to[0], by }) }
   if (key === 'held-days') return { label: mt('menu.editRange'), run: () => openDetail(own, 'range') }
   if (key === 'held-shared' && storeGraph.types.get(card) === 'bet') return { label: mt('menu.parentOutcomes'), run: () => openDetail(own, 'parents') }
   if (key === 'held-ideas') return { label: mt(to.length === 1 ? 'gone.seeIdea' : 'gone.seeIdeas', { n: to.length }), run: () => { Object.assign(timelinePlace.current, { page: 'ideas', ideas: to }); switchView('time') } }
   const other = key === 'held-link' ? placementOf(to[0]) : undefined
   return other?.placement ? { label: mt('gone.see', { name }), run: () => goToCard(pageTrailForBoard(other.board), shapeId(other.placement!) as TLShapeId) } : { label: mt('gone.known') }
  },
 }
 // Said in its column; where that is not on the screen, with the other notices.
 const outOfSight = useValue('taken or kept card out of sight', () => {
  const { gone, refused } = columnsOf(editor)
  const here = (at?: { board: string; card: string }) => view === 'board' && at !== undefined && (levels.length ? levels.includes(pageId(at.board) as TLPageId) : at.board === board) && !projected.find(info => info.card === at.board)?.milestones?.length
  return { gone: Boolean(gone.get()) && !here(gone.get()), refused: Boolean(refused.get()) && !here(refused.get()) }
 }, [editor, view, levels, board, storeGraph])

 const metaWarningText = formatWarningInfo(meta?.warning, userLocale)

 return <MapLocaleProvider locale={userLocale}>
  {canvasRoot && createPortal(<MapLocaleProvider locale={userLocale}>
   {(levels.length ? levels.map(cardOfPage) : [board]).map(level => <Fragment key={level}>
    {level && <LevelHeading editor={editor} board={level}>
     <BesideColumns editor={editor} board={level} open={alone => request(withoutCard ? { path: [root] } : { path: levels.length ? levels.slice(0, levels.findIndex(id => cardOfPage(id) === level) + 1) : path, alone })} />
     {level === star && line !== star && !locked && takesLine(editor, star) && <AddButton editor={editor} board={star} adding={adding} />}
    </LevelHeading>}
    <ProductMapMindMap
     editor={editor}
     board={level}
     readonly={locked}
     busy={isBusy}
     onReorder={handleBoardReorder}
     onClearFeedback={clearFeedbackCallback}
     onDragPreview={updateLiveCanvasDrag}
     gone={<GoneLine editor={editor} taking={taking} />}
     held={<HeldNote editor={editor} taking={taking} />}
     left={<LeftLine editor={editor} open={page => request({ path: [page], alone: true })} />}
     add={level && !locked && <AddLine editor={editor} board={level} name={storeGraph.cards.get(level)?.text ?? ''} adding={adding} />}
    />
    <ProductMapMilestoneFrames
     editor={editor}
     board={level}
     readonly={locked}
     busy={isBusy}
     pendingAssignCard={pendingAssignCard}
     onAssign={handleAssign}
     onReorder={handleBoardReorder}
     onClearFeedback={clearFeedbackCallback}
     onDragPreview={updateLiveCanvasDrag}
     onOpenMilestones={(projectBoardId, trigger) => {
      const placement = projected.find(info => info.card === projectBoardId && info.placement)
      if (placement?.placement) openDetail(shapeId(placement.placement) as TLShapeId, 'milestones', trigger)
     }} />
   </Fragment>)}
  </MapLocaleProvider>, canvasRoot)}

  {roomRoot && createPortal(<MapLocaleProvider locale={userLocale}>
   <ProductMapOutline editor={editor} selected={detail?.card ?? meta?.card} board={board ?? undefined} go={goTo} open={outlineOpen}
    onClose={closeOutline} create={rowCreate} add={startListCreate} readonly={locked} full={full}
    query={searchQuery} onClearQuery={() => setSearchQuery('')}
    onAssign={handleAssign}
    onClearFeedback={clearFeedbackCallback}
    onReorder={handleBoardReorder}
    expandTrigger={expandTrigger}
    liveCanvasDrag={liveCanvasDrag}
    detail={(chain, trigger) => {
     const id = rowShape(chain)
     const syncPages = rowPages(chain)
     const syncCanvas = matchMedia('(max-width: 700px)').matches ? undefined : () => goTo(syncPages, id, true)
     openDetail(id, undefined, trigger, syncCanvas)
    }}
    menu={(chain, x, y, trigger) => setMenu({ id: rowShape(chain), x, y, boards: rowPages(chain), chain, trigger })} />

   <ProductMapBatchPanel
    editor={editor}
    open={batchOpen}
    readonly={locked}
    knownBatches={knownBatches}
    error={batchSettingsError}
    onSave={saveBatchSettings}
    onClose={closeBatch}
   />

   {detail && detailMeta && <ProductMapDetail key={detail.card}
    item={{
     id: detail.id,
     card: detailMeta.card,
     board: detailMeta.board,
     text: detailMeta.renderedText,
     state: detailMeta.state,
     rank: detailMeta.rank,
     parts: [...storeGraph.children.get(detailMeta.card) ?? []].map(id => cardStatus(storeGraph.cards, storeGraph.children, id)),
     hasChildren: (storeGraph.children.get(detailMeta.card)?.size ?? 0) > 0,
     cardType: detailMeta.cardType,
     plan: detailMeta.plan,
     milestone: detailMeta.milestone,
     milestones: detailMeta.milestones,
     warning: detailMeta.warning,
    }}
    parents={detailParents}
    parentIds={detailParentIds}
    allOutcomes={allOutcomes}
    ownerMilestones={ownerMilestones}
    progress={progress}
    statusSummary={statusSegments(storeGraph, detailMeta.card, userLocale)}
    workloadInfo={detailWorkloadInfo}
    knownBatches={knownBatches}
    batchSettings={batchSettings}
    readonly={locked}
    initialField={detail.field}
    fieldNonce={detail.nonce}
    saveState={activeDetailSave}
    dirtyRef={detailDirtyRef}
    onSave={change => saveDetail(detail, detailMeta, change)}
    onToggleParent={(outcomeCardId, linked) => toggleBetParent(detail, detailMeta.card, outcomeCardId, linked)}
    onRetryPublish={() => { void retryDetailPublish(detailMeta.card, detail.id) }}
    onRefresh={() => { void refreshFromFile(detailMeta.card) }}
    onOpenBatchSettings={() => {
     setBatchSettingsError('')
     toggleLeftPanel('batch')
    }}
    onClearError={() => {
     if (detailSaveByCard[detailMeta.card]?.error && !detailSaveByCard[detailMeta.card]?.pendingPublish) {
      setCardSaveState(detailMeta.card, { busy: false, pendingPublish: false })
     }
    }}
    chips={<CardSays says={says[detailMeta.card]} locale={userLocale} />}
    relations={<CardRelations model={treeData.model} chips={treeData.chips} types={treeData.types} card={detailMeta.card} locale={userLocale}
     readonly={locked} subtreeOf={view === 'tree' && detailMeta.card === focusCard ? focusCard : null} onSelect={selectRelated}
     onDepend={(link, me) => editDependency('depend', link, me)} onUndepend={(link, me) => editDependency('undepend', link, me)} />}
    treeActions={view === 'tree' ? <section aria-label={mt('view.onTreeAria')}>
     <h3>{mt('view.onTree')}</h3>
     <div className="product-map-detail-buttons">
      <MapButton icon="focus" data-testid="product-map.detail-focus" disabled={detailMeta.card === focusCard}
       title={detailMeta.card === focusCard ? mt('focus.shelfAlready') : undefined}
       onClick={() => enterFocus(detailMeta.card)}>{mt('focus.label')}</MapButton>
      <MapButton icon="path" data-testid="product-map.detail-path" onClick={() => pathAction(detailMeta.card)}>{pathActionLabel(detailMeta.card)}</MapButton>
     </div>
    </section> : undefined}
    backLink={view === 'tree' && targets.length > 0
     ? <button type="button" className="tt-link tt-backlink" data-testid="tech-tree.back-to-path" onClick={closeDetail}>{mt('path.backToList')}</button>
     : undefined}
    onHold={setDetailHeld}
    onClose={closeDetail} />}

   {asking.open && !detail && view === 'board' && <AskPanel asking={asking} about={about()} onClose={asking.close} />}

   {view === 'tree' && targets.length > 0 && !detail && <ProductMapPathPanel model={treeData.model} chips={listData.chips} says={says} types={treeData.types}
    targets={targets} locale={userLocale} onSelect={card => { selectTreeCard(card) }} />}

   <ProductMapCommandPalette
    open={commandPaletteOpen}
    cards={paletteCards}
    commands={paletteCommands}
    cardAction={{ label: pathActionLabel, run: card => pathAction(card.id) }}
    onSelectCard={selectCardFromPalette}
    onClose={() => setCommandPaletteOpen(false)}
   />

   {pendingSwitch && <MapPanel role="dialog" aria-modal="false" aria-label={mt('board.unsavedDialogAria')} className="product-map-switch-guard">
    <span>{mt('board.unsavedSwitchPrompt')}</span>
    <MapButton variant="primary" size="sm" onClick={() => { setPendingSwitch(null); pendingSwitch.run() }}>{mt('board.discardAndSwitch')}</MapButton>
    <MapButton size="sm" onClick={() => setPendingSwitch(null)}>{mt('board.keepEditing')}</MapButton>
   </MapPanel>}

   {menu && selectedMenu && <ProductMapMenu x={menu.x} y={menu.y} close={restoreFocus => closeMenu(restoreFocus)}
    actions={buildMenuActions(menu.id, selectedMenu, menu.boards, menu.chain, menu.trigger)} />}
  </MapLocaleProvider>, roomRoot)}

  {roomRoot && view === 'list' && <BlueprintList target={roomRoot} onSelected={setCovering} model={listData.model} chips={listData.chips} locale={userLocale} readonly={locked} start={listStart} ideas={goalsRead.record ? keptIdeas(goalsRead.record) : undefined} onTimeline={page => { timelinePlace.current.page = page; switchView('time') }}
   write={confirmListCard} restore={restoreListCard} canvasShows={canvasShows} revisionOf={revisionOfListCard} onShowOnBoard={showOnBoard} clearBoardFeedback={clearFeedbackCallback} />}

  {canvasRoot && agreedBet && view === 'board' && createPortal(<div className="gt-over" ref={overBoard}>
   <GoalsBet key={agreedBet.id} bet={agreedBet} goals={goalsRead.record!.goals.filter(goal => goal.bets.includes(agreedBet.id))} mt={(key, values) => t(key as Parameters<typeof t>[0], values, userLocale)} main={overBoard} opener={agreed!.by} onClose={() => setAgreed(null)}>
    <button type="button" className="gt-link" onClick={() => showDays(agreedBet.id)}>{mt('card.days')}</button>
   </GoalsBet></div>, canvasRoot)}
  {roomRoot && view === 'time' && <GoalsTimeline target={roomRoot} read={goalsRead} locale={userLocale} counts={viewCounts(listRows(listData.model, listData.chips))}
   place={timelinePlace.current} from={timelineFrom} onOpenBet={bet => goTo(pageTrailForBoard(bet))} onShowOnBoard={showOnBoard} onList={start => enterCover('list', start)} onSelected={setCovering} />}

  {roomRoot && view === 'tree' && <TechTreeView ref={treeRef} target={roomRoot} model={treeData.model} says={says} types={treeData.types} ranks={treeData.ranks}
   locale={userLocale} selected={treeSel} focus={focusCard} zoom={treeZoom} onZoom={setTreeZoom}
   onSelect={selectTreeCard} onFocus={enterFocus} onBack={backToTree} onStep={stepBack} canStep={focusHist.length > 0} onMenu={treeMenu}
   targets={targets} onToggleTarget={toggleTarget} readonly={locked}
   onLink={link => editDependency('depend', link)} onUnlink={link => editDependency('undepend', link)}
   hand={hand} pick={pick} onPick={choosePick} onTogglePick={() => startPick('path')} onCancelPick={() => setPick(null)} />}

  <section aria-label={mt('board.noticesAria')} className="product-map-notices map-shared-surface">
   {metaWarningText && <span role="alert" className="product-map-warning">⚠ {metaWarningText}</span>}
   {empty && view !== 'tree' && view !== 'time' && !loadError && <span>{mt('board.empty')}</span>}
   {readonly && <span>{mt('board.readonly')}</span>}
   {loadError && <div role="alert">{loadError} <MapButton size="sm" onClick={reload}>{mt('board.retryOpen')}</MapButton></div>}
   {agentNotice && <div role="status" className="product-map-edit" data-testid="product-map.agent-notice">
    <span>{mt('agent.switched', { name: agentNotice.label })}</span>
    <MapButton size="sm" data-testid="product-map.agent-undo" onClick={undoAgentView}>{mt('agent.undo')}</MapButton>
    <MapButton variant="ghost" size="sm" icon="close" aria-label={mt('agent.dismiss')} title={mt('agent.dismiss')} onClick={() => setAgentNotice(null)} />
   </div>}
   {full && !loadError && <span id="product-map-full" role="status">{mt('board.capacityReached', { limit: pageLimit })}</span>}
   {createForm && !createForm.column && newCard && !listCreate && !locked && <form id="product-map-create" className="product-map-edit product-map-create" onSubmit={event => {
    event.preventDefault()
    if (!createForm.failure || createForm.failure.retry) void createCard(newCard)
   }} onKeyDown={event => {
    if (event.key === 'Escape' && !creating.current && !event.nativeEvent.isComposing) {
     event.stopPropagation()
     closeCreateForm()
    }
   }}>
    <label htmlFor="product-map-new-text" data-testid="product-map.add-where">{mt('chrome.addIn', { where: columnName(newCard.board) })}</label>
    <MapInput id="product-map-new-text" autoFocus value={createForm.card.text}
     readOnly={Boolean(createForm.pending || createForm.failure)}
     onChange={event => setCreateForm({ card: { ...createForm.card, text: event.currentTarget.value } })} />
    <MapButton type="submit" variant="primary" size="sm" disabled={Boolean(switching || createForm.pending ||
     createForm.failure?.retry === false || !createForm.card.text.trim())}>
     {createForm.pending ? mt('outline.adding') : createForm.failure?.retry ? mt('board.retryCreate') : mt('board.confirmCreate')}
    </MapButton>
    <MapButton size="sm" disabled={createForm.pending} onClick={closeCreateForm}>{mt('outline.cancel')}</MapButton>
    {createForm.failure && <div role="alert" className="product-map-feedback error">{createForm.failure.text}</div>}
   </form>}
   {!asking.open && asking.held && <HeldQuestion asking={asking} />}
   {outOfSight.gone && <GoneLine editor={editor} taking={taking} />}
   {outOfSight.refused && <HeldNote editor={editor} taking={taking} />}
   {feedback && <span key={`${feedback.kind}:${feedback.text}`} role={feedback.kind === 'error' ? 'alert' : 'status'} className={`product-map-feedback map-toast ${feedback.kind}`}>{feedback.text}{feedback.kind !== 'saving' && <span className="map-toast-countdown" />}</span>}
   {intent && <div role="dialog" aria-modal="false" aria-label={mt('board.leaveDialogAria')} className="product-map-edit">
    <span>{committedMapRef.current.size > 0 ? mt('board.leavePendingPublishPrompt') : mt('board.leaveUnsavedPrompt')}</span>
    {committedMapRef.current.size > 0
     ? <MapButton variant="primary" size="sm" disabled={isBusy} onClick={() => {
        for (const [card, pending] of committedMapRef.current.entries()) {
         void retryDetailPublish(card, pending.id)
        }
       }}>{mt('detail.retryPublish')}</MapButton>
     : <MapButton variant="primary" size="sm" disabled={isBusy} onClick={() => {
        setDetail(null)
        setPendingSwitch(null)
        detailDirtyRef.current = false
        completeIntent(intent)
       }}>{mt('board.discardAndLeave')}</MapButton>}
    <MapButton size="sm" onClick={() => {
     if ('confirm' in intent) intent.confirm(false)
     setIntent(null)
    }}>{mt('board.stayHere')}</MapButton>
   </div>}
  </section>
 </MapLocaleProvider>
}
