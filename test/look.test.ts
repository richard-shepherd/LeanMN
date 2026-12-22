import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { COLOURED, lookVariables, type Look } from '../src/ui/look.ts'

const usual: Look = { mathSize: 1.1, mathThickness: 0.01, usesShading: 0.5, colours: {} }
const isColour = (value: string) => value !== 'bad'

test('settings that make no sense are left out, so the usual look is kept', () => {
  expect(lookVariables({ mathSize: 0, mathThickness: -1, usesShading: 7, colours: { math: 'bad', comment: 'red' } }, isColour)).toEqual([['--lean-comment', 'red']])
  expect(lookVariables({ ...usual, mathSize: '2' as never }, isColour).map(([name]) => name)).not.toContain('--math-scale')
})

test("the settings' defaults are the style sheets'", () => {
  const css = readFileSync('src/ui/colours.css', 'utf8') + readFileSync('src/ui/style.css', 'utf8')
  for (const [name, value] of lookVariables(usual, isColour)) expect(css).toContain(`${name}: ${value};`)
  const { properties } = JSON.parse(readFileSync('vscode/package.json', 'utf8')).contributes.configuration
  expect(properties['leanMN.math.size'].default).toBe(usual.mathSize)
  expect(properties['leanMN.math.thickness'].default).toBe(usual.mathThickness)
  expect(properties['leanMN.nameUses.shading'].default).toBe(usual.usesShading)
  for (const name of COLOURED) expect(properties[`leanMN.colors.${name}`].default).toBe('')
})
