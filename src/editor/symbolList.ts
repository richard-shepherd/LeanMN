/**
 * The list of symbols shown while a `\command` is typed in a math field. MathLive has its own, but of
 * all of LaTeX, much of which has no Lean version, and it can't be given another list. The command itself
 * is still MathLive's: it's in the field's math, and choosing from the list types the rest of it.
 */
import type { MathfieldElement } from 'mathlive'
import { SYMBOLS } from '../core/fromLatex.ts'
import { renderMath } from '../ui/math.ts'
import { fieldSymbol, noteChoice } from './typedKeys.ts'
import { ABBREVIATIONS, LEAN_COMMANDS, caretX, commandBeforeCursor, completeCommand } from './typing.ts'

export interface ListedSymbol {
  /** What's typed for it, without the backslash. */
  name: string
  /** Its LaTeX, for drawing it. */
  latex: string
}

/** Drawn with something in them, as they're nothing on their own. */
const EXAMPLES: Record<string, string> = { frac: 'a/b', sqrt: '\\sqrt{x}', pmod: '\\mathrm{mod}' }

/** MathLive doesn't have these. `\N`, `\Z`, `\Q` and `\C` are the same. */
const NOT_IN_MATHLIVE = ['naturals', 'integers', 'rationals', 'complexes']

const lean = new Map(SYMBOLS)
for (const name of NOT_IN_MATHLIVE) lean.delete(name)
for (const [name, latex] of Object.entries(ABBREVIATIONS)) lean.set(name, lean.get(latex.slice(1))!)
for (const name of Object.keys(LEAN_COMMANDS)) lean.set(name, fieldSymbol(name)!)
/** Shortest first, as the most used have short names. */
const names = [...lean.keys()].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))

/** Every name that can be listed. */
export const listedNames: readonly string[] = names

/** The symbols whose names start with `typed`. Where several names give the same Lean, only the shortest is listed. */
export function symbolsFor(typed: string): ListedSymbol[] {
  if (!typed) return []
  const seen = new Set<string>()
  return names
    .filter((name) => name.startsWith(typed) && !seen.has(lean.get(name)!) && seen.add(lean.get(name)!))
    .map((name) => ({ name, latex: EXAMPLES[name] ?? ABBREVIATIONS[name] ?? LEAN_COMMANDS[name] ?? `\\${name}` }))
}

interface OpenList {
  typed: string
  symbols: ListedSymbol[]
  chosen: number
  dom: HTMLElement
  /**
   * The cursor when the list opened, from the field's left. The list stays there as more is typed. It's hidden
   * until this is known.
   */
  x: number | null
}

const lists = new WeakMap<MathfieldElement, OpenList>()

/** Shows the list whenever a `\command` is being typed in the field. */
export function setUpSymbolList(field: MathfieldElement) {
  field.popoverPolicy = 'off'
  const update = () => updateList(field)
  for (const event of ['input', 'selection-change', 'mode-change']) field.addEventListener(event, update)
  const close = () => closeList(field)
  for (const event of ['blur', 'unmount']) field.addEventListener(event, close)
}

/** Deals with a key while the list is open. Returns true if that's all it should do. */
export function handleSymbolKey(field: MathfieldElement, event: KeyboardEvent): boolean {
  const list = lists.get(field)
  if (!list || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false
  const { length } = list.symbols
  if (event.key === 'ArrowDown') choose(list, (list.chosen + 1) % length)
  else if (event.key === 'ArrowUp') choose(list, (list.chosen + length - 1) % length)
  // Not space, which finishes the command as typed (MathLive does that): `\ln` and a space mustn't give `\lnot`.
  else if (event.key === 'Enter' || event.key === 'Tab') accept(field, list.symbols[list.chosen]!)
  else return false
  return true
}

function accept(field: MathfieldElement, { name }: ListedSymbol) {
  const rest = name.slice(lists.get(field)!.typed.length)
  noteChoice(field, name)
  closeList(field)
  if (rest) field.executeCommand(['typedText', rest])
  completeCommand(field)
}

function updateList(field: MathfieldElement) {
  const typed = field.isConnected ? commandBeforeCursor(field) : null
  const open = lists.get(field)
  if (typed !== null && open?.typed === typed) return
  const symbols = typed === null ? [] : symbolsFor(typed)
  if (typed === null || symbols.length === 0) {
    closeList(field)
    return
  }
  const dom = open?.dom ?? document.createElement('ul')
  dom.replaceChildren(...symbols.map((symbol) => drawSymbol(field, symbol, typed)))
  const list = { typed, symbols, chosen: 0, dom, x: open?.x ?? null }
  lists.set(field, list)
  if (!open) {
    dom.className = 'symbol-list'
    // Clicking in the list, or on its scroll bar, mustn't take the focus from the field.
    dom.addEventListener('pointerdown', (event) => event.preventDefault())
    dom.addEventListener('mousedown', (event) => event.preventDefault())
    document.body.append(dom)
    const move = () => (dom.isConnected ? place(field) : stop())
    const stop = () => {
      document.removeEventListener('scroll', move, true)
      window.removeEventListener('resize', move)
    }
    document.addEventListener('scroll', move, true)
    window.addEventListener('resize', move)
    // MathLive reports a letter before drawing it, which it does in the next frame. The cursor is only right after that.
    dom.style.visibility = 'hidden'
    requestAnimationFrame(() => setTimeout(() => {
      const current = lists.get(field)
      if (current?.dom !== dom) return
      current.x = caretX(field) - field.getBoundingClientRect().left
      place(field)
      dom.style.visibility = ''
    }))
  }
  choose(list, 0)
  place(field)
}

function closeList(field: MathfieldElement) {
  lists.get(field)?.dom.remove()
  lists.delete(field)
}

function choose(list: OpenList, index: number) {
  list.dom.children[list.chosen]?.classList.remove('chosen')
  list.chosen = index
  const row = list.dom.children[index]!
  row.classList.add('chosen')
  row.scrollIntoView({ block: 'nearest' })
}

function drawSymbol(field: MathfieldElement, symbol: ListedSymbol, typed: string): HTMLElement {
  // In text style, `∑` and `∏` are small enough for a row.
  return drawRow(renderMath(`\\textstyle ${symbol.latex}`, 'span'), symbol.name, typed, () => accept(field, symbol))
}

/** A row of a list of symbols, also used for Lean's abbreviations in the text (`abbreviationList.ts`). */
export function drawRow(symbol: HTMLElement, name: string, typed: string, choose: () => void): HTMLElement {
  const row = document.createElement('li')
  const label = document.createElement('span')
  label.className = 'symbol-name'
  const start = document.createElement('b')
  start.textContent = `\\${typed}`
  label.append(start, name.slice(typed.length))
  row.append(symbol, label)
  row.addEventListener('click', choose)
  return row
}

/**
 * Puts the list below the field, or above if there's no room, and to the right of where the cursor was when it
 * opened, as VS Code does.
 */
function place(field: MathfieldElement) {
  const { dom, x } = lists.get(field)!
  if (x === null) return
  const GAP = 5
  const box = field.getBoundingClientRect()
  dom.style.left = `${Math.max(0, Math.min(box.left + x, document.documentElement.clientWidth - dom.offsetWidth))}px`
  const isBelow = box.bottom + GAP + dom.offsetHeight <= window.innerHeight || box.top < window.innerHeight - box.bottom
  dom.classList.toggle('below', isBelow)
  dom.style.top = `${isBelow ? box.bottom + GAP : box.top - GAP - dom.offsetHeight}px`
}
