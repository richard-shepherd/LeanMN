/**
 * Whether a key opens a math field, or is ordinary text. It uses the scanner (`scanner.ts`), so that a field opens where the
 * finished math would be drawn. The rest is judgement by the key, where math and text both could come: a capital after
 * `(h : ` is more likely a type, and a `\` depends on the name, as it may be for `\ex` or `\R`. A wrong guess costs the
 * user a Ctrl+M or a Ctrl+L, so leave doubtful places as text.
 */
import { declarationsOf } from '../core/declarations.ts'
import { findMathPlaces, findMathRanges, isTermKind } from '../core/scanner.ts'
import { namesFor } from '../core/scope.ts'
import { BINARY, LOGIC, RELATION_OPS } from '../core/tree.ts'

/** Statements whose `:` is followed by a type rather than by math. */
const DEFINITIONS = new Set(['def', 'abbrev', 'instance'])
const STATEMENT = /^(example|theorem|lemma|def|abbrev|instance)$/
/** Lean's words that can follow a statement with no `:=` between them, as in `show a = b by simp`. None can be a name. */
export const ENDING_WORDS = ['by', 'from', 'at', 'with', 'then', 'generalizing']
/**
 * What hypotheses are nearly always called. To Lean, `(n : ℕ)` and `(h : n > 2)` are the same, so before the type is typed there's only
 * the name to go by. In the book and six other projects, it was right for about 97% of those whose type starts with a symbol.
 */
const HYPOTHESIS = /^(h|H|ih|IH)/
/** Symbols that start a statement, not a type, so that one opens math even where a `\` is left as text. */
export const STATEMENT_SYMBOL = /^[∀∃¬]$/
/** What math can't end with, so that more of it comes next. */
const UNFINISHED = new Set<string>([...Object.keys(BINARY), ...RELATION_OPS, ...Object.keys(LOGIC), '(', ',', '¬', '√'])

/**
 * Whether typing `key` at `pos` starts some math: for example, after `(h : ` or `calc`, or on the
 * next line of an unfinished expression. Returns where the expression starts, which is `pos` if
 * it's a new one, or null if this is a place for ordinary text.
 *
 * It works by seeing what the range scanner makes of the file with some math put in at `pos`.
 */
export function findSlot(text: string, pos: number, key: string): number | null {
  const lineEnd = text.indexOf('\n', pos)
  const after = text.slice(pos, lineEnd < 0 ? text.length : lineEnd)
  if (!/^\s*($|[)}\]⟩,;]|:=|--)/.test(after)) return null

  const at = pos + 1
  const probed = `${text.slice(0, pos)} ${key === '_' ? '_ = x' : 'x'} ${text.slice(pos)}`
  const range = findMathPlaces(probed, 'all').findLast((r) => r.start <= at && at < r.end)
  if (!range) return null
  if (/^\s*[,;]/.test(after) && !isTermKind(range.kind)) return null
  // Up to the key, from the start of its declaration, as nothing before that matters.
  const { start, declaration } = declarationsOf(probed).findLast((d) => d.start < at)!
  const before = declaration.tokens.filter((t) => t.start + start < at)

  if (range.start < at) {
    const isNewLine = text.slice(text.lastIndexOf('\n', pos - 1) + 1, pos).trim() === ''
    const last = before.at(-1)!.text
    if (!isNewLine || !canContinue(last, key)) return null
    // These can be in a type too, as in `ℕ →`, and a comma between values ends one.
    if (/^(→|->|,)$/.test(last)) {
      const isType = (range.kind === 'goal' && DEFINITIONS.has(before.findLast((t) => STATEMENT.test(t.text))!.text)) || !findMathRanges(probed).some((r) => r.start <= at && at < r.end)
      if (isType || (last === ',' && isTermKind(range.kind))) return null
    }
    return range.start
  }

  // After a step, `|` is more likely the next case of an `induction`.
  if (range.kind === 'calc' && key === '|') return before.at(-1)?.text === 'calc' ? pos : null
  if (range.kind === 'calc') return /[\p{L}\p{N}(\\_-]/u.test(key) ? pos : null
  // A type.
  if (range.kind === 'let') return null
  if (range.kind === 'condition') {
    // A letter could start a name, as in `by_cases h : `, unless it's already a number's.
    return /[\d(|\\∀∃¬-]/.test(key) || namesFor(text, pos, pos).get(key) === 'value' ? pos : null
  }
  // In `⟨…⟩`, most things are proofs, and `\` may be for another `⟨`.
  if (range.kind === 'item') return /[\d-]/.test(key) || namesFor(text, pos, pos).get(key) === 'value' ? pos : null
  if (isTermKind(range.kind)) {
    // After `use` or `set x :=`, a capital is more likely a set or a lemma, and an `h` a proof, unless it's already a number's or a function's name.
    const name = namesFor(text, pos, pos).get(key)
    return /[\d(|\\-]/.test(key) || name === 'value' || name === 'function' || (key !== 'h' && /\p{Ll}/u.test(key)) ? pos : null
  }
  if (range.kind === 'goal' && DEFINITIONS.has(before.findLast((t) => STATEMENT.test(t.text))!.text)) return null
  if (range.kind === 'hypothesis') {
    const words = before.map((t) => t.text)
    const bracket = innermostBracket(words)
    // `{x : …}` is nearly always followed by a type.
    if (words[bracket] !== '(') return null
    if (key === '\\' || STATEMENT_SYMBOL.test(key)) {
      // The arguments of a `def` are mostly values.
      const statement = words.findLastIndex((word) => STATEMENT.test(word))
      if (DEFINITIONS.has(words[statement]!) && !words.includes(':=', statement)) return null
      return key !== '\\' || HYPOTHESIS.test(words[bracket + 1]!) ? pos : null
    }
  }
  // Types, and predicates such as `Even n`, start with a capital or a symbol such as ℝ.
  const isVariable = /\p{Ll}/u.test(key) || namesFor(text, pos, pos).has(key)
  return isVariable || /[\d(|\\∀∃¬-]/.test(key) ? pos : null
}

/** Whether `key` carries on with math whose last token so far is `last`, rather than being what comes after it. */
export function canContinue(last: string, key: string): boolean {
  return (isUnfinishedAfter(last) ? /[\p{L}\p{N}(|\\∀∃¬{-]/u : /[-+*/^=≠<>≤≥∧∨]/).test(key)
}

/** Whether math whose last token is `last` can't be finished yet. */
export const isUnfinishedAfter = (last: string): boolean => UNFINISHED.has(last)

/**
 * Whether one of Lean's words ends the math before `pos`, if it's typed there after a space, as `by` does in `show a = b by simp`.
 * `typed` is the word, or how it starts. The scanner decides, so it's only where the finished math would end there.
 */
export function endsWithWord(text: string, pos: number, typed: string): boolean {
  const before = text.slice(0, pos).trimEnd()
  return ENDING_WORDS.some((word) => {
    if (!word.startsWith(typed)) return false
    const probed = `${before} ${word} ${text.slice(pos)}`
    return findMathPlaces(probed, 'all').some((r) => r.isRead && r.end === before.length)
  })
}

/** Whether the expression from `start` to `end`, which may be empty, is a value by itself, such as what `use` is given, so that a comma ends it. */
export function isValue(text: string, start: number, end: number): boolean {
  const probed = `${text.slice(0, start)} x ${text.slice(end)}`
  return findMathPlaces(probed, 'all').some((r) => isTermKind(r.kind) && r.start === start + 1)
}

/** The index of the bracket that's still open at the end, or -1. */
function innermostBracket(tokens: string[]): number {
  let depth = 0
  return tokens.findLastIndex((t) => {
    if (')}]⦄⟩'.includes(t)) depth++
    else if ('({[⦃⟨'.includes(t)) return depth-- === 0
    return false
  })
}
