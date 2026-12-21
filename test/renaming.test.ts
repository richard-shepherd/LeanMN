import { expect, test } from 'vitest'
import { nameOfLetter, renamedUse } from '../src/core/renaming.ts'

test('a use keeps its own part of the namespace', () => {
  expect(renamedUse('bar', 'bar', 'baz')).toBe('baz')
  expect(renamedUse('Foo.bar', 'bar', 'baz')).toBe('Foo.baz')
  expect(renamedUse('bar', 'Foo.bar', 'Foo.baz')).toBe('baz')
  expect(renamedUse('A.Foo.bar', 'Foo.bar', 'Foo.baz')).toBe('A.Foo.baz')
  expect(renamedUse('Foo.bar', 'Foo.bar', 'Other.baz')).toBe('Other.baz')
})

test("text that isn't a use of the name isn't renamed", () => {
  expect(renamedUse('x', 'y', 'z')).toBeUndefined()
  expect(renamedUse('xbar', 'bar', 'baz')).toBeUndefined()
  expect(renamedUse('+ b', 'b', 'c')).toBeUndefined()
  // With another namespace, what this would become isn't known.
  expect(renamedUse('bar', 'Foo.bar', 'Other.baz')).toBeUndefined()
})

test("a field's letter is found in its Lean", () => {
  const lean = '(x + abc) ^ 2 + h₁ * x = φ'
  expect(nameOfLetter(lean, { letter: 'x', index: 1, count: 2 })).toEqual({ from: 21, to: 22 })
  expect(nameOfLetter(lean, { letter: 'b', index: 0, count: 1 })).toEqual({ from: 5, to: 8 })
  expect(nameOfLetter(lean, { letter: 'h', index: 0, count: 1 })).toEqual({ from: 16, to: 18 })
  expect(nameOfLetter(lean, { letter: 'φ', index: 0, count: 1 })).toEqual({ from: 25, to: 26 })
  expect(nameOfLetter(lean, { letter: 'x', index: 2, count: 3 })).toBeUndefined()
})
