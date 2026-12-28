/** Our VS Code extension: a custom editor for `.lean` files, showing the page from `src/` in a webview. */
import { existsSync, readFileSync } from 'node:fs'
import * as vscode from 'vscode'
import { normalise } from '../../src/editor/lineEndings.ts'
import type { GutterLook, PageCommand, Severity } from '../../src/editor/host.ts'
import { Definitions, isReadOnly } from './definitions.ts'
import { DocumentEdits } from './documentEdits.ts'
import { Infoview, INFOVIEW_VIEW_TYPE, toggleMathNotation, type InfoviewEditor, type InfoviewTestApi, type LspRange } from './infoview.ts'
import {
  clientFor,
  leanCheckResult,
  leanClients,
  leanExtension,
  leanIconsFolder,
  onLeanChanged,
  restartFile,
  startedLeanClients,
  watchLeanDiagnostics,
  watchLeanProgress,
  whenLeanStarts,
  type LeanDiagnostic,
  type LeanFileProgress,
} from './lean.ts'
import { Suggester, type LeanSuggest } from './suggestions.ts'
import { checkmarkFor, cssColour, marksFrom, type MarkSettings } from './marks.ts'
import type { Ask, FromPage, Requests, ToPage } from './messages.ts'
import { changesLook, editorLook } from './look.ts'
import { lineNumbersLook, toggleLineNumbers } from './lineNumbers.ts'
import { QuickFixer } from './quickFixes.ts'
import { prepareRename, renameAt } from './renames.ts'
import { usesAt } from './uses.ts'
import { cursorText, goToLineTarget, offsetsIn, positionIn, type LinePosition } from './positions.ts'

/**
 * The page's commands that act as VS Code's text editor's, each bound to VS Code's key for it in `package.json`:
 * the line commands (`lineCommands.ts`), and moving around.
 */
const EDITOR_COMMANDS: PageCommand[] = [
  'copyLineUp', 'copyLineDown', 'moveLineUp', 'moveLineDown', 'deleteLine',
  'indentLine', 'outdentLine', 'toggleLineComment', 'toggleBlockComment', 'insertLineBelow',
  'goToDefinition', 'goBack', 'goForward', 'findNext', 'findPrevious',
]

export const VIEW_TYPE = 'leanMN.editor'

/** When this was built: put in by `build.ts`. */
declare const BUILT_AT: string

/** What the extension gives its tests (and nothing else). */
export interface TestApi {
  /** The text the page last reported showing for the file, if any. */
  shown(uri: vscode.Uri): string | undefined
  /** Errors reported by the pages so far. */
  errors: string[]
  /** Passes on a progress report as if it came from Lean, as the tests run without the Lean extension. */
  reportProgress(uri: vscode.Uri, progress: LeanFileProgress[]): void
  /** Passes on Lean's messages, silent ones too, as if they came from Lean, for its gutter icons. */
  reportLeanMessages(uri: vscode.Uri, messages: LeanDiagnostic[]): void
  infoview: InfoviewTestApi
  /** Moves the cursor in our editor for `uri`, as the infoview does. */
  select(uri: vscode.Uri, range: LspRange): void
  /** The cursor in our editor for `uri`, as the page last reported it. */
  selection(uri: vscode.Uri): LspRange | undefined
  /** Forgets what Lean has said and starts listening to it again, as if we'd only just started. */
  listenToLeanAgain(): Promise<void>
  /** What checking the Lean extension for what we use has found so far, or `undefined` if it isn't installed. */
  leanCheck(): ReturnType<typeof leanCheckResult>
  /** Has suggestions come from `suggest`, as if it were Lean, as the tests run without the Lean extension. */
  suggestWith(suggest: LeanSuggest | undefined): void
  /** The cursor's position shown in the status bar, if it's shown. */
  cursorStatus(): string | undefined
}

/** Lean's latest report of one kind for each file (by path), such as its progress, and an event for each new one. */
class LeanReports<T> {
  private readonly latest = new Map<string, readonly T[]>()
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>()
  readonly onDidChange = this.emitter.event

  report(uri: vscode.Uri, report: readonly T[]) {
    this.latest.set(uri.fsPath, report)
    this.emitter.fire(uri)
  }

  of(uri: vscode.Uri): readonly T[] {
    return this.latest.get(uri.fsPath) ?? []
  }

  clear() {
    const paths = [...this.latest.keys()]
    this.latest.clear()
    for (const path of paths) this.emitter.fire(vscode.Uri.file(path))
  }

  dispose() {
    this.emitter.dispose()
  }
}

export function activate(context: vscode.ExtensionContext): TestApi {
  const log = vscode.window.createOutputChannel('LeanMN')
  const shown = new Map<string, string>()
  const errors: string[] = []
  const progress = new LeanReports<LeanFileProgress>()
  const messages = new LeanReports<LeanDiagnostic>()
  onLeanChanged((version, missing) => void tellLeanChanged(version, missing, log, context.globalState))
  const infoview = new Infoview(context, log, errors)
  const starter = new LeanStarter(log, infoview)
  infoview.onStartLean = (editor) => void starter.start(editor.document, true)
  const provider = new LeanMNProvider(context.extensionUri, log, shown, errors, { progress, messages }, infoview, starter, context.workspaceState, context.globalState)
  let listening: vscode.Disposable[] = []
  const listenToLean = async () => {
    for (const watching of listening.splice(0)) watching.dispose()
    const watching = await Promise.all([
      watchLeanProgress(log, (uri, report) => progress.report(uri, report)),
      watchLeanDiagnostics(log, (uri, report) => messages.report(uri, report)),
    ])
    listening = watching.filter((w) => w !== undefined)
  }
  // The Lean extension may only start later, when a Lean project is opened, or be installed later, so this doesn't wait for it.
  void leanClients(log)
  context.subscriptions.push(
    whenLeanStarts(() => void listenToLean()),
    vscode.extensions.onDidChange(() => void leanClients(log)),
    { dispose: () => listening.forEach((watching) => watching.dispose()) },
    log,
    progress,
    messages,
    infoview,
    provider.cursorStatus,
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, provider, {
      // Keeps the page, with its undo history and open math fields, while its tab is in the background.
      webviewOptions: { retainContextWhenHidden: true },
    }),
    vscode.commands.registerCommand('leanMN.reopenWithLeanMN', () => reopenWith(VIEW_TYPE)),
    vscode.commands.registerCommand('leanMN.reopenAsText', () => reopenWith('default')),
    vscode.commands.registerCommand('leanMN.toggleInfoview', () => infoview.toggle()),
    vscode.commands.registerCommand('leanMN.toggleInfoviewNotation', toggleMathNotation),
    vscode.commands.registerCommand('leanMN.goToLine', (input?: string) => provider.goToLine(input)),
    vscode.commands.registerCommand('leanMN.editAsMath', () => provider.runInPage('editAsMath')),
    vscode.commands.registerCommand('leanMN.editAsLean', () => provider.runInPage('editAsLean')),
    vscode.commands.registerCommand('leanMN.find', () => provider.runInPage('find')),
    vscode.commands.registerCommand('leanMN.replace', () => provider.runInPage('replace')),
    vscode.commands.registerCommand('leanMN.suggest', () => provider.runInPage('suggest')),
    vscode.commands.registerCommand('leanMN.rename', () => provider.runInPage('rename')),
    vscode.commands.registerCommand('leanMN.quickFix', () => provider.runInPage('quickFix')),
    vscode.commands.registerCommand('leanMN.restartFile', () => provider.restartFile()),
    vscode.commands.registerCommand('leanMN.about', () => void vscode.window.showInformationMessage(about(context))),
    vscode.commands.registerCommand('leanMN.toggleLineNumbers', () => toggleLineNumbers(context.globalState)),
    ...EDITOR_COMMANDS.map((command) => vscode.commands.registerCommand(`leanMN.${command}`, () => provider.runInPage(command))),
  )
  return {
    shown: (uri) => shown.get(uri.toString()),
    errors,
    reportProgress: (uri, report) => progress.report(uri, report),
    reportLeanMessages: (uri, report) => messages.report(uri, report),
    leanCheck: leanCheckResult,
    infoview: infoview.testApi(),
    select: (uri, range) => provider.editorFor(uri)?.select(range),
    selection: (uri) => provider.editorFor(uri)?.selection,
    suggestWith: (suggest) => void (provider.suggest = suggest),
    cursorStatus: () => provider.cursorStatus.text,
    listenToLeanAgain: () => {
      progress.clear()
      messages.clear()
      return listenToLean()
    },
  }
}

/** Which copy of LeanMN this is, as the installed one and the one being developed can both be in use, in different windows. */
function about(context: vscode.ExtensionContext): string {
  const { version } = context.extension.packageJSON as { version: string }
  const built = new Date(BUILT_AT).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
  const isInstalled = context.extensionMode === vscode.ExtensionMode.Production
  return isInstalled ? `LeanMN ${version}, installed. Built ${built}.` : `LeanMN, the development copy. Built ${built}.`
}

const TOLD_LEAN_CHANGED = 'leanMN.toldLeanChanged'

/** Tells the user that something we use has gone from the Lean extension: once for each version, as they can't do much about it. */
async function tellLeanChanged(version: string, missing: string[], log: vscode.OutputChannel, global: vscode.Memento) {
  const what = `${version}: ${missing.join(', ')}`
  const told = global.get<string[]>(TOLD_LEAN_CHANGED, []).filter((one) => one.startsWith(`${version}: `))
  if (told.includes(what)) return
  await global.update(TOLD_LEAN_CHANGED, [...told, what])
  const message = `The Lean extension has changed in v${version}, so some of Lean's feedback may not work in LeanMN. The log says what's missing.`
  if ((await vscode.window.showWarningMessage(message, 'Show Log')) === 'Show Log') log.show()
}

/**
 * Starts Lean for files in our editor. The Lean extension only starts its Lean features once a Lean
 * file is visible in a *text* editor, and only starts Lean for the files in text editors at that point,
 * or opened later. So when VS Code opens with only our editor, Lean never starts. This briefly shows
 * the file in a text editor, behind the infoview, where it isn't seen, until Lean has started for it.
 */
class LeanStarter {
  /** Files being started, so each is only started once at a time. */
  private readonly starting = new Set<string>()

  private readonly log: vscode.OutputChannel
  private readonly infoview: Infoview

  constructor(log: vscode.OutputChannel, infoview: Infoview) {
    this.log = log
    this.infoview = infoview
  }

  /** Whether Lean is running, or starting, for `uri`. */
  hasLean(uri: vscode.Uri): boolean {
    const clients = startedLeanClients()
    return clients !== undefined && clientFor(clients, uri) !== undefined
  }

  /** Starts Lean for `document` if it isn't running yet. `isAsked` if the user pressed Start Lean. */
  async start(document: vscode.TextDocument, isAsked = false) {
    const key = document.uri.toString()
    if (!leanExtension() || this.hasLean(document.uri) || this.starting.has(key)) return
    // Once the Lean extension has started, it starts Lean for each file opened, so a file without it
    // isn't in a Lean project, or was opened before it started (see the class's comment).
    if (startedLeanClients() && !isAsked) return
    this.starting.add(key)
    try {
      // The infoview is where the text editor goes, so it can hide it.
      if (!this.infoview.isOpen) await this.infoview.open()
      const tab = await this.showAsText(document)
      const isStarted = await this.waitForLean(document.uri, 30_000)
      if (tab) await vscode.window.tabGroups.close(tab, true)
      this.log.appendLine(
        isStarted
          ? `Lean has started for ${document.uri.fsPath}.`
          : `Lean didn't start for ${document.uri.fsPath} within 30 s. Is it in a Lean project?`,
      )
      this.infoview.leanMayHaveStarted()
    } finally {
      this.starting.delete(key)
    }
  }

  /** Shows `document` in a text editor in the infoview's group, without taking the focus. Returns its tab. */
  private async showAsText(document: vscode.TextDocument): Promise<vscode.Tab | undefined> {
    const group = vscode.window.tabGroups.all.find((g) =>
      g.tabs.some((t) => t.input instanceof vscode.TabInputWebview && t.input.viewType.endsWith(INFOVIEW_VIEW_TYPE)),
    )
    const viewColumn = group?.viewColumn ?? vscode.ViewColumn.Beside
    await vscode.window.showTextDocument(document, { viewColumn, preserveFocus: true, preview: true })
    const isOurs = (t: vscode.Tab) => t.input instanceof vscode.TabInputText && t.input.uri.toString() === document.uri.toString()
    const groups = vscode.window.tabGroups.all
    return (groups.find((g) => g.viewColumn === viewColumn) ?? groups.find((g) => g.tabs.some(isOurs)))?.tabs.find(isOurs)
  }

  /** Waits until the Lean extension has a client for `uri`, for up to `ms`. Whether it has. */
  private async waitForLean(uri: vscode.Uri, ms: number): Promise<boolean> {
    const deadline = Date.now() + ms
    const clients = await Promise.race([leanClients(this.log), delay(ms).then(() => undefined)])
    if (!clients) return false
    while (!clientFor(clients, uri)) {
      if (Date.now() > deadline) return false
      await delay(100)
    }
    return true
  }
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Opens the active tab's file with another editor (`default` is VS Code's text editor), in its place. */
async function reopenWith(viewType: string) {
  const tab = vscode.window.tabGroups.activeTabGroup.activeTab
  const input = tab?.input
  if (!(input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom)) return
  // VS Code's own Reopen Editor With, by the editor's id (an internal command). Opening the new editor and closing
  // the old one would throw away the document's unsaved changes, which VS Code reverts when its tab is closed.
  await vscode.commands.executeCommand('reopenActiveEditorWith', viewType)
}

class LeanMNProvider implements vscode.CustomTextEditorProvider {
  private readonly extensionUri: vscode.Uri
  private readonly log: vscode.OutputChannel
  private readonly shown: Map<string, string>
  private readonly errors: string[]
  private readonly progress: LeanReports<LeanFileProgress>
  private readonly messages: LeanReports<LeanDiagnostic>
  private readonly infoview: Infoview
  private readonly starter: LeanStarter
  private readonly definitions = new Definitions(this)
  /** Where suggestions come from instead of Lean, in the tests. */
  suggest: LeanSuggest | undefined
  /** The cursor's position in the status bar, for the active one of our editors. */
  readonly cursorStatus = new CursorStatus()
  /** Each editor's cursor, as the status bar shows it. */
  private readonly cursors = new Map<InfoviewEditor, string>()
  private readonly editors = new Set<InfoviewEditor>()
  /** Sends a message to each editor's page, by its panel. */
  private readonly senders = new Map<vscode.WebviewPanel, (message: ToPage) => void>()
  /** The editors whose pages are ready. */
  private readonly ready = new Set<InfoviewEditor>()
  /** What to select in a file (by URI) once its page is ready, as a definition shown in it. */
  private readonly pendingSelections = new Map<string, LspRange>()
  /** Whether the infoview has been opened by itself, which it only does once, as in the Lean extension. */
  private hasOpenedInfoview = false
  /** Where each file was left (`Place`, by `placeKey`), kept with the workspace, as VS Code keeps its text editors'. */
  private readonly places: vscode.Memento
  /** What's remembered for every workspace: whether suggestions' details are shown (`DETAILS_SHOWN`). */
  private readonly global: vscode.Memento

  constructor(
    extensionUri: vscode.Uri,
    log: vscode.OutputChannel,
    shown: Map<string, string>,
    errors: string[],
    reports: { progress: LeanReports<LeanFileProgress>; messages: LeanReports<LeanDiagnostic> },
    infoview: Infoview,
    starter: LeanStarter,
    places: vscode.Memento,
    global: vscode.Memento,
  ) {
    this.extensionUri = extensionUri
    this.log = log
    this.shown = shown
    this.errors = errors
    this.progress = reports.progress
    this.messages = reports.messages
    this.infoview = infoview
    this.starter = starter
    this.places = places
    this.global = global
  }

  /**
   * Shows `uri` in our editor, as a preview tab if it isn't open, with `range` selected in the middle of the
   * window: at once if its page is ready, or once it is. If it's open already, it's only selected if `isMoved`.
   */
  async showAt(uri: vscode.Uri, range: LspRange, isMoved: boolean) {
    const open = this.editorFor(uri)
    if (open && !isMoved) return this.reveal(open.panel)
    this.pendingSelections.set(uri.toString(), range)
    await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE, { preview: true })
    const editor = this.editorFor(uri)
    if (editor && this.ready.has(editor)) {
      this.pendingSelections.delete(uri.toString())
      editor.select(range, true)
    }
  }

  /** Brings `panel` to the front, with its page focused: the webview takes the focus, but not the page in it. */
  reveal(panel: vscode.WebviewPanel) {
    panel.reveal(panel.viewColumn)
    this.senders.get(panel)?.({ type: 'focus' })
  }

  /** Runs one of the page's own commands, whose key is bound in VS Code, in the active one of our editors. */
  runInPage(command: PageCommand) {
    const editor = [...this.editors].find((e) => e.panel.active)
    if (editor) this.senders.get(editor.panel)?.({ type: 'run', command })
  }

  /** Has Lean start the active one of our editors' file again. */
  async restartFile() {
    const editor = [...this.editors].find((e) => e.panel.active)
    if (editor) await restartFile(editor.document)
  }

  /** Our editor for `uri`: the active one if there are several. */
  editorFor(uri: vscode.Uri): InfoviewEditor | undefined {
    const all = [...this.editors].filter((e) => e.document.uri.toString() === uri.toString())
    return all.find((e) => e.panel.active) ?? all[0]
  }

  /**
   * Go to Line in the active one of our editors, as VS Code's: asks for a line, or a line and column (`5:12`), and
   * puts the cursor there, in the middle of the window if it's out of view. `input`, for the tests, skips asking.
   */
  async goToLine(input?: string) {
    const editor = [...this.editors].find((e) => e.panel.active)
    if (!editor) return
    const { document } = editor
    const lineLengths = Array.from({ length: document.lineCount }, (_, i) => document.lineAt(i).text.length)
    const go = (target: LinePosition) => editor.select({ start: target, end: target }, true)
    if (input !== undefined) {
      const target = goToLineTarget(input, lineLengths)
      if (target) go(target)
      return
    }
    const box = vscode.window.createInputBox()
    const { start } = editor.selection
    const ask = `Type a line number between 1 and ${document.lineCount} to navigate to.`
    box.placeholder = `Current Line: ${start.line + 1}, Character: ${start.character + 1}. ${ask}`
    box.prompt = ask
    box.onDidChangeValue((value) => {
      const target = goToLineTarget(value, lineLengths)
      if (value.trim() === '') box.prompt = ask
      else if (!target) box.prompt = `Not a line number. ${ask}`
      else box.prompt = `Go to line ${target.line + 1}` + (/[:,]/.test(value) ? ` and character ${target.character + 1}.` : '.')
    })
    let target: LinePosition | undefined
    box.onDidAccept(() => {
      target = goToLineTarget(box.value, lineLengths)
      if (target) box.hide()
    })
    box.onDidHide(() => {
      box.dispose()
      if (target) go(target)
      // Back to the page, which the webview doesn't give the focus by itself.
      else this.senders.get(editor.panel)?.({ type: 'focus' })
    })
    box.show()
  }

  /** Shows the active editor's cursor in the status bar, or nothing if none of ours is active. */
  private showCursor() {
    const active = [...this.editors].find((e) => e.panel.active)
    this.cursorStatus.show(active && this.cursors.get(active))
  }

  /** `editor` is the active editor: the infoview follows it, opening by itself the first time, and Lean is started for it. */
  private activated(editor: InfoviewEditor) {
    this.infoview.activated(editor)
    const autoOpen = vscode.workspace.getConfiguration('lean4.infoview').get<boolean>('autoOpen') ?? true
    if (!this.hasOpenedInfoview && autoOpen && !this.infoview.isOpen) {
      this.hasOpenedInfoview = true
      void this.infoview.open().then(() => this.starter.start(editor.document))
    } else void this.starter.start(editor.document)
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel) {
    const webview = panel.webview
    const pageRoot = vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview')
    const iconsFolder = leanIconsFolder()
    const hasIcons = iconsFolder !== undefined && existsSync(iconsFolder.fsPath)
    webview.options = { enableScripts: true, localResourceRoots: hasIcons ? [pageRoot, iconsFolder] : [pageRoot] }
    webview.html = pageHtml(webview, pageRoot)

    const key = document.uri.toString()
    const name = document.uri.path.split('/').at(-1) ?? ''
    const send = (message: ToPage) => void webview.postMessage(message)
    const textOf = () => normalise(document.getText())
    const readOnly = isReadOnly(document.uri)
    const sendText = () => send({ type: 'text', name, version: document.version, text: textOf(), readOnly })

    // Lean's feedback is given with the version it's sent at. It may be for an earlier one, if Lean is
    // behind, as in VS Code's own editor: newer feedback follows once Lean has caught up.
    const sendDiagnostics = () => {
      const offsetOf = offsetsIn(textOf())
      const diagnostics = vscode.languages.getDiagnostics(document.uri).map((d) => ({
        from: offsetOf(d.range.start),
        to: offsetOf(d.range.end),
        severity: SEVERITIES[d.severity] ?? 'error',
        message: d.message,
      }))
      send({ type: 'diagnostics', version: document.version, diagnostics })
    }
    const sendProgress = () => {
      const offsetOf = offsetsIn(textOf())
      const progress = this.progress.of(document.uri).map(({ range, kind }) => ({
        from: offsetOf({ line: range.start.line, character: 0 }),
        to: offsetOf({ line: range.end.line, character: 0 }),
        isFatal: kind === 2,
      }))
      send({ type: 'progress', version: document.version, progress })
    }

    // Lean's gutter icons, and 🛠 where unsolved goals are, which waits until a while after the last edit,
    // as in the Lean extension (`lean4.decorationEditDelay`), so it doesn't come and go while typing.
    const marks = () => marksFrom(this.messages.of(document.uri), markSettings())
    const sendGutter = () => {
      const offsetOf = offsetsIn(textOf())
      const at = (line: number) => offsetOf({ line, character: 0 })
      const gutter = marks().icons.map(({ kind, first, last }) => ({ kind, from: at(first), to: at(last) }))
      send({ type: 'gutter', version: document.version, marks: gutter })
    }
    const sendUnsolvedGoals = () => {
      const offsetOf = offsetsIn(textOf())
      const lines = marks().unsolvedGoals.map((line) => offsetOf({ line, character: 0 }))
      send({ type: 'unsolvedGoals', version: document.version, lines })
    }
    let lastEdit = 0
    let unsolvedGoalsTimer: ReturnType<typeof setTimeout> | undefined
    const scheduleUnsolvedGoals = () => {
      clearTimeout(unsolvedGoalsTimer)
      const wait = (vscode.workspace.getConfiguration('lean4').get<number>('decorationEditDelay') ?? 750) - (Date.now() - lastEdit)
      unsolvedGoalsTimer = setTimeout(() => {
        unsolvedGoalsTimer = undefined
        sendUnsolvedGoals()
      }, Math.max(0, wait))
    }
    const sendLineNumbers = () => send({ type: 'lineNumbers', look: lineNumbersLook() })
    const sendEditorLook = () => send({ type: 'look', look: editorLook() })
    const sendLook = () => send({ type: 'gutterLook', look: gutterLook(hasIcons ? webview.asWebviewUri(iconsFolder!).toString() : undefined) })

    const edits = new DocumentEdits({
      version: () => document.version,
      getText: textOf,
      replace(text, from, to, insert) {
        const edit = new vscode.WorkspaceEdit()
        edit.replace(document.uri, new vscode.Range(toVscode(positionIn(text, from)), toVscode(positionIn(text, to))), insert)
        return vscode.workspace.applyEdit(edit)
      },
      sendText,
      send,
      cannotEdit: (reason) => {
        this.log.appendLine(`${name}: VS Code couldn't make an edit${reason === undefined ? '.' : `: ${String(reason)}`}`)
        void vscode.window.showErrorMessage(`VS Code can't edit ${name}, so what you type isn't being saved.`)
      },
    })

    let selection: LspRange = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }
    // Where the file was left, to go back to, and where it's left now, once that's been done.
    const left = this.places.get<Place>(placeKey(document.uri))
    let place: Place | undefined
    const keepPlace = (changed: Partial<Place>) => {
      if (!place) return
      place = { ...place, ...changed }
      void this.places.update(placeKey(document.uri), place)
    }
    const editor: InfoviewEditor = {
      document,
      panel,
      get selection() {
        return selection
      },
      select: (range, isCentred) => send({ type: 'select', from: range.start, to: range.end, isCentred }),
    }
    this.editors.add(editor)
    this.senders.set(panel, send)

    /**
     * Waits for Lean to have checked the latest text, for up to `RENAME_WAIT_MS`, as until then what it knows of the
     * names is for an earlier one. Gives whether it has. Lean says it's started a moment after an edit.
     */
    const isChecked = async () => {
      const deadline = Date.now() + RENAME_WAIT_MS
      const isWaiting = () => Date.now() - lastEdit < 300 || this.progress.of(document.uri).some(({ kind }) => kind !== 2)
      while (isWaiting() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50))
      return !isWaiting()
    }
    const forRename = async <T>(ask: () => Promise<T>): Promise<T | { problem: string }> => {
      try {
        return (await isChecked()) ? await ask() : { problem: 'Lean is still checking this file. Try again when the progress bar has gone.' }
      } catch (e) {
        this.log.appendLine(`Rename: ${String(e)}`)
        return { problem: String(e) }
      }
    }

    /** The latest rename's changes to other files, until the page has made its own. An earlier rename's are never made. */
    let others: { id: number; change: () => Promise<{ problem: string } | null> } | undefined
    let latestRename = 0

    const quickFixer = new QuickFixer(document)
    const suggester = new Suggester(document.uri, this.log, () => this.suggest)
    const answers: { [K in keyof Requests]: (params: Requests[K]['params']) => Promise<Requests[K]['answer']> } = {
      hover: ({ position }) => hoverAt(document.uri, position).catch(() => null),
      definition: ({ position }) => this.definitions.goTo(panel, document.uri, position),
      prepareRename: ({ position }) => forRename(() => prepareRename(document, position)),
      async rename({ position, name: newName }) {
        const id = ++latestRename
        others = undefined
        const found = await forRename(() => renameAt(document, position, newName))
        if ('problem' in found) return found
        const { edits, changeOthers } = found
        if (!changeOthers) return { edits }
        if (id === latestRename) others = { id, change: changeOthers }
        return { edits, others: id }
      },
      async renameOthers({ others: id }) {
        if (others?.id !== id) return { problem: 'Another rename has begun.' }
        const { change } = others
        others = undefined
        return change()
      },
      suggest: ({ position }) => suggester.suggest(position),
      suggestionDetails: ({ list, index }) => suggester.detailsOf(list, index),
      hasQuickFixes: ({ range }) => quickFixer.has(range),
      quickFixes: ({ range }) => quickFixer.list(range),
      applyQuickFix: ({ list, index }) => quickFixer.apply(list, index),
      uses: ({ position }) => usesAt(document.uri, position),
    }
    const answer = async (id: number, { kind, params }: Ask) => {
      try {
        // TypeScript can't tell that the kind and the parameters go together.
        send({ type: 'answer', id, answer: await (answers[kind] as (params: Ask['params']) => Promise<unknown>)(params) })
      } catch (e) {
        this.log.appendLine(`${name}: ${kind}: ${String(e)}`)
        send({ type: 'failed', id, problem: e instanceof Error ? e.message : String(e) })
      }
    }
    const subscriptions = [
      suggester,
      webview.onDidReceiveMessage((message: FromPage) => {
        if (message.type === 'ready') {
          // Before the text, so that it's drawn as set from the start.
          sendEditorLook()
          sendText()
          sendDiagnostics()
          sendProgress()
          sendLook()
          sendLineNumbers()
          send({ type: 'suggestionDetailsShown', isShown: this.global.get(DETAILS_SHOWN, false) })
          sendGutter()
          sendUnsolvedGoals()
          this.ready.add(editor)
          const pending = this.pendingSelections.get(key)
          this.pendingSelections.delete(key)
          if (pending) editor.select(pending, true)
          else if (left) send({ type: 'restore', from: left.anchor, to: left.head, top: left.top })
          place = left ?? { anchor: { line: 0, character: 0 }, head: { line: 0, character: 0 }, top: 0 }
          if (panel.active) this.activated(editor)
        } else if (message.type === 'selection') {
          // LSP's range is in the document's order, and the selection's direction is lost, as in VS Code's infoview.
          const [start, end] = isBefore(message.head, message.anchor) ? [message.head, message.anchor] : [message.anchor, message.head]
          selection = { start, end }
          keepPlace({ anchor: message.anchor, head: message.head })
          this.infoview.cursorMoved(editor)
          const selected = Math.abs(document.offsetAt(toVscode(message.head)) - document.offsetAt(toVscode(message.anchor)))
          this.cursors.set(editor, cursorText(message.head, selected, message.math))
          this.showCursor()
        } else if (message.type === 'ask') void answer(message.id, message.ask)
        else if (message.type === 'suggestionDetailsToggled') {
          void this.global.update(DETAILS_SHOWN, message.isShown)
          for (const [other, sendTo] of this.senders) if (other !== panel) sendTo({ type: 'suggestionDetailsShown', isShown: message.isShown })
        }
        else if (message.type === 'scrolled') keepPlace({ top: message.top })
        else if (message.type === 'slow') {
          const isChecking = this.progress.of(document.uri).some(({ kind }) => kind !== 2)
          this.log.appendLine(`${name}: ${message.message}${isChecking ? ' Lean was checking the file.' : ''}`)
        }
        else if (message.type === 'log') {
          // Where VS Code's focus is, once it's settled, for when the page has lost it.
          setTimeout(() => {
            const window = vscode.window.state.focused ? 'has' : "doesn't have"
            const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.label ?? 'none'
            this.log.appendLine(`${name}: ${message.message} (VS Code's window ${window} the focus; the active tab is ${tab}.)`)
          }, 100)
        }
        else if (message.type === 'navigate') this.definitions.navigate(panel, document.uri, message.direction)
        else if (message.type === 'edit') void edits.apply(message)
        else if (message.type === 'shown') this.shown.set(key, message.text)
        else if (message.type === 'error') {
          this.log.appendLine(`${name}: ${message.message}`)
          this.errors.push(message.message)
        }
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.document !== document || event.contentChanges.length === 0) return
        lastEdit = Date.now()
        if (unsolvedGoalsTimer) scheduleUnsolvedGoals()
        edits.changed()
      }),
      vscode.languages.onDidChangeDiagnostics((event) => {
        if (event.uris.some((uri) => uri.toString() === key)) sendDiagnostics()
      }),
      this.progress.onDidChange((uri) => {
        if (uri.fsPath === document.uri.fsPath) sendProgress()
      }),
      this.messages.onDidChange((uri) => {
        if (uri.fsPath !== document.uri.fsPath) return
        sendGutter()
        scheduleUnsolvedGoals()
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('leanMN.lineNumbers')) sendLineNumbers()
        if (changesLook(event)) sendEditorLook()
        if (!event.affectsConfiguration('lean4') && !event.affectsConfiguration('errorLens')) return
        sendLook()
        sendGutter()
        sendUnsolvedGoals()
      }),
      // Error Lens, if it's installed or removed, can take over the gutter icons.
      vscode.extensions.onDidChange(() => sendGutter()),
      panel.onDidChangeViewState(() => {
        if (panel.active) this.activated(editor)
        this.showCursor()
      }),
    ]
    panel.onDidDispose(() => {
      clearTimeout(unsolvedGoalsTimer)
      for (const subscription of subscriptions) subscription.dispose()
      this.shown.delete(key)
      this.editors.delete(editor)
      this.cursors.delete(editor)
      this.showCursor()
      this.ready.delete(editor)
      this.senders.delete(panel)
      this.definitions.closed(panel)
      this.infoview.closed(editor)
    })
  }
}

/** Where a file was left in our editor: its cursor or selection, and the line at the top of the window (from 0). */
interface Place {
  anchor: LinePosition
  head: LinePosition
  top: number
}

/** How long Rename waits for Lean to finish checking the file. */
const RENAME_WAIT_MS = 3000

const DETAILS_SHOWN = 'leanMN.suggestionDetailsShown'
const placeKey = (uri: vscode.Uri) => `leanMN.place:${uri.toString()}`

/**
 * The hover info at `position` from every hover provider for the file, as VS Code's text editor would
 * show it: Lean's, through the Lean extension, which uses VS Code's documented API for it.
 */
async function hoverAt(uri: vscode.Uri, position: LinePosition) {
  const hovers =
    (await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      uri,
      new vscode.Position(position.line, position.character),
    )) ?? []
  const contents = hovers.flatMap((hover) => hover.contents.map(markdownOf)).filter((part) => part.trim() !== '')
  if (contents.length === 0) return null
  const range = hovers.find((hover) => hover.range)?.range
  const at = (p: vscode.Position) => ({ line: p.line, character: p.character })
  return { contents, ...(range && { range: { start: at(range.start), end: at(range.end) } }) }
}

/** A hover's part as Markdown. The old `MarkedString`'s `{ language, value }` is a code block. */
function markdownOf(part: vscode.MarkdownString | vscode.MarkedString): string {
  if (typeof part === 'string') return part
  if ('language' in part) return `\`\`\`${part.language}\n${part.value}\n\`\`\``
  return part.value
}

/** What the Lean extension's settings say to show of its gutter icons and unsolved-goals marks. */
function markSettings(): MarkSettings {
  const lean = vscode.workspace.getConfiguration('lean4')
  // As in the Lean extension: Error Lens's own gutter icons replace these.
  const errorLens = vscode.extensions.getExtension('usernamehw.errorlens')
  const hasErrorLensIcons = errorLens?.isActive === true && vscode.workspace.getConfiguration('errorLens').get('gutterIconsEnabled', false)
  return {
    showIcons: !hasErrorLensIcons && lean.get('showDiagnosticGutterDecorations', true),
    showGoalsAccomplished: lean.get<string>('goalsAccomplishedDecorationKind', 'Double Checkmark') !== 'Off',
    showUnsolvedGoals: lean.get('showUnsolvedGoalsDecoration', true),
  }
}

/** How the icons and unsolved-goals marks look, with the icons in `icons` (a webview URL), if there. */
function gutterLook(icons: string | undefined): GutterLook {
  const lean = vscode.workspace.getConfiguration('lean4')
  return {
    ...(icons !== undefined && { icons }),
    checkmark: checkmarkFor(lean.get<string>('goalsAccomplishedDecorationKind')),
    unsolvedGoals: {
      light: cssColour(lean.get('unsolvedGoalsDecorationLightThemeColor', 'editorInfo.foreground')),
      dark: cssColour(lean.get('unsolvedGoalsDecorationDarkThemeColor', 'editorInfo.foreground')),
    },
  }
}

const isBefore = (a: LinePosition, b: LinePosition) => a.line < b.line || (a.line === b.line && a.character < b.character)

/** In the order of VS Code's `DiagnosticSeverity`. */
const SEVERITIES: Severity[] = ['error', 'warning', 'info', 'hint']

/** The page built by Vite, with its links made to work in the webview, and a security policy. */
function pageHtml(webview: vscode.Webview, pageRoot: vscode.Uri): string {
  const html = readFileSync(vscode.Uri.joinPath(pageRoot, 'index.html').fsPath, 'utf8')
  const source = webview.cspSource
  // MathLive and CodeMirror add styles of their own, and small fonts may be inlined as data.
  const policy = [
    "default-src 'none'",
    `script-src ${source}`,
    `style-src ${source} 'unsafe-inline'`,
    `font-src ${source} data:`,
    `img-src ${source} data:`,
  ].join('; ')
  const head =
    `<meta http-equiv="Content-Security-Policy" content="${policy}">` +
    `<base href="${webview.asWebviewUri(pageRoot).toString()}/">`
  return html.replace('<head>', `<head>${head}`)
}

const toVscode = (position: LinePosition) => new vscode.Position(position.line, position.character)

/**
 * The cursor's position in the status bar, as VS Code shows it for its text editor (which it hides while ours is
 * active): on the right, where VS Code puts its own.
 */
class CursorStatus {
  private readonly item = vscode.window.createStatusBarItem('leanMN.cursor', vscode.StatusBarAlignment.Right, 100.5)
  /** The text shown, if it's shown. */
  text: string | undefined

  constructor() {
    this.item.name = 'LeanMN Cursor Position'
    this.item.tooltip = 'Go to Line/Column'
    this.item.command = 'leanMN.goToLine'
  }

  show(text: string | undefined) {
    this.text = text
    if (text === undefined) return this.item.hide()
    this.item.text = text
    this.item.show()
  }

  dispose() {
    this.item.dispose()
  }
}
