# LeanMN — Notes

The project's current state, the decisions made, and what's open. **From session 21 these notes hold the current
state, not a history:** replace what's out of date rather than adding to it. The history is in git (this file before
session 21 has the full discussion log). The extension's plan is `extension-plan.md`, with what was found while
building each step. `playground-plan.md` is history, apart from the parts its header lists.

## Where we are
- **Last session: 32 (2026-12-21), his note from the book:** `obtain hle | hge : n ≤ 1 ∨ 2 ≤ n := …` wasn't drawn, as
  the scanner didn't look after `obtain`. **Fixed**, and then, at his request, the other places it missed
  (`scanner.ts`); **his try awaited:**
  - Like `have`: `by_cases`, `suffices`, `replace`, `wlog`, `haveI`, `let`/`set` with a statement as the type, and
    hypotheses in `rintro (h : …)`, `intro (h : …)` and `variable`.
  - `if … then` (`if h : …` too), and a `def`'s body when it's a statement (or its type is `Prop`).
  - Typing after `h : ` opens math in all of these but `let` (usually a type). Where a name could come first
    (`by_cases |`, `suffices |`, `if |`), and in a `Prop` definition's body, only a digit, `(`, `-` or a number
    variable's letter opens it; other math is drawn once it's typed.
  - **`npm run survey:places`** (`scripts/placesSurvey.ts`) counts `=`, `≤`, `∀` etc. outside the places scanned, by the
    keyword before them. Inside, before and after: the book (math2001) 92.5 → 94.7%, Mathlib (1 file in 5) 89.1 → 93.3%.
    Left, on purpose: structure fields (`where`), inside `fun x ↦ …` and terms, `[∀ i, …]` in headers, sets as a
    `def`'s body, and in the book `#push_neg` and `#truth_table`. It counts places only: notation is `npm run survey`.
- **Session 31 (2026-12-20), his first note from the book:** in a math field, the popup while a `\command` is
  typed (MathLive's) took its option only with Enter. **Tab now does the same** (`handleTyping` in `typing.ts`;
  MathLive's own Tab only filled in the rest of the name, leaving the command unfinished). Confirmed by him.
  Offered, not done: the popup could list Lean's abbreviations (as in the text) rather than MathLive's LaTeX names.
  Not wanted: Space taking the option (`\or` is a prefix of `\oplus`).
  **Then, at his request: Ctrl+K Ctrl+L** reopens the file as text, and in VS Code's text editor (`.lean` files)
  with LeanMN: bound to the two existing commands, so the title bar buttons' tooltips show the key by themselves.
  It replaces VS Code's Toggle Fold in `.lean` text files only (he doesn't use it); remappable as usual. Not
  Ctrl+K Ctrl+M: that's VS Code's Maximize, which he uses. Confirmed by him.
  **Then, at his request: the line commands** (he'd mapped Ctrl+D to VS Code's Copy Line Down, which didn't work in
  LeanMN). `lineCommands.ts`: Copy Line Up/Down, Move Line Up/Down, Delete Line, Indent/Outdent Line, Toggle Line
  Comment, Toggle Block Comment (with no selection, as VS Code's: `/-  -/` with the cursor inside, or the one it's in
  taken away), Insert Line Below. Each is a LeanMN command with VS Code's default key, so it can be remapped (he adds
  Ctrl+D to "LeanMN: Copy Line Down"); a remap of VS Code's own doesn't carry over (as for its notebooks). The page
  leaves those keys to VS Code (`vscodeHost.ts` lets them through); without a host (the test page) it runs them itself.
  In math being typed, the math is finished first, as by Enter. Not Insert Line Above: its Ctrl+Shift+Enter is the
  infoview's. Confirmed by him.
- **Parked at his request (session 31), not forgotten:** item 5 below (✓✓ marks in the wrong place: he's seen it
  once; he'll watch for it, and bring more about it if it comes back) and item 6's "to decide" list ("notation is
  good for now"). Back on track with the editor features meanwhile.
- **Session 30 (2026-12-20): his notes from the book.** 1 to 4 and 6 are done and confirmed by him; 5 is parked.
  1. **The editor lost the keyboard** (cursor gone, then the File menu selected). **Cause found** with his steps
     (cursor on a line, Alt+Tab to Chrome and back, then Enter): the webview passes every key on to VS Code, the
     Alt of Alt+Tab included; VS Code then saw Alt released on coming back, took it as a lone Alt, and moved to its
     menu bar. **Fixed:** `vscodeHost.ts` holds Alt back, and passes it on (a stand-in keydown just before the real
     keyup) only when it was pressed and released on its own in the page, so a lone Alt still reaches the menu bar.
     A VS Code test covers it (fails without the fix). He no longer sees the File menu.
     Also there: `src/editor/focus.ts` gives the keyboard back if it's left nowhere in the page (not within 500 ms
     of a click), and logs to LeanMN's output what had it and the key before; it also logs the page losing the
     window's focus just after a key (with VS Code's window state and active tab), which is how Alt+Tab showed up.
  2. **The keyboard goes back to the editor on coming back to VS Code** from another window (`focus.ts`, on the
     window's `focus`). **His try (session 29):** fine once he'd switched tabs and back, but in a fresh session (file
     restored) Alt+Tab away and back left no cursor until he clicked. **Cause:** it only gave the keyboard back if the
     editor had it when the window was left, and restoring a file's place doesn't focus it (switching tabs does, by
     our `focus` message). **Fixed:** whenever the page gets the window's focus with the keyboard nowhere in it (not
     from a click), the editor takes it, as VS Code's text editor does; logged when the editor hadn't had it. Not
     testable in the VS Code tests (needs a real window switch). If it still fails: VS Code's webview
     (`pre/index.html` in VS Code) only calls `contentWindow.focus()` on the page's frame.
  3. **Reopen as Text and back puts the cursor and the line at the top back** (confirmed by him in session 29),
     kept per file in the workspace's storage (`leanMN.place:<uri>`), as VS Code keeps its text editors'. **Found
     and fixed on the way:** Reopen as Text and back threw away unsaved changes (closing the old tab reverted the
     document); it now uses VS Code's own internal `reopenActiveEditorWith`.
  4. **The hover covered the cursor** (e.g. moving into a doc comment with the mouse): the box went below the first
     line of the hovered range, so over the lines after it. **Fixed (session 29), confirmed by him** ("doc comments
     look good, both above and below"): as VS Code's, above the mouse's line (below if no room), from the range's
     start, or the line's if the range starts before it (`hoverPlace` in `feedbackRanges.ts`, used by messages and Lean's hover; math's source was already above).
     Below, it leaves 3 px for a message's squiggle. The VS Code test's document is too short for "above" to happen.
  5. **Parked. ✓✓ marks in the wrong place**, once, after adding a doc comment above a finished `example` (his screenshot
     shows it on `calc` rather than the `example` line); Reopen as Text and back fixed it. He couldn't reproduce it.
     Feedback positions are moved through edits by diffing Lean's text against the page's (`changesFrom` in
     `feedbackRanges.ts`): a suspect for an insertion of lines like those around it. When taken up: try to reproduce
     it in a test (a doc comment added above a finished `example`; the mark should stay on the `example` line), with
     variations of that edit if the first doesn't.
  6. **MN looked inconsistent in linked files** (session 30, Mathlib's `le_total` and after): a statement stays
     plain if it has any notation the parser lacks, so `(h : ¬b ≤ a) : a < b` drew only the goal. **Done in
     session 30, tried by him in session 31:** much more drawn than before; some Mathlib notation still isn't, as expected. At his request, notation
     was added in 5 runs of `npm run survey` (`scripts/notationSurvey.ts`: what Mathlib's plain statements stop on
     first, and whether drawn lines convert back to the same Lean; results in `_notes/survey/run*.json`).
     Mathlib statements drawn: 16% before, then 43, 50.5, 58.5, 60.2, 61.9%. The book's files: still all drawn.
     - Run 1: ¬, → (⟹ between statements, → in types), ↔ (⟺, wider, as he asked), ∀/∃/∃! with binders, ∈ ∉ ⊆ ⊂ ∣.
     - Run 2: `|x|`, `‖x‖`, √, ∘ ∩ ∪ `\`, ∞ ⊤ ⊥ ∅, pairs, `(n : ℝ)` as written; `ℝ≥0` is a name.
     - Run 3: `(f x).symm`, `{a, b}`, `{x : T | p x}` (drawn with ∣), ∑ and ∏ (`\sum_{i \in s}`).
     - Run 4: `a ≡ b [ZMOD n]` as `a ≡ b (mod n)`, `%` as mod, `sᶜ`, ⊔ ⊓, ⋃ ⋂.
     - Run 5: `n !`, `#s`, `⟨a, b⟩`, `(f ∘ g) x`.
     - Fixed on the way: the scope read `(gcd a b : ℕ)` as binders (now only in headers and after ∀/∃/fun).
     - **Parked: to decide with him later** (the quick choices first, then mock-ups of the bigger ones): (a) `¬a ≤ b` is drawn as written; could be
       `a ≰ b`, or `¬(a ≤ b)`. (b) Types in ascriptions and binders shown as written (`(n : ℝ)`, `∀ x : ℝ,`): hide,
       lighten, or `∈ ℝ`? (c) `(f x).symm` shown as written. (d) `{x | p}` uses ∣, also divides (the first ∣ in a set
       is the separator). (e) ZMOD, MOD and PMOD are all `(mod n)`: new math gets ZMOD; mixed in one statement they
       can't be told apart. (f) Not done, as how they should look is a choice: `fun x => e` (13k in Mathlib;
       `x ↦ e`?), `•` (7k), `x⁻¹` (5k; `x^{-1}` is `x ^ -1` already), `↑n` (4k; hide?), `f '' s` and `f ⁻¹' s`,
       `∫`, `∀ {x : A}` (braces look like a set), ⨆ ⨅, `if … then … else` (his `if hba : b ≤ a then` isn't scanned
       either), `p.1`, `.id`, `R[X]`, `∑ i in s`, and `\sum_{i=0}^{n}` typed (→ `Finset.range (n + 1)`?).
       (g) Older, ~1% of drawn Mathlib lines convert back differently when edited: `f x ^ 2` comes back as
       `(f x) ^ 2` (drawn with brackets); names the scope takes for numbers get a `*` (`ringExpChar R`); `s / ⋃ i, t i`
       gets brackets. Unedited lines are never changed.
  - Answered: LeanMN has no autosave of its own (it's a custom *text* editor, so VS Code's `files.autoSave` applies).
- **Session 27, all at his request and confirmed by him** ("looks great now"), ahead of autocompletion:
  - **Line numbers**, brought forward from E4: 85% of the text size by default, the cursor line's a darker grey.
    Settings `leanMN.lineNumbers.show` (`on`/`off`/`relative`/`interval`, as VS Code's `editor.lineNumbers`),
    `.size` (fraction of the text), `.color` and `.cursorLineColor` (CSS or a VS Code theme colour id; empty is our
    greys, not the theme's, as Light+'s are teal), applied at once. **LeanMN: Toggle Line Numbers**, Ctrl+K Ctrl+N,
    flips `show` in the settings (back to the mode before off). VS Code itself has no toggle command, nor a size setting.
  - Without line numbers, the gutter's edge is hidden and the text starts half as far in (0.875rem, not 1.75rem).
    No setting wanted for that, for now.
  - The editor starts at the tab's left edge, and has no dotted focus outline (see "Things to know").
  - Find and Replace: Tab goes from Find to Replace (when shown), Shift+Tab back, before the option buttons.
- **Find and Replace with MN search** (session 26): confirmed by him in session 27. Skipped for now: typing the search
  as drawn math in a math field.
- **Agreed way of working for the rest:** the main features (autocompletion, quick fixes) one at a time, each summarised
  and tried before the next; then the small extras (item 5 in the plan, plus multiple cursors) as one batch of whichever
  he picks.
- **New keys** (and later ones) should go the same way as Ctrl+M, as VS Code bindings.
- **When resuming:** check for unpushed commits (`git status -sb`) and remind him. Ask how session 32's
  new places look in use (tested on the test page only, not in a real VS Code), and for any new notes from the book, and
  deal with them first. Ask whether the ✓✓ marks (item 5) came back (asked in session 32, not answered). Then **autocompletion**: its summary
  was given at the end of session 31 (in `extension-plan.md`, "Before E4", item 3); **his OK and his choice of when
  the list appears are awaited**: (a) as you type, after a short pause (VS Code's default; recommended, with a
  setting for (b) if it's noisy) or (b) only on Ctrl+Space and after `.`. Recap it briefly, get his answer, and build it.
- **Next: editor features from VS Code** (agreed order; details in `extension-plan.md`, "Before E4"):
  1. ~~Go to Definition~~ (built, sessions 22 and 23).
  2. ~~Find and Replace~~ (built, session 26).
  3. **Autocompletion** (`@codemirror/autocomplete`, fed by Lean).
  4. **Quick fixes** (Ctrl+. / code actions, which include "Try this").
  - Then, if wanted: highlighting the name under the cursor, Shift+F12 references, F2 rename, Alt+F12 peek, Lean's
    own commands such as Restart File. Lower: Outline, breadcrumbs, Ctrl+Shift+O. Multiple cursors (Ctrl+D,
    Alt+click) are a small add-on; **he has Ctrl+D as Copy Line Down**, so ask which key he wants for it.
- **Then E4:** settings, polish, packaging. Summarise it and get the user's OK first. Noted for it: settings for how
  the math looks (now fixed in `style.css`: `--math-size`, `--math-thickness`), colours, math in comments, the live
  preview, the infoview's key as a setting (`vscode/src/keys.ts`), and checking the key bindings again with the
  `.vsix`. Ctrl+M and Ctrl+L are already remappable (session 25).
- **Other candidates, when choosing what's next:**
  - **More notation** (parked): see item 6's "to decide" list; rerun `npm run survey` after each batch. Also check how
    MathLive gives `\sin`/`\log`, `\forall`, `\iff` etc. when typed (not tried in the editor yet).
  - Multi-line input: Shift+Enter to split a line (playground plan, M3 step 4).
  - Adding the checks in `typing-checks.md` to the browser test (M3 step 6).
  - Lining up comments that are lined up in the file (see the open questions). The user isn't sure about this one.
- Feedback from the book (*The Mechanics of Proof*) still matters most.

## What's built
A VS Code extension (`vscode/`) with a custom editor, **LeanMN** (`leanMN.editor`), offered for `*.lean` but not the
default: "Reopen with LeanMN" / "Reopen as Text" on the tab's title bar. The README describes it for users.
- **The editor** (`src/editor/page.ts`, CodeMirror 6 + MathLive): the whole file, with math drawn in place and typed
  as MN, a live preview of its Lean under an open math field, Lean source on hover, MN in comments, Lean's
  abbreviations, indentation guides, scrolling past the end.
- **Editing in VS Code (E1):** edits go to VS Code's document as small changes; saving and conflicts are VS Code's.
- **Lean's errors in place (E2)**, its progress bar in the gutter, **the infoview following our cursor (E3)**, Lean
  started by itself, **Lean's hover info**, and **Lean's ✓✓ marks and gutter icons**.
- **Go to Definition** (F12, Ctrl+click, with the name underlined while Ctrl is held), with Go Back/Forward through its
  jumps. The name is selected, in the middle of the window if it was out of view. A definition in another file opens in
  LeanMN, as a preview tab, read-only for library files.
- **The cursor's position in the status bar** (Lean's line and column, or the open math's columns), and **Go to Line**
  (Ctrl+G, or clicking it).
- **Ctrl+M and Ctrl+L as VS Code key bindings**, so VS Code's chords such as Ctrl+K Ctrl+M work in our editor.
- **Find and Replace** (Ctrl+F, Ctrl+H; `src/editor/find.ts`, with its choices about matches in `findMatches.ts`): our own
  box over `@codemirror/search`'s query, highlighting and Replace All, with our own stepping, so a match in drawn math
  selects the whole math. **MN in a search** (`searchAsLean.ts`, and `flexiblePattern`/`searchFor` in `findMatches.ts`):
  the box keeps what was typed (`askedState`), and CodeMirror's query is the search made for it, a regular expression.
- **Line numbers** (`src/editor/lineNumbers.ts`, our own gutter for VS Code's four modes, with the cursor line's number
  marked), set by `leanMN.lineNumbers.*` settings, and Ctrl+K Ctrl+N to toggle them (`vscode/src/lineNumbers.ts`).
- **Keeping the keyboard** (`src/editor/focus.ts`, and Alt held back in `vscode/webview/vscodeHost.ts`), and **each
  file's cursor and top line put back** when it's opened in LeanMN again (`leanMN.place:<uri>` in workspace storage).
  Reopen as Text / with LeanMN keep unsaved changes.
- **Tests:** 631 unit tests and browser tests on a minimal test page (`npm test`), 31 in a real VS Code
  (`npm run test:vscode`; `LEAN_MN_ONLY=<part of a name>` runs only those, though some rely on earlier ones), 9 with real Lean (`npm run test:lean`).

## Decisions

### Goal and scope
- **Problem:** Lean is hard to read, e.g. `n ^ 2 + 4 = 4 * n` against n² + 4 = 4n. The user already writes WA-style
  math by hand in his comments (`n^2 - 4n + 4 = 0`), so the readable form is what he thinks in.
- **Both entry and display** in WA style, inline, covering everything in the proof (calc steps, `have`, hypotheses,
  goals). WA-style entry is essential, including stacked fractions; "enter as Lean, render as MN" isn't enough.
- **Layout is fine** as it is (line breaks, indentation): the focus is how the math looks.
- **The `.lean` file stays the source of truth**, and stays ordinary Lean that Mathlib accepts.
- **Audience:** the user first (new to Lean, working through *The Mechanics of Proof*), maybe others later. Design
  around what he uses, and grow.
- **Terms:** "MN" = mathematical notation, the WA-style form, as opposed to Lean notation. "math", not "maths"
  (Mathlib's style).

### Host
- **A VS Code extension with a custom editor (Option B)**, chosen after a spike (session 11): with the file open only
  in a custom editor, Lean still checks it, its errors can be read, goals and hovers work. VS Code is Lean's officially
  supported editor, and the people this is for use it. The core doesn't depend on the host (`src/editor/host.ts`), so a
  web version stays possible.
- **The infoview** is the official one, run in our own panel (a separate panel, like the standard one), following our
  cursor.
- **Inheriting VS Code's editor features:** only Lean's data can be inherited, through VS Code's
  `vscode.execute*Provider` commands (as hovers are; other extensions' providers come too). VS Code's editor UI can't,
  as its commands act on the active text editor and ours is a webview, so each feature needs its own UI, usually a
  CodeMirror package. A hidden text editor or Monaco were rejected.
- **Claude in VS Code** works with our editor (open file, Lean's errors, its edits show at once), except seeing the
  selection. Low priority: the user refers to proofs by their comments. Possible fixes: a companion text editor whose
  selection follows ours, or a command that sends the selection to Claude.
- **The playground** (a standalone page with its own server) was the first host, and was removed in session 20. A
  minimal test page (`test/page/`) stays for the browser tests.

### Drawing (Lean → MN)
- `^` is a raised exponent, `/` a stacked fraction, `*` juxtaposition (`4n`, `3ab`, `x(x² − 8x + 2)`).
- **A dot** for number·number (`4 * 3`), before a negative (`2 * -1` → 2·(−1)), and between repeated variables (t·t,
  n·n³). The dot is only a display choice: multiplication is always saved as ` * `.
- `<=` is drawn as ≤, and so on.
- **Brackets are kept as written** (provisional, the user's instinct): they show the grouping `rw` sees. Only brackets
  that change the parse matter to `rw`, but the rest still show the reader the structure. Required brackets are hidden
  in fractions and exponents.
- Names and types stay as coloured text. Multi-letter names inside math are upright, as one unit; variables are
  italic. `_` is drawn as part of the calc step.
- **Line breaks are kept one-to-one** between MN and Lean, even if a Lean line goes over 100 characters (return to this
  later). Each source line of a multi-line expression is drawn on its own line. If a break falls inside a fraction or
  exponent, the whole expression stays as text.
- `-1/3` keeps −1 in the numerator for now.
- **Don't decide what Lean allows** (user): our code converts notation and leaves validity to Lean. The test for each
  rule: *can we draw this so that it shows what the Lean says?*, not *is this valid Lean?* So chains such as `a = b = c`
  are drawn. But `3x` in the source stays as text, as drawing it would hide the mistake Lean reports. The parser is still
  needed for structure, so its precedence has to match Lean's; anything it doesn't understand stays as text.

### Typing (MN → Lean)
- **MN by default:** typing where math belongs (calc steps, `(h : `, goals, `have h : `, after `show` and `change`, the
  next line of an unfinished expression) opens a math field. After `(h : `, a capital, `\` or ℝ stays as text.
- **Ctrl+M** opens MN anywhere, or turns the selection into math. **Ctrl+L** switches to plain Lean until the cursor
  leaves the expression.
- Enter, clicking away or arrowing out keeps the change; **Esc cancels**. Backspace in an empty field deletes it.
- **Letters:** next to each other, multiplied only if all are declared variables; otherwise one name, as in Lean (`xy`).
  `tt` → `t * t` when `t` is a variable (yes for now; the user isn't sure). Hypotheses don't count as variables; `h1`
  is never split.
- **Functions:** a known function (declared, or in the list in `fromLatex.ts`) needs only a bracket, `f(x+1)`; any
  other name needs a space, `g x`.
- **Keys** (Claude's choices, for the user to judge): space leaves an exponent or denominator; `/` takes the whole
  product before it; further digits after `x^1` join the exponent; Tab leaves a box or goes to the next empty one.
  `<=`, `>=`, `!=`, `*`, Lean's backslash abbreviations, `\and`, `\or`, Greek `\a` `\b` `\g` `\e` `\m`.
- **Math is saved while its field is open**, 0.3 s after typing stops, whatever its state, so Lean gives feedback on
  what's been typed. The editor's text changes when the field is left, as one undo step.
- **Unfinished math is kept:** a line ending in `+` may continue below. Math with no Lean version at all (an empty box,
  √) keeps the old Lean in the file, is remembered by the page, and gets a dotted red underline and "Not saved yet".
- End and Home take two presses in a field: end of the math, then end of the line.
- Multi-line expressions are edited one line at a time (yes for now); ↑/↓ moves between their lines.
- **Known oddity:** `f x^2` gives `f (x ^ 2)`, following the drawing, though Lean reads that text as `(f x) ^ 2`. The user
  was told, and hasn't commented.

### Comments
- Math in comments is stored as Lean in backticks (Mathlib's convention) and drawn without them, **in the comment
  colour** (user's choice). Comments are prose by default: MN only opens there with Ctrl+M.
- Drawn only if it parses as math and isn't just a name or lemma (`simp`, `h1`, `sq_nonneg a` stay text). Chains are
  drawn, and so is math **with a side missing** (`` `≤ 1` ``, `+ 1`, `a =`), in comments only: in code a missing side
  is a real gap that Lean reports.
- Everything MN saves to a comment is drawn (tested); what it can't save is the notation with no Lean version yet.
- Typing `/-` adds the closing `-/`.

### Lean's feedback
- **Validation comes from Lean** (user): our own messages are only for math with no Lean version. Errors, warnings and
  infos are Lean's, underlining all of any math they touch.
- **Long lines** come only from Lean's linter (Scratchpad turns Mathlib's standard linters on), not our own check.
- The ✓✓ marks, gutter icons and 🛠 follow the Lean extension's own settings, and use its icons, at VS Code's size
  (19 px). Lean's hover info looks better than VS Code's (user): keep its look.
- Lean is started automatically when VS Code opens with only a LeanMN tab, by briefly showing a text editor behind the
  infoview, with a Start Lean button as a fallback.
- **"Try this"** (`exact?`, `apply?`) timed out at Lean's heartbeat limit in VS Code's text editor too. Retry later:
  check that applying a suggestion from our infoview edits the file in LeanMN.

### Look
- Math: 110% of the text size, exponents 70%, a 1% stroke, italic, not bold (the user's choices). The temporary
  controls were removed; these become settings in E4.
- Colours follow the user's VS Code (Quiet Light, comments `#397621`), hard-coded as `--lean-*` in `src/ui/style.css`.
  Tactic and keyword colours come from word lists in `src/core/highlight.ts`.
- No header in the editor; it fills the tab like VS Code's own.

### Working together
- The standing rules are in `CLAUDE.md`. The user wants frank views on design, especially against common guidelines,
  and likes quick experiments.
- Before `test:vscode` or `test:lean`, tell the user: their window takes the focus, and his typing breaks them.
- The user tries the extension with `_run-vs.cmd`, never F5.

## Things to know when working on it
- **VS Code's webview styles:** VS Code gives a webview page its own default styles, including 20px of `body` padding
  at the sides (reset in `style.css`), and CodeMirror outlines the focused editor with a dotted line (removed). Its
  theme colours reach the page as `--vscode-*` variables, which is how settings can take a theme colour's id.
- **Settings** (from session 27): read in the extension (`vscode/src/lineNumbers.ts` is the pattern), sent to the
  page as a message on `ready` and on `onDidChangeConfiguration`, and applied while it's open (a `Compartment` for
  extensions, a `<style>` element of CSS variables for looks).
- **Focus** (sessions 28 and 29, `src/editor/focus.ts`): the keyboard is given back to the editor when it's left
  nowhere in the page, and whenever the page gets the window's focus with it nowhere (even if the editor never had
  it); logged to LeanMN's output (`log` message) when it's lost.
  A click within 500 ms is taken as the reason, and left alone.
- **Keys and VS Code:** VS Code's webview passes each key on to VS Code from the page's window (`did-keydown` /
  `did-keyup`), so stopping a key at the document keeps it from VS Code while the page's own handlers still see it.
  Alt is held back in this way (see session 28 above).
- **Reopening** uses VS Code's internal command `reopenActiveEditorWith` (what its Reopen Editor With runs), as there
  is no API for it: opening the other editor and closing ours reverted unsaved changes. Check it after VS Code updates
  (the VS Code test covers it).
- **Speed on big files** (session 22, the test page in Edge): opening `Init/Prelude.lean` (6,189 lines) takes ~100 ms,
  the largest Mathlib file (`Analysis/RCLike/Basic.lean`, 1,575 lines) ~70 ms, scrolling to the end ~25 ms. A
  keystroke costs ~80 ms in Prelude and ~35 ms in a 1,500-line file, against ~15 ms in a 187-line fixture: some work
  per edit is over the whole file. Worth profiling if the user's files grow. Few pieces of math are drawn in Mathlib,
  as most of its notation isn't parsed yet.
- **Go Back between our tabs is ours** (`vscode/src/definitions.ts`), not VS Code's: its history reopens a file *as
  text* when it was ever in a text editor (as while Lean starts, or after Reopen as Text). Once our jumps are used up,
  VS Code's Go Back/Forward take over.
- **Read-only files:** under `.lake` or `.elan` (`isReadOnly`). The page keeps a cursor there, and takes only the host's
  changes (`onlyHostChanges` in `page.ts`). Lean checks a file open only in our editor (hover info in
  `Init/Prelude.lean` works).
- **Key bindings in `package.json`:** give a `win` key as well as `linux` and `mac`. The test VS Code used the `linux`
  key on Windows otherwise.
- **The Lean extension's internals** (not a documented API, kept in `vscode/src/lean.ts`; check when it updates):
  `(await ext.activate()).allFeatures()` → `clientProvider.getClients()`, each with `sendRequest`. Its
  `diagnosticsChanged` gives all of a file's messages each time, with `leanTags` (1 unsolved goals, 2 goals
  accomplished), `fullRange` and `isSilent` (Goals accomplished is silent, so missing from
  `vscode.languages.getDiagnostics`). We also read what its clients keep (`diagnosticCollection.diags`, progress) when
  we start listening. The progress bar uses its internals too. The infoview and icons are loaded from its install
  folder. To read its code: `npx esbuild <extension folder>/dist/extension.js --outfile=<scratchpad>/lean-ext.js`.
- The Lean extension only starts once a Lean file is visible in a text editor. It turns on
  `files.insertFinalNewline`, `files.trimFinalNewlines` and `files.trimTrailingWhitespace` for Lean files, so the
  document gets tidied text (`src/editor/tidy.ts`) while the page keeps what was typed.
- **Webview keys:** VS Code passes every key on, so keys the page handles must stop there (`vscodeHost.ts`). VS Code's
  Undo command acts on the document directly; the page follows. Ctrl+Shift+Enter is caught by our pages, as the Lean
  extension binds it. The page's own commands' keys (Ctrl+M, Ctrl+L) are the exception: bound in VS Code
  (`EditorHost.bindsKeys`, `hostBindsKeys` in `math.ts`), they're marked `preventDefault` so CodeMirror and MathLive
  ignore them (MathLive skips keys already dealt with) but go on to VS Code. There's no way for an extension to know a
  chord is in progress. In tests, Playwright types faster than the round trip: wait for the field after Ctrl+M.
- **Redrawing a line moves a MathLive field and takes its focus**, closing it. So while a field is open, decorations on
  its line (underlines, icons) wait until it closes. Watch for this with anything new that decorates lines.
- **MathLive quirks** (in `src/editor/math.ts`): it takes focus 60 ms late, only draws its contents once focused, breaks
  if removed during `move-out`, needs a wrapper element, ignores `{}` for operator spacing. `typing.ts` reads its
  internal tree (`_mathfield.model`). Check these when upgrading MathLive.
- `fromLatex.ts` must match how `toLatex.ts` hides required brackets; a test checks every fixture line.
- **Checking the page by hand:** start Vite on the repo, open `/test/page/index.html`, call `testHost.open(text)`, with a
  throwaway `playwright-core` script outside the repo.
- **Enter in a math field** only finishes the math; a second Enter starts a new line. In browser tests, type both.
- **Running the tests faster:** the browser tests take most of `npm test` (~40 s). They're independent, so run them in
  parts at the same time (`npx vitest run test/browser.test.ts -t "<titles>"`, three parts take ~20 s), next to
  `npx vitest run --exclude test/browser.test.ts` (2 s) and the typecheck. Make sure the parts add up to every test.
- `npm run test:lean` uses the newest toolchain elan has. Running `lean --version` outside a project once installed
  `leanprover/lean4:v4.37.1` into `~/.elan` (harmless; Scratchpad uses `v4.37.0-rc2`).
- After the folder rename, a VS Code window may remember a tab under an old editor name and load forever: close it and
  "Reopen with LeanMN".

## Open questions
- **Rendering:** how to show coercions (`↑n`, `(n : ℝ)`)? Flag floor division on ℤ/ℕ (drawn as an ordinary fraction
  for now)? Are optional brackets in a numerator, e.g. `((3 * b - 8) ^ 2) / 3`, too heavy? Keep −1 in `-1/3`'s
  numerator, or put the minus in front as WA does?
- **Typing:** which key adds a calc step? How exactly does WA's editor behave (`/`, `^`, leaving an exponent), and can
  MathLive get close enough? The input rules are provisional, to tune by use. Cursor movement at the end of a line needs
  refining.
- **Comments lined up in the file aren't always lined up on the page,** as MN is narrower than its Lean. Options: put
  everything after math back at its file column (big gaps); line up only comments that start at the same column, in the
  same proof, where extra spaces put them there (Claude's suggestion; it snaps into place once columns match); or leave
  it. The user isn't sure. Nothing built.
- **Long Lean lines:** keep generated Lean within 100 characters, e.g. by breaking at top-level relations or `+`/`-`?
  The problem is telling our breaks from the user's when reading the file back.
- **Recognising tactics** without a fixed list: by position, or from Lean's semantic tokens.
- Whether Lean's code in the hover should use our Lean colours rather than VS Code's red (the user likes it as is).
- Does Claude in VS Code get told when the open file changes, with our editor? Only the start of a conversation was
  tested.
- Worth hearing about if they come up: the error lines across taller lines, the 🛠, underlines in the wrong place after
  typing quickly, how long messages read in the hover, the orange progress bar.

## Ideas for later
- Goals drawn in MN, alongside the infoview.
- Help with `rw`: show the hidden grouping on demand, or highlight what `rw [h]` will match.
- Settings: how the math looks, configurable colours (or from the VS Code theme), the live preview, dimming tactic text
  (off by default). In VS Code, an extension declares them in `contributes.configuration` and is told when they change.
