type ProductMap = Parameters<typeof import('./product-map.mjs').project>[0]
export function readProductMap(file: string): ProductMap
export function writeProductMap(file: string, model: ProductMap, options?: { create?: boolean }): void
