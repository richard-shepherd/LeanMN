import { describe, expect, test } from 'vitest'
import { findNewMath } from '../src/editor/newMath.ts'
import { endsWithWord, findSlot } from '../src/editor/slot.ts'

/** What typing a key at the `|` does: opens new math, continues an expression, or is just text. */
function typing(key: string, marked: string): 'new' | 'continue' | 'text' {
  const pos = marked.indexOf('|')
  const start = findSlot(marked.replace('|', ''), pos, key)
  return start === null ? 'text' : start === pos ? 'new' : 'continue'
}
const step = 'example {x A : ℝ} : x = 1 := by\n  calc\n    x = 2 := foo\n    '

describe('where math opens', () => {
  test.each([
    ['x', 'example (h : |', 'new'],
    ['x', 'example (h : |)', 'new'],
    ['2', 'example (h : |) : x = 1 := by simp', 'new'],
    ['x', 'example : |', 'new'],
    ['x', 'example :\n    |', 'new'],
    ['x', 'example : a = b := by\n  have h : |\n  simp', 'new'],
    ['x', 'example : a = b := by\n  obtain ⟨x, hx⟩ : |\n  simp', 'new'],
    ['x', 'example : a = b := by\n  by_cases h : |\n  simp', 'new'],
    ['2', 'example : a = b := by\n  by_cases |\n  simp', 'new'],
    ['x', 'example (x : ℝ) : a = b := by\n  suffices |', 'new'],
    ['x', 'example : a = b := by\n  rintro y (h : |)', 'new'],
    ['x', 'variable (h : |)', 'new'],
    ['n', 'def f (n : ℕ) : ℕ := if |', 'new'],
    ['x', 'def P (x : ℝ) : Prop := |', 'new'],
    ['x', 'example : a = b := by\n  change |\n  simp', 'new'],
    ['x', 'example : a = b := by\n  · show |', 'new'],
    ['x', 'example : a = b := by\n  rw [show |]', 'new'],
    ['a', 'example : a = b := by\n  calc |', 'new'],
    ['a', 'example : a = b := by\n  calc\n    |\n\nexample : c = d := foo', 'new'],
    ['_', `${step}|`, 'new'],
    ['_', `${step}|\n    _ = 1 := bar`, 'new'],
    ['_', `${step}| := bar`, 'new'],
    ['A', 'example {A : ℝ} (h : |', 'new'],
    ['b', 'example : a +\n    |', 'continue'],
    ['+', 'example : a\n    |', 'continue'],
    ['a', 'example :\n    ∃ a b : ℕ,\n    |', 'continue'],
    ['a', 'example :\n    ∃ a b : ℕ,\n    |\n    a ≠ b := by\n  simp', 'continue'],
    ['\\', 'example :\n    ∀ a : ℕ,\n    |', 'continue'],
    ['b', 'example : a = 1 →\n    |', 'continue'],
    ['b', 'example : a = 1 ↔\n    |', 'continue'],
    ['b', 'example (h : a = n %\n    |', 'continue'],
    ['s', 'example (h : a ∈\n    |', 'continue'],
    ['∧', 'example : a = 1\n    |', 'continue'],
    // Types, and values with commas between them.
    ['ℕ', 'example (f : ℕ →\n    |', 'text'],
    ['a', 'def f : ∀ n : ℕ,\n    |', 'text'],
    ['h', 'example : a = b := by\n  exact ⟨a + 1,\n    |', 'text'],
    // `|x|`.
    ['|', 'example (h : |', 'new'],
    ['|', 'example {x : ℤ}\n    : |', 'new'],
    ['|', 'example : a = b := by\n  by_cases h : |', 'new'],
    ['|', 'example : a = b := by\n  calc |', 'new'],
    ['|', 'example : a = b := by\n  calc\n    |', 'new'],
    ['|', 'example : a =\n    |', 'continue'],
    // `\ex`, for a statement.
    ['\\', 'example {a : ℚ}\n    (h : |', 'new'],
    ['\\', 'example (n : ℕ) (hn : |)', 'new'],
    ['\\', 'example : |', 'new'],
    ['\\', 'example : |  := by simp', 'new'],
    ['\\', 'example : a = b := by\n  have h : |\n  simp', 'new'],
    ['\\', 'example : a = b := by\n  have ih (h : |)', 'new'],
    ['\\', 'example : a = b := by\n  by_cases h : |', 'new'],
    ['\\', 'example : a = b := by\n  obtain ⟨x, hx⟩ : |', 'new'],
    ['\\', 'example : a = b := by\n  suffices |', 'new'],
    ['\\', 'example : a = b := by\n  show |', 'new'],
    ['\\', 'example : a = b := by\n  change |', 'new'],
    ['\\', 'def f (n : ℕ) : n = n := by\n  rintro (h : |)', 'new'],
    ['x', 'example : a = b := by\n  use |\n  simp', 'new'],
    ['2', 'example : a = b := by\n  use |', 'new'],
    ['(', 'example : a = b := by\n  use |', 'new'],
    ['\\', 'example : a = b := by\n  use |', 'new'],
    ['y', 'example : a = b := by\n  use x + 1, |', 'new'],
    ['x', 'example : a = b := by\n  use |, hx', 'new'],
    ['x', 'example : a = b := by\n  use |; simp', 'new'],
    ['x', 'example : a = b := by\n  use a +\n    |', 'continue'],
    ['h', 'example (h : ℝ) : a = b := by\n  use |', 'new'],
    ['A', 'example (A : ℝ) : a = b := by\n  use |', 'new'],
    ['x', 'example : a = b := by\n  set m : ℝ := |', 'new'],
    ['(', 'example : a = b := by\n  let m := |\n  simp', 'new'],
    ['\\', 'example : a = b := by\n  set m := |', 'new'],
    ['2', 'example : a = b := by\n  exact ⟨|', 'new'],
    ['-', 'example : a = b := by\n  exact ⟨|⟩', 'new'],
    ['p', 'example (p : ℝ) : a = b := by\n  exact ⟨|⟩', 'new'],
    ['p', 'example (p : ℝ) : a = b := by\n  refine ⟨2, ⟨|, hp⟩⟩', 'new'],
    ['p', 'example (p : ℝ) : a = b := by\n  use ⟨|', 'new'],
    ['b', 'example : a = b := by\n  exact ⟨a +\n    |', 'continue'],
    // Once the symbol is known, it says more than the name.
    ['∀', 'example (pos : |', 'new'],
    ['¬', 'example (n : |)', 'new'],
  ])('%s in %j: %s', (key, text, expected) => expect(typing(key, text)).toBe(expected))
})

describe('where typing stays as text', () => {
  test.each([
    ['e', '|'],
    ['x', 'example {|'],
    ['x', 'example {x : |'], // a type
    ['\\', 'example (x : |'], // \R
    ['\\', 'example {h : |}'],
    ['\\', 'example (x : ℝ) (y : |)'],
    ['\\', 'def f (h : |)'],
    ['∀', 'def f (g : |)'],
    ['∀', 'example {f : |}'],
    ['\\', 'def f (x : ℝ) : |'],
    ['\\', 'example : a = b := by\n  let y : |'],
    ['\\', 'example : a = b := by\n  rw [|]'],
    ['\\', 'example : a = b := by\n  exact fun (h : |)'],
    ['\\', '-- example : |'],
    ['ℝ', 'example (x : |'],
    ['E', 'example {n : ℕ} (h : |'], // Even n
    ['x', 'def f (x : ℝ) : |'],
    ['s', `${step}|`], // a tactic
    ['-', 'example : |x = 1'],
    ['x', 'example : x = 1 := |'],
    ['x', 'example : x = 1 := by\n  |'],
    ['s', 'example : x = 1\n  |'],
    ['E', 'example : a = b := by\n  change |'],
    ['a', 'example : a = b := by\n  change a = b |'], // at h
    ['s', 'example : a = b := by\n  change a = b\n  |'],
    ['x', 'example : 2.(1/3)|'],
    ['h', 'example : a = b := by\n  by_cases |'],
    ['h', 'example : a = b := by\n  suffices |'],
    ['h', 'def f (n : ℕ) : ℕ := if |'],
    ['x', 'example : a = b := by\n  let y : |'],
    ['x', 'def f (x : ℝ) : ℝ := |'],
    ['x', '-- example : |'],
    // A proof, a pair with a proof, a lemma, or one that Lean finds.
    ['h', 'example : a = b := by\n  use x, |'],
    ['H', 'example (H : a = 1) : a = b := by\n  use x, |'],
    ['⟨', 'example : a = b := by\n  use |'],
    ['F', 'example : a = b := by\n  use |'],
    ['_', 'example : a = b := by\n  use |'],
    ['x', 'example : a = b := by\n  use x |'],
    ['x', 'example : a = b := by\n  foo |, hx'],
    ['h', 'example : a = b := by\n  set m := |'],
    // Most things in these are proofs.
    ['x', 'example : a = b := by\n  exact ⟨|'],
    ['p', 'example (p : a = b) : a = b := by\n  exact ⟨|'],
    ['(', 'example : a = b := by\n  exact ⟨2, |'],
    ['\\', 'example : a = b := by\n  exact ⟨2, |'],
    ['⟨', 'example : a = b := by\n  exact ⟨2, |'],
    ['p', 'example (p : ℝ) : a = b := by\n  exact ⟨p |'],
    ['p', 'example (p : ℝ) : a = b := by\n  obtain ⟨|'],
    ['-', 'example : a = b := by\n  rintro x ⟨|⟩'],
    ['p', 'example (p : ℝ) : a = b := by\n  rcases h with ⟨|⟩'],
    // The next case, or a pattern.
    ['|', `${step}|`],
    ['|', 'example : a = b := by\n  induction n with\n  |'],
    ['|', 'example : a = b\n  |'],
    ['|', 'example : a = b := by\n  rcases h with h |'],
    ['|', 'example {x : |'],
    ['|', 'def f : ℕ → ℕ\n  |'],
  ])('%s in %j', (key, text) => expect(typing(key, text)).toBe('text'))
})

describe('words that end the math', () => {
  const ends = (marked: string, typed: string) => endsWithWord(marked.replace('|', ''), marked.indexOf('|'), typed)
  test.each([
    ['rw [show a = b|]', 'by'],
    ['rw [show a = b |', 'b'], // the start of `by`
    ['exact show a = b\n    |', 'by'],
    ['exact show a = b|', 'from'],
    ['change a = b|', 'at'],
    ['suffices h : a = b|', 'by'],
    ['exact if a = b|', 'then'],
    ['set m := a / 2|', 'with'],
    ['set m := a / 2|', 'at'],
  ])('%j, %s', (text, typed) => expect(ends(`example : a = b := by\n  ${text}`, typed)).toBe(true))

  test.each([
    ['rw [show a = |', 'by'], // unfinished
    ['rw [show a = b|', 'then'],
    ['rw [show a = b|', 'x'],
    ['have h : a = b|', 'by'], // needs `:=`
    ['exact if a = b|', 'at'],
  ])('not %j, %s', (text, typed) => expect(ends(`example : a = b := by\n  ${text}`, typed)).toBe(false))
})

test('Ctrl+M opens a statement where a letter could also start a name', () => {
  for (const line of ['suffices ', 'by_cases ', 'show ']) {
    const text = `example (a b : ℝ) : a = b := by\n  ${line}`
    expect(findNewMath(text, text.length, text.length), line).toEqual({ from: text.length, to: text.length, latex: '', expression: text.length })
  }
  // Not where there's no statement.
  const text = 'example (a b : ℝ) : a = b := by\n  simp '
  expect(findNewMath(text, text.length, text.length)?.place).toBe('code')
})
