import { convertLatexToMarkup } from 'mathlive'
import { expect, test } from 'vitest'
import { fromLatex } from '../src/core/fromLatex.ts'
import { abbreviationNames, abbreviationSymbols } from '../src/editor/abbreviations.ts'
import { commandKey, latexFor } from '../src/editor/rawLean.ts'
import { listedNames, symbolsFor } from '../src/editor/symbolList.ts'
import { fieldSymbol } from '../src/editor/typedKeys.ts'
import { ABBREVIATIONS, LEAN_COMMANDS } from '../src/editor/typing.ts'
import { withPaleSymbols } from '../src/ui/paleSymbols.ts'

const listed = (typed: string) => symbolsFor(typed).map(({ name }) => name)

test("lists Lean's names, shortest first, then the field's own, with each symbol only once", () => {
  expect(listed('or')).toEqual(['or'])
  expect(listed('le')).toEqual(['le', 'leftrightarrow'])
  expect(listed('leq')).toEqual(['leq'])
  expect(listed('a')).toEqual(['a', 'an', 'all', 'ast', 'angle'])
  expect(listed('la')).toEqual(['la', 'langle', 'land'])
  for (const typed of ['', 'originalof', 'lg', 'iint']) expect(listed(typed)).toEqual([])
})

test('the first in the list is what a space gives, whatever has been typed', () => {
  expect(symbolsFor('al')[0]).toEqual({ name: 'all', latex: '\\forall' })
  // It turns the field into Lean, which it can't do in a comment.
  expect(symbolsFor('l')[0]).toEqual({ name: 'l', symbol: '←' })
  expect(symbolsFor('l', '', false)[0]).toEqual({ name: 'le', latex: '\\le' })
  expect(symbolsFor('int')[0]).toEqual({ name: 'int', latex: '\\int' })
  expect(symbolsFor('int', ':')[0]).toEqual({ name: 'int', latex: 'ℤ' })
  const starts = new Set([...abbreviationNames, ...listedNames].flatMap((name) => [...name].map((_, i) => name.slice(0, i + 1))))
  for (const typed of starts) {
    if (!/^[a-zA-Z]+$/.test(typed)) continue
    const what = commandKey('', typed, ' ')
    const given = typeof what === 'object' ? what.symbol : what === 'lean' ? abbreviationSymbols[typed] : fieldSymbol(typed)
    const first = symbolsFor(typed)[0]
    if (given !== undefined && first) expect(first.symbol ?? fieldSymbol(first.name) ?? abbreviationSymbols[first.name], typed).toBe(given)
    if (given !== undefined && !first) expect(fieldSymbol(typed), typed).toBe(given) // the likes of `\ell`, which aren't listed
  }
})

test("lists Lean's symbols for names that LaTeX has for others, but ≡, not ≃, for equiv", () => {
  expect(['subset', 'ssubset', 'phi', 'varphi', 'theta', 'vartheta', 'equiv'].map((name) => fieldSymbol(name))).toEqual(['⊆', '⊂', 'φ', 'ϕ', 'θ', 'ϑ', '≡'])
  expect(symbolsFor('subset')).toEqual([{ name: 'subset', latex: '\\subseteq' }])
  expect(listed('ssubs')).toEqual(['ssubset'])
})

/** What can come around each symbol, for those that need something. */
const inPlace: Record<string, string> = { frac: '\\frac{a}{b}', sqrt: '\\sqrt{x}', pmod: 'a\\equiv b\\pmod{n}' }
for (const name of ['forall', 'exists']) inPlace[name] = `\\${name} x, x`
for (const name of ['sum', 'prod', 'bigcup', 'bigcap']) inPlace[name] = `\\${name}_{i\\in s} i`
inPlace.int = inPlace.integral = '\\int_{a}^{b} f\\,x\\,\\differentialD x'
for (const name of ['neg', 'lnot']) inPlace[name] = `\\${name} p`

test.each(listedNames)('\\%s has a Lean version, and MathLive can draw it', (name) => {
  // One of Lean's gives the same as one of the field's own.
  const command = fieldSymbol(name) === undefined ? latexFor(abbreviationSymbols[name]!, '')! : (ABBREVIATIONS[name] ?? LEAN_COMMANDS[name] ?? `\\${name}`)
  const latex = inPlace[name] ?? inPlace[command.slice(1)] ?? `x ${command} y`
  expect(fromLatex(latex)).not.toBe('')
  expect(convertLatexToMarkup(withPaleSymbols(latex))).not.toContain('ML__error')
})
