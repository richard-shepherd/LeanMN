import { expect, test } from 'vitest'
import { describeSlow } from '../src/ui/slowMoments.ts'

const frame = (startTime: number, duration: number, scripts: { duration: number; invoker: string }[]) => ({ startTime, duration, styleAndLayoutStart: startTime + duration - 10, scripts })

test('says what waited, and where the time of the slowest frame went', () => {
  const inputs = [{ name: 'keydown', duration: 88 }, { name: 'keydown', duration: 104 }, { name: 'beforeinput', duration: 96 }]
  const frames = [frame(6000, 60, []), frame(6100, 95.4, [{ duration: 20, invoker: 'TimerHandler:setTimeout' }, { duration: 61, invoker: 'DIV.cm-content.onkeydown' }])]
  expect(describeSlow(inputs, frames)).toBe(
    'Slow: keydown shown after 104 ms, beforeinput shown after 96 ms; a frame took 95 ms: scripts 81 ms (longest DIV.cm-content.onkeydown 61 ms), layout 10 ms; 2 slow frames.',
  )
})

test('either can come alone, and a script is not named by its address', () => {
  expect(describeSlow([{ name: 'click', duration: 56 }], [])).toBe('Slow: click shown after 56 ms.')
  expect(describeSlow([], [frame(6000, 70, [{ duration: 50, invoker: 'https://a.b/c.js' }])])).toBe('Slow: a frame took 70 ms: scripts 50 ms (longest a script 50 ms), layout 10 ms.')
})
