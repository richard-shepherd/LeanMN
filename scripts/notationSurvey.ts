/**
 * Surveys the math in a folder of Lean files (by default Mathlib, in the Scratchpad project's packages):
 * how many statements are drawn, what the ones left plain stop on, and whether every drawn line
 * converts back to the same Lean. Run with `npm run survey [-- folder ...]`. All of Mathlib takes under two minutes, in several threads.
 *
 * A statement left plain counts only its first stumbling block, so after that is dealt with,
 * the next one shows up. Types such as `ℕ → ℕ` aren't drawn, so they're left out of the counts. So are statements that are
 * only a name applied to something, such as `Even n`, which can't be told from types, though they aren't drawn either. What `use` is given
 * isn't a statement, so is only checked for converting back.
 *
 * For Mathlib, it also lists what's left plain in the statements of famous theorems, from Mathlib's lists of them, as those are what
 * someone is likely to look at.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { fromLatex, matchSpelling } from '../src/core/fromLatex.ts'
import { tokenize } from '../src/core/lexer.ts'
import { findMathRanges, isTermKind } from '../src/core/scanner.ts'
import { UnsupportedError, parseExpr } from '../src/core/parser.ts'
import { meaningOf } from '../src/editor/rawLean.ts'
import { namesForPiece } from '../src/editor/convertEdit.ts'
import { findPieces, withoutBackticks } from '../src/editor/pieces.ts'
import { declarationsIn, namesInList, wholeSymbol } from './surveyParts.ts'

const MATHLIB = 'D:/code/Lean/Scratchpad/.lake/packages/mathlib'
const DEFAULT = `${MATHLIB}/Mathlib`
/** Some of the famous theorems are only here. */
const ARCHIVE = `${MATHLIB}/Archive`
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
/** What stops a statement from being drawn, by the whole of its Lean symbol. */
function blockerOf(source: string, problem: string): string {
  try {
    parseExpr(source)
  } catch (e) {
    if (!(e instanceof UnsupportedError)) throw e
    const token = /^unexpected '(.+)'$/u.exec(e.message)?.[1]
    if (e.at !== undefined && token) return wholeSymbol(source, e.at, token)
  }
  return problem
}

const short = (s: string) => (s.length > 100 ? `${s.slice(0, 97)}...` : s).replace(/\s+/g, ' ')

interface Counts {
  drawn: number
  plain: number
  types: number
  checked: number
  /** Those that got brackets that change nothing. */
  bracketed: number
  blockers: Map<string, { count: number; examples: string[] }>
  failures: string[]
  famous: Famous
}

interface Famous {
  /** The theorems found. */
  theorems: number
  drawn: number
  /** Each statement left plain, with what it stops on. */
  plain: { name: string; blocker: string; source: string }[]
}

function survey(files: string[], famousNames: ReadonlySet<string>): Counts {
  const famous: Famous = { theorems: 0, drawn: 0, plain: [] }
  let drawn = 0
  let plain = 0
  let types = 0
  const blockers: Counts['blockers'] = new Map()
  let checked = 0
  let bracketed = 0
  const failures: string[] = []

  for (const file of files) {
    const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
    const ranges = findMathRanges(text)
    for (const { name, start, end } of famousNames.size ? declarationsIn(text) : []) {
      if (!famousNames.has(name)) continue
      famous.theorems++
      const own = ranges.filter((r) => r.start >= start && r.end <= end)
      const goal = own.findIndex((r) => r.kind === 'goal')
      for (const { start, end, expr, problem } of own.slice(0, goal + 1)) {
        const source = text.slice(start, end)
        if (expr) famous.drawn++
        else if (STATEMENT.test(source)) famous.plain.push({ name, blocker: blockerOf(source, problem!), source: short(source) })
      }
    }
    if (file.replaceAll('\\', '/').startsWith(ARCHIVE) && famousNames.size) continue
    for (const { kind, start, end, expr, problem } of ranges) {
      if (isTermKind(kind)) continue
      const source = text.slice(start, end)
      if (expr) drawn++
      else if (!STATEMENT.test(source)) types++
      else {
        plain++
        const blocker = blockerOf(source, problem!)
        const entry = blockers.get(blocker) ?? { count: 0, examples: [] }
        entry.count++
        // The first of all, and one from later on, as an entry can have more in it than its first example shows.
        entry.examples[Math.min(entry.count - 1, 1)] = short(source)
        blockers.set(blocker, entry)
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
  return { drawn, plain, types, checked, bracketed, blockers, failures, famous }
}

/** Surveys the files in several threads, each with every so many of them, and adds up what they find. */
async function surveyAll(files: string[], famousNames: ReadonlySet<string>): Promise<Counts> {
  const parts = await Promise.all(
    Array.from({ length: WORKERS }, (_, part) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { files: files.filter((_, i) => i % WORKERS === part), famousNames } })
      return new Promise<Counts>((done, fail) => worker.once('message', done).once('error', fail))
    }),
  )
  const sum = (count: (part: Counts) => number) => parts.reduce((total, part) => total + count(part), 0)
  const blockers: Counts['blockers'] = new Map()
  for (const [blocker, { count, examples }] of parts.flatMap((part) => [...part.blockers])) {
    const entry = blockers.get(blocker)
    blockers.set(blocker, { count: count + (entry?.count ?? 0), examples: [...(entry?.examples ?? []), ...examples].slice(0, 2) })
  }
  const famous = { theorems: sum((p) => p.famous.theorems), drawn: sum((p) => p.famous.drawn), plain: parts.flatMap((p) => p.famous.plain) }
  return { drawn: sum((p) => p.drawn), plain: sum((p) => p.plain), types: sum((p) => p.types), checked: sum((p) => p.checked), bracketed: sum((p) => p.bracketed), blockers, failures: parts.flatMap((p) => p.failures), famous }
}

if (!isMainThread) {
  const { files, famousNames } = workerData as { files: string[]; famousNames: ReadonlySet<string> }
  parentPort!.postMessage(survey(files, famousNames))
}
else {
  const famousNames = new Set(args.length ? [] : ['100', '1000'].flatMap((list) => namesInList(readFileSync(`${MATHLIB}/docs/${list}.yaml`, 'utf8'))))
  const folders = famousNames.size ? [...dirs, ARCHIVE] : dirs
  const { drawn, plain, types, checked, bracketed, blockers, failures, famous } = await surveyAll(folders.flatMap((dir) => walk(dir)), famousNames)
  const percent = (n: number) => `${((100 * n) / (drawn + plain)).toFixed(1)}%`
  console.log(`Statements drawn: ${drawn} (${percent(drawn)}), left plain: ${plain}; types, and names applied to something, not counted: ${types}`)
  console.log(`Drawn lines converted back: ${checked}, with more brackets that change nothing: ${bracketed}, with a different result: ${failures.length}`)
  console.log('\nWhat the plain statements stop on first:')
  const sorted = [...blockers].sort((a, b) => b[1].count - a[1].count)
  for (const [blocker, { count, examples }] of sorted.slice(0, 60)) console.log(`${String(count).padStart(7)}  ${blocker.padEnd(12)} ${examples.join(`\n${' '.repeat(22)}`)}`)
  if (famous.theorems) {
    const total = famous.drawn + famous.plain.length
    console.log(`\nFamous theorems: ${famous.theorems} found of ${famousNames.size}, with ${total} statements, ${((100 * famous.drawn) / total).toFixed(1)}% drawn. Left plain:`)
    const stops = Map.groupBy(famous.plain, ({ blocker }) => blocker)
    for (const [blocker, all] of [...stops].sort((a, b) => b[1].length - a[1].length)) {
      console.log(`${String(all.length).padStart(7)}  ${blocker.padEnd(12)} ${all.slice(0, 3).map(({ name, source }) => `${name}: ${source}`).join(`\n${' '.repeat(22)}`)}`)
    }
  }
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
