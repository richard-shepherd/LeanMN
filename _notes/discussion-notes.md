# LeanMN — Notes

The current state, the decisions made, and what's open: **not a history**, which is in git. Replace what's out of date
rather than adding to it. This is the only file read every session, so keep it short. The others are read when needed:
- `code-map.md`: which file does what, and where to start for each kind of change. Read before changing code.
- `technical-notes.md`: what was found while building each part. Search it, don't read it all.
- `extension-plan.md`: the work that's left. `parked.md`: things set aside.
- `playground-plan.md`: history. `typing-checks.md`: checks for typing by hand.

## Where we are
- **Last session: 54 (2026-12-25).** From his feedback: `rw [show a = b by ring]` couldn't be typed, as `by` was taken as more of the math, and `]`
  didn't end it. Fixed, with `from`, `at`, `then` and so on too. He tried it, and it works. Then, with his OK, a survey that types real Lean
  into the page (`npm run survey:typing`), and fixes for what it found, among them √ (typing in a new root replaced it), `x'^2` (lost its prime) and
  `(n : ℝ)` in math (its `:` became `:=`).
- **On trial since session 53:** variables in the text around the math, and numbers given as arguments, are shown in
  the math's font (`exact eq_or_ne x 1`). He said "looks good", and he'll live with it for a while.
- **Awaiting from him:**
  - Three choices from the survey (`extension-plan.md`): `f x ^ 2`, how much a space leaves, and `foo(x)`.
  - Any problems with the math's font in the text: hypotheses in italics, variables left as code, or `sq_nonneg (x - 1)`, where the `x` is in the math's
    font and the `- 1` isn't. If that bothers him, the next step is in `extension-plan.md`. To undo it all, revert `e0b638f`.
  - Whether changing session 51's keys works for him (F12, Alt+←/→, F3, Shift+F3, the infoview's). Tested, but he hasn't said.
  - Any `[apply]` in the hover that says it couldn't tell which edit it is (tactics with their own titles for fixes aren't matched).
  - How dimming the tactics looks (`leanMN.dimTactics`, off by default).
  - How keeping typed brackets feels in use: `(x+1)/2` typed as in Lean is saved as `((x + 1)) / 2`.
  - How typing bars feels: they don't grow until the math is finished.
  - Whether n mod 2k, typed in MN, should be saved as `n % (2 * k)`. It's saved as `n % 2 * k`, and drawn as (n mod 2)k.
  - Whether Rename should carry on past `rw [...] at h`, where Lean sees a new `h` (see `technical-notes.md`).
  - Whether he wants lemmas' types in the documentation panel in MN, as goals are.
  - Whether to add tactics where Lean suggests only names: on the line after `simp`, `exact h` and
    others that could carry on. Ctrl+Space on the blank line does list them.
  - How session 32's places look in use (math after `obtain`, `by_cases`, `if` and so on): only tested on the test page.
  - Whether warnings, errors or ✓✓ marks still show on the wrong line, after session 38's fix. Ask for the text around it.
  - **Goals in MN in the infoview**: which goals left as Lean's text he'd want
    drawn (`Even n`, `↑n`?), and whether highlighting the whole of a changed expression is all right.
  - Whether the infoview always ends on the goal at the cursor.
- **Next: his notes from the book** (*The Mechanics of Proof*), so start by asking for them. Nothing else is planned. Only if he misses them: Find
  All References, Peek Definition and multiple cursors (`extension-plan.md`).
- **Sessions:** he'd like fewer, with related steps combined and less for him to do in between. Say when something is better separate.
- **New keys** go the same way as Ctrl+M, as remappable VS Code bindings. Not Ctrl+K Ctrl+M: that's VS Code's Maximize,
  which he uses.

## What's built
A VS Code extension (`vscode/`) with a custom editor, **LeanMN** (`leanMN.editor`), offered for `*.lean` but not the
default: "Reopen with LeanMN" / "Reopen as Text" on the tab's title bar. The README describes it for users.
- **The editor:** the whole file, with math drawn in place and typed as MN, variables in the text in the math's font, a live preview of its Lean under an open field, Lean source
  on hover, MN in comments, Lean's abbreviations, line numbers and commands, Find and Replace (with MN in a search), Go to Line.
- **From VS Code:** the document, saving, undo and conflicts; the commands' keys, remappable (but for undo and redo, and Find's options); the cursor in the status bar; each file's
  place kept; reopening as text and back.
- **From Lean:** errors, progress, ✓✓ and icons, hover info, autocompletion, Go to Definition, Rename (all the files or none, not library names),
  quick fixes (and `[apply]` in the hover), a name's uses, and Restart File.
- **Settings** for the look and the line numbers, and a `.vsix`.
- **The infoview** follows our cursor, with goals in MN and a **MN / Lean** switch. Lean is started by itself.
- **Tests:** 1,114 unit and browser tests on a minimal test page (`npm test`), 42 in a real VS Code
  (`npm run test:vscode`; `LEAN_MN_ONLY=<part of a name>` runs only those, though some rely on earlier ones), 14 with real Lean (`npm run test:lean`), and our conversions against
  Lean's parser (`npm run test:syntax`).

## Decisions

### Goal and scope
- **Problem:** Lean is hard to read, e.g. `n ^ 2 + 4 = 4 * n` against n² + 4 = 4n, which is what he thinks in.
- **Both entry and display** in WA style, inline, for everything in the proof. "Enter as Lean, render as MN" isn't enough. Layout is fine as it is.
- **The `.lean` file stays the source of truth**, and stays ordinary Lean that Mathlib accepts.
- **Audience:** the user first (new to Lean, working through *The Mechanics of Proof*), maybe others later. Design
  around what he uses, and grow.
- **Terms:** "MN" = mathematical notation, the WA-style form, as opposed to Lean notation. "math", not "maths"
  (Mathlib's style).

### Host
- **A VS Code extension with a custom editor (Option B)**, chosen after a spike (session 11): with the file open only
  in a custom editor, Lean still checks it, its errors can be read, goals and hovers work. It's Lean's official editor. The core doesn't depend on the host (`src/editor/host.ts`), so a
  web version stays possible.
- **The extension's ID is `richard-shepherd.lean-mn`**, with the publisher he registered on the VS Code Marketplace (session 50). He asked
  about making it public, but nothing is published or planned yet: `extension-plan.md` has what's needed first.
- **The infoview** is the official one, run in our own panel (a separate panel, like the standard one), following our
  cursor. **Goals and hypotheses are drawn in MN by default**, by the editor's rules for what's drawn; messages stay Lean's text.
  In MN, Lean's hovers and clicks are lost, which the user is fine with, **as long as the switch gives back the original
  infoview** for anyone who wants them. What a tactic changed is highlighted as the whole expression, not the part.
- **Inheriting VS Code's editor features:** only Lean's data can be inherited, through VS Code's
  `vscode.execute*Provider` commands (as hovers are; other extensions' providers come too), or from Lean itself through
  the Lean extension's client (suggestions). VS Code's editor UI can't, as its commands act on the active text editor and
  ours is a webview, so each feature needs its own UI, usually a CodeMirror package. A hidden text editor or Monaco were rejected.
- **Claude in VS Code** works with our editor (open file, Lean's errors, its edits show at once), except seeing the
  selection (and whether it's told when the open file changes is untested). Low priority.

### Drawing (Lean → MN)
- `^` is a raised exponent, `/` a stacked fraction, `*` juxtaposition (`4n`, `3ab`, `x(x² − 8x + 2)`).
- **A dot** for number·number (`4 * 3`), before a negative (`2 * -1` → 2·(−1)), and between repeated variables (t·t,
  n·n³). The dot is only a display choice: multiplication is always saved as ` * `.
- **Brackets are kept as written** (provisional, the user's instinct): they show the grouping `rw` sees. Only brackets
  that change the parse matter to `rw`, but the rest still show the reader the structure. Required brackets are hidden
  in fractions and exponents. One exception (user, session 47): `n % 2 * k` is drawn as (n mod 2)k, and so gets the brackets if the line is edited.
- **Brackets typed in MN stay in the MN** (user, session 44). Where Lean needs a pair that MN hides, a typed pair
  is saved as a second: (x+1) over 2 is `((x + 1)) / 2`, and `(x + 1) / 2` is drawn without. The same goes for `(n !) - 1` and `|(|x| - 1)|`. To lose them, he edits the MN.
  We can add brackets to the Lean that aren't in the MN, but never lose any that were typed, nor change the grouping, as `rw` depends on it.
- **Notation drawn** (chosen by surveying Mathlib; all of the book's, about 62% of Mathlib's statements): → is ⟹ between
  statements and → in types, ↔ is ⟺ with wide spacing (the user's request), `a ≡ b [ZMOD n]` is `a ≡ b (mod n)`, `%` is
  mod, sets use ∣. Also quantifiers, sets, `|x|`, `‖x‖`, √, ∑, ∏, ⋃, ⋂, pairs, `n !`. Choices still to make: `parked.md`.
- Types and names stay as text, with variables in the math's font (on trial, session 53). **Hypotheses stay as code** (user).
  No math fields for unbracketed arguments: `mul_comm a b` would look like a product. Multi-letter names inside math are upright, as one unit; variables are
  italic. `_` is drawn as part of the calc step.
- **Line breaks are kept one-to-one** between MN and Lean, even if a Lean line goes over 100 characters (return to this
  later). Each source line of a multi-line expression is drawn on its own line. If a break falls inside a fraction or
  exponent, the whole expression stays as text.
- `-1/3` keeps −1 in the numerator for now.
- **Don't decide what Lean allows** (user): our code converts notation and leaves validity to Lean. The test for each
  rule: *can we draw this so that it shows what the Lean says?*, not *is this valid Lean?* So chains such as `a = b = c`
  are drawn. But `3x` in the source stays as text, as drawing it would hide the mistake Lean reports, and so do `√f x` and
  `n ! - 1` (user, session 47), which Lean reads differently from how they look. The parser is still
  needed for structure, so its precedence has to match Lean's; anything it doesn't understand stays as text.

### Typing (MN → Lean)
- **MN by default:** typing where math belongs (calc steps, `(h : `, goals, `have h : `, after `show` and `change`, after
  `h : ` in `by_cases`, `obtain`, `suffices` and so on, the next line of an unfinished expression) opens a math field. After `(h : `, a capital,
  `\` or ℝ stays as text. `|` opens one too (user, session 46), but not on the line after a calc step, where it's more likely the next
  case of an `induction` (Claude's choice; he was told).
- **Ctrl+M** opens MN anywhere, or turns the selection into math. **Ctrl+L** switches to plain Lean until the cursor
  leaves the expression.
- **Lean's words end the math** where one can follow it (`ENDING_WORDS` in `slot.ts`): `by`, `from`, `at` and so on, at the space after them.
  If all the letters are variables (`at` in `1/2 at^2`), only once something other than an operator follows. `]` ends it too.
- Enter, clicking away or arrowing out keeps the change; **Esc cancels**. Backspace in an empty field deletes it.
- **Letters:** next to each other, multiplied only if all are declared variables; otherwise one name, as in Lean (`xy`).
  `tt` → `t * t` when `t` is a variable (yes for now; the user isn't sure). Hypotheses don't count as variables; `h1`
  is never split.
- **Functions:** a known function (declared, or in the list in `fromLatex.ts`) needs only a bracket, `f(x+1)`; any
  other name needs a space, `g x`.
- **Keys** (Claude's choices, for the user to judge): space leaves an exponent, denominator or root; `/` takes the whole
  product before it; further digits after `x^1` join the exponent; Tab leaves a box or goes to the next empty one.
  `<=`, `>=`, `!=`, `*`, Lean's backslash abbreviations, `\and`, `\or`, Greek `\a` `\b` `\g` `\e` `\m`.
- **Math is saved while its field is open**, 0.3 s after typing stops, whatever its state, so Lean gives feedback on
  what's been typed. The editor's text changes when the field is left, as one undo step.
- **Unfinished math is kept:** a line ending in `+` may continue below. Math with no Lean version at all (an empty box,
  √) keeps the old Lean in the file, is remembered by the page, and gets a dotted red underline and "Not saved yet".
- End and Home take two presses in a field: end of the math, then end of the line.
- Multi-line expressions are edited one line at a time (yes for now); ↑/↓ moves between their lines.
- **Known oddity:** `f x^2` gives `f (x ^ 2)`, following the drawing, though Lean reads that text as `(f x) ^ 2`. He was told.

### Comments
- Math in comments is stored as Lean in backticks (Mathlib's convention) and drawn without them, **in the comment
  colour** (user's choice). Comments are prose by default: MN only opens there with Ctrl+M.
- Drawn only if it parses as math and isn't just a name or lemma (`simp`, `h1`, `sq_nonneg a` stay text). Chains are
  drawn, and so is math **with a side missing** (`` `≤ 1` ``, `+ 1`, `a =`), in comments only: in code a missing side
  is a real gap that Lean reports.
- **Commented-out code stays as Lean** (user, session 54), as it has no backticks. Adding them would break the code when it's uncommented.
- Everything MN saves to a comment is drawn (tested); what it can't save is the notation with no Lean version yet.

### Lean's feedback
- **Validation comes from Lean** (user): our own messages are only for math with no Lean version. Errors, warnings and
  infos are Lean's, underlining all of any math they touch.
- **Long lines** come only from Lean's linter (Scratchpad turns Mathlib's standard linters on), not our own check.
- The ✓✓ marks, gutter icons and 🛠 follow the Lean extension's own settings, and use its icons, at VS Code's size
  (19 px). Lean's hover info looks better than VS Code's (user): keep its look.
- Lean is started automatically when VS Code opens with only a LeanMN tab, by briefly showing a text editor behind the
  infoview, with a Start Lean button as a fallback.
- **"Try this"** works from the infoview (the user tried it), with Ctrl+. in the editor, and from `[apply]` in the hover (his request;
  VS Code's own editor doesn't).

### Look
- Math: 110% of the text size, exponents 70%, a 1% stroke, italic, not bold (the user's choices). The first two are settings.
- Colours follow the user's VS Code (Quiet Light, comments `#397621`), as `--lean-*` in `src/ui/colours.css`, and each can be set. No setting to
  use the theme's: VS Code doesn't give webviews its syntax colours (he agreed to leave it out).
  Tactic and keyword colours come from word lists in `src/core/highlight.ts`.
- **Lists of suggestions look like VS Code's** (`.symbol-list` in `style.css`, with VS Code's `editorSuggestWidget`
  colours), as he prefers VS Code's: down and to the right of the cursor, small rows, typed letters in bold colour, no
  arrow or animation. In our font, which he likes better. The symbol list has each symbol, at the math's size, where VS
  Code has an icon; autocompletion has VS Code's icons.
- **No key added to the tooltip of the infoview's Restart File button** (he asked; Claude advised against): the button is Lean's, and
  extensions can't look up a key that's been remapped. The Command Palette shows it.
- No header in the editor; it fills the tab like VS Code's own.

### Working together
- The standing rules are in `CLAUDE.md`.
- Before `test:vscode` or `test:lean`, tell the user: their window takes the focus, and his typing breaks them.
- He uses `_run-vs.cmd`, never F5. In its window, the latest build replaces the installed copy. It's empty if Scratchpad is open in another.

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

## Ideas for later
- Help with `rw`: show the hidden grouping on demand, or highlight what `rw [h]` will match.
