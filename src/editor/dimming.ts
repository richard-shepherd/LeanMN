/** Dims the text that says how each step is proved, if the settings ask for it, leaving the math in it as it is. */
import type { EditorState } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'
import { tacticText } from '../core/tacticText.ts'
import { mathState } from './math.ts'

const dimmed = Decoration.mark({ class: 'dimmed' })

function dim(state: EditorState) {
  const { pieces, editing } = state.field(mathState)
  const math = [...pieces, ...(editing ? [editing.piece] : [])].sort((a, b) => a.from - b.from)
  const ranges = tacticText(state.doc.toString()).flatMap(({ start, end }) => {
    // The mark would otherwise go round the math, which would be dimmed with it.
    const parts = []
    let from = start
    for (const piece of math) {
      if (piece.to < start || piece.from > end) continue
      if (piece.from > from) parts.push(dimmed.range(from, piece.from))
      from = Math.max(from, piece.to)
    }
    if (from < end) parts.push(dimmed.range(from, end))
    return parts
  })
  return Decoration.set(ranges)
}

export const dimming = EditorView.decorations.compute(['doc', mathState], dim)
