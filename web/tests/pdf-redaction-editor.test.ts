import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setUiLang } from '@genoffice/i18n'
import { PDFDocument } from 'pdf-lib'
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { SavePdfRequest } from '../../apps/pdf/src/shared/ipc'
import { pdfOf, stream, text, withXfa } from '../library/files/tests/pdfs'
import { decryptDocument, encryptDocument, isLocked, isPasswordOfOwner } from '../pdf/lock'
import { readPdfSignatures } from '../pdf/signatures'
import { AUTHORITY, issue, PERSON } from './certificates'
import { edited, everythingAllowed } from './locked-pdfs'
import { partsOf } from './pdf-parts'
import { everythingIn, NAME } from './redacted-pdfs'
import { signedBy } from './signed-pdfs'

vi.mock('../runtime/node/fs-promises', () => import('node:fs/promises'))
vi.mock('../runtime/pdf-wasm', () => ({ fetchWasm: async () => {} }))
const { readStaticFormFills, savePdfToPath } = await import('../runtime/stub/pdf-save-pdf')
const { PAGE_EDITS, takePartsLeftOut } = await import('../apps/pdf-pages')
const takeAllLeftOut = () => PAGE_EDITS.flatMap(takePartsLeftOut)
const { takeRedactionReport } = await import('../apps/pdf-redaction')
const { pagesThatLookOtherwise } = await import('../apps/pdf-redaction-look')

const folder = mkdtempSync(join(tmpdir(), 'pdf-redaction-'))
afterAll(() => rmSync(folder, { recursive: true }))
const source = join(folder, 'contract.pdf')
const copy = join(folder, 'contract-redacted.pdf')

beforeEach(() => {
  setUiLang('en')
  rmSync(copy, { force: true })
  takeAllLeftOut()
  takeRedactionReport()
})

type Region = NonNullable<SavePdfRequest['redactions']>[number]
const nameOn = (pageIndex: number): Region => ({ pageIndex, rect: [98, 196, 202, 212] })

async function redact(
  file: Uint8Array,
  redactions = [nameOn(0)],
  more: Partial<SavePdfRequest> = {},
): Promise<Uint8Array> {
  writeFileSync(source, file)
  await savePdfToPath(source, copy, edited({ markups: [], redactions, ...more }))
  return new Uint8Array(readFileSync(copy))
}

const withName = { drawing: text(NAME, 100, 200) }
const NOTHING_TO_TELL = { seen: [], unseen: [], unread: [], lookOtherwise: [], removedFiles: 0 }

test('areas on one page and on several pages are redacted in one go', async () => {
  const page = { drawing: `${text(NAME, 100, 200)}${text('0412 555 018', 100, 100)}` }
  const file = pdfOf([page, { drawing: text('Terms', 20, 20) }, page])
  const phoneOn = (pageIndex: number): Region => ({ pageIndex, rect: [98, 96, 202, 112] })
  const redacted = await redact(file, [nameOn(0), phoneOn(0), nameOn(2), phoneOn(2)])
  expect((await partsOf(redacted)).texts).toEqual(['', 'Terms', ''])
  expect(await everythingIn(redacted)).not.toMatch(/Harriet|Blackwood|555/)
  expect(takeRedactionReport()).toEqual(NOTHING_TO_TELL)
  expect(Buffer.compare(readFileSync(source), file)).toBe(0)
})

describe('the same words on another page', () => {
  const white = `1 g ${text(NAME, 100, 200)} 0 g`
  const invisible = `BT /F 12 Tf 3 Tr 100 200 Td (${NAME}) Tj ET`
  const behind = `${text(NAME, 100, 200)} 0.5 g 90 190 200 30 re f 0 g`
  const cover =
    '<< /Type /Annot /Subtype /Square /Rect [90 190 290 220] /F 4 /AP << /N 101 0 R >> >>'
  const covered = pdfOf(
    [withName, { ...withName, entries: '/Annots [100 0 R]' }],
    [cover, stream('0.5 g 0 0 200 30 re f', '/Type /XObject /Subtype /Form /BBox [0 0 200 30]')],
  )

  test.each([
    ['are seen', pdfOf([withName, withName]), { seen: [1] }],
    ['are white on white', pdfOf([withName, { drawing: white }]), { unseen: [1] }],
    ['are written as invisible', pdfOf([withName, { drawing: invisible }]), { unseen: [1] }],
    [
      'are invisible over a picture that shows them',
      pdfOf([withName, { drawing: `${invisible} 100 200 m 180 208 l 1 w S` }]),
      { seen: [1] },
    ],
    ['are behind a shape', pdfOf([withName, { drawing: behind }]), { unseen: [1] }],
    ['are behind a comment', covered, { unseen: [1] }],
    [
      'are seen once and white once',
      pdfOf([withName, { drawing: `${white} ${text(NAME, 100, 50)}` }]),
      { seen: [1], unseen: [1] },
    ],
  ])('%s', async (_, file, told) => {
    await redact(file)
    expect(takeRedactionReport()).toEqual({ ...NOTHING_TO_TELL, ...told })
  })
})

const withAttachment = (name: string, content: string | Buffer) =>
  pdfOf(
    [withName],
    [
      `<< /Type /Filespec /F (${name}) /UF (${name}) /EF << /F 101 0 R >> >>`,
      stream(content, '/Type /EmbeddedFile'),
    ],
    `/Names << /EmbeddedFiles << /Names [(${name}) 100 0 R] >> >>`,
  )

test('the person is told that an attached file with the words is gone', async () => {
  const redacted = await redact(withAttachment('pay.csv', `name;pay\n${NAME};48500`))
  expect((await partsOf(redacted)).attachments).toEqual([])
  expect(takeRedactionReport()).toEqual({ ...NOTHING_TO_TELL, removedFiles: 1 })
})

describe('a file that cannot be cleaned', () => {
  const picture = withAttachment('scan.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]))

  test('is not saved, and the reason names the place', async () => {
    await expect(redact(picture)).rejects.toThrow(
      'nothing was redacted. Check: attached file “scan.png”.',
    )
    expect(existsSync(copy)).toBe(false)
    expect(await readdir(folder)).toEqual(['contract.pdf'])
    expect(Buffer.compare(readFileSync(source), picture)).toBe(0)
    expect(takeRedactionReport()).toBeNull()
  })

  test('leaves the copy of an earlier redaction as it was', async () => {
    writeFileSync(copy, 'earlier copy')
    await expect(redact(picture)).rejects.toThrow()
    expect(readFileSync(copy, 'utf8')).toBe('earlier copy')
  })

  test('is named in the language of the person', async () => {
    setUiLang('ko')
    await expect(redact(picture)).rejects.toThrow('확인할 곳: 첨부 파일 “scan.png”.')
  })
})

describe('a locked PDF', () => {
  const PASSWORDS = { userPassword: 'open', ownerPassword: 'owner' }
  const lock = { encryption: { ...PASSWORDS, permissions: everythingAllowed } }

  test('gives a copy with the same lock', async () => {
    const document = await PDFDocument.load(pdfOf([withName, withName]))
    encryptDocument(document, lock.encryption)
    const locked = await document.save({ useObjectStreams: false })
    const redacted = await redact(locked, [nameOn(0)], {
      encryption: { ...lock.encryption, ownerPassword: PASSWORDS.userPassword },
      decryption: { userPassword: PASSWORDS.userPassword },
      protectionDirty: false,
    })
    expect(await isLocked(redacted)).toBe(true)
    expect(await isPasswordOfOwner(redacted, PASSWORDS.ownerPassword)).toBe(true)
    const { bytes } = await decryptDocument(redacted, PASSWORDS.userPassword)
    expect((await partsOf(bytes)).texts).toEqual(['', NAME])
    expect(takeRedactionReport()).toEqual({ ...NOTHING_TO_TELL, seen: [1] })
  })

  test('comes from a password that the person set just before', async () => {
    const redacted = await redact(pdfOf([withName]), [nameOn(0)], {
      ...lock,
      protectionDirty: true,
    })
    const { bytes } = await decryptDocument(redacted, PASSWORDS.userPassword)
    expect(await everythingIn(bytes)).not.toContain('Harriet')
  })
})

test('a signature that no longer holds is taken out, and the person is told', async () => {
  const signer = issue('Alice', issue('Root', null, AUTHORITY), PERSON)
  const redacted = await redact(await signedBy(signer, pdfOf([withName])))
  expect(await readPdfSignatures(redacted)).toEqual([])
  expect(takeAllLeftOut()).toEqual(['signatures'])
})

test('the person is told that the XFA form is left out', async () => {
  await redact(withXfa(), [{ pageIndex: 0, rect: [18, 196, 70, 212] }])
  expect(takeAllLeftOut()).toEqual(['xfa'])
})

test('what GenOffice remembers of a filled line goes with the line', async () => {
  const fill = (id: string, y: number) => ({
    ...{ id, kind: 'text' as const, pageIndex: 0, value: id },
    rect: [100, y, 200, y + 12] as [number, number, number, number],
  })
  const fills = [fill('covered', 198), fill('beside', 100)] as SavePdfRequest['staticFormFills']
  const redacted = await redact(pdfOf([withName]), [nameOn(0)], { staticFormFills: fills })
  expect((await readStaticFormFills(redacted)).map(({ id }) => id)).toEqual(['beside'])
})

test.each([
  ['a line of the page', { ...withName }, []],
  ['another filled line', {}, [0]],
])('a filled line that shows the words of %s is told', async (_, first, filled) => {
  const fills = [...filled, 1].map((pageIndex) => ({
    ...{ id: `on ${pageIndex}`, kind: 'text' as const, pageIndex, text: NAME, fontSize: 12 },
    rect: [100, 198, 200, 210] as [number, number, number, number],
  }))
  await redact(pdfOf([first, {}, {}]), [nameOn(0)], { staticFormFills: fills })
  expect(takeRedactionReport()).toEqual({ ...NOTHING_TO_TELL, seen: [1] })
})

test('an area that touches the next line leaves that line as it was', async () => {
  const file = pdfOf([{ drawing: `${withName.drawing}${text('Gripping story', 100, 215)}` }])
  const redacted = await redact(file, [{ pageIndex: 0, rect: [98, 196, 202, 214] }])
  expect((await partsOf(redacted)).texts).toEqual(['Gripping story'])
  expect(takeRedactionReport()).toEqual(NOTHING_TO_TELL)
})

test('a page that is drawn in another way outside of the areas is found', async () => {
  const rule = (y: number) => `2 w 20 ${y} m 380 ${y} l S`
  const before = pdfOf([{ drawing: `${withName.drawing} ${rule(50)}` }, withName])
  const boxed = `${rule(50)} 98 196 104 16 re f`
  const areas = [0, 1].map((page) => ({ page, rect: nameOn(page).rect }))
  const looks = (first: string) =>
    pagesThatLookOtherwise(
      before,
      pdfOf([{ drawing: first }, { drawing: '98 196 104 16 re f' }]),
      areas,
    )
  expect(await looks(boxed)).toEqual([])
  expect(await looks(boxed.replace(rule(50), rule(80)))).toEqual([0])
})
