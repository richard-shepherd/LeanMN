/**
 * Stands in for VS Code's API and the Lean extension, for unit tests of the extension's own files that use them. Use it with
 * `vi.mock('vscode', async () => (await import('./fakeVscode.ts')).vscode)`.
 */

export class Emitter<T> {
  private readonly listeners = new Set<(value: T) => void>()
  readonly event = (listener: (value: T) => void) => {
    this.listeners.add(listener)
    return { dispose: () => void this.listeners.delete(listener) }
  }
  fire(value: T) {
    for (const listener of [...this.listeners]) listener(value)
  }
}

const uri = (path: string) => ({ scheme: 'file', path, fsPath: path, toString: () => `file://${path}` })

/** What the tests set and look at. `reset` before each test. */
const state = {
  /** The Lean extension, if it's installed. */
  lean: undefined as unknown,
  extensionsChanged: new Emitter<void>(),
  /** The infoview's panel: messages to its page, and from it. */
  toPage: [] as any[],
  fromPage: new Emitter<any>(),
  onToPage: undefined as ((message: any) => void) | undefined,
  settings: {} as Record<string, unknown>,
  /** The error messages shown to the user. */
  errorsShown: [] as string[],
  reset() {
    this.lean = undefined
    this.extensionsChanged = new Emitter()
    this.toPage = []
    this.fromPage = new Emitter()
    this.onToPage = undefined
    this.settings = {}
    this.errorsShown = []
  },
}

/** The same one after `vi.resetModules()`, which loads this file again. */
const shared = globalThis as { fakeVscode?: typeof state }
export const fake = (shared.fakeVscode ??= state)

const none = () => ({ dispose() {} })

export const vscode = {
  EventEmitter: Emitter,
  ViewColumn: { Beside: -2 },
  ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
  ConfigurationTarget: { Global: 1, Workspace: 2 },
  Uri: { parse: (text: string) => uri(text.replace(/^file:\/\//, '')), joinPath: (base: { path: string }, ...parts: string[]) => uri([base.path, ...parts].join('/')) },
  extensions: {
    getExtension: () => fake.lean,
    onDidChange: (listener: () => void) => fake.extensionsChanged.event(listener),
  },
  workspace: {
    getConfiguration: (section?: string) => ({
      get: (key: string, otherwise?: unknown) => fake.settings[section ? `${section}.${key}` : key] ?? otherwise,
      inspect: (key: string) => ({ defaultValue: fake.settings[section ? `${section}.${key}` : key] }),
    }),
    onDidChangeConfiguration: none,
  },
  window: {
    activeColorTheme: { kind: 1 },
    onDidChangeActiveColorTheme: none,
    showErrorMessage: async (message: string) => void fake.errorsShown.push(message),
    createWebviewPanel: () => ({
      webview: {
        html: '',
        asWebviewUri: (u: unknown) => u,
        postMessage: (message: any) => {
          fake.toPage.push(message)
          fake.onToPage?.(message)
        },
        onDidReceiveMessage: (listener: (message: any) => void) => fake.fromPage.event(listener),
      },
      onDidDispose: none,
      dispose() {},
    }),
  },
}

/** One of the Lean extension's clients, with everything we use, running for the files in `/project`. */
export function fakeClient() {
  return {
    getClientFolder: () => ({ ...uri('/project'), asUri: () => uri('/project') }),
    isRunning: () => true,
    sendRequest: async () => null,
    sendNotification: async () => {},
    getDiagnostics: () => undefined,
    initializeResult: {},
    progress: new Map(),
    diagnosticCollection: { diags: new Map() },
    didChange: new Emitter().event,
    didClose: new Emitter().event,
    diagnostics: new Emitter().event,
    customNotification: new Emitter().event,
    restarted: new Emitter().event,
  }
}

/** The Lean extension's client provider, with everything we use. */
export function fakeProvider(clients: unknown[]) {
  return {
    getClients: () => clients,
    clientAdded: new Emitter().event,
    clientStopped: new Emitter().event,
    progressChanged: new Emitter().event,
    diagnosticsChanged: new Emitter().event,
  }
}

/** The Lean extension, with `activate` giving its exports. */
export const fakeLean = (activate: () => Promise<unknown>) => ({ extensionUri: uri('/lean'), packageJSON: { version: '9.9.9' }, activate })
