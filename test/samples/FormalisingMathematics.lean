/-
Declarations copied unchanged from https://github.com/ImperialCollegeLondon/formalising-mathematics-2024 (commit c4cfdc64d5),
by Kevin Buzzard and others. Licensed under Apache 2.0: http://www.apache.org/licenses/LICENSE-2.0
-/

-- FormalisingMathematics2024/Solutions/Section02reals/Sheet2.lean. Copyright (c) 2022 Kevin Buzzard. All rights reserved.
example : ∀ a b : ℝ, ∃ x, (a + b) ^ 3 = a ^ 3 + x * a ^ 2 * b + 3 * a * b ^ 2 + b ^ 3 :=
  by
  intro a b
  use 3
  ring

-- FormalisingMathematics2024/Solutions/Section05groups/Sheet2.lean. Copyright (c) 2023 Kevin Buzzard. All rights reserved.
theorem mul_eq_of_eq_inv_mul (h : b = a⁻¹ * c) : a * b = c := by
  apply mul_left_cancel a⁻¹
  rwa [← mul_assoc, inv_mul_self, one_mul]

-- FormalisingMathematics2024/Solutions/Section05groups/Sheet3.lean. Copyright (c) 2023 Kevin Buzzard. All rights reserved.
example (a b c : G) (ha : a ∈ H) (hb : b ∈ H) (hc : c ∈ H) :
    a * b⁻¹ * 1 * (a * c) ∈ H := by
  -- I built this next line bit by bit
  refine H.mul_mem (H.mul_mem (H.mul_mem ha ?_) H.one_mem) (H.mul_mem ha hc)
  exact H.inv_mem hb

example (a b : G) : φ (a * b⁻¹ * 1) = φ a * (φ b)⁻¹ * 1 := by
  -- if `φ.map_mul` means that `φ` preserves multiplication
  -- (and you can rewrite with this) then what do you think
  -- the lemmas that `φ` preserves inverse and one are called?
  rw [φ.map_mul, φ.map_mul, φ.map_one, φ.map_inv]

-- FormalisingMathematics2024/Solutions/Section07subgroupsAndHomomorphisms/Sheet2.lean. Copyright (c) 2022 Kevin Buzzard. All rights reserved.
example (a : G) : φ a⁻¹ = (φ a)⁻¹ :=
  φ.map_inv a

-- FormalisingMathematics2024/Solutions/Section11vectorSpaces/Sheet4.lean. Copyright (c) 2023 Kevin Buzzard. All rights reserved.
example [Fintype I] (v : V) : ∑ i, B.repr v i • B i = v :=
  B.sum_repr v

-- FormalisingMathematics2024/Solutions/Section15numberTheory/Sheet6.lean
example : 13 ∣ 2 ^ 70 + 3 ^ 70 := by
  -- use a computer algebra package to work out (2^70+3^70)/13
  use 192550423461109399456637645953021
  norm_num
