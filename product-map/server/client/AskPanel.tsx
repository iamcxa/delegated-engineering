import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { post } from './looking'
import { MapButton, MapPanel, MapPanelHeader, MapTextArea, useMapT } from './ProductMapUI'
import type { LabelKey } from '../../lib/product-map-labels.mjs'

// What a question is about: what is selected (`key`, empty for the whole screen) on which board.
export type About = { board: string; key: string; what: string; kind: string; name: string; where: string; rows: { name: string; says?: ReactNode }[] }
// With what the page said of itself then, as `selected` tells it, and the map it had loaded.
type Then = About & { look: unknown; map?: string }
// Who gets it, or why nobody does.
type Whom = { id?: string; name?: string; busy?: boolean; link?: string; why?: string; command?: string }
// Words stay with the thing they were begun on, as it was then. `failed`: why they came back; it stays with them too.
type Draft = { words: string; about?: Then; failed?: Whom }
type Asked = { words: string; about: Then; to: string; failed?: Whom }
const same = (one?: About, other?: About) => one?.board === other?.board && one?.key === other?.key
// As long as the line of .map-toast-countdown runs.
const HOLD = 5000

// A question on its way to the main first officer. It lives in this page only, and is gone with it.
export function useAsking(about: () => About, look: () => unknown, map?: string) {
 const now = (): Then => ({ ...about(), look: look(), map })
 const [open, setOpen] = useState(false)
 // `aside`: words that came back while he had begun on something else.
 const [{ draft, aside }, setText] = useState<{ draft: Draft; aside: Draft[] }>({ draft: { words: '' }, aside: [] })
 const { words, about: kept, failed } = draft, change = (to: (draft: Draft) => Draft) => setText(({ draft, aside }) => ({ draft: to(draft), aside }))
 const [whom, setWhom] = useState<Whom>()
 const [held, setHeld] = useState<Asked>()
 const [sending, setSending] = useState<Asked>()
 const [told, setTold] = useState<Asked & Whom>()
 const waiting = useRef<{ asked: Asked; timer: number }>(undefined)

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

 const back = ({ words, about }: Asked, failed?: Whom) => {
  setText(({ draft, aside }) => draft.words.trim() && (draft.failed || !same(draft.about, about))
   ? { draft, aside: [...aside, { words, about, failed }] }
   : { draft: { words: [words, draft.words].filter(text => text.trim()).join('\n'), about, failed }, aside })
  setOpen(true)
 }
 const deliver = async (asked: Asked) => {
  waiting.current = undefined
  setSending(asked)
  let answer: Whom
  try {
   const response = await post('ask', { to: asked.to, question: asked.words, look: asked.about.look }, { map: asked.about.map })
   // An answer of 500 and more says nothing about what happened before it.
   answer = response.ok ? await response.json() : { why: response.status === 409 ? 'other-map' : response.status < 500 ? 'not-sent' : 'unsure' }
  } catch { answer = { why: 'unsure' } }
  // Drawn at once: what he does next is done to what he sees.
  flushSync(() => {
   setHeld(current => current === asked ? undefined : current)
   if (answer.why) back(asked, answer); else setTold({ ...asked, ...answer })
  })
  if (answer.why) void find()
 }
 const send = () => {
  if (!words.trim() || !whom?.id || held) return
  const here = now(), asked = { words: words.trim(), about: kept && !same(kept, here) ? kept : here, to: whom.id, failed }
  waiting.current = { asked, timer: window.setTimeout(() => void deliver(asked), HOLD) }
  setHeld(asked); setTold(undefined); change(() => ({ words: '' }))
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
   const { asked: { to, words, about }, timer } = waiting.current
   window.clearTimeout(timer)
   waiting.current = undefined
   setHeld(undefined)
   void post('ask', { to, question: words, look: about.look }, { map: about.map, keepalive: true }).catch(() => {})
  }
  window.addEventListener('pagehide', leave)
  return () => { window.removeEventListener('pagehide', leave); leave() }
 }, [])
 // It can be taken back only while it waits here.
 const waits = held !== sending
 // On its way it may still come back, and only to this page.
 const unsent = Boolean(words.trim() || aside.length || held)
 useEffect(() => {
  if (!unsent) return
  const stay = (event: BeforeUnloadEvent) => event.preventDefault()
  window.addEventListener('beforeunload', stay)
  return () => window.removeEventListener('beforeunload', stay)
 }, [unsent])
 return {
  open, words, kept, aside, whom, held, told, failed, waits, send, takeBack,
  write: (text: string) => change(draft => text.trim() ? { ...draft, words: text, about: draft.about ?? now() } : { words: text }),
  move: () => change(({ words }) => ({ words, about: now() })),
  // What stands in the box changes places with it.
  resume: (at: number) => setText(({ draft, aside }) => ({ draft: aside[at], aside: aside.flatMap((one, n) => n !== at ? [one] : draft.words.trim() ? [draft] : []) })),
  show: () => setOpen(true),
  close: () => { setOpen(false); setTold(undefined) },
 }
}
type Asking = ReturnType<typeof useAsking>

// His question, while he can still take it back.
export function HeldQuestion({ asking: { held, waits, takeBack } }: { asking: Asking }) {
 const mt = useMapT()
 return held ? <div role="status" className="ask-held" data-testid="product-map.ask-held">
  <p>{held.words}</p>
  <div><span>{mt(waits ? 'ask.held' : 'ask.sending')}</span>{waits && <MapButton size="sm" icon="undo" data-testid="product-map.ask-undo" onClick={takeBack}>{mt('ask.takeBack')}</MapButton>}</div>
  {waits && <i className="map-toast-countdown" />}
 </div> : null
}

export function AskPanel({ asking, about, onClose }: { asking: Asking; about: About; onClose: () => void }) {
 const mt = useMapT(), box = useRef<HTMLTextAreaElement>(null), { words, kept, aside, whom, held, told, failed } = asking
 const subject = kept ?? about, other = kept && !same(kept, about), sent = same(told?.about, subject) ? told : undefined
 const why = ({ why, command }: Whom) => <>{mt(`ask.why.${why}` as LabelKey)}{command && <code>{command}</code>}</>
 const failure = (failed: Whom) => <><b>{mt(failed.why === 'unsure' ? 'ask.unsure' : 'ask.failed')}</b> {why(failed)}</>
 useEffect(() => { box.current?.focus() }, [])
 return <MapPanel aria-label={mt('ask.about', { what: subject.what })} className="product-map-detail product-map-ask" data-testid="product-map.ask-panel" onKeyDown={event => {
  if (event.key === 'Escape' && !event.nativeEvent.isComposing) { event.stopPropagation(); onClose() }
 }}>
  <MapPanelHeader className="product-map-detail-header" title={<strong>{subject.kind}</strong>}
   actions={<MapButton variant="ghost" icon="close" className="map-control-icon" aria-label={mt('ask.close')} onClick={onClose} />} />
  <h2 className="ask-name">{subject.name}</h2>
  {subject.rows.length === 1 ? <p className="ask-says">{subject.rows[0].says}</p>
   : <ul className="ask-rows">{subject.rows.slice(0, 5).map((row, at) => <li key={at}><span>{row.name}</span>{row.says}</li>)}{subject.rows.length > 5 && <li>{mt('ask.more', { n: subject.rows.length - 5 })}</li>}</ul>}
  {held && <HeldQuestion asking={asking} />}
  {sent && <div role="status" data-testid="product-map.ask-told">
   <p>{mt('ask.told', { name: sent.name })}{sent.busy && mt('ask.busy')}</p>
   <p className="ask-quiet">{mt('ask.yours', { words: sent.words })}</p>
   {sent.link && <a className="tt-link" href={sent.link}>{mt('ask.open')}</a>}
  </div>}
  {failed && <p role="alert" data-testid="product-map.ask-failed">{failure(failed)}</p>}
  {aside.map((one, at) => <div key={at} className="ask-other" data-testid="product-map.ask-aside">
   <div>{one.failed && <p role="alert">{failure(one.failed)}</p>}<p className="ask-quiet">{mt('ask.aside', { name: one.about!.name, words: one.words })}</p></div>
   <MapButton size="sm" icon="undo" data-testid="product-map.ask-resume" onClick={() => asking.resume(at)}>{mt('ask.resume')}</MapButton>
  </div>)}
  {whom?.why && !failed && <p role="alert" data-testid="product-map.ask-nobody">{why(whom)}</p>}
  {whom?.name && !sent && !held && <p data-testid="product-map.ask-whom">{mt('ask.whom', { name: whom.name })}</p>}
  {other && <div className="ask-other"><span>{mt(about.rows.length ? 'ask.now' : 'ask.here', { name: about.name })}</span><MapButton size="sm" data-testid="product-map.ask-move" onClick={asking.move}>{mt('ask.move', { what: about.what })}</MapButton></div>}
  {(whom?.id || words) && <form onSubmit={event => { event.preventDefault(); asking.send() }}>
   <details><summary>{mt('ask.along', { what: subject.what })}</summary>
    <p>{subject.rows.map(({ name }) => name).join(mt('path.listSep')) || subject.name}</p>
    {subject.where && <p>{subject.where}</p>}
    <p>{mt('ask.noYes')}</p>
   </details>
   <MapTextArea ref={box} rows={3} maxLength={8000} value={words} aria-label={mt('ask.about', { what: subject.what })} placeholder={mt('ask.write', { what: subject.what })} data-testid="product-map.ask-words"
    onChange={event => asking.write(event.currentTarget.value)}
    onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); asking.send() } }} />
   <MapButton type="submit" variant="primary" icon="send" disabled={!words.trim() || !whom?.id || Boolean(held)} data-testid="product-map.ask-send">{mt(held ? 'ask.wait' : words.trim() ? 'ask.send' : 'ask.first')}</MapButton>
  </form>}
 </MapPanel>
}
