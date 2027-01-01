/**
 * Draws the infoview's goals and hypotheses in MN. The infoview (React) owns its elements, so they're left as they
 * are: the drawn math goes in an element of ours just after Lean's, which is hidden. Turning it off removes ours.
 */
import { goalMath } from '../../src/core/goalMath.ts'
import { renderMath } from '../../src/ui/math.ts'

const HIDDEN = 'mn-hidden'
const DRAWN = 'mn-drawn'

export class GoalDrawing {
  private readonly root: HTMLElement
  private readonly observer: MutationObserver
  private readonly failed: (message: string) => void
  private isOn = false

  /** `failed` is told of an error while drawing. The infoview is then left as Lean has it. */
  constructor(root: HTMLElement, failed: (message: string) => void) {
    this.root = root
    // Called before the browser paints, so Lean's text doesn't show first.
    this.observer = new MutationObserver(() => this.update())
    this.failed = failed
  }

  set(isOn: boolean) {
    if (isOn === this.isOn) return
    this.isOn = isOn
    if (isOn) {
      this.observer.observe(this.root, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ['class'] })
      this.update()
    } else {
      this.observer.disconnect()
      for (const drawn of this.root.querySelectorAll(`.${DRAWN}`)) drawn.remove()
      for (const hidden of this.root.querySelectorAll(`.${HIDDEN}`)) hidden.classList.remove(HIDDEN)
    }
  }

  private update() {
    try {
      this.draw()
    } catch (e) {
      this.set(false)
      this.failed(`Couldn't draw the goals: ${(e as Error).message ?? e}`)
    }
  }

  /** Brings all the drawn math up to date with Lean's text. */
  private draw() {
    const kept = new Set<Element>()
    for (const { source, isValue } of goalTerms(this.root)) {
      const lean = source.textContent ?? ''
      const change = changeIn(source)
      const key = `${change}:${isValue}:${lean}`
      const next = source.nextElementSibling
      const existing = next instanceof HTMLElement && next.classList.contains(DRAWN) ? next : undefined
      if (existing?.dataset.key === key) {
        kept.add(existing)
        source.classList.add(HIDDEN)
        continue
      }
      existing?.remove()
      const drawn = drawGoal(lean, isValue)
      // React sets the whole class if it changes it, so this may need doing again.
      source.classList.toggle(HIDDEN, drawn !== null)
      if (!drawn) continue
      drawn.dataset.key = key
      if (change) drawn.classList.add(change)
      source.after(drawn)
      kept.add(drawn)
    }
    // Math whose Lean has gone.
    for (const drawn of this.root.querySelectorAll(`.${DRAWN}`)) if (!kept.has(drawn)) drawn.remove()
    // The changes just made here aren't news.
    this.observer.takeRecords()
  }
}

/**
 * The elements holding the goals, and the hypotheses' types and values. Not those in messages (in a `pre`), which
 * are left as Lean's text. A hypothesis's type comes first, then its value if it has one.
 */
function goalTerms(root: HTMLElement): { source: HTMLElement; isValue: boolean }[] {
  const parents = [...root.querySelectorAll('[data-is-goal], :has(> .goal-hyp)')].filter((e) => !e.closest('pre'))
  return parents.flatMap((parent) =>
    [...parent.children].filter((e): e is HTMLElement => e instanceof HTMLElement && e.matches('span.font-code')).map((source, i) => ({ source, isValue: i > 0 })),
  )
}

/**
 * The infoview's class for what a tactic changes, if any of the text has it. The math is highlighted as a
 * whole, as its parts aren't matched to Lean's.
 */
const changeIn = (source: HTMLElement) =>
  ['inserted-text', 'removed-text'].find((name) => source.classList.contains(name) || source.querySelector(`.${name}`)) ?? ''

/** `lean` drawn, with its Lean shown when the mouse rests on it, or null to leave it as text. */
function drawGoal(lean: string, isValue: boolean): HTMLElement | null {
  const lines = goalMath(lean, isValue)
  if (!lines) return null
  const drawn = document.createElement('span')
  drawn.className = DRAWN
  drawn.title = lean
  lines.forEach(({ indent, latex }, i) => {
    if (i > 0) drawn.append(`\n${indent}`)
    const math = renderMath(latex, 'span')
    math.classList.toggle('tall', latex.includes('\\frac'))
    drawn.append(math)
  })
  return drawn
}
