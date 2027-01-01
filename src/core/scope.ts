/**
 * What the names in a Lean file are, as far as its syntax shows. `fromLatex.ts` needs this for typed math: `ab` is `a * b` if both
 * are variables, and `f(x)` is `f (x)` if `f` is a function, but `f * (x)` if it's a number.
 *
 * It only sees declarations in this file, in the usual forms, and knows only the usual number types. It doesn't know
 * where a `·` block ends, so names last until the next statement. Only a name that was already known, and that a `fun`, `∀` or `∃`
 * uses for its own, gets its kind back after that ends (`bound`). A name it doesn't know is `unknown`, or missing. Lean isn't asked, as the answer is needed at each key.
 */
import { tokenize, type Token } from './lexer.ts'
import { KEYWORDS } from './parser.ts'
import { STATEMENTS, declarationsOf, type Declaration, type Placed } from './declarations.ts'

/**
 * What's known about a name: a number, a function, or a hypothesis. `unknown` is for names that
 * are declared, but whose type isn't given or isn't one of the usual ones.
 */
export type NameKind = 'value' | 'function' | 'proof' | 'unknown'
export type Names = ReadonlyMap<string, NameKind>

/**
 * What a name is, if it's known. Nothing in a file declares `π`, the number, so it's one unless it's declared as something else, or the math
 * already applies it, as in `π F` for a bundle, or `π ⌊x⌋₊` for counting primes (`addNames`).
 */
export const kindOf = (names: Names, name: string): NameKind | undefined => names.get(name) ?? (name === 'π' ? 'value' : undefined)

const NUMBER_TYPES = new Set(['ℕ', 'ℤ', 'ℚ', 'ℝ', 'ℂ', 'ℝ≥0', 'ℝ≥0∞', 'ℚ≥0'])
const PROOF_SYMBOLS = new Set(['=', '≠', '<', '>', '≤', '≥', '<=', '>=', '∧', '∨', '¬', '∣', '∈', '↔'])
const OPENERS = new Set(['(', '{', '[', '⦃', '⟨'])
const CLOSERS = new Set([')', '}', ']', '⦄', '⟩'])
/** Tactics followed by the names or patterns they introduce. */
const INTRODUCERS = new Set(['intro', 'intros', 'rintro', 'obtain'])
/** What can come just before binders in brackets, besides a statement and its name. */
const BINDER_STARTS = new Set(['∀', '∃', '!', 'fun', 'λ', 'variable'])

/**
 * Keeps track of the names declared in a Lean file, by visiting its tokens in order. Like the
 * range scanner, it only goes by the syntax. Names last until the next statement, except those
 * from `variable` and `def`.
 */
export class Scope {
  names = new Map<string, NameKind>()
  /** Those from `variable` and `def`. */
  readonly lasting: Map<string, NameKind>
  private isLasting = false
  /** How many brackets are open, and the column of the last line's first token. */
  private depth = 0
  private indent = 0
  /** What names were before a `fun`, `∀` or `∃` used them for its own, and where that started. */
  private hidden: { name: string; kind: NameKind; depth: number; indent: number }[] = []
  private readonly tokens: Token[]

  /** `lasting` has the names from before `tokens`, if they start with a statement. */
  constructor(tokens: Token[], lasting: Names = new Map()) {
    this.tokens = tokens
    this.lasting = new Map(lasting)
  }

  visit(i: number) {
    const { kind, text, col, firstOnLine } = this.tokens[i]!
    if (firstOnLine) {
      this.indent = col
      this.unhide((h) => h.depth === this.depth && col <= h.indent)
    }
    if (kind === 'sym') {
      if (OPENERS.has(text)) this.depth++
      else if (CLOSERS.has(text)) {
        this.depth--
        this.unhide((h) => h.depth > this.depth)
      }
      if ((text === '(' || text === '{' || text === '⦃') && this.isBinderPlace(i)) this.group(i + 1, 'must have a type')
      else if (text === '∀' || text === '∃' || text === 'λ') this.bound(i + 1)
      return
    }
    if (kind !== 'ident') return
    if (firstOnLine && col === 0) this.isLasting = text === 'variable'
    if (STATEMENTS.has(text)) {
      this.isLasting = false
      this.hidden = []
      this.depth = 0
      this.names = new Map(this.lasting)
      if (text === 'def' || text === 'abbrev') this.definition(i + 1)
    } else if (text === 'have') this.declareName(i + 1, 'proof')
    else if (text === 'let' || text === 'set') this.declareName(i + 1, this.typeAfter(i + 2))
    else if (text === 'fun') this.bound(i + 1)
    else if (INTRODUCERS.has(text)) this.pattern(i + 1)
  }

  private is = (i: number, text: string) => this.tokens[i]?.text === text

  /**
   * Whether a bracket at `i` holds binders, as in `theorem t (a b : ℕ)` or `∀ (x : ℝ)`, rather than
   * a term with its type, as in `(gcd a b : ℕ) ∣ c`. Goes back over any binders before it.
   */
  private isBinderPlace(i: number): boolean {
    let j = i - 1
    while (CLOSERS.has(this.tokens[j]?.text ?? '')) {
      let depth = 0
      for (; j >= 0; j--) {
        const { text } = this.tokens[j]!
        if (CLOSERS.has(text)) depth++
        else if (OPENERS.has(text) && --depth === 0) break
      }
      j--
    }
    const before = this.tokens[j]
    if (!before) return false
    if (BINDER_STARTS.has(before.text) || STATEMENTS.has(before.text)) return true
    // The name being declared.
    return before.kind === 'ident' && STATEMENTS.has(this.tokens[j - 1]?.text ?? '')
  }

  private isName(i: number): boolean {
    const token = this.tokens[i]
    return token?.kind === 'ident' && !KEYWORDS.has(token.text) && token.text !== '_' && token.text !== 'rfl'
  }

  private declareName(i: number, kind: NameKind) {
    if (!this.isName(i)) return
    this.names.set(this.tokens[i]!.text, kind)
    if (this.isLasting) this.lasting.set(this.tokens[i]!.text, kind)
  }

  /** The names after a `fun`, `∀` or `∃`, which are only its own. Those in brackets, as in `fun (x : ℝ) ↦`, aren't dealt with here. */
  private bound(from: number) {
    for (let i = from; this.isName(i); i++) {
      const name = this.tokens[i]!.text
      const kind = this.names.get(name)
      if (kind !== undefined) this.hidden.push({ name, kind, depth: this.depth, indent: this.indent })
    }
    this.group(from)
  }

  /** The latest first, so that a name hidden twice gets its first meaning back. */
  private unhide(isOver: (hidden: { depth: number; indent: number }) => boolean) {
    while (this.hidden.length > 0 && isOver(this.hidden.at(-1)!)) {
      const { name, kind } = this.hidden.pop()!
      this.names.set(name, kind)
    }
  }

  /** Names that share a type, such as `a b : ℝ`. */
  private group(from: number, type?: 'must have a type') {
    let end = from
    while (this.tokens[end]?.kind === 'ident' && !KEYWORDS.has(this.tokens[end]!.text)) end++
    if (type && !this.is(end, ':')) return
    const kind = this.typeAfter(end)
    for (let i = from; i < end; i++) this.declareName(i, kind)
  }

  private pattern(from: number) {
    for (let i = from; this.isName(i) || ['(', '⟨', '⟩', ',', '_', 'rfl', '|'].includes(this.tokens[i]?.text ?? ''); i++) {
      if (i > from && this.tokens[i]!.firstOnLine) return
      if (this.is(i, '(')) {
        // `rintro (x : ℝ) y`.
        this.group(i + 1, 'must have a type')
        for (let depth = 0; i < this.tokens.length; i++) {
          const { text } = this.tokens[i]!
          if (OPENERS.has(text)) depth++
          else if (CLOSERS.has(text) && --depth === 0) break
        }
        continue
      }
      this.declareName(i, 'unknown')
    }
  }

  private definition(i: number) {
    if (!this.isName(i)) return
    const hasArguments = OPENERS.has(this.tokens[i + 1]?.text ?? '')
    const type = this.typeAfter(i + 1)
    // `def commProb : ℚ` may have arguments from `variable (M)`, as in `commProb M`.
    const kind = hasArguments ? 'function' : type === 'value' ? 'unknown' : type
    this.lasting.set(this.tokens[i]!.text, kind)
    this.names.set(this.tokens[i]!.text, kind)
  }

  /** The kind of name that the type after the `:` at `colon` gives. */
  private typeAfter(colon: number): NameKind {
    if (!this.is(colon, ':')) return 'unknown'
    let depth = 0
    let end = colon + 1
    for (; end < this.tokens.length; end++) {
      const { text } = this.tokens[end]!
      if (OPENERS.has(text)) depth++
      else if (CLOSERS.has(text) && --depth < 0) break
      else if (depth === 0 && (text === ':=' || text === ',' || text === '=>' || text === '↦')) break
    }
    const type = this.tokens.slice(colon + 1, end).map((t) => t.text)
    if (type.some((text) => PROOF_SYMBOLS.has(text))) return 'proof'
    if (type.includes('→')) return 'function'
    return type.length === 1 && NUMBER_TYPES.has(type[0]!) ? 'value' : 'unknown'
  }
}

/** Finds something in a declaration that depends on the names from before it too, and keeps it until either changes. */
export function keptInScope<T>(find: (declaration: Declaration, before: Names) => T): (declaration: Declaration, before: Names) => T {
  const found = new WeakMap<Declaration, { before: Names; value: T }>()
  return (declaration, before) => {
    let known = found.get(declaration)
    if (!known || !isSame(known.before, before)) found.set(declaration, (known = { before, value: find(declaration, before) }))
    return known.value
  }
}
const isSame = (a: Names, b: Names) => a === b || (a.size === b.size && [...a].every(([name, kind]) => b.get(name) === kind))

const lastingAfter = keptInScope(({ tokens }, before): Names => {
  const scope = new Scope(tokens, before)
  tokens.forEach((_, i) => scope.visit(i))
  return isSame(scope.lasting, before) ? before : scope.lasting
})

/** The declarations of `text`, each with the names from before it, from `variable` and `def`. */
export function declarationsInScope(text: string): (Placed & { before: Names })[] {
  let before: Names = new Map()
  return declarationsOf(text).map((placed) => {
    const found = { ...placed, before }
    before = lastingAfter(placed.declaration, before)
    return found
  })
}

/**
 * The names that can be used in the expression at `start` to `end`. As well as the declared ones,
 * these are the names that it already contains, so that editing `a * b` can't turn it into `ab`. `isLean` is false if it
 * may have been typed as math, where `n (k + 1)` is a product. In Lean, it shows that `n` is a function, whatever we took it for.
 */
export function namesFor(text: string, start: number, end: number, isLean = true): Names {
  const all = declarationsInScope(text)
  const own = Math.max(0, all.findLastIndex((d) => d.start < start))
  const { declaration, start: from, before } = all[own]!
  const scope = new Scope(declaration.tokens, before)
  declaration.tokens.forEach((t, i) => t.start + from < start && scope.visit(i))
  const within: Token[] = []
  for (let i = own; i < all.length && all[i]!.start < end; i++) {
    const { declaration, start: from } = all[i]!
    within.push(...declaration.tokens.filter((t) => t.start + from >= start && t.start + from < end))
  }
  return addNames(new Map(scope.names), within, isLean)
}

/**
 * The names for math in a comment at `pos`, which now contains `lean`. A comment that isn't
 * inside a proof is usually about the statement after it.
 */
export function namesInComment(text: string, pos: number, lean: string): Names {
  const tokens = tokenize(text)
  const scope = new Scope(tokens)
  let i = 0
  for (; i < tokens.length && tokens[i]!.start < pos; i++) scope.visit(i)
  if (tokens[i]?.firstOnLine && tokens[i]!.col === 0) {
    for (; i < tokens.length && tokens[i]!.text !== ':='; i++) scope.visit(i)
  }
  return addNames(new Map(scope.names), tokenize(lean))
}

/**
 * `names`, with those that `binders` declares too, which is what comes after a `∀`, `∃` or `∑`, such as `a b : ℝ` or `x ∈ s`. If their
 * type doesn't show what they are, what's already known is kept: that may come from how the math uses them (`addNames`).
 */
export function withBinders(names: Names, binders: string): Names {
  const tokens = tokenize(`∀ ${binders}`)
  const scope = new Scope(tokens)
  tokens.forEach((_, i) => scope.visit(i))
  const all = new Map(names)
  for (const [name, kind] of scope.names) {
    const known = names.get(name) ?? 'proof'
    const isKept = (kind === 'unknown' && known !== 'proof') || (kind === 'value' && known === 'function')
    if (!isKept) all.set(name, kind)
  }
  return all
}

/**
 * Symbols that can only start an argument. They matter for `π` alone, as any other name that isn't a number can be applied to what follows a
 * space. `|` isn't here, as in `|π|` it's the end.
 */
const ARGUMENT_STARTS = new Set(['⌊', '⌈', '⟨', '{', '√', '↑', '⇑', '∅'])

/** In `Names`, shows that the math already has the image or preimage of a set, so that f[s] is one, whatever f is. */
export const HAS_IMAGES = "''"

function addNames(names: Map<string, NameKind>, tokens: Token[], isLean = false): Names {
  if (tokens.some((t) => t.text === "''" || t.text === "⁻¹'")) names.set(HAS_IMAGES, 'function')
  /** Functions that are also multiplied by something in brackets. */
  const factors = new Set<string>()
  /** Whether this is among the names after `∀`, `∃` or `fun`, as in `∃ x y z,`, where `x` isn't applied to `y`. */
  let isBinding = false
  for (let i = 0; i < tokens.length; i++) {
    const { kind, text: name } = tokens[i]!
    if (name === '∀' || name === '∃' || name === 'fun') isBinding = true
    else if (kind === 'sym' && name !== '(' && name !== '!') isBinding = false
    if (kind !== 'ident' || KEYWORDS.has(name) || name === '_') continue
    const next = tokens[i + 1]
    const previous = tokens[i - 1]
    // The `p` of `coeff p a` is only an argument.
    const isArgument = previous && !previous.firstOnLine === !tokens[i]!.firstOnLine && (previous.kind === 'num' || (previous.kind === 'ident' && !KEYWORDS.has(previous.text)) || (CLOSERS.has(previous.text) && previous.end < tokens[i]!.start))
    const isApplied =
      !isBinding && !isArgument && next && (next.kind === 'num' || next.text === '(' || (name === 'π' && ARGUMENT_STARTS.has(next.text)) || (next.kind === 'ident' && !KEYWORDS.has(next.text)))
    const known = names.get(name)
    // `3ab` typed as text is a product, so `ab` isn't a name.
    if (known === undefined && /^\p{L}{2,}$/u.test(name) && [...name].every((letter) => (names.get(letter) ?? 'proof') !== 'proof')) continue
    if (isApplied && (isLean || known !== 'value') && !factors.has(name)) names.set(name, 'function')
    // A product of functions, `f * (g + h)`, is drawn just like f applied to g + h.
    else if (known === 'function' && next?.text === '*' && tokens[i + 2]?.text === '(') {
      names.set(name, 'unknown')
      factors.add(name)
    }
    else if (known === undefined || known === 'proof') names.set(name, (known === undefined && kindOf(names, name)) || 'unknown')
  }
  return names
}

/**
 * Every name declared anywhere in the file, for math that isn't in one place, such as a search. A name
 * declared as a number anywhere counts as a number, so that `2n` is `2 * n` if `n` is one somewhere.
 */
export function namesInFile(text: string): Names {
  const tokens = tokenize(text)
  const scope = new Scope(tokens)
  const all = new Map<string, NameKind>()
  for (let i = 0; i < tokens.length; i++) {
    scope.visit(i)
    for (const [name, kind] of scope.names) if (all.get(name) !== 'value') all.set(name, kind)
  }
  return all
}
