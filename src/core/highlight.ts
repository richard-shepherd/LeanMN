import { placedAt } from './declarations.ts'
import { KEYWORDS } from './parser.ts'
import { Scope, declarationsInScope, keptInScope } from './scope.ts'

export type HighlightKind = 'comment' | 'keyword' | 'tactic' | 'constant' | 'variable' | 'string'

export interface Highlight {
  kind: HighlightKind
  start: number
  end: number
}

const TACTICS = new Set(
  `abel aesop apply assumption by_cases by_contra bound cases change choose congr constructor contradiction
   contrapose conv decide dsimp exact exact_mod_cast exfalso ext extra field_simp fun_prop gcongr
   grind group induction infer_instance interval_cases intro intros left linarith linear_combination
   mod_cast native_decide nlinarith noncomm_ring norm_cast norm_num norm_num1 obtain omega
   positivity push_cast push_neg rcases refine rel rename_i rfl right ring ring1 ring_nf rintro rw
   rwa set simp simp_all simpa specialize split split_ifs subst symm tauto trans trivial unfold use
   wlog zify`.split(/\s+/),
)

const EXTRA_KEYWORDS = new Set(
  `import open namespace section end variable universe only noncomputable private protected class
   structure inductive axiom set_option attribute ℕ ℤ ℚ ℝ ℂ`.split(/\s+/),
)

/**
 * Finds the parts of a Lean file to colour, in order. This goes by word lists and simple
 * patterns, so it only approximates what Lean itself would say.
 */
export function highlight(text: string): Highlight[] {
  return declarationsInScope(text).flatMap(({ start, declaration, before }) => placedAt(start, highlightsIn(declaration, before)))
}

/** The same in one declaration, with positions from its start. */
export const highlightsIn = keptInScope(({ tokens, comments }, before): Highlight[] => {
  const found: Highlight[] = comments.map((c) => ({ kind: 'comment', ...c }))
  const scope = new Scope(tokens, before)

  tokens.forEach(({ kind, text: word, start, end }, i) => {
    const add = (as: HighlightKind) => found.push({ kind: as, start, end })
    scope.visit(i)
    if (kind === 'num') add('constant')
    else if (kind === 'string') add('string')
    else if (kind === 'ident') {
      if (scope.names.has(word)) add('variable')
      else if (TACTICS.has(word)) add('tactic')
      else if (KEYWORDS.has(word) || EXTRA_KEYWORDS.has(word)) add('keyword')
    }
  })
  return found.sort((a, b) => a.start - b.start)
})
