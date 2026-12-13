type Model = {
  cards: { id: string; text: string; state: string | null }[]
  placements: { board: string; card: string; rank?: number }[]
  dependencies: { blocker: string; blocked: string }[]
}
type Chips = { status: 'not-started' | 'in-progress' | 'waiting' | 'done'; blocked: boolean; startable: boolean }
export type ListView = 'waiting' | 'ready' | 'all'
export type ListRow = {
  id: string; title: string; parent: string | null; parentTitle: string; role: string
  status: Chips['status']; leaf: boolean; startable: boolean; blockers: number; known: boolean
}
export type Written = { card: string; before: string | null; saved: { card: string; text: string; revision: number }; unpublished?: boolean }
export const LIST_VIEWS: ListView[]
export function openBlockers(model: Model, chips: Record<string, Chips>, card: string, effective?: (card: string) => string[]): { direct: string[]; inherited: string[] }
export function listRows(model: Model, chips?: Record<string, Chips>): ListRow[]
export function viewRows(rows: ListRow[], view: ListView, query?: string): ListRow[]
export function viewCounts(rows: ListRow[]): Record<ListView, number>
export function chainOf(model: Model, chips: Record<string, Chips>, card: string): {
  chain: string[]; notDone: string[]; direct: string[]; inherited: string[]; waiting: string[]
}
export function pathOf(model: Model, card: string): string[]
export class Unpublished extends Error {
  constructor(cause: unknown, entry: Omit<Written, 'card'>)
  cause: unknown
  entry: Omit<Written, 'card'>
}
export function runBatch(cards: string[], write: (card: string) => Promise<Omit<Written, 'card'>>, onProgress?: (done: number, total: number) => void): Promise<{ written: Written[]; stopped: { card: string; error: unknown; persisted: boolean } | null }>
export function undoBatch(written: Written[], restore: (entry: Written) => Promise<unknown>): Promise<{ restored: string[]; stopped: { card: string; error: unknown } | null }>
