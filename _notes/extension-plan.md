# LeanMN — VS Code Extension Plan

What's left to build. E0 to E4 (the custom editor, Lean's errors, the infoview, the keys) are built, and so are the features listed
in the `README.md`. What was found while building them is in `technical-notes.md`, and the original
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

## Speed: closed
Closed by him in session 67, as it's all seemed fine since session 62's changes. Only reopen it if he reports a problem. Then ask what LeanMN's output says for that time (lines with "Slow:"), or whether it says nothing, and whether it was with the mouse or the keyboard.
Findings: `technical-notes.md`, "How fast it feels". Hover and typing in text are done, and slow moments are noted in LeanMN's output (session 62).
1. **Selecting and copying:** no test shows them slow. Go by what's noted while he works. If nothing is noted when it feels sluggish, it's either under 50 ms, so add a finer check for a while, or outside our pages.
2. **Typing math:** profile it further. A key takes 15 to 20 ms of work, and is shown in about 20 (35 for the slowest tenth). It's spread between MathLive, our handling of keys, and the preview.
   How to measure it: `technical-notes.md`, "Measuring the page".

## Proposed: typing math on several lines
Raised by him in session 69, with 2.5.8 of the book (`∃ a b c d : ℕ,` and four lines joined by `∧`): it's drawn well, but can't be entered in any obvious way. **Waiting for his OK.**
Found by typing it into the test page:
- Enter only closes the field, so a new line takes a second Enter. Shift+Enter does the same as Enter.
- After a line ending in `,` (as after `∃ …,`), `→`, `↔`, `%` or `∈`, no field opens on the next line (`canContinue` in `slot.ts` doesn't have them), so it's typed as text. After `∧`, `=`, `+` and `(` one does.
- On a line added between two lines of an expression that's drawn, no field opens either, though `findSlot` says it should: cause not looked into.
- Backspace at the start of a line's field, and Delete at its end, only close the field. Nothing joins or splits lines.

The proposal:
1. A field opens on the next line after any unfinished line, and on a line added in the middle.
2. Enter at the end of unfinished math starts the next line, in a field, lined up with the math. At the end of finished math it only closes the field, as now.
3. Shift+Enter in a field splits the line at the cursor. Not inside a fraction, exponent or root, or where it would change what the Lean means: a note says so.
4. Backspace at the start of a line joins it to the one above, and Delete at the end joins the next.

## Validating on Mathlib: what's left
A tool for our own validation, not for advertising (user, session 55). The aim is in `discussion-notes.md`, under Typing. No 10-hour run for now. Steps 1 to 4 are done (session 68): Lean's parser is the judge, of Mathlib, the teaching repositories and Compfiles.
- **Now and then:** `npm run survey:typing -- --wide`, 2,000 other lines each time (4 minutes).
- **Other Lean** (his idea, session 56): a sample from the wild, a few files from each project, is left for later, as it needs downloading. Sources and results: `technical-notes.md`, "Is Mathlib typical?".

**Known, and rare.** Typing: `π ⌊x⌋₊`, for counting primes, is saved as `π * ⌊x⌋₊`, as π is taken for the number (session 66; Lean reports it, and a line that has it already keeps it); `a^(t+2)*b`, without spaces, saves `a ^ ((t + 2) * b)`, as the `)` doesn't leave the exponent, though `p^2*a` is right (session 65; it shows in the exponent as it's typed); `max |t| |s|` saves `max |t| * |s|`; a name made only of variables' letters is a product, as decided, so `c ≠ mx` and `s.sup fC` are split if `m`, `x`, `f` and `C` are declared; `∑ k ∈ s, …` typed as Lean, with its comma, leaves the field as plain Lean, so what's typed as math after it isn't converted: `(∑k∈range n,x k)(1+1/n)` gets no `*`, and `ab` stays `ab` (cause found in session 68; Lean reports both). The same after a `fun`, as in `f=fun x:ℝ=>x^5 -ax+b`; `inertiaDegIn 𝓟D B` is split; `(x↦a/x)''Ici b` stays as typed, without a `fun`, so Lean reports it; a `\command` typed over selected math loses its backslash (`\pi` gives `pi`), and `f.comp .fst` loses its space (both found in session 58); `x\^-\^1` in an integral as in a textbook isn't understood, though `x\-1` is; `|x/2|` says "unmatched bracket", as its last bar is typed in the fraction. A `:=` after it puts that right, but leaving it with Enter or ↓ doesn't, and it stays marked as not saved (checked in session 61); a slip such as `"` in an empty box of a fraction stays in the field, which says it isn't saved, rather than turning it into Lean; clicking away, or ↓, while a `\command` is being typed drops the command, even `\alpha`; `V(H)`, `E(G)` and `H ≤c G`, newly typed, look like products; `cfcₙHom`, with letters after a subscript, is split, and so are `ρY` and `Memℓp`, with a letter that has a command (`\rho`) next to others; `1 * (-a)` typed as `1(-a)` after a function's arguments, and
`b * (a + 1)!` as `b(a+1)!` there, are more arguments; `⟨_, hx⟩ a` gets a `*`; `(a + b` with
`+ c)` on the next line gets a `)` too many; `letI : ` after a calc step; `f n!^2` is `f ((n !) ^ 2)`, unlike `f x^2`. `fun x : ℝ ↦ x` as math needs brackets, as the `:` ends the math. Editing a drawn line: 15 of Mathlib's 217,000 would change by more than
brackets (`npm run survey:lean`), such as `x * y` drawn as `xy` when `xy` is a name too, `C * ‖x‖` if `C` looks like a function, `MOD` and `ZMOD` in one line, and a file's own `R≥0`, `ℤ>0` and `I^N`.
From 2,000 lines typed in session 68: `a / a !` is saved as `(a / a)!`, as the space leaves the fraction; `min δs δt`, typed as math, gives δ * s; names ending in `''`, as in `f''s` without spaces, are names to Lean too; after Ctrl+M inside `⟨…⟩`, `fun h => ` is taken for a name; `Ioc b⁻¹a⁻¹` and `iUnion {1,2,3} a`, typed as math, become products; a file's own `ℤ>0` is split; and `⟨?_, ⟨2*l-1, ?_⟩, …⟩`, typed as math from the start of a line, came out scrambled, which hasn't been looked into or typed by hand. A line that ends with `/`, to go on with on the next, isn't saved as it's typed: the page says so.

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

## If he asks: more arguments in MN
What `use` is given is done (session 65), and so are `⟨…⟩` and the values of `set` and `let` (session 67; `TermKind` in `scanner.ts`). `exists` takes the same as `use`, so would only need its name beside it there.

**Bracketed arguments:** drawing those such as the `(x - 1)` of `sq_nonneg (x - 1)` as real MN, as session 53's look for variables leaves them half in the math's font.
The brackets show where they start and end; unbracketed ones stay text, as `mul_comm a b` would look like a product. It's a bigger step:
`scanner.ts` and `slot.ts` don't handle the arguments of lemmas, and it has to be decided whether typing `(` after a lemma opens a field.

## If he asks: more of the infoview in MN
Goals still shown as Lean's text (`Even n`; see `parked.md`, (f)), messages, and highlighting only the part a tactic
changed, or Lean's hovers on drawn math. The editor's hover matches drawn symbols to the Lean (`mathSymbols.ts`), which could be used here, but the infoview's
hovers come from Lean's own elements, not from positions in a file.

## Risks
- **The Lean extension's internals** may change in an update (last checked against v0.0.247), and so may its infoview's
  files. We check for what we use at start (`leanCheck.ts`). Run `npm run test:lean` after it updates.
- **VS Code's internal `reopenActiveEditorWith`**: `npm run test:vscode` covers it.
