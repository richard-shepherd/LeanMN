/**
 * The math to draw in a file, one piece for each line of it: from the scanner's ranges and the comments' math, with their LaTeX.
 * `math.ts` keeps these in its state, and adds those that aren't in the text, such as unfinished math.
 *
 * An expression on several lines is several pieces, with the same `expression`. If any line of it can't be drawn, none is.
 */
import { commentMathIn } from '../core/commentMath.ts'
import { declarationsOf, kept, type Declaration } from '../core/declarations.ts'
import { findMathRanges, rangesIn, type MathRange } from '../core/scanner.ts'
import { toLatex, toLatexLines } from '../core/toLatex.ts'

/**
 * The part of a math expression that lies on one line. Drawn, and edited, as a unit. `from` and
 * `to` are the same for math that's being entered, or has no Lean version, so isn't in the text.
 */
export interface Piece {
  from: number
  to: number
  latex: string
  /** Where the whole expression starts. Pieces of the same expression share this. */
  expression: number
  /**
   * Set for math outside the usual places. In a comment, `from` and `to` include the backticks
   * around it. In other code, it's only drawn while it's being edited.
   */
  place?: 'comment' | 'code'
  /** Set for existing text that's being turned into math. Its spacing is then tidied up. */
  isConversion?: boolean
  /** Set for text that was typed as math: the Lean there was before that. Spellings such as `<=` are kept if they were in this, not in the text. */
  leanBefore?: string
  /** Set if the expression can't be found in the text. Only for math that was edited and then left like that. */
  isUnfinished?: boolean
  /** Why `latex` has no Lean version, if it hasn't. The text then holds the last version that had one. */
  problem?: string
}

/**
 * Splits each math range into one piece per line, so the file keeps its line breaks and
 * indentation. Ranges that can't be drawn are left out, and so is math in comments if `inComments` is false.
 * With `isMarked`, there's only the math in code, and its LaTeX has its marks (`toLatexLines`).
 */
export function findPieces(text: string, inComments = true, isMarked = false): Piece[] {
  // The marks are positions in the file, so they aren't kept.
  if (isMarked) return codePieces(findMathRanges(text), text, true)
  return declarationsOf(text).flatMap(({ start, declaration }) =>
    (inComments ? allIn : codeIn)(declaration).map((p) => ({ ...p, from: p.from + start, to: p.to + start, expression: p.expression + start })),
  )
}

/** The pieces in one declaration, with positions from its start. */
const codeIn = kept((declaration: Declaration) => codePieces(rangesIn.math(declaration), declaration.text))
const allIn = kept((declaration: Declaration) => {
  const inComments = commentMathIn(declaration).map(({ start, end, expr }): Piece => ({ from: start, to: end, latex: toLatex(expr), expression: start, place: 'comment' }))
  return [...codeIn(declaration), ...inComments].sort((a, b) => a.from - b.from)
})

function codePieces(ranges: MathRange[], text: string, isMarked = false): Piece[] {
  const pieces: Piece[] = []
  for (const { start, end, expr } of ranges) {
    const lines = expr && toLatexLines(expr, text, isMarked)
    if (!lines) continue
    let lineStart = start
    for (const latex of lines) {
      const newline = text.indexOf('\n', lineStart)
      const lineEnd = newline < 0 ? text.length : newline
      const source = text.slice(lineStart, Math.min(lineEnd, end))
      const from = lineStart + source.length - source.trimStart().length
      const to = lineStart + source.trimEnd().length
      if (from < to) pieces.push({ from, to, latex, expression: start })
      lineStart = lineEnd + 1
    }
  }
  return pieces.sort((a, b) => a.from - b.from)
}

export const withoutBackticks = (source: string) => source.replace(/^`|`$/g, '')

/**
 * The stretches of `text` that make up an expression's source, one per line. Indentation that all
 * of it shares is left out, so that it reads well on its own.
 */
export function sourceLines(text: string, start: number, end: number): { from: number; to: number }[] {
  const column = start - (text.lastIndexOf('\n', start - 1) + 1)
  const [first, ...rest] = text.slice(start, end).split('\n')
  const indents = rest.filter((line) => line.trim()).map((line) => line.search(/\S/))
  const shared = Math.min(column, ...indents)
  const lines = [{ from: start, to: start + first!.length }]
  let lineStart = start + first!.length + 1
  for (const line of rest) {
    const to = lineStart + line.length
    lines.push({ from: Math.min(lineStart + shared, to), to })
    lineStart = to + 1
  }
  return lines
}
