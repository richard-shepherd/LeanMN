/** Splits Lean source into tokens. Shared by `declarations.ts`, which splits up whole files, and the parser. */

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

/** Lean's `isIdFirst`: Greek without λ, Π and Σ, accented Latin without × and ÷, and letters such as ℝ and 𝓝. */
const IDENT_START =
  'A-Za-z_\\u0391-\\u039F\\u03A1\\u03A2\\u03A4-\\u03A9\\u03B1-\\u03BA\\u03BC-\\u03FB\\u1F00-\\u1FFE\\u2100-\\u214F\\u{1D49C}-\\u{1D59F}' +
  '\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u017F'
/** What Lean's `isSubScriptAlnum` adds after the first letter: subscript digits and letters, such as ₁, ₙ and ᵢ. */
const SUBSCRIPTS = '\\u2080-\\u2089\\u2090-\\u209C\\u1D62-\\u1D6A\\u2C7C'
/** One part of a name, between dots, as a regular expression. */
export const IDENT_PART = `[${IDENT_START}][${IDENT_START}0-9'!?${SUBSCRIPTS}]*`
const IDENT = new RegExp(`${IDENT_PART}(?:\\.${IDENT_PART})*`, 'uy')
/** Mathlib's `ℝ≥0`, `ℝ≥0∞` and `ℚ≥0` are names, not relations, and so are `ℕ∞` and `ℕ∞ω`. */
const NUMBER_TYPE = /[ℝℚ]≥0∞?|ℕ∞ω?|ℚ∞/uy
/**
 * Mathlib's operators that end in a letter or a `*`, as in `α ≤i β`, `f ∘L g` and `f _* F`, which would be drawn as ≤ iβ. We don't know what a file
 * imports, and `a ≤r` may only be badly spaced, so it goes by what's around them too.
 */
const LETTERED = /(?<=\s)(?:(?:[≤<](?:ir|[ismrc])|=QL|∘(?:SL|[Lr])|→(?:C[oO]|qᵢ|[rog𝒄]))(?=\s+[\p{L}\p{N}(⟨{‖|↑⇑√∑∏⊤⊥])|_\*(?=\s))/uy
/** `dsimp% x` and `T% f` are Lean's notation, though `n%2` is a remainder. */
const PERCENT = new RegExp(`${IDENT_PART}%(?=\\s+[\\p{L}(⟨{\\[↑⇑])`, 'uy')
const NUMBER = /0[xX][\da-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|\d+(?:_+\d+)*(?:\.\d+(?:_+\d+)*)?(?:[eE][+-]?\d+)?/y
/** Whether a number is written in hexadecimal, binary or octal: `0x1F`, `0b101` or `0o17`. */
export const hasBase = (number: string) => /^0[xXbBoO]/.test(number)
const STRING = /"(?:\\[^]|[^"\\])*"?/y
/** `r"…"`, in which `\` is an ordinary character, or `r#"…"#`, which can have a `"` in it. */
const RAW_STRING = /r(#*)"(?:[^]*?"\1|[^]*)/uy
/** `'a'` or `'\n'`. Lean has tokens that end in a prime, such as `⁻¹'`, `''`, `∑'` and the `]'` of `a[i]'h`. */
const CHARACTER = /(?<!['\]¹∘∑∏])'(?:\\(?:x[\da-fA-F]{2}|u[\da-fA-F]{4}|[^])|[^'\\])'/uy
/** Multi-character symbols, longest first. `f ⁻¹' s` is a set's preimage, `f '' s` its image, `⌊x⌋₊` a natural number, `∑'` an infinite sum, and `∫⁻` Lebesgue's integral. Any other character is a symbol on its own. */
const SYMBOL = /⁻¹'o(?=\s)|⁻¹'?|''|[∑∏]'|∫⁻(?!¹)|[⌋⌉]₊|<->|<=>|:=|<=|>=|!=|==|=>|->|<-|\/\/|\|\||&&|<\||\|>|<;>|\+\+|::|\.\.|./suy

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
export const tokenize = (text: string, comments?: { start: number; end: number }[]): Token[] => tokenizeUntil(text, () => false, comments).tokens

/** The tokens up to the first that `isNext` holds for, and where that is, or the end of the text. */
export function tokenizeUntil(text: string, isNext: (token: Token) => boolean, comments?: { start: number; end: number }[]): { tokens: Token[]; end: number } {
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
    if ((value = matchAt(LETTERED, text, pos) ?? matchAt(PERCENT, text, pos))) kind = 'sym'
    else if ((value = matchAt(NUMBER, text, pos))) kind = 'num'
    else if ((value = matchAt(RAW_STRING, text, pos) ?? matchAt(CHARACTER, text, pos))) kind = 'string'
    else if ((value = matchAt(NUMBER_TYPE, text, pos) ?? matchAt(IDENT, text, pos))) kind = 'ident'
    else if ((value = matchAt(STRING, text, pos))) kind = 'string'
    else {
      kind = 'sym'
      value = matchAt(SYMBOL, text, pos)!
    }
    const end = pos + value.length
    const token = { kind, text: value, start: pos, end, col: pos - lineStart, firstOnLine, afterComment }
    if (isNext(token)) return { tokens, end: pos }
    tokens.push(token)
    firstOnLine = false
    afterComment = false
    advance(end)
  }
  return { tokens, end: text.length }
}
