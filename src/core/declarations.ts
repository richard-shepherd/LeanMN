/**
 * Splits a Lean file into its declarations, so that what's found in each (its math, colours and names) is kept until its own text
 * changes. Typing then only looks again at the declaration being typed in, however long the file is.
 *
 * A declaration starts at a word such as `example` at the start of a line, and has everything up to the next one: any comments and
 * `variable` lines between them go with the one before. Nothing runs on past that word, as in Lean, even from a bracket that isn't
 * closed yet, so each can be read on its own. The one thing that carries on is the names from `variable` and `def` (`scope.ts`).
 *
 * Positions in a declaration are from its own start.
 */
import { tokenizeUntil, type Token } from './lexer.ts'

/** The words that start a declaration. */
export const STATEMENTS = new Set(['example', 'theorem', 'lemma', 'def', 'abbrev', 'instance'])

export interface Declaration {
  readonly text: string
  readonly tokens: Token[]
  readonly comments: { start: number; end: number }[]
}

export interface Placed {
  /** Where it starts in the file. */
  readonly start: number
  readonly declaration: Declaration
}

interface Split {
  text: string
  parts: Placed[]
}

/** The texts split last, the latest first: the file, the same with something tried in it, and others, such as the code in a hover box. */
let recent: Split[] = []
const RECENT = 4

/** For the tests: what's asked for next is found from scratch. */
export const forgetDeclarations = () => void (recent = [])

/** The declarations of `text`, in order. The same objects as last time, for those that haven't changed. */
export function declarationsOf(text: string): readonly Placed[] {
  const known = recent.find((split) => split.text === text)
  if (known) return known.parts
  let nearest: { split: Split; from: number; to: number } | undefined
  for (const split of recent) {
    const same = sharedEnds(split.text, text)
    if (!nearest || same.from + split.text.length - same.to > nearest.from + nearest.split.text.length - nearest.to) nearest = { split, ...same }
  }
  const parts = nearest ? splitAgain(nearest.split, nearest.from, nearest.to, text) : splitFrom(text, 0)
  recent = [{ text, parts }, ...recent].slice(0, RECENT)
  return parts
}

/** Which part of `old` is different in `text`. */
function sharedEnds(old: string, text: string): { from: number; to: number } {
  const shortest = Math.min(old.length, text.length)
  let from = 0
  while (from < shortest && old.charCodeAt(from) === text.charCodeAt(from)) from++
  let after = 0
  while (after < shortest - from && old.charCodeAt(old.length - 1 - after) === text.charCodeAt(text.length - 1 - after)) after++
  return { from, to: old.length - after }
}

/** Splits `text`, which has something else in place of `from` to `to` of `old.text`. */
function splitAgain(old: Split, from: number, to: number, text: string): Placed[] {
  // The first that may have changed. If it's changed at its first word, or just after, that may not start a declaration now.
  const first = Math.max(0, old.parts.findLastIndex(({ start, declaration }) => start + (declaration.tokens[0]?.end ?? 0) + 1 < from))
  const moved = text.length - old.text.length
  const rest = old.parts.filter(({ start }) => start >= to && start > 0)
  return [
    ...old.parts.slice(0, first),
    ...splitFrom(text, old.parts[first]?.start ?? 0, (start) => {
      // Once a declaration starts where one did, after the change, all that follows is as it was.
      const same = rest.findIndex((part) => part.start + moved === start)
      return same < 0 ? undefined : rest.slice(same).map((part) => ({ ...part, start: part.start + moved }))
    }),
  ]
}

/** Splits `text` from `start` on, until `knownFrom` has the rest. A `/-` that isn't closed goes on to the end, so nothing after it is known. */
function splitFrom(text: string, start: number, knownFrom?: (start: number) => Placed[] | undefined): Placed[] {
  const parts: Placed[] = []
  do {
    const comments: Declaration['comments'] = []
    const left = text.slice(start)
    const { tokens, end } = tokenizeUntil(left, (t) => t.start > 0 && t.firstOnLine && t.col === 0 && t.kind === 'ident' && STATEMENTS.has(t.text), comments)
    parts.push({ start, declaration: { text: left.slice(0, end), tokens, comments } })
    start += end
    const known = start < text.length ? knownFrom?.(start) : undefined
    if (known) return [...parts, ...known]
  } while (start < text.length)
  return parts
}

/** Finds something in a declaration, and keeps it for as long as the declaration is unchanged. */
export function kept<T>(find: (declaration: Declaration) => T): (declaration: Declaration) => T {
  const found = new WeakMap<Declaration, { value: T }>()
  return (declaration) => {
    let known = found.get(declaration)
    if (!known) found.set(declaration, (known = { value: find(declaration) }))
    return known.value
  }
}

/** Things found in a declaration, with their positions in the file. */
export const placedAt = <T extends { start: number; end: number }>(start: number, found: T[]): T[] =>
  start === 0 ? found : found.map((item) => ({ ...item, start: item.start + start, end: item.end + start }))
