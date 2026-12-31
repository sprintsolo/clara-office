import { deflateSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument, PDFName } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { encryptDocument } from '../../../apps/pdf/src/main/pdf-crypt'
import { withLayers } from '../../library/files/tests/pdfs'
import { collectDownloads, open, sample } from './editor'
import {
  commentsIn,
  fillForm,
  goTo,
  GUIDE,
  highlight,
  isReady,
  tab,
  textOf,
  tool,
  valuesIn,
} from './pdf'

const PASSWORDS = { userPassword: 'open', ownerPassword: 'owner' }
const NAME = 'Hong Gildong'
const question = (page: Page) => page.locator('.co-dialog')
const passwordOf = (page: Page) => page.getByRole('dialog', { name: 'This PDF is encrypted' })
const isPng = (bytes: Uint8Array) => strFromU8(bytes.slice(1, 4)) === 'PNG'

async function withRoomToShrink(file: Uint8Array) {
  const document = await PDFDocument.load(file)
  const contents = deflateSync('words that repeat '.repeat(20_000), { level: 0 })
  const stream = document.context.stream(contents, { Filter: 'FlateDecode' })
  document.catalog.set(PDFName.of('Notes'), document.context.register(stream))
  return document
}
async function locked(
  document: PDFDocument,
  rights: { copying?: boolean } = {},
  passwords: { userPassword: string } = PASSWORDS,
) {
  const all = { printing: true, modifying: true, copying: true, annotating: true }
  encryptDocument(document, { ...passwords, permissions: { ...all, ...rights } })
  return Buffer.from(await document.save({ useObjectStreams: false }))
}

/** The newest list of objects does not name the lock, and the end of the file does not name a list. */
function withLostLock(file: Buffer) {
  const text = file.toString('latin1')
  const [, trailer] = /trailer\s*<<([^]*)>>\s*startxref/.exec(text)!
  const [root] = /\/Root \d+ \d+ R/.exec(trailer!)!
  const list = (number: number, entries: string) =>
    `\n${number} 0 obj\n<<${entries}/Type/XRef/W[1 1 1]/Index[0 1]/Length 3>>\nstream\n\0\0\0\nendstream\nendobj`
  const lists = list(9998, trailer!) + list(9999, `/Size 1${root}`)
  const objects = text.slice(0, text.lastIndexOf('xref\n0 '))
  return Buffer.from(`${objects}${lists}\nstartxref\n0\n%%EOF\n`, 'latin1')
}
const withLockUnknownToPdfium = (file: Buffer) =>
  Buffer.from(
    file.toString('latin1').replace(/\/StmF \/StdCF\s\/StrF \/StdCF/, '/StmF/StdCF/StrF/Identity'),
    'latin1',
  )

async function start(page: Page, file: Uint8Array = GUIDE.bytes, password?: string) {
  const downloads = collectDownloads(page)
  await open(page, 'pdf', GUIDE.name, Buffer.from(file), '', 'en')
  if (password) await answer(page, password)
  await isReady(page)
  const result = async () => {
    await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(1)
    return { name: downloads[0]!.name, bytes: new Uint8Array(await downloads[0]!.bytes) }
  }
  return { downloads, result }
}
async function answer(page: Page, password: string) {
  await passwordOf(page).locator('input').fill(password)
  await page.keyboard.press('Enter')
}

async function reduceFileSize(page: Page) {
  await tab(page, 'Pages')
  await tool(page, 'Reduce file size')
}
async function makeSmaller(page: Page) {
  await reduceFileSize(page)
  await expect(question(page).locator('input')).toHaveValue('guide-small')
  await question(page).getByRole('button', { name: 'Save', exact: true }).click()
}
async function exportPictures(page: Page) {
  await tab(page, 'Home')
  await tool(page, 'PDF Converter')
  await page.locator('.rb-drop button', { hasText: 'Export as PNG' }).click()
}
async function putPagesOnSheets(page: Page) {
  await tab(page, 'Pages')
  await tool(page, 'Merge pages')
  await page.getByRole('dialog').locator('.btn-primary').click()
}
async function cutPages(page: Page) {
  await tab(page, 'Pages')
  await tool(page, 'Split pages')
  await page.getByRole('dialog').locator('.dlg-options').first().click()
}
async function compareWith(page: Page, name: string, file: Uint8Array) {
  await tab(page, 'View')
  if (!(await page.locator('.pdf-compare').isVisible())) await tool(page, 'Compare')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.pdf-compare-pick').click(),
  ])
  await chooser.setFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(file) })
}

async function pagesWith(file: Uint8Array, password?: string) {
  const loading = getDocument({ data: new Uint8Array(file), password, verbosity: 0 })
  try {
    const document = await loading.promise
    const rights = await document.getPermissions()
    return { pages: document.numPages, areRightsLimited: rights !== null }
  } catch (error) {
    return (error as Error).name
  } finally {
    await loading.destroy()
  }
}
async function expectSameLock(file: Uint8Array, pages: number) {
  expect(await pagesWith(file)).toBe('PasswordException')
  for (const password of Object.values(PASSWORDS))
    expect(await pagesWith(file, password)).toMatchObject({ pages })
}
const bookmarksIn = async (file: Uint8Array) => {
  const loading = getDocument({ data: new Uint8Array(file), verbosity: 0 })
  const outline = await (await loading.promise).getOutline()
  await loading.destroy()
  return outline?.map(({ title }) => title)
}

async function fieldsOn(number: number, file: Uint8Array): Promise<unknown[]> {
  const loading = getDocument({ data: new Uint8Array(file), verbosity: 0 })
  const annotations = await (await (await loading.promise).getPage(number)).getAnnotations()
  await loading.destroy()
  return annotations.map(({ fieldValue }) => fieldValue)
}
async function coloursOn(number: number, file: Uint8Array): Promise<string[]> {
  const loading = getDocument({ data: new Uint8Array(file), verbosity: 0 })
  const { fnArray, argsArray } = await (
    await (await loading.promise).getPage(number)
  ).getOperatorList()
  await loading.destroy()
  return argsArray
    .filter((_, index) => fnArray[index] === OPS.setFillRGBColor)
    .map((colour) => String(colour))
}

test('a smaller copy has the edits that are not saved, the text and the bookmarks', async ({
  page,
}) => {
  const original = await (await withRoomToShrink(GUIDE.bytes)).save({ useObjectStreams: false })
  const { result } = await start(page, original)
  await fillForm(page, page, NAME)
  await makeSmaller(page)
  const { name, bytes } = await result()
  expect(name).toBe('guide-small.pdf')
  expect(bytes.length).toBeLessThan(original.length / 2)
  expect(await valuesIn(bytes)).toMatchObject({ name: NAME, bread: 'Rye bread' })
  expect(await textOf(bytes, 1)).toBe(await textOf(original, 1))
  expect(await bookmarksIn(bytes)).toEqual(await bookmarksIn(original))
  expect(await bookmarksIn(bytes)).not.toHaveLength(0)
  await expect(page.locator('.pdf-toast')).toContainText('Reduced by about')
  await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()
})

test('a comment that is being written is in the smaller copy', async ({ page }) => {
  const original = await (await withRoomToShrink(GUIDE.bytes)).save({ useObjectStreams: false })
  const { result } = await start(page, original)
  await tab(page, 'Annotate')
  await tool(page, 'Note')
  await page.locator('.pdf-scroll').click({ position: { x: 500, y: 300 } })
  await page.locator('.pdf-note-draft-box textarea').fill('half a thought')
  await makeSmaller(page)
  const comments = await commentsIn((await result()).bytes)
  expect(comments).toContainEqual(expect.objectContaining({ contents: 'half a thought' }))
})

test('the person is told when a copy would not be smaller', async ({ page }) => {
  const small = await PDFDocument.load(sample('form.pdf'))
  const { downloads } = await start(page, await small.save())
  await makeSmaller(page)
  await expect(page.locator('.pdf-toast')).toContainText('This file is already small')
  expect(downloads).toHaveLength(0)
})

test('nothing is made from pages with marks that are not removed yet', async ({ page }) => {
  const { downloads } = await start(page)
  await tab(page, 'Annotate')
  await tool(page, 'Redact area')
  const { x, y } = (await page.locator('.pdf-page-content').first().boundingBox())!
  await page.mouse.move(x + 100, y + 100)
  await page.mouse.down()
  await page.mouse.move(x + 260, y + 160, { steps: 5 })
  await page.mouse.up()
  for (const make of [reduceFileSize, exportPictures]) {
    await make(page)
    const notice = page.locator('.pdf-toast-notice')
    await expect(notice).toContainText(/redact/i)
    await notice.getByRole('button').click()
    await expect(notice).toHaveCount(0)
  }
  expect(downloads).toHaveLength(0)
})

test('no sheets and no parts are made of pages with a hidden layer', async ({ page }) => {
  const document = await PDFDocument.load(withLayers())
  document.addPage()
  const { downloads } = await start(page, await document.save())
  for (const make of [putPagesOnSheets, cutPages]) {
    await make(page)
    const notice = page.locator('.pdf-toast-notice')
    await expect(notice).toContainText('This PDF has hidden layers')
    await notice.getByRole('button').click()
    await expect(notice).toHaveCount(0)
  }
  expect(downloads).toHaveLength(0)
})

test('pictures show the edits that are not saved', async ({ page }) => {
  const { result, downloads } = await start(page)
  await exportPictures(page)
  const before = unzipSync((await result()).bytes)
  downloads.length = 0
  await fillForm(page, page, NAME)
  await exportPictures(page)
  const { name, bytes } = await result()
  const after = unzipSync(bytes)
  expect(name).toBe('guide.zip')
  expect(Object.keys(after)).toEqual([1, 2, 3, 4, 5].map((number) => `guide-p${number}.png`))
  expect(Object.values(after).every(isPng)).toBe(true)
  const isSame = (picture: string) => Buffer.from(before[picture]!).equals(after[picture]!)
  expect(Object.keys(after).filter((picture) => !isSame(picture))).toEqual(['guide-p4.png'])
  await goTo(page, 1)
  await highlight(page, page, 'How we run')
  await expect(page.locator('.pdf-toast')).toHaveCount(0)
})

test('an edit that is made while the others are written is in the new file, too', async ({
  page,
}) => {
  const original = await (await withRoomToShrink(GUIDE.bytes)).save({ useObjectStreams: false })
  const { result, downloads } = await start(page, original)
  let letGo = () => {}
  const isHeld = new Promise<void>((resolve) => {
    void page.route(/ClaraSansKR/, async (route) => {
      resolve()
      await new Promise<void>((go) => (letGo = go))
      await route.continue()
    })
  })
  await goTo(page, 4)
  await page.getByTitle('name', { exact: true }).fill('홍길동')
  await reduceFileSize(page)
  await isHeld
  await goTo(page, 1)
  await highlight(page, page, 'How we run')
  letGo()
  await question(page).getByRole('button', { name: 'Save', exact: true }).click()
  const { bytes } = await result()
  expect(await valuesIn(bytes)).toMatchObject({ name: '홍길동' })
  expect(await commentsIn(bytes)).toHaveLength((await commentsIn(GUIDE.bytes)).length + 1)
  downloads.length = 0
  await exportPictures(page)
  expect(Object.keys(unzipSync((await result()).bytes))).toHaveLength(5)
})

test('several pages on a sheet show their form fields and comments', async ({ page }) => {
  const { result } = await start(page)
  await highlight(page, page, 'How we run')
  await fillForm(page, page, NAME)
  await putPagesOnSheets(page)
  const { name, bytes } = await result()
  expect(name).toBe('guide-2in1.pdf')
  expect(await pagesWith(bytes)).toMatchObject({ pages: 3 })
  expect(await textOf(bytes, 1)).toContain(await textOf(GUIDE.bytes, 1))
  expect(await textOf(bytes, 2)).toContain(NAME)
  const colours = [...(await coloursOn(1, GUIDE.bytes)), ...(await coloursOn(2, GUIDE.bytes))]
  expect((await coloursOn(1, bytes)).filter((each) => !colours.includes(each))).not.toEqual([])
})

test('a page is cut into several that show the form fields', async ({ page }) => {
  const { result } = await start(page)
  await fillForm(page, page, NAME)
  await cutPages(page)
  const { name, bytes } = await result()
  expect(name).toBe('guide-split.pdf')
  const pages = (await PDFDocument.load(bytes)).getPages()
  expect(pages).toHaveLength(10)
  expect(await fieldsOn(7, bytes)).toContain(NAME)
  const [whole] = (await PDFDocument.load(GUIDE.bytes)).getPages()
  expect(pages[0]!.getWidth() * pages[0]!.getHeight()).toBeCloseTo(
    (whole!.getWidth() * whole!.getHeight()) / 2,
  )
})

for (const [what, make, pages] of [
  ['a smaller copy', makeSmaller, 5],
  ['sheets', putPagesOnSheets, 3],
  ['cut pages', cutPages, 10],
] as const)
  test(`${what} of a locked PDF have its lock`, async ({ page }) => {
    const { result } = await start(page, await locked(await withRoomToShrink(GUIDE.bytes)), 'open')
    await make(page)
    await expectSameLock((await result()).bytes, pages)
    await expect(question(page)).toHaveCount(0)
  })

test('the person agrees to pictures of a locked PDF before they are made', async ({ page }) => {
  const file = await locked(await PDFDocument.load(GUIDE.bytes))
  const { downloads, result } = await start(page, file, 'open')
  await exportPictures(page)
  await expect(question(page)).toContainText('The new file will have no password')
  await question(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(question(page)).toHaveCount(0)
  await exportPictures(page)
  await expect(question(page)).toBeVisible()
  expect(downloads).toHaveLength(0)
  await question(page).getByRole('button', { name: 'Export as PNG' }).click()
  expect(Object.keys(unzipSync((await result()).bytes))).toHaveLength(5)
})

for (const [opens, userPassword] of [
  ['with a password', 'open'],
  ['without one', ''],
] as const)
  test(`no pictures are made of a PDF that opens ${opens} when its lock is hard to find`, async ({
    page,
  }) => {
    const document = await PDFDocument.load(GUIDE.bytes)
    const file = await locked(document, { copying: false }, { ...PASSWORDS, userPassword })
    const { downloads } = await start(page, withLostLock(file), userPassword)
    await exportPictures(page)
    await expect(page.locator('.pdf-toast-notice')).toContainText(
      'the lock of this PDF cannot be taken off',
    )
    expect(downloads).toHaveLength(0)
  })

test('the lock of a PDF is also found when a letter of its name is a number', async ({ page }) => {
  const document = await PDFDocument.load(GUIDE.bytes)
  const file = await locked(document, { copying: false }, { ...PASSWORDS, userPassword: '' })
  const spelled = file.toString('latin1').replace(/\/Encrypt\b/, '/#45ncrypt')
  const { downloads } = await start(page, Buffer.from(spelled, 'latin1'))
  await exportPictures(page)
  await expect(question(page)).toContainText('does not allow copying')
  expect(downloads).toHaveLength(0)
})

test('readers make no pictures of a PDF whose owner forbids copying', async ({ page }) => {
  const file = await locked(await PDFDocument.load(GUIDE.bytes), { copying: false })
  const { downloads } = await start(page, file, 'open')
  await exportPictures(page)
  await expect(question(page)).toContainText('does not allow copying')
  await question(page).getByRole('button').click()
  await expect(question(page)).toHaveCount(0)
  await makeSmaller(page)
  await expect(page.locator('.pdf-toast')).toContainText('This file is already small')
  expect(downloads).toHaveLength(0)
})

test('two PDFs are compared page by page, also when the other one is locked', async ({ page }) => {
  await start(page)
  const other = await PDFDocument.load(GUIDE.bytes)
  other.getPage(1).drawText('A line that only the other one has', { x: 60, y: 60, size: 12 })
  const file = await other.save()
  await compareWith(page, 'other.pdf', file)
  const rows = page.locator('.pdf-compare-row')
  await expect(rows).toHaveCount(1, { timeout: 30_000 })
  await expect(rows).toContainText('Page 2')
  await expect(page.locator('.pdf-compare-other')).toHaveText('other.pdf')

  const lockedOther = await locked(await PDFDocument.load(GUIDE.bytes))
  await compareWith(page, 'locked.pdf', lockedOther)
  await answer(page, 'wrong')
  await expect(passwordOf(page).getByRole('alert')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(passwordOf(page)).toHaveCount(0)
  await expect(page.locator('.pdf-compare-other')).toHaveText('other.pdf')

  await compareWith(page, 'locked.pdf', lockedOther)
  await expect(passwordOf(page)).toContainText('locked.pdf')
  await answer(page, 'open')
  await expect(page.locator('.pdf-compare-other')).toHaveText('locked.pdf')
  await expect(page.locator('.pdf-compare')).toContainText('Both documents carry the same text')
})

test('a locked PDF is compared with a PDF that has another password, and with one that has none', async ({
  page,
}) => {
  await start(page, await locked(await PDFDocument.load(GUIDE.bytes)), 'open')
  const isTheSameText = () =>
    expect(page.locator('.pdf-compare')).toContainText('Both documents carry the same text', {
      timeout: 30_000,
    })
  await compareWith(page, 'other.pdf', GUIDE.bytes)
  await isTheSameText()
  const other = await PDFDocument.load(GUIDE.bytes)
  await compareWith(page, 'locked.pdf', await locked(other, {}, { userPassword: 'theirs' }))
  await answer(page, 'theirs')
  await expect(page.locator('.pdf-compare-other')).toHaveText('locked.pdf')
  await isTheSameText()
})

test('the file to compare is asked for before PDFium has arrived', async ({ page }) => {
  let letGo = () => {}
  const isAsked = new Promise<void>((go) => (letGo = go))
  await page.route(/\.wasm/, async (route) => {
    await isAsked
    await route.continue()
  })
  await start(page)
  await compareWith(page, 'other.pdf', GUIDE.bytes)
  letGo()
  await expect(page.locator('.pdf-compare-other')).toHaveText('other.pdf')
})

test('a PDF is compared whose lock PDFium does not know', async ({ page }) => {
  await start(page, sample('form-lock-except-texts.pdf'), 'open')
  await compareWith(page, 'other.pdf', sample('form.pdf'))
  await expect(page.locator('.pdf-compare-other')).toHaveText('other.pdf')
  await expect(page.locator('.pdf-compare')).toContainText('Both documents carry the same text')
  const guide = await locked(await PDFDocument.load(GUIDE.bytes), {}, { userPassword: '' })
  await compareWith(page, 'guide.pdf', withLockUnknownToPdfium(guide))
  await expect(page.locator('.pdf-compare-other')).toHaveText('guide.pdf')
})

test('the person is told why there are no pictures of a PDF whose lock stays', async ({ page }) => {
  const { downloads } = await start(page, sample('form-attachment-locked.pdf'), 'open')
  await exportPictures(page)
  await expect(page.locator('.pdf-toast-notice')).toContainText(
    'the lock of this PDF cannot be taken off',
  )
  expect(downloads).toHaveLength(0)
})

test('locked PDFs that are opened while Compare asks for a password keep their lock', async ({
  page,
}) => {
  const { result } = await start(page)
  const file = await locked(await PDFDocument.load(GUIDE.bytes))
  await compareWith(page, 'other.pdf', file)
  await expect(passwordOf(page)).toContainText('other.pdf')
  for (const name of ['first.pdf', 'second.pdf']) {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.keyboard.press('ControlOrMeta+o'),
    ])
    await chooser.setFiles({ name, mimeType: 'application/pdf', buffer: file })
    await expect(passwordOf(page)).toContainText(name)
    await answer(page, 'open')
    await expect(passwordOf(page)).toHaveCount(0)
    await isReady(page)
  }
  await highlight(page, page, 'How we run')
  await page.keyboard.press('ControlOrMeta+s')
  await expectSameLock((await result()).bytes, 5)
})

test('pictures are made of a PDF whose last save was cut off', async ({ page }) => {
  const cutSave = '\n9999 0 obj\n<</Length 4000 /Type /XObject>>\nstream\nabcdefgh'
  const { result } = await start(page, Buffer.concat([GUIDE.bytes, Buffer.from(cutSave)]))
  await exportPictures(page)
  expect(Object.keys(unzipSync((await result()).bytes))).toHaveLength(5)
})
