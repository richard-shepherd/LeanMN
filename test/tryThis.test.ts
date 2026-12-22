import { expect, test } from 'vitest'
import { fixFor, messageParts } from '../src/editor/tryThis.ts'

test('each [apply] in a message is found, with what it suggests, and the text is unchanged', () => {
  const message = 'Try these:\n  [apply] exact h\n  [apply] exact foo\n    bar'
  const parts = messageParts(message)
  expect(parts.map(({ text }) => text).join('')).toBe(message)
  expect(parts.flatMap(({ suggestion }) => suggestion ?? [])).toEqual(['exact h', 'exact foo\n    bar'])
})

test("an [apply] that doesn't start a line, and other messages, are only text", () => {
  for (const message of ['unsolved goals\n⊢ x = 1', 'simp [apply] made no progress', '[applyx] h']) {
    expect(messageParts(message)).toEqual([{ text: message }])
  }
})

test("a suggestion's fix is the one with its text, however the lines are broken, and whatever comes after it", () => {
  const titles = ['Try this: simp', 'Try this: simp only [a,\n  b]', 'Try this: refine foo ?_']
  expect(fixFor('simp', titles)).toBe(0)
  expect(fixFor('simp only\n      [a, b]', titles)).toBe(1)
  expect(fixFor('refine foo ?_\n  -- Remaining subgoals:\n  -- ⊢ x = 1', titles)).toBe(2)
})

test("there's no fix if none fits, or more than one does", () => {
  expect(fixFor('rfl', ['Try this: simp; rfl', 'Add rfl'])).toBe(-1)
  expect(fixFor('rfl', ['Try this: rfl', 'Try this: rfl'])).toBe(-1)
})
