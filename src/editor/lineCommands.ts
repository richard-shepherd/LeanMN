/**
 * Commands on whole lines, as VS Code's text editor has them, with its default keys. A host that binds keys
 * (`hostBindsKeys`) binds these too, so that they can be remapped there, and runs them with `Page.run`; the
 * page then leaves their keys to it. Lines with drawn math in them are copied or moved as their Lean.
 */
import {
  copyLineDown,
  copyLineUp,
  deleteLine,
  indentLess,
  indentMore,
  insertBlankLine,
  moveLineDown,
  moveLineUp,
  toggleBlockComment,
  toggleComment,
} from '@codemirror/commands'
import { Prec, type Extension } from '@codemirror/state'
import { keymap, type Command, type EditorView } from '@codemirror/view'
import { finishField, hostBindsKeys } from './math.ts'

/**
 * As VS Code's Toggle Block Comment. A selection is put in a block comment, or taken out of one. With just a
 * cursor, the block comment it's in on its line is taken away, or else an empty one put in with the cursor inside.
 */
function blockComment(view: EditorView): boolean {
  const { state } = view
  const { main } = state.selection
  if (state.readOnly) return false
  if (!main.empty || state.selection.ranges.length > 1) return toggleBlockComment(view)
  const line = state.doc.lineAt(main.head)
  const at = main.head - line.from
  const open = line.text.lastIndexOf('/-', at - 2)
  const close = line.text.indexOf('-/', at)
  const isInComment = open >= 0 && close >= 0 && !line.text.slice(open + 2, at).includes('-/')
  if (!isInComment) {
    view.dispatch({ changes: { from: main.head, insert: '/-  -/' }, selection: { anchor: main.head + 3 }, userEvent: 'input' })
    return true
  }
  // With the space inside each mark, if there is one.
  const openEnd = open + 2 + (line.text[open + 2] === ' ' ? 1 : 0)
  const closeStart = close - (close > openEnd && line.text[close - 1] === ' ' ? 1 : 0)
  view.dispatch({
    changes: [
      { from: line.from + open, to: line.from + openEnd },
      { from: line.from + closeStart, to: line.from + close + 2 },
    ],
    userEvent: 'delete',
  })
  return true
}

/** The commands, each with VS Code's default key (as CodeMirror writes keys; Mod is Cmd on a Mac). */
const LINE_COMMANDS = {
  copyLineUp: { key: 'Shift-Alt-ArrowUp', run: copyLineUp },
  copyLineDown: { key: 'Shift-Alt-ArrowDown', run: copyLineDown },
  moveLineUp: { key: 'Alt-ArrowUp', run: moveLineUp },
  moveLineDown: { key: 'Alt-ArrowDown', run: moveLineDown },
  deleteLine: { key: 'Mod-Shift-k', run: deleteLine },
  indentLine: { key: 'Mod-]', run: indentMore },
  outdentLine: { key: 'Mod-[', run: indentLess },
  toggleLineComment: { key: 'Mod-/', run: toggleComment },
  // A capital letter means with Shift, as CodeMirror writes it (and its own Alt-A would come first).
  toggleBlockComment: { key: 'Alt-A', run: blockComment },
  insertLineBelow: { key: 'Mod-Enter', run: insertBlankLine },
} satisfies Record<string, { key: string; run: Command }>

export type LineCommand = keyof typeof LINE_COMMANDS
export const lineCommands = Object.keys(LINE_COMMANDS) as LineCommand[]

/** Runs a line command, as for its key. Math being typed is finished first, as by Enter. */
export function runLineCommand(view: EditorView, command: LineCommand): boolean {
  finishField(view)
  view.focus()
  return LINE_COMMANDS[command].run(view)
}

/** The line command whose key `event` is, if any. */
export function lineCommandOf(event: KeyboardEvent): LineCommand | undefined {
  const isMac = navigator.platform.startsWith('Mac')
  return lineCommands.find((command) => {
    const parts = LINE_COMMANDS[command].key.split('-')
    const name = parts.pop()!
    const mod = parts.includes('Mod')
    return (
      event.ctrlKey === (parts.includes('Ctrl') || (mod && !isMac)) &&
      event.metaKey === (mod && isMac) &&
      event.altKey === parts.includes('Alt') &&
      event.shiftKey === (parts.includes('Shift') || /^[A-Z]$/.test(name)) &&
      // Shift and Alt can change the character typed, so letters and brackets go by the key's code too.
      (event.key.toLowerCase() === name.toLowerCase() || event.code === codeOf(name))
    )
  })
}

const codeOf = (name: string) =>
  ({ k: 'KeyK', A: 'KeyA', ']': 'BracketRight', '[': 'BracketLeft', '/': 'Slash' })[name] ?? name

/**
 * The line commands' keys, ahead of CodeMirror's defaults (which have most of them). With a host that binds them,
 * they're marked as dealt with here, and left to the host.
 */
export const lineCommandKeys: Extension = Prec.high(
  keymap.of(
    lineCommands.map((command) => ({
      key: LINE_COMMANDS[command].key,
      run: (view: EditorView) => view.state.facet(hostBindsKeys) || runLineCommand(view, command),
    })),
  ),
)
