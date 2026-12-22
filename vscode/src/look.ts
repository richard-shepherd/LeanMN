/** The settings for how the math and the text look, and what's drawn (`leanMN.math.*`, `leanMN.colors.*` and so on). */
import * as vscode from 'vscode'
import type { EditorLook } from '../../src/editor/host.ts'
import { COLOURED, type Look } from '../../src/ui/look.ts'
import { settingColour } from './lineNumbers.ts'

const SECTIONS = ['leanMN.math', 'leanMN.colors', 'leanMN.nameUses', 'leanMN.dimTactics']

export const changesLook = (event: vscode.ConfigurationChangeEvent) => SECTIONS.some((section) => event.affectsConfiguration(section))

/** What the editor and the infoview share. */
export function sharedLook(): Look {
  const settings = vscode.workspace.getConfiguration('leanMN')
  const colours: Look['colours'] = {}
  for (const name of COLOURED) {
    const colour = settingColour(settings.get<string>(`colors.${name}`))
    if (colour) colours[name] = colour
  }
  return {
    mathSize: settings.get<number>('math.size', 1.1),
    mathThickness: settings.get<number>('math.thickness', 0.01),
    usesShading: settings.get<number>('nameUses.shading', 0.5),
    colours,
  }
}

export function editorLook(): EditorLook {
  const settings = vscode.workspace.getConfiguration('leanMN')
  return {
    ...sharedLook(),
    drawsCommentMath: settings.get<boolean>('math.inComments', true),
    showsPreview: settings.get<boolean>('math.livePreview', true),
    dimsTactics: settings.get<boolean>('dimTactics', false),
  }
}
