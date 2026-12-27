/**
 * Lean written by other people (`test/samples/`): what's drawn must be saved with the same meaning if it's edited, and what isn't
 * drawn is listed, so a change to either shows up. For all of Mathlib, there's `npm run survey`.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { validateLatex } from 'mathlive/ssr'
import { describe, expect, test } from 'vitest'
import { fromLatex, matchSpelling } from '../src/core/fromLatex.ts'
import { tokenize } from '../src/core/lexer.ts'
import { parseExpr } from '../src/core/parser.ts'
import { findMathRanges } from '../src/core/scanner.ts'
import { namesForPiece } from '../src/editor/convertEdit.ts'
import { findPieces } from '../src/editor/pieces.ts'
import { meaningOf } from '../src/editor/rawLean.ts'
import { withPaleSymbols } from '../src/ui/paleSymbols.ts'

/** The math that stays as Lean, with what the parser stops on. When some of it is drawn, it should come off the list. */
const LEFT_AS_LEAN: Record<string, string[]> = {
  'Compfiles.lean': [],
  'FormalisingMathematics.lean': [],
  'GlimpseOfLean.lean': [],
  // The book's own notation.
  'HowToProveIt.lean': [
    'a ≡ a % m (MOD m)  (unexpected end of expression)',
    "X * [1]_m = X  (unexpected '[')",
    "X = [a]_m  (unexpected '[')",
    "[a]_m * [1]_m = [a]_m  (unexpected '[')",
    "_ = [a * 1]_m  (unexpected '[')",
    "_ = [a]_m  (unexpected '[')",
  ],
  'MathematicsInLean.lean': [
    "∀ {x y ε : ℝ}, 0 < ε → ε ≤ 1 → |x| < ε → |y| < ε → |x * y| < ε  (unexpected '{')",
    "¬∀ {f : ℝ → ℝ}, Monotone f → ∀ {a b}, f a ≤ f b → a ≤ b  (unexpected '{')",
  ],
  // `//` is the book's own.
  'TaoAnalysis.lean': ["(a // b)⁻¹ = b // a  (unexpected '//')"],
}

const dir = new URL('./samples/', import.meta.url)
const read = (file: string) => readFileSync(new URL(file, dir), 'utf8').replace(/\r\n/g, '\n')
const files = readdirSync(dir).filter((f) => f.endsWith('.lean'))
/** Something that can be true or false, rather than a type or a value. */
const STATEMENT = /[=≠<>≤≥∧∨¬↔∈∉⊆⊈⊂∣∀∃≡]/
const withoutBrackets = (text: string) => tokenize(text).map((t) => t.text).filter((t) => t !== '(' && t !== ')').join(' ')

test('every file has its expectations', () => expect(files).toEqual(Object.keys(LEFT_AS_LEAN)))

describe.each(files)('%s', (file) => {
  const text = read(file)

  test('drawn math keeps its meaning when every line of it is saved again', () => {
    const pieces = findPieces(text, false)
    const expressions = [...new Set(pieces.map((p) => p.expression))]
    expect(expressions.length).toBeGreaterThan(3)
    for (const expression of expressions) {
      const lines = pieces.filter((p) => p.expression === expression)
      const end = lines.at(-1)!.to
      const source = text.slice(expression, end)
      let saved = text.slice(0, end)
      for (const piece of lines.toReversed()) {
        expect(validateLatex(withPaleSymbols(piece.latex)), piece.latex).toEqual([])
        const previous = tokenize(text.slice(expression, piece.from)).at(-1)?.text
        const lean = matchSpelling(fromLatex(piece.latex, previous, namesForPiece(text, piece, end)), text.slice(piece.from, piece.to))
        saved = saved.slice(0, piece.from) + lean + saved.slice(piece.to)
      }
      const result = saved.slice(expression)
      // Brackets may be added, but the grouping has to stay as it was.
      expect(withoutBrackets(result), source).toBe(withoutBrackets(source))
      expect(meaningOf(parseExpr(result)), `${source}  →  ${result}`).toBe(meaningOf(parseExpr(source)))
    }
  })

  test('what stays as Lean is what we know of', () => {
    const drawn = new Set(findPieces(text, false).map((p) => p.expression))
    const left = findMathRanges(text)
      .filter((r) => !drawn.has(r.start) && STATEMENT.test(text.slice(r.start, r.end)))
      .map((r) => `${text.slice(r.start, r.end).replace(/\s+/g, ' ')}  (${r.problem ?? 'line break'})`)
    expect(left).toEqual(LEFT_AS_LEAN[file])
  })
})
