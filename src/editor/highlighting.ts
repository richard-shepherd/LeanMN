import { StateField, type Text } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'
import { highlight } from '../core/highlight.ts'

const colour = (doc: Text): DecorationSet =>
  Decoration.set(
    highlight(doc.toString()).map(({ kind, start, end }) =>
      Decoration.mark({ class: `lean-${kind}` }).range(start, end),
    ),
  )

/** Colours the Lean text around the math. The colours themselves are in colours.css. */
export const highlighting = StateField.define<DecorationSet>({
  create: (state) => colour(state.doc),
  update: (decorations, tr) => (tr.docChanged ? colour(tr.newDoc) : decorations),
  provide: (field) => EditorView.decorations.from(field),
})
