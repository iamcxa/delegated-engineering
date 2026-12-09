import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { t } from '../../lib/product-map-labels.mjs'
import { star } from '../../lib/product-map.mjs'
import type { Box } from '../../lib/tech-tree-lines.mjs'
import { previewRefusal, shortName, type Link } from './dependency-lines'
import type { TreeModel } from './TechTreeView'

const RESULT_MS = 7000
const REFUSAL_MS = 4000
const UNDONE_MS = 3000

export type LinkDrag = { from: string; over: string | null; refused: string; x: number; y: number }
type Note = { text: string; tone: 'ok' | 'no'; anchor: string; undo?: Link; ms: number }

type Props = {
 model: TreeModel
 boxes: Record<string, Box>
 zoom: number
 locale: string
 grab: string | null
 drag: LinkDrag | null
 onDrag: (drag: LinkDrag | null) => void
 onLeave: () => void
 onFlash: (link: Link | null) => void
 onLink: (link: Link) => Promise<string>
 onUnlink: (link: Link) => Promise<string>
}

// Drag the dot on a card's right edge onto another card, and the dropped-on card waits for this one. Rendered inside the zoomed world.
export function TechTreeLink({ model, boxes, zoom, locale, grab, drag, onDrag, onLeave, onFlash, onLink, onUnlink }: Props) {
 const mt = (key: string, values?: Record<string, string>) => t(key, values, locale)
 const anchorRef = useRef<HTMLDivElement>(null)
 const noteRef = useRef<HTMLDivElement>(null)
 const labelRef = useRef<HTMLDivElement>(null)
 const [note, setNote] = useState<Note | null>(null)
 const name = (id: string) => shortName(model.cards.find(card => card.id === id)?.text ?? id)
 const from = drag?.from ?? grab
 const box = from && from !== star ? boxes[from] : undefined

 const clearNote = () => { setNote(null); onFlash(null) }
 useEffect(() => () => { onFlash(null); onDrag(null) }, [])

 const at = (event: ReactPointerEvent) => {
  const world = anchorRef.current!.closest('.tt-world')!.getBoundingClientRect()
  const over = document.elementsFromPoint(event.clientX, event.clientY)
   .map(element => element.closest<HTMLElement>('.tt-node')).find(Boolean)?.dataset.id
  return { x: (event.clientX - world.left) / zoom, y: (event.clientY - world.top) / zoom, over: over && over !== star ? over : null }
 }
 const move = (source: string, event: ReactPointerEvent) => {
  const { x, y, over } = at(event)
  const target = over === source ? null : over
  onDrag({ from: source, over: target, refused: target ? previewRefusal(model, { blocker: source, blocked: target }, locale) : '', x, y })
 }

 const drop = async (link: Link) => {
  const refused = await onLink(link)
  if (refused) { setNote({ text: refused, tone: 'no', anchor: link.blocked, ms: REFUSAL_MS }); return }
  onFlash(link)
  setNote({ text: mt('link.added', { blocked: name(link.blocked), blocker: name(link.blocker) }), tone: 'ok', anchor: link.blocked, undo: link, ms: RESULT_MS })
 }

 const undo = async (link: Link) => {
  clearNote()
  const refused = await onUnlink(link)
  setNote(refused
   ? { text: refused, tone: 'no', anchor: link.blocked, ms: REFUSAL_MS }
   : { text: mt('link.undone', { blocked: name(link.blocked), blocker: name(link.blocker) }), tone: 'ok', anchor: link.blocked, ms: UNDONE_MS })
 }

 useEffect(() => {
  if (!note) return
  const timer = window.setTimeout(clearNote, note.ms)
  return () => window.clearTimeout(timer)
 }, [note])

 // A refusal is about the drag just made, so the next action takes it down.
 useEffect(() => {
  if (note?.tone !== 'no') return
  const dismiss = (event: Event) => { if (!noteRef.current?.contains(event.target as Node)) clearNote() }
  window.addEventListener('pointerdown', dismiss, true)
  window.addEventListener('keydown', dismiss, true)
  return () => {
   window.removeEventListener('pointerdown', dismiss, true)
   window.removeEventListener('keydown', dismiss, true)
  }
 }, [note])

 // While the line shows, ⌘Z takes the dragged link back; tldraw's own undo must not run under it.
 useEffect(() => {
  const link = note?.undo
  if (!link) return
  const onUndoKey = (event: KeyboardEvent) => {
   if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z') return
   if ((event.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')) return
   event.preventDefault()
   event.stopPropagation()
   void undo(link)
  }
  window.addEventListener('keydown', onUndoKey, true)
  return () => window.removeEventListener('keydown', onUndoKey, true)
 })

 useEffect(() => {
  if (!drag) return
  const cancel = (event: KeyboardEvent) => {
   if (event.key !== 'Escape') return
   event.preventDefault()
   event.stopPropagation()
   onDrag(null)
  }
  window.addEventListener('keydown', cancel, true)
  return () => window.removeEventListener('keydown', cancel, true)
 }, [drag])

 const clearRightOf = (room: Element) => room.getBoundingClientRect().right - (room.querySelector('.product-map-detail')?.getBoundingClientRect().width ?? 0) - 12

 useLayoutEffect(() => {
  const label = labelRef.current
  const room = label?.closest('.product-map-room')
  if (!label || !room || !drag) return
  label.style.left = `${drag.x + 14}px`
  if (label.getBoundingClientRect().right > clearRightOf(room)) label.style.left = `${drag.x - 14 - label.offsetWidth}px`
 })

 // The line sits beside the dropped-on card: the first side that covers no card's title, and of those the one covering least.
 useLayoutEffect(() => {
  const line = noteRef.current
  const anchor = note && boxes[note.anchor]
  const room = line?.closest('.product-map-room')
  if (!line || !note || !anchor || !room) return
  const { offsetWidth: w, offsetHeight: h } = line
  const covered = (selector: string) => room.querySelector(selector)?.getBoundingClientRect().width ?? 0
  const bounds = room.getBoundingClientRect()
  const clearRight = clearRightOf(room)
  const clearLeft = bounds.left + covered('.product-map-outline:not([hidden])') + covered('.product-map-batch:not([hidden])') + 8
  const cards = [...line.closest('.tt-world')!.querySelectorAll<HTMLElement>('.tt-node')]
  const titles = cards.flatMap(card => [...card.querySelectorAll('.tt-cc-title')]).map(title => title.getBoundingClientRect())
  const area = (a: DOMRect, b: DOMRect) =>
   Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
  const inside = [anchor.x + 4, anchor.y + anchor.h - h - 4]
  const spots = [[anchor.x, anchor.y + anchor.h + 4], [anchor.x, anchor.y - h - 4], [anchor.x + anchor.w + 8, anchor.y + (anchor.h - h) / 2],
   [anchor.x - w - 8, anchor.y + (anchor.h - h) / 2], inside]
  let best: { cost: number; left: number; top: number } | null = null
  for (const [left, top] of spots) {
   line.style.left = `${left}px`
   line.style.top = `${top}px`
   const over = line.getBoundingClientRect().right - clearRight
   const shifted = over > 0 ? left - over / zoom : left
   line.style.left = `${shifted}px`
   const rect = line.getBoundingClientRect()
   if (rect.left < clearLeft || titles.some(title => area(rect, title) > 0)) continue
   const cost = cards.reduce((sum, card) => sum + area(rect, card.getBoundingClientRect()) * (card.dataset.id === note.anchor ? 0.5 : 1), 0)
   if (!best || cost < best.cost) best = { cost, left: shifted, top }
  }
  line.style.left = `${best?.left ?? inside[0]}px`
  line.style.top = `${best?.top ?? inside[1]}px`
 }, [note, model.dependencies, boxes, zoom])

 const source = drag ? boxes[drag.from] : undefined
 const label = drag && (drag.refused ||
  (drag.over ? mt('link.willWait', { blocked: name(drag.over), blocker: name(drag.from) }) : mt('link.hint')))

 return <div ref={anchorRef}>
  {box && from && <button type="button" className="tt-link-handle" data-testid="tech-tree.link-handle" data-from={from} data-on={String(Boolean(drag))}
   aria-label={mt('link.handleAria')} title={mt('link.handleTitle')} style={{ left: box.x + box.w, top: box.y + box.h / 2 }}
   onClick={event => event.stopPropagation()}
   onMouseLeave={event => {
    const next = event.relatedTarget as Element | null
    if (!drag && next?.closest?.('.tt-node')?.getAttribute('data-id') !== from) onLeave()
   }}
   onPointerDown={event => {
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    clearNote()
    move(from, event)
   }}
   onPointerMove={event => { if (drag) move(drag.from, event) }}
   onPointerUp={event => {
    if (!drag) return
    const { over } = at(event)
    onDrag(null)
    if (over) void drop({ blocker: drag.from, blocked: over })
   }}
   onPointerCancel={() => onDrag(null)} />}
  {drag && source && <>
   <svg className="tt-lines tt-ghost" data-tone={drag.refused ? 'no' : drag.over ? 'ok' : ''} aria-hidden="true">
    <defs><marker id="tt-garr" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" /></marker></defs>
    <path className="tt-ghost-line" d={`M${source.x + source.w},${source.y + source.h / 2} L${drag.x},${drag.y}`} markerEnd="url(#tt-garr)" />
   </svg>
   <div ref={labelRef} className="tt-ghost-label map-shared-surface" data-testid="tech-tree.link-label" data-tone={drag.refused ? 'no' : ''}
    style={{ top: drag.y + 14 }}>{label}</div>
  </>}
  {note && <div ref={noteRef} className="tt-link-note map-shared-surface" role="status" data-testid="tech-tree.link-note" data-tone={note.tone}
   onClick={event => event.stopPropagation()}>
   <span>{note.text}</span>
   {note.undo && <button type="button" className="tt-link-undo" data-testid="tech-tree.link-undo" onClick={() => { void undo(note.undo!) }}>{mt('link.undo')}</button>}
  </div>}
 </div>
}
