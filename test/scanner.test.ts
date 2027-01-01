import { expect, test } from 'vitest'
import { findMathRanges } from '../src/core/scanner.ts'

/** Each range as `kind: source`, marked with `!` if it couldn't be parsed. */
const scan = (text: string) =>
  findMathRanges(text).map((r) => `${r.expr ? '' : '!'}${r.kind}: ${text.slice(r.start, r.end)}`)

test('hypotheses and goal; names and variable types are left out', () => {
  expect(scan('example {a b : ℝ} (hx: a>0) [Field K] (_h1 : 0 < b) : a * b > 0 := by simp [hx]')).toEqual([
    'hypothesis: a>0',
    'hypothesis: 0 < b',
    'goal: a * b > 0',
  ])
})

test('named theorem with a colon on its own line', () => {
  expect(scan('theorem foo.bar {n : ℕ}\n    :\n    n = n :=\n  rfl')).toEqual(['goal: n = n'])
})

test('have: typed, untyped, anonymous, and followed by calc', () => {
  expect(scan('have h : a = b := c')).toEqual(['have: a = b'])
  expect(scan('have : a = b := c')).toEqual(['have: a = b'])
  expect(scan('have h :=\n  by calc\n    a = b := c\n    _ = d := e')).toEqual(['calc: a = b', 'calc: _ = d'])
  expect(scan('have h : a ≤ 2 := calc\n  a = 1 := c\n  _ ≤ 2 := e')).toEqual(['have: a ≤ 2', 'calc: a = 1', 'calc: _ ≤ 2'])
})

test('have without := does not run on into the next tactic', () => {
  expect(scan('  have h : a = b\n  linarith\n  have g : c = d := e')).toEqual(['have: a = b', 'have: c = d'])
})

test('obtain, with its patterns', () => {
  expect(scan('  · obtain hle | hge : n ≤ 1 ∨ 2 ≤ n := le_or_gt n 1')).toEqual(['have: n ≤ 1 ∨ 2 ≤ n'])
  expect(scan('  obtain ⟨x, hx⟩ : ∃ x, x ^ 2 = 4 := h')).toEqual(['have: ∃ x, x ^ 2 = 4'])
  expect(scan('  obtain (h : a = b) | h := g')).toEqual(['hypothesis: a = b'])
  expect(scan('  obtain h | h : a < b ∨ b ≤ a\n  · simp')).toEqual(['have: a < b ∨ b ≤ a'])
  expect(scan('  obtain ⟨x, hx⟩ := h\n  have g : c = d := e')).toEqual(['have: c = d'])
})

test('statements after a name, or without one', () => {
  expect(scan('  by_cases h : a = b\n  · simp')).toEqual(['have: a = b'])
  expect(scan('  by_cases a = b <;> simp')).toEqual(['condition: a = b'])
  expect(scan('  by_cases! h : ∃ x : ℝ, x < 1\n  simp')).toEqual(['have: ∃ x : ℝ, x < 1'])
  expect(scan('  exact by_cases (fun h : a = b => c) d')).toEqual([])
  expect(scan('  suffices h : a < b by\n    simp')).toEqual(['have: a < b'])
  expect(scan('  suffices ∃ x : ℝ, x < 1 from g this')).toEqual(['condition: ∃ x : ℝ, x < 1'])
  expect(scan('  suffices -1 < t ∨ t < 1 by exhaust')).toEqual(['condition: -1 < t ∨ t < 1'])
  expect(scan('  wlog h : m < n generalizing m n with H')).toEqual(['have: m < n'])
  expect(scan('  replace h : a = b := g\n  haveI : a ≤ b := g')).toEqual(['have: a = b', 'have: a ≤ b'])
  expect(scan('  let x : ℝ := 2\n  let h : a = b := g\n  let y ← z')).toEqual(['let: a = b'])
})

test('intro and rintro', () => {
  expect(scan('  rintro x (h : a = b) ⟨y, hy : y < 1⟩\n  simp')).toEqual(['hypothesis: a = b', 'hypothesis: y < 1'])
  expect(scan('  intro x (h : x ∈ s)\n  exact (g : a = b)')).toEqual(['hypothesis: x ∈ s'])
  expect(scan('  exact f (by intro x) (g : a = b)')).toEqual([])
  expect(scan('  exact ⟨by intro x, (g : a = b)⟩').filter((r) => !r.startsWith('!'))).toEqual([])
})

test('variable', () => {
  expect(scan('variable {a b : ℝ}\n  (h : a < b)\n\ntheorem t : a = b := g')).toEqual(['hypothesis: a < b', 'goal: a = b'])
  expect(scan('variable (h : a < b) in\ntheorem t (g : a = b) : c = d := e')).toEqual(['hypothesis: a < b', 'hypothesis: a = b', 'goal: c = d'])
})

test('conditions', () => {
  expect(scan('  if n * d < 0 then\n    1\n  else if h : 0 < d then 2 else 3')).toEqual(['condition: n * d < 0', 'have: 0 < d'])
  expect(scan('  exact foo (if a ∈ s ∧\n    b ∈ t then 1 else 2)')).toEqual(['condition: a ∈ s ∧\n    b ∈ t'])
  expect(scan('  if let some x := y then 1 else 2\n  if b then 1 else 2')).toEqual([])
  expect(scan('  if a < b\n  have h : c = d := e')).toEqual(['condition: a < b', 'have: c = d'])
})

test('the body of a definition, if it is a statement', () => {
  expect(scan('def T (x : ℝ) : Prop := ∀ n : ℕ, (1 + x / n) ^ n < 3\n\n#check T')).toEqual(['!goal: Prop', 'condition: ∀ n : ℕ, (1 + x / n) ^ n < 3'])
  expect(scan('private def T (x : ℝ) :=\n  x < 3\nexample : a = b := c')).toEqual(['condition: x < 3', 'goal: a = b'])
  expect(scan('def f (x : ℝ) : ℝ := x ^ 2\ndef g : ℕ → ℕ := fun x => x + 1\nabbrev T := ℕ → ℕ')).toEqual([])
  expect(scan('def f (n : ℕ) : ℕ :=\n  if n = 0 then 1 else 2')).toEqual(['condition: n = 0'])
})

test('math is only found once while a bracket is not closed', () => {
  expect(scan('example : a = b := by\n  rintro (x\n  have h : c = d := e').filter((r) => r.endsWith('c = d'))).toHaveLength(1)
})

test('show and change', () => {
  expect(scan('  · change a ^ 2 ≤ 0  -- b = c\n    simp')).toEqual(['show: a ^ 2 ≤ 0'])
  expect(scan('  change a = b at h\n  show c =\n    d\n  simp')).toEqual(['show: a = b', 'show: c =\n    d'])
  expect(scan('by change a = b; simp')).toEqual(['show: a = b'])
  expect(scan('exact (show a = b by simp)')).toEqual(['show: a = b'])
  expect(scan('exact show a = b from h')).toEqual(['show: a = b'])
  expect(scan('  change Even n\n  change\n  simp')).toEqual([])
  expect(scan('example (h : 2 * change - a = b) : c = d := e')).toEqual(['hypothesis: 2 * change - a = b', 'goal: c = d'])
})

test('each thing given to use, if it has some notation', () => {
  expect(scan('  use x+1\n  linarith')).toEqual(['argument: x+1'])
  expect(scan('  · use a * b, -3, (y - 2) / 3 <;> simp')).toEqual(['argument: a * b', 'argument: -3', 'argument: (y - 2) / 3'])
  expect(scan('by use! x ^ 2; simp')).toEqual(['argument: x ^ 2'])
  expect(scan('  constructor <;> (use x + 1)')).toEqual(['argument: x + 1'])
  expect(scan('  use (0, 1), {0}, f (a, b) + 1')).toEqual(['argument: (0, 1)', 'argument: {0}', 'argument: f (a, b) + 1'])
  expect(scan('  use a +\n    b, c * d\n  simp')).toEqual(['argument: a +\n    b', 'argument: c * d'])
  // Names, numbers, functions and proofs.
  expect(scan('  use 7, x, (x : ℝ), f x, max a (b + 1), hx, (hx), h.le, _, ⟨x, hx⟩, fun n ↦ n + 1, by simp, (by simp)\n  simp')
    .filter((r) => !r.startsWith('!'))).toEqual([])
  expect(scan('  use\n  simp')).toEqual([])
  expect(scan('  exact foo.use a + b')).toEqual([])
})

const drawn = (text: string) => scan(text).filter((r) => !r.startsWith('!'))

test('each thing in ⟨…⟩, if it has some notation', () => {
  expect(drawn('  exact ⟨p + (q - p) / 2, hp, hq⟩')).toEqual(['item: p + (q - p) / 2'])
  expect(drawn('  refine ⟨-x, ⟨a * b, ?_⟩, by simp⟩\n  simp')).toEqual(['item: -x', 'item: a * b'])
  expect(drawn('  have g : P := foo h ⟨x ^ 2,\n    a + b⟩')).toEqual(['item: x ^ 2', 'item: a + b'])
  expect(drawn('  obtain ⟨x, hx⟩ := foo ⟨a + b, h⟩')).toEqual(['item: a + b'])
  expect(drawn('  rcases foo ⟨a + b, h⟩ with ⟨x, hx⟩')).toEqual(['item: a + b'])
  expect(drawn('  intro x\n  exact ⟨a + b, h⟩')).toEqual(['item: a + b'])
  expect(drawn('  exact fun ⟨x, hx⟩ ↦ ⟨x + 1, hx⟩')).toEqual(['item: x + 1'])
  // A sum's own comma.
  expect(drawn('  exact ⟨∑ i ∈ s, f i + 1, h⟩')).toEqual(['item: ∑ i ∈ s, f i + 1'])
  expect(drawn('  exact ⟨x, f x, hx, h.1, _, fun n ↦ n + 1⟩')).toEqual([])
})

test('⟨…⟩ in something drawn, or in a statement that stays as text, is not found by itself', () => {
  expect(scan('  use f ⟨n + 1, h⟩ + 2')).toEqual(['argument: f ⟨n + 1, h⟩ + 2'])
  expect(scan('  have g : f ⟨n + 1, h⟩ = 2 := foo')).toEqual(['have: f ⟨n + 1, h⟩ = 2'])
  expect(scan('  have g : ↥(f ⟨n + 1, h⟩) = 2 := foo')).toEqual(['!have: ↥(f ⟨n + 1, h⟩) = 2'])
  expect(scan('example (x : Foo ⟨n + 1, h⟩) : a = b := c')).toEqual(['goal: a = b'])
})

test('patterns have names, not values', () => {
  const items = (text: string) => findMathRanges(text, 'all').filter((r) => r.kind === 'item').map((r) => text.slice(r.start, r.end))
  for (const pattern of ['obtain ⟨x, ⟨y, hy⟩⟩ := h', 'rintro x ⟨-, h⟩ (⟨y, hy⟩ | ⟨z, hz⟩)', 'rintro x\n    ⟨y, hy⟩', 'rcases h with ⟨x, hx⟩ | ⟨y, hy⟩', 'have ⟨x, hx⟩ := h', 'let ⟨x, y⟩ := p',
    'exact fun x ⟨y, hy⟩ ↦ hy', 'match p with\n  | ⟨x, y⟩ => x'])
    expect(items(`  ${pattern}`), pattern).toEqual([])
  expect(items('  intro x\n  exact ⟨y, hy⟩')).toEqual(['y', 'hy'])
})

test('what set and let give a name to', () => {
  expect(scan('  set m : ℝ := p + (q - p) / 2 with hm\n  simp')).toEqual(['value: p + (q - p) / 2'])
  expect(scan('  set m := a * b with ← hm at h')).toEqual(['value: a * b'])
  expect(scan('  let m := a +\n    b\n  simp')).toEqual(['value: a +\n    b'])
  expect(scan('by let m := a - b; exact h')).toEqual(['value: a - b'])
  expect(scan('  let f (x : ℝ) := x ^ 2\n  f 1')).toEqual(['value: x ^ 2'])
  expect(scan('  if let some x := f (a + b) then 1 else 2')).toEqual([])
  expect(drawn('  let m := 7\n  let f := fun x ↦ x + 1\n  let g := f x\n  let y ← a + b\n  let z : ℝ')).toEqual([])
  expect(scan('example (h : set = 1) : a = b := by\n  simp [set] at h')).toEqual(['hypothesis: set = 1', 'goal: a = b'])
})

test('calc starting with a bare term', () => {
  expect(scan('calc a + 1\n  _ = b := c')).toEqual(['calc: a + 1', 'calc: _ = b'])
  expect(scan('calc a ∈ f b\n  _ ↔ a ∈ c := d')).toEqual(['calc: a ∈ f b', 'calc: _ ↔ a ∈ c'])
})

test('multi-line steps and comments between steps', () => {
  expect(scan('calc\n  a =\n    (\n      b\n    )\n    := by ring -- = x\n  --\n  -- note := 1\n  _ = c := d')).toEqual([
    'calc: a =\n    (\n      b\n    )',
    'calc: _ = c',
  ])
})

test('comments and strings are not scanned', () => {
  expect(scan('/-- example : a = b := /- nested -/ calc c = d := -/\n-- have h : a = b := c\n#eval "have h : a = b := c"')).toEqual([])
})

test('unsupported math is reported but not parsed', () => {
  expect(scan('example (h : ↥n < 1) : a = 1 ∧ b = 2 := by simp')).toEqual(['!hypothesis: ↥n < 1', 'goal: a = 1 ∧ b = 2'])
})

test('logic and quantifiers are drawn, but types with → are not', () => {
  expect(scan('lemma le_total : ∀ a b : α, a ≤ b ∨ b ≤ a := x')).toEqual(['goal: ∀ a b : α, a ≤ b ∨ b ≤ a'])
  expect(scan('lemma lt_of_not_ge (h : ¬b ≤ a) : a < b := x')).toEqual(['hypothesis: ¬b ≤ a', 'goal: a < b'])
  expect(scan('example (f : ℕ → ℕ) (h : a < b → f a < f b) : p ↔ q := x')).toEqual(['hypothesis: a < b → f a < f b', 'goal: p ↔ q'])
})

test('CRLF gives the same ranges as LF', () => {
  const text = 'example\n    (h : a = b)\n    : a = c :=\n  calc\n    a = b := h\n    _ = c := d'
  const crlf = text.replaceAll('\n', '\r\n')
  expect(scan(crlf)).toEqual(scan(text))
})

test('unfinished input does not crash', () => {
  for (const text of ['example (', 'example (h :', 'have', 'have h :', 'obtain', 'obtain ⟨h :', 'by_cases', 'by_cases!', 'suffices', 'suffices h :', 'if', 'if h :', 'rintro (', 'variable', 'variable (h :', 'let', 'def', 'def p :=', 'def p : Prop :=', 'show', 'change', 'use', 'use x,', 'use (', 'show (', 'calc', 'calc (', '/- a', '"a', 'example : a = )'])
    expect(() => scan(text)).not.toThrow()
})
