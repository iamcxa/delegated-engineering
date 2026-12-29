import type { Chips } from './tech-tree.mjs'
type Status = 'not-started' | 'in-progress' | 'waiting' | 'done'
type Named = { id: string; text: string }
type Yes = { day: string; by: string }
export type Waits = { for: string; since: string }
export type RecordGoal = Named & { revision: number; status: Status; day: string | null; reached: string | null; stands: { text: string; day: string; source: string } | null; agreed: Yes | null; run: 'running' | 'aside' | null; blockers: Named[]; bets: string[] }
export type RecordBet = Named & {
  revision: number; status: Status; days: number | null; start: string | null; end: string | null; taken: Yes | null
  waits: Waits | null; waiting: (Named & Waits & { status: Status })[]; blockers: Named[]; pieces: (Named & { status: Status })[]
  trades: Trade[]; seen?: Named[]
  why?: string | null; reached?: string | null; approach?: string | null; not_now?: string | null; time_up?: string | null; traps?: string | null
  since_taken?: { came?: Named[]; went?: Named[]; renamed?: (Named & { was: string })[] }
}
export type Cost = 'not counted' | { hours?: number; pushes_out?: string; fits?: boolean }
export type Trade = { id: string; in: (Named & { as?: string | null }) | null; out: Named | null; cost?: Cost; proposed: string; agreed: Yes | null; back: Yes | null; seen?: unknown }
export type Idea = { id: string; revision: number; words: string; day: string; place: string; cost: Cost; about: string | null; became: { state: 'kept' } | { state: 'dropped'; day: string } | { state: 'bet'; bet: string; day: string } }
export type Yours = { kind: 'goal'; goal: RecordGoal } | { bet: RecordBet; day: string } & ({ kind: 'over' } | { kind: 'trade'; trade: Trade } | { kind: 'wait'; name: string })
export type GoalsRecord = { rules: string[]; goals: RecordGoal[]; bets: RecordBet[]; ideas: Idea[]; toConfirm: number }
export type Bar = { bet: RecordBet; state: 'running' | 'next' | 'over'; start: string; from?: number; to?: number; before: boolean; after: boolean; left: number | null; stuck: boolean }
export type Row = { goal: RecordGoal; bars: Bar[]; others: { bet: RecordBet; state: 'open' | 'done' | 'taken' }[]; noneTaken?: boolean }
export const NEW_GOAL: 'new-goal'
export function today(): string
export function readRecord(model: any): GoalsRecord
export function timeline(record: GoalsRecord, today: string): { days: string[]; today: number; running: Row[]; other: Row[]; yours: Yours[]; ideas: { place: 'into' | 'bet' | 'goal' | 'unsaid'; ideas: Idea[] }[]; gone: Idea[] }
export type FaceLine = [key: string, values?: Record<string, string | number>, tone?: 'blank' | 'owner' | 'stuck']
// `moves`: the pieces of the bet should go on now, so that whatever holds them up is said in red.
export type Face = { look: 'goal' | 'taken' | 'open' | 'older' | 'piece'; inSight?: boolean; lines: FaceLine[]; more?: FaceLine[]; moves?: boolean; aside?: boolean }
export function standing(bet: RecordBet): 'taken' | 'done' | 'older' | 'open'
export function lacks(bet: RecordBet): { id: string; for: string; going: boolean; line: FaceLine }[]
export function shouldMove(bet: RecordBet, state: string): boolean
export function partsWords(statuses: string[]): FaceLine
export function faces(record: GoalsRecord, today: string): Record<string, Face>
export type Says = { chips?: Chips; lines: FaceLine[] }
export function mapSays(map: { model: { cards: { id: string }[]; placements: { board: string; card: string }[] }; chips: Record<string, Chips>; blockers: Record<string, string[]> }, faces: Record<string, Face>): Record<string, Says>
