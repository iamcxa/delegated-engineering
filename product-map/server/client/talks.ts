import type { Question as Kept } from '../../lib/questions.mjs'

// `version` names the answer as the service read it, its words and its time.
export type Question = Kept & { version?: string }

type Shown = { card?: string; from?: Shown; to?: Shown; holds?: Shown[]; over?: Shown[] }
// A drawing stands for the cards it lies over, holds or joins.
export const cardsOf = ({ card, from, to, holds = [], over = [] }: Shown): string[] => card ? [card] : [from, to, ...holds, ...over].flatMap(one => one ? cardsOf(one) : [])

// A question and those that go on from it, the first one first. `here`: those of them about the cards he looks at. One may go on from another about fewer cards.
export type Talk = { id: string; all: Question[]; here: Question[] }
export const lastOf = (talk: Talk) => talk.all.at(-1)!
// The cards a question stands at. One about the whole screen stands at the card whose board was open.
const cardsWith = ({ cards, board }: Question) => cards.length ? cards : [board]

export function talksOf(questions: Question[]): Talk[] {
 const talks: Talk[] = [], of = new Map<string, Talk>()
 for (const one of questions) {
  const before = one.before ? of.get(one.before) : undefined, talk = before ?? { id: one.id, all: [], here: [] }
  talk.all.push(one)
  talk.here.push(one)
  of.set(one.id, talk)
  if (!before) talks.unshift(talk)
 }
 return talks
}
// Those about all of these cards.
export const talksAt = (talks: Talk[], cards: string[]) => talks.map(talk => ({ ...talk, here: talk.all.filter(one => cards.every(card => cardsWith(one).includes(card))) })).filter(({ here }) => here.length)
// What he sees counted: each question, also one that goes on from another.
export const countOf = (talks: Talk[]) => talks.reduce((n, { here }) => n + here.length, 0)
export const waitsHere = (talk: Talk) => talk.here.at(-1)!.answer === null
export const isNew = (talk: Talk) => talk.here.some(({ answer, opened }) => answer !== null && !opened)
// The one he comes back to: a new answer first, then where he asked last.
export const firstOpen = (talks: Talk[]) => talks.find(isNew) ?? [...talks].sort((a, b) => b.here.at(-1)!.asked.localeCompare(a.here.at(-1)!.asked))[0]

export type Mark = { says: 'new' | 'none' | 'had'; n: number }
// `open`: the talk he has before him.
export function marksOf(talks: Talk[], open?: string): Record<string, Mark> {
 const cards = new Set(talks.flatMap(({ all }) => all.flatMap(cardsWith)))
 return Object.fromEntries([...cards].map(card => {
  const here = talksAt(talks, [card])
  return [card, { says: here.some(talk => talk.id !== open && isNew(talk)) ? 'new' : here.some(waitsHere) ? 'none' : 'had', n: countOf(here) }]
 }))
}

// What became of a question without an answer. Paseo gives a waiting message to an agent as soon as its turn ends, so one that rests has had it. It does not say what an agent works on: after a while that is hardly this question. Nothing is said while the message may still be on its way.
const ON_ITS_WAY = 10_000, LONG = 30 * 60_000
export type Agent = { name: string; busy: boolean; link?: string }
export function stands({ sent }: Question, agent: Agent | undefined, now = Date.now()): 'unsure' | 'unseen' | 'works' | 'waits' | 'stopped' | undefined {
 if (!sent) return 'unsure'
 if (!agent) return 'unseen'
 const since = now - Date.parse(sent)
 return agent.busy ? since > LONG ? 'waits' : 'works' : since < ON_ITS_WAY ? undefined : 'stopped'
}
