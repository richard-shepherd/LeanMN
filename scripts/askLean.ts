/**
 * Runs Lean's own parser, for the checks that need it as the judge: `syntaxCheck.ts`, `leanSurvey.ts` and `typingSurvey.ts`. It uses a project's
 * Mathlib and version of Lean, and only reads them.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'

export const PROJECT = 'D:/code/Lean/Scratchpad'
/** Each loads Mathlib, which takes a few seconds, and 2 GB or so. */
const WORKERS = Number(process.env.LEANMN_WORKERS ?? 12)

/** Runs one of our `.lean` scripts, with `input` in a file that it finds by `variable`. Returns what it writes, to the same name with `.out` after it. */
export async function runLean(script: string, variable: string, input: string, project = PROJECT): Promise<string> {
  const packages = join(project, '.lake/packages')
  const toolchain = readFileSync(join(project, 'lean-toolchain'), 'utf8').trim().replace('/', '--').replace(':', '---')
  const lean = join(homedir(), '.elan/toolchains', toolchain, 'bin/lean')
  const dir = mkdtempSync(join(tmpdir(), 'leanmn-'))
  try {
    const file = join(dir, 'input')
    writeFileSync(file, input)
    const env = { ...process.env, [variable]: file, LEAN_PATH: readdirSync(packages).map((name) => join(packages, name, '.lake/build/lib/lean')).join(delimiter) }
    await new Promise<void>((done, fail) => {
      const process = spawn(lean, [resolve(import.meta.dirname, script)], { env })
      // Lean's parser panics, harmlessly, after an error at a character of several bytes, so what it says only matters if it fails.
      let said = ''
      for (const stream of [process.stdout, process.stderr]) stream.setEncoding('utf8').on('data', (text: string) => (said += text))
      process.once('error', fail).once('close', (code) => (code === 0 ? done() : fail(new Error(`${script} ended with ${code}\n${said}`))))
    })
    return readFileSync(`${file}.out`, 'utf8')
  } finally {
    rmSync(dir, { recursive: true })
  }
}

/** Whether `text` means the same as what's at `start` to `end` of a file, once its line endings are `\n`. */
export interface Check {
  start: number
  end: number
  text: string
  /** Whether it's part of a command, such as a line, rather than an expression. */
  isLine?: boolean
}
/** What each means is in `leanJudge.lean`. */
export type Verdict = 'same' | 'different' | 'apart' | 'refused' | 'unread'
export interface Answer {
  verdict: Verdict
  message: string
}

const IMPORTS = /^(?:public )?import (?:all )?([\w.«»]+)/gm
const NOTATION = /^(?:@\[.*\] *)?(?:scoped |public )*(?:notation3?|infix[lr]?|prefix|postfix|syntax|macro|elab|declare_syntax_cat)\b/
const SCOPE = /^(?:@\[expose\] |public |noncomputable )*(?:namespace|section|end|open(?!.*\bin$))\b/

/**
 * Only the commands of a file that are about notation, with the namespaces they're in, or nothing if it has none. For each file, all that it
 * imports is read again, which took minutes with whole files.
 */
function notationIn(path: string): string {
  // Each command starts at the left.
  const commands = readFileSync(path, 'utf8').replaceAll('\r\n', '\n').replaceAll(/\/-[^]*?-\//g, '').split(/\n(?=\S)/)
  return commands.some((c) => NOTATION.test(c)) ? commands.filter((c) => NOTATION.test(c) || SCOPE.test(c)).join('\n') : ''
}

/** The notation that a file imports from its own project, directly or not, by file, in the order that Lean would load them. */
const importsOf = new Map<string, Map<string, string>>()
function notationFrom(path: string): Map<string, string> {
  const known = importsOf.get(path)
  if (known) return known
  const found = new Map<string, string>()
  importsOf.set(path, found)
  for (const [, name] of readFileSync(path, 'utf8').matchAll(IMPORTS)) {
    const file = `${name!.replaceAll(/[«»]/g, '').replaceAll('.', '/')}.lean`
    let root = dirname(path)
    while (!existsSync(join(root, file)) && dirname(root) !== root) root = dirname(root)
    const imported = join(root, file)
    if (isImported(imported) || !existsSync(imported)) continue
    for (const [other, notation] of [...notationFrom(imported)]) found.set(other, notation)
    const notation = notationIn(imported)
    if (notation) found.set(imported, notation)
  }
  return found
}

/** Has Lean judge each check, in the file that it's in. The answers are in the order of the checks. */
export async function judge(files: { path: string; checks: Check[] }[]): Promise<Answer[][]> {
  const answers: Answer[][] = files.map(() => [])
  const shares = Array.from({ length: WORKERS }, () => ({ size: 0, files: [] as number[] }))
  const sizes = files.map(({ path }) => statSync(path).size)
  // The largest first, each to whichever has the least to do.
  for (const i of files.keys().toArray().filter((i) => files[i]!.checks.length).sort((a, b) => sizes[b]! - sizes[a]!)) {
    const share = shares.reduce((least, s) => (s.size < least.size ? s : least))
    share.files.push(i)
    share.size += sizes[i]!
  }
  await Promise.all(
    shares.filter((share) => share.files.length).map(async (share) => {
      const orders = share.files.map((i) => files[i]!.checks.keys().toArray().sort((a, b) => files[i]!.checks[a]!.start - files[i]!.checks[b]!.start))
      const jobs = share.files.map((i, n) => {
        const { path, checks } = files[i]!
        const inBytes = bytePositions(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'), checks.flatMap(({ start, end }) => [start, end]))
        return {
          path,
          isImported: isImported(path),
          notationFrom: isImported(path) ? [] : [...notationFrom(path).values()],
          checks: orders[n]!.map((c) => checks[c]!).map(({ start, end, text, isLine }) => ({ start: inBytes.get(start), end: inBytes.get(end), text, isLine: isLine ?? false })),
        }
      })
      const lines = (await runLean('leanJudge.lean', 'LEANMN_JOBS', JSON.stringify(jobs))).trimEnd().split('\n')
      const expected = orders.reduce((sum, order) => sum + order.length, 0)
      if (lines.length !== expected) throw new Error(`Lean answered ${lines.length} of ${expected}`)
      let line = 0
      share.files.forEach((i, n) => {
        for (const c of orders[n]!) {
          const [verdict, message] = lines[line++]!.split('\t')
          answers[i]![c] = { verdict: verdict as Verdict, message: message ?? '' }
        }
      })
    }),
  )
  return answers
}

/** Whether it's part of Mathlib's library, which is all imported. */
const isImported = (path: string) => path.replaceAll('\\', '/').includes('/mathlib/Mathlib/')

/** Where each position in the text is in its UTF-8. */
function bytePositions(text: string, positions: number[]): Map<number, number> {
  const found = new Map<number, number>()
  let last = 0
  let bytes = 0
  for (const position of [...new Set(positions)].sort((a, b) => a - b)) {
    bytes += Buffer.byteLength(text.slice(last, position))
    last = position
    found.set(position, bytes)
  }
  return found
}

/** Cases for the judge, in `leanJudgeCases.lean`: what each should be, what's in the file, and what it's compared with. */
const CASES: [Verdict, string, string, 'line'?][] = [
  ['same', 'n ! + 1 = 2 * n - 1', '((n) ! + 1) = ((2 * n) - 1)'],
  ['different', 'n ! + 1 = 2 * n - 1', 'n ! + 1 = 2 * (n - 1)'],
  ['refused', 'n ! + 1 = 2 * n - 1', 'n ! + = 2'],
  ['same', '(n + 1) * 2 <= n ⊞⊞ 1', '((n + 1) * 2) ≤ (n ⊞⊞ 1)'],
  ['different', '(n + 1) * 2 <= n ⊞⊞ 1', 'n + 1 * 2 ≤ (n ⊞⊞ 1)'],
  ['same', '∑ i ∈ Finset.range n, i + 1 = 3', '(∑ i ∈ Finset.range n, i) + 1 = 3'],
  ['different', '∑ i ∈ Finset.range n, i + 1 = 3', '(∑ i ∈ Finset.range n, (i + 1)) = 3'],
  ['apart', 'range n, i', 'x'],
  ['same', 'have h2 : ∑ i ∈ Finset.range n, i + 1 = 3', 'have h2 : (∑ i ∈ Finset.range n, i) + 1 = 3', 'line'],
  ['different', 'have h2 : ∑ i ∈ Finset.range n, i + 1 = 3', 'have h2 : ∑ i ∈ Finset.range n, (i + 1) = 3', 'line'],
  ['refused', 'have h2 : ∑ i ∈ Finset.range n, i + 1 = 3', 'have h2 : ∑ i ∈ , (i + 1) = 3', 'line'],
  ['different', 'g ∈ SL(2, ℤ)', 'g ∈ SL (2, ℤ)'],
  ['unread', 'm ⊞⊞ 1 = 2', 'n'],
  ['same', 'k = 2', '(k) = 2'],
]

/** Makes sure that the judge still sees faults, as a survey where all is the same would look just like one that checks nothing. */
export async function checkJudge(): Promise<void> {
  const path = resolve(import.meta.dirname, 'leanJudgeCases.lean')
  const text = readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
  const checks = CASES.map(([, source, changed, isLine]): Check => {
    const start = text.indexOf(source)
    return { start, end: start + source.length, text: changed, isLine: isLine === 'line' }
  })
  const [answers] = await judge([{ path, checks }])
  CASES.forEach(([verdict, source, changed], i) => {
    if (answers![i]!.verdict !== verdict) throw new Error(`The judge says that '${changed}', for '${source}', is ${answers![i]!.verdict}, not ${verdict}`)
  })
}
