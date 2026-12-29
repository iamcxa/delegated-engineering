import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
 ArrowShapeArrowheadEndStyle,
 ArrowShapeArrowheadStartStyle,
 ArrowShapeKindStyle,
 atom,
 Box,
 DefaultColorStyle,
 DefaultDashStyle,
 DefaultFillStyle,
 DefaultFontStyle,
 DefaultHorizontalAlignStyle,
 DefaultSizeStyle,
 DefaultTextAlignStyle,
 DefaultVerticalAlignStyle,
 defaultGeoTypeDefinitions,
 GeoShapeGeoStyle,
 getColorStyleItems,
 getFontStyleItems,
 kickoutOccludedShapes,
 LineShapeSplineStyle,
 useActions,
 useCanRedo,
 useCanUndo,
 useDialogs,
 useEditor,
 useEditorComponents,
 useReadonly,
 useRelevantStyles,
 useTldrawUiComponents,
 useTools,
 useUnlockedSelectedShapesCount,
 useValue,
 type Editor,
 type TLPageId,
 type TLShape,
 type TLShapeId,
} from 'tldraw'
import { MINDMAP_CARD_X, normalizeCardType, type BatchSettings } from '../../lib/product-map.mjs'
import { cardTypeLabel, LANGUAGE_OPTIONS, normalizeLocale, type LabelKey } from '../../lib/product-map-labels.mjs'
import { AccountDialog, useNativeAccountSession } from './NativeAccount'
import type { MenuAction } from './ProductMapDetail'
import { ProductMapLegendBody } from './ProductMapFrames'
import {
 MapButton,
 MapEmpty,
 MapIcon,
 MapInput,
 MapLocaleProvider,
 MapMenu,
 MapMenuDivider,
 MapMenuHeading,
 MapMenuItem,
 MapPanel,
 MapPanelHeader,
 MapPopover,
 MapSelect,
 MapSlider,
 MapTypeIcon,
 useMapLocale,
 useMapT,
} from './ProductMapUI'
import { columnsOf, lineUnder } from './columns'
import { canMoveTo, levelsBounds, levelsOf } from './levels'
import { ProductMapRoomMenu, useRoomInventory } from './RoomSelector'
import { SaveButton } from './SaveButton'
import { StickyBackbone } from './StickyBackbone'
import { containsNotes, readBatchSettings } from './product-map-note-tools'

type CardActions = {
 summary?: { compact: string; full: string }
 id: TLShapeId
 open?: () => void
 detail?: () => void
 menuActions?: MenuAction[]
 more?: (x: number, y: number, trigger: HTMLElement) => void
}

type BreadcrumbSegment = {
 id: TLPageId
 label: string
 cardType?: string
 isHome?: boolean
 run: () => void
}

export type CommandPaletteCardItem = {
 id: string
 board: string
 text: string
 cardType?: string
 boardLabel: string
 pages: TLPageId[]
 shapeId: TLShapeId
}

export type CommandPaletteCommandItem = {
 id: string
 label: string
 icon: React.ComponentProps<typeof MapIcon>['name']
 shortcut?: string
 disabled?: boolean
 run: () => void
}

export type CommandPaletteCardAction = { label: (card: string) => string; run: (card: CommandPaletteCardItem) => void }

type BoardControls = {
 add?: { where: string; what: string; unavailable: boolean; full: boolean; expanded: boolean; open: () => void }
 ask?: { word: string; open: boolean; run: () => void }
 card?: CardActions
 back?: { name: string; run: () => void }
 breadcrumbs?: BreadcrumbSegment[]
 search?: { query: string; setQuery: (query: string) => void }
 locateUnlinked?: { count: number; run: () => void }
 outline?: { open: boolean; toggle: () => void }
 batch?: {
  open: boolean
  toggle: () => void
  error?: string
  knownBatches: string[]
  onSave: (settings: BatchSettings) => Promise<boolean>
 }
 view?: {
  mode: 'board' | 'tree' | 'list' | 'time'
  set: (mode: 'board' | 'tree' | 'list' | 'time') => void
  zoom: { percent: number; floor: boolean; ceiling: boolean; zoomIn: () => void; zoomOut: () => void; fit: () => void; toSelection?: () => void }
  path: boolean
  tool: { hand: boolean; select: () => void; move: () => void }
  focus: { disabled: boolean; picking: boolean; tooltip: string; run: () => void }
  pathTool: { picking: boolean; tooltip: string; run: () => void }
 }
 commandPalette?: {
  open: boolean
  setOpen: (open: boolean) => void
  cards: CommandPaletteCardItem[]
  commands: CommandPaletteCommandItem[]
  onSelectCard: (item: CommandPaletteCardItem) => void
 }
}

const createControls = () => atom<BoardControls>('product map controls', {})
const controlsByEditor = new WeakMap<Editor, ReturnType<typeof createControls>>()

export function productMapControls(editor: Editor) {
 let controls = controlsByEditor.get(editor)
 if (!controls) {
  controls = createControls()
  controlsByEditor.set(editor, controls)
 }
 return controls
}

function useBoardControls() {
 return useValue(productMapControls(useEditor()))
}

export function useSelectionContainsNote() {
 const editor = useEditor()
 return useValue('selection contains notes', () => containsNotes(editor, editor.getSelectedShapeIds()), [editor])
}

export function normalView(editor: Editor) {
 // The first column of an empty map stands where its first card will.
 const rawBounds = levelsBounds(editor) ?? editor.getCurrentPageBounds() ?? (levelsOf(editor).levels().length ? new Box(MINDMAP_CARD_X, 0, 1, 1) : undefined)
 if (!rawBounds) return
 const hasFrames = levelsOf(editor).levels().length > 0 || Boolean(editor.getContainer().closest('.product-map-canvas')?.querySelector('.ia-frame'))
 const minX = hasFrames ? rawBounds.x : Math.min(rawBounds.x, 0)
 const bounds = new Box(minX, rawBounds.y, rawBounds.maxX - minX, rawBounds.h)
 const { width, height } = editor.getViewportScreenBounds()
 const compact = width < 640
 const left = compact ? 12 : 24
 // The names of the columns stand above the cards.
 const top = compact ? 64 : levelsOf(editor).levels().length ? 104 : 72
 const bottomReserve = compact ? 144 : 84
 const zoom = compact
  ? Math.min(0.75, Math.max(0.65, (height - top - bottomReserve) / bounds.h))
  // With the columns together a long one runs on below, so that the others stay large enough to read.
  : Math.min(1, Math.max(0.75, Math.min((width - left * 2) / bounds.w, levelsOf(editor).levels().length ? 1 : (height - top - bottomReserve) / bounds.h)))
 editor.setCamera({ x: left / zoom - bounds.x, y: top / zoom - bounds.y, z: zoom })
}

const CORE_ANNOTATION_TOOLS: readonly [string, LabelKey][] = [
 ['draw', 'tool.draw'],
 ['eraser', 'tool.eraser'],
 ['arrow', 'tool.arrow'],
 ['text', 'tool.text'],
 ['asset', 'tool.asset'],
 ['line', 'tool.line'],
 ['highlight', 'tool.highlight'],
 ['laser', 'tool.laser'],
 ['frame', 'tool.frame'],
]

const GEO_ANNOTATION_TOOLS: readonly [string, LabelKey][] = [
 ['rectangle', 'tool.rectangle'],
 ['ellipse', 'tool.ellipse'],
 ['triangle', 'tool.triangle'],
 ['diamond', 'tool.diamond'],
 ['hexagon', 'tool.hexagon'],
 ['oval', 'tool.oval'],
 ['rhombus', 'tool.rhombus'],
 ['star', 'tool.star'],
 ['cloud', 'tool.cloud'],
 ['heart', 'tool.heart'],
 ['x-box', 'tool.x-box'],
 ['check-box', 'tool.check-box'],
 ['arrow-left', 'tool.arrow-left'],
 ['arrow-up', 'tool.arrow-up'],
 ['arrow-down', 'tool.arrow-down'],
 ['arrow-right', 'tool.arrow-right'],
]

const OPACITY_STEPS = [
 { value: 0.1, label: '10%' },
 { value: 0.25, label: '25%' },
 { value: 0.5, label: '50%' },
 { value: 0.75, label: '75%' },
 { value: 1, label: '100%' },
]

const FILL_OPTIONS: readonly [string, LabelKey][] = [
 ['none', 'style.fill.none'],
 ['semi', 'style.fill.semi'],
 ['solid', 'style.fill.solid'],
 ['pattern', 'style.fill.pattern'],
 ['lined-fill', 'style.fill.lined-fill'],
 ['fill', 'style.fill.fill'],
]

const DASH_OPTIONS: readonly [string, LabelKey][] = [
 ['draw', 'style.dash.draw'],
 ['dashed', 'style.dash.dashed'],
 ['dotted', 'style.dash.dotted'],
 ['solid', 'style.dash.solid'],
]

const SIZE_OPTIONS = [
 ['s', 'S'],
 ['m', 'M'],
 ['l', 'L'],
 ['xl', 'XL'],
] as const

const FONT_LABELS: Record<string, LabelKey> = {
 draw: 'style.font.draw',
 sans: 'style.font.sans',
 serif: 'style.font.serif',
 mono: 'style.font.mono',
}

const ALIGN_LABELS: Record<string, LabelKey> = {
 start: 'style.align.start',
 middle: 'style.align.middle',
 end: 'style.align.end',
}

const VERTICAL_ALIGN_LABELS: Record<string, LabelKey> = {
 start: 'style.valign.start',
 middle: 'style.valign.middle',
 end: 'style.valign.end',
}

const ARROW_KIND_LABELS: Record<string, LabelKey> = {
 arc: 'style.arrowKind.arc',
 elbow: 'style.arrowKind.elbow',
}

const ARROWHEAD_LABELS: Record<string, LabelKey> = {
 none: 'style.arrowhead.none',
 arrow: 'style.arrowhead.arrow',
 triangle: 'style.arrowhead.triangle',
 square: 'style.arrowhead.square',
 dot: 'style.arrowhead.dot',
 diamond: 'style.arrowhead.diamond',
 inverted: 'style.arrowhead.inverted',
 bar: 'style.arrowhead.bar',
}

const SPLINE_LABELS: Record<string, LabelKey> = {
 line: 'style.spline.line',
 cubic: 'style.spline.cubic',
}

const GEO_LABELS: Record<string, LabelKey> = {
 rectangle: 'tool.rectangle',
 ellipse: 'tool.ellipse',
 triangle: 'tool.triangle',
 diamond: 'tool.diamond',
 hexagon: 'tool.hexagon',
 oval: 'tool.oval',
 rhombus: 'tool.rhombus',
 star: 'tool.star',
 cloud: 'tool.cloud',
 heart: 'tool.heart',
 'x-box': 'tool.x-box',
 'check-box': 'tool.check-box',
 'arrow-left': 'tool.arrow-left',
 'arrow-up': 'tool.arrow-up',
 'arrow-down': 'tool.arrow-down',
 'arrow-right': 'tool.arrow-right',
 trapezoid: 'tool.trapezoid',
 pentagon: 'tool.pentagon',
}

function useEditorMenuConditions(editor: Editor) {
 const actions = useActions()
 return useValue(
  'product map editor menu conditions',
  () => {
   const selectedShapes = editor.getSelectedShapes()
   const unlocked = selectedShapes.filter(s => !editor.isShapeOrAncestorLocked(s))
   const only = editor.getOnlySelectedShape()
   const isSelect = editor.isIn('select')
   const hasShapes = editor.getCurrentPageShapeIds().size > 0
   const canApply = isSelect && selectedShapes.length > 0
   const isReadonly = editor.getIsReadonly()
   const containsNote = containsNotes(editor, selectedShapes.map(s => s.id))
   const allowGroup = (() => {
    if (selectedShapes.length < 2) return false
    const selectedIds = new Set(selectedShapes.map(s => s.id))
    for (const shape of selectedShapes) {
     if (editor.isShapeOfType(shape, 'arrow')) {
      for (const binding of editor.getBindingsFromShape(shape, 'arrow')) {
       if (!selectedIds.has(binding.toId)) return false
      }
     }
    }
    return true
   })()
   const allowUngroup = selectedShapes.some(s => s.type === 'group')
   const hasLink = Boolean(
    only && only.type !== 'embed' && 'url' in only.props && !editor.isShapeOrAncestorLocked(only),
   )
   const showAutoSize = Boolean(
    selectedShapes.length === 1 && editor.isShapeOfType(selectedShapes[0], 'text') && !selectedShapes[0].props.autoSize,
   )
   const onlyFlippable = Boolean(
    only && ['group', 'image', 'arrow', 'line', 'draw', 'geo'].includes(only.type),
   )
   const canRemoveFrame = selectedShapes.length > 0 && selectedShapes.every(s => editor.isShapeFrameLike(s))
   const canFitFrame = Boolean(
    only && editor.isShapeFrameLike(only) && editor.getSortedChildIdsForParent(only.id).length > 0,
   )
   const canFlatten = selectedShapes.length > 0 && !(only && editor.isShapeOfType(only, 'image'))
   const canConvertBookmark = Boolean(
    only && editor.isShapeOfType(only, 'embed') && only.props.url && !editor.isShapeOrAncestorLocked(only),
   )
   const canConvertEmbed = Boolean(
    actions['convert-to-embed'] &&
    only &&
    editor.isShapeOfType(only, 'bookmark') &&
    only.props.url &&
    !editor.isShapeOrAncestorLocked(only),
   )
   const canDownloadOriginal = selectedShapes.some(
    s => (s.type === 'image' || s.type === 'video') && Boolean((s as TLShape & { props: { assetId?: string } }).props?.assetId),
   )
   const threeStackable = unlocked.filter(s => {
    if (!editor.isShapeOfType(s, 'arrow')) return true
    return editor.getBindingsFromShape(s, 'arrow').length === 0
   }).length > 2
   const showCursorChat = isSelect && !editor.getInstanceState().isCoarsePointer && Boolean(actions['open-cursor-chat'])
   return {
    selectedCount: selectedShapes.length,
    unlockedCount: unlocked.length,
    isSelect,
    hasShapes,
    canApply,
    isReadonly,
    containsNote,
    allowGroup,
    allowUngroup,
    hasLink,
    showAutoSize,
    onlyFlippable,
    canRemoveFrame,
    canFitFrame,
    canFlatten,
    canConvertBookmark,
    canConvertEmbed,
    canDownloadOriginal,
    threeStackable,
    showCursorChat,
    isDebugMode: editor.getInstanceState().isDebugMode,
    isTransparentBg: !editor.getInstanceState().exportBackground,
    isToolLocked: editor.getInstanceState().isToolLocked,
    isSnapMode: editor.user.getIsSnapMode(),
    isGridMode: editor.getInstanceState().isGridMode,
    isWrapMode: editor.user.getIsWrapMode(),
    isFocusMode: editor.getInstanceState().isFocusMode,
    edgeScrollSpeed: editor.user.getEdgeScrollSpeed(),
    isDynamicResize: editor.user.getIsDynamicResizeMode(),
    isPasteAtCursor: editor.user.getIsPasteAtCursorMode(),
    reduceMotion: editor.user.getAnimationSpeed() === 0,
    kbdEnabled: editor.user.getAreKeyboardShortcutsEnabled(),
    enhancedA11y: editor.user.getEnhancedA11yMode(),
    inputMode: editor.user.getUserPreferences().inputMode,
    wheelBehavior: editor.getCameraOptions().wheelBehavior,
    invertZoom: editor.user.getIsZoomDirectionInverted(),
    colorScheme: editor.user.getUserPreferences().colorScheme ?? 'system',
    locale: normalizeLocale(editor.user.getUserPreferences().locale),
    pages: editor.getPages().map(({ id, name }) => ({ id, name, open: canMoveTo(editor, id) })),
    currentPageId: editor.getCurrentPageId(),
    isSinglePageMode: editor.options.maxPages <= 1,
   }
  },
  [editor, actions],
 )
}

function StylePopoverContent({ onClose }: { onClose: () => void }) {
 const editor = useEditor()
 const mt = useMapT()
 const styles = useRelevantStyles()
 const opacity = useValue('shared opacity', () => editor.getSharedOpacity(), [editor])
 const colorItems = useValue(
  'style color items',
  () => getColorStyleItems(editor.getCurrentTheme().colors[editor.getColorMode()]),
  [editor],
 )
 const themeColors = useValue(
  'style theme colors',
  () => editor.getCurrentTheme().colors[editor.getColorMode()],
  [editor],
 )
 const fontItems = useValue('style font items', () => getFontStyleItems(editor.getCurrentTheme()), [editor])

 if (!styles) return null

 const applyStyle = <T,>(style: Parameters<Editor['setStyleForSelectedShapes']>[0], value: T) => {
  editor.run(() => {
   if (editor.isIn('select')) editor.setStyleForSelectedShapes(style as never, value as never)
   editor.setStyleForNextShapes(style as never, value as never)
   editor.updateInstanceState({ isChangingStyle: true })
   if (style === DefaultSizeStyle) {
    const selectedIds = editor.getSelectedShapeIds()
    if (selectedIds.length > 0) kickoutOccludedShapes(editor, selectedIds)
   }
  })
 }

 const applyOpacity = (value: number) => {
  editor.run(() => {
   if (editor.isIn('select')) editor.setOpacityForSelectedShapes(value)
   editor.setOpacityForNextShapes(value)
   editor.updateInstanceState({ isChangingStyle: true })
  })
 }

 const color = styles.get(DefaultColorStyle)
 const fill = styles.get(DefaultFillStyle)
 const dash = styles.get(DefaultDashStyle)
 const size = styles.get(DefaultSizeStyle)
 const font = styles.get(DefaultFontStyle)
 const textAlign = styles.get(DefaultTextAlignStyle)
 const hAlign = styles.get(DefaultHorizontalAlignStyle)
 const vAlign = styles.get(DefaultVerticalAlignStyle)
 const geo = styles.get(GeoShapeGeoStyle)
 const arrowKind = styles.get(ArrowShapeKindStyle)
 const arrowheadStart = styles.get(ArrowShapeArrowheadStartStyle)
 const arrowheadEnd = styles.get(ArrowShapeArrowheadEndStyle)
 const spline = styles.get(LineShapeSplineStyle)

 const sharedValue = <T,>(prop: { type: string; value?: T } | undefined) =>
  prop?.type === 'shared' ? prop.value : undefined

 const customGeoTypes = (editor.getShapeUtil('geo') as { options?: { customGeoTypes?: Record<string, unknown> } }).options?.customGeoTypes
 const geoKeys = Object.keys({ ...defaultGeoTypeDefinitions, ...customGeoTypes })

 return (
  <MapPopover
   aria-label={mt('style.title')}
   className="map-style-popover"
   onClose={onClose}
  >
   <div className="map-style-head">
    <strong>{mt('style.title')}</strong>
    <MapButton variant="ghost" size="sm" icon="close" aria-label={mt('style.close')} onClick={onClose} />
   </div>
   {color !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.color')}</span>
     <div className="map-style-swatches">
      {colorItems.map(item => {
       const swatch = (themeColors as unknown as Record<string, { solid?: string }>)[item.value]?.solid ?? item.value
       const active = sharedValue(color) === item.value
       return (
        <MapButton
         key={item.value}
         size="sm"
         className="map-style-swatch"
         aria-label={mt('style.colorItem', { value: item.value })}
         aria-pressed={active}
         onClick={() => applyStyle(DefaultColorStyle, item.value)}
        >
         <span className="map-style-dot" style={{ background: swatch }} aria-hidden="true" />
        </MapButton>
       )
      })}
     </div>
    </div>
   )}
   {opacity !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.opacity')}</span>
     <div className="map-style-row">
      {OPACITY_STEPS.map(step => (
       <MapButton
        key={step.value}
        size="sm"
        aria-pressed={opacity.type === 'shared' && Math.abs(opacity.value - step.value) < 0.05}
        onClick={() => applyOpacity(step.value)}
       >
        {step.label}
       </MapButton>
      ))}
     </div>
    </div>
   )}
   {fill !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.fill')}</span>
     <div className="map-style-row">
      {FILL_OPTIONS.map(([val, labelKey]) => (
       <MapButton
        key={val}
        size="sm"
        aria-pressed={sharedValue(fill) === val}
        onClick={() => applyStyle(DefaultFillStyle, val)}
       >
        {mt(labelKey)}
       </MapButton>
      ))}
     </div>
    </div>
   )}
   {dash !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.dash')}</span>
     <div className="map-style-row">
      {DASH_OPTIONS.map(([val, labelKey]) => (
       <MapButton
        key={val}
        size="sm"
        aria-pressed={sharedValue(dash) === val}
        onClick={() => applyStyle(DefaultDashStyle, val)}
       >
        {mt(labelKey)}
       </MapButton>
      ))}
     </div>
    </div>
   )}
   {size !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.size')}</span>
     <div className="map-style-row">
      {SIZE_OPTIONS.map(([val, text]) => (
       <MapButton
        key={val}
        size="sm"
        aria-pressed={sharedValue(size) === val}
        onClick={() => applyStyle(DefaultSizeStyle, val)}
       >
        {text}
       </MapButton>
      ))}
     </div>
    </div>
   )}
   {font !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.font')}</span>
     <div className="map-style-row">
      {fontItems.map(item => (
       <MapButton
        key={item.value}
        size="sm"
        aria-pressed={sharedValue(font) === item.value}
        onClick={() => applyStyle(DefaultFontStyle, item.value)}
       >
        {FONT_LABELS[item.value] ? mt(FONT_LABELS[item.value]) : item.value}
       </MapButton>
      ))}
     </div>
    </div>
   )}
   {textAlign !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.textAlign')}</span>
     <div className="map-style-row">
      {(['start', 'middle', 'end'] as const).map(val => (
       <MapButton
        key={val}
        size="sm"
        aria-pressed={sharedValue(textAlign) === val}
        onClick={() => applyStyle(DefaultTextAlignStyle, val)}
       >
        {mt(ALIGN_LABELS[val])}
       </MapButton>
      ))}
     </div>
    </div>
   )}
   {hAlign !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.hAlign')}</span>
     <div className="map-style-row">
      {(['start', 'middle', 'end'] as const).map(val => (
       <MapButton
        key={val}
        size="sm"
        aria-pressed={sharedValue(hAlign) === val}
        onClick={() => applyStyle(DefaultHorizontalAlignStyle, val)}
       >
        {mt(ALIGN_LABELS[val])}
       </MapButton>
      ))}
     </div>
    </div>
   )}
   {vAlign !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.vAlign')}</span>
     <div className="map-style-row">
      {(['start', 'middle', 'end'] as const).map(val => (
       <MapButton
        key={val}
        size="sm"
        aria-pressed={sharedValue(vAlign) === val}
        onClick={() => applyStyle(DefaultVerticalAlignStyle, val)}
       >
        {mt(VERTICAL_ALIGN_LABELS[val])}
       </MapButton>
      ))}
     </div>
    </div>
   )}
   {geo !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.shape')}</span>
     <MapSelect
      label={mt('style.shape')}
      value={sharedValue(geo) ?? 'mixed'}
      onChange={val => applyStyle(GeoShapeGeoStyle, val)}
      options={geoKeys.map(k => ({ value: k, label: GEO_LABELS[k] ? mt(GEO_LABELS[k]) : k }))}
     />
    </div>
   )}
   {arrowKind !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.arrowKind')}</span>
     <div className="map-style-row">
      {(['arc', 'elbow'] as const).map(val => (
       <MapButton
        key={val}
        size="sm"
        aria-pressed={sharedValue(arrowKind) === val}
        onClick={() => applyStyle(ArrowShapeKindStyle, val)}
       >
        {mt(ARROW_KIND_LABELS[val])}
       </MapButton>
      ))}
     </div>
    </div>
   )}
   {arrowheadStart !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.arrowheadStart')}</span>
     <MapSelect
      label={mt('style.arrowheadStart')}
      value={sharedValue(arrowheadStart) ?? 'mixed'}
      onChange={val => applyStyle(ArrowShapeArrowheadStartStyle, val)}
      options={Object.entries(ARROWHEAD_LABELS).map(([value, labelKey]) => ({ value, label: mt(labelKey) }))}
     />
    </div>
   )}
   {arrowheadEnd !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.arrowheadEnd')}</span>
     <MapSelect
      label={mt('style.arrowheadEnd')}
      value={sharedValue(arrowheadEnd) ?? 'mixed'}
      onChange={val => applyStyle(ArrowShapeArrowheadEndStyle, val)}
      options={Object.entries(ARROWHEAD_LABELS).map(([value, labelKey]) => ({ value, label: mt(labelKey) }))}
     />
    </div>
   )}
   {spline !== undefined && (
    <div className="map-style-group">
     <span className="map-style-label">{mt('style.spline')}</span>
     <div className="map-style-row">
      {(['line', 'cubic'] as const).map(val => (
       <MapButton
        key={val}
        size="sm"
        aria-pressed={sharedValue(spline) === val}
        onClick={() => applyStyle(LineShapeSplineStyle, val)}
       >
        {mt(SPLINE_LABELS[val])}
       </MapButton>
      ))}
     </div>
    </div>
   )}
  </MapPopover>
 )
}

type SettingsView = 'main' | 'rooms' | 'zoom' | 'edit' | 'prefs' | 'a11y' | 'input' | 'theme' | 'language'

export function ProductMapBatchPanel({
 editor,
 open,
 readonly,
 knownBatches,
 error,
 onSave,
 onClose,
}: {
 editor: Editor
 open: boolean
 readonly: boolean
 knownBatches: string[]
 error?: string
 onSave: (settings: BatchSettings) => Promise<boolean>
 onClose: () => void
}) {
 const mt = useMapT()
 const saved = useValue('batch settings', () => readBatchSettings(editor), [editor])
 const [draft, setDraft] = useState<{ length_days?: number; working_days_per_week?: number; daily_minutes?: number }>(() => ({
  length_days: saved?.length_days,
  working_days_per_week: saved?.working_days_per_week,
  daily_minutes: saved?.daily_minutes,
 }))
 const [localError, setLocalError] = useState('')
 const [failedSettings, setFailedSettings] = useState<BatchSettings | null>(null)
 const panelRef = useRef<HTMLElement>(null)

 useEffect(() => {
  setDraft({
   length_days: saved?.length_days,
   working_days_per_week: saved?.working_days_per_week,
   daily_minutes: saved?.daily_minutes,
  })
 }, [saved?.length_days, saved?.working_days_per_week, saved?.daily_minutes])

 const effLength = draft.length_days ?? 7
 const effWorkdays = draft.working_days_per_week ?? 5
 const effDaily = draft.daily_minutes ?? 240
 const capacity = Math.round((effLength * effWorkdays / 7) * effDaily)

 const commitField = async (patch: Partial<BatchSettings>) => {
  if (readonly) return false
  const next: BatchSettings = {
   length_days: patch.length_days ?? effLength,
   working_days_per_week: patch.working_days_per_week ?? effWorkdays,
   daily_minutes: patch.daily_minutes ?? effDaily,
  }
  setDraft(next)
  setLocalError('')
  const ok = await onSave(next)
  if (!ok) {
   setFailedSettings(next)
   setLocalError(error || mt('board.batchSettingsSaveFailed'))
   return false
  }
  setFailedSettings(null)
  return true
 }

 return (
  <MapPanel
   ref={panelRef}
   className="product-map-batch probe-outline probe-left"
   aria-label={mt('batchPanel.aria')}
   hidden={!open}
   onKeyDown={event => {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
     event.stopPropagation()
     onClose()
    }
   }}
  >
   <div className="outline-top">
    <MapPanelHeader
     title={<strong>{mt('batchPanel.title')}</strong>}
     actions={
      <MapButton
       variant="ghost"
       icon="close"
       className="map-control-icon"
       aria-label={mt('batchPanel.closeAria')}
       onClick={onClose}
      />
     }
    />
   </div>
   <div className="product-map-batch-body">
    <div className="map-batch-sliders">
     <MapSlider
      value={draft.length_days}
      min={1}
      max={28}
      step={1}
      minValid={1}
      label={mt('batchSettings.lengthDays')}
      dataField="batch-length-days"
      disabled={readonly}
      error={failedSettings ? (error || localError) : undefined}
      onRetry={failedSettings ? () => { void onSave(failedSettings).then(ok => { if (ok) { setFailedSettings(null); setLocalError('') } }) } : undefined}
      onCommit={val => commitField({ length_days: val })}
     />
     <MapSlider
      value={draft.working_days_per_week}
      min={1}
      max={7}
      step={1}
      minValid={1}
      maxValid={7}
      label={mt('batchSettings.workingDays')}
      dataField="batch-working-days"
      disabled={readonly}
      onCommit={val => commitField({ working_days_per_week: val })}
     />
     <MapSlider
      value={draft.daily_minutes}
      min={30}
      max={1440}
      step={30}
      minValid={1}
      label={mt('batchSettings.dailyMinutes')}
      dataField="batch-daily-minutes"
      disabled={readonly}
      onCommit={val => commitField({ daily_minutes: val })}
     />
    </div>
    <div className="map-batch-summary">
     <p className="map-batch-capacity">{mt('batchPanel.capacitySummary', { minutes: capacity })}</p>
     <p className="ia-field-hint">{mt('batchPanel.reviewNote')}</p>
    </div>
    <div className="map-batch-in-use">
     <h3>{mt('batchPanel.inUseHeading')}</h3>
     {knownBatches.length > 0 ? (
      <ul className="map-batch-list">
       {knownBatches.map(name => (
        <li key={name} className="map-batch-chip">
         <MapIcon name="batch" />
         <span>{name}</span>
        </li>
       ))}
      </ul>
     ) : (
      <p className="ia-field-hint">{mt('batchPanel.noneInUse')}</p>
     )}
    </div>
   </div>
  </MapPanel>
 )
}

export function ProductMapCommandPalette({
 open,
 cards,
 commands,
 onSelectCard,
 onClose,
 cardAction,
}: {
 open: boolean
 cards: CommandPaletteCardItem[]
 commands: CommandPaletteCommandItem[]
 onSelectCard: (item: CommandPaletteCardItem) => void
 onClose: () => void
 cardAction?: CommandPaletteCardAction
}) {
 const mt = useMapT()
 const locale = useMapLocale()
 const [query, setQuery] = useState('')
 const [activeIndex, setActiveIndex] = useState(0)
 const inputRef = useRef<HTMLInputElement>(null)
 const listRef = useRef<HTMLDivElement>(null)

 useEffect(() => {
  if (!open) {
   setQuery('')
   setActiveIndex(0)
  } else {
   requestAnimationFrame(() => inputRef.current?.focus())
  }
 }, [open])

 if (!open) return null

 const q = query.trim().toLowerCase()
 const matchedCards = (q
  ? cards.filter(card => card.text.toLowerCase().includes(q) || card.boardLabel.toLowerCase().includes(q))
  : cards.slice(0, 12)
 ).slice(0, 18)
 const matchedCommands = commands.filter(cmd => !cmd.disabled && (!q || cmd.label.toLowerCase().includes(q)))
 type PaletteEntry =
  | { kind: 'card'; key: string; card: CommandPaletteCardItem }
  | { kind: 'command'; key: string; command: CommandPaletteCommandItem }
 const entries: PaletteEntry[] = [
  ...matchedCards.map(card => ({ kind: 'card' as const, key: `card:${card.board}:${card.id}`, card })),
  ...matchedCommands.map(command => ({ kind: 'command' as const, key: `cmd:${command.id}`, command })),
 ]
 const safeIndex = entries.length ? Math.min(activeIndex, entries.length - 1) : -1

 const runEntry = (entry: PaletteEntry) => {
  onClose()
  if (entry.kind === 'card') {
   onSelectCard(entry.card)
  } else {
   entry.command.run()
  }
 }

 return (
  <div
   className="map-cmdk-backdrop"
   onMouseDown={event => {
    if (event.target === event.currentTarget) onClose()
   }}
   onKeyDown={event => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
     event.preventDefault()
     event.stopPropagation()
     onClose()
    } else if (event.key === 'ArrowDown' && entries.length) {
     event.preventDefault()
     setActiveIndex(i => (i + 1) % entries.length)
    } else if (event.key === 'ArrowUp' && entries.length) {
     event.preventDefault()
     setActiveIndex(i => (i - 1 + entries.length) % entries.length)
    } else if (event.key === 'Enter' && safeIndex >= 0) {
     event.preventDefault()
     runEntry(entries[safeIndex])
    }
   }}
  >
   <MapPanel role="dialog" aria-modal="true" aria-label={mt('chrome.cmdkDialogAria')} className="map-cmdk-dialog map-shared-surface">
    <div className="map-cmdk-search">
     <MapIcon name="search" className="map-cmdk-search-icon" />
     <MapInput
      ref={inputRef}
      autoFocus
      type="text"
      role="combobox"
      aria-expanded="true"
      aria-controls="map-cmdk-results"
      aria-label={mt('chrome.cmdkLabel')}
      placeholder={mt('chrome.cmdkPlaceholder')}
      value={query}
      onClear={query ? () => { setQuery(''); setActiveIndex(0) } : undefined}
      onChange={event => {
       setQuery(event.currentTarget.value)
       setActiveIndex(0)
      }}
     />
    </div>
    <div ref={listRef} id="map-cmdk-results" role="listbox" className="map-cmdk-list">
     {entries.length === 0 && <MapEmpty text={mt('chrome.cmdkNoMatches')} />}
     {matchedCards.length > 0 && (
      <div className="map-cmdk-group">
       <div className="map-menu-heading">{mt('chrome.cmdkCardsHeading')}</div>
       {matchedCards.map((card, i) => {
        const entryIndex = i
        const active = entryIndex === safeIndex
        const row = (
         <button
          key={`card:${card.board}:${card.id}`}
          data-entry={`card:${card.id}`}
          type="button"
          role="option"
          aria-selected={active}
          className={`map-menu-item map-cmdk-item${active ? ' is-active' : ''}`}
          onMouseEnter={() => setActiveIndex(entryIndex)}
          onClick={() => runEntry(entries[entryIndex])}
         >
          <span className="map-menu-item-label">
           <MapTypeIcon type={card.cardType} label={card.cardType ? cardTypeLabel(card.cardType, locale) : undefined} />
           <span className="map-cmdk-item-title">{card.text}</span>
          </span>
          <span className="map-cmdk-item-sub">{card.boardLabel}</span>
         </button>
        )
        if (!cardAction) return row
        return (
         <div key={`card:${card.board}:${card.id}`} className="tt-cmdk-row">
          {row}
          <MapButton size="sm" data-card-action={card.id} onClick={() => { onClose(); cardAction.run(card) }}>{cardAction.label(card.id)}</MapButton>
         </div>
        )
       })}
      </div>
     )}
     {matchedCommands.length > 0 && (
      <div className="map-cmdk-group">
       <div className="map-menu-heading">{mt('chrome.cmdkCommandsHeading')}</div>
       {matchedCommands.map((command, i) => {
        const entryIndex = matchedCards.length + i
        const active = entryIndex === safeIndex
        return (
         <button
          key={`cmd:${command.id}`}
          data-entry={`cmd:${command.id}`}
          type="button"
          role="option"
          aria-selected={active}
          className={`map-menu-item map-cmdk-item${active ? ' is-active' : ''}`}
          onMouseEnter={() => setActiveIndex(entryIndex)}
          onClick={() => runEntry(entries[entryIndex])}
         >
          <span className="map-menu-item-label">
           <MapIcon name={command.icon} />
           <span>{command.label}</span>
          </span>
          {command.shortcut && <kbd className="map-kbd">{command.shortcut}</kbd>}
         </button>
        )
       })}
      </div>
     )}
    </div>
   </MapPanel>
  </div>
 )
}

function ZoomMenuItems({
 portal,
 onDone,
}: {
 portal: Element | null
 onDone: () => void
}) {
 const editor = useEditor()
 const mt = useMapT()
 const actions = useActions()
 const hasShapes = useValue('zoom has shapes', () => editor.getCurrentPageShapeIds().size > 0, [editor])
 return (
  <>
   <MapMenuItem
    icon="zoom"
    disabled={!hasShapes}
    onClick={() => {
     const bounds = levelsBounds(editor) ?? editor.getCurrentPageBounds()
     if (bounds && portal) {
      const overlays = Array.from(portal.querySelectorAll('.ia-frame, .ia-mindmap-root'), element => {
       const rect = element.getBoundingClientRect()
       const start = editor.screenToPage({ x: rect.left, y: rect.top })
       const end = editor.screenToPage({ x: rect.right, y: rect.bottom })
       return new Box(start.x, start.y, end.x - start.x, end.y - start.y)
      })
      const combined = Box.Common([bounds, ...overlays])
      const viewport = editor.getViewportScreenBounds()
      const targetZoom = Math.min((viewport.width - 32) / combined.w, (viewport.height - 180) / combined.h)
      editor.zoomToBounds(combined, { targetZoom, inset: 32 })
     }
     onDone()
    }}
   >
    {mt('chrome.fitAll')}
   </MapMenuItem>
   <MapMenuItem
    icon="board"
    disabled={!hasShapes}
    onClick={() => {
     normalView(editor)
     onDone()
    }}
   >
    {mt('chrome.cardView')}
   </MapMenuItem>
   <MapMenuDivider />
   <MapMenuItem icon="zoom" onClick={() => actions['zoom-in'].onSelect('navigation-zone')}>{mt('chrome.zoomIn')}</MapMenuItem>
   <MapMenuItem icon="zoom" onClick={() => actions['zoom-out'].onSelect('navigation-zone')}>{mt('chrome.zoomOut')}</MapMenuItem>
   <MapMenuItem icon="zoom" onClick={() => actions['zoom-to-100'].onSelect('navigation-zone')}>{mt('chrome.zoomTo100')}</MapMenuItem>
   <MapMenuItem icon="zoom" disabled={!hasShapes} onClick={() => actions['zoom-to-selection'].onSelect('navigation-zone')}>
    {mt('chrome.zoomToSelection')}
   </MapMenuItem>
  </>
 )
}

function TreeZoomMenuItems({ zoom, onDone }: {
 zoom: NonNullable<BoardControls['view']>['zoom']
 onDone: () => void
}) {
 const mt = useMapT()
 return (
  <>
   <MapMenuItem icon="zoom" data-testid="tech-tree.zoom-fit" onClick={() => { zoom.fit(); onDone() }}>{mt('chrome.fitAll')}</MapMenuItem>
   <MapMenuDivider />
   <MapMenuItem icon="zoom" data-testid="tech-tree.zoom-in" disabled={zoom.ceiling} onClick={zoom.zoomIn}>{mt('chrome.zoomIn')}</MapMenuItem>
   <MapMenuItem icon="zoom" data-testid="tech-tree.zoom-out" disabled={zoom.floor} title={zoom.floor ? mt('tree.zoomFloor') : undefined} onClick={zoom.zoomOut}>{mt('chrome.zoomOut')}</MapMenuItem>
   <MapMenuItem icon="zoom" disabled={!zoom.toSelection} onClick={() => { zoom.toSelection?.(); onDone() }}>{mt('chrome.zoomToSelection')}</MapMenuItem>
  </>
 )
}

function CanvasOptionsMenu({
 roomId,
 frozen,
 compact,
 portal,
 initialView = 'main',
 onClose,
}: {
 roomId: string
 frozen: boolean
 compact: boolean
 portal: Element | null
 initialView?: SettingsView
 onClose: () => void
}) {
 const editor = useEditor()
 const mt = useMapT()
 const { locateUnlinked } = useBoardControls()
 const zoom = useValue('menu zoom', () => Math.round(editor.getZoomLevel() * 100), [editor])
 const actions = useActions()
 const canUndo = useCanUndo()
 const canRedo = useCanRedo()
 const cond = useEditorMenuConditions(editor)
 const room = useRoomInventory()
 const hasAccount = useNativeAccountSession()
 const dialogs = useDialogs()
 const { KeyboardShortcutsDialog } = useTldrawUiComponents()
 const [view, setView] = useState<SettingsView>(initialView)
 const canWriteClipboard = Boolean((editor.getContainer().ownerDocument.defaultView ?? window).navigator.clipboard?.write)
 const canReadClipboard =
  typeof window !== 'undefined' && 'navigator' in window && Boolean(navigator.clipboard) && Boolean(navigator.clipboard.read)

 const runAction = (id: string) => {
  actions[id]?.onSelect('menu')
  onClose()
 }

 const toggleAction = (id: string) => {
  actions[id]?.onSelect('menu')
 }

 const backBar = (parent: SettingsView, title: string) => (
  <div className="map-menu-subhead">
   <MapButton variant="ghost" size="sm" icon="back" onClick={() => setView(parent)}>
    {mt('icon.back')}
   </MapButton>
   <strong>{title}</strong>
  </div>
 )

 const activeLocale = cond.locale === 'zh-TW' ? 'zh-tw' : 'en'

 return (
  <MapPopover
   aria-label={mt('chrome.optionsAria')}
   className="map-utility-menu"
   onClose={() => {
    if (view !== 'main') {
     setView(view === 'a11y' || view === 'input' || view === 'theme' || view === 'language' ? 'prefs' : 'main')
     return
    }
    onClose()
   }}
  >
   {view === 'main' && (
    <>
     {compact && (
      <MapMenuItem icon="zoom" hasSubmenu onClick={() => setView('zoom')}>
       {mt('icon.zoom')} ({zoom}%)
      </MapMenuItem>
     )}
     {locateUnlinked && (
      <MapMenuItem
       icon="unlinked"
       data-testid="product-map.unlinked"
       onClick={() => {
        locateUnlinked.run()
        onClose()
       }}
      >
       {mt('options.unlinkedCount', { count: locateUnlinked.count })}
      </MapMenuItem>
     )}
     {room && (
      <MapMenuItem
       icon="room"
       data-testid="room-trigger"
       hasSubmenu
       disabled={room.switching}
       onClick={() => setView('rooms')}
      >
       {mt('options.switchRoomCurrent', { room: room.roomId })}
      </MapMenuItem>
     )}
     {!frozen && <SaveButton roomId={roomId} productMap />}
     {hasAccount && (
      <MapMenuItem
       icon="account"
       onClick={() => {
        onClose()
        dialogs.addDialog({ id: 'journey-account', component: AccountDialog })
       }}
      >
       {mt('icon.account')}
      </MapMenuItem>
     )}
     <MapMenuDivider />
     <MapMenuItem icon="edit-notes" hasSubmenu onClick={() => setView('edit')}>
      {mt('icon.editNotes')}
     </MapMenuItem>
     <MapMenuItem icon="prefs" hasSubmenu onClick={() => setView('prefs')}>
      {mt('icon.prefs')}
     </MapMenuItem>
     {KeyboardShortcutsDialog && (
      <MapMenuItem
       icon="shortcuts"
       onClick={() => {
        onClose()
        dialogs.addDialog({ component: KeyboardShortcutsDialog })
       }}
      >
       {mt('icon.shortcuts')}
      </MapMenuItem>
     )}
    </>
   )}

   {view === 'zoom' && (
    <>
     {backBar('main', mt('icon.zoom'))}
     <ZoomMenuItems portal={portal} onDone={onClose} />
    </>
   )}

   {view === 'rooms' && (
    <>
     {backBar('main', mt('icon.room'))}
     <ProductMapRoomMenu onDone={onClose} />
    </>
   )}

   {view === 'edit' && (
    <div className="map-menu-scroll">
     {backBar('main', mt('icon.editNotes'))}
     <MapMenuItem icon="undo" disabled={!canUndo} onClick={() => runAction('undo')}>
      {mt('icon.undo')}
     </MapMenuItem>
     <MapMenuItem icon="redo" disabled={!canRedo} onClick={() => runAction('redo')}>
      {mt('icon.redo')}
     </MapMenuItem>
     <MapMenuDivider />
     <MapMenuItem
      icon="cut"
      disabled={cond.containsNote || !cond.canApply || !cond.unlockedCount}
      onClick={() => runAction('cut')}
     >
      {mt('icon.cut')}
     </MapMenuItem>
     <MapMenuItem icon="copy" disabled={cond.containsNote || !cond.canApply} onClick={() => runAction('copy')}>
      {mt('icon.copy')}
     </MapMenuItem>
     <MapMenuItem icon="paste" disabled={!canReadClipboard || cond.isReadonly} onClick={() => runAction('paste')}>
      {mt('icon.paste')}
     </MapMenuItem>
     <MapMenuItem
      icon="duplicate"
      disabled={cond.containsNote || !cond.unlockedCount || cond.isReadonly}
      onClick={() => runAction('duplicate')}
     >
      {mt('icon.duplicate')}
     </MapMenuItem>
     <MapMenuItem
      icon="delete"
      disabled={cond.containsNote || !cond.canApply || !cond.unlockedCount || cond.isReadonly}
      onClick={() => runAction('delete')}
     >
      {mt('icon.delete')}
     </MapMenuItem>
     <MapMenuDivider />
     {cond.allowGroup && !cond.containsNote && (
      <MapMenuItem icon="arrange" disabled={cond.isReadonly} onClick={() => runAction('group')}>
       {mt('options.group')}
      </MapMenuItem>
     )}
     {cond.allowUngroup && !cond.containsNote && (
      <MapMenuItem icon="arrange" disabled={cond.isReadonly} onClick={() => runAction('ungroup')}>
       {mt('options.ungroup')}
      </MapMenuItem>
     )}
     {cond.hasLink && !cond.containsNote && (
      <MapMenuItem icon="edit-notes" disabled={cond.isReadonly} onClick={() => runAction('edit-link')}>
       {mt('options.editLink')}
      </MapMenuItem>
     )}
     {cond.showAutoSize && !cond.containsNote && (
      <MapMenuItem icon="zoom" disabled={cond.isReadonly} onClick={() => runAction('toggle-auto-size')}>
       {mt('options.autoSize')}
      </MapMenuItem>
     )}
     {cond.canRemoveFrame && !cond.containsNote && (
      <MapMenuItem icon="shapes" disabled={cond.isReadonly} onClick={() => runAction('remove-frame')}>
       {mt('options.removeFrame')}
      </MapMenuItem>
     )}
     {cond.canFitFrame && !cond.containsNote && (
      <MapMenuItem icon="zoom" disabled={cond.isReadonly} onClick={() => runAction('fit-frame-to-content')}>
       {mt('options.fitFrame')}
      </MapMenuItem>
     )}
     {cond.canConvertEmbed && !cond.containsNote && (
      <MapMenuItem icon="media" disabled={cond.isReadonly} onClick={() => runAction('convert-to-embed')}>
       {mt('options.convertEmbed')}
      </MapMenuItem>
     )}
     {cond.canConvertBookmark && !cond.containsNote && (
      <MapMenuItem icon="board" disabled={cond.isReadonly} onClick={() => runAction('convert-to-bookmark')}>
       {mt('options.convertBookmark')}
      </MapMenuItem>
     )}
     {cond.canFlatten && !cond.containsNote && (
      <MapMenuItem icon="media" disabled={cond.isReadonly} onClick={() => runAction('flatten-to-image')}>
       {mt('options.flattenImage')}
      </MapMenuItem>
     )}
     {cond.selectedCount > 0 && (
      <MapMenuItem icon="lock" disabled={cond.isReadonly} onClick={() => runAction('toggle-lock')}>
       {mt('icon.lock')}
      </MapMenuItem>
     )}
     <MapMenuItem icon="lock" disabled={!cond.hasShapes || cond.isReadonly} onClick={() => runAction('unlock-all')}>
      {mt('options.unlockAll')}
     </MapMenuItem>
     <MapMenuItem icon="select-all" disabled={!cond.hasShapes} onClick={() => runAction('select-all')}>
      {mt('icon.selectAll')}
     </MapMenuItem>
     {(actions['export-all-as-svg'] || actions['export-all-as-png'] || cond.hasShapes) && (
      <>
       <MapMenuDivider />
       <MapMenuHeading>{mt('chrome.copyExport')}</MapMenuHeading>
       {cond.hasShapes && actions['copy-as-svg'] && (
        <MapMenuItem icon="copy" onClick={() => runAction('copy-as-svg')}>{mt('options.copySvg')}</MapMenuItem>
       )}
       {cond.hasShapes && canWriteClipboard && actions['copy-as-png'] && (
        <MapMenuItem icon="copy" onClick={() => runAction('copy-as-png')}>{mt('options.copyPng')}</MapMenuItem>
       )}
       {cond.hasShapes && cond.isDebugMode && actions['copy-as-json'] && (
        <MapMenuItem icon="copy" onClick={() => runAction('copy-as-json')}>{mt('options.copyJson')}</MapMenuItem>
       )}
       {cond.hasShapes && actions['export-as-svg'] && (
        <MapMenuItem icon="export" onClick={() => runAction('export-as-svg')}>{mt('options.exportSelectedSvg')}</MapMenuItem>
       )}
       {cond.hasShapes && actions['export-as-png'] && (
        <MapMenuItem icon="export" onClick={() => runAction('export-as-png')}>{mt('options.exportSelectedPng')}</MapMenuItem>
       )}
       {actions['export-all-as-svg'] && (
        <MapMenuItem icon="export" onClick={() => runAction('export-all-as-svg')}>{mt('options.exportAllSvg')}</MapMenuItem>
       )}
       {actions['export-all-as-png'] && (
        <MapMenuItem icon="export" onClick={() => runAction('export-all-as-png')}>{mt('options.exportAllPng')}</MapMenuItem>
       )}
       <MapMenuItem icon="style" role="menuitemcheckbox" checked={cond.isTransparentBg} onClick={() => toggleAction('toggle-transparent')}>
        {mt('options.transparentBg')}
       </MapMenuItem>
       {cond.canDownloadOriginal && actions['download-original'] && (
        <MapMenuItem icon="download" onClick={() => runAction('download-original')}>{mt('options.downloadOriginal')}</MapMenuItem>
       )}
      </>
     )}
    </div>
   )}

   {view === 'prefs' && (
    <div className="map-menu-scroll">
     {backBar('main', mt('icon.prefs'))}
     <MapMenuItem icon="prefs" role="menuitemcheckbox" checked={cond.isSnapMode} onClick={() => toggleAction('toggle-snap-mode')}>
      {mt('options.snapMode')}
     </MapMenuItem>
     <MapMenuItem icon="lock" role="menuitemcheckbox" checked={cond.isToolLocked} onClick={() => toggleAction('toggle-tool-lock')}>
      {mt('options.toolLock')}
     </MapMenuItem>
     <MapMenuItem icon="prefs" role="menuitemcheckbox" checked={cond.isGridMode} onClick={() => toggleAction('toggle-grid')}>
      {mt('options.gridMode')}
     </MapMenuItem>
     <MapMenuItem icon="select" role="menuitemcheckbox" checked={cond.isWrapMode} onClick={() => toggleAction('toggle-wrap-mode')}>
      {mt('options.wrapMode')}
     </MapMenuItem>
     <MapMenuItem icon="prefs" role="menuitemcheckbox" checked={cond.isFocusMode} onClick={() => toggleAction('toggle-focus-mode')}>
      {mt('options.focusMode')}
     </MapMenuItem>
     <MapMenuItem icon="move" role="menuitemcheckbox" checked={cond.edgeScrollSpeed === 1} onClick={() => toggleAction('toggle-edge-scrolling')}>
      {mt('options.edgeScrolling')}
     </MapMenuItem>
     <MapMenuItem icon="zoom" role="menuitemcheckbox" checked={cond.isDynamicResize} onClick={() => toggleAction('toggle-dynamic-size-mode')}>
      {mt('options.dynamicSize')}
     </MapMenuItem>
     <MapMenuItem icon="paste" role="menuitemcheckbox" checked={cond.isPasteAtCursor} onClick={() => toggleAction('toggle-paste-at-cursor')}>
      {mt('options.pasteAtCursor')}
     </MapMenuItem>
     {actions['toggle-debug-mode'] && (
      <MapMenuItem icon="prefs" role="menuitemcheckbox" checked={cond.isDebugMode} onClick={() => toggleAction('toggle-debug-mode')}>
       {mt('options.debugMode')}
      </MapMenuItem>
     )}
     <MapMenuDivider />
     <MapMenuItem icon="account" hasSubmenu onClick={() => setView('a11y')}>
      {mt('options.a11y')}
     </MapMenuItem>
     <MapMenuItem icon="select" hasSubmenu onClick={() => setView('input')}>
      {mt('options.input')}
     </MapMenuItem>
     <MapMenuItem icon="style" hasSubmenu onClick={() => setView('theme')}>
      {mt('options.theme')}
     </MapMenuItem>
     <MapMenuItem icon="prefs" hasSubmenu onClick={() => setView('language')}>
      {mt('options.language')}
     </MapMenuItem>
    </div>
   )}

   {view === 'a11y' && (
    <>
     {backBar('prefs', mt('options.a11y'))}
     <MapMenuItem icon="prefs" role="menuitemcheckbox" checked={cond.reduceMotion} onClick={() => toggleAction('toggle-reduce-motion')}>
      {mt('options.reduceMotion')}
     </MapMenuItem>
     <MapMenuItem icon="shortcuts" role="menuitemcheckbox" checked={cond.kbdEnabled} onClick={() => toggleAction('toggle-keyboard-shortcuts')}>
      {mt('options.kbdShortcuts')}
     </MapMenuItem>
     <MapMenuItem icon="account" role="menuitemcheckbox" checked={cond.enhancedA11y} onClick={() => toggleAction('enhanced-a11y-mode')}>
      {mt('options.enhancedA11y')}
     </MapMenuItem>
    </>
   )}

   {view === 'input' && (
    <>
     {backBar('prefs', mt('options.input'))}
     <MapMenuItem
      icon="select"
      role="menuitemcheckbox"
      checked={cond.inputMode === null}
      onClick={() => editor.user.updateUserPreferences({ inputMode: null })}
     >
      {mt('options.inputAuto', { mode: cond.wheelBehavior === 'zoom' ? mt('options.trackpad') : mt('options.mouse') })}
     </MapMenuItem>
     <MapMenuItem
      icon="select"
      role="menuitemcheckbox"
      checked={cond.inputMode === 'trackpad'}
      onClick={() => editor.user.updateUserPreferences({ inputMode: 'trackpad' })}
     >
      {mt('options.trackpad')}
     </MapMenuItem>
     <MapMenuItem
      icon="select"
      role="menuitemcheckbox"
      checked={cond.inputMode === 'mouse'}
      onClick={() => editor.user.updateUserPreferences({ inputMode: 'mouse' })}
     >
      {mt('options.mouse')}
     </MapMenuItem>
     <MapMenuItem
      icon="zoom"
      role="menuitemcheckbox"
      disabled={cond.inputMode !== 'mouse'}
      checked={cond.invertZoom}
      onClick={() => toggleAction('toggle-invert-zoom')}
     >
      {mt('options.invertZoom')}
     </MapMenuItem>
    </>
   )}

   {view === 'theme' && (
    <>
     {backBar('prefs', mt('options.theme'))}
     {(
      [
       ['light', 'options.themeLight'],
       ['dark', 'options.themeDark'],
       ['system', 'options.themeSystem'],
      ] as const
     ).map(([scheme, labelKey]) => (
      <MapMenuItem
       key={scheme}
       icon="style"
       role="menuitemcheckbox"
       checked={cond.colorScheme === scheme}
       onClick={() => editor.user.updateUserPreferences({ colorScheme: scheme })}
      >
       {mt(labelKey)}
      </MapMenuItem>
     ))}
    </>
   )}

   {view === 'language' && (
    <div className="map-menu-scroll">
     {backBar('prefs', mt('options.language'))}
     {LANGUAGE_OPTIONS.map(({ locale, label }) => (
      <MapMenuItem
       key={locale}
       icon="prefs"
       role="menuitemcheckbox"
       lang={locale}
       checked={activeLocale === locale}
       onClick={() => editor.user.updateUserPreferences({ locale })}
      >
       {label}
      </MapMenuItem>
     ))}
    </div>
   )}
  </MapPopover>
 )
}

export function ProductMapCanvasChrome({ roomId, frozen }: { roomId: string; frozen: boolean }) {
 const editor = useEditor()
 const mt = useMapT()
 const { back, breadcrumbs, outline, batch, commandPalette, view } = useValue(productMapControls(editor))
 const treeOpen = view?.mode === 'tree'
 const timeOpen = view?.mode === 'time'
 // Both cover the whiteboard, so the whiteboard's own tools step back.
 const coverOpen = view?.mode === 'list' || timeOpen
 const zoom = useValue('zoom', () => Math.round(editor.getZoomLevel() * 100), [editor])
 const portal = editor.getContainer().closest('.product-map-canvas')
 const utilityTrigger = useRef<HTMLButtonElement>(null)
 const zoomTrigger = useRef<HTMLButtonElement>(null)
 const toolsTrigger = useRef<HTMLButtonElement>(null)
 const styleTrigger = useRef<HTMLButtonElement>(null)
 const legendTrigger = useRef<HTMLButtonElement>(null)
 const crumbsTrigger = useRef<HTMLButtonElement>(null)
 const headerRef = useRef<HTMLDivElement>(null)
 const shelfRef = useRef<HTMLDivElement>(null)
 const activeToolState = useValue(
  'active tool and geo',
  () => ({
   id: editor.getCurrentToolId(),
   geo: editor.getSharedStyles().getAsKnownValue(GeoShapeGeoStyle),
   isToolLocked: editor.getInstanceState().isToolLocked,
  }),
  [editor],
 )
 const hasNonCardSelection = useValue(
  'has non-card selection',
  () => {
   const ids = editor.getSelectedShapeIds()
   return editor.isIn('select') && ids.length > 0 && !containsNotes(editor, ids)
  },
  [editor],
 )
 const relevantStyles = useRelevantStyles()
 const canUndo = useCanUndo()
 const canRedo = useCanRedo()
 const readonly = useReadonly()
 const tools = useTools()
 const actions = useActions()
 const { add, ask } = useValue(productMapControls(editor))
 const [popup, setPopup] = useState<'zoom' | 'tools' | 'style' | 'settings' | 'legend' | 'crumbs' | null>(null)
 const [settingsInitialView, setSettingsInitialView] = useState<SettingsView>('main')
 const [toolSubmenu, setToolSubmenu] = useState<'main' | 'shapes' | 'media'>('main')
 const [collapseMiddle, setCollapseMiddle] = useState(() =>
  typeof window !== 'undefined' ? window.innerWidth <= 700 : false,
 )

 useEffect(() => {
  if (!portal) return
  const update = () => {
   setCollapseMiddle(window.innerWidth <= 700 || portal.clientWidth < 680)
  }
  update()
  const observer = new ResizeObserver(update)
  observer.observe(portal)
  window.addEventListener('resize', update)
  return () => {
   observer.disconnect()
   window.removeEventListener('resize', update)
  }
 }, [portal])

 useEffect(() => {
  if (popup !== 'tools') setToolSubmenu('main')
 }, [popup])

 useEffect(() => {
  if (!hasNonCardSelection && popup === 'style') setPopup(null)
 }, [hasNonCardSelection, popup])

 useEffect(() => {
  if (!popup) return
  const onPointerDown = (event: PointerEvent) => {
   const target = event.target as HTMLElement | null
   if (headerRef.current?.contains(target) || shelfRef.current?.contains(target)) return
   setPopup(null)
  }
  document.addEventListener('pointerdown', onPointerDown, true)
  return () => document.removeEventListener('pointerdown', onPointerDown, true)
 }, [popup])

 const chooseTool = (id: string) => {
  tools[id]?.onSelect('toolbar')
  setPopup(null)
 }

 const isToolActive = (id: string) => {
  if (activeToolState.id === 'geo') {
   const geo = tools[id]?.meta?.geo
   return Boolean(geo && geo === activeToolState.geo)
  }
  return activeToolState.id === id
 }

 const hasAnnotationToolActive = activeToolState.id !== 'select' && activeToolState.id !== 'hand'
 const canInsertMedia = Boolean(actions['insert-embed'] || actions['insert-media'])
 const hasBreadcrumbs = !treeOpen && !coverOpen && Boolean(breadcrumbs && breadcrumbs.length > 0)
 const isNested = Boolean(breadcrumbs && breadcrumbs.length > 1)
 const homeCrumb = hasBreadcrumbs ? breadcrumbs![0] : undefined
 const middleCrumbs = isNested ? breadcrumbs!.slice(1, -1) : []
 const currentCrumb = hasBreadcrumbs ? breadcrumbs![breadcrumbs!.length - 1] : undefined
 const crumbIcon = (cardType?: string) => {
  const normalized = normalizeCardType(cardType)
  return normalized === 'outcome' || normalized === 'bet' || normalized === 'slice' || normalized === 'sub-slice'
   ? normalized
   : 'board'
 }

 useEffect(() => {
  if (popup === 'crumbs' && (!isNested || middleCrumbs.length === 0)) setPopup(null)
 }, [popup, isNested, middleCrumbs.length])

 if (!portal) return null
 return createPortal(
  <>
   <div
    ref={headerRef}
    className="map-canvas-header map-shared-surface"
    data-has-breadcrumbs={isNested ? 'true' : undefined}
    role="group"
    aria-label={mt('chrome.navAria')}
    onPointerDown={event => event.stopPropagation()}
   >
    <div className="map-header-panels">
     <MapButton
      size="sm"
      icon="list"
      className="map-list-button product-map-open-list"
      data-testid="product-map.outline"
      aria-label={mt('icon.list')}
      aria-pressed={Boolean(outline?.open)}
      onClick={outline?.toggle}
     >
      <span className="map-header-btn-label">{mt('icon.list')}</span>
     </MapButton>
     <MapButton
      size="sm"
      icon="batch"
      className="map-batch-button product-map-open-batch"
      data-testid="product-map.batch"
      aria-label={mt('icon.batch')}
      aria-pressed={Boolean(batch?.open)}
      onClick={batch?.toggle}
     >
      <span className="map-header-btn-label">{mt('icon.batch')}</span>
     </MapButton>
    </div>
    <span className="map-header-divider" aria-hidden="true" />
    {view && (
     <div className="tt-view-switch" role="group" aria-label={mt('view.switchAria')}>
      <MapButton size="sm" icon="canvas" data-testid="product-map.view-board" aria-pressed={!treeOpen && !coverOpen} title={mt('view.boardTitle')} onClick={() => view.set('board')}>
       <span className="map-header-btn-label">{mt('view.board')}</span>
      </MapButton>
      <MapButton size="sm" icon="tree" data-testid="product-map.view-tree" aria-pressed={treeOpen} title={mt('view.treeTitle')} onClick={() => view.set('tree')}>
       <span className="map-header-btn-label">{mt('view.tree')}</span>
      </MapButton>
      <MapButton size="sm" icon="list" data-testid="product-map.view-list" aria-pressed={view.mode === 'list'} title={mt('view.listTitle')} onClick={() => view.set('list')}>
       <span className="map-header-btn-label">{mt('view.list')}</span>
      </MapButton>
      <MapButton size="sm" icon="time" data-testid="product-map.view-time" aria-pressed={timeOpen} title={mt('view.timeTitle')} onClick={() => view.set('time')}>
       <span className="map-header-btn-label">{mt('view.time')}</span>
      </MapButton>
     </div>
    )}
    {back && !treeOpen && !coverOpen && (
     <MapButton
      size="sm"
      icon="back"
      className="map-header-back"
      data-testid="product-map.back"
      title={mt('chrome.backTo', { name: back.name })}
      aria-label={mt('chrome.backTo', { name: back.name })}
      onClick={back.run}
     />
    )}
    {hasBreadcrumbs && homeCrumb && currentCrumb && (
     <nav className="map-breadcrumbs" aria-label={mt('chrome.breadcrumbsAria')}>
      {isNested ? (
       <>
        <MapButton
         variant="ghost"
         size="sm"
         className="map-breadcrumb-item map-breadcrumb-home-only"
         data-breadcrumb-home="true"
         aria-label={mt('chrome.homeBreadcrumbAria', { name: homeCrumb.label })}
         title={homeCrumb.label}
         onClick={homeCrumb.run}
        >
         <MapIcon name="home" />
        </MapButton>
        {middleCrumbs.length > 0 && collapseMiddle ? (
         <span className="map-breadcrumb-entry map-breadcrumb-more">
          <span className="map-breadcrumb-sep" aria-hidden="true">›</span>
          <MapButton
           ref={crumbsTrigger}
           variant="ghost"
           size="sm"
           icon="more"
           className="map-breadcrumb-item map-breadcrumb-ellipsis"
           aria-label={mt('chrome.upperPath')}
           aria-expanded={popup === 'crumbs'}
           title={mt('chrome.showUpperPath')}
           onClick={() => setPopup(popup === 'crumbs' ? null : 'crumbs')}
          />
          {popup === 'crumbs' && (
           <MapPopover
            className="map-breadcrumbs-popover"
            aria-label={mt('chrome.upperPath')}
            onClose={() => {
             setPopup(null)
             crumbsTrigger.current?.focus()
            }}
           >
            {middleCrumbs.map((crumb, index) => (
             <MapMenuItem
              key={`${crumb.id}-${index}`}
              icon={crumbIcon(crumb.cardType)}
              onClick={() => {
               setPopup(null)
               crumb.run()
              }}
             >
              {crumb.label}
             </MapMenuItem>
            ))}
           </MapPopover>
          )}
         </span>
        ) : (
         middleCrumbs.map((crumb, index) => (
          <span key={`${crumb.id}-${index}`} className="map-breadcrumb-entry is-middle">
           <span className="map-breadcrumb-sep" aria-hidden="true">›</span>
           <MapButton
            variant="ghost"
            size="sm"
            className="map-breadcrumb-item is-middle"
            aria-label={crumb.label}
            title={crumb.label}
            onClick={crumb.run}
           >
            <MapTypeIcon type={crumb.cardType} />
            <span className="map-breadcrumb-label">{crumb.label}</span>
           </MapButton>
          </span>
         ))
        )}
        <span className="map-breadcrumb-entry is-current">
         <span className="map-breadcrumb-sep" aria-hidden="true">›</span>
         <MapButton
          variant="ghost"
          size="sm"
          className="map-breadcrumb-item is-current"
          aria-current="page"
          aria-label={currentCrumb.label}
          title={currentCrumb.label}
          onClick={currentCrumb.run}
         >
          <MapTypeIcon type={currentCrumb.cardType} />
          <span className="map-breadcrumb-label">{currentCrumb.label}</span>
         </MapButton>
        </span>
       </>
      ) : (
       <span className="map-breadcrumb-entry is-current">
        <MapButton
         variant="ghost"
         size="sm"
         className="map-breadcrumb-item is-current"
         data-breadcrumb-home="true"
         aria-current="page"
         aria-label={homeCrumb.label}
         title={homeCrumb.label}
         onClick={homeCrumb.run}
        >
         <MapIcon name="home" />
         <span className="map-breadcrumb-label">{homeCrumb.label}</span>
        </MapButton>
       </span>
      )}
     </nav>
    )}
    <div className="map-header-spacer" />
    <div className="map-header-actions">
     <MapButton
      size="sm"
      icon="search"
      className="map-cmdk-trigger"
      data-testid="product-map.search-trigger"
      aria-label={mt('chrome.searchTriggerAria')}
      title={mt('chrome.searchTriggerTitle')}
      aria-expanded={Boolean(commandPalette?.open)}
      onClick={() => commandPalette?.setOpen(true)}
     >
      <span className="map-cmdk-trigger-label">{mt('chrome.cmdkLabel')}</span>
      <kbd className="map-kbd map-cmdk-trigger-kbd">⌘K</kbd>
     </MapButton>
     {!collapseMiddle && !coverOpen && (
      <div className="map-zoom map-header-zoom">
       <MapButton
        ref={zoomTrigger}
        size="sm"
        icon="zoom"
        aria-expanded={popup === 'zoom'}
        aria-label={mt('icon.zoom')}
        onClick={() => setPopup(popup === 'zoom' ? null : 'zoom')}
       >
        {treeOpen ? Math.round(view!.zoom.percent) : zoom}% ▾
       </MapButton>
       {popup === 'zoom' && (
        <MapPopover
         aria-label={mt('chrome.zoomOptionsAria')}
         onClose={() => {
          setPopup(null)
          zoomTrigger.current?.focus()
         }}
        >
         {treeOpen
          ? <TreeZoomMenuItems zoom={view!.zoom} onDone={() => setPopup(null)} />
          : <ZoomMenuItems portal={portal} onDone={() => setPopup(null)} />}
        </MapPopover>
       )}
      </div>
     )}
     <div className="map-zoom">
      <MapButton
       ref={utilityTrigger}
       size="sm"
       icon="more"
       className="map-options-trigger"
       data-testid="product-map.options"
       aria-label={mt('chrome.optionsAria')}
       aria-expanded={popup === 'settings'}
       onClick={() => {
        setSettingsInitialView('main')
        setPopup(popup === 'settings' ? null : 'settings')
       }}
      />
      {popup === 'settings' && (
       <CanvasOptionsMenu
        key={settingsInitialView}
        roomId={roomId}
        frozen={frozen}
        compact={collapseMiddle}
        portal={portal}
        initialView={settingsInitialView}
        onClose={() => {
         setPopup(null)
         setSettingsInitialView('main')
         utilityTrigger.current?.focus()
        }}
       />
      )}
     </div>
    </div>
   </div>

   <div
    ref={shelfRef}
    className="map-tool-shelf map-shared-surface"
    data-cover-open={coverOpen || undefined}
    role="group"
    aria-label={mt('chrome.toolsAria')}
    onPointerDown={event => event.stopPropagation()}
   >
    {add && !treeOpen && (
     <MapButton
      variant={add.expanded ? undefined : 'primary'}
      icon="add"
      className="map-shelf-add"
      tooltip={mt('chrome.addIn', { where: add.where })}
      data-testid="product-map.add"
      aria-label={`＋ ${add.what}`}
      aria-disabled={add.unavailable || undefined}
      aria-describedby={add.full ? 'product-map-full' : undefined}
      aria-expanded={add.expanded}
      aria-controls={add.expanded ? 'product-map-create' : undefined}
      disabled={add.unavailable}
      onClick={add.open}
     ><span className="map-shelf-word">{add.what}</span></MapButton>
    )}
    <MapButton
     icon="select"
     className="map-shelf-icon-btn"
     tooltip={treeOpen ? mt('tree.select') : mt('icon.select')}
     data-testid="product-map.select"
     aria-label={mt('icon.select')}
     aria-pressed={treeOpen ? !view?.tool.hand : activeToolState.id === 'select'}
     aria-keyshortcuts={treeOpen ? 'V' : undefined}
     onClick={() => treeOpen ? view?.tool.select() : chooseTool('select')}
    />
    {!treeOpen && <MapButton
     icon="move"
     className="map-shelf-icon-btn"
     tooltip={mt('icon.move')}
     aria-label={mt('icon.move')}
     aria-pressed={activeToolState.id === 'hand'}
     onClick={() => chooseTool('hand')}
    />}
    {treeOpen && view && (<>
     <MapButton
      icon="move"
      className="map-shelf-icon-btn"
      tooltip={mt('tree.hand')}
      data-testid="product-map.shelf-move"
      aria-label={mt('tree.handName')}
      aria-keyshortcuts="H Space"
      aria-pressed={view.tool.hand}
      onClick={view.tool.move}
     />
     <MapButton
      icon="focus"
      className="map-shelf-icon-btn extra-shelf-focus"
      tooltip={view.focus.tooltip}
      tooltipOpen={view.focus.picking}
      data-testid="product-map.shelf-focus"
      aria-label={mt('focus.label')}
      aria-keyshortcuts="F"
      aria-pressed={view.focus.picking}
      disabled={view.focus.disabled}
      onClick={view.focus.run}
     />
     <MapButton
      icon="path"
      className="map-shelf-icon-btn"
      tooltip={view.pathTool.tooltip}
      tooltipOpen={view.pathTool.picking}
      data-testid="product-map.shelf-path"
      aria-label={mt('path.label')}
      aria-keyshortcuts="P"
      aria-pressed={view.pathTool.picking}
      onClick={view.pathTool.run}
     />
    </>)}
    {!readonly && !treeOpen && (
     <MapButton
      ref={toolsTrigger}
      icon="annotation"
      className="map-shelf-icon-btn"
      tooltip={mt('icon.annotation')}
      aria-label={mt('icon.annotation')}
      aria-expanded={popup === 'tools'}
      aria-pressed={hasAnnotationToolActive}
      onClick={() => setPopup(popup === 'tools' ? null : 'tools')}
     />
    )}
    {!readonly && hasNonCardSelection && relevantStyles && (
     <MapButton
      ref={styleTrigger}
      icon="style"
      className="map-shelf-icon-btn"
      tooltip={mt('icon.style')}
      aria-label={mt('icon.style')}
      aria-expanded={popup === 'style'}
      onClick={() => setPopup(popup === 'style' ? null : 'style')}
     />
    )}
    <MapButton
     ref={legendTrigger}
     icon="legend"
     className="map-shelf-icon-btn ia-legend-toggle"
     data-testid="product-map.legend"
     tooltip={popup === 'legend' ? undefined : mt('icon.legend')}
     aria-label={mt('legend.canvasAria')}
     aria-expanded={popup === 'legend'}
     aria-controls="product-map-legend-body"
     onClick={() => setPopup(popup === 'legend' ? null : 'legend')}
    />
    {ask && <MapButton icon="ask" className="map-shelf-add map-shelf-ask" data-testid="product-map.ask" aria-label={ask.word} aria-expanded={ask.open} onClick={ask.run}><span className="map-shelf-word">{ask.word}</span></MapButton>}
    {popup === 'tools' && (
     <MapPopover
      className="map-tool-menu"
      role="group"
      aria-label={mt('chrome.annotationToolsAria')}
      onClose={() => {
       if (toolSubmenu !== 'main') {
        setToolSubmenu('main')
        return
       }
       setPopup(null)
       toolsTrigger.current?.focus()
      }}
     >
      {toolSubmenu === 'main' && (
       <>
        <div className="map-tool-history">
         <MapButton size="sm" icon="undo" disabled={!canUndo} onClick={() => editor.undo()}>
          {mt('icon.undo')}
         </MapButton>
         <MapButton size="sm" icon="redo" disabled={!canRedo} onClick={() => editor.redo()}>
          {mt('icon.redo')}
         </MapButton>
         <MapButton
          size="sm"
          icon="lock"
          aria-pressed={activeToolState.isToolLocked}
          onClick={() => actions['toggle-tool-lock']?.onSelect('toolbar')}
         >
          {mt('chrome.lockTool')}
         </MapButton>
        </div>
        {CORE_ANNOTATION_TOOLS.map(([id, labelKey]) => (
         <MapButton
          key={id}
          size="sm"
          icon="annotation"
          aria-pressed={isToolActive(id)}
          onClick={() => chooseTool(id)}
         >
          {mt(labelKey)}
         </MapButton>
        ))}
        <MapButton size="sm" icon="shapes" onClick={() => setToolSubmenu('shapes')}>
         {mt('icon.shapes')} ›
        </MapButton>
        {canInsertMedia && (
         <MapButton size="sm" icon="media" onClick={() => setToolSubmenu('media')}>
          {mt('icon.media')} ›
         </MapButton>
        )}
       </>
      )}
      {toolSubmenu === 'shapes' && (
       <>
        <div className="map-tool-history">
         <MapButton variant="ghost" size="sm" icon="back" onClick={() => setToolSubmenu('main')}>
          {mt('chrome.backToAnnotate')}
         </MapButton>
        </div>
        {GEO_ANNOTATION_TOOLS.map(([id, labelKey]) => (
         <MapButton
          key={id}
          size="sm"
          icon="shapes"
          aria-pressed={isToolActive(id)}
          onClick={() => chooseTool(id)}
         >
          {mt(labelKey)}
         </MapButton>
        ))}
       </>
      )}
      {toolSubmenu === 'media' && (
       <>
        <div className="map-tool-history">
         <MapButton variant="ghost" size="sm" icon="back" onClick={() => setToolSubmenu('main')}>
          {mt('chrome.backToAnnotate')}
         </MapButton>
        </div>
        {actions['insert-media'] && (
         <MapButton
          size="sm"
          icon="media"
          onClick={() => {
           actions['insert-media'].onSelect('toolbar')
           setPopup(null)
          }}
         >
          {mt('chrome.insertMedia')}
         </MapButton>
        )}
        {actions['insert-embed'] && (
         <MapButton
          size="sm"
          icon="media"
          onClick={() => {
           actions['insert-embed'].onSelect('toolbar')
           setPopup(null)
          }}
         >
          {mt('chrome.insertEmbed')}
         </MapButton>
        )}
       </>
      )}
     </MapPopover>
    )}
    {popup === 'style' && hasNonCardSelection && (
     <StylePopoverContent
      onClose={() => {
       setPopup(null)
       styleTrigger.current?.focus()
      }}
     />
    )}
    {popup === 'legend' && (
     <MapPopover
      id="product-map-legend-body"
      className="ia-legend-body map-legend-popover"
      aria-label={mt('legend.canvasAria')}
      onClose={() => {
       setPopup(null)
       legendTrigger.current?.focus()
      }}
     >
      <ProductMapLegendBody tree={treeOpen} />
      {treeOpen && <div className="ia-legend-row" data-testid="tech-tree.legend-marks">
       <span className="ia-legend-heading">{mt('legend.treeMarks')}</span>
       <span><i className="tt-legend-line" /> {mt('legend.contains')}</span>
       <span><i className="tt-legend-line dep" />▸ {mt('legend.depArrow')}</span>
       <span><span className="card-line" data-tone="stuck">{mt('legend.stuck')}</span> {mt('legend.stuckMeans')}</span>
       <span><span className="map-tag" data-tone="accent">{mt('chip.startable')}</span> {mt('legend.startableMeans')}</span>
       <span data-testid="tech-tree.legend-focus"><kbd className="tt-kbd">F</kbd> {mt('legend.treeFocusHint')}</span>
       <span data-testid="tech-tree.legend-path-key"><kbd className="tt-kbd">P</kbd> {mt('legend.treePathHint')}</span>
       <span data-testid="tech-tree.legend-hand"><kbd className="tt-kbd">H</kbd> {mt('legend.treeHandHint')} <kbd className="tt-kbd">V</kbd> {mt('legend.treeSelectHint')}</span>
       <span><i className="tt-legend-handle" /> {mt('legend.dragHandle')}</span>
      </div>}
      {treeOpen && view?.path && <div className="ia-legend-row" data-testid="tech-tree.legend-path">
       <span className="ia-legend-heading">{mt('legend.pathMode')}</span>
       <span><span className="map-tag" data-tone="target">{mt('path.targetTag')}</span> {mt('legend.pathTarget')}</span>
       <span><i className="tt-legend-box work" /> {mt('legend.pathWork')}</span>
       <span><i className="tt-legend-box path" /> {mt('legend.pathParent')}</span>
       <span><i className="tt-legend-box ctx" /> {mt('legend.pathContext')}</span>
       <span><span className="map-tag" data-tone="done">{mt('status.done')}</span> {mt('legend.pathDone')}</span>
       <span><i className="tt-legend-box faded" /> {mt('legend.pathFaded')}</span>
       <span>{mt('legend.pathShift')}</span>
      </div>}
     </MapPopover>
    )}
   </div>
  </>,
  portal,
 )
}

type ContextView = 'main' | 'edit' | 'arrange' | 'reorder' | 'move-page' | 'export'

function ProductMapContextMenuContent({ children }: { children?: ReactNode }) {
 const editor = useEditor()
 const mt = useMapT()
 const { Canvas } = useEditorComponents()
 const { card } = useBoardControls()
 const containsNote = useSelectionContainsNote()
 const actions = useActions()
 const cond = useEditorMenuConditions(editor)
 const [openAt, setOpenAt] = useState<{ x: number; y: number } | null>(null)
 const [view, setView] = useState<ContextView>('main')
 const canWriteClipboard = Boolean((editor.getContainer().ownerDocument.defaultView ?? window).navigator.clipboard?.write)
 const canReadClipboard =
  typeof window !== 'undefined' && 'navigator' in window && Boolean(navigator.clipboard) && Boolean(navigator.clipboard.read)

 const close = (restoreFocus = false) => {
  setOpenAt(null)
  setView('main')
  if (restoreFocus) editor.getContainer().focus()
 }

 const runAction = (id: string) => {
  actions[id]?.onSelect('context-menu')
  close(false)
 }

 const backBar = (title: string) => (
  <div className="map-menu-subhead">
   <MapButton variant="ghost" size="sm" icon="back" onClick={() => setView('main')}>
    {mt('icon.back')}
   </MapButton>
   <strong>{title}</strong>
  </div>
 )

 const canvasEl = Canvas ? <Canvas /> : children ?? null

 return (
  <div
   className="map-context-host"
   style={{ position: 'absolute', inset: 0 }}
   onContextMenu={event => {
    const canOpen = !editor.getInstanceState().isCoarsePointer || editor.isIn('select')
    event.preventDefault()
    if (!canOpen) return
    setView('main')
    setOpenAt({ x: event.clientX, y: event.clientY })
   }}
  >
   {canvasEl}
   {openAt && (
    <MapMenu
     away
     x={openAt.x}
     y={openAt.y}
     width={236}
     maxHeight={420}
     aria-label={mt('chrome.contextMenuAria')}
     onClose={close}
    >
     {containsNote ? (
      <>
       {(card?.menuActions ?? []).map((action, index) => (
        <MapMenuItem
         key={action.id}
         icon={action.icon}
         autoFocus={index === 0}
         disabled={action.disabled || !action.run}
         onClick={() => {
          close(false)
          action.run?.()
         }}
        >
         {action.label}
        </MapMenuItem>
       ))}
       {!card?.menuActions?.length && (
        <MapMenuItem icon="zoom" autoFocus onClick={() => runAction('zoom-to-selection')}>
         {mt('chrome.zoomToSelection')}
        </MapMenuItem>
       )}
      </>
     ) : view === 'main' ? (
      <>
       {cond.showCursorChat && (
        <MapMenuItem icon="annotation" onClick={() => runAction('open-cursor-chat')}>{mt('chrome.cursorChat')}</MapMenuItem>
       )}
       {!cond.isReadonly && cond.selectedCount > 0 && (
        <MapMenuItem icon="edit-notes" hasSubmenu onClick={() => setView('edit')}>
         {mt('chrome.edit')}
        </MapMenuItem>
       )}
       {!cond.isReadonly && (cond.unlockedCount >= 2 || cond.onlyFlippable) && (
        <MapMenuItem icon="arrange" hasSubmenu onClick={() => setView('arrange')}>
         {mt('icon.arrange')}
        </MapMenuItem>
       )}
       {!cond.isReadonly && cond.unlockedCount >= 1 && (
        <MapMenuItem icon="layers" hasSubmenu onClick={() => setView('reorder')}>
         {mt('icon.layers')}
        </MapMenuItem>
       )}
       {!cond.isReadonly && cond.unlockedCount >= 1 && !cond.isSinglePageMode && (
        <MapMenuItem icon="move-page" hasSubmenu onClick={() => setView('move-page')}>
         {mt('icon.movePage')}
        </MapMenuItem>
       )}
       <MapMenuDivider />
       <MapMenuItem
        icon="cut"
        disabled={!cond.canApply || !cond.unlockedCount || cond.isReadonly}
        onClick={() => runAction('cut')}
       >
        {mt('icon.cut')}
       </MapMenuItem>
       <MapMenuItem icon="copy" disabled={!cond.canApply} onClick={() => runAction('copy')}>
        {mt('icon.copy')}
       </MapMenuItem>
       <MapMenuItem icon="paste" disabled={!canReadClipboard || cond.isReadonly} onClick={() => runAction('paste')}>
        {mt('icon.paste')}
       </MapMenuItem>
       {cond.unlockedCount >= 1 && !cond.isReadonly && (
        <MapMenuItem icon="duplicate" onClick={() => runAction('duplicate')}>{mt('icon.duplicate')}</MapMenuItem>
       )}
       <MapMenuItem
        icon="delete"
        disabled={!cond.canApply || !cond.unlockedCount || cond.isReadonly}
        onClick={() => runAction('delete')}
       >
        {mt('icon.delete')}
       </MapMenuItem>
       {cond.hasShapes && (
        <>
         <MapMenuDivider />
         <MapMenuItem icon="export" hasSubmenu onClick={() => setView('export')}>
          {mt('chrome.copyOrExportAs')}
         </MapMenuItem>
        </>
       )}
       <MapMenuItem icon="select-all" disabled={!cond.hasShapes} onClick={() => runAction('select-all')}>
        {mt('icon.selectAll')}
       </MapMenuItem>
      </>
     ) : view === 'edit' ? (
      <>
       {backBar(mt('chrome.edit'))}
       {cond.allowGroup && <MapMenuItem icon="arrange" onClick={() => runAction('group')}>{mt('options.group')}</MapMenuItem>}
       {cond.allowUngroup && <MapMenuItem icon="arrange" onClick={() => runAction('ungroup')}>{mt('options.ungroup')}</MapMenuItem>}
       {cond.canFlatten && <MapMenuItem icon="media" onClick={() => runAction('flatten-to-image')}>{mt('options.flattenImage')}</MapMenuItem>}
       {cond.allowGroup && <MapMenuItem icon="shapes" onClick={() => runAction('frame-selection')}>{mt('options.frameSelection')}</MapMenuItem>}
       {cond.hasLink && <MapMenuItem icon="edit-notes" onClick={() => runAction('edit-link')}>{mt('options.editLink')}</MapMenuItem>}
       {cond.canFitFrame && <MapMenuItem icon="zoom" onClick={() => runAction('fit-frame-to-content')}>{mt('options.fitFrame')}</MapMenuItem>}
       {cond.canRemoveFrame && <MapMenuItem icon="shapes" onClick={() => runAction('remove-frame')}>{mt('options.removeFrame')}</MapMenuItem>}
       {cond.canConvertEmbed && <MapMenuItem icon="media" onClick={() => runAction('convert-to-embed')}>{mt('options.convertEmbed')}</MapMenuItem>}
       {cond.canConvertBookmark && <MapMenuItem icon="board" onClick={() => runAction('convert-to-bookmark')}>{mt('options.convertBookmark')}</MapMenuItem>}
       {cond.showAutoSize && <MapMenuItem icon="zoom" onClick={() => runAction('toggle-auto-size')}>{mt('options.autoSize')}</MapMenuItem>}
       <MapMenuItem icon="lock" onClick={() => runAction('toggle-lock')}>{mt('icon.lock')}</MapMenuItem>
      </>
     ) : view === 'arrange' ? (
      <>
       {backBar(mt('icon.arrange'))}
       {cond.unlockedCount >= 2 && (
        <>
         <MapMenuItem icon="arrange" onClick={() => runAction('align-left')}>{mt('options.alignLeft')}</MapMenuItem>
         <MapMenuItem icon="arrange" onClick={() => runAction('align-center-horizontal')}>{mt('options.alignCenterH')}</MapMenuItem>
         <MapMenuItem icon="arrange" onClick={() => runAction('align-right')}>{mt('options.alignRight')}</MapMenuItem>
         <MapMenuItem icon="arrange" onClick={() => runAction('align-top')}>{mt('options.alignTop')}</MapMenuItem>
         <MapMenuItem icon="arrange" onClick={() => runAction('align-center-vertical')}>{mt('options.alignCenterV')}</MapMenuItem>
         <MapMenuItem icon="arrange" onClick={() => runAction('align-bottom')}>{mt('options.alignBottom')}</MapMenuItem>
         {cond.unlockedCount >= 3 && (
          <>
           <MapMenuItem icon="arrange" onClick={() => runAction('distribute-horizontal')}>{mt('options.distributeH')}</MapMenuItem>
           <MapMenuItem icon="arrange" onClick={() => runAction('distribute-vertical')}>{mt('options.distributeV')}</MapMenuItem>
          </>
         )}
         <MapMenuItem icon="arrange" onClick={() => runAction('stretch-horizontal')}>{mt('options.stretchH')}</MapMenuItem>
         <MapMenuItem icon="arrange" onClick={() => runAction('stretch-vertical')}>{mt('options.stretchV')}</MapMenuItem>
        </>
       )}
       {(cond.unlockedCount >= 2 || cond.onlyFlippable) && (
        <>
         <MapMenuItem icon="arrange" onClick={() => runAction('flip-horizontal')}>{mt('options.flipH')}</MapMenuItem>
         <MapMenuItem icon="arrange" onClick={() => runAction('flip-vertical')}>{mt('options.flipV')}</MapMenuItem>
        </>
       )}
       {cond.unlockedCount >= 2 && (
        <>
         <MapMenuItem icon="arrange" onClick={() => runAction('pack')}>{mt('options.pack')}</MapMenuItem>
         {cond.threeStackable && (
          <>
           <MapMenuItem icon="arrange" onClick={() => runAction('stack-horizontal')}>{mt('options.stackH')}</MapMenuItem>
           <MapMenuItem icon="arrange" onClick={() => runAction('stack-vertical')}>{mt('options.stackV')}</MapMenuItem>
          </>
         )}
        </>
       )}
      </>
     ) : view === 'reorder' ? (
      <>
       {backBar(mt('icon.layers'))}
       <MapMenuItem icon="layers" onClick={() => runAction('bring-to-front')}>{mt('options.bringToFront')}</MapMenuItem>
       <MapMenuItem icon="layers" onClick={() => runAction('bring-forward')}>{mt('options.bringForward')}</MapMenuItem>
       <MapMenuItem icon="layers" onClick={() => runAction('send-backward')}>{mt('options.sendBackward')}</MapMenuItem>
       <MapMenuItem icon="layers" onClick={() => runAction('send-to-back')}>{mt('options.sendToBack')}</MapMenuItem>
      </>
     ) : view === 'move-page' ? (
      <>
       {backBar(mt('icon.movePage'))}
       {cond.pages.map(page => (
        <MapMenuItem
         key={page.id}
         icon="board"
         disabled={cond.currentPageId === page.id || !page.open}
         onClick={() => {
          editor.markHistoryStoppingPoint('move_shapes_to_page')
          editor.moveShapesToPage(editor.getSelectedShapeIds(), page.id)
          close(false)
         }}
        >
         {page.name.length > 26 ? `${page.name.slice(0, 26)}…` : page.name}
        </MapMenuItem>
       ))}
      </>
     ) : (
      <>
       {backBar(mt('chrome.copyOrExportAs'))}
       {actions['copy-as-svg'] && <MapMenuItem icon="copy" onClick={() => runAction('copy-as-svg')}>{mt('options.copySvg')}</MapMenuItem>}
       {canWriteClipboard && actions['copy-as-png'] && (
        <MapMenuItem icon="copy" onClick={() => runAction('copy-as-png')}>{mt('options.copyPng')}</MapMenuItem>
       )}
       {cond.isDebugMode && actions['copy-as-json'] && (
        <MapMenuItem icon="copy" onClick={() => runAction('copy-as-json')}>{mt('options.copyJson')}</MapMenuItem>
       )}
       {actions['export-as-svg'] && <MapMenuItem icon="export" onClick={() => runAction('export-as-svg')}>{mt('options.exportSvg')}</MapMenuItem>}
       {actions['export-as-png'] && <MapMenuItem icon="export" onClick={() => runAction('export-as-png')}>{mt('options.exportPng')}</MapMenuItem>}
       <MapMenuItem
        icon="style"
        role="menuitemcheckbox"
        checked={cond.isTransparentBg}
        onClick={() => actions['toggle-transparent']?.onSelect('context-menu')}
       >
        {mt('options.transparentBg')}
       </MapMenuItem>
       {cond.canDownloadOriginal && actions['download-original'] && (
        <MapMenuItem icon="download" onClick={() => runAction('download-original')}>{mt('options.downloadOriginal')}</MapMenuItem>
       )}
      </>
     )}
    </MapMenu>
   )}
  </div>
 )
}

export function ProductMapContextMenu({ children }: { children?: ReactNode }) {
 const editor = useEditor()
 // The canvas stands inside this menu, so its levels are ready before it draws.
 levelsOf(editor)
 const locale = useValue('product map context locale', () => editor.user.getUserPreferences().locale, [editor])
 return <MapLocaleProvider locale={locale}><ProductMapContextMenuContent>{children}</ProductMapContextMenuContent></MapLocaleProvider>
}

export function ProductMapCardSelection() {
 const editor = useEditor()
 const mt = useMapT()
 const { card } = useBoardControls()
 const anchor = useValue('selected card control position', () => {
  if (!card || editor.getOnlySelectedShapeId() !== card.id || !editor.isIn('select.idle') || columnsOf(editor).refused.get()) return null
  const bounds = editor.getShapePageBounds(card.id)
  if (!bounds) return null
  const topLeft = editor.pageToViewport({ x: bounds.minX, y: bounds.minY })
  const bottomRight = editor.pageToViewport({ x: bounds.maxX, y: bounds.maxY })
  const { width, height } = editor.getViewportScreenBounds()
  if (bottomRight.y < 0 || topLeft.y > height || bottomRight.x < 0 || topLeft.x > width) return null
  const center = (Math.max(0, topLeft.x) + Math.min(width, bottomRight.x)) / 2
  const halfWidth = card.summary && width <= 600 ? 124 : card.open && card.detail ? 104 : 60
  // Beside the last column there is room; between the columns it would cover what the card leads to.
  const beside = levelsOf(editor).levels().at(-1)?.page === editor.getCurrentPageId() && bottomRight.x + 2 * halfWidth + 8 <= width
  // A line to press under the card stays free: the bar goes over the empty end of the card before, or of this one.
  const line = beside ? undefined : lineUnder(editor, card.id), under = line ? line === 'first' ? bottomRight.y - 40 : topLeft.y - 34 : bottomRight.y - 3
  return {
   left: beside ? bottomRight.x + 8 + halfWidth : Math.max(halfWidth, Math.min(center, width - halfWidth)),
   top: Math.max(64, Math.min(beside ? topLeft.y : under, height - 114)),
  }
 }, [editor, card])
 if (!anchor || (!card?.open && !card?.detail && !card?.more)) return null
 return (
  <div
   className="product-map-card-actions map-shared-surface"
   style={anchor}
   data-plan={Boolean(card.summary)}
   onPointerDown={event => event.stopPropagation()}
  >
   {card.summary && (
    <span className="product-map-selected-plan" title={card.summary.full} aria-label={card.summary.full}>
     {card.summary.compact}
    </span>
   )}
   {card.open && <MapButton size="sm" icon="board" onClick={card.open}>{mt('icon.board')}</MapButton>}
   {card.detail && <MapButton size="sm" icon="detail" onClick={card.detail}>{mt('icon.detail')}</MapButton>}
   {card.more && (
    <MapButton
     size="sm"
     icon="more"
     aria-label={mt('outline.cardActions')}
     onClick={event => {
      const button = event.currentTarget
      const rect = button.getBoundingClientRect()
      card.more?.(rect.left, rect.bottom, button)
     }}
    />
   )}
  </div>
 )
}
