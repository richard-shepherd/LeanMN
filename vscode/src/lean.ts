/**
 * The Lean extension (`leanprover.lean4`): its clients (one Lean server per project), for the infoview and suggestions, their
 * progress reports, for the orange bar in the gutter, Lean's messages with its tags, for its gutter icons, and what the
 * clients keep of the last two, for files Lean checked before we started listening. These are the extension's
 * internals, not a documented API. `leanCheck.ts` lists them, with everything else of the extension's that we use elsewhere
 * (its files, settings and markup), and checks they're there. Lean's errors don't need any of it: they're VS Code's diagnostics.
 */
import { readFile } from 'node:fs/promises'
import * as vscode from 'vscode'
import { ICONS_FOLDER, keepsMessages, LeanCheck, missingFromClient, missingFromFiles, missingFromProvider } from './leanCheck.ts'

/** Part of a file that Lean is still checking, as in Lean's `$/lean/fileProgress` notifications. */
export interface LeanFileProgress {
  range: { start: { line: number; character: number }; end: { line: number; character: number } }
  /** 1 while it's being checked, 2 if Lean stopped there. Left out by older versions of Lean. */
  kind?: number
}

type LspRange = { start: { line: number; character: number }; end: { line: number; character: number } }

/** One of Lean's messages, as Lean sends it: an LSP diagnostic with Lean's additions. */
export interface LeanDiagnostic {
  range: LspRange
  /** All of what an error is about, where `range` may only be its start. */
  fullRange?: LspRange
  /** LSP's: 1 error, 2 warning, 3 information, 4 hint. */
  severity?: number
  message: string
  /** What the message is: 1 unsolved goals, 2 goals accomplished. */
  leanTags?: number[]
  /** Left out of VS Code's diagnostics, as "Goals accomplished!" is. */
  isSilent?: boolean
}

/** All of Lean's messages about a file (a URI as a string), silent ones too. */
export interface LeanDiagnosticsParams {
  uri: string
  diagnostics: LeanDiagnostic[]
}

/** A file or folder as the Lean extension gives it (its `ExtUri`): `fsPath` for files, `path` for untitled ones. */
interface ExtUri {
  scheme: string
  fsPath?: string
  asUri(): vscode.Uri
  toString(): string
}

/** One Lean server, for the project in `getClientFolder()`. */
export interface LeanClient {
  getClientFolder(): ExtUri
  isRunning(): boolean
  /** Rejects if Lean isn't running. */
  sendRequest(method: string, params: unknown, token?: vscode.CancellationToken): Promise<unknown>
  /** Does nothing if Lean isn't running. */
  sendNotification(method: string, params: unknown): Promise<void> | undefined
  /** Lean's answer when it started, or `undefined` while it isn't running. */
  readonly initializeResult: unknown
  /** What's still being checked in each file, as in its last progress report. */
  readonly progress: Map<ExtUri, LeanFileProgress[]>
  /** All of Lean's messages about each file (a URI as a string), silent ones too, as they are now. */
  readonly diagnosticCollection?: { diags?: unknown }
  getDiagnostics(): vscode.DiagnosticCollection | undefined
  /** Notifications sent to Lean: `textDocument/didChange` and `textDocument/didClose` (their params). */
  didChange: vscode.Event<unknown>
  didClose: vscode.Event<unknown>
  /** Lean's `textDocument/publishDiagnostics` notifications (their params). */
  diagnostics: vscode.Event<unknown>
  /** Lean's notifications whose method starts with `$`. */
  customNotification: vscode.Event<{ method: string; params: unknown }>
  restarted: vscode.Event<void>
}

/** The Lean extension's clients, and its events about them. */
export interface LeanClients {
  getClients(): LeanClient[]
  clientAdded: vscode.Event<LeanClient>
  /** A client stopped: whether it was for the active Lean text editor, and why if it failed. */
  clientStopped: vscode.Event<[LeanClient, boolean, { message: string; reason: string } | undefined]>
  /** The file (a URI as a string) and what's still being checked in it. */
  progressChanged: vscode.Event<[string, LeanFileProgress[]]>
  /** All of Lean's messages about a file, each time they change, as they are after the change. */
  diagnosticsChanged: vscode.Event<LeanDiagnosticsParams>
}

/** The Lean extension's exports, as far as we use them. */
interface LeanExports {
  /**
   * Waits until the Lean extension has started its Lean features, which it only does once a Lean file
   * is visible in a text editor. So it may never finish.
   */
  allFeatures(): Promise<{ clientProvider: LeanClients }>
}

/** The Lean extension, if it's installed. */
export const leanExtension = () => vscode.extensions.getExtension<LeanExports>('leanprover.lean4')

let clients: Promise<LeanClients | undefined> | undefined
let started: LeanClients | undefined
let check: LeanCheck | undefined
const waiting = new Set<(clients: LeanClients) => void>()

/**
 * The Lean extension's clients, once it has started its Lean features (see `allFeatures`).
 * `undefined` if the Lean extension isn't installed or has changed, which is said in `log`. That isn't kept, so
 * asking again tries again.
 */
export function leanClients(log: vscode.OutputChannel): Promise<LeanClients | undefined> {
  clients ??= startClients(log).then((provider) => {
    if (!provider) clients = undefined
    return provider
  })
  return clients
}

/** What was last logged about there being no clients, so that trying again doesn't repeat it. */
let lastFailure: string | undefined

async function startClients(log: vscode.OutputChannel): Promise<LeanClients | undefined> {
  const failed = (message: string) => {
    if (message !== lastFailure) log.appendLine(message)
    lastFailure = message
    return undefined
  }
  const extension = leanExtension()
  if (!extension) return failed("The Lean extension isn't installed, so Lean's feedback can't be shown.")
  const checking = (check ??= startCheck(extension, log))
  try {
    const provider = (await (await extension.activate()).allFeatures()).clientProvider
    const missing = missingFromProvider(provider)
    checking.add('provider', missing)
    if (missing.length > 0) return failed("Lean's feedback can't be shown, as the Lean extension has changed.")
    checkClients(provider, checking)
    started = provider
    for (const listener of waiting) {
      try {
        listener(provider)
      } catch (e) {
        log.appendLine(`Couldn't use the Lean extension's clients: ${(e as Error)?.message ?? e}`)
      }
    }
    waiting.clear()
    return provider
  } catch (e) {
    return failed(`Lean's feedback can't be shown, as the Lean extension didn't start or has changed: ${(e as Error)?.message ?? e}`)
  }
}

/** Calls `listener` with the clients once there are any: at once if there are already. Another call to `leanClients` may be what finds them. */
export function whenLeanStarts(listener: (clients: LeanClients) => void): vscode.Disposable {
  if (started) listener(started)
  else waiting.add(listener)
  return { dispose: () => void waiting.delete(listener) }
}

// --- Checking that what we use of the Lean extension is there (see `leanCheck.ts`) ---

/** Told what's missing from the Lean extension, and its version. */
let tellMissing: ((version: string, missing: string[]) => void) | undefined
export const onLeanChanged = (tell: (version: string, missing: string[]) => void) => void (tellMissing = tell)

/** What the check has found so far, or `undefined` if the Lean extension isn't installed. */
export const leanCheckResult = () => check?.result

function startCheck(extension: vscode.Extension<LeanExports>, log: vscode.OutputChannel): LeanCheck {
  const version = String(extension.packageJSON?.version)
  log.appendLine(`The Lean extension is v${version}.`)
  const checking = new LeanCheck(version, (line) => log.appendLine(line), (missing) => tellMissing?.(version, missing))
  const read = (path: string) => readFile(vscode.Uri.joinPath(extension.extensionUri, ...path.split('/')).fsPath, 'utf8').catch(() => undefined)
  missingFromFiles({ packageJSON: extension.packageJSON, read }).then(
    (missing) => checking.add('files', missing),
    (e) => log.appendLine(`Couldn't check the Lean extension's files: ${(e as Error)?.message ?? e}`),
  )
  return checking
}

/** Checks the first client there is, and where it keeps Lean's messages, once it has some. */
function checkClients(provider: LeanClients, checking: LeanCheck) {
  const checkClient = (client: LeanClient) => checking.add('client', missingFromClient(client))
  const checkMessages = () => checking.add('messages', provider.getClients().some(keepsMessages) ? [] : ["a client's diagnosticCollection.diags"])
  const [first] = provider.getClients()
  if (first) checkClient(first)
  else {
    const adding = provider.clientAdded((client) => {
      adding.dispose()
      checkClient(client)
    })
  }
  if (provider.getClients().some(keepsMessages)) return checkMessages()
  const listening = provider.diagnosticsChanged(() => {
    listening.dispose()
    checkMessages()
  })
}

/** The Lean extension's clients if it has started its Lean features, without waiting. */
export const startedLeanClients = (): LeanClients | undefined => started

/** The client for `uri`'s project: the one with the innermost folder holding it, as the Lean extension does. */
export function clientFor(provider: LeanClients, uri: vscode.Uri): LeanClient | undefined {
  let found: LeanClient | undefined
  let foundLength = -1
  for (const client of provider.getClients()) {
    const folder = client.getClientFolder()
    if (uri.scheme === 'untitled' && folder.scheme === 'untitled' && foundLength < 0) {
      found = client
      foundLength = 0
    }
    if (uri.scheme !== 'file' || folder.scheme !== 'file' || folder.fsPath === undefined) continue
    if (isInFolder(uri.fsPath, folder.fsPath) && folder.fsPath.length > foundLength) {
      found = client
      foundLength = folder.fsPath.length
    }
  }
  return found
}

function isInFolder(file: string, folder: string): boolean {
  // Windows paths aren't case-sensitive, and the drive letter's case varies.
  const norm = (path: string) => (process.platform === 'win32' ? path.toLowerCase() : path).replace(/[\\/]+$/, '')
  const f = norm(file)
  const d = norm(folder)
  return f.startsWith(d) && (f.length === d.length || f[d.length] === '/' || f[d.length] === '\\')
}

/**
 * Calls `listener` with each of Lean's progress reports, once the Lean extension has started, and
 * at once with the last report for each file it's already had (we may start after Lean, as we only
 * start when our editor first opens). Says in `log` if that can't be done, as when the Lean extension
 * isn't installed or has changed.
 */
export async function watchLeanProgress(
  log: vscode.OutputChannel,
  listener: (file: vscode.Uri, progress: LeanFileProgress[]) => void,
): Promise<vscode.Disposable | undefined> {
  const provider = await leanClients(log)
  if (!provider) return undefined
  const watching = provider.progressChanged(([uri, progress]) => listener(vscode.Uri.parse(uri), progress))
  // In the same turn as subscribing, so no report falls between the two.
  for (const client of provider.getClients()) {
    if (!(client.progress instanceof Map)) continue
    for (const [file, progress] of client.progress) listener(file.asUri(), progress)
  }
  return watching
}

/**
 * Calls `listener` with all of Lean's messages about a file each time they change, silent ones too,
 * once the Lean extension has started, and at once with those of each file it already has messages
 * for (we may start after Lean, as we only start when our editor first opens). VS Code's diagnostics
 * leave out silent ones, such as "Goals accomplished!", and Lean's tags. The messages are the same
 * objects the Lean extension keeps, so they must not be changed.
 */
export async function watchLeanDiagnostics(
  log: vscode.OutputChannel,
  listener: (file: vscode.Uri, diagnostics: readonly LeanDiagnostic[]) => void,
): Promise<vscode.Disposable | undefined> {
  const provider = await leanClients(log)
  if (!provider) return undefined
  const watching = provider.diagnosticsChanged(({ uri, diagnostics }) => listener(vscode.Uri.parse(uri), diagnostics))
  // In the same turn as subscribing, so no change falls between the two. The Lean extension's own
  // gutter doesn't need this, as it listens from the start.
  for (const client of provider.getClients()) {
    // A client that's still starting has none yet.
    if (!keepsMessages(client)) continue
    const stored = client.diagnosticCollection!.diags as Map<unknown, unknown>
    for (const { uri, diagnostics } of stored.values() as Iterable<LeanDiagnosticsParams>) listener(vscode.Uri.parse(uri), diagnostics)
  }
  return watching
}

/**
 * Has Lean forget `document` and check it again from the start, with its imports as they are now, by closing and opening
 * it in Lean's server. That's all the Lean extension's own Restart File does, which only works from a text editor.
 */
export async function restartFile(document: vscode.TextDocument): Promise<void> {
  const client = started && clientFor(started, document.uri)
  if (!client?.isRunning()) {
    void vscode.window.showErrorMessage("Lean isn't running for this file, so it can't be restarted.")
    return
  }
  const uri = document.uri.toString()
  // As in the Lean extension: restarting is how a file has the imports it needs built.
  const buildsAlways = vscode.workspace.getConfiguration('lean4').get<boolean>('automaticallyBuildDependencies') ?? false
  await client.sendNotification('textDocument/didClose', { textDocument: { uri } })
  await client.sendNotification('textDocument/didOpen', {
    textDocument: { uri, languageId: document.languageId, version: document.version, text: document.getText() },
    dependencyBuildMode: buildsAlways ? 'always' : 'once',
  })
}

/** The folder of the Lean extension's gutter icons, if it's there. */
export function leanIconsFolder(): vscode.Uri | undefined {
  const extension = leanExtension()
  return extension && vscode.Uri.joinPath(extension.extensionUri, ...ICONS_FOLDER.split('/'))
}
