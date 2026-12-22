/**
 * Builds the extension into `vscode/dist`: the page with Vite (`dist/webview`), and the extension and
 * its tests with esbuild, as VS Code loads them as single CommonJS files.
 */
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build as esbuild } from 'esbuild'
import { build as viteBuild } from 'vite'

const here = import.meta.dirname
const dist = resolve(here, 'dist')

await rm(dist, { recursive: true, force: true })

await viteBuild({
  root: resolve(here, 'webview'),
  // Links are relative, and the extension sets a <base> for them.
  base: './',
  logLevel: 'warn',
  // The page is loaded from disk, so one large file is fine.
  build: { outDir: resolve(dist, 'webview'), emptyOutDir: true, chunkSizeWarningLimit: 5000 },
})

const bundle = (entry: string, outfile: string) =>
  esbuild({
    entryPoints: [resolve(here, entry)],
    outfile: resolve(dist, outfile),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    // playwright-core is loaded from node_modules when the tests run.
    external: ['vscode', 'playwright-core'],
    sourcemap: true,
    define: { BUILT_AT: JSON.stringify(new Date().toISOString()) },
    logLevel: 'warning',
  })

await bundle('src/extension.ts', 'extension.cjs')
await bundle('test/suite.ts', 'test/suite.cjs')
await bundle('test/leanSuite.ts', 'test/leanSuite.cjs')

// The infoview's page: our host for the Lean extension's infoview, which it loads from that extension.
await esbuild({
  entryPoints: [resolve(here, 'infoview/main.ts')],
  outfile: resolve(dist, 'infoview/infoview.js'),
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  // The math fonts. The style sheet goes in `infoview.css`, next to the script.
  loader: { '.woff2': 'file' },
  sourcemap: true,
  logLevel: 'warning',
})

console.log(`Built the extension in ${dist}`)
