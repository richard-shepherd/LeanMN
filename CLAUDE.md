# LeanMN — instructions for Claude

WA-style (Wolfram Alpha-style) math entry and rendering for Lean 4 / Mathlib proofs.
Start by reading `_notes/discussion-notes.md`, especially "Where we are". The early plan, for the
playground that came first (now removed), is in `_notes/playground-plan.md`.

## Current phase
- **The host is a VS Code extension with a custom editor (Option B)**, chosen after a spike
  (session 11, since removed). Its plan is `_notes/extension-plan.md`: E0 to E3 are built, with Lean's hover info, its
  ✓✓ marks and gutter icons, and Go to Definition (sessions 22 and 23, opening other files in LeanMN), and the cursor's position in the
  status bar with Go to Line (session 24) after them, and Ctrl+M / Ctrl+L as VS Code key bindings (session 25), and Find and Replace, with MN in searches (session 26), and line-number settings with Ctrl+K Ctrl+N to toggle them (session 27, brought forward from E4). The user is trying it on *The Mechanics of Proof*. Sessions 28 and 29 dealt with his first notes (focus lost to the File menu via Alt+Tab, the keyboard back on returning to VS Code, cursor kept on reopening, unsaved changes kept): all confirmed by him. Session 29 fixed the keyboard on a fresh session's return and his item 4 (hover boxes over the cursor), both confirmed. Session 30 did his item 6 first (much more notation drawn, with `npm run survey` over Mathlib to choose it). Session 31 dealt with his notes (Tab in the `\command` popup, Ctrl+K Ctrl+L to reopen as text and back, the line commands as remappable LeanMN commands), all confirmed; at his request item 6's "to decide" list and his item 5 (misplaced ✓✓ marks) are parked, not forgotten (see the notes' "Where we are"). Session 32 drew math in the places the scanner missed (`obtain`, `by_cases`, `suffices`, `if`, definitions and so on), with `npm run survey:places` to find them; his try is awaited. Next: autocompletion. **The playground was removed in session 20** (the user's request: he no longer uses
  it). Only a minimal test page is left (`test/page/`, used by `test/browser.test.ts`), with an in-memory document synced by
  the extension's own `DocumentSync`. Next: the rest of "editor features from VS Code" (agreed order: autocompletion, then
  quick fixes, one at a time, each summarised to the user first; then the small extras as one batch), then E4 (settings, polish, packaging). The code is in `vscode/`
  and `src/`.
- The user tries the extension with `_run-vs.cmd`, which builds it and opens his Scratchpad project
  in an Extension Development Host window.
- Before starting each milestone, step or other sizeable piece of work, give the user a summary of
  what it involves, and get his OK.
- Run `npm test` and `npm run typecheck` before committing code, and `npm run test:vscode` too when
  the change touches the extension or the page's link to its host. `npm run test:lean` (real Lean, slower) when it
  touches the infoview, starting Lean, or `vscode/src/lean.ts`, and after the Lean extension updates.
- Keep `_notes/discussion-notes.md` up to date after each discussion turn. It holds the **current state**,
  not a history: "Where we are" (last session, what's next, feedback awaited), the decisions, things to know,
  and open questions. Replace what's out of date rather than adding to it, and keep it short: no session-by-session
  log (git has the history).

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

## Files
- `test/fixtures/*.lean` are snapshots of the user's practice files (see its README). Read-only.
  Never modify the originals in `D:\code\Lean\Scratchpad\Scratchpad`.
