import { expect, test } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { open, sample } from './editor'
import {
  cell,
  everythingLoaded,
  focusGrid,
  letTestsReadCells,
  range,
  savedCells,
  SHEET,
  typeInto,
} from './grid'

declare global {
  interface Window {
    holdUps: number[]
  }
}

const ROWS = 10_000
const NUMBERS = [...'BCDEFGHIJKLMNOPQRS']
const numberAt = (row: number, column: number) => (row * 7919 + column * 104_729) % 1_000_000
const sumOf = (row: number) => NUMBERS.reduce((sum, _, column) => sum + numberAt(row, column), 0)
const FREEZE = 5_000
const BOOLEAN = 3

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

test('Excel: a formula of too many cells for the editor gets TRUE or FALSE from the engine', async ({
  page,
}) => {
  const rows = Array.from(
    { length: 12_000 },
    (_, index) =>
      `<row r="${index + 1}">${NUMBERS.map((name) => `<c r="${name}${index + 1}"><v>1</v></c>`).join('')}` +
      `${index === 0 ? '<c r="T1" t="b"><f>SUM(B1:S12000)&gt;216000</f><v>0</v></c>' : ''}</row>`,
  )
  await letTestsReadCells(page)
  const problems = await open(
    page,
    'sheets',
    'large.xlsx',
    Buffer.from(
      zipSync({
        ...unzipSync(sample('sales.xlsx')),
        [SHEET]: strToU8(
          `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>`,
        ),
      }),
    ),
  )
  await page.waitForFunction(() => window.__genofficeDebug?.univerAPI.getActiveWorkbook())
  const shown = async () =>
    (await range(page, 'T1')).evaluate((cells) => {
      const { v, t } = cells.getCellData() ?? {}
      return { v, t }
    })
  await expect.poll(shown, { timeout: 30_000 }).toEqual({ v: 0, t: BOOLEAN })
  await focusGrid(page)
  await typeInto(page, 'B1', '2')
  await expect.poll(shown, { timeout: 30_000 }).toEqual({ v: 1, t: BOOLEAN })
  expect((await savedCells(page))('T1')).toMatch(
    /^<c r="T1"[^>]* t="b"[^>]*><f>.*<\/f><v>1<\/v><\/c>$/,
  )
  expect(problems).toEqual([])
})
