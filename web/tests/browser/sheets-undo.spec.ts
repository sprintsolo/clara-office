import { expect, test, type Page } from '@playwright/test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { changedParts, open, sample, save } from './editor'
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

/** Browsers that run at the same time share the clipboard of the system. */
test.describe.configure({ mode: 'default' })

const NUMBERS = [...'ABCDEFGHIJKLMN']
const ROWS = 4_000
const SHARED = 300
const numberAt = (row: number, column: number) => (row * 31 + column * 7) % 1_000

const sumOf = (row: number, columns: number) =>
  NUMBERS.slice(0, columns).reduce((sum, _, at) => sum + numberAt(row, at), 0)
const total = Array.from({ length: ROWS }, (_, at) => sumOf(at + 1, 14)).reduce((a, b) => a + b)

const results: Record<string, number> = {
  P1: sumOf(1, 2),
  P2: sumOf(2, 2),
  Q1: [1, 2, 3].reduce((sum, row) => sum + numberAt(row, 0) * numberAt(row, 1), 0),
  R1: sumOf(1, 14),
}

/** Over 50,000 cells, and a formula that reads them all: the grid holds results only. */
function largeWorkbook() {
  const formula = (address: string, xml: string, result: number) =>
    `<c r="${address}">${xml}<v>${result}</v></c>`
  const formulas = (row: number) => {
    if (row > SHARED) return []
    const first = row === 1
    const shared = first ? '<f t="shared" ref="P1:P300" si="0">A1+B1</f>' : '<f t="shared" si="0"/>'
    return [
      formula(`P${row}`, shared, sumOf(row, 2)),
      ...(first ? [formula('Q1', '<f t="array" ref="Q1">SUM(A1:A3*B1:B3)</f>', results.Q1!)] : []),
      formula(`R${row}`, `<f>SUM(A${row}:N${row})</f>`, sumOf(row, 14)),
      ...(first ? [formula('S1', `<f>SUM(A1:N${ROWS})</f>`, total)] : []),
      ...(first ? [formula('T1', '<f>요약!H9+A1</f>', numberAt(1, 0))] : []),
    ]
  }
  const rows = Array.from({ length: ROWS }, (_, index) => {
    const row = index + 1
    const numbers = NUMBERS.map(
      (name, at) => `<c r="${name}${row}"><v>${numberAt(row, at)}</v></c>`,
    )
    return `<row r="${row}">${[...numbers, ...formulas(row)].join('')}</row>`
  })
  const parts = unzipSync(sample('sales.xlsx'))
  const book = strFromU8(parts['xl/workbook.xml']!)
  return Buffer.from(
    zipSync({
      ...parts,
      'xl/workbook.xml': strToU8(book.replace(/<calcPr[^>]*>/, '')),
      [SHEET]: strToU8(
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:U${ROWS}"/><sheetData>${rows.join('')}</sheetData></worksheet>`,
      ),
    }),
  )
}

const formulas = Object.keys(results)
const values = async (page: Page) =>
  Object.fromEntries(
    await Promise.all(formulas.map(async (at) => [at, (await cell(page, at)).value] as const)),
  )
const undo = (page: Page) => page.keyboard.press('ControlOrMeta+z')
const redo = (page: Page) => page.keyboard.press('ControlOrMeta+y')
const select = async (page: Page, address: string) =>
  (await range(page, address)).evaluate((cells) => void cells.activate())

async function paste(page: Page, from: string, to: string, key: 'c' | 'x', firstValue: number) {
  await expect(async () => {
    await select(page, from)
    await page.keyboard.press(`ControlOrMeta+${key}`)
    const copied = await page.evaluate(() => navigator.clipboard.readText())
    expect(copied.split(/\s/)[0]).toBe(`${firstValue}`)
  }).toPass({ timeout: 10_000 })
  await select(page, to)
  await page.keyboard.press('ControlOrMeta+v')
}

async function openLarge(page: Page) {
  await letTestsReadCells(page)
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const file = largeWorkbook()
  const problems = await open(page, 'sheets', 'large.xlsx', file)
  await everythingLoaded(page)
  await expect.poll(() => values(page), { timeout: 30_000 }).toEqual(results)
  await focusGrid(page)
  return { file, problems }
}

test('Excel: an undone edit leaves the formulas of a large workbook in the saved file', async ({
  page,
}) => {
  const { file, problems } = await openLarge(page)

  for (const address of formulas) {
    await typeInto(page, address, '5')
    await expect.poll(async () => (await cell(page, address)).value).toBe(5)
    await undo(page)
    await expect.poll(() => values(page), address).toEqual(results)
  }

  await select(page, 'P1:R2')
  await page.keyboard.press('Delete')
  await expect.poll(async () => (await cell(page, 'R1')).value).toBeNull()
  await undo(page)
  await expect.poll(() => values(page), 'deleted').toEqual(results)
  await redo(page)
  await expect.poll(async () => (await cell(page, 'R1')).value).toBeNull()
  await undo(page)
  await expect.poll(() => values(page), 'deleted again').toEqual(results)

  await paste(page, 'A1:C2', 'P1', 'c', numberAt(1, 0))
  await expect.poll(async () => (await cell(page, 'R1')).value).toBe(numberAt(1, 2))
  await undo(page)
  await expect.poll(() => values(page), 'pasted').toEqual(results)

  await paste(page, 'P1:R2', 'S10', 'x', results.P1!)
  await expect.poll(async () => (await cell(page, 'R1')).value).toBeNull()
  await undo(page)
  await expect.poll(() => values(page), 'cut').toEqual(results)

  await typeInto(page, 'A2', '100')
  await expect.poll(async () => (await cell(page, 'P2')).value).toBe(100 + numberAt(2, 1))
  await undo(page)
  await expect.poll(() => values(page), 'an input').toEqual(results)

  await typeInto(page, 'U1', '7')
  const { changed, before, after } = changedParts(file, await save(page))
  expect(changed).toEqual(['xl/workbook.xml', SHEET])
  const added = /<c r="U1".*?<\/c>/
  expect(added.exec(after(SHEET))![0]).toContain('<v>7</v>')
  expect(after(SHEET).replace(added, '')).toBe(before(SHEET))
  expect(problems).toEqual([])
})

test('Excel: what is typed again or done again after an undo is saved', async ({ page }) => {
  const { problems } = await openLarge(page)
  await typeInto(page, 'P2', '5')
  await undo(page)
  await redo(page)
  await expect.poll(async () => (await cell(page, 'P2')).value).toBe(5)

  await typeInto(page, 'R1', '5')
  await undo(page)
  await expect.poll(async () => (await cell(page, 'R1')).value).toBe(results.R1)
  await typeInto(page, 'U1', `${results.R1}`)
  await paste(page, 'U1', 'R1', 'c', results.R1!)

  await typeInto(page, 'R2', '1')
  await typeInto(page, 'R2', '2')
  await undo(page)
  await expect.poll(async () => (await cell(page, 'R2')).value).toBe(1)

  const saved = await savedCells(page)
  expect(saved('P2')).toMatch(/^<c r="P2"[^>]*><v>5<\/v><\/c>$/)
  expect(saved('R1')).toMatch(new RegExp(`^<c r="R1"[^>]*><v>${results.R1}</v></c>$`))
  expect(saved('R2')).toMatch(/^<c r="R2"[^>]*><v>1<\/v><\/c>$/)
  expect(saved('P3')).toContain('<f t="shared" si="0"/>')
  expect(problems).toEqual([])
})

test('Excel: an edit undone after a save brings the formula back into the next file', async ({
  page,
}) => {
  const { problems } = await openLarge(page)
  await typeInto(page, 'R1', '5')
  expect((await savedCells(page))('R1')).not.toContain('<f>')
  await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeDisabled()
  await expect.poll(async () => (await cell(page, 'R1')).value).toBe(5)

  await undo(page)
  await expect.poll(async () => (await cell(page, 'R1')).value).toBe(results.R1)
  await typeInto(page, 'A1', '100')
  await expect
    .poll(async () => (await cell(page, 'R1')).value)
    .toBe(results.R1! - numberAt(1, 0) + 100)
  expect((await savedCells(page))('R1')).toContain('<f>SUM(A1:N1)</f>')
  expect(problems).toEqual([])
})

test('Excel: a deleted row that is undone keeps its formulas and its values', async ({ page }) => {
  const { problems } = await openLarge(page)
  await typeInto(page, 'A4', '5')
  await typeInto(page, 'P4', '5')
  await page.evaluate(() => {
    window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet().deleteRows(3, 1)
  })
  await expect.poll(async () => (await cell(page, 'A4')).value).toBe(numberAt(5, 0))
  for (const [address, value] of [
    ['A4', 5],
    ['P4', sumOf(4, 2)],
    ['A4', numberAt(4, 0)],
  ] as const) {
    await undo(page)
    await expect.poll(async () => (await cell(page, address)).value).toBe(value)
  }

  await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeDisabled()
  await typeInto(page, 'U1', '7')
  const saved = await savedCells(page)
  expect(saved('A4')).toContain(`<v>${numberAt(4, 0)}</v>`)
  expect(saved('P4')).toContain('<f t="shared" si="0"/>')
  expect(saved('R4')).toContain('<f>SUM(A4:N4)</f>')
  expect(saved('R5')).toContain('<f>SUM(A5:N5)</f>')
  expect(problems).toEqual([])
})

test('Excel: the timed recovery copy does not count as a save of the file', async ({ page }) => {
  await page.clock.install()
  const { problems } = await openLarge(page)
  await typeInto(page, 'P1', '5')
  await expect.poll(async () => (await cell(page, 'P1')).value).toBe(5)
  await page.clock.fastForward('00:31')
  await undo(page)
  await expect.poll(async () => (await cell(page, 'P1')).value).toBe(results.P1)

  await typeInto(page, 'U1', '7')
  expect((await savedCells(page))('P1')).toContain('<f t="shared" ref="P1:P300" si="0">')
  expect(problems).toEqual([])
})

test('Excel: a value pasted over a formula that an undo brought back is saved', async ({
  page,
}) => {
  const { problems } = await openLarge(page)
  await typeInto(page, 'R1', '5')
  await save(page)
  await expect(page.getByRole('button', { name: /^저장 ?\(/ })).toBeDisabled()
  await expect.poll(async () => (await cell(page, 'R1')).value).toBe(5)
  await undo(page)
  await expect.poll(async () => (await cell(page, 'R1')).value).toBe(results.R1)

  await paste(page, 'A2', 'R1', 'c', numberAt(2, 0))
  await expect.poll(async () => (await cell(page, 'R1')).value).toBe(numberAt(2, 0))
  const saved = await savedCells(page)
  expect(saved('R1')).toContain(`<v>${numberAt(2, 0)}</v>`)
  expect(saved('R1')).not.toContain('<f>')
  expect(problems).toEqual([])
})

test('Excel: an undo after a save does not bring back a formula with an outdated reference', async ({
  page,
}) => {
  const { problems } = await openLarge(page)
  await page.evaluate(() => {
    const book = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!
    const edited = book.getActiveSheet()
    book.getSheetByName('요약')!.insertRowsBefore(0, 1)
    book.setActiveSheet(edited)
  })
  await typeInto(page, 'T1', '5')
  await expect.poll(async () => (await cell(page, 'T1')).value).toBe(5)
  expect((await savedCells(page))('T1')).toContain('<v>5</v>')
  await everythingLoaded(page)
  await undo(page)
  await expect.poll(async () => (await cell(page, 'T1')).value).toBe(numberAt(1, 0))
  const saved = await savedCells(page)
  expect(saved('T1')).toContain(`<v>${numberAt(1, 0)}</v>`)
  expect(saved('T1')).not.toContain('H9')
  expect(problems).toEqual([])
})
