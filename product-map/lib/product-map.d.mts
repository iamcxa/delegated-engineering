import type { ProjectedWarning } from './product-map-labels.mjs'

export const room: string
export const star: string
export const pageLimit: number
export const schemaVersion: number
export const schemaDocumentation: { rank: string }
export const MINDMAP_ROOT_WIDTH: number
export const MINDMAP_CARD_X: number
export const FRAME_PAD_X: number
export const FRAME_PAD_TOP: number
export const FRAME_PAD_BOTTOM: number
export const FRAME_GAP_Y: number
export const FRAME_COLS: number
export type CardSpace = { name: 'goals' | 'bets' | 'pieces'; width: number; height: number; stride: number; frameWidth: number; frameGap: number }
export function cardSpace(board: string, type?: string): CardSpace
export function pageId(card: string): string
export function placementId(board: string, card: string): string
export function shapeId(placement: string): string
export function orphanShapeId(card: string): string
export function normalizeCardType(type?: string): string | undefined
export function convertLegacyModelInMemory(model: any): any
export type Milestone = { id: string; name: string; target_day?: string }
export type BatchSettings = { length_days: number; working_days_per_week: number; daily_minutes: number }
export type CycleSettings = BatchSettings
export type CardPlan = {
 workload_minutes?: number
 appetite_minutes?: number
 batch?: string
 start?: string
 end?: string
 target_day?: string
}
export type WorkloadInfo =
 | { kind: 'leaf'; workload?: number }
 | { kind: 'rollup'; sum: number; appetite?: number; over: boolean }
type ProjectedNoteMeta = {
 card: string
 board: string
 placement?: string
 unreachable?: boolean
 renderedText: string
 seen?: string
 revision: number
 plan?: CardPlan
 warning?: ProjectedWarning | string
 cardType?: string
 milestones?: Milestone[]
 milestone?: string
 state?: string | null
 rank?: number
}
export function projectedNoteMeta(shape: { id: string; type: string; meta: Record<string, unknown> } | null | undefined): ProjectedNoteMeta | undefined
export class ProductMapError extends Error {
 constructor(code: string, message: string, status?: number, detail?: { messageCode?: string; params?: Record<string, string | number>; to?: string[] })
 code: string
 status: number
 messageCode: string
 params?: Record<string, string | number>
 to?: string[]
}
type Card = { type?: string; id: string; text: string; state: string | null; revision?: number; plan?: CardPlan; milestones?: Milestone[]; milestone_id?: string }
type ProductMap = { schema_version?: number; schema?: Record<string, string>; batch_settings?: BatchSettings; dependencies?: { blocker: string; blocked: string }[]; cycle_settings?: BatchSettings; title: string; cards: Card[]; placements: { board: string; card: string; rank?: number }[] }
export function validateProductMap(model: any, options?: { allowBroken?: boolean }): any
export function validateBatchSettings(settings: any): void
export function addDependency(model: ProductMap, blocker: string, blocked: string): void
export function removeDependency(model: ProductMap, blocker: string, blocked: string): void
export function validateCycleSettings(settings: any): void
export function requireCapacity(pages: number): void
export function noteText(shape: any): string
export function normalizeRanks(model: any): any
export function reorderPlacements(model: any, board: string, orderedCards: string[]): any
export function setBetParent(model: any, betId: string, outcomeId: string, linked: boolean): { changed: boolean }
export function setProjectParent(model: any, projectId: string, initiativeId: string, linked: boolean): { changed: boolean }
export function descendantCount(children: Map<string, Iterable<string>>, cardId: string): number
export function cardWorkloadInfo(cards: Map<string, any>, children: Map<string, Iterable<string>>, types: Map<string, string | undefined>, cardId: string): WorkloadInfo
export function project(model: ProductMap, existing: Map<string, any>, onlyCard?: string): any[]
export function revisionOf(card: Card): number
export function seenOf(card: Card): string
export function cardStatus(cards: Map<string, any>, children: Map<string, Iterable<string>>, id: string): 'not-started' | 'in-progress' | 'waiting' | 'done'
export function readEdit(model: ProductMap, records: Map<string, any>, input: unknown): { card: Card; changed: boolean }
export function hierarchy(model: any, children?: Map<string, Set<string>>): Map<string, string | undefined>
export function withHierarchy(model: any): any
