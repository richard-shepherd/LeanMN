/**
 * Draws the math in place, and swaps a drawn piece for a MathLive field while it's being edited.
 *
 * Typing where math belongs opens a new field. It becomes plain Lean when the user asks for it, or when
 * what's typed can't be drawn (`rawLean.ts`). Ctrl+M opens a field anywhere else. A host can bind Ctrl+M and Ctrl+L itself
 * (`hostBindsKeys`), and run their commands with `runMathCommand`.
 *
 * Leaving a field puts the Lean version of its contents into the text, unless it's left with Esc.
 * Until then it's only in the saved file, which gets `textWithField`.
 * Math that's left unfinished, such as `x +`, stays drawn and can be opened again.
 * Each line of an expression has a field of its own. Enter, Shift+Enter, Backspace and Delete make new lines, and split and join them (`mathLines.ts`).
 * If a key turned a field into plain Lean by mistake, deleting it, or undo, opens the field again as it was (`Turned`).
 *
 * **Positions.** While a changed field is open there are two texts: the editor's (`state.doc`), which still has the old Lean,
 * and the text to save (`textWithField`), which has the field's. Mixing them up gives wrong places only after an open field on
 * a changed line, so it's easily missed.
 * - Everything in the editor is in the editor's text: pieces, `editing`, `typing`, the cursor, clicks and decorations.
 * - Everything to or from the host is in the text to save, as that's what Lean sees: a position asked about, a definition,
 *   the cursor for the infoview (`selectionInText`), and new versions of the file (`incomingChange`).
 * - Convert as a position crosses over, with `toTextWithField` and `fromTextWithField`. For an answer, use the state that the question
 *   was asked in, and drop the answer if the text or the field's Lean has changed since (`leanHover.ts` is an example).
 * - Once the field is closed, as by `selectInText`, the two are the same.
 */
import {
  cursorLineBoundaryBackward,
  cursorLineBoundaryForward,
  history,
  invertedEffects,
  isolateHistory,
  redo,
  selectLineBoundaryBackward,
  selectLineBoundaryForward,
  undo,
} from '@codemirror/commands'
import {
  EditorSelection,
  Facet,
  Prec,
  StateEffect,
  StateField,
  type Text,
  type ChangeSet,
  type EditorState,
  type Extension,
  type Transaction,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  WidgetType,
  keymap,
  showTooltip,
  type DecorationSet,
  type Tooltip,
  type ViewUpdate,
} from '@codemirror/view'
import { MathfieldElement } from 'mathlive'
import { namesWithin } from '../core/fromLatex.ts'
import { tokenize } from '../core/lexer.ts'
import { highlight } from '../core/highlight.ts'
import { findMathPlaces, tryParse } from '../core/scanner.ts'
import { endsInFunction, endsInIntegral } from '../core/tree.ts'
import type { Names } from '../core/scope.ts'
import { renderMath } from '../ui/math.ts'
import { convertEdit, isDrawable, namesForPiece, tidied } from './convertEdit.ts'
import { breakAt, joinAt, lineAfter, ownLine, type TextChange } from './mathLines.ts'
import { minimalChange } from './minimalChange.ts'
import { findNewMath } from './newMath.ts'
import { findPieces, sourceLines, withoutBackticks, type Piece } from './pieces.ts'
import { STATEMENT_SYMBOL, canContinue, endsWithWord, findSlot, isUnfinishedAfter, isValue } from './slot.ts'
import { asLean, commandKey, continuesAbbreviation, continuesName, isOnlyLean, isTextbook, isUnfinished, lastWord, latexOf, startsProof } from './rawLean.ts'
import { carryOnKeys, fieldSymbol, followKeys, noteKey, setTyped, typedText, type Typed } from './typedKeys.ts'
import {
  LEAN_COMMANDS, aroundCursor, caretX, commandBeforeCursor, commandEndsSubscript, completeCommand, endingWord, endsMath, expandAbbreviations, finishCommand, goToEmptyBox, goToJoin, handleTyping, isAfterColon, isInBrackets, isInSubscript, isNested, leaveForRound, leaveOpen, leaveSubscript, leaveUpperBoxes, noteFinished, openAtEnd, readLatex, restoreField, setUpTyping, stateOfField, typeInto, type FieldState,
} from './typing.ts'
import type { Selection } from './host.ts'
import { handleSymbolKey, setUpSymbolList } from './symbolList.ts'
import { lineCommandOf, runLineCommand } from './lineCommands.ts'
import { abbreviationSymbols, replaceAbbreviation } from './abbreviations.ts'
import { finishAbbreviation, typeInText } from './textEditing.ts'

// The fonts come from the page's stylesheet (see ui/math.ts).
MathfieldElement.fontsDirectory = null
MathfieldElement.soundsDirectory = null
// Or a second after typing `2e+1`, it becomes 2 × 10⁺¹, though `e` may be a variable.
MathfieldElement.scientificNotationTemplate = null

const isTall = (latex: string) => latex.includes('\\frac')

class DrawnMath extends WidgetType {
  private readonly latex: string
  private readonly isUnsaved: boolean
  private readonly isInComment: boolean

  constructor({ latex, problem, place }: Piece) {
    super()
    this.latex = latex
    this.isUnsaved = problem !== undefined
    this.isInComment = place === 'comment'
  }

  override eq(other: DrawnMath) {
    return (
      other.latex === this.latex &&
      other.isUnsaved === this.isUnsaved &&
      other.isInComment === this.isInComment
    )
  }

  override toDOM() {
    // MathLive leaves empty boxes invisible outside a field.
    const visible = (this.latex || '\\placeholder{}').replaceAll('\\placeholder{}', '\\square ')
    const el = renderMath(visible, 'span')
    el.classList.toggle('unsaved', this.isUnsaved)
    el.classList.toggle('in-comment', this.isInComment)
    el.classList.toggle('tall', isTall(this.latex))
    return el
  }

  /** Lets the editor's mouse handler see clicks on the math. */
  override ignoreEvent() {
    return false
  }
}

class MathField extends WidgetType {
  private readonly field: MathfieldElement

  constructor(field: MathfieldElement) {
    super()
    this.field = field
  }

  override eq(other: MathField) {
    return other.field === this.field
  }

  override toDOM() {
    // The editor makes a widget's outer element uneditable, which would stop typing in the field.
    const el = document.createElement('span')
    el.append(this.field)
    return el
  }
}

interface Editing {
  piece: Piece
  field: MathfieldElement
  /**
   * What goes in the file in place of the piece, or undefined if the field hasn't been changed. If
   * there's no Lean version of what's in the field, this is from the last time there was one.
   */
  lean?: string
  /** Shows the Lean version of the field's contents. */
  preview?: Tooltip
}

/**
 * A field that a key turned into plain Lean. The key may have been a slip, such as the `"` of `x^"`, so the field comes back once the
 * text is what it was before the key. It's kept until then, even if the cursor leaves the text, as with Enter. It's dropped once the text
 * is drawn, another field opens, or anything else in the file changes.
 */
interface Turned {
  /** What was being edited, with `from` and `to` around what's now the text for it. */
  piece: Piece
  /** What was in the file for it. */
  lean: string | undefined
  field: MathfieldElement
  state: FieldState
  typed: Typed
  /** The text as it was before the key, on each side of the cursor. */
  text: Typed
  /** The Lean from before the field was opened. */
  leanBefore: string
  /** Set once undo has put that back, until the field is open again. */
  isUndone?: boolean
}

interface MathState {
  pieces: Piece[]
  /**
   * The pieces of unfinished expressions. The text of these can't be parsed, or is out of date. It
   * also has finished ones that can't be found in the text until more is typed.
   */
  unfinished: Piece[]
  editing: Editing | null
  /** The expression that the cursor is in, if it's being typed as plain Lean. It's drawn once the cursor leaves it. */
  typing: { from: number; to: number } | null
  /** Set while `typing` is because of a key, not the user's choice (Ctrl+L). */
  turned: Turned | null
  decorations: DecorationSet
}

const setEditing = StateEffect.define<Editing | null>()

/** Switches to typing the math at these positions as plain Lean. */
const setTyping = StateEffect.define<{ from: number; to: number } | null>()

const setTurned = StateEffect.define<Turned>()
/** Undoes that, as part of undoing the change to the text. */
const undoTurned = StateEffect.define<null>()

/** Replaces the whole list of unfinished pieces. Positions are those after the change it comes with. */
const setUnfinished = StateEffect.define<Piece[]>()

/** Whether math in comments is drawn, and whether the Lean of what's being typed is shown: the same in every file. */
let drawsCommentMath = true
let showsPreview = true

/** Finds the math again, as what's drawn has changed. */
const redraw = StateEffect.define<null>()

/** Sets what's drawn. A state made before this has to be given the effect it returns, if any. */
export function setWhatIsDrawn(look: { drawsCommentMath: boolean; showsPreview: boolean }): StateEffect<null> | undefined {
  showsPreview = look.showsPreview
  if (look.drawsCommentMath === drawsCommentMath) return undefined
  drawsCommentMath = look.drawsCommentMath
  return redraw.of(null)
}

/** The pieces found in the text, except where there's an unfinished expression. */
function allPieces(text: string, unfinished: Piece[]): Piece[] {
  const found = findPieces(text, drawsCommentMath)
  const isFound = (u: Piece) => !u.isUnfinished && found.some((p) => p.from === u.from && p.to === u.to)
  const kept = unfinished.filter((u) => !isFound(u))
  const others = found.filter((p) => !kept.some((u) => p.expression <= u.to && u.expression <= p.to))
  return [...others, ...kept].sort((a, b) => a.from - b.from)
}

/**
 * Whether a change affects a piece's expression, which ends at `to`. Adding a space or a closing
 * bracket next to it doesn't, and nor does anything next to the backticks in a comment, or to math with no
 * Lean version, which would be lost. Nor do blank lines between `lines`, the expression's own, so that one can be added there.
 */
function alters(doc: Text, changes: ChangeSet, { expression: from, place, problem }: Piece, to: number, lines: Piece[] = []): boolean {
  let isAltered = false
  const isBlankLine = (start: number, end: number, text: string) =>
    lines.some((line, i) => {
      const next = lines[i + 1]
      if (!next || start < line.to || end > next.from) return false
      const gap = doc.sliceString(line.to, start) + text + doc.sliceString(end, next.from)
      return gap.trim() === '' && gap.includes('\n')
    })
  changes.iterChanges((start, end, _newStart, _newEnd, inserted) => {
    const text = inserted.toString()
    if (isBlankLine(start, end, text)) return
    if (start < to && end > from) isAltered = true
    else if (place === 'comment' || problem !== undefined) return
    else if (start === to && /^[^\s)}]/.test(text)) isAltered = true
    else if (end === from && /\S$/.test(text)) isAltered = true
  })
  return isAltered
}

/** Follows unfinished expressions through a change, leaving out any that it alters. */
function mapUnfinished(doc: Text, unfinished: Piece[], changes: ChangeSet): Piece[] {
  const isAltered = (p: Piece) => alters(doc, changes, p, endOfExpression(unfinished, p), linesOf(unfinished, p))
  return unfinished
    .filter((p) => !isAltered(p))
    .map((p) => mapPiece(p, changes))
}

/** Moves a piece along with the text around it. */
function mapPiece(piece: Piece, changes: ChangeSet): Piece {
  // Math that isn't in the text stays in front of what's typed next to it.
  const side = piece.from === piece.to ? -1 : 1
  return {
    ...piece,
    from: changes.mapPos(piece.from, side),
    to: changes.mapPos(piece.to, -1),
    expression: changes.mapPos(piece.expression, piece.expression === piece.from ? side : 1),
  }
}

const isSamePlace = (a: Piece, b: Piece | undefined) => a.from === b?.from && a.to === b.to

const withDecorations = ({ pieces, unfinished, editing, typing, turned }: Omit<MathState, 'decorations'>): MathState => ({
  pieces,
  unfinished,
  editing,
  typing,
  turned,
  decorations: Decoration.set(
    [...pieces.filter((piece) => !isSamePlace(piece, editing?.piece)), ...(editing ? [editing.piece] : [])].map((piece) => {
      const widget = piece === editing?.piece ? new MathField(editing.field) : new DrawnMath(piece)
      return piece.from === piece.to
        ? Decoration.widget({ widget, side: -1 }).range(piece.from)
        : Decoration.replace({ widget }).range(piece.from, piece.to)
    }),
    true,
  ),
})

/**
 * Whether this math ends with a `fun` that has no brackets in the Lean. It's drawn with them, so typing after what's drawn
 * would be outside them, though in Lean it's more of the function.
 */
function isOpenFunction(lean: string): boolean {
  const e = lean.includes('fun') ? tryParse(tokenize(lean)) : ''
  return typeof e !== 'string' && endsInFunction(e)
}

/**
 * Whether what's typed after this math as text may be more of its last part: a `fun`, or an integral. If the integral has been drawn,
 * what's typed after its dx is outside it, so this is only for math that's being typed as Lean.
 */
function isOpenAsText(lean: string): boolean {
  const e = lean.includes('∫') ? tryParse(tokenize(lean)) : ''
  return (typeof e !== 'string' && endsInIntegral(e)) || isOpenFunction(lean)
}

/** The expression that's being typed as text after `tr`, given all the math in the new text. */
function findTyping(math: MathState, tr: Transaction, pieces: Piece[]): MathState['typing'] {
  const { head } = tr.newSelection.main
  const isTouching = (from: number, to: number) => from <= head && head <= to
  for (const effect of tr.effects) if (effect.is(setTyping)) return effect.value
  const old = math.typing && {
    from: tr.changes.mapPos(math.typing.from, -1),
    to: tr.changes.mapPos(math.typing.to, 1),
  }
  const isStillInside = old && isTouching(old.from, old.to)
  if (!tr.isUserEvent('input') && !tr.isUserEvent('delete')) return isStillInside ? old : null
  if (isStillInside) {
    const piece = pieces.find((p) => old.from <= p.expression && p.expression <= old.to)
    if (piece) {
      const to = endOfExpression(pieces, piece)
      if (to < head && /^[ \t]+$/.test(tr.newDoc.sliceString(to, head))) {
        const lean = tr.newDoc.sliceString(piece.expression, to)
        // A space that's typed ends it, but not one that's left after deleting. Nor after a misspelt `\nd`, which Lean would read as a set difference.
        if (tr.isUserEvent('delete') || isOpenAsText(lean) || /(^|\s)\\[a-zA-Z]+$/.test(lean)) return { from: piece.expression, to: head }
      }
      return isTouching(piece.expression, to) ? { from: piece.expression, to } : null
    }
    // Enter ends it, and so does deleting all of it, so that math can be started again.
    return tr.newDoc.lines > tr.startState.doc.lines || old.from === old.to ? null : old
  }
  for (const { expression: from, ...piece } of pieces) {
    const to = endOfExpression(pieces, { expression: from, ...piece })
    if (!isTouching(from, to)) continue
    // Math that was already drawn stays that way when there's typing next to it.
    const wasDrawn = math.pieces.some(
      (p) =>
        tr.changes.mapPos(p.expression, 1) === from &&
        !alters(tr.startState.doc, tr.changes, p, endOfExpression(math.pieces, p), linesOf(math.pieces, p)),
    )
    if (!wasDrawn) return { from, to }
  }
  return null
}

/** Follows a field that turned into Lean. */
function findTurned({ turned }: MathState, tr: Transaction, typing: MathState['typing'], pieces: Piece[]): Turned | null {
  if (turned && tr.docChanged) {
    const { piece } = turned
    let isElsewhere = false
    tr.changes.iterChanges((start, end) => void (isElsewhere ||= start < piece.from || end > piece.to))
    if (isElsewhere && !typing) return null
    const [from, to, expression] = [tr.changes.mapPos(piece.from, -1), tr.changes.mapPos(piece.to, 1), tr.changes.mapPos(piece.expression, -1)]
    turned = { ...turned, piece: { ...piece, from, to, expression } }
  }
  for (const effect of tr.effects) {
    if (effect.is(setTurned)) turned = effect.value
    else if (effect.is(undoTurned) && turned) turned = { ...turned, isUndone: true }
    else if (effect.is(setEditing) && effect.value) turned = null
  }
  // Undo may go through steps that are drawn on the way back, as `\l` is before it becomes ←.
  if (!turned || typing || turned.isUndone || tr.isUserEvent('undo') || isBeforeTurn(tr.newDoc, tr.newSelection, turned)) return turned
  const { from, to } = turned.piece
  return pieces.some((p) => p.from <= to && from <= p.to) ? null : turned
}

/** Whether the text is again as it was before the key that turned a field into Lean. */
function isBeforeTurn(doc: Text, { main }: EditorSelection, { piece: { from, to }, text: { before, after }, isUndone }: Turned): boolean {
  return !isUndone && main.empty && main.head === from + before.length && doc.sliceString(from, to) === before + after
}

export const mathState = StateField.define<MathState>({
  create: (state) =>
    withDecorations({ pieces: findPieces(state.doc.toString(), drawsCommentMath), unfinished: [], editing: null, typing: null, turned: null }),
  update(math, tr) {
    let { pieces, unfinished, editing, typing } = math
    if (tr.docChanged) unfinished = mapUnfinished(tr.startState.doc, unfinished, tr.changes)
    for (const effect of tr.effects) if (effect.is(setUnfinished)) unfinished = effect.value
    const isSwitching = !tr.docChanged && findTyping(math, tr, [])?.from !== typing?.from
    const isRedrawn = tr.effects.some((effect) => effect.is(redraw))
    if (tr.docChanged || unfinished !== math.unfinished || isSwitching || isRedrawn) {
      const all = allPieces(tr.newDoc.toString(), unfinished)
      typing = findTyping(math, tr, all)
      pieces = typing ? all.filter((p) => p.to < typing!.from || typing!.to < p.expression) : all
      if (editing) {
        // Carry on editing if the file changed elsewhere, but not if this piece changed.
        const moved = mapPiece(editing.piece, tr.changes)
        const { from, latex } = moved
        // Text that's being entered as math for the first time isn't one of the pieces.
        const isInText = math.pieces.some((p) => isSamePlace(p, editing!.piece)) && from < moved.to
        const piece = isInText
          ? pieces.find((p) => isSamePlace(p, moved) && p.latex === latex)
          : alters(tr.startState.doc, tr.changes, { ...editing.piece, expression: editing.piece.from }, editing.piece.to) ? undefined : moved
        const { preview } = editing
        editing = piece ? { ...editing, piece, ...(preview && { preview: { ...preview, pos: from } }) } : null
      }
    }
    for (const effect of tr.effects) if (effect.is(setEditing)) editing = effect.value
    const turned = findTurned(math, tr, typing, pieces)
    return pieces === math.pieces && editing === math.editing && turned === math.turned ? math : withDecorations({ pieces, unfinished, editing, typing, turned })
  },
  provide: (field) => [
    EditorView.decorations.from(field, (math) => math.decorations),
    showTooltip.from(field, (math) => math.editing?.preview ?? null),
    EditorView.atomicRanges.of((view) => view.state.field(field).decorations),
  ],
})

/** Where the cursor goes in a field when it opens. */
type Entry = 'start' | 'end' | { x: number; y: number }

/** Any field that's already open has to be dealt with first, using keepChanges. `earlier` is a field to carry on with. */
function startEditing(view: EditorView, piece: Piece, entry: Entry, earlier?: Turned) {
  if (view.state.readOnly) return
  const field = createField(view, piece.latex)
  view.dispatch({
    effects: [
      setEditing.of({ piece, field, ...(earlier?.lean !== undefined && { lean: earlier.lean }) }),
      ...(earlier ? [setTyping.of(null)] : []),
      ...(typeof entry === 'string' ? [EditorView.scrollIntoView(piece.from)] : []),
    ],
    selection: { anchor: piece.from },
  })
  // The rest needs the field to be on the page, which dispatch has just done. Focusing also draws
  // its contents, so that has to come before finding a position from coordinates.
  field.menuItems = []
  setUpTyping(field)
  setUpSymbolList(field, { canBecomeLean: piece.place !== 'comment', finishAs: (name) => finishName(view, field, 'Enter', name) })
  // MathLive's own shortcuts with Ctrl, such as Ctrl+6 for an exponent, would keep a key from a command it's been given to
  // in the host. Those for moving, deleting and selecting aren't only for math, and stay. So do those with Alt, which type symbols.
  if (view.state.facet(hostBindsKeys)) {
    field.keybindings = field.keybindings.filter(({ key, ifMode }) => ifMode !== 'math' || !/\b(ctrl|cmd)\+/.test(key))
  }
  field.focus()
  // MathLive waits 60 ms before taking the keyboard focus. Keys pressed in that time would be lost.
  field.shadowRoot?.querySelector<HTMLElement>('[part=keyboard-sink]')?.focus({ preventScroll: true })
  if (entry === 'start') field.position = 0
  else if (entry === 'end') field.position = field.lastOffset
  else field.position = Math.max(0, field.getOffsetFromPoint(entry.x, entry.y))

  // MathLive may write the same math differently, so changes are judged against its own version.
  // Text that's being turned into math has to be kept even if it isn't changed any more.
  originals.set(field, piece.isConversion ? null : readLatex(field))
  followKeys(field, () => leanAtCursor(view, field))
  if (earlier) {
    restoreField(field, earlier.state)
    originals.set(field, originals.get(earlier.field) ?? null)
    field.classList.toggle('tall', isTall(field.value))
    carryOnKeys(field, earlier.field, earlier.typed)
  }
  showPreview(view)
}

/** Opens a field that turned into Lean again, if undo has just put back the text it had. */
function reopenField(view: EditorView) {
  const { turned } = view.state.field(mathState)
  if (turned?.isUndone) startEditing(view, turned.piece, 'end', turned)
}

function undoInText(view: EditorView): boolean {
  const isDone = undo(view)
  reopenField(view)
  return isDone
}

/**
 * Spells and spaces the math at `from` as math is, once it's drawn, as it was typed as math until a key turned it into Lean. It's
 * part of the same undo step as the typing: a step of its own would seem to do nothing.
 */
function tidyTurned(view: EditorView, from: number, leanBefore: string) {
  const { pieces, editing } = view.state.field(mathState)
  const piece = pieces.find((p) => p.from === from && !p.place && p.problem === undefined)
  if (editing || !piece) return
  const { to } = piece
  const insert = tidied(view.state.doc.toString(), { ...piece, leanBefore }, endOfExpression(pieces, piece))
  if (insert === view.state.sliceDoc(from, to)) return
  const moved = (pos: number) => (pos >= to ? pos + insert.length - (to - from) : Math.min(pos, from + insert.length))
  const { anchor, head } = view.state.selection.main
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: moved(anchor), head: moved(head) },
    effects: setTyping.of(null),
    // CodeMirror always adds this kind of change to the last undo step.
    userEvent: 'input.type.compose',
  })
}

/** Deals with a field that turned into Lean, once its key has been deleted, or the Lean has been drawn. */
const followTurned = EditorView.updateListener.of(({ view, startState, state, changes, transactions }) => {
  const { turned: old } = startState.field(mathState)
  const { turned, editing } = state.field(mathState)
  const isTyping = (tr: Transaction) => !tr.docChanged || tr.isUserEvent('input') || tr.isUserEvent('delete')
  // The editor can't be changed until it's finished with this update.
  if (turned && transactions.some((tr) => tr.isUserEvent('delete')) && isBeforeTurn(state.doc, state.selection, turned)) {
    queueMicrotask(() => {
      const now = view.state.field(mathState).turned
      if (!now || !isBeforeTurn(view.state.doc, view.state.selection, now)) return
      const isTurned = () => view.state.field(mathState).turned?.isUndone === undefined && view.state.field(mathState).turned !== null
      // Going back through the undo steps leaves none for the slip.
      while (isTurned() && undo(view));
      reopenField(view)
    })
  } else if (old && !old.isUndone && !turned && !editing && transactions.every(isTyping)) {
    const from = changes.mapPos(old.piece.from, -1)
    queueMicrotask(() => tidyTurned(view, from, old.leanBefore))
  }
})

/** What each field held when it was opened. */
const originals = new WeakMap<MathfieldElement, string | null>()

export const endOfExpression = (pieces: Piece[], { expression, to }: Piece) =>
  Math.max(to, pieces.findLast((p) => p.expression === expression)?.to ?? 0)

/** The lines of a piece's expression, in order. */
const linesOf = (pieces: Piece[], { expression }: Piece) => pieces.filter((p) => p.expression === expression)

/** Shows the Lean version of the field's contents underneath it, and `note`, until the field changes. */
function showPreview(view: EditorView, note?: string) {
  const { pieces, editing } = view.state.field(mathState)
  if (!editing) return
  const { piece, field } = editing
  const doc = view.state.doc.toString()
  // Math that hasn't been changed shows the Lean exactly as it is in the text.
  const latex = readLatex(field)
  const isUntouched = latex === originals.get(field) && piece.problem === undefined
  if (latex.trim() === '') {
    const { preview: _, lean: _lean, ...rest } = editing
    view.dispatch({ effects: setEditing.of(latex === originals.get(field) ? rest : { ...rest, lean: '' }) })
    return
  }
  const { lean, text, problem } = isUntouched
    ? { lean: doc.slice(piece.from, piece.to), text: doc, problem: null }
    : convertEdit(doc, piece, endOfExpression(pieces, piece), latex)
  const dom = document.createElement('div')
  const ticks = piece.place === 'comment' ? 1 : 0
  if (lean !== null && showsPreview) dom.append(drawSource(text, piece.from + ticks, piece.from + lean.length - ticks))
  if (problem !== null) dom.append(drawProblem(problem))
  if (note) dom.append(drawNote(note, 'unsaved-note'))
  const inFile = isUntouched ? undefined : (lean ?? editing.lean)
  // By default it would go under the line of text, and cover the bottom of a fraction.
  const getCoords = () => field.getBoundingClientRect()
  const preview = { pos: piece.from, create: () => ({ dom, getCoords, offset: { x: 0, y: 6 } }) }
  const { lean: _, preview: _preview, ...rest } = editing
  view.dispatch({ effects: setEditing.of({ ...rest, ...(dom.hasChildNodes() && { preview }), ...(inFile !== undefined && { lean: inFile }) }) })
}

function drawNote(text: string, className: string): HTMLElement {
  const el = document.createElement('div')
  el.className = className
  el.textContent = text
  return el
}

export const drawProblem = (problem: string) => drawNote(`Not saved yet: ${problem}`, 'unsaved-note')

/**
 * Closes the open field, if there is one, and puts the Lean version of its contents in the text.
 * Returns the change to the text, for updating positions from before it.
 */
function keepChanges(view: EditorView): ChangeSet {
  const { pieces, unfinished, editing } = view.state.field(mathState)
  const none = view.state.changes()
  if (!editing) return none
  const { piece, field } = editing
  const latex = readLatex(field)
  if (latex === originals.get(field)) {
    view.dispatch({ effects: setEditing.of(null) })
    return none
  }

  const end = endOfExpression(pieces, piece)
  const { lean, text, problem, isFinished: isEditFinished } = convertEdit(view.state.doc.toString(), piece, end, latex)
  // What isn't drawn stays as it was typed.
  const typed = problem !== null && !isUnfinished(problem) && piece.place !== 'comment' ? typedText(field) : null
  const raw = typed && !isTextbook(typed.before + typed.after) && asLean(typed, null)
  // Without a Lean version, the text gets what was last saved from the field.
  const insert = raw ? (raw.before + raw.after).trim() : (lean ?? editing.lean)
  const changes =
    insert === undefined || insert === view.state.sliceDoc(piece.from, piece.to)
      ? none
      : view.state.changes({ from: piece.from, to: piece.to, insert })
  const otherLines = pieces.filter((p) => p.expression === piece.expression && !isSamePlace(p, piece))
  const isFinished = isEditFinished && !otherLines.some((p) => p.problem !== undefined)
  const { problem: _, ...rest } = piece
  const edited = { ...rest, latex, ...(problem !== null && { problem }) }
  const lines = (lean === '' ? otherLines : [...otherLines, edited])
    .map((p) => ({
      ...p,
      from: changes.mapPos(p.from, -1),
      to: changes.mapPos(p.to, 1),
      isUnfinished: !isFinished,
    }))
    .sort((a, b) => a.from - b.from)
  // The first line may have been deleted.
  const allLines = lines.map((p) => ({ ...p, expression: lines[0]!.from }))
  // Finished math is normally found in the text, unless what should come after it is missing.
  // Types, and statements such as `Even n`, are found but aren't drawn.
  const isFound = piece.place ? isFinished || (piece.place === 'code' && lean !== null) : isFinished && findMathPlaces(text, 'all').some((r) => r.isRead && r.start === allLines[0]?.from && r.end === allLines.at(-1)?.to)
  const others = mapUnfinished(
    view.state.doc,
    unfinished.filter((p) => p.expression !== piece.expression),
    changes,
  )
  const nowUnfinished = isFound || raw ? others : [...others, ...allLines]
  // Without this check, undo would have steps that do nothing.
  const isSame = changes.empty && nowUnfinished.length === 0 && unfinished.length === 0
  view.dispatch({
    changes,
    effects: [setEditing.of(null), ...(isSame ? [] : [setUnfinished.of(nowUnfinished)])],
    annotations: isolateHistory.of('full'),
  })
  return changes
}

const hasMod = (event: KeyboardEvent) => (event.ctrlKey || event.metaKey) && !event.altKey
const isUndoKey = (event: KeyboardEvent) => hasMod(event) && !event.shiftKey && event.key.toLowerCase() === 'z'
const isRedoKey = (event: KeyboardEvent) =>
  hasMod(event) && (event.key.toLowerCase() === 'y' || (event.shiftKey && event.key.toLowerCase() === 'z'))

function createField(view: EditorView, latex: string): MathfieldElement {
  const field = new MathfieldElement({ mathVirtualKeyboardPolicy: 'manual' })
  field.className = 'math-field'
  field.classList.toggle('tall', isTall(latex))
  field.value = latex

  const editing = () => {
    const current = view.state.field(mathState).editing
    return current?.field === field ? current : null
  }

  field.addEventListener(
    'keydown',
    (event) => {
      if (isCommandKey(event) && view.state.facet(hostBindsKeys)) {
        event.preventDefault()
        return
      }
      // A line command finishes the math, then acts on its line: here, or in the host, which binds its key.
      const lineCommand = lineCommandOf(event)
      if (lineCommand) {
        event.preventDefault()
        if (view.state.facet(hostBindsKeys)) return
        event.stopPropagation()
        runLineCommand(view, lineCommand)
        return
      }
      const isUndo = isUndoKey(event)
      if (isUndo || isRedoKey(event)) {
        // The field has its own undo. Past the ends of that, these keys act on the whole file.
        if (readLatex(field) !== originals.get(field) || (isUndo ? field.canUndo() : field.canRedo())) return
        event.preventDefault()
        event.stopPropagation()
        const current = editing()
        if (!current) return
        stopEditing(view, current.piece.from)
        ;(isUndo ? undo : redo)(view)
        return
      }
      // The key is noted only if the field gets it. One that ends the math isn't part of it.
      const isTaken = () => {
        if (handleSymbolKey(field, event) || becomesLean(view, field, event) || endField(view, field, event)) return true
        noteKey(field, event.altKey !== event.ctrlKey || event.metaKey ? 'command' : event.key)
        return handleTyping(field, event, () => namesInField(view))
      }
      if (isTaken()) {
        event.preventDefault()
        event.stopPropagation()
        return
      }
      // With Ctrl, Enter is for a command, such as the infoview's Ctrl+Shift+Enter.
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && view.state.facet(hostBindsKeys)) return
      // While a \command is being typed, these keys finish it.
      if ((event.key !== 'Enter' && event.key !== 'Escape') || field.mode === 'latex') return
      event.preventDefault()
      event.stopPropagation()
      const current = editing()
      if (!current) return
      if (event.key === 'Enter' && !event.altKey && (event.shiftKey ? splitLine(view, field) : startNextLine(view, field))) return
      const { to } = current.piece
      stopEditing(view, event.key === 'Enter' ? keepChanges(view).mapPos(to, 1) : to)
    },
    { capture: true },
  )

  field.addEventListener('input', () => {
    field.classList.toggle('tall', isTall(field.value))
    if (editing()) showPreview(view)
  })

  field.addEventListener('move-out', (event) => {
    event.preventDefault()
    const { direction } = event.detail
    // MathLive is still using the field at this point, so let it finish before removing it.
    queueMicrotask(() => {
      const current = editing()
      if (!current) return
      const { from, to, expression } = current.piece
      const x = caretX(field)
      const newTo = keepChanges(view).mapPos(to, 1)
      if (direction === 'forward') stopEditing(view, newTo)
      else if (direction === 'backward') stopEditing(view, from)
      else {
        const step = direction === 'upward' ? -1 : 1
        if (!moveToLine(view, from, step, x, expression)) stopEditing(view, step < 0 ? from : newTo)
      }
    })
  })

  // Clicking away. This waits for the click to be dealt with, as that may open another field.
  field.addEventListener('blur', () =>
    queueMicrotask(() => {
      // Switching to another window isn't leaving the field.
      if (!document.hasFocus() || document.activeElement === field || !editing()) return
      keepChanges(view)
    }),
  )
  return field
}

/** Whether `pos` is in drawn math, which has its own tooltip and its own clicks. */
export const isInDrawnMath = (state: EditorState, pos: number): boolean =>
  state.field(mathState).pieces.some((p) => p.from <= pos && pos <= p.to)

/** Whether there's an open field with changes that haven't been put in the text. */
const isFieldChanged = ({ editing }: MathState) =>
  editing !== null && readLatex(editing.field) !== originals.get(editing.field)

/** The text with the contents of the open field in it, which is what gets saved. */
export function textWithField(state: EditorState): string {
  const doc = state.doc.toString()
  const { editing } = state.field(mathState)
  if (editing?.lean === undefined) return doc
  return doc.slice(0, editing.piece.from) + editing.lean + doc.slice(editing.piece.to)
}

/**
 * A position in the editor's text as a position in the text `textWithField` gives, and back. Positions
 * after an open field move by how much longer its math's Lean is than the text it replaces. Positions in
 * the field itself go to its start.
 */
export function toTextWithField(state: EditorState, pos: number): number {
  const { editing } = state.field(mathState)
  if (editing?.lean === undefined || pos <= editing.piece.from) return pos
  if (pos < editing.piece.to) return editing.piece.from
  return pos + editing.lean.length - (editing.piece.to - editing.piece.from)
}

export function fromTextWithField(state: EditorState, pos: number): number {
  const { editing } = state.field(mathState)
  if (editing?.lean === undefined || pos <= editing.piece.from) return pos
  const end = editing.piece.from + editing.lean.length
  if (pos < end) return editing.piece.from
  return pos - editing.lean.length + (editing.piece.to - editing.piece.from)
}

/**
 * The cursor or selection in the text `textWithField` gives. In an open field, it's the end of the
 * field's math: what has been typed so far, as if typing it as text.
 */
export function selectionInText(state: EditorState): Selection {
  const { editing } = state.field(mathState)
  if (editing) {
    const end = editing.lean === undefined ? editing.piece.to : editing.piece.from + editing.lean.length
    return { anchor: end, head: end, math: { from: editing.piece.from, to: end } }
  }
  const { anchor, head } = state.selection.main
  return { anchor, head }
}

/**
 * Puts the cursor at `pos`, or selects `pos` to `to`, with positions in the text `textWithField` gives.
 * An open field is left first, keeping its changes, which puts that text in the editor.
 */
export function selectInText(view: EditorView, pos: number, to = pos, isCentred = false) {
  keepChanges(view)
  const length = view.state.doc.length
  const selection = EditorSelection.range(Math.min(pos, length), Math.min(to, length))
  // As VS Code does for a definition: in the middle of the window, unless it's in view already.
  const scroll = isCentred && !isInView(view, selection.from, selection.to) ? EditorView.scrollIntoView(selection, { y: 'center' }) : null
  view.dispatch({
    effects: [setEditing.of(null), ...(scroll ? [scroll] : [])],
    selection,
    scrollIntoView: !scroll,
  })
  view.focus()
}

/** Closes the open field, if there is one, keeping its changes, which puts its math's Lean in the text. */
export const closeField = (view: EditorView) => void keepChanges(view)

/** Finishes the math being typed, if any, as Enter does: its changes kept, and the cursor just after it. */
export function finishField(view: EditorView) {
  const current = view.state.field(mathState).editing
  if (current) stopEditing(view, keepChanges(view).mapPos(current.piece.to, 1))
}

/** Whether the text from `from` to `to` is all in view, in the window. */
export function isInView(view: EditorView, from: number, to: number) {
  const [start, end] = [view.coordsAtPos(from, 1), view.coordsAtPos(to, -1)]
  const window = view.scrollDOM.getBoundingClientRect()
  return start !== null && end !== null && start.top >= window.top && end.bottom <= window.bottom
}

/** Whether an update changes what `textWithField` gives. */
export const changesSavedText = ({ docChanged, startState, state }: ViewUpdate): boolean =>
  docChanged || startState.field(mathState).editing?.lean !== state.field(mathState).editing?.lean

/** How the text differs from a new version of the file, with positions in the text as it is without the open field's changes. */
function findIncoming(state: EditorState, newText: string) {
  const change = minimalChange(textWithField(state), newText)
  if (!change) return null
  const { editing, pieces } = state.field(mathState)
  if (!editing) return { change, isInField: false }
  const { piece, lean } = editing
  const added = lean === undefined ? 0 : lean.length - (piece.to - piece.from)
  if (change.to < piece.expression) return { change, isInField: false }
  if (change.from <= endOfExpression(pieces, piece) + added) return { change, isInField: true }
  return { change: { ...change, from: change.from - added, to: change.to - added }, isInField: false }
}

/** The transaction that brings in a new version of the file. An open field is kept if its math is still the same. */
export function incomingChange(state: EditorState, newText: string): { changes: ChangeSet; effects: StateEffect<unknown>[] } | null {
  const incoming = findIncoming(state, newText)
  if (!incoming) return null
  if (!incoming.isInField || state.field(mathState).editing?.lean === undefined) {
    return { changes: state.changes(incoming.change), effects: [] }
  }
  return {
    changes: state.changes(minimalChange(state.doc.toString(), newText) ?? []),
    effects: [setEditing.of(null)],
  }
}

/** Keeps what's in the open field and closes it, if anything in it was changed. */
function leaveChangedField(view: EditorView) {
  const math = view.state.field(mathState, false)
  if (!math?.editing || !isFieldChanged(math)) return
  const { to } = math.editing.piece
  stopEditing(view, keepChanges(view).mapPos(to, 1))
}

/** The same, but only if a change that's about to come in would replace the math in the field. */
export function keepFieldIfReplaced(view: EditorView, newText: string) {
  if (findIncoming(view.state, newText)?.isInField) leaveChangedField(view)
}

/** The names that can be used in the field, with those that its own math binds, which aren't in the file yet. */
function namesInField(view: EditorView): Names {
  const { pieces, editing } = view.state.field(mathState)
  if (!editing) return new Map()
  const { piece, field } = editing
  return namesWithin(readLatex(field), namesForPiece(view.state.doc.toString(), piece, endOfExpression(pieces, piece)))
}

const isModKey = (letter: string) => (event: KeyboardEvent) =>
  hasMod(event) && !event.shiftKey && event.key.toLowerCase() === letter
const isLeanKey = isModKey('l')
const isMathKey = isModKey('m')
const isFindKey = isModKey('f')
const isReplaceKey = isModKey('h')
export const isQuickFixKey = isModKey('.')

/**
 * Ctrl+A (Cmd+A), which a text box of ours has to deal with itself. VS Code would do it again a moment later,
 * selecting what's been typed since, which the next key would replace.
 */
export const isSelectAllKey = isModKey('a')

/** Go Back's and Go Forward's keys: Alt+← and Alt+→, or as VS Code has them on a Mac and Linux. */
function isJumpKey(event: KeyboardEvent): boolean {
  const { ctrlKey, altKey, shiftKey, metaKey, code } = event
  if (metaKey) return false
  if (navigator.platform.startsWith('Mac')) return code === 'Minus' && ctrlKey && !altKey
  if (navigator.platform.startsWith('Linux')) return code === 'Minus' && ctrlKey && altKey !== shiftKey
  return (event.key === 'ArrowLeft' || event.key === 'ArrowRight') && altKey && !ctrlKey && !shiftKey
}

/**
 * The default keys of the page's own commands (`PageCommand`) that the text or a math field would otherwise use:
 * Ctrl+M, Ctrl+L, Ctrl+F, Ctrl+H and Ctrl+. (Cmd on a Mac), and Go Back's and Go Forward's.
 */
export const isCommandKey = (event: KeyboardEvent) =>
  isMathKey(event) || isLeanKey(event) || isFindKey(event) || isReplaceKey(event) || isQuickFixKey(event) || isJumpKey(event)

/**
 * The host binds the keys of the page's commands itself, and runs them with `Page.run`. Those keys are then
 * marked as dealt with (`preventDefault`), so that neither the text nor a math field (MathLive) uses them,
 * but they're still passed on to the host.
 */
export const hostBindsKeys = Facet.define<boolean, boolean>({ combine: (values) => values.some((v) => v) })

/** Runs one of the math's own commands, as for its key. */
export const runMathCommand = (view: EditorView, command: 'editAsMath' | 'editAsLean'): boolean =>
  command === 'editAsMath' ? editAsMath(view) : editAsLean(view)

/** Whether it's a value by itself: what `use` is given, in `⟨…⟩`, or after `set x :=`. */
const isByItself = (view: EditorView, piece: Piece): boolean =>
  !piece.place && isValue(view.state.doc.toString(), piece.expression, endOfExpression(view.state.field(mathState).pieces, piece))

/** Deals with keys that finish with a field and carry on in the text. Returns false for any others. */
function endField(view: EditorView, field: MathfieldElement, event: KeyboardEvent): boolean {
  const { editing, pieces } = view.state.field(mathState)
  if (editing?.field !== field) return false
  const { piece } = editing
  const { key } = event
  const latex = readLatex(field)
  if (isLeanKey(event)) {
    editAsLean(view)
    return true
  }
  // It's already math. The default would be one of MathLive's or the browser's own commands.
  if (isMathKey(event)) return true
  if (event.altKey !== event.ctrlKey || event.metaKey) return false
  finishCommand(field, key)
  leaveSubscript(field, key)

  if (key === 'Home' || key === 'End') {
    // The first press goes to the end of the math, and the next one to the end of the line.
    const isEnd = key === 'End'
    if (event.ctrlKey || !field.selectionIsCollapsed || field.mode !== 'math') return false
    if (field.position !== (isEnd ? field.lastOffset : 0)) return false
    const end = keepChanges(view).mapPos(piece.to, 1)
    stopEditing(view, isEnd ? end : piece.from)
    if (isEnd) (event.shiftKey ? selectLineBoundaryForward : cursorLineBoundaryForward)(view)
    else (event.shiftKey ? selectLineBoundaryBackward : cursorLineBoundaryBackward)(view)
    return true
  }
  if (key === 'Backspace' || key === 'Delete') {
    const isBackspace = key === 'Backspace'
    if (!field.selectionIsCollapsed || field.mode !== 'math') return false
    // At the end of the field, the key is for the text beyond it. This deletes the field if it's empty.
    if (field.position !== (isBackspace ? 0 : field.lastOffset)) return false
    if (joinLines(view, field, isBackspace)) return true
    const end = keepChanges(view).mapPos(piece.to, 1)
    stopEditing(view, isBackspace ? piece.from : end)
    return true
  }
  if (latex === '-' && key === '-' && !piece.place && !typedText(field)?.before.endsWith(' ')) {
    // This is a comment, not math. `- -a` is math.
    const to = piece.from === piece.to ? piece.to : endOfExpression(pieces, piece)
    if (piece.from !== to) return false
    stopEditing(view, to)
    typeText(view, '--')
    return true
  }
  if (key === '=' && !piece.place && isAfterColon(field)) {
    field.executeCommand('deleteBackward')
    stopEditing(view, keepChanges(view).mapPos(piece.to, 1))
    typeAssign(view)
    alreadyTyped = { pos: view.state.selection.main.head, rest: ' ' }
    return true
  }
  const ending = piece.place ? null : endingWord(field, key, () => namesInField(view))
  if (ending) {
    const { lean, text } = convertEdit(view.state.doc.toString(), piece, endOfExpression(pieces, piece), ending.latex)
    if (lean && endsWithWord(text, piece.from + lean.length, ending.word)) {
      field.setValue(ending.latex, { silenceNotifications: true })
      stopEditing(view, keepChanges(view).mapPos(piece.to, 1))
      // Enter only finishes the math, as it does without the word.
      typeText(view, ` ${ending.word}${key === 'Enter' ? '' : key === ' ' ? ' ' : ` ${key}`}`)
      return true
    }
  }
  const isValueEnd = /^[,;]$/.test(key) && isByItself(view, piece)
  if (key.length !== 1 || !endsMath(field, key, view.state.sliceDoc(piece.expression, piece.from), piece.place, isValueEnd)) return false
  if (key === ':' && !piece.place && typedText(field)) {
    // After something that isn't finished, as in `∑' n : ℕ`, it can't be the start of `:=`.
    const { problem, isFinished } = convertEdit(view.state.doc.toString(), piece, endOfExpression(pieces, piece), latex)
    if (problem !== null || !isFinished) {
      const lean = asLean(typedText(field)!, leanAtCursor(view, field))
      // After these, a name can come first. It's as it was typed, as the Lean of `ab` may be `a * b`.
      const isWord = /(?<![\p{L}\p{N}_.])(by_cases!?|suffices|wlog|if)\s+$/u.test(view.state.sliceDoc(view.state.doc.lineAt(piece.from).from, piece.from))
      if (!isPlainName(isWord ? typedText(field)!.before : lean.before) || /^\s*(have|let)I?\s*$/.test(lean.before)) return editAsLean(view, { ...lean, before: `${lean.before}:` }, turnedFrom(view, field, lean))
    }
  }
  const typed = key === ':' && !piece.place ? typedText(field) : null
  if (typed && isPlainName(typed.before) && /(?<![\p{L}\p{N}_.])(by_cases!?|suffices|wlog|if)\s+$/u.test(view.state.sliceDoc(view.state.doc.lineAt(piece.from).from, piece.from))) {
    // A name for it, even if its letters are all variables, as in `by_cases nk : n = k`.
    editAsLean(view, { before: typed.before.trim(), after: '' })
    view.dispatch({ effects: setTyping.of(null) })
    typeText(view, ' : ')
    alreadyTyped = { pos: view.state.selection.main.head, rest: ' ' }
    return true
  }
  const raw = typed && asLean(typed, leanAtCursor(view, field))
  stopEditing(view, keepChanges(view).mapPos(piece.to, 1))
  // After `by_cases`, what looked like math was the name for it.
  const isName = key === ':' && /(?<![\p{L}\p{N}_.])(by_cases!?|suffices|wlog|if)\s+[\p{L}_][\p{L}\p{N}_'₀-₉]*$/u.test(lineBefore(view))
  if (isName) {
    typeText(view, ' : ')
    alreadyTyped = { pos: view.state.selection.main.head, rest: ' ' }
  } else if (key === ':' && !piece.place) {
    typeAssign(view)
    if (raw && alreadyTyped) alreadyTyped.math = { from: piece.from, expression: piece.expression, text: raw.before + raw.after }
  }
  // Leaving the field has already put in the closing backtick.
  else if (key === '`' && piece.place === 'comment') return true
  else if (view.state.sliceDoc(view.state.selection.main.head).startsWith(key)) {
    view.dispatch({ selection: { anchor: view.state.selection.main.head + 1 } })
  } else typeText(view, key)
  return true
}

const isPlainName = (text: string) => /^\s*[\p{L}_][\p{L}\p{N}_'.₀-₉]*\s*$/u.test(text)

const lineBefore = (view: EditorView): string => {
  const { head } = view.state.selection.main
  return view.state.sliceDoc(view.state.doc.lineAt(head).from, head)
}

const typeText = (view: EditorView, text: string) =>
  view.dispatch(view.state.replaceSelection(text), { userEvent: 'input.type', scrollIntoView: true })

/** What's still to be typed of a `:= ` or ` : ` that was put in when its `:` was typed. */
let alreadyTyped: { pos: number; rest: string; /** The math before it, as it was typed. */ math?: { from: number; expression: number; text: string } } | null = null

/** After math, `:` is always the start of `:=`. Moves past the one that's there, or puts one in. */
function typeAssign(view: EditorView) {
  const { head } = view.state.selection.main
  const existing = /^\s*:= ?/.exec(view.state.sliceDoc(head))?.[0]
  if (existing) view.dispatch({ selection: { anchor: head + existing.length }, scrollIntoView: true })
  else typeText(view, ' := ')
  alreadyTyped = { pos: view.state.selection.main.head, rest: '= ' }
}

/**
 * The Lean on each side of the cursor in the open field, or null if it isn't clear which is which, as in an exponent, or if there's
 * no Lean for what's in it.
 */
function leanAtCursor(view: EditorView, field: MathfieldElement): Typed | null {
  const { editing, pieces } = view.state.field(mathState)
  if (editing?.field !== field || field.mode !== 'math') return null
  const { piece } = editing
  const doc = view.state.doc.toString()
  const end = endOfExpression(pieces, piece)
  const latex = readLatex(field)
  if (latex.trim() === '') return { before: '', after: '' }
  const isUntouched = latex === originals.get(field) && piece.problem === undefined
  const own = isUntouched ? doc.slice(piece.from, piece.to) : convertEdit(doc, piece, end, latex).lean
  if (own === null) return null
  const lean = piece.place === 'comment' ? withoutBackticks(own) : own
  const open = openAtEnd(field)
  if (open !== null) {
    // The brackets that are still open may have been closed in the Lean.
    const count = (brackets: RegExp) => lean.match(brackets)?.length ?? 0
    const added = Math.max(0, open - (count(/[({⟨]/g) - count(/[)}⟩]/g)))
    return { before: lean.replace(new RegExp(`(\\s*[)}⟩]){0,${added}}$`), ''), after: '' }
  }
  if (field.position === 0) return { before: '', after: lean }
  if (isNested(field)) return null
  const { lean: left } = convertEdit(doc, piece, end, expandAbbreviations(field.getValue(0, field.position, 'latex')))
  if (left === null) return null
  const tokens = tokenize(lean)
  const before = tokenize(piece.place === 'comment' ? withoutBackticks(left) : left)
  if (before.length >= tokens.length || before.some((t, i) => t.text !== tokens[i]!.text)) return null
  // Between factors, there's a `*` that isn't on either side.
  if (tokens[before.length]!.text === '*' && !/^\s*(\*|\\cdot|\\times)/.test(field.getValue(field.position, field.lastOffset, 'latex'))) return null
  const at = before.at(-1)?.end ?? 0
  return { before: lean.slice(0, at), after: lean.slice(at) }
}

/** The math in the open field as Lean, or null if it has no Lean version. */
function leanInField(view: EditorView, { piece, field }: Editing): string | null {
  const doc = view.state.doc.toString()
  const latex = readLatex(field)
  if (latex === originals.get(field) && piece.problem === undefined) return doc.slice(piece.from, piece.to)
  return convertEdit(doc, piece, endOfExpression(view.state.field(mathState).pieces, piece), latex).lean
}

/**
 * Enter at the end of math that can't be finished, as after a `∧`: opens a field on a new line. Otherwise returns false, and so it does
 * if the math already goes on below, as Enter is then more likely the end of a change to this line. Shift+Enter is for both.
 */
function startNextLine(view: EditorView, field: MathfieldElement): boolean {
  const { editing, pieces } = view.state.field(mathState)
  if (editing?.field !== field || editing.piece.place || !field.selectionIsCollapsed || openAtEnd(field) === null) return false
  if (pieces.some((p) => p.expression === editing.piece.expression && p.from > editing.piece.to)) return false
  const last = tokenize(leanInField(view, editing) ?? '').at(-1)
  if (!last || !isUnfinishedAfter(last.text)) return false
  openNextLine(view, editing.piece)
  return true
}

/** Keeps what's in the open field, and opens another on a new line after it, for more of the same expression. */
function openNextLine(view: EditorView, piece: Piece) {
  const end = keepChanges(view).mapPos(piece.to, 1)
  const { from, to, insert } = lineAfter(view.state.doc.toString(), piece.expression, end)
  view.dispatch({ changes: { from, to, insert }, annotations: isolateHistory.of('full') })
  const pos = from + insert.length
  startEditing(view, { from: pos, to: pos, latex: '', expression: piece.expression }, 'end')
}

const CANT_SPLIT = "The line can't be split here"

/** Shift+Enter: splits the line at the cursor, if the Lean would still mean the same. If not, a note says so. */
function splitLine(view: EditorView, field: MathfieldElement): boolean {
  const { editing } = view.state.field(mathState)
  if (editing?.field !== field) return false
  const { piece } = editing
  const refuse = (why: string) => {
    showPreview(view, `${CANT_SPLIT}${why}`)
    return true
  }
  if (piece.place) return refuse(piece.place === 'comment' ? ': math in a comment is on one line' : '')
  const lean = leanInField(view, editing)
  if (lean === null) return refuse(" until it's saved")
  if (openAtEnd(field) !== null) {
    leaveOpen(field)
    openNextLine(view, piece)
    return true
  }
  const isStart = field.position === 0
  const around = aroundCursor(field)
  if (!around) return refuse(', as this part has to be on one line')
  const at = isStart ? 0 : splitPoint(view, editing, lean, around)
  if (at === null) return refuse('')
  // The text that keepChanges gives. `textWithField` may not have the last key yet.
  const text = view.state.sliceDoc(0, piece.from) + lean + view.state.sliceDoc(piece.to)
  const pos = piece.from + at
  const end = endOfExpression(view.state.field(mathState).pieces, piece) + lean.length - (piece.to - piece.from)
  const change = isStart ? ownLine(text, pos) : breakAt(text, piece.expression, end, pos)
  if (!change) return refuse(': it would change what the Lean means')
  keepChanges(view)
  const isTimes = /\*\s*$/.test(lean.slice(0, at)) && !/(\*|\\cdot|\\times|\\ast)\s*$/.test(around.before)
  const halves = [isTimes ? `${around.before} \\cdot` : around.before, around.after]
  changeLines(view, change, (line) => {
    if (isStart || line.from !== piece.from) return [line]
    return [{ ...line, to: change.from, latex: halves[0]! }, { ...line, from: change.to, latex: halves[1]! }]
  })
  openLineAt(view, change.from + change.insert.length, 'start')
  return true
}

/** Where the cursor in the open field is in `lean`, the Lean for it, or null if that isn't clear. Between factors, it's after the `*`. */
function splitPoint(view: EditorView, { piece }: Editing, lean: string, { before, after }: { before: string; after: string }): number | null {
  const end = endOfExpression(view.state.field(mathState).pieces, piece)
  const left = tokenize(convertEdit(view.state.doc.toString(), piece, end, before).lean ?? '')
  const tokens = tokenize(lean)
  if (left.length === 0 || left.length >= tokens.length || left.some((t, i) => t.text !== tokens[i]!.text)) return null
  const isTimes = tokens[left.length]!.text === '*' && !/^(\*|\\cdot|\\times|\\ast)/.test(after)
  return tokens[left.length - (isTimes ? 0 : 1)]!.end
}

/** Backspace at the start of a line of math, or Delete at its end: joins it to the next one that way. Returns false if there's none. */
function joinLines(view: EditorView, field: MathfieldElement, isBackspace: boolean): boolean {
  const { editing, pieces } = view.state.field(mathState)
  if (editing?.field !== field || editing.piece.place || leanInField(view, editing) === null) return false
  const { piece } = editing
  const lines = linesOf(pieces, piece).filter((p) => !isSamePlace(p, piece))
  const other = isBackspace ? lines.findLast((p) => p.to <= piece.from) : lines.find((p) => p.from >= piece.to)
  if (!other || other.problem !== undefined) return false
  const gap = isBackspace ? [other.to, piece.from] as const : [piece.to, other.from] as const
  if (!joinAt(view.state.doc.toString(), ...gap)) return false
  const isEmpty = readLatex(field).trim() === ''
  const latex = aroundCursor(field)?.[isBackspace ? 'after' : 'before']
  const kept = keepChanges(view)
  const [from, to] = [kept.mapPos(gap[0], 1), kept.mapPos(gap[1], isBackspace ? -1 : 1)]
  const change = joinAt(view.state.doc.toString(), from, to)!
  const isJoined = !change.insert.includes('\n')
  const start = isBackspace ? other.from : piece.from
  changeLines(view, change, (line, all) => {
    if (!isJoined) return [line]
    const next = all[all.indexOf(line) + 1]
    if (all.some((p) => p.to === from) && line.from === to) return []
    return line.to === from && next?.from === to ? [{ ...line, to: next.to, latex: `${line.latex} ${next.latex}` }] : [line]
  })
  if (!isJoined) openLineAt(view, isBackspace ? from + change.insert.length : start, isBackspace ? 'start' : 'end', { from: isBackspace ? from + change.insert.length : start, expression: piece.expression })
  else if (isEmpty) openLineAt(view, isBackspace ? start : from, isBackspace ? 'end' : 'start')
  else {
    openLineAt(view, start, isBackspace ? 'end' : 'start')
    const joined = view.state.field(mathState).editing?.field
    if (joined && latex !== undefined) goToJoin(joined, latex, isBackspace ? 'after' : 'before')
  }
  return true
}

/**
 * Makes a change to the blanks between lines of an expression. If it's one that's remembered, as it isn't finished, `update` gives the
 * new lines for each, with positions from before the change.
 */
function changeLines(view: EditorView, change: TextChange, update: (line: Piece, all: Piece[]) => Piece[]) {
  const { unfinished } = view.state.field(mathState)
  const changes = view.state.changes(change)
  const isTouched = (p: Piece) => p.expression <= change.to && change.from <= endOfExpression(unfinished, p)
  const lines = unfinished.filter(isTouched)
  const text = changes.apply(view.state.doc).toString()
  const updated = lines.flatMap((line) => update(line, lines)).map((p) => mapPiece(p, changes))
  const start = updated[0]?.from ?? 0
  const isUnfinished = updated.length > 0 && !isDrawable(text, start, updated.at(-1)!.to)
  const others = mapUnfinished(view.state.doc, unfinished.filter((p) => !isTouched(p)), changes)
  view.dispatch({
    changes,
    effects: unfinished.length > 0 ? setUnfinished.of([...others, ...updated.map((p) => ({ ...p, expression: start, isUnfinished }))]) : [],
    annotations: isolateHistory.of('full'),
  })
}

/** Opens the line of math at `pos`, or an empty one there, if `empty` is given. If there's none, puts the cursor there. */
function openLineAt(view: EditorView, pos: number, entry: Entry, empty?: { from: number; expression: number }) {
  const piece = view.state.field(mathState).pieces.find((p) => p.from === pos && !p.place)
  if (piece) startEditing(view, piece, entry)
  else if (empty) startEditing(view, { ...empty, to: empty.from, latex: '' }, entry)
  else stopEditing(view, pos)
}

/** Relations and connectives, which can't be in an exponent, denominator or root. */
const LEAVES_BOX = /^[=≠<>≤≥∈∉⊆⊈⊂∣≡∧∨→↔↦]$/
const ENDS_ROUND = /^[⌋⌉]$/

/** Fields for new math that a key in the text opened. */
const openedByTyping = new WeakSet<MathfieldElement>()

/** What's needed to bring back the field if the key that's about to turn it into Lean is deleted. `text` is its Lean without the key. */
function turnedFrom(view: EditorView, field: MathfieldElement, text: Typed): Turned | undefined {
  const { editing } = view.state.field(mathState)
  const typed = typedText(field)
  // With nothing in it, a field that typing opened goes back to being text. One on a line of its own, as after Shift+Enter, was asked for.
  if (!editing || !typed || (openedByTyping.has(field) && readLatex(field).trim() === '')) return undefined
  const { piece, lean } = editing
  return { piece, lean, field, state: stateOfField(field), typed, text, leanBefore: view.state.sliceDoc(piece.from, piece.to) }
}

/** Turns the field into plain Lean if a key makes it something that isn't drawn (`rawLean.ts`). Returns true if it dealt with the key. */
function becomesLean(view: EditorView, field: MathfieldElement, event: KeyboardEvent): boolean {
  const { key } = event
  const isCharacter = [...key].length === 1
  if ((!isCharacter && key !== 'Enter' && key !== 'Tab') || event.altKey !== event.ctrlKey || event.metaKey || event.isComposing) return false
  const { editing } = view.state.field(mathState)
  if (editing?.field !== field || !field.selectionIsCollapsed) return false
  if (field.mode === 'latex') return finishName(view, field, key)
  if (editing.piece.place === 'comment') return false
  const typed = typedText(field)
  if (!typed || field.mode !== 'math') return false
  const { before } = typed
  if (typed.after === '' && startsProof(before, key, !/,\s*$/.test(view.state.sliceDoc(0, editing.piece.from))) && isByItself(view, editing.piece)) {
    return editAsLean(view, { before: isCharacter ? before + key : before.trimEnd(), after: '' }, isCharacter ? turnedFrom(view, field, typed) : undefined)
  }
  if (!isCharacter) return false
  const hasLean = !isTextbook(before) || leanAtCursor(view, field) !== null
  if (!hasLean || !isOnlyLean(before, key, isInBrackets(field), () => namesInField(view))) return false
  // The field may have taken the word for a product, or for something with no Lean, so what's before it is converted without it.
  const word = lastWord(before)
  const turned = turnedFrom(view, field, typed)
  for (let i = 0; i < word.trimEnd().length + (word ? 1 : 0); i++) field.executeCommand('deleteBackward')
  const lean = asLean({ ...typed, before: before.slice(0, before.length - word.length) }, leanAtCursor(view, field))
  const text = { ...lean, before: lean.before + word }
  return editAsLean(view, { ...text, before: text.before + key }, turned && { ...turned, text })
}

/**
 * Deals with `key` after the `\command` being typed, if it finishes one of Lean's abbreviations, which may turn the field into plain Lean.
 * `chosen` is the abbreviation that was chosen from the list for it. Returns true if that's all the key should do.
 */
function finishName(view: EditorView, field: MathfieldElement, key: string, chosen?: string): boolean {
  const { editing } = view.state.field(mathState)
  if (editing?.field !== field) return false
  const isCharacter = [...key].length === 1
  const character = isCharacter ? key : ''
  const typed = typedText(field)
  const command = typed ? /^([^]*)\\([^\s\\]*)$/.exec(typed.before) : null
  // If it isn't known what was typed, there's still the command.
  const [before, name] = command ? [command[1]!, chosen ?? command[2]!] : ['', chosen ?? commandBeforeCursor(field)]
  if (name === null) return false
  const what = commandKey(before, name, key)
  if (what === 'wait') return false
  if (!command || editing.piece.place === 'comment') {
    // It can't become Lean, but it can have the symbols that a field can hold.
    if (typeof what === 'string') return false
    field.executeCommand(['complete', 'reject'])
    putSymbol(field, what)
    if (command) setTyped(field, { ...typed!, before: before + what.symbol })
    return !isCharacter
  }
  if (what === 'lean' && isTextbook(before) && leanAtCursor(view, field) === null) {
    const symbol = abbreviationSymbols[name]
    if (symbol === undefined || continuesAbbreviation(name, key)) return false
    // It can't be typed as Lean yet, so the symbol goes in as it is. The rest of a half-read command could be saved as something else.
    field.executeCommand(['complete', 'reject'])
    field.insert(symbol)
    setTyped(field, { ...typed!, before: before + symbol })
    return !isCharacter || key === ' '
  }
  if (what === 'field') {
    // Any key that can't be more of the name finishes it. In Lean, a space after a letter also separates it from what's next, as in `f \a \b`.
    const symbol = fieldSymbol(name, before) ?? abbreviationSymbols[name]
    const leaves = symbol !== undefined && (LEAVES_BOX.test(symbol) || ENDS_ROUND.test(symbol) || commandEndsSubscript(field, symbol))
    if (symbol === undefined || !isCharacter || (key === ' ' ? !/[\p{L}\p{N}∞⊤⊥∅]$/u.test(symbol) && !leaves : continuesName(name, key))) return false
    if (leaves) {
      // While the command is there, the cursor counts as in that, not in a box.
      field.executeCommand(['complete', 'reject'])
      leaveSubscript(field, symbol)
      if (ENDS_ROUND.test(symbol)) leaveForRound(field)
      else if (LEAVES_BOX.test(symbol)) leaveUpperBoxes(field)
      field.insert(LEAN_COMMANDS[name] ?? `\\${name}`)
      setTyped(field, { ...typed!, before: before + symbol })
    } else {
      noteKey(field, 'Enter')
      completeCommand(field)
    }
    noteFinished(field)
    return false
  }
  field.executeCommand(['complete', 'reject'])
  if (what === 'lean') {
    setTyped(field, { ...typed!, before })
    const lean = asLean({ ...typed!, before }, leanAtCursor(view, field))
    // As `→*` isn't one of Lean's abbreviations, the arrow goes in as it is. `\implies` is only the field's name for it.
    if ((key === '*' || key === '+') && (abbreviationSymbols[name] ?? fieldSymbol(name)) === '→') return editAsLean(view, { ...lean, before: `${lean.before}→${key}` }, turnedFrom(view, field, lean))
    editAsLean(view, { ...lean, before: `${lean.before}\\${name}` }, turnedFrom(view, field, lean))
    // The text finishes the abbreviation, or goes on with it.
    if (character) typeInText(view, character)
    else finishAbbreviation(view)
    return true
  }
  const { piece } = editing
  const count = (text: string, part: string) => text.split(part).length
  const earlier = view.state.sliceDoc(piece.expression, piece.from)
  const { symbol } = what
  if (symbol === '⟩' && !isInBrackets(field) && count(earlier, '⟨') <= count(earlier, '⟩')) {
    // It closes a bracket in the text around the math, as in `obtain ⟨k, rfl : n = 2 * k⟩`.
    stopEditing(view, keepChanges(view).mapPos(piece.to, 1))
    typeText(view, '⟩')
    if (character) typeInText(view, character)
    return true
  }
  putSymbol(field, what)
  setTyped(field, { ...typed!, before: before + symbol })
  // Any other key goes on after the symbol.
  return !isCharacter
}

/** Puts in the symbol for one of Lean's abbreviations, outside any box that it can't be in. */
function putSymbol(field: MathfieldElement, { symbol, latex }: { symbol: string; latex: string }) {
  leaveSubscript(field, symbol)
  if (LEAVES_BOX.test(symbol)) leaveUpperBoxes(field)
  else if (ENDS_ROUND.test(symbol)) leaveForRound(field)
  // The ₁ of `h_pos₁`, where `h_pos` is drawn with a subscript.
  field.insert(latex.startsWith('_') && isInSubscript(field) ? symbol : latex)
  noteFinished(field)
}

/**
 * Turns the math at the cursor into plain Lean, to be typed as text. It's drawn again once the cursor leaves it.
 * `raw` is the text for it, if it isn't to be converted, and `turned` is for a field that's turning into Lean because of a key.
 */
function editAsLean(view: EditorView, raw?: Typed, turned?: Turned): boolean {
  const { editing, pieces, unfinished, typing } = view.state.field(mathState)
  const { head } = view.state.selection.main
  const piece = editing?.piece ?? pieces.find((p) => p.from <= head && head <= p.to)
  if (!piece) {
    if (typing) return true
    view.dispatch({ effects: setTyping.of({ from: head, to: head }) })
    return true
  }
  const end = endOfExpression(pieces, piece)
  const source = view.state.sliceDoc(piece.from, piece.to)
  const latex = editing ? readLatex(editing.field) : piece.latex
  const isChanged = editing ? latex !== originals.get(editing.field) || piece.problem !== undefined : piece.problem !== undefined
  let lean: string | null = source
  if (raw) lean = raw.before + raw.after
  else if (isChanged) {
    lean = convertEdit(view.state.doc.toString(), piece, end, latex).lean
    if (lean === null && editing) {
      const typed = typedText(editing.field)
      if (typed && !isTextbook(typed.before + typed.after)) return editAsLean(view, typed)
    }
    // It isn't known what was typed, and a guess could lose some of it. It stays as math, which says that it isn't saved.
    if (lean === null) return true
  }
  if (raw && piece.place === 'comment') lean = `\`${lean}\``
  const changes = view.state.changes(lean === source ? [] : { from: piece.from, to: piece.to, insert: lean })
  // Without a change, there'd be nothing to undo.
  const isTurned = turned && !changes.empty
  view.dispatch({
    changes,
    effects: [
      setEditing.of(null),
      // Without this check, undo would have steps that do nothing.
      ...(unfinished.length > 0
        ? [setUnfinished.of(mapUnfinished(view.state.doc, unfinished.filter((p) => p.expression !== piece.expression), changes))]
        : []),
      setTyping.of({ from: piece.expression, to: end + lean.length - source.length }),
      ...(isTurned ? [setTurned.of({ ...turned, piece: { ...piece, to: piece.from + lean.length } })] : []),
    ],
    selection: { anchor: raw ? piece.from + raw.before.length + (piece.place === 'comment' ? 1 : 0) : editing ? piece.from + lean.length : head },
    annotations: isolateHistory.of('full'),
    scrollIntoView: true,
  })
  view.focus()
  return true
}

/** Opens a field at the cursor, wherever it is, or for the selected text. */
function editAsMath(view: EditorView): boolean {
  // It's already math.
  if (view.state.field(mathState).editing) return true
  const { typing, turned } = view.state.field(mathState)
  if (typing) view.dispatch({ effects: setTyping.of(null) })
  if (turned) tidyTurned(view, turned.piece.from, turned.leanBefore)
  const { from, to, head } = view.state.selection.main
  const isTouching = (p: Piece) => p.from <= to && from <= p.to
  // Math in a comment can be opened even if the settings leave it as text.
  const touching =
    view.state.field(mathState).pieces.find(isTouching) ??
    findPieces(view.state.doc.toString()).find((p) => p.place === 'comment' && isTouching(p))
  if (touching) {
    startEditing(view, touching, head <= touching.from ? 'start' : 'end')
    return true
  }
  const piece = findNewMath(view.state.doc.toString(), from, to)
  if (piece) {
    startEditing(view, piece.from === turned?.piece.from ? { ...piece, leanBefore: turned.leanBefore } : piece, 'end')
    const field = view.state.field(mathState).editing?.field
    if (field) goToEmptyBox(field)
  }
  return true
}

/** Opens a field for new math, or the math next to the cursor, when a key that belongs in it is typed in the text. */
function typeMath(event: KeyboardEvent, view: EditorView): boolean {
  if (isLeanKey(event)) return editAsLean(view)
  if (isMathKey(event)) return editAsMath(view)
  const { key } = event
  // Ctrl+Alt is AltGr, which some keyboards need for symbols.
  if (key.length !== 1 || event.altKey !== event.ctrlKey || event.metaKey || event.isComposing) return false
  const { main } = view.state.selection
  const { head } = main

  const typed = alreadyTyped
  alreadyTyped = null
  if (typed && main.empty && typed.pos === head && typed.rest.startsWith(key)) {
    alreadyTyped = { pos: head, rest: typed.rest.slice(1) }
    return true
  }

  // After a name and what it's applied to, as in the book's `forall_sufficiently_large n : ℕ, p n`. A statement's `:` is never for a type.
  const isType = (text: string) => key === ' ' && /^\s*[\p{L}_][\p{L}\p{N}_'.₀-₉]*( +[\p{L}\p{N}_'.₀-₉]+)+\s*$/u.test(text)
  if (typed?.math && main.empty && typed.pos === head && (key === ':' || isType(typed.math.text))) {
    // It wasn't `:=`, but Lean's `::`, or a type.
    const { from, expression, text } = typed.math
    const insert = `${text}:${key}`
    view.dispatch({
      changes: { from, to: head, insert },
      effects: setTyping.of({ from: expression, to: from + insert.length }),
      selection: { anchor: from + insert.length },
      userEvent: 'input.type',
    })
    return true
  }

  const { pieces: allPieces, typing } = view.state.field(mathState)
  if (!main.empty) return false
  if (typing) return startStatement(view, key)
  if ((key === '_' || key === '^') && startIntegral(view, key)) return true
  if (startStatement(view, key)) return true
  // With the `⟨` there, the key is dealt with as after any other.
  if (endsAngle(view, key) && finishAbbreviation(view)) return typeMath(event, view)
  // Next to math in a comment, typing is more of the comment.
  const pieces = allPieces.filter((p) => !p.place)
  const canBeMath = /[^\s:;,)\]}]/.test(key)
  let left = pieces.findLast((p) => p.to === head)
  const right = pieces.find((p) => p.from === head)
  if (left && key === ':') {
    typeAssign(view)
    return true
  }
  // After a space, only what must be math goes back into it. `-` may be the start of a comment.
  const nearest = pieces.findLast((p) => p.to < head)
  if (!left && nearest && /^[ \t]+$/.test(view.state.sliceDoc(nearest.to, head))) {
    const last = tokenize(view.state.sliceDoc(nearest.expression, nearest.to)).at(-1)?.text ?? ''
    const isComment = key === '-' && !canContinue(last, 'x')
    if (canContinue(last, key) && !isComment) {
      if (continuesFunction(view, nearest)) return false
      view.dispatch({ changes: { from: nearest.to, to: head }, annotations: isolateHistory.of('before') })
      left = view.state.field(mathState).pieces.findLast((p) => p.to === nearest.to)
    }
  }
  // After math and a space, `b` may be drawn as more of it, but the `y` of `by` still belongs to the text.
  const word = /\s(\p{L}+)$/u.exec(view.state.sliceDoc(0, head))?.[1]
  if (left && word && endsWithWord(view.state.sliceDoc(0, head - word.length) + view.state.sliceDoc(head), head - word.length, word + key)) return false
  if (canBeMath && left && continuesFunction(view, left)) return false
  if (canBeMath && (left || right)) startEditing(view, (left ?? right)!, left ? 'end' : 'start')
  else {
    const text = view.state.doc.toString()
    const expression = findSlot(text, head, key)
    if (expression === null) return false
    let pos = head
    if (text[head - 1] === ':') {
      typeText(view, ' ')
      pos++
    }
    startEditing(view, { from: pos, to: pos, latex: '', expression: expression === head ? pos : expression }, 'end')
    const opened = view.state.field(mathState).editing?.field
    if (opened) openedByTyping.add(opened)
  }
  const field = view.state.field(mathState).editing?.field
  if (field && !becomesLean(view, field, event)) {
    noteKey(field, key)
    typeInto(field, key, () => namesInField(view))
  }
  return true
}

/**
 * Opens a field at the start of some math with `symbol` in it, in place of the `\command` typed as text from `from` to the cursor.
 * Returns false if `key` wouldn't open one there.
 */
function replaceWithField(view: EditorView, from: number, key: string, symbol: string, latex: string): boolean {
  const { head } = view.state.selection.main
  const text = view.state.sliceDoc(0, from) + view.state.sliceDoc(head)
  const expression = findSlot(text, from, key)
  if (expression === null) return false
  view.dispatch({ changes: { from, to: head }, effects: setTyping.of(null), selection: { anchor: from }, userEvent: 'input.type' })
  startEditing(view, { from, to: from, latex: '', expression }, 'end')
  const field = view.state.field(mathState).editing?.field
  if (field) {
    openedByTyping.add(field)
    field.insert(latex)
    setTyped(field, { before: symbol, after: '' })
  }
  return true
}

/**
 * Opens a field with `symbol`, chosen for the abbreviation typed from `from` to the cursor, if it shows that this is a statement: after
 * `(pos : `, a `\` is typed as text, as it may be for a type, but not once it's a ∀. Returns false if it doesn't.
 */
export function openWithSymbol(view: EditorView, from: number, symbol: string): boolean {
  const { editing, typing } = view.state.field(mathState)
  // On a line after some math, as in `a = b` and then `\and`, an operator can only be more of it. Lean's `\` is one itself, for sets, so
  // the abbreviation makes the math above look as if it's being typed as Lean.
  const isMore = () => canContinue('x', symbol) && lineBefore(view).slice(0, from - view.state.selection.main.head).trim() === ''
  if (editing || (typing && (typing.from >= view.state.doc.lineAt(from).from || !isMore()))) return false
  return (STATEMENT_SYMBOL.test(symbol) || isMore()) && latexOf(symbol) !== undefined && replaceWithField(view, from, symbol, symbol, latexOf(symbol))
}

/** The same when `key` finishes the abbreviation. */
function startStatement(view: EditorView, key: string): boolean {
  const { head } = view.state.selection.main
  const found = replaceAbbreviation(view.state.sliceDoc(view.state.doc.lineAt(head).from, head), key)
  if (!found || !openWithSymbol(view, head - found.length, found.insert)) return false
  const field = view.state.field(mathState).editing?.field
  if (field) {
    noteKey(field, key)
    typeInto(field, key, () => namesInField(view))
  }
  return true
}

/** Whether `key` finishes the `\<` of a `⟨`, and opens a field in it. */
function endsAngle(view: EditorView, key: string): boolean {
  const before = lineBefore(view)
  const found = replaceAbbreviation(before, key)
  if (found?.insert !== '⟨') return false
  const { head } = view.state.selection.main
  const from = head - found.length
  return findSlot(`${view.state.sliceDoc(0, from)}⟨${view.state.sliceDoc(head)}`, from + 1, key) === from + 1
}

/**
 * Opens a field for an integral at the start of some math, once its `\int` has the `_` or `^` of a limit. That's where a `\` is
 * typed as text (`slot.ts`), in which `\int` is Lean's ℤ.
 */
function startIntegral(view: EditorView, key: string): boolean {
  const { head } = view.state.selection.main
  const sign = /\\int(egral)?$/.exec(view.state.sliceDoc(view.state.doc.lineAt(head).from, head))?.[0]
  if (!sign) return false
  if (!replaceWithField(view, head - sign.length, '(', '∫', '\\int')) return false
  const field = view.state.field(mathState).editing?.field
  if (!field) return true
  noteKey(field, key)
  typeInto(field, key, () => namesInField(view))
  return true
}

/** If more of a `fun` is about to be typed after `piece` (see `isOpenFunction`), has it typed as plain Lean, and returns true. */
function continuesFunction(view: EditorView, { expression, to }: Piece): boolean {
  if (!isOpenFunction(view.state.sliceDoc(expression, to))) return false
  view.dispatch({ effects: setTyping.of({ from: expression, to: view.state.selection.main.head }) })
  return true
}

/** Puts the drawn math back, dropping any changes that haven't been kept, and the cursor in the text at `pos`. */
function stopEditing(view: EditorView, pos: number, goalColumn?: number) {
  view.dispatch({
    effects: setEditing.of(null),
    selection: EditorSelection.cursor(pos, undefined, undefined, goalColumn),
    scrollIntoView: true,
  })
  view.focus()
}

/**
 * Moves from the line holding `pos` to the one above or below, as close as possible to `x`. Opens
 * the math there if that's where `x` falls, or if it continues `expression`. Returns false if
 * there's no such line.
 */
function moveToLine(view: EditorView, pos: number, step: 1 | -1, x: number, expression?: number): boolean {
  const { doc } = view.state
  const number = doc.lineAt(pos).number + step
  if (number < 1 || number > doc.lines) return false
  const line = doc.line(number)
  const goalColumn = x - view.contentDOM.getBoundingClientRect().left

  // Positions on the page are only known for lines that are drawn.
  if (!view.coordsAtPos(line.from)) view.dispatch({ effects: EditorView.scrollIntoView(line.from) })
  const { node } = view.domAtPos(line.from)
  const lineElement = (node instanceof Element ? node : node.parentElement)?.closest('.cm-line')
  if (!lineElement) {
    stopEditing(view, line.from, goalColumn)
    return true
  }
  const box = lineElement.getBoundingClientRect()
  const y = (box.top + box.bottom) / 2

  for (const piece of view.state.field(mathState).pieces) {
    if (piece.from < line.from || piece.to > line.to) continue
    const left = view.coordsAtPos(piece.from, 1)?.left
    const right = view.coordsAtPos(piece.to, -1)?.right
    const isUnderX = left !== undefined && right !== undefined && left <= x && x <= right
    if (piece.expression === expression || isUnderX) {
      startEditing(view, piece, { x, y })
      return true
    }
  }
  const target = view.posAtCoords({ x, y }, false)
  stopEditing(view, Math.min(Math.max(target, line.from), line.to), goalColumn)
  return true
}

/** ← and →: into the math if the cursor is next to it, otherwise one character along. */
const moveSideways = (forward: boolean) => (view: EditorView) => {
  const { main } = view.state.selection
  if (!main.empty) return false
  const piece = view.state.field(mathState).pieces.find((p) => (forward ? p.from : p.to) === main.head)
  if (piece) startEditing(view, piece, forward ? 'start' : 'end')
  else view.dispatch({ selection: EditorSelection.single(view.moveByChar(main, forward).head), scrollIntoView: true })
  return true
}

/**
 * Backspace and Delete go into the math next to the cursor. CodeMirror would delete all of it,
 * which is too much for one key. Math can still be selected and then deleted.
 */
const deleteIntoMath = (forward: boolean) => (view: EditorView) => {
  const { main } = view.state.selection
  if (!main.empty || !view.state.field(mathState).pieces.some((p) => (forward ? p.from : p.to) === main.head)) return false
  return moveSideways(forward)(view)
}

const moveVertically = (step: 1 | -1) => (view: EditorView) => {
  const { main } = view.state.selection
  if (!main.empty) return false
  const x =
    main.goalColumn === undefined
      ? view.coordsAtPos(main.head, main.assoc || 1)?.left
      : main.goalColumn + view.contentDOM.getBoundingClientRect().left
  return x !== undefined && moveToLine(view, main.head, step, x)
}

const openOnClick = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false
    const drawn = (event.target as Element).closest('.math')
    if (!drawn) return false
    const oldPos = view.posAtDOM(drawn)
    if (!view.state.field(mathState).pieces.some((p) => p.from === oldPos)) return false
    const pos = keepChanges(view).mapPos(oldPos, 1)
    const piece = view.state.field(mathState).pieces.find((p) => p.from === pos)
    if (!piece) return false
    event.preventDefault()
    startEditing(view, piece, { x: event.clientX, y: event.clientY })
    return true
  },
})

/** Draws the Lean in `text` from `start` to `end`, with the part that's in `about`, if given, highlighted. */
export function drawSource(text: string, start: number, end: number, about?: { from: number; to: number }): HTMLElement {
  const dom = document.createElement('div')
  dom.className = 'lean-source'
  const spans = highlight(text).filter((span) => span.start < end && span.end > start)
  for (const { from, to } of sourceLines(text, start, end)) {
    const line = document.createElement('div')
    const append = (start: number, end: number, kind?: string) => {
      const [aboutFrom, aboutTo] = about ? [about.from, about.to].map((pos) => Math.min(Math.max(pos, start), end)) as [number, number] : [end, end]
      for (const [partFrom, partTo, isAbout] of [[start, aboutFrom, false], [aboutFrom, aboutTo, true], [aboutTo, end, false]] as const) {
        if (partFrom === partTo) continue
        const part = text.slice(partFrom, partTo)
        const classes = [kind && `lean-${kind}`, isAbout && 'lean-about'].filter(Boolean).join(' ')
        if (!classes) line.append(part)
        else line.append(Object.assign(document.createElement('span'), { className: classes, textContent: part }))
      }
    }
    let done = from
    for (const span of spans) {
      if (span.start < done || span.end > to) continue
      append(done, span.start)
      append(span.start, span.end, span.kind)
      done = span.end
    }
    append(done, to)
    dom.append(line)
  }
  return dom
}

export const math: Extension = [
  mathState,
  history(),
  followTurned,
  invertedEffects.of((tr) => (tr.effects.some((effect) => effect.is(setTurned)) ? [undoTurned.of(null)] : [])),
  // Undoing a change to the text also brings back what was known about unfinished math.
  invertedEffects.of((tr) =>
    tr.docChanged || tr.effects.some((effect) => effect.is(setUnfinished))
      ? [setUnfinished.of(tr.startState.field(mathState).unfinished)]
      : [],
  ),
  openOnClick,
  Prec.high(
    EditorView.domEventHandlers({
      keydown(event, view) {
        // Marked as dealt with, but left for the host.
        if (isCommandKey(event) && view.state.facet(hostBindsKeys)) return true
        // Keys pressed in a field also arrive here.
        if (view.state.field(mathState).editing || !typeMath(event, view)) return false
        event.preventDefault()
        return true
      },
    }),
  ),
  Prec.high(
    keymap.of([
      { key: 'Mod-z', run: undoInText, preventDefault: true },
      { key: 'Mod-y', run: redo, preventDefault: true },
      { key: 'Mod-Shift-z', run: redo, preventDefault: true },
      { key: 'ArrowLeft', run: moveSideways(false) },
      { key: 'ArrowRight', run: moveSideways(true) },
      ...['Backspace', 'Shift-Backspace', 'Mod-Backspace'].map((key) => ({ key, run: deleteIntoMath(false) })),
      ...['Delete', 'Mod-Delete'].map((key) => ({ key, run: deleteIntoMath(true) })),
      { key: 'ArrowUp', run: moveVertically(-1) },
      { key: 'ArrowDown', run: moveVertically(1) },
    ]),
  ),
]
