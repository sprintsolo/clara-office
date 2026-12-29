import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { LEFT_OUT, REFUSED, anotherApplication, dismiss, message, permit, press } from './clipboard'
import { open, save } from './editor'
import { cell, letTestsReadCells, range } from './grid'
import { choose, lookWhenStill } from './menu'

test.describe.configure({ mode: 'default' })

async function openSales(page: Page) {
  await letTestsReadCells(page)
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({
    timeout: 30_000,
  })
  await page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 110, y: 97 } })
  return problems
}
const select = async (page: Page, address: string) =>
  (await range(page, address)).evaluate((cells) => void cells.activate())
const valueOf = async (page: Page, address: string) => (await cell(page, address)).value
const visuals = (page: Page) => page.locator('.shape-editable')

async function savedPictures(page: Page) {
  const parts = unzipSync(await save(page))
  const drawings = Object.keys(parts).filter((name) => /^xl\/drawings\/[^/]+\.xml$/.test(name))
  const xml = drawings.map((name) => strFromU8(parts[name]!)).join('')
  return [...xml.matchAll(/<xdr:pic[ >]/g)].length
}

test('Excel: the last copy is pasted, whichever application it came from', async ({ page }) => {
  const problems = await openSales(page)
  const other = await anotherApplication(page)
  await select(page, 'A1')
  await press(page, 'c')
  await other.copyRange()
  await select(page, 'H2')
  await press(page, 'v')
  await expect.poll(() => valueOf(page, 'H2')).toBe('분기')
  expect(await valueOf(page, 'I3')).toBe('1,200')
  await other.copyPicture('https://example.com/picture.png')
  await select(page, 'H8')
  await press(page, 'v')
  await expect(visuals(page)).toHaveCount(1)
  expect(await savedPictures(page)).toBe(1)
  await expect(message(page)).toHaveCount(0)
  expect(problems).toEqual([])
})

const PASTES: [string, (page: Page) => Promise<void>][] = [
  [
    'the Paste button',
    (page) => page.locator('.ribbon').getByRole('button', { name: '붙여넣기' }).first().click(),
  ],
  ['the menu', (page) => choose(page, '편집', '붙여넣기')],
]
for (const [place, paste] of PASTES) {
  test(`Excel: ${place} pastes cells and pictures after the browser's permission`, async ({
    page,
  }) => {
    await permit(page.context())
    const problems = await openSales(page)
    const other = await anotherApplication(page)
    await other.copyRange()
    await select(page, 'H2')
    await paste(page)
    await expect.poll(() => valueOf(page, 'H2')).toBe('분기')
    await other.copyRangeWithPicture()
    await select(page, 'K2')
    await paste(page)
    await expect.poll(() => valueOf(page, 'K2')).toBe('분기')
    await other.copyPicture()
    await select(page, 'H8')
    await paste(page)
    await expect(visuals(page)).toHaveCount(1)
    expect(await savedPictures(page)).toBe(1)
    expect(problems).toEqual([])
  })

  test(`Excel: ${place} says what to do without the permission, and pastes nothing older`, async ({
    page,
  }) => {
    const problems = await openSales(page)
    await select(page, 'A1')
    await press(page, 'c')
    await select(page, 'H2')
    await paste(page)
    await dismiss(page, REFUSED)
    expect(await valueOf(page, 'H2')).toBeNull()
    await press(page, 'v')
    await expect.poll(() => valueOf(page, 'H2')).not.toBeNull()
    expect(problems).toEqual([])
  })
}

async function openPasteSpecial(page: Page) {
  await page.locator('.ribbon button.split-large-caret').first().click()
  await page.getByText('선택하여 붙여넣기…', { exact: true }).click()
  return page
    .getByRole('dialog', { name: '선택하여 붙여넣기' })
    .getByRole('button', { name: '확인' })
}

test('Excel: Paste Special offers nothing older than the clipboard', async ({ page }) => {
  await permit(page.context())
  const problems = await openSales(page)
  const other = await anotherApplication(page)
  await select(page, 'A1')
  await press(page, 'c')
  await expect.poll(() => other.types()).toContain('text/html')
  await other.copyPicture()
  await select(page, 'H2')
  const paste = await openPasteSpecial(page)
  await expect(page.locator('.dlg-note')).toBeVisible()
  await expect(paste).toBeDisabled()
  expect(problems).toEqual([])
})

test('Excel: Paste Special pastes everything from another application', async ({ page }) => {
  await permit(page.context())
  const problems = await openSales(page)
  const other = await anotherApplication(page)
  await other.copyRange()
  await select(page, 'H2')
  await (await openPasteSpecial(page)).click()
  await expect.poll(() => valueOf(page, 'H2')).toBe('분기')
  expect(problems).toEqual([])
})

test('Excel: a copied picture is the last copy, here and in another application', async ({
  page,
}) => {
  const problems = await openSales(page)
  const other = await anotherApplication(page)
  await other.copyPicture()
  await select(page, 'H8')
  await press(page, 'v')
  await expect(visuals(page)).toHaveCount(1)
  await select(page, 'A1')
  await press(page, 'c')
  await visuals(page).first().click({ button: 'right' })
  await page.locator('.chart-menu').getByText('복사', { exact: true }).click()
  await expect.poll(() => other.bitmap()).toEqual({ width: 40, height: 20 })
  await select(page, 'H14')
  await press(page, 'v')
  await expect(visuals(page)).toHaveCount(2)
  expect(await valueOf(page, 'H14')).toBeNull()
  expect(await savedPictures(page)).toBe(2)
  expect(problems).toEqual([])
})

test('Excel: the Paste of a picture brings nothing older than the clipboard', async ({ page }) => {
  await permit(page.context())
  const problems = await openSales(page)
  const other = await anotherApplication(page)
  await other.copyPicture()
  await select(page, 'H8')
  await press(page, 'v')
  const chooseOnPicture = async (entry: string) => {
    await visuals(page).first().click({ button: 'right' })
    await page.locator('.chart-menu').getByText(entry, { exact: true }).click()
  }
  await chooseOnPicture('잘라내기')
  await expect(visuals(page)).toHaveCount(0)
  await select(page, 'H8')
  await press(page, 'v')
  await expect(visuals(page)).toHaveCount(1)
  await other.copy('나중에 복사한 글')
  await select(page, 'H20')
  await chooseOnPicture('붙여넣기')
  await expect.poll(() => valueOf(page, 'H20')).toBe('나중에 복사한 글')
  await expect(visuals(page)).toHaveCount(1)
  expect(problems).toEqual([])
})

test('Excel: copied cells are a table in the PowerPoint and Word editors', async ({ page }) => {
  await openSales(page)
  await (await range(page, 'A1:B2')).evaluate((cells) => void cells.activate())
  await press(page, 'c')
  const deck = await page.context().newPage()
  await open(deck, 'slides', 'plan.pptx')
  await expect(deck.locator('.thumb')).toHaveCount(3, { timeout: 30_000 })
  await lookWhenStill(deck)
  await press(deck, 'v')
  await lookWhenStill(deck)
  const slide = strFromU8(unzipSync(await save(deck))['ppt/slides/slide1.xml']!)
  expect(slide).toMatch(/<a:tbl>.*월.*지점.*1월.*동부.*<\/a:tbl>/s)
  const report = await page.context().newPage()
  await open(report, 'docs', 'report.docx')
  await report.locator('.ProseMirror.doc-page > p').last().click()
  await press(report, 'v')
  await expect(report.locator('.ProseMirror table').last()).toContainText('지점')
})

test('Excel: a picture with only an address is left out with a message', async ({ page }) => {
  const problems = await openSales(page)
  const other = await anotherApplication(page)
  await other.copy(
    '<table><tr><td>품목</td><td><img src="https://example.com/a.png"></td></tr></table>',
  )
  await select(page, 'H2')
  await press(page, 'v')
  await dismiss(page, LEFT_OUT)
  await expect.poll(() => valueOf(page, 'H2')).toBe('품목')
  expect(problems).toEqual([])
})
