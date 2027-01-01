# LeanMN — Technical notes

What was found while building LeanMN, by area. **Look things up here; don't read it all:** search for a file or
feature name, or read the one section (`grep -n '^## ' _notes/technical-notes.md`). Which file does what is in
`code-map.md`. Session numbers refer to the git history.

## General: webviews, keys, focus, MathLive, running tests
- **VS Code's webview styles:** VS Code gives a webview page its own default styles, including 20px of `body` padding
  at the sides (reset in `style.css`), and CodeMirror outlines the focused editor with a dotted line (removed). Its
  theme colours reach the page as `--vscode-*` variables, which is how settings can take a theme colour's id.
- **Settings** (from session 27): read in the extension (`vscode/src/look.ts` and `lineNumbers.ts`), sent to the
  page as a message on `ready` and on `onDidChangeConfiguration`, and applied while it's open (a `Compartment` for
  extensions, a `<style>` element of CSS variables for looks).
- **Focus** (sessions 28 and 29, `src/editor/focus.ts`): the keyboard is given back to the editor when it's left
  nowhere in the page, and whenever the page gets the window's focus with it nowhere (even if the editor never had
  it); logged to LeanMN's output (`log` message) when it's lost.
  A click within 500 ms is taken as the reason, and left alone.
- **Keys and VS Code:** VS Code's webview passes each key on to VS Code from the page's window (`did-keydown` /
  `did-keyup`), so stopping a key at the document keeps it from VS Code while the page's own handlers still see it.
  Alt is held back in this way: otherwise VS Code saw the Alt of Alt+Tab released on coming back, took it as a lone
  Alt, and moved to its menu bar. `vscodeHost.ts` passes Alt on only when it was pressed and released on its own.
- **Reopening** uses VS Code's internal command `reopenActiveEditorWith` (what its Reopen Editor With runs), as there
  is no API for it: opening the other editor and closing ours reverted unsaved changes. Check it after VS Code updates
  (the VS Code test covers it).
- **Speed on big files** (session 22, the test page in Edge): opening `Init/Prelude.lean` (6,189 lines) takes ~100 ms,
  the largest Mathlib file (`Analysis/RCLike/Basic.lean`, 1,575 lines) ~70 ms, scrolling to the end ~25 ms. A
  keystroke costs ~80 ms in Prelude and ~35 ms in a 1,500-line file, against ~15 ms in a 187-line fixture. Measured before
  session 30, when little of Mathlib's math was drawn (now about 73% of statements), and before session 62, when each edit read the whole file: measure again before relying on it.
- **How fast it feels** (session 62, his 405-line file, from a key to it being shown; a frame is 16.7 ms). In VS Code's own editor with real Lean: 6 ms for text, 8 for math, about 20 for ↓ or Shift+↓ held down. In our page, without a window: 13 to 18 ms
  for text (38 for the slowest tenth), 22 for math, 18 for ↓ or Shift+↓. Dragging was the same in both, in VS Code. About 12 of a key's 17 ms of work in text was reading the whole file, several times over: now it's 7 ms in all, and shown in 10 to 15.
  Not the cause: Lean's messages (about 0.5 ms each), or Lean's hover (under 5 ms). Not measured: keys in our editor inside VS Code, and the infoview's drawing.
- **Only what's changed is read again** (session 62, `declarations.ts`): what's found in a declaration is kept until its text changes, or the names before it from `variable` and `def`. For 405 lines, 7 ms became 0.8. The results are the same as from the
  whole file, on 453 real files (113,642 lines), but for one thing, on purpose: a bracket that isn't closed no longer runs on into the next declaration, whose math used to be left as text, or read wrongly.
- **Slow moments** (`slowMoments.ts`) come from the browser's own timings, which only call us when something took 50 ms or more. It doesn't time mouse moves as inputs, but a slow frame is noted whatever caused it.
- **Measuring the page** (session 62): Vite on the repo, `test/page/` in Edge with no window (Playwright), his 405-line file, and for each key the time to the next paint, with `Performance.getMetrics` and `Profiler` over CDP for where it goes. Not next to the
  tests, as they share Vite's cache. Times vary by a few ms between runs. The scripts weren't kept in the repo: `bench.mjs` (each kind of key), `attr.mjs` (time by function) and `withLean.mjs` (with real Lean) are in
  `C:\Users\richa\AppData\Local\Temp\claude\s\843110197666\scratchpad`, until Windows clears it.
- **Measuring in real VS Code:** the clicks and keys of a script outside VS Code didn't reach our page once the infoview and Lean had started (three tries; cause not found), though the mouse did. What worked: our VS Code page (`vscode/webview`) in Edge with no
  window, a stand-in `acquireVsCodeApi`, and `lean --server` run directly, with `LEAN_PATH` set to Scratchpad's packages, so nothing there is touched.
- **Go Back between our tabs is ours** (`vscode/src/definitions.ts`), not VS Code's: its history reopens a file *as
  text* when it was ever in a text editor (as while Lean starts, or after Reopen as Text). Once our jumps are used up,
  VS Code's Go Back/Forward take over.
- **Read-only files:** under `.lake` or `.elan` (`isReadOnly`). The page keeps a cursor there, and takes only the host's
  changes (`onlyHostChanges` in `page.ts`). Lean checks a file open only in our editor (hover info in
  `Init/Prelude.lean` works).
- **Key bindings in `package.json`:** give a `win` key as well as `linux` and `mac`. The test VS Code used the `linux`
  key on Windows otherwise.
- **The Lean extension's internals** (not a documented API; all listed in `vscode/src/leanCheck.ts`):
  `(await ext.activate()).allFeatures()` → `clientProvider.getClients()`, each with `sendRequest`. Its
  `diagnosticsChanged` gives all of a file's messages each time, with `leanTags` (1 unsolved goals, 2 goals
  accomplished), `fullRange` and `isSilent` (Goals accomplished is silent, so missing from
  `vscode.languages.getDiagnostics`). We also read what its clients keep (`diagnosticCollection.diags`, progress) when
  we start listening. The progress bar uses its internals too. The infoview and icons are loaded from its install
  folder. To read its code: `npx esbuild <extension folder>/dist/extension.js --outfile=<scratchpad>/lean-ext.js`.
- The Lean extension only starts once a Lean file is visible in a text editor. It turns on
  `files.insertFinalNewline`, `files.trimFinalNewlines` and `files.trimTrailingWhitespace` for Lean files, so the
  document gets tidied text (`src/editor/tidy.ts`) while the page keeps what was typed.
- **Webview keys:** VS Code passes every key on, so keys the page handles must stop there (`vscodeHost.ts`). VS Code's
  Undo command acts on the document directly; the page follows. The page's own commands' keys (such as Ctrl+M) are the exception: bound in VS Code
  (`EditorHost.bindsKeys`, `hostBindsKeys` in `math.ts`), they're marked `preventDefault` so CodeMirror and MathLive
  ignore them (MathLive skips keys already dealt with) but go on to VS Code. There's no way for an extension to know a
  chord is in progress. In tests, Playwright types faster than the round trip: wait for the field after Ctrl+M.
- **Redrawing a line moves a MathLive field and takes its focus**, closing it. So while a field is open, decorations on
  its line (underlines, icons) wait until it closes. Watch for this with anything new that decorates lines.
- **MathLive quirks** (in `src/editor/math.ts`): it takes focus 60 ms late, only draws its contents once focused, breaks
  if removed during `move-out`, needs a wrapper element, ignores `{}` for operator spacing. `typing.ts` reads its
  internal tree (`_mathfield.model`). Check these when upgrading MathLive.
- `fromLatex.ts` must match how `toLatex.ts` hides required brackets; a test checks every fixture line, and `roundTrip.test.ts` random math.
- **Checking against Lean's parser** (`npm run test:syntax`): only Lean can say whether our precedences are right, as our own parser shares our
  mistakes, so a round trip alone finds none of them. It compares what we write with the same math with every part in brackets,
  through `runParserCategory`. Each fault then shows by itself in the pairs of one kind of expression inside another; those that
  need three together (`n % f x * (y)`) only show in deep random ones, and are rare, so they're in `EXAMPLES` too.
- **Lean's parser on real files** (`npm run survey:lean`, session 68; `leanJudge.lean`): it imports all of Mathlib, and runs only the commands of each file that change how the rest is read (`open`, `namespace`, notation), so
  nothing is proved. Mathlib, `Archive` and the corpora take 2 minutes, in twelve workers. A drawn expression has to be a node of Lean's tree by itself, with the same structure as ours in full brackets.
  Of 270,000, our grouping differed nowhere: **every fault was in how the text is split into symbols**, or in where an expression ends. Our other surveys compare by our own tokens, so they can't see `SL (2, ℤ)` for `SL(2, ℤ)`.
  - **What differs and isn't a fault:** `V(G).Nonempty` and `s(a, b).out` (we read the field as of `(G)`, but it's drawn right, and saved right), notation of the file's own (`(π₁ i, j, k)`, `Card H ∩ s`, and a second `+`, at level 50, in `Reproducing/Operations.lean`).
  - **A project's own notation** is taken from the files it imports, without what's in Mathlib, and only the commands for it: reading those files whole took over 10 minutes. 136 in *The Mechanics of Proof*'s repository and 366 of Tao's are still `unread`.
  - **`checkJudge`** has Lean judge 14 cases with known answers in each run, as a judge that sees nothing would look the same as no faults.
  - Lean's parser panics, harmlessly, after an error at a character of several bytes, so `askLean.ts` only shows what Lean says if it fails.
- **Lean's operators that end in a letter** (`LETTERED` and `PERCENT` in `lexer.ts`): `≤i`, `∘L`, `→o`, `dsimp%` and the like are one symbol, so they stay as text. Which there are depends on what the file imports (`0<m` is fine in the
  book, but not with all of Mathlib, which has `<m`), so they count only with a space before them and an operand after. `SL(`, `Gal(` and `s(` are one symbol too: `keepJoined` in `fromLatex.ts` keeps them as they were, and `JOINED` has those that are also
  kept when newly typed.
- **Precedences** are in one table, `BINARY` and `LOGIC` in `tree.ts`. `fromLatex.ts` works left to right, so it learns that
  something needs brackets only at the next operator: it remembers where the last operand and the product so far start (`current`,
  `product`), and puts them in then, as in `(s ∩ t) \ u` and `(a / b) ∘ c`.
- **Brackets hidden in a fraction, exponent or root** are decided by `boxNeedsBrackets` alone, for drawing and typing. If the two
  differed, a pair would be lost, or one more added at each edit. Typing parses what's in the box to ask it.
- **Brackets needed because of the next token** (`endNeedingBrackets` and `barsNeedBrackets` in `tree.ts`, for printing, drawing and typing; run
  in Lean): `n !`, with its space, needs them before `-`, `!`, `|`, `‖` and `ᶜ`, as Lean takes the `!` as the start of an argument.
  `(n + 1)! - 1` doesn't. `|x|` needs them just before `|`, and all of what's in bars does if it starts with `|`: Lean allows no space after an opening `|`.
  `‖‖x‖‖` is fine. We also add them for `(n !) ^ 2` and `f (n !) x`, which Lean could do without. As with boxes, one pair is
  hidden and a typed one doubled, but not across a line break, as each line is typed by itself.
- **The scanner compares with `toLeanAsRead`,** not `toLean`, which would add brackets to `n ! ^ 2` in a file and so leave it as text.
- **Lean that means something other than it looks stays as text:** `√f x` is `(√f) x`, and `n ! - 1` is `n` applied to `!(-1)`. For the second it's the
  space before the `!` that matters. `npm run test:syntax` shows any more as "read" failures.
- **What finishes a typed `\command`**, if it's one of the field's own names, is `completeCommand` in `typing.ts` (Lean's other names: `finishName` in `math.ts`), for every key, as a few give Lean's symbol, not MathLive's (`LEAN_COMMANDS`). Converting them later can't work: the field also writes a ⊂ that's already
  there as `\subset`. Only leaving the field in the middle of one doesn't go through it: MathLive then drops the command.
- **The prime of `∑'`** (`src/ui/primedSums.ts`): MathLive draws `\sum'_{n}` with the prime above the sign, like an upper limit. `\mathop{\sum\nolimits'}\limits_{n}` looks right, but the cursor
  can't get into its range, and a macro puts the range beside the sign. So drawn math gets the `\mathop`, and in a field we replace MathLive's internal `attachLimits`. The browser tests check
  where the prime is, so they fail if an upgrade changes this. A typed `'` is an item of its own in MathLive, with the range beside the sign too, so `addPrime` in `typing.ts` puts it in.
- **MathLive writes letters as commands once math is edited,** also inside a name: `\ell` for ℓ, `\mathrm{h\alpha}` for `hα`. For ϕ ϵ ϑ ϒ
  the command is one that means another letter when typed (`\phi` is φ), so they're drawn as `\mathit{ϕ}`, and commands in a name's font mean exactly
  what MathLive wrote (`EXACT_LETTERS` in `fromLatex.ts`). Only a real page shows this: LaTeX that hasn't been edited keeps its letters.
- **Lean's letters and literals** are copied from `isLetterLike`, `isSubScriptAlnum` (`Init/Meta/Defs.lean`) and `tokenFnAux` (`Lean/Parser/Basic.lean`).
  A `'` isn't the start of a character after `⁻¹`, `'`, `∑`, `∘` or `]`, as Lean has tokens such as `⁻¹'` and `]'`.
- **`|` in a math field** is put in by `typing.ts` as a plain `|` (`\mid` for the one in `{x | p x}`). MathLive's smart fences take each as an
  opening bar, and `field.value` leaves out everything from an unclosed one.
- **`npm run survey` on all of Mathlib** takes 25 s, in twelve workers (nearly two minutes when the files haven't been read lately), and converts every drawn line back. Of 218,361 (session 59), 6,472 get brackets that change nothing, and 11 come back
  different, all known (`extension-plan.md`, "Known, and rare"). It compares whole expressions, so what it lists as different is nearly always real. Run it after changing `scope.ts` or `fromLatex.ts`:
  it found functions taken for numbers, which the unit tests didn't.
- **An entry in a `KNOWN` list can hide other faults** that match its pattern: `-f x * (y)` was behind one for `∘`. Keep the patterns narrow.
- **Double brackets are harmless in Lean:** `((x + 1)) / 2` and `x ^ ((n + 1))` work with `rw`, and Mathlib's standard linters don't mind (run).
- **Checking the page by hand:** start Vite on the repo, open `/test/page/index.html`, call `testHost.open(text)`, with a
  throwaway `playwright-core` script outside the repo.
- **Enter in a math field** only finishes the math; a second Enter starts a new line. In browser tests, type both. After something unfinished, such as `a +`, one Enter opens a field on a new line, and a second closes it (session 69).
- **Math on several lines** (session 69; `mathLines.ts`, and `splitLine` and `joinLines` in `math.ts`):
  - Enter between two drawn lines counted as a change to the math, which turned all of it into plain Lean until the cursor left. `alters` now lets blank lines between its lines be.
  - `textWithField` is what the page last heard from MathLive, which can be a key behind when the computer is busy. A split that used it left an extra space, in about 1 run in 15. What's to be changed now has to be read from the field (`leanInField`).
  - On a new line after finished math, `\and` typed as text looks like Lean's `\` for sets, so the math above counts as being typed as Lean. `openWithSymbol` allows for that.
  - MathLive closes brackets that are left open. At Shift+Enter, `leaveOpen` keeps them open, as the math goes on below.
  - MathLive writes the same math differently in `field.value` and item by item (ℕ). To find a place in a field, compare only what `aroundCursor` gives.
- **Running the tests faster:** `npm run check` (`scripts/checkAll.ts`) runs the browser tests in five parts at once, as
  they take most of `npm test`: 88 s, and 129 in three parts (session 69). Six was no faster when there were fewer. They have to stay independent of each other. Run it by itself: next to `test:syntax` and
  `survey:typing`, three browser tests passed their 30 s limit (session 64). Two typing surveys and a browser test at once also timed out (session 65), so one of those at a time.
- `npm run test:lean` uses the newest toolchain elan has. Running `lean --version` outside a project once installed
  `leanprover/lean4:v4.37.1` into `~/.elan` (harmless; Scratchpad uses `v4.37.0-rc2`).
- After the folder rename, a VS Code window may remember a tab under an old editor name and load forever: close it and
  "Reopen with LeanMN".
- **Hover boxes** about text (for math they're below) go above the mouse's line, as VS Code's, or below if there's no room (`hoverPlace` in
  `feedbackRanges.ts`), so that they don't cover the cursor.
- **Autosave:** LeanMN has none of its own. It's a custom *text* editor, so VS Code's `files.autoSave` applies.
- **Without line numbers** the text starts half as far in (0.875rem, not 1.75rem). He wants no setting for that for now.
- **Each file's cursor and top line** are kept in the workspace's storage (`leanMN.place:<uri>`).
- **Line commands** (`lineCommands.ts`) are LeanMN commands with VS Code's default keys, so a remap of VS Code's own
  doesn't carry over. The page leaves those keys to VS Code; without a host (the test page) it runs them itself.
- **The list for a `\command`** is ours (`symbolList.ts`), with MathLive's turned off (`popoverPolicy`): its list is all of
  LaTeX and can't be filtered. The command is still in MathLive's model: choosing types the rest of its name, then runs
  `complete`. The symbols come from `fromLatex.ts`'s tables (`SYMBOLS`), so a new one is listed by itself. MathLive has no
  `\naturals`, `\integers`, `\rationals` or `\complexes`, so those aren't listed. With no list, Tab finishes the command in
  `handleTyping`, as MathLive's own left it unfinished. Space always finishes it as typed.
  Lean's abbreviations are listed from their own table, those for which `latexFor` (`rawLean.ts`) has LaTeX, and are finished by `finishName` in `math.ts`, as when typed. The first comes from `commandKey`, so it's what a space gives; a unit test checks
  that for the start of every name. In a comment, or when what's been typed isn't known, a field can't become Lean, but still takes the symbols it can hold.
- **The list for an abbreviation in the text** (`abbreviationList.ts`) is a CodeMirror tooltip with the math list's rows
  and look. It opens only as one is typed (`input.type` or `delete.backward`), not when the cursor is put after one, as
  docstrings can have `\frac`. It must come before `autocomplete` in `page.ts`: both take keys at `Prec.highest`, and
  Lean's suggestions, quietly pending after a letter, took Esc first. Order: shortest first, then words before the
  likes of `\l=`. CodeMirror keeps a tooltip's element while its `create` is the same function, so its rows have to be redrawn as more is typed.
- **MathLive's `input` event comes before it draws**, in the next frame. So the cursor's place on the page is one letter
  behind until then (`updateList` in `symbolList.ts` waits).

## Edits, saving and undo (E1)
- Edits: `vscode/webview/documentSync.ts` (the page's half, with the rules for both) and `vscode/src/documentEdits.ts` (the
  extension's). Theirs wins where a change elsewhere overlaps the page's.
- **What `test/documentRaces.test.ts` found,** with both halves and a model of VS Code, delivering messages in random order:
  - The new version comes before the refusal it causes, so the page has to send its edit again on the refusal.
  - An edit has to be answered as soon as the document's change event shows it, not when `applyEdit` returns. Another change can
    come between, and told of that first, the page took its own edit for theirs, and dropped what was typed since.
  - Merging compares tidied texts. Otherwise the first edit to an untidy file, which tidies all of it, overlaps any change.
- **VS Code widens an edit that cuts a surrogate pair** (`𝓝` and `𝓤` share their first half), which leaves half a character in the
  file. So `minimalChange` never does.
- Tidy saving: the Lean extension turns on `files.insertFinalNewline`, `files.trimFinalNewlines` and
  `files.trimTrailingWhitespace`, and the user has auto-save on (`afterDelay`). So the document is
  sent the text tidied, a space at the end of a line only reaches the
  document once something is typed after it, and saving never removes it from the page. `tidy.ts`
  is still used, for this.
- Undo and keys: VS Code's webview passes every key on to VS Code, which runs its own command too.
  Ctrl+Z undid twice (VS Code's Undo works on the document directly), and Ctrl+M switched on "Tab
  Moves Focus". So keys the page has dealt with go no further (`vscodeHost.ts`), and Ctrl+Z and
  Ctrl+Y are always the page's. Undo from VS Code's Edit menu still undoes the document directly,
  one edit from the page at a time, and the page takes that in as a change from elsewhere. An
  extension can't take over VS Code's `undo` command.
- Commands: "Reopen with LeanMN" and "Reopen as Text", as buttons on the tab's title bar and in
  the command palette.
- Colours and fonts: ours, though each colour can be set (session 50). VS Code doesn't give webviews the theme's syntax
  colours, so using them would mean finding and reading theme files.
- Tests in VS Code press real keys in the page, through Chromium's debugging port with Playwright,
  so they go through VS Code's handling of keys.

## Lean's messages and progress (E2)
- Errors come from VS Code's own diagnostics (`vscode.languages.getDiagnostics` and
  `onDidChangeDiagnostics`), a documented API. The extension sends them as offsets in the document's
  text, with the document's version at the time. The page holds them until it knows that version (it
  can arrive just before the `applied` for its own edit), then maps them onto its own text, which can
  differ (edits on their way, tidying, an open math field) with `changesFrom` in
  `src/editor/feedbackRanges.ts`. Feedback for an older version is dropped, as newer follows.
- **Marks and underlines on the wrong line** (session 38, the user's reports of a ✓✓ and then a warning): the page keeps
  spaces at the ends of lines and the file's end as typed, while the file is tidied, so the two can differ in several
  places for as long as the file is open. `changesFrom` made that one change from the first place to the last, and every
  message between moved to its end; reopening the file fixed it. The tidying is now mapped place by place (`tidyingOf`).
- In the page (`src/editor/leanFeedback.ts`): wavy underlines in VS Code's colours, as outer
  decorations, so a message about part of some math underlines all of it. One
  with no length gets the word or character next to it. Hovering shows the messages and the math's
  Lean source in one tooltip, next to the math, below it if there's room; for text, it's above the mouse's line (`hoverPlace`). They move with the text while it's edited (not growing with typing
  at their ends, as in VS Code), until Lean sends new ones. While a math field is open, its line's
  underlines are held as they were: changing them redraws the line, which moves the field and closes
  it (found by the user). The line catches up when the field closes.
- Progress: `clientProvider.progressChanged` from the Lean extension's internals
  (`vscode/src/lean.ts`), giving the file and the line ranges still being checked (kind 2 = stopped).
  Shown as a 4 px orange bar in a gutter left of the line numbers, red where Lean stopped. The
  extension keeps the latest report per file, so a newly opened page gets it.
- Tests in VS Code: made-up diagnostics in a collection of the test's own, and made-up progress
  through the test API (`reportProgress`), as the tests have no Lean extension.

## The infoview, and starting Lean (E3)
- **Which infoview:** the Lean extension's own copy, loaded from its install folder
  (`dist/lean4-infoview/`), not one from npm. So its version always suits the Lean extension (v0.0.246, when this was built,
  had a newer build than npm's latest, 0.15.0, using React 19), and widgets such as ProofWidgets get the
  same infoview as in the standard one. It's loaded with that folder's `loader.production.min.js`
  (`loadRenderInfoview`, the package's documented way). Only the types come from npm
  (`@leanprover/infoview-api`, a dev dependency).
- **The page** (`vscode/infoview/main.ts`, built by esbuild into `dist/infoview/`): our host for the
  infoview, like the Lean extension's `webview.js`. Calls in both directions go through
  `vscode/src/rpc.ts`, the same protocol as the Lean extension's `Rpc`. A note above the infoview says
  when Lean isn't running, with a **Start Lean** button. No security policy, as in the Lean extension's
  infoview, since widgets bring their own code, run from `blob:` URLs.
- **The host** (`vscode/src/infoview.ts`) does what the Lean extension's `InfoProvider` does: requests
  (cancellable), notifications and subscriptions, RPC sessions with keep-alives every 10 s, the
  infoview's settings (the Lean extension's `lean4.infoview.*`, shared with its infoview),
  persistent state, "Try this" style edits (`insertText`, `applyEdit`), and `showDocument`, which moves
  our cursor if it's our file and opens a text editor otherwise. Not done: the infoview's **right-click menu** (VS Code's menus for webviews are tied to the Lean
  extension's own panel).
- **The clients:** `vscode/src/lean.ts` now gives the Lean extension's client provider (internals:
  `getClients`, `clientAdded`, `clientStopped`, and each client's `sendRequest`, events and so on),
  and finds the client for a file as the Lean extension does (innermost folder).
- **The cursor:** the page tells its host where the cursor is (`EditorHost.selectionChanged`, as
  offsets in `textOf`), and the extension passes it on as a line and character. Lines are the same in
  the page and the document. In an open math field, it's the end of the field's math. The host
  can move the cursor (`Page.select`), which closes an open field, keeping its changes.
- **Opening:** the infoview opens by itself beside our editor the first time one of ours is active
  (unless `lean4.infoview.autoOpen` is off), and follows the last active one. **LeanMN: Toggle
  Infoview**, Ctrl+Shift+Enter. The Lean extension binds the same key whenever its features are on. Where two
  extensions' bindings both apply, VS Code goes by each one's place in its own extension's list (weight 400 + place), and
  the later wins. Lean's is 5th, so ours is kept last in `package.json`, and `leanCheck.ts` checks that it's later.
- **A `linux` key in `package.json` needs a `win` one too:** without it, VS Code uses the Linux key on Windows, not `key` (tested in `leanCheck.test.ts`).
- **Remapped keys** (session 51): the page can't look them up, so it only knows the defaults (`isCommandKey`, `lineCommandOf`).
  A new key works as long as the page doesn't use it itself, as keys it has dealt with go no further. So MathLive's
  shortcuts with Ctrl that are only for math (Ctrl+2, 5, 6, -, ; and Enter) are taken out in VS Code. Still kept by the page:
  MathLive's with Alt, which type symbols (Alt+P is π), and CodeMirror's few others in the text, such as Ctrl+I and Alt+L.
- **Starting Lean** (`LeanStarter` in `extension.ts`): if the Lean extension hasn't started its Lean
  features, opening our editor opens the infoview, then shows the file in a text editor in the
  infoview's group, without the focus, so it's behind the infoview's tab, and closes it once there's a
  client for the file (up to 30 s). Start Lean does the same by hand. Once the Lean extension has
  started, it starts Lean for each Lean file opened, so nothing else is needed.
- **Tests:** `npm run test:vscode` (no Lean) covers the infoview opening and saying it needs the
  Lean extension, the cursor passed on (in text and in a math field), the cursor moved by the
  infoview, and toggling (also by the key). **`npm run test:lean`** (slower, about 40 s) uses real Lean: a copy of
  the user's Lean extension and a small project of its own (no Mathlib) in a temporary folder, with a
  toolchain elan already has. Among its tests: Lean starts by itself with only our editor open, the brief
  text editor goes, goals follow the cursor, errors show, toggling, and the key toggling ours.

## When the Lean extension updates
- **`vscode/src/leanCheck.ts` lists everything we use of it** (files, settings, the infoview's key and markup, the clients' methods) and
  checks it when we start: the version and what's missing go in the LeanMN log, and the user is told once per version. `test:lean`
  fails on anything missing. It checks that things are there, not that they behave the same. Add to it anything new that we use.
- **Looking inside an update:** it's all minified on one line, so search `dist/extension.js` and `dist/lean4-infoview/index.production.min.js`
  with a small Node script that prints the text around each match.
- **v0.0.247** added syntax highlighting to the infoview: the setting `lean4.infoview.highlightSyntax`, and `codeTheme` in the infoview's config,
  which isn't a setting (so `saveConfig` mustn't write it). It uses CSS highlights, not elements, so the goals we draw aren't affected.
  The Lean extension passes the user's theme's own colours. We pass only its kind (light, dark or high contrast), which has the infoview's own colours.
- **Getting the clients** can fail and be tried again: a failure isn't kept, and is retried when extensions change. `whenLeanStarts` tells
  the infoview and the feedback, whichever attempt works. A client is added before it starts, and only keeps messages once it has.
- **Updates of the infoview** (`Infoview.update`) take several messages. A newer one stops an older one, and the cursor is taken just before
  it's sent, as the infoview could be left on an older goal.

## Goals in MN (the infoview)
- **How:** React owns the infoview's elements, so `drawGoals.ts` changes none of them but for a class that hides Lean's
  text. The drawn math is an extra element just after it. A `MutationObserver` redraws before the browser paints.
- **What it relies on** in the infoview's markup (checked with v0.0.247): `[data-is-goal]` for the goal, `.goal-hyp` for a
  hypothesis's names, a `span.font-code` child for each type and value, in that order (a value is drawn if it has an operator, but a type such as `ℝ × ℝ` isn't), and messages being in a `pre`. If an update
  changes these, goals stay as Lean's text, and `npm run test:lean` fails.
- **The style sheets** are bundled by esbuild into `dist/infoview/infoview.css`, with the math fonts beside it.
- **Tests:** `goalMath.test.ts`; a browser test on made-up infoview markup (`test/page/infoview.html`); and one in
  `test:lean`, whose other tests run with MN off, as they read the goals as text.
- **Running tests together:** not `test:vscode` with `test:lean` (both need the focus, and both rebuild `vscode/dist`; to
  build once, run `vscode/test/run.ts` then `runLean.ts` with Node). A script of one's own using Vite timed out next to
  the browser tests, and worked with its own `cacheDir`.

## Lean's hover info
- **After E3: Lean's hover info** (session 16, the user's request, agreed). Resting the mouse on text
  shows what VS Code's text editor would: the page asks its host (`EditorHost.hover`, after CodeMirror's
  300 ms), the extension asks VS Code's hover providers (`vscode.executeHoverProvider`, so Lean's through
  the Lean extension, a documented API), and the page draws the Markdown (`src/editor/hoverHtml.ts`,
  markdown-it, raw HTML shown as text, Lean code in our colours), below any message at the same place,
  in the same tooltip. Drawn math has its own box (next section). It works while a math field
  is open elsewhere (positions are moved past the field's math). Tests: unit tests for the HTML, a made-up hover in `test:vscode` (also with a
  field open), and `subst` with real Lean in `test:lean`.

### Lean's info for a symbol in drawn math (session 60)
- **Marks in the drawing would change it.** `\htmlData{at=…}{…}` around each part carries its offset into the HTML, but makes it a group, so MathLive loses the thin space before the `∑` of `x ∑ …`, a root or a tall bracket.
  So `toLatexLines` marks a copy, which is drawn on hover without being shown, and `mathSymbols.ts` matches the two, character by character. The drawings differ in two ways that it allows for: letters
  next to each other are one text only in the unmarked one, and a bracket around a big operator may be stacked from pieces in one and a single character in the other. A test does this for random math and all the fixtures and samples.
- **What's under the mouse** goes by the symbols' boxes, not `event.target`: MathLive's boxes for stacked parts lie over each other, so the target is often a container. A text's box is as tall as its font, so the nearest middle wins.
- **What Lean says:** its hover works at an operator (`/`, `^`, `*`), and gives the range of the whole operation. At the relation of a binder, as in `∀ ε > 0`, it's only about the syntax. It takes a few ms.
- CodeMirror's hover only knows the position of the whole piece, so `mathHover.ts` follows the mouse itself once the box is open. The first hover after a change marks the whole file: 65 ms for 3,000 lines. All boxes at a place share one, and the first decides if it's above.
- **The box mustn't move when the info comes** (session 62). CodeMirror moves a box to the other side when it stops fitting, and `strictSide` isn't passed on for hover boxes. So `goesAbove` chooses the side with room for some info, and the info is
  fitted into what's left (`fit` in `mathHover.ts`). The order is reversed by the style sheet, by CodeMirror's `cm-tooltip-above`. The layout can't be read while CodeMirror creates a box, so its place is passed in.
  A late answer was once thrown away and asked for again. CodeMirror still begins a hover again if the page changes while it waits for one.
- In `test:lean`, moving the mouse from our page straight to VS Code's window left a hover box open (`mouse.move(0, 0)`), so the test goes to an empty part of the page. Not seen by hand.

### Boxes whose text starts out of sight (session 57)
- CodeMirror hides a box whose `pos` is out of sight, sideways too: its style stays `top: -10000px; left: 0px`. Ours are at the start of what they're about, so with a long line scrolled sideways in a
  narrow tab, resting the mouse on the rest of it showed nothing: messages, Lean's hover info, and drawn math's source. Rename's box took the keyboard while hidden.
  `boxCoords.ts` puts them at the edge of the line numbers instead. Hover boxes shown together need the same `getCoords` function, or CodeMirror ignores it.
- It's very likely why `npm run test:lean` failed in 6 runs of 10 in "Lean's quick fixes, and its uses of a name, and Restart File" (`[apply]` "outside of the viewport", with that same style): the page there is 395 px
  wide, with longer lines. With the fix it passed 4 times of 4. A failure was never caught with its cause recorded, though, so if it comes back, look at the scroller's `scrollLeft` first.

## Lean's ✓✓ marks and gutter icons
- **After E3: Lean's ✓✓ marks and gutter icons** (session 16, the user's question, agreed: "Please
  implement the checkmarks"; built in session 17). The Lean extension draws them only in text editors:
  ✓✓ where goals are accomplished, error and warning icons in the gutter (with a line through the lines
  an error spans), and 🛠 after an "unsolved goals" error. **As built:**
  - **Data:** Lean's messages with its tags come from the Lean extension's client provider
    (`diagnosticsChanged`, in `vscode/src/lean.ts`), as VS Code's diagnostics leave out silent ones such
    as "Goals accomplished!" (checked with real Lean: `isSilent: true`, `leanTags: [2]`, and
    `getDiagnostics` empty). Each event has all of a file's messages, even when Lean appends.
  - **Messages from before we listen** (session 18, found by the user): our extension only starts when
    a LeanMN tab first opens, so when VS Code starts with a Lean file in a text editor, Lean has sent
    its messages before we listen, and the ✓✓ was missing until Lean checked the file again. So when we
    start listening, we also read what each client keeps: its messages (`diagnosticCollection.diags`, a
    map from URI to the same params as the event) and its progress (`progress`, the last report for
    each file). The Lean extension's own gutter doesn't need this, as it listens from the start. Other
    way round (LeanMN first, then text) was always fine.
  - **Which lines:** `vscode/src/marks.ts` follows the Lean extension's `LeanTaskGutter`: errors span
    their `fullRange` (ending on the line before if it ends at a line's start), warnings and ✓✓ only their
    first line (✓✓ is on the declaration's first line), 🛠 at the end of an unsolved-goals error's last
    line. **Which icon** each line shows, errors before warnings before ✓✓, with the error's line through
    the others: `src/editor/gutterIcons.ts`, a port of its code.
  - **Settings** (the Lean extension's): `lean4.showDiagnosticGutterDecorations` (also off when Error
    Lens shows gutter icons), `lean4.goalsAccomplishedDecorationKind` (Double Checkmark, Circled
    Checkmark, Octopus, Tada, Off), `lean4.showUnsolvedGoalsDecoration`, its light and dark colours (a
    CSS colour, or a theme colour id as a `--vscode-…` variable), and `lean4.decorationEditDelay`: the
    🛠 waits until that long (750 ms) after the last edit, done in the extension. Changes apply at once.
  - **Look:** the icons are the Lean extension's own SVGs, loaded from its install folder (added to the
    page's `localResourceRoots`), like the infoview, through a style sheet the page writes
    (`setGutterLook`). They're as wide as VS Code's lines (font size × 1.35, 19 px for 14 px; session 18, as
    the Lean extension stretches them to its gutter with `gutterIconSize: "100%"`, and at 16 px they
    looked smaller than VS Code's to the user), in a gutter of their own between the progress bar and the line
    numbers. Lines are taller than VS Code's, so an error's line is carried on to the top and bottom of
    the line in CSS. The 🛠 is a line class with `::after`, which doesn't redraw the line's content, so
    it can change while a math field is open on the line. Without the Lean extension, no images.
  - **Tests:** unit tests for both modules, 3 in `test:vscode` with made-up messages (icons, 🛠, and a
    math field keeping the keyboard while the 🛠 comes and goes), 1 in `test:lean` (the real ✓✓ with
    its image loading, the ✓✓ still there after `listenToLeanAgain`, which forgets what Lean said and
    listens again as if we'd only just started (fails without reading the stored messages), then 🛠
    and an error icon for an unfinished proof).

## Go to Definition
- **Go to Definition: F12 and Ctrl+click.** *Built (sessions 22 and 23).* The page (`src/editor/goToDefinition.ts`)
   sends the position; the extension (`vscode/src/definitions.ts`) calls `vscode.executeDefinitionProvider`
   and takes the first place. Same file: the page moves its cursor. Another file: it opens in LeanMN, as a
   preview tab, with the cursor put there once its page is ready (`showAt` in `extension.ts`). As in VS Code, the
   name is selected, and put in the middle of the window if it's out of view (`selectInText`'s `isCentred`). Library files
   (under `.lake` or `.elan`) are read-only in the page. Holding Ctrl underlines the name under the mouse (not
   in comments, strings or drawn math), in VS Code's link colour. Nothing on drawn math. Found while building it:
   - **Go Back:** VS Code doesn't know about jumps inside our editor, so the page keeps its own (Alt+←/→,
     Ctrl+-/Ctrl+Shift+- on a Mac), then hands over to the extension. It keeps the jumps between our tabs
     (Go Back reveals the tab jumped from, focusing its page), then VS Code's Go Back/Forward. VS Code's
     history alone reopened the first file *as text*: it keeps an earlier text-editor entry for the same file,
     as Lean's start-up (and Reopen as Text) make one. `leanMN.goBack` and `leanMN.goForward` run the page's.
   - Lean checks a file open only in our editor: its hover info works in `Init/Prelude.lean`.

## Rename
- **F2** (`src/editor/rename.ts` → `vscode/src/renames.ts`, built in session 39). The extension asks `vscode.prepareRename`, then
  `vscode.executeReferenceProvider` for the uses, and `vscode.executeDocumentRenameProvider` only to check the new name. It gives this file's changes to the
  page, which makes them one by one in one undo step. Sent back as a new text they'd be one change from the first use to the last.
- **Nothing is changed until all of it can be** (session 43): the page makes its changes only if its text is the one it asked about.
  Once the document has them, it asks for the other files' (`renameOthers`), which are left unsaved. If they can't be made, the page
  undoes its own. So Esc can cancel until then. If no answer comes to that last request, nothing is undone, as they may have been made.
- **Not one `WorkspaceEdit` for all files:** Ctrl+Z is always the page's own history, so it wouldn't give a single undo.
- A change made elsewhere on both sides of the name comes to the page as one replacing everything between, so Rename's box loses its
  place and closes. After one on one side only, Enter tries again.
- Found by asking Lean 4.37 directly (`lake serve`):
  - A name in brackets, `(h)` or `(h : a = b)`, is given as a reference twice, with the brackets and without, and its rename keeps
    only the outer one, so it'd replace the brackets and the type too. So we use its references, less those around another
    (`innermost`). This was his first try at Rename failing.
  - After `rw [...] at h` (and others that change `h`), `h` is a new hypothesis to Lean, with no declaration. Renaming `h` only
    changes the uses before that, or only those after. Not dealt with. VS Code's rename uses the same answer from Lean.
  - It replaces each use whole, so renaming `bar` where it's declared turns `Foo.bar` into `baz`: `renamedUse` keeps the namespace.
  - It offers to rename library names, with edits all through Mathlib (thousands of files for `symm`). So the definition is looked
    up first, and one in a library is refused.
  - `this`, from a `have` with no name, is renamed only where it's used, so it's refused.
  - It doesn't check for clashes with other names, and gives a poor error for a new name that isn't an identifier.
- Lean's uses are for the text it last checked, so Rename waits up to 3 s for it, and every use's text is checked before any change.
- **In a math field**, `letterAtCursor` says which of the field's `x`s the cursor is at, and `nameOfLetter` finds the same one in the
  field's Lean, as letters come in the same order in both. The field is finished first.
- **Ctrl+A in a text box of ours** also reaches VS Code, whose own Select All comes back to the page a moment later, selecting what's
  been typed since: typing `baz` straight after gave `az`. So Rename's box and Find's deal with the key themselves (`isSelectAllKey`).

## Quick fixes, a name's uses, and Restart File
- **What Lean offers as fixes:** "Try this", updating `#guard_msgs`, and from Batteries and Mathlib: replacing a deprecated name, a
  skeleton for an instance or for a definition's equations (at `_`), starting a tactic proof, a pattern match for `cases` or `induction`,
  adding `·` for each goal, removing tactics after "no goals", a calc block, and changing a binder's brackets. Only "Try this" has been tried.
- **Edits worked out late:** `vscode.executeCodeActionProvider` only gives an edit that Lean works out when asked if its last argument (how
  many to resolve) is high enough, and they can't be resolved afterwards. The lightbulb doesn't resolve them, so counts any without a command.
- **`[apply]` in a message** is a widget that only the infoview can run: elsewhere, VS Code's text editor included, it's only text. In our
  hover, clicking it makes the quick fix titled `Try this: ` and the suggestion's text (`tryThis.ts`). It isn't found for tactics that give
  the fix a title of their own. The same fix offered more than once, as for each goal, is listed once.
- **Only edits are offered:** other extensions' fixes can be commands, which act on the active text editor, and ours isn't one.
- **The lightbulb** has a gutter of no width, drawn over the space before the text, so it doesn't share a place with Lean's icons.
- **Highlighting in drawn math** adds a class to the letters, as a decoration can't reach inside math, and changing one on a line with an
  open field closes the field. The HTML isn't in reading order (a fraction's denominator comes first), and doesn't say which digits are
  subscripts, so `uses.ts` goes by the name as written, and by where the digits are. In an open field, the letters aren't highlighted.
- **Restart File** is only `didClose` and `didOpen` sent to Lean's server, with `dependencyBuildMode: 'once'` so that imports are built, as
  the Lean extension does it. Its own command only works from a text editor.

## Autocompletion
- **The details panel** gets its height limit a moment after it's filled, when CodeMirror places it, so a test has to wait before measuring it.
- **From the page:** `autocomplete.ts` (CodeMirror's `autocompletion`, unfiltered) → `EditorHost.suggest` → `suggestions.ts`,
  which asks Lean through the Lean extension's client. `vscode.executeCompletionItemProvider` isn't used: it resolves
  types only for the first suggestions in Lean's order, which is no order, and adds words from the file.
- **What Lean sends** (v4.37.0-rc2, Mathlib): after one letter of a term, 250,143 names in 6.5 s; after two (`ad`), 77,000 in
  1 s; after `add_c`, 3,800 in 0.5 s; tactics, about 490 in 30 ms. So it's asked from two letters, or after a dot. The
  names come in no order, loosely matched, with no edits. A type comes from `completionItem/resolve`, in 2 to 20 ms, so it's
  asked for only when its row comes into view.
- **"Loading suggestions…"** (`loadingBox`) shows after 200 ms of waiting for Lean, where the list will be, unless the last list is
  still up. Lean's answer isn't kept from one word to the next, as it depends on the place (hypotheses, open namespaces).
- **Ranking** is ours (`completions.ts`), and typed letters must be at the starts of words, as in VS Code. After a dot, Lean's
  names leave out what's before it.
- **`isIncomplete`:** Lean is then asked again at each letter; otherwise the page narrows the list it has. Meanwhile the old list
  is shown but can't be chosen from, so a very quick Enter gives a new line.
- **After a line that could carry on** (`simp`, `exact h`, `constructor`), Lean takes the next line's word for more of it, and
  suggests names, not tactics. On a blank line (nothing typed yet) it always gives tactics.
- **The document must have what's been typed** when Lean is asked: `DocumentSync.settled`. If the cursor is after a space that
  ends its line (a blank line, `· `, `by `, `| inl h => `), it's also sent such spaces for that moment (`isAfterEndSpace`,
  `sendAsTyped`), as Lean gives no tactics there without them. After `exact ` and `apply ` it gives nothing either way.
- **Enter in the list's first 75 ms** is a new line, not a choice (CodeMirror's `interactionDelay`), so tests pause before it.
- **Testing a wait:** Playwright can take half a second to notice something, so the test page holds the suggestions back until
  told (`holdSuggestions`), rather than using delays.
- **The details panel** (`drawDetails`, `placeDetails`) is CodeMirror's `info`, always drawn but hidden by CSS until it's wanted:
  CodeMirror only asks for it when the choice changes, and drops one that arrives late, so it's given an element at once, filled
  once Lean answers. Whether it's shown is a class on the root element, kept in the extension's `globalState`, and sent to
  every page. Lean gives documentation for tactics with the list, and for the rest when resolved.
- **Keys** are handled as events, ahead of the math's, which are events too and so come before any keymap.

## Status bar position and Go to Line
- **The cursor's position in the status bar, and Go to Line (Ctrl+G).** *Built (session 24, the user's
   request).* `Ln 5, Col 12 (7 selected)` in Lean's columns only (agreed: a column in drawn math has no clear
   meaning); in an open math field, the columns of its Lean (`Col 9–21`), from the `math` the page adds to its
   selection. A status bar item of ours (`CursorStatus` in `extension.ts`), shown while one of our tabs is
   active (VS Code hides its own then). Go to Line (`leanMN.goToLine`, `goToLineTarget` in `positions.ts`) is an
   input box like VS Code's, also run by clicking the status bar; it goes on Enter only (VS Code's moves while
   typing and moves back on Esc: possible later, needs a select that doesn't take the focus). Found: a key
   binding with `activeCustomEditorId == leanMN.editor` gets keys the page doesn't handle, so Ctrl+G needed
   nothing in the page.

## Find and Replace
- **Find and Replace: Ctrl+F, Ctrl+H.** *Built (session 26).* `src/editor/find.ts`: `@codemirror/search` for
   the query, its highlighting of matches in the text and its Replace All, with our own box (`createPanel`, put at
   the top right by CSS on `.cm-panels-top`, in VS Code's theme colours) and our own Find Next / Previous / Replace,
   as a match in drawn math selects the whole math (agreed: not opening it as a field), and stepping goes past all
   of its matches at once (`findMatches.ts`, unit-tested). Searches that aren't regular expressions are literal, as
   in VS Code. Ctrl+F, Ctrl+H, F3 and Shift+F3 are VS Code bindings (`leanMN.find` and so on; Replace is Cmd+Alt+F on a Mac); the
   page's own keymap (`searchKeymap` isn't used, so Ctrl+G stays Go to Line) has them for the test page, plus
   Escape, Alt+C/W/R and Ctrl+Alt+Enter. Found: a mark wraps drawn math only if its plugin is below the math's
   decorations (`Prec.lowest`) and inclusive. Typing in Find looks from where the selection was before the typing;
   after a Replace that's where the Replace left off. A read-only file gets Find only.
   **MN in a search** (session 26, the user's idea): unless it's a regular expression, what's typed is searched for
   ignoring spacing around operators and brackets (`flexiblePattern`; any spelling of ≤ ≥ ≠), and as the Lean its MN
   stands for (`searchAsLean.ts`: MathLive's `convertAsciiMathToLatex`, then `fromLatex`, with `namesInFile`), only
   for text that looks like math. The replacement is converted the same way. So CodeMirror's query is always a regular
   expression we build (`searchFor`), and the box keeps what was typed in a field of its own (`askedState`); a
   transaction extender makes the search when it's asked, and again when the text changes (names can change). A note
   under the box shows the Lean. Not done: typing the search as drawn math in a math field.

## Which math is scanned, and the surveys
- **Places** (`src/core/scanner.ts`): `have`, `obtain`, `by_cases`, `suffices`, `replace`, `wlog`, `haveI`, `let`/`set` with
  a statement as the type, hypotheses in `rintro`, `intro` and `variable`, `if … then`, and a `def`'s body when it's a
  statement (or its type is `Prop`), and values: what `use` is given, what's in `⟨…⟩`, and what's after `set x :=` (not statements, so `npm run survey` leaves them out of its count). Typing after `h : ` opens math in all of these but `let` (usually a type). Where a
  name could come first (`by_cases |`, `suffices |`, `if |`), and in a `Prop` definition's body, only a digit, `(`, `-`, `|`, `\`, `∀`, `∃`, `¬`
  or a number variable's letter opens it; other math is drawn once it's typed.
- **`npm run survey:places`** counts `=`, `≤`, `∀` etc. outside the places scanned. After session 67, inside: the book
  94.8%, Mathlib 94.2% (94.7% and 93.3% after session 32). Left out on purpose: structure fields (`where`), inside `fun x ↦ …` and terms, `[∀ i, …]` in
  headers, sets as a `def`'s body, and the book's `#push_neg` and `#truth_table`.
- **`npm run survey`** counts notation: what Mathlib's statements stop on first, and whether drawn lines convert back to
  the same Lean (results in `_notes/survey/run*.json`). After run 10 (session 59), 72.6% of Mathlib's statements were
  drawn (72.5% since session 68, as some drawn wrongly are now text), and all of the fixtures' (the whole book: 92.3%). A statement stays plain if it has any notation the parser lacks.
- **The survey finds what's missing, not the tests,** which only check that what's drawn is right. It once counted by our own tokens, so everything stopping at a `'` was one entry, and `∑'` was hidden behind `f '' s`
  (the user found it, session 58). It now goes by the whole Lean symbol (`wholeSymbol` in `surveyParts.ts`), with two examples each, and lists what's plain in **famous theorems** (Mathlib's `docs/100.yaml` and `1000.yaml`):
  77.6% of 416 statements drawn after run 10 (66.7% before `•`, `∠` and so on), with `[` first, then `∀ᵐ`. Statements such as `Even n` aren't counted at all.

### Integrals (session 59)
- **In Lean**, the body is at level 60, so it takes in `+` but not `=`, and a measure is at 70 (`Mathlib/MeasureTheory/Integral/`). So `∫ x, f x + 1` is ∫ (f x + 1) dx, but `∫ x, f x ∂μ + 1` is a sum. There's no `∫⁻ x in a..b`.
- **Hidden brackets:** `endNeedingBrackets` in `tree.ts` says which integral at the end of a sum needs them, for both `toLatex`, which hides one pair, and `fromLatex`, which adds one. Not one inside a function's argument.
- **Which variable it's over is only known at the end**, so `fromLatex` looks ahead for the dx (`findDifferential`), and drawn math has a command of its own for its d, `\differentialD`. A typed `d` becomes that at the next key that can't go on
  with a name (`finishDifferentials`), as it could be the start of `dist`.
- **What's typed as in a textbook can't become raw Lean** (`isTextbook` in `rawLean.ts`), as `∫_a^b x dx` isn't Lean. Once it has its dx it's converted; before that, it stays as math that isn't saved. The typing survey had saved `∫_(a)^(b) x⁻¹dx`.
- **`∫ x, f x` typed as text is never finished:** it was drawn at each space, and what came next went outside it (`isOpenAsText` in `math.ts`), as with `fun`.
- **In goals, Lean always prints the variable's type,** `∫ (x : ℝ) in 0..1, x`, so they're drawn with d(x : ℝ), or `x : ℝ` below the sign if there's no range.
- **MathLive goes by the key, not the character:** over a selection, such as the empty box after `/`, `|` was taken for the `\` it shares a key with, and started a command.

### Pale symbols, images and floors (session 58)
- **`\coe`, `\coefn` and `\smul` are our own commands** (`paleSymbols.ts`): macros in a field, and put in as LaTeX elsewhere, as `convertLatexToMarkup`'s `macros` replaces MathLive's own. A macro can't use a command that's an
  abbreviation of it (`\bullet` → `\smul` → `\bullet`): MathLive gives up at 256 deep, and the field is empty. `\htmlStyle` loses `position` and `top`, and a `$…$` inside `\raisebox` leaks its style into what follows.
- **`f[s]` isn't Lean**, and `ℤ[X]` and `a[0]` are, but not that. So `[…]` is an image only if `f` is known as a function, or the math already had an image (`HAS_IMAGES` in `scope.ts`). Found by `survey:typing`: it had saved `ℤ '' X`.
- **`↑n⁻¹` is ↑(n⁻¹) in Lean**, so it's drawn with those brackets, as `f x⁻¹` is. `↑n ^ 2` is (↑n)².
- **`⌊` and `⌋` are separate items in a field**, unlike `(…)`, so `/` and `⌋` have rules of their own (`selectNumerator`, `leaveForRound`).

### Functions and inverses (session 56)
- **`f x⁻¹` is f of x⁻¹ in Lean**, but a reader takes f x^{-1} for 1/f(x), so the argument is drawn in brackets. A power typed in a field is of all of `f x`, so Lean's `\-1` there turns the field into Lean. So it does after `↑x` and `⇑f` (`COERCED` in `rawLean.ts`).
- **`fun` runs on to the end**, so it's drawn in brackets inside anything larger. Typed as Lean, it could be drawn at each space, and what's typed next would go outside those brackets:
  `f = fun x => x ^ 2` was saved as `(fun x => x) ^ 2`. `isOpenFunction` in `math.ts` keeps it as text until the cursor leaves it. The typing survey found it.
- **Names after a `fun`, `∀` or `∃` hide earlier ones only until its bracket closes**, or a line that isn't indented further (`bound` in `scope.ts`). Before, a number `x` was unknown for the rest of the proof
  after any `fun x`. Binders in brackets, `fun (x : ℝ) ↦`, still last until the next statement.
- **Names that a field's own math binds aren't in the file until it's left**, so `fromLatex` adds them as it reads (`withBinders` in `scope.ts`): after `∀`, `∃`, `∑` and so on, `↦`, and the `|` of a set. Before session 64, `∃ a : ℝ, at<0`
  couldn't be converted, and `∃ a b : ℝ, ab<0` was saved with a name `ab`. Keys go by them too (`namesWithin`), or the `at ` there would end the math. Patterns, as in `fun ⟨x, y⟩ ↦`, aren't dealt with.
- **Ctrl+M after `suffices ` didn't open a statement unless a number `x` was declared**, so `from` didn't end it. It asks about `(` as well now.
- **`fun x : ℝ ↦ x` can't be typed as math without brackets**, as the `:` ends the math. It works in brackets, or typed as Lean.

### Is Mathlib typical? Other Lean to test on (session 56)
- **Statements drawn, by folder** (`npm run survey -- <folder>`), before `fun` and `x⁻¹` were drawn, which took all of Mathlib to 65.8%: the fixtures 100%, `Archive/Imo` 83.7%, `Archive` 80.9%, `MathlibTest` 79.5%, `NumberTheory` 72.0%,
  `Counterexamples` 70.7%, all of Mathlib 62.5%, `Analysis` 61.8%, Batteries (programming) 56.5%, `CategoryTheory` 38.8%. So Mathlib's figure is pulled down by its abstract parts.
  In `Archive`, what's left stops on `fun`, `x.y`, `•`, `[`, `↑`, `(· ∣ ·)`, `∫`, `⌊x⌋`, and not on the arrows of category theory.
- **Lean elsewhere** (GitHub, 2026-12-26; KB of `.lean` files): teaching: `leanprover-community/mathematics_in_lean` (310), `PatrickMassot/GlimpseOfLean` (252),
  `djvelleman/HTPILeanPackage` (276), `ImperialCollegeLondon/formalising-mathematics-2024` (565), `hrmacbeth/math2001` (191, no licence), `teorth/analysis` (2,107). Competitions:
  `dwrensha/compfiles` (7,695). Projects: `teorth/pfr`, `fpvandoorn/carleson`, `ImperialCollegeLondon/FLT`, `leanprover-community/physlib`, `leanprover/cslib`. Apache-2.0 but for the one.
- **Surveyed** (session 56; downloaded to `D:\code\Lean\Corpora`), before and after `fun`, `x⁻¹` and `⊈` were drawn: *Glimpse of Lean* 92.0 → 92.8%, the whole of *The Mechanics of Proof*
  90.3 → 92.3%, *Formalising Mathematics* 78.5 → 86.7%, *Mathematics in Lean* 83.6 → 85.7%, Compfiles by people 84.0 → 85.5%, *How To Prove It* 85.4% both times, Tao 77.2 → 81.0%, Compfiles
  naming an AI 80.9 → 83.7%. Only `Solutions` was used where exercises are there twice (both for *Mathematics in Lean*), and only `Math2001` of the book. **Compfiles is about half by AI** (316 of 653
  files name one at the top, 61 name nobody).
- **After integrals** (session 59), over whole folders, so not quite comparable: *Glimpse of Lean* 94.0%, *The Mechanics of Proof* 92.2%, *Formalising Mathematics* 90.7%, *Mathematics in Lean* 89.9%, Tao 89.3%, *How To Prove It* 87.0%, Compfiles 86.4%.
- **What those written by people still stopped on** (session 56), by the mean share of a source's statements: `[` 1.4% (mostly *How To Prove It*'s own `[a]_m`, and lists), `f '' s` and the like 1.2%, definitions by cases
  1.0% (not really statements), `↑` 0.8%, `x.1` and the like 0.7%, `•` 0.7%, `f ⁻¹' s` 0.4%.
- **Would be saved wrongly if edited:** `h * α'` as `hα'` (3, Tao). No others: the 2 listed for Compfiles only gain a pair of brackets, split over two lines.
- **What follows `use`** (session 65; `exists` counted too), by argument, as a number or name / math with an operator / the rest: *The Mechanics of Proof* 66 / 28 / 5% (117 `use`s), *Glimpse of Lean* 52 / 13 / 35%,
  *Formalising Mathematics* 55 / 25 / 20%, *Mathematics in Lean* 55 / 22 / 23%, Compfiles 49 / 20 / 32%, Tao 46 / 12 / 42%, Mathlib 39 / 12 / 49%. *How To Prove It* has none. The rest is `f x`, `max a b`, `fun`, `⟨…⟩`, and proofs (`h`, `by simp`),
  which the book never has after `use`. Our parser reads all of the book's arguments. In Mathlib, 673 of 3,112 have a comma.
- **After `use`'s arguments were drawn** (session 65): 417 more lines drawn in the teaching sources, Compfiles, and Mathlib's `NumberTheory` and `Analysis`, all converting back. The typing survey's random pick changed with it, so its seeds give other lines than before.
- **Values in `⟨…⟩`, and after `set` and `let`** (session 67; `isTermKind` in `scanner.ts`): about 3,300 drawn in the teaching sources, Compfiles, Tao, and Mathlib's `NumberTheory` and `Analysis`, all converting back, and none in a pattern.
  Patterns (`obtain ⟨x, hx⟩`) are told apart by going back to the word they're given to (`isPattern`). A sum's own comma isn't the end of an item (`BINDERS`), for `use` too. `⟨…⟩` in a statement is part of the statement.
- **`\<` turns into `⟨` only at the next key**, as `\<-` is ←, so that key is dealt with again once the `⟨` is there (`endsAngle` in `math.ts`).
- **Samples from them are in `test/samples/`**, none from *The Mechanics of Proof*'s repository, as it has no licence.
- **In the wild:** Hugging Face's `MathCorpus/lean-source` has whole files from public repositories with open licences (6.09 million files, 20.1 GB). It doesn't say which were written by AI.
  `internlm/Lean-Github` (2024) is by theorem, from 100+ repositories.
- **Zulip:** its `llms.txt` wants the administrators' permission for a bulk download. The public archive gives no licence, and was last updated on 2026-02-28.

## Packaging (session 50)
- **`vscode/package.ts`** copies only what's needed to a temporary folder and packs that. The version's last number is the count of commits, as
  VS Code may refuse to reinstall the version that's running. `npm audit`'s two warnings (session 50) are from `@vscode/vsce`'s `minimatch`, which isn't packed.
- **`node vscode/test/run.ts --packaged`** runs the `test:vscode` tests on what's in the `.vsix`. Pack it first.
- **A development window** (`--extensionDevelopmentPath`) leaves out a folder that's open in another window, so opens empty (from VS Code 1.148's `mainImpl.js`).

## How math and names look
- **The look's settings** are CSS variables set on the page's root (`src/ui/look.ts`), replacing those in the style sheets. A colour that CSS doesn't know is ignored.
- **ℕ, ℤ, ℚ, ℝ and ℂ in drawn math** (session 64): MathLive draws ℚ as a `Q` in a font of its own (class `ML__bb`), so `renderMath` puts in the real character, in the text's font (`--code-font`, which the infoview sets to VS Code's). A field, in MathLive's shadow DOM, isn't changed.
  The thin space after `∃` is put in there too, as for `∧`, not in `toLatex`, where it would be an item in the field for the cursor and Backspace.
- **MathLive puts neighbours in the same font in one piece of text** (session 66): `−6`, `(6,`, `6!`, `−foo`. So `renderMath` colours the numbers and names within a text, each in a `span` of its own if there's anything else there.
  To see what MathLive makes of some LaTeX, without a page: `convertLatexToMarkup` from `node_modules/mathlive/mathlive-ssr.min.mjs`.
  Each `f` gets an element of its own, so `0xff` is marked as a number before it's drawn, with `\class` (session 70).
- **Dimming** marks the text between the math, as opacity on a mark round the math would dim it too. It goes by the tactics' word list.
- **Variables in the math's font** (session 53; `mathNames.ts` in `src/core` and `src/editor`) are marks, not widgets, apart from the colouring, as `highlight` also
  colours the Lean shown on hover, which stays as code. The mark is on all of a name: on only the `x` of `x₂`, it split the highlight of the name's uses in
  two. `line-height: 0` stops the larger font making lines taller. `Scope` gives `h : Even n` as `unknown` and `h : P → Q` as a function, so
  for those it goes by the name. The numbers that are values by themselves, as `use` is given, come from the scanner (`rangesIn.all`, session 66), as the token before them is only a comma, which is also in `simp [foo, 5]`.
- **Math in comments, when not drawn,** can still be opened with Ctrl+M: `editAsMath` looks for it in the text.

## What's typed in a field, as text (session 55)
- `typedKeys.ts` keeps the text for each state of the field (its LaTeX and the cursor), updated at the next key, once MathLive has dealt with the last. So **anything we insert ourselves
  in a field has to be followed by `setTyped`**, or the text is lost there, as it was after every `|`. A key that ends the math mustn't be noted, or it's in the text twice.
- MathLive: `['complete', 'reject']` drops a `\command` that's being typed. While there is one, the cursor counts as in that, not in the exponent around it. The first key after it doesn't count
  as the first of two, as in `<=` (`noteFinished`). It writes `%` as `\%`, and a `₁` put in a subscript as `\_{1}`.
  It keeps the cursor in a subscript after `a_1`, so we leave it at what can't be in one (`leaveSubscript`, session 68). Code that moves the cursor while typing has to note what was typed again (`setTyped`), as that's remembered
  for each cursor position: without it, math that can't be drawn can't go back to what was typed, and part of it is lost.
- **`0x1F`, `0b101` and `0o17`** (session 70): Lean reads `0x3` as a number even if `x3` is a variable, and `0x` or `0b2` is an error, so a product is never lost. `0 * x * a` needs its dot, or editing the line would make it `0xa` (`wouldBeHex` in `toLatex.ts`). They're drawn as
  `\mathrm{0x1F}`, whose `\mathrm` is dropped as it's read back (`tokens` in `fromLatex.ts`), as elsewhere it starts a name. `0xff_ff` in a file stays as text, as a `_` in a field is a subscript. Lean turns them into decimal at once, so goals show 819 for `0x333`.
- **`π`** (`kindOf` in `scope.ts`, session 66) counts as a number unless it's declared, or applied in the Lean that's there (`addNames`). `npm run survey` found that `π ⌊x⌋₊` has to count as applied: 6 lines of Mathlib would have been saved as products if edited.
- **Names** (`scope.ts`): a `def` with only a type may have arguments from `variable (…)`, so isn't a number. In Lean that's there already, `d a` shows that `d` is a function.
- In `JSON.stringify`, a replacer's own result isn't passed to it again, so taking off double brackets needs a loop.
- **Getting the field back** (session 61; `Turned` in `math.ts`): going back through the text's undo steps to before the key leaves no step for the slip. The new field takes the old one's MathLive state and undo steps (`restoreField`),
  as its LaTeX loses an empty exponent: `a^{}` opens with the cursor after it. That was also wrong with Ctrl+M on `a^`, which now gets a `\placeholder`.
  The steps on the way back can be drawn: `\l`, before it becomes ←, is Lean's set difference `\ l`. So `turned` is kept through an undo (session 69).
- **Lean's abbreviation `n` gives `\n` itself** (session 69), so that it's left alone in strings. We took it for a symbol that can't be drawn, so `\nd` became `a = b \nd`, which was drawn as a set difference with `nd`.
- **Trying slips by hand misses most of them:** a script that printed the page after each key, for 27 slips, showed the faults at once (session 69). On an expression's second line, any key after the slip ended the typing as Lean, as the check was on its first line.
- **A change that shouldn't be an undo step of its own** has the user event `input.type.compose`, which CodeMirror always joins to the last step (`tidyTurned`). Leaving it out of the history instead would break undoing the typing before it.
- **What follows `(name : `** (session 63): in the book and six other projects, of the types that start with a symbol, about 1,780 were statements and 36 not where the name starts with `h`, `H` or `ih`, and about 100 and 3,280 for other names.
- **When more math opens fields, Lean that MN can't draw goes through them too.** `⌊b⌋₊.primesLE` and `a /ℚ n` were taken for products, and `suffices ‖∑' n : ℕ` got a `:=`. `npm run survey:typing` found all three, with `--seed 1` to `3`: compare with the last commit.
  After `use` (session 65), it was `by simp`, taken for b·y·simp (`startsProof` in `rawLean.ts`), and the `++` of lists. If a change adds places, the seed picks other lines, so type the lines that differ on the last commit too: a `git worktree` outside the repo, with a junction to
  `node_modules` (delete the junction before removing the worktree). `--only 'use '` picks the lines with that in them.
  After `⟨…⟩`, `set` and `let` (session 67), 149 lines with them gave nothing new. `Prod.snd''(s)`, typed without a space, is a name ending in `''` to Lean too.

## Typing survey (session 54)
- `scripts/typingSurvey.ts` types lines as Lean, then as MN, and has Lean compare what's saved, in the line's place in its file (session 68; by our own parser where Lean can't read the original).
  "Only Lean sees it" marks what ours would have let through. `--wide` types 2,000 lines, from the corpora too, with a new seed each time. "Refused" is
  notation the page says it can't save, so not a fault. `--seed` picks other lines, and `--delay` puts time between keys, but nothing it found
  depended on speed.
- **To compare with** (end of session 68). Seed 1: as Lean all 240 the same, as math 5 different. `--wide --seed 810907`: as Lean 3 different and 1 refused, as math 25 and 1. `npm run survey:lean`: 45 read and 15 saved differently, all known.
  After session 69, seed 1 is the same. The wide one has 4 different as Lean, the new one being a bracket closed on a later line, as in "Known, and rare".
  That one also logs "Mathfield not mounted", from Ctrl+M (`editAsMath`, `startEditing`), as it did before session 69. Not looked into.
  After a change to typing, repeat the same seed: it showed that the first fix for subscripts lost part of 6 lines, which the tests and the 240 lines hadn't.
  After session 70, seed 1 and `survey:lean` are the same. The wide one wasn't run.
- **The surveys type without pauses,** so they miss what MathLive does on a timer. A second after a digit, it made `2e+1` 2 × 10⁺¹, until that was turned off (`scientificNotationTemplate` in `math.ts`, session 70). `page.waitForTimeout(1500)` after typing shows it.
- **Beside `survey:lean`,** it was fine with `LEANMN_WORKERS` at 4 for this and 8 for that: both done in 2 min 12 s, with 24 GB for Lean (session 70). `npm run check` with `npm run test:syntax` is fine too.
- **Otherwise, run one at a time.** One takes 30 to 60 s, but four together took 146 s each, and two with a browser test timed out (session 65). To compare with the last commit, run it in a copy (`git archive HEAD`, with a junction to `node_modules`), with the same seed.
- **What it finds may be its own mistake:** `5⁻¹¹` was, as it typed the ¹ again once `\-1` had turned the field into Lean. Type the line by hand before looking for a fault in the editor.
- `--only ∫` keeps to lines with that symbol. As MN, integrals are typed as in a textbook if all of an expression's can be, and `⁻¹` as `\-1`.
- As Lean, it types Lean's own abbreviations, and the next key finishes them if it can. As MN, it types MathLive's names. It never gives up on a line, as the field becomes Lean.
- **MathLive, found by it:** a new `\sqrt` is selected whole, unlike a fraction's first box. `x'` has its prime as an exponent, which the next `^` replaces, and so does
  `^` after any exponent that a digit has left. `)` typed in a box closes two pairs. A pair not closed yet has `rightDelim` `?`, but `field.value` closes it.
  The key that opens a field isn't in the buffer for shortcuts of two keys, such as `<=`.
- The atom before the cursor may be a pair that was just closed. To know whether the cursor is in brackets, start from its parent.
- Vitest hides what a passing test prints: for a throwaway test that logs its results, add `--silent=false`.

## What an extension like ours can and can't take from VS Code
- **Inheriting VS Code's editor features:** only Lean's data can be inherited, through VS Code's
  `vscode.execute*Provider` commands (as hovers are; other extensions' providers come too), or from Lean itself through
  the Lean extension's client (suggestions). VS Code's editor UI can't, as its commands act on the active text editor and
  ours is a webview, so each feature needs its own UI, usually a CodeMirror package. A hidden text editor or Monaco were rejected.
