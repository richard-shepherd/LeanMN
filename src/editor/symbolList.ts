/**
 * The list of symbols shown while a `\command` is typed in a math field: Lean's abbreviations, as in the text's list
 * (`abbreviationList.ts`), then the field's own names, for the symbols that a field can hold. The first is what a space gives,
 * even if that turns the field into Lean. MathLive has a list too, but of all of LaTeX, and it can't be given another.
 * The command itself is still MathLive's: it's in the field's math.
 */
import type { MathfieldElement } from 'mathlive'
import { SYMBOLS } from '../core/fromLatex.ts'
import { renderMath } from '../ui/math.ts'
import { abbreviationNames, abbreviationSymbols, nameStarting } from './abbreviations.ts'
import { commandKey, latexFor } from './rawLean.ts'
import { fieldSymbol, noteChoice } from './typedKeys.ts'
import { ABBREVIATIONS, LEAN_COMMANDS, caretX, commandBeforeCursor, completeCommand, isIntegers, textBeforeCommand } from './typing.ts'

export interface ListedSymbol {
  /** What's typed for it, without the backslash. */
  name: string
  /** Its LaTeX, for drawing it. */
  latex?: string
  /** For one with no LaTeX that can be drawn by itself, its symbol. */
  symbol?: string
}

/** Drawn with something in them, as they're nothing on their own. */
const EXAMPLES: Record<string, string> = { frac: 'a/b', sqrt: '\\sqrt{x}', pmod: '\\mathrm{mod}' }

/** MathLive doesn't have these. `\N`, `\Z`, `\Q` and `\C` are the same. */
const NOT_IN_MATHLIVE = ['naturals', 'integers', 'rationals', 'complexes']

/** The Lean for each of the field's own names. Where one is also Lean's, for another symbol, the field's is used, as in `\times`. */
const own = new Map(SYMBOLS)
for (const name of NOT_IN_MATHLIVE) own.delete(name)
for (const [name, latex] of Object.entries(ABBREVIATIONS)) own.set(name, own.get(latex.slice(1))!)
for (const name of Object.keys(LEAN_COMMANDS)) own.set(name, fieldSymbol(name)!)
/** Shortest first, as the most used have short names. */
const ownNames = [...own.keys()].sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
const isOwn = (name: string) => own.has(name)

/** Every name that can be listed, apart from those that turn the field into Lean. */
export const listedNames: readonly string[] = [
  ...abbreviationNames.filter((name) => isOwn(name) || latexFor(abbreviationSymbols[name]!, '') !== undefined),
  ...ownNames.filter((name) => !(name in abbreviationSymbols)),
]

function listed(name: string, before: string): ListedSymbol {
  if (isIntegers(name, before)) return { name, latex: 'ℤ' }
  if (isOwn(name)) return { name, latex: EXAMPLES[name] ?? ABBREVIATIONS[name] ?? LEAN_COMMANDS[name] ?? `\\${name}` }
  const symbol = abbreviationSymbols[name]!
  const latex = latexFor(symbol, '')
  // An exponent is nothing by itself.
  return latex === undefined || latex.startsWith('^') ? { name, symbol } : { name, latex }
}

/** The name that a space after `typed` finishes it as, if any. */
function finishedBySpace(typed: string, canBecomeLean: boolean): string | undefined {
  const what = commandKey('', typed, ' ')
  if (what === 'field') return isOwn(typed) ? typed : undefined
  return what === 'wait' || (what === 'lean' && !canBecomeLean) ? undefined : nameStarting(typed)
}

/**
 * The symbols whose names start with `typed`, which comes after `before`. Where several names give the same Lean, only the first is
 * listed. In a comment, a field can't become Lean.
 */
export function symbolsFor(typed: string, before = '', canBecomeLean = true): ListedSymbol[] {
  if (!typed) return []
  const first = finishedBySpace(typed, canBecomeLean)
  const seen = new Set<string>()
  return [...(first === undefined ? [] : [first]), ...listedNames.filter((name) => name.startsWith(typed))]
    .filter((name) => {
      const symbol = isOwn(name) ? fieldSymbol(name, before)! : abbreviationSymbols[name]!
      return !seen.has(symbol) && seen.add(symbol)
    })
    .map((name) => listed(name, before))
}

/** What the list needs of its field. */
interface Owner {
  canBecomeLean: boolean
  /** Finishes the command being typed as Lean's abbreviation `name`. */
  finishAs: (name: string) => void
}

const owners = new WeakMap<MathfieldElement, Owner>()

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
export function setUpSymbolList(field: MathfieldElement, owner: Owner) {
  owners.set(field, owner)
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
  if (!isOwn(name)) {
    closeList(field)
    owners.get(field)!.finishAs(name)
    return
  }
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
  const symbols = typed === null ? [] : symbolsFor(typed, textBeforeCommand(field), owners.get(field)!.canBecomeLean)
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
  const drawn = symbol.latex === undefined ? textSymbol(symbol.symbol!) : renderMath(`\\textstyle ${symbol.latex}`, 'span')
  return drawRow(drawn, symbol.name, typed, () => accept(field, symbol))
}

/** A symbol for a row, in the text's font. */
export function textSymbol(text: string): HTMLElement {
  const symbol = document.createElement('span')
  symbol.className = 'symbol'
  symbol.textContent = text
  return symbol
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
