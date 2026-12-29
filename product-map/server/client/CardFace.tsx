import { useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
import type { Editor } from 'tldraw'
import type { Chips } from '../../lib/tech-tree.mjs'
import type { Face, FaceLine } from '../../lib/timeline.mjs'
import type { LabelKey } from '../../lib/product-map-labels.mjs'
import { t } from '../../lib/product-map-labels.mjs'
import { CardChips } from './TechTreeChips'

const Line = ({ line: [key, values, tone], locale }: { line: FaceLine; locale: string }) => {
 const text = t(key as LabelKey, values, locale)
 return <span className="card-line" data-tone={tone}>{text}</span>
}

// A card keeps the room its board gives it. When a word on it is cut off, it opens downwards to all of them while the pointer is on it.
export function CardBox({ width, height, scale, children, ...card }: { width: number; height: number; scale: number; children: ReactNode } & HTMLAttributes<HTMLDivElement> & { [data: `data-${string}`]: string | undefined }) {
 const face = useRef<HTMLDivElement>(null)
 const [open, setOpen] = useState(false)
 const cut = () => [...face.current!.querySelectorAll('.ia-canvas-title, .card-line')].some(at => at.scrollHeight > at.clientHeight + 1 || at.scrollWidth > at.clientWidth + 1)
 return <div className="card-space" data-open={open || undefined} style={{ width, height, ...(scale !== 1 ? { transform: `scale(${scale})`, transformOrigin: 'top left' } : {}) }}
  onPointerEnter={event => setOpen(event.pointerType === 'mouse' && !event.buttons && cut())} onPointerLeave={() => setOpen(false)} onPointerDown={() => setOpen(false)}>
  <div ref={face} className="ia-canvas-card" {...card}>{children}</div>
 </div>
}

type Doors = { agreed: (bet: string, by: HTMLElement) => void; days: (bet: string) => void; undo: (card: string) => void; half: (goal: string) => void }
const doorsByEditor = new WeakMap<Editor, { current?: Doors }>()
export function cardDoors(editor: Editor) {
 let doors = doorsByEditor.get(editor)
 if (!doors) doorsByEditor.set(editor, doors = {})
 return doors
}

// Kind and order are said by the column; what is left for the card is its name and how it stands.
export function CardFace({ card, doors, title, face, offer, parts, blockers, moves, chips, workload, locale }: {
 card: string
 doors: { current?: Doors }
 title: string
 face?: Face
 // What he can do with it now that he could not a moment ago: take it back, or go on with the words he left under it.
 offer?: 'undo' | 'half'
 parts?: FaceLine
 blockers: string[]
 moves?: boolean
 chips?: Chips
 workload: { text: string; full: string; over: boolean; hasValue: boolean }
 locale: string
}) {
 const minutes = workload.hasValue && <span className="product-map-card-plan" data-over-appetite={workload.over ? 'true' : undefined} role={workload.over ? 'status' : undefined}
  title={workload.full} aria-label={workload.full}>{workload.text}</span>
 const after: FaceLine[] = face?.look === 'piece' ? [] : blockers.map(name => ['time.after', { name }, moves ? 'stuck' : undefined])
 const door = (key: 'card.agreed' | 'card.days' | 'card.undo' | 'card.half', open: (by: HTMLElement) => void) => <button type="button" className="card-door" data-open-bet={key === 'card.agreed' ? card : undefined}
  onPointerDown={event => event.stopPropagation()} onClick={event => open(event.currentTarget)}>{t(key, undefined, locale)}</button>
 const offered = offer && door(`card.${offer}`, () => doors.current?.[offer](card))
 const doorOf = (row: number) => face?.look !== 'taken' ? row === 0 && offered : row === 0 ? door('card.agreed', by => doors.current?.agreed(card, by)) : door('card.days', () => doors.current?.days(card))
 return <>
  <strong className="ia-canvas-title">{title}</strong>
  {face && face.look !== 'piece' ? <>
   {[face.lines, face.more ?? []].filter(lines => lines.length || face.look === 'taken').map((lines, at) => <div key={at} className="card-lines">{lines.map(line => <Line key={JSON.stringify(line)} line={line} locale={locale} />)}{at === 0 && minutes}{doorOf(at)}</div>)}
  </> : <div className="card-lines ia-canvas-card-foot">
   {face ? face.lines.map(line => <Line key={line[0]} line={line} locale={locale} />) : <CardState chips={chips} waits={after.length > 0} locale={locale} />}
   {after.map(line => <Line key={JSON.stringify(line)} line={line} locale={locale} />)}
   {parts && <Line line={parts} locale={locale} />}
   {minutes}{offered}
  </div>}
 </>
}

// What a card waits for is said in words beside it, so the short mark for it stays away.
function CardState({ chips, waits, locale }: { chips?: Chips; waits: boolean; locale: string }) {
 if (!chips) return null
 if (chips.status === 'not-started' && (chips.blocked || !chips.startable)) return waits ? null : <Line line={['status.notStarted']} locale={locale} />
 return <CardChips chips={{ ...chips, blocked: false }} locale={locale} />
}
