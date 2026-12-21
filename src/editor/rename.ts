/**
 * Rename (F2), as VS Code's: a box under the name at the cursor, in the text or in a math field, with the name in it
 * to change. Lean finds the name's uses, through the host, which changes them in other files. Those in this file are
 * changed here, as one undo step, which keeps the cursor in place.
 */
import { isolateHistory } from '@codemirror/commands'
import { StateEffect, StateField, type Extension } from '@codemirror/state'
import { EditorView, ViewPlugin, showTooltip, type Tooltip } from '@codemirror/view'
import { nameOfLetter } from '../core/renaming.ts'
import { replaceAbbreviation } from './abbreviations.ts'
import { changesFrom } from './feedbackRanges.ts'
import type { Renamed, RenameTarget } from './host.ts'
import { finishField, hostBindsKeys, mathState } from './math.ts'
import { letterAtCursor } from './typing.ts'

/** Asks the host about the name at a position in the text. */
export interface AskRename {
  prepare(pos: number): Promise<RenameTarget>
  rename(pos: number, name: string): Promise<Renamed>
}

const NO_NAME = 'Put the cursor on a name to rename it.'

const setShown = StateEffect.define<Tooltip | null>()

/** The box, or a note saying why there isn't one, which goes when the cursor moves or the text changes. */
const shown = StateField.define<{ tooltip: Tooltip; isNote: boolean } | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setShown)) return effect.value && { tooltip: effect.value, isNote: !('isRenameBox' in effect.value) }
    }
    if (!value || (value.isNote && (tr.docChanged || tr.selection))) return null
    if (!tr.docChanged) return value
    return { ...value, tooltip: { ...value.tooltip, pos: tr.changes.mapPos(value.tooltip.pos) } }
  },
  provide: (field) => showTooltip.from(field, (value) => value?.tooltip ?? null),
})

/** Where `pos` is on the page, down to the bottom of any math beside it: by default the box would cover the bottom of a fraction. */
function rowCoords(view: EditorView, pos: number) {
  const at = view.coordsAtPos(pos, 1)
  if (!at) return view.dom.getBoundingClientRect()
  const math = [...view.contentDOM.querySelectorAll('.math')].map((el) => el.getBoundingClientRect())
  const middle = (at.top + at.bottom) / 2
  const beside = math.filter(({ top, bottom }) => top <= middle && middle <= bottom)
  return { left: at.left, right: at.right, top: Math.min(at.top, ...beside.map((r) => r.top)), bottom: Math.max(at.bottom, ...beside.map((r) => r.bottom)) }
}

const under = (view: EditorView, dom: HTMLElement, mount?: () => void) => ({
  dom,
  getCoords: (pos: number) => rowCoords(view, pos),
  offset: { x: 0, y: 4 },
  ...(mount && { mount }),
})

function showNote(view: EditorView, text: string) {
  const pos = view.state.selection.main.head
  const create = () => {
    const dom = document.createElement('div')
    dom.className = 'rename-note'
    dom.setAttribute('role', 'alert')
    dom.textContent = text
    return under(view, dom)
  }
  view.dispatch({ effects: setShown.of({ pos, create }) })
}

/**
 * Where the name to rename is, in the text. An open math field is finished first, as for a line command, and its name
 * found in its Lean.
 */
function nameToRename(view: EditorView): number | undefined {
  const { editing } = view.state.field(mathState)
  if (!editing) return view.state.selection.main.head
  const letter = letterAtCursor(editing.field)
  const { from } = editing.piece
  finishField(view)
  const name = letter && nameOfLetter(view.state.sliceDoc(from, view.state.selection.main.head), letter)
  return name && from + name.from
}

async function startRename(view: EditorView, ask: AskRename) {
  if (view.state.readOnly) return showNote(view, "This file can't be edited.")
  const pos = nameToRename(view)
  if (pos === undefined) return showNote(view, NO_NAME)
  const { doc, selection } = view.state
  const target = await ask.prepare(pos).catch((e: unknown): RenameTarget => ({ problem: String(e) }))
  // Something else was done while Lean was answering.
  if (view.state.doc !== doc || !view.state.selection.eq(selection) || view.state.field(mathState).editing) return
  if ('problem' in target) return showNote(view, target.problem || NO_NAME)
  openBox(view, target, ask)
}

function openBox(view: EditorView, { from, to }: { from: number; to: number }, ask: AskRename) {
  const old = view.state.sliceDoc(from, to)
  const dom = document.createElement('div')
  dom.className = 'rename-box'
  const input = document.createElement('input')
  input.value = old
  input.spellcheck = false
  input.setAttribute('aria-label', 'New name')
  const hint = document.createElement('div')
  hint.className = 'rename-hint'
  hint.setAttribute('aria-live', 'polite')
  const say = (text: string, isProblem: boolean) => {
    hint.textContent = text
    hint.classList.toggle('rename-problem', isProblem)
  }
  const showKeys = () => say('Enter to Rename, Esc to Cancel', false)
  showKeys()
  dom.append(input, hint)

  const isOpen = () => dom.isConnected
  const close = () => {
    view.dispatch({ effects: setShown.of(null) })
    view.focus()
  }

  async function accept() {
    // Lean's abbreviations work here as in the text, such as `h\1` for h₁.
    const abbreviation = replaceAbbreviation(input.value)
    const name = (abbreviation ? input.value.slice(0, -abbreviation.length) + abbreviation.insert : input.value).trim()
    if (name === '' || name === old) return close()
    input.value = name
    input.readOnly = true
    say('Renaming…', false)
    const { doc } = view.state
    const at = view.state.field(shown)!.tooltip.pos
    const renamed = await ask.rename(at, name).catch((e: unknown): Renamed => ({ problem: String(e) }))
    if ('problem' in renamed) {
      if (!isOpen()) return
      input.readOnly = false
      say(renamed.problem, true)
      return
    }
    // The text may have been changed elsewhere since.
    const since = changesFrom(doc.toString(), view.state.doc.toString())
    const changes = view.state.changes(renamed.edits.map(({ from, to, insert }) => ({ from: since.mapPos(from, 1), to: since.mapPos(to, -1), insert })))
    view.dispatch({ changes, effects: setShown.of(null), annotations: isolateHistory.of('full'), userEvent: 'rename' })
    view.focus()
  }

  input.addEventListener('input', showKeys)
  dom.addEventListener('keydown', (event) => {
    // VS Code would do Ctrl+A again a moment later, selecting what's been typed since, which the next key would replace.
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      return input.select()
    }
    if (event.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return
    event.preventDefault()
    event.stopPropagation()
    if (input.readOnly) return
    if (event.key === 'Escape') close()
    else void accept()
  })
  // Clicking elsewhere leaves it, but switching to another window doesn't.
  input.addEventListener('blur', () =>
    setTimeout(() => {
      if (isOpen() && !input.readOnly && document.hasFocus() && document.activeElement !== input) view.dispatch({ effects: setShown.of(null) })
    }),
  )
  const mount = () => {
    input.focus({ preventScroll: true })
    input.select()
  }
  const tooltip = { pos: from, create: () => under(view, dom, mount), isRenameBox: true }
  view.dispatch({ effects: setShown.of(tooltip) })
}

const askers = new WeakMap<EditorView, AskRename>()

/** Opens the box for the name at the cursor, in the text or an open math field, but not elsewhere, such as in Find. */
export function runRename(view: EditorView) {
  const ask = askers.get(view)
  if (ask && (view.hasFocus || view.state.field(mathState).editing)) void startRename(view, ask)
}

export const rename = (ask: AskRename): Extension => [
  shown,
  ViewPlugin.fromClass(
    class {
      private readonly view: EditorView
      // On the whole editor, as the text doesn't hear keys pressed in a math field.
      private readonly onKey = (event: KeyboardEvent) => {
        if (event.key !== 'F2' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || this.view.state.facet(hostBindsKeys)) return
        event.preventDefault()
        runRename(this.view)
      }

      constructor(view: EditorView) {
        this.view = view
        askers.set(view, ask)
        view.dom.addEventListener('keydown', this.onKey)
      }

      destroy() {
        this.view.dom.removeEventListener('keydown', this.onKey)
      }
    },
  ),
]
