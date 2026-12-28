/**
 * Which part of the Lean a symbol in drawn math stands for.
 *
 * The drawing itself has no marks, as they'd change its spacing: MathLive puts a thin space before the `∑` of `x ∑ i, f i`, but not if
 * the sum is in a group. So the same math is drawn again from its marked LaTeX (`toLatexLines`), without being shown, and the two are
 * matched symbol by symbol. If they don't match, nothing is found.
 */
import { renderMath } from './math.ts'

/** A character of some text, or a line, which has no text. MathLive puts the letters of `n x` in one text, but not in the marked drawing. */
interface Symbol {
  node: Text | Element
  /** The character, or the line's class. Brackets are all the same, as below. */
  name: string
  /** Where the character is in the text. */
  from: number
  to: number
}

/** A tall bracket made of several characters, one above another. */
const STACKED = '.ML__delim-mult'
/** Around a big operator, MathLive may draw a bracket that's stacked in one drawing as a single character in the other. */
const BRACKET = /[()[\]{}⟨⟩⌊⌋⌈⌉|∣‖∥]/

/** How far, in px, from a fraction's line still counts as on it, as it's only about 1px thick. */
const NEAR_LINE = 3
/** How far to the side of a symbol still counts as on it, such as in the space around a `+`, as a part of the text's size. */
const NEAR_SIDE = 0.3

const LINES = '.ML__frac-line, .ML__sqrt-line'

/** What can be seen of drawn math, in order. MathLive also has text of only a zero-width space. */
function symbolsOf(math: Element): Symbol[] {
  const found: Symbol[] = []
  const walker = document.createTreeWalker(math, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text | Element
    if (node instanceof Text) {
      if (node.parentElement!.closest(STACKED)) continue
      for (const { 0: character, index } of node.data.matchAll(/[^\s\u200b]/gu)) {
        found.push({ node, name: BRACKET.test(character) ? 'bracket' : character, from: index, to: index + character.length })
      }
    } else if (node.matches(STACKED)) found.push({ node, name: 'bracket', from: 0, to: 0 })
    else if (node.matches(LINES)) found.push({ node, name: node.className, from: 0, to: 0 })
  }
  return found
}

/** Each symbol of `drawn`, with the offset that its mark gives, or `null` if the marked drawing has other symbols. */
export function markedSymbols(drawn: Element, markedLatex: string): { symbol: Symbol; at: number }[] | null {
  const symbols = symbolsOf(drawn)
  const marked = symbolsOf(renderMath(markedLatex, 'span'))
  if (symbols.length !== marked.length || symbols.some(({ name }, i) => name !== marked[i]!.name)) return null
  return symbols.map((symbol, i) => {
    const { node } = marked[i]!
    const parent = node instanceof Text ? node.parentElement! : node
    return { symbol, at: Number(parent.closest('[data-at]')?.getAttribute('data-at') ?? NaN) }
  })
}

/** The offset for the symbol of `drawn` at a place on the screen, if there's one there. */
export function offsetAtPoint(drawn: Element, markedLatex: string, x: number, y: number): number | undefined {
  const side = parseFloat(getComputedStyle(drawn).fontSize) * NEAR_SIDE
  let best: { at: number; aside: number; away: number } | undefined
  for (const { symbol, at } of markedSymbols(drawn, markedLatex) ?? []) {
    const box = boxOf(symbol)
    const aside = Math.max(box.left - x, x - box.right, 0)
    const fromMiddle = Math.abs(y - (box.top + box.bottom) / 2)
    if (symbol.node instanceof Element && symbol.node.matches(LINES)) {
      if (aside === 0 && fromMiddle <= NEAR_LINE) return Number.isNaN(at) ? undefined : at
      continue
    }
    if (aside > side || y < box.top || y > box.bottom || Number.isNaN(at)) continue
    // A symbol's box is as tall as its font, so those above and below each other overlap. A taller one reaches further.
    const away = fromMiddle / box.height
    if (!best || aside < best.aside || (aside === best.aside && away < best.away)) best = { at, aside, away }
  }
  return best?.at
}

function boxOf({ node, from, to }: Symbol): DOMRect {
  if (node instanceof Element) return node.getBoundingClientRect()
  const range = document.createRange()
  range.setStart(node, from)
  range.setEnd(node, to)
  return range.getBoundingClientRect()
}
