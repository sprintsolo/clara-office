import { expect, test, type Page } from '@playwright/test'
import { decodePDFRawStream, PDFDocument, PDFRawStream } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { pdfOf, stream, withXfa } from '../../library/files/tests/pdfs'
import { encryptDocument, isPasswordOfOwner } from '../../pdf/lock'
import { AUTHORITY, issue, PERSON } from '../certificates'
import { fileWithParts, partsOf } from '../pdf-parts'
import { signedBy } from '../signed-pdfs'
import { collectDownloads, open } from './editor'
import { draw, goTo, isReady, saver, tab, tool, withRoomToShrink } from './pdf'

const PASSWORDS = { userPassword: 'open', ownerPassword: 'owner' }
const contract = fileWithParts({
  ...{ title: 'Contract', value: 'Kim', attached: 'of the contract', places: [0, 2] },
})
const annex = fileWithParts({
  ...{ title: 'Annex', value: 'Lee', attached: 'of the annex', places: [1, 0], labels: '' },
})
async function locked(file: Uint8Array): Promise<Uint8Array> {
  const document = await PDFDocument.load(file, { updateMetadata: false })
  const permissions = { printing: true, modifying: true, copying: true, annotating: true }
  encryptDocument(document, { ...PASSWORDS, permissions })
  return document.save({ useObjectStreams: false })
}
async function partsBehindLock(file: Uint8Array) {
  expect(await isPasswordOfOwner(file, PASSWORDS.ownerPassword)).toBe(true)
  return partsOf(file, PASSWORDS.userPassword)
}
async function widthsOf(file: Uint8Array): Promise<number[]> {
  const data = new Uint8Array(file)
  const loading = getDocument({ data, password: PASSWORDS.ownerPassword, verbosity: 0 })
  const pdf = await loading.promise
  const pages = await Promise.all(
    Array.from({ length: pdf.numPages }, (_, index) => pdf.getPage(index + 1)),
  )
  const widths = pages.map((page) => Math.round(page.getViewport({ scale: 1 }).width))
  await loading.destroy()
  return widths
}

const notice = (page: Page) =>
  page.locator('.pdf-toast-notice').filter({ hasNotText: 'Recognizing scanned pages' })
const thumbs = (page: Page) => page.locator('.pdf-thumb')
const undo = (page: Page) => page.getByRole('button', { name: /^Undo/ }).first()

async function start(page: Page, file: Uint8Array, password?: string) {
  await open(page, 'pdf', 'contract.pdf', Buffer.from(file), '', 'en')
  if (password) {
    await page
      .getByRole('dialog', { name: 'This PDF is encrypted' })
      .locator('input')
      .fill(password)
    await page.keyboard.press('Enter')
  }
  await isReady(page)
  await tab(page, 'Pages')
}
async function choose(page: Page, ask: () => Promise<unknown>, ...files: Uint8Array[]) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), ask()])
  await chooser.setFiles(
    files.map((file, index) => ({
      name: `annex ${index + 1}.pdf`,
      mimeType: 'application/pdf',
      buffer: Buffer.from(file),
    })),
  )
}
async function answerWith(page: Page, value: string) {
  await page.getByRole('dialog').locator('input').first().fill(value)
  await page.getByRole('dialog').locator('.btn-primary').click()
}
async function saveAs(page: Page, name: string): Promise<Uint8Array> {
  const downloads = collectDownloads(page)
  await page.keyboard.press('ControlOrMeta+Shift+s')
  await page.locator('.co-dialog input').fill(name)
  await page.locator('.co-dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => downloads.map((file) => file.name)).toEqual([`${name}.pdf`])
  return downloads[0]!.bytes
}
const importAfter = async (page: Page, number: number, file: Uint8Array) => {
  await goTo(page, number)
  await choose(page, () => tool(page, 'Import pages'), file)
}

test('a page is deleted, another one is added and all are turned around in one save', async ({
  page,
}) => {
  await start(page, contract)
  const save = saver(page)
  await goTo(page, 2)
  await tool(page, 'Delete page')
  await expect(thumbs(page)).toHaveCount(2)
  await goTo(page, 2)
  await tool(page, 'Insert blank page')
  await expect(thumbs(page)).toHaveCount(3)
  await tool(page, 'Reverse order')
  await expect(undo(page)).toBeEnabled()
  const saved = await save()
  expect(await partsOf(saved)).toMatchObject({
    texts: ['', 'Contract 3', 'Contract 1'],
    bookmarks: ['Contract 1 → 2', 'Contract 3 → 1'],
    attachments: ['prices.csv: of the contract'],
  })
  await expect(notice(page)).toHaveText(/^Could not be kept: links to removed pages\./)
  await notice(page).getByRole('button').click()
  await expect(notice(page)).toHaveCount(0)
  await expect(page.getByTitle('name', { exact: true }).first()).toHaveValue('Kim')
})

test('the pages of another file come with what belongs to them, and Undo takes them out', async ({
  page,
}) => {
  await start(page, contract)
  const save = saver(page)
  await importAfter(page, 1, annex)
  await expect(thumbs(page)).toHaveCount(6)
  expect(await partsOf(await save())).toMatchObject({
    texts: [
      ...['Contract 1', 'Annex 1', 'Annex 2 | Annex draft', 'Annex 3'],
      ...['Contract 2 | Contract draft', 'Contract 3'],
    ],
    links: ['0 → 5', '0 → 4', '1 → 1', '1 → 2'],
    attachments: ['prices (2).csv: of the annex', 'prices.csv: of the contract'],
  })
  await expect(undo(page)).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(thumbs(page)).toHaveCount(3)
  expect(Buffer.compare(await save(), contract)).toBe(0)
})

test('Undo brings back the pages that were replaced, also after a save', async ({ page }) => {
  await start(page, contract)
  const save = saver(page)
  await tool(page, 'Replace pages')
  await choose(page, () => answerWith(page, '1-2'), annex)
  await expect(thumbs(page)).toHaveCount(4)
  expect((await partsOf(await save())).texts).toHaveLength(4)
  await expect(undo(page)).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(thumbs(page)).toHaveCount(3)
  expect(Buffer.compare(await save(), contract)).toBe(0)
})

test('Undo brings back a page that was deleted and the order of the pages', async ({ page }) => {
  await start(page, contract)
  await goTo(page, 2)
  await tool(page, 'Delete page')
  await expect(thumbs(page)).toHaveCount(2)
  await tool(page, 'Reverse order')
  await expect(undo(page)).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(thumbs(page)).toHaveCount(3)
  await expect(undo(page)).toBeDisabled()
  expect(await partsOf(await saveAs(page, 'copy'))).toEqual(await partsOf(contract))
})

test('the notice of what an edit lost goes and comes with Undo and Redo', async ({ page }) => {
  await start(page, withXfa())
  const lost = notice(page).filter({ hasText: 'Could not be kept: XFA form data.' })
  await importAfter(page, 1, annex)
  await expect(thumbs(page)).toHaveCount(4)
  await expect(lost).toHaveCount(1)
  await expect(undo(page)).toBeEnabled()
  await importAfter(page, 1, annex)
  await expect(thumbs(page)).toHaveCount(7)
  await expect(undo(page)).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(thumbs(page)).toHaveCount(4)
  await expect(lost).toHaveCount(1)
  await expect(undo(page)).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(thumbs(page)).toHaveCount(1)
  await expect(lost).toHaveCount(0)
  const redo = page.getByRole('button', { name: /^Redo/ }).first()
  await expect(redo).toBeEnabled()
  await redo.click()
  await expect(thumbs(page)).toHaveCount(4)
  await expect(lost).toHaveCount(1)
})

test('each page edit of a locked PDF keeps the lock with both passwords', async ({ page }) => {
  await start(page, await locked(contract), PASSWORDS.userPassword)
  const downloads = collectDownloads(page)
  const next = async (count: number) => {
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(count)
    return downloads[count - 1]!.bytes
  }
  await tool(page, 'Split PDF')
  await answerWith(page, '2')
  expect((await partsBehindLock(await next(2))).texts).toEqual(['Contract 3'])
  expect((await partsBehindLock(await downloads[0]!.bytes)).texts).toEqual([
    ...['Contract 1', 'Contract 2 | Contract draft'],
  ])
  await expect(notice(page)).toHaveCount(1)
  await notice(page).getByRole('button').click()

  await choose(page, () => tool(page, 'Merge PDF'), annex, contract)
  expect((await partsBehindLock(await next(3))).texts).toHaveLength(9)

  await tool(page, 'Replace pages')
  await choose(page, () => answerWith(page, '1-2'), annex)
  await expect(thumbs(page)).toHaveCount(4)
  await importAfter(page, 4, annex)
  await expect(thumbs(page)).toHaveCount(7)
  await tool(page, 'Page size')
  await page.getByRole('dialog').getByRole('button', { name: /A5/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await goTo(page, 1)
  await tool(page, 'Delete page')
  await expect(thumbs(page)).toHaveCount(6)
  await page.keyboard.press('ControlOrMeta+s')
  const saved = await next(4)
  expect(await partsBehindLock(saved)).toMatchObject({
    texts: [
      ...['Annex 2 | Annex draft', 'Annex 3', 'Contract 3'],
      ...['Annex 1', 'Annex 2 | Annex draft', 'Annex 3'],
    ],
  })
  expect(new Set(await widthsOf(saved))).toEqual(new Set([420]))
})

test('a signature goes only with a save of new pages, and the person can still undo them', async ({
  page,
}) => {
  const signer = issue('Alice', issue('Root', null, AUTHORITY), PERSON)
  const signed = await signedBy(signer, pdfOf([{}, {}]))
  await start(page, signed)
  const save = saver(page)
  await expect(page.locator('.pdf-sig-banner')).toBeVisible()
  await goTo(page, 2)
  await tool(page, 'Delete page')
  await expect(notice(page)).toContainText(
    'Saving these page changes removes the digital signature',
  )
  await expect(undo(page)).toBeEnabled()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(thumbs(page)).toHaveCount(2)
  await expect(notice(page)).toHaveCount(0)

  await goTo(page, 2)
  await tool(page, 'Delete page')
  await expect(thumbs(page)).toHaveCount(1)
  const saved = await save()
  expect(saved.includes('/ByteRange')).toBe(false)
  await expect(notice(page)).toContainText('Could not be kept: digital signatures.')
  await expect(page.locator('.pdf-sig-banner')).toHaveCount(0)
})

const signedContract = () =>
  signedBy(issue('Alice', issue('Root', null, AUTHORITY), PERSON), pdfOf([{}, {}]))
const WILL_GO = 'Saving these changes removes the digital signature'
const signatures = (page: Page) => page.locator('.pdf-sig-banner')

test('a signature goes with a save that sets a password, and the person is told before', async ({
  page,
}) => {
  await start(page, await signedContract())
  const save = saver(page)
  await expect(signatures(page)).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
  await tab(page, 'Annotate')
  await tool(page, 'Protect')
  const passwords = page.locator('.pdf-protect-dialog input[type=password]')
  await passwords.nth(0).fill('open')
  await passwords.nth(1).fill('open')
  await page.locator('.pdf-protect-dialog').getByRole('button', { name: 'Apply' }).click()
  await expect(notice(page)).toContainText(WILL_GO)
  const saved = await save()
  expect(saved.includes('/ByteRange')).toBe(false)
  expect((await partsOf(saved, 'open')).texts).toHaveLength(2)
  await expect(notice(page)).toContainText('Could not be kept: digital signatures.')
  await expect(signatures(page)).toHaveCount(0)
})

test('a signature stays when the password is taken back before the save, and nobody says otherwise', async ({
  page,
}) => {
  const signed = await signedContract()
  await start(page, signed)
  const save = saver(page)
  await tab(page, 'Annotate')
  await tool(page, 'Protect')
  const dialog = page.locator('.pdf-protect-dialog')
  await dialog.locator('input[type=password]').nth(0).fill('open')
  await dialog.locator('input[type=password]').nth(1).fill('open')
  await dialog.getByRole('button', { name: 'Apply' }).click()
  await expect(notice(page)).toContainText(WILL_GO)
  await tool(page, 'Protect')
  await dialog.getByRole('button', { name: /Remove/ }).click()
  await expect(notice(page)).toHaveCount(0)
  await draw(page, page, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
  await expect(notice(page)).toHaveCount(0)
  const saved = await save()
  expect(saved.subarray(0, signed.length).equals(signed)).toBe(true)
  await expect(signatures(page)).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
})

test('a signature in a PDF with a password goes with the first save, and the person is told before', async ({
  page,
}) => {
  await start(page, await locked(await signedContract()), 'open')
  const save = saver(page)
  await expect(signatures(page)).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
  await draw(page, page, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
  await expect(notice(page)).toContainText(WILL_GO)
  await page.keyboard.press('ControlOrMeta+z')
  await expect(notice(page)).toHaveCount(0)
  await draw(page, page, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
  const saved = await save()
  expect(saved.includes('/ByteRange')).toBe(false)
  await partsBehindLock(saved)
  await expect(notice(page)).toContainText('Could not be kept: digital signatures.')
  await expect(signatures(page)).toHaveCount(0)
})

async function streamsIn(file: Uint8Array): Promise<string> {
  const { context } = await PDFDocument.load(file, { updateMetadata: false })
  return context
    .enumerateIndirectObjects()
    .map(([, object]) =>
      object instanceof PDFRawStream
        ? Buffer.from(decodePDFRawStream(object).decode()).toString('latin1')
        : '',
    )
    .join('\n')
}
const ATTACHED = 'three million won'
const signedWithAssociatedFile = () =>
  signedBy(
    issue('Alice', issue('Root', null, AUTHORITY), PERSON),
    pdfOf(
      [{ entries: '/Annots [102 0 R]' }, {}],
      [
        '<< /Type /Filespec /F (quote.txt) /UF (quote.txt) /AFRelationship /Data /EF << /F 101 0 R >> >>',
        stream(ATTACHED, '/Type /EmbeddedFile'),
        '<< /Type /Annot /Subtype /Square /Rect [20 20 40 40] /C [1 0 0] /AF [100 0 R] >>',
      ],
      '/Names << /EmbeddedFiles << /Names [(quote.txt) 100 0 R] >> >> /AF [100 0 R]',
    ),
  )
async function removeAttachment(page: Page) {
  await tab(page, 'View')
  await tool(page, 'Attachments')
  await page.locator('.pdf-attachment').getByRole('button', { name: 'Remove' }).click()
}

test('a removed attachment leaves a signed PDF when a page goes with it', async ({ page }) => {
  const signed = await signedWithAssociatedFile()
  expect(await streamsIn(signed)).toContain(ATTACHED)
  await start(page, signed)
  const save = saver(page)
  await goTo(page, 2)
  await tool(page, 'Delete page')
  await removeAttachment(page)
  expect(await streamsIn(await save())).not.toContain(ATTACHED)
})

test('a removed attachment leaves a signed PDF also when the signature goes with a later save', async ({
  page,
}) => {
  const signed = await signedWithAssociatedFile()
  await start(page, signed)
  const save = saver(page)
  await removeAttachment(page)
  const stillSigned = await save()
  expect(stillSigned.subarray(0, signed.length).equals(signed)).toBe(true)
  expect(await streamsIn(stillSigned)).toContain(ATTACHED)
  await tool(page, 'Thumbnails')
  await goTo(page, 2)
  await tab(page, 'Pages')
  await tool(page, 'Delete page')
  expect(await streamsIn(await save())).not.toContain(ATTACHED)
})

test('a removed attachment leaves a signed PDF when its password goes with it', async ({
  page,
}) => {
  await start(page, await locked(await signedWithAssociatedFile()), 'owner')
  const save = saver(page)
  await tab(page, 'Annotate')
  await tool(page, 'Protect')
  await page
    .locator('.pdf-protect-dialog')
    .getByRole('button', { name: /Remove/ })
    .click()
  await removeAttachment(page)
  expect(await streamsIn(await save())).not.toContain(ATTACHED)
})

test('a smaller copy of a signed PDF has no signature, and the open PDF keeps its own', async ({
  page,
}) => {
  const large = await (await withRoomToShrink(pdfOf([{}, {}]))).save({ useObjectStreams: false })
  const signer = issue('Alice', issue('Root', null, AUTHORITY), PERSON)
  const signed = await signedBy(signer, large)
  await start(page, signed)
  const downloads = collectDownloads(page)
  await expect(signatures(page)).toBeVisible()
  await tool(page, 'Reduce file size')
  await page.locator('.co-dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => downloads.length).toBe(1)
  const copy = await downloads[0]!.bytes
  expect(copy.length).toBeLessThan(signed.length)
  expect(copy.includes('/ByteRange')).toBe(false)
  await expect(
    notice(page).filter({ hasText: 'Could not be kept: digital signatures.' }),
  ).toBeVisible()
  await expect(signatures(page)).toBeVisible()
  const save = saver(page)
  await draw(page, page, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
  const saved = await save()
  expect(saved.subarray(0, signed.length).equals(signed)).toBe(true)
})

test('a file that can not be added is refused in words, and the open one stays as it is', async ({
  page,
}) => {
  await start(page, contract)
  await importAfter(page, 1, await locked(annex))
  await expect(notice(page)).toContainText(
    'A PDF with a password cannot be added. Remove its password first.',
  )
  await importAfter(page, 1, withXfa({ makesPages: true }))
  await expect(notice(page)).toContainText('are made by an XFA form')
  await expect(thumbs(page)).toHaveCount(3)
  await expect(undo(page)).toBeDisabled()
})

test('Save As leaves out a deleted page and keeps the lock', async ({ page }) => {
  await start(page, await locked(contract), PASSWORDS.userPassword)
  await goTo(page, 1)
  await tool(page, 'Delete page')
  await expect(thumbs(page)).toHaveCount(2)
  expect(await partsBehindLock(await saveAs(page, 'copy'))).toMatchObject({
    texts: ['Contract 2 | Contract draft', 'Contract 3'],
    bookmarks: ['Contract 2 → 0', 'Contract 3 → 1'],
    fields: ['name = Kim on 1'],
  })
})
