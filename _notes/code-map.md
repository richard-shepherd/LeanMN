# LeanMN — Code map

Which file does what, and where to start. Keep it to about this length: one line per file, no detail that the file's own
header comment gives. Update it when a file is added, moved or split. Findings by area are in `technical-notes.md`.

## How math gets drawn and typed
- **Drawing:** `scanner.ts` finds the ranges → `parser.ts` makes a tree → `toLatex.ts` → `pieces.ts` (one piece per
  line) → `math.ts` draws them.
- **Typing:** `slot.ts` decides whether a key opens math → `math.ts` opens a MathLive field, with keys in `typing.ts` →
  `convertEdit.ts` → `fromLatex.ts` gives the Lean, with names from `scope.ts`.
- **Asking Lean for something** (hover is the simplest example to copy; search for `hover`): `EditorHost` in
  `host.ts` → `vscodeHost.ts` → a message in `messages.ts` → `extension.ts`, and back.

## Where to start
| To change | Start at |
|---|---|
| Notation (new symbol or operator) | `lexer`, `tree`, `parser`, `toLatex`, `toLean`, `fromLatex`; then `npm run survey` |
| Where math is drawn or opens | `scanner.ts`, `slot.ts`; then `npm run survey:places` |
| Keys in a math field | `typing.ts`; opening, closing and moving between fields: `math.ts` |
| A command or key binding | `vscode/package.json`, `extension.ts`, and `Page.run` in `host.ts` (see `lineCommands.ts`) |
| A setting | `vscode/src/lineNumbers.ts` is the pattern |
| Colours and look | `src/ui/style.css` (`--lean-*`, `--math-*`); word lists in `highlight.ts` |

## `src/core/` (no editor)
- `lexer`, `parser`, `tree` (nodes, precedence), `scanner` (where math is), `scope` (what names are)
- `toLatex` (drawing), `toLean` (printing), `fromLatex` (typed math to Lean), `commentMath`, `highlight`

## `src/editor/` (the page)
- `page` puts it all together; `host` is its interface to VS Code or the test page
- `math` (the big one: state, widgets, fields, movement), `pieces`, `slot`, `typing`, `newMath` (Ctrl+M), `convertEdit`
- Text: `textEditing`, `abbreviations`, `comments`, `lineCommands`, `highlighting`, `indentGuides`, `lineNumbers`, `focus`
- Lean's feedback: `leanFeedback` (messages, progress, icons), `feedbackRanges`, `gutterIcons`, `leanHover`, `hoverHtml`
- `goToDefinition`; `find`, `findMatches`, `searchAsLean`; small helpers: `tidy`, `minimalChange`, `lineEndings`

## `vscode/`
- `src/extension` (the custom editor, commands, status bar, starting Lean), `messages` (to and from the page), `positions`
- `src/lean` (all use of the Lean extension's internals), `marks`, `definitions`, `lineNumbers`, `keys`
- `src/infoview`, `src/rpc` and `infoview/main` (the infoview's host, link and page)
- `webview/vscodeHost` (the page's host), `webview/documentSync` (edits both ways)

## Tests
- `test/<file>.test.ts` for each module; `test/browser.test.ts` types in the real page (`test/page/`)
- `vscode/test/suite.ts` in a real VS Code; `vscode/test/leanSuite.ts` with real Lean
