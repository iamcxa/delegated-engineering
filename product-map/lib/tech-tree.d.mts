type Model = {
  cards: { id: string; text: string; state: string | null }[]
  placements: { board: string; card: string; rank?: number }[]
  dependencies?: { blocker: string; blocked: string }[]
}
export type Point = { x: number; y: number }
export type LaneCard = { card: string; x: number; y: number }
export type Lane = { x: number | null; cards: LaneCard[]; more: number }
export type Prerequisite = { card: string; targetsReached: number; distance: number; startable: boolean }
export const CARD_W: number
export const CARD_H: number
export const STEP_X: number
export const STEP_Y: number
export const PAD: number
export const LANE_GAP: number
export const LANE_LIMIT: number
export function treeLayout(model: Model): { positions: Record<string, Point>; shared: Record<string, number> }
export function focusLayout(model: Model, card: string): {
  positions: Record<string, Point>
  lanes: { left: Lane; right: Lane }
  owners: string[]
  otherBlockers: Record<string, number>
}
export function prerequisites(model: Model, targets: string[]): { ranked: Prerequisite[]; done: Prerequisite[] }
export type PathLook = 'target' | 'work' | 'donec' | 'path' | 'ctx' | 'faded'
export function pathHighlight(model: Model, targets: string[]): { looks: Record<string, PathLook>; reached: string[] }
export type CompactPoint = { x: number; y: number; w: number; h: number; column: number; stacked?: string; parent?: string }
export const COMPACT_H: number
export const COMPACT_STAR_W: number
export const COMPACT_STAR_H: number
export const COMPACT_GAP: number
export const COMPACT_STACK_GAP: number
export const COMPACT_INDENT: number
export const COMPACT_LEVEL_GAP: number
export const COMPACT_MIN_W: number
export const COMPACT_MAX_W: number
export function compactLayout(model: Model, options?: { columnWidth?: number; root?: string }): {
  positions: Record<string, CompactPoint>
  columns: number
  columnWidth: number
  width: number
  height: number
}
export type Chips = { status: 'not-started' | 'in-progress' | 'waiting' | 'done'; blocked: boolean; startable: boolean }
export function cardChips(model: Model): Record<string, Chips>
