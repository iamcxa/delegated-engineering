import { useEffect, useRef, useState } from 'react'
import { atom, type Editor } from 'tldraw'
import { faces, today, type Face, type GoalsRecord } from '../../lib/timeline.mjs'
import { mapRequest } from './product-map-api'

export type Read = { record: GoalsRecord & { map: string } | null; error: unknown; day: string; readAt?: Date }
const REFRESH_MS = 5000

const byEditor = new WeakMap<Editor, ReturnType<typeof atom<Record<string, Face>>>>()
// What each goal, bet and waiting piece says on its card.
export function facesOf(editor: Editor) {
 let own = byEditor.get(editor)
 if (!own) byEditor.set(editor, own = atom<Record<string, Face>>('card faces', {}))
 return own
}

// One read of the goals and bets for the timeline and the whiteboard.
export function useGoalsRecord(editor: Editor): Read {
 const [record, setRecord] = useState<Read['record']>(null)
 const [error, setError] = useState<unknown>(null)
 const [day, setDay] = useState(today)
 const readAt = useRef<Date>(undefined)
 useEffect(() => {
  let gone = false
  let asking = false
  let again = false
  let held = ''
  let soon = 0
  const ask = async () => {
   if (asking) { again = true; return }
   asking = true
   try {
    const next = await mapRequest('goals')
    if (gone) return
    const text = JSON.stringify(next)
    if (text !== held) { held = text; setRecord(next) }
    readAt.current = new Date()
    setError(null)
   } catch (failure) {
    if (!gone) setError(failure)
   } finally {
    asking = false
    if (again && !gone) { again = false; void ask() }
   }
  }
  const askSoon = () => { window.clearTimeout(soon); soon = window.setTimeout(() => { void ask() }, 200) }
  void ask()
  // An idea and a line of the product change nothing on the whiteboard, so the store alone cannot say that the record changed.
  // The day follows the clock, whether or not the record can be read.
  const timer = window.setInterval(() => { setDay(today()); if (document.visibilityState === 'visible') void ask() }, REFRESH_MS)
  const stop = editor.store.listen(askSoon, { scope: 'document' })
  window.addEventListener('focus', askSoon)
  return () => { gone = true; window.clearInterval(timer); window.clearTimeout(soon); stop(); window.removeEventListener('focus', askSoon) }
 }, [editor])
 useEffect(() => { facesOf(editor).set(record ? faces(record, day) : {}) }, [editor, record, day])
 return { record, error, day, readAt: readAt.current }
}
