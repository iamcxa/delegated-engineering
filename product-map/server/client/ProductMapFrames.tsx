import { createPortal } from 'react-dom'
import { useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { useValue, type Editor, type TLPageId, type TLShapeId } from 'tldraw'
import {
 FRAME_COLS, FRAME_GAP_Y, FRAME_PAD_BOTTOM, FRAME_PAD_TOP, FRAME_PAD_X,
 MINDMAP_CARD_X, MINDMAP_ROOT_WIDTH, type CardSpace,
 normalizeCardType, pageId, placementId, projectedNoteMeta, shapeId, star,
} from '../../lib/product-map.mjs'
import { cardTypeLabel } from '../../lib/product-map-labels.mjs'
import { readProjectedStoreGraph, statusForId, StatusBar } from './product-map-note-tools'
import { layCards, spaceOf } from './cards'
import { columnOf, columnsOf, landing, orderAfter, unplacedPlaces } from './columns'
import { levelShift, levelsOf } from './levels'
import { MapButton, MapCount, MapIcon, MapPopover, MapTag, MapTypeIcon, useMapLocale, useMapT } from './ProductMapUI'


export type LiveCanvasDrag = {
 board: string
 card: string
 targetIndex: number
 currentIndex: number
 inSlotColumn: boolean
 sticky: boolean
 outOfBounds: boolean
 milestoneId?: string
}

export type ProjectFrameGroup = {
 id: string
 name: string
 x: number
 y: number
 w: number
 h: number
 members: FrameIssue[]
 accepted: number
}

export type FrameIssue = {
 id: TLShapeId
 card: string
 renderedText: string
 milestone: string
 rank: number
 state: string | null
 x: number
 y: number
}

function computeFrameGroups(
 milestones: { id: string; name: string }[],
 issues: FrameIssue[],
 unassignedName: string,
 space: CardSpace,
): ProjectFrameGroup[] {
 const validIds = new Set(milestones.map(item => item.id))
 const groups = [
  ...milestones.map(item => ({ id: item.id, name: item.name })),
  { id: '', name: unassignedName },
 ]
 let cursorY = 0
 return groups.map(group => {
  const members = issues
   .filter(issue => {
    const normalized = validIds.has(issue.milestone) ? issue.milestone : ''
    return normalized === group.id
   })
   .sort((a, b) => a.rank - b.rank)
  const rows = Math.max(1, Math.ceil(members.length / FRAME_COLS))
  const h = FRAME_PAD_TOP + rows * space.height + Math.max(0, rows - 1) * space.frameGap + FRAME_PAD_BOTTOM
  const frame: ProjectFrameGroup = {
   ...group,
   x: 0,
   y: cursorY,
   w: space.frameWidth,
   h,
   members,
   accepted: members.filter(issue => issue.state === 'person-observed').length,
  }
  cursorY += h + FRAME_GAP_Y
  return frame
 })
}

function slotIndexFromCenterY(centerY: number, othersCount: number, slotCenterY: (idx: number) => number): number {
 let target = 0
 let distance = Math.abs(centerY - slotCenterY(0))
 for (let i = 1; i <= othersCount; i++) {
  const nextDistance = Math.abs(centerY - slotCenterY(i))
  if (nextDistance < distance) {
   target = i
   distance = nextDistance
  }
 }
 return target
}

function reorderArray(list: string[], fromId: string, targetIndex: number): string[] {
 const without = list.filter(id => id !== fromId)
 const clamped = Math.max(0, Math.min(targetIndex, without.length))
 without.splice(clamped, 0, fromId)
 return without
}

function reorderInAll(allOrdered: string[], groupIds: string[], reorderedGroup: string[]): string[] {
 let cursor = 0
 return allOrdered.map(id => groupIds.includes(id) ? reorderedGroup[cursor++] : id)
}

function liveDragKey(drag: LiveCanvasDrag | null): string {
 if (!drag) return ''
 return `${drag.board}|${drag.card}|${drag.milestoneId ?? ''}|${drag.currentIndex}|${drag.targetIndex}|${drag.inSlotColumn}|${drag.sticky}|${drag.outOfBounds}`
}

function branch(from: { x: number; y: number }, to: { x: number; y: number }) {
 const midX = (from.x + to.x) / 2
 return `M ${from.x} ${from.y} C ${midX} ${from.y}, ${midX} ${to.y}, ${to.x} ${to.y}`
}

// Where the lines to a level begin: at the card it belongs to, one column further left, in the points of the level's own page.
function parentAnchor(editor: Editor, board: string) {
 const page = pageId(board) as TLPageId
 const levels = levelsOf(editor).levels()
 const before = levels[levels.findIndex(level => level.page === page) - 1]
 const card = before && editor.getSortedChildIdsForParent(before.page).map(id => editor.getShape(id)!).find(shape => projectedNoteMeta(shape)?.card === board)
 if (!card) return
 const { width, height } = spaceOf(editor, before.page)
 return { x: card.x + width + levelShift(editor, before.page) - levelShift(editor, page), y: card.y + height / 2 }
}

function useTlCanvasElement(editor: Editor): HTMLElement | null {
 const [el, setEl] = useState<HTMLElement | null>(() => editor.getContainer().querySelector('.tl-canvas'))
 useEffect(() => {
  if (el?.isConnected) return
  const found = editor.getContainer().querySelector<HTMLElement>('.tl-canvas')
  if (found) setEl(found)
 }, [editor, el])
 return el?.isConnected ? el : editor.getContainer().querySelector<HTMLElement>('.tl-canvas')
}

function useEscCancelTranslating(
 active: boolean,
 canceledRef: MutableRefObject<boolean>,
 onCancel?: () => void,
) {
 const onCancelRef = useRef(onCancel)
 onCancelRef.current = onCancel
 useEffect(() => {
  if (!active) return
  const onKeyDown = (event: KeyboardEvent) => {
   if (event.key !== 'Escape') return
   canceledRef.current = true
   onCancelRef.current?.()
  }
  window.addEventListener('keydown', onKeyDown, true)
  return () => window.removeEventListener('keydown', onKeyDown, true)
 }, [active, canceledRef])
}

export function syncProjectFrames(editor: Editor, projectId: string) {
 if (editor.isIn('select.translating')) return
 let projectMilestones: { id: string; name: string }[] | undefined
 for (const record of editor.store.allRecords()) {
  if (record.typeName !== 'shape' || record.type !== 'note') continue
  const meta = projectedNoteMeta(record)
  if (meta?.card === projectId && normalizeCardType(meta.cardType) === 'bet') {
   projectMilestones = meta.milestones
   break
  }
 }
 if (!projectMilestones?.length) return

 const targetPage = pageId(projectId) as TLPageId
 const space = spaceOf(editor, targetPage)
 const issues: FrameIssue[] = []
 const nonIssues: { id: TLShapeId; rank: number; x: number; y: number }[] = []
 for (const id of editor.getSortedChildIdsForParent(targetPage)) {
  const shape = editor.getShape(id)
  if (!shape || shape.type !== 'note') continue
  const meta = projectedNoteMeta(shape)
  if (!meta?.placement || meta.board !== projectId) continue
  if (normalizeCardType(meta.cardType) === 'slice') {
   issues.push({
    id: shape.id,
    card: meta.card,
    renderedText: meta.renderedText,
    milestone: meta.milestone ?? '',
    rank: meta.rank ?? Infinity,
    state: meta.state ?? null,
    x: shape.x,
    y: shape.y,
   })
  } else {
   nonIssues.push({ id: shape.id, rank: meta.rank ?? Infinity, x: shape.x, y: shape.y })
  }
 }

 const frames = computeFrameGroups(projectMilestones, issues, '', space)
 const updates: { id: TLShapeId; type: 'note'; x: number; y: number }[] = []
 for (const frame of frames) {
  frame.members.forEach((member, slot) => {
   const slotX = frame.x + FRAME_PAD_X + (slot % FRAME_COLS) * (space.width + 24)
   const slotY = frame.y + FRAME_PAD_TOP + Math.floor(slot / FRAME_COLS) * (space.height + space.frameGap)
   if (Math.abs(member.x - slotX) > 0.5 || Math.abs(member.y - slotY) > 0.5) {
    updates.push({ id: member.id, type: 'note', x: slotX, y: slotY })
   }
  })
 }
 const lastFrame = frames.at(-1)
 const nonIssueBaseY = lastFrame ? lastFrame.y + lastFrame.h + FRAME_GAP_Y : 0
 nonIssues.sort((a, b) => a.rank - b.rank).forEach((item, slot) => {
  const slotX = FRAME_PAD_X
  const slotY = nonIssueBaseY + slot * space.stride
  if (Math.abs(item.x - slotX) > 0.5 || Math.abs(item.y - slotY) > 0.5) {
   updates.push({ id: item.id, type: 'note', x: slotX, y: slotY })
  }
 })

 layCards(editor, updates)
}

export function ProductMapLegendBody({ tree = false }: { tree?: boolean }) {
 const mt = useMapT()
 return (
  <>
   <div className="ia-legend-row">
    <span className="ia-legend-heading">{mt('legend.types')}</span>
    <span><MapTypeIcon type="outcome" showLabel /></span>
    <span><MapTypeIcon type="bet" showLabel /></span>
    <span><MapTypeIcon type="slice" showLabel /></span>
    <span><MapTypeIcon type="sub-slice" showLabel /></span>
   </div>
   <div className="ia-legend-row">
    <span className="ia-legend-heading">{mt('legend.cardsAndBadges')}</span>
    <span><i className={tree ? 'ia-legend-card-swatch tt-sel' : 'ia-legend-card-swatch'} /> {mt(tree ? 'legend.cardSwatchTree' : 'legend.cardSwatch')}</span>
    <span><i className="ia-legend-frame-swatch" /> <MapTypeIcon type="milestone" showLabel label={mt('legend.milestoneFrame')} /></span>
    <span><MapTag className="ia-legend-pill">#N</MapTag> {mt('legend.rank')}</span>
    <span><MapTag className="ia-legend-pill">⧉ N</MapTag> {mt('legend.shared')}</span>
   </div>
   <div className="ia-legend-row">
    <span className="ia-legend-heading">{mt('legend.states')}</span>
    <span><i className="map-legend-status" style={{ background: 'var(--ia-st-todo)' }} /> {mt('status.notStarted')}</span>
    <span><i className="map-legend-status" style={{ background: 'var(--ia-st-wip)' }} /> {mt('status.inProgress')}</span>
    <span><i className="map-legend-status" style={{ background: 'var(--ia-amber)' }} /> {mt('status.waiting')}</span>
    <span><i className="map-legend-status" style={{ background: 'var(--ia-st-done)' }} /> {mt('status.done')}</span>
   </div>
  </>
 )
}

export function ProductMapCanvasLegend() {
 const mt = useMapT()
 const [open, setOpen] = useState(() => !matchMedia('(max-width: 700px)').matches)
 const toggleRef = useRef<HTMLButtonElement>(null)
 return <div className="ia-canvas-legend" data-open={open ? 'true' : 'false'}>
  <MapButton ref={toggleRef} size="sm" icon="legend" className="ia-legend-toggle" aria-expanded={open} aria-controls="product-map-legend-body"
   onClick={() => setOpen(value => !value)}>
   {mt('icon.legend')} {open ? '▾' : '▸'}
  </MapButton>
  {open && <MapPopover id="product-map-legend-body" className="ia-legend-body" role="region" aria-label={mt('legend.canvasAria')}
   onClose={() => { setOpen(false); toggleRef.current?.focus() }}>
   <ProductMapLegendBody />
  </MapPopover>}
 </div>
}

export function ProductMapMilestoneFrames({
 editor,
 board,
 readonly,
 busy = false,
 pendingAssignCard,
 onAssign,
 onReorder,
 onClearFeedback,
 onOpenMilestones,
 onDragPreview,
}: {
 editor: Editor
 board: string | null
 readonly: boolean
 busy?: boolean
 pendingAssignCard?: string | null
 onAssign: (project: string, issue: string, milestone: string | null) => void
 onReorder: (board: string, ordered: string[]) => void
 onClearFeedback: () => void
 onOpenMilestones: (projectBoardId: string, trigger?: HTMLElement | null) => void
 onDragPreview?: (drag: LiveCanvasDrag | null) => void
}) {
 const mt = useMapT()
 const locale = useMapLocale()
 const unassignedLabel = mt('frames.unassigned')
 const tlCanvasEl = useTlCanvasElement(editor)
 const [gripDrag, setGripDrag] = useState<{ card: string; name: string; currentMilestone: string } | null>(null)
 const [gripDropTarget, setGripDropTarget] = useState<string | null>(null)
 const canceledRef = useRef(false)
 const lastPreviewKeyRef = useRef('')
 const callbacksRef = useRef({ onAssign, onReorder, onClearFeedback, onDragPreview })
 callbacksRef.current = { onAssign, onReorder, onClearFeedback, onDragPreview }
 const wasTranslatingRef = useRef<{
  card: string
  name: string
  currentMilestone: string
  hoveredFrameId: string | null
  targetSlotIndex: number | null
  currentSlotIndex: number
  outOfBounds: boolean
  startX: number
  startY: number
 } | null>(null)

 const projection = useValue('project milestone frames', () => {
  if (!board) return null
  let projectMilestones: { id: string; name: string }[] | undefined
  for (const record of editor.store.allRecords()) {
   if (record.typeName !== 'shape' || record.type !== 'note') continue
   const meta = projectedNoteMeta(record)
   if (meta?.card === board && normalizeCardType(meta.cardType) === 'bet') {
    projectMilestones = meta.milestones
    break
   }
  }
  if (!projectMilestones?.length) return null

  const allChildren: { card: string; rank: number }[] = []
  const issues: FrameIssue[] = []
  for (const id of editor.getSortedChildIdsForParent(pageId(board) as TLPageId)) {
   const shape = editor.getShape(id)
   if (!shape || shape.type !== 'note') continue
   const meta = projectedNoteMeta(shape)
   if (!meta?.placement || meta.board !== board) continue
   allChildren.push({ card: meta.card, rank: meta.rank ?? Infinity })
   if (normalizeCardType(meta.cardType) !== 'slice') continue
   issues.push({
    id: shape.id,
    card: meta.card,
    renderedText: meta.renderedText,
    milestone: meta.milestone ?? '',
    rank: meta.rank ?? Infinity,
    state: meta.state ?? null,
    x: shape.x,
    y: shape.y,
   })
  }
  const space = spaceOf(editor, pageId(board) as TLPageId)
  const allOrdered = allChildren.sort((a, b) => a.rank - b.rank).map(item => item.card)
  const frames = computeFrameGroups(projectMilestones, issues, unassignedLabel, space)
  const { x, y } = editor.pageToViewport({ x: levelShift(editor, pageId(board) as TLPageId), y: 0 })

  let nativeDrag: {
   card: string
   name: string
   currentMilestone: string
   hoveredFrameId: string | null
   targetSlotIndex: number | null
   currentSlotIndex: number
   ghostX: number | null
   ghostY: number | null
   sticky: boolean
   outOfBounds: boolean
   startX: number
   startY: number
  } | null = null

  if (!readonly && editor.isIn('select.translating')) {
   const selected = editor.getSelectedShapes()
   if (selected.length === 1) {
    const meta = projectedNoteMeta(selected[0])
    if (normalizeCardType(meta?.cardType) === 'slice' && meta?.board === board) {
     const bounds = editor.getShapePageBounds(selected[0].id)
     const center = bounds?.center
     const validIds = new Set(projectMilestones.map(item => item.id))
     const currentMilestone = meta.milestone && validIds.has(meta.milestone) ? meta.milestone : ''
     const hovered = center
      ? frames.find(frame => center.x >= frame.x - 24 && center.x <= frame.x + frame.w + 24 && center.y >= frame.y && center.y <= frame.y + frame.h)
      : undefined
     const homeFrame = frames.find(frame => frame.id === currentMilestone)
     const outOfBounds = Boolean(bounds && Math.abs(bounds.x - FRAME_PAD_X) > space.width)
     let targetSlotIndex: number | null = null
     let currentSlotIndex = -1
     let ghostX: number | null = null
     let ghostY: number | null = null
     let sticky = false
     const homeSlotIdx = homeFrame ? homeFrame.members.findIndex(m => m.card === meta.card) : -1
     const startX = homeFrame ? homeFrame.x + FRAME_PAD_X : FRAME_PAD_X
     const startY = homeFrame && homeSlotIdx >= 0
      ? homeFrame.y + FRAME_PAD_TOP + homeSlotIdx * (space.height + space.frameGap)
      : bounds?.y ?? 0
     if (hovered && hovered.id === currentMilestone) {
      currentSlotIndex = hovered.members.findIndex(m => m.card === meta.card)
      const others = hovered.members.filter(m => m.card !== meta.card)
      if (center && others.length > 0 && !outOfBounds) {
       targetSlotIndex = slotIndexFromCenterY(
        center.y,
        others.length,
        idx => hovered.y + FRAME_PAD_TOP + idx * (space.height + space.frameGap) + space.height / 2,
       )
       ghostX = hovered.x + FRAME_PAD_X + (targetSlotIndex % FRAME_COLS) * (space.width + 24)
       ghostY = hovered.y + FRAME_PAD_TOP + Math.floor(targetSlotIndex / FRAME_COLS) * (space.height + space.frameGap)
       if (bounds) {
        const cardScreen = editor.pageToViewport({ x: bounds.x, y: bounds.y })
        const slotScreen = editor.pageToViewport({ x: ghostX, y: ghostY })
        sticky = Math.hypot(cardScreen.x - slotScreen.x, cardScreen.y - slotScreen.y) <= 24
       }
      } else if (homeFrame && currentSlotIndex >= 0) {
       targetSlotIndex = currentSlotIndex
       ghostX = homeFrame.x + FRAME_PAD_X
       ghostY = homeFrame.y + FRAME_PAD_TOP + currentSlotIndex * (space.height + space.frameGap)
       if (bounds && !outOfBounds) {
        const cardScreen = editor.pageToViewport({ x: bounds.x, y: bounds.y })
        const slotScreen = editor.pageToViewport({ x: ghostX, y: ghostY })
        sticky = Math.hypot(cardScreen.x - slotScreen.x, cardScreen.y - slotScreen.y) <= 24
       }
      }
     } else if (hovered && hovered.id !== currentMilestone && !outOfBounds) {
      currentSlotIndex = homeSlotIdx
      targetSlotIndex = hovered.members.length
     } else if (homeFrame && !hovered) {
      currentSlotIndex = homeFrame.members.findIndex(m => m.card === meta.card)
      targetSlotIndex = currentSlotIndex >= 0 ? currentSlotIndex : null
      if (currentSlotIndex >= 0) {
       ghostX = homeFrame.x + FRAME_PAD_X
       ghostY = homeFrame.y + FRAME_PAD_TOP + currentSlotIndex * (space.height + space.frameGap)
      }
     }
     nativeDrag = {
      card: meta.card,
      name: meta.renderedText,
      currentMilestone,
      hoveredFrameId: hovered ? hovered.id : null,
      targetSlotIndex,
      currentSlotIndex,
      ghostX,
      ghostY,
      sticky,
      outOfBounds,
      startX,
      startY,
     }
    }
   }
  }

  return {
   allOrdered,
   frames,
   issues,
   parent: parentAnchor(editor, board),
   left: x,
   top: y,
   zoom: editor.getZoomLevel(),
   moving: editor.isIn('select.translating'),
   space,
   nativeDrag,
  }
 }, [editor, board, readonly, unassignedLabel])

 const milestoneStructureKey = projection?.frames.map(frame => `${frame.id}:${frame.members.map(m => m.card).join(',')}`).join('|') ?? ''
 const hasActiveFrameDrag = Boolean(projection?.nativeDrag)
 useEscCancelTranslating(hasActiveFrameDrag, canceledRef, () => {
  lastPreviewKeyRef.current = ''
  callbacksRef.current.onDragPreview?.(null)
 })

 useEffect(() => {
  if (!board || !projection) return
  const { space } = projection
  const active = projection.nativeDrag ?? null
  const previous = wasTranslatingRef.current
  const cb = callbacksRef.current
  if (active && !previous) {
   canceledRef.current = false
   cb.onClearFeedback()
  }
  const preview: LiveCanvasDrag | null = active && !active.outOfBounds && active.hoveredFrameId !== null && active.targetSlotIndex !== null
   ? (active.hoveredFrameId === active.currentMilestone
    ? {
      board,
      card: active.card,
      targetIndex: active.targetSlotIndex,
      currentIndex: active.currentSlotIndex,
      inSlotColumn: true,
      sticky: active.sticky,
      outOfBounds: false,
      milestoneId: active.currentMilestone,
     }
    : {
      board,
      card: active.card,
      targetIndex: active.targetSlotIndex,
      currentIndex: -1,
      inSlotColumn: true,
      sticky: false,
      outOfBounds: false,
      milestoneId: active.hoveredFrameId,
     })
   : null
  const previewKey = liveDragKey(preview)
  if (previewKey !== lastPreviewKeyRef.current) {
   lastPreviewKeyRef.current = previewKey
   cb.onDragPreview?.(preview)
  }

  if (active && !active.outOfBounds && active.hoveredFrameId === active.currentMilestone && active.targetSlotIndex !== null) {
   const home = projection.frames.find(f => f.id === active.currentMilestone)
   if (home) {
    const others = home.members.filter(m => m.card !== active.card)
    const updates: { id: TLShapeId; type: 'note'; x: number; y: number }[] = []
    others.forEach((item, othersIdx) => {
     const slot = othersIdx >= active.targetSlotIndex! ? othersIdx + 1 : othersIdx
     const slotX = home.x + FRAME_PAD_X + (slot % FRAME_COLS) * (space.width + 24)
     const slotY = home.y + FRAME_PAD_TOP + Math.floor(slot / FRAME_COLS) * (space.height + space.frameGap)
     if (Math.abs(item.x - slotX) > 0.5 || Math.abs(item.y - slotY) > 0.5) {
      updates.push({ id: item.id, type: 'note', x: slotX, y: slotY })
     }
    })
    layCards(editor, updates)
   }
  }

  let mutatedFromDrop = false
  if (!active && previous && !readonly) {
   const wasCanceled = canceledRef.current
   canceledRef.current = false
   const shape = editor.getShape(shapeId(placementId(board, previous.card)) as TLShapeId)
   const bounds = shape ? editor.getShapePageBounds(shape.id) : undefined
   const reverted = Boolean(bounds && Math.hypot(bounds.x - previous.startX, bounds.y - previous.startY) <= 2)
   if (!wasCanceled && !reverted && !previous.outOfBounds) {
    const center = bounds?.center
    const landed = center
     ? projection.frames.find(frame => center.x >= frame.x - 24 && center.x <= frame.x + frame.w + 24 && center.y >= frame.y && center.y <= frame.y + frame.h)
     : undefined
    if (landed && landed.id !== previous.currentMilestone) {
     mutatedFromDrop = true
     cb.onAssign(board, previous.card, landed.id || null)
    } else if (landed && landed.id === previous.currentMilestone && previous.targetSlotIndex !== null && previous.targetSlotIndex !== previous.currentSlotIndex) {
     const groupIds = landed.members.map(m => m.card)
     const reorderedGroup = reorderArray(groupIds, previous.card, previous.targetSlotIndex)
     const nextOrdered = reorderInAll(projection.allOrdered, groupIds, reorderedGroup)
     mutatedFromDrop = true
     cb.onReorder(board, nextOrdered)
    }
   }
  }
  wasTranslatingRef.current = active ? {
   card: active.card,
   name: active.name,
   currentMilestone: active.currentMilestone,
   hoveredFrameId: active.hoveredFrameId,
   targetSlotIndex: active.targetSlotIndex,
   currentSlotIndex: active.currentSlotIndex,
   outOfBounds: active.outOfBounds,
   startX: active.startX,
   startY: active.startY,
  } : null

  if (!active && !mutatedFromDrop && !pendingAssignCard && !busy) {
   syncProjectFrames(editor, board)
  }
 }, [
  editor, board, milestoneStructureKey,
  projection?.nativeDrag?.card, projection?.nativeDrag?.hoveredFrameId, projection?.nativeDrag?.targetSlotIndex,
  projection?.nativeDrag?.outOfBounds, projection?.nativeDrag?.sticky,
  projection?.moving, readonly, busy, pendingAssignCard,
 ])

 if (!projection || !board) return null
 const { frames, issues, parent, left, top, zoom, nativeDrag, space } = projection

 const activeHoverFrameId = gripDrag ? gripDropTarget : nativeDrag?.hoveredFrameId ?? null
 const activeDragSource = gripDrag ?? nativeDrag
 const hoveredFrame = activeHoverFrameId !== null ? frames.find(frame => frame.id === activeHoverFrameId) : undefined
 const showAssignCue = Boolean(
  activeDragSource && hoveredFrame && hoveredFrame.id !== activeDragSource.currentMilestone && !(nativeDrag?.outOfBounds),
 )
 const showReorderCue = Boolean(
  nativeDrag && !nativeDrag.outOfBounds && hoveredFrame && hoveredFrame.id === nativeDrag.currentMilestone &&
  nativeDrag.targetSlotIndex !== null && nativeDrag.targetSlotIndex !== nativeDrag.currentSlotIndex,
 )
 const provisionalMessage = nativeDrag?.outOfBounds
  ? mt('mindmap.releaseUnchanged')
  : showAssignCue && activeDragSource && hoveredFrame
   ? mt('frames.assignCue', { card: activeDragSource.name, frame: hoveredFrame.name })
   : showReorderCue && hoveredFrame && nativeDrag
    ? mt('frames.reorderCue', { frame: hoveredFrame.name, rank: nativeDrag.targetSlotIndex! + 1 })
    : null

 const ghostSlotEl = nativeDrag && nativeDrag.ghostX !== null && nativeDrag.ghostY !== null && !showAssignCue ? (
  <div
   className="ia-canvas-ghost-slot"
   data-sticky={nativeDrag.sticky ? 'true' : undefined}
   data-out-of-bounds={nativeDrag.outOfBounds ? 'true' : undefined}
   style={{ left: nativeDrag.ghostX, top: nativeDrag.ghostY, width: space.width, height: space.height }}
   aria-hidden="true"
  />
 ) : null

 return <>
  {tlCanvasEl && (ghostSlotEl || parent) && createPortal(
   <div className="ia-canvas-scene ia-canvas-underlay" style={{ left, top, transform: `scale(${zoom})` }}>
    {parent && <svg className="ia-mindmap-branches" width="1" height="1" aria-hidden="true">
     {frames.map(frame => <path key={frame.id} className="ia-mindmap-branch" data-way="true" d={branch(parent, { x: frame.x, y: frame.y + FRAME_PAD_TOP / 2 })} />)}
    </svg>}
    {ghostSlotEl}
   </div>,
   tlCanvasEl,
  )}
  <div className="ia-canvas-scene" data-dragging={Boolean(gripDrag) ? 'true' : undefined} style={{ left, top, transform: `scale(${zoom})` }}>
   {frames.map(frame => {
    const isDropReady = showAssignCue && hoveredFrame?.id === frame.id
    return <div className="ia-frame" key={frame.id || 'unassigned'} data-frame={frame.id} data-drop-ready={isDropReady ? 'true' : undefined}
     style={{ top: frame.y, width: frame.w, height: frame.h }} aria-label={frame.name}
     onDragOver={event => {
      if (readonly || !event.dataTransfer.types.includes('text/x-product-issue:' + board.toLowerCase())) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      setGripDropTarget(frame.id)
     }}
     onDragLeave={event => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setGripDropTarget(null)
     }}
     onDrop={event => {
      event.preventDefault()
      setGripDropTarget(null)
      const id = event.dataTransfer.getData('text/x-product-issue:' + board.toLowerCase())
      setGripDrag(null)
      if (id) callbacksRef.current.onAssign(board, id, frame.id || null)
     }}>
     <MapButton variant="ghost" className="ia-frame-title" onPointerDown={event => event.stopPropagation()}
      onClick={event => onOpenMilestones(board, event.currentTarget)}>
      {frame.id && <MapTypeIcon type="milestone" className="ia-frame-icon" />}
      <span>{frame.name}</span>
     </MapButton>
     <StatusBar segments={frame.members.map(member => statusForId(readProjectedStoreGraph(editor), member.card, locale))} />
    </div>
   })}
   {!tlCanvasEl && ghostSlotEl}
   {!readonly && issues.map(issue => {
    const frame = frames.find(f => f.members.some(m => m.card === issue.card))
    const slot = frame ? frame.members.findIndex(m => m.card === issue.card) : 0
    const gx = (frame ? frame.x : 0) + FRAME_PAD_X + (slot % FRAME_COLS) * (space.width + 24)
    const gy = (frame ? frame.y : 0) + FRAME_PAD_TOP + Math.floor(slot / FRAME_COLS) * (space.height + space.frameGap)
    return <MapButton key={issue.id} variant="ghost" size="sm" className="ia-frame-grip" draggable
     data-grip={issue.card} aria-label={mt('frames.dragAssignAria', { card: issue.renderedText })}
     title={mt('frames.dragAssignTitle')} style={{ left: gx + space.width - 46, top: gy + 4 }}
     onPointerDown={event => event.stopPropagation()}
     onDragStart={event => {
      onClearFeedback()
      event.dataTransfer.setData('text/x-product-issue:' + board.toLowerCase(), issue.card)
      event.dataTransfer.effectAllowed = 'move'
      const validIds = new Set(frames.map(item => item.id).filter(Boolean))
      setGripDrag({
       card: issue.card,
       name: issue.renderedText,
       currentMilestone: validIds.has(issue.milestone) ? issue.milestone : '',
      })
     }}
     onDragEnd={() => {
      setGripDropTarget(null)
      setGripDrag(null)
     }}>⠿</MapButton>
   })}
  </div>
  {provisionalMessage && <div role="status" className="ia-frame-drag-cue">{provisionalMessage}</div>}
 </>
}

export function ProductMapMindMap({
 editor,
 board,
 readonly,
 busy = false,
 onReorder,
 onClearFeedback,
 onDragPreview,
 add,
 gone,
 held,
 left: leftLine,
}: {
 editor: Editor
 board: string | null
 readonly: boolean
 busy?: boolean
 onReorder: (board: string, ordered: string[]) => void
 onClearFeedback: () => void
 onDragPreview?: (drag: LiveCanvasDrag | null) => void
 // Where a new goal or bet is added in its column, the line of the card he took away, and why a card stays.
 add?: ReactNode
 gone?: ReactNode
 held?: ReactNode
 // The way to drawings whose card is gone.
 left?: ReactNode
}) {
 const mt = useMapT()
 const locale = useMapLocale()
 const tlCanvasEl = useTlCanvasElement(editor)
 const canceledRef = useRef(false)
 const lastPreviewKeyRef = useRef('')
 const callbacksRef = useRef({ onReorder, onClearFeedback, onDragPreview })
 callbacksRef.current = { onReorder, onClearFeedback, onDragPreview }
 const wasTranslatingRef = useRef<{
  card: string
  currentIndex: number
  targetIndex: number
  outOfBounds: boolean
  startX: number
  startY: number
 } | null>(null)

 const projection = useValue('mind map layout', () => {
  if (!board) return null
  let boardTitle = editor.getCurrentPage().name
  let boardCardType: string | undefined
  let hasMilestones = false
  if (board !== star) {
   for (const record of editor.store.allRecords()) {
    if (record.typeName !== 'shape' || record.type !== 'note') continue
    const meta = projectedNoteMeta(record)
    if (meta?.card === board) {
     boardTitle = meta.renderedText
     boardCardType = normalizeCardType(meta.cardType)
     hasMilestones = boardCardType === 'bet' && Boolean(meta.milestones?.length)
     break
    }
   }
  }
  if (hasMilestones) return null

  const column = columnOf(editor, board), { items } = column
  const space = spaceOf(editor, pageId(board) as TLPageId)

  let nativeDrag: {
   card: string
   name: string
   currentIndex: number
   targetIndex: number
   sticky: boolean
   outOfBounds: boolean
  } | null = null

  if (!readonly && editor.isIn('select.translating')) {
   const selected = editor.getSelectedShapes()
   if (selected.length === 1) {
    const meta = projectedNoteMeta(selected[0])
    if (meta?.placement && meta.board === board) {
     const currentIndex = items.findIndex(item => item.card === meta.card)
     const bounds = editor.getShapePageBounds(selected[0].id)
     if (currentIndex >= 0 && bounds) {
      const outOfBounds = Math.abs(bounds.x - MINDMAP_CARD_X) > space.width
      const targetIndex = outOfBounds ? currentIndex : landing(column, meta.card, bounds.y)
      const cardScreen = editor.pageToViewport({ x: bounds.x, y: bounds.y })
      const slotScreen = editor.pageToViewport({ x: MINDMAP_CARD_X, y: items[targetIndex].slot })
      const screenDist = Math.hypot(cardScreen.x - slotScreen.x, cardScreen.y - slotScreen.y)
      const sticky = !outOfBounds && screenDist <= 24
      nativeDrag = {
       card: meta.card,
       name: meta.renderedText,
       currentIndex,
       targetIndex,
       sticky,
       outOfBounds,
      }
     }
    }
   }
  }

  const { x, y } = editor.pageToViewport({ x: levelShift(editor, pageId(board) as TLPageId), y: 0 })
  const way = levelsOf(editor).way.get()
  return {
   boardTitle,
   boardCardType,
   items,
   chosen: items.find(item => way.includes(pageId(item.card) as TLPageId))?.card,
   column,
   places: [...items.map(({ id, slot }) => ({ id, x: MINDMAP_CARD_X, y: slot })), ...column.folded.map(({ id, slot }) => ({ id, x: MINDMAP_CARD_X, y: slot })), ...board === star ? unplacedPlaces(editor) : []],
   left: x,
   top: y,
   zoom: editor.getZoomLevel(),
   moving: editor.isIn('select.translating'),
   space,
   nativeDrag,
   together: levelsOf(editor).levels().length > 0,
   parent: parentAnchor(editor, board),
   refused: columnsOf(editor).refused.get(),
   writing: columnsOf(editor).line.get()?.board === board ? columnsOf(editor).line.get()!.height : 0,
  }
 }, [editor, board, readonly])

 const placesKey = projection?.places.map(({ id, y }) => `${id} ${y}`).join() ?? ''
 const hasActiveMindDrag = Boolean(projection?.nativeDrag)
 useEscCancelTranslating(hasActiveMindDrag, canceledRef, () => {
  lastPreviewKeyRef.current = ''
  callbacksRef.current.onDragPreview?.(null)
 })

 useEffect(() => {
  if (!board || !projection) return
  const { space } = projection
  const active = projection.nativeDrag ?? null
  const previous = wasTranslatingRef.current
  const cb = callbacksRef.current
  if (active && !previous) {
   canceledRef.current = false
   cb.onClearFeedback()
  }
  const preview: LiveCanvasDrag | null = active
   ? {
     board,
     card: active.card,
     targetIndex: active.targetIndex,
     currentIndex: active.currentIndex,
     inSlotColumn: !active.outOfBounds,
     sticky: active.sticky,
     outOfBounds: active.outOfBounds,
    }
   : null
  const previewKey = liveDragKey(preview)
  if (previewKey !== lastPreviewKeyRef.current) {
   lastPreviewKeyRef.current = previewKey
   cb.onDragPreview?.(preview)
  }

  if (active) {
   const others = projection.items.filter(item => item.card !== active.card)
   const updates: { id: TLShapeId; type: 'note'; x: number; y: number }[] = []
   others.forEach((item, othersIdx) => {
    const slot = othersIdx >= active.targetIndex ? othersIdx + 1 : othersIdx
    const slotX = MINDMAP_CARD_X
    const slotY = projection.items[slot].slot
    if (Math.abs(item.x - slotX) > 0.5 || Math.abs(item.y - slotY) > 0.5) {
     updates.push({ id: item.id, type: 'note', x: slotX, y: slotY })
    }
   })
   layCards(editor, updates)
  }

  let reorderedFromDrop = false
  if (!active && previous && !readonly) {
   const wasCanceled = canceledRef.current
   canceledRef.current = false
   const shape = editor.getShape(shapeId(placementId(board, previous.card)) as TLShapeId)
   const bounds = shape ? editor.getShapePageBounds(shape.id) : undefined
   const reverted = Boolean(bounds && Math.hypot(bounds.x - previous.startX, bounds.y - previous.startY) <= 2)
   if (!wasCanceled && !reverted && !previous.outOfBounds && previous.targetIndex !== previous.currentIndex) {
    const nextOrdered = orderAfter(projection.column, previous.card, previous.targetIndex)
    reorderedFromDrop = true
    cb.onReorder(board, nextOrdered)
   }
  }
  wasTranslatingRef.current = active ? {
   card: active.card,
   currentIndex: active.currentIndex,
   targetIndex: active.targetIndex,
   outOfBounds: active.outOfBounds,
   startX: MINDMAP_CARD_X,
   startY: projection.items[active.currentIndex].slot,
  } : null

  if (!active && !reorderedFromDrop && !busy && !editor.isIn('select.translating')) {
   layCards(editor, projection.places.filter(({ id, x, y }) => { const at = editor.getShape(id)!; return Math.abs(at.x - x) > 0.5 || Math.abs(at.y - y) > 0.5 }))
  }
 }, [
  editor, board, placesKey,
  projection?.nativeDrag?.card, projection?.nativeDrag?.targetIndex,
  projection?.nativeDrag?.outOfBounds, projection?.nativeDrag?.sticky,
  projection?.moving, readonly, busy,
 ])

 if (!projection || !board) return null
 const { boardTitle, boardCardType, items, chosen, column, left, top, zoom, nativeDrag, together, parent, space, writing, refused } = projection
 const stays = refused?.board === board ? items.find(({ card }) => card === refused.card) : undefined
 const rootY = 16
 const rootAnchorX = parent?.x ?? MINDMAP_ROOT_WIDTH
 const rootAnchorY = parent?.y ?? rootY + 34
 const svgWidth = Math.max(MINDMAP_CARD_X, ...items.map(it => it.x + space.width + 20))
 const maxBranchY = Math.max(rootAnchorY + 40, ...items.map(it => it.y + space.height + 40), (column.add ?? 0) + writing + 40)
 const dragDot = (() => {
  if (!nativeDrag) return null
  const dragged = items.find(it => it.card === nativeDrag.card)
  if (!dragged) return null
  const endX = dragged.x + space.width < rootAnchorX ? dragged.x + space.width : dragged.x
  const endY = dragged.y + space.height / 2
  return { endX, endY, sticky: nativeDrag.sticky, outOfBounds: nativeDrag.outOfBounds }
 })()
 const cueText = nativeDrag
  ? (nativeDrag.outOfBounds
    ? mt('mindmap.releaseUnchanged')
    : nativeDrag.targetIndex !== nativeDrag.currentIndex
     ? mt('mindmap.moveToRankShort', { rank: orderAfter(column, nativeDrag.card, nativeDrag.targetIndex).indexOf(nativeDrag.card) + 1 })
     : null)
  : null

 const branchesEl = (items.length > 0 || writing > 0) && (parent || !together) ? (
  <svg className="ia-mindmap-branches" width={svgWidth} height={maxBranchY} aria-hidden="true">
   {items.map((item) => {
    const isDragged = nativeDrag?.card === item.card
    const endX = item.x + space.width < rootAnchorX ? item.x + space.width : item.x
    const endY = item.y + space.height / 2
    const d = branch({ x: rootAnchorX, y: rootAnchorY }, { x: endX, y: endY })
    return (
     <path
      key={item.id}
      d={d}
      className="ia-mindmap-branch"
      data-way={together && (!chosen || chosen === item.card) ? 'true' : undefined}
      data-dragging={isDragged ? 'true' : undefined}
      data-sticky={isDragged && nativeDrag?.sticky ? 'true' : undefined}
      data-out-of-bounds={isDragged && nativeDrag?.outOfBounds ? 'true' : undefined}
     />
    )
   })}
   {parent && writing > 0 && <path className="ia-mindmap-branch" data-dragging="true" d={branch({ x: rootAnchorX, y: rootAnchorY }, { x: MINDMAP_CARD_X, y: column.add! + writing / 2 })} />}
   {dragDot && (
    <circle
     cx={dragDot.endX}
     cy={dragDot.endY}
     r={dragDot.sticky ? 6 : 4}
     className="ia-mindmap-dot"
     data-sticky={dragDot.sticky ? 'true' : undefined}
     data-out-of-bounds={dragDot.outOfBounds ? 'true' : undefined}
    />
   )}
  </svg>
 ) : null

 const ghostSlotEl = nativeDrag ? (
  <div
   className="ia-canvas-ghost-slot"
   data-sticky={nativeDrag.sticky ? 'true' : undefined}
   data-out-of-bounds={nativeDrag.outOfBounds ? 'true' : undefined}
   style={{ left: MINDMAP_CARD_X, top: items[nativeDrag.targetIndex].slot, width: space.width, height: space.height }}
   aria-hidden="true"
  />
 ) : null

 return <>
  {tlCanvasEl && (branchesEl || ghostSlotEl) && createPortal(
   <div className="ia-canvas-scene ia-canvas-underlay" style={{ left, top, transform: `scale(${zoom})` }}>
    {branchesEl}
    {ghostSlotEl}
   </div>,
   tlCanvasEl,
  )}
  <div className="ia-canvas-scene ia-mindmap-scene" style={{ left, top, transform: `scale(${zoom})` }}>
   {!together && <div className="ia-mindmap-root" style={{ left: 0, top: rootY, width: MINDMAP_ROOT_WIDTH }}>
    <div className="ia-mindmap-root-head">
     {board === star ? <MapIcon name="home" label={mt('type.star')} /> : <MapTypeIcon type={boardCardType} />}
     <span>{board === star ? mt('type.star') : (boardCardType ? cardTypeLabel(boardCardType, locale) : mt('type.boardFallback'))}</span>
    </div>
    <strong className="ia-mindmap-root-title" title={boardTitle}>{boardTitle}</strong>
   </div>}
   {add && column.add !== undefined && <div className="column-add" style={{ left: MINDMAP_CARD_X, top: column.add, width: space.width }}>{add}</div>}
   {column.gone !== undefined && <div className="column-add" style={{ left: MINDMAP_CARD_X, top: column.gone, width: space.width }}>{gone}</div>}
   {stays && <div className="column-add" style={{ left: MINDMAP_CARD_X, top: stays.slot + space.height + 6 }}>{held}</div>}
   {column.left !== undefined && <div className="column-line" style={{ left: MINDMAP_CARD_X, top: column.left, width: space.width }}>{leftLine}</div>}
   {column.line && <div className="column-line" style={{ left: MINDMAP_CARD_X, top: column.line.y, width: space.width }}>
    {column.line.kind === 'bets' ? mt('column.older') : <button type="button" data-testid="product-map.other-goals" aria-expanded={column.line.open}
     onPointerDown={event => event.stopPropagation()} onClick={() => columnsOf(editor).open.set(!column.line!.open)}>{mt(column.line.open ? 'column.fold' : 'time.other', { n: column.line.n })}</button>}
   </div>}
   {!tlCanvasEl && branchesEl}
   {!tlCanvasEl && ghostSlotEl}
  </div>
  {cueText && (
   <div role="status" className="ia-frame-drag-cue" data-out-of-bounds={nativeDrag?.outOfBounds ? 'true' : undefined}>
    {cueText}
   </div>
  )}
 </>
}
