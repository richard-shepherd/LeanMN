import { ChangeSet, Text } from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import { changesFrom, hoverPlace, mapRange, shownRange } from '../src/editor/feedbackRanges.ts'
import { tidy } from '../src/editor/tidy.ts'

describe('changesFrom', () => {
  test("moves positions in the text Lean checked to the page's text", () => {
    const changes = changesFrom('have h : x = 1', 'have hx : x = 1')
    expect(changes.mapPos(9, 1)).toBe(10)
    expect(changes.mapPos(0, 1)).toBe(0)
  })

  test('changes nothing if the texts are the same', () => {
    expect(changesFrom('abc', 'abc').empty).toBe(true)
  })

  // The file is saved tidied, and the page keeps what was typed, so they can differ in several places at once.
  // As one change from the first to the last, everything between would move to its end.
  const typed = 'theorem a : p := by \n  simp\n\nexample : q := by\n  · sorry\n  · exact h'
  test.each([
    ['a space at the end of a line, and no newline at the end', typed],
    ['spaces at the ends of lines above and below', typed.replace('sorry', 'sorry  ') + '\n'],
    ['blank lines at the end', typed + '\n  \n\n'],
  ])('keeps messages in place with %s', (_, page) => {
    for (const word of ['theorem', 'simp', 'example', 'sorry', 'exact']) {
      for (const base of [tidy(page), tidy(page).replace('q', 'q ∧ r'), page.replace('q', 'q ∧ r')]) {
        const from = base.indexOf(word)
        const changes = changesFrom(base, page)
        expect(changes.apply(Text.of(base.split('\n'))).toString()).toBe(page)
        const start = page.indexOf(word)
        expect(mapRange({ from, to: from + word.length }, changes)).toEqual({ from: start, to: start + word.length })
      }
    }
  })
})

describe('mapRange', () => {
  const insert = (at: number, text: string, length: number) => ChangeSet.of([{ from: at, insert: text }], length)

  test("doesn't grow when there's typing at either end", () => {
    expect(mapRange({ from: 2, to: 5 }, insert(2, 'xx', 10))).toEqual({ from: 4, to: 7 })
    expect(mapRange({ from: 2, to: 5 }, insert(5, 'xx', 10))).toEqual({ from: 2, to: 5 })
  })

  test('grows with typing inside it', () => {
    expect(mapRange({ from: 2, to: 5 }, insert(3, 'xx', 10))).toEqual({ from: 2, to: 7 })
  })

  test('shrinks to nothing when its text is deleted', () => {
    expect(mapRange({ from: 2, to: 5 }, ChangeSet.of([{ from: 1, to: 6 }], 10))).toEqual({ from: 1, to: 1 })
  })
})

describe('shownRange', () => {
  const doc = Text.of(['  simp at h', '', 'linarith'])

  test('keeps a range that has a length', () => {
    expect(shownRange(doc, { from: 2, to: 6 }, [])).toEqual({ from: 2, to: 6 })
  })

  test('gives a message with no length the word at it', () => {
    expect(shownRange(doc, { from: 2, to: 2 }, [])).toEqual({ from: 2, to: 6 })
  })

  test('or the character after it, or the one before it at the end of a line', () => {
    expect(shownRange(doc, { from: 6, to: 6 }, [])).toEqual({ from: 6, to: 7 })
    expect(shownRange(doc, { from: 11, to: 11 }, [])).toEqual({ from: 10, to: 11 })
  })

  test('leaves out a message with no length on an empty line', () => {
    expect(shownRange(doc, { from: 12, to: 12 }, [])).toBeNull()
  })

  test('underlines the whole of any math it touches', () => {
    const pieces = [{ from: 5, to: 10 }]
    expect(shownRange(doc, { from: 7, to: 8 }, pieces)).toEqual({ from: 5, to: 10 })
    expect(shownRange(doc, { from: 2, to: 6 }, pieces)).toEqual({ from: 2, to: 10 })
    expect(shownRange(doc, { from: 2, to: 5 }, pieces)).toEqual({ from: 2, to: 5 })
  })

  test('keeps within the text', () => {
    expect(shownRange(doc, { from: 15, to: 99 }, [])).toEqual({ from: 15, to: 21 })
  })
})

describe('hoverPlace', () => {
  const doc = Text.of(['/-- A doc', '  comment -/', 'theorem foo : True := trivial'])
  const line = (n: number) => doc.line(n).from

  test('goes above, from the start of a range on the line', () => {
    const start = line(3) + 8
    expect(hoverPlace(doc, start, start + 3, start + 1)).toEqual({ pos: start, end: start + 3, above: true })
  })

  test("goes from the start of the mouse's line when the range starts on one before", () => {
    const pos = line(2) + 4
    expect(hoverPlace(doc, 0, line(2) + 12, pos)).toEqual({ pos: line(2), end: line(2) + 12, above: true })
  })
})
