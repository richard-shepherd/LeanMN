import { tokenize, type Token } from './lexer.ts'
import {
  BINDER_PREDICATES,
  PREC,
  binaryPrec,
  logicPrec,
  type BinaryOp,
  type Binder,
  type Expr,
  type LogicOp,
  type QuantifierOp,
  type RelationOp,
} from './tree.ts'

/** Thrown for anything outside the supported subset. Callers leave such text unrendered. */
export class UnsupportedError extends Error {}

/** Words that are never variable or function names. */
export const KEYWORDS = new Set(
  `at by calc do else example exact extends finally for forall from fun have if in instance let match
   mut nomatch obtain open return show sorry suffices then theorem lemma def abbrev Prop Type Sort
   termination_by try unless using where with`.split(/\s+/),
)

const RELATIONS = new Set<string>(['=', '≠', '<', '>', '≤', '≥', '<=', '>=', '∈', '∉', '⊆', '⊂', '∣'] satisfies RelationOp[])
const BINARY = new Set<string>(['+', '-', '*', '/', '^'] satisfies BinaryOp[])
const LOGIC = new Set<string>(['∧', '∨', '→', '->', '↔', '<->'] satisfies LogicOp[])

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

const isOperator = (t: Token | undefined) => t?.kind === 'sym' && (RELATIONS.has(t.text) || BINARY.has(t.text) || LOGIC.has(t.text))

/** Parses tokens as one complete expression. Node positions are the tokens' own offsets. */
export function parseTokens(tokens: Token[], { partial = false }: ParseOptions = {}): Expr {
  // Comments aren't part of the tree, so an expression containing one couldn't round-trip.
  if (tokens.some((t, i) => i > 0 && t.afterComment)) throw new UnsupportedError('comment inside expression')

  let pos = 0
  const isSym = (text: string) => tokens[pos]?.kind === 'sym' && tokens[pos]!.text === text

  const fail = (): never => {
    const t = tokens[pos]
    throw new UnsupportedError(t ? `unexpected '${t.text}'` : 'unexpected end of expression')
  }

  /** A number, name, `_` or bracketed expression; null if the next token doesn't start one. */
  function atom(): Expr | null {
    const t = tokens[pos]
    if (!t) return null
    const { start, end, text } = t
    if (t.kind === 'num') {
      pos++
      return { kind: 'num', text, start, end }
    }
    if (t.kind === 'ident' && !KEYWORDS.has(text)) {
      pos++
      return text === '_' ? { kind: 'hole', start, end } : { kind: 'name', text, start, end }
    }
    if (isSym('(')) {
      pos++
      const body = logic(0)
      if (!isSym(')')) fail()
      return { kind: 'paren', body, start, end: tokens[pos++]!.end }
    }
    return null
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
    for (let arg = atom(); arg; arg = atom()) args.push(arg)
    if (args.length === 0) return fn
    // `4 n` is an application as far as Lean's grammar goes, but it never means anything useful.
    if (fn.kind !== 'name') throw new UnsupportedError('only named functions can be applied')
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
      if (t?.kind !== 'sym' || !BINARY.has(t.text)) return left
      const op = t.text as BinaryOp
      const prec = binaryPrec(op)
      if (prec.self < minPrec) return left
      pos++
      const right = arithmetic(prec.right)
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
    }
    return left
  }

  /** Logic operators, of which `∧` binds most tightly, then `∨`, `→` and `↔`. */
  function logic(minPrec: number): Expr {
    let left = proposition()
    for (;;) {
      const t = tokens[pos]
      if (t?.kind !== 'sym' || !LOGIC.has(t.text)) return left
      const op = t.text as LogicOp
      const prec = logicPrec(op)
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
    const names: Expr[] = []
    for (let name = boundName(); name; name = boundName()) names.push(name)
    if (names.length === 0) fail()
    const binder: Binder = { start, end: names.at(-1)!.end, names, bracketed: false }
    if (isSym(':')) {
      pos++
      binder.type = logic(0)
      binder.end = binder.type.end
    } else if (names.length === 1 && tokens[pos]?.kind === 'sym' && BINDER_PREDICATES.has(tokens[pos]!.text)) {
      const op = tokens[pos++]!.text
      const bound = arithmetic(0)
      binder.predicate = { op, bound }
      binder.end = bound.end
    }
    return binder
  }

  const result = logic(0)
  if (pos < tokens.length) fail()
  return result
}
