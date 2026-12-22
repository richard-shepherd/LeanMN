/**
 * Lean → MN → Lean, for every kind of expression inside every other and for random ones. This checks that our converters
 * agree with each other; `npm run test:syntax` checks that Lean agrees with them.
 */
import { expect, test } from 'vitest'
import { fromLatex } from '../src/core/fromLatex.ts'
import { tokenize } from '../src/core/lexer.ts'
import { UnsupportedError, parseExpr } from '../src/core/parser.ts'
import { toLatex } from '../src/core/toLatex.ts'
import { toLean } from '../src/core/toLean.ts'
import type { Expr } from '../src/core/tree.ts'
import { NAMES, inFull, pairs, randomExpr, randomFrom } from './randomMath.ts'

const convert = (latex: string) => fromLatex(latex, undefined, NAMES)
const count = (text: string, part: string) => text.split(part).length - 1

/** To be fixed in step 3 of `review-plan.md`. There's an example of each at the end. */
const KNOWN = [
  /(!|\\complement\})\^/,
  /f\\,.*!/,
  /\\left\|(\\frac\{)+\\left\|/,
]

/** Takes out the brackets, leaving the structure they gave. */
const withoutParens = (e: Expr): Expr =>
  JSON.parse(JSON.stringify(e), (_, value) => (value?.kind === 'paren' ? value.body : value)) as Expr

/** Whether `text` is `source` with nothing changed but brackets added. */
function onlyAddsBrackets(text: string, source: string): boolean {
  const left = tokenize(source).map((t) => t.text)
  for (const { text: token } of tokenize(text)) {
    if (token === left[0]) left.shift()
    else if (token !== '(' && token !== ')') return false
  }
  return left.length === 0
}

test('Lean drawn as MN converts back to the same Lean, with every bracket it had', () => {
  const random = randomFrom(1)
  const wrong: string[] = []
  let checked = 0
  for (const e of [...pairs(), ...Array.from({ length: 20_000 }, () => randomExpr(random, 4, 0.15))]) {
    const source = toLean(e)
    let read
    try {
      read = parseExpr(source)
    } catch (error) {
      // Left as text, such as `f |x|`.
      if (error instanceof UnsupportedError) continue
      throw error
    }
    const latex = toLatex(read)
    if (KNOWN.some((known) => known.test(latex))) continue
    checked++
    const result = convert(latex)
    const isSame = onlyAddsBrackets(result, source) && inFull(parseExpr(result)) === inFull(read)
    // Every bracket that's drawn is one that someone could have typed.
    if (!isSame || count(result, '(') < count(latex, '\\left(')) wrong.push(`${source}  →  ${latex}  →  ${result}`)
  }
  expect(wrong.slice(0, 20)).toEqual([])
  expect(checked).toBeGreaterThan(15_000)
})

test('brackets typed in MN are still drawn once the math is saved', () => {
  const random = randomFrom(2)
  const wrong: string[] = []
  let checked = 0
  for (const e of Array.from({ length: 10_000 }, () => randomExpr(random, 3, 0.3))) {
    const latex = toLatex(e)
    if (KNOWN.some((known) => known.test(latex))) continue
    const lean = convert(latex)
    let drawn
    try {
      drawn = toLatex(parseExpr(lean))
    } catch (error) {
      if (error instanceof UnsupportedError) continue
      throw error
    }
    checked++
    // Saving again changes nothing, so brackets can't pile up either.
    if (count(drawn, '\\left(') < count(latex, '\\left(') || convert(drawn) !== lean) wrong.push(`${latex}  →  ${lean}  →  ${drawn}`)
  }
  expect(wrong.slice(0, 20)).toEqual([])
  expect(checked).toBeGreaterThan(7_000)
})

test.each([
  ['\\frac{\\left(x+1\\right)}{2}', '(x + 1) / 2'],
  ['x^{\\left(n+1\\right)}', 'x ^ (n + 1)'],
  ['\\sqrt{\\left(x+1\\right)}', '√(x + 1)'],
  ['a+\\left(b+c\\right)', 'a + (b + c)'],
])('typed brackets that change nothing in MN are at least in the Lean: %s', (latex, lean) => expect(inFull(parseExpr(convert(latex)))).toBe(inFull(parseExpr(lean))))

test.each(['\\frac{\\left(x + 1\\right)}{2}', 'x^{\\left(n + 1\\right)}', '\\sqrt{\\left(x + 1\\right)}'])(
  'typed brackets are still drawn afterwards: %s',
  (latex) => expect(toLatex(parseExpr(convert(latex)))).toBe(latex),
)

test.each(['n % f x * (y)', '-f x * (y)', '(a ∘ f x) * (y)', 'a ∘ f x * (y)'])("a bracket after a product with a function doesn't become its argument: %s", (lean) =>
  expect(convert(toLatex(parseExpr(lean)))).toBe(lean),
)

function checkTyped(lean: string) {
  const latex = toLatex(parseExpr(toLean(withoutParens(parseExpr(lean)))))
  // The brackets around a fraction aren't needed to see what it holds.
  const typed = latex.replace(/\\left\((\\frac\{\w\}\{\w\})\\right\)/, '$1')
  expect(inFull(parseExpr(convert(typed)))).toBe(inFull(parseExpr(lean)))
}
const TYPED = 'converts back to the same as typed, without the brackets it could do without: %s'
test.each(['n % (a / b)', 'f (#s)', '(a ∘ f b) ^ 2'])(TYPED, checkTyped)
// These fail until the rest of step 3's fixes. When one passes, vitest says so: move it to the test above.
test.fails.each(['(n !) ^ 2', '(sᶜ) ^ 2', 'f (n !) x', '|(|a| / b)|'])(TYPED, checkTyped)
