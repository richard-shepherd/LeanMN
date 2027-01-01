# LeanMN — Code map

Which file does what, and where to start. Keep it to about this length: one line per file, no detail that the file's own
header comment gives. Update it when a file is added, moved or split: `test/codeMap.test.ts` checks that the sections named
after a folder list exactly its files, and that other files named here exist. Findings by area are in `technical-notes.md`.

## How math gets drawn and typed
- **Drawing:** `declarations.ts` splits up the file → `scanner.ts` finds the ranges in each part → `parser.ts` makes a tree → `toLatex.ts` → `pieces.ts` (one piece per
  line) → `math.ts` draws them. In the infoview: `goalMath.ts` → `drawGoals.ts`.
- **Typing:** `slot.ts` decides whether a key opens math → `math.ts` opens a MathLive field, with keys in `typing.ts` →
  `convertEdit.ts` → `fromLatex.ts` gives the Lean, with names from `scope.ts`.
- **Asking Lean for something** (hover is the simplest example to copy; search for `hover`): `EditorHost` in
  `host.ts` → `vscodeHost.ts`, through `asker.ts` → a kind of request in `Requests` in `messages.ts` → `answers` in `extension.ts`.

## Where to start
| To change | Start at |
|---|---|
| Notation (new symbol or operator) | "To add notation", below. Lean's that we must leave alone, such as `≤i`: `LETTERED` in `lexer.ts` |
| Where math is drawn or opens | `scanner.ts`, `slot.ts`; then `npm run survey:places` |
| When a field becomes plain Lean, and comes back | `rawLean.ts`; `Turned` in `math.ts` |
| What a `\command` in math gives, and the list for it | `symbolList.ts`; `commandKey` in `rawLean.ts`, and `finishName` in `math.ts`. In the text: `abbreviations.ts`, `abbreviationList.ts` |
| What counts as a variable or a function | `scope.ts`; then `npm run survey` |
| Keys in a math field | `typing.ts`; opening, closing and moving between fields: `math.ts`. New lines of math: `mathLines.ts`, and `splitLine` and `joinLines` in `math.ts`. Then `npm run survey:typing` |
| A command or key binding | `vscode/package.json`, `extension.ts`, and `Page.run` in `host.ts` (see `lineCommands.ts`). The infoview's binding stays last, and a `linux` key needs a `win` one |
| A setting | `vscode/src/look.ts` (and `lineNumbers.ts`), and `vscode/package.json` |
| The `.vsix` | `vscode/package.ts` (`npm run package:vscode`), `_install-vs.cmd` |
| Speed | `declarations.ts` (what's kept between edits), `slowMoments.ts`; "How fast it feels" in `technical-notes.md` |
| Colours and look | `src/ui/colours.css` (`--lean-*`, `--math-*`), `style.css`; word lists in `highlight.ts` |

## To add notation
In this order. `test/notation.test.ts` names any operator that one of the conversions lacks, so run it as you go.
1. `tree.ts`: the operator, with Lean's levels, or a new kind of node. The type checker then points to most of the rest.
2. `lexer.ts`: only if it's a symbol of more than one character (`SYMBOL`).
3. `parser.ts`, only for a new kind of node: binary, logical and relation symbols come from `tree.ts`'s tables.
4. `toLean.ts` (a new kind of node) and `toLatex.ts` (how it's drawn).
5. `fromLatex.ts`: what MathLive gives for it, to Lean. The list of symbols (`symbolList.ts`) follows from its tables.
6. Typing: `typing.ts` if it needs a shortcut or an abbreviation; `OPERATOR` and `canContinue` in `slot.ts` if a line can end or
   start with it; `PROOF_SYMBOLS` in `scope.ts` if it makes a statement.
7. `test/randomMath.ts`, so that the random tests use it. Then `npm run test:syntax` and `npm run survey:lean` (Lean agrees), and `npm run survey` (what's drawn in Mathlib).

## `src/core/` (no editor)
- `declarations` (splits a file up, so that what's found in each part is kept until it changes: anything run at each key should use it), `lexer`, `parser`, `tree` (nodes, precedence), `scanner` (where math is), `scope` (what names are)
- `toLatex` (drawing), `toLean` (printing), `fromLatex` (typed math to Lean), `commentMath`, `goalMath` (the infoview's goals, hypotheses and values), `highlight`, `mathNames` (variables and numbers in the text, to look as in math), `tacticText` (what's dimmed), `completions` (which suggestions match), `renaming` (what each use becomes)

## `src/editor/` (the page)
- `page` puts it all together; `host` is its interface to VS Code or the test page
- `math` (the big one: state, widgets, fields, movement), `pieces`, `slot`, `typing`, `typedKeys` (what's been typed in a field, as text), `rawLean` (when a field becomes plain Lean), `symbolList` (for a `\command`), `newMath` (Ctrl+M), `mathLines` (breaking an expression over lines, and joining them: what changes in the text), `convertEdit` (a field's math to Lean, and tidying math typed as Lean)
- Text: `textEditing`, `autocomplete` (Lean's suggestions), `abbreviations`, `abbreviationList` (their list), `comments`, `lineCommands`,
  `highlighting`, `mathNames` (their font), `dimming`, `indentGuides`, `lineNumbers`, `focus`
- Lean's feedback: `leanFeedback` (messages, progress, icons), `boxCoords` (where hover boxes and Rename's go when their text starts out of sight, and clear of tall math), `feedbackRanges`, `gutterIcons`, `leanHover`, `mathHover` (the box for drawn math: its Lean, and Lean's info for the symbol under the mouse), `hoverHtml`
- `goToDefinition`; `rename` (F2, its box); `quickFixes` (Ctrl+., its list and lightbulb, and making an `[apply]`'s edit); `tryThis` (finds the `[apply]`s in a message, and their fixes); `uses` (highlights the name at the cursor's);
  `cursorRest` (asks for the lightbulb and the uses once the cursor stops); `find`, `findMatches`, `searchAsLean`; small helpers: `tidy`, `minimalChange`, `lineEndings`

## `src/ui/`
- `math` (draws LaTeX, with numbers and names marked for colouring, ℚ and so on as in the text, and spacing that MathLive lacks), `mathSymbols` (which part of the Lean the symbol under the mouse stands for), `paleSymbols` (the pale `↑`, `⇑`, `•`, and minus of `∫⁻`), `primedSums` (the pale prime of `∑'`, in the sign's corner), `look` (the look's settings, as CSS variables), `slowMoments` (notes when a page is slow, for LeanMN's output), and the stylesheets, `style.css`, and `colours.css` (shared with the infoview)

## `vscode/src/` (the extension)
- `extension` (the custom editor, commands, status bar, starting Lean), `messages` (to and from the page), `positions`, `documentEdits` (makes the page's edits)
- `lean` (the Lean extension's clients, and Restart File), `leanCheck` (a list of everything we use of the Lean extension, checked at start: add to it), `marks`, `definitions`, `renames`, `quickFixes`, `uses`, `suggestions`, `lineNumbers`, `look` (the settings)
- `infoview` (the infoview's host), `rpc` (its link to its page)

## `vscode/webview/` (the editor's page in VS Code)
- `main`, `vscodeHost` (the page's host), `asker` (requests to the extension, with a time limit), `documentSync` (edits both ways, and the rules for both halves)

## `vscode/infoview/`
- `main` (the infoview's page), `drawGoals` (draws its goals in MN, beside Lean's own elements, which it hides)

## `scripts/`
- `checkAll` (`npm run check`), `syntaxCheck` (`npm run test:syntax`: Lean's parser on our conversions of random math, through `scripts/syntaxCheck.lean`), `leanSurvey` (`npm run survey:lean`: Lean's parser on all the math we draw in Mathlib and other repositories), `askLean` (runs Lean for these; its judge is `scripts/leanJudge.lean`, which is checked on `scripts/leanJudgeCases.lean`), `notationSurvey` (`npm run survey`), `surveyParts` (its names for symbols, and Mathlib's famous theorems), `placesSurvey` (`npm run survey:places`), `typingSurvey` (`npm run survey:typing`: types real Lean into the page, and has Lean compare what's saved)

## Tests
- `test/<file>.test.ts` for each module; `test/browser.test.ts` types in the real page (`test/page/`), and has a page for the infoview's goals
- `test/notation.test.ts`: every operator in `tree.ts` survives each conversion, naming any that a table lacks
- `test/roundTrip.test.ts`: Lean → MN → Lean on random math, from `test/randomMath.ts`, which `syntaxCheck` uses too
- `test/samples.test.ts`: declarations from other people's repositories (`test/samples/`, credited there) keep their meaning, with a list of what stays as Lean
- `test/declarations.test.ts`: after random edits, what's kept for each declaration is the same as from scratch
- `test/documentRaces.test.ts`: both halves of the sync against random edits on both sides
- `test/fakeVscode.ts`: stands in for VS Code's API and the Lean extension, for unit tests of `infoview.ts` and `lean.ts`
- `vscode/test/suite.ts` in a real VS Code; `vscode/test/leanSuite.ts` with real Lean
