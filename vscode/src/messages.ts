/** What our extension and its editor page send each other. Texts have `\n` line endings. */
import type { Diagnostic, GutterLook, GutterMark, LineNumbersLook, PageCommand, Progress, SuggestionDetails } from '../../src/editor/host.ts'
import type { LinePosition } from './positions.ts'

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
  /** The infoview's key was pressed. */
  | { type: 'toggleInfoview' }
  /** Asks for Lean's hover info at `position`, answered with a `hover` of the same `id`. */
  | { type: 'hover'; id: number; position: LinePosition }
  /**
   * Go to Definition at `position`, answered with a `definition` of the same `id`. A definition in another
   * file is shown in another of our editors.
   */
  | { type: 'definition'; id: number; position: LinePosition }
  /** Asks for the name at `position`, to rename it, answered with a `renamePrepared` of the same `id`. */
  | { type: 'prepareRename'; id: number; position: LinePosition }
  /** Renames the name at `position` to `name`, answered with a `renamed` of the same `id`. */
  | { type: 'rename'; id: number; position: LinePosition; name: string }
  /** Asks for Lean's suggestions at `position`, answered with a `suggestions` of the same `id`. */
  | { type: 'suggest'; id: number; position: LinePosition }
  /** Asks for the details of a suggestion, by its index in the `suggestions` with this `id`, answered with a `suggestionDetails`. */
  | { type: 'suggestionDetails'; id: number; index: number }
  /** The panel of suggestions' details was shown or hidden, which is remembered, and passed on to the other pages. */
  | { type: 'suggestionDetailsToggled'; isShown: boolean }
  /** Go Back or Go Forward in VS Code's history, as the page has none of its own left. */
  | { type: 'navigate'; direction: 'back' | 'forward' }
  /** The window has been scrolled: `top` is the line (from 0) at its top. */
  | { type: 'scrolled'; top: number }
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
  | { type: 'lineNumbers'; look: LineNumbersLook }
  /** Lean's hover info for the `hover` with this `id`: Markdown sections, and the range they're about. */
  | { type: 'hover'; id: number; hover: { contents: string[]; range?: { start: LinePosition; end: LinePosition } } | null }
  /** Where the name is defined, for the `definition` with this `id`, if it's in the same file (not otherwise). */
  | { type: 'definition'; id: number; range: { start: LinePosition; end: LinePosition } | null }
  /** Where the name for the `prepareRename` with this `id` is, or why it can't be renamed (empty if there's none). */
  | { type: 'renamePrepared'; id: number; target: { range: { start: LinePosition; end: LinePosition } } | { problem: string } }
  /** The changes the page should make for the `rename` with this `id` (those in other files are made), or why there are none. */
  | { type: 'renamed'; id: number; result: { edits: { range: { start: LinePosition; end: LinePosition }; insert: string }[] } | { problem: string } }
  /** Lean's suggestions for the `suggest` with this `id`: their names, and their kinds, as LSP's. */
  | { type: 'suggestions'; id: number; names: string[]; kinds: number[]; isIncomplete: boolean }
  /** The type and documentation of the suggestion at `index` in the `suggestions` with this `id`. */
  | { type: 'suggestionDetails'; id: number; index: number; details: SuggestionDetails }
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
