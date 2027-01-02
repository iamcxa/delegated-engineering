import { canMove } from './register.ts';
import { holding, servedBy } from './served.ts';
import type { Halt } from './halts.ts';
import type { Activity, Deliverable, Question, Step, Work } from '../../shared/work.ts';
import {
  calledOf,
  cardsOf,
  clock,
  daysBetween,
  doneAt,
  everyUnit,
  isOver,
  lastOf,
  lasted,
  leftAlone,
  nameOf,
  pieceNumber,
  signersOf,
  recent,
  sameDay,
  stepsIn,
  toldOnce,
  type Unit,
} from './model.ts';
import { ownership } from '../../shared/ownership.ts';
import { ownerOf, inConversation, unattachedFor, type Whose } from './whose.ts';
import { nameOfNeed, needOf } from '../../shared/need.ts';
import type { Say, Word } from './words.ts';

type Mine = Exclude<Whose, { kind: 'none' }>;
// What the panel shows: one piece of work he opened, the work of the open agent, or everybody's. `missing`: the open
// agent has no record, so everybody's stands there without his having asked for it.
export type Place =
  { kind: 'work'; unit: Unit } | { kind: 'mine'; whose: Mine } | { kind: 'all'; missing: boolean; back?: Mine };

export function placeOf(whose: Whose | undefined, off: boolean): Place {
  const mine = whose && whose.kind !== 'none' ? whose : undefined;
  if (mine && !off) return { kind: 'mine', whose: mine };
  return { kind: 'all', missing: whose?.kind === 'none' && !off, back: mine };
}

// Whether a question belongs to what the panel shows: that of an agent by who asked it, that of a piece of work by what it
// is about.
export function belongsTo(place: Place): (question: Question) => boolean {
  if (place.kind === 'all') return () => !place.missing;
  if (place.kind === 'mine') return row => inConversation(place.whose, row.by);
  const { unit } = place;
  const hung = new Set(stepsIn(unit).flatMap(step => step.questions));
  const own = unit.kind === 'purpose' && unit.row.own_board;
  return row => hung.has(row.key) || (own && row.board === unit.row.board);
}

// The one piece of work that has steps of its own, when the panel shows no other work still open.
export function homeOf(place: Place) {
  const unit =
    place.kind === 'work'
      ? place.unit
      : place.kind === 'mine' && place.whose.units.length === 1 && place.whose.units[0];
  return unit && unit.kind === 'purpose' ? unit.row : undefined;
}

type Told = { name: string; note?: Word; args?: Record<string, string> };
// Whose work the filter names, and the line under it when that is not simply the open agent's own.
export function namedOf(work: Work, whose: Mine, say: Say): Told {
  const name = calledOf(work, whose.id, say) || whose.name || say('titled', { name: say('untitled') });
  if (whose.kind === 'above') {
    const unit = whose.units.find(u => u.id === whose.worker?.unit);
    const task = unit && (pieceNumber(unit.row, unit.record) ?? nameOf(unit.row));
    const worker = whose.worker?.name ?? say('unnamed');
    return { name, note: task ? 'helpsTask' : 'filterAbove', args: { worker, name, ...(task ? { task } : {}) } };
  }
  const { units, over, signed } = whose;
  const all = [...units.map(unit => unit.id), ...over];
  const only = all.length === 1 && everyUnit(work).find(unit => unit.id === all[0]);
  if (only && !units.length) return { name: nameOf(only.row), note: 'filterOver' };
  if (only && !signed) return { name: nameOf(only.row), note: 'filterLabel' };
  return { name };
}

// `lost`: it waits for his answer to an agent that is gone. `told`: he answered, and no record of that has come yet.
// `noting`: he pressed, and it is not known yet whether the host has his answer.
// `announced`: silent, with an announced time still ahead. `paused`: it began, and waits for another step.
export type State =
  | (
      | 'moving'
      | 'silent'
      | 'announced'
      | 'paused'
      | 'stuck'
      | 'his'
      | 'noting'
      | 'told'
      | 'lost'
      | 'next'
      | 'old'
      | 'done'
    )
  // Every agent at work on it stands still until he goes to its conversation.
  | 'halted'
  // It needs him and nobody asked him; or he told its agent to ask, and it has not yet.
  | ('needs' | 'asking')
  // He took away what it asked him, and its agent has not gone on yet.
  | 'dropped'
  | 'resting';
export type Piece = { unit: Unit; state: State; steps: Step[]; quiet?: Halt[]; stopped?: boolean; waiting?: boolean };
// The questions a step can wait for, by their keys: those without his answer, those of them whose asker is gone, those
// he answered while the records still say that they wait, and those whose answer is still being noted.
export type Asked = { asks: Set<string>; gone?: Set<string>; told?: Set<string>; noted?: Map<string, unknown> } & {
  // The needs he told an agent to ask him about, by name.
  pressed?: Set<string>;
  // The questions he took away.
  dropped?: Set<string>;
  rests?: Map<string, unknown>;
  // The agents that cannot go on.
  quiet?: Halt[];
  halted?: Map<Step, unknown>;
  agents?: { unit?: Unit; step?: Step }[];
};
const none = new Set<string>();
// Whether nobody can go on with a step before he goes to the conversation of its agent, whatever else holds it.
export const isHalted = (step: Step, halted?: Map<Step, unknown>) => !!halted?.has(step);
// Steps that began nothing or paused, behind one that waits for his answer: his answer moves them too.
function behindHim(open: Step[], asks: Set<string>) {
  const asked = open.filter(step => step.questions.some(key => asks.has(key)));
  const leads = (step: Step, seen: Step[]): boolean => {
    const first = open.find(({ id }) => id === step.waits_for_id);
    return !!first && !seen.includes(first) && (asked.includes(first) || leads(first, [...seen, first]));
  };
  return (step: Step) =>
    asked.includes(step) || (['queued', 'todo', 'paused'].includes(step.state) && leads(step, [step]));
}
// Of work that nothing but his answers moves: whether it waits for one, or how far those he gave are.
function byHim(open: Step[], { asks, dropped = none, gone = none, noted, rests }: Asked): State {
  const left = askedBy(open, asks);
  if (left.length) return left.every(key => gone.has(key)) ? 'lost' : 'his';
  if (open.some(step => step.questions.some(key => noted?.has(key)))) return 'noting';
  if (open.some(step => step.questions.some(key => rests?.has(key)))) return 'resting';
  return askedBy(open, dropped).length ? 'dropped' : 'told';
}
const everyKeyOf = ({ asks, dropped = none, noted, rests, told = none }: Asked) =>
  new Set([...asks, ...told, ...dropped, ...(rests?.keys() ?? []), ...(noted?.keys() ?? [])]);
// Of work with a step that needs him while nobody has asked him.
function byNeed(unit: Unit, open: Step[], asked: Asked): State | undefined {
  const { asks, pressed = none } = asked;
  const needs = open.flatMap(step => needOf(unit.row.board, step) ?? []);
  if (needs.some(need => !pressed.has(nameOfNeed(need)))) return 'needs';
  if (!needs.length || open.some(step => step.state === 'working' && !step.needs)) return undefined;
  // What it has asked him already is his all the same.
  return askedBy(open, asks).length ? byHim(open, asked) : 'asking';
}
// Whether an agent is at one of these steps; and whether none is because the agents at them have stopped.
const isMoving = (steps: Step[], { halted }: Asked) =>
  steps.some(step => step.state === 'working' && !isHalted(step, halted));
function standsStill(steps: Step[], { halted }: Asked) {
  const held = steps.filter(step => step.state === 'stuck' || isHalted(step, halted));
  return (
    steps.some(({ state }) => state === 'working') || (held.length > 0 && held.every(step => isHalted(step, halted)))
  );
}
const wholeStopped = (unit: Unit, { agents }: Asked) => agents?.some(row => row.unit?.id === unit.id && !row.step);
function stateOf(work: Work, unit: Unit, asked: Asked): State {
  if (isOver(unit.state)) return 'done';
  const steps = stepsIn(unit);
  if (!steps.length) return unit.state === 'working' ? 'moving' : 'next';
  return stepState(work, unit, asked);
}
function waitingBeforeTodo(open: Step[], rest: Step[], asks: Set<string>) {
  return (
    rest.every(s => s.state === 'todo') &&
    open.some(s => s.state === 'waiting' && s.questions.some(key => asks.has(key)))
  );
}
function stepState(work: Work, unit: Unit, asked: Asked): State {
  const open = stepsIn(unit).filter(step => !isOver(step.state));
  const need = byNeed(unit, open, asked);
  if (need) return need;
  if (wholeStopped(unit, asked)) return 'halted';
  if (isMoving(open, asked)) return 'moving';
  const keys = everyKeyOf(asked);
  const his = behindHim(open, keys);
  const rest = open.filter(step => !his(step));
  const has = (state: Step['state']) => rest.some(step => step.state === state);
  if (standsStill(rest, asked)) return 'halted';
  const oldBlock = () => !unit.record?.quiet && leftAlone(work, unit, rest);
  if (has('stuck')) return oldBlock() ? 'old' : 'stuck';
  if (has('silent')) return 'silent';
  if (has('announced')) return 'announced';
  if (has('paused')) return leftAlone(work, unit, rest) ? 'old' : 'paused';
  if (!rest.length || waitingBeforeTodo(open, rest, keys)) return byHim(open, asked);
  return recent(work, unit) ? 'next' : 'old';
}

// Every piece of work the panel shows, by what it does now, the newest move first.
export function piecesOf(work: Work, place: Place, asked: Asked): Piece[] {
  if (place.kind === 'all' && place.missing) return [];
  const ids = place.kind === 'mine' ? [...place.whose.units.map(unit => unit.id), ...place.whose.over] : [];
  const units =
    place.kind === 'work'
      ? [place.unit]
      : place.kind === 'mine'
        ? (place.whose.visible ?? everyUnit(work).filter(unit => ids.includes(unit.id)))
        : toldOnce(work).filter(
            unit => unit.record || unit.kind === 'lone' || unit.row.finished || unit.row.steps.length,
          );
  return units
    .map(unit => {
      const steps = stepsIn(unit);
      const here = (stop: { unit?: Unit; step?: Step }) =>
        stop.unit?.id === unit.id && (!stop.step || steps.includes(stop.step));
      const quiet = asked.quiet?.filter(here);
      const stopped = asked.agents?.some(here);
      return {
        unit,
        state: stateOf(work, unit, asked),
        steps,
        quiet,
        stopped,
        waiting: askedBy(steps, asked.asks).length > 0,
      };
    })
    .sort((a, b) => Date.parse(lastOf(b.unit)) - Date.parse(lastOf(a.unit)));
}

// What a piece of work under way says of its steps: the one that is stuck longest and how many are, the questions it asked him, the step that moved last, and how many
// others move. `asks`: the questions that stand in the list above.
export function movesOf(steps: Step[], asks: Set<string>) {
  const open = steps.filter(step => !isOver(step.state));
  const held = open
    .filter(step => step.state === 'stuck')
    .sort((a, b) => Date.parse(a.state_since ?? a.updated) - Date.parse(b.state_since ?? b.updated));
  const [newest, ...others] = open
    .filter(step => step.state === 'working' && !step.questions.some(key => asks.has(key)))
    .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
  return {
    stuck: held[0] as Step | undefined,
    held: held.length,
    asked: askedBy(open, asks),
    newest: newest as Step | undefined,
    others: others.length,
  };
}
// The questions in the list above that these steps wait for.
export const askedBy = (steps: Step[], asks: Set<string>) => [
  ...new Set(steps.flatMap(step => step.questions).filter(key => asks.has(key))),
];

// The groups of the bar over the work, in its order. Those after `today` are all that is not over.
const bar = ['today', 'moving', 'his', 'waits', 'stuck'] as const;
type Stand = (typeof bar)[number];
// Only where an agent is at it does work move: what is silent until a time it gave waits for that.
const stands: Record<Exclude<State, 'done'>, Exclude<Stand, 'today'>> = {
  ...({ moving: 'moving', stuck: 'stuck', halted: 'stuck', his: 'his', lost: 'his', needs: 'his' } as const),
  ...({ silent: 'waits', resting: 'waits', asking: 'waits', dropped: 'waits' } as const),
  ...({ announced: 'waits', paused: 'waits', noting: 'waits', told: 'waits', next: 'waits', old: 'waits' } as const),
};
export function standOf(work: Work, { unit, state }: Piece): Stand | undefined {
  if (state !== 'done') return stands[state];
  const at = doneAt(unit);
  return at && sameDay(at, work.at) ? 'today' : undefined;
}
const reading: Stand[] = ['his', 'stuck', 'moving', 'waits'];
const holdsStuck = ({ steps }: Piece) => steps.some(step => step.state === 'stuck');
// The work in the groups of the bar, and `open`: all that is not over, as he reads it. What is his comes first, then what
// is stuck, then what moves, with a stuck step in it before the rest.
export function groupedBy(work: Work, pieces: Piece[]) {
  const groups = Object.fromEntries(
    bar.map(name => [name, pieces.filter(piece => standOf(work, piece) === name)]),
  ) as Record<Stand, Piece[]>;
  // Nobody has asked him about these, so they say it first.
  groups.his.sort((a, b) => Number(b.state === 'needs') - Number(a.state === 'needs'));
  groups.moving.sort((a, b) => Number(holdsStuck(b)) - Number(holdsStuck(a)));
  const open = reading.flatMap(name => groups[name]);
  // What one press of his sets going again stands first, as in the part over the questions.
  return { ...groups, open: open.sort((a, b) => Number(b.state === 'halted') - Number(a.state === 'halted')) };
}

export type Row<Kept> = { row: Kept; board: string; of?: string };
type Made = { activity: Row<Activity>[]; outputs: Row<Deliverable>[] };
// Whether a step of a piece of work belongs to what the panel shows. One open piece of work is shown whole.
function shownIn(place: Place) {
  const home = homeOf(place);
  const mine = new Set(place.kind === 'mine' ? place.whose.steps.map(({ board, id }) => `${board}#${id}`) : []);
  return ({ id, row }: Unit, step?: string | null) =>
    place.kind !== 'mine' || id === home?.id || mine.has(`${row.board}#${step}`);
}
export function timelineUnits(work: Work, place: Place) {
  if (place.kind === 'work') return [place.unit];
  if (place.kind === 'mine') {
    const { visible, units, over } = place.whose;
    return visible ?? [...units, ...everyUnit(work).filter(u => over.includes(u.id))];
  }
  return everyUnit(work).filter(({ row }) => !row.same_as);
}
// What was done and made in what the panel shows; with an agent, also what it signed itself.
export function madeIn(work: Work, place: Place): Made {
  const units = timelineUnits(work, place);
  const has = shownIn(place);
  const from = <Kept extends { by: string | null; ticket?: string | null }>(pick: (row: Unit['row']) => Kept[]) =>
    units.flatMap((unit): Row<Kept>[] => {
      const { board } = unit.row;
      const rows = pick(unit.row).map(row => (unit.kind === 'lone' ? { ticket: unit.row.id, ...row } : row));
      return rows
        .filter(({ ticket }) => !ticket || place.kind !== 'mine' || stepsIn(unit).some(step => step.id === ticket))
        .filter(({ by, ticket }) => has(unit, ticket) || (place.kind === 'mine' && by === place.whose.id))
        .map(row => ({ row, board, of: unit.id }));
    });
  const made = { activity: from(row => row.activity), outputs: from(row => row.outputs) };
  if (place.kind === 'work' || (place.kind === 'all' && place.missing)) return made;
  for (const { board, activity, outputs } of unattachedFor(work, place.kind === 'mine' ? place.whose : undefined)) {
    for (const row of activity) made.activity.push({ board, row });
    for (const row of outputs) made.outputs.push({ board, row });
  }
  return made;
}

// What a step came to, and when; `until`: when it came to the next thing, if it had begun. `first`: it was written down
// then.
export type Move = Step['line'][number] & { step: Step; unit: Unit; until?: string; first: boolean };
export const movesOfStep = (unit: Unit, step: Step): Move[] => {
  const began = !!(step.started ?? (step.state !== 'skipped' && step.ended));
  return step.line.map((entry, at) => ({
    ...{ ...entry, step, unit, first: !at },
    until: began ? step.line[at + 1]?.at : undefined,
  }));
};
// Every move of the steps that the panel shows.
export function movesIn(work: Work, place: Place): Move[] {
  const units = timelineUnits(work, place);
  const has = shownIn(place);
  return units.flatMap(unit =>
    stepsIn(unit)
      .filter(({ id }) => has(unit, id))
      .flatMap(step => movesOfStep(unit, step)),
  );
}

export function moveTime({ step, at, until }: Move, say: Say) {
  if (step.started && step.ended && Date.parse(at) === Date.parse(step.ended))
    return say('stageTook', { time: lasted(step.started, step.ended, say) });
  return until && say('stageTook', { time: lasted(at, until, say) });
}

export function noteLines({ at, notes }: Pick<Move, 'at' | 'notes'>, title?: string) {
  return notes
    .filter(note => note.text !== title)
    .map(note => (clock(note.at) === clock(at) ? note.text : `${note.text} · ${clock(note.at)}`));
}
export function moveTimes(move: Move, say: Say) {
  const estimate = move.first && move.step.estimate;
  const end = estimate && new Date(Date.parse(move.at) + estimate * 60000).toISOString();
  return [moveTime(move, say), end ? say('estimated', { estimate: lasted(move.at, end, say) }) : undefined];
}
export function moveFor(moves: Move[], made: Row<Activity | Deliverable>) {
  const { ticket, at } = made.row;
  if (!ticket) return;
  return moves.find(
    m =>
      m.unit.id === made.of &&
      m.unit.row.board === made.board &&
      m.step.id === ticket &&
      Date.parse(m.at) === Date.parse(at),
  );
}
export const lines = ['doing', 'next', 'waiting', 'paused', 'today'] as const;
export type Line = (typeof lines)[number];
// A paused step depends on another step. It says nothing about a decision to pause the whole piece.
export function lineOfPiece(work: Work, piece: Piece): { line: Line; reason: State } | undefined {
  const reason = piece.state;
  const record = piece.unit.record;
  if (record && record.place !== 'done') return { line: record.quiet ? 'waiting' : record.place, reason };
  if (reason === 'done') return standOf(work, piece) === 'today' ? { line: 'today', reason } : undefined;
  if (piece.waiting && reason !== 'moving') return { line: 'waiting', reason };
  if (['his', 'lost', 'resting', 'noting', 'told', 'dropped', 'announced', 'paused'].includes(reason))
    return { line: 'waiting', reason };
  if (reason === 'next' || (reason === 'old' && piece.steps.every(s => !s.started))) return { line: 'next', reason };
  return { line: 'doing', reason };
}

function groupOf(work: Work, { unit: { row, record }, steps }: Piece) {
  const { steps: owners, responsible } = ownership(work);
  if (record && (!record.legacy || !steps.some(s => owners.has(s)))) return record.owner ?? '';
  if (!steps.some(s => owners.has(s))) {
    const signer = signersOf(row).holds;
    return signer ? ownerOf(work, signer).id : '';
  }
  const ids = new Set(
    steps.map(s => {
      const by = responsible(s);
      return by ? ownerOf(work, by).id : '';
    }),
  );
  return ids.size === 1 ? [...ids][0] : '';
}
export function byAgent(work: Work, pieces: Piece[], open?: string) {
  const groups = new Map<string, Piece[]>();
  for (const piece of pieces) {
    const id = groupOf(work, piece);
    const rows = groups.get(id) ?? [];
    rows.push(piece);
    groups.set(id, rows);
  }
  const unowned = groups.get('');
  if (unowned) {
    groups.delete('');
    groups.set('', unowned);
  }
  const first = open && ownerOf(work, open).id;
  if (first && groups.has(first)) return new Map([[first, groups.get(first) ?? []], ...groups]);
  return groups;
}
export function byLine(work: Work, pieces: Piece[]) {
  const groups = new Map<Line, Piece[]>(lines.map(line => [line, []]));
  for (const piece of pieces) {
    const at = lineOfPiece(work, piece);
    if (at) groups.get(at.line)?.push(piece);
  }
  const swaps = new Map(work.register?.events.flatMap(e => (e.swap ? [[e.swap, e.at] as const] : [])));
  const last = ({ unit: { record } }: Piece) =>
    Number(!!record && (!!record.requested || swaps.get(record.id) === record.at));
  const order = new Map(everyUnit(work).map((unit, i) => [unit.id, i]));
  for (const [line, rows] of groups) {
    const rank = (p: Piece) => (line === 'doing' ? (order.get(p.unit.id) ?? 0) : 0);
    rows.sort(
      (a, b) =>
        last(a) - last(b) ||
        (a.unit.record?.order ?? Infinity) - (b.unit.record?.order ?? Infinity) ||
        rank(a) - rank(b),
    );
  }
  return groups;
}

export function betOwner(work: Work, place?: Place, conversation?: string, line?: string[]) {
  if (place?.kind === 'mine') return place.whose.id;
  if (place?.kind === 'all' && place.missing) return line?.at(-1) ?? (conversation && ownerOf(work, conversation).id);
}

export function linkOf(work: Work, place?: Place, conversation?: string, line?: string[]) {
  const owner = betOwner(work, place, conversation, line);
  return owner ? work.goals?.links[owner] : undefined;
}

export function goalOf(work: Work, { unit: { row }, steps }: Piece) {
  if (work.goals) {
    for (const key of steps.flatMap(step => cardsOf(row, step))) {
      const held = holding(work, key);
      if (held?.bet) return { ...held, untried: held.piece.state === 'untried' };
    }
  }
  const served = servedBy(work, row, 'card' in row ? row.card : undefined);
  return work.goals ? { ...served, bet: undefined, outcome: undefined } : served;
}
type Live = (step: Step) => boolean;
function idle(work: Work, piece: Piece, live: Live) {
  const { unit, steps, state, waiting, quiet, stopped } = piece;
  if (waiting || stopped || quiet?.length || ['stuck', 'halted', 'his', 'lost', 'needs', 'asking'].includes(state))
    return false;
  if (recent(work, unit) || (unit.record && daysBetween(unit.record.at, work.at) < 3)) return false;
  return !steps.some(step => live(step) || step.state === 'stuck' || daysBetween(step.updated, work.at) < 3);
}

const NO_MOVE = 24 * 60 * 60 * 1000;
export function lastMove({ unit }: Piece) {
  const board = lastOf(unit);
  const record = unit.record?.at;
  return record && Date.parse(record) > Date.parse(board) ? record : board;
}
export const unseenBoard = ({ unit }: Piece) => !!unit.record?.link && !unit.row.board;
function overdue(work: Work, piece: Piece) {
  if (unseenBoard(piece) || piece.quiet?.length) return false;
  if (['announced', 'paused', 'resting', 'noting'].includes(piece.state)) return false;
  const open = piece.steps.filter(s => !isOver(s.state));
  if (open.some(s => s.state === 'working' || s.state === 'announced')) return false;
  if (open.length && open.every(s => s.waits_for_id || s.state === 'paused' || s.state === 'queued')) return false;
  return Date.parse(work.at) - Date.parse(lastMove(piece)) >= NO_MOVE;
}
type Fold = Exclude<Line, 'doing'> | 'stale';
export type Trouble = 'needs' | 'his' | 'lost' | 'halted' | 'stuck' | 'gone' | 'silent' | 'late';
type Position = { section: 'check' | 'active' | 'yours' | Fold; reason?: Trouble; bet?: string };
export type Positions = Map<string, Position>;
export function asDisplayed(sections?: Map<string, Positions>) {
  return { hold: !!sections?.size, before: sections && new Map([...sections.values()].flatMap(map => [...map])) };
}
type Options = { before?: Positions; hold?: boolean; targets?: { has(id: string): boolean }; ungrouped?: boolean };
const priority = { needs: 0, his: 0, lost: 0, halted: 0, stuck: 1, gone: 2, silent: 2, late: 2 };
function trouble(work: Work, piece: Piece, live: Live): Trouble | undefined {
  const { unit, state, steps } = piece;
  if (state === 'needs' || state === 'his' || state === 'lost' || state === 'halted') return state;
  if (state !== 'moving' && holdsStuck(piece)) return 'stuck';
  if (steps.some(live)) return;
  if (unit.record && canMove(work, unit.record)) return 'gone';
  if (state === 'silent') return state;
  if (overdue(work, piece)) return 'late';
}
function doingPosition(work: Work, piece: Piece, live: Live, options: Options): Position {
  if (idle(work, piece, live)) return { section: 'stale' };
  if (options.targets?.has(piece.unit.id)) return { section: 'yours' };
  const reason = trouble(work, piece, live);
  if (reason) return { section: 'check', reason };
  return { section: 'active', bet: options.ungrouped ? undefined : goalOf(work, piece).bet?.id };
}

const folds = ['next', 'stale', 'waiting', 'paused', 'today'] as const;
function groupsByBet(rows: Piece[], at: (p: Piece) => Position, first?: string) {
  const bets = new Map<string | undefined, Piece[]>();
  for (const piece of rows) {
    const bet = at(piece).bet;
    const group = bets.get(bet) ?? [];
    group.push(piece);
    bets.set(bet, group);
  }
  const front = first && bets.get(first);
  const loose = bets.get(undefined);
  if (first) bets.delete(first);
  bets.delete(undefined);
  const active = [...bets.values()];
  if (front) active.unshift(front);
  if (loose) active.push(loose);
  return active;
}
function heldGroups(rows: Piece[], at: (p: Piece) => Position) {
  const groups: Piece[][] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && at(last[0]).bet === at(row).bet) last.push(row);
    else groups.push([row]);
  }
  return groups;
}

function arrange(rows: Piece[], current: Positions, options: Options, first?: string) {
  const { before, hold } = options;
  const kept = hold ? before : undefined;
  const at = (p: Piece) => {
    const position = kept?.get(p.unit.id) ?? current.get(p.unit.id);
    if (!position) throw new Error('Missing piece position');
    return position;
  };
  if (kept) {
    const rank = new Map([...kept.keys()].map((id, i) => [id, i]));
    rows.sort((a, b) => (rank.get(a.unit.id) ?? rank.size) - (rank.get(b.unit.id) ?? rank.size));
  }
  const part = (section: Position['section']) => rows.filter(p => at(p).section === section);
  const check = part('check');
  const rank = (p: Piece) => priority[at(p).reason ?? 'late'];
  if (!kept) check.sort((a, b) => rank(a) - rank(b));
  const yours = part('yours');
  const going = part('active');
  const active = kept ? heldGroups(going, at) : groupsByBet(going, at, first);
  const rest = folds.map(line => ({ line, rows: part(line) })).filter(slot => slot.rows.length);
  const count = check.length + going.length + yours.length;
  const stuck = check.filter(p => at(p).reason === 'stuck').length;
  const ordered = [...check, ...active.flat(), ...yours, ...rest.flatMap(s => s.rows)];
  const positions = new Map(ordered.map(p => [p.unit.id, at(p)]));
  const moved = ordered.filter(p => before?.has(p.unit.id) && before.get(p.unit.id)?.section !== at(p).section);
  return { check, active, yours, rest, count, stuck, stale: part('stale'), positions, current, ordered, moved };
}

export function progressOrder(
  work: Work,
  pieces: Piece[],
  live: Live,
  place?: Place,
  conversation?: string,
  line?: string[],
  options: Options = {},
) {
  const first = linkOf(work, place, conversation, line);
  const positions = new Map<string, Position>();
  const rows: Piece[] = [];
  for (const [key, group] of byLine(work, pieces)) {
    for (const piece of group) {
      positions.set(piece.unit.id, key === 'doing' ? doingPosition(work, piece, live, options) : { section: key });
      rows.push(piece);
    }
  }
  return arrange(rows, positions, options, first);
}

export function pageOrder(
  work: Work,
  place: Place,
  pieces: Piece[],
  live: Live = () => false,
  conversation?: string,
  line?: string[],
  options: Options = {},
) {
  const groups = place.kind === 'all' ? [...byAgent(work, pieces, place.back?.id).values()] : [pieces];
  return groups.flatMap(group => {
    const order = progressOrder(work, group, live, place, conversation, line, options);
    return order.ordered;
  });
}
