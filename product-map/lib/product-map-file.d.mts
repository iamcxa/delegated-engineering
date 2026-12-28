type ProductMap = Parameters<typeof import('./product-map.mjs').project>[0]
export function readProductMap(file: string): ProductMap
export function writeProductMap(file: string, model: ProductMap, options?: { create?: boolean; by?: string }): void
export const MAP_HEADER: 'x-blueprint-map'
export function mapName(file: string): string
export function mapLockPath(file: string): string
export function withMapLock<T>(file: string, fn: (target: string) => Promise<T>, options?: { timeoutMs?: number }): Promise<T>
export function recordRoomDir(file: string, rooms: string): void
