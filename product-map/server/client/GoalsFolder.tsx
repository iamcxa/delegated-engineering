import type { GoalsRecord, Idea, Yours } from '../../lib/timeline.mjs'
import { NEW_GOAL } from '../../lib/timeline.mjs'
import { CostOf, monthDay, tradeLines, type Words } from './GoalsBet'

export const keptIdeas = (record: GoalsRecord) => record.ideas.filter(idea => idea.became.state === 'kept').length

type Open = (bet: string, opener: HTMLElement) => void

// Everything that waits for him, before the rest of the page.
export function GoalsYours({ yours, cards, mt, onOpen, onCards, onGoal }: { yours: Yours[]; cards: number; mt: Words; onOpen: Open; onCards: () => void; onGoal: (goal: string) => void }) {
 if (!yours.length && !cards) return null
 const text = (item: Yours) => item.kind === 'goal' ? mt('time.yourGoal', { name: item.goal.text })
  : item.kind === 'over' ? item.bet.time_up ? mt('time.yourOverSaid', { name: item.bet.text, day: monthDay(item.day), text: item.bet.time_up }) : mt('time.yourOver', { name: item.bet.text, day: monthDay(item.day) })
  : item.kind === 'trade' ? mt('time.yourTrade', { name: item.bet.text, trade: tradeLines(item.trade, mt).join(' ') })
   : mt('time.yourWait', { name: item.name, day: monthDay(item.day) })
 return <section className="gt-yours" aria-label={mt('time.yours')} data-testid="goals-timeline.yours">
  <h2>{mt('time.yours')}</h2>
  <ul>
   {yours.map((item, index) => <li key={index} data-kind={item.kind}>{item.kind === 'goal' ? <button type="button" className="gt-link" onClick={() => onGoal(item.goal.id)}>{text(item)}</button>
    : <button type="button" className="gt-link" data-open-bet={item.bet.id} onClick={event => onOpen(item.bet.id, event.currentTarget)}>{text(item)}</button>}</li>)}
   {cards > 0 && <li data-kind="cards"><button type="button" className="gt-link" data-testid="goals-timeline.to-confirm" onClick={onCards}>{mt('time.yourCards', { n: cards })}</button></li>}
  </ul>
 </section>
}

const LONG = 120

function IdeaLine({ idea, record, ringed, mt, onOpen }: { idea: Idea; record: GoalsRecord; ringed: boolean; mt: Words; onOpen: Open }) {
 const bet = (id: string) => record.bets.find(item => item.id === id)?.text ?? id
 const about = idea.about === NEW_GOAL ? mt('idea.newGoal') : record.goals.find(goal => goal.id === idea.about)?.text ?? record.bets.find(item => item.id === idea.about)?.text
 const asked = record.bets.filter(item => item.trades.some(trade => !trade.agreed && trade.in?.id === idea.id))
 const { became } = idea
 return <li className="gt-idea" data-idea={idea.id} data-ringed={ringed || undefined}>
  {idea.words.length > LONG ? <details><summary>{idea.words}</summary></details> : <p>{idea.words}</p>}
  <small>
   <span data-cost={idea.cost !== 'not counted' || undefined}><CostOf cost={idea.cost} mt={mt} /></span>
   {became.state === 'bet' ? <button type="button" className="gt-link" data-open-bet={became.bet} onClick={event => onOpen(became.bet, event.currentTarget)}>{mt('idea.wentBet', { day: monthDay(became.day), name: bet(became.bet) })}</button>
    : became.state === 'dropped' ? <span>{mt('idea.dropped', { day: monthDay(became.day) })}</span>
     : about && <span className="gt-about" title={about}>{about}</span>}
   {asked.map(item => <button key={item.id} type="button" className="gt-link" data-open-bet={item.id} onClick={event => onOpen(item.id, event.currentTarget)}>{mt('idea.asked', { name: item.text })}</button>)}
   {/^https?:\/\//.test(idea.place) ? <a href={idea.place} target="_blank" rel="noreferrer">{monthDay(idea.day)}</a> : <span>{mt('time.stands', { day: monthDay(idea.day), source: idea.place })}</span>}
  </small>
 </li>
}

export function GoalsIdeas({ groups, gone, record, place: kept, asked = [], mt, onOpen }: { asked?: string[]; groups: { place: string; ideas: Idea[] }[]; gone: Idea[]; record: GoalsRecord; place: { gone?: boolean }; mt: Words; onOpen: Open }) {
 const lines = (ideas: Idea[]) => <ul>{ideas.map(idea => <IdeaLine key={idea.id} idea={idea} record={record} ringed={asked.includes(idea.id)} mt={mt} onOpen={onOpen} />)}</ul>
 return <section className="gt-ideas" aria-label={mt('idea.title')} data-testid="goals-timeline.ideas">
  <h2>{mt('idea.title')} <i>{keptIdeas(record)}</i></h2>
  {!groups.length && <p className="gt-empty" data-testid="goals-timeline.no-ideas">{mt('idea.empty')}</p>}
  <div className="gt-groups">{groups.map(({ place, ideas }) => <section key={place} data-place={place}><h3>{mt(`idea.${place}`)}</h3>{lines(ideas)}</section>)}</div>
  {gone.length > 0 && <details className="gt-gone" open={kept.gone || gone.some(({ id }) => asked.includes(id))} onToggle={event => { kept.gone = event.currentTarget.open }}><summary>{mt('idea.gone', { n: gone.length })}</summary>{lines(gone)}</details>}
 </section>
}
