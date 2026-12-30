import { useScreen } from './parts.tsx';
import { pieceThing } from '../../shared/away.ts';
import { useTaking } from './taking.tsx';
import { groupedBy, piecesOf } from './view.ts';
import { useAsked } from './waiting-list.tsx';

// Every piece of work the page shows and he did not take away, by what it does now.
export function usePieces() {
  const { place, work } = useScreen();
  const { isGone } = useTaking();
  const pieces = piecesOf(work, place, useAsked()).filter(({ unit }) => !isGone(pieceThing(unit.id)));
  return groupedBy(work, pieces);
}
