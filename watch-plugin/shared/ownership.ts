import type { Step, Work } from './work.ts';

// An absent entry leaves the old signer and label rules in force. Null is an
// unresolved mirror: even the agent that wrote it cannot claim it by label.
function index(work: Work) {
  const { boards, register } = work;
  const officers = new Set(boards.starters);
  const explicit = new Map<string, string | null>();
  for (const piece of register?.pieces ?? []) {
    if (piece.legacy) continue;
    explicit.set(piece.id, piece.owner);
    if (piece.owner) officers.add(piece.owner);
  }
  const steps = new Map<Step, string | null>();
  function resolve(step: Step, whole?: string) {
    const record = step.piece_id ?? whole;
    if (record && explicit.has(record)) return explicit.get(record);
    if (boards.agents_read && step.mirror_owner !== undefined) return step.mirror_owner;
    if (step.by && officers.has(step.by)) return step.by;
  }
  function take(step: Step, whole?: string) {
    const owner = resolve(step, whole);
    if (owner === undefined) return;
    steps.set(step, owner);
  }
  for (const row of boards.purposes) for (const step of row.steps) take(step, row.piece_id);
  for (const ticket of boards.tickets) take(ticket);
  const responsible = (step: Step) => (steps.has(step) ? (steps.get(step) ?? null) : step.by);
  return { officers, steps, responsible };
}

const known = new WeakMap<Work, ReturnType<typeof index>>();
export function ownership(work: Work) {
  let found = known.get(work);
  if (!found) {
    found = index(work);
    known.set(work, found);
  }
  return found;
}
