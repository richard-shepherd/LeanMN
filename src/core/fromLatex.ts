import { KEYWORDS, UnsupportedError, parseExpr } from './parser.ts'
import { tokenize } from './lexer.ts'
import { HAS_IMAGES, kindOf, withBinders, type Names } from './scope.ts'
import { BINARY, LOGIC, PREC, barsNeedBrackets, bigOpPrec, boxNeedsBrackets, type BigOp, type Box, type IntegralOp, type Levels, type Next, type SetMapOp } from './tree.ts'

/**
 * Converts one line of math, as LaTeX from a MathLive field, to Lean.
 *
 * The line may be only part of an expression, such as `a +` or `(`, so this doesn't build a tree.
 * It works from left to right, adding `*` between neighbours, and brackets where the 2-D layout
 * did the grouping, or Lean needs them for the token that comes next, as in `(n !) - 1`. These have to
 * be the brackets that toLatex leaves out (`boxNeedsBrackets`, `endNeedingBrackets` and `barsNeedBrackets`).
 *
 * `previous` is the Lean token before the line, if the expression started on an earlier one.
 * `names` says which letters are variables, and which names are functions. Those that the line binds itself, as in `∃ a : ℝ,`, are added as it's read.
 * Throws UnsupportedError for anything that has no Lean version yet, including empty boxes.
 */
export function fromLatex(latex: string, previous?: string, names: Names = new Map()): string {
  return new Line(tokens(latex), names, previous).read().text
}

/**
 * Digits are separate tokens, because `\frac12` is a half. A number drawn as `\mathrm{0x1F}` is only its characters, as anywhere else `\mathrm`
 * starts a name. Once it's edited, it may not be a number: `\mathrm{0x}`.
 */
const tokens = (latex: string): string[] => latex.replace(/\\mathrm(?=\{\d)/g, '').match(/\\[a-zA-Z]+|\\[^]|\s+|[^]/gu) ?? []

/** Whether the math ends with a function (declared, or `isLikelyFunction`), or one that's being given its arguments. */
export function endsWithFunction(latex: string, names: Names): boolean {
  try {
    return new Line(tokens(latex), names).endsWithFunction()
  } catch (e) {
    if (e instanceof UnsupportedError) return false
    throw e
  }
}

/** `names`, with those that the math binds itself, such as the `a` of `∃ a : ℝ, at < 0`. If it isn't finished, those before the problem. */
export function namesWithin(latex: string, names: Names): Names {
  const line = new Line(tokens(latex), names)
  try {
    line.read()
  } catch (e) {
    if (!(e instanceof UnsupportedError)) throw e
  }
  return line.allNames
}

/**
 * Which of `items`, the LaTeX of the items in a field's box from left to right, are the plain `d` of a dx, as typed, that ends an
 * integral among them.
 */
export function typedDifferentials(items: string[], names: Names): number[] {
  const parts = items.map(tokens)
  const starts: number[] = []
  let count = 0
  for (const part of parts) {
    starts.push(count)
    count += part.length
  }
  return new Line(parts.flat(), names).typedDifferentials().map((at) => starts.lastIndexOf(at)).filter((i) => i >= 0)
}

/** What's wrong with an integral that only needs more typing starts with this. */
export const INTEGRAL_PROBLEM = 'the integral'

/** Writes relations the way `source` does, so that editing `a <= b` doesn't turn it into `a ≤ b`. */
export function matchSpelling(lean: string, source: string, declared?: Names): string {
  if (source.includes('<=') && !source.includes('≤')) lean = lean.replaceAll('≤', '<=')
  if (source.includes('>=') && !source.includes('≥')) lean = lean.replaceAll('≥', '>=')
  if (source.includes('<->') && !source.includes('↔')) lean = lean.replaceAll('↔', '<->')
  if (/(?<!<)->/.test(source) && !source.includes('→')) lean = lean.replaceAll('→', '->')
  if (source.includes('=>') && !source.includes('↦')) lean = lean.replaceAll('↦', '=>')
  // The type of an integral with limits is drawn at its end, in brackets: d(x : ℝ).
  if (/∫⁻? [^\s(]+ : [^,]* in /.test(source) && !/∫⁻? \([^,]*\) in /.test(source)) lean = lean.replace(/(∫⁻? )\(([^\s()]+ : [^,]*?)\) in /g, '$1$2 in ')
  for (const kind of ['MOD', 'PMOD']) if (source.includes(`[${kind} `) && !source.includes('[ZMOD ')) lean = lean.replaceAll('[ZMOD ', `[${kind} `)
  return keepJoined(lean, source, declared)
}

/** Names that Mathlib's notation joins to a bracket, so that typing `SL(2, ℤ)` mustn't add a space. `GL (Fin 2) ℝ`, with one, is something else. */
const JOINED = /(?<![\p{L}\p{N}_'.])(?:Gal|P?[SG]L|ofNat)$/u

/**
 * Takes out the space between a name and a bracket if `source` never has one there. In `SL(2, ℤ)` and `Gal(L/K)`, the name and the bracket are one
 * symbol, so with a space it's an error, or something else. In what has just been typed as Lean, `f(x)` gets its usual space if `f` is `declared`, as
 * it's then a function.
 */
export function keepJoined(lean: string, source: string, declared?: Names): string {
  const joined = new Map<string, boolean>()
  const names = (text: string) => tokenize(text).flatMap((t, i, all) => (t.kind === 'ident' && all[i + 1]?.text === '(' ? [{ name: t.text, end: t.end, bracket: all[i + 1]!.start }] : []))
  for (const { name, end, bracket } of names(source)) joined.set(name, end === bracket && joined.get(name) !== false && !declared?.has(name))
  for (const { name, end, bracket } of names(lean).reverse()) if (joined.get(name)) lean = lean.slice(0, end) + lean.slice(bracket)
  return lean
}

const OPERATORS: Record<string, string> = {
  '+': '+',
  '-': '-',
  '−': '-',
  '*': '*',
  '\\cdot': '*',
  '\\times': '*',
  '\\ast': '*',
  '/': '/',
  '\\div': '/',
  '\\land': '∧',
  '\\wedge': '∧',
  '∧': '∧',
  '\\lor': '∨',
  '\\vee': '∨',
  '∨': '∨',
  '\\implies': '→',
  '\\Rightarrow': '→',
  '\\to': '→',
  '\\rightarrow': '→',
  '→': '→',
  '\\smul': '•',
  '\\bullet': '•',
  '•': '•',
  '\\circ': '∘',
  '∘': '∘',
  '\\cap': '∩',
  '∩': '∩',
  '\\cup': '∪',
  '∪': '∪',
  '\\setminus': '\\',
  '\\bmod': '%',
  '%': '%',
  '\\%': '%',
  '\\sqcup': '⊔',
  '⊔': '⊔',
  '\\sqcap': '⊓',
  '⊓': '⊓',
  '\\backslash': '\\',
  '\\iff': '↔',
  '\\Leftrightarrow': '↔',
  '\\leftrightarrow': '↔',
  '↔': '↔',
}

/** Words that Lean reserves, so can't be names. The parser leaves these three out too, but as types they can be typed. */
const isReserved = (name: string) => KEYWORDS.has(name) && !['Prop', 'Type', 'Sort'].includes(name)

const LEVELS: Record<string, Levels | undefined> = { ...LOGIC, ...BINARY }

/** The level an operand needs after `last`, which is as in `Line`. */
const levelAfter = (last: string): number =>
  last === 'negative' ? PREC.neg : last === '√' || isTight(last) ? PREC.atom : (LEVELS[last]?.right ?? 0)

/** Symbols that are names in their own right. */
const SYMBOL_NAMES: Record<string, string> = {
  '\\infty': '∞', '∞': '∞', '\\top': '⊤', '⊤': '⊤', '\\bot': '⊥', '⊥': '⊥', '\\emptyset': '∅', '\\varnothing': '∅', '∅': '∅',
}

/** Functions, whose arguments follow with or without a space: `∠ABC` is `∠ A B C`. */
const ANGLES: Record<string, string> = { '\\angle': '∠', '∠': '∠', '\\measuredangle': '∡', '∡': '∡' }

/** `\\coe` and `\\coefn` are our own, for a paler arrow (`paleSymbols.ts`). */
const COES: Record<string, string> = { '\\coe': '↑', '\\uparrow': '↑', '↑': '↑', '\\coefn': '⇑', '\\Uparrow': '⇑', '⇑': '⇑' }
/** Whether `last` is something whose operand comes straight after, and has to be an atom. */
const isTight = (last: string) => last === '#' || last === '↑' || last === '⇑'

const ROUND_OPEN: Record<string, string> = { '\\lfloor': '⌊', '⌊': '⌊', '\\lceil': '⌈', '⌈': '⌈' }
const ROUND_CLOSE: Record<string, string> = { '\\rfloor': '⌋', '⌋': '⌋', '\\rceil': '⌉', '⌉': '⌉' }

/** `|x|` and `‖x‖`, and whether each delimiter is only for opening or closing. */
const DELIMITERS: Record<string, { lean: string; side?: 'open' | 'close' }> = {
  '|': { lean: '|' },
  '\\vert': { lean: '|' },
  '\\lvert': { lean: '|', side: 'open' },
  '\\rvert': { lean: '|', side: 'close' },
  '‖': { lean: '‖' },
  '\\|': { lean: '‖' },
  '\\Vert': { lean: '‖' },
  '\\lVert': { lean: '‖', side: 'open' },
  '\\rVert': { lean: '‖', side: 'close' },
}

const NOT = new Set(['\\neg', '\\lnot', '¬'])
const QUANTIFIERS: Record<string, string> = { '\\forall': '∀', '∀': '∀', '\\exists': '∃', '∃': '∃' }

const RELATIONS: Record<string, string> = {
  '=': '=',
  '\\ne': '≠',
  '\\neq': '≠',
  '≠': '≠',
  '<': '<',
  '\\lt': '<',
  '>': '>',
  '\\gt': '>',
  '\\le': '≤',
  '\\leq': '≤',
  '\\leqslant': '≤',
  '≤': '≤',
  '\\ge': '≥',
  '\\geq': '≥',
  '\\geqslant': '≥',
  '≥': '≥',
  '\\in': '∈',
  '∈': '∈',
  '\\notin': '∉',
  '∉': '∉',
  '\\subseteq': '⊆',
  '⊆': '⊆',
  '\\nsubseteq': '⊈',
  '⊈': '⊈',
  '\\subset': '⊂',
  '⊂': '⊂',
  '\\mid': '∣',
  '∣': '∣',
  '\\equiv': '≡',
  '≡': '≡',
}

/** Between a function's variables and its value. */
const MAPS_TO = new Set(['\\mapsto', '↦'])

const BIG_OPS: Record<string, BigOp> = {
  '\\sum': '∑', '∑': '∑', '\\prod': '∏', '∏': '∏', '\\bigcup': '⋃', '⋃': '⋃', '\\bigcap': '⋂', '⋂': '⋂',
}

const BIG_OPS_PRIMED: Partial<Record<BigOp, BigOp>> = { '∑': "∑'", '∏': "∏'" }

const INTEGRALS: Record<string, IntegralOp> = { '\\int': '∫', '∫': '∫' }
/** The d of a dx, once it can't be a letter: as we draw it, or once it's been typed (`typing.ts`). */
export const DIFFERENTIAL = '\\differentialD'
/** The `⁻` of `∫⁻`. `\\lminus` is our own, for a paler one (`paleSymbols.ts`). */
const isLebesgue = (above: string[]) => /^([-−]|\\lminus)$/.test(above.join('').trim())

const LETTERS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', vartheta: 'θ', iota: 'ι', kappa: 'κ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ',
  sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Xi: 'Ξ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', reals: 'ℝ', naturals: 'ℕ', integers: 'ℤ', rationals: 'ℚ', complexes: 'ℂ',
}

/** Other letters that can be in Lean's names, which MathLive also writes as commands. They aren't in the list of symbols. */
const OTHER_LETTERS: Record<string, string> = {
  varrho: 'ϱ', varpi: 'ϖ', varsigma: 'ς', varkappa: 'ϰ', digamma: 'ϝ', ell: 'ℓ', hbar: 'ℏ', aleph: 'ℵ', beth: 'ℶ', gimel: 'ℷ', daleth: 'ℸ',
  Im: 'ℑ', Re: 'ℜ', wp: '℘', mho: '℧', imath: 'ı', eth: 'ð',
}

/**
 * The letters MathLive writes as a command that we give to another: `\\phi` is φ when typed, as in Lean, but is what MathLive
 * writes for ϕ. So toLatex draws these four as `\\mathit{ϕ}`, and in a name's own font the command means exactly this letter.
 */
const EXACT_LETTERS: Record<string, string> = { phi: 'ϕ', epsilon: 'ϵ', vartheta: 'ϑ', Upsilon: 'ϒ' }
export const AMBIGUOUS_LETTERS = new Set(Object.values(EXACT_LETTERS))

const letterOf = (token: string, isExact = false): string =>
  token.startsWith('\\') ? ((isExact && EXACT_LETTERS[token.slice(1)]) || (LETTERS[token.slice(1)] ?? OTHER_LETTERS[token.slice(1)] ?? '')) : token

/**
 * The commands that have a Lean version, without their backslashes, and what each gives. For the list shown while
 * one is typed, so not those that only change how letters look, such as `\mathrm`.
 */
export const SYMBOLS: ReadonlyMap<string, string> = new Map([
  ...[OPERATORS, SYMBOL_NAMES, QUANTIFIERS, RELATIONS, BIG_OPS, INTEGRALS, ANGLES, COES, ROUND_OPEN, ROUND_CLOSE]
    .flatMap((table) => Object.entries(table))
    .concat(Object.entries(DELIMITERS).map(([command, { lean }]) => [command, lean]))
    .concat([...NOT].map((command) => [command, '¬']))
    .filter(([command]) => /^\\[a-zA-Z]+$/.test(command))
    .map(([command, lean]) => [command.slice(1), lean] as const),
  ...Object.entries(LETTERS),
  ['mapsto', '↦'], ['frac', 'a / b'], ['sqrt', '√'], ['pmod', '[ZMOD n]'],
  ['langle', '⟨'], ['rangle', '⟩'], ['lbrace', '{'], ['rbrace', '}'],
])

/** Other commands that can be typed, which aren't in the list. */
export const FIELD_COMMANDS: readonly string[] = [
  ...Object.keys(OTHER_LETTERS), 'complement', 'dfrac', 'tfrac', 'lparen', 'rparen', 'mathrm', 'operatorname', 'mathit', 'mathbb', 'left', 'right', 'quad',
]

/** Every symbol between two operands, as LaTeX. */
export const OPERATOR_LATEX: ReadonlySet<string> = new Set([...Object.keys(OPERATORS), ...Object.keys(RELATIONS), ...MAPS_TO])

/** Whether a name that isn't declared is taken for a function, which needs no space before a bracket: those of two letters or more, such as `sin`. */
const isLikelyFunction = (name: string) => /\p{L}{2}/u.test(name)

const NAME_COMMANDS = new Set(['\\mathrm', '\\operatorname', '\\mathit', '\\mathbb'])
/** Spacing that has no meaning. `\,` isn't here: it separates a function from its arguments. */
const SPACES = new Set(['\\:', '\\;', '\\!', '\\ ', '~', '\\quad'])

interface Lean {
  text: string
  /** How tightly the text holds together, as in precOf. */
  prec: number
  /** How the text ends, if that may need brackets. */
  ending?: Ending
  /** The integral that the text ends with, if any, which would take in more. */
  integral?: { length: number; hasMeasure: boolean }
}

/** The dx that ends an integral, by the positions of its tokens. */
interface Differential {
  /** Its d, and whether that's still a plain letter. */
  at: number
  isTyped: boolean
  /** The variable, and its type if that's here too, as in d(x : ℝ). */
  name: string
  type?: string[]
  /** For dμ(x). */
  measure?: string
  end: number
}

/** The last `length` characters of some Lean: `n !` or `|x|`, with any brackets around it (see `endNeedingBrackets`). */
interface Ending {
  length: number
  kind: 'factorial' | 'bars'
}

/** Part of the text that may turn out to need brackets, once the operator after it is known. */
interface Part {
  start: number
  /** The `prec` of the line before this part. */
  before: number
}

interface NamePart {
  text: string
  power: string[] | null
}

/** Whether a token can carry on a name that's already started. */
const isNameStart = (token = '') =>
  NAME_COMMANDS.has(token) || /^[\p{L}]$/u.test(letterOf(token))

/** `s^{\\complement}`, which is `sᶜ`, or `s^{\\complement\\complement}`. */
const isComplement = (power: string[]) => {
  const parts = power.filter((t) => t.trim() !== '')
  return parts.length > 0 && parts.every((t) => t === '\\complement' || t === '∁')
}

/** `x^{-1}`, which is `x⁻¹`. `x ^ (-1)` is drawn with its brackets. */
const isInverse = (power: string[]) => /^[-−]1$/.test(power.map((t) => t.trim()).join(''))

const complementText = (power: string[]) => 'ᶜ'.repeat(power.filter((t) => t.trim() !== '').length)

const bracketed = ({ text, prec }: Lean, minPrec: number) => (prec < minPrec ? `(${text})` : text)

class Line {
  private readonly tokens: string[]
  /** The names that can be used here. A bracket's own end with it. */
  private names: Names
  /** The same, with those whose bracket has closed. */
  allNames: Names
  private pos = 0
  private text = ''
  private prec: number = PREC.atom
  /** What came just before: a complete operand, a minus sign, or some other operator (if any). */
  private last: string
  /**
   * Whether what came just before can be applied to an argument. Any name can be, if there's a
   * space between them, unless it's known to be a number. A function (declared, or `isLikelyFunction`) only needs a bracket.
   */
  private callable: 'no' | 'with a space' | 'yes' = 'no'
  private space = false
  /** The last operand, and how tightly it holds together. For `f x`, that's all of it. */
  private current: Part & { prec: number } = { start: 0, before: PREC.atom, prec: PREC.atom }
  /** The product so far, as in `s ∩ t`, and whether it has an operator yet. */
  private product: (Part & { isJoined: boolean; /** Whether it has an operator that was typed, as in `a * b`, not only `ab`. */ isWritten?: boolean }) | null = null
  /** The last atom, such as the `x` of `f x`, whether it's a function's argument, and the lowest level that could stand there. */
  private atom: { start: number; isArgument: boolean; min: number } = { start: 0, isArgument: false, min: 0 }
  /** An ending that may need brackets. It only counts while it ends the text. */
  private ending: { start: number; end: number; kind: Ending['kind'] } | null = null
  /** An integral that would take in what comes next, with any brackets it has. As for `ending`. */
  private integralEnd: { start: number; end: number; hasMeasure: boolean } | null = null
  /** `current` and `product` as they were at each open bracket, and where the bracket is. */
  private readonly outside: { current: Line['current']; product: Line['product']; start: number; min: number; names: Names }[] = []
  /** The open brackets. For each, whether it holds a function's argument. */
  private readonly open: boolean[] = []
  /** What closes each open bracket: `)`, `}`, `|` or `‖`. */
  private readonly closers: string[] = []
  /** For each open bracket, whether it's a set whose `|` has come, as in `{x | p x}`. */
  private readonly separated: boolean[] = []
  /** Whether a delimiter comes after `\\left` or `\\right`. */
  private side: 'open' | 'close' | undefined
  private isBalanced = true
  /**
   * For each `∀` or `∃`, until its comma, or function, until its `↦`: the bracket depth there, and whether a bound has started,
   * as in `∀ x > 2n`. Before one, names next to each other are separate names, not a product.
   * A type can have its own, as in `∀ f : ∀ i, α i, p f`.
   */
  private readonly quantifiers: { depth: number; /** Where its names start in the text. */ start: number; isBound: boolean; isFunction?: boolean; /** The bracket depth where a `:` has come, as in `∀ (h : a = 2n)` or `∀ i : Fin(2n)`. What follows is a type. */ typed?: number }[] = []

  /** Whether what's next is one of the names after a `∀` or `∃`, which only have spaces between them. */
  private get isInNames() {
    const { binders } = this
    return binders !== undefined && !binders.isBound && !(binders.typed !== undefined && this.open.length >= binders.typed)
  }

  /** The innermost `∀` or `∃` whose comma hasn't come yet. */
  private get binders() {
    return this.quantifiers.at(-1)
  }

  private endBinders() {
    this.bind(this.quantifiers.pop()!.start)
  }

  /** Adds the names declared in the text from `start`. */
  private bind(start: number) {
    const binders = this.text.slice(start)
    this.names = withBinders(this.names, binders)
    this.allNames = withBinders(this.allNames, binders)
  }

  constructor(tokens: string[], names: Names, previous = '') {
    this.tokens = tokens
    this.names = names
    this.allNames = names
    this.last = /[\p{L}\p{N}_')]$/u.test(previous) ? 'operand' : previous
  }

  read(): Lean {
    while (this.pos < this.tokens.length) this.item(this.tokens[this.pos++]!)
    if (this.last === '#' && this.text.trimEnd().includes(' ')) throw new UnsupportedError("no Lean version of '#' after a value")
    this.text = this.text.trimEnd()
    const ending = this.currentEnding()
    const integral = this.currentIntegral()
    return {
      text: this.text,
      prec: this.prec,
      ...(ending && { ending: { length: this.text.length - ending.start, kind: ending.kind } }),
      ...(integral && { integral: { length: this.text.length - integral.start, hasMeasure: integral.hasMeasure } }),
    }
  }

  endsWithFunction(): boolean {
    this.read()
    return this.callable === 'yes'
  }

  private item(token: string) {
    if (this.startsFunction()) {
      this.prefix('fun ', 0)
      this.quantifiers.push({ depth: this.open.length, start: this.text.length, isBound: false, isFunction: true })
    }
    if (this.last === 'operand' && this.text && this.isBeforeSet(this.pos - 1)) this.setMap(token === '^' ? "⁻¹'" : "''")
    else if (token === '\\,') this.space = true
    else if (/^\s/.test(token) || SPACES.has(token)) return
    else if (token === '{') {
      this.pos--
      const contents = this.argument()
      this.tokens.splice(this.pos, 0, ...contents)
    } else if (token === '\\left' || token === '\\right') {
      if (this.peek() === '.') this.pos++
      else this.side = token === '\\left' ? 'open' : 'close'
    } else if (token === '(' || token === '\\lparen') this.openBracket('(', ')')
    else if (token === ')' || token === '\\rparen') this.closeBracket(')')
    else if (token in ROUND_OPEN) this.openBracket(ROUND_OPEN[token]!, ROUND_OPEN[token] === '⌊' ? '⌋' : '⌉')
    else if (token in ROUND_CLOSE) this.closeBracket(ROUND_CLOSE[token]!, this.plusOfRound())
    else if (token === '\\langle') this.openBracket('⟨', '⟩')
    else if (token === '\\rangle') this.closeBracket('⟩')
    else if (token === '!' && this.last === 'operand') {
      // As drawn, it's of the whole of a fraction or a power. For `f x!`, that isn't clear, so it's left as it is.
      if (this.current.prec < PREC.app || this.text.startsWith('√', this.current.start)) {
        this.addBrackets(this.current)
        this.atom = { ...this.atom, start: this.current.start, isArgument: false }
      }
      this.bracketEnding()
      // `n!` would be a name.
      const isSpaced = /[\p{L}\p{N}_'!?]$/u.test(this.text)
      this.text += isSpaced ? ' !' : '!'
      if (isSpaced) this.endsWith('factorial', this.atom.start)
      // Another argument can still follow `f n!`.
      this.callable = this.atom.isArgument ? 'with a space' : 'no'
      this.powersOfAtom()
    } else if (token === '\\#') {
      if (this.last === 'operand' && this.text) this.operator('*')
      this.startProduct()
      this.current = { start: this.text.length, before: this.prec, prec: PREC.prefix }
      this.text += '#'
      this.lower(PREC.prefix)
      this.last = '#'
      this.space = false
      this.callable = 'no'
    } else if (token in COES) {
      const isArgument = this.beforeOperand()
      this.atom = { start: this.text.length, isArgument, min: PREC.atom }
      this.last = COES[token]!
      this.text += this.last
      this.callable = 'no'
    } else if (token in ANGLES) this.operand({ text: ANGLES[token]!, prec: PREC.atom }, 'yes')
    else if (token === '\\{' || token === '\\lbrace') this.openBracket('{', '}')
    else if (token === '\\}' || token === '\\rbrace') this.closeBracket('}')
    // The first `∣` in a set is the one in `{x | p x}`.
    else if (token === '\\mid' && this.closers.at(-1) === '}' && !this.separated.at(-1) && this.binders?.depth !== this.open.length) {
      this.separated[this.separated.length - 1] = true
      // Not `{2n | n ∈ s}`, whose names come later.
      const start = this.outside.at(-1)!.start + 1
      if (/^\s*[\p{L}_][\p{L}\p{N}_'₀-₉]*\s*([:∈<>≤≥≠]|$)/u.test(this.text.slice(start))) this.bind(start)
      this.operator('|')
    } else if (token in DELIMITERS) this.delimiter(DELIMITERS[token]!)
    else if (token in BIG_OPS) this.bigOp(BIG_OPS[token]!)
    else if (token in INTEGRALS) this.integral()
    else if (token === '\\pmod') {
      // `a ≡ b [ZMOD n]`. matchSpelling makes it MOD or PMOD if the source had that.
      this.text = `${this.text.trimEnd()} [ZMOD ${this.box().text}]`
      this.last = 'operand'
      this.space = false
      this.callable = 'no'
    }
    // `(f x).symm`.
    else if (token === '.' && this.last === 'operand' && /[)}|‖]$/.test(this.text) && isNameStart(this.peek())) this.field()
    // `h.1`, or `(f x).2`. For a number, it's a dot for multiplication.
    else if (token === '.' && /^\d$/.test(this.peek() ?? '') && this.canHaveParts()) {
      this.text += `.${this.tokens[this.pos++]}`
      while (/^\d$/.test(this.peek() ?? '')) this.text += this.tokens[this.pos++]
      this.callable = 'with a space'
    }
    else if (token in SYMBOL_NAMES) this.operandWithPower({ text: SYMBOL_NAMES[token]!, prec: PREC.atom })
    else if (token === '\\sqrt') {
      if (this.peek() === '[') throw new UnsupportedError('no Lean version of roots other than √')
      const root = this.group('root')
      this.operandWithPower({ ...root, text: `√${root.text}`, prec: PREC.prefix })
    }
    else if (token === '\\frac' || token === '\\dfrac' || token === '\\tfrac') {
      const top = this.group('top')
      const bottom = this.group('bottom')
      const fraction = { ...bottom, text: `${top.text} / ${bottom.text}`, prec: PREC.mul }
      this.operandWithPower(fraction)
    } else if (token in OPERATORS) {
      this.operator(OPERATORS[token]!)
      if (this.product) this.product.isWritten = true
    }
    else if (token in RELATIONS) {
      if (RELATIONS[token] === '≥' && this.nonnegative()) return
      if (this.binders?.depth === this.open.length) this.binders.isBound = true
      this.operator(RELATIONS[token]!)
    } else if (MAPS_TO.has(token)) {
      if (!this.isAtFunction()) throw new UnsupportedError(`no variable before '↦'`)
      this.text = `${this.text.trimEnd()} ↦ `
      this.endBinders()
      this.product = null
      this.last = '↦'
      this.space = false
      this.callable = 'no'
    } else if (NOT.has(token)) this.prefix('¬', PREC.not)
    else if (token in QUANTIFIERS) {
      let symbol = QUANTIFIERS[token]!
      this.skipSpaces()
      if (symbol === '∃' && this.peek() === '!') {
        this.pos++
        symbol = '∃!'
      }
      this.prefix(`${symbol} `, 0)
      this.quantifiers.push({ depth: this.open.length, start: this.text.length, isBound: false })
    } else if (token === ':' && (this.binders || this.open.length > 0)) {
      if (this.binders && this.open.length >= this.binders.depth) this.binders.typed ??= this.open.length
      this.operator(':')
    }
    // In brackets, as in `(a, b)`, `{a, b}` or `⟨a, b⟩`, unless they hold a `∀` whose comma this is.
    else if ((token === ',' || token === '{,}') && this.open.length > (this.binders?.depth ?? -1) && /^[)}⟩]$/.test(this.closers.at(-1) ?? '')) {
      this.text = `${this.text.trimEnd()}, `
      this.product = null
      this.last = ','
      this.space = false
      this.callable = 'no'
    } else if ((token === ',' || token === '{,}') && this.binders?.depth === this.open.length) {
      this.text = `${this.text.trimEnd()}, `
      this.endBinders()
      this.product = null
      this.last = ','
      this.space = false
      this.callable = 'no'
    }
    else if (/^\d$/.test(token)) {
      const digits = token === '0' ? this.digitsInBase() : null
      let text = token + (digits ?? '')
      while (digits === null && (/^\d$/.test(this.peek() ?? '') || (this.peek() === '.' && /^\d$/.test(this.tokens[this.pos + 1] ?? '')))) {
        text += this.tokens[this.pos++]
      }
      this.operandWithPower({ text, prec: PREC.atom })
    } else if (token === '\\_') this.operandWithPower({ text: '_', prec: PREC.atom })
    // Not a decimal point, so it's a dot for multiplication, as in `2.(x + 1)`.
    else if (token === '.' && this.last === 'operand') this.operator('*')
    else this.name(token)
  }

  /**
   * The rest of a number such as `0x1F`, `0b101` or `0o17`, after its 0, or null if it isn't one: `0x` alone is 0 · x. Lean never takes these
   * for products, even if `x1` is a variable. All the digits after `0b` and `0o` count, so that Lean reports the 2 of `0b12`.
   */
  private digitsInBase(): string | null {
    const base = this.peek() ?? ''
    const [first, digit] = /^x$/i.test(base) ? [/^[\da-f]$/i, /^[\da-f]$/i] : /^b$/i.test(base) ? [/^[01]$/, /^\d$/] : /^o$/i.test(base) ? [/^[0-7]$/, /^\d$/] : []
    let at = this.pos + 1
    if (!first || !digit || !first.test(this.tokens[at] ?? '')) return null
    let text = base
    while (at < this.tokens.length) {
      if (digit.test(this.tokens[at]!)) text += this.tokens[at++]
      else {
        // What was drawn before a digit was typed in the middle: `\\mathrm{0x1}2\\mathrm{FF}`.
        const start = this.tokens[at] === '\\mathrm' ? at + 1 : at
        const end = this.tokens[start] === '{' ? this.tokens.indexOf('}', start) : -1
        const rest = this.tokens.slice(start + 1, Math.max(end, 0))
        if (rest.length === 0 || !rest.every((token) => digit.test(token))) break
        text += rest.join('')
        at = end + 1
      }
    }
    this.pos = at
    return text
  }

  /** Whether this is among a function's variables, outside any brackets of theirs. */
  private isAtFunction = () => this.binders?.isFunction === true && this.binders.depth === this.open.length

  /**
   * Whether the token just read is the first of the variables before a `↦`, as in `x\\,y \\mapsto x`, `x : T \\mapsto x` or
   * `(x : T) \\mapsto x`. Nothing before them shows that they're coming, as the word `fun` isn't drawn.
   */
  private startsFunction(): boolean {
    const { tokens } = this
    if ((this.last === 'operand' && this.text) || this.last === 'fun' || this.isInNames || this.isAtFunction() || !tokens.some((t) => MAPS_TO.has(t))) return false
    let at = this.pos - 1
    const isSpace = (token: string) => token.trim() === '' || token === '\\,' || SPACES.has(token)
    if (isSpace(tokens[at]!)) return false
    /** Goes past `{…}` or a single token. */
    const skipArgument = () => {
      let depth = 0
      do {
        if (tokens[at] === '{') depth++
        else if (tokens[at] === '}') depth--
        at++
      } while (depth > 0 && at < tokens.length)
    }
    let hasName = false
    while (at < tokens.length) {
      const token = tokens[at]!
      if (MAPS_TO.has(token)) return hasName
      if (isSpace(token) || token === '\\left' || token === '\\right') at++
      else if (token === ':') {
        // The type is whatever there is up to the `↦`. A comma can only be a `∀`'s.
        let commas = 0
        for (let depth = 0; hasName && at < tokens.length; at++) {
          const part = tokens[at]!
          if (depth === 0 && part in QUANTIFIERS) commas++
          if (part === '(') depth++
          else if (part === ')' && --depth < 0) return false
          else if (depth === 0 && MAPS_TO.has(part)) return true
          else if (depth === 0 && part === ',' && --commas < 0) return false
        }
        return false
      } else if (token === '(') {
        let hasType = false
        for (let depth = 0; at < tokens.length; at++) {
          if (tokens[at] === '(') depth++
          else if (tokens[at] === ')' && --depth === 0) break
          else if (tokens[at] === ':' && depth === 1) hasType = true
          else if (MAPS_TO.has(tokens[at]!) && !hasType) return false
        }
        if (!hasType) return false
        hasName = true
        at++
      } else if (NAME_COMMANDS.has(token)) {
        hasName = true
        at++
        skipArgument()
      } else if (isNameStart(token) || token === '\\_') {
        hasName = true
        at++
      } else if (hasName && (/^\d$/.test(token) || token === "'")) at++
      else if (hasName && (token === '_' || (token === '^' && /\\(double)?prime/.test(tokens.slice(at + 1, at + 3).join(''))))) {
        at++
        skipArgument()
      } else return false
    }
    return false
  }

  /**
   * Reads letters that are next to each other. They're a product if they're all variables, as in
   * `ab`. Otherwise they're one name, as in Lean.
   */
  private name(first: string) {
    const isSpaced = this.space
    const parts = [this.namePart(first)]
    let text = parts[0]!.text
    while (!parts.at(-1)!.power) {
      this.skipSpaces()
      if (this.peek() === '.' && isNameStart(this.tokens[this.pos + 1])) {
        this.pos++
        text += '.'
      } else if (!isNameStart(this.peek())) break
      const part = this.namePart(this.tokens[this.pos++]!)
      parts.push(part)
      text += part.text
    }
    const isDeclared = (name: string) => (kindOf(this.names, name) ?? 'proof') !== 'proof'
    const isVariable = ({ text }: NamePart) => isDeclared(text)
    // `mx` may be a name of its own, next to `m` and `x`. So may a hypothesis `hx`, where one could come: `f hx` or `⟨x, hx⟩`.
    const isHypothesis = this.names.has(text) && (this.isBeforeArgument() || this.last === ',' || this.text.endsWith('⟨'))
    // `x.y` is a part of `x`, as in Lean, whatever `y` is. And `map g p` is a function's name with its arguments, whatever `m`, `a` and
    // `p` are, but not in `3abc d`, where a name couldn't be.
    const isCalled = /^[a-zA-Z]{3,}$/.test(text) && this.isArgumentNext() && (this.last !== 'operand' || isSpaced)
    const isProduct = parts.length > 1 && !text.includes('.') && parts.every(isVariable) && !isDeclared(text) && !isHypothesis && !isCalled
    if (!isProduct && isReserved(text)) throw new UnsupportedError(`'${text}' can't be in math`)
    const isAngle = this.isAfterAngle()
    for (const { text: name, power } of isProduct ? parts : [{ text, power: parts.at(-1)!.power }]) {
      if (isAngle) this.space = true
      const atom = { text: name, prec: PREC.atom }
      if (power) this.operandWithPower(atom, power)
      else {
        const kind = kindOf(this.names, name) ?? (isLikelyFunction(name) ? 'function' : 'unknown')
        this.operand(atom, kind === 'function' ? 'yes' : kind === 'value' ? 'no' : 'with a space')
      }
    }
  }

  /** Whether a space comes next, and then something that can be an argument. */
  private isArgumentNext(): boolean {
    const [space, next = '', bracket = ''] = this.tokens.slice(this.pos).filter((token) => token.trim() !== '')
    if (space !== '\\,') return false
    const start = next === '\\left' ? bracket : next
    return isNameStart(start) || /^(\d|\(|\\(lparen|langle|lbrace|\{|_|sqrt))$/.test(start) || start in SYMBOL_NAMES || start in COES || start in ROUND_OPEN
  }

  /** A letter or an upright name, with the digits, subscript and primes that belong to it. */
  private namePart(token: string): NamePart {
    let text: string
    if (NAME_COMMANDS.has(token)) {
      let parts = this.argument()
      if (token === '\\mathit') {
        // Letters typed after `\\mathit{ϕ}` join it, but it's still a letter by itself.
        const rest = parts.slice(1).flatMap((part) => (/^[\\\p{L}]/u.test(part) ? ['\\mathit', '{', part, '}'] : [part]))
        this.tokens.splice(this.pos, 0, ...rest)
        parts = parts.slice(0, 1)
      }
      // MathLive writes the prime of `N'aux` as a power.
      parts = parts.join('').replace(/\^(\{\s*\\prime\s*\}|\\prime\s*)/g, "'").match(/\\[a-zA-Z]+|\\[^]|\s+|[^]/gu) ?? []
      // `\\mathrm{h\\alpha b}` is `hαb`: the space only ends the command.
      text = parts.map((part) => (part === '\\_' ? '_' : /^\\[a-zA-Z]/.test(part) ? letterOf(part, true) || part : part.trim())).join('')
      if (token === '\\mathbb') text = LETTERS[text] ?? ''
    } else if (token === '\\placeholder') throw new UnsupportedError('empty box')
    else text = letterOf(token)
    if (!/^[\p{L}_][\p{L}\p{N}_'.!?]*$/u.test(text)) throw new UnsupportedError(`no Lean version of '${token}'`)

    if ((text === 'ℕ' || text === 'ℚ') && (this.peek() === '\\infty' || this.peek() === '∞')) {
      this.pos++
      text += '∞'
      this.skipSpaces()
      if (text === 'ℕ∞' && (this.peek() === 'ω' || this.peek() === '\\omega')) {
        this.pos++
        text += 'ω'
      }
    }
    while (/^\d$/.test(this.peek() ?? '')) text += this.tokens[this.pos++]
    this.skipSpaces()
    if (this.peek() === '_') {
      this.pos++
      // The ₁ of `h_pos₁` becomes `\\_{1}` in MathLive. A typed `_1` has no braces after the `\\_`.
      const subscript = this.argument().join('').replace(/\\_\{(\d)\}/g, (_, d) => String.fromCharCode(0x2080 + Number(d))).replace(/[{}\s]/g, '').replaceAll('\\_', '_')
      if (!subscript) throw new UnsupportedError('empty box')
      if ((text === 'ℝ' || text === 'ℚ') && (subscript === '\\ge0' || subscript === '≥0')) text += '≥0'
      else if (/^\d+$/.test(subscript)) text += subscript.replace(/\d/g, (d) => String.fromCharCode(0x2080 + Number(d)))
      // Typing the name `h_pos` gives a subscript.
      else if (/^[\p{L}\p{N}_']+$/u.test(subscript)) text += `_${subscript}`
      else throw new UnsupportedError('only numbers and names can be subscripts')
    }
    // MathLive may write a prime as a superscript.
    let power = this.power()
    if (text.endsWith('≥0') && (power?.join('') === '\\infty' || power?.join('') === '∞')) {
      text += '∞'
      power = null
    }
    if (power?.length === 0) throw new UnsupportedError('empty box')
    while (power?.[0] === '\\prime' || power?.[0] === '\\doubleprime') {
      text += power.shift() === '\\prime' ? "'" : "''"
      while (power[0]?.trim() === '') power.shift()
      // Each prime of `x''` can be a power of its own.
      if (power.length === 0) power = this.power()
    }
    while (this.peek() === "'") {
      this.pos++
      text += "'"
    }
    // After `'` written as a character, the power is still to come.
    return { text, power: power?.length ? power : this.power() }
  }

  private peek = (): string | undefined => this.tokens[this.pos]

  private skipSpaces() {
    while (this.peek()?.trim() === '') this.pos++
  }

  /** The contents of the next `{…}`, or the next token if there aren't any braces. */
  private argument(): string[] {
    this.skipSpaces()
    const start = this.pos
    let depth = 0
    do {
      const token = this.tokens[this.pos++]
      if (token === undefined) throw new UnsupportedError('empty box')
      if (token === '{') depth++
      else if (token === '}') depth--
    } while (depth > 0)
    return this.tokens[start] === '{' ? this.tokens.slice(start + 1, this.pos - 1) : [this.tokens[start]!]
  }

  private box = (): Lean => this.convertBox(this.argument())

  /** The contents of a superscript, if there's one next. */
  private power(): string[] | null {
    let next = this.pos
    while (this.tokens[next]?.trim() === '' || this.tokens[next] === '\\,') next++
    if (this.tokens[next] !== '^') return null
    // `f '' s` is Mathlib's image of a set, not the name `f''`.
    const isSpaced = this.tokens.slice(this.pos, next).includes('\\,')
    if (isSpaced && /\\(double)?prime/.test(this.tokens.slice(next + 1, next + 3).join(''))) throw new UnsupportedError("no Lean version of ''' after a space")
    const start = this.pos
    this.pos = next + 1
    const power = this.argument()
    // `f^{-1}[s]` is `f ⁻¹' s`, which `item` deals with.
    if (isInverse(power) && this.isSetNext()) {
      this.pos = start
      return null
    }
    return power
  }

  /** After a function's argument, a power is of the whole application, as in Lean: `f x ^ 2` is `(f x) ^ 2`, and is then drawn so. */
  private operandWithPower(base: Lean, power = this.power()) {
    if (!power) this.operand(base)
    // `#s^{-1}` is `(#s)⁻¹`, as `#s ^ 2` is `(#s) ^ 2`.
    else if (isTight(this.last) && isInverse(power)) {
      this.operand(base)
      this.addPower(power)
    }
    // `f ↑n ^ 2` is `(f ↑n) ^ 2`.
    else if (!this.isBeforeArgument() && !this.isAfterCoe()) this.operand(this.raise(base, power))
    else {
      let argument = base
      for (; power && isComplement(power); power = this.power()) argument = this.raise(argument, power)
      this.operand(argument)
      if (power) this.addPower(power)
    }
  }

  /** Whether an operand that comes now, other than a bracket, is a function's argument. */
  private isBeforeArgument = () => this.last === 'operand' && this.callable !== 'no' && (this.space || this.isAfterAngle()) && this.text !== '' && !this.isInNames

  private isAfterAngle = () => this.last === 'operand' && /[∠∡]$/.test(this.text)
  private isAfterCoe = () => this.last === '↑' || this.last === '⇑'

  /** Whether `at` is the start of `[s]` or `^{-1}[s]`, for what a function does to a set. */
  private isBeforeSet(at: number): boolean {
    const pos = this.pos
    try {
      this.pos = at
      if (this.peek() === '^') {
        this.pos++
        if (!isInverse(this.argument())) return false
      }
      return this.isSetNext()
    } catch (e) {
      if (e instanceof UnsupportedError) return false
      throw e
    } finally {
      this.pos = pos
    }
  }

  private isSetNext(): boolean {
    const [next = '', bracket = ''] = this.tokens.slice(this.pos).filter((token) => token.trim() !== '')
    return /^(\[|\\lbrack)$/.test(next === '\\left' ? bracket : next)
  }

  /** `f[s]`, which is `f '' s`, or `f^{-1}[s]`, which is `f ⁻¹' s`. The square brackets are drawn, but aren't in the Lean. */
  private setMap(op: SetMapOp) {
    // It's of what's just before it, `(f x)[s]` having brackets of its own.
    while (!/^(\[|\\lbrack)$/.test(this.tokens[this.pos - 1]!)) this.pos++
    const start = this.pos
    for (let depth = 1; depth > 0; this.pos++) {
      const token = this.peek()
      if (token === undefined) throw new UnsupportedError('unmatched bracket')
      if (token === '[' || token === '\\lbrack') depth++
      else if (token === ']' || token === '\\rbrack') depth--
    }
    const inside = this.tokens.slice(start, this.pos - 1)
    if (inside.at(-1) === '\\right') inside.pop()
    if (inside.every((token) => token.trim() === '')) throw new UnsupportedError('empty box')
    const set = this.group('image', inside)
    const { isArgument, min } = this.atom
    if (!isArgument && this.current.prec < BINARY[op].left) this.addBrackets(this.current)
    // `(n !)[s]` is drawn with its brackets, unlike `(n !) - 1`.
    else if (!this.text.endsWith(')')) this.bracketEnding()
    const isInside = isArgument || min > BINARY[op].self
    const at = isArgument || isInside ? this.atom.start : this.current.start
    const base = this.text.slice(at)
    // `ℤ[X]` is polynomials, and `a[0]` an item of a list.
    if (this.names.get(base) !== 'function' && !base.includes('∘') && !this.names.has(HAS_IMAGES)) throw new UnsupportedError(`no Lean version of '[' after '${base}'`)
    const image = `${base} ${op} ${set.text}`
    this.text = this.text.slice(0, at) + (isInside ? `(${image})` : image)
    if (!isInside && set.ending) this.endsWith(set.ending.kind, this.text.length - set.ending.length)
    this.atom = { start: at, isArgument, min }
    this.last = 'operand'
    this.space = false
    this.callable = isArgument ? 'with a space' : 'no'
    if (!isInside) this.raised()
    const power = this.power()
    if (!power) return
    if (!isInside) this.addBrackets(this.current)
    if (isComplement(power)) {
      this.complement(power)
      this.powersOfAtom()
    } else this.addPower(power)
  }

  private lower(prec: number) {
    if (this.open.length === 0) this.prec = Math.min(this.prec, prec)
  }

  /** Puts brackets around the end of the text, from where `part` starts. */
  private addBrackets({ start, before }: Part) {
    this.text = `${this.text.slice(0, start)}(${this.text.slice(start).trimEnd()})`
    if (this.open.length === 0) this.prec = before
    this.current = { start, before, prec: PREC.atom }
  }

  /** Notes that the text now ends with something that may need brackets, from `start`. */
  private endsWith(kind: Ending['kind'], start: number) {
    this.ending = { start, end: this.text.length, kind }
  }

  private currentEnding = () => (this.ending?.end === this.text.trimEnd().length ? this.ending : null)

  private currentIntegral = () => (this.integralEnd?.end === this.text.trimEnd().length ? this.integralEnd : null)

  /** Puts brackets around how the text ends, if it needs them before what's about to come. */
  private bracketEnding(next: Next = 'token') {
    const integral = this.currentIntegral()
    if (integral && next !== '|') {
      const isBare = this.text[integral.start] === '∫'
      // Before `+` and `-`, its brackets aren't drawn, so any that were typed get a second pair (`endNeedingBrackets`). With a measure, it needs none there.
      if (next === '+' || next === '-' ? !integral.hasMeasure : isBare) {
        this.text = `${this.text.slice(0, integral.start)}(${this.text.slice(integral.start).trimEnd()})`
        this.integralEnd = null
        return
      }
    }
    const ending = this.currentEnding()
    if (!ending || next === '+' || (ending.kind === 'bars' && next !== '|')) return
    this.text = `${this.text.slice(0, ending.start)}(${this.text.slice(ending.start).trimEnd()})`
    this.ending = null
  }

  private startProduct() {
    this.product ??= { start: this.text.length, before: this.prec, isJoined: false }
  }

  /** Deals with whatever is needed before an operand. Returns whether it's a function's argument. */
  private beforeOperand(isBracket = false): boolean {
    const isArgument =
      this.isAfterCoe() ? this.atom.isArgument : this.last === 'operand' && this.callable !== 'no' && (this.space || this.isAfterAngle() || (isBracket && this.callable === 'yes'))
    this.space = false
    // At the start of a line, an operand that follows another is left for the parser to judge.
    if (this.last === 'operand' && this.text) {
      if (this.isInNames) this.text += ' '
      else if (isArgument) {
        if (this.atom.isArgument) this.bracketEnding()
        this.text += ' '
        this.lower(PREC.app)
      } else this.operator('*')
    }
    this.startProduct()
    if (isArgument) this.current.prec = Math.min(this.current.prec, PREC.app)
    else if (!isTight(this.last)) this.current = { start: this.text.length, before: this.prec, prec: PREC.atom }
    return isArgument
  }

  private operand(value: Lean, callable: 'no' | 'with a space' | 'yes' = 'no') {
    const isArgument = this.beforeOperand()
    // `#n ^ 2` is `(#n) ^ 2`.
    const isPowerOfCard = this.last === '#' && value.prec === PREC.pow
    const minPrec = isPowerOfCard ? 0 : isArgument ? PREC.atom : levelAfter(this.last)
    const prec = value.prec < minPrec ? PREC.atom : value.prec
    this.lower(prec)
    if (!isArgument) this.current.prec = isTight(this.last) ? Math.min(prec, PREC.prefix) : prec
    this.atom = { start: this.text.length, isArgument, min: minPrec }
    this.text += bracketed(value, minPrec)
    if (value.ending && value.prec >= minPrec) this.endsWith(value.ending.kind, this.text.length - value.ending.length)
    if (value.integral && value.prec >= minPrec) this.integralEnd = { start: this.text.length - value.integral.length, end: this.text.length, hasMeasure: value.integral.hasMeasure }
    this.last = 'operand'
    this.callable = isArgument ? 'yes' : callable
  }

  private operator(symbol: string) {
    this.space = false
    this.callable = 'no'
    // `m# * n`: a `#` after its number is Mathlib's primorial.
    if (this.last === '#') throw new UnsupportedError("no Lean version of '#' after a value")
    if (symbol === '-' && this.last !== 'operand') {
      this.startProduct()
      // `--` would start a comment.
      this.text += this.text.endsWith('-') ? ' -' : '-'
      this.lower(PREC.neg)
      this.last = 'negative'
      return
    }
    const levels = LEVELS[symbol]
    if (symbol === '-') this.bracketEnding('-')
    else if (levels && this.currentIntegral()) {
      // What the integral, or its measure, would take in.
      const isTakenIn = levels.self >= (this.currentIntegral()!.hasMeasure ? PREC.mul : PREC.integral)
      if (isTakenIn) this.bracketEnding(symbol === '+' ? '+' : 'token')
    }
    if (levels && this.last === 'operand') {
      // `(s ∩ t) \ u`, then `(a / b) ∘ c`, where the layout shows what the fraction holds.
      if (this.product?.isJoined && levels.self === PREC.mul && levels.left > PREC.mul) this.addBrackets(this.product)
      // `ab • v` looks like (ab) • v, but `a * b • v` is a(b • v) in Lean, so it's that if it was typed as in Lean.
      else if (symbol === '•' && this.product?.isJoined && !this.product.isWritten) this.addBrackets(this.product)
      else if (this.current.prec < levels.left) this.addBrackets(this.current)
    }
    if (levels?.self === PREC.mul && this.product) this.product.isJoined = true
    else if (!levels || levels.self < PREC.mul) this.product = null
    const before = this.text.trimEnd()
    this.text = `${before}${before ? ' ' : ''}${symbol} `
    this.lower(levels?.self ?? PREC.relation)
    this.last = symbol
  }

  /** `¬`, or `∀` and `∃` before their names. */
  private prefix(symbol: string, prec: number) {
    if (this.last === 'operand' && this.text) throw new UnsupportedError(`'${symbol.trim()}' after a value`)
    this.text += symbol
    this.product = null
    this.lower(prec)
    this.last = symbol.trim()
    this.space = false
    this.callable = 'no'
  }

  /** `\\sum_{i \\in s}`, whose subscript is read as the binders of `∑ i ∈ s,`. `\\sum'` is `∑'`, with its prime on either side of the subscript. */
  private bigOp(symbol: BigOp) {
    if (this.last === 'operand' && this.text) this.operator('*')
    this.skipSpaces()
    if (this.peek() === '\\limits' || this.peek() === '\\nolimits') this.pos++
    let isPrimed = this.primeOfSign()
    if (this.peek() !== '_') throw new UnsupportedError(`no Lean version of '${symbol}' without a subscript`)
    this.pos++
    const binders = this.argument()
    isPrimed ||= this.primeOfSign()
    const next = this.pos
    if (this.power()) throw new UnsupportedError(`no Lean version of '${symbol}' with limits above and below`)
    this.pos = next
    const primed = BIG_OPS_PRIMED[symbol]
    if (isPrimed && !primed) throw new UnsupportedError(`no Lean version of '${symbol}' with a prime`)
    const op = isPrimed ? primed! : symbol
    this.tokens.splice(this.pos, 0, ...binders, ',')
    this.prefix(`${op} `, bigOpPrec(op))
    this.quantifiers.push({ depth: this.open.length, start: this.text.length, isBound: false })
  }

  /** `\\int_{a}^{b} f\\,x\\,\\differentialD x`, which is `∫ x in a..b, f x`. Its variable is only known from its end, so all of it is read at once. */
  private integral() {
    if (this.last === 'operand' && this.text) this.operator('*')
    const { below, above } = this.scripts()
    const start = this.pos
    const d = this.findDifferential(start)
    if (!d) {
      // Lean's own `∫ x, f x`, not a part of it that will have a dx.
      const rest = this.tokens.slice(start).filter((token) => token !== '\\,').join('')
      if (/^[^,()]*(,|\\partial|∂)/.test(rest)) throw new UnsupportedError('no MN for an integral typed as in Lean')
      throw new UnsupportedError(`${INTEGRAL_PROBLEM} has no dx yet`)
    }
    const body = this.tokens.slice(start, d.at)
    this.pos = d.end

    const op: IntegralOp = above && isLebesgue(above) ? '∫⁻' : '∫'
    let binder = d.type ? `(${d.name} : ${this.convertBox(d.type).text})` : d.name
    let range = ''
    if (above && op === '∫') {
      if (!below) throw new UnsupportedError(`${INTEGRAL_PROBLEM} has no lower limit yet`)
      range = ` in ${this.convertBox(below).text}..${this.convertBox(above).text}`
    } else if (below) {
      const typed = d.type ? null : this.typedBelow(below, d.name)
      if (typed) binder = typed
      else range = ` in ${this.convertBox(below).text}`
    }

    // Its variable is a real number if it has limits.
    const isNumber = range.includes('..') || /: (ℝ|ℕ|ℤ|ℚ|ℂ|ℝ≥0|ℝ≥0∞)\)?$/.test(binder)
    const known = this.names.get(d.name)
    const names = new Map(this.names).set(d.name, isNumber ? 'value' : known === undefined || known === 'proof' ? 'unknown' : known)
    let inside = new Line([...body], names).readBox()
    // `∫ x, (∫ y, g y) ∂μ`, whose `∂μ` would be the inner integral's.
    if (d.measure && inside.integral && !inside.integral.hasMeasure) {
      const at = inside.text.length - inside.integral.length
      inside = { text: `${inside.text.slice(0, at)}(${inside.text.slice(at)})`, prec: inside.prec }
    }
    const isBracketed = inside.prec < PREC.integral
    const text = `${op} ${binder}${range}, ${bracketed(inside, PREC.integral)}${d.measure ? ` ∂${d.measure}` : ''}`
    // It can come last anywhere but in a function's argument.
    this.operand({ text, prec: PREC.app, ...(!d.measure && !isBracketed && inside.ending && { ending: inside.ending }), integral: { length: text.length, hasMeasure: d.measure !== undefined } })
  }

  /** What's below and above an integral's sign, in either order. */
  private scripts(): { below?: string[]; above?: string[] } {
    const scripts: { below?: string[]; above?: string[] } = {}
    for (;;) {
      this.skipSpaces()
      const token = this.peek()
      if (token === '\\limits' || token === '\\nolimits') this.pos++
      else if (token === '_' || token === '^') {
        const side = token === '_' ? 'below' : 'above'
        if (scripts[side]) throw new UnsupportedError('no Lean version of an integral with two limits in one place')
        this.pos++
        scripts[side] = this.argument()
      } else return scripts
    }
  }

  /** `x : ℝ` or `(x : ℝ)` below an integral of `variable`, as Lean, or null if what's there is something else, such as a set. */
  private typedBelow(below: string[], variable: string): string | null {
    const line = new Line([...below], this.names)
    const group = line.bracketedNext()
    line.skipSpaces()
    // `∫ x in (s : Set ℝ), f x` has a type below too.
    if (group) return group.type && group.name === variable && line.peek() === undefined ? `(${variable} : ${this.convertBox(group.type).text})` : null
    const name = line.variable()
    line.skipSpaces()
    if (name === null || line.peek() !== ':') return null
    if (name !== variable) throw new UnsupportedError(`${INTEGRAL_PROBLEM} is over ${name}, but ends in d${variable}`)
    return `${name} : ${this.convertBox(below.slice(line.pos + 1)).text}`
  }

  /** A variable's name, or `_`, if that's next, with no power. */
  private variable(): string | null {
    this.skipSpaces()
    const token = this.peek()
    if (token === '\\_') {
      this.pos++
      return '_'
    }
    if (token === undefined || !isNameStart(token)) return null
    this.pos++
    const { text, power } = this.namePart(token)
    return power || isReserved(text) ? null : text
  }

  /** The dx that ends the integral whose body starts at `from`, past those of any integrals in it. */
  private findDifferential(from: number, found?: (d: Differential) => void): Differential | null {
    const { tokens } = this
    let depth = 0
    let hasBody = false
    /** Where letters before a d can start: after the dy of `dydx`. */
    let start = from
    for (let at = from; at < tokens.length; at++) {
      const token = tokens[at]!
      if (token.trim() === '' || token === '\\,' || SPACES.has(token)) continue
      if (/^([({[]|\\(lparen|lbrack|lbrace|langle|lfloor|lceil|\{))$/.test(token)) depth++
      else if (/^([)}\]]|\\(rparen|rbrack|rbrace|rangle|rfloor|rceil|\}))$/.test(token)) {
        if (--depth < 0) return null
      } else if (depth === 0 && token in INTEGRALS) {
        const inner = this.findDifferential(this.afterScripts(at + 1), found)
        if (!inner) return null
        at = inner.end - 1
        start = inner.end
      } else if (depth === 0 && (token === DIFFERENTIAL || (token === 'd' && hasBody))) {
        const d = this.differentialAt(at, start)
        if (d) {
          found?.(d)
          return d
        }
      }
      hasBody = true
    }
    return null
  }

  private afterScripts(at: number): number {
    const { pos } = this
    this.pos = at
    try {
      this.scripts()
      return this.pos
    } catch (e) {
      if (e instanceof UnsupportedError) return at
      throw e
    } finally {
      this.pos = pos
    }
  }

  /** The differential whose d is at `at`: dx, d(x : ℝ), dμ(x) or d(μ + ν)(x). Null for a plain `d` that's a letter of something else. */
  private differentialAt(at: number, start: number): Differential | null {
    const { pos } = this
    const isTyped = this.tokens[at] === 'd'
    this.pos = at + 1
    try {
      this.skipSpaces()
      const group = this.bracketedNext()
      const name = group ? null : this.variable()
      if (!group && name === null) return null
      if (group?.type) return { at, isTyped, name: group.name, type: group.type, end: this.pos }
      if (name !== null && isTyped && !this.isDifferentialOf(name, at, start)) return null
      const end = this.pos
      const variable = this.bracketedNext()
      // `dx(y + 1)` is a dx, and then a product.
      if (variable?.name) {
        const measure = group ? `(${this.convertBox(group.inside).text})` : name!
        return { at, isTyped, name: variable.name, ...(variable.type && { type: variable.type }), measure, end: this.pos }
      }
      return group ? null : { at, isTyped, name: name!, end }
    } catch (e) {
      // As a letter, it may still make sense.
      if (e instanceof UnsupportedError && isTyped) return null
      throw e
    } finally {
      this.pos = pos
    }
  }

  /** Goes past the brackets that come next, if any, and says if they hold just a name, or a name with its type. */
  private bracketedNext(): { inside: string[]; name: string; type?: string[] } | null {
    const start = this.pos
    this.skipSpaces()
    if (this.peek() === '\\left') this.pos++
    if (this.peek() !== '(' && this.peek() !== '\\lparen') {
      this.pos = start
      return null
    }
    const from = ++this.pos
    for (let depth = 1; depth > 0; this.pos++) {
      const token = this.peek()
      if (token === undefined) throw new UnsupportedError('unmatched bracket')
      if (token === '(' || token === '\\lparen') depth++
      else if (token === ')' || token === '\\rparen') depth--
    }
    const inside = this.tokens.slice(from, this.pos - 1)
    if (inside.at(-1) === '\\right') inside.pop()
    const line = new Line([...inside], this.names)
    const name = line.variable() ?? ''
    line.skipSpaces()
    if (name && line.peek() === ':') return { inside, name, type: inside.slice(line.pos + 1) }
    return { inside, name: line.peek() === undefined ? name : '' }
  }

  /**
   * Whether a plain `d` at `at` and the `name` just read are a dx, not letters of a word, as in `dist x y`, or `id x`. A letter just
   * before it, from `start` on, is all right if it's a variable: `xdx`, or `a dx` with no space.
   */
  private isDifferentialOf(name: string, at: number, start: number): boolean {
    const isKnown = (letters: string) => (this.names.get(letters) ?? 'proof') !== 'proof'
    this.skipSpaces()
    const next = this.peek()
    // `dydx`.
    const isBeforeAnother = next === 'd' && this.differentialAt(this.pos, this.pos) !== null
    if ((isNameStart(next) && !isBeforeAnother) || (next === '.' && isNameStart(this.tokens[this.pos + 1])) || isKnown(`d${name}`)) return false
    let word = ''
    for (let i = at - 1; i >= start; i--) {
      const token = this.tokens[i]!
      if (token.trim() === '') continue
      const letter = letterOf(token)
      if (!/^\p{L}$/u.test(letter)) break
      if (letter !== name && !isKnown(letter)) return false
      word = letter + word
    }
    return !isKnown(`${word}d${name}`) || word === ''
  }

  typedDifferentials(): number[] {
    const found = new Set<number>()
    try {
      for (let at = 0; at < this.tokens.length; at++) {
        if (this.tokens[at]! in INTEGRALS) this.findDifferential(this.afterScripts(at + 1), (d) => d.isTyped && found.add(d.at))
      }
    } catch (e) {
      if (!(e instanceof UnsupportedError)) throw e
    }
    return [...found]
  }

  /** Goes past the prime of `\\sum'`, which MathLive writes as `^{\\prime}`, if there is one. */
  private primeOfSign(): boolean {
    this.skipSpaces()
    if (this.peek() === "'") {
      this.pos++
      return true
    }
    const next = this.pos
    if (this.power()?.join('').trim() === '\\prime') return true
    this.pos = next
    return false
  }

  /** `₊`, if a subscript + comes next, as in `⌊x⌋₊`. */
  private plusOfRound(): string {
    this.skipSpaces()
    if (this.peek() === '₊') this.pos++
    else if (this.peek() === '_' && /^_\{?\+\}?$/.test(this.tokens.slice(this.pos, this.pos + (this.tokens[this.pos + 1] === '{' ? 4 : 2)).join(''))) {
      this.pos++
      this.argument()
    } else return ''
    return '₊'
  }

  /** `.symm` after a bracket. */
  private field() {
    // Drawn as `\\mathrm`, it's the whole name, and a letter after it is multiplied. As typed, it's letters.
    const isTyped = !NAME_COMMANDS.has(this.peek()!)
    let { text, power } = this.namePart(this.tokens[this.pos++]!)
    while (!power && ((isTyped && isNameStart(this.peek())) || (this.peek() === '.' && isNameStart(this.tokens[this.pos + 1])))) {
      if (this.peek() === '.') text += this.tokens[this.pos++]
      const part = this.namePart(this.tokens[this.pos++]!)
      text += part.text
      power = part.power
    }
    this.text += `.${text}`
    this.callable = 'with a space'
    if (!power) return
    if (isComplement(power)) {
      this.complement(power)
      // Another argument can still follow `f (g x).symmᶜ`.
      this.callable = this.atom.isArgument ? 'with a space' : 'no'
    } else {
      this.addPower(power)
      this.callable = 'no'
    }
  }

  /** Reads the rest of `ℝ≥0` or `ℝ≥0∞`, typed as in Lean, which are names. Returns false if it isn't one. */
  private nonnegative(): boolean {
    this.skipSpaces()
    if (this.peek() !== '0' || !/(?<![\p{L}\p{N}_'.])[ℝℚ]$/u.test(this.text)) return false
    this.pos++
    this.text += '≥0'
    this.skipSpaces()
    if (this.peek() === '∞' || this.peek() === '\\infty') {
      this.pos++
      this.text += '∞'
    }
    return true
  }

  /** Whether a `.1` after the last operand would be a part of it, rather than a dot for multiplication. */
  private canHaveParts(): boolean {
    if (this.last !== 'operand' || this.space || this.current.prec < PREC.app) return false
    const name = /[\p{L}_][\p{L}\p{N}_'.]*$/u.exec(this.text)?.[0]
    return name ? kindOf(this.names, name) !== 'value' : /[)}⟩]$/.test(this.text)
  }

  /** `|` or `‖`, which may open or close. */
  private delimiter({ lean, side }: { lean: string; side?: 'open' | 'close' }) {
    const isClosing = (side ?? this.side) === 'close' || (!side && !this.side && this.last === 'operand' && this.closers.at(-1) === lean)
    this.side = undefined
    if (isClosing) this.closeBracket(lean)
    else this.openBracket(lean, lean)
  }

  private openBracket(symbol: string, closer: string) {
    this.side = undefined
    const name = symbol === '(' && !this.space ? JOINED.exec(this.text)?.[0] : undefined
    const isArgument = this.beforeOperand(true)
    if (isArgument && name && !this.names.has(name)) this.text = this.text.trimEnd()
    this.open.push(isArgument)
    this.closers.push(closer)
    this.separated.push(false)
    // `||` is one token, Lean's "or".
    if (symbol === '|' && this.text.endsWith('|')) this.text += ' '
    this.outside.push({ current: this.current, product: this.product, start: this.text.length, min: isArgument ? PREC.atom : levelAfter(this.last), names: this.names })
    if (isTight(this.last) && !isArgument) this.current.prec = PREC.prefix
    this.product = null
    this.text += symbol
    this.last = '('
    this.callable = 'no'
  }

  /** `suffix` is written straight after it. */
  private closeBracket(closer: string, suffix = '') {
    this.side = undefined
    const isArgument = this.open.pop()
    if (this.binders?.typed !== undefined && this.open.length < this.binders.typed) delete this.binders.typed
    const outside = this.outside.pop()
    if (outside) {
      this.current = outside.current
      this.product = outside.product
      this.names = outside.names
    }
    this.separated.pop()
    if (isArgument === undefined || this.closers.pop() !== closer) this.isBalanced = false
    if (closer === '|' && outside && this.barsNeedBrackets(outside.start + 1)) {
      this.text = `${this.text.slice(0, outside.start)}|(${this.text.slice(outside.start + 1).trim()})`
    } else if (closer === '|' || closer === '‖') this.bracketEnding(closer === '|' ? '|' : 'token')
    const inside = this.currentEnding()
    const integral = this.currentIntegral()
    this.text = `${this.text.trimEnd()}${closer}${suffix}`
    if (outside) {
      this.atom = { start: outside.start, isArgument: isArgument ?? false, min: outside.min }
      if (closer === '|') this.endsWith('bars', outside.start)
      // Brackets that were typed: `((n !)) - 1` has a pair of its own too.
      else if (closer === ')' && inside?.start === outside.start + 1) this.endsWith(inside.kind, outside.start)
      // In `f (∫ x, g x)`, they're always drawn.
      if (closer === ')' && !isArgument && outside.min < PREC.atom && integral?.start === outside.start + 1) this.integralEnd = { ...integral, start: outside.start, end: this.text.length }
    }
    // The next bracket can use the `a` of `∃ (a : ℝ) (h : 2ab = 1),`.
    if (closer === ')' && this.isInNames && this.binders!.depth === this.open.length) this.bind(this.binders!.start)
    this.last = 'operand'
    this.space = false
    // After `f (x)`, another argument needs a space: `f (x) (y + 1)` with none is a product.
    // So does an argument after a bracketed function, as in `(f ∘ g) x`.
    this.callable = isArgument || closer === ')' ? 'with a space' : 'no'
    const power = this.power()
    if (!power) return
    if (isComplement(power)) {
      // `f {x}ᶜ y`: a complement is still an argument.
      this.complement(power)
      this.powersOfAtom()
      return
    }
    // For a function's argument, this is the power of the whole application, as in Lean.
    if (!isArgument) this.bracketEnding()
    this.addPower(power)
  }

  private complement(power: string[]) {
    this.bracketEnding()
    this.text += complementText(power)
  }

  private addPower(power: string[]) {
    if (isInverse(power)) {
      // Lean's `⁻¹` is only of what's just before it, but a power is drawn as of the whole of `f x`.
      if (this.current.prec < PREC.atom) this.addBrackets(this.current)
      else this.bracketEnding()
      this.text += '⁻¹'
      this.callable = 'no'
      return
    }
    const { text, ending } = this.group('exponent', power)
    this.text += ` ^ ${text}`
    if (ending) this.endsWith(ending.kind, this.text.length - ending.length)
    this.raised()
    this.callable = 'no'
  }

  /** The powers of a factorial or a complement, as in `(n !) ^ 2`. For `f n!^2`, they're of the argument, as drawn. */
  private powersOfAtom() {
    for (let power = this.power(); power; power = this.power()) {
      if (isComplement(power)) {
        this.complement(power)
        continue
      }
      const { start, isArgument } = this.atom
      if (this.text.endsWith('ᶜ')) this.text = `${this.text.slice(0, start)}(${this.text.slice(start)})`
      else this.bracketEnding()
      if (!isArgument) {
        this.addPower(power)
        return
      }
      if (isInverse(power)) this.text += '⁻¹'
      else this.text = `${this.text.slice(0, start)}(${this.text.slice(start)} ^ ${this.group('exponent', power).text})`
    }
  }

  /** Whether all of what's in the bars that started at `start` needs brackets. */
  private barsNeedBrackets(start: number): boolean {
    const text = this.text.slice(start).trim()
    try {
      return barsNeedBrackets(parseExpr(text))
    } catch (error) {
      if (!(error instanceof UnsupportedError)) throw error
      return text.startsWith('|')
    }
  }

  /** Notes that the last operand now has a power. */
  private raised() {
    this.lower(PREC.pow)
    this.current.prec = PREC.pow
  }

  /** For the parts of a fraction and for exponents, which can't be left unfinished. */
  readBox(): Lean {
    const result = this.read()
    if (!result.text) throw new UnsupportedError('empty box')
    if (!this.isBalanced || this.open.length > 0) throw new UnsupportedError('unmatched bracket')
    return result
  }

  private convertBox = (tokens: string[]): Lean => new Line([...tokens], this.names).readBox()

  /** What's in a box, with the brackets that the layout stands for. Any that were typed stay too. */
  private group(box: Box, tokens = this.argument()): Lean {
    const inside = this.convertBox(tokens)
    const { text } = inside
    const withBrackets = { text: `(${text})`, prec: PREC.atom }
    let e
    try {
      e = parseExpr(text)
    } catch (error) {
      if (!(error instanceof UnsupportedError)) throw error
      // It can't be drawn, so there's nothing to match.
      return /^[\p{L}\p{N}_'.]+$/u.test(text) ? inside : withBrackets
    }
    return boxNeedsBrackets(e, box) ? withBrackets : inside
  }

  private raise(base: Lean, power: string[]): Lean {
    if (isInverse(power)) return { text: `${bracketed(base, PREC.atom)}⁻¹`, prec: PREC.atom }
    if (!isComplement(power)) {
      const exponent = this.group('exponent', power)
      return { ...exponent, text: `${bracketed(base, PREC.pow + 1)} ^ ${exponent.text}`, prec: PREC.pow }
    }
    const complement = { text: `${bracketed(base, PREC.atom)}${complementText(power)}`, prec: PREC.atom }
    const next = this.power()
    return next ? this.raise({ text: `(${complement.text})`, prec: PREC.atom }, next) : complement
  }
}
