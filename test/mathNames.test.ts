import { expect, test } from 'vitest'
import { mathNames } from '../src/core/mathNames.ts'

/** What's found in `text`, with italics between underscores. */
const found = (text: string) =>
  mathNames(text)
    .map(({ style, start, end }) => (style === 'italic' ? `_${text.slice(start, end)}_` : text.slice(start, end)))
    .join(' ')

/** What's found in a proof, after its statement. */
const inProof = (proof: string) => found(`example {x ab : ℝ} {f : ℝ → ℝ} (h1 : x = 1) (hp : p → q) (h : Even n) : foo := by\n  ${proof}`).replace('_x_ ab _f_ _x_', '').trim()

test('variables and numbers that are arguments', () => {
  expect(found('example {x y : ℝ} : foo := by\n  exact eq_or_ne x 1')).toBe('_x_ _y_ _x_ 1')
  expect(inProof('exact foo ab (f x) 2 3')).toBe('ab _f_ _x_ 2 3')
  expect(inProof('use 3')).toBe('3')
})

test('every number that use is given, but not those in other lists', () => {
  expect(inProof('use 6, 5')).toBe('6 5')
  expect(inProof('use -6, 5, x, 2.5')).toBe('5 _x_ 2.5')
  expect(inProof('use 6,\n    5\n  norm_num')).toBe('6 5')
  expect(inProof('constructor <;> use 6, 5 <;> simp')).toBe('6 5')
  expect(inProof('exact ⟨-6, 5, ⟨4, foo⟩⟩')).toBe('5 4')
  expect(inProof('set m := 5 with hm')).toBe('_m_ 5')
  expect(inProof('rcases foo with 6, 5')).toBe('')
  expect(inProof('simp [foo, 5]')).toBe('')
})

test('hypotheses stay as code, going by the name where the type does not show it', () => {
  expect(inProof('exact foo h1 hp h x')).toBe('_x_')
  expect(inProof("intro a ha H b' c1 this")).toBe("_a_ _b'_ c1")
  expect(inProof('obtain ⟨k, hk⟩ := h')).toBe('_k_')
  // A type that says it's a number counts for more than the name.
  expect(found('example {h : ℝ} : foo := bar h')).toBe('_h_ _h_')
})

test('other names, numbers and commands stay as code', () => {
  expect(inProof('rw [mul_comm, sq_abs] -- x 1')).toBe('')
  expect(inProof('exact foo.1')).toBe('')
  expect(found('set_option maxHeartbeats 400000\nexample : foo := bar 1\nset_option a 2')).toBe('1')
})
