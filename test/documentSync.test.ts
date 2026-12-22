import { describe, expect, test } from 'vitest'
import { DocumentSync, isAfterEndSpace, rebase, type Change } from '../vscode/webview/documentSync.ts'

/** A page and a document, with the edits sent from one to the other held until `answer` is called. */
function setUp(text: string) {
  let page = text
  const sent: (Change & { base: number })[] = []
  let setTexts = 0
  const sync = new DocumentSync(1, text, {
    getText: () => page,
    setText(newText) {
      page = newText
      setTexts++
    },
    send: (edit) => sent.push(edit),
  })
  const document = { version: 1, text }
  return {
    sync,
    sent,
    document,
    get page() {
      return page
    },
    get setTexts() {
      return setTexts
    },
    /** Types in the page. */
    type(newText: string) {
      page = newText
      sync.edited()
    },
    /** The extension deals with the edits sent, as it would. */
    answer() {
      // A refused edit is only sent again on top of a newer version, so this ends.
      for (let edit; (edit = sent.shift()); ) {
        const { base, from, to, insert } = edit
        if (base !== document.version) sync.rejected(document.version, document.text)
        else {
          document.text = document.text.slice(0, from) + insert + document.text.slice(to)
          document.version++
          sync.applied(document.version)
        }
      }
    },
    /** A change made elsewhere. */
    change(newText: string) {
      document.text = newText
      document.version++
      sync.received(document.version, newText)
    },
  }
}

describe('DocumentSync', () => {
  test('says when the document has all the edits', async () => {
    const t = setUp('a\n')
    let isSettled = false
    t.type('ab\n')
    t.type('abc\n')
    const settled = t.sync.settled().then(() => (isSettled = true))
    await Promise.resolve()
    expect(isSettled).toBe(false)
    t.answer()
    await settled
    expect(t.document.text).toBe('abc\n')
    await t.sync.settled()
  })

  test('sends spaces at the ends of lines while asked to, then takes them out', async () => {
    const t = setUp('a\n')
    t.type('a\n  \n')
    expect(t.sent).toEqual([])
    t.sync.sendAsTyped(true)
    t.answer()
    expect(t.document.text).toBe('a\n  \n')
    t.sync.sendAsTyped(false)
    t.answer()
    expect(t.document.text).toBe('a\n')
    expect(t.page).toBe('a\n  \n')
  })

  test("leaves the file's own spaces alone when nothing was typed", () => {
    const t = setUp('a  \n')
    t.sync.sendAsTyped(true)
    t.sync.sendAsTyped(false)
    expect(t.sent).toEqual([])
  })

  test("knows the document's text at the version last heard of, for placing Lean's feedback", () => {
    const t = setUp('a\n')
    expect(t.sync.textAt(1)).toBe('a\n')
    t.type('ab\n')
    // The edit is on its way, so the version it gives isn't known yet.
    expect(t.sync.textAt(2)).toBeUndefined()
    t.answer()
    expect(t.sync.version).toBe(2)
    expect(t.sync.textAt(2)).toBe('ab\n')
    expect(t.sync.textAt(1)).toBeUndefined()
  })

  test('sends each edit as a small change', () => {
    const t = setUp('a = b\nc\n')
    t.type('a = bx\nc\n')
    expect(t.sent).toEqual([{ from: 5, to: 5, insert: 'x', base: 1 }])
    t.answer()
    expect(t.document).toEqual({ version: 2, text: 'a = bx\nc\n' })
  })

  test('sends one edit at a time, and then what was typed meanwhile', () => {
    const t = setUp('a\n')
    t.type('ab\n')
    t.type('abc\n')
    expect(t.sent).toHaveLength(1)
    t.answer()
    expect(t.document.text).toBe('abc\n')
  })

  test("doesn't send what's only in the page: spaces at the ends of lines, and blank lines at the end", () => {
    const t = setUp('a\n')
    t.type('a \n')
    t.type('a \n\n\n')
    expect(t.sent).toEqual([])
    t.type('a b\n\n\n')
    t.answer()
    expect(t.document.text).toBe('a b\n')
    expect(t.page).toBe('a b\n\n\n')
  })

  test("doesn't change an untidy file until it's edited", () => {
    const t = setUp('a  \nb')
    t.sync.edited()
    expect(t.sent).toEqual([])
    t.type('a  \nbc')
    t.answer()
    expect(t.document.text).toBe('a\nbc\n')
  })

  test('takes in changes made elsewhere', () => {
    const t = setUp('a\nb\n')
    t.change('a\nb\nc\n')
    expect(t.page).toBe('a\nb\nc\n')
    expect(t.sent).toEqual([])
  })

  test('keeps spaces typed in the page when a change comes in elsewhere', () => {
    const t = setUp('a\nb\n')
    t.type('a\nb \n')
    t.change('z\nb\n')
    expect(t.page).toBe('z\nb \n')
    expect(t.sent).toEqual([])
  })

  test("doesn't send back our own edit", () => {
    const t = setUp('a\n')
    t.type('ab\n')
    t.answer()
    // The extension doesn't send the text after our own edit, but if it did, nothing would change.
    t.sync.received(2, 'ab\n')
    expect(t.setTexts).toBe(0)
    expect(t.sent).toEqual([])
  })

  test('an edit refused because of a change elsewhere is made again on top of it', () => {
    const t = setUp('first\nsecond\n')
    t.type('first\nsecond!\n')
    // The change arrives before the edit does.
    t.document.text = 'FIRST\nsecond\n'
    t.document.version++
    t.answer()
    expect(t.page).toBe('FIRST\nsecond!\n')
    expect(t.document.text).toBe('FIRST\nsecond!\n')
  })

  test('the same, when the change elsewhere reaches the page before the refusal, as it does in VS Code', () => {
    const t = setUp('first\nsecond\n')
    t.type('first\nsecond!\n')
    t.change('FIRST\nsecond\n')
    expect(t.page).toBe('FIRST\nsecond!\n')
    t.answer()
    expect(t.document.text).toBe('FIRST\nsecond!\n')
  })

  test("an edit VS Code can't make isn't sent again until the next one, and nothing waits for ever", async () => {
    const t = setUp('a\n')
    t.type('ab\n')
    const settled = t.sync.settled()
    t.sent.length = 0
    t.sync.rejected(1, 'a\n')
    expect(await settled).toBe(false)
    expect(t.sent).toEqual([])
    t.type('abc\n')
    t.answer()
    expect(t.document.text).toBe('abc\n')
    expect(await t.sync.settled()).toBe(true)
  })

  test('sends nothing while a new version is being put in the page, as an open math field can be saved then', () => {
    let page = 'a\nb\n'
    const sent: Change[] = []
    const sync: DocumentSync = new DocumentSync(1, page, {
      getText: () => page,
      setText(text) {
        sync.edited()
        page = text
      },
      send: (edit) => sent.push(edit),
    })
    sync.received(2, 'a\nc\n')
    expect(page).toBe('a\nc\n')
    expect(sent).toEqual([])
  })

  test('a change that already has our edit in it', () => {
    const t = setUp('a\nb\n')
    t.type('ax\nb\n')
    t.sent.length = 0
    // Our edit, then another one, told in the wrong order, which the extension avoids as it can lose later edits.
    t.document.text = 'ax\nb\nc\n'
    t.document.version = 3
    t.sync.received(3, t.document.text)
    t.sync.applied(2)
    expect(t.page).toBe('ax\nb\nc\n')
    expect(t.sent).toEqual([])
  })
})

describe('rebase', () => {
  test('edits in different places both stay', () => {
    expect(rebase('abc', 'aXbc', 'abcY')).toBe('aXbcY')
    expect(rebase('abc', 'abcY', 'aXXbc')).toBe('aXXbcY')
  })

  test('theirs wins where they overlap', () => {
    expect(rebase('abc', 'aXc', 'aYc')).toBe('aYc')
  })
})

test('Lean needs the space before the cursor if it ends the line', () => {
  const at = (marked: string) => isAfterEndSpace(marked.replace('@', ''), marked.indexOf('@'))
  for (const text of ['a\n  @\nb', '  · @\n  · b', '  · @  \nb', '| inl h => @', 'by\t@\n']) expect(at(text), text).toBe(true)
  for (const text of ['@', 'a\n@\n', '  ·@\n', '  ·@ \n', '  · @simp\n', '  · @ -- why\n']) expect(at(text), text).toBe(false)
})
