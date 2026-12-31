import { readFileSync } from 'node:fs'
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib'
import { describe, expect, test, vi } from 'vitest'
import { familyName } from '../../apps/pdf/src/main/font-instance'
import { applyTextInserts, fallbackFontFor } from '../../apps/pdf/src/main/text-edit'
import type { TextInsertInput } from '../../apps/pdf/src/shared/ipc'
import { insertByName } from '../apps/pdf-font-choice'
import { findSystemFont } from '../runtime/stub/pdf-font-locate'

vi.mock('../../apps/pdf/src/main/font-locate', () => import('../runtime/stub/pdf-font-locate'))
vi.mock('../runtime/fetch-sync', () => ({
  fetchSync: (url: string) =>
    readFileSync(
      url.startsWith('/@fs/')
        ? new URL(`file://${url.slice('/@fs'.length)}`)
        : new URL(`..${url}`, import.meta.url),
    ),
}))
vi.mock('node:fs', async (load) => {
  const fs = await load<typeof import('node:fs')>()
  const isInFolderMissingInBrowser = (path: unknown) =>
    /^(\/System|\/usr\/share|C:\\Windows)/.test(String(path))
  const readFileSync = ((path, options) => {
    if (isInFolderMissingInBrowser(path)) throw new Error(`ENOENT: ${String(path)}`)
    return fs.readFileSync(path, options)
  }) as typeof fs.readFileSync
  return { ...fs, readFileSync }
})

const insert = (text: string, font?: string): TextInsertInput => ({
  pageIndex: 0,
  origin: [40, 100],
  text,
  fontSize: 12,
  color: [0, 0, 0],
  font,
})

async function fontsAfter(inserts: TextInsertInput[]): Promise<string[]> {
  const document = await PDFDocument.create()
  document.addPage([400, 400])
  const { bytes, skipped } = await applyTextInserts(await document.save(), inserts)
  expect(skipped).toEqual([])
  const objects = (await PDFDocument.load(bytes)).context.enumerateIndirectObjects()
  return objects
    .flatMap(([, object]) => (object instanceof PDFDict ? [object] : []))
    .filter((dict) => dict.get(PDFName.of('Subtype')) === PDFName.of('Type0'))
    .map((dict) => dict.lookup(PDFName.of('BaseFont'), PDFName).decodeText())
    .sort()
}

const TEXTS: [string | undefined, string][] = [
  [undefined, 'LiberationSans'],
  ['times', 'LiberationSerif'],
]

describe('GenOffice alone (docs/upstream.md says what to remove when it fails)', () => {
  test('draws a new Latin text in the font of a Korean one that is saved with it', async () => {
    expect(await fontsAfter([insert('Paid'), insert('완료')])).toEqual(['ClaraSansKR-Regular'])
  })
})

describe('with the fonts named', () => {
  test.each(TEXTS)('a Latin text in %s keeps its font beside a Korean one', async (font, own) => {
    const inserts = [insert('Paid', font), insert('완료', font)].map(insertByName)
    expect(await fontsAfter(inserts)).toEqual(['ClaraSansKR-Regular', own])
  })
})

test.each([
  ['ArialMT', '', 'Liberation Sans', 400],
  ['Arial-BoldItalicMT', 'Arial', 'Liberation Sans', 700],
  ['Helvetica-Bold', 'Helvetica', 'Liberation Sans', 700],
  ['TimesNewRomanPSMT', 'Times New Roman', 'Liberation Serif', 400],
  ['TimesNewRomanPS-BoldMT', '', 'Liberation Serif', 700],
  ['Times-Roman', '', 'Liberation Serif', 400],
  ['CourierNewPS-BoldMT', '', 'Liberation Mono', 700],
  ['Calibri', 'Calibri', 'Carlito', 400],
  ['Cambria-Bold', 'Cambria', 'Caladea', 700],
  ['Georgia-Bold', 'Georgia', 'Liberation Serif', 700],
  ['Verdana-Bold', 'Verdana', 'Liberation Sans', 700],
])('%s is replaced by a font of the same kind and weight', (psName, family, name, weight) => {
  const font = findSystemFont(psName, family)!
  expect(familyName(font)).toContain(name)
  const table = [...Array(font.readUInt16BE(4)).keys()]
    .map((index) => 12 + 16 * index)
    .find((at) => font.toString('latin1', at, at + 4) === 'OS/2')!
  expect(font.readUInt16BE(font.readUInt32BE(table + 8) + 4)).toBe(weight)
})

test('every syllable, usual symbol and common Hanja has a font, and an emoji has none', () => {
  const syllables = Array.from({ length: 11_172 }, (_, index) =>
    String.fromCodePoint(0xac00 + index),
  )
  expect(syllables.at(-1)).toBe('힣')
  const covering = fallbackFontFor(
    [...syllables, ...'㎡①⑮㈜₩※→□℃㎏「」甲乙丙丁契約書漢字'].join(''),
  )
  expect(familyName(covering!)).toBe('Clara Sans KR')
  expect(fallbackFontFor('😀')).toBeNull()
})
