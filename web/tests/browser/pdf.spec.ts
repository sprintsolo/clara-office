import { writeFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { PDFDict, PDFDocument, PDFName, PDFString } from 'pdf-lib'
import { collectDownloads, drop, open, openNew, sample } from './editor'
import { commentsIn, draw, goTo, GUIDE, highlight, isReady, tab, tool } from './pdf'

async function openGuide(page: Page, bytes = GUIDE.bytes) {
  const problems = await open(page, 'pdf', GUIDE.name, bytes, '', 'en')
  await isReady(page)
  return problems
}
const isOnPage = (page: Page, number: number, of = 5) =>
  expect(page.getByText(`Page ${number} of ${of}`)).toBeVisible()
const put = (name: string, content: Buffer | string) => {
  const path = test.info().outputPath(name)
  writeFileSync(path, content)
  return path
}
const dialog = (page: Page) => page.locator('.co-dialog')
async function choose(page: Page, topic: string, entry: RegExp) {
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.getByRole('menuitem', { name: topic, exact: true }).click()
  await page.getByRole('menuitem', { name: entry }).click()
}

test('a person finds words, zooms, and moves by thumbnails, bookmarks and links', async ({
  page,
}) => {
  const problems = await openGuide(page)
  await page.keyboard.press('ControlOrMeta+f')
  await page.locator('.pdf-search-input').fill('oven')
  await expect(page.locator('.pdf-search-count')).toHaveText(/1.*2/)
  await expect(page.locator('.pdf-search-hit-cur')).toBeVisible()
  await isOnPage(page, 3)
  await page.keyboard.press('Escape')

  await goTo(page, 5)
  await isOnPage(page, 5)
  await tab(page, 'View')
  await tool(page, 'Outline')
  await page.locator('.pdf-outline-item', { hasText: 'Order form' }).click()
  await isOnPage(page, 4)
  await page.locator('.pdf-outline-item', { hasText: 'Welcome' }).click()
  await isOnPage(page, 1)
  await page.locator('.pdf-link').nth(1).click()
  await isOnPage(page, 3)

  const width = async () => (await page.locator('.pdf-page').first().boundingBox())!.width
  const before = await width()
  await page.keyboard.press('ControlOrMeta+=')
  await expect.poll(width).toBeGreaterThan(before)
  await tool(page, 'Two pages')
  await expect(page.locator('.pdf-row').first().locator('.pdf-page')).toHaveCount(2)
  expect(problems).toEqual([])
})

test('only web and mail links open, in a tab that knows nothing of the editor', async ({
  page,
  context,
}) => {
  const pdf = await PDFDocument.load(GUIDE.bytes, { updateMetadata: false })
  const suppliers = pdf.getPage(4).node.Annots()!
  const action = pdf.context.lookup(suppliers.get(1), PDFDict).lookup(PDFName.of('A'), PDFDict)
  action.set(PDFName.of('URI'), PDFString.of('ftp://example.com/share'))
  await context.route('https://example.com/**', (route) => route.fulfill({ body: 'the mill' }))
  await openGuide(page, Buffer.from(await pdf.save()))
  await goTo(page, 5)
  const links = page.locator('.pdf-page').nth(4).locator('.pdf-link')
  await expect(links).toHaveCount(2)
  await links.nth(1).click()
  const [mill] = await Promise.all([page.waitForEvent('popup'), links.first().click()])
  await expect(mill.getByText('the mill')).toBeVisible()
  expect(mill.url()).toBe('https://example.com/mill')
  expect(await mill.evaluate(() => [opener, document.referrer])).toEqual([null, ''])
  expect(context.pages()).toHaveLength(2)
})

test('an edited PDF is downloaded under its name, and under the one of Save As afterwards', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  const problems = await openGuide(page)
  await highlight(page, page, 'How we run')
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['guide.pdf'])
  await expect(page.getByText('Saved', { exact: true })).toBeVisible()

  await choose(page, 'File', /^Save As/)
  await dialog(page).locator('input').fill('copy')
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['guide.pdf', 'copy.pdf'])
  await draw(page, page, 'Rectangle', [0.6, 0.6], [0.8, 0.7])
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => downloads.map(({ name }) => name).at(2)).toBe('copy.pdf')
  const types = (await commentsIn(await downloads[2]!.bytes)).map(({ type }) => type)
  expect(types).toEqual(['Highlight', 'Square', 'Highlight', 'Text'])
  expect(problems).toEqual([])
})

test('a new PDF is one empty page that can be drawn on', async ({ page }) => {
  const downloads = collectDownloads(page)
  const problems = await openNew(page, 'pdf')
  await isReady(page)
  await expect(page.locator('.pdf-page')).toHaveCount(1)
  await expect(page.locator('.ribbon-tab').first()).toHaveText('홈')
  const { x, y } = (await page.locator('.pdf-scroll').boundingBox())!
  await page.locator('.ribbon-tab', { hasText: '주석' }).click()
  await page.locator('button.rb-big', { hasText: '사각형' }).click()
  await page.mouse.move(x + 300, y + 300)
  await page.mouse.down()
  await page.mouse.move(x + 500, y + 400, { steps: 5 })
  await page.mouse.up()
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => downloads.length).toBe(1)
  expect(downloads[0]!.name).toMatch(/^[^.]+\.pdf$/)
  expect((await commentsIn(await downloads[0]!.bytes)).map(({ type }) => type)).toEqual(['Square'])
  expect(problems).toEqual([])
})

test('a dropped PDF takes the place of the present one after the question about its edits', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  const problems = await openGuide(page)
  await highlight(page, page, 'How we run')
  const next = put('scanned.pdf', sample('scanned.pdf'))
  await drop(page, next)
  await dialog(page).getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(dialog(page)).toHaveCount(0)
  await isOnPage(page, 1)

  await drop(page, next)
  await dialog(page)
    .getByRole('button', { name: /Don.t Save/ })
    .click()
  await isOnPage(page, 1, 1)
  await isReady(page)
  await draw(page, page, 'Rectangle', [0.4, 0.4], [0.6, 0.6])
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['scanned.pdf'])
  const types = (await commentsIn(await downloads[0]!.bytes)).map(({ type }) => type)
  expect(types).toEqual(['Square'])
  expect(problems).toEqual([])
})

test('a PDF that is saved before another one takes its place is downloaded', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openGuide(page)
  await highlight(page, page, 'How we run')
  await drop(page, put('scanned.pdf', sample('scanned.pdf')))
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await isOnPage(page, 1, 1)
  expect(downloads.map(({ name }) => name)).toEqual(['guide.pdf'])
  const types = (await commentsIn(await downloads[0]!.bytes)).map(({ type }) => type)
  expect(types).toEqual(['Highlight', 'Highlight', 'Text'])
})

test('imported pages are asked about, and downloaded, before another PDF takes their place', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await openGuide(page)
  await tab(page, 'Pages')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    tool(page, 'Import pages'),
  ])
  await chooser.setFiles(put('scanned.pdf', sample('scanned.pdf')))
  await expect(page.locator('.pdf-thumb')).toHaveCount(6)
  await drop(page, put('scanned.pdf', sample('scanned.pdf')))
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await isOnPage(page, 1, 1)
  expect(downloads.map(({ name }) => name)).toEqual(['guide.pdf'])
  expect((await PDFDocument.load(await downloads[0]!.bytes)).getPageCount()).toBe(6)
  await expect(page.getByText('Unsaved', { exact: true })).toHaveCount(0)
})

test('a reply that is being written stays when another PDF is dropped', async ({ page }) => {
  await openGuide(page)
  await goTo(page, 2)
  const card = page.locator('.pdf-note-card').filter({ hasText: 'winter' })
  await card.click()
  const reply = card.getByPlaceholder('Reply')
  await reply.fill('It does.')
  await drop(page, put('scanned.pdf', sample('scanned.pdf')))
  await dialog(page).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(dialog(page)).toContainText('scanned.pdf')
  await dialog(page).getByRole('button').last().click()
  await expect(dialog(page)).toHaveCount(0)
  await isOnPage(page, 2)
  await expect(reply).toHaveValue('It does.')
})

test('New opens an empty PDF in another tab', async ({ page, context }) => {
  await openGuide(page)
  const [another] = await Promise.all([context.waitForEvent('page'), choose(page, 'File', /^New/)])
  await isReady(another)
  await expect(another.locator('.pdf-page')).toHaveCount(1)
})

test('Open takes a PDF, and leaves the present one for a damaged one', async ({ page }) => {
  await openGuide(page)
  const pick = async (path: string) => {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      choose(page, 'File', /^Open/),
    ])
    await chooser.setFiles(path)
  }
  await pick(put('damaged.pdf', 'not a pdf'))
  await expect(dialog(page)).toContainText('damaged.pdf')
  await dialog(page).getByRole('button').last().click()
  await highlight(page, page, 'How we run')
  await page.keyboard.press('ControlOrMeta+z')
  await isOnPage(page, 1)

  await pick(put('scanned.pdf', sample('scanned.pdf')))
  await isOnPage(page, 1, 1)
})

test('Print lays out every page for the dialog of the browser', async ({ page }) => {
  await openGuide(page)
  await page.evaluate(() => {
    window.print = () => document.body.setAttribute('data-printing', '')
  })
  await choose(page, 'File', /^Print/)
  await page.getByRole('dialog').locator('.btn-primary').click()
  await expect(page.locator('body[data-printing]')).toHaveCount(1, { timeout: 30_000 })
  const paper = await PDFDocument.load(await page.pdf({ preferCSSPageSize: true }))
  expect(paper.getPageCount()).toBe(5)
  await page.evaluate(() => dispatchEvent(new Event('afterprint')))
})

test('a scanned page is shown as it is, and nothing starts by itself', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => requests.push(new URL(request.url()).pathname))
  const problems = await openGuide(page, sample('scanned.pdf'))
  await draw(page, page, 'Rectangle', [0.4, 0.4], [0.6, 0.6])
  await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()
  await expect(page.getByText(/recogni|OCR/i)).toHaveCount(0)
  expect(requests.filter((path) => /pdfium|harfbuzz|ocr|tesseract/i.test(path))).toEqual([])
  expect(problems).toEqual([])
})

test('pages exported as pictures are downloaded without a message', async ({ page }) => {
  const downloads = collectDownloads(page)
  await openGuide(page)
  await tool(page, 'PDF Converter')
  await page.locator('.rb-drop button', { hasText: 'Export as PNG' }).click()
  const names = [1, 2, 3, 4, 5].map((number) => `guide-p${number}.png`)
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(names)
  await highlight(page, page, 'How we run')
  await expect(page.locator('.pdf-toast')).toHaveCount(0)
})
