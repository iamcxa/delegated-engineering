import type { Stopped } from '../../shared/stops.ts';
import type { Lone, Maker, Purpose, Question, Step, Work } from '../../shared/work.ts';
import { isAway, receiptOf } from '../../shared/work.ts';
import { boundaries } from './register.ts';
import { compareWait, stopsPiece } from './waiting-order.ts';
import type { Piece } from './view.ts';
import { everyUnit, daysBetween, openUnits, type Unit } from './model.ts';

type Placed = { unit: string; row: Purpose | Lone; board: string; step: Step };
export function placedSteps(work: Work): Placed[] {
  const { purposes, tickets } = work.boards;
  return [
    ...purposes.flatMap(row => row.steps.map(step => ({ unit: row.id, row, board: row.board, step }))),
    ...tickets.map(row => ({ unit: `${row.board}#${row.id}`, row, board: row.board, step: row })),
  ];
}

const workflows = ['dev', 'plan', 'review'];
const piecesOf = (row: Purpose | Lone) => ('pieces' in row ? row.pieces : row.root ? [row.root] : []);

// The steps an agent's labels name. A ticket number begins again on each board and in each run, so it counts only on
// a board the agent that made this one signs, and only when the ticket was there first.
export function labelled(steps: Placed[], agent: Maker): Placed[] {
  const cards = workflows.map(workflow => `${workflow}/${agent.task}`);
  const named = agent.task
    ? steps.filter(({ row, step }) => cards.includes(step.card ?? '') || piecesOf(row).some(key => cards.includes(key)))
    : [];
  const { ticket, parent, created } = agent;
  if (!ticket || !parent || !created) return named;
  const boards = new Set(
    steps
      .filter(({ step }) => step.by === parent || step.line.some(entry => entry.by === parent))
      .map(({ board }) => board),
  );
  const there = ({ line }: Step) => !!line[0] && Date.parse(line[0].at) <= Date.parse(created);
  const numbered = steps.filter(({ board, step }) => step.id === ticket && boards.has(board) && there(step));
  return numbered.length === 1 ? [...new Set([...named, ...numbered])] : named;
}

type Own = {
  // The work still open: what it signed before what only its labels name, then the most pressing.
  units: Unit[];
  // The work that is over, by its ID, the newest first.
  over: string[];
  steps: { board: string; id: string }[];
  // Whether the agent signed any of it itself; if not, only its labels name it.
  signed: boolean;
};

const rank = ['waiting', 'stuck', 'working', 'silent', 'announced', 'paused', 'todo', 'queued'];
export function ownOf(
  work: Work,
  id: string,
  agent: Maker,
  workers = new Set([id]),
  live?: { id: string; agent: Maker },
): Own | undefined {
  const steps = placedSteps(work);
  const signed = steps.filter(({ step }) => step.by && workers.has(step.by));
  const named = [...workers].flatMap(worker => {
    const maker = worker === id ? agent : worker === live?.id ? live.agent : work.boards.agents[worker];
    return maker && (maker.task || maker.ticket) ? labelled(steps, maker) : [];
  });
  const unitsHere = everyUnit(work);
  const assigned = unitsHere.filter(u => u.record?.owner === id);
  const scope = new Map(unitsHere.filter(u => u.record).map(u => [u.id, u.record?.owner]));
  const mine = [...new Set([...signed, ...named, ...steps.filter(step => scope.get(step.unit) === id)])].filter(
    step => !scope.has(step.unit) || scope.get(step.unit) === id,
  );
  const waiting = work.boards.questions.some(row => row.waits && row.by && workers.has(row.by));
  if (!mine.length && !waiting && !assigned.length) return undefined;
  // Work that another board tells is found there under its own name.
  const ids = new Set(mine.map(({ unit, row }) => row.same_as ?? unit));
  for (const unit of assigned) ids.add(unit.id);
  const by = new Set(signed.map(({ unit, row }) => row.same_as ?? unit));
  const units = openUnits(work)
    .filter(unit => ids.has(unit.id))
    .sort((a, b) => Number(by.has(b.id)) - Number(by.has(a.id)) || rank.indexOf(a.state) - rank.indexOf(b.state));
  const open = new Set(units.map(unit => unit.id));
  const moved = (unit: string) => Math.max(...mine.map(row => (row.unit === unit ? Date.parse(row.step.updated) : 0)));
  return {
    units,
    over: [...ids].filter(unit => !open.has(unit)).sort((a, b) => moved(b) - moved(a)),
    steps: mine.map(({ board, step }) => ({ board, id: step.id })),
    signed: assigned.length > 0 || signed.length > 0 || waiting,
  };
}

export type Whose =
  | ({
      kind: 'own' | 'above';
      id: string;
      name: string | null;
      workers?: Set<string>;
      worker?: { name: string | null; unit?: string };
    } & Own)
  | { kind: 'none' };

// The open agent and those above it, the nearest first.
export function lineOf(work: Work, open: string, live?: Maker) {
  const unknown: Maker = { name: null, created: null, parent: null, task: null, ticket: null };
  const line = new Map<string, Maker>();
  const { owners, assigned } = boundaries(work, everyUnit);
  let id: string | null = open;
  while (id && !line.has(id)) {
    const agent: Maker = (id === open && live) || work.boards.agents[id] || unknown;
    line.set(id, agent);
    const parent: string | null = assigned.get(id) ?? (owners.has(id) ? null : agent.parent);
    id = parent && work.boards.agents[parent] ? parent : null;
  }
  return [...line].map(([id, agent]) => ({ id, agent }));
}

// A stop can arrive before the board read knows its worker. Traverse the known links once,
// starting at the open conversation. A repeated ID cannot add another visit to the set.
export function workersOf(work: Work, open: string, stopped: Stopped[]) {
  const parents = new Map(Object.entries(work.boards.agents).map(([id, agent]) => [id, agent.parent]));
  for (const row of stopped) if (row.parent?.id) parents.set(row.id, row.parent.id);
  const { owners, assigned } = boundaries(work, everyUnit);
  for (const [id, owner] of assigned) parents.set(id, owner);
  const children = new Map<string, string[]>();
  for (const [id, parent] of parents) {
    if (!parent || (owners.has(id) && !assigned.has(id))) continue;
    const group = children.get(parent) ?? [];
    group.push(id);
    children.set(parent, group);
  }
  const workers = new Set([open]);
  for (const id of workers) for (const child of children.get(id) ?? []) workers.add(child);
  return workers;
}

export const inConversation = (whose: Pick<Exclude<Whose, { kind: 'none' }>, 'id' | 'workers'>, id: string | null) =>
  id !== null && (id === whose.id || !!whose.workers?.has(id));

function helping(work: Work, id: string, agent: Maker) {
  const steps = placedSteps(work);
  const labels = labelled(steps, agent);
  const active = steps.filter(s => s.step.by === id && !['done', 'skipped'].includes(s.step.state));
  const ids = new Set((labels.length ? labels : active).map(s => s.row.same_as ?? s.unit));
  const name = agent.name ?? work.boards.agents[id]?.name ?? work.boards.people[id]?.name ?? null;
  return { name, unit: ids.size === 1 ? [...ids][0] : undefined };
}
export function ownerOf(work: Work, open: string, live?: Maker) {
  const line = lineOf(work, open, live);
  return line[line.length - 1];
}
export function whoseOf(work: Work, open: string, live?: Maker, stopped: Stopped[] = []): Whose {
  const { id, agent } = ownerOf(work, open, live);
  const workers = workersOf(work, id, stopped);
  for (const worker of workersOf(work, open, stopped)) workers.add(worker);
  const own = ownOf(work, id, agent, workers, live ? { id: open, agent: live } : undefined);
  if (!own && !stopped.some(row => workers.has(row.id))) return { kind: 'none' };
  const worker = id === open ? undefined : helping(work, open, live ?? work.boards.agents[open]);
  return {
    kind: worker ? 'above' : 'own',
    id,
    name: agent.name,
    workers,
    worker,
    ...(own ?? { units: [], over: [], steps: [], signed: false }),
  };
}

// A question as the last read that could tell of it had it, with what that read could not read.
export type Seen = { question: Question; failed: string[] };
// Whether a read that does not hold a question cannot tell of it: it could not read the board, or the line that asks it.
// A line may be too broken to say which one it was; it counts only while it is new since the question was last seen, for
// it stays in the record, and what is settled later would never leave.
export function isUnread({ boards, failed }: Work, { question, failed: before }: Seen) {
  const { asked, board, folder, id, key, workspace } = question;
  const { closed, purposes, questions, runs, tickets } = boards;
  const found = questions.find(row => row.key === key);
  const settled = closed.includes(key) || Date.parse(asked) < Date.parse(runs[board] ?? asked);
  if (found?.asked === asked || settled) return false;
  if (failed.some(why => why.startsWith(`${folder}, ${workspace}, ${id}: `))) return true;
  if (found) return false;
  const read = board in runs || [...purposes, ...tickets, ...questions].some(row => row.board === board);
  const file = `Progress, ${folder}: `;
  if (!read) return failed.some(why => why.startsWith(file) || why.startsWith(`${folder}, ${workspace}: `));
  return failed.some(why => why.startsWith(file) && !before.includes(why));
}

const lastSeen = new WeakMap<Question, Seen>();
// A question as the records have it now; `waits` alone says whether there is something for him to answer. One that the
// read left out no longer waits, unless the read could not tell: then it stays as it was last seen. Nor does one whose
// key another question has now.
export function asItIs(work: Work, opened: Question): Question {
  const last = lastSeen.get(opened) ?? { question: opened, failed: [] };
  if (isUnread(work, last)) return last.question;
  const { questions } = work.boards;
  const now = questions.find(({ key, asked }) => key === opened.key && asked === opened.asked);
  const answer = receiptOf(work.boards, opened) ?? last.question.answer;
  const question = now ?? { ...last.question, answer, waits: false };
  lastSeen.set(opened, { question, failed: work.failed });
  return question;
}

// A read that could not read the question's board does not know its asker either.
export const isGone = ({ boards, failed }: Work, question: Question) =>
  isAway(boards, question) && (!failed.length || boards.questions.some(({ key }) => key === question.key));

const idleDays = 2;
// Questions stopping a piece come first. Within each group, the one that frees most steps, then the oldest. Those that nothing
// presses about stand behind them: nothing waits for them and nothing about them moved for two days, and last the ones
// whose asker is gone. `wrote`: those he wrote back on, which press however old they are. The order is all that this
// says: none of them counts less.
function lateOf(work: Work, rows: Question[], wrote = new Set<string>()) {
  const steps = placedSteps(work);
  const late = new Map<string, number>();
  for (const row of rows) {
    if (wrote.has(row.key)) continue;
    const step = steps.find(placed => placed.step.questions.includes(row.key))?.step;
    const moved = step && Date.parse(step.updated) > Date.parse(row.asked) ? step.updated : row.asked;
    const idle = !row.big && row.holds?.length === 0 && daysBetween(moved, work.at) >= idleDays;
    late.set(row.key, isGone(work, row) ? 2 : Number(idle));
  }
  return late;
}
export function inOrder(work: Work, rows: Question[], pieces: Piece[], late = lateOf(work, rows)): Question[] {
  return rows
    .map(question => ({
      question,
      since: question.asked,
      piece: pieces.find(p => stopsPiece(p, question)),
      late: late.get(question.key),
    }))
    .sort(compareWait)
    .map(({ question }) => question);
}

// Every open question, in one of two groups: those of what the panel shows, and those of `others`. `sent`: he answered
// it here and no record of that has come yet, so it is open no more.
const groups = ['waits', 'others'] as const;
export type Round = Record<(typeof groups)[number] | 'sent', Question[]>;
export function roundOf(
  work: Work,
  rows: Question[],
  sent: Set<string>,
  shown: (row: Question) => boolean,
  pieces: Piece[],
  wrote?: Set<string>,
) {
  const waiting = rows.filter(({ key }) => !sent.has(key));
  const late = lateOf(work, waiting, wrote);
  const open = inOrder(work, waiting, pieces, late);
  return {
    late,
    waits: open.filter(shown),
    others: open.filter(row => !shown(row)),
    sent: rows.filter(({ key }) => sent.has(key)),
  };
}

const partIn = (round: Round, key: string) => groups.find(name => round[name].some(row => row.key === key));
// Where the rows stand while the order he sees is held, `before` being how they stood: each keeps its place, and what is
// new in a group comes after those in it. One that is open no more leaves, unless it `stays` a moment longer;
// then `asNow` gives it as the newest read has it.
export function placed(now: Round, before?: Round, stays = new Set<string>(), asNow = (row: Question) => row): Round {
  if (!before) return now;
  const newest = new Map([...now.waits, ...now.others, ...now.sent].map(row => [row.key, row] as const));
  const partOf = ({ key }: Question) => partIn(now, key) ?? (stays.has(key) ? partIn(before, key) : undefined);
  const rowsIn = (name: (typeof groups)[number]) => {
    const stood = before[name].filter(row => partOf(row) === name).map(row => newest.get(row.key) ?? asNow(row));
    const there = new Set(stood.map(({ key }) => key));
    return [...stood, ...now[name].filter(row => !there.has(row.key))];
  };
  return { waits: rowsIn('waits'), others: rowsIn('others'), sent: now.sent.filter(row => !partOf(row)) };
}

// Whether another question than this one is open, whatever group it is in. `open`: whether one is; the row of one that is
// over may still stand there.
export const othersIn = ({ waits, others }: Round, key: string, open: (row: Question) => boolean) =>
  [...waits, ...others].some(row => row.key !== key && open(row));

// The group a question stands in, with those of it that still are his to answer.
export function turnIn(round: Round, key: string, answered: (row: Question) => boolean) {
  const part = partIn(round, key);
  if (!part) return undefined;
  const rows = round[part].filter(row => row.key === key || !answered(row));
  return { part, rows, at: rows.findIndex(row => row.key === key) };
}
export type Turn = NonNullable<ReturnType<typeof turnIn>>;

// The one he goes on with after this one: on through its group and around to those he passed there. The other group is
// another agent's or other work, so none of it opens by itself.
export function nextIn(round: Round, key: string, answered: (row: Question) => boolean) {
  const part = partIn(round, key);
  const rows = part ? round[part] : [];
  const at = rows.findIndex(row => row.key === key);
  return [...rows.slice(at + 1), ...rows.slice(0, Math.max(0, at))].find(row => !answered(row));
}
