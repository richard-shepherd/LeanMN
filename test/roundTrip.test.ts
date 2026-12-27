/**
 * Lean → MN → Lean, for every kind of expression inside every other and for random ones. This checks that our converters
 * agree with each other; `npm run test:syntax` checks that Lean agrees with them.
 */
import { expect, test } from 'vitest'
import { fromLatex } from '../src/core/fromLatex.ts'
import { tokenize } from '../src/core/lexer.ts'
import { UnsupportedError, parseExpr } from '../src/core/parser.ts'
import { tryParse } from '../src/core/scanner.ts'
import { toLatex, toLatexLines } from '../src/core/toLatex.ts'
import { toLean } from '../src/core/toLean.ts'
import type { Expr } from '../src/core/tree.ts'
import { NAMES, inFull, pairs, randomExpr, randomFrom } from './randomMath.ts'

const convert = (latex: string) => fromLatex(latex, undefined, NAMES)
const count = (text: string, part: string) => text.split(part).length - 1
/** The brackets for grouping, so not those of dμ(t), where `t` is only ever an integral's variable. */
const countBrackets = (latex: string) => count(latex, '\\left(') - count(latex, '\\left(t\\right)')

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

test('Lean drawn as MN converts back to the same Lean, with every bracket it had', { timeout: 20_000 }, () => {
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
    checked++
    const result = convert(latex)
    const isSame = onlyAddsBrackets(result, source) && inFull(withoutParens(parseExpr(result))) === inFull(withoutParens(read))
    // Every bracket that's drawn is one that someone could have typed.
    if (!isSame || count(result, '(') < countBrackets(latex)) wrong.push(`${source}  →  ${latex}  →  ${result}`)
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

test.each(['(n % f x) * (y)', '-f x * (y)', '(a ∘ f x) * (y)', 'a ∘ f x * (y)'])("a bracket after a product with a function doesn't become its argument: %s", (lean) =>
  expect(convert(toLatex(parseExpr(lean)))).toBe(lean),
)

function checkTyped(lean: string) {
  const latex = toLatex(parseExpr(toLean(withoutParens(parseExpr(lean)))))
  // The brackets around a fraction aren't needed to see what it holds.
  const typed = latex.replace(/\\left\((\\frac\{\w\}\{\w\})\\right\)/, '$1')
  expect(inFull(parseExpr(convert(typed)))).toBe(inFull(parseExpr(lean)))
}
const TYPED = 'converts back to the same as typed, without the brackets it could do without: %s'
test.each(['n % (a / b)', 'f (#s)', '(a ∘ f b) ^ 2', '(n !) ^ 2', '(sᶜ) ^ 2', 'f (n !) x', '|(|a| / b)|'])(TYPED, checkTyped)

/** The brackets Lean needs for the token that comes next are added when typed, and not drawn. */
const NEXT = [
  ['n!-1', '(n !) - 1'],
  ['2-n!-1', '2 - (n !) - 1'],
  ['x^{n!}-1', 'x ^ (n !) - 1'],
  ['\\frac{a}{n!}-1', 'a / (n !) - 1'],
  ['n!!', '(n !)!'],
  ['n!^{\\complement}', '(n !)ᶜ'],
  ['\\left|n!\\right|', '|(n !)|'],
  ['\\left\\Vert a+n!\\right\\Vert', '‖a + (n !)‖'],
  ['n!^2', '(n !) ^ 2'],
  ['f\\,n!\\,x', 'f (n !) x'],
  ['\\left|\\left|x\\right|-1\\right|', '|(|x| - 1)|'],
  ['||x|-1|', '|(|x| - 1)|'],
  ['\\left|1-\\left|x\\right|\\right|', '|1 - (|x|)|'],
  ['\\left|\\left|\\left|x\\right|\\right|\\right|', '|(|(|x|)|)|'],
  ['\\left|\\frac{1}{\\left|x\\right|}\\right|', '|1 / (|x|)|'],
  // The dx shows where an integral ends, but in Lean it would take in the `+ 1`.
  ['\\int x\\,\\differentialD x+1', '(∫ x, x) + 1'],
  ['a+c\\int x\\,\\differentialD x-1', 'a + c * (∫ x, x) - 1'],
  ['\\int_{s}\\int y\\,\\differentialD y\\,\\differentialD x+1', '(∫ x in s, ∫ y, y) + 1'],
  ['\\int\\int f\\,x\\,y\\,\\differentialD y\\,\\differentialD c\\left(x\\right)', '∫ x, (∫ y, f x y) ∂c'],
  ['f\\,\\left(\\int x\\,\\differentialD x\\right)+1', 'f (∫ x, x) + 1'],
  // These need none.
  ['\\int f\\,x\\,\\differentialD c\\left(x\\right)+1', '∫ x, f x ∂c + 1'],
  ['1+\\int_{0}^{1} x\\,\\differentialD x', '1 + ∫ x in 0..1, x'],
  ['n!+1', 'n ! + 1'],
  ['\\left(n+1\\right)!-1', '(n + 1)! - 1'],
  ['f\\,n!', 'f n !'],
  ['\\emptyset^{\\complement}', '∅ᶜ'],
  ['n!^{-1}', '(n !)⁻¹'],
  ['\\left\\Vert\\left\\Vert v\\right\\Vert-1\\right\\Vert', '‖‖v‖ - 1‖'],
] as const
test.each(NEXT)('%s is saved as %s, and drawn without brackets that were not typed', (latex, lean) => {
  expect(convert(latex)).toBe(lean)
  const drawn = toLatex(parseExpr(lean))
  expect(count(drawn, '\\left(')).toBe(count(latex, '\\left('))
  expect(convert(drawn)).toBe(lean)
})

test.each([
  ['\\left(n!\\right) - 1', '((n !)) - 1'],
  ['\\left(n!\\right)!', '((n !))!'],
  ['\\left(n!\\right)^{2}', '((n !)) ^ 2'],
  ['f\\,\\left(n!\\right)\\,x', 'f ((n !)) x'],
  ['\\left|\\left(n!\\right)\\right|', '|((n !))|'],
  ['\\left|\\left(\\left|x\\right| - 1\\right)\\right|', '|((|x| - 1))|'],
  ['\\left|1 - \\left(\\left|x\\right|\\right)\\right|', '|1 - ((|x|))|'],
  ['\\left(n!\\right) + 1', '(n !) + 1'],
  ['\\left(\\int x\\,\\differentialD x\\right) + 1', '((∫ x, x)) + 1'],
  ['\\left(\\int x\\,\\differentialD x\\right) c', '(∫ x, x) * c'],
  ['\\left(\\int f\\,x\\,\\differentialD μ\\left(x\\right)\\right) - 1', '(∫ x, f x ∂μ) - 1'],
  // Not brackets for grouping, so there's nothing to double.
  ['\\left|\\left(\\left|x\\right|, y\\right)\\right|', '|(|x|, y)|'],
])('typed brackets are saved as a second pair where one is hidden, and drawn: %s', (latex, lean) => {
  expect(convert(latex)).toBe(lean)
  expect(toLatex(parseExpr(lean))).toBe(latex)
})

test('a power of a complement is always drawn with brackets, as it would have two exponents', () => {
  expect(convert('s^{\\complement}^{2}')).toBe('(sᶜ) ^ 2')
  expect(toLatex(parseExpr('sᶜ ^ 2'))).toBe('\\left(s^{\\complement}\\right)^{2}')
})

test('an inverse never looks like a power of −1, nor like the inverse of the whole of `f x`', () => {
  const draw = (lean: string) => toLatex(parseExpr(lean)).replace(/\\,| /g, '')
  expect(draw('x⁻¹')).toBe('x^{-1}')
  expect(draw('x ^ (-1)')).toBe('x^{\\left(-1\\right)}')
  expect(draw('f x⁻¹')).toBe('f\\left(x^{-1}\\right)')
  expect(draw('(f x)⁻¹')).toBe('\\left(fx\\right)^{-1}')
  for (const lean of ['x⁻¹', 'x ^ (-1)', 'x ^ ((-1))', '(f x)⁻¹', '(x⁻¹) ^ 2', '(x⁻¹)⁻¹', 'x * x⁻¹', '2⁻¹ * x']) expect(convert(toLatex(parseExpr(lean)))).toBe(lean)
})

test('a function that Lean needs no brackets for gets them, as `f = x ↦ x` would be read as (f = x) ↦ x', () => {
  expect(toLatex(parseExpr('f = fun x ↦ x'))).toBe('f = \\left(x \\mapsto x\\right)')
  // They aren't in the Lean, so can't be split between lines that are typed separately.
  for (const source of ['f = fun x ↦\n  x', 'f = (fun x\n  ↦ x)']) expect(toLatexLines(parseExpr(source), source)).toBeNull()
  // A product with one mustn't look like f applied to it.
  for (const lean of ['f * (fun x ↦ x)', 'f * fun x ↦ x']) expect(toLatex(parseExpr(lean))).toBe('f \\cdot \\left(x \\mapsto x\\right)')
  const source = 'f = (fun x ↦\n  x)'
  expect(toLatexLines(parseExpr(source), source)).toHaveLength(2)
})

test('brackets that depend on another line are drawn, as each line is typed by itself', () => {
  const source = '(n !)\n  - 1'
  expect(toLatexLines(parseExpr(source), source)![0]).toBe('\\left(n!\\right)')
  // Not if the token they're for is on the same line.
  for (const line of ['(n !) -', '(∫ x, f x) +']) {
    const [first] = toLatexLines(parseExpr(`${line}\n  1`), `${line}\n  1`)!
    expect(first).not.toContain('\\left(')
    expect(convert(first!)).toBe(line)
  }
})

test.each(['n ! ^ 2', '|x - |y| |'])('Lean already in a file is still drawn, whatever brackets we would add: %s', (lean) =>
  expect(tryParse(tokenize(lean))).toBeTypeOf('object'),
)

/** MathLive gives letters back as commands once the math is edited. */
const AS_COMMANDS: Record<string, string> = { ϕ: '\\phi', φ: '\\varphi', ϵ: '\\epsilon', ε: '\\varepsilon', ϑ: '\\vartheta', α: '\\alpha', ℓ: '\\ell', ϱ: '\\varrho' }
test.each(['ϕ + φ = ϵ + ε', 'ϕ₁ = ϑ', 'hα + 1 = ϕᵢ', 'hαb = ℓ + ϱ', "ϕ' = α"])('names keep their letters when MathLive writes them as commands: %s', (lean) => {
  const latex = toLatex(parseExpr(lean)).replace(/([ϕφϵεϑαℓϱ])([a-z])?/g, (_, letter: string, next?: string) => AS_COMMANDS[letter] + (next ? ` ${next}` : ''))
  expect(convert(latex)).toBe(lean)
})
test('letters typed next to ϕ are letters of their own', () => {
  const names = new Map([['ϕ', 'value'], ['x', 'value']]) as typeof NAMES
  expect(fromLatex('\\mathit{\\phi x}+1', undefined, names)).toBe('ϕ * x + 1')
  expect(fromLatex('\\mathit{\\phi1}', undefined, names)).toBe('ϕ1')
  expect(convert('\\phi')).toBe('φ')
})

test.each(['xᵢ + 1 = aⱼ', 'é1 = é', 'ϕ + φ = ϵ + ε', 'ϑ + θ = ϱ + ρ', 'x₁ₙ = 𝕜', 'f xᵢ * yᵢ = ℓ'])('names keep their letters: %s', (lean) => {
  expect(tryParse(tokenize(lean))).toBeTypeOf('object')
  expect(convert(toLatex(parseExpr(lean)))).toBe(lean)
})
