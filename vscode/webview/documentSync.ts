/**
 * Keeps the page and VS Code's document the same. The document belongs to VS Code: the page sends it
 * each edit as one small change, and takes in changes made elsewhere (the text editor, Claude, git).
 *
 * Only one edit is on its way at a time. Each is based on a version of the document, and the extension
 * refuses it if the document has changed since: the page then gets the new version, and sends its edit
 * again on top of that.
 *
 * The document gets the text tidied: no spaces at the ends of lines, and one
 * newline at the end. These are the Lean extension's rules for saving, so with auto-save on, the save
 * never removes a space that's just been typed. The page keeps what was typed.
 */
import { minimalChange } from '../../src/editor/minimalChange.ts'
import { bringIn, tidy } from '../../src/editor/tidy.ts'

export interface Change {
  from: number
  to: number
  insert: string
}

/** What syncing needs from the page and the extension. Texts have `\n` line endings. */
export interface DocumentSyncHost {
  /** The page's text, including math being typed in an open field. */
  getText(): string
  /** Puts in a new version of the text, after a change made elsewhere. */
  setText(text: string): void
  /** Sends an edit to the document at version `base`. The answer comes to `applied` or `rejected`. */
  send(edit: Change & { base: number }): void
}

export class DocumentSync {
  private readonly host: DocumentSyncHost
  /** The document, as last heard from the extension. */
  private known: { version: number; text: string }
  /** The text the edit on its way gives, if there is one. */
  private sent: string | undefined
  /** Spaces at the ends of lines are sent too, for now. */
  private isAsTyped = false
  /** The document was sent such spaces, which are still to be taken out. */
  private hasSpaces = false
  /** Called once the document has all of the page's edits. */
  private waiting: (() => void)[] = []

  constructor(version: number, text: string, host: DocumentSyncHost) {
    this.known = { version, text }
    this.host = host
  }

  /** The version of the document last heard of. */
  get version(): number {
    return this.known.version
  }

  /** The document's text at `version`, if that's the version last heard of. */
  textAt(version: number): string | undefined {
    return version === this.known.version ? this.known.text : undefined
  }

  /** To be called after each change to the page's text. Sends it, unless an edit is already on its way. */
  edited() {
    if (this.sent !== undefined) return
    this.sendChange()
    if (this.sent === undefined) for (const done of this.waiting.splice(0)) done()
  }

  private sendChange() {
    const text = this.toSend(this.known.text)
    const change = minimalChange(this.known.text, text)
    if (!change) return
    this.sent = text
    this.hasSpaces = this.isAsTyped
    this.host.send({ ...change, base: this.known.version })
  }

  /** Waits until the document has all of the page's edits. */
  settled(): Promise<void> {
    return new Promise((done) => {
      this.waiting.push(done)
      this.edited()
    })
  }

  /**
   * Whether the document gets the text as typed, not tidied, as Lean's suggestions can need (`isAfterEndSpace`).
   * Turning it off takes the spaces out again.
   */
  sendAsTyped(isAsTyped: boolean) {
    this.isAsTyped = isAsTyped
    this.edited()
  }

  /** The edit on its way was made, giving `version`. */
  applied(version: number) {
    const sent = this.sent
    this.sent = undefined
    // A newer version may have arrived already, with this edit in it.
    if (sent !== undefined && version > this.known.version) this.known = { version, text: sent }
    this.edited()
  }

  /**
   * The edit on its way wasn't made, as the document had changed. It's sent again when the new version
   * arrives (sending it now could be refused again), or after the next edit.
   */
  rejected() {
    this.sent = undefined
  }

  /** The document is now `text`, after a change made elsewhere. */
  received(version: number, text: string) {
    if (version <= this.known.version) return
    const old = this.known.text
    this.known = { version, text }
    const page = this.host.getText()
    // Edits the page made that the document hadn't got, as their edit was on its way or refused.
    const mine = minimalChange(old, this.toSend(old))
    const merged = mine ? rebase(old, this.toSend(old), text) : bringIn(page, old, text)
    if (merged !== page) this.host.setText(merged)
    this.edited()
  }

  /** What the document should contain. It's only tidied if there are edits, so looking at a file never changes it. */
  private toSend(document: string): string {
    const page = this.host.getText()
    if (this.isAsTyped) return page
    return page === document && !this.hasSpaces ? document : tidy(page)
  }
}

/**
 * Whether `pos` is after a space that tidying would take out, at the end of its line. Lean only suggests tactics there if it
 * has the space: on a line of only spaces, where it goes by the indentation, and after `· `, `by ` or `| inl h => `.
 */
export function isAfterEndSpace(text: string, pos: number): boolean {
  return /[ \t]$/.test(text.slice(0, pos)) && /^[ \t]*(\n|$)/.test(text.slice(pos))
}

/**
 * The page's edit (`old` to `mine`) made again on a newer version of the document (`old` to `theirs`).
 * If the two changes overlap, theirs wins.
 */
export function rebase(old: string, mine: string, theirs: string): string {
  const ours = minimalChange(old, mine)
  const their = minimalChange(old, theirs)
  if (!ours) return theirs
  if (!their) return mine
  if (ours.to < their.from) return theirs.slice(0, ours.from) + ours.insert + theirs.slice(ours.to)
  if (their.to < ours.from) {
    const shift = their.insert.length - (their.to - their.from)
    return theirs.slice(0, ours.from + shift) + ours.insert + theirs.slice(ours.to + shift)
  }
  return theirs
}
