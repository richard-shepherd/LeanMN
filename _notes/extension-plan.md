# LeanMN — VS Code Extension Plan

What's left to build. E0 to E4 (the custom editor, Lean's errors, the infoview, the keys) are built, and so are the features listed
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

## Next
Nothing is planned: his notes from the book decide. Undo and redo stay fixed (he agreed): few remap them, and
VS Code's own handling makes them the riskiest.

## If publishing on the Marketplace
He asked about it in session 50, and registered the publisher `richard-shepherd`. The `.vsix` can be uploaded by hand at marketplace.visualstudio.com/manage, without a token (Azure DevOps's global
tokens are retired on 2027-01-27). First: an icon, a README for users only, a `repository` in `vscode/package.json`, and the licences of the
libraries bundled in (MathLive, CodeMirror, codicons and others).

## Later: more editor features from VS Code
Each feature: the page asks the extension, the extension asks VS Code's `vscode.execute*Provider` commands, or Lean itself
through the Lean extension's client (as for suggestions), and the page draws the result, usually with a CodeMirror package.
Summarise each to the user before building it. Done: Go to Definition, Go to Line, Find and Replace, the line commands,
autocompletion, Rename, quick fixes, highlighting a name's uses, and Restart File.

1. Autocompletion is built. Maybe later: Lean names in math fields, and lemmas' types in MN in the documentation panel.
2. If the user misses them: **Find All References** (Shift+F12, `vscode.executeReferenceProvider`, results in a list), **Peek
   Definition** (Alt+F12), and Lean's other commands that act on the active text editor, such as Restart Server.
3. Lower: Outline view, breadcrumbs, Go to Symbol in File (Ctrl+Shift+O). Multiple cursors (Ctrl+D,
   Alt+click) are a small CodeMirror add-on; he has Ctrl+D as Copy Line Down, so ask which key he wants. With only
   CodeMirror's fixed keys so far: select line, bracket matching and others.

## If he asks: bracketed arguments in MN
Drawing arguments such as the `(x - 1)` of `sq_nonneg (x - 1)` as real MN, as session 53's look for variables leaves them half in the math's font.
The brackets show where they start and end; unbracketed ones stay text, as `mul_comm a b` would look like a product. It's a bigger step:
`scanner.ts` and `slot.ts` don't handle arguments, and it has to be decided whether typing `(` after a lemma opens a field.

## If he asks: more of the infoview in MN
Goals still shown as Lean's text (`Even n`, `↑n`; see `parked.md`, (f)), messages, and highlighting only the part a tactic
changed, or Lean's hovers on drawn math (both need drawn parts matched to Lean's, so a lot more work).

## Risks
- **The Lean extension's internals** may change in an update (last checked against v0.0.247), and so may its infoview's
  files. We check for what we use at start (`leanCheck.ts`). Run `npm run test:lean` after it updates.
- **VS Code's internal `reopenActiveEditorWith`**: `npm run test:vscode` covers it.

## Proposed: a typing survey (session 54, awaiting his OK)
A script that types real Lean lines into the page, one key at a time, and compares what's saved with the original. The other surveys start from
finished Lean, so none of them presses a key. A throwaway trial typed 400 lines (200 from Mathlib's `Archive/Imo`, 200 from the fixtures; ASCII and
`≤ ≥ ≠` only) in about a minute: 356 were the same, 19 differed only in brackets, 25 differed in more. Repeated at 80 ms a key:
- `2 ^ (3 * (n / 3) + t)` saves `2 ^ ((3 * (n / 3))) + t)`, with a bracket too many.
- `N'aux a n < i + 1` loses the `+ 1`.
- `(x + y).card` saves `(x + y).c * ard` when `c` is a variable, and `(f x).foo` saves `(f x).f * oo`.
- `h.1` saves `h * 1` (`p.1` is in `parked.md` as notation, but this changes the meaning).
- `f x ^ 2` saves `f (x ^ 2)`: the known oddity.

Not repeated slowly, so perhaps only from typing too fast: `≤` at the start or end of a line, typed `<=`, saved as `< =`.
