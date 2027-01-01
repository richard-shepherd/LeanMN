/**
 * Expressions for checking the converters: every way of putting one kind of expression directly inside another, and
 * random ones that go deeper. Used by `roundTrip.test.ts`, and by `scripts/syntaxCheck.ts`, which has Lean check them.
 * They only have to be grammatical: what the names are, and whether the types fit, makes no difference.
 */
import { HAS_IMAGES, type Names } from '../src/core/scope.ts'
import { BIG_OPS, BINARY, COE_OPS, INTEGRAL_OPS, LOGIC, MARKS, PREC, QUANTIFIER_OPS, RELATION_OPS, precOf, type BinaryOp, type Binder, type Expr, type LogicOp } from '../src/core/tree.ts'

/** `Omit` on each member of a union. */
type Node<E = Expr> = E extends Expr ? Omit<E, 'start' | 'end'> : never
const at = (node: Node): Expr => ({ ...node, start: 0, end: 0 }) as Expr

/** Random numbers that are the same each time for the same seed (mulberry32). */
export function randomFrom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

export const NAMES: Names = new Map([...[...'abcnxyistpq'].map((name) => [name, 'value'] as const), ['f', 'function'], [HAS_IMAGES, 'function']])

const name = (text: string) => at({ kind: 'name', text })
const binder = (text: string, rest: Partial<Binder> = {}): Binder => ({ start: 0, end: 0, names: [name(text)], bracketed: false, ...rest })

/** Statements can't be operands of arithmetic, nor numbers of logic. */
type Sort = 'number' | 'statement'
interface Construct {
  label: string
  gives: Sort
  takes: Sort[]
  make: (...parts: Expr[]) => Expr
}

const number = (label: string, count: number, make: Construct['make']): Construct => ({ label, gives: 'number', takes: Array(count).fill('number'), make })

// All of `tree.ts`'s, so that a new one is checked. Other spellings of an operator only convert back with `matchSpelling`.
const isMainSpelling = (op: string) => !['<=', '>=', '->', '<->'].includes(op)
const BINARY_OPS = Object.keys(BINARY) as BinaryOp[]
const RELATIONS = RELATION_OPS.filter((op) => isMainSpelling(op) && op !== '≡')
const LOGIC_OPS = (Object.keys(LOGIC) as LogicOp[]).filter(isMainSpelling)

export const CONSTRUCTS: Construct[] = [
  ...BINARY_OPS.map((op) => number(op, 2, (left, right) => at({ kind: 'binary', op, left: left!, right: right! }))),
  number('neg', 1, (arg) => at({ kind: 'neg', arg: arg! })),
  number('√', 1, (arg) => at({ kind: 'sqrt', arg: arg! })),
  number('| |', 1, (body) => at({ kind: 'abs', delimiter: '|', body: body! })),
  number('‖ ‖', 1, (body) => at({ kind: 'abs', delimiter: '‖', body: body! })),
  number('!', 1, (arg) => at({ kind: 'factorial', arg: arg! })),
  number('#', 1, (arg) => at({ kind: 'card', arg: arg! })),
  ...COE_OPS.map((op) => number(op, 1, (arg) => at({ kind: 'coe', op, arg: arg! }))),
  number('⌊ ⌋', 1, (body) => at({ kind: 'round', op: '⌊', isNatural: false, body: body! })),
  number('⌈ ⌉₊', 1, (body) => at({ kind: 'round', op: '⌈', isNatural: true, body: body! })),
  number('∠', 3, (...args) => at({ kind: 'app', fn: name('∠'), args })),
  ...MARKS.map((op) => number(op, 1, (arg) => at({ kind: 'mark', op, arg: arg! }))),
  number('fun', 1, (body) => at({ kind: 'fun', binders: [binder('x')], arrow: '↦', body: body! })),
  number('f x', 1, (arg) => at({ kind: 'app', fn: name('f'), args: [arg!] })),
  number('f x y', 2, (...args) => at({ kind: 'app', fn: name('f'), args })),
  ...BIG_OPS.map((op) => number(op, 1, (body) => at({ kind: 'bigOp', op, binders: [binder('i', { predicate: { op: '∈', bound: name('s') } })], body: body! }))),
  // Its variable isn't one of the leaves, as `∫ x in (x : ℝ), y` is never drawn.
  number('∫ a..b', 3, (from, to, body) => at({ kind: 'integral', op: '∫', binder: binder('t'), limits: { from: from!, to: to! }, body: body! })),
  number('∫ : ℝ', 1, (body) => at({ kind: 'integral', op: '∫', binder: binder('t', { type: name('ℝ') }), body: body! })),
  ...INTEGRAL_OPS.map((op) => number(`${op} s`, 2, (set, body) => at({ kind: 'integral', op, binder: binder('t'), set: set!, body: body! }))),
  ...INTEGRAL_OPS.map((op) => number(`${op} ∂`, 2, (body, measure) => at({ kind: 'integral', op, binder: binder('t'), body: body!, measure: measure! }))),
  number('(a, b)', 2, (...items) => at({ kind: 'tuple', items })),
  number('⟨a, b⟩', 2, (...items) => at({ kind: 'anonymous', items })),
  number('{a, b}', 2, (...items) => at({ kind: 'set', items })),
  number('(a : ℝ)', 1, (body) => at({ kind: 'typed', body: body!, type: name('ℝ') })),
  // A field of a name is part of the name, so what it's a field of needs its own brackets.
  number('.field', 1, (obj) => at({ kind: 'field', obj: precOf(obj!) < PREC.atom ? obj! : at({ kind: 'app', fn: name('f'), args: [obj!] }), name: 'symm' })),
  { label: '{x | p}', gives: 'number', takes: ['statement'], make: (body) => at({ kind: 'setOf', binder: binder('x'), body: body! }) },
  ...RELATIONS.map((op): Construct => ({ label: op, gives: 'statement', takes: ['number', 'number'], make: (left, right) => at({ kind: 'relation', op, left: left!, right: right! }) })),
  {
    label: '≡', gives: 'statement', takes: ['number', 'number', 'number'],
    make: (left, right, n) => at({ kind: 'relation', op: '≡', left: left!, right: right!, modulus: { kind: 'ZMOD', n: n! } }),
  },
  ...LOGIC_OPS.map((op): Construct => ({ label: op, gives: 'statement', takes: ['statement', 'statement'], make: (left, right) => at({ kind: 'logic', op, left: left!, right: right! }) })),
  { label: '¬', gives: 'statement', takes: ['statement'], make: (arg) => at({ kind: 'not', arg: arg! }) },
  ...QUANTIFIER_OPS.map((op): Construct => ({ label: op, gives: 'statement', takes: ['statement'], make: (body) => at({ kind: 'quantifier', op, binders: [binder('x')], body: body! }) })),
]

const LEAVES: Record<Sort, string[]> = { number: ['a', 'b', 'c', 'n', 'x', 'y'], statement: ['p', 'q'] }

/** Each kind of expression inside each other, in every place it can go. */
export function pairs(): Expr[] {
  const found: Expr[] = []
  for (const outer of CONSTRUCTS) {
    const leaves = (sorts: Sort[], from: number) => sorts.map((sort, i) => name(LEAVES[sort][(from + i) % LEAVES[sort].length]!))
    found.push(outer.make(...leaves(outer.takes, 0)))
    for (const [place, sort] of outer.takes.entries()) {
      for (const inner of CONSTRUCTS.filter(({ gives }) => gives === sort)) {
        const parts = leaves(outer.takes, 0)
        parts[place] = inner.make(...leaves(inner.takes, 3))
        found.push(outer.make(...parts))
      }
    }
  }
  return found
}

/** A random expression up to `depth` deep. `brackets` is how often a part has brackets it may not need. */
export function randomExpr(random: () => number, depth: number, brackets = 0, sort: Sort = random() < 0.5 ? 'number' : 'statement'): Expr {
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!
  const e = ((): Expr => {
    if (depth === 0 || random() < 0.2) return sort === 'number' && random() < 0.3 ? at({ kind: 'num', text: pick(['1', '2', '10', '0', '0x1F', '0xa', '0b10']) }) : name(pick(LEAVES[sort]))
    const { takes, make } = pick(CONSTRUCTS.filter(({ gives }) => gives === sort))
    return make(...takes.map((part) => randomExpr(random, depth - 1, brackets, part)))
  })()
  return random() < brackets ? at({ kind: 'paren', body: e }) : e
}

const isLeaf = (e: Expr) => e.kind === 'name' || e.kind === 'num' || e.kind === 'hole'

/** With these, `(b : β) → p` would be something else in Lean, so it has no more of them. */
const hasBrackets = (e: Expr): boolean => e.kind === 'typed' || (e.kind === 'paren' && hasBrackets(e.body))

/** Prints an expression with every part in brackets, whatever the precedences, so that it can be read in only one way. */
export const inFull = (e: Expr): string => print(e, (part) => (isLeaf(part) || hasBrackets(part) ? print(part, inFull) : `(${inFull(part)})`))

/** Prints an expression with no brackets that aren't part of its notation, so it may well mean something else. */
export const withoutBrackets = (e: Expr): string => print(e, withoutBrackets)

function print(e: Expr, part: (e: Expr) => string): string {
  const list = (items: Expr[]) => items.map(part).join(', ')
  const binderText = (b: Binder) => `${b.names.map(part).join(' ')}${b.type ? ` : ${part(b.type)}` : ''}${b.predicate ? ` ${b.predicate.op} ${part(b.predicate.bound)}` : ''}`
  const binders = (all: Binder[]) => all.map((b) => (b.bracketed ? `(${binderText(b)})` : binderText(b))).join(' ')
  switch (e.kind) {
    case 'num':
    case 'name':
      return e.text
    case 'hole':
      return '_'
    case 'gap':
      throw new Error('a gap has no Lean')
    case 'paren':
      return print(e.body, part)
    case 'neg':
      return `- ${part(e.arg)}`
    case 'not':
      return `¬${part(e.arg)}`
    case 'sqrt':
      return `√${part(e.arg)}`
    case 'abs':
      return `${e.delimiter}${part(e.body)}${e.delimiter}`
    case 'factorial':
      return `${part(e.arg)} !`
    case 'card':
      return `#${part(e.arg)}`
    case 'coe':
      return `${e.op}${part(e.arg)}`
    case 'round':
      return `${e.op}${part(e.body)}${e.op === '⌊' ? '⌋' : '⌉'}${e.isNatural ? '₊' : ''}`
    case 'mark':
      return `${part(e.arg)}${e.op}`
    case 'app':
      // In a file, a name that's joined to its bracket may be notation with it, as in `SL(2, ℤ)`, so it stays joined.
      return e.args.reduce((text, arg, i) => {
        const before = i ? e.args[i - 1]! : e.fn
        const isJoined = before.kind === 'name' && arg.end > 0 && arg.start === before.end && (arg.kind === 'paren' || arg.kind === 'tuple')
        return `${text}${!isJoined ? ` ${part(arg)}` : arg.kind === 'paren' ? `(${print(arg, part)})` : print(arg, part)}`
      }, part(e.fn))
    case 'binary':
    case 'logic':
      return `${part(e.left)} ${e.op} ${part(e.right)}`
    case 'relation':
      return `${part(e.left)} ${e.op} ${part(e.right)}${e.modulus ? ` [${e.modulus.kind} ${part(e.modulus.n)}]` : ''}`
    case 'tuple':
      return `(${list(e.items)})`
    case 'anonymous':
      return `⟨${list(e.items)}⟩`
    case 'set':
      return `{${list(e.items)}}`
    case 'typed':
      return `(${part(e.body)} : ${part(e.type)})`
    case 'field':
      return `(${part(e.obj)}).${e.name}`
    case 'setOf':
      // What's after the `|` in `{f x | x ∈ s}` can't have brackets.
      return `{${binders([e.binder])} | ${e.binder.names.length > 1 ? withoutBrackets(e.body) : part(e.body)}}`
    case 'bigOp':
    case 'quantifier':
      return `${e.op} ${binders(e.binders)}, ${part(e.body)}`
    case 'integral': {
      const range = e.limits ? ` in ${part(e.limits.from)}..${part(e.limits.to)}` : e.set ? ` in ${part(e.set)}` : ''
      return `${e.op} ${binders([e.binder])}${range}, ${part(e.body)}${e.measure ? ` ∂${part(e.measure)}` : ''}`
    }
    case 'fun':
      return `fun ${binders(e.binders)} ${e.arrow} ${part(e.body)}`
  }
}
