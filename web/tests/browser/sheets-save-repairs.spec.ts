import type {} from '@univerjs/sheets-conditional-formatting/facade'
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

const RULES = /<((?:x14:)?conditionalFormatting)\b[^>]*>[\s\S]*?<\/\1>/g
const allRules = (sheet: string) => sheet.match(RULES)!
type Move = (letter: string, row: number, last: boolean) => string
const rulesOfMarks = (move: Move) =>
  allRules(marks).map((rule) =>
    rule.replace(
      /(sqref="|<xm:sqref>)([^"<]*)/,
      (_, before, places: string) =>
        before +
        places.replace(
          /(:?)([A-Z])(\d+)/g,
          (_, colon, letter, row) => colon + move(letter, Number(row), colon !== ''),
        ),
    ),
  )
const nextColumn = (letter: string, by = 1) => String.fromCharCode(letter.charCodeAt(0) + by)
type Change =
  | 'insertRowsBefore'
  | 'insertRowsAfter'
  | 'deleteRows'
  | 'insertColumnsBefore'
  | 'deleteColumns'
  | 'undo'
  | 'redo'
const change = (page: Page, how: Change, index = 0) =>
  page.evaluate(
    async ([how, index]) => {
      const { univerAPI } = window.__genofficeDebug!
      const sheet = () => univerAPI.getActiveWorkbook()!.getActiveSheet()
      const size = () => [sheet().getMaxRows(), sheet().getMaxColumns()].join()
      const before = size()
      if (how === 'undo' || how === 'redo') await univerAPI[how]()
      else sheet()[how](index, 1)
      if (size() === before) throw new Error(`The sheet is as large as before "${how}"`)
    },
    [how, index] as const,
  )
const addRule = (page: Page) =>
  page.evaluate(() => {
    const sheet = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet()
    const rule = sheet.newConditionalFormattingRule().whenTextContains('a')
    const places = [sheet.getRange('A2:A5').getRange()]
    sheet.addConditionalFormattingRule(rule.setBackground('#ff0000').setRanges(places).build())
  })

test.describe('Excel: rules', () => {
  for (const [what, how, index, move] of [
    [
      'a row in them',
      'insertRowsBefore',
      2,
      (letter, row) => `${letter}${row > 2 ? row + 1 : row}`,
    ],
    ['a row above them', 'insertRowsBefore', 0, (letter, row) => `${letter}${row + 1}`],
    [
      'a row above their first, which they take in',
      'insertRowsBefore',
      1,
      (letter, row) => `${letter}${row > 2 ? row + 1 : row}`,
    ],
    [
      'a row below their last, which they take in',
      'insertRowsAfter',
      39,
      (letter, row) => `${letter}${row > 2 ? row + 1 : row}`,
    ],
    ['a row less', 'deleteRows', 9, (letter, row) => `${letter}${row > 2 ? row - 1 : row}`],
    ['a column less', 'deleteColumns', 0, (letter, row) => `${nextColumn(letter, -1)}${row}`],
    [
      'a column before them',
      'insertColumnsBefore',
      0,
      (letter, row) => `${nextColumn(letter)}${row}`,
    ],
    [
      'a column at their own, which it takes in',
      'insertColumnsBefore',
      1,
      (letter, row, last) => `${letter === 'B' && !last ? 'B' : nextColumn(letter)}${row}`,
    ],
  ] satisfies [string, Change, number, Move][])
    test(`move whole with their cells after ${what}`, async ({ page }) => {
      const problemsSince = await openWorkbook(page, 'marks.xlsx')
      await change(page, how, index)
      expect(allRules(await savedSheet(page))).toEqual(rulesOfMarks(move))
      expect(problemsSince()).toEqual([])
    })

  test('stay in the file that the grid shows otherwise or not at all', async ({ page }) => {
    const rule = (row: number, limit: number) =>
      `<conditionalFormatting sqref="A2:A${row}"><cfRule type="timePeriod" priority="900" timePeriod="lastWeek"><formula>A2&lt;TODAY()-7</formula></cfRule><cfRule type="expression" priority="901"><formula>A2=$I$${limit}</formula></cfRule><cfRule type="colorScale" priority="902"><colorScale><cfvo type="min"/><cfvo type="formula" val="$I$${limit}*2"/><color rgb="FFFFFFFF"/><color rgb="FF63BE7B"/></colorScale></cfRule></conditionalFormatting>`
    const workbook = changeParts(sample('marks.xlsx'), (xml, part) =>
      part === SHEET ? xml.replace('<conditionalFormatting', `${rule(40, 9)}$&`) : xml,
    )
    await openWorkbook(page, 'marks.xlsx', workbook)
    await change(page, 'insertRowsBefore', 2)
    expect(allRules(await savedSheet(page))).toContain(rule(41, 10))
  })

  for (const [what, how, index] of [
    ['a new row', 'insertRowsBefore', 1],
    ['the deletion of a row', 'deleteRows', 9],
    ['the deletion of their last row', 'deleteRows', 39],
    ['the deletion of all cells of one', 'deleteColumns', 4],
  ] satisfies [string, Change, number][])
    test(`are as before once ${what} was undone`, async ({ page }) => {
      const problemsSince = await openWorkbook(page, 'marks.xlsx')
      await change(page, how, index)
      const [bar] = allRules(marks)
      await change(page, 'undo')
      await change(page, 'redo')
      await change(page, 'undo')
      await (await range(page, 'A2')).evaluate((cell) => void cell.setValue('new'))
      expect(allRules(await savedSheet(page))).toEqual(allRules(marks))
      await change(page, 'insertRowsBefore', 2)
      expect(allRules(await savedSheet(page))[0]).toBe(bar!.replace('B2:B40', 'B2:B41'))
      expect(problemsSince()).toEqual([])
    })

  test('are as before when a new row is undone after a save, and move when it is redone', async ({
    page,
  }) => {
    const problemsSince = await openWorkbook(page, 'marks.xlsx')
    await change(page, 'insertRowsBefore', 2)
    const moved = allRules(await savedSheet(page))
    await everythingLoaded(page)
    await change(page, 'undo')
    expect(allRules(await savedSheet(page))).toEqual(allRules(marks))
    await everythingLoaded(page)
    await change(page, 'redo')
    expect(allRules(await savedSheet(page))).toEqual(moved)
    expect(problemsSince()).toEqual([])
  })

  test('are as before when a new row is undone, redone, saved and undone again', async ({
    page,
  }) => {
    const problemsSince = await openWorkbook(page, 'marks.xlsx')
    await change(page, 'insertRowsBefore', 1)
    await change(page, 'undo')
    await change(page, 'redo')
    const moved = allRules(await savedSheet(page))
    expect(moved[0]).toContain('sqref="B2:B41"')
    await everythingLoaded(page)
    await change(page, 'undo')
    expect(allRules(await savedSheet(page))).toEqual(allRules(marks))
    await everythingLoaded(page)
    await change(page, 'redo')
    expect(allRules(await savedSheet(page))).toEqual(moved)
    expect(problemsSince()).toEqual([])
  })

  for (const [what, first, index] of [
    ['a row in them', 2, 9],
    ['their first row', 10, 9],
    ['their last row', 2, 39],
  ] as const)
    test(`are as before when the deletion of ${what} is undone after a save`, async ({ page }) => {
      const workbook = changeParts(sample('marks.xlsx'), (xml, part) =>
        part === SHEET ? xml.replace(/([B-E])2(?=:[B-E]40)/g, `$1${first}`) : xml,
      )
      const before = allRules(strFromU8(unzipSync(workbook)[SHEET]!))
      const problemsSince = await openWorkbook(page, 'marks.xlsx', workbook)
      await change(page, 'deleteRows', index)
      expect(allRules(await savedSheet(page))[0]).toContain(`sqref="B${first}:B39"`)
      await everythingLoaded(page)
      await change(page, 'undo')
      expect(allRules(await savedSheet(page))).toEqual(before)
      await everythingLoaded(page)
      await change(page, 'redo')
      expect(allRules(await savedSheet(page))[0]).toContain(`sqref="B${first}:B39"`)
      expect(problemsSince()).toEqual([])
    })

  test('do not grow when they ended just above a row that is back after a save', async ({
    page,
  }) => {
    const rule =
      '<conditionalFormatting sqref="A2:A39"><cfRule type="expression" priority="9"><formula>$C2&gt;5</formula></cfRule></conditionalFormatting>'
    const workbook = changeParts(sample('marks.xlsx'), (xml, part) =>
      part === SHEET ? xml.replace('<conditionalFormatting', `${rule}$&`) : xml,
    )
    await openWorkbook(page, 'marks.xlsx', workbook)
    await change(page, 'deleteRows', 39)
    expect(allRules(await savedSheet(page))[0]).toBe(rule)
    await everythingLoaded(page)
    await change(page, 'undo')
    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.locator('.status-msg')).toHaveText(/확장\(x14\) 조건부 서식이 있어/)
  })

  test('are not saved without the half that only the file has', async ({ page }) => {
    await openWorkbook(page, 'marks.xlsx')
    await page.evaluate(() => {
      const sheet = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!.getActiveSheet()
      const bar = sheet.getConditionalFormattingRules().find(({ rule }) => rule.type === 'dataBar')!
      const ranges = [sheet.getRange('B2:B8').getRange()]
      sheet.setConditionalFormattingRule(bar.cfId, { ...bar, ranges })
    })
    await page.keyboard.press('ControlOrMeta+s')
    await expect(page.locator('.status-msg')).toHaveText(/확장\(x14\) 조건부 서식이 있어/)
  })

  test('are saved when one is added between new rows', async ({ page }) => {
    const problemsSince = await openWorkbook(page, 'sales.xlsx')
    await change(page, 'insertRowsBefore', 1)
    await addRule(page)
    await change(page, 'insertRowsBefore', 3)
    expect(allRules(await savedSheet(page)).join()).toMatch(
      / sqref="A2:A6"><cfRule type="containsText"/,
    )
    expect(problemsSince()).toEqual([])
  })

  test('still compare each row with the next after a row less, also when it is undone', async ({
    page,
  }) => {
    const rule = (last: number) =>
      `<conditionalFormatting sqref="A2:A${last}"><cfRule type="expression" priority="9"><formula>$C2&lt;&gt;$C3</formula></cfRule></conditionalFormatting>`
    const workbook = changeParts(sample('marks.xlsx'), (xml, part) =>
      part === SHEET ? xml.replace('<conditionalFormatting', `${rule(40)}$&`) : xml,
    )
    const problemsSince = await openWorkbook(page, 'marks.xlsx', workbook)
    await change(page, 'deleteRows', 9)
    expect(allRules(await savedSheet(page))[0]).toBe(rule(39))
    await everythingLoaded(page)
    await change(page, 'undo')
    expect(allRules(await savedSheet(page))[0]).toBe(rule(40))
    await change(page, 'insertRowsBefore', 2)
    expect(allRules(await savedSheet(page))[0]).toBe(rule(41))
    await everythingLoaded(page)
    await change(page, 'undo')
    expect(allRules(await savedSheet(page))[0]).toBe(rule(40))
    expect(problemsSince()).toEqual([])
  })

  test('move with a formula rule beside them, also undone and redone', async ({ page }) => {
    const rule = (last: number, limit: number) =>
      `<conditionalFormatting sqref="A2:A${last}"><cfRule type="expression" priority="9"><formula>$C2&gt;$C$${limit}</formula></cfRule></conditionalFormatting>`
    const workbook = changeParts(sample('marks.xlsx'), (xml, part) =>
      part === SHEET ? xml.replace('<conditionalFormatting', `${rule(40, 20)}$&`) : xml,
    )
    const problemsSince = await openWorkbook(page, 'marks.xlsx', workbook)
    await change(page, 'insertRowsBefore', 5)
    await change(page, 'undo')
    await change(page, 'redo')
    expect(allRules(await savedSheet(page))[0]).toBe(rule(41, 21))
    await everythingLoaded(page)
    await change(page, 'insertRowsBefore', 1)
    expect(allRules(await savedSheet(page))[0]).toBe(rule(42, 22))
    await everythingLoaded(page)
    await change(page, 'undo')
    expect(allRules(await savedSheet(page))).toEqual([
      rule(41, 21),
      ...rulesOfMarks((letter, row) => `${letter}${row > 2 ? row + 1 : row}`),
    ])
    expect(problemsSince()).toEqual([])
  })
})
