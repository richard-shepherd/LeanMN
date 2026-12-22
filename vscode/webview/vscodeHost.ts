/** The page's host inside VS Code: the file is VS Code's document, reached through messages to our extension. */
import type { EditorHost, Page, PageFile } from '../../src/editor/host.ts'
import { isCommandKey } from '../../src/editor/math.ts'
import { lineCommandOf } from '../../src/editor/lineCommands.ts'
import { isToggleInfoview } from '../src/keys.ts'
import type { FromPage, ToPage } from '../src/messages.ts'
import { offsetsIn, positionIn } from '../src/positions.ts'
import { Asker, NoAnswer, inTime } from './asker.ts'
import { DocumentSync, isAfterEndSpace } from './documentSync.ts'

/** Lean's feedback, which is for a version of the document. */
type Feedback = ToPage & { type: 'diagnostics' | 'progress' | 'gutter' | 'unsolvedGoals' }

/** Given to webview pages by VS Code. Can only be called once. */
declare function acquireVsCodeApi(): { postMessage(message: unknown): void }

export function vscodeHost(): EditorHost {
  const vscode = acquireVsCodeApi()
  const post = (message: FromPage) => vscode.postMessage(message)
  let page: Page
  let opened: { file: PageFile; sync: DocumentSync } | undefined

  window.addEventListener('error', (event) => post({ type: 'error', message: String(event.error ?? event.message) }))
  window.addEventListener('unhandledrejection', (event) => post({ type: 'error', message: String(event.reason) }))
  // Something the page needs, such as a font, was blocked by the security policy set in extension.ts.
  document.addEventListener('securitypolicyviolation', (event) =>
    post({ type: 'error', message: `Blocked by the security policy (${event.violatedDirective}): ${event.blockedURI}` }),
  )

  // VS Code's webview passes every key on to VS Code, which runs whatever command the key is bound to
  // there as well: Ctrl+Z would undo twice. So keys the page has dealt with go no further. Undo and redo
  // are always the page's. The keys of the page's own commands, such as Ctrl+M, are bound in VS Code, which
  // runs them with a `run` message, unless they finish one of its chords, such as Ctrl+K Ctrl+M. So are the
  // line commands' keys, such as Shift+Alt+↓ (`lineCommands.ts`).
  document.addEventListener('keydown', (event) => {
    if (isCommandKey(event) || lineCommandOf(event)) return
    if (event.defaultPrevented || isUndoOrRedo(event)) {
      event.preventDefault()
      event.stopPropagation()
    }
  })
  // Alt is held back from VS Code until it's released. VS Code takes Alt pressed and released with no other key
  // between as moving to its menu bar, and the Alt of Alt+Tab reached it as pressed, and then as released on
  // coming back to the window, which left the keyboard in the File menu. So Alt goes on only once it has been
  // pressed and released here on its own: its keydown then, just before its keyup. VS Code's webview passes keys
  // on from the window, so stopping them at the document leaves the page's own handlers seeing them.
  let heldAlt: KeyboardEvent | undefined
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Alt' || !event.isTrusted) return void (heldAlt = undefined)
    heldAlt = event.ctrlKey || event.shiftKey || event.metaKey ? undefined : event
    event.stopPropagation()
  })
  document.addEventListener('keyup', (event) => {
    if (event.key !== 'Alt') return
    if (!heldAlt || !document.hasFocus()) event.stopPropagation()
    else window.dispatchEvent(new KeyboardEvent('keydown', heldAlt))
    heldAlt = undefined
  })
  window.addEventListener('blur', () => (heldAlt = undefined))
  // The infoview's key, caught before the editor and math fields see it. The Lean extension binds the same
  // key to its own infoview, and its binding can win in VS Code, so it's done here, and goes no further.
  document.addEventListener(
    'keydown',
    (event) => {
      if (!isToggleInfoview(event)) return
      event.preventDefault()
      event.stopPropagation()
      post({ type: 'toggleInfoview' })
    },
    { capture: true },
  )

  /** Says what's shown, once it's drawn. Fonts only start loading when the text is laid out, after a frame. */
  let reporting = false
  async function reportShown() {
    if (reporting) return
    reporting = true
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    await document.fonts.ready
    reporting = false
    for (const font of document.fonts) {
      if (font.status === 'error') post({ type: 'error', message: `Couldn't load the font ${font.family} (${font.style}, ${font.weight})` })
    }
    if (opened) post({ type: 'shown', text: page.textOf(opened.file) })
  }

  /**
   * Lean's latest feedback of each kind that hasn't been passed on yet. It can be for a version the
   * page hasn't heard of yet, as when it comes just before the `applied` for the page's own edit.
   */
  const feedback: { [K in Feedback['type']]?: Feedback & { type: K } } = {}

  function passOnFeedback() {
    if (!opened) return
    const { file, sync } = opened
    for (const message of Object.values(feedback)) {
      const base = sync.textAt(message.version)
      // Feedback on an older version is out of date, and newer feedback will follow.
      if (base !== undefined || message.version < sync.version) delete feedback[message.type]
      if (base === undefined) continue
      if (message.type === 'diagnostics') page.setDiagnostics(file, base, message.diagnostics)
      else if (message.type === 'progress') page.setProgress(file, base, message.progress)
      else if (message.type === 'gutter') page.setGutter(file, base, message.marks)
      else page.setUnsolvedGoals(file, base, message.lines)
    }
  }

  const asker = new Asker(post)
  /** For a request that can do without its answer: logs what went wrong, and gives `null`. */
  const orNull = (e: unknown) => {
    post({ type: 'log', message: String(e) })
    return null
  }

  function receive(message: ToPage) {
    if (message.type === 'text') {
      const { name, version, text, readOnly } = message
      if (!opened) {
        const file = { name, text, readOnly }
        const sync = new DocumentSync(version, text, {
          getText: () => page.textOf(file),
          setText(newText) {
            page.beforeReload(file, newText)
            page.setText(file, newText)
          },
          send: (edit) => post({ type: 'edit', ...edit }),
        })
        opened = { file, sync }
        page.show(file)
      } else opened.sync.received(version, text)
    } else if (message.type === 'applied') opened?.sync.applied(message.version)
    else if (message.type === 'rejected') opened?.sync.rejected(message.version, message.text)
    else if (message.type === 'diagnostics') feedback.diagnostics = message
    else if (message.type === 'progress') feedback.progress = message
    else if (message.type === 'gutter') feedback.gutter = message
    else if (message.type === 'unsolvedGoals') feedback.unsolvedGoals = message
    else if (message.type === 'gutterLook') page.setGutterLook(message.look)
    else if (message.type === 'look') page.setLook(message.look)
    else if (message.type === 'lineNumbers') page.setLineNumbers(message.look)
    else if (message.type === 'answer' || message.type === 'failed') return asker.answered(message)
    else if (message.type === 'suggestionDetailsShown') return page.setSuggestionDetails(message.isShown)
    else if (message.type === 'focus') return page.focus()
    else if (message.type === 'select') {
      if (!opened) return
      const offsetOf = offsetsIn(page.textOf(opened.file))
      return page.select(opened.file, offsetOf(message.from), offsetOf(message.to), message.isCentred)
    } else if (message.type === 'restore') {
      if (!opened) return
      const offsetOf = offsetsIn(page.textOf(opened.file))
      return page.restore(opened.file, offsetOf(message.from), offsetOf(message.to), message.top)
    } else if (message.type === 'run') return page.run(message.command)
    passOnFeedback()
    void reportShown()
  }

  return {
    editable: true,
    bindsKeys: true,
    start(started) {
      page = started
      window.addEventListener('message', (event: MessageEvent<ToPage>) => receive(event.data))
      post({ type: 'ready' })
    },
    edited(file) {
      if (file !== opened?.file) return
      opened.sync.edited()
      void reportShown()
    },
    async hover(file, pos) {
      if (file !== opened?.file) return null
      const hover = await asker.ask('hover', { position: positionIn(page.textOf(file), pos) }).catch(orNull)
      if (!hover) return null
      const { contents, range } = hover
      const offsetOf = offsetsIn(page.textOf(file))
      return { contents, from: range ? offsetOf(range.start) : pos, to: range ? offsetOf(range.end) : pos }
    },
    async goToDefinition(file, pos) {
      if (file !== opened?.file) return null
      const range = await asker.ask('definition', { position: positionIn(page.textOf(file), pos) }).catch(orNull)
      if (!range) return null
      const offsetOf = offsetsIn(page.textOf(file))
      return { from: offsetOf(range.start), to: offsetOf(range.end) }
    },
    async prepareRename(file, pos) {
      if (file !== opened?.file) return { problem: '' }
      const position = positionIn(page.textOf(file), pos)
      // Lean answers for the document, so it needs what's just been typed.
      if (!(await inTime(opened.sync.settled()))) return { problem: CANNOT_EDIT }
      const target = await asker.ask('prepareRename', { position })
      if ('problem' in target) return target
      const offsetOf = offsetsIn(page.textOf(file))
      return { from: offsetOf(target.range.start), to: offsetOf(target.range.end) }
    },
    async rename(file, pos, name) {
      if (file !== opened?.file) return { problem: '' }
      const { sync } = opened
      const text = page.textOf(file)
      if (!(await inTime(sync.settled()))) return { problem: CANNOT_EDIT }
      const renamed = await asker.ask('rename', { position: positionIn(text, pos), name })
      if ('problem' in renamed) return renamed
      const { others } = renamed
      const offsetOf = offsetsIn(text)
      const edits = renamed.edits.map(({ range, insert }) => ({ from: offsetOf(range.start), to: offsetOf(range.end), insert }))
      if (others === undefined) return { edits }
      return {
        edits,
        async changeOthers() {
          // Not until the document has this file's changes, as it may not be possible to edit it.
          const hasEdits = await inTime(sync.settled()).catch(() => false)
          if (!hasEdits) return { problem: CANNOT_EDIT }
          try {
            return (await asker.ask('renameOthers', { others })) ?? undefined
          } catch (e) {
            // With no answer in time, they may have been changed, or may yet be.
            return { problem: e instanceof Error ? e.message : String(e), isUnknown: e instanceof NoAnswer }
          }
        },
      }
    },
    async suggest(file, pos) {
      if (file !== opened?.file) return null
      const { sync } = opened
      const text = page.textOf(file)
      const position = positionIn(text, pos)
      const needsSpace = isAfterEndSpace(text, pos)
      if (needsSpace) sync.sendAsTyped(true)
      try {
        // Lean answers for the document, so it needs what's just been typed.
        if (!(await inTime(sync.settled()))) return null
        const { list, ...suggestions } = await asker.ask('suggest', { position })
        return { ...suggestions, detailsOf: (index) => asker.ask('suggestionDetails', { list, index }) }
      } catch (e) {
        return orNull(e)
      } finally {
        if (needsSpace) sync.sendAsTyped(false)
      }
    },
    async hasQuickFixes(file, from, to) {
      if (file !== opened?.file) return false
      const text = page.textOf(file)
      const range = { start: positionIn(text, from), end: positionIn(text, to) }
      if (!(await inTime(opened.sync.settled()))) return false
      return (await asker.ask('hasQuickFixes', { range }).catch(orNull)) ?? false
    },
    async quickFixes(file, from, to) {
      if (file !== opened?.file) return { titles: [], apply: async () => undefined }
      const text = page.textOf(file)
      const range = { start: positionIn(text, from), end: positionIn(text, to) }
      // Lean answers for the document, so it needs what's just been typed.
      if (!(await inTime(opened.sync.settled()))) throw new Error(CANNOT_EDIT)
      const { list, titles } = await asker.ask('quickFixes', { range })
      return { titles, apply: async (index) => (await asker.ask('applyQuickFix', { list, index }))?.problem }
    },
    async uses(file, pos) {
      if (file !== opened?.file) return []
      const text = page.textOf(file)
      if (!(await inTime(opened.sync.settled()))) return []
      const uses = (await asker.ask('uses', { position: positionIn(text, pos) }).catch(orNull)) ?? []
      const offsetOf = offsetsIn(text)
      return uses.map(({ start, end }) => ({ from: offsetOf(start), to: offsetOf(end) }))
    },
    suggestionDetailsToggled: (isShown) => post({ type: 'suggestionDetailsToggled', isShown }),
    navigate: (direction) => post({ type: 'navigate', direction }),
    scrolled(file, top) {
      if (file === opened?.file) post({ type: 'scrolled', top })
    },
    log: (message) => post({ type: 'log', message }),
    selectionChanged(file, { anchor, head, math }) {
      if (file !== opened?.file) return
      // Lines are the same in the document, which may only differ in spaces at the ends of lines.
      const text = page.textOf(file)
      const at = (pos: number) => positionIn(text, pos)
      post({ type: 'selection', anchor: at(anchor), head: at(head), ...(math && { math: { from: at(math.from), to: at(math.to) } }) })
    },
  }
}

const CANNOT_EDIT = "VS Code can't edit this file."

const isUndoOrRedo = (event: KeyboardEvent) =>
  (event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())
