export type Taken = { card: any; level?: string; cardAt: number; board?: string; edgeAt: number; order?: string[] }
export function heldOn(model: any, id: string, worked: (id: string) => boolean): { key: string; params: Record<string, string | number>; to: string[] } | undefined
export function takeAway(model: any, asked: { card: string; revision: number }, worked: (id: string) => boolean): Taken
export function bringBack(model: any, taken: Taken): void
