import { BINARY, LOGIC, PREC, barsNeedBrackets, bigOpPrec, endNeedingBrackets, isTakenFrom, needsBrackets, type Binder, type Expr, type Next } from './tree.ts'

/** Prints a tree as Lean in Mathlib style, adding brackets only where Lean needs them. */
export const toLean = (e: Expr): string => new Printer(false).print(e)

/** Prints a tree that was read from text with the brackets the text had, even where Lean would need more, as in `n ! - 1`. */
export const toLeanAsRead = (e: Expr): string => new Printer(true).print(e)

/** A side can be empty, as in `≤ 1` (a `gap`). */
const infix = (left: string, op: string, right: string) => [left, op, right].filter(Boolean).join(' ')

class Printer {
  private readonly isAsRead: boolean

  constructor(isAsRead: boolean) {
    this.isAsRead = isAsRead
  }

  print(e: Expr): string {
    switch (e.kind) {
      case 'num':
      case 'name':
        return e.text
      case 'hole':
        return '_'
      case 'gap':
        return ''
      case 'paren':
        return `(${this.print(e.body)})`
      case 'neg': {
        const arg = this.bracketed(e.arg, PREC.neg, 'last')
        // `--` would start a comment.
        return arg.startsWith('-') ? `- ${arg}` : `-${arg}`
      }
      case 'not':
        return `¬${this.bracketed(e.arg, PREC.not, 'last')}`
      case 'sqrt':
        return `√${this.bracketed(e.arg, PREC.atom)}`
      case 'abs': {
        if (this.isAsRead) {
          const body = this.print(e.body)
          // `||` is one token, Lean's "or".
          const pad = (side: string) => (e.delimiter === '|' && side === '|' ? ' ' : '')
          return `${e.delimiter}${pad(body[0]!)}${body}${pad(body.at(-1)!)}${e.delimiter}`
        }
        if (e.delimiter === '|' && e.body.kind !== 'paren' && barsNeedBrackets(e.body)) return `|(${this.print(e.body)})|`
        return `${e.delimiter}${this.print(this.before(e.delimiter === '|' ? '|' : 'token', e.body))}${e.delimiter}`
      }
      case 'tuple':
        return `(${e.items.map((part) => this.print(part)).join(', ')})`
      case 'typed':
        return `(${this.print(e.body)} : ${this.print(e.type)})`
      case 'field':
        return `${this.beforePostfix(e.obj)}.${e.name}`
      case 'set':
        return `{${e.items.map((part) => this.print(part)).join(', ')}}`
      case 'setOf':
        return `{${this.binder(e.binder)} | ${this.print(e.body)}}`
      case 'bigOp':
        return `${e.op} ${e.binders.map((b) => this.binder(b)).join(' ')}, ${this.bracketed(e.body, bigOpPrec(e.op), 'last')}`
      case 'integral': {
        const range = e.limits ? ` in ${this.print(e.limits.from)}..${this.print(e.limits.to)}` : e.set ? ` in ${this.print(e.set)}` : ''
        const body = this.bracketed(e.measure ? this.before('∂', e.body) : e.body, PREC.integral, 'last')
        return `${e.op} ${this.binder(e.binder)}${range}, ${body}${e.measure ? ` ∂${this.bracketed(e.measure, PREC.mul, 'last')}` : ''}`
      }
      case 'binary': {
        const prec = BINARY[e.op]
        const left = e.op === '+' || e.op === '-' ? this.before(e.op, e.left) : e.op === '^' ? this.before('token', e.left) : e.left
        return infix(this.bracketed(left, prec.left, prec.self), e.op, this.bracketed(e.right, prec.right, 'last'))
      }
      case 'relation': {
        const text = infix(this.bracketed(e.left, PREC.relation, PREC.relation), e.op, this.bracketed(e.right, PREC.relation + 1, 'last'))
        return e.modulus ? `${text} [${e.modulus.kind} ${this.print(e.modulus.n)}]` : text
      }
      case 'mark':
        return `${this.beforePostfix(this.before('token', e.arg))}${e.op}`
      case 'factorial': {
        // `n!` would be a name.
        const arg = this.beforePostfix(this.before('token', e.arg))
        return /[\p{L}\p{N}_'!?]$/u.test(arg) ? `${arg} !` : `${arg}!`
      }
      case 'card':
        return `#${this.bracketed(e.arg, PREC.atom)}`
      case 'coe':
        return `${e.op}${this.bracketed(e.arg, PREC.atom)}`
      case 'round':
        return `${e.op}${this.print(e.body)}${e.op === '⌊' ? '⌋' : '⌉'}${e.isNatural ? '₊' : ''}`
      case 'anonymous':
        return `⟨${e.items.map((part) => this.print(part)).join(', ')}⟩`
      case 'logic': {
        const prec = LOGIC[e.op]
        return infix(this.bracketed(e.left, prec.left, prec.self), e.op, this.bracketed(e.right, prec.right, 'last'))
      }
      case 'app':
        return [e.fn, ...e.args.map((arg, i) => (i < e.args.length - 1 ? this.before('token', arg) : arg))].map((part) => this.bracketed(part, PREC.atom)).join(' ')
      case 'quantifier':
        return `${e.op} ${e.binders.map((b) => this.binder(b)).join(' ')}, ${this.print(e.body)}`
      case 'fun':
        return `fun ${e.binders.map((b) => this.binder(b)).join(' ')} ${e.arrow} ${this.print(e.body)}`
    }
  }

  /** Puts brackets around the end of `e` if it needs them before `next`. */
  private before(next: Next, e: Expr): Expr {
    if (this.isAsRead) return e
    const end = endNeedingBrackets(e, next)
    // Something that already ends with a bracket, or will, is all right.
    if (!end || end.kind === 'paren' || (end.kind !== 'integral' && !this.print(e).endsWith(end.kind === 'abs' ? '|' : ' !'))) return e
    const replace = (part: Expr): Expr => {
      if (part === end) return { kind: 'paren', body: end, start: end.start, end: end.end }
      switch (part.kind) {
        case 'neg':
        case 'not':
        case 'sqrt':
        case 'card':
        case 'coe':
          return { ...part, arg: replace(part.arg) }
        case 'binary':
        case 'logic':
        case 'relation':
          return { ...part, right: replace(part.right) }
        case 'bigOp':
        case 'integral':
        case 'quantifier':
        case 'fun':
          return { ...part, body: replace(part.body) }
        case 'app':
          return { ...part, args: [...part.args.slice(0, -1), replace(part.args.at(-1)!)] }
        default:
          return part
      }
    }
    return replace(e)
  }

  /** For what a `⁻¹`, `!` or `.symm` comes straight after. */
  private beforePostfix(e: Expr): string {
    return isTakenFrom(e) && !this.isAsRead ? `(${this.print(e)})` : this.bracketed(e, PREC.atom)
  }

  private binder(b: Binder): string {
    let text = b.names.map((part) => this.print(part)).join(' ')
    if (b.type) text += ` : ${this.print(b.type)}`
    if (b.predicate) text += ` ${b.predicate.op} ${this.print(b.predicate.bound)}`
    return b.bracketed ? `(${text})` : text
  }

  /**
   * `next` is the precedence of the operator that follows, if any, or `last` if nothing does. Something
   * follows a part that runs on, such as `∀ x, p x`, only if it can't take in what follows.
   */
  private bracketed(e: Expr, minPrec: number, next: number | 'last' = PREC.atom): string {
    if (this.isAsRead && e.kind === 'fun') return this.print(e)
    return needsBrackets(e, minPrec, next) ? `(${this.print(e)})` : this.print(e)
  }
}
