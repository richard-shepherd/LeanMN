/**
 * Breaking an expression over several lines, and joining them again: what changes in the text, and where new lines start.
 * `math.ts` does it, for Enter, Shift+Enter, Backspace and Delete in a field.
 *
 * A break is only made where the Lean still means the same and can still be drawn, so not in a fraction or an exponent, which
 * would turn all of the expression into text. Math that can't be read yet, as it isn't finished, has nothing to compare, so
 * there the break is only kept between tokens.
 */
import { UnsupportedError, parseExpr } from '../core/parser.ts'
import { findMathPlaces } from '../core/scanner.ts'
import { toLatexLines } from '../core/toLatex.ts'
import type { Expr } from '../core/tree.ts'
import { meaningOf } from './rawLean.ts'

export interface TextChange {
  from: number
  to: number
  insert: string
}

/** How far more of a calc step goes in, so that it's under what follows `_ = `. It's also Mathlib's indent for the rest of a statement. */
const INDENT = 4

const startOfLine = (text: string, pos: number) => text.lastIndexOf('\n', pos - 1) + 1
const endOfLine = (text: string, pos: number) => {
  const end = text.indexOf('\n', pos)
  return end < 0 ? text.length : end
}
const indentAt = (text: string, pos: number) => /^ */.exec(text.slice(startOfLine(text, pos)))![0].length
const newLine = (column: number) => `\n${' '.repeat(column)}`

/** The column for a line after the one with `pos`, in the expression that starts at `start`: under the math above it. */
function columnAfter(text: string, start: number, pos: number): number {
  const line = startOfLine(text, pos)
  if (line > start) return indentAt(text, pos)
  const isStep = findMathPlaces(text, 'all').some((r) => r.start === start && r.kind === 'calc')
  return start - line + (isStep ? INDENT : 0)
}

/** The change that starts a line after the math that ends at `end`. What follows it goes to the new line, except for a comment. */
export function lineAfter(text: string, start: number, end: number): TextChange {
  const rest = text.slice(end, endOfLine(text, end))
  const insert = newLine(columnAfter(text, start, end))
  if (rest.trim() === '') return { from: end, to: end + rest.length, insert }
  const from = /^\s*--/.test(rest) ? end + rest.length : end
  return { from, to: from, insert }
}

/** The change that moves the math at `pos` to a line of its own, or down a line if it has one already. */
export function ownLine(text: string, pos: number): TextChange {
  const before = text.slice(startOfLine(text, pos), pos)
  const indent = indentAt(text, pos)
  if (before.trim() === '') return { from: pos, to: pos, insert: newLine(before.length) }
  return { from: startOfLine(text, pos) + before.trimEnd().length, to: pos, insert: newLine(indent + INDENT) }
}

function read(lean: string): Expr | null {
  try {
    return parseExpr(lean)
  } catch (e) {
    if (e instanceof UnsupportedError) return null
    throw e
  }
}

/** The change that breaks the expression from `start` to `end` at `pos`, or null if it can't be broken there. */
export function breakAt(text: string, start: number, end: number, pos: number): TextChange | null {
  let [from, to] = [pos, pos]
  while (from > start && text[from - 1] === ' ') from--
  while (to < end && text[to] === ' ') to++
  const change = { from, to, insert: newLine(columnAfter(text, start, from)) }
  const old = read(text.slice(start, end))
  if (!old) return change
  const broken = text.slice(start, from) + change.insert + text.slice(to, end)
  const now = read(broken)
  return now && meaningOf(now) === meaningOf(old) && toLatexLines(now, broken) ? change : null
}

/**
 * The change that joins two lines of an expression, the first ending at `from` and the second starting at `to`, or takes out one of the
 * blank lines between them. Null if there's something else there, such as a comment.
 */
export function joinAt(text: string, from: number, to: number): TextChange | null {
  const gap = text.slice(from, to)
  if (gap.trim() !== '' || !gap.includes('\n')) return null
  if (gap.split('\n').length > 2) return { from, to, insert: gap.replace(/\n[^\n]*(?=\n)/, '') }
  const isTight = /[(\s]$/.test(text.slice(0, from)) || /^([)\s]|$)/.test(text.slice(to))
  return { from, to, insert: isTight ? '' : ' ' }
}
