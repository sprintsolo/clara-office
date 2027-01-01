import type { PDFDocument } from 'pdf-lib'
import { afterEach, expect, test, vi } from 'vitest'
import { collectSignatureFields } from '../../../pdf/signatures'
import { issue, PERSON } from '../../../tests/certificates'
import { signedBy } from '../../../tests/signed-pdfs'
import type { Edit, PdfContent } from '../contract'
import { addField, changePlace, fill } from './forms'
import { answerTo, editingProcesses, edits, sample } from './library'
import { done, read } from './pdf-edits'
import { withXfa } from './pdfs'
import { pngOf, RED } from './pictures'

vi.mock('../../../../apps/pdf/src/main/pdf-signatures', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  collectSignatureFields: (pdf: PDFDocument) => collectSignatureFields(pdf),
}))

afterEach(() => expect(editingProcesses()).toEqual([]))

const image = pngOf([[RED]])
const firstText = ({ fields }: PdfContent) =>
  fields.find(({ kind }) => kind === 'text')!.place.field
const EDITS: readonly [string, (content: PdfContent) => Edit][] = [
  ['setFormValue', (content) => fill(firstText(content), 'text', '김하늘')],
  ['addFormField', () => addField({ name: 'new', kind: 'text', value: '값' })],
  ['editFormWidget', (content) => changePlace(content, firstText(content), { remove: true })],
  [
    'addImageEdit',
    () => ({
      op: 'addImageEdit',
      input: {
        kind: 'insertImage',
        pageIndex: 0,
        image,
        rect: [20, 20, 60, 60],
        layer: 'aboveText',
      },
    }),
  ],
  [
    'addDrawing of a stamp',
    () => ({
      op: 'addDrawing',
      drawing: { kind: 'image', pageIndex: 0, image, rect: [9, 9, 60, 60] },
    }),
  ],
  ['addSeal', () => ({ op: 'addSeal', seal: { image, pageIndex: 0, center: [90, 90] } })],
  [
    'setStamps',
    () => ({ op: 'setStamps', cfg: { wm: { text: '사본' }, hf: { pageNumber: true } } }),
  ],
  ['setOutline', () => ({ op: 'setOutline', outline: [{ title: '첫 쪽', pageIndex: 0 }] })],
  ['addAttachment', () => ({ op: 'addAttachment', name: '값.txt', bytes: Buffer.from('1') })],
]

test.each(EDITS)('%s keeps the lock of the file with both of its passwords', async (_, make) => {
  const source = sample('form-lock-aes-256.pdf')
  const edit = make(await read(source, 'open'))
  const answer = await answerTo({ request: { source, password: 'open', edits: [edit] } })
  const { bytes } = done(answer)
  await expect(read(bytes)).rejects.toThrow('"password":"missing"')
  const [before, after, forOwner] = await Promise.all([
    read(source, 'open'),
    read(bytes, 'open'),
    read(bytes, 'owner'),
  ])
  expect(after.allowed).toEqual(before.allowed)
  expect(after).not.toEqual(before)
  expect({ ...forOwner, allowed: after.allowed }).toEqual(after)
})

test.each(EDITS)('%s is for the owner of a file that forbids changes', async (_, make) => {
  const source = sample('form-older-lock.pdf')
  const password = 'pré€x'
  const content = await read(sample('form.pdf'))
  expect(await answerTo({ request: { source, password, edits: [make(content)] } })).toMatchObject({
    ...{ status: 'locked', password: 'owner' },
  })
})

test.each(EDITS)('%s is added behind a signature with permission alone', async (_, make) => {
  const signer = issue('Alice Example', null, PERSON)
  const source = await signedBy(signer, Promise.resolve(sample('form.pdf')))
  const request = { source, edits: [make(await read(source))] }
  expect(await answerTo({ request })).toMatchObject({ status: 'signed', canBeAllowed: true })
  const { bytes, signatures } = done(
    await answerTo({ request: { ...request, allowChangeAfterSigning: true } }),
  )
  expect(signatures).toMatchObject([{ signer: 'Alice Example', state: 'addedTo' }])
  expect(Buffer.compare(bytes.subarray(0, source.length), source)).toBe(0)
})

test.each(EDITS)('%s is in no file when an edit after it fails', async (_, make) => {
  const source = sample('form.pdf')
  const answer = await edits(source, make(await read(source)), {
    ...{ op: 'removeAttachment', name: 'none' },
  })
  expect(answer).toMatchObject({ status: 'failed', step: 'address', edit: 1 })
  expect(answer).not.toHaveProperty('bytes')
})

test('a form of the older kind XFA takes no edit of its fields', async () => {
  const source = withXfa()
  const content = await read(source)
  const ofForm = EDITS.slice(0, 3)
  for (const [, make] of ofForm)
    expect(await edits(source, make(content))).toEqual({
      ...{ status: 'unsupported', edit: 0, reason: expect.stringContaining('XFA') },
    })
  expect(await edits(withXfa({ makesPages: true }), EDITS[6]![1](content))).toMatchObject({
    status: 'unsupported',
  })
})
