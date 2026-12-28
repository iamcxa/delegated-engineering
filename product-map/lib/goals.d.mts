export function today(): string
export function heldBy(model: any, change: any): any
export function applyChange(model: any, change: any, by?: string, day?: string): { unchanged?: boolean; trade?: string; moved?: boolean }
