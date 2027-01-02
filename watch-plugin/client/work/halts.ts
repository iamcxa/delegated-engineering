import type { Step, Work } from '../../shared/work.ts';
import { ago, dayTime, isActive, isOver, openUnits, stepsIn, type Unit } from './model.ts';
import { noticeDelay, type Stopped } from '../../shared/stops.ts';
import type { Piece, Place } from './view.ts';
import { inConversation, labelled, placedSteps } from './whose.ts';
import type { Say } from './words.ts';

export type Halt = Stopped & { unit?: Unit; step?: Step; observed?: number; helpers?: number };
export function whyOf(row: Stopped, say: Say) {
  const detail = row.detail ?? row.parent?.detail;
  if (row.why === 'permission') {
    if (detail) return detail;
    if (row.command || row.parent?.command) return say('runCommand');
    return say('permissionWhy');
  }
  const why = say('errorWhy');
  return detail ? say('stopDetail', { why, detail }) : why;
}

// A ticket number is local to a run. Reuse the dispatcher's board and date checks, never a task label.
function findUnit(work: Work) {
  const steps = placedSteps(work);
  const units = openUnits(work);
  return (row: Stopped) => {
    const replaced = (step: Step) => {
      const { by, at } = step.last_signed ?? { by: step.by, at: step.updated };
      return by && by !== row.id && Date.parse(at) > Date.parse(row.since);
    };
    const maker = work.boards.agents[row.id];
    const named = maker?.ticket && labelled(steps, { ...maker, task: null })[0];
    if (named && !isOver(named.step.state)) {
      if (replaced(named.step)) return {};
      const unit = units.find(unit => unit.id === (named.row.same_as ?? named.unit));
      if (unit) return { unit, step: named.step };
    }
    const signed = (step: Step) =>
      step.by === row.id &&
      (step.mirror_owner === undefined || step.mirror_owner === row.id) &&
      isActive(step) &&
      !replaced(step);
    const [latest] = units
      .flatMap(unit =>
        stepsIn(unit)
          .filter(signed)
          .map(step => ({ unit, step })),
      )
      .sort((a, b) => Date.parse(b.step.updated) - Date.parse(a.step.updated));
    if (!latest) return {};
    const { unit, step } = latest;
    return { unit, step: stepsIn(unit).filter(signed).length === 1 ? step : undefined };
  };
}

function withParent(work: Work, row: Stopped) {
  const parent = row.parent;
  if (!parent?.id || parent.name) return row;
  const name = work.boards.agents[parent.id]?.name || work.boards.people[parent.id]?.name;
  return name ? { ...row, parent: { ...parent, name } } : row;
}

export function stopsOf(work: Work, stopped: Stopped[], observed?: number) {
  const halted = new Map<Step, Halt>();
  const agents: Halt[] = [];
  const quiet: Halt[] = [];
  if (!stopped.length) return { agents, halted, quiet };
  const find = findUnit(work);
  for (const row of [...stopped].sort((a, b) => Number(a.why === 'error') - Number(b.why === 'error'))) {
    const agent: Halt = { ...withParent(work, row), ...find(row) };
    if (agent.parent?.officer) {
      const { id, name, workspaceId, why, since } = row;
      const { id: judge, name: title, failed, uncertain, waiting } = agent.parent;
      const stop = {
        id,
        name,
        workspaceId,
        why,
        since,
        parent: { id: judge, name: title, failed, uncertain, waiting, officer: true as const },
      };
      quiet.push({ ...stop, unit: agent.unit, step: agent.step, observed });
      if (!waiting) agents.push(stop);
      continue;
    }
    if (agent.parent?.waiting) {
      quiet.push({ ...agent, observed });
      continue;
    }
    agents.push(agent);
    if (agent.step && !halted.has(agent.step)) halted.set(agent.step, agent);
  }
  return { agents, halted, quiet };
}

export const parentLines = (piece: Piece, now: string, say: Say) =>
  (piece.quiet ?? []).map(stop => parentWords(stop, now, say));
export function quietBits(row: Halt, now: string, say: Say) {
  const wants = row.detail || row.command || row.parent?.detail || row.parent?.command;
  return [parentWords(row, now, say), row.why === 'permission' && wants && whyOf(row, say)];
}
export function parentWords(row: Halt, now: string, say: Say) {
  const name = row.parent?.name || say('unnamed');
  const why = row.why === 'error' ? say('haltError').trim() : say('parentPermission', { name });
  const notified = row.parent?.waiting === 'notified';
  const clock = row.observed ?? Date.parse(now);
  const until = notified ? Math.max(clock, Date.parse(row.since) + noticeDelay) : clock;
  return [why, ago(row.since, new Date(until).toISOString(), say), notified && say('notifiedParent', { name })]
    .filter(Boolean)
    .join(' · ');
}

// The current block alone speaks for it. A note from an earlier stage can say the opposite.
export function wordsOf(step: Step) {
  const last = step.line.at(-1);
  if (step.mark?.text?.trim()) return step.mark.text;
  const note = last ? last.notes.at(-1)?.text : step.note;
  return note?.trim() ? note : step.stage?.trim() ? step.stage : undefined;
}
// An unsigned mark leaves the previous signer on the ticket.
export function byProgram(step: Step) {
  if (step.mark) return !step.mark.by;
  const last = step.line.at(-1);
  return !(last ? last.by : step.by);
}
export function reasonOf(step: Step, say: Say) {
  const what = wordsOf(step);
  if (byProgram(step)) return step.mark?.text || (step.line.length && what ? what : step.title);
  return what ? say('reported', { what }) : say('noWords');
}
export const blockedStep = (piece: Piece) => piece.steps.find(step => step.state === 'stuck') ?? piece.steps[0];

// Group only after applying the conversation filter. Never attach a judge's reminder to the helper's step.
function reminders(rows: Halt[]) {
  const judges = new Map<string, Halt>();
  return rows
    .map(row => ({ ...row }))
    .filter(row => {
      const parent = row.parent;
      if (!parent?.officer || !parent.id) return true;
      const first = judges.get(parent.id);
      if (!first) {
        row.helpers = 1;
        judges.set(parent.id, row);
        return true;
      }
      first.helpers = (first.helpers ?? 1) + 1;
      if (Date.parse(row.since) < Date.parse(first.since)) {
        first.since = row.since;
        first.name = row.name;
      }
      if (parent.uncertain || (parent.failed && !first.parent?.failed)) first.parent = parent;
      return false;
    });
}

// Count each stopped agent even without a piece, and each separate block reported by the board.
export function blocksOf(place: Place, stopped: Halt[], open: Piece[]) {
  if (place.kind === 'all' && place.missing) return { agents: [], others: reminders(stopped), pieces: [], count: 0 };
  const visible = new Set(open.map(piece => piece.unit.id));
  const mine = (row: Halt) => place.kind === 'mine' && inConversation(place.whose, row.id);
  const visibleStops = stopped
    .map(row => {
      if (place.kind !== 'mine' || !row.unit || !place.whose.visible) return row;
      const unit = place.whose.visible.find(unit => unit.id === row.unit?.id);
      if (unit && (!row.step || stepsIn(unit).includes(row.step))) return { ...row, unit };
      return { ...row, unit: undefined, step: undefined };
    })
    .filter(row => {
      if (place.kind === 'mine' && row.id !== place.whose.id) return mine(row);
      if (row.unit && !visible.has(row.unit.id)) return false;
      return place.kind !== 'work' || row.unit?.id === place.unit.id;
    });
  const agents = reminders(visibleStops);
  const others = place.kind === 'mine' ? reminders(stopped.filter(row => !mine(row))) : [];
  const rank = (piece: Piece) => Number(!wordsOf(blockedStep(piece)));
  const pieces = open
    .filter(
      piece =>
        piece.state === 'stuck' ||
        ((piece.state === 'halted' || piece.state === 'old') && piece.steps.some(step => step.state === 'stuck')),
    )
    .sort((a, b) => rank(a) - rank(b));
  return { agents, others, pieces, count: agents.length + pieces.length };
}

export function quietOf(step: Step, now: string, say: Say) {
  const at = step.state_since ?? step.updated;
  const count = Math.floor((Date.parse(now) - Date.parse(at)) / 3600000);
  const time = dayTime(at, now, say);
  const what = [step.news, step.stage, step.note].find(text => text?.trim() && text !== say('notWritten'));
  const quiet =
    count >= 24
      ? say('quietDays', { time: ago(at, now, say) })
      : say(count === 1 ? 'quietHour' : 'quietHours', { count });
  return [quiet, what && say('lastNews', { what, time })] as const;
}
