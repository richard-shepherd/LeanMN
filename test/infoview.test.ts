import { beforeEach, expect, test, vi } from 'vitest'
import { fake, fakeClient, fakeLean, fakeProvider, vscode } from './fakeVscode.ts'

vi.mock('vscode', async () => (await import('./fakeVscode.ts')).vscode)

beforeEach(() => {
  fake.reset()
  // `lean.ts` keeps the Lean extension's clients for as long as the window is open.
  vi.resetModules()
})

const at = (line: number) => ({ start: { line, character: 0 }, end: { line, character: 0 } })

/** The infoview, open for `/project/A.lean` with Lean running. `answer` answers a call to its page, given the call's name. */
async function setUp(client: object, answer: (name: string, done: () => void) => void = (_, done) => done()) {
  const { Infoview } = await import('../vscode/src/infoview.ts')
  const { leanClients } = await import('../vscode/src/lean.ts')
  const provider = fakeProvider([client])
  fake.lean = fakeLean(async () => ({ allFeatures: async () => ({ clientProvider: provider }) }))
  const logged: string[] = []
  const log = { appendLine: (line: string) => void logged.push(line) }
  fake.onToPage = (message) => {
    if (message.kind === 'initialize') fake.fromPage.fire({ kind: 'initialized' })
    if (message.name) answer(message.name, () => queueMicrotask(() => fake.fromPage.fire({ seqNum: message.seqNum })))
  }
  const editor = { document: { uri: vscode.Uri.parse('file:///project/A.lean') }, panel: {}, selection: at(1) }
  const infoview = new Infoview({ extensionUri: vscode.Uri.parse('/ours') } as never, log as never, [])
  await leanClients(log as never)
  const called = (name: string) => fake.toPage.filter((message) => message.name === name)
  return { infoview, editor, called, logged }
}

test("the infoview isn't left on an older cursor when it moves during an update", async () => {
  let release: (() => void) | undefined
  const t = await setUp(fakeClient(), (name, done) => {
    if (name === 'serverRestarted' && !release) release = done
    else done()
  })
  t.infoview.activated(t.editor as never)
  void t.infoview.open()
  await vi.waitFor(() => expect(release).toBeDefined())
  t.editor.selection = at(5)
  t.infoview.cursorMoved(t.editor as never)
  await vi.waitFor(() => expect(t.called('changedCursorLocation').length).toBeGreaterThan(0))
  release!()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(t.called('changedCursorLocation').at(-1).args[0].range).toEqual(at(5))
})

test('an update is dropped once a newer one has begun', async () => {
  let release: (() => void) | undefined
  const t = await setUp(fakeClient(), (name, done) => {
    if (name === 'initialize' && !release) release = done
    else done()
  })
  t.infoview.activated(t.editor as never)
  void t.infoview.open()
  await vi.waitFor(() => expect(release).toBeDefined())
  t.infoview.leanMayHaveStarted()
  await vi.waitFor(() => expect(t.called('changedCursorLocation')).toHaveLength(1))
  release!()
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(t.called('serverRestarted')).toHaveLength(1)
  expect(t.called('changedCursorLocation')).toHaveLength(1)
})

test("a client that has changed is logged, and the infoview still shows Lean's state", async () => {
  const { restarted, ...client } = fakeClient()
  const t = await setUp(client)
  t.infoview.activated(t.editor as never)
  void t.infoview.open()
  await vi.waitFor(() => expect(t.called('changedCursorLocation').length).toBeGreaterThan(0))
  expect(t.logged.join('\n')).toMatch(/restarted/)
})

test("the infoview's settings include syntax highlighting, and the kind of theme", async () => {
  fake.settings['lean4.infoview.highlightSyntax'] = false
  const t = await setUp(fakeClient())
  t.infoview.activated(t.editor as never)
  void t.infoview.open()
  await vi.waitFor(() => expect(t.called('changedInfoviewConfig').length).toBeGreaterThan(0))
  expect(t.called('changedInfoviewConfig')[0].args[0]).toMatchObject({ highlightSyntax: false, codeTheme: 'light' })
})
