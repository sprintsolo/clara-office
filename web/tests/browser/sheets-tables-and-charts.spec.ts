import { expect, test, type Page } from '@playwright/test'
import {
  HEADINGS,
  headingsAndStoredValues,
  soldAndStocked,
  STORED,
  withStored,
} from '../tables-and-charts'
import { open, save } from './editor'
import { everythingLoaded, letTestsReadCells } from './grid'

type Op = (typeof STORED)[string]['ops'][number]

async function openSold(page: Page) {
  await letTestsReadCells(page)
  const problems = await open(page, 'sheets', 'sold.xlsx', soldAndStocked)
  await everythingLoaded(page)
  return problems
}
const change = (page: Page, ops: readonly Op[]) =>
  page.evaluate((ops) => {
    const book = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!
    for (const { op, sheet: name, address, value, row } of ops) {
      const sheet = book.getSheetByName(name)!
      const at = Number(row) - 1
      if (op === 'insert_rows') sheet.insertRowsBefore(at, 1)
      else if (op === 'delete_rows') sheet.deleteRows(at, 1)
      else if (op === 'set_rows_hidden') sheet.hideRows(at, 1)
      else {
        const cell = sheet.getRange(address as string)
        if (value === null) cell.clearContent()
        else cell.setValue(value as string | number)
      }
    }
  }, ops)
const shown = (page: Page, sheet: string, address: string) =>
  page.evaluate(
    ([sheet, address]) =>
      window
        .__genofficeDebug!.univerAPI.getActiveWorkbook()!
        .getSheetByName(sheet)!
        .getRange(address)
        .getValue(),
    [sheet, address] as const,
  )

for (const [title, { cells, after }] of Object.entries(HEADINGS))
  test(`Excel: a heading of a table is the name of its column after ${title}`, async ({ page }) => {
    const problems = await openSold(page)
    await change(
      page,
      Object.entries(cells).map(([address, value]) => ({
        op: 'set_cell',
        sheet: 'Stock list',
        address,
        value,
      })),
    )
    const { headings, columns, formulas, values } = headingsAndStoredValues(await save(page))
    expect({ headings, formulas }).toEqual(after)
    expect(columns).toEqual(headings)
    expect(values).toEqual([21, 58])
    await expect.poll(() => shown(page, 'Report', 'B4')).toBe(21)
    expect(problems).toEqual([])
  })

for (const [title, { ops, after }] of Object.entries(STORED))
  test(`Excel: a chart stores what its cells show after ${title}`, async ({ page }) => {
    const problems = await openSold(page)
    await change(page, ops)
    expect(headingsAndStoredValues(await save(page)).stored).toEqual(withStored(after))
    expect(problems).toEqual([])
  })
