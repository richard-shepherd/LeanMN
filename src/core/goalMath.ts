import { tokenize } from './lexer.ts'
import { hasNotation, tryParse } from './scanner.ts'
import { toLatex, toLatexLines } from './toLatex.ts'
import { isStatement } from './tree.ts'

/** A line of drawn math, with the spaces before it. */
export interface GoalLine {
  indent: string
  latex: string
}

/**
 * How to draw what the infoview shows for a goal, or for a hypothesis's type or value, or null to leave it as
 * Lean's text: what can't be parsed, and, as in the editor, types such as `ℝ` and statements such as `Even n`. A value, as in
 * `x : ℝ := a + b`, needn't be a statement (`isValue`), but a type mustn't be taken for one, as `ℝ × ℝ` has notation too.
 */
export function goalMath(lean: string, isValue = false): GoalLine[] | null {
  const tokens = tokenize(lean)
  const expr = tokens.length > 0 ? tryParse(tokens) : ''
  if (typeof expr === 'string' || !(isStatement(expr) || (isValue && hasNotation(expr)))) return null
  // Lean breaks lines only to fit the width. If one can't be kept, such as in a fraction, it's drawn on one line.
  const latex = toLatexLines(expr, lean)
  if (!latex) return [{ indent: '', latex: toLatex(expr) }]
  const lines = lean.slice(expr.start, expr.end).split('\n')
  return latex.map((line, i) => ({ indent: i === 0 ? '' : /^\s*/.exec(lines[i]!)![0], latex: line }))
}
