import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const web = fileURLToPath(new URL('..', import.meta.url))
const FOLDERS = ['apps', 'cli', 'demo', 'embed', 'library', 'pdf', 'runtime', 'scripts']
const sourcesIn = (folder: string) =>
  readdirSync(`${web}${folder}`, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(?:tsx?|m[jt]s)$/.test(name) && !name.includes('node_modules'))
    .map((name) => `${folder}/${name}`)
const sourcesBeside = readdirSync(web).filter((name) => name.endsWith('.ts'))

test('only these files know of text recognition, so that it can be taken out', () => {
  const known = [...sourcesBeside, ...FOLDERS.flatMap(sourcesIn)].filter((name) =>
    /\bocr\/(?:build|interrupted-pass|main-ocr|may-recognize|models|ocr-|recogni|saved-words|scans)/.test(
      readFileSync(`${web}${name}`, 'utf8'),
    ),
  )
  expect(known.sort()).toEqual([
    'apps/pdf-convert.ts',
    'apps/pdf-converter.worker.ts',
    'apps/pdf.worker.ts',
    'pdf-build.ts',
    'runtime/stub/pdf-ribbon.tsx',
    'scripts/copied.mjs',
    'vite.config.ts',
  ])
})
