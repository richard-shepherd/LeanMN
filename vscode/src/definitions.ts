/**
 * Go to Definition from our editor. A definition in the same file is given back to the page; one in another
 * file (Mathlib, Lean itself, another file of the project) is shown in another of our editors, as a preview
 * tab. Go Back from there returns to the editor jumped from, and Go Forward goes there again. VS Code's own
 * history can't do this: going back, it reopens a file in a text editor when it was ever in one, as it is
 * while Lean starts.
 */
import * as vscode from 'vscode'
import type { LspRange } from './infoview.ts'
import type { LinePosition } from './positions.ts'

/** What this needs of our editors. */
export interface Editors {
  /**
   * Shows `uri` in our editor, with `range` selected. If it's open already, it's only selected if `isMoved`,
   * and otherwise the cursor stays where it was left.
   */
  showAt(uri: vscode.Uri, range: LspRange, isMoved: boolean): Promise<void>
  /** Brings `panel` to the front, with its page focused. */
  reveal(panel: vscode.WebviewPanel): void
}

/** A jump from our editor (its panel) to a definition in another file. */
interface Jump {
  from: vscode.WebviewPanel
  to: vscode.Uri
  /** The definition's name. */
  range: LspRange
}

/** At most this many jumps are kept, as in VS Code's history. */
const MAX_JUMPS = 50

/** Where the name at `position` in `uri` is defined, from every definition provider. */
export async function definitionsOf(uri: vscode.Uri, position: LinePosition): Promise<{ uri: vscode.Uri; range: vscode.Range }[]> {
  const found =
    (await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
      'vscode.executeDefinitionProvider',
      uri,
      new vscode.Position(position.line, position.character),
    )) ?? []
  return found.map((d) => ('targetUri' in d ? { uri: d.targetUri, range: d.targetSelectionRange ?? d.targetRange } : { uri: d.uri, range: d.range }))
}

export class Definitions {
  private back: Jump[] = []
  private forward: Jump[] = []
  private readonly editors: Editors

  constructor(editors: Editors) {
    this.editors = editors
  }

  /**
   * Goes to the definition at `position` in `uri`, shown in `from`, as VS Code's text editor would, from
   * every definition provider (Lean's, through the Lean extension), taking the first if there are several.
   * One in the same file is given back (where its name is), for the page to select. One elsewhere is shown,
   * giving `null`.
   */
  async goTo(from: vscode.WebviewPanel, uri: vscode.Uri, position: LinePosition): Promise<LspRange | null> {
    const [first] = await definitionsOf(uri, position)
    if (!first) return null
    const { uri: to, range } = first
    const at = (p: vscode.Position) => ({ line: p.line, character: p.character })
    const name = { start: at(range.start), end: at(range.end) }
    if (to.toString() === uri.toString()) return name
    if (!to.path.endsWith('.lean')) {
      await vscode.window.showTextDocument(to, { selection: new vscode.Selection(range.start, range.end), preview: true })
      return null
    }
    this.back = [...this.back, { from, to, range: name }].slice(-MAX_JUMPS)
    this.forward = []
    await this.editors.showAt(to, name, true)
    return null
  }

  /**
   * Go Back or Go Forward from our editor (its `panel`, showing `uri`), once the page's own jumps are used
   * up: through the jumps between our editors, then VS Code's history.
   */
  navigate(panel: vscode.WebviewPanel, uri: vscode.Uri, direction: 'back' | 'forward') {
    if (direction === 'back') {
      const jump = this.back.at(-1)
      if (jump && jump.to.toString() === uri.toString()) {
        this.back.pop()
        this.forward.push(jump)
        return this.editors.reveal(jump.from)
      }
    } else {
      const jump = this.forward.at(-1)
      if (jump && jump.from === panel) {
        this.forward.pop()
        this.back.push(jump)
        return void this.editors.showAt(jump.to, jump.range, false)
      }
    }
    void vscode.commands.executeCommand(direction === 'back' ? 'workbench.action.navigateBack' : 'workbench.action.navigateForward')
  }

  /** Our editor `panel` has closed, so nothing can go back to it. */
  closed(panel: vscode.WebviewPanel) {
    this.back = this.back.filter((jump) => jump.from !== panel)
    this.forward = this.forward.filter((jump) => jump.from !== panel)
  }
}

/**
 * Whether the page shouldn't edit `uri`: a library's file (under `.lake`, as Mathlib's are) or Lean's own
 * (in its toolchain, under `.elan`).
 */
export function isReadOnly(uri: vscode.Uri): boolean {
  const folders = uri.path.split('/')
  return folders.includes('.lake') || folders.includes('.elan')
}
