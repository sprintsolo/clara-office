import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, test, vi } from 'vitest'
import { applyTextInserts, loadPdfium } from '../../apps/pdf/src/main/text-edit'
import { buildOcrBakeInserts as textOfLines } from '../../apps/pdf/src/renderer/ocr-bake'
import type { OcrWord } from '../../apps/pdf/src/renderer/ocr-layer'
import { convertPdfToDocx } from '../../packages/pdf2docx/src'
import { ocrLinesToChars, type OcrLine } from '../../packages/pdf2docx/src/ocr'
import { buildOcrBakeInserts } from '../ocr/ocr-bake'
import { linesOn, scanOf, tablesIn, type DrawnWord } from './scans'

/** Without a canvas, GenOffice takes half of the font size for the width of a letter. */
vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) })

const PAGE = { pw: 400, ph: 200, rot: 0 }
const word = (text: string, left: number, right: number): OcrWord => ({
  text,
  rect: [left, 100, right, 112],
  spaceAfter: true,
})
const IN_TWO_COLUMNS = [word('first', 20, 60), word('column', 66, 110), word('second', 250, 300)]

async function startsInFile(write: typeof textOfLines): Promise<Record<string, number>> {
  const document = await PDFDocument.create()
  document.addPage([PAGE.pw, PAGE.ph])
  const inserts = write(0, IN_TWO_COLUMNS, PAGE).map((insert) => ({ ...insert, font: 'arial' }))
  const { bytes } = await applyTextInserts(await document.save(), inserts)
  const loading = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  const { items } = await (await (await loading.promise).getPage(1)).getTextContent()
  await loading.destroy()
  return Object.fromEntries(
    items.flatMap((item) => ('str' in item ? [[item.str.trim(), item.transform[4]]] : [])),
  )
}

test('each recognized word is saved where it is on the page', async () => {
  const starts = await startsInFile(buildOcrBakeInserts)
  expect(starts).toMatchObject({ first: 20, column: 66, second: 250 })
})

/** Converts with every word read right and in its place. */
async function rowsInWord(name: string): Promise<number> {
  const file = await scanOf(name)
  const { width, height } = (await PDFDocument.load(file)).getPage(0).getSize()
  const boxOf = (words: DrawnWord[]) => ({
    x0: Math.min(...words.map(({ left }) => left)) / width,
    x1: Math.max(...words.map(({ right }) => right)) / width,
    y0: 1 - Math.max(...words.map(({ bottom }) => bottom)) / height,
    y1: 1 - Math.min(...words.map(({ top }) => top)) / height,
  })
  const lines = linesOn(name).map((words) => ({
    text: words.map(({ text }) => text).join(' '),
    confidence: 1,
    box: boxOf(words),
  }))
  const { docx } = await convertPdfToDocx(file, {
    pdfium: await loadPdfium(),
    ocr: () => ({ lines, paperShare: 0.9 }),
  })
  return tablesIn(docx)
    .flat()
    .filter((cells) => cells.filter(Boolean).length === 4).length
}

describe('GenOffice alone (docs/upstream.md says what to remove when it fails)', () => {
  test('a word of the second column is saved beside its place', async () => {
    expect(await startsInFile(textOfLines)).not.toHaveProperty('second', 250)
  })

  test('recognized Korean text has a font without Korean letters', () => {
    const line: OcrLine = {
      text: '합계 금액',
      confidence: 1,
      box: { x0: 0.1, y0: 0.5, x1: 0.5, y1: 0.55 },
    }
    const fonts = ocrLinesToChars([line], 595, 842).map(({ fontFamily }) => fontFamily)
    expect(new Set(fonts)).toEqual(new Set(['SimSun']))
  })

  test('a tilted table is taken apart', async () => {
    const rows = linesOn('table').length / 4
    expect(await rowsInWord('table')).toBeGreaterThan(rows - 1)
    expect(await rowsInWord('table-turned-right')).toBeLessThan(rows / 2)
  })
})
