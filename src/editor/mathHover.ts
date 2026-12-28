/**
 * The box for drawn math under the mouse: the Lean source of the whole expression and, below it, Lean's hover info for the symbol that the
 * mouse is on, with the part of the source it's about highlighted. Moving to another symbol changes the info, but not the box.
 *
 * It's below the math, or above if there's no room, unlike the boxes about text, which are above, as in VS Code (the user's choice). The
 * source is next to the math on either side, with the info beyond it, so it can be read at once: it stays where it is when the info comes,
 * or changes. For that, the box's side is chosen without knowing the info (`goesAbove`), and the info is fitted into the room there.
 *
 * Nothing is shown while math is being edited, so the editor's text is the text that Lean has. In comments, there's only the source.
 */
import type { Extension, Text } from '@codemirror/state'
import { EditorView, ViewPlugin, hoverTooltip, repositionTooltips, type Rect, type TooltipView } from '@codemirror/view'
import { offsetAtPoint } from '../ui/mathSymbols.ts'
import { goesAbove, hoverCoords } from './boxCoords.ts'
import type { HoverInfo } from './host.ts'
import { hoverHtml } from './hoverHtml.ts'
import type { AskHover } from './leanHover.ts'
import { drawProblem, drawSource, endOfExpression, mathState } from './math.ts'
import { findPieces, type Piece } from './pieces.ts'

/** How long the mouse rests on math before its box, in ms. Less than for text (CodeMirror's 300, as VS Code's), as seeing the Lean is part of reading. */
export const MATH_HOVER_MS = 150
/** How long the source waits for Lean's info, in ms: too short to notice, but Lean usually takes less, and then the box doesn't grow just after it's shown. */
const WAIT = 30
/** How long the mouse has to rest on another symbol, in ms, so that the info isn't lost on the way to the box, to scroll it. */
const REST = 150
/** The least height of the info, in px, however little room there is. */
const LEAST_INFO = 48
/** More than the info's margin, padding and line, and the gap between the box and the math, in px. */
const INFO_EDGES = 20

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

/** Whether the box for `piece` goes above it. In a comment, there's no info to leave room for, so it's CodeMirror that moves it if it doesn't fit. */
export function isBoxAbove(view: EditorView, piece: Piece): boolean {
  if (piece.place === 'comment') return false
  const { doc } = view.state
  const end = endOfExpression(view.state.field(mathState).pieces, piece)
  return goesAbove(view, piece.from, doc.lineAt(end).number - doc.lineAt(piece.expression).number + 1)
}

/** Lean's info for the symbol that the mouse was on when the box was asked for. `inTime` if it came before the box was shown. */
interface FirstInfo {
  symbol: number
  answer: Promise<HoverInfo | null>
  inTime?: { info: HoverInfo | null }
}

/** `place` is where the math is, and the box's side of it, as the layout can't be read while CodeMirror creates the box. */
function createBox(view: EditorView, piece: Piece, place: { at: Rect | null; isAbove: boolean }, ask?: AskHover, first?: FirstInfo): TooltipView {
  const text = view.state.doc.toString()
  const end = endOfExpression(view.state.field(mathState).pieces, piece)
  const ticks = piece.place === 'comment' && piece.from < end ? 1 : 0
  const dom = document.createElement('div')
  dom.className = 'math-box'
  const show = (info: HoverInfo | null | undefined) => {
    dom.replaceChildren(drawSource(text, piece.expression + ticks, end - ticks, info ?? undefined))
    if (piece.problem !== undefined) dom.append(drawProblem(piece.problem))
    if (!info) return
    const about = document.createElement('div')
    about.className = 'lean-hover'
    about.innerHTML = hoverHtml(info.contents)
    dom.append(about)
    fit()
  }

  let { at, isAbove } = place
  /** Limits the info to the room there is beside the rest of the box, so that it can't move the box to the other side, or sideways. */
  const fit = () => {
    const box = dom.closest<HTMLElement>('.cm-tooltip')
    const info = dom.querySelector<HTMLElement>('.lean-hover')
    if (!box || !info || !at) return
    info.style.display = 'none'
    const { width, height } = box.getBoundingClientRect()
    const edges = width - dom.getBoundingClientRect().width
    info.style.display = ''
    const { clientWidth, clientHeight } = document.documentElement
    const left = Math.max(0, Math.min(at.left, clientWidth - width))
    const room = (isAbove ? at.top : clientHeight - at.bottom) - height - INFO_EDGES
    info.style.setProperty('--info-width', `${Math.floor(clientWidth - left - edges)}px`)
    info.style.setProperty('--info-height', `${Math.floor(Math.max(LEAST_INFO, room))}px`)
  }
  show(first?.inTime?.info)
  const showLater = (info: HoverInfo | null) => {
    // The text may have been scrolled.
    at = hoverCoords(view)(piece.from)
    show(info)
    repositionTooltips(view)
  }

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
    showLater(info)
  }
  const moved = () => {
    clearTimeout(resting)
    resting = window.setTimeout(() => void update(), REST)
  }
  return {
    dom,
    getCoords: hoverCoords(view),
    mount() {
      fit()
      view.dom.addEventListener('mousemove', moved)
      if (!first) void update()
      else if (!first.inTime) {
        void first.answer.then((info) => {
          if (!isGone && symbol === first.symbol && info) showLater(info)
        })
      }
    },
    positioned() {
      // CodeMirror moves it to the other side if even the rest of it doesn't fit.
      const isNowAbove = dom.closest('.cm-tooltip')?.classList.contains('cm-tooltip-above') ?? isAbove
      if (isNowAbove === isAbove) return
      isAbove = isNowAbove
      fit()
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
      const box = (first?: FirstInfo) => {
        const place = { at: hoverCoords(view)(piece.from), isAbove: isBoxAbove(view, piece) }
        return { pos: piece.from, end: piece.to, above: place.isAbove, create: () => createBox(view, piece, place, askHere, first) }
      }
      const symbol = askHere && symbolUnderMouse(view, piece)
      if (!askHere || symbol === undefined) return box()
      const { doc } = view.state
      const answer = infoAt(view, askHere, symbol)
      const late = new Promise<undefined>((resolve) => setTimeout(resolve, WAIT))
      return Promise.race([answer.then((info) => ({ info })), late]).then((inTime) => (view.state.doc === doc ? box({ symbol, answer, ...(inTime && { inTime }) }) : null))
    },
    { hideOnChange: true, hoverTime: MATH_HOVER_MS },
  ),
]
