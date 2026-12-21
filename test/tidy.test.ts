import { expect, test } from 'vitest'
import { bringIn, tidy, tidyingOf } from '../src/editor/tidy.ts'

test.each([
  ['a', 'a\n'],
  ['a\n', 'a\n'],
  ['a\n  ', 'a\n'],
  ['a \n\n  b\t\n\n \n', 'a\n\n  b\n'],
  ['\n  a', '\n  a\n'],
  ['', ''],
  [' \n', ''],
])('tidy %j', (text, expected) => {
  expect(tidy(text)).toBe(expected)
  const changes = tidyingOf(text)
  expect(changes.reduceRight((result, { from, to, insert }) => result.slice(0, from) + insert + result.slice(to), text)).toBe(expected)
})

test.each([
  ['a change above the new line', 'a\nb\n  ', 'A\nb\n', 'A\nb\n  '],
  ['lines added above', 'a\nb \n\n  ', 'x\na\nb\n', 'x\na\nb \n\n  '],
  ['a line added at the end', 'a\nb\n  ', 'a\nb\nc\n', 'a\nb\nc\n  '],
  ['no newline in the editor', 'a\nb', 'A\nb\n', 'A\nb'],
  ['the line with extra spaces is changed', 'a  \nb\n', 'A\nb\n', 'A\nb\n'],
  ['everything removed', 'a\nb\n  ', '', '  '],
  ['an untidy new version is taken as it is', 'a\nb\n  ', 'a\nc', 'a\nc'],
  ['the same', 'a\nb\n  ', 'a\nb\n', 'a\nb\n  '],
])('bringIn: %s', (_, edited, updated, expected) => {
  expect(bringIn(edited, tidy(edited), updated)).toBe(expected)
})
