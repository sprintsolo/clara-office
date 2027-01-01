import { PDFDocument } from 'pdf-lib'
import { describe, expect, test } from 'vitest'
import {
  applySaveRequest,
  extractPagesBytes,
  insertPdfBytes,
  mergePdfBytes,
  replacePagesBytes,
  splitPdfBytes,
} from '../../apps/pdf/src/main/save-pdf'
import { pdfOf, withTags, withXfa } from '../library/files/tests/pdfs'
import { fileWithParts, partsOf } from './pdf-parts'
import { edited } from './locked-pdfs'

const contract = fileWithParts({
  ...{ title: 'Contract', value: 'Kim', attached: 'of the contract', places: [0, 2] },
})
const annex = fileWithParts({
  ...{ title: 'Annex', value: 'Lee', attached: 'of the annex', places: [1, 0] },
})

const added = {
  'adds a file at the end': async () => (await mergePdfBytes(contract, [annex])).merged,
  'inserts a file': async () => (await insertPdfBytes(contract, annex, 2)).merged,
  'replaces pages by a file': async () => {
    const four = (await insertPdfBytes(contract, withTags(), 2)).merged
    return (await replacePagesBytes(four, annex, [3])).merged
  },
}

describe.each(Object.entries(added))('GenOffice alone %s', (_, make) => {
  test('without its bookmarks', async () => {
    const { bookmarks } = await partsOf(await make())
    expect(bookmarks).toEqual(['Contract 1 → 0', 'Contract 2 → 1', 'Contract 3 → 2'])
  })

  test('without its fields in the form', async () => {
    const { fields } = await partsOf(await make())
    expect(fields).toEqual(['name = Kim on 0', 'name = Kim on 2'])
  })

  test('without the files that are attached to it', async () => {
    const { attachments } = await partsOf(await make())
    expect(attachments).toEqual(['prices.csv: of the contract'])
  })

  test('with links that lead to pages of the first file', async () => {
    const { links } = await partsOf(await make())
    expect(links).toEqual(['0 → 2', '0 → 1', '3 → 2', '3 → 0'])
  })

  test('without its page labels', async () => {
    const { labels } = await partsOf(await make())
    expect(labels).toEqual(['i', 'ii', '1', '2', '3', '4'])
  })
})

test('GenOffice alone adds a file without the first part of the addresses of its links', async () => {
  const link = `<< /Type /Annot /Subtype /Link /Rect [20 20 90 40]
    /A << /S /URI /URI (terms.html) >> >>`
  const base = '/URI << /Base (https://example.com/legal/) >>'
  const site = pdfOf([{ entries: '/Annots [100 0 R]' }], [link], base)
  const { merged } = await mergePdfBytes(contract, [site])
  const written = Buffer.from(merged).toString('latin1')
  expect(written).toContain('terms.html')
  expect(written).not.toContain('example.com')
})

describe.each([
  ['extracts pages', () => extractPagesBytes(contract, [0, 1, 2])],
  ['splits a file', async () => (await splitPdfBytes(contract, 3))[0]!],
])('GenOffice alone %s', (_, make) => {
  test('without what belongs to them, and with links that lead to the wrong page', async () => {
    const { texts, layers: _, ...parts } = await partsOf(await make())
    expect(texts).toHaveLength(3)
    expect(parts).toEqual({
      ...{ bookmarks: [], fields: [], attachments: [], labels: null, places: [] },
      links: ['0 → -1', '0 → 0'],
    })
  })
})

const withoutPage = async (source: Uint8Array, page: number) =>
  applySaveRequest(source, edited({ markups: [], deletedPages: [page] }))

describe('GenOffice alone deletes a page', () => {
  test('and has bookmarks that lead to the wrong place', async () => {
    const { bookmarks } = await partsOf((await withoutPage(contract, 1)).bytes)
    expect(bookmarks).not.toEqual(['Contract 1 → 0', 'Contract 3 → 1'])
  })

  test('and gives the pages behind it the labels of others', async () => {
    const { labels } = await partsOf((await withoutPage(contract, 1)).bytes)
    expect(labels).toEqual(['i', 'ii'])
  })

  test('and says nothing about the older form that it leaves out', async () => {
    const { merged } = await insertPdfBytes(withXfa(), annex, 0)
    const { bytes, ...answer } = await withoutPage(merged, 1)
    expect(Buffer.from(merged).includes('/XFA')).toBe(true)
    expect(Buffer.from(bytes).includes('/XFA')).toBe(false)
    expect(JSON.stringify(answer)).not.toMatch(/xfa/i)
  })
})

test('GenOffice alone takes pages without the form that makes them, and says nothing', async () => {
  const bytes = await extractPagesBytes(withXfa({ makesPages: true }), [0])
  const { texts } = await partsOf(bytes)
  expect(texts).toEqual(['A form'])
  expect(Buffer.from(bytes).includes('/XFA')).toBe(false)
})

test('GenOffice alone gives a page that it moves the label of another', async () => {
  const { bytes } = await applySaveRequest(contract, edited({ markups: [], pageOrder: [2, 0, 1] }))
  const { texts, labels } = await partsOf(bytes)
  expect([texts[0], labels![0]]).toEqual(['Contract 3', 'i'])
})

test('GenOffice alone puts a new field in the wrong place on a page that is turned left', async () => {
  const rect: [number, number, number, number] = [320, 60, 390, 80]
  const placeAfter = async (...turns: (90 | -90 | 180)[]) => {
    const { bytes } = await applySaveRequest(
      pdfOf([{}]),
      edited({
        markups: [],
        rotations: turns.map((delta) => ({ pageIndex: 0, delta })),
        formFields: [{ name: 'new', kind: 'text', pageIndex: 0, rect }],
      }),
    )
    const [widget] = (await PDFDocument.load(bytes))
      .getForm()
      .getField('new')
      .acroField.getWidgets()
    const { x, y, width, height } = widget!.getRectangle()
    return [x, y, x + width, y + height].map(Math.round)
  }
  expect(await placeAfter(180, 90)).toEqual(rect)
  expect(await placeAfter(-90)).not.toEqual(rect)
})
