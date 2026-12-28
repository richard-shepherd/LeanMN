/**
 * Finds the variables, and the numbers given as arguments, in the Lean text around the math, so that they can look as they do in
 * math: the `x` and `1` of `exact eq_or_ne x 1`. Only the look depends on this, so a wrong guess does no harm.
 *
 * Hypotheses are left as code. Scope can't always tell, as after `intro x hx`, or for `h : Even n`, so then it goes by the name.
 */
import { STATEMENTS, placedAt } from './declarations.ts'
import { KEYWORDS } from './parser.ts'
import { Scope, declarationsInScope, keptInScope, type NameKind } from './scope.ts'
import { isSingleLetter } from './toLatex.ts'

export interface MathName {
  /** As in drawn math: single letters are italic, and longer names and numbers are upright. */
  style: 'italic' | 'upright'
  start: number
  end: number
}

const CLOSERS = new Set([')', ']', '}', '⟩'])

/** H as well, as in `obtain H | H`. */
const looksLikeHypothesis = (name: string) => /^h/i.test(name)
/** One letter, with any digits and primes, such as `x`, `x1` and `x'`. */
const looksLikeVariable = (name: string) => /^\p{L}[0-9₀-₉]*'*$/u.test(name) && !looksLikeHypothesis(name)

function isVariable(name: string, kind: NameKind | undefined): boolean {
  if (kind === 'value') return true
  // `h : P → Q` counts as a function.
  if (kind === 'function') return !looksLikeHypothesis(name)
  return kind === 'unknown' && looksLikeVariable(name)
}

export function mathNames(text: string): MathName[] {
  return declarationsInScope(text).flatMap(({ start, declaration, before }) => placedAt(start, namesIn(declaration, before)))
}

const namesIn = keptInScope(({ tokens }, before): MathName[] => {
  const scope = new Scope(tokens, before)
  const found: MathName[] = []
  // Outside statements, numbers are for commands such as `set_option`.
  let inStatement = false
  let argument = -1

  tokens.forEach(({ kind, text: word, start, end, col, firstOnLine }, i) => {
    scope.visit(i)
    if (kind === 'ident') {
      if (STATEMENTS.has(word)) inStatement = true
      else if (firstOnLine && col === 0) inStatement = false
      if (!isVariable(word, scope.names.get(word))) return
      // All of the name, as marking part of it would split the highlight of its uses in two.
      found.push({ style: isSingleLetter(word) ? 'italic' : 'upright', start, end })
    } else if (kind === 'num' && inStatement && !firstOnLine) {
      const before = tokens[i - 1]!
      const isArgument = (before.kind === 'ident' && !KEYWORDS.has(before.text)) || CLOSERS.has(before.text) || argument === i - 1
      if (!isArgument) return
      argument = i
      found.push({ style: 'upright', start, end })
    }
  })
  return found
})
