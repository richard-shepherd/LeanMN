import type { JumpCommand } from './goToDefinition.ts'
import type { Look } from '../ui/look.ts'
import type { LineCommand } from './lineCommands.ts'

/**
 * The link between the page (our editor) and whatever hosts it: VS Code, or the browser tests' page.
 * The host decides which file is shown and where its text comes from, and the page tells it about edits.
 */

/** A file the page can show. The page tells files apart by object, not by name. */
export interface PageFile {
  name: string
  text: string
  /** The file can't be edited in the page, as for a library's file. Its text can still be changed by the host. */
  readOnly?: boolean
}

export type Severity = 'error' | 'warning' | 'info' | 'hint'

/** One of Lean's messages about a file, such as an error. */
export interface Diagnostic {
  from: number
  to: number
  severity: Severity
  message: string
}

/** Lines that Lean is still checking, from the line with `from` to the line with `to`. */
export interface Progress {
  from: number
  to: number
  /** Lean stopped there, and won't check the rest. */
  isFatal: boolean
}

export type MarkKind = 'error' | 'warning' | 'goalsAccomplished'

/** An icon in the gutter for one of Lean's messages, on the lines from the one with `from` to the one with `to`. */
export interface GutterMark {
  kind: MarkKind
  from: number
  to: number
}

/** How Lean's gutter icons and its unsolved-goals mark look, from the Lean extension's settings. */
export interface GutterLook {
  /** The URL of the folder holding the Lean extension's icons. No icons are drawn without it. */
  icons?: string
  /** Which goals-accomplished icon, as in the icons' names: `checkmark`, `circled-checkmark`, `octopus` or `tada`. */
  checkmark: string
  /** The unsolved-goals mark's colour (any CSS colour), in light and dark themes. */
  unsolvedGoals: { light: string; dark: string }
}

/** How the math and the text look, and what's drawn, from the LeanMN settings. */
export interface EditorLook extends Look {
  /** Whether math in comments is drawn, or left as text in its backticks. */
  drawsCommentMath: boolean
  /** Whether the Lean of the math being typed is shown under it. */
  showsPreview: boolean
  /** Whether the text that says how each step is proved is dimmed. */
  dimsTactics: boolean
}

/** How the line numbers look, from the LeanMN settings. */
export interface LineNumbersLook {
  /** As VS Code's `editor.lineNumbers`: every line, none, distances from the cursor's line, or every 10th line. */
  show: 'on' | 'off' | 'relative' | 'interval'
  /** Their size, as a fraction of the text's. */
  size: number
  /** Their colour, and the cursor line's (any CSS colour). Left out, they're the page's own. */
  colour?: string
  cursorColour?: string
}

/**
 * The page's own commands, which a host that binds their keys runs with `Page.run`:
 * `editAsMath` (Ctrl+M) opens a math field, `editAsLean` (Ctrl+L) switches math to plain Lean,
 * `find` (Ctrl+F) and `replace` (Ctrl+H) open Find and Replace, `suggest` (Ctrl+Space) lists Lean's
 * suggestions for the name being typed, or shows and hides their details if they're listed, `rename` (F2) renames the
 * name at the cursor, `quickFix` (Ctrl+.) lists Lean's quick fixes there, `goToDefinition` (F12), `goBack` (Alt+←) and
 * `goForward` (Alt+→) move around, `findNext` (F3) and `findPrevious` (Shift+F3) step through a search, and the line commands
 * (`lineCommands.ts`, such as `copyLineDown`) act on whole lines, as VS Code's text editor's.
 */
export type PageCommand = 'editAsMath' | 'editAsLean' | 'find' | 'replace' | 'suggest' | 'rename' | 'quickFix' | JumpCommand | 'findNext' | 'findPrevious' | LineCommand

/** What the page offers its host. */
export interface Page {
  /** Shows `file`. Each file keeps its own edits and undo history while another one is shown. */
  show(file: PageFile): void
  /** The file's text as it should be saved, including math being typed in an open field. */
  textOf(file: PageFile): string
  /** Puts in the file's new text after a change made elsewhere, as one undo step. */
  setText(file: PageFile, text: string): void
  /** Called before `setText`, so that an open math field can be kept if its text is replaced. */
  beforeReload(file: PageFile, text: string): void
  /**
   * Lean's messages about the file, replacing any earlier ones. Their positions are in `base`, the
   * text Lean checked, which may be behind the page's.
   */
  setDiagnostics(file: PageFile, base: string, diagnostics: Diagnostic[]): void
  /** The parts of the file Lean is still checking (none once it's done), with positions in `base`. */
  setProgress(file: PageFile, base: string, progress: Progress[]): void
  /** Lean's icons in the gutter (errors, warnings, goals accomplished), replacing any earlier ones, with positions in `base`. */
  setGutter(file: PageFile, base: string, marks: GutterMark[]): void
  /** The lines (any position in them, in `base`) that end an unsolved-goals error, marked at their end. */
  setUnsolvedGoals(file: PageFile, base: string, lines: number[]): void
  /** How Lean's gutter icons and unsolved-goals marks look, in every file. */
  setGutterLook(look: GutterLook): void
  /** Whether the panel of details is shown beside the suggestions, in every file. It isn't until this is called. */
  setSuggestionDetails(isShown: boolean): void
  /** How the math and the text look, in every file. */
  setLook(look: EditorLook): void
  /** How the line numbers look, in every file. */
  setLineNumbers(look: LineNumbersLook): void
  /**
   * Moves the cursor to `from`, selecting up to `to`, and gives the page the focus. Positions are in `textOf`.
   * `isCentred` puts the selection in the middle of the window if it isn't in view, as for a definition.
   */
  select(file: PageFile, from: number, to: number, isCentred?: boolean): void
  /**
   * Puts the cursor back where it was when the file was last left, as `select`, with the line `top` (from 0) at the
   * top of the window, as it was then.
   */
  restore(file: PageFile, from: number, to: number, top: number): void
  /** Gives the page the focus, keeping the cursor where it is. */
  focus(): void
  /** Runs one of the page's own commands, as for its key. */
  run(command: PageCommand): void
}

/** The cursor, or a selection from `anchor` to `head`, with positions in the page's `textOf` the file. */
export interface Selection {
  anchor: number
  head: number
  /** In an open math field, its math's Lean so far, which the cursor is in. */
  math?: { from: number; to: number }
}

/** What the page needs from its host. */
export interface EditorHost {
  /** Whether the text can be edited. */
  readonly editable: boolean
  /**
   * The host binds the keys of the page's commands itself (see `PageCommand`), and runs them with `Page.run`.
   * The page then leaves those keys to the host: it doesn't act on them, and stops the text and math fields
   * using them. VS Code does this, so that its own key chords, such as Ctrl+K Ctrl+M, still work.
   */
  readonly bindsKeys?: boolean
  /** Called once the page is ready. The host then shows a file when it has one. */
  start(page: Page): void
  /** The text to save of `file` has changed in the page. */
  edited(file: PageFile): void
  /** The cursor or selection has moved in the shown file, or the text around it has changed. */
  selectionChanged?(file: PageFile, selection: Selection): void
  /** The window has been scrolled in the shown file: `top` is the line (from 0) at its top. */
  scrolled?(file: PageFile, top: number): void
  /** Says something that went wrong but was dealt with, for finding out why. */
  log?(message: string): void
  /** Lean's hover info at `pos` in `textOf` the file, or `null` if it has none. */
  hover?(file: PageFile, pos: number): Promise<HoverInfo | null>
  /**
   * Goes to the definition of the name at `pos` in `textOf` the file. If it's in the same file, gives where
   * its name is there, for the page to select. Otherwise the host shows it, if there is one, and gives `null`.
   */
  goToDefinition?(file: PageFile, pos: number): Promise<{ from: number; to: number } | null>
  /** The name at `pos` in `textOf` the file, for Rename. */
  prepareRename?(file: PageFile, pos: number): Promise<RenameTarget>
  /**
   * Finds the changes that rename the name at `pos` in `textOf` the file to `name`. The page makes those to this file,
   * with positions in the text as it was when asked, and then has the host make those to other files.
   */
  rename?(file: PageFile, pos: number, name: string): Promise<Renamed>
  /** Whether there are quick fixes for `from` to `to` (the selection, or the cursor) in `textOf` the file. */
  hasQuickFixes?(file: PageFile, from: number, to: number): Promise<boolean>
  /** The quick fixes there. */
  quickFixes?(file: PageFile, from: number, to: number): Promise<QuickFixes>
  /** The uses of the name at `pos` in `textOf` the file, itself included, that are in the file. */
  uses?(file: PageFile, pos: number): Promise<{ from: number; to: number }[]>
  /** Lean's suggestions for the name being typed at `pos` in `textOf` the file, or `null` if it has none. */
  suggest?(file: PageFile, pos: number): Promise<Suggestions | null>
  /** The panel of details beside the suggestions was shown or hidden with its key, for the host to remember. */
  suggestionDetailsToggled?(isShown: boolean): void
  /** Goes back or forward in the host's own history of places (VS Code's Go Back), once the page's own is used up. */
  navigate?(direction: 'back' | 'forward'): void
}

/** Where a name to rename is (positions in `textOf`), or why it can't be renamed: empty if there's no name there. */
export type RenameTarget = { from: number; to: number } | { problem: string }

/** The changes that rename a name in the file, or why it couldn't be renamed. */
export type Renamed =
  | {
      edits: { from: number; to: number; insert: string }[]
      /** Makes the changes to other files, if there are any, once the page has made its own. Gives what went wrong, if anything did. */
      changeOthers?(): Promise<OthersProblem | undefined>
    }
  | { problem: string }

/** Why a rename's other files weren't changed. With `isUnknown`, they may have been. */
export interface OthersProblem {
  problem: string
  isUnknown?: boolean
}

/** Edits that Lean offers to make. */
export interface QuickFixes {
  titles: string[]
  /** Has the host make the one at `index`, if the file hasn't changed since. Gives what went wrong, if anything did. */
  apply(index: number): Promise<string | undefined>
}

/** Lean's suggestions, in no useful order. There can be tens of thousands. */
export interface Suggestions {
  names: string[]
  /** What each one is, as LSP's `CompletionItemKind`. */
  kinds: number[]
  /** Lean left some out, so it should be asked again as more is typed. */
  isIncomplete: boolean
  /** The details of the one at `index`, which Lean only works out when asked. */
  detailsOf(index: number): Promise<SuggestionDetails>
}

/** What Lean says about a suggestion. */
export interface SuggestionDetails {
  type?: string
  /** Markdown. */
  documentation?: string
}

/** Lean's hover info: Markdown sections, about the text from `from` to `to` (positions in `textOf`). */
export interface HoverInfo {
  contents: string[]
  from: number
  to: number
}
