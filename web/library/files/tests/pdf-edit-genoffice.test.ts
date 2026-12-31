import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  decodePDFRawStream,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFString,
} from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterAll, describe, expect, test } from 'vitest'
import { savePdfToPath } from '../../../../apps/pdf/src/main/save-pdf'
import { loadPdfium, withDocument } from '../../../../apps/pdf/src/main/text-edit'
import type { DrawingInput, SavePdfRequest } from '../../../../apps/pdf/src/shared/ipc'
import { sample } from './library'
import {
  onCalibratedGrey,
  pdfOf,
  rowOfCells,
  withFormattedNote,
  withSmallDigitInName,
  withTags,
  withXfa,
} from './pdfs'

const folder = mkdtempSync(join(tmpdir(), 'genoffice-alone-'))
afterAll(() => rmSync(folder, { recursive: true }))

const contract = sample('contract.pdf')
let files = 0

async function savedAlone(source: Uint8Array, change: Partial<SavePdfRequest>) {
  const path = join(folder, `${++files}.pdf`)
  writeFileSync(path, source)
  const request = { path, markups: [], drawings: [], formValues: [], stamps: [], ...change }
  const skipped = Object.values(await savePdfToPath(path, path, request)).flat()
  return { skipped, bytes: new Uint8Array(readFileSync(path)) }
}

type Listed = { subtype: string; contentsObj?: { str: string }; url?: string; inReplyTo?: string }
async function annotationsOf(file: Uint8Array): Promise<Listed[]> {
  const loading = getDocument({ data: new Uint8Array(file), verbosity: 0 })
  const page = await (await loading.promise).getPage(1)
  const annotations = (await page.getAnnotations()) as Listed[]
  await loading.destroy()
  return annotations
}

const textOf = (stream: PDFRawStream) =>
  Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')

const note = (more: object = {}): DrawingInput => ({
  ...{ kind: 'note', pageIndex: 0, color: [1, 1, 0], at: [100, 100], contents: 'New' },
  ...more,
})
const link = (more: object): DrawingInput => ({
  ...{ kind: 'link', pageIndex: 0, rect: [20, 20, 90, 40] },
  ...more,
})
const replaced = (rect: readonly number[], oldText: string, newText: string) => ({
  textEdits: [
    {
      pageIndex: 0,
      rect: rect as [number, number, number, number],
      oldText,
      newText,
      fontSize: 12,
    },
  ],
})
const added = {
  ...{ pageIndex: 0, text: 'x', fontSize: 11 },
  color: [0, 0, 0] as [number, number, number],
}
const PRICE = 'Total price: 12,500,000 KRW'
const withLooks = (looks: object) => ({
  textEdits: [
    {
      ...replaced([62.83, 688.08, 215, 699.48], PRICE, PRICE).textEdits[0]!,
      fontSize: 11,
      ...looks,
    },
  ],
})
const comment = { objNum: 900, rect: [1, 1, 9, 9] as [number, number, number, number] }

const streamsOf = async (file: Uint8Array) =>
  (await PDFDocument.load(file)).context
    .enumerateIndirectObjects()
    .flatMap(([, each]) => (each instanceof PDFRawStream ? textOf(each) : []))
    .join()

describe('GenOffice says nothing about a look that it leaves out', () => {
  const BLUE: [number, number, number] = [0, 0, 255]
  const isBlue = async (looks: object) => {
    const { skipped, bytes } = await savedAlone(contract, withLooks(looks))
    expect(skipped).toEqual([])
    return (await streamsOf(bytes)).includes('0 0 1 rg')
  }

  test('of letters that the text does not have', async () => {
    const runOf = (start: number, end: number) => ({ styleRuns: [{ start, end, color: BLUE }] })
    expect(await isBlue(runOf(0, 5))).toBe(true)
    expect(await isBlue(runOf(100, 200))).toBe(false)
  })

  test('of a text that moves', async () => {
    expect(await isBlue({ newColor: BLUE })).toBe(true)
    expect(await isBlue({ newColor: BLUE, translate: [9, 9] })).toBe(false)
  })
})

describe('GenOffice says nothing about what it leaves out', () => {
  test.each<[string, Partial<SavePdfRequest>]>([
    ['a note on a page that is not there', { drawings: [note({ pageIndex: 9 })] }],
    [
      'marked text on a page that is not there',
      {
        markups: [
          { pageIndex: 9, type: 'highlight', color: [1, 1, 0], quads: [[1, 9, 9, 9, 1, 1, 9, 1]] },
        ],
      },
    ],
    [
      'marked text without its corners',
      { markups: [{ pageIndex: 0, type: 'highlight', color: [1, 1, 0], quads: [[1, 2, 3]] }] },
    ],
    ['a text beyond the edge of the page', { textInserts: [{ ...added, origin: [900, 900] }] }],
    ['a link to a page that is not there', { drawings: [link({ destPage: 99 })] }],
    [
      'the deletion of a comment that is not there',
      { annotDeletes: [{ ...comment, pageIndex: 0, subtype: 'note', contents: 'None' }] },
    ],
    [
      'the change of a comment that is not there',
      { noteEdits: [{ ...comment, pageIndex: 0, oldContents: 'None', contents: 'New' }] },
    ],
  ])('%s', async (_, change) => {
    const { skipped, bytes } = await savedAlone(contract, change)
    expect(skipped).toEqual([])
    const kinds = async (file: Uint8Array) =>
      (await annotationsOf(file)).map(({ subtype }) => subtype)
    expect(await kinds(bytes)).toEqual(await kinds(contract))
  })
})

test('GenOffice puts a note where nobody sees it', async () => {
  const { bytes } = await savedAlone(contract, { drawings: [note({ at: [900, 900] })] })
  expect((await annotationsOf(bytes)).length).toBe((await annotationsOf(contract)).length + 1)
})

test('GenOffice makes a comment of its own of an answer to none', async () => {
  const { bytes } = await savedAlone(contract, {
    drawings: [note({ replyToSaved: { ...comment, contents: 'None' } })],
  })
  const added = (await annotationsOf(bytes)).find(({ contentsObj }) => contentsObj?.str === 'New')
  expect(added).toBeDefined()
  expect(added!.inReplyTo).toBeUndefined()
})

test('GenOffice writes an address with a bracket or in Korean as another one', async () => {
  for (const url of ['https://example.com/(a', 'https://example.com/계약']) {
    const { bytes } = await savedAlone(contract, { drawings: [link({ url })] })
    const urls = (await annotationsOf(bytes)).map((each) => each.url && decodeURI(each.url))
    expect(urls).not.toContain(url)
  }
})

test('GenOffice writes the label of a measure in Latin letters only', async () => {
  const measure: DrawingInput = {
    ...{ kind: 'measure', pageIndex: 0, color: [1, 0, 0], width: 1 },
    ...{ from: [10, 90], to: [90, 90], label: '약 7 cm' },
  }
  const { bytes } = await savedAlone(contract, { drawings: [measure] })
  const LAST_BYTE_OF_THE_LETTER = String.fromCharCode('약'.charCodeAt(0) & 0xff)
  expect(await streamsOf(bytes)).toContain(`(${LAST_BYTE_OF_THE_LETTER} 7 cm) Tj`)
})

test('GenOffice drops the commas of the keywords', async () => {
  const { bytes } = await savedAlone(contract, { metadata: { keywords: 'a b, c; d' } })
  const saved = await PDFDocument.load(bytes, { updateMetadata: false })
  expect(saved.getKeywords()).toBe('a b c d')
})

test('GenOffice leaves the old title in the metadata', async () => {
  const packet =
    '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">Old</rdf:li></rdf:Alt></dc:title></rdf:Description></rdf:RDF></x:xmpmeta>'
  const file = pdfOf(
    [{}],
    [`<< /Type /Metadata /Subtype /XML /Length ${packet.length} >>\nstream\n${packet}\nendstream`],
    '/Metadata 100 0 R',
  )
  const { bytes } = await savedAlone(file, { metadata: { title: 'New' } })
  const saved = await PDFDocument.load(bytes, { updateMetadata: false })
  expect(saved.getTitle()).toBe('New')
  const { catalog, context } = saved
  const metadata = context.lookup(catalog.get(PDFName.of('Metadata'))) as PDFRawStream
  expect(textOf(metadata)).toContain('>Old<')
})

/** Each pixel is a point of the page, from white, 255, to black, 0. */
async function drawn(file: Uint8Array) {
  const [width, height] = [400, 300]
  const pdfium = await loadPdfium()
  const pixels = await withDocument(pdfium, file, async (document) => {
    const page = pdfium._FPDF_LoadPage(document, 0)
    const bitmap = pdfium._FPDFBitmap_CreateEx(width, height, 4, 0, 0)
    pdfium._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff)
    pdfium._FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, 0)
    const start = pdfium._FPDFBitmap_GetBuffer(bitmap)
    return pdfium.HEAPU8.slice(start, start + width * height * 4)
  })
  return (x: number, y: number) => pixels[((height - y) * width + x) * 4]!
}

test('GenOffice changes the colours of a page with a changed text', async () => {
  const { skipped, bytes } = await savedAlone(
    onCalibratedGrey(),
    replaced([20, 197, 48, 210], 'Total', 'Sum'),
  )
  expect(skipped).toEqual([])
  expect((await drawn(onCalibratedGrey()))(100, 90)).toBeGreaterThan(150)
  expect((await drawn(bytes))(100, 90)).toBe(0)
})

test('GenOffice moves the other cells of a row with a changed text', async () => {
  const { skipped, bytes } = await savedAlone(
    rowOfCells('1,485', '1,582', '1,633'),
    replaced([20, 197, 50, 210], '1,485', 'About 1,500'),
  )
  expect(skipped).toEqual([])
  const LAST_CELL = { from: 246, to: 285 }
  const isInked = async (file: Uint8Array) => {
    const at = await drawn(file)
    const columns = Array.from(
      { length: LAST_CELL.to - LAST_CELL.from },
      (_, x) => LAST_CELL.from + x,
    )
    return columns.some((x) => [201, 203, 205, 207].some((y) => at(x, y) < 128))
  }
  expect(await isInked(rowOfCells('1,485', '1,582', '1,633'))).toBe(true)
  expect(await isInked(bytes)).toBe(false)
})

test('GenOffice takes the tags from a changed text', async () => {
  const tagged = await savedAlone(
    withTags(),
    replaced([20, 197, 125, 210], 'The first paragraph', 'New'),
  )
  expect(tagged.skipped).toEqual([])
  expect(await tagsOf(withTags())).toBe(2)
  expect(await tagsOf(tagged.bytes)).toBe(1)
})

describe('GenOffice changes a form with a new note', () => {
  const formOf = async (file: Uint8Array) => {
    const { catalog, context } = await PDFDocument.load(file)
    const { dict } = catalog.getAcroForm()!
    const [field] = dict.lookup(PDFName.of('Fields'), PDFArray).asArray()
    return { dict, field: context.lookup(field, PDFDict) }
  }

  test('and draws its fields again', async () => {
    const { bytes } = await savedAlone(withXfa(), { drawings: [note()] })
    const appearance = PDFName.of('AP')
    expect((await formOf(withXfa())).field.has(appearance)).toBe(false)
    expect((await formOf(bytes)).field.has(appearance)).toBe(true)
  })

  test.each([false, true])('and takes its XFA, which makes the pages: %s', async (makesPages) => {
    const file = withXfa({ makesPages })
    const { skipped, bytes } = await savedAlone(file, { drawings: [note()] })
    expect(skipped).toEqual([])
    const xfa = PDFName.of('XFA')
    expect((await formOf(file)).dict.has(xfa)).toBe(true)
    expect((await formOf(bytes)).dict.has(xfa)).toBe(false)
  })
})

test('GenOffice writes a name with a small hexadecimal digit as another one', async () => {
  const { bytes } = await savedAlone(withSmallDigitInName(), { drawings: [note()] })
  expect(Buffer.from(bytes).toString('latin1')).toContain('/Ink#23e9')
})

test('GenOffice keeps the former words of a changed comment with their looks', async () => {
  const { bytes } = await savedAlone(withFormattedNote(), {
    noteEdits: [
      {
        ...{ pageIndex: 0, objNum: 100, rect: [20, 100, 40, 120] },
        ...{ oldContents: 'Old', contents: 'New' },
      },
    ],
  })
  const { context } = await PDFDocument.load(bytes)
  const comment = context.lookup(PDFRef.of(100), PDFDict)
  expect(comment.lookup(PDFName.of('Contents'), PDFHexString).decodeText()).toBe('New')
  expect(comment.lookup(PDFName.of('RC'), PDFString).decodeText()).toContain('Old')
})

test('GenOffice loses the spaces of a changed text, and says nothing', async () => {
  const { skipped, bytes } = await savedAlone(contract, {
    ...replaced([62.83, 751.89, 212.83, 772.67], '물품 공급 계약서', '물품 계약서'),
  })
  expect(skipped).toEqual([])
  const words = await wordsOf(bytes)
  expect(words).toContain('계약서')
  expect(words).not.toContain('물품 계약서')
})

async function wordsOf(file: Uint8Array): Promise<string> {
  const loading = getDocument({ data: new Uint8Array(file), verbosity: 0 })
  const page = await (await loading.promise).getPage(1)
  const { items } = await page.getTextContent()
  await loading.destroy()
  return items.map((item) => ('str' in item ? item.str : '')).join('')
}

async function tagsOf(file: Uint8Array): Promise<number> {
  const loading = getDocument({ data: new Uint8Array(file), verbosity: 0 })
  const page = await (await loading.promise).getPage(1)
  const { items } = await page.getTextContent({ includeMarkedContent: true })
  await loading.destroy()
  let depth = 0
  return items.filter((item) => {
    if ('str' in item) return depth > 0 && item.str.trim() !== ''
    depth += item.type === 'endMarkedContent' ? -1 : 1
    return false
  }).length
}
