import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { afterEach, describe, expect, test } from 'vitest'
import { encryptDocument } from '../../../pdf/lock'
import { issue, PERSON } from '../../../tests/certificates'
import { everythingAllowed } from '../../../tests/locked-pdfs'
import { contract, overwrittenInPlace, signedBy } from '../../../tests/signed-pdfs'
import type { Edit, EditAnswer, PdfContent } from '../contract'
import { addField, changePlace, fill, formOf, textField } from './forms'
import { answerTo, editingProcesses, edits } from './library'
import { done, insert, note, read, setMetadata, textsOf } from './pdf-edits'
import { pdfOf } from './pdfs'

const alice = issue('Alice Example', null, PERSON)
const allowed = (source: Uint8Array, ...list: Edit[]): Promise<EditAnswer> =>
  answerTo({ request: { source, edits: list, allowChangeAfterSigning: true } })
const startsWith = (file: Uint8Array, start: Uint8Array) =>
  Buffer.from(file.subarray(0, start.length)).equals(Buffer.from(start))

const annex = pdfOf([{}])
const WRITTEN_ANEW: readonly Edit[] = [
  { op: 'append_document', bytes: annex },
  { op: 'insert_pages', after: null, bytes: annex },
  { op: 'replace_pages', pages: [0], bytes: annex },
  { op: 'insertBlankPage', after: 0, width: 300, height: 200 },
  { op: 'extract_pages', pages: [0] },
  { op: 'deletePage', pageIndex: 0 },
  { op: 'setPageOrder', order: [0] },
  { op: 'mergePages', perSheet: 2 },
  { op: 'splitPages', perPage: 2 },
  { op: 'reduceFileSize' },
  { op: 'setProtection', userPassword: 'open' },
]
const ADDED: readonly Edit[] = [
  note('Seen'),
  insert('Added'),
  setMetadata({ title: 'New' }),
  { op: 'cropPages', rect: [0, 0, 300, 300] },
  { op: 'setPageSize', size: 'A5' },
  { op: 'rotatePages', pages: [0], dir: 90 },
]

const refused = (canBeAllowed: boolean, reason: string) => ({
  status: 'signed',
  reason: expect.stringContaining(reason),
  signatures: [expect.objectContaining({ place: { field: 'Signature1' } })],
  canBeAllowed,
})

afterEach(() => expect(editingProcesses()).toEqual([]))

describe('the signatures of a file', () => {
  test('are read with who signed, when, and whether the file is as it was', async () => {
    const signingTime = new Date(Math.floor(Date.now() / 1000) * 1000)
    const signed = await signedBy(alice, contract(), { signingTime, certifyLevel: 2 })
    expect((await read(signed)).signatures).toEqual([
      {
        ...{ place: { field: 'Signature1' }, page: 0, kind: 'signature', state: 'intact' },
        ...{ trusted: false, problems: ['self-signed'], signer: 'Alice Example' },
        ...{ signedAt: signingTime.toISOString(), certifies: 2 },
      },
    ])
    expect((await read(await contract())).signatures).toEqual([])
  })

  test('are read as broken when what was signed is another text', async () => {
    const signed = await signedBy(
      alice,
      contract((pdf) => void pdf.setTitle('Offer 1000')),
    )
    const title = Buffer.from('Offer 1000', 'utf16le').swap16().toString('hex').toUpperCase()
    const other = title.replace(/31003000300030$/, '39003000300030')
    const forged = overwrittenInPlace(signed, title, other)
    expect((await read(forged)).signatures).toMatchObject([{ state: 'broken' }])
  })

  test('are read one by one, the first as added to by the second', async () => {
    const both = await signedBy(issue('Bob Example', null, PERSON), signedBy(alice))
    expect((await read(both)).signatures).toMatchObject([
      { signer: 'Alice Example', state: 'addedTo' },
      { signer: 'Bob Example', state: 'intact' },
    ])
  })
})

describe('a signed file', () => {
  test.each(ADDED)('is not changed without permission, which would help: $op', async (edit) => {
    expect(await edits(await signedBy(alice), edit)).toEqual(refused(true, 'does not allow'))
  })

  test.each(ADDED)('keeps its bytes with permission, and has more behind: $op', async (edit) => {
    const signed = await signedBy(alice)
    const answer = done(await allowed(signed, edit))
    expect(answer.bytes.length).toBeGreaterThan(signed.length)
    expect(startsWith(answer.bytes, signed)).toBe(true)
    expect(answer.signatures).toMatchObject([{ state: 'addedTo', signer: 'Alice Example' }])
    expect((await read(answer.bytes)).signatures).toEqual(answer.signatures)
  })

  test('says that it was changed, too, when its signature is of a kind that is not checked', async () => {
    const [kind, other] = ['/adbe.pkcs7.detached', '/adbe.x509.rsa_sha1 ']
    const signed = overwrittenInPlace(await signedBy(alice), kind, other)
    const problems = ['unsupported-algorithm']
    expect((await read(signed)).signatures).toMatchObject([{ state: 'unknown', problems }])
    const once = done(await allowed(signed, note('Seen')))
    problems.push('document-changed-after-signing')
    expect(once.signatures).toMatchObject([{ state: 'unknown', problems }])
    expect(done(await allowed(once.bytes, note('Again'))).signatures).toEqual(once.signatures)
  })

  test('takes several edits at once, and again after that', async () => {
    const signed = await signedBy(alice)
    const once = done(await allowed(signed, insert('Added'), note('Seen')))
    const twice = done(await allowed(once.bytes, insert('More', { origin: [20, 60] })))
    expect(startsWith(twice.bytes, once.bytes)).toBe(true)
    expect(textsOf(await read(twice.bytes))).toEqual(
      expect.arrayContaining(['The price is 1000 won.', 'Added', 'More']),
    )
  })

  test.each(WRITTEN_ANEW)('is refused even with permission for $op', async (edit) => {
    expect(await allowed(await signedBy(alice), edit)).toEqual(refused(false, 'whole file anew'))
  })

  test('is refused even with permission when it has a password as well', async () => {
    const document = await PDFDocument.load(await signedBy(alice), { updateMetadata: false })
    encryptDocument(document, {
      ...{ userPassword: 'open', ownerPassword: 'owner' },
      permissions: everythingAllowed,
    })
    const request = {
      ...{
        source: await document.save({ useObjectStreams: false }),
        password: 'owner',
        edits: [note('x')],
      },
      allowChangeAfterSigning: true,
    }
    expect(await answerTo({ request })).toMatchObject({
      ...{ status: 'signed', signatures: [{ kind: 'signature' }], canBeAllowed: false },
      reason: expect.stringContaining('It has a password as well'),
    })
  })

  test('is refused even with permission when an edit takes the signature away', async () => {
    const signed = await signedBy(alice)
    const removal = changePlace(await read(signed), 'Signature1', { remove: true })
    expect(await allowed(signed, removal)).toEqual(refused(false, 'an edit touches it'))
  })

  test('comes back as it is when there is no edit', async () => {
    const signed = await signedBy(alice)
    const { bytes, signatures } = done(await allowed(signed))
    expect(Buffer.compare(bytes, signed)).toBe(0)
    expect(signatures).toMatchObject([{ state: 'intact' }])
  })

  test('is refused even with permission when nothing can be added behind it', async () => {
    const wrong = Buffer.from(await contract())
    const at = wrong.lastIndexOf('startxref') + 'startxref\n'.length
    wrong[at] = wrong[at]! ^ 1
    const signed = await signedBy(alice, wrong)
    expect((await read(signed)).signatures).toMatchObject([{ state: 'intact' }])
    expect(await allowed(signed, note('x'))).toEqual(refused(false, 'would break'))
  })

  test('says that an edit can not be done before it asks for permission', async () => {
    expect(await edits(await signedBy(alice), note('x', { pageIndex: 9 }))).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('no page 9'),
    })
  })
})

describe('what the signer permits', () => {
  const form = formOf([textField('applicant'), textField('address')])
  const VALUE = fill('applicant', 'text', 'Hong Gildong')
  test.each<{ level: 1 | 2 | 3; edit: Edit; is: 'permitted' | 'forbidden' }>([
    { level: 1, edit: VALUE, is: 'forbidden' },
    { level: 1, edit: note('x'), is: 'forbidden' },
    { level: 2, edit: VALUE, is: 'permitted' },
    { level: 2, edit: note('x'), is: 'forbidden' },
    { level: 3, edit: VALUE, is: 'permitted' },
    { level: 3, edit: note('x'), is: 'permitted' },
    { level: 3, edit: insert('x'), is: 'forbidden' },
    { level: 3, edit: setMetadata({ title: 'x' }), is: 'forbidden' },
    { level: 3, edit: { op: 'cropPages', rect: [0, 0, 50, 50] }, is: 'forbidden' },
  ])('at level $level: $edit.op is $is', async ({ level: certifyLevel, edit, is }) => {
    const answer = await allowed(await signedBy(alice, form, { certifyLevel }), edit)
    if (is === 'permitted') expect(done(answer).signatures).toMatchObject([{ state: 'addedTo' }])
    else expect(answer).toEqual(refused(false, 'forbids this change'))
  })

  async function withLock(
    action: 'Include' | 'Exclude',
    field: string,
    source = form,
  ): Promise<Buffer> {
    const signed = await PDFDocument.load(await signedBy(alice, source))
    const { context, catalog } = signed
    const fields = catalog.getAcroForm()!.dict.lookup(PDFName.of('Fields'), PDFArray)
    const own = fields.asArray().map((_, index) => fields.lookup(index, PDFDict))
    const lock = { Type: 'SigFieldLock', Action: action, Fields: [PDFString.of(field)] }
    own
      .find((each) => each.get(PDFName.of('FT')) === PDFName.of('Sig'))!
      .set(PDFName.of('Lock'), context.obj(lock))
    return signedBy(alice, signed.save({ useObjectStreams: false, updateFieldAppearances: false }))
  }

  test.each<[string, (content: PdfContent, name: string) => Edit]>([
    ['its value', (_, name) => fill(name, 'text', 'Hong Gildong')],
    ['its place', (content, name) => changePlace(content, name, { rect: [20, 5, 200, 25] })],
    ['whether it is required', (content, name) => changePlace(content, name, { required: true })],
    ['whether it is there', (content, name) => changePlace(content, name, { remove: true })],
  ])('is kept to for a field that is locked, and not for the others: %s', async (_, change) => {
    const locked = await withLock('Include', 'applicant')
    const content = await read(locked)
    expect(done(await allowed(locked, change(content, 'address'))).status).toBe('done')
    expect(await allowed(locked, change(content, 'applicant'))).toMatchObject({
      ...{ status: 'signed', canBeAllowed: false },
      reason: expect.stringContaining('locked the field "applicant"'),
    })
  })

  test('is kept to for a new field, when all but some are locked', async () => {
    const locked = await withLock('Exclude', 'address')
    expect(await allowed(locked, addField({ name: 'other', kind: 'text' }))).toMatchObject({
      ...{ status: 'signed', canBeAllowed: false },
      reason: expect.stringContaining('locked the field "other"'),
    })
  })

  test('is kept to when a change would draw a locked field again', async () => {
    const fields = [textField('applicant'), textField('address')]
    const locked = await withLock('Include', 'applicant', formOf(fields, '/NeedAppearances true'))
    expect(await allowed(locked, fill('address', 'text', 'Seoul'))).toMatchObject({
      ...{ status: 'signed', canBeAllowed: false },
      reason: expect.stringContaining('all its fields are drawn again'),
    })
  })

  test('is kept to when a later version of the file leaves it out', async () => {
    const locked = await withLock('Include', 'applicant')
    const [field, number] =
      /(\d+) 0 obj\s*<<(?:(?!endobj)[^])*\/Lock(?:(?!endobj)[^])*endobj\n/.exec(
        locked.toString('latin1'),
      )!
    const start = locked.length
    const [before] = /\d+(?=\s*%%EOF\s*$)/.exec(locked.toString('latin1'))!
    const root = /\/Root \d+ 0 R/.exec(locked.toString('latin1'))![0]
    const later = field.replace('/Lock', '/Left')
    const table = `xref\n${number} 1\n${String(start).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 999 ${root} /Prev ${before} >>\nstartxref\n${start + later.length}\n%%EOF\n`
    const unlocked = Buffer.concat([locked, Buffer.from(later + table, 'latin1')])
    expect(await allowed(unlocked, VALUE)).toMatchObject({
      ...{ status: 'signed', canBeAllowed: false },
      reason: expect.stringContaining('locked the field "applicant"'),
    })
  })

  test('is not known for a signature that the form does not name', async () => {
    const left = overwrittenInPlace(await signedBy(alice), '/V ', '/X ')
    expect(await allowed(left, note('x'))).toMatchObject({
      ...{ status: 'signed', canBeAllowed: false },
      reason: expect.stringContaining('does not name one of its signatures'),
    })
  })

  test('is kept to by a program of Adobe that gave rights to its readers', async () => {
    const document = await PDFDocument.load(await contract())
    document.catalog.set(
      PDFName.of('Perms'),
      document.context.obj({
        UR3: { Type: 'Sig', Filter: 'Adobe.PPKLite', ByteRange: [0, 10, 20, 10] },
      }),
    )
    const file = await document.save({ useObjectStreams: false })
    expect(await allowed(file, note('x'))).toEqual({
      ...{ status: 'signed', signatures: [], canBeAllowed: false },
      reason: expect.stringContaining('what readers may do'),
    })
  })
})
