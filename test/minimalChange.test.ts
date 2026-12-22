import { expect, test } from 'vitest'
import { minimalChange } from '../src/editor/minimalChange.ts'

test.each([
  ['abc', 'abc', null],
  ['abc', 'aXc', { from: 1, to: 2, insert: 'X' }],
  ['aa', 'aaa', { from: 2, to: 2, insert: 'a' }],
  ['aaa', 'aa', { from: 2, to: 3, insert: '' }],
  ['', 'x', { from: 0, to: 0, insert: 'x' }],
  // Characters of two units each: pairs sharing the first unit, then the second.
  ['x 𝓝 y', 'x 𝓤 y', { from: 2, to: 4, insert: '𝓤' }],
  ['x 𝓝 y', 'x 𝓤𝓝 y', { from: 2, to: 2, insert: '𝓤' }],
  ['x 𝓤𝓝 y', 'x 𝓝 y', { from: 2, to: 4, insert: '' }],
  ['\u{1D4DD}', '\u{1F4DD}', { from: 0, to: 2, insert: '\u{1F4DD}' }],
])('%j to %j', (before, after, expected) => expect(minimalChange(before, after)).toEqual(expected))
