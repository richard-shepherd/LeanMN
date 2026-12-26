/**
 * Surveys the math in a folder of Lean files (by default Mathlib, in the Scratchpad project's packages):
 * how many statements are drawn, what the ones left plain stop on, and whether every drawn line
 * converts back to the same Lean. Run with `npm run survey [-- folder ...]`. All of Mathlib takes under two minutes, in several threads.
 *
 * A statement left plain counts only its first stumbling block, so after that is dealt with,
 * the next one shows up. Types such as `ℕ → ℕ` aren't drawn, so they're left out of the counts.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { fromLatex, matchSpelling } from '../src/core/fromLatex.ts'
import { tokenize } from '../src/core/lexer.ts'
import { findMathRanges } from '../src/core/scanner.ts'
import { UnsupportedError, parseExpr } from '../src/core/parser.ts'
import { meaningOf } from '../src/editor/rawLean.ts'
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
const WORKERS = 12

/** Whether two texts are the same, but for brackets that change nothing. They have to be whole expressions. */
function meansTheSame(a: string, b: string): boolean {
  try {
    return meaningOf(parseExpr(a)) === meaningOf(parseExpr(b))
  } catch (e) {
    if (e instanceof UnsupportedError) return false
    throw e
  }
}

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

interface Counts {
  drawn: number
  plain: number
  types: number
  checked: number
  /** Those that got brackets that change nothing. */
  bracketed: number
  blockers: Map<string, { count: number; example: string }>
  failures: string[]
}

function survey(files: string[]): Counts {
  let drawn = 0
  let plain = 0
  let types = 0
  const blockers: Counts['blockers'] = new Map()
  let checked = 0
  let bracketed = 0
  const failures: string[] = []

  for (const file of files) {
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
    for (const piece of pieces) {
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
      if (words(result) === words(source)) continue
      const whole = (line: string) => text.slice(expression, from) + line + text.slice(to, end)
      if (piece.place !== 'comment' && meansTheSame(whole(result), whole(text.slice(from, to)))) bracketed++
      else failures.push(`${short(source)}\n      → ${short(result)}\n      LaTeX: ${short(latex)}`)
    }
  }
  return { drawn, plain, types, checked, bracketed, blockers, failures }
}

/** Surveys the files in several threads, each with every so many of them, and adds up what they find. */
async function surveyAll(files: string[]): Promise<Counts> {
  const parts = await Promise.all(
    Array.from({ length: WORKERS }, (_, part) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: files.filter((_, i) => i % WORKERS === part) })
      return new Promise<Counts>((done, fail) => worker.once('message', done).once('error', fail))
    }),
  )
  const sum = (count: (part: Counts) => number) => parts.reduce((total, part) => total + count(part), 0)
  const blockers: Counts['blockers'] = new Map()
  for (const [problem, { count, example }] of parts.flatMap((part) => [...part.blockers])) {
    blockers.set(problem, { count: count + (blockers.get(problem)?.count ?? 0), example: blockers.get(problem)?.example ?? example })
  }
  return { drawn: sum((p) => p.drawn), plain: sum((p) => p.plain), types: sum((p) => p.types), checked: sum((p) => p.checked), bracketed: sum((p) => p.bracketed), blockers, failures: parts.flatMap((p) => p.failures) }
}

if (!isMainThread) parentPort!.postMessage(survey(workerData as string[]))
else {
  const { drawn, plain, types, checked, bracketed, blockers, failures } = await surveyAll(dirs.flatMap((dir) => walk(dir)))
  const percent = (n: number) => `${((100 * n) / (drawn + plain)).toFixed(1)}%`
  console.log(`Statements drawn: ${drawn} (${percent(drawn)}), left plain: ${plain}; types and terms not counted: ${types}`)
  console.log(`Drawn lines converted back: ${checked}, with more brackets that change nothing: ${bracketed}, with a different result: ${failures.length}`)
  console.log('\nWhat the plain statements stop on first:')
  const sorted = [...blockers].sort((a, b) => b[1].count - a[1].count)
  for (const [problem, { count, example }] of sorted.slice(0, 40)) console.log(`${String(count).padStart(7)}  ${problem.padEnd(32)} ${example}`)
  if (failures.length) {
    console.log('\nConverted back differently (first 30):')
    for (const f of failures.slice(0, 30)) console.log(`  ${f}`)
  }
  if (failuresFile) writeFileSync(failuresFile, failures.join('\n'))
  if (jsonFile) {
    const summary = { drawn, plain, types, checked, bracketed, failures: failures.length, blockers: Object.fromEntries(sorted.map(([p, { count }]) => [p, count])) }
    writeFileSync(jsonFile, JSON.stringify(summary, null, 2))
  }
}
