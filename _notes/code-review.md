# Code review, 2026-12-21

For a later session to judge: check each finding, decide with the user what to change, then delete this file (put what
lasts in `technical-notes.md`). **No code was changed.** Reviewed at commit `8ffee69`; line numbers are from there.

How each finding was established:
- **Run**: seen happening, in our own code or in real Lean. What was run is stated, and what wasn't.
- **Read**: follows from the code, but not seen happening.
- **Suspected**: depends on something not checked.

## Summary
The design is sound: small edits, one at a time, checked against a version, with VS Code owning the file. Drawing agrees
with typing back very well (45,151 random statements, none changed meaning on the way Lean → MN → Lean). The main problems:

| | Finding | Established | Severity |
|---|---|---|---|
| A1 | Edits left out of the document after a refusal, with nothing to show it | Run (simulated) | High |
| A2 | Changing `𝓝` to `𝓤` (and similar) corrupts the character in the file | Run (simulated) | High |
| B1 | Several common things typed as MN give Lean that Lean rejects: `x^{-1}`, `√f(x)`, `n! - 1`, nested bars, repeated `\` | Run (real Lean) | High |
| B2 | `n mod (m/k)` is saved as `(n % m) / k` | Run (real Lean) | High: wrong meaning, no error |
| A3 | A refused edit with no new text after it is refused for ever | Run (page half only) | Medium |
| A4 | Rename can stop halfway, in a box that can't be closed | Run (the cause), Read (the effect) | Medium |
| C1 | `n % 2 * k` is drawn as n mod 2k | Run | Medium: misleading |

**Suggested order:** A1, A2, B2, B1, then A3 and A4, each with its test; then the tests in section F; then refactoring.
The tests come before the refactoring because they are what makes it safe.

---

## A. What could damage a file

### A1. Edits stranded after a refusal (Run, simulated)
`vscode/webview/documentSync.ts:106`, `rejected()` only clears `sent`. Its comment says the edit is sent again "when the new
version arrives", but the new version normally arrives **first**: the extension sends `text` as soon as the document
changes (`extension.ts`, `onDidChangeTextDocument`), and `rejected` only when the out-of-date edit reaches it.

1. The page sends an edit. Meanwhile something else changes the document (Claude, a formatter, git, VS Code's Undo).
2. The page gets `text`. `received()` merges correctly and calls `edited()`, which does nothing as `sent` is still set.
3. The page gets `rejected`. `sent` is cleared, and nothing sends the merged edits.

The page shows the user's typing and the document doesn't have it, until the next edit in the page. Saving then saves a file
without it, and closing the tab loses it.

- **Evidence:** 20,000 random races with messages in the extension's order: 7,211 ended with page edits missing from the
  document. The races are far denser than real use, so that isn't a rate to expect. No edit made elsewhere was lost.
- **Why the tests pass:** `test/documentSync.test.ts` ("an edit refused because of a change elsewhere…") has the
  refusal arrive first.
- **Fix, tried in the simulator:** remember the base the edit was sent with; in `rejected()`, if `known.version` is no
  longer that base, call `edited()`. Result: 0 of 20,000 stranded, nothing lost on either side.
- **Not run** in a real VS Code.

### A2. Characters outside the basic plane are corrupted (Run, simulated)
`src/editor/minimalChange.ts` compares UTF-16 units, so its edit can start or end inside a surrogate pair. All of
U+1D400–1D7FF shares its first unit, including `𝓝`, `𝓟` and `𝓤` (Mathlib's filters), `𝕜` and `𝒫`. VS Code doesn't
allow a range to cut a pair, and widens or moves it (`validateRange` in its text model, read in the downloaded 1.148.0).

| Change in the page | What the document gets |
|---|---|
| `x 𝓝 y` → `x 𝓤 y` | `x � y` |
| `x 𝓝 y` → `x 𝓤𝓝 y` | `x ��𝓝 y` |
| `x 𝓤𝓝 y` → `x 𝓝 y` | `x  y` (both gone) |

- **Evidence:** our real `minimalChange`, with VS Code's rule copied into the probe. Not run end to end. By reading, the
  extension then sees text it didn't expect and sends it to the page, where "theirs wins" puts the damage on screen too.
- **Fix:** in `minimalChange`, move the start back and the end forward if either is inside a pair. Check other places that
  cut text by unit: `rebase` and `bringIn` use the same function.
- **Test:** pairs sharing the first unit, and sharing the second; plus one case in `test:vscode`.

### A3. A stale base never recovers (page half Run, extension half Read)
If an edit is refused and no `text` follows, the page keeps sending the same old base and is refused each time, silently.
Two ways the extension might get there:
- `applyEdit` returns false, for a file VS Code won't edit. `isReadOnly` (`definitions.ts`) only knows `.lake` and `.elan`.
- The version changes with no `contentChanges`, which the change handler ignores.

**Fix:** send the current version and text with every refusal. That also makes A1 simpler to reason about, as a refusal then
always carries what's needed to recover. If edits keep being refused, tell the user.
**Judged (session 41):** that doesn't help when `applyEdit` returns false, as the version is the same, and resending at once could
loop for ever. Resend only if the version has changed; otherwise tell the user.

### A4. Rename can stop halfway (`src/editor/rename.ts:120-142`, `vscode/src/renames.ts`)
- **Run:** Lean's positions are brought up to date with `mapPos(from, 1)` and `mapPos(to, -1)`. If the text changed on both
  sides of a use while Lean was answering, that gives an empty or backwards range, and CodeMirror throws `RangeError: Invalid change
  range 53 to 9`. A change only after the uses is fine.
- **Read:** nothing catches it (`accept()` isn't awaited), so the box stays, read-only, saying "Renaming…". By then the
  other files have already been changed.
- **Read:** the document's version is checked before the other files are changed, but not again before the page's own edits.
- **Fix:** if the page's text changed at all while waiting, say so and ask to try again, *before* touching other files. Catch
  errors and make the box usable again. Best of all, one `WorkspaceEdit` for all files, so there is a single undo; look first at why the page
  makes its own edits (its undo history).

### A5. A brief wrong edit while a field is open (Run with a stub)
In `received()`, `known` is set before `setText`. With math open, `setText` → `beforeReload` → `keepChanges` dispatches,
which calls `edited()` while the page still has the old text. So an edit undoing the other side's change is sent, and then
put right by a second one (the second part by reading). The file ends up right, but Lean, autosave and Undo see the wrong text.
**Fix:** a flag that holds `edited()` back during `received()`.

### A6. Smaller points (Read)
- **Overlapping changes:** `rebase` treats each side's changes as one span, so if they overlap, *all* the page's unsent edits
  are lost, including those far from the clash. Tidying the whole of an untidy file on the first edit makes that span large.
  Rare, but a line-by-line merge would lose less.
- **Tidying** also strips trailing spaces inside multi-line strings, which changes the string.
- **`editAsLean`** on math with no Lean version puts AsciiMath in the file.
- **`sendAsTyped`:** overlapping suggestions can turn it off early; an answer that never comes leaves it on, so trailing
  spaces stay in the file.
- **The infoview's `applyEdit`** ignores document versions, and file create and rename operations. `insertText` uses a cursor that could
  be out of date.
- **Math with no Lean version** leaves the old Lean in the file, and only the page remembers what was typed. That's
  documented, but closing the tab loses it without a prompt.

---

## B. MN → Lean

### B1. Output that Lean rejects (Run in real Lean, v4.37.0-rc2, with the Scratchpad's Mathlib)
Each "saved as" is `fromLatex`'s own output. Lean's error shows in place, so nothing is silently wrong, but the user typed
correct math, and is new to Lean.

| Typed | Saved as | What Lean does | Should be |
|---|---|---|---|
| `x^{-1}`, `x^{-n}` | `x ^ -1` | Error: needs brackets | `x ^ (-1)` |
| `\sqrt{f(x)}` | `√f (x)` | Reads `(√f) x`: type mismatch | `√(f (x))` |
| `n!-1` | `n ! - 1` | Reads `n` applied to `!(-1)`: "Function expected" | `(n !) - 1` |
| `n!!`, `\|n!\|` | `n ! !`, `\|n !\|` | Error, for the same reason | `(n !) !`, `\|(n !)\|` |
| `\|\|x\|-1\|` | `\| \|x\| - 1\|` | Error: no space allowed after the first bar | `\|(\|x\| - 1)\|` |
| `\|1-\|x\|\|` | `\|1 - \|x\| \|` | Error | `\|1 - (\|x\|)\|` |
| `s\setminus t\setminus u` | `s \ t \ u` | Error: `\` doesn't chain | `(s \ t) \ u` |
| `s\cap t\setminus u` | `s ∩ t \ u` | Error | `(s ∩ t) \ u` |

- Every form under "should be" was run too, and Lean reads it as meant.
- **Checked as fine:** `n ! + 1`, `n ! * m`, `√(-x)`, `√(∑ …)`, `x * -1`, `x - -1`, `2 ^ n !`, `#s !`, `f √x`.
- **Where:** `PREC` in `src/core/tree.ts:85` differs from Lean in three ways. `neg` and `pow` are both 75, where Lean
  has 75 and 80. `sqrt` is 100, where Mathlib's is `max`. `\` is treated as left-associative.
  Factorial and bars need rules of their own (`toLean.ts:24` and `:52`, and `fromLatex.ts`).
- **Tests that hold the wrong output in place:** `test/fromLatex.test.ts:37` (`x ^ -1`), `:137` and `parser.test.ts:93,195`
  (`|x - |y| |`), `parser.test.ts:94` (`√f y`). The first is also in `parked.md`.
- **Keep reading generously:** the parser can go on drawing `x ^ -1`, by the user's rule that validity is Lean's. But it shouldn't draw
  `√f x` as √(f x), nor `n ! - 1` as n! − 1, as that isn't what Lean reads: it hides the mistake.

### B2. A changed meaning (Run)
`n \bmod \frac{m}{k}` is saved as `n % m / k`, which Lean reads as `(n % m) / k` (`rfl` proves it). `operand()` in
`fromLatex.ts:470` adds brackets only after `*` and `/`. **Fix:** use the precedence of whatever operator came last,
which also covers `\` and any operator added later.

### B3. Smaller points (Run in our code)
- `1e5` is drawn, but any edit to that line makes it `1 * e5`. Leave such numbers as text, or read them whole.
- `2|n` typed with a plain bar saves `2 * |n`, though ∣ was probably meant.
- `\sin`, `\cos`, `\log`, `\max`, `\lfloor` and `\pm` have no Lean version (`parked.md` has part of this).
- New `\pmod` math always gives `[ZMOD n]`, even among ℕ. Known; a wrong guess shows as a Lean error.

---

## C. Lean → MN

- **C1. `n % 2 * k` is drawn as n mod 2k** (Run), which a reader takes as `n % (2 * k)`; Lean reads `(n % 2) * k`. The other
  form keeps its brackets, but nobody would know that. **Fix:** draw a dot or brackets when a `%` is a factor.
- **C2. `'"'` and `r"\"` start a string that never ends** (Run), so nothing after them in the file is drawn. Rare in
  proofs, common in metaprogramming. **Fix:** character literals and raw strings in `lexer.ts`.
- **C3. Letters missing from names** (Run): `IDENT_PART` (`lexer.ts:20`) lacks subscript letters such as `ᵢ`, and
  `é1` isn't a name. `nameAt('xᵢ')` gives `x`. This affects Rename, scope and colouring. **Fix:** copy the ranges from Lean's
  `isLetterLike` and `isSubScriptAlnum`.
- **C4. `f (x + 1)` applied, and `a * (b + c)`,** differ only by a thin space with one-letter names (Read). A question of
  look, for the user.

**Good results.** Of the 45,151 statements, 44,750 came back identical, and 401 differ only in brackets (`√∑…` → `√(∑…)`).
Our reading was also compared with Lean's own on 1,802 statements: 1,745 the same tree, 20 different, 37 rejected by Lean.
All but one come from the causes in B1 (or `√∑`, which we read but never write); the other also contains `\` and wasn't traced.
So for the notation covered, the rest of the precedence table is right. **Limits:** MathLive's own rewriting of LaTeX, sets, `ZMOD`,
types and tuples weren't in the generator.

---

## D. The extension and infoview (Read, except where stated; checked against Lean extension v0.0.246)

### D1. What a Lean extension update could break
`lean.ts` is meant to hold all reliance on its internals, and `code-map.md` says it does. In fact they're also in:
- `infoview.ts`: file names in `dist/lean4-infoview`, settings, and the clients' own events
- `drawGoals.ts`: the infoview's HTML classes and structure
- `gutterIcons.ts` and `extension.ts`: icon names and folder
- `extension.ts` and `marks.ts`: its `lean4.*` settings
- `keys.ts`: its key for the infoview, Ctrl+Shift+Enter
- `rpc.ts`: how its pages and the extension talk to each other

All the infoview files and the icons folder exist in the installed version. When something is missing:
- `leanClients` checks the provider's events, but not the clients' methods (`restarted`, `didChange`, `diagnostics`…).
- `Infoview`'s constructor has `void leanClients(log).then(…)` with no catch (`infoview.ts:118`), so a changed client fails
  with nothing in our log.
- `clients ??=` (`lean.ts:108`) keeps a failure until the window is reloaded, even if the Lean extension is installed meanwhile.

**Fix:** one function that checks everything we rely on, once at start, and logs the version and exactly what's missing;
a message to the user only if something is. `test:lean` then checks the same list after an update.

### D2. Not cleaned up
- **Subscriptions after a restart** (`infoview.ts:331-350`): each restart subscribes again without dropping the old ones, and
  the client's emitters live through a restart, so after n restarts each notification is sent n+1 times. **The Lean extension's own
  infoview does the same** (`onClientRestarted`), so the infoview tolerates it. The cost is wasted work; low priority, easy to fix.
- Subscriptions for a client that's been removed are never released.
- `Rpc.dispose` leaves calls that are waiting unsettled. `detailsOf` never disposes its token sources.
- `workspaceState` is written on every cursor move, and the places of deleted files are never removed.

### D3. Order of events
- `update()` takes `location` at `infoview.ts:270` and sends it after several awaits (`:278`, `:286`), and calls can
  overlap, so the infoview could show an older cursor's goal until the next move. **Fix:** take the location just before
  sending, and drop an update once a newer one has begun.
- `LeanStarter.showAsText` closes the text tab it finds, which could be one the user had open, and opens with `preview: true`,
  which may replace his preview tab. **Suspected:** closing it might prompt if the document has unsaved changes. Worth a
  `test:vscode` case.

### D4. Left in for tests
The page posts its full text (`shown`) after every change, only so the tests can read it. Send it only in test mode.

---

## E. Refactoring

Worth it only where it makes a bug less likely or a change easier to place. In order of value:

1. **One precedence table that matches Lean's,** used by `parser`, `toLean`, `toLatex` and `fromLatex`. `fromLatex`
   now decides brackets from `last`, the previous token as a string, which is the cause of B2. Each operator should have Lean's
   level for itself and each side; `\` then can't be got wrong in one place and right in another. **B1, B2 and this are one job.**
   **Check the table against Lean's,** or generate it from Lean, rather than keep it right by hand (agreed with the user). A simple
   check, not tried: for every pair of operators, have Lean parse `a op1 b op2 c`, and see that it groups them, or refuses, as the
   table says. It can be part of the script in F1.
2. **The document's half of the sync in its own module, without VS Code** (`applyEdit` and the change handler,
   `extension.ts:440-461` and `:573-580`). Both halves can then be tested together, in the real message order. A1 lived in the gap
   between them, and the test page's stand-in host (`test/page/main.ts`) also sends messages in an order VS Code doesn't.
3. **Split `resolveCustomTextEditor`,** a closure of about 240 lines with several maps keyed by editor, into a class per open
   editor that owns its state and disposes of it. Move `LeanStarter`, `LeanReports` and `CursorStatus` to their own files.
   `extension.ts` (742 lines) is the hardest file to find things in.
4. **Split `math.ts`** (1,027 lines), where most features touch something: the state and its position mapping; opening, keeping
   and closing a field; keys and movement; tooltips. The global `alreadyTyped` belongs in the state. Moves only, no
   rewriting, in a commit of its own.
5. **One helper for asking the extension something and awaiting the answer.** Hover, definition, rename (twice), suggestions and details each
   have a hand-made map of waiting calls on both sides. The helper is also the place for a timeout, which none has.
6. **One analysis per text** (tokens, comments, scope), shared by drawing, colouring and typing. Measured for
   one run of each: 400 lines, about 8 ms in total; 1,575 lines (Mathlib's `RCLike/Basic`), about 31 ms, of which `findPieces` is 17 ms.
   Fine for the book, so do it for clarity or when a long file feels slow, not before.
7. **Small duplicates,** when nearby: `positionIn` (`extension.ts:691`, `positions.ts:9`), `toVscode`, `at`, `delay`, `LspRange` (twice),
   bracket tables (`scanner`, `scope`, `slot`), and the doubled doc comment at `parser.ts:63-67`,
   which also says Lean doesn't take `√x` as a function's argument. It does: `f √x`.

**Leave alone:** the `src/core` / `src/editor` / `vscode` layers; `DocumentSync` as a class of its own; `tidy`; parsing
generously and leaving validity to Lean; "theirs wins" on a real clash; and `hoverHtml`, which escapes raw HTML and unsafe links correctly.

---

## F. Making it easier to work with, for Claude and for people

1. **Keep our own converters, but test them against Lean's parser** (agreed with the user). The most useful thing to add. The probe took 3 seconds for 1,802
   statements, needs no window and no typing, and found every case in B1, all of which the unit tests had missed or held in place. As a script
   (`npm run test:syntax`, say): generate statements, write them as Lean, have Lean parse each as written and again with
   every bracket put in from our tree, and compare. How, in brief:
   - Lean side: `import` a few Mathlib modules, then `Lean.Parser.runParserCategory env \`term s`, dropping
     `Term.paren` nodes and positions, and `Syntax.structEq`.
   - Run the toolchain's `lean.exe` with `LEAN_PATH` set to the Scratchpad packages' `.lake/build/lib/lean` folders.
     It only reads them.
   - Also have Lean parse what `fromLatex` gives for typed math: the 1,802 statements were written by `toLean`, and `fromLatex`
     adds its brackets separately.
   - Run it before each commit that touches conversion, and after each Mathlib update. Add that to `CLAUDE.md`'s testing rules.
2. **Keep the round-trip fuzzer** (Lean → LaTeX → Lean, about 45,000 statements in seconds) as a unit test with a fixed seed.
3. **Keep the race simulator** for the sync, with messages in the real order: page and document must end the same, with
   nothing lost.
4. **A completeness test for notation.** Adding a symbol means changing tables in `lexer`, `parser`, `tree`, `toLatex`,
   `fromLatex` and `typing`. A test that every operator in `tree.ts` survives each step would name the table that was missed.
5. **`code-map.md`:** correct what it says about `lean.ts` (D1), and add "to add a notation, change these files in this order".
6. **Write down the rules that do damage when broken,** where they apply:
   - `documentSync.ts`: one edit on its way at a time; `known` is the last version the document is known to have had; each answer
     can arrive before or after `text`.
   - `math.ts`: which positions are in the editor's text and which in the text to save, while math is open, and when to
     convert (`toTextWithField`, `fromTextWithField`).
7. **`discussion-notes.md` is at its 16 KB limit,** and is read every session. Some of "Look" and "What's built" could move to the README or
   `technical-notes.md`.
8. **A short introduction at the top of the central files without one:** `parser`, `toLatex`, `scanner`, `scope`, `slot` and
   `pieces`. A few lines each: what it's for, what it relies on, and what it doesn't handle. `fromLatex.ts` is a good model.
   `code-map.md` leaves such detail to these headers, so it's missing from both.
9. **A short "Working on the code" section in the README,** pointing to `code-map.md`, which it doesn't mention now. Only worth
   it if other people are likely to work on the code.
10. **A rule for `CLAUDE.md`:** comment on why, not what, and when changing code, check the comments around it.

**Don't add comments more generally** (discussed with the user). About 16% of lines are comments already, and 213 of 265 exports have one
directly above. Nothing checks that comments are still true, and a wrong one misleads more than none: this review found three (when a refused
edit is sent again, A1; that Lean doesn't take `f √x`, E7; that `lean.ts` holds all reliance on the Lean extension, D1). Where a test can
say the same thing, prefer the test.

---

## What was and wasn't covered
- **Read in full:** `src/core`, `src/ui/math.ts`, `vscode/src`, `vscode/webview`, `vscode/infoview` (code), the build and check
  scripts, and nearly all of `src/editor`. **In part:** the end of `goToDefinition`, `symbolList`, `abbreviationList`, the browser and VS
  Code tests. **Not read:** the style sheets, the survey scripts, most of `leanSuite.ts`.
- **Run:** `npm run check` passes (754 unit tests, 50 browser tests, types). **Not run:** `test:vscode` and `test:lean`.
- **Nothing was seen going wrong in a real VS Code.** A1 to A5 come from simulations and reading, so reproduce each with a
  failing test before fixing it.
- The probes were throwaway scripts outside the repo. This file has what's needed to write them again.
