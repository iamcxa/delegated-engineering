import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { t } from '../../lib/product-map-labels.mjs'
import { LIST_VIEWS, type ListView } from '../../lib/blueprint-list.mjs'
import { lacks, shouldMove, standing, timeline, type Bar, type RecordBet, type Row } from '../../lib/timeline.mjs'
import { GoalsBet, monthDay, type Words } from './GoalsBet'
import type { Shown } from './looking'
import { GoalsIdeas, GoalsYours, keptIdeas } from './GoalsFolder'
import type { Read } from './goals-record'
import { ProductMapRequestError } from './product-map-api'

// What the page keeps while he is on the whiteboard, so that coming back shows the same place.
// `pressed` is the bet he left by and the goal it stood under: one bet can stand under two. `ideas` are those he comes to see.
export type TimelinePlace = { ideas?: string[]; page: 'goals' | 'ideas'; scroll: { goals: number; ideas: number }; fold?: boolean; gone?: boolean; pressed?: { bet: string; goal?: string } }

type Props = {
 target: Element
 read: Read
 locale: string
 counts: Record<ListView, number>
 place: TimelinePlace
 // The cards he comes from, nearest first: the bet among them is ringed.
 from: string[]
 onOpenBet: (bet: string) => void
 onShowOnBoard: (card: string) => void
 onList: (view: ListView) => void
 onSelected: (cards: Shown[]) => void
}

const LABEL_WIDTH = 34

let ruler: CanvasRenderingContext2D | null | undefined
const clockText = (at: Date, day: string) => `${at.toLocaleDateString('sv-SE') === day ? '' : `${at.getMonth() + 1}/${at.getDate()} `}${at.toTimeString().slice(0, 5)}`
const wholeDay = (day: string, now: string) => day.slice(0, 4) === now.slice(0, 4) ? monthDay(day) : `${Number(day.slice(0, 4))}/${monthDay(day)}`
const widthOf = (text: string) => {
 ruler ??= document.createElement('canvas').getContext('2d')
 if (!ruler) return Infinity
 ruler.font = '600 13px system-ui, -apple-system, "PingFang TC", sans-serif'
 return ruler.measureText(text).width
}

export function GoalsTimeline({ target, read: { record, error, day, readAt }, locale, counts, place, from, onOpenBet, onShowOnBoard, onList, onSelected }: Props) {
 const mt: Words = (key, values) => t(key, values, locale)
 const rows = useMemo(() => record && timeline(record, day), [record, day])
 const scroller = useRef<HTMLElement>(null)
 const track = useRef<HTMLDivElement>(null)
 const [width, setWidth] = useState(0)
 const [fold, setFold] = useState(place.fold)
 const [page, setPage] = useState(place.page)
 const [opened, setOpened] = useState<{ bet: string; by: HTMLElement; goal?: string; map: string } | null>(null)
 const ringed = useMemo(() => from.find(card => record?.bets.some(bet => bet.id === card)), [record, from.join('\n')])
 const left = place.pressed && place.pressed.bet === ringed ? place.pressed : undefined
 const loaded = Boolean(rows)
 // The rows have their final height only once the bars know their width; the place is restored after that.
 const settled = Boolean(rows && (page === 'ideas' || width || !rows.running.length))
 const arrived = useRef(false)
 const asked = useRef(place.ideas).current
 useEffect(() => { place.ideas = undefined }, [])
 const idea = record?.ideas.find(({ id }) => id === asked?.[0])?.id

 useLayoutEffect(() => {
  if (!track.current) return
  setWidth(track.current.clientWidth)
  const watch = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
  watch.observe(track.current)
  return () => watch.disconnect()
 }, [loaded, page, rows?.running.length === 0])
 useLayoutEffect(() => {
  if (!settled || !scroller.current) return
  scroller.current.scrollTop = place.scroll[page]
  if (page === 'ideas' || arrived.current) return
  arrived.current = true
  // Left by a line that is no row, he is back at that line already.
  if (ringed && (!left || left.goal)) scroller.current.querySelector(`${left ? `[data-goal="${CSS.escape(left.goal!)}"] ` : ''}[data-bet="${CSS.escape(ringed)}"]`)?.scrollIntoView({ block: 'nearest' })
 }, [settled, page])
 useLayoutEffect(() => { if (idea) scroller.current!.querySelector(`[data-idea="${CSS.escape(idea)}"]`)?.scrollIntoView({ block: 'center' }) }, [idea])
 // The address may serve another map by now, and the same id is another bet there.
 useLayoutEffect(() => setOpened(null), [record?.map])

 const show = (next: TimelinePlace['page']) => { setOpened(null); setPage(place.page = next) }
 const goalOf = (at: Element) => at.closest<HTMLElement>('[data-goal]')?.dataset.goal
 const openSheet = (bet: string, by: HTMLElement) => setOpened(now => now?.by === by ? null : { bet, by, goal: goalOf(by), map: record!.map })
 const leave = (go: (card: string) => void) => (bet: string, by: HTMLElement) => { place.pressed = { bet, goal: by.closest('.gt-sheet') ? opened?.goal : goalOf(by) }; go(bet) }
 const wordsIn = (goal?: string) => ({ mt, locale, openBet: leave(onOpenBet), showOnBoard: leave(onShowOnBoard), ringed: left?.goal && left.goal !== goal ? undefined : ringed, openSheet, opened: opened?.bet, day })
 const sheet = opened?.map === record?.map ? record?.bets.find(bet => bet.id === opened?.bet) : undefined
 useEffect(() => { onSelected(sheet ? [{ card: sheet.id, board: opened?.goal }] : []); return () => onSelected([]) }, [sheet?.id, opened?.goal])
 const open = fold ?? rows?.running.length === 0
 const step = rows && width ? width / rows.days.length : 0
 const every = step ? Math.max(1, Math.ceil(LABEL_WIDTH / step)) : 1
 const weekday = new Intl.DateTimeFormat(locale, { weekday: locale === 'zh-TW' ? 'narrow' : 'short', timeZone: 'UTC' })
 const todayLabel = rows ? step >= 52 ? mt('time.today', { day: Number(day.slice(8)) }) : String(Number(day.slice(8))) : ''
 const dayLabel = (text: string, index: number) => {
  const number = index === 0 || text.endsWith('-01') || every > 1 ? monthDay(text) : String(Number(text.slice(8)))
  const room = (Math.abs(index - rows!.today) * step - widthOf(todayLabel) / 2 - 14) * 2
  return [...(step >= 52 ? [`${number} ${weekday.format(new Date(`${text}T00:00:00Z`))}`] : []), number].find(label => widthOf(label) <= room)
 }

 return createPortal(<div className="gt" data-testid="goals-timeline" role="region" aria-label={mt('view.time')}>
  <nav className="bp-views" aria-label={mt('time.nav')}>
   <button type="button" className="bp-view" aria-pressed={page === 'goals'} data-testid="goals-timeline.to-goals" onClick={() => show('goals')}><b>{mt('time.goalsAndBets')}</b></button>
   <button type="button" className="bp-view" aria-pressed={page === 'ideas'} data-testid="goals-timeline.to-ideas" onClick={() => show('ideas')}>
    <b>{mt('idea.title')}</b><i>{record && keptIdeas(record)}</i></button>
   {LIST_VIEWS.map(key => <button key={key} type="button" className="bp-view" aria-pressed="false" data-testid={`goals-timeline.list-${key}`} onClick={() => onList(key)}>
    <b>{mt(`list.${key}`)}</b><i>{counts[key]}</i></button>)}
  </nav>
  <main key={page} className="gt-main" ref={scroller} data-page={page} onScroll={event => { place.scroll[page] = event.currentTarget.scrollTop }}>
   {error !== null && <p className="gt-error" role="alert">{[error instanceof ProductMapRequestError ? error.localizedMessage(locale) : !readAt && mt('error.unavailable'), readAt && mt('time.readAt', { when: clockText(readAt, day) })].filter(Boolean).join(' ')}</p>}
   {rows && page === 'ideas' && <GoalsIdeas groups={rows.ideas} gone={rows.gone} record={record!} place={place} asked={asked} mt={mt} onOpen={openSheet} />}
   {rows && page === 'goals' && <>
   <GoalsYours yours={rows.yours} cards={record!.toConfirm} mt={mt} onOpen={openSheet} onCards={() => onList('waiting')}
    onGoal={goal => scroller.current?.querySelector(`[data-goal="${CSS.escape(goal)}"]`)?.scrollIntoView({ block: 'center' })} />
   {!rows.running.length && !rows.other.length && <p className="gt-empty" data-testid="goals-timeline.empty">{mt('time.empty')}</p>}
   {rows.running.length > 0 && <section className="gt-running" aria-label={mt('time.running')} style={{ '--days': rows.days.length } as React.CSSProperties}>
    <div className="gt-head">
     <h2>{mt('time.running')}</h2>
     <div className="gt-days" ref={track} aria-hidden="true">
      {rows.days.map((text, index) => index === rows.today || index % every === 0
       ? <span key={text} data-today={index === rows.today || undefined} style={{ left: `${(index + .5) / rows.days.length * 100}%` }}>{index === rows.today ? todayLabel : dayLabel(text, index)}</span> : null)}
     </div>
    </div>
    {rows.running.map(row => { const words = wordsIn(row.goal.id); return <GoalRow key={row.goal.id} row={row} words={words}>
     {row.bars.length > 0 && <div className="gt-track" data-testid="goals-timeline.track">
      <i className="gt-now" style={{ left: `${(rows.today + .5) / rows.days.length * 100}%` }} />
      {row.bars.map(bar => <BetBar key={bar.bet.id} bar={bar} days={rows.days} today={rows.today} width={width} words={words} />)}
     </div>}
     <OtherBets row={row} words={words} />
    </GoalRow> })}
   </section>}
   {rows.other.length > 0 && <details className="gt-other" open={open} data-testid="goals-timeline.other" onToggle={event => {
    if (event.currentTarget.open !== open) setFold(place.fold = event.currentTarget.open)
   }}>
    <summary><b>{mt(rows.running.length ? 'time.other' : 'time.noneRun', { n: rows.other.length })}</b>
     {rows.other.some(({ goal }) => goal.run === 'aside') && <span>{mt('time.aside', { n: rows.other.filter(({ goal }) => goal.run === 'aside').length })}</span>}</summary>
    {rows.other.map(row => { const words = wordsIn(row.goal.id); return <GoalRow key={row.goal.id} row={row} words={words}><OtherBets row={row} words={words} /></GoalRow> })}
   </details>}
   {record!.rules.length > 0 && <section className="gt-rules" data-testid="goals-timeline.rules"><h2>{mt('time.rules')}</h2><ul>{record!.rules.map(rule => <li key={rule}>{rule}</li>)}</ul></section>}
   </>}
   {sheet && <GoalsBet key={sheet.id} bet={sheet} goals={record!.goals.filter(goal => goal.bets.includes(sheet.id))} mt={mt} main={scroller} opener={opened!.by} under={opened!.goal} onClose={() => setOpened(null)}><Inside bet={sheet} words={wordsIn()} /></GoalsBet>}
  </main>
 </div>, target)
}

type RowWords = {
 mt: Words; locale: string; day: string; openBet: (bet: string, by: HTMLElement) => void; showOnBoard: (card: string, by: HTMLElement) => void; ringed?: string
 openSheet: (bet: string, by: HTMLElement) => void; opened?: string
}

function GoalRow({ row: { goal }, words: { mt, day }, children }: { row: Row; words: RowWords; children: ReactNode }) {
 return <div className="gt-row" data-goal={goal.id} data-run={goal.run ?? undefined}>
  <div className="gt-goal">
   <h3 title={goal.text}>{goal.text}</h3>
   {goal.stands && <div className="gt-stands"><p title={goal.stands.text}>{goal.stands.text}</p><small>{mt('time.stands', { day: monthDay(goal.stands.day), source: goal.stands.source })}</small></div>}
   <p data-blank={goal.reached ? undefined : true} title={goal.reached ?? undefined}>{goal.reached ? mt(goal.agreed ? 'time.reached' : 'time.notAgreed', { text: goal.reached }) : mt('time.noReached')}</p>
   <p data-blank={goal.day ? undefined : true}>{goal.day ? mt('time.goalDay', { day: wholeDay(goal.day, day) }) : mt('time.noGoalDay')}</p>
   {goal.blockers.map(blocker => <p key={blocker.id}>{mt('time.after', { name: blocker.text })}</p>)}
  </div>
  <div className="gt-side">{children}</div>
 </div>
}

// Who or what a bet waits for. Only a bet that should be moving says it in red.
function Waiting({ bet, stuck, words: { mt } }: { bet: RecordBet; stuck?: boolean; words: RowWords }) {
 const waits = (who: string, day: string) => who === 'owner' ? mt('time.waitsYou', { day: monthDay(day) }) : mt('time.waits', { who, day: monthDay(day) })
 const lines = [
  ...(bet.waits && bet.taken ? [{ key: 'bet', who: bet.waits.for, text: waits(bet.waits.for, bet.waits.since) }] : []),
  ...lacks(bet).map(({ id, for: who, going, line: [key, values] }) => ({ key: id, who, going, text: mt(key, values) })),
  ...(bet.taken ? bet.waiting : []).map(piece => ({ key: piece.id, who: piece.for, text: mt('time.piece', { name: piece.text, waits: waits(piece.for, piece.since) }) })),
  ...bet.blockers.map(blocker => ({ key: blocker.id, who: '', text: mt('time.after', { name: blocker.text }) })),
 ]
 return <>{lines.map(({ key, who, text, going = true }: { key: string; who: string; text: string; going?: boolean }) => <span key={key} className="gt-waits" data-for={who === 'owner' ? 'owner' : undefined} data-stuck={stuck && going && who !== 'owner' ? true : undefined}>{text}</span>)}</>
}

function Inside({ bet, words: { mt, openBet, showOnBoard } }: { bet: RecordBet; words: RowWords }) {
 return <button type="button" className="gt-link" data-testid="goals-timeline.to-board" onClick={event => (bet.pieces.length ? openBet : showOnBoard)(bet.id, event.currentTarget)}>
  {bet.pieces.length ? mt('time.pieces', { n: bet.pieces.length, done: bet.pieces.filter(piece => piece.status === 'done').length }) : mt('list.onBoard')}</button>
}

// The name of a bet, or its bar: a press opens what the bet says.
function Opens({ bet, className, style, words: { mt, openSheet, opened }, children, ...data }: { bet: RecordBet; className: string; style?: React.CSSProperties; words: RowWords; children: ReactNode; [data: `data-${string}`]: unknown }) {
 return <button type="button" className={className} style={style} title={bet.text} aria-label={mt('time.open', { name: bet.text })} aria-haspopup="dialog" aria-expanded={opened === bet.id} data-open-bet={bet.id} {...data}
  onClick={event => openSheet(bet.id, event.currentTarget)}>{children}</button>
}

function BetBar({ bar, days, today: now, width, words }: { bar: Bar; days: string[]; today: number; width: number; words: RowWords }) {
 const { mt } = words
 const { bet, state, from, to, left } = bar
 const name = mt('time.bet', { name: bet.text })
 const until = bet.end ? mt('time.until', { day: monthDay(bet.end) }) : mt('time.noEnd')
 const rest = state === 'over' ? mt('time.over', { n: -left! }) : state === 'next' ? mt('time.starts', { day: monthDay(bar.start) }) : left === null ? '' : left === 0 ? mt('time.lastDay') : mt('time.left', { n: left })
 const size = from === undefined ? 0 : (to! - from + 1) / days.length * width - 24
 const nameIn = widthOf(name) <= size
 const untilIn = nameIn && widthOf(name) + widthOf(until) + 24 <= size
 const room = from === undefined ? 0 : width - (to! + 1) / days.length * width - 16
 const restBeside = nameIn && untilIn && widthOf(rest) <= room && (state !== 'over')
 const at = (day: number) => `${day / days.length * 100}%`
 return <div className="gt-bet" data-bet={bet.id} data-state={state} data-stuck={bar.stuck || undefined} data-ringed={words.ringed === bet.id || undefined}>
  <div className="gt-line">
   {from !== undefined && <Opens bet={bet} words={words} className="gt-bar" data-before={bar.before || undefined} data-after={bar.after || undefined} style={{ left: at(from), width: at(to! - from + 1) }}>
    {nameIn && <b>{name}</b>}{untilIn && <span>{until}</span>}
   </Opens>}
   {state === 'over' && now > (to ?? -1) + 1 && <i className="gt-late" style={{ left: at((to ?? -1) + 1), width: at(now - (to ?? -1) - .5) }} />}
   {restBeside && <span className="gt-rest" style={{ left: at(to! + 1) }}>{rest}</span>}
  </div>
  <div className="gt-under" style={{ marginLeft: `min(${at(from ?? 0)}, 100% - 300px)` }}>
   {!nameIn && <Opens bet={bet} words={words} className="gt-name">{name}</Opens>}
   {!untilIn && <span>{until}</span>}
   {!restBeside && rest && <span className="gt-rest">{rest}</span>}
   <Waiting bet={bet} stuck={shouldMove(bet, state)} words={words} />
   <Inside bet={bet} words={words} />
  </div>
 </div>
}

// A bet without agreed days stands off the day columns, so that nothing about it looks placed in time.
export function PlainBet({ bet, state, aside, words }: { bet: RecordBet; state: 'open' | 'done' | 'taken'; aside?: boolean; words: RowWords }) {
 const { mt } = words
 return <li className="gt-plain" data-bet={bet.id} data-state={state} data-ringed={words.ringed === bet.id || undefined}>
  <Opens bet={bet} words={words} className="gt-name">{bet.text}</Opens>
  <span>{!bet.taken && bet.status !== 'not-started' ? !bet.start && !bet.end ? mt('time.noDaysKept') : state === 'done' ? mt('status.done') : bet.end ? mt('time.planned', { day: monthDay(bet.end) }) : mt('time.noEnd') : state === 'open' ? bet.days ? mt('time.days', { n: bet.days }) : mt('time.noDays') : state === 'done' ? mt('status.done') : bet.end ? mt('time.until', { day: monthDay(bet.end) }) : mt('time.noEnd')}</span>
  {state !== 'done' && <Waiting bet={bet} stuck={!aside && shouldMove(bet, state)} words={words} />}
  <Inside bet={bet} words={words} />
 </li>
}

function OtherBets({ row, words }: { row: Row; words: RowWords }) {
 const bets = [...(row.goal.run === 'aside' ? row.bars.map(({ bet }) => ({ bet, state: 'taken' as const })) : []), ...row.others]
 return <>
  {row.noneTaken ? <p className="gt-none" data-testid="goals-timeline.none-taken">{words.mt('time.noneTaken')}</p> : !bets.length && !row.bars.length && <p className="gt-none">{words.mt('time.noBets')}</p>}
  {bets.length > 0 && <ul className="gt-bets">{bets.map(({ bet, state }) => <PlainBet key={bet.id} bet={bet} state={state} aside={row.goal.run === 'aside'} words={words} />)}</ul>}
 </>
}
