import { PREC, bigOpPrec, binaryPrec, logicPrec, needsBrackets, type Binder, type Expr } from './tree.ts'

/** Prints a tree as Lean in Mathlib style, adding brackets only where precedence needs them. */
export function toLean(e: Expr): string {
  switch (e.kind) {
    case 'num':
    case 'name':
      return e.text
    case 'hole':
      return '_'
    case 'gap':
      return ''
    case 'paren':
      return `(${toLean(e.body)})`
    case 'neg': {
      const arg = bracketed(e.arg, PREC.neg, 'last')
      // `--` would start a comment.
      return arg.startsWith('-') ? `- ${arg}` : `-${arg}`
    }
    case 'not':
      return `¬${bracketed(e.arg, PREC.not, 'last')}`
    case 'sqrt':
      return `√${bracketed(e.arg, PREC.sqrt, 'last')}`
    case 'abs': {
      const body = toLean(e.body)
      // `||` is one token, Lean's "or".
      const pad = (side: string) => (e.delimiter === '|' && side === '|' ? ' ' : '')
      return `${e.delimiter}${pad(body[0]!)}${body}${pad(body.at(-1)!)}${e.delimiter}`
    }
    case 'tuple':
      return `(${e.items.map(toLean).join(', ')})`
    case 'typed':
      return `(${toLean(e.body)} : ${toLean(e.type)})`
    case 'field':
      return `${bracketed(e.obj, PREC.atom)}.${e.name}`
    case 'set':
      return `{${e.items.map(toLean).join(', ')}}`
    case 'setOf':
      return `{${binderLean(e.binder)} | ${toLean(e.body)}}`
    case 'bigOp':
      return `${e.op} ${e.binders.map(binderLean).join(' ')}, ${bracketed(e.body, bigOpPrec(e.op), 'last')}`
    case 'binary': {
      const prec = binaryPrec(e.op)
      return infix(bracketed(e.left, prec.left, prec.self), e.op, bracketed(e.right, prec.right, 'last'))
    }
    case 'relation': {
      const text = infix(bracketed(e.left, PREC.relation, PREC.relation), e.op, bracketed(e.right, PREC.relation + 1, 'last'))
      return e.modulus ? `${text} [${e.modulus.kind} ${toLean(e.modulus.n)}]` : text
    }
    case 'compl':
      return `${bracketed(e.arg, PREC.atom)}ᶜ`
    case 'factorial': {
      // `n!` would be a name.
      const arg = bracketed(e.arg, PREC.atom)
      return /[\p{L}\p{N}_'!?]$/u.test(arg) ? `${arg} !` : `${arg}!`
    }
    case 'card':
      return `#${bracketed(e.arg, PREC.atom)}`
    case 'anonymous':
      return `⟨${e.items.map(toLean).join(', ')}⟩`
    case 'logic': {
      const prec = logicPrec(e.op)
      return infix(bracketed(e.left, prec.left, prec.self), e.op, bracketed(e.right, prec.right, 'last'))
    }
    case 'app':
      return [e.fn, ...e.args].map((part) => bracketed(part, PREC.atom)).join(' ')
    case 'quantifier':
      return `${e.op} ${e.binders.map(binderLean).join(' ')}, ${toLean(e.body)}`
  }
}

function binderLean(b: Binder): string {
  let text = b.names.map(toLean).join(' ')
  if (b.type) text += ` : ${toLean(b.type)}`
  if (b.predicate) text += ` ${b.predicate.op} ${toLean(b.predicate.bound)}`
  return b.bracketed ? `(${text})` : text
}

/** A side can be empty, as in `≤ 1` (a `gap`). */
const infix = (left: string, op: string, right: string) => [left, op, right].filter(Boolean).join(' ')

/**
 * `next` is the precedence of the operator that follows, if any, or `last` if nothing does. Something
 * follows a part that runs on, such as `∀ x, p x`, only if it can't take in what follows.
 */
function bracketed(e: Expr, minPrec: number, next: number | 'last' = PREC.atom): string {
  return needsBrackets(e, minPrec, next) ? `(${toLean(e)})` : toLean(e)
}
