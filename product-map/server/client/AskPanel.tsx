import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { post } from './looking'
import { MapButton, MapPanel, MapPanelHeader, MapTextArea, useMapT } from './ProductMapUI'
import type { LabelKey } from '../../lib/product-map-labels.mjs'

// What a question is about; `key` tells two apart.
export type About = { key: string; what: string; kind: string; name: string; where: string; rows: { name: string; says?: ReactNode }[] }
// With what the page said of itself then, as `selected` tells it.
type Then = About & { look: unknown }
// Who gets it, or why nobody does.
type Whom = { id?: string; name?: string; busy?: boolean; link?: string; why?: string; command?: string }
type Asked = { words: string; about: Then; to: string }
// As long as the line of .map-toast-countdown runs.
const HOLD = 5000

// A question on its way to the main first officer. It lives in this page only, and is gone with it.
export function useAsking(about: () => About, look: () => unknown) {
 const now = (): Then => ({ ...about(), look: look() })
 const [open, setOpen] = useState(false)
 const [words, setWords] = useState('')
 // Words stay with the thing they were begun on, as it was then.
 const [kept, setKept] = useState<Then>()
 const [whom, setWhom] = useState<Whom>()
 const [held, setHeld] = useState<Asked>()
 const [sending, setSending] = useState<Asked>()
 const [told, setTold] = useState<Asked & Whom>()
 const [failed, setFailed] = useState<Whom>()
 const waiting = useRef<{ asked: Asked; timer: number }>(undefined)

 const find = useCallback(async () => {
  try {
   const response = await post('asks', {})
   setWhom(response.ok ? await response.json() : { why: response.status === 404 ? 'older' : 'no-service' })
  } catch { setWhom({ why: 'no-service' }) }
 }, [])
 useEffect(() => {
  if (!open) return
  void find()
  window.addEventListener('focus', find)
  return () => window.removeEventListener('focus', find)
 }, [open, find])

 const back = ({ words, about }: Asked, failed?: Whom) => {
  setWords(more => [words, more].filter(text => text.trim()).join('\n'))
  setKept(about)
  setFailed(failed)
  setOpen(true)
 }
 const deliver = async (asked: Asked) => {
  waiting.current = undefined
  setSending(asked)
  let answer: Whom
  try {
   const response = await post('ask', { to: asked.to, question: asked.words, look: asked.about.look })
   answer = response.ok ? await response.json() : { why: 'not-sent' }
  } catch { answer = { why: 'unsure' } }
  setHeld(current => current === asked ? undefined : current)
  if (answer.why) { back(asked, answer); void find() } else setTold({ ...asked, ...answer })
 }
 const send = () => {
  if (!words.trim() || !whom?.id) return
  if (waiting.current) { window.clearTimeout(waiting.current.timer); void deliver(waiting.current.asked) }
  const here = now(), asked = { words: words.trim(), about: kept && kept.key !== here.key ? kept : here, to: whom.id }
  waiting.current = { asked, timer: window.setTimeout(() => void deliver(asked), HOLD) }
  setHeld(asked); setTold(undefined); setFailed(undefined); setWords(''); setKept(undefined)
 }
 const takeBack = () => {
  if (!waiting.current) return
  const { asked, timer } = waiting.current
  window.clearTimeout(timer)
  waiting.current = undefined
  setHeld(undefined)
  back(asked)
 }
 // He was told that it goes after five seconds, so it goes too when he closes the page before.
 useEffect(() => {
  const leave = () => {
   if (!waiting.current) return
   const { asked: { to, words, about }, timer } = waiting.current
   window.clearTimeout(timer)
   waiting.current = undefined
   void post('ask', { to, question: words, look: about.look }, true).catch(() => {})
  }
  window.addEventListener('pagehide', leave)
  return () => { window.removeEventListener('pagehide', leave); leave() }
 }, [])
 return {
  open, words, kept, whom, held, told, failed, send, takeBack,
  // It can be taken back only while it waits here.
  waits: held !== sending,
  write: (text: string) => { setWords(text); if (!text.trim()) setKept(undefined); else if (!kept) setKept(now()) },
  move: () => setKept(now()),
  show: () => setOpen(true),
  close: () => { setOpen(false); setTold(undefined); setFailed(undefined) },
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
 const mt = useMapT(), box = useRef<HTMLTextAreaElement>(null), { words, kept, whom, held, told, failed } = asking
 const subject = kept ?? about, other = kept && kept.key !== about.key, sent = told?.about.key === subject.key ? told : undefined
 const why = ({ why, command }: Whom) => <>{mt(`ask.why.${why}` as LabelKey)}{command && <code>{command}</code>}</>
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
  {failed && <p role="alert" data-testid="product-map.ask-failed"><b>{mt('ask.failed')}</b> {why(failed)}</p>}
  {whom?.why && !failed && <p role="alert" data-testid="product-map.ask-nobody">{why(whom)}</p>}
  {whom?.name && !sent && !held && <p data-testid="product-map.ask-whom">{mt('ask.whom', { name: whom.name })}</p>}
  {other && <div className="ask-other"><span>{mt('ask.now', { name: about.name })}</span><MapButton size="sm" data-testid="product-map.ask-move" onClick={asking.move}>{mt('ask.move', { what: about.what })}</MapButton></div>}
  {(whom?.id || words) && <form onSubmit={event => { event.preventDefault(); asking.send() }}>
   <details><summary>{mt('ask.along', { what: subject.what })}</summary>
    <p>{subject.rows.map(({ name }) => name).join(mt('path.listSep')) || subject.name}</p>
    {subject.where && <p>{subject.where}</p>}
    <p>{mt('ask.noYes')}</p>
   </details>
   <MapTextArea ref={box} rows={3} maxLength={8000} value={words} aria-label={mt('ask.about', { what: subject.what })} placeholder={mt('ask.write', { what: subject.what })} data-testid="product-map.ask-words"
    onChange={event => asking.write(event.currentTarget.value)}
    onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); asking.send() } }} />
   <MapButton type="submit" variant="primary" icon="send" disabled={!words.trim() || !whom?.id} data-testid="product-map.ask-send">{mt(words.trim() ? 'ask.send' : 'ask.first')}</MapButton>
  </form>}
 </MapPanel>
}
