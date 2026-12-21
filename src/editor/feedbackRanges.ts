/** Where Lean's feedback goes in the page's text. */
import { ChangeSet, Text, type ChangeDesc } from '@codemirror/state'
import { minimalChange } from './minimalChange.ts'
import type { Piece } from './pieces.ts'
import { tidyingOf } from './tidy.ts'

/**
 * The changes from `base` to `doc`, to bring positions in the text Lean checked into the page's text.
 *
 * The file is saved tidied, but the page keeps what was typed, so they can differ in many places at once, for
 * as long as the file is open. A single change covering them all would move everything between to its end. So
 * the tidying is kept apart, place by place, and only what else differs, usually one edit, is a single change.
 */
export function changesFrom(base: string, doc: string): ChangeSet {
  if (base === doc) return ChangeSet.empty(base.length)
  const [baseText, docText] = [base, doc].map((text) => Text.of(text.split('\n'))) as [Text, Text]
  const tidyBase = ChangeSet.of(tidyingOf(base), base.length)
  const tidyDoc = ChangeSet.of(tidyingOf(doc), doc.length)
  const tidiedBase = tidyBase.apply(baseText)
  const change = minimalChange(tidiedBase.toString(), tidyDoc.apply(docText).toString())
  return tidyBase.compose(ChangeSet.of(change ?? [], tidiedBase.length)).compose(tidyDoc.invert(docText))
}

/** Moves a range along with the text. As in VS Code, it doesn't grow when there's typing at its ends. */
export function mapRange<T extends { from: number; to: number }>(range: T, changes: ChangeDesc): T {
  const from = changes.mapPos(range.from, 1)
  return { ...range, from, to: Math.max(from, changes.mapPos(range.to, -1)) }
}

/**
 * Where a message is underlined. One with no length gets the word or character next to it, as an
 * underline needs something to go under. Math is drawn as a unit, so a message about part of it
 * underlines all of it. Null for a message on an empty line.
 */
export function shownRange(doc: Text, range: { from: number; to: number }, pieces: readonly Pick<Piece, 'from' | 'to'>[]): { from: number; to: number } | null {
  let from = Math.min(range.from, doc.length)
  let to = Math.min(Math.max(range.to, from), doc.length)
  if (from === to) {
    const line = doc.lineAt(from)
    const isWord = (i: number) => /[\p{L}\p{N}_'!?]/u.test(line.text[i] ?? '')
    let end = from - line.from
    if (isWord(end)) while (isWord(end)) end++
    else if (end < line.length) end++
    else if (end > 0) from--
    else return null
    to = Math.max(to, line.from + end)
  }
  for (const piece of pieces) {
    if (piece.from === piece.to) continue
    if (piece.from < from && from < piece.to) from = piece.from
    if (piece.from < to && to < piece.to) to = piece.to
  }
  return { from, to }
}

/**
 * Where a hover tooltip for `from` to `to`, with the mouse at `pos`, goes, as in VS Code: above the mouse's line
 * (below it if there's no room), from the start of the range, or of that line if the range starts on one before.
 * So it's never over the text being pointed at, nor, for a range over several lines, over the lines after its first.
 */
export function hoverPlace(doc: Text, from: number, to: number, pos: number): { pos: number; end: number; above: boolean } {
  return { pos: Math.max(from, doc.lineAt(pos).from), end: Math.max(to, pos), above: true }
}
