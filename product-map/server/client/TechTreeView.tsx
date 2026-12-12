import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import {
 cardChips, compactLayout, focusLayout, pathHighlight, COMPACT_GAP, COMPACT_MAX_W, COMPACT_MIN_W, PAD,
 type Chips, type CompactPoint, type Lane,
} from '../../lib/tech-tree.mjs'
import { containmentPath, dependencyRoutes, laneRoutes, roundedPath, type Box } from '../../lib/tech-tree-lines.mjs'
import { t } from '../../lib/product-map-labels.mjs'
import { star } from '../../lib/product-map.mjs'
import { MapButton, MapIcon, MapTypeIcon } from './ProductMapUI'
import { CardChips } from './TechTreeChips'
import { TechTreeLink, type LinkDrag } from './TechTreeLink'
import type { Link } from './dependency-lines'

export type TreeModel = {
 title: string
 cards: { id: string; text: string; state: string | null }[]
 placements: { board: string; card: string; rank?: number }[]
 dependencies: { blocker: string; blocked: string }[]
}

export type TreeViewHandle = { fit: () => void; reveal: (card: string, instant?: boolean) => void }

export const MIN_ZOOM = 1
export const MAX_ZOOM = 1.6
const LANE_W = 200
const LANE_GAP = 96
const LANE_CARD_H = 64
const LANE_TOP = 50
// How much of the drawing a pan always leaves in the clear area, and the stage's header padding.
const KEEP = 140
const HEADER = 104

type Props = {
 target: Element
 model: TreeModel
 types: Record<string, string | undefined>
 ranks: Record<string, number>
 locale: string
 selected: string | null
 focus: string | null
 zoom: number
 onZoom: (next: number) => void
 onSelect: (card: string | null) => void
 onFocus: (card: string) => void
 onBack: () => void
 onStep?: () => void
 canStep: boolean
 targets: string[]
 onToggleTarget: (card: string) => void
 readonly: boolean
 onLink: (link: Link) => Promise<string>
 onUnlink: (link: Link) => Promise<string>
 onMenu: (card: string, trigger: HTMLElement) => void
 hand: boolean
 pick: 'path' | 'focus' | null
 onPick: (card: string) => void
 onTogglePick: () => void
 onCancelPick: () => void
}

const panelWidth = (room: Element | null, selector: string) =>
 room?.querySelector<HTMLElement>(selector)?.getBoundingClientRect().width ?? 0
const leftCover = (room: Element | null) =>
 panelWidth(room, '.product-map-outline:not([hidden])') + panelWidth(room, '.product-map-batch:not([hidden])')
const coverOf = (room: Element | null) => leftCover(room) + panelWidth(room, '.product-map-detail')
const behavior = (instant?: boolean): ScrollBehavior => instant || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'

export const TechTreeView = forwardRef<TreeViewHandle, Props>(function TechTreeView(props, ref) {
 const { target, model, types, ranks, locale, selected, focus, zoom, onZoom, onSelect, onFocus, onBack, onStep, canStep, onMenu, targets, onToggleTarget, readonly, onLink, onUnlink, hand, pick, onPick, onTogglePick, onCancelPick } = props
 const mt = (key: string, values?: Record<string, string | number | undefined>) => t(key, values, locale)
 const stageRef = useRef<HTMLDivElement>(null)
 const zoomRef = useRef(zoom)
 const onZoomRef = useRef(onZoom)
 onZoomRef.current = onZoom
 const anchor = useRef<{ x: number; y: number } | null>(null)
 const drawnZoom = useRef(zoom)
 const [hover, setHover] = useState<string | null>(null)
 const [fit, setFit] = useState<{ width: number; ox: number } | null>(null)
 const savedScroll = useRef<{ left: number; top: number; pushed: number } | null>(null)
 const lastMode = useRef<'tree' | 'focus' | 'path'>('tree')
 const [grab, setGrab] = useState<string | null>(null)
 const [drag, setDrag] = useState<LinkDrag | null>(null)
 const [flash, setFlash] = useState<Link | null>(null)
 const [listCover, setListCover] = useState(0)
 const panRef = useRef<HTMLDivElement>(null)
 // The spare room around the drawing: scrolling into it is the pan, and its size is the pan's limit.
 const spare = useRef({ x: 0, y: 0 })
 // The browser rewrites a padding shorthand, so the last one set is kept to compare with.
 const padded = useRef('')
 const pushed = useRef(0)
 const moving = useRef({ to: 0, until: 0 })
 const press = useRef<{ x: number; y: number; left: number; top: number; moved: boolean } | null>(null)
 const swallow = useRef(false)
 const [, setStageSize] = useState('')
 useEffect(() => {
  const stage = stageRef.current
  if (!stage) return
  const observer = new ResizeObserver(() => setStageSize(`${stage.clientWidth}x${stage.clientHeight}`))
  observer.observe(stage)
  return () => observer.disconnect()
 }, [])
 // A panel opens in the same commit that selects its card, so its width is read after the DOM has it.
 useLayoutEffect(() => {
  const stage = stageRef.current
  const pad = panRef.current
  if (!stage || !pad) return
  const room = stage.closest('.product-map-room')
  const list = leftCover(room)
  if (list !== listCover) setListCover(list)
  // The world starts at its centring margin, which counts against the room to its left.
  const x = Math.max(0, stage.clientWidth - KEEP - panelWidth(room, '.product-map-detail') - (focusOk ? 0 : (fit?.ox ?? 0) * zoom))
  const y = Math.max(0, stage.clientHeight - HEADER - 80 - KEEP)
  const padding = `${y}px ${Math.max(0, stage.clientWidth - KEEP - list)}px ${Math.max(0, stage.clientHeight - HEADER - 150 - KEEP)}px ${x}px`
  if (padded.current === padding) return
  padded.current = padding
  const { scrollLeft, scrollTop } = stage
  pad.style.padding = padding
  stage.scrollLeft = scrollLeft + x - spare.current.x
  stage.scrollTop = scrollTop + y - spare.current.y
  spare.current = { x, y }
 })

 const cardMap = useMemo(() => new Map(model.cards.map(card => [card.id, card])), [model])
 const chips = useMemo(() => cardChips(model) as Record<string, Chips>, [model])
 const focusOk = focus !== null && cardMap.has(focus)
 const liveTargets = targets.filter(id => cardMap.has(id))
 const pathOn = !focusOk && liveTargets.length > 0
 const mode = focusOk ? 'focus' : pathOn ? 'path' : 'tree'
 const highlight = useMemo(() => pathOn ? pathHighlight(model, liveTargets) : null, [model, pathOn, liveTargets.join('\n')])
 const reached = new Set(highlight?.reached)

 const columns = useMemo(() => compactLayout(model).columns, [model])
 const clearWidth = () => {
  const stage = stageRef.current
  const room = stage?.closest('.product-map-room') ?? null
  return (room?.clientWidth ?? stage?.clientWidth ?? 1200) - coverOf(room)
 }
 const measure = () => {
  const stage = stageRef.current
  if (!stage) return
  const clear = clearWidth()
  const width = Math.max(COMPACT_MIN_W, Math.min(COMPACT_MAX_W, Math.floor((clear - 2 * PAD + COMPACT_GAP) / columns - COMPACT_GAP)))
  const world = columns * (width + COMPACT_GAP) - COMPACT_GAP + 2 * PAD
  setFit({ width, ox: Math.max(0, Math.round((clear - world) / 2)) })
 }
 useLayoutEffect(() => { if (!fit) measure() }, [fit])

 const layout = useMemo(() => {
  const columnWidth = fit?.width ?? COMPACT_MAX_W
  if (!focusOk) {
   const tree = compactLayout(model, { columnWidth })
   const boxes: Record<string, Box & CompactPoint> = {}
   for (const [id, p] of Object.entries(tree.positions)) boxes[id] = { ...p, x: p.x + PAD }
   return { boxes, lane: null as null | { left: LaneLayout; right: LaneLayout; owners: string[] } }
  }
  const compact = compactLayout(model, { columnWidth: COMPACT_MAX_W, root: focus! })
  const lanes = focusLayout(model, focus!)
  const minX = Math.min(...Object.values(compact.positions).map(p => p.x))
  const shift = (lanes.lanes.left.cards.length ? 12 + LANE_W + LANE_GAP : 24) - minX
  const boxes: Record<string, Box & CompactPoint> = {}
  for (const [id, p] of Object.entries(compact.positions)) boxes[id] = { ...p, x: p.x + shift, y: p.y + LANE_TOP }
  const right = Math.max(...Object.values(boxes).map(p => p.x + p.w))
  const placeLane = (lane: Lane, x: number, side: 'L' | 'R'): LaneLayout => {
   let y = LANE_TOP + 22
   const cards = lane.cards.map(({ card }) => {
    const others = side === 'R' ? lanes.otherBlockers[card] ?? 0 : 0
    const h = LANE_CARD_H + (others ? 20 : 0)
    const placed = { card, x, y, h, others }
    boxes[`lane:${side}:${card}`] = { x, y, w: LANE_W, h, column: -1 }
    y += h + 16
    return placed
   })
   if (lane.more > 0) boxes[`lane:${side}:more`] = { x, y, w: LANE_W, h: 60, column: -1 }
   return { x, cards, more: lane.more, moreY: y, height: Math.max(y + (lane.more > 0 ? 76 : 0) - LANE_TOP + 10, 120) }
  }
  return {
   boxes,
   lane: {
    left: placeLane(lanes.lanes.left, 12, 'L'),
    right: placeLane(lanes.lanes.right, right + LANE_GAP, 'R'),
    owners: [star, ...lanes.owners],
   },
  }
 }, [model, focus, focusOk, fit?.width])

 const { boxes, lane } = layout
 const worldW = Math.max(...Object.values(boxes).map(p => p.x + p.w)) + PAD
 const worldH = Math.max(...Object.values(boxes).map(p => p.y + p.h)) + 150

 // Moves the drawing right by the least that leaves no card on screen under the open left list, and back when it closes.
 const pushForList = (instant?: boolean) => {
  const stage = stageRef.current
  const world = stage?.querySelector('.tt-world')
  if (!stage || !world) return
  const current = Date.now() < moving.current.until ? moving.current.to : stage.scrollLeft
  const base = current + pushed.current
  const room = stage.closest('.product-map-room')
  const list = leftCover(room)
  let need = 0
  if (list) {
   const view = stage.getBoundingClientRect()
   const origin = world.getBoundingClientRect().left - view.left - (base - stage.scrollLeft)
   const onScreen = Object.values(boxes).filter(box => origin + (box.x + box.w) * zoom > 0 && origin + box.x * zoom < stage.clientWidth)
   if (onScreen.length) need = Math.max(0, list + 16 - Math.max(0, Math.min(...onScreen.map(box => origin + box.x * zoom))))
   // With both panels open the selected card wins over the cards on the left.
   const chosen = selected ? boxes[selected] : undefined
   const detail = panelWidth(room, '.product-map-detail')
   if (chosen && detail) need = Math.min(need, Math.max(0, stage.clientWidth - detail - 44 - origin - (chosen.x + chosen.w) * zoom))
  }
  pushed.current = need
  moving.current = { to: base - need, until: Date.now() + 500 }
  stage.scrollTo({ left: base - need, behavior: behavior(instant) })
 }
 // A trackpad pinch zooms the drawing, never the browser page, wherever on the 全圖 screen it lands (stage, panels, shelf, header):
 // Chrome and Firefox send wheel events with ctrlKey, Safari sends gesture events.
 useEffect(() => {
  const stage = stageRef.current
  if (!stage) return
  const screen = stage.closest('.product-map-room') ?? stage
  // Over the stage the pointer is the anchor; over anything else the stage centre is.
  const pinch = (factor: number, x: number, y: number, over: EventTarget | null, from = zoomRef.current) => {
   const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, from * factor))
   const box = stage.getBoundingClientRect()
   const onStage = over instanceof Node && stage.contains(over)
   anchor.current = onStage ? { x: x - box.left, y: y - box.top } : { x: box.width / 2, y: box.height / 2 }
   zoomRef.current = next
   onZoomRef.current(next)
  }
  const onWheel = (event: WheelEvent) => {
   if (!event.ctrlKey) return
   event.preventDefault()
   pinch(Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY, event.target)
  }
  let start = 1
  const onStart = (event: Event) => { event.preventDefault(); start = zoomRef.current }
  const onChange = (event: Event) => {
   event.preventDefault()
   const { scale, clientX, clientY } = event as Event & { scale: number; clientX: number; clientY: number }
   pinch(scale, clientX, clientY, event.target, start)
  }
  screen.addEventListener('wheel', onWheel as EventListener, { passive: false })
  screen.addEventListener('gesturestart', onStart)
  screen.addEventListener('gesturechange', onChange)
  screen.addEventListener('gestureend', onStart)
  return () => {
   screen.removeEventListener('wheel', onWheel as EventListener)
   screen.removeEventListener('gesturestart', onStart)
   screen.removeEventListener('gesturechange', onChange)
   screen.removeEventListener('gestureend', onStart)
  }
 }, [])
 // The point under the fingers stays put while the drawing scales around it.
 useLayoutEffect(() => {
  zoomRef.current = zoom
  const stage = stageRef.current
  const at = anchor.current
  anchor.current = null
  const before = drawnZoom.current
  drawnZoom.current = zoom
  if (!stage || !at || before === zoom) return
  const ratio = zoom / before
  // The spare room is not scaled, so only the drawing's own distance from the pointer is.
  const edge = getComputedStyle(stage)
  stage.scrollLeft += (stage.scrollLeft + at.x - spare.current.x - parseFloat(edge.paddingLeft)) * (ratio - 1)
  stage.scrollTop += (stage.scrollTop + at.y - spare.current.y - parseFloat(edge.paddingTop)) * (ratio - 1)
 }, [zoom])
 const goHome = () => {
  pushed.current = 0
  moving.current.until = 0
  stageRef.current?.scrollTo({ left: spare.current.x, top: spare.current.y })
  pushForList(true)
 }
 useLayoutEffect(() => { if (fit) goHome() }, [fit])
 useLayoutEffect(() => { if (fit) pushForList() }, [listCover])

 // Leaving the plain tree keeps its place; 聚焦 starts at the top and 返回全圖 puts the place back.
 useLayoutEffect(() => {
  const stage = stageRef.current
  if (!stage) return
  const last = lastMode.current
  const saved = savedScroll.current
  const restore = () => {
   pushed.current = saved!.pushed
   moving.current.until = 0
   stage.scrollTo({ left: spare.current.x + saved!.left, top: spare.current.y + saved!.top })
   pushForList(true)
  }
  if (last === 'tree' && mode !== 'tree') savedScroll.current = { left: stage.scrollLeft - spare.current.x, top: stage.scrollTop - spare.current.y, pushed: pushed.current }
  if (mode === 'focus' && last !== 'focus') goHome()
  else if (last === 'focus' && mode === 'path' && saved) restore()
  else if (mode === 'tree' && last !== 'tree' && saved) {
   restore()
   savedScroll.current = null
  }
  lastMode.current = mode
 }, [mode])

 const canLink = !focusOk && !readonly

 // The hand drags from anywhere; 選取 drags from empty canvas. Either way the click that ends a drag selects nothing.
 const startPan = (event: ReactPointerEvent<HTMLDivElement>) => {
  swallow.current = false
  if (event.button !== 0) return
  const stage = event.currentTarget
  if (!hand && (event.pointerType === 'touch' || (event.target as Element).closest('.tt-node, .tt-lane-card, .tt-link-handle, .tt-link-note, button'))) return
  event.preventDefault()
  if (hand) {
   event.stopPropagation()
   stage.setPointerCapture(event.pointerId)
  }
  press.current = { x: event.clientX, y: event.clientY, left: stage.scrollLeft, top: stage.scrollTop, moved: false }
 }
 const movePan = (event: ReactPointerEvent<HTMLDivElement>) => {
  const from = press.current
  if (!from) return
  const stage = event.currentTarget
  const dx = event.clientX - from.x
  const dy = event.clientY - from.y
  if (!from.moved) {
   if (Math.hypot(dx, dy) < 4) return
   from.moved = true
   // A view the user chose by hand is not moved back when the list closes.
   pushed.current = 0
   moving.current.until = 0
   stage.setPointerCapture(event.pointerId)
   stage.dataset.panning = 'true'
  }
  stage.scrollTo({ left: from.left - dx, top: from.top - dy })
 }
 const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
  if (press.current?.moved) {
   swallow.current = true
   window.setTimeout(() => { swallow.current = false })
  }
  press.current = null
  delete event.currentTarget.dataset.panning
 }

 // Pan only, by the smallest distance that brings the card out from under a panel or the edge.
 const reveal = (card: string, instant?: boolean) => {
  const stage = stageRef.current
  const world = stage?.querySelector('.tt-world')
  const box = boxes[card]
  if (!stage || !world || !box) return
  const room = stage.closest('.product-map-room')
  const view = stage.getBoundingClientRect()
  const origin = world.getBoundingClientRect()
  const left = origin.left + box.x * zoom
  const right = left + box.w * zoom
  const top = origin.top + box.y * zoom
  const bottom = top + box.h * zoom
  const minLeft = view.left + leftCover(room) + 16
  const maxRight = view.right - panelWidth(room, '.product-map-detail') - 44
  let dx = right > maxRight ? right - maxRight : 0
  if (left - dx < minLeft) dx = left - minLeft
  let dy = bottom > view.bottom - 80 ? bottom - view.bottom + 80 : 0
  if (top - dy < view.top + 96) dy = top - view.top - 96
  if (dx) pushed.current = 0
  if (dx || dy) stage.scrollBy({ left: dx, top: dy, behavior: behavior(instant) })
 }
 useImperativeHandle(ref, () => ({ fit: measure, reveal }))

 // The model is a new object on pointer moves; routing is too costly to repeat for the same picture.
 const routeKey = JSON.stringify([boxes, model.dependencies])
 const routes = useMemo(() => {
  const inBoxes = new Set(Object.keys(boxes))
  const live = dependencyRoutes(boxes, model.dependencies.filter(d => inBoxes.has(d.blocker) && inBoxes.has(d.blocked)))
  return lane ? [...live, ...laneRoutes(boxes, model.dependencies)] : live
 }, [routeKey])

 const lit = hover ?? selected
 const shown = Object.keys(boxes).filter(id => id === star || cardMap.has(id))
 const ox = focusOk ? 0 : fit?.ox ?? 0
 const nameOf = (id: string) => id === star ? model.title : cardMap.get(id)?.text ?? id

 const card = (id: string) => {
  const box = boxes[id]
  const text = nameOf(id)
  const isSelected = selected === id
  const common = {
   className: 'tt-node', 'data-id': id, 'data-selected': String(isSelected), 'data-stacked': String(Boolean(box.stacked)),
   'data-look': focusOk && id === focus ? 'focus' : highlight?.looks[id] ?? '', 'data-pick': pick && hover === id && id !== star && !liveTargets.includes(id) ? 'true' : undefined, style: { left: box.x, top: box.y, width: box.w } as CSSProperties,
  }
  const choose = (shift: boolean) => {
   if (pick) onPick(id)
   else if (shift) onToggleTarget(id)
   else onSelect(id)
  }
  if (id === star) return <div key={id} {...common}><div className="tt-cstar"><MapIcon name="home" /><strong title={text}>{text}</strong></div></div>
  const type = types[id]
  return <div key={id} {...common} role="button" tabIndex={0} aria-label={text} aria-pressed={isSelected}
   onClick={event => { event.stopPropagation(); choose(event.shiftKey) }}
   onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(event.shiftKey) } }}
   data-drop={drag?.from === id ? 'from' : drag?.over === id ? (drag.refused ? 'no' : 'ok') : undefined}
   onMouseEnter={() => { setHover(id); setGrab(id) }}
   onMouseLeave={event => {
    // The dot sits half outside the card; moving onto it keeps the card hovered.
    if ((event.relatedTarget as Element | null)?.closest?.('.tt-link-handle')) return
    setHover(current => current === id ? null : current)
    setGrab(current => current === id ? null : current)
   }}
   onContextMenu={event => { event.preventDefault(); onMenu(id, event.currentTarget) }}>
   <div className="tt-cc" data-type={type} data-map-card={id} data-search-match={highlight?.looks[id] === 'faded' ? 'false' : undefined}>
    <div className="tt-cc-title"><MapTypeIcon type={type as never} /><span title={text}>{text}</span></div>
    <div className="tt-cc-foot">
     {highlight?.looks[id] === 'target' && <span className="map-tag" data-tone="target">{mt('path.targetTag')}</span>}
     <CardChips chips={chips[id]} locale={locale} />
     {ranks[id] !== undefined && <span className="ia-canvas-rank" aria-label={mt('card.rankAria', { rank: ranks[id] })}>#{ranks[id]}</span>}
    </div>
   </div>
  </div>
 }

 const owners = lane?.owners ?? []
 const ownerChips = owners.length > 4 ? [owners[0], null, ...owners.slice(-2)] : owners
 const focusBox = focusOk ? boxes[focus!] : null

 const laneBlock = (side: 'L' | 'R', data: LaneLayout) => {
  if (!data.cards.length) return null
  const title = side === 'L' ? mt('focus.laneBlockers') : mt('focus.laneBlocked')
  return <div key={side}>
   <div className="tt-lane" data-lane={side} style={{ left: data.x - 12, top: LANE_TOP - 10, width: LANE_W + 24, height: data.height }}>{title}</div>
   {data.cards.map(c => <div key={c.card} className="tt-lane-card" data-lane-card={c.card} role="button" tabIndex={0}
    title={mt('focus.refocusTitle', { name: nameOf(c.card) })} style={{ left: c.x, top: c.y, height: c.h }}
    onClick={event => { event.stopPropagation(); (pick ? onPick : onFocus)(c.card) }}
    onKeyDown={event => { if (event.key === 'Enter') (pick ? onPick : onFocus)(c.card) }}>
    <div className="tt-lane-head"><MapTypeIcon type={types[c.card] as never} /><strong title={nameOf(c.card)}>{nameOf(c.card)}</strong><span className="tt-go" aria-hidden="true">↗</span></div>
    <div className="tt-lane-foot">{chips[c.card] && (chips[c.card].status !== 'not-started' || chips[c.card].blocked || chips[c.card].startable)
     ? <CardChips chips={chips[c.card]} locale={locale} /> : <span className="tt-loc">{mt('status.notStarted')}</span>}</div>
    {c.others > 0 && <div className="tt-loc">{mt('focus.otherBlockers', { n: c.others })}</div>}
   </div>)}
   {data.more > 0 && <div className="tt-lane-card more" style={{ left: data.x, top: data.moreY, height: 60 }}>{mt('focus.more', { n: data.more })}</div>}
  </div>
 }

 const slot = <span className="map-pill tt-slot" data-testid="tech-tree.pick-slot">{mt('pick.slot')}</span>
 const pathBar = !focusOk && (pathOn || pick === 'path')

 return createPortal(<>
  {(focusOk || (!pathBar && pick === 'focus')) && <div className="tt-modebar map-shared-surface" role="group" aria-label={mt('focus.label')} data-testid="tech-tree.modebar">
   <span className="tt-mode-label">{mt('focus.label')}</span>
   <MapButton size="sm" title={mt('focus.backTitle')} data-testid="tech-tree.back" onClick={focusOk ? onBack : onCancelPick}>{mt('focus.back')}</MapButton>
   {focusOk && <span className="map-pill tt-target" title={nameOf(focus!)}><span>{nameOf(focus!)}</span></span>}
   {pick && slot}
   {focusOk && canStep && <MapButton size="sm" data-testid="tech-tree.step" title={mt('focus.stepTitle')} onClick={onStep}>{mt('focus.step')}</MapButton>}
  </div>}
  {pathBar && <div className="tt-modebar map-shared-surface" role="group" aria-label={mt('path.label')} data-testid="tech-tree.modebar">
   <span className="tt-mode-label">{mt('path.label')}</span>
   <MapButton size="sm" title={mt('focus.backTitle')} data-testid="tech-tree.back" onClick={pathOn ? onBack : onCancelPick}>{mt('focus.back')}</MapButton>
   {liveTargets.map(id => <span key={id} className="map-pill tt-target" data-target={id} title={nameOf(id)}>
    <button type="button" className="tt-target-name" title={mt('path.revealTitle', { name: nameOf(id) })} onClick={() => reveal(id)}>{nameOf(id)}</button>
    <button type="button" className="tt-target-x" aria-label={mt('path.removeTarget')} title={mt('path.removeThisTarget')} onClick={() => onToggleTarget(id)}>✕</button>
   </span>)}
   {pathOn && <MapButton size="sm" icon="add" aria-pressed={pick === 'path'} data-testid="tech-tree.pick-target" title={mt('path.pickTitle')}
    onClick={onTogglePick}>{pick === 'path' ? mt('path.picking') : mt('path.pick')}</MapButton>}
   {(!pathOn || pick === 'focus') && slot}
  </div>}
  <div ref={stageRef} className="tt-stage" role="region" aria-label={mt('view.treeAria')} data-testid="tech-tree.stage"
   data-view={mode} data-hand={hand || undefined} data-picking={pick ? true : undefined} onPointerDownCapture={startPan} onPointerMove={movePan} onPointerUp={endPan} onPointerCancel={endPan}
   onClickCapture={event => { if (hand || swallow.current) event.stopPropagation() }}
   onClick={() => { if (!pick) onSelect(null) }}>
   <div ref={panRef} className="tt-pan">
   <div className="tt-world" style={{ zoom, marginLeft: ox, width: worldW, height: worldH, ['--z' as string]: zoom }}>
    <svg className="tt-lines" width={worldW} height={worldH} aria-hidden="true">
     <defs><marker id="tt-arr" markerUnits="userSpaceOnUse" markerWidth="8" markerHeight="8" refX="7.5" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" /></marker></defs>
     {shown.map(id => {
      const box = boxes[id]
      const parent = box.parent
      if (!parent || !boxes[parent]) return null
      return <path key={`c-${id}`} className="ia-mindmap-branch" data-lit={highlight ? String(reached.has(id) && reached.has(parent)) : undefined}
       d={containmentPath(boxes[parent], box)} />
     })}
     {routes.map(route => {
      const touches = lit !== null && (route.blocker === lit || route.blocked === lit)
      const fresh = flash?.blocker === route.blocker && flash.blocked === route.blocked
      const cls = fresh || touches ? 'tt-dep hl' : lit === null ? 'tt-dep' : 'tt-dep dim'
      return <path key={`d-${route.blocker}-${route.blocked}`} className={cls} data-f={route.blocker} data-t={route.blocked}
       data-lit={highlight ? String(reached.has(route.blocker) && reached.has(route.blocked)) : undefined}
       d={roundedPath(route.points, 5)} markerEnd="url(#tt-arr)" />
     })}
    </svg>
    {shown.map(card)}
    {canLink && <TechTreeLink model={model} boxes={boxes} zoom={zoom} locale={locale} grab={hand || pick ? null : grab} drag={drag} onDrag={setDrag}
     onLeave={() => { setGrab(null); setHover(null) }} onFlash={setFlash} onLink={onLink} onUnlink={onUnlink} />}
    {focusOk && focusBox && <div className="tt-crumbs" data-testid="tech-tree.owners" style={{ left: focusBox.x, top: 0 }} onClick={event => event.stopPropagation()}>
     {mt('focus.owners')}
     {ownerChips.map((o, i) => <span key={`${o ?? 'gap'}-${i}`} className="tt-crumb">
      {i > 0 && <span className="map-breadcrumb-sep">›</span>}
      {o === null ? '…' : <MapButton size="sm" title={mt('focus.ownerTitle', { name: nameOf(o) })} data-owner={o}
       onClick={() => (o === star ? onBack() : onFocus(o))}>
       {o === star ? <MapIcon name="home" /> : <MapTypeIcon type={types[o] as never} />}<span>{nameOf(o)}</span>
      </MapButton>}
     </span>)}
    </div>}
    {focusOk && lane && <div onClick={event => event.stopPropagation()}>{laneBlock('L', lane.left)}{laneBlock('R', lane.right)}</div>}
    {pick && hover && hover !== star && boxes[hover] && !liveTargets.includes(hover) && <div className="tt-ghost-label map-shared-surface" data-testid="tech-tree.pick-hover"
     style={{ left: boxes[hover].x + boxes[hover].w * 0.55 + 14, top: boxes[hover].y + boxes[hover].h * 0.5 + 16 }}>{mt('pick.hover')}</div>}
   </div>
   </div>
  </div>
 </>, target)
})

type LaneLayout = { x: number; cards: { card: string; x: number; y: number; h: number; others: number }[]; more: number; moreY: number; height: number }
