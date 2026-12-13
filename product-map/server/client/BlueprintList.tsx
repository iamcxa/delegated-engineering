import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Chips } from '../../lib/tech-tree.mjs'
import {
 LIST_VIEWS, chainOf, listRows, pathOf, runBatch, undoBatch, viewCounts, viewRows,
 type ListRow, type ListView, type Written,
} from '../../lib/blueprint-list.mjs'
import { t } from '../../lib/product-map-labels.mjs'
import { MapButton } from './ProductMapUI'
import { ProductMapRequestError } from './product-map-api'
import type { TreeModel } from './TechTreeView'

type Props = {
 target: Element
 model: TreeModel
 chips: Record<string, Chips>
 locale: string
 readonly: boolean
 write: (card: string) => Promise<Omit<Written, 'card'>>
 restore: (entry: Written) => Promise<void>
 onShowOnBoard: (card: string) => void
 clearBoardFeedback: () => void
}

type Note = { kind: 'ok' | 'error'; outcome: string; text: string; card?: string; n?: number; m?: number; undo?: () => void }
// A result is shown once every card it wrote renders the state it wrote (card id, state).
type Pending = { note: Note; expect: [string, string][] }

const statusTone = { 'not-started': undefined, 'in-progress': 'wip', waiting: 'waiting', done: 'done' } as const
const statusKey = { 'not-started': 'status.notStarted', 'in-progress': 'status.inProgress', waiting: 'status.waiting', done: 'status.done' } as const
const NOTE_MS = 8000
// The save or publish refused because the card changed elsewhere (the server's 409 'conflict' for a card revision).
const cardChanged = (error: unknown) => error instanceof ProductMapRequestError && error.code === 'conflict' && error.messageCode === 'conflict'

export function BlueprintList({ target, model, chips, locale, readonly, write, restore, onShowOnBoard, clearBoardFeedback }: Props) {
 const mt = (key: string, values?: Record<string, string | number>) => t(key, values, locale)
 const [view, setView] = useState<ListView>('waiting')
 const [query, setQuery] = useState('')
 const [sel, setSel] = useState<string | null>(null)
 const [picked, setPicked] = useState<Set<string>>(new Set())
 const [gone, setGone] = useState<Set<string>>(new Set())
 const [progress, setProgress] = useState<{ n: number; m: number } | null>(null)
 const [note, setNote] = useState<Note | null>(null)
 const [pending, setPending] = useState<Pending | null>(null)
 const running = useRef(false)
 const timer = useRef<number>(0)
 const listRef = useRef<HTMLDivElement>(null)

 const rows = useMemo(() => listRows(model, chips), [model, chips])
 const byId = useMemo(() => new Map(rows.map(row => [row.id, row])), [rows])
 const stateOf = useMemo(() => new Map(model.cards.map(card => [card.id, card.state])), [model])
 const counts = useMemo(() => viewCounts(rows), [rows])
 const shown = viewRows(rows, view, query)
 // A row confirmed a moment ago stays, dimmed, until the note goes: the list would otherwise jump under the pointer.
 const visible = view === 'waiting'
  ? rows.filter(row => gone.has(row.id) ? viewRows([{ ...row, status: 'waiting' }], view, query).length > 0 : viewRows([row], view, query).length > 0)
  : shown
 const live = visible.filter(row => !gone.has(row.id))
 const selRow = sel ? byId.get(sel) : undefined
 const canConfirm = (row: ListRow | undefined) => Boolean(row && !readonly && row.leaf && row.status === 'waiting' && !gone.has(row.id))
 const name = (id: string) => byId.get(id)?.title ?? id

 useEffect(() => () => window.clearTimeout(timer.current), [])

 const showNote = (next: Note | null) => {
  window.clearTimeout(timer.current)
  setNote(next)
  if (next) {
   clearBoardFeedback()
   timer.current = window.setTimeout(() => { setNote(null); setGone(new Set()) }, NOTE_MS)
  }
 }
 useEffect(() => {
  if (!pending || !pending.expect.every(([card, state]) => stateOf.get(card) === state)) return
  setPending(null)
  showNote(pending.note)
 }, [pending, stateOf])
 const reason = (error: unknown) => cardChanged(error) ? mt('list.changedElsewhere') : error instanceof ProductMapRequestError ? error.localizedMessage(locale) : error instanceof Error ? error.message : String(error)

 async function confirm(ids: string[]) {
  const cards = ids.filter(id => canConfirm(byId.get(id)))
  if (running.current || !cards.length) return
  running.current = true
  showNote(null)
  setGone(new Set())
  setProgress({ n: 0, m: cards.length })
  const result = await runBatch(cards, write, (n, m) => setProgress({ n, m }))
  running.current = false
  setProgress(null)
  setPicked(new Set())
  setGone(new Set(result.written.map(entry => entry.card)))
  const undo = result.written.length ? async () => {
   showNote(null)
   setPending(null)
   running.current = true
   const back = await undoBatch(result.written, restore)
   running.current = false
   setGone(new Set())
   const restoredBack = result.written.filter(entry => back.restored.includes(entry.card)).map(entry => [entry.card, entry.before ?? 'not-started'] as [string, string])
   setPending(back.stopped
    ? { note: { kind: 'error', outcome: 'undo-stopped', card: back.stopped.card, text: mt('list.undoStopped', { name: name(back.stopped.card), reason: reason(back.stopped.error) }) }, expect: restoredBack }
    : { note: { kind: 'ok', outcome: 'undone', n: back.restored.length, text: mt('list.undone', { n: back.restored.length }) }, expect: restoredBack })
  } : undefined
  // The card that stopped the batch may not show its write (its publish or projection failed), so it is not waited for.
  const expect = result.written.filter(entry => entry.card !== result.stopped?.card).map(entry => [entry.card, 'person-observed'] as [string, string])
  const n = result.written.length
  if (result.stopped?.persisted) setPending({ note: { kind: 'error', outcome: 'stopped-published', card: result.stopped.card, n, m: cards.length, text: mt('list.stoppedPublished', { name: name(result.stopped.card), reason: reason(result.stopped.error), n }), undo }, expect })
  else if (result.stopped && cardChanged(result.stopped.error)) setPending({ note: { kind: 'error', outcome: 'conflict', card: result.stopped.card, n, m: cards.length, text: mt('list.conflict', { name: name(result.stopped.card), n, m: cards.length }), undo }, expect })
  else if (result.stopped) setPending({ note: { kind: 'error', outcome: 'stopped', card: result.stopped.card, n, m: cards.length, text: mt('list.stopped', { name: name(result.stopped.card), reason: reason(result.stopped.error), n }), undo }, expect })
  else setPending({ note: { kind: 'ok', outcome: 'confirmed', n, m: cards.length, text: mt('list.confirmed', { n }), undo }, expect })
 }

 const choose = (next: ListView) => { setView(next); setPicked(new Set()); setGone(new Set()) }
 const select = (id: string | null) => setSel(id)
 const open = (id: string) => {
  if (!viewRows([byId.get(id)!], view, query).length) setView('all')
  setSel(id)
  requestAnimationFrame(() => listRef.current?.querySelector(`[data-card="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' }))
 }
 const pickable = view === 'waiting' && !readonly
 const allPicked = pickable && live.length > 0 && live.every(row => picked.has(row.id))
 const descKey = { waiting: 'list.waitingDesc', ready: 'list.readyDesc', all: 'list.allDesc' } as const

 const detail = selRow && (() => {
  const { chain, notDone, direct, inherited, waiting } = chainOf(model, chips, selRow.id)
  const trail = pathOf(model, selRow.id)
  return <aside className="bp-detail" aria-label={selRow.title} data-testid="blueprint-list.detail" data-card={selRow.id}>
   <MapButton size="sm" className="bp-x" aria-label={mt('list.close')} onClick={() => select(null)}>✕</MapButton>
   <div className="bp-path" data-testid="blueprint-list.path">{trail.join(' › ') || mt('list.topLevel')}</div>
   <h3>{selRow.title}</h3>
   <StatusTag status={selRow.status} mt={mt} />
   <div className="bp-dacts">
    {canConfirm(selRow) && <MapButton size="sm" variant="primary" data-testid="blueprint-list.detail-confirm" disabled={Boolean(progress)} onClick={() => { void confirm([selRow.id]) }}>{mt('list.confirmDone')}</MapButton>}
    <MapButton size="sm" data-testid="blueprint-list.on-board" onClick={() => onShowOnBoard(selRow.id)}>{mt('list.onBoard')}</MapButton>
   </div>
   <section className="bp-sec" data-testid="blueprint-list.chain-section">
    <h4>{mt('list.chain')}</h4>
    {chain.length ? <p className="bp-sum" data-testid="blueprint-list.chain-sum" data-direct={direct.length} data-inherited={inherited.length} data-chain={chain.length} data-not-done={notDone.length}>
     <span>{mt('list.direct', { n: direct.length })}</span>；<span>{mt('list.inherited', { n: inherited.length })}</span><br />
     {mt('list.chainTotal', { n: chain.length, m: notDone.length })}
    </p> : <p className="bp-sum">{mt('list.noChain')}</p>}
    <ul className="bp-chain" data-testid="blueprint-list.chain">
     {chain.map(id => <li key={id} data-card={id}><button type="button" onClick={() => open(id)}>
      <StatusTag status={chips[id]?.status ?? 'not-started'} mt={mt} /><span className="bp-tt">{name(id)}</span></button></li>)}
    </ul>
   </section>
   <section className="bp-sec" data-testid="blueprint-list.waiting-section">
    <h4>{mt('list.waitingOn', { n: waiting.length })}</h4>
    <ul className="bp-chain" data-testid="blueprint-list.waiting-on">
     {waiting.map(id => <li key={id} data-card={id}><button type="button" onClick={() => open(id)}>
      <StatusTag status={chips[id]?.status ?? 'not-started'} mt={mt} /><span className="bp-tt">{name(id)}</span></button></li>)}
     {!waiting.length && <li className="bp-none">{mt('list.none')}</li>}
    </ul>
   </section>
  </aside>
 })()

 return createPortal(<div className="bp-list" data-testid="blueprint-list" data-view={view} data-has-detail={detail ? true : undefined} role="region" aria-label={mt('view.listAria')}>
  <nav className="bp-views" aria-label={mt('list.views')}>
   {LIST_VIEWS.map(key => <div key={key}>
    <button type="button" className="bp-view" aria-pressed={view === key} data-testid={`blueprint-list.view-${key}`} onClick={() => choose(key)}>
     <b>{mt(`list.${key}`)}</b><i>{counts[key]}</i></button>
    {view === key && <p className="bp-vdesc">{mt(descKey[key])}</p>}
   </div>)}
  </nav>
  <section className="bp-main">
   <div className="bp-bar">
    <div className="bp-bulk" data-testid="blueprint-list.bulk" role="status">
     {progress
      ? <span data-testid="blueprint-list.progress" data-n={progress.n} data-m={progress.m}>{mt('list.progress', { n: progress.n, m: progress.m })}</span>
      : pickable && picked.size
       ? <><span>{mt('list.picked', { n: picked.size })}</span>
        <MapButton size="sm" variant="primary" data-testid="blueprint-list.confirm-picked" onClick={() => { void confirm([...picked]) }}>{mt('list.confirmPicked')}</MapButton>
        <MapButton size="sm" onClick={() => setPicked(new Set())}>{mt('list.clearPicked')}</MapButton></>
       : <span data-testid="blueprint-list.count">{query ? mt('list.countMatch', { n: live.length, q: query }) : mt('list.count', { n: live.length })}{pickable ? `　·　${mt('list.pickHint')}` : ''}{readonly && view === 'waiting' ? `　·　${mt('list.readonly')}` : ''}</span>}
    </div>
    <input className="bp-search" type="search" value={query} placeholder={mt('list.search')} aria-label={mt('list.search')} data-testid="blueprint-list.search" onChange={event => setQuery(event.currentTarget.value)} />
   </div>
   <div className="bp-head" aria-hidden="true">
    <span>{pickable && <input type="checkbox" checked={allPicked} aria-label={mt('list.pickAll')} data-testid="blueprint-list.pick-all" onChange={event => setPicked(event.currentTarget.checked ? new Set(live.map(row => row.id)) : new Set())} />}</span>
    <span>{mt('list.colCard')}</span><span className="bp-col-parent">{mt('list.colParent')}</span><span>{mt('list.colRole')}</span><span>{mt('list.colStatus')}</span>
    <span title={mt('list.colBlockersTitle')}>{mt('list.colBlockers')}</span><span />
   </div>
   <div className="bp-rows" ref={listRef} role="list">
    {visible.map(row => {
     const isGone = gone.has(row.id)
     return <div key={row.id} role="listitem" tabIndex={0} className="bp-row" data-card={row.id} data-selected={sel === row.id || undefined} data-gone={isGone || undefined} data-status={row.status}
      onClick={() => select(sel === row.id ? null : row.id)} onKeyDown={event => { if (event.key === 'Enter' && event.target === event.currentTarget) select(sel === row.id ? null : row.id) }}>
      <span>{pickable && !isGone && <input type="checkbox" checked={picked.has(row.id)} aria-label={`${mt('list.pick')}: ${row.title}`} data-testid="blueprint-list.pick"
       onClick={event => event.stopPropagation()}
       onChange={event => { const on = event.currentTarget.checked; setPicked(prev => { const next = new Set(prev); if (on) next.add(row.id); else next.delete(row.id); return next }) }} />}</span>
      <span className="bp-t" title={row.title}>{row.title}</span>
      <span className="bp-par bp-col-parent" title={row.parentTitle}>{row.parentTitle || '—'}</span>
      <span>{row.role && <span className="bp-role">{row.role}</span>}</span>
      <StatusTag status={row.status} mt={mt} />
      <span className="bp-blk" data-none={row.blockers ? undefined : true}>{row.blockers ? mt('list.blockers', { n: row.blockers }) : '—'}</span>
      <span className="bp-acts">{canConfirm(row) && <MapButton size="sm" variant="primary" data-testid="blueprint-list.confirm" disabled={Boolean(progress)}
       onClick={event => { event.stopPropagation(); void confirm([row.id]) }}>{mt('list.confirm')}</MapButton>}</span>
     </div>
    })}
    {!visible.length && <div className="bp-empty">{view === 'waiting' && !query ? mt('list.emptyWaiting') : mt('list.empty')}</div>}
   </div>
   {detail}
  </section>
  {note && <div className="bp-note" role="status" data-kind={note.kind} data-outcome={note.outcome} data-card={note.card} data-n={note.n} data-m={note.m} data-testid="blueprint-list.note">
   <span>{note.text}</span>
   {note.undo && <button type="button" data-testid="blueprint-list.undo" onClick={() => { void note.undo?.() }}>{mt('list.undo')}</button>}
  </div>}
 </div>, target)
}

function StatusTag({ status, mt }: { status: Chips['status']; mt: (key: string) => string }) {
 return <span className="map-tag bp-status" data-tone={statusTone[status]} data-status={status}>{mt(statusKey[status])}</span>
}
