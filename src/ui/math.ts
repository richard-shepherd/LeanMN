import { convertLatexToMarkup } from 'mathlive'
import 'mathlive/fonts.css'
import 'mathlive/static.css'
import { withPaleSymbols } from './paleSymbols.ts'
import { withCornerPrimes } from './primedSums.ts'

/** MathLive draws `ℚ` as a Q in a font of its own. */
const NUMBER_TYPES: Record<string, string> = { N: 'ℕ', Z: 'ℤ', Q: 'ℚ', R: 'ℝ', C: 'ℂ' }

/** A name, or a number. */
const COLOURED = /(\p{L}[\p{L}\d_.'′]*)|\d+(?:\.\d+)*/gu

/**
 * Marks the names and numbers in text that has other symbols too: MathLive puts neighbours in the same font together, such as the `−6`
 * of `(−6, 5)`, or `−foo`.
 */
function markWithin(text: Text) {
  // From the end, so that the places before stay the same.
  for (const { 0: found, 1: name, index } of [...text.data.matchAll(COLOURED)].reverse()) {
    const part = text.splitText(index)
    part.splitText(found.length)
    const mark = document.createElement('span')
    mark.className = name ? 'lean-variable' : 'lean-constant'
    part.replaceWith(mark)
    mark.append(part)
  }
}

/** `0x1F`, as `toLatex` draws it. It's marked before it's drawn, as MathLive puts each `f` in an element of its own. */
const IN_BASE = /\\mathrm\{0[xXbBoO][\da-fA-F]+\}/g

/** Draws LaTeX, with numbers and names marked up so that they can be coloured. */
export function renderMath(latex: string, tag: 'span' | 'div'): HTMLElement {
  const el = document.createElement(tag)
  el.className = 'math'
  // By default `∧` and `∨` are spaced more tightly than the `=` signs on either side.
  const spaced = withPaleSymbols(withCornerPrimes(latex))
    .replace(/\\(?:land|lor)(?![a-zA-Z])/g, '\\;$&\\;')
    // It has none between `∃` and its variable, which leans into it.
    .replace(/\\exists!|\\(?:forall|exists)(?![a-zA-Z])/g, '$&\\,')
    .replace(IN_BASE, '\\class{lean-constant}{$&}')
  el.innerHTML = convertLatexToMarkup(spaced, { defaultMode: 'math' })
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) texts.push(walker.currentNode as Text)
  for (const node of texts) {
    const text = node.data.trim()
    const parent = node.parentElement!
    if (parent.closest('.lean-constant')) continue
    if (parent.classList.contains('ML__bb') && /^[NZQRC]+$/.test(text)) {
      // As in the text around the math, where the math's font makes them stand out too much.
      node.data = text.replace(/./g, (letter) => NUMBER_TYPES[letter]!)
      parent.classList.remove('ML__bb')
      parent.classList.add('number-type', 'lean-keyword')
    } else if (/^[\d.]+$/.test(text)) parent.classList.add('lean-constant')
    else if (/^\p{L}[\p{L}\d_.'′]*$/u.test(text)) parent.classList.add('lean-variable')
    else markWithin(node)
  }
  return el
}
