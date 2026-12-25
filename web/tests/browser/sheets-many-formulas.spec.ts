import type { FUniver } from '@univerjs/core/facade'
import type {} from '@univerjs/sheets/facade'
import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { open, sample, save } from './editor'

declare global {
  interface Window {
    __genofficeDebugHooks?: boolean
    __genofficeDebug?: { univerAPI: FUniver }
    holdUps: number[]
  }
}

const ROWS = 10_000
const NUMBERS = [...'BCDEFGHIJKLMNOPQRS']
const numberAt = (row: number, column: number) => (row * 7919 + column * 104_729) % 1_000_000
const sumOf = (row: number) => NUMBERS.reduce((sum, _, column) => sum + numberAt(row, column), 0)
const FREEZE = 5_000
const SHEET = 'xl/worksheets/sheet1.xml'

function manyFormulasWithoutResults() {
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

const letTestsReadCells = (page: Page) =>
  page.addInitScript(() => {
    window.__genofficeDebugHooks = true
  })

const range = (page: Page, address: string) =>
  page.evaluateHandle(
    (address) =>
      window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet().getRange(address),
    address,
  )

const cell = async (page: Page, address: string) =>
  (await range(page, address)).evaluate((cells) => ({
    value: cells.getValue(),
    formula: cells.getFormula(),
  }))

async function typeInto(page: Page, address: string, text: string) {
  await (await range(page, address)).evaluate((cells) => void cells.activate())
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

test('Excel: ten thousand formulas do not freeze the page', async ({ page }) => {
  await letTestsReadCells(page)
  await page.addInitScript(() => {
    window.holdUps = []
    new PerformanceObserver((list) =>
      window.holdUps.push(...list.getEntries().map(({ duration }) => duration)),
    ).observe({ type: 'longtask', buffered: true })
  })
  const problems = await open(page, 'sheets', 'formulas.xlsx', manyFormulasWithoutResults())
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

  const longest = await page.evaluate(() => Math.max(...window.holdUps))
  expect(longest).toBeGreaterThan(0)
  expect(longest).toBeLessThan(FREEZE)
  expect(problems).toEqual([])
})

test('Excel: a value typed over a formula removes it, and undo brings it back', async ({
  page,
}) => {
  await letTestsReadCells(page)
  const problems = await open(page, 'sheets', 'sales.xlsx')
  await everythingLoaded(page)
  const calculated = { value: '1,670,000', formula: '=C3-D3' }
  await expect.poll(() => cell(page, 'E3')).toEqual(calculated)

  await focusGrid(page)
  await typeInto(page, 'E3', '5')
  await expect.poll(() => cell(page, 'E3')).toEqual({ value: '5', formula: '' })
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => cell(page, 'E3')).toEqual(calculated)
  expect((await savedCells(page))('E3')).toContain('<f>C3-D3</f>')
  expect(problems).toEqual([])
})
