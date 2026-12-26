/-
Declarations copied unchanged from https://github.com/PatrickMassot/GlimpseOfLean (commit 7dc8169106),
by Patrick Massot. Licensed under Apache 2.0: http://www.apache.org/licenses/LICENSE-2.0
-/

-- GlimpseOfLean/Solutions/01Rewriting.lean
example (a b c d : ℝ) (h : c = b*a - d) (h' : d = a*b) : c = 0 := by
  calc
    c = b*a - d   := by rw [h]
    _ = b*a - a*b := by rw [h']
    _ = 0         := by ring

-- GlimpseOfLean/Solutions/Shorter.lean
example (a b : ℝ) (f : ℝ → ℝ) : f ((a+b)^2) = f (a^2 + 2*a*b + b^2) := by
  congr
  -- `congr` recognized the pattern `f _ = f _` and created a new goal
  -- about the mismatching part, namely the arguments supplied to `f`.
  ring

-- GlimpseOfLean/Solutions/Topics/RingTheory.lean
lemma chineseMap_mk (x : R) : chineseMap I (Quotient.mk _ x) = fun i : ι ↦ Quotient.mk (I i) x :=
  rfl
