# LeanMN — instructions for Claude

WA-style (Wolfram Alpha-style) math entry and rendering for Lean 4 / Mathlib proofs.
Start by reading `_notes/discussion-notes.md` (current state and decisions). Read the others only when needed: it lists
them. **Before changing code, read `_notes/code-map.md`** and go straight to the files it names; look up findings in
`_notes/technical-notes.md` by searching it, not reading it all.

## Current phase
- A VS Code extension with a custom editor, in `vscode/` and `src/`. The user is trying it on *The Mechanics of Proof*.
  What's next is in the notes' "Where we are".
- The user tries the extension with `_run-vs.cmd`, which builds it and opens his Scratchpad project
  in an Extension Development Host window. `_install-vs.cmd` installs it in his normal VS Code.
- Before starting each milestone, step or other sizeable piece of work, give the user a summary of
  what it involves, and get his OK.
- **Testing:** while working, run only the tests for what changed (`npx vitest run test/scanner.test.ts`, or
  `npx vitest run test/browser.test.ts -t "<title>"`). Before committing code, run everything once with `npm run check`
  (the same as `npm test` and `npm run typecheck`, in parallel). Also before committing: `npm run test:vscode` when
  the change touches the extension or the page's link to its host, and `npm run test:lean` (real Lean, slower) when it
  touches the infoview, starting Lean, `vscode/src/lean.ts` or `leanCheck.ts`, and after the Lean extension updates.
  Both open a VS Code window that takes the focus: **stop and ask the user first**, and wait for his OK. And `npm run test:syntax`
  (real Lean's parser, 15 s, no window) when it touches the conversion between Lean and MN, and after Mathlib updates.
  And `npm run survey:lean` (2 minutes, no window: real Lean on all the math drawn in Mathlib) when it touches `lexer.ts`, `parser.ts`, `scanner.ts` or the conversion.
  When a change touches typing in math, `npm run survey:typing` (1 minute, no window) as well: compare what it lists as different with `extension-plan.md`.
  When packing changes (`vscode/package.ts`), run `npm run package:vscode`, then `node vscode/test/run.ts --packaged` (ask first, as it takes the focus too).
- **Suggest a new session** when a step is committed and confirmed and there's more to do, after the check below. Not
  for a quick follow-up on the same code. Split big pieces of work into steps that can each be a session.
- Keep `_notes/discussion-notes.md` up to date after each discussion turn. It holds the **current state**, not a
  history: replace what's out of date rather than adding to it. It's read every session, so trim what's old, settled and recorded
  elsewhere, or repeated. There's no size limit: never cut a decision, a preference of his or an open question to save space.
  Past about 25 KB, look for what could move to another file, and tell him what's moved or cut.
  No session-by-session log (git has the history). Findings go in `technical-notes.md`, and new files in `code-map.md`.

- **Before saying the notes are up to date, or suggesting a new session, check them**, without being asked. Reread the
  files rather than going from memory, compare them with the session's commits and discussion, fix what's stale, commit,
  and tell the user what was found:
  - `discussion-notes.md`: "Where we are" (last session, next, what's awaited from him), "What's built", the test count, any
    decisions or preferences he gave in the discussion, and open questions now answered.
  - `extension-plan.md` (finished work out, new plans in), `parked.md`, `technical-notes.md` (new findings; old ones no
    longer true), and `code-map.md` (whether the descriptions are still right: its test only checks the names).
  - `README.md` (features, keys, settings, commands), this file, and Claude's own memory files.
  - When trimming notes, check that what's removed is recorded elsewhere or no longer matters.

## Git
- Claude **commits locally** at sensible points, such as a finished chunk of work, a milestone
  step, or a notes update. Write clear messages. No need to ask first.
- Claude **never pushes**. The user reviews the commits (`git log -p origin/main..`, or VS Code)
  and pushes them.
- **Remind the user to push** at natural break points: end of a milestone, before a pause or the
  end of a session, or when several commits have built up. Say how many commits are unpushed
  (`git status -sb`).

## Writing notes (Markdown)
- Put any math containing `^` or `~` inside backticks, e.g. `n^2 - 4n + 4`. The user's Markdown
  viewer treats `^...^` as superscript. Unicode superscripts (n²) are fine too.

## Comments in code
- Say **why**, not what: the reason, what it relies on, what it doesn't handle. Where a test can say the same thing, prefer the test.
- When changing code, check the comments around it, and in the file's introduction: nothing else checks that they're still true.

## Files
- `test/fixtures/*.lean` are snapshots of the user's practice files (see its README). Read-only.
  Never modify the originals in `D:\code\Lean\Scratchpad\Scratchpad`.
- `test/samples/*.lean` are copied unchanged from other people's repositories. Check the licence before adding any, and credit them
  there and in the README's acknowledgements.
