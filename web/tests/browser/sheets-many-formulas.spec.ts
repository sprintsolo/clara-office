import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { open, sample, save } from './editor'

const ROWS = 10_000
const NUMBERS = [...'BCDEFGHIJKLMNOPQRS']
const numberAt = (row: number, column: number) => (row * 7919 + column * 104_729) % 1_000_000
const sumOf = (row: number) => NUMBERS.reduce((sum, _, column) => sum + numberAt(row, column), 0)
const SHEET = 'xl/worksheets/sheet1.xml'

/** 200,000 cells, 10,000 of them formulas whose results the file leaves out. */
function manyFormulas() {
  const rows = Array.from({ length: ROWS }, (_, index) => {
    const row = index + 1
    const numbers = NUMBERS.map(
      (name, column) => `<c r="${name}${row}"><v>${numberAt(row, column)}</v></c>`,
    )
    return `<row r="${row}"><c r="A${row}"><v>${row}</v></c>${numbers.join('')}<c r="T${row}"><f>SUM(B${row}:S${row})</f></c></row>`
  })
  const parts = unzipSync(sample('sales.xlsx'))
  const book = strFromU8(parts['xl/workbook.xml']!)
  const withoutCalculationOnOpening = book.replace(/<calcPr[^>]*>/, '')
  expect(withoutCalculationOnOpening).not.toBe(book)
  return Buffer.from(
    zipSync({
      ...parts,
      'xl/workbook.xml': strToU8(withoutCalculationOnOpening),
      [SHEET]: strToU8(
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`,
      ),
    }),
  )
}

/** The grid is a canvas. GenOffice hands its cells to a test that asks before the page loads. */
const letTestsReadCells = (page: Page) =>
  page.addInitScript(() => Object.assign(window, { __genofficeDebugHooks: true }))

const cell = (page: Page, address: string) =>
  page.evaluate((address) => {
    const { univerAPI } = (window as any).__genofficeDebug
    const range = univerAPI.getActiveWorkbook().getActiveSheet().getRange(address)
    return { value: range.getValue(), formula: range.getFormula() }
  }, address)

async function typeInto(page: Page, address: string, text: string) {
  await page.evaluate((address) => {
    const { univerAPI } = (window as any).__genofficeDebug
    univerAPI.getActiveWorkbook().getActiveSheet().getRange(address).activate()
  }, address)
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
}

async function savedCells(page: Page) {
  const xml = strFromU8(unzipSync(await save(page))[SHEET]!)
  return (address: string) => new RegExp(`<c r="${address}".*?</c>`, 's').exec(xml)![0]
}

const everythingLoaded = (page: Page) =>
  expect(page.getByText('통합 문서를 모두 로드했습니다').first()).toBeVisible({ timeout: 30_000 })
const focusGrid = (page: Page) =>
  page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 300, y: 200 } })

test('Excel: ten thousand formulas never hold the page up for a second', async ({ page }) => {
  await letTestsReadCells(page)
  await page.addInitScript(() => {
    const holdUps: number[] = Object.assign(window, { holdUps: [] }).holdUps
    new PerformanceObserver((list) =>
      holdUps.push(...list.getEntries().map(({ duration }) => duration)),
    ).observe({ type: 'longtask', buffered: true })
  })
  const problems = await open(page, 'sheets', 'formulas.xlsx', manyFormulas())
  await everythingLoaded(page)
  for (const row of [1, ROWS / 2, ROWS])
    await expect
      .poll(async () => (await cell(page, `T${row}`)).value, { timeout: 30_000 })
      .toBe(sumOf(row))

  await focusGrid(page)
  await typeInto(page, 'B1', '777')
  await expect
    .poll(async () => (await cell(page, 'T1')).value)
    .toBe(sumOf(1) - numberAt(1, 0) + 777)

  await typeInto(page, 'T5', '5')
  await expect.poll(async () => (await cell(page, 'T5')).value).toBe(5)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(async () => (await cell(page, 'T5')).value).toBe(sumOf(5))
  await typeInto(page, 'T7', '7')
  await expect.poll(async () => (await cell(page, 'T7')).value).toBe(7)

  const saved = await savedCells(page)
  expect(saved('T6')).toContain('<f>SUM(B6:S6)</f>')
  expect(saved('T7')).not.toContain('<f>')

  const holdUps = await page.evaluate(() => (window as unknown as { holdUps: number[] }).holdUps)
  expect(holdUps.filter((duration) => duration > 1_000)).toEqual([])
  expect(problems).toEqual([])
})

test('Excel: a value typed over a formula removes it, and undo brings it back', async ({
  page,
}) => {
  await letTestsReadCells(page)
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await everythingLoaded(page)
  const before = await cell(page, 'E3')
  expect(before.formula).toBe('=C3-D3')

  await focusGrid(page)
  await typeInto(page, 'E3', '5')
  await expect.poll(() => cell(page, 'E3')).toEqual({ value: '5', formula: '' })
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => cell(page, 'E3')).toEqual(before)
  expect((await savedCells(page))('E3')).toContain('<f>C3-D3</f>')
  expect(problems).toEqual([])
})
