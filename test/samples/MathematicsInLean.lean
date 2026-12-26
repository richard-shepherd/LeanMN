/-
Declarations copied unchanged from https://github.com/leanprover-community/mathematics_in_lean (commit cff0128593),
by Jeremy Avigad and Patrick Massot. Licensed under Apache 2.0: http://www.apache.org/licenses/LICENSE-2.0
-/

-- MIL/C02_Basics/solutions/Solutions_S01_Calculating.lean
example : (a + b) * (c + d) = a * c + a * d + b * c + b * d := by
  calc (a + b) * (c + d) = a*(c+d) + b*(c+d) := by rw [add_mul]
  _  = (a*c+a*d) + (b*c+b*d) := by rw [mul_add, mul_add]
  _ = a * c + a * d + b * c + b * d := by rw [← add_assoc]

-- MIL/C02_Basics/solutions/Solutions_S02_Proving_Identities_in_Algebraic_Structures.lean
theorem mul_inv_cancel (a : G) : a * a⁻¹ = 1 := by
  have h : (a * a⁻¹)⁻¹ * (a * a⁻¹ * (a * a⁻¹)) = 1 := by
    rw [mul_assoc, ← mul_assoc a⁻¹ a, inv_mul_cancel, one_mul, inv_mul_cancel]
  rw [← h, ← mul_assoc, inv_mul_cancel, one_mul]

theorem mul_inv_rev (a b : G) : (a * b)⁻¹ = b⁻¹ * a⁻¹ := by
  rw [← one_mul (b⁻¹ * a⁻¹), ← inv_mul_cancel (a * b), mul_assoc, mul_assoc, ← mul_assoc b b⁻¹,
    mul_inv_cancel, one_mul, mul_inv_cancel, mul_one]

-- MIL/C02_Basics/solutions/Solutions_S03_Using_Theorems_and_Lemmas.lean
theorem fact2 : -(a*b)*2 ≤ a^2 + b^2 := by
  have h : 0 ≤ a^2 + 2*a*b + b^2
  calc
    a^2 + 2*a*b + b^2 = (a + b)^2 := by ring
    _ ≥ 0 := by apply pow_two_nonneg
  linarith

-- MIL/C03_Logic/solutions/Solutions_S01_Implication_and_the_Universal_Quantifier.lean
theorem my_lemma4 :
    ∀ {x y ε : ℝ}, 0 < ε → ε ≤ 1 → |x| < ε → |y| < ε → |x * y| < ε := by
  intro x y ε epos ele1 xlt ylt
  calc
    |x * y| = |x| * |y| := by apply abs_mul
    _ ≤ |x| * ε := by apply mul_le_mul; linarith; linarith; apply abs_nonneg; apply abs_nonneg;
    _ < 1 * ε := by apply mul_lt_mul_of_pos_right _ epos; linarith
    _ = ε := by apply one_mul

example (hfa : FnLb f a) (hgb : FnLb g b) : FnLb (fun x ↦ f x + g x) (a + b) := by
  intro x
  apply add_le_add
  apply hfa
  apply hgb

-- MIL/C03_Logic/solutions/Solutions_S03_Negation.lean
example : ¬∀ {f : ℝ → ℝ}, Monotone f → ∀ {a b}, f a ≤ f b → a ≤ b := by
  intro h
  let f := fun x : ℝ ↦ (0 : ℝ)
  have monof : Monotone f := by
    intro a b leab
    rfl
  have h' : f 1 ≤ f 0 := le_refl _
  have : (1 : ℝ) ≤ 0 := h monof h'
  linarith

-- MIL/C04_Sets_and_Functions/solutions/Solutions_S02_Functions.lean
example : InjOn (fun x ↦ x ^ 2) { x : ℝ | x ≥ 0 } := by
  intro x xnonneg y ynonneg e
  dsimp at *
  calc
    x = sqrt (x ^ 2) := by rw [sqrt_sq xnonneg]
    _ = sqrt (y ^ 2) := by rw [e]
    _ = y := by rw [sqrt_sq ynonneg]
