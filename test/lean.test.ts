import { beforeEach, expect, test, vi } from 'vitest'
import { fake, fakeClient, fakeLean, fakeProvider, vscode } from './fakeVscode.ts'

vi.mock('vscode', async () => (await import('./fakeVscode.ts')).vscode)

beforeEach(() => {
  fake.reset()
  vi.resetModules()
})

/** The Lean extension, started, with one client that keeps what it's sent in `sent`. */
async function startLean(isRunning = true) {
  const sent: [string, any][] = []
  const client = { ...fakeClient(), isRunning: () => isRunning, sendNotification: async (method: string, params: unknown) => void sent.push([method, params]) }
  fake.lean = fakeLean(async () => ({ allFeatures: async () => ({ clientProvider: fakeProvider([client]) }) }))
  const { leanClients, restartFile } = await import('../vscode/src/lean.ts')
  await leanClients(logTo([]))
  return { sent, restartFile }
}
const fakeDocument = { uri: vscode.Uri.parse('file:///project/A.lean'), languageId: 'lean4', version: 7, getText: () => 'example' } as never

test('Restart File closes the file in Lean and opens it again, as it is now, building its imports', async () => {
  const { sent, restartFile } = await startLean()
  await restartFile(fakeDocument)
  const uri = 'file:///project/A.lean'
  expect(sent).toEqual([
    ['textDocument/didClose', { textDocument: { uri } }],
    ['textDocument/didOpen', { textDocument: { uri, languageId: 'lean4', version: 7, text: 'example' }, dependencyBuildMode: 'once' }],
  ])
  fake.settings['lean4.automaticallyBuildDependencies'] = true
  await restartFile(fakeDocument)
  expect(sent.at(-1)![1].dependencyBuildMode).toBe('always')
})

test("Restart File says so if Lean isn't running", async () => {
  const { sent, restartFile } = await startLean(false)
  await restartFile(fakeDocument)
  expect(sent).toEqual([])
  expect(fake.errorsShown).toEqual(["Lean isn't running for this file, so it can't be restarted."])
})

const logTo = (lines: string[]) => ({ appendLine: (line: string) => void lines.push(line) }) as never

test("a failure to get the Lean extension's clients isn't kept", async () => {
  const { leanClients } = await import('../vscode/src/lean.ts')
  const log = logTo([])
  expect(await leanClients(log)).toBeUndefined()
  fake.lean = fakeLean(async () => {
    throw new Error('not yet')
  })
  expect(await leanClients(log)).toBeUndefined()
  const provider = fakeProvider([fakeClient()])
  fake.lean = fakeLean(async () => ({ allFeatures: async () => ({ clientProvider: provider }) }))
  expect(await leanClients(log)).toBe(provider)
})
