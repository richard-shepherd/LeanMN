/**
 * What keys do in a math field, where that differs from MathLive's defaults. The aim is that
 * both WA-style math and plain Lean, such as `a * b ^ 2 / 3 + 1`, can be typed and come out right.
 */
import type { MathfieldElement } from 'mathlive'
import { DIFFERENTIAL, OPERATOR_LATEX, endsWithFunction, typedDifferentials } from '../core/fromLatex.ts'
import { plainLetter, type FieldLetter } from '../core/renaming.ts'
import type { Names } from '../core/scope.ts'
import { PALE_MACROS } from '../ui/paleSymbols.ts'
import { canBePrimed, isPrimedSum, setUpPrimedSums } from '../ui/primedSums.ts'
import type { Piece } from './pieces.ts'
import { ENDING_WORDS } from './slot.ts'
import { noteKey, setTyped, typedText } from './typedKeys.ts'

/**
 * What typing these characters gives. This replaces MathLive's own long list, in which `dx` and
 * `in`, for example, turn into symbols.
 */
const SHORTCUTS: Record<string, string> = { '<=': '\\le', '>=': '\\ge', '!=': '\\ne', '*': '\\cdot', '->': '\\implies', '<->': '\\iff' }

/** Lean's abbreviations that MathLive doesn't have, or uses for something else. */
export const ABBREVIATIONS: Record<string, string> = {
  and: '\\land', or: '\\lor',
  uparrow: '\\coe', Uparrow: '\\coefn', bullet: '\\smul',
  a: '\\alpha', b: '\\beta', g: '\\gamma', e: '\\varepsilon', m: '\\mu',
}
const ABBREVIATION = new RegExp(`\\\\(${Object.keys(ABBREVIATIONS).join('|')})(?![a-zA-Z])`, 'g')

/**
 * Commands that are another symbol in Lean than in LaTeX, where Lean's reading wins, and what they put in the field. They can't be
 * abbreviations, as a field also uses `\subset` for a ⊂ that's already there. So whatever finishes a command goes through `completeCommand`.
 * `\equiv` isn't one of them: it's ≡, though Lean's is ≃, which isn't drawn.
 */
export const LEAN_COMMANDS: Record<string, string> = { subset: '\\subseteq', ssubset: '\\subset', varphi: '\\mathit{ϕ}', vartheta: '\\mathit{ϑ}', integral: '\\int' }

/**
 * Whether `\name` after `before` is Lean's `\int`, for ℤ, not an integral. That's what it is after a `:`, as in `(n : \int)`, where an
 * integral can't come. Anywhere else in math it's ∫, as in LaTeX, whose name in Lean is `\integral`.
 */
export const isIntegers = (name: string, before: string): boolean => name === 'int' && /:\s*$/.test(before)

/** What's just before the `\command` being typed, if that's a `:`. */
export function textBeforeCommand(field: MathfieldElement): string {
  let atom = modelOf(field)?.at(field.position)
  if (atom?.parent?.type === 'latexgroup') atom = atom.parent
  do atom = atom?.leftSibling
  while (atom && /^spac/.test(atom.type))
  return atom?.value ?? ''
}

/** Finishes the `\command` being typed, as its name is so far. */
export function completeCommand(field: MathfieldElement) {
  const name = commandBeforeCursor(field) ?? ''
  const latex = isIntegers(name, textBeforeCommand(field)) ? 'ℤ' : LEAN_COMMANDS[name]
  field.executeCommand(['complete', latex ? 'reject' : 'accept-all'])
  if (latex) field.insert(latex)
}

/** Sets up a field's typing. It has to be on the page already. */
export function setUpTyping(field: MathfieldElement) {
  // First, as what follows has the field draw its math again.
  setUpPrimedSums(field)
  field.inlineShortcuts = SHORTCUTS
  // The d of a dx, as one item, so that the cursor doesn't go inside.
  const differential = { [DIFFERENTIAL.slice(1)]: { def: '\\mathrm{d}', args: 0, captureSelection: true } }
  field.macros = { ...field.macros, ...PALE_MACROS, ...differential, ...ABBREVIATIONS }
}

const leftOpen = new WeakSet<MathfieldElement>()
/** Notes that the math goes on below, so that brackets still open at its end stay open. */
export const leaveOpen = (field: MathfieldElement) => void leftOpen.add(field)

/** The field's contents, with abbreviations replaced by ordinary LaTeX. */
export const readLatex = (field: MathfieldElement): string => expandAbbreviations(withoutClosing(field))

/**
 * What's in the field, without the closing brackets that MathLive adds to those still open at the end, if the math clearly
 * goes on: `(a +` stays as it is, with its `)` on a later line. So does any math that `leaveOpen` is called for. Otherwise, a missing `)` is kept, as it shows faintly.
 */
function withoutClosing(field: MathfieldElement): string {
  const latex = field.value
  let open = 0
  for (let atom = modelOf(field)?.at(field.lastOffset); atom?.type === 'leftright' && atom.rightDelim === '?'; atom = atom.lastChild) open++
  const closing = /(\\right\)\s*)+$/.exec(latex)
  if (open === 0 || !closing) return latex
  const inside = latex.slice(0, closing.index).trimEnd()
  const goesOn = /(\\left\(|,)$/.test(inside) || isOperator(/(\\[a-zA-Z]+|[^\\])$/.exec(inside)?.[1])
  if (!goesOn && !leftOpen.has(field)) return latex
  // Pairs that are closed, but in one that isn't, keep their brackets.
  let result = inside + '\\right)'.repeat(closing[0].split('\\right)').length - 1 - open)
  let depth = 0
  for (const { index, 1: side } of [...inside.matchAll(/\\(left|right)(?![a-zA-Z])/g)].reverse()) {
    if (side === 'right') depth++
    else if (depth > 0) depth--
    else result = result.slice(0, index) + result.slice(index + '\\left'.length)
  }
  return result
}

export const expandAbbreviations = (latex: string): string =>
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
  lastChild?: Atom
  command?: string
  superscript?: Atom[]
  subscript?: Atom[]
  /** For a pair of brackets, the opening and closing ones. The closing one is `?` until it's typed. */
  leftDelim?: string
  rightDelim?: string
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
  isInRoot: boolean
}

interface Model {
  at(position: number): Atom
  offsetOf(atom: Atom): number
  getState(): object
  setState(state: object): void
}

const modelOf = (field: MathfieldElement) => (field as unknown as { _mathfield?: { model?: Model } })._mathfield?.model

/** What a field holds, with the cursor, and what it held before, for its undo. */
export type FieldState = object[]

const undoStepsOf = (field: MathfieldElement) => (field as unknown as { _mathfield?: { undoManager?: { stack: object[]; index: number } } })._mathfield?.undoManager

/** For `restoreField`. LaTeX isn't enough: an empty exponent would be lost, and so would the field's undo. */
export function stateOfField(field: MathfieldElement): FieldState {
  const steps = undoStepsOf(field)
  const now = modelOf(field)?.getState()
  // The last step is what the field holds now.
  return now ? [...(steps?.stack.slice(0, steps.index) ?? []), now] : []
}

/** Puts back what another field held. */
export function restoreField(field: MathfieldElement, states: FieldState) {
  const steps = undoStepsOf(field)
  const now = states.at(-1)
  if (!steps || !now) return
  modelOf(field)?.setState(now)
  steps.stack = [...states]
  steps.index = states.length - 1
}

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
  return { items, starts, branch: cursor.parentBranch ?? 'body', isNested: cursor.parent?.type !== 'root', isInBraces: /^\\(lbrace|\{)$/.test(cursor.parent?.leftDelim ?? ''), isInRoot: cursor.parent?.type === 'surd' }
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
  (OPERATOR_LATEX.has(item.trim()) || /^([·(,]|\{,\}|\\(and|or|lparen))$/.test(item.trim()))
/** Whether what's next belongs to it with no space: `↑n`. */
const isArrow = (item: string | undefined) => /^\\coe(fn)?$/.test(item?.trim() ?? '')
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
    completeCommand(field)
    return true
  }
  // Characters are usually dealt with by now (`becomesLean`), but not in a comment, or if what's been typed isn't known.
  if (/^([^a-zA-Z]|ArrowRight|Escape)$/.test(event.key) && commandBeforeCursor(field)! in LEAN_COMMANDS) {
    completeCommand(field)
    if (event.key.length > 1) return true
  }
  // Otherwise, while a \command is being typed, MathLive deals with everything.
  if (field.mode !== 'math' || event.ctrlKey && !event.altKey || event.metaKey || event.isComposing) return false
  const { key } = event
  if (key === 'Tab' && !event.shiftKey) {
    leaveBox(field)
    return true
  }
  if (movePastPrime(field, event)) return true
  if (key.length !== 1) return false
  if (key === "'" && addPrime(field)) return true
  // MathLive selects a new root, not the empty box in it, so typing would replace it.
  if (!field.selectionIsCollapsed && /^\\sqrt\{\s*\}$/.test(field.getValue(field.selection, 'latex'))) field.position = Math.min(...field.selection.ranges[0]!)
  if (!field.selectionIsCollapsed) {
    // MathLive takes the `|` of `x/|y|` for a backslash, as they're on the same key.
    if (key === '|') {
      const typed = typedText(field)
      field.insert('|')
      if (typed) setTyped(field, typed)
      return true
    }
    // MathLive selects the empty box after `/`, and by default a space would leave it.
    return key === ' '
  }
  let before = beforeCursor(field)
  if (!before) return false
  // Not a key that could go on with a name, or with dμ(x).
  if (/[^\p{L}\p{N}_'\\(.^]/u.test(key)) before = finishDifferentials(field, before, key, names)
  if (typeInLimit(field, before, key)) return true
  before = beforeCursor(field)!

  if (key === ' ') {
    space(field, before, names)
    return true
  }
  // Only `⌊x⌋₊` has a + below, so nothing else goes there.
  if (key === '+' && before.branch === 'subscript' && before.items.every(isEmpty)) {
    field.insert('+')
    field.executeCommand('moveAfterParent')
    return true
  }
  // MathLive makes `<=` one symbol, but not if the `<` was the key that opened the field.
  const relation = openedWith.get(field) === field.position && key === '=' ? SHORTCUTS[`${before.items.at(-1)?.trim()}=`] : undefined
  if (relation) {
    field.executeCommand('deleteBackward')
    field.insert(relation)
    return true
  }
  // A closing bracket in an exponent or denominator is for the bracket around it. MathLive would close the one outside that too.
  if (/[)}\]]/.test(key)) {
    while (isInBox(before) && isInBrackets(field)) {
      field.executeCommand('moveAfterParent')
      before = beforeCursor(field)!
    }
    return false
  }
  // A space is only for separating names, as in `f x`. Before anything else it isn't wanted.
  if (before.items.at(-1) === SPACE && /[^\p{L}\p{N}({\\_']/u.test(key)) {
    field.executeCommand('deleteBackward')
    // In Lean, the `+` in `x / f y + 1` isn't part of what x is divided by.
    before = beforeCursor(field)!
    while (isInBox(before) && isOperator(key)) {
      field.executeCommand('moveAfterParent')
      before = beforeCursor(field)!
    }
  } else if (key === '^' && leftBySpace.get(field) === field.position) {
    // In `x / y ^ 2` and `x ^ y ^ 2`, the power belongs to y.
    field.executeCommand('moveToPreviousChar')
    before = beforeCursor(field)!
  }
  // The same for `x ^ 2 ^ 3`, as a digit leaves its exponent by itself. MathLive would replace the 2.
  const isPower = (item?: string) => item?.startsWith('^') && !PRIMES.test(item) && !item.includes('\\complement')
  while (key === '^' && isPower(before.items.at(-1))) {
    field.position--
    before = beforeCursor(field)!
  }
  // A relation can't be in a fraction or exponent, so `x^2/3 = 1` needs nothing special to leave it.
  if (/[=<>≤≥≠!∧∨]/.test(key) && !isEmpty(before.items.at(-1))) {
    while (isInBox(before)) {
      field.executeCommand('moveAfterParent')
      before = beforeCursor(field)!
    }
  }
  const last = before.items.at(-1)
  // MathLive makes the prime of `x'` an exponent, which the next one would replace.
  const isAfterPrime = isAfterPrimes(before)
  if (key === '^' && (isAfterPrime || (last && PRIMES.test(last)))) {
    if (!isAfterPrime) field.position--
    return true
  }
  if (/\d/.test(key) && isAfterPrime) {
    field.insert(key)
    field.executeCommand('moveAfterParent')
    return true
  }
  // `ε _1`, where the space only finished the `\e`, is ε₁, as no name in Lean is just `_1`.
  const [name, gap, hole] = before.items.slice(-3)
  if (/\d/.test(key) && hole?.trim() === '\\_' && gap === SPACE && /^(\\[a-zA-Z]+|\p{L})$/u.test(name?.trim() ?? '')) {
    const typed = typedText(field)
    field.executeCommand('deleteBackward')
    field.executeCommand('deleteBackward')
    field.insert(`_{${key}}`)
    if (typed) setTyped(field, { ...typed, before: typed.before.replace(/\s*_\d?$/, '') + '₀₁₂₃₄₅₆₇₈₉'[Number(key)] })
    return true
  }
  if (key === '/') selectNumerator(field, before)
  else if (key === '_' && (isEmpty(last) || isOperator(last) || last === SPACE)) {
    field.insert('\\_')
    return true
  } else if (key === '|') {
    // Reading what's been typed takes the key into account, so it has to be put back once the bar is in.
    const typed = typedText(field)
    before = leaveForBar(field, before, typed?.before)
    const last = before.items.at(-1)
    // MathLive would take every `|` as an opening one. `fromLatex` works out which they are, but for the one in `{x | p x}`.
    const isOfSet = before.isInBraces && !isEmpty(last) && !isOperator(last) && !before.items.some((item) => /^(\||\\mid)$/.test(item.trim()))
    field.insert(isOfSet ? '\\mid' : '|')
    if (typed) setTyped(field, typed)
    return true
  } else if (/\d/.test(key) && last && /^\^(\d|\{(\\(double)?prime\s*)*\d+\})$/.test(last)) {
    // MathLive leaves an exponent after its first digit, which would make x^10 into x¹ · 0.
    field.executeCommand('moveToPreviousChar')
    field.insert(key)
    field.executeCommand('moveAfterParent')
    return true
  }
  return false
}

const INTEGRAL = /^(\\int(?![a-zA-Z])|∫)/

/**
 * Turns the plain `d` of a dx that's just been typed into one that can't be a letter, and is drawn upright. Until the key after it, it
 * could be the start of a name, such as `dist`.
 */
function finishDifferentials(field: MathfieldElement, before: Before, key: string, names: () => Names): Before {
  const items = before.items.map((item) => item.trim())
  if (!items.includes('d') || !items.some((item) => INTEGRAL.test(item))) return before
  const found = typedDifferentials(items.map(expandAbbreviations), names())
  if (found.length === 0) return before
  const typed = typedText(field)
  const fromEnd = field.lastOffset - field.position
  for (const i of found.reverse()) {
    const from = before.starts[i]!
    field.selection = { ranges: [[from, from + 1]] }
    field.insert(DIFFERENTIAL)
  }
  field.position = field.lastOffset - fromEnd
  // Reading what's been typed takes the key into account, but the field is still to be given it.
  if (typed?.before.endsWith(key)) {
    setTyped(field, { ...typed, before: typed.before.slice(0, -key.length) })
    noteKey(field, key)
  }
  return beforeCursor(field)!
}

/** The keys that are different below or above an integral's sign, where `\int_0^1 x` has to go from one place to the next. */
function typeInLimit(field: MathfieldElement, { branch, items }: Before, key: string): boolean {
  const parent = modelOf(field)?.at(field.position)?.parent
  if (!INTEGRAL.test(parent?.command ?? '') || (branch !== 'subscript' && branch !== 'superscript')) return false
  const isBlank = items.every(isEmpty)
  if (isBlank) {
    // `∫⁻`. With a lower limit, it's the start of an upper one, such as −1.
    if (key !== '-' || branch !== 'superscript' || parent!.subscript) return false
    field.insert('\\lminus')
    field.executeCommand('moveAfterParent')
    return true
  }
  if (/\d/.test(key)) {
    // By itself, MathLive would leave after the first digit, and x^10 is dealt with where it's put back.
    field.insert(key)
    return true
  }
  if (key === ' ') {
    if (isOperator(items.at(-1))) return true
    field.executeCommand('moveAfterParent')
    return true
  }
  if (key === (branch === 'subscript' ? '^' : '_')) {
    field.executeCommand('moveAfterParent')
    field.executeCommand(key === '^' ? 'moveToSuperscript' : 'moveToSubscript')
    return true
  }
  // `\int_0^1x` is like `x^2y`.
  if (branch === 'superscript' && /^\p{L}$/u.test(key) && items.every((item) => /^\d$/.test(item.trim()))) field.executeCommand('moveAfterParent')
  return false
}

/** Whether the cursor is in an integral whose dx hasn't come yet, however deep. */
function isInIntegral(field: MathfieldElement): boolean {
  // Not the root, which MathLive has nothing beside.
  for (let place = modelOf(field)?.at(field.position); place?.parent; place = place.parent) {
    /** The integrals between here and the cursor that have their dx. */
    let ended = 0
    for (let atom: Atom | undefined = place; atom; atom = atom.leftSibling) {
      if (atom.command === DIFFERENTIAL) ended++
      else if (INTEGRAL.test(atom.command ?? '') && ended-- === 0) return true
    }
  }
  return false
}

/**
 * The prime of `∑'` is part of the sign, not a box: ← and → go past it, and Backspace just after the sign or its prime deletes only that.
 * Returns whether the key did one of these.
 */
function movePastPrime(field: MathfieldElement, { key, shiftKey, ctrlKey, altKey }: KeyboardEvent): boolean {
  const model = modelOf(field)
  if (!model || !field.selectionIsCollapsed || shiftKey || ctrlKey || altKey || !/^(ArrowLeft|ArrowRight|Backspace)$/.test(key)) return false
  /** The sign whose prime is at a position. */
  const signAt = (position: number) => {
    const atom = position >= 0 && position <= field.lastOffset ? model.at(position) : undefined
    return atom?.parentBranch === 'superscript' && isPrimedSum(atom.parent) ? atom.parent : undefined
  }
  if (key !== 'Backspace') {
    // MathLive has the prime's box between the range and the sign itself.
    const step = key === 'ArrowLeft' ? -1 : 1
    let next = field.position + step
    if (!signAt(next)) return false
    while (signAt(next)) next += step
    field.position = next
    return true
  }
  const cursor = model.at(field.position)
  const sum = isPrimedSum(cursor) ? cursor : signAt(field.position)
  if (!sum) return false
  field.position = model.offsetOf(sum.superscript!.at(-1)!)
  // The prime, then the box it was in.
  field.executeCommand('deleteBackward')
  field.executeCommand('deleteBackward')
  field.position = model.offsetOf(sum)
  return true
}

/** Makes the `∑` or `∏` just before the cursor `∑'` or `∏'`. MathLive would put the prime in an item of its own, and then the range beside the sign. */
function addPrime(field: MathfieldElement): boolean {
  const model = modelOf(field)
  const sign = model?.at(field.position)
  if (!model || !field.selectionIsCollapsed || !canBePrimed(sign)) return false
  field.executeCommand('moveToSuperscript')
  field.insert('\\prime')
  field.position = model.offsetOf(sign!)
  return true
}

const isInUpper = (before: Before) => isInBox(before) && before.branch !== 'subscript'
/** Leaves any exponents, denominators and roots. */
export function leaveUpperBoxes(field: MathfieldElement) {
  for (let before = beforeCursor(field); before && isInUpper(before); before = beforeCursor(field)) field.executeCommand('moveAfterParent')
}

export const isInSubscript = (field: MathfieldElement): boolean => beforeCursor(field)?.branch === 'subscript'

/** Notes that the next key finished a `\command`. MathLive doesn't count it as the first of two, as in `<=`. */
export const noteFinished = (field: MathfieldElement) => void openedWith.set(field, field.position + 1)

/** Leaves the boxes that a closing bar can't be in, as in `|x ^ 2|`. */
function leaveForBar(field: MathfieldElement, before: Before, typed: string | undefined): Before {
  // This counts the bar itself.
  if (typed === undefined || typed.split('|').length % 2 === 0) return before
  while (isInBox(before) && !before.items.some((item) => /^(\||\\[lr]?[vV]ert|\\\|)$/.test(item.trim()))) {
    field.executeCommand('moveAfterParent')
    before = beforeCursor(field)!
  }
  return before
}

const BIG_OP = /^(\\(sum|prod|bigcup|bigcap|int)(?![a-zA-Z])|[∑∏⋃⋂∫])/
const ROUND_OPEN = /^(\\lfloor|\\lceil|[⌊⌈])$/
const ROUND_CLOSE = /^(\\rfloor|\\rceil|[⌋⌉])$/

/** Leaves the boxes that a `⌋` or `⌉` can't be in, as in `⌊x / 2⌋`: those that don't have its opening one. */
export function leaveForRound(field: MathfieldElement) {
  const count = ({ items }: Before, side: RegExp) => items.filter((item) => side.test(item.trim())).length
  for (let before = beforeCursor(field); before && isInBox(before) && count(before, ROUND_OPEN) <= count(before, ROUND_CLOSE); before = beforeCursor(field)) {
    field.executeCommand('moveAfterParent')
  }
}

const isInBox = ({ branch, isNested, isInRoot }: Before) =>
  isNested && (isInRoot || ['superscript', 'subscript', 'below'].includes(branch))

/** Whether a symbol can't be in a name's subscript, as only numbers and names can. */
const endsSubscript = (symbol: string) => /^[^\p{L}\p{N}_'₊\\(){}[\].\s]/u.test(symbol)

/** Whether an atom is in the subscript of a name, with something before it. A sum's limits can have much more in them. */
const isInNameSubscript = (atom: Atom | undefined): boolean =>
  atom?.parentBranch === 'subscript' && atom.type !== 'first' && ![atom.parent, atom.parent?.leftSibling].some((a) => a && BIG_OP.test(a.command ?? ''))

/**
 * Leaves the subscript of a name before a symbol that can't be in it, as in `a_1 - x`, `∀ a_1 : ℝ` and `a_1^2`. Not an empty one,
 * which can be for the + of `⌊x⌋₊`.
 */
export function leaveSubscript(field: MathfieldElement, symbol: string) {
  if (field.mode !== 'math' || !field.selectionIsCollapsed || !endsSubscript(symbol)) return
  const isInside = () => isInNameSubscript(modelOf(field)?.at(field.position)) && !isEmpty(beforeCursor(field)?.items.at(-1))
  if (!isInside()) return
  // What was typed is only known for where the cursor was.
  const typed = typedText(field)
  while (isInside()) field.executeCommand('moveAfterParent')
  if (typed) setTyped(field, typed)
}

/** Whether the `\command` being typed is for a symbol that has to leave a name's subscript first. */
export function commandEndsSubscript(field: MathfieldElement, symbol: string): boolean {
  let atom = modelOf(field)?.at(field.position)
  while (atom && (atom.type === 'latex' || atom.type === 'latexgroup' || atom.parent?.type === 'latexgroup')) atom = atom.parent?.type === 'latexgroup' ? atom.parent : atom.leftSibling
  return endsSubscript(symbol) && isInNameSubscript(atom)
}

/** The primes of a name, as MathLive writes them. */
const PRIMES = /^\^\{?\s*(\\(double)?prime\s*)+\}?$/

/** Whether the cursor is after a name's primes, where they're written as an exponent. It only gets there with `^`. */
const isAfterPrimes = ({ branch, items }: Before) =>
  branch === 'superscript' && items.length > 0 && items.every((item) => /^\\(double)?prime$/.test(item.trim()))

/** Whether the cursor is somewhere inside a pair of brackets. */
export function isInBrackets(field: MathfieldElement): boolean {
  // Not the atom before the cursor, which may be a pair that has just been closed.
  for (let atom = modelOf(field)?.at(field.position)?.parent; atom; atom = atom.parent) if (atom.type === 'leftright') return true
  return false
}

/**
 * How many brackets are still open at the cursor, if it's at the end of everything typed, or null if it isn't. MathLive
 * keeps the closing side of each after the cursor.
 */
export function openAtEnd(field: MathfieldElement): number | null {
  let open = 0
  for (let atom = modelOf(field)?.at(field.position); atom; atom = atom.parent) {
    if (atom.rightSibling) return null
    if (atom.parent?.type === 'root' || !atom.parent) return open
    if (atom.parent.type !== 'leftright' || atom.parent.rightDelim !== '?') return null
    open++
  }
  return null
}

/**
 * The LaTeX on each side of the cursor, as for two lines of an expression: brackets around the cursor are open on one and closed on the
 * other. Null if the cursor is in a fraction, an exponent, a subscript or a root, which have to be on one line.
 */
export function aroundCursor(field: MathfieldElement, position = field.position): { before: string; after: string } | null {
  const model = modelOf(field)
  let atom = model?.at(position)
  if (!model || !atom) return null
  const latexAt = (a: Atom) => (a.type === 'first' ? '' : (field.getElementInfo(model.offsetOf(a))?.latex ?? ''))
  const before: string[] = []
  const after: string[] = []
  for (;;) {
    for (let a: Atom | undefined = atom; a; a = a.leftSibling) before.unshift(latexAt(a))
    for (let a = atom.rightSibling; a; a = a.rightSibling) after.push(latexAt(a))
    const pair: Atom | undefined = atom.parent
    if (!pair || pair.type === 'root') return { before: expandAbbreviations(before.join(' ')).trim(), after: expandAbbreviations(after.join(' ')).trim() }
    if (pair.type !== 'leftright' || !pair.leftSibling) return null
    before.unshift(pair.leftDelim ?? '(')
    if (pair.rightDelim !== '?') after.push(pair.rightDelim ?? ')')
    for (let a = pair.rightSibling; a; a = a.rightSibling) after.push(latexAt(a))
    // The pair itself is on both sides, so go on from what's before it.
    atom = { type: 'first', parent: pair.parent, leftSibling: pair.leftSibling } as Atom
  }
}

/** Puts the cursor where `latex`, which `aroundCursor` gave for one of two lines that were joined, starts or ends. */
export function goToJoin(field: MathfieldElement, latex: string, side: 'before' | 'after') {
  // Brackets are written differently when they're closed on another line, and so is a product.
  const plain = (text: string) => text.replace(/\\(left|right)(?![a-zA-Z])|\\cdot\s*$|\\[,;]|[\s{}]/g, '')
  const wanted = plain(latex)
  for (let position = 0; position <= field.lastOffset; position++) {
    const around = aroundCursor(field, position)
    if (around && plain(around[side]) === wanted) {
      field.position = position
      return
    }
  }
}

/** Whether the cursor is in a box or a pair of brackets. */
export const isNested = (field: MathfieldElement): boolean => beforeCursor(field)?.isNested ?? true

/** Where the cursor was after the key that opened a field. */
const openedWith = new WeakMap<MathfieldElement, number>()

/** Where a space last left a box. */
const leftBySpace = new WeakMap<MathfieldElement, number>()

/**
 * Leaves an exponent, subscript, denominator or root, and any that it's in, as they would all end there in Lean: `a / b ^ n + 1` has
 * only `b ^ n` below. Tab leaves just one. Elsewhere, puts in a space, in case this is a function and its argument.
 */
function space(field: MathfieldElement, before: Before, names: () => Names) {
  const last = before.items.at(-1)
  if (isEmpty(last) || isOperator(last) || isArrow(last) || last === SPACE || isAfterPrimes(before)) return
  // After a subscript, there's a space to put in too, or the `x` of `f_1 x` would be more of the name.
  let isSpace = true
  while (isInBox(before)) {
    const { branch, isInRoot } = before
    // A letter that isn't declared is more likely a function here too: `f a / f b`.
    const letter = plainLetter(before.items.at(-1)?.trim() ?? '')
    // Except in `\int 1/x dx`: it's the integral's variable, which isn't known until the dx.
    const isUnknown = /^\p{L}$/u.test(letter) && !names().has(letter) && !isInIntegral(field)
    if (branch !== 'subscript' && (isUnknown || endsWithFunction(before.items.join(' '), names()))) {
      isSpace = true
      break
    }
    field.executeCommand('moveAfterParent')
    isSpace = branch === 'subscript'
    // A power after a root is of the root.
    if (!isSpace && !isInRoot) leftBySpace.set(field, field.position)
    before = beforeCursor(field)!
  }
  if (isSpace) field.insert(SPACE)
}

const BARS = /^(\||‖|\\vert|\\Vert|\\\|)$/

/** For each bar that closes `|…|` or `‖…‖`, where its partner is. They're separate items, and look the same on both sides. */
function barPartners(items: string[]): Map<number, number> {
  const partners = new Map<number, number>()
  const open: number[] = []
  items.forEach((item, i) => {
    if (!BARS.test(item.trim())) return
    const isAfterOperand = i > 0 && !isEmpty(items[i - 1]) && !isOperator(items[i - 1]) && items[i - 1] !== SPACE
    // The second bar of `|f |x||` starts an argument, and that of `|a | + b` doesn't.
    const isBeforeOperator = i === items.length - 1 || isOperator(items[i + 1]) || items[i + 1] === SPACE
    const last = open.at(-1)
    if (last !== undefined && items[last]!.trim() === item.trim() && last < i - 1 && (isAfterOperand || (items[i - 1] === SPACE && isBeforeOperator))) partners.set(i, open.pop()!)
    else open.push(i)
  })
  return partners
}

/** Selects everything that `/` divides in Lean, so that `a * b / c` has `a * b` on top. */
function selectNumerator(field: MathfieldElement, { items, starts }: Before) {
  let start = items.length
  /** How many `⌋` have come whose `⌊` hasn't. They're separate items, unlike `(…)`. */
  let depth = 0
  /** The same for an integral whose dx has come: all of it is divided. */
  let ended = 0
  const partners = barPartners(items)
  for (; start > 0; start--) {
    const item = items[start - 1]!.trim()
    if (BARS.test(item) && depth === 0 && ended === 0) {
      const partner = partners.get(start - 1)
      if (partner === undefined) break
      start = partner + 1
      continue
    }
    if (item === DIFFERENTIAL) ended++
    else if (ended > 0 && INTEGRAL.test(item)) {
      ended--
      continue
    }
    if (ended > 0) continue
    if (ROUND_CLOSE.test(item)) depth++
    else if (ROUND_OPEN.test(item) && --depth < 0) break
    if (depth > 0 || ROUND_OPEN.test(item)) continue
    // `∑ i, f i / 2` is a sum of halves, as the sum takes in the `/ 2`.
    if (BIG_OP.test(item)) break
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
 * part of the expression on the lines before. In brackets, or after `∃ x`, a `:` is for a type. Outside the usual places for math, other
 * punctuation ends it too, and so does a comma after a value by itself, such as what `use` is given (`isValue`). Not a comma in brackets, or after `∃ x`.
 */
export function endsMath(field: MathfieldElement, key: string, earlier: string, place: Piece['place'], isValue = false): boolean {
  if (field.mode !== 'math') return false
  if ((isValue || place) && /[,;]/.test(key)) return !isInBrackets(field) && !isInBinders(field)
  if (key === ':') return !isInBrackets(field) && !isInBinders(field)
  if (place && /[\]`]/.test(key)) return true
  if (key !== ')' && key !== '}' && key !== ']') return false
  if (isInBrackets(field)) return false
  // MathLive pairs up brackets itself, so only those that are split over several lines are left.
  const text = earlier + readLatex(field).replace(/\\left\(|\\right\)/g, '').replaceAll('\\lbrack', '[').replaceAll('\\rbrack', ']')
  const [open, close] = key === ']' ? ['[', ']'] : ['(', ')']
  return text.split(open).length <= text.split(close).length
}

/** Finishes a `\command` that's being typed when what comes next can't be part of it, as in `(n : \R)`. MathLive would add the `)` as a mere symbol. */
export function finishCommand(field: MathfieldElement, key: string) {
  if (/^[)}\]:,]$/.test(key) && commandBeforeCursor(field)) {
    noteKey(field, 'Enter')
    completeCommand(field)
  }
}

/** Whether the cursor is just after a `:`, so that a `=` makes it Lean's `:=`, even in a bracket that was never closed. */
export const isAfterColon = (field: MathfieldElement): boolean => beforeCursor(field)?.items.at(-1)?.trim() === ':'

/** Whether the cursor is after the names of a `∀`, `∃` or `fun`, whose type can come next. */
function isInBinders(field: MathfieldElement): boolean {
  const text = beforeCursor(field)?.items.map((item) => (item.trim() === SPACE ? ' ' : item.trim())).join('') ?? ''
  return /(\\forall|\\exists|[∀∃]|(?<!\p{L})fun )(?!.*(,|=>))/u.test(text)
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
  openedWith.set(field, field.position)
}

/** Selects the first empty box, if there is one, to be typed over. */
export function goToEmptyBox(field: MathfieldElement) {
  if (!field.value.includes('\\placeholder')) return
  field.position = 0
  field.executeCommand('moveToNextPlaceholder')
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
