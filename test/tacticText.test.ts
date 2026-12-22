import { expect, test } from 'vitest'
import { tacticText } from '../src/core/tacticText.ts'

const parts = (text: string) => tacticText(text).map(({ start, end }) => text.slice(start, end))

test('how each step is proved, with the `:= by` before it', () => {
  expect(parts('have h : a = b := by ring')).toEqual([':= by ring'])
  expect(parts('  _ = 4 := by rw [h1]\n  _ = 5 := by ring -- done')).toEqual([':= by rw [h1]', ':= by ring'])
  expect(parts('  rel [h1]\n  have h : a = b := h2')).toEqual(['rel [h1]'])
  expect(parts('theorem t : a = b := by\n  ring')).toEqual(['ring'])
})

test('up to the end of the brackets it opens or is in', () => {
  expect(parts('  nlinarith [h1,\n    h2]\n  have h := 1')).toEqual(['nlinarith [h1,\n    h2]'])
  expect(parts('  have h := f (by norm_num) x')).toEqual(['by norm_num'])
})
