/**
 * Lean's hover info, as in VS Code: resting the mouse on a tactic, lemma or name shows its signature and
 * documentation, asked of Lean through the host. Drawn math has its own tooltip (its Lean source), so
 * nothing is asked there, nor in an open math field.
 */
import { hoverTooltip } from '@codemirror/view'
import { hoverCoords } from './boxCoords.ts'
import { hoverHtml } from './hoverHtml.ts'
import type { HoverInfo } from './host.ts'
import { hoverPlace } from './feedbackRanges.ts'
import { fromTextWithField, isInDrawnMath, mathState, toTextWithField } from './math.ts'

/** Lean's answer for a position in the text, or `null` if it has none. */
export type AskHover = (pos: number) => Promise<HoverInfo | null>

/** The hover tooltip, asking `ask` for Lean's info. It goes after messages at the same place, as in VS Code. */
export const leanHover = (ask: AskHover) =>
  hoverTooltip(
    async (view, pos) => {
      if (isInDrawnMath(view.state, pos)) return null
      const state = view.state
      // The host's positions are in the text to save, which has an open field's math in it.
      const info = await ask(toTextWithField(state, pos)).catch(() => null)
      // The text, or the field's math, may have changed while Lean was answering.
      const editing = (s: typeof state) => s.field(mathState).editing?.lean
      if (!info || info.contents.length === 0 || view.state.doc !== state.doc || editing(view.state) !== editing(state)) return null
      const from = fromTextWithField(state, info.from)
      const to = fromTextWithField(state, info.to)
      return {
        ...hoverPlace(view.state.doc,Math.min(from, pos), to, pos),
        create: () => {
          const dom = document.createElement('div')
          dom.className = 'lean-hover'
          dom.innerHTML = hoverHtml(info.contents)
          return { dom, getCoords: hoverCoords(view) }
        },
      }
    },
    { hideOnChange: true },
  )
