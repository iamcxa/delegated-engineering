import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useValue, type Editor, type TLPageId, type TLShapeId } from 'tldraw'
import {
 cardWorkloadInfo, normalizeCardType, orphanShapeId, pageId, placementId, projectedNoteMeta, star,
 type CardPlan, shapeId,
} from '../../lib/product-map.mjs'
import { cardTypeLabel, formatWarningInfo, type ProjectedWarning } from '../../lib/product-map-labels.mjs'
import { formatWorkloadDisplay, readProjectedStoreGraph, statusSegments, statusForId, StatusBar } from './product-map-note-tools'
import {
 MapButton, MapCount, MapEmpty, MapInput, MapPanel, MapPanelHeader, MapPill, MapPopover,
 MapRow, MapSelect, MapTypeIcon, useMapLocale, useMapT,
} from './ProductMapUI'
import type { LiveCanvasDrag } from './ProductMapFrames'
import { SharedParentsBadge } from './SharedParentsBadge'

type Details = {
 warning?: ProjectedWarning | string
 cardType?: string
 plan?: CardPlan
 milestones?: { id: string; name: string; target_day?: string }[]
 milestone?: string
 rank?: number
}

type Graph = {
 details: Map<string, Details>
 ranks: Map<string, number>
 unplaced: string[]
 text: Map<string, string>
 state: Map<string, string>
 children: Map<string, string[]>
 parents: Map<string, string[]>
 storeGraph: ReturnType<typeof readProjectedStoreGraph>
}

type Go = (path: TLPageId[], select?: TLShapeId) => void

export type OutlineCreate = {
 key: string
 text: string
 pending?: boolean
 error?: string
 update: (text: string) => void
 submit: () => void
 cancel: () => void
}

type DragSession = {
 key: string
 card: string
 cardType?: string
 parent: string
 group: string
 groupIds: string[]
 rowEl: HTMLElement
}

type Screen = {
 create: OutlineCreate | null
 add: (key: string, parent: string, trigger?: HTMLElement | null) => void
 detail: (chain: string[], trigger?: HTMLElement | null) => void
 openMilestones: (chain: string[], trigger?: HTMLElement | null) => void
 menu: (chain: string[], x: number, y: number, trigger?: HTMLElement | null) => void
 visible: (id: string, chain: string[]) => boolean
 filtering: boolean
 readonly: boolean
 full: boolean
 sort: string
 hasProjectMilestones: (parentId: string) => boolean
 startDrag: (session: DragSession) => void
 hoverRow: (info: { key: string; card: string; parent: string; group: string; rowEl: HTMLElement; clientY: number }) => boolean
 showAssignCue: (text: string) => void
 clearAssignCue: () => void
 dragLabel: () => string
 dragParent: () => string | undefined
 dragGroup: () => string | undefined
 resetReorderPreview: () => void
 clearDrag: () => void
 commitDrop: () => void
 clearFeedback: () => void
 onAssign: (parent: string, card: string, milestone: string | null) => void
 reorderGroup: (parent: string, groupIds: string[], fromId: string, toId: string, position: 'before' | 'after') => void
}

const childType: Record<string, string> = {
 outcome: 'bet',
 bet: 'slice',
 slice: 'sub-slice',
 'sub-slice': 'sub-slice',
}

function CreateRow({ create, type }: { create: OutlineCreate; type?: string }) {
 const mt = useMapT()
 const locale = useMapLocale()
 const typeText = type ? cardTypeLabel(type, locale) : undefined
 return <form className="product-map-create-row" aria-label={typeText ? mt('outline.addType', { type: typeText }) : mt('outline.addChild')}
  onSubmit={event => { event.preventDefault(); create.submit() }}>
  {type === 'slice' && <span className="product-map-create-destination">{mt('outline.createDestinationHint')}</span>}
  <MapInput placeholder={typeText ? mt('outline.createTypePlaceholder', { type: typeText }) : mt('outline.createPlaceholder')} aria-label={mt('outline.createAria')} autoFocus required readOnly={create.pending}
   value={create.text}
   onChange={event => create.update(event.currentTarget.value)}
   onKeyDown={event => {
    if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
     event.preventDefault()
     event.stopPropagation()
     create.cancel()
    }
   }} />
  <MapButton type="submit" variant="primary" size="sm" icon="add" disabled={create.pending || !create.text.trim()}>{create.pending ? mt('outline.adding') : mt('outline.addConfirm')}</MapButton>
  <MapButton size="sm" icon="close" disabled={create.pending} onClick={create.cancel}>{mt('outline.cancel')}</MapButton>
  {create.error && <span role="alert" className="product-map-create-error">{create.error}</span>}
 </form>
}

const boardPage = (card: string) => (card === star ? 'page:page' : pageId(card)) as TLPageId

export function readOutlineGraph(editor: Editor): Graph {
 const text = new Map<string, string>([[star, editor.getPage('page:page' as TLPageId)?.name ?? '']])
 const details = new Map<string, Details>()
 const ranks = new Map<string, number>()
 const unplaced: string[] = []
 const state = new Map<string, string>()
 const children = new Map<string, string[]>()
 const parents = new Map<string, string[]>()
 const add = (map: Map<string, string[]>, key: string, value: string) => {
  const list = map.get(key) ?? []
  if (!list.includes(value)) map.set(key, [...list, value])
 }
 for (const shape of editor.store.allRecords()) {
  if (shape.typeName !== 'shape' || shape.type !== 'note') continue
  const meta = projectedNoteMeta(shape)
  if (!meta) continue
  details.set(meta.card, meta as Details)
  text.set(meta.card, meta.renderedText)
  if (!meta.placement) {
   unplaced.push(meta.card)
   continue
  }
  if (meta.rank !== undefined) ranks.set(placementId(meta.board, meta.card), meta.rank)
  state.set(meta.card, meta.state ?? 'unset')
  add(children, meta.board, meta.card)
  add(parents, meta.card, meta.board)
 }
 for (const [board, list] of children) {
  list.sort((a, b) => (ranks.get(placementId(board, a)) ?? Infinity) - (ranks.get(placementId(board, b)) ?? Infinity))
 }
 const storeGraph = readProjectedStoreGraph(editor)
 return { text, state, children, parents, details, ranks, unplaced, storeGraph }
}

function chainsUp(graph: Graph, card: string, seen: string[] = []): string[][] {
 if (card === star) return [[star]]
 const up = (graph.parents.get(card) ?? []).filter(p => !seen.includes(p))
 if (!up.length) return [[card]]
 return up.flatMap(p => chainsUp(graph, p, [...seen, card]).map(chain => [...chain, card]))
}

function jumpTo(go: Go, chain: string[]) {
 const card = chain[chain.length - 1], board = chain[chain.length - 2]
 if (board === undefined) return go([boardPage(star)], card === star ? undefined : orphanShapeId(card) as TLShapeId)
 go(chain.slice(0, -1).map(boardPage), shapeId(placementId(board, card)) as TLShapeId)
}

function focusChain(graph: Graph, selected?: string, board?: string) {
 if (!selected) return undefined
 if (graph.unplaced.includes(selected)) return [selected]
 const chains = chainsUp(graph, selected)
 return chains.find(chain => chain[chain.length - 2] === board) ?? chains[0]
}

function focusSet(chain?: string[]) {
 const keys = new Set<string>()
 if (chain) for (let i = 2; i <= chain.length; i++) keys.add(chain.slice(0, i).join('>'))
 return keys
}

function Node({ graph, chain, groupIds, groupKey, go, current, expanded, toggle, screen }: {
 graph: Graph
 chain: string[]
 groupIds: string[]
 groupKey: string
 go: Go
 current?: string
 expanded: Set<string>
 toggle: (key: string) => void
 screen: Screen
}) {
 const mt = useMapT()
 const locale = useMapLocale()
 const card = chain[chain.length - 1]
 const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)
 const pressed = useRef(false)
 const clearPress = () => {
  if (press.current) clearTimeout(press.current.timer)
  press.current = null
 }
 useEffect(() => clearPress, [])
 const parentCard = chain[chain.length - 2] ?? star
 const key = chain.join('>')
 const depth = Math.max(0, chain.length - 2)
 const showGripSlot = screen.sort === 'manual' && !screen.filtering && !screen.readonly
 const sortLocale = locale === 'zh-TW' ? 'zh-Hant' : 'en'
 const sortChildren = (first: string, second: string) => {
  if (screen.sort === 'name') {
   return (graph.text.get(first) ?? first).localeCompare(graph.text.get(second) ?? second, sortLocale)
  }
  return 0
 }
 const kids = (graph.children.get(card) ?? []).filter(k => !chain.includes(k)).sort(sortChildren)
 const open = screen.filtering || expanded.has(key)
 const info = graph.details.get(card)
 const normalizedType = normalizeCardType(info?.cardType)
 const issues = normalizedType === 'bet' ? kids.filter(id => normalizeCardType(graph.details.get(id)?.cardType) === 'slice') : []
 const nonIssues = kids.filter(id => !issues.includes(id))
 const groups = [...(info?.milestones ?? []), { id: '', name: mt('frames.unassigned'), target_day: undefined }]
 const type = normalizedType && childType[normalizedType]
 const typeLabel = type ? cardTypeLabel(type, locale) : undefined
 const parentNames = (graph.parents.get(card) ?? []).map(id => graph.text.get(id) ?? id)
 const canAssignMilestone = normalizedType === 'slice' && screen.hasProjectMilestones(parentCard)
 const draggable = screen.sort === 'manual' && !screen.filtering && !screen.readonly && Boolean(normalizedType) &&
  (groupIds.length > 1 || canAssignMilestone)
 const workloadInfo = cardWorkloadInfo(graph.storeGraph.cards, graph.storeGraph.children, graph.storeGraph.types, card)
 const workload = formatWorkloadDisplay(workloadInfo, normalizedType, locale)
 const warningText = formatWarningInfo(info?.warning, locale)

 if (!screen.visible(card, chain)) return null

 const renderChild = (id: string, siblings: string[], childGroup: string) => (
  <Node key={id} graph={graph} chain={[...chain, id]} groupIds={siblings} groupKey={childGroup}
   go={go} current={current} expanded={expanded} toggle={toggle} screen={screen} />
 )

 const moveKeyboard = (delta: -1 | 1, button: HTMLButtonElement) => {
  const index = groupIds.indexOf(card)
  const targetIndex = index + delta
  if (index < 0 || targetIndex < 0 || targetIndex >= groupIds.length) return
  screen.reorderGroup(parentCard, groupIds, card, groupIds[targetIndex], delta < 0 ? 'before' : 'after')
  requestAnimationFrame(() => {
   button.closest('.product-map-outline')?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)
    ?.closest('.probe-row')?.querySelector<HTMLButtonElement>('.product-map-drag-grip')?.focus()
  })
 }

 return <div className="tree-row" data-depth={depth} data-layer={normalizedType ?? 'unplaced'}>
  <MapRow className="probe-row" selected={key === current}
   data-board={parentCard}
   data-card={card}
   data-group={groupKey}
   style={{ '--ia-depth': depth } as CSSProperties}
   onDragOver={event => {
    if (!draggable) return
    if (screen.hoverRow({
     key, card, parent: parentCard, group: groupKey,
     rowEl: event.currentTarget, clientY: event.clientY,
    })) {
     event.preventDefault()
     event.stopPropagation()
     event.dataTransfer.dropEffect = 'move'
    }
   }}
   onDrop={event => {
    if (!draggable) return
    event.preventDefault()
    event.stopPropagation()
    screen.commitDrop()
   }}>
   {showGripSlot && (draggable ? <MapButton variant="ghost" size="sm" icon="list-order" className="product-map-drag-grip" draggable
    aria-label={mt('outline.dragGripAria', { card: graph.text.get(card) ?? card })}
    title={mt('outline.dragGripTitle')}
    onDragStart={event => {
     const rowEl = event.currentTarget.closest('.probe-row') as HTMLElement | null
     if (!rowEl) return
     screen.clearFeedback()
     event.dataTransfer.setData('text/plain', key)
     if (normalizedType === 'slice') event.dataTransfer.setData('text/x-product-issue:' + parentCard.toLowerCase(), card)
     event.dataTransfer.effectAllowed = 'move'
     screen.startDrag({ key, card, cardType: normalizedType, parent: parentCard, group: groupKey, groupIds, rowEl })
    }}
    onDragEnd={() => screen.clearDrag()}
    onKeyDown={event => {
     if (event.key === 'ArrowUp') { event.preventDefault(); moveKeyboard(-1, event.currentTarget) }
     else if (event.key === 'ArrowDown') { event.preventDefault(); moveKeyboard(1, event.currentTarget) }
    }} /> : <span className="product-map-drag-grip-slot" aria-hidden="true" />)}
   {kids.length > 0
    ? <MapButton variant="ghost" size="sm" className="probe-chevron" aria-expanded={open} aria-label={graph.text.get(card)}
       onClick={() => toggle(key)}>{open ? '▾' : '▸'}</MapButton>
    : <span className="probe-chevron" aria-hidden="true" />}
   <button type="button" className={'product-map-outline-row' + (key === current ? ' is-current' : '')}
    data-key={key} aria-current={key === current ? 'true' : undefined}
    onPointerDown={event => {
     pressed.current = false
     if (event.pointerType !== 'touch' || !normalizedType) return
     const { clientX: x, clientY: y, currentTarget: trigger } = event
     clearPress()
     press.current = { x, y, timer: setTimeout(() => {
      pressed.current = true
      screen.menu(chain, x, y, trigger)
     }, 500) }
    }}
    onPointerMove={event => {
     if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 8) clearPress()
    }}
    onPointerUp={clearPress} onPointerCancel={clearPress}
    onClick={event => {
     if (pressed.current) { pressed.current = false; return }
     if (normalizedType) screen.detail(chain, event.currentTarget)
     else jumpTo(go, chain)
    }}
    onContextMenu={event => {
     if (!normalizedType) return
     clearPress()
     event.preventDefault()
     screen.menu(chain, event.clientX, event.clientY, event.currentTarget)
    }}>
    <MapTypeIcon type={normalizedType} />
    <span className="probe-row-text">
     <span className="name" title={graph.text.get(card)}>{graph.text.get(card) ?? card}</span>
     {warningText && <span role="alert" className="product-map-warning" title={warningText}>⚠ {warningText}</span>}
     {workload.hasValue && <span className="probe-plan" data-over-appetite={workload.over ? 'true' : undefined} title={workload.full}>{workload.text}</span>}
    </span>
    <StatusBar segments={statusSegments(graph.storeGraph, card, locale)} />
   </button>
   <SharedParentsBadge parents={parentNames} className="product-map-outline-shared" />
   {!screen.readonly && typeLabel && <MapButton variant="ghost" size="sm" icon="add" className="product-map-row-action"
    disabled={screen.full} aria-label={mt('outline.addType', { type: typeLabel })} title={mt('outline.addType', { type: typeLabel })}
    onClick={event => screen.add(key, card, event.currentTarget)} />}
   {normalizedType && <MapButton variant="ghost" size="sm" icon="more" className="product-map-row-action product-map-row-menu"
    aria-label={mt('outline.cardActions')} title={mt('outline.cardActions')} onClick={event => {
     const button = event.currentTarget
     const rect = button.getBoundingClientRect()
     screen.menu(chain, rect.left, rect.bottom, button)
    }} />}
  </MapRow>
  {screen.create?.key === key && <CreateRow create={screen.create} type={type} />}
  {open && <div className="probe-children">
   {nonIssues.map(id => renderChild(id, nonIssues, `${card}:other`))}
   {groups.map(group => {
    const members = issues.filter(id => {
     const milestone = graph.details.get(id)?.milestone
     return group.id ? milestone === group.id : !milestone || !info?.milestones?.some(item => item.id === milestone)
    })
    const visibleMembers = members.filter(id => screen.visible(id, [...chain, id]))
    if (screen.filtering && !visibleMembers.length) return null
    if (!members.length && !group.id && !(info?.milestones?.length && issues.length)) return null
    const targetGroupKey = `${card}:ms:${group.id}`
    return <div className="probe-milestone" data-milestone={group.id ? 'named' : 'none'} key={group.id || 'unassigned'}
     style={{ '--ia-depth': depth + 1 } as CSSProperties}>
     <h3 data-drop-group={group.id}
      onDragOver={event => {
       if (screen.readonly) return
       const heading = event.currentTarget
       if (!event.dataTransfer.types.includes('text/x-product-issue:' + card.toLowerCase())) return
       if (screen.dragParent() && screen.dragParent() !== card) return
       if (screen.dragGroup() === targetGroupKey) return
       event.preventDefault()
       event.stopPropagation()
       event.dataTransfer.dropEffect = 'move'
       screen.resetReorderPreview()
       const cue = group.id
        ? mt('outline.assignToMilestoneCue', { card: screen.dragLabel(), milestone: group.name })
        : mt('outline.unassignMilestoneCue', { card: screen.dragLabel() })
       heading.dataset.dropReady = 'true'
       heading.dataset.dropLabel = cue
       screen.showAssignCue(cue)
      }}
      onDragLeave={event => {
       if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
        delete event.currentTarget.dataset.dropReady
        delete event.currentTarget.dataset.dropLabel
        screen.clearAssignCue()
       }
      }}
      onDrop={event => {
       delete event.currentTarget.dataset.dropReady
       delete event.currentTarget.dataset.dropLabel
       const issueId = event.dataTransfer.getData('text/x-product-issue:' + card.toLowerCase())
       if (!issueId || !issues.includes(issueId)) return
       event.preventDefault()
       event.stopPropagation()
       screen.clearDrag()
       screen.onAssign(card, issueId, group.id || null)
      }}>
      {group.id ? <>
       <MapButton variant="ghost" className="ia-milestone-heading-btn"
        onClick={event => screen.openMilestones(chain, event.currentTarget)}>
        <span className="product-map-milestone-label">
         <MapTypeIcon type="milestone" className="product-map-milestone-icon" />
         <span className="product-map-milestone-name">{group.name}</span>
        </span>
       </MapButton>
       <StatusBar segments={members.map(id => statusForId(graph.storeGraph, id, locale))} />
      </> : <>
       <span>{group.name}</span>
       <StatusBar segments={members.map(id => statusForId(graph.storeGraph, id, locale))} />
      </>}
     </h3>
     {members.map(id => renderChild(id, members, targetGroupKey))}
    </div>
   })}
  </div>}
 </div>
}

export function ProductMapOutline({
 editor, selected, board, go, open, onClose, create, add, detail, menu,
 readonly, full, onReorder, onAssign, onClearFeedback, expandTrigger,
 query, onClearQuery, liveCanvasDrag,
}: {
 editor: Editor
 selected?: string
 board?: string
 go: Go
 open: boolean
 onClose: () => void
 create: OutlineCreate | null
 add: (key: string, parent: string, trigger?: HTMLElement | null) => void
 detail: (chain: string[], trigger?: HTMLElement | null, field?: string) => void
 menu: (chain: string[], x: number, y: number, trigger?: HTMLElement | null) => void
 readonly: boolean
 full: boolean
 onReorder: (board: string, ordered: string[]) => void
 onAssign: Screen['onAssign']
 onClearFeedback: () => void
 expandTrigger?: { chain: string[]; nonce: number } | null
 query: string
 onClearQuery: () => void
 liveCanvasDrag?: LiveCanvasDrag | null
}) {
 const mt = useMapT()
 const locale = useMapLocale()
 const graph = useValue('product map outline', () => readOutlineGraph(editor), [editor])
 const found = focusChain(graph, selected, board)
 const [pinned, setPinned] = useState<string[] | undefined>(found)
 const chain = found ?? pinned
 const [expanded, setExpanded] = useState<Set<string>>(() => focusSet(chain))
 const [type, setType] = useState('')
 const [unscheduled, setUnscheduled] = useState(false)
 const [milestone, setMilestone] = useState('')
 const [sort, setSort] = useState('manual')
 const [filterOpen, setFilterOpen] = useState(false)
 const panel = useRef<HTMLElement>(null)
 const bodyRef = useRef<HTMLDivElement>(null)
 const dropLineRef = useRef<HTMLDivElement>(null)
 const dragCueRef = useRef<HTMLDivElement>(null)
 const filterButtonRef = useRef<HTMLButtonElement>(null)
 const dragRef = useRef<DragSession | null>(null)
 const overRef = useRef<{ key: string; card: string; position: 'before' | 'after' } | null>(null)

 useEffect(() => {
  if (!found) return
  setPinned(found)
  setExpanded(previous => {
   const next = new Set([...previous, ...focusSet(found)])
   return previous.size === next.size && [...next].every(key => previous.has(key)) ? previous : next
  })
 }, [found?.join('>')])

 useEffect(() => {
  if (!board || board === star) return
  const boardChain = focusChain(graph, board)
  if (!boardChain?.length) return
  const chainKey = boardChain.join('>')
  setExpanded(previous => {
   if (previous.has(chainKey)) return previous
   return new Set([...previous, ...focusSet(boardChain), chainKey])
  })
 }, [board])

 useEffect(() => {
  if (!expandTrigger) return
  onClearQuery()
  setType('')
  setUnscheduled(false)
  setMilestone('')
  setExpanded(previous => new Set([...previous, ...focusSet(expandTrigger.chain), expandTrigger.chain.join('>')]))
 }, [expandTrigger?.nonce])

 useEffect(() => {
  if (open && !dragRef.current) panel.current?.querySelector('.is-current')?.scrollIntoView({ block: 'nearest' })
 }, [selected, open, expanded])

 useEffect(() => {
  if (!filterOpen) return
  const closeOutside = (event: MouseEvent) => {
   const target = event.target as HTMLElement | null
   if (filterOpen && !target?.closest('.product-map-filter-menu')) setFilterOpen(false)
  }
  document.addEventListener('mousedown', closeOutside)
  return () => document.removeEventListener('mousedown', closeOutside)
 }, [filterOpen])

 const toggle = (key: string) => setExpanded(previous => {
  const next = new Set(previous)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
 })

 const milestoneOptions = [...graph.details.entries()]
  .filter(([, info]) => normalizeCardType(info.cardType) === 'bet' && info.milestones?.length)
  .flatMap(([projectId, info]) => (info.milestones ?? []).map(item => ({
   id: item.id,
   name: item.name,
   label: `${graph.text.get(projectId) ?? projectId} · ${item.name}`,
  })))

 const filtering = Boolean(query.trim() || type || unscheduled || milestone)
 const activeFilterCount = (type ? 1 : 0) + (unscheduled ? 1 : 0) + (milestone ? 1 : 0)
 const clearFilters = () => {
  onClearQuery()
  setType('')
  setUnscheduled(false)
  setMilestone('')
 }

 useEffect(() => {
  if (dragRef.current) return
  const body = bodyRef.current
  const line = dropLineRef.current
  if (!body || !line) return
  if (
   !open ||
   sort !== 'manual' ||
   filtering ||
   !liveCanvasDrag ||
   liveCanvasDrag.outOfBounds ||
   liveCanvasDrag.targetIndex === liveCanvasDrag.currentIndex
  ) {
   line.hidden = true
   return
  }
  const boardEsc = CSS.escape(liveCanvasDrag.board)
  const groupSel = liveCanvasDrag.milestoneId !== undefined
   ? `[data-group="${CSS.escape(`${liveCanvasDrag.board}:ms:${liveCanvasDrag.milestoneId}`)}"]`
   : ''
  const scopeContainer = liveCanvasDrag.board === star
   ? body
   : body.querySelector<HTMLElement>(`.probe-row[data-card="${boardEsc}"]`)?.closest('.tree-row')?.querySelector<HTMLElement>(':scope > .probe-children')
  const allRows = scopeContainer
   ? [...scopeContainer.querySelectorAll<HTMLElement>(`.probe-row[data-board="${boardEsc}"]${groupSel}`)]
   : []
  const others = allRows.filter(row => row.dataset.card !== liveCanvasDrag.card)
  const bodyRect = body.getBoundingClientRect()
  if (!others.length) {
   const heading = liveCanvasDrag.milestoneId !== undefined
    ? scopeContainer?.querySelector<HTMLElement>(`h3[data-drop-group="${CSS.escape(liveCanvasDrag.milestoneId)}"]`)
    : null
   if (!heading) {
    line.hidden = true
    return
   }
   line.style.top = `${heading.getBoundingClientRect().bottom - bodyRect.top + body.scrollTop - 1.5}px`
   line.hidden = false
   return
  }
  const idx = Math.max(0, Math.min(liveCanvasDrag.targetIndex, others.length))
  const top = idx < others.length
   ? others[idx].getBoundingClientRect().top - bodyRect.top + body.scrollTop - 1.5
   : others[others.length - 1].getBoundingClientRect().bottom - bodyRect.top + body.scrollTop - 1.5
  line.style.top = `${top}px`
  line.hidden = false
 }, [
  open, sort, filtering,
  liveCanvasDrag?.board, liveCanvasDrag?.card, liveCanvasDrag?.targetIndex,
  liveCanvasDrag?.currentIndex, liveCanvasDrag?.outOfBounds, liveCanvasDrag?.milestoneId,
 ])

 function visible(id: string, currentChain: string[]): boolean {
  const item = graph.details.get(id)
  const itemType = normalizeCardType(item?.cardType)
  const hasScheduleOrWorkload = Boolean(item?.plan?.workload_minutes || item?.plan?.appetite_minutes || item?.plan?.batch || item?.plan?.start || item?.plan?.target_day)
  const matches = (!query.trim() || (graph.text.get(id) ?? '').toLowerCase().includes(query.trim().toLowerCase())) &&
   (!type || itemType === type) &&
   (!unscheduled || !hasScheduleOrWorkload) &&
   (!milestone || item?.milestone === milestone)
  return matches || (graph.children.get(id) ?? []).some(child => !currentChain.includes(child) && visible(child, [...currentChain, child]))
 }

 const reorderGroup = (parent: string, groupIds: string[], fromId: string, toId: string, position: 'before' | 'after') => {
  if (fromId === toId) return
  const allChildren = [...(graph.children.get(parent) ?? [])]
  const nextGroup = [...groupIds]
  const fromIndex = nextGroup.indexOf(fromId)
  const toIndex = nextGroup.indexOf(toId)
  if (fromIndex < 0 || toIndex < 0) return
  nextGroup.splice(fromIndex, 1)
  const adjustedTo = nextGroup.indexOf(toId)
  const insertAt = position === 'after' ? adjustedTo + 1 : adjustedTo
  nextGroup.splice(insertAt, 0, fromId)
  let groupCursor = 0
  const ordered = allChildren.map(id => groupIds.includes(id) ? nextGroup[groupCursor++] : id)
  onReorder(parent, ordered)
 }

 const sortLocale = locale === 'zh-TW' ? 'zh-Hant' : 'en'
 const roots = [...(graph.children.get(star) ?? [])].sort((a, b) => {
  if (sort === 'name') return (graph.text.get(a) ?? a).localeCompare(graph.text.get(b) ?? b, sortLocale)
  return 0
 })

 const visibleRoots = roots.filter(id => visible(id, [star, id]))
 const visibleUnplaced = graph.unplaced.filter(id => visible(id, [id]))

 const resetReorderPreview = () => {
  overRef.current = null
  if (dropLineRef.current) dropLineRef.current.hidden = true
  if (dragCueRef.current) {
   dragCueRef.current.hidden = true
   dragCueRef.current.textContent = ''
  }
 }

 const showAssignCue = (text: string) => {
  if (dragCueRef.current) {
   dragCueRef.current.textContent = text
   dragCueRef.current.hidden = false
  }
 }

 const clearAssignCue = () => {
  if (dragCueRef.current) {
   dragCueRef.current.hidden = true
   dragCueRef.current.textContent = ''
  }
 }

 const clearDrag = () => {
  dragRef.current?.rowEl.removeAttribute('data-dragging')
  dragRef.current = null
  for (const el of panel.current?.querySelectorAll<HTMLElement>('[data-drop-ready]') ?? []) {
   delete el.dataset.dropReady
   delete el.dataset.dropLabel
  }
  resetReorderPreview()
 }

 const startDrag = (session: DragSession) => {
  clearDrag()
  dragRef.current = session
  session.rowEl.setAttribute('data-dragging', 'true')
 }

 const hoverRow = ({ key, card, parent, group, rowEl, clientY }: {
  key: string; card: string; parent: string; group: string; rowEl: HTMLElement; clientY: number
 }) => {
  const drag = dragRef.current
  if (!drag || drag.key === key || drag.parent !== parent || drag.group !== group) return false
  const rect = rowEl.getBoundingClientRect()
  const position: 'before' | 'after' = clientY - rect.top < rect.height / 2 ? 'before' : 'after'
  const body = bodyRef.current
  if (body && dropLineRef.current) {
   const bodyRect = body.getBoundingClientRect()
   const top = (position === 'before' ? rect.top : rect.bottom) - bodyRect.top + body.scrollTop - 1.5
   dropLineRef.current.style.top = `${top}px`
   dropLineRef.current.hidden = false
  }
  if (dragCueRef.current) {
   const dragParentLabel = (drag.parent === star ? graph.text.get(star) || mt('type.star') : graph.text.get(drag.parent)) ?? mt('type.star')
   const overCardLabel = graph.text.get(card) ?? ''
   dragCueRef.current.textContent = mt(
    position === 'before' ? 'outline.reorderBeforeCue' : 'outline.reorderAfterCue',
    { parent: dragParentLabel, target: overCardLabel },
   )
   dragCueRef.current.hidden = false
  }
  overRef.current = { key, card, position }
  return true
 }

 const commitDrop = () => {
  const drag = dragRef.current
  const over = overRef.current
  clearDrag()
  if (!drag || !over || drag.key === over.key) return
  const fromCard = drag.key.split('>').at(-1)!
  reorderGroup(drag.parent, drag.groupIds, fromCard, over.card, over.position)
 }

 const screen: Screen = {
  create,
  add,
  detail: (chainArg, trigger) => detail(chainArg, trigger),
  openMilestones: (chainArg, trigger) => detail(chainArg, trigger, 'milestones'),
  menu,
  visible,
  filtering,
  readonly,
  full,
  sort,
  hasProjectMilestones: parentId => (graph.details.get(parentId)?.milestones?.length ?? 0) > 0,
  startDrag,
  hoverRow,
  showAssignCue,
  clearAssignCue,
  dragLabel: () => graph.text.get(dragRef.current?.card ?? '') ?? mt('outline.selectedSliceFallback'),
  dragParent: () => dragRef.current?.parent,
  dragGroup: () => dragRef.current?.group,
  resetReorderPreview,
  clearDrag,
  commitDrop,
  clearFeedback: onClearFeedback,
  onAssign,
  reorderGroup,
 }

 return <MapPanel ref={panel} className="product-map-outline probe-outline probe-left" aria-label={mt('outline.aria')} hidden={!open}
  onKeyDown={event => {
   if (event.key === 'Escape' && !event.defaultPrevented && !filterOpen && !create && !event.nativeEvent.isComposing) {
    event.stopPropagation()
    onClose()
   }
  }}>
  <div className="outline-top">
   <MapPanelHeader
    title={<strong>{mt('outline.title')}</strong>}
    actions={<MapButton variant="ghost" icon="close" className="map-control-icon" aria-label={mt('outline.closeAria')} onClick={onClose} />}
   />
   <div className="product-map-outline-filters">
    <div className="product-map-outline-toolbar">
     {!readonly && <MapButton size="sm" icon="outcome" disabled={full} onClick={event => add('root', star, event.currentTarget)}>{mt('outline.addRoot')}</MapButton>}
     <div className="product-map-filter-menu">
      <MapButton ref={filterButtonRef} size="sm" icon="filter" className="ia-filter-trigger" aria-expanded={filterOpen}
       aria-pressed={activeFilterCount > 0}
       onClick={() => setFilterOpen(value => !value)}>
       {activeFilterCount > 0 ? mt('outline.filterCount', { count: activeFilterCount }) : mt('outline.filter')}
      </MapButton>
      {filterOpen && <MapPopover className="product-map-filter-fields" role="dialog" aria-label={mt('outline.filterDialogAria')}
       onClose={() => { setFilterOpen(false); filterButtonRef.current?.focus() }}>
       <div className="ia-filter-group" role="group" aria-label={mt('legend.types')}>
        <span className="ia-filter-label">{mt('legend.types')}</span>
        <div className="ia-filter-options">
         {[{ value: '', label: mt('outline.all') }, ...['outcome', 'bet', 'slice', 'sub-slice'].map(v => ({ value: v, label: cardTypeLabel(v, locale) }))].map(opt => (
          <MapButton key={opt.value || 'all'} size="sm" aria-pressed={type === opt.value}
           onClick={() => setType(opt.value)}>{opt.label}</MapButton>
         ))}
        </div>
       </div>
       <div className="ia-filter-group">
        <MapButton role="switch" aria-checked={unscheduled} className="ia-switch-row"
         onClick={() => setUnscheduled(value => !value)}>
         <span className="ia-check-box" aria-hidden="true">{unscheduled ? '✓' : ''}</span>
         <span>{mt('outline.onlyUnscheduled')}</span>
        </MapButton>
       </div>
       {milestoneOptions.length > 0 && <div className="ia-filter-group" role="group" aria-label={mt('type.milestone')}>
        <span className="ia-filter-label">{mt('type.milestone')}</span>
        <div className="ia-filter-options ia-filter-options-stack">
         {[{ id: '', label: mt('outline.all') }, ...milestoneOptions].map(opt => (
          <MapButton key={opt.id || 'all-ms'} size="sm" aria-pressed={milestone === opt.id}
           onClick={() => setMilestone(opt.id)}>{opt.label}</MapButton>
         ))}
        </div>
       </div>}
       <div className="ia-filter-footer">
        {activeFilterCount > 0 && <MapButton size="sm" onClick={() => { setType(''); setUnscheduled(false); setMilestone('') }}>{mt('outline.reset')}</MapButton>}
        <MapButton size="sm" onClick={() => { setFilterOpen(false); filterButtonRef.current?.focus() }}>{mt('outline.done')}</MapButton>
       </div>
      </MapPopover>}
     </div>
     <MapSelect
      value={sort}
      onChange={setSort}
      icon="sort"
      label={mt('outline.sortLabel')}
      popoverLabel={mt('outline.sortPopoverAria')}
      className="ia-sort-menu"
      popoverClassName="ia-sort-popover"
      options={[
       { value: 'manual', label: mt('outline.sortManual') },
       { value: 'name', label: mt('outline.sortName') },
      ]}
     />
    </div>
    {(query.trim() || type || unscheduled || milestone) && <div className="product-map-filter-chips">
     {query.trim() && <MapPill icon="search" onClick={onClearQuery}>{mt('outline.searchChip', { query: query.trim() })}</MapPill>}
     {type && <MapPill onClick={() => setType('')}>{cardTypeLabel(type, locale)} ×</MapPill>}
     {unscheduled && <MapPill onClick={() => setUnscheduled(false)}>{mt('outline.unscheduledChip')}</MapPill>}
     {milestone && <MapPill onClick={() => setMilestone('')}>{milestoneOptions.find(item => item.id === milestone)?.label ?? milestone} ×</MapPill>}
    </div>}
   </div>
  </div>
  <div ref={bodyRef} className="probe-body" data-has-grip={sort === 'manual' && !filtering && !readonly ? 'true' : undefined}
   onDragOver={event => {
    if (dragRef.current) {
     event.preventDefault()
     event.dataTransfer.dropEffect = 'move'
    }
   }}
   onDrop={event => {
    if (dragRef.current) {
     event.preventDefault()
     commitDrop()
    }
   }}>
   <div ref={dropLineRef} className="product-map-drop-line" hidden aria-hidden="true" />
   {create?.key === 'root' && <CreateRow create={create} type="outcome" />}
   {create?.key === 'menu' && <CreateRow create={create} />}
   {roots.map(k => <Node key={k} graph={graph} chain={[star, k]} groupIds={roots} groupKey="star:roots"
    go={go} current={chain?.join('>')} expanded={expanded} toggle={toggle} screen={screen} />)}
   {graph.unplaced.length > 0 && visibleUnplaced.length > 0 && <section className="probe-unplaced">
    <h2>{mt('outline.unplacedTitle')} <small>{mt('outline.unplacedSub')}</small></h2>
    {graph.unplaced.map(k => <Node key={k} graph={graph} chain={[k]} groupIds={[]} groupKey="unplaced"
     go={go} current={chain?.join('>')} expanded={expanded} toggle={toggle} screen={screen} />)}
   </section>}
   {filtering && visibleRoots.length === 0 && visibleUnplaced.length === 0 && (
    <MapEmpty
     className="product-map-outline-empty"
     text={mt('outline.emptyFiltered')}
     action={<MapButton onClick={clearFilters}>{mt('outline.clearFilters')}</MapButton>}
    />
   )}
  </div>
  <div ref={dragCueRef} role="status" className="product-map-drag-cue" hidden />
 </MapPanel>
}
