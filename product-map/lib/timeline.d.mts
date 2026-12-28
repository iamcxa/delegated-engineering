type Status = 'not-started' | 'in-progress' | 'waiting' | 'done'
type Named = { id: string; text: string }
type Yes = { day: string; by: string }
export type Waits = { for: string; since: string }
export type RecordGoal = Named & { revision: number; status: Status; reached: string | null; stands: { text: string; day: string; source: string } | null; agreed: Yes | null; run: 'running' | 'aside' | null; blockers: Named[]; bets: string[] }
export type RecordBet = Named & {
  revision: number; status: Status; days: number | null; start: string | null; end: string | null; taken: Yes | null
  waits: Waits | null; waiting: (Named & Waits)[]; blockers: Named[]; pieces: (Named & { status: Status })[]
  trades: Record<string, unknown>[]; seen?: Named[]
}
export type GoalsRecord = { rules: string[]; goals: RecordGoal[]; bets: RecordBet[]; ideas: Record<string, unknown>[] }
export type Bar = { bet: RecordBet; state: 'running' | 'next' | 'over'; from?: number; to?: number; before: boolean; after: boolean; left: number | null; stuck: boolean }
export type Row = { goal: RecordGoal; bars: Bar[]; others: { bet: RecordBet; state: 'open' | 'done' }[] }
export function today(): string
export function readRecord(model: any): GoalsRecord
export function timeline(record: GoalsRecord, today: string): { days: string[]; today: number; running: Row[]; other: Row[] }
