/**
 * How the page looks, from the LeanMN settings: the parts that are only style, as variables that `colours.css` and `style.css`
 * use. Shared by the editor and the infoview.
 */

/** What can be given a colour, as in `--lean-<name>`. */
export const COLOURED = ['math', 'variable', 'constant', 'tactic', 'keyword', 'string', 'comment'] as const

export interface Look {
  /** The math's size, as a fraction of the text's. */
  mathSize: number
  /** How much is added to the math's strokes, as a fraction of its size. */
  mathThickness: number
  /** Any CSS colours. Those left out are the page's own. */
  colours: { [K in (typeof COLOURED)[number]]?: string }
  /** The strength of the shading of a name's uses, as a fraction of VS Code's. 0 is none. */
  usesShading: number
}

/** The variables for `look`, without any values that make no sense, so that the page's own are used. */
export function lookVariables(look: Look, isColour: (value: string) => boolean): [name: string, value: string][] {
  const variables: [string, string][] = []
  const number = (name: string, value: number, min: number, max: number, text: (value: number) => string) => {
    if (typeof value === 'number' && value >= min && value <= max) variables.push([name, text(value)])
  }
  number('--math-scale', look.mathSize, 0.3, 5, String)
  number('--math-thickness', look.mathThickness, 0, 0.2, (value) => `${value}em`)
  number('--name-use-strength', look.usesShading, 0, 1, (value) => `${value * 100}%`)
  for (const name of COLOURED) {
    const colour = look.colours[name]
    if (colour && isColour(colour)) variables.push([`--lean-${name}`, colour])
  }
  return variables
}

/** Sets how the page looks, replacing what was set before. */
export function applyLook(look: Look) {
  const { style } = document.documentElement
  for (const name of ['--math-scale', '--math-thickness', '--name-use-strength', ...COLOURED.map((c) => `--lean-${c}`)]) style.removeProperty(name)
  for (const [name, value] of lookVariables(look, (colour) => CSS.supports('color', colour))) style.setProperty(name, value)
}
