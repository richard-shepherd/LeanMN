import { beforeEach, expect, test, vi } from 'vitest'
import { fake, fakeClient, fakeLean, fakeProvider } from './fakeVscode.ts'

vi.mock('vscode', async () => (await import('./fakeVscode.ts')).vscode)

beforeEach(() => {
  fake.reset()
  vi.resetModules()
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
