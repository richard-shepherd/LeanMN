/**
 * Notices when the page is slow to respond, for LeanMN's output, as sluggishness is hard to catch in a test. The browser times each
 * frame anyway, and only says when one is slow, so this costs nothing otherwise. Used by the editor's page and the infoview's.
 *
 * It says what kind of thing was slow, and for how long, but never what was typed. The browser doesn't report anything under 50 ms, nor
 * what's slow outside the page, in VS Code or Lean.
 */

/** Slower than this, in ms, is worth noting: about three frames. The browser's own limit for a frame. */
const SLOW_MS = 50
/** Slow moments this close together, in ms, are noted as one, and no more often than this, so that a bad patch isn't made worse. */
const TOGETHER_MS = 1000
/** How long after the page starts, in ms, it's expected to be slow. */
const STARTING_MS = 5000

/** An input that was slow to be shown. */
interface SlowInput extends PerformanceEntry {
  processingStart: number
  processingEnd: number
}
/** A slow frame, with the scripts that ran in it. Not in TypeScript's own types yet. */
interface SlowFrame extends PerformanceEntry {
  styleAndLayoutStart: number
  scripts: { duration: number; invoker: string }[]
}

/** One line about some slow moments: the slowest frame, with where its time went, and the inputs that waited. */
export function describeSlow(inputs: Pick<SlowInput, 'name' | 'duration'>[], frames: Pick<SlowFrame, 'startTime' | 'duration' | 'styleAndLayoutStart' | 'scripts'>[]): string {
  const parts: string[] = []
  const slowest = (of: string) => Math.max(...inputs.filter(({ name }) => name === of).map(({ duration }) => duration))
  const names = [...new Set(inputs.map(({ name }) => name))]
  if (names.length > 0) parts.push(names.map((name) => `${name} shown after ${Math.round(slowest(name))} ms`).join(', '))
  const frame = frames.toSorted((a, b) => b.duration - a.duration)[0]
  if (frame) {
    const { startTime, duration, styleAndLayoutStart, scripts } = frame
    const script = scripts.toSorted((a, b) => b.duration - a.duration)[0]
    const layout = styleAndLayoutStart > 0 ? startTime + duration - styleAndLayoutStart : 0
    // A script that isn't a handler is named by its address, which is long and says little.
    const by = script && ` (longest ${/^\w+:\/\//.test(script.invoker) ? 'a script' : script.invoker} ${Math.round(script.duration)} ms)`
    parts.push(`a frame took ${Math.round(duration)} ms: scripts ${Math.round(scripts.reduce((sum, s) => sum + s.duration, 0))} ms${by ?? ''}, layout ${Math.round(layout)} ms`)
  }
  if (frames.length > 1) parts.push(`${frames.length} slow frames`)
  return `Slow: ${parts.join('; ')}.`
}

/** Calls `note` with a line about each slow moment, with the time it began, from a while after the page starts. */
export function noteSlowMoments(note: (message: string) => void) {
  let inputs: SlowInput[] = []
  let frames: SlowFrame[] = []
  let timer: ReturnType<typeof setTimeout> | undefined
  const report = () => {
    timer = undefined
    const began = Math.min(...[...inputs, ...frames].map(({ startTime }) => startTime))
    const message = `${new Date(performance.timeOrigin + began).toLocaleTimeString()} ${describeSlow(inputs, frames)}`
    inputs = []
    frames = []
    note(message)
  }
  const watch = <T extends PerformanceEntry>(type: string, options: object, add: (entry: T) => void) => {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as T[]) {
        // Out of sight, the browser hardly draws at all.
        if (entry.duration < SLOW_MS || entry.startTime < STARTING_MS || document.hidden) continue
        add(entry)
        timer ??= setTimeout(report, TOGETHER_MS)
      }
    }).observe({ type, ...options })
  }
  watch<SlowInput>('event', { durationThreshold: SLOW_MS }, (entry) => inputs.push(entry))
  watch<SlowFrame>('long-animation-frame', {}, (entry) => frames.push(entry))
}
