/**
 * Lean's suggestions for the page's list. They're asked of Lean itself, through the Lean extension's client, not
 * of VS Code's `vscode.executeCompletionItemProvider`: that gives the types of only the first few suggestions, before
 * they're in order, and adds words from the file where Lean has no suggestions.
 */
import * as vscode from 'vscode'
import { clientFor, startedLeanClients } from './lean.ts'
import type { Requests } from './messages.ts'
import type { LinePosition } from './positions.ts'

/** One of Lean's suggestions: LSP's `CompletionItem`, as far as it's used. */
export interface LeanSuggestion {
  label: string
  kind?: number
  /** Its type, which is only there once it's been resolved. */
  detail?: string
  /** There from the start for tactics, and otherwise once it's been resolved. */
  documentation?: string | { value: string }
}

/** Sends one of LSP's requests for suggestions: `textDocument/completion` or `completionItem/resolve`. */
export type LeanSuggest = (method: string, params: unknown, token: vscode.CancellationToken) => Promise<unknown>

/** The suggestions for one of our editors. */
export class Suggester {
  private readonly uri: vscode.Uri
  private readonly log: vscode.OutputChannel
  private readonly standIn: () => LeanSuggest | undefined
  /** Lean's last answer, for its details. */
  private last: { list: number; items: LeanSuggestion[] } | undefined
  /** The request being answered, which a newer one makes pointless. */
  private current: vscode.CancellationTokenSource | undefined
  private nextList = 0

  constructor(uri: vscode.Uri, log: vscode.OutputChannel, standIn: () => LeanSuggest | undefined) {
    this.uri = uri
    this.log = log
    this.standIn = standIn
  }

  private ask(method: string, params: unknown, token: vscode.CancellationToken): Promise<unknown> {
    const standIn = this.standIn()
    if (standIn) return standIn(method, params, token)
    const clients = startedLeanClients()
    const client = clients && clientFor(clients, this.uri)
    return client?.isRunning() ? client.sendRequest(method, params, token) : Promise.resolve(null)
  }

  async suggest(position: LinePosition): Promise<Requests['suggest']['answer']> {
    const list = this.nextList++
    this.current?.cancel()
    const current = new vscode.CancellationTokenSource()
    this.current = current
    let items: LeanSuggestion[] = []
    let isIncomplete = false
    try {
      const params = { textDocument: { uri: this.uri.toString() }, position }
      const answer = (await this.ask('textDocument/completion', params, current.token)) as
        | LeanSuggestion[]
        | { items: LeanSuggestion[]; isIncomplete: boolean }
        | null
      if (Array.isArray(answer)) items = answer
      else if (answer) ({ items, isIncomplete } = answer)
    } catch (e) {
      if (!current.token.isCancellationRequested) this.log.appendLine(`Suggestions: ${String(e)}`)
    }
    if (this.current === current) this.last = { list, items }
    return { list, names: items.map((i) => i.label), kinds: items.map((i) => i.kind ?? 0), isIncomplete }
  }

  async detailsOf(list: number, index: number): Promise<Requests['suggestionDetails']['answer']> {
    const item = this.last?.list === list ? this.last.items[index] : undefined
    let found = item
    try {
      const { token } = new vscode.CancellationTokenSource()
      if (item) found = ((await this.ask('completionItem/resolve', item, token)) as LeanSuggestion | null) ?? item
    } catch {
      // The file may have changed since, and it's only extra.
    }
    const { detail, documentation } = found ?? {}
    const text = typeof documentation === 'object' ? documentation?.value : documentation
    return { ...(detail && { type: detail }), ...(text && { documentation: text }) }
  }

  dispose() {
    this.current?.cancel()
    this.last = undefined
  }
}
