/**
 * Lean's feedback, passed on by the host, as in VS Code: its messages (errors, warnings, infos)
 * underlined where they are, with the text on hover, the lines it's still checking marked in the
 * gutter, its icons in another gutter (errors, warnings and goals accomplished), and 🛠 after the
 * lines where unsolved goals are. They move with the text while it's edited, until newer ones arrive.
 */
import { RangeSet, StateEffect, StateField, type EditorState, type Extension, type Range, type Text } from '@codemirror/state'
import { Decoration, EditorView, GutterMarker, closeHoverTooltips, gutter, hoverTooltip, type DecorationSet, type Tooltip } from '@codemirror/view'
import type { Diagnostic, GutterLook, GutterMark, Progress, Severity } from './host.ts'
import { hoverCoords } from './boxCoords.ts'
import { hoverPlace, mapRange, shownRange } from './feedbackRanges.ts'
import { gutterIcons, hasLineAbove, hasLineBelow, ICON_NAMES } from './gutterIcons.ts'
import { MATH_HOVER_MS, isBoxAbove } from './mathHover.ts'
import { finishField, mathState } from './math.ts'
import { applySuggestion, canApplySuggestions, sayTextChanged } from './quickFixes.ts'
import { messageParts } from './tryThis.ts'

/** Lean's messages, with positions in the page's text. */
export const setDiagnostics = StateEffect.define<Diagnostic[]>()
/** The lines Lean is still checking, with positions in the page's text. */
export const setProgress = StateEffect.define<Progress[]>()
/** Lean's gutter icons, with positions in the page's text. */
export const setGutter = StateEffect.define<GutterMark[]>()
/** Positions in the lines that end an unsolved-goals error, in the page's text. */
export const setUnsolvedGoals = StateEffect.define<number[]>()

const diagnosticsState = StateField.define<Diagnostic[]>({
  create: () => [],
  update(diagnostics, tr) {
    for (const effect of tr.effects) if (effect.is(setDiagnostics)) return effect.value
    return tr.docChanged ? diagnostics.map((d) => mapRange(d, tr.changes)) : diagnostics
  },
})

const ORDER: Severity[] = ['error', 'warning', 'info', 'hint']

/** Each message with where it's underlined, errors last, so their underlines are drawn on top. */
function shownDiagnostics(state: EditorState): { diagnostic: Diagnostic; from: number; to: number }[] {
  const { pieces } = state.field(mathState)
  return state
    .field(diagnosticsState)
    .flatMap((diagnostic) => {
      const shown = shownRange(state.doc, diagnostic, pieces)
      return shown ? [{ diagnostic, ...shown }] : []
    })
    .sort((a, b) => ORDER.indexOf(b.diagnostic.severity) - ORDER.indexOf(a.diagnostic.severity))
}

const underlinesFor = (state: EditorState): DecorationSet =>
  Decoration.set(
    shownDiagnostics(state).map(({ diagnostic, from, to }) =>
      Decoration.mark({ class: `lean-diagnostic lean-${diagnostic.severity}`, inclusive: true }).range(from, to),
    ),
    true,
  )

/**
 * Outer decorations, so that they go round the math, not into it.
 *
 * While a math field is open, the underlines on its line stay as they are. Changing them makes the
 * editor draw the line again, which moves the field to a new element and takes away its keyboard
 * focus, closing it. The line catches up when the field closes.
 */
const underlines = StateField.define<DecorationSet>({
  create: underlinesFor,
  update(old, tr) {
    const isChanged = <T>(field: StateField<T>) => tr.startState.field(field) !== tr.state.field(field)
    if (!tr.docChanged && !isChanged(mathState) && !isChanged(diagnosticsState)) return old
    const latest = underlinesFor(tr.state)
    const field = tr.state.field(mathState).editing?.piece
    if (!field) return latest
    const line = tr.state.doc.lineAt(field.from)
    const kept: Range<Decoration>[] = []
    old.map(tr.changes).between(line.from, line.to, (from, to, underline) => void kept.push(underline.range(from, to)))
    return latest.update({ filter: (from, to) => to < line.from || line.to < from, add: kept, sort: true })
  },
  provide: (field) => EditorView.outerDecorations.from(field),
})

/** An `[apply]` in `diagnostic`'s message, which makes the edit it suggests, as it does in the infoview. */
function applyButton(view: EditorView, { from, to, message }: Diagnostic, text: string, suggestion: string) {
  const dom = document.createElement('button')
  dom.className = 'lean-apply'
  dom.textContent = text
  dom.title = 'Apply suggestion'
  // Not reached with Tab: Ctrl+. does the same.
  dom.tabIndex = -1
  dom.addEventListener('mousedown', (event) => event.preventDefault())
  dom.addEventListener('click', () => {
    // Lean may have sent its messages again since the box was shown, so it isn't looked for by identity.
    const index = view.state.field(diagnosticsState).findIndex((d) => d.from === from && d.to === to && d.message === message)
    view.dispatch({ effects: closeHoverTooltips })
    // The message has gone or moved, so its suggestion may have too.
    if (index < 0) return sayTextChanged(view)
    // This can change the text, which moves the message.
    finishField(view)
    view.focus()
    const now = view.state.field(diagnosticsState)[index]!
    void applySuggestion(view, suggestion, now.from, now.to)
  })
  return dom
}

/** The messages under the mouse. Those about math share the box of its Lean source (`mathHover.ts`), and are next to the math. */
const messagesAt = (onMath: boolean) => (view: EditorView, pos: number, side: number): Tooltip | null => {
  const { pieces } = view.state.field(mathState)
  const piece = side > 0 ? pieces.find((p) => p.from === pos) : undefined
  if ((piece !== undefined) !== onMath) return null
  const found = shownDiagnostics(view.state)
    .filter(({ from, to }) => (from < pos || (from === pos && side > 0)) && (pos < to || (pos === to && side < 0)))
    .reverse()
  if (found.length === 0) return null
  return {
    ...hoverPlace(view.state.doc, Math.min(...found.map((d) => d.from)), Math.max(...found.map((d) => d.to)), pos),
    // The first in a box decides which side it's on, so it's the same as for the math's Lean.
    ...(piece && { above: isBoxAbove(view, piece) }),
    create: () => {
      const dom = document.createElement('div')
      dom.className = 'lean-messages'
      for (const { diagnostic } of found) {
        const el = document.createElement('div')
        el.className = `lean-message lean-message-${diagnostic.severity}`
        if (canApplySuggestions(view)) {
          el.append(...messageParts(diagnostic.message).map(({ text, suggestion }) => (suggestion === undefined ? text : applyButton(view, diagnostic, text, suggestion))))
        } else el.textContent = diagnostic.message
        dom.append(el)
      }
      return { dom, getCoords: hoverCoords(view) }
    },
  }
}

/** Two, as a box about math comes sooner than one about text. */
const messageTooltip = [hoverTooltip(messagesAt(true), { hoverTime: MATH_HOVER_MS }), hoverTooltip(messagesAt(false))]

class ProgressMarker extends GutterMarker {
  override readonly elementClass: string

  constructor(isFatal: boolean) {
    super()
    this.elementClass = isFatal ? 'lean-stopped' : 'lean-processing'
  }

  override eq(other: ProgressMarker) {
    return other.elementClass === this.elementClass
  }
}
const processing = new ProgressMarker(false)
const stopped = new ProgressMarker(true)

function markersFor(doc: Text, progress: Progress[]): RangeSet<GutterMarker> {
  const markers: Range<GutterMarker>[] = []
  for (const { from, to, isFatal } of progress) {
    const last = doc.lineAt(Math.min(to, doc.length)).number
    for (let n = doc.lineAt(Math.min(from, doc.length)).number; n <= last; n++) {
      markers.push((isFatal ? stopped : processing).range(doc.line(n).from))
    }
  }
  return RangeSet.of(markers, true)
}

const progressState = StateField.define<{ progress: Progress[]; markers: RangeSet<GutterMarker> }>({
  create: () => ({ progress: [], markers: RangeSet.empty }),
  update(value, tr) {
    let { progress } = value
    for (const effect of tr.effects) if (effect.is(setProgress)) progress = effect.value
    if (progress === value.progress && !tr.docChanged) return value
    if (progress === value.progress) progress = progress.map((p) => mapRange(p, tr.changes))
    return { progress, markers: markersFor(tr.newDoc, progress) }
  },
})

class IconMarker extends GutterMarker {
  readonly name: string

  constructor(name: string) {
    super()
    this.name = name
  }

  override eq(other: IconMarker) {
    return other.name === this.name
  }

  override toDOM() {
    const icon = document.createElement('div')
    icon.className = 'lean-icon'
    icon.dataset['icon'] = this.name
    if (hasLineAbove(this.name)) icon.classList.add('line-above')
    if (hasLineBelow(this.name)) icon.classList.add('line-below')
    return icon
  }
}

function iconsFor(doc: Text, marks: GutterMark[]): RangeSet<GutterMarker> {
  const lineOf = (pos: number) => doc.lineAt(Math.min(pos, doc.length)).number
  const icons = gutterIcons(marks.map(({ kind, from, to }) => ({ kind, first: lineOf(from), last: Math.max(lineOf(from), lineOf(to)) })))
  return RangeSet.of(
    [...icons].map(([line, name]) => new IconMarker(name).range(doc.line(line).from)),
    true,
  )
}

/** Lean's gutter icons, which move with the text while it's edited, until newer ones arrive. */
const gutterState = StateField.define<{ marks: GutterMark[]; icons: RangeSet<GutterMarker> }>({
  create: () => ({ marks: [], icons: RangeSet.empty }),
  update(value, tr) {
    let { marks } = value
    for (const effect of tr.effects) if (effect.is(setGutter)) marks = effect.value
    if (marks === value.marks && !tr.docChanged) return value
    if (marks === value.marks) marks = marks.map((m) => mapRange(m, tr.changes))
    return { marks, icons: iconsFor(tr.newDoc, marks) }
  },
})

const unsolvedGoalsLine = Decoration.line({ class: 'lean-unsolved-goals' })

/**
 * The lines marked as ending an unsolved-goals error. A line decoration only changes the line's
 * attributes, not its content, so it can change while a math field is open on the line.
 */
const unsolvedGoalsState = StateField.define<{ lines: number[]; decorations: DecorationSet }>({
  create: () => ({ lines: [], decorations: Decoration.none }),
  update(value, tr) {
    let { lines } = value
    for (const effect of tr.effects) if (effect.is(setUnsolvedGoals)) lines = effect.value
    if (lines === value.lines && !tr.docChanged) return value
    if (lines === value.lines) lines = lines.map((pos) => tr.changes.mapPos(pos, 1))
    const doc = tr.newDoc
    const starts = [...new Set(lines.map((pos) => doc.lineAt(Math.min(pos, doc.length)).from))]
    return { lines, decorations: Decoration.set(starts.map((from) => unsolvedGoalsLine.range(from)), true) }
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
})

/** Lean's feedback, for hosts that pass it on. The gutters go before the line numbers, as in VS Code. */
export const leanFeedback: Extension = [
  diagnosticsState,
  progressState,
  gutterState,
  unsolvedGoalsState,
  underlines,
  messageTooltip,
  gutter({ class: 'lean-progress', markers: (view) => view.state.field(progressState).markers }),
  gutter({ class: 'lean-icons', markers: (view) => view.state.field(gutterState).icons }),
]

/**
 * Sets how the icons and unsolved-goals marks look, for the whole page: a style sheet giving each icon
 * its image, which depends on where the Lean extension is, and the marks their colours.
 */
export function setGutterLook({ icons, checkmark, unsolvedGoals }: GutterLook) {
  let sheet = document.getElementById('lean-gutter-look')
  if (!sheet) {
    sheet = document.createElement('style')
    sheet.id = 'lean-gutter-look'
    document.head.append(sheet)
  }
  const url = (name: string, theme: string) => `url(${JSON.stringify(`${icons}/${name}-${theme}.svg`)})`
  const rules = icons
    ? ICON_NAMES.map((name) => {
        const file = name.replace('goals-accomplished', `goals-accomplished-${checkmark}`)
        return `.lean-icon[data-icon="${name}"] { --icon-light: ${url(file, 'light')}; --icon-dark: ${url(file, 'dark')}; }`
      })
    : []
  // Colours come from settings, so they're kept to what can't break out of the rule.
  const colour = (value: string) => value.replace(/[;{}<>]/g, '')
  rules.push(`:root { --unsolved-goals-light: ${colour(unsolvedGoals.light)}; --unsolved-goals-dark: ${colour(unsolvedGoals.dark)}; }`)
  sheet.textContent = rules.join('\n')
}
