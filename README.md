# LeanMN

Write Lean 4 / Mathlib proofs in **mathematical notation** (MN): the math is drawn as it would be
on paper, and typed in the way Wolfram Alpha accepts it, while the file stays ordinary Lean.

It's a VS Code extension: another way to open a `.lean` file, with the math drawn in place and Lean checking
it as it's typed. Lean's errors are shown in place, its infoview follows the cursor, with the goals in MN too, and its hover info and its ✓✓ marks and icons
in the gutter work as in VS Code, as do Go to Definition, Find and Replace, Rename and quick fixes. The plan is in `_notes/extension-plan.md`.

- Click some math to edit it. The Lean it gives is shown underneath as you type.
- Type math as you'd write it, such as `3ab` or `x^2/2`, or as plain Lean. Letters next to each other are multiplied if they're
  declared variables, or the math's own, as in `∃ a : ℝ, at < 0`, and otherwise make one name. `f x` applies a function, and so does `foo(x)`, but `\pi x` is a product, unless `π` is declared as something else. `f x^2` is (f x)², as in Lean.
- `x^-1` is the inverse, `x⁻¹` in Lean. Lean's `x ^ (-1)` is drawn with its brackets, to tell them apart. Lean's own `\-1` after `f x` or `\u x` is of the `x` alone, so it stays as Lean. A function, `fun x ↦ x ^ 2` in Lean, is drawn as x ↦ x²:
  type `x \mapsto x^2`. Typed as `fun`, it stays as Lean until the cursor leaves it.
- Sums and products are typed as `\sum_n` and `\prod_n`, with the range in brackets if it has a type or a set: `\sum_(n:\N)`. Lean's infinite ones, `∑'` and `∏'`, are
  `\sum'_n` and `\prod'_n`, and are drawn with a small pale prime. Backspace just after the sign deletes the prime.
- `0x1F`, `0b101` and `0o17` are numbers, as in Lean, even if `x` is a variable. For 0 times `xa`, type `0*xa`. In an exponent they need brackets, as in `2^(0x1F)`.
- Scalar multiples (`\smul`) and coercions (`\u n` or `\coe n`, and `\u=f`) are drawn with a small pale dot or arrow: they matter to Lean, but aren't usually written. `ab \smul v` is
  `(a * b) • v`, as it looks.
- Angles are typed as `\angle ABC` or `\angle A B C`, and floors and ceilings with `\lfloor`, `\rfloor`, `\lceil` and `\rceil`, with `_+` after for `⌊x⌋₊`. The image of a set, `f '' s`, is drawn as f[s],
  and its preimage, `f ⁻¹' s`, as f⁻¹[s]. `f[s]` can be typed if `f` is declared as a function, or either as in Lean.
- Integrals are typed as in a textbook, `\int_0^1 x^2 dx`, or as in Lean, `\int x in 0..1, x^2`. A set goes below the sign, as in `\int_s f x dx`, a measure is typed `d\mu(x)`, and `∫⁻` is `\int^-`.
  Until its `dx`, an integral has no Lean version, so isn't saved. Where a type goes, as in `{n : \int}`, and in the text, `\int` is Lean's ℤ, unless `_` or `^` follows. `\integral` is always ∫.
- Space leaves an exponent, fraction or root (`\sqrt`), and any that it's in, as in Lean: `a/b^n +1` has only `b^n` below. Tab or → leaves just one. `<=`, `->`, `\le`, `\and` and so on give symbols. `|x|` and `n!` are typed as they are.
- Typing a name in the text lists Lean's suggestions, from its second letter or after a dot, with their types. ↑ and ↓
  choose one, Enter or Tab puts it in, and Esc closes the list. Ctrl+Space lists them at any time, such as the tactics on
  a blank line or after a case's `·` and a space. A box says they're loading while Lean looks them up.
- With the list open, Ctrl+Space shows a panel beside it with the chosen one's whole type and its documentation, or hides it,
  and that's remembered.
- Typing `\` and a letter in a math field lists the symbols that start that way: Lean's abbreviations, as in the text, then other names from LaTeX. The first is what a space gives. ↑ and ↓ choose
  one, and Enter, Tab or a click takes it. Only symbols that can be math are listed, apart from the first: `\l` is Lean's ←, which turns the math into plain Lean.
  A few names mean what they do in math, not in Lean: `\times`, `\cdot`, `\ast`, `\div`, `\frac`, `\equiv` (≡), `\Rightarrow` (→), `\Leftrightarrow` (↔) and `\int` (∫).
- Typing where math belongs, such as a calc step or after `(h : ` or `by_cases h : `, opens a math field. After a calc step, `|` doesn't, as it may start the next case. `:`, `)` or `]` ends it and carries on in the text, and so do words such as `by` and `at`. In brackets, or after `∃ x`, a `:` is for a type, as in `(n : ℝ)`.
- After `use`, each thing it's given is math of its own, as in `use x + 1, 2 * x`, and a comma ends it. Names, numbers, `f x`, `fun` and proofs stay as Lean. A capital, or an `h`, is typed as text, unless it's a variable.
  The value after `set x := ` or `let x := ` is the same.
- In `⟨…⟩`, each thing is drawn by the same rule, as in `exact ⟨(a + b) / 2, h1, h2⟩`. As most are proofs, only a digit, a `-` or a number variable opens a math field. Other math is drawn once it's typed.
  Before a minus sign, press Tab after `\<`, as `\<-` is Lean's ←.
- Ctrl+M opens a math field anywhere else, or turns the selected text into math. In comments, math is stored in backticks, as in
  `` `a ^ 2 = 0` ``, and drawn, even with a side missing, as in `` `≤ 1` ``. In other code it goes back to plain Lean afterwards.
- Ctrl+L switches some math to plain Lean, until the cursor leaves it. Lean that can't be drawn, such as `if x = 1 then …`, does that by itself, and stays as you typed it.
  Math that isn't Lean yet, such as `3ab`, is converted. If a key did it by mistake, as in `a^"`, deleting it or Ctrl+Z brings the math field back as it was.
  A misspelt name, such as `\nd`, stays in the field, which says that it isn't saved, and one Backspace deletes it.
  If you carry on in Lean and it ends up drawn, it's saved as math is: `a^2<=b` as `a ^ 2 ≤ b`. After Ctrl+L, it stays as typed, unless you delete it all and start again.
- Ctrl+M and Ctrl+L are VS Code key bindings (**LeanMN: Edit as Math** and **Edit as Lean**), so they can be changed in
  Keyboard Shortcuts, and VS Code's chords that end in them, such as Ctrl+K Ctrl+M to maximize the editor group, still work.
- Lean's abbreviations work in the text, such as `\R` for ℝ, and are listed as they're typed, shortest first. ↑ and ↓ choose one,
  Enter, Tab or a click takes it, and Esc closes the list. Space finishes the abbreviation as typed.
  They work in a math field too, as do their short forms, such as `\fo` for ∀.
- `\` starts math where a statement goes, such as after `have h : `, or in `(h : ` if the name starts with `h`, `H` or `ih`. In `{a : `, `(n : ` and the like it's text, as a type
  such as `\R` is more likely, but `\ex`, `\all` and `\not` start math after any name in round brackets, once finished.
- Math can go over several lines. Shift+Enter starts a new line, lined up with the math above, or splits the line at the cursor, though not inside a fraction, an exponent or a root. Enter does too
  after something unfinished, such as `∧`, `+` or the comma of `∃ x : ℕ,`, if nothing of the math is below it yet. Backspace at the start of a line of math joins it to the one above, and Delete at the end joins the next.
- Otherwise, Enter, clicking away or arrowing out keeps the change. Esc cancels it. Backspace in an empty field deletes it. End goes to the end of the math, and again to the end of the
  line. Home does the same at the start. Ctrl+Z undoes, and Ctrl+Y redoes.
- `:`, a closing bracket, or a word such as `by` or `from` where Lean has one after the math, also finishes it: `rw [show a = b by ring]` can
  be typed straight through.
- A dotted red underline marks math that has no Lean version, such as an empty fraction, so isn't in the file. Rest the mouse on it to
  see why. Other mistakes are left for Lean to report.
- Rest the mouse on any math to see its Lean source and, beyond it, Lean's info about the symbol under the mouse, with the part of the Lean it's about highlighted.
  A fraction's line is its `/`. An exponent is only itself, as `x²` has no `^` to point at.
- Variables in the text around the math, and numbers given as arguments or by themselves (to `use`, in `⟨…⟩`, or after `set x :=`), look as they do in math, such as the `x` and `1` of
  `exact eq_or_ne x 1`. They're still typed and edited as text. Hypotheses stay as code, going by names such as `h1` where the type doesn't show it.
  ℕ, ℤ, ℚ, ℝ and ℂ are the other way round: in math, they look as they do in the text.
- F12, or Ctrl+click, on a name goes to its definition: in the same file, or in another LeanMN tab for one elsewhere (Mathlib,
  Lean itself), read-only for a library's file. The name is selected, in the middle of the window. Holding Ctrl underlines the name under the mouse. Alt+← and Alt+→ go back and
  forward, as in VS Code, including between those tabs. These keys are VS Code key bindings (**LeanMN: Go to Definition**, **Go Back** and **Go Forward**).
- F2 renames the name at the cursor, in the text or in a math field, everywhere Lean finds it used: a variable, a hypothesis, or
  a theorem or definition of yours. Other files of the project are changed too, and left unsaved. If the file changes while
  Lean is answering, nothing is renamed, and Esc cancels until then. Names in comments aren't
  renamed, library names can't be, and Lean doesn't warn if the new name is already in use. F2 is a VS Code key binding (`leanMN.rename`).
- Ctrl+. lists Lean's quick fixes at the cursor, such as "Try this" after `simp?`. A lightbulb beside the line shows that there are some,
  and clicking it lists them too. ↑ and ↓ choose one, Enter or a click makes it, and Esc closes the list. From a math field, the math is finished first.
  Clicking `[apply]` in the message shown when the mouse rests on `simp?` makes that suggestion's edit too.
- With the cursor on a name, in the text or in a math field, its uses in the file are highlighted: Lean's, so not another variable of the same name.
- Ctrl+Shift+X (**LeanMN: Restart File**) has Lean check the file again from the start, building the files it imports if they've changed.
  The infoview's own restart does the same. Both keys are VS Code key bindings (`leanMN.quickFix` and `leanMN.restartFile`).
- The status bar shows the cursor's line and column in the Lean file, as for a text editor (in a math field, the columns its Lean
  covers). Ctrl+G, or clicking it, goes to a line, or a line and column such as `5:12`.
- Ctrl+F finds, and Ctrl+H replaces, in a box at the top right as in VS Code. It looks in the Lean, including the Lean of drawn
  math: a match there selects and highlights the whole of the math, and stepping goes past it at once. Enter and Shift+Enter (or
  F3 and Shift+F3) go to the next and previous match; Alt+C, Alt+W and Alt+R match case, whole words, or a regular expression
  (with `$1` in the replacement); Ctrl+Alt+Enter replaces all; Tab goes from Find to Replace; Esc closes it. Ctrl+F, Ctrl+H, F3 and Shift+F3 are VS Code key bindings
  (**LeanMN: Find**, **Replace**, **Find Next** and **Find Previous**).
- The search can be MN: spacing around operators doesn't matter, and math is also looked for as the Lean it stands for, so
  `n^2` finds `n ^ 2`, `2n` finds `2 * n` (if `n` is a variable), and `<=` finds `≤`. A replacement such as `n^3` is put in
  as `n ^ 3`. A note under the box shows the Lean. Regular expressions are searched for as typed.
- Commands on lines work as in VS Code, with its keys: copy (Shift+Alt+↑/↓), move (Alt+↑/↓), delete (Ctrl+Shift+K), indent and
  outdent (Ctrl+] and Ctrl+[), line and block comments (Ctrl+/ and Shift+Alt+A), and insert a line below (Ctrl+Enter). To change a
  key, change the LeanMN command's, such as **LeanMN: Copy Line Down**, as VS Code's own only works in text editors.
- Faint vertical lines show the indentation, as in VS Code.
- Line numbers are a little smaller than the text, with the cursor line's a little darker. Ctrl+K Ctrl+N (**LeanMN: Toggle
  Line Numbers**) turns them off and back on. The settings under **LeanMN** set which are shown (`on`, `off`, `relative` to the
  cursor's line, or every 10th line, `interval`, as VS Code's `editor.lineNumbers`), their size as a fraction of the text's, and
  their colours, as CSS colours or VS Code theme colours such as `editorLineNumber.foreground`.
- How it looks can be changed in VS Code's settings, under **LeanMN**, and open editors follow at once: the math's size and thickness
  (`leanMN.math.*`, for the infoview too), whether math in comments is drawn and whether the Lean is shown as you type, the colours
  (`leanMN.colors.*`), the shading of a name's uses (`leanMN.nameUses.shading`), and dimming how each step is proved, such as
  `:= by ring` (`leanMN.dimTactics`, off unless set).
- You can scroll past the end of the file, to type at a comfortable height.
- Each file opens where you left it in LeanMN, with the same cursor and the same line at the top of the window.

## Running it
Needs Node 24 or later, VS Code, and Microsoft Edge for the tests.

```
npm install
npm run build:vscode                  # builds it into vscode/dist
code --extensionDevelopmentPath="$PWD\vscode" "D:\code\Lean\Scratchpad"   # in PowerShell, from this folder
npm run package:vscode                # builds it, and packs it as vscode/dist/lean-mn.vsix
npm run test:vscode                   # builds it, and runs its tests in a real VS Code
npm run test:lean                     # the same with real Lean (slower; needs elan and the Lean extension)
npm test                              # the unit tests, and the page's own tests in Edge
npm run test:syntax                   # Lean's own parser checks the conversions (15 s; needs Scratchpad's Mathlib)
npm run survey:lean                   # the same for all the math drawn in Mathlib (2 minutes)
npm run typecheck
npm run check                         # npm test and the typecheck together, in about half the time
```

`_run-vs.cmd` builds it and runs the `code` line. A second window opens, titled "[Extension Development Host]". In it, open a `.lean` file and click the **Reopen with LeanMN** button
at the top right of its tab (or right-click the file and choose **Open With… → LeanMN**). **Reopen as Text** goes back. Ctrl+K Ctrl+L does both.

`_install-vs.cmd` packs it and installs it in your normal VS Code. Run it again to update, then reload VS Code's windows. The window from `_run-vs.cmd`
uses the latest build instead of the installed copy, and **LeanMN: About LeanMN** says which one a window has, and when it was built. They share your
settings and keys. If the folder is already open in another window, `_run-vs.cmd` opens an empty one, so close the other first. `.lean` files still open as text: to open them
with LeanMN, add `"workbench.editorAssociations": { "*.lean": "leanMN.editor" }` to your settings.

Edits go into VS Code's document, so saving, auto-save and the tab's unsaved dot are VS Code's own, and Lean checks the
text as it's typed. Changes made elsewhere (the text editor, Claude, git) come into the page. If VS Code can't edit the file, an error message says so. Problems in the page are logged in the Output
panel, under "LeanMN", and so is anything LeanMN uses that an update of the Lean extension has removed (a message says so too). Lines with "Slow:" are moments when the editor or the infoview took
50 ms or more to respond: they say when, and what was slow, but not what was typed.

Resting the mouse on a tactic, lemma or name shows Lean's info about it, as in VS Code: its signature and documentation.
On drawn math, it shows the math's Lean source, with Lean's info about the symbol under the mouse. That box is below the math, or above if there's little room, with the Lean source always on the side next to the math. It comes sooner than the boxes about text. Lean's errors, warnings and infos are wavy underlines, as in VS Code: rest the mouse on one to read it. A message about part of
some math underlines all of it. While a math field is open, its line's underlines wait until it's closed. An orange bar left of
the line numbers marks the lines Lean is still checking (red where it stopped). Beside it are Lean's icons, as in VS Code:
✓✓ where a proof is finished, error and warning icons (with a line through the lines an error spans), and 🛠 at the end of
the line where unsolved goals are. They follow the Lean extension's settings (`lean4.goalsAccomplishedDecorationKind`,
`lean4.showDiagnosticGutterDecorations`, `lean4.showUnsolvedGoalsDecoration`), and the icons are the Lean extension's own.

The **LeanMN Infoview** opens beside the editor, the first time a LeanMN tab is active (unless the Lean extension's
`lean4.infoview.autoOpen` setting is off). It's Lean's own infoview, the Lean extension's copy, following the cursor in
LeanMN: goals and messages. In an open math field, its cursor is at the end of the math. **LeanMN:
Toggle Infoview** (Ctrl+Shift+Enter, as in the Lean extension) closes and reopens it. If you give it another key, Ctrl+Shift+Enter
in LeanMN is the Lean extension's again, for the standard infoview. Its settings are the Lean
extension's (`lean4.infoview.*`), shared with the standard infoview, which stays for text editors.

The **MN / Lean** switch at the top of the infoview draws its goals and hypotheses, and the values of `set` and `let` variables, in mathematical notation, or shows them
as Lean has them. The choice is kept in the `leanMN.infoview.mathNotation` setting (MN by default), and **LeanMN: Toggle
Infoview Between MN and Lean** changes it too. In MN, resting the mouse on some math shows its Lean, and if a tactic changed
part of it, all of it is highlighted. Lean's own hovers and clicks need Lean. Messages, and anything LeanMN doesn't draw, such as
`Even n`, stay as Lean's text.

The Lean extension only starts Lean once a Lean file is shown in a text editor. So if VS Code opens with only LeanMN tabs,
LeanMN shows the file briefly in a text editor, behind the infoview, until Lean has started. If that fails, the
infoview says Lean isn't running, with a **Start Lean** button.

Undo is the page's: use Ctrl+Z and Ctrl+Y. Undo in VS Code's Edit menu undoes the document directly, one edit at a time,
and the page follows.

`npm run test:vscode` downloads its own copy of VS Code into `.vscode-test/` the first time. It runs with no other
extensions, so not Lean: Lean's errors and progress are made up by the tests. `npm run test:lean` uses real Lean: a copy of the
Lean extension from your VS Code, and a small project of its own in a temporary folder, with a toolchain elan already has. The tests press keys in the page through Chromium's debugging port, with Playwright, so keys
go through VS Code's own handling as they would for a person.

- `src/core/`: the conversion core (lexer, parser, Lean printer, LaTeX output, LaTeX to Lean, range scanner)
- `src/editor/`: the editor. `page.ts` is the editor itself, and `host.ts` its link to whatever hosts it: VS Code, or the
  browser tests' page (`test/page/`), which keeps the document in memory
- `src/ui/`: the stylesheets, drawing math, the settings for how it looks, and noticing when a page is slow
- `vscode/`: the VS Code extension (`src/`), its page (`webview/`), the infoview's page (`infoview/`), its tests (`test/`), and building and packing it
- `scripts/`: the combined check (`npm run check`), the checks against Lean's parser (`npm run test:syntax`, on random math, and `npm run survey:lean`, on real files), and surveys, of the math in Lean files and of typing it (`npm run survey:typing`)
- `_notes/`: the notes (current state and decisions), a code map, technical notes, and the plan

## Acknowledgements
The tests include some Lean by other people, copied unchanged into `test/samples/`, where each file says exactly what it's from. Our thanks to the authors of:

- [Mathematics in Lean](https://github.com/leanprover-community/mathematics_in_lean), by Jeremy Avigad and Patrick Massot
- [Glimpse of Lean](https://github.com/PatrickMassot/GlimpseOfLean), by Patrick Massot
- [How To Prove It with Lean](https://github.com/djvelleman/HTPILeanPackage), by Daniel J. Velleman
- [Formalising Mathematics](https://github.com/ImperialCollegeLondon/formalising-mathematics-2024), by Kevin Buzzard and others
- [A Lean companion to *Analysis I*](https://github.com/teorth/analysis), by Terence Tao and contributors
- [Compfiles](https://github.com/dwrensha/compfiles), by David Renshaw and contributors

All of these are under the [Apache License 2.0](http://www.apache.org/licenses/LICENSE-2.0).
