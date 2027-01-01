import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { LANGS } from '../../packages/i18n/src'
import { APP_NAME, renameSource } from '../own-name'

const repo = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const read = (rel: string) => readFileSync(resolve(repo, rel), 'utf8')

describe('own-name transform', () => {
  test('renames every user-facing GenOffice string in all 23 interface languages', () => {
    const ribbonDir = 'apps/slides/src/renderer/i18n/ribbon'
    const ribbonFiles = readdirSync(resolve(repo, ribbonDir))
      .filter((name) => name.endsWith('.ts'))
      .map((name) => `${ribbonDir}/${name}`)
    expect(ribbonFiles).toHaveLength(LANGS.length)

    const targets = [
      'apps/docs/src/main/docs-main.ts',
      'apps/docs/src/renderer/App.tsx',
      'apps/docs/src/renderer/i18n/strings-zotero.ts',
      'apps/pdf/src/main/save-pdf.ts',
      'apps/pdf/src/renderer/NoteMargin.tsx',
      'apps/sheets/src/main/sheets-main.ts',
      'apps/sheets/src/renderer/threaded-comments.ts',
      'apps/slides/src/main/slides-main.ts',
      'apps/slides/src/main/i18n-main.ts',
      ...ribbonFiles,
      'packages/electron-utils/src/app-menu.ts',
      'packages/docx-engine/src/doc-properties.ts',
      'packages/docx-engine/src/compare.ts',
      'packages/xlsx-gateway/src/gateway/xlsx-redaction.ts',
    ]

    for (const rel of targets) {
      const result = renameSource(rel, read(rel))
      expect(result.changed, rel).toBe(true)
      expect(result.code, rel).toContain(APP_NAME)
    }

    const docsMain = renameSource(
      'apps/docs/src/main/docs-main.ts',
      read('apps/docs/src/main/docs-main.ts'),
    ).code
    expect(docsMain).toContain('Clara Office edits .docx, not Word 97-2003 documents.')
    expect(docsMain).not.toMatch(/docImportDetail:\s*\n?\s*['"][^'"]*GenOffice/)
    expect(docsMain).not.toMatch(/odtImportDetail:\s*\n?\s*['"][^'"]*GenOffice/)

    const appMenu = renameSource(
      'packages/electron-utils/src/app-menu.ts',
      read('packages/electron-utils/src/app-menu.ts'),
    ).code
    const aboutMatches = [...appMenu.matchAll(/about:\s*'([^']+)'/g)].map(([, text]) => text)
    expect(aboutMatches).toHaveLength(LANGS.length)
    for (const label of aboutMatches) {
      expect(label).toContain(APP_NAME)
      expect(label).not.toContain('GenOffice')
    }

    const docProps = renameSource(
      'packages/docx-engine/src/doc-properties.ts',
      read('packages/docx-engine/src/doc-properties.ts'),
    ).code
    expect(docProps).toContain("export const NEW_DOCUMENT_APPLICATION = 'Clara Office'")
  })

  test('never alters file identifiers that GenOffice needs to recognise its own features', () => {
    const cover = read('apps/docs/src/renderer/editor/cover-pages.ts')
    expect(renameSource('apps/docs/src/renderer/editor/cover-pages.ts', cover).code).toBe(cover)
    expect(cover).toContain("'_GenOfficeCoverPage'")
    expect(cover).toContain("'_GenOfficeCoverPageEnd'")

    const redaction = renameSource(
      'packages/xlsx-gateway/src/gateway/xlsx-redaction.ts',
      read('packages/xlsx-gateway/src/gateway/xlsx-redaction.ts'),
    ).code
    expect(redaction).toContain(
      "'https://schemas.genspark.ai/genoffice/2026/relationships/redactions'",
    )
    expect(redaction).toContain('version of Clara Office only understands')
    expect(redaction).toContain('Clara Office only understands')

    const savePdf = renameSource(
      'apps/pdf/src/main/save-pdf.ts',
      read('apps/pdf/src/main/save-pdf.ts'),
    ).code
    expect(savePdf).toContain("'Clara Office'")
    expect(savePdf).toContain("'GenOfficeStaticFormFills'")
    expect(savePdf).toContain("'GenOfficeFormField'")

    const smartart = read('packages/docx-engine/src/smartart.ts')
    expect(renameSource('packages/docx-engine/src/smartart.ts', smartart).code).toBe(smartart)
    expect(smartart).toContain("'urn:genoffice/officeart/quickstyle/smartart'")

    const pivot = read('packages/xlsx-gateway/src/gateway/xlsx-pivot-add.ts')
    expect(renameSource('packages/xlsx-gateway/src/gateway/xlsx-pivot-add.ts', pivot).code).toBe(
      pivot,
    )
    expect(pivot).toContain('refreshedBy="genoffice"')
  })

  test('brand marks keep their exact dot color and NOTICE states the Apache-2.0 Section 6 trademark exclusion', () => {
    for (const file of [
      'web/apps/brand/clara-monogram-icon.svg',
      'web/apps/brand/clara-wordmark-on-light.svg',
      'web/apps/brand/clara-wordmark-on-dark.svg',
    ]) {
      const svg = read(file)
      expect(svg, file).toContain('fill="#7033FF"')
    }

    const notice = read('NOTICE')
    expect(notice).toContain('https://github.com/genspark-ai/genoffice')
    expect(notice).toContain('Section 6, Trademarks')
    expect(notice).toContain('Clara name and logo marks')
  })
})
