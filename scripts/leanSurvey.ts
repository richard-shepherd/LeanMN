/**
 * Has Lean's own parser judge the math we draw in real files, as a mistake in our parser hides itself from the other surveys. Run with
 * `npm run survey:lean [-- folder ...]`. By default it's all of Mathlib, and the repositories in `CORPORA`. For each expression that's drawn:
 * - read: does Lean group it as we do? It's compared with our tree, printed with every part in brackets. If not, what we draw isn't what the Lean says.
 * - saved: if each of its lines were edited, would it mean the same to Lean? This leaves out those that come back exactly as they were: in `Gal(K/k)`, even a space would matter.
 *
 * `unread` is where Lean can't read the original, mostly as it has notation from elsewhere in its project, so it's not a fault.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { fromLatex, matchSpelling } from '../src/core/fromLatex.ts'
import { tokenize } from '../src/core/lexer.ts'
import { findMathRanges } from '../src/core/scanner.ts'
import { namesForPiece } from '../src/editor/convertEdit.ts'
import { findPieces } from '../src/editor/pieces.ts'
import { inFull } from '../test/randomMath.ts'
import { PROJECT, checkJudge, judge, type Check, type Verdict } from './askLean.ts'

const MATHLIB = `${PROJECT}/.lake/packages/mathlib`
const CORPORA = 'D:/code/Lean/Corpora'
const args = process.argv.slice(2)
const option = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
/** Where to write everything that isn't the same. */
const jsonFile = option('--json')
const dirs = args.length ? args : [`${MATHLIB}/Mathlib`, `${MATHLIB}/Archive`, ...readdirSync(CORPORA).map((name) => join(CORPORA, name))]

type Way = 'read' | 'saved'
interface Case extends Check {
  way: Way
  source: string
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (name !== '.lake' && statSync(path).isDirectory()) return walk(path)
    return name.endsWith('.lean') ? [path] : []
  })
}

function casesIn(path: string): Case[] {
  const text = readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
  const cases: Case[] = []
  const pieces = Map.groupBy(findPieces(text, false), (p) => p.expression)
  for (const { start, end, expr } of findMathRanges(text)) {
    const lines = pieces.get(start)
    if (!expr || !lines) continue
    const source = text.slice(start, end)
    cases.push({ way: 'read', start, end, source, text: inFull(expr) })
    let saved = ''
    let done = start
    for (const piece of lines) {
      const previous = tokenize(text.slice(start, piece.from)).at(-1)?.text
      let line: string
      try {
        line = matchSpelling(fromLatex(piece.latex, previous, namesForPiece(text, piece, lines.at(-1)!.to)), text.slice(piece.from, piece.to))
      } catch (e) {
        line = `(error: ${(e as Error).message})`
      }
      saved += text.slice(done, piece.from) + line
      done = piece.to
    }
    saved += text.slice(done, end)
    if (saved !== source) cases.push({ way: 'saved', start, end, source, text: saved })
  }
  return cases
}

/** Fills in the checks of each file, in several threads. */
async function convert(files: { path: string; checks: Case[] }[]) {
  const THREADS = 12
  await Promise.all(
    Array.from({ length: THREADS }, async (_, thread) => {
      const own = files.filter((_, i) => i % THREADS === thread)
      const worker = new Worker(new URL(import.meta.url), { workerData: own.map(({ path }) => path) })
      const found = await new Promise<Case[][]>((done, fail) => worker.once('message', done).once('error', fail))
      own.forEach((file, i) => (file.checks = found[i]!))
    }),
  )
}

const short = (s: string) => s.replace(/\s+/g, ' ').slice(0, 200)

if (!isMainThread) parentPort!.postMessage((workerData as string[]).map(casesIn))
else {
  const found: { path: string; line: number; way: Way; verdict: Verdict; source: string; text: string; message: string }[] = []
  const files = dirs.map((dir) => walk(dir).map((path) => ({ path, checks: [] as Case[] })))
  await convert(files.flat())
  const secondsToConvert = Math.round(performance.now() / 1000)
  const [answers] = await Promise.all([judge(files.flat()), checkJudge()])

  let next = 0
  for (const [i, dir] of dirs.entries()) {
    const counts: Record<Way, Map<Verdict, number>> = { read: new Map(), saved: new Map() }
    for (const { path, checks } of files[i]!) {
      for (const [c, { verdict, message }] of answers[next++]!.entries()) {
        const { way, source, text, start } = checks[c]!
        counts[way].set(verdict, (counts[way].get(verdict) ?? 0) + 1)
        if (verdict === 'same') continue
        const line = readFileSync(path, 'utf8').replaceAll('\r\n', '\n').slice(0, start).split('\n').length
        found.push({ path, line, way, verdict, source, text, message })
      }
    }
    console.log(dir)
    for (const way of ['read', 'saved'] as const) console.log(`  ${way}: ${[...counts[way]].sort((a, b) => b[1] - a[1]).map(([verdict, n]) => `${n} ${verdict}`).join(', ')}`)
  }
  console.log(`Took ${Math.round(performance.now() / 1000)} s, ${secondsToConvert} of it ours`)
  const faults = found.filter(({ verdict }) => verdict !== 'unread').sort((a, b) => a.source.length - b.source.length)
  if (faults.length) console.log(`\nNot the same: ${faults.length}. The shortest:`)
  for (const { path, line, way, verdict, source, text, message } of faults.slice(0, 40)) {
    console.log(`  ${way}, ${verdict}: ${short(source)}\n      ${way === 'read' ? 'we read' : 'saved as'}: ${short(text)}${message ? `\n      ${short(message)}` : ''}\n      ${path}:${line}`)
  }
  if (jsonFile) writeFileSync(jsonFile, JSON.stringify(found, null, 1))
}
