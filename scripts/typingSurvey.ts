/**
 * Types lines of real Lean into the page (the one for the browser tests), one key at a time, and compares what's saved with the
 * original, to find typing that goes wrong before the user does. Run with `npm run survey:typing [-- --count 240] [-- folder ...]`.
 * It uses Edge, with no window. The default number of lines takes under a minute. `npm run survey:typing -- --wide` is for now and then: 2,000 lines,
 * from other people's repositories too, and others each time. It says which seed it used, so `--wide --seed 123` repeats it.
 *
 * Each line is typed at the end of the proof it's from, as it is there, and then as math would be typed (`asMath`): `3ab`, not
 * `3 * a * b`. Then Enter, if a field is still open. The outcomes, worst first:
 * - different: it saved something else, and gave no sign of it. These are the ones to look at.
 * - brackets: only brackets differ, in math that we can't parse, so they may or may not matter
 * - refused: the page said that the math isn't saved, or left it open. Rare, as notation that isn't drawn becomes plain Lean
 * - same, brackets that don't matter aside, as typed ones are kept
 *
 * Lean's own parser decides, with what was saved put in the line's place in its file (`askLean.ts`). Where it can't read the original, we go by ours,
 * and the line says so.
 *
 * It only types whole lines from left to right. It doesn't edit any, or check how they look.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import abbreviations from '@leanprover/unicode-input/dist/abbreviations.json' with { type: 'json' }
import { chromium, type Page } from 'playwright-core'
import { createServer } from 'vite'
import { SYMBOLS } from '../src/core/fromLatex.ts'
import { fieldSymbol } from '../src/editor/typedKeys.ts'
import { tokenize, type Token } from '../src/core/lexer.ts'
import { findMathRanges } from '../src/core/scanner.ts'
import { namesFor } from '../src/core/scope.ts'
import { toLean } from '../src/core/toLean.ts'
import type { Expr } from '../src/core/tree.ts'
import { randomFrom } from '../test/randomMath.ts'
import { judge } from './askLean.ts'

const root = resolve(import.meta.dirname, '..')
const MATHLIB = 'D:/code/Lean/Scratchpad/.lake/packages/mathlib'
/** The book's proofs, and the kinds of math nearest to them. The same number of lines is taken from each. */
const DEFAULT = [
  join(root, 'test/fixtures'),
  `${MATHLIB}/Archive/Imo`,
  `${MATHLIB}/Archive/Wiedijk100Theorems`,
  `${MATHLIB}/Mathlib/NumberTheory`,
  `${MATHLIB}/Mathlib/Algebra/Order`,
  `${MATHLIB}/Mathlib/Analysis/SpecialFunctions`,
]
const args = process.argv.slice(2)
const option = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const isWide = args.includes('--wide')
if (isWide) args.splice(args.indexOf('--wide'), 1)
const count = Number(option('--count') ?? (isWide ? 2000 : 240))
/** Which lines are picked. */
const seed = Number(option('--seed') ?? (isWide ? Math.floor(Math.random() * 1e6) : 1))
/** Milliseconds between keys. If something only goes wrong at 0, it's from typing faster than anyone does. */
const delay = Number(option('--delay') ?? 0)
/** Only lines with this in them. */
const only = option('--only')
/** Where to write every result. */
const jsonFile = option('--json')
const CORPORA = 'D:/code/Lean/Corpora'
const dirs = args.length ? args : isWide ? [...DEFAULT, ...readdirSync(CORPORA).map((name) => join(CORPORA, name))] : DEFAULT
/** Typed in at once. */
const PAGES = isWide ? 14 : 8

interface Line {
  /** What's before it: the `variable` lines above its proof, the proof so far, and the line's indentation. */
  before: string
  text: string
  /** Where it is in its file, with line endings of `\n`. */
  path: string
  start: number
}
/** Part of a line, in the order they're typed. */
interface Part {
  text: string
  isMath: boolean
}
type Style = 'as Lean' | 'as math'
type Outcome = 'different' | 'brackets' | 'refused' | 'same'
interface Result {
  outcome: Outcome
  style: Style
  line: string
  typed: string
  saved: string
  before: string
  path: string
  start: number
  /** Whether Lean was the judge. If not, it was our own parser. */
  isLeans: boolean
}

function walk(path: string): string[] {
  if (!statSync(path).isDirectory()) return path.endsWith('.lean') ? [path] : []
  return readdirSync(path).flatMap((name) => (name === '.lake' ? [] : walk(join(path, name))))
}

/** The lines of proofs and statements in a file that have some math. */
function linesOf(file: string): Line[] {
  const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const comments: { start: number; end: number }[] = []
  tokenize(text, comments)
  const ranges = findMathRanges(text)
  const lines: Line[] = []
  let variables = ''
  let proof = -1
  let start = 0
  for (const line of text.split('\n')) {
    const end = start + line.length
    if (/^(example|theorem|lemma|def|abbrev)\b/.test(line)) proof = start
    else if (/^[^\s:·]/.test(line)) proof = -1
    if (line.startsWith('variable ')) variables += `${line}\n`
    const isMath = ranges.some((r) => r.start < end && r.end > start)
    const hasComment = comments.some((c) => c.start <= end && c.end > start)
    const indent = line.length - line.trimStart().length
    if (proof >= 0 && isMath && !hasComment && (!only || line.includes(only))) {
      lines.push({ before: variables + text.slice(proof, start + indent), text: line.trim(), path: file, start: start + indent })
    }
    start = end + 1
  }
  return lines
}

interface TextbookIntegral {
  /** What's typed from the sign to the body, and the dx after it. */
  opening: string
  ending: string
  start: number
  bodyStart: number
  bodyEnd: number
  end: number
}

/** How the integrals in `e`, from `from` on, are typed as in a textbook: `∫ x in 0..1, f x ∂μ` as `∫_(0)^(1) f x dμ(x)`. */
function textbookIntegrals(e: Expr, text: string, from: number): TextbookIntegral[] | null {
  const found: TextbookIntegral[] = []
  /** If one of them can't be typed so, all the math has to be typed as Lean, and there's no result. */
  let isAll = true
  const source = ({ start, end }: Expr) => text.slice(start, end)
  const isLetter = (part: string) => /^\p{L}['₀-₉]*$/u.test(part)
  JSON.stringify(e, (_, part: Expr) => {
    if (part?.kind !== 'integral') return part
    const { op, binder, limits, set, body, measure, start, end } = part
    const name = source(binder.names[0]!)
    // `dfoo` would be a name.
    if (part.start < from || !isLetter(name) || (binder.type && (limits || set)) || (measure && !isLetter(source(measure)) && measure.kind !== 'paren')) isAll = false
    const below = limits ? `_(${source(limits.from)})^(${source(limits.to)})` : set ? `_(${source(set)})` : binder.type ? `_(${name} : ${source(binder.type)})` : ''
    found.push({ opening: `∫${op === '∫⁻' ? '^-' : ''}${below} `, ending: ` d${measure ? `${source(measure)}(${name})` : name}`, start, bodyStart: body.start, bodyEnd: body.end, end })
    return part
  })
  return isAll ? found : null
}

/** A line as math would be typed: no `*` where MN has none, and spaces only where they do something. */
function asMath({ before, text }: Line): Part[] {
  const all = before + text
  const tokens = tokenize(all)
  const parts: Part[] = []
  let pos = before.length
  for (const { start, end, expr } of findMathRanges(all).filter((r) => r.expr)) {
    const integrals = textbookIntegrals(expr!, all, before.length)
    const math = tokens.filter((t) => t.start >= Math.max(start, before.length) && t.end <= end)
    if (math.length === 0 || !integrals) continue
    const names = namesFor(all, start, end)
    const isLetter = (t?: Token) => t?.kind === 'ident' && t.text.length === 1 && names.get(t.text) === 'value'
    const isOperand = (t: Token) => t.kind !== 'sym'
    parts.push({ text: all.slice(pos, math[0]!.start), isMath: false })
    let typed = ''
    /** For each open bracket, whether it's all of an exponent, denominator or root. */
    const boxes: boolean[] = []
    let last: Token | undefined
    let isInBox = false
    /** Whether the next arrow is one of a `fun` that was left out, as in math it isn't written. */
    let isMapping = false
    // Those that end in the same place, the innermost first.
    const endings = [...integrals].reverse().sort((a, b) => a.bodyEnd - b.bodyEnd)
    const endIntegrals = (at: number) => {
      while (endings[0] && endings[0].bodyEnd <= at) {
        typed += endings.shift()!.ending
        isInBox = false
      }
    }
    math.forEach((t, i) => {
      endIntegrals(t.start)
      const integral = integrals.find(({ start }) => start === t.start)
      if (integral) {
        typed += integral.opening
        last = t
      }
      if (integrals.some((n) => (t.start >= n.start && t.start < n.bodyStart) || (t.start >= n.bodyEnd && t.start < n.end))) return
      // As math, `f fun x ↦ x` would need brackets, and so would `fun x : ℝ ↦ x`, as a `:` ends the math. Without them, it's typed as Lean.
      const hasType = math.slice(i, math.findIndex((u, j) => j > i && (u.text === '=>' || u.text === '↦'))).findIndex((u) => u.text === ':') === 2
      if (t.text === 'fun' && (!last || (last.kind === 'sym' && last.text !== ')')) && (last?.text === '(' || !hasType)) {
        isMapping = true
        return
      }
      if (isMapping && (t.text === '=>' || t.text === '↦')) {
        typed += '↦'
        isMapping = false
        last = t
        return
      }
      const next = math[i + 1]
      const isJuxtaposed = last && (isLetter(last) || last.kind === 'num' || last.text === ')') && (isLetter(next) || next?.text === '(')
      if (t.text === '*' && isJuxtaposed) return
      const isArgument = math[i - 1] === last && last && t.start > last.end && (isOperand(last) || last.text === ')') && (isOperand(t) || '(√⟨{|‖#∅⊤⊥∞↑'.includes(t.text))
      if (t.text === '\\' || last?.text === '\\' || isArgument || (isInBox && t.text !== ')' && !/^[\^,]$/.test(t.text))) typed += ' '
      typed += t.text
      const startsBox = ['^', '/', '√'].includes(last?.text ?? '') || (isInBox && isArgument)
      if (t.text === '(') boxes.push(startsBox)
      isInBox = t.text === ')' ? (boxes.pop() ?? false) : isOperand(t) && startsBox
      last = t
    })
    endIntegrals(end)
    parts.push({ text: typed, isMath: true })
    pos = math.at(-1)!.end
  }
  return [...parts, { text: all.slice(pos), isMath: false }]
}

/** Each symbol's shortest abbreviation, for the text. */
const inText = new Map<string, string>()
for (const [name, symbol] of Object.entries(abbreviations as Record<string, string>)) {
  if (name.length < (inText.get(symbol)?.length ?? Infinity)) inText.set(symbol, name)
}
const names = Object.keys(abbreviations)
/** The same for a math field. */
const inField = new Map<string, string>([['→', 'implies']])
for (const name of [...SYMBOLS.keys(), 'ssubset']) {
  const symbol = fieldSymbol(name)!
  if (!inField.has(symbol)) inField.set(symbol, name)
}
/** Typed the same in Lean and in a field, but for `!=`. */
const ON_KEYBOARD: Record<string, string> = { '≤': '<=', '≥': '>=', '≠': '!=' }

const isFieldOpen = (page: Page) => page.evaluate(() => document.querySelector('math-field') !== null)

/** Types some text. Returns false if it has a symbol that can't be typed where it is. */
async function type(page: Page, text: string, style: Style): Promise<boolean> {
  const press = async (key: string) => {
    await page.keyboard.press(key === ' ' ? 'Space' : key)
    if (delay) await page.waitForTimeout(delay)
  }
  const characters = [...text]
  /** Where there's a `¹` that was typed with its `⁻`. */
  let typedAt = -1
  for (const [i, c] of characters.entries()) {
    // Whether or not the field is still open: after `f x`, a `\-1` turns it into Lean.
    if (i === typedAt) continue
    if (/[\x20-\x7e]/.test(c)) {
      await press(c)
      continue
    }
    if (style === 'as Lean') {
      const name = inText.get(c)
      if (!name) return false
      await press('\\')
      for (const letter of name) await press(letter)
      const next = characters[i + 1]
      if (next === ' ' || (next && (/[^\x20-\x7e]/.test(next) || !names.some((n) => n.startsWith(name + next))))) continue
      await press(' ')
      // In the text, the space is there too.
      if (!(await isFieldOpen(page))) await press('Backspace')
      continue
    }
    // `ℝ≥0` is a name.
    const keys = /[ℝℚ]/.test(characters[i - 1] ?? '') ? undefined : ON_KEYBOARD[c]
    // In the text, `!=` is something else in Lean.
    if (keys && (c !== '≠' || (await isFieldOpen(page)))) {
      for (const key of keys) await press(key)
      continue
    }
    const digit = '₀₁₂₃₄₅₆₇₈₉'.indexOf(c)
    if (digit >= 0 && (await isFieldOpen(page))) {
      if (!/[₀-₉]/.test(characters[i - 1] ?? '')) await press('_')
      await press(String(digit))
      continue
    }
    // In a field, two abbreviations would be typed as Lean.
    if (c === '⁻' && characters[i + 1] === '¹' && (await isFieldOpen(page))) {
      for (const key of ['\\', '-', '1']) await press(key)
      if (/[a-zA-Z]|^$/.test(characters[i + 2] ?? '')) await press(' ')
      typedAt = i + 1
      continue
    }
    // The backslash may open a field, where the names are MathLive's.
    await press('\\')
    const isInField = await isFieldOpen(page)
    const name = (isInField ? inField : inText).get(c) ?? inText.get(c)
    if (!name) return false
    for (const letter of name) await press(letter)
    // This finishes it, and in the text it's a space too.
    const next = characters[i + 1]
    // In the text, the start of a limit opens a field.
    if (c === '∫' && (next === '_' || next === '^')) continue
    if (isInField) {
      if (next === undefined || /[a-zA-Z]/.test(next) || names.some((n) => n.startsWith(name + next))) await press(' ')
    }
    else if (characters[i + 1] !== ' ') {
      await press(' ')
      await press('Backspace')
    }
  }
  return true
}

const withoutParens = (e: Expr): Expr =>
  JSON.parse(JSON.stringify(e, (key, value) => {
    // `∫ (x : ℝ), f x` is `∫ x : ℝ, f x`.
    if (key === 'bracketed') return undefined
    while (value?.kind === 'paren') value = value.body
    return value
  })) as Expr

const words = (text: string) => tokenize(text).map(({ text: t }) => (t === '<=' ? '≤' : t === '>=' ? '≥' : t))

/** The text's tokens, with only the brackets that Lean needs in the math that we can parse. */
function normal(text: string): string {
  let result = ''
  let pos = 0
  for (const { start, end, expr } of findMathRanges(text, 'all')) {
    // Ranges can overlap while a bracket is open.
    if (!expr || start < pos) continue
    result += `${text.slice(pos, start)} ${toLean(withoutParens(expr))} `
    pos = end
  }
  return words(result + text.slice(pos)).join(' ')
}

function compare(original: string, saved: string, isRefused: boolean): Outcome {
  // In math, a function is typed with `↦`.
  const withArrows = (text: string) => normal(text.replaceAll('=>', '↦'))
  if (withArrows(original) === withArrows(saved)) return 'same'
  if (isRefused) return 'refused'
  const withoutBrackets = (text: string) => words(text).filter((t) => t !== '(' && t !== ')').join(' ')
  const isParsed = (text: string) => findMathRanges(text, 'all').at(-1)?.expr !== null
  return withoutBrackets(original) === withoutBrackets(saved) && !isParsed(original) ? 'brackets' : 'different'
}

/** The document, once it has stopped changing, as the page's edits take a moment. */
async function savedText(page: Page): Promise<string> {
  let last: string | undefined
  for (;;) {
    const text = await page.evaluate(() => window.testHost.document())
    if (text === last) return text
    last = text
    await page.waitForTimeout(50)
  }
}

async function check(page: Page, line: Line, style: Style): Promise<Result | null> {
  const { text } = line
  // As the page saves it, so that what was typed can be told apart.
  const before = line.before.replace(/[ \t]+(?=\n)/g, '')
  const parts = style === 'as Lean' ? [{ text, isMath: false }] : asMath(line)
  const typed = parts.map((part) => part.text).join('')
  if (style === 'as math' && typed === text) return null
  await page.evaluate((t) => window.testHost.open(t), before)
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+End')
  let isTypeable = true
  for (const part of parts) {
    if (!isTypeable) break
    // Where the page doesn't open a field by itself, someone would with Ctrl+M.
    if (part.isMath && !(await isFieldOpen(page))) await page.keyboard.press('Control+m')
    isTypeable = await type(page, part.text, style)
  }
  // After something unfinished, Enter opens a field on the next line, and a second one closes that.
  for (let i = 0; i < 2 && (await isFieldOpen(page)); i++) await page.keyboard.press('Enter')
  const document = await savedText(page)
  const isRefused = !isTypeable || (await page.evaluate(() => window.document.querySelector('math-field, .math.unsaved') !== null))
  const outcome = compare(before + text, document, isRefused)
  return { outcome, style, line: text, typed, path: line.path, start: line.start, isLeans: false, saved: document.startsWith(before) ? document.slice(before.length).trim() : document, before }
}

const random = randomFrom(seed)
const jobs = dirs.flatMap((dir) => {
  const lines = walk(dir).flatMap(linesOf)
  const picked: Line[] = []
  while (picked.length < count / dirs.length && lines.length > 0) picked.push(lines.splice(Math.floor(random() * lines.length), 1)[0]!)
  return picked
})
const lineCount = jobs.length

const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 }, logLevel: 'warn' })
await server.listen()
const url = new URL('test/page/index.html', server.resolvedUrls!.local[0]).href
const browser = await chromium.launch({ channel: 'msedge' })
const results: Result[] = []
const errors: string[] = []
await Promise.all(
  Array.from({ length: PAGES }, async () => {
    const page = await (await browser.newContext()).newPage()
    await page.goto(url)
    await page.waitForFunction(() => 'testHost' in window)
    let line: Line | undefined
    page.on('pageerror', (e) => errors.push(`${e.message}, while typing ${line?.text}`))
    while ((line = jobs.pop())) {
      for (const style of ['as Lean', 'as math'] as const) {
        const result = await check(page, line, style)
        if (result) results.push(result)
      }
    }
  }),
)
await browser.close()
await server.close()

/** Has Lean judge what was saved, where the page didn't say that it wasn't. */
async function judgeAll() {
  const judged = results.filter((r) => r.outcome !== 'refused' && r.saved !== r.line)
  const files = [...Map.groupBy(judged, (r) => r.path)]
  const answers = await judge(files.map(([path, all]) => ({ path, checks: all.map(({ start, line, saved }) => ({ start, end: start + line.length, text: saved, isLine: true })) })))
  files.forEach(([, all], i) =>
    all.forEach((result, j) => {
      const { verdict } = answers[i]![j]!
      if (verdict === 'unread') return
      const outcome = verdict === 'same' ? 'same' : 'different'
      if (outcome === 'different' && result.outcome === 'same') hidden.push(result)
      result.outcome = outcome
      result.isLeans = true
    }),
  )
}
/** Those that our own parser would have let through. */
const hidden: Result[] = []
const typedIn = Math.round(performance.now() / 1000)
await judgeAll()

const OUTCOMES: Outcome[] = ['different', 'brackets', 'refused', 'same']
console.log(`${lineCount} lines with seed ${seed}, typed in ${typedIn} s, and judged by Lean in ${Math.round(performance.now() / 1000) - typedIn}:`)
for (const style of ['as Lean', 'as math']) {
  const of = (outcome: Outcome) => results.filter((r) => r.style === style && r.outcome === outcome).length
  console.log(`  ${style}: ${OUTCOMES.map((outcome) => `${of(outcome)} ${outcome}`).join(', ')}`)
}
for (const outcome of OUTCOMES.slice(0, 3)) {
  const found = results.filter((r) => r.outcome === outcome)
  if (found.length) console.log(`\n${outcome}:`)
  for (const result of found) {
    const { typed, saved, line, style, isLeans } = result
    const note = hidden.includes(result) ? '   (only Lean sees it)' : isLeans || outcome === 'refused' ? '' : '   (by our parser)'
    console.log(`  ${typed}${note}\n    → ${saved}${style === 'as math' ? `\n    of ${line}` : ''}`)
  }
}
for (const error of errors) console.log(`\nError on the page: ${error}`)
if (jsonFile) writeFileSync(jsonFile, JSON.stringify(results, null, 2))
