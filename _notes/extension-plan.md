# LeanMN — VS Code Extension Plan

Drafted 2026-12-18 (session 11), after the Option B spike (removed in session 21; its findings are in the notes) and the user's choice of
Option B. Background: `discussion-notes.md`, "Decisions", "Host". **Status: agreed by the user
2026-12-18, including a separate infoview panel (E3). E0 to E3 are built (sessions 12, 13, 15 and 16), and after them Lean's hover info (session 16) and its ✓✓ marks and gutter icons (session 17, adjusted in session 18). In session 18 the temporary controls for the math's look were removed, and "maths" became "math" everywhere. In session 20 the playground was removed (the user's request), leaving a minimal test page (`test/page/`) for the browser tests, so what this plan says about keeping the playground is history. Next are editor features from VS Code (F12, built in sessions 22 and 23; the cursor's position in the status bar and Go to Line, session 24; Find and Replace, session 26; line-number settings and Ctrl+K Ctrl+N, brought forward from E4, and the editor flush with the tab's left edge, session 27; fixes from his use with the book, session 28: the keyboard kept in the editor, Alt held back from VS Code, each file's place kept on reopening; session 29: the keyboard on returning to VS Code in a fresh session, hover boxes above the mouse's line as VS Code's; session 30: much more notation drawn (his item 6, chosen with `npm run survey` over Mathlib), session 31: Tab in the `\command` popup, Ctrl+K Ctrl+L, the line commands; session 32: math drawn after `obtain`, `by_cases`, `if` and so on, found with `npm run survey:places`; the ✓✓ marks in the wrong place (his item 5) are parked; next autocompletion, then quick fixes; see "Before E4" below), then E4.** Items marked **(suggested)** are Claude's choices, open to change.

## 1. Goal
A VS Code extension that adds **another way to open a `.lean` file**: our editor, with the math drawn
and typed as MN, as in the playground. Lean's errors are shown in place, and the standard infoview,
hosted by us, follows our cursor. The normal text editor stays available, and VS Code, the Lean
extension and Claude in VS Code keep working as usual.

## 2. Non-goals (for now)
- Publishing on the Marketplace. A `.vsix` file installed locally is enough until it's ready.
- Replacing the Lean extension. We depend on it, and use its connection to Lean.
- Claude seeing the selection in our editor (low priority, see the notes).
- Goals drawn in MN (a possible extra later).

## 3. Architecture
```
VS Code
├─ Lean extension (leanprover.lean4) ── Lean server (checks the file)
│     ▲ its client: requests, diagnostics, RPC
├─ Our extension (extension host, Node)
│     ├─ custom editor provider for *.lean ── the document (VS Code's TextDocument)
│     └─ infoview panel provider
├─ Our editor (webview): the playground page, CodeMirror + MathLive
└─ Infoview (webview): @leanprover/infoview
```
- **The page gets one small interface to its host (suggested name `EditorHost`):** load the text,
  send edits, receive changes from elsewhere, receive errors, report the cursor. Two versions:
  - **VS Code:** messages to and from our extension, which works on the `TextDocument`.
  - **Playground:** our existing server, as now. The playground stays, as the test harness for the page
    and for quick experiments.
- **The document belongs to VS Code.** Saving, dirty state, auto-save, "file changed on disk" and
  conflicts are VS Code's, so `FileSync` and the server's versioning are only used by the playground.
- **Edits are sent as changes, not whole texts**, so undo, Lean's checking and Claude's diff view see
  small edits.
- **Tidy saving** (one final newline, no trailing spaces): VS Code's own settings
  `files.insertFinalNewline` and `files.trimTrailingWhitespace` do this, and the Lean extension turns
  them on for Lean files. So `tidy.ts` may not be needed in the extension (to check).
- **Lean access** goes through the Lean extension's exports, as in the spike:
  `allFeatures()` → `clientProvider` → client `sendRequest` / `sendNotification`, plus its diagnostics.
  This isn't a documented API, so it's kept in one module, and checked when the Lean extension updates.
- **Building (done this way in E0):** the extension's code bundled with esbuild (VS Code needs one CommonJS file),
  and the webview pages with Vite, as now. Everything stays in this repo, with the extension in
  `vscode/`, importing from `src/`.

## 4. Tests
- **Unit tests**: unchanged.
- **Browser tests** (`test/browser.test.ts`): unchanged, against the playground. They cover the page,
  which is the same page in both hosts.
- **New: tests in a real VS Code** (`@vscode/test-electron`), for the connections: the custom editor
  opens, edits reach the document, outside edits reach the page, errors arrive. Kept few. Anything that
  needs Lean (Mathlib takes a while to load) in a separate, slower command (suggested `npm run test:vscode`).
- The user tries each step on real proofs, as before.

## 5. Steps
Each one ends with something the user can try.

- **E0 — Setup and the host interface.** *Built (session 12).*
  - The `vscode/` folder, build scripts, and a way to run it (`code --extensionDevelopmentPath`, now `_run-vs.cmd`;
    the F5 setup was removed in session 21, as it wasn't used).
  - Split the page's link to the server out behind `EditorHost`. The playground works exactly as
    before, and all tests pass.
  - A first test in a real VS Code.
  - *To try:* nothing new in the playground. The extension opens a `.lean` file and shows the text
    (read-only).
- **E1 — Our editor in VS Code.** *Built (session 13).* What was found while building it is at the end
  of this step.
  - The playground page in the custom editor, with MN, typing, comments, everything as now.
  - Edits go to the document, and changes from elsewhere (Claude, the text editor, git) come in.
    Edits are sent as small changes, not whole texts (`host.edited` will need to pass them). Dirty
    state, Ctrl+S and auto-save are VS Code's. The extension has to tell its own edits apart from
    changes made elsewhere, so they don't come back to the page. Math being typed in an open field
    reaches the document as in the playground, so Lean sees it at once.
  - Undo: one history, so Ctrl+Z works the same whether the change was ours or not (to work out:
    VS Code and CodeMirror each have their own). Likely: ours handles the keys, and VS Code's
    Undo/Redo commands are passed to it. Changes made elsewhere stay undo steps, as in the playground.
  - Keys: check ours against VS Code's. Ctrl+M is VS Code's "Toggle Tab Key Moves Focus", Ctrl+L is
    "Expand Line Selection", and both should be ours inside our editor. Also check Ctrl+/ and Tab.
  - Colours and the editor font from the VS Code theme where possible, or ours for now. The temporary
    controls for the math stay until E4. *(Removed in session 18, at the user's request, before E4.)*
  - Commands: "Reopen with LeanMN" / "Reopen as text". Our editor is offered for `.lean` files
    but isn't the default **(suggested)**, so the user chooses when to use it.
  - Tidy saving: check that the Lean extension's settings (final newline, no trailing spaces) make
    `tidy.ts` unnecessary here.
  - Tests in VS Code: typing reaches the document, undo, and a change from elsewhere while math is
    being typed.
  - *To try:* open a practice file (a copy at first, as this is the first step that changes files)
    with our editor and write proofs, with the normal infoview no use yet. Lean's errors show in
    VS Code's Problems panel and the red tab title.
  - *As built:*
    - Edits: `vscode/webview/documentSync.ts`. One edit on its way at a time, as a replacement in the
      document at a given version. The extension refuses an edit if the document has changed since, and
      the page makes it again on the new version (theirs wins where the two overlap). The extension
      doesn't send the page's own edits back.
    - Tidy saving: the Lean extension turns on `files.insertFinalNewline`, `files.trimFinalNewlines` and
      `files.trimTrailingWhitespace`, and the user has auto-save on (`afterDelay`). So the document is
      sent the text tidied, as the playground saves it: a space at the end of a line only reaches the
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
    - Colours and fonts: still ours. Taking them from the VS Code theme is left for E4, with the other
      settings.
    - Tests in VS Code press real keys in the page, through Chromium's debugging port with Playwright,
      so they go through VS Code's handling of keys.
- **E2 — Lean's errors in place.** *Built in session 15, with the user's OK. Real Lean errors still to
  be tried by the user.*
  - Errors, warnings and infos underlined in the text and on the math, with the message on hover. The
    extension listens for the file's diagnostics and passes them to the page, which keeps them in place
    while typing, until Lean has checked again.
  - Lean's progress (the orange bar in VS Code's gutter) shown in our gutter. It needs the Lean
    extension's progress events, through its internals (as in the spike): check how they're exposed first.
  - The long-line warning comes from Lean's linter instead of our own check (`longLines.ts`). That linter
    is on if the project turns it on, as the user's Scratchpad does (`weak.linter.mathlibStandardSet`
    in its lakefile). **Suggested (session 14):** in the extension, only Lean's, as in VS Code, so it
    arrives with the other diagnostics. `longLines.ts` stays for the playground.
  - Tests in VS Code with made-up diagnostics, as the test copy has no Lean extension. Real Lean errors
    are for the user to check by hand.
  - *To try:* make mistakes, and see Lean's errors where they are.
  - **As built (session 15):**
    - Errors come from VS Code's own diagnostics (`vscode.languages.getDiagnostics` and
      `onDidChangeDiagnostics`), a documented API. The extension sends them as offsets in the document's
      text, with the document's version at the time. The page holds them until it knows that version (it
      can arrive just before the `applied` for its own edit), then maps them onto its own text, which can
      differ (edits on their way, tidying, an open math field) with `changesFrom` in
      `src/editor/feedbackRanges.ts`. Feedback for an older version is dropped, as newer follows.
    - In the page (`src/editor/leanFeedback.ts`): wavy underlines in VS Code's colours, as outer
      decorations like the long lines', so a message about part of some math underlines all of it. One
      with no length gets the word or character next to it. Hovering shows the messages below the text,
      and the math's Lean source above. They move with the text while it's edited (not growing with typing
      at their ends, as in VS Code), until Lean sends new ones. While a math field is open, its line's
      underlines are held as they were: changing them redraws the line, which moves the field and closes
      it (found by the user). The line catches up when the field closes.
    - Progress: `clientProvider.progressChanged` from the Lean extension's internals
      (`vscode/src/lean.ts`), giving the file and the line ranges still being checked (kind 2 = stopped).
      Shown as a 4 px orange bar in a gutter left of the line numbers, red where Lean stopped. The
      extension keeps the latest report per file, so a newly opened page gets it.
    - The page's host says whether it passes on Lean's feedback (`EditorHost.hasLean`). If so, our own
      long-line underline and the long-line note in the field's preview are left out.
    - Tests in VS Code: made-up diagnostics in a collection of the test's own, and made-up progress
      through the test API (`reportProgress`), as the tests have no Lean extension.
- **E3 — The infoview.** *Built in session 16, with the user's OK (see "As built" at the end of E3).*
  - `@leanprover/infoview` in its own panel, separate from our editor, like the standard one: a tab in
    another editor group, which can be moved, put in its own window, closed and reopened (user's
    request). A side bar or bottom panel view could be an option later.
  - A "Toggle infoview" command. Its key binding takes over the Lean extension's toggle key only while
    our editor is active, so the same key works in both editors, and the user can rebind it.
  - Its host interface (`EditorApi`) implemented through our extension and the Lean extension's
    client: requests, notifications, RPC sessions (for interactive goals and widgets).
  - It follows our cursor. Its actions, such as "Try this", edit our document.
  - Version: the infoview package has to suit the Lean extension and Lean versions in use. lean4web is
    the example to follow.
  - **Starting Lean for our file (agreed in session 15).** The Lean extension only starts its Lean
    features (client provider, infoview, everything) once a Lean file is visible in a *text* editor, and
    only starts a client for files in text editors at that point, or opened later. So when VS Code
    starts with only a LeanMN tab, Lean never runs for it (found by the user; until E3 his workaround
    is Reopen as Text and back). No internal API helps, as none of it exists until then. In E3:
    - Automatic: when our editor opens and Lean isn't running for its file, briefly show the file in a
      text editor (not taking the focus) in the group where the infoview is about to open, and close it
      once Lean has started for the file. The infoview then takes its place, so the flicker is hidden.
    - The infoview sees when Lean isn't running for the file (no client whose folder holds it), says so,
      and has a **Start Lean** button doing the same by hand, in case the automatic way fails.
    - Running Lean's server ourselves was ruled out: a big job, and it would clash with the extension.
  - *To try:* work on proofs with goals following the cursor, hovering over terms in the goals.
    **Ask the user to confirm that Lean starts by itself** when VS Code opens with only a LeanMN tab.
    *Tried by the user (session 16):* Lean starts by itself, goals follow the cursor, and hovering over
    terms in the infoview works. "Try this" is still to confirm (Lean timed out in his proofs).
  - **As built (session 16):**
    - **Which infoview:** the Lean extension's own copy, loaded from its install folder
      (`dist/lean4-infoview/`), not one from npm. So its version always suits the Lean extension (v0.0.246
      has a newer build than npm's latest, 0.15.0, using React 19), and widgets such as ProofWidgets get the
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
      our cursor if it's our file and opens a text editor otherwise. Not done: **Restart File** from the
      infoview (it says to use Reopen as Text, as the Lean extension's way needs its own record of a text
      editor), and the infoview's **right-click menu** (VS Code's menus for webviews are tied to the Lean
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
      Infoview**, Ctrl+Shift+Enter. The Lean extension binds the same key whenever its features are on,
      and its binding won (found by the user), so our pages catch the key themselves, before VS Code sees
      it (`vscode/src/keys.ts`): in our editor it toggles our infoview, and in the infoview it closes it.
      Our `package.json` binding stays, for elsewhere and the Command Palette. Making the key a setting
      belongs to E4.
    - **Starting Lean** (`LeanStarter` in `extension.ts`): if the Lean extension hasn't started its Lean
      features, opening our editor opens the infoview, then shows the file in a text editor in the
      infoview's group, without the focus, so it's behind the infoview's tab, and closes it once there's a
      client for the file (up to 30 s). Start Lean does the same by hand. Once the Lean extension has
      started, it starts Lean for each Lean file opened, so nothing else is needed.
    - **Tests:** `npm run test:vscode` (no Lean) has 20: the infoview opening and saying it needs the
      Lean extension, the cursor passed on (in text and in a math field), the cursor moved by the
      infoview, and toggling (also by the key). **`npm run test:lean`** (new, slower, about 40 s) uses real Lean: a copy of
      the user's Lean extension and a small project of its own (no Mathlib) in a temporary folder, with a
      toolchain elan already has. 6 tests: Lean starts by itself with only our editor open, the brief
      text editor goes, goals follow the cursor, errors show, toggling, and the key toggling ours.
- **After E3: Lean's hover info** (session 16, the user's request, agreed). Resting the mouse on text
  shows what VS Code's text editor would: the page asks its host (`EditorHost.hover`, after CodeMirror's
  300 ms), the extension asks VS Code's hover providers (`vscode.executeHoverProvider`, so Lean's through
  the Lean extension, a documented API), and the page draws the Markdown (`src/editor/hoverHtml.ts`,
  markdown-it, raw HTML shown as text, Lean code in our colours), below any message at the same place,
  in the same tooltip. Drawn math keeps its Lean-source tooltip instead. It works while a math field
  is open elsewhere (positions are moved past the field's math). Not done: Lean's info for one symbol
  inside drawn math. Tests: unit tests for the HTML, a made-up hover in `test:vscode` (also with a
  field open), and `subst` with real Lean in `test:lean`.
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
- **Before E4: editor features from VS Code** (session 20, the user's request and question; order agreed).
  VS Code's text editor offers many features LeanMN lacks. **What can be inherited:** Lean's data, through
  VS Code's `vscode.execute*Provider` commands, as hovers already are (so other extensions' providers for
  Lean files come too). **What can't:** VS Code's editor UI (popups, lightbulb, peek, Find, Outline), as its
  commands act on the active *text* editor and ours is a webview. So each feature is: the page asks the
  extension, the extension asks VS Code's providers, and the page draws it, usually with a CodeMirror
  package. Rejected: running VS Code's command in a hidden text editor with its cursor matched to ours
  (popups in the wrong place), and Monaco in place of CodeMirror (a rewrite, and still no language features
  in a webview). Summarise each feature to the user before building it.
  1. **Go to Definition: F12 and Ctrl+click.** *Built (sessions 22 and 23).* The page (`src/editor/goToDefinition.ts`)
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
       as Lean's start-up (and Reopen as Text) make one. The `leanMN.goBack` command and its key binding, used
       when definitions opened in a text editor, are gone.
     - A key binding's `linux` key was used on Windows in the test VS Code: give `win` too.
     - Lean checks a file open only in our editor: its hover info works in `Init/Prelude.lean`.
  1b. **The cursor's position in the status bar, and Go to Line (Ctrl+G).** *Built (session 24, the user's
     request).* `Ln 5, Col 12 (7 selected)` in Lean's columns only (agreed: a column in drawn math has no clear
     meaning); in an open math field, the columns of its Lean (`Col 9–21`), from the `math` the page adds to its
     selection. A status bar item of ours (`CursorStatus` in `extension.ts`), shown while one of our tabs is
     active (VS Code hides its own then). Go to Line (`leanMN.goToLine`, `goToLineTarget` in `positions.ts`) is an
     input box like VS Code's, also run by clicking the status bar; it goes on Enter only (VS Code's moves while
     typing and moves back on Esc: possible later, needs a select that doesn't take the focus). Found: a key
     binding with `activeCustomEditorId == leanMN.editor` gets keys the page doesn't handle, so Ctrl+G needed
     nothing in the page.
  2. **Find and Replace: Ctrl+F, Ctrl+H.** *Built (session 26).* `src/editor/find.ts`: `@codemirror/search` for
     the query, its highlighting of matches in the text and its Replace All, with our own box (`createPanel`, put at
     the top right by CSS on `.cm-panels-top`, in VS Code's theme colours) and our own Find Next / Previous / Replace,
     as a match in drawn math selects the whole math (agreed: not opening it as a field), and stepping goes past all
     of its matches at once (`findMatches.ts`, unit-tested). Searches that aren't regular expressions are literal, as
     in VS Code. Ctrl+F and Ctrl+H are VS Code bindings (`leanMN.find`, `leanMN.replace`; Cmd+Alt+F on a Mac); the
     page's own keymap (`searchKeymap` isn't used, so Ctrl+G stays Go to Line) has them for the test page, plus F3,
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
  3. **Autocompletion** of lemma and tactic names: Ctrl+Space and as you type, in the text (maybe in math
     fields later). `@codemirror/autocomplete`, fed by `vscode.executeCompletionItemProvider`. Probably the
     biggest gap for someone learning Mathlib's names. Medium.
     **Summarised to him at the end of session 31 (his OK awaited):** in the text only (math fields keep MathLive's
     popup; Lean names in math later). Lean's suggestions through the extension (`executeCompletionItemProvider` at
     the cursor, as VS Code's editor gets them); Lean asked again only after `.` or at a new word, the list narrowed
     in the page meanwhile; accepting applies the item's edit. Looks like VS Code's: kind icon, name with the typed
     part bold, type beside it, documentation panel for the highlighted item (resolved as you move). Keys: ↑/↓,
     Enter or Tab to accept, Escape; Ctrl+Space as a remappable LeanMN command. **His choice:** (a) the list as you
     type, after a short pause (recommended), or (b) only on Ctrl+Space and after `.`. Built in steps (list and keys,
     then the documentation panel). Tests: browser test with stand-in suggestions; VS Code test with a stand-in
     provider for `.lean` (no Lean extension there); `test:lean` against real Lean.
  4. **Quick fixes: Ctrl+. and a lightbulb.** `vscode.executeCodeActionProvider`, then apply the action's
     edit (or run its command). Lean and Mathlib offer some, including "Try this" suggestions. Small to medium.
  5. Then, if the user wants them (each small once 1 is done; agreed in session 26: summarised together, and the ones he picks built as one batch, with multiple cursors): **highlighting other uses of the name under
     the cursor** (`vscode.executeDocumentHighlights`), **Find All References** (Shift+F12,
     `vscode.executeReferenceProvider`, results in a list), **Rename** (F2, `vscode.executeDocumentRenameProvider`,
     a `WorkspaceEdit`), **Peek Definition** (Alt+F12), **Lean's own commands** that act on the active text
     editor, such as Restart File (also not done in E3's infoview).
  6. Lower: Outline view, breadcrumbs, Go to Symbol in File (Ctrl+Shift+O). Multiple cursors (Ctrl+D,
     Alt+click) are a small CodeMirror add-on. **Line commands done in session 31** (`lineCommands.ts`): copy, move
     and delete lines, indent, outdent, line and block comments, insert line below, as LeanMN commands with VS Code's
     default keys. Still only CodeMirror's fixed keys: select line, bracket matching and others.
- **E4 — Settings, polish, packaging.**
  - How the math looks becomes VS Code settings (the temporary controls were removed in session 18,
    leaving the user's choices fixed in `style.css`), and so do colours (or the
    theme's), math in comments, and the live preview. *(The first settings, for the line numbers, were brought forward
    to session 27 at the user's request: `leanMN.lineNumbers.show`, `.size`, `.color`, `.cursorLineColor`, read in
    `vscode/src/lineNumbers.ts` and sent to the page as a `lineNumbers` message, applied while it's open. Settings
    for the rest should follow the same pattern.)*
  - Our keys become remappable VS Code key bindings. *(Ctrl+M and Ctrl+L done in session 25, so that VS Code's
    chords such as Ctrl+K Ctrl+M work. Left: Ctrl+Shift+Enter, still also caught by the page.)*
  - A `.vsix` for installing in the user's normal VS Code, not only the development window.
  - *To try:* use it day to day in place of the playground.

Playground work not yet done (M3 step 4 multi-line input, more notation, the typing checks in the
browser test, lining up comments) can fit between any of these steps, as it's in the shared page.

## 6. Risks and open questions
- **The Lean extension's internals** (`allFeatures`, `clientProvider`) may change in an update. Kept in
  one module (`vscode/src/lean.ts`: the client provider and its clients, for progress, tagged messages, what the clients keep of both (session 18), the gutter icons' folder and the infoview),
  with a message in the LeanMN output channel if they're missing. Checked against Lean extension v0.0.246.
  The infoview's files are also taken from its install folder (`dist/lean4-infoview/`). `npm run test:lean`
  checks all of this against the installed Lean extension, so run it after the Lean extension updates.
- ~~**The Lean extension only starts once a Lean file is in a text editor**~~ (session 15). Done in E3: a
  brief text editor behind the infoview, and a Start Lean button.
- ~~**Undo** with two histories (E1).~~ Done: the keys are the page's, and VS Code's Edit menu undoes
  the document directly (see E1, as built).
- ~~**Keys VS Code takes first**.~~ The page sees keys first, and VS Code gets them afterwards; keys the
  page deals with now go no further (E1).
- ~~**The infoview's host interface**~~ isn't documented much beyond its type definitions and the
  existing hosts. Done in E3, following the Lean extension's own host (its `InfoProvider` and `webview.js`).
- ~~**MathLive in a webview**: its fonts and styles need the webview's security policy set to allow them.~~
  Done in E0 (`pageHtml` in `vscode/src/extension.ts`), and `npm run test:vscode` fails if anything is blocked.
- **Claude in VS Code**: whether it's told when the open file changes (only the start of a
  conversation was tested).
