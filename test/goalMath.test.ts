import { expect, test } from 'vitest'
import { goalMath } from '../src/core/goalMath.ts'

test.each([
  ['n ^ 2 + 4 = 4 * n', 'n^{2}+4=4n'],
  ['¬n = 2', null],
  ['(fun x => x) = f', '\\left(x\\mapstox\\right)=f'],
  ['x⁻¹ = 2', 'x^{-1}=2'],
  ['∃ k, n = 2 * k', null],
  ['a ≡ b [ZMOD 5]', null],
  ['x = 1 ∨ x = 2 → x ^ 2 - 3 * x + 2 = 0', null],
])('%s is drawn', (lean, latex) => {
  const lines = goalMath(lean)
  expect(lines).toHaveLength(1)
  if (latex) expect(lines![0]!.latex.replace(/\s/g, '')).toBe(latex)
})

test.each(['ℝ', 'ℕ → ℕ', 'Even n', 'False', '', 'a✝ = b', '?m.12 = 3', '(fun (x, y) => x) = f', 'f =ᵐ[μ] g'])(
  '%s stays as Lean has it',
  (lean) => expect(goalMath(lean)).toBeNull(),
)

test('a value is drawn if it has some notation', () => {
  expect(goalMath('p + (q - p) / 2', true)).toHaveLength(1)
  for (const value of ['7', 'x', 'f x', 'fun x => x + 1']) expect(goalMath(value, true), value).toBeNull()
  for (const type of ['ℝ × ℝ', 'p + q']) expect(goalMath(type), type).toBeNull()
})

test("Lean's line breaks are kept, with their indentation", () => {
  const lines = goalMath('a + b =\n    c')
  expect(lines!.map((line) => line.indent)).toEqual(['', '    '])
})

test('math that can only be drawn whole is drawn on one line', () => {
  expect(goalMath('(a +\n    b) / 2 = c')).toHaveLength(1)
})
