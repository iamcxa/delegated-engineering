import { useEffect, useLayoutEffect, useRef } from 'react'
import { useValue, type Editor, type TLPageId } from 'tldraw'
import { pageId, star } from '../../lib/product-map.mjs'
import { addBoard, columnsOf } from './columns'
import { showBox } from './levels'
import { MapButton, useMapT } from './ProductMapUI'

export type Adding = {
 unavailable: boolean
 sending?: { pending?: boolean; failure?: { text: string; retry: boolean } }
 open: (board: string) => void
 write: (board: string, text: string) => void
 put: (board: string) => void
 cancel: (board: string) => void
}

// A long name inside a sentence: enough of it to know which one is meant. Two Latin letters take the room of one Chinese character.
export function short(name: string, room = 9) {
 let left = room
 const kept = [...name].filter(letter => { left -= letter.charCodeAt(0) < 0x2e80 ? .5 : 1; return left >= 0 }).join('')
 return kept === name ? name : `${kept.trimEnd()}…`
}

// Adds a goal or a bet in its column. Words that he left there are shown instead, and a press goes on with them.
export function AddButton({ editor, board, adding }: { editor: Editor; board: string; adding: Adding }) {
 const mt = useMapT()
 const half = useValue('words not sent', () => columnsOf(editor).drafts.get()[board]?.trim(), [editor, board])
 const next = useValue('the tool bar adds here', () => !columnsOf(editor).line.get() && addBoard(editor) === board, [editor, board])
 return <button type="button" className="add-card" data-next={next || undefined} data-half={half ? 'true' : undefined} data-add-to={board} disabled={adding.unavailable}
  onPointerDown={event => event.stopPropagation()} onClick={() => adding.open(board)}>
  {half ? mt('add.half', { text: half }) : `＋ ${mt(board === star ? 'level.goals' : 'level.bets')}`}</button>
}

// The one line he types, where the card will stand.
export function AddLine({ editor, board, name, adding }: { editor: Editor; board: string; name: string; adding: Adding }) {
 const mt = useMapT()
 const { line, drafts } = columnsOf(editor)
 const open = useValue('line is open here', () => line.get()?.board === board, [line, board])
 const text = useValue('words of the line', () => drafts.get()[board] ?? '', [drafts, board])
 const box = useRef<HTMLDivElement>(null), words = useRef<HTMLTextAreaElement>(null)
 const { pending, failure } = adding.sending ?? {}
 useEffect(() => { if (open) words.current!.focus({ preventScroll: true }) }, [open])
 useLayoutEffect(() => {
  if (!open) return
  words.current!.style.height = '0'
  words.current!.style.height = `${words.current!.scrollHeight}px`
  const height = box.current!.offsetHeight
  if (line.get()?.height !== height) line.set({ board, height })
  showBox(editor, pageId(board) as TLPageId, box.current!.parentElement!.offsetTop, height)
 }, [open, text, pending, failure?.text])
 if (!open) return board === star ? null : <AddButton editor={editor} board={board} adding={adding} />
 const goal = board === star
 return <div ref={box} id="product-map-create" className="add-line" onPointerDown={event => event.stopPropagation()}>
  <textarea ref={words} rows={1} value={text} readOnly={pending || failure?.retry} data-testid="product-map.add-line"
   aria-label={mt(goal ? 'add.goal' : 'add.bet')} placeholder={mt(goal ? 'add.goalHint' : 'add.betHint')}
   onChange={event => adding.write(board, event.currentTarget.value)}
   onKeyDown={event => {
    event.stopPropagation()
    // This Enter or Escape belongs to the input method, which is still choosing a character.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter') { event.preventDefault(); adding.put(board) } else if (event.key === 'Escape') adding.cancel(board)
   }} />
  {!goal && <p>{mt('add.where', { goal: short(name, 14) })}</p>}
  {failure && <p role="alert">{failure.text}</p>}
  <div className="add-line-foot">
   <MapButton variant="primary" size="sm" disabled={pending || !text.trim()} onClick={() => adding.put(board)}>{mt(pending ? 'outline.adding' : failure?.retry ? 'board.retryCreate' : 'add.put')}</MapButton>
   <MapButton size="sm" disabled={pending} onClick={() => adding.cancel(board)}>{mt('outline.cancel')}</MapButton>
  </div>
 </div>
}
