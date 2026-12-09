import { useEffect, useRef, useState } from 'react'
import { focusLayout } from '../../lib/tech-tree.mjs'
import type { Chips } from '../../lib/tech-tree.mjs'
import { t } from '../../lib/product-map-labels.mjs'
import { MapButton, MapInput, MapMenuItem, MapPopover, MapTypeIcon } from './ProductMapUI'
import { CardChips } from './TechTreeChips'
import type { TreeModel } from './TechTreeView'
import type { Link } from './dependency-lines'

const PICK_LIMIT = 6

type Props = {
 model: TreeModel
 chips: Record<string, Chips>
 types: Record<string, string | undefined>
 card: string
 locale: string
 readonly: boolean
 subtreeOf: string | null
 onSelect: (card: string) => void
 // Both resolve to the line to show when the server refused, or '' when the map changed.
 onDepend: (link: Link, me: string) => Promise<string>
 onUndepend: (link: Link, me: string) => Promise<string>
}

export function CardRelations({ model, chips, types, card, locale, readonly, subtreeOf, onSelect, onDepend, onUndepend }: Props) {
 const mt = (key: string, values?: Record<string, string | number>) => t(key, values, locale)
 const names = new Map(model.cards.map(entry => [entry.id, entry.text]))
 const lanes = subtreeOf && names.has(subtreeOf) ? focusLayout(model, subtreeOf).lanes : null
 const [open, setOpen] = useState(false)
 const [query, setQuery] = useState('')
 const [picked, setPicked] = useState<{ id: string; text: string } | null>(null)
 const [error, setError] = useState('')
 const [removeError, setRemoveError] = useState('')
 const [busy, setBusy] = useState(false)
 const anchorRef = useRef<HTMLDivElement>(null)
 const addRef = useRef<HTMLButtonElement>(null)

 const blockers = model.dependencies.filter(d => d.blocked === card).map(d => d.blocker)
 const blocked = model.dependencies.filter(d => d.blocker === card).map(d => d.blocked)
 const related = new Set([card, ...blockers, ...blocked])
 const hits = model.cards.filter(entry => !related.has(entry.id) && entry.text.toLowerCase().includes(query.trim().toLowerCase()))

 const close = (refocus = false) => {
  setOpen(false)
  setQuery('')
  setPicked(null)
  setError('')
  if (refocus) addRef.current?.focus()
 }

 useEffect(() => {
  if (!open) return
  const outside = (event: MouseEvent) => {
   if (!anchorRef.current?.contains(event.target as Node)) close()
  }
  document.addEventListener('mousedown', outside)
  return () => document.removeEventListener('mousedown', outside)
 }, [open])

 const add = async (link: Link) => {
  if (busy) return
  setBusy(true)
  setError('')
  const refused = await onDepend(link, card)
  setBusy(false)
  if (refused) setError(refused)
  else close(true)
 }

 const remove = async (link: Link) => {
  if (busy) return
  setBusy(true)
  setRemoveError('')
  setRemoveError(await onUndepend(link, card))
  setBusy(false)
 }

 const rows = [
  ['blocked-by', mt('relations.blockedBy'), blockers, (other: string) => ({ blocker: other, blocked: card })],
  ['blocks', mt('relations.blocks'), blocked, (other: string) => ({ blocker: card, blocked: other })],
 ] as const

 return <section aria-label={mt('relations.title')} data-testid="product-map.detail-relations">
  <h3>{mt('relations.title')}</h3>
  {lanes && <p className="tt-rel-sum" data-testid="product-map.detail-subtree">{mt('relations.subtree', {
   blockers: lanes.left.cards.length + lanes.left.more, blocked: lanes.right.cards.length + lanes.right.more,
  })}</p>}
  {rows.map(([key, label, ids, linkTo]) => <div key={key} className="tt-rel" data-rel={key}>
   <span className="tt-rel-k">{label}</span>
   <div>{ids.length === 0 ? <div className="tt-rel-row"><span className="tt-empty">{mt('relations.none')}</span></div>
    : ids.map(id => <div key={id} className="tt-rel-row">
     <button type="button" className="tt-link" data-rel-card={id} title={names.get(id)} onClick={() => onSelect(id)}>{names.get(id) ?? id}</button>
     <CardChips chips={chips[id] && { ...chips[id], blocked: false, startable: false }} locale={locale} />
     {!readonly && <MapButton variant="ghost" size="sm" className="tt-rel-x" data-rel-remove={id} disabled={busy}
      aria-label={mt('relations.remove')} title={mt('relations.remove')} onClick={() => { void remove(linkTo(id)) }}>✕</MapButton>}
    </div>)}</div>
  </div>)}
  {removeError && <p role="alert" className="map-field-error">{removeError}</p>}
  {!readonly && <div className="product-map-detail-buttons">
   <div className="map-detail-pill-anchor" ref={anchorRef}>
    <MapButton ref={addRef} size="sm" icon="add" data-testid="product-map.detail-depend" aria-expanded={open}
     onClick={() => { if (open) close(); else setOpen(true) }}>{mt('relations.add')}</MapButton>
    {open && <MapPopover aria-label={mt('relations.add')} role="dialog" className="map-detail-popover" data-testid="product-map.depend-popover"
     onClose={() => close(true)}>
     {picked ? <>
      <div className="tt-pop-picked"><MapTypeIcon type={types[picked.id] as never} /><span>{picked.text}</span>
       <button type="button" className="tt-link" onClick={() => { setPicked(null); setError('') }}>{mt('relations.repick')}</button></div>
      <div className="product-map-detail-parents tt-dir" role="group" aria-label={mt('relations.direction')}>
       <MapButton autoFocus data-dir="other-first" disabled={busy} title={mt('relations.otherFirstTitle', { name: picked.text })}
        onClick={() => { void add({ blocker: picked.id, blocked: card }) }}>
        <span className="tt-dir-name">{picked.text}</span><span>{mt('relations.goesFirst')}</span></MapButton>
       <MapButton data-dir="this-first" disabled={busy} title={mt('relations.thisFirstTitle', { name: picked.text })}
        onClick={() => { void add({ blocker: card, blocked: picked.id }) }}>{mt('relations.thisFirst')}</MapButton>
      </div>
     </> : <>
      <MapInput autoFocus aria-label={mt('relations.search')} placeholder={mt('relations.searchPlaceholder')} value={query}
       onChange={event => setQuery(event.currentTarget.value)} />
      <div className="tt-pop-list" role="listbox">
       {hits.slice(0, PICK_LIMIT).map(entry => <MapMenuItem key={entry.id} role="option" data-pick={entry.id}
        onClick={() => setPicked(entry)}>
        <MapTypeIcon type={types[entry.id] as never} /><span className="tt-pop-name">{entry.text}</span></MapMenuItem>)}
       {hits.length === 0 && <div className="tt-none">{mt('dep.refuseUnknown')}</div>}
       {hits.length > PICK_LIMIT && <div className="tt-none">{mt('relations.more', { n: hits.length - PICK_LIMIT })}</div>}
      </div>
     </>}
     {error && <p role="alert" className="map-field-error" data-testid="product-map.depend-error">{error}</p>}
    </MapPopover>}
   </div>
  </div>}
 </section>
}
