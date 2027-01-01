import Mathlib

/-! Used by `askLean.ts`. Has Lean's own parser judge how we read real files, and what we'd save to them.

`LEANMN_JOBS` names a file with a list of `{path, isImported, notationFrom, checks: [{start, end, text, isLine}]}`, with positions in bytes, once the file's
line endings are `\n`. Each check is whether `text` means the same as what's at `start` to `end`, brackets and spellings such as `<=` aside:
- `same` or `different`
- `apart`: to Lean, what's there isn't an expression by itself, so the brackets or words around it group it some other way
- `refused`: Lean can't read `text` there, though it can read the original
- `unread`: Lean can't read the original command, so there's nothing to compare. Only Mathlib is imported. Of a project's own files, only the notation
  that's in `notationFrom` is known, and not any that needs more than that to be defined.

With `isLine`, `text` replaces part of the file, and the whole command is compared. Otherwise it's an expression.

Nothing is proved, and no declarations are added. Of each file, only the commands that change how the rest is read are run: `open`, `namespace`,
`section`, and notation. -/

namespace LeanMNJudge
open Lean Parser Elab Command

structure Check where
  start : Nat
  «end» : Nat
  text : String
  isLine : Bool
  deriving FromJson

structure Job where
  path : String
  /-- Whether the file is part of what's imported, so that only its `local` notation is missing. -/
  isImported : Bool
  /-- The commands for notation in each of the project's files that this one imports, in order. -/
  notationFrom : Array String
  checks : Array Check
  deriving FromJson

def spellings : List (String × String) :=
  [("<=", "≤"), (">=", "≥"), ("<->", "↔"), ("->", "→"), ("=>", "↦"), ("λ", "fun")]

/-- Without brackets, positions, and differences in spelling. -/
partial def plain : Syntax → Syntax
  | .node _ kind args =>
    if kind == ``Term.paren && args.size == 3 then plain args[1]!
    else
      let kind := match kind with
        | .str p s => .str p (if s == "term_<=_" then "term_≤_" else if s == "term_>=_" then "term_≥_" else if s == "term_<->_" then "term_↔_" else s)
        | k => k
      .node .none kind (args.map plain)
  | .atom _ val => .atom .none ((spellings.lookup val.trimAscii.toString).getD val.trimAscii.toString)
  | .ident _ _ val _ => .ident .none "".toRawSubstring val []
  | .missing => .missing

/-- Everything in `stx` that's at exactly these positions, the outermost first. -/
partial def nodesAt (start stop : String.Pos.Raw) (stx : Syntax) (found : Array Syntax := #[]) : Array Syntax := Id.run do
  let some a := stx.getPos? | return found
  let some b := stx.getTailPos? | return found
  if start < a || b < stop then return found
  let mut found := if a == start && b == stop then found.push stx else found
  for arg in stx.getArgs do found := nodesAt start stop arg found
  return found

/-- The smallest part of `stx` with all of these positions in it. -/
partial def nodeAround (start stop : String.Pos.Raw) (stx : Syntax) : Syntax :=
  let inside := stx.getArgs.find? fun arg => match arg.getPos?, arg.getTailPos? with
    | some a, some b => a ≤ start && stop ≤ b
    | _, _ => false
  match inside with
  | some arg => nodeAround start stop arg
  | none => stx

def context : CommandElabM ParserModuleContext := do
  let scope := (← get).scopes.head!
  return { env := ← getEnv, options := scope.opts, currNamespace := scope.currNamespace, openDecls := scope.openDecls }

def parseTerm (text : String) : CommandElabM (Except String Syntax) := do
  let pmctx ← context
  let ictx := mkInputContext text "<text>"
  let s := (andthenFn whitespace (categoryParserFn `term)).run ictx pmctx (getTokenTable pmctx.env) (mkParserState text)
  if !s.allErrors.isEmpty then return .error (s.toErrorMsg ictx)
  if !ictx.atEnd s.pos then return .error ((s.mkError "end of input").toErrorMsg ictx)
  return .ok s.stxStack.back

def oneLine (s : String) : String := (s.replace "\n" " ").replace "\t" " "

/-- Runs a command that changes how what follows is read. Without `hasOwn`, notation is only run if it's `local`. -/
def follow (hasOwn hasLocal : Bool) (stx : Syntax) : CommandElabM Unit := do
  let run (stx : Syntax) : CommandElabM Unit := do
    withLogging (elabCommand stx)
    modify fun s => { s with messages := {}, infoState := { enabled := false }, traceState := {} }
  let kind := stx.getKind
  if kind == ``Command.section then
    -- Without words such as `public`, which are only for a `module`.
    if let some name := stx[2].getOptional? then run (← `(command| section $(⟨name⟩):ident)) else run (← `(command| section))
  else if [``Command.namespace, ``Command.end, ``Command.open, ``Command.set_option].contains kind then run stx
  else if [``Command.notation, ``Command.mixfix, ``Command.syntax, ``Command.syntaxAbbrev, ``Command.syntaxCat, ``Command.macro, ``Command.elab, ``Mathlib.Notation3.notation3].contains kind then
    if if (stx.find? (·.isOfKind ``Term.local)).isSome then hasLocal else hasOwn then run stx

/-- Does something with what `open … in` and the like open, for the command that they're for. -/
partial def withOpened (hasOwn : Bool) (stx : Syntax) (action : CommandElabM α) : CommandElabM α := do
  if stx.isOfKind ``Command.in then
    let saved ← get
    follow hasOwn true stx[0]
    let result ← withOpened hasOwn stx[2] action
    set saved
    return result
  else action

/-- Takes in the notation of a file that's imported. -/
def followNotation (commands : String) : CommandElabM Unit := do
  let ictx := mkInputContext commands "<imported>"
  let mut state : ModuleParserState := {}
  repeat
    let (stx, after, _) := parseCommand ictx (← context) state {}
    state := after
    if isTerminalCommand stx then break
    follow true false stx

def judgeFile (job : Job) : CommandElabM (Array String) := do
  let text := (← IO.FS.readFile job.path).replace "\r\n" "\n"
  let ictx := mkInputContext text job.path
  let (_, state, _) ← parseHeader ictx
  for commands in job.notationFrom do followNotation commands
  let mut state := state
  let mut answers := #[]
  let mut next := 0
  repeat
    let pmctx ← context
    let before := state
    let (stx, after, messages) := parseCommand ictx pmctx state {}
    state := after
    -- Up to where the next command starts, or a check could be in neither.
    let mut here := #[]
    while h : next < job.checks.size do
      let check := job.checks[next]
      if check.start < after.pos.byteIdx || isTerminalCommand stx then
        here := here.push check
        next := next + 1
      else break
    if !here.isEmpty then
      let found ← withOpened (!job.isImported) stx do
        here.mapM fun check => do
          -- After an error, Lean skips to what looks like the next command.
          let isSkipped := match stx.getPos?, stx.getTailPos? with
            | some a, some b => check.start < a.byteIdx || b.byteIdx < check.end
            | _, _ => true
          if messages.hasErrors || isSkipped || isTerminalCommand stx then
            let message ← messages.toList.head?.mapM (·.data.toString)
            return s!"unread\t{oneLine (message.getD "")}"
          let (start, stop) : String.Pos.Raw × String.Pos.Raw := (⟨check.start⟩, ⟨check.end⟩)
          if check.isLine then
            let changed := String.Pos.Raw.extract text before.pos start ++ check.text ++ String.Pos.Raw.extract text stop text.rawEndPos
            let (stx', _, messages') := parseCommand (mkInputContext changed job.path) pmctx { pos := 0, recovering := false } {}
            if messages'.hasErrors then
              let message ← messages'.toList.head!.data.toString
              return s!"refused\t{oneLine message}"
            return if plain stx == plain stx' then "same\t" else "different\t"
          let nodes := nodesAt start stop stx
          if nodes.isEmpty then
            let around := nodeAround start stop stx
            return s!"apart\t{around.getKind}: {oneLine (around.getSubstring? (withLeading := false) (withTrailing := false) |>.map (·.toString) |>.getD "")}"
          match ← parseTerm check.text with
          | .error message => return s!"refused\t{oneLine message}"
          | .ok meant =>
            let meant := plain meant
            return if nodes.any (plain · == meant) then "same\t" else "different\t"
      answers := answers ++ found
    if isTerminalCommand stx then break
    follow (!job.isImported) true stx
  return answers

def main : CommandElabM Unit := do
  let some path ← IO.getEnv "LEANMN_JOBS" | throwError "LEANMN_JOBS isn't set"
  let jobs ← ofExcept (Json.parse (← IO.FS.readFile path) >>= fromJson? (α := Array Job))
  let out ← IO.FS.Handle.mk (path ++ ".out") .write
  let fresh ← get
  for job in jobs do
    for answer in ← judgeFile job do out.putStrLn answer
    set fresh
end LeanMNJudge

set_option maxHeartbeats 0
set_option maxRecDepth 100000
run_cmd LeanMNJudge.main
