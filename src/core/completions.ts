/**
 * Which of Lean's suggestions go with what's been typed, and in what order. Lean gives far more than can be
 * listed (tens of thousands with Mathlib, for two letters), in no useful order, so this does both.
 */
import { IDENT_PART } from './lexer.ts'

const PART_BEFORE = new RegExp(`${IDENT_PART}$`, 'u')
const DOT_BEFORE = new RegExp(`(?:${IDENT_PART}|[)\\]⟩])\\.$`, 'u')

/** Shorter words aren't suggested for until asked: for one letter, Lean gives 250,000 names, and takes seconds. */
const MIN_TYPED = 2

/**
 * Where the part of a name being typed at the end of `before` (the line up to the cursor) starts, if it's
 * something to suggest names for. After a dot, only the part after it is replaced, as Lean leaves out the rest.
 * `isAsked` if the user asked for suggestions, which can be before typing anything.
 */
export function typedPartStart(before: string, isAsked: boolean): number | null {
  const part = PART_BEFORE.exec(before)?.[0] ?? ''
  const start = before.length - part.length
  // Lean's abbreviations, such as `\alpha`.
  if (/\\\S*$/.test(before)) return null
  // The end of a number, such as `2x`.
  if (part && /\d/.test(before[start - 1] ?? '')) return null
  return isAsked || part.length >= MIN_TYPED || DOT_BEFORE.test(before.slice(0, start)) ? start : null
}

/** A suggestion that matches: its index in the names given, and where the typed letters are in it (pairs of offsets). */
export interface Match {
  index: number
  ranges: number[]
}

/** How well a name matches, best first. */
const EXACT = 0
const START = 1
const START_ANY_CASE = 2
/** After a dot, as in `Nat.add_comm`. */
const PART_START = 3
/** After an underscore, as in `two_mul`. */
const WORD_START = 4
const SCATTERED = 5

const isWordStart = (name: string, i: number) =>
  i === 0 || /[._]/.test(name[i - 1]!) || (/\p{Lu}/u.test(name[i]!) && /\p{Ll}/u.test(name[i - 1]!))

/** Matches `typed` as pieces that each start a word, such as `sqn` in `sq_nonneg`. `lower` is `name` in lower case. */
function matchPieces(name: string, lower: string, typed: string): number[] | null {
  // The places already found not to work, so that this can't take long.
  const failed = new Set<number>()
  const match = (t: number, from: number): number[] | null => {
    if (t === typed.length) return []
    const key = t * (name.length + 1) + from
    if (failed.has(key)) return null
    if (t > 0 && lower[from] === typed[t]) {
      const rest = match(t + 1, from + 1)
      if (rest) return [from, ...rest]
    }
    for (let i = lower.indexOf(typed[t]!, from); i >= 0; i = lower.indexOf(typed[t]!, i + 1)) {
      if (!isWordStart(name, i)) continue
      const rest = match(t + 1, i + 1)
      if (rest) return [i, ...rest]
    }
    failed.add(key)
    return null
  }
  const places = match(0, 0)
  if (!places) return null
  const ranges: number[] = []
  for (const i of places) {
    if (ranges.at(-1) === i) ranges[ranges.length - 1] = i + 1
    else ranges.push(i, i + 1)
  }
  return ranges
}

function matchName(name: string, typed: string, lowerTyped: string): { rank: number; ranges: number[] } | null {
  if (typed === '') return { rank: EXACT, ranges: [] }
  if (name.startsWith(typed)) return { rank: name.length === typed.length ? EXACT : START, ranges: [0, typed.length] }
  const lower = name.toLowerCase()
  if (lower.startsWith(lowerTyped)) return { rank: START_ANY_CASE, ranges: [0, typed.length] }
  let inWord = -1
  for (let i = lower.indexOf(lowerTyped, 1); i >= 0; i = lower.indexOf(lowerTyped, i + 1)) {
    if (name[i - 1] === '.') return { rank: PART_START, ranges: [i, i + typed.length] }
    if (inWord < 0 && isWordStart(name, i)) inWord = i
  }
  if (inWord >= 0) return { rank: WORD_START, ranges: [inWord, inWord + typed.length] }
  const ranges = matchPieces(name, lower, lowerTyped)
  return ranges && { rank: SCATTERED, ranges }
}

/**
 * The names that match `typed`, best first: those that start with it, then those with a part or word that does,
 * then those with its letters at the starts of words. Equally good ones are shortest first, as the more basic
 * lemmas have the shorter names, or in alphabetical order if nothing's been typed.
 */
export function matchNames(names: readonly string[], typed: string): Match[] {
  const lowerTyped = typed.toLowerCase()
  const found: { index: number; ranges: number[]; rank: number; name: string }[] = []
  names.forEach((name, index) => {
    const match = matchName(name, typed, lowerTyped)
    if (match) found.push({ index, name, ...match })
  })
  const alphabetical = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  found.sort((a, b) => a.rank - b.rank || (typed ? a.name.length - b.name.length : 0) || alphabetical(a.name, b.name))
  return found.map(({ index, ranges }) => ({ index, ranges }))
}
