/**
 * Tests with real Lean, run inside VS Code by `runLean.ts`, with a copy of the Lean extension, in a
 * small Lean project holding `Test.lean`. VS Code calls `run`, and a thrown error means a failure.
 */
import * as assert from 'node:assert/strict'
import * as vscode from 'vscode'
import { VIEW_TYPE, type TestApi } from '../src/extension.ts'

const tests: { name: string; fn: () => Promise<void> }[] = []
const test = (name: string, fn: () => Promise<void>) => tests.push({ name, fn })

/** Waits for `get` to give a value that `accept` accepts, and returns it. Lean can take a while to start. */
async function waitFor<T>(what: string, get: () => T | undefined | Promise<T | undefined>, accept: (value: T) => boolean = () => true, ms = 90_000): Promise<T> {
  const deadline = Date.now() + ms
  for (;;) {
    const value = await get()
    if (value !== undefined && accept(value)) return value
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}. Last value: ${JSON.stringify(value)}`)
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
}

let api: TestApi
let uri: vscode.Uri

const tabs = () => vscode.window.tabGroups.all.flatMap((group) => group.tabs)
const describeTabs = () => tabs().map((tab) => `${tab.label} (${tab.input?.constructor.name})`).join(', ')
const at = (line: number, character: number) => ({ start: { line, character }, end: { line, character } })

test('with only our editor open, Lean starts by itself, and the infoview shows the goal at the cursor', async () => {
  await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE)
  await waitFor('the page to show the file', () => api.shown(uri))
  await waitFor('the cursor to be reported', () => api.selection(uri))
  api.select(uri, at(1, 2))
  const text = await waitFor('the goal before `subst h`', () => api.infoview.text(), (t) => t.includes('⊢ b = a'))
  assert.match(text, /h : a = b/)
})

test('everything we use of the Lean extension is there', async () => {
  const result = await waitFor('the whole check', () => api.leanCheck(), ({ checked }) => checked.length === 4, 30_000)
  assert.deepEqual(result.missing, [], `Missing from v${result.version}`)
})

test('the brief text editor is gone, leaving our editor and the infoview', async () => {
  await waitFor('only two tabs', () => tabs().length, (n) => n === 2, 10_000).catch(() => {
    throw new Error(`The tabs: ${describeTabs()}`)
  })
  assert.ok(tabs().some((tab) => tab.input instanceof vscode.TabInputCustom), describeTabs())
  assert.ok(tabs().some((tab) => tab.input instanceof vscode.TabInputWebview), describeTabs())
})

test('the goal follows the cursor', async () => {
  api.select(uri, at(2, 2))
  await waitFor('the goal after `subst h`', () => api.infoview.text(), (t) => t.includes('⊢ a = a') && !t.includes('h : a = b'))
})

test('the infoview draws goals in MN, following the cursor, and goes back to Lean', async () => {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.LEAN_MN_DEBUG_PORT}`)
  try {
    const workbench = browser.contexts()[0]!.pages()[0]!
    const frame = await waitFor("the infoview's page", async () => {
      for (const f of workbench.frames()) {
        if (!f.isDetached() && (await f.locator('#notation').count().catch(() => 0)) > 0) return f
      }
      return undefined
    })
    const drawn = () => frame.locator('.mn-drawn').evaluateAll((all) => all.map((e) => (e as HTMLElement).title))
    assert.deepEqual(await drawn(), [])
    // MN is the default, which `run` turned off for the other tests.
    await vscode.workspace.getConfiguration().update('leanMN.infoview.mathNotation', undefined, vscode.ConfigurationTarget.Global)
    await waitFor('the goal drawn', drawn, (all) => all.join() === 'a = a', 10_000)
    api.select(uri, at(1, 2))
    await waitFor('the goal before `subst h` drawn', drawn, (all) => all.join() === 'a = b,b = a')
    // The value of a `let`, which Lean shows after the variable's type.
    const edit = new vscode.WorkspaceEdit()
    edit.insert(uri, new vscode.Position(1, 0), '  let m := a + 1\n')
    await vscode.workspace.applyEdit(edit)
    api.select(uri, at(2, 2))
    await waitFor('the value drawn', drawn, (all) => all.includes('a + 1') && all.length === 3)
    const back = new vscode.WorkspaceEdit()
    back.delete(uri, new vscode.Range(1, 0, 2, 0))
    await vscode.workspace.applyEdit(back)
    api.select(uri, at(1, 2))
    await waitFor('the goal as it was', drawn, (all) => all.join() === 'a = b,b = a')
    // The fonts are in our own folder, and must load from there.
    assert.ok(await frame.evaluate(async () => (await document.fonts.load('italic 16px KaTeX_Math')).length > 0), "The math font didn't load")
    // The settings for how the math looks.
    const size = () => frame.locator('.mn-drawn .math').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))
    const usual = await size()
    await vscode.workspace.getConfiguration('leanMN').update('math.size', 2.2, vscode.ConfigurationTarget.Global)
    await waitFor('math twice the size', size, (s) => Math.abs(s - 2 * usual) < 0.5, 10_000)
    await vscode.workspace.getConfiguration('leanMN').update('math.size', undefined, vscode.ConfigurationTarget.Global)
    // The switch, which changes the setting.
    await frame.locator('#notation button[value=lean]').click()
    await waitFor('the setting', () => vscode.workspace.getConfiguration().get<boolean>('leanMN.infoview.mathNotation'), (isOn) => !isOn, 10_000)
    assert.deepEqual(await drawn(), [])
    assert.equal(await frame.locator('.mn-hidden').count(), 0)
    // The command, both ways.
    await vscode.commands.executeCommand('leanMN.toggleInfoviewNotation')
    await waitFor('the goals drawn again', drawn, (all) => all.length === 2, 10_000)
    await vscode.commands.executeCommand('leanMN.toggleInfoviewNotation')
    await waitFor("Lean's goals again", drawn, (all) => all.length === 0, 10_000)
  } finally {
    await browser.close()
  }
})

test('Lean errors show in the infoview', async () => {
  const edit = new vscode.WorkspaceEdit()
  edit.replace(uri, new vscode.Range(2, 2, 2, 5), 'exact h')
  assert.ok(await vscode.workspace.applyEdit(edit))
  api.select(uri, at(2, 4))
  await waitFor('the error', () => api.infoview.text(), (t) => /Unknown identifier|unknown identifier/.test(t))
})

test('toggling the infoview closes and reopens it, still following our editor', async () => {
  const infoviewTabs = () => tabs().filter((tab) => tab.input instanceof vscode.TabInputWebview).length
  await vscode.commands.executeCommand('leanMN.toggleInfoview')
  await waitFor('the infoview to close', infoviewTabs, (n) => n === 0, 10_000)
  await vscode.commands.executeCommand('leanMN.toggleInfoview')
  await waitFor('the infoview to open', infoviewTabs, (n) => n === 1, 10_000)
  api.select(uri, at(1, 2))
  await waitFor('the goal', () => api.infoview.text(), (t) => t.includes('⊢ b = a'))
})

test("Ctrl+Shift+Enter in our editor toggles our infoview, not the Lean extension's", async () => {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.LEAN_MN_DEBUG_PORT}`)
  try {
    const workbench = browser.contexts()[0]!.pages()[0]!
    const frame = await waitFor('our page', async () => {
      for (const f of workbench.frames()) {
        if (!f.isDetached() && (await f.locator('.cm-content').count().catch(() => 0)) > 0) return f
      }
      return undefined
    })
    const webviewTabs = () => tabs().filter((tab) => tab.input instanceof vscode.TabInputWebview).map((tab) => tab.label)
    await frame.locator('.cm-line').first().click()
    await workbench.keyboard.press('Control+Shift+Enter')
    await waitFor('the infoview to close', () => webviewTabs().length, (n) => n === 0, 10_000).catch(() => {
      throw new Error(`The webview tabs: ${webviewTabs().join(', ')}`)
    })
    await frame.locator('.cm-line').first().click()
    await workbench.keyboard.press('Control+Shift+Enter')
    await waitFor('our infoview to open', () => webviewTabs(), (t) => t.length === 1 && t[0] === 'LeanMN Infoview', 10_000)
  } finally {
    await browser.close()
  }
})

test("Lean's hover info for a tactic, and for a symbol in math, shows in our editor", async () => {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.LEAN_MN_DEBUG_PORT}`)
  try {
    const workbench = browser.contexts()[0]!.pages()[0]!
    const frame = await waitFor('our page', async () => {
      for (const f of workbench.frames()) {
        if (!f.isDetached() && (await f.locator('.cm-content').count().catch(() => 0)) > 0) return f
      }
      return undefined
    })
    // Not in a math field, which the test before may have opened: no hover info is asked for while one is.
    api.select(uri, at(2, 0))
    await waitFor('no math field', () => frame.locator('math-field').count(), (n) => n === 0)
    // `subst h`, on the second line.
    await frame.locator('.cm-line').nth(1).getByText('subst').hover()
    const hover = frame.locator('.lean-hover')
    await hover.waitFor({ timeout: 30_000 })
    assert.match((await hover.textContent()) ?? '', /subst/)
    // Its box is over the line above. The page may not notice the mouse leaving for VS Code's window, so it goes to an empty part of the page.
    const body = (await frame.locator('body').boundingBox())!
    await workbench.mouse.move(body.x + body.width / 2, body.y + body.height - 30)
    await waitFor('no hover', () => hover.count(), (n) => n === 0, 10_000)
    // The `=` of drawn math, whose info is about all of `a = b`.
    await frame.locator('.math').first().getByText('=').hover()
    await hover.waitFor({ timeout: 30_000 })
    assert.match((await hover.textContent()) ?? '', /equality/)
    assert.match((await frame.locator('.lean-about').allTextContents()).join(''), /^\w = \w$/)
    await workbench.mouse.move(0, 0)
  } finally {
    await browser.close()
  }
})

/** Replaces the whole file, as an edit made elsewhere. */
async function setText(text: string) {
  const document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())!
  const edit = new vscode.WorkspaceEdit()
  edit.replace(uri, new vscode.Range(new vscode.Position(0, 0), document.positionAt(document.getText().length)), text)
  assert.ok(await vscode.workspace.applyEdit(edit))
}

test("Lean's ✓✓ for a finished proof shows in the gutter, with the Lean extension's icon, and 🛠 where goals are unsolved", async () => {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.LEAN_MN_DEBUG_PORT}`)
  try {
    const workbench = browser.contexts()[0]!.pages()[0]!
    const frame = await waitFor('our page', async () => {
      for (const f of workbench.frames()) {
        if (!f.isDetached() && (await f.locator('.cm-content').count().catch(() => 0)) > 0) return f
      }
      return undefined
    })
    await setText('example (a b : Nat) (h : a = b) : b = a := by\n  subst h\n  rfl\n')
    const checkmark = frame.locator('.lean-icons .cm-gutterElement').first().locator('[data-icon="goals-accomplished"]')
    await checkmark.waitFor({ timeout: 60_000 })
    // Lean's messages from before we started listening are shown too, as when VS Code opens with a
    // Lean file in a text editor, and LeanMN only starts when it's reopened in our editor.
    await api.listenToLeanAgain()
    // Time for the page to drop the old ✓✓ if nothing was there to bring it back.
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await checkmark.waitFor({ timeout: 1000 })
    assert.equal(await frame.locator('.lean-icon').count(), 1)
    // The image is the Lean extension's, and loads, which the security policy would otherwise stop.
    const image = await checkmark.evaluate((icon) => getComputedStyle(icon).backgroundImage)
    assert.match(image, /goals-accomplished-checkmark-(light|dark)\.svg/)
    const url = /url\("(.*)"\)/.exec(image)![1]!
    const isLoaded = await frame.evaluate(async (src) => {
      const img = new Image()
      img.src = src
      return img.decode().then(() => img.naturalWidth > 0, () => false)
    }, url)
    assert.ok(isLoaded, `The icon didn't load: ${url}`)

    await setText('example (a b : Nat) (h : a = b) : b = a := by\n  subst h\n')
    await waitFor('the 🛠', () => frame.locator('.cm-line.lean-unsolved-goals').count(), (n) => n === 1, 60_000)
    await waitFor('an error icon instead of the ✓✓', () => frame.locator('.lean-icon').first().getAttribute('data-icon'), (name) => name?.startsWith('error') ?? false)  } finally {
    await browser.close()
  }
})

test("Lean's suggestions for lemmas and tactics, with their types", async () => {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.LEAN_MN_DEBUG_PORT}`)
  try {
    const workbench = browser.contexts()[0]!.pages()[0]!
    const frame = await waitFor('our page', async () => {
      for (const f of workbench.frames()) {
        if (!f.isDetached() && (await f.locator('.cm-content').count().catch(() => 0)) > 0) return f
      }
      return undefined
    })
    const type = async (text: string) => {
      for (const c of text) {
        await workbench.keyboard.type(c)
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
    }
    const names = () => frame.locator('.suggestions .cm-completionLabel').allInnerTexts()
    const lines = () => vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())!.getText().split(/\r?\n/)
    await setText('example (a b : Nat) : a + b = b + a := by\n  skip\n')
    await frame.locator('.cm-line').nth(1).click()
    await workbench.keyboard.press('End')
    await workbench.keyboard.press('Enter')
    await type('exact Nat.add_co')
    await waitFor('the lemma', names, (all) => all[0] === 'add_comm', 30_000)
    const type1 = await waitFor('its type', () => frame.locator('.suggestion-type').first().innerText(), (t) => t.trim() !== '', 10_000)
    assert.match(type1, /n \+ m = m \+ n/)
    // CodeMirror doesn't take Enter as choosing one until the list has been there for a moment.
    await new Promise((resolve) => setTimeout(resolve, 200))
    await workbench.keyboard.press('Enter')
    await waitFor('the lemma put in', lines, (all) => all[2] === '  exact Nat.add_comm', 10_000)
    // Tactics, on a blank line.
    await workbench.keyboard.press('Enter')
    await workbench.keyboard.press('Control+Space')
    await waitFor('the tactics', names, (all) => all.length > 50, 30_000)
    await workbench.keyboard.press('Escape')
    // And after a case's dot, where Lean needs the space that isn't kept in the file.
    await setText('example (p q : Prop) (h : p ∨ q) (a : p → q) : q := by\n  obtain h | h := h\n  · exact a h\n')
    await frame.locator('.cm-line').nth(2).click()
    await workbench.keyboard.press('End')
    await workbench.keyboard.press('Enter')
    await waitFor('no list', names, (all) => all.length === 0, 10_000)
    await workbench.keyboard.press('Home')
    await workbench.keyboard.press('Shift+End')
    await type('  · ')
    await workbench.keyboard.press('Control+Space')
    await waitFor('the tactics after a dot', names, (all) => all.length > 50, 30_000)
    await workbench.keyboard.press('Escape')
    // As a tactic is typed. (After a line that could carry on, such as `exact h`, Lean only suggests names.)
    await setText('example (a b : Nat) : a + b = b + a := by\n  skip\n')
    await frame.locator('.cm-line').nth(1).click()
    await workbench.keyboard.press('End')
    await workbench.keyboard.press('Enter')
    await type('omeg')
    await waitFor('omega', names, (all) => all[0] === 'omega', 10_000)
    // Its documentation, in the panel that Ctrl+Space shows, and then hides again, as it's remembered.
    const details = frame.locator('.cm-completionInfo')
    await workbench.keyboard.press('Control+Space')
    await waitFor('the documentation', () => details.isVisible(), (isShown) => isShown, 10_000)
    assert.match(await details.innerText(), /omega/)
    await workbench.keyboard.press('Control+Space')
    await workbench.keyboard.press('Escape')
  } finally {
    await browser.close()
  }
})

test('F2 renames a hypothesis with Lean, but not a name of its own', async () => {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.LEAN_MN_DEBUG_PORT}`)
  const document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())!
  const text = () => document.getText().replaceAll('\r\n', '\n')
  const before = text()
  try {
    const workbench = browser.contexts()[0]!.pages()[0]!
    const frame = await waitFor('our page', async () => {
      for (const f of workbench.frames()) {
        if (!f.isDetached() && (await f.locator('.cm-content').count().catch(() => 0)) > 0) return f
      }
      return undefined
    })
    const TEXT = `namespace Foo
theorem bar (a b : Nat) (h : a = b) : b = a := by
  have k := (h : a = b)
  exact (h).symm
end Foo
example (h : 1 = 2) : 2 = 1 := Foo.bar 1 2 (h)
`
    await setText(TEXT)
    await frame.locator('.cm-line').first().click()
    const rename = async (line: number, character: number, name: string) => {
      api.select(uri, at(line, character))
      await waitFor('the cursor there', () => api.selection(uri), (s) => s.start.line === line && s.start.character === character, 10_000)
      await workbench.keyboard.press('F2')
      await frame.locator('.rename-box input').waitFor()
      await workbench.keyboard.type(name)
      await workbench.keyboard.press('Enter')
    }
    // In brackets, which Lean gives as part of the name.
    await rename(3, 9, 'hab')
    const first = TEXT.replace('(h : a', '(hab : a').replace('(h : a = b)\n', '(hab : a = b)\n').replace('(h).symm', '(hab).symm')
    await waitFor('the hypothesis renamed', text, (t) => t === first, 10_000)
    await rename(1, 9, 'baz')
    await waitFor('the theorem renamed, with its namespace', text, (t) => t === first.replaceAll('bar', 'baz'), 10_000)
    // In brackets, for another name than the one they're for.
    await rename(5, 44, 'h12')
    const last = first.replaceAll('bar', 'baz').replace('(h : 1', '(h12 : 1').replace('2 (h)', '2 (h12)')
    await waitFor('the last hypothesis renamed', text, (t) => t === last, 10_000)
    // `symm`, which is Lean's own.
    api.select(uri, at(3, 16))
    await waitFor('the cursor in symm', () => api.selection(uri), (s) => s.start.character === 16, 10_000)
    await workbench.keyboard.press('F2')
    await waitFor('the note', () => frame.locator('.rename-note').textContent({ timeout: 1000 }).catch(() => undefined), (t) => t !== null && t.includes('library'), 10_000)
    await workbench.keyboard.press('ArrowLeft')
  } finally {
    await setText(before)
    await browser.close()
  }
})

test("Lean's quick fixes, and its uses of a name, and Restart File", async () => {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.LEAN_MN_DEBUG_PORT}`)
  const document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString())!
  const text = () => document.getText().replaceAll('\r\n', '\n')
  const before = text()
  try {
    const workbench = browser.contexts()[0]!.pages()[0]!
    const frame = await waitFor('our page', async () => {
      for (const f of workbench.frames()) {
        if (!f.isDetached() && (await f.locator('.cm-content').count().catch(() => 0)) > 0) return f
      }
      return undefined
    })
    const TEXT = 'example (a b : Nat) (h : a = b) : a + 0 = b := by\n  simp? [h]\nexample (h : 1 = 2) : 2 = 1 := h.symm\n'
    await setText(TEXT)
    await frame.locator('.cm-line').first().click()
    api.select(uri, at(1, 4))
    await frame.locator('.lightbulb').waitFor({ timeout: 30_000 })
    await workbench.keyboard.press('Control+.')
    const titles = await waitFor('the fixes', () => frame.locator('.quick-fixes li').allInnerTexts(), (all) => all.length > 0, 30_000)
    assert.match(titles[0]!, /simp only/)
    await workbench.keyboard.press('Enter')
    const fixed = await waitFor('the fix made', text, (t) => t !== TEXT, 10_000)
    assert.match(fixed, /^.*\n  simp only \[.*h.*\]\nexample/)
    // The same from the message's `[apply]`, which has to match what Lean calls the fix.
    await setText(TEXT)
    const apply = frame.locator('.lean-apply')
    await waitFor("the message's [apply]", async () => {
      await workbench.mouse.move(0, 0)
      await frame.locator('.cm-line').nth(1).locator('[class*="lean-info"]').first().hover({ timeout: 1000 }).catch(() => undefined)
      await apply.waitFor({ timeout: 1500 }).catch(() => undefined)
      return apply.count()
    }, (n) => n === 1, 30_000)
    await apply.click()
    assert.equal(await waitFor('the suggestion applied', text, (t) => t !== TEXT, 10_000), fixed)
    // `h`, but not the other example's.
    api.select(uri, at(0, 21))
    await waitFor('the uses', () => frame.locator('.name-use').allInnerTexts(), (all) => all.join() === 'h,h', 30_000)

    // This gives another number each time Lean checks the file.
    await setText('#eval IO.monoNanosNow\nexample (a b : Nat) (h : a = b) : b = a := by\n  exact h.symm\n')
    const time = () => vscode.languages.getDiagnostics(uri).map((d) => d.message).find((m) => /^\d+$/.test(m))
    const first = await waitFor('the first time', time)
    api.select(uri, at(2, 2))
    await waitFor('the goal', () => api.infoview.text(), (t) => t.includes('⊢ b = a'))
    await workbench.keyboard.press('Control+Shift+X')
    await waitFor('another time', time, (t) => t !== first)
    // The infoview and the page carry on with the file as Lean has it now.
    api.select(uri, at(1, 0))
    api.select(uri, at(2, 2))
    await waitFor('the goal after the restart', () => api.infoview.text(), (t) => t.includes('⊢ b = a'))
    await setText('example (a b : Nat) (h : a = b) : b = a := by\n  exact nonsense\n')
    await waitFor("Lean's error for the next edit", () => vscode.languages.getDiagnostics(uri).map((d) => d.message).join(), (m) => /nonsense/.test(m))
  } finally {
    await setText(before)
    await browser.close()
  }
})

test("F12 on a name defined in Lean itself opens its file in our editor, read-only", async () => {
  const { chromium } = await import('playwright-core')
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${process.env.LEAN_MN_DEBUG_PORT}`)
  try {
    const workbench = browser.contexts()[0]!.pages()[0]!
    const frame = await waitFor('our page', async () => {
      for (const f of workbench.frames()) {
        if (!f.isDetached() && (await f.locator('.cm-content').count().catch(() => 0)) > 0) return f
      }
      return undefined
    })
    await frame.locator('.cm-line').first().click()
    // In `Nat`, on the first line.
    const nat = 'example (a b : '.length + 1
    api.select(uri, at(0, nat))
    await waitFor('the cursor in Nat', () => api.selection(uri), (s) => s.start.line === 0 && s.start.character === nat, 10_000)
    await workbench.keyboard.press('F12')
    const prelude = await waitFor(
      "our editor for Lean's own file",
      () => {
        const input = tabs().find((tab) => tab.input instanceof vscode.TabInputCustom && /Prelude\.lean$/.test(tab.input.uri.path))?.input
        return (input as vscode.TabInputCustom | undefined)?.uri
      },
      () => true,
      30_000,
    )
    const selection = await waitFor('the definition selected', () => api.selection(prelude), (s) => s.start.line > 0, 10_000)
    const document = vscode.workspace.textDocuments.find((d) => d.uri.toString() === prelude.toString())!
    assert.equal(document.getText(new vscode.Range(selection.start.line, selection.start.character, selection.end.line, selection.end.character)), 'Nat')
    // No text editor for it, so no infoview of the Lean extension's.
    assert.ok(!tabs().some((tab) => tab.input instanceof vscode.TabInputText && /Prelude\.lean$/.test(tab.input.uri.path)))
    // Read-only: typing doesn't change it.
    await workbench.keyboard.type('x')
    await new Promise((resolve) => setTimeout(resolve, 300))
    assert.ok(!document.isDirty)
    // Whether Lean checks a file open only in our editor: shown, not tested, as it may take a while.
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', prelude, new vscode.Position(selection.start.line, selection.start.character))
    console.log(`    (Lean's hover info in Prelude.lean, open only in our editor: ${hovers.length > 0 ? 'given' : 'none'})`)
  } finally {
    const others = tabs().filter((tab) => tab.input instanceof vscode.TabInputText || (tab.input instanceof vscode.TabInputCustom && tab.input.uri.toString() !== uri.toString()))
    await vscode.window.tabGroups.close(others, true)
    await browser.close()
  }
})

export async function run() {
  const extension = vscode.extensions.getExtension<TestApi>('richard-shepherd.lean-mn')
  assert.ok(extension, 'The extension is not loaded')
  api = await extension.activate()
  uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0]!.uri, 'Test.lean')

  // The tests read the goals as Lean's text.
  await vscode.workspace.getConfiguration().update('leanMN.infoview.mathNotation', false, vscode.ConfigurationTarget.Global)

  const failures: string[] = []
  for (const { name, fn } of tests) {
    try {
      await fn()
      console.log(`  ✓ ${name}`)
    } catch (e) {
      console.log(`  ✗ ${name}\n    ${(e as Error).message}`)
      failures.push(name)
    }
  }
  if (api.errors.length > 0) {
    console.log(`  ✗ the pages reported errors:\n    ${api.errors.join('\n    ')}`)
    failures.push('page errors')
  }
  if (failures.length > 0) throw new Error(`${failures.length} of ${tests.length} tests failed`)
  console.log(`  All ${tests.length} tests passed`)
}
