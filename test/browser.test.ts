/**
 * Types into the real page, in Edge, and checks what ends up in the document. The page is
 * `test/page`, the editor with a stand-in host that keeps the document in memory.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { parseExpr } from '../src/core/parser.ts'
import { toLatex, toLatexLines } from '../src/core/toLatex.ts'
import { toLean } from '../src/core/toLean.ts'
import { findPieces } from '../src/editor/pieces.ts'
import { pairs, randomExpr, randomFrom } from './randomMath.ts'
import type {} from './page/infoview.ts'
import type { TestHost } from './page/main.ts'

const START = `import Mathlib

example {x y : ℝ} (h : x = 2) : x = 1 := by
  calc
    x = y := by ring
    _ = 2 * x := by ring

example {a b : ℝ} : a = b := by
  simp
`

let server: ViteDevServer
let url: string
let browser: Browser
let page: Page
const errors: string[] = []

beforeAll(async () => {
  server = await createServer({
    root: resolve(import.meta.dirname, '..'),
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'warn',
  })
  await server.listen()
  url = new URL('test/page/index.html', server.resolvedUrls!.local[0]).href
  browser = await chromium.launch({ channel: 'msedge' })
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await server?.close()
})

declare const testHost: TestHost

/** Opens a new page showing `text`, which it can't edit if `readOnly`. */
async function open(text: string, readOnly = false) {
  page = await (await browser.newContext()).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await page.waitForFunction(() => 'testHost' in window)
  await page.evaluate(([t, r]) => testHost.open(t, r), [text, readOnly] as const)
  await page.waitForSelector('.cm-line')
}
beforeEach(() => void (errors.length = 0))
afterEach(async () => {
  await page.context().close()
  expect(errors).toEqual([])
})

/** A change to the document made elsewhere, as by VS Code's text editor. */
const change = (text: string) => page.evaluate((t) => testHost.change(t), text)
const file = () => page.evaluate(() => testHost.document())
const fileIs = (text: string) => vi.waitFor(async () => expect(await file()).toBe(text), 3000)
const pause = (ms: number) => page.waitForTimeout(ms)
const press = (key: string) => page.keyboard.press(key)
async function type(text: string) {
  for (const c of text) {
    if (c === '\n') await press('Enter')
    else await page.keyboard.type(c)
    await pause(10)
  }
}
async function openMath(index: number) {
  await page.locator('.math').nth(index).click()
  await page.waitForSelector('math-field')
  await pause(100)
}
async function goToEnd() {
  await page.locator('.cm-line').first().click()
  await press('Control+End')
}

test('a proof typed straight through is saved', { timeout: 30_000 }, async () => {
  await open(START)
  await goToEnd()
  await type('\nexample {x : \\R} (h : 3x = 6) : x^2/4>=1 := by\n  calc\n  x^2/4 = (3x)^2/36 := by ring\n_ = 1 := by rw [h]')
  await fileIs(`${START}
example {x : ℝ} (h : 3 * x = 6) : x ^ 2 / 4 ≥ 1 := by
  calc
    x ^ 2 / 4 = (3 * x) ^ 2 / 36 := by ring
    _ = 1 := by rw [h]
`)
})

const TAXICAB = `import Mathlib

example :
    ∃ a b c d : ℕ,
    a ^ 3 + b ^ 3 = 1729 ∧
    c ^ 3 + d ^ 3 = 1729 ∧
    a ≠ c ∧
    a ≠ d := by
  sorry
`
/** Opens a new page with `text`, and the cursor at its end. */
async function openAgain(text: string) {
  if (page && !page.isClosed()) await page.context().close()
  await open(text)
  await goToEnd()
}
const fieldCount = () => page.locator('math-field').count()

test('math is typed on several lines with one Enter after each that is not finished', { timeout: 60_000 }, async () => {
  for (const finish of [' ', '\t']) {
    await openAgain('import Mathlib\n\nexample :\n    ')
    const and = async (line: string) => {
      await type(`${line} \\and`)
      await (finish === '\t' ? press('Tab') : type(' '))
      await press('Enter')
      expect(await fieldCount()).toBe(1)
    }
    await type('\\ex a b c d : \\N,\n')
    await and('a^3+b^3=1729')
    await and('c^3+d^3=1729')
    await and('a\\ne c')
    await type('a\\ne d := by')
    await fileIs(TAXICAB.replace('\n  sorry', ''))
  }
  // Two undo steps for each line: its math, and the new line.
  await openAgain('example (a b : ℕ) :\n    ')
  await type('a=1 \\and \nb=2')
  await press('Enter')
  await fileIs('example (a b : ℕ) :\n    a = 1 ∧\n    b = 2\n')
  for (let i = 0; i < 3; i++) await press('Control+z')
  await fileIs('example (a b : ℕ) :\n')
})

test('a finished line goes on below after Shift+Enter, or Enter twice, with the operator on a line of its own or not', { timeout: 60_000 }, async () => {
  for (const key of ['Shift+Enter', 'Enter Enter']) {
    for (const [second, saved] of [['\\and\t\n', '∧\n    c ^ 3 = d ^ 3'], ['\\and ', '∧ c ^ 3 = d ^ 3']] as const) {
      await openAgain('example (a b c d : ℕ) :\n    ')
      await type('a^3=b^3')
      for (const k of key.split(' ')) await press(k)
      for (const c of second) await (c === '\t' ? press('Tab') : type(c))
      await type('c^3=d^3')
      await fileIs(`example (a b c d : ℕ) :\n    a ^ 3 = b ^ 3\n    ${saved}\n`)
      await press('Enter')
      expect(await page.locator('.math').count()).toBe(second.endsWith('\n') ? 3 : 2)
    }
  }
})

test('a bracket left open at Shift+Enter is closed on a later line', { timeout: 30_000 }, async () => {
  await openAgain('example (a b c d : ℕ) :\n    ')
  await type('(a=b')
  await press('Shift+Enter')
  await type('\\and ((c=d')
  await press('Shift+Enter')
  await type('\\or a=c) \\and b=d)')
  await fileIs('example (a b c d : ℕ) :\n    (a = b\n    ∧ ((c = d\n    ∨ a = c) ∧ b = d)\n')
  await press('Enter')
  expect(await page.locator('.math').count()).toBe(3)
})

test('a line can be added between two lines of math', { timeout: 60_000 }, async () => {
  const added = TAXICAB.replace('1729 ∧\n', '1729 ∧\n    b ≠ c ∧\n')
  for (const keys of [['End', 'Shift+Enter'], ['End', 'Enter', 'Enter']]) {
    await openAgain(TAXICAB)
    await openMath(1)
    for (const key of keys) await press(key)
    await type('b\\ne c \\and ')
    await press('Enter')
    await fileIs(added)
    expect(await fieldCount()).toBe(0)
    expect(await page.locator('.math').count()).toBe(6)
  }
})

test('Shift+Enter splits a line of math at the cursor, and Backspace or Delete joins it again', { timeout: 120_000 }, async () => {
  const line = (math: string) => `example (a b c : ℕ) (f : ℕ → ℕ) :\n    ${math} := by\n  sorry\n`
  for (const [math, moves, split] of [
    ['a = 1 ∧ b = 2', 4, 'a = 1 ∧\n    b = 2'],
    ['a = 1 ∧ b = 2', 3, 'a = 1\n    ∧ b = 2'],
    ['(a = 1 ∧ b = 2) ∨ c = 3', 5, '(a = 1 ∧\n    b = 2) ∨ c = 3'],
    ['2 * a = b', 1, '2 *\n    a = b'],
    ['∃ x : ℕ, x = a', 5, '∃ x : ℕ,\n    x = a'],
  ] as const) {
    await openAgain(line(math))
    await openMath(0)
    await press('Home')
    for (let i = 0; i < moves; i++) await press('ArrowRight')
    await press('Shift+Enter')
    await fileIs(line(split))
    expect(await fieldCount()).toBe(1)
    await press('Backspace')
    await fileIs(line(math))
    // The cursor is where the lines were joined.
    await press('Shift+Enter')
    await fileIs(line(split))
    await press('Enter')
    await openMath(0)
    await press('End')
    await press('Delete')
    await fileIs(line(math))
    await press('Shift+Enter')
    await fileIs(line(split))
  }
})

test("Shift+Enter in a fraction or an exponent says why it can't split the line", { timeout: 60_000 }, async () => {
  for (const math of ['a = (b + c) / 2', 'a = 2 ^ (b + c)']) {
    const text = `example (a b c : ℕ) :\n    ${math} := by\n  sorry\n`
    await openAgain(text)
    await openMath(0)
    await press('Home')
    for (let i = 0; i < 4; i++) await press('ArrowRight')
    await press('Shift+Enter')
    await page.waitForSelector('.unsaved-note')
    expect(await page.locator('.unsaved-note').textContent()).toContain("can't be split here")
    expect(await fieldCount()).toBe(1)
    await fileIs(text)
  }
})

test('math that is not finished can be split and joined too, and an empty new line goes with Backspace', { timeout: 60_000 }, async () => {
  const start = 'example (a b c : ℕ) :\n    '
  await openAgain(start)
  await type('a=1 \\and b=')
  for (let i = 0; i < 2; i++) await press('ArrowLeft')
  await press('Shift+Enter')
  await fileIs(`${start}a = 1 ∧\n    b =\n`)
  await press('Backspace')
  await fileIs(`${start}a = 1 ∧ b =\n`)
  await openAgain(start)
  await type('a=1 \\and \n')
  await press('Backspace')
  await type('b=2')
  await fileIs(`${start}a = 1 ∧ b = 2\n`)
  // At the start of the math, it goes to a line of its own.
  await openAgain('example (a b : ℕ) : ')
  await type('a=b')
  await press('Home')
  await press('Shift+Enter')
  await fileIs('example (a b : ℕ) :\n    a = b\n')
})

test('a split goes by what is in the field, even if the page has not heard of the last keys yet', { timeout: 30_000 }, async () => {
  await openAgain('example (a b c : ℕ) :\n    ')
  await type('a=1 \\and ')
  await page.evaluate(() => {
    const field = document.querySelector('math-field') as HTMLElement & { insert(latex: string, options: object): void; position: number }
    field.insert('b=', { silenceNotifications: true })
    field.position -= 2
  })
  await press('Shift+Enter')
  await fileIs('example (a b c : ℕ) :\n    a = 1 ∧\n    b =\n')
})

test('editing a line leaves the letters of its names as they were, and saves the brackets drawn around a mod', { timeout: 30_000 }, async () => {
  for (const [math, saved] of [
    ['ϕ + φ + ϵ + ε + ϑ + θ = x'],
    ['xᵢ + hα + é1 + é + ℓ + ϱ + ϖ + 𝕜 = x'],
    ['n % 2 * k = x', '(n % 2) * k = x'],
  ] as const) {
    if (page && !page.isClosed()) await page.context().close()
    await open(`example : ${math} := by\n  simp\n`)
    await openMath(0)
    await press('End')
    await type('+1')
    await press('Enter')
    await fileIs(`example : ${saved ?? math} + 1 := by\n  simp\n`)
  }
})

test('π and a space is a product, unless π is declared as a function or the math already applies it', { timeout: 60_000 }, async () => {
  for (const [binders, typed, lean] of [
    ['x y : ℝ', '\\pi y=x', 'π * y = x'],
    ['x y : ℝ', 'x=2\\pi y^2', 'x = 2 * π * y ^ 2'],
    ['π : ℝ → ℝ', '\\pi 2=1', 'π 2 = 1'],
    ['x y : ℝ', '\\ex \\pi:\\R \\to \\R,\\pi y=x', '∃ π : ℝ → ℝ, π y = x'],
  ] as const) {
    if (page && !page.isClosed()) await page.context().close()
    await open(START)
    await goToEnd()
    await type('\n')
    await page.evaluate((t) => testHost.change(t), `${START}\nexample {${binders}} : `)
    await press('Control+End')
    await type(typed)
    await fileIs(`${START}\nexample {${binders}} : ${lean}\n`)
  }
  for (const [math, added, lean] of [
    ['π F = x', '+\\pi x', 'π F = x + π x'],
    ['π ⌊x⌋₊ = x', '+1', 'π ⌊x⌋₊ = x + 1'],
    ['π * 2 = x', '+\\pi x', 'π * 2 = x + π * x'],
  ] as const) {
    await page.context().close()
    await open(`example {x : ℝ} : ${math} := by\n  simp\n`)
    await openMath(0)
    await press('End')
    await type(added)
    await press('Enter')
    await fileIs(`example {x : ℝ} : ${lean} := by\n  simp\n`)
  }
})

test('brackets typed around the parts of fractions and exponents reach the Lean', { timeout: 30_000 }, async () => {
  for (const [typed, lean] of [
    ['(x+1)/2', '((x + 1)) / 2'],
    ['((x+1))/2', '(((x + 1))) / 2'],
    ['1/(x+1)', '1 / ((x + 1))'],
    ['1/x+1', '1 / (x + 1)'],
    ['x^(y+1)', 'x ^ ((y + 1))'],
    ['x+(y+1)', 'x + (y + 1)'],
  ] as const) {
    if (page && !page.isClosed()) await page.context().close()
    await open(START)
    await goToEnd()
    await type(`\nexample {x y : \\R} : ${typed}=y`)
    await fileIs(`${START}\nexample {x y : ℝ} : ${lean} = y\n`)
  }
})

test.each([
  ['factorials', [
    ['x!-1', '(x !) - 1'],
    ['(x!)-1', '((x !)) - 1'],
    ['x!^2', '(x !) ^ 2'],
  ]],
  ['bars', [
    ['|x|-2', '|x| - 2'],
    ['||x|-2|', '|(|x| - 2)|'],
    ['1+|x|-2', '1 + |x| - 2'],
    ['1+||x|-y|', '1 + |(|x| - y)|'],
    ['1+|y-|x||', '1 + |y - (|x|)|'],
    ['1+|y-(|x|)|', '1 + |y - ((|x|))|'],
    ['|x-y|/2', '|x - y| / 2'],
    ['1+3|x - |y-1|| / 2', '1 + 3 * |x - (|y - 1|)| / 2'],
    ['- -x', '- -x'],
    // The first bar is the set's.
    ['x\\in {x|x>1}', 'x ∈ {x | x > 1}'],
    ['x\\in {x|y<|x|}', 'x ∈ {x | y < |x|}'],
    ['x\\in {|x|,|y|}', 'x ∈ {|x|, |y|}'],
  ]],
] as const)('%s get the brackets Lean needs, and typed ones stay', { timeout: 30_000 }, async (_, cases) => {
  for (const [typed, lean] of cases) {
    if (page && !page.isClosed()) await page.context().close()
    await open(START)
    await goToEnd()
    await type(`\nexample {x y : \\R} : ${typed}`)
    await press('End')
    await type('=y')
    await fileIs(`${START}\nexample {x y : ℝ} : ${lean} = y\n`)
  }
})

test("Lean that looks like the start of math stays as it's typed", { timeout: 30_000 }, async () => {
  for (const [typed, lean] of [
    // Maps that keep products or sums.
    ['example (f : G \\to* H) (x : G)', 'example (f : G →* H) (x : G)'],
    ['example (f : G \\to+* H) (x : G)', 'example (f : G →+* H) (x : G)'],
    ['example (f : G \\implies* H) (x : G)', 'example (f : G →* H) (x : G)'],
    // The book's own notation, where what follows the `:` is a type.
    ['example : foo_bar n : \\N, d n > 4 := by', 'example : foo_bar n : ℕ, d n > 4 := by'],
    ['example : Even n := by', 'example : Even n := by'],
  ] as const) {
    if (page && !page.isClosed()) await page.context().close()
    await open('variable {G H : Type*}\n')
    await goToEnd()
    await type(typed)
    await press('End')
    await fileIs(`variable {G H : Type*}\n${lean}\n`)
  }
})

test('hexadecimal, binary and octal numbers', { timeout: 60_000 }, async () => {
  for (const [typed, lean, drawn] of [
    ['12, 0x333', '12, 0x333', '12 0x333'],
    ['0xFf+1', '0xFf + 1', '0xFf 1'],
    ['0xaff-0xf', '0xaff - 0xf', '0xaff 0xf'],
    ['0b101*a', '0b101 * a', '0b101'],
    ['2^(0x1F) +0o17', '2 ^ (0x1F) + 0o17', '2 0x1F 0o17'],
    ['1/0x1F +a', '1 / 0x1F + a', '0x1F 1'],
    ['a=0xa x', 'a = 0xa * x', '0xa'],
    // Products, with a dot where it would look like a number.
    ['0*xa', '0 * x * a', '0'],
    ['0x+a', '0 * x + a', '0'],
  ] as const) {
    if (page && !page.isClosed()) await page.context().close()
    const before = 'example (x a : ℕ) : ∃ a b : ℕ, 2 ^ a = 5 * b + 1 := by\n  use '
    await open(before)
    await goToEnd()
    await type(typed)
    await press('Enter')
    await fileIs(`${before}${lean}\n`)
    const line = page.locator('.cm-line').nth(1)
    expect((await line.locator('.math .lean-constant, .math-name').allTextContents()).join(' '), typed).toBe(drawn)
  }
  // Drawn, then edited.
  const before = 'example (x a : ℕ) : '
  await open(`${before}0x1F * a = 0 * x * a := by\n  simp\n`)
  expect((await page.locator('.math').first().innerText()).replace(/\s/g, '')).toBe('0x1F⋅a=0⋅xa')
  await openMath(0)
  await press('End')
  await type('+1')
  await press('Home')
  for (let i = 0; i < 3; i++) await press('ArrowRight')
  await type('2')
  await press('Enter')
  await fileIs(`${before}0x12F * a = 0 * x * a + 1 := by\n  simp\n`)
})

test('a pause while typing changes nothing, as MathLive would make 2e+1 a power of 10', { timeout: 30_000 }, async () => {
  for (const [typed, lean] of [['2e+1', '2 * e + 1'], ['x=2e-1', 'x = 2 * e - 1'], ['1e5', '1 * e5'], ['0x1e5', '0x1e5']] as const) {
    if (page && !page.isClosed()) await page.context().close()
    const before = 'example (x e : ℝ) : ∃ a : ℝ, a = a := by\n  use '
    await open(before)
    await goToEnd()
    await type(typed)
    // It waits for a second after a digit.
    await pause(1300)
    await press('Enter')
    await fileIs(`${before}${lean}\n`)
  }
})

test('what comes after a subscript is not drawn in it', { timeout: 60_000 }, async () => {
  for (const [typed, lean] of [
    ['a_1-x', 'a₁ - x'], ['a_1*x', 'a₁ * x'], ['a_1/2', 'a₁ / 2'], ['a_1^2', 'a₁ ^ 2'], ['a_12+x', 'a₁₂ + x'], ['|a_1|', '|a₁|'],
    ['\\all a_1:\\R,(x-a_1)(x-2)', '∀ a₁ : ℝ, (x - a₁) * (x - 2)'],
    ['\\ex a_1 a_2,a_1', '∃ a₁ a₂, a₁'],
    ['h_foo+x', 'h_foo + x'],
    // Symbols with names, and Lean's own.
    ['a_1\\cup a_12', 'a₁ ∪ a₁₂'], ['a_1\\implies h_foo', 'a₁ → h_foo'], ['a_1\\-1+x', 'a₁⁻¹ + x'], ['a_1\\bu x', 'a₁ • x'],
  ] as const) {
    if (page && !page.isClosed()) await page.context().close()
    await open('example {x a₁ a₁₂ h_foo : ℝ} : x = 1 := by\n  have h : \n')
    await goToEnd()
    await press('ArrowUp')
    await press('End')
    await type(typed)
    const latex = await page.evaluate(() => (document.querySelector('math-field') as unknown as { value: string }).value)
    expect(latex, typed).not.toMatch(/_\{[^}]*[-+*/,|:^]/)
    await type('=0')
    await press('End')
    await fileIs(`example {x a₁ a₁₂ h_foo : ℝ} : x = 1 := by\n  have h : ${lean} = 0\n`)
  }
})

test('a comma in brackets belongs to math that was opened with Ctrl+M', async () => {
  await open('example : p := by\n  exact foo ')
  await goToEnd()
  await press('Control+m')
  await type('(1,x+2)')
  await press('Enter')
  await fileIs('example : p := by\n  exact foo (1, x + 2)\n')
})

test('math opens in by_cases, rintro, if and definitions, but not where a name could come first', { timeout: 30_000 }, async () => {
  await open(START)
  await goToEnd()
  // The first Enter after some math finishes it, and the second starts a new line.
  await type('\ndef P (x : \\R) : Prop := x^2>=1\n\n\ndef f (n : \\N) : \\N := if n^2=4')
  await press('End')
  await type(' then 1 else 2\n\nexample {x : \\R} : x=1 := by\n  by_cases h : x^2=1\n\nrintro (g : 2x=1)\nsimp')
  await fileIs(`${START}
def P (x : ℝ) : Prop := x ^ 2 ≥ 1

def f (n : ℕ) : ℕ := if n ^ 2 = 4 then 1 else 2

example {x : ℝ} : x = 1 := by
  by_cases h : x ^ 2 = 1
  rintro (g : 2 * x = 1)
  simp
`)
  // The example at the start has 5, and these 5.
  expect(await page.locator('.math').count()).toBe(10)
})

/** Types each line at the end of a proof, and checks what's saved. Opening a page for each would be slow. */
async function linesAre(lines: readonly (readonly [typed: string, lean: string])[]) {
  // With `b` and `y`, `by` could be a product.
  const proof = 'example {a b n s t x y : ℝ} (f : ℝ → ℝ) (h : a = b) : a = b := by\n  '
  await open(proof)
  for (const [typed, lean] of lines) {
    await page.evaluate((text) => testHost.open(text), proof)
    await page.locator('.cm-content').focus()
    await press('Control+End')
    for (const c of typed) await press(c === '\n' ? 'Enter' : c === '\t' ? 'Tab' : c === ' ' ? 'Space' : c)
    await vi.waitFor(async () => expect((await file()).slice(proof.length).trimEnd()).toBe(lean), 3000)
    expect(await page.locator('math-field').count(), typed).toBe(0)
  }
}

test('words such as `by`, and `]`, end the math', { timeout: 60_000 }, () =>
  linesAre([
    ['rw [show a^2 -3ab+2b^2 =(a-b)(a-2b) by ring] at h', 'rw [show a ^ 2 - 3 * a * b + 2 * b ^ 2 = (a - b) * (a - 2 * b) by ring] at h'],
    // The field is left first, by the first Enter. By itself, the `b` would be more of the math.
    ['rw [show a=(a-b)(a-2b)\n by ring] at h', 'rw [show a = (a - b) * (a - 2 * b) by ring] at h'],
    ['exact show a=b/2 from h', 'exact show a = b / 2 from h'],
    ['suffices g : a=b^2 by simp', 'suffices g : a = b ^ 2 by simp'],
    ['exact if h : a=b then h else h', 'exact if h : a = b then h else h'],
    ['rw [show a=b by\n\n  ring]', 'rw [show a = b by\n    ring]'],
    ['rw [show a=b] at h', 'rw [show a = b] at h'],
    // `at` could be a product here, as `a` and `t` are variables.
    ['change s=1/2 at^2 at h', 'change s = 1 / 2 * a * t ^ 2 at h'],
    ['change s=1/2 at + 1 at h', 'change s = 1 / 2 * a * t + 1 at h'],
  ]))

test('what use is given', { timeout: 90_000 }, () =>
  linesAre([
    ['use x+1\n', 'use x + 1'],
    ['use 2x^2 +2x-1\n', 'use 2 * x ^ 2 + 2 * x - 1'],
    ['use y-2/3\n', 'use y - 2 / 3'],
    ['use (-3a,2a)\n', 'use (-3 * a, 2 * a)'],
    ['use a+1, b/2,h\n', 'use a + 1, b / 2,h'],
    ['use a^2, x\n', 'use a ^ 2, x'],
    ['use \\sqrt x, \\pi/2\n', 'use √x, π / 2'],
    ['use x+1; simp', 'use x + 1; simp'],
  ]))

test('names, proofs and functions given to use', { timeout: 90_000 }, () =>
  linesAre([
    ['use 7\n', 'use 7'],
    ['use x\n', 'use x'],
    ['use f x\n', 'use f x'],
    ['use x, by simp', 'use x, by simp'],
    ['use x, (by simp)', 'use x, (by simp)'],
    ['use x+1, by\n\n  simp', 'use x + 1, by\n    simp'],
    ['use by\n', 'use b * y'],
    ['use s ++ t, h', 'use s ++ t, h'],
    ['use \\<x+1, h\\>\n', 'use ⟨x + 1, h⟩'],
    ['use fun n \\mapsto n+1\n', 'use fun n ↦ n+1'],
    ['use foo.bar h, Finset.range 3', 'use foo.bar h, Finset.range 3'],
  ]))

test('values in ⟨…⟩', { timeout: 90_000 }, () =>
  linesAre([
    ['exact \\<a+(b-a)/2, h\\>\n', 'exact ⟨a + ((b - a)) / 2, h⟩'],
    ['exact \\<a+b/2 , h, h\\>\n', 'exact ⟨a + b / 2, h, h⟩'],
    // `\<-` is Lean's ←.
    ['refine \\<\t-3a, \\<2x^2 , h\\>\\>\n', 'refine ⟨-3 * a, ⟨2 * x ^ 2, h⟩⟩'],
    ['exact \\<h, a/b\\>\n', 'exact ⟨h, a / b⟩'],
    ['exact \\<7, by simp\\>\n', 'exact ⟨7, by simp⟩'],
    ['exact \\<a, by simp\\>\n', 'exact ⟨a, by simp⟩'],
    ['exact \\<by simp, h\\>\n', 'exact ⟨by simp, h⟩'],
    ['exact \\<x, hx, foo.bar h, f x\\>\n', 'exact ⟨x, hx, foo.bar h, f x⟩'],
    ['have g : a=b := \\<a+1, h\\>\n', 'have g : a = b := ⟨a + 1, h⟩'],
    ['obtain \\<a, hb\\> := h\n', 'obtain ⟨a, hb⟩ := h'],
    ['rintro \\<\t-, hb\\>\n', 'rintro ⟨-, hb⟩'],
  ]))

test('values in ⟨…⟩ and after set are drawn', async () => {
  await open(`example {p q : ℝ} (h : p < q) : ∃ x : ℝ, p < x ∧ x < q := by
  set halfway : ℝ := p + (q - p) / 2 with h_halfway
  have hp : p < halfway := by linarith only [h, h_halfway]
  exact ⟨p + (q - p) / 2, ⟨hp, hq⟩⟩
`)
  const lines = await page.locator('.cm-line').evaluateAll((all) => all.map((line) => [line.querySelectorAll('.math').length, line.querySelectorAll('.math .ML__mfrac').length]))
  expect(lines.slice(1, 4)).toEqual([[1, 1], [1, 0], [1, 1]])
})

test('the value after set and let', { timeout: 90_000 }, () =>
  linesAre([
    ['set m : \\R := a+(b-a)/2 with hm\n', 'set m : ℝ := a + ((b - a)) / 2 with hm'],
    ['set m := 2a with hm\n', 'set m := 2 * a with hm'],
    ['set m := a/2 \n', 'set m := a / 2'],
    ['let m := \\sqrt x; simp', 'let m := √x; simp'],
    ['let m := 7\n', 'let m := 7'],
    ['set m := f x with hm\n', 'set m := f x with hm'],
    ['let g := fun n \\mapsto n+1\n', 'let g := fun n ↦ n+1'],
    ['let m := by simp', 'let m := by simp'],
    ['let m := if a=b then x else y\n', 'let m := if a=b then x else y'],
    ['let m := foo.bar h\n', 'let m := foo.bar h'],
  ]))

test("commands that are another symbol in Lean give Lean's, and names are read as Lean does", { timeout: 60_000 }, () =>
  linesAre([
    ['have g : s \\subset a := by simp', 'have g : s ⊆ a := by simp'],
    ['have g : s \\subse\t a := by simp', 'have g : s ⊆ a := by simp'],
    ['have g : s \\ssubset a := by simp', 'have g : s ⊂ a := by simp'],
    // It leaves the exponent, as any relation does.
    ['have g : s^2 \\subset a := by simp', 'have g : s ^ 2 ⊆ a := by simp'],
    ['have g : \\phi + \\varphi = (\\vartheta) := by simp', 'have g : φ + ϕ = (ϑ) := by simp'],
    ['have g : a \\equiv b := by simp', 'have g : a ≡ b := by simp'],
    ['have g : x.y = 1 := by simp', 'have g : x.y = 1 := by simp'],
    ['have g : bat f x = 1 := by simp', 'have g : bat f x = 1 := by simp'],
    ['have g : bat = 1 := by simp', 'have g : b * a * t = 1 := by simp'],
  ]))

test("⊂, φ and θ in the file stay as they are when the math is edited", { timeout: 30_000 }, async () => {
  for (const math of ['s ⊂ φ + θ', '`s ⊂ φ + θ`']) {
    const around = (m: string) => (m.startsWith('`') ? `-- ${m}\n` : `example : ${m} := by simp\n`)
    if (page && !page.isClosed()) await page.context().close()
    await open(around(math))
    await openMath(0)
    await press('End')
    await type('+\\varphi +\\phi ')
    await press('Enter')
    await fileIs(around(math.replace('θ', 'θ + ϕ + φ')))
  }
})

test("→ and Esc finish a command as Lean's symbol too", { timeout: 20_000 }, async () => {
  for (const key of ['ArrowRight', 'Escape']) {
    if (page && !page.isClosed()) await page.context().close()
    await open('example {s x : ℝ} : s = x := by\n  simp\n')
    await openMath(0)
    await press('End')
    await type('+\\varphi')
    await press(key)
    await press('Enter')
    await fileIs('example {s x : ℝ} : s = x + ϕ := by\n  simp\n')
  }
})

// All found by `npm run survey:typing`.
test('brackets typed in math', { timeout: 60_000 }, () =>
  linesAre([
    // A type, not `:=`.
    ['have g : (n : \\R) = 1 := by simp', 'have g : (n : ℝ) = 1 := by simp'],
    ['have g : a = 1 -> \\exists x : \\R, x = 1 := by simp', 'have g : a = 1 → ∃ x : ℝ, x = 1 := by simp'],
    ['rintro (g : x = \\pi) (i : f(\\pi)=1)', 'rintro (g : x = π) (i : f (π) = 1)'],
    // `:=`, though the bracket was never closed.
    ['have g : x = (a + b := by simp', 'have g : x = (a + b) := by simp'],
    // Closing a bracket in a denominator or an exponent closes only that one.
    ['have g : (a + (b / 2) + x) = 1 := by simp', 'have g : (a + (b / 2) + x) = 1 := by simp'],
    ['have g : ((a + b ^ n) + x) = 1 := by simp', 'have g : ((a + b ^ n) + x) = 1 := by simp'],
    // The last `)` is for the bracket around the math, just after one in it.
    ['rintro (g : x = 4 * (a + b)) (i : a = b)', 'rintro (g : x = 4 * (a + b)) (i : a = b)'],
    // It goes on below, so it isn't closed yet. A second Enter leaves the new line, and typing goes back into it.
    ['have g : x = 2 * (a * (b +\ny)) := by simp', `have g : x = 2 * (a * (b +\n${' '.repeat(11)}y)) := by simp`],
    ['have g : x = 2 * (a * (b +\n\ny)) := by simp', `have g : x = 2 * (a * (b +\n${' '.repeat(11)}y)) := by simp`],
  ]))

test('names typed in math', { timeout: 60_000 }, () =>
  linesAre([
    ["have g : x'^2+1 = 1 := by simp", "have g : x' ^ 2 + 1 = 1 := by simp"],
    ["have g : x'' ^ n + 1 = 1 := by simp", "have g : x'' ^ n + 1 = 1 := by simp"],
    ["have g : f'a x = 1 := by simp", "have g : f'a x = 1 := by simp"],
    ['have g : 2 ^ 2 ^ a ^ 2 ^ 2 = 1 := by simp', 'have g : 2 ^ 2 ^ a ^ 2 ^ 2 = 1 := by simp'],
    ['have g : x^2^3 +1 = 1 := by simp', 'have g : x ^ 2 ^ 3 + 1 = 1 := by simp'],
    ['have g : foo {x} = 1 := by simp', 'have g : foo {x} = 1 := by simp'],
    ['by_cases x_eq : x=y\n', 'by_cases x_eq : x = y'],
    ['have g : (f x).sup = h.1 := by simp', 'have g : (f x).sup = h.1 := by simp'],
    ['have g : f_1 x = foo _ a := by simp', 'have g : f₁ x = foo _ a := by simp'],
    ['have g : 2 ^ foo a = foo.pos_of_ne h := by simp', 'have g : 2 ^ foo a = foo.pos_of_ne h := by simp'],
  ]))

test('a space ends what it would in Lean', { timeout: 60_000 }, () =>
  linesAre([
    ['have g : a / b ^ n + 1 = x := by simp', 'have g : a / b ^ n + 1 = x := by simp'],
    ['have g : x ^ 2 ^ n + 1 = x := by simp', 'have g : x ^ 2 ^ n + 1 = x := by simp'],
    ['have g : 1 / \\sqrt x + 1 = x := by simp', 'have g : 1 / √x + 1 = x := by simp'],
    ['have g : a / 2 ^ foo x + 1 = x := by simp', 'have g : a / 2 ^ foo x + 1 = x := by simp'],
    ['have g : a / x_n + 1 = x := by simp', 'have g : a / x_n + 1 = x := by simp'],
    ['have g : a / b ^ n ^ 2 + 1 = x := by simp', 'have g : a / b ^ n ^ 2 + 1 = x := by simp'],
    ['have g : a / \\sqrt x ^ 2 + 1 = x := by simp', 'have g : a / √x ^ 2 + 1 = x := by simp'],
    // Tab leaves only the exponent, and no space stays in the denominator.
    ['have g : a/b^n\t+1 = x := by simp', 'have g : a / (b ^ n + 1) = x := by simp'],
    // It stops at a bracket.
    ['have g : a / (b ^ n + 1) = x := by simp', 'have g : a / ((b ^ n + 1)) = x := by simp'],
    // The power is of the whole application.
    ['have g : f x ^ 2 = 1 := by simp', 'have g : f x ^ 2 = 1 := by simp'],
    ['have g : sin x^2 +foo(x) = 1 := by simp', 'have g : sin x ^ 2 + foo (x) = 1 := by simp'],
  ]))

test('roots, and symbols of two keys', { timeout: 60_000 }, () =>
  linesAre([
    ['have g : a = \\sqrt 2 * x := by simp', 'have g : a = √2 * x := by simp'],
    ['have g : f (\\sqrt x) = 1 := by simp', 'have g : f (√x) = 1 := by simp'],
    // The `<` opens a field by itself.
    ['have g : a\n <= b := by simp', 'have g : a ≤ b := by simp'],
    ['have g : a = 1 -> b = 2 <-> x = 3 := by simp', 'have g : a = 1 → b = 2 ↔ x = 3 := by simp'],
    // What's divided starts after the arrow.
    ['have g : \\forall x, 1/x = 1 := by simp', 'have g : ∀ x, 1 / x = 1 := by simp'],
    ['have g : a < x -> a/x < b := by simp', 'have g : a < x → a / x < b := by simp'],
  ]))

test('inverses, functions and ⊈', { timeout: 60_000 }, () =>
  linesAre([
    ['have g : a^-1 x = 1 := by simp', 'have g : a⁻¹ * x = 1 := by simp'],
    ['have g : a^(-1) x = 1 := by simp', 'have g : a ^ (-1) * x = 1 := by simp'],
    ['have g : a^-12 = 1 := by simp', 'have g : a ^ (-12) = 1 := by simp'],
    ['have g : f x^-1 = 1 := by simp', 'have g : (f x)⁻¹ = 1 := by simp'],
    // What's divided starts after the arrow.
    ['have g : f = x \\mapsto x/2 := by simp', 'have g : f = fun x ↦ x / 2 := by simp'],
    // And after the sum's sign, unless the sum is in brackets.
    ['have g : a = \\sum_k f k/2 := by simp', 'have g : a = ∑ k, f k / 2 := by simp'],
    ['have g : a = \\sum_k f k / 2 := by simp', 'have g : a = ∑ k, f k / 2 := by simp'],
    ['have g : a = b \\sum_(k \\in s) x f k^2/n + 1 := by simp', 'have g : a = b * ∑ (k ∈ s), x * f k ^ 2 / n + 1 := by simp'],
    ["have g : a = \\prod'_k f k/2 := by simp", "have g : a = ∏' k, f k / 2 := by simp"],
    ['have g : a = (\\sum_k f k)/2 := by simp', 'have g : a = ((∑ k, f k)) / 2 := by simp'],
    ['have g : a = \\lfloor x\\rfloor/2 := by simp', 'have g : a = ⌊x⌋ / 2 := by simp'],
    ['have g : f = (x \\mapsto x^2 +1) := by simp', 'have g : f = (fun x ↦ x ^ 2 + 1) := by simp'],
    ['have g : s \\nsubseteq a := by simp', 'have g : s ⊈ a := by simp'],
    // The function's `x` is only its own, so `x` is a number again in the next line.
    ['show f = (fun x => x)\nsuffices x(a+1) = b from h', 'show f = (fun x => x)\n  suffices x * (a + 1) = b from h'],
  ]))

test('scalar multiples, arrows, angles, floors and images', { timeout: 90_000 }, () =>
  linesAre([
    ['have g : a\\smul (x+y)=1 := by simp', 'have g : a • (x + y) = 1 := by simp'],
    ['have g : a \\bu x + b \\bullet y = 1 := by simp', 'have g : a • x + b • y = 1 := by simp'],
    // As it looks, or as in Lean.
    ['have g : 3ab \\smul x = 1 := by simp', 'have g : (3 * a * b) • x = 1 := by simp'],
    ['have g : a * b \\smul x = 1 := by simp', 'have g : a * b • x = 1 := by simp'],
    ['have g : f ((n : \\R) \\smul x) = 1 := by simp', 'have g : f ((n : ℝ) • x) = 1 := by simp'],
    ['have g : x = \\u n^2 + 1 := by simp', 'have g : x = ↑n ^ 2 + 1 := by simp'],
    ['have g : x = \\coe n/2 := by simp', 'have g : x = ↑n / 2 := by simp'],
    ['have g : x = \\uparrow(n+1)y := by simp', 'have g : x = ↑(n + 1) * y := by simp'],
    ['have g : f \\u n + 1 = x := by simp', 'have g : f ↑n + 1 = x := by simp'],
    ['have g : x = \\u=f y := by simp', 'have g : x = ⇑f y := by simp'],
    ['have g : x = \\angle a b t := by simp', 'have g : x = ∠ a b t := by simp'],
    ['have g : x = \\angle abt/2 := by simp', 'have g : x = ∠ a b t / 2 := by simp'],
    ['have g : x = \\lfloor y/2\\rfloor + 1 := by simp', 'have g : x = ⌊y / 2⌋ + 1 := by simp'],
    ['have g : x = \\lfloor y\\rfloor_+ + 1 := by simp', 'have g : x = ⌊y⌋₊ + 1 := by simp'],
    ['have g : x = \\cuL y\\cuR\\_+ + 1 := by simp', 'have g : x = ⌈y⌉₊ + 1 := by simp'],
    ['have g : f[s] = t := by simp', "have g : f '' s = t := by simp"],
    ['have g : t = f[s \\cup t] := by simp', "have g : t = f '' (s ∪ t) := by simp"],
    ["have g : f '' s = t := by simp", "have g : f '' s = t := by simp"],
    // Polynomials, and an item of a list.
    ['have g : (x : \\Z[X]) = 1 := by simp', 'have g : (x : ℤ[X]) = 1 := by simp'],
    ['have g : a[0] = t := by simp', 'have g : a[0] = t := by simp'],
  ]))

test('typing that is not drawn becomes the Lean that was typed', { timeout: 60_000 }, () =>
  linesAre([
    ['have g : a = fun x => x^2+1', 'have g : a = fun x => x^2+1'],
    // It could be drawn at each space, but what follows is still more of the function.
    ['have g : f = fun x => x ^ 2 - a * x := by simp', 'have g : f = fun x => x ^ 2 - a * x := by simp'],
    ['have g : f = fun x : \\R => x + 1 := by simp', 'have g : f = fun x : ℝ => x + 1 := by simp'],
    // The bracket closes the one in the text.
    ['obtain \\<y, rfl : x = a + b\\> := h', 'obtain ⟨y, rfl : x = a + b⟩ := h'],
    ['have g : a# * b = 1\n', 'have g : a# * b = 1'],
    ["have g : f '' s = 1\n", "have g : f '' s = 1"],
    // What was typed as math is converted first.
    ['have g : 3ab :: x = 1 := by simp', 'have g : 3 * a * b :: x = 1 := by simp'],
    // Lean's is f of x⁻¹, but a power in a field would be of all of `f x`. And `^` would go in the exponent.
    ['have g : f x\\-1 = 1', 'have g : f x⁻¹ = 1'],
    // Nor is Lean's `↑x⁻¹` a power of all of `↑x`, as `^` is in a field.
    ['have g : \\u x\\-1 = 1', 'have g : ↑x⁻¹ = 1'],
    ['have g : 1 = \\u (a+b)\\-1 := by simp', 'have g : 1 = ↑(a + b)⁻¹ := by simp'],
    ['have g : \\u x^-1 = 1\n', 'have g : (↑x)⁻¹ = 1'],
    ['have g : x\\-1^2 = 1', 'have g : x⁻¹^2 = 1'],
    ['have g : a=b::x := by simp', 'have g : a=b::x := by simp'],
    ['have g : a = \\lfloor b\\rfloor\\_+.primesLE', 'have g : a = ⌊ b⌋₊.primesLE'],
    ['have g : a /\\Q b = 1', 'have g : a /ℚ b = 1'],
    // The `:` is for a type, not a name for the statement.
    ["suffices \\||\\sum' n : \\N, a\\|| = 1", "suffices ‖∑' n : ℕ, a‖ = 1"],
    ['have g : f (R := x) = 1 := by simp', 'have g : f (R := x) = 1 := by simp'],
    ['have g : a = f <| b := by simp', 'have g : a = f <| b := by simp'],
    ['have g : a = if x = 1 then 2 else 3', 'have g : a = if x = 1 then 2 else 3'],
    // Lean's own abbreviations, where it can be drawn.
    ['have g : a = 1 \\r b = 2\n', 'have g : a = 1 → b = 2'],
    ['have g : a\\-1=b := by simp', 'have g : a⁻¹ = b := by simp'],
    ['have g : (a+1)\\-1 x = 1 := by simp', 'have g : (a + 1)⁻¹ * x = 1 := by simp'],
    ['have g : a\\_1 = \\<a, b\\>\n\n', 'have g : a₁ = ⟨a, b⟩'],
    ['have g : f \\a \\b = 1\n', 'have g : f α β = 1'],
    ['have g : f ((n : \\R) \\otimes x) = 1', 'have g : f ((n : ℝ) ⊗ x) = 1'],
    ['have g : h\\pib = 1\n', 'have g : hπb = 1'],
    ['have g : x^n\\in s := by simp', 'have g : x ^ n ∈ s := by simp'],
    ['have g : h_pos\\_1 = a := by simp', 'have g : h_pos₁ = a := by simp'],
    ['by_cases ab : a = b\n', 'by_cases ab : a = b'],
    ['have g : ab%(n+1)=2 := by simp', 'have g : a * b % (n + 1) = 2 := by simp'],
    ['have g : 2ab = if s = 1 then a else b', 'have g : 2 * a * b = if s = 1 then a else b'],
    ['have g : a<|b| := by simp', 'have g : a < |b| := by simp'],
    ['have g : a = |x/2| := by simp', 'have g : a = |x / 2| := by simp'],
    ['have g : a/|b| = 1 := by simp', 'have g : a / |b| = 1 := by simp'],
    ['have g : |a^2|>0 := by simp', 'have g : |a ^ 2| > 0 := by simp'],
  ]))

test('Ctrl+L gives what was typed, or leaves the math as it is', { timeout: 40_000 }, async () => {
  const proof = 'example {a b x : ℝ} : a = b := by\n  '
  await open(proof)
  await page.locator('.cm-content').focus()
  await press('Control+End')
  await type('have g : a = x^2/')
  await press('Control+l')
  await fileIs(`${proof}have g : a = x^2/\n`)
  // With a Backspace.
  await page.context().close()
  await open(proof)
  await page.locator('.cm-content').focus()
  await press('Control+End')
  await type('have g : a = x^2+1')
  await press('Backspace')
  await type('/')
  await press('Control+l')
  await fileIs(`${proof}have g : a = x^2+/\n`)
  // It isn't known what this would be as text.
  await page.context().close()
  await open(START)
  await openMath(1)
  await press('Home')
  await type('1/')
  await press('ArrowRight')
  await press('ArrowRight')
  await type('^')
  await press('Control+l')
  expect(await page.locator('math-field').count()).toBe(1)
  await page.locator('.unsaved-note').waitFor({ timeout: 3000 })
})

test.each(['"', '$', '&', '?', '@', ';', '~'])('deleting a slip, %s, that turned math into Lean opens the field again as it was', { timeout: 40_000 }, async (slip) => {
  const proof = 'example {a b : ℝ} : a = b := by\n  '
  const start = async () => {
    if (page && !page.isClosed()) await page.context().close()
    await open(proof)
    await page.locator('.cm-content').focus()
    await press('Control+End')
    await type(`have g : a^2<=a^${slip}`)
    await fileIs(`${proof}have g : a^2<=a^${slip}\n`)
  }
  await start()
  await press('Backspace')
  await page.waitForSelector('math-field')
  await type('2+b^2 := by simp')
  await fileIs(`${proof}have g : a ^ 2 ≤ a ^ 2 + b ^ 2 := by simp\n`)
  // Undo does the same, and so does deleting more than the slip.
  await start()
  await press('Control+z')
  await page.waitForSelector('math-field')
  await type('2')
  await fileIs(`${proof}have g : a ^ 2 ≤ a ^ 2\n`)
  await start()
  await type('2+')
  for (let i = 0; i < 3; i++) await press('Backspace')
  await page.waitForSelector('math-field')
  await type('3')
  await fileIs(`${proof}have g : a ^ 2 ≤ a ^ 3\n`)
  // The field still has its own undo.
  await press('Control+z')
  await press('Control+z')
  await fileIs(`${proof}have g : a ^ 2 ≤\n`)
})

/** Opens `a = b` with the cursor in a new line after it, as Shift+Enter leaves it. */
async function startSecondLine() {
  await openAgain('example (a b c d : ℕ) :\n    ')
  await type('a=b')
  await press('Shift+Enter')
}
const fieldHolds = (latex: string) => vi.waitFor(async () => expect(await page.locator('math-field').evaluate((f) => (f as unknown as { value: string }).value, null, { timeout: 500 })).toBe(latex), 5000)
const backspace = async (times: number) => {
  for (let i = 0; i < times; i++) {
    await press('Backspace')
    await pause(30)
  }
}

test.each(['nd', 'adn', 'zz'])('a misspelt name, \\%s, stays in the field, and one Backspace deletes it', { timeout: 30_000 }, async (name) => {
  await startSecondLine()
  await type(`\\${name} `)
  await page.locator('.unsaved-note').waitFor({ timeout: 3000 })
  expect(await page.locator('.math').count()).toBe(1)
  await backspace(1)
  await type('\\and c=d')
  await fileIs('example (a b c d : ℕ) :\n    a = b\n    ∧ c = d\n')
})

test('deleting a slip on a later line opens its field again, whatever was typed after it', { timeout: 90_000 }, async () => {
  const saved = 'example (a b c d : ℕ) :\n    a = b\n    ∧ c = d\n'
  // More after it, with a space; a space before it; symbols that aren't drawn; and Enter, whose line has to be deleted too.
  for (const [before, slip, count] of [['\\and c=', '~ + 1', 5], ['\\and c= ', '"', 1], ['\\and c= ', '\\otimes ', 2], ['\\and c= ', '\\l ', 2], ['\\and c=', '"\n', 4]] as const) {
    await startSecondLine()
    await type(before)
    await type(slip)
    expect(await fieldCount()).toBe(0)
    await backspace(count)
    await page.waitForSelector('math-field', { timeout: 3000 })
    await type('d')
    await fileIs(saved)
  }
})

test('deleting a slip that started a new line leaves its empty field open', { timeout: 60_000 }, async () => {
  for (const [slip, count] of [['"', 1], ['\\l ', 2], ['\\ot c', 3]] as const) {
    await startSecondLine()
    await type(slip)
    expect(await fieldCount()).toBe(0)
    await backspace(count)
    await fieldHolds('')
    // So the next one joins the lines, as it does without the slip.
    await backspace(1)
    await type('+1')
    await fileIs('example (a b c d : ℕ) :\n    a = b + 1\n')
  }
  // Undo does the same.
  await startSecondLine()
  await type('"')
  await press('Control+z')
  await fieldHolds('')
})

test('math can be started again once Lean that a slip started is all deleted', { timeout: 30_000 }, async () => {
  await openAgain('example (a b c d : ℕ) :\n    ')
  await type('\\ot ')
  await backspace(2)
  expect(await fieldCount()).toBe(0)
  await type('\\ex x, x=a')
  await fileIs('example (a b c d : ℕ) :\n    ∃ x, x = a\n')
})

test('deleting in Lean after Ctrl+L carries on to a space, and past it', { timeout: 30_000 }, async () => {
  await startSecondLine()
  await type('\\and c=d')
  await press('Control+l')
  await backspace(5)
  await type('d=c')
  await fileIs('example (a b c d : ℕ) :\n    a = b\n    ∧ d=c\n')
})

test('math that a slip turned into Lean is saved as math is, once it is drawn, but not after Ctrl+L', { timeout: 40_000 }, async () => {
  const proof = 'example {a b : ℝ} : a = b := by\n  '
  for (const [before, after, saved] of [
    ['a^2<=a^"', '2+b^2', 'a ^ 2 ≤ a ^ 2 + b ^ 2'],
    ['a^2<=a^', '2+b^2', 'a^2<=a^2+b^2'],
  ] as const) {
    if (page && !page.isClosed()) await page.context().close()
    await open(proof)
    await page.locator('.cm-content').focus()
    await press('Control+End')
    await type(`have g : ${before}`)
    if (before.endsWith('"')) {
      // Finished in Lean, so that the field doesn't open again.
      await press('ArrowLeft')
      await type(after)
      await press('Delete')
    } else {
      await press('Control+l')
      await type(after)
    }
    await type(' := by simp')
    await fileIs(`${proof}have g : ${saved} := by simp\n`)
  }
  // Tidying isn't an undo step of its own.
  await page.context().close()
  await open(proof)
  await page.locator('.cm-content').focus()
  await press('Control+End')
  await type('have g : a<=b"')
  await press('ArrowLeft')
  await type('+1')
  await press('Delete')
  await press('ArrowRight')
  await press('Enter')
  await fileIs(`${proof}have g : a ≤ b + 1\n`)
  await press('Control+z')
  await press('Control+z')
  await vi.waitFor(async () => expect(await file()).not.toContain('b + 1'), 3000)
})

test('Ctrl+M on Lean with an empty exponent puts the cursor in it', { timeout: 30_000 }, async () => {
  const proof = 'example {a b : ℝ} : a = b := by\n  '
  await open(proof)
  await page.locator('.cm-content').focus()
  await press('Control+End')
  await type('have g : a=b^')
  await press('Control+l')
  await press('Control+m')
  await page.waitForSelector('math-field')
  await pause(100)
  await type('2 +1 := by simp')
  await fileIs(`${proof}have g : a = b ^ 2 + 1 := by simp\n`)
})

test('a block comment is closed as it is typed', { timeout: 30_000 }, async () => {
  await open(START)
  await goToEnd()
  await type('\n/--\nShow a^2=0.')
  await fileIs(`${START}\n/--\nShow a^2=0.\n-/\n`)
  await press('ArrowDown')
  await type('\nexample {a : \\R} : a=1')
  await press('Enter')
  await fileIs(`${START}\n/--\nShow a^2=0.\n-/\nexample {a : ℝ} : a = 1\n`)
})

test('math in comments', { timeout: 40_000 }, async () => {
  const before = '/-- For a,b: a^2+3ab=0. -/\nexample {a b : ℝ} : a = b := by\n  nlinarith\n'
  await open(before)
  // Entering it, with punctuation typed straight after
  await page.locator('.cm-line').first().click()
  await press('Home')
  for (let i = 0; i < 4; i++) await press('ArrowRight')
  await press('Control+m')
  await press('Control+m')
  await type('a^2/2, so ')
  const entered = before.replace('/-- ', '/-- `a ^ 2 / 2`, so ')
  await fileIs(entered)
  await vi.waitFor(async () => expect(await page.locator('.math').count()).toBe(2))
  // Converting what's there
  await press('End')
  for (let i = 0; i < 4; i++) await press('ArrowLeft')
  for (let i = 0; i < 9; i++) await press('Shift+ArrowLeft')
  await press('Control+m')
  await pause(150)
  await press('Enter')
  const converted = entered.replace('a^2+3ab=0', '`a ^ 2 + 3 * a * b = 0`')
  await fileIs(converted)
  // Plain Lean and back
  await press('Control+l')
  await press('Control+l')
  await vi.waitFor(async () => expect(await page.locator('.math').count()).toBe(2))
  await press('Control+m')
  await pause(150)
  await press('Escape')
  await vi.waitFor(async () => expect(await page.locator('.math').count()).toBe(3))
  await pause(500)
  expect(await file()).toBe(converted)
  await press('Control+z')
  await fileIs(entered)
})

test('a chain such as a = b = c is drawn in a comment', { timeout: 30_000 }, async () => {
  await open(START)
  const count = await page.locator('.math').count()
  await goToEnd()
  await type('\n-- a) ')
  await press('Control+m')
  await pause(150)
  await type('3m=3*4=12')
  await press('Enter')
  await fileIs(`${START}\n-- a) \`3 * m = 3 * 4 = 12\`\n`)
  // Opened again, it can only come from the document
  await page.evaluate((t) => testHost.open(t), await file())
  await vi.waitFor(async () => expect(await page.locator('.math').count()).toBe(count + 1), 5000)
})

test('math can be entered anywhere', { timeout: 30_000 }, async () => {
  await open('example {a b : ℝ} : a = b := by\n  nlinarith')
  await goToEnd()
  await type(' [sq_nonneg (')
  await press('Control+m')
  await type('3a-b^2)]')
  await fileIs('example {a b : ℝ} : a = b := by\n  nlinarith [sq_nonneg (3 * a - b ^ 2)]\n')
  // Selecting that Lean opens it as math again
  await press('ArrowLeft')
  await press('ArrowLeft')
  for (let i = 0; i < 13; i++) await press('Shift+ArrowLeft')
  await press('Control+m')
  await pause(150)
  await type('+1')
  await press('Enter')
  await fileIs('example {a b : ℝ} : a = b := by\n  nlinarith [sq_nonneg (3 * a - b ^ 2 + 1)]\n')
})

test('Tab takes the option chosen in the popup of a \\command, as Enter does', { timeout: 30_000 }, async () => {
  await open('example {s t : Set ℕ} : s = t := by\n  sorry')
  await goToEnd()
  await type('\nhave : ')
  await press('Control+m')
  await type('s \\subsete')
  await press('Tab')
  await type('t')
  await press('Enter')
  await fileIs('example {s t : Set ℕ} : s = t := by\n  sorry\n  have : s ⊆ t\n')
})

test('line commands, with their VS Code keys, in the text and in math being typed', { timeout: 40_000 }, async () => {
  const statement = 'example {x : ℝ} : x ^ 2 ≥ 0 := by'
  const text = `-- one\n${statement}\n  positivity\n-- end\n`
  await open(text)
  await page.locator('.cm-line').first().click()
  await press('End')
  await press('Shift+Alt+ArrowDown')
  await fileIs(`-- one\n-- one\n${statement}\n  positivity\n-- end\n`)
  // The cursor went down with the copy.
  await press('Alt+ArrowDown')
  await fileIs(`-- one\n${statement}\n-- one\n  positivity\n-- end\n`)
  await press('Control+Shift+K')
  await fileIs(text)
  // The cursor is now on the next line.
  await press('Control+/')
  await fileIs(text.replace('  positivity', '  -- positivity'))
  await press('Control+/')
  await fileIs(text)
  await press('Control+]')
  await fileIs(text.replace('  positivity', '    positivity'))
  await press('Control+[')
  await fileIs(text)
  // A block comment, with nothing selected, has the cursor put inside, and is taken away again.
  await press('End')
  await press('Shift+Alt+A')
  await type('x')
  await fileIs(text.replace('positivity', 'positivity/- x -/'))
  await press('Shift+Alt+A')
  await fileIs(text.replace('positivity', 'positivityx'))
  await press('Backspace')
  await press('Control+Enter')
  await type('simp')
  await fileIs(text.replace('positivity', 'positivity\n  simp'))
  // In math being typed: the math is finished, keeping its changes, before the line is copied up.
  await openMath(0)
  await type('+1')
  await press('Shift+Alt+ArrowUp')
  const changed = statement.replace('x ^ 2', 'x ^ 2 + 1')
  await fileIs(`-- one\n${changed}\n${changed}\n  positivity\n  simp\n-- end\n`)
  // And the keyboard is in the text, on the copy.
  await press('Control+Shift+K')
  await fileIs(`-- one\n${changed}\n  positivity\n  simp\n-- end\n`)
})

test('looking without changing anything never edits', { timeout: 30_000 }, async () => {
  // Untidy, with a space at the end of a line, which an edit would remove.
  const untidy = START.replace('by\n  calc', 'by \n  calc')
  await open(untidy)
  for (const key of ['Enter', 'Escape', 'ArrowDown']) {
    await openMath(1)
    await press(key)
  }
  await press('Escape')
  await pause(600)
  expect(await page.evaluate(() => testHost.edits())).toBe(0)
  expect(await file()).toBe(untidy)
  await openMath(1)
  await press('End')
  await type('+y')
  await press('Enter')
  await fileIs(START.replace(': x = 1 :=', ': x = 1 + y :='))
})

test('unfinished math is saved if it has some Lean, and kept in the page if not', { timeout: 30_000 }, async () => {
  await open(START)
  await openMath(1)
  await press('End')
  await type('+')
  // Enter would go on to a new line.
  await press('ArrowRight')
  await fileIs(START.replace(': x = 1 :=', ': x = 1 + :='))
  // It's still drawn, and any problem with it is for Lean to say.
  expect(await page.locator('.math').count()).toBe(5)
  expect(await page.locator('.unsaved').count()).toBe(0)
  await openMath(1)
  expect(await page.locator('.unsaved-note').count()).toBe(0)
  await press('End')
  // MathLive reports changes slightly late, so typed together these could count as one.
  await type('1')
  await fileIs(START.replace(': x = 1 :=', ': x = 1 + 1 :='))
  await type('/')
  await vi.waitFor(async () => expect(await page.locator('.unsaved-note').innerText()).toBe('Not saved yet: empty box'))
  await press('Enter')
  await pause(600)
  // There's no Lean for an empty denominator, so this is from before the `/`.
  expect(await file()).toBe(START.replace(': x = 1 :=', ': x = 1 + 1 :='))
  expect(await page.locator('.unsaved').count()).toBe(1)
})

test('changes from elsewhere come in, and undoing one is saved', { timeout: 30_000 }, async () => {
  await open(START)
  const changed = START.replace('simp', 'norm_num')
  await change(changed)
  await vi.waitFor(async () => expect(await page.locator('.cm-content').innerText()).toContain('norm_num'), 3000)
  await pause(500)
  expect(await file()).toBe(changed)
  await goToEnd()
  await press('Control+z')
  await fileIs(START)
  await press('Control+y')
  await fileIs(changed)
})

test('turning text into math tidies its spacing', { timeout: 30_000 }, async () => {
  await open('-- so a^2 here\nexample {a b : ℝ} : a = b := by\n  simp')
  await page.locator('.cm-line').first().click()
  await press('Home')
  for (let i = 0; i < 6; i++) await press('ArrowRight')
  for (let i = 0; i < 3; i++) await press('Shift+ArrowRight')
  await press('Control+m')
  await pause(150)
  await press('Enter')
  await fileIs('-- so `a ^ 2` here\nexample {a b : ℝ} : a = b := by\n  simp\n')
})

test('End and Home go to the end of the math, then of the line', { timeout: 30_000 }, async () => {
  await open(START)
  await openMath(2)
  await press('Home')
  await press('End')
  await type('+1')
  await press('Home')
  await press('End')
  await press('End')
  await type('!')
  const edited = START.replace('x = y := by ring', 'x = y + 1 := by ring!')
  await fileIs(edited)
  await openMath(2)
  await press('Home')
  await press('Home')
  await press('Home')
  await type(' ')
  await fileIs(edited.replace('    x = y', '     x = y'))
  // With Shift, the rest of the line is selected.
  await openMath(2)
  await press('End')
  await press('Shift+End')
  await press('Delete')
  await fileIs(edited.replace('    x = y', '     x = y').replace(' := by ring!', ''))
})

test('selected math is highlighted', { timeout: 30_000 }, async () => {
  await open(START.replace('    _ = 2 * x := by ring', '    _ = 2 * x := by ring -- so `x ^ 2`'))
  const math = page.locator('.cm-line').nth(5).locator('.math').last()
  await math.waitFor()
  await page.locator('.cm-line').nth(5).click()
  await press('End')
  await press('Shift+Home')
  const box = (await math.boundingBox())!
  const selected = (await page.locator('.cm-selectionBackground').first().boundingBox())!
  expect(selected.x + selected.width).toBeGreaterThanOrEqual(box.x + box.width - 1)
})

test('math is saved while it is being typed, finished or not, and Esc puts the file back', { timeout: 40_000 }, async () => {
  const goal = (lean: string) => START.replace(': x = 1 :=', `: ${lean} :=`)
  await open(START)
  await openMath(1)
  await press('End')
  await type('+')
  await fileIs(goal('x = 1 +'))
  await type('y')
  await fileIs(goal('x = 1 + y'))
  // There's no Lean for an empty denominator.
  await type('/')
  await pause(600)
  expect(await file()).toBe(goal('x = 1 + y'))
  await type('2')
  await fileIs(goal('x = 1 + y / 2'))
  // Switching to another window leaves the field open.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  expect(await page.locator('math-field').count()).toBe(1)
  await press('Escape')
  await fileIs(START)
  // Leaving it any other way keeps it, as one step to undo.
  await openMath(1)
  await press('End')
  await type('+y')
  await fileIs(goal('x = 1 + y'))
  await press('Enter')
  await pause(600)
  expect(await file()).toBe(goal('x = 1 + y'))
  await press('Control+z')
  await fileIs(START)
})

test('changes from elsewhere while math is being typed', { timeout: 40_000 }, async () => {
  const goal = START.replace(': x = 1 :=', ': x = 1 + y :=')
  await open(START)
  await openMath(1)
  await press('End')
  await type('+y')
  await fileIs(goal)
  // Before and after the math, which stays open
  const around = goal.replace('import Mathlib', 'import Mathlib.Tactic').replace('simp', 'norm_num')
  await change(goal.replace('import Mathlib', 'import Mathlib.Tactic'))
  await vi.waitFor(async () => expect(await page.locator('.cm-content').innerText()).toContain('Mathlib.Tactic'), 3000)
  await change(around)
  await vi.waitFor(async () => expect(await page.locator('.cm-content').innerText()).toContain('norm_num'), 3000)
  await type('+2')
  await fileIs(around.replace('1 + y', '1 + y + 2'))
  // The math itself, which replaces what's in the field
  const replaced = around.replace('1 + y', '7')
  await change(replaced)
  await vi.waitFor(async () => expect(await page.locator('math-field').count()).toBe(0), 3000)
  await pause(600)
  expect(await file()).toBe(replaced)
})

test('the document gets the text tidied, but the page stays as typed', { timeout: 30_000 }, async () => {
  const before = START.replace('by\n  calc', 'by  \n  calc') + '\n'
  await open(before)
  await goToEnd()
  await pause(500)
  expect(await file()).toBe(before)
  await type('-- One\n  -- Two\n')
  await fileIs(`${START}\n-- One\n  -- Two\n`)
  // A change from elsewhere leaves the new line, with its indentation and the cursor
  const changed = `${START.replace('simp', 'norm_num')}\n-- One\n  -- Two\n`
  await change(changed)
  await vi.waitFor(async () => expect(await page.locator('.cm-content').innerText()).toContain('norm_num'), 3000)
  await pause(500)
  expect(await file()).toBe(changed)
  await type('-- Three')
  await fileIs(`${changed}  -- Three\n`)
})

test('the end of the file can be scrolled up the screen, and typed at there', { timeout: 30_000 }, async () => {
  const long = START + '-- A line\n'.repeat(60)
  await open(long)
  await goToEnd()
  await page.locator('.cm-scroller').hover()
  await page.mouse.wheel(0, 10_000)
  const lastLine = async () => (await page.locator('.cm-line').last().boundingBox())!.y
  const { y: top, height } = (await page.locator('.cm-scroller').boundingBox())!
  await vi.waitFor(async () => expect(await lastLine()).toBeLessThan(top + height / 4), 3000)
  // Typing stays at that height, and so does clicking in the space below
  const before = await lastLine()
  await type('-- One')
  expect(Math.abs((await lastLine()) - before)).toBeLessThan(2)
  await page.mouse.click(300, top + height * 0.8)
  await type(' two')
  expect(Math.abs((await lastLine()) - before)).toBeLessThan(2)
  await fileIs(`${long}-- One two\n`)
})

test('the math looks as chosen: 110% of the text, exponents 70%, italic, not bold, and slightly thickened', async () => {
  const text = 'example {x : ℝ} (h : x ^ 2 = 4) : x = 2 := by\n  simp\n'
  await open(text)
  /** Sizes as percentages: the math of the text, and the exponent of the math. */
  const look = (selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      const size = (e: Element) => parseFloat(getComputedStyle(e).fontSize)
      const letters = [...(el.shadowRoot ?? el).querySelectorAll('.ML__mathit, .ML__cmr')]
      const [x, two] = ['x', '2'].map((t) => letters.find((e) => e.textContent === t)!) as [Element, Element]
      const { fontWeight, webkitTextStrokeWidth } = getComputedStyle(two)
      return {
        size: Math.round((100 * size(x)) / size(el.closest('.cm-line')!)),
        exponent: Math.round((100 * size(two)) / size(x)),
        isBold: Number(fontWeight) > 400,
        isItalic: getComputedStyle(x).fontStyle === 'italic',
        isThick: parseFloat(webkitTextStrokeWidth) > 0,
      }
    })
  const chosen = { size: 110, exponent: 70, isBold: false, isItalic: true, isThick: true }
  expect(await look('.math')).toEqual(chosen)
  await openMath(0)
  expect(await look('math-field')).toEqual(chosen)
  expect(await file()).toBe(text)
})

test('variables in the text look as they do in math, and are still typed and saved as text', { timeout: 30_000 }, async () => {
  const text = 'example {x : ℝ} (h : x = 1)\n    : x = 1 ∨ x ≠ 1 := by\n  exact eq_or_ne x 1\n'
  await open('example : foo := by\n  use -6, 5\n')
  const looks = await page.locator('.cm-line').nth(1).evaluate((line) =>
    [line.querySelector('.math .lean-constant')!, line.querySelector('.math-name')!].map((el) => {
      // The colour's mark can be inside the font's.
      const { fontFamily, fontSize, color } = getComputedStyle(el.querySelector('.lean-constant') ?? el)
      return { text: el.textContent, font: fontFamily.split(',')[0], fontSize, color }
    }))
  expect(looks[1]).toEqual({ ...looks[0], text: '5' })
  await page.context().close()

  await open(text)
  const names = page.locator('.math-name')
  expect(await names.allTextContents()).toEqual(['x', 'x', '1'])
  const look = (selector: string) =>
    page.locator(selector).first().evaluate((el) => {
      const { fontFamily, fontSize, fontStyle, color } = getComputedStyle(el.querySelector('.lean-variable') ?? el)
      return { font: fontFamily.split(',')[0], fontSize, fontStyle, color }
    })
  // The colour's mark can be inside the font's or around it.
  expect(await look('.math-name')).toEqual(await look('.math .ML__mathit'))
  const heights = await page.locator('.cm-line').evaluateAll((lines) => lines.map((l) => l.getBoundingClientRect().height))
  expect(heights[2]).toBe(heights[3])
  await page.locator('.cm-line').nth(2).click()
  await press('End')
  await press('ArrowLeft')
  await press('ArrowLeft')
  await press('Backspace')
  await type('x')
  await fileIs(text)
  expect(await page.locator('math-field').count()).toBe(0)
})

test('number types look the same in math as in the text, and a quantifier has a little space after it', { timeout: 30_000 }, async () => {
  await open('-- so `∃ b : ℚ, b = 1` holds\nexample {a : ℚ} (h : ∃ b : ℚ, a = b) (g : ∃! b : ℚ, a = b) : ∀ b : ℚ, a = b := by\n  simp\n')
  const types = await page.locator('.cm-line').nth(1).evaluate((line) => {
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT, (node) => (node.textContent!.trim() === 'ℚ' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP))
    const found = []
    while (walker.nextNode()) {
      const { fontFamily, fontSize, fontStyle, color, webkitTextStrokeWidth } = getComputedStyle(walker.currentNode.parentElement!)
      const range = document.createRange()
      range.selectNodeContents(walker.currentNode)
      const width = Math.round(range.getBoundingClientRect().width * 10) / 10
      found.push({ font: fontFamily.split(',')[0], size: Math.round(parseFloat(fontSize) * 10) / 10, fontStyle, color, stroke: webkitTextStrokeWidth, width })
    }
    return found
  })
  expect(types).toHaveLength(4)
  for (const type of types.slice(1)) expect(type).toEqual(types[0])
  const colours = await page.locator('.math.in-comment').evaluate((math) => [math, math.querySelector('.number-type')!].map((e) => getComputedStyle(e).color))
  expect(colours[1]).toBe(colours[0])

  // The space between `∃` and `b`, as a part of the math's size.
  const gaps = await page.locator('.math:not(.in-comment)').evaluateAll((all) =>
    all.map((math) => {
      const name = math.querySelector('.lean-variable')!
      const sign = [...math.querySelectorAll('.ML__cmr')].findLast((e) => e.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING)!
      return (name.getBoundingClientRect().left - sign.getBoundingClientRect().right) / parseFloat(getComputedStyle(math).fontSize)
    }))
  expect(gaps).toHaveLength(3)
  for (const gap of gaps) expect(gap).toBeCloseTo(1 / 6, 1)
})

test('numbers and names in math have their colours next to a minus sign, a bracket or a comma', { timeout: 30_000 }, async () => {
  await open('example {foo a₁ bar₁ : ℝ} (h : -foo = (-6, 5)) (g : |6| = -bar₁) : ∃ m n : ℤ, m = 1 := by\n  use -6, -2.5\n  -- so `-6 = 1`\n')
  const drawn = await page.locator('.math').evaluateAll((all) =>
    all.map((math) => ['.lean-constant', '.lean-variable'].map((c) => [...math.querySelectorAll(c)].map((e) => e.textContent).join(' '))))
  expect(drawn).toEqual([['6 5', 'f oo'], ['6 1', 'bar'], ['1', 'm n m'], ['6', ''], ['2.5', ''], ['6 1', '']])
  const colours = await page.locator('.math').evaluateAll((all) =>
    all.slice(3).map((math) => [math, math.querySelector('.lean-constant')!].map((e) => getComputedStyle(e).color)))
  // The minus sign is left as it is in `−x`, and a comment is all one colour.
  expect(colours[0]![1]).not.toBe(colours[0]![0])
  expect(colours[2]![1]).toBe(colours[2]![0])
})

/** The middle of `word` in the `line`th line on the screen. */
async function middleOf(line: number, word: string) {
  return page.locator('.cm-line').nth(line).evaluate((el, w) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf(w)
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + w.length)
      const { x, y, width, height } = range.getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    }
    throw new Error(`No ${w} in the line`)
  }, word)
}

const DEFINED = `theorem t1 : True := trivial

example : True := by
  exact t1
`
const asked = () => page.evaluate(() => testHost.asked())
/** Checks where the cursor is by typing there, then undoing it, after time for an answer from the host. */
async function cursorIsAt(marked: string) {
  await pause(100)
  await type('!')
  await fileIs(marked)
  await press('Control+z')
  await fileIs(DEFINED)
}

test('F12 goes to a definition in the same file, and Alt+← and Alt+→ go back and forward, then through the host', async () => {
  await open(DEFINED)
  await page.locator('.cm-line').nth(3).click()
  await press('End')
  await press('F12')
  // The name is selected, so typing replaces it.
  await cursorIsAt(DEFINED.replace('theorem t1', 'theorem !'))
  await press('Alt+ArrowLeft')
  await cursorIsAt(DEFINED.replace('exact t1', 'exact t1!'))
  await press('Alt+ArrowRight')
  await cursorIsAt(DEFINED.replace('theorem t1', 'theorem t1!'))
  await press('Alt+ArrowLeft')
  // The page's jumps are used up: VS Code's history is next.
  await press('Alt+ArrowLeft')
  await vi.waitFor(async () => expect(await asked()).toEqual(['back']), 3000)
  await cursorIsAt(DEFINED.replace('exact t1', 'exact t1!'))
  // A name defined elsewhere is for the host to show.
  await page.locator('.cm-line').first().click()
  await press('End')
  await press('F12')
  await vi.waitFor(async () => expect(await asked()).toEqual(['back', 'definition of trivial']), 3000)
  await cursorIsAt(DEFINED.replace('trivial', 'trivial!'))
})

const RENAMING = `theorem t1 {x y : ℝ} (h : x = 2) : x ^ 2 / y + x = 4 := by
  simp [h, trivial]
`
const renameInput = () => page.locator('.rename-box input')

test('F2 renames the name at the cursor, everywhere, in one undo step', async () => {
  await open(RENAMING)
  await page.locator('.cm-line').nth(1).click()
  await press('Home')
  for (let i = 0; i < 'simp [h'.length; i++) await press('ArrowRight')
  await press('F2')
  await renameInput().waitFor()
  expect(await renameInput().inputValue()).toBe('h')
  // Esc leaves it, and so does the same name.
  await press('Escape')
  await vi.waitFor(async () => expect(await renameInput().count()).toBe(0), 3000)
  await press('F2')
  await renameInput().waitFor()
  await press('Enter')
  await vi.waitFor(async () => expect(await renameInput().count()).toBe(0), 3000)
  await fileIs(RENAMING)
  // The old name is selected, so typing replaces it, with Lean's abbreviations.
  await press('F2')
  await renameInput().waitFor()
  await type('h2 a')
  await press('Enter')
  await vi.waitFor(async () => expect(await page.locator('.rename-problem').textContent()).toBe("h2 a can't be a name."), 3000)
  await press('Control+a')
  await type('hx\\1')
  await press('Enter')
  const renamed = RENAMING.replace('(h :', '(hx₁ :').replace('[h,', '[hx₁,')
  await fileIs(renamed)
  // The cursor is still after the name, and has the keyboard.
  await type('!')
  await fileIs(renamed.replace('[hx₁,', '[hx₁!,'))
  await press('Control+z')
  await fileIs(renamed)
  await press('Control+z')
  await fileIs(RENAMING)
})

/** Renames `h` to `hx`, from its use on the second line, up to pressing Enter. */
async function renameH() {
  await page.locator('.cm-line').nth(1).click()
  await press('Home')
  for (let i = 0; i < 'simp [h'.length; i++) await press('ArrowRight')
  await press('F2')
  await renameInput().waitFor()
  await type('hx')
  await press('Enter')
}
const setRenaming = (how: Parameters<TestHost['setRenaming']>[0]) => page.evaluate((h) => testHost.setRenaming(h), how)
const isAsked = (what: string) => vi.waitFor(async () => expect(await asked()).toContain(what), 3000)
const RENAMED = RENAMING.replace('(h :', '(hx :').replace('[h,', '[hx,')

test('a rename changes no file if the text changes while Lean answers, and can be tried again', async () => {
  await open(RENAMING)
  await setRenaming({ isHeld: true })
  await renameH()
  await isAsked('rename')
  await change(`-- Before\n${RENAMING}`)
  await setRenaming({})
  await vi.waitFor(async () => expect(await page.locator('.rename-problem').textContent()).toContain('try again'), 3000)
  await fileIs(`-- Before\n${RENAMING}`)
  expect(await asked()).not.toContain('other files renamed')
  await press('Enter')
  await fileIs(`-- Before\n${RENAMED}`)
  await isAsked('other files renamed')
})

test('a rename changes no file if the text changes on both sides of the name, which loses its place', async () => {
  await open(RENAMING)
  await setRenaming({ isHeld: true })
  await renameH()
  await isAsked('rename')
  await change(`-- Before\n${RENAMING}-- After\n`)
  await setRenaming({})
  await vi.waitFor(async () => expect(await page.locator('.rename-note').textContent()).toContain('changed'), 3000)
  expect(await renameInput().count()).toBe(0)
  await fileIs(`-- Before\n${RENAMING}-- After\n`)
  expect(await asked()).not.toContain('other files renamed')
})

test('Esc cancels a rename while Lean answers', async () => {
  await open(RENAMING)
  await setRenaming({ isHeld: true })
  await renameH()
  await isAsked('rename')
  await press('Escape')
  await vi.waitFor(async () => expect(await renameInput().count()).toBe(0), 3000)
  await setRenaming({})
  await isAsked('rename h to hx')
  await pause(100)
  await fileIs(RENAMING)
  expect(await asked()).not.toContain('other files renamed')
})

test("a rename whose changes can't be made says so, and its box can be used again", async () => {
  await open(RENAMING)
  await setRenaming({ isBroken: true })
  await renameH()
  await page.locator('.rename-problem').waitFor({ timeout: 3000 })
  await fileIs(RENAMING)
  expect(await asked()).not.toContain('other files renamed')
  await setRenaming({})
  await press('Enter')
  await fileIs(RENAMED)
})

test("a rename is undone if the other files can't be changed", async () => {
  await open(RENAMING)
  await setRenaming({ othersProblem: 'Not there.' })
  await renameH()
  await vi.waitFor(async () => expect(await page.locator('.rename-note').textContent()).toContain('Not there.'), 3000)
  await fileIs(RENAMING)
})

test('F2 in a math field renames the name at its cursor, and redraws its uses', async () => {
  await open(RENAMING)
  await openMath(1)
  // At the end, after `4`, there's no name.
  await press('End')
  await press('F2')
  await vi.waitFor(async () => expect(await page.locator('.rename-note').textContent()).toContain('Put the cursor on a name'), 3000)
  await openMath(1)
  await press('Home')
  // In the denominator, before `y`: past `x`, its exponent and into the bottom of the fraction.
  await page.evaluate(() => {
    const field = document.querySelector('math-field') as HTMLElement & { value: string; position: number; lastOffset: number; getElementInfo(i: number): { latex?: string } | undefined }
    for (let i = 0; i <= field.lastOffset; i++) if (field.getElementInfo(i)?.latex === 'y') field.position = i
  })
  await press('F2')
  await renameInput().waitFor()
  expect(await renameInput().inputValue()).toBe('y')
  // Below the fraction, not over it.
  const [box, math] = [(await page.locator('.rename-box').boundingBox())!, (await page.locator('.math').nth(1).boundingBox())!]
  expect(box.y).toBeGreaterThanOrEqual(math.y + math.height)
  await type('z')
  await press('Enter')
  const renamed = RENAMING.replace('{x y', '{x z').replace('/ y', '/ z')
  await fileIs(renamed)
  expect(await page.locator('.math').nth(1).textContent()).toContain('z')
})

test("F2 on a name that can't be renamed says why, until the cursor moves", async () => {
  await open(RENAMING)
  await page.locator('.cm-line').nth(1).click()
  await press('End')
  await press('ArrowLeft')
  await press('F2')
  await vi.waitFor(async () => expect(await page.locator('.rename-note').textContent()).toBe("It's in a library."), 3000)
  await press('ArrowLeft')
  await vi.waitFor(async () => expect(await page.locator('.rename-note').count()).toBe(0), 3000)
  await fileIs(RENAMING)
})

test('a definition out of view is put in the middle of the window, with its name selected', async () => {
  await open(`example : True := by\n  exact far\n${'\n'.repeat(200)}theorem far : True := trivial\n`)
  await page.locator('.cm-line').nth(1).click()
  await press('End')
  await press('F12')
  await vi.waitFor(async () => expect(await page.evaluate(() => getSelection()?.toString())).toBe('far'), 3000)
  const offCentre = () =>
    page.evaluate(() => {
      const line = [...document.querySelectorAll('.cm-line')].find((el) => el.textContent?.startsWith('theorem far'))
      if (!line) return Infinity
      const [box, window] = [line.getBoundingClientRect(), document.querySelector('.cm-scroller')!.getBoundingClientRect()]
      return Math.abs((box.top + box.bottom) / 2 - (window.top + window.bottom) / 2) / box.height
    })
  // Within a line or so of the middle.
  await vi.waitFor(async () => expect(await offCentre()).toBeLessThan(1.5), 3000)
})

test('Ctrl+click goes to a definition, and Go Back returns to where the click was', async () => {
  await open(DEFINED)
  await page.locator('.cm-line').first().click()
  const { x, y } = await middleOf(3, 't1')
  await page.keyboard.down('Control')
  await page.mouse.click(x, y)
  await page.keyboard.up('Control')
  await cursorIsAt(DEFINED.replace('theorem t1', 'theorem !'))
  await press('Alt+ArrowLeft')
  await cursorIsAt(DEFINED.replace('exact t1', 'exact t!1'))
})

test('holding Ctrl underlines the name under the mouse, as a link, but not in a comment', async () => {
  await open(`${DEFINED}-- see t1\n`)
  const underlined = () => page.locator('.lean-definition-link').evaluateAll((all) => all.map((el) => el.textContent).join(''))
  const { x, y } = await middleOf(3, 't1')
  await page.mouse.move(x, y)
  await pause(50)
  expect(await underlined()).toBe('')
  await page.keyboard.down('Control')
  await vi.waitFor(async () => expect(await underlined()).toBe('t1'), 3000)
  // Past the end of the line, nothing is under the mouse.
  await page.mouse.move(x + 400, y)
  await vi.waitFor(async () => expect(await underlined()).toBe(''), 3000)
  await page.mouse.move(x, y)
  await vi.waitFor(async () => expect(await underlined()).toBe('t1'), 3000)
  const comment = await middleOf(4, 't1')
  await page.mouse.move(comment.x, comment.y)
  await vi.waitFor(async () => expect(await underlined()).toBe(''), 3000)
  await page.mouse.move(x, y)
  await vi.waitFor(async () => expect(await underlined()).toBe('t1'), 3000)
  await page.keyboard.up('Control')
  await vi.waitFor(async () => expect(await underlined()).toBe(''), 3000)
})

test('a read-only file takes no typing or math, but does take changes made elsewhere', async () => {
  await open(START, true)
  await page.locator('.cm-line').nth(2).click()
  await type('ab')
  for (const key of ['Backspace', 'Delete', 'Enter', 'Tab', 'Control+x']) await press(key)
  await page.locator('.math').first().click()
  await pause(200)
  expect(await page.locator('math-field').count()).toBe(0)
  expect(await page.evaluate(() => testHost.edits())).toBe(0)
  expect(await file()).toBe(START)
  await change(START.replace('simp', 'ring'))
  await vi.waitFor(async () => expect(await page.locator('.cm-content').textContent()).toContain('ring'), 3000)
  // Undo doesn't take back a change made elsewhere.
  await press('Control+z')
  await pause(100)
  expect(await page.locator('.cm-content').textContent()).toContain('ring')
})

const count = () => page.locator('.find-count').textContent()
const countIs = (text: string) => vi.waitFor(async () => expect(await count()).toBe(text), 3000)

test('Ctrl+F finds text as it is typed, and Enter, Shift+Enter, F3 and Shift+F3 step through it', { timeout: 30_000 }, async () => {
  await open(START)
  await page.locator('.cm-line').first().click()
  await press('Control+f')
  await page.locator('.find-widget').waitFor()
  await type('ring')
  await countIs('1 of 2')
  await press('Enter')
  await countIs('2 of 2')
  await press('Enter')
  await countIs('1 of 2')
  await press('Shift+Enter')
  await countIs('2 of 2')
  await press('F3')
  await countIs('1 of 2')
  await press('Shift+F3')
  await countIs('2 of 2')
  expect(await page.locator('.cm-searchMatch').count()).toBe(2)
  expect(await page.locator('.cm-searchMatch-selected').count()).toBe(1)
  await type('x')
  await countIs('No results')
})

test('a match in drawn math selects and highlights the whole math, and Escape leaves it selected', { timeout: 30_000 }, async () => {
  await open(START)
  await page.locator('.cm-line').first().click()
  await press('Control+f')
  await type('2 * x')
  await countIs('1 of 1')
  // The whole of `_ = 2 * x` is drawn, so it's highlighted as one.
  const current = page.locator('.find-math-match-current')
  await current.waitFor()
  expect(await current.locator('.math').count()).toBe(1)
  await press('Escape')
  await page.locator('.find-widget').waitFor({ state: 'detached' })
  expect(await page.locator('.find-math-match').count()).toBe(0)
  // The focus is back in the text, with the math selected: typing replaces it.
  await type('z')
  await fileIs(START.replace('_ = 2 * x', 'z'))
})

test('math with several matches in it is one step, and the count says which match it is', { timeout: 30_000 }, async () => {
  await open(START)
  await page.locator('.cm-line').first().click()
  await press('Control+f')
  // As a whole word: in `{x y : ℝ}`, then the math `x = 2`, `x = 1`, `x = y`, and `_ = 2 * x`.
  await press('Alt+w')
  await type('x')
  await countIs('1 of 5')
  expect(await page.locator('.find-math-match').count()).toBe(4)
  for (const expected of ['2 of 5', '3 of 5', '4 of 5', '5 of 5', '1 of 5']) {
    await press('Enter')
    await countIs(expected)
  }
  // Both `x` and `y` in `x y`, and in the math `x = y`, which is one step.
  await press('Alt+r')
  await page.locator('.find-input').first().fill('[xy]')
  await countIs('1 of 7')
  for (const expected of ['2 of 7', '3 of 7', '4 of 7', '5 of 7', '7 of 7', '1 of 7']) {
    await press('Enter')
    await countIs(expected)
  }
})

test('Alt+C matches case and Alt+W whole words, shown on their buttons', { timeout: 30_000 }, async () => {
  await open(START)
  await page.locator('.cm-line').first().click()
  await press('Control+f')
  await type('mathlib')
  await countIs('1 of 1')
  await press('Alt+c')
  await countIs('No results')
  expect(await page.locator('.find-option-caseSensitive').getAttribute('aria-pressed')).toBe('true')
  await press('Alt+c')
  await page.locator('.find-input').first().fill('rin')
  await countIs('1 of 2')
  await press('Alt+w')
  await countIs('No results')
  await page.locator('.find-option-wholeWord').click()
  await countIs('1 of 2')
})

test('Ctrl+H replaces one match at a time with Enter, in math too, and Replace All the rest', { timeout: 30_000 }, async () => {
  await open(START)
  await page.locator('.cm-line').first().click()
  // The selected text is what's looked for.
  await page.locator('.cm-line').nth(4).click()
  await press('End')
  for (let i = 0; i < 4; i++) await press('Shift+ArrowLeft')
  await press('Control+h')
  expect(await page.locator('.find-input').first().inputValue()).toBe('ring')
  await page.locator('.find-input').nth(1).waitFor()
  // The focus is in Replace, as there's something to look for.
  await type('linarith')
  await page.locator('.find-input').first().fill('2 * x')
  await countIs('1 of 1')
  await page.locator('.find-input').nth(1).fill('x * 2')
  await page.locator('.find-input').nth(1).press('Enter')
  await fileIs(START.replace('2 * x', 'x * 2'))
  await countIs('No results')
  // Typing in Find looks from where Replace left the cursor, after the math.
  await page.locator('.find-input').first().fill('ring')
  await page.locator('.find-input').nth(1).fill('linarith')
  await countIs('2 of 2')
  await page.locator('.find-replace-all').click()
  await fileIs(START.replace('2 * x', 'x * 2').replaceAll('ring', 'linarith'))
  // One undo step for Replace All.
  await page.locator('.cm-content').focus()
  await press('Control+z')
  await fileIs(START.replace('2 * x', 'x * 2'))
})

test('Tab goes from Find to Replace, and Shift+Tab back, before the buttons', { timeout: 30_000 }, async () => {
  await open(START)
  await page.locator('.cm-line').first().click()
  await press('Control+h')
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.className)
  await vi.waitFor(async () => expect(await focused()).toBe('Find'))
  await press('Tab')
  expect(await focused()).toBe('Replace')
  await press('Shift+Tab')
  expect(await focused()).toBe('Find')
  // From Replace, Tab goes on to its buttons.
  await press('Tab')
  await press('Tab')
  expect(await focused()).toBe('Replace (Enter)')
})

test('a regular expression replaces with its groups', { timeout: 30_000 }, async () => {
  await open(START)
  await page.locator('.cm-line').first().click()
  await press('Control+h')
  await press('Alt+r')
  await page.locator('.find-input').first().fill('by (\\w+)')
  await page.locator('.find-input').nth(1).fill('by $1 -- was $1')
  await countIs('1 of 2')
  await press('Control+Alt+Enter')
  await fileIs(START.replaceAll('by ring', 'by ring -- was ring'))
})

test('Find opens in a read-only file, without Replace', { timeout: 30_000 }, async () => {
  await open(START, true)
  await page.locator('.cm-line').first().click()
  await press('Control+h')
  await page.locator('.find-widget').waitFor()
  expect(await page.locator('.find-replace-row').isVisible()).toBe(false)
  expect(await page.locator('.find-expand').isVisible()).toBe(false)
  await type('ring')
  await countIs('1 of 2')
})

test('MN in Find and Replace: n^2 finds n ^ 2, 2n<=4 finds 2 * n ≤ 4, and n^3 is put in as n ^ 3', { timeout: 30_000 }, async () => {
  const text = `${START}\nexample (n : ℕ) (h : n ^ 2 = 4) : 2 * n ≤ 4 := by\n  nlinarith\n`
  await open(text)
  await page.locator('.cm-line').first().click()
  await press('Control+f')
  await type('n^2')
  await countIs('1 of 1')
  expect(await page.locator('.find-note').textContent()).toBe('Lean: n ^ 2')
  await page.locator('.find-input').first().fill('2n<=4')
  await countIs('1 of 1')
  expect(await page.locator('.find-note').textContent()).toBe('Lean: 2 * n ≤ 4')
  // Words aren't math, so are looked for as typed, with no note.
  await page.locator('.find-input').first().fill('by ring')
  await countIs('1 of 2')
  expect(await page.locator('.find-note').isVisible()).toBe(false)
  await press('Escape')
  await press('Control+h')
  await page.locator('.find-input').first().fill('n^2')
  await page.locator('.find-input').nth(1).fill('n^3')
  await countIs('1 of 1')
  expect(await page.locator('.find-note').textContent()).toBe('Lean: n ^ 2 → n ^ 3')
  await page.locator('.find-input').nth(1).press('Enter')
  await fileIs(text.replace('n ^ 2', 'n ^ 3'))
})

test('line numbers can be turned off, made relative to the cursor, and sized and coloured', { timeout: 30_000 }, async () => {
  await open(START)
  const numbers = () => page.locator('.cm-lineNumbers .cm-gutterElement').allTextContents()
  const look = (l: Parameters<TestHost['setLineNumbers']>[0]) => page.evaluate((x) => testHost.setLineNumbers(x), l)
  // Smaller than the text by default, with the cursor line's number marked.
  await page.locator('.cm-line').nth(2).click()
  const cursorLine = page.locator('.cm-lineNumbers .cm-cursorLineNumber')
  expect(await cursorLine.textContent()).toBe('3')
  const size = (selector: string) => page.locator(selector).first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
  expect(await size('.cm-lineNumbers .cm-gutterElement')).toBeCloseTo(0.85 * (await size('.cm-line')), 0)
  await look({ show: 'off', size: 0.85 })
  expect(await page.locator('.cm-lineNumbers').count()).toBe(0)
  // Without them, the gutter has no edge, and the text starts half as far in.
  const edge = () => page.locator('.cm-gutters').evaluate((e) => getComputedStyle(e).borderRightColor)
  expect(await edge()).toBe('rgba(0, 0, 0, 0)')
  const padding = () => page.locator('.cm-line').first().evaluate((e) => parseFloat(getComputedStyle(e).paddingLeft))
  const offPadding = await padding()
  await look({ show: 'relative', size: 1, colour: 'rgb(255, 0, 0)' })
  expect(await edge()).not.toBe('rgba(0, 0, 0, 0)')
  expect(await padding()).toBeCloseTo(2 * offPadding, 0)
  expect((await numbers()).slice(1, 5)).toEqual(['2', '1', '3', '1'])
  expect(await size('.cm-lineNumbers .cm-gutterElement')).toBeCloseTo(await size('.cm-line'), 0)
  const colour = await page.locator('.cm-lineNumbers .cm-gutterElement').nth(1).evaluate((e) => getComputedStyle(e).color)
  expect(colour).toBe('rgb(255, 0, 0)')
  // They follow the cursor.
  await press('ArrowDown')
  await vi.waitFor(async () => expect((await numbers()).slice(1, 5)).toEqual(['3', '2', '1', '4']))
})

test('the settings for how the math and the text look', { timeout: 30_000 }, async () => {
  await open('-- so `n ^ 2 = 4` holds\nexample (n : ℤ) (h : n ^ 2 = 4) : 4 = n ^ 2 := by rw [h]\n')
  const look = (l: Parameters<TestHost['setLook']>[0]) => page.evaluate((x) => testHost.setLook(x), l)
  const css = (selector: string, name: string) => page.locator(selector).first().evaluate((e, n) => getComputedStyle(e).getPropertyValue(n), name)
  const drawn = () => page.locator('.math').count()
  const all = await drawn()
  const textSize = parseFloat(await css('.cm-line', 'font-size'))
  expect(parseFloat(await css('.math', 'font-size'))).toBeCloseTo(1.1 * textSize, 1)
  const ownColour = await css('.lean-keyword', 'color')
  expect(await page.locator('.dimmed').count()).toBe(0)

  await look({ mathSize: 1.5, mathThickness: 0, colours: { variable: 'rgb(255, 0, 0)', keyword: 'no such colour' }, dimsTactics: true })
  expect(parseFloat(await css('.math', 'font-size'))).toBeCloseTo(1.5 * textSize, 1)
  expect(parseFloat(await css('.math', '-webkit-text-stroke-width'))).toBe(0)
  expect(await css('.math:not(.in-comment) .lean-variable', 'color')).toBe('rgb(255, 0, 0)')
  expect(await css('.lean-keyword', 'color')).toBe(ownColour)
  expect((await page.locator('.dimmed').allTextContents()).join('')).toBe(':= by rw [h]')

  // Math in a comment is left as text, but can still be opened, and is text again afterwards.
  await look({ drawsCommentMath: false, showsPreview: false })
  expect(await drawn()).toBe(all - 1)
  expect(await page.locator('.cm-line').first().textContent()).toBe('-- so `n ^ 2 = 4` holds')
  await page.locator('.cm-line').first().click({ position: { x: 90, y: 8 } })
  await press('Control+m')
  await page.locator('math-field').waitFor()
  await page.keyboard.type('+1')
  await fileIs('-- so `n ^ 2 = 4 + 1` holds\nexample (n : ℤ) (h : n ^ 2 = 4) : 4 = n ^ 2 := by rw [h]\n')
  expect(await page.locator('.cm-tooltip .lean-source').count()).toBe(0)
  await press('Enter')
  expect(await page.locator('.cm-line').first().textContent()).toBe('-- so `n ^ 2 = 4 + 1` holds')
  await look({})
  expect(await drawn()).toBe(all)
})

test('the editor gets the keyboard back if it loses it to nothing, and says so', { timeout: 30_000 }, async () => {
  await open(START)
  await page.locator('.cm-line').first().click()
  // Not just after a click, which would be why.
  await page.waitForTimeout(600)
  await page.keyboard.press('End')
  // As when the element with the focus gives it up, leaving it nowhere.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.waitForFunction(() => document.activeElement?.classList.contains('cm-content'))
  expect(await page.evaluate(() => testHost.logged())).toEqual([
    expect.stringMatching(/^The editor lost the keyboard from div\.cm-content.*, \d+ ms after the key End\. It was given back to div\.cm-content/),
  ])
  await page.keyboard.type('!')
  await expect.poll(() => page.evaluate(() => testHost.document())).toBe(START.replace('Mathlib', 'Mathlib!'))
})

test("the infoview's goals are drawn in MN, kept up to date, and put back as Lean has them", async () => {
  page = await (await browser.newContext()).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(new URL('infoview.html', url).href)
  await page.waitForFunction(() => 'goals' in window)
  const drawn = () => page.locator('.mn-drawn').evaluateAll((all) => all.map((e) => (e as HTMLElement).title))
  const root = () => page.locator('#react_root').innerHTML()
  await page.evaluate(() => {
    const change = '<span class="inserted-text">2</span>'
    const goal = goalHtml([['n', 'ℤ'], ['h', `<span>n ^ 2</span> = ${change}`], ['m', 'ℤ', 'n + 1'], ['k', 'ℤ × ℤ', '7']], 'n / 2 = 1')
    // The one in a message stays as it is.
    document.querySelector('#react_root')!.innerHTML = `${goal}<pre>${goal}</pre>`
  })
  const before = await root()
  await page.evaluate(() => goals.set(true))
  expect(await drawn()).toEqual(['n ^ 2 = 2', 'n + 1', 'n / 2 = 1'])
  expect(await page.locator('.mn-hidden').count()).toBe(3)
  expect(await page.locator('.mn-drawn.inserted-text').count()).toBe(1)
  expect(await page.locator('.mn-hidden').first().isVisible()).toBe(false)

  // As React does it: text changed in place, and elements removed.
  await page.evaluate(() => void (document.querySelector('[data-is-goal] .font-code')!.firstChild!.nodeValue = 'Even n'))
  await vi.waitFor(async () => expect(await drawn()).toEqual(['n ^ 2 = 2', 'n + 1']))
  expect(await page.locator('[data-is-goal] .font-code').first().isVisible()).toBe(true)
  await page.evaluate(() => void (document.querySelector('[data-is-goal] .font-code')!.firstChild!.nodeValue = 'n / 2 = 1'))
  await vi.waitFor(async () => expect(await drawn()).toEqual(['n ^ 2 = 2', 'n + 1', 'n / 2 = 1']))
  await page.evaluate(() => goals.set(false))
  expect((await root()).replaceAll(' class=""', '')).toBe(before)
  await page.evaluate(() => goals.set(true))
  await page.evaluate(() => document.querySelectorAll('.goal-hyp').forEach((e) => e.nextElementSibling!.remove()))
  await vi.waitFor(async () => expect(await drawn()).toEqual(['n / 2 = 1']))
  expect(await page.evaluate(() => infoviewErrors)).toEqual([])
})

test('the symbols listed for a \\command have a Lean version, are the size of the math, and can be chosen', { timeout: 30_000 }, async () => {
  await open(START)
  await openMath(1)
  await press('End')
  const preview = page.locator('.cm-tooltip:has(.lean-source)')
  await preview.waitFor()
  await type('\\l')
  const list = page.locator('.symbol-list')
  await list.waitFor()
  const names = () => page.locator('.symbol-name').allInnerTexts()
  const listed = await names()
  expect(listed.slice(0, 2)).toEqual(['\\l', '\\le'])
  expect(listed).toContain('\\lt')
  expect(listed).not.toContain('\\ln')
  const size = (selector: string) => page.locator(selector).first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
  expect(await size('.symbol-list .math')).toBeCloseTo(await size('math-field'), 0)
  expect(await preview.isVisible()).toBe(false)
  // To the right of what's typed, and still there as more is.
  const left = async () => (await list.boundingBox())!.x
  const opened = await left()
  const field = (await page.locator('math-field').boundingBox())!
  expect(Math.abs(opened - (field.x + field.width))).toBeLessThan(5)
  // Narrowed as more is typed, and gone with nothing to list.
  await type('o')
  expect(await names()).toEqual(['\\lor'])
  expect(await left()).toBeCloseTo(opened, 0)
  await type('x')
  expect(await list.count()).toBe(0)
  await press('Backspace')
  await press('Backspace')
  await list.waitFor()
  expect(await names()).toEqual(listed)
  // MathLive's own never appears.
  expect(await page.locator('#mathlive-suggestion-popover').count()).toBe(0)
  await press('ArrowUp')
  await press('ArrowDown')
  for (let i = 0; i < listed.indexOf('\\lt'); i++) await press('ArrowDown')
  await press('Enter')
  expect(await list.count()).toBe(0)
  await preview.waitFor()
  await type('2')
  await press('Enter')
  await fileIs(START.replace('x = 1 :=', 'x = 1 < 2 :='))
})

test("Lean's names can be chosen from the list in a math field, which may turn it into Lean", { timeout: 40_000 }, async () => {
  const start = async (typed: string) => {
    if (page && !page.isClosed()) await page.context().close()
    await open('')
    await page.locator('.cm-content').focus()
    await type(typed)
    await page.locator('.symbol-list').waitFor()
  }
  // The list is hidden until it's been put in its place, and has no text until then.
  const firstIs = (symbol: string) => vi.waitFor(async () => expect(await page.locator('.symbol-list .chosen').innerText()).toContain(symbol), 3000)
  await start('example (h : \\al')
  await firstIs('∀')
  await press('Enter')
  await type(' b, b^2\\u')
  await page.locator('.symbol-name').filter({ hasText: /^\\un$/ }).click()
  await type('s=s')
  await fileIs('example (h : ∀ b, b ^ 2 ∪ s = s\n')
  // It's drawn in the text's font, as it's only text.
  await start('example (h : a = b \\l')
  await firstIs('←')
  await press('Tab')
  expect(await page.locator('math-field').count()).toBe(0)
  await type(' c')
  await fileIs('example (h : a = b ← c\n')
  // In a comment, there are only those that can be math.
  for (const choose of [() => press('Enter'), () => press('Space')]) {
    await page.context().close()
    await open('-- so here\nexample {a b : ℝ} : a = b := by\n  simp')
    await page.locator('.cm-content').focus()
    await press('Control+Home')
    await press('End')
    await type(' ')
    await press('Control+m')
    await type('a=1\\l')
    await firstIs('≤')
    await press('Backspace')
    await type('an')
    await firstIs('∧')
    await choose()
    await type('b=2')
    await press('Enter')
    await fileIs('-- so here `a = 1 ∧ b = 2`\nexample {a b : ℝ} : a = b := by\n  simp\n')
  }
})

test('a symbol in the list can be clicked, a space only finishes what is typed, and the list goes when the field does', { timeout: 30_000 }, async () => {
  await open(START)
  await openMath(1)
  await press('End')
  await type('\\an')
  await page.locator('.symbol-name').filter({ hasText: /^\\an$/ }).click()
  await type('x\\g ')
  const latex = () => page.locator('math-field').evaluate((e) => (e as HTMLInputElement).value)
  expect(await latex()).toMatch(/\\g(\\,)?$/)
  await type('\\ln ')
  expect(await latex()).toMatch(/\\ln$/)
  await type('2\\')
  await type('o')
  await page.locator('.symbol-list').waitFor()
  await page.locator('.cm-line').first().click()
  await vi.waitFor(async () => expect(await page.locator('.symbol-list').count()).toBe(0))
})

test("Lean's abbreviations are listed in the text as they're typed, and can be chosen", { timeout: 30_000 }, async () => {
  await open(START)
  await goToEnd()
  await type('  rw [\\l')
  const list = page.locator('.symbol-list')
  await list.waitFor()
  const rows = () => page.locator('.symbol-list li').allInnerTexts()
  expect((await rows()).slice(0, 3).map((row) => row.replace(/\s+/g, ' '))).toEqual(['← \\l', 'λ \\la', '≤ \\le'])
  // Below the line, starting at the backslash.
  const line = (await page.locator('.cm-line').last().boundingBox())!
  expect((await list.boundingBox())!.y).toBeGreaterThan(line.y + line.height / 2)
  // It narrows as more is typed.
  await type('e')
  await vi.waitFor(async () => expect((await rows())[0]!.replace(/\s+/g, ' ')).toBe('≤ \\le'))
  expect((await rows()).every((row) => row.includes('\\le'))).toBe(true)
  expect(await page.locator('.symbol-list .chosen').innerText()).toContain('\\le')
  await press('Backspace')
  await vi.waitFor(async () => expect((await rows())[0]!.replace(/\s+/g, ' ')).toBe('← \\l'))
  await press('Tab')
  expect(await list.count()).toBe(0)
  await type(' h\\l')
  await list.waitFor()
  await press('ArrowDown')
  await press('ArrowDown')
  await press('ArrowUp')
  await press('ArrowDown')
  await press('Enter')
  expect(await list.count()).toBe(0)
  // Esc closes it, and a space still finishes what's typed.
  await type('\\l')
  await list.waitFor()
  await press('Escape')
  expect(await list.count()).toBe(0)
  await type(' \\<')
  await page.locator('.symbol-name').filter({ hasText: /^\\<>$/ }).click()
  await type('x')
  await fileIs(`${START}  rw [← h≤← ⟨x⟩\n`)
  // Moving the cursor closes it, and putting it after an abbreviation doesn't open it.
  await type('\\a')
  await list.waitFor()
  await press('ArrowLeft')
  expect(await list.count()).toBe(0)
  await press('ArrowRight')
  await pause(100)
  expect(await list.count()).toBe(0)
})

test.each([
  // A `\\` starts math for a hypothesis, going by its name.
  ['(h : \\ex b, a=b', '(h : ∃ b, a = b'],
  ['(h : \\fo b, a=b', '(h : ∀ b, a = b'],
  ['(hx : \\neg a=1', '(hx : ¬a = 1'],
  ['(h : \\int_0^1 x dx = 1', '(h : ∫ x in 0..1, x = 1'],
  ['(h : \\R)', '(h : ℝ)'],
  ["(h : \\sum' n : \\N, a = 1", "(h : ∑' n : ℕ, a = 1"],
  ['(h : \\sum n : \\N, a = 1', '(h : ∑ n : ℕ, a = 1'],
  ['(h : \\||\\sum n : \\N, a\\|| = 1', '(h : ‖∑ n : ℕ, a‖ = 1'],
  ['(h : \\int x : \\R, x = 1', '(h : ∫ x : ℝ, x = 1'],
  // Otherwise, only once the symbol starts a statement.
  ['(pos : \\all b, a^2=b', '(pos : ∀ b, a ^ 2 = b'],
  ['(pos : \\fo b, a^2=b', '(pos : ∀ b, a ^ 2 = b'],
  ['(n : \\N) (m : \\int)', '(n : ℕ) (m : ℤ)'],
  ['{b : \\Q} (h : \\ex c, b=c', '{b : ℚ} (h : ∃ c, b = c'],
  // Names that the math binds itself can be multiplied too, even if they spell one of Lean's words.
  ['{t : \\R} (h : \\ex b : \\R,bt<0) : t \\ne 0', '{t : ℝ} (h : ∃ b : ℝ, b * t < 0) : t ≠ 0'],
  ['{t : \\R} (h : \\ex a : \\R,at<0) : t \\ne 0', '{t : ℝ} (h : ∃ a : ℝ, a * t < 0) : t ≠ 0'],
  ['{t : \\R} (h : \\ex a : \\R, at < 0) : t \\ne 0', '{t : ℝ} (h : ∃ a : ℝ, a * t < 0) : t ≠ 0'],
  ['{t : \\R} (h : \\ex c : \\R, t = 1/2 ct + 1', '{t : ℝ} (h : ∃ c : ℝ, t = 1 / 2 * c * t + 1'],
])('\\ after a colon: %s', { timeout: 30_000 }, async (typed, saved) => {
  await open('')
  await page.locator('.cm-content').focus()
  await type(`example {a : \\Q} ${typed}`)
  await fileIs(`example {a : ℚ} ${saved}\n`)
})

test('a symbol chosen from the list in the text opens math if it starts a statement', { timeout: 30_000 }, async () => {
  for (const choose of [() => press('Enter'), () => press('Tab'), () => page.locator('.symbol-name').filter({ hasText: /^\\ex$/ }).click()]) {
    if (page && !page.isClosed()) await page.context().close()
    await open('')
    await page.locator('.cm-content').focus()
    await type('example {a : ℚ} (pos : \\ex')
    expect(await page.locator('math-field').count()).toBe(0)
    await choose()
    await page.waitForSelector('math-field')
    expect(await page.locator('.symbol-list').count()).toBe(0)
    await type(' b, a^2=b')
    await fileIs('example {a : ℚ} (pos : ∃ b, a ^ 2 = b\n')
  }
  // Not a type, nor after Ctrl+L.
  await page.context().close()
  await open('')
  await page.locator('.cm-content').focus()
  await type('example (n : \\N')
  await press('Enter')
  expect(await page.locator('math-field').count()).toBe(0)
  await fileIs('example (n : ℕ\n')
})

const PROOF = 'example : True := by\n  \n'
const suggested = () => page.locator('.suggestions .cm-completionLabel').allInnerTexts()
const isListed = (names: string[]) => vi.waitFor(async () => expect(await suggested()).toEqual(names), 3000)
async function openProof(text = PROOF) {
  await open(text)
  await page.locator('.cm-line').nth(1).click()
  await press('End')
}

test("Lean's suggestions are listed as a name is typed, narrowed without asking again, and put in with Enter", async () => {
  await openProof()
  await type('exact a')
  await pause(400)
  expect(await asked()).toEqual([])
  const cursor = () => page.locator('.cm-cursor-primary').boundingBox()
  await type('d')
  await isListed(['add_comm', 'add_left_comm', 'Nat.add_comm'])
  // Below and to the right of the cursor, and still there as more is typed.
  const box = async () => (await page.locator('.suggestions').boundingBox())!
  const opened = await box()
  expect(Math.abs(opened.x - (await cursor())!.x)).toBeLessThan(4)
  expect(opened.y).toBeGreaterThan((await cursor())!.y)
  // Types come with the rows in view, on one line, and the icon is VS Code's for a theorem.
  await vi.waitFor(async () => expect((await page.locator('.suggestion-type').allInnerTexts())[0]).toBe('type of add_comm'))
  expect(await page.locator('.suggestions .codicon-symbol-event').count()).toBe(3)
  await type('d_l')
  await isListed(['add_left_comm'])
  expect((await box()).x).toBeCloseTo(opened.x, 0)
  expect(await page.locator('.suggestions .cm-completionMatchedText').innerText()).toBe('add_l')
  expect(await asked()).toEqual([`suggestions at ${'example : True := by\n  exact ad'.length}`])
  await pause(100)
  await press('Enter')
  await fileIs('example : True := by\n  exact add_left_comm\n')
  expect(await suggested()).toEqual([])
})

test('the arrow keys move through the suggestions, Tab puts one in, and Escape closes the list', async () => {
  await openProof()
  await type('si')
  await isListed(['simp', 'simp_all'])
  await pause(100)
  await press('ArrowDown')
  expect(await page.locator('.suggestions li[aria-selected] .cm-completionLabel').innerText()).toBe('simp_all')
  await press('Tab')
  await fileIs('example : True := by\n  simp_all\n')
  await type(' ad')
  await isListed(['add_comm', 'add_left_comm', 'Nat.add_comm'])
  await press('Escape')
  await isListed([])
  await pause(300)
  expect(await suggested()).toEqual([])
  await fileIs('example : True := by\n  simp_all ad\n')
})

test('Enter after a name typed in full starts a new line, even with longer ones listed', async () => {
  await openProof()
  await type('simp')
  await isListed(['simp', 'simp_all'])
  await pause(100)
  await press('Enter')
  await type('rfl')
  await pause(400)
  // It's the only one left, and it's all there.
  expect(await suggested()).toEqual([])
  await fileIs('example : True := by\n  simp\n  rfl\n')
})

test('Ctrl+Space lists suggestions with nothing typed, and a dot does by itself', async () => {
  await openProof()
  await press('Control+Space')
  await vi.waitFor(async () => expect((await suggested()).length).toBe(7))
  await press('Escape')
  await type('exact Nat.')
  await vi.waitFor(async () => expect((await suggested()).length).toBe(7))
})

test("Ctrl+Space with the list open shows and hides the chosen one's details, which follow the choice", { timeout: 30_000 }, async () => {
  const details = () => page.locator('.cm-completionInfo')
  await openProof()
  await type('si')
  await isListed(['simp', 'simp_all'])
  await pause(200)
  expect(await details().isVisible()).toBe(false)
  await press('Control+Space')
  await vi.waitFor(async () => expect(await details().isVisible()).toBe(true))
  expect(await details().innerText()).toMatch(/^type of\s+simp\s+About simp\. <b>not bold<\/b>$/)
  const list = (await page.locator('.suggestions').boundingBox())!
  const beside = (await details().boundingBox())!
  expect(beside.x).toBeGreaterThanOrEqual(list.x + list.width - 2)
  expect(beside.y).toBeCloseTo(list.y, 0)
  // Long documentation scrolls, within the window, and scrolling or clicking it leaves the list open.
  await press('ArrowDown')
  await vi.waitFor(async () => expect(await details().innerText()).toContain('Simplifies everything.'))
  // CodeMirror places the panel, which limits its height, a moment after it's filled.
  const long = await vi.waitFor(async () => {
    const box = (await details().boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
    return box
  })
  await page.mouse.move(long.x + 30, long.y + 60)
  await page.mouse.wheel(0, 200)
  await vi.waitFor(async () => expect(await details().evaluate((e) => e.scrollTop)).toBeGreaterThan(0))
  await page.mouse.click(long.x + 30, long.y + 60)
  await isListed(['simp', 'simp_all'])
  await press('Control+Space')
  await vi.waitFor(async () => expect(await details().isVisible()).toBe(false))
  await isListed(['simp', 'simp_all'])
  await press('Control+Space')
  await press('Escape')
  // Still shown for the next word, but not for one with nothing to say.
  await type(' ad')
  await isListed(['add_comm', 'add_left_comm', 'Nat.add_comm'])
  await vi.waitFor(async () => expect(await details().isVisible()).toBe(true))
  await press('Escape')
  await type(' rf')
  await isListed(['rfl'])
  await pause(200)
  expect(await details().isVisible()).toBe(false)
  expect((await asked()).filter((a) => a.startsWith('details'))).toEqual(['details shown', 'details hidden', 'details shown'])
})

test('the details go left of the list, or under it, where there is no room to the right', { timeout: 30_000 }, async () => {
  await openProof('example : True := by\n  ' + 'x '.repeat(30) + '\n')
  const boxes = async (width: number) => {
    await page.setViewportSize({ width, height: 700 })
    await press('End')
    await type(' si')
    await isListed(['simp', 'simp_all'])
    if (!(await page.locator('.cm-completionInfo').isVisible())) await press('Control+Space')
    await vi.waitFor(async () => expect(await page.locator('.cm-completionInfo').isVisible()).toBe(true))
    await pause(200)
    const found = [(await page.locator('.suggestions').boundingBox())!, (await page.locator('.cm-completionInfo').boundingBox())!] as const
    await press('Escape')
    return found
  }
  const [list, left] = await boxes(1150)
  expect(left.x + left.width).toBeLessThanOrEqual(list.x + 2)
  expect(left.x).toBeGreaterThanOrEqual(0)
  const [narrowList, under] = await boxes(700)
  expect(under.y).toBeGreaterThanOrEqual(narrowList.y + narrowList.height - 2)
  expect(under.x).toBeCloseTo(narrowList.x, 0)
  expect(under.x + under.width).toBeLessThanOrEqual(700)
})

test('a box says suggestions are loading if they take a while, until the list, Escape or another word', { timeout: 30_000 }, async () => {
  await openProof()
  const hold = (isHeld: boolean) => page.evaluate((h) => testHost.holdSuggestions(h), isHeld)
  await hold(true)
  const loading = page.locator('.suggestions-loading')
  await type('exact ad')
  await loading.waitFor()
  expect(await loading.innerText()).toBe('Loading suggestions…')
  const { x, y } = (await loading.boundingBox())!
  // It stays while more is typed, and the list then takes its place.
  await type('d')
  await pause(300)
  expect(await loading.count()).toBe(1)
  await hold(false)
  await isListed(['add_comm', 'add_left_comm', 'Nat.add_comm'])
  expect(await loading.count()).toBe(0)
  const list = (await page.locator('.suggestions').boundingBox())!
  expect(list.x).toBeCloseTo(x, 0)
  expect(list.y).toBeCloseTo(y, 0)
  await press('Escape')
  await hold(true)
  await type(' si')
  await loading.waitFor()
  await press('Escape')
  expect(await loading.count()).toBe(0)
  await hold(false)
  await pause(300)
  expect(await suggested()).toEqual([])
  await hold(true)
  await type(' mu')
  await loading.waitFor()
  await type(' ')
  expect(await loading.count()).toBe(0)
  await hold(false)
  await pause(300)
  expect(await page.locator('.suggestions').count()).toBe(0)
})

test('no suggestions in comments, math fields or read-only files', async () => {
  await openProof()
  await type('-- add')
  await pause(400)
  await press('Enter')
  await type('have h : add')
  await page.waitForSelector('math-field')
  await pause(400)
  await press('Control+Space')
  await pause(200)
  expect(await suggested()).toEqual([])
  expect(await asked()).toEqual([])
})

const FIXING = `example {x y : ℝ} (h : x = 2) : x = 2 := by
  simp?
  ring
`
const fixes = () => page.locator('.quick-fixes li')
const fixNote = () => page.locator('.rename-note')
const lightbulbs = () => page.locator('.lightbulb')
const setFixing = (how: Parameters<TestHost['setFixing']>[0]) => page.evaluate((h) => testHost.setFixing(h), how)
const showsCount = (locator: ReturnType<typeof fixes>, count: number) => vi.waitFor(async () => expect(await locator.count()).toBe(count), 3000)

test('Ctrl+. lists the quick fixes at the cursor, and Enter makes the chosen one, as one undo step', async () => {
  await open(FIXING)
  await page.locator('.cm-line').nth(1).click()
  await press('End')
  await press('Control+.')
  await showsCount(fixes(), 2)
  // Esc closes it, and so does moving the cursor.
  await press('Escape')
  await showsCount(fixes(), 0)
  await press('Control+.')
  await showsCount(fixes(), 2)
  await press('ArrowLeft')
  await showsCount(fixes(), 0)
  await press('End')
  await press('Control+.')
  await showsCount(fixes(), 2)
  await press('ArrowDown')
  expect(await page.locator('.quick-fixes li.chosen').textContent()).toBe('Try this: rfl')
  await press('ArrowDown')
  await press('Enter')
  const fixed = FIXING.replace('simp?', 'simp only [h]')
  await fileIs(fixed)
  await showsCount(fixes(), 0)
  // The keyboard is still in the text, after what was put in.
  await type('!')
  await fileIs(fixed.replace('[h]', '[h]!'))
  await press('Control+z')
  await press('Control+z')
  await fileIs(FIXING)
})

test('a lightbulb shows beside the cursor\'s line while there are quick fixes, and lists them when clicked', async () => {
  await open(FIXING)
  await page.locator('.cm-line').nth(2).click()
  await pause(500)
  await showsCount(lightbulbs(), 0)
  const lineLeft = (await page.locator('.cm-line').nth(1).boundingBox())!.x
  await page.locator('.cm-line').nth(1).click()
  await showsCount(lightbulbs(), 1)
  // Beside its own line, before its text, and it takes no room.
  const [bulb, line] = [(await lightbulbs().boundingBox())!, (await page.locator('.cm-line').nth(1).boundingBox())!]
  expect(line.x).toBe(lineLeft)
  // From the gutter's edge, which is 1 px wide.
  expect(bulb.x).toBeGreaterThanOrEqual(line.x - 1)
  expect(bulb.x + bulb.width).toBeLessThanOrEqual(line.x + 28)
  expect(Math.abs(bulb.y + bulb.height / 2 - (line.y + line.height / 2))).toBeLessThan(4)
  await lightbulbs().click()
  await showsCount(fixes(), 2)
  await fixes().nth(1).click()
  await fileIs(FIXING.replace('simp?', 'rfl'))
  await showsCount(lightbulbs(), 0)
})

test("quick fixes aren't listed if the text changed while Lean answered, and problems are said", async () => {
  await open(FIXING)
  await page.locator('.cm-line').nth(1).click()
  await press('End')
  await setFixing({ isHeld: true })
  await press('Control+.')
  await vi.waitFor(async () => expect(await fixNote().textContent()).toContain('Looking'), 3000)
  await type(' ')
  await setFixing({ problem: 'Not possible.' })
  await pause(200)
  expect(await fixes().count()).toBe(0)
  await press('Control+.')
  await showsCount(fixes(), 2)
  await press('Enter')
  await vi.waitFor(async () => expect(await fixNote().textContent()).toBe('Not possible.'), 3000)
  await page.locator('.cm-line').nth(2).click()
  await press('Control+.')
  await vi.waitFor(async () => expect(await fixNote().textContent()).toBe('No quick fixes here.'), 3000)
})

const applies = () => page.locator('.lean-apply')
/** Rests the mouse on `simp?`, with a message suggesting these. */
async function hoverSuggestions(suggestions: string[], line = 1) {
  const message = `Try these:${suggestions.map((s) => `\n  [apply] ${s}`).join('')}`
  await page.evaluate((m) => testHost.setMessage('simp?', m), message)
  await page.mouse.move(0, 0)
  const underlined = page.locator('.cm-line').nth(line).locator('[class*="lean-info"]').first()
  await underlined.hover()
  await showsCount(applies(), suggestions.length)
  expect(await page.locator('.lean-message').textContent()).toBe(message)
}

test("clicking [apply] in a message makes its own suggestion, wherever the cursor is, as one undo step", async () => {
  await open(FIXING)
  await page.locator('.cm-line').nth(2).click()
  await press('End')
  await hoverSuggestions(['simp only\n    [h]', 'rfl'])
  await applies().nth(1).click()
  await fileIs(FIXING.replace('simp?', 'rfl'))
  await showsCount(page.locator('.lean-messages'), 0)
  // The keyboard is in the text, where the cursor was.
  await type('!')
  await fileIs(FIXING.replace('simp?', 'rfl').replace('ring', 'ring!'))
  await press('Control+z')
  await press('Control+z')
  await fileIs(FIXING)
  await hoverSuggestions(['simp only\n    [h]', 'rfl'])
  await applies().first().click()
  await fileIs(FIXING.replace('simp?', 'simp only [h]'))
})

test('[apply] changes nothing, and says so, if the text changed while Lean answered, or no fix fits', async () => {
  await open(FIXING)
  await page.locator('.cm-line').nth(2).click()
  await press('End')
  await hoverSuggestions(['exact other'])
  await applies().click()
  await vi.waitFor(async () => expect(await fixNote().textContent()).toContain("Couldn't tell"), 3000)
  await setFixing({ isHeld: true })
  await hoverSuggestions(['rfl'])
  await applies().click()
  await type('!')
  await setFixing({})
  await vi.waitFor(async () => expect(await fixNote().textContent()).toContain('changed meanwhile'), 3000)
  await fileIs(FIXING.replace('ring', 'ring!'))
})

test('a box about something whose start is scrolled out of sight sideways is still shown, beside the line numbers', { timeout: 20_000 }, async () => {
  const TEXT = `example (first second : ℝ) (h : first + second + first + second + first = 2) : first = 2 := by\n  simp? [a_long_hypothesis]\n`
  await open(TEXT)
  await page.setViewportSize({ width: 395, height: 700 })
  await page.evaluate(() => testHost.setMessage('simp? [a_long_hypothesis]', 'Try this:\n  [apply] simp only [h]'))
  /** Scrolls until `el` has its start behind the line numbers, and gives a place in what's left of it. */
  const scrollInto = async (el: ReturnType<typeof fixes>) => {
    const gutter = (await page.locator('.cm-gutters').boundingBox())!
    const edge = gutter.x + gutter.width
    const { x } = (await el.boundingBox())!
    await page.locator('.cm-scroller').evaluate((scroller, by) => void (scroller.scrollLeft += by), x - edge + 20)
    await pause(100)
    const { x: left, y, height } = (await el.boundingBox())!
    expect(left).toBeLessThan(edge - 10)
    return { edge, x: edge + 60, y: y + height / 2 }
  }
  const isBeside = async (box: string, edge: number) => {
    await vi.waitFor(async () => expect((await page.locator(box).boundingBox())?.y).toBeGreaterThanOrEqual(0), 3000)
    const { x } = (await page.locator('.cm-tooltip', { has: page.locator(box) }).boundingBox())!
    expect(Math.abs(x - edge)).toBeLessThan(2)
  }

  const underlined = page.locator('.cm-line').nth(1).locator('[class*="lean-info"]').first()
  let at = await scrollInto(underlined)
  await page.mouse.move(at.x, at.y)
  await isBeside('.lean-messages', at.edge)
  // With Lean's hover info in the same box.
  await page.mouse.move(0, 0)
  await showsCount(page.locator('.lean-messages'), 0)
  await page.evaluate(() => testHost.setHover('About it.', 50))
  await page.mouse.move(at.x, at.y)
  await isBeside('.lean-hover', at.edge)
  await isBeside('.lean-messages', at.edge)

  // The Lean source of drawn math.
  await page.mouse.move(0, 0)
  await showsCount(page.locator('.lean-messages'), 0)
  at = await scrollInto(page.locator('.math').first())
  await page.mouse.move(at.x, at.y)
  // Too wide to start beside the numbers, so it's moved to fit.
  await vi.waitFor(async () => {
    const { x, y } = (await page.locator('.lean-source').boundingBox())!
    expect(y).toBeGreaterThanOrEqual(0)
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x).toBeLessThan(at.edge)
  }, 3000)
})

test("the box for a new name is shown when the name's start is scrolled out of sight sideways", async () => {
  await open(`example : True := by\n  exact a_very_long_name_for_a_hypothesis_that_goes_on_and_on_for_longer_than_that\n`)
  await page.setViewportSize({ width: 395, height: 700 })
  await page.locator('.cm-line').nth(1).click()
  await press('End')
  await press('F2')
  await page.locator('.rename-box input').waitFor()
  await vi.waitFor(async () => expect((await page.locator('.rename-box').boundingBox())?.y).toBeGreaterThanOrEqual(0), 3000)
})

test('[apply] finishes the math being typed first, keeping its changes', async () => {
  const TEXT = 'example {x : ℝ} : x = 2 := by simp?\n'
  await open(TEXT)
  await hoverSuggestions(['rfl'], 0)
  await page.mouse.move(0, 0)
  await openMath(0)
  await press('End')
  await type('+1')
  await page.locator('[class*="lean-info"]').first().hover()
  await showsCount(applies(), 1)
  await applies().click()
  await fileIs(TEXT.replace('x = 2', 'x = 2 + 1').replace('simp?', 'rfl'))
})

test('Ctrl+. in a math field finishes the math first, keeping its changes', async () => {
  const TEXT = 'example {x : ℝ} : x = 2 := by simp?\n'
  await open(TEXT)
  await openMath(0)
  await press('End')
  await type('+1')
  await press('Control+.')
  await showsCount(fixes(), 2)
  expect(await page.locator('math-field').count()).toBe(0)
  await fileIs(TEXT.replace('x = 2', 'x = 2 + 1'))
  await press('Enter')
  await fileIs(TEXT.replace('x = 2', 'x = 2 + 1').replace('simp?', 'simp only [h]'))
})

const USES = `example {x₁ x₂ : ℝ} (hx : x₁ ^ 2 / (x₂ + x₁) = x₂ ^ 1) : x₁ = 0 := by
  simp [hx, x₂]
example {x₂ : ℝ} : x₂ = 1 := by
  simp
`
/** The text highlighted, and the letters highlighted in each drawn math. */
const highlighted = () => page.evaluate(() => ({
  text: [...document.querySelectorAll('.name-use')].map((el) => el.textContent),
  math: [...document.querySelectorAll('.math')].map((math) => math.querySelectorAll('.name-use-in-math').length),
}))
const highlightedIs = (text: string[], math: number[]) => vi.waitFor(async () => expect(await highlighted()).toEqual({ text, math }), 3000)

test('the uses of the name at the cursor are highlighted, in the text and by name in the math', async () => {
  await open(USES)
  await page.locator('.cm-line').nth(1).click()
  await press('End')
  await press('ArrowLeft')
  // In the fraction's denominator and on the right, but not `x₁`, nor the other example's.
  await highlightedIs(['x₂', 'x₂'], [2, 0, 0])
  await press('Home')
  await pause(400)
  await highlightedIs(['simp'], [0, 0, 0])
  for (let i = 0; i < 'simp [h'.length; i++) await press('ArrowRight')
  await highlightedIs(['hx', 'hx'], [0, 0, 0])
  // They go at once when the text changes.
  await type('y')
  expect((await highlighted()).text).toEqual([])
})

test('the uses of the name at the cursor in a math field are highlighted, and the field stays open', async () => {
  await open(USES)
  await openMath(1)
  await press('Home')
  await highlightedIs(['x₁'], [2, 0])
  await type('2')
  await press('ArrowRight')
  await highlightedIs(['x₁'], [2, 0])
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('MATH-FIELD')
})

test('integrals, as in a textbook', { timeout: 120_000 }, () =>
  linesAre([
    ['have g : \\int_0^1 x^2 dx = 1 := by simp', 'have g : ∫ x in 0..1, x ^ 2 = 1 := by simp'],
    ['have g : \\int_0^10 2x dx+1 = 1 := by simp', 'have g : (∫ x in 0..10, 2 * x) + 1 = 1 := by simp'],
    ['have g : a = \\int_-\\pi^2\\pi sin x dx := by simp', 'have g : a = ∫ x in -π..2 * π, sin x := by simp'],
    ['have g : \\int_a ^b xdx - 1 = 1 := by simp', 'have g : (∫ x in a..b, x) - 1 = 1 := by simp'],
    // The variable needn't be declared, and doesn't look like a function in a denominator or an exponent.
    ['have g : \\int_1^2 1/u du = 1 := by simp', 'have g : ∫ u in 1..2, 1 / u = 1 := by simp'],
    ['have g : \\int_1^2 a^u /u du = 1 := by simp', 'have g : ∫ u in 1..2, a ^ u / u = 1 := by simp'],
    ['have g : 1 = \\int f x dx/2 := by simp', 'have g : 1 = (∫ x, f x) / 2 := by simp'],
    ['have g : \\int_(x:\\R) f x dx = 1 := by simp', 'have g : ∫ (x : ℝ), f x = 1 := by simp'],
    ['have g : \\int_s dist x a dx = 1 := by simp', 'have g : ∫ x in s, dist x a = 1 := by simp'],
    ['have g : 1 = \\int f x d\\mu(x) + 1 := by simp', 'have g : 1 = ∫ x, f x ∂μ + 1 := by simp'],
    ['have g : \\int^-_s f x d\\mu(x) = 1 := by simp', 'have g : ∫⁻ x in s, f x ∂μ = 1 := by simp'],
    ['have g : \\int_0^1 \\int_0^x a y dy dx = 1 := by simp', 'have g : ∫ x in 0..1, ∫ y in 0..x, a * y = 1 := by simp'],
    ['have g : a = \\int x\\cdot(a+1) dx := by simp', 'have g : a = ∫ x, x * (a + 1) := by simp'],
    // In Lean, `\\int` is ℤ, which it still is as a type.
    ['have g : a = 1 -> \\exists x : \\int, x = 1 := by simp', 'have g : a = 1 → ∃ x : ℤ, x = 1 := by simp'],
    ['have g : a = (n : \\int) := by simp', 'have g : a = (n : ℤ) := by simp'],
    ['have g : a = \\integral_0^1 x dx := by simp', 'have g : a = ∫ x in 0..1, x := by simp'],
  ]))

test('integrals, as in Lean', { timeout: 60_000 }, () =>
  linesAre([
    ['have g : 1 = \\int x in 0..1, x^2 := by simp', 'have g : 1 = ∫ x in 0..1, x ^ 2 := by simp'],
    ['have g : \\integral x in 0..1, x^2 = 1 := by simp', 'have g : ∫ x in 0..1, x ^ 2 = 1 := by simp'],
    ['have g : a = \\int x, f x := by simp', 'have g : a = ∫ x, f x := by simp'],
    ['have g : 1 = \\int x, f x \\partial\\mu := by simp', 'have g : 1 = ∫ x, f x ∂μ := by simp'],
  ]))

test("an integral isn't saved until it has its dx, and then its d is upright", { timeout: 30_000 }, async () => {
  const text = (math: string) => `example : ${math} := by\n  simp\n`
  const uprightIn = () => page.evaluate(() => [...document.querySelector('math-field')!.shadowRoot!.querySelectorAll('.ML__cmr')].map((e) => e.textContent).join(''))
  await open(text('x = 1'))
  await openMath(0)
  await press('Control+a')
  await press('Backspace')
  await type('\\int_0^1 x')
  await vi.waitFor(async () => expect(await page.locator('.unsaved-note').textContent()).toBe('Not saved yet: the integral has no dx yet'))
  await type(' dx')
  await fileIs(text('∫ x in 0..1, x'))
  expect(await uprightIn()).not.toContain('d')
  await type(' ')
  await vi.waitFor(async () => expect(await uprightIn()).toContain('d'))
  await type('= 1')
  await press('Enter')
  await fileIs(text('∫ x in 0..1, x = 1'))
  // Editing what's drawn.
  await openMath(0)
  await press('End')
  await type('0')
  await press('Enter')
  await fileIs(text('∫ x in 0..1, x = 10'))
})

/** Where the prime of the first ∑′ or ∏′ is, from the sign's top right corner, and how strongly it's drawn. */
const primeAt = (inField: boolean) => page.evaluate((isField) => {
  const root = isField ? document.querySelector('math-field')!.shadowRoot! : document
  const prime = [...root.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent === '′')!
  const sign = [...root.querySelectorAll('.ML__op-symbol')][0]!.getBoundingClientRect()
  let opacity = 1
  for (let e: Element | null = prime; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity)
  const { left, top } = prime.getBoundingClientRect()
  return { isRight: left >= sign.right - 3 && left < sign.right + 6, isBelowTop: top > sign.top - sign.height / 2, opacity }
}, inField)

test("the prime of ∑' is pale and in the sign's corner, however wide the range, drawn and in a field", { timeout: 30_000 }, async () => {
  const corner = { isRight: true, isBelowTop: true, opacity: 0.4 }
  for (const sum of ["∑' n, f n", "∏' p : Nat.Primes, f p"]) {
    await open(`example : ${sum} = 1 := by\n  simp\n`)
    expect(await primeAt(false)).toEqual(corner)
    await openMath(0)
    expect(await primeAt(true)).toEqual(corner)
    // Once it's been edited, MathLive writes the prime after the range.
    await press('End')
    await type('1')
    expect(await primeAt(true)).toEqual(corner)
    await page.context().close()
  }
  await open("-- `∑' n, 1 / n`\nexample : x = 1 := by\n  simp\n")
  expect(await primeAt(false)).toEqual(corner)
})

test("∑' is typed as \\sum', the arrow keys go past its prime, and Backspace deletes only that", { timeout: 30_000 }, async () => {
  const text = (math: string) => `example : ${math} := by\n  simp\n`
  await open(text('x = 1'))
  await openMath(0)
  await press('Control+a')
  await press('Backspace')
  await type("\\sum'_n a n = 1")
  await fileIs(text("∑' n, a n = 1"))
  expect(await primeAt(true)).toEqual({ isRight: true, isBelowTop: true, opacity: 0.4 })
  await press('Home')
  // Into the range, past the `n`, and out of it.
  for (let i = 0; i < 3; i++) await press('ArrowRight')
  await press('Backspace')
  await fileIs(text('∑ n, a n = 1'))
  await type("'")
  await fileIs(text("∑' n, a n = 1"))
  await press('ArrowLeft')
  await press('Backspace')
  await type('k')
  await fileIs(text("∑' k, a n = 1"))
})

test("an infinite sum in the infoview's goals is drawn, with its prime in the corner", async () => {
  page = await (await browser.newContext()).newPage()
  await page.goto(new URL('infoview.html', url).href)
  await page.waitForFunction(() => 'goals' in window)
  await page.evaluate(() => {
    document.querySelector('#react_root')!.innerHTML = goalHtml([['s', 'ℂ']], "∑' (n : ℕ), 1 / n = s")
    goals.set(true)
  })
  await vi.waitFor(async () => expect(await page.locator('.mn-drawn').count()).toBe(1))
  expect(await primeAt(false)).toMatchObject({ isRight: true, opacity: 0.4 })
})

test('•, ↑ and ⇑ are pale, and one item each to the arrow keys and Backspace', { timeout: 30_000 }, async () => {
  const text = (math: string) => `example {a b n x y : ℝ} : ${math} := by\n  simp\n`
  const math = 'a • x + ↑n = ⇑f y'
  await open(text(math))
  const paleIn = (selector: string) =>
    page.evaluate((selector) => {
      const element = document.querySelector(selector)!
      return [...(element.shadowRoot ?? element).querySelectorAll('span')].filter((span) => span.style.opacity === '0.45').map((span) => span.textContent)
    }, selector)
  expect(await paleIn('.math')).toEqual(['•', '↑', '⇑'])
  await openMath(0)
  expect(await paleIn('math-field')).toEqual(['•', '↑', '⇑'])
  // MathLive's grey box behind text.
  expect(await page.evaluate(() => [...document.querySelector('math-field')!.shadowRoot!.querySelectorAll('.ML__text')].map((el) => getComputedStyle(el).backgroundColor))).toEqual(['rgba(0, 0, 0, 0)'])
  await press('Home')
  for (let i = 0; i < 2; i++) await press('ArrowRight')
  await type('b')
  await press('Enter')
  // As in Lean, where the • comes first.
  await fileIs(text('a • b * x + ↑n = ⇑f y'))
  await page.evaluate((text) => testHost.open(text), text(math))
  await openMath(0)
  await press('Home')
  for (let i = 0; i < 5; i++) await press('ArrowRight')
  await press('Backspace')
  await press('Enter')
  await fileIs(text('a • x + n = ⇑f y'))
})

test('images, floors and angles that are already there can be edited', { timeout: 30_000 }, async () => {
  const text = (math: string) => `example : ${math} := by\n  simp\n`
  for (const [math, edited] of [
    ["f '' s = t", "f '' s = t + 1"],
    ["f ⁻¹' (s ∪ t) = f '' g '' s", "f ⁻¹' (s ∪ t) = f '' g '' s + 1"],
    ['⌊x / 2⌋₊ = ⌈y⌉', '⌊x / 2⌋₊ = ⌈y⌉ + 1'],
    ['∠ a (f b) c = 2', '∠ a (f b) c = 2 + 1'],
  ] as const) {
    await page?.context().close()
    await open(text(math))
    await openMath(0)
    await press('End')
    await type('+1')
    await press('Enter')
    await fileIs(text(edited))
  }
})

/** Rests the mouse on the symbol of `math` with this text, or on a fraction's line, and gives the part of the Lean that's highlighted. */
async function aboutSymbol(symbol: string, math = 0): Promise<string> {
  const { x, y } = await page.locator('.math').nth(math).evaluate((el, symbol) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let box = symbol === 'line' ? el.querySelector('.ML__frac-line')!.getBoundingClientRect() : undefined
    while (!box && walker.nextNode()) {
      if (walker.currentNode.textContent!.trim() !== symbol) continue
      const range = document.createRange()
      range.selectNodeContents(walker.currentNode)
      box = range.getBoundingClientRect()
    }
    return { x: (box!.left + box!.right) / 2, y: (box!.top + box!.bottom) / 2 }
  }, symbol)
  const before = await page.locator('.lean-about').allTextContents()
  await page.mouse.move(x, y)
  await vi.waitFor(async () => {
    const after = await page.locator('.lean-about').allTextContents()
    expect(after).not.toEqual([])
    expect(after).not.toEqual(before)
  }, 3000)
  return (await page.locator('.lean-about').allTextContents()).join('')
}

test("resting the mouse on a symbol in math shows Lean's info for it, below the math's Lean", { timeout: 30_000 }, async () => {
  const LEAN = '(a + b) / 2 = x ^ 3 * ∑ i ∈ s, |c| ∧ d ≡ m [ZMOD n]'
  await open(`example : ${LEAN} := by\n  simp\n`)
  await page.evaluate(() => testHost.setHover('About it.', 5))
  // The stand-in gives the symbol or name at the position it's asked about. All in one box, as the mouse stays on the math.
  for (const [drawn, asked] of [
    ['line', '/'], ['a', 'a'], ['+', '+'], ['2', '2'], ['=', '='], ['x', 'x'], ['3', '3'], ['∑', '∑'], ['i', 'i'], ['∈', '∈'], ['c', 'c'], ['∧', '∧'], ['≡', '≡'], ['n', 'n'],
  ] as const) {
    expect([drawn, await aboutSymbol(drawn)]).toEqual([drawn, asked])
  }
  expect(await page.locator('.lean-source').textContent()).toBe(LEAN)
  expect(await page.locator('.lean-hover').textContent()).toContain('About it.')
  const [math, source, info] = await Promise.all(['.math', '.lean-source', '.lean-hover'].map(async (box) => (await page.locator(box).first().boundingBox())!))
  expect(source!.y).toBeGreaterThanOrEqual(math!.y + math!.height)
  expect(info!.y).toBeGreaterThanOrEqual(source!.y + source!.height)
  await page.mouse.move(0, 0)
  await showsCount(page.locator('.lean-source'), 0)
})

test("math's Lean doesn't wait long for Lean's info, or move when it comes", async () => {
  await open('example : x + y = 2 := by\n  simp\n')
  await page.evaluate(() => testHost.setHover('About it.', 1000))
  // CodeMirror begins a hover again if the page changes just then, as it does soon after opening.
  await pause(400)
  await page.locator('.math').first().hover()
  await page.locator('.lean-source').waitFor()
  expect(await page.locator('.lean-hover').count()).toBe(0)
  const before = (await page.locator('.lean-source').boundingBox())!
  await page.locator('.lean-hover').waitFor()
  const after = (await page.locator('.lean-source').boundingBox())!
  expect([after.x, after.y]).toEqual([before.x, before.y])
  // The late answer is used, not asked for again.
  expect(await page.evaluate(() => testHost.hovers())).toBe(1)
})

test('a slow key is noted, once the page has started, without what was typed', { timeout: 20_000 }, async () => {
  await open('example : x + y = 2 := by\n  simp\n')
  const typeSlowly = async () => {
    await page.evaluate(() => {
      const wait = () => {
        const end = performance.now() + 90
        while (performance.now() < end);
      }
      window.addEventListener('keydown', wait, { once: true, capture: true })
    })
    await press('q')
  }
  await goToEnd()
  // The first five seconds don't count.
  await typeSlowly()
  await page.waitForFunction(() => performance.now() > 5500)
  expect(await page.evaluate(() => testHost.slow())).toEqual([])
  await typeSlowly()
  const slow = await vi.waitFor(async () => {
    const [first] = await page.evaluate(() => testHost.slow())
    expect(first).toBeDefined()
    return first!
  }, 5000)
  expect(slow).toMatch(/^[\d:]+ .*Slow: .*keydown shown after \d+ ms.*; a frame took \d+ ms: scripts \d+ ms/)
  expect(slow).not.toMatch(/\bq\b/)
})

const LONG_INFO = `${'About it, at some length, so that it is wide. '.repeat(4)}\n\n`.repeat(20)
/** Where the Lean is before late info comes, and where it, the info and the whole box are after. */
async function lateInfo(math: number) {
  await page.evaluate((info) => testHost.setHover(info, 600), LONG_INFO)
  await page.locator('.math').nth(math).hover()
  await page.locator('.lean-source').waitFor()
  await pause(100)
  expect(await page.locator('.lean-hover').count()).toBe(0)
  const place = async (box: string) => (await page.locator(box).boundingBox())!
  const before = await place('.lean-source')
  await page.locator('.lean-hover').waitFor()
  await pause(100)
  return { math: (await page.locator('.math').nth(math).boundingBox())!, before, after: await place('.lean-source'), info: await place('.lean-hover'), box: await place('.cm-tooltip-hover') }
}

test("above math, its Lean is next to it, and doesn't move when the info comes above that", async () => {
  await open(`${'\n'.repeat(12)}example : x + y = 2 := by\n  simp\n`)
  await page.setViewportSize({ width: 800, height: 420 })
  await page.evaluate(() => testHost.setMessage('x + y = 2', 'A message.'))
  const { math, before, after, info, box } = await lateInfo(0)
  expect([after.x, after.y]).toEqual([before.x, before.y])
  expect(after.y + after.height).toBeLessThanOrEqual(math.y + 1)
  expect(info.y + info.height).toBeLessThanOrEqual(after.y)
  expect(box.y).toBeGreaterThanOrEqual(0)
  // A message is nearer still, as it is below.
  expect((await page.locator('.lean-messages').boundingBox())!.y).toBeGreaterThanOrEqual(after.y + after.height)
})

test('long info that comes late is fitted below the math, rather than moving the box above it', async () => {
  // There's room below for some of it, and more room above.
  await open(`${'\n'.repeat(13)}example : x + y = 2 := by\n  simp\n`)
  await page.setViewportSize({ width: 800, height: 700 })
  const { y } = (await page.locator('.math').first().boundingBox())!
  await page.setViewportSize({ width: 800, height: Math.round(y) + 290 })
  expect(y).toBeGreaterThan(290)
  const { math, before, after, info, box } = await lateInfo(0)
  expect([after.x, after.y]).toEqual([before.x, before.y])
  expect(after.y).toBeGreaterThanOrEqual(math.y + math.height)
  expect(info.y).toBeGreaterThanOrEqual(after.y + after.height)
  expect(info.height).toBeGreaterThan(100)
  expect(box.y + box.height).toBeLessThanOrEqual(y + 290)
})

test("info that comes late for math near the window's right edge doesn't move the box sideways", async () => {
  await open('theorem a_name_that_is_rather_long_to_push_the_math_to_the_right : x + y = 2 := by\n  simp\n')
  await page.setViewportSize({ width: 800, height: 700 })
  expect((await page.locator('.math').first().boundingBox())!.x).toBeGreaterThan(500)
  const { before, after, info, box } = await lateInfo(0)
  expect([after.x, after.y]).toEqual([before.x, before.y])
  expect(info.width).toBeGreaterThan(300)
  expect(box.x + box.width).toBeLessThanOrEqual(800)
})

test("the box for math goes above it if there's no room below, and math in a comment has only its Lean", async () => {
  await open(`-- About \`x + y\`.\n${'\n'.repeat(9)}example : x + y = 2 := by\n  simp\n`)
  await page.setViewportSize({ width: 800, height: 330 })
  await page.evaluate(() => testHost.setHover('About it.\n\n'.repeat(5), 5))
  await page.locator('.math').first().hover()
  await page.locator('.lean-source').waitFor()
  await pause(400)
  expect(await page.locator('.lean-hover').count()).toBe(0)
  await page.mouse.move(0, 0)
  await showsCount(page.locator('.lean-source'), 0)
  await aboutSymbol('+', 1)
  const math = (await page.locator('.math').nth(1).boundingBox())!
  const box = (await page.locator('.cm-tooltip-hover').first().boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(math.y + 1)
})

test("a message about math shares its box, below the math, and one about text is above", async () => {
  await open('\n\n\n\nexample : x / 2 = 2 := by\n  simp\n')
  await page.evaluate(() => {
    testHost.setHover('About it.', 5)
    testHost.setMessage('x / 2 = 2', 'A message.')
  })
  await aboutSymbol('line')
  const math = (await page.locator('.math').first().boundingBox())!
  const [message, source] = await Promise.all(['.lean-messages', '.lean-source'].map(async (box) => (await page.locator(box).boundingBox())!))
  expect(message!.y).toBeGreaterThanOrEqual(math.y + math.height)
  expect(source!.y).toBeGreaterThan(message!.y)
  await page.mouse.move(0, 0)
  await showsCount(page.locator('.lean-source'), 0)
  await page.evaluate(() => testHost.setMessage('simp', 'A message.'))
  const text = page.locator('[class*="lean-info"]').first()
  await text.hover()
  await page.locator('.lean-messages').waitFor()
  expect((await page.locator('.lean-messages').boundingBox())!.y).toBeLessThan((await text.boundingBox())!.y)
})

test('the symbols of any math can be matched to its Lean', { timeout: 60_000 }, async () => {
  // By its LaTeX, as drawing it takes the time, and much of it is the same.
  const cases = new Map<string, { lean: string; latex: string; marked: string }>()
  const random = randomFrom(7)
  for (const e of [...pairs(), ...Array.from({ length: 1000 }, () => randomExpr(random, 4, 0.15))]) {
    const lean = toLean(e)
    let read
    try {
      read = parseExpr(lean)
    } catch {
      continue
    }
    const latex = toLatex(read)
    cases.set(latex, { lean, latex, marked: toLatexLines(read, lean, true)![0]! })
  }
  expect(cases.size).toBeGreaterThan(2000)
  // Real files too, which have math on several lines.
  for (const folder of ['fixtures', 'samples']) {
    const path = resolve(import.meta.dirname, folder)
    for (const name of readdirSync(path).filter((name) => name.endsWith('.lean'))) {
      const text = readFileSync(resolve(path, name), 'utf8').replaceAll('\r\n', '\n')
      const marked = findPieces(text, false, true)
      for (const [i, piece] of findPieces(text, false).entries()) cases.set(piece.latex, { lean: text.slice(piece.from, piece.to), latex: piece.latex, marked: marked[i]!.latex })
    }
  }
  await open('')
  const all = [...cases.values()]
  const found = await page.evaluate((all) => all.map(({ latex, marked }) => testHost.offsets(latex, marked)), all)
  const wrong = all.filter((_, i) => found[i] === null || found[i]!.some((at) => at === null || at < 0))
  expect(wrong.map(({ lean }) => lean).slice(0, 20)).toEqual([])
})
