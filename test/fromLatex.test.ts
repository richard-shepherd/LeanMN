import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { endsWithFunction, fromLatex, matchSpelling } from '../src/core/fromLatex.ts'
import { tokenize } from '../src/core/lexer.ts'
import type { Names } from '../src/core/scope.ts'
import { namesForPiece } from '../src/editor/convertEdit.ts'
import { findPieces, withoutBackticks } from '../src/editor/pieces.ts'

/** Every letter except f, g and h is a number. */
const names: Names = new Map([
  ...[...'abcdekmnpqrtwxyzεδ'].map((letter) => [letter, 'value'] as const),
  ['f', 'function'],
  ['g', 'unknown'],
  ['h', 'proof'],
])
const convert = (latex: string, previous?: string) => fromLatex(latex, previous, names)

describe('converts math to Lean', () => {
  test.each([
    ['4n', '4 * n'],
    ['12ab^{2}', '12 * a * b ^ 2'],
    ['tt', 't * t'],
    ['1.5x', '1.5 * x'],
    ['2{ab}c', '2 * a * b * c'],
    // As in Lean, whatever the variables are.
    ['0x333', '0x333'],
    ['0xa', '0xa'],
    ['2^{0xFf}+1', '2 ^ 0xFf + 1'],
    ['0b101y', '0b101 * y'],
    ['0o17', '0o17'],
    ['0b12', '0b12'],
    ['\\mathrm{0x1}2\\mathrm{FF}3', '0x12FF3'],
    ['\\mathrm{0x1}2\\mathrm{3F}', '0x123F'],
    ['x^{\\mathrm{0x1F}}', 'x ^ 0x1F'],
    ['5\\cdot\\mathrm{0x1F}', '5 * 0x1F'],
    // Not numbers.
    ['0\\cdot xa', '0 * x * a'],
    ['0x\\,a', '0 * x * a'],
    ['0ax', '0 * a * x'],
    ['0x', '0 * x'],
    ['\\mathrm{0x}', '0 * x'],
    ['0x^{2}', '0 * x ^ 2'],
    ['0x_{1}', '0 * x₁'],
    ['0b+1', '0 * b + 1'],
    ['10x3', '10 * x3'],
    ['1e5', '1 * e5'],
    ['\\frac12', '1 / 2'],
    ['x^25', 'x ^ 2 * 5'],
    ['\\frac{3w+1}{3}', '(3 * w + 1) / 3'],
    ['\\frac{ab}{cd}', 'a * b / (c * d)'],
    ['\\frac{1}{\\frac{a}{b}}', '1 / (a / b)'],
    ['\\frac{\\left(ab\\right)}{c}', '(a * b) / c'],
    ['x\\frac{a}{b}', 'x * (a / b)'],
    ['\\frac{a}{b}x', 'a / b * x'],
    ['-\\frac{a}{b}', '-(a / b)'],
    ['\\frac{-1}{3}', '-1 / 3'],
    ['\\frac{a}{b}^2', '(a / b) ^ 2'],
    ['x^{k+1}', 'x ^ (k + 1)'],
    ['x^{2k}', 'x ^ (2 * k)'],
    ['x^{-1}', 'x⁻¹'],
    ['x^{-2}', 'x ^ (-2)'],
    ['x^{-12}', 'x ^ (-12)'],
    ['2x^{-1}y', '2 * x⁻¹ * y'],
    ['\\frac{a}{b}^{-1}', '(a / b)⁻¹'],
    ['\\left(a+b\\right)^{-1}', '(a + b)⁻¹'],
    ['\\sqrt{x}^{-1}', '(√x)⁻¹'],
    ['-x^{-1}', '-x⁻¹'],
    // Drawn, and typed, a power is of all of `f x`. Lean's `f x⁻¹` is f of x⁻¹.
    ['f\\,x^{-1}', '(f x)⁻¹'],
    ['f\\left(x+1\\right)^{-1}', '(f (x + 1))⁻¹'],
    ['f\\,\\left(x^{-1}\\right)', 'f (x⁻¹)'],
    ['\\sqrt{f(x)}', '√(f (x))'],
    ['\\sqrt{x}!', '(√x)!'],
    ['n\\bmod\\frac{m}{k}', 'n % (m / k)'],
    ['s\\cap t\\setminus u', '(s ∩ t) \\ u'],
    ['x+s\\setminus t\\setminus u', 'x + (s \\ t) \\ u'],
    ['x\\in s\\cap t\\setminus u', 'x ∈ (s ∩ t) \\ u'],
    ['s\\cup t\\setminus u', 's ∪ t \\ u'],
    ['s\\cap(t\\cup u)\\setminus v', '(s ∩ (t ∪ u)) \\ v'],
    ['\\frac{a}{b}\\circ c', '(a / b) ∘ c'],
    ['a\\circ x^2\\circ b', 'a ∘ (x ^ 2) ∘ b'],
    ['\\frac{(x+1)}{2}', '((x + 1)) / 2'],
    ['\\frac{(ab)}{2}', '(a * b) / 2'],
    ['\\frac{(x+1)(y+1)}{2}', '(x + 1) * (y + 1) / 2'],
    ['x^{(-1)}', 'x ^ (-1)'],
    ['x^{(-2)}', 'x ^ ((-2))'],
    ['x^{y^{z}}', 'x ^ y ^ z'],
    ['-x^2', '-x ^ 2'],
    ['--x', '- -x'],
    ['a-b', 'a - b'],
    ['a+-b', 'a + -b'],
    ['2\\left(-1\\right)', '2 * (-1)'],
    ['\\left(a+b\\right)\\left(a-b\\right)^2', '(a + b) * (a - b) ^ 2'],
    ['a\\left(b+c\\right)', 'a * (b + c)'],
    ['f\\,x', 'f x'],
    ['f\\,x\\,y\\cdot z', 'f x y * z'],
    ['f\\,x^2', 'f x ^ 2'],
    ['f\\,\\left(x\\right)^2', 'f (x) ^ 2'],
    ['\\left(f\\,x\\right)^2', '(f x) ^ 2'],
    ['2\\,x\\,y', '2 * x * y'],
    ['\\frac{f\\,x}{2}', 'f x / 2'],
    ['a\\,+\\,b', 'a + b'],
    ['\\mathrm{hx\\_1}+x_1', 'hx_1 + x₁'],
    ["x_{1}'", "x₁'"],
    ["x'^2", "x' ^ 2"],
    ['x^{\\prime}', "x'"],
    ['x^{\\prime2}', "x' ^ 2"],
    ['\\varepsilon\\delta', 'ε * δ'],
    ['\\_\\le a\\ne b', '_ ≤ a ≠ b'],
    ['\\_^{-1}=\\_^2', '_⁻¹ = _ ^ 2'],
    ['a=0\\land b=0\\lor-c=1', 'a = 0 ∧ b = 0 ∨ -c = 1'],
    ['a\\;b', 'a * b'],
  ])('%s', (latex, lean) => expect(convert(latex)).toBe(lean))
})

describe('tells names from products', () => {
  test.each([
    ['3ab', '3 * a * b'],
    ['ab^2', 'a * b ^ 2'],
    ['a_1b', 'a₁b'], // a₁ isn't declared
    ['as', 'as'], // nor is s
    ['as^2+1', 'as ^ 2 + 1'],
    ['3as', '3 * as'],
    ['hx', 'hx'], // h is a hypothesis
    ['h1', 'h1'],
    ['x2', 'x2'],
    ['2h1^2', '2 * h1 ^ 2'],
    ['hx_{pos}', 'hx_pos'],
    ['hx_{pos_{1}}', 'hx_pos_1'],
    ["x'y", "x'y"],
    ['\\mathrm{as}k', 'ask'],
    ['2\\pi r', '2 * π * r'],
    ['\\pi\\,y', 'π * y'],
    ['2\\pi\\,\\left(y+1\\right)', '2 * π * (y + 1)'],
    ['y\\,\\pi\\,x^2', 'y * π * x ^ 2'],
    ['f\\,\\pi\\,y', 'f π y'],
    ['Real.sqrt\\left(2\\right)', 'Real.sqrt (2)'],
    ['0.5x', '0.5 * x'],
    ['2.\\left(x+1\\right)', '2 * (x + 1)'],
    ['2.x', '2 * x'],
    ['x.y', 'x.y'],
    ['2x.y', '2 * x.y'],
    ['x.\\left(y+1\\right)', 'x * (y + 1)'],
  ])('%s', (latex, lean) => expect(convert(latex)).toBe(lean))
})

// None of i, u and v is declared outside the math.
describe('knows the names that the math binds itself', () => {
  test.each([
    ['\\exists u\\,v:\\mathbb{R},uv<0', '∃ u v : ℝ, u * v < 0'],
    ['\\forall u:\\mathbb{R},\\exists v:\\mathbb{R},uv=t', '∀ u : ℝ, ∃ v : ℝ, u * v = t'],
    ['\\exists\\left(u:\\mathbb{R}\\right)\\left(h:tu=1\\right),ut<0', '∃ (u : ℝ) (h : t * u = 1), u * t < 0'],
    ['\\exists u>0,\\frac{tu}{2}<1', '∃ u > 0, t * u / 2 < 1'],
    ['u\\mapsto ut', 'fun u ↦ u * t'],
    ['\\sum_{i:\\mathbb{N}}it', '∑ i : ℕ, i * t'],
    ['\\left\\{u:\\mathbb{R}\\mid ut<0\\right\\}', '{u : ℝ | u * t < 0}'],
    ['\\exists u:\\mathbb{R}\\to\\mathbb{R},u\\left(t+1\\right)=0', '∃ u : ℝ → ℝ, u (t + 1) = 0'],
    ['\\exists u:t<0,ut=1', '∃ u : t < 0, ut = 1'], // u is a hypothesis
    ['\\exists u\\,ut:\\mathbb{R},ut=1', '∃ u ut : ℝ, ut = 1'], // ut is a name of its own
    ['\\left(\\exists u:\\mathbb{R},ut=1\\right)\\land vt=1', '(∃ u : ℝ, u * t = 1) ∧ vt = 1'],
    ['\\left(\\exists u:\\mathbb{R},ut=1\\right)\\land ut=1', '(∃ u : ℝ, u * t = 1) ∧ ut = 1'], // u has ended
  ])('%s', (latex, lean) => expect(convert(latex)).toBe(lean))

  test('even if they spell a word that Lean reserves', () => {
    const onlyT: Names = new Map([['t', 'value']])
    expect(fromLatex('\\exists a:\\mathbb{R},at<0', undefined, onlyT)).toBe('∃ a : ℝ, a * t < 0')
    expect(() => fromLatex('\\exists b:\\mathbb{R},at<0', undefined, onlyT)).toThrow()
  })
})

describe('tells functions from products', () => {
  test.each([
    ['a\\left(x+1\\right)', 'a * (x + 1)'],
    ['a\\,\\left(x+1\\right)', 'a * (x + 1)'],
    ['f\\left(x+1\\right)', 'f (x + 1)'],
    ['2f\\left(x\\right)^2', '2 * f (x) ^ 2'],
    ['f\\left(x\\right)\\left(y+1\\right)', 'f (x) * (y + 1)'],
    ['af\\left(x\\right)', 'a * f (x)'],
    ['g\\,x', 'g x'],
    ['g\\left(x\\right)', 'g * (x)'],
    ['sqrt\\left(x\\right)', 'sqrt (x)'],
    ['s\\,2', 's 2'],
    ['4\\,a\\,^2', '4 * a ^ 2'],
    ['\\frac{f\\left(x\\right)}{2}', 'f (x) / 2'],
    // Three letters or more with an argument are a function's name, whatever each letter is.
    ['aba\\,x\\,y', 'aba x y'],
    ['2\\,aba\\,\\left(x+1\\right)', '2 * aba (x + 1)'],
    ['aba\\,2', 'aba 2'],
    // But not without one, or with a number against it, or for two letters.
    ['aba', 'a * b * a'],
    ['aba\\,+\\,x', 'a * b * a + x'],
    ['aba\\left(x+1\\right)', 'a * b * a * (x + 1)'],
    ['3aba\\,x', '3 * a * b * a * x'],
    ['ab\\,x', 'a * b * x'],
  ])('%s', (latex, lean) => expect(convert(latex)).toBe(lean))

  test.each<[string, boolean]>([
    ['f', true],
    ['2+f', true],
    ['f\\,x', true],
    ['x', false],
    ['g', false],
    ['f+', false],
    ['', false],
    ['\\placeholder{}', false],
  ])('endsWithFunction: %s', (latex, expected) => expect(endsWithFunction(latex, names)).toBe(expected))
})

describe('logic, quantifiers and sets', () => {
  test.each([
    ['\\neg a\\le b\\implies b\\le a', '¬a ≤ b → b ≤ a'],
    ['p\\iff q', 'p ↔ q'],
    ['p\\Rightarrow q', 'p → q'],
    ['x\\in s\\land s\\subseteq t', 'x ∈ s ∧ s ⊆ t'],
    ['a\\notin s', 'a ∉ s'],
    ['3\\mid 2n', '3 ∣ 2 * n'],
    // Bound names next to each other aren't a product, even if they're known numbers.
    ['\\forall a\\,b : α,\\; a\\le b', '∀ a b : α, a ≤ b'],
    ['\\forall ab,\\; p', '∀ a b, p'],
    ['\\forall x > 2n,\\; x\\ne n', '∀ x > 2 * n, x ≠ n'],
    ['\\exists! x,\\; f\\,x=0', '∃! x, f x = 0'],
    ['\\forall i : \\mathrm{Fin}\\,\\left(2n\\right),\\; p', '∀ i : Fin (2 * n), p'],
    ['\\forall x : \\mathrm{ZMod}\\,\\left(ab\\right),\\; p', '∀ x : ZMod (a * b), p'],
    ['a\\nsubseteq b', 'a ⊈ b'],
    ['x\\mapsto x^2', 'fun x ↦ x ^ 2'],
    ['x\\,y\\mapsto xy', 'fun x y ↦ x * y'],
    ['x : ℝ\\mapsto 2x', 'fun x : ℝ ↦ 2 * x'],
    ['\\left(x : ℝ\\right)\\,n\\mapsto x^n', 'fun (x : ℝ) n ↦ x ^ n'],
    ['i : \\mathrm{Fin}\\,\\left(2n\\right)\\mapsto a', 'fun i : Fin (2 * n) ↦ a'],
    ['x\\mapsto y\\mapsto x', 'fun x ↦ fun y ↦ x'],
    ['p : \\forall j : ι,\\; β\\,j\\mapsto f\\,p', 'fun p : ∀ j : ι, β j ↦ f p'],
    ['f=\\left(x_{1}\\mapsto 1\\right)', 'f = (fun x₁ ↦ 1)'],
    ['\\mathrm{Injective}\\,\\left(x\\mapsto x+1\\right)', 'Injective (fun x ↦ x + 1)'],
    ['\\_\\mapsto 0', 'fun _ ↦ 0'],
    ['\\left(\\left(x\\mapsto x\\right), 2\\right)=a', '((fun x ↦ x), 2) = a'],
    ['\\forall\\left(x : ℝ\\right)\\,\\left(n : ℕ\\right),\\; x^n\\ge 0', '∀ (x : ℝ) (n : ℕ), x ^ n ≥ 0'],
    ['\\forall f : ℕ\\to ℕ,\\; f\\,0=0', '∀ f : ℕ → ℕ, f 0 = 0'],
    ['\\forall ε>0,\\;\\exists δ>0,\\; δ<ε', '∀ ε > 0, ∃ δ > 0, δ < ε'],
    ['\\exists f : \\forall a,\\; β\\,a,\\; \\forall x,\\; R\\,x\\,\\left(f\\,x\\right)', '∃ f : ∀ a, β a, ∀ x, R x (f x)'],
    ['\\forall\\left(g : \\forall i,\\; α\\,i\\right)\\,\\left(i : ι\\right),\\; p', '∀ (g : ∀ i, α i) (i : ι), p'],
    ['\\left|x-\\left|y\\right|\\right|\\le\\left\\Vert v\\right\\Vert^2', '|x - (|y|)| ≤ ‖v‖ ^ 2'],
    ['|x|+|y|', '|x| + |y|'],
    ['2|x|', '2 * |x|'],
    ['\\lvert x\\rvert', '|x|'],
    ['\\sqrt{x+1}^2=\\sqrt{x}', '√(x + 1) ^ 2 = √x'],
    ['f\\circ g', 'f ∘ g'],
    ['s\\cap t\\cup u\\setminus v\\subseteq\\emptyset', 's ∩ t ∪ u \\ v ⊆ ∅'],
    ['x<\\infty', 'x < ∞'],
    ['\\left(x : ℝ_{\\ge 0}\\right)=\\left(y : ℝ_{\\ge 0}^{\\infty}\\right)', '(x : ℝ≥0) = (y : ℝ≥0∞)'],
    ['\\left(a, b\\right)=\\left(\\left(n : ℤ\\right) : ℝ\\right)', '(a, b) = ((n : ℤ) : ℝ)'],
    ['\\exists\\left(x : ℕ\\right),\\; \\left(x, x\\right)=p', '∃ (x : ℕ), (x, x) = p'],
    ['\\left(\\mathrm{S.comap}\\,f\\right).\\mathrm{map}\\,f', '(S.comap f).map f'],
    ['\\left\\{a, b\\right\\}\\subseteq\\left\\{x : ℤ\\mid\\mathrm{Odd}\\,x\\right\\}', '{a, b} ⊆ {x : ℤ | Odd x}'],
    ['\\left\\{n\\mid n\\mid 6\\right\\}', '{n | n ∣ 6}'],
    ['\\sum_{i\\in s}f\\,i+1', '∑ i ∈ s, f i + 1'],
    // Integrals, as typed: the d is still a letter.
    ['\\int_0^1x^2dx', '∫ x in 0..1, x ^ 2'],
    ['\\int_{0}^{\\pi}\\sin x dx'.replace('\\sin', 'sin\\,'), '∫ x in 0..π, sin x'],
    ['\\int_0^12xdx=1', '∫ x in 0..1, 2 * x = 1'],
    ['\\int_{s}f\\,x\\,dx+1', '(∫ x in s, f x) + 1'],
    ['\\int_{\\left(x : \\R\\right)}x^2dx', '∫ (x : ℝ), x ^ 2'],
    ['\\int f\\,x\\,dx', '∫ x, f x'],
    ['\\int f\\,x\\,d\\mu(x)', '∫ x, f x ∂μ'],
    ['\\int f\\,x\\,d(\\mu+\\nu)(x)', '∫ x, f x ∂(μ + ν)'],
    ['\\int^-_{s}f\\,x\\,d\\mu(x)', '∫⁻ x in s, f x ∂μ'],
    ['\\int_0^1\\int_0^{x}x\\,y\\,dydx', '∫ x in 0..1, ∫ y in 0..x, x * y'],
    ['\\int_a^{b}f\\,t\\,d\\left(t : ℝ\\right)', '∫ (t : ℝ) in a..b, f t'],
    ['\\int c\\,d\\_', '∫ _, c'],
    // A d that's a letter of something else.
    ['\\int_{s}dist\\,x\\,y\\,dx', '∫ x in s, dist x y'],
    ['\\int_{s}f\\,(id\\,x)dx', '∫ x in s, f (id x)'],
    // What follows the dx.
    ['\\int_0^1xdx(y+1)', '(∫ x in 0..1, x) * (y + 1)'],
    ['\\frac{\\int_0^1xdx}{2}', '(∫ x in 0..1, x) / 2'],
    ['2\\int_0^1xdx\\cdot 3', '2 * (∫ x in 0..1, x) * 3'],
    ['-\\int_{b}^{a}f\\,x\\,dx', '-∫ x in b..a, f x'],
    ["\\sum'_{n : ℕ}f\\,n+1", "∑' n : ℕ, f n + 1"],
    // As it looks, but as Lean has it with a `*`.
    ['ab\\smul x', '(a * b) • x'],
    ['a\\cdot b\\smul x', 'a * b • x'],
    ['\\frac{a}{b}\\smul x', '(a / b) • x'],
    ['a\\smul\\frac{x}{2}', 'a • (x / 2)'],
    ['\\coe n^2', '↑n ^ 2'],
    ['\\coe n^{-1}', '(↑n)⁻¹'],
    ['f\\,\\coe n^2', 'f ↑n ^ 2'],
    ['\\coe\\left(a+b\\right)x', '↑(a + b) * x'],
    ['\\angle abc', '∠ a b c'],
    ['\\angle\\,a\\,\\left(f\\,x\\right)\\,c', '∠ a (f x) c'],
    ['\\left\\lfloor\\frac{x}{2}\\right\\rfloor_{+}+1', '⌊x / 2⌋₊ + 1'],
    ['\\lceil x\\rceil_+', '⌈x⌉₊'],
    ['f[s\\cup t]', "f '' (s ∪ t)"],
    ['f\\left[s\\right]^{\\complement}', "(f '' s)ᶜ"],
    ['f^{-1}[s]\\cap t', "f ⁻¹' s ∩ t"],
    ['f\\,f[s]', "f (f '' s)"],
    ['\\left(f\\circ f\\right)[f[s]]', "(f ∘ f) '' f '' s"],
    // As MathLive writes it.
    ['2\\prod_{n}^{\\prime}f\\,n', "2 * ∏' n, f n"],
    ['x^2\\equiv 1\\pmod{3}', 'x ^ 2 ≡ 1 [ZMOD 3]'],
    ['-5\\equiv 1\\pmod{n+1}\\land p', '-5 ≡ 1 [ZMOD n + 1] ∧ p'],
    ['n\\bmod 2=1', 'n % 2 = 1'],
    ['a^{\\complement\\complement}=a', 'aᶜᶜ = a'],
    ['\\left(n+1\\right)!=n!\\cdot\\#s', '(n + 1)! = n ! * #s'],
    ['\\left(f\\circ g\\right)\\,x=\\left\\langle a, b\\right\\rangle', '(f ∘ g) x = ⟨a, b⟩'],
    ['\\left(a+b\\right)c', '(a + b) * c'],
    ['\\mathrm{s.get?}\\,n=\\mathrm{l.head!}', 's.get? n = l.head!'],
    ['f\\,\\left\\{x\\right\\}^{\\complement}\\,x', 'f {x}ᶜ x'],
    ['s^{\\complement}\\subseteq\\left(t\\cup u\\right)^{\\complement}', 'sᶜ ⊆ (t ∪ u)ᶜ'],
    ['\\bigcup_{i}f\\,i=a\\sqcup b\\sqcap c', '⋃ i, f i = a ⊔ b ⊓ c'],
    ['2\\prod_{i}\\left(f\\,i+1\\right)', '2 * ∏ i, (f i + 1)'],
    ['\\sum_{\\left(i : ι\\right)\\,\\left(j : κ\\right)}f\\,i\\,j', '∑ (i : ι) (j : κ), f i j'],
  ])('%s', (latex, lean) => expect(convert(latex)).toBe(lean))

  test.each(['a, b', 'a\\neg b', '\\mapsto x', '2x\\mapsto x', 'x^2\\mapsto x', '\\int x', '\\int_0^1dx', '\\int^1xdx', '\\int_{y : ℝ}xdx', '\\int x, f\\,x', '\\int xdx^2', '\\sum_{i=0}^{n}i', '\\sum i', "\\sum' i", '\\sum_{i}^{\\doubleprime}i', "\\bigcup'_{i}s"])('unsupported: %s', (latex) => expect(() => convert(latex)).toThrow())

  test('keeps MOD and PMOD', () => {
    expect(matchSpelling('a ≡ b [ZMOD n]', 'a ≡ c [MOD n]')).toBe('a ≡ b [MOD n]')
    expect(matchSpelling('a ≡ b [ZMOD n]', 'a ≡ c [PMOD n]')).toBe('a ≡ b [PMOD n]')
    expect(matchSpelling('a ≡ b [ZMOD n]', 'a = c')).toBe('a ≡ b [ZMOD n]')
  })

  test("keeps an integral's type without brackets", () => {
    expect(matchSpelling('∫ (x : ℝ) in 0..1, x = ∫ (x : ℝ) in s, y', '∫ x : ℝ in 0..1, x = 2')).toBe('∫ x : ℝ in 0..1, x = ∫ x : ℝ in s, y')
    expect(matchSpelling('∫ (x : ℝ) in 0..1, x', '∫ (x : ℝ) in 0..2, x')).toBe('∫ (x : ℝ) in 0..1, x')
  })

  test('keeps the spelling of a function, and new ones get ↦', () => {
    expect(matchSpelling('fun x ↦ x + 1', 'fun x => x')).toBe('fun x => x + 1')
    expect(matchSpelling('fun x ↦ x + 1', 'fun x ↦ x')).toBe('fun x ↦ x + 1')
    expect(matchSpelling('fun x ↦ x', 'f')).toBe('fun x ↦ x')
  })

  test("names that Mathlib's notation joins to a bracket get no space, unless one is typed", () => {
    expect(convert('g\\in SL\\left(2,ℤ\\right)')).toBe('g ∈ SL(2, ℤ)')
    expect(convert('g\\in GL\\,\\left(Fin\\,2\\right)\\,ℝ')).toBe('g ∈ GL (Fin 2) ℝ')
    expect(convert('foo\\left(x+1\\right)')).toBe('foo (x + 1)')
  })

  test('keeps a name joined to its bracket if it always was', () => {
    expect(matchSpelling('Gal (L / K) = f (x)', 'Gal(L/K) = f (y)')).toBe('Gal(L / K) = f (x)')
    expect(matchSpelling('f (x) = f (y)', 'f(x) = f (y)')).toBe('f (x) = f (y)')
  })

  test('keeps the spelling of -> and <->', () => {
    expect(matchSpelling('p → q ↔ r', 'p -> q <-> r')).toBe('p -> q <-> r')
    expect(matchSpelling('p → q', 'p <-> q')).toBe('p → q')
  })
})

test('converts lines that are only part of an expression', () => {
  expect(convert('x+')).toBe('x +')
  expect(convert('\\left(x+\\right.')).toBe('(x +')
  expect(convert('(')).toBe('(')
  expect(convert('b)^2 =', '+')).toBe('b) ^ 2 =')
  expect(convert('- \\: b', 'a')).toBe('- b')
  expect(convert('-b', '+')).toBe('-b')
  expect(convert('\\frac{a}{b}', '*')).toBe('(a / b)')
  expect(convert('')).toBe('')
})

test.each(['\\frac{1}{}', 'x^{}', '\\frac{\\placeholder{}}{2}', '\\sqrt[3]{x}', '\\frac{(a}{b)}', '!x', 'x_{n+1}', '+^2'])(
  'unsupported: %s',
  (latex) => expect(() => convert(latex)).toThrow(),
)

const dir = new URL('./fixtures/', import.meta.url)
test.each(readdirSync(dir).filter((f) => f.endsWith('.lean')))('every line of math survives: %s', (file) => {
  const text = readFileSync(new URL(encodeURIComponent(file), dir), 'utf8').replace(/\r\n/g, '\n')
  const words = (s: string) => tokenize(s).map((t) => t.text).join(' ')
  const different: string[] = []
  const pieces = findPieces(text)
  for (const piece of pieces) {
    const { from, to, latex, expression, place } = piece
    const end = pieces.findLast((p) => p.expression === expression)!.to
    const source = place === 'comment' ? withoutBackticks(text.slice(from, to)) : text.slice(from, to)
    const previous = tokenize(text.slice(expression, from)).at(-1)?.text
    // `2 * -1` is drawn with brackets, so it gets them in Lean too.
    const result = matchSpelling(fromLatex(latex, previous, namesForPiece(text, piece, end)), source).replace(/\* \((-\d+)\)/g, (all, n) =>
      source.includes(`* ${n}`) ? `* ${n}` : all,
    )
    if (words(result) !== words(source)) different.push(`${source}  →  ${result}`)
  }
  expect(different).toEqual([])
})
