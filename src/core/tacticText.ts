import { placedAt } from './declarations.ts'
import { highlightsIn } from './highlight.ts'
import { declarationsInScope, keptInScope } from './scope.ts'

const OPEN = new Set(['(', '[', '{', '⟨'])
const CLOSE = new Set([')', ']', '}', '⟩'])

/**
 * The parts of a file that say how a step is proved, such as `:= by ring` and `rel [h1]`: from a tactic, and any `:= by` just
 * before it, to the end of its line, or further if a bracket is still open there. It goes by the same word list as the colours.
 */
export function tacticText(text: string): { start: number; end: number }[] {
  return declarationsInScope(text).flatMap(({ start, declaration, before }) => placedAt(start, tacticTextIn(declaration, before)))
}

const tacticTextIn = keptInScope((declaration, before) => {
  const { text, tokens } = declaration
  const tactics = new Set(highlightsIn(declaration, before).filter(({ kind }) => kind === 'tactic').map(({ start }) => start))
  const isNewLine = (i: number) => text.slice(tokens[i - 1]!.end, tokens[i]!.start).includes('\n')
  const found: { start: number; end: number }[] = []
  for (let i = 0; i < tokens.length; i++) {
    if (!tactics.has(tokens[i]!.start)) continue
    let first = i
    for (const before of ['by', ':=']) if (first > 0 && tokens[first - 1]!.text === before && !isNewLine(first)) first--
    let depth = 0
    let last = i
    for (let next = i + 1; next < tokens.length; next++) {
      const word = tokens[next]!.text
      if (depth === 0 && (isNewLine(next) || CLOSE.has(word))) break
      if (OPEN.has(word)) depth++
      else if (CLOSE.has(word)) depth--
      last = next
    }
    found.push({ start: tokens[first]!.start, end: tokens[last]!.end })
    i = last
  }
  return found
})
