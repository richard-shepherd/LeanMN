import { describe, expect, test } from 'vitest'
import { UnsupportedError, parseExpr } from '../src/core/parser.ts'
import { toLean } from '../src/core/toLean.ts'
import { toLatex, toLatexLines } from '../src/core/toLatex.ts'
import type { Binder, Expr } from '../src/core/tree.ts'

function binderShape(b: Binder): string {
  const text = [b.names.map(shape).join(' '), b.type && `: ${shape(b.type)}`, b.predicate && `${b.predicate.op} ${shape(b.predicate.bound)}`]
  return `{${text.filter(Boolean).join(' ')}}`
}

/** Shows the grouping of a tree, e.g. `[a + [b * c]]`. Source brackets stay as `(…)`. */
function shape(e: Expr): string {
  switch (e.kind) {
    case 'num':
    case 'name':
      return e.text
    case 'hole':
      return '_'
    case 'gap':
      return '·'
    case 'paren':
      return `(${shape(e.body)})`
    case 'neg':
      return `[-${shape(e.arg)}]`
    case 'app':
      return `[${[e.fn, ...e.args].map(shape).join(' ')}]`
    case 'not':
      return `[¬${shape(e.arg)}]`
    case 'sqrt':
      return `[√${shape(e.arg)}]`
    case 'abs':
      return `${e.delimiter}${shape(e.body)}${e.delimiter}`
    case 'tuple':
      return `(${e.items.map(shape).join(', ')})`
    case 'typed':
      return `(${shape(e.body)} : ${shape(e.type)})`
    case 'mark':
      return `${shape(e.arg)}${e.op}`
    case 'factorial':
      return `${shape(e.arg)}!`
    case 'card':
      return `#${shape(e.arg)}`
    case 'anonymous':
      return `⟨${e.items.map(shape).join(', ')}⟩`
    case 'field':
      return `${shape(e.obj)}.${e.name}`
    case 'set':
      return `{${e.items.map(shape).join(', ')}}`
    case 'setOf':
      return `{${binderShape(e.binder)} | ${shape(e.body)}}`
    case 'bigOp':
      return `[${e.op}${e.binders.map(binderShape).join('')}, ${shape(e.body)}]`
    case 'quantifier':
      return `[${e.op}${e.binders.map(binderShape).join('')}, ${shape(e.body)}]`
    case 'fun':
      return `[${e.binders.map(binderShape).join('')} ${e.arrow} ${shape(e.body)}]`
    case 'coe':
      return `[${e.op}${shape(e.arg)}]`
    case 'integral':
      return `[${e.op}${binderShape(e.binder)}${e.limits ? ` in ${shape(e.limits.from)}..${shape(e.limits.to)}` : e.set ? ` in ${shape(e.set)}` : ''}, ${shape(e.body)}${e.measure ? ` ∂${shape(e.measure)}` : ''}]`
    case 'round':
      return `${e.op}${shape(e.body)}${e.op}${e.isNatural ? '₊' : ''}`
    default:
      return `[${shape(e.left)} ${e.op} ${shape(e.right)}]`
  }
}

describe('grouping follows Lean', () => {
  test.each([
    ['a - b - c', '[[a - b] - c]'],
    ['f x⁻¹ * y⁻¹ ^ 2', '[[f x⁻¹] * [y⁻¹ ^ 2]]'],
    ['√x⁻¹ = -x⁻¹', '[[√x⁻¹] = [-x⁻¹]]'],
    ['f = fun x y ↦ x + y = z', '[f = [{x y} ↦ [[x + y] = z]]]'],
    ['g fun (x : ℝ) n => x', '[g [{x : ℝ}{n} => x]]'],
    ['A ⊈ B ∧ p', '[[A ⊈ B] ∧ p]'],
    ['a * b / c * d', '[[[a * b] / c] * d]'],
    ['a + b * c ^ d', '[a + [b * [c ^ d]]]'],
    ['a ^ b ^ c', '[a ^ [b ^ c]]'],
    ['-z ^ 3', '[-[z ^ 3]]'],
    ['-1/3 * x', '[[[-1] / 3] * x]'],
    ['2 * -1 + x', '[[2 * [-1]] + x]'],
    ['x ^ -1 * y', '[[x ^ [-1]] * y]'],
    ['f x ^ 2', '[[f x] ^ 2]'],
    ['f (x + 1) y * z', '[[f ([x + 1]) y] * z]'],
    ['_ <= a + b', '[_ <= [a + b]]'],
    ['_= a', '[_ = a]'],
    ['a = b ∧ c ≠ d', '[[a = b] ∧ [c ≠ d]]'],
    ['p ∨ q ∧ r ∧ s ∨ t', '[p ∨ [[q ∧ [r ∧ s]] ∨ t]]'],
    ['¬a ≤ b → b ≤ a', '[[¬[a ≤ b]] → [b ≤ a]]'],
    ['¬a = b ∧ c', '[[¬[a = b]] ∧ c]'],
    ['¬¬p', '[¬[¬p]]'],
    ['p → q → r', '[p → [q → r]]'],
    ['p ∧ q ↔ q ∧ p', '[[p ∧ q] ↔ [q ∧ p]]'],
    ['p ∨ q → r', '[[p ∨ q] → r]'],
    ['a <-> b', '[a <-> b]'],
    ['a ∣ b * c', '[a ∣ [b * c]]'],
    ['x ∈ s ∧ s ⊆ t', '[[x ∈ s] ∧ [s ⊆ t]]'],
    ['∀ a b : α, a ≤ b ∨ b ≤ a', '[∀{a b : α}, [[a ≤ b] ∨ [b ≤ a]]]'],
    ['∀ ε > 0, ∃ δ > 0, δ < ε', '[∀{ε > 0}, [∃{δ > 0}, [δ < ε]]]'],
    ['∀ (x : ℝ) (n : ℕ), x ^ n ≥ 0', '[∀{x : ℝ}{n : ℕ}, [[x ^ n] ≥ 0]]'],
    ['∃! x, f x = 0', '[∃!{x}, [[f x] = 0]]'],
    ['p ∧ ∀ x, q x ∧ r', '[p ∧ [∀{x}, [[q x] ∧ r]]]'],
    ['¬∀ x, p x', '[¬[∀{x}, [p x]]]'],
    ['∀ f : ℕ → ℕ, f 0 = 0', '[∀{f : [ℕ → ℕ]}, [[f 0] = 0]]'],
    ['|x - |y| | ≤ ‖v‖ ^ 2', '[|[x - |y|]| ≤ [‖v‖ ^ 2]]'],
    ['√x ^ 2 = √(x + 1) * √(f y)', '[[[√x] ^ 2] = [[√([x + 1])] * [√([f y])]]]'],
    ['f ∘ g ∘ h = k', '[[f ∘ [g ∘ h]] = k]'],
    ['s ∩ t ∪ u \\ v ⊆ ∅', '[[[s ∩ t] ∪ [u \\ v]] ⊆ ∅]'],
    ['x < ∞ ∧ a = ⊤', '[[x < ∞] ∧ [a = ⊤]]'],
    ['(a, b + 1) = p', '[(a, [b + 1]) = p]'],
    ['((n : ℤ) : ℝ) ≤ x', '[((n : ℤ) : ℝ) ≤ x]'],
    ['(x : ℝ≥0) ≤ ∞', '[(x : ℝ≥0) ≤ ∞]'],
    ['(S.comap f).map f = S', '[[([S.comap f]).map f] = S]'],
    ['{a, b} ⊆ {x : ℤ | Odd x}', '[{a, b} ⊆ {{x : ℤ} | [Odd x]}]'],
    ['{n | n ∣ 6} = {x ∈ s | |x| < 1}', '[{{n} | [n ∣ 6]} = {{x ∈ s} | [|x| < 1]}]'],
    ['∑ i ∈ range n, f i + 1 = 2 * ∑ i, f i * 2', '[[[∑{i ∈ [range n]}, [f i]] + 1] = [2 * [∑{i}, [[f i] * 2]]]]'],
    ["∑' n : ℕ, f n + 1 = 2 * ∏' n, f n * 2", "[[[∑'{n : ℕ}, [f n]] + 1] = [2 * [∏'{n}, [[f n] * 2]]]]"],
    ['∏ (i : ι) (j : κ), f i j = 1', '[[∏{i : ι}{j : κ}, [f i j]] = 1]'],
    ['a + 1 ≡ b [ZMOD n + 1] ∧ p', '[[[a + 1] ≡ b] ∧ p]'],
    ['n % 2 = 1', '[[n % 2] = 1]'],
    ['sᶜ ∪ (t ∩ u)ᶜ = ⋃ i, f i ∪ g', '[[sᶜ ∪ ([t ∩ u])ᶜ] = [⋃{i}, [[f i] ∪ g]]]'],
    ['a ⊔ b ⊓ c = a', '[[a ⊔ [b ⊓ c]] = a]'],
    ['(n + 1)! = (n + 1) * n !', '[([n + 1])! = [([n + 1]) * n!]]'],
    ['a * b • v + w', '[[a * [b • v]] + w]'],
    ['a • b • v * w', '[[a • [b • v]] * w]'],
    ["f ∘ g '' s ∪ t", "[[[f ∘ g] '' s] ∪ t]"],
    ["f ⁻¹' g ⁻¹' s", "[f ⁻¹' [g ⁻¹' s]]"],
    ['f ↑n⁻¹ ^ 2', '[[f [↑n⁻¹]] ^ 2]'],
    ['⇑f x = ⌊x / 2⌋₊', '[[[⇑f] x] = ⌊[x / 2]⌊₊]'],
    ['∠ a b c = 2', '[[∠ a b c] = 2]'],
    ['f n ! ≤ #s + 1', '[[f n!] ≤ [#s + 1]]'],
    ['(f ∘ g) x = ⟨a, b⟩', '[[([f ∘ g]) x] = ⟨a, b⟩]'],
  ])('%s', (text, expected) => expect(shape(parseExpr(text))).toBe(expected))
})

test.each(['', 'a +', '(a', 'a)', '4n', '4 n', 'a ∧', 'a →', '∀ x', '||x| - 1|', '∀, p', '∀ x y > 0, p', 'a = ¬b', 'f |x|', '|x', 'ℓ ^ ∞ (ℕ, ℝ)', '⊥ _ C', '(a, b', '(a : ℝ', '⌊x', '⌊x⌉', '↑', '∅ x', 'fun x', 'x -- c\n + 1', 'a != b'])(
  'unsupported: %j',
  (text) => expect(() => parseExpr(text)).toThrow(),
)

describe('partial: an operator at the start or end may lack a side, for comments', () => {
  const partial = (text: string) => parseExpr(text, { partial: true })
  test.each([
    ['≤ 1', '[· ≤ 1]'],
    ['+ 1', '[· + 1]'],
    ['* 2 + 1', '[[· * 2] + 1]'],
    ['- 1', '[-1]'],
    ['n ^ 2 +', '[[n ^ 2] + ·]'],
    ['n ≤', '[n ≤ ·]'],
    ['a -', '[a - ·]'],
    ['∧ p', '[· ∧ p]'],
    ['≤', '[· ≤ ·]'],
    ['a + b', '[a + b]'],
  ])('%s', (text, expected) => expect(shape(partial(text))).toBe(expected))

  test.each(['', 'a + + b', '(≤ 1)', '(a +)', 'a ≤ ∧ b', '4n'])('still unsupported: %j', (text) => {
    expect(() => partial(text)).toThrow()
  })

  test.each([
    ['≤ 1', '\\le 1', '≤ 1'],
    ['≠ 2', '\\ne 2', '≠ 2'],
    ['+ 1', '+ \\: 1', '+ 1'],
    ['n ^ 2 +', 'n^{2} +', 'n ^ 2 +'],
    ['n ^ 2 ≤ 1 <', 'n^{2} \\le 1 <', 'n ^ 2 ≤ 1 <'],
  ])('%s is drawn as %s', (text, latex, lean) => {
    expect(toLatex(partial(text))).toBe(latex)
    expect(toLean(partial(text))).toBe(lean)
  })

  test('nodes still know their positions', () => {
    const e = partial(' ≤ 1')
    if (e.kind !== 'relation') throw new Error('expected a relation')
    expect([e.left.start, e.left.end, e.right.start]).toEqual([1, 1, 3])
  })
})

test('nodes know their source positions', () => {
  const text = 'a  * (b+ 1)'
  const e = parseExpr(text)
  if (e.kind !== 'binary') throw new Error('expected a product')
  expect([e, e.left, e.right].map((n) => text.slice(n.start, n.end))).toEqual([text, 'a', '(b+ 1)'])
})

test('toLean keeps the grouping of ∧ and ∨', () => {
  expect(toLean(parseExpr('(p ∨ q)∧r ∨ s'))).toBe('(p ∨ q) ∧ r ∨ s')
})

test('toLean uses Mathlib spacing and keeps brackets', () => {
  expect(toLean(parseExpr('(a*d)*f- 2*(0)+-x^2'))).toBe('(a * d) * f - 2 * (0) + -x ^ 2')
  expect(toLean(parseExpr('- -x'))).toBe('- -x')
})

test('toLean adds the brackets that a tree without any needs', () => {
  const at = { start: 0, end: 0 }
  const name = (text: string): Expr => ({ kind: 'name', text, ...at })
  const sum: Expr = { kind: 'binary', op: '+', left: name('a'), right: name('b'), ...at }
  const bin = (op: '-' | '/' | '^' | '*', left: Expr, right: Expr): Expr => ({ kind: 'binary', op, left, right, ...at })
  expect(toLean(bin('/', sum, sum))).toBe('(a + b) / (a + b)')
  expect(toLean(bin('^', name('x'), sum))).toBe('x ^ (a + b)')
  expect(toLean(bin('-', name('x'), sum))).toBe('x - (a + b)')
  expect(toLean(bin('^', { kind: 'neg', arg: name('x'), ...at }, name('n')))).toBe('(-x) ^ n')
  expect(toLean({ kind: 'app', fn: name('f'), args: [sum], ...at })).toBe('f (a + b)')
})

test.each([
  '¬a ≤ b → b ≤ a',
  '(∀ x, p x) ∧ q',
  '(¬∀ x, p x) ∨ q',
  'p ∧ (∀ x, q x) ∧ r',
  '∀ (x : ℝ) (n : ℕ), x ^ n ≥ 0',
  '∃ x ∈ s, ∀ y ∉ s, x ≠ y',
  '(p → q) → r',
  '¬(a ∧ b)',
  '|x - (|y|)| ≤ ‖v‖ ^ 2',
  '√(x + 1) = (a, b)',
  '((n : ℤ) : ℝ) ≤ x',
  '(∑ i, f i) * 2 = ∑ i, f i + 1',
  'a ≡ b [ZMOD n] ∧ c ≡ d [MOD 2]',
  '(⋃ i, f i) ∩ s = ⋂ i ∈ t, g i',
  '(n + 1)! = (n + 1) * n !',
  '#{x ∈ s | p x} = (f + g) x',
  '{x : ℤ | ∃ k, x = 2 * k} = {(a, b)}',
])('toLean gives back %s', (text) => expect(toLean(parseExpr(text))).toBe(text))

// Lean reads these as `(√f) x`, and as `n` applied to `!(-1)`. Drawing them as they look would hide that.
test.each(['√f x', 'a * √f x + 1', 'n ! - 1', '(n + 1) ! - 1', 'n !ᶜ', 'f n ! - 1'])("not what Lean reads, so stays as text: %s", (text) => expect(() => parseExpr(text)).toThrow())
test.each(['√(f x)', '√x', '√|x|', 'f x * √y', '(n !) - 1', '(n + 1)! - 1', 'n ! + 1', '(n !)ᶜ', '-n !'])('what Lean reads, so is drawn: %s', (text) => expect(toLean(parseExpr(text))).toBe(text))

// Typing `1e5` in MN is 1·e5, so editing the line would change these.
test.each(['1e5 + x', '1.5e-3 = x', '2E3', '1_000 + x', '0xFF_FF + x', 'f 1_000', '0b12'])('a number that MN has no way to write stays as text: %s', (text) => expect(() => parseExpr(text)).toThrow())

test.each(['0x1F + x', 'f 0x1f', '2 ^ 0b101', '0o17 * a', '0XfF'])('a number in another base is drawn: %s', (text) => expect(toLean(parseExpr(text))).toBe(text))

test('toLean brackets a ∀ that something follows', () => {
  const at = { start: 0, end: 0 }
  const p: Expr = { kind: 'name', text: 'p', ...at }
  const all: Expr = { kind: 'quantifier', op: '∀', binders: [{ names: [p], bracketed: false, ...at }], body: p, ...at }
  const and = (left: Expr, right: Expr): Expr => ({ kind: 'logic', op: '∧', left, right, ...at })
  expect(toLean(and(p, all))).toBe('p ∧ ∀ p, p')
  expect(toLean(and(all, p))).toBe('(∀ p, p) ∧ p')
  expect(toLean({ kind: 'logic', op: '∨', left: and(p, all), right: p, ...at })).toBe('(p ∧ ∀ p, p) ∨ p')
  // `¬` takes in `= c`, but not `∧ c`.
  const eq = (left: Expr, right: Expr): Expr => ({ kind: 'relation', op: '=', left, right, ...at })
  const notP: Expr = { kind: 'not', arg: p, ...at }
  expect(toLean(eq(eq(p, notP), p))).toBe('(p = ¬p) = p')
  expect(toLean(and(eq(p, notP), p))).toBe('p = ¬p ∧ p')
})

describe('toLatex', () => {
  test.each([
    ['¬a ≤ b → b ≤ a', '\\neg a \\le b \\implies b \\le a'],
    ['p ↔ q', 'p \\iff q'],
    ['|x| + ‖v‖', '\\left|x\\right| + \\left\\Vert v\\right\\Vert'],
    ['√(x + 1) ^ 2', '\\sqrt{x + 1}^{2}'],
    ['f ∘ g = h', 'f \\circ g = h'],
    ['s ∩ t ∪ u \\ v ⊆ ∅', 's \\cap t \\cup u \\setminus v \\subseteq \\emptyset'],
    ['(a, b) = ((n : ℤ) : ℝ)', '\\left(a, b\\right) = \\left(\\left(n : ℤ\\right) : ℝ\\right)'],
    ['x < ∞', 'x < \\infty'],
    ['(S.comap f).map f', '\\left(\\mathrm{S.comap}\\,f\\right).\\mathrm{map}\\,f'],
    ['{a, b} ⊆ {x : ℤ | Odd x}', '\\left\\{a, b\\right\\} \\subseteq \\left\\{x : ℤ \\mid \\mathrm{Odd}\\,x\\right\\}'],
    ['∑ i ∈ s, f i + 1', '\\sum_{i \\in s} f\\,i + 1'],
    // What looks like 1/f(x) is given brackets.
    ['f x⁻¹ !', 'f\\,\\left(x^{-1}!\\right)'],
    ["∑' n : ℕ, f n", "\\sum'_{n : ℕ} f\\,n"],
    ['x ^ 2 ≡ 1 [ZMOD 3]', 'x^{2} \\equiv 1 \\pmod{3}'],
    ['n % 2 = 1', 'n \\bmod 2 = 1'],
    ['sᶜ ⊆ (t ∪ u)ᶜ', 's^{\\complement} \\subseteq \\left(t \\cup u\\right)^{\\complement}'],
    ['aᶜᶜ = a', 'a^{\\complement\\complement} = a'],
    ['(n + 1)! = n ! * #s', '\\left(n + 1\\right)! = n! \\cdot \\#s'],
    ['(f ∘ g) x = ⟨a, b⟩', '\\left(f \\circ g\\right)\\,x = \\left\\langle a, b\\right\\rangle'],
    ['⋃ i, f i = a ⊔ b ⊓ c', '\\bigcup_{i} f\\,i = a \\sqcup b \\sqcap c'],
    ['2 * ∏ i, (f i + 1)', '2 \\prod_{i} \\left(f\\,i + 1\\right)'],
    ['(x : ℝ≥0) = (y : ℝ≥0∞)', '\\left(x : ℝ_{\\ge 0}\\right) = \\left(y : ℝ_{\\ge 0}^{\\infty}\\right)'],
    ['x ∈ s ∧ a ∣ b', 'x \\in s \\land a \\mid b'],
    ['∀ a b : α, a ≤ b', '\\forall a\\,b : α,\\; a \\le b'],
    ['∀ ε > 0, ∃! δ, δ < ε', '\\forall ε > 0,\\; \\exists! δ,\\; δ < ε'],
    ['∀ (f : ℕ → ℕ) (n : ℕ), f n ≥ 0', '\\forall \\left(f : ℕ \\to ℕ\\right)\\,\\left(n : ℕ\\right),\\; f\\,n \\ge 0'],
    ['n ^ 2 + 4 = 4 * n', 'n^{2} + 4 = 4 n'],
    ['3 * a * b', '3 a b'],
    ['x * (y + 1)', 'x \\left(y + 1\\right)'],
    ['4 * 3 ^ 2', '4 \\cdot 3^{2}'],
    ['x * 3', 'x \\cdot 3'],
    ['t * t', 't \\cdot t'],
    ['3 * n ^ 2 * n ^ 3 * m', '3 n^{2} \\cdot n^{3} m'],
    ['2 * -1', '2 \\cdot \\left(-1\\right)'],
    ['a <= b', 'a \\le b'],
    ['a ≠ 0', 'a \\ne 0'],
    ['h * x', 'h x'],
    ['a = 0 ∧ (b = 0 ∨ p)', 'a = 0 \\land \\left(b = 0 \\lor p\\right)'],
    ['hx * y', '\\mathrm{hx} \\cdot y'],
    ["x₁₂' + 1", "x_{12}' + 1"],
    ['f x * y', 'f\\,x \\cdot y'],
    ['f x ^ 2', '\\left(f\\,x\\right)^{2}'],
    // `n mod 2k` would be read as `n % (2 * k)`.
    ['n % 2 * k', '\\left(n \\bmod 2\\right) k'],
    ['(n % 2) * k', '\\left(n \\bmod 2\\right) k'],
    ['a * n % 2 * k * m', '\\left(a n \\bmod 2\\right) k m'],
    ['n % 2 * 3', '\\left(n \\bmod 2\\right) \\cdot 3'],
    ['k * n % 2', 'k n \\bmod 2'],
    ['n % 2 / k', '\\frac{n \\bmod 2}{k}'],
    ['n % (2 * k)', 'n \\bmod \\left(2 k\\right)'],
    // Brackets the layout replaces are dropped; optional ones are still shown.
    ['(3 * w + 1) / 3', '\\frac{3 w + 1}{3}'],
    ['(x * y) / x', '\\frac{\\left(x y\\right)}{x}'],
    ['a / (b * c)', '\\frac{a}{b c}'],
    ['x ^ (k + 1)', 'x^{k + 1}'],
    ['x ^ (2)', 'x^{\\left(2\\right)}'],
    ['(a / b) ^ 2', '\\left(\\frac{a}{b}\\right)^{2}'],
  ])('%s', (text, expected) => expect(toLatex(parseExpr(text))).toBe(expected))
})

describe('integrals', () => {
  test.each([
    ['∫ x in a..b, f x + 1 = c', '\\int_{a}^{b} f\\,x + 1\\,\\differentialD x = c'],
    ['∫ x in s, f x', '\\int_{s} f\\,x\\,\\differentialD x'],
    ['∫ x : ℝ, f x', '\\int_{x : ℝ} f\\,x\\,\\differentialD x'],
    ['∫ (x : ℝ) in 0..1, f x', '\\int_{0}^{1} f\\,x\\,\\differentialD \\left(x : ℝ\\right)'],
    ['∫⁻ x in s, f x ∂μ', '\\int_{s}^{\\lminus} f\\,x\\,\\differentialD μ\\left(x\\right)'],
    ['∫ x, f x ∂μ.restrict s', '\\int f\\,x\\,\\differentialD \\left(\\mathrm{μ.restrict}\\,s\\right)\\left(x\\right)'],
    ['∫ _, c', '\\int c\\,\\differentialD \\_'],
    ['(∫ x, f x) + 1', '\\int f\\,x\\,\\differentialD x + 1'],
    ['(∫ x, f x) * c', '\\left(\\int f\\,x\\,\\differentialD x\\right) c'],
  ])('%s', (lean, latex) => expect(toLatex(parseExpr(lean))).toBe(latex))

  // Two variables, kinds that aren't supported, and a set that would look like the variable's type.
  test.each(['∫ x y, f x', '∫ x ∈ s, f x', '∫⁻ x in a..b, f x', '∮ x in s, f x', '⨍ x, f x', '∫ˢ x in a..b, f x', '∫ x, f x ∂[B; g]', '∫ s in (s : Set ℝ), f s'])(
    'stays as text: %s',
    (lean) => expect(() => parseExpr(lean)).toThrow(UnsupportedError),
  )

  test('has to be on one line, but not what comes after it', () => {
    for (const source of ['∫ x in a..b,\n  f x = 1', '∫ x, f x\n  + 1 = 2']) expect(toLatexLines(parseExpr(source), source)).toBeNull()
    const source = '(∫ x, f x)\n  + 1'
    expect(toLatexLines(parseExpr(source), source)).toEqual(['\\left(\\int f\\,x\\,\\differentialD x\\right)', '+ \\: 1'])
  })
})

describe('toLatexLines keeps line breaks', () => {
  const lines = (text: string) => toLatexLines(parseExpr(text), text)
  test.each<[string, string[] | null]>([
    ['a + b', ['a + b']],
    ['a =\n  b', ['a =', 'b']],
    ['∀ x,\n  x = x', ['\\forall x,\\;', 'x = x']],
    ['p ↔\n  ¬q', ['p \\iff', '\\neg q']],
    ['a\n  - b', ['a', '- \\: b']],
    ['a +\n  -b', ['a +', '-b']],
    ['(\n  a +\n  b\n)', ['(', 'a +', 'b', ')']],
    ['c\n*\n(a)', ['c', '\\cdot \\:', '\\left(a\\right)']],
    ['2 * a *\n b', ['2 a \\cdot', 'b']],
    ['f x\n  y', ['f\\,x\\,', 'y']],
    ['a +\r\n  b', ['a +', 'b']],
    ['a +\n\n b', ['a +', '', 'b']],
    ['(a +\n b) / 2', null],
    // The brackets it's drawn with would be on different lines, and each line is typed by itself.
    ['n %\n 2 * k', null],
    ['n % 2 *\n k', ['\\left(n \\bmod 2\\right) \\cdot', 'k']],
    ['x ^ (a +\n b)', null],
    ['a /\n b', null],
  ])('%j', (text, expected) => expect(lines(text)).toEqual(expected))
})
