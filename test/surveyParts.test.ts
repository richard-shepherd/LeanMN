import { expect, test } from 'vitest'
import { declarationsIn, namesInList, wholeSymbol } from '../scripts/surveyParts.ts'
import { UnsupportedError, parseExpr } from '../src/core/parser.ts'

/** The symbol that stops some Lean from being drawn. */
function blocker(lean: string): string | undefined {
  try {
    parseExpr(lean)
  } catch (e) {
    if (!(e instanceof UnsupportedError)) throw e
    return wholeSymbol(lean, e.at!, /^unexpected '(.+)'$/u.exec(e.message)![1]!)
  }
  return undefined
}

test.each([
  ["f '' s = t", "''"], ["f ⁻¹' s = t", "⁻¹'"], ['∀ᶠ x in l, p x', '∀ᶠ'], ['f =ᵐ[μ] g', '=ᵐ'], ['f =O[l] g', '=O['], ['f^[n] x = y', '^['],
  ['‖x‖₊ < 1', '‖₊'], ['(f : A →ₗ[R] B) = g', '→ₗ'], ['(f : A →+ B) = g', '→+'], ['1 + -↑n = 2', '↑'], ['l[0] = 1', '['], ['∫ x, f x = 1', '∫'], ['x = ⌊y⌋', '⌊'],
  ['(if p then 1 else 0) = 1', 'if'], ['f (a := b) = c', ':='], ["x' ⁅ y", '⁅'],
])('%s stops at %s', (lean, symbol) => expect(blocker(lean)).toBe(symbol))

test("a list's names, one or several to a theorem", () => {
  expect(namesInList('1:\n  title  : A\n  decl   : foo.bar\n2:\n  title  : B\n  decls  :\n    - one\n    - two.three\n  authors: x\n')).toEqual(['foo.bar', 'one', 'two.three'])
})

test('declarations have the names of the namespaces they are in, but not of sections', () => {
  const text = 'namespace A\nsection S\ntheorem x : p := by\n  simp\nend S\nnamespace B.C\n@[simp] lemma y (h : q) : p := h\nprotected theorem _root_.z : p := h\nend B.C\nend A\ntheorem w : p := h\n'
  const found = declarationsIn(text)
  expect(found.map(({ name }) => name)).toEqual(['A.x', 'A.B.C.y', 'z', 'w'])
  expect(text.slice(found[1]!.start, found[1]!.end)).toBe('@[simp] lemma y (h : q) : p := h\n')
})
