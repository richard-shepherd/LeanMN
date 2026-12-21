/** Renaming, apart from finding a name's uses, which is Lean's: which name is meant in a math field, and what each use becomes. */
import { nameAt } from './lexer.ts'

const lastPart = (name: string) => name.slice(name.lastIndexOf('.') + 1)

/**
 * What `found`, a use of the name `old` that Lean gives, becomes when that's renamed to `renamed`. Lean would put the
 * new name in place of each use as a whole, but a use can have more or less of its namespace than where it was renamed:
 * with `bar` renamed to `baz`, `Foo.bar` is `Foo.baz`. `undefined` if `found` isn't a use of `old`, as when Lean's
 * positions are for an earlier version of the text.
 */
export function renamedUse(found: string, old: string, renamed: string): string | undefined {
  if (found === old) return renamed
  if (found.endsWith(`.${old}`)) return found.slice(0, -old.length) + renamed
  const [oldLast, newLast] = [lastPart(old), lastPart(renamed)]
  const isSameNamespace = old.slice(0, -oldLast.length) === renamed.slice(0, -newLast.length)
  if (lastPart(found) !== oldLast || !isSameNamespace) return undefined
  return found.slice(0, -oldLast.length) + newLast
}

interface Position {
  line: number
  character: number
}
interface Range {
  start: Position
  end: Position
}
const isUpTo = (a: Position, b: Position) => a.line < b.line || (a.line === b.line && a.character <= b.character)
export const contains = (outer: Range, inner: Range) => isUpTo(outer.start, inner.start) && isUpTo(inner.end, outer.end)

/**
 * Lean's references to a name in one file, without repeats, and without those around another: a name in brackets, as in
 * `(h)` or `(h : a = b)`, is given both with its brackets and without.
 */
export function innermost<T extends Range>(references: readonly T[]): T[] {
  const different = references.filter((r, i) => !references.slice(0, i).some((s) => contains(r, s) && contains(s, r)))
  return different.filter((r) => !different.some((s) => s !== r && contains(r, s)))
}

/** A letter in a math field: the `index`th (from 0) of the `count` there that are the same. */
export interface FieldLetter {
  letter: string
  index: number
  count: number
}

/** Letters that MathLive and Lean write differently, such as ϕ and φ, as the same one. */
export const plainLetter = (letter: string) => letter.normalize('NFKC')

/**
 * Where the name with this letter of a math field is in `lean`, the field's Lean. The same letters come in the same
 * order in both. `undefined` if there aren't as many in both, as when the field has no Lean version yet.
 */
export function nameOfLetter(lean: string, { letter, index, count }: FieldLetter): { from: number; to: number } | undefined {
  const places = [...lean.matchAll(/\p{L}/gu)].filter((match) => plainLetter(match[0]) === letter)
  return places.length === count ? nameAt(lean, places[index]!.index) : undefined
}
