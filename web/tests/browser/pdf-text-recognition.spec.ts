import { fileURLToPath } from 'node:url'
import { expect, test, type FrameLocator, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  linesOn,
  photograph,
  scanOf,
  scanStoredOnItsSide,
  tablesIn,
  WIDTH,
  type DrawnWord,
} from '../scans'
import { embed, leaveEditor, outcome, received, visit } from './application'
import { collectDownloads, drop, open } from './editor'
import { draw, isReady, saver, tab, textOf, tool } from './pdf'

const ENGINE = /onnx|ort-wasm|recogni[sz]|may-recognize/
const LIMITS = ['9 MB', 'Korean, English and digits', 'Hanja, Japanese', 'can be wrong']

type Place = Page | FrameLocator
const openScan = (page: Page, file: Buffer<ArrayBuffer>) =>
  open(page, 'pdf', 'scan.pdf', file, '', 'en')
const dialog = (page: Place) => page.locator('dialog.co-dialog')
const press = (page: Place, name: string) =>
  dialog(page).getByRole('button', { name, exact: true }).click()
const toast = (page: Place) => page.locator('.pdf-toast')
const said = (page: Place, words: RegExp | string) =>
  expect(page.getByText(words).first()).toBeVisible({ timeout: 90_000 })
async function recognize(page: Place) {
  await tab(page, 'View')
  await tool(page, 'Recognize text')
}
const recognized = (page: Place, number: number) =>
  page
    .locator('.pdf-page')
    .nth(number - 1)
    .locator('.pdf-ocr-layer span')

async function placesOnScreen(page: Page): Promise<DrawnWord[]> {
  const sheet = (await page.locator('.pdf-page').first().boundingBox())!
  const scale = WIDTH / sheet.width
  const spans = await recognized(page, 1).evaluateAll((all) =>
    all.map((span) => {
      const { left, top, right, bottom } = span.getBoundingClientRect()
      return { text: span.textContent.trim(), left, top, right, bottom }
    }),
  )
  return spans.map(({ text, left, top, right, bottom }) => ({
    text,
    left: (left - sheet.x) * scale,
    top: (top - sheet.y) * scale,
    right: (right - sheet.x) * scale,
    bottom: (bottom - sheet.y) * scale,
  }))
}

/** PDF.js joins words that stand close to each other. */
async function placesInFile(bytes: Uint8Array): Promise<DrawnWord[]> {
  const loading = getDocument({ data: new Uint8Array(bytes), verbosity: 0 })
  const page = await (await loading.promise).getPage(1)
  const { height } = page.getViewport({ scale: 1 })
  const { items } = await page.getTextContent()
  await loading.destroy()
  return items.flatMap((item) => {
    if (!('str' in item)) return []
    const [start, baseline] = [item.transform[4] as number, item.transform[5] as number]
    const letter = item.width / item.str.length
    return [...item.str.matchAll(/\S+/g)].map(({ 0: text, index }) => ({
      text,
      left: start + index * letter,
      top: height - baseline - item.height * 0.8,
      right: start + (index + text.length) * letter,
      bottom: height - baseline + item.height * 0.2,
    }))
  })
}

const besideTheirPlace = (places: DrawnWord[], name: string) =>
  linesOn(name)
    .flat()
    .filter((word) => {
      const [x, y] = [(word.left + word.right) / 2, (word.top + word.bottom) / 2]
      return !places.some(
        ({ text, left, top, right, bottom }) =>
          text.length === word.text.length && left <= x && x <= right && top <= y && y <= bottom,
      )
    })
    .map(({ text }) => text)

const picturesIn = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes)).context
    .enumerateIndirectObjects()
    .flatMap(([, part]) =>
      part instanceof PDFRawStream && part.dict.get(PDFName.of('Subtype')) === PDFName.of('Image')
        ? [Buffer.from(part.contents).toString('base64')]
        : [],
    )
    .sort()

function wordFile(bytes: Uint8Array) {
  const parts = unzipSync(bytes)
  const markup = strFromU8(parts['word/document.xml']!)
  const table = markup.match(/<w:tbl>.*<\/w:tbl>/s)?.[0] ?? ''
  return {
    markup,
    tables: tablesIn(bytes),
    pointsInTable: [...table.matchAll(/<w:sz w:val="(\d+)"/g)].map(([, half]) => Number(half) / 2),
    pictures: Object.keys(parts).filter((name) => /\.(png|jpe?g)$/.test(name)).length,
    koreanRuns: (markup.match(/<w:r[ >].*?<\/w:r>/gs) ?? []).filter((run) => /[가-힣]/.test(run)),
  }
}
const ROW_OF_TABLE = ['1', '사무용 의자', '24', '1,234,000']
const rowsOf = (table: string[][] | undefined) => table?.map((cells) => cells.filter(Boolean))

async function convertToWord(page: Page) {
  await tab(page, 'Home')
  await tool(page, 'PDF Converter')
  await page.getByRole('menuitem', { name: 'PDF to Word' }).click()
  await expect(dialog(page)).toContainText('Save as')
  await press(page, 'Save')
}

test('the words of a scan are read when the person asks, and lie on their places in the file', async ({
  page,
}) => {
  const requests: string[] = []
  const sizes: Promise<number>[] = []
  page.context().on('request', (request) => requests.push(request.url()))
  page.context().on('requestfinished', (request) => {
    if (!ENGINE.test(request.url())) return
    sizes.push(request.sizes().then(({ responseBodySize }) => responseBodySize))
  })
  const save = saver(page)
  const scan = await scanOf('table-turned-right', 'columns')
  const problems = await openScan(page, scan)
  await isReady(page)
  await recognize(page)
  for (const fact of LIMITS) await expect(dialog(page)).toContainText(fact)
  expect(requests.filter((url) => /\.gz$|recognition\.worker/.test(url))).toEqual([])
  await press(page, 'Cancel')
  await recognize(page)
  await expect(dialog(page)).toBeVisible()
  expect(requests.filter((url) => /\.gz$|recognition\.worker/.test(url))).toEqual([])
  await press(page, 'Download and recognize')
  await said(page, 'Recognized 2 of 2 scanned pages')
  const downloaded = (await Promise.all(sizes)).reduce((sum, size) => sum + size, 0)
  expect(LIMITS[0]).toBe(`${Math.round(downloaded / 1e6)} MB`)
  const { origin } = new URL(page.url())
  expect(requests.filter((url) => !/^(blob|data):/.test(url) && !url.startsWith(origin))).toEqual(
    [],
  )
  expect(besideTheirPlace(await placesOnScreen(page), 'table-turned-right')).toEqual([])

  await page.keyboard.press('ControlOrMeta+f')
  await page.locator('.pdf-search-input').fill('사무용 의자')
  const found = page.locator('.pdf-search-count')
  await expect(found).toHaveText(/^1 ?\/ ?1$/)

  const saved = await save()
  expect(besideTheirPlace(await placesInFile(saved), 'table-turned-right')).toEqual([])
  expect(await picturesIn(saved)).toEqual(await picturesIn(scan))
  await expect(page.locator('.pdf-ocr-layer')).toHaveCount(0)
  await expect(found).toHaveText(/^1 ?\/ ?1$/)
  expect(problems).toEqual([])
})

async function scanInWideLetters(page: Page, words: readonly string[]) {
  const { picture, places } = await page.evaluate((words) => {
    const canvas = document.createElement('canvas')
    ;[canvas.width, canvas.height] = [1190, 400]
    const context = canvas.getContext('2d')!
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.fillStyle = 'black'
    context.font = '36px monospace'
    context.letterSpacing = '4px'
    const places = words.map((word, index) => {
      const left = 100 + 450 * index
      context.fillText(word, left, 200)
      return { left, right: left + context.measureText(word).width }
    })
    return { picture: canvas.toDataURL('image/png').split(',')[1]!, places }
  }, words)
  const scale = WIDTH / 1190
  return {
    scan: await scanOf(Buffer.from(picture, 'base64')),
    places: places.map(({ left, right }) => ({ left: left * scale, right: right * scale })),
  }
}

test('a word in wide letters is as wide in the file as on the scan', async ({ page }) => {
  const words = ['010-3333-4444', 'Telephone']
  const { scan, places } = await scanInWideLetters(page, words)
  const save = saver(page)
  await openScan(page, scan)
  await recognize(page)
  await press(page, 'Download and recognize')
  await said(page, 'Recognized 1 of 1 scanned pages')
  const saved = await placesInFile(await save())
  expect(saved.map(({ text }) => text)).toEqual(words)
  saved.forEach(({ left, right }, index) => {
    expect(Math.abs(left - places[index]!.left)).toBeLessThan(4)
    expect(Math.abs(right - places[index]!.right)).toBeLessThan(5)
  })
})

test('the person stops, keeps the pages that are done, and goes on with the others', async ({
  page,
}) => {
  await openScan(page, await scanOf(...Array<string>(6).fill('small-print')))
  await isReady(page)
  await recognize(page)
  await press(page, 'Download and recognize')
  await said(page, 'Recognizing scanned pages: 1 / 6')
  await toast(page).getByRole('button', { name: 'Cancel' }).click()
  await said(page, /Stopped recognizing scanned pages: [1-5] of 6/)
  await expect(recognized(page, 1).first()).toBeAttached()

  await recognize(page)
  await expect(dialog(page)).toHaveCount(0)
  await said(page, 'Recognized 6 of 6 scanned pages')
  await expect(recognized(page, 1).first()).toBeAttached()
})

test('a scan that is only viewed is recognized and searched, and there is nothing to save', async ({
  page,
  baseURL,
}) => {
  await visit(page)
  const scan = { name: 'scan.pdf', bytes: await scanOf('table') }
  const frame = await embed(page, baseURL!, 'pdf', scan, { mode: 'viewing', language: 'en' })
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  await recognize(frame)
  await press(frame, 'Download and recognize')
  await said(frame, 'Recognized 1 of 1 scanned pages')
  await frame.locator('.pdf-page').first().click()
  await page.keyboard.press('ControlOrMeta+s')
  await page.keyboard.press('ControlOrMeta+f')
  await frame.locator('.pdf-search-input').fill('사무용 의자')
  await expect(frame.locator('.pdf-search-count')).toHaveText(/^1 ?\/ ?1$/)
  await expect(dialog(frame)).toHaveCount(0)
  expect(await received(page)).toEqual([])
  expect(await page.evaluate(() => window.unsaved)).not.toContain(true)

  await page.evaluate(() => window.editor.set({ mode: 'editing' }))
  await expect.poll(() => page.evaluate(() => window.unsaved.at(-1))).toBe(true)
  await page.keyboard.press('ControlOrMeta+s')
  await expect.poll(async () => (await received(page)).length).toBe(1)
  expect(await textOf((await received(page))[0]!.bytes, 1)).toContain('의자')
})

test('a save during the recognition does not end it', async ({ page }) => {
  const save = saver(page)
  await openScan(page, await scanOf(...Array<string>(4).fill('small-print')))
  await isReady(page)
  await draw(page, page, 'Rectangle', [0.4, 0.4], [0.6, 0.6])
  await recognize(page)
  await press(page, 'Download and recognize')
  await said(page, 'Recognizing scanned pages: 1 / 4')
  await save()
  await said(page, /Recognized [1-3] of [1-3] scanned pages/)
  await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()
  for (const number of [2, 3, 4]) {
    await page
      .locator('.pdf-thumb')
      .nth(number - 1)
      .click()
    await expect(
      page
        .locator('.pdf-page')
        .nth(number - 1)
        .locator('.pdf-ocr-layer span, .textLayer span')
        .first(),
    ).toBeAttached()
  }
})

test('AutoSave while the question is open does not ask it again', async ({ page, baseURL }) => {
  await visit(page)
  const scan = { name: 'scan.pdf', bytes: await scanOf('table') }
  const frame = await embed(page, baseURL!, 'pdf', scan, { autoSave: true, language: 'en' })
  expect(await outcome(page)).toBe('opened')
  await isReady(frame)
  await draw(page, frame, 'Rectangle', [0.4, 0.4], [0.6, 0.6])
  await recognize(frame)
  await expect(dialog(frame)).toContainText('Recognize the text')
  await leaveEditor(page)
  await expect.poll(async () => (await received(page)).length).toBe(1)
  await expect.poll(() => page.evaluate(() => window.unsaved.at(-1))).toBe(false)
  await press(frame, 'Download and recognize')
  await said(frame, 'Recognized 1 of 1 scanned pages')
  await expect(dialog(frame)).toHaveCount(0)
})

test('the recognition goes on while the tab is behind another one', async ({ page }) => {
  await openScan(page, await scanOf('small-print', 'small-print'))
  await isReady(page)
  await recognize(page)
  await page.evaluate(() => {
    window.requestAnimationFrame = () => 0
  })
  await press(page, 'Download and recognize')
  await said(page, 'Recognized 2 of 2 scanned pages')
})

test('an engine that does not start is no page without text, and one that has started is not asked about again', async ({
  page,
}) => {
  await openScan(page, await scanOf('table'))
  await isReady(page)
  await page.route(/\.onnx.*\.gz$/, (route) => route.abort())
  await recognize(page)
  await press(page, 'Download and recognize')
  await expect(dialog(page)).toContainText('Text recognition could not be started')
  await expect(page.getByText(/No text was found|No scanned pages/)).toHaveCount(0)
  await press(page, 'OK')
  await page.unroute(/\.onnx.*\.gz$/)
  await recognize(page)
  await said(page, 'Recognized 1 of 1 scanned pages')

  await page.reload()
  await isReady(page)
  await recognize(page)
  await said(page, 'Recognized 1 of 1 scanned pages')
})

test('a tilted table becomes one table in Word, with a Korean font, and a photograph stays a picture', async ({
  page,
}) => {
  const downloads = collectDownloads(page)
  await openScan(page, await scanOf('table-turned-right', photograph()))
  await isReady(page)
  await convertToWord(page)
  for (const fact of LIMITS) await expect(dialog(page)).toContainText(fact)
  await press(page, 'Download and recognize')
  await expect.poll(() => downloads.length, { timeout: 90_000 }).toBe(1)
  await expect(dialog(page)).toContainText('Page(s) 2 ')
  await expect(dialog(page)).toContainText('proofread')
  const { tables, pointsInTable, koreanRuns, pictures } = wordFile(await downloads[0]!.bytes)
  expect(tables).toHaveLength(1)
  expect(Math.max(...pointsInTable) - Math.min(...pointsInTable)).toBeLessThanOrEqual(0.5)
  expect(rowsOf(tables[0])).toContainEqual(ROW_OF_TABLE)
  expect(koreanRuns.length).toBeGreaterThan(10)
  expect(koreanRuns.filter((run) => !run.includes('w:eastAsia="Malgun Gothic"'))).toEqual([])
  expect(pictures).toBe(1)
})

for (const [name, scan] of [
  ['a tilted scan', () => scanOf('table-turned-right')],
  ['a scan stored on its side', () => scanStoredOnItsSide('table')],
] as const) {
  test(`${name} is converted in the same way after its words were recognized`, async ({ page }) => {
    const downloads = collectDownloads(page)
    await openScan(page, await scan())
    await isReady(page)
    await recognize(page)
    await press(page, 'Download and recognize')
    await said(page, 'Recognized 1 of 1 scanned pages')
    await convertToWord(page)
    await expect.poll(() => downloads.length, { timeout: 90_000 }).toBe(1)
    const { tables, pictures } = wordFile(await downloads[0]!.bytes)
    expect(tables).toHaveLength(1)
    expect(rowsOf(tables[0])).toContainEqual(ROW_OF_TABLE)
    expect(pictures).toBe(0)
  })
}

test('a recognized scan to which text was added is converted with its words and the added text', async ({
  page,
}) => {
  const save = saver(page)
  await openScan(page, await scanOf('table-turned-right'))
  await isReady(page)
  await recognize(page)
  await press(page, 'Download and recognize')
  await said(page, 'Recognized 1 of 1 scanned pages')
  const document = await PDFDocument.load(await save())
  document.getPage(0).drawText('Approved 2026', { x: 60, y: 20, size: 14 })

  await openScan(page, Buffer.from(await document.save()))
  await isReady(page)
  const downloads = collectDownloads(page)
  await convertToWord(page)
  await expect.poll(() => downloads.length, { timeout: 90_000 }).toBe(1)
  const { tables, pictures, markup } = wordFile(await downloads[0]!.bytes)
  expect(tables).toHaveLength(1)
  expect(rowsOf(tables[0])).toContainEqual(ROW_OF_TABLE)
  expect(pictures).toBe(0)
  expect(markup.replace(/<[^>]+>/g, '')).toContain('Approved 2026')
  expect(markup).not.toContain('<w:color w:val="FFFFFF"')
})

test('whoever declines gets pictures, also of a scan whose words were saved', async ({ page }) => {
  const save = saver(page)
  await openScan(page, await scanOf('table'))
  await isReady(page)
  await recognize(page)
  await press(page, 'Download and recognize')
  await said(page, 'Recognized 1 of 1 scanned pages')
  const saved = await save()

  await page.evaluate(() => localStorage.clear())
  await openScan(page, Buffer.from(saved))
  await isReady(page)
  const downloads = collectDownloads(page)
  await convertToWord(page)
  await press(page, 'Keep as pictures')
  await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(1)
  const { pictures, koreanRuns } = wordFile(await downloads[0]!.bytes)
  expect({ pictures, koreanRuns }).toEqual({ pictures: 1, koreanRuns: [] })
})

test('another PDF is not recognized because the one before was', async ({ page }) => {
  await openScan(page, await scanOf(...Array<string>(4).fill('small-print')))
  await isReady(page)
  await recognize(page)
  await press(page, 'Download and recognize')
  await said(page, 'Recognizing scanned pages: 1 / 4')
  await drop(page, fileURLToPath(new URL('../samples/scanned.pdf', import.meta.url)))
  await expect(page.getByText('Page 1 of 1', { exact: true })).toBeVisible()
  await draw(page, page, 'Rectangle', [0.4, 0.4], [0.6, 0.6])
  await expect(page.getByText('Unsaved', { exact: true })).toBeVisible()
  await expect(toast(page)).toHaveCount(0)
  await expect(page.locator('.pdf-ocr-layer')).toHaveCount(0)
})

test('whoever stops at the only page is not told that it has no text', async ({ page }) => {
  await openScan(page, await scanOf('table'))
  await isReady(page)
  await recognize(page)
  await press(page, 'Download and recognize')
  await expect(dialog(page)).toHaveCount(0)
  await toast(page).getByRole('button', { name: 'Cancel' }).click()
  await said(page, 'Stopped recognizing scanned pages: 0 of 1')
})

test('whoever keeps the pages as pictures gets pictures, and nothing is downloaded', async ({
  page,
}) => {
  const requests: string[] = []
  page.context().on('request', (request) => requests.push(request.url()))
  const downloads = collectDownloads(page)
  await openScan(page, await scanOf('table'))
  await isReady(page)
  await convertToWord(page)
  await press(page, 'Keep as pictures')
  await expect.poll(() => downloads.length, { timeout: 30_000 }).toBe(1)
  const { tables, pictures, koreanRuns } = wordFile(await downloads[0]!.bytes)
  expect({ tables, pictures, koreanRuns }).toEqual({ tables: [], pictures: 1, koreanRuns: [] })
  expect(requests.filter((url) => /\.onnx|ort-wasm/.test(url))).toEqual([])
})
