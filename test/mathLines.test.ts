import { describe, expect, test } from 'vitest'
import { breakAt, joinAt, lineAfter, ownLine, type TextChange } from '../src/editor/mathLines.ts'

const apply = (text: string, change: TextChange | null) => change && text.slice(0, change.from) + change.insert + text.slice(change.to)

/** Takes out the `|`, and `[` and `]` around the expression. */
function marked(text: string) {
  const clean = text.replace(/[‹›|]/g, '')
  const at = (mark: string) => text.slice(0, text.indexOf(mark)).replace(/[‹›|]/g, '').length
  return { clean, start: at('‹'), end: at('›'), pos: at('|') }
}

describe('a new line after math', () => {
  const after = (text: string) => {
    const { clean, start, pos } = marked(text)
    return apply(clean, lineAfter(clean, start, pos))
  }
  test.each([
    ['example :\n    ‹a = b ∧|', 'example :\n    a = b ∧\n    '],
    ['example : ‹a = b ∧|', 'example : a = b ∧\n          '],
    ['example :\n    ‹∃ x,\n      a = b ∧|', 'example :\n    ∃ x,\n      a = b ∧\n      '],
    // Under the math of a calc step, not its `_`.
    ['example : a = b := by\n  calc\n    ‹_ = a +|', 'example : a = b := by\n  calc\n    _ = a +\n        '],
    // What comes after the math goes along, but not a comment.
    ['example (h : ‹a = b ∧|) : a = c', 'example (h : a = b ∧\n             ) : a = c'],
    ['example :\n    ‹a = b ∧| -- why', 'example :\n    a = b ∧ -- why\n    '],
  ])('%s', (text, result) => expect(after(text)).toBe(result))
})

test('math on a line of its own goes down a line, and other math gets one', () => {
  expect(apply('example : a = b', ownLine('example : a = b', 10))).toBe('example :\n    a = b')
  expect(apply('example :\n    a = b', ownLine('example :\n    a = b', 14))).toBe('example :\n    \n    a = b')
})

describe('a break', () => {
  const broken = (text: string) => {
    const { clean, start, end, pos } = marked(text)
    return apply(clean, breakAt(clean, start, end, pos))
  }
  test.each([
    ['example :\n    ‹∃ x : ℕ, |x = 1›', 'example :\n    ∃ x : ℕ,\n    x = 1'],
    ['example :\n    ‹a = 1 ∧| b = 2›', 'example :\n    a = 1 ∧\n    b = 2'],
    ['example :\n    ‹a = 1 |∧ b = 2›', 'example :\n    a = 1\n    ∧ b = 2'],
    ['example :\n    ‹(a = 1 ∧ |b = 2) ∨ c = 3›', 'example :\n    (a = 1 ∧\n    b = 2) ∨ c = 3'],
    ['example :\n    ‹2 * |x = 1›', 'example :\n    2 *\n    x = 1'],
    // It can't be drawn on two lines, so all of it would become text.
    ['example :\n    ‹(a + |b) / 2 = 1›', null],
    ['example :\n    ‹x ^ (a + |b) = 1›', null],
    // It can't be read yet, so there's nothing to compare.
    ['example :\n    ‹a = 1 ∧ |b =›', 'example :\n    a = 1 ∧\n    b ='],
  ])('%s', (text, result) => expect(broken(text)).toBe(result))
})

test('joining takes out the line break, or one of several', () => {
  const joined = (text: string) => {
    const start = text.indexOf('\n')
    return apply(text, joinAt(text, start, text.length - text.slice(start).trimStart().length))
  }
  expect(joined('a = b ∧\n    c = d')).toBe('a = b ∧ c = d')
  expect(joined('(\n    c = d)')).toBe('(c = d)')
  expect(joined('(a = b\n    )')).toBe('(a = b)')
  expect(joined('a = b ∧\n    \n    c = d')).toBe('a = b ∧\n    c = d')
  expect(joinAt('a ∧ -- why\n  b', 3, 13)).toBeNull()
})
