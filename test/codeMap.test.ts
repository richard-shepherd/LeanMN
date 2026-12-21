/** Checks that `_notes/code-map.md` keeps up with the files. It can't tell whether what it says about them is right. */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

const root = resolve(import.meta.dirname, '..')
const map = readFileSync(resolve(root, '_notes/code-map.md'), 'utf8')
const quoted = (text: string) => [...text.matchAll(/`([^`\n]+)`/g)].map(([, name]) => name!)

/** Folders whose files the map lists, each in a section of its own. */
const FOLDERS = ['src/core', 'src/editor', 'src/ui', 'vscode/src', 'vscode/webview', 'vscode/infoview', 'scripts']
const sourceFiles = (folder: string) => readdirSync(resolve(root, folder)).filter((name) => name.endsWith('.ts'))

test.each(FOLDERS)('the code map lists exactly the files in %s', (folder) => {
  const section = map.split(/^## /m).find((part) => part.startsWith(`\`${folder}/\``)) ?? ''
  const listed = quoted(section.slice(section.indexOf('\n'))).filter((name) => /^\w+$/.test(name))
  expect(listed.sort()).toEqual(sourceFiles(folder).map((name) => name.replace(/\.ts$/, '')).sort())
})

test('the code map covers every folder of source files', () => {
  const folders = ['src', 'vscode']
    .flatMap((top) => readdirSync(resolve(root, top), { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
    .map((entry) => entry.parentPath.slice(root.length + 1).replaceAll('\\', '/'))
    .filter((folder) => !/^vscode($|\/(dist|test|node_modules)($|\/))/.test(folder))
  expect([...new Set(folders)].filter((folder) => !FOLDERS.includes(folder))).toEqual([])
})

test('other files named in the code map exist', () => {
  const places = ['', '_notes', 'test', ...FOLDERS]
  const named = quoted(map).filter((name) => /^[\w./-]+\.(ts|css|json|md)$/.test(name))
  expect(named.length).toBeGreaterThan(10)
  expect(named.filter((name) => !places.some((place) => existsSync(resolve(root, place, name))))).toEqual([])
})
