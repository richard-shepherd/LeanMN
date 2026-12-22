# Plan for the code review's work

The work from `code-review.md`, in priority order. That file has the evidence and details for each finding (A1, B2 and so
on); this one says what to do, in what order, and what's done. Start at the first step not marked done.

**For each step:**
- Read the findings it names in `code-review.md`. Line numbers there are from commit `8ffee69`.
- Give the user a summary and get his OK, as for any sizeable work.
- Write a failing test first. The review's evidence is from simulations, real Lean and reading. (Step 1's A1 and A2 were then
  seen in a real VS Code, by running their new tests on the old code.)
- Mark the step done here, and put any lasting findings in `technical-notes.md`.

**Sessions** (the user's request, to save cost and context):
- Do one step a session, and don't start the next in the same one. Split a big step over several, at a point where the
  tests pass and the work is committed. Steps 1 and 3 may need it: for example, step 3's `test:syntax` first, then the fixes.
- If a step is split, note in it what's done and what's next, so a new session can carry on from this file alone.
- **At the end of each step or part,** once it's committed and the notes are checked (see `CLAUDE.md`), tell the user:
  - what changed, and anything to try in VS Code (`_run-vs.cmd`);
  - that it's a good time to check and push, and how many commits there are;
  - to start a new session after that, and what to type to begin it, such as "start step 2 of the review plan".

| Step | What | Findings | Status |
|---|---|---|---|
| 1 | Edits always reach the document, uncorrupted | A1, A2, A3, A5, E2, F3, part of F6 | **Done** (session 42) |
| 2 | Rename can't stop halfway, or wait for ever | A4, E5 | **Done** (session 43) |
| 3 | Math typed as MN gives the right Lean | B1, B2, E1, F1, F2 | **Parts 1 and 2 done** (sessions 44, 45). Part 3, factorials, bars and `ᶜ`, is next |
| 4 | Drawing and reading Lean | C1, C2, C3, part of B3, F4 | To do; C1 awaits the user |
| 5 | Clear logging when a Lean extension update breaks something | D1, part of D3 | To do |
| 6 | Notes and comments, then close the review | F5 to F8, F10, part of E7 | To do |

Steps 1 to 3 are the ones that matter: they can lose typing, corrupt a file, or save the wrong Lean. New notes from the book
can come between any two steps.

## Step 1. Edits always reach the document, uncorrupted
**Done.** Also fixed: an error from `applyEdit` was never answered, so the page stopped sending; an edit answered after a later
change could lose typing; and A6's point about tidying an untidy file. The findings are in `technical-notes.md`. For step 2:
`settled()` now gives `false` if VS Code can't edit the file, and Rename says so.

The most serious, as typing can be lost with nothing to show it.

1. **Move the document's half of the sync** (`applyEdit` and the change handler in `extension.ts`) into its own module, without
   VS Code (E2). Behaviour stays the same. Both halves can then be tested together.
2. **Add the race simulator as a test** (F3), with a fixed seed: random edits on both sides, and messages in the order the extension
   really sends them (`text` before `rejected`). Page and document must end the same, with no edits lost unless they
   overlap. It should fail until A1 is fixed. Correct the test page's stand-in host (`test/page/main.ts`) too.
3. **A1 and A3: refusals.** Send the document's version and text with every refusal. The page takes them in, then:
   - if the version isn't the one the edit was based on, it sends its edit again;
   - if it's the same, VS Code won't edit the file: **don't resend**, as that could loop for ever. Tell the user. Check what
     becomes of anything waiting on `settled()`, which would otherwise wait for ever.
4. **A2: half characters.** `minimalChange` mustn't start or end inside a surrogate pair. Test pairs sharing their first unit
   (`𝓝` → `𝓤`) and their second, and `rebase` and `bringIn`, which use it.
5. **A5:** hold `edited()` back while `received()` is putting in the new text.
6. Write the sync's rules at the top of `documentSync.ts` (F6), and correct its comment on when a refused edit is sent again.

**Done when** the simulator loses nothing, and `test:vscode` has a case each for A1 and A2 (warn the user before running it).

## Step 2. Rename can't stop halfway, or wait for ever
**Done.** Also, Esc cancels while Lean answers. Item 4 was left out, as it wouldn't give a single undo (see `technical-notes.md`). All
requests go through `asker.ts`, with a 30 s limit, which also covers A6's point about `sendAsTyped` staying on.

1. **Failing tests:** the text changing on both sides of a use while Lean answers, and an error while the changes are made.
2. If the page's text has changed while waiting, say so and ask to try again, **before** any other file is changed.
3. Catch errors, and make the box usable again.
4. Look at making all the changes as one `WorkspaceEdit`, for a single undo. First find out why the page makes its own edits
   (probably its undo history). Leave it if that would make undo worse in the page.
5. **One helper for asking the extension something and awaiting the answer** (E5), with a timeout, which none of the requests has
   now: if an answer never comes, Rename stays on "Renaming…". Use it for Rename first, then hover, definition, suggestions and
   details. A late answer to a rename that timed out mustn't change anything, in this file or the others.

## Step 3. Math typed as MN gives the right Lean
**Part 1 is done** (session 44): items 1, 5 and 6 below. **Part 2 is done** (session 45): items 2 and 7, B2, and the parts of B1 that
come from precedence (`x ^ -1`, `√f x`, `\`), with `#s` as an argument, powers of `a ∘ f b`, and `n % f x * (y)`.
**Part 3 is next:** what's left of items 3 and 4, which needs rules of its own. `KNOWN` in `scripts/syntaxCheck.ts` and
`test/roundTrip.test.ts`, and the `test.fails` cases at the end of the second, list it. Take each off as it's fixed:
- `n !` needs brackets before `-`, `!`, `|`, `‖` and `ᶜ`: `(n !) - 1`.
- Bars directly inside bars need brackets: `|(|x| - 1)|`. `|(|a| / b)|` is typed back with `||`.
- `f (n !) x` becomes `f n ! * x`, and `n!^2` and `sᶜ^2` can't be converted at all.
- Item 7 for these: a typed pair is saved as a second where one is hidden. Fractions, exponents and roots have this, through
  `boxNeedsBrackets` in `tree.ts`, which both drawing and typing use; do the same.
- Item 4's tests for bars: `fromLatex.test.ts` and `parser.test.ts` still expect `|x - |y| |`.

B2 changes the meaning with no error; B1 gives errors for correct math. They share a cause, so do them together.

1. **Add `npm run test:syntax`** (F1): have Lean's own parser check what we write, from both `toLean` and `fromLatex`, and how we
   read it. It should find all of B1 and B2 before anything is fixed.
2. **One precedence table that matches Lean's** (E1), giving each operator's level and its sides', used by `tree`, `parser`,
   `toLean`, `toLatex` and `fromLatex`. Check it against Lean with every pair of operators.
   **Checked, not generated from Lean** (agreed with the user): the check catches any mismatch just as well, including after a
   Mathlib update; some of B1 isn't about levels (no space after an opening `|`, how `n ! - 1` is read), so generating wouldn't
   cover it; and the table is small and rarely changes, so it isn't worth a build step that needs Lean and Mathlib.
3. **Fix B1 and B2 with it.** Brackets in `fromLatex` come from the last operator's precedence, not a list of symbols.
   Factorials and nested bars need rules of their own.
4. **Correct the tests that expect the wrong output:** `fromLatex.test.ts:37` and `:137`, `parser.test.ts:93` and `:195`. Also
   correct the mention of `x ^ -1` in `parked.md`, in item (f).
5. **Keep the round-trip fuzzer** as a unit test with a fixed seed (F2).
6. Add `test:syntax` to `CLAUDE.md`'s testing rules: before committing changes to conversion, and after Mathlib updates.
7. **Brackets typed in MN stay in the MN** (the user's choice, session 44; see "Brackets" in `discussion-notes.md`):
   - Drawing hides one pair where Lean needs it and the MN shows the grouping without it, and draws any more: `((x + 1)) / 2` as (x+1) over 2.
     That's for fractions, exponents and roots, and now for `(n !) - 1` and bars in bars too. Not `(s ∩ t) \ u`, nor `a + (b + c)`.
   - Typing saves a second pair where a typed pair would be the one that's hidden: (x+1) over 2 as `((x + 1)) / 2`.
   - Both must use the same table for which are hidden, or the grouping could change with no error. Try it in the browser tests too.
   - The browser test "brackets typed around the parts…" expects what's saved now, so it changes with this.

**Awaiting the user:** whether Lean that we misread (`√f x`, `n ! - 1`) should stay as text. It only affects reading, so it
doesn't hold up the rest. Until he decides, list these as known differences in `test:syntax`, and leave `parser.test.ts:94`.

## Step 4. Drawing and reading Lean
1. **C2:** character literals and raw strings, so `'"'` doesn't stop the rest of the file being drawn.
2. **C3:** letters in names, copied from Lean's own ranges (`xᵢ`), which affects Rename, scope and colouring.
3. **B3, `1e5`:** leave it as text, or read it whole, so editing the line doesn't change it to `1 * e5`.
4. **F4:** a test that every operator in `tree.ts` survives each conversion, to name any table that was missed.
5. **C1: awaiting the user.** How to draw `n % 2 * k`. Skip it until he decides.

## Step 5. Clear logging when a Lean extension update breaks something
1. **D1:** check everything we rely on in the Lean extension once, at start. Log its version and exactly what's missing, and tell
   the user only if something is. `test:lean` checks the same list.
2. Catch and log the failure in `Infoview`'s constructor, and don't keep a failed result until the window is reloaded.
3. **D3, first point:** take the cursor's place just before sending it, and drop an update once a newer one has begun, so the
   infoview can't show an older goal.

## Step 6. Notes and comments, then close the review
1. **`code-map.md`** (F5): correct what it says about `lean.ts` (`extension-plan.md` says the same, under
   "Architecture"), and add which files to change, in order, to add a notation.
2. **Short introductions** (F8) to `parser`, `toLatex`, `scanner`, `scope`, `slot` and `pieces`, and the position rules in
   `math.ts` (F6). Correct the comment at `parser.ts:63-67` (E7).
3. **`CLAUDE.md`** (F10): comment on why, not what, and check nearby comments when changing code.
4. **Trim `discussion-notes.md`** to under 16 KB (F7).
5. **Move what's below to `parked.md`,** then delete `code-review.md` and this file, and remove their mentions.

## Not planned
To park in step 6, unless they come up first:
- **When there's a big change there anyway:** splitting `extension.ts` (E3) and `math.ts` (E4), and the small
  duplicates (E7).
- **If a long file feels slow:** one analysis per text (E6).
- **Rare or low cost:** the smaller points in A6; `2|n`, and `\pmod` in ℕ (B3); clearing up after restarts (D2); the text tab
  that `LeanStarter` closes (D3); sending `shown` only in tests (D4).
- **New notation:** `\sin`, `\log`, `\max` and so on (B3), which is a feature rather than a fix.
- **A question of look, for the user:** `f (x + 1)` against `a * (b + c)` (C4).
- **Only if other people will work on the code:** a README section for them (F9).
