import type { Lone, Maker, Purpose, Question, Step, Work } from '../../shared/work.ts';
import { isAway } from '../../shared/work.ts';
import { daysBetween, openUnits, type Unit } from './model.ts';

type Placed = { unit: string; row: Purpose | Lone; board: string; step: Step };
function placedSteps(work: Work): Placed[] {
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
function labelled(steps: Placed[], agent: Maker): Placed[] {
  const cards = workflows.map(workflow => `${workflow}/${agent.task}`);
  const named = agent.task
    ? steps.filter(({ row, step }) => cards.includes(step.card ?? '') || piecesOf(row).some(key => cards.includes(key)))
    : [];
  const { ticket, parent, created } = agent;
  if (!ticket || !parent || !created) return named;
  const boards = new Set(steps.filter(({ step }) => step.by === parent).map(({ board }) => board));
  const there = ({ line }: Step) => !!line[0] && Date.parse(line[0].at) <= Date.parse(created);
  const numbered = steps.filter(({ board, step }) => step.id === ticket && boards.has(board) && there(step));
  return numbered.length === 1 ? [...new Set([...named, ...numbered])] : named;
}

export type Own = {
  // The work still open: what it signed before what only its labels name, then the most pressing.
  units: Unit[];
  // The work that is over, by its ID, the newest first.
  over: string[];
  steps: { board: string; id: string }[];
  // Whether the agent signed any of it itself; if not, only its labels name it.
  signed: boolean;
  waiting: Question[];
  // The questions on its work, whoever asked them.
  hung: Set<string>;
};

const rank = ['waiting', 'stuck', 'working', 'announced', 'paused', 'todo', 'queued'];
export function ownOf(work: Work, id: string, agent: Maker): Own | undefined {
  const steps = placedSteps(work);
  const signed = steps.filter(({ step }) => step.by === id);
  const named = labelled(steps, agent);
  const mine = [...new Set([...signed, ...named])];
  const hung = new Set(named.flatMap(({ step }) => step.questions));
  const asked = work.boards.questions.filter(row => row.waits && (row.by === id || hung.has(row.key)));
  if (!mine.length && !asked.length) return undefined;
  // Work that another board tells is found there under its own name.
  const ids = new Set(mine.map(({ unit, row }) => row.same_as ?? unit));
  const by = new Set(signed.map(({ unit, row }) => row.same_as ?? unit));
  const units = openUnits(work)
    .filter(unit => ids.has(unit.id))
    .sort((a, b) => Number(by.has(b.id)) - Number(by.has(a.id)) || rank.indexOf(a.state) - rank.indexOf(b.state));
  const open = new Set(units.map(unit => unit.id));
  // A step that waits for him stands beside its question alone, so the question comes along with the work shown.
  for (const { unit, row, step } of steps)
    if (open.has(row.same_as ?? unit)) for (const key of step.questions) hung.add(key);
  const moved = (unit: string) => Math.max(...mine.map(row => (row.unit === unit ? Date.parse(row.step.updated) : 0)));
  return {
    units,
    over: [...ids].filter(unit => !open.has(unit)).sort((a, b) => moved(b) - moved(a)),
    steps: mine.map(({ board, step }) => ({ board, id: step.id })),
    signed: signed.length > 0 || asked.some(row => row.by === id),
    waiting: work.boards.questions.filter(row => row.waits && (row.by === id || hung.has(row.key))),
    hung,
  };
}

export type Whose =
  ({ kind: 'own' | 'above'; id: string; name: string | null; others: Question[] } & Own) | { kind: 'none' };

// The open agent and those above it, the nearest first.
export function lineOf(work: Work, open: string, live?: Maker) {
  const unknown: Maker = { name: null, created: null, parent: null, task: null, ticket: null };
  const line = new Map<string, Maker>();
  for (let id: string | null = open; id && !line.has(id); id = line.get(id)?.parent ?? null)
    line.set(id, (id === open && live) || work.boards.agents[id] || unknown);
  return [...line].map(([id, agent]) => ({ id, agent }));
}

// Whose work the panel shows for an open conversation: the agent's own, else that of the nearest agent above it that
// has a record. `live` is what Paseo says of the open agent now; the read may be older than the agent.
export function whoseOf(work: Work, open: string, live?: Maker): Whose {
  const { questions } = work.boards;
  for (const { id, agent } of lineOf(work, open, live)) {
    const own = ownOf(work, id, agent);
    if (own) {
      const mine = new Set(own.waiting);
      const others = questions.filter(row => row.waits && !mine.has(row));
      return { kind: id === open ? 'own' : 'above', id, name: agent.name, others, ...own };
    }
  }
  return { kind: 'none' };
}

// What the last read that could tell said of a question he opened.
const lastSeen = new WeakMap<Question, Question>();
// A question as the records have it now; `waits` alone says whether there is something for him to answer. One that the
// read left out no longer waits, unless the read has gaps: then it stays as it was last seen. Nor does one whose key
// another question has now.
export function asItIs({ boards, failed }: Work, opened: Question): Question {
  const last = lastSeen.get(opened) ?? opened;
  const found = boards.questions.find(({ key }) => key === opened.key);
  const same = found?.asked === opened.asked;
  const now = same && found ? found : !found && failed.length ? last : { ...last, waits: false };
  lastSeen.set(opened, now);
  return now;
}

// Why nothing presses about a question: its asker is gone or not recorded, or nothing waits for it and nothing about it
// moved for two days.
export type Aside = 'gone' | 'idle';
export type InTurn = { row: Question; aside?: Aside };
const idleDays = 2;
// A read that could not read the question's board does not know its asker either.
export const isGone = ({ boards, failed }: Work, question: Question) =>
  isAway(boards, question) && (!failed.length || boards.questions.some(({ key }) => key === question.key));

// The waiting questions as he should meet them: the one that frees most steps first, then the oldest; those nothing presses
// about come after them, and the ones whose asker is gone last. `wrote`: those he wrote back on; they wait for him
// however old they are, and also when nobody is there any more.
export function inOrder(work: Work, rows: Question[], wrote = new Set<string>()): InTurn[] {
  const steps = placedSteps(work);
  const facts = rows.map(row => {
    const step = steps.find(placed => placed.step.questions.includes(row.key))?.step;
    const moved = step && Date.parse(step.updated) > Date.parse(row.asked) ? step.updated : row.asked;
    const idle = !row.big && row.holds?.length === 0 && daysBetween(moved, work.at) >= idleDays;
    const aside: Aside | undefined = isGone(work, row) ? 'gone' : idle ? 'idle' : undefined;
    return { row, holds: row.holds?.length ?? 0, aside: wrote.has(row.key) ? undefined : aside };
  });
  const rank = [undefined, 'idle', 'gone'];
  return facts
    .sort(
      (a, b) =>
        rank.indexOf(a.aside) - rank.indexOf(b.aside) ||
        b.holds - a.holds ||
        Date.parse(a.row.asked) - Date.parse(b.row.asked),
    )
    .map(({ row, aside }) => ({ row, aside }));
}

// What waits for him, as he goes through it. `waits`: what the panel counts, the questions of what it shows first and
// then those of other agents. Outside of that number stand those of `elsewhere`, while it shows one piece of work alone;
// the `idle` ones; those whose asker is `gone`; and `sent`: he answered it here, and no record of that has come yet.
const groups = ['waits', 'elsewhere', 'idle', 'gone', 'sent'] as const;
type Part = (typeof groups)[number];
type Parts = Record<Part, Question[]>;
// `live`: the same by the newest read, from which the numbers come; the rest says only where a row stands.
export type Round = Parts & { live: Parts };
export function roundOf(
  work: Work,
  rows: Question[],
  sent: Set<string>,
  shown: (row: Question) => boolean,
  alone = false,
  wrote?: Set<string>,
): Parts {
  const open = inOrder(
    work,
    rows.filter(({ key }) => !sent.has(key)),
    wrote,
  );
  const part = (of?: Aside) => open.flatMap(({ row, aside }) => (aside === of ? [row] : []));
  const [own, others] = [part().filter(shown), part().filter(row => !shown(row))];
  return {
    waits: alone ? own : [...own, ...others],
    elsewhere: alone ? others : [],
    idle: part('idle'),
    gone: part('gone'),
    sent: rows.filter(({ key }) => sent.has(key)),
  };
}

const partIn = (round: Parts, key: string) => groups.find(name => round[name].some(row => row.key === key));
// Where the rows stand while the order he sees is held, `before` being how they stood: each keeps its place, also one
// that waits no more, and what is new in a group comes after those in it. A row changes group only when it comes to wait
// for him, or when he answered it and it is open again.
// `asNow`: a row that waits no more, as the newest read has it.
export function placed(now: Parts, before?: Parts, asNow = (row: Question) => row): Round {
  if (!before) return { ...now, live: now };
  const newest = new Map(groups.flatMap(name => now[name]).map(row => [row.key, row] as const));
  const partOf = ({ key }: Question) => {
    const [part, stood] = [partIn(now, key), partIn(before, key)];
    const comes = part === 'waits' || part === 'elsewhere' || (part && stood === 'sent');
    return comes ? part : (stood ?? part);
  };
  const rowsIn = (name: Part) => {
    const stood = before[name].filter(row => partOf(row) === name).map(row => newest.get(row.key) ?? asNow(row));
    const there = new Set(stood.map(({ key }) => key));
    const come = groups.flatMap(other => now[other]).filter(row => partOf(row) === name && !there.has(row.key));
    return [...stood, ...come];
  };
  const [waits, elsewhere, idle, gone, sent] = groups.map(rowsIn);
  return { waits, elsewhere, idle, gone, sent, live: now };
}

// Whether another question than this one is open, whatever group it is in.
export const othersIn = ({ waits, elsewhere, idle, gone }: Parts, key: string) =>
  [...waits, ...elsewhere, ...idle, ...gone].some(row => row.key !== key);

// The group a question stands in, with those of it that still are his to answer.
export function turnIn(round: Round, key: string, answered: (row: Question) => boolean) {
  const part = partIn(round, key);
  if (!part || part === 'sent') return undefined;
  const live = new Set(round.live[part].map(row => row.key));
  const rows = round[part].filter(row => row.key === key || (live.has(row.key) && !answered(row)));
  return { part, rows, at: rows.findIndex(row => row.key === key) };
}
export type Turn = NonNullable<ReturnType<typeof turnIn>>;

// The one he goes on with after this one: on through its part and around to those he passed, then the other parts. The
// order is that of the list he sees; whether one waits, the newest read says.
// One whose asker is gone needs no answer, so only from another such one he comes to it.
export function nextIn(round: Round, key: string, answered: (row: Question) => boolean) {
  const { live } = round;
  const part = partIn(round, key);
  const nobody = (partIn(live, key) ?? part) === 'gone';
  const waiting = new Set(
    [...live.waits, ...live.elsewhere, ...live.idle, ...(nobody ? live.gone : [])].map(row => row.key),
  );
  const here = part && part !== 'sent' ? round[part] : [];
  const at = here.findIndex(row => row.key === key);
  const way = [
    ...here.slice(at + 1),
    ...here.slice(0, Math.max(0, at)),
    ...round.waits,
    ...round.elsewhere,
    ...round.idle,
  ];
  return way.find(row => row.key !== key && waiting.has(row.key) && !answered(row));
}
