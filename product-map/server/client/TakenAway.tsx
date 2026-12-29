import { useEffect, useRef } from 'react'
import { useValue, type Editor, type TLPageId } from 'tldraw'
import { pageId } from '../../lib/product-map.mjs'
import { spaceOf } from './cards'
import { columnOf, columnsOf, type Refused } from './columns'
import { showBox } from './levels'
import { MapButton, useMapT } from './ProductMapUI'

export type Taking = { undo: () => void; lead: (refused: Refused) => { label: string; run?: (by: HTMLElement) => void } }

// The card he took away, where it stood. It can be brought back until he adds or takes away another, or closes the page.
export function GoneLine({ editor, taking }: { editor: Editor; taking: Taking }) {
 const mt = useMapT()
 const gone = useValue('card taken away', () => columnsOf(editor).gone.get(), [editor])
 const undo = useRef<HTMLButtonElement>(null)
 useEffect(() => { undo.current?.focus({ preventScroll: true }) }, [gone?.back])
 return gone ? <p role="status" className="card-gone"><span>{mt('gone.taken')}</span><i title={gone.name}>{gone.name}</i><span>{mt('gone.takenEnd')}</span>
  <button ref={undo} type="button" className="card-door" onPointerDown={event => event.stopPropagation()} onClick={taking.undo}>{mt('card.undo')}</button></p> : null
}

// Why a card stays, under the card, with one press to what keeps it.
export function HeldNote({ editor, taking }: { editor: Editor; taking: Taking }) {
 const mt = useMapT()
 const { refused } = columnsOf(editor)
 const held = useValue('card that stays', () => refused.get(), [refused])
 const box = useRef<HTMLDivElement>(null)
 useEffect(() => {
  if (!held) return
  box.current!.querySelector('button')!.focus({ preventScroll: true })
  const item = columnOf(editor, held.board).items.find(({ card }) => card === held.card), page = pageId(held.board) as TLPageId
  if (item && box.current!.closest('.ia-canvas-scene')) showBox(editor, page, item.slot, spaceOf(editor, page).height + 6 + box.current!.offsetHeight)
  const press = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) refused.set(undefined) }
  const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); refused.set(undefined) } }
  window.addEventListener('pointerdown', press, true)
  window.addEventListener('keydown', key, true)
  return () => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('keydown', key, true) }
 }, [held])
 if (!held) return null
 const { label, run } = taking.lead(held)
 return <div ref={box} role="status" className="card-held map-shared-surface" onPointerDown={event => event.stopPropagation()}>
  <p><b>{mt('gone.not')}</b>{held.text}</p>
  <MapButton size="sm" onClick={event => { const by = event.currentTarget; refused.set(undefined); run?.(by) }}>{label}</MapButton>
 </div>
}
