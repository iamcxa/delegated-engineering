import {
 createContext,
 forwardRef,
 useCallback,
 useContext,
 useEffect,
 useId,
 useLayoutEffect,
 useRef,
 useState,
 type ComponentPropsWithoutRef,
 type KeyboardEvent as ReactKeyboardEvent,
 type ReactNode,
} from 'react'
import { normalizeCardType } from '../../lib/product-map.mjs'
import { cardTypeLabel, normalizeLocale, t, type LabelKey, type ProductMapLocale } from '../../lib/product-map-labels.mjs'

const MapLocaleContext = createContext<ProductMapLocale | null>(null)

export function getBrowserProductMapLocale(): ProductMapLocale {
 if (typeof window !== 'undefined') {
  try {
   const raw = window.localStorage.getItem('TLDRAW_USER_DATA_v3')
   if (raw) {
    const parsed = JSON.parse(raw) as { user?: { locale?: string | null } }
    if (typeof parsed?.user?.locale === 'string' && parsed.user.locale.trim()) {
     return normalizeLocale(parsed.user.locale)
    }
   }
  } catch {
   // ignore malformed localStorage
  }
 }
 return normalizeLocale()
}

export function MapLocaleProvider({ locale, children }: { locale?: string | null; children: ReactNode }) {
 const resolved = normalizeLocale(locale ?? getBrowserProductMapLocale())
 return <MapLocaleContext.Provider value={resolved}>{children}</MapLocaleContext.Provider>
}

export function useMapLocale(): ProductMapLocale {
 return useContext(MapLocaleContext) ?? getBrowserProductMapLocale()
}

export function useMapT() {
 const locale = useMapLocale()
 return (key: LabelKey, values?: Record<string, string | number | undefined>) => t(key, values, locale)
}

export const MAP_ICONS = {
 home: { labelKey: 'icon.home', glyph: 'svg' },
 board: { labelKey: 'icon.board', glyph: 'svg' },
 outcome: { labelKey: 'type.outcome', glyph: '◎' },
 bet: { labelKey: 'type.bet', glyph: '▣' },
 slice: { labelKey: 'type.slice', glyph: '○' },
 'sub-slice': { labelKey: 'type.sub-slice', glyph: '↳' },
 milestone: { labelKey: 'type.milestone', glyph: '◇' },
 batch: { labelKey: 'icon.batch', glyph: 'svg' },
 text: { labelKey: 'icon.text', glyph: 'svg' },
 schedule: { labelKey: 'icon.schedule', glyph: 'svg' },
 workload: { labelKey: 'icon.workload', glyph: 'svg' },
 parents: { labelKey: 'icon.parents', glyph: 'svg' },
 list: { labelKey: 'icon.list', glyph: 'svg' },
 search: { labelKey: 'icon.search', glyph: 'svg' },
 legend: { labelKey: 'icon.legend', glyph: 'svg' },
 select: { labelKey: 'icon.select', glyph: 'svg' },
 move: { labelKey: 'icon.move', glyph: 'svg' },
 annotation: { labelKey: 'icon.annotation', glyph: 'svg' },
 add: { labelKey: 'icon.add', glyph: 'svg' },
 more: { labelKey: 'icon.more', glyph: 'svg' },
 back: { labelKey: 'icon.back', glyph: 'svg' },
 'list-order': { labelKey: 'icon.listOrder', glyph: 'svg' },
 detail: { labelKey: 'icon.detail', glyph: 'svg' },
 zoom: { labelKey: 'icon.zoom', glyph: 'svg' },
 style: { labelKey: 'icon.style', glyph: 'svg' },
 unlinked: { labelKey: 'icon.unlinked', glyph: 'svg' },
 room: { labelKey: 'icon.room', glyph: 'svg' },
 export: { labelKey: 'icon.export', glyph: 'svg' },
 download: { labelKey: 'icon.download', glyph: 'svg' },
 account: { labelKey: 'icon.account', glyph: 'svg' },
 'edit-notes': { labelKey: 'icon.editNotes', glyph: 'svg' },
 prefs: { labelKey: 'icon.prefs', glyph: 'svg' },
 shortcuts: { labelKey: 'icon.shortcuts', glyph: 'svg' },
 ask: { labelKey: 'icon.ask', glyph: 'svg' },
 send: { labelKey: 'ask.send', glyph: 'svg' },
 talk: { labelKey: 'ask.mark.had', glyph: 'svg' },
 external: { labelKey: 'ask.open', glyph: 'svg' },
 chevron: { labelKey: 'icon.more', glyph: 'svg' },
 undo: { labelKey: 'icon.undo', glyph: 'svg' },
 redo: { labelKey: 'icon.redo', glyph: 'svg' },
 lock: { labelKey: 'icon.lock', glyph: 'svg' },
 cut: { labelKey: 'icon.cut', glyph: 'svg' },
 copy: { labelKey: 'icon.copy', glyph: 'svg' },
 paste: { labelKey: 'icon.paste', glyph: 'svg' },
 duplicate: { labelKey: 'icon.duplicate', glyph: 'svg' },
 delete: { labelKey: 'icon.delete', glyph: 'svg' },
 arrange: { labelKey: 'icon.arrange', glyph: 'svg' },
 layers: { labelKey: 'icon.layers', glyph: 'svg' },
 'move-page': { labelKey: 'icon.movePage', glyph: 'svg' },
 'select-all': { labelKey: 'icon.selectAll', glyph: 'svg' },
 shapes: { labelKey: 'icon.shapes', glyph: 'svg' },
 media: { labelKey: 'icon.media', glyph: 'svg' },
 filter: { labelKey: 'icon.filter', glyph: 'svg' },
 sort: { labelKey: 'icon.sort', glyph: 'svg' },
 check: { labelKey: 'icon.check', glyph: 'svg' },
 close: { labelKey: 'icon.close', glyph: 'svg' },
 focus: { labelKey: 'focus.label', glyph: 'svg' },
 tree: { labelKey: 'view.tree', glyph: 'svg' },
 time: { labelKey: 'view.time', glyph: 'svg' },
 path: { labelKey: 'path.label', glyph: 'svg' },
 canvas: { labelKey: 'view.board', glyph: 'svg' },
 unplaced: { labelKey: 'type.unplaced', glyph: '◉' },
} as const

export type MapIconName = keyof typeof MAP_ICONS

function iconSvgPaths(name: MapIconName): ReactNode {
 switch (name) {
  case 'home':
   return (
    <>
     <path d="M3 10.5 12 3l9 7.5" />
     <path d="M5 9.5V20h14V9.5" />
     <path d="M9.5 20v-6h5v6" />
    </>
   )
  case 'board':
   return (
    <>
     <rect x="3" y="4" width="18" height="14" rx="2" />
     <path d="M9 14l6-6" />
     <path d="M11 8h4v4" />
    </>
   )
  case 'text':
   return (
    <>
     <path d="M4 20h4l10.5-10.5a2 2 0 0 0-2.8-2.8L5.2 17.2 4 20Z" />
     <path d="M13.5 6.5l4 4" />
    </>
   )
  case 'schedule':
   return (
    <>
     <rect x="3" y="5" width="18" height="16" rx="2" />
     <path d="M8 3v4M16 3v4M3 10h18" />
    </>
   )
  case 'batch':
   return (
    <>
     <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5" />
     <path d="M20 4v4.5h-4.5" />
     <path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.5" />
     <path d="M4 20v-4.5h4.5" />
    </>
   )
  case 'workload':
   return (
    <>
     <circle cx="12" cy="12" r="9" />
     <path d="M12 7v5l3 2" />
    </>
   )
  case 'parents':
   return (
    <>
     <path d="M10 13a5 5 0 0 0 7.5.5l2-2a5 5 0 0 0-7-7l-1.5 1.5" />
     <path d="M14 11a5 5 0 0 0-7.5-.5l-2 2a5 5 0 0 0 7 7l1.5-1.5" />
    </>
   )
  case 'list':
   return (
    <>
     <path d="M8 6h13M8 12h13M8 18h13" />
     <circle cx="4" cy="6" r="1" />
     <circle cx="4" cy="12" r="1" />
     <circle cx="4" cy="18" r="1" />
    </>
   )
  case 'search':
   return (
    <>
     <circle cx="11" cy="11" r="7" />
     <path d="m20 20-3.8-3.8" />
    </>
   )
  case 'focus':
   return (
    <>
     <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" />
     <circle cx="12" cy="12" r="2.5" />
    </>
   )
  case 'path':
   return (
    <>
     <circle cx="5" cy="18" r="2" />
     <circle cx="19" cy="6" r="2" />
     <path d="M7 18h4a3 3 0 0 0 3-3V9a3 3 0 0 1 3-3" />
    </>
   )
  case 'time':
   return <path d="M3 6h9M8 12h10M12 18h9" />
  case 'tree':
   return (
    <>
     <rect x="9" y="3" width="6" height="5" rx="1" />
     <rect x="3" y="16" width="6" height="5" rx="1" />
     <rect x="15" y="16" width="6" height="5" rx="1" />
     <path d="M12 8v4M6 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2" />
    </>
   )
  case 'canvas':
   return (
    <>
     <rect x="3" y="4" width="18" height="16" rx="2" />
     <path d="M3 9h18" />
    </>
   )
  case 'legend':
   return (
    <>
     <rect x="4" y="4" width="7" height="7" rx="1.5" />
     <path d="M14 7.5h6M14 16.5h6" />
     <circle cx="7.5" cy="16.5" r="3" />
    </>
   )
  case 'select':
   return <path d="m5 4 6 15 2.4-5.2L19 11.4 5 4Z" />
  case 'move':
   return (
    <>
     <path d="M12 3v18M3 12h18" />
     <path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3" />
    </>
   )
  case 'annotation':
   return (
    <>
     <path d="m12 19 7-7 3 3-7 7-3-3Z" />
     <path d="m18 13-1.5-7.5L2 2l3.5 14.5L13 18l5-5Z" />
     <circle cx="11" cy="11" r="1.5" />
    </>
   )
  case 'add':
   return <path d="M12 5v14M5 12h14" />
  case 'more':
   return (
    <>
     <circle cx="6" cy="12" r="1.5" fill="currentColor" stroke="none" />
     <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
     <circle cx="18" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </>
   )
  case 'back':
   return (
    <>
     <path d="M19 12H5" />
     <path d="m11 6-6 6 6 6" />
    </>
   )
  case 'list-order':
   return (
    <>
     <path d="m7 15 5 5 5-5" />
     <path d="m7 9 5-5 5 5" />
    </>
   )
  case 'detail':
   return (
    <>
     <rect x="4" y="4" width="16" height="16" rx="2" />
     <path d="M14 4v16M8 9h3M8 13h3" />
    </>
   )
  case 'zoom':
   return (
    <>
     <circle cx="11" cy="11" r="7" />
     <path d="m20 20-3.8-3.8M8 11h6M11 8v6" />
    </>
   )
  case 'style':
   return (
    <>
     <circle cx="12" cy="12" r="8" />
     <circle cx="9.5" cy="10" r="1" fill="currentColor" stroke="none" />
     <circle cx="14.5" cy="10" r="1" fill="currentColor" stroke="none" />
     <circle cx="12" cy="14.5" r="1" fill="currentColor" stroke="none" />
    </>
   )
  case 'unlinked':
   return (
    <>
     <circle cx="12" cy="12" r="8" />
     <path d="M12 8v5M12 16h.01" />
    </>
   )
  case 'room':
   return (
    <>
     <rect x="3" y="4" width="18" height="16" rx="2" />
     <path d="M9 4v16" />
    </>
   )
  case 'export':
   return (
    <>
     <path d="M12 15V4M8 8l4-4 4 4" />
     <path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
    </>
   )
  case 'download':
   return (
    <>
     <path d="M12 4v11M8 11l4 4 4-4" />
     <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
    </>
   )
  case 'account':
   return (
    <>
     <circle cx="12" cy="8" r="4" />
     <path d="M5 20a7 7 0 0 1 14 0" />
    </>
   )
  case 'edit-notes':
  case 'shapes':
   return (
    <>
     <rect x="4" y="4" width="7" height="7" rx="1" />
     <circle cx="16.5" cy="16.5" r="3.5" />
     <path d="M15 4l5 5-5 5" />
    </>
   )
  case 'prefs':
   return (
    <>
     <path d="M4 7h16M4 12h16M4 17h16" />
     <circle cx="9" cy="7" r="2" fill="var(--ia-panel, #fff)" />
     <circle cx="15" cy="12" r="2" fill="var(--ia-panel, #fff)" />
     <circle cx="10" cy="17" r="2" fill="var(--ia-panel, #fff)" />
    </>
   )
  case 'shortcuts':
   return (
    <>
     <rect x="3" y="6" width="18" height="12" rx="2" />
     <path d="M7 10h2M11 10h2M15 10h2M8 14h8" />
    </>
   )
  case 'undo':
   return (
    <>
     <path d="M9 14 4 9l5-5" />
     <path d="M4 9h10a6 6 0 0 1 0 12h-2" />
    </>
   )
  case 'redo':
   return (
    <>
     <path d="m15 14 5-5-5-5" />
     <path d="M20 9H10a6 6 0 0 0 0 12h2" />
    </>
   )
  case 'lock':
   return (
    <>
     <rect x="5" y="11" width="14" height="9" rx="2" />
     <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </>
   )
  case 'cut':
   return (
    <>
     <circle cx="7" cy="17" r="2.5" />
     <circle cx="17" cy="17" r="2.5" />
     <path d="M8.5 15 16 5M15.5 15 8 5" />
    </>
   )
  case 'copy':
  case 'duplicate':
   return (
    <>
     <rect x="8" y="8" width="12" height="12" rx="2" />
     <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
   )
  case 'paste':
   return (
    <>
     <rect x="6" y="5" width="12" height="15" rx="2" />
     <path d="M9 5V3h6v2" />
    </>
   )
  case 'delete':
   return (
    <>
     <path d="M4 7h16M9 7V4h6v3M7 7l1 13h8l1-13" />
    </>
   )
  case 'arrange':
   return (
    <>
     <path d="M4 5v14" />
     <rect x="8" y="6" width="11" height="4" rx="1" />
     <rect x="8" y="13" width="7" height="4" rx="1" />
    </>
   )
  case 'layers':
   return (
    <>
     <path d="m12 4 8 4-8 4-8-4 8-4Z" />
     <path d="m4 12 8 4 8-4M4 16l8 4 8-4" />
    </>
   )
  case 'move-page':
   return (
    <>
     <path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" />
     <path d="M13 11l7-7M15 4h5v5" />
    </>
   )
  case 'select-all':
   return (
    <>
     <rect x="4" y="4" width="16" height="16" rx="2" strokeDasharray="3 2" />
     <path d="m9 12 2 2 4-4" />
    </>
   )
  case 'media':
   return (
    <>
     <rect x="3" y="5" width="18" height="14" rx="2" />
     <circle cx="9" cy="10" r="1.5" />
     <path d="m21 16-5-5-6 6-2-2-5 4" />
    </>
   )
  case 'filter':
   return <path d="M4 6h16l-6 7v5l-4 2v-7L4 6Z" />
  case 'sort':
   return (
    <>
     <path d="M4 7h12M4 12h8M4 17h5" />
     <path d="m17 10 3 3-3 3" />
    </>
   )
  case 'check':
   return <path d="m5 12 5 5L20 7" />
  case 'ask':
   return <path d="M4 4h16v12H9l-5 4zM12 7v6M9 10h6" />
  case 'talk':
   return <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  case 'external':
   return <path d="M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
  case 'chevron':
   return <path d="M6 9l6 6 6-6" />
  case 'send':
   return <path d="M21 3 3 10l7 4 4 7zM10 14 21 3" />
  case 'close':
   return <path d="M6 6l12 12M18 6 6 18" />
  default:
   return null
 }
}

export function MapIcon({
 name,
 label,
 className = '',
}: {
 name: MapIconName
 label?: string
 className?: string
}) {
 const spec = MAP_ICONS[name]
 const isTypeGlyph = spec.glyph !== 'svg'
 if (isTypeGlyph) {
  return (
   <span
    className={`map-icon map-type-icon${className ? ` ${className}` : ''}`}
    data-map-icon={name}
    data-layer={name}
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
   >
    {spec.glyph}
   </span>
  )
 }
 return (
  <svg
   className={`map-icon${className ? ` ${className}` : ''}`}
   data-map-icon={name}
   width="15"
   height="15"
   viewBox="0 0 24 24"
   fill="none"
   stroke="currentColor"
   strokeWidth="1.9"
   strokeLinecap="round"
   strokeLinejoin="round"
   role={label ? 'img' : undefined}
   aria-label={label}
   aria-hidden={label ? undefined : true}
  >
   {iconSvgPaths(name)}
  </svg>
 )
}

export type MapButtonVariant = 'default' | 'primary' | 'subtle' | 'ghost' | 'icon' | 'danger'

export const MapButton = forwardRef<
 HTMLButtonElement,
 ComponentPropsWithoutRef<'button'> & {
  variant?: MapButtonVariant
  size?: 'sm' | 'md'
  icon?: MapIconName
  tooltip?: string
  tooltipOpen?: boolean
 }
>(function MapButton(
 {
  className = '',
  type = 'button',
  variant = 'default',
  size = 'md',
  icon,
  tooltip,
  tooltipOpen,
  children,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onClick,
  ...props
 },
 ref,
) {
 const [tipOpen, setTipOpen] = useState(false)
 const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null)
 const longPressed = useRef(false)
 const clearPress = () => {
  if (press.current) clearTimeout(press.current.timer)
  press.current = null
 }
 useEffect(() => clearPress, [])

 const variantClass = variant === 'default' ? '' : ` map-control-${variant}`
 const sizeClass = size === 'sm' ? ' map-control-sm' : ''
 const label = tooltip ?? props['aria-label'] ?? props.title

 return (
  <button
   ref={ref}
   type={type}
   className={`map-control${tooltip ? ' map-control-has-tip' : ''}${variantClass}${sizeClass}${className ? ` ${className}` : ''}`}
   title={props.title ?? tooltip}
   aria-label={props['aria-label'] ?? tooltip}
   onPointerDown={event => {
    onPointerDown?.(event)
    longPressed.current = false
    if (!tooltip || event.pointerType !== 'touch') return
    clearPress()
    const { clientX: x, clientY: y } = event
    press.current = {
     x,
     y,
     timer: setTimeout(() => {
      longPressed.current = true
      setTipOpen(true)
     }, 420),
    }
   }}
   onPointerMove={event => {
    onPointerMove?.(event)
    if (press.current && Math.hypot(event.clientX - press.current.x, event.clientY - press.current.y) > 8) {
     clearPress()
    }
   }}
   onPointerUp={event => {
    onPointerUp?.(event)
    clearPress()
    if (longPressed.current) setTimeout(() => setTipOpen(false), 1100)
   }}
   onPointerCancel={event => {
    onPointerCancel?.(event)
    clearPress()
    setTipOpen(false)
   }}
   onClick={event => {
    if (longPressed.current) {
     longPressed.current = false
     event.preventDefault()
     return
    }
    setTipOpen(false)
    onClick?.(event)
   }}
   {...props}
  >
   {icon && <MapIcon name={icon} />}
   {children}
   {tooltip && label && (
    <span role="tooltip" className="map-tooltip map-shared-surface" data-open={tipOpen || tooltipOpen ? 'true' : undefined}>
     {label}
    </span>
   )}
  </button>
 )
})

export function MapTypeIcon({
 type,
 label,
 showLabel = false,
 className = '',
}: {
 type?: string
 label?: string
 showLabel?: boolean
 className?: string
}) {
 const locale = useMapLocale()
 const normalized = normalizeCardType(type)
 const iconKey: MapIconName =
  normalized === 'outcome' || normalized === 'bet' || normalized === 'slice' || normalized === 'sub-slice'
   ? normalized
   : normalized === 'Milestone' || normalized === 'milestone'
    ? 'milestone'
    : 'unplaced'
 const text = label ?? cardTypeLabel(normalized, locale)
 if (showLabel) {
  return (
   <span className={`map-type-badge${className ? ` ${className}` : ''}`} data-type={normalized ?? 'unplaced'}>
    <MapIcon name={iconKey} />
    <span>{text}</span>
   </span>
  )
 }
 return <MapIcon name={iconKey} label={text} className={className} />
}

export function MapTag({
 children,
 tone = 'neutral',
 className = '',
 ...props
}: ComponentPropsWithoutRef<'span'> & {
 tone?: 'neutral' | 'accent' | 'info' | 'warn' | 'good' | 'danger'
}) {
 return (
  <span className={`map-tag${className ? ` ${className}` : ''}`} data-tone={tone} {...props}>
   {children}
  </span>
 )
}

export const MapPill = forwardRef<
 HTMLButtonElement,
 ComponentPropsWithoutRef<'button'> & {
  interactive?: boolean
  icon?: MapIconName
 }
>(function MapPill({ className = '', type = 'button', interactive = true, icon, children, ...props }, ref) {
 return (
  <button
   ref={ref}
   type={type}
   className={`map-pill${interactive ? ' map-pill-interactive' : ''}${className ? ` ${className}` : ''}`}
   {...props}
  >
   {icon && <MapIcon name={icon} />}
   {children}
  </button>
 )
})

export function MapCount({
 children,
 className = '',
 ...props
}: ComponentPropsWithoutRef<'span'>) {
 return (
  <span className={`map-count${className ? ` ${className}` : ''}`} {...props}>
   {children}
  </span>
 )
}

export const MapPopover = forwardRef<
 HTMLDivElement,
 ComponentPropsWithoutRef<'div'> & {
  onClose?: () => void
 }
>(function MapPopover({ className = '', onClose, onKeyDown, ...props }, ref) {
 const localRef = useRef<HTMLDivElement | null>(null)
 const setRefs = useCallback((node: HTMLDivElement | null) => {
  localRef.current = node
  if (typeof ref === 'function') {
   ref(node)
  } else if (ref) {
   ref.current = node
  }
 }, [ref])

 useLayoutEffect(() => {
  const el = localRef.current
  if (!el || typeof window === 'undefined') return
  const margin = 8
  const clamp = () => {
   const node = localRef.current
   if (!node) return
   node.style.marginLeft = ''
   node.style.translate = ''
   const rect = node.getBoundingClientRect()
   if (rect.width <= 0 && rect.height <= 0) return
   const vw = window.innerWidth || document.documentElement.clientWidth || 0
   const vh = window.innerHeight || document.documentElement.clientHeight || 0
   let minX = margin
   let maxX = vw - margin
   let minY = margin
   let maxY = vh - margin
   let ancestor: HTMLElement | null = node.parentElement
   while (ancestor && ancestor !== document.body && ancestor !== document.documentElement) {
    const cs = window.getComputedStyle(ancestor)
    if (cs.overflowX === 'auto' || cs.overflowX === 'scroll' || cs.overflowX === 'hidden') {
     const ar = ancestor.getBoundingClientRect()
     if (ar.width >= rect.width + margin * 2) {
      minX = Math.max(minX, ar.left + margin)
      maxX = Math.min(maxX, ar.right - margin)
     }
     break
    }
    ancestor = ancestor.parentElement
   }
   let dx = 0
   if (rect.right > maxX) dx = maxX - rect.right
   if (rect.left + dx < minX) dx = minX - rect.left
   let dy = 0
   if (rect.bottom > maxY) {
    const anchor = node.parentElement?.getBoundingClientRect()
    if (anchor && anchor.top - 6 - rect.height >= minY) {
     dy = anchor.top - 6 - rect.height - rect.top
    } else {
     dy = Math.max(minY - rect.top, maxY - rect.bottom)
    }
   } else if (rect.top < minY) {
    dy = minY - rect.top
   }
   if (dx !== 0) {
    node.style.marginLeft = `${Math.round(dx)}px`
   }
   if (dy !== 0) {
    node.style.translate = `0px ${Math.round(dy)}px`
   }
  }
  clamp()
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(clamp) : null
  ro?.observe(el)
  window.addEventListener('resize', clamp)
  window.addEventListener('scroll', clamp, true)
  return () => {
   ro?.disconnect()
   window.removeEventListener('resize', clamp)
   window.removeEventListener('scroll', clamp, true)
  }
 }, [])

 return (
  <div
   ref={setRefs}
   className={`map-popover map-shared-surface${className ? ` ${className}` : ''}`}
   onKeyDown={event => {
    onKeyDown?.(event)
    if (!event.defaultPrevented && event.key === 'Escape' && onClose) {
     event.preventDefault()
     event.stopPropagation()
     onClose()
    }
   }}
   {...props}
  />
 )
})

export const MapMenu = forwardRef<
 HTMLDivElement,
 ComponentPropsWithoutRef<'div'> & {
  x?: number
  y?: number
  width?: number
  maxHeight?: number
  away?: boolean
  onClose?: (restoreFocus?: boolean) => void
 }
>(function MapMenu(
 {
  className = '',
  x,
  y,
  width = 228,
  maxHeight = 360,
  away = false,
  onClose,
  onKeyDown,
  style,
  children,
  ...props
 },
 ref,
) {
 const innerRef = useRef<HTMLDivElement>(null)
 const setRefs = (node: HTMLDivElement | null) => {
  innerRef.current = node
  if (typeof ref === 'function') ref(node)
  else if (ref) ref.current = node
 }

 const moveFocus = (step: number, fromIndex?: number) => {
  const buttons = [
   ...(innerRef.current?.querySelectorAll<HTMLButtonElement>(
    'button[role="menuitem"]:not(:disabled), button[role="menuitemcheckbox"]:not(:disabled), button[role="option"]:not(:disabled)',
   ) ?? []),
  ]
  if (!buttons.length) return
  if (fromIndex === undefined) {
   buttons[step > 0 ? 0 : buttons.length - 1]?.focus()
   return
  }
  const active = document.activeElement as HTMLButtonElement | null
  const current = active ? buttons.indexOf(active) : -1
  const next = current < 0 ? 0 : (current + step + buttons.length) % buttons.length
  buttons[next]?.focus()
 }

 const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
  onKeyDown?.(event)
  if (event.defaultPrevented) return
  if (event.key === 'Escape' && onClose) {
   event.preventDefault()
   event.stopPropagation()
   onClose(true)
   return
  }
  if (event.key === 'ArrowDown') {
   event.preventDefault()
   moveFocus(1, 0)
   return
  }
  if (event.key === 'ArrowUp') {
   event.preventDefault()
   moveFocus(-1, 0)
   return
  }
  if (event.key === 'Home') {
   event.preventDefault()
   moveFocus(1)
   return
  }
  if (event.key === 'End') {
   event.preventDefault()
   moveFocus(-1)
  }
 }

 const positionedStyle =
  x !== undefined && y !== undefined
   ? {
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - Math.min(maxHeight, window.innerHeight - 16) - 8)),
      maxHeight: Math.min(maxHeight, window.innerHeight - 16),
      ...style,
     }
   : style

 const menuEl = (
  <div
   ref={setRefs}
   role="menu"
   className={`map-menu map-shared-surface${className ? ` ${className}` : ''}`}
   style={positionedStyle}
   onClick={event => event.stopPropagation()}
   onKeyDown={handleKeyDown}
   {...props}
  >
   {children}
  </div>
 )

 if (away) {
  return (
   <div
    className="map-menu-away"
    onClick={() => onClose?.(true)}
    onContextMenu={event => {
     event.preventDefault()
     onClose?.(true)
    }}
   >
    {menuEl}
   </div>
  )
 }
 return menuEl
})

export const MapMenuItem = forwardRef<
 HTMLButtonElement,
 ComponentPropsWithoutRef<'button'> & {
  icon?: MapIconName
  checked?: boolean
  hasSubmenu?: boolean
  danger?: boolean
 }
>(function MapMenuItem({ className = '', icon, checked, hasSubmenu, danger, children, role = 'menuitem', ...props }, ref) {
 return (
  <button
   ref={ref}
   type="button"
   role={role}
   aria-checked={role === 'menuitemcheckbox' ? checked : undefined}
   className={`map-menu-item${danger ? ' map-menu-item-danger' : ''}${className ? ` ${className}` : ''}`}
   {...props}
  >
   <span className="map-menu-item-label">
    {icon && <MapIcon name={icon} />}
    {children}
   </span>
   {checked && (
    <span aria-hidden="true" className="map-menu-check">
     ✓
    </span>
   )}
   {hasSubmenu && (
    <span aria-hidden="true" className="map-menu-arrow">
     ›
    </span>
   )}
  </button>
 )
})

export function MapMenuDivider() {
 return <div role="separator" className="map-menu-divider" />
}

export function MapMenuHeading({ children }: { children: ReactNode }) {
 return <div className="map-menu-heading">{children}</div>
}

export const MapPanel = forwardRef<
 HTMLElement,
 ComponentPropsWithoutRef<'aside'>
>(function MapPanel({ className = '', tabIndex = -1, ...props }, ref) {
 return <aside ref={ref} tabIndex={tabIndex} className={`map-panel${className ? ` ${className}` : ''}`} {...props} />
})

export function MapPanelHeader({
 title,
 actions,
 className = '',
}: {
 title: ReactNode
 actions?: ReactNode
 className?: string
}) {
 return (
  <header className={`map-panel-header${className ? ` ${className}` : ''}`}>
   <div className="map-panel-title">{title}</div>
   {actions && <div className="map-panel-actions">{actions}</div>}
  </header>
 )
}

export const MapRow = forwardRef<
 HTMLDivElement,
 ComponentPropsWithoutRef<'div'> & {
  selected?: boolean
  disabled?: boolean
 }
>(function MapRow({ className = '', selected, disabled, ...props }, ref) {
 return (
  <div
   ref={ref}
   className={`map-row${className ? ` ${className}` : ''}`}
   data-selected={selected ? 'true' : undefined}
   data-disabled={disabled ? 'true' : undefined}
   {...props}
  />
 )
})

export const MapInput = forwardRef<
 HTMLInputElement,
 ComponentPropsWithoutRef<'input'> & {
  onClear?: () => void
  clearLabel?: string
  wrapperClassName?: string
 }
>(function MapInput({ className = '', wrapperClassName = '', onClear, clearLabel, value, ...props }, ref) {
 const mt = useMapT()
 const resolvedClearLabel = clearLabel ?? mt('ui.clear')
 if (onClear !== undefined) {
  const hasValue = typeof value === 'string' ? value.length > 0 : Boolean(value)
  return (
   <div className={`map-input-box${wrapperClassName ? ` ${wrapperClassName}` : ''}`}>
    <input ref={ref} className={`map-input map-input-has-clear${className ? ` ${className}` : ''}`} value={value} {...props} />
    {hasValue && (
     <MapButton
      variant="ghost"
      size="sm"
      icon="close"
      className="map-input-clear"
      aria-label={resolvedClearLabel}
      onClick={onClear}
     />
    )}
   </div>
  )
 }
 return <input ref={ref} className={`map-input${className ? ` ${className}` : ''}`} value={value} {...props} />
})

export const MapTextArea = forwardRef<
 HTMLTextAreaElement,
 ComponentPropsWithoutRef<'textarea'>
>(function MapTextArea({ className = '', ...props }, ref) {
 return <textarea ref={ref} className={`map-textarea${className ? ` ${className}` : ''}`} {...props} />
})

export type MapSelectOption = {
 value: string
 label: string
 icon?: ReactNode
 disabled?: boolean
}

export function MapSelect({
 value,
 options,
 onChange,
 label,
 popoverLabel,
 icon,
 disabled = false,
 className = '',
 popoverClassName = '',
}: {
 value: string
 options: MapSelectOption[]
 onChange: (value: string) => void
 label: string
 popoverLabel?: string
 icon?: MapIconName
 disabled?: boolean
 className?: string
 popoverClassName?: string
}) {
 const [open, setOpen] = useState(false)
 const rootRef = useRef<HTMLDivElement>(null)
 const triggerRef = useRef<HTMLButtonElement>(null)
 const listId = useId()

 useEffect(() => {
  if (!open) return
  const onMouseDown = (event: MouseEvent) => {
   if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
  }
  document.addEventListener('mousedown', onMouseDown)
  return () => document.removeEventListener('mousedown', onMouseDown)
 }, [open])

 const current = options.find(opt => opt.value === value)
 return (
  <div ref={rootRef} className={`map-select${className ? ` ${className}` : ''}`}>
   <MapButton
    ref={triggerRef}
    icon={icon}
    className="map-select-trigger"
    aria-haspopup="listbox"
    aria-expanded={open}
    aria-controls={open ? listId : undefined}
    aria-label={label}
    disabled={disabled}
    onClick={() => setOpen(v => !v)}
   >
    <span>{current?.label ?? value}</span>
    <span aria-hidden="true">▾</span>
   </MapButton>
   {open && (
    <MapMenu
     id={listId}
     role="listbox"
     aria-label={popoverLabel ?? label}
     className={`map-select-popover${popoverClassName ? ` ${popoverClassName}` : ''}`}
     onClose={restore => {
      setOpen(false)
      if (restore) triggerRef.current?.focus()
     }}
    >
     {options.map((option, index) => (
      <button
       key={option.value || `opt-${index}`}
       type="button"
       role="option"
       autoFocus={index === 0}
       disabled={option.disabled}
       aria-selected={value === option.value}
       className="map-menu-item"
       onClick={() => {
        onChange(option.value)
        setOpen(false)
        triggerRef.current?.focus()
       }}
      >
       <span className="map-menu-item-label">
        {option.icon ?? <MapIcon name="sort" />}
        <span>{option.label}</span>
       </span>
       {value === option.value && (
        <span aria-hidden="true" className="map-menu-check">
         ✓
        </span>
       )}
      </button>
     ))}
    </MapMenu>
   )}
  </div>
 )
}

export function MapEmpty({
 text,
 action,
 className = '',
}: {
 text: string
 action?: ReactNode
 className?: string
}) {
 return (
  <div className={`map-empty${className ? ` ${className}` : ''}`} role="status">
   <p>{text}</p>
   {action}
  </div>
 )
}

export function MapSlider({
 value,
 min,
 max,
 step = 1,
 minValid = 1,
 maxValid,
 label,
 dataField,
 unitLabel,
 markValue,
 overMarkText,
 disabled = false,
 error,
 onRetry,
 onClear,
 onCommit,
}: {
 value?: number
 min: number
 max: number
 step?: number
 minValid?: number
 maxValid?: number
 label: string
 dataField?: string
 unitLabel?: string
 markValue?: number
 overMarkText?: string
 disabled?: boolean
 error?: string
 onRetry?: () => void
 onClear?: () => void
 onCommit: (next: number) => Promise<boolean> | boolean | void
}) {
 const mt = useMapT()
 const [draftNum, setDraftNum] = useState<number | undefined>(value)
 const [inputText, setInputText] = useState(() => (value !== undefined ? String(value) : ''))
 const [localError, setLocalError] = useState('')
 const draggingRef = useRef(false)
 const touchedRef = useRef(false)
 const liveRef = useRef<number | undefined>(value)
 const inputFocusedRef = useRef(false)
 const cancelingInputRef = useRef(false)
 const committedRef = useRef<number | undefined>(value)

 useEffect(() => {
  committedRef.current = value
  if (!draggingRef.current && !inputFocusedRef.current) {
   setDraftNum(value)
   liveRef.current = value
   setInputText(value !== undefined ? String(value) : '')
   setLocalError('')
  }
 }, [value])

 const clampedThumb = draftNum !== undefined ? Math.max(min, Math.min(max, draftNum)) : min
 const isUnset = draftNum === undefined
 const pct = max > min ? Math.max(0, Math.min(100, ((clampedThumb - min) / (max - min)) * 100)) : 0
 const markPct = markValue !== undefined && markValue > 0 && max > min
  ? Math.max(0, Math.min(100, ((Math.max(min, Math.min(max, markValue)) - min) / (max - min)) * 100))
  : undefined
 const isUnderMark = Boolean(markValue !== undefined && markValue > 0 && draftNum !== undefined && draftNum < markValue)
 const isOffStep = draftNum !== undefined && draftNum >= min && draftNum <= max && ((draftNum - min) % step !== 0)

 const runCommit = async (next: number) => {
  if (disabled) return
  if (next < minValid || (maxValid !== undefined && next > maxValid)) return
  if (next === committedRef.current) return
  setLocalError('')
  await onCommit(next)
 }

 useEffect(() => {
  const finishDrag = () => {
   if (!draggingRef.current) return
   draggingRef.current = false
   if (touchedRef.current && liveRef.current !== undefined) {
    touchedRef.current = false
    void runCommit(liveRef.current)
   }
  }
  window.addEventListener('pointerup', finishDrag)
  window.addEventListener('pointercancel', finishDrag)
  return () => {
   window.removeEventListener('pointerup', finishDrag)
   window.removeEventListener('pointercancel', finishDrag)
  }
 })

 const commitInputText = () => {
  const trimmed = inputText.trim()
  if (!trimmed) {
   setInputText(committedRef.current !== undefined ? String(committedRef.current) : '')
   setDraftNum(committedRef.current)
   liveRef.current = committedRef.current
   setLocalError('')
   return
  }
  if (!/^\d+$/.test(trimmed)) {
   setLocalError(mt('error.invalid-workload_minutes'))
   return
  }
  const parsed = Number(trimmed)
  if (!Number.isSafeInteger(parsed) || parsed < minValid || (maxValid !== undefined && parsed > maxValid)) {
   setLocalError(maxValid !== undefined ? mt('batchSettings.invalidWorkingDays') : mt('error.invalid-workload_minutes'))
   return
  }
  setLocalError('')
  setDraftNum(parsed)
  liveRef.current = parsed
  void runCommit(parsed)
 }

 const shownError = localError || error
 return (
  <div className="map-slider" data-unset={isUnset ? 'true' : undefined} data-over-mark={isUnderMark ? 'true' : undefined}>
   <div className="map-slider-head">
    <span className="map-slider-label">{label}</span>
    {onClear && value !== undefined && !disabled && (
     <MapButton size="sm" variant="ghost" className="map-slider-clear" onClick={onClear}>
      {mt('detail.clearValue')}
     </MapButton>
    )}
   </div>
   <div className="map-slider-row">
    <div className="map-slider-track-wrap" style={{ '--slider-pct': `${pct}%` } as Record<string, string>}>
     {markPct !== undefined && (
      <span
       className="map-slider-mark"
       style={{ left: `${markPct}%` }}
       title={mt('detail.currentChildrenSum', { sum: markValue })}
       aria-hidden="true"
      />
     )}
     <input
      type="range"
      className="map-slider-range"
      min={min}
      max={max}
      step={isOffStep && !touchedRef.current ? 'any' : step}
      value={clampedThumb}
      aria-label={label}
      aria-valuetext={draftNum !== undefined ? `${draftNum}` : mt('ui.unselected')}
      disabled={disabled}
      onPointerDown={() => {
       draggingRef.current = true
       touchedRef.current = false
      }}
      onChange={event => {
       const next = Math.round(Number(event.currentTarget.value))
       touchedRef.current = true
       setLocalError('')
       setDraftNum(next)
       liveRef.current = next
       setInputText(String(next))
       if (!draggingRef.current) {
        touchedRef.current = false
        void runCommit(next)
       }
      }}
      onKeyDown={event => {
       if (event.key === 'PageUp' || event.key === 'PageDown') {
        event.preventDefault()
        const base = draftNum ?? min
        const delta = (event.key === 'PageUp' ? 1 : -1) * step * 5
        const next = Math.max(min, Math.min(max, base + delta))
        setLocalError('')
        setDraftNum(next)
        liveRef.current = next
        setInputText(String(next))
        void runCommit(next)
       }
      }}
     />
    </div>
    <div className="map-slider-number-wrap">
     <MapInput
      data-field={dataField}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      className="map-slider-number"
      aria-label={unitLabel ? `${label} (${unitLabel})` : label}
      aria-invalid={Boolean(shownError) || undefined}
      disabled={disabled}
      placeholder={isUnset ? '—' : undefined}
      value={inputText}
      onFocus={() => {
       cancelingInputRef.current = false
       inputFocusedRef.current = true
      }}
      onBlur={() => {
       inputFocusedRef.current = false
       if (cancelingInputRef.current) {
        cancelingInputRef.current = false
        return
       }
       commitInputText()
      }}
      onChange={event => {
       const raw = event.currentTarget.value
       setLocalError('')
       setInputText(raw)
       if (/^\d+$/.test(raw.trim())) {
        const parsed = Number(raw.trim())
        if (parsed >= 1) {
         setDraftNum(parsed)
         liveRef.current = parsed
        }
       }
      }}
      onKeyDown={event => {
       if (event.key === 'Enter') {
        event.preventDefault()
        event.currentTarget.blur()
       } else if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
        event.preventDefault()
        event.stopPropagation()
        cancelingInputRef.current = true
        setDraftNum(committedRef.current)
        liveRef.current = committedRef.current
        setInputText(committedRef.current !== undefined ? String(committedRef.current) : '')
        setLocalError('')
        event.currentTarget.blur()
       }
      }}
     />
     {unitLabel && <span className="map-slider-unit">{unitLabel}</span>}
    </div>
   </div>
   <div className="map-slider-bounds" aria-hidden="true">
    <span>{min}</span>
    <span>{max}</span>
   </div>
   {isUnderMark && overMarkText && (
    <p role="status" className="map-slider-warning">{overMarkText}</p>
   )}
   {shownError && (
    <div role="alert" className="map-slider-error">
     <span>{shownError}</span>
     {onRetry && draftNum !== undefined && (
      <MapButton size="sm" variant="ghost" onClick={onRetry}>{mt('detail.retry')}</MapButton>
     )}
    </div>
   )}
  </div>
 )
}

export function MapLoading({
 text,
 busy = true,
 className = '',
}: {
 text: string
 busy?: boolean
 className?: string
}) {
 return (
  <div className={`map-loading${className ? ` ${className}` : ''}`} role="status" aria-busy={busy || undefined}>
   {text}
  </div>
 )
}

function taipeiToday() {
 return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei' }).format(new Date())
}

function validCalendarDay(value: string) {
 if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
 const date = new Date(`${value}T00:00:00Z`)
 return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value
}

function parseMonthAnchor(value?: string) {
 const source = value && validCalendarDay(value) ? value : taipeiToday()
 return { year: Number(source.slice(0, 4)), month: Number(source.slice(5, 7)) }
}

function formatMonthDays(year: number, month: number) {
 const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
 const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
 const cells: (string | null)[] = []
 for (let i = 0; i < firstWeekday; i++) cells.push(null)
 for (let d = 1; d <= daysInMonth; d++) {
  cells.push(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
 }
 return cells
}

function CalendarGrid({
 year,
 month,
 onStepMonth,
 selectedStart,
 selectedEnd,
 disabled,
 onPickDay,
}: {
 year: number
 month: number
 onStepMonth: (delta: -1 | 1) => void
 selectedStart?: string
 selectedEnd?: string
 disabled?: boolean
 onPickDay: (day: string) => void
}) {
 const mt = useMapT()
 const cells = formatMonthDays(year, month)
 const today = taipeiToday()
 const weekdays = mt('ui.weekdays').split(',')
 return (
  <div className="map-calendar" role="group" aria-label={mt('ui.calendarAria')}>
   <div className="map-calendar-head">
    <MapButton size="sm" variant="ghost" disabled={disabled} aria-label={mt('ui.prevMonth')} onClick={() => onStepMonth(-1)}>‹</MapButton>
    <strong>{mt('ui.monthYear', { year, month: String(month).padStart(2, '0') })}</strong>
    <MapButton size="sm" variant="ghost" disabled={disabled} aria-label={mt('ui.nextMonth')} onClick={() => onStepMonth(1)}>›</MapButton>
   </div>
   <div className="map-calendar-grid">
    {weekdays.map(w => <span key={w} className="map-calendar-weekday" aria-hidden="true">{w}</span>)}
    {cells.map((day, idx) => {
     if (!day) return <span key={`empty-${idx}`} className="map-calendar-empty" />
     const isStart = selectedStart === day
     const isEnd = selectedEnd === day
     const inRange = Boolean(selectedStart && selectedEnd && day > selectedStart && day < selectedEnd)
     return (
      <MapButton
       key={day}
       size="sm"
       variant={isStart || isEnd ? 'primary' : 'ghost'}
       disabled={disabled}
       className="map-calendar-day"
       data-today={day === today ? 'true' : undefined}
       data-range-edge={isStart && isEnd ? 'both' : isStart ? 'start' : isEnd ? 'end' : undefined}
       data-in-range={inRange ? 'true' : undefined}
       aria-label={day}
       aria-pressed={isStart || isEnd}
       onClick={() => onPickDay(day)}
      >
       {Number(day.slice(8, 10))}
      </MapButton>
     )
    })}
   </div>
  </div>
 )
}

export function MapDatePicker({
 value,
 onChange,
 onCommit,
 label,
 dataField,
 invalid,
 disabled,
 onClearError,
}: {
 value: string
 onChange: (next: string) => void
 onCommit?: (next: string) => void
 label: string
 dataField?: string
 invalid?: boolean
 disabled?: boolean
 onClearError?: () => void
}) {
 const mt = useMapT()
 const [view, setView] = useState(() => parseMonthAnchor(value))
 useEffect(() => {
  if (validCalendarDay(value)) setView(parseMonthAnchor(value))
 }, [value])
 const stepMonth = (delta: -1 | 1) => {
  setView(({ year, month }) => {
   const nextMonth = month + delta
   if (nextMonth < 1) return { year: year - 1, month: 12 }
   if (nextMonth > 12) return { year: year + 1, month: 1 }
   return { year, month: nextMonth }
  })
 }
 return (
  <div className="map-date-control">
   <MapInput
    data-field={dataField}
    type="text"
    inputMode="numeric"
    aria-label={label}
    placeholder={mt('ui.dayPlaceholder')}
    aria-invalid={invalid || undefined}
    disabled={disabled}
    value={value}
    onChange={event => {
     onClearError?.()
     onChange(event.currentTarget.value)
    }}
    onKeyDown={event => {
     if (event.key === 'Enter' && onCommit) {
      event.preventDefault()
      onCommit(event.currentTarget.value)
     }
    }}
    onBlur={event => {
     if (onCommit && validCalendarDay(event.currentTarget.value.trim())) onCommit(event.currentTarget.value.trim())
    }}
   />
   <CalendarGrid
    year={view.year}
    month={view.month}
    onStepMonth={stepMonth}
    selectedStart={validCalendarDay(value) ? value : undefined}
    disabled={disabled}
    onPickDay={day => {
     onClearError?.()
     onChange(day)
     onCommit?.(day)
    }}
   />
  </div>
 )
}

export function MapDateRangePicker({
 start,
 target,
 onChange,
 onCommit,
 invalid,
 disabled,
 onClearError,
}: {
 start: string
 target: string
 onChange: (nextStart: string, nextTarget: string) => void
 onCommit?: (nextStart: string, nextTarget: string) => void
 invalid?: boolean
 disabled?: boolean
 onClearError?: () => void
}) {
 const mt = useMapT()
 const [draft, setDraft] = useState(() => (start || target ? `${start} ~ ${target}` : ''))
 const [pickingSecond, setPickingSecond] = useState(false)
 const [view, setView] = useState(() => parseMonthAnchor(start || target))
 useEffect(() => {
  setDraft(start || target ? `${start} ~ ${target}` : '')
  if (validCalendarDay(start)) setView(parseMonthAnchor(start))
 }, [start, target])

 const stepMonth = (delta: -1 | 1) => {
  setView(({ year, month }) => {
   const nextMonth = month + delta
   if (nextMonth < 1) return { year: year - 1, month: 12 }
   if (nextMonth > 12) return { year: year + 1, month: 1 }
   return { year, month: nextMonth }
  })
 }

 const splitRangeText = (raw: string): [string, string] => {
  const trimmed = raw.trim()
  if (!trimmed) return ['', '']
  const parts = trimmed.split(/\s*(?:~|\u81f3|to|\u2014|\u2013)\s*/i)
  if (parts.length === 2) return [parts[0].trim(), parts[1].trim()]
  const tokens = trimmed.split(/\s+/)
  if (tokens.length === 2) return [tokens[0], tokens[1]]
  return [trimmed, '']
 }

 const parseRangeText = (raw: string) => {
  setDraft(raw)
  onClearError?.()
  const [nextStart, nextTarget] = splitRangeText(raw)
  onChange(nextStart, nextTarget)
 }

 const handlePickDay = (day: string) => {
  onClearError?.()
  if (!pickingSecond || !validCalendarDay(start)) {
   setPickingSecond(true)
   onChange(day, '')
   setDraft(`${day} ~ `)
   return
  }
  setPickingSecond(false)
  if (day < start) {
   onChange(day, start)
   setDraft(`${day} ~ ${start}`)
   onCommit?.(day, start)
  } else {
   onChange(start, day)
   setDraft(`${start} ~ ${day}`)
   onCommit?.(start, day)
  }
 }

 return (
  <div className="map-date-control" data-testid="project-date-range">
   <MapInput
    data-field="date-range"
    type="text"
    aria-label={mt('ui.dateRangeAria')}
    placeholder={mt('ui.rangePlaceholder')}
    aria-invalid={invalid || undefined}
    disabled={disabled}
    value={draft}
    onChange={event => parseRangeText(event.currentTarget.value)}
    onKeyDown={event => {
     if (event.key === 'Enter' && onCommit) {
      event.preventDefault()
      const [s, t] = splitRangeText(event.currentTarget.value)
      onCommit(s, t)
     }
    }}
    onBlur={event => {
     if (onCommit) {
      const [s, t] = splitRangeText(event.currentTarget.value)
      if (validCalendarDay(s) && validCalendarDay(t)) onCommit(s, t)
     }
    }}
   />
   <div className="map-range-readout">
    <span>{mt('ui.rangeStart', { day: validCalendarDay(start) ? start : mt('ui.unselected') })}</span>
    <span>→</span>
    <span>{mt('ui.rangeTarget', { day: validCalendarDay(target) ? target : mt('ui.unselected') })}</span>
   </div>
   <CalendarGrid
    year={view.year}
    month={view.month}
    onStepMonth={stepMonth}
    selectedStart={validCalendarDay(start) ? start : undefined}
    selectedEnd={validCalendarDay(target) ? target : undefined}
    disabled={disabled}
    onPickDay={handlePickDay}
   />
  </div>
 )
}
