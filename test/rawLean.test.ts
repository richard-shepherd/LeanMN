import { expect, test } from 'vitest'
import { asLean, commandKey, isOnlyLean } from '../src/editor/rawLean.ts'
import type { Names } from '../src/core/scope.ts'

const names: Names = new Map([['x', 'value'], ['f', 'function']])

test.each([
  ['a :', ':', true], ['a', ':', false],
  ['f (R :', '=', true], ['(a + b :', '=', false],
  ['a<|', ' ', false], ['a = f <|', ' ', true], ['a <|', 'b', false],
  ['a = if ', 'x', true], ['a = if', 'x', false], ['a = gif ', 'x', false],
  ['x(a', ',', true], ['f(a', ',', false],
  ['G →', '*', true], ['R →', '+', true], ['a → ', '+', false],
  ['s +', '+', true], ['s', '+', false],
  ['x⁻¹', '^', true], ['x', '^', false],
  ['⌊b⌋₊.', 'p', true], ['⌊b⌋₊', 'p', false], ['b.', 'p', false],
  ['lift.', '{', true], ['a = ', '{', false],
])('isOnlyLean: %s then %s', (before, key, expected) => expect(isOnlyLean(before, key, true, () => names)).toBe(expected))

test.each([
  // The field's own.
  ['x ', 'l', 'e', 'field'], ['x ', 'alpha', ' ', 'field'],
  // Lean's, for what a field can hold, and can't.
  ['x ', 'r', ' ', { latex: '\\implies', symbol: '→' }], ['x', 'otime', 's', 'wait'], ['x', 'otimes', ' ', 'lean'], ['x', 'ot', ' ', 'lean'], ['x', '-', '1', 'wait'], ['x', '-1', ' ', { latex: '^{-1}', symbol: '⁻¹' }], ['x', '-1', '^', 'lean'], ['f x', '-1', ' ', 'lean'], ['f(x)', '-1', ' ', 'lean'], ['(x + 1)', '-1', ' ', { latex: '^{-1}', symbol: '⁻¹' }], ['x', '_1', ' ', { latex: '_{1}', symbol: '₁' }], ['→', '_1', ' ', 'lean'],
  ['x : ℕ', 'infty', ')', 'lean'],
  ['↑x', '-1', ' ', 'lean'], ['a * ↑ x', '-1', ' ', 'lean'], ['↑(a + (b))', '-1', ' ', 'lean'], ['↑⌊x⌋₊', '-1', ' ', 'lean'], ['⇑f', '-1', ' ', 'lean'],
  ['↑x * y', '-1', ' ', { latex: '^{-1}', symbol: '⁻¹' }], ['↑(a) * (b)', '-1', ' ', { latex: '^{-1}', symbol: '⁻¹' }],
  ['s ', '', ' ', { latex: '\\setminus', symbol: '\\' }],
  // Only the start of one of Lean's, if a field can hold it, and no letter follows.
  ['', 'fo', ' ', { latex: '\\forall', symbol: '∀' }], ['x ', 'ln', ' ', 'field'], ['', 'fo', 'x', 'field'],
  // Maps, as in `G →* H`.
  ['G ', 'to', '*', 'lean'], ['R ', 'r', '+', 'lean'], ['G ', 'to', ' ', 'field'],
  // Someone's own notation.
  ['a /', 'Q', ' ', 'lean'], ['x : ', 'Q', ' ', 'field'],
  // Its own, though they're Lean's symbols, not LaTeX's.
  ['s ', 'subset', ' ', 'field'], ['s ', 'ssubset', ' ', 'field'],
  // Nobody's.
  ['x ', 'qqq', ' ', 'field'],
  // Slips for `\and`, which could start a name, or follow Lean's `\n`.
  ['x ', 'n', 'd', 'field'], ['x ', 'nd', ' ', 'field'], ['x ', 'a', 'd', 'wait'], ['x ', 'ad', 'n', 'field'], ['x ', 'adn', ' ', 'field'],
])('commandKey: %s, \\%s then %s', (before, name, key, expected) => expect(commandKey(before, name, key)).toEqual(expected))

test.each([
  // As it was typed, if it means the same.
  ['a^2+1', 'a ^ 2 + 1', 'a^2+1'], ['a = ((b))', 'a = b', 'a = ((b))'], ['a!=b ', 'a ≠ b', 'a≠b '],
  // Typed as math.
  ['3ab ', '3 * a * b', '3 * a * b '], ['1/x+1', '1 / (x + 1)', '1 / (x + 1)'],
])('asLean: %s, drawn as %s', (before, lean, expected) =>
  expect(asLean({ before, after: '' }, { before: lean, after: '' })).toEqual({ before: expected, after: '' }))
