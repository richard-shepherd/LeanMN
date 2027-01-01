# Typing checks

Expressions to type into a math field, key by key, and the Lean they should give. They were checked
in Edge with throwaway scripts in sessions 7, 54 and 66 (in 66, only the first two lists, without `_ = x` and `pq=3`), and may be added to the browser test (`parked.md`). `␣` is the
space bar, where it matters. Declared: `x y ab : ℝ` and `f : ℝ → ℝ`.

## Plain Lean that comes through unchanged
Apart from typed brackets in a fraction or exponent, which are kept as a second pair: `1 / (x ^ 2 + 1)` gives `1 / ((x ^ 2 + 1))`.
```
x = 4 * y ^ 2 + 1              x = x * y / 3 + 1           x = (x + y) ^ 2 / 2
x = y ^ 10 + 1                 x = -1 / 3 * y              x = (x * y + 1) / 2 + (x + 1)
x = x ^ y + 1                  x = x / y / 2               x = x * (y / 2)
x = x ^ y ^ 2 + 1              x = x / y ^ 2 / 2           x = x ^ 2 * y ^ 3 / 4
x = x ^ (y + 1) + 2            x = x ^ 2 / 3 ^ 2 + 1       x = 1 / (x ^ 2 + 1)
x = y ^ 2 * 5                  x = 100 / 25 + 1            x = (2 * x / 3) ^ 2
x = -x ^ 2                     x = 1 / 2 ^ 10 * x          x = (x + y) / 2 * x
x = 1.5 * x                    x = 2 - x * y / 3           x = a / (b + c) - 1
x = f x / 2                    x = f (x + 1) + 2           x = f x * y
x = x / f y + 1                x = 2 / f y / 2             x = Real.sqrt (2) + x
x = ab + 1                     x = hx_pos + 1              x = h1 ^ 2 + 1
_ = x                          x ^ 2 = 1 ∧ y = 2 ∨ x / 2 = 3
```

## WA-style
| Typed | Lean |
|---|---|
| `x=4x` | `x = 4 * x` |
| `x=3xy` | `x = 3 * x * y` |
| `x=xz` | `x = xz` (z isn't declared) |
| `x=x␣y` | `x = x * y` |
| `x=x(y+1)` | `x = x * (y + 1)` |
| `x=f(y+1)^2` | `x = f (y + 1) ^ 2` |
| `x=2x/3` | `x = 2 * x / 3` |
| `x=x^y` Tab `+1` | `x = x ^ y + 1` |
| `x=1/2` Tab or → `+1` | `x = 1 / 2 + 1` |
| `x=x/y` → `^2` | `x = (x / y) ^ 2` |
| `x=1/` Tab `2` | `x = 1 / 2` |
| `x=1` Tab `+1` | `x = 1 + 1` |
| `x^2/3>=1` | `x ^ 2 / 3 ≥ 1` |
| `x<=y`, `x␣\le␣y` | `x ≤ y` |
| `x!=y`, `x␣\ne␣y` | `x ≠ y` |
| `x=1\and␣y=2` | `x = 1 ∧ y = 2` |
| `x=1\or␣y=2` | `x = 1 ∨ y = 2` |
| `x=\a␣+\b␣+\g␣+\e␣+\m␣` | `x = α + β + γ + ε + μ` |
| `x=2\pi*y` | `x = 2 * π * y` |
| `x=2\pi␣y` | `x = 2 * π y` (the space is Lean's, and π isn't declared, so it's taken for a function) |
| `x=y!-1` | `x = (y !) - 1` |
| `x=\|y\|-1` | `x = \|y\| - 1` |
| `x=\|\|y\|-1\|` | `x = \|(\|y\| - 1)\|` |
| `pq=3`, editing `p * q = 2` | `p * q = 3` (neither is declared) |

## In the text around it
- Typing a whole proof straight through, from `example` to the last `:= by …` (now in `test/browser.test.ts`).
- `_ = 4x` Enter, then `:= by foo`: gives `_ = 4 * x := by foo`, and is drawn the whole time.
- `_` then Backspace twice: the box goes, and the line can be deleted.
- Clearing existing math and pressing Enter: no box is left. Typing `_=x y:=` there moves past the `:=` that's already there.
- `(h : Even n)`, `(x : \R␣)` and `(f : \R \to \R)` stay as text. `have h : x` opens math, and so do `have h : |` and `(h : \ex`. `(pos : \ex` opens it at the space after.
- `|` on the line after a finished calc step stays as text.
- `x = 1 +`, a new line, then `3x`: carries on as math.
- `-- note` where a calc step could go: a comment, not math.
- Undo, one step at a time, through `1␣y␣^␣12␣/␣2`.
