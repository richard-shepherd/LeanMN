# LeanMN — Parked

Set aside at the user's request, not forgotten. Read when one is taken up.

## Notation: to decide
The quick choices first, then mock-ups of the bigger ones.

- (a) `¬a ≤ b` is drawn as written; could be `a ≰ b`, or `¬(a ≤ b)`.
- (b) Types in ascriptions and binders shown as written (`(n : ℝ)`, `∀ x : ℝ,`): hide, lighten, or `∈ ℝ`? Since session 64, ℝ in math is in the code font, which is lighter, so this may be enough.
- (c) `(f x).symm` shown as written.
- (d) `{x | p}` uses ∣, also divides (the first ∣ in a set is the separator).
- (e) ZMOD, MOD and PMOD are all `(mod n)`: new math gets ZMOD; mixed in one statement they can't be told apart.
- (f) Not done, as how they should look is a choice: patterns after a `fun`, as in `fun (x, y) ↦ e` (nor are their names known as variables while typing), an inverse that's applied, `f⁻¹ x`, `(↑)`, `↥S`, `⌊x⌋.toNat`, `∀ {x : A}` (braces look like a set), ⨆ ⨅, `Even n` and other statements that are only a name applied (left as text in the editor and the infoview), `if … then … else` inside math (the condition of an `if` in code is drawn), `p.1`, `.id`, `R[X]`, `∮`, `⨍` and the other rarer integrals, an integral over several lines, `∑ i in s`, `∑'[L] i, f i` (93 in Mathlib, with `∏'`'s not counted), and `\sum_{i=0}^{n}` typed (→ `Finset.range (n + 1)`?).
- (g) Editing a drawn line may add brackets that change nothing: `f x ^ 2` comes back as `(f x) ^ 2` (drawn with brackets), and `s / ⋃ i, t i` gets some. Unedited lines are never changed.
- (h) **A fault, rare:** brackets that we add when drawing, around something on two lines, are lost in part when one line is edited, as each line is
  typed by itself: `f x⏎ y ^ 2` becomes `(f z⏎ y ^ 2`, and `2 * -(a +⏎ b)` similarly. Lean reports it. Fix: leave such math as text, as is
  done for `n %⏎ 2 * k` (`product` in `toLatex.ts`), or draw it without the brackets.

Rerun `npm run survey` after each batch.

## Smaller things offered, not done
- Not wanted: Space taking the option chosen in a list of symbols.
- Typing a search as drawn math in a math field.
- Multi-line input in a field: Shift+Enter to split the line at the cursor and indent the new one (not inside a fraction or exponent), and Backspace at the start of a line to join it to the one above.
- Adding the checks in `typing-checks.md` to the browser test.
- **Comments lined up in the file aren't always lined up on the page,** as MN is narrower than its Lean. Options: put
  everything after math back at its file column (big gaps); line up only comments that start at the same column, in the
  same proof, where extra spaces put them there (Claude's suggestion; it snaps into place once columns match); or leave
  it. The user isn't sure. Nothing built.

## Left from the code review
The review (sessions 41 to 48) is finished. Its findings and plan are in git: `git show 7d4b1ff:_notes/code-review.md`, and
`review-plan.md` there. These were left, unless they come up:
- **When there's a big change there anyway:** splitting `extension.ts` (a class for each open editor; `LeanStarter`, `LeanReports` and `CursorStatus` in
  files of their own) and `math.ts` (state and positions; opening and closing a field; keys; the preview while typing), as moves only, in a commit
  of their own. Small duplicates: `toVscode`, `at`, `delay`, `LspRange` (twice), and the bracket tables in `scanner`, `scope` and `slot`.
- **Edits, rare:** if changes here and elsewhere overlap, all the page's unsent edits are lost, not only the overlapping ones; tidying
  strips spaces at the ends of lines inside strings; and closing
  the tab loses math with no Lean version, with no question asked.
- **The infoview, low cost:** its `applyEdit` ignores document versions, and creating or renaming files; after n restarts, Lean's
  notifications are sent n+1 times (the Lean extension's does the same); and the text tab that `LeanStarter` closes could be the user's own.
- **Only for tests:** the page posts its whole text (`shown`) after every change.
- **Typing:** `2|n` with a plain bar saves `2 * |n`, though ∣ was probably meant; new `(mod n)` math is `[ZMOD n]` even in ℕ; `\sin`, `\log` and
  `\max` have no Lean version (`\pm` turns the field into plain Lean).
- **A question of look, for him:** `f (x + 1)` and `a * (b + c)` differ only by a thin space, with one-letter names.
- **The infoview's syntax colours** (Lean's own view, new in v0.0.247) are its standard light or dark ones, not those of the user's theme, as the
  Lean extension's infoview has.
- **Only if other people will work on the code:** a README section for them, pointing to `code-map.md`.

## To ask him some time
- Whether n mod 2k, typed in MN, should be saved as `n % (2 * k)`. It's saved as `n % 2 * k`, and drawn as (n mod 2)k.
- Whether Rename should carry on past `rw [...] at h`, where Lean sees a new `h` (see `technical-notes.md`).
- Whether he wants lemmas' types in the documentation panel in MN, as goals are.
- Whether to add tactics where Lean suggests only names: on the line after `simp`, `exact h` and
  others that could carry on. Ctrl+Space on the blank line does list them.
- **Claude in VS Code** works with our editor (open file, Lean's errors, its edits show at once), except seeing the
  selection (and whether it's told when the open file changes is untested). Low priority.
- **No key added to the tooltip of the infoview's Restart File button** (he asked; Claude advised against): the button is Lean's, and
  extensions can't look up a key that's been remapped. The Command Palette shows it.

## Awaiting from him, from earlier sessions
- Any `[apply]` in the hover that says it couldn't tell which edit it is (tactics with their own titles for fixes aren't matched).
- How dimming the tactics looks (`leanMN.dimTactics`, off by default).
- How typing bars feels: they don't grow until the math is finished.
- How session 32's places look in use (math after `obtain`, `by_cases`, `if` and so on): only tested on the test page.
- Whether warnings, errors or ✓✓ marks still show on the wrong line, after session 38's fix. Ask for the text around it.
- Whether the infoview always ends on the goal at the cursor.
- Whether changing session 51's keys works for him (F12, Alt+←/→, F3, Shift+F3, the infoview's). Tested, but he hasn't said.
- Whether to make the first in the text's list always what a space gives too: it isn't for 27 rare starts, such as `\bi` and `\(` (told, not asked for).
- How typing math feels since session 54: a space leaves the fraction as well as the exponent, and since session 55 the space that ends `\a` counts too (`f \a \b`).
- How x ↦ x² for `fun x ↦ x ^ 2`, and x^{-1} for `x⁻¹`, look and type (Claude's choices, session 56; under Drawing).
- How keeping typed brackets feels in use: `(x+1)/2` typed as in Lean is saved as `((x + 1)) / 2`.
- **Goals in MN in the infoview**: which goals left as Lean's text he'd want
  drawn (`Even n`?), and whether highlighting the whole of a changed expression is all right.
