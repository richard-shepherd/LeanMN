/**
 * The list of Lean's abbreviations shown while one is typed in the text, such as `\l` for ←: the math fields' list
 * (`symbolList.ts`), for the text around the math. VS Code's Lean has none; it only underlines what's typed. Typing
 * still replaces an abbreviation as before (`abbreviations.ts`): the list only adds a choice of the others it could
 * become. ↑ and ↓ choose, Tab or Enter take the chosen one, Esc closes the list, and a space finishes what's typed.
 */
import { Prec, StateEffect, StateField, type EditorState, type Extension, type Transaction } from '@codemirror/state'
import { EditorView, showTooltip, type Tooltip } from '@codemirror/view'
import { abbreviationBefore, abbreviationsFor, chooseAbbreviation, type ListedAbbreviation } from './abbreviations.ts'
import { isInDrawnMath, openWithSymbol } from './math.ts'
import { drawRow } from './symbolList.ts'

interface OpenList {
  /** Where the backslash is. */
  from: number
  /** What's been typed after it. */
  typed: string
  items: ListedAbbreviation[]
  chosen: number
  tooltip: Tooltip
}

const choose = StateEffect.define<number>()
const close = StateEffect.define<null>()

/** The abbreviation just before the cursor, and what it could become, if anything. */
function find(state: EditorState): Pick<OpenList, 'from' | 'typed' | 'items'> | null {
  const { main } = state.selection
  if (state.selection.ranges.length > 1 || !main.empty || isInDrawnMath(state, main.head)) return null
  const typed = abbreviationBefore(state.sliceDoc(state.doc.lineAt(main.head).from, main.head))
  const items = typed ? abbreviationsFor(typed) : []
  return typed && items.length > 0 ? { from: main.head - typed.length - 1, typed, items } : null
}

function update(list: OpenList | null, tr: Transaction): OpenList | null {
  if (tr.effects.some((e) => e.is(close))) return null
  for (const e of tr.effects) if (e.is(choose) && list) list = { ...list, chosen: e.value }
  // It opens only as an abbreviation is typed, not when the cursor is put after one.
  const isTyping = tr.isUserEvent('input.type') || tr.isUserEvent('delete.backward')
  if (!isTyping) {
    // Moving the cursor closes it; it's kept through edits made elsewhere, by VS Code for example.
    if (!list || tr.selection) return null
    if (!tr.docChanged) return list
  }
  const found = find(tr.state)
  if (!found) return null
  if (list && found.from === list.from && found.typed === list.typed) return { ...list, items: found.items }
  if (list && !isTyping) return null
  return { ...found, chosen: 0, tooltip: { pos: found.from, above: false, create: drawList } }
}

const openList = StateField.define<OpenList | null>({
  create: () => null,
  update,
  provide: (field) => showTooltip.from(field, (list) => list?.tooltip ?? null),
})

function drawList(view: EditorView) {
  const dom = document.createElement('ul')
  dom.className = 'symbol-list'
  // Clicking in the list, or on its scroll bar, mustn't take the focus from the text.
  dom.addEventListener('mousedown', (event) => event.preventDefault())
  let drawn: string | null = null
  let shown = -1
  // CodeMirror keeps this element as more is typed, so its rows have to be drawn again for that.
  const show = () => {
    const list = view.state.field(openList)
    if (!list) return
    if (list.typed !== drawn) {
      dom.replaceChildren(...list.items.map((item, i) => {
        const symbol = document.createElement('span')
        symbol.className = 'symbol'
        symbol.textContent = item.symbol
        return drawRow(symbol, item.name, list.typed, () => accept(view, i))
      }))
      drawn = list.typed
      shown = -1
    }
    if (list.chosen === shown) return
    dom.children[shown]?.classList.remove('chosen')
    dom.children[list.chosen]?.classList.add('chosen')
    dom.children[list.chosen]?.scrollIntoView({ block: 'nearest' })
    shown = list.chosen
  }
  show()
  return { dom, mount: () => { shown = -1; show() }, update: show }
}

/** Puts the symbol for the `index`th abbreviation listed in place of what's typed. */
function accept(view: EditorView, index: number): boolean {
  const list = view.state.field(openList)
  const item = list?.items[index]
  if (!list || !item) return false
  const { length, insert, cursor } = chooseAbbreviation(list.typed, item.name)
  const to = list.from + length
  if (openWithSymbol(view, list.from, insert)) return true
  view.dispatch({
    changes: { from: list.from, to, insert },
    selection: { anchor: list.from + cursor },
    scrollIntoView: true,
    userEvent: 'input.complete',
  })
  return true
}

function move(view: EditorView, by: number): boolean {
  const list = view.state.field(openList)!
  const { length } = list.items
  view.dispatch({ effects: choose.of((list.chosen + by + length) % length) })
  return true
}

const KEYS: Record<string, (view: EditorView) => boolean> = {
  ArrowDown: (view) => move(view, 1),
  ArrowUp: (view) => move(view, -1),
  Enter: (view) => accept(view, view.state.field(openList)!.chosen),
  Tab: (view) => accept(view, view.state.field(openList)!.chosen),
  Escape: (view) => (view.dispatch({ effects: close.of(null) }), true),
}

export const abbreviationList: Extension = [
  openList,
  // Before the math's own keys and the text's, such as Tab, which would finish the abbreviation as typed.
  Prec.highest(
    EditorView.domEventHandlers({
      keydown(event, view) {
        if (event.isComposing || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false
        if (!view.state.field(openList) || !KEYS[event.key]?.(view)) return false
        event.preventDefault()
        return true
      },
    }),
  ),
]
