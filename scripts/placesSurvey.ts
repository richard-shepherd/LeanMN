/**
 * Surveys a folder of Lean files (by default Mathlib, in the Scratchpad project's packages) for math in places
 * that the range scanner doesn't look: symbols such as `=`, `≤` and `∀` outside every range it finds, counted
 * by the keyword and bracket they come after. Run with `npm run survey:places [-- --every 5] [-- folder ...]`.
 *
 * It only finds math that has one of these symbols, and counts places, not whether their notation can be
 * drawn: `npm run survey` is for that. Many of the places it lists aren't worth drawing.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tokenize } from '../src/core/lexer.ts'
import { findMathRanges } from '../src/core/scanner.ts'

const DEFAULT = 'D:/code/Lean/Scratchpad/.lake/packages/mathlib/Mathlib'
const args = process.argv.slice(2)
const option = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
/** Only reads one file in this many. */
const every = Number(option('--every') ?? 1)
/** How many places to list. */
const top = Number(option('--top') ?? 50)
const dirs = args.length ? args : [DEFAULT]

const SYMBOLS = new Set('= ≠ < > ≤ ≥ <= >= ∧ ∨ ¬ ↔ ∈ ∉ ⊆ ⊂ ∣ ≡ ∀ ∃'.split(' '))
const OPENERS = new Set('( { [ ⦃ ⟨'.split(' '))
const CLOSERS = new Set(') } ] ⦄ ⟩'.split(' '))
/** What a place is named after: the nearest of these before it. */
const WORDS = new Set(
  `suffices by_cases by_cases! by_contra by_contra! rintro intro intros wlog obtain rsuffices rcases have haveI let letI set
   show change calc if then else match fun variable def abbrev structure class inductive instance axiom theorem lemma example
   opaque initialize where extends induction cases cases' at from exact refine apply specialize replace convert convert_to conv
   trans use contrapose push_neg generalize rw erw simp simpa simp_rw dsimp norm_num field_simp positivity linarith nlinarith
   gcongr rel numbers extra addarith cancel choose assume case next notation macro syntax infix termination_by decreasing_by
   interval_cases exists lift subst filter_upwards constructor set_option attribute open return for unless while do`.split(/\s+/),
)
/** How far back to look for one of them, in tokens. */
const REACH = 400

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === '.lake') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else if (name.endsWith('.lean')) out.push(path)
  }
  return out
}

const places = new Map<string, { count: number; examples: string[] }>()
let total = 0
let inside = 0
const files = dirs.flatMap((dir) => walk(dir)).filter((_, i) => i % every === 0)

for (const file of files) {
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const tokens = tokenize(text)
  const ranges = findMathRanges(text, 'all')
  let next = 0
  let coveredTo = 0
  // Several symbols in the same place count once.
  const seen = new Set<string>()
  tokens.forEach((token, i) => {
    if (token.kind !== 'sym' || !SYMBOLS.has(token.text)) return
    total++
    while (next < ranges.length && ranges[next]!.start <= token.start) coveredTo = Math.max(coveredTo, ranges[next++]!.end)
    if (token.start < coveredTo) {
      inside++
      return
    }
    let depth = 0
    let bracket = ''
    let mark = ''
    let word = '?'
    let j = i - 1
    for (; j >= 0 && i - j < REACH; j--) {
      const { kind, text: before } = tokens[j]!
      if (CLOSERS.has(before)) depth++
      else if (OPENERS.has(before)) {
        if (depth > 0) depth--
        else bracket ||= before
      } else if (depth === 0) {
        if (!mark && [':', ':=', '=>', '↦'].includes(before)) mark = before
        if (kind === 'ident' && WORDS.has(before)) {
          word = before
          break
        }
      }
    }
    const place = [word, bracket && `${bracket}…`, mark].filter(Boolean).join(' ')
    if (seen.has(`${place} ${j}`)) return
    seen.add(`${place} ${j}`)
    const entry = places.get(place) ?? { count: 0, examples: [] }
    places.set(place, entry)
    entry.count++
    const lineEnd = text.indexOf('\n', token.start)
    if (entry.examples.length < 40) {
      entry.examples.push(text.slice(text.lastIndexOf('\n', token.start) + 1, lineEnd < 0 ? undefined : lineEnd).trim().slice(0, 110))
    }
  })
}

console.log(`${files.length} files. Symbols in places that are scanned: ${inside} of ${total} (${((100 * inside) / total).toFixed(1)}%)`)
console.log('\nThe other places, with the number of each and two examples:')
for (const [place, { count, examples }] of [...places].sort((a, b) => b[1].count - a[1].count).slice(0, top)) {
  console.log(`${String(count).padStart(6)}  ${place.padEnd(20)} ${examples[0]}`)
  if (examples.length > 1) console.log(`${' '.repeat(29)}${examples[examples.length >> 1]}`)
}
