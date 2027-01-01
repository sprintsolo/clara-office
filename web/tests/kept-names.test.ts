import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { isKeptFile, KEPT_TEXTS, NAMES_LEFT_OUT, nameOfKeptFile } from '../runtime/kept-names'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const sources = globSync(
  '{apps/{docs,sheets,slides,pdf}/src/renderer,packages/ui/src}/**/*.{ts,tsx}',
  {
    cwd: repo,
  },
)
  .filter((path) => !path.includes('.test.'))
  .map((path) => readFileSync(repo + path, 'utf8'))

const STORES =
  /[sS]torage|useStoredFlag|usePaneWidth|useAutoSavePref|Ribbon(?:Collapse|Density)|PanelWidth|RECENT_FUNCTIONS_KEY/
const NAME =
  /['"]((?:ai-(?:docs|excel|sheets|slides)-|aidocs\.|aipdf\.|aisheets\.|aislides\.|docs[.-]|genoffice\.(?:docs|sheets)\.|genoffice-pdf-|sheets\.|sheets-ai-|slides[.-]|slides:recent-)[\w.:-]+)['"]/g
const NOT_IN_STORAGE = [
  'ai-docs-commit-tables',
  'ai-docs-edit-inline-math',
  'ai-docs-run-done',
  'docs-crop-active',
  'docs-inline-pic-copy',
  'docs-inline-pic-moving',
  'docs-run-pic-dragging',
  'slides-qc',
  'slides-qc-look',
]

test('every name under which GenOffice keeps something is on one of the lists', () => {
  const found = new Set(
    sources
      .filter((source) => STORES.test(source))
      .flatMap((source) => [...source.matchAll(NAME)].map(([, name]) => name!)),
  )
  const listed = [...KEPT_TEXTS, ...NAMES_LEFT_OUT, ...NOT_IN_STORAGE]
  expect([...found].filter((name) => !listed.includes(name))).toEqual([])
  expect(
    listed.filter((name) => !name.startsWith('clara-office:') && !found.has(name)).sort(),
  ).toEqual([])
})

test('nothing is on both lists', () => {
  expect(KEPT_TEXTS.filter((name) => NAMES_LEFT_OUT.includes(name))).toEqual([])
})

test('of the files on the disk only templates, themes and signatures are kept', () => {
  expect(nameOfKeptFile('/home/.app/Templates/Letter.dotx')).toBe('Templates/Letter.dotx')
  expect(nameOfKeptFile('/home/.app/Themes/Blue.thmx')).toBe('Themes/Blue.thmx')
  expect(nameOfKeptFile('/home/.app/pdf-signatures.json')).toBe('pdf-signatures.json')
  for (const path of [
    '/work/Letter.dotx',
    '/work/pdf-signatures.json',
    '/home/.app/Templates/Letter.docx',
    '/home/.app/Templates/Letter.dotx.1a2b.tmp',
    '/home/.app/Templates/folder/Letter.dotx',
    '/home/.app/slides-autosave/1a2b.pptx',
    '/home/.app/originals/report.docx',
  ])
    expect(nameOfKeptFile(path)).toBeUndefined()
  expect(isKeptFile('Templates/../report.docx')).toBe(false)
})
