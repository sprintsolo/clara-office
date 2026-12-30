import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { changeParts } from '../moving-cells'
import { open, sample, save } from './editor'
import { everythingLoaded, letTestsReadCells, range, SHEET } from './grid'

async function openWorkbook(page: Page, name: string, bytes?: Uint8Array) {
  await letTestsReadCells(page)
  const problems = await open(page, 'sheets', name, bytes && Buffer.from(bytes))
  await everythingLoaded(page)
  const whileOpening = problems.length
  return () => problems.slice(whileOpening)
}
const select = async (page: Page, address: string) =>
  (await range(page, address)).evaluate((cells) => void cells.activate())
const BREAK =
  '<rowBreaks count="1" manualBreakCount="1"><brk id="20" max="16383" man="1"/></rowBreaks>'
const savedSheet = async (page: Page) => strFromU8(unzipSync(await save(page))[SHEET]!)
const rules = (sheet: string) =>
  /<conditionalFormatting.*<\/conditionalFormatting>/s.exec(sheet)![0]
/** Row 5 is hidden by hand, and two columns have data bars of the newer kind. */
const marks = strFromU8(unzipSync(sample('marks.xlsx'))[SHEET]!)

test('Excel: a link leaves the rules of the newer data bars whole', async ({ page }) => {
  const problemsSince = await openWorkbook(page, 'marks.xlsx')
  await select(page, 'A2')
  await page.keyboard.press('ControlOrMeta+k')
  const dialog = page.getByRole('dialog', { name: '링크 삽입' })
  await dialog.getByRole('textbox').first().fill('https://example.com/new')
  await dialog.getByRole('button', { name: '확인' }).click()
  const sheet = await savedSheet(page)
  expect(rules(sheet)).toBe(rules(marks))
  expect(sheet).toMatch(/<\/conditionalFormatting><hyperlinks><hyperlink ref="A2"/)
  expect(problemsSince()).toEqual([])
})

test('Excel: a page break goes down with its row', async ({ page }) => {
  const workbook = changeParts(sample('sales.xlsx'), (xml, part) =>
    part === SHEET ? xml.replace(/(?=<drawing |<\/worksheet>)/, BREAK) : xml,
  )
  expect(strFromU8(unzipSync(workbook)[SHEET]!)).toContain(BREAK)
  const problemsSince = await openWorkbook(page, 'sales.xlsx', workbook)
  await select(page, 'A3')
  await page.getByRole('button', { name: '셀 삽입…' }).last().click()
  await page.getByText('행 삽입', { exact: true }).click()
  expect(await savedSheet(page)).toContain('<brk id="21"')
  expect(problemsSince()).toEqual([])
})

test('Excel: a new filter leaves a row hidden that was hidden by hand', async ({ page }) => {
  const problemsSince = await openWorkbook(page, 'marks.xlsx')
  await select(page, 'A1:C12')
  await page.locator('.ribbon-tabs').getByRole('button', { name: '데이터' }).click()
  await page.getByRole('button', { name: /^필터/ }).click()
  const sheet = await savedSheet(page)
  expect(sheet).toContain('<autoFilter ref="A1:C12"')
  expect(sheet.match(/<row r="\d+"[^>]* hidden="1"/g)).toEqual([
    expect.stringContaining('<row r="5"'),
  ])
  expect(problemsSince()).toEqual([])
})
