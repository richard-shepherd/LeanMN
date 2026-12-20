/**
 * Keeps the keyboard in the editor (its text, a math field, or the Find box) when nothing else should have it:
 * - when the element that had it goes, or gives it up, leaving it nowhere in the page, while the page still has the
 *   window's focus, it's given back, and `log` says what happened, as the cause isn't known yet;
 * - when the page gets the window's focus (as on coming back to VS Code from another window) with the keyboard
 *   nowhere in it, it goes to where it last was in the editor, or the text, as VS Code's own text editor does. That
 *   includes a page that's never had it, as on a session's start.
 * Clicks are left alone: clicking somewhere that takes no keyboard is the user's choice.
 */
import type { EditorView } from '@codemirror/view'

/** How long after a click the focus moving is put down to it. */
const CLICK_MS = 500

export function keepFocus(view: EditorView, log: (message: string) => void) {
  /** The element in the editor that last had the keyboard. */
  let last: HTMLElement | null = null
  /** Whether the editor had the keyboard when the page last lost the window's focus. */
  let hadIt = false
  let lastKey = { key: '', at: -Infinity }
  let lastClick = -Infinity

  const isInEditor = (el: EventTarget | Element | null): el is HTMLElement => el instanceof HTMLElement && view.dom.contains(el)
  const hasNowhere = () => document.activeElement === null || document.activeElement === document.body
  const sinceClick = () => performance.now() - lastClick
  const afterKey = () =>
    lastKey.at === -Infinity ? '' : `, ${Math.round(performance.now() - lastKey.at)} ms after the key ${lastKey.key}`

  function giveBack() {
    const target = last?.isConnected ? last : view.contentDOM
    target.focus({ preventScroll: true })
  }

  document.addEventListener('focusin', (event) => {
    if (isInEditor(event.target)) last = event.target
  })
  document.addEventListener('keydown', (event) => (lastKey = { key: keyName(event), at: performance.now() }), true)
  document.addEventListener('pointerdown', () => (lastClick = performance.now()), true)

  document.addEventListener('focusout', (event) => {
    const from = event.target
    if (!isInEditor(from)) return
    // Once the focus has gone wherever it's going, and whatever moved it has finished.
    setTimeout(() => {
      // Another window, or another part of VS Code, has it: see the window's blur.
      if (!document.hasFocus() || !hasNowhere() || sinceClick() < CLICK_MS) return
      giveBack()
      const gone = from.isConnected ? '' : ', which was taken off the page'
      log(`The editor lost the keyboard from ${describe(from)}${gone}${afterKey()}. It was given back to ${describe(document.activeElement)}.`)
    })
  })

  window.addEventListener('blur', () => {
    hadIt = isInEditor(document.activeElement)
    // The page doesn't know where it went: the host can say.
    if (hadIt && performance.now() - lastKey.at < CLICK_MS && sinceClick() > CLICK_MS)
      log(`The page lost the window's focus, from ${describe(document.activeElement)}${afterKey()}.`)
  })

  window.addEventListener('focus', () => {
    // After any click that brought it back, which puts the cursor where it was clicked instead.
    setTimeout(() => {
      if (!document.hasFocus() || !hasNowhere() || sinceClick() < CLICK_MS) return
      giveBack()
      // As on a session's start, when the file's place is put back without the keyboard: the editor takes it, as
      // VS Code's own does whenever it gets the focus.
      if (!hadIt) log(`The page got the window's focus with the keyboard nowhere in it. It was given to ${describe(document.activeElement)}.`)
    })
  })
}

/** A key as it can be logged: a named key, or "a character", with its modifiers. */
function keyName(event: KeyboardEvent): string {
  const key = event.key.length === 1 ? 'a character' : event.key
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.metaKey && 'Meta', key].filter(Boolean).join('+')
}

/** An element, as it can be logged: its tag and classes. */
function describe(el: Element | null): string {
  if (!el) return 'nothing'
  const classes = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : []
  return [el.tagName.toLowerCase(), ...classes].join('.')
}
