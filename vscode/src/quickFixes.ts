/**
 * Quick fixes: VS Code's code actions for a place in the file, which are Lean's, through the Lean extension. The page
 * lists them, and the chosen one is made here, in the document, and reaches the page as a change made elsewhere.
 *
 * Only those that are edits are offered. Other extensions' can be commands for VS Code's active text editor, which ours isn't.
 */
import * as vscode from 'vscode'
import type { LspRange } from './infoview.ts'

/** Lean only works out some of the edits when asked to, for at most this many. */
const MOST = 100
const CHANGED = 'The file changed meanwhile, so nothing was done. Try again.'

const isOffered = ({ kind, disabled }: vscode.CodeAction) => !disabled && !(kind && vscode.CodeActionKind.Source.contains(kind))

/** The fixes for one of our editors. */
export class QuickFixer {
  private readonly document: vscode.TextDocument
  /** The fixes last listed, and the version of the document they're for. */
  private last: { list: number; version: number; actions: vscode.CodeAction[] } | undefined
  private nextList = 0

  constructor(document: vscode.TextDocument) {
    this.document = document
  }

  private async find({ start, end }: LspRange, resolved: number): Promise<vscode.CodeAction[]> {
    const range = this.document.validateRange(new vscode.Range(start.line, start.character, end.line, end.character))
    const found = await vscode.commands.executeCommand<(vscode.CodeAction | vscode.Command)[]>('vscode.executeCodeActionProvider', this.document.uri, range, undefined, resolved)
    // A plain command has its name where a code action has its command.
    return (found ?? []).filter((action): action is vscode.CodeAction => typeof action.command !== 'string').filter(isOffered)
  }

  /** Whether there are any. An edit that's still to be worked out counts, as working it out can take Lean a while. */
  async has(range: LspRange): Promise<boolean> {
    return (await this.find(range, 0)).some(({ edit, command }) => edit || !command)
  }

  async list(range: LspRange): Promise<{ list: number; titles: string[] }> {
    const { version } = this.document
    const found = (await this.find(range, MOST)).filter(({ edit }) => edit)
    // Lean offers the same one again for each goal, as for `all_goals exact?`.
    const actions = [...new Map(found.map((action) => [JSON.stringify([action.title, action.edit!.entries()]), action])).values()]
    // Lean's own first choices first, as VS Code has them.
    actions.sort((a, b) => Number(b.isPreferred ?? false) - Number(a.isPreferred ?? false))
    const list = this.nextList++
    this.last = { list, version, actions }
    return { list, titles: actions.map(({ title }) => title) }
  }

  /** Makes the fix at `index` in the `list`. Gives why if it wasn't. */
  async apply(list: number, index: number): Promise<{ problem: string } | null> {
    const { last, document } = this
    const action = last?.list === list ? last.actions[index] : undefined
    if (!action || last!.version !== document.version) return { problem: CHANGED }
    if (!(await vscode.workspace.applyEdit(action.edit!))) return { problem: "VS Code couldn't make this change." }
    const { command } = action
    if (command) await vscode.commands.executeCommand(command.command, ...(command.arguments ?? []))
    return null
  }
}
