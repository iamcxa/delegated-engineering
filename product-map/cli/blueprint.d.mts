export function workedOn(id: string): boolean
export function inAgentShell(): boolean
export function quote(value: string): string
export function printed(value: unknown, space?: number): string
export function load(file: string): { model: { title: string } }
export function standing(map: ReturnType<typeof load>, look: { selected: unknown[]; left_out?: number }): { first?: string; [key: string]: unknown }
