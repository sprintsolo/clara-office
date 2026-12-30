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
async function pickDropdown(page: Page, trigger: ReturnType<Page['locator']>, value: string) {
  await trigger.click()
  await dialog(page).locator(`[role="option"][data-value="${value}"]`).click()
}

function changed(
  name: string,
  changes: Record<string, (xml: string) => string>,
  added: Record<string, Buffer> = {},
) {
  const files = { ...unzipSync(sample(name)), ...added }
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
  await page
    .locator('canvas[id^=univer-sheet-main-canvas]')
    .click({ position: { x: 110, y: 97 }, timeout: 30_000 })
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
  const { sizes, texts, letterHeights, title } = await printedFrame(page)

  expect(rounded(sizes)).toEqual([A4_ACROSS, A4_ACROSS, A4_ACROSS, A4_ACROSS])
  expect(texts.map((text) => /첫 쪽|짝수 쪽|홀수 쪽/.exec(text)?.[0])).toEqual([
    '첫 쪽',
    '짝수 쪽',
    '홀수 쪽',
    '짝수 쪽',
  ])
  expect(texts[2]).toContain('3 / 4')
  expect(texts.map((text) => /월\s*(지점|원가).*?(\d+월)/s.exec(text)?.slice(1))).toEqual([
    ['지점', '1월'],
    ['지점', '4월'],
    ['원가', '1월'],
    ['원가', '4월'],
  ])
  expect(texts.filter((text) => text.includes('이익률') || text.includes('12월'))).toEqual([])
  expect(letterHeights[0]!['지점']).toBeCloseTo(11 * 0.8, 1)
  expect(title).toBe('sales')
  await expect(page).toHaveTitle('Clara Office Sheets')
  expect(problems).toEqual([])
})

test('Excel: the dialog prints the chosen pages of every sheet, each on its own paper', async ({
  page,
}) => {
  await openWorkbook(page, workbookWithPageSetup())
  await openPrintDialog(page)
  await pickDropdown(
    page,
    dialog(page).getByRole('button', { name: '인쇄 대상', exact: true }),
    'workbook',
  )
  await expect(dialog(page)).toContainText('/ 5')
  await pressPrint(page)
  expect(rounded((await printedFrame(page)).sizes)).toEqual([...Array(4).fill(A4_ACROSS), A3])
  await expect(dialog(page)).toHaveCount(0)

  await openPrintDialog(page)
  await pickDropdown(
    page,
    dialog(page).getByRole('button', { name: '페이지', exact: true }),
    'range',
  )
  await dialog(page).getByRole('spinbutton').and(page.locator(':visible')).nth(0).fill('2')
  await dialog(page).getByRole('spinbutton').and(page.locator(':visible')).nth(1).fill('3')
  await dialog(page).getByRole('button', { name: /PDF/ }).click()
  const { texts } = await printedFrame(page)
  expect(texts).toHaveLength(2)
  expect(texts[1]).toContain('3 / 4')
  await expect(dialog(page)).toHaveCount(0)
})

test('Excel: TRUE and FALSE are printed as the grid shows them', async ({ page }) => {
  const rows = [
    '<c r="A1" t="b"><v>1</v></c><c r="B1"><v>1</v></c>',
    '<c r="A2" t="b"><v>0</v></c><c r="B2"><v>0</v></c>',
    '<c r="A3"><f>B1&gt;B2</f></c><c r="B3" t="b"><f>B1&lt;B2</f><v>0</v></c>',
  ].map((cells, index) => `<row r="${index + 1}">${cells}</row>`)
  await openWorkbook(
    page,
    changed('sales.xlsx', {
      'xl/workbook.xml': (xml) =>
        xml.replace(
          '</definedNames>',
          `<definedName name="_xlnm.Print_Titles" localSheetId="0">'매출'!$1:$1</definedName></definedNames>`,
        ),
      'xl/worksheets/sheet1.xml': () =>
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData>` +
        '<rowBreaks count="1" manualBreakCount="1"><brk id="2" max="16383" man="1"/></rowBreaks></worksheet>',
    }),
  )
  await openPrintDialog(page)
  await pressPrint(page)
  await page.waitForFunction(() => window.framePrinted, null, { timeout: 60_000 })
  const cells = await page.evaluate(() => {
    const { body } = new DOMParser().parseFromString(window.framePrinted!.html, 'text/html')
    return [...body.querySelectorAll<HTMLElement>('[data-rc]')].map(
      (cell) => `${cell.dataset.rc} ${cell.textContent} ${cell.closest('td')!.style.textAlign}`,
    )
  })
  const titles = ['0:0 TRUE center', '0:1 1 right']
  expect(cells).toEqual([
    ...titles,
    '1:0 FALSE center',
    '1:1 0 right',
    ...titles,
    '2:0 TRUE center',
    '2:1 FALSE center',
  ])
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

test('Excel: the keyboard reaches every field of the print dialog', async ({ page }) => {
  await openWorkbook(page)
  await openPrintDialog(page)
  const pages = dialog(page).getByRole('button', { name: '페이지', exact: true })
  await expect(dialog(page).locator('.dlg-panel .dlg-field:visible').first()).toContainText(
    '페이지',
  )
  await expect(
    dialog(page).locator('.dlg-panel .dlg-field:visible', { hasText: '프린터' }),
  ).toHaveCount(0)
  await expect(
    dialog(page).locator('.dlg-panel .dlg-field:visible', { hasText: '양면 인쇄' }),
  ).toHaveCount(0)
  await expect(pages).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog(page).getByRole('button', { name: '인쇄', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(pages).toBeFocused()
})

async function openDeck(page: Page, bytes = sample('plan.pptx')) {
  const problems = await open(page, 'slides', 'plan.pptx', bytes)
  await expect(page.locator('.thumb').first()).toBeVisible({ timeout: 30_000 })
  return problems
}
const SLIDE = { width: 720, height: 540 }

const LAYOUTS = [
  { layout: 'full', papers: [SLIDE, SLIDE, SLIDE], slides: [1, 1, 1] },
  { layout: 'handout2', papers: [A4, A4], slides: [2, 1] },
  { layout: 'handout6', papers: [A4], slides: [3] },
  { layout: 'notes', papers: [A4, A4, A4], slides: [1, 1, 1] },
  { layout: 'outline', papers: [A4], slides: [0] },
]
test('PowerPoint: slides, handouts and notes pages fill one sheet of paper each', async ({
  page,
}) => {
  const problems = await openDeck(page)
  for (const { layout, papers, slides } of LAYOUTS) {
    await openPrintDialog(page)
    await expect(dialog(page).locator('.dlg-group:visible')).toHaveCount(1)
    await expect(dialog(page).locator('.dlg-group:visible')).not.toContainText('프린터')
    await pickDropdown(page, dialog(page).locator('.print-layout button.gs-dd-btn'), layout)
    await pressPrint(page)
    const { sizes, pictures, title } = await printedFrame(page)
    expect({ papers: rounded(sizes), slides: pictures }, layout).toEqual({ papers, slides })
    expect(title).toBe('plan')
    await expect(dialog(page)).toHaveCount(0)
  }
  expect(problems).toEqual([])
})

const drawPhoto = async (page: Page) => {
  const address = await page.evaluate(() => {
    const photo = Object.assign(document.createElement('canvas'), { width: 320, height: 180 })
    photo.getContext('2d')!.fillRect(40, 40, 240, 100)
    return photo.toDataURL('image/jpeg')
  })
  return Buffer.from(address.split(',')[1]!, 'base64')
}

test('PowerPoint: Export PDF prints text, links and photos as they are in the deck', async ({
  page,
}) => {
  const photo = await drawPhoto(page)
  const problems = await openDeck(
    page,
    changed(
      'plan.pptx',
      {
        'ppt/slides/slide2.xml': (xml) =>
          xml
            .replace(
              '<a:r><a:t>올해 할 일',
              '<a:r><a:rPr lang="ko-KR"><a:hlinkClick r:id="rIdSlide" action="ppaction://hlinksldjump"/></a:rPr><a:t>올해 할 일',
            )
            .replace(
              '<a:r><a:t>재고 관리를 새로 만든다',
              '<a:r><a:rPr lang="en-US"><a:latin typeface="Calibri"/><a:hlinkClick r:id="rIdLink"/></a:rPr><a:t>Stock control',
            ),
        'ppt/slides/_rels/slide2.xml.rels': (xml) =>
          xml
            .replace(
              '</Relationships>',
              '<Relationship Id="rIdSlide" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slide3.xml"/>' +
                '<Relationship Id="rIdLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/></Relationships>',
            )
            .replace(/\.\.\/media\/[^"]+/, '../media/photo.jpeg'),
      },
      { 'ppt/media/photo.jpeg': photo },
    ),
  )
  await choose(page, '파일', '내보내기', 'PDF로 내보내기…')
  await page.waitForFunction(() => window.framePrinted, null, { timeout: 60_000 })
  const html = await page.evaluate(() => window.framePrinted!.html)
  expect(html).toMatch(/@font-face\{font-family:"Carlito/)
  expect(html).toContain(photo.toString('base64'))
  const links = await page
    .locator('body > iframe')
    .contentFrame()
    .locator('.page a')
    .evaluateAll((all) => all.map((link) => link.getAttribute('href')))
  expect(new Set(links)).toEqual(new Set(['#pg3', 'https://example.com/']))
  const { sizes, texts, pictures, title } = await printedFrame(page)
  expect(rounded(sizes)).toEqual([SLIDE, SLIDE, SLIDE])
  expect(pictures[1]).toBe(1)
  expect(texts[0]!.replaceAll(' ', '')).toContain('사업계획')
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
