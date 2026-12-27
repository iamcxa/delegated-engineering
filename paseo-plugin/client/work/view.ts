import type { Activity, Deliverable, Purpose, Question, Step, Work } from '../../shared/work.ts';
import { everyUnit, isOver, lastOf, nameOf, quietFor, recent, toldOnce, whoOf, type Unit } from './model.ts';
import type { Whose } from './whose.ts';
import type { Word } from './words.ts';

type Mine = Exclude<Whose, { kind: 'none' }>;
// What the panel shows: one piece of work he opened, the work of the open agent, or everybody's. `missing`: the open
// agent has no record, so everybody's stands there without his having asked for it.
export type Place =
  { kind: 'work'; unit: Unit } | { kind: 'mine'; whose: Mine } | { kind: 'all'; missing: boolean; back?: Mine };

export function placeOf(work: Work, whose: Whose | undefined, off: boolean, opened?: string | null): Place {
  const unit = opened ? everyUnit(work).find(({ id }) => id === opened) : undefined;
  if (unit) return { kind: 'work', unit };
  const mine = whose && whose.kind !== 'none' ? whose : undefined;
  if (mine && !off) return { kind: 'mine', whose: mine };
  return { kind: 'all', missing: whose?.kind === 'none' && !off, back: mine };
}

const stepsIn = (unit: Unit): Step[] => (unit.kind === 'purpose' ? unit.row.steps : [unit.row]);

// Whether a question belongs to what the panel shows.
export function belongsTo(place: Place): (question: Question) => boolean {
  if (place.kind === 'all') return () => true;
  if (place.kind === 'mine') {
    const { id, hung } = place.whose;
    return row => row.by === id || hung.has(row.key);
  }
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
export function namedOf(work: Work, whose: Mine): Told {
  const name = whoOf(work, whose.id) ?? whose.name ?? '';
  if (whose.kind === 'above') return { name, note: 'filterAbove', args: { name } };
  const { units, over, signed } = whose;
  const all = [...units.map(unit => unit.id), ...over];
  const only = all.length === 1 && everyUnit(work).find(unit => unit.id === all[0]);
  if (only && !units.length) return { name: nameOf(only.row), note: 'filterOver' };
  if (only && !signed) return { name: nameOf(only.row), note: 'filterLabel' };
  return { name };
}

// `lost`: it waits for his answer to an agent that is gone.
export type State = 'moving' | 'quiet' | 'stuck' | 'his' | 'lost' | 'next' | 'old' | 'done';
export type Piece = { unit: Unit; state: State; steps: Step[] };
function stateOf(work: Work, unit: Unit, asks: Set<string>, gone: Set<string>): State {
  if (isOver(unit.state)) return 'done';
  const open = stepsIn(unit).filter(step => !isOver(step.state));
  const rest = open.filter(step => !step.questions.some(key => asks.has(key)));
  const has = (state: Step['state']) => rest.some(step => step.state === state);
  const fresh = recent(work, unit);
  if (has('working') && fresh) return quietFor(unit.row) === null ? 'moving' : 'quiet';
  if (has('stuck')) return 'stuck';
  if (rest.length) return fresh ? 'next' : 'old';
  return askedBy(open, asks).every(key => gone.has(key)) ? 'lost' : 'his';
}

// Every piece of work the panel shows, by what it does now, the newest move first. A step whose question stands in the
// list above is his to move, so it neither moves nor is stuck. Work nobody touched for three days is not under way.
export function piecesOf(work: Work, place: Place, asks: Set<string>, gone = new Set<string>()): Piece[] {
  const ids = place.kind === 'mine' ? [...place.whose.units.map(unit => unit.id), ...place.whose.over] : [];
  const units =
    place.kind === 'work'
      ? [place.unit]
      : place.kind === 'mine'
        ? everyUnit(work).filter(unit => ids.includes(unit.id))
        : toldOnce(work).filter(unit => unit.kind === 'lone' || unit.row.finished || unit.row.steps.length);
  return units
    .map(unit => ({ unit, state: stateOf(work, unit, asks, gone), steps: stepsIn(unit) }))
    .sort((a, b) => Date.parse(lastOf(b.unit)) - Date.parse(lastOf(a.unit)));
}

// What a piece of work under way says of its steps: the one that is stuck, the questions it asked him, the step that moved last, and how many
// others move. `asks`: the questions that stand in the list above.
export function movesOf(steps: Step[], asks: Set<string>) {
  const open = steps.filter(step => !isOver(step.state));
  const stuck = open.find(step => step.state === 'stuck');
  const [newest, ...others] = open
    .filter(step => step.state === 'working' && !step.questions.some(key => asks.has(key)))
    .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
  return { stuck, asked: askedBy(open, asks), newest: newest as Step | undefined, others: others.length };
}
// The questions in the list above that these steps wait for.
export const askedBy = (steps: Step[], asks: Set<string>) => [
  ...new Set(steps.flatMap(step => step.questions).filter(key => asks.has(key))),
];

export const pressing: State[] = ['stuck', 'quiet', 'moving', 'his'];
// The work under way as he reads it: what is stuck first, then what may have stopped, then what moves and what waits
// for him.
export const underWayOf = (pieces: Piece[]) => pressing.flatMap(state => pieces.filter(piece => piece.state === state));

const others: State[] = ['stuck', 'quiet', 'moving', 'his', 'lost', 'next', 'old', 'done'];
// How many of these are in which state, for the line that says what does not stand above it.
export const countedBy = (pieces: Piece[]) =>
  others.flatMap(state => {
    const count = pieces.filter(piece => piece.state === state).length;
    return count ? [{ state, count }] : [];
  });

// The steps of a piece of work as he reads them: what is stuck, what asks him, what moves, what has not begun, and what
// is done, the newest first.
export function inTurn(steps: Step[]) {
  const over = steps.filter(step => isOver(step.state));
  const ended = ({ ended, updated }: Step) => Date.parse(ended ?? updated);
  return [
    ...(['stuck', 'waiting', 'working', 'queued', 'todo'] as const).flatMap(state =>
      steps.filter(step => step.state === state),
    ),
    ...over.sort((a, b) => ended(b) - ended(a)),
  ];
}

export type Row<Kept> = { row: Kept; board: string; of: string };
type Made = { activity: Row<Activity>[]; outputs: Row<Deliverable>[] };
// The activity and outputs of one piece of work, as its board holds them.
const inPlace = ({ activity, outputs, board, id }: Purpose) => ({
  activity: activity.map(row => ({ row, board, of: id })),
  outputs: outputs.map(row => ({ row, board, of: id })),
});
// What was done and made in what the panel shows: on the one piece of work, by the open agent, or by everybody.
export function madeIn(work: Work, place: Place): Made {
  const home = homeOf(place);
  if (home) return inPlace(home);
  const steps = place.kind === 'mine' ? place.whose.steps : [];
  const mine = new Set(steps.map(({ board, id }) => `${board}#${id}`));
  const units = everyUnit(work).filter(({ row }) => !row.same_as);
  const all = place.kind === 'all';
  const from = <Kept>(pick: (row: Unit['row'] | Step) => Kept[]): Row<Kept>[] =>
    units.flatMap(unit => {
      const { board } = unit.row;
      const rows = all
        ? pick(unit.row)
        : stepsIn(unit)
            .filter(step => mine.has(`${board}#${step.id}`))
            .flatMap(pick);
      return rows.map(row => ({ row, board, of: unit.id }));
    });
  return { activity: from(row => row.activity), outputs: from(row => row.outputs) };
}
