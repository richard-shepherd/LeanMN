/-
Declarations copied unchanged from https://github.com/dwrensha/compfiles (commit 4c1009c1d3),
by the authors named below. Licensed under Apache 2.0: http://www.apache.org/licenses/LICENSE-2.0
-/

-- Compfiles/Bulgaria1998P3.lean (David Renshaw). Copyright (c) 2023 David Renshaw. All rights reserved.
lemma geom_sum_bound (n : ℕ) : ∑ i ∈ Finset.range n, (1:ℝ) / (2^i) < 3 :=
  calc ∑ i ∈ Finset.range n, (1:ℝ) / ((2:ℝ)^i)
          = ∑ i ∈ Finset.range n, ((1:ℝ) / 2)^i := by {congr; simp [div_eq_mul_inv]}
        _ ≤ 2 := sum_geometric_two_le n
        _ < 3 := by norm_num

-- Compfiles/Hungary1998P6.lean (David Renshaw). Copyright (c) 2023 David Renshaw. All rights reserved.
lemma sum_range_square_mul_six (n : ℕ) :
    (∑i ∈ Finset.range n, (i + 1)^2) * 6 = n * (n + 1) * (2 * n + 1) := by
  induction n with
  | zero => rfl
  | succ n ih =>
    rw [Finset.sum_range_succ, add_mul, ih]
    ring

-- Compfiles/Imo1987P5.lean (spertuzz). Copyright (c) 2026 The Compfiles Contributors. All rights reserved.
lemma dist_pt_sq (a b : ℕ) :
    dist (pt a) (pt b) ^ 2 = ((a : ℝ) - b) ^ 2 + ((a : ℝ) ^ 2 - b ^ 2) ^ 2 := by
  rw [EuclideanSpace.dist_sq_eq, Fin.sum_univ_two]
  simp [pt, Real.dist_eq, sq_abs]

-- Compfiles/Imo2022P1.lean (Joseph Myers, Benpigchu). Copyright (c) 2025 The Compfiles Contributors. All rights reserved.
def Row.leftmostNSame {n : ℕ} (c : Row n) := ∀ j₁ j₂ : Fin (2 * n),
  (j₁ : ℕ) < n → (j₂ : ℕ) < n → c j₁ = c j₂
