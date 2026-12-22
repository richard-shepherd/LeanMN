/**
 * Go to Definition, as in VS Code: F12, or Ctrl+click (Cmd+click on a Mac), on a name goes to where it's
 * defined, asked of Lean through the host. A definition in the same file moves the cursor there; one
 * elsewhere is shown by the host. Go Back and Go Forward (Alt+← and Alt+→, or Ctrl+- and Ctrl+Shift+- on a
 * Mac) return through the page's own jumps, then the host's history, as VS Code's do. Holding Ctrl (Cmd)
 * underlines the name under the mouse, as a link. A host that binds the keys (`hostBindsKeys`) runs these with
 * `Page.run`, and the page leaves the keys to it. Nothing is asked for drawn math for now.
 */
import { Facet, Prec, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, keymap, type DecorationSet } from '@codemirror/view'
import { nameAt } from '../core/lexer.ts'
import { highlighting } from './highlighting.ts'
import { fromTextWithField, hostBindsKeys, isInDrawnMath, mathState, selectInText, toTextWithField } from './math.ts'

/** Lean's definition of the name at a position in the text to save: where its name is in the same file, or `null`. */
export type AskDefinition = (pos: number) => Promise<{ from: number; to: number } | null>
export type Navigate = (direction: 'back' | 'forward') => void

/** Where the cursor was before each jump, and where it was before each Go Back, in the editor's text. */
interface Jumps {
  back: readonly number[]
  forward: readonly number[]
}

const setJumps = StateEffect.define<Jumps>()

/** The page's jumps, kept in place as the text changes. */
export const jumps = StateField.define<Jumps>({
  create: () => ({ back: [], forward: [] }),
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setJumps)) return effect.value
    if (!tr.docChanged) return value
    const map = (positions: readonly number[]) => positions.map((pos) => tr.changes.mapPos(pos))
    return { back: map(value.back), forward: map(value.forward) }
  },
})

/** At most this many jumps are kept, as in VS Code's history. */
const MAX_JUMPS = 50

/** Where the cursor is, in the editor's text. */
const cursor = (view: EditorView) => view.state.selection.main.head

/** Moves the cursor to `pos` in the editor's text, leaving any open field first. */
const moveTo = (view: EditorView, pos: number) => selectInText(view, toTextWithField(view.state, pos))

/** Selects a definition's name, from `from` to `to` in the editor's text, in the middle of the window if it's out of view. */
const selectName = (view: EditorView, from: number, to: number) =>
  selectInText(view, toTextWithField(view.state, from), toTextWithField(view.state, to), true)

/**
 * Goes to the definition of the name at `pos`, in the editor's text. Go Back returns to `pos` (where the
 * cursor is, or where Ctrl+click was).
 */
async function goToDefinitionAt(view: EditorView, pos: number, ask: AskDefinition) {
  if (isInDrawnMath(view.state, pos)) return
  const state = view.state
  const found = await ask(toTextWithField(state, pos)).catch(() => null)
  // The text, or an open field's math, may have changed while Lean was answering.
  const editing = (s: typeof state) => s.field(mathState).editing?.lean
  if (found === null || view.state.doc !== state.doc || editing(view.state) !== editing(state)) return
  const name = { from: fromTextWithField(state, found.from), to: fromTextWithField(state, found.to) }
  if (name.from <= pos && pos <= name.to) return
  const { back } = view.state.field(jumps)
  view.dispatch({ effects: setJumps.of({ back: [...back, pos].slice(-MAX_JUMPS), forward: [] }) })
  selectName(view, name.from, name.to)
}

/** Goes back (or forward) through the page's jumps, or the host's history once they're used up. */
const goBack = (isBack: boolean, navigate: Navigate | undefined) => (view: EditorView) => {
  const { back, forward } = view.state.field(jumps)
  const [from, to] = isBack ? [back, forward] : [forward, back]
  const target = from.at(-1)
  if (target === undefined) {
    if (!navigate) return false
    navigate(isBack ? 'back' : 'forward')
    return true
  }
  const moved = { from: from.slice(0, -1), to: [...to, cursor(view)] }
  view.dispatch({ effects: setJumps.of(isBack ? { back: moved.from, forward: moved.to } : { back: moved.to, forward: moved.from }) })
  moveTo(view, target)
  return true
}

const isMac = () => navigator.platform.startsWith('Mac')

/** Ctrl (Cmd on a Mac) alone is held, as for Ctrl+click. */
const isModHeld = (event: MouseEvent | KeyboardEvent) =>
  (isMac() ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey) && !event.shiftKey && !event.altKey

/** The name under the mouse while Ctrl is held, underlined. */
const setUnderline = StateEffect.define<{ from: number; to: number } | null>()
const underlineMark = Decoration.mark({ class: 'lean-definition-link' })

export const underline = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setUnderline)) return effect.value ? Decoration.set(underlineMark.range(effect.value.from, effect.value.to)) : Decoration.none
    }
    return tr.docChanged ? Decoration.none : value
  },
  provide: (field) => EditorView.decorations.from(field),
})

/**
 * The name at `coords` that Ctrl+click would go to the definition of: not in a comment, a string or drawn
 * math, and only if the mouse is over it, not just nearest to it.
 */
function linkAt(view: EditorView, coords: { x: number; y: number }) {
  const pos = view.posAtCoords(coords)
  if (pos === null || isInDrawnMath(view.state, pos)) return undefined
  const line = view.state.doc.lineAt(pos)
  const name = nameAt(line.text, pos - line.from)
  if (!name) return undefined
  const [from, to] = [line.from + name.from, line.from + name.to]
  let isInCommentOrString = false
  view.state.field(highlighting, false)?.between(from, to, (_from, _to, decoration) => {
    const css = String(decoration.spec.class)
    if (css === 'lean-comment' || css === 'lean-string') isInCommentOrString = true
  })
  if (isInCommentOrString) return undefined
  const [start, end] = [view.coordsAtPos(from, 1), view.coordsAtPos(to, -1)]
  if (!start || !end || coords.x < start.left || coords.x > end.right || coords.y < start.top || coords.y > end.bottom) return undefined
  return { from, to }
}

/** Underlines the name under the mouse while Ctrl is held, following the mouse and the key. */
const underlining = ViewPlugin.fromClass(
  class {
    /** Where the mouse is over the editor, if it is. */
    mouse: { x: number; y: number } | undefined
    isHeld = false
    readonly onKey = (event: KeyboardEvent) => {
      this.isHeld = isModHeld(event)
      this.show()
    }
    readonly onBlur = () => {
      this.isHeld = false
      this.show()
    }

    readonly view: EditorView

    constructor(view: EditorView) {
      this.view = view
      window.addEventListener('keydown', this.onKey, true)
      window.addEventListener('keyup', this.onKey, true)
      window.addEventListener('blur', this.onBlur)
    }

    show() {
      const link = this.isHeld && this.mouse ? linkAt(this.view, this.mouse) : undefined
      const current = this.view.state.field(underline).iter()
      const shown = current.value ? { from: current.from, to: current.to } : undefined
      if (shown?.from === link?.from && shown?.to === link?.to) return
      this.view.dispatch({ effects: setUnderline.of(link ?? null) })
    }

    destroy() {
      window.removeEventListener('keydown', this.onKey, true)
      window.removeEventListener('keyup', this.onKey, true)
      window.removeEventListener('blur', this.onBlur)
    }
  },
  {
    eventHandlers: {
      mousemove(event) {
        this.mouse = { x: event.clientX, y: event.clientY }
        this.isHeld = isModHeld(event)
        this.show()
      },
      mouseleave() {
        this.mouse = undefined
        this.show()
      },
    },
  },
)

/** What the file's host gives for these. */
const hostOf = Facet.define<{ ask: AskDefinition; navigate: Navigate | undefined }>()

export type JumpCommand = 'goToDefinition' | 'goBack' | 'goForward'

/** Goes to the definition at the cursor, or back or forward, as for its key. */
export function runJump(view: EditorView, command: JumpCommand): boolean {
  const [host] = view.state.facet(hostOf)
  if (!host) return false
  if (command !== 'goToDefinition') return goBack(command === 'goBack', host.navigate)(view)
  // Only for the text or math being typed, not elsewhere in the page, such as in Find.
  if (!view.hasFocus && !view.state.field(mathState).editing) return false
  void goToDefinitionAt(view, cursor(view), host.ask)
  return true
}

const onKey = (command: JumpCommand) => (view: EditorView) => !view.state.facet(hostBindsKeys) && runJump(view, command)

export const goToDefinition = (ask: AskDefinition, navigate?: Navigate): Extension => [
  hostOf.of({ ask, navigate }),
  jumps,
  underline,
  underlining,
  // Before the default keys, which have Alt+← and Alt+→ moving by syntax: in VS Code they're Go Back and Go Forward.
  Prec.high(
    keymap.of([
      { key: 'F12', run: onKey('goToDefinition') },
      { key: 'Alt-ArrowLeft', mac: 'Ctrl--', linux: 'Ctrl-Alt--', run: onKey('goBack') },
      { key: 'Alt-ArrowRight', mac: 'Ctrl-Shift--', linux: 'Ctrl-Shift--', run: onKey('goForward') },
    ]),
  ),
  EditorView.domEventHandlers({
    mousedown(event, view) {
      if (event.button !== 0 || !isModHeld(event)) return false
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
      if (pos === null || isInDrawnMath(view.state, pos)) return false
      event.preventDefault()
      void goToDefinitionAt(view, pos, ask)
      return true
    },
  }),
]
