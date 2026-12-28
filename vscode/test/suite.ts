/**
 * Tests run inside VS Code by `run.ts`, in a workspace holding a copy of a fixture as `Test.lean`.
 * VS Code calls `run`, and a thrown error means a failure.
 */
import * as assert from 'node:assert/strict'
import type { Browser, Frame, Page } from 'playwright-core'
import * as vscode from 'vscode'
import { VIEW_TYPE, type TestApi } from '../src/extension.ts'

const tests: { name: string; fn: () => Promise<void> }[] = []
const test = (name: string, fn: () => Promise<void>) => tests.push({ name, fn })

/** Waits for `get` to give a value that `accept` accepts, and returns it. */
async function waitFor<T>(what: string, get: () => T | undefined | Promise<T | undefined>, accept: (value: T) => boolean = () => true): Promise<T> {
  const deadline = Date.now() + 20_000
  for (;;) {
    const value = await get()
    if (value !== undefined && accept(value)) return value
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}. Last value: ${JSON.stringify(value)}`)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

const lf = (text: string) => text.replaceAll('\r\n', '\n')

let api: TestApi
let uri: vscode.Uri
let browser: Browser | undefined
/** VS Code's window, as Chromium sees it. */
let workbench: Page

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const documentOf = () => vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())!
const documentText = () => lf(documentOf().getText())
const documentIs = (text: string) => waitFor(`the document to be ${JSON.stringify(text)}`, documentText, (t) => t === text)

/**
 * Our editor's page, inside its webview. It's reached through Chromium's debugging protocol, as
 * Playwright, so that keys are pressed as a person would press them, and go through VS Code's handling.
 */
async function editor(): Promise<Frame> {
  if (!browser) {
    const { chromium } = await import('playwright-core')
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.LEAN_MN_DEBUG_PORT}`)
    workbench = browser.contexts()[0]!.pages()[0]!
  }
  return waitFor('the page in the webview', async () => {
    for (const frame of workbench.frames()) {
      if (!frame.isDetached() && (await frame.locator('.cm-content').count().catch(() => 0)) > 0) return frame
    }
    return undefined
  })
}
const press = (key: string) => workbench.keyboard.press(key)
async function type(text: string) {
  for (const c of text) {
    await workbench.keyboard.type(c)
    await pause(10)
  }
}

/** Replaces the whole document, as a change made elsewhere, and waits for the page to show it. */
async function setDocument(text: string) {
  const document = documentOf()
  const edit = new vscode.WorkspaceEdit()
  edit.replace(uri, new vscode.Range(new vscode.Position(0, 0), document.positionAt(document.getText().length)), text)
  assert.ok(await vscode.workspace.applyEdit(edit))
  await waitFor('the page to show the new text', () => api.shown(uri), (shown) => shown === text)
}

const START = `-- A comment
example {x y : ℝ} (h : x = 2) : x = 1 := by
  simp
`

test('the editor opens a Lean file and shows its text', async () => {
  const original = new TextDecoder().decode(await vscode.workspace.fs.readFile(uri))
  await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE)
  const shown = await waitFor('the page to show the file', () => api.shown(uri))
  assert.equal(lf(shown), lf(original))
  // It opens by itself, and the tests that type wait for it, so it doesn't open while they do.
  await waitFor('the infoview to open', () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).some((t) => t.input instanceof vscode.TabInputWebview), (isOpen) => isOpen)
})

test('changes made elsewhere reach the page', async () => {
  const edit = new vscode.WorkspaceEdit()
  edit.insert(uri, new vscode.Position(0, 0), '-- Added by the test\n')
  assert.ok(await vscode.workspace.applyEdit(edit))
  await waitFor('the change to reach the page', () => api.shown(uri), (text) => text.startsWith('-- Added by the test\n'))
})

test('typing reaches the document', async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  await press('End')
  await type(' here')
  await documentIs(START.replace('comment', 'comment here'))
})

test('Ctrl+Z undoes once, in the page and the document, and Ctrl+Y redoes', async () => {
  const typed = START.replace('comment', 'comment here')
  await press('Control+Z')
  await documentIs(START)
  // VS Code would undo as well, if the key reached it.
  await pause(500)
  assert.equal(documentText(), START)
  await press('Control+Y')
  await documentIs(typed)
})

test("undo and redo from VS Code's menu change the document, and the page follows", async () => {
  // VS Code undoes the document itself, one edit from the page at a time, as an extension can't take
  // over its Undo command. The keys are the page's own (above). The command acts on the active editor,
  // and the infoview is in another group, so ours is made active first.
  await vscode.commands.executeCommand('workbench.action.focusFirstEditorGroup')
  await vscode.commands.executeCommand('undo')
  await waitFor('the document to change', documentText, (text) => text !== START.replace('comment', 'comment here'))
  await waitFor('the page to follow', () => api.shown(uri), (shown) => shown === documentText())
  await vscode.commands.executeCommand('redo')
  await documentIs(START.replace('comment', 'comment here'))
  await waitFor('the page to follow', () => api.shown(uri), (shown) => shown === documentText())
})

test("Ctrl+M opens a math field, and isn't also VS Code's key", async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  await press('End')
  await press('Control+M')
  await waitFor('a math field', () => frame.locator('math-field').count(), (n) => n === 1)
  await press('Escape')
  // VS Code's Ctrl+M makes Tab move the focus, and says so in the status bar.
  assert.equal(await workbench.locator('.statusbar').getByText('Tab Moves Focus').count(), 0)
})

test('Ctrl+L in a math field switches it to plain Lean, and MathLive doesn\'t also act on it', async () => {
  await setDocument(START)
  const frame = await editor()
  const drawn = await frame.locator('.math').count()
  await frame.locator('.math').nth(1).click()
  await frame.locator('math-field').waitFor()
  await press('Control+L')
  await waitFor('the field to close', () => frame.locator('math-field').count(), (n) => n === 0)
  await waitFor('the math to be plain Lean', () => frame.locator('.math').count(), (n) => n === drawn - 1)
  await documentIs(START)
})

test('VS Code key chords whose second key is one of ours, such as Ctrl+K Ctrl+M, are left to VS Code', async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  await press('End')
  // The widths of VS Code's editor groups: ours, and the infoview's.
  const widths = () => workbench.evaluate(() => [...document.querySelectorAll<HTMLElement>('.editor-group-container')].map((g) => g.offsetWidth))
  assert.ok((await widths())[1]! > 0, "The infoview's group starts in view")
  // Maximizes our editor's group, hiding the infoview's, and back.
  await press('Control+K')
  await press('Control+M')
  await waitFor("our editor's group to be maximized", widths, (w) => w[1] === 0)
  await press('Control+K')
  await press('Control+M')
  await waitFor('the groups to be back', widths, (w) => w[1]! > 0)
  assert.equal(await frame.locator('math-field').count(), 0)
  await documentIs(START)
})

test("Ctrl+F and Ctrl+H open the page's Find and Replace, which finds the Lean in drawn math too", async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  await press('Control+F')
  await frame.locator('.find-widget').waitFor()
  // Ctrl+A selects once: VS Code doing it again would lose what's typed straight after.
  await type('wrong')
  await press('Control+A')
  await type('x = 2')
  await waitFor('the match in the math', () => frame.locator('.find-count').textContent(), (text) => text === '1 of 1')
  assert.equal(await frame.locator('.find-math-match-current').count(), 1)
  await press('Escape')
  await frame.locator('.find-widget').waitFor({ state: 'detached' })
  await press('Control+H')
  await frame.locator('.find-replace-row').waitFor()
  assert.equal(await frame.locator('.find-input').first().inputValue(), 'x = 2')
  await type('wrong')
  await press('Control+A')
  await type('x = 3')
  assert.equal(await frame.locator('.find-input').nth(1).inputValue(), 'x = 3')
  await press('Enter')
  await documentIs(START.replace('h : x = 2', 'h : x = 3'))
  await press('Escape')
  await frame.locator('.find-widget').waitFor({ state: 'detached' })
  await setDocument(START)
})

test('Ctrl+S saves', async () => {
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  await press('End')
  await type('!')
  await waitFor('the document to have changes', () => documentOf().isDirty, (dirty) => dirty)
  await press('Control+S')
  await waitFor('the document to be saved', () => documentOf().isDirty, (dirty) => !dirty)
})

test('a change made elsewhere while math is being typed', async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.math').nth(1).click()
  await frame.locator('math-field').waitFor()
  await pause(100)
  await press('End')
  await type('+y')
  const goal = START.replace('x = 1', 'x = 1 + y')
  await documentIs(goal)
  const edit = new vscode.WorkspaceEdit()
  edit.insert(uri, new vscode.Position(0, 0), '-- Added elsewhere\n')
  assert.ok(await vscode.workspace.applyEdit(edit))
  await waitFor('the change to reach the page', () => api.shown(uri), (text) => text.startsWith('-- Added elsewhere\n'))
  assert.equal(await frame.locator('math-field').count(), 1, 'The math field is still open')
  await type('+2')
  await documentIs(`-- Added elsewhere\n${goal.replace('1 + y', '1 + y + 2')}`)
})

test('typing while the document is changed elsewhere loses nothing on either side', async () => {
  await setDocument('--x\n\n-- end\n')
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  await press('End')
  let expected = documentText()
  for (let i = 0; i < 30; i++) {
    const typing = workbench.keyboard.type('y')
    // Different each time, so that some changes are made while the page's edit is on its way.
    await pause(i % 10)
    const edit = new vscode.WorkspaceEdit()
    edit.insert(uri, new vscode.Position(documentOf().lineCount, 0), `-- ${i}\n`)
    // Refused if the page's edit has just gone in.
    const isMade = await vscode.workspace.applyEdit(edit)
    await typing
    expected = expected.replace('\n', 'y\n') + (isMade ? `-- ${i}\n` : '')
    // Checked each time, as the next letter typed would make up for a lost one.
    await documentIs(expected)
  }
  await waitFor('the page to be the same', () => api.shown(uri), (shown) => shown === expected)
})

test('replacing a character with one that shares half of it, such as 𝓝 with 𝓤', async () => {
  await setDocument('-- 𝓝 a\n')
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  await press('Home')
  for (let i = 0; i < 3; i++) await press('ArrowRight')
  await press('Shift+ArrowRight')
  await workbench.keyboard.type('𝓤')
  await documentIs('-- 𝓤 a\n')
  await waitFor('the page to show it', () => api.shown(uri), (shown) => shown === '-- 𝓤 a\n')
})

// The tests run without the Lean extension, so Lean's messages are made up, in a collection of our own.
const diagnostics = vscode.languages.createDiagnosticCollection('test')
const range = (line: number, from: number, to: number) => new vscode.Range(line, from, line, to)
const GOAL = START.split('\n')[1]!.indexOf('x = 1')

test("Lean's messages are underlined where they are, with the whole of any math they touch", async () => {
  await setDocument(START)
  const frame = await editor()
  diagnostics.set(uri, [
    // Only the `1` of the math `x = 1`.
    new vscode.Diagnostic(range(1, GOAL + 4, GOAL + 5), 'unsolved goals\nx y : ℝ\n⊢ x = 1', vscode.DiagnosticSeverity.Error),
    new vscode.Diagnostic(range(2, 2, 6), 'this tactic is never executed', vscode.DiagnosticSeverity.Warning),
  ])
  await waitFor('the error on the math', () => frame.locator('.lean-error .math').count(), (n) => n === 1)
  assert.equal(await frame.locator('.lean-warning').textContent(), 'simp')
})

test("a message's text shows when the mouse is over it", async () => {
  const frame = await editor()
  await frame.locator('.lean-error .math').hover()
  const message = await waitFor('the message', () => frame.locator('.lean-message-error').textContent().then((text) => text ?? undefined, () => undefined))
  assert.match(message, /unsolved goals\n.*\n⊢ x = 1/)
  // Away from the text. Playwright's hover() would scroll to what it's given.
  await workbench.mouse.move(0, 0)
})

test("messages stay in place while the text is edited, until Lean's next ones", async () => {
  const frame = await editor()
  await frame.locator('.cm-line').nth(2).click()
  await press('Home')
  await type('  ')
  await documentIs(START.replace('  simp', '    simp'))
  assert.equal(await frame.locator('.lean-warning').textContent(), 'simp')
  assert.equal(await frame.locator('.lean-error .math').count(), 1)
  diagnostics.set(uri, [])
  await waitFor('the messages to go', () => frame.locator('.lean-diagnostic').count(), (n) => n === 0)
})

test("math being typed keeps the keyboard when Lean's messages about it come and go", async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.math').nth(1).click()
  await frame.locator('math-field').waitFor()
  await pause(100)
  await press('End')
  await type('+y')
  const goal = START.replace('x = 1', 'x = 1 + y')
  await documentIs(goal)
  // On the field's line, the underlines wait until it's closed, so there's nothing to wait for here.
  const error = () => new vscode.Diagnostic(range(1, 0, documentText().split('\n')[1]!.length), 'unsolved goals', vscode.DiagnosticSeverity.Error)
  diagnostics.set(uri, [error()])
  await pause(500)
  await type('+2')
  await documentIs(START.replace('x = 1', 'x = 1 + y + 2'))
  diagnostics.set(uri, [])
  await pause(500)
  await type('+3')
  await documentIs(START.replace('x = 1', 'x = 1 + y + 2 + 3'))
  diagnostics.set(uri, [error()])
  await pause(500)
  await press('Enter')
  await waitFor('the field to close', () => frame.locator('math-field').count(), (n) => n === 0)
  await waitFor('the line to be underlined', () => frame.locator('.lean-error').count(), (n) => n > 0)
  diagnostics.set(uri, [])
})

test("Lean's progress shows in the gutter", async () => {
  await setDocument(START)
  const frame = await editor()
  const lines = (from: number, to: number, kind: number) => ({ range: { start: { line: from, character: 0 }, end: { line: to, character: 0 } }, kind })
  api.reportProgress(uri, [lines(1, 2, 1)])
  await waitFor('two lines being checked', () => frame.locator('.lean-processing').count(), (n) => n === 2)
  api.reportProgress(uri, [lines(2, 2, 2)])
  await waitFor('a line where Lean stopped', () => frame.locator('.lean-stopped').count(), (n) => n === 1)
  assert.equal(await frame.locator('.lean-processing').count(), 0)
  api.reportProgress(uri, [])
  await waitFor('no progress', () => frame.locator('.lean-stopped').count(), (n) => n === 0)
})

const lspRange = (line: number, character: number, endLine: number, endCharacter: number) => ({
  start: { line, character },
  end: { line: endLine, character: endCharacter },
})
/** Lean's silent message for a finished proof, as it sends it. */
const goalsAccomplished = { range: lspRange(1, 0, 2, 0), fullRange: lspRange(1, 0, 2, 6), severity: 3, message: 'Goals accomplished!', leanTags: [2], isSilent: true }
const unsolvedGoalsOn = (line: number) => ({ range: lspRange(line, 0, line, 3), fullRange: lspRange(line, 0, line, 9), severity: 1, message: 'unsolved goals', leanTags: [1] })
const iconsShown = (frame: Frame) =>
  frame.locator('.lean-icon').evaluateAll((icons) => icons.map((icon) => (icon as HTMLElement).dataset['icon']).join(' '))

test("Lean's icons show in the gutter: goals accomplished, warnings, and errors with a line through the lines they span", async () => {
  await setDocument(START)
  const frame = await editor()
  api.reportLeanMessages(uri, [goalsAccomplished])
  await waitFor('the checkmark', () => iconsShown(frame), (icons) => icons === 'goals-accomplished')
  // As big as VS Code draws it: a line's height there, 19 px for code at 14.4 px.
  assert.deepEqual(await frame.locator('.lean-icon').evaluate((icon) => {
    const style = getComputedStyle(icon)
    return [icon.getBoundingClientRect().width, style.backgroundSize]
  }), [19, '19px 19px'])
  api.reportLeanMessages(uri, [goalsAccomplished, { range: lspRange(0, 0, 2, 4), severity: 1, message: 'error' }])
  await waitFor('the error', () => iconsShown(frame), (icons) => icons === 'error-init goals-accomplished-i-passthrough error-l')
  // The checkmark moves with its line while the text is edited.
  const edit = new vscode.WorkspaceEdit()
  edit.insert(uri, new vscode.Position(1, 0), '-- Added\n')
  assert.ok(await vscode.workspace.applyEdit(edit))
  api.reportLeanMessages(uri, [{ ...goalsAccomplished, range: lspRange(2, 0, 3, 0) }])
  await waitFor('the checkmark on its new line', () => frame.locator('.lean-icons .cm-gutterElement').evaluateAll((cells) =>
    cells.findIndex((cell) => cell.querySelector('[data-icon="goals-accomplished"]'))), (i) => i >= 0)
  api.reportLeanMessages(uri, [])
  await waitFor('no icons', () => frame.locator('.lean-icon').count(), (n) => n === 0)
})

test('unsolved goals are marked at the end of the line where their error ends, once typing has stopped', async () => {
  await setDocument(START)
  const frame = await editor()
  api.reportLeanMessages(uri, [unsolvedGoalsOn(1)])
  await waitFor('the mark', () => frame.locator('.cm-line.lean-unsolved-goals').count(), (n) => n === 1)
  assert.equal(await frame.locator('.cm-line').nth(1).evaluate((line) => line.classList.contains('lean-unsolved-goals')), true)
  api.reportLeanMessages(uri, [])
  await waitFor('no mark', () => frame.locator('.lean-unsolved-goals').count(), (n) => n === 0)
})

test('math being typed keeps the keyboard when the unsolved-goals mark on its line comes and goes', async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.math').nth(1).click()
  await frame.locator('math-field').waitFor()
  await pause(100)
  await press('End')
  await type('+y')
  await documentIs(START.replace('x = 1', 'x = 1 + y'))
  api.reportLeanMessages(uri, [unsolvedGoalsOn(1)])
  await waitFor('the mark', () => frame.locator('.lean-unsolved-goals').count(), (n) => n === 1)
  await type('+2')
  await documentIs(START.replace('x = 1', 'x = 1 + y + 2'))
  api.reportLeanMessages(uri, [])
  await waitFor('no mark', () => frame.locator('.lean-unsolved-goals').count(), (n) => n === 0)
  await type('+3')
  await documentIs(START.replace('x = 1', 'x = 1 + y + 2 + 3'))
  await press('Enter')
  await waitFor('the field to close', () => frame.locator('math-field').count(), (n) => n === 0)
})

test("Lean's hover info shows when the mouse rests on a word, below any message there, and not over the word", async () => {
  await setDocument(START)
  const frame = await editor()
  // Made up, as the tests have no Lean: the word under the mouse, as Lean's hover would give it.
  const provider = vscode.languages.registerHoverProvider({ pattern: '**/Test.lean' }, {
    provideHover(document, position) {
      const range = document.getWordRangeAtPosition(position)
      if (!range || document.getText(range) !== 'simp') return undefined
      return new vscode.Hover(
        [new vscode.MarkdownString('```lean\nsimp\n```'), new vscode.MarkdownString('The **simplifier**. <b>not bold</b>')],
        range,
      )
    },
  })
  try {
    diagnostics.set(uri, [new vscode.Diagnostic(range(2, 2, 6), 'simp made no progress', vscode.DiagnosticSeverity.Error)])
    await waitFor('the underline', () => frame.locator('.lean-error').count(), (n) => n === 1)
    await frame.locator('.lean-error').hover()
    const hover = frame.locator('.lean-hover')
    await hover.waitFor()
    assert.equal(await hover.locator('strong').textContent(), 'simplifier')
    assert.equal(await hover.locator('b').count(), 0)
    assert.match((await hover.textContent()) ?? '', /<b>not bold<\/b>/)
    assert.equal(await hover.locator('.lean-tactic').textContent(), 'simp')
    // The message comes first, in the same tooltip.
    const sections = await frame
      .locator('.cm-tooltip-hover')
      .first()
      .evaluate((el) => [...el.querySelectorAll('.lean-messages, .lean-hover')].map((e) => (e.classList.contains('lean-hover') ? 'hover' : 'messages')))
    assert.deepEqual(sections, ['messages', 'hover'])
    // Never over the word, as in VS Code: above its line if there's room, below it if not.
    const word = (await frame.locator('.lean-error').boundingBox())!
    const box = (await frame.locator('.cm-tooltip-hover').first().boundingBox())!
    assert.ok(box.y + box.height <= word.y + 1 || box.y >= word.y + word.height - 1, `the hover ${JSON.stringify(box)} is over the word ${JSON.stringify(word)}`)
    // The boxes are in VS Code's window: the room above is from the top of the page.
    const top = (await frame.locator('body').boundingBox())!.y
    if (word.y - top > box.height) assert.ok(box.y < word.y, 'the hover is above the word, with room for it')
    await workbench.mouse.move(0, 0)
    // Drawn math shows its Lean source, and only that where Lean has nothing to say.
    await frame.locator('.math').nth(1).hover()
    await frame.locator('.lean-source').waitFor()
    assert.equal(await frame.locator('.lean-hover').count(), 0)
    await workbench.mouse.move(0, 0)
    // While math is being typed on the line above, which makes its Lean longer.
    diagnostics.set(uri, [])
    await frame.locator('.math').nth(1).click()
    await frame.locator('math-field').waitFor()
    await pause(100)
    await press('End')
    await type('+y')
    await documentIs(START.replace('x = 1', 'x = 1 + y'))
    await frame.locator('.cm-line').nth(2).getByText('simp').hover()
    await frame.locator('.lean-hover').waitFor()
    assert.equal(await frame.locator('math-field').count(), 1)
    await workbench.mouse.move(0, 0)
    await press('Escape')
  } finally {
    provider.dispose()
    diagnostics.set(uri, [])
  }
})

const allTabs = () => vscode.window.tabGroups.all.flatMap((group) => group.tabs)
const infoviewTabs = () => allTabs().filter((tab) => tab.input instanceof vscode.TabInputWebview)

test('the infoview opened by itself, and says it needs the Lean extension', async () => {
  await waitFor('the infoview', () => infoviewTabs().length, (n) => n === 1)
  assert.match(api.infoview.note() ?? '', /needs VS Code's Lean 4 extension/)
})

test('the cursor in the page is passed on, for the infoview', async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.cm-line').nth(2).click()
  await press('End')
  const end = { line: 2, character: '  simp'.length }
  await waitFor('the cursor at the end of line 3', () => api.selection(uri), (s) => isSame(s, { start: end, end }))
  // The status bar shows it, as for VS Code's text editor.
  await waitFor('the cursor in the status bar', () => api.cursorStatus(), (text) => text === 'Ln 3, Col 7')
  await press('Shift+Home')
  await waitFor('the selection in the status bar', () => api.cursorStatus(), (text) => text === 'Ln 3, Col 3 (4 selected)')
  // In a math field, the cursor is at the end of its math, and the status bar shows the math's columns.
  await frame.locator('.math').nth(1).click()
  await frame.locator('math-field').waitFor()
  const goalEnd = { line: 1, character: GOAL + 'x = 1'.length }
  await waitFor('the cursor at the end of the math', () => api.selection(uri), (s) => isSame(s, { start: goalEnd, end: goalEnd }))
  await waitFor('the math in the status bar', () => api.cursorStatus(), (text) => text === `Ln 2, Col ${GOAL + 1}–${GOAL + 5}`)
  await press('Escape')
})

test('the infoview can move the cursor in the page', async () => {
  const frame = await editor()
  const range = { start: { line: 0, character: 3 }, end: { line: 0, character: 3 } }
  api.select(uri, range)
  await waitFor('the cursor to move', () => api.selection(uri), (s) => isSame(s, range))
  await type('new ')
  await documentIs(START.replace('-- A comment', '-- new A comment'))
  assert.equal(await frame.locator('math-field').count(), 0)
})

test('Go to Line puts the cursor on a line, or at a line and column', async () => {
  await setDocument(START)
  await editor()
  await vscode.commands.executeCommand('leanMN.goToLine', '3')
  const lineStart = { line: 2, character: 0 }
  await waitFor('the cursor on line 3', () => api.selection(uri), (s) => isSame(s, { start: lineStart, end: lineStart }))
  await vscode.commands.executeCommand('leanMN.goToLine', '1:4')
  const at = { line: 0, character: 3 }
  await waitFor('the cursor at line 1, column 4', () => api.selection(uri), (s) => isSame(s, { start: at, end: at }))
  await waitFor('the status bar to follow', () => api.cursorStatus(), (text) => text === 'Ln 1, Col 4')
  // Ctrl+G in the page asks for it.
  await press('Control+g')
  await pause(500)
  await type('3:3')
  await press('Enter')
  const typed = { line: 2, character: 2 }
  await waitFor('the cursor at line 3, column 3', () => api.selection(uri), (s) => isSame(s, { start: typed, end: typed }))
  // The page has the keyboard again.
  await type('x')
  await documentIs(START.replace('  simp', '  xsimp'))
})

test('the editor starts at the left edge of its tab, with no outline when it has the focus', async () => {
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  const edge = await frame.locator('.cm-editor').evaluate((e) => {
    const style = getComputedStyle(e)
    return { left: e.getBoundingClientRect().left, outline: style.outlineStyle }
  })
  assert.deepEqual(edge, { left: 0, outline: 'none' })
})

test('Toggle Line Numbers, and Ctrl+K Ctrl+N in the page, turn them off and back on; the settings reach the page', async () => {
  await setDocument(START)
  const frame = await editor()
  const gutters = () => frame.locator('.cm-lineNumbers').count()
  const settings = () => vscode.workspace.getConfiguration('leanMN.lineNumbers')
  try {
    await waitFor('line numbers', gutters, (n) => n === 1)
    await vscode.commands.executeCommand('leanMN.toggleLineNumbers')
    await waitFor('no line numbers', gutters, (n) => n === 0)
    assert.equal(settings().get('show'), 'off')
    await frame.locator('.cm-line').first().click()
    await press('Control+k')
    await press('Control+n')
    await waitFor('line numbers again', gutters, (n) => n === 1)
    // The keys went no further: the text is as it was.
    await documentIs(START)
    await settings().update('size', 1.2, vscode.ConfigurationTarget.Global)
    const size = (selector: string) => frame.locator(selector).first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
    const lineSize = await size('.cm-line')
    await waitFor('bigger line numbers', () => size('.cm-lineNumbers .cm-gutterElement'), (s) => Math.abs(s - 1.2 * lineSize) < 0.5)
  } finally {
    for (const key of ['show', 'size']) await settings().update(key, undefined, vscode.ConfigurationTarget.Global)
  }
})

test("the settings for the math's look reach the page", async () => {
  await setDocument(START)
  const frame = await editor()
  const settings = vscode.workspace.getConfiguration('leanMN')
  const style = (name: string) => frame.locator('.math').first().evaluate((e, n) => getComputedStyle(e).getPropertyValue(n), name)
  const before = parseFloat(await style('font-size'))
  try {
    await settings.update('math.size', 2.2, vscode.ConfigurationTarget.Global)
    await waitFor('math twice the size', () => style('font-size'), (s) => Math.abs(parseFloat(s) - 2 * before) < 0.5)
    await settings.update('colors.variable', 'editorError.foreground', vscode.ConfigurationTarget.Global)
    await waitFor("the theme's colour", () => style('--lean-variable'), (c) => c.includes('--vscode-editorError-foreground') || c.startsWith('#') || c.startsWith('rgb'))
  } finally {
    for (const key of ['math.size', 'colors.variable']) await settings.update(key, undefined, vscode.ConfigurationTarget.Global)
  }
  await waitFor('the usual size', () => style('font-size'), (s) => Math.abs(parseFloat(s) - before) < 0.5)
})

test('toggling the infoview', async () => {
  await vscode.commands.executeCommand('leanMN.toggleInfoview')
  await waitFor('the infoview to close', () => infoviewTabs().length, (n) => n === 0)
  await vscode.commands.executeCommand('leanMN.toggleInfoview')
  await waitFor('the infoview to open', () => infoviewTabs().length, (n) => n === 1)
})

test('Ctrl+Shift+Enter in the page toggles our infoview', async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  await press('Control+Shift+Enter')
  await waitFor('the infoview to close', () => infoviewTabs().length, (n) => n === 0)
  await frame.locator('.cm-line').first().click()
  await press('Control+Shift+Enter')
  await waitFor('the infoview to open', () => infoviewTabs().length, (n) => n === 1)
  // The key went no further: the text is as it was.
  await documentIs(START)
})

test("Alt on its own moves to VS Code's menu bar, but not the Alt of Alt+Tab, once back in the window", async () => {
  await setDocument(START)
  const frame = await editor()
  const isInMenuBar = () => workbench.evaluate(() => document.activeElement?.closest('.menubar') !== null && document.activeElement?.closest('.menubar') !== undefined)
  await frame.locator('.cm-line').first().click()
  await press('End')
  await press('Alt')
  await waitFor('the menu bar to have the keyboard', isInMenuBar, (is) => is)
  await press('Escape')
  await frame.locator('.cm-line').first().click()
  await press('End')
  // Alt+Tab: Alt goes down in the page, the window loses the focus, and Alt comes up on coming back.
  await workbench.keyboard.down('Alt')
  await frame.evaluate(() => window.dispatchEvent(new Event('blur')))
  await workbench.keyboard.up('Alt')
  await pause(500)
  assert.equal(await isInMenuBar(), false)
  await type('!')
  await documentIs(START.replace('comment', 'comment!'))
})

test('reopening as text and with our editor, which keeps unsaved changes, and puts the cursor and the top line back as they were', async () => {
  const kind = () => vscode.window.tabGroups.activeTabGroup.activeTab?.input
  const long = START + Array.from({ length: 80 }, (_, i) => `-- Line ${i + 4}\n`).join('')
  await setDocument(long)
  const at = { line: 60, character: 4 }
  api.select(uri, { start: at, end: at })
  await waitFor('the cursor on line 61', () => api.selection(uri), (s) => isSame(s, { start: at, end: at }))
  /** The first line that's wholly in the window. */
  const topLine = async () =>
    (await editor()).locator('.cm-scroller').evaluate((scroller) => {
      const top = scroller.getBoundingClientRect().top
      return [...scroller.querySelectorAll('.cm-line')].find((line) => line.getBoundingClientRect().top >= top - 1)?.textContent
    })
  const top = await topLine()
  assert.notEqual(top, '-- A comment')
  // The line at the top is reported once scrolling has stopped.
  await pause(500)
  // The infoview's tab group would otherwise become the active one.
  await vscode.commands.executeCommand('leanMN.toggleInfoview')
  await waitFor('the infoview to close', () => infoviewTabs().length, (n) => n === 0)
  await vscode.commands.executeCommand('leanMN.reopenAsText')
  await waitFor('a text editor', kind, (input) => input instanceof vscode.TabInputText)
  // The unsaved changes are kept.
  assert.equal(documentText(), long)
  await vscode.commands.executeCommand('leanMN.reopenWithLeanMN')
  await waitFor('our editor', kind, (input) => input instanceof vscode.TabInputCustom)
  const tabs = allTabs()
  assert.equal(tabs.length, 1, `Only one tab: ${tabs.map((tab) => tab.label).join(', ')}`)
  await editor()
  await waitFor('the page to show the unsaved text', () => api.shown(uri), (shown) => shown === long)
  await waitFor('the cursor back on line 61', () => api.selection(uri), (s) => isSame(s, { start: at, end: at }))
  await waitFor(`${top} at the top again`, topLine, (line) => line === top)
  // And the page has the keyboard.
  await type('x')
  await documentIs(long.replace('-- Line 61', '-- Lxine 61'))
})

test("Ctrl+K Ctrl+L reopens as text, and with our editor from VS Code's, and the buttons' tooltips show it", async () => {
  const kind = () => vscode.window.tabGroups.activeTabGroup.activeTab?.input
  /** What a title bar button says about itself, its key included. */
  const button = (name: string) =>
    workbench.evaluate((name) => {
      const action = [...document.querySelectorAll<HTMLElement>('.editor-actions .action-label')].find((a) => a.getAttribute('aria-label')?.startsWith(name))
      return action ? `${action.getAttribute('aria-label')} ${action.title}` : undefined
    }, name)
  await setDocument(START)
  const frame = await editor()
  if (infoviewTabs().length) {
    await vscode.commands.executeCommand('leanMN.toggleInfoview')
    await waitFor('the infoview to close', () => infoviewTabs().length, (n) => n === 0)
  }
  try {
    await waitFor('the key in Reopen as Text', () => button('Reopen as Text'), (label) => label.includes('Ctrl+K Ctrl+L'))
    await frame.locator('.cm-line').first().click()
    await press('Control+K')
    await press('Control+L')
    await waitFor('a text editor', kind, (input) => input instanceof vscode.TabInputText)
    await waitFor('the key in Reopen with LeanMN', () => button('Reopen with LeanMN'), (label) => label.includes('Ctrl+K Ctrl+L'))
    await waitFor('the text editor to have the keyboard', () => vscode.window.activeTextEditor?.document.uri.toString(), (u) => u === uri.toString())
    await press('Control+K')
    await press('Control+L')
    await waitFor('our editor', kind, (input) => input instanceof vscode.TabInputCustom)
    await editor()
    // Neither key went further: nothing typed, nothing folded.
    await documentIs(START)
  } finally {
    if (!infoviewTabs().length) await vscode.commands.executeCommand('leanMN.toggleInfoview')
  }
})

test("line commands are VS Code's, with its keys, so they can be remapped, and each acts once", async () => {
  await setDocument(START)
  const frame = await editor()
  await frame.locator('.cm-line').first().click()
  await press('End')
  await vscode.commands.executeCommand('leanMN.copyLineDown')
  await documentIs(START.replace('-- A comment\n', '-- A comment\n-- A comment\n'))
  await press('Control+Shift+K')
  await documentIs(START)
  await frame.locator('.cm-line').first().click()
  await press('Shift+Alt+ArrowDown')
  await documentIs(START.replace('-- A comment\n', '-- A comment\n-- A comment\n'))
  // The cursor went down with the copy, which now moves below the next line.
  await press('Alt+ArrowDown')
  await documentIs(START.replace('\n  simp', '\n-- A comment\n  simp'))
  await press('Control+Shift+K')
  await documentIs(START)
  // The cursor is now on the next line.
  await vscode.commands.executeCommand('leanMN.toggleLineComment')
  await documentIs(START.replace('  simp', '  -- simp'))
  await press('Control+/')
  await documentIs(START)
  // The keyboard is still in the page, and Alt didn't take it to the menu bar.
  await type('!')
  await waitFor('the ! typed', documentText, (text) => text.length === START.length + 1 && text.includes('!'))
})

test('keys can be changed: the new ones work in the text and in a math field, and the old ones no longer do', async () => {
  await setDocument(START)
  const frame = await editor()
  // Made up, as the tests have no Lean: everything is defined at `simp`.
  const provider = vscode.languages.registerDefinitionProvider({ pattern: '**/Test.lean' }, {
    provideDefinition: (document) => new vscode.Location(document.uri, new vscode.Range(2, 2, 2, 6)),
  })
  const keybindings = vscode.Uri.file(process.env.LEAN_MN_KEYBINDINGS!)
  const when = 'activeCustomEditorId == leanMN.editor'
  // MathLive has shortcuts of its own for Ctrl+2, Ctrl+5 and Ctrl+6.
  const changed = [
    ['leanMN.goToDefinition', 'f12', 'ctrl+6'],
    ['leanMN.goBack', 'alt+left', 'ctrl+5'],
    ['leanMN.toggleInfoview', 'ctrl+shift+enter', 'ctrl+2'],
  ].flatMap(([command, old, key]) => [{ command, key, when }, { command: `-${command}`, key: old }])
  const simp = { start: { line: 2, character: 2 }, end: { line: 2, character: 6 } }
  const isAtSimp = () => isSame(api.selection(uri)!, simp)
  const start = { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } }
  const toStart = async () => {
    api.select(uri, start)
    await waitFor('the cursor at the start', () => api.selection(uri), (s) => isSame(s, start))
  }
  try {
    await vscode.workspace.fs.writeFile(keybindings, new TextEncoder().encode(JSON.stringify(changed)))
    // VS Code takes a moment to read them.
    await toStart()
    await waitFor('the new key for Go to Definition', async () => {
      await press('Control+6')
      await pause(300)
      return isAtSimp()
    }, (isThere) => isThere)
    await press('Control+5')
    await waitFor('the new key for Go Back', () => api.selection(uri), (s) => isSame(s, start))
    await press('F12')
    await pause(500)
    assert.ok(!isAtSimp(), 'F12 still goes to a definition')
    const openField = async () => {
      await frame.locator('.math').first().click()
      await waitFor('a math field', () => frame.locator('math-field').count(), (n) => n === 1)
    }
    // Go Back works from a math field too. Go to Definition doesn't look in math.
    await press('Control+6')
    await waitFor('the definition', isAtSimp, (isThere) => isThere)
    await openField()
    await press('Control+5')
    await waitFor('Go Back from a math field', () => api.selection(uri), (s) => isSame(s, start))
    await openField()
    await press('Control+2')
    await waitFor('the infoview to close', () => infoviewTabs().length, (n) => n === 0)
    await press('Control+2')
    await waitFor('the infoview to open', () => infoviewTabs().length, (n) => n === 1)
    await openField()
    await press('Control+Shift+Enter')
    await pause(500)
    assert.equal(infoviewTabs().length, 1, 'Ctrl+Shift+Enter still toggles the infoview')
    await documentIs(START)
  } finally {
    provider.dispose()
    await vscode.workspace.fs.delete(keybindings)
    await toStart()
    // The usual keys are back for the other tests.
    await waitFor('the usual keys', async () => {
      await press('Control+Shift+Enter')
      await pause(500)
      return infoviewTabs().length === 0
    }, (isClosed) => isClosed)
    await vscode.commands.executeCommand('leanMN.toggleInfoview')
    await waitFor('the infoview to open', () => infoviewTabs().length, (n) => n === 1)
  }
})

test('F3 and Shift+F3 step through a search once each, and Alt+← goes back from a math field', async () => {
  await setDocument('-- one\n-- one\n-- one\nexample {x : ℝ} : x = 1 := by simp\n')
  const frame = await editor()
  const provider = vscode.languages.registerDefinitionProvider({ pattern: '**/Test.lean' }, {
    provideDefinition: (document) => new vscode.Location(document.uri, new vscode.Range(3, 0, 3, 7)),
  })
  const isOnLine = (line: number) => waitFor(`line ${line} selected`, () => api.selection(uri), (s) => s.start.line === line)
  try {
    await frame.locator('.cm-line').first().click()
    await press('Home')
    await press('Control+F')
    await waitFor('the Find box', () => frame.evaluate(() => document.activeElement instanceof HTMLInputElement), (isOpen) => isOpen)
    await type('one')
    await isOnLine(0)
    await press('F3')
    await isOnLine(1)
    await press('F3')
    await isOnLine(2)
    await press('Shift+F3')
    await isOnLine(1)
    await press('Escape')
    await press('F12')
    await isOnLine(3)
    await frame.locator('.math').first().click()
    await waitFor('a math field', () => frame.locator('math-field').count(), (n) => n === 1)
    await press('Alt+ArrowLeft')
    await isOnLine(1)
  } finally {
    provider.dispose()
  }
})

test('F2 changes no file if this one changes while Lean answers, or if Esc is pressed', async () => {
  const TEXT = 'theorem bar : 1 = 1 := by\n  simp\n\nexample := bar\n'
  await setDocument(TEXT)
  const frame = await editor()
  const other = vscode.Uri.joinPath(uri, '..', 'UsesToo.lean')
  const OTHER = 'example := bar\n'
  await vscode.workspace.fs.writeFile(other, new TextEncoder().encode(OTHER))
  const used = await vscode.workspace.openTextDocument(other)
  // Made up, as the tests have no Lean. The answer comes when it's let go.
  let asked = 0
  let letGo = () => {}
  const provider = vscode.languages.registerRenameProvider({ pattern: '**/Test.lean' }, {
    prepareRename: (document, position) => document.getWordRangeAtPosition(position)!,
    provideRenameEdits: () => new vscode.WorkspaceEdit(),
  })
  const references = vscode.languages.registerReferenceProvider({ pattern: '**/Test.lean' }, {
    async provideReferences(document) {
      const found = [...document.getText().matchAll(/bar/g)].map(({ index }) => new vscode.Location(document.uri, new vscode.Range(document.positionAt(index), document.positionAt(index + 3))))
      asked++
      await new Promise<void>((resolve) => (letGo = resolve))
      return [...found, new vscode.Location(other, new vscode.Range(0, 11, 0, 14))]
    },
  })
  const isAsked = (times: number) => waitFor('Lean to be asked', () => asked, (n) => n === times)
  const box = frame.locator('.rename-box input')
  try {
    await frame.locator('.cm-line').nth(3).click()
    await press('End')
    await press('F2')
    await box.waitFor()
    await type('baz')
    await press('Enter')
    await isAsked(1)
    const changed = `-- Before\n${TEXT}`
    await setDocument(changed)
    letGo()
    await waitFor('the problem', () => frame.locator('.rename-problem').count(), (n) => n === 1)
    assert.equal(documentText(), changed)
    assert.equal(lf(used.getText()), OTHER)
    // The box can be used again, and Esc leaves it while Lean answers.
    await press('Enter')
    await isAsked(2)
    await press('Escape')
    await waitFor('the box to go', () => box.count(), (n) => n === 0)
    letGo()
    await new Promise((resolve) => setTimeout(resolve, 500))
    assert.equal(documentText(), changed)
    assert.equal(lf(used.getText()), OTHER)
    // And then it all goes through.
    await press('F2')
    await box.waitFor()
    await type('baz')
    await press('Enter')
    await isAsked(3)
    letGo()
    await documentIs(changed.replaceAll('bar', 'baz'))
    await waitFor('the other file renamed', () => lf(used.getText()), (text) => text === OTHER.replace('bar', 'baz'))
    await used.save()
  } finally {
    letGo()
    provider.dispose()
    references.dispose()
  }
})

test('F2 renames a name here and in another file, keeping its namespace, but not in a library', async () => {
  const TEXT = 'theorem bar : 1 = 1 := by\n  simp\n\nexample := (Foo.bar)\n'
  await setDocument(TEXT)
  const frame = await editor()
  const other = vscode.Uri.joinPath(uri, '..', 'Uses.lean')
  await vscode.workspace.fs.writeFile(other, new TextEncoder().encode('-- Uses it\nexample := Foo.bar\n'))
  const library = vscode.Uri.joinPath(uri, '..', '.lake', 'packages', 'Lib', 'Used.lean')
  await vscode.workspace.fs.writeFile(library, new TextEncoder().encode('example := bar\n'))
  let isInLibrary = true
  // Made up, as the tests have no Lean.
  const provider = vscode.languages.registerRenameProvider({ pattern: '**/Test.lean' }, {
    prepareRename(document, position) {
      const range = document.getWordRangeAtPosition(position)
      if (!range || document.getText(range) !== 'bar') throw new Error("The element can't be renamed.")
      return range
    },
    provideRenameEdits(document, _position, name) {
      if (/\s/.test(name)) throw new Error(`Can't rename: \`${name}\` is not an identifier`)
      const edit = new vscode.WorkspaceEdit()
      edit.replace(document.uri, new vscode.Range(0, 8, 0, 11), name)
      return edit
    },
  })
  // A name in brackets is given with them, and without.
  const references = vscode.languages.registerReferenceProvider({ pattern: '**/Test.lean' }, {
    provideReferences: (document) => [
      new vscode.Location(document.uri, new vscode.Range(0, 8, 0, 11)),
      new vscode.Location(document.uri, new vscode.Range(3, 11, 3, 20)),
      new vscode.Location(document.uri, new vscode.Range(3, 12, 3, 19)),
      new vscode.Location(other, new vscode.Range(1, 11, 1, 18)),
      ...(isInLibrary ? [new vscode.Location(library, new vscode.Range(0, 11, 0, 14))] : []),
    ],
  })
  const problem = (text: string) => waitFor('the problem', () => frame.locator('.rename-problem').textContent({ timeout: 1000 }).catch(() => undefined), (t) => t !== null && t.includes(text))
  try {
    await frame.locator('.cm-line').nth(3).click()
    await press('End')
    await press('ArrowLeft')
    await press('F2')
    await frame.locator('.rename-box input').waitFor()
    assert.equal(await frame.locator('.rename-box input').inputValue(), 'bar')
    await type('a b')
    await press('Enter')
    await problem("`a b` can't be a name in Lean.")
    await press('Control+A')
    await type('baz')
    await press('Enter')
    await problem('library')
    assert.equal(documentText(), TEXT)
    isInLibrary = false
    await press('Enter')
    await documentIs(TEXT.replaceAll('bar', 'baz'))
    const used = await vscode.workspace.openTextDocument(other)
    await waitFor('the other file renamed', () => lf(used.getText()), (text) => text === '-- Uses it\nexample := Foo.baz\n')
    assert.ok(used.isDirty)
    await press('Control+Z')
    await documentIs(TEXT)
    // Not a name: a note says so.
    await press('Control+Home')
    await press('F2')
    await waitFor('the note', () => frame.locator('.rename-note').count(), (n) => n === 1)
    await press('ArrowRight')
    await used.save()
  } finally {
    provider.dispose()
    references.dispose()
  }
})

test('F12 goes to a definition in the same file in the page, and to one elsewhere in another LeanMN tab; Alt+← comes back', async () => {
  await setDocument(START)
  const frame = await editor()
  const other = vscode.Uri.joinPath(uri, '..', 'Other.lean')
  await vscode.workspace.fs.writeFile(other, new TextEncoder().encode('-- Elsewhere\ndef simp := 1\n'))
  const library = vscode.Uri.joinPath(uri, '..', '.lake', 'packages', 'Lib', 'Lib.lean')
  const LIBRARY = '-- A library\ndef example := 1\n'
  await vscode.workspace.fs.writeFile(library, new TextEncoder().encode(LIBRARY))
  // Made up, as the tests have no Lean: `comment` is defined at `simp`, `simp` in another file, and
  // `example` in a library.
  const provider = vscode.languages.registerDefinitionProvider({ pattern: '**/Test.lean' }, {
    provideDefinition(document, position) {
      const range = document.getWordRangeAtPosition(position)
      const word = range && document.getText(range)
      if (word === 'comment') return new vscode.Location(document.uri, new vscode.Range(2, 2, 2, 6))
      if (word === 'example') return new vscode.Location(library, new vscode.Position(1, 4))
      if (word !== 'simp') return undefined
      const target = new vscode.Range(1, 4, 1, 8)
      return [{ originSelectionRange: range, targetUri: other, targetRange: new vscode.Range(1, 0, 1, 13), targetSelectionRange: target }]
    },
  })
  const active = () => vscode.window.tabGroups.activeTabGroup.activeTab?.input
  const isOurs = (file: vscode.Uri) => (input: unknown) => input instanceof vscode.TabInputCustom && input.uri.toString() === file.toString()
  const at = (line: number, character: number) => ({ start: { line, character }, end: { line, character } })
  try {
    await frame.locator('.cm-line').first().click()
    await press('End')
    const end = { line: 0, character: '-- A comment'.length }
    await waitFor('the cursor at the end of the comment', () => api.selection(uri), (s) => isSame(s, { start: end, end }))
    await press('F12')
    await waitFor('simp selected', () => api.selection(uri), (s) => isSame(s, { start: { line: 2, character: 2 }, end: { line: 2, character: 6 } }))
    await press('F12')
    await waitFor('our editor for the other file', active, isOurs(other))
    await waitFor('its name selected', () => api.selection(other), (s) => isSame(s, { start: { line: 1, character: 4 }, end: { line: 1, character: 8 } }))
    assert.ok(vscode.window.tabGroups.activeTabGroup.activeTab?.isPreview, 'Shown as a preview tab')
    // It's in the project, so it can be edited: typing replaces the name.
    await type('x')
    await waitFor('the other file edited', () => vscode.workspace.textDocuments.find((d) => d.uri.toString() === other.toString()), (d) => d.getText().includes('def x :='))
    await press('Control+z')
    // Go Back comes back to the first file, as it was, and Go Forward goes to the other again: VS Code's history.
    await pause(300)
    await press('Alt+ArrowLeft')
    await waitFor('our editor for the first file', active, isOurs(uri))
    assert.ok(isSame(api.selection(uri)!, { start: { line: 2, character: 2 }, end: { line: 2, character: 6 } }))
    await pause(300)
    await press('Alt+ArrowRight')
    await waitFor('the other file again', active, isOurs(other))
    await pause(300)
    await press('Alt+ArrowLeft')
    await waitFor('the first file again', active, isOurs(uri))
    // Then the page's own Go Back.
    await pause(300)
    await press('Alt+ArrowLeft')
    await waitFor('the cursor back at the end of the comment', () => api.selection(uri), (s) => isSame(s, { start: end, end }))
    await documentIs(START)

    // A library's file can't be edited.
    api.select(uri, at(1, 2))
    await waitFor('the cursor in example', () => api.selection(uri), (s) => isSame(s, at(1, 2)))
    await press('F12')
    await waitFor('our editor for the library', active, isOurs(library))
    await waitFor('the cursor at its definition', () => api.selection(library), (s) => isSame(s, at(1, 4)))
    await type('x')
    await press('Backspace')
    await pause(300)
    const libraryText = vscode.workspace.textDocuments.find((d) => d.uri.toString() === library.toString())!
    assert.equal(lf(libraryText.getText()), LIBRARY)
    assert.ok(!libraryText.isDirty)
  } finally {
    provider.dispose()
    const others = allTabs().filter((tab) => tab.input instanceof vscode.TabInputText || (tab.input instanceof vscode.TabInputCustom && tab.input.uri.toString() !== uri.toString()))
    await vscode.window.tabGroups.close(others, true)
  }
})

test("Lean's suggestions: as a name is typed, and with Ctrl+Space, where Lean sees a blank line's indentation", async () => {
  await setDocument('example : True := by\n  simp\n')
  const frame = await editor()
  const seen: string[] = []
  api.suggestWith(async (method, params) => {
    if (method === 'completionItem/resolve') return { ...(params as object), detail: 'a type', documentation: { kind: 'markdown', value: 'Some **documentation**' } }
    const { position } = params as { position: { line: number; character: number } }
    seen.push(documentText().split('\n')[position.line]!.slice(0, position.character))
    return { items: [{ label: 'trivial', kind: 14 }, { label: 'True.intro', kind: 4 }, { label: 'rfl', kind: 14 }], isIncomplete: false }
  })
  const names = () => frame.locator('.suggestions .cm-completionLabel').allInnerTexts()
  try {
    await frame.locator('.cm-line').nth(1).click()
    await press('End')
    await press('Enter')
    await type('exact tr')
    await waitFor('the list', names, (all) => all.join() === 'trivial,True.intro')
    assert.deepEqual(seen, ['  exact tr'])
    await waitFor('a type', () => frame.locator('.suggestion-type').first().innerText(), (text) => text === 'a type')
    // VS Code's icon font loads, which the security policy would otherwise stop.
    assert.ok(await frame.evaluate(async () => (await document.fonts.load('16px codicon')).length > 0), "The icon font didn't load")
    // Its details, with the key bound in VS Code, shown and then hidden, which is remembered.
    const details = () => frame.locator('.cm-completionInfo')
    assert.equal(await details().isVisible(), false)
    await press('Control+Space')
    await waitFor('the details', () => details().isVisible(), (isShown) => isShown)
    assert.match(await details().innerText(), /^a type\s+Some documentation$/)
    await press('Control+Space')
    await waitFor('no details', () => details().isVisible(), (isShown) => !isShown)
    await pause(100)
    await press('ArrowDown')
    await press('Enter')
    await documentIs('example : True := by\n  simp\n  exact True.intro\n')
    await press('Enter')
    await press('Control+Space')
    await waitFor('the list', names, (all) => all.length === 3)
    assert.equal(seen.at(-1), '  ')
    // The spaces are only there while Lean answers.
    await documentIs('example : True := by\n  simp\n  exact True.intro\n')
    await press('Escape')
    await waitFor('no list', names, (all) => all.length === 0)
    // And so is the space after a dot.
    await type('· ')
    await press('Control+Space')
    await waitFor('the list', names, (all) => all.length === 3)
    assert.equal(seen.at(-1), '  · ')
    await documentIs('example : True := by\n  simp\n  exact True.intro\n  ·\n')
    await press('Escape')
    await waitFor('no list', names, (all) => all.length === 0)
  } finally {
    api.suggestWith(undefined)
  }
})

test('Ctrl+. makes a quick fix, in the text and from a math field, but not one for an earlier text; the uses of a name are highlighted', async () => {
  const TEXT = 'example (x : ℝ) (h : x = 2) : x = 2 := by\n  simp?\n'
  await setDocument(TEXT)
  const frame = await editor()
  // Made up, as the tests have no Lean. Its edits are only worked out when asked for, as some of Lean's are.
  const asked: vscode.Range[] = []
  const provider = vscode.languages.registerCodeActionsProvider({ pattern: '**/Test.lean' }, {
    provideCodeActions(document, range) {
      asked.push(range)
      const at = document.getText().indexOf('simp?')
      if (at < 0) return []
      const command = new vscode.CodeAction('Only a command')
      command.command = { title: '', command: 'noop' }
      const source = new vscode.CodeAction('Whole file', vscode.CodeActionKind.SourceFixAll)
      source.edit = new vscode.WorkspaceEdit()
      return [command, source, new vscode.CodeAction('Second'), new vscode.CodeAction('Second'), Object.assign(new vscode.CodeAction('Try this: simp only [h]'), { isPreferred: true })]
    },
    resolveCodeAction(action) {
      const document = documentOf()
      const at = document.getText().indexOf('simp?')
      const edit = new vscode.WorkspaceEdit()
      edit.replace(uri, new vscode.Range(document.positionAt(at), document.positionAt(at + 5)), action.title === 'Second' ? 'rfl' : 'simp only [h]')
      return Object.assign(action, action.edit || action.command ? {} : { edit })
    },
  })
  const highlighter = vscode.languages.registerDocumentHighlightProvider({ pattern: '**/Test.lean' }, {
    provideDocumentHighlights: (document) =>
      [...document.getText().matchAll(/\bh\b/g)].map(({ index }) => new vscode.DocumentHighlight(new vscode.Range(document.positionAt(index), document.positionAt(index + 1)))),
  })
  const titles = () => frame.locator('.quick-fixes li').allInnerTexts()
  try {
    await frame.locator('.cm-line').nth(1).click()
    await press('End')
    await waitFor('the lightbulb', () => frame.locator('.lightbulb').count(), (n) => n === 1)
    await press('Control+.')
    await waitFor('the fixes, the preferred one first', titles, (all) => all.join() === 'Try this: simp only [h],Second')
    await press('Enter')
    const fixed = TEXT.replace('simp?', 'simp only [h]')
    await documentIs(fixed)
    await waitFor('the lightbulb to go', () => frame.locator('.lightbulb').count(), (n) => n === 0)
    // One undo step.
    await press('Control+z')
    await documentIs(TEXT)
    // From a math field, whose math is finished and in the document before Lean is asked.
    await frame.locator('.math').last().click()
    await waitFor('the math field', () => frame.locator('math-field').count(), (n) => n === 1)
    await press('End')
    await type('+1')
    await press('Control+.')
    await waitFor('the fixes', titles, (all) => all.length === 2)
    assert.equal(await frame.locator('math-field').count(), 0)
    const longer = TEXT.replace(': x = 2 :=', ': x = 2 + 1 :=')
    await documentIs(longer)
    // The cursor, which is after the math.
    assert.equal(asked.at(-1)!.start.character, longer.indexOf(' :='))
    // A change made elsewhere closes the list.
    await setDocument(`-- Before\n${longer}`)
    await waitFor('no list', titles, (all) => all.length === 0)
    // The uses of the name at the cursor.
    await setDocument(fixed)
    await frame.locator('.cm-line').nth(1).click()
    await press('End')
    await press('ArrowLeft')
    await waitFor('the uses', () => frame.locator('.name-use').allInnerTexts(), (all) => all.join() === 'h,h')
  } finally {
    provider.dispose()
    highlighter.dispose()
  }
})

type Range = { start: { line: number; character: number }; end: { line: number; character: number } }
const isSame = (a: Range, b: Range) => JSON.stringify(a) === JSON.stringify(b)

export async function run() {
  const extension = vscode.extensions.getExtension<TestApi>('richard-shepherd.lean-mn')
  assert.ok(extension, 'The extension is not loaded')
  api = await extension.activate()
  uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0]!.uri, 'Test.lean')

  const failures: string[] = []
  const only = process.env.LEAN_MN_ONLY
  const chosen = only ? tests.filter(({ name }, i) => i === 0 || name.includes(only)) : tests
  for (const { name, fn } of chosen) {
    try {
      await fn()
      console.log(`  ✓ ${name}`)
    } catch (e) {
      console.log(`  ✗ ${name}\n    ${(e as Error).message}`)
      failures.push(name)
    }
  }
  await browser?.close()
  if (api.errors.length > 0) {
    console.log(`  ✗ the page reported errors:\n    ${api.errors.join('\n    ')}`)
    failures.push('page errors')
  }
  if (failures.length > 0) throw new Error(`${failures.length} of ${chosen.length} tests failed`)
  console.log(`  All ${chosen.length} tests passed`)
}
