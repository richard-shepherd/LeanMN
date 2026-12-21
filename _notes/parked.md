# LeanMN — Parked

Set aside at the user's request, not forgotten. Read when one is taken up.

## ✓✓ marks in the wrong place
Seen once, after adding a doc comment above a finished `example` (the mark was on `calc` rather than the `example` line);
Reopen as Text and back fixed it. He couldn't reproduce it, and will bring more if it comes back. Feedback positions are
moved through edits by diffing Lean's text against the page's (`changesFrom` in `feedbackRanges.ts`): a suspect for an
insertion of lines like those around it. When taken up: try to reproduce it in a test (a doc comment added above a
finished `example`; the mark should stay on the `example` line), with variations of that edit if the first doesn't.

## Notation: to decide
The quick choices first, then mock-ups of the bigger ones.

- (a) `¬a ≤ b` is drawn as written; could be `a ≰ b`, or `¬(a ≤ b)`.
- (b) Types in ascriptions and binders shown as written (`(n : ℝ)`, `∀ x : ℝ,`): hide, lighten, or `∈ ℝ`?
- (c) `(f x).symm` shown as written.
- (d) `{x | p}` uses ∣, also divides (the first ∣ in a set is the separator).
- (e) ZMOD, MOD and PMOD are all `(mod n)`: new math gets ZMOD; mixed in one statement they can't be told apart.
- (f) Not done, as how they should look is a choice: `fun x => e` (13k in Mathlib; `x ↦ e`?), `•` (7k), `x⁻¹` (5k; `x^{-1}` is `x ^ -1` already), `↑n` (4k; Lean prints it in goals, so it shows in the infoview; Claude would show it, not hide it), `f '' s` and `f ⁻¹' s`, `∫`, `∀ {x : A}` (braces look like a set), ⨆ ⨅, `Even n` and other statements that are only a name applied (left as text in the editor and the infoview), `if … then … else` inside math (the condition of an `if` in code is drawn), `p.1`, `.id`, `R[X]`, `∑ i in s`, and `\sum_{i=0}^{n}` typed (→ `Finset.range (n + 1)`?).
- (g) Older, ~1% of drawn Mathlib lines convert back differently when edited: `f x ^ 2` comes back as `(f x) ^ 2` (drawn with brackets); names the scope takes for numbers get a `*` (`ringExpChar R`); `s / ⋃ i, t i` gets brackets. Unedited lines are never changed.

Rerun `npm run survey` after each batch. Also check how MathLive gives `\sin`/`\log`, `\forall`, `\iff` etc. when typed
(not tried in the editor yet).

## Smaller things offered, not done
- The list of symbols for a `\command` in math (`symbolList.ts`) has LaTeX names and a few of Lean's (`\and`, `\or`, `\a`): it
  could have all of Lean's abbreviations, as in the text. Not wanted: Space taking the option chosen.
- Typing a search as drawn math in a math field.
- Multi-line input: Shift+Enter to split a line (playground plan, M3 step 4).
- Adding the checks in `typing-checks.md` to the browser test (M3 step 6).
- Lining up comments that are lined up in the file (see the notes' open questions).
