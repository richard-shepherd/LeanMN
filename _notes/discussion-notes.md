# LeanMN — Notes

The current state, the decisions made, and what's open: **not a history**, which is in git. Replace what's out of date
rather than adding to it. This is the only one of these read every session, so trim what's settled and recorded elsewhere. The others are read when needed:
- `code-map.md`: which file does what, and where to start for each kind of change. Read before changing code.
- `technical-notes.md`: what was found while building each part. Search it, don't read it all.
- `extension-plan.md`: the work that's left. `parked.md`: things set aside.
- `typing-checks.md`: checks for typing by hand. `survey/`: the results of `npm run survey` on all of Mathlib.

## Where we are
- **Last session: 69 (2027-01-01).** Math can be typed over several lines, which he raised with 2.5.8 of the book (under Typing, "Several lines"). He's tried it in VS Code: "it looks good". Then he found it harder than expected to get back to MN after a slip, such as `\nd ` after Shift+Enter. Fixed (under Typing, "Back from raw Lean" and "A misspelt name"); he hasn't tried the fixes yet.
  Session 68: step 4 of validating on Mathlib: Lean's own parser now judges what we draw, save and type, in real files (`npm run survey:lean`, and `npm run survey:typing`). Our grouping agrees with Lean's for 270,000 expressions. It found
  faults in symbols and typing, now fixed: `α ≤i β` and `dsimp% x` were drawn as ordinary operators, `SL(2, ℤ)` and `ℕ∞` got a space when their line was edited, `G →* H` and `- -a` were saved wrongly when typed, `|a - b| / 2` couldn't be typed, and after `a_1` a `-`, `:` or comma was drawn in the subscript. He hasn't tested these yet (told Claude so at the end of the session). Nothing is half done.
  Session 67: from his screenshot, math in `⟨…⟩` and after `set x := ` and `let x := ` is drawn and typed as MN, and so are those variables' values in the infoview (under Drawing and Typing). He hasn't said whether he's tried it.
  Session 66: numbers and names in math keep their colours next to a minus sign, a bracket or a comma, as in `use -6, -5`, where they were black. Then every number given to `use` has the math's font, so the 5 of `use 6, 5` matches the 6 (his request). Then `\pi y` is a product (under Typing). He hasn't said whether he's tried these.
  Sessions 58 to 65 are in git, and what was decided in them is below. He's tried 60 to 65, and said they look good, but hasn't said whether he's tried two parts of 63: `\u x\-1` turning into plain Lean, and MN's list having Lean's abbreviations. Nor has he said how 58's notation and 59's integrals are in use.
  On speed (session 62), he said hover on math "feels much better", and of typing in text "First impressions are good". Typing in math "seems fine", and selecting and copying have looked good since (session 67), so the work on speed is closed. Slow moments are noted in LeanMN's output.
  No feedback is waiting to be dealt with.
- **On trial since session 53:** variables in the text around the math, and numbers given as arguments (since sessions 66 and 67, all those by themselves after `use`, in `⟨…⟩` or after `set x :=`), are shown in
  the math's font (`exact eq_or_ne x 1`). He said "looks good", and he'll live with it for a while.
- **Awaiting from him:**
  - Whether getting back after a slip is now easy enough (session 69).
  - How typing on several lines feels in longer use (session 69; he says it looks good): whether Enter after `∧` or a comma going to a new line is ever unwanted, and whether the new line should be lined up with the math, as it is, or only indented.
  - Whether `s(a, b)`, `V(G)` and `C(X, Y)`, newly typed, should be names with brackets, as `SL(2, ℤ)` is, or get a space or a `*` as now (asked, session 68; not answered). Claude suggested joining `s(` and `C(`, but not `V(`, as V could be a variable.
  - How session 67's changes look and type, above all whether a field opening in `⟨p, hp⟩` gets in the way.
  - How session 66's changes look and type in VS Code. He's been told, and hasn't said whether he minds, that the minus sign of −6 stays dark, as in −x and m² − n².
  - How `\` opening MN feels in longer use (he'll say if he sees anything), whether going by the `h` of a name is right, and whether MN ever opens where he doesn't want it.
  - Whether it bothers him that ℚ is still in the math's font while its math is being edited, with no space after `∃`, and changes when the field is left (told, session 64).
  - How MN's list feels with Lean's abbreviations and order, such as σ before ∑ for `\s`.
  - Only if it comes up in longer use: whether the new box for math gets in the way, as it's over the next lines, and Lean's info can be long. It could be made shorter.
  - How integrals look and type, and Claude's choices for them (under Drawing and Typing). In the infoview, Lean always gives the variable's type, so a goal has d(x : ℝ) where the file has dx: would he rather have dx there too?
    Checked against how Lean prints them, but not looked at in a real infoview.
  - How session 58's notation looks and types in use (`∑'`, `•`, `↑`, `⇑`, `∠`, `⌊x⌋`, `f '' s` and others).
  - How it feels when a field turns into raw Lean as he types (`if x = 1 …`): helpful, or jarring? A slip that did it was a nuisance, which session 61 dealt with.
  - Any problems with the math's font in the text: hypotheses in italics, variables left as code, or `sq_nonneg (x - 1)`, where the `x` is in the math's
    font and the `- 1` isn't. If that bothers him, the next step is in `extension-plan.md`. To undo it all, revert `e0b638f`.
  - Older questions, at the end of `parked.md`: how things built up to session 58 look and feel, and what he'd want.
  - In longer use, whether a field opening even for `use 7` or `use x` gets in the way (session 65).
  - Whether he wants any of these, which he's been told about but hasn't answered: `exists x + 1` like `use`; and `a^(t+2)*b` leaving the exponent at the `)` (`extension-plan.md`, "Known, and rare").
- **Next:** he's carrying on with the book (*The Mechanics of Proof*), and will give feedback as it comes up (his plan, end of session 68). That decides what's built, so start by asking what he's found. Nothing else is agreed. Suggestions if there's nothing: what the judge still lists (`extension-plan.md`, "Known, and rare"), or a sample of Lean from the wild.
- **Sessions:** he'd like fewer, with related steps combined and less for him to do in between. Say when something is better separate.
- **New keys** go the same way as Ctrl+M, as remappable VS Code bindings. Not Ctrl+K Ctrl+M: that's VS Code's Maximize,
  which he uses.

## What's built
A VS Code extension (`vscode/`) with a custom editor, **LeanMN** (`leanMN.editor`), offered for `*.lean` but not the
default: "Reopen with LeanMN" / "Reopen as Text" on the tab's title bar. The README describes it for users.
- The whole file, with math drawn in place and typed as MN, VS Code's and Lean's usual features, and the infoview, with goals in MN and a **MN / Lean** switch.
- **Tests:** 1,765 unit and browser tests on a minimal test page (`npm test`), 42 in a real VS Code
  (`npm run test:vscode`; `LEAN_MN_ONLY=<part of a name>` runs only those, though some rely on earlier ones), 14 with real Lean (`npm run test:lean`), and our conversions against
  Lean's parser, on random math (`npm run test:syntax`) and on all that's drawn in Mathlib (`npm run survey:lean`).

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
- **A VS Code extension with a custom editor**, as VS Code is Lean's official editor, and Lean still checks a file that's open only in ours. The core doesn't depend on the host (`src/editor/host.ts`), so a
  web version stays possible.
- **The extension's ID is `richard-shepherd.lean-mn`.** Nothing is published: `extension-plan.md` has what's needed first.
- **The infoview** is the official one, run in our own panel (a separate panel, like the standard one), following our
  cursor. **Goals and hypotheses are drawn in MN by default**, by the editor's rules for what's drawn, and so are the values of `set` and `let` variables (user, session 67); messages stay Lean's text. The names at the start of each line stay in the code font: he's happy with them as they are (session 67).
  In MN, Lean's hovers and clicks are lost, which the user is fine with, **as long as the switch gives back the original
  infoview** for anyone who wants them. What a tactic changed is highlighted as the whole expression, not the part.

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
- **Notation drawn** (chosen by surveying Mathlib; 92% of the book's statements, 86% to 94% in other teaching material, 72% of Mathlib's, and 77% of famous theorems'): → is ⟹ between
  statements and → in types, ↔ is ⟺ with wide spacing (the user's request), `a ≡ b [ZMOD n]` is `a ≡ b (mod n)`, `%` is
  mod, sets use ∣. `fun x ↦ e` is x ↦ e, in brackets inside anything larger. `x⁻¹` is x to the −1, and `x ^ (-1)` keeps its brackets there, to tell them apart; `f x⁻¹` is f (x to the −1), as it
  would look like 1/f(x) (Claude's choices, session 56, by readability and correctness, as he asked). Also quantifiers, sets, `|x|`, `‖x‖`, √, ∑, ∏, ⋃, ⋂, pairs, `n !`. Choices still to make: `parked.md`.
- **Integrals as in a textbook** (user, from mock-ups): limits beside the sign, a set or `x : ℝ` below it, and dx at the end, or dμ(x) with a measure. The brackets of `(∫ x, f x) + 1` are hidden before `+` and `-`, as the dx shows
  where it ends, and drawn before a multiplication or a power (user, session 59). A type and limits together are d(x : ℝ), and an integral over several lines stays as Lean (Claude's choices). `∮`, `⨍` and others stay as Lean.
- **What matters only to Lean is small and pale** (user, session 58): the prime of `∑'` and `∏'`, in the sign's corner, the minus of `∫⁻`, the dot of `•`, a little larger than `*`'s, and the arrows `↑` and `⇑`. Discreet, but not hidden, as
  `∑' b, f b = ∑ b, f b` and `↑(m / n) = ↑m / ↑n` would look the same on both sides.
  `∠ A B C` is spaced, and `f '' s` is f[s]. `a * b • c` is drawn as a · (b • c), and `a • b * c` as (a • b)c, as Lean groups them (Claude's choice), and `ab • v` typed is `(a * b) • v`.
- **A thin space after `∃`, `∃!` and `∀`** (user, session 64), as the variable leans into the sign. **ℕ, ℤ, ℚ, ℝ and ℂ in math look as they do in the text**: blue, in the code font, at the text's size and weight (user, session 64, from mock-ups). In the math's
  font in both places, they stood out too much.
- **What `use` is given is math** (user, session 65), each argument by itself, if it has an operator or other notation: `use x + 1`, `use (y - 2) / 3, h`, and pairs. Names, numbers, `f x`, `fun` and proofs stay as Lean, with the numbers in the math's font (user, session 66). The commas show where each ends,
  unlike in `mul_comm a b`. **The same goes for each thing in `⟨…⟩`, and the value after `set x := ` or `let x := `** (user, session 67). `exists` and bracketed arguments are left for now.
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
The keys are in the README. Here are the decisions behind them.
- **The aim** (user, session 55): the saved Lean **means what was typed**. If we can draw it so that it shows what the Lean says, it's drawn as MN. If not, it
  stays as the Lean that was typed, character for character. If it can't be saved yet, the page says so. Nothing is ever changed silently. Extra brackets
  are fine, and so is spacing (`a=b` → `a = b`) in math that's drawn. A mistake is saved as the same mistake, for Lean to report.
- **Where the same keys mean different things in Lean and MN, Lean's reading wins** (user, session 55), except for declared variables side by side (`tt`). So (Claude's suggestions, agreed in session 57, though he's
  hardly used these yet): `\subset` is ⊆, `\ssubset` ⊂, `\varphi` ϕ and `\vartheta` ϑ, but `\equiv` stays ≡. `\cdot`, `\times`, `\div`, `\Rightarrow` and `\Leftrightarrow` stay the field's. `x.y` is a part of `x`. `map g p`, with three
  plain letters or more, then a space and an argument, is a function's name, whatever `m`, `a` and `p` are; `3abc d` is still a product.
- **Integrals** (`\int_0^1 x^2 dx`): Claude's choices (session 59), for him to judge, are when `\int` is ∫ and when Lean's ℤ (in the README), `\int^-` for `∫⁻`, and that the `d` only turns upright at the key after the dx.
- **A math field turns into raw Lean by itself** when what's typed isn't supported, keeping it (user, session 55; `rawLean.ts`). What was typed only as MN allows, such as `3ab`, is
  converted. If what was typed isn't known, as after editing inside an exponent, Ctrl+L leaves the math, which says it isn't saved. Not in comments.
- **Back from raw Lean** (user, session 61): once a key that turned the field into Lean is deleted, or undone, the field opens again as it was, with its own undo. If he carries on in Lean and it ends up drawn, it's respelled and
  spaced as MN would be (`≤`, `a ^ 2`), but keeps its brackets, `=>`, and any `<=` that was there before. That's until the cursor leaves it, and never after Ctrl+L. Advised against, and agreed: ignoring keys such as `"`, and going back
  to MN whenever the text could be drawn.
  It works on any line of the math, whatever was typed after the slip, even Enter, as long as nothing else in the file has changed. An empty new line, as after Shift+Enter, gets its empty field back (session 69).
- **A misspelt name** (session 69): `\nd ` or `\adn ` stays in the field, marked as not saved, and one Backspace deletes it. Before, a name turned the math into Lean as soon as it couldn't be one that MN can draw. Now it's only
  once it's finished, as `\ot ` is for ⊗.
- **MN by default:** typing where math belongs (calc steps, `(h : `, goals, `have h : `, after `show` and `change`, after
  `h : ` in `by_cases`, `obtain`, `suffices` and so on, the next line of an unfinished expression) opens a math field. After `(h : `, a capital
  or ℝ stays as text. `|` opens one too (user, session 46), but not on the line after a calc step, where it's more likely the next
  case of an `induction` (Claude's choice; he was told).
- **After `use `, and each of its commas, a field opens** (user, session 65), as it can't be known at the `x` that `+1` is coming. Not for a capital, `h`, `⟨` or `_`, unless it's a declared variable. A comma or `;` ends it. `by` there is Lean's, even if `b` and `y` are variables,
  except that `use by` and Enter is b·y (Claude's choice). After `set x := ` and `let x := ` it's the same (user, session 67).
- **In `⟨…⟩`, only a digit, `-` or a declared number variable opens a field** (user, session 67), as most things there are proofs, and `\` may be for another `⟨`. Other math is drawn once it's typed. Never in a pattern, as in `obtain ⟨x, hx⟩`. For `⟨-x, …⟩`, Tab is needed after `\<`, as `\<-` is Lean's ← (told).
- **`\` opens MN where a statement goes** (user, session 63: `(h : \ex` should be math, `{a : \Q}` shouldn't): in goals, after `have h : `, `by_cases`, `if`, `show` and so on, and in
  `(h : ` if the name starts with `h`, `H` or `ih`: he thinks he always starts hypotheses with `h`, and is happy with exceptions, as long as they're rare and safe. To Lean, `(n : ℕ)` and `(h : n > 2)` are the same, so there's only the name to go by. In `(pos : \ex` it's text until the
  symbol turns out to be ∀, ∃ or ¬, which opens MN with it. It's text in `{x : `, the arguments of a `def`, and tactics. So `\int` is ∫ where a statement goes, and ℤ where a type does.
- **Lean's abbreviations come first in MN too, as this is a Lean editor** (user, session 63). Their short forms work, as `\fo` for ∀, for symbols it can draw. MN's list has them, in the text list's order, then MathLive's other names. **The first is what a space gives**, even if it
  turns the math into plain Lean (`\l` for ←). For a few half-typed names, short for a symbol MN can't draw, a space gives nothing (`\Righ`; he's been told). The rest of the 1,600 or so that MN can't draw aren't listed. Nine names keep MathLive's meaning (agreed): `\times`, `\cdot`, `\ast`, `\div`, `\frac`, `\equiv`, `\Rightarrow`, `\Leftrightarrow` and `\int`.
- **Lean's words end the math** where one can follow it (`ENDING_WORDS` in `slot.ts`): `by`, `from`, `at` and so on, at the space after them.
  If all the letters are variables (`at` in `1/2 at^2`), only once something other than an operator follows. `]` ends it too.
- **Letters:** next to each other, multiplied only if all are declared variables; otherwise one name, as in Lean (`xy`). Variables that the math binds itself count, up to the end of its bracket: `∃ a : ℝ, at < 0` (user, session 64).
  `tt` → `t * t` when `t` is a variable (yes for now; the user isn't sure). Hypotheses don't count as variables; `h1`
  is never split.
- **`\pi y` is π·y** (user, session 66), though other names take what follows a space as an argument, as π is never declared. Not if π is declared as something else, or the math already applies it, as `π F` and `π ⌊x⌋₊` do in Mathlib.
- **Functions:** a declared function, or an undeclared name of two letters or more, needs only a bracket, `f(x+1)`, `foo(x)`; any
  other name needs a space, `g x`. **A power after an argument is of the whole**, as in Lean: `f x^2` is `f x ^ 2`, drawn as (f x)² (user, session 54), and `f x^-1` is `(f x)⁻¹`.
  Lean's own `\-1` is of the argument alone, so `f x\-1` and `\u x\-1` turn into plain Lean, `f x⁻¹` and `↑x⁻¹` (the second: user, session 63). `\u x^-1` is `(↑x)⁻¹`.
- **Keys:** space leaves every exponent, denominator and root it's in, up to a bracket, as Lean reads it (user, session 54). The rest are Claude's choices, for him to judge: `/` takes the whole product before it, and Tab leaves one box.
- **Math is saved while its field is open**, 0.3 s after typing stops, whatever its state, so Lean gives feedback on
  what's been typed. The editor's text changes when the field is left, as one undo step.
- **Unfinished math is kept:** a line ending in `+` may continue below. Math that has no Lean version yet (an empty box or
  √) keeps the old Lean in the file, is remembered by the page, and gets a dotted red underline and "Not saved yet".
- Multi-line expressions are edited one line at a time (yes for now); ↑/↓ moves between their lines.
- **Several lines** (user, session 69): Shift+Enter starts a new line of the math, or splits the line at the cursor, and Enter does too where it isn't ambiguous: after something unfinished (`∧`, `+`, the comma of `∃ x,`), with nothing of the math below yet. After
  finished math Enter only closes the field, as it could be the whole statement. He'd have been happy with Shift+Enter alone. Claude's choices: the new line is under the math above (in a calc step, under what follows `_ = `); Backspace at the
  start of a line, or Delete at its end, joins two; and a line isn't split in a fraction, an exponent or a root, or where the Lean would mean something else, which a note says.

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
- **The box for drawn math** (user, session 60): one box with the math's Lean, and Lean's info for the symbol under the mouse, with the part of the Lean it's about highlighted. It's **below the math**, as
  when typing, and above only if there's little room. **The Lean is always next to the math, with the info beyond it**, so above the math it's the other way up (user, session 62): he wants the Lean at once, and it mustn't move when
  the info comes. It shows after 150 ms (his OK, session 62), not VS Code's 300, which boxes about text keep. Those stay above, as in VS Code. A message about math is in the same box, nearest the math. The `^` of x² can't be pointed at, as it isn't drawn.
- **Long lines** come only from Lean's linter, not our own check.
- The ✓✓ marks, gutter icons and 🛠 follow the Lean extension's own settings, and use its icons, at VS Code's size
  (19 px). Lean's hover info looks better than VS Code's (user): keep its look.
- **"Try this"** works from the infoview (the user tried it), with Ctrl+. in the editor, and from `[apply]` in the hover (his request;
  VS Code's own editor doesn't).
- Lean is started automatically when VS Code opens with only a LeanMN tab, by briefly showing a text editor behind the
  infoview, with a Start Lean button as a fallback.

### Speed
- **The work on speed is closed**, for typing in math, and for selecting and copying (user, session 67). Only reopen it if he reports a problem, and don't suggest it. What's known, and what to ask him then, is in `extension-plan.md`, "Speed".
- **The work for a key shouldn't grow with the file** (user, session 62: reading all of it again was "complete overkill"). What's found in a declaration is kept until it changes (`declarations.ts`).
- **Slow moments are noted all the time**, in LeanMN's output (his OK), as it costs nothing until something takes 50 ms. Never what was typed.

### Look
- Math: 110% of the text size, exponents 70%, a 1% stroke, italic, not bold (the user's choices). The size and the stroke are settings.
- Colours follow the user's VS Code (Quiet Light, comments `#397621`), as `--lean-*` in `src/ui/colours.css`, and each can be set. No setting to
  use the theme's: VS Code doesn't give webviews its syntax colours (he agreed to leave it out).
  Tactic and keyword colours come from word lists in `src/core/highlight.ts`.
- **Lists of suggestions look like VS Code's** (`.symbol-list` in `style.css`, with VS Code's `editorSuggestWidget`
  colours), as he prefers VS Code's: down and to the right of the cursor, small rows, typed letters in bold colour, no
  arrow or animation. In our font, which he likes better. The symbol list has each symbol, at the math's size, where VS
  Code has an icon; autocompletion has VS Code's icons.
- No header in the editor; it fills the tab like VS Code's own.

### Working together
- The standing rules are in `CLAUDE.md`.
- **Before `test:vscode` or `test:lean`, stop and ask him, and wait for his OK** (user, session 56): their window takes the focus, and he may be working in others.
- He uses `_run-vs.cmd`, never F5. In its window, the latest build replaces the installed copy. It's empty if Scratchpad is open in another.

## Open questions
- **Rendering:** flag floor division on ℤ/ℕ (drawn as an ordinary fraction
  for now)? Are optional brackets in a numerator, e.g. `((3 * b - 8) ^ 2) / 3`, too heavy? Keep −1 in `-1/3`'s
  numerator, or put the minus in front as WA does?
- **Typing:** which key adds a calc step? How exactly does WA's editor behave (`/`, `^`, leaving an exponent), and can
  MathLive get close enough, where Lean's reading doesn't decide it? The input rules are provisional, to tune by use. Cursor movement at the end of a line needs
  refining.
- **Long Lean lines:** keep generated Lean within 100 characters, e.g. by breaking at top-level relations or `+`/`-`?
  The problem is telling our breaks from the user's when reading the file back.
- **Recognising tactics** without a fixed list: by position, or from Lean's semantic tokens.

## Ideas for later
- Help with `rw`: show the hidden grouping on demand, or highlight what `rw [h]` will match.
