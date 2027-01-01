/**
 * Draws a tree (`tree.ts`) as LaTeX, as it looks in MN. `fromLatex.ts` is the way back.
 *
 * Brackets are drawn as they're written, except a pair that Lean needs and the layout makes unnecessary, as in `(x + 1) / 2`. Typing
 * adds that pair back, so both must take the rules for it from `tree.ts` (`boxNeedsBrackets` and so on): otherwise editing
 * a line could change its grouping with no error.
 *
 * Math on several lines gives a piece for each line, as each is drawn and typed by itself. So a line break can't be inside a
 * fraction or an exponent, and brackets that depend on another line are drawn.
 *
 * It can also mark each part with where its own symbol is in the Lean, so that `ui/mathSymbols.ts` can tell what the mouse is on.
 */
import { AMBIGUOUS_LETTERS } from './fromLatex.ts'
import { hasBase } from './lexer.ts'
import { BINARY, LOGIC, PREC, barsNeedBrackets, bigOpPrec, boxNeedsBrackets, endNeedingBrackets, isMinusOne, isStatement, isTakenFrom, needsBrackets, type Binder, type Box, type CoeOp, type Expr, type LogicOp, type Mark, type Next, type RelationOp } from './tree.ts'

const RELATION_LATEX: Record<RelationOp, string> = {
  '=': '=',
  '≠': '\\ne',
  '<': '<',
  '>': '>',
  '≤': '\\le',
  '<=': '\\le',
  '≥': '\\ge',
  '>=': '\\ge',
  '∈': '\\in',
  '∉': '\\notin',
  '⊆': '\\subseteq',
  '⊈': '\\nsubseteq',
  '⊂': '\\subset',
  '∣': '\\mid',
  '≡': '\\equiv',
}

/** `→` between statements is drawn as ⟹, but between types, as in `ℕ → ℕ`, as →. */
const LOGIC_LATEX: Record<LogicOp, string> = {
  '∧': '\\land',
  '∨': '\\lor',
  '→': '\\implies',
  '->': '\\implies',
  '↔': '\\iff',
  '<->': '\\iff',
}

const BINARY_LATEX: Record<string, string> = { '%': '\\bmod', '⊔': '\\sqcup', '⊓': '\\sqcap', '∘': '\\circ', '∩': '\\cap', '∪': '\\cup', '\\': '\\setminus', '•': '\\smul' }

const SYMBOL_LATEX: Record<string, string> = { '∞': '\\infty', '⊤': '\\top', '⊥': '\\bot', '∅': '\\emptyset', '∠': '\\angle', '∡': '\\measuredangle' }

/** The prime is put in the sign's corner by `primedSums.ts`. */
const BIG_OP_LATEX = { '∑': '\\sum', '∏': '\\prod', "∑'": "\\sum'", "∏'": "\\prod'", '⋃': '\\bigcup', '⋂': '\\bigcap' }

const MARK_LATEX: Record<Mark, string> = { 'ᶜ': '\\complement', '⁻¹': '-1' }

/** Our own commands, like `\\smul`, which `paleSymbols.ts` draws. */
const COE_LATEX: Record<CoeOp, string> = { '↑': '\\coe', '⇑': '\\coefn' }

const QUANTIFIER_LATEX = { '∀': '\\forall', '∃': '\\exists', '∃!': '\\exists!' }

/** Renders a tree as WA-style LaTeX, all on one line. */
export const toLatex = (e: Expr): string => new Renderer('').latex(e).trim()

/**
 * Renders a tree with the line breaks it has in `source`, the text its node positions refer to.
 * Gives one piece of LaTeX per source line, or null if a break falls somewhere that can't be
 * split, such as inside a fraction. With `isMarked`, each part is in an `\htmlData{at=…}`, with the offset of its symbol in
 * `source`. That can change the spacing, so it isn't for showing.
 */
export function toLatexLines(e: Expr, source: string, isMarked = false): string[] | null {
  const lines = new Renderer(source, undefined, isMarked ? source : undefined).latex(e).split('\n').map((line) => line.trim())
  return lines.length === countBreaks(source.slice(e.start, e.end)) + 1 ? lines : null
}

/**
 * Where to ask Lean about an expression itself, rather than a part of it: at its operator, or its first symbol. Whatever is drawn
 * for it outside its parts, such as a fraction's line, stands for this.
 */
function symbolOf(e: Expr, source: string): number {
  switch (e.kind) {
    case 'binary':
    case 'relation':
    case 'logic':
      return source.indexOf(e.op, e.left.end)
    case 'mark':
      return e.end - e.op.length
    case 'factorial':
      return e.end - 1
    case 'field':
      return e.end - e.name.length
    default:
      return e.start
  }
}

/** Each line is drawn by itself, so it's marked by itself. */
const marked = (latex: string, at: number) =>
  latex.split('\n').map((line) => (line.trim() ? `\\htmlData{at=${at}}{${line}}` : line)).join('\n')

const countBreaks = (text: string) => text.split('\n').length - 1

/** Produces LaTeX containing a `\n` wherever the source has a line break that can be kept. */
class Renderer {
  private readonly source: string
  /** Brackets that aren't drawn, as Lean needs them only for the token that comes next. */
  private readonly hidden: Set<Expr>
  /** Products that need a dot because of what comes after them (see `wouldBeHex`). */
  private readonly dotted = new Set<Expr>()
  /** The text that the marks are offsets in, if there are to be any. `source` is empty where line breaks can't be kept. */
  private readonly markedSource: string | undefined

  constructor(source: string, hidden = new Set<Expr>(), markedSource?: string) {
    this.source = source
    this.hidden = hidden
    this.markedSource = markedSource
  }

  latex(e: Expr): string {
    const latex = this.unmarked(e)
    return this.markedSource === undefined ? latex : marked(latex, symbolOf(e, this.markedSource))
  }

  /** For a part that's all on one line, and whose brackets don't depend on what's around it. */
  private inline(e: Expr): string {
    return new Renderer('', undefined, this.markedSource).latex(e).trim()
  }

  private unmarked(e: Expr): string {
    switch (e.kind) {
      case 'num':
        return hasBase(e.text) ? `\\mathrm{${e.text}}` : e.text
      case 'name':
        return nameLatex(e.text)
      case 'hole':
        return '\\_'
      case 'gap':
        return ''
      case 'paren': {
        const body = this.breaks(e.start, e.body.start) + this.latex(e.body) + this.breaks(e.body.end, e.end)
        return this.hidden.has(e) ? body : brackets(body)
      }
      case 'neg':
        return `-${this.breaks(e.start, e.arg.start)}${this.bracketed(e.arg, PREC.neg, 'last')}`
      case 'not':
        return `\\neg ${this.breaks(e.start, e.arg.start)}${this.bracketed(e.arg, PREC.not, 'last')}`
      // As with fractions, the layout does the grouping, so `√(x + 1)` needs no brackets.
      case 'sqrt':
        return `\\sqrt{${this.unwrapped(e.arg, 'root')}}`
      case 'abs': {
        // Each line is typed by itself, so brackets that depend on another line are drawn.
        if (!this.breaks(e.start, e.end)) {
          if (e.delimiter === '|' && e.body.kind === 'paren' && barsNeedBrackets(e.body)) this.hidden.add(e.body)
          else this.hideEnd(e.body, e.delimiter === '|' ? '|' : 'token')
        }
        const [open, close] = e.delimiter === '|' ? ['\\left|', '\\right|'] : ['\\left\\Vert ', '\\right\\Vert']
        return `${open}${this.breaks(e.start, e.body.start)}${this.latex(e.body)}${this.breaks(e.body.end, e.end)}${close}`
      }
      case 'tuple':
        return `\\left(${e.items.map((item) => this.inline(item)).join(', ')}\\right)`
      case 'typed':
        return `\\left(${this.inline(e.body)} : ${this.type(e.type)}\\right)`
      case 'field':
        return `${this.beforePostfix(e.obj)}.${nameLatex(e.name)}`
      case 'set':
        return `\\left\\{${e.items.map((item) => this.inline(item)).join(', ')}\\right\\}`
      case 'setOf':
        return `\\left\\{${this.binder(e.binder)} \\mid ${this.inline(e.body)}\\right\\}`
      case 'bigOp': {
        const binders = e.binders.map((binder) => this.binder(binder)).join('\\,')
        const last = e.binders.at(-1)!
        const body = this.bracketed(e.body, bigOpPrec(e.op), 'last')
        return `${BIG_OP_LATEX[e.op]}_{${binders}} ${this.breaks(last.end, e.body.start)}${body}`
      }
      case 'integral': {
        const { op, binder, limits, set, measure } = e
        if (measure) this.hideEnd(e.body, '∂')
        // Its lines would be typed separately, and its variable only comes at the end, so it has to be on one line. If it isn't, a break
        // is lost here, and toLatexLines notices.
        const body = new Renderer('', this.hidden, this.markedSource).bracketed(e.body, PREC.integral, 'last')
        const name = this.inline(binder.names[0]!)
        // A type goes below, as for a sum, unless something else is there.
        const isTypeBelow = binder.type && !limits && !set
        const variable = binder.type && !isTypeBelow ? brackets(`${name} : ${this.type(binder.type)}`) : name
        const below = limits ? this.inline(limits.from) : set ? this.inline(set) : isTypeBelow ? this.binder(binder) : ''
        const above = limits ? this.inline(limits.to) : op === '∫⁻' ? '\\lminus' : ''
        // `∂κ a` is drawn as dκ(a)(x) would be, with brackets: d(κ a)(x).
        const of = measure && (measure.kind === 'name' || measure.kind === 'paren' ? this.inline(measure) : brackets(this.inline(measure)))
        const ending = of ? `${of}${binder.type && !isTypeBelow ? variable : brackets(name)}` : variable
        return `\\int${below && `_{${below}}`}${above && `^{${above}}`} ${body}\\,\\differentialD ${ending}`
      }
      case 'relation':
        // A relation on the left without brackets is a chain, as in a = b = c.
        return (
          this.infix(e, RELATION_LATEX[e.op], PREC.relation, PREC.relation + 1, PREC.relation) +
          (e.modulus ? ` \\pmod{${this.inline(e.modulus.n)}}` : '')
        )
      case 'factorial':
        this.hideEnd(e.arg)
        return `${this.beforePostfix(e.arg)}!`
      case 'card':
        return `\\#${this.argument(e.arg)}`
      case 'coe':
        return `${COE_LATEX[e.op]} ${this.breaks(e.start, e.arg.start)}${this.argument(e.arg)}`
      case 'round': {
        const [open, close] = e.op === '⌊' ? ['\\left\\lfloor ', '\\right\\rfloor'] : ['\\left\\lceil ', '\\right\\rceil']
        return `${open}${this.inline(e.body)}${close}${e.isNatural ? '_{+}' : ''}`
      }
      case 'anonymous':
        return `\\left\\langle ${e.items.map((item) => this.inline(item)).join(', ')}\\right\\rangle`
      case 'mark': {
        let arg = e.arg
        let marks = MARK_LATEX[e.op]
        // `aᶜᶜ` has one superscript.
        for (; e.op === 'ᶜ' && arg.kind === 'mark' && arg.op === 'ᶜ'; arg = arg.arg) marks += MARK_LATEX['ᶜ']
        this.hideEnd(arg)
        return `${arg.kind === 'mark' ? brackets(this.latex(arg)) : this.beforePostfix(arg)}^{${marks}}`
      }
      case 'logic': {
        const prec = LOGIC[e.op]
        const symbol = (e.op === '→' || e.op === '->') && !isStatement(e) ? '\\to' : LOGIC_LATEX[e.op]
        return this.infix(e, symbol, prec.left, prec.right, prec.self)
      }
      case 'quantifier': {
        const binders = e.binders.map((binder) => this.binder(binder)).join('\\,')
        const last = e.binders.at(-1)!
        return `${QUANTIFIER_LATEX[e.op]} ${binders},\\; ${this.breaks(last.end, e.body.start)}${this.latex(e.body)}`
      }
      case 'fun': {
        // Any break before the arrow is lost, which toLatexLines notices.
        const arrow = this.source.indexOf(e.arrow, e.binders.at(-1)!.end)
        return `${e.binders.map((binder) => this.binder(binder)).join('\\,')} \\mapsto ${this.breaks(arrow, e.body.start)}${this.latex(e.body)}`
      }
      case 'app':
        return [e.fn, ...e.args]
          .map((part, i, parts) => {
            const breaks = i > 0 ? this.breaks(parts[i - 1]!.end, part.start) : ''
            const next = parts[i + 1]
            if (i > 0 && next && !this.breaks(part.end, next.start)) this.hideEnd(part)
            return breaks + (i > 0 ? this.argument(part) : this.bracketed(part, PREC.atom))
          })
          .join('\\,')
      case 'binary': {
        const prec = BINARY[e.op]
        if ((e.op === '+' || e.op === '-' || (e.op === '^' && e.left.kind === 'paren')) && !this.breaks(e.left.end, this.source.indexOf(e.op, e.left.end))) this.hideEnd(e.left, e.op === '^' ? 'token' : e.op)
        switch (e.op) {
          case '/':
            return `\\frac{${this.unwrapped(e.left, 'top')}}{${this.unwrapped(e.right, 'bottom')}}`
          case '^': {
            // Without brackets, (f x)² would be drawn like f applied to x², (f ∘ g)² like f ∘ g², and (sᶜ)², (↑sᶜ)² and (x⁻¹)² with two exponents.
            const base = e.left.kind === 'app' || e.left.kind === 'binary' || endsWithMark(e.left) ? brackets(this.latex(e.left)) : this.bracketed(e.left, prec.left, prec.self)
            return `${base}^{${isMinusOne(e.right) ? brackets('-1') : this.unwrapped(e.right, 'exponent')}}`
          }
          case '*':
            return this.product(e)
          case "''":
          case "⁻¹'": {
            // Each line is typed by itself, so what the square bracket belongs to has to be on its line. If it isn't, a break is lost here, and toLatexLines notices.
            const base = (['name', 'num', 'hole', 'paren', 'field'].includes(e.left.kind) ? this.latex(e.left) : brackets(this.latex(e.left))).replaceAll('\n', ' ')
            return `${base}${e.op === "''" ? '' : '^{-1}'}\\left[${this.unwrapped(e.right, 'image')}\\right]`
          }
          case '•':
            // `a • -b` must not look like a − b, as in `product`.
            if (e.right.kind === 'neg') return this.join(e, this.bracketed(e.left, prec.left, prec.self), BINARY_LATEX['•']!, brackets(this.latex(e.right)))
            return this.infix(e, BINARY_LATEX['•']!, prec.left, prec.right, prec.self)
          case '\\':
            // Lean refuses `s ∩ t \ u`, but it's drawn as written.
            return this.infix(e, BINARY_LATEX[e.op]!, prec.self, prec.right, prec.self)
          default:
            return this.infix(e, BINARY_LATEX[e.op] ?? e.op, prec.left, prec.right, prec.self)
        }
      }
    }
  }

  /** The line breaks between two source positions. */
  private breaks(from: number, to: number): string {
    return '\n'.repeat(countBreaks(this.source.slice(from, to)))
  }

  private infix(e: InfixExpr, symbol: string, leftPrec: number, rightPrec: number, selfPrec: number): string {
    return this.join(e, this.bracketed(e.left, leftPrec, selfPrec), symbol, this.bracketed(e.right, rightPrec, 'last'))
  }

  private join(e: InfixExpr, left: string, symbol: string, right: string): string {
    const at = this.source.indexOf(e.op, e.left.end)
    const before = this.breaks(e.left.end, at)
    const after = this.breaks(at, e.right.start)
    // With nothing to its left, `+` or `-` would be drawn as a sign, tight against its operand.
    // MathLive ignores `{}` for this.
    const space = e.kind === 'binary' && (before || e.left.kind === 'gap') ? '\\: ' : ''
    return `${left} ${before}${symbol} ${space}${after}${right}`
  }

  private product(e: InfixExpr): string {
    if (wouldBeHex(e.left, e.right)) this.dotted.add(e.left)
    let left = this.bracketed(e.left, PREC.mul, PREC.mul)
    // `n % 2 * k` would be read as n mod 2k, and `a • b * c` as a • (bc). These brackets aren't in the Lean, so they have to be on
    // one line, as each line is typed by itself. If they aren't, a break is lost here, and toLatexLines notices.
    if (e.left.kind === 'binary' && (e.left.op === '%' || e.left.op === '•')) left = brackets(left.replaceAll('\n', ' '))
    // `2 * -1` must not look like 2 − 1.
    const isNegative = e.right.kind === 'neg'
    // `a * b • c` would be read as (ab) • c, and a(b • c), with brackets that aren't in the Lean, as a applied to something.
    const isScaled = e.right.kind === 'binary' && e.right.op === '•'
    const right = isNegative ? brackets(this.latex(e.right)) : isScaled ? brackets(this.latex(e.right).replaceAll('\n', ' ')) : this.bracketed(e.right, PREC.mul + 1, 'last')
    // Across a line break, factors aren't next to each other, so they need a visible operator.
    const isSplit = this.breaks(e.left.end, e.right.start) !== ''
    return isNegative || isScaled || isSplit || this.dotted.has(e) || needsDot(e.left, this.hidden.has(e.right) && e.right.kind === 'paren' ? e.right.body : e.right)
      ? this.join(e, left, '\\cdot', right)
      : `${left} ${right}`
  }

  /**
   * For a tree without `paren` nodes where its structure needs them (WA-style input gives these).
   * `next` is as in toLean's `bracketed`.
   */
  private bracketed(e: Expr, minPrec: number, next: number | 'last' = PREC.atom): string {
    const latex = this.latex(e)
    if (!needsBrackets(e, minPrec, next)) return latex
    // The brackets of `f = fun x ↦ x` aren't in the Lean, so they have to be on one line, as in `product`.
    return brackets(e.kind === 'fun' ? latex.replaceAll('\n', ' ') : latex)
  }

  /** For what a `⁻¹`, `!` or `.symm` comes straight after. */
  private beforePostfix(e: Expr): string {
    return isTakenFrom(e) ? brackets(this.latex(e)) : this.bracketed(e, PREC.atom)
  }

  /** For what a function, `#` or `↑` is applied to. `f x⁻¹` is f of x⁻¹, but it would be read as 1/f(x), and `#s⁻¹` the same. */
  private argument(e: Expr): string {
    return showsInverse(e) ? brackets(this.latex(e)) : this.bracketed(e, PREC.atom)
  }

  /** Hides one pair of brackets at the end of `e`, if they're there because of what comes next. */
  private hideEnd(e: Expr, next: Next = 'token') {
    const end = endNeedingBrackets(e, next)
    // `f (x⁻¹ !) y` keeps its brackets, as `argument` would give it some.
    if (end?.kind === 'paren' && !showsInverse(end.body)) this.hidden.add(end)
  }

  /**
   * For the parts of a fraction and for exponents, where the 2-D layout does the grouping.
   * One pair that Lean's syntax requires, as in `(a + b) / 2`, is dropped. Brackets the user
   * chose to add, as in `(a * b) / 2` or `((a + b)) / 2`, are still shown. So no information is
   * lost: a missing bracket is always one that toLean and fromLatex put back.
   *
   * Line breaks can't be kept here. They're dropped, and toLatexLines notices the shortfall.
   */
  private unwrapped(e: Expr, box: Box): string {
    return new Renderer('', this.hidden, this.markedSource).latex(e.kind === 'paren' && boxNeedsBrackets(e, box) ? e.body : e).trim()
  }

  /** `a\\,b : α`, `x > 0` or `\\left(a\\,b : α\\right)`, all on one line. */
  private binder(b: Binder): string {
    let latex = b.names.map((name) => this.inline(name)).join('\\,')
    if (b.type) latex += ` : ${this.type(b.type)}`
    if (b.predicate) {
      latex += ` ${RELATION_LATEX[b.predicate.op as RelationOp]} ${this.inline(b.predicate.bound)}`
      if (this.markedSource !== undefined) latex = marked(latex, this.markedSource.indexOf(b.predicate.op, b.names.at(-1)!.end))
    }
    return b.bracketed ? `\\left(${latex}\\right)` : latex
  }

  /** A type, in which `→` is always drawn as →. */
  private type(e: Expr): string {
    if (e.kind !== 'logic' || (e.op !== '→' && e.op !== '->')) return this.inline(e)
    const latex = `${this.type(e.left)} \\to ${this.type(e.right)}`
    return this.markedSource === undefined ? latex : marked(latex, symbolOf(e, this.markedSource))
  }
}

type InfixExpr = Extract<Expr, { kind: 'binary' | 'relation' | 'logic' }>

/** Brackets grow to fit their contents, unless those are split over several lines. */
const brackets = (latex: string) => (latex.includes('\n') ? `(${latex})` : `\\left(${latex}\\right)`)

/** What's drawn last. The layout ends a fraction or an exponent. */
function lastDrawn(e: Expr): Expr {
  while (e.kind === 'neg' || e.kind === 'card' || e.kind === 'coe' || (e.kind === 'binary' && e.op !== '/' && e.op !== '^')) e = e.kind === 'binary' ? e.right : e.arg
  return e
}

/** Whether `left` is 0 · x, and with `right` next to it would be a number, as in 0xa. So it's drawn as 0 · xa. */
function wouldBeHex(left: Expr, right: Expr): boolean {
  if (left.kind !== 'binary' || left.op !== '*' || left.right.kind !== 'name' || !/^x$/i.test(left.right.text)) return false
  const zero = lastDrawn(left.left)
  let first = right
  while (first.kind === 'binary' && first.op !== '/') first = first.left
  return zero.kind === 'num' && zero.text === '0' && first.kind === 'name' && /^[a-f]/i.test(first.text)
}

/** Whether two factors would be misread if simply written next to each other. */
function needsDot(left: Expr, right: Expr): boolean {
  const last = lastDrawn(left)
  let first = right
  while (first.kind === 'binary' || first.kind === 'factorial' || first.kind === 'mark' || first.kind === 'coe') first = first.kind === 'binary' ? first.left : first.arg
  return (
    first.kind === 'num' || // 4·3, not 43
    (last.kind === 'num' && hasBase(last.text)) || // 0x1 · a, not 0x1a
    isFunction(right) || // f · (x ↦ x), not f(x ↦ x)
    last.kind === 'app' || // f x · y, not f x y
    first.kind === 'app' ||
    last.kind === 'factorial' || // n! · m, not n! m
    first.kind === 'card' ||
    isWord(last) || // hx · y, not hxy
    isWord(first) ||
    isSameVariable(last, first) // t · t, not tt
  )
}

/** Whether it's drawn with a −1 of its own, outside any brackets, as `x⁻¹` and `x⁻¹ !` are. */
function showsInverse(e: Expr): boolean {
  if (e.kind === 'factorial') return showsInverse(e.arg)
  if (e.kind !== 'mark') return false
  // `x⁻¹ᶜ` is drawn as (x⁻¹)ᶜ.
  return e.op === '⁻¹' || (!(e.arg.kind === 'mark' && e.arg.op === '⁻¹') && showsInverse(e.arg))
}

const endsWithMark = (e: Expr): boolean => e.kind === 'mark' || (e.kind === 'coe' && endsWithMark(e.arg))

/** Whether both are powers of one variable, as in t * t, n * n ^ 3 or x * x⁻¹. */
function isSameVariable(a: Expr, b: Expr): boolean {
  const base = (e: Expr) => (e.kind === 'binary' && e.op === '^' ? e.left : e.kind === 'mark' && e.op === '⁻¹' ? e.arg : e)
  const [x, y] = [base(a), base(b)]
  return x.kind === 'name' && y.kind === 'name' && x.text === y.text
}

const isFunction = (e: Expr): boolean => e.kind === 'fun' || (e.kind === 'paren' && isFunction(e.body))

const isWord = (e: Expr) => e.kind === 'name' && !isSingleLetter(e.text)

/** One letter, optionally with subscript digits and primes: x, x₁, x'. */
export const isSingleLetter = (name: string) => /^\p{L}[₀-₉]*'*$/u.test(name)

function nameLatex(name: string): string {
  if (name in SYMBOL_LATEX) return SYMBOL_LATEX[name]!
  const nonnegative = /^([ℝℚ])≥0(∞?)$/u.exec(name)
  if (nonnegative) return `${nonnegative[1]}_{\\ge 0}${nonnegative[2] ? '^{\\infty}' : ''}`
  if (/^(ℕ∞ω?|ℚ∞)$/u.test(name)) return name.replace('∞', '\\infty ')
  if (!isSingleLetter(name)) return `\\mathrm{${name.replaceAll('_', '\\_')}}`
  const subscript = name.replace(/[^₀-₉]/g, '').replace(/./g, (d) => String(d.charCodeAt(0) - 0x2080))
  const [letter] = name
  const primes = name.replace(/[^']/g, '')
  return (AMBIGUOUS_LETTERS.has(letter!) ? `\\mathit{${letter}}` : letter) + (subscript && `_{${subscript}}`) + primes
}
