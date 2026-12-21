/** Splits Lean source into tokens. Shared by the range scanner (whole files) and the parser. */

export type TokenKind = 'num' | 'ident' | 'sym' | 'string'

export interface Token {
  kind: TokenKind
  text: string
  /** UTF-16 offsets into the source. */
  start: number
  end: number
  /** 0-based column, counted from the start of the line. */
  col: number
  firstOnLine: boolean
  /** True if a comment sits between this token and the previous one. */
  afterComment: boolean
}

const IDENT_START = 'A-Za-z_\\u0391-\\u039F\\u03A1\\u03A4-\\u03A9\\u03B1-\\u03BA\\u03BC-\\u03C9\\u2100-\\u214F\\u{1D49C}-\\u{1D59F}'
/** One part of a name, between dots, as a regular expression. */
export const IDENT_PART = `[${IDENT_START}][${IDENT_START}0-9'!?\\u2080-\\u2089\\u2090-\\u209C]*`
const IDENT = new RegExp(`${IDENT_PART}(?:\\.${IDENT_PART})*`, 'uy')
/** Mathlib's `ℝ≥0`, `ℝ≥0∞` and `ℚ≥0` are names, not relations. */
const NONNEGATIVE = /[ℝℚ]≥0∞?/y
const NUMBER = /\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/y
const STRING = /"(?:\\[^]|[^"\\])*"?/y
/** Multi-character symbols, longest first. Any other character is a symbol on its own. */
const SYMBOL = /<->|<=>|:=|<=|>=|!=|==|=>|->|<-|\/\/|\|\||&&|<\||\|>|<;>|\+\+|::|\.\.|./suy

function matchAt(re: RegExp, text: string, pos: number): string | null {
  re.lastIndex = pos
  return re.exec(text)?.[0] ?? null
}

/** The offset just past the block comment at `pos`. Lean block comments nest. */
function endOfBlockComment(text: string, pos: number): number {
  let depth = 0
  let i = pos
  while (i < text.length) {
    if (text.startsWith('/-', i)) {
      depth++
      i += 2
    } else if (text.startsWith('-/', i)) {
      depth--
      i += 2
      if (depth === 0) return i
    } else {
      i++
    }
  }
  return i
}

/**
 * The name (identifier, such as `Nat.succ_le`) that `pos` is in or at either end of, in `text`, as offsets
 * into it. Goes by the characters alone, so it can find a name in a comment or a string too.
 */
export function nameAt(text: string, pos: number): { from: number; to: number } | undefined {
  for (const match of text.matchAll(new RegExp(IDENT.source, 'gu'))) {
    if (match.index > pos) break
    if (pos <= match.index + match[0].length) return { from: match.index, to: match.index + match[0].length }
  }
  return undefined
}

/** Comments aren't tokens. Their positions are added to `comments`, if it's given. */
export function tokenize(text: string, comments?: { start: number; end: number }[]): Token[] {
  const tokens: Token[] = []
  let pos = 0
  let lineStart = 0
  let firstOnLine = true
  let afterComment = false

  /** Moves to `end`, keeping track of any line breaks passed over. */
  const advance = (end: number) => {
    const lastBreak = text.lastIndexOf('\n', end - 1)
    if (lastBreak >= pos) {
      lineStart = lastBreak + 1
      firstOnLine = true
    }
    pos = end
  }

  while (pos < text.length) {
    if (/\s/.test(text[pos]!)) {
      advance(pos + 1)
      continue
    }
    if (text.startsWith('--', pos)) {
      const eol = text.indexOf('\n', pos)
      const end = eol < 0 ? text.length : eol
      comments?.push({ start: pos, end })
      advance(end)
      afterComment = true
      continue
    }
    if (text.startsWith('/-', pos)) {
      const end = endOfBlockComment(text, pos)
      comments?.push({ start: pos, end })
      advance(end)
      afterComment = true
      continue
    }

    let kind: TokenKind
    let value: string | null
    if ((value = matchAt(NUMBER, text, pos))) kind = 'num'
    else if ((value = matchAt(NONNEGATIVE, text, pos) ?? matchAt(IDENT, text, pos))) kind = 'ident'
    else if ((value = matchAt(STRING, text, pos))) kind = 'string'
    else {
      kind = 'sym'
      value = matchAt(SYMBOL, text, pos)!
    }
    const end = pos + value.length
    tokens.push({ kind, text: value, start: pos, end, col: pos - lineStart, firstOnLine, afterComment })
    firstOnLine = false
    afterComment = false
    advance(end)
  }
  return tokens
}
