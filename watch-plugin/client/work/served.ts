import type { Work, Step, Piece } from '../../shared/work.ts';
import { cardsOf, finished, nameOf, stepsIn, type Found } from './model.ts';
import type { Place } from './view.ts';
import { placedSteps } from './whose.ts';

export const holding = (work: Work, key: string | null | undefined) => {
  if (!key) return;
  for (const outcome of work.outcomes) {
    const bet = outcome.bets.find(row => row.pieces.some(piece => piece.key === key));
    const piece = (bet ?? outcome).pieces.find(row => row.key === key);
    if (piece) return { outcome, bet, piece };
  }
  return undefined;
};

type Row = Pick<Found['at']['row'], 'outcome' | 'bet' | 'name' | 'title'> & { pieces?: string[] };
// The piece of work, the bet and the outcome that a step or a whole purpose serves, by name.
export function servedBy(work: Work, row: Row, card?: string | null) {
  const held = holding(work, card) ?? holding(work, row.pieces?.[0]);
  const outcome = held?.outcome ?? work.outcomes.find(entry => entry.id === row.outcome);
  const bet = held?.bet ?? outcome?.bets.find(entry => entry.id === row.bet);
  const loose = work.loose.find(entry => entry.key === (card ?? row.pieces?.[0]));
  const piece = held?.piece ?? loose;
  return { outcome, bet, piece: piece && nameOf(piece), untried: piece?.state === 'untried' };
}

const order = ['done', 'moving', 'his', 'stuck', 'idle', 'none'] as const;
type Cell = Pick<Piece, 'key' | 'state'>;
type Test = (step: Step) => boolean;
function lookOf(piece: Cell, steps: Step[], live: Test, waits: Test): (typeof order)[number] {
  if (finished(piece.state)) return 'done';
  if (steps.some(live)) return 'moving';
  if (steps.some(waits)) return 'his';
  if (steps.some(step => step.state === 'stuck')) return 'stuck';
  return piece.state === 'todo' && !steps.some(s => s.started) ? 'none' : 'idle';
}

export function goalCells(pieces: Cell[], work: Work, live: Test, waits: Test, place?: Place) {
  if (!pieces.length) return [];
  const byCard = new Map<string, Step[]>();
  const mine =
    place?.kind === 'mine' ? new Set((place.whose.visible ?? place.whose.units ?? []).flatMap(stepsIn)) : undefined;
  for (const { row, step } of placedSteps(work)) {
    if ((mine && !mine.has(step)) || (place?.kind === 'all' && place.missing)) continue;
    for (const key of cardsOf(row, step)) {
      const list = byCard.get(key) ?? [];
      list.push(step);
      byCard.set(key, list);
    }
  }
  return pieces
    .map(piece => ({ key: piece.key, look: lookOf(piece, byCard.get(piece.key) ?? [], live, waits) }))
    .sort((a, b) => order.indexOf(a.look) - order.indexOf(b.look));
}
