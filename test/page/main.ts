/**
 * The page for the browser tests (`test/browser.test.ts`): the editor with a stand-in host whose
 * document is kept in memory. It's synced as in VS Code, with `DocumentSync` and `DocumentEdits`, so it gets the text
 * tidied, and only when there are edits. The tests reach it through `window.testHost`.
 */
import type { EditorHost, EditorLook, LineNumbersLook, Page, PageFile } from '../../src/editor/host.ts'
import { startPage } from '../../src/editor/page.ts'
import { renderMath } from '../../src/ui/math.ts'
import { markedSymbols } from '../../src/ui/mathSymbols.ts'
import { noteSlowMoments } from '../../src/ui/slowMoments.ts'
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
  /** How the math and the text look, as from the settings, with the defaults for what's left out. */
  setLook(look: Partial<EditorLook>): void
  /** Holds back suggestions, which can take a while with Mathlib, until it's called with `false`. */
  holdSuggestions(isHeld: boolean): void
  /**
   * How renaming goes: held back until it's called again without `isHeld`, with changes that can't be made (`isBroken`),
   * or with this problem in changing the other files.
   */
  setRenaming(how: { isHeld?: boolean; isBroken?: boolean; othersProblem?: string }): void
  /**
   * How quick fixes go: held back until it's called again without `isHeld`, with a `problem` in making them. There are two
   * for any line with `simp?`.
   */
  setFixing(how: { isHeld?: boolean; problem?: string }): void
  /** Lean's only message: an info about `about`, which is in the text once. */
  setMessage(about: string, message: string): void
  /** Lean's hover info for any name, or for the number or symbol right after the position: `documentation`, after `delay` ms. None until this is called. */
  setHover(documentation: string, delay: number): void
  /** How many times Lean's hover info has been asked for. */
  hovers(): number
  /** The offsets that marked LaTeX gives for the symbols of the same math drawn without marks, or `null` if they don't match. */
  offsets(latex: string, markedLatex: string): (number | null)[] | null
  /** The slow moments noted, which there may be some of in any test. */
  slow(): string[]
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
let hovers = 0
const asked: string[] = []
const logged: string[] = []
let areSuggestionsHeld = false
let fixingHow: Parameters<TestHost['setFixing']>[0] = {}
let renamingHow: Parameters<TestHost['setRenaming']>[0] = {}
let hovering: { documentation: string; delay: number } | undefined

/** The name at `pos` in `text`, if any. */
function nameAt(text: string, pos: number): string | undefined {
  for (const match of text.matchAll(/[\p{L}_][\p{L}\p{N}_.'₀-₉]*/gu)) {
    if (match.index <= pos && pos <= match.index + match[0].length) return match[0]
  }
  return undefined
}

/** Where `simp?` is on the line at `pos`, if it is. */
function fixAt(text: string, pos: number): number | undefined {
  const start = text.lastIndexOf('\n', pos - 1) + 1
  const at = text.slice(start).split('\n')[0]!.indexOf('simp?')
  return at < 0 ? undefined : start + at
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
  async hover(file, pos) {
    hovers++
    if (!hovering) return null
    const { documentation, delay } = hovering
    const text = page.textOf(file)
    await new Promise((resolve) => setTimeout(resolve, delay))
    const symbol = /^(?:\d+|[^\p{L}_.\s])/u.exec(text.slice(pos))?.[0]
    if (symbol) return { contents: [documentation], from: pos, to: pos + symbol.length }
    const name = nameAt(text, pos)
    if (!name) return null
    const from = text.lastIndexOf(name, pos)
    return { contents: [documentation], from, to: from + name.length }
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
  async hasQuickFixes(file, from) {
    return fixAt(page.textOf(file), from) !== undefined
  },
  async quickFixes(file, from) {
    asked.push(`quick fixes at ${from}`)
    do await new Promise((resolve) => setTimeout(resolve, 10))
    while (fixingHow.isHeld)
    const at = fixAt(page.textOf(file), from)
    if (at === undefined) return { titles: [], apply: async () => undefined }
    return {
      titles: ['Try this: simp only [h]', 'Try this: rfl'],
      async apply(index) {
        if (fixingHow.problem) return fixingHow.problem
        const { text } = opened!.document
        window.testHost.change(text.slice(0, at) + ['simp only [h]', 'rfl'][index] + text.slice(at + 'simp?'.length))
        return undefined
      },
    }
  },
  // Every whole use of the name in code after `example`, up to the next, so that two can have the same variables.
  async uses(file, pos) {
    const text = page.textOf(file)
    const name = nameAt(text, pos)
    const start = Math.max(0, text.lastIndexOf('example', pos))
    const next = text.indexOf('example', pos + 1)
    return [...text.matchAll(/[\p{L}_][\p{L}\p{N}_.'₀-₉]*/gu)]
      .filter((match) => match[0] === name && match.index >= start && (next < 0 || match.index < next))
      .map(({ index }) => ({ from: index, to: index + name!.length }))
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
  setFixing: (how) => void (fixingHow = how),
  setMessage(about, message) {
    const { file, document } = opened!
    const from = document.text.indexOf(about)
    page.setDiagnostics(file, document.text, [{ from, to: from + about.length, severity: 'info', message }])
  },
  hovers: () => hovers,
  setHover: (documentation, delay) => void (hovering = { documentation, delay }),
  setRenaming: (how) => void (renamingHow = how),
  edits: () => edits,
  change(text) {
    if (!opened) return
    opened.document.text = text
    opened.document.version++
    opened.edits.changed()
  },
  setLineNumbers: (look) => page.setLineNumbers(look),
  setLook: (look) =>
    page.setLook({ mathSize: 1.1, mathThickness: 0.01, usesShading: 0.5, colours: {}, drawsCommentMath: true, showsPreview: true, dimsTactics: false, ...look }),
  offsets: (latex, markedLatex) => markedSymbols(renderMath(latex, 'span'), markedLatex)?.map(({ at }) => (Number.isNaN(at) ? null : at)) ?? null,
  slow: () => slow,
  logged: () => logged,
}

const slow: string[] = []
noteSlowMoments((message) => void slow.push(message))
startPage(host)
