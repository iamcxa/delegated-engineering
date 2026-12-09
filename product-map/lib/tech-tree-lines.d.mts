export type Box = { x: number; y: number; w: number; h: number; column?: number; stacked?: string }
export type Route = { blocker: string; blocked: string; points: [number, number][] }
export function roundedPath(points: [number, number][], radius?: number): string
export function containmentPath(parent: Box, box: Box): string
export function dependencyRoutes(boxes: Record<string, Box>, dependencies: { blocker: string; blocked: string }[]): Route[]
export function laneRoutes(boxes: Record<string, Box>, dependencies: { blocker: string; blocked: string }[]): Route[]
