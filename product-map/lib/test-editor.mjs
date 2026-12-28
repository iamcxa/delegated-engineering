import { MINDMAP_CARD_HEIGHT, MINDMAP_CARD_WIDTH } from './product-map.mjs'

// A real tldraw editor in Node, on a page that is only as real as its constructor asks for.
export async function testEditor() {
  class Element {
    style = { setProperty() {}, removeProperty() {} }
    classList = { add() {}, remove() {}, toggle() {} }
    dataset = {}
    listeners = new Map()
    ownerDocument = page
    addEventListener(name, run) { this.listeners.set(name, run) }
    removeEventListener(name) { this.listeners.delete(name) }
    getContext() { return null }
    getBoundingClientRect() { return { x: 0, y: 0, top: 0, left: 0, width: 1440, height: 900, right: 1440, bottom: 900 } }
    cloneNode() { return new Element() }
    appendChild(child) { return child }
    setAttribute() {}
    insertAdjacentElement() {}
    remove() {}
    contains() { return false }
    closest() { return this }
    focus() {}
  }
  const view = Object.assign(new EventTarget(), {
    navigator: { platform: '', userAgent: '' }, devicePixelRatio: 1, innerWidth: 1440, innerHeight: 900, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, setTimeout, setInterval, clearTimeout, clearInterval,
    matchMedia: () => new EventTarget(),
  })
  const page = Object.assign(new EventTarget(), { createElement: () => new Element(), fonts: new Set(), defaultView: view })
  page.body = page.documentElement = new Element()
  Object.assign(globalThis, { window: view, document: page, requestAnimationFrame: view.requestAnimationFrame, cancelAnimationFrame: view.cancelAnimationFrame })
  const { createTLStore, defaultBindingUtils, defaultShapeUtils, defaultTools, Editor, NoteShapeUtil, Rectangle2d } = await import('tldraw')
  // A card has a fixed size, as on the board: nothing here can measure text.
  class CardShapeUtil extends NoteShapeUtil {
    getGeometry() { return new Rectangle2d({ width: MINDMAP_CARD_WIDTH, height: MINDMAP_CARD_HEIGHT, isFilled: true }) }
    getFontFaces() { return [] }
    component() { return null }
  }
  const shapeUtils = defaultShapeUtils.map((util) => util === NoteShapeUtil ? CardShapeUtil : util)
  const container = new Element()
  const editor = new Editor({
    store: createTLStore({ shapeUtils, bindingUtils: defaultBindingUtils }),
    shapeUtils, bindingUtils: defaultBindingUtils, tools: defaultTools, initialState: 'select', getContainer: () => container,
  })
  return { editor, container }
}
