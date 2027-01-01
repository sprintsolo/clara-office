import { fileURLToPath } from 'node:url'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { PDFDocument } from 'pdf-lib'
import type { EditorSettings } from '../../embed/embed'
import { AUTHORITY, certificateFile, issue, PERSON } from '../certificates'
import {
  accept,
  asksBeforeLeaving,
  embed,
  innerFrame,
  leaveEditor,
  outcome,
  press,
  received,
  refuseWith,
  tryEveryKeyAndButton,
  untilAskedToStoreWithoutAnswering,
  visit,
} from './application'
import {
  checkCertificate,
  chooseCertificate,
  commentsIn,
  correct,
  draw,
  goTo,
  GUIDE,
  highlight,
  isReady,
  kindsOfChangedObjects,
  signAs,
  signing,
  startSigning,
  tab,
  textOf,
  tool,
  valuesIn,
} from './pdf'

async function open(page: Page, baseURL: string | undefined, settings?: Partial<EditorSettings>) {
  const frame = await embed(page, baseURL!, 'pdf', GUIDE, settings)
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  return frame
}
const set = (page: Page, settings: Partial<EditorSettings>) =>
  page.evaluate((settings) => window.editor.set(settings), settings)
const unsaved = (page: Page) => page.evaluate(() => window.unsaved)
async function save(page: Page, times = 1) {
  await press(page, 's')
  await expect.poll(async () => (await received(page)).length).toBe(times)
  return (await received(page)).at(-1)!
}

const inWorker = async (page: Page) =>
  Buffer.from(
    await innerFrame(page).evaluate(async () => {
      const { pdfApi } = window as unknown as {
        pdfApi: Record<'consumePending' | 'readFile', (path?: string) => Promise<unknown>>
      }
      const path = (await pdfApi.consumePending()) as string
      return [...new Uint8Array((await pdfApi.readFile(path)) as ArrayBuffer)]
    }),
  )
async function expectUntouched(page: Page) {
  expect(await asksBeforeLeaving(page)).toBe(false)
  expect((await inWorker(page)).equals(GUIDE.bytes)).toBe(true)
  expect(await unsaved(page)).toEqual([])
}

for (const name of ['Home', 'Annotate', 'Edit', 'Pages', 'View'])
  test(`nothing under ${name} changes a PDF that is open for viewing`, async ({
    page,
    baseURL,
  }) => {
    test.slow()
    await visit(page)
    const frame = await open(page, baseURL, { mode: 'viewing' })
    await tab(frame, name)
    await tryEveryKeyAndButton(page, frame)
    await expectUntouched(page)
  })

const CHANGES = [
  'save',
  'insertBlankPage',
  'insertPdf',
  'replacePages',
  'cropPages',
  'setPageSize',
  'mergePages',
  'splitPages',
  'restoreFile',
  'signWithCertificate',
]
test('the worker refuses changes of a PDF that is open for viewing until it may be edited', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL, { mode: 'viewing' })
  await frame.locator('.pdf-thumb-box').first().click({ button: 'right' })
  await expect(frame.locator('.thumb-menu')).toBeHidden()
  const answers = await innerFrame(page).evaluate(async (changes) => {
    const { pdfApi } = window as unknown as {
      pdfApi: Record<string, (given?: unknown) => Promise<unknown>>
    }
    const path = await pdfApi.consumePending!()
    const pages = { pageIndex: 0, atIndex: 0, pages: [0], size: [300, 300] }
    const request = { path, ...pages, formValues: [] }
    return Promise.all(changes.map((name) => pdfApi[name]!(request)))
  }, CHANGES)
  const reason = expect.stringContaining('viewing only')
  for (const answer of answers) expect(answer).toEqual({ ok: false, error: reason, reason })
  await expectUntouched(page)

  await set(page, { mode: 'editing' })
  await highlight(page, frame, 'How we run')
  await expect.poll(() => unsaved(page)).toEqual([true])
  const { bytes } = await save(page)
  await expect.poll(() => unsaved(page)).toEqual([true, false])
  expect(await commentsIn(bytes)).toHaveLength((await commentsIn(GUIDE.bytes)).length + 1)
  const changed = await kindsOfChangedObjects(GUIDE.bytes, bytes)
  expect(changed.filter((kind) => kind === 'Page')).toHaveLength(1)
})

test('what was edited before viewing stays, and can be saved but not undone', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await correct(page, frame, 'How we run', 'How we ran the bakery')
  await set(page, { mode: 'viewing' })
  await expect(frame.locator('.pdf-textedit-input')).toHaveCount(0)
  await expect(frame.getByRole('button', { name: /^Undo/ })).toBeDisabled()
  await press(page, 'z')
  const { bytes } = await save(page)
  expect(await textOf(bytes, 1)).toContain('How we ran the bakery')
  await expect.poll(() => unsaved(page)).toEqual([true, false])
})

test('a comment that is still being written is kept when viewing begins', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await draw(page, frame, 'Note', [0.35, 0.8])
  await frame.locator('.pdf-note-draft-box textarea').fill('Ask the mill')
  await set(page, { mode: 'viewing' })
  await expect(frame.locator('.pdf-note-comment-body', { hasText: 'Ask the mill' })).toBeVisible()
  const { bytes } = await save(page)
  expect(await commentsIn(bytes)).toContainEqual(
    expect.objectContaining({ contents: 'Ask the mill' }),
  )
})

test('a file that is chosen after viewing began changes nothing', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await tab(frame, 'Pages')
  const [pages] = await Promise.all([page.waitForEvent('filechooser'), tool(frame, 'Import pages')])
  await set(page, { mode: 'viewing' })
  await pages.setFiles(SCANNED)
  await set(page, { mode: 'editing' })

  await tab(frame, 'View')
  await tool(frame, 'Attachments')
  const [attachment] = await Promise.all([
    page.waitForEvent('filechooser'),
    frame.locator('.pdf-attachments-add').click(),
  ])
  await set(page, { mode: 'viewing' })
  await attachment.setFiles(SCANNED)
  await set(page, { mode: 'editing' })

  await highlight(page, frame, 'How we run')
  await expect.poll(() => unsaved(page)).toEqual([true])
  const { bytes } = await save(page)
  expect(await pagesIn(bytes)).toEqual([FIRST, ...OTHERS])
  await expect(frame.locator('.pdf-attachment')).toHaveCount(0)
})

test('a dialog that is open when viewing begins does not hold back what reads or saves', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect(undo(frame)).toBeEnabled()
  await tool(frame, 'Page size')
  await expect(frame.getByRole('dialog')).toBeVisible()
  await set(page, { mode: 'viewing' })
  await expect(frame.getByRole('dialog')).toBeHidden()
  await press(page, 'f')
  await expect(frame.locator('.pdf-search-input')).toBeVisible()
  const { bytes } = await save(page)
  expect(await pagesIn(bytes)).toEqual(PAGE_EDITS.Importing.pages)
})

test('a form field whose card is open when viewing begins is saved', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await tab(frame, 'Form Design')
  await tool(frame, 'Text field')
  const { x, y, width, height } = (await frame.locator('.pdf-scroll').boundingBox())!
  await page.mouse.move(x + 0.55 * width, y + 0.6 * height)
  await page.mouse.down()
  await page.mouse.move(x + 0.7 * width, y + 0.65 * height, { steps: 5 })
  await page.mouse.up()
  await expect(frame.locator('.pdf-formdesign-props')).toBeVisible()
  await set(page, { mode: 'viewing' })
  await expect(frame.locator('.pdf-formdesign-props')).toHaveCount(0)
  const { bytes } = await save(page)
  const fieldsOf = async (file: Uint8Array) => (await PDFDocument.load(file)).getForm().getFields()
  expect(await fieldsOf(bytes)).toHaveLength((await fieldsOf(GUIDE.bytes)).length + 1)
  await expect.poll(() => unsaved(page)).toEqual([true, false])
})

test('an empty comment does not stay open for viewing', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await draw(page, frame, 'Note', [0.35, 0.8])
  await expect(frame.locator('.pdf-note-draft-box')).toBeVisible()
  await set(page, { mode: 'viewing' })
  await expect(frame.locator('.pdf-note-draft-box')).toHaveCount(0)
})

test('viewing begins while a person is in an empty reply', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await tab(frame, 'View')
  await goTo(frame, 2)
  const card = frame.locator('.pdf-note-card', { hasText: 'winter' })
  await card.click()
  await card.locator('.pdf-note-reply-box textarea').click()
  await set(page, { mode: 'viewing' })
  await expect(card.locator('.pdf-note-reply-box')).toHaveCount(0)
  expect(await unsaved(page)).toEqual([])
})

test('an export under the name of the document is not the document', async ({ page, baseURL }) => {
  const document = await PDFDocument.load(GUIDE.bytes)
  await document.attach(Buffer.from('the prices'), GUIDE.name)
  await visit(page)
  const withPrices = { ...GUIDE, bytes: Buffer.from(await document.save()) }
  const frame = await embed(page, baseURL!, 'pdf', withPrices, { mode: 'viewing' })
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  await tab(frame, 'View')
  await tool(frame, 'Attachments')
  await frame.locator('.pdf-attachment button').first().click()
  const dialog = frame.locator('.co-dialog')
  await expect(dialog.locator('input')).toHaveValue('guide')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await received(page)).length).toBe(1)
  const [exported] = await received(page)
  expect(exported).toMatchObject({ kind: 'export', name: 'guide.pdf' })
  expect(Buffer.from(exported!.bytes).toString()).toBe('the prices')
  expect((await inWorker(page)).equals(withPrices.bytes)).toBe(true)
  expect(await unsaved(page)).toEqual([])
})

const pagesIn = async (bytes: Uint8Array) => {
  const pages = (await PDFDocument.load(bytes)).getPages()
  return Promise.all(
    pages.map(async (page, index) => {
      const { width, height } = page.getCropBox()
      const words = await textOf(bytes, index + 1)
      return { size: `${Math.round(width)} x ${Math.round(height)}`, words }
    }),
  )
}
const [FIRST, ...OTHERS] = await pagesIn(GUIDE.bytes)
const EMPTY = { size: FIRST!.size, words: '' }
const SCANNED = fileURLToPath(new URL('../samples/scanned.pdf', import.meta.url))
const chooseScanned = async (page: Page, press: () => Promise<void>) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press()])
  await chooser.setFiles(SCANNED)
}
const PAGE_EDITS = {
  Importing: {
    edit: (page: Page, frame: FrameLocator) =>
      chooseScanned(page, () => tool(frame, 'Import pages')),
    pages: [FIRST, EMPTY, ...OTHERS],
  },
  Replacing: {
    async edit(page: Page, frame: FrameLocator) {
      await tool(frame, 'Replace pages')
      const dialog = frame.getByRole('dialog')
      await dialog.locator('input').fill('1')
      await chooseScanned(page, () => dialog.getByRole('button', { name: 'OK' }).click())
    },
    pages: [EMPTY, ...OTHERS],
  },
  Cropping: {
    async edit(page: Page, frame: FrameLocator) {
      await tool(frame, 'Crop pages')
      const dialog = frame.getByRole('dialog')
      const { x, y } = (await dialog.locator('.pdf-crop-handle').first().boundingBox())!
      await page.mouse.move(x + 3, y + 3)
      await page.mouse.down()
      await page.mouse.move(x + 63, y + 63, { steps: 5 })
      await page.mouse.up()
      await dialog.getByRole('button', { name: 'Apply' }).click()
    },
    pages: [{ size: '498 x 745', words: expect.stringContaining('we run the bakery') }, ...OTHERS],
  },
  Resizing: {
    async edit(_page: Page, frame: FrameLocator) {
      await tool(frame, 'Page size')
      await frame.getByRole('dialog').getByRole('button', { name: /A5/ }).click()
    },
    pages: [FIRST, ...OTHERS].map((page) => ({ ...page, size: '420 x 595' })),
  },
}
async function editPages(page: Page, frame: FrameLocator, name: keyof typeof PAGE_EDITS) {
  await tab(frame, 'Pages')
  await PAGE_EDITS[name].edit(page, frame)
}
const undo = (frame: FrameLocator) => frame.getByRole('button', { name: /^Undo/ })

for (const name of Object.keys(PAGE_EDITS) as (keyof typeof PAGE_EDITS)[])
  test(`${name} pages counts as unsaved until the person saves`, async ({ page, baseURL }) => {
    await visit(page)
    const frame = await open(page, baseURL)
    await editPages(page, frame, name)
    await expect.poll(() => unsaved(page)).toEqual([true])
    await expect(frame.getByText('Unsaved', { exact: true })).toBeVisible()
    expect(await asksBeforeLeaving(page)).toBe(true)
    expect(await received(page)).toEqual([])

    const saved = await save(page)
    await expect.poll(() => unsaved(page)).toEqual([true, false])
    await expect(frame.getByText('Saved', { exact: true })).toBeVisible()
    expect(saved).toMatchObject({ kind: 'document', name: 'guide.pdf' })
    expect(await pagesIn(saved.bytes)).toEqual(PAGE_EDITS[name].pages)
    expect(await valuesIn(saved.bytes)).toEqual(await valuesIn(GUIDE.bytes))
  })

test('pages that are taken back leave nothing to save, until they were saved', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect.poll(() => unsaved(page)).toEqual([true])
  await undo(frame).click()
  await expect.poll(() => unsaved(page)).toEqual([true, false])
  expect(await asksBeforeLeaving(page)).toBe(false)
  await expect(frame.getByRole('button', { name: /^Redo/ })).toBeEnabled()

  await editPages(page, frame, 'Importing')
  await expect.poll(() => unsaved(page)).toEqual([true, false, true])
  await expect(undo(frame)).toBeEnabled()
  await save(page)
  await expect.poll(() => unsaved(page)).toEqual([true, false, true, false])
  await undo(frame).click()
  await expect.poll(() => unsaved(page)).toEqual([true, false, true, false, true])
  const { bytes } = await save(page, 2)
  expect(await pagesIn(bytes)).toEqual([FIRST, ...OTHERS])
  await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(false)
})

test('pages that the application refuses stay unsaved, and go with the next save', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect(undo(frame)).toBeEnabled()
  await highlight(page, frame, 'How we run')
  await refuseWith(page, 'The shelf is full')
  await press(page, 's')
  await expect(frame.getByRole('status').getByText(/The shelf is full/)).toBeVisible()
  await expect(frame.locator('.ribbon-tabs').getByText('Save failed')).toBeVisible()
  expect(await asksBeforeLeaving(page)).toBe(true)
  expect(await unsaved(page)).toEqual([true])

  await accept(page)
  await frame.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(async () => (await received(page)).length).toBe(1)
  await expect(frame.getByText(/The shelf is full/)).toHaveCount(0)
  const { bytes } = (await received(page))[0]!
  expect(await pagesIn(bytes)).toEqual(PAGE_EDITS.Importing.pages)
  expect(await commentsIn(bytes)).toHaveLength((await commentsIn(GUIDE.bytes)).length + 1)
  await expect.poll(() => unsaved(page)).toEqual([true, false])
})

test('pages that are added while the application stores the file stay unsaved', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect.poll(() => unsaved(page)).toEqual([true])
  const asked = untilAskedToStoreWithoutAnswering(page)
  await press(page, 's')
  await asked
  await editPages(page, frame, 'Resizing')
  await expect(frame.getByRole('dialog')).toHaveCount(0)
  await expect.poll(async () => (await pagesIn(await inWorker(page)))[0]!.size).toBe('420 x 595')
  await page.evaluate(() => window.finishStoring())
  await expect.poll(async () => (await received(page)).length).toBe(1)
  await accept(page)
  const { bytes } = await save(page, 2)
  expect((await pagesIn(bytes)).map(({ size }) => size)).toEqual(Array(6).fill('420 x 595'))
  await expect.poll(() => unsaved(page)).toEqual([true, false])
})

test('a PDF that is closed without a save reaches nobody', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect(undo(frame)).toBeEnabled()
  await highlight(page, frame, 'How we run')
  await tab(frame, 'Home')
  await expect.poll(() => unsaved(page)).toEqual([true])
  await leaveEditor(page)
  await page.evaluate(() => window.editor.remove())
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(await received(page)).toEqual([])
})

test('printing and exporting an edited PDF does not save it', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await highlight(page, frame, 'How we run')
  await editPages(page, frame, 'Resizing')
  await expect.poll(async () => (await pagesIn(await inWorker(page)))[0]!.size).toBe('420 x 595')
  const inner = innerFrame(page)
  await inner.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printing', '')
  })
  await press(page, 'p')
  await frame.getByRole('dialog').locator('.btn-primary').click()
  await expect(frame.locator('body[data-printing]')).toHaveCount(1, { timeout: 30_000 })
  await inner.evaluate(() => dispatchEvent(new Event('afterprint')))
  await expect(frame.getByRole('dialog')).toHaveCount(0)
  await tab(frame, 'Pages')
  await tool(frame, 'Extract page')
  await frame.getByRole('dialog').getByRole('button', { name: 'OK' }).click()
  await expect.poll(async () => (await received(page)).map(({ kind }) => kind)).toEqual(['export'])
  expect(await unsaved(page)).toEqual([true])
  const { bytes } = await save(page, 2)
  expect(await commentsIn(bytes)).toHaveLength((await commentsIn(GUIDE.bytes)).length + 1)
})

test('Save As takes the edited pages along', async ({ page, baseURL }) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect.poll(() => unsaved(page)).toEqual([true])
  await press(page, 'Shift+s')
  const dialog = frame.locator('.co-dialog')
  await dialog.locator('input').fill('copy')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => unsaved(page)).toEqual([true, false])
  const [copy, ...others] = await received(page)
  expect(others).toEqual([])
  expect(copy).toMatchObject({ kind: 'document', name: 'copy.pdf' })
  expect(await pagesIn(copy!.bytes)).toEqual(PAGE_EDITS.Importing.pages)
})

test('pages that are changed while a copy is stored wait for it, and stay unsaved', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect(undo(frame)).toBeEnabled()
  const asked = untilAskedToStoreWithoutAnswering(page)
  await press(page, 'Shift+s')
  const dialog = frame.locator('.co-dialog')
  await dialog.locator('input').fill('copy')
  await dialog.getByRole('button', { name: 'Save', exact: true }).click()
  await asked
  await PAGE_EDITS.Resizing.edit(page, frame)
  await accept(page)
  await page.evaluate(() => window.finishStoring())
  await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(true)
  await expect
    .poll(async () => (await pagesIn(await inWorker(page)))[0]!.size)
    .toBe(PAGE_EDITS.Resizing.pages[0]!.size)
  expect(await received(page)).toHaveLength(1)

  const { name, bytes } = await save(page, 2)
  expect(name).toBe('copy.pdf')
  expect((await pagesIn(bytes)).map(({ size }) => size)).toEqual(Array(6).fill('420 x 595'))
})

test('pages that are being imported when the application renames the document are kept', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await tab(frame, 'Pages')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    tool(frame, 'Import pages'),
  ])
  const renamed = page.evaluate(() => window.editor.rename('bakery'))
  await chooser.setFiles(SCANNED)
  expect(await renamed).toBe('bakery.pdf')
  await expect.poll(() => unsaved(page)).toEqual([true])
  const { name, bytes } = await save(page)
  expect(name).toBe('bakery.pdf')
  expect(await pagesIn(bytes)).toEqual(PAGE_EDITS.Importing.pages)
})

test('the key of Save saves under a dialog, and asks once while a save waits', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect(undo(frame)).toBeEnabled()
  await tool(frame, 'Page size')
  await expect(frame.getByRole('dialog')).toBeVisible()
  const asked = untilAskedToStoreWithoutAnswering(page)
  await press(page, 's')
  await asked
  await press(page, 's')
  await accept(page)
  await page.evaluate(() => window.finishStoring())
  await expect.poll(() => unsaved(page)).toEqual([true, false])
  expect(await received(page)).toHaveLength(1)
  await frame.getByRole('dialog').getByRole('button', { name: /A5/ }).click()
  await expect.poll(() => unsaved(page)).toEqual([true, false, true])
  await save(page, 2)
})

test('a second press of Save is not a second try when the application refuses', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect(undo(frame)).toBeEnabled()
  await page.evaluate(() => {
    window.answer = () =>
      new Promise((_stored, refuse) => (window.finishStoring = () => refuse(new Error('Full'))))
  })
  await press(page, 's')
  await expect(frame.getByText('Saving')).toBeVisible()
  await press(page, 's')
  await page.evaluate(() => window.finishStoring())
  await expect(frame.getByText('Save failed: Full')).toBeVisible()
  expect(await unsaved(page)).toEqual([true])
  await accept(page)
  await save(page)
  await expect.poll(() => unsaved(page)).toEqual([true, false])
})

test('a signed copy takes the edited pages along, and pages changed after it are unsaved', async ({
  page,
  baseURL,
}) => {
  const signer = issue('Alice Example', issue('Test Root', null, AUTHORITY), PERSON)
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect.poll(() => unsaved(page)).toEqual([true])
  await expect(undo(frame)).toBeEnabled()
  await startSigning(frame)
  await chooseCertificate(page, frame, 'alice.p12', certificateFile(signer))
  await checkCertificate(frame)
  await expect(signing(frame).getByText('Alice Example').first()).toBeVisible()
  await signAs(frame, 'signed')
  await expect(signing(frame)).toHaveCount(0)
  await expect.poll(() => unsaved(page)).toEqual([true, false])
  const [signed, ...others] = await received(page)
  expect(others).toEqual([])
  expect(signed).toMatchObject({ kind: 'document', name: 'signed.pdf' })
  expect(await pagesIn(signed!.bytes)).toEqual(PAGE_EDITS.Importing.pages)

  await editPages(page, frame, 'Resizing')
  await expect.poll(() => unsaved(page)).toEqual([true, false, true])
  const { name } = await save(page, 2)
  expect(name).toBe('signed.pdf')
})

test('the application may switch to viewing while it stores the pages', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const frame = await open(page, baseURL)
  await editPages(page, frame, 'Importing')
  await expect(undo(frame)).toBeEnabled()
  await highlight(page, frame, 'How we run')
  await page.evaluate(() => {
    window.answer = () => window.editor.set({ mode: 'viewing' })
  })
  await save(page)
  await expect.poll(() => unsaved(page)).toEqual([true, false])
  await expect(undo(frame)).toBeDisabled()
})

test.describe('AutoSave', () => {
  test('without it, nothing is saved until the person asks', async ({ page, baseURL }) => {
    await visit(page)
    const frame = await open(page, baseURL, { autoSave: true, showAutoSave: false })
    await highlight(page, frame, 'How we run')
    await expect.poll(() => unsaved(page)).toEqual([true])
    await save(page)
    await expect.poll(() => unsaved(page)).toEqual([true, false])
    await editPages(page, frame, 'Importing')
    await expect.poll(() => unsaved(page)).toEqual([true, false, true])
    await leaveEditor(page)
    await tab(frame, 'Home')
    const { bytes } = await save(page, 2)
    expect(await pagesIn(bytes)).toHaveLength(6)
  })

  test('it waits while a line is being typed, and not after the person leaves', async ({
    page,
    baseURL,
  }) => {
    await page.clock.install()
    await visit(page)
    const frame = await open(page, baseURL, { autoSave: true })
    await highlight(page, frame, 'How we run')
    await correct(page, frame, 'How we run', 'How we ran the bakery')
    await page.clock.runFor(31_000)
    await expect(frame.locator('.pdf-textedit-input')).toHaveValue('How we ran the bakery')
    expect(await received(page)).toEqual([])
    await leaveEditor(page)
    await expect.poll(async () => (await received(page)).length).toBe(1)
    expect(await textOf((await received(page))[0]!.bytes, 1)).toContain('How we ran the bakery')
  })

  test('it leaves a comment alone that is not finished', async ({ page, baseURL }) => {
    await visit(page)
    const frame = await open(page, baseURL, { autoSave: true })
    await highlight(page, frame, 'How we run')
    await draw(page, frame, 'Note', [0.35, 0.8])
    const comment = frame.locator('.pdf-note-draft-box textarea')
    await comment.fill('Ask the mill')
    await leaveEditor(page)
    await comment.press('End')
    await expect(comment).toHaveValue('Ask the mill')
    await frame.locator('.pdf-note-draft-box .primary').click()
    await expect(comment).toHaveCount(0)
    await leaveEditor(page)
    await expect.poll(async () => (await received(page)).length).toBe(1)
    expect(await commentsIn((await received(page))[0]!.bytes)).toContainEqual(
      expect.objectContaining({ contents: 'Ask the mill' }),
    )
  })

  test('the application switches it on and takes it away', async ({ page, baseURL }) => {
    await visit(page)
    const frame = await open(page, baseURL)
    await highlight(page, frame, 'How we run')
    await expect.poll(() => unsaved(page)).toEqual([true])
    await leaveEditor(page)
    await set(page, { autoSave: true })
    expect(await received(page)).toEqual([])
    await leaveEditor(page)
    await expect.poll(async () => (await received(page)).length).toBe(1)
    await expect.poll(() => unsaved(page)).toEqual([true, false])

    await editPages(page, frame, 'Importing')
    await expect.poll(() => unsaved(page)).toEqual([true, false, true])
    await leaveEditor(page)
    await expect.poll(async () => (await received(page)).length).toBe(2)
    expect(await pagesIn((await received(page))[1]!.bytes)).toHaveLength(6)
    await expect.poll(() => unsaved(page)).toEqual([true, false, true, false])

    await set(page, { showAutoSave: false })
    await editPages(page, frame, 'Resizing')
    await expect.poll(async () => (await unsaved(page)).at(-1)).toBe(true)
    await leaveEditor(page)
    await tab(frame, 'Home')
    const { bytes } = await save(page, 3)
    expect((await pagesIn(bytes))[0]!.size).toBe('420 x 595')
  })
})
