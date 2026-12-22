/**
 * The infoview: Lean's goals and messages for the cursor in our editor, in a panel of its own. The page
 * is the Lean extension's own infoview (see `vscode/infoview/main.ts`), and this is its host, doing what
 * the Lean extension's `InfoProvider` does for text editors, through the same Lean clients.
 */
import * as vscode from 'vscode'
import type { InfoviewApi, TextInsertKind } from '@leanprover/infoview-api'
import type { HostApi } from '../infoview/main.ts'
import { clientFor, leanExtension, restartFile, whenLeanStarts, type LeanClient, type LeanClients } from './lean.ts'
import { INFOVIEW_FOLDER, INFOVIEW_SCRIPTS, INFOVIEW_SETTINGS, type LeanInfoviewConfig } from './leanCheck.ts'
import type { Look } from '../../src/ui/look.ts'
import { changesLook, sharedLook } from './look.ts'
import { Rpc } from './rpc.ts'

export const INFOVIEW_VIEW_TYPE = 'leanMN.infoview'

/** A position as Lean has it (LSP's). */
interface LspPosition {
  line: number
  character: number
}
export interface LspRange {
  start: LspPosition
  end: LspPosition
}

/** One of our editors, as the infoview sees it. */
export interface InfoviewEditor {
  readonly document: vscode.TextDocument
  readonly panel: vscode.WebviewPanel
  /** The cursor or selection in the document. */
  readonly selection: LspRange
  /**
   * Moves the cursor in the editor, and gives it the focus. `isCentred` puts it in the middle of the window
   * if it isn't in view, as for a definition.
   */
  select(range: LspRange, isCentred?: boolean): void
}

/** The infoview's page, as our tests use it. */
export interface InfoviewTestApi {
  /** The infoview's text, or `undefined` if it isn't open or hasn't loaded. */
  text(): Promise<string | undefined>
  /** The note above the infoview, such as "Lean isn't running". */
  note(): string | undefined
}

/** The infoview's methods, and ours added to its page. */
type PageApi = InfoviewApi & {
  isShowing(): Promise<string>
  setNote(note: { text: string; button?: string } | undefined): Promise<void>
  /** Draws the goals in MN, or shows them as Lean has them. */
  showMathNotation(isOn: boolean): Promise<void>
  /** How the math looks. */
  applyLook(look: Look): Promise<void>
}

type Disposables = vscode.Disposable[]

/** An RPC session with Lean, kept alive while the infoview uses it (as Lean closes idle ones). */
class RpcSession {
  private readonly keepAlive: ReturnType<typeof setInterval>
  readonly client: LeanClient
  constructor(client: LeanClient, sessionId: string, uri: string) {
    this.client = client
    this.keepAlive = setInterval(async () => {
      try {
        await client.sendNotification('$/lean/rpc/keepAlive', { uri, sessionId })
      } catch {
        clearInterval(this.keepAlive)
      }
    }, 10_000)
  }
  dispose() {
    clearInterval(this.keepAlive)
  }
}

/** The setting for whether goals are drawn in MN. */
const MATH_NOTATION = 'leanMN.infoview.mathNotation'
const isMathNotation = () => vscode.workspace.getConfiguration().get<boolean>(MATH_NOTATION) ?? true

/** Keeps the choice in the settings where it's set: the workspace's if it sets it, otherwise the user's. */
async function setMathNotation(isOn: boolean) {
  const settings = vscode.workspace.getConfiguration()
  const isInWorkspace = settings.inspect(MATH_NOTATION)?.workspaceValue !== undefined
  await settings.update(MATH_NOTATION, isOn, isInWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global)
}

export const toggleMathNotation = () => setMathNotation(!isMathNotation())

const STATE_PREFIX = 'leanMN.infoview.persistentState.'

const NO_LEAN_EXTENSION = "The infoview needs VS Code's Lean 4 extension, which isn't installed."

export class Infoview implements vscode.Disposable {
  private panel:
    | { webview: vscode.WebviewPanel; rpc: Rpc; api: PageApi; subscriptions: Disposables; /** Until its page is first told where the cursor is. */ isNew: boolean }
    | undefined
  /** Counts updates of the page, so that one can tell it isn't the latest. */
  private updates = 0
  /** The editor the infoview follows: the last of ours to be active. */
  private editor: InfoviewEditor | undefined
  private clients: LeanClients | undefined
  private readonly subscriptions: Disposables = []
  private readonly serverSubscriptions = new Map<string, [count: number, Disposables]>()
  private readonly clientSubscriptions = new Map<string, [count: number, Disposables]>()
  private readonly requests = new Map<number, { result: Promise<unknown>; cancel: vscode.CancellationTokenSource }>()
  private nextRequest = 0
  private rpcSessions = new Map<string, RpcSession>()
  private readonly infoviewState = new Map<string, unknown>()
  /** Clients that stopped with an error, by folder, until they start again. */
  private readonly failed = new Map<string, { message: string; reason: string } | undefined>()
  private currentNote: { text: string; button?: string } | undefined
  /** Called when the user asks to start Lean for the file the infoview follows. */
  onStartLean: ((editor: InfoviewEditor) => void) | undefined

  private readonly context: vscode.ExtensionContext
  private readonly log: vscode.OutputChannel
  /** Errors in the page, for the tests. */
  private readonly errors: string[]

  constructor(context: vscode.ExtensionContext, log: vscode.OutputChannel, errors: string[]) {
    this.context = context
    this.log = log
    this.errors = errors
    const sendConfig = () => void this.panel?.api.changedInfoviewConfig(infoviewConfig())
    this.subscriptions.push(
      whenLeanStarts((clients) => this.connect(clients)),
      vscode.window.onDidChangeActiveColorTheme(sendConfig),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(MATH_NOTATION)) void this.panel?.api.showMathNotation(isMathNotation())
        if (changesLook(event)) void this.panel?.api.applyLook(sharedLook())
        if (event.affectsConfiguration('lean4.infoview')) sendConfig()
      }),
    )
  }

  /** Lean's features have started. */
  private connect(clients: LeanClients) {
    this.clients = clients
    for (const client of clients.getClients()) this.watchClient(client)
    this.subscriptions.push(
      clients.clientAdded((client) => this.watchClient(client)),
      clients.clientStopped(([client, , reason]) => void this.clientStopped(client, reason)),
    )
    void this.update()
  }

  get isOpen() {
    return this.panel !== undefined
  }

  /** The editor the infoview follows. */
  get followed() {
    return this.editor
  }

  // --- Following our editors ---

  /** `editor` has become the active one. */
  activated(editor: InfoviewEditor) {
    const isNewFile = this.editor?.document !== editor.document
    this.editor = editor
    if (isNewFile) void this.update()
    else void this.sendCursor()
  }

  cursorMoved(editor: InfoviewEditor) {
    if (editor === this.editor) void this.sendCursor()
  }

  closed(editor: InfoviewEditor) {
    if (editor === this.editor) this.editor = undefined
  }

  /** Lean may have started for the followed file. */
  leanMayHaveStarted() {
    void this.update()
  }

  // --- The panel ---

  async toggle(viewColumn?: vscode.ViewColumn) {
    if (this.panel) this.panel.webview.dispose()
    else await this.open(viewColumn)
  }

  /** Opens the infoview, beside the active editor unless `viewColumn` is given, without taking the focus. */
  async open(viewColumn: vscode.ViewColumn = vscode.ViewColumn.Beside) {
    if (this.panel) return this.panel.webview.reveal(undefined, true)
    const extension = leanExtension()
    const roots = extension ? [vscode.Uri.joinPath(extension.extensionUri, 'dist'), this.distUri] : [this.distUri]
    const webview = vscode.window.createWebviewPanel(
      INFOVIEW_VIEW_TYPE,
      'LeanMN Infoview',
      { viewColumn, preserveFocus: true },
      { enableScripts: true, enableFindWidget: true, retainContextWhenHidden: true, localResourceRoots: roots },
    )
    const rpc = new Rpc((message) => void webview.webview.postMessage(message))
    rpc.register(this.hostApi())
    const subscriptions: Disposables = [webview.webview.onDidReceiveMessage((message) => rpc.received(message))]
    this.panel = { webview, rpc, api: rpc.api<PageApi>(), subscriptions, isNew: true }
    webview.onDidDispose(() => this.panelClosed())
    webview.webview.html = this.html(webview.webview, extension?.extensionUri)
    this.currentNote = undefined
    await this.update()
  }

  private panelClosed() {
    const panel = this.panel
    if (!panel) return
    this.panel = undefined
    panel.rpc.dispose()
    for (const subscription of panel.subscriptions) subscription.dispose()
    for (const [, [, subscriptions]] of [...this.serverSubscriptions, ...this.clientSubscriptions]) {
      for (const subscription of subscriptions) subscription.dispose()
    }
    this.serverSubscriptions.clear()
    this.clientSubscriptions.clear()
    this.clearRpcSessions()
    for (const { cancel } of this.requests.values()) cancel.cancel()
    this.requests.clear()
    this.infoviewState.clear()
  }

  private get distUri() {
    return vscode.Uri.joinPath(this.context.extensionUri, 'dist')
  }

  private html(webview: vscode.Webview, leanExtensionUri: vscode.Uri | undefined): string {
    const ours = (path: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.distUri, path)).toString()
    if (!leanExtensionUri) {
      return `<!DOCTYPE html><html><head><link rel="stylesheet" href="${ours('infoview/infoview.css')}"></head>
<body><div id="note"><p>${NO_LEAN_EXTENSION}</p></div></body></html>`
    }
    const infoviewFolder = vscode.Uri.joinPath(leanExtensionUri, ...INFOVIEW_FOLDER.split('/'))
    const lean = (file: string) => webview.asWebviewUri(vscode.Uri.joinPath(infoviewFolder, file)).toString()
    const scripts = Object.entries(INFOVIEW_SCRIPTS).map(([name, file]) => `data-${name}="${lean(file)}"`).join('\n  ')
    // No security policy, as in the Lean extension's infoview: widgets from Lean (such as ProofWidgets)
    // bring their own code, which the infoview's module loader runs from `blob:` URLs.
    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>LeanMN Infoview</title>
<style>${infoviewStyle()}</style>
<link rel="stylesheet" href="${lean('index.css')}">
<link rel="stylesheet" href="${ours('infoview/infoview.css')}">
</head>
<body data-notation="${isMathNotation() ? 'mn' : 'lean'}" data-look="${attribute(JSON.stringify(sharedLook()))}">
<div id="notation" role="group" aria-label="Notation for goals">
<button value="mn" title="Goals in mathematical notation">MN</button><button value="lean" title="Goals as Lean shows them">Lean</button>
</div>
<div id="note" hidden><p id="note-text"></p><button id="note-button" hidden></button></div>
<div id="react_root"></div>
<script type="module" src="${ours('infoview/infoview.js')}"
  ${scripts}></script>
</body>
</html>`
  }

  // --- Telling the infoview what's happening ---

  /**
   * Brings the infoview up to date with the followed file: whether Lean is running for it, and if so,
   * Lean's state and the cursor. It takes several messages, so it stops if a newer update begins, and takes the cursor
   * just before sending it: the infoview could otherwise be left showing an older goal.
   */
  private async update() {
    const update = ++this.updates
    try {
      await this.sendUpdate(() => update === this.updates)
    } catch (e) {
      this.log.appendLine(`The infoview couldn't be brought up to date: ${(e as Error)?.message ?? e}`)
    }
  }

  private async sendUpdate(isLatest: () => boolean) {
    const panel = this.panel
    const editor = this.editor
    if (!panel) return
    // The page then says so by itself, as it can't load the infoview.
    if (!leanExtension()) return void (this.currentNote = { text: NO_LEAN_EXTENSION })
    if (!editor) {
      if (panel.isNew) await this.setNote({ text: 'Click in a file opened with LeanMN to see its goals here.' })
      return
    }
    const initialize = async () => {
      panel.isNew = false
      await panel.api.initialize(this.location(editor))
    }
    const client = this.clientForEditor()
    if (!client || !client.isRunning() || !client.initializeResult) {
      await this.setNote({ text: `Lean isn't running for ${baseName(editor.document.uri)}.`, button: 'Start Lean' })
      if (panel.isNew && isLatest()) await initialize()
      return
    }
    const steps = [
      () => this.setNote(undefined),
      initialize,
      () => panel.api.changedInfoviewConfig(infoviewConfig()),
      () => panel.api.serverStopped(this.failureOf(client)),
    ]
    if (!this.failureOf(client)) {
      steps.push(
        () => panel.api.serverRestarted(client.initializeResult as never),
        () => this.sendDiagnostics(client, isLatest),
        () => this.sendProgress(client, isLatest),
        () => panel.api.changedCursorLocation(this.location(editor)),
      )
    }
    for (const step of steps) {
      if (!isLatest()) return
      await step()
    }
  }

  /** Why Lean stopped, if `client` stopped with an error. */
  private failureOf(client: LeanClient) {
    return this.failed.get(client.getClientFolder().toString())
  }

  private async setNote(note: { text: string; button?: string } | undefined) {
    this.currentNote = note
    await this.panel?.api.setNote(note)
  }

  private async sendCursor() {
    if (!this.panel || !this.editor) return
    const client = this.clientForEditor()
    if (!client?.initializeResult || this.failureOf(client)) return
    await this.panel.api.changedCursorLocation(this.location(this.editor))
  }

  private location(editor: InfoviewEditor) {
    return { uri: editor.document.uri.toString(), range: editor.selection }
  }

  private clientForEditor(): LeanClient | undefined {
    return this.clients && this.editor ? clientFor(this.clients, this.editor.document.uri) : undefined
  }

  private async sendDiagnostics(client: LeanClient, isLatest: () => boolean) {
    const collection = client.getDiagnostics()
    if (!collection || !this.panel) return
    const all: [vscode.Uri, readonly vscode.Diagnostic[]][] = []
    collection.forEach((uri, diagnostics) => void all.push([uri, diagnostics]))
    for (const [uri, diagnostics] of all) {
      if (!isLatest()) return
      await this.panel.api.gotServerNotification('textDocument/publishDiagnostics', {
        uri: uri.toString(),
        diagnostics: diagnostics.map(lspDiagnostic),
      })
    }
  }

  private async sendProgress(client: LeanClient, isLatest: () => boolean) {
    for (const [file, processing] of client.progress) {
      if (!isLatest()) return
      await this.panel?.api.gotServerNotification('$/lean/fileProgress', {
        textDocument: { uri: file.asUri().toString(), version: 0 },
        processing,
      })
    }
  }

  private watchClient(client: LeanClient) {
    // Said in the log by `leanCheck.ts`. The infoview still works until Lean restarts.
    if (typeof client.restarted !== 'function') return void this.update()
    this.subscriptions.push(
      client.restarted(async () => {
        this.clearRpcSessions(client)
        // The infoview's subscriptions carry on with the new server.
        for (const [method, [, subscriptions]] of this.clientSubscriptions) {
          const subscription = this.subscribeClient(client, method)
          if (subscription) subscriptions.push(subscription)
        }
        for (const [method, [, subscriptions]] of this.serverSubscriptions) {
          const subscription = this.subscribeServer(client, method)
          if (subscription) subscriptions.push(subscription)
        }
        this.failed.delete(client.getClientFolder().toString())
        await this.panel?.api.serverStopped(undefined)
        await this.update()
      }),
    )
    void this.update()
  }

  private async clientStopped(client: LeanClient, reason: { message: string; reason: string } | undefined) {
    this.failed.set(client.getClientFolder().toString(), reason)
    if (client === this.clientForEditor()) await this.panel?.api.serverStopped(reason)
  }

  private clearRpcSessions(client?: LeanClient) {
    for (const [id, session] of this.rpcSessions) {
      if (client && session.client !== client) continue
      session.dispose()
      this.rpcSessions.delete(id)
    }
  }

  // --- The infoview's requests ---

  private requireClient(uri: string): LeanClient {
    const client = this.clients && clientFor(this.clients, vscode.Uri.parse(uri))
    if (!client) throw new Error('No active Lean client.')
    return client
  }

  private subscribeServer(client: LeanClient, method: string): vscode.Disposable | undefined {
    const send = (params: unknown) => void this.panel?.api.gotServerNotification(method, params)
    if (method === 'textDocument/publishDiagnostics') return client.diagnostics(send)
    if (method.startsWith('$')) return client.customNotification((n) => n.method === method && send(n.params))
    throw new Error(`Subscription to '${method}' server notifications isn't implemented`)
  }

  private subscribeClient(client: LeanClient, method: string): vscode.Disposable | undefined {
    const send = (params: unknown) => void this.panel?.api.sentClientNotification(method, params)
    if (method === 'textDocument/didChange') return client.didChange(send)
    if (method === 'textDocument/didClose') return client.didClose(send)
    throw new Error(`Subscription to '${method}' client notifications isn't implemented`)
  }

  /** Counts subscriptions to each method, subscribing with every client the first time. */
  private subscribe(
    table: Map<string, [number, Disposables]>,
    method: string,
    subscribe: (client: LeanClient, method: string) => vscode.Disposable | undefined,
  ) {
    const existing = table.get(method)
    if (existing) return void (existing[0] += 1)
    const subscriptions: Disposables = []
    for (const client of this.clients?.getClients() ?? []) {
      const subscription = subscribe(client, method)
      if (subscription) subscriptions.push(subscription)
    }
    table.set(method, [1, subscriptions])
  }

  private unsubscribe(table: Map<string, [number, Disposables]>, method: string) {
    const existing = table.get(method)
    if (!existing) return
    if (existing[0] > 1) return void (existing[0] -= 1)
    for (const subscription of existing[1]) subscription.dispose()
    table.delete(method)
  }

  private hostApi(): HostApi & { startLean(): Promise<void> } {
    return {
      saveConfig: async (config) => {
        const settings = vscode.workspace.getConfiguration('lean4.infoview')
        for (const [key, value] of Object.entries(config)) {
          // Not `codeTheme`, which isn't a setting.
          if (!(key in INFOVIEW_SETTINGS)) continue
          await settings.update(key, value, vscode.ConfigurationTarget.Global)
        }
      },
      startClientRequest: async (uri, method, params) => {
        const client = this.requireClient(uri)
        const cancel = new vscode.CancellationTokenSource()
        const id = this.nextRequest++
        this.requests.set(id, { result: client.sendRequest(method, params, cancel.token), cancel })
        return id
      },
      awaitClientRequest: async (id) => {
        const request = this.requests.get(id)
        if (!request) throw new Error(`Internal error: no client request ${id}`)
        try {
          return await request.result
        } finally {
          this.requests.delete(id)
          request.cancel.dispose()
        }
      },
      cancelClientRequest: async (id) => this.requests.get(id)?.cancel.cancel(),
      sendClientNotification: async (uri, method, params) => {
        const client = this.clients && clientFor(this.clients, vscode.Uri.parse(uri))
        await client?.sendNotification(method, params)
      },
      subscribeServerNotifications: async (method) => this.subscribe(this.serverSubscriptions, method, (c, m) => this.subscribeServer(c, m)),
      unsubscribeServerNotifications: async (method) => this.unsubscribe(this.serverSubscriptions, method),
      subscribeClientNotifications: async (method) => this.subscribe(this.clientSubscriptions, method, (c, m) => this.subscribeClient(c, m)),
      unsubscribeClientNotifications: async (method) => this.unsubscribe(this.clientSubscriptions, method),
      copyToClipboard: async (text) => {
        await vscode.env.clipboard.writeText(text)
        void vscode.window.showInformationMessage(`Copied to clipboard: ${text}`)
      },
      insertText: async (text, kind, position) => this.insertText(text, kind, position),
      applyEdit: async (edit) => {
        await vscode.workspace.applyEdit(workspaceEdit(edit))
      },
      showDocument: async ({ uri, selection }) => this.showDocument(vscode.Uri.parse(uri), selection),
      restartFile: async (uri) => {
        const document = findDocument(uri)
        if (document) await restartFile(document)
      },
      createRpcSession: async (uri) => {
        const client = this.requireClient(uri)
        const { sessionId } = (await client.sendRequest('$/lean/rpc/connect', { uri })) as { sessionId: string }
        const session = new RpcSession(client, sessionId, uri)
        if (!this.panel) {
          session.dispose()
          throw new Error('The infoview closed while connecting to an RPC session.')
        }
        this.rpcSessions.set(sessionId, session)
        return sessionId
      },
      closeRpcSession: async (sessionId) => {
        this.rpcSessions.get(sessionId)?.dispose()
        this.rpcSessions.delete(sessionId)
      },
      readPersistentState: async (container, key) => {
        if (container === 'infoview') return this.infoviewState.has(key) ? { value: this.infoviewState.get(key) } : undefined
        return this.context.workspaceState.get<{ value: unknown }>(STATE_PREFIX + key)
      },
      savePersistentState: async (container, key, value) => {
        if (container === 'infoview') this.infoviewState.set(key, value)
        else await this.context.workspaceState.update(STATE_PREFIX + key, { value })
      },
      deletePersistentState: async (container, key) => {
        if (container === 'infoview') this.infoviewState.delete(key)
        else await this.context.workspaceState.update(STATE_PREFIX + key, undefined)
      },
      pageError: async (message) => {
        this.log.appendLine(`Infoview: ${message}`)
        this.errors.push(`Infoview: ${message}`)
      },
      startLean: async () => {
        if (this.editor) this.onStartLean?.(this.editor)
      },
      setMathNotation,
      toggleInfoview: async () => {
        // Closing it from its own page: the key's job there is to close it.
        this.panel?.webview.dispose()
      },
    }
  }

  /** Puts `text` in the followed file: at `position` (or the cursor), or on a line of its own above it. */
  private async insertText(text: string, kind: TextInsertKind, position?: { textDocument: { uri: string }; position: LspPosition }) {
    const editor = this.editor
    const document = position ? findDocument(position.textDocument.uri) : editor?.document
    if (!document) return
    const at = position?.position ?? (editor?.document === document ? editor.selection.end : undefined)
    if (!at) return
    const edit = new vscode.WorkspaceEdit()
    if (kind === 'above') {
      const line = document.lineAt(at.line)
      const indent = ' '.repeat(line.firstNonWhitespaceCharacterIndex)
      edit.insert(document.uri, line.range.start, `${indent}${text.replace(/\n/g, `\n${indent}`)}\n`)
    } else edit.insert(document.uri, new vscode.Position(at.line, at.character), text)
    await vscode.workspace.applyEdit(edit)
    if (editor?.document === document) editor.panel.reveal(undefined, false)
  }

  /** Shows `range` of `uri`: in our editor if it's the followed file, otherwise in a text editor. */
  private async showDocument(uri: vscode.Uri, range: LspRange | undefined) {
    const editor = this.editor
    if (editor && editor.document.uri.toString() === uri.toString()) {
      editor.panel.reveal(undefined, false)
      if (range) editor.select(range)
      return
    }
    const selection = range && new vscode.Range(range.start.line, range.start.character, range.end.line, range.end.character)
    await vscode.window.showTextDocument(uri, { selection, viewColumn: editor?.panel.viewColumn })
  }

  /** For the tests. */
  testApi(): InfoviewTestApi {
    return {
      text: async () => this.panel && Promise.race([this.panel.api.isShowing(), delay(5000).then(() => undefined)]),
      note: () => this.currentNote?.text,
    }
  }

  dispose() {
    this.panel?.webview.dispose()
    for (const subscription of this.subscriptions) subscription.dispose()
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const baseName = (uri: vscode.Uri) => uri.path.split('/').at(-1) ?? ''

const findDocument = (uri: string) => vscode.workspace.textDocuments.find((d) => d.uri.toString() === vscode.Uri.parse(uri).toString())

/** The infoview's settings, which are the Lean extension's (`lean4.infoview.*`), so both infoviews share them. */
function infoviewConfig(): LeanInfoviewConfig {
  const settings = vscode.workspace.getConfiguration('lean4.infoview')
  const config = Object.entries(INFOVIEW_SETTINGS).map(([key, normally]) => [key, settings.get(key) ?? normally])
  return { ...Object.fromEntries(config), codeTheme: codeTheme() }
}

/** The infoview's own colours for VS Code's kind of theme. The Lean extension's infoview uses the theme's colours, where it can. */
function codeTheme(): string {
  const { Dark, HighContrast, HighContrastLight } = vscode.ColorThemeKind
  const kind = vscode.window.activeColorTheme.kind
  return kind === Dark ? 'dark' : kind === HighContrast ? 'high-contrast' : kind === HighContrastLight ? 'high-contrast-light' : 'light'
}

/** The style the Lean extension gives its infoview: the editor's line height, and the user's `lean4.infoview.style`. */
const attribute = (text: string) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')

function infoviewStyle(): string {
  const editor = vscode.workspace.getConfiguration('editor')
  const fontSize = editor.get<number>('fontSize') ?? 14
  let lineHeight = editor.get<number>('lineHeight') ?? 0
  // As in VS Code: 0 means a ratio of the font size, and small numbers are a multiple of it.
  if (lineHeight === 0) lineHeight = Math.round((process.platform === 'darwin' ? 1.5 : 1.35) * fontSize)
  else if (lineHeight < 8) lineHeight = Math.round(lineHeight * fontSize)
  const style = vscode.workspace.getConfiguration('lean4.infoview').get<string>('style') ?? ''
  return `html { --vscode-editor-line-height: ${lineHeight}px; }\n${style}`.replace(/<\//g, '<\\/')
}

/** VS Code's diagnostic as LSP has it, for the infoview's "All Messages". */
function lspDiagnostic(d: vscode.Diagnostic) {
  const position = (p: vscode.Position) => ({ line: p.line, character: p.character })
  return {
    range: { start: position(d.range.start), end: position(d.range.end) },
    severity: d.severity + 1,
    message: d.message,
    source: d.source,
    code: typeof d.code === 'object' ? d.code.value : d.code,
  }
}

/** An LSP `WorkspaceEdit`'s text edits as VS Code's. */
function workspaceEdit(lsp: {
  changes?: Record<string, { range: LspRange; newText: string }[]>
  documentChanges?: ({ textDocument?: { uri: string }; edits?: { range: LspRange; newText: string }[] } | object)[]
}): vscode.WorkspaceEdit {
  const edit = new vscode.WorkspaceEdit()
  const range = ({ start, end }: LspRange) => new vscode.Range(start.line, start.character, end.line, end.character)
  for (const [uri, edits] of Object.entries(lsp.changes ?? {})) {
    for (const e of edits) edit.replace(vscode.Uri.parse(uri), range(e.range), e.newText)
  }
  for (const change of lsp.documentChanges ?? []) {
    if (!('textDocument' in change) || !change.textDocument || !('edits' in change)) continue
    for (const e of change.edits ?? []) edit.replace(vscode.Uri.parse(change.textDocument.uri), range(e.range), e.newText)
  }
  return edit
}
