import { UnsupportedError, parseExpr } from './parser.ts'
import type { Names } from './scope.ts'
import { BINARY, LOGIC, PREC, bigOpPrec, boxNeedsBrackets, type BigOp, type Box, type Levels } from './tree.ts'

/**
 * Converts one line of math, as LaTeX from a MathLive field, to Lean.
 *
 * The line may be only part of an expression, such as `a +` or `(`, so this doesn't build a tree.
 * It works from left to right, adding `*` between neighbours, and brackets where the 2-D layout
 * did the grouping. These have to be the brackets that toLatex leaves out (`boxNeedsBrackets`).
 *
 * `previous` is the Lean token before the line, if the expression started on an earlier one.
 * `names` says which letters are variables, and which names are functions.
 * Throws UnsupportedError for anything that has no Lean version yet, including empty boxes.
 */
export function fromLatex(latex: string, previous?: string, names: Names = new Map()): string {
  return new Line(tokens(latex), names, previous).read().text
}

/** Digits are separate tokens, because `\frac12` is a half. */
const tokens = (latex: string): string[] => latex.match(/\\[a-zA-Z]+|\\[^]|\s+|[^]/gu) ?? []

/** Whether the math ends with a known function, or one that's being given its arguments. */
export function endsWithFunction(latex: string, names: Names): boolean {
  try {
    return new Line(tokens(latex), names).endsWithFunction()
  } catch (e) {
    if (e instanceof UnsupportedError) return false
    throw e
  }
}

/** Writes relations the way `source` does, so that editing `a <= b` doesn't turn it into `a ≤ b`. */
export function matchSpelling(lean: string, source: string): string {
  if (source.includes('<=') && !source.includes('≤')) lean = lean.replaceAll('≤', '<=')
  if (source.includes('>=') && !source.includes('≥')) lean = lean.replaceAll('≥', '>=')
  if (source.includes('<->') && !source.includes('↔')) lean = lean.replaceAll('↔', '<->')
  if (/(?<!<)->/.test(source) && !source.includes('→')) lean = lean.replaceAll('→', '->')
  for (const kind of ['MOD', 'PMOD']) if (source.includes(`[${kind} `) && !source.includes('[ZMOD ')) lean = lean.replaceAll('[ZMOD ', `[${kind} `)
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
  '\\circ': '∘',
  '∘': '∘',
  '\\cap': '∩',
  '∩': '∩',
  '\\cup': '∪',
  '∪': '∪',
  '\\setminus': '\\',
  '\\bmod': '%',
  '%': '%',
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

const LEVELS: Record<string, Levels | undefined> = { ...LOGIC, ...BINARY }

/** The level an operand needs after `last`, which is as in `Line`. */
const levelAfter = (last: string): number =>
  last === 'negative' ? PREC.neg : last === '√' ? PREC.atom : (LEVELS[last]?.right ?? 0)

/** Symbols that are names in their own right. */
const SYMBOL_NAMES: Record<string, string> = {
  '\\infty': '∞', '∞': '∞', '\\top': '⊤', '⊤': '⊤', '\\bot': '⊥', '⊥': '⊥', '\\emptyset': '∅', '\\varnothing': '∅', '∅': '∅',
}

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
  '\\subset': '⊂',
  '⊂': '⊂',
  '\\mid': '∣',
  '∣': '∣',
  '\\equiv': '≡',
  '≡': '≡',
}

const BIG_OPS: Record<string, BigOp> = {
  '\\sum': '∑', '∑': '∑', '\\prod': '∏', '∏': '∏', '\\bigcup': '⋃', '⋃': '⋃', '\\bigcap': '⋂', '⋂': '⋂',
}

const LETTERS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η',
  theta: 'θ', vartheta: 'θ', iota: 'ι', kappa: 'κ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ',
  sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Xi: 'Ξ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', reals: 'ℝ', naturals: 'ℕ', integers: 'ℤ', rationals: 'ℚ', complexes: 'ℂ',
}

/**
 * The commands that have a Lean version, without their backslashes, and what each gives. For the list shown while
 * one is typed, so not those that only change how letters look, such as `\mathrm`.
 */
export const SYMBOLS: ReadonlyMap<string, string> = new Map([
  ...[OPERATORS, SYMBOL_NAMES, QUANTIFIERS, RELATIONS, BIG_OPS]
    .flatMap((table) => Object.entries(table))
    .concat(Object.entries(DELIMITERS).map(([command, { lean }]) => [command, lean]))
    .concat([...NOT].map((command) => [command, '¬']))
    .filter(([command]) => /^\\[a-zA-Z]+$/.test(command))
    .map(([command, lean]) => [command.slice(1), lean] as const),
  ...Object.entries(LETTERS),
  ['frac', 'a / b'], ['sqrt', '√'], ['pmod', '[ZMOD n]'],
  ['langle', '⟨'], ['rangle', '⟩'], ['lbrace', '{'], ['rbrace', '}'],
])

/** Functions that are known without being declared. */
const FUNCTIONS = new Set(['abs', 'cos', 'exp', 'gcd', 'lcm', 'log', 'max', 'min', 'sin', 'sqrt', 'tan'])
const isBuiltIn = (name: string) => FUNCTIONS.has(name.replace(/^(Real|Nat|Int|Complex)\./, ''))

const NAME_COMMANDS = new Set(['\\mathrm', '\\operatorname', '\\mathit', '\\mathbb'])
/** Spacing that has no meaning. `\,` isn't here: it separates a function from its arguments. */
const SPACES = new Set(['\\:', '\\;', '\\!', '\\ ', '~', '\\quad'])

interface Lean {
  text: string
  /** How tightly the text holds together, as in precOf. */
  prec: number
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
  NAME_COMMANDS.has(token) || /^[\p{L}]$/u.test(token.startsWith('\\') ? (LETTERS[token.slice(1)] ?? '') : token)

/** `s^{\\complement}`, which is `sᶜ`, or `s^{\\complement\\complement}`. */
const isComplement = (power: string[]) => {
  const parts = power.filter((t) => t.trim() !== '')
  return parts.length > 0 && parts.every((t) => t === '\\complement' || t === '∁')
}

const complementText = (power: string[]) => 'ᶜ'.repeat(power.filter((t) => t.trim() !== '').length)

const bracketed = ({ text, prec }: Lean, minPrec: number) => (prec < minPrec ? `(${text})` : text)

class Line {
  private readonly tokens: string[]
  private readonly names: Names
  private pos = 0
  private text = ''
  private prec: number = PREC.atom
  /** What came just before: a complete operand, a minus sign, or some other operator (if any). */
  private last: string
  /**
   * Whether what came just before can be applied to an argument. Any name can be, if there's a
   * space between them, unless it's known to be a number. A known function only needs a bracket.
   */
  private callable: 'no' | 'with a space' | 'yes' = 'no'
  private space = false
  /** The last operand, and how tightly it holds together. For `f x`, that's all of it. */
  private current: Part & { prec: number } = { start: 0, before: PREC.atom, prec: PREC.atom }
  /** The product so far, as in `s ∩ t`, and whether it has an operator yet. */
  private product: (Part & { isJoined: boolean }) | null = null
  /** `current` and `product` as they were at each open bracket. */
  private readonly outside: { current: Line['current']; product: Line['product'] }[] = []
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
   * For each `∀` or `∃`, until its comma: the bracket depth there, and whether a bound has started,
   * as in `∀ x > 2n`. Before one, names next to each other are separate names, not a product.
   * A type can have its own, as in `∀ f : ∀ i, α i, p f`.
   */
  private readonly quantifiers: { depth: number; isBound: boolean }[] = []

  /** The innermost `∀` or `∃` whose comma hasn't come yet. */
  private get binders() {
    return this.quantifiers.at(-1)
  }

  constructor(tokens: string[], names: Names, previous = '') {
    this.tokens = tokens
    this.names = names
    this.last = /[\p{L}\p{N}_')]$/u.test(previous) ? 'operand' : previous
  }

  read(): Lean {
    while (this.pos < this.tokens.length) this.item(this.tokens[this.pos++]!)
    return { text: this.text.trimEnd(), prec: this.prec }
  }

  endsWithFunction(): boolean {
    this.read()
    return this.callable === 'yes'
  }

  private item(token: string) {
    if (token === '\\,') this.space = true
    else if (/^\s/.test(token) || SPACES.has(token)) return
    else if (token === '{') {
      this.pos--
      this.tokens.splice(this.pos, 0, ...this.argument())
    } else if (token === '\\left' || token === '\\right') {
      if (this.peek() === '.') this.pos++
      else this.side = token === '\\left' ? 'open' : 'close'
    } else if (token === '(' || token === '\\lparen') this.openBracket('(', ')')
    else if (token === ')' || token === '\\rparen') this.closeBracket(')')
    else if (token === '\\langle') this.openBracket('⟨', '⟩')
    else if (token === '\\rangle') this.closeBracket('⟩')
    else if (token === '!' && this.last === 'operand') {
      // As drawn, it's of the whole of a fraction or a power. For `f x!`, that isn't clear, so it's left as it is.
      if (this.current.prec < PREC.app || this.text.startsWith('√', this.current.start)) this.addBrackets(this.current)
      // `n!` would be a name.
      this.text += /[\p{L}\p{N}_'!?]$/u.test(this.text) ? ' !' : '!'
      this.callable = 'no'
    } else if (token === '\\#') {
      if (this.last === 'operand' && this.text) this.operator('*')
      this.startProduct()
      this.current = { start: this.text.length, before: this.prec, prec: PREC.prefix }
      this.text += '#'
      this.lower(PREC.prefix)
      this.last = '#'
      this.space = false
      this.callable = 'no'
    } else if (token === '\\{' || token === '\\lbrace') this.openBracket('{', '}')
    else if (token === '\\}' || token === '\\rbrace') this.closeBracket('}')
    // The first `∣` in a set is the one in `{x | p x}`.
    else if (token === '\\mid' && this.closers.at(-1) === '}' && !this.separated.at(-1) && this.binders?.depth !== this.open.length) {
      this.separated[this.separated.length - 1] = true
      this.operator('|')
    } else if (token in DELIMITERS) this.delimiter(DELIMITERS[token]!)
    else if (token in BIG_OPS) this.bigOp(BIG_OPS[token]!)
    else if (token === '\\pmod') {
      // `a ≡ b [ZMOD n]`. matchSpelling makes it MOD or PMOD if the source had that.
      this.text = `${this.text.trimEnd()} [ZMOD ${this.box().text}]`
      this.last = 'operand'
      this.space = false
      this.callable = 'no'
    }
    // `(f x).symm`.
    else if (token === '.' && this.last === 'operand' && /[)}|‖]$/.test(this.text) && isNameStart(this.peek())) this.field()
    else if (token in SYMBOL_NAMES) this.operand({ text: SYMBOL_NAMES[token]!, prec: PREC.atom })
    else if (token === '\\sqrt') {
      if (this.peek() === '[') throw new UnsupportedError('no Lean version of roots other than √')
      this.operand(this.withPower({ text: `√${this.group('root')}`, prec: PREC.prefix }))
    }
    else if (token === '\\frac' || token === '\\dfrac' || token === '\\tfrac') {
      const top = this.group('top')
      const fraction = { text: `${top} / ${this.group('bottom')}`, prec: PREC.mul }
      this.operand(this.withPower(fraction))
    } else if (token in OPERATORS) this.operator(OPERATORS[token]!)
    else if (token in RELATIONS) {
      if (this.binders?.depth === this.open.length) this.binders.isBound = true
      this.operator(RELATIONS[token]!)
    } else if (NOT.has(token)) this.prefix('¬', PREC.not)
    else if (token in QUANTIFIERS) {
      let symbol = QUANTIFIERS[token]!
      this.skipSpaces()
      if (symbol === '∃' && this.peek() === '!') {
        this.pos++
        symbol = '∃!'
      }
      this.prefix(`${symbol} `, 0)
      this.quantifiers.push({ depth: this.open.length, isBound: false })
    } else if (token === ':' && (this.binders || this.open.length > 0)) this.operator(':')
    // In brackets, as in `(a, b)`, `{a, b}` or `⟨a, b⟩`, unless they hold a `∀` whose comma this is.
    else if ((token === ',' || token === '{,}') && this.open.length > (this.binders?.depth ?? -1) && /^[)}⟩]$/.test(this.closers.at(-1) ?? '')) {
      this.text = `${this.text.trimEnd()}, `
      this.product = null
      this.last = ','
      this.space = false
      this.callable = 'no'
    } else if ((token === ',' || token === '{,}') && this.binders?.depth === this.open.length) {
      this.text = `${this.text.trimEnd()}, `
      this.quantifiers.pop()
      this.product = null
      this.last = ','
      this.space = false
      this.callable = 'no'
    }
    else if (/^\d$/.test(token)) {
      let text = token
      while (/^\d$/.test(this.peek() ?? '') || (this.peek() === '.' && /^\d$/.test(this.tokens[this.pos + 1] ?? ''))) {
        text += this.tokens[this.pos++]
      }
      this.operand(this.withPower({ text, prec: PREC.atom }))
    } else if (token === '\\_') this.operand({ text: '_', prec: PREC.atom })
    // Not a decimal point, so it's a dot for multiplication, as in `2.(x + 1)`.
    else if (token === '.' && this.last === 'operand') this.operator('*')
    else this.name(token)
  }

  /**
   * Reads letters that are next to each other. They're a product if they're all variables, as in
   * `ab`. Otherwise they're one name, as in Lean.
   */
  private name(first: string) {
    const parts = [this.namePart(first)]
    let text = parts[0]!.text
    while (!parts.at(-1)!.power) {
      this.skipSpaces()
      if (this.peek() === '.' && /^\p{L}$/u.test(this.tokens[this.pos + 1] ?? '')) {
        this.pos++
        text += '.'
      } else if (!isNameStart(this.peek())) break
      const part = this.namePart(this.tokens[this.pos++]!)
      parts.push(part)
      text += part.text
    }
    const isVariable = ({ text }: NamePart) => text === 'π' || (this.names.get(text) ?? 'proof') !== 'proof'
    const isProduct = parts.length > 1 && parts.every(isVariable)
    for (const { text: name, power } of isProduct ? parts : [{ text, power: parts.at(-1)!.power }]) {
      const atom = { text: name, prec: PREC.atom }
      if (power) this.operand(this.raise(atom, power))
      else {
        const kind = this.names.get(name) ?? (isBuiltIn(name) ? 'function' : 'unknown')
        this.operand(atom, kind === 'function' ? 'yes' : kind === 'value' ? 'no' : 'with a space')
      }
    }
  }

  /** A letter or an upright name, with the digits, subscript and primes that belong to it. */
  private namePart(token: string): NamePart {
    let text: string
    if (NAME_COMMANDS.has(token)) {
      text = this.argument().join('').replaceAll('\\_', '_')
      if (token === '\\mathbb') text = LETTERS[text] ?? ''
    } else if (token === '\\placeholder') throw new UnsupportedError('empty box')
    else text = token.startsWith('\\') ? (LETTERS[token.slice(1)] ?? '') : token
    if (!/^[\p{L}_][\p{L}\p{N}_'.!?]*$/u.test(text)) throw new UnsupportedError(`no Lean version of '${token}'`)

    while (/^\d$/.test(this.peek() ?? '')) text += this.tokens[this.pos++]
    this.skipSpaces()
    if (this.peek() === '_') {
      this.pos++
      const subscript = this.argument().filter((t) => !/^[{}\s]/.test(t)).join('').replaceAll('\\_', '_')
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
    this.pos = next + 1
    return this.argument()
  }

  private withPower(base: Lean): Lean {
    const power = this.power()
    return power ? this.raise(base, power) : base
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

  private startProduct() {
    this.product ??= { start: this.text.length, before: this.prec, isJoined: false }
  }

  /** Deals with whatever is needed before an operand. Returns whether it's a function's argument. */
  private beforeOperand(isBracket = false): boolean {
    const isArgument =
      this.last === 'operand' && this.callable !== 'no' && (this.space || (isBracket && this.callable === 'yes'))
    this.space = false
    // At the start of a line, an operand that follows another is left for the parser to judge.
    if (this.last === 'operand' && this.text) {
      if (this.binders && !this.binders.isBound) this.text += ' '
      else if (isArgument) {
        this.text += ' '
        this.lower(PREC.app)
      } else this.operator('*')
    }
    this.startProduct()
    if (isArgument) this.current.prec = Math.min(this.current.prec, PREC.app)
    else if (this.last !== '#') this.current = { start: this.text.length, before: this.prec, prec: PREC.atom }
    return isArgument
  }

  private operand(value: Lean, callable: 'no' | 'with a space' | 'yes' = 'no') {
    const isArgument = this.beforeOperand()
    // `#n ^ 2` is `(#n) ^ 2`.
    const isPowerOfCard = this.last === '#' && value.prec === PREC.pow
    const minPrec = isArgument || (this.last === '#' && !isPowerOfCard) ? PREC.atom : levelAfter(this.last)
    const prec = value.prec < minPrec ? PREC.atom : value.prec
    this.lower(prec)
    if (!isArgument) this.current.prec = this.last === '#' ? Math.min(prec, PREC.prefix) : prec
    this.text += bracketed(value, minPrec)
    this.last = 'operand'
    this.callable = isArgument ? 'yes' : callable
  }

  private operator(symbol: string) {
    this.space = false
    this.callable = 'no'
    if (symbol === '-' && this.last !== 'operand') {
      this.startProduct()
      // `--` would start a comment.
      this.text += this.text.endsWith('-') ? ' -' : '-'
      this.lower(PREC.neg)
      this.last = 'negative'
      return
    }
    const levels = LEVELS[symbol]
    if (levels && this.last === 'operand') {
      // `(s ∩ t) \ u`, then `(a / b) ∘ c`, where the layout shows what the fraction holds.
      if (this.product?.isJoined && levels.self === PREC.mul && levels.left > PREC.mul) this.addBrackets(this.product)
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

  /** `\\sum_{i \\in s}`, whose subscript is read as the binders of `∑ i ∈ s,`. */
  private bigOp(symbol: BigOp) {
    if (this.last === 'operand' && this.text) this.operator('*')
    this.skipSpaces()
    if (this.peek() === '\\limits' || this.peek() === '\\nolimits') this.pos++
    if (this.peek() !== '_') throw new UnsupportedError(`no Lean version of '${symbol}' without a subscript`)
    this.pos++
    const binders = this.argument()
    const next = this.pos
    if (this.power()) throw new UnsupportedError(`no Lean version of '${symbol}' with limits above and below`)
    this.pos = next
    this.tokens.splice(this.pos, 0, ...binders, ',')
    this.prefix(`${symbol} `, bigOpPrec(symbol))
    this.quantifiers.push({ depth: this.open.length, isBound: false })
  }

  /** `.symm` after a bracket. */
  private field() {
    const { text, power } = this.namePart(this.tokens[this.pos++]!)
    this.text += `.${text}`
    this.callable = 'with a space'
    if (!power) return
    this.text += this.powerText(power)
    if (!isComplement(power)) this.raised()
    this.callable = 'no'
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
    this.open.push(this.beforeOperand(true))
    this.closers.push(closer)
    this.separated.push(false)
    this.outside.push({ current: this.current, product: this.product })
    this.product = null
    // `||` is one token, Lean's "or".
    this.text += symbol === '|' && this.text.endsWith('|') ? ` ${symbol}` : symbol
    this.last = '('
    this.callable = 'no'
  }

  private closeBracket(closer: string) {
    this.side = undefined
    const isArgument = this.open.pop()
    const outside = this.outside.pop()
    if (outside) Object.assign(this, outside)
    this.separated.pop()
    if (isArgument === undefined || this.closers.pop() !== closer) this.isBalanced = false
    const before = this.text.trimEnd()
    this.text = `${before}${closer === '|' && before.endsWith('|') ? ' ' : ''}${closer}`
    this.last = 'operand'
    this.space = false
    // After `f (x)`, another argument needs a space: `f (x) (y + 1)` with none is a product.
    // So does an argument after a bracketed function, as in `(f ∘ g) x`.
    this.callable = isArgument || closer === ')' ? 'with a space' : 'no'
    const power = this.power()
    if (!power) return
    // For a function's argument, this is the power of the whole application, as in Lean.
    this.text += this.powerText(power)
    // `f {x}ᶜ y`: a complement is still an argument.
    if (isComplement(power)) return
    this.raised()
    this.callable = 'no'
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
  private group(box: Box, tokens = this.argument()): string {
    const { text } = this.convertBox(tokens)
    let e
    try {
      e = parseExpr(text)
    } catch (error) {
      if (!(error instanceof UnsupportedError)) throw error
      // It can't be drawn, so there's nothing to match.
      return /^[\p{L}\p{N}_'.]+$/u.test(text) ? text : `(${text})`
    }
    return boxNeedsBrackets(e, box) ? `(${text})` : text
  }

  /** ` ^ 2`, or `ᶜ` for a complement. */
  private powerText = (power: string[]) => (isComplement(power) ? complementText(power) : ` ^ ${this.group('exponent', power)}`)

  private raise = (base: Lean, power: string[]): Lean =>
    isComplement(power)
      ? { text: `${bracketed(base, PREC.atom)}${complementText(power)}`, prec: PREC.atom }
      : { text: `${bracketed(base, PREC.pow + 1)} ^ ${this.group('exponent', power)}`, prec: PREC.pow }
}
