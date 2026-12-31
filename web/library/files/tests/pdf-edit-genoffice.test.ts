import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { afterAll, describe, expect, test } from 'vitest'
import {
  cropPagesBytes,
  mergePagesBytes,
  savePdfToPath,
  setPageSizeBytes,
  splitPagesBytes,
} from '../../../../apps/pdf/src/main/save-pdf'
import type { DrawingInput, SavePdfRequest } from '../../../../apps/pdf/src/shared/ipc'
import { drawn } from './drawn'
import { sample } from './library'
import {
  blackPageWithCornerAt500And100,
  onCalibratedGrey,
  pdfOf,
  rowOfCells,
  withGradientFromBlackToWhite,
  withLayers,
  withPageNumberInParts,
  withSmallDigitInName,
  withTags,
  withXfa,
} from './pdfs'

const folder = mkdtempSync(join(tmpdir(), 'genoffice-alone-'))
afterAll(() => rmSync(folder, { recursive: true }))

const contract = sample('contract.pdf')
let files = 0
const IN_PAIRS = { perSheet: 2, direction: 'horizontal', separator: false } as const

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

test('GenOffice loses the spaces of a changed text, and says nothing', async () => {
  const { skipped, bytes } = await savedAlone(contract, {
    ...replaced([62.83, 751.89, 212.83, 772.67], '물품 공급 계약서', '물품 계약서'),
  })
  expect(skipped).toEqual([])
  const words = await wordsOf(bytes)
  expect(words).toContain('계약서')
  expect(words).not.toContain('물품 계약서')
})

test('GenOffice puts the end of a changed text where its space was', async () => {
  const { skipped, bytes } = await savedAlone(
    withPageNumberInParts(),
    replaced([493.9, 197, 526, 208], 'Page 1', 'Page 2'),
  )
  expect(skipped).toEqual([])
  expect(await wordsOf(bytes)).toContain('Page2')
})

test('GenOffice leaves a gradient where it was on a page of another size', async () => {
  const twiceAsLarge = await setPageSizeBytes(withGradientFromBlackToWhite(), 800, 600)
  const isAtItsMiddle = expect.closeTo(128, -1)
  expect((await drawn(withGradientFromBlackToWhite()))(200, 150)).toEqual(isAtItsMiddle)
  expect((await drawn(twiceAsLarge, [800, 600]))(400, 300)).toBeGreaterThan(250)
})

test('GenOffice leaves a page out of its sheet whose corner is not at 0, 0', async () => {
  const source = await blackPageWithCornerAt500And100()
  expect((await drawn(source))(200, 150)).toBe(0)
  const sheet = await mergePagesBytes(source, IN_PAIRS)
  expect((await drawn(sheet, [300, 400]))(75, 200)).toBe(255)
})

test.each([
  ['sheets', () => mergePagesBytes(withLayers(), IN_PAIRS)],
  ['parts', () => splitPagesBytes(withLayers(), 2)],
])('GenOffice leaves out of its %s that a layer is switched off', async (_, made) => {
  const layersOf = async (file: Uint8Array) =>
    (await PDFDocument.load(file)).catalog.has(PDFName.of('OCProperties'))
  expect(await layersOf(withLayers())).toBe(true)
  expect(await layersOf(await made())).toBe(false)
})

test('GenOffice crops no page that is not there, and says nothing', async () => {
  const seenOf = async (file: Uint8Array) =>
    (await PDFDocument.load(file)).getPages().map((page) => page.getCropBox())
  const cropped = await cropPagesBytes(contract, [9], { l: 0.1, t: 0.1, r: 0.9, b: 0.9 })
  expect(await seenOf(cropped)).toEqual(await seenOf(contract))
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
