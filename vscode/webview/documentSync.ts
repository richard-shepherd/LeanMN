/**
 * Keeps the page and VS Code's document the same. The document belongs to VS Code: the page sends it
 * each edit as one small change, and takes in changes made elsewhere (the text editor, Claude, git).
 *
 * The rules, for this and the extension's half (`vscode/src/documentEdits.ts`):
 * - Only one edit is on its way at a time, and each gets one answer, `applied` or `rejected`. What's typed meanwhile is
 *   sent after that, as the difference between the page's text and the document's.
 * - Each edit is for a version of the document, and is refused if the document has changed since.
 * - The extension sends the text after every change but the page's own, and sends its messages in the order things
 *   happened. So a new version sent before `applied` doesn't have the edit in it, and one sent after does.
 * - A new version usually comes before the refusal it causes. The page takes it in at once, putting its own edits
 *   on top, and sends them when the refusal comes.
 * - A refusal has the document's version and text, so the page can always carry on from it. If the version is the one the
 *   edit was for, VS Code couldn't make it, so it isn't sent again until the next edit, or it could go on for ever.
 * - An edit never cuts a character in half (`minimalChange.ts`).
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
  /** The edit on its way, if there is one: the text it gives, and the version it's for. */
  private sent: { text: string; base: number } | undefined
  /** A new version is being put in the page, whose text is neither the old nor the new until that's done. */
  private isReceiving = false
  /** Spaces at the ends of lines are sent too, for now. */
  private isAsTyped = false
  /** The document was sent such spaces, which are still to be taken out. */
  private hasSpaces = false
  /** Called once the document has all of the page's edits, or can't be given them. */
  private waiting: ((hasEdits: boolean) => void)[] = []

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
    if (this.sent || this.isReceiving) return
    this.sendChange()
    if (!this.sent) this.answerWaiting(true)
  }

  private answerWaiting(hasEdits: boolean) {
    for (const done of this.waiting.splice(0)) done(hasEdits)
  }

  private sendChange() {
    const text = this.toSend(this.known.text)
    const change = minimalChange(this.known.text, text)
    if (!change) return
    this.sent = { text, base: this.known.version }
    this.hasSpaces = this.isAsTyped
    this.host.send({ ...change, base: this.known.version })
  }

  /** Waits until the document has all of the page's edits. Gives `false` if they couldn't be made. */
  settled(): Promise<boolean> {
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
    if (sent && version > this.known.version) this.known = { version, text: sent.text }
    this.edited()
  }

  /** The edit on its way wasn't made. The document is at `version`, with this text. */
  rejected(version: number, text: string) {
    const base = this.sent?.base
    this.sent = undefined
    if (version > this.known.version) this.received(version, text)
    // The new version arrived before the refusal, so the page has it, but its edit still has to be made on top.
    else if (this.known.version !== base) this.edited()
    // Sending the same edit again could go on for ever. The next edit tries again.
    else this.answerWaiting(false)
  }

  /** The document is now `text`, after a change made elsewhere. */
  received(version: number, text: string) {
    if (version <= this.known.version) return
    const old = this.known.text
    this.known = { version, text }
    const page = this.host.getText()
    // Edits the page made that the document hadn't got, as their edit was on its way or refused. They're compared tidied:
    // otherwise tidying the rest of the file would count as part of them, and they'd seem to overlap any other change.
    const [before, mine] = [tidy(old), tidy(page)]
    const merged = mine === before ? bringIn(page, old, text) : rebase(before, mine, tidy(text))
    this.isReceiving = true
    try {
      if (merged !== page) this.host.setText(merged)
    } finally {
      this.isReceiving = false
    }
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
