/**
 * Every operator in `tree.ts` survives each conversion, whichever way it's spelled. A new one that a table in the lexer, parser,
 * `toLatex` or `fromLatex` lacks shows up here by name. How they group is for `roundTrip.test.ts` and `npm run test:syntax`.
 */
import { expect, test } from 'vitest'
import { fromLatex, matchSpelling } from '../src/core/fromLatex.ts'
import { tokenize } from '../src/core/lexer.ts'
import { parseExpr } from '../src/core/parser.ts'
import { toLatex } from '../src/core/toLatex.ts'
import { toLean } from '../src/core/toLean.ts'
import { BIG_OPS, BINARY, BINDER_PREDICATES, COE_OPS, INTEGRAL_OPS, LOGIC, MARKS, MOD_KINDS, QUANTIFIER_OPS, RELATION_OPS, type Expr } from '../src/core/tree.ts'
import { NAMES } from './randomMath.ts'

/** An example of each kind of expression, with a type error if one is missing. */
const KINDS: Record<Exclude<Expr['kind'], 'gap'>, string> = {
  num: '2.5', name: 'x', hole: '_', paren: '(x)', neg: '-x', binary: 'x + y', relation: 'x = y', logic: 'p ∧ q', app: 'f x', not: '¬p',
  abs: '|x|', sqrt: '√x', tuple: '(x, y)', typed: '(x : ℝ)', field: '(f x).symm', set: '{x, y}', setOf: '{x | p}', bigOp: '∑ i ∈ s, x', integral: '∫ x in a..b, x',
  mark: 'sᶜ', fun: 'fun x ↦ y', factorial: 'n !', card: '#s', anonymous: '⟨x, y⟩', coe: '↑x', round: '⌊x⌋', quantifier: '∀ x, p',
}

const cases: [op: string, lean: string, kind: Expr['kind']][] = [
  ...Object.entries(KINDS).map(([kind, lean]) => [kind, lean, kind] as [string, string, Expr['kind']]),
  ...Object.keys(BINARY).map((op) => [op, `a ${op} b`, 'binary'] as [string, string, Expr['kind']]),
  ...Object.keys(LOGIC).map((op) => [op, `p ${op} q`, 'logic'] as [string, string, Expr['kind']]),
  ...RELATION_OPS.filter((op) => op !== '≡').map((op) => [op, `a ${op} b`, 'relation'] as [string, string, Expr['kind']]),
  ...MOD_KINDS.map((kind) => [`≡ ${kind}`, `a ≡ b [${kind} n]`, 'relation'] as [string, string, Expr['kind']]),
  ...MARKS.map((op) => [op, `x${op}`, 'mark'] as [string, string, Expr['kind']]),
  ...BIG_OPS.map((op) => [op, `${op} i, x`, 'bigOp'] as [string, string, Expr['kind']]),
  ...INTEGRAL_OPS.map((op) => [op, `${op} x in s, y ∂μ`, 'integral'] as [string, string, Expr['kind']]),
  ...QUANTIFIER_OPS.map((op) => [op, `${op} x, p`, 'quantifier'] as [string, string, Expr['kind']]),
  ...[...BINDER_PREDICATES].map((op) => [`∀ x ${op}`, `∀ x ${op} y, p`, 'quantifier'] as [string, string, Expr['kind']]),
  ...COE_OPS.map((op) => [op, `${op}x`, 'coe'] as [string, string, Expr['kind']]),
  ['‖', '‖x‖', 'abs'], ['⌈', '⌈x⌉', 'round'], ['⌊ ₊', '⌊x⌋₊', 'round'], ['⌈ ₊', '⌈x⌉₊', 'round'], ['∠', '∠ x y n', 'app'], ['∡', '∡ x y n', 'app'],
]

test.each(cases)('%s survives each conversion', (op, lean, kind) => {
  const read = parseExpr(lean)
  expect(read.kind).toBe(kind)
  if ('op' in read && !(op in KINDS)) expect(op.split(' ')).toContain(read.op)
  expect(toLean(read)).toBe(lean)
  expect(matchSpelling(fromLatex(toLatex(read), undefined, NAMES), lean)).toBe(lean)
  // One token, so that Lean's longer operators aren't split.
  if (kind === 'binary' || kind === 'logic') expect(tokenize(lean)).toHaveLength(3)
})
