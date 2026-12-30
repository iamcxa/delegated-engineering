import type { Work } from '../../shared/work.ts';
import { nameOf, type Found } from './model.ts';

const holding = (work: Work, key: string | null | undefined) => {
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
