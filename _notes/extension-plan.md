# LeanMN — VS Code Extension Plan

What's left to build. E0 to E3 (the custom editor, Lean's errors, the infoview) are built, and so are the features listed
in `discussion-notes.md`, "What's built". What was found while building them is in `technical-notes.md`, and the original
plan is in git (before session 33).

## Goal
A VS Code extension that adds **another way to open a `.lean` file**: our editor, with the math drawn and typed as MN.
Lean's errors are shown in place, and the standard infoview, hosted by us, follows our cursor, with its goals in MN. The normal text editor
stays available, and VS Code, the Lean extension and Claude in VS Code keep working as usual.

**Not for now:** publishing on the Marketplace (a local `.vsix` is enough), replacing the Lean extension, Claude seeing the
selection in our editor.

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
- The Lean extension's clients are reached through `vscode/src/lean.ts`. We also use its files, settings, key and the infoview's markup in
  other files: `vscode/src/leanCheck.ts` lists all of it.

## Next: editor features from VS Code
Each feature: the page asks the extension, the extension asks VS Code's `vscode.execute*Provider` commands, or Lean itself
through the Lean extension's client (as for suggestions), and the page draws the result, usually with a CodeMirror package.
Summarise each to the user before building it. Done: Go to Definition, Go to Line, Find and Replace, the line commands,
autocompletion, and Rename.

1. Autocompletion is built. Maybe later: Lean names in math fields, and lemmas' types in MN in the documentation panel.
2. **Quick fixes: Ctrl+. and a lightbulb.** `vscode.executeCodeActionProvider`, then apply the action's
   edit (or run its command). Lean and Mathlib offer some, including "Try this" suggestions. Small to medium.
3. Then, if the user wants them (each small; agreed in session 26: summarised together, and the ones he picks built as one batch, with multiple cursors): **highlighting other uses of the name under
   the cursor** (`vscode.executeDocumentHighlights`), **Find All References** (Shift+F12,
   `vscode.executeReferenceProvider`, results in a list), **Peek Definition** (Alt+F12), **Lean's own commands** that act on the active text
   editor, such as Restart File (also not done in E3's infoview).
4. Lower: Outline view, breadcrumbs, Go to Symbol in File (Ctrl+Shift+O). Multiple cursors (Ctrl+D,
   Alt+click) are a small CodeMirror add-on; he has Ctrl+D as Copy Line Down, so ask which key he wants. With only
   CodeMirror's fixed keys so far: select line, bracket matching and others.

## If he asks: more of the infoview in MN
Goals still shown as Lean's text (`Even n`, `↑n`; see `parked.md`, (f)), messages, and highlighting only the part a tactic
changed, or Lean's hovers on drawn math (both need drawn parts matched to Lean's, so a lot more work).

## Then
**E4: settings, polish, packaging.** Summarise it and get his OK first.
- **Settings** for how the math looks (now fixed in `colours.css`: `--math-size`, `--math-thickness`; the
  infoview's size is in `infoview.css`), colours (or the theme's), math in comments, the live preview, and dimming
  tactic text (off by default). Follow the line numbers' pattern (`vscode/src/lineNumbers.ts`).
- **The infoview's key** (Ctrl+Shift+Enter) as a setting: it's still also caught by the page (`vscode/src/keys.ts`). So are
  F12, Alt+←/→ (`goToDefinition.ts`), F3 (`find.ts`), and undo and redo (`math.ts`), which have no VS Code binding of ours. The
  other commands' keys are already remappable.
- **A `.vsix`** for his normal VS Code, not only the development window. Check the key bindings again with it.

## Risks
- **The Lean extension's internals** may change in an update (last checked against v0.0.247), and so may its infoview's
  files. We check for what we use at start (`leanCheck.ts`). Run `npm run test:lean` after it updates.
- **VS Code's internal `reopenActiveEditorWith`**: `npm run test:vscode` covers it.
