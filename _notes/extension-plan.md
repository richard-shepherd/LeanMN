# LeanMN — VS Code Extension Plan

What's left to build. E0 to E3 (the custom editor, Lean's errors, the infoview) are built, and so are the features listed
in `discussion-notes.md`, "What's built". What was found while building them is in `technical-notes.md`, and the original
plan is in git (before session 33).

## Goal
A VS Code extension that adds **another way to open a `.lean` file**: our editor, with the math drawn and typed as MN.
Lean's errors are shown in place, and the standard infoview, hosted by us, follows our cursor. The normal text editor
stays available, and VS Code, the Lean extension and Claude in VS Code keep working as usual.

**Not for now:** publishing on the Marketplace (a local `.vsix` is enough), replacing the Lean extension, Claude seeing the
selection in our editor, goals drawn in MN.

## Architecture
```
VS Code
├─ Lean extension (leanprover.lean4) ── Lean server (checks the file)
│     ▲ its client: requests, diagnostics, RPC
├─ Our extension (extension host, Node)
│     ├─ custom editor provider for *.lean ── the document (VS Code's TextDocument)
│     └─ infoview panel provider
├─ Our editor (webview): the page from src/, CodeMirror + MathLive
└─ Infoview (webview): @leanprover/infoview
```
- The page reaches its host only through `EditorHost` (`src/editor/host.ts`). The document belongs to VS Code.
- The Lean extension's internals are used in one module, `vscode/src/lean.ts`.

## Next: editor features from VS Code
Each feature: the page asks the extension, the extension asks VS Code's `vscode.execute*Provider` commands, and the page
draws the result, usually with a CodeMirror package. Summarise each to the user before building it. Done: Go to Definition,
Go to Line, Find and Replace.
3. **Autocompletion** of lemma and tactic names: Ctrl+Space and as you type, in the text (maybe in math
   fields later). `@codemirror/autocomplete`, fed by `vscode.executeCompletionItemProvider`. Probably the
   biggest gap for someone learning Mathlib's names. Medium.
   **Summarised to him at the end of session 31 (his OK awaited):** in the text only (math fields keep MathLive's
   popup; Lean names in math later). Lean's suggestions through the extension (`executeCompletionItemProvider` at
   the cursor, as VS Code's editor gets them); Lean asked again only after `.` or at a new word, the list narrowed
   in the page meanwhile; accepting applies the item's edit. Looks like VS Code's: kind icon, name with the typed
   part bold, type beside it, documentation panel for the highlighted item (resolved as you move). Keys: ↑/↓,
   Enter or Tab to accept, Escape; Ctrl+Space as a remappable LeanMN command. **His choice:** (a) the list as you
   type, after a short pause (recommended), or (b) only on Ctrl+Space and after `.`. Built in steps (list and keys,
   then the documentation panel). Tests: browser test with stand-in suggestions; VS Code test with a stand-in
   provider for `.lean` (no Lean extension there); `test:lean` against real Lean.
4. **Quick fixes: Ctrl+. and a lightbulb.** `vscode.executeCodeActionProvider`, then apply the action's
   edit (or run its command). Lean and Mathlib offer some, including "Try this" suggestions. Small to medium.
5. Then, if the user wants them (each small; agreed in session 26: summarised together, and the ones he picks built as one batch, with multiple cursors): **highlighting other uses of the name under
   the cursor** (`vscode.executeDocumentHighlights`), **Find All References** (Shift+F12,
   `vscode.executeReferenceProvider`, results in a list), **Rename** (F2, `vscode.executeDocumentRenameProvider`,
   a `WorkspaceEdit`), **Peek Definition** (Alt+F12), **Lean's own commands** that act on the active text
   editor, such as Restart File (also not done in E3's infoview).
6. Lower: Outline view, breadcrumbs, Go to Symbol in File (Ctrl+Shift+O). Multiple cursors (Ctrl+D,
   Alt+click) are a small CodeMirror add-on. **Line commands done in session 31** (`lineCommands.ts`): copy, move
   and delete lines, indent, outdent, line and block comments, insert line below, as LeanMN commands with VS Code's
   default keys. Still only CodeMirror's fixed keys: select line, bracket matching and others.

## Then
- **E4 — Settings, polish, packaging.**
  - How the math looks becomes VS Code settings (the temporary controls were removed in session 18,
    leaving the user's choices fixed in `style.css`), and so do colours (or the
    theme's), math in comments, and the live preview. *(The first settings, for the line numbers, were brought forward
    to session 27 at the user's request: `leanMN.lineNumbers.show`, `.size`, `.color`, `.cursorLineColor`, read in
    `vscode/src/lineNumbers.ts` and sent to the page as a `lineNumbers` message, applied while it's open. Settings
    for the rest should follow the same pattern.)*
  - Our keys become remappable VS Code key bindings. *(Ctrl+M and Ctrl+L done in session 25, so that VS Code's
    chords such as Ctrl+K Ctrl+M work. Left: Ctrl+Shift+Enter, still also caught by the page.)*
  - A `.vsix` for installing in the user's normal VS Code, not only the development window.

## Risks
- **The Lean extension's internals** may change in an update (last checked against v0.0.246), and so may its infoview's
  files. Run `npm run test:lean` after it updates.
- **VS Code's internal `reopenActiveEditorWith`**: `npm run test:vscode` covers it.
