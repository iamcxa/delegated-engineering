import { useValue, type Editor, type TLPageId } from 'tldraw'
import { MINDMAP_CARD_X, pageId, star } from '../../lib/product-map.mjs'
import { besideColumns, isDrawing, levelShift, levelsOf } from './levels'
import { MapButton, useMapT } from './ProductMapUI'

// Over a column: how many drawings of its board do not stand between the columns, and the way to them and back.
export function BesideColumns({ editor, board, open }: { editor: Editor; board: string; open: (alone: boolean) => void }) {
 const mt = useMapT()
 const page = pageId(board) as TLPageId
 const view = useValue('drawings beside the columns', () => {
  const alone = !levelsOf(editor).levels().length
  const ids = alone ? editor.getSortedChildIdsForParent(page).filter(id => isDrawing(editor, id)) : besideColumns(editor, page)
  // The way back stands still under the toolbar, wherever he has moved the board.
  const at = alone ? { x: 24, y: 88 } : editor.pageToViewport({ x: MINDMAP_CARD_X + levelShift(editor, page), y: 0 })
  return { alone, n: ids.length, at, zoom: alone ? 1 : editor.getZoomLevel() }
 }, [editor, page])
 if (view.alone ? matchMedia('(max-width: 700px)').matches : !view.n) return null
 return <div className="ia-canvas-scene" style={{ left: view.at.x, top: view.at.y, transform: `scale(${view.zoom})` }}>
  <MapButton size="sm" variant="ghost" className="beside-columns" data-testid={view.alone ? 'product-map.columns' : 'product-map.beside'} data-board={board === star ? 'star' : board}
   onPointerDown={event => event.stopPropagation()} onClick={() => open(!view.alone)}>
   {view.alone ? mt('level.back') : mt('level.beside', { n: view.n })}</MapButton>
 </div>
}
