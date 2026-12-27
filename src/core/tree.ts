/**
 * The expression tree. It mirrors how Lean parses the text, and keeps the user's brackets as
 * `paren` nodes so that they survive a round trip.
 */

/** `∘` is composition, `∩`, `∪` and `\\` are for sets, and `⊔` and `⊓` are a lattice's. */
export type BinaryOp = '+' | '-' | '*' | '/' | '%' | '^' | '∘' | '∩' | '∪' | '\\' | '⊔' | '⊓' | '•' | SetMapOp

/** The image `f '' s` and the preimage `f ⁻¹' s` of a set. They're drawn as f[s] and f⁻¹[s]. */
export const SET_MAP_OPS = ["''", "⁻¹'"] as const
export type SetMapOp = (typeof SET_MAP_OPS)[number]

/** Conversions to another type (`↑`), or to a function (`⇑`). */
export const COE_OPS = ['↑', '⇑'] as const
export type CoeOp = (typeof COE_OPS)[number]
/** Relations keep the spelling used in the source, so `<=` is not rewritten as `≤`. */
export const RELATION_OPS = ['=', '≠', '<', '>', '≤', '≥', '<=', '>=', '∈', '∉', '⊆', '⊈', '⊂', '∣', '≡'] as const
export type RelationOp = (typeof RELATION_OPS)[number]

/** `a ≡ b [ZMOD n]`: for integers, natural numbers, or anything with a `+` (PMOD). */
export const MOD_KINDS = ['ZMOD', 'MOD', 'PMOD'] as const
export type ModKind = (typeof MOD_KINDS)[number]

/** `∑'` and `∏'` are infinite. With a filter, as in `∑'[L] i, f i`, they aren't supported. */
export const BIG_OPS = ['∑', '∏', "∑'", "∏'", '⋃', '⋂'] as const
export type BigOp = (typeof BIG_OPS)[number]

/** `∫⁻` is Lebesgue's, for functions that are never negative. The others, such as `∮` and `⨍`, aren't supported. */
export const INTEGRAL_OPS = ['∫', '∫⁻'] as const
export type IntegralOp = (typeof INTEGRAL_OPS)[number]

/** Written straight after what they're of: a complement, and an inverse. */
export const MARKS = ['ᶜ', '⁻¹'] as const
export type Mark = (typeof MARKS)[number]

/** As with relations, `->` and `<->` keep their ASCII spelling. */
export type LogicOp = '∧' | '∨' | '→' | '->' | '↔' | '<->'

export const QUANTIFIER_OPS = ['∀', '∃', '∃!'] as const
export type QuantifierOp = (typeof QUANTIFIER_OPS)[number]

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
    /**
     * `∫ x in a..b, f x`, `∫ x in s, f x` or `∫ x, f x`, with one variable. The body runs on past `+`, unless a measure ends it,
     * as in `∫ x, f x ∂μ`.
     */
    | { kind: 'integral'; op: IntegralOp; binder: Binder; limits?: { from: Expr; to: Expr }; set?: Expr; body: Expr; measure?: Expr }
    /** `sᶜ` or `x⁻¹`. */
    | { kind: 'mark'; op: Mark; arg: Expr }
    /** `n !` or `(n + 1)!`. */
    | { kind: 'factorial'; arg: Expr }
    /** `#s`, the number of elements. */
    | { kind: 'card'; arg: Expr }
    /** `↑n` or `⇑f`. */
    | { kind: 'coe'; op: CoeOp; arg: Expr }
    /** `⌊x⌋` or `⌈x⌉`, or `⌊x⌋₊`, which is a natural number. */
    | { kind: 'round'; op: '⌊' | '⌈'; isNatural: boolean; body: Expr }
    /** `⟨a, b⟩`. */
    | { kind: 'anonymous'; items: Expr[] }
    /** `∀ x > 0, body`. The body runs on as far as it can, to the end or a closing bracket. */
    | { kind: 'quantifier'; op: QuantifierOp; binders: Binder[]; body: Expr }
    /** `fun x ↦ body`, with the arrow as it's spelled. The body runs on as for a quantifier. */
    | { kind: 'fun'; binders: Binder[]; arrow: '↦' | '=>'; body: Expr }
  )

/**
 * Lean's precedences, which `npm run test:syntax` checks against Lean. `prefix` is for `√x` and `#s`, whose argument must
 * be an `atom`. Lean would also take `√x` as a function's argument, but we give it brackets there.
 */
export const PREC = { iff: 20, implies: 25, or: 30, and: 35, not: 40, relation: 50, union: 60, integral: 60, add: 65, bigOp: 67, sup: 68, inf: 69, mul: 70, smul: 73, neg: 75, pow: 80, compose: 90, app: 1022, prefix: 1023, atom: 1024 } as const

/** An operator's own level, and the lowest that each side can have without brackets. */
export interface Levels {
  self: number
  left: number
  right: number
}
// Named as in Lean: `infix` doesn't group either way, so `s \ t \ u` isn't valid Lean.
const infixl = (self: number): Levels => ({ self, left: self, right: self + 1 })
const infixr = (self: number): Levels => ({ self, left: self + 1, right: self })
const infix = (self: number): Levels => ({ self, left: self + 1, right: self + 1 })

export const BINARY: Record<BinaryOp, Levels> = {
  '+': infixl(PREC.add),
  '-': infixl(PREC.add),
  '∪': infixl(PREC.add),
  '⊔': infixl(PREC.sup),
  '⊓': infixl(PREC.inf),
  '*': infixl(PREC.mul),
  '/': infixl(PREC.mul),
  '%': infixl(PREC.mul),
  '∩': infixl(PREC.mul),
  '\\': infix(PREC.mul),
  '•': infixr(PREC.smul),
  '^': infixr(PREC.pow),
  "''": infixr(PREC.pow),
  "⁻¹'": infixr(PREC.pow),
  '∘': infixr(PREC.compose),
}

export const LOGIC: Record<LogicOp, Levels> = {
  '∧': infixr(PREC.and),
  '∨': infixr(PREC.or),
  '→': infixr(PREC.implies),
  '->': infixr(PREC.implies),
  '↔': infix(PREC.iff),
  '<->': infix(PREC.iff),
}

/** The level of a big operator's body: `∑ i, f i * 2` takes in the `* 2`, and `⋃ i, s i ∪ t` the `∪ t`. */
export const bigOpPrec = (op: BigOp): number => (op === '⋃' || op === '⋂' ? PREC.union : PREC.bigOp)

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
    case 'mark':
    case 'factorial':
    case 'anonymous':
    case 'round':
    // But see `isTakenFrom`.
    case 'coe':
      return PREC.atom
    case 'card':
    case 'sqrt':
      return PREC.prefix
    case 'bigOp':
      return bigOpPrec(e.op)
    // With a measure, nothing after it can be more of the body: `∫ x, f x ∂μ + 1` is `(∫ x, f x ∂μ) + 1`.
    case 'integral':
      return e.measure ? PREC.bigOp : PREC.integral
    case 'app':
      return PREC.app
    case 'neg':
      return PREC.neg
    case 'binary':
      return BINARY[e.op].self
    case 'relation':
      return PREC.relation
    case 'logic':
      return LOGIC[e.op].self
    case 'not':
      return PREC.not
    // It can come last almost anywhere, as `lastPrec` says.
    case 'quantifier':
    // Lean lets it come last with no brackets, as in `f = fun x ↦ x`, but we always give it them, as it's drawn without the word `fun`.
    case 'fun':
      return 0
  }
}

/**
 * How far an expression's last part runs on: it takes in any operator after it that binds at least
 * this tightly. `∀ x, p` takes in everything (0), `¬p` takes in `= b` but not `∧ b` (40), and
 * `∑ i, f i` takes in `* 2` but not `+ 2` (67). A measure takes in `* 2` too (70). Parts that are printed in brackets don't count.
 */
export function openLevel(e: Expr): number {
  // These parts come last, so they're printed bare if `lastPrec` allows.
  const bare = (arg: Expr, minPrec: number) => (lastPrec(arg) >= minPrec ? openLevel(arg) : Infinity)
  switch (e.kind) {
    case 'quantifier':
    case 'fun':
      return 0
    case 'not':
      return Math.min(PREC.not, bare(e.arg, PREC.not))
    case 'bigOp':
      return Math.min(bigOpPrec(e.op), bare(e.body, bigOpPrec(e.op)))
    case 'integral':
      return e.measure ? Math.min(PREC.mul, bare(e.measure, PREC.mul)) : Math.min(PREC.integral, bare(e.body, PREC.integral))
    case 'neg':
      return Math.min(PREC.neg, bare(e.arg, PREC.neg))
    case 'binary':
      return bare(e.right, BINARY[e.op].right)
    case 'relation':
      return e.modulus ? Infinity : bare(e.right, PREC.relation + 1)
    case 'logic':
      return bare(e.right, LOGIC[e.op].right)
    default:
      return Infinity
  }
}

/**
 * The lowest level at which an expression can stand where nothing follows it. `¬`, `∀` and `∑` can
 * stand anywhere but in a function's argument, as in `a = ¬b` or `2 * ∑ i, f i`.
 */
export const lastPrec = (e: Expr): number =>
  e.kind === 'not' || e.kind === 'quantifier' || e.kind === 'bigOp' || e.kind === 'integral' ? PREC.app : precOf(e)

/** Whether a part needs brackets, if it must be at `minPrec` and `next` (as in `toLean`) follows. */
export const needsBrackets = (e: Expr, minPrec: number, next: number | 'last'): boolean =>
  next === 'last' ? lastPrec(e) < minPrec : precOf(e) < minPrec || openLevel(e) <= next

/** The places where the 2-D layout does the grouping: the level each needs, and the `next` that could follow. */
const BOXES = {
  top: { min: BINARY['/'].left, next: PREC.mul },
  bottom: { min: BINARY['/'].right, next: PREC.mul },
  exponent: { min: BINARY['^'].right, next: PREC.pow },
  root: { min: PREC.atom, next: PREC.app },
  /** The s of f[s], for `f '' s`. */
  image: { min: BINARY["''"].right, next: PREC.pow },
}
export type Box = keyof typeof BOXES

/** `-1`, whose brackets are always drawn in an exponent, as `x ^ (-1)` would look the same as `x⁻¹` without them. */
export const isMinusOne = (e: Expr): boolean => e.kind === 'neg' && e.arg.kind === 'num' && e.arg.text === '1'

/**
 * Whether Lean needs brackets around what's in a box, apart from any it has. If so, one pair is hidden when it's drawn and
 * added when it's typed, so `(x + 1) / 2` is drawn without brackets, and (x+1) over 2 is saved as `((x + 1)) / 2`.
 * Drawing and typing must both use this: otherwise brackets would be lost, and perhaps the grouping.
 */
export function boxNeedsBrackets(e: Expr, box: Box): boolean {
  const { min, next } = BOXES[box]
  if (e.kind !== 'paren') return needsBrackets(e, min, next)
  while (e.kind === 'paren') e = e.body
  if (box === 'exponent' && isMinusOne(e)) return false
  // Brackets needed only because of how far the last part runs on, as in `(-∑ i, f i) / 2`, are always drawn.
  return precOf(e) < min
}

/** Whether `e` needs brackets before something written straight after it: `↑n⁻¹` is ↑(n⁻¹) in Lean, and `↑n !` is ↑(n !). */
export const isTakenFrom = (e: Expr): boolean => e.kind === 'coe'

const withoutParens = (e: Expr): Expr => (e.kind === 'paren' ? withoutParens(e.body) : e)

/** The part that an expression ends with, if it has nothing after it, not even a bracket. */
function lastPart(e: Expr): Expr | undefined {
  switch (e.kind) {
    case 'neg':
    case 'not':
    case 'sqrt':
    case 'card':
    case 'coe':
      return e.arg
    case 'binary':
    case 'logic':
      return e.right
    case 'relation':
      return e.modulus ? undefined : e.right
    case 'bigOp':
    case 'quantifier':
    case 'fun':
      return e.body
    case 'integral':
      return e.measure ? undefined : e.body
    case 'app':
      return e.args.at(-1)
    default:
      return undefined
  }
}

/** Whether an expression ends with a `fun` that has no brackets, as in `f = fun x ↦ x`, so takes in whatever is written next. */
export function endsInFunction(e: Expr): boolean {
  for (let part: Expr | undefined = e; part; part = lastPart(part)) if (part.kind === 'fun') return true
  return false
}

/** Whether an expression ends with an integral that has no brackets, as in `a = ∫ x, f x`. In Lean, what's written next may be more of it. */
export function endsInIntegral(e: Expr): boolean {
  for (let part: Expr | undefined = e; part; part = lastPart(part)) if (part.kind === 'integral') return true
  return false
}

/**
 * Whether a factorial is written with a space, as in `n !`, since `n!` would be a name. Before some tokens, Lean then
 * takes the `!` as the start of an argument: `n ! - 1` is `n` applied to `!(-1)`. `(n + 1)! - 1` is all right.
 */
export function isSpacedFactorial(e: Expr): boolean {
  if (e.kind !== 'factorial') return false
  const { arg } = e
  // `(n !)!`, as the first one has brackets.
  if (arg.kind === 'factorial') return !isSpacedFactorial(arg)
  if (arg.kind === 'name') return /[\p{L}\p{N}_'!?]$/u.test(arg.text)
  return arg.kind === 'num' || arg.kind === 'hole' || arg.kind === 'field' || arg.kind === 'mark'
}

/** What comes after an expression, as far as `endNeedingBrackets` needs to know. */
export type Next = 'token' | '|' | '+' | '-' | '∂'

/**
 * The end of an expression, if it needs brackets because of the token after it, with any brackets it has. That's `n !` before
 * `-`, `!`, `|`, `‖`, `ᶜ` and another argument (and `^`, for the reader), and `|x|` before `|`, as `||` is Lean's "or". It's also
 * an integral with no measure before `+`, `-` or an outer integral's `∂`, which it would take in: its dx shows where it ends.
 * Before `*`, its brackets are drawn, as ∫ x dx 2 would be confusing.
 * As with boxes, drawing hides one pair and typing adds one, so both must use the same rules.
 */
export function endNeedingBrackets(e: Expr, next: Next): Expr | undefined {
  let canBeIntegral = next === '+' || next === '-' || next === '∂'
  for (let end: Expr | undefined = e; end; end = lastPart(end)) {
    const inside = withoutParens(end)
    if (canBeIntegral && inside.kind === 'integral' && !inside.measure) return end
    // Here an integral needs its brackets whatever comes next, as in `f (∫ x, g x)`, so they're drawn.
    if (['app', 'sqrt', 'card', 'coe'].includes(end.kind)) canBeIntegral = false
    if ((isSpacedFactorial(inside) && next !== '+' && next !== '∂') || (next === '|' && inside.kind === 'abs' && inside.delimiter === '|')) return end
  }
  return undefined
}

/** Whether all of what's between bars needs brackets, as it starts with a bar: `|(|x| - 1)|`. As above, for one pair. */
export function barsNeedBrackets(body: Expr): boolean {
  for (let e = withoutParens(body); ; ) {
    if (e.kind === 'abs') return e.delimiter === '|'
    if (e.kind === 'binary' || e.kind === 'relation' || e.kind === 'logic') e = e.left
    else if (e.kind === 'factorial' || e.kind === 'mark') e = e.arg
    else return false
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
