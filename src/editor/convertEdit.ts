import { fromLatex, keepJoined, matchSpelling } from '../core/fromLatex.ts'
import { tokenize } from '../core/lexer.ts'
import { UnsupportedError, parseExpr, type ParseOptions } from '../core/parser.ts'
import { findMathPlaces, isTermKind } from '../core/scanner.ts'
import { namesFor, namesInComment, type Names } from '../core/scope.ts'
import { toLatexLines } from '../core/toLatex.ts'
import { toLeanAsRead } from '../core/toLean.ts'
import { isStatement, type Expr } from '../core/tree.ts'
import { withoutBackticks, type Piece } from './pieces.ts'

export interface ConvertedEdit {
  /** The new text of the edited piece, including any backticks, or null if there's no Lean version of what was entered. */
  lean: string | null
  /** The whole file with the edit made. */
  text: string
  /** Why there's no Lean version, or null if there is one. */
  problem: string | null
  /**
   * Whether the whole expression can be found in the text and drawn. If not, it has to be
   * remembered. It may still be valid Lean, so this isn't for telling the user about.
   */
  isFinished: boolean
}

const words = (text: string) => tokenize(text).map((t) => t.text).join(' ')

/** The names that can be used in a piece whose expression ends at `end`. */
export function namesForPiece(text: string, piece: Piece, end: number): Names {
  return piece.place === 'comment'
    ? namesInComment(text, piece.from, withoutBackticks(text.slice(piece.from, piece.to)))
    : namesFor(text, piece.expression, end, !piece.isConversion)
}

/** The names declared before a piece, without those that it only uses. */
const declaredBefore = (text: string, piece: Piece): Names => namesFor(text, piece.expression, piece.expression)

/**
 * Works out what the file becomes when `piece` is changed to `latex`. `end` is where the piece's
 * whole expression ends. A line needn't make sense by itself, only as part of the expression.
 */
export function convertEdit(text: string, piece: Piece, end: number, latex: string): ConvertedEdit {
  const { place } = piece
  const original = text.slice(piece.from, piece.to)
  const source = piece.leanBefore ?? (place === 'comment' ? withoutBackticks(original) : original)
  const previous = tokenize(text.slice(piece.expression, piece.from)).at(-1)?.text
  let lean: string
  try {
    lean = matchSpelling(fromLatex(latex, previous, namesForPiece(text, piece, end)), source, piece.isConversion ? declaredBefore(text, piece) : undefined)
  } catch (e) {
    if (e instanceof UnsupportedError) return { lean: null, text, problem: e.message, isFinished: false }
    throw e
  }
  // Keeps the user's spacing if only that would change.
  if (!piece.isConversion && words(lean) === words(source)) lean = source
  const own = lean
  if (place === 'comment' && lean) lean = `\`${lean}\``
  const newText = text.slice(0, piece.from) + lean + text.slice(piece.to)
  if (place) return { lean, text: newText, problem: null, isFinished: !own || parse(own, { partial: place === 'comment' }) !== null }
  const newEnd = end + lean.length - original.length
  // Leaving a box empty deletes it.
  const isDeleted = newText.slice(piece.expression, newEnd).trim() === ''
  return { lean, text: newText, problem: null, isFinished: isDeleted || isDrawable(newText, piece.expression, newEnd) }
}

const SPELLINGS: Record<string, string> = { '<=': '≤', '>=': '≥', '->': '→', '<->': '↔' }
const respelled = (text: string) => tokenize(text).map((t) => SPELLINGS[t.text] ?? t.text).join(' ')

/**
 * The Lean for a drawn piece that was typed as Lean, spelled and spaced as if it had been typed as math. Nothing else changes: any
 * brackets stay as they were typed, and so does `=>`. `piece.leanBefore` has the spellings to keep.
 */
export function tidied(text: string, piece: Piece, end: number): string {
  const typed = text.slice(piece.from, piece.to)
  const expr = parse(typed)
  // One line of several may only make sense with the others.
  const printed = (expr ? toLeanAsRead(expr) : convertEdit(text, piece, end, piece.latex).lean) ?? typed
  const source = respelled(printed) === respelled(typed) ? printed : typed
  let result = ''
  let done = 0
  for (const t of tokenize(source)) {
    result += source.slice(done, t.start) + (SPELLINGS[t.text] ?? t.text)
    done = t.end
  }
  return keepJoined(matchSpelling(result + source.slice(done), piece.leanBefore ?? ''), typed, declaredBefore(text, piece))
}

function parse(lean: string, options?: ParseOptions): Expr | null {
  try {
    return parseExpr(lean, options)
  } catch (e) {
    if (e instanceof UnsupportedError) return null
    throw e
  }
}

/** Whether the expression from `start` to `end` is finished, and can be drawn. */
export function isDrawable(text: string, start: number, end: number): boolean {
  const own = text.slice(start, end)
  // This doesn't include what follows, which may not have been typed yet, such as `:=`.
  const expr = parse(own)
  if (!expr) return false
  const isMath = isStatement(expr) || expr.kind === 'app' || expr.kind === 'paren'
  // These needn't be statements.
  const isTerm = () => {
    const kind = findMathPlaces(text, 'all').find((r) => r.start === start)?.kind
    return kind === 'calc' || isTermKind(kind)
  }
  return (isMath || isTerm()) && toLatexLines(expr, own) !== null
}
