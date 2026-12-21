/**
 * Lean's suggestions for the name being typed in the text, as in VS Code: as you type, after a short pause, or
 * when asked for (Ctrl+Space). They're asked of Lean through the host at the start of a word, and the list is then
 * narrowed here as more is typed. Not in math fields, which have their own list (`symbolList.ts`).
 *
 * Ctrl+Space with the list open shows or hides a panel beside it, with the chosen one's whole type and documentation.
 */
import {
  acceptCompletion,
  autocompletion,
  closeCompletion,
  completionStatus,
  currentCompletions,
  moveCompletionSelection,
  selectedCompletion,
  startCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete'
import { Prec, StateEffect, StateField, type EditorState, type Extension } from '@codemirror/state'
import { EditorView, keymap, showTooltip, type Rect, type Tooltip } from '@codemirror/view'
import '@vscode/codicons/dist/codicon.css'
import { matchNames, typedPartStart } from '../core/completions.ts'
import { highlighting } from './highlighting.ts'
import { hoverHtml } from './hoverHtml.ts'
import type { SuggestionDetails, Suggestions } from './host.ts'
import { hostBindsKeys, isInDrawnMath, mathState, toTextWithField } from './math.ts'

/** Lean's suggestions at a position in the text to save, or `null` if it has none. */
export type AskSuggestions = (pos: number) => Promise<Suggestions | null>

const TYPING_PAUSE_MS = 150
/** Before saying that suggestions are loading, so that it doesn't flash up when Lean is quick, as it is for tactics. */
const LOADING_DELAY_MS = 200
/** Further down the list than anyone looks. */
const MAX_LISTED = 100
/** As in `style.css`. */
const LIST_WIDTH_REM = 36
/** The details go under the list if there's less room than this on both sides of it. */
const MIN_DETAILS_WIDTH_REM = 16
const MAX_DETAILS_WIDTH_REM = 32
const MAX_DETAILS_HEIGHT_REM = 22
/** On the page's root element while the details are shown. */
const SHOWS_DETAILS = 'shows-suggestion-details'

/** A row of the list, with what it needs to be drawn. */
interface Row extends Completion {
  ranges: number[]
  /** Its details, at once if they've been worked out already. */
  getDetails(): SuggestionDetails | Promise<SuggestionDetails>
}

/** VS Code's icons for LSP's kinds of suggestion, as Lean uses them: 23, an event, is a theorem. */
const ICONS: Record<number, string> = {
  2: 'method', 3: 'method', 4: 'method', 5: 'field', 6: 'variable', 7: 'class', 8: 'interface', 9: 'namespace', 10: 'property',
  13: 'enum', 14: 'keyword', 20: 'enum-member', 21: 'constant', 22: 'structure', 23: 'event', 25: 'parameter',
}

function isInCommentOrString(state: EditorState, pos: number): boolean {
  let isIn = false
  state.field(highlighting, false)?.between(Math.max(0, pos - 1), pos, (from, _to, decoration) => {
    if (from < pos && /lean-(comment|string)/.test(String(decoration.spec.class))) isIn = true
  })
  return isIn
}

/** Says that suggestions are loading, for the word that starts here. */
const showLoading = StateEffect.define<number>()

const drawLoading = () => {
  const dom = document.createElement('div')
  dom.className = 'suggestions suggestions-loading'
  dom.setAttribute('role', 'status')
  dom.textContent = 'Loading suggestions…'
  return { dom }
}

/** The box shown where the list will be, until it's there, there's nothing to list, or another word is started. */
const loadingBox = StateField.define<Tooltip | null>({
  create: () => null,
  update(box, tr) {
    for (const effect of tr.effects) if (effect.is(showLoading)) box = { pos: effect.value, create: drawLoading }
    if (!box || completionStatus(tr.state) !== 'pending') return null
    const pos = tr.changes.mapPos(box.pos, -1)
    const { head } = tr.state.selection.main
    if (head < pos || typedPartStart(tr.state.sliceDoc(pos, head), true) !== 0) return null
    return pos === box.pos ? box : { ...box, pos }
  },
  provide: (field) => showTooltip.from(field),
})

const source = (ask: AskSuggestions) => async (context: CompletionContext): Promise<CompletionResult | null> => {
  const { state, pos, explicit } = context
  if (state.readOnly || state.field(mathState).editing || isInDrawnMath(state, pos) || isInCommentOrString(state, pos)) return null
  const line = state.doc.lineAt(pos)
  const start = typedPartStart(line.text.slice(0, pos - line.from), explicit)
  if (start === null) return null
  const from = line.from + start
  placeList(context.view, from, pos)
  const loading = setTimeout(() => {
    const { view } = context
    if (!view || context.aborted || completionStatus(view.state) !== 'pending') return
    // The last list stays while Lean is asked for more.
    if (!view.dom.querySelector('.cm-tooltip-autocomplete')) view.dispatch({ effects: showLoading.of(from) })
  }, LOADING_DELAY_MS)
  const suggestions = await ask(toTextWithField(state, pos)).catch(() => null)
  clearTimeout(loading)
  if (!suggestions || suggestions.names.length === 0) return null
  const { names, kinds, isIncomplete } = suggestions
  const details = new Map<number, SuggestionDetails | Promise<SuggestionDetails>>()
  const asked = state.sliceDoc(from, pos)

  /** The list for `typed`, from those in `among` (indices of names) if it's only been narrowed. */
  const listFor = (typed: string, from: number, among?: number[]): CompletionResult => {
    const matches = matchNames(among ? among.map((i) => names[i]!) : names, typed)
    const indices = matches.map(({ index }) => (among ? among[index]! : index))
    // Nothing to suggest if it's all been typed.
    const isDone = matches.length === 1 && names[indices[0]!] === typed
    const options = (isDone ? [] : matches.slice(0, MAX_LISTED)).map(({ ranges }, i): Row => {
      const index = indices[i]!
      const getDetails = () => {
        if (!details.has(index)) {
          const asking = suggestions.detailsOf(index).catch(() => ({}))
          details.set(index, asking)
          void asking.then((found) => details.set(index, found))
        }
        return details.get(index)!
      }
      return { label: names[index]!, type: String(kinds[index]), ranges, getDetails, info: drawDetails }
    })
    return {
      from,
      options,
      filter: false,
      getMatch: (completion) => (completion as Row).ranges,
      update(_current, newFrom, to, { state: newState }) {
        const now = newState.sliceDoc(newFrom, to)
        // Lean is asked again for another word, or if it left some out.
        if (isIncomplete || !now.startsWith(asked) || typedPartStart(now, true) !== 0) return null
        return listFor(now, newFrom, now.startsWith(typed) ? indices : undefined)
      },
    }
  }
  return listFor(asked, from)
}

/**
 * Has the list down and to the right of the cursor, as VS Code does, where CodeMirror has it at the start of the
 * word, unless there's no room there. It stays there as more is typed.
 */
function placeList(view: EditorView | undefined, from: number, pos: number) {
  view?.requestMeasure({
    read() {
      const start = view.coordsAtPos(from)
      const cursor = view.coordsAtPos(pos)
      if (!start || !cursor) return 0
      const { clientWidth } = document.documentElement
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
      const width = Math.min(LIST_WIDTH_REM * rem, clientWidth * 0.9)
      return Math.max(0, Math.min(cursor.left - start.left, clientWidth - width - start.left))
    },
    write: (shift) => view.dom.style.setProperty('--suggestions-shift', `${shift}px`),
  })
}

function drawIcon({ type }: Completion): Node {
  const icon = document.createElement('span')
  icon.className = `suggestion-icon codicon codicon-symbol-${ICONS[Number(type)] ?? 'misc'}`
  return icon
}

const waiting = new WeakMap<Element, () => void>()
/** Asks for each row's type when it comes into view, as Lean works each one out. */
const inView = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue
    inView.unobserve(target)
    waiting.get(target)?.()
  }
})

function drawType(completion: Completion): Node {
  const dom = document.createElement('span')
  dom.className = 'suggestion-type'
  // Something to be in view.
  dom.textContent = '\u00a0'
  waiting.set(dom, () => {
    void Promise.resolve((completion as Row).getDetails()).then(({ type }) => {
      if (type) dom.textContent = type.replace(/\s+/g, ' ')
    })
  })
  inView.observe(dom)
  return dom
}

/**
 * The panel's contents. It's drawn even while the panel is hidden, as CodeMirror only asks for it when the choice
 * changes, and is empty until Lean has answered, which leaves the panel hidden (`style.css`).
 */
function drawDetails(completion: Completion): Node {
  const dom = document.createElement('div')
  dom.className = 'suggestion-details'
  // Clicking or scrolling it leaves the keyboard in the text, or the list would close.
  dom.addEventListener('mousedown', (event) => event.preventDefault())
  const fill = ({ type, documentation }: SuggestionDetails) => {
    const parts = [type && `\`\`\`lean\n${type}\n\`\`\``, documentation].filter((part) => part?.trim())
    dom.innerHTML = hoverHtml(parts as string[])
  }
  const details = (completion as Row).getDetails()
  if (details instanceof Promise) void details.then(fill)
  else fill(details)
  return dom
}

/**
 * Puts the details to the right of the list, or the left if there's only room there. If there's little on either
 * side, they go under the list, or over it if it's above the line being typed, and so never over that line.
 */
function placeDetails(view: EditorView, list: Rect, _option: Rect, _details: Rect, space: Rect) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
  const isAbove = view.dom.querySelector('.cm-tooltip-autocomplete.cm-tooltip-above') !== null
  const right = space.right - list.right
  const left = list.left - space.left
  const isBeside = Math.max(right, left) >= MIN_DETAILS_WIDTH_REM * rem
  let side: 'top' | 'bottom' = isAbove ? 'bottom' : 'top'
  let offset = -1
  let width = space.right - list.left
  let height = isAbove ? list.bottom - space.top : space.bottom - list.top
  let place = 'under'
  if (isBeside) {
    const isRight = right >= MIN_DETAILS_WIDTH_REM * rem
    width = isRight ? right : left
    place = isRight ? 'right' : 'left'
  } else {
    const beyond = isAbove ? list.top - space.top : space.bottom - list.bottom
    const pastLine = list.bottom - list.top + view.defaultLineHeight + 4
    const across = isAbove ? space.bottom - list.top - pastLine : list.bottom - pastLine - space.top
    const isBeyond = beyond >= 8 * rem || beyond >= across
    height = isBeyond ? beyond : across
    offset = isBeyond ? list.bottom - list.top - 1 : pastLine
    // Past the line being typed is the other way from the list.
    if (!isBeyond) side = isAbove ? 'top' : 'bottom'
  }
  const maxWidth = Math.min(MAX_DETAILS_WIDTH_REM * rem, width - 4)
  const maxHeight = Math.min(MAX_DETAILS_HEIGHT_REM * rem, height - 4)
  return {
    style: `${side}: ${offset}px; max-width: ${maxWidth}px; max-height: ${maxHeight}px`,
    class: `cm-completionInfo-${place}`,
  }
}

/** Shows or hides the panel of details, for all lists of suggestions from now on. */
export function showSuggestionDetails(isShown: boolean) {
  document.documentElement.classList.toggle(SHOWS_DETAILS, isShown)
}

/** Enter or Tab. If it's all been typed already, the key does what it normally does, such as a new line after `rfl`. */
function accept(view: EditorView): boolean {
  const chosen = selectedCompletion(view.state)
  if (!chosen) return false
  const { head } = view.state.selection.main
  const line = view.state.doc.lineAt(head)
  const before = line.text.slice(0, head - line.from)
  const start = typedPartStart(before, true)
  if (start !== null && before.slice(start) === chosen.label) {
    closeCompletion(view)
    return false
  }
  return acceptCompletion(view)
}

const KEYS: Record<string, (view: EditorView) => boolean> = {
  ArrowDown: moveCompletionSelection(true),
  ArrowUp: moveCompletionSelection(false),
  PageDown: moveCompletionSelection(true, 'page'),
  PageUp: moveCompletionSelection(false, 'page'),
  Enter: accept,
  Tab: accept,
  Escape: closeCompletion,
}

/** Told when the panel of details is shown or hidden. */
export type DetailsToggled = (isShown: boolean) => void

/** Ctrl+Space: asks for suggestions at the cursor or, if they're listed already, shows or hides their details. */
export function suggest(view: EditorView, toggled: DetailsToggled): boolean {
  if (currentCompletions(view.state).length > 0) {
    const isShown = !document.documentElement.classList.contains(SHOWS_DETAILS)
    showSuggestionDetails(isShown)
    toggled(isShown)
    return true
  }
  return view.state.field(mathState).editing === null && startCompletion(view)
}

export const autocomplete = (ask: AskSuggestions, toggled: DetailsToggled): Extension => [
  autocompletion({
    override: [source(ask)],
    activateOnTypingDelay: TYPING_PAUSE_MS,
    defaultKeymap: false,
    icons: false,
    maxRenderedOptions: MAX_LISTED,
    tooltipClass: () => 'suggestions',
    positionInfo: placeDetails,
    addToOptions: [
      { render: drawIcon, position: 20 },
      { render: drawType, position: 80 },
    ],
  }),
  loadingBox,
  // Before the math's own keys, such as ↑ and ↓, some of which are handled as events too.
  Prec.highest(
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false
        if (completionStatus(view.state) === null || !KEYS[event.key]?.(view)) return false
        event.preventDefault()
        return true
      },
    }),
  ),
  // A host that binds the key runs `suggest` itself.
  keymap.of([{ key: 'Ctrl-Space', run: (view) => !view.state.facet(hostBindsKeys) && suggest(view, toggled) }]),
]
