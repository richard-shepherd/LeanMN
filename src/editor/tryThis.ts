/**
 * The `[apply]`s in Lean's messages, such as "Try this". In the infoview they're widgets that know their edit, but the
 * message's text has only the word, so the edit is found among Lean's quick fixes, by its title.
 */

/** A message's text in order, with each `[apply]` on its own, along with what it suggests. */
export type MessagePart = { text: string; suggestion?: string }

const APPLY = '[apply]'

/** Lean starts a line with each one. Anywhere else, it's part of something else. */
export function messageParts(message: string): MessagePart[] {
  const starts = [...message.matchAll(/^[ \t]*(?=\[apply\]\s)/gm)].map((match) => match.index + match[0].length)
  const parts: MessagePart[] = [{ text: message.slice(0, starts[0] ?? message.length) }]
  starts.forEach((start, i) => {
    const text = message.slice(start + APPLY.length, starts[i + 1] ?? message.length)
    parts.push({ text: APPLY, suggestion: text.trim() }, { text })
  })
  return parts.filter(({ text }) => text !== '')
}

/** Lean breaks long lines in different places in the message and the title. */
const onOneLine = (text: string) => text.trim().replace(/\s+/g, ' ')

/**
 * Which of the quick fixes called `titles` makes `suggestion`, or -1 if none does, or it isn't clear which. The
 * suggestion can have more after it, such as the goals that would remain, so lines are left off its end until one fits.
 * Doesn't find those that a tactic has given a title of its own, rather than Lean's "Try this: ".
 */
export function fixFor(suggestion: string, titles: string[]): number {
  const found = titles.map(onOneLine)
  const lines = suggestion.split('\n')
  for (let count = lines.length; count > 0; count--) {
    const title = `Try this: ${onOneLine(lines.slice(0, count).join('\n'))}`
    const index = found.indexOf(title)
    if (index >= 0) return found.lastIndexOf(title) === index ? index : -1
  }
  return -1
}
