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

## Left from the typing survey (session 54)
What `npm run survey:typing` still lists as different, all rare: `(a + b` with `+ c)` on the next line gets a `)` too many (not if the first line
ends in an operator); `<|`; `S\{0}` with no spaces; `(f .fst)`; `ℤ√d` in Mathlib's `(n : ℤ√d).im`. And `f n!^2` is still `f ((n !) ^ 2)`, unlike `f x^2`.

## Proposed: validating on all of Mathlib (session 55, his idea, not agreed yet)
**Decided (user):** it is a tool for our own validation, not for advertising. Typing matters most: what is typed is either drawn as MN and saved as
equivalent Lean (extra brackets are fine), or stays as raw Lean, unaltered. No 10-hour run for now. The aim is worded in
`discussion-notes.md`, under Typing. **Not decided:** whether to start 1 and 2. Fields turning into raw Lean by themselves is a step of its own, before 4.
**The survey mustn't get stuck** on valid Lean that our rules don't cover (user): it should switch to Lean, as he would with Ctrl+L, and finish the line.
**Ctrl+L loses what was typed when math has no Lean version** (tried in session 55), as `editAsLean` falls back on `convertLatexToAsciiMath`: `fun x => x^2+1`
becomes `f u n x=>x^2+1`, `x \smul y=g` becomes `x y=g`, and `x^2/` becomes `(x^2)/(())`. Fix this first, by keeping the keys typed or something like it: the
fallback and the survey both need it.
Mathlib has about 329,000 lines with math in proofs and statements. Typing 1,500 at random took 157 s, so all of them would take about 10 hours.
1. Fix what those 1,500 found, typed as Lean (14 different, 6 brackets): `a :: l`, `(R := R)`, `→₀`, `.{u}`, `s(a, b)`, `V(H)`, `≤c`, `s.get? n`, `⋃₀`, `if h : … then`,
   `⟨x, hx⟩` after `(hx : …)`, `(fun n => …)`. Look into the 59 refused though we draw all their math, such as `x % 2 = y % 2 ↔ …`: some may be the script's fault.
2. Drawing, no browser: every line of Mathlib, not 40 a file, either converts back to the same Lean or is left as it is.
3. Lean's parser as the judge of what's saved, not ours, as a mistake in our parser hides itself. Needs each file's own notation and `open`s.
4. Typing: a larger sample, different each time, then all of it in a run that can be stopped and resumed.
