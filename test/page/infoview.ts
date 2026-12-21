/** The page for the browser tests of drawing goals: elements as the Lean extension's infoview has them, without React. */
import { GoalDrawing } from '../../vscode/infoview/drawGoals.ts'
import '../../vscode/infoview/infoview.css'

declare global {
  var infoviewErrors: string[]
  var goals: GoalDrawing
  /** A goal's HTML, as the infoview has it. */
  var goalHtml: (hypotheses: [name: string, type: string, value?: string][], target: string) => string
}

const term = (html: string) => `<span class="font-code">${html}</span>`

globalThis.infoviewErrors = []
globalThis.goalHtml = (hypotheses, target) => `<div class="font-code tl pre-wrap bl bw1 pl1 b--transparent mb3">${hypotheses
  .map(([name, type, value]) => `<div><strong class="goal-hyp"><span>${name}</span> </strong>: ${term(type)}${value ? ` := ${term(value)}` : ''}</div>`)
  .join('')}<div data-is-goal="true"><strong class="goal-vdash">⊢ </strong>${term(target)}</div></div>`
globalThis.goals = new GoalDrawing(document.querySelector<HTMLElement>('#react_root')!, (message) => globalThis.infoviewErrors.push(message))
