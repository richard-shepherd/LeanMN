import Mathlib

/-! What `checkJudge` in `askLean.ts` checks the judge on. It's only parsed. -/

namespace Foo
local infixl:65 " ⊞⊞ " => HAdd.hAdd
open Nat in
theorem a (n : ℕ) (h : n ! + 1 = 2 * n - 1) : (n + 1) * 2 <= n ⊞⊞ 1 := by
  have h2 : ∑ i ∈ Finset.range n, i + 1 = 3 := by simp
  simp
end Foo

-- The notation above is over.
theorem b (m : ℕ) : m ⊞⊞ 1 = 2 := by simp
open MatrixGroups in
theorem c (k : ℕ) (h : g ∈ SL(2, ℤ)) : k = 2 := by simp
