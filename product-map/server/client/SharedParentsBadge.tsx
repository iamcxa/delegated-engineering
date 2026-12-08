import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { MapPill, MapPopover, useMapT } from './ProductMapUI'

export function SharedParentsBadge({ parents, className = '', stopPropagation = false }: {
 parents: string[]
 className?: string
 stopPropagation?: boolean
}) {
 const mt = useMapT()
 const [hovered, setHovered] = useState(false)
 const [focused, setFocused] = useState(false)
 const [pinned, setPinned] = useState(false)
 const [pos, setPos] = useState<{ left: number; top: number; maxWidth: number }>({ left: 8, top: 8, maxWidth: 260 })
 const buttonRef = useRef<HTMLButtonElement>(null)
 const popoverRef = useRef<HTMLDivElement>(null)

 const open = parents.length > 1 && (hovered || focused || pinned)

 const updatePosition = () => {
  const button = buttonRef.current
  if (!button) return
  const rect = button.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const margin = 8
  const maxWidth = Math.max(120, Math.min(260, vw - margin * 2))
  const popRect = popoverRef.current?.getBoundingClientRect()
  const width = popRect?.width ?? maxWidth
  const height = popRect?.height ?? 60

  let left = rect.left
  if (left + width > vw - margin) left = rect.right - width
  left = Math.max(margin, Math.min(left, vw - width - margin))

  let top = rect.bottom + 4
  if (top + height > vh - margin && rect.top - 4 - height >= margin) {
   top = rect.top - height - 4
  } else {
   top = Math.max(margin, Math.min(top, vh - height - margin))
  }
  setPos({ left, top, maxWidth })
 }

 useLayoutEffect(() => {
  if (open) updatePosition()
 }, [open, parents.length])

 useEffect(() => {
  if (!open) return
  const onUpdate = () => updatePosition()
  window.addEventListener('scroll', onUpdate, true)
  window.addEventListener('resize', onUpdate)
  return () => {
   window.removeEventListener('scroll', onUpdate, true)
   window.removeEventListener('resize', onUpdate)
  }
 }, [open])

 if (parents.length <= 1) return null
 const label = parents.join(mt('sharedParents.separator'))
 return <span className={`product-map-shared ${className}`.trim()}
  onMouseEnter={() => setHovered(true)}
  onMouseLeave={() => setHovered(false)}
  onPointerDown={event => { if (stopPropagation) event.stopPropagation() }}
  onClick={event => { if (stopPropagation) event.stopPropagation() }}>
  <MapPill ref={buttonRef} className="product-map-shared-trigger"
   aria-expanded={open}
   aria-label={mt('sharedParents.aria', { count: parents.length, parents: label })}
   title={label}
   onFocus={() => setFocused(true)}
   onBlur={() => { setFocused(false); setPinned(false) }}
   onKeyDown={event => {
    if (event.key === 'Escape') {
     setFocused(false)
     setPinned(false)
     setHovered(false)
    }
   }}
   onClick={event => {
    if (stopPropagation) event.stopPropagation()
    setPinned(value => !value)
   }}>⧉ {parents.length}</MapPill>
  {open && createPortal(
   <MapPopover ref={popoverRef} role="tooltip" className="product-map-shared-popover"
    style={{ position: 'fixed', left: pos.left, top: pos.top, maxWidth: pos.maxWidth }}>
    {label}
   </MapPopover>,
   document.body,
  )}
 </span>
}
