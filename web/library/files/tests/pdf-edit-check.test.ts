import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from 'pdf-lib'
import { afterEach, describe, expect, test } from 'vitest'
import { issue, PERSON } from '../../../tests/certificates'
import { readWith, REFUSED } from '../../../tests/locked-pdfs'
import { signedBy } from '../../../tests/signed-pdfs'
import type { Edit } from '../contract'
import { answerTo, bytesOf, editingProcesses, edits, sample } from './library'
import {
  annotOf,
  done,
  draw,
  insert,
  link,
  markup,
  note,
  read,
  replace,
  setMetadata,
} from './pdf-edits'
import { onCalibratedGrey, rowOfCells, withTags, withXfa } from './pdfs'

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
      'a label that is not Latin',
      draw({ kind: 'measure', from: [10, 90], to: [90, 90], label: '약 7 cm' }),
      'apply',
      'Latin letters only',
    ],
    ['a name for later edits', { ...note('x'), as: 'mine' }, 'apply', '"as" is not a field'],
    ['a font that is not offered', insert('x', { font: 'Futura' }), 'apply', 'one of arial, times'],
    ['no property', setMetadata({}), 'apply', 'at least one property'],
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

  test('is told when GenOffice would move the other cells of a row', async () => {
    const file = rowOfCells()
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

describe('what an edit takes away beside what it changes', () => {
  test('tags of the changed text are named', async () => {
    const file = withTags()
    const answer = done(await edits(file, replace(await read(file), 'The first paragraph', 'New')))
    expect(answer.lost).toEqual([
      { what: 'tags', reason: expect.stringContaining('screen reader'), places: [{ page: 0 }] },
    ])
    expect(done(await edits(file, note('x'), insert('More'))).lost).toBeUndefined()
  })

  test('the older form is named, and a file that it makes the pages of is not edited', async () => {
    const answer = done(await edits(withXfa(), note('x')))
    expect(answer.lost).toEqual([
      { what: 'xfa', reason: expect.stringContaining('fields are still there'), places: [] },
    ])
    expect((await read(answer.bytes)).fields).toMatchObject([{ value: 'Kim' }])
    expect(await edits(withXfa({ makesPages: true }), note('x'))).toMatchObject({
      status: 'unsupported',
      edit: null,
      reason: expect.stringContaining('XFA'),
    })
  })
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

describe('a locked file', () => {
  const words = '잠긴 채로'
  test.each([
    ['form-locked.pdf', 'open', 'owner'],
    ['form-lock-aes-256.pdf', 'open', 'owner'],
    ['form-lock-rc4-128.pdf', 'open', 'owner'],
    ['form-lock-rc4-40.pdf', 'open', 'owner'],
    ['form-lock-without-id.pdf', 'open', 'owner'],
  ])('%s stays locked with both of its passwords', async (name, open, owner) => {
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
    const { bytes } = done(await answer('owner'))
    expect((await read(bytes, '열려라 café')).allowed.change).toBe(false)
    expect(await readWith(bytes)).toBe(REFUSED)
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
