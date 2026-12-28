/**
 * Where the boxes about something in the text go when its start is scrolled out of sight sideways, as with long lines
 * in a narrow tab. CodeMirror hides a box whose place is out of sight, even if the mouse is on the rest of the text.
 * Hover boxes also keep clear of math that's taller than its line of text.
 */
import type { EditorView, Rect } from '@codemirror/view'

/** Where `pos` is on the page or, if that's behind the line numbers or beyond, the edge of what can be seen of its line. */
export function coordsInSight(view: EditorView, pos: number): Rect | null {
  const at = view.coordsAtPos(pos, 1)
  if (!at) return null
  const gutters = view.scrollDOM.querySelector('.cm-gutters')
  const edge = gutters ? gutters.getBoundingClientRect().right : view.scrollDOM.getBoundingClientRect().left
  return { left: Math.max(at.left, edge), right: Math.max(at.right, edge), top: at.top, bottom: at.bottom }
}

const placers = new WeakMap<EditorView, (pos: number) => Rect>()

/**
 * `getCoords` for a hover box. It's the same function for each box in a view, as CodeMirror puts those shown together
 * in one, and ignores what they say if they differ.
 */
export function hoverCoords(view: EditorView): (pos: number) => Rect {
  let placer = placers.get(view)
  // CodeMirror hides the box for `null`, as it does by default when the line isn't drawn, though its type leaves it out.
  if (!placer) placers.set(view, (placer = (pos) => withWholeLine(view, pos, coordsInSight(view, pos)) as Rect))
  return placer
}

/** Makes room for tall math: a box below goes under the whole line, and one above the math at `pos` goes over all of it. */
function withWholeLine(view: EditorView, pos: number, at: Rect | null): Rect | null {
  if (!at) return null
  const drawn = [...view.contentDOM.querySelectorAll('.math')].find((math) => view.posAtDOM(math) === pos)
  const top = Math.min(at.top, drawn?.getBoundingClientRect().top ?? at.top)
  return { ...at, top, bottom: Math.max(at.bottom, view.documentTop + view.lineBlockAt(pos).bottom) }
}
