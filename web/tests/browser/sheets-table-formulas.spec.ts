import { expect, test, type Page } from '@playwright/test'
import type {} from '@univerjs/sheets-filter/facade'
import {
  SAME_BY_ADDRESS,
  CALCULATED,
  formulasIn,
  KEEPS_RESULT,
  ON_ANOTHER_SHEET,
  tableColumns,
  tableRefs,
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
    A12: 1043,
  }
  await expect.poll(() => report(page)).toEqual(after)
  const beside = { C6: 33, E5: 900, O2: 33, O9: 7 }
  expect(await shown(page, 'Data', Object.keys(beside))).toEqual(beside)
  const byRow = { ...results(ON_ANOTHER_SHEET), D5: 60 }
  expect(await shown(page, 'Report', Object.keys(byRow))).toEqual(byRow)

  const saved = await save(page)
  expect(results(formulasIn(saved, 2))).toMatchObject({ ...after, ...byRow })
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
const change = (page: Page, edit: Edit) =>
  page.evaluate(([method, at, count]) => {
    window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet()[method](at, count)
  }, edit)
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

    await change(page, edit)
    await typeInto(page, type, '30')
    await expect.poll(read).toEqual([...sums, ...sums])

    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(read).toEqual([6, 66, 15, 6, 66, 15])
    await typeInto(page, 'C5', '30')
    await expect.poll(read).toEqual([33, 93, 15, 33, 93, 15])
    expect(problems).toEqual([])
  })

async function openTableDesign(page: Page, cell = 'C4') {
  await (await range(page, cell)).evaluate((cells) => void cells.activate())
  await page.getByText('테이블 디자인', { exact: true }).click()
}
test('Excel: a table with another name and fewer columns keeps its formulas', async ({ page }) => {
  const problems = await openTables(page)
  await openTableDesign(page)
  await rename(page, 'Stock_2026')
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
const rename = async (page: Page, to: string) => {
  const name = page.locator('.table-name-field input')
  await name.fill(to)
  await name.press('Enter')
}
const hideHeader = (page: Page) => page.getByRole('checkbox', { name: '머리글 행' }).click()
const convertToRange = (page: Page) => page.getByRole('button', { name: '범위로 변환' }).click()
const NOT_IN_UNIVER: Record<string, ((page: Page) => Promise<void>)[]> = {
  'its header row was hidden': [hideHeader],
  'it was converted to a range': [convertToRange],
  'it got another name and its header row was hidden': [(page) => rename(page, 'New'), hideHeader],
  'it got another name and was converted to a range': [
    (page) => rename(page, 'New'),
    convertToRange,
  ],
}
for (const [title, steps] of Object.entries(NOT_IN_UNIVER))
  test(`Excel: a formula finds the cells of a table after ${title}`, async ({ page }) => {
    const problems = await openTables(page)
    await openTableDesign(page)
    for (const step of steps) await step(page)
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

const switchRow = async (page: Page, cell: string, name: '요약 행' | '머리글 행') => {
  await openTableDesign(page, cell)
  const row = page.getByRole('checkbox', { name })
  const wasOn = await row.isChecked()
  await row.click()
  await expect(row).toBeChecked({ checked: !wasOn })
}
const switchTotals = (page: Page, cell: string) => switchRow(page, cell, '요약 행')
const resizeTo = async (page: Page, cell: string, size: string) => {
  await openTableDesign(page, cell)
  await page.getByRole('button', { name: '표 크기 조정' }).click()
  await page.getByRole('dialog').getByRole('textbox').fill(size)
  await page.getByRole('dialog').getByRole('textbox').press('Enter')
}
const undoUntil = async (page: Page, cell: string, value: string) => {
  await focusGrid(page)
  await expect(async () => {
    await page.keyboard.press('ControlOrMeta+z')
    expect(await shown(page, 'Data', [cell])).toEqual({ [cell]: value })
  }).toPass()
}
const PLACES: Record<string, { steps: (page: Page) => Promise<void>; refs: string[] }> = {
  'lost its totals row and got a row above it': {
    steps: async (page) => {
      await switchTotals(page, 'C4')
      await change(page, ['insertRowsBefore', 0, 1])
    },
    refs: ['B3:E6', 'H3:J5', 'L3:M4'],
  },
  'got a totals row and a column on its left': {
    steps: async (page) => {
      await switchTotals(page, 'I3')
      await change(page, ['insertColumnsBefore', 0, 1])
    },
    refs: ['C2:F6', 'I2:K5', 'M2:N3'],
  },
  'has the filter and got a totals row and a row above it': {
    steps: async (page) => {
      await page.evaluate(() => {
        const sheet = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet()
        sheet.getFilter()?.remove()
        sheet.getRange('H2:J4').createFilter()
      })
      await switchTotals(page, 'I3')
      await change(page, ['insertRowsBefore', 0, 1])
    },
    refs: ['B3:E7', 'H3:J6', 'L3:M4'],
  },
  'hid its header row and got a row above it': {
    steps: async (page) => {
      await switchRow(page, 'C4', '머리글 행')
      await change(page, ['insertRowsBefore', 0, 1])
    },
    refs: ['B4:E7', 'H3:J5', 'L3:M4'],
  },
  'got a totals row between rows above it': {
    steps: async (page) => {
      await change(page, ['insertRowsBefore', 0, 2])
      await switchTotals(page, 'I5')
      await change(page, ['insertRowsBefore', 1, 1])
    },
    refs: ['B5:E9', 'H5:J8', 'L5:M6'],
  },
  'got a longer size, a row inside and one above, both undone': {
    steps: async (page) => {
      await resizeTo(page, 'I3', 'H2:J6')
      await focusGrid(page)
      await change(page, ['insertRowsBefore', 0, 1])
      await change(page, ['deleteRows', 5, 2])
      await page.keyboard.press('ControlOrMeta+z')
      await page.keyboard.press('ControlOrMeta+z')
    },
    refs: ['B2:E6', 'H2:J6', 'L2:M3'],
  },
  'lost an inner column and its totals row, both undone': {
    steps: async (page) => {
      await change(page, ['deleteColumns', 2, 1])
      await switchTotals(page, 'C4')
      await undoUntil(page, 'C2', 'Count')
    },
    refs: ['B2:E5', 'H2:J4', 'L2:M3'],
  },
  'lost its last column and its totals row, both undone': {
    steps: async (page) => {
      await change(page, ['deleteColumns', 4, 1])
      await switchTotals(page, 'C4')
      await undoUntil(page, 'E2', 'Amount')
    },
    refs: ['B2:E5', 'H2:J4', 'L2:M3'],
  },
  'lost its totals row and got a new one, both undone': {
    steps: async (page) => {
      await change(page, ['deleteRows', 5, 1])
      await switchTotals(page, 'C4')
      await undoUntil(page, 'B6', 'Total')
    },
    refs: ['B2:E6', 'H2:J4', 'L2:M3'],
  },
}
for (const [title, { steps, refs }] of Object.entries(PLACES))
  test(`Excel: a table that ${title} is saved in its place`, async ({ page }) => {
    const problems = await openTables(page)
    const before = await report(page)
    await steps(page)
    await focusGrid(page)
    await expect.poll(() => report(page)).toEqual(before)
    const first = await save(page)
    expect(tableRefs(first)).toEqual(refs)
    const { A10: _movesWithItsCells, ...others } = texts(FORMULAS)
    expect(texts(formulasIn(first, 2))).toMatchObject(others)

    await typeInto(page, 'A30', '1')
    await expect.poll(() => report(page)).toEqual(before)
    expect(results(formulasIn(await save(page), 2))).toMatchObject(before)
    expect(problems).toEqual([])
  })

const makeTable = async (page: Page) => {
  await page.evaluate(() => {
    const cells = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet()
    cells.getRange('P2:Q4').setValues([
      ['Day', 'Hours'],
      ['Mon', 3],
      ['Tue', 4],
    ])
    cells.getRange('P2:Q4').activate()
  })
  await page.keyboard.press('ControlOrMeta+t')
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click()
  await expect(page.getByRole('checkbox', { name: '머리글 행' })).toBeChecked()
  await focusGrid(page)
}
test('Excel: a table made here is saved in its place after rows and columns were added', async ({
  page,
}) => {
  const problems = await openTables(page)
  await makeTable(page)
  await change(page, ['insertRowsBefore', 0, 2])
  await change(page, ['insertColumnsBefore', 1, 1])
  await change(page, ['insertRowsBefore', 5, 1])
  expect(tableRefs(await save(page)).at(-1)).toBe('Q4:R7')
  expect(problems).toEqual([])
})

test('Excel: headings typed into a table made here are saved after a column was added in it', async ({
  page,
}) => {
  const problems = await openTables(page)
  await makeTable(page)
  await change(page, ['insertColumnsBefore', 16, 1])
  await typeInto(page, 'P2', 'Weekday')
  await typeInto(page, 'Q2', 'Rate')
  expect(tableColumns(await save(page)).at(-1)).toEqual(['Weekday', 'Rate', 'Hours'])
  await everythingLoaded(page)
  expect(await shown(page, 'Data', ['P2', 'Q2', 'R2'])).toEqual({
    P2: 'Weekday',
    Q2: 'Rate',
    R2: 'Hours',
  })
  expect(problems).toEqual([])
})

test('Excel: headings typed into a table with another size name its columns in the saved file', async ({
  page,
}) => {
  const problems = await openTables(page)
  await resizeTo(page, 'I3', 'H2:K6')
  await focusGrid(page)
  await typeInto(page, 'I2', 'Price ($)')
  await typeInto(page, 'J2', '수량')
  await typeInto(page, 'K2', 'Note')
  await change(page, ['insertRowsBefore', 0, 1])
  const saved = await save(page)
  expect(tableRefs(saved)[1]).toBe('H3:K7')
  expect(tableColumns(saved)[1]).toEqual(['품목', 'Price ($)', '수량', 'Note'])
  expect(formulasIn(saved, 2)).toMatchObject({
    A7: { formula: 'SUM(재고[[Price ($)]])', value: 15 },
    B8: { formula: 'SUM(재고[수량])', value: 11 },
  })
  await everythingLoaded(page)
  expect(await shown(page, 'Data', ['I3', 'J3', 'K3'])).toEqual({
    I3: 'Price ($)',
    J3: '수량',
    K3: 'Note',
  })
  expect(problems).toEqual([])
})

test('Excel: a formula follows a table that got another heading and then another size', async ({
  page,
}) => {
  const problems = await openTables(page)
  await typeInto(page, 'I2', 'Units')
  await resizeTo(page, 'I3', 'H2:J5')
  await focusGrid(page)
  await typeInto(page, 'I5', '5')
  await expect.poll(() => shown(page, 'Report', ['A7'])).toEqual({ A7: 20 })
  const saved = await save(page)
  expect(tableColumns(saved)[1]).toEqual(['품목', 'Units', 'Price ($)'])
  expect(formulasIn(saved, 2).A7).toEqual({ formula: 'SUM(재고[Units])', value: 20 })
  expect(problems).toEqual([])
})

test('Excel: a new column on the left with a heading that the table has changes no saved name', async ({
  page,
}) => {
  await openTables(page)
  await typeInto(page, 'G2', '수량')
  await resizeTo(page, 'I3', 'G2:J5')
  await focusGrid(page)
  const saved = await save(page)
  expect(tableRefs(saved)[1]).toBe('G2:J5')
  const cells = await shown(page, 'Data', ['G2', 'H2', 'I2', 'J2'])
  expect(tableColumns(saved)[1]).toEqual(Object.values(cells))
})

test('Excel: a typed heading stays when its table can not get another size', async ({ page }) => {
  await openTables(page)
  await page.evaluate(() => {
    const sheet = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet()
    sheet.getRange('H7:I7').merge()
  })
  await resizeTo(page, 'I3', 'H2:J8')
  await focusGrid(page)
  await typeInto(page, 'I2', 'Units')
  await change(page, ['insertRowsBefore', 0, 1])
  expect(tableRefs(await save(page))[1]).toBe('H3:J5')
  await everythingLoaded(page)
  await expect.poll(() => shown(page, 'Data', ['I3'])).toEqual({ I3: 'Units' })
  expect(tableColumns(await save(page))[1]).toEqual(['품목', 'Units', 'Price ($)'])
})

test('Excel: a formula still finds its table after the sheet with it was copied and the copy changed', async ({
  page,
}) => {
  const problems = await openTables(page)
  await page.evaluate(() => {
    const workbook = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!
    const copy = workbook.duplicateSheet(workbook.getSheetByName('Data')!)
    copy.insertRowsBefore(0, 1)
    copy.insertColumnsBefore(0, 1)
    workbook.setActiveSheet(workbook.getSheetByName('Data')!)
  })
  await typeInto(page, 'C5', '30')
  const after = { A1: 33, A3: 93, C1: 33, C3: 93 }
  await expect.poll(() => shown(page, 'Report', Object.keys(after))).toEqual(after)
  expect(problems).toEqual([])
})
