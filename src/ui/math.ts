import { convertLatexToMarkup } from 'mathlive'
import 'mathlive/fonts.css'
import 'mathlive/static.css'
import { withPaleSymbols } from './paleSymbols.ts'
import { withCornerPrimes } from './primedSums.ts'

/** Draws LaTeX, with numbers and names marked up so that they can be coloured. */
export function renderMath(latex: string, tag: 'span' | 'div'): HTMLElement {
  const el = document.createElement(tag)
  el.className = 'math'
  // By default `∧` and `∨` are spaced more tightly than the `=` signs on either side.
  const spaced = withPaleSymbols(withCornerPrimes(latex)).replace(/\\(?:land|lor)(?![a-zA-Z])/g, '\\;$&\\;')
  el.innerHTML = convertLatexToMarkup(spaced, { defaultMode: 'math' })
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent!.trim()
    const parent = walker.currentNode.parentElement!
    if (/^[\d.]+$/.test(text)) parent.classList.add('lean-constant')
    else if (/^\p{L}/u.test(text)) parent.classList.add('lean-variable')
  }
  return el
}
