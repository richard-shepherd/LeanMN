/**
 * What keys do in a math field, where that differs from MathLive's defaults. The aim is that
 * both WA-style math and plain Lean, such as `a * b ^ 2 / 3 + 1`, can be typed and come out right.
 */
import type { MathfieldElement } from 'mathlive'
import { endsWithFunction } from '../core/fromLatex.ts'
import { plainLetter, type FieldLetter } from '../core/renaming.ts'
import type { Names } from '../core/scope.ts'
import type { Piece } from './pieces.ts'
import { ENDING_WORDS } from './slot.ts'

/**
 * What typing these characters gives. This replaces MathLive's own long list, in which `dx` and
 * `in`, for example, turn into symbols.
 */
const SHORTCUTS = { '<=': '\\le', '>=': '\\ge', '!=': '\\ne', '*': '\\cdot' }

/** Lean's abbreviations that MathLive doesn't have, or uses for something else. */
export const ABBREVIATIONS: Record<string, string> = {
  and: '\\land', or: '\\lor',
  a: '\\alpha', b: '\\beta', g: '\\gamma', e: '\\varepsilon', m: '\\mu',
}
const ABBREVIATION = new RegExp(`\\\\(${Object.keys(ABBREVIATIONS).join('|')})(?![a-zA-Z])`, 'g')

/** Sets up a field's typing. It has to be on the page already. */
export function setUpTyping(field: MathfieldElement) {
  field.inlineShortcuts = SHORTCUTS
  field.macros = { ...field.macros, ...ABBREVIATIONS }
}

/** The field's contents, with abbreviations replaced by ordinary LaTeX. */
export const readLatex = (field: MathfieldElement): string => expandAbbreviations(field.value)

const expandAbbreviations = (latex: string): string =>
  latex.replace(ABBREVIATION, (_, name: string) => ABBREVIATIONS[name]!)

/** The parts of MathLive's internal tree that are used here. Its public API doesn't have these. */
interface Atom {
  type: string
  /** The character, in a `\command` that's being typed. */
  value?: string
  rightSibling?: Atom
  parent?: Atom
  parentBranch?: string
  leftSibling?: Atom
  /** For a pair of brackets, the opening one. */
  leftDelim?: string
}

/** What's before the cursor, in the same box or pair of brackets. */
interface Before {
  /** The LaTeX of each item, from left to right. */
  items: string[]
  /** The cursor position just before each item. */
  starts: number[]
  /** Which part of something larger the cursor is in, such as `superscript`, or `body` if it isn't. */
  branch: string
  isNested: boolean
  isInBraces: boolean
}

interface Model {
  at(position: number): Atom
  offsetOf(atom: Atom): number
}

const modelOf = (field: MathfieldElement) => (field as unknown as { _mathfield?: { model?: Model } })._mathfield?.model

function beforeCursor(field: MathfieldElement): Before | null {
  const model = modelOf(field)
  const cursor = model?.at(field.position)
  if (!model || !cursor) return null
  const items: string[] = []
  const starts: number[] = []
  for (let atom: Atom | undefined = cursor; atom && atom.type !== 'first'; atom = atom.leftSibling) {
    items.unshift(field.getElementInfo(model.offsetOf(atom))?.latex ?? '')
    starts.unshift(atom.leftSibling ? model.offsetOf(atom.leftSibling) : 0)
  }
  return { items, starts, branch: cursor.parentBranch ?? 'body', isNested: cursor.parent?.type !== 'root', isInBraces: /^\\(lbrace|\{)$/.test(cursor.parent?.leftDelim ?? '') }
}

/** The cursor's horizontal position on the page. */
export function caretX(field: MathfieldElement): number {
  return (
    field.getElementInfo(field.position)?.bounds?.right ??
    field.getElementInfo(field.position + 1)?.bounds?.left ??
    field.getBoundingClientRect().left
  )
}

/** The name of the `\command` being typed, without its backslash, if the cursor is at the end of one. */
export function commandBeforeCursor(field: MathfieldElement): string | null {
  if (field.mode !== 'latex' || !field.selectionIsCollapsed) return null
  let atom: Atom | undefined = modelOf(field)?.at(field.position)
  const isLetter = (a?: Atom) => a?.type === 'latex' && /^[a-zA-Z]$/.test(a.value ?? '')
  if (isLetter(atom?.rightSibling)) return null
  let name = ''
  for (; isLetter(atom); atom = atom!.leftSibling) name = atom!.value + name
  return atom?.type === 'latex' && atom.value === '\\' ? name : null
}

/** The letters an item is, such as `x`, or `sin`. */
const lettersOf = (atom: Atom | undefined) => (/^\p{L}+$/u.test(atom?.value ?? '') ? atom!.value! : '')

/** The first letter of the name at the cursor, or of the selection, for finding it in the field's Lean. */
export function letterAtCursor(field: MathfieldElement): FieldLetter | undefined {
  const model = modelOf(field)
  if (!model) return undefined
  const { position } = field
  let at: number | undefined
  if (field.selectionIsCollapsed) {
    // The digits and primes after a letter are part of its name: `h₁`, `y'`. Past those, it's the letter before.
    let atom: Atom | undefined = model.at(position)
    while (atom && !lettersOf(atom)) {
      if (atom.type === 'subsup' && /^(_\{?\d+\}?|\^\{?(\\prime)+\}?)+$/.test(field.getElementInfo(model.offsetOf(atom))?.latex ?? '')) atom = atom.leftSibling
      else if (atom.parentBranch === 'subscript' && atom.parent?.type === 'subsup') atom = atom.parent.leftSibling
      else atom = undefined
    }
    if (atom) at = model.offsetOf(atom)
    else if (position < field.lastOffset && lettersOf(model.at(position + 1))) at = position + 1
  } else {
    const [from, to] = field.selection.ranges[0]!
    for (let i = Math.min(from, to) + 1; i <= Math.max(from, to) && at === undefined; i++) if (lettersOf(model.at(i))) at = i
  }
  if (at === undefined) return undefined
  const letter = plainLetter(lettersOf(model.at(at))[0]!)
  let [index, count] = [0, 0]
  for (let i = 0; i <= field.lastOffset; i++) {
    if (i === at) index = count
    count += [...lettersOf(model.at(i))].filter((c) => plainLetter(c) === letter).length
  }
  return { letter, index, count }
}

const SPACE = '\\,'
const isOperator = (item: string | undefined) =>
  item !== undefined &&
  /^([-+*=<>/≤≥≠∧∨·−(]|\\(cdot|times|le|leq|ge|geq|ne|neq|lt|gt|land|wedge|lor|vee|and|or|lparen))$/.test(item.trim())
const isEmpty = (item: string | undefined) => item === undefined || item.includes('\\placeholder')

/**
 * Deals with a key before MathLive does. Returns true if that's all it should do.
 * `names` is only called if it's needed.
 */
export function handleTyping(field: MathfieldElement, event: KeyboardEvent, names: () => Names): boolean {
  // While a \command is being typed, Tab finishes it, as Enter does. MathLive's own Tab wouldn't.
  // If there are symbols listed for it, `symbolList.ts` has already dealt with the key.
  const isPlainTab = event.key === 'Tab' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey
  if (field.mode === 'latex' && isPlainTab) {
    field.executeCommand(['complete', 'accept-all'])
    return true
  }
  // Otherwise, while a \command is being typed, MathLive deals with everything.
  if (field.mode !== 'math' || event.ctrlKey && !event.altKey || event.metaKey || event.isComposing) return false
  const { key } = event
  if (key === 'Tab' && !event.shiftKey) {
    leaveBox(field)
    return true
  }
  if (key.length !== 1) return false
  // MathLive selects the empty box after `/`, and by default a space would leave it.
  if (!field.selectionIsCollapsed) return key === ' '
  let before = beforeCursor(field)
  if (!before) return false

  if (key === ' ') {
    space(field, before, names)
    return true
  }
  // A space is only for separating names, as in `f x`. Before anything else it isn't wanted.
  if (before.items.at(-1) === SPACE && /[^\p{L}\p{N}(\\]/u.test(key)) {
    field.executeCommand('deleteBackward')
    // In Lean, the `+` in `x / f y + 1` isn't part of what x is divided by.
    if (isInBox(before) && isOperator(key)) field.executeCommand('moveAfterParent')
    before = beforeCursor(field)!
  } else if (key === '^' && leftBySpace.get(field) === field.position) {
    // In `x / y ^ 2` and `x ^ y ^ 2`, the power belongs to y.
    field.executeCommand('moveToPreviousChar')
  }
  // A relation can't be in a fraction or exponent, so `x^2/3 = 1` needs nothing special to leave it.
  if (/[=<>≤≥≠!∧∨]/.test(key) && !isEmpty(before.items.at(-1))) {
    while (isInBox(before)) {
      field.executeCommand('moveAfterParent')
      before = beforeCursor(field)!
    }
  }
  const last = before.items.at(-1)
  if (key === '/') selectNumerator(field, before)
  else if (key === '_' && (isEmpty(last) || isOperator(last))) {
    field.insert('\\_')
    return true
  } else if (key === '|') {
    // MathLive would take every `|` as an opening one. `fromLatex` works out which they are, but for the one in `{x | p x}`.
    const isOfSet = before.isInBraces && !isEmpty(last) && !isOperator(last) && !before.items.some((item) => /^(\||\\mid)$/.test(item.trim()))
    field.insert(isOfSet ? '\\mid' : '|')
    return true
  } else if (/\d/.test(key) && last && /^\^(\d|\{\d+\})$/.test(last)) {
    // MathLive leaves an exponent after its first digit, which would make x^10 into x¹ · 0.
    field.executeCommand('moveToPreviousChar')
    field.insert(key)
    field.executeCommand('moveAfterParent')
    return true
  }
  return false
}

const isInBox = ({ branch, isNested }: Before) =>
  isNested && ['superscript', 'subscript', 'below'].includes(branch)

/** Where a space last left a box. */
const leftBySpace = new WeakMap<MathfieldElement, number>()

/**
 * Leaves an exponent, subscript or denominator, as it would end there in Lean. Elsewhere, puts in
 * a space, in case this is a function and its argument.
 */
function space(field: MathfieldElement, before: Before, names: () => Names) {
  const { items } = before
  const last = items.at(-1)
  if (isEmpty(last) || isOperator(last) || last === SPACE) return
  if (isInBox(before) && !endsWithFunction(items.join(' '), names())) {
    field.executeCommand('moveAfterParent')
    if (before.branch !== 'subscript') leftBySpace.set(field, field.position)
  } else field.insert(SPACE)
}

/** Selects everything that `/` divides in Lean, so that `a * b / c` has `a * b` on top. */
function selectNumerator(field: MathfieldElement, { items, starts }: Before) {
  let start = items.length
  for (; start > 0; start--) {
    const item = items[start - 1]!.trim()
    // A line of a longer expression can have a bracket without its partner.
    if (item === ')' || item === '\\rparen') return
    if (!isOperator(item) || /^(\*|·|\\cdot|\\times)$/.test(item)) continue
    const isSign = /^[-−]$/.test(item) && (start === 1 || isOperator(items[start - 2]))
    if (!isSign) break
  }
  if (start === items.length || isOperator(items.at(-1)) || isEmpty(items.at(-1))) return
  field.selection = { ranges: [[starts[start]!, field.position]] }
}

/**
 * Whether a key ends the math: `:`, or a closing bracket that has no partner, as `]` in `rw [show a = b]`. `earlier` is the
 * part of the expression on the lines before. Outside the usual places for math, other
 * punctuation ends it too.
 */
export function endsMath(field: MathfieldElement, key: string, earlier: string, place: Piece['place']): boolean {
  if (field.mode !== 'math') return false
  if (key === ':' || (place && /[,;\]`]/.test(key))) return true
  if (key !== ')' && key !== '}' && key !== ']') return false
  const model = modelOf(field)
  for (let atom = model?.at(field.position); atom; atom = atom.parent) if (atom.type === 'leftright') return false
  // MathLive pairs up brackets itself, so only those that are split over several lines are left.
  const text = earlier + readLatex(field).replace(/\\left\(|\\right\)/g, '')
  const [open, close] = key === ']' ? ['[', ']'] : ['(', ')']
  return text.split(open).length <= text.split(close).length
}

/**
 * The word that a key finishes at the end of a field, if it's one that can end the math, such as the `by` of `show a = b by simp`,
 * and the math before it. Whether it does end it depends on where the math is (`endsWithWord`).
 *
 * If its letters are all variables, `by` could be a product too, as `at` is in `1/2 at^2`. So a space isn't enough then:
 * it's only the word if something other than an operator comes next.
 */
export function endingWord(field: MathfieldElement, key: string, names: () => Names): { word: string; latex: string } | null {
  const isEnter = key === 'Enter'
  if (!isEnter && !/^[ \p{L}\p{N}(\[⟨]$/u.test(key)) return null
  if (field.mode !== 'math' || !field.selectionIsCollapsed || field.position !== field.lastOffset) return null
  const before = beforeCursor(field)
  if (!before || before.isNested) return null
  const items = before.items.map((item) => item.trim())
  const isSpaced = items.at(-1) === SPACE
  if (isSpaced) items.pop()
  else if (key !== ' ' && !isEnter) return null
  let start = items.length
  while (start > 0 && /^\p{L}$/u.test(items[start - 1]!)) start--
  const word = items.slice(start).join('')
  const previous = items[start - 1]
  if (!ENDING_WORDS.includes(word) || isEmpty(previous) || isOperator(previous)) return null
  const known = names()
  const isProduct = [...word].every((letter) => (known.get(letter) ?? 'proof') !== 'proof')
  if (isProduct && (/^\d$/.test(previous!) || (key === ' ' && !isSpaced))) return null
  const latex = expandAbbreviations(field.getValue(0, before.starts[start]!, 'latex'))
  return { word, latex: latex.replace(/(\\,|\s)+$/, '') }
}

/** Types a key into a field, as if it had been pressed there. */
export function typeInto(field: MathfieldElement, key: string, names: () => Names) {
  if (handleTyping(field, new KeyboardEvent('keydown', { key }), names)) return
  if (key === '\\') field.executeCommand(['switchMode', 'latex', '', '\\'])
  else field.executeCommand(['typedText', key, { focus: true, feedback: false, simulateKeystroke: true }])
}

/** Tab leaves a box, unless there's still an empty one to go to. It never leaves the field. */
function leaveBox(field: MathfieldElement) {
  const empty = field.value.split('\\placeholder').length - 1
  // With nowhere else to go, MathLive would leave the field.
  const isInLast = empty === 1 && !field.selectionIsCollapsed
  if (isInLast) return
  if (empty > 0) field.executeCommand('moveToNextPlaceholder')
  else if (beforeCursor(field)?.isNested) field.executeCommand('moveAfterParent')
}
