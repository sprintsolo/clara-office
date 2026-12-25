import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { PNG } from 'pngjs'
import { collectDownloads, open, sample, sendSlidesCommand } from './editor'
import { choose } from './menu'
import { holdFramePrinting, printedFrame } from './printed'

test.beforeEach(({ page }) => holdFramePrinting(page))

const A4 = { width: 595, height: 842 }
const A4_ACROSS = { width: 842, height: 595 }
const A3 = { width: 842, height: 1191 }
const rounded = (sizes: { width: number; height: number }[]) =>
  sizes.map(({ width, height }) => ({ width: Math.round(width), height: Math.round(height) }))
const dialog = (page: Page) => page.locator('.print-dialog')

function changed(name: string, changes: Record<string, (xml: string) => string>) {
  const files = unzipSync(sample(name))
  for (const [part, change] of Object.entries(changes)) {
    const before = strFromU8(files[part]!)
    const after = change(before)
    if (after === before) throw new Error(`${part} was not changed`)
    files[part] = strToU8(after)
  }
  return Buffer.from(zipSync(files))
}

const workbookWithPageSetup = () =>
  changed('sales.xlsx', {
    'xl/workbook.xml': (xml) =>
      xml.replace(
        '</definedNames>',
        `<definedName name="_xlnm.Print_Area" localSheetId="0">'매출'!$A$1:$E$30</definedName>` +
          `<definedName name="_xlnm.Print_Titles" localSheetId="0">'매출'!$A:$A,'매출'!$1:$1</definedName></definedNames>`,
      ),
    'xl/worksheets/sheet1.xml': (xml) =>
      xml.replace(
        '</worksheet>',
        '<pageSetup paperSize="9" scale="80" orientation="landscape"/>' +
          '<headerFooter differentOddEven="1" differentFirst="1">' +
          '<oddHeader>&amp;L&amp;A&amp;C홀수 쪽&amp;R&amp;P / &amp;N</oddHeader><evenHeader>&amp;C짝수 쪽</evenHeader>' +
          '<firstHeader>&amp;C첫 쪽</firstHeader></headerFooter>' +
          '<rowBreaks count="1" manualBreakCount="1"><brk id="10" max="16383" man="1"/></rowBreaks>' +
          '<colBreaks count="1" manualBreakCount="1"><brk id="3" max="1048575" man="1"/></colBreaks></worksheet>',
      ),
    'xl/worksheets/sheet2.xml': (xml) =>
      xml.replace(/(<pageMargins[^>]*\/>)/, '$1<pageSetup paperSize="8" orientation="portrait"/>'),
  })

async function openWorkbook(page: Page, bytes = sample('sales.xlsx')) {
  const problems = await open(page, 'sheets', 'sales.xlsx', bytes)
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  return problems
}
async function openPrintDialog(page: Page) {
  await choose(page, '파일', '인쇄…')
  await expect(dialog(page).getByRole('button', { name: '인쇄', exact: true })).toBeEnabled({
    timeout: 30_000,
  })
}
const pressPrint = (page: Page) =>
  dialog(page).getByRole('button', { name: '인쇄', exact: true }).click()

test('Excel: a sheet prints its area, breaks, repeated cells and headers on its paper', async ({
  page,
}) => {
  const problems = await openWorkbook(page, workbookWithPageSetup())
  await choose(page, '파일', 'PDF 내보내기…')
  const { sizes, texts, title } = await printedFrame(page)

  expect(rounded(sizes)).toEqual([A4_ACROSS, A4_ACROSS, A4_ACROSS, A4_ACROSS])
  expect(texts.map((text) => /첫 쪽|짝수 쪽|홀수 쪽/.exec(text)?.[0])).toEqual([
    '첫 쪽',
    '짝수 쪽',
    '홀수 쪽',
    '짝수 쪽',
  ])
  expect(texts[2]).toContain('3 / 4')
  for (const text of texts) expect(text).toMatch(/월.*1월/s)
  expect(texts.filter((text) => text.includes('지점'))).toHaveLength(2)
  expect(texts.filter((text) => text.includes('이익률') || text.includes('12월'))).toEqual([])
  expect(title).toBe('sales')
  await expect(page).toHaveTitle('clara-office Sheets')
  expect(problems).toEqual([])
})

test('Excel: the dialog prints the chosen pages of every sheet, each on its own paper', async ({
  page,
}) => {
  await openWorkbook(page, workbookWithPageSetup())
  await openPrintDialog(page)
  await expect(dialog(page).locator('.print-settings > label:visible').first()).toHaveText(
    /^인쇄 대상/,
  )
  await dialog(page).locator('select:has([value=workbook])').selectOption('workbook')
  await expect(dialog(page)).toContainText('/ 5')
  await pressPrint(page)
  expect(rounded((await printedFrame(page)).sizes)).toEqual([...Array(4).fill(A4_ACROSS), A3])
  await expect(dialog(page)).toHaveCount(0)

  await openPrintDialog(page)
  await dialog(page).locator('select:has([value=range])').selectOption('range')
  await dialog(page).getByRole('spinbutton').and(page.locator(':visible')).nth(0).fill('2')
  await dialog(page).getByRole('spinbutton').and(page.locator(':visible')).nth(1).fill('3')
  await dialog(page).getByRole('button', { name: /PDF/ }).click()
  const { texts } = await printedFrame(page)
  expect(texts).toHaveLength(2)
  expect(texts[1]).toContain('3 / 4')
  await expect(dialog(page)).toHaveCount(0)
})

test('Excel: fills are printed although the browser leaves backgrounds out', async ({ page }) => {
  await openWorkbook(page)
  await choose(page, '파일', 'PDF 내보내기…')
  await page.waitForFunction(() => window.framePrinted)
  const colours = await page
    .locator('body > iframe')
    .contentFrame()
    .locator('td')
    .first()
    .evaluate((cell) => [
      getComputedStyle(cell).printColorAdjust,
      getComputedStyle(cell).backgroundColor,
    ])
  expect(colours).toEqual(['exact', 'rgb(31, 78, 120)'])
})

async function openDeck(page: Page, bytes = sample('plan.pptx')) {
  const problems = await open(page, 'slides', 'plan.pptx', bytes)
  await expect(page.locator('.thumb').first()).toBeVisible({ timeout: 30_000 })
  return problems
}
const SLIDE = { width: 720, height: 540 }

const LAYOUTS = [
  { layout: 'full', papers: [SLIDE, SLIDE, SLIDE] },
  { layout: 'handout2', papers: [A4, A4] },
  { layout: 'handout6', papers: [A4] },
  { layout: 'notes', papers: [A4, A4, A4] },
  { layout: 'outline', papers: [A4] },
]
test('PowerPoint: slides, handouts and notes pages fill one sheet of paper each', async ({
  page,
}) => {
  const problems = await openDeck(page)
  for (const { layout, papers } of LAYOUTS) {
    await openPrintDialog(page)
    await expect(dialog(page).locator('fieldset:visible').last()).not.toContainText('프린터')
    await dialog(page).locator(`input[value=${layout}]`).check()
    await pressPrint(page)
    const { sizes, title } = await printedFrame(page)
    expect(
      rounded(sizes).map(({ width, height }) => [width, height]),
      layout,
    ).toEqual(papers.map(({ width, height }) => [width, height]))
    expect(title).toBe('plan')
    await expect(dialog(page)).toHaveCount(0)
  }
  expect(problems).toEqual([])
})

test('PowerPoint: Export PDF prints text that can be selected, in the fonts of the editor', async ({
  page,
}) => {
  const problems = await openDeck(
    page,
    changed('plan.pptx', {
      'ppt/slides/slide2.xml': (xml) =>
        xml
          .replace('재고 관리를 새로 만든다', 'Stock control')
          .replace(
            /<a:r>(?:<a:rPr[^>]*\/>)?<a:t>Stock/,
            '<a:r><a:rPr lang="en-US"><a:latin typeface="Calibri"/></a:rPr><a:t>Stock',
          ),
    }),
  )
  await choose(page, '파일', '내보내기', 'PDF로 내보내기…')
  await page.waitForFunction(() => window.framePrinted, null, { timeout: 60_000 })
  expect(await page.evaluate(() => window.framePrinted!.html)).toContain(
    '@font-face{font-family:"Carlito"',
  )
  const { sizes, texts, title } = await printedFrame(page)
  expect(rounded(sizes)).toEqual([SLIDE, SLIDE, SLIDE])
  expect(texts[0]).toContain('사업 계획')
  expect(texts[1]).toContain('Stock control')
  expect(title).toBe('plan')
  expect(problems).toEqual([])
})

test('PowerPoint: the pictures of all slides arrive as one file', async ({ page }) => {
  await openDeck(page)
  const downloads = collectDownloads(page)
  await sendSlidesCommand(page, 'export-images')
  await expect(page.getByText('이미지 3장을 다운로드에 내보냈습니다')).toBeVisible({
    timeout: 30_000,
  })
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['plan.zip'])
  const pictures = unzipSync(await downloads[0]!.bytes)
  expect(Object.keys(pictures)).toEqual(['plan-01.png', 'plan-02.png', 'plan-03.png'])
  for (const picture of Object.values(pictures)) {
    const { width, height } = PNG.sync.read(Buffer.from(picture))
    expect(width / height).toBeCloseTo(4 / 3, 2)
    expect(width).toBeGreaterThan(1_000)
  }
})

test('PowerPoint: the picture of a deck with one slide arrives as a picture', async ({ page }) => {
  await openDeck(page)
  for (const left of [2, 1]) {
    await page.locator('.thumb').last().click()
    await page.keyboard.press('Delete')
    await expect(page.locator('.thumb')).toHaveCount(left)
  }
  const downloads = collectDownloads(page)
  await sendSlidesCommand(page, 'export-images-jpg')
  await expect.poll(() => downloads.map(({ name }) => name)).toEqual(['plan-01.jpg'])
  expect([...(await downloads[0]!.bytes).subarray(0, 2)]).toEqual([0xff, 0xd8])
})
