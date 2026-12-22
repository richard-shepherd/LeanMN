/**
 * Rename (F2). VS Code asks Lean where a name is used, through the Lean extension. The page makes the changes in its own
 * file. Once it has, those in the project's other files are made here, and left unsaved, as VS Code does.
 *
 * The uses are Lean's references, not the changes its own rename gives, which replace `(h)` and `(h : a = b)`, brackets
 * and all, with the new name. Its rename is only asked whether the new name is allowed.
 */
import * as vscode from 'vscode'
import { nameAt } from '../../src/core/lexer.ts'
import { contains, innermost, renamedUse } from '../../src/core/renaming.ts'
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

/** Lean's references to the name at `position`, its declaration included, by file. */
async function referencesTo(uri: vscode.Uri, position: LinePosition): Promise<Map<string, vscode.Location[]>> {
  const found = (await vscode.commands.executeCommand<vscode.Location[]>('vscode.executeReferenceProvider', uri, toVscode(position))) ?? []
  const files = new Map<string, vscode.Location[]>()
  for (const location of found) files.set(location.uri.toString(), [...(files.get(location.uri.toString()) ?? []), location])
  return files
}

/** Whether `text` is a name and nothing else. */
const isName = (text: string) => nameAt(text, 0)?.to === text.length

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
  // For a name in brackets, Lean gives the brackets too.
  if (!isName(document.getText(range))) {
    const own = (await referencesTo(document.uri, position)).get(document.uri.toString()) ?? []
    range = innermost(own.map((r) => r.range)).find((r) => r.contains(toVscode(position)))
    if (!range || !isName(document.getText(range))) return { problem: '' }
  }
  return { range: { start: at(range.start), end: at(range.end) } }
}

/** Makes a rename's changes to the project's other files. Gives why if none were made. */
type ChangeOthers = () => Promise<Problem | null>

/**
 * The changes that rename the name at `position`: those to `document`, for the page to make, and those to other files, if
 * there are any, to be made after that. Or why it can't be done. Changes nothing itself.
 */
export async function renameAt(document: vscode.TextDocument, position: LinePosition, name: string): Promise<{ edits: RenameEdit[]; changeOthers?: ChangeOthers } | Problem> {
  const target = await prepareRename(document, position)
  if ('problem' in target) return { problem: target.problem || OUT_OF_DATE }
  const old = document.getText(new vscode.Range(toVscode(target.range.start), toVscode(target.range.end)))
  const { version } = document
  try {
    await vscode.commands.executeCommand('vscode.executeDocumentRenameProvider', document.uri, toVscode(position), name)
  } catch (e) {
    const message = messageOf(e)
    return { problem: /is not an identifier/.test(message) ? `\`${name}\` can't be a name in Lean.` : message }
  }
  const files = [...(await referencesTo(document.uri, position)).values()]
  if (files.length === 0) return { problem: OUT_OF_DATE }
  if (files.some(([first]) => isReadOnly(first!.uri))) return { problem: IN_LIBRARY }

  // Everything's checked before anything's changed, and the other files' texts again just before they are.
  const own: RenameEdit[] = []
  const others = new vscode.WorkspaceEdit()
  const texts = new Map<vscode.Uri, string>()
  for (const locations of files) {
    const { uri } = locations[0]!
    const isOwn = uri.toString() === document.uri.toString()
    const file = isOwn ? document : await vscode.workspace.openTextDocument(uri)
    if (!isOwn) texts.set(uri, file.getText())
    const ranges = locations.map((location) => location.range)
    const uses = innermost(ranges)
    // With the cursor in such brackets, Lean also gives the uses of any other name they're for: `n` in `(h : n = 1)`.
    const isInBrackets = isOwn && ranges.some((r) => !uses.some((use) => use.isEqual(r)) && contains(r, target.range))
    for (const range of uses) {
      const text = file.getText(range)
      const insert = renamedUse(text, old, name)
      if (insert === undefined) {
        if (isInBrackets && isName(text)) continue
        const where = `line ${range.start.line + 1}${isOwn ? '' : ` of ${vscode.workspace.asRelativePath(uri)}`}`
        return { problem: `Nothing was renamed: Lean gives \`${text}\` on ${where} as a use of \`${old}\`.` }
      }
      if (isOwn) own.push({ range: { start: at(range.start), end: at(range.end) }, insert })
      else others.replace(uri, range, insert)
    }
  }
  if (document.version !== version) return { problem: OUT_OF_DATE }
  if (others.size === 0) return { edits: own }
  return {
    edits: own,
    async changeOthers() {
      const files = await Promise.all([...texts].map(async ([uri, text]) => ({ file: await vscode.workspace.openTextDocument(uri), text })))
      const changed = files.find(({ file, text }) => file.getText() !== text)
      if (changed) return { problem: `${vscode.workspace.asRelativePath(changed.file.uri)} changed meanwhile. Try again.` }
      return (await vscode.workspace.applyEdit(others)) ? null : { problem: "The project's other files couldn't be changed." }
    },
  }
}
