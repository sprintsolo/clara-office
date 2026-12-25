import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { open, sample, sendMenuCommand } from './editor'

const paper = (width: number, height: number) => `<w:pgSz w:w="${width}" w:h="${height}"/>`
const PORTRAIT = paper(11906, 16838)
const LANDSCAPE = paper(16838, 11906)
const CUSTOM = paper(8000, 11000)

function reportWithSectionPerPaper(...papers: string[]) {
  const files = unzipSync(sample('report.docx'))
  const xml = strFromU8(files['word/document.xml']!)
  const section = /<w:sectPr>.*<\/w:sectPr>/s.exec(xml)![0]
  const last = papers.pop()!
  const text = xml
    .split(/(?=<w:p><w:pPr><w:pStyle w:val="Heading1"\/>)/)
    .map((part, index) => {
      const paperOfEndedSection = index > 0 && papers[index - 1]
      return paperOfEndedSection
        ? `<w:p><w:pPr>${section.replace(PORTRAIT, paperOfEndedSection)}</w:pPr></w:p>${part}`
        : part
    })
    .join('')
  const end = text.lastIndexOf(PORTRAIT)
  files['word/document.xml'] = strToU8(
    text.slice(0, end) + last + text.slice(end + PORTRAIT.length),
  )
  return Buffer.from(zipSync(files))
}

const printDialog = (page: Page) => page.locator('.print-dialog')

async function openPrintDialog(page: Page) {
  await page.keyboard.press('ControlOrMeta+p')
  const button = printDialog(page).getByRole('button', { name: '인쇄', exact: true })
  await expect(button).toBeEnabled({ timeout: 60_000 })
  return button
}

async function print(page: Page, button: Awaited<ReturnType<typeof openPrintDialog>>) {
  await button.click()
  await page.waitForFunction(() => 'printing' in window)
  const bytes = await page.pdf({ preferCSSPageSize: true })
  await expect(printDialog(page)).toHaveCount(0)
  await page.evaluate(() => Reflect.deleteProperty(window, 'printing'))
  return bytes
}

async function read(bytes: Buffer) {
  const sizes = (await PDFDocument.load(bytes)).getPages().map((each) => each.getSize())
  const { promise } = getDocument({ data: new Uint8Array(bytes) })
  const pdf = await promise
  const texts: string[] = []
  for (let number = 1; number <= pdf.numPages; number++) {
    const { items } = await (await pdf.getPage(number)).getTextContent()
    texts.push(items.map((item) => ('str' in item ? item.str : '')).join(''))
  }
  return { sizes, texts }
}

const editorPages = async (page: Page) =>
  Number(/\/\s*(\d+)/.exec((await page.locator('.status-page').textContent())!)![1])
const sheets = (page: Page) =>
  page
    .locator('.pagination-preview .pv-page')
    .evaluateAll((all) =>
      (all as HTMLElement[]).map(({ style }) => [style.width, style.height].map(parseFloat)),
    )

const holdPrinting = (page: Page) =>
  page.addInitScript(() => {
    window.print = () => Object.assign(window, { printing: true })
  })
test.beforeEach(({ page }) => holdPrinting(page))

const DOCUMENTS: Record<string, { bytes: Buffer<ArrayBuffer>; papers: string[] }> = {
  'a portrait document': { bytes: reportWithSectionPerPaper(PORTRAIT), papers: [PORTRAIT] },
  'a landscape document': { bytes: reportWithSectionPerPaper(LANDSCAPE), papers: [LANDSCAPE] },
  'a document of a custom size': { bytes: reportWithSectionPerPaper(CUSTOM), papers: [CUSTOM] },
  'a document whose sections differ in size': {
    bytes: reportWithSectionPerPaper(PORTRAIT, LANDSCAPE, CUSTOM, PORTRAIT),
    papers: [PORTRAIT, LANDSCAPE, CUSTOM],
  },
}

test('Word: a line of a long document is as high on the paper as on a screen of high density', async ({
  playwright,
  channel,
  baseURL,
}) => {
  test.setTimeout(120_000)
  const files = unzipSync(sample('report.docx'))
  const xml = strFromU8(files['word/document.xml']!)
  const lines = Array.from(
    { length: 300 },
    (_, index) => `<w:p><w:r><w:t>L${index} 歷史 물류 history</w:t></w:r></w:p>`,
  )
  const start = xml.indexOf('<w:body>') + '<w:body>'.length
  files['word/document.xml'] = strToU8(
    (xml.slice(0, start) + lines.join('') + xml.slice(xml.lastIndexOf('<w:sectPr>'))).replace(
      /<w:docGrid [^>]*>/,
      '',
    ),
  )
  const browser = await playwright.chromium.launch({
    channel,
    args: ['--force-device-scale-factor=2'],
  })
  const page = await browser.newPage({ viewport: null, baseURL })
  await holdPrinting(page)
  await open(page, 'docs', 'printed.docx', Buffer.from(zipSync(files)))
  await expect(page.locator('.status-page')).toContainText('/', { timeout: 60_000 })
  expect(await page.evaluate(() => devicePixelRatio)).toBe(2)
  const button = await openPrintDialog(page)
  const onScreen = await page.locator('.pagination-preview .pv-page').evaluateAll((all) =>
    all.map((sheet) => {
      const top = sheet.getBoundingClientRect().top
      const lines = [...sheet.querySelectorAll('.doc-page p')].map((line) => ({
        name: line.textContent!.split(' ')[0]!,
        bottom: line.getBoundingClientRect().bottom - top,
      }))
      return lines
    }),
  )
  const { promise } = getDocument({ data: new Uint8Array(await print(page, button)) })
  const pdf = await promise
  const distances: number[] = []
  for (const number of [1, pdf.numPages]) {
    const sheet = await pdf.getPage(number)
    const { items } = await sheet.getTextContent()
    const height = sheet.getViewport({ scale: 1 }).height
    for (const item of items) {
      if (!('str' in item)) continue
      const line = onScreen[number - 1]!.find(({ name }) => name === item.str.trim().split(' ')[0])
      if (line) distances.push(line.bottom - (height - item.transform[5]) / 0.75)
    }
  }
  await browser.close()
  expect(pdf.numPages).toBeGreaterThan(5)
  expect(distances.length).toBeGreaterThan(20)
  expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(1.5)
})

const pointsOf = (size: string) =>
  [...size.matchAll(/:[wh]="(\d+)"/g)].map(([, twips]) => Number(twips) / 20)

for (const [name, { bytes, papers }] of Object.entries(DOCUMENTS))
  test(`Word: ${name} prints one page for each page of the editor, on its paper`, async ({
    page,
  }) => {
    const problems = await open(page, 'docs', 'printed.docx', bytes)
    await expect(page.locator('.status-page')).toContainText('/', { timeout: 60_000 })
    const button = await openPrintDialog(page)
    const expected = await sheets(page)
    const { sizes, texts } = await read(await print(page, button))

    expect(expected).toHaveLength(await editorPages(page))
    expect(sizes).toHaveLength(expected.length)
    for (const [index, { width, height }] of sizes.entries()) {
      expect(Math.abs(width - expected[index]![0]! * 0.75)).toBeLessThan(1)
      expect(Math.abs(height - expected[index]![1]! * 0.75)).toBeLessThan(1)
    }
    const found = new Set(
      sizes.map(({ width, height }) => `${Math.round(width / 5)} ${Math.round(height / 5)}`),
    )
    const wanted = papers
      .map(pointsOf)
      .map(([w, h]) => `${Math.round(w! / 5)} ${Math.round(h! / 5)}`)
    expect([...found].sort()).toEqual([...new Set(wanted)].sort())
    expect(texts.filter((text) => !text.trim())).toEqual([])
    expect(problems).toEqual([])
  })

const withoutDates = (pdf: Buffer) =>
  pdf.toString('latin1').replace(/\/(?:CreationDate|ModDate) \(.*?\)/g, '')

test('Word: the paper holds the document alone, and is the same in both themes', async ({
  page,
}) => {
  const printIn = async (colorScheme: 'light' | 'dark') => {
    await page.emulateMedia({ colorScheme })
    await open(page, 'docs', 'report.docx')
    await expect(page.locator('.status-page')).toContainText('/4', { timeout: 60_000 })
    return print(page, await openPrintDialog(page))
  }
  const light = await printIn('light')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'light')
  const dark = await printIn('dark')
  await expect(page.locator('html')).toHaveCSS('color-scheme', 'dark')
  expect(withoutDates(dark) === withoutDates(light)).toBe(true)
  const { texts } = await read(light)
  const inDocument = (await page.locator('.doc-page').allTextContents()).join('')
  const words = await page
    .locator('.ribbon-tab, .status-bar button')
    .evaluateAll(
      (all, text) =>
        all
          .map((each) => each.textContent!.trim())
          .filter((w) => w.length > 1 && !text.includes(w)),
      inDocument,
    )
  expect(words.length).toBeGreaterThan(5)
  expect(words.filter((word) => texts.some((text) => text.includes(word)))).toEqual([])
})

test('Word: shading is printed although the browser leaves backgrounds out', async ({ page }) => {
  const SHADE_OF_TABLE_HEADS = '#dce6f1'
  await open(page, 'docs', 'report.docx')
  await expect(page.locator('.status-page')).toContainText('/4', { timeout: 60_000 })
  const bytes = await print(page, await openPrintDialog(page))
  const { promise } = getDocument({ data: new Uint8Array(bytes) })
  const { fnArray, argsArray } = await (await (await promise).getPage(2)).getOperatorList()
  const fills = argsArray.filter((_, index) => fnArray[index] === OPS.setFillRGBColor).map(String)
  expect(fills).toContain(SHADE_OF_TABLE_HEADS)
})

test('Word: a range prints those pages alone, and the document can be printed again', async ({
  page,
}) => {
  await open(
    page,
    'docs',
    'printed.docx',
    reportWithSectionPerPaper(PORTRAIT, LANDSCAPE, CUSTOM, PORTRAIT),
  )
  await expect(page.locator('.status-page')).toContainText('/', { timeout: 60_000 })
  const button = await openPrintDialog(page)
  const all = await sheets(page)
  await printDialog(page).getByRole('radio').last().check()
  await printDialog(page).locator('.print-range-input').fill('2-3')
  const part = await read(await print(page, button))
  const whole = await read(await print(page, await openPrintDialog(page)))
  expect(whole.sizes).toHaveLength(all.length)
  expect(part.sizes).toEqual(whole.sizes.slice(1, 3))
  expect(part.texts).toEqual(whole.texts.slice(1, 3))
})

test('Word: Convert to PDF opens the print dialog, and Save As offers no PDF', async ({ page }) => {
  await open(page, 'docs', 'report.docx')
  await expect(page.locator('.status-page')).toContainText('/4', { timeout: 60_000 })
  await page.keyboard.press('F10')
  await page.getByRole('menuitem', { name: '파일', exact: true }).click()
  await page.getByRole('menuitem', { name: /PDF/ }).click()
  await expect(printDialog(page)).toBeVisible()
  await expect(printDialog(page).locator('.print-copies')).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(printDialog(page)).toHaveCount(0)

  await sendMenuCommand(page, 'save-as')
  const formats = page.locator('.co-dialog option')
  await expect(formats).toHaveText(['.docx', '.html', '.md'])
})
