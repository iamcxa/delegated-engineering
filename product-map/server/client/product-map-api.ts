import type { BatchSettings } from '../../lib/product-map.mjs'
import type { GoalsRecord } from '../../lib/timeline.mjs'
import { formatProductMapError } from '../../lib/product-map-labels.mjs'

export type SavedRevision = { card: string; text: string; revision: number }

export class ProductMapRequestError extends Error {
 constructor(
  message: string,
  public code: string,
  public messageCode?: string,
  public params?: Record<string, string | number>,
  public to: string[] = [],
 ) {
  super(message)
 }

 localizedMessage(locale?: string | null) {
  return formatProductMapError(this.messageCode ?? this.code, this.params, this.message, locale)
 }
}

export function mapRequest(action: 'goals'): Promise<GoalsRecord & { map: string }>
export function mapRequest(action: 'create', body: object): Promise<{ card: string; seen: string }>
export function mapRequest(action: 'take-away', body: { card: string; seen: string }): Promise<{ card: string; board?: string; back: string }>
export function mapRequest(action: 'bring-back', body: { back: string }): Promise<{ card: string; board?: string }>
export function mapRequest(action: 'reorder', body: { board: string; ordered: string[] }): Promise<{ board: string }>
export function mapRequest(action: 'project-parent', body: { card: string; board: string; linked: boolean }): Promise<{ card: string; board: string; linked: boolean }>
export function mapRequest(action: 'batch-settings', body: BatchSettings): Promise<{ batch_settings: BatchSettings }>
export function mapRequest(action: 'depend' | 'undepend', body: { blocker: string; blocked: string }): Promise<{ dependencies: { blocker: string; blocked: string }[] }>
export function mapRequest(action: 'load'): Promise<SavedRevision & { map: string }>
export function mapRequest(action: 'save' | 'publish' | 'discard', body?: object): Promise<SavedRevision>
export async function mapRequest(action: string, body?: object) {
 const response = await fetch('/product-map-api/' + action, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
  signal: AbortSignal.timeout(8000),
 })
 const result = await response.json()
 if (!response.ok) throw new ProductMapRequestError(result.error, result.code, result.messageCode, result.params, result.to)
 return result
}

// The page closes: the card he took away can no longer be brought back.
export const forgetTaken = (back: string) => { void fetch('/product-map-api/forget', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ back }), keepalive: true }) }
