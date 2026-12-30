export function workedOn(id: string): boolean
export function inAgentShell(): boolean
export function quote(value: string): string
export function printed(value: unknown, space?: number): string
export function signsShown(text: string): string
export function load(file: string): { model: { title: string }; cards: Map<string, { text: string }> }
export function standing(map: ReturnType<typeof load>, look: { selected: unknown[]; left_out?: number; boards: string[]; words?: Record<string, { text: string }> }): { first?: string; [key: string]: unknown }
