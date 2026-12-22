import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { FromPage } from '../vscode/src/messages.ts'
import { ANSWER_WAIT_MS, Asker, NoAnswer, inTime } from '../vscode/webview/asker.ts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const position = { line: 0, character: 0 }

function setUp() {
  const posted: (FromPage & { type: 'ask' })[] = []
  return { posted, asker: new Asker((message) => posted.push(message)) }
}

test('each request gets its own answer, in whatever order they come', async () => {
  const { posted, asker } = setUp()
  const first = asker.ask('hover', { position })
  const second = asker.ask('definition', { position })
  expect(posted.map(({ ask }) => ask.kind)).toEqual(['hover', 'definition'])
  asker.answered({ type: 'answer', id: posted[1]!.id, answer: null })
  asker.answered({ type: 'answer', id: posted[0]!.id, answer: { contents: ['one'] } })
  expect(await first).toEqual({ contents: ['one'] })
  expect(await second).toBeNull()
  expect(vi.getTimerCount()).toBe(0)
})

test("an error in the extension is the request's", async () => {
  const { posted, asker } = setUp()
  const asking = asker.ask('hover', { position })
  asker.answered({ type: 'failed', id: posted[0]!.id, problem: 'Oh no' })
  await expect(asking).rejects.toThrow('Oh no')
})

test('a request with no answer ends, and a late answer is ignored', async () => {
  const { posted, asker } = setUp()
  const ended = expect(asker.ask('rename', { position, name: 'a' })).rejects.toThrow(NoAnswer)
  await vi.advanceTimersByTimeAsync(ANSWER_WAIT_MS)
  await ended
  asker.answered({ type: 'answer', id: posted[0]!.id, answer: { edits: [] } })
})

test('waiting for something else ends too', async () => {
  const ended = expect(inTime(new Promise(() => {}), 100)).rejects.toThrow(NoAnswer)
  await vi.advanceTimersByTimeAsync(100)
  await ended
  expect(await inTime(Promise.resolve(1))).toBe(1)
})
