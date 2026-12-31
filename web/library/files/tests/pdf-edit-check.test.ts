import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from 'pdf-lib'
import { afterEach, describe, expect, test } from 'vitest'
import { issue, PERSON } from '../../../tests/certificates'
import { everythingAllowed, readWith, REFUSED } from '../../../tests/locked-pdfs'
import { signedBy } from '../../../tests/signed-pdfs'
import type { Edit, PagePlace } from '../contract'
import { encryptDocument } from '../../../pdf/lock'
import { answerTo, bytesOf, editingProcesses, edits, sample } from './library'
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
} from './pdf-edits'
import {
  onCalibratedGrey,
  pdfOf,
  rowOfCells,
  text,
  withFormattedNote,
  withPageNumberInParts,
  withSmallDigitInName,
  withTags,
  withXfa,
} from './pdfs'

const contract = sample('contract.pdf')
const form = sample('form.pdf')

afterEach(() => expect(editingProcesses()).toEqual([]))

describe('an edit that can not be done', () => {
  test.each<[string, Edit, step: string, reason: string]>([
    ['a page that is not there', note('x', { pageIndex: 9 }), 'address', 'no page 9'],
    ['a page before the first', markup({ pageIndex: -1 }), 'address', 'no page -1'],
    ['text on a page that is not there', insert('x', { pageIndex: 4 }), 'address', 'no page 4'],
    ['a link to a page that is not there', link({ destPage: 99 }), 'address', 'no page 99'],
    ['a link to nothing', link({}), 'apply', '"url" or "destPage"'],
    ['a link to half an address', link({ url: 'example' }), 'apply', 'whole address'],
    ['a place outside of the page', note('x', { at: [900, 900] }), 'address', 'outside of page 0'],
    ['marked text with half its corners', markup({ quads: [[1, 2, 3]] }), 'apply', 'quads'],
    [
      'an answer to a note that no edit adds',
      note('x', { replyToLocalId: 'none' }),
      'address',
      'No earlier edit',
    ],
    ['a letter that no font has', insert('\u{12000}'), 'apply', 'no available font'],
    [
      'text beyond the edge',
      insert('to the right', { origin: [560, 30] }),
      'check',
      'over the edge',
    ],
    [
      'text that the edge cuts in half',
      insert('x', { origin: [60, 838] }),
      'check',
      'over the edge',
    ],
    ['a note below the page', note('x', { at: [594, 0] }), 'check', 'outside of page 0'],
    [
      'a line as thick as a page',
      draw({ kind: 'line', from: [10, 10], to: [50, 50], width: 9e15 }),
      'apply',
      'at most 1000',
    ],
    ['a date without an end', note('x', { createdMs: 9e15 }), 'apply', 'at most'],
    [
      'a label that is not Latin',
      draw({ kind: 'measure', from: [10, 90], to: [90, 90], label: '약 7 cm' }),
      'apply',
      'Latin letters only',
    ],
    ['a name for later edits', { ...note('x'), as: 'mine' }, 'apply', '"as" is not a field'],
    ['a font that is not offered', insert('x', { font: 'Futura' }), 'apply', 'one of arial, times'],
    ['no property', setMetadata({ title: undefined }), 'apply', 'at least one property'],
    ['new text without its fields', { op: 'addTextInsert' }, 'apply', 'input'],
    ['properties without their field', { op: 'setMetadata' }, 'apply', 'metadata'],
    ['a comment that is not named', { op: 'deleteSavedAnnot' }, 'apply', 'annot'],
  ])('is told: %s', async (_, edit, step, reason) => {
    const answer = await edits(contract, setMetadata({ title: 'x' }), edit)
    expect(answer).toMatchObject({
      status: 'failed',
      edit: 1,
      step,
      reason: expect.stringContaining(reason),
    })
    expect(answer).not.toHaveProperty('bytes')
  })

  test('is told when a look would have no effect', async () => {
    const price = 'Total price: 12,500,000 KRW'
    const content = await read(contract)
    for (const [more, reason] of [
      [{ styleRuns: [{ start: 2, end: 90, bold: true }] }, 'pieces of "newText"'],
      [{ styleRuns: [{ start: 3, end: 2, bold: true }] }, 'pieces of "newText"'],
      [{ translate: [9, 9], newColor: [0, 0, 0] }, '"newColor" does not go with "translate"'],
      [{ origin: [9, 9] }, '"input.origin" is not a field'],
    ] as const)
      expect(await edits(contract, replace(content, price, price, more))).toMatchObject({
        status: 'failed',
        edit: 0,
        step: 'apply',
        reason: expect.stringContaining(reason),
      })
  })

  test('is told when the font has no space to write, and another font writes the text', async () => {
    const title = (more: object) => replace(content, '물품 공급 계약서', '물품 계약서', more)
    const content = await read(contract)
    expect(await edits(contract, note('x'), title({}))).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'check',
      reason: expect.stringContaining('Pass "newFont"'),
    })
    const bytes = bytesOf(await edits(contract, title({ newFont: 'arial' })))
    expect(await readWith(bytes)).toMatchObject({ text: expect.stringContaining('물품 계약서') })
  })

  test('is told by its own number when another text of the page is right', async () => {
    const beyond = insert('to the right', { origin: [560, 30] })
    expect(await edits(contract, insert('fine'), beyond)).toMatchObject({
      status: 'failed',
      edit: 1,
      places: [
        { page: 0, rect: [560, expect.any(Number), expect.any(Number), expect.any(Number)] },
      ],
    })
  })

  test('is told when the comment is another one, or taken by an earlier edit', async () => {
    const annot = annotOf(await read(contract), 'Checked.')
    const remove = (more: object = {}): Edit => ({
      op: 'deleteSavedAnnot',
      annot: { ...annot, ...more },
    })
    const change: Edit = { op: 'editSavedNote', annot, contents: 'New' }
    for (const wrong of [{ contents: 'Another' }, { type: 'ink' }, { objNum: 900 }])
      expect(await edits(contract, remove(wrong))).toMatchObject({
        status: 'failed',
        edit: 0,
        step: 'address',
        reason: expect.stringContaining('has no such'),
        places: [{ page: 0, rect: annot.rect }],
      })
    for (const both of [
      [remove(), remove()],
      [remove(), change],
      [change, remove()],
      [change, change],
      [note('x', { replyToSaved: annot }), remove()],
      [remove(), note('x', { replyToSaved: annot })],
    ])
      expect(await edits(contract, ...both)).toMatchObject({
        status: 'failed',
        edit: 1,
        step: 'address',
        earlierEdit: 0,
      })
  })

  test('is told when GenOffice would change the colours of the page', async () => {
    const file = onCalibratedGrey()
    const answer = await edits(file, replace(await read(file), 'Total', 'Sum'))
    expect(answer).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'check',
      reason:
        'The text of page 0 can not be changed: elsewhere on the page a colour, a line or a picture becomes another one. Leave this text as it is, and say the change in a comment.',
      places: [{ page: 0 }],
    })
    expect(await edits(file, note('Sum'))).toMatchObject({ status: 'done' })
  })

  test('is told when GenOffice would put the new text in another place', async () => {
    const file = rowOfCells('1,485', '1,633')
    const { rect } = lineOf(await read(file), '1,633').place as PagePlace
    const answer = await edits(file, replace(await read(file), '1,633', '1,700'))
    expect(answer).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'check',
      reason: expect.stringContaining('does not stand in the place of the old one'),
      places: [{ page: 0, rect }],
    })
  })

  test('is told when GenOffice would move the other cells of a row', async () => {
    const file = rowOfCells('1,485', '1,582', '1,633')
    const answer = await edits(file, replace(await read(file), '1,485', 'About 1,500'))
    expect(answer).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'check',
      reason: expect.stringMatching(
        /^The text of page 0 can not be changed: .* are lost or move\./,
      ),
    })
  })
})

describe('a correction of a text', () => {
  test('that loses a space is told', async () => {
    const file = withPageNumberInParts()
    for (const newText of ['Page 2', 'Page two'])
      expect(await edits(file, replace(await read(file), 'Page 1', newText))).toMatchObject({
        status: 'failed',
        edit: 0,
        step: 'check',
        reason: expect.stringContaining('loses a space'),
      })
  })

  test('can be much larger than the former one', async () => {
    const file = pdfOf([{ drawing: text('Summary', 20, 200) }])
    const larger = replace(await read(file), 'Summary', 'Summary', { newFontSize: 48 })
    expect(await edits(file, larger)).toMatchObject({ status: 'done' })
  })

  test('that the edge already cut can be made shorter, and not longer', async () => {
    const file = pdfOf([{ drawing: text('Summary of all', 20, -3) }])
    const content = await read(file)
    expect(await edits(file, replace(content, 'Summary of all', 'Summary'))).toMatchObject({
      status: 'done',
    })
    const longer = 'Summary of all the prices '.repeat(4)
    expect(await edits(file, replace(content, 'Summary of all', longer))).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('over the edge'),
    })
  })
})

describe('what an edit takes away beside what it changes', () => {
  test('tags of the changed text are named', async () => {
    const file = withTags()
    const answer = done(await edits(file, replace(await read(file), 'The first paragraph', 'New')))
    expect(answer.lost).toEqual([
      { what: 'tags', reason: expect.stringContaining('screen reader'), places: [{ page: 0 }] },
    ])
    expect(done(await edits(file, note('x'), insert('More'))).lost).toBeUndefined()
    const withMore = withTags(text('A line without tags', 20, 100))
    const content = await read(withMore)
    const remove = replace(content, 'A line without tags', '')
    expect(done(await edits(withMore, remove, insert('More'))).lost).toBeUndefined()
    const change = replace(content, 'The first paragraph', 'New')
    expect(done(await edits(withMore, remove, change)).lost).toHaveLength(1)
    const correct = replace(content, 'A line without tags', 'Another line without them')
    expect(done(await edits(withMore, correct)).lost).toBeUndefined()
  })

  test('a file that an older form makes the pages of is not edited', async () => {
    expect(await edits(withXfa({ makesPages: true }), note('x'))).toMatchObject({
      status: 'unsupported',
      edit: null,
      reason: expect.stringContaining('XFA'),
    })
  })
})

describe('what no edit names is written as it was', () => {
  const written = async (file: Uint8Array) =>
    Buffer.from(bytesOf(await edits(file, note('x'), setMetadata({ title: 'New' })))).toString(
      'latin1',
    )

  test('fields without a picture of their own, and the older form beside them', async () => {
    const { context } = await PDFDocument.load(Buffer.from(await written(withXfa()), 'latin1'))
    const dictionaries = context
      .enumerateIndirectObjects()
      .flatMap(([, each]) => (each instanceof PDFDict ? each : []))
    const field = dictionaries.find((each) => each.get(PDFName.of('T')))!
    expect(field.has(PDFName.of('AP'))).toBe(false)
    expect(field.has(PDFName.of('DA'))).toBe(false)
    expect(dictionaries.some((each) => each.has(PDFName.of('XFA')))).toBe(true)
  })

  test('names, the version and the way in which objects are stored', async () => {
    const file = withSmallDigitInName()
    file.set(Buffer.from('%PDF-1.4'))
    const now = await written(file)
    expect(now).toMatch(/\/Ink#e9/i)
    expect(now).not.toContain('#23')
    expect(now.slice(0, 8)).toBe('%PDF-1.4')
    expect(now).not.toContain('/ObjStm')
  })
})

test('a changed comment does not keep its former words with their looks or in its window', async () => {
  const file = withFormattedNote()
  const { annot } = (await read(file)).pages[0]!.annotations[0]!
  const change: Edit = { op: 'editSavedNote', annot: annot!, contents: 'New' }
  expect(Buffer.from(bytesOf(await edits(file, change))).toString('latin1')).not.toContain('Old')
})

test('a new file holds nothing of what an edit deleted or replaced', async () => {
  const before = await read(contract)
  const bytes = bytesOf(
    await edits(
      contract,
      { op: 'deleteSavedAnnot', annot: annotOf(before, '가격을 확인해 주세요') },
      replace(before, 'Total price: 12,500,000 KRW', 'Total'),
    ),
  )
  const { context } = await PDFDocument.load(bytes, { updateMetadata: false })
  const all = context.enumerateIndirectObjects().map(([, object]) => object)
  const comments = all.flatMap((each) =>
    each instanceof PDFDict && each.get(PDFName.of('Subtype')) === PDFName.of('Text')
      ? each.lookup(PDFName.of('Contents'), PDFString).decodeText()
      : [],
  )
  const NOT_SHOWN = 'hidden'
  expect(comments).toEqual([NOT_SHOWN])
  const pageContents = all.filter(
    (each) => each instanceof PDFRawStream && / Tf[^]* Tj/.test(contentsOf(each)),
  )
  expect(pageContents).toHaveLength(before.pages.filter(({ lines }) => lines.length).length)
})
const contentsOf = (stream: PDFRawStream) => {
  try {
    return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
  } catch {
    return ''
  }
}

async function lockedWithoutComments(): Promise<Uint8Array> {
  const document = await PDFDocument.load(pdfOf([{}]))
  const permissions = { ...everythingAllowed, annotating: false }
  encryptDocument(document, { userPassword: 'open', ownerPassword: 'owner', permissions })
  return document.save({ useObjectStreams: false })
}

describe('a locked file', () => {
  const words = '잠긴 채로'
  const [open, owner] = ['open', 'owner']
  test.each([
    'form-locked.pdf',
    'form-lock-aes-256.pdf',
    'form-lock-rc4-128.pdf',
    'form-lock-rc4-40.pdf',
    'form-lock-without-id.pdf',
  ])('%s stays locked with both of its passwords', async (name) => {
    const source = sample(name)
    const before = await Promise.all([open, owner].map((each) => read(source, each)))
    for (const password of [open, owner]) {
      const answer = await answerTo({
        request: { source, password, edits: [insert(words, { fontSize: 6 }), note('비밀')] },
      })
      const { bytes } = done(answer)
      expect(await readWith(bytes)).toBe(REFUSED)
      expect(await readWith(bytes, 'other')).toBe(REFUSED)
      expect(await readWith(bytes, open)).toMatchObject({
        text: expect.stringContaining(words),
        rights: ((await readWith(source, open)) as { rights: unknown }).rights,
      })
      expect(await readWith(bytes, owner)).toMatchObject({ text: expect.stringContaining(words) })
      for (const [index, each] of [open, owner].entries()) {
        const { fields, allowed } = await read(bytes, each)
        expect({ fields, allowed }).toEqual({
          fields: before[index]!.fields,
          allowed: before[index]!.allowed,
        })
      }
    }
  })

  test('is edited by its owner alone when it forbids changes', async () => {
    const source = sample('contract-locked.pdf')
    const answer = (password: string) =>
      answerTo({ request: { source, password, edits: [note('x')] } })
    expect(await answer('열려라 café')).toEqual({
      status: 'locked',
      password: 'owner',
      reason: expect.stringContaining('needs the password of the owner'),
    })
    const older = { source: sample('form-older-lock.pdf'), password: 'pré€x' }
    expect(await answerTo({ request: { ...older, edits: [insert('x')] } })).toMatchObject({
      status: 'locked',
      password: 'owner',
    })
    const { bytes } = done(await answer('owner'))
    expect((await read(bytes, '열려라 café')).allowed.change).toBe(false)
    expect(await readWith(bytes)).toBe(REFUSED)
  })

  test('is commented by its owner alone when it forbids comments', async () => {
    const source = await lockedWithoutComments()
    const answer = (password: string | undefined, edit: Edit) =>
      answerTo({ request: { source, password, edits: [edit] } })
    expect(await answer('open', note('x'))).toMatchObject({ status: 'locked', password: 'owner' })
    expect(await answer('open', insert('x'))).toMatchObject({ status: 'done' })
    expect(await answer('owner', note('x'))).toMatchObject({ status: 'done' })
  })

  test('says which password is missing or wrong', async () => {
    const answer = (password?: string) =>
      answerTo({ request: { source: sample('form-locked.pdf'), password, edits: [note('x')] } })
    expect(await answer()).toMatchObject({ status: 'locked', password: 'missing' })
    expect(await answer('other')).toMatchObject({ status: 'locked', password: 'wrong' })
  })
})

test('a signed file is not touched', async () => {
  expect(await edits(await signedBy(issue('Alice Example', null, PERSON)), note('x'))).toEqual({
    status: 'signed',
    reason: 'The file is signed, and an edit would break the signature.',
  })
})

test('the fields of a form are still there', async () => {
  const bytes = bytesOf(await edits(form, note('x'), insert('More', { fontSize: 6 })))
  expect((await read(bytes)).fields).toEqual((await read(form)).fields)
})
