import { convertLatexToMarkup } from 'mathlive'
import 'mathlive/fonts.css'
import 'mathlive/static.css'
import { withPaleSymbols } from './paleSymbols.ts'
import { withCornerPrimes } from './primedSums.ts'

/** MathLive draws `ℚ` as a Q in a font of its own. */
const NUMBER_TYPES: Record<string, string> = { N: 'ℕ', Z: 'ℤ', Q: 'ℚ', R: 'ℝ', C: 'ℂ' }

/** Draws LaTeX, with numbers and names marked up so that they can be coloured. */
export function renderMath(latex: string, tag: 'span' | 'div'): HTMLElement {
  const el = document.createElement(tag)
  el.className = 'math'
  // By default `∧` and `∨` are spaced more tightly than the `=` signs on either side.
  const spaced = withPaleSymbols(withCornerPrimes(latex))
    .replace(/\\(?:land|lor)(?![a-zA-Z])/g, '\\;$&\\;')
    // It has none between `∃` and its variable, which leans into it.
    .replace(/\\exists!|\\(?:forall|exists)(?![a-zA-Z])/g, '$&\\,')
  el.innerHTML = convertLatexToMarkup(spaced, { defaultMode: 'math' })
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent!.trim()
    const parent = walker.currentNode.parentElement!
    if (parent.classList.contains('ML__bb') && /^[NZQRC]+$/.test(text)) {
      // As in the text around the math, where the math's font makes them stand out too much.
      walker.currentNode.textContent = text.replace(/./g, (letter) => NUMBER_TYPES[letter]!)
      parent.classList.remove('ML__bb')
      parent.classList.add('number-type', 'lean-keyword')
    } else if (/^[\d.]+$/.test(text)) parent.classList.add('lean-constant')
    else if (/^\p{L}/u.test(text)) parent.classList.add('lean-variable')
  }
  return el
}
