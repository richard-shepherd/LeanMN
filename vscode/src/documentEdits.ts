/**
 * The extension's half of keeping a page and its document the same: makes the page's edits, and tells it of changes made
 * elsewhere. The page's half, and the rules for both, are in `vscode/webview/documentSync.ts`. This is kept apart from
 * VS Code so that both halves can be tested together (`test/documentRaces.test.ts`).
 */
import type { FromPage, ToPage } from './messages.ts'

/** The document, and the page it's shown in. Texts have `\n` line endings. */
export interface DocumentEditsHost {
  version(): number
  getText(): string
  /** Replaces part of the document, whose text is `text`. Gives whether it was done. */
  replace(text: string, from: number, to: number, insert: string): PromiseLike<boolean>
  /** Sends the page the document's version and text. */
  sendText(): void
  send(message: ToPage & { type: 'applied' | 'rejected' }): void
  /** The document can't be edited, for this reason if it's known. Not called again until an edit has been made. */
  cannotEdit(reason?: unknown): void
}

export class DocumentEdits {
  private readonly host: DocumentEditsHost
  /** The page's edit being made, until the document has it: the text it gives. */
  private applying: { text: string } | undefined
  /** The user has been told that the document can't be edited. */
  private isFailing = false

  constructor(host: DocumentEditsHost) {
    this.host = host
  }

  /** Makes an edit from the page. It's answered here if it's refused, or else by `changed`. */
  async apply({ base, from, to, insert }: Omit<FromPage & { type: 'edit' }, 'type'>) {
    const { host } = this
    if (host.version() !== base || this.applying) return this.reject()
    const text = host.getText()
    const current = { text: text.slice(0, from) + insert + text.slice(to) }
    this.applying = current
    let isMade = false
    let reason: unknown
    try {
      isMade = await host.replace(text, from, to, insert)
    } catch (e) {
      reason = e
    }
    if (this.applying !== current) return
    this.applying = undefined
    this.reject()
    if (isMade || host.version() !== base || this.isFailing) return
    this.isFailing = true
    host.cannotEdit(reason)
  }

  /** To be called after each change to the document's text. */
  changed() {
    const { host } = this
    if (this.applying?.text !== host.getText()) return host.sendText()
    // The page's own edit. It's answered now, not once VS Code says it's made, as the document may have changed again by
    // then: told of that change first, the page couldn't tell that its edit was in it.
    this.applying = undefined
    this.isFailing = false
    host.send({ type: 'applied', version: host.version() })
  }

  private reject() {
    const { host } = this
    host.send({ type: 'rejected', version: host.version(), text: host.getText() })
  }
}
