type ProductMap = Parameters<typeof import('./product-map.mjs').project>[0]
export function readProductMap(file: string): ProductMap
export function writeProductMap(file: string, model: ProductMap, options?: { create?: boolean }): void
export function withMapLock<T>(file: string, fn: () => Promise<T>, options?: { timeoutMs?: number }): Promise<T>
