import { expect, test, type Page } from '@playwright/test'
import { CALCULATED, formulasIn, KEPT, tablesAndFormulas } from '../table-formulas'
import { open, save } from './editor'
import { everythingLoaded, letTestsReadCells, typeInto } from './grid'

const FORMULAS = { ...CALCULATED, ...KEPT }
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
  const after = {
    ...before,
    A1: 33,
    A2: 33,
    A3: 93,
    A4: 1043,
    A7: 87,
    A8: 950,
  }
  await expect.poll(() => report(page)).toEqual(after)
  expect(await shown(page, 'Data', ['C6', 'E5', 'O2'])).toEqual({ C6: 33, E5: 900, O2: 33 })

  const saved = await save(page)
  expect(results(formulasIn(saved, 2))).toEqual(after)
  expect(texts(formulasIn(saved, 2))).toEqual(texts(FORMULAS))
  expect(formulasIn(saved, 1)).toMatchObject({
    C6: { formula: 'SUBTOTAL(109,Stock[Count])', value: 33 },
    E5: { formula: 'Stock[[#This Row],[Count]]*Stock[[#This Row],[Price]]', value: 900 },
    O2: { formula: 'SUM(Stock[Count])', value: 33 },
  })

  await page.keyboard.press('ControlOrMeta+z')
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(() => report(page)).toEqual(before)
  expect(problems).toEqual([])
})
