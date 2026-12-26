import { expect, test } from 'vitest'
import { namesFor } from '../src/core/scope.ts'

/** The names known at the `|` in the text, and the names in the expression up to the next `|`. */
function names(text: string) {
  const [before, expression, after] = text.split('|')
  const start = before!.length
  return Object.fromEntries(namesFor(before! + expression! + after!, start, start + expression!.length))
}

test('binders', () => {
  expect(names('example {a b : ℝ} (f : ℝ → ℝ) [Foo R] (s : Set ℝ) (h : a = b) : || := x')).toEqual({
    a: 'value',
    b: 'value',
    f: 'function',
    s: 'unknown',
    h: 'proof',
  })
})

// `two` could have arguments from a `variable (…)`.
test('names are forgotten at the next statement, except from variable and def', () => {
  const text = 'variable {n : ℕ}\ndef sq (x : ℝ) := x * x\ndef two : ℕ := 2\nexample (y : ℤ) : || := foo'
  expect(names(text)).toEqual({ n: 'value', sq: 'function', two: 'unknown', y: 'value' })
})

test('names introduced inside a proof', () => {
  const text = `example : foo := by
  intro x y
  rintro (r : ℝ) q
  obtain ⟨k, hk, rfl⟩ := bar
  have hz : x = 2 := by simp
  let w : ℝ := 2
  have : ∀ t : ℝ, || := later`
  expect(names(text)).toEqual({
    x: 'unknown', y: 'unknown', r: 'value', q: 'unknown', k: 'unknown', hk: 'unknown', hz: 'proof', w: 'value', t: 'value',
  })
})

test('the expression gives names too, so that editing it keeps its meaning', () => {
  expect(names('example : |p * q = u x + v (y)| := x')).toEqual({
    p: 'unknown', q: 'unknown', u: 'function', x: 'unknown', v: 'function', y: 'unknown',
  })
  expect(names('example (f g : ℝ → ℝ) : |f * (g + g)| := x')).toEqual({ f: 'unknown', g: 'function' })
  // Only an argument, and a function that it shows we were wrong about.
  expect(names('example : |c p a = p * (a + 1)| := x')).toEqual({ c: 'function', p: 'unknown', a: 'unknown' })
  expect(names('example (d a : ℕ) : |0 < d a| := x')).toEqual({ d: 'function', a: 'value' })
})

test('a term with its type is not a binder, but binders after ∀ and fun are', () => {
  expect(names('theorem t (x : ℝ≥0) (h : (gcd a b : ℕ) ∣ c) : ∀ (n : ℕ), fun (k : ℤ) => || := x')).toEqual({
    x: 'value',
    h: 'proof',
    n: 'value',
    k: 'value',
  })
})

test('a name that a `fun` or `∃` uses for its own is given back after it', () => {
  const kindOfX = (text: string) => names(`example (x : ℝ) (f : ℝ → ℝ) : f = f := by\n  ${text} := x`).x
  // Still in it.
  expect(kindOfX('show f = (fun x ↦ |x|)')).toBe('unknown')
  expect(kindOfX('refine foo fun x ↦ by\n    show |f x|')).toBe('unknown')
  // Its bracket has closed, or a line isn't indented further.
  expect(kindOfX('show f = (fun x ↦ x)\n  show |f x|')).toBe('value')
  expect(kindOfX('show (∃ x, f x = 0) ∧ |f x|')).toBe('value')
  expect(kindOfX('show f = fun x ↦ x\n  show |f x|')).toBe('value')
  expect(kindOfX('show (fun x ↦ fun x ↦ x) = f\n  show |f x|')).toBe('value')
})
