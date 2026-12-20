/**
 * Surveys the math in a folder of Lean files (by default Mathlib, in the Scratchpad project's packages):
 * how many statements are drawn, what the ones left plain stop on, and whether every drawn line
 * converts back to the same Lean. Run with `npm run survey [-- folder ...]`.
 *
 * A statement left plain counts only its first stumbling block, so after that is dealt with,
 * the next one shows up. Types such as `ℕ → ℕ` aren't drawn, so they're left out of the counts.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fromLatex, matchSpelling } from '../src/core/fromLatex.ts'
import { tokenize } from '../src/core/lexer.ts'
import { findMathRanges } from '../src/core/scanner.ts'
import { namesForPiece } from '../src/editor/convertEdit.ts'
import { findPieces, withoutBackticks } from '../src/editor/pieces.ts'

const DEFAULT = 'D:/code/Lean/Scratchpad/.lake/packages/mathlib/Mathlib'
const args = process.argv.slice(2)
const option = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const jsonFile = option('--json')
/** Where to write every line that converts back differently. */
const failuresFile = option('--failures')
const dirs = args.length ? args : [DEFAULT]

/** Something that can be true or false: any of these symbols, `→` aside, which is in types too. */
const STATEMENT = /[=≠<>≤≥∧∨¬↔∈∉⊆⊂∣∀∃]/
/** At most this many drawn lines per file are converted back, as that's slower. */
const ROUND_TRIPS_PER_FILE = 40

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else if (name.endsWith('.lean')) out.push(path)
  }
  return out
}

const words = (s: string) => tokenize(s).map((t) => t.text).join(' ')
const short = (s: string) => (s.length > 100 ? `${s.slice(0, 97)}...` : s).replace(/\s+/g, ' ')

let drawn = 0
let plain = 0
let types = 0
const blockers = new Map<string, { count: number; example: string }>()
let checked = 0
const failures: string[] = []

for (const file of dirs.flatMap((dir) => walk(dir))) {
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  for (const { start, end, expr, problem } of findMathRanges(text)) {
    const source = text.slice(start, end)
    if (expr) drawn++
    else if (!STATEMENT.test(source)) types++
    else {
      plain++
      const entry = blockers.get(problem!) ?? { count: 0, example: short(source) }
      entry.count++
      blockers.set(problem!, entry)
    }
  }
  const pieces = findPieces(text).filter((p) => p.place !== 'comment')
  const step = Math.max(1, Math.ceil(pieces.length / ROUND_TRIPS_PER_FILE))
  for (let i = 0; i < pieces.length; i += step) {
    const piece = pieces[i]!
    const { from, to, latex, expression } = piece
    const end = pieces.findLast((p) => p.expression === expression)!.to
    const source = withoutBackticks(text.slice(from, to))
    const previous = tokenize(text.slice(expression, from)).at(-1)?.text
    checked++
    let result: string
    try {
      result = matchSpelling(fromLatex(latex, previous, namesForPiece(text, piece, end)), source)
    } catch (e) {
      result = `(error: ${(e as Error).message})`
    }
    // `2 * -1` is drawn with brackets, so it gets them in Lean too.
    result = result.replace(/\* \((-\d+)\)/g, (all, n) => (source.includes(`* ${n}`) ? `* ${n}` : all))
    if (words(result) !== words(source)) failures.push(`${short(source)}\n      → ${short(result)}\n      LaTeX: ${short(latex)}`)
  }
}

const percent = (n: number) => `${((100 * n) / (drawn + plain)).toFixed(1)}%`
console.log(`Statements drawn: ${drawn} (${percent(drawn)}), left plain: ${plain}; types and terms not counted: ${types}`)
console.log(`Drawn lines converted back: ${checked}, with a different result: ${failures.length}`)
console.log('\nWhat the plain statements stop on first:')
const sorted = [...blockers].sort((a, b) => b[1].count - a[1].count)
for (const [problem, { count, example }] of sorted.slice(0, 40)) console.log(`${String(count).padStart(7)}  ${problem.padEnd(32)} ${example}`)
if (failures.length) {
  console.log('\nConverted back differently (first 30):')
  for (const f of failures.slice(0, 30)) console.log(`  ${f}`)
}
if (failuresFile) writeFileSync(failuresFile, failures.join('\n'))
if (jsonFile) {
  const summary = { drawn, plain, types, checked, failures: failures.length, blockers: Object.fromEntries(sorted.map(([p, { count }]) => [p, count])) }
  writeFileSync(jsonFile, JSON.stringify(summary, null, 2))
}
