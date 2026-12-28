import { useValue, type Editor, type TLPageId } from 'tldraw'
import { pageId, star } from '../../lib/product-map.mjs'
import { besideColumns, isDrawing, levelsOf } from './levels'
import { MapButton, useMapT } from './ProductMapUI'

// Beside the name of a column: how many drawings of its board do not stand between the columns, and the way to them.
// On that board alone: the way back, which stands still under the toolbar wherever he has moved the board.
export function BesideColumns({ editor, board, open }: { editor: Editor; board: string; open: (alone: boolean) => void }) {
 const mt = useMapT()
 const page = pageId(board) as TLPageId
 const { alone, n } = useValue('drawings beside the columns', () => {
  const alone = !levelsOf(editor).levels().length
  return { alone, n: (alone ? editor.getSortedChildIdsForParent(page).filter(id => isDrawing(editor, id)) : besideColumns(editor, page)).length }
 }, [editor, page])
 if (alone ? matchMedia('(max-width: 700px)').matches : !n) return null
 const way = <MapButton size="sm" variant="ghost" className="beside-columns" data-testid={alone ? 'product-map.columns' : 'product-map.beside'} data-board={board === star ? 'star' : board}
  onPointerDown={event => event.stopPropagation()} onClick={() => open(!alone)}>
  {alone ? mt('level.back') : mt('level.beside', { n })}</MapButton>
 return alone ? <div className="ia-canvas-scene" style={{ left: 24, top: 60 }}>{way}</div> : way
}
