import { useScreen } from './parts.tsx';
import { groupedBy, piecesOf } from './view.ts';
import { useAsked } from './waiting-list.tsx';

// Every piece of work the page shows, by what it does now.
export function usePieces() {
  const { place, work } = useScreen();
  return groupedBy(work, piecesOf(work, place, useAsked()));
}
