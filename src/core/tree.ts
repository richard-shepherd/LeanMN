/**
 * The expression tree. It mirrors how Lean parses the text, and keeps the user's brackets as
 * `paren` nodes so that they survive a round trip.
 */

/** `∘` is composition, `∩`, `∪` and `\\` are for sets, and `⊔` and `⊓` are a lattice's. */
export type BinaryOp = '+' | '-' | '*' | '/' | '%' | '^' | '∘' | '∩' | '∪' | '\\' | '⊔' | '⊓'
/** Relations keep the spelling used in the source, so `<=` is not rewritten as `≤`. */
export type RelationOp = '=' | '≠' | '<' | '>' | '≤' | '≥' | '<=' | '>=' | '∈' | '∉' | '⊆' | '⊂' | '∣' | '≡'

/** `a ≡ b [ZMOD n]`: for integers, natural numbers, or anything with a `+` (PMOD). */
export type ModKind = 'ZMOD' | 'MOD' | 'PMOD'

export type BigOp = '∑' | '∏' | '⋃' | '⋂'

/** As with relations, `->` and `<->` keep their ASCII spelling. */
export type LogicOp = '∧' | '∨' | '→' | '->' | '↔' | '<->'

export type QuantifierOp = '∀' | '∃' | '∃!'

/** What can follow a bound name instead of a type, as in `∀ ε > 0,`. */
export const BINDER_PREDICATES = new Set(['>', '<', '≥', '≤', '≠', '∈', '∉', '⊆', '⊂'])

/** One group of names after `∀` or `∃`: `a b`, `a b : α`, `(a b : α)` or `x > 0`. */
export interface Binder {
  start: number
  end: number
  names: Expr[]
  /** Whether the group is in brackets, as in `(a b : α)`. */
  bracketed: boolean
  type?: Expr
  predicate?: { op: string; bound: Expr }
}

/** Offsets of the node in the source text. */
interface Span {
  start: number
  end: number
}

export type Expr = Span &
  (
    | { kind: 'num'; text: string }
    | { kind: 'name'; text: string }
    /** `_`, the carried-over left-hand side of a calc step. */
    | { kind: 'hole' }
    /** Nothing, where an operator at the start or end of math in a comment lacks a side, as in `≤ 1`. */
    | { kind: 'gap' }
    | { kind: 'paren'; body: Expr }
    | { kind: 'neg'; arg: Expr }
    | { kind: 'binary'; op: BinaryOp; left: Expr; right: Expr }
    /** Only `≡` has a `modulus`, which it must have. */
    | { kind: 'relation'; op: RelationOp; left: Expr; right: Expr; modulus?: { kind: ModKind; n: Expr } }
    | { kind: 'logic'; op: LogicOp; left: Expr; right: Expr }
    | { kind: 'app'; fn: Expr; args: Expr[] }
    | { kind: 'not'; arg: Expr }
    /** `|x|` or `‖x‖`. */
    | { kind: 'abs'; delimiter: '|' | '‖'; body: Expr }
    | { kind: 'sqrt'; arg: Expr }
    /** `(a, b)`. */
    | { kind: 'tuple'; items: Expr[] }
    /** `(n : ℝ)`. */
    | { kind: 'typed'; body: Expr; type: Expr }
    /** `(f x).symm`. A field of a name, as in `x.symm`, is part of the name. */
    | { kind: 'field'; obj: Expr; name: string }
    /** `{a, b}`. */
    | { kind: 'set'; items: Expr[] }
    /** `{x : ℤ | p x}` or `{x ∈ s | p x}`. */
    | { kind: 'setOf'; binder: Binder; body: Expr }
    /** `∑ i ∈ s, f i`. The body runs on as far as `*`, but not `+`. */
    | { kind: 'bigOp'; op: BigOp; binders: Binder[]; body: Expr }
    /** `sᶜ`. */
    | { kind: 'compl'; arg: Expr }
    /** `n !` or `(n + 1)!`. */
    | { kind: 'factorial'; arg: Expr }
    /** `#s`, the number of elements. */
    | { kind: 'card'; arg: Expr }
    /** `⟨a, b⟩`. */
    | { kind: 'anonymous'; items: Expr[] }
    /** `∀ x > 0, body`. The body runs on as far as it can, to the end or a closing bracket. */
    | { kind: 'quantifier'; op: QuantifierOp; binders: Binder[]; body: Expr }
  )

/** Lean's precedences. A left-grouping operator needs its right operand one level higher. */
export const PREC = { iff: 20, implies: 25, or: 30, and: 35, not: 40, relation: 50, union: 60, add: 65, bigOp: 67, sup: 68, inf: 69, mul: 70, neg: 75, pow: 75, compose: 90, sqrt: 100, app: 1022, atom: 1024 } as const

export function binaryPrec(op: BinaryOp): { self: number; left: number; right: number } {
  if (op === '^') return { self: PREC.pow, left: PREC.pow + 1, right: PREC.pow }
  if (op === '∘') return { self: PREC.compose, left: PREC.compose + 1, right: PREC.compose }
  const self = op === '+' || op === '-' || op === '∪' ? PREC.add : op === '⊔' ? PREC.sup : op === '⊓' ? PREC.inf : PREC.mul
  return { self, left: self, right: self + 1 }
}

/** The level of a big operator's body: `∑ i, f i * 2` takes in the `* 2`, and `⋃ i, s i ∪ t` the `∪ t`. */
export const bigOpPrec = (op: BigOp): number => (op === '∑' || op === '∏' ? PREC.bigOp : PREC.union)

/**
 * The precedence of a logic operator, and those its operands need. `↔` doesn't group either way,
 * so `a ↔ b ↔ c` isn't valid Lean; the others group to the right.
 */
export function logicPrec(op: LogicOp): { self: number; left: number; right: number } {
  const self = { '∧': PREC.and, '∨': PREC.or, '→': PREC.implies, '->': PREC.implies, '↔': PREC.iff, '<->': PREC.iff }[op]
  return { self, left: self + 1, right: op === '↔' || op === '<->' ? self + 1 : self }
}

/** How tightly an expression holds together, i.e. the highest level it can appear at unbracketed. */
export function precOf(e: Expr): number {
  switch (e.kind) {
    case 'num':
    case 'name':
    case 'hole':
    case 'gap':
    case 'paren':
    case 'abs':
    case 'tuple':
    case 'typed':
    case 'field':
    case 'set':
    case 'setOf':
      return PREC.atom
    case 'compl':
    case 'factorial':
    case 'card':
    case 'anonymous':
      return PREC.atom
    case 'bigOp':
      return bigOpPrec(e.op)
    case 'sqrt':
      return PREC.sqrt
    case 'app':
      return PREC.app
    case 'neg':
      return PREC.neg
    case 'binary':
      return binaryPrec(e.op).self
    case 'relation':
      return PREC.relation
    case 'logic':
      return logicPrec(e.op).self
    case 'not':
      return PREC.not
    // It can come last almost anywhere, as `lastPrec` says.
    case 'quantifier':
      return 0
  }
}

/**
 * How far an expression's last part runs on: it takes in any operator after it that binds at least
 * this tightly. `∀ x, p` takes in everything (0), `¬p` takes in `= b` but not `∧ b` (40), and
 * `∑ i, f i` takes in `* 2` but not `+ 2` (67). Parts that are printed in brackets don't count.
 */
export function openLevel(e: Expr): number {
  // These parts come last, so they're printed bare if `lastPrec` allows.
  const bare = (arg: Expr, minPrec: number) => (lastPrec(arg) >= minPrec ? openLevel(arg) : Infinity)
  switch (e.kind) {
    case 'quantifier':
      return 0
    case 'not':
      return Math.min(PREC.not, bare(e.arg, PREC.not))
    case 'bigOp':
      return Math.min(bigOpPrec(e.op), bare(e.body, bigOpPrec(e.op)))
    case 'neg':
      return Math.min(PREC.neg, bare(e.arg, PREC.neg))
    case 'sqrt':
      return Math.min(PREC.sqrt, bare(e.arg, PREC.sqrt))
    case 'binary':
      return bare(e.right, binaryPrec(e.op).right)
    case 'relation':
      return e.modulus ? Infinity : bare(e.right, PREC.relation + 1)
    case 'logic':
      return bare(e.right, logicPrec(e.op).right)
    default:
      return Infinity
  }
}

/**
 * The lowest level at which an expression can stand where nothing follows it. `¬`, `∀` and `∑` can
 * stand anywhere but in a function's argument, as in `a = ¬b` or `2 * ∑ i, f i`.
 */
export const lastPrec = (e: Expr): number =>
  e.kind === 'not' || e.kind === 'quantifier' || e.kind === 'bigOp' ? PREC.app : precOf(e)

/** Whether a part needs brackets, if it must be at `minPrec` and `next` (as in `toLean`) follows. */
export const needsBrackets = (e: Expr, minPrec: number, next: number | 'last'): boolean =>
  next === 'last' ? lastPrec(e) < minPrec : precOf(e) < minPrec || openLevel(e) <= next

/** Whether an expression is a statement, something that can be true or false, rather than a number or a type. */
export function isStatement(e: Expr): boolean {
  switch (e.kind) {
    case 'relation':
    case 'not':
    case 'quantifier':
      return true
    case 'paren':
      return isStatement(e.body)
    case 'logic':
      // `ℕ → ℕ` is a type.
      return e.op === '→' || e.op === '->' ? isStatement(e.left) || isStatement(e.right) : true
    default:
      return false
  }
}
