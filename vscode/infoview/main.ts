/**
 * The infoview's page: the Lean extension's own infoview (`@leanprover/infoview`, from its install
 * folder, so its version always suits that extension), with our extension as its host. This is what the
 * Lean extension's own page (`webview.js` in vscode-lean4) does.
 *
 * The page's `<script>` has the URLs of the infoview's files in its `data-` attributes.
 */
import type { EditorApi, InfoviewApi } from '@leanprover/infoview-api'
import { isToggleInfoview } from '../src/keys.ts'
import { applyLook, type Look } from '../../src/ui/look.ts'
import { Rpc } from '../src/rpc.ts'
import { GoalDrawing } from './drawGoals.ts'
import './infoview.css'

/** Given to webview pages by VS Code. Can only be called once. */
declare function acquireVsCodeApi(): { postMessage(message: unknown): void }

/** What our extension offers the page: the infoview's `EditorApi`, with requests split up so they can be cancelled. */
export type HostApi = Omit<EditorApi, 'sendClientRequest'> & {
  /** Sends a request to Lean, giving an id for `awaitClientRequest` and `cancelClientRequest`. */
  startClientRequest(uri: string, method: string, params: unknown): Promise<number>
  awaitClientRequest(id: number): Promise<unknown>
  cancelClientRequest(id: number): Promise<void>
  /** Something went wrong in the page. */
  pageError(message: string): Promise<void>
  /** The note's button was pressed. */
  startLean(): Promise<void>
  /** The infoview's key was pressed. */
  toggleInfoview(): Promise<void>
  /** MN or Lean was chosen for the goals. */
  setMathNotation(isOn: boolean): Promise<void>
}

/** A note above the infoview, such as "Lean isn't running", with a button to start it. */
function setNote(note: { text: string; button?: string } | undefined) {
  const box = document.querySelector<HTMLElement>('#note')!
  const button = document.querySelector<HTMLButtonElement>('#note-button')!
  box.hidden = !note
  document.querySelector('#note-text')!.textContent = note?.text ?? ''
  button.hidden = !note?.button
  button.textContent = note?.button ?? ''
}

const vscode = acquireVsCodeApi()
const rpc = new Rpc((message) => vscode.postMessage(message))
window.addEventListener('message', (event) => rpc.received(event.data))
const host = rpc.api<HostApi>()

// The infoview's key closes it from here too, instead of reaching the Lean extension (see `keys.ts`).
document.addEventListener(
  'keydown',
  (event) => {
    if (!isToggleInfoview(event)) return
    event.preventDefault()
    event.stopPropagation()
    void host.toggleInfoview()
  },
  { capture: true },
)

window.addEventListener('error', (event) => void host.pageError(String(event.error ?? event.message)))
window.addEventListener('unhandledrejection', (event) => void host.pageError(String(event.reason?.message ?? event.reason)))

// Goals in MN or Lean, chosen by the switch above the infoview, or in the settings.
const goals = new GoalDrawing(document.querySelector<HTMLElement>('#react_root')!, (message) => void host.pageError(message))
const choices = [...document.querySelectorAll<HTMLButtonElement>('#notation button')]
function showMathNotation(isOn: boolean) {
  goals.set(isOn)
  for (const button of choices) button.setAttribute('aria-pressed', String((button.value === 'mn') === isOn))
}
for (const button of choices) {
  button.addEventListener('click', () => {
    showMathNotation(button.value === 'mn')
    void host.setMathNotation(button.value === 'mn')
  })
}
applyLook(JSON.parse(document.body.dataset.look!) as Look)
showMathNotation(document.body.dataset.notation === 'mn')

const editorApi: EditorApi = {
  sendClientRequest(uri, method, params, options) {
    const request = { id: undefined as number | undefined, isCancelled: false }
    const cancel = () => {
      request.isCancelled = true
      if (request.id !== undefined) void host.cancelClientRequest(request.id)
    }
    options?.abortSignal?.addEventListener('abort', cancel)
    return (async () => {
      request.id = await host.startClientRequest(uri, method, params)
      if (request.isCancelled) void host.cancelClientRequest(request.id)
      return host.awaitClientRequest(request.id)
    })()
  },
  saveConfig: (config) => host.saveConfig(config),
  sendClientNotification: (uri, method, params) => host.sendClientNotification(uri, method, params),
  subscribeServerNotifications: (method) => host.subscribeServerNotifications(method),
  unsubscribeServerNotifications: (method) => host.unsubscribeServerNotifications(method),
  subscribeClientNotifications: (method) => host.subscribeClientNotifications(method),
  unsubscribeClientNotifications: (method) => host.unsubscribeClientNotifications(method),
  copyToClipboard: (text) => host.copyToClipboard(text),
  insertText: (text, kind, position) => host.insertText(text, kind, position),
  applyEdit: (edit) => host.applyEdit(edit),
  showDocument: (show) => host.showDocument(show),
  restartFile: (uri) => host.restartFile(uri),
  createRpcSession: (uri) => host.createRpcSession(uri),
  closeRpcSession: (sessionId) => host.closeRpcSession(sessionId),
  readPersistentState: (container, key) => host.readPersistentState(container, key),
  savePersistentState: (container, key, value) => host.savePersistentState(container, key, value),
  deletePersistentState: (container, key) => host.deletePersistentState(container, key),
}

// A module script has no `document.currentScript`.
const script = document.querySelector('script[data-loader]')!
const url = (name: string) => script.getAttribute(`data-${name}`) ?? ''
const imports: Record<string, string> = {
  '@leanprover/infoview': url('infoview'),
  react: url('react'),
  'react/jsx-runtime': url('react-jsx-runtime'),
  'react-dom': url('react-dom'),
  'react-dom/client': url('react-dom-client'),
}
for (const [name, value] of Object.entries(imports)) if (!value) delete imports[name]

type Loader = {
  loadRenderInfoview(
    imports: Record<string, string>,
    args: [EditorApi, HTMLElement],
    next: (api: InfoviewApi) => void,
  ): void
}

void (async () => {
  try {
    const loader = (await import(/* @vite-ignore */ url('loader'))) as Loader
    document.querySelector('#note-button')!.addEventListener('click', () => void host.startLean())
    loader.loadRenderInfoview(imports, [editorApi, document.querySelector('#react_root')!], (api) =>
      rpc.register({
        ...api,
        setNote,
        showMathNotation,
        applyLook,
        // For the tests: what the infoview shows, as text.
        isShowing: () => [document.querySelector('#note'), document.querySelector('#react_root')]
          .filter((e) => e && !(e as HTMLElement).hidden)
          .map((e) => (e as HTMLElement).innerText)
          .join('\n')
          .replaceAll('\u00a0', ' '),
      }),
    )
  } catch (e) {
    void host.pageError(`Couldn't load the infoview: ${(e as Error).message ?? e}`)
  }
})()
