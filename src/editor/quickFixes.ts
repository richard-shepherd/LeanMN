/**
 * Quick fixes, as VS Code's: the edits that Lean offers at the cursor, such as "Try this", asked of it through the host.
 * Ctrl+. lists them, and a lightbulb beside the cursor's line, which can be clicked, says there are some. The host makes
 * the chosen one's edit, which comes back as a change made elsewhere: one undo step. An `[apply]` in one of Lean's messages
 * makes its own without the list.
 *
 * The list closes when the text or the cursor changes, so that a fix is only ever made to the text it was for. The host
 * checks that too.
 */
import { Prec, RangeSet, StateEffect, StateField, type Extension } from '@codemirror/state'
import { EditorView, GutterMarker, ViewPlugin, gutter, showTooltip, type Tooltip } from '@codemirror/view'
import '@vscode/codicons/dist/codicon.css'
import { whenCursorRests } from './cursorRest.ts'
import type { QuickFixes } from './host.ts'
import { finishField, hostBindsKeys, isQuickFixKey, mathState } from './math.ts'
import { under } from './rename.ts'
import { fixFor } from './tryThis.ts'

/** Asks the host about a range of the text: the selection, or the cursor. */
export interface AskQuickFixes {
  has(from: number, to: number): Promise<boolean>
  list(from: number, to: number): Promise<QuickFixes>
}

/** Before saying that Lean is being asked, so that it doesn't flash up when Lean is quick. */
const LOOKING_DELAY_MS = 400
const TEXT_CHANGED = 'The text changed meanwhile, so nothing was done. Try again.'

interface Shown {
  tooltip: Tooltip
  /** What's listed. A note has none. */
  fixes?: QuickFixes
  chosen: number
}

const setShown = StateEffect.define<Shown | null>()
const choose = StateEffect.define<number>()

/** The list, or a note saying why there isn't one. */
const shown = StateField.define<Shown | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setShown)) return effect.value
      if (effect.is(choose) && value) value = { ...value, chosen: effect.value }
    }
    return tr.docChanged || tr.selection ? null : value
  },
  provide: (field) => showTooltip.from(field, (value) => value?.tooltip ?? null),
})

const close = (view: EditorView) => view.dispatch({ effects: setShown.of(null) })

/** At the cursor, unless `pos` says where. */
function showNote(view: EditorView, text: string, pos = view.state.selection.main.head) {
  const create = () => {
    const dom = document.createElement('div')
    dom.className = 'rename-note'
    dom.setAttribute('role', 'alert')
    dom.textContent = text
    return under(view, dom)
  }
  view.dispatch({ effects: setShown.of({ tooltip: { pos, create }, chosen: 0 }) })
}

function drawList(view: EditorView, fixes: QuickFixes) {
  const dom = document.createElement('ul')
  dom.className = 'symbol-list quick-fixes'
  dom.setAttribute('role', 'listbox')
  // Clicking in the list, or on its scroll bar, mustn't take the focus from the text, which would close it.
  dom.addEventListener('mousedown', (event) => event.preventDefault())
  dom.append(...fixes.titles.map((title, i) => {
    const row = document.createElement('li')
    row.setAttribute('role', 'option')
    row.textContent = title.replace(/\s+/g, ' ')
    row.title = title
    row.addEventListener('click', () => void accept(view, i))
    return row
  }))
  const showChosen = () => {
    const chosen = view.state.field(shown)?.chosen ?? 0
    ;[...dom.children].forEach((row, i) => {
      row.classList.toggle('chosen', i === chosen)
      row.setAttribute('aria-selected', String(i === chosen))
    })
    dom.children[chosen]?.scrollIntoView({ block: 'nearest' })
  }
  return { ...under(view, dom, showChosen), update: showChosen }
}

/** Lists the fixes at the cursor. Math being typed is finished first, as for a line command. */
async function openList(view: EditorView, ask: AskQuickFixes) {
  finishField(view)
  if (view.state.readOnly) return showNote(view, "This file can't be edited.")
  close(view)
  const { doc, selection } = view.state
  const isSame = () => view.state.doc === doc && view.state.selection.eq(selection) && !view.state.field(mathState).editing
  const looking = setTimeout(() => isSame() && showNote(view, 'Looking for quick fixes…'), LOOKING_DELAY_MS)
  let fixes: QuickFixes | undefined
  let problem = 'No quick fixes here.'
  try {
    fixes = await ask.list(selection.main.from, selection.main.to)
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e)
  }
  clearTimeout(looking)
  // Something else was done while Lean was answering.
  if (!isSame()) return
  if (!fixes || fixes.titles.length === 0) return showNote(view, problem)
  const found = fixes
  const tooltip = { pos: selection.main.head, create: () => drawList(view, found) }
  view.dispatch({ effects: setShown.of({ tooltip, fixes, chosen: 0 }) })
}

async function accept(view: EditorView, index: number) {
  const fixes = view.state.field(shown)?.fixes
  if (!fixes) return
  close(view)
  const problem = await fixes.apply(index).catch((e: unknown) => (e instanceof Error ? e.message : String(e)))
  if (problem) showNote(view, problem)
}

function move(view: EditorView, by: number) {
  const { fixes, chosen } = view.state.field(shown)!
  const { length } = fixes!.titles
  view.dispatch({ effects: choose.of((chosen + by + length) % length) })
}

const KEYS: Record<string, (view: EditorView) => void> = {
  ArrowDown: (view) => move(view, 1),
  ArrowUp: (view) => move(view, -1),
  Enter: (view) => void accept(view, view.state.field(shown)!.chosen),
  Tab: (view) => void accept(view, view.state.field(shown)!.chosen),
  Escape: close,
}

/** Whether there are fixes for the cursor's place, for the lightbulb. */
const setHasFixes = StateEffect.define<boolean>()

class Lightbulb extends GutterMarker {
  override eq() {
    return true
  }

  override toDOM(view: EditorView) {
    const dom = document.createElement('button')
    dom.className = 'lightbulb codicon codicon-light-bulb'
    // Without the key where the host binds it, as it may have been changed, and an extension can't look that up.
    dom.title = view.state.facet(hostBindsKeys) ? 'Show Quick Fixes' : 'Show Quick Fixes (Ctrl+.)'
    // Not reached with Tab: Ctrl+. does the same.
    dom.tabIndex = -1
    dom.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })
    dom.addEventListener('click', () => {
      view.focus()
      runQuickFix(view)
    })
    return dom
  }
}
const lightbulb = new Lightbulb()

/** The start of the line with the lightbulb. It goes as soon as the text changes or the cursor leaves the line. */
const bulbLine = StateField.define<number | null>({
  create: () => null,
  update(line, tr) {
    const { from } = tr.newDoc.lineAt(tr.newSelection.main.head)
    for (const effect of tr.effects) if (effect.is(setHasFixes)) return effect.value ? from : null
    return tr.docChanged || from !== line || tr.state.field(mathState).editing ? null : line
  },
})

const askers = new WeakMap<EditorView, AskQuickFixes>()

/** Lists the fixes at the cursor, in the text or an open math field, but not elsewhere, such as in Find. */
export function runQuickFix(view: EditorView) {
  const ask = askers.get(view)
  if (ask && (view.hasFocus || view.state.field(mathState).editing)) void openList(view, ask)
}

/** Says why nothing was done, at the cursor. */
export const sayTextChanged = (view: EditorView) => showNote(view, TEXT_CHANGED)

/** Whether `[apply]` can be clicked in Lean's messages. */
export const canApplySuggestions = (view: EditorView) => askers.has(view) && !view.state.readOnly

/**
 * Makes the fix for an `[apply]`'s `suggestion`, in a message about `from` to `to`. The cursor can be anywhere, so notes
 * go by the message. Any math being typed has to be finished already, as that can move the message.
 */
export async function applySuggestion(view: EditorView, suggestion: string, from: number, to: number) {
  const ask = askers.get(view)
  if (!ask) return
  close(view)
  const { doc } = view.state
  const isSame = () => view.state.doc === doc && !view.state.field(mathState).editing
  const looking = setTimeout(() => isSame() && showNote(view, 'Looking for the edit…', from), LOOKING_DELAY_MS)
  let problem: string | undefined
  try {
    const fixes = await ask.list(from, to)
    const index = fixFor(suggestion, fixes.titles)
    if (!isSame()) problem = TEXT_CHANGED
    else if (index < 0) problem = "Couldn't tell which edit this is. Try the infoview, or Quick Fix."
    else problem = await fixes.apply(index)
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e)
  }
  clearTimeout(looking)
  if (problem) showNote(view, problem, view.state.doc === doc ? from : undefined)
  else if (view.state.field(shown)) close(view)
}

/** The lightbulb's gutter takes no room, and is drawn over the space before the text, so it has to come last. */
export const quickFixes = (ask: AskQuickFixes): Extension => [
  shown,
  bulbLine,
  gutter({
    class: 'quick-fix-gutter',
    markers: (view) => {
      const line = view.state.field(bulbLine)
      return line === null ? RangeSet.empty : RangeSet.of([lightbulb.range(line)])
    },
  }),
  whenCursorRests<boolean>({
    ask(view) {
      if (view.state.readOnly || view.state.field(mathState).editing) return undefined
      const { from, to } = view.state.selection.main
      return ask.has(from, to)
    },
    show: (view, hasFixes = false) => {
      if (hasFixes !== (view.state.field(bulbLine) !== null)) view.dispatch({ effects: setHasFixes.of(hasFixes) })
    },
  }),
  // Before the math's own keys and the text's, such as ↑ and ↓.
  Prec.highest(
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false
        const value = view.state.field(shown)
        const key = KEYS[event.key]
        if (!value || !key || (!value.fixes && event.key !== 'Escape')) return false
        event.preventDefault()
        key(view)
        return true
      },
      blur(_event, view) {
        setTimeout(() => {
          if (view.dom.isConnected && !view.hasFocus && view.state.field(shown, false)) close(view)
        })
      },
    }),
  ),
  ViewPlugin.fromClass(
    class {
      private readonly view: EditorView
      // Caught on its way in, before a math field can use it.
      private readonly onKey = (event: KeyboardEvent) => {
        if (!isQuickFixKey(event) || this.view.state.facet(hostBindsKeys)) return
        event.preventDefault()
        event.stopPropagation()
        runQuickFix(this.view)
      }

      constructor(view: EditorView) {
        this.view = view
        askers.set(view, ask)
        view.dom.addEventListener('keydown', this.onKey, true)
      }

      destroy() {
        this.view.dom.removeEventListener('keydown', this.onKey, true)
      }
    },
  ),
]
