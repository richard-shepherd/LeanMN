/**
 * Everything we use of the Lean extension beyond VS Code's own API, in one list, checked when we start. None of it is a
 * documented API, so an update can change any of it. What's missing goes in the log, with the extension's version, and
 * `npm run test:lean` fails on it.
 *
 * Anything new that we use belongs in this list. It checks that things are there, not that they still behave as
 * they did, which the other tests in `test:lean` cover.
 */
import type { InfoviewConfig } from '@leanprover/infoview-api'
import { ICON_NAMES } from '../../src/editor/gutterIcons.ts'
import { contributes as ours } from '../package.json'
import { checkmarkFor } from './marks.ts'

/** What Lean's infoview takes as its settings. Newer than the package's type: `highlightSyntax` and `codeTheme` (v0.0.247). */
export type LeanInfoviewConfig = InfoviewConfig & {
  highlightSyntax: boolean
  /** The colours for highlighting: one of the infoview's own themes, by name. */
  codeTheme: string
}

/** The infoview's settings in VS Code (`lean4.infoview.*`), with its own defaults (`defaultInfoviewConfig`). */
export const INFOVIEW_SETTINGS: Omit<LeanInfoviewConfig, 'codeTheme'> = {
  allErrorsOnLine: true,
  autoOpenShowsGoal: true,
  debounceTime: 50,
  expectedTypeVisibility: 'Expanded by default',
  showGoalNames: true,
  emphasizeFirstGoal: false,
  reverseTacticState: false,
  hideTypeAssumptions: false,
  hideInstanceAssumptions: false,
  hideInaccessibleAssumptions: false,
  hideLetValues: false,
  showTooltipOnHover: true,
  messageOrder: 'Sort by proximity to text cursor',
  highlightSyntax: true,
}

/** The other settings of the Lean extension that we follow. */
const SETTINGS = [
  'infoview.autoOpen',
  'infoview.style',
  'automaticallyBuildDependencies',
  'decorationEditDelay',
  'showDiagnosticGutterDecorations',
  'showUnsolvedGoalsDecoration',
  'goalsAccomplishedDecorationKind',
  'unsolvedGoalsDecorationLightThemeColor',
  'unsolvedGoalsDecorationDarkThemeColor',
]

/** The values we know of `lean4.goalsAccomplishedDecorationKind`. */
const CHECKMARKS = ['Double Checkmark', 'Circled Checkmark', 'Octopus', 'Tada']

export const INFOVIEW_FOLDER = 'dist/lean4-infoview'
export const ICONS_FOLDER = 'media/diagnostic-gutter-icons'

/** The infoview's scripts, by the name our page's `data-` attributes give them (`infoview/main.ts`). */
export const INFOVIEW_SCRIPTS = {
  loader: 'loader.production.min.js',
  infoview: 'index.production.min.js',
  react: 'react.production.min.js',
  'react-jsx-runtime': 'react-jsx-runtime.production.min.js',
  'react-dom': 'react-dom.production.min.js',
  'react-dom-client': 'react-dom-client.production.min.js',
}

/** What our page finds in the infoview's scripts: the loader's function, and the markup `drawGoals.ts` looks for. */
const IN_SCRIPTS: Partial<Record<keyof typeof INFOVIEW_SCRIPTS, string[]>> = {
  loader: ['loadRenderInfoview'],
  infoview: ['data-is-goal', 'goal-hyp', 'font-code', 'inserted-text', 'removed-text'],
}

/** The Lean extension's folder and `package.json`. */
export interface InstalledExtension {
  packageJSON: any
  /** A file's text, by its path in the extension's folder, or `undefined` if there's no such file. */
  read(path: string): Promise<string | undefined>
}

/** What's missing from the Lean extension's files, settings and keys. */
export async function missingFromFiles({ packageJSON, read }: InstalledExtension): Promise<string[]> {
  const missing: string[] = []
  const needFile = async (path: string, contents: string[] = []) => {
    const text = await read(path)
    if (text === undefined) missing.push(`the file ${path}`)
    else for (const part of contents) if (!text.includes(part)) missing.push(`"${part}" in ${path}`)
  }
  await needFile(`${INFOVIEW_FOLDER}/index.css`)
  for (const [name, file] of Object.entries(INFOVIEW_SCRIPTS)) {
    await needFile(`${INFOVIEW_FOLDER}/${file}`, IN_SCRIPTS[name as keyof typeof INFOVIEW_SCRIPTS])
  }
  const icons = ICON_NAMES.flatMap((name) =>
    name.startsWith('goals-accomplished') ? CHECKMARKS.map((kind) => name.replace('goals-accomplished', `goals-accomplished-${checkmarkFor(kind)}`)) : [name],
  )
  for (const icon of icons) for (const theme of ['light', 'dark']) await needFile(`${ICONS_FOLDER}/${icon}-${theme}.svg`)

  const contributes = packageJSON?.contributes ?? {}
  const settings = Object.assign({}, ...[contributes.configuration ?? []].flat().map((part: any) => part.properties))
  for (const name of [...SETTINGS, ...Object.keys(INFOVIEW_SETTINGS).map((key) => `infoview.${key}`)]) {
    if (!(`lean4.${name}` in settings)) missing.push(`the setting lean4.${name}`)
  }
  const kinds: string[] = settings['lean4.goalsAccomplishedDecorationKind']?.enum ?? []
  for (const kind of ['Off', ...CHECKMARKS]) if (!kinds.includes(kind)) missing.push(`"${kind}" for lean4.goalsAccomplishedDecorationKind`)

  // Both extensions bind Ctrl+Shift+Enter. VS Code goes by a binding's place in its own extension's list, whichever
  // extension it is, and the later one wins. So ours is last in our list, and has to be later than the Lean extension's.
  const placeOf = (bindings: any[], command: string) => bindings.findIndex((k) => k.command === command)
  const leans = placeOf([contributes.keybindings ?? []].flat(), 'lean4.toggleInfoview')
  if (leans >= placeOf(ours.keybindings, 'leanMN.toggleInfoview')) missing.push("LeanMN's Ctrl+Shift+Enter coming before lean4.toggleInfoview's")
  return missing
}

const functionsMissing = (object: any, what: string, names: string[]) =>
  names.filter((name) => typeof object?.[name] !== 'function').map((name) => `${what}'s ${name}`)

/** What's missing from the Lean extension's client provider (`LeanClients` in `lean.ts`). Nothing works without all of these. */
export const missingFromProvider = (provider: unknown) =>
  functionsMissing(provider, 'the client provider', ['getClients', 'clientAdded', 'clientStopped', 'progressChanged', 'diagnosticsChanged'])

/** What's missing from one of its clients (`LeanClient` in `lean.ts`). */
export function missingFromClient(client: any): string[] {
  const missing = functionsMissing(client, 'a client', [
    'getClientFolder', 'isRunning', 'sendRequest', 'sendNotification', 'getDiagnostics',
    'didChange', 'didClose', 'diagnostics', 'customNotification', 'restarted',
  ])
  if (!('initializeResult' in client)) missing.push("a client's initializeResult")
  if (!(client.progress instanceof Map)) missing.push("a client's progress")
  if (typeof client.getClientFolder === 'function') {
    const folder = client.getClientFolder()
    if (typeof folder?.scheme !== 'string') missing.push("a client folder's scheme")
    missing.push(...functionsMissing(folder, 'a client folder', ['asUri']))
  }
  return missing
}

/** Whether `client` keeps Lean's messages where we look for them. It only does once it has started. */
export const keepsMessages = (client: any): boolean => client.diagnosticCollection?.diags instanceof Map

/** The parts of the check, which are done as the Lean extension starts. */
export type CheckedPart = 'files' | 'provider' | 'client' | 'messages'

/** Gathers the check's results: each goes in the log, and the user is told if anything is missing. */
export class LeanCheck {
  private readonly results = new Map<CheckedPart, string[]>()
  private readonly version: string
  private readonly log: (line: string) => void
  private readonly tell: (missing: string[]) => void

  constructor(version: string, log: (line: string) => void, tell: (missing: string[]) => void) {
    this.version = version
    this.log = log
    this.tell = tell
  }

  has(part: CheckedPart) {
    return this.results.has(part)
  }

  /** `part` has been checked. Only its first result counts. */
  add(part: CheckedPart, missing: string[]) {
    if (this.has(part)) return
    this.results.set(part, missing)
    if (missing.length === 0) return
    this.log(`The Lean extension (v${this.version}) has changed. Missing, and used by LeanMN:`)
    for (const name of missing) this.log(`  - ${name}`)
    this.tell(missing)
  }

  /** Which parts have been checked, and everything found missing. */
  get result() {
    return { version: this.version, checked: [...this.results.keys()], missing: [...this.results.values()].flat() }
  }
}
