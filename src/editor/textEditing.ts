/** Typing in the text around the math: ordinary editing keys, Lean's abbreviations, and block comments. */
import { defaultKeymap, indentLess, indentMore, insertNewlineKeepIndent } from '@codemirror/commands'
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { replaceAbbreviation } from './abbreviations.ts'
import { editComment } from './comments.ts'

/** Replaces an abbreviation just before the cursor, if `next` ends it. Then types `next`. */
export function finishAbbreviation(view: EditorView, next = ''): boolean {
  const { main } = view.state.selection
  if (!main.empty) return false
  const before = view.state.sliceDoc(view.state.doc.lineAt(main.head).from, main.head)
  const found = replaceAbbreviation(before, next)
  if (!found) return false
  const from = main.head - found.length
  const { insert, cursor } = found
  view.dispatch({
    changes: { from, to: main.head, insert: insert.slice(0, cursor) + next + insert.slice(cursor) },
    selection: { anchor: from + cursor + next.length },
    scrollIntoView: true,
    userEvent: 'input.type',
  })
  return true
}

/** Types a character in the text, as if its key had been pressed there. */
export function typeInText(view: EditorView, text: string) {
  if (!finishAbbreviation(view, text)) view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.type', scrollIntoView: true })
}

const inComment = (key: string) => (view: EditorView): boolean => {
  const { main } = view.state.selection
  const edit = main.empty ? editComment(view.state.doc.toString(), main.head, key) : null
  if (!edit) return false
  const { from, to, insert, cursor } = edit
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: cursor },
    scrollIntoView: true,
    userEvent: key === 'Backspace' ? 'delete.backward' : 'input.type',
  })
  return true
}

const INDENT = 2

/** Inserts spaces up to the next tab stop, or indents the selected lines. */
function tab(view: EditorView): boolean {
  if (finishAbbreviation(view)) return true
  const { main } = view.state.selection
  if (!main.empty) return indentMore(view)
  const column = main.head - view.state.doc.lineAt(main.head).from
  view.dispatch(view.state.replaceSelection(' '.repeat(INDENT - (column % INDENT))), { userEvent: 'input' })
  return true
}

export const textEditing: Extension = [
  EditorView.inputHandler.of((view, from, to, text) => {
    const { main } = view.state.selection
    if (from !== to || from !== main.head || text.length !== 1) return false
    return finishAbbreviation(view, text) || inComment(text)(view)
  }),
  EditorState.languageData.of(() => [{ commentTokens: { line: '--', block: { open: '/-', close: '-/' } } }]),
  keymap.of([
    {
      key: 'Enter',
      run: (view) => {
        finishAbbreviation(view)
        return inComment('Enter')(view) || insertNewlineKeepIndent(view)
      },
    },
    { key: 'Backspace', run: inComment('Backspace') },
    { key: 'Tab', run: tab, shift: indentLess },
    ...defaultKeymap,
  ]),
]
