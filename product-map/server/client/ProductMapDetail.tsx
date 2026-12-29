import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { TLShapeId } from 'tldraw'
import {
 normalizeCardType,
 type BatchSettings, type CardPlan, type Milestone, type WorkloadInfo,
} from '../../lib/product-map.mjs'
import {
 cardTypeLabel, formatWarningInfo, type ProjectedWarning,
} from '../../lib/product-map-labels.mjs'
import { partsWords } from '../../lib/timeline.mjs'
import { formatWorkloadDisplay, StatusBar, StatusRing, AppetiteBar } from './product-map-note-tools'
import {
 MapButton, MapCount, MapDatePicker, MapDateRangePicker, MapEmpty, MapInput, MapMenu, MapMenuDivider, MapMenuItem, MapPanel,
 MapPanelHeader, MapPill, MapPopover, MapRow, MapSlider, MapTag, MapTextArea, MapTypeIcon, useMapLocale, useMapT,
 type MapIconName,
} from './ProductMapUI'
import { SharedParentsBadge } from './SharedParentsBadge'

export type DetailItem = {
 id: TLShapeId
 card: string
 board: string
 text: string
 state?: string | null
 rank?: number
 parts?: string[]
 hasChildren?: boolean
 cardType?: string
 plan?: CardPlan
 milestone?: string
 milestones?: Milestone[]
 warning?: ProjectedWarning | string
}

export type PlanPatch = {
 workload_minutes?: number | null
 appetite_minutes?: number | null
 batch?: string | null
 start?: string | null
 target_day?: string | null
}

export type DetailChange = {
 state?: string
 text?: string
 plan?: PlanPatch | null
 milestone_id?: string | null
 milestones?: Milestone[]
}

export type DetailSaveState = {
 busy: boolean
 pendingPublish: boolean
 error?: string
 code?: string
}

export type MenuAction = {
 id: string
 label: string
 icon: MapIconName
 disabled?: boolean
 // Stands below a line of its own.
 apart?: boolean
 run?: () => void
}

function validTaipeiDay(value: string) {
 if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
 const date = new Date(value)
 return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value
}

export function ProductMapMenu({ x, y, actions, close }: {
 x: number
 y: number
 actions: MenuAction[]
 close: (restoreFocus?: boolean) => void
}) {
 const mt = useMapT()
 return <MapMenu away x={x} y={y} aria-label={mt('outline.cardActions')} className="product-map-menu" onClose={close}>
  {actions.map((action, index) => <Fragment key={action.id}>{action.apart && <MapMenuDivider />}<MapMenuItem autoFocus={index === 0}
   data-action={action.id}
   icon={action.icon}
   disabled={action.disabled || !action.run}
   onClick={() => { close(false); action.run?.() }}>{action.label}</MapMenuItem></Fragment>)}
 </MapMenu>
}

export function ProductMapDetail({
 item, parents, parentIds, allOutcomes, ownerMilestones, progress, statusSummary,
 workloadInfo, knownBatches, batchSettings, readonly, initialField, fieldNonce,
 saveState, dirtyRef, onSave, onToggleParent, onRetryPublish, onRefresh, onOpenBatchSettings, onClearError, onClose, chips, relations, treeActions, backLink, onHold,
}: {
 item: DetailItem
 parents: string[]
 parentIds: string[]
 allOutcomes: { id: string; text: string }[]
 ownerMilestones: Milestone[]
 progress: (id: string) => { color: string; title: string }[]
 statusSummary: { color: string; title: string }[]
 workloadInfo: WorkloadInfo
 knownBatches: string[]
 batchSettings?: BatchSettings
 readonly: boolean
 initialField?: string
 fieldNonce: number
 saveState: DetailSaveState
 dirtyRef: { current: boolean }
 onSave: (change: DetailChange) => Promise<boolean>
 onToggleParent: (outcomeId: string, linked: boolean) => Promise<boolean>
 onRetryPublish: () => void
 onRefresh: () => void
 onOpenBatchSettings?: () => void
 onClearError: () => void
 onClose: () => void
 chips?: ReactNode
 relations?: ReactNode
 treeActions?: ReactNode
 backLink?: ReactNode
 onHold?: (held: boolean) => void
}) {
 const mt = useMapT()
 const locale = useMapLocale()
 const cardType = normalizeCardType(item.cardType)
 const isBet = cardType === 'bet'
 const isOutcome = cardType === 'outcome'
 const isSliceLike = cardType === 'slice' || cardType === 'sub-slice'
 const currentTarget = item.plan?.target_day ?? item.plan?.end ?? ''
 const currentAppetite = item.plan?.appetite_minutes ?? item.plan?.workload_minutes
 const currentBatch = item.plan?.batch ?? ''

 const batchCapacity = batchSettings
  ? Math.round((batchSettings.length_days * batchSettings.working_days_per_week / 7) * batchSettings.daily_minutes)
  : 1200
 const workloadMax = batchSettings?.daily_minutes ?? 240
 const appetiteMax = Math.max(60, 2 * batchCapacity)

 const resolveField = (req?: string) => {
  if (req !== 'plan') return req ?? ''
  if (isBet) return 'range'
  if (isOutcome) return 'target'
  return 'workload'
 }

 const [field, setField] = useState(() => resolveField(initialField))
 const [text, setText] = useState(item.text)
 const [batchText, setBatchText] = useState('')
 const [startText, setStartText] = useState(() => item.plan?.start ?? '')
 const [targetText, setTargetText] = useState(() => currentTarget)
 const [milestone, setMilestone] = useState(item.milestone ?? '')
 const [name, setName] = useState('')
 const [day, setDay] = useState('')
 const [activeMilestone, setActiveMilestone] = useState<Milestone | undefined>()
 const [localError, setLocalError] = useState('')
 const [invalidField, setInvalidField] = useState('')
 const [failedRetry, setFailedRetry] = useState<{ field: string; change: DetailChange; closeOnOk?: boolean } | null>(null)

 const composingRef = useRef(false)
 const cancelingRef = useRef(false)
 const panelRef = useRef<HTMLElement>(null)
 const titleAreaRef = useRef<HTMLTextAreaElement>(null)
 const locked = readonly || saveState.pendingPublish

 const syncTitleHeight = (area?: HTMLTextAreaElement | null) => {
  if (!area) return
  area.style.height = 'auto'
  area.style.height = `${Math.max(36, area.scrollHeight)}px`
 }

 useEffect(() => {
  if (!fieldNonce) return
  setLocalError('')
  setInvalidField('')
  setFailedRetry(null)
  if (readonly) { setField(''); return }
  const nextField = resolveField(initialField)
  if (nextField === 'text') {
   if (field !== 'text' || text === item.text) setText(item.text)
   setField('text')
   requestAnimationFrame(() => {
    const area = titleAreaRef.current
    area?.focus()
    syncTitleHeight(area)
   })
  } else if (nextField === 'batch') {
   setBatchText('')
   setField('batch')
  } else if (nextField === 'range') {
   setStartText(item.plan?.start ?? '')
   setTargetText(currentTarget)
   setField('range')
   requestAnimationFrame(() => panelRef.current?.querySelector<HTMLInputElement>('[data-field="date-range"]')?.focus())
  } else if (nextField === 'target') {
   setTargetText(item.plan?.target_day ?? '')
   setField('target')
   requestAnimationFrame(() => panelRef.current?.querySelector<HTMLInputElement>('[data-field="target-day"]')?.focus())
  } else if (nextField === 'workload' || nextField === 'appetite' || nextField === 'assignment' || nextField === 'parents') {
   setField(nextField)
   if (nextField === 'workload') {
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLInputElement>('[data-field="workload"]')?.focus())
   } else if (nextField === 'appetite') {
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLInputElement>('[data-field="appetite"]')?.focus())
   }
  } else if (nextField === 'milestones') {
   if (field !== 'milestones') {
    setActiveMilestone(undefined)
    setName('')
    setDay('')
   }
   setField('milestones')
  } else if (!nextField) {
   setField('')
  }
 }, [fieldNonce, initialField, readonly])

 useEffect(() => {
  if (field !== 'text') setText(item.text)
  if (field !== 'range') setStartText(item.plan?.start ?? '')
  if (field !== 'range' && field !== 'target') setTargetText(isBet ? currentTarget : (item.plan?.target_day ?? ''))
  if (field !== 'assignment') setMilestone(item.milestone ?? '')
 }, [item.text, item.plan, item.milestone, field, isBet, currentTarget])

 useEffect(() => {
  if (field === 'text') syncTitleHeight(titleAreaRef.current)
 }, [field, text])

 // Outside mousedown closes property popover (discarding un-committed draft unless saving failed).
 useEffect(() => {
  if (!field || field === 'text' || field === 'milestones') return
  const handleOutside = (event: MouseEvent) => {
   const target = event.target as HTMLElement | null
   if (target?.closest('.map-detail-pill-anchor') || target?.closest('.map-detail-popover')) return
   const active = document.activeElement
   if (active instanceof HTMLElement && active.matches('.map-slider-number')) active.blur()
   setLocalError('')
   setInvalidField('')
   setFailedRetry(null)
   onClearError()
   setField('')
  }
  document.addEventListener('mousedown', handleOutside)
  return () => document.removeEventListener('mousedown', handleOutside)
 }, [field, onClearError])

 const hasMilestoneChanges = field === 'milestones' && (
  name.trim() !== (activeMilestone?.name ?? '') ||
  day.trim() !== (activeMilestone?.target_day ?? '')
 )
 dirtyRef.current = Boolean(
  saveState.pendingPublish ||
  (field === 'text' && text !== item.text) ||
  hasMilestoneChanges,
 )
 // An open title edit counts before anything is typed: switching the view would close it under the cursor.
 const held = field === 'text' || dirtyRef.current
 useEffect(() => { onHold?.(held) }, [held])
 useEffect(() => () => onHold?.(false), [])

 const commitChange = async (targetField: string, change: DetailChange, closeOnOk = false): Promise<boolean> => {
  setLocalError('')
  setInvalidField('')
  onClearError()
  const ok = await onSave(change)
  if (ok) {
   setFailedRetry(null)
   if (closeOnOk) setField('')
   return true
  }
  setInvalidField(targetField)
  setFailedRetry({ field: targetField, change, closeOnOk })
  return false
 }

 const openPopover = (targetField: string) => {
  if (locked) return
  setLocalError('')
  setInvalidField('')
  setFailedRetry(null)
  onClearError()
  if (targetField === 'batch') setBatchText('')
  if (targetField === 'range') {
   setStartText(item.plan?.start ?? '')
   setTargetText(currentTarget)
  }
  if (targetField === 'target') setTargetText(item.plan?.target_day ?? '')
  setField(field === targetField ? '' : targetField)
 }

 const editMilestone = (value?: Milestone) => {
  if (locked || saveState.busy) return
  setLocalError('')
  setInvalidField('')
  setFailedRetry(null)
  onClearError()
  setActiveMilestone(value)
  setName(value?.name ?? '')
  setDay(value?.target_day ?? '')
  setField('milestones')
 }

 const submitText = async () => {
  if (cancelingRef.current) { cancelingRef.current = false; return }
  if (readonly) { setField(''); return }
  if (!text.trim()) {
   if (text !== item.text) {
    setLocalError(mt('error.invalid-text'))
    setInvalidField('text')
   } else {
    setField('')
   }
   return
  }
  if (text === item.text) {
   setLocalError('')
   setInvalidField('')
   setFailedRetry(null)
   setField('')
   return
  }
  await commitChange('text', { text }, true)
 }

 const submitBatch = async (nextBatch: string | null) => {
  if (locked) return
  const trimmed = nextBatch?.trim() ?? ''
  if (currentBatch === trimmed) {
   setLocalError('')
   setFailedRetry(null)
   onClearError()
   setField('')
   return
  }
  await commitChange('batch', { plan: { batch: trimmed || null } }, true)
 }

 const commitBetRange = async (startRaw: string, targetRaw: string) => {
  if (locked) return
  const start = startRaw.trim()
  const target = targetRaw.trim()
  if (!validTaipeiDay(start)) {
   setLocalError(mt('detail.startInvalid'))
   setInvalidField('range')
   return
  }
  if (!validTaipeiDay(target)) {
   setLocalError(mt('detail.targetInvalid'))
   setInvalidField('range')
   return
  }
  if (target < start) {
   setLocalError(mt('detail.targetBeforeStart'))
   setInvalidField('range')
   return
  }
  if (start === (item.plan?.start ?? '') && target === currentTarget) {
   setLocalError('')
   setField('')
   return
  }
  await commitChange('range', { plan: { start, target_day: target } }, true)
 }

 const commitOutcomeTarget = async (targetRaw: string) => {
  if (locked) return
  const target = targetRaw.trim()
  if (!validTaipeiDay(target)) {
   setLocalError(mt('detail.targetInvalid'))
   setInvalidField('target')
   return
  }
  if (target === (item.plan?.target_day ?? '')) {
   setLocalError('')
   setField('')
   return
  }
  await commitChange('target', { plan: { target_day: target } }, true)
 }

 const submitMilestone = async (event: FormEvent) => {
  event.preventDefault()
  if (locked || saveState.busy) return
  const trimmed = name.trim()
  if (!trimmed) {
   setLocalError(mt('detail.milestoneNameInvalid'))
   setInvalidField('milestone-name')
   panelRef.current?.querySelector<HTMLInputElement>('[data-field="milestone-name"]')?.focus()
   return
  }
  const trimmedDay = day.trim()
  if (trimmedDay && !validTaipeiDay(trimmedDay)) {
   setLocalError(mt('detail.targetInvalid'))
   setInvalidField('milestone-day')
   panelRef.current?.querySelector<HTMLInputElement>('[data-field="milestone-day"]')?.focus()
   return
  }
  const next: Milestone = {
   id: activeMilestone?.id ?? `milestone-${crypto.randomUUID()}`,
   name: trimmed,
   ...(trimmedDay ? { target_day: trimmedDay } : {}),
  }
  const updated = activeMilestone
   ? (item.milestones ?? []).map(row => row.id === next.id ? next : row)
   : [...(item.milestones ?? []), next]
  await commitChange('milestones', { milestones: updated }, true)
 }

 const moveMilestone = async (index: number, delta: -1 | 1) => {
  if (locked || saveState.busy || !item.milestones) return
  const next = [...item.milestones]
  const target = index + delta
  if (target < 0 || target >= next.length) return
  ;[next[index], next[target]] = [next[target], next[index]]
  await commitChange('milestones', { milestones: next }, false)
 }

 const removeMilestone = async (id: string) => {
  if (locked || saveState.busy || !item.milestones) return
  await commitChange('milestones', { milestones: item.milestones.filter(row => row.id !== id) }, false)
 }

 const discardCurrentDraft = (restorePanelFocus = false) => {
  cancelingRef.current = false
  setLocalError('')
  setInvalidField('')
  setFailedRetry(null)
  onClearError()
  setText(item.text)
  setBatchText('')
  setStartText(item.plan?.start ?? '')
  setTargetText(isBet ? currentTarget : (item.plan?.target_day ?? ''))
  setMilestone(item.milestone ?? '')
  setName('')
  setDay('')
  setActiveMilestone(undefined)
  setField('')
  if (restorePanelFocus) requestAnimationFrame(() => panelRef.current?.focus())
 }

 const assignedMilestone = ownerMilestones.find(value => value.id === item.milestone)
 const alertText = localError || saveState.error
 const warningText = formatWarningInfo(item.warning, locale)
 const assignmentChoices = [...ownerMilestones, { id: '', name: mt('detail.unassignedShort') }]
 const partsLine = item.parts?.length ? partsWords(item.parts) : undefined
 const workloadSummary = formatWorkloadDisplay(workloadInfo, cardType, locale)
 const existingBatches = [...new Set([...knownBatches, ...(currentBatch ? [currentBatch] : [])])]

 const renderFieldError = (targetField: string): ReactNode => {
  const activeError = (invalidField === targetField && localError) || (failedRetry?.field === targetField ? saveState.error : '')
  if (!activeError) return null
  return (
   <div role="alert" className="map-field-error">
    <span>{activeError}</span>
    {failedRetry?.field === targetField && (
     <MapButton size="sm" variant="ghost" disabled={saveState.busy} onClick={() => {
      void commitChange(failedRetry.field, failedRetry.change, failedRetry.closeOnOk)
     }}>
      {mt('detail.retry')}
     </MapButton>
    )}
   </div>
  )
 }

 return <MapPanel ref={panelRef} aria-label={mt('detail.aria')} className="product-map-detail" onKeyDown={event => {
  if (event.key === 'Escape' && !field && !event.defaultPrevented && !event.nativeEvent.isComposing) {
   event.stopPropagation()
   onClose()
  }
 }}>
  <MapPanelHeader
   className="product-map-detail-header"
   title={
    <div className="product-map-detail-meta">
     <MapTypeIcon type={cardType} label={cardTypeLabel(cardType, locale)} showLabel className="product-map-detail-type" />
     <SharedParentsBadge parents={parents} />
     {chips}
    </div>
   }
   actions={
    <MapButton variant="ghost" icon="close" className="map-control-icon" aria-label={mt('detail.closeAria')}
     onMouseDown={() => { if (field === 'text') cancelingRef.current = true }}
     onClick={onClose} />
   }
  />

  {backLink}

  {warningText && <p role="alert" className="product-map-warning">⚠ {warningText}</p>}

  {field === 'text' && !readonly
   ? <div className="product-map-detail-text-edit">
      <div className="product-map-detail-title-edit">
       <MapTextArea
        ref={titleAreaRef}
        autoFocus
        rows={1}
        className="product-map-detail-title-input"
        aria-label={mt('detail.cardTextAria')}
        aria-invalid={saveState.code === 'invalid-text' || invalidField === 'text' || undefined}
        disabled={saveState.busy || saveState.pendingPublish}
        value={text}
        onChange={event => {
         setLocalError('')
         setInvalidField('')
         setFailedRetry(null)
         if (saveState.error) onClearError()
         setText(event.currentTarget.value)
        }}
        onCompositionStart={() => { composingRef.current = true }}
        onCompositionEnd={() => { composingRef.current = false }}
        onBlur={() => {
         if (!cancelingRef.current && !saveState.error) void submitText()
        }}
        onKeyDown={event => {
         if (event.nativeEvent.isComposing || composingRef.current || event.keyCode === 229) return
         if (event.key === 'Escape') {
          event.stopPropagation()
          cancelingRef.current = true
          discardCurrentDraft(true)
          return
         }
         if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault()
          void submitText()
         }
        }}
       />
       <MapButton
        variant="ghost"
        size="sm"
        icon="close"
        className="product-map-detail-title-cancel"
        aria-label={mt('detail.discardAria')}
        title={mt('detail.discard')}
        onMouseDown={e => {
         e.preventDefault()
         cancelingRef.current = true
        }}
        onClick={() => discardCurrentDraft(true)}
       />
      </div>
      {renderFieldError('text')}
     </div>
   : readonly
    ? <h2 className="product-map-detail-title">{item.text}</h2>
    : <MapButton variant="ghost" className="product-map-detail-title" disabled={saveState.busy || saveState.pendingPublish}
       onClick={() => {
        setLocalError('')
        setInvalidField('')
        setFailedRetry(null)
        onClearError()
        setText(item.text)
        setField('text')
        requestAnimationFrame(() => {
         const area = titleAreaRef.current
         area?.focus()
         syncTitleHeight(area)
        })
       }}>{item.text}</MapButton>}

  <section aria-label={mt('detail.properties')}>
   <h3>{mt('detail.properties')}</h3>
   <span className="map-status-summary"><StatusRing segments={statusSummary} /></span>
   {item.rank !== undefined && <span className="ia-field-hint">{mt('card.order', { rank: item.rank })}{partsLine && ` · ${mt(partsLine[0], partsLine[1])}`}</span>}
   <AppetiteBar info={workloadInfo} large />
   {!item.hasChildren && <label>{mt('status.label')} <select value={item.state === 'in-progress' ? 'in-progress' : item.state === 'agent-observed' || item.state === 'waiting' ? 'waiting' : item.state === 'person-observed' || item.state === 'evidence-observed' || item.state === 'done' ? 'done' : 'not-started'} disabled={locked || saveState.busy} onChange={event => { void commitChange('status', { state: event.currentTarget.value }) }}>
    <option value="not-started">{mt('status.notStarted')}</option><option value="in-progress">{mt('status.inProgress')}</option><option value="waiting">{mt('status.waiting')}</option><option value="done">{mt('status.done')}</option>
   </select></label>}
   {item.state === 'evidence-observed' && <span className="ia-field-hint">{mt('state.evidence-observed')}</span>}
   {!item.hasChildren && (item.state === 'agent-observed' || item.state === 'waiting') && <MapButton size="sm" variant="primary" data-testid="product-map.detail-confirm"
    disabled={locked || saveState.busy} onClick={() => { void commitChange('status', { state: 'person-observed' }) }}>{mt('detail.confirmDone')}</MapButton>}
   <div className="product-map-detail-pills">
    {isSliceLike && <>
     <div className="map-detail-pill-anchor">
      <MapPill icon="workload" disabled={locked} aria-pressed={field === 'workload'} aria-expanded={field === 'workload'} onClick={() => openPopover('workload')}>
       {item.plan?.workload_minutes ? mt('detail.workloadPill', { minutes: item.plan.workload_minutes }) : mt('detail.setWorkload')}
      </MapPill>
      {field === 'workload' && !readonly && (
       <MapPopover aria-label={mt('detail.workloadFormAria')} className="map-detail-popover" onClose={() => discardCurrentDraft(true)}>
        <MapSlider
         value={item.plan?.workload_minutes}
         min={5}
         max={workloadMax}
         step={5}
         minValid={1}
         label={mt('detail.workloadLabel')}
         dataField="workload"
         disabled={readonly}
         error={failedRetry?.field === 'workload' ? saveState.error : undefined}
         onRetry={failedRetry?.field === 'workload' ? () => { void commitChange('workload', failedRetry.change, false) } : undefined}
         onClear={item.plan?.workload_minutes !== undefined ? () => {
          void commitChange('workload', { plan: { workload_minutes: null } }, true)
         } : undefined}
         onCommit={next => commitChange('workload', { plan: { workload_minutes: next } }, false)}
        />
       </MapPopover>
      )}
     </div>

     <div className="map-detail-pill-anchor">
      <MapPill icon="batch" disabled={locked} aria-pressed={field === 'batch'} aria-expanded={field === 'batch'} onClick={() => openPopover('batch')}>
       {currentBatch ? mt('detail.batchPill', { batch: currentBatch }) : mt('detail.addBatch')}
      </MapPill>
      {field === 'batch' && !readonly && (
       <MapPopover aria-label={mt('detail.batchSelectAria')} className="map-detail-popover" onClose={() => discardCurrentDraft(true)}>
        <div role="group" aria-label={mt('detail.batchSelectAria')} className="ia-assignment-options">
         <MapButton disabled={locked || saveState.busy} className="ia-assignment-option" aria-pressed={!currentBatch}
          onClick={() => { void submitBatch(null) }}>
          <span className="ia-assignment-choice-label"><MapTypeIcon type="slice" /> {mt('detail.noBatch')}</span>
          {!currentBatch && <span aria-hidden="true" className="map-menu-check">✓</span>}
         </MapButton>
         {existingBatches.map(choice => (
          <MapButton key={choice} disabled={locked || saveState.busy} className="ia-assignment-option" aria-pressed={currentBatch === choice}
           onClick={() => { void submitBatch(choice) }}>
           <span className="ia-assignment-choice-label">{choice}</span>
           {currentBatch === choice && <span aria-hidden="true" className="map-menu-check">✓</span>}
          </MapButton>
         ))}
        </div>
        <form aria-label={mt('detail.customBatchAria')} noValidate onSubmit={event => {
         event.preventDefault()
         if (!batchText.trim()) {
          setLocalError(mt('detail.batchEmptyError'))
          setInvalidField('batch')
          return
         }
         void submitBatch(batchText.trim())
        }}>
         <MapInput data-field="batch" type="text" placeholder={mt('detail.newBatchPlaceholder')} disabled={locked || saveState.busy} value={batchText}
          aria-label={mt('detail.customBatchLabel')}
          aria-invalid={invalidField === 'batch' || saveState.code === 'invalid-batch' || undefined}
          onChange={event => {
           setLocalError('')
           setInvalidField('')
           setFailedRetry(null)
           if (saveState.error) onClearError()
           setBatchText(event.currentTarget.value)
          }} />
        </form>
        {renderFieldError('batch')}
        {onOpenBatchSettings && (
         <div className="map-detail-popover-foot">
          <MapButton size="sm" variant="ghost" icon="batch" onClick={() => { setField(''); onOpenBatchSettings() }}>
           {mt('detail.openBatchPanel')}
          </MapButton>
         </div>
        )}
       </MapPopover>
      )}
     </div>
    </>}

    {isBet && <>
     <div className="map-detail-pill-anchor">
      <MapPill icon="schedule" disabled={locked} aria-pressed={field === 'range'} aria-expanded={field === 'range'} onClick={() => openPopover('range')}>
       {item.plan?.start && currentTarget ? mt('detail.rangePill', { start: item.plan.start, target: currentTarget }) : mt('detail.setRange')}
      </MapPill>
      {field === 'range' && !readonly && (
       <MapPopover aria-label={mt('detail.rangeFormAria')} className="map-detail-popover map-detail-popover-wide" onClose={() => discardCurrentDraft(true)}>
        <MapDateRangePicker
         start={startText}
         target={targetText}
         invalid={invalidField === 'range' || saveState.code === 'invalid-start' || saveState.code === 'invalid-target_day'}
         disabled={locked || saveState.busy}
         onClearError={() => { setLocalError(''); setInvalidField(''); setFailedRetry(null); if (saveState.error) onClearError() }}
         onChange={(nextStart, nextTarget) => { setStartText(nextStart); setTargetText(nextTarget) }}
         onCommit={(nextStart, nextTarget) => { void commitBetRange(nextStart, nextTarget) }}
        />
        <div className="map-detail-popover-foot">
         <small className="ia-field-hint">{mt('detail.rangeHint')}</small>
         {(item.plan?.start || currentTarget) && (
          <MapButton size="sm" variant="ghost" disabled={locked || saveState.busy} onClick={() => {
           void commitChange('range', { plan: { start: null, target_day: null } }, true)
          }}>{mt('detail.clearValue')}</MapButton>
         )}
        </div>
        {renderFieldError('range')}
       </MapPopover>
      )}
     </div>

     <div className="map-detail-pill-anchor">
      <MapPill icon="workload" disabled={locked} aria-pressed={field === 'appetite'} aria-expanded={field === 'appetite'}
       data-over-appetite={workloadSummary.over ? 'true' : undefined}
       onClick={() => openPopover('appetite')}>
       {currentAppetite !== undefined ? mt('detail.appetitePill', { summary: workloadSummary.text }) : mt('detail.setAppetite')}
      </MapPill>
      {field === 'appetite' && !readonly && (
       <MapPopover aria-label={mt('detail.appetiteFormAria')} className="map-detail-popover" onClose={() => discardCurrentDraft(true)}>
        <MapSlider
         value={currentAppetite}
         min={30}
         max={appetiteMax}
         step={30}
         minValid={1}
         label={mt('detail.appetiteLabel')}
         dataField="appetite"
         markValue={workloadInfo.kind === 'rollup' ? workloadInfo.sum : undefined}
         overMarkText={workloadInfo.kind === 'rollup' && workloadInfo.sum > 0 ? mt('detail.sliderOverMarkWarning', { sum: workloadInfo.sum }) : undefined}
         disabled={readonly}
         error={failedRetry?.field === 'appetite' ? saveState.error : undefined}
         onRetry={failedRetry?.field === 'appetite' ? () => { void commitChange('appetite', failedRetry.change, false) } : undefined}
         onClear={currentAppetite !== undefined ? () => {
          void commitChange('appetite', { plan: { appetite_minutes: null } }, true)
         } : undefined}
         onCommit={next => commitChange('appetite', { plan: { appetite_minutes: next } }, false)}
        />
       </MapPopover>
      )}
     </div>
    </>}

    {isOutcome && <>
     <div className="map-detail-pill-anchor">
      <MapPill icon="schedule" disabled={locked} aria-pressed={field === 'target'} aria-expanded={field === 'target'} onClick={() => openPopover('target')}>
       {item.plan?.target_day ? mt('detail.targetPill', { day: item.plan.target_day }) : mt('detail.setTarget')}
      </MapPill>
      {field === 'target' && !readonly && (
       <MapPopover aria-label={mt('detail.targetFormAria')} className="map-detail-popover map-detail-popover-wide" onClose={() => discardCurrentDraft(true)}>
        <MapDatePicker
         dataField="target-day"
         label={mt('detail.targetLabel')}
         value={targetText}
         invalid={invalidField === 'target' || saveState.code === 'invalid-target_day'}
         disabled={locked || saveState.busy}
         onClearError={() => { setLocalError(''); setInvalidField(''); setFailedRetry(null); if (saveState.error) onClearError() }}
         onChange={setTargetText}
         onCommit={nextDay => { void commitOutcomeTarget(nextDay) }}
        />
        <div className="map-detail-popover-foot">
         <small className="ia-field-hint">{mt('detail.targetHint')}</small>
         {item.plan?.target_day && (
          <MapButton size="sm" variant="ghost" disabled={locked || saveState.busy} onClick={() => {
           void commitChange('target', { plan: { target_day: null } }, true)
          }}>{mt('detail.clearValue')}</MapButton>
         )}
        </div>
        {renderFieldError('target')}
       </MapPopover>
      )}
     </div>

     <div className="map-detail-pill-anchor">
      <MapPill icon="workload" disabled={locked} aria-pressed={field === 'appetite'} aria-expanded={field === 'appetite'}
       data-over-appetite={workloadSummary.over ? 'true' : undefined}
       onClick={() => openPopover('appetite')}>
       {currentAppetite !== undefined ? mt('detail.appetitePill', { summary: workloadSummary.text }) : mt('detail.setAppetite')}
      </MapPill>
      {field === 'appetite' && !readonly && (
       <MapPopover aria-label={mt('detail.appetiteFormAria')} className="map-detail-popover" onClose={() => discardCurrentDraft(true)}>
        <MapSlider
         value={currentAppetite}
         min={30}
         max={appetiteMax}
         step={30}
         minValid={1}
         label={mt('detail.appetiteLabel')}
         dataField="appetite"
         markValue={workloadInfo.kind === 'rollup' ? workloadInfo.sum : undefined}
         overMarkText={workloadInfo.kind === 'rollup' && workloadInfo.sum > 0 ? mt('detail.sliderOverMarkWarning', { sum: workloadInfo.sum }) : undefined}
         disabled={readonly}
         error={failedRetry?.field === 'appetite' ? saveState.error : undefined}
         onRetry={failedRetry?.field === 'appetite' ? () => { void commitChange('appetite', failedRetry.change, false) } : undefined}
         onClear={currentAppetite !== undefined ? () => {
          void commitChange('appetite', { plan: { appetite_minutes: null } }, true)
         } : undefined}
         onCommit={next => commitChange('appetite', { plan: { appetite_minutes: next } }, false)}
        />
       </MapPopover>
      )}
     </div>
    </>}

    {cardType === 'slice' && (
     <div className="map-detail-pill-anchor">
      <MapPill icon="milestone" disabled={locked} aria-pressed={field === 'assignment'} aria-expanded={field === 'assignment'}
       onClick={() => openPopover('assignment')}>
       {assignedMilestone
        ? mt('detail.milestonePill', { name: assignedMilestone.name })
        : item.milestone
         ? mt('detail.milestonePill', { name: mt('detail.milestoneMissing') })
         : mt('detail.addMilestonePill')}
      </MapPill>
      {field === 'assignment' && !readonly && (
       <MapPopover aria-label={mt('detail.milestoneSelectAria')} className="map-detail-popover" onClose={() => discardCurrentDraft(true)}>
        <div role="group" aria-label={mt('detail.milestoneSelectAria')} className="ia-assignment-options"
         onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
          const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
          if (current < 0) return
          event.preventDefault()
          const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
          buttons[next]?.focus()
         }}>
         {item.milestone && !assignedMilestone && <p role="alert" className="product-map-warning">{mt('detail.milestoneMissingWarning')}</p>}
         {assignmentChoices.map((value, index) => (
          <MapButton key={value.id || 'unassigned'} autoFocus={index === 0} disabled={locked || saveState.busy}
           className="ia-assignment-option"
           aria-pressed={milestone === value.id}
           onClick={() => {
            if ((item.milestone ?? '') === value.id) {
             setLocalError('')
             setFailedRetry(null)
             onClearError()
             setField('')
             return
            }
            const previous = milestone
            setMilestone(value.id)
            void commitChange('assignment', { milestone_id: value.id || null }, true).then(ok => {
             if (!ok) setMilestone(previous)
            })
           }}>
           <span className="ia-assignment-choice-label"><MapTypeIcon type={value.id ? 'milestone' : 'slice'} /> {value.name}</span>
           {milestone === value.id && <span aria-hidden="true" className="map-menu-check">✓</span>}
          </MapButton>
         ))}
        </div>
        {renderFieldError('assignment')}
       </MapPopover>
      )}
     </div>
    )}

    {isBet && (
     <div className="map-detail-pill-anchor">
      <MapPill icon="parents" disabled={locked} aria-pressed={field === 'parents'} aria-expanded={field === 'parents'}
       onClick={() => openPopover('parents')}>
       {mt('detail.parentsPill', { parents: parents.length ? parents.join(mt('sharedParents.separator')) : mt('detail.unassignedShort') })}
      </MapPill>
      {field === 'parents' && !readonly && (
       <MapPopover aria-label={mt('detail.parentsAria')} className="map-detail-popover" onClose={() => discardCurrentDraft(true)}>
        <div className="product-map-detail-parents" role="group" aria-label={mt('detail.parentsAria')}>
         {allOutcomes.map((outcome, index) => {
          const checked = parentIds.includes(outcome.id)
          const isLast = checked && parentIds.length <= 1
          return <MapRow key={outcome.id} selected={checked} disabled={locked || saveState.busy} className="ia-parent-toggle-row">
           <MapButton autoFocus={index === 0}
            role="switch" aria-checked={checked} disabled={locked || saveState.busy}
            className="ia-parent-toggle"
            onClick={() => {
             if (isLast) {
              setLocalError(mt('detail.parentsMinOne'))
              setInvalidField('parents')
              return
             }
             setLocalError('')
             setInvalidField('')
             onClearError()
             void onToggleParent(outcome.id, !checked)
            }}>
            <span className="ia-check-box" aria-hidden="true">{checked ? '✓' : ''}</span>
            <span>{outcome.text}</span>
           </MapButton>
          </MapRow>
         })}
        </div>
        {renderFieldError('parents')}
       </MapPopover>
      )}
     </div>
    )}
   </div>

   {(isBet || isOutcome) && workloadSummary.over && (
    <p role="alert" className="product-map-warning ia-appetite-warning">⚠ {workloadSummary.full}</p>
   )}
  </section>

  {relations}

  {treeActions}

  {isBet && <section aria-label={mt('detail.milestonesSection')}>
   <div className="product-map-detail-section-title">
    <h3>{mt('detail.milestonesSection')}</h3>
    {!readonly && <MapButton size="sm" icon="milestone" disabled={locked || saveState.busy} onClick={() => editMilestone()}>{mt('detail.addMilestone')}</MapButton>}
   </div>
   <div className="product-map-detail-milestones">
    {(item.milestones ?? []).length === 0 && <MapEmpty text={mt('detail.noMilestonesYet')} className="ia-empty-hint" />}
    {(item.milestones ?? []).map((value, index, list) => {
     const segments = progress(value.id)
     return <MapRow className="product-map-detail-milestone-row" key={value.id} disabled={locked}>
      <div className="product-map-detail-milestone-info">
       <div className="product-map-detail-milestone-head">
        <span className="product-map-milestone-title"><MapTypeIcon type="milestone" className="product-map-milestone-icon" /> {value.name}</span>
        {value.target_day && <small>{value.target_day}</small>}
       </div>
       <div className="product-map-detail-milestone-progress">
        <StatusBar segments={segments} />
       </div>
      </div>
      {!readonly && <div className="product-map-detail-milestone-actions">
       <MapButton size="sm" aria-label={mt('detail.milestoneEditAria', { name: value.name })} disabled={locked || saveState.busy} onClick={() => editMilestone(value)}>{mt('detail.edit')}</MapButton>
       <MapButton size="sm" aria-label={mt('detail.milestoneUpAria', { name: value.name })} disabled={locked || saveState.busy || index === 0} onClick={() => { void moveMilestone(index, -1) }}>{mt('detail.moveUp')}</MapButton>
       <MapButton size="sm" aria-label={mt('detail.milestoneDownAria', { name: value.name })} disabled={locked || saveState.busy || index === list.length - 1} onClick={() => { void moveMilestone(index, 1) }}>{mt('detail.moveDown')}</MapButton>
       <MapButton size="sm" aria-label={mt('detail.milestoneRemoveAria', { name: value.name })} disabled={locked || saveState.busy} onClick={() => { void removeMilestone(value.id) }}>{mt('detail.remove')}</MapButton>
      </div>}
     </MapRow>
    })}
   </div>
   {field === 'milestones' && !readonly && <form aria-label={activeMilestone ? mt('detail.editMilestone') : mt('detail.addMilestone')} noValidate onSubmit={submitMilestone}
    onKeyDown={event => {
     if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.stopPropagation()
      discardCurrentDraft()
     }
    }}>
    <label>{mt('detail.milestoneName')}
     <MapInput autoFocus data-field="milestone-name" required disabled={locked || saveState.busy} value={name}
      aria-invalid={invalidField === 'milestone-name' || undefined}
      onChange={event => { setLocalError(''); setInvalidField(''); if (saveState.error) onClearError(); setName(event.currentTarget.value) }} />
    </label>
    <div>{mt('detail.targetLabel')}
     <MapDatePicker dataField="milestone-day" label={mt('detail.targetLabel')} disabled={locked || saveState.busy} value={day}
      invalid={invalidField === 'milestone-day'}
      onChange={next => { setLocalError(''); setInvalidField(''); if (saveState.error) onClearError(); setDay(next) }} />
    </div>
    <small className="ia-field-hint">{mt('detail.milestoneDayHint')}</small>
    <div className="product-map-detail-buttons">
     <MapButton type="submit" variant="primary" disabled={locked || saveState.busy}>{activeMilestone ? mt('detail.apply') : mt('outline.addConfirm')}</MapButton>
     <MapButton disabled={saveState.busy} onClick={() => { setLocalError(''); setInvalidField(''); onClearError(); setField('') }}>{mt('outline.cancel')}</MapButton>
    </div>
   </form>}
  </section>}

  {saveState.pendingPublish && <div role="alert" className="product-map-detail-alert">
   <span>{mt('detail.pendingPublish')}</span>
   <MapButton size="sm" disabled={saveState.busy} onClick={onRetryPublish}>{mt('detail.retryPublish')}</MapButton>
  </div>}
  {!saveState.pendingPublish && !failedRetry && alertText && <div role="alert" className="product-map-detail-alert">
   <span>{alertText}</span>
   {saveState.code === 'conflict' && <div className="product-map-detail-buttons">
    <MapButton size="sm" disabled={saveState.busy} onClick={() => { onClearError(); onRefresh() }}>{mt('detail.refreshLatest')}</MapButton>
    <MapButton size="sm" disabled={saveState.busy} onClick={() => discardCurrentDraft(true)}>{mt('detail.discard')}</MapButton>
   </div>}
  </div>}
 </MapPanel>
}
