import { PDFDocument } from 'pdf-lib'
import { afterEach, describe, expect, test } from 'vitest'
import type { Edit, PdfContent, PdfRect } from '../contract'
import { drawn } from './drawn'
import { fill, formOf, textField } from './forms'
import { bytesOf, editingProcesses, edits, sample } from './library'
import { done, note, read, setMetadata, textsOf } from './pdf-edits'
import { blackPictureOf, pdfOf, text, withGradient } from './pdfs'

const contract = sample('contract.pdf')
const form = sample('form.pdf')

afterEach(() => expect(editingProcesses()).toEqual([]))

const boxesOf = ({ pages }: PdfContent) => pages.map(({ box }) => box)
const wordsOf = (content: PdfContent) => content.pages.map((_, page) => textsOf(content, page))

const twoPages = pdfOf([{ drawing: text('First', 20, 200) }, { drawing: text('Second', 20, 200) }])

describe('pages are cropped', () => {
  const crop = (rect: PdfRect, more: object = {}): Edit => ({ op: 'cropPages', rect, ...more })
  const LEFT_HALF: PdfRect = [0, 0, 200, 300]

  test('all of them, or the ones that are named, and nothing else changes', async () => {
    const all = await read(bytesOf(await edits(twoPages, crop(LEFT_HALF))))
    expect(boxesOf(all)).toEqual([LEFT_HALF, LEFT_HALF])
    const answer = done(await edits(twoPages, crop(LEFT_HALF, { pages: [1] })))
    const one = await read(answer.bytes)
    expect(boxesOf(one)).toEqual([[0, 0, 400, 300], LEFT_HALF])
    expect(wordsOf(one)).toEqual([['First'], ['Second']])
    expect(answer.changes).toEqual([
      { edit: 0, before: { page: 1, rect: [0, 0, 400, 300] }, after: { page: 1, rect: LEFT_HALF } },
    ])
  })

  test('which hides the rest of a page, and does not remove it', async () => {
    const cropped = bytesOf(await edits(twoPages, crop([200, 0, 400, 300])))
    const uncropped = await PDFDocument.load(cropped)
    for (const page of uncropped.getPages()) page.setCropBox(0, 0, 400, 300)
    expect(wordsOf(await read(await uncropped.save()))).toEqual([['First'], ['Second']])
  })

  test.each<[string, Edit, reason: string]>([
    ['on a page that is not there', crop(LEFT_HALF, { pages: [9] }), 'no page 9'],
    ['beyond the edge of the page', crop([0, 0, 401, 300]), 'not all on page 0'],
    ['to nothing', crop([10, 10, 10, 90]), 'smaller number first'],
    ['to a box that is turned over', crop([90, 10, 10, 90]), 'smaller number first'],
    ['on no page', crop(LEFT_HALF, { pages: [] }), '"pages"'],
  ])('and not %s', async (_, edit, reason) => {
    expect(await edits(twoPages, edit)).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining(reason),
    })
  })
})

const ALONE: readonly Edit[] = [
  { op: 'setPageSize', size: 'A4' },
  { op: 'mergePages', perSheet: 2 },
  { op: 'splitPages', perPage: 2 },
  { op: 'reduceFileSize' },
]

test.each(ALONE)('$op stands alone in its list', async (edit) => {
  const reason = `After "${edit.op}" no place in the file is where it was, so it stands alone in its list. Pass the other edits in a call of their own.`
  expect(await edits(twoPages, setMetadata({ title: 'x' }), edit)).toEqual({
    ...{ status: 'failed', step: 'address', edit: 1, earlierEdit: 0 },
    ...{ places: [], reason },
  })
  expect(await edits(twoPages, edit, note('x'))).toMatchObject({
    status: 'failed',
    edit: 0,
    reason,
  })
})

describe('pages get another size', () => {
  test('of GenOffice, with what they said, and a turned page stays turned', async () => {
    const before = await read(contract)
    const after = await read(bytesOf(await edits(contract, { op: 'setPageSize', size: 'A5' })))
    const seen = after.pages.map(({ box: [left, bottom, right, top], rotation }) => {
      const sides = [right - left, top - bottom].map(Math.round)
      return rotation % 180 ? sides.reverse() : sides
    })
    expect(new Set(seen.map(String))).toEqual(new Set(['420,595']))
    expect(wordsOf(after)).toEqual(wordsOf(before))
    expect(after.bookmarks.map(({ title }) => title)).toEqual(
      before.bookmarks.map(({ title }) => title),
    )
    expect(after.properties).toEqual(before.properties)
  })

  test('and a gradient goes from one end of its box to the other as before', async () => {
    const bytes = bytesOf(await edits(withGradient(), { op: 'setPageSize', size: 'A3' }))
    const { width, height } = (await PDFDocument.load(bytes)).getPage(0).getMediaBox()
    expect(width).toBe(842)
    const grey = await drawn(bytes, [width, height])
    const middle = Math.round(height / 2)
    expect(grey(60, middle)).toBeLessThan(20)
    expect(grey(421, middle)).toEqual(expect.closeTo(128, -1))
    expect(grey(780, middle)).toBeGreaterThan(235)
  })
})

describe('several pages are printed on one sheet', () => {
  test('in rows or in columns, with a line between them', async () => {
    const at = async (edit: object) => {
      const bytes = bytesOf(await edits(twoPages, { op: 'mergePages', perSheet: 4, ...edit }))
      const { pages } = await read(bytes)
      expect(pages).toHaveLength(1)
      return pages[0]!.lines.map(({ text, place }) => ({ text, at: place.rect!.map(Math.round) }))
    }
    const [first, second] = await at({ separator: true })
    expect([first!.text, second!.text]).toEqual(['First', 'Second'])
    expect(second!.at[0]).toBeGreaterThan(first!.at[0]!)
    expect(second!.at[1]).toBe(first!.at[1])
    const [above, below] = await at({ direction: 'vertical' })
    expect(below!.at[0]).toBe(above!.at[0])
    expect(below!.at[1]).toBeLessThan(above!.at[1]!)
  })

  test('with the values of the fields, and the answer says what is not there any more', async () => {
    const filled = bytesOf(
      await edits(formOf([textField('applicant')]), fill('applicant', 'text', 'Hong Gildong')),
    )
    const answer = done(await edits(filled, { op: 'mergePages', perSheet: 2 }))
    const after = await read(answer.bytes)
    expect(textsOf(after)).toContain('Hong Gildong')
    expect(after.fields).toEqual([])
    const lost = answer.lost!.find(({ what }) => what === 'fields')
    expect(lost!.places).toContainEqual({ field: 'applicant' })
    expect(answer.changes[0]).toEqual({ edit: 0, before: { page: 0 }, after: { page: 0 } })
  })

  test('and links, bookmarks, attached files and properties are named as lost', async () => {
    const answer = done(await edits(contract, { op: 'mergePages', perSheet: 2 }))
    expect(answer.lost!.map(({ what }) => what)).toEqual(
      expect.arrayContaining(['bookmarks', 'links', 'attachments', 'properties', 'comments']),
    )
  })
})

describe('a page is cut into parts', () => {
  test('each of which shows its share and holds the whole page', async () => {
    const answer = done(await edits(twoPages, { op: 'splitPages', perPage: 4 }))
    const after = await read(answer.bytes)
    expect(boxesOf(after).slice(0, 4)).toEqual([
      [0, 150, 200, 300],
      [200, 150, 400, 300],
      [0, 0, 200, 150],
      [200, 0, 400, 150],
    ])
    expect(wordsOf(after)).toEqual([...Array(4).fill(['First']), ...Array(4).fill(['Second'])])
    expect(answer.changes[5]).toEqual({ edit: 0, before: { page: 1 }, after: { page: 5 } })
  })

  test('and the answer says that its form is gone', async () => {
    const answer = done(await edits(form, { op: 'splitPages', perPage: 2 }))
    expect(answer.lost).toContainEqual(expect.objectContaining({ what: 'fields' }))
  })

  test.each([3, 1, 16])('but not into %i, which GenOffice does not offer', async (perPage) => {
    expect(await edits(twoPages, { op: 'splitPages', perPage })).toMatchObject({ status: 'failed' })
  })
})

describe('a file becomes smaller', () => {
  test('with a picture that has more pixels than its paper, and keeps the rest', async () => {
    const document = await PDFDocument.load(contract)
    const [page] = await document.copyPages(
      await PDFDocument.load(blackPictureOf(5000, 3000, [400, 300])),
      [0],
    )
    document.addPage(page)
    const large = await document.save({ useObjectStreams: false })
    const answer = done(await edits(large, { op: 'reduceFileSize' }))
    expect(answer.bytes.length).toBeLessThan(large.length)
    const [before, after] = [await read(large), await read(answer.bytes)]
    expect(wordsOf(after)).toEqual(wordsOf(before))
    expect(after.bookmarks).toEqual(before.bookmarks)
    expect(answer.lost).toBeUndefined()
  })

  test('and the values of its form are there', async () => {
    const answer = done(await edits(form, { op: 'reduceFileSize' }))
    expect((await read(answer.bytes)).fields).toEqual((await read(form)).fields)
  })

  test('or the answer says that it would not', async () => {
    const small = bytesOf(await edits(form, { op: 'reduceFileSize' }))
    expect(await edits(small, { op: 'reduceFileSize' })).toMatchObject({
      status: 'failed',
      edit: 0,
      reason: expect.stringContaining('as small already'),
    })
  })
})
