/**
 * Runs everything `npm test` and `npm run typecheck` do, faster: the browser tests, which take most of the time, in
 * five parts at once, next to the unit tests and the typecheck. Run with `npm run check`. It fails if
 * anything fails, or if the parts don't add up to every browser test.
 */
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'

/** Five took 88 seconds, and three 129 (session 69). With six, each browser test ran about twice as slowly, when there were fewer. */
const PARTS = 5
const BROWSER_TESTS = 'test/browser.test.ts'
const root = resolve(import.meta.dirname, '..')

/** Runs a package's command with Node itself, as a shell would change the quotes and brackets in test names. */
function run(script: string, args: string[]): Promise<{ ok: boolean; output: string }> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [resolve(root, 'node_modules', script), ...args], {
      cwd: root,
      env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: undefined },
    })
    let output = ''
    child.stdout.on('data', (data) => (output += data))
    child.stderr.on('data', (data) => (output += data))
    child.on('error', fail)
    child.on('close', (code) => done({ ok: code === 0, output }))
  })
}
const vitest = (...args: string[]) => run('vitest/vitest.mjs', args)

// Without `--no-static-parse` it only searches the file's text, and gets some names wrong.
const list = await vitest('list', BROWSER_TESTS, '--json', '--no-static-parse')
if (!list.ok) throw new Error(`The browser tests couldn't be listed:\n${list.output}`)
const names = (JSON.parse(list.output.slice(list.output.indexOf('['))) as { name: string }[]).map(({ name }) => name)

const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const parts = Array.from({ length: PARTS }, (_, part) => names.filter((_, i) => i % PARTS === part))
const [types, units, ...browser] = await Promise.all([
  run('typescript/bin/tsc', ['--noEmit']),
  vitest('run', '--exclude', BROWSER_TESTS),
  ...parts.map((part) => vitest('run', BROWSER_TESTS, '-t', `^(${part.map(escaped).join('|')})$`)),
])

const passed = ({ output }: { output: string }) => Number(/^\s*Tests .*?(\d+) passed/m.exec(output)?.[1] ?? 0)
const inBrowser = browser.reduce((sum, result) => sum + passed(result), 0)
for (const { ok, output } of [types, units, ...browser]) if (!ok) console.log(output)
console.log(`Typecheck: ${types.ok ? 'passed' : 'FAILED'}`)
console.log(`Unit tests: ${passed(units)} passed${units.ok ? '' : ', some FAILED'}`)
console.log(`Browser tests: ${inBrowser} of ${names.length} passed`)
if (![types, units, ...browser].every(({ ok }) => ok) || names.length === 0 || inBrowser !== names.length) process.exitCode = 1
