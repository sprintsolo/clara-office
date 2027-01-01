import { PDFDocument, PDFName, type PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { afterEach, describe, expect, test } from 'vitest'
import { OP_DOCS } from '../../../../apps/pdf/src/shared/op-docs'
import { readWith } from '../../../tests/locked-pdfs'
import type { Edit, PagePlace, PdfText } from '../contract'
import { bytesOf, editingProcesses, edits, run, sample } from './library'
import {
  annotOf,
  done,
  draw,
  insert,
  lineOf,
  link,
  markup,
  note,
  read,
  replace,
  setMetadata,
  textsOf,
} from './pdf-edits'
import { pdfOf, text } from './pdfs'

const contract = sample('contract.pdf')

afterEach(() => expect(editingProcesses()).toEqual([]))

describe('text', () => {
  test('is replaced where it stands, and the rest of the file is as it was', async () => {
    const before = await read(contract)
    const old = 'Total price: 12,500,000 KRW'
    const answer = done(await edits(contract, replace(before, old, '합계: 13,000,000원')))
    const after = await read(answer.bytes)
    expect(textsOf(after)).toEqual(
      textsOf(before).map((line) => (line === old ? '합계: 13,000,000원' : line)),
    )
    const { place: was } = lineOf(before, old)
    const { place: is, color } = lineOf(after, '합계: 13,000,000원')
    expect(is.rect[0]).toBeCloseTo(was.rect[0], 1)
    expect(color).toEqual([200, 0, 0])
    expect(answer.changes).toEqual([
      { edit: 0, before: was, after: { page: 0, rect: expect.any(Array) } },
    ])
    expect(answer.lost).toBeUndefined()
    const {
      pages: [, ...others],
      ...rest
    } = after
    const {
      pages: [, ...othersBefore],
      ...restBefore
    } = before
    expect({ ...rest, others }).toEqual({ ...restBefore, others: othersBefore })
    expect(after.pages[0]!.annotations).toEqual(before.pages[0]!.annotations)
    expect((await readWith(answer.bytes)) as object).toMatchObject({
      text: expect.stringContaining('13,000,000'),
    })
  })

  test('is added in Korean and in a chosen font', async () => {
    const answer = done(
      await edits(
        contract,
        insert('특약 사항\n둘째 줄', { color: [0, 0, 200] }),
        insert('Terms', { font: 'times', bold: true, origin: [300, 30] }),
      ),
    )
    const after = await read(answer.bytes)
    expect(lineOf(after, '특약 사항')).toMatchObject({
      font: 'ClaraSansKR-Regular',
      color: [0, 0, 200],
    })
    expect(textsOf(after)).toContain('둘째 줄')
    expect(lineOf(after, 'Terms').font).toMatch(/Liberation ?Serif/i)
    expect(answer.changes).toEqual([
      { edit: 0, before: null, after: { page: 0, rect: expect.any(Array) } },
      { edit: 1, before: null, after: { page: 0, rect: expect.any(Array) } },
    ])
  })

  test('stands upright on a turned page', async () => {
    const answer = await edits(contract, insert('똑바로', { pageIndex: 3, origin: [100, 100] }))
    const [left, bottom, right, top] = lineOf(await read(bytesOf(answer)), '똑바로', 3).place.rect
    expect(top - bottom).toBeGreaterThan(right - left)
  })

  test('that stands twice on a page is changed in one place, by its own edit', async () => {
    const twice = pdfOf([{ drawing: text('Acme', 20, 200) + text('Acme', 20, 100) }])
    const [first, second] = (await read(twice)).pages[0]!.lines
    const edit = (line: typeof first, newText: string): Edit => ({
      op: 'putTextEdit',
      input: {
        ...{ pageIndex: 0, rect: line!.place.rect, oldText: 'Acme', newText },
        fontSize: 12,
      },
    })
    const answer = done(await edits(twice, edit(second, 'Below'), edit(first, 'Above')))
    expect(textsOf(await read(answer.bytes)).toSorted()).toEqual(['Above', 'Below'])
    expect(answer.changes.map(({ before }) => before)).toEqual([second!.place, first!.place])
    const wrong = { ...edit(first, 'x'), op: 'putTextEdit' } as Edit & { input: object }
    wrong.input = { ...wrong.input, rect: [300, 10, 350, 20] }
    expect(await edits(twice, edit(first, 'Above'), wrong)).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'apply',
      reason: expect.stringContaining('could not be located'),
    })
  })
})

test('of the same words in several places, the edit that can not be done is named', async () => {
  const twice = pdfOf([{ drawing: text('Acme', 20, 200) + text('Acme', 20, 100) }])
  const content = await read(twice)
  const [first, second] = content.pages[0]!.lines
  const change = ({ place }: PdfText, newText: string): Edit => ({
    op: 'putTextEdit',
    input: { pageIndex: 0, rect: place.rect, oldText: 'Acme', newText, fontSize: 12 },
  })
  expect(await edits(twice, change(first!, '\u{12000}'), change(second!, 'Valid'))).toMatchObject({
    status: 'failed',
    edit: 0,
    earlierEdit: null,
  })
  expect(
    await edits(twice, change(first!, 'One'), change(first!, 'Two'), change(second!, 'Three')),
  ).toMatchObject({ status: 'failed', edit: 1, earlierEdit: 0 })
  const all = 'Total price: 12,500,000 KRW'
  const { place } = lineOf(await read(contract), all)
  const part = change({ place } as PdfText, 'x') as Edit & { input: object }
  part.input = { ...part.input, oldText: '12,500,000' }
  expect(await edits(contract, replace(await read(contract), all, 'All'), part)).toMatchObject({
    status: 'failed',
    edit: 1,
    earlierEdit: 0,
  })
})

test('the same words in two places are each named at their own', async () => {
  const before = await read(contract)
  const change = (words: string) => replace(before, words, '6,000,000')
  const { changes } = done(await edits(contract, change('7,500,000'), change('5,000,000')))
  for (const { before: was, after: is } of changes)
    expect((is as PagePlace).rect![1]).toBeCloseTo((was as PagePlace).rect![1], 0)
})

test('a field that is undefined is left out', async () => {
  const turned = insert('turned', { pageIndex: 3, origin: [100, 100], rotate: undefined })
  const properties = setMetadata({ title: undefined, author: 'New' })
  const { bytes, changes } = done(await edits(contract, turned, properties))
  const after = await read(bytes)
  const [left, bottom, right, top] = lineOf(after, 'turned', 3).place.rect
  expect(top - bottom).toBeGreaterThan(right - left)
  expect(after.properties).toMatchObject({
    title: (await read(contract)).properties.title,
    author: 'New',
  })
  expect(changes).toHaveLength(2)
})

describe('comments, links and drawings', () => {
  test('are added, and an answer stands with its comment', async () => {
    const before = await read(contract)
    const answer = done(
      await edits(
        contract,
        markup(),
        note('물어볼 것', { localId: 'question' }),
        note('답', { replyToLocalId: 'question' }),
        note('Agreed', {
          at: [500, 760],
          replyToSaved: annotOf(before, 'Checked.'),
          author: 'Park',
        }),
        draw({ kind: 'rect', rect: [10, 10, 50, 50] }),
        draw({ kind: 'ellipse', rect: [10, 10, 50, 50] }),
        draw({ kind: 'line', from: [10, 10], to: [50, 50] }),
        draw({ kind: 'arrow', from: [10, 10], to: [50, 50] }),
        draw({
          kind: 'polygon',
          vertices: [
            [10, 10],
            [50, 50],
            [10, 50],
          ],
        }),
        draw({ kind: 'ink', paths: [[10, 10, 50, 50, 60, 20]] }),
        {
          op: 'addDrawing',
          drawing: { kind: 'caret', pageIndex: 0, color: [1, 0, 0], point: [90, 90] },
        },
        draw({ kind: 'measure', from: [10, 90], to: [90, 90], label: '2.35 m' }),
        link({ url: 'https://example.com/계약(a' }),
        link({ destPage: 2, rect: [100, 20, 190, 40] }),
      ),
    )
    const after = await read(answer.bytes)
    const { annotations, links } = after.pages[0]!
    const added = annotations.slice(3)
    expect(added.map(({ kind }) => kind).toSorted()).toEqual(
      ['highlight', 'note', 'note', 'note', 'square', 'circle', 'line', 'line', 'polygon', 'ink']
        .concat('caret', 'line')
        .toSorted(),
    )
    const byText = (words: string) => annotations.find((each) => each.text === words)!
    expect(annotations[byText('답').answerTo!]).toBe(byText('물어볼 것'))
    expect(annotations[byText('Agreed').answerTo!]).toBe(byText('Checked.'))
    expect(byText('Agreed').author).toBe('Park')
    expect(byText('답').author).toBe('Clara Office')
    expect(links.slice(2).map(({ target }) => target)).toEqual([
      'https://example.com/%EA%B3%84%EC%95%BD%28a',
      { page: 1 },
    ])
    expect(answer.changes).toHaveLength(14)
    expect(answer.changes.every(({ before, after }) => !before && after)).toBe(true)
    expect(annotations.slice(0, 3)).toEqual(before.pages[0]!.annotations)
  })

  test('are changed and deleted by their place in the file that was passed in', async () => {
    const before = await read(contract)
    const { annotations } = before.pages[0]!
    const answer = done(
      await edits(
        contract,
        { op: 'deleteSavedAnnot', annot: annotations[2]!.annot },
        { op: 'editSavedNote', annot: annotations[1]!.annot, contents: '확인했습니다' },
      ),
    )
    const after = await read(answer.bytes)
    expect(after.pages[0]!.annotations.map((each) => [each.kind, each.text])).toEqual([
      ['note', '가격을 확인해 주세요'],
      ['note', '확인했습니다'],
    ])
    expect(answer.changes).toEqual([
      { edit: 0, before: annotations[2]!.place, after: null },
      { edit: 1, before: annotations[1]!.place, after: annotations[1]!.place },
    ])
  })

  test('go with their answers, also when an edit names those as well', async () => {
    const { annotations } = (await read(contract)).pages[0]!
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const deletions = order.map((index) => ({
        op: 'deleteSavedAnnot',
        annot: annotations[index]!.annot,
      }))
      const answer = done(await edits(contract, ...deletions))
      const after = await read(answer.bytes)
      expect(after.pages[0]!.annotations.map(({ kind }) => kind)).toEqual(['highlight'])
      expect(answer.changes.map(({ before }) => before)).toEqual(
        order.map((index) => annotations[index]!.place),
      )
    }
  })
})

async function metadataOf(file: Uint8Array): Promise<string> {
  const { catalog, context } = await PDFDocument.load(file, { updateMetadata: false })
  const packet = context.lookup(catalog.get(PDFName.of('Metadata')))
  return Buffer.from(decodePDFRawStream(packet as PDFRawStream).decode()).toString()
}

const RDF = 'xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"'
const SPACES =
  'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"'
const withPacket = (description: string) =>
  pdfOf(
    [{}],
    [
      `<< /Type /Metadata /Subtype /XML /Length ${Buffer.byteLength(description)} >>\nstream\n${description}\nendstream`,
    ],
    '/Metadata 100 0 R',
  )

describe('properties', () => {
  test('are set, with the commas of the keywords, and an empty one is cleared', async () => {
    const answer = done(
      await edits(contract, setMetadata({ title: '새 계약', keywords: 'a b, c; d', subject: '' })),
    )
    const { properties } = await read(answer.bytes)
    expect(properties).toEqual({
      title: '새 계약',
      author: 'Clara Office',
      keywords: 'a b, c; d',
      creator: 'make_pdfs.py',
    })
    expect(answer.changes).toEqual([
      { edit: 0, before: { property: 'title' }, after: { property: 'title' } },
      { edit: 0, before: { property: 'subject' }, after: null },
      { edit: 0, before: { property: 'keywords' }, after: { property: 'keywords' } },
    ])
  })

  test('are set in the metadata as well, with the commas of the keywords', async () => {
    const title = (text: string) =>
      `<dc:title><rdf:Alt><rdf:li xml:lang="x-default">${text}</rdf:li></rdf:Alt></dc:title>`
    const rest = '<dc:format>application/pdf</dc:format>'
    const file = withPacket(
      `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF ${RDF}><rdf:Description rdf:about="" ${SPACES}>${title('Old')}<pdf:Keywords>old</pdf:Keywords>${rest}</rdf:Description></rdf:RDF></x:xmpmeta>`,
    )
    const answer = await edits(file, setMetadata({ title: '새 계약', keywords: 'a b, c; d' }))
    const packet = await metadataOf(bytesOf(answer))
    expect(packet).toContain(title('새 계약'))
    expect(packet).toContain('<pdf:Keywords>a b, c; d</pdf:Keywords>')
    expect(packet).toContain(rest)
    expect(packet).not.toMatch(/old/i)
  })
})

test('the list of edits says which are possible, and the others say why not', async () => {
  const { answer } = await run({
    request: { source: contract, edits: [] },
    call: 'library.capabilities()',
  })
  const { pdf } = answer as unknown as {
    pdf: { op: string; supported: boolean; reason?: string }[]
  }
  const inPanels = [
    ...['addSeal', 'setOutline', 'addAttachment', 'removeAttachment'],
    ...['cropPages', 'setPageSize', 'mergePages', 'splitPages', 'reduceFileSize'],
    ...['setProtection', 'removeProtection'],
  ]
  const ofFiles = ['append_document', 'insert_pages', 'replace_pages', 'extract_pages']
  expect(pdf.map(({ op }) => op)).toEqual([
    ...Object.keys(OP_DOCS),
    ...inPanels,
    ...ofFiles,
    'redact',
  ])
  expect(pdf.filter(({ supported }) => supported).map(({ op }) => op)).toEqual([
    'addMarkup',
    'deleteSavedAnnot',
    'editSavedNote',
    'addDrawing',
    'putTextEdit',
    'addTextInsert',
    'addImageEdit',
    'setFormValue',
    'addFormField',
    'editFormWidget',
    'insertBlankPage',
    'rotatePages',
    'deletePage',
    'setPageOrder',
    'setStamps',
    'setMetadata',
    ...inPanels,
    ...ofFiles,
    'redact',
  ])
  expect(await edits(contract, note('x'), { op: 'moveDrawing' })).toEqual({
    status: 'unsupported',
    edit: 1,
    reason:
      '"moveDrawing" is not supported in a PDF. It changes an edit that is not saved yet. Pass the edit as it is meant to be.',
  })
})
