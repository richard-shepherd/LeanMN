/**
 * `npm run package:vscode`: packs what's built in `dist` into `dist/lean-mn.vsix`, which VS Code installs. Run after `build.ts`.
 * The files are listed here, not left out by a `.vscodeignore`, so that nothing new gets in by accident.
 */
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createVSIX } from '@vscode/vsce'

const here = import.meta.dirname
const root = resolve(here, '..')
const packagePath = resolve(here, 'dist/lean-mn.vsix')

const staging = await mkdtemp(join(tmpdir(), 'lean-mn-package-'))
try {
  const manifest = JSON.parse(await readFile(resolve(here, 'package.json'), 'utf8')) as { version: string }
  // The number of commits is the last part of the version, as VS Code may refuse to install the version that's running again.
  const commits = execFileSync('git', ['rev-list', '--count', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  manifest.version = manifest.version.replace(/\d+$/, commits)
  await writeFile(join(staging, 'package.json'), JSON.stringify(manifest, null, 2))
  for (const name of ['README.md', 'LICENSE']) await cp(resolve(root, name), join(staging, name))
  for (const name of ['extension.cjs', 'webview', 'infoview'])
    await cp(resolve(here, 'dist', name), join(staging, 'dist', name), { recursive: true, filter: (path) => !path.endsWith('.map') })
  // Everything is bundled, so there are no dependencies to pack.
  await createVSIX({ cwd: staging, packagePath, dependencies: false, allowMissingRepository: true })
  console.log(`Packed version ${manifest.version}`)
} finally {
  await rm(staging, { recursive: true, force: true })
}
