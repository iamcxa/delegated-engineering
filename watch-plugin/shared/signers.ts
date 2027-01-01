import type { Lone, Purpose, Step } from './work.ts';

export const isOver = (state: Step['state']) => ['done', 'skipped', 'unfinished'].includes(state);
export const urgency = ['waiting', 'stuck', 'working', 'silent', 'announced', 'paused'];
export const isActive = (step: { state: Step['state'] }) => urgency.includes(step.state);
// Whether the work is at that step now.
export const isAt = (step: Step) => !!step.needs || isActive(step);
// What nobody has begun.
export const ahead = (steps: Step[]) => steps.filter(step => step.state === 'queued' || step.state === 'todo');

// Who is at a piece of work: all that signed a step of it, the newest first, and the one that `holds` it now. That is who
// signed the steps it is at, or the next one; nobody where those are of several, or it is over.
export function signersOf(row: Purpose | Lone, by: (step: Step) => string | null = step => step.by) {
  const steps = 'steps' in row ? row.steps : [row];
  const newest = [...steps].sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
  const signers = [...new Set(newest.flatMap(step => by(step) ?? []))];
  const open = steps.filter(step => !isOver(step.state));
  const now = open.filter(isAt);
  const at = new Set((now.length ? now : ahead(open).slice(0, 1)).map(by));
  const holds = at.size === 1 ? [...at][0] : null;
  return { holds: holds ?? undefined, signers };
}
