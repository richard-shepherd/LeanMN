import { expect, test } from 'vitest'
import { DocumentEdits } from '../vscode/src/documentEdits.ts'

/** A document whose edits do as `replace` says, and what's been sent to the page and told to the user. */
function setUp(replace: (make: () => void) => Promise<boolean>) {
  const document = { version: 1, text: 'a\n' }
  const sent: unknown[] = []
  const told: unknown[] = []
  const change = (text: string) => {
    document.text = text
    document.version++
    edits.changed()
  }
  const edits: DocumentEdits = new DocumentEdits({
    version: () => document.version,
    getText: () => document.text,
    replace: (text, from, to, insert) => replace(() => change(text.slice(0, from) + insert + text.slice(to))),
    sendText: () => void sent.push({ type: 'text', ...document }),
    send: (message) => void sent.push(message),
    cannotEdit: (reason) => void told.push(reason),
  })
  return { edits, sent, told, change }
}
const EDIT = { base: 1, from: 1, to: 1, insert: 'b' }

test("a change made just after the page's edit is told after it", async () => {
  const t = setUp(async (make) => {
    make()
    t.change('ab\nc\n')
    return true
  })
  await t.edits.apply(EDIT)
  expect(t.sent).toEqual([
    { type: 'applied', version: 2 },
    { type: 'text', version: 3, text: 'ab\nc\n' },
  ])
  expect(t.told).toEqual([])
})

test('an edit for an earlier version is refused, with the text now, and the user not told', async () => {
  const t = setUp(async () => true)
  await t.edits.apply({ ...EDIT, base: 0 })
  expect(t.sent).toEqual([{ type: 'rejected', version: 1, text: 'a\n' }])
  expect(t.told).toEqual([])
})

test("if VS Code won't make edits, or fails, each is answered, and the user told once until one is made", async () => {
  const error = new Error('no')
  const outcomes = [() => Promise.reject(error), async () => false, 'made', async () => false] as const
  let next = 0
  const t = setUp(async (make) => {
    const outcome = outcomes[next++]!
    if (outcome !== 'made') return outcome()
    make()
    return true
  })
  await t.edits.apply(EDIT)
  await t.edits.apply(EDIT)
  expect(t.sent).toEqual(Array(2).fill({ type: 'rejected', version: 1, text: 'a\n' }))
  expect(t.told).toEqual([error])
  await t.edits.apply(EDIT)
  await t.edits.apply({ ...EDIT, base: 2 })
  expect(t.sent.slice(2)).toEqual([
    { type: 'applied', version: 2 },
    { type: 'rejected', version: 2, text: 'ab\n' },
  ])
  expect(t.told).toEqual([error, undefined])
})
