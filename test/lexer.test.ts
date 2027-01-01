import { describe, expect, test } from 'vitest'
import { nameAt, tokenize } from '../src/core/lexer.ts'

test('nameAt finds the whole name a position is in or at either end of', () => {
  const text = 'exact Nat.succ_le.mpr h₁'
  expect(nameAt(text, 8)).toEqual({ from: 6, to: 21 })
  expect(nameAt(text, 6)).toEqual({ from: 6, to: 21 })
  expect(nameAt(text, 21)).toEqual({ from: 6, to: 21 })
  expect(nameAt(text, 23)).toEqual({ from: 22, to: 24 })
  expect(nameAt('a + b', 2)).toBeUndefined()
})

const texts = (text: string) => tokenize(text).map((t) => t.text)
const strings = (text: string) => tokenize(text).filter((t) => t.kind === 'string').map((t) => t.text)

test.each(['xᵢ', 'aⱼ', 'é1', 'ϕ', 'Łukasz', 'ἀ', 'x₁ₙ', "h'", 'α.β', 'ℓ', '𝓝'])('%s is one name', (name) => {
  expect(texts(name)).toEqual([name])
  expect(tokenize(name)[0]!.kind).toBe('ident')
  expect(nameAt(name, 0)).toEqual({ from: 0, to: name.length })
})
test.each([['λx', ['λ', 'x']], ['a×b', ['a', '×', 'b']], ['ΠΣ', ['Π', 'Σ']]])("%s isn't one name", (text, expected) => expect(texts(text)).toEqual(expected))

describe('character literals and raw strings', () => {
  test.each([
    [`'"' x "b" y`, [`'"'`, '"b"']],
    [`'\\'' x`, [`'\\''`]],
    [`'\\\\' "b"`, [`'\\\\'`, '"b"']],
    [`('a', '\\n', '\\x41', '\\u03b1', '𝓝')`, [`'a'`, `'\\n'`, `'\\x41'`, `'\\u03b1'`, `'𝓝'`]],
    ['r"\\" x "b"', ['r"\\"', '"b"']],
    ['r#"a"b"# x r"c"', ['r#"a"b"#', 'r"c"']],
    ['r##"a"#b"## x', ['r##"a"#b"##']],
    ['r"never closed', ['r"never closed']],
  ])('%s', (text, expected) => expect(strings(text)).toEqual(expected))

  // Lean has tokens that end in a prime.
  test.each(["f' x'", "f ⁻¹'s'", "f ''s'", "f '' s ∪ t'", "a[i]'h'", "∑' n, f n'", "x '", 'bar', 'r * x'])('none in %s', (text) => expect(strings(text)).toEqual([]))
})

test.each(['1_000', '0x1F', '0b101', '1e5', '1.5e-3', '2.5'])('%s is one number', (text) => expect(texts(text)).toEqual([text]))

test.each([
  ['α ≤i β', ['α', '≤i', 'β']], ['f ∘L g', ['f', '∘L', 'g']], ['u =QL 0', ['u', '=QL', '0']], ['f _* F', ['f', '_*', 'F']],
  ["f ⁻¹'o r", ['f', "⁻¹'o", 'r']], ['dsimp% (f x)', ['dsimp%', '(', 'f', 'x', ')']], ['T% σ', ['T%', 'σ']], ['n : ℕ∞', ['n', ':', 'ℕ∞']], ['ℕ∞ω', ['ℕ∞ω']], ['G ≤s ⊥', ['G', '≤s', '⊥']], ['dsimp% ⇑f', ['dsimp%', '⇑', 'f']],
])("the operators in '%s' are Mathlib's", (text, expected) => expect(texts(text)).toEqual(expected))
test.each([
  ['a ≤r', ['a', '≤', 'r']], ['0<m', ['0', '<', 'm']], ['a ≤m + 1', ['a', '≤', 'm', '+', '1']], ['n%2', ['n', '%', '2']], ['n% 2', ['n', '%', '2']], ['n % (m)', ['n', '%', '(', 'm', ')']],
])("the operators in '%s' are ordinary ones, whatever the spacing", (text, expected) => expect(texts(text)).toEqual(expected))
