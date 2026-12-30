import { blocksOf } from './halts.ts';
import { useScreen } from './parts.tsx';
import { pieceThing } from '../../shared/away.ts';
import { useTaking } from './taking.tsx';
import { groupedBy, piecesOf, type Place } from './view.ts';
import { useAsked } from './waiting-list.tsx';

// Every piece of work the page shows, or `elsewhere`, and he did not take away, by what it does now.
export function usePieces(elsewhere?: Place) {
  const { place, work, line } = useScreen();
  const { isGone } = useTaking();
  const asked = useAsked();
  const pieces = piecesOf(work, elsewhere ?? place, asked).filter(({ unit }) => !isGone(pieceThing(unit.id)));
  const groups = groupedBy(work, pieces);
  return {
    ...groups,
    blocks: blocksOf(
      elsewhere ?? place,
      asked.agents.filter(row => !row.unit || !isGone(pieceThing(row.unit.id))),
      groups.open,
      line[0],
    ),
  };
}
