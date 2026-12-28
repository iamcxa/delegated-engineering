import type { ReactNode } from 'react'
import { useValue, type Editor, type TLPageId } from 'tldraw'
import { MINDMAP_CARD_X, normalizeCardType, pageId, projectedNoteMeta, star } from '../../lib/product-map.mjs'
import { spaceOf } from './cards'
import { addBoard } from './columns'
import { levelShift, levelsOf } from './levels'
import { readProjectedStoreGraph } from './product-map-note-tools'
import { useMapT } from './ProductMapUI'

// The name of a column over its first card. The column he works on, where a new card goes, is underlined.
// `children` stands at the end of the name; on a board alone, which has no such name, it stands by itself.
export function LevelHeading({ editor, board, children }: { editor: Editor; board: string; children: ReactNode }) {
 const mt = useMapT()
 const page = pageId(board) as TLPageId
 const view = useValue('level heading', () => {
  if (!levelsOf(editor).levels().some(level => level.page === page)) return null
  const graph = readProjectedStoreGraph(editor)
  const kind = board === star ? 'star' : normalizeCardType(graph.types.get(board))
  const at = editor.pageToViewport({ x: MINDMAP_CARD_X + levelShift(editor, page), y: 0 })
  return { at, width: spaceOf(editor, page).width, zoom: editor.getZoomLevel(), worked: addBoard(editor) === board, kind, name: graph.cards.get(board)?.text ?? '', n: graph.children.get(board)?.size ?? 0 }
 }, [editor, board, page])
 if (!view) return children
 return <div className="ia-canvas-scene" style={{ left: view.at.x, top: view.at.y, transform: `scale(${view.zoom})` }}>
  <div className="level-heading-row" style={{ width: view.width }}><span className="level-heading" data-worked={view.worked || undefined} data-testid={`product-map.level-${view.kind}`}>
   {view.kind === 'star' ? mt('level.goals') : view.kind === 'outcome' ? mt('level.bets') : view.name}
  </span>{view.kind === 'outcome' ? view.n === 0 && <span className="level-count">{mt('time.noBets')}</span>
   : view.kind !== 'star' && <span className="level-count">{mt('level.inside', { n: view.n })}</span>}{children}</div>
 </div>
}
