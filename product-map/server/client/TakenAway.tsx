import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useValue, type Editor, type TLPageId } from 'tldraw'
import { pageId } from '../../lib/product-map.mjs'
import { spaceOf } from './cards'
import { short } from './AddLine'
import { boardsLeft, columnOf, columnsOf, type Gone, type Refused } from './columns'
import { showBox } from './levels'
import { MapButton, MapMenu, MapMenuItem, useMapT } from './ProductMapUI'

export type Taking = { undo: (gone: Gone) => void; yes: (held: Refused) => void; lead: (refused: Refused) => { label: string; run?: (by: HTMLElement) => void } }

// The card he took away, where it stood. It can be brought back until he adds or takes away another, or closes the page.
export function GoneLine({ editor, taking }: { editor: Editor; taking: Taking }) {
 const mt = useMapT()
 const gone = useValue('card taken away', () => columnsOf(editor).gone.get(), [editor])
 const undo = useRef<HTMLButtonElement>(null)
 useEffect(() => { undo.current?.focus({ preventScroll: true }) }, [gone?.back])
 return gone ? <p role="status" className="card-gone"><span>{mt('gone.taken')}</span><i title={gone.name}>{gone.name}</i><span>{mt('gone.takenEnd')}</span>
  <button ref={undo} type="button" className="card-door" onPointerDown={event => event.stopPropagation()} onClick={() => taking.undo(gone)}>{mt('card.undo')}</button></p> : null
}

// Why a card stays, under the card, with one press to what keeps it; or the question whether it goes, which a press elsewhere answers with no.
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
 if (held.ask) return <div ref={box} role="dialog" aria-label={mt('menu.takeAway')} className="card-held map-shared-surface" onPointerDown={event => event.stopPropagation()}>
  <p>{held.text}</p>
  <MapButton size="sm" onClick={() => refused.set(undefined)}>{mt('gone.keep')}</MapButton>
  <MapButton size="sm" onClick={() => taking.yes(held)}>{mt('menu.takeAway')}</MapButton>
 </div>
 const { label, run } = taking.lead(held)
 return <div ref={box} role="status" className="card-held map-shared-surface" onPointerDown={event => event.stopPropagation()}>
  <p><b>{mt('gone.not')}</b>{held.text}</p>
  <MapButton size="sm" onClick={event => { const by = event.currentTarget; refused.set(undefined); run?.(by) }}>{label}</MapButton>
 </div>
}

// What he drew on a card that is no longer on the map is still there, on the board of that card. This leads to it.
export function LeftLine({ editor, open }: { editor: Editor; open: (page: TLPageId) => void }) {
 const mt = useMapT()
 const boards = useValue('boards without a card', () => boardsLeft(editor).map(({ id, name }) => ({ id, name })), [editor])
 const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
 if (!boards.length) return null
 const [{ id, name }] = boards, one = boards.length === 1
 return <>
  <button type="button" data-testid="product-map.left" title={one ? mt('left.title', { name }) : undefined} aria-haspopup={one ? undefined : 'menu'} onPointerDown={event => event.stopPropagation()}
   onClick={event => { const { left, bottom } = event.currentTarget.getBoundingClientRect(); one ? open(id) : setMenu({ x: left, y: bottom + 4 }) }}>{one ? mt('left.one', { name: short(name) }) : mt('left.many', { n: boards.length })}</button>
  {menu && createPortal(<MapMenu away x={menu.x} y={menu.y} aria-label={mt('left.many', { n: boards.length })} onClose={() => setMenu(null)}>
   {boards.map(({ id, name }) => <MapMenuItem key={id} icon="board" onClick={() => { setMenu(null); open(id) }}>{name}</MapMenuItem>)}
  </MapMenu>, editor.getContainer().closest('.product-map-room')!)}
 </>
}
