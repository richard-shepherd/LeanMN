/**
 * Has Lean's own parser check the Lean we write, and how we read it. Run with `npm run test:syntax [-- project]`, before
 * committing changes to conversion and after Mathlib updates. It takes about 15 seconds, and only reads the project
 * (by default the Scratchpad), for its Mathlib and its version of Lean.
 *
 * The expressions are from `test/randomMath.ts`. Each is checked against itself printed with every part in brackets,
 * which can be read in only one way. Lean should read these the same, brackets aside:
 * - printed: what `toLean` gives
 * - typed: what `fromLatex` gives for its drawing
 * - bare: the same, with the brackets left off its stacked fractions, as someone may well type it
 * - read: its Lean without any brackets, against what our parser makes of that. Math that we draw and Lean refuses is
 *   only counted, as we leave it to Lean to say what's valid.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { fromLatex } from '../src/core/fromLatex.ts'
import { UnsupportedError, parseExpr } from '../src/core/parser.ts'
import { toLatex } from '../src/core/toLatex.ts'
import { toLean } from '../src/core/toLean.ts'
import type { Expr } from '../src/core/tree.ts'
import { NAMES, inFull, pairs, randomExpr, randomFrom, withoutBrackets } from '../test/randomMath.ts'

const project = process.argv[2] ?? 'D:/code/Lean/Scratchpad'
const RANDOM = 12_000
/** Ones that went wrong, and are too rare to leave to chance. */
const EXAMPLES = ['n % f x * (y)', '(a ∘ f b) ^ c', '|(|a| / b)|']

type Way = 'printed' | 'typed' | 'bare' | 'read'
interface Case {
  way: Way
  /** What was written, or the LaTeX that couldn't be converted. */
  text: string
  meant: string
}

const WRITTEN: Way[] = ['printed', 'typed', 'bare']
/**
 * Failures that are known, by cause, so that new ones stand out. `f` is the only function in the expressions. When one is
 * fixed, the check says so, and it should come off the list. All but the last three are for step 3 of `review-plan.md`.
 */
const KNOWN: { cause: string; ways: Way[]; matches: RegExp }[] = [
  { cause: '`x ^ -1` needs brackets', ways: WRITTEN, matches: /\^ -/ },
  { cause: '`√f x`, `√#s` and `√∑ …` need brackets', ways: WRITTEN, matches: /√(f |[#∑∏⋃⋂])/ },
  { cause: '`n !` needs brackets before `-`, `!`, `|`, `‖` and `ᶜ`', ways: WRITTEN, matches: /! ?[-!|‖ᶜ]/ },
  { cause: 'bars directly inside bars need brackets', ways: WRITTEN, matches: /\| ?\|/ },
  { cause: "`\\` doesn't chain, nor follow `*`, `/`, `%` or `∩`", ways: WRITTEN, matches: /[*/%∩\\] .*\\/ },
  { cause: '`#s` needs brackets as an argument, and before `!` and `ᶜ`', ways: WRITTEN, matches: /f .*#|#.*[!ᶜ]/ },
  { cause: 'a factorial as an argument, followed by another, becomes a product', ways: ['typed', 'bare'], matches: /f .*! ?\*/ },
  { cause: 'a stacked fraction beside `%`, `∘`, `∩`, `\\`, `#` or `!` loses its grouping', ways: ['bare'], matches: /[%∘∩\\#!]/ },
  { cause: "a power of `n!` or `sᶜ` can't be converted", ways: ['typed', 'bare'], matches: /(!|\\complement\})\^/ },
  { cause: 'a power of `a ∘ f b` goes to the `b`', ways: ['typed', 'bare'], matches: /∘ .*\^/ },
  { cause: 'in `n % f x * (y)`, also after `∩` and `\\`, the `(y)` becomes an argument of `f`', ways: ['typed', 'bare'], matches: /[%∩\\] f .*\(/ },
  // Whether to go on drawing these two is the user's to decide (see the notes' open questions).
  { cause: '`√f x` is read as √(f x)', ways: ['read'], matches: /√f / },
  { cause: '`n ! - 1` and `n !ᶜ` are read as if `!` ended there', ways: ['read'], matches: /! ?[-ᶜ]/ },
  // Lean refuses these alone, but not always after `∀ x,` or `∑ x,`, where what's left over goes outside.
  { cause: "chains of `↔`, and of `\\`, which Lean doesn't have", ways: ['read'], matches: /↔.*↔|[*/%∩\\] .*\\/ },
]

/** Takes away the brackets around each fraction that has nothing else in them, as the layout shows what it holds. */
function bareFractions(latex: string): string {
  const open = '\\left('
  const close = '\\right)'
  for (let start = latex.indexOf(`${open}\\frac{`); start >= 0; start = latex.indexOf(`${open}\\frac{`, start + 1)) {
    let end = start + `${open}\\frac`.length
    for (let box = 0; box < 2; box++) {
      let depth = 0
      do {
        if (latex[end] === '\\') end++
        else if (latex[end] === '{') depth++
        else if (latex[end] === '}') depth--
        end++
      } while (depth > 0)
    }
    // Nobody would leave them off in `(a / b).symm`.
    if (latex.startsWith(close, end) && latex[end + close.length] !== '.') {
      latex = latex.slice(0, start) + latex.slice(start + open.length, end) + latex.slice(end + close.length)
    }
  }
  return latex
}

const cases = new Map<string, Case>()
const failures: { case: Case; problem: string }[] = []

function add(way: Way, text: string, e: Expr) {
  const meant = inFull(e)
  cases.set([way, text, meant].join('\t'), { way, text, meant })
}
/** Does something that gives up on what isn't supported. */
function attempt(action: () => void, givingUp: (message: string) => void = () => {}) {
  try {
    action()
  } catch (e) {
    if (!(e instanceof UnsupportedError)) throw e
    givingUp(e.message)
  }
}
const type = (way: Way, latex: string, e: Expr) =>
  attempt(
    () => add(way, fromLatex(latex, undefined, NAMES), e),
    (problem) => failures.push({ case: { way, text: latex, meant: inFull(e) }, problem }),
  )

const random = randomFrom(1)
for (const e of [...EXAMPLES.map((text) => parseExpr(text)), ...pairs(), ...Array.from({ length: RANDOM }, () => randomExpr(random, 3, 0.1))]) {
  add('printed', toLean(e), e)
  const latex = toLatex(e)
  type('typed', latex, e)
  if (bareFractions(latex) !== latex) type('bare', bareFractions(latex), e)
  const text = withoutBrackets(e)
  attempt(() => add('read', text, parseExpr(text)))
}

/** For each line of `text<TAB>text`, whether Lean reads both the same, as `syntaxCheck.lean` puts it. */
function askLean(lines: string[]): string[] {
  const packages = join(project, '.lake/packages')
  const toolchain = readFileSync(join(project, 'lean-toolchain'), 'utf8').trim().replace('/', '--').replace(':', '---')
  const lean = join(homedir(), '.elan/toolchains', toolchain, 'bin/lean')
  const dir = mkdtempSync(join(tmpdir(), 'leanmn-syntax-'))
  try {
    const file = join(dir, 'cases')
    writeFileSync(file, lines.join('\n'))
    execFileSync(lean, [resolve(import.meta.dirname, 'syntaxCheck.lean')], {
      env: { ...process.env, LEANMN_CASES: file, LEAN_PATH: readdirSync(packages).map((name) => join(packages, name, '.lake/build/lib/lean')).join(delimiter) },
      stdio: 'inherit',
    })
    return readFileSync(`${file}.out`, 'utf8').split('\n')
  } finally {
    rmSync(dir, { recursive: true })
  }
}

const all = [...cases.values()]
const answers = askLean(all.map(({ text, meant }) => `${text}\t${meant}`))
if (answers.length !== all.length) throw new Error(`Lean answered ${answers.length} of ${all.length}`)

let onlyDrawn = 0
for (const [i, answer] of answers.entries()) {
  const [result, message] = answer.split('\t')
  const checked = all[i]!
  if (result === 'same') continue
  // Something Lean can't read even in full is a mistake in `randomMath.ts`, whichever way it came.
  if (result === 'refused' && checked.way === 'read') onlyDrawn++
  else failures.push({ case: checked, problem: message ?? 'Lean reads it differently' })
}

const causesOf = ({ way, text }: Case) => KNOWN.filter(({ ways, matches }) => ways.includes(way) && matches.test(text))
const isNew = failures.filter((failure) => causesOf(failure.case).length === 0)
// A failure with several causes doesn't show that each of them is still there.
const counts = KNOWN.map((known) => failures.filter((failure) => causesOf(failure.case).length === 1 && causesOf(failure.case)[0] === known).length)

console.log(`${all.length} checked; ${onlyDrawn} more that Lean refuses are drawn, which is left to Lean`)
console.log(`${failures.length - isNew.length} known failures:`)
KNOWN.forEach(({ cause, ways }, i) => console.log(`  ${counts[i] ? String(counts[i]).padStart(4) : 'NONE'}  ${ways.includes('read') ? 'reading: ' : ''}${cause}`))
if (counts.includes(0)) console.log('Those with none seem to be fixed: take them off the list in scripts/syntaxCheck.ts')
if (isNew.length) {
  console.log(`${isNew.length} NEW failures, the shortest first:`)
  isNew.sort((a, b) => a.case.text.length - b.case.text.length)
  for (const { case: { way, text, meant }, problem } of isNew.slice(0, 30)) console.log(`  ${way}: ${text}\n    meant: ${meant}\n    ${problem}`)
} else console.log('No new failures')
if (isNew.length || counts.includes(0)) process.exitCode = 1
