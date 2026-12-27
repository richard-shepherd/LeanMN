import Mathlib

/-! Used by `syntaxCheck.ts`. For each line of the file named in `LEANMN_CASES`, `text<TAB>text`, says whether Lean's
parser reads the two the same, brackets aside. Only parses: names and types don't matter. -/

open Lean Nat Finset EuclideanGeometry

/-- As in *The Mechanics of Proof* and *How To Prove It with Lean*. Mathlib doesn't have it. -/
local notation:50 a:50 " ⊈ " b:50 => ¬(a ⊆ b)

partial def withoutParens : Syntax → Syntax
  | .node info kind args =>
    if kind == ``Lean.Parser.Term.paren then withoutParens args[1]!
    else .node info kind (args.map withoutParens)
  | s => s

run_cmd do
  let env ← getEnv
  let some path ← IO.getEnv "LEANMN_CASES" | throwError "LEANMN_CASES isn't set"
  let mut out := #[]
  for line in (← IO.FS.readFile path).splitOn "\n" do
    let [text, meant] := line.splitOn "\t" | continue
    out := out.push <| match Parser.runParserCategory env `term text, Parser.runParserCategory env `term meant with
      | .ok a, .ok b => if (withoutParens a).structEq (withoutParens b) then "same" else "different"
      | .error e, .ok _ => "refused\t" ++ e.replace "\n" " "
      | _, .error e => "unclear\t" ++ e.replace "\n" " "
  IO.FS.writeFile (path ++ ".out") ("\n".intercalate out.toList)
