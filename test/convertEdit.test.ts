import { expect, test } from 'vitest'
import { convertEdit, tidied } from '../src/editor/convertEdit.ts'
import { findPieces } from '../src/editor/pieces.ts'

/** Edits the piece whose source is `source`. */
function edit(text: string, source: string, latex: string) {
  const pieces = findPieces(text)
  const piece = pieces.find((p) => text.slice(p.from, p.to) === source)!
  return convertEdit(text, piece, pieces.findLast((p) => p.expression === piece.expression)!.to, latex)
}

const oneLine = 'example {a b : ℝ} (h : a*b <= 2) : a = 2 := by simp\n'
const twoLines = 'example {a b : ℝ} : a = 2 +\n    b * 3 := by simp\n'

test('puts the new Lean in place of the old', () => {
  const result = edit(oneLine, 'a*b <= 2', '\\frac{a}{2}\\le2b')
  expect(result).toEqual({ lean: 'a / 2 <= 2 * b', text: oneLine.replace('a*b <= 2', 'a / 2 <= 2 * b'), problem: null, isFinished: true })
})

test('letters are multiplied if they are declared, or already in the expression', () => {
  const text = 'example {a b : ℝ} (h : p * q = 2) : a = 2 := by simp\n'
  expect(edit(text, 'a = 2', 'a=ab')).toMatchObject({ lean: 'a = a * b', problem: null, isFinished: true })
  expect(edit(text, 'a = 2', 'a=pq')).toMatchObject({ lean: 'a = pq', problem: null, isFinished: true })
  expect(edit(text, 'p * q = 2', 'pq=3')).toMatchObject({ lean: 'p * q = 3', problem: null, isFinished: true })
})

test("keeps the user's spacing if nothing else changed", () => {
  expect(edit(oneLine, 'a*b <= 2', 'ab\\le2').text).toBe(oneLine)
})

test('a line only has to make sense with its neighbours', () => {
  expect(edit(twoLines, 'a = 2 +', 'a=4+')).toMatchObject({ lean: 'a = 4 +', problem: null, isFinished: true })
  expect(edit(twoLines, 'a = 2 +', 'a=2\\cdot')).toMatchObject({ lean: 'a = 2 *', problem: null, isFinished: true })
  expect(edit(twoLines, 'b * 3', '\\frac{b}{3}-')).toMatchObject({ lean: 'b / 3 -', problem: null, isFinished: false })
})

test('unfinished math still gives Lean', () => {
  expect(edit(oneLine, 'a = 2', 'a=2+')).toMatchObject({ lean: 'a = 2 +', problem: null, isFinished: false })
  expect(edit(oneLine, 'a = 2', 'a')).toMatchObject({ lean: 'a', problem: null, isFinished: false })
  expect(edit(oneLine, 'a*b <= 2', 'a<2)')).toMatchObject({ lean: 'a < 2)', problem: null, isFinished: false })
})

test("math with no Lean version doesn't change the text", () => {
  expect(edit(oneLine, 'a = 2', 'a=\\frac{1}{}')).toEqual({ lean: null, text: oneLine, problem: 'empty box', isFinished: false })
})

test('leaving a box empty deletes the math', () => {
  expect(edit(oneLine, 'a = 2', '')).toEqual({ lean: '', text: oneLine.replace('a = 2', ''), problem: null, isFinished: true })
  expect(edit(twoLines, 'b * 3', '')).toMatchObject({ lean: '', problem: null, isFinished: false })
})

test('new math is judged without what has not been typed yet', () => {
  const enter = (before: string, latex: string, after = '') => {
    const at = before.length
    return convertEdit(before + after, { from: at, to: at, latex: '', expression: at }, at, latex)
  }
  const step = 'example {x : ℝ} : x = 1 := by\n  calc\n    x = 2 := foo\n    '
  expect(enter(step, '\\_=3x', '\n  simp')).toMatchObject({ lean: '_ = 3 * x', problem: null, isFinished: true })
  expect(enter('example {x : ℝ} (h : ', 'x=1')).toMatchObject({ lean: 'x = 1', problem: null, isFinished: true })
  expect(enter('example {n : ℕ} (h : ', 'Even\\,n')).toMatchObject({ lean: 'Even n', problem: null, isFinished: true })
  expect(enter('example {x : ℝ} (h : ', 'x=')).toMatchObject({ lean: 'x =', problem: null, isFinished: false })
})

test.each([
  ['a^2<=b', '', 'a ^ 2 ≤ b'],
  // As it was spelled before the user typed anything.
  ['a^2<=b', 'a<=b', 'a ^ 2 <= b'],
  ['a>=b/2', '', 'a ≥ b / 2'],
  ['a=((b+1))', '', 'a = ((b + 1))'],
  ['a = f b^2', '', 'a = f b ^ 2'],
  ['a<=b->b>=a', '', 'a ≤ b → b ≥ a'],
  ['f=fun x=>x^2', '', 'f = fun x => x ^ 2'],
  ['f(a+1)=b', '', 'f (a + 1) = b'],
  ['g∈SL(2,ℤ)', '', 'g ∈ SL(2, ℤ)'],
])('tidied: %s, where there was %s', (typed, leanBefore, expected) => {
  const text = `example {a b : ℝ} {f : ℝ → ℝ} : ${typed} := by simp\n`
  const piece = findPieces(text).at(-1)!
  expect(text.slice(piece.from, piece.to)).toBe(typed)
  expect(tidied(text, { ...piece, leanBefore }, piece.to)).toBe(expected)
})

test("the rest of a line that's edited keeps the names that are joined to their bracket, as in SL(2, ℤ)", () => {
  const text = 'example (h : ∃ g : SL(2, ℤ), (n : ℕ∞) = f (x) ∧ (m : ℕ∞ω) = 0) : p := by simp\n'
  const piece = findPieces(text)[0]!
  const edited = convertEdit(text, piece, piece.to, piece.latex.replace('=', '\\ne '))
  expect(edited.lean).toBe('∃ g : SL(2, ℤ), (n : ℕ∞) ≠ f (x) ∧ (m : ℕ∞ω) = 0')
})
