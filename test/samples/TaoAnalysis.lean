/-
Declarations copied unchanged from https://github.com/teorth/analysis (commit d0955f4070),
by Terence Tao and contributors. Licensed under Apache 2.0: http://www.apache.org/licenses/LICENSE-2.0
-/

-- Analysis/Appendix_A_5.lean
example : (¬ ∃ x:ℝ, x^2 + x + 1 = 0) = (∀ x:ℝ, x^2 + x + 1 ≠ 0) := by
  simp

-- Analysis/MeasureTheory/Notation.lean
theorem EuclideanSpace'.norm_eq {n:ℕ} (x: EuclideanSpace' n) : ‖x‖ = √(∑ i, (x i)^2) := by
  convert EuclideanSpace.norm_eq x using 3 with i
  simp

-- Analysis/Section_4_2.lean
lemma Rat.inv_eq (a:ℤ) {b:ℤ} (hb: b ≠ 0) : (a // b)⁻¹ = b // a := by
  convert Quotient.lift_mk _ _ _ <;> simp [hb]

-- Analysis/Section_5_3.lean
theorem Real.inv_ratCast (q:ℚ) : (q:Real)⁻¹ = (q⁻¹:ℚ) := by
  by_cases h : q = 0
  . rw [h, ← show (0:Real) = (0:ℚ) by norm_cast]; norm_num; norm_cast
  simp_rw [ratCast_def, inv_def (BoundedAwayZero.const h) (by apply Sequence.IsCauchy.const)]; congr

-- Analysis/Section_6_1.lean
theorem Sequence.inv_coe (a: ℕ → ℝ) : (a:Sequence)⁻¹ = (fun n ↦ (a n)⁻¹) := by
  ext n; rfl
  by_cases h:n ≥ 0 <;> simp [h]

-- Analysis/Section_9_2.lean
example : f_9_2_2 + g_9_2_2 = fun x ↦ x^2 + 2*x := rfl

example : f_9_2_2 * g_9_2_2 = fun x ↦ 2 * x^3 := by ext; simp; ring
