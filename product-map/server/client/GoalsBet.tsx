import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { lacks, standing, type RecordBet, type RecordGoal, type Trade } from '../../lib/timeline.mjs'
import { MapButton } from './ProductMapUI'

export type Words = (key: string, values?: Record<string, string | number>) => string
export const monthDay = (day: string) => `${Number(day.slice(5, 7))}/${Number(day.slice(8))}`

export function tradeLines(trade: Trade, mt: Words) {
 return [
  ...(trade.in ? [trade.in.as && trade.in.as !== trade.in.text ? mt('trade.inAs', { name: trade.in.as, words: trade.in.text }) : mt('trade.in', { name: trade.in.text })] : []),
  ...(trade.out ? [mt('trade.out', { name: trade.out.text })] : []),
 ]
}

const GAP = 6
const STANDS = { done: 'status.done', older: 'column.older', open: 'time.notTaken' }

type Props = { bet: RecordBet; goals: RecordGoal[]; mt: Words; main: RefObject<HTMLElement | null>; opener: HTMLElement; under?: string; onClose: () => void; children: ReactNode }

// What a bet says, beside the thing pressed and never over it, nor over the list of what waits for him. It only reads.
export function GoalsBet({ bet, goals, mt, main, opener, under, onClose, children }: Props) {
 const box = useRef<HTMLDivElement>(null)
 // A bar that grows or shrinks takes its name in or puts it out, so the thing pressed may be gone.
 const anchor = () => opener.isConnected ? opener : main.current?.querySelector<HTMLElement>(`${under ? `[data-goal="${CSS.escape(under)}"]` : '.gt-row'} [data-open-bet="${CSS.escape(bet.id)}"]`) ?? document.querySelector<HTMLElement>(`.tl-canvas [data-open-bet="${CSS.escape(bet.id)}"]`)
 const place = () => {
  const from = anchor()
  if (!box.current || !main.current || !from) return
  const frame = main.current.getBoundingClientRect()
  const row = (from.closest('.gt-yours') ?? from.closest('[data-bet], [data-map-card], li') ?? from).getBoundingClientRect()
  const head = main.current.querySelector('.gt-head')?.getBoundingClientRect().bottom ?? frame.top
  const [above, below] = [row.top - head - GAP * 2, frame.bottom - row.bottom - GAP * 2]
  const read = box.current.scrollTop
  box.current.style.maxHeight = 'none'
  const wanted = box.current.offsetHeight
  const under = wanted <= below || below >= above
  const height = Math.min(wanted, Math.max(under ? below : above, 200))
  box.current.style.maxHeight = `${height}px`
  box.current.scrollTop = read
  box.current.style.top = `${(under ? row.bottom + GAP : row.top - GAP - height) - frame.top + main.current.scrollTop}px`
  box.current.style.left = `${Math.max(24, Math.min(from.getBoundingClientRect().left - frame.left, main.current.clientWidth - box.current.offsetWidth - 24))}px`
 }
 const close = () => { const back = anchor(); onClose(); back?.focus({ preventScroll: true }) }
 useLayoutEffect(place)
 useEffect(() => {
  const watch = new ResizeObserver(place)
  watch.observe(main.current!)
  return () => watch.disconnect()
 }, [opener])
 useEffect(() => {
  box.current?.focus({ preventScroll: true })
  const key = (event: KeyboardEvent) => {
   if (event.key !== 'Escape' || event.isComposing) return
   event.stopPropagation()
   close()
  }
  const press = (event: PointerEvent) => {
   if (event.target instanceof Element && !box.current?.contains(event.target) && !event.target.closest('[data-open-bet]')) onClose()
  }
  window.addEventListener('keydown', key, true)
  window.addEventListener('pointerdown', press, true)
  return () => { window.removeEventListener('keydown', key, true); window.removeEventListener('pointerdown', press, true) }
 }, [opener])

 const stands = standing(bet), takenOn = bet.taken && mt('time.takenOn', { day: monthDay(bet.taken.day) })
 const days = bet.taken && bet.start && bet.end ? mt('bet.range', { n: (Date.parse(bet.end) - Date.parse(bet.start)) / 864e5 + 1, start: monthDay(bet.start), end: monthDay(bet.end) })
  : bet.days ? mt('bet.nDays', { n: bet.days }) : null
 const line = (name: string, value: string | null | undefined, blank = mt('bet.blank')) => <div>
  <dt>{mt(`bet.${name}`)}</dt><dd data-blank={value ? undefined : true}>{value || blank}</dd></div>
 const { came = [], went = [], renamed = [] } = bet.since_taken ?? {}
 return <div ref={box} className="gt-sheet" role="dialog" aria-label={mt('time.bet', { name: bet.text })} tabIndex={-1} data-testid="goals-timeline.bet" data-bet-open={bet.id}>
  <header>
   <h3>{mt('time.bet', { name: bet.text })}</h3>
   <MapButton variant="ghost" size="sm" icon="close" aria-label={mt('time.close')} onClick={close} />
   <p>{goals.map(goal => goal.text).join('、')}</p>
  </header>
  <p className="gt-sheet-state"><b>{stands === 'taken' ? takenOn : mt(STANDS[stands])}</b>{stands === 'done' && takenOn && ` · ${takenOn}`} {children}</p>
  {lacks(bet).map(({ id, for: who, line: [key, values] }) => <p key={id} className="gt-waits" data-for={who === 'owner' ? 'owner' : undefined} data-testid="goals-timeline.lacks">{mt(key, values)}</p>)}
  <dl>
   {line('approach', bet.approach)}
   {line('reached', bet.reached)}
   {line('days', days)}
   {line('not_now', bet.not_now)}
   {(bet.time_up || stands !== 'done') && line('time_up', bet.time_up, mt('bet.time_upBlank'))}
   {line('why', bet.why)}
   {line('traps', bet.traps)}
   {bet.since_taken && <div data-part="since"><dt>{mt('bet.since')}</dt><dd><ul>
    {came.map(piece => <li key={piece.id}>{mt('bet.came', { name: piece.text })}</li>)}
    {went.map(piece => <li key={piece.id}>{mt('bet.went', { name: piece.text })}</li>)}
    {renamed.map(piece => <li key={piece.id}>{mt('bet.renamed', { name: piece.text, was: piece.was })}</li>)}
   </ul></dd></div>}
   {bet.trades.length > 0 && <div data-part="trades"><dt>{mt('bet.trades')}</dt><dd><ul>
    {bet.trades.map(trade => <li key={trade.id} data-trade={trade.id} data-open={trade.agreed ? undefined : true}>
     {tradeLines(trade, mt).map(text => <span key={text}>{text}</span>)}
     <small>{trade.back ? mt('trade.back', { day: monthDay(trade.agreed!.day), back: monthDay(trade.back.day) }) : trade.agreed ? mt('trade.agreed', { day: monthDay(trade.agreed.day) }) : mt('trade.proposed', { day: monthDay(trade.proposed) })}{trade.cost && !trade.agreed && <> · <CostOf cost={trade.cost} mt={mt} /></>}</small>
    </li>)}
   </ul></dd></div>}
  </dl>
 </div>
}

export function CostOf({ cost, mt }: { cost: 'not counted' | { hours?: number; pushes_out?: string; fits?: boolean }; mt: Words }) {
 if (cost === 'not counted') return <>{mt('idea.noCost')}</>
 return <>{[
  ...(cost.hours === undefined ? [] : [mt('idea.hours', { n: cost.hours })]),
  ...(cost.fits === undefined ? [] : [mt(cost.fits ? 'idea.fits' : 'idea.fitsNot')]),
  ...(cost.pushes_out ? [mt('idea.pushes', { text: cost.pushes_out })] : []),
 ].join(' · ')}</>
}
