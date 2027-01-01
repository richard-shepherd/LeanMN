/** Lean's abbreviations, such as `\R` for ℝ, in the text around the math, where they work as in VS Code. `rawLean.ts` uses them in math fields. */
import { AbbreviationProvider } from '@leanprover/unicode-input'

const provider = new AbbreviationProvider({ abbreviationCharacter: '\\', customTranslations: {}, eagerReplacementEnabled: true })
const symbols = provider.getSymbolsByAbbreviation()
/**
 * Each abbreviation's symbol, by its name without the backslash. Lean's `\n` isn't one, as it gives `\n` itself, for strings. In math,
 * it would make a slip such as `\nd` look like a symbol that isn't drawn.
 */
export const abbreviationSymbols: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(symbols).filter(([name, symbol]) => symbol !== `\\${name}`).map(([name, symbol]) => [name, symbol.replace('$CURSOR', '')]),
)
const isWord = (name: string) => /^[a-zA-Z]+$/.test(name)
/** Shortest first, as the most used have short names, and words before the likes of `\l=` for ⇐. */
export const abbreviationNames: readonly string[] = Object.keys(symbols).sort((a, b) => a.length - b.length || +isWord(b) - +isWord(a) || (a < b ? -1 : 1))

const byLength = Object.keys(symbols).sort((a, b) => a.length - b.length)
/** The abbreviation that Lean takes `typed` for, which may be only the start of it: `\fo` is `\forall`. */
export const nameStarting = (typed: string): string | undefined => byLength.find((name) => name.startsWith(typed))

/** The symbol for `typed`, which may be only the start of an abbreviation. */
export const symbolStarting = (typed: string): string | undefined => abbreviationSymbols[nameStarting(typed) ?? '']

export interface Replacement {
  /** How many characters to replace before the cursor. */
  length: number
  insert: string
  /** Where the cursor goes in `insert`. */
  cursor: number
}

/** The abbreviation being typed at the end of `before`, the line up to the cursor, without its backslash. */
export const abbreviationBefore = (before: string): string | null => /\\([^\s\\]+)$/.exec(before)?.[1] ?? null

/** `name`'s symbol in place of `\typed`. */
function replacement(typed: string, name: string): Replacement | null {
  const symbol = provider.getReplacementText(name)
  if (symbol === undefined) return null
  // For example, `\<>` gives `⟨⟩` with the cursor in the middle.
  const cursor = symbol.indexOf('$CURSOR')
  const insert = symbol.replace('$CURSOR', '')
  return { length: typed.length + 1, insert, cursor: cursor < 0 ? insert.length : cursor }
}

/**
 * What to do about an abbreviation at the end of `before`, the line up to the cursor, when `next`
 * is typed. Gives null if there isn't one, or if `next` could be part of it.
 */
export function replaceAbbreviation(before: string, next = ''): Replacement | null {
  const typed = abbreviationBefore(before)
  if (!typed || (next && abbreviationNames.some((a) => a.startsWith(typed + next)))) return null
  return replacement(typed, typed)
}

/** `\typed`, at the end of the text before the cursor, replaced by the symbol for `name`. */
export const chooseAbbreviation = (typed: string, name: string): Replacement => replacement(typed, name)!

export interface ListedAbbreviation {
  /** Without the backslash. */
  name: string
  /** What it gives, as shown. */
  symbol: string
}

/** The abbreviations that start with `typed`, shortest first. Where several give the same symbol, only the shortest is listed. */
export function abbreviationsFor(typed: string): ListedAbbreviation[] {
  if (!typed) return []
  const seen = new Set<string>()
  return abbreviationNames
    .filter((name) => name.startsWith(typed) && !seen.has(symbols[name]!) && seen.add(symbols[name]!))
    .map((name) => ({ name, symbol: symbols[name]!.replace('$CURSOR', '') }))
}
