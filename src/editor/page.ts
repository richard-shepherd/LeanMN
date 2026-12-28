/** The editor itself: Lean source with the math drawn in place. Its host decides what file it shows. */
import { isolateHistory } from '@codemirror/commands'
import { Annotation, Compartment, EditorState, type ChangeSet, type StateEffect } from '@codemirror/state'
import { EditorView, drawSelection, scrollPastEnd } from '@codemirror/view'
import '../ui/style.css'
import { applyLook } from '../ui/look.ts'
import { abbreviationList } from './abbreviationList.ts'
import { autocomplete, showSuggestionDetails, suggest } from './autocomplete.ts'
import { dimming } from './dimming.ts'
import { highlighting } from './highlighting.ts'
import { mathNames } from './mathNames.ts'
import type { Diagnostic, EditorHost, GutterMark, Page, PageFile, Progress, Selection } from './host.ts'
import { indentGuides } from './indentGuides.ts'
import { changesFrom, mapRange } from './feedbackRanges.ts'
import { leanFeedback, setDiagnostics, setGutter, setGutterLook, setProgress, setUnsolvedGoals } from './leanFeedback.ts'
import { find, findNext, findPrevious, openFind, openReplace } from './find.ts'
import { keepFocus } from './focus.ts'
import { goToDefinition, runJump } from './goToDefinition.ts'
import { leanHover } from './leanHover.ts'
import { mathHover } from './mathHover.ts'
import { lineCommandKeys, lineCommands, runLineCommand, type LineCommand } from './lineCommands.ts'
import { lineNumbers, setLineNumbersStyle, type LineNumbersShown } from './lineNumbers.ts'
import { normalise } from './lineEndings.ts'
import {
  changesSavedText,
  hostBindsKeys,
  incomingChange,
  keepFieldIfReplaced,
  math,
  mathState,
  runMathCommand,
  selectInText,
  selectionInText,
  setWhatIsDrawn,
  textWithField,
} from './math.ts'
import { quickFixes, runQuickFix } from './quickFixes.ts'
import { rename, runRename } from './rename.ts'
import { textEditing } from './textEditing.ts'
import { nameUses } from './uses.ts'

const isLineCommand = (command: string): command is LineCommand => (lineCommands as string[]).includes(command)

/** Marks a change from the host, which a read-only file still takes. */
const fromHost = Annotation.define<boolean>()

/**
 * A read-only file takes no changes but the host's. `EditorState.readOnly` alone stops typing, but not
 * every command that changes the text.
 */
const onlyHostChanges = EditorState.transactionFilter.of((tr) => (tr.docChanged && !tr.annotation(fromHost) ? [] : tr))

/** Holds the line numbers, which the host's settings can change while the page is open. */
const lineNumbersSlot = new Compartment()

/** Holds the dimming of the tactics, in the same way. */
const dimmingSlot = new Compartment()

/** Starts the editor in `#editor`, and hands it to `host`. */
export function startPage(host: EditorHost) {
  const view = new EditorView({ parent: document.querySelector('#editor')! })
  let shown: PageFile | undefined
  /** The files that aren't being shown, as they were left. */
  const states = new Map<PageFile, EditorState>()
  let lineNumbersShown: LineNumbersShown = 'on'
  let dimsTactics = false
  const detailsToggled = (isShown: boolean) => host.suggestionDetailsToggled?.(isShown)

  const stateOf = (file: PageFile): EditorState =>
    file === shown ? view.state : (states.get(file) ?? createState(file))

  const createState = (file: PageFile) =>
    EditorState.create({
      doc: normalise(file.text),
      extensions: [
        leanFeedback,
        // After the messages, so it's below them in the same tooltip.
        host.hover ? leanHover((pos) => host.hover!(file, pos)) : [],
        mathHover(host.hover && ((pos) => host.hover!(file, pos))),
        host.goToDefinition ? goToDefinition((pos) => host.goToDefinition!(file, pos), host.navigate?.bind(host)) : [],
        host.prepareRename && host.rename
          ? rename({ prepare: (pos) => host.prepareRename!(file, pos), rename: (pos, name) => host.rename!(file, pos, name) })
          : [],
        // Before Lean's suggestions, so that its keys come first.
        abbreviationList,
        host.suggest ? autocomplete((pos) => host.suggest!(file, pos), detailsToggled) : [],
        lineNumbersSlot.of(lineNumbers(lineNumbersShown)),
        // After the other gutters, as the lightbulb goes between them and the text.
        host.hasQuickFixes && host.quickFixes
          ? quickFixes({ has: (from, to) => host.hasQuickFixes!(file, from, to), list: (from, to) => host.quickFixes!(file, from, to) })
          : [],
        host.uses ? nameUses((pos) => host.uses!(file, pos)) : [],
        // The browser's own highlighting of selected text leaves out the math.
        drawSelection(),
        scrollPastEnd(),
        math,
        lineCommandKeys,
        find,
        hostBindsKeys.of(host.bindsKeys === true),
        textEditing,
        highlighting,
        mathNames,
        dimmingSlot.of(dimsTactics ? dimming : []),
        indentGuides,
        EditorState.readOnly.of(!host.editable || file.readOnly === true),
        // A read-only file still has a cursor, for moving around in it, and for the infoview.
        EditorView.editable.of(host.editable),
        file.readOnly ? onlyHostChanges : [],
        EditorView.updateListener.of((update) => {
          if (file !== shown) return
          if (changesSavedText(update)) host.edited(file)
          reportSelection(file, update.state)
        }),
      ],
    })

  const page: Page = {
    show(file) {
      if (file === shown) return
      const state = stateOf(file)
      if (shown) states.set(shown, view.state)
      shown = file
      states.delete(file)
      view.setState(state)
      view.scrollDOM.scrollTop = 0
      reportSelection(file, state)
    },

    textOf: (file) => textWithField(stateOf(file)),

    setText(file, text) {
      const state = stateOf(file)
      const incoming = incomingChange(state, text)
      if (!incoming) return
      const { changes, effects } = incoming
      // Undo can then bring back edits that the new version of the file replaced.
      const annotations = [isolateHistory.of('full'), fromHost.of(true)]
      if (file !== shown) states.set(file, state.update({ changes, effects, annotations }).state)
      // Keeps the same text at the top of the window when lines are added or removed above it.
      else view.dispatch({ changes, annotations, effects: [...effects, view.scrollSnapshot().map(changes) ?? []].flat() })
    },

    beforeReload(file, text) {
      if (file === shown) keepFieldIfReplaced(view, text)
    },

    setDiagnostics: (file, base, diagnostics: Diagnostic[]) =>
      fromLean(file, base, (changes) => setDiagnostics.of(diagnostics.map((d) => mapRange(d, changes)))),

    setProgress: (file, base, progress: Progress[]) =>
      fromLean(file, base, (changes) => setProgress.of(progress.map((p) => mapRange(p, changes)))),

    setGutter: (file, base, marks: GutterMark[]) =>
      fromLean(file, base, (changes) => setGutter.of(marks.map((m) => mapRange(m, changes)))),

    setUnsolvedGoals: (file, base, lines: number[]) =>
      fromLean(file, base, (changes) => setUnsolvedGoals.of(lines.map((pos) => changes.mapPos(pos, 1)))),

    setGutterLook,

    setSuggestionDetails: showSuggestionDetails,

    setLineNumbers(look) {
      setLineNumbersStyle(look)
      if (look.show === lineNumbersShown) return
      lineNumbersShown = look.show
      inEveryFile([lineNumbersSlot.reconfigure(lineNumbers(look.show))])
    },

    setLook(look) {
      applyLook(look)
      const effects: StateEffect<unknown>[] = []
      const redraw = setWhatIsDrawn(look)
      if (redraw) effects.push(redraw)
      if (look.dimsTactics !== dimsTactics) {
        dimsTactics = look.dimsTactics
        effects.push(dimmingSlot.reconfigure(dimsTactics ? dimming : []))
      }
      if (effects.length > 0) inEveryFile(effects)
      // The math may be another size.
      view.requestMeasure()
    },

    select(file, from, to, isCentred) {
      if (file !== shown) return
      selectInText(view, from, to, isCentred)
    },

    restore(file, from, to, top) {
      if (file !== shown) return
      selectInText(view, from, to)
      const { doc } = view.state
      const line = doc.line(Math.min(top + 1, doc.lines))
      view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 0 }) })
    },

    focus: () => view.focus(),

    run(command) {
      if (!shown) return
      if (command === 'find') openFind(view)
      else if (command === 'replace') openReplace(view)
      else if (command === 'findNext') findNext(view)
      else if (command === 'findPrevious') findPrevious(view)
      else if (command === 'goToDefinition' || command === 'goBack' || command === 'goForward') runJump(view, command)
      else if (command === 'suggest') {
        if (view.hasFocus) suggest(view, detailsToggled)
      } else if (command === 'rename') runRename(view)
      else if (command === 'quickFix') runQuickFix(view)
      else if (command === 'editAsMath' || command === 'editAsLean') runMathCommand(view, command)
      // Only for the text or math being typed, not elsewhere in the page, such as in Find.
      else if (isLineCommand(command) && (view.hasFocus || view.state.field(mathState).editing)) runLineCommand(view, command)
    },
  }

  function inEveryFile(effects: StateEffect<unknown>[]) {
    for (const [file, state] of states) states.set(file, state.update({ effects }).state)
    if (shown) view.dispatch({ effects })
  }

  /** The selection last reported to the host, so it's only told about changes. */
  let reported: { file: PageFile; selection: Selection } | undefined
  function reportSelection(file: PageFile, state: EditorState) {
    if (!host.selectionChanged) return
    const selection = selectionInText(state)
    const last = reported?.file === file ? reported.selection : undefined
    if (
      last &&
      last.anchor === selection.anchor &&
      last.head === selection.head &&
      last.math?.from === selection.math?.from &&
      last.math?.to === selection.math?.to
    )
      return
    reported = { file, selection }
    host.selectionChanged(file, selection)
  }

  /** Passes on Lean's feedback on `base`, with its positions moved to the file's text in the page. */
  function fromLean(file: PageFile, base: string, effectFor: (changes: ChangeSet) => StateEffect<unknown>) {
    const state = stateOf(file)
    const effects = effectFor(changesFrom(base, state.doc.toString()))
    if (file === shown) view.dispatch({ effects })
    else states.set(file, state.update({ effects }).state)
  }

  // The line at the top of the window, once scrolling has stopped for a moment.
  let scrollTimer: ReturnType<typeof setTimeout> | undefined
  view.scrollDOM.addEventListener('scroll', () => {
    clearTimeout(scrollTimer)
    scrollTimer = setTimeout(() => {
      if (!shown || !host.scrolled) return
      const block = view.lineBlockAtHeight(view.scrollDOM.getBoundingClientRect().top - view.documentTop)
      host.scrolled(shown, view.state.doc.lineAt(block.from).number - 1)
    }, 200)
  })

  keepFocus(view, (message) => host.log?.(message))

  // The math fonts may load after the text is laid out, changing the heights of lines.
  document.fonts.addEventListener('loadingdone', () => view.requestMeasure())
  host.start(page)
}
