/**
 * The smallest single replacement that turns `before` into `after`, or null if they're equal.
 * Replacing only what changed lets the editor keep its scroll position and selection.
 *
 * It never starts or ends inside a character. Those such as `𝓝` are two units in a string (a surrogate pair), and 𝓝 and
 * 𝓤 share the first, but VS Code moves an edit that cuts one in half, which leaves half a character in the file.
 */
export function minimalChange(before: string, after: string): { from: number; to: number; insert: string } | null {
  if (before === after) return null
  const shorter = Math.min(before.length, after.length)
  let prefix = 0
  while (prefix < shorter && before[prefix] === after[prefix]) prefix++
  if (isInsidePair(before, prefix) || isInsidePair(after, prefix)) prefix--
  let suffix = 0
  while (suffix < shorter - prefix && before.at(-1 - suffix) === after.at(-1 - suffix)) suffix++
  if (isInsidePair(before, before.length - suffix) || isInsidePair(after, after.length - suffix)) suffix--
  return { from: prefix, to: before.length - suffix, insert: after.slice(prefix, after.length - suffix) }
}

/** Whether `pos` is between the two halves of a surrogate pair. */
const isInsidePair = (text: string, pos: number) => /[\uD800-\uDBFF]/.test(text[pos - 1] ?? '') && /[\uDC00-\uDFFF]/.test(text[pos] ?? '')
