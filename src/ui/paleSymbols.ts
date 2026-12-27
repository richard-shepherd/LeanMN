/**
 * Draws `↑`, `⇑`, `•` and the `⁻` of `∫⁻` small and pale: they matter to Lean, but a mathematician wouldn't write them.
 *
 * In our LaTeX they're commands of our own, `\coe`, `\coefn`, `\smul` and `\lminus`. In a field, those are MathLive macros, whose names it
 * keeps in the field's LaTeX. Drawn math has them put in just before it's drawn, as with the primes in `primedSums.ts`.
 */

/** Pale, whatever the colour around it, as in a comment or a dark theme. */
const pale = (latex: string) => `\\htmlStyle{opacity:0.45}{${latex}}`

/** By their characters, as in a field `\bullet` and `\uparrow` are given the meaning of these (`ABBREVIATIONS`), so would go round for ever. */
const PALE: Record<string, string> = {
  coe: `\\mathord{${pale('{\\scriptstyle\\char"2191}')}}`,
  coefn: `\\mathord{${pale('{\\scriptstyle\\char"21D1}')}}`,
  // A little larger than the dot for `*`, so that they aren't confused. It's text as only that can be moved up to the middle, and MathLive
  // loses its place after a `$…$` in there.
  smul: `\\mathbin{${pale('\\raisebox{0.02em}{\\scriptsize •}')}}`,
  lminus: `\\mathord{${pale('\\char"2212')}}`,
}
const NAMES = new RegExp(`\\\\(${Object.keys(PALE).join('|')})(?![a-zA-Z])`, 'g')

/** LaTeX for drawing outside a field. */
export const withPaleSymbols = (latex: string): string => latex.replace(NAMES, (_, name: string) => PALE[name]!)

/** For a field. Each is one item there: the cursor doesn't go inside. */
export const PALE_MACROS = Object.fromEntries(Object.entries(PALE).map(([name, def]) => [name, { def, args: 0, captureSelection: true }]))
