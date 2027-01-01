import type { Question, Step, Work } from './work.ts';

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
  const questions = new Map<string, string | null>();
  function resolve(step: Step, whole?: string) {
    const record = step.piece_id ?? whole;
    if (record && explicit.has(record)) return explicit.get(record);
    if (step.mirror_owner !== undefined) return boards.agents_read ? step.mirror_owner : null;
    if (step.by && officers.has(step.by)) return step.by;
  }
  function take(step: Step, whole?: string) {
    const owner = resolve(step, whole);
    if (owner === undefined) return;
    steps.set(step, owner);
    for (const key of step.questions) questions.set(key, owner);
  }
  for (const row of boards.purposes) for (const step of row.steps) take(step, row.piece_id);
  for (const ticket of boards.tickets) take(ticket);
  return { officers, steps, questions };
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

export const questionOwner = (questions: Map<string, string | null> | undefined, row: Question) =>
  questions?.has(row.key) ? questions.get(row.key) : row.by;
