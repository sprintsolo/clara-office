import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setUiLang } from '@genoffice/i18n'
import { decodePDFRawStream, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { afterAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { pdfOf, text, withXfa } from '../library/files/tests/pdfs'
import { decryptDocument, encryptDocument, isLocked, isPasswordOfOwner } from '../pdf/lock'
import { readPdfSignatures } from '../pdf/signatures'
import { AUTHORITY, issue, PERSON } from './certificates'
import { edited, everythingAllowed } from './locked-pdfs'
import { fileWithParts, partsOf } from './pdf-parts'
import { signedBy } from './signed-pdfs'

vi.mock('../runtime/node/fs-promises', () => import('node:fs/promises'))
vi.mock('../runtime/pdf-wasm', () => ({ fetchWasm: async () => {} }))
const {
  cropPagesIn,
  editPdfFile,
  extractPagesBytes,
  insertPdfIn,
  loadPdfFile,
  mergePdfBytes,
  replacePagesIn,
  savePdfToPath,
  setPageSizeIn,
  splitPagesBytes,
  splitPdfBytes,
} = await import('../runtime/stub/pdf-save-pdf')
const { checkedLock, forgetLock } = await import('../apps/pdf-password')
const { PAGE_EDITS, takePartsLeftOut } = await import('../apps/pdf-pages')
const takeAllLeftOut = () => PAGE_EDITS.flatMap(takePartsLeftOut)

setUiLang('en')
const PASSWORDS = { userPassword: 'open', ownerPassword: 'owner' }
const contract = fileWithParts({
  ...{ title: 'Contract', value: 'Kim', attached: 'of the contract', places: [0, 2] },
})
const annex = fileWithParts({
  ...{ title: 'Annex', value: 'Lee', attached: 'of the annex', places: [1, 0], labels: '' },
})
async function locked(file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  encryptDocument(document, { ...PASSWORDS, permissions: everythingAllowed })
  return document.save({ useObjectStreams: false, updateFieldAppearances: false })
}

const folder = mkdtempSync(join(tmpdir(), 'pdf-page-edits-'))
afterAll(() => rmSync(folder, { recursive: true }))
const open = join(folder, 'open.pdf')
const other = join(folder, 'other.pdf')
const inOpen = () => new Uint8Array(readFileSync(open))

function show(file: Uint8Array, password?: string): void {
  writeFileSync(open, file)
  if (password === undefined) forgetLock()
  else
    checkedLock(password, {
      ok: true,
      neededPassword: true,
      unlockedAs: password === PASSWORDS.ownerPassword ? 'owner' : 'user',
      permissions: everythingAllowed,
    })
}
beforeEach(() => {
  writeFileSync(other, annex)
  takeAllLeftOut()
})

const insert = async (after: number) => {
  const added = await loadPdfFile(other)
  return editPdfFile(open, (document) => insertPdfIn(document, added, after))
}
const replace = async (...pages: number[]) => {
  const added = await loadPdfFile(other)
  return editPdfFile(open, (document) => replacePagesIn(document, added, pages))
}
const save = (change: Parameters<typeof edited>[0], target = open) =>
  savePdfToPath(open, target, edited({ markups: [], ...change }))

async function writtenIn(file: Uint8Array): Promise<string> {
  const { context } = await PDFDocument.load(file, { updateMetadata: false })
  return context
    .enumerateIndirectObjects()
    .map(([, object]) =>
      object instanceof PDFRawStream
        ? `${object.dict} ${Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')}`
        : String(object),
    )
    .join('\n')
}

const OF_THE_FIRST = {
  texts: ['Contract 1'],
  bookmarks: ['Contract 1 → 0'],
  fields: ['name = Kim on 0'],
  attachments: ['prices.csv: of the contract'],
}
const ATTACHED_TO_BOTH = ['prices (2).csv: of the annex', 'prices.csv: of the contract']
const ANNEX_TEXTS = ['Annex 1', 'Annex 2 | Annex draft', 'Annex 3']

describe.each([
  { kind: 'a PDF', opened: () => contract, password: undefined, lock: undefined },
  { kind: 'a locked PDF', opened: () => locked(contract), password: 'open', lock: {} },
  {
    kind: 'a PDF that its owner opened',
    opened: () => locked(contract),
    password: 'owner',
    lock: {},
  },
])('the pages of $kind', ({ opened, password, lock }) => {
  const keepsLock = lock && {
    ...{ decryption: { userPassword: password! }, protectionDirty: false },
    encryption: {
      userPassword: password!,
      ownerPassword: password!,
      permissions: everythingAllowed,
    },
  }
  const partsIn = async (file: Uint8Array) => {
    expect(await isLocked(file)).toBe(password !== undefined)
    if (password === undefined) return partsOf(file)
    expect(await isPasswordOfOwner(file, PASSWORDS.ownerPassword)).toBe(true)
    return partsOf((await decryptDocument(file, PASSWORDS.userPassword)).bytes)
  }
  const wordsIn = async (file: Uint8Array) =>
    writtenIn(password === undefined ? file : (await decryptDocument(file, password)).bytes)
  beforeEach(async () => show(await opened(), password))

  test('go into a new file with what belongs to them, and with nothing of the others', async () => {
    const file = await extractPagesBytes(inOpen(), [0, 0, 7])
    expect(await partsIn(file)).toMatchObject(OF_THE_FIRST)
    expect(await wordsIn(file)).not.toMatch(/Contract [23]/)
    expect(takeAllLeftOut()).toEqual(['links'])
  })

  test('are split into files that each have what belongs to them', async () => {
    const files = await splitPdfBytes(inOpen(), 1)
    const parts = await Promise.all(files.map(partsIn))
    expect(parts).toMatchObject([
      OF_THE_FIRST,
      { texts: ['Contract 2 | Contract draft'], bookmarks: ['Contract 2 → 0'], fields: [] },
      { texts: ['Contract 3'], bookmarks: ['Contract 3 → 0'], fields: ['name = Kim on 0'] },
    ])
    expect(await splitPdfBytes(inOpen(), 2)).toHaveLength(2)
    expect(await splitPdfBytes(inOpen(), 9)).toHaveLength(1)
    expect(takeAllLeftOut()).toEqual(['links'])
  })

  test('are joined with all pages of other files', async () => {
    const { merged, appended } = await mergePdfBytes(inOpen(), [annex, contract])
    expect(appended).toBe(6)
    const { bookmarks, links, fields, texts } = await partsIn(merged)
    expect(texts).toHaveLength(9)
    expect(bookmarks.slice(2, 5)).toEqual(['Contract 3 → 2', 'Annex 1 → 3', 'Annex 2 → 4'])
    expect(links).toEqual(['0 → 2', '0 → 1', '3 → 3', '3 → 4', '6 → 8', '6 → 7'])
    expect(fields.map((field) => field.split(' ')[0])).toEqual([
      ...['name', 'name', 'name_2', 'name_2', 'name_3', 'name_3'],
    ])
    expect(takeAllLeftOut()).toEqual([])
  })

  test('get those of another file between them', async () => {
    expect(await insert(0)).toBe(3)
    expect(await partsIn(inOpen())).toMatchObject({
      texts: ['Contract 1', ...ANNEX_TEXTS, 'Contract 2 | Contract draft', 'Contract 3'],
      links: ['0 → 5', '0 → 4', '1 → 1', '1 → 2'],
      attachments: ATTACHED_TO_BOTH,
    })
    expect(await readdir(folder)).toEqual(['open.pdf', 'other.pdf'])
  })

  test('are replaced by those of another file, also all of them', async () => {
    expect(await replace(2, 1, 2)).toEqual({ removed: 2, inserted: 3 })
    expect(await partsIn(inOpen())).toMatchObject({
      texts: ['Contract 1', ...ANNEX_TEXTS],
      fields: ['name = Kim on 0', 'name_2 = Lee on 1', 'name_2 = Lee on 3'],
    })
    expect(await wordsIn(inOpen())).not.toMatch(/Contract [23]/)
    expect(await replace(0, 1, 2, 3)).toEqual({ removed: 4, inserted: 3 })
    expect((await partsIn(inOpen())).texts).toEqual(ANNEX_TEXTS)
    await expect(replace(7)).rejects.toThrow('no valid pages')
  })

  test('are deleted, moved and added in one save with other edits', async () => {
    const blank = { pageIndex: 3, width: 200, height: 100 }
    await save({
      ...keepsLock,
      ...{ blankPages: [blank], deletedPages: [1], pageOrder: [2, 3, 0] },
      formValues: [{ name: 'name', kind: 'text', value: 'Park' }],
      rotations: [{ pageIndex: 2, delta: 90 }],
    })
    expect(await partsIn(inOpen())).toMatchObject({
      texts: ['Contract 3', '', 'Contract 1'],
      bookmarks: ['Contract 1 → 2', 'Contract 3 → 0'],
      fields: ['name = Park on 2', 'name = Park on 0'],
    })
    expect(await wordsIn(inOpen())).not.toMatch(/Contract 2/)
    expect(await readdir(folder)).toEqual(['open.pdf', 'other.pdf'])
  })

  test('get another size and edges, and keep what they have', async () => {
    await editPdfFile(open, (document) => setPageSizeIn(document, 200, 150))
    await editPdfFile(open, (document) => cropPagesIn(document, [0], { l: 0, t: 0, r: 0.5, b: 1 }))
    const { attachments: _, ...before } = await partsOf(contract)
    expect(await partsIn(inOpen())).toMatchObject(before)
    const { bytes } = await decryptDocument(inOpen(), password ?? '')
    const [first, second] = (await PDFDocument.load(bytes)).getPages()
    expect(first!.getCropBox()).toMatchObject({ width: 100, height: 150 })
    expect(second!.getCropBox()).toMatchObject({ width: 200, height: 150 })
    expect(takeAllLeftOut()).toEqual([])
  })
})

test('an edit that fails leaves the file and the folder as they were', async () => {
  const file = await locked(contract)
  show(file, 'open')
  const keepsLock = {
    ...{ decryption: { userPassword: 'open' }, protectionDirty: false },
    encryption: { userPassword: 'open', ownerPassword: 'open', permissions: everythingAllowed },
  }
  await expect(save({ ...keepsLock, pageOrder: [0, 0, 1] })).rejects.toThrow('permutation')
  await expect(save({ ...keepsLock, deletedPages: [0], pageOrder: [1] })).rejects.toThrow(
    'permutation',
  )
  writeFileSync(other, 'no PDF')
  await expect(insert(0)).rejects.toThrow()
  expect(inOpen()).toEqual(file)
  expect(await readdir(folder)).toEqual(['open.pdf', 'other.pdf'])
})

test('pages are not put into a file that was saved in the meantime', async () => {
  show(contract)
  const added = await loadPdfFile(other)
  const inserting = editPdfFile(open, async (document) => {
    await save({ rotations: [{ pageIndex: 0, delta: 90 }] })
    return insertPdfIn(document, added, 0)
  })
  await expect(inserting).rejects.toThrow('changed')
  const [first] = (await PDFDocument.load(inOpen())).getPages()
  expect(first!.getRotation().angle).toBe(90)
  expect(await readdir(folder)).toEqual(['open.pdf', 'other.pdf'])
})

test('only one of two edits is made when both are ready at the same time', async () => {
  show(contract)
  const [first, second] = await Promise.allSettled([insert(0), insert(2)])
  expect([first.status, second.status].sort()).toEqual(['fulfilled', 'rejected'])
  expect((await partsOf(inOpen())).texts).toHaveLength(6)
})

test.each([undefined, 'open'])(
  'what was done is in the file when two edits meet (password: %s)',
  async (password) => {
    show(password ? await locked(contract) : contract, password)
    const keepsLock = password && {
      ...{ decryption: PASSWORDS, protectionDirty: false },
      encryption: { ...PASSWORDS, permissions: everythingAllowed },
    }
    const [inserted, deleted] = await Promise.allSettled([
      insert(0),
      save({ deletedPages: [2], ...keepsLock }),
    ])
    const { texts } = await partsOf(inOpen(), password)
    const pages =
      3 + (inserted.status === 'fulfilled' ? 3 : 0) - (deleted.status === 'fulfilled' ? 1 : 0)
    expect(texts).toHaveLength(pages)
  },
)

test('a new password and deleted pages go into one save', async () => {
  show(contract)
  const encryption = {
    ...{ userPassword: 'new', ownerPassword: 'new owner', permissions: everythingAllowed },
  }
  await save({ encryption, protectionDirty: true, deletedPages: [1, 2] })
  expect(await isPasswordOfOwner(inOpen(), 'new owner')).toBe(true)
  const { bytes } = await decryptDocument(inOpen(), 'new')
  expect(await partsOf(bytes)).toMatchObject(OF_THE_FIRST)
})

test('a password is removed and pages are deleted in one save', async () => {
  show(await locked(contract), 'open')
  await save({ decryption: { userPassword: 'open' }, protectionDirty: true, deletedPages: [1, 2] })
  expect(await isLocked(inOpen())).toBe(false)
  expect(await partsOf(inOpen())).toMatchObject(OF_THE_FIRST)
})

test('a copy with fewer pages does not change the file that it is a copy of', async () => {
  show(contract)
  const copy = join(folder, 'copy.pdf')
  await save({ deletedPages: [1, 2] }, copy)
  expect(inOpen()).toEqual(contract)
  expect(await partsOf(readFileSync(copy))).toMatchObject(OF_THE_FIRST)
  rmSync(copy)
})

test('the last page stays, as in GenOffice', async () => {
  show(contract)
  await save({ deletedPages: [0, 1, 2] })
  expect((await partsOf(inOpen())).texts).toEqual(['Contract 1'])
})

test('a field that is moved while a page is being deleted is moved by the next save', async () => {
  show(contract)
  const places = async () => {
    const field = (await PDFDocument.load(inOpen())).getForm().getField('name')
    const [first, second] = field.acroField.getWidgets().map((widget) => widget.getRectangle())
    return { first, second, idOfSecond: `${String(field.acroField.Kids()!.get(1)).split(' ')[0]}R` }
  }
  const before = await places()
  await save({ deletedPages: [1] })
  await save({
    formWidgetEdits: [{ widgetId: before.idOfSecond, fieldName: 'name', rect: [10, 20, 110, 40] }],
  })
  const after = await places()
  expect(after.first).toEqual(before.first)
  expect(after.second).toEqual({ x: 10, y: 20, width: 100, height: 20 })
})

test('a save without page edits adds to the file as before', async () => {
  show(contract)
  await save({ rotations: [{ pageIndex: 0, delta: 90 }] })
  expect(inOpen().subarray(0, contract.length)).toEqual(contract)
})

test('another file with a password is not added, and the person learns why', async () => {
  show(contract)
  writeFileSync(other, await locked(annex))
  const REASON = 'A PDF with a password cannot be added. Remove its password first.'
  await expect(insert(0)).rejects.toThrow(REASON)
  await expect(replace(0)).rejects.toThrow(REASON)
  await expect(mergePdfBytes(contract, [annex, await locked(annex)])).rejects.toThrow(REASON)
  expect(inOpen()).toEqual(contract)
})

test('pages that an XFA form makes are left alone, and the person learns why', async () => {
  const made = withXfa({ makesPages: true })
  const REASON = 'The pages of this PDF are made by an XFA form'
  show(made)
  await expect(insert(0)).rejects.toThrow(REASON)
  await expect(save({ deletedPages: [0] })).rejects.toThrow(REASON)
  await expect(extractPagesBytes(made, [0])).rejects.toThrow(REASON)
  await expect(mergePdfBytes(contract, [made])).rejects.toThrow(REASON)
  expect(inOpen()).toEqual(made)
})

test('an XFA form that comes with fields is named when it goes, and stays when only a size changes', async () => {
  const form = await locked(withXfa())
  show(form, 'open')
  await editPdfFile(open, (document) => setPageSizeIn(document, 200, 150))
  const { bytes } = await decryptDocument(inOpen(), 'open')
  const { catalog } = await PDFDocument.load(bytes)
  expect(String(catalog.lookup(PDFName.of('AcroForm')))).toContain('/XFA')
  expect(takeAllLeftOut()).toEqual([])
  await insert(0)
  expect(takeAllLeftOut()).toEqual(['xfa'])
  show(withXfa())
  await save({ blankPages: [{ pageIndex: 1, width: 200, height: 100 }] })
  expect(takeAllLeftOut()).toEqual(['xfa'])
})

test('a signature goes with the first change of the pages, and is named', async () => {
  const signed = await signedBy(
    issue('Alice', issue('Root', null, AUTHORITY), PERSON),
    pdfOf([{}, {}]),
  )
  show(signed)
  expect(await readPdfSignatures(signed)).toHaveLength(1)
  await save({ deletedPages: [1] })
  expect(await readPdfSignatures(inOpen())).toEqual([])
  expect(takeAllLeftOut()).toEqual(['signatures'])
})

test('a signature stays when all pages are back at their place', async () => {
  const signer = issue('Alice', issue('Root', null, AUTHORITY), PERSON)
  const signed = await signedBy(signer, pdfOf([{}, {}, {}]))
  show(signed)
  await save({ pageOrder: [0, 1, 2], rotations: [{ pageIndex: 0, delta: 90 }] })
  expect(Buffer.from(inOpen()).subarray(0, signed.length).equals(signed)).toBe(true)
  expect(takeAllLeftOut()).toEqual([])
})

const signedContract = () =>
  signedBy(issue('Alice', issue('Root', null, AUTHORITY), PERSON), pdfOf([{}, {}]))
const UNLOCKED = { protectionDirty: true, decryption: { userPassword: 'open' } }
const AS_BEFORE = {
  protectionDirty: false,
  decryption: { userPassword: 'open' },
  encryption: { ...PASSWORDS, permissions: everythingAllowed },
}

test('a signature goes when the PDF gets a password, and is named', async () => {
  const signed = await signedContract()
  show(signed)
  await save({
    protectionDirty: true,
    encryption: { ...PASSWORDS, permissions: everythingAllowed },
  })
  expect(Buffer.from(inOpen()).includes('/ByteRange')).toBe(false)
  expect(await isPasswordOfOwner(inOpen(), 'owner')).toBe(true)
  await decryptDocument(inOpen(), 'open')
  expect(takeAllLeftOut()).toEqual(['signatures'])
})

test.each([
  ['loses its password', UNLOCKED, false],
  ['is saved with the password that it has', AS_BEFORE, true],
])('a signature goes when a locked PDF %s, and is named', async (_, protection, staysLocked) => {
  show(await locked(await signedContract()), 'open')
  await save({ ...protection, rotations: [{ pageIndex: 0, delta: 90 }] })
  expect(Buffer.from(inOpen()).includes('/ByteRange')).toBe(false)
  expect(await isLocked(inOpen())).toBe(staysLocked)
  expect(takeAllLeftOut()).toEqual(['signatures'])
})

test.each([
  ['cropped', (pdf: PDFDocument) => cropPagesIn(pdf, [0], { l: 0, t: 0, r: 0.5, b: 0.5 })],
  ['resized', (pdf: PDFDocument) => setPageSizeIn(pdf, 200, 150)],
])('a signature stays when pages are %s, and goes when the PDF is locked', async (_, edit) => {
  const signed = await signedContract()
  show(signed)
  await editPdfFile(open, edit)
  expect(Buffer.from(inOpen()).subarray(0, signed.length).equals(signed)).toBe(true)
  expect(takeAllLeftOut()).toEqual([])
  show(await locked(signed), 'open')
  await editPdfFile(open, edit)
  expect(Buffer.from(inOpen()).includes('/ByteRange')).toBe(false)
  expect(takeAllLeftOut()).toEqual(['signatures'])
})

test('a signature goes when GenOffice can not append to the file, and is named', async () => {
  const signed = await signedContract()
  show(Buffer.concat([Buffer.from('\n\n'), signed]))
  await save({ rotations: [{ pageIndex: 0, delta: 90 }] })
  expect(Buffer.from(inOpen()).includes('/ByteRange')).toBe(false)
  expect(takeAllLeftOut()).toEqual(['signatures'])
})

test('what a program permits itself by a signature goes as well, and nobody misses it', async () => {
  const rights = '/Perms << /UR3 << /Type /Sig /ByteRange [0 1 2 3] /Contents <00> >> >>'
  const file = pdfOf([{ drawing: text('Kept', 20, 20) }], [], rights)
  show(file)
  await save({
    protectionDirty: true,
    encryption: { ...PASSWORDS, permissions: everythingAllowed },
  })
  expect(Buffer.from(inOpen()).includes('/ByteRange')).toBe(false)
  const { bytes } = await decryptDocument(inOpen(), 'open')
  expect(await partsOf(bytes)).toEqual(await partsOf(file))
  expect(takeAllLeftOut()).toEqual([])
})

test('the parts of a signed page hold no signature', async () => {
  const parts = await splitPagesBytes(await signedContract(), 2)
  expect(Buffer.from(parts).includes('/ByteRange')).toBe(false)
  expect(takeAllLeftOut()).toEqual(['signatures'])
})

test('a locked PDF without a signature loses nothing with its password', async () => {
  show(await locked(contract), 'open')
  await save(UNLOCKED)
  expect(await partsOf(inOpen())).toEqual(await partsOf(contract))
  expect(takeAllLeftOut()).toEqual([])
})

test('a file of many pages is split in the order of its pages', async () => {
  const pages = Array.from({ length: 11 }, (_, page) => ({ drawing: text(`Page ${page}`, 20, 20) }))
  const files = await splitPdfBytes(pdfOf(pages), 3)
  const texts = await Promise.all(files.map(async (file) => (await partsOf(file)).texts))
  expect(texts).toEqual([
    ...[
      [0, 1, 2],
      [3, 4, 5],
      [6, 7, 8],
      [9, 10],
    ].map((part) => part.map((page) => `Page ${page}`)),
  ])
})
