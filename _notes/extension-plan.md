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

## Next: integrals (agreed, session 58)
He chose the textbook look from mock-ups: limits beside the sign, and a `dx` at the end, which also shows where the integral ends.
- **Forms:** `∫ x in a..b, f x`, `∫ x, f x`, `∫ x : ℝ, f x`, `∫ x in s, f x`, each with or without `∂μ` (drawn as dμ(x)), and `∫⁻` with a small pale minus. Mathlib has 3,400 statements that stop on `∫`.
- **Lean:** the body is at level 60, so it takes in `+` but not `=`, and the measure at 70 (`Mathlib/MeasureTheory/Integral/`).
- **To work out:** typing it, as in `\int_a^b x^2 dx`, where `dx` would be a product or a name now, and which variable it's over is only known at the end.

## After that: validating on Mathlib, step 4 (a session of its own)
A tool for our own validation, not for advertising (user, session 55). The aim is in `discussion-notes.md`, under Typing. No 10-hour run for now. Steps 1 to 3 are done.
- **Lean's parser as the judge** of what's saved, not ours, as a mistake in our parser hides itself. It needs each file's own notation and `open`s.
- Then larger typing samples, different each time.
- **Other Lean than Mathlib** (his idea, session 56): teaching repositories and Compfiles are surveyed. Suggested, not agreed: take step 4's samples from them too, then a sample from the wild, a few
  files from each project. Sources and results: `technical-notes.md`, "Is Mathlib typical?".

**Known, and rare.** Typing: `/` after a sum takes in all of it, so `∑ k ∈ s, x k / 2` typed as in Lean is saved as `(∑ k ∈ s, x k) / 2`, with no sign of it (found by `survey:typing`; worth fixing first); a `\command` typed over selected math loses its backslash (`\pi` gives `pi`), and `f.comp .fst` loses its space (both found in session 58); clicking away, or ↓, while a `\command` is being typed drops the command, even `\alpha`; `V(H)`, `E(G)` and `H ≤c G` look like products; `cfcₙHom`, with letters after a subscript, is split, and so are `ρY` and `Memℓp`, with a letter that has a command (`\rho`) next to others; `1 * (-a)` typed as `1(-a)` after a function's arguments, and
`b * (a + 1)!` as `b(a+1)!` there, are more arguments; `⟨_, hx⟩ a` gets a `*`; `(a + b` with
`+ c)` on the next line gets a `)` too many; `letI : ` after a calc step; `f n!^2` is `f ((n !) ^ 2)`, unlike `f x^2`. `fun x : ℝ ↦ x` as math needs brackets, as the `:` ends the math. Editing a drawn line: 11 of Mathlib's 198,027 would change by more than
brackets, such as `x * y` drawn as `xy` when `xy` is a name too, and `MOD` and `ZMOD` in one line.

After that, his notes from the book decide. Undo and redo stay fixed (he agreed): few remap them, and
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
