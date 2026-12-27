/** What `notationSurvey.ts` goes by: the names of the symbols that stop math from being drawn, and which of Mathlib's theorems are famous. */

/** What's added to a symbol to make another one, such as the `ᶠ` of `∀ᶠ`, the `₊` of `‖x‖₊` and the `ₗ` of `→ₗ`. */
const MODIFIER = /[\p{Lm}\p{No}\u2080-\u208E]/u
/** A symbol's characters. Brackets and commas are always on their own. */
const SYMBOL = String.raw`[^\s\p{L}\p{N}_()\[\]{}⟨⟩,]`
const BEFORE = new RegExp(String.raw`${SYMBOL}+$`, 'u')
/** Up to the `[` of `=O[`, `→ₗ[` or `^[`. */
const BEFORE_INDEX = new RegExp(String.raw`${SYMBOL}+\p{L}?[\p{Lm}\p{No}\u2080-\u208E]*$`, 'u')
const AFTER = /^(?:'|[\p{Lm}\p{No}\u2080-\u208E])*/u

/**
 * The whole of the Lean symbol at `at`, where the parser stopped, and `symbol` is its token there. The parser may only have a part of it as a token: it reads `f '' s` as `'` and
 * `'`, and `∀ᶠ` as `∀` and `ᶠ`. Counted by those alone, all of Lean's symbols with a prime were once one entry, which hid that `∑'` was missing.
 */
export function wholeSymbol(text: string, at: number, symbol: string): string {
  if (/^[\p{L}\p{N}_]/u.test(symbol) && !MODIFIER.test(symbol)) return symbol
  const before = text.slice(0, at)
  if (symbol === '[') return (BEFORE_INDEX.exec(before)?.[0] ?? '') + symbol
  // The end of a longer symbol. Any other may just have an operator before it, as in `-↑n`.
  const isEnd = MODIFIER.test(symbol) || symbol === "'"
  const isOfArrow = /^[+*]/.test(symbol) && /[→≃↪↠]$/u.test(before)
  const start = isEnd || isOfArrow ? (BEFORE.exec(before)?.[0] ?? '') : ''
  return start + symbol + AFTER.exec(text.slice(at + symbol.length))![0]
}

/** The names of the declarations in one of Mathlib's lists of theorems, such as `docs/100.yaml`. */
export function namesInList(yaml: string): string[] {
  const one = [...yaml.matchAll(/^\s+(?:decl|statement)\s*:\s*(\S+)/gm)].map((m) => m[1]!)
  const several = [...yaml.matchAll(/^\s+decls\s*:\s*\r?\n((?:\s+-\s*\S+\r?\n?)+)/gm)].flatMap((m) => [...m[1]!.matchAll(/-\s*(\S+)/g)].map((d) => d[1]!))
  return [...new Set([...one, ...several])]
}

/** Every declaration in a file, with its full name, and where it is, up to the next one. */
export function declarationsIn(text: string): { name: string; start: number; end: number }[] {
  const found: { name: string; start: number; end: number }[] = []
  /** The open namespaces, with an empty name for a section. */
  const open: string[] = []
  const COMMAND = /^(?:(?:noncomputable |public |meta |@\[expose\] )*section\b|namespace (\S+)|end\b|(?:@\[[^\]]*\]\s*)?(?:(?:protected|private|nonrec|noncomputable|public) )*(?:theorem|lemma|def|abbrev) ([^\s:({\[]+))/gm
  for (const { 0: command, 1: namespace, 2: name, index } of text.matchAll(COMMAND)) {
    if (name) {
      if (found.length) found.at(-1)!.end = index
      const full = name.startsWith('_root_.') ? name.slice('_root_.'.length) : [...open.filter(Boolean), name].join('.')
      found.push({ name: full, start: index, end: text.length })
    } else if (command === 'end') open.pop()
    else open.push(namespace ?? '')
  }
  return found
}
