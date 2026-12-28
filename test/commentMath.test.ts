import { describe, expect, test } from 'vitest'
import { commentAt, findCommentMath } from '../src/core/commentMath.ts'
import { fromLatex } from '../src/core/fromLatex.ts'
import { namesInComment, type NameKind } from '../src/core/scope.ts'
import { convertEdit } from '../src/editor/convertEdit.ts'
import { findNewMath, textToLatex } from '../src/editor/newMath.ts'
import { findPieces } from '../src/editor/pieces.ts'

const found = (text: string) => findCommentMath(text).map(({ start, end }) => text.slice(start, end))

test('finds math in backticks, in any kind of comment', () => {
  const text = '/-- For `a`, `a ^ 2 = 0`.\n`b/2`-/\n-- `x₁ ∧ p`\nexample : a = 1 := foo -- so `f x`'
  expect(found(text)).toEqual(['`a`', '`a ^ 2 = 0`', '`b/2`', '`x₁ ∧ p`', '`f x`'])
})

test('a chain is drawn, in comments and in code, though Lean would not allow it in code', () => {
  const text = '-- a) `m = 5 - 1 = 4`, `0 < a / 2 ≤ b`, `(a = b) = c`\nexample {m : ℝ} : m = 5 = 4 := foo'
  expect(findPieces(text).map((p) => p.latex)).toEqual([
    'm = 5 - 1 = 4',
    '0 < \\frac{a}{2} \\le b',
    '\\left(a = b\\right) = c',
    'm = 5 = 4',
  ])
  const piece = findPieces(text)[0]!
  expect(convertEdit(text, piece, piece.to, '3m=3\\cdot4=12')).toMatchObject({ lean: '`3 * m = 3 * 4 = 12`', isFinished: true })
})

test('an operator with a side missing is drawn in comments, and stays as text in code', () => {
  const text = '-- a) `≤ 1` or `≥ 2`, `n ^ 2 +`, (thus `≠ 2`)\nexample {n : ℕ} : ≤ 1 := foo'
  expect(findPieces(text).map((p) => p.latex)).toEqual(['\\le 1', '\\ge 2', 'n^{2} +', '\\ne 2'])
  const piece = findPieces(text)[0]!
  expect(convertEdit(text, piece, piece.to, '\\le2')).toMatchObject({ lean: '`≤ 2`', isFinished: true })
})

test('whatever MN a comment saves is drawn', () => {
  const names = new Map<string, NameKind>([['n', 'value'], ['x', 'value'], ['a', 'value'], ['b', 'value'], ['f', 'function']])
  const typed = ['n^2\\le1<2', '\\le1', '\\ne2', '\\ge2', 'n^2+', '+1', '-1', '\\cdot2', '=', '\\frac{1}{3}', 'x^{2}-4x+4', '3x',
    'f(x)', 'a\\land b', '\\lor b', '\\pi', '\\alpha+\\beta', 'x_1+x_2', "x'", '2.5', '(a+b)', 'e^{x}', '\\mathbb{R}', '\\frac{a}{b}\\ge']
  for (const latex of typed) {
    const lean = fromLatex(latex, undefined, names)
    expect(found(`-- so \`${lean}\` here`), latex).toEqual([`\`${lean}\``])
  }
})

test.each(['`simp`', '`h1`', '`rw [h]`', '`sq_nonneg a`', '`_`', '`` a ``', '```a```', 'a^2', '`a ^ 2\n= 0`', '`3x`'])(
  'leaves alone: %j',
  (text) => expect(found(`/- ${text} -/`)).toEqual([]),
)

test('backticks in code are not math', () => expect(found('example := `a')).toEqual([]))

test.each([
  ['-- a|', true],
  ['|-- a', false],
  ['-- a\n|', false],
  ['/-|-/', true],
  ['/- a -/|', false],
  ['/- a |', true],
])('commentAt %j: %s', (marked, expected) => {
  expect(commentAt(marked.replace('|', ''), marked.indexOf('|')) !== undefined).toBe(expected)
})

test('names come from the statement after the comment, or from the proof it is in', () => {
  const text = 'example {c : ℝ} : c = 1 := foo\n/-- X -/\nexample {a b : ℝ} : a = b := by\n  have hq : a = 1 := foo\n  -- Y\n'
  expect([...namesInComment(text, text.indexOf('X'), 'p * a').keys()].sort()).toEqual(['a', 'b', 'p'])
  expect([...namesInComment(text, text.indexOf('Y'), '').keys()].sort()).toEqual(['a', 'b', 'hq'])
})

test('editing math in a comment keeps it in backticks', () => {
  const text = '/-- So `a*b=0`. -/\nexample {a b : ℝ} : a = b := foo'
  const piece = findPieces(text)[0]!
  const edit = (latex: string) => convertEdit(text, piece, piece.to, latex)
  expect(edit('ab=0').text).toBe(text)
  expect(edit('3ab=0')).toMatchObject({ lean: '`3 * a * b = 0`', isFinished: true })
  expect(edit('a=')).toMatchObject({ lean: '`a =`', isFinished: true })
  expect(edit('')).toMatchObject({ lean: '', text: text.replace('`a*b=0`', '') })
})

describe('math that is asked for', () => {
  /** `[…]` marks the selection, or `|` the cursor. */
  const ask = (marked: string) => {
    const from = marked.search(/[[|]/)
    const text = marked.replace(/[[\]|]/g, '')
    const piece = findNewMath(text, from, marked.includes('[') ? marked.indexOf(']') - 1 : from)
    return piece && [piece.place ?? 'usual', text.slice(piece.from, piece.to)]
  }
  test.each([
    ['-- so |', ['comment', '']],
    ['-- so [a^2=0]', ['comment', 'a^2=0']],
    ['-- so [a^2=0 ]is', ['comment', 'a^2=0']],
    ['-- so `[3x]`', ['comment', '`3x`']],
    ['example : |', ['usual', '']],
    ['example : 3x| = 2 := foo', ['usual', '3x = 2']],
    ['example : a = b := by\n  nlinarith (|)', ['code', '']],
    ['example : a = b := by\n  nlinarith ([a - b])', ['code', 'a - b']],
    ['-- [a\n-- b]', null],
  ])('%j', (marked, expected) => expect(ask(marked)).toEqual(expected))

  test.each([
    ['a ^ 2 / 2', '\\frac{a^{2}}{2}'],
    ['a = b / 2 = c', 'a = \\frac{b}{2} = c'],
    ['3x^2y<=x^(n+1)', '3x^{2}y\\le x^{n+1}'],
    ['x^10y', 'x^{10}y'],
    ['_ = 3h_pos', '\\_ = 3h_{pos}'],
  ])('textToLatex %s', (text, latex) => expect(textToLatex(text)).toBe(latex))

  test('Ctrl+M on a comment\'s `≤ 1` reads it as math', () => {
    const text = '-- so `≤ 1` here'
    expect(findNewMath(text, text.indexOf('≤'), text.indexOf('1') + 1)?.latex).toBe('\\le 1')
  })
})
