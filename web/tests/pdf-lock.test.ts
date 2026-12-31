import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib'
import { expect, test } from 'vitest'
import { applySaveRequest, extractPagesBytes } from '../../apps/pdf/src/main/save-pdf'
import { WrongPasswordError } from '../../apps/pdf/src/main/pdf-crypt'
import { assertOpensWith, decryptDocument, encryptDocument, isLocked, lockAgain } from '../pdf/lock'
import { kindsOfChangedObjects } from './browser/pdf'
import {
  edited,
  everythingAllowed,
  filledInByPdfJs,
  hasType,
  lockedStreamWithLineEnd,
  readWith,
  REFUSED,
  sample,
  streamOf,
  unlockedByAnotherProgram,
  withAttachment,
  withCompressedMetadata,
} from './locked-pdfs'

const lockedWith = async (
  document: PDFDocument,
  userPassword: string,
  ownerPassword = 'owner',
  permissions = everythingAllowed,
) => {
  encryptDocument(document, { userPassword, ownerPassword, permissions })
  return document.save({ useObjectStreams: false })
}

for (const [name, user] of [
  ['form-lock-rc4-40.pdf', 'open'],
  ['form-lock-rc4-128.pdf', 'open'],
  ['form-locked.pdf', 'open'],
  ['form-lock-aes-256.pdf', 'open'],
  ['form-lock-without-id.pdf', 'open'],
  ['contract-locked.pdf', '열려라 café'],
] as const)
  test(`${name}: only the edit is new after a save, and both passwords open it`, async () => {
    const file = sample(name)
    const { bytes, protection, unlockedAs } = await decryptDocument(file, user)
    expect(unlockedAs).toBe('user')
    expect((await decryptDocument(file, 'owner')).unlockedAs).toBe('owner')
    expect(await isLocked(bytes)).toBe(false)

    const { bytes: withEdit } = await applySaveRequest(bytes, edited())
    const saved = await lockAgain(withEdit, protection!)
    expect(await isLocked(saved)).toBe(true)
    expect(await readWith(saved)).toBe(REFUSED)
    expect(await readWith(saved, 'nope')).toBe(REFUSED)
    const before = (await readWith(file, user)) as { kinds: string[] }
    for (const password of [user, 'owner'])
      expect(await readWith(saved, password)).toEqual({
        ...before,
        kinds: ['Highlight', ...before.kinds],
      })
    const after = await decryptDocument(saved, user)
    const changed = await kindsOfChangedObjects(bytes, after.bytes)
    expect(changed.filter((kind) => !kind.includes('/StmF'))).toEqual(
      await kindsOfChangedObjects(bytes, withEdit),
    )
  })

test('a wrong and a missing password are refused, and neither is repeated', async () => {
  for (const password of ['', 'my-wrong-one']) {
    const refusal = await decryptDocument(sample('form-locked.pdf'), password).catch((e) => e)
    expect(refusal).toBeInstanceOf(WrongPasswordError)
    expect(String(refusal)).not.toContain('my-wrong-one')
  }
})

test('an unlocked PDF is handed back as it is', async () => {
  const file = sample('form.pdf')
  expect(await isLocked(file)).toBe(false)
  expect(await decryptDocument(file, '')).toMatchObject({ bytes: file, neededPassword: false })
})

test('a page that is taken out gets the lock of its document', async () => {
  const { bytes, protection } = await decryptDocument(sample('contract-locked.pdf'), 'owner')
  const page = await lockAgain(await extractPagesBytes(bytes, [1]), protection!)
  expect(await readWith(page)).toBe(REFUSED)
  const { rights } = (await readWith(sample('contract-locked.pdf'), '열려라 café')) as {
    rights: number[]
  }
  expect(await readWith(page, '열려라 café')).toMatchObject({ pages: 1, rights })
})

test('an attachment keeps its bytes after every save', async () => {
  let file = await lockedWith(await withAttachment('the attached bytes\n'), 'open')
  for (let round = 0; round < 3; round++) {
    const { bytes, protection } = await decryptDocument(file, 'open')
    const attached = await streamOf(bytes, hasType('EmbeddedFile'))
    expect(Buffer.from(decodePDFRawStream(attached!).decode()).toString()).toBe(
      'the attached bytes\n',
    )
    file = await lockAgain(bytes, protection!)
  }
})

test('a stream keeps its last byte, wherever its length is written', async () => {
  const { file, contents } = await lockedStreamWithLineEnd('the words of a note')
  const { bytes } = await decryptDocument(file, 'open')
  const note = await streamOf(bytes, hasType('Note'))
  expect(Buffer.from(decodePDFRawStream(note!).decode())).toEqual(contents)
})

for (const filter of ['FlateDecode', 'ASCIIHexDecode'] as const)
  test(`metadata with ${filter} can be read after the file was unlocked`, async () => {
    const words = `<x:xmpmeta xmlns:x="adobe:ns:meta/">${'words '.repeat(50)}</x:xmpmeta>`
    const document = await withCompressedMetadata(words, filter)
    const { bytes } = await decryptDocument(await lockedWith(document, 'open'), 'open')
    const stream = await streamOf(bytes, hasType('Metadata'))
    expect(stream!.dict.has(PDFName.of('Filter'))).toBe(false)
    expect(Buffer.from(stream!.contents).toString()).toBe(words)
  })

test('a locked PDF for fast web view is edited, also after another program added to it', async () => {
  const published = sample('form-lock-web-view.pdf')
  for (const file of [published, await filledInByPdfJs(published, 'open', 'filled in')]) {
    expect(await isLocked(file)).toBe(true)
    const { bytes, protection } = await decryptDocument(file, 'open')
    const { bytes: withEdit } = await applySaveRequest(bytes, edited())
    const saved = await lockAgain(withEdit, protection!)
    expect(await readWith(saved)).toBe(REFUSED)
    const before = (await readWith(file, 'open')) as { kinds: string[] }
    expect(await readWith(saved, 'open')).toEqual({
      ...before,
      kinds: ['Highlight', ...before.kinds],
    })
  }
})

for (const name of ['form-lock-values-apart.pdf', 'form-lock-except-texts.pdf'])
  test(`${name}: the lock is whole after a save`, async () => {
    const file = sample(name)
    const { bytes, protection } = await decryptDocument(file, 'open')
    const { bytes: withEdit } = await applySaveRequest(bytes, edited())
    const saved = await lockAgain(withEdit, protection!)
    expect(await readWith(saved)).toBe(REFUSED)
    const before = (await readWith(file, 'open')) as { kinds: string[] }
    for (const password of ['open', 'owner']) {
      await assertOpensWith(password, saved)
      expect(await readWith(saved, password)).toEqual({
        ...before,
        kinds: ['Highlight', ...before.kinds],
      })
    }
  })

test('the passwords are found however the lock is written down', async () => {
  const { bytes: contents, protection } = await decryptDocument(
    sample('form-lock-rc4-128.pdf'),
    'open',
  )
  const written = Buffer.from(await lockAgain(contents, protection!)).toString('latin1')
  const octal = (byte: string) => `\\${Number.parseInt(byte, 16).toString(8).padStart(3, '0')}`
  const inOctal = (hex: string) => `(${hex.replace(/../g, octal)})`
  const otherwise = written
    .replace(/\/ID \[ <(\w+)>/, (_, id: string) => `/ID [ ${inOctal(id)}`)
    .replace(/\n\/O </, '/O <\n')
    .replace(/\/U <(\w+)>/, (_, hex: string) => `/U ${inOctal(hex).replace('(', '(\\\n')}`)
  expect(otherwise).toMatch(/\/ID \[ \(/)
  expect(otherwise).toContain('/O <\n')
  expect(otherwise).toContain('/U (\\\n')
  for (const [password, unlockedAs] of [
    ['open', 'user'],
    ['owner', 'owner'],
  ] as const)
    expect(await decryptDocument(Buffer.from(otherwise, 'latin1'), password)).toMatchObject({
      unlockedAs,
    })
})

test('the right to arrange pages is no right to change them', async () => {
  const mayChange = async (name: string) =>
    (await decryptDocument(sample(name), 'open')).permissions.modifying
  expect(await mayChange('form-lock-aes-256.pdf')).toBe(true)
  expect(await mayChange('form-lock-arrange-only.pdf')).toBe(false)
})

test('the bit for printing in good quality is no right to print in the oldest lock', async () => {
  const mayPrint = async (name: string) =>
    (await decryptDocument(sample(name), 'open')).permissions.printing
  expect(await mayPrint('form-lock-rc4-40.pdf')).toBe(true)
  expect(await mayPrint('form-lock-no-print.pdf')).toBe(false)
})

test('an unlocked PDF that contains a locked one is not taken for locked', async () => {
  const document = await PDFDocument.load(sample('form.pdf'))
  document.context.register(document.context.stream(sample('form-locked.pdf')))
  const file = await document.save({ useObjectStreams: false })
  expect(await isLocked(file)).toBe(false)
  for (const password of ['open', 'other'])
    expect((await decryptDocument(file, password)).bytes).toBe(file)
})

test('a PDF that lost its lock keeps no trace of it, though its former trailers name one', async () => {
  const file = await unlockedByAnotherProgram(sample('form-lock-web-view.pdf'), 'open')
  expect(Buffer.from(file).includes('/Encrypt')).toBe(true)
  expect(await isLocked(file)).toBe(false)
  expect((await decryptDocument(file, 'new')).bytes).toBe(file)
})

test('a locked PDF is edited when other bytes come before it', async () => {
  const headers = `HTTP/1.1 200 OK\r\n${'X-Header: value\r\n'.repeat(5)}\r\n`
  const file = Buffer.concat([Buffer.from(headers), sample('form-lock-web-view.pdf')])
  const { bytes, protection } = await decryptDocument(file, 'owner')
  const saved = await lockAgain((await applySaveRequest(bytes, edited())).bytes, protection!)
  expect(await readWith(saved)).toBe(REFUSED)
  expect(await readWith(saved, 'open')).toMatchObject({ pages: 1 })
})

test('metadata that is compressed with a predictor keeps its bytes', async () => {
  const rows = Buffer.concat(
    ['<x>', 'wor', 'ds ', '</x', '>  '].map((row) => Buffer.from(`\0${row}`)),
  )
  const document = await PDFDocument.load(sample('form.pdf'))
  const metadata = document.context.flateStream(rows, {
    Type: 'Metadata',
    Subtype: 'XML',
    DecodeParms: { Predictor: 15, Columns: 3 },
  })
  document.catalog.set(PDFName.of('Metadata'), document.context.register(metadata))
  const { bytes } = await decryptDocument(await lockedWith(document, 'open'), 'open')
  const { dict, contents } = (await streamOf(bytes, hasType('Metadata')))!
  expect(dict.get(PDFName.of('Filter'))).toBe(PDFName.of('FlateDecode'))
  expect(String(dict.get(PDFName.of('DecodeParms')))).toContain('/Predictor 15')
  expect(Buffer.from(contents)).toEqual(Buffer.from(metadata.getContents()))
})

test('a password that a PDF would cut off is refused', async () => {
  for (const [user, owner] of [
    ['가'.repeat(43), 'owner'],
    ['open', 'a'.repeat(128)],
    ['open\0more', 'owner'],
  ] as const)
    await expect(lockedWith(await withAttachment(''), user, owner)).rejects.toThrow('too long')
  const longest = '가'.repeat(42) + 'a'
  const file = await lockedWith(await withAttachment(''), longest)
  expect(await readWith(file, longest)).toMatchObject({ pages: 1 })
  expect(await readWith(file, longest.slice(0, -1))).toBe(REFUSED)
})

test('a PDF of which only the attachments are locked is not opened for changes', async () => {
  await expect(decryptDocument(sample('form-attachment-locked.pdf'), 'open')).rejects.toThrow(
    'attachments',
  )
})

test('a locked file that its password does not open is not taken for a saved one', async () => {
  const { bytes, protection } = await decryptDocument(sample('form-lock-aes-256.pdf'), 'open')
  await expect(assertOpensWith('open', bytes)).rejects.toThrow('has no lock')
  const locked = Buffer.from(await lockAgain(bytes, protection!))
  await assertOpensWith('open', locked)
  const withoutCipher = locked.toString('latin1').replace('/CF <<', '/XX <<')
  expect(withoutCipher).toContain('/XX <<')
  await expect(assertOpensWith('open', Buffer.from(withoutCipher, 'latin1'))).rejects.toThrow(
    'could not load',
  )
})
