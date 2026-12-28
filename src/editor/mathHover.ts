/**
 * The box for drawn math under the mouse: the Lean source of the whole expression and, below it, Lean's hover info for the symbol that the
 * mouse is on, with the part of the source it's about highlighted. Moving to another symbol changes the info, but not the box.
 *
 * It's below the math, or above if there's no room, unlike the boxes about text, which are above, as in VS Code (the user's choice). So the
 * source is next to the math, as it is while typing, and stays where it is when the info below it changes.
 *
 * Nothing is shown while math is being edited, so the editor's text is the text that Lean has. In comments, there's only the source.
 */
import type { Extension, Text } from '@codemirror/state'
import { EditorView, ViewPlugin, hoverTooltip, repositionTooltips, type TooltipView } from '@codemirror/view'
import { offsetAtPoint } from '../ui/mathSymbols.ts'
import { hoverCoords } from './boxCoords.ts'
import type { HoverInfo } from './host.ts'
import { hoverHtml } from './hoverHtml.ts'
import type { AskHover } from './leanHover.ts'
import { drawProblem, drawSource, endOfExpression, mathState } from './math.ts'
import { findPieces, type Piece } from './pieces.ts'

/** How long the source waits for Lean's info, in ms, so that the box is placed by its full height. Lean usually takes a few. */
const WAIT = 150
/** How long the mouse has to rest on another symbol, in ms, so that the info isn't lost on the way to the box, to scroll it. */
const REST = 150

/** Where the mouse was last. CodeMirror doesn't say, and only gives the position of the whole piece. */
const mouse = ViewPlugin.define(() => ({ x: 0, y: 0 }), {
  eventHandlers: {
    mousemove(event) {
      this.x = event.clientX
      this.y = event.clientY
    },
  },
})

const markedPieces = new WeakMap<Text, Piece[]>()

/** The position in the text of the symbol under the mouse, if it's in `piece`. */
function symbolUnderMouse(view: EditorView, piece: Piece): number | undefined {
  const at = view.plugin(mouse)
  const drawn = at && document.elementFromPoint(at.x, at.y)?.closest('.math')
  if (!drawn || !view.contentDOM.contains(drawn) || view.posAtDOM(drawn) !== piece.from) return undefined
  const { doc } = view.state
  let marked = markedPieces.get(doc)
  if (!marked) markedPieces.set(doc, (marked = findPieces(doc.toString(), false, true)))
  const latex = marked.find((p) => p.from === piece.from && p.to === piece.to)?.latex
  return latex === undefined ? undefined : offsetAtPoint(drawn, latex, at.x, at.y)
}

/** Lean's info, or `null` if it has none, or if the text has changed since. */
async function infoAt(view: EditorView, ask: AskHover, pos: number): Promise<HoverInfo | null> {
  const { doc } = view.state
  const info = await ask(pos).catch(() => null)
  return info && info.contents.length > 0 && view.state.doc === doc ? info : null
}

function createBox(view: EditorView, piece: Piece, ask?: AskHover, first?: { symbol: number; info: HoverInfo | null }): TooltipView {
  const text = view.state.doc.toString()
  const end = endOfExpression(view.state.field(mathState).pieces, piece)
  const ticks = piece.place === 'comment' && piece.from < end ? 1 : 0
  const dom = document.createElement('div')
  const show = (info: HoverInfo | null | undefined) => {
    dom.replaceChildren(drawSource(text, piece.expression + ticks, end - ticks, info ?? undefined))
    if (piece.problem !== undefined) dom.append(drawProblem(piece.problem))
    if (!info) return
    const about = document.createElement('div')
    about.className = 'lean-hover'
    about.innerHTML = hoverHtml(info.contents)
    dom.append(about)
  }
  show(first?.info)

  let symbol = first?.symbol
  let resting = 0
  let isGone = false
  const update = async () => {
    const found = symbolUnderMouse(view, piece)
    // Between symbols, and on the box itself, it stays as it is.
    if (!ask || found === undefined || found === symbol) return
    symbol = found
    const info = await infoAt(view, ask, found)
    if (isGone || symbol !== found) return
    show(info)
    repositionTooltips(view)
  }
  const moved = () => {
    clearTimeout(resting)
    resting = window.setTimeout(() => void update(), REST)
  }
  return {
    dom,
    getCoords: hoverCoords(view),
    mount() {
      view.dom.addEventListener('mousemove', moved)
      // Lean's info for the first symbol, if it wasn't in time.
      if (!first) void update()
    },
    destroy() {
      isGone = true
      clearTimeout(resting)
      view.dom.removeEventListener('mousemove', moved)
    },
  }
}

export const mathHover = (ask?: AskHover): Extension => [
  mouse,
  hoverTooltip(
    (view, pos) => {
      const { pieces, editing } = view.state.field(mathState)
      const piece = pieces.find((p) => p.from === pos)
      if (!piece || editing) return null
      const askHere = piece.place === undefined && piece.problem === undefined ? ask : undefined
      const box = (first?: { symbol: number; info: HoverInfo | null }) => ({
        pos: piece.from,
        end: piece.to,
        above: false,
        create: () => createBox(view, piece, askHere, first),
      })
      const symbol = askHere && symbolUnderMouse(view, piece)
      if (!askHere || symbol === undefined) return box()
      const { doc } = view.state
      const inTime = infoAt(view, askHere, symbol).then((info) => ({ symbol, info }))
      const late = new Promise<undefined>((resolve) => setTimeout(resolve, WAIT))
      return Promise.race([inTime, late]).then((first) => (view.state.doc === doc ? box(first) : null))
    },
    { hideOnChange: true },
  ),
]
