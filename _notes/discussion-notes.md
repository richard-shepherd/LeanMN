# LeanMN — Notes

The current state, the decisions made, and what's open: **not a history**, which is in git. Replace what's out of date
rather than adding to it. This is the only file read every session, so keep it short. The others are read when needed:
- `code-map.md`: which file does what, and where to start for each kind of change. Read before changing code.
- `technical-notes.md`: what was found while building each part. Search it, don't read it all.
- `extension-plan.md`: the work that's left. `parked.md`: things set aside.
- `playground-plan.md`: history. `typing-checks.md`: checks for typing by hand.
- `review-plan.md`: the plan for the code review's work, in priority order. `code-review.md`: its findings in detail.

## Where we are
- **Last session: 46 (2026-12-22).** Part 3 of step 3 of `review-plan.md`, which finishes the step: factorials, bars inside bars and powers of `sᶜ` are
  saved as Lean that parses. `|` can now be typed in a math field (before, nothing from the first one on was saved),
  and opens one, as he asked.
- **Awaiting from him:**
  - How keeping typed brackets feels in use: `(x+1)/2` typed as in Lean is now saved as `((x + 1)) / 2`. He was told, and said to go ahead.
  - How typing bars feels: they work, but stay at normal height, rather than growing, until the math is finished.
  - The two questions from the code review, under "Open questions", "To discuss later". Neither holds up the plan's other work.
  - Whether Rename should carry on past `rw [...] at h`, where Lean sees a new `h` (see `technical-notes.md`).
  - Whether he wants lemmas' types in the documentation panel in MN, as goals are.
  - Whether to add tactics where Lean suggests only names: on the line after `simp`, `exact h`, `constructor` and
    others that could carry on. It's Lean's doing, so VS Code should have the same gap. Ctrl+Space on the blank line does list them.
  - How session 32's places look in use (math after `obtain`, `by_cases`, `suffices`, `if`, in definitions and so on):
    tested on the test page only, not in a real VS Code.
  - Whether warnings, errors or ✓✓ marks still show on the wrong line, after session 38's fix. If so, ask for the text around it.
  - **Goals in MN in the infoview** (he finds them much clearer than Lean's): which goals left as Lean's text he'd want
    drawn (`Even n`, `↑n`?), and whether highlighting the whole of a changed expression is all right.
- **Next: step 4 of `review-plan.md`** (drawing and reading Lean), then its other steps, one a session, with a
  summary and his OK before each. New notes from the book (*The Mechanics of Proof*) can come between any two, as they matter most.
- **Then:**
  **quick fixes** (Ctrl+., including "Try this": summarise it and get his OK first). Then the small extras as one batch of
  whichever he picks, then E4 (settings, polish, packaging). Details in `extension-plan.md`.
- **New keys** go the same way as Ctrl+M, as remappable VS Code bindings. Not Ctrl+K Ctrl+M: that's VS Code's Maximize,
  which he uses.

## What's built
A VS Code extension (`vscode/`) with a custom editor, **LeanMN** (`leanMN.editor`), offered for `*.lean` but not the
default: "Reopen with LeanMN" / "Reopen as Text" on the tab's title bar. The README describes it for users.
- **The editor** (`src/editor/page.ts`, CodeMirror 6 + MathLive): the whole file, with math drawn in place and typed
  as MN, a live preview of its Lean under an open math field, Lean source on hover, MN in comments, Lean's
  abbreviations, indentation guides, scrolling past the end.
- **Editing in VS Code (E1):** edits go to VS Code's document as small changes; saving and conflicts are VS Code's.
- **Lean's errors in place (E2)**, its progress bar in the gutter, **the infoview following our cursor (E3)**, Lean
  started by itself, **Lean's hover info**, and **Lean's ✓✓ marks and gutter icons**.
- **Goals in MN in the infoview** (`vscode/infoview/drawGoals.ts`, `src/core/goalMath.ts`): a **MN / Lean** switch at the
  top, a command, and a setting (`leanMN.infoview.mathNotation`, on by default).
- **Go to Definition** (F12, Ctrl+click), with Go Back/Forward through its jumps, here or in another LeanMN tab.
- **Rename** (F2; `rename.ts`, `vscode/src/renames.ts`), through Lean, with the project's other files left unsaved. All the files or none. Not library names.
- **The cursor's position in the status bar** (Lean's line and column, or the open math's columns), and **Go to Line**
  (Ctrl+G, or clicking it).
- **Ctrl+M and Ctrl+L as VS Code key bindings**, so VS Code's chords such as Ctrl+K Ctrl+M work in our editor.
- **Find and Replace** (Ctrl+F, Ctrl+H; `find.ts`, `findMatches.ts`), in our own box, with **MN in a search**
  (`searchAsLean.ts`).
- **A list of symbols** for a `\command` in a math field (`symbolList.ts`), of those with a Lean version, and **of Lean's
  abbreviations** in the text (`abbreviationList.ts`), in the same look.
- **Autocompletion** (`autocomplete.ts`, `completions.ts`): Lean's suggestions as a name is typed, with their types, and Ctrl+Space,
  which also shows or hides the chosen one's documentation.
- **Line numbers** (`src/editor/lineNumbers.ts`, our own gutter for VS Code's four modes, with the cursor line's number
  marked), set by `leanMN.lineNumbers.*` settings, and Ctrl+K Ctrl+N to toggle them (`vscode/src/lineNumbers.ts`).
- **Line commands** (`src/editor/lineCommands.ts`): copy, move, delete, indent and outdent lines, line and block
  comments, insert a line below, as remappable LeanMN commands. Not Insert Line Above: its key is the infoview's.
- **Ctrl+K Ctrl+L** reopens the file as text, and back with LeanMN.
- **Keeping the keyboard** (`src/editor/focus.ts`, and Alt held back in `vscode/webview/vscodeHost.ts`), and **each
  file's cursor and top line put back** when it's opened in LeanMN again (`leanMN.place:<uri>` in workspace storage).
  Reopen as Text / with LeanMN keep unsaved changes.
- **Tests:** 908 unit tests and browser tests on a minimal test page (`npm test`), 38 in a real VS Code
  (`npm run test:vscode`; `LEAN_MN_ONLY=<part of a name>` runs only those, though some rely on earlier ones), 12 with real Lean (`npm run test:lean`), and our conversions against
  Lean's parser (`npm run test:syntax`).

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
  cursor. **Goals and hypotheses are drawn in MN by default**, by the editor's rules for what's drawn; messages stay Lean's text.
  In MN, Lean's hovers and clicks are lost, which the user is fine with, **as long as the switch gives back the original
  infoview** for anyone who wants them. What a tactic changed is highlighted as the whole expression, not the part.
- **Inheriting VS Code's editor features:** only Lean's data can be inherited, through VS Code's
  `vscode.execute*Provider` commands (as hovers are; other extensions' providers come too), or from Lean itself through
  the Lean extension's client (suggestions). VS Code's editor UI can't, as its commands act on the active text editor and
  ours is a webview, so each feature needs its own UI, usually a CodeMirror package. A hidden text editor or Monaco were rejected.
- **Claude in VS Code** works with our editor (open file, Lean's errors, its edits show at once), except seeing the
  selection (and whether it's told when the open file changes is untested). Low priority. Possible fixes: a companion text editor whose
  selection follows ours, or a command that sends the selection to Claude.

### Drawing (Lean → MN)
- `^` is a raised exponent, `/` a stacked fraction, `*` juxtaposition (`4n`, `3ab`, `x(x² − 8x + 2)`).
- **A dot** for number·number (`4 * 3`), before a negative (`2 * -1` → 2·(−1)), and between repeated variables (t·t,
  n·n³). The dot is only a display choice: multiplication is always saved as ` * `.
- `<=` is drawn as ≤, and so on.
- **Brackets are kept as written** (provisional, the user's instinct): they show the grouping `rw` sees. Only brackets
  that change the parse matter to `rw`, but the rest still show the reader the structure. Required brackets are hidden
  in fractions and exponents.
- **Brackets typed in MN stay in the MN** (user, session 44). Where Lean needs a pair that MN hides, a typed pair
  is saved as a second: (x+1) over 2 is `((x + 1)) / 2`, and `(x + 1) / 2` is drawn without. The same goes for `(n !) - 1` and `|(|x| - 1)|`. To lose them, he edits the MN.
  We can add brackets to the Lean that aren't in the MN, but never lose any that were typed, nor change the grouping, as `rw` depends on it.
- **Notation drawn** (chosen by surveying Mathlib; all of the book's, about 62% of Mathlib's statements): → is ⟹ between
  statements and → in types, ↔ is ⟺ with wide spacing (the user's request), `a ≡ b [ZMOD n]` is `a ≡ b (mod n)`, `%` is
  mod, sets use ∣. Also quantifiers, sets, `|x|`, `‖x‖`, √, ∑, ∏, ⋃, ⋂, pairs, `n !`. Choices still to make: `parked.md`.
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
- **MN by default:** typing where math belongs (calc steps, `(h : `, goals, `have h : `, after `show` and `change`, after
  `h : ` in `by_cases`, `obtain`, `suffices` and so on, the next line of an unfinished expression) opens a math field. After `(h : `, a capital,
  `\` or ℝ stays as text. `|` opens one too (user, session 46), but not on the line after a calc step, where it's more likely the next
  case of an `induction` (Claude's choice; he was told).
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
- Colours follow the user's VS Code (Quiet Light, comments `#397621`), hard-coded as `--lean-*` in `src/ui/colours.css`.
  Tactic and keyword colours come from word lists in `src/core/highlight.ts`.
- **Lists of suggestions look like VS Code's** (`.symbol-list` in `style.css`, with VS Code's `editorSuggestWidget`
  colours), as he prefers VS Code's: down and to the right of the cursor, small rows, typed letters in bold colour, no
  arrow or animation. In our font, which he likes better. The symbol list has each symbol, at the math's size, where VS
  Code has an icon; autocompletion has VS Code's icons.
- No header in the editor; it fills the tab like VS Code's own.

### Working together
- The standing rules are in `CLAUDE.md`. The user wants frank views on design, and likes quick experiments.
- Before `test:vscode` or `test:lean`, tell the user: their window takes the focus, and his typing breaks them.
- The user tries the extension with `_run-vs.cmd`, never F5.

## Open questions
- **Rendering:** how to show coercions (`↑n`, `(n : ℝ)`)? Flag floor division on ℤ/ℕ (drawn as an ordinary fraction
  for now)? Are optional brackets in a numerator, e.g. `((3 * b - 8) ^ 2) / 3`, too heavy? Keep −1 in `-1/3`'s
  numerator, or put the minus in front as WA does?
- **To discuss later** (from the code review; he has no view yet):
  - How to draw `n % 2 * k`: it looks like n mod 2k, but Lean means (n mod 2)·k. Claude suggests drawing those brackets, an
    exception to "brackets are kept as written", as a dot alone (n mod 2·k) could still be misread.
  - Whether Lean that we misread should stay as text, as `3x` does: `√f x` and `n ! - 1` are drawn as if they were right,
    which hides the mistake Lean reports. Claude suggests yes.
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
- Worth hearing about if they come up: the error lines across taller lines, the 🛠, how long messages read in the hover, the orange progress bar.

## Ideas for later
- Help with `rw`: show the hidden grouping on demand, or highlight what `rw [h]` will match.
