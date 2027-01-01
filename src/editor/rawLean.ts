/**
 * When a math field should give way to plain Lean: once what's being typed can only be Lean that isn't drawn. The aim is that
 * everything typed is either drawn, or kept just as it was typed.
 *
 * It goes by the keys alone, so it can't tell what's written the same in both. `V(H)`, Mathlib's vertices of a graph, is a product here,
 * as `x(y)` has to be.
 */
import { FIELD_COMMANDS, INTEGRAL_PROBLEM, SYMBOLS } from '../core/fromLatex.ts'
import { KEYWORDS, UnsupportedError, parseExpr } from '../core/parser.ts'
import type { Names } from '../core/scope.ts'
import type { Expr } from '../core/tree.ts'
import { abbreviationSymbols, symbolStarting } from './abbreviations.ts'
import { ENDING_WORDS } from './slot.ts'
import { fieldSymbol, type Typed } from './typedKeys.ts'
import { ABBREVIATIONS, LEAN_COMMANDS } from './typing.ts'

const TYPES = ['Prop', 'Type', 'Sort']
/** Words that start something other than math. Those that end it are dealt with first (`endingWord`). */
const WORDS = [...KEYWORDS].filter((word) => !TYPES.includes(word) && !ENDING_WORDS.includes(word))
const AFTER_WORD = new RegExp(`(?<![\\p{L}\\p{N}_'.])(${WORDS.join('|')}) +$`, 'u')

/** The word at the end of `before`, with the space after it, if it's one that starts something other than math. */
export const lastWord = (before: string): string => AFTER_WORD.exec(before)?.[0] ?? ''

/**
 * Whether `before` is the `by` that starts a proof given to `use` or in `⟨…⟩`, now that `key` comes after it. Elsewhere `by` only ends math, so at the
 * start it's a product, if `b` and `y` are variables. At Enter it could be either, but the first thing given is rarely a proof.
 */
export const startsProof = (before: string, key: string, isFirst: boolean): boolean =>
  key === 'Enter' ? !isFirst && before.trim() === 'by' : /^\s*\(?by +$/.test(before) && /[\p{L}\p{N}_(⟨\\]/u.test(key)

/** Whether `key`, typed after `before`, makes something that a field can't hold. */
export function isOnlyLean(before: string, key: string, isInBrackets: boolean, names: () => Names): boolean {
  // `f[s]`, the image of a set, is only math: in Lean, it's `f '' s`. Lean's `a[i]` is an item of a list, and a function has none.
  if (key === '[') {
    const name = /(?<![\p{L}\p{N}_'.])([\p{L}_][\p{L}\p{N}_'₀-₉.]*)(⁻¹)?$/u.exec(before)?.[1]
    return name === undefined || names().get(name) !== 'function'
  }
  if (/[?@$";&~]/.test(key)) return true
  if (key === ':') return before.endsWith(':')
  // `x⁻¹ ^ 2` is (x⁻¹)², but the field would add to the exponent.
  if (key === '^') return /⁻¹\s*$/.test(before)
  // `G →* H` and `R →+* S`, the maps that keep a product or a sum.
  if ((key === '*' || key === '+') && before.endsWith('→')) return true
  // `l ++ m` joins lists.
  if (key === '/' || key === '+') return before.endsWith(key)
  if (key === '{') return before.endsWith('.')
  // `(R := ℝ)`. Otherwise `:=` ends the math, and any bracket that was never closed.
  if (key === '=') return isInBrackets && /\(\s*[\p{L}_][\p{L}\p{N}_'₀-₉]*\s*:$/u.test(before)
  // `s(a, b)`, for an unordered pair. A number times a pair is nothing.
  if (key === ',') {
    const name = /(?<![\p{L}\p{N}_'.])([\p{L}_][\p{L}\p{N}_'₀-₉]*)\([^()]*$/u.exec(before)?.[1]
    return name !== undefined && names().get(name) === 'value'
  }
  // With no spaces, `a <|b|` and `|a|> b` are more likely about absolute values.
  if (key === ' ') return / <\|$/.test(before) || (/ \|>$/.test(before) && before.split('|').length % 2 === 0)
  // `⌊x⌋₊.primesLE` isn't drawn, and the field would take the dot for a product.
  if (/[\p{L}_]/u.test(key) && /[⌋⌉]₊?\.$/.test(before)) return true
  return /[\p{L}\p{N}_(⟨|\\-]/u.test(key) && AFTER_WORD.test(before)
}

/**
 * Whether what's been typed has an integral as in a textbook, `∫_a^b f x` or `∫ f x dx`, which isn't Lean, so it can't be kept as it was
 * typed. If it can't be converted either, it has to stay as math, which says that it isn't saved.
 */
export const isTextbook = (typed: string): boolean => /∫⁻?[_^]|∫[^,∫]*[^\p{L}\p{N}_'.]d\p{L}[^,]*$/u.test(typed)

/** What puts each symbol in a field, for those of Lean's abbreviations that MathLive doesn't have. */
const LATEX = new Map<string, string>()
for (const [name, symbol] of SYMBOLS) if (!['frac', 'pmod', 'sqrt'].includes(name) && !LATEX.has(symbol)) LATEX.set(symbol, `\\${name}`)
LATEX.set('ϕ', LEAN_COMMANDS.varphi!)
LATEX.set('ϑ', LEAN_COMMANDS.vartheta!)
LATEX.set('→', '\\implies')
LATEX.set('‖', '\\Vert')
LATEX.set('ᶜ', '^{\\complement}')
LATEX.set('⁻¹', '^{-1}')

/** What puts `symbol` in a field, wherever it comes. */
export const latexOf = (symbol: string): string => LATEX.get(symbol)!

/** An arrow and what it's of, such as `↑x`, `↑(a + b)` or `↑⌊x⌋₊`. */
const COERCED = /[↑⇑]\s*([\p{L}\p{N}_'.₀-₉]+|\(([^()]|\([^()]*\))*\)|[⌊⌈][^⌊⌋⌈⌉]*[⌋⌉]₊?)$/u

/** The LaTeX for the symbol of one of Lean's abbreviations after `before`, or undefined if a field can't hold it there. */
export function latexFor(symbol: string, before: string): string | undefined {
  const digit = '₀₁₂₃₄₅₆₇₈₉'.indexOf(symbol)
  if (digit >= 0 && symbol.length === 1) return /[\p{L}_']$/u.test(before) ? `_{${digit}}` : undefined
  // In a field, a power after `f x` is of all of it, but Lean's `f x⁻¹` is f of x⁻¹.
  if (symbol === '⁻¹' && !isTextbook(before) && /(?<=[\p{L}\p{N}_')\]}⟩])\s+[^\s]*[\p{L}\p{N}_')\]}⟩]$|[\p{L}\p{N}_'#]\([^()]*\)$|#[^\s]*$/u.test(before)) return undefined
  // The same goes for `↑x`: Lean's `↑x⁻¹` is ↑(x⁻¹).
  if (symbol === '⁻¹' && !isTextbook(before) && COERCED.test(before)) return undefined
  // `⌊x⌋₊`.
  if (symbol === '₊') return /[⌋⌉]$/.test(before) ? '_{+}' : undefined
  return LATEX.get(symbol)
}

const fieldNames = [...SYMBOLS.keys(), ...Object.keys(ABBREVIATIONS), ...Object.keys(LEAN_COMMANDS), ...FIELD_COMMANDS]
const isFieldName = (name: string) => fieldNames.includes(name)
/** Whether `key` can be more of the field's own command `\name`. */
export const continuesName = (name: string, key: string) => fieldNames.some((n) => n.startsWith(name + key))
const abbreviations = Object.entries(abbreviationSymbols)
/** The same for Lean's abbreviations. A space ends them all. */
export const continuesAbbreviation = (name: string, key: string) => key.length === 1 && key !== ' ' && abbreviations.some(([a]) => a.startsWith(name + key))

/**
 * What to do about a key typed after `\name`, which comes after `before`:
 * - field: leave it to the field, as it's one of its own commands, or nobody's
 * - wait: it may still become a symbol that a field can hold
 * - lean: carry on as plain Lean
 * - or the symbol that the key finishes, and its LaTeX, to go in before the key
 */
export function commandKey(before: string, name: string, key: string): 'field' | 'wait' | 'lean' | { latex: string; symbol: string } {
  // Lean's set difference is a backslash by itself.
  if (name === '' && key === ' ') return { latex: '\\setminus', symbol: '\\' }
  if (key.length === 1 && key !== ' ') {
    const next = name + key
    if (/^[a-zA-Z]+$/.test(next) && fieldNames.some((n) => n.startsWith(next))) return 'field'
    const possible = abbreviations.filter(([a]) => a.startsWith(next))
    // A name of letters may yet be a slip, such as `\adn`, so it's only Lean once it's finished.
    if (possible.length > 0) return /^[a-zA-Z]+$/.test(next) || possible.some(([, symbol]) => latexFor(symbol, before) !== undefined) ? 'wait' : 'lean'
  }
  // Mathlib's `ℕ∞` is a name.
  if (fieldSymbol(name) === '∞' && before.endsWith('ℕ')) return 'lean'
  // Nothing is divided by a type, so it's someone's own notation, such as `a /ℚ n`.
  if (/\/\s*$/.test(before) && /^[ℕℤℚℝℂ]$/.test(fieldSymbol(name) ?? '')) return 'lean'
  const symbol = abbreviationSymbols[name]
  // As in `isOnlyLean`.
  if ((key === '*' || key === '+') && (symbol ?? fieldSymbol(name)) === '→') return 'lean'
  if (symbol === '⁻¹' && key === '^') return 'lean'
  if (isFieldName(name)) return 'field'
  if (symbol === undefined) {
    // Only the start of one, such as `\fo`. Not before a letter, which makes it another name, maybe one of MathLive's.
    const short = /^[a-zA-Z]$/.test(key) ? undefined : symbolStarting(name)
    const latex = short && latexFor(short, before)
    // The text finishes it as VS Code does, as `\ot` for ⊗.
    if (short !== undefined && !latex && !fieldNames.some((n) => n.startsWith(name))) return 'lean'
    return latex ? { latex, symbol: short } : 'field'
  }
  const latex = latexFor(symbol, before)
  return latex === undefined ? 'lean' : { latex, symbol }
}

/** Whether something without a Lean version is only unfinished, so should stay as it's drawn. */
export const isUnfinished = (problem: string) => problem === 'empty box' || problem === 'unmatched bracket' || problem.startsWith(INTEGRAL_PROBLEM)

/** What an expression means, as text, whatever brackets it has, and however its `↦` are spelled. */
export const meaningOf = (e: Expr): string =>
  JSON.stringify(e, (key, value: Expr) => {
    if (key === 'start' || key === 'end' || key === 'arrow') return undefined
    while (value?.kind === 'paren') value = value.body
    return value
  })

function parsed(text: string): string | null {
  try {
    return meaningOf(parseExpr(text))
  } catch (e) {
    if (e instanceof UnsupportedError) return null
    throw e
  }
}

const SPELLINGS: Record<string, string> = { '<=': '≤', '>=': '≥', '!=': '≠', '->': '→', '<->': '↔' }
/** The characters, whatever the spacing and spelling, and without an operator that isn't finished. Math that was typed as only MN allows has more in its Lean, such as a `*`. */
const characters = (text: string) => text.replace(/<->|->|[<>!]=/g, (s) => SPELLINGS[s]!).replace(/\s+/g, '').replace(/[.:*/]+$/, '')

/** The text for what's been typed: as it was, unless it was typed as math, such as `3ab`. Then it's the Lean of that. */
export function asLean({ before, after }: Typed, lean: Typed | null): Typed {
  // In a field, `!=` is ≠. In Lean, it's only for things such as `Bool`.
  // The space after `\u` is only what finished it.
  const typed = { before: before.replaceAll('!=', '≠').replace(/([↑⇑]) +(?=\S)/g, '$1'), after }
  if (!lean) return typed
  const text = typed.before + typed.after
  const converted = lean.before + lean.after
  if (characters(text) === characters(converted)) return typed
  const meaning = parsed(text)
  if (meaning !== null && meaning === parsed(converted)) return typed
  return { before: lean.before.trimEnd() + /\s*$/.exec(typed.before)![0], after: lean.after }
}
