import { expect, test } from 'vitest'
import { INFOVIEW_SETTINGS, LeanCheck, keepsMessages, missingFromClient, missingFromFiles, missingFromProvider } from '../vscode/src/leanCheck.ts'
import { contributes } from '../vscode/package.json'
import { fakeClient, fakeProvider } from './fakeVscode.ts'

/** A Lean extension with all we use, but for `without`. */
function extension(without: { file?: string; text?: string; setting?: string; kind?: string; laterKey?: boolean } = {}) {
  const names = [
    'infoview.autoOpen', 'infoview.style', 'automaticallyBuildDependencies', 'decorationEditDelay', 'showDiagnosticGutterDecorations', 'showUnsolvedGoalsDecoration',
    'unsolvedGoalsDecorationLightThemeColor', 'unsolvedGoalsDecorationDarkThemeColor', ...Object.keys(INFOVIEW_SETTINGS).map((key) => `infoview.${key}`),
  ].filter((name) => name !== without.setting)
  const kinds = ['Off', 'Double Checkmark', 'Circled Checkmark', 'Octopus', 'Tada'].filter((kind) => kind !== without.kind)
  return {
    packageJSON: {
      contributes: {
        configuration: { properties: { ...Object.fromEntries(names.map((name) => [`lean4.${name}`, {}])), 'lean4.goalsAccomplishedDecorationKind': { enum: kinds } } },
        keybindings: [...Array(without.laterKey ? 100 : 4).fill({ command: 'lean4.other', key: 'f1' }), { command: 'lean4.toggleInfoview', key: 'ctrl+shift+enter' }],
      },
    },
    read: async (path: string) =>
      path === without.file ? undefined : ['loadRenderInfoview', 'data-is-goal goal-hyp font-code inserted-text removed-text'].join(' ').replace(without.text ?? '-', without.text ? '' : '-'),
  }
}

test("nothing is missing from a Lean extension that hasn't changed", async () => {
  expect(await missingFromFiles(extension())).toEqual([])
  expect(missingFromProvider(fakeProvider([]))).toEqual([])
  expect(missingFromClient(fakeClient())).toEqual([])
  expect(keepsMessages(fakeClient())).toBe(true)
})

test("the infoview's key is the last of ours, so that it's later than the Lean extension's", () => {
  expect(contributes.keybindings.at(-1)?.command).toBe('leanMN.toggleInfoview')
})

test("a key binding with a Linux key has a Windows one too, as VS Code would use the Linux one on Windows", () => {
  expect(contributes.keybindings.filter((k) => 'linux' in k && !('win' in k))).toEqual([])
})

test('exactly what is missing is named', async () => {
  const icon = 'media/diagnostic-gutter-icons/goals-accomplished-octopus-dark.svg'
  expect(await missingFromFiles(extension({ file: icon }))).toEqual([`the file ${icon}`])
  expect(await missingFromFiles(extension({ text: 'goal-hyp' }))).toEqual(['"goal-hyp" in dist/lean4-infoview/index.production.min.js'])
  expect(await missingFromFiles(extension({ setting: 'infoview.highlightSyntax' }))).toEqual(['the setting lean4.infoview.highlightSyntax'])
  expect(await missingFromFiles(extension({ kind: 'Tada' }))).toEqual(['"Tada" for lean4.goalsAccomplishedDecorationKind'])
  expect(await missingFromFiles(extension({ laterKey: true }))).toEqual(["LeanMN's Ctrl+Shift+Enter coming before lean4.toggleInfoview's"])
  expect(missingFromProvider({ ...fakeProvider([]), clientAdded: undefined })).toEqual(["the client provider's clientAdded"])
  expect(missingFromProvider(undefined)).toHaveLength(5)
  const { progress, initializeResult, ...client } = fakeClient()
  expect(missingFromClient(client)).toEqual(["a client's initializeResult", "a client's progress"])
})

test('the user is only told if something is missing, and each part is reported once', () => {
  const logged: string[] = []
  const told: string[][] = []
  const check = new LeanCheck('1.2.3', (line) => void logged.push(line), (missing) => void told.push(missing))
  check.add('files', [])
  expect([logged, told]).toEqual([[], []])
  check.add('client', ["a client's progress"])
  check.add('client', ["a client's progress"])
  expect(told).toEqual([["a client's progress"]])
  expect(logged).toEqual(['The Lean extension (v1.2.3) has changed. Missing, and used by LeanMN:', "  - a client's progress"])
  expect(check.result).toEqual({ version: '1.2.3', checked: ['files', 'client'], missing: ["a client's progress"] })
})
