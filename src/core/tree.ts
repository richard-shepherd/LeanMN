/**
 * The expression tree. It mirrors how Lean parses the text, and keeps the user's brackets as
 * `paren` nodes so that they survive a round trip.
 */

/** `∘` is composition, and `∩`, `∪` and `\\` are for sets. */
export type BinaryOp = '+' | '-' | '*' | '/' | '^' | '∘' | '∩' | '∪' | '\\'
/** Relations keep the spelling used in the source, so `<=` is not rewritten as `≤`. */
export type RelationOp = '=' | '≠' | '<' | '>' | '≤' | '≥' | '<=' | '>=' | '∈' | '∉' | '⊆' | '⊂' | '∣'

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
    | { kind: 'relation'; op: RelationOp; left: Expr; right: Expr }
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
    /** `∀ x > 0, body`. The body runs on as far as it can, to the end or a closing bracket. */
    | { kind: 'quantifier'; op: QuantifierOp; binders: Binder[]; body: Expr }
  )

/** Lean's precedences. A left-grouping operator needs its right operand one level higher. */
export const PREC = { iff: 20, implies: 25, or: 30, and: 35, not: 40, relation: 50, add: 65, mul: 70, neg: 75, pow: 75, compose: 90, sqrt: 100, app: 1022, atom: 1024 } as const

export function binaryPrec(op: BinaryOp): { self: number; left: number; right: number } {
  if (op === '^') return { self: PREC.pow, left: PREC.pow + 1, right: PREC.pow }
  if (op === '∘') return { self: PREC.compose, left: PREC.compose + 1, right: PREC.compose }
  const self = op === '+' || op === '-' || op === '∪' ? PREC.add : PREC.mul
  return { self, left: self, right: self + 1 }
}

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
      return PREC.atom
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
    // `∀` can be anything's operand except a function's argument, but see `isOpenEnded`.
    case 'quantifier':
      return PREC.app
  }
}

/**
 * Whether an expression ends with a `∀` or `∃` whose body would take in anything after it, so that
 * it needs brackets unless it comes last. Parts that are printed in brackets don't count.
 */
export function isOpenEnded(e: Expr): boolean {
  switch (e.kind) {
    case 'quantifier':
      return true
    case 'not':
      return precOf(e.arg) >= PREC.not && isOpenEnded(e.arg)
    case 'neg':
      return precOf(e.arg) >= PREC.neg && isOpenEnded(e.arg)
    case 'sqrt':
      return precOf(e.arg) >= PREC.sqrt && isOpenEnded(e.arg)
    case 'binary':
    case 'relation':
    case 'logic': {
      const right = e.kind === 'binary' ? binaryPrec(e.op).right : e.kind === 'relation' ? PREC.relation + 1 : logicPrec(e.op).right
      return precOf(e.right) >= right && isOpenEnded(e.right)
    }
    default:
      return false
  }
}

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
