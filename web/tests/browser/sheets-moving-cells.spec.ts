import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import {
  changeParts,
  CHANGES,
  movingWorkbook,
  contentsInEnglish,
  withOtherPrefixes,
  words,
  type Language,
  type Letters,
} from '../moving-cells'
import { open, save } from './editor'
import { everythingLoaded, letTestsReadCells } from './grid'

type Change = (typeof CHANGES)[keyof typeof CHANGES]

async function openMoving(page: Page, workbook: ReturnType<typeof movingWorkbook>) {
  await letTestsReadCells(page)
  const problems = await open(page, 'sheets', 'moves.xlsx', workbook)
  await everythingLoaded(page)
  await page.locator('canvas[id^=univer-sheet-main-canvas]').click({ position: { x: 120, y: 450 } })
  return problems
}
const change = (
  page: Page,
  sheet: string,
  { kind, index }: { kind: Change['kind']; index: number },
) =>
  page.evaluate(
    ([name, kind, index]) => {
      const book = window.__genofficeDebug!.univerAPI.getActiveWorkbook()!
      const sheet = book.getSheetByName(name)!
      if (kind === 'insert_rows') sheet.insertRowsBefore(index, 1)
      else if (kind === 'delete_rows') sheet.deleteRows(index, 1)
      else if (kind === 'insert_cols') sheet.insertColumnsBefore(index, 1)
      else sheet.deleteColumns(index, 1)
    },
    [sheet, kind, index] as const,
  )
const values = (page: Page, sheet: string, range: string) =>
  page.evaluate(
    ([sheet, range]) =>
      window
        .__genofficeDebug!.univerAPI.getActiveWorkbook()!
        .getSheetByName(sheet)!
        .getRange(range)
        .getValues()
        .flat(),
    [sheet, range] as const,
  )
const setFirstNumber = (page: Page, sheet: string) =>
  page.evaluate(
    (sheet) =>
      void window
        .__genofficeDebug!.univerAPI.getActiveWorkbook()!
        .getSheetByName(sheet)!
        .getRange('A2')
        .setValue(110),
    sheet,
  )

const workbooks: [Language, Letters][] = [
  ['en', 'as they are'],
  ['ko', 'as they are'],
  ['ko', 'decimal'],
  ['ja', 'hexadecimal'],
]
for (const [language, letters] of workbooks) {
  const { data, sum } = words(language)
  test.describe(`Excel: a workbook in ${language} with its letters ${letters}`, () => {
    for (const [title, moved] of Object.entries(CHANGES))
      test(`keeps its formulas, names, chart and notes right after ${title}`, async ({ page }) => {
        const problems = await openMoving(page, movingWorkbook(language, letters))
        await change(page, data, moved)
        const total = Number(moved.after.sum.C1.split(' = ')[1])
        await expect.poll(() => values(page, sum, 'A1:C1')).toEqual([total, 40, total])
        expect(contentsInEnglish(await save(page), language)).toEqual(moved.after)
        expect(problems).toEqual([])
      })

    test('calculates the formulas with a name again', async ({ page }) => {
      await openMoving(page, movingWorkbook(language, letters))
      await setFirstNumber(page, data)
      await expect.poll(() => values(page, sum, 'A1:C1')).toEqual([250, 40, 250])
      const found = contentsInEnglish(await save(page), language)
      expect(found.sales).toEqual({ D2: 'SUM(Total)+A5 = 290' })
      expect(found.sum).toMatchObject({ A1: 'SUM(Sales!A2:A6) = 250', C1: 'SUM(Total) = 250' })
    })
  })
}

test('Excel: a workbook with other prefixes keeps its chart and notes right after a row deleted', async ({
  page,
}) => {
  const moved = CHANGES['a row deleted']
  await openMoving(page, withOtherPrefixes(movingWorkbook('ko', 'decimal')))
  await change(page, words('ko').data, moved)
  const saved = await save(page)
  expect(contentsInEnglish(saved, 'ko')).toEqual(moved.after)
  expect(strFromU8(unzipSync(saved)['xl/drawings/vmlDrawing1.vml']!)).toMatch(
    /^<xml(?=[^>]* xmlns:v=)(?=[^>]* xmlns:x=)/,
  )
})

const formulasWithNames = () =>
  changeParts(movingWorkbook('ko', 'decimal'), (xml, part) => {
    if (part === 'xl/workbook.xml')
      return xml.replace('</definedNames>', '<definedName name="&#304;ndirim">1</definedName>$&')
    if (!part.startsWith('xl/worksheets/')) return xml
    const cells = { D2: 'SUM(합계)', E2: '100/(SUM(합계)-130)', F2: '60/INDEX(합계,2)' }
    const formulas = Object.entries(cells).map(
      ([cell, formula]) => `<c r="${cell}"><f>${formula}</f><v>150</v></c>`,
    )
    return xml.replace(/<c r="D2".*?<\/c>/, formulas.join('')).replace(/<f>[^<]*!.*?<\/f>/g, '')
  })

test('Excel: formulas with names have their results in the file after their rows moved', async ({
  page,
}) => {
  const { data } = words('ko')
  await openMoving(page, formulasWithNames())
  await change(page, data, { kind: 'insert_rows', index: 0 })
  await change(page, data, { kind: 'delete_rows', index: 3 })
  await expect.poll(() => values(page, data, 'D3:F3')).toEqual([130, '#DIV/0!', 2])
  const { sales, names } = contentsInEnglish(await save(page), 'ko')
  expect(sales).toEqual({
    D3: 'SUM(Total) = 130',
    E3: '100/(SUM(Total)-130) = #DIV/0!',
    F3: '60/INDEX(Total,2) = 2',
  })
  expect(names).toEqual({ Total: 'Sales!$A$3:$A$6', İndirim: '1' })
})

for (const [title, kind, results] of [
  ['went', 'delete_rows', [130, '#DIV/0!', 2]],
  ['came', 'insert_rows', [150, 5, '#DIV/0!']],
] as const)
  test(`Excel: formulas with names have their results in the file after a row below them ${title}`, async ({
    page,
  }) => {
    const { data } = words('ko')
    await openMoving(page, formulasWithNames())
    await change(page, data, { kind, index: 2 })
    await expect.poll(() => values(page, data, 'D2:F2')).toEqual(results)
    const { sales } = contentsInEnglish(await save(page), 'ko')
    expect(sales).toEqual({
      D2: `SUM(Total) = ${results[0]}`,
      E2: `100/(SUM(Total)-130) = ${results[1]}`,
      F2: `60/INDEX(Total,2) = ${results[2]}`,
    })
  })

test('Excel: names for constants, formulas and other names are calculated, unclear ones keep their value', async ({
  page,
}) => {
  const { data, name, sum } = words('ko')
  const names = {
    세율: '10%',
    두배: `SUM(${data}!$A$2:$A$6)*2`,
    중첩: `SUM(두배,${name})`,
    상대: `${data}!A2`,
    미지원: `IFERROR(NOSUCHFUNCTION(${data}!$A$2),0)`,
    '売上・合計': `${data}!$A$2:$A$6`,
    '합계?': `${data}!$A$2:$A$6`,
  }
  const twice = [0, 1].map(
    (at) => `<definedName name="둘" localSheetId="${at}">${at}</definedName>`,
  )
  const cells = {
    D1: 'A1*세율',
    E1: 'SUM(두배)',
    F1: '중첩',
    G1: '상대',
    H1: '둘',
    I1: '미지원',
    J1: 'SUM(売上・合計)',
    K1: `${name}*2`,
    L1: '두배-1',
    M1: 'SUM(합계?)',
  }
  const workbook = changeParts(movingWorkbook('ko'), (xml, part) =>
    part === 'xl/workbook.xml'
      ? xml.replace(
          '</definedNames>',
          [
            ...Object.entries(names).map(
              ([name, is]) => `<definedName name="${name}">${is}</definedName>`,
            ),
            ...twice,
            '</definedNames>',
          ].join(''),
        )
      : part === 'xl/worksheets/sheet2.xml'
        ? xml.replace(
            '</row>',
            `${Object.entries(cells)
              .map(([cell, formula]) => `<c r="${cell}"><f>${formula}</f><v>7</v></c>`)
              .join('')}</row>`,
          )
        : xml,
  )
  await openMoving(page, workbook)
  await setFirstNumber(page, data)
  await expect
    .poll(() => values(page, sum, 'A1:M1'))
    .toEqual([250, 40, 250, 25, 500, 750, 7, 7, 7, 250, 7, 7, 7])
  const saved = contentsInEnglish(await save(page), 'ko').sum
  expect(Object.values(saved).map((cell) => Number(cell.split(' = ')[1]))).toEqual([
    250, 40, 250, 25, 500, 750, 7, 7, 7, 250, 7, 7, 7,
  ])
})
