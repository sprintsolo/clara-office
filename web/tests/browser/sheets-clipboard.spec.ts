import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import {
  LEFT_OUT,
  RANGE,
  REFUSED,
  anotherApplication,
  dismiss,
  message,
  permit,
  press,
} from './clipboard'
import { open, save } from './editor'
import { cell, letTestsReadCells, range } from './grid'
import { choose } from './menu'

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
  await other.copy(RANGE)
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
    await other.copy(RANGE)
    await select(page, 'H2')
    await paste(page)
    await expect.poll(() => valueOf(page, 'H2')).toBe('분기')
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
  await page.locator('.ribbon .split-large-caret button').first().click()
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
  await expect(page.locator('.dialog-note')).toBeVisible()
  await expect(paste).toBeDisabled()
  expect(problems).toEqual([])
})

test('Excel: Paste Special pastes everything from another application', async ({ page }) => {
  await permit(page.context())
  const problems = await openSales(page)
  const other = await anotherApplication(page)
  await other.copy(RANGE)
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
