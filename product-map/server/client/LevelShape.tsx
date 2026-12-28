import { forwardRef } from 'react'
import { DefaultShapeWrapper, useEditor, useValue, type TLShapeWrapperProps } from 'tldraw'
import { levelShift } from './levels'

// The canvas places a shape by its own page; one of a level beside the page worked on is moved to its column.
export const LevelShape = forwardRef<HTMLDivElement, TLShapeWrapperProps>(function LevelShape(props, ref) {
 const editor = useEditor()
 const shift = useValue('level shift', () => {
  const page = editor.getAncestorPageId(props.shape)
  return page ? levelShift(editor, page) : 0
 }, [editor, props.shape])
 return <DefaultShapeWrapper {...props} ref={ref} style={{ ...props.style, translate: shift ? `${shift}px 0` : undefined }} />
})
