# LeanMN — Playground Plan

**History only: the playground was removed in session 20 (2026-12-19), as the VS Code extension replaced it.** Its code is in git before that. Don't go by this file for how LeanMN works now: much of it has been decided differently since, such as the input rules (§5.2), which parts of a file are math (§6) and how it's drawn (§7). Those are in `discussion-notes.md`, and what was left to do is in `parked.md`. The sections of `discussion-notes.md` that it mentions are gone too.

Drafted 2026-12-14 (session 2), based on `discussion-notes.md`. Updated in session 3: fixtures copied, scanner edge cases added (§6). **Status: defaults accepted 2026-12-15 (with Esc changed to cancel). M0 to M2 and M4 are built, and so are M3 steps 1 to 3 and most of step 5.** What's next depends on the user's feedback from real use, which sessions 8 and 9 were spent on. **Session 11 (2026-12-18): the Option B spike worked, and the user chose Option B (a VS Code custom editor) as the host.** The next plan is `extension-plan.md`. The playground stays, as a test harness and for quick experiments. Updated in session 6: multi-line input, editing of other text, and how math → Lean was built.

Items marked **(default)** were Claude's choices, which the user has since accepted. They're still easy to change.

## 1. Goal
A local web app that opens a `.lean` file and shows it **with the math drawn WA-style**: superscripts, juxtaposition, stacked fractions, ≤ ≥ ≠. Every math expression can be **edited WA-style in place**. Edits are written back to the file as valid Lean text, so the same file open in VS Code shows the effect (squiggles, ✓ marks, goals). Edits made in VS Code flow back into the playground.

Its main purpose is to **prove the conversion core** (Lean ⇄ WA-style math) on real code: the user's *Mechanics of Proof* files. It's also a cheap prototype of Option C.

## 2. Non-goals (for this playground)
- No talking to the Lean server. No goals, diagnostics or ✓ marks in the playground; VS Code provides those alongside.
- No VS Code extension work. That comes in the next step (the Option B spike).
- No layout changes: line breaks and indentation stay as written.
- Only the notation subset the user actually uses (see §6). Anything else falls back to plain text.
- No multi-file or project handling. One file at a time, chosen at startup.

## 3. Architecture
```
 VS Code ──(edits .lean on disk)──┐
                                  ▼
                           foo.lean (source of truth)
                                  ▲   │ watch
                       write      │   ▼
                    ┌──── local Node server ────┐
                    │  read / write / watch     │
                    │  events to the page       │
                    └───────────┬───────────────┘
                                │
                      browser page (playground)
                      CodeMirror 6 + MathLive
                      + conversion core
```
- **Server (default: Node + TypeScript, small):** serves the page. Reads the file, watches it (`fs.watch`) and, from M4, writes it. Sends the file contents to the page as server-sent events, and from M4 receives edits as POST requests. It's given the file path on the command line, e.g. `npm start -- D:\path\to\File.lean`.
- **Page (default: Vite + TypeScript):**
  - **CodeMirror 6** shows the whole file as text. Math ranges are replaced by rendered widgets, which may be taller than a normal line, for stacked fractions.
  - **MathLive** renders those widgets and becomes the WA-style input field when you edit one.
- **Conversion core:** plain TypeScript, no UI dependencies. Unit tested on its own (see §5).

## 4. Editing and sync behaviour
- The file on disk is the **source of truth**. The playground never keeps a different format.
- **Rendered by default.** Every recognised math range is shown rendered.
- **Click (or move the cursor into) an expression** to turn it into a MathLive field you edit WA-style. Leave it (Enter, click away, or arrow past the end) and the Lean text is generated and replaces that range. **Esc cancels the edit** and leaves the text as it was. A multi-line expression is edited one line at a time (provisional), with an easy way to move between its lines.
- **Unfinished math is kept** (session 6). If the whole expression doesn't parse, the text still gets what was typed, and it stays drawn and editable. Any error is for Lean to report (session 8). Math with no Lean version, such as an empty box, is marked, and the text keeps the last version that had one. Unfinished Lean is written to the file too (session 7).
- **New math is entered as MN too** (session 7). Typing where math belongs opens a field.
- **Plain-text escape hatch.** (Built in session 7.) A key (default: Ctrl+L) switches that expression to raw Lean text instead. Text outside math ranges (tactics, names) is always ordinary editable text.
- **Saving:** write to disk about 300 ms after each change, so VS Code updates without a manual save. Since session 8 this includes math that's still being edited. Esc puts the file back. Since session 9 the saved copy is tidied (one newline at the end, no spaces at the ends of lines), while the page stays as typed.
- **Two-way sync:**
  - When the file changes on disk and the playground has no unsaved edit, reload it silently, keeping the scroll position.
  - If the playground does have an unsaved edit, show a banner: "File changed on disk: reload / keep mine". The most recent save wins.
  - Ignore the change notification triggered by our own write, to avoid loops.
- **VS Code note:** it auto-reloads only when its editor has no unsaved changes. Turning on VS Code's auto-save makes this smooth. This goes in the README.

## 5. Conversion core
### 5.1 Lean text → tree → math
- A hand-written **syntactic parser** for the expression subset (§6), with Lean's precedences: `^` binds tighter than unary `-`, which binds tighter than `* /`, then `+ -`, then relations. `^` groups to the right; `* / + -` group to the left. Chains such as `a = b = c` are accepted, though Lean rejects them: the parser's job is to find the structure to draw, not to check validity (session 9).
- **Brackets are kept as nodes** in the tree (`Paren(e)`), so the user's brackets survive (provisional decision, round 3).
- **Source positions** are recorded for every node, to map edits and selections back to the text.
- Tree → LaTeX for MathLive, using the rendering rules in §7.
- Anything the parser can't handle: that range is left as plain text (never an error, never a wrong rendering).

### 5.2 WA-style input → Lean text
- MathLive gives LaTeX. `src/core/fromLatex.ts` converts it straight to Lean text, one line at a time, without building a tree, because a line may be only part of an expression. The whole expression is then parsed to check it. (Built in M3 step 2, and the rules below in step 3. Details: `discussion-notes.md`, "Where we left off".)
- Printing to Lean adds explicit `*`, ` ^ `, ` / `, and brackets **only where precedence needs them**, plus any brackets the user typed.
  - Stacked fraction: (3w+1) over 3 → `(3 * w + 1) / 3`.
  - Exponent box: x to the power k+1 → `x ^ (k + 1)`.
- Spacing follows Mathlib style: `a * b`, `n ^ 2`, `-x`.
- Input rules (provisional, discussion round 4):
  1. Number + letters means multiplication: `4n` → `4 * n`, `3ab` → `3 * a * b`. Letter + letter (including `tt`, provisional) is split only when each letter is a variable in scope. Typing `*` shows a dot at once. Names containing digits (`h1`) are never split.
  2. Function application is Lean-style with a space: `f x`, `f (x + 1)`. A name followed by brackets, e.g. `a(b+c)`, means multiplication unless the name is a known function (from a binder like `f : ℝ → ℝ`, or a small built-in list).
  3. Symbols: WA shortcuts (`<=` `>=` `!=`) and Lean abbreviations (`\le`, `\R`, `\ne` …) both work.
  4. Valid Lean typed directly passes through unchanged.
  5. Editor feel follows WA/MathLive defaults: `/` starts a stacked fraction, `^` enters an exponent, →, Tab or space leaves it. To be tuned by trying it.
- "Variables in scope" comes from the binders in the enclosing `example` / `theorem` (`{a b : ℝ}`, `(n : ℤ)`) plus `have` names and the like. It's a simple syntactic scan (`src/core/scope.ts`).

### 5.3 Round-trip guarantee
- Lean text → tree → Lean text must reproduce the original up to whitespace. If it doesn't, the range isn't rendered.
- Opening and closing an expression **without changing it** must not touch the file at all.
- Tests (default: Vitest):
  - Unit tests for the parser, rendering and input conversion.
  - A **corpus test**: every math range found in the user's scratchpad files must round-trip.
  - The scratchpad files are **copied** into `test/fixtures/` (done in session 3: a snapshot of 2026-12-14, with a README). The originals are never modified.

## 6. Which parts of the file are "math" (default rules)
A syntactic scan finds these ranges. Everything else stays plain text.
- Hypothesis types in binders: the part after `:` in `(h1 : …)`.
- The goal of `example` / `theorem`: after the last top-level `:` and before `:=`.
- `have h : …` statements.
- `show …` and `change …` (added 2026-12-17), up to `by`, `from`, `at`, `with` or the next tactic.
- `calc` steps: the whole step up to `:=`, including the leading `_` and relation. (Changed in M1 from "the expression after `_ =`", so that `_ <= x` is drawn with ≤.)
- Not: tactic blocks (`by ring`, `rel [h1]`), `rw [...]` lists, lemma names, binder types like `ℝ` (shown as is).
- **Hypothesis names are never inside a math range.** In `(hx : x > 0)` only `x > 0` is math. Names are used after `:=` (`by rw [hx]`, `:= h2`, `exact hx`), which is outside the ranges. Checked against the user's scratchpad. So the scanner must end a range reliably at `:=` and at `)`.

Edge cases found in the fixtures (session 3), for the scanner to handle or skip safely:
- **Multi-line expressions.** In 1.4.10 a calc step runs over many lines, with `(` and `)` on lines of their own and `:=` several lines further down. In 1.3.11.14 and 1.3.11.16 the first calc term is on one line and `= rhs` or the RHS is on the next. So a range can't simply end at the end of a line. Track bracket depth and end at `:=`.
- **`have` without a type:** `have hm := calc ...` and `have hm :=` followed by `by calc` on the next line. There's no statement range there, but the calc steps inside are still math.
- **Comments inside calc chains:** whole-line `--` comments between steps (2.1.9.3), and trailing `-- 1` or `-- completing the square` after `:= by ring`. They're outside the ranges, but the scanner must not get lost in them.
- **Term-mode proofs** after `:=`: `h2`, `le_add_of_nonneg_right h5`, `mul_right_cancel₀ ha2 ha1`. They're outside the ranges.
- **Binder spacing:** `(h3: a + b <= 8)` has no space before the colon. Names can start with an underscore: `(_h1 : 0 < A)`.
- **Uppercase variables** (`A`, `B` in 1.4.4).
- **Untidy spacing:** `-1/3`, `128/3`, `_=`, `b ^2`, `z ^ 3  -` (double spaces).
- **Math in doc comments** (`/-- ... -/`) written WA-style by hand, e.g. `y≤1/1`, `x≠0`, `a^3 ≤ a^3 + (b^3 - a^3)`. Left as comment text unless it's in backticks (session 7). It shows the notation the user reaches for.

Supported notation, first version: numerals, variables, `+ - * / ^`, unary minus, brackets, `= ≠ < > ≤ ≥ <= >=`, `∧`, `∨`, and simple function application. Coercions (`↑n`, `(n : ℝ)`), `|x|`, √, Σ: later.

## 7. Rendering rules (default)
- `x ^ 2` → x², and `x ^ (k + 1)` → x with k+1 as the exponent (2-D).
- `a / b` → a stacked fraction. (Floor division on ℤ/ℕ: no special handling yet. Noted as a later question.)
- Multiplication:
  - Juxtaposition for number·letter, letter·letter, and anything·bracket: 3ab, x(x² − 8x + 2).
  - A middle dot for number·number, before a negative, and between powers of the same variable: 4·3, 2·(−1), t·t.
- `-` → a proper minus sign −. `<=` / `>=` → ≤ / ≥.
- Variables in italics, numbers upright (MathLive's default).
- Math is drawn at 110% of the size of the code, with strokes thickened by 1%, and exponents at MathLive's usual 70% (the user's choices, session 10).
- **Multi-letter names inside math** (a variable `hx`, or a function `sqrt`) are drawn as one visual unit (default: upright, like sin or log). That way they can't be misread as h·x, which is drawn as italic hx. The text is never affected: the tree knows it's one name, so only the display could be ambiguous.
- Kept brackets shown as written, except that brackets Lean's syntax requires are dropped where a fraction or exponent does the grouping: `(a + b) / 2` shows none, `(a * b) / 2` still does. A missing bracket is always one the Lean printer puts back.
- Tactic text dimmed: config option, default **off**.

## 8. Milestones
Each one ends with something the user can try.

- **M0 — Setup.** *(Done 2026-12-15.)*
  - ~~Connect to the GitHub repo.~~ Done (session 3).
  - ~~Copy the fixtures.~~ Done (session 3).
  - Vite + TS project, Vitest, server skeleton.
  - Add a `.gitattributes` to fix line endings (e.g. `*.lean text eol=lf`). The fixtures are a mix of LF and CRLF, and Git's autocrlf converts them, so round-trip tests must compare ignoring line endings, or the endings must be pinned. Write-back must also keep each file's existing line endings.
- **M1 — Conversion core, Lean → math.** *(Done 2026-12-15. All 507 ranges in the fixtures parse and round-trip.)*
  - Parser, tree, and LaTeX output.
  - The math-range scanner (§6).
  - Corpus round-trip test passing.
  - Demo: a test page listing every expression in the fixtures, rendered.
- **M2 — Read-only whole-file view.** *(Done 2026-12-15. Uses server-sent events instead of a WebSocket: simpler, reconnects by itself, and M4 can send edits with ordinary POST requests.)*
  - CodeMirror with rendered widgets.
  - The server opens the file from the command line.
  - Live reload when the file changes in VS Code (one-way sync).
- **M3 — WA-style editing.** *(Partly done: multi-line input and more browser tests are left. Moving in and out of fields, and a tooltip showing the Lean source, were built 2026-12-15, and so was math → Lean. The input rules were built 2026-12-16. Steps and status: `discussion-notes.md`, "Where we left off".)*
  - Click an expression to get a MathLive field; commit to get Lean text.
  - ~~Implement input rules 1–5.~~ Done.
  - Multi-line input (added in session 6), after the input rules:
    - Shift+Enter splits the line at the cursor, and indents the new line. Enter still finishes the edit. Not possible inside a fraction or exponent.
    - Backspace at the start of a line joins it to the one above, which also removes an emptied line.
    - A key to add a calc step (`_ = … := by`) below the current one. Can come later; key not chosen.
  - ~~Raw-text escape hatch.~~ Built with M4 part 1.
- **M4 — Write-back and two-way sync.** *(Done 2026-12-16, ahead of M3 steps 4 to 6.)*
  - ~~First, make the text outside the math (tactics, names) editable, as §4 says.~~ Done 2026-12-16.
  - Debounced writes, conflict banner, ignoring our own writes.
  - Test with the file open in VS Code: edit in the playground and watch the squiggles and goals update.
- **M5 — Polish and review.** *(Started: how the math looks was tuned with the user in session 10, using temporary controls, removed in session 18.)*
  - Settings (dimming, · vs ×, when the live preview is shown).
  - Tune the editor feel against WA together.
  - Write up what we learned for the host decision.

After the playground: run the **Option B spike** (does a VS Code custom editor still get Lean diagnostics and goals?), then choose a host. **Done in session 11 (2026-12-18):** the spike worked (since removed), and the user chose Option B. It came before the rest of M3 and M5. Those can now be done in either the playground or the extension, and settings (M5) belong in the extension.

## 9. Risks and open questions
- ~~**MathLive ⇄ Lean fidelity**~~ (settled in M3 step 2): we read MathLive's LaTeX ourselves, and every line of the fixtures survives the trip.
- **Range scanning is heuristic.** Unusual layouts (multi-line expressions, comments inside expressions) may be missed. Missed ranges just stay plain text, which is safe.
- **Fighting VS Code:** frequent external writes while VS Code has unsaved changes cause "file changed" prompts. Mitigation: VS Code auto-save, plus the debounce.
- **CodeMirror widgets of varying height** with MathLive inside: cursor movement into and out of widgets needs care. This was the biggest UI unknown. It works since M3 step 1, with refinements to come.
- **Long Lean lines (deferred):** line breaks are preserved between the math and the Lean, so a generated line can exceed Mathlib's 100 characters. That's only a linter warning, but we want to follow the convention eventually. See the session 4 notes.
- **Open (to settle during the build, not blocking):**
  - Showing floor division on ℤ/ℕ.
  - Coercions.
  - Showing `_` in calc steps.
  - Whether to render hypothesis names differently.
