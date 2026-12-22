/**
 * Both halves of the sync, the page's (`documentSync.ts`) and the extension's (`documentEdits.ts`), against random edits
 * on both sides, with every message taking its time. What VS Code does is modelled on how it's built: its main process
 * has the document, the extension hears of each change a little later, and an edit is refused if the document has
 * changed since the version the extension knew.
 */
import { describe, expect, test } from 'vitest'
import { tidy } from '../src/editor/tidy.ts'
import { DocumentEdits } from '../vscode/src/documentEdits.ts'
import { DocumentSync } from '../vscode/webview/documentSync.ts'

/** Random numbers that are the same each time for the same seed (mulberry32). */
function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

const LETTERS = ['a', 'b', '\n', ' ', '𝓝', '𝓤', '𝕜', 'é']
const isInsidePair = (text: string, at: number) => /[\uD800-\uDBFF]/.test(text[at - 1] ?? '') && /[\uDC00-\uDFFF]/.test(text[at] ?? '')

function setUp(start: string, random: () => number) {
  const below = (n: number) => Math.floor(random() * n)
  /** Messages on their way, in order for each of the ways they go. */
  const queues = {
    toPage: [] as (() => void)[],
    toExtension: [] as (() => void)[],
    toMain: [] as (() => void)[],
    fromMain: [] as (() => void)[],
  }
  /** The document in VS Code's main process, and as the extension knows it. */
  const main = { version: 1, text: start }
  let known = { ...main }
  let page = start
  let failures = 0

  const changeMain = (text: string) => {
    main.text = text
    main.version++
    const now = { ...main }
    queues.fromMain.push(() => {
      known = now
      edits.changed()
    })
  }
  const edits = new DocumentEdits({
    version: () => known.version,
    getText: () => known.text,
    cannotEdit: () => void failures++,
    replace: (_, from, to, insert) =>
      new Promise((resolve) => {
        const { version } = known
        queues.toMain.push(() => {
          const isMade = version === main.version
          if (isMade) {
            // As VS Code, which doesn't let a range cut a character in half.
            const start = isInsidePair(main.text, from) ? from - 1 : from
            const end = isInsidePair(main.text, to) ? to + 1 : to
            changeMain(main.text.slice(0, start) + insert + main.text.slice(end))
          }
          // It answers a moment later, by when the document may have changed again.
          queues.toMain.push(() => void queues.fromMain.push(() => resolve(isMade)))
        })
      }),
    sendText() {
      const { version, text } = known
      queues.toPage.push(() => sync.received(version, text))
    },
    send(message) {
      queues.toPage.push(() => (message.type === 'applied' ? sync.applied(message.version) : sync.rejected(message.version, message.text)))
    },
  })
  const sync = new DocumentSync(1, start, {
    getText: () => page,
    setText: (text) => void (page = text),
    send: (edit) => void queues.toExtension.push(() => void edits.apply(edit)),
  })

  /** Delivers the next message on one of the ways they go. Gives whether there was one. */
  async function deliver() {
    const waiting = Object.values(queues).filter((queue) => queue.length > 0)
    if (waiting.length === 0) return false
    waiting[below(waiting.length)]!.shift()!()
    // Lets what awaits the answer carry on.
    for (let i = 0; i < 5; i++) await Promise.resolve()
    return true
  }

  /** `text` with a random change, above or below the line `|` if `isTop` is given. Never cuts a character. */
  function changed(text: string, isTop?: boolean) {
    const chars = [...text]
    const middle = chars.indexOf('|')
    const [from, to] = isTop === undefined ? [0, chars.length] : isTop ? [0, middle - 1] : [middle + 2, chars.length]
    const at = from + below(to - from)
    const removed = random() < 0.4 ? Math.min(below(3), to - at) : 0
    chars.splice(at, removed, ...Array.from({ length: removed ? below(2) : 1 }, () => LETTERS[below(LETTERS.length)]!))
    return chars.join('')
  }

  return {
    main,
    get page() {
      return page
    },
    /** How many times the user was told that the document can't be edited. */
    get failures() {
      return failures
    },
    /** Edits and messages in a random order. */
    async run(isPageTop?: boolean) {
      for (let i = 0; i < 25; i++) {
        const what = below(8)
        if (what === 0) {
          page = changed(page, isPageTop)
          sync.edited()
        } else if (what === 1) changeMain(changed(main.text, isPageTop === undefined ? undefined : !isPageTop))
        else await deliver()
      }
    },
    /** Delivers every message left. Gives whether they came to an end. */
    async finish() {
      for (let i = 0; i < 500; i++) if (!(await deliver())) return true
      return false
    },
  }
}

const START = 'ab\n𝓝 b\nabc\n|\nab 𝓝\nabc\nb\n'
const RACES = 3000
const half = (text: string, isTop: boolean) => tidy(text.split('|')[isTop ? 0 : 1]!)

/** What went wrong in each race, by seed, so a failure shows how many there are, and which to look at. */
async function problems(race: (seed: number) => Promise<string | undefined>) {
  const found: string[] = []
  for (let seed = 0; seed < RACES; seed++) {
    const problem = await race(seed)
    if (problem) found.push(`${seed}: ${problem}`)
  }
  return { count: found.length, first: found.slice(0, 5) }
}
const NONE = { count: 0, first: [] }

describe('edits in the page and elsewhere at once', () => {
  test('in different places, none is lost', async () => {
    const found = await problems(async (seed) => {
      const t = setUp(START, randomFrom(seed))
      const isPageTop = seed % 2 === 0
      await t.run(isPageTop)
      const typed = half(t.page, isPageTop)
      const changed = half(t.main.text, !isPageTop)
      if (!(await t.finish())) return 'the messages never end'
      if (t.failures > 0) return "it says the document can't be edited"
      if (half(t.main.text, isPageTop) !== typed) return "the page's edits are lost"
      if (half(t.main.text, !isPageTop) !== changed) return 'edits made elsewhere are lost'
      if (tidy(t.page) !== tidy(t.main.text)) return 'the page and the document differ'
      return undefined
    })
    expect(found).toEqual(NONE)
  })

  test('anywhere, the page and the document end the same, with no character broken', async () => {
    const found = await problems(async (seed) => {
      const t = setUp(START, randomFrom(seed))
      await t.run()
      if (!(await t.finish())) return 'the messages never end'
      if (tidy(t.page) !== tidy(t.main.text)) return 'the page and the document differ'
      if (/\p{Surrogate}/u.test(t.main.text)) return 'a character is broken'
      return undefined
    })
    expect(found).toEqual(NONE)
  })
})
