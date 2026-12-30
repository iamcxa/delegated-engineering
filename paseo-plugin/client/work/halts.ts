import type { Step, Work } from '../../shared/work.ts';
import { ago, dayTime, isActive, openUnits, stepsIn, type Unit } from './model.ts';
import type { Stopped } from './stopped.ts';
import type { Piece, Place } from './view.ts';
import { labelled, placedSteps } from './whose.ts';
import type { Say } from './words.ts';

export type Halt = Stopped & { unit?: Unit; step?: Step };
export const whyOf = (row: Stopped, say: Say) => say(row.why === 'permission' ? 'permissionWhy' : 'errorWhy');
export const moverOf = (row: Stopped, say: Say) => say(row.why === 'permission' ? 'permissionWho' : 'errorWho');

// A ticket number is local to a run. Reuse the dispatcher's board and date checks, never a task label.
function findUnit(work: Work) {
  const steps = placedSteps(work);
  const units = openUnits(work);
  return (row: Stopped) => {
    const maker = work.boards.agents[row.id];
    const named = maker?.ticket && labelled(steps, { ...maker, task: null })[0];
    if (named) {
      const unit = units.find(unit => unit.id === (named.row.same_as ?? named.unit));
      if (unit) return { unit, matched: [named.step] };
    }
    const signed = (step: Step) => step.by === row.id && isActive(step);
    const mine = units.filter(unit => stepsIn(unit).some(signed));
    if (mine.length !== 1) return { matched: [] };
    return { unit: mine[0], matched: stepsIn(mine[0]).filter(signed) };
  };
}

export function stopsOf(work: Work, stopped: Stopped[]) {
  const halted = new Map<Step, Halt>();
  const agents: Halt[] = [];
  if (!stopped.length) return { agents, halted };
  const find = findUnit(work);
  for (const row of [...stopped].sort((a, b) => Number(a.why === 'error') - Number(b.why === 'error'))) {
    const { unit, matched } = find(row);
    const agent = { ...row, unit, step: matched.length === 1 ? matched[0] : undefined };
    agents.push(agent);
    for (const step of matched) if (!halted.has(step)) halted.set(step, agent);
  }
  return { agents, halted };
}

// The current block alone speaks for it. A note from an earlier stage can say the opposite.
export function wordsOf(step: Step) {
  const last = step.line.at(-1);
  const note = last ? last.notes.at(-1)?.text : step.note;
  return note?.trim() ? note : step.stage?.trim() ? step.stage : undefined;
}
// An unsigned mark leaves the previous signer on the ticket.
export function byProgram(step: Step) {
  const last = step.line.at(-1);
  return !(last ? last.by : step.by);
}
export function reasonOf(step: Step, say: Say) {
  const what = wordsOf(step);
  if (byProgram(step)) return step.line.length && what ? what : step.title;
  return what ? say('reported', { what }) : say('noWords');
}
export const blockedStep = (piece: Piece) => piece.steps.find(step => step.state === 'stuck') ?? piece.steps[0];

// Count each stopped agent even without a piece, and each separate block reported by the board.
export function blocksOf(place: Place, stopped: Halt[], open: Piece[], conversation?: string) {
  const visible = new Set(open.map(piece => piece.unit.id));
  const present = stopped.filter(row => !row.unit || visible.has(row.unit.id));
  const agents = present.filter(
    row =>
      place.kind === 'all' ||
      (place.kind === 'work'
        ? row.unit?.id === place.unit.id
        : row.id === place.whose.id || row.id === conversation || !!row.unit),
  );
  const others =
    place.kind === 'mine'
      ? stopped.filter(row => row.id !== place.whose.id && row.id !== conversation && !agents.includes(row))
      : [];
  const rank = (piece: Piece) => Number(!wordsOf(blockedStep(piece)));
  const pieces = open.filter(piece => piece.state === 'stuck').sort((a, b) => rank(a) - rank(b));
  return { agents, others, pieces, count: agents.length + pieces.length };
}

export function quietOf(step: Step, now: string, say: Say) {
  const at = step.state_since ?? step.updated;
  const count = Math.floor((Date.parse(now) - Date.parse(at)) / 3600000);
  const time = dayTime(at, now, say);
  const what = step.news || step.stage || step.note || say('notWritten');
  const quiet =
    count >= 24
      ? say('quietDays', { time: ago(at, now, say) })
      : say(count === 1 ? 'quietHour' : 'quietHours', { count });
  return [quiet, say('lastNews', { what, time })];
}
