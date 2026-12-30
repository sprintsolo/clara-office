import { expect, test, type Page } from '@playwright/test'
import {
  SAME_BY_ADDRESS,
  CALCULATED,
  formulasIn,
  KEEPS_RESULT,
  tablesAndFormulas,
} from '../table-formulas'
import { open, save } from './editor'
import { everythingLoaded, focusGrid, letTestsReadCells, range, typeInto } from './grid'

const FORMULAS = { ...CALCULATED, ...KEEPS_RESULT }
type Results = Record<string, string | number>
const results = (formulas: Record<string, { value: string | number }>): Results =>
  Object.fromEntries(Object.entries(formulas).map(([address, { value }]) => [address, value]))
const texts = (formulas: Record<string, { formula: string }>) =>
  Object.fromEntries(Object.entries(formulas).map(([address, { formula }]) => [address, formula]))

async function openTables(page: Page) {
  await letTestsReadCells(page)
  const problems = await open(page, 'sheets', 'tables.xlsx', tablesAndFormulas)
  await everythingLoaded(page)
  return problems
}
const shown = (page: Page, sheet: string, addresses: string[]): Promise<Results> =>
  page.evaluate(
    ([name, addresses]) => {
      const sheet = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getSheetByName(name)!
      return Object.fromEntries(
        addresses.map((address) => [address, sheet.getRange(address).getValue() as number]),
      )
    },
    [sheet, addresses] as const,
  )
const report = (page: Page) => shown(page, 'Report', Object.keys(FORMULAS))

test('Excel: a formula of the file that names a table follows an edit, also in the saved file', async ({
  page,
}) => {
  const problems = await openTables(page)
  const before = results(FORMULAS)
  expect(await report(page)).toEqual(before)

  await typeInto(page, 'C5', '30')
  await typeInto(page, 'I4', '80')
  await typeInto(page, 'L3', '90')
  const after = {
    ...before,
    A1: 33,
    A2: 33,
    A3: 93,
    A4: 1043,
    A7: 87,
    A8: 950,
    A11: 90,
  }
  await expect.poll(() => report(page)).toEqual(after)
  expect(await shown(page, 'Data', ['C6', 'E5', 'O2'])).toEqual({ C6: 33, E5: 900, O2: 33 })

  const saved = await save(page)
  expect(results(formulasIn(saved, 2))).toMatchObject(after)
  expect(texts(formulasIn(saved, 2))).toMatchObject(texts(FORMULAS))
  expect(formulasIn(saved, 1)).toMatchObject({
    C6: { formula: 'SUBTOTAL(109,Stock[Count])', value: 33 },
    E5: { formula: 'Stock[[#This Row],[Count]]*Stock[[#This Row],[Price]]', value: 900 },
    O2: { formula: 'SUM(Stock[Count])', value: 33 },
  })

  for (let edits = 0; edits < 3; edits += 1) await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => report(page)).toEqual(before)
  expect(problems).toEqual([])
})

type Edit = [
  method: 'insertRowsBefore' | 'deleteRows' | 'insertColumnsBefore' | 'deleteColumns',
  at: number,
  count: number,
]
const LINES: Record<string, { edit: Edit; type: string; sums: number[] }> = {
  'a column on its left was added': {
    edit: ['insertColumnsBefore', 1, 1],
    type: 'D5',
    sums: [33, 93, 15],
  },
  'the column on its left was deleted': {
    edit: ['deleteColumns', 0, 1],
    type: 'B5',
    sums: [33, 93, 15],
  },
  'its first column and the one before were deleted': {
    edit: ['deleteColumns', 0, 2],
    type: 'A5',
    sums: [33, 93, 15],
  },
  'a column inside was added': {
    edit: ['insertColumnsBefore', 2, 1],
    type: 'D5',
    sums: [33, 93, 15],
  },
  'rows above were added': { edit: ['insertRowsBefore', 0, 2], type: 'C7', sums: [33, 93, 15] },
  'rows inside were added': { edit: ['insertRowsBefore', 3, 2], type: 'C4', sums: [36, 96, 15] },
  'a row inside was deleted': { edit: ['deleteRows', 3, 1], type: 'C4', sums: [31, 71, 7] },
  'its last row and the next were deleted': {
    edit: ['deleteRows', 3, 2],
    type: 'C3',
    sums: [30, 40, 7],
  },
}
for (const [title, { edit, type, sums }] of Object.entries(LINES))
  test(`Excel: a formula finds the cells of a table after ${title}`, async ({ page }) => {
    const problems = await openTables(page)
    const read = async () =>
      Object.values(
        await shown(page, 'Report', ['A1', 'A3', 'A7', ...Object.keys(SAME_BY_ADDRESS)]),
      )

    await page.evaluate(([method, at, count]) => {
      window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet()[method](at, count)
    }, edit)
    await typeInto(page, type, '30')
    await expect.poll(read).toEqual([...sums, ...sums])

    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(read).toEqual([6, 66, 15, 6, 66, 15])
    await typeInto(page, 'C5', '30')
    await expect.poll(read).toEqual([33, 93, 15, 33, 93, 15])
    expect(problems).toEqual([])
  })

async function openTableDesign(page: Page) {
  await (await range(page, 'C4')).evaluate((cells) => void cells.activate())
  await page.getByText('테이블 디자인', { exact: true }).click()
}
test('Excel: a table with another name and fewer columns keeps its formulas', async ({ page }) => {
  const problems = await openTables(page)
  await openTableDesign(page)
  const name = page.locator('.table-name-field input')
  await name.fill('Stock_2026')
  await name.press('Enter')
  await page.getByRole('button', { name: '표 크기 조정' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('B2:D6')
  await page.getByRole('dialog').getByRole('textbox').press('Enter')
  await focusGrid(page)
  await typeInto(page, 'C5', '30')

  const after = { A1: 33, A3: 93, A4: 93 }
  await expect.poll(() => shown(page, 'Report', Object.keys(after))).toEqual(after)
  const saved = formulasIn(await save(page), 2)
  expect(saved.A1).toEqual({ formula: 'SUM(Stock_2026[Count])', value: 33 })
  expect(saved.A3).toEqual({ formula: 'SUM(Stock_2026[[Count]:[Price]])', value: 93 })
  expect(problems).toEqual([])
})
for (const [title, hide] of Object.entries({
  'its header row was hidden': (page: Page) =>
    page.getByRole('checkbox', { name: '머리글 행' }).click(),
  'it was converted to a range': (page: Page) =>
    page.getByRole('button', { name: '범위로 변환' }).click(),
}))
  test(`Excel: a formula finds the cells of a table after ${title}`, async ({ page }) => {
    const problems = await openTables(page)
    await openTableDesign(page)
    await hide(page)
    await focusGrid(page)
    await page.evaluate(() => {
      const sheet = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet()
      sheet.insertRowsBefore(4, 1)
    })
    await typeInto(page, 'C5', '20')
    await typeInto(page, 'C6', '30')

    const after = { A1: 53, A2: 53, A3: 113, C1: 53, C3: 113 }
    await expect.poll(() => shown(page, 'Report', Object.keys(after))).toEqual(after)
    expect(problems).toEqual([])
  })
