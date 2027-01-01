/**
 * Finds where the math is in a Lean file, by its syntax alone: it knows the words that math follows (`have h :`, `show`, `calc`, `use`,
 * `set x :=`), what's in `⟨…⟩`, and the brackets and indentation that end it, but not what anything means. `slot.ts` uses it too, to tell where typing starts math.
 *
 * It's run after each edit, on the declaration that was changed (`declarations.ts`), so it has to cope with unfinished code, and be quick. What it misses, or what
 * doesn't parse, stays as text. Not handled: math as an argument of a term, or of a tactic other than `use`, as in `exact foo (a + b)`, and tactics
 * and notation of the user's own. Math in comments is found by `commentMath.ts`.
 *
 * After changing which places count, run `npm run survey:places`.
 */
import { STATEMENTS, declarationsOf, kept } from './declarations.ts'
import { tokenize, type Token } from './lexer.ts'
import { UnsupportedError, isRelation, parseTokens } from './parser.ts'
import { toLeanAsRead } from './toLean.ts'
import { isStatement, type Expr } from './tree.ts'

/**
 * `have` is for any statement after a name in a proof, as in `by_cases h : a = b`. `condition` is for one
 * with no name, where there could be one, as in `if a < b then`, and for the body of a definition.
 * `let` is for what's nearly always a type. `argument` is for each thing that `use` is given, and `item` for each thing in `⟨…⟩`, which
 * can be a value or a proof. `value` is for what `set` or `let` gives a name to.
 */
export type RangeKind = 'hypothesis' | 'goal' | 'have' | 'show' | 'calc' | 'condition' | 'let' | TermKind
type TermKind = 'argument' | 'item' | 'value'

/** Whether it's for a value rather than a statement, and so is only drawn if it has some notation. */
export const isTermKind = (kind: RangeKind | undefined): kind is TermKind => kind === 'argument' || kind === 'item' || kind === 'value'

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

/** What can come after the statement in `show a = b by simp` or `change a = b at h`. */
const SHOW_ENDS = new Set(['by', 'from', 'at', 'with', ':=', ';', '<;>'])
/** Tactics and terms followed by `h : statement`, or just `statement`, with what can come after it. */
const NAMED_STATEMENTS: Record<string, Set<string>> = {
  by_cases: new Set([';', '<;>']),
  'by_cases!': new Set([';', '<;>']),
  suffices: new Set(['by', 'from', ';', '<;>']),
  wlog: new Set(['generalizing', 'with', ';', '<;>']),
}
/** What can't be in the condition of an `if`. */
const IF_ENDS = new Set(['then', 'else', ':=', '=>', ';', 'by'])
/** What can come after the arguments of `use`. */
const USE_ENDS = new Set([';', '<;>'])
/** What can come after the value in `set x := a + b with h at g`, and in `if let some x := a then`. */
const VALUE_ENDS = new Set(['with', 'at', 'then', ';', '<;>'])
/** Words and symbols that patterns follow, as in `obtain ⟨x, hx⟩`, `rcases h with ⟨x, hx⟩ | ⟨y, hy⟩` and `fun ⟨x, y⟩ ↦ x`. */
const PATTERN_STARTS = new Set(['obtain', 'have', 'haveI', 'replace', 'let', 'letI', 'intro', 'intros', 'rintro', 'ext', 'with', 'fun', 'λ', '|'])
/** Symbols that can be between those and a pattern. */
const IN_PATTERNS = new Set([',', '-', '@', '(', '⟨', '[', '{'])
/** Symbols that are followed by names and a comma of their own, as in `∑ i, f i`. */
const BINDERS = new Set(['∀', '∃', '∑', "∑'", '∏', "∏'", '∫', '∫⁻', '∮', '⨍', '⋃', '⋂', '⨆', '⨅'])
const BODY_ENDS = new Set(['where', 'deriving', 'termination_by', 'decreasing_by'])
const CLOSER: Record<string, string> = { '(': ')', '{': '}', '[': ']', '⦃': '⦄', '⟨': '⟩' }
const CLOSERS = new Set(Object.values(CLOSER))

/**
 * Finds the math in a Lean file: hypothesis types, goals, calc steps, the statements after `have`, `obtain`,
 * `show`, `by_cases` and so on, the conditions of `if`, definitions that are statements, and values: what `use` is given, what's in
 * `⟨…⟩`, and what's after `set x :=`.
 * This is a syntactic scan, so it's heuristic. Anything it misses or can't parse stays plain.
 * Types such as `ℝ`, and statements such as `Even n`, are only included with `all`.
 */
export function findMathRanges(text: string, include: 'math' | 'all' = 'math'): MathRange[] {
  return declarationsOf(text).flatMap(({ start, declaration }) => rangesIn[include](declaration).map((range) => movedBy(start, range)))
}

/** The same, with only where they are, and whether they could be read, which is quicker. */
export function findMathPlaces(text: string, include: 'math' | 'all' = 'math'): { kind: RangeKind; start: number; end: number; isRead: boolean }[] {
  return declarationsOf(text).flatMap(({ start: from, declaration }) =>
    rangesIn[include](declaration).map(({ kind, start, end, expr }) => ({ kind, start: start + from, end: end + from, isRead: expr !== null })),
  )
}

/** The math in one declaration, with positions from its start. */
export const rangesIn = {
  math: kept(({ tokens }) => scan(tokens, 'math')),
  all: kept(({ tokens }) => scan(tokens, 'all')),
}

/** `node` and all that's in it, with the positions moved. */
function movedBy<T>(by: number, node: T): T {
  if (by === 0 || typeof node !== 'object' || node === null) return node
  if (Array.isArray(node)) return node.map((item) => movedBy(by, item)) as T
  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, (key === 'start' || key === 'end') && typeof value === 'number' ? value + by : movedBy(by, value)])) as T
}

function scan(tokens: Token[], include: 'math' | 'all'): MathRange[] {
  const ranges: MathRange[] = []
  /** Where the statements and types are, including those that stay as text, and the values that are drawn. */
  const whole: { start: number; end: number }[] = []

  const is = (i: number, value: string) => tokens[i]?.kind !== 'string' && tokens[i]?.text === value
  const isCalcContinuation = (i: number) =>
    tokens[i]!.firstOnLine && is(i, '_') && (isRelation(tokens[i + 1]) || is(i + 1, '↔') || is(i + 1, '<->'))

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
    if (!isTermKind(kind) || (include === 'math' && typeof result !== 'string' && hasNotation(result))) whole.push(range)
    // Types such as `ℝ` or `ℕ → ℕ`, and statements such as `Even n`, aren't drawn as math yet.
    // A calc block may start with a bare term, so calc steps don't need a relation.
    if (include !== 'all' && typeof result !== 'string') {
      const isMath = kind === 'calc' || (isTermKind(kind) ? hasNotation(result) : isStatement(result) || result.kind === 'paren')
      if (!isMath) return
    }
    ranges.push(typeof result === 'string' ? { ...range, expr: null, problem: result } : { ...range, expr: result })
  }

  /**
   * Reads binders, then `: statement`, starting at `from`. `outdented` says whether a token is
   * outside the construct, which guards against running on when there's no `:=`.
   */
  const signature = (kind: RangeKind, from: number, outdented: (t: Token) => boolean): { colon: number; end: number } => {
    const ends = (i: number) => is(i, ':=') || is(i, 'where') || (i >= from && outdented(tokens[i]!))
    let i = from
    while (i < tokens.length && !ends(i) && !is(i, ':')) {
      const open = tokens[i]!.text
      // The end of brackets around the whole thing, as in `(by intro x)`.
      if (tokens[i]!.kind === 'sym' && CLOSERS.has(open)) break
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
    if (!is(i, ':')) return { colon: i, end: i }
    const end = findOutsideBrackets(i + 1, ends)
    add(kind, i + 1, end)
    return { colon: i, end }
  }

  /** Reads `h : statement`, `⟨x, hx⟩ : statement` or just `statement`, up to `end`. */
  const namedStatement = (from: number, end: number) => {
    let i = from
    if (is(i, '⟨')) i = findOutsideBrackets(i + 1, () => false) + 1
    else if (tokens[i]?.kind === 'ident') i++
    if (is(i, ':') && i < end) add('have', i + 1, end)
    else if (is(from, ':')) add('have', from + 1, end)
    else add('condition', from, end)
  }

  /** The body of a definition, if it's a statement. Otherwise, it's more likely to be a program. */
  const definitionBody = (def: number, colon: number, end: number) => {
    if (!is(end, ':=')) return
    let first = def
    while (!tokens[first]!.firstOnLine && first > 0) first--
    const to = findOutsideBrackets(end + 1, (i) => BODY_ENDS.has(tokens[i]!.text) || (tokens[i]!.firstOnLine && tokens[i]!.col <= tokens[first]!.col))
    const part = tokens.slice(end + 1, to)
    if (part.length === 0) return
    const isProp = end === colon + 2 && is(colon + 1, 'Prop')
    const body = isProp ? null : tryParse(part)
    if (isProp || (typeof body === 'object' && body && isStatement(body))) add('condition', end + 1, to)
  }

  const calcStep = (from: number) => {
    add('calc', from, findOutsideBrackets(from, (i) => is(i, ':=') || (i > from && isCalcContinuation(i))))
  }

  /** Reads values with commas between them, starting at `from`, up to where `isEnd` holds or a closing bracket. */
  const values = (kind: TermKind, from: number, isEnd: (i: number) => boolean) => {
    for (;;) {
      let binders = 0
      const to = findOutsideBrackets(from, (i) => {
        if (BINDERS.has(tokens[i]!.text)) binders++
        return isEnd(i) || (is(i, ',') && binders-- <= 0)
      })
      add(kind, from, to)
      if (!is(to, ',')) return
      from = to + 1
    }
  }

  /** Whether the bracket at `i` is in a pattern, which gives names to things, rather than in a term. Goes back to what it's given to. */
  const isPattern = (i: number): boolean => {
    for (let j = i - 1; j >= 0; j--) {
      const { kind, text, firstOnLine } = tokens[j]!
      if (kind === 'string') return false
      if (PATTERN_STARTS.has(text)) return true
      if (CLOSERS.has(text)) {
        let depth = 1
        while (depth > 0 && --j >= 0) depth += CLOSERS.has(tokens[j]!.text) ? 1 : tokens[j]!.text in CLOSER ? -1 : 0
      } else if (kind === 'sym' ? !IN_PATTERNS.has(text) : firstOnLine) return false
    }
    return false
  }

  /** What's in `⟨…⟩`. In a statement, that's drawn with the rest, or is text like the rest. */
  const anonymous = (i: number) => {
    const { start } = tokens[i]!
    if (!whole.some((r) => r.start <= start && start < r.end) && !isPattern(i)) values('item', i + 1, () => false)
  }

  /** `change` isn't a reserved word, so it only counts where a tactic can start. */
  const isTactic = (i: number) => tokens[i]!.firstOnLine || ['·', '.', 'by', ';', '<;>', '=>'].includes(tokens[i - 1]!.text)

  tokens.forEach((token, i) => {
    if (is(i, '⟨')) anonymous(i)
    if (token.kind !== 'ident') return
    if (STATEMENTS.has(token.text)) {
      const { colon, end } = signature('goal', i + 1, (t) => t.firstOnLine && t.col === 0 && t.kind === 'ident')
      if (token.text === 'def' || token.text === 'abbrev') definitionBody(i, colon, end)
    } else if (token.text === 'variable') {
      signature('hypothesis', i + 1, (t) => t.text === 'in' || (t.firstOnLine && t.col === 0 && !(t.text in CLOSER)))
    } else if (['have', 'haveI', 'obtain'].includes(token.text) || (token.text === 'replace' && isTactic(i))) {
      // `obtain h1 | h2 : a ∨ b := h` is like `have`, but with a pattern in place of the name.
      signature('have', i + 1, (t) => t.firstOnLine && t.col <= token.col)
    } else if (token.text === 'let' || token.text === 'letI' || (token.text === 'set' && isTactic(i))) {
      const isOutdented = (t: Token) => t.firstOnLine && t.col <= token.col
      const { end } = signature('let', i + 1, (t) => t.text === '←' || t.text === '<-' || isOutdented(t))
      if (is(end, ':=')) add('value', end + 1, findOutsideBrackets(end + 1, (j) => VALUE_ENDS.has(tokens[j]!.text) || isOutdented(tokens[j]!)))
    } else if ((token.text === 'intro' || token.text === 'rintro') && isTactic(i)) {
      // Anything but names and patterns is what comes after, as in `by intro x, h`.
      const isPattern = (t: Token) => t.kind !== 'sym' || t.text in CLOSER || ['@', '-', ':'].includes(t.text)
      signature('let', i + 1, (t) => !isPattern(t) || (t.firstOnLine && t.col <= token.col))
    } else if (token.text === 'suffices' || (['by_cases', 'by_cases!', 'wlog'].includes(token.text) && isTactic(i))) {
      const isEnd = (j: number) => NAMED_STATEMENTS[token.text]!.has(tokens[j]!.text) || (tokens[j]!.firstOnLine && tokens[j]!.col <= token.col)
      namedStatement(i + 1, findOutsideBrackets(i + 1, isEnd))
    } else if (token.text === 'if' && !is(i + 1, 'let')) {
      const isEnd = (j: number) => IF_ENDS.has(tokens[j]!.text) || (tokens[j]!.firstOnLine && tokens[j]!.col === 0)
      let end = findOutsideBrackets(i + 1, isEnd)
      // With no `then` yet, it mustn't run on into what's below.
      if (!is(end, 'then')) end = findOutsideBrackets(i + 1, (j) => isEnd(j) || (tokens[j]!.firstOnLine && tokens[j]!.col <= token.col))
      namedStatement(i + 1, end)
    } else if (token.text === 'show' || (token.text === 'change' && isTactic(i))) {
      const isEnd = (j: number) => SHOW_ENDS.has(tokens[j]!.text) || (tokens[j]!.firstOnLine && tokens[j]!.col <= token.col)
      add('show', i + 1, findOutsideBrackets(i + 1, isEnd))
    } else if ((token.text === 'use' || token.text === 'use!') && (isTactic(i) || is(i - 1, '('))) {
      values('argument', i + 1, (j) => USE_ENDS.has(tokens[j]!.text) || (tokens[j]!.firstOnLine && tokens[j]!.col <= token.col))
    } else if (token.text === 'calc' && tokens[i + 1] && !isCalcContinuation(i + 1)) {
      calcStep(i + 1)
    } else if (isCalcContinuation(i)) {
      calcStep(i)
    }
  })
  ranges.sort((a, b) => a.start - b.start)
  // While a bracket isn't closed, what's in it can run on into math that's also found by itself.
  const unique = new Map<number, MathRange>()
  for (const range of ranges) if (!unique.get(range.start)?.expr) unique.set(range.start, range)
  return [...unique.values()]
}

/**
 * Whether a value is worth drawing. Names, numbers and `f x` would look much the same, and may be proofs, as `⟨x, hx⟩`
 * nearly always has one. A `fun` is more often a program than math.
 */
export function hasNotation(e: Expr): boolean {
  if (e.kind === 'paren' || e.kind === 'typed') return hasNotation(e.body)
  return !['num', 'name', 'hole', 'app', 'field', 'anonymous', 'fun'].includes(e.kind)
}

/** The tree, or the reason there isn't one. */
export function tryParse(tokens: Token[]): Expr | string {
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
  const printed = tokenize(toLeanAsRead(expr))
  return printed.length === tokens.length && printed.every((t, i) => t.text === tokens[i]!.text)
}
