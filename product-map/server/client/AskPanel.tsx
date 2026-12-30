import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import DOMPurify from 'dompurify'
import { post } from './looking'
import { htmlOf } from './markdown'
import { MapButton, MapIcon, MapPanel, MapPanelHeader, MapTextArea, useMapLocale, useMapT } from './ProductMapUI'
import { countOf, firstOpen, isNew, lastOf, marksOf, stands, talksAt, talksOf, type Agent, type Talk } from './talks'
import type { LabelKey } from '../../lib/product-map-labels.mjs'
import type { Question } from '../../lib/questions.mjs'

// What a question is about: what is selected (`key`, empty for the whole screen) on which board. `cards`: where its questions stand, the card of the open board when nothing is selected. `chosen`: all the cards selected, however many of them the look has room for.
export type About = { board: string; key: string; cards: string[]; chosen: string[]; what: string; kind: string; name: string; where: string; rows: { name: string; says?: ReactNode }[] }
// With what the page said of itself then, as `selected` tells it, and the map it had loaded.
type Then = About & { look: unknown; map?: string }
// Who gets it, or why nobody does.
type Whom = { id?: string; name?: string; busy?: boolean; link?: string; why?: string; command?: string }
// The earlier questions that stand open at these cards, and that the next one goes on from; without an ID it is another question.
type Open = { at: string; id?: string }
// Words stay with the thing they were begun on, as it was then. `failed`: why they came back; it stays with them too.
type Draft = { words: string; about?: Then; failed?: Whom; talk?: Open }
type Asked = { words: string; about: Then; to: string; failed?: Whom; talk: Open; before?: string; asked: string }
// The question that can still be taken back stands among the others under this ID.
const HELD = 'held'
const same = (one?: About, other?: About) => one?.board === other?.board && one?.key === other?.key
const at = (cards: string[]) => cards.join()
// As long as the ground of .ask-back runs.
const HOLD = 5000
const REFRESH_MS = 5000, AGENTS_MS = 10_000
// Again and again while he sees the page, each time only after the last one has come back.
function every(ms: number, run: () => Promise<void>) {
 let timer = 0, gone = false
 const go = async () => {
  if (document.visibilityState === 'visible') await run().catch(() => {})
  if (!gone) timer = window.setTimeout(go, ms)
 }
 void go()
 return () => { gone = true; window.clearTimeout(timer) }
}

// The questions of this map, and the one he writes. Words that have not gone out live in this page only, and are gone with it.
export function useAsking(about: () => About, look: () => unknown, map?: string) {
 const now = (): Then => ({ ...about(), look: look(), map })
 const [open, setOpen] = useState(false)
 // `aside`: words that came back while he had begun on something else.
 const [{ draft, aside }, setText] = useState<{ draft: Draft; aside: Draft[] }>({ draft: { words: '' }, aside: [] })
 const { words, about: kept, failed } = draft, change = (to: (draft: Draft) => Draft) => setText(({ draft, aside }) => ({ draft: to(draft), aside }))
 const [whom, setWhom] = useState<Whom>()
 const [held, setHeld] = useState<Asked>()
 const [sending, setSending] = useState<Asked>()
 const [questions, setQuestions] = useState<Question[]>([])
 const [lost, setLost] = useState<Whom>()
 const [agents, setAgents] = useState<Record<string, Agent>>()
 const waiting = useRef<{ asked: Asked; timer: number }>(undefined), onItsWay = useRef(false)

 const read = useCallback(async () => {
  const response = await post('questions', {}, { map })
  if (!response.ok) return
  const { questions, ...why } = await response.json()
  // One on its way is stored already, and stands here as the one that he sends.
  if (onItsWay.current) return
  setLost(questions ? undefined : why)
  if (questions) setQuestions(known => JSON.stringify(known) === JSON.stringify(questions) ? known : questions)
 }, [map])
 useEffect(() => map ? every(REFRESH_MS, read) : undefined, [map, read])

 const here = kept ?? about(), talks = useMemo(() => talksOf(held ? [...questions, {
  id: HELD, agent: held.to, asked: held.asked, sent: null, settled: null, said: held.words, answer: null, state: 'asking', via: 'board', about: null, before: held.before ?? null, error: null, cards: held.about.cards, board: '', opened: false,
 }] : questions), [questions, held])
 const listed = talksAt(talks, here.cards), picked = draft.talk?.at === at(here.cards) ? draft.talk : undefined
 const current = picked ? listed.find(({ id }) => id === picked.id) : firstOpen(listed)
 const pick = (id?: string) => change(draft => ({ ...draft, talk: { at: at(here.cards), id } }))
 // It stays open when a new answer comes to another one.
 useEffect(() => { if (open && !picked && current) pick(current.id) })
 const fresh = open && current ? current.all.flatMap(({ id, settled, answer, opened }) => answer !== null && !opened ? [{ id, settled }] : []) : []
 useEffect(() => {
  if (!fresh.length) return
  setQuestions(all => all.map(one => fresh.some(({ id, settled }) => id === one.id && settled === one.settled) ? { ...one, opened: true } : one))
  void post('opened', { opened: fresh }, { map }).catch(() => {})
 }, [JSON.stringify(fresh)])
 const marks = useMemo(() => marksOf(talks, open ? current?.id : undefined), [talks, open, current?.id])

 const asked = open && current ? [...new Set(current.all.flatMap(({ id, agent }) => id === HELD ? [] : [agent]))] : [], waits = Boolean(current && lastOf(current).answer === null)
 useEffect(() => {
  if (!asked.length || !map) return
  const see = async () => {
   const response = await post('asked-agents', { agents: asked }, { map }).catch(() => undefined)
   setAgents(response?.ok ? await response.json() : {})
  }
  if (waits) return every(AGENTS_MS, see)
  void see()
 }, [asked.join(), waits, map])

 const find = useCallback(async () => {
  try {
   const response = await post('asks', {}, { map })
   setWhom(response.ok ? await response.json() : { why: response.status === 404 ? 'older' : response.status === 409 ? 'other-map' : 'no-service' })
  } catch { setWhom({ why: 'no-service' }) }
 }, [map])
 useEffect(() => {
  if (!open) return
  void find()
  window.addEventListener('focus', find)
  return () => window.removeEventListener('focus', find)
 }, [open, find])

 const back = ({ words, about, talk }: Asked, failed?: Whom) => {
  setText(({ draft, aside }) => draft.words.trim() && (draft.failed || !same(draft.about, about))
   ? { draft, aside: [...aside, { words, about, failed, talk }] }
   : { draft: { words: [words, draft.words].filter(text => text.trim()).join('\n'), about, failed, talk }, aside })
  setOpen(true)
 }
 const deliver = async (asked: Asked) => {
  waiting.current = undefined
  onItsWay.current = true
  setSending(asked)
  let answer: Whom & { question?: string }
  try {
   const response = await post('ask', { to: asked.to, question: asked.words, look: asked.about.look, cards: asked.about.chosen, before: asked.before }, { map: asked.about.map })
   // An answer of 500 and more says nothing about what happened before it.
   answer = response.ok ? await response.json() : { why: response.status === 409 ? 'other-map' : response.status < 500 ? 'not-sent' : 'unsure' }
  } catch { answer = { why: 'unsure' } }
  onItsWay.current = false
  // Before it stops standing here as the one that he sends.
  await read().catch(() => {})
  // Drawn at once: what he does next is done to what he sees.
  flushSync(() => {
   setHeld(current => current === asked ? undefined : current)
   if (answer.why) back(asked, answer); else change(draft => draft.talk?.id === HELD ? { ...draft, talk: { ...draft.talk, id: answer.question } } : draft)
  })
  if (answer.why) void find()
 }
 const send = () => {
  if (!words.trim() || !whom?.id || held) return
  const here = now(), about = kept && !same(kept, here) ? kept : here, talk = { at: at(about.cards), id: current?.id }
  const asked = { words: words.trim(), about, to: whom.id, failed, talk, before: current && lastOf(current).id, asked: new Date().toISOString() }
  waiting.current = { asked, timer: window.setTimeout(() => void deliver(asked), HOLD) }
  setHeld(asked); change(() => ({ words: '', talk: { ...talk, id: talk.id ?? HELD } }))
 }
 const takeBack = () => {
  if (!waiting.current) return
  const { asked, timer } = waiting.current
  window.clearTimeout(timer)
  waiting.current = undefined
  setHeld(undefined)
  back(asked, asked.failed)
 }
 // He was told that it goes after five seconds, so it goes too when he closes the page before.
 useEffect(() => {
  const leave = () => {
   if (!waiting.current) return
   const { asked: { to, words, about, before }, timer } = waiting.current
   window.clearTimeout(timer)
   waiting.current = undefined
   setHeld(undefined)
   void post('ask', { to, question: words, look: about.look, cards: about.chosen, before }, { map: about.map, keepalive: true }).catch(() => {})
  }
  window.addEventListener('pagehide', leave)
  return () => { window.removeEventListener('pagehide', leave); leave() }
 }, [])
 // It can be taken back only while it waits here.
 const canTakeBack = held !== sending
 // On its way it may still come back, and only to this page.
 const unsent = Boolean(words.trim() || aside.length || held)
 useEffect(() => {
  if (!unsent) return
  const stay = (event: BeforeUnloadEvent) => event.preventDefault()
  window.addEventListener('beforeunload', stay)
  return () => window.removeEventListener('beforeunload', stay)
 }, [unsent])
 return {
  open, words, kept, aside, whom, held, failed, canTakeBack, send, takeBack, listed, current, agents, lost, marks, pick,
  write: (text: string) => change(({ talk, ...draft }) => text.trim() ? { ...draft, words: text, about: draft.about ?? now(), talk } : { words: text, talk }),
  move: () => change(({ words }) => ({ words, about: now() })),
  // What stands in the box changes places with it.
  resume: (at: number) => setText(({ draft, aside }) => ({ draft: aside[at], aside: aside.flatMap((one, n) => n !== at ? [one] : draft.words.trim() ? [draft] : []) })),
  // `card`: the one whose mark he pressed. Words about something else wait.
  show: (card?: string) => {
   if (card) setText(({ draft, aside }) => {
    const talk = { at: card, id: firstOpen(talksAt(talks, [card]))?.id }, stays = !draft.about || at(draft.about.cards) === card
    return stays ? { draft: { ...draft, talk }, aside } : { draft: { words: '', talk }, aside: [...aside, draft] }
   })
   setOpen(true)
  },
  close: () => { setOpen(false); change(({ talk, ...draft }) => draft.words.trim() ? { ...draft, talk } : draft) },
 }
}
type Asking = ReturnType<typeof useAsking>

// The five seconds, in the button that ends them.
function TakeBack({ asking: { held, canTakeBack, takeBack } }: { asking: Asking }) {
 const mt = useMapT(), gone = useMemo(() => held && Date.parse(held.asked) - Date.now(), [held])
 return <div className="ask-hold" role="status"><span>{mt(canTakeBack ? 'ask.held' : 'ask.sending')}</span>
  {canTakeBack && <MapButton icon="undo" className="ask-back" style={{ '--gone': `${gone}ms` } as CSSProperties} data-testid="product-map.ask-undo" onClick={takeBack}><span>{mt('ask.takeBack')}</span></MapButton>}
 </div>
}

// His question, while he can still take it back and does not see it among the others.
export function HeldQuestion({ asking }: { asking: Asking }) {
 return asking.held ? <div className="ask-held" data-testid="product-map.ask-held"><p>{asking.held.words}</p><TakeBack asking={asking} /></div> : null
}

const useWhen = () => {
 const mt = useMapT(), locale = useMapLocale()
 return (iso: string) => {
  const then = new Date(iso), yesterday = new Date(), t = then.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  yesterday.setDate(yesterday.getDate() - 1)
  return then.toDateString() === new Date().toDateString() ? mt('ask.today', { t }) : then.toDateString() === yesterday.toDateString() ? mt('ask.yesterday', { t }) : `${then.getMonth() + 1}/${then.getDate()} ${t}`
 }
}

const SHOWN = { ALLOWED_TAGS: ['p', 'br', 'b', 'strong', 'i', 'em', 'del', 'code', 'pre', 'ul', 'ol', 'li', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'a'], ALLOWED_ATTR: ['href'] }
function Words({ markdown }: { markdown: string }) {
 const html = useMemo(() => DOMPurify.sanitize(htmlOf(markdown), SHOWN), [markdown])
 // A link in it does not take the board away.
 const follow = (event: MouseEvent) => {
  const link = (event.target as Element).closest('a')
  if (!link) return
  event.preventDefault()
  window.open(link.href, '_blank', 'noopener')
 }
 return <div className="ask-words" onClick={follow} dangerouslySetInnerHTML={{ __html: html }} />
}

function AskedTalk({ talk, asking }: { talk: Talk; asking: Asking }) {
 const mt = useMapT(), when = useWhen(), { agents, whom, current, pick } = asking
 const isOpen = talk === current, [first] = talk.all, last = lastOf(talk)
 const nameOf = ({ agent }: Question) => agents?.[agent]?.name ?? (whom?.id === agent ? whom.name : undefined) ?? mt('ask.officer')
 const link = agents?.[last.agent]?.link ?? (whom?.id === last.agent ? whom.link : undefined)
 const how = (one: Question) => one.sent && !agents ? undefined : stands(one, agents?.[one.agent])
 const boxed = (one: Question) => one === last && one.answer === null && ['unsure', 'stopped'].includes(how(one)!)
 const became = (one: Question) => {
  if (one.id === HELD) return <TakeBack asking={asking} />
  if (one.answer !== null) return <div className="ask-answer" data-testid="product-map.ask-answer"><small>{mt('ask.theirs', { name: nameOf(one), at: when(one.settled!) })}</small><Words markdown={one.answer} /></div>
  if (boxed(one)) return <div className="ask-lost" role="status"><p>{mt(`ask.${how(one)}` as LabelKey)}</p>{link && <a className="map-control" href={link}><MapIcon name="external" />{mt('ask.open')}</a>}</div>
  const now = how(one)
  return <ul className="ask-stands" role="status">
   {one.sent ? <li><MapIcon name="check" /><span>{mt('ask.told', { name: nameOf(one) })}</span></li> : <li><i /><span>{mt('ask.unsure')}</span></li>}
   {one.sent && one === last && now && <li className="ask-quiet"><i className={now === 'works' ? 'ask-turn' : undefined} /><span>{mt(`ask.${now}` as LabelKey)}</span></li>}
  </ul>
 }
 return <div className="ask-talk" data-testid="product-map.ask-talk">
  <button type="button" className="ask-row" aria-expanded={isOpen} onClick={() => pick(isOpen ? undefined : talk.id)}>
   <span><b>{first.said}</b><small>{mt('ask.you', { at: when(first.asked) })}{!isOpen && <> · {isNew(talk) ? <strong>{mt('ask.mark.new')}</strong> : mt(last.answer === null ? 'ask.mark.none' : 'ask.answered')}</>}</small></span><MapIcon name="chevron" />
  </button>
  {isOpen && <div className="ask-thread">
   {talk.all.map((one, n) => <div key={one.id} className={n ? 'ask-next' : undefined}>{n > 0 && <><b>{one.said}</b><small>{mt('ask.you', { at: when(one.asked) })}</small></>}{became(one)}</div>)}
   {link && last.id !== HELD && !boxed(last) && <a className="ask-link" href={link}><MapIcon name="external" />{mt('ask.open')}</a>}
  </div>}
 </div>
}

export function AskPanel({ asking, about, onClose }: { asking: Asking; about: About; onClose: () => void }) {
 const mt = useMapT(), box = useRef<HTMLTextAreaElement>(null), { words, kept, aside, whom, held, failed, listed, current, lost } = asking, panel = useRef<HTMLElement>(null)
 const subject = kept ?? about, other = kept && !same(kept, about), inList = listed.some(talk => lastOf(talk).id === HELD)
 const why = ({ why, command }: Whom) => <>{mt(`ask.why.${why}` as LabelKey)}{command && <code>{command}</code>}</>
 const failure = (failed: Whom) => <><b>{mt(failed.why === 'unsure' ? 'ask.unsure' : 'ask.failed')}</b> {why(failed)}</>
 useEffect(() => { box.current?.focus() }, [])
 useEffect(() => { panel.current!.scrollTop = 0 }, [subject.cards.join()])
 useEffect(() => { if (inList) panel.current!.querySelector('.ask-hold')?.scrollIntoView({ block: 'center' }) }, [inList])
 return <MapPanel ref={panel} aria-label={mt('ask.about', { what: subject.what })} className="product-map-detail product-map-ask" data-testid="product-map.ask-panel" onKeyDown={event => {
  if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.stopPropagation(); onClose() }
 }}>
  <MapPanelHeader className="product-map-detail-header" title={<strong>{subject.kind}</strong>}
   actions={<MapButton variant="ghost" icon="close" className="map-control-icon" aria-label={mt('ask.close')} onClick={onClose} />} />
  <h2 className="ask-name">{subject.name}</h2>
  {subject.rows.length === 1 ? <p className="ask-says">{subject.rows[0].says}</p>
   : <ul className="ask-rows">{subject.rows.slice(0, 5).map((row, at) => <li key={at}><span>{row.name}</span>{row.says}</li>)}{subject.rows.length > 5 && <li>{mt('ask.more', { n: subject.rows.length - 5 })}</li>}</ul>}
  {whom?.name && !current && !held && <p data-testid="product-map.ask-whom">{mt('ask.whom', { name: whom.name })}</p>}
  {lost && <p role="alert">{why(lost)}</p>}
  {listed.length > 0 && <section className="ask-list"><h3>{mt('ask.count', { n: countOf(listed) })}</h3>{listed.map(talk => <AskedTalk key={talk.id} talk={talk} asking={asking} />)}</section>}
  {held && !inList && <HeldQuestion asking={asking} />}
  {failed && <p role="alert" data-testid="product-map.ask-failed">{failure(failed)}</p>}
  {aside.map((one, at) => <div key={at} className="ask-other" data-testid="product-map.ask-aside">
   <div>{one.failed && <p role="alert">{failure(one.failed)}</p>}<p className="ask-quiet">{mt('ask.aside', { name: one.about!.name, words: one.words })}</p></div>
   <MapButton size="sm" icon="undo" data-testid="product-map.ask-resume" onClick={() => asking.resume(at)}>{mt('ask.resume')}</MapButton>
  </div>)}
  {whom?.why && !failed && <p role="alert" data-testid="product-map.ask-nobody">{why(whom)}</p>}
  {other && <div className="ask-other"><span>{mt(about.rows.length ? 'ask.now' : 'ask.here', { name: about.name })}</span><MapButton size="sm" data-testid="product-map.ask-move" onClick={asking.move}>{mt('ask.move', { what: about.what })}</MapButton></div>}
  {(whom?.id || words) && <form onSubmit={event => { event.preventDefault(); asking.send() }}>
   <div className="ask-along">
    <details><summary>{mt(current ? 'ask.alongOn' : 'ask.along', { what: subject.what })}</summary>
     {current && <p>{lastOf(current).said}</p>}
     <p>{subject.rows.map(({ name }) => name).join(mt('path.listSep')) || subject.name}</p>
     {subject.where && <p>{subject.where}</p>}
    </details>
    {current && <button type="button" className="ask-link" data-testid="product-map.ask-new" onClick={() => { asking.pick(); box.current?.focus() }}><MapIcon name="add" />{mt('ask.new')}</button>}
   </div>
   <MapTextArea ref={box} rows={2} maxLength={8000} value={words} aria-label={mt(current ? 'ask.on' : 'ask.about', { what: subject.what })} placeholder={mt(current ? 'ask.on' : 'ask.write', { what: subject.what })} data-testid="product-map.ask-words"
    onChange={event => asking.write(event.currentTarget.value)}
    onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); asking.send() } }} />
   <div className="ask-foot"><small>{mt('ask.noYes')}</small><MapButton type="submit" variant="primary" icon="send" disabled={!words.trim() || !whom?.id || Boolean(held)} data-testid="product-map.ask-send">{mt(held ? 'ask.wait' : words.trim() ? 'ask.send' : 'ask.first')}</MapButton></div>
  </form>}
 </MapPanel>
}
