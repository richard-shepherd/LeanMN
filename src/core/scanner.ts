import { tokenize, type Token } from './lexer.ts'
import { UnsupportedError, isRelation, parseTokens } from './parser.ts'
import { toLean } from './toLean.ts'
import { isStatement, type Expr } from './tree.ts'

export type RangeKind = 'hypothesis' | 'goal' | 'have' | 'show' | 'calc'

/** A stretch of the file that holds a math statement. */
export interface MathRange {
  kind: RangeKind
  start: number
  end: number
  /** The parsed expression, or null if it should stay as plain text. */
  expr: Expr | null
  /** Why `expr` is null. */
  problem?: string
}

export const STATEMENTS = new Set(['example', 'theorem', 'lemma', 'def', 'abbrev', 'instance'])
/** What can come after the statement in `show a = b by simp` or `change a = b at h`. */
const SHOW_ENDS = new Set(['by', 'from', 'at', 'with', ':=', ';', '<;>'])
const CLOSER: Record<string, string> = { '(': ')', '{': '}', '[': ']', '⦃': '⦄', '⟨': '⟩' }
const CLOSERS = new Set(Object.values(CLOSER))

/**
 * Finds the math in a Lean file: hypothesis types, goals, `have`, `obtain`, `show` and `change`
 * statements, and calc steps.
 * This is a syntactic scan, so it's heuristic. Anything it misses or can't parse stays plain.
 * Types such as `ℝ`, and statements such as `Even n`, are only included with `all`.
 */
export function findMathRanges(text: string, include: 'math' | 'all' = 'math'): MathRange[] {
  const tokens = tokenize(text)
  const ranges: MathRange[] = []

  const is = (i: number, value: string) => tokens[i]?.kind !== 'string' && tokens[i]?.text === value
  const isCalcContinuation = (i: number) =>
    tokens[i]!.firstOnLine && is(i, '_') && isRelation(tokens[i + 1])

  /** The first index at or after `from`, outside any brackets opened on the way, where `stop` holds. */
  const findOutsideBrackets = (from: number, stop: (i: number) => boolean): number => {
    let depth = 0
    let i = from
    for (; i < tokens.length; i++) {
      if (depth === 0 && stop(i)) return i
      const { kind, text } = tokens[i]!
      if (kind !== 'sym') continue
      if (text in CLOSER) depth++
      else if (CLOSERS.has(text) && --depth < 0) return i
    }
    return i
  }

  const add = (kind: RangeKind, from: number, to: number) => {
    if (from >= to) return
    const part = tokens.slice(from, to)
    const range = { kind, start: part[0]!.start, end: part.at(-1)!.end }
    const result = tryParse(part)
    // Types such as `ℝ` or `ℕ → ℕ`, and statements such as `Even n`, aren't drawn as math yet.
    // A calc block may start with a bare term, so calc steps don't need a relation.
    if (include !== 'all' && typeof result !== 'string' && !isStatement(result) && result.kind !== 'paren' && kind !== 'calc') return
    ranges.push(typeof result === 'string' ? { ...range, expr: null, problem: result } : { ...range, expr: result })
  }

  /**
   * Reads binders, then `: statement`, starting at `from`. `outdented` says whether a token is
   * outside the construct, which guards against running on when there's no `:=`.
   */
  const signature = (kind: RangeKind, from: number, outdented: (t: Token) => boolean) => {
    const ends = (i: number) => is(i, ':=') || is(i, 'where') || (i > from && outdented(tokens[i]!))
    let i = from
    while (i < tokens.length && !ends(i) && !is(i, ':')) {
      const open = tokens[i]!.text
      if (tokens[i]!.kind !== 'sym' || !(open in CLOSER)) {
        i++
        continue
      }
      const close = findOutsideBrackets(i + 1, () => false)
      const colon = findOutsideBrackets(i + 1, (j) => is(j, ':'))
      if (colon < close && open !== '[') {
        add('hypothesis', colon + 1, findOutsideBrackets(colon + 1, (j) => is(j, ':=')))
      }
      i = close + 1
    }
    if (is(i, ':')) add(kind, i + 1, findOutsideBrackets(i + 1, ends))
  }

  const calcStep = (from: number) => {
    add('calc', from, findOutsideBrackets(from, (i) => is(i, ':=') || (i > from && isCalcContinuation(i))))
  }

  /** `change` isn't a reserved word, so it only counts where a tactic can start. */
  const isTactic = (i: number) => tokens[i]!.firstOnLine || ['·', '.', 'by', ';', '<;>', '=>'].includes(tokens[i - 1]!.text)

  tokens.forEach((token, i) => {
    if (token.kind !== 'ident') return
    if (STATEMENTS.has(token.text)) {
      signature('goal', i + 1, (t) => t.firstOnLine && t.col === 0 && t.kind === 'ident')
    } else if (token.text === 'have' || token.text === 'obtain') {
      // `obtain h1 | h2 : a ∨ b := h` is like `have`, but with a pattern in place of the name.
      signature('have', i + 1, (t) => t.firstOnLine && t.col <= token.col)
    } else if (token.text === 'show' || (token.text === 'change' && isTactic(i))) {
      const isEnd = (j: number) => SHOW_ENDS.has(tokens[j]!.text) || (tokens[j]!.firstOnLine && tokens[j]!.col <= token.col)
      add('show', i + 1, findOutsideBrackets(i + 1, isEnd))
    } else if (token.text === 'calc' && tokens[i + 1] && !isCalcContinuation(i + 1)) {
      calcStep(i + 1)
    } else if (isCalcContinuation(i)) {
      calcStep(i)
    }
  })
  return ranges.sort((a, b) => a.start - b.start)
}

/** The tree, or the reason there isn't one. */
function tryParse(tokens: Token[]): Expr | string {
  try {
    const expr = parseTokens(tokens)
    return roundTrips(tokens, expr) ? expr : 'does not round-trip'
  } catch (e) {
    if (e instanceof UnsupportedError) return e.message
    throw e
  }
}

/** Safety check: printing the tree must give back exactly the same tokens. */
function roundTrips(tokens: Token[], expr: Expr): boolean {
  const printed = tokenize(toLean(expr))
  return printed.length === tokens.length && printed.every((t, i) => t.text === tokens[i]!.text)
}
