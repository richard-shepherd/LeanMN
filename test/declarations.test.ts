/** What's found in a file is kept for each declaration, so it has to be the same after any edits as when it's found from scratch. */
import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, expect, test } from 'vitest'
import { findCommentMath } from '../src/core/commentMath.ts'
import { declarationsOf, forgetDeclarations } from '../src/core/declarations.ts'
import { highlight } from '../src/core/highlight.ts'
import { mathNames } from '../src/core/mathNames.ts'
import { findMathPlaces, findMathRanges } from '../src/core/scanner.ts'
import { namesFor } from '../src/core/scope.ts'
import { tacticText } from '../src/core/tacticText.ts'
import { findPieces } from '../src/editor/pieces.ts'
import { findSlot } from '../src/editor/slot.ts'
import { randomFrom } from './randomMath.ts'

afterEach(forgetDeclarations)

const texts = ['fixtures', 'samples'].flatMap((folder) => {
  const dir = new URL(`./${folder}/`, import.meta.url)
  return readdirSync(dir).filter((f) => f.endsWith('.lean')).map((f) => readFileSync(new URL(encodeURIComponent(f), dir), 'utf8').replace(/\r\n/g, '\n'))
})
const split = (text: string) => declarationsOf(text).map((d) => d.declaration.text)

/** All that the editor asks at an edit, with the cursor at `pos`. */
const found = (text: string, pos: number) => ({
  declarations: declarationsOf(text),
  pieces: findPieces(text),
  places: findMathPlaces(text, 'all'),
  colours: highlight(text),
  names: mathNames(text),
  tactics: tacticText(text),
  slot: findSlot(text, pos, 'x'),
  scope: [...namesFor(text, pos, pos)],
})

test('a declaration goes up to the next, with the comments and `variable` lines before that', () => {
  const parts = ['import Mathlib\n\n', 'example : a = b := by\n  simp\n\n-- example\n/-\nexample\n-/\nvariable (x : ℝ)\n', 'theorem t : x = 1 := by\n  exact example\n', 'def f := 1']
  expect(split(parts.join(''))).toEqual(parts)
  expect(split('')).toEqual([''])
  expect(split('example')).toEqual(['example'])
})

test("the declarations that an edit isn't in are kept", () => {
  const text = 'example : a = 1 := by\n  simp\nexample : b = 2 := by\n  simp\nexample : c = 3 := by\n  simp\n'
  const before = declarationsOf(text)
  const after = declarationsOf(text.replace('b = 2', 'b = 22'))
  expect(after.map(({ declaration }, i) => declaration === before[i]!.declaration)).toEqual([true, false, true])
  expect(after[2]!.start).toBe(before[2]!.start + 1)
})

test('an edit can change what comes after it', () => {
  const text = 'example : a = 1 := by\n  simp\n\nexample : b = 2 := by\n  simp\n\nexample : c = 3 := by\n  simp\n'
  const count = (t: string) => findPieces(t).length
  expect(count(text)).toBe(3)
  const at = text.indexOf('example : b')
  // A comment, until it's closed.
  expect(count(`${text.slice(0, at)}/-${text.slice(at)}`)).toBe(1)
  expect(count(`${text.slice(0, at)}/-${text.slice(at).replace('simp', 'simp -/')}`)).toBe(2)
  // A longer word doesn't start a declaration.
  expect(split(text.replace('example : b', 'examples : b'))).toHaveLength(2)
  expect(split(text)).toHaveLength(3)
})

test('names from `variable` and `def` reach the declarations after them', () => {
  const text = 'variable (x : ℕ)\n\nexample : a = 1 := by\n  simp\n\nexample : b = 2 := by\n  exact x\n'
  const isVariable = (t: string) => highlight(t).some(({ kind, start }) => kind === 'variable' && start === t.lastIndexOf('x\n'))
  expect(isVariable(text)).toBe(true)
  expect(isVariable(text.replace('(x', '(y'))).toBe(false)
  expect(isVariable(text)).toBe(true)
})

test("a bracket that isn't closed doesn't reach the next declaration", () => {
  const next = 'example (h : c = 3) : b = 2 := by\n  simp\n'
  const drawn = (text: string) => findPieces(text).map(({ from, to }) => text.slice(from, to))
  expect(drawn(`example : a = 1 := by\n  nlinarith [h1, (\n\n${next}`)).toEqual(['a = 1', 'c = 3', 'b = 2'])
})

test('positions in the math are positions in the file', () => {
  for (const text of texts) {
    for (const { start, end, expr } of findMathRanges(text)) {
      if (expr) expect([expr.start, expr.end]).toEqual([start, end])
    }
    for (const { start, end } of findCommentMath(text)) expect(text.slice(start, end)).toMatch(/^`[^`]+`$/)
  }
})

/** What's typed or pasted. The first ones change how what follows is read. */
const INSERTS = ['/-', '-/', '--', '"', '\n', 'example', '\nexample ', 'variable (x y : ℕ)\n', '\ndef f (n : ℕ) : ℕ := n\n', '(', ')', '⟨', "'", '`', ' ', 'x', 's', '.', ':=', 'calc\n  a = b := by rfl\n', '`x + 1`', 'h : x = 2', '_ = 3', 'r#"']

test('after random edits, everything is as if found from scratch', { timeout: 60_000 }, () => {
  const random = randomFrom(62)
  const below = (n: number) => Math.floor(random() * n)
  for (let round = 0; round < 60; round++) {
    // A part of a file, from anywhere in it.
    const whole = texts[below(texts.length)]!
    const from = below(whole.length)
    let text = whole.slice(from, from + 1500)
    const undo: string[] = []
    forgetDeclarations()
    for (let edit = 0; edit < 40; edit++) {
      undo.push(text)
      // Often at the start of a declaration, or just around it.
      const starts = declarationsOf(text)
      const at = Math.min(text.length, Math.max(0, random() < 0.4 ? starts[below(starts.length)]!.start + below(12) - 3 : below(text.length + 1)))
      const removed = random() < 0.3 ? below(random() < 0.2 ? 200 : 4) : 0
      if (random() < 0.15) text = undo[below(undo.length)]!
      else text = text.slice(0, at) + (random() < 0.8 ? INSERTS[below(INSERTS.length)]! : '') + text.slice(at + removed)
      const pos = Math.min(at, text.length)
      const kept = found(text, pos)
      forgetDeclarations()
      const fresh = found(text, pos)
      expect(kept, `round ${round}, edit ${edit}`).toEqual(fresh)
      // The next edit is on what was kept from the text before, not from this one.
      forgetDeclarations()
      found(undo.at(-1)!, 0)
      found(text, pos)
    }
  }
})
