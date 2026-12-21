import { convertLatexToMarkup } from 'mathlive'
import { expect, test } from 'vitest'
import { fromLatex } from '../src/core/fromLatex.ts'
import { listedNames, symbolsFor } from '../src/editor/symbolList.ts'
import { ABBREVIATIONS } from '../src/editor/typing.ts'

const listed = (typed: string) => symbolsFor(typed).map(({ name }) => name)

test('lists symbols by the start of their names, shortest first, and each only once', () => {
  expect(listed('or')).toEqual(['or'])
  expect(listed('le')).toEqual(['le', 'leftrightarrow'])
  expect(listed('leq')).toEqual(['leq'])
  expect(listed('a')).toEqual(['a', 'and', 'ast'])
  for (const typed of ['', 'originalof', 'lg', 'int']) expect(listed(typed)).toEqual([])
})

/** What can come around each symbol, for those that need something. */
const inPlace: Record<string, string> = { frac: '\\frac{a}{b}', sqrt: '\\sqrt{x}', pmod: 'a\\equiv b\\pmod{n}' }
for (const name of ['forall', 'exists']) inPlace[name] = `\\${name} x, x`
for (const name of ['sum', 'prod', 'bigcup', 'bigcap']) inPlace[name] = `\\${name}_{i\\in s} i`
for (const name of ['neg', 'lnot']) inPlace[name] = `\\${name} p`

test.each(listedNames)('\\%s has a Lean version, and MathLive can draw it', (name) => {
  const latex = inPlace[name] ?? `x ${ABBREVIATIONS[name] ?? `\\${name}`} y`
  expect(fromLatex(latex)).not.toBe('')
  expect(convertLatexToMarkup(latex)).not.toContain('ML__error')
})
