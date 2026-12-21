import { describe, expect, test } from 'vitest'
import { matchNames, typedPartStart } from '../src/core/completions.ts'

const matched = (names: string[], typed: string) => matchNames(names, typed).map(({ index }) => names[index])

describe('typedPartStart', () => {
  test('two letters of a name, or anything after a dot', () => {
    expect(typedPartStart('  ex', false)).toBe(2)
    expect(typedPartStart('  e', false)).toBeNull()
    expect(typedPartStart('  exact Nat.', false)).toBe(12)
    expect(typedPartStart('  exact Nat.ad', false)).toBe(12)
    expect(typedPartStart('  exact (h x).', false)).toBe(14)
    expect(typedPartStart('  rw [mul_c', false)).toBe(6)
    expect(typedPartStart("  exact h₁'", false)).toBe(8)
  })

  test('anything if asked', () => {
    expect(typedPartStart('  e', true)).toBe(2)
    expect(typedPartStart('  ', true)).toBe(2)
  })

  test('not numbers, abbreviations, or other dots', () => {
    expect(typedPartStart('  2xy', true)).toBeNull()
    expect(typedPartStart('  \\alp', false)).toBeNull()
    expect(typedPartStart('  \\alp', true)).toBeNull()
    expect(typedPartStart('  .', false)).toBeNull()
    expect(typedPartStart('  1.', false)).toBeNull()
  })
})

describe('matchNames', () => {
  test('best first, then shortest first', () => {
    const names = ['Nat.add_comm', 'add_left_comm', 'add_comm_group', 'my_add_comm', 'add_comm', 'Add_comm', 'mul_comm']
    expect(matched(names, 'add_c')).toEqual(['add_comm', 'add_comm_group', 'Add_comm', 'Nat.add_comm', 'my_add_comm', 'add_left_comm'])
    expect(matched(names, 'add_comm')[0]).toBe('add_comm')
  })

  test('letters at the starts of words, but not in the middle of them', () => {
    expect(matched(['sq_nonneg', 'linarith', 'nlinarith'], 'sqnn')).toEqual([])
    expect(matched(['sq_nonneg'], 'sqn')).toEqual(['sq_nonneg'])
    expect(matched(['linarith', 'nlinarith'], 'lin')).toEqual(['linarith'])
    expect(matched(['IsCompact'], 'com')).toEqual(['IsCompact'])
  })

  test('says which letters match', () => {
    expect(matchNames(['add_left_comm'], 'add_c')).toEqual([{ index: 0, ranges: [0, 4, 9, 10] }])
    expect(matchNames(['Nat.add_comm'], 'add')).toEqual([{ index: 0, ranges: [4, 7] }])
  })

  test('in alphabetical order with nothing typed', () => {
    expect(matched(['b', 'aaa', 'c'], '')).toEqual(['aaa', 'b', 'c'])
  })

  test('a Mathlib-sized list is quick', () => {
    const names = Array.from({ length: 80_000 }, (_, i) => `Category.sub_add_adjoint_${i}.mul_add_distrib_of_nonneg`)
    const start = performance.now()
    expect(matchNames(names, 'adc')).toEqual([])
    // About 0.1 s. This only catches it becoming far slower.
    expect(performance.now() - start).toBeLessThan(2000)
  })
})
