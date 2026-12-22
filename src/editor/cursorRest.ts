/**
 * Asks the host about the cursor once it has stopped for a moment, for what's shown without being asked for: the
 * quick fixes' lightbulb, and the uses of the name at the cursor. Asks again when Lean has more to say.
 *
 * Only one question is on its way at a time, as Lean may not answer until it has checked up to the cursor. If the
 * cursor or the text has changed by then, the answer is dropped, and it asks about the new place.
 */
import type { Extension } from '@codemirror/state'
import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view'
import { setDiagnostics, setProgress } from './leanFeedback.ts'
import { mathState } from './math.ts'

/** As VS Code's own wait before its lightbulb and its highlights. */
const REST_MS = 250

export interface CursorQuestion<T> {
  /** Asks about the cursor's place, or gives `undefined` if there's nothing to ask there. */
  ask(view: EditorView): Promise<T> | undefined
  /** Shows the answer: `undefined` if there's none. */
  show(view: EditorView, answer: T | undefined): void
}

export const whenCursorRests = <T>({ ask, show }: CursorQuestion<T>): Extension =>
  ViewPlugin.fromClass(
    class {
      private readonly view: EditorView
      private timer: ReturnType<typeof setTimeout> | undefined
      private isAsking = false
      /** Changes whenever an answer to an earlier question would be out of date. */
      private place = 0
      private isDestroyed = false
      /** Moving in a math field, which the editor doesn't hear of. */
      private readonly onFieldMove = () => this.wait()

      constructor(view: EditorView) {
        this.view = view
        view.dom.addEventListener('selection-change', this.onFieldMove, true)
        this.wait()
      }

      update(update: ViewUpdate) {
        const { startState, state } = update
        const isEditingChanged = startState.field(mathState).editing !== state.field(mathState).editing
        const hasNews = update.transactions.some((tr) => tr.effects.some((e) => e.is(setDiagnostics) || (e.is(setProgress) && e.value.length === 0)))
        if (update.docChanged || update.selectionSet || isEditingChanged || hasNews) this.wait()
      }

      private wait() {
        this.place++
        clearTimeout(this.timer)
        this.timer = setTimeout(() => void this.ask(), REST_MS)
      }

      private async ask() {
        // Asked once the answer on its way has come.
        if (this.isAsking) return
        const { place } = this
        const asked = ask(this.view)
        let answer: T | undefined
        this.isAsking = true
        try {
          answer = await asked
        } catch {
          // It's only extra, and the host logs what went wrong.
        }
        this.isAsking = false
        if (this.isDestroyed) return
        if (place === this.place) show(this.view, answer)
        else this.wait()
      }

      destroy() {
        this.isDestroyed = true
        clearTimeout(this.timer)
        this.view.dom.removeEventListener('selection-change', this.onFieldMove, true)
      }
    },
  )
