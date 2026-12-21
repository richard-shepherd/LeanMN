import { expect, test } from 'vitest'
import { abbreviationsFor, chooseAbbreviation, replaceAbbreviation } from '../src/editor/abbreviations.ts'

/** Types `text` one character at a time, then a key such as Tab. Returns the text, with `|` for the cursor. */
function type(text: string): string {
  let [before, after] = ['', '']
  const replace = (next: string) => {
    const found = replaceAbbreviation(before, next)
    if (found) {
      after = found.insert.slice(found.cursor) + after
      before = before.slice(0, -found.length) + found.insert.slice(0, found.cursor)
    }
    before += next
  }
  for (const c of text) replace(c)
  replace('')
  return `${before}|${after}`
}

test.each([
  ['{a : \\R}', '{a : ℝ}|'],
  ['x \\le y', 'x ≤ y|'],
  ['x \\le', 'x ≤|'],
  ['\\alpha+\\b', 'α+β|'],
  ['\\<>x', '⟨x|⟩'],
  ['a \\ b', 'a \\ b|'],
  ['plain text', 'plain text|'],
])('%s', (text, expected) => expect(type(text)).toBe(expected))

const listed = (typed: string) => abbreviationsFor(typed).map(({ name, symbol }) => `${name} ${symbol}`)

test('lists abbreviations by the start of their names, shortest first, each symbol once', () => {
  expect(listed('l').slice(0, 7)).toEqual(['l ←', 'la λ', 'le ≤', 'lf ⧏', 'll ≪', 'lq ‘', 'lr ↔'])
  expect(listed('l')).not.toContain('leftarrow ←')
  expect(listed('<>')).toEqual(['<> ⟨⟩'])
  for (const typed of ['', 'zzz']) expect(listed(typed)).toEqual([])
})

test('an abbreviation chosen from the list replaces what is typed', () => {
  expect(chooseAbbreviation('l', 'le')).toEqual({ length: 2, insert: '≤', cursor: 1 })
  expect(chooseAbbreviation('<', '<>')).toEqual({ length: 2, insert: '⟨⟩', cursor: 1 })
})
