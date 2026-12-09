import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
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

const LANE_W = 200
const LANE_GAP = 96
const LANE_CARD_H = 64
const LANE_TOP = 50

type Props = {
 target: Element
 model: TreeModel
 types: Record<string, string | undefined>
 ranks: Record<string, number>
 locale: string
 selected: string | null
 focus: string | null
 zoom: number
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
}

const panelWidth = (room: Element | null, selector: string) =>
 room?.querySelector<HTMLElement>(selector)?.getBoundingClientRect().width ?? 0
const leftCover = (room: Element | null) =>
 panelWidth(room, '.product-map-outline:not([hidden])') + panelWidth(room, '.product-map-batch:not([hidden])')
const coverOf = (room: Element | null) => leftCover(room) + panelWidth(room, '.product-map-detail')

export const TechTreeView = forwardRef<TreeViewHandle, Props>(function TechTreeView(props, ref) {
 const { target, model, types, ranks, locale, selected, focus, zoom, onSelect, onFocus, onBack, onStep, canStep, onMenu, targets, onToggleTarget, readonly, onLink, onUnlink } = props
 const mt = (key: string, values?: Record<string, string | number | undefined>) => t(key, values, locale)
 const stageRef = useRef<HTMLDivElement>(null)
 const [hover, setHover] = useState<string | null>(null)
 const [fit, setFit] = useState<{ width: number; ox: number } | null>(null)
 const savedScroll = useRef<{ left: number; top: number } | null>(null)
 const lastMode = useRef<'tree' | 'focus' | 'path'>('tree')
 const [picking, setPicking] = useState(false)
 const [grab, setGrab] = useState<string | null>(null)
 const [drag, setDrag] = useState<LinkDrag | null>(null)
 const [flash, setFlash] = useState<Link | null>(null)
 const [cover, setCover] = useState(0)
 // A panel opens in the same commit that selects its card, so the world's spare width is read after the DOM has it.
 useLayoutEffect(() => {
  const next = coverOf(stageRef.current?.closest('.product-map-room') ?? null)
  if (next !== cover) setCover(next)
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

 // Leaving the plain tree keeps its place; 聚焦 starts at the top and 返回全圖 puts the place back.
 useLayoutEffect(() => {
  const stage = stageRef.current
  if (!stage) return
  const last = lastMode.current
  if (last === 'tree' && mode !== 'tree') savedScroll.current = { left: stage.scrollLeft, top: stage.scrollTop }
  if (mode === 'focus' && last !== 'focus') stage.scrollTo({ left: 0, top: 0 })
  else if (last === 'focus' && mode === 'path' && savedScroll.current) stage.scrollTo(savedScroll.current)
  else if (mode === 'tree' && last !== 'tree' && savedScroll.current) {
   stage.scrollTo(savedScroll.current)
   savedScroll.current = null
  }
  lastMode.current = mode
 }, [mode])

 useEffect(() => { if (!pathOn) setPicking(false) }, [pathOn])
 const canLink = !focusOk && !readonly
 useEffect(() => {
  if (!picking) return
  const cancel = (event: KeyboardEvent) => {
   if (event.key !== 'Escape') return
   event.preventDefault()
   setPicking(false)
  }
  window.addEventListener('keydown', cancel, true)
  return () => window.removeEventListener('keydown', cancel, true)
 }, [picking])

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
  if (dx || dy) stage.scrollBy({ left: dx, top: dy, behavior: instant || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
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
   'data-look': focusOk && id === focus ? 'focus' : highlight?.looks[id] ?? '', style: { left: box.x, top: box.y, width: box.w } as CSSProperties,
  }
  const pick = (shift: boolean) => {
   if (shift || picking) { setPicking(false); onToggleTarget(id) } else onSelect(id)
  }
  if (id === star) return <div key={id} {...common}><div className="tt-cstar"><MapIcon name="home" /><strong title={text}>{text}</strong></div></div>
  const type = types[id]
  return <div key={id} {...common} role="button" tabIndex={0} aria-label={text} aria-pressed={isSelected}
   onClick={event => { event.stopPropagation(); pick(event.shiftKey) }}
   onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(event.shiftKey) } }}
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
    onClick={event => { event.stopPropagation(); onFocus(c.card) }}
    onKeyDown={event => { if (event.key === 'Enter') onFocus(c.card) }}>
    <div className="tt-lane-head"><MapTypeIcon type={types[c.card] as never} /><strong title={nameOf(c.card)}>{nameOf(c.card)}</strong><span className="tt-go" aria-hidden="true">↗</span></div>
    <div className="tt-lane-foot">{chips[c.card] && (chips[c.card].status !== 'not-started' || chips[c.card].blocked || chips[c.card].startable)
     ? <CardChips chips={chips[c.card]} locale={locale} /> : <span className="tt-loc">{mt('status.notStarted')}</span>}</div>
    {c.others > 0 && <div className="tt-loc">{mt('focus.otherBlockers', { n: c.others })}</div>}
   </div>)}
   {data.more > 0 && <div className="tt-lane-card more" style={{ left: data.x, top: data.moreY, height: 60 }}>{mt('focus.more', { n: data.more })}</div>}
  </div>
 }

 return createPortal(<>
  {focusOk && <div className="tt-modebar map-shared-surface" role="group" aria-label={mt('focus.label')} data-testid="tech-tree.modebar">
   <span className="tt-mode-label">{mt('focus.label')}</span>
   <MapButton size="sm" title={mt('focus.backTitle')} data-testid="tech-tree.back" onClick={onBack}>{mt('focus.back')}</MapButton>
   <span className="map-pill tt-target" title={nameOf(focus!)}><span>{nameOf(focus!)}</span></span>
   {canStep && <MapButton size="sm" data-testid="tech-tree.step" title={mt('focus.stepTitle')} onClick={onStep}>{mt('focus.step')}</MapButton>}
  </div>}
  {pathOn && <div className="tt-modebar map-shared-surface" role="group" aria-label={mt('path.label')} data-testid="tech-tree.modebar">
   <span className="tt-mode-label">{mt('path.label')}</span>
   <MapButton size="sm" title={mt('focus.backTitle')} data-testid="tech-tree.back" onClick={onBack}>{mt('focus.back')}</MapButton>
   {liveTargets.map(id => <span key={id} className="map-pill tt-target" data-target={id} title={nameOf(id)}>
    <button type="button" className="tt-target-name" title={mt('path.revealTitle', { name: nameOf(id) })} onClick={() => reveal(id)}>{nameOf(id)}</button>
    <button type="button" className="tt-target-x" aria-label={mt('path.removeTarget')} title={mt('path.removeThisTarget')} onClick={() => onToggleTarget(id)}>✕</button>
   </span>)}
   <MapButton size="sm" icon="add" aria-pressed={picking} data-testid="tech-tree.pick-target" title={mt('path.pickTitle')}
    onClick={() => setPicking(current => !current)}>{picking ? mt('path.picking') : mt('path.pick')}</MapButton>
  </div>}
  <div ref={stageRef} className="tt-stage" role="region" aria-label={mt('view.treeAria')} data-testid="tech-tree.stage"
   data-view={mode} onClick={() => onSelect(null)}>
   <div className="tt-world" style={{ zoom, marginLeft: ox, width: worldW + (cover + 80) / zoom, height: worldH, ['--z' as string]: zoom }}>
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
    {canLink && <TechTreeLink model={model} boxes={boxes} zoom={zoom} locale={locale} grab={grab} drag={drag} onDrag={setDrag}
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
   </div>
  </div>
 </>, target)
})

type LaneLayout = { x: number; cards: { card: string; x: number; y: number; h: number; others: number }[]; more: number; moreY: number; height: number }
