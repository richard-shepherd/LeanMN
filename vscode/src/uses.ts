/** The uses of a name in its file, for highlighting them: Lean's, through VS Code. */
import * as vscode from 'vscode'
import { innermost } from '../../src/core/renaming.ts'
import type { LspRange } from './infoview.ts'
import type { LinePosition } from './positions.ts'

const at = ({ line, character }: vscode.Position): LinePosition => ({ line, character })

export async function usesAt(uri: vscode.Uri, { line, character }: LinePosition): Promise<LspRange[]> {
  const found = await vscode.commands.executeCommand<vscode.DocumentHighlight[]>('vscode.executeDocumentHighlights', uri, new vscode.Position(line, character))
  return innermost((found ?? []).map(({ range }) => ({ start: at(range.start), end: at(range.end) })))
}
