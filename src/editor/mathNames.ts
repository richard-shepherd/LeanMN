/** Shows variables in the text around the math in the math's font. They're still text: nothing is converted. */
import { StateField, type EditorState } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { mathNames as find } from '../core/mathNames.ts'
import { mathState } from './math.ts'

const marks = {
  italic: Decoration.mark({ class: 'math-name italic' }),
  upright: Decoration.mark({ class: 'math-name' }),
}

function mark(state: EditorState): DecorationSet {
  // Math being typed as plain Lean should look like plain Lean.
  const { typing } = state.field(mathState)
  return Decoration.set(
    find(state.doc.toString())
      .filter(({ start, end }) => !typing || end <= typing.from || start >= typing.to)
      .map(({ style, start, end }) => marks[style].range(start, end)),
  )
}

export const mathNames = StateField.define<DecorationSet>({
  create: mark,
  update: (decorations, tr) =>
    tr.docChanged || tr.startState.field(mathState).typing !== tr.state.field(mathState).typing ? mark(tr.state) : decorations,
  provide: (field) => EditorView.decorations.from(field),
})
