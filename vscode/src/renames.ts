/**
 * Rename (F2). VS Code asks Lean where a name is used, through the Lean extension. The page makes the changes in its own
 * file, and those in the project's other files are made here, and left unsaved, as VS Code does.
 */
import * as vscode from 'vscode'
import { renamedUse } from '../../src/core/renaming.ts'
import { definitionsOf, isReadOnly } from './definitions.ts'
import type { LspRange } from './infoview.ts'
import type { LinePosition } from './positions.ts'

export type RenameEdit = { range: LspRange; insert: string }
type Problem = { problem: string }

const IN_LIBRARY = "It's defined in a library, so it can't be renamed."
const OUT_OF_DATE = "Lean's list of where it's used is out of date. Try again in a moment."

const toVscode = ({ line, character }: LinePosition) => new vscode.Position(line, character)
const at = ({ line, character }: vscode.Position): LinePosition => ({ line, character })
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The name at `position` that can be renamed, or why there isn't one: an empty `problem` if there's no name there. */
export async function prepareRename(document: vscode.TextDocument, position: LinePosition): Promise<{ range: LspRange } | Problem> {
  let range: vscode.Range | undefined
  try {
    const found = await vscode.commands.executeCommand<{ range: vscode.Range } | undefined>('vscode.prepareRename', document.uri, toVscode(position))
    range = found?.range
  } catch {
    // How VS Code says that it can't be renamed.
  }
  if (!range || range.isEmpty) return { problem: '' }
  // Lean names a `have` with no name `this`, so there's nothing to change where it's declared.
  if (document.getText(range) === 'this') return { problem: '`this` is Lean\'s own name for it. Name it where it\'s declared, as in `have h : …`.' }
  // Lean would rename it all through Mathlib, which takes a while to work out, too.
  const [definition] = await definitionsOf(document.uri, position)
  if (definition && isReadOnly(definition.uri)) return { problem: IN_LIBRARY }
  return { range: { start: at(range.start), end: at(range.end) } }
}

/** Renames the name at `position`, giving the changes to `document` for the page to make, or why it can't be done. */
export async function renameAt(document: vscode.TextDocument, position: LinePosition, name: string): Promise<{ edits: RenameEdit[] } | Problem> {
  const target = await prepareRename(document, position)
  if ('problem' in target) return { problem: target.problem || OUT_OF_DATE }
  const old = document.getText(new vscode.Range(toVscode(target.range.start), toVscode(target.range.end)))
  const { version } = document
  let found: vscode.WorkspaceEdit
  try {
    found = await vscode.commands.executeCommand<vscode.WorkspaceEdit>('vscode.executeDocumentRenameProvider', document.uri, toVscode(position), name)
  } catch (e) {
    const message = messageOf(e)
    return { problem: /is not an identifier/.test(message) ? `\`${name}\` can't be a name in Lean.` : message }
  }
  const entries = found?.entries().filter(([, edits]) => edits.length > 0) ?? []
  if (entries.length === 0) return { problem: OUT_OF_DATE }
  if (entries.some(([uri]) => isReadOnly(uri))) return { problem: IN_LIBRARY }

  // Everything's checked before anything's changed.
  const own: RenameEdit[] = []
  const others = new vscode.WorkspaceEdit()
  for (const [uri, edits] of entries) {
    const isOwn = uri.toString() === document.uri.toString()
    const file = isOwn ? document : await vscode.workspace.openTextDocument(uri)
    for (const { range } of edits) {
      const insert = renamedUse(file.getText(range), old, name)
      if (insert === undefined) return { problem: isOwn ? OUT_OF_DATE : `Lean's list of where it's used in ${vscode.workspace.asRelativePath(uri)} is out of date. Build the project, then try again.` }
      if (isOwn) own.push({ range: { start: at(range.start), end: at(range.end) }, insert })
      else others.replace(uri, range, insert)
    }
  }
  if (document.version !== version) return { problem: OUT_OF_DATE }
  if (others.size > 0 && !(await vscode.workspace.applyEdit(others))) return { problem: "The project's other files couldn't be changed." }
  return { edits: own }
}
