/**
 * What's been typed in a math field, as text, so that math that can't be drawn can become exactly the Lean that was typed.
 * MathLive only has the drawing, from which it can't be worked out: `fun x` becomes a product of letters.
 *
 * Only typing at one place is followed. The text for each state of the field is remembered, so going back to one, as with
 * Backspace or undo, brings back its text. In any other state, as after a click, it starts again from the Lean of what's
 * there, if `seed` can give that on both sides of the cursor. Otherwise the text isn't known, and callers mustn't guess.
 */
import type { MathfieldElement } from 'mathlive'
import { SYMBOLS } from '../core/fromLatex.ts'
import { abbreviationSymbols } from './abbreviations.ts'
import { ABBREVIATIONS, LEAN_COMMANDS, isIntegers } from './typing.ts'

/** The text on each side of the cursor. */
export interface Typed {
  before: string
  after: string
}

interface Keys {
  seed: () => Typed | null
  seen: Map<string, Typed>
  /** The text in the current state, or as it was before `key`. */
  typed: Typed | null
  /** The last key, until the field has dealt with it. */
  key: string | null
  wasCommand: boolean
  /** The symbol chosen from the list for the `\command`. */
  chosen: string | null
}

const all = new WeakMap<MathfieldElement, Keys>()

const COMMAND = /\\[^\s\\]*$/
/** These draw a box, so there's no one symbol that was typed. */
const LAYOUTS = new Set(['frac', 'pmod'])

/** The Lean for a `\command` in a field, typed after `before`. */
export const fieldSymbol = (name: string, before = ''): string | undefined =>
  isIntegers(name, before) ? 'ℤ' : name in LEAN_COMMANDS ? abbreviationSymbols[name] : SYMBOLS.get(ABBREVIATIONS[name]?.slice(1) ?? name)

const stateOf = (field: MathfieldElement) => `${field.position} ${field.selectionIsCollapsed} ${field.value}`

export function followKeys(field: MathfieldElement, seed: () => Typed | null) {
  all.set(field, { seed, seen: new Map(), typed: null, key: null, wasCommand: false, chosen: null })
  // A click moves the cursor, so what was typed before it has to be noted first.
  field.addEventListener('pointerdown', () => settle(field), { capture: true })
}

/** Has `field`, which now holds what `earlier` did, go on with what was typed in that. */
export function carryOnKeys(field: MathfieldElement, earlier: MathfieldElement, typed: Typed) {
  const keys = all.get(field)
  if (!keys) return
  keys.seen = new Map(all.get(earlier)?.seen)
  setTyped(field, typed)
}

/** Brings the text up to date with what the field made of the last key. */
function settle(field: MathfieldElement): Keys | undefined {
  const keys = all.get(field)
  if (!keys) return undefined
  const { key, typed, wasCommand } = keys
  const isCommand = field.mode === 'latex'
  if (key !== null && typed) {
    const isCharacter = [...key].length === 1
    let before: string | null = null
    if (wasCommand && !isCommand) {
      const name = keys.chosen ?? COMMAND.exec(typed.before)?.[0].slice(1) ?? ''
      const symbol = LAYOUTS.has(name) ? undefined : (fieldSymbol(name, typed.before.replace(COMMAND, '')) ?? abbreviationSymbols[name])
      if (symbol && key !== 'Escape') before = typed.before.replace(COMMAND, () => symbol) + (isCharacter ? key : '')
    } else if (/^\d$/.test(key) && !isCommand && /(?<=[\p{L}\p{N}'])(_|[₀-₉])$/u.test(typed.before)) {
      // `x_1` is x₁ in a field.
      before = typed.before.replace(/_$/, '') + '₀₁₂₃₄₅₆₇₈₉'[Number(key)]
    } else if (key === '+' && !isCommand && /[⌋⌉]_$/.test(typed.before)) before = typed.before.replace(/_$/, '₊')
    else if (isCommand && key === 'Backspace') before = typed.before.slice(0, -1)
    else if (isCharacter) before = typed.before + key
    keys.typed = before === null ? null : { ...typed, before }
    if (keys.typed && !isCommand) keys.seen.set(stateOf(field), keys.typed)
  }
  keys.key = null
  keys.chosen = null
  if (!isCommand) {
    keys.typed = keys.seen.get(stateOf(field)) ?? keys.seed()
    if (keys.typed) keys.seen.set(stateOf(field), keys.typed)
  }
  return keys
}

/** Notes a key that the field is about to be given. */
export function noteKey(field: MathfieldElement, key: string) {
  const keys = settle(field)
  if (keys) Object.assign(keys, { key, wasCommand: field.mode === 'latex' })
}

/** Notes which symbol was chosen from the list. */
export function noteChoice(field: MathfieldElement, name: string) {
  const keys = settle(field)
  if (keys) Object.assign(keys, { key: 'Enter', wasCommand: true, chosen: name })
}

/** Records what's been typed so far, after a change to the field that wasn't from a key. */
export function setTyped(field: MathfieldElement, typed: Typed) {
  const keys = all.get(field)
  if (!keys) return
  Object.assign(keys, { typed, key: null, chosen: null })
  keys.seen.set(stateOf(field), typed)
}

/** What's been typed, or null if that isn't known. */
export const typedText = (field: MathfieldElement): Typed | null => settle(field)?.typed ?? null
