/**
 * Parses one math expression (tokens from `lexer.ts`) into a tree (`tree.ts`), for drawing.
 *
 * It must group things as Lean does, so the levels come from `tree.ts`, which `npm run test:syntax` checks against Lean. It doesn't
 * decide what's valid: `a = b = c` or `x ^ -1` parses, as it can be drawn as written, and Lean reports it. But anything Lean would
 * read differently from how it would look, such as `√f x`, must fail, as must anything not supported (`UnsupportedError`).
 * It then stays as text.
 */
import { hasBase, tokenize, type Token } from './lexer.ts'
import {
  BIG_OPS,
  BINARY,
  BINDER_PREDICATES,
  COE_OPS,
  INTEGRAL_OPS,
  LOGIC,
  MARKS,
  MOD_KINDS as MOD_KIND_LIST,
  PREC,
  RELATION_OPS,
  bigOpPrec,
  type BinaryOp,
  type Binder,
  type Expr,
  type IntegralOp,
  type LogicOp,
  type Mark,
  type ModKind,
  type QuantifierOp,
  type RelationOp,
} from './tree.ts'

/** Thrown for anything outside the supported subset. Callers leave such text unrendered. */
export class UnsupportedError extends Error {
  /** Where in the text the parser stopped, if it was at a token. */
  readonly at: number | undefined

  constructor(message: string, at?: number) {
    super(message)
    this.at = at
  }
}

/** Words that are never variable or function names. */
export const KEYWORDS = new Set(
  `at by calc do else example exact extends finally for forall from fun have haveI if in instance let letI match
   mut nomatch obtain open return show sorry suffices then theorem lemma def abbrev Prop Type Sort
   termination_by try unless using where with`.split(/\s+/),
)

const RELATIONS = new Set<string>(RELATION_OPS)
const MOD_KINDS = new Set<string>(MOD_KIND_LIST)
/** Symbols that are names in their own right. */
export const SYMBOL_NAMES = new Set(['∞', '⊤', '⊥', '∅'])
/** Mathlib's angles, `∠ A B C`, and those with a direction, `∡ A B C`. To Lean, each is just a function's name. */
const ANGLES = new Set(['∠', '∡'])

export const isRelation = (t: Token | undefined) => t?.kind === 'sym' && RELATIONS.has(t.text)

export interface ParseOptions {
  /**
   * Allows an operator with nothing on one side, at the start or the end, as in `≤ 1` or `n ^ 2 +`.
   * The missing side is a `gap`. For comments, where math is prose, not something Lean checks.
   */
  partial?: boolean
}

export function parseExpr(text: string, options: ParseOptions = {}): Expr {
  return parseTokens(tokenize(text), options)
}

const isOperator = (t: Token | undefined) => t?.kind === 'sym' && (RELATIONS.has(t.text) || t.text in BINARY || t.text in LOGIC)

/** Parses tokens as one complete expression. Node positions are the tokens' own offsets. */
export function parseTokens(tokens: Token[], { partial = false }: ParseOptions = {}): Expr {
  // Comments aren't part of the tree, so an expression containing one couldn't round-trip.
  if (tokens.some((t, i) => i > 0 && t.afterComment)) throw new UnsupportedError('comment inside expression')

  let pos = 0
  const isSym = (text: string) => tokens[pos]?.kind === 'sym' && tokens[pos]!.text === text

  const fail = (): never => {
    const t = tokens[pos]
    throw new UnsupportedError(t ? `unexpected '${t.text}'` : 'unexpected end of expression', t?.start)
  }

  const isMark = () => tokens[pos]?.kind === 'sym' && (MARKS as readonly string[]).includes(tokens[pos]!.text)

  /** An atom, with any `ᶜ` or `⁻¹` written straight after it, or a `!` for a factorial. */
  function atom(isArgument = false): Expr | null {
    let e = plainAtom(isArgument)
    for (;;) {
      if (!e) return e
      if (isMark() && tokens[pos]!.start === e.end) e = { kind: 'mark', op: tokens[pos]!.text as Mark, arg: e, start: e.start, end: tokens[pos++]!.end }
      // Not `![a, b]`, a vector.
      else if (isSym('!') && tokens[pos + 1]?.text !== '[') {
        const mark = tokens[pos++]!
        // Lean takes a `!` after a space as the start of an argument here: `n ! - 1` is `n` applied to `!(-1)`.
        if (mark.start > e.end && (isSym('-') || (isMark() && tokens[pos]!.start === mark.end))) fail()
        e = { kind: 'factorial', arg: e, start: e.start, end: mark.end }
      }
      else return e
    }
  }

  /**
   * A number, name, `_`, bracketed expression, `|x|`, `√x`, `#s`, `∑ i, x` or `∫ x, f x`; null if the next token doesn't start one.
   * As a function's argument, the last five aren't read. The `|` could as well be closing a `|x|`. Lean does take `f √x`,
   * but we don't draw it.
   */
  function plainAtom(isArgument: boolean): Expr | null {
    const t = tokens[pos]
    if (!t) return null
    const { start, end, text } = t
    if (t.kind === 'num') {
      // `1e5`: typed as MN, it would be a product. And a `_` would be a subscript.
      if (!/^\d+(\.\d+)?$/.test(text) && !(hasBase(text) && !text.includes('_'))) fail()
      pos++
      return { kind: 'num', text, start, end }
    }
    if (t.kind === 'ident' && !KEYWORDS.has(text)) {
      pos++
      return text === '_' ? { kind: 'hole', start, end } : { kind: 'name', text, start, end }
    }
    if (text === 'fun') return lambda()
    if (t.kind !== 'sym') return null
    if (SYMBOL_NAMES.has(text) || ANGLES.has(text)) {
      pos++
      return { kind: 'name', text, start, end }
    }
    if (text === '(') return fields(bracketed())
    if (text === '{') return braces()
    if (text === '⟨') {
      pos++
      const items = [logic(0)]
      while (isSym(',')) {
        pos++
        items.push(logic(0))
      }
      if (!isSym('⟩')) fail()
      return { kind: 'anonymous', items, start, end: tokens[pos++]!.end }
    }
    const coe = COE_OPS.find((o) => o === text)
    if (coe) {
      pos++
      // `↑n⁻¹` is ↑(n⁻¹), and `↑f x` is (↑f) x.
      const arg = atom() ?? fail()
      return { kind: 'coe', op: coe, arg, start, end: arg.end }
    }
    if (text === '⌊' || text === '⌈') {
      pos++
      const body = logic(0)
      const close = text === '⌊' ? '⌋' : '⌉'
      const isNatural = isSym(`${close}₊`)
      if (!isNatural && !isSym(close)) fail()
      return { kind: 'round', op: text, isNatural, body, start, end: tokens[pos++]!.end }
    }
    if (isArgument) return null
    if (text === '|' || text === '‖') {
      pos++
      const body = logic(0)
      if (!isSym(text)) fail()
      return { kind: 'abs', delimiter: text, body, start, end: tokens[pos++]!.end }
    }
    if (text === '#') {
      pos++
      const arg = atom(true) ?? fail()
      return { kind: 'card', arg, start, end: arg.end }
    }
    if (text === '√') {
      pos++
      // `√f x` is `(√f) x`, which then fails as `√f` can't be applied.
      const arg = atom() ?? fail()
      return { kind: 'sqrt', arg, start, end: arg.end }
    }
    const op = BIG_OPS.find((o) => o === text)
    if (op) {
      pos++
      const binders = binderList()
      if (!isSym(',')) fail()
      pos++
      // `∑ i, f i + 1` is `(∑ i, f i) + 1`.
      const body = arithmetic(bigOpPrec(op))
      return { kind: 'bigOp', op, binders, body, start, end: body.end }
    }
    const integralOp = INTEGRAL_OPS.find((o) => o === text)
    if (integralOp) return integral(integralOp)
    return null
  }

  /** `∫ x in a..b, f x`, `∫ x in s, f x`, `∫ x, f x` or `∫ x : ℝ, f x`, with or without `∂μ`. */
  function integral(op: IntegralOp): Expr {
    const { start } = tokens[pos++]!
    const binders = binderList()
    const [binder] = binders
    if (binders.length > 1 || binder!.names.length > 1 || binder!.predicate) fail()
    let limits: { from: Expr; to: Expr } | undefined
    let set: Expr | undefined
    if (tokens[pos]?.text === 'in') {
      pos++
      const from = logic(0)
      // Mathlib has no `∫⁻ x in a..b`.
      if (op === '∫' && isSym('..')) {
        pos++
        limits = { from, to: logic(0) }
      } else {
        // `∫ s in (s : Set ℝ), f s` would look like `∫ (s : Set ℝ), f s`.
        if (from.kind === 'typed' && from.body.kind === 'name' && from.body.text === (binder!.names[0] as { text?: string }).text) fail()
        set = from
      }
    }
    if (!isSym(',')) fail()
    pos++
    const body = arithmetic(PREC.integral)
    let measure: Expr | undefined
    if (isSym('∂')) {
      pos++
      measure = arithmetic(PREC.mul)
    }
    return { kind: 'integral', op, binder: binder!, ...(limits && { limits }), ...(set && { set }), body, ...(measure && { measure }), start, end: (measure ?? body).end }
  }

  /** `fun x y ↦ e`, `fun x : T ↦ e` or `fun (x : T) y ↦ e`. Patterns, as in `fun (x, y) ↦ e`, aren't supported. */
  function lambda(): Expr {
    const { start } = tokens[pos++]!
    const binders: Binder[] = []
    while (!isSym('↦') && !isSym('=>')) {
      if (isSym('(')) {
        const open = tokens[pos++]!.start
        const names = typedNames(open)
        if (!names.type || !isSym(')')) fail()
        binders.push({ ...names, bracketed: true, end: tokens[pos++]!.end })
      } else {
        binders.push(typedNames(tokens[pos]?.start ?? 0))
        if (binders.at(-1)!.type) break
      }
    }
    if (binders.length === 0 || (!isSym('↦') && !isSym('=>'))) fail()
    const arrow = tokens[pos++]!.text as '↦' | '=>'
    const body = logic(0)
    return { kind: 'fun', binders, arrow, body, start, end: body.end }
  }

  /** `(a)`, `(a, b)` or `(a : T)`. */
  function bracketed(): Expr {
    const { start } = tokens[pos++]!
    const body = logic(0)
    if (isSym(',')) {
      const items = [body]
      while (isSym(',')) {
        pos++
        items.push(logic(0))
      }
      if (!isSym(')')) fail()
      return { kind: 'tuple', items, start, end: tokens[pos++]!.end }
    }
    if (isSym(':')) {
      pos++
      const type = logic(0)
      if (!isSym(')')) fail()
      return { kind: 'typed', body, type, start, end: tokens[pos++]!.end }
    }
    if (!isSym(')')) fail()
    return { kind: 'paren', body, start, end: tokens[pos++]!.end }
  }

  /** `(f x).symm`: a field written straight after the closing bracket. */
  function fields(e: Expr): Expr {
    while (isSym('.') && tokens[pos]!.start === e.end && tokens[pos + 1]?.kind === 'ident' && tokens[pos + 1]!.start === tokens[pos]!.end) {
      const name = tokens[pos + 1]!
      pos += 2
      e = { kind: 'field', obj: e, name: name.text, start: e.start, end: name.end }
    }
    return e
  }

  /** `{a, b}`, `{x | p x}`, `{x : T | p x}` or `{x ∈ s | p x}`. */
  function braces(): Expr {
    const { start } = tokens[pos++]!
    const before = pos
    try {
      const binder = binderGroup(tokens[pos]?.start ?? 0)
      if (isSym('|')) {
        pos++
        const body = logic(0)
        if (!isSym('}')) fail()
        return { kind: 'setOf', binder, body, start, end: tokens[pos++]!.end }
      }
    } catch (e) {
      if (!(e instanceof UnsupportedError)) throw e
    }
    pos = before
    const items = [logic(0)]
    while (isSym(',')) {
      pos++
      items.push(logic(0))
    }
    if (!isSym('}')) fail()
    return { kind: 'set', items, start, end: tokens[pos++]!.end }
  }

  /** The missing side of an operator at the start or the end, if that's allowed here. */
  function gap(): Expr | null {
    if (!partial) return null
    if (pos === 0 && isOperator(tokens[0])) return { kind: 'gap', start: tokens[0]!.start, end: tokens[0]!.start }
    const last = tokens[pos - 1]
    if (pos === tokens.length && isOperator(last)) return { kind: 'gap', start: last!.end, end: last!.end }
    return null
  }

  function application(): Expr {
    const fn = atom() ?? gap() ?? fail()
    const args: Expr[] = []
    for (let arg = atom(true); arg; arg = atom(true)) args.push(arg)
    if (args.length === 0) return fn
    // `4 n` is an application as far as Lean's grammar goes, but it never means anything useful.
    // `(f ∘ g) x` too.
    if ((fn.kind !== 'name' && fn.kind !== 'field' && fn.kind !== 'paren' && fn.kind !== 'coe') || (fn.kind === 'name' && SYMBOL_NAMES.has(fn.text))) throw new UnsupportedError('only named functions can be applied')
    return { kind: 'app', fn, args, start: fn.start, end: args.at(-1)!.end }
  }

  /** Parses arithmetic whose operators all bind at least as tightly as `minPrec`. */
  function arithmetic(minPrec: number): Expr {
    let left: Expr
    if (isSym('-') && minPrec <= PREC.neg) {
      const { start } = tokens[pos++]!
      const arg = arithmetic(PREC.neg)
      left = { kind: 'neg', arg, start, end: arg.end }
    } else {
      left = application()
    }
    for (;;) {
      const t = tokens[pos]
      if (t?.kind !== 'sym' || !(t.text in BINARY)) return left
      const op = t.text as BinaryOp
      const prec = BINARY[op]
      if (prec.self < minPrec) return left
      pos++
      // Lean refuses `x ^ -1`, but it can be drawn as written.
      const right = arithmetic(op === '^' && isSym('-') ? PREC.neg : prec.right)
      left = { kind: 'binary', op, left, right, start: left.start, end: right.end }
    }
  }

  /**
   * Accepts chains such as `a < b < c`, where the relation on the left has no `paren` around it.
   * They aren't valid Lean, but can be drawn faithfully, so it's left to Lean to say so.
   */
  function relation(): Expr {
    let left = arithmetic(0)
    while (isRelation(tokens[pos])) {
      const op = tokens[pos++]!.text as RelationOp
      const right = arithmetic(0)
      left = { kind: 'relation', op, left, right, start: left.start, end: right.end }
      if (op === '≡') {
        // `a ≡ b [ZMOD n]`.
        if (!isSym('[') || tokens[pos + 1]?.kind !== 'ident' || !MOD_KINDS.has(tokens[pos + 1]!.text)) fail()
        const kind = tokens[pos + 1]!.text as ModKind
        pos += 2
        const n = logic(0)
        if (!isSym(']')) fail()
        left = { ...left, modulus: { kind, n }, end: tokens[pos++]!.end }
      }
    }
    return left
  }

  /** Logic operators, of which `∧` binds most tightly, then `∨`, `→` and `↔`. */
  function logic(minPrec: number): Expr {
    let left = proposition()
    for (;;) {
      const t = tokens[pos]
      if (t?.kind !== 'sym' || !(t.text in LOGIC)) return left
      const op = t.text as LogicOp
      const prec = LOGIC[op]
      if (prec.self < minPrec) return left
      pos++
      const right = logic(prec.right)
      left = { kind: 'logic', op, left, right, start: left.start, end: right.end }
    }
  }

  /** A relation, or a statement starting with `¬`, `∀` or `∃`. */
  function proposition(): Expr {
    const t = tokens[pos]
    if (t?.kind !== 'sym') return relation()
    if (t.text === '¬') {
      pos++
      // `¬a = b ∧ c` is `(¬(a = b)) ∧ c`.
      const arg = logic(PREC.not)
      return { kind: 'not', arg, start: t.start, end: arg.end }
    }
    if (t.text === '∀' || t.text === '∃') {
      pos++
      let op: QuantifierOp = t.text
      if (op === '∃' && isSym('!') && tokens[pos]!.start === t.end) {
        op = '∃!'
        pos++
      }
      const binders = binderList()
      if (!isSym(',')) fail()
      pos++
      const body = logic(0)
      return { kind: 'quantifier', op, binders, body, start: t.start, end: body.end }
    }
    return relation()
  }

  /** A name a binder can introduce. */
  function boundName(): Expr | null {
    const t = tokens[pos]
    if (t?.kind !== 'ident' || KEYWORDS.has(t.text) || t.text.includes('.')) return null
    pos++
    return t.text === '_' ? { kind: 'hole', start: t.start, end: t.end } : { kind: 'name', text: t.text, start: t.start, end: t.end }
  }

  /** `a b`, `a b : α`, `x > 0`, or one or more `(a b : α)`. */
  function binderList(): Binder[] {
    if (isSym('(')) {
      const binders: Binder[] = []
      while (isSym('(')) {
        const { start } = tokens[pos++]!
        const binder = binderGroup(start)
        if (!isSym(')')) fail()
        binders.push({ ...binder, bracketed: true, end: tokens[pos++]!.end })
      }
      return binders
    }
    return [binderGroup(tokens[pos]?.start ?? 0)]
  }

  function binderGroup(start: number): Binder {
    const binder = typedNames(start)
    if (!binder.type && binder.names.length === 1 && tokens[pos]?.kind === 'sym' && BINDER_PREDICATES.has(tokens[pos]!.text)) {
      const op = tokens[pos++]!.text
      const bound = arithmetic(0)
      binder.predicate = { op, bound }
      binder.end = bound.end
    }
    return binder
  }

  /** `a b` or `a b : α`. */
  function typedNames(start: number): Binder {
    const names: Expr[] = []
    for (let name = boundName(); name; name = boundName()) names.push(name)
    if (names.length === 0) fail()
    const binder: Binder = { start, end: names.at(-1)!.end, names, bracketed: false }
    if (isSym(':')) {
      pos++
      binder.type = logic(0)
      binder.end = binder.type.end
    }
    return binder
  }

  const result = logic(0)
  if (pos < tokens.length) fail()
  return result
}
