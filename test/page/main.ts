/**
 * The page for the browser tests (`test/browser.test.ts`): the editor with a stand-in host whose
 * document is kept in memory. It's synced as in VS Code, with `DocumentSync` and `DocumentEdits`, so it gets the text
 * tidied, and only when there are edits. The tests reach it through `window.testHost`.
 */
import type { EditorHost, LineNumbersLook, Page, PageFile } from '../../src/editor/host.ts'
import { startPage } from '../../src/editor/page.ts'
import { DocumentEdits } from '../../vscode/src/documentEdits.ts'
import { DocumentSync } from '../../vscode/webview/documentSync.ts'

export interface TestHost {
  /** Shows a new file with this text, which the page can't edit if `readOnly`. */
  open(text: string, readOnly?: boolean): void
  /** The document's text, as VS Code would have it. */
  document(): string
  /** How many edits the page has made to the document. */
  edits(): number
  /** A change to the document made elsewhere. */
  change(text: string): void
  /**
   * What the page asked the host to do that VS Code would do: show a definition in another file (any name
   * not defined in this file by `theorem`, `lemma` or `def`), and go back or forward in its history.
   */
  asked(): string[]
  /** How the line numbers look, as from the settings. */
  setLineNumbers(look: LineNumbersLook): void
  /** Holds back suggestions, which can take a while with Mathlib, until it's called with `false`. */
  holdSuggestions(isHeld: boolean): void
  /**
   * How renaming goes: held back until it's called again without `isHeld`, with changes that can't be made (`isBroken`),
   * or with this problem in changing the other files.
   */
  setRenaming(how: { isHeld?: boolean; isBroken?: boolean; othersProblem?: string }): void
  /** What the page has logged. */
  logged(): string[]
}

declare global {
  interface Window {
    testHost: TestHost
  }
}

let page: Page
let opened: { file: PageFile; sync: DocumentSync; edits: DocumentEdits; document: { version: number; text: string } } | undefined
let edits = 0
const asked: string[] = []
const logged: string[] = []
let areSuggestionsHeld = false
let renamingHow: Parameters<TestHost['setRenaming']>[0] = {}

/** The name at `pos` in `text`, if any. */
function nameAt(text: string, pos: number): string | undefined {
  for (const match of text.matchAll(/[\p{L}_][\p{L}\p{N}_.']*/gu)) {
    if (match.index <= pos && pos <= match.index + match[0].length) return match[0]
  }
  return undefined
}

/** Suggested whatever is typed, as Lean does not narrow them much either. 23 is a theorem, and 14 a tactic. */
const SUGGESTED: [string, number][] = [
  ['Nat.add_comm', 23],
  ['add_left_comm', 23],
  ['add_comm', 23],
  ['simp', 14],
  ['simp_all', 14],
  ['rfl', 14],
  ['mul_comm', 23],
]

const host: EditorHost = {
  editable: true,
  start(started) {
    page = started
  },
  edited(file) {
    if (file === opened?.file) opened.sync.edited()
  },
  // Stands in for Lean, a moment later.
  async goToDefinition(file, pos) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    const text = page.textOf(file)
    const name = nameAt(text, pos)
    if (!name) return null
    const definition = new RegExp(`\\b(?:theorem|lemma|def) (${name.replaceAll('.', '\\.')})\\b`).exec(text)
    if (definition) {
      const to = definition.index + definition[0].length
      return { from: to - name.length, to }
    }
    asked.push(`definition of ${name}`)
    return null
  },
  // Every whole use of the name in the file, whatever it means. `trivial` stands for a library's name.
  async prepareRename(file, pos) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    const text = page.textOf(file)
    const name = nameAt(text, pos)
    if (!name) return { problem: '' }
    if (name === 'trivial') return { problem: "It's in a library." }
    const { index } = [...text.matchAll(/[\p{L}_][\p{L}\p{N}_.']*/gu)].find((match) => pos <= match.index + match[0].length)!
    return { from: index, to: index + name.length }
  },
  async rename(file, pos, name) {
    const text = page.textOf(file)
    asked.push('rename')
    do await new Promise((resolve) => setTimeout(resolve, 10))
    while (renamingHow.isHeld)
    if (/\s/.test(name)) return { problem: `${name} can't be a name.` }
    const old = nameAt(text, pos)
    asked.push(`rename ${old} to ${name}`)
    const uses = [...text.matchAll(/[\p{L}_][\p{L}\p{N}_.']*/gu)].filter((match) => match[0] === old)
    const beyond = renamingHow.isBroken ? text.length : 0
    return {
      edits: uses.map(({ index }) => ({ from: index + beyond, to: index + beyond + old!.length, insert: name })),
      async changeOthers() {
        await new Promise((resolve) => setTimeout(resolve, 10))
        if (renamingHow.othersProblem) return { problem: renamingHow.othersProblem }
        asked.push('other files renamed')
        return undefined
      },
    }
  },
  async suggest(file, pos) {
    do await new Promise((resolve) => setTimeout(resolve, 10))
    while (areSuggestionsHeld)
    asked.push(`suggestions at ${pos}`)
    if (page.textOf(file) !== opened?.document.text) asked.push('too early')
    return {
      names: SUGGESTED.map(([name]) => name),
      kinds: SUGGESTED.map(([, kind]) => kind),
      isIncomplete: false,
      async detailsOf(index) {
        const [name] = SUGGESTED[index]!
        if (name === 'rfl') return {}
        // As long as some of Mathlib's.
        const documentation = name === 'simp_all' ? 'Simplifies **everything**.\n\n'.repeat(60) : `About \`${name}\`. <b>not bold</b>`
        return { type: `type of\n  ${name}`, documentation }
      },
    }
  },
  suggestionDetailsToggled: (isShown) => void asked.push(`details ${isShown ? 'shown' : 'hidden'}`),
  navigate: (direction) => void asked.push(direction),
  log: (message) => void logged.push(message),
}

window.testHost = {
  open(text, readOnly = false) {
    const file = { name: 'Test.lean', text, readOnly }
    const document = { version: 1, text }
    const sync = new DocumentSync(document.version, text, {
      getText: () => page.textOf(file),
      setText(newText) {
        page.beforeReload(file, newText)
        page.setText(file, newText)
      },
      // Made a moment later, as VS Code's answer would be.
      send: (edit) => void setTimeout(() => void documentEdits.apply(edit)),
    })
    const documentEdits = new DocumentEdits({
      version: () => document.version,
      getText: () => document.text,
      async replace(text, from, to, insert) {
        document.text = text.slice(0, from) + insert + text.slice(to)
        document.version++
        edits++
        documentEdits.changed()
        return true
      },
      sendText: () => sync.received(document.version, document.text),
      send: (message) => (message.type === 'applied' ? sync.applied(message.version) : sync.rejected(message.version, message.text)),
      cannotEdit: (reason) => void logged.push(`can't edit: ${String(reason)}`),
    })
    opened = { file, sync, edits: documentEdits, document }
    page.show(file)
  },
  document: () => opened?.document.text ?? '',
  asked: () => asked,
  holdSuggestions: (isHeld) => void (areSuggestionsHeld = isHeld),
  setRenaming: (how) => void (renamingHow = how),
  edits: () => edits,
  change(text) {
    if (!opened) return
    opened.document.text = text
    opened.document.version++
    opened.edits.changed()
  },
  setLineNumbers: (look) => page.setLineNumbers(look),
  logged: () => logged,
}

startPage(host)
