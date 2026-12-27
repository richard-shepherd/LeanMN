/**
 * Draws the prime of `∑'` and `∏'` small and pale, in the sign's top right corner. MathLive would put it above the sign, as it does
 * an upper limit, which is what it would look like.
 *
 * Its LaTeX is still the plain `\sum'_{n : ℕ}`, as that's what can be typed and edited in a field. `\mathop{\sum\nolimits'}\limits_{…}`
 * looks right, but the cursor can't get to its range. So drawn math is given that just before it's drawn, and in a field,
 * MathLive's own function for drawing limits is replaced. That's internal to it: if a new version doesn't have it, the prime is above the sign.
 */
import type { MathfieldElement } from 'mathlive'

/** Pale, whatever the colour around it, as in a comment or a dark theme. */
const OPACITY = '0.4'

const GROUP = String.raw`\{(?:[^{}]|\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})*\}`
const PRIME = String.raw`(?:'|\^\{\s*\\prime\s*\}|\^\\prime(?![a-zA-Z]))`
/** The prime can be on either side of the range: MathLive writes it after. */
const PRIMED = new RegExp(String.raw`\\(sum|prod)\s*(?:${PRIME}\s*(_${GROUP})?|(_${GROUP})\s*${PRIME})`, 'g')

/** LaTeX for drawing outside a field, with its primes in the signs' corners. */
export const withCornerPrimes = (latex: string): string =>
  latex.replace(PRIMED, (_, sign: string, after?: string, before?: string) => `\\mathop{\\${sign}\\nolimits^{\\htmlStyle{opacity:${OPACITY}}{\\prime}}}\\limits${after ?? before ?? ''} `)

interface Box {
  children?: Box[]
  setStyle?(property: string, value: string): void
}

/** The parts of a MathLive item that are used here. */
interface Atom {
  type?: string
  command?: string
  value?: string
  superscript?: Atom[]
  subscript?: Atom[]
  attachSupsub?(context: unknown, options: { base: Box }): Box
  attachLimits?(context: unknown, options: { base: Box }): Box
}

const isSign = (atom: Atom | undefined) => /^\\(sum|prod)$/.test(atom?.command ?? '')
/** Whether an item of a field is `∑` or `∏`, with nothing above. */
export const canBePrimed = (atom: Atom | undefined): boolean => isSign(atom) && !atom!.superscript

/** Whether an item of a field is `∑'` or `∏'`. */
export function isPrimedSum(atom: Atom | undefined): boolean {
  if (!isSign(atom)) return false
  const [first, prime, ...rest] = atom!.superscript ?? []
  return first?.type === 'first' && prime?.command === '\\prime' && rest.length === 0
}

/** Calls `draw` as if the item had no `script`. */
function without<T>(atom: Atom, script: 'superscript' | 'subscript', draw: () => T): T {
  Object.defineProperty(atom, script, { value: undefined, configurable: true })
  try {
    return draw()
  } finally {
    // The prototype's own is still there.
    delete atom[script]
  }
}

let isSetUp = false

/** Makes every field draw its primes in the signs' corners. `field` has to be on the page. */
export function setUpPrimedSums(field: MathfieldElement) {
  if (isSetUp) return
  const { model } = (field as unknown as { _mathfield?: { model?: { at(position: number): Atom | undefined } } })._mathfield ?? {}
  let prototype = model?.at(0)
  while (prototype && !Object.hasOwn(prototype, 'attachLimits')) prototype = Object.getPrototypeOf(prototype) as Atom | undefined
  const attachLimits = prototype?.attachLimits
  if (!prototype || !attachLimits || !prototype.attachSupsub) return
  isSetUp = true
  prototype.attachLimits = function (context, options) {
    if (!isPrimedSum(this)) return attachLimits.call(this, context, options)
    const base = without(this, 'subscript', () => this.attachSupsub!(context, { base: options.base }))
    base.children?.at(-1)?.setStyle?.('opacity', OPACITY)
    return without(this, 'superscript', () => attachLimits.call(this, context, { base }))
  }
}
