/**
 * The text as it's saved: no spaces at the ends of lines, and exactly one newline at the end. These
 * are the rules VS Code's Lean extension applies when it saves. The editor itself keeps what was
 * typed, so that saving never moves the cursor or removes the indentation of a new line.
 */
export function tidy(text: string): string {
  const lines = text.split('\n').map((line) => line.replace(/[ \t]+$/, ''))
  while (lines.at(-1) === '') lines.pop()
  return lines.map((line) => `${line}\n`).join('')
}

/** What `tidy` changes in `text`, each place as its own change, in order. */
export function tidyingOf(text: string): { from: number; to: number; insert: string }[] {
  const changes: { from: number; to: number; insert: string }[] = []
  let end = text.length
  while (end > 0 && ' \t\n'.includes(text[end - 1]!)) end--
  for (const spaces of text.slice(0, end).matchAll(/[ \t]+(?=\n)/g)) {
    changes.push({ from: spaces.index, to: spaces.index + spaces[0].length, insert: '' })
  }
  const ending = end === 0 ? '' : '\n'
  if (text.slice(end) !== ending) changes.push({ from: end, to: text.length, insert: ending })
  return changes
}

/**
 * Brings a new version of the file into the editor's text, where `old` is how that text was saved.
 * Spaces and blank lines that are only in the editor are kept, except in lines that were changed.
 */
export function bringIn(edited: string, old: string, updated: string): string {
  const [editedLines, oldLines, newLines] = [edited, old, updated].map((text) => text.split('\n')) as [string[], string[], string[]]
  const shorter = Math.min(oldLines.length, newLines.length)
  let before = 0
  while (before < shorter && oldLines[before] === newLines[before]) before++
  let after = 0
  while (after < shorter - before && oldLines.at(-1 - after) === newLines.at(-1 - after)) after++
  // Tidying only removes lines from the end, so the others are at the same place in both.
  const result = [
    ...editedLines.slice(0, before),
    ...newLines.slice(before, newLines.length - after),
    ...editedLines.slice(oldLines.length - after),
  ].join('\n')
  // Otherwise the editor would have something to save straight away.
  return tidy(result) === updated ? result : updated
}
