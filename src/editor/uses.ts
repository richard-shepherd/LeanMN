/**
 * Highlights the uses of the name at the cursor, in the text or in an open math field, as VS Code does. Lean finds them,
 * through the host, so another variable of the same name isn't one.
 *
 * In drawn math, only the name itself is highlighted, not the whole of the math as in Find: a variable is in nearly all
 * of it. It's done by adding a class to what's drawn, not with CodeMirror's decorations, which can't reach inside math, and
 * would draw a line again, closing any math field open in it.
 */
import { StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { nameAt } from '../core/lexer.ts'
import { nameOfLetter, plainLetter } from '../core/renaming.ts'
import { whenCursorRests } from './cursorRest.ts'
import { fromTextWithField, mathState, toTextWithField } from './math.ts'
import { letterAtCursor } from './typing.ts'

type Range = { from: number; to: number }
/** Asks for the uses of the name at a position. Positions are in the text to save. */
export type AskUses = (pos: number) => Promise<Range[]>

const IN_MATH = 'name-use-in-math'
const useMark = Decoration.mark({ class: 'name-use' })
const setUses = StateEffect.define<Range[]>()

/** The uses, in the editor's text. They go when the text changes, or the cursor leaves the name. */
const usesState = StateField.define<Range[]>({
  create: () => [],
  update(uses, tr) {
    for (const effect of tr.effects) if (effect.is(setUses)) return effect.value
    if (uses.length === 0) return uses
    if (tr.docChanged) return []
    const { head } = tr.newSelection.main
    return tr.selection && !uses.some(({ from, to }) => from <= head && head <= to) ? [] : uses
  },
})

/** The uses in the text, without those in math, which is drawn in its place. */
const inText = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    const uses = tr.state.field(usesState)
    const { pieces, editing } = tr.state.field(mathState)
    const before = tr.startState.field(mathState)
    if (uses === tr.startState.field(usesState) && pieces === before.pieces && editing?.piece === before.editing?.piece) return marks
    const math = editing ? [...pieces, editing.piece] : pieces
    const outside = uses.filter((use) => use.from < use.to && !math.some((p) => p.from < use.to && use.from < p.to))
    return Decoration.set(outside.map(({ from, to }) => useMark.range(from, to)), true)
  },
  provide: (field) => EditorView.decorations.from(field),
})

/** Where the name at the cursor is, in the text to save. */
function nameAtCursor(view: EditorView): number | undefined {
  const { state } = view
  const { editing } = state.field(mathState)
  if (editing) {
    const { from, to } = editing.piece
    const letter = letterAtCursor(editing.field)
    const name = letter && nameOfLetter(editing.lean ?? state.sliceDoc(from, to), letter)
    return name && from + name.from
  }
  const { main } = state.selection
  if (!main.empty) return undefined
  const line = state.doc.lineAt(main.head)
  return nameAt(line.text, main.head - line.from) && toTextWithField(state, main.head)
}

/**
 * The name whose letters `el` draws, as it's written in Lean: with the digits below it, and any primes. A digit is below
 * if it's lower than the letter's middle, as the drawing's HTML doesn't say which are subscripts and which exponents.
 */
function drawnName(el: Element): string {
  let name = plainLetter(el.textContent!.trim())
  const scripts = el.nextElementSibling
  if (!scripts?.classList.contains('ML__msubsup')) return name
  const box = el.getBoundingClientRect()
  for (const digits of scripts.querySelectorAll('.lean-constant')) {
    const { top, bottom } = digits.getBoundingClientRect()
    if ((top + bottom) / 2 > (box.top + box.bottom) / 2) name += digits.textContent!.trim()
  }
  return name + "'".repeat(scripts.textContent!.match(/[′']/g)?.length ?? 0)
}

/** The drawn names to highlight: those in math that has uses in it, and that are written the same. */
function drawnUses(view: EditorView): Set<Element> {
  const found = new Set<Element>()
  const uses = view.state.field(usesState)
  if (uses.length === 0) return found
  const { pieces } = view.state.field(mathState)
  for (const math of view.contentDOM.querySelectorAll('.math')) {
    const from = view.posAtDOM(math)
    const piece = pieces.find((p) => p.from === from)
    if (!piece) continue
    const names = new Set(uses.filter((u) => piece.from <= u.from && u.to <= piece.to).map((u) => view.state.sliceDoc(u.from, u.to).normalize('NFKC')))
    if (names.size === 0) continue
    for (const el of math.querySelectorAll('.lean-variable')) if (names.has(drawnName(el))) found.add(el)
  }
  return found
}

/** Keeps the highlights in the drawn math up to date, as math is drawn again when it's scrolled into view. */
const inMath = ViewPlugin.fromClass(
  class {
    constructor(view: EditorView) {
      this.mark(view)
    }

    update({ view, startState, state, docChanged, viewportChanged }: ViewUpdate) {
      const isChanged = startState.field(usesState) !== state.field(usesState) || startState.field(mathState) !== state.field(mathState)
      if (docChanged || viewportChanged || isChanged) this.mark(view)
    }

    private mark(view: EditorView) {
      view.requestMeasure({
        key: this,
        read: drawnUses,
        write(found) {
          for (const el of view.contentDOM.querySelectorAll(`.${IN_MATH}`)) if (!found.has(el)) el.classList.remove(IN_MATH)
          for (const el of found) el.classList.add(IN_MATH)
        },
      })
    }
  },
)

export const nameUses = (ask: AskUses): Extension => [
  usesState,
  inText,
  inMath,
  whenCursorRests<Range[]>({
    ask(view) {
      const pos = nameAtCursor(view)
      return pos === undefined ? undefined : ask(pos)
    },
    show(view, found = []) {
      const { state } = view
      const uses = found.map(({ from, to }) => ({ from: fromTextWithField(state, from), to: fromTextWithField(state, to) }))
      const old = state.field(usesState)
      const isSame = uses.length === old.length && uses.every((use, i) => use.from === old[i]!.from && use.to === old[i]!.to)
      if (!isSame) view.dispatch({ effects: setUses.of(uses) })
    },
  }),
]
