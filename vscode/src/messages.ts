/** What our extension and its editor page send each other. Texts have `\n` line endings. */
import type { Diagnostic, EditorLook, GutterLook, GutterMark, LineNumbersLook, PageCommand, Progress, SuggestionDetails } from '../../src/editor/host.ts'
import type { LinePosition } from './positions.ts'

type Range = { start: LinePosition; end: LinePosition }

/** What the page can ask for, by kind, and what it's answered with (`asker.ts`). */
export interface Requests {
  /** Lean's hover info at `position`: Markdown sections, and the range they're about. */
  hover: { params: { position: LinePosition }; answer: { contents: string[]; range?: Range } | null }
  /**
   * Go to Definition at `position`. Gives where the name is defined if it's in the same file. A definition in another
   * file is shown in another of our editors.
   */
  definition: { params: { position: LinePosition }; answer: Range | null }
  /** The name at `position`, to rename it, or why it can't be renamed (empty if there's none). */
  prepareRename: { params: { position: LinePosition }; answer: { range: Range } | { problem: string } }
  /**
   * The changes that rename the name at `position` to `name`, for the page to make, or why there are none. Nothing is
   * changed yet. If other files need changes too, `others` is what to ask for them with, in `renameOthers`.
   */
  rename: {
    params: { position: LinePosition; name: string }
    answer: { edits: { range: Range; insert: string }[]; others?: number } | { problem: string }
  }
  /** Makes a rename's changes to the other files, once the document has the page's. Gives why if none were made. */
  renameOthers: { params: { others: number }; answer: { problem: string } | null }
  /** Lean's suggestions at `position`: their names, and their kinds, as LSP's. `list` is to ask for their details with. */
  suggest: { params: { position: LinePosition }; answer: { list: number; names: string[]; kinds: number[]; isIncomplete: boolean } }
  /** The type and documentation of the suggestion at `index` in the `list`. */
  suggestionDetails: { params: { list: number; index: number }; answer: SuggestionDetails }
  /** Whether there are quick fixes for `range`. */
  hasQuickFixes: { params: { range: Range }; answer: boolean }
  /** The quick fixes for `range`. `list` is to ask for one of them to be made with. */
  quickFixes: { params: { range: Range }; answer: { list: number; titles: string[] } }
  /** Makes the quick fix at `index` in the `list`. Gives why if it wasn't made. */
  applyQuickFix: { params: { list: number; index: number }; answer: { problem: string } | null }
  /** The uses of the name at `position` that are in the file. */
  uses: { params: { position: LinePosition }; answer: Range[] }
}
export type Ask = { [K in keyof Requests]: { kind: K; params: Requests[K]['params'] } }[keyof Requests]

/** From the page. */
export type FromPage =
  /** The page is ready for the file. */
  | { type: 'ready' }
  /**
   * Replace `from` to `to` with `insert`, in the document at version `base`. The positions count
   * characters in the text with `\n` line endings. Answered with `applied` or `rejected`.
   */
  | { type: 'edit'; base: number; from: number; to: number; insert: string }
  /** The page is showing this text (sent after each change, so tests can check it). */
  | { type: 'shown'; text: string }
  /** Something went wrong in the page. */
  | { type: 'error'; message: string }
  /**
   * The cursor, or a selection from `anchor` to `head`, in the page's text (which may be ahead of the document's).
   * In an open math field, `math` is its math's Lean so far.
   */
  | { type: 'selection'; anchor: LinePosition; head: LinePosition; math?: { from: LinePosition; to: LinePosition } }
  /** Asks for something, answered with an `answer` or a `failed` of the same `id`. */
  | { type: 'ask'; id: number; ask: Ask }
  /** The panel of suggestions' details was shown or hidden, which is remembered, and passed on to the other pages. */
  | { type: 'suggestionDetailsToggled'; isShown: boolean }
  /** Go Back or Go Forward in VS Code's history, as the page has none of its own left. */
  | { type: 'navigate'; direction: 'back' | 'forward' }
  /** The window has been scrolled: `top` is the line (from 0) at its top. */
  | { type: 'scrolled'; top: number }
  /** The page was slow to respond, for LeanMN's output (`slowMoments.ts`). */
  | { type: 'slow'; message: string }
  /** Something went wrong in the page but was dealt with, for LeanMN's output. */
  | { type: 'log'; message: string }

/** From the extension. */
export type ToPage =
  /**
   * The document's text and version. Sent at the start, and after every change made elsewhere. `readOnly`
   * for a file the page shouldn't edit, such as a library's.
   */
  | { type: 'text'; name: string; version: number; text: string; readOnly: boolean }
  /** The page's last edit was made, giving this version of the document. */
  | { type: 'applied'; version: number }
  /**
   * The page's last edit wasn't made, with the document's version and text now. If that's the version the edit was
   * for, VS Code couldn't make it; otherwise the document had changed.
   */
  | { type: 'rejected'; version: number; text: string }
  /** Lean's messages about the document, with positions in its text at `version`. Replaces earlier ones. */
  | { type: 'diagnostics'; version: number; diagnostics: Diagnostic[] }
  /** The lines Lean is still checking (none once it's done), with positions in the text at `version`. */
  | { type: 'progress'; version: number; progress: Progress[] }
  /** Lean's icons in the gutter, with positions in the text at `version`. Replaces earlier ones. */
  | { type: 'gutter'; version: number; marks: GutterMark[] }
  /** Positions in the lines that end an unsolved-goals error, in the text at `version`. Replaces earlier ones. */
  | { type: 'unsolvedGoals'; version: number; lines: number[] }
  /** How Lean's icons and unsolved-goals marks look, from the Lean extension's settings. */
  | { type: 'gutterLook'; look: GutterLook }
  /** How the line numbers look, from LeanMN's settings. */
  | { type: 'look'; look: EditorLook }
  | { type: 'lineNumbers'; look: LineNumbersLook }
  /** The answer to the `ask` with this `id`, as `Requests` has it for its kind. */
  | { type: 'answer'; id: number; answer: unknown }
  /** The `ask` with this `id` went wrong. */
  | { type: 'failed'; id: number; problem: string }
  /** Whether the panel of suggestions' details is shown. */
  | { type: 'suggestionDetailsShown'; isShown: boolean }
  /** Take the focus, keeping the cursor where it is. */
  | { type: 'focus' }
  /**
   * Move the cursor to `from`, selecting up to `to`, and take the focus. `isCentred` puts it in the middle of
   * the window if it isn't in view, as for a definition.
   */
  | { type: 'select'; from: LinePosition; to: LinePosition; isCentred?: boolean }
  /** Put the cursor back where it was when the file was last left, with the line `top` (from 0) at the top of the window. */
  | { type: 'restore'; from: LinePosition; to: LinePosition; top: number }
  /** Run one of the page's own commands, whose key is bound in VS Code. */
  | { type: 'run'; command: PageCommand }
