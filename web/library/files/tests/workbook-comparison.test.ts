import { describe, expect, test } from 'vitest'
import { changeParts, movingWorkbook, words, type Language } from '../../../tests/moving-cells'
import {
  HEADINGS,
  headingsAndStoredValues,
  soldAndStocked,
  STORED,
  withStored,
} from '../../../tests/tables-and-charts'
import type { Edit, Place } from '../contract'
import { withPart } from './decks'
import { bytesOf, xmlOf } from './library'
import { openSession } from './session'
import { on, set, shop, workbookOf } from './workbooks'

const { edit } = openSession()

type Plant = [what: string, part: string, from: string | RegExp, to: string, places: Place[]]
const plantedIn = (part: string, from: string | RegExp, to: string) => (saved: Uint8Array) =>
  withPart(saved, part, (xml) => {
    const planted = xml.replace(from, to)
    if (planted === xml) throw new Error(`${from} is not in ${part}.`)
    return planted
  })

const SHEET1 = 'xl/worksheets/sheet1.xml'
const SHEET2 = 'xl/worksheets/sheet2.xml'
const SHEET3 = 'xl/worksheets/sheet3.xml'
const SHEET4 = 'xl/worksheets/sheet4.xml'
const WORKBOOK = 'xl/workbook.xml'
const CHART = 'xl/charts/chart1.xml'
const TABLE = 'xl/tables/table1.xml'

const workbooks: [string, Language, Buffer][] = [
  ['in English', 'en', movingWorkbook('en')],
  ['in Korean', 'ko', movingWorkbook('ko')],
  ['in Korean with character references', 'ko', movingWorkbook('ko', 'decimal')],
]
describe.each(workbooks)('a reference that did not follow a new row, %s', (_, language, source) => {
  const { data, sum } = words(language)
  const inserted = [on('insert_rows', data, { row: 3, count: 1 })]

  test('is planted in a file that is right without it', async () => {
    expect(await edit(source, inserted)).toMatchObject({ status: 'done' })
  })

  test.each<Plant>([
    ['a formula', SHEET1, 'A6</f>', 'A5</f>', [{ sheet: data, range: 'D2' }]],
    ['a formula of another sheet', SHEET2, 'A7)', 'A6)', [{ sheet: sum, range: 'A1' }]],
    ['a name', WORKBOOK, '$A$7', '$A$6', [{ part: WORKBOOK }]],
    ['the range of a chart', CHART, '$A$7', '$A$6', [{ sheet: data, range: 'F2' }]],
    ['a note', 'xl/comments1.xml', 'ref="A4"', 'ref="A3"', [{ sheet: data, range: 'A3' }]],
    [
      'the box of a note',
      'xl/drawings/vmlDrawing1.vml',
      /Row>3</,
      'Row>2<',
      [{ sheet: data, range: 'A3' }],
    ],
  ])('is found in %s', async (_, part, from, to, places) => {
    const answer = await edit(source, inserted, plantedIn(part, from, to))
    expect(answer).toMatchObject({ status: 'failed', step: 'check', places })
  })
})

const inserted = on('insert_rows', 'Sales', { row: 3, count: 1 })
const heading = set('Stock list', 'B1', 'Amount')
const inSales = (range: string): Place[] => [{ sheet: 'Sales', range }]

describe('an error is found', () => {
  test('where none is planted in no place', async () => {
    expect(await edit(soldAndStocked, [inserted, heading])).toMatchObject({ status: 'done' })
  })

  test.each<Plant>([
    ['a value that a chart stores', CHART, '<c:v>300<', '<c:v>200<', [{ part: CHART }]],
    ['a label that a chart stores', CHART, '<c:v>Mar<', '<c:v>Feb<', [{ part: CHART }]],
    [
      'the number of values that a chart stores',
      CHART,
      /ptCount val="5"/,
      'ptCount val="4"',
      [{ part: CHART }],
    ],
    ['the look of a chart', CHART, 'barDir val="col"', 'barDir val="bar"', inSales('F10')],
    ['the cells of a rule', SHEET1, 'sqref="B2:B6"', 'sqref="B2:B5"', inSales('B2')],
    ['the formula of a rule', SHEET1, '$C2*2', '$C3*2', inSales('B2')],
    ['the cells of a data validation', SHEET1, 'sqref="C2:C6"', 'sqref="C2:C5"', inSales('C2')],
    [
      'the limit of a data validation',
      SHEET1,
      '>1000</formula2>',
      '>100</formula2>',
      inSales('C2'),
    ],
    ['a link', SHEET1, '<hyperlink ref="A8"', '<hyperlink ref="A7"', inSales('A7')],
    ['a merged range', SHEET1, 'A10:B10', 'A9:B9', inSales('A9')],
    ['a row that is hidden', SHEET1, '<row r="5"', '<row r="5" hidden="1"', [{ sheet: 'Sales' }]],
    ['the author of a note', 'xl/comments1.xml', '>Kim<', '>Lee<', inSales('A3')],
    [
      'the range of a table',
      TABLE,
      /ref="A1:C4"/g,
      'ref="A1:C3"',
      [{ sheet: 'Stock list', range: 'A1' }],
    ],
    [
      'the name of a table',
      TABLE,
      'displayName="Stock"',
      'displayName="Other"',
      [{ sheet: 'Stock list', range: 'A1' }],
    ],
    [
      'the name of a column',
      TABLE,
      'name="Amount"',
      'name="Count"',
      [{ sheet: 'Stock list', range: 'B1' }],
    ],
    [
      'the name of a column in a formula',
      SHEET3,
      'Stock[Amount]',
      'Stock[Price]',
      [{ sheet: 'Report', range: 'B4' }],
    ],
    [
      'the sheet of a formula',
      SHEET3,
      'Sales!B6*2',
      "'Stock list'!B6*2",
      [{ sheet: 'Report', range: 'B3' }],
    ],
    [
      'a formula beside its value',
      SHEET3,
      '<f>MAX(',
      '<f>MIN(',
      [{ sheet: 'Report', range: 'B2' }],
    ],
  ])('in %s', async (_, part, from, to, places) => {
    const answer = await edit(soldAndStocked, [inserted, heading], plantedIn(part, from, to))
    expect(answer).toMatchObject({ status: 'failed', step: 'check', places })
  })

  test('in a formula that others share', async () => {
    const shared = changeParts(soldAndStocked, (xml, part) =>
      part === SHEET1
        ? xml
            .replace('<f>B2-C2</f>', '<f t="shared" ref="D2:D5" si="0">B2-C2</f>')
            .replace(/<f>B([345])-C\1<\/f>/g, '<f t="shared" si="0"/>')
        : xml,
    )
    const elsewhere = [set('Terms', 'B1', 'x')]
    expect(await edit(shared, elsewhere)).toMatchObject({ status: 'done' })
    expect(await edit(shared, [inserted])).toMatchObject({ status: 'done' })
    expect(await edit(shared, elsewhere, plantedIn(SHEET1, 'B2-C2', 'B2-C3'))).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: 'Sales!D2 has the formula B2-C3, and should have B2-C2.',
      places: inSales('D2'),
    })
  })
})

test('a label that stays where a chart leaves its hidden value out is found', async () => {
  const source = bytesOf(await edit(soldAndStocked, STORED['a row hidden']!.ops))
  const allLabels = plantedIn(
    CHART,
    /<c:strCache><c:ptCount val="3"\/>.*?<\/c:strCache>/s,
    /<c:strCache><c:ptCount val="4"\/>.*?<\/c:strCache>/s.exec(xmlOf(soldAndStocked, CHART))![0],
  )
  const answer = await edit(source, [set('Sales', 'B3', 250)], allLabels)
  expect(answer).toMatchObject({ status: 'failed', step: 'check', places: [{ part: CHART }] })
})

test('a formula as a heading of a table is found', async () => {
  const formula = on('set_formula', 'Stock list', { address: 'A1', formula: '="Item"' })
  expect(await edit(soldAndStocked, [formula])).toMatchObject({
    status: 'failed',
    step: 'check',
    reason: 'Stock list!A1 is a formula, and it names a column.',
    places: [{ sheet: 'Stock list', range: 'A1' }],
  })
})

test('a name of a column that goes with its cells is found', async () => {
  const source = changeParts(shop, (xml, part) =>
    part === WORKBOOK
      ? xml.replace('</definedNames>', '<definedName name="Prices">Stock[Price]</definedName>$&')
      : xml,
  )
  const gone = [on('delete_cols', 'Stock list', { column: 'C', count: 1 })]
  expect(await edit(source, gone)).toMatchObject({
    status: 'failed',
    step: 'check',
    reason: 'The name Prices has "Stock[Price]", and should have "#REF!".',
    places: [{ part: WORKBOOK }],
  })
})

describe('what was wrong before is no reason to refuse', () => {
  test.each([
    ['a heading that is not the name of its column', TABLE, 'name="Count"', 'name="Number"'],
    ['an old value in a chart', CHART, '<c:v>300<', '<c:v>299<'],
  ])('with %s', async (_, part, from, to) => {
    const source = plantedIn(part, from, to)(soldAndStocked)
    expect(await edit(source, [set('Report', 'A1', 'x')])).toMatchObject({ status: 'done' })
  })
})

describe('a new row in front of a reference to the end of the sheet', () => {
  const inFront = [on('insert_rows', 'Sales', { row: 1, count: 1 })]
  const named = (formula: string) =>
    plantedIn(
      WORKBOOK,
      '</definedNames>',
      `<definedName name="Above">${formula}</definedName></definedNames>`,
    )(shop)

  test.each([
    ['Sales!A1048576', 'Sales!A1048576'],
    ['Sales!A2:A1048576', 'Sales!A3:A1048576'],
  ])('leaves the name %s for the cells that it meant', async (formula, after) => {
    const answer = await edit(named(formula), inFront)
    expect(xmlOf(bytesOf(answer), WORKBOOK)).toContain(`name="Above">${after}<`)
  })

  test('leaves a rule as far from the cell above as it was', async () => {
    const source = plantedIn(SHEET1, '$C2*2', '$C1048576')(shop)
    const saved = bytesOf(await edit(source, inFront))
    expect(xmlOf(saved, SHEET1)).toContain('$B3&gt;$C1<')
    const other = plantedIn(SHEET1, '$C1<', '$C2<')
    expect(await edit(source, inFront, other)).toMatchObject({ status: 'failed', step: 'check' })
  })

  test('leaves the limit of a rule at the cell that it names', async () => {
    const limit =
      '<conditionalFormatting sqref="A5:A6"><cfRule type="dataBar" priority="9"><dataBar><cfvo type="formula" val="A1048576"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar></cfRule></conditionalFormatting>'
    const source = plantedIn(SHEET1, /(?=<conditionalFormatting)/, limit)(shop)
    const saved = bytesOf(await edit(source, inFront))
    expect(xmlOf(saved, SHEET1)).toContain('val="A1048576"')
    const other = plantedIn(SHEET1, 'val="A1048576"', 'val="A1"')
    expect(await edit(source, inFront, other)).toMatchObject({ status: 'failed', step: 'check' })
  })

  test('is not made for a name that has this one cell only', async () => {
    expect(await edit(named('Sales!$A$1048576'), inFront)).toMatchObject({
      status: 'failed',
      step: 'apply',
      reason: expect.stringContaining('$A$1048576'),
    })
  })
})

describe('a formula with a reference that the engine does not calculate', () => {
  const written = (formula: string) =>
    plantedIn(SHEET3, '<f>Sales!B5*2</f>', `<f>${formula}</f>`)(soldAndStocked)
  const taken = { allowStaleFormulas: true }

  test.each([
    ['SUM(Sales!B2:Sales!C5)', 'D4', 'SUM(Sales!D3:Sales!E6)'],
    ['SUM(Sales!B2:Sales!C5)', 'B1', 'SUM(Sales!#REF!)'],
    ["SUM('Stock list'!B$1:'Stock list'!C5)", 'B1', "SUM('Stock list'!B$1:'Stock list'!C3)"],
  ])('takes %s to %s', async (formula, target, after) => {
    const copy = on('copy_range', 'Report', { source: 'B3', target })
    const answer = await edit(written(formula), [copy], {}, taken)
    expect(xmlOf(bytesOf(answer), SHEET3)).toContain(`<f>${after}</f>`)
  })

  test('leaves a name of another workbook that a table of the copied sheet has too', async () => {
    const source = plantedIn(
      SHEET2,
      '</row>',
      '<c r="F1"><f>SUM([1]!Stock)</f><v>5</v></c><c r="G1"><f>ROWS(Stock)</f><v>3</v></c></row>',
    )(soldAndStocked)
    const copy = on('duplicate_sheet', 'Stock list', { name: 'Copy' })
    const saved = bytesOf(await edit(source, [copy], {}, taken))
    expect(xmlOf(saved, 'xl/worksheets/sheet5.xml')).toMatch(
      /<f>SUM\(\[1\]!Stock\)<\/f>.*<f>ROWS\(Stock_?\d\)<\/f>/s,
    )
  })
})

describe('a correct edit is no reason to refuse', () => {
  const RULE = '<cfRule type="expression" priority="1"><formula>$B2&gt;$C2*2</formula></cfRule>'
  const TITLE = /<c:title>.*?<\/c:title>/s
  test.each<[string, string, string | RegExp, string, Edit]>([
    [
      'of the limit of a rule that is a formula',
      SHEET1,
      RULE,
      '<cfRule type="dataBar" priority="1"><dataBar><cfvo type="formula" val="Sales!$C$3"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar></cfRule>',
      on('insert_rows', 'Sales', { row: 1, count: 1 }),
    ],
    [
      'of the title of a chart that was a cell',
      CHART,
      TITLE,
      '<c:title><c:tx><c:strRef><c:f>Sales!$B$1</c:f></c:strRef></c:tx></c:title>',
      { op: 'edit_chart', chartPath: CHART, title: 'New title' },
    ],
    [
      'of a sheet with a name that is no cell of it',
      WORKBOOK,
      '</definedNames>',
      '<definedName name="Twice">Sales!YTD1*2</definedName></definedNames>',
      { op: 'rename_sheet', sheet: 'Sales', name: 'Data' },
    ],
    [
      'beside a reference of a chart without a sheet',
      CHART,
      '<c:f>Sales!$B$2:$B$5</c:f>',
      '<c:f>$B$2:$B$5</c:f>',
      set('Sales', 'B3', 250),
    ],
    [
      'of the title of a chart that is the name of its series',
      CHART,
      TITLE,
      '<c:title><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/>',
      set('Sales', 'B1', 'Revenue'),
    ],
    [
      'of the title of an axis that is a cell',
      CHART,
      '<c:axPos val="l"/>',
      '<c:axPos val="l"/><c:title><c:tx><c:strRef><c:f>Sales!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Sales</c:v></c:pt></c:strCache></c:strRef></c:tx></c:title>',
      set('Sales', 'B1', 'Revenue'),
    ],
    [
      'of a newer function in lowercase',
      SHEET3,
      '<v>12</v>',
      '<v>13</v>',
      on('set_formula', 'Sales', { address: 'F1', formula: '=ifna(B2, 0)' }),
    ],
  ])('%s', async (_, part, from, to, change) => {
    const source = plantedIn(part, from, to)(soldAndStocked)
    expect(await edit(source, [change])).toMatchObject({ status: 'done' })
  })
})

describe('a sheet is not deleted while something refers to it:', () => {
  const FILTERED =
    '<c:extLst><c:ext xmlns:c15="http://schemas.microsoft.com/office/drawing/2012/chart" uri="{02D57815-91ED-43cb-92C2-25804820EDAC}"><c15:filteredBarSeries><c15:ser><c:val><c:numRef><c:extLst><c:ext uri="{02D57815-91ED-43cb-92C2-25804820EDAC}"><c15:formulaRef><c15:sqref>Terms!$A$1:$A$2</c15:sqref></c15:formulaRef></c:ext></c:extLst></c:numRef></c:val></c15:ser></c15:filteredBarSeries></c:ext></c:extLst>'
  test.each([
    ['a series that is filtered out', 'apply', CHART, '</c:barChart>', `${FILTERED}</c:barChart>`],
    [
      'a link beside the sheet',
      'check',
      'xl/worksheets/_rels/sheet1.xml.rels',
      'Target="https://example.com/jan?a=1&amp;b=2"',
      'Target="#Terms!A1"',
    ],
  ])('%s', async (_, step, part, from, to) => {
    const gone = { op: 'delete_sheet', sheet: 'Terms' }
    expect(await edit(soldAndStocked, [gone])).toMatchObject({ status: 'done' })
    expect(await edit(plantedIn(part, from, to)(soldAndStocked), [gone])).toMatchObject({
      status: 'failed',
      step,
      reason: expect.stringContaining('Terms'),
    })
  })
})

describe('what a table keeps beside its cells', () => {
  const COLUMN =
    '<tableColumn id="3" name="Price"><calculatedColumnFormula>B2*Terms!$A$1</calculatedColumnFormula><totalsRowFormula>SUM(Terms!$A$1:$A$3)</totalsRowFormula></tableColumn>'
  const source = plantedIn(TABLE, '<tableColumn id="3" name="Price"/>', COLUMN)(soldAndStocked)
  const above = on('insert_rows', 'Terms', { row: 1, count: 1 })

  test.each<[string, Edit]>([
    ['another sheet moves', above],
    ['the table moves', on('insert_rows', 'Stock list', { row: 1, count: 2 })],
    ['its first row goes', on('delete_rows', 'Stock list', { row: 2, count: 1 })],
    ['its columns move', on('insert_cols', 'Stock list', { column: 'A', count: 1 })],
    ['a sheet gets another name', { op: 'rename_sheet', sheet: 'Terms', name: 'All terms' }],
  ])('follows when %s', async (_, each) => {
    expect(await edit(source, [each])).toMatchObject({ status: 'done' })
  })

  test.each([
    ['the formula for new rows', '!$A$2</cal', '!$A$1</cal'],
    ['the formula of the totals', '$A$2:$A$4', '$A$1:$A$3'],
  ])('is found when %s stays behind', async (_, from, to) => {
    const answer = await edit(source, [above], plantedIn(TABLE, from, to))
    expect(answer).toMatchObject({
      status: 'failed',
      step: 'check',
      places: [{ sheet: 'Stock list', range: 'A1' }],
    })
  })
})

describe('a filter over the cells of a table is the filter of the table', () => {
  const filter = on('set_filter', 'Stock list', { range: 'A1:C4' })
  const NONE = '<autoFilter ref="A1:C4"/>'
  const PENS =
    '<autoFilter ref="A1:C4"><filterColumn colId="0"><filters><filter val="Pen"/></filters></filterColumn></autoFilter>'

  test('that had none', async () => {
    const source = plantedIn(TABLE, NONE, '')(soldAndStocked)
    const answer = await edit(source, [filter])
    expect(xmlOf(bytesOf(answer), TABLE)).toContain(NONE)
    expect(xmlOf(bytesOf(answer), SHEET2)).not.toContain('autoFilter')
    const without = plantedIn(TABLE, NONE, '')
    expect(await edit(source, [filter], without)).toMatchObject({ status: 'failed', step: 'check' })
  })

  test('that had one, whose rows are shown again', async () => {
    const hidden = plantedIn(SHEET2, /<row r="([34])"/g, '<row r="$1" hidden="1"')(soldAndStocked)
    const source = plantedIn(TABLE, NONE, PENS)(hidden)
    const saved = bytesOf(await edit(source, [filter]))
    expect(xmlOf(saved, TABLE)).toContain(NONE)
    expect(xmlOf(saved, SHEET2)).not.toContain('hidden')
    const old = plantedIn(TABLE, NONE, PENS)
    expect(await edit(source, [filter], old)).toMatchObject({ status: 'failed', step: 'check' })
  })

  test('and leaves rows hidden that were hidden by hand', async () => {
    const source = plantedIn(SHEET2, '<row r="3"', '<row r="3" hidden="1"')(soldAndStocked)
    const saved = bytesOf(await edit(source, [filter]))
    expect(xmlOf(saved, SHEET2)).toContain('<row r="3" hidden="1"')
  })

  test('and shows all rows that the older one hid, also behind the cells of the edit', async () => {
    const hidden = plantedIn(SHEET2, '<row r="4"', '<row r="4" hidden="1"')(soldAndStocked)
    const source = plantedIn(TABLE, NONE, PENS)(hidden)
    const part = on('set_filter', 'Stock list', { range: 'A1:C2' })
    const saved = bytesOf(await edit(source, [part]))
    expect(xmlOf(saved, TABLE)).toContain(NONE)
    expect(xmlOf(saved, SHEET2)).not.toContain('hidden')
    const behind = plantedIn(SHEET2, '<row r="4"', '<row r="4" hidden="1"')
    expect(await edit(source, [part], behind)).toMatchObject({ status: 'failed', step: 'check' })
  })

  test('and leaves its totals hidden, which no filter hides', async () => {
    const hidden = plantedIn(SHEET2, '<row r="4"', '<row r="4" hidden="1"')(soldAndStocked)
    const withTotals = plantedIn(TABLE, ' ref="A1:C4"', ' ref="A1:C4" totalsRowCount="1"')(hidden)
    const source = plantedIn(TABLE, NONE, PENS.replace('A1:C4', 'A1:C3'))(withTotals)
    const saved = bytesOf(await edit(source, [filter]))
    expect(xmlOf(saved, SHEET2)).toContain('<row r="4" hidden="1"')
  })

  test('and leaves the rows alone that the filter of a table beside it hides', async () => {
    const hidden = plantedIn(SHEET2, '<row r="3"', '<row r="3" hidden="1"')(soldAndStocked)
    const source = plantedIn(TABLE, NONE, PENS)(hidden)
    const beside = on('set_filter', 'Stock list', { range: 'E1:E4' })
    const saved = bytesOf(await edit(source, [beside]))
    expect(xmlOf(saved, TABLE)).toContain(PENS)
    expect(xmlOf(saved, SHEET2)).toContain('<row r="3" hidden="1"')
  })

  test('which has no place in a table without headings', async () => {
    const source = plantedIn(
      TABLE,
      NONE,
      '',
    )(plantedIn(TABLE, ' ref="A1:C4"', ' ref="A1:C4" headerRowCount="0"')(soldAndStocked))
    expect(await edit(source, [filter])).toMatchObject({ status: 'failed', step: 'check' })
  })
})

describe('the filter of a sheet', () => {
  const HIDDEN = '<row r="3" hidden="1"'
  const filteredBy = (criteria: string) =>
    plantedIn(
      SHEET1,
      '<row r="3"',
      HIDDEN,
    )(
      workbookOf({
        sheets: [
          {
            name: 'Data',
            cells: { A1: 'Item', A2: 9, A3: 2, A4: 3 },
            after: `<autoFilter ref="A1:A4">${criteria}</autoFilter>`,
          },
        ],
      }),
    )
  const top = filteredBy('<filterColumn colId="0"><top10 val="1"/></filterColumn>')
  const filter = (range: string) => on('set_filter', 'Data', { range })

  test('leaves a row hidden that was hidden by hand when it goes', async () => {
    const saved = bytesOf(await edit(filteredBy(''), [on('clear_filter', 'Data', {})]))
    expect(xmlOf(saved, SHEET1)).not.toContain('autoFilter')
    expect(xmlOf(saved, SHEET1)).toContain(HIDDEN)
  })

  test.each(['A1:A4', 'A1:A2', 'C1:C2'])(
    'shows the rows that an older one of any kind hid when %s gets one',
    async (range) => {
      const saved = bytesOf(await edit(top, [filter(range)]))
      expect(xmlOf(saved, SHEET1)).toContain(`<autoFilter ref="${range}"/>`)
      expect(xmlOf(saved, SHEET1)).not.toContain('hidden')
      const behind = plantedIn(SHEET1, '<row r="3"', HIDDEN)
      if (range !== 'A1:A4')
        expect(await edit(top, [filter(range)], behind)).toMatchObject({ status: 'failed' })
    },
  )
})

const cells = (sheet: string, given: Record<string, unknown>): Edit[] =>
  Object.entries(given).map(([address, value]) => set(sheet, address, value))

describe('a heading of a table', () => {
  test.each(Object.entries(HEADINGS))('is the name of its column after %s', async (_, each) => {
    const saved = bytesOf(await edit(soldAndStocked, cells('Stock list', each.cells)))
    const { headings, columns, formulas, values } = headingsAndStoredValues(saved)
    expect({ headings, formulas }).toEqual(each.after)
    expect(columns).toEqual(headings)
    expect(values).toEqual([21, 58])
  })

  test('is a text, also for the formulas and charts that took it for a number', async () => {
    const number = plantedIn(
      SHEET2,
      '</row>',
      '<c r="F1"><v>123</v></c><c r="G1"><f>SUM(F1:F2)</f><v>133</v></c></row>',
    )(soldAndStocked)
    const below = plantedIn(SHEET2, /(<row r="2".*?)<\/row>/s, '$1<c r="F2"><v>10</v></c></row>')
    const source = plantedIn(
      CHART,
      /Sales!\$B\$2:\$B\$5(.*?)<c:ptCount.*?(?=<\/c:numCache>)/s,
      `'Stock list'!$F$$1:$F$$2$1<c:ptCount val="2"/><c:pt idx="0"><c:v>123</c:v></c:pt><c:pt idx="1"><c:v>10</c:v></c:pt>`,
    )(below(number))
    const table = on('add_table', 'Stock list', { range: 'F1:F2', name: 'Numbers' })
    const saved = bytesOf(await edit(source, [table]))
    expect(xmlOf(saved, SHEET2)).toMatch(/<f>SUM\(F1:F2\)<\/f><v>10<\/v>/)
    expect(headingsAndStoredValues(saved).stored).toEqual(
      withStored({ numbers: [2, { 0: '0', 1: '10' }] }),
    )
  })

  test('of a new table stays in its place in a sheet that gives no places', async () => {
    const rows =
      '<sheetData><row><c t="inlineStr"><is><t>Two\nlines</t></is></c><c><v>2024</v></c></row><row><c><v>1</v></c><c><v>2</v></c></row></sheetData>'
    const source = plantedIn(SHEET4, /<sheetData>.*<\/sheetData>/s, rows)(soldAndStocked)
    const table = on('add_table', 'Terms', { range: 'A1:B2', name: 'Added' })
    const saved = bytesOf(await edit(source, [table]))
    expect(xmlOf(saved, 'xl/tables/table2.xml')).toMatch(/name="Two_x000a_lines".*name="2024"/s)
    expect(xmlOf(saved, SHEET4).match(/\sr="[A-Z]*\d+"/g)).toEqual(
      ['1', 'A1', 'B1', '2', 'A2', 'B2'].map((place) => ` r="${place}"`),
    )
  })
})

describe('a chart stores what its cells show', () => {
  test.each(Object.entries(STORED))('after %s', async (_, { ops, after }) => {
    const saved = bytesOf(await edit(soldAndStocked, ops))
    expect(headingsAndStoredValues(saved).stored).toEqual(withStored(after))
  })

  test.each<[string, Edit]>([
    ['a number deleted', set('Sales', 'B3', 200)],
    ['a row hidden', on('set_rows_hidden', 'Sales', { row: 4, count: 1, hidden: false })],
  ])('after %s and put back', async (title, back) => {
    const saved = bytesOf(await edit(soldAndStocked, STORED[title]!.ops))
    const answer = await edit(saved, [back])
    expect(headingsAndStoredValues(bytesOf(answer)).stored).toEqual(withStored({}))
  })

  test('with labels that are numbers, as they look', async () => {
    const source = plantedIn(
      CHART,
      /\$A\$2:\$A\$5<\/c:f><c:strCache>.*?<\/c:strCache>/s,
      '$B$7:$D$7</c:f><c:strCache><c:ptCount val="3"/><c:pt idx="0"><c:v>1 000</c:v></c:pt><c:pt idx="1"><c:v>620</c:v></c:pt><c:pt idx="2"><c:v>380</c:v></c:pt></c:strCache>',
    )(soldAndStocked)
    const answer = await edit(source, [set('Sales', 'C5', 1350)])
    expect(headingsAndStoredValues(bytesOf(answer)).stored).toEqual(
      withStored({ labels: [3, { 0: '1 000', 1: '1,620.00', 2: '-620.00' }] }),
    )
  })

  test('with labels that got another look', async () => {
    const source = plantedIn(
      CHART,
      /\$A\$2:\$A\$5<\/c:f><c:strCache>.*?<\/c:strCache>/s,
      '$C$2:$C$3</c:f><c:strCache><c:ptCount val="2"/><c:pt idx="0"><c:v>60</c:v></c:pt><c:pt idx="1"><c:v>90</c:v></c:pt></c:strCache>',
    )(soldAndStocked)
    const look = on('format_range', 'Sales', { range: 'C2:C5', format: { numberFormat: '0.0' } })
    expect(headingsAndStoredValues(bytesOf(await edit(source, [look]))).stored).toEqual(
      withStored({ labels: [2, { 0: '60.0', 1: '90.0' }] }),
    )
  })

  test('beside a formula that has no result in the file', async () => {
    const inD = plantedIn(CHART, '$B$2:$B$5', '$D$2:$D$5')(soldAndStocked)
    const source = plantedIn(SHEET1, '<f>B2-C2</f><v>40</v>', '<f>B2-C2</f>')(inD)
    const answer = await edit(source, [set('Sales', 'B4', 350)])
    expect(headingsAndStoredValues(bytesOf(answer)).stored).toEqual(
      withStored({ numbers: [4, { 0: '100', 1: '110', 2: '230', 3: '50' }] }),
    )
  })

  test('for a series that is filtered out', async () => {
    const source = plantedIn(
      CHART,
      /<c:f>(Sales!\$B\$2:\$B\$5)<\/c:f>/,
      '<c:extLst><c:ext xmlns:c15="http://schemas.microsoft.com/office/drawing/2012/chart" uri="{02D57815-91ED-43cb-92C2-25804820EDAC}"><c15:formulaRef><c15:sqref>$1</c15:sqref></c15:formulaRef></c:ext></c:extLst>',
    )(soldAndStocked)
    const [ops, after] = [STORED['another number']!.ops, STORED['another number']!.after]
    expect(headingsAndStoredValues(bytesOf(await edit(source, ops))).stored).toEqual(
      withStored(after),
    )
    const old = plantedIn(CHART, '<c:v>250<', '<c:v>200<')
    expect(await edit(source, ops, old)).toMatchObject({ status: 'failed', step: 'check' })
  })

  test('beside a reference that stores nothing', async () => {
    const source = plantedIn(
      CHART,
      /(?<=\$A\$5<\/c:f>)<c:strCache>.*?<\/c:strCache>/s,
      '<c:strCache/>',
    )(soldAndStocked)
    const { ops, after } = STORED['another number']!
    const [name, , numbers] = withStored(after)
    expect(headingsAndStoredValues(bytesOf(await edit(source, ops))).stored).toEqual([
      name,
      numbers,
    ])
  })

  test('in labels of two levels', async () => {
    const level = (labels: string[]) =>
      `<c:lvl>${labels.map((label, at) => `<c:pt idx="${at}"><c:v>${label}</c:v></c:pt>`).join('')}</c:lvl>`
    const source = plantedIn(
      CHART,
      /<c:strRef><c:f>Sales!\$A\$2:\$A\$5<\/c:f><c:strCache>.*?<\/c:strCache><\/c:strRef>/s,
      `<c:multiLvlStrRef><c:f>Sales!$A$2:$B$5</c:f><c:multiLvlStrCache><c:ptCount val="4"/>${level(['100', '200', '300', '400'])}${level(['Jan', 'Feb', 'Mar', 'Apr'])}</c:multiLvlStrCache></c:multiLvlStrRef>`,
    )(soldAndStocked)
    const hidden = on('set_cols_hidden', 'Sales', { column: 'A', count: 1, hidden: true })
    const saved = bytesOf(await edit(source, [set('Sales', 'A2', 'First'), hidden]))
    expect(xmlOf(saved, CHART)).toContain(level(['First', 'Feb', 'Mar', 'Apr']))
  })

  test.each([
    ['as money', 'numFmtId="44"', '45700', ' $45,700.00 '],
    ['as a date', 'numFmtId="31"', '45700', '2025/2/12'],
  ])('with labels in a format without a text in the file, %s', async (_, format, value, label) => {
    const styled = plantedIn(
      'xl/styles.xml',
      /numFmtId="164"(?= fontId)/,
      format,
    )(plantedIn(SHEET1, '<c r="C2">', '<c r="C2" s="2">')(soldAndStocked))
    const source = plantedIn(
      CHART,
      /\$A\$2:\$A\$5<\/c:f><c:strCache>.*?<\/c:strCache>/s,
      '$C$2:$C$2</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>60</c:v></c:pt></c:strCache>',
    )(styled)
    const answer = await edit(source, [set('Sales', 'C2', Number(value))])
    expect(headingsAndStoredValues(bytesOf(answer)).stored).toEqual(
      withStored({ labels: [1, { 0: label }] }),
    )
  })

  test('with labels that are lengths of time in a workbook that counts from 1904', async () => {
    const LENGTH = '<numFmts count="1"><numFmt numFmtId="164" formatCode="[h]:mm"/>'
    const from1904 = plantedIn(WORKBOOK, '<bookViews>', '<workbookPr date1904="1"/><bookViews>')
    const looks = plantedIn('xl/styles.xml', /<numFmts count="1"><numFmt [^>]*>/, LENGTH)
    const cells = plantedIn(SHEET1, '<row r="3">', '<row r="3"><c r="H3" s="2"><v>0.5</v></c>')
    const labels = plantedIn(
      CHART,
      /\$A\$2:\$A\$5<\/c:f><c:strCache>.*?<\/c:strCache>/s,
      '$H$3:$H$3</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>12:00</c:v></c:pt></c:strCache>',
    )
    const source = labels(cells(looks(from1904(soldAndStocked))))
    const answer = await edit(source, [set('Sales', 'H3', 1.5)])
    expect(headingsAndStoredValues(bytesOf(answer)).stored).toEqual(
      withStored({ labels: [1, { 0: '36:00' }] }),
    )
  })

  test('with labels that a hidden row still had, after a row comes in', async () => {
    const hidden = plantedIn(SHEET1, '<row r="4">', '<row r="4" hidden="1">')(soldAndStocked)
    const source = plantedIn(
      CHART,
      /\$A\$2:\$A\$5<\/c:f><c:strCache>.*?<\/c:strCache>/s,
      `$C$2:$C$5</c:f><c:strCache><c:ptCount val="4"/>${['60.0', '90.0', '120.0', '350.0'].map((label, at) => `<c:pt idx="${at}"><c:v>${label}</c:v></c:pt>`).join('')}</c:strCache>`,
    )(hidden)
    const answer = await edit(source, [on('insert_rows', 'Sales', { row: 3, count: 1 })])
    const [, labels] = headingsAndStoredValues(bytesOf(answer)).stored
    expect(labels).toEqual([4, { 0: '60', 2: '90', 3: '350' }])
  })

  test('when it is new and leaves a hidden row out before an empty cell', async () => {
    const hidden = plantedIn(SHEET1, '<row r="2">', '<row r="2" hidden="1">')(soldAndStocked)
    const source = plantedIn(SHEET1, '<c r="B3"><v>200</v></c>', '')(hidden)
    const chart = on('add_chart', 'Sales', { dataRange: 'A1:B4', chartType: 'column' })
    const { storedIn } = headingsAndStoredValues(bytesOf(await edit(source, [chart])))
    expect(storedIn('xl/charts/chart2.xml').slice(-2)).toEqual([
      [2, { 0: 'Feb', 1: 'Mar' }],
      [2, { 1: '300' }],
    ])
  })

  test('as before in the copy of a sheet', async () => {
    const source = plantedIn(CHART, '<c:v>Jan<', '<c:v>January<')(soldAndStocked)
    const copy = on('duplicate_sheet', 'Sales', { name: 'Copy' })
    const { stored, storedIn } = headingsAndStoredValues(bytesOf(await edit(source, [copy])))
    expect(storedIn('xl/charts/chart2.xml')).toEqual(stored)
  })

  test('that were calculated again', async () => {
    const source = plantedIn(CHART, /Sales!\$B\$2:\$B\$5/, 'Report!$B$2:$B$5')(soldAndStocked)
    const answer = await edit(source, [set('Sales', 'B5', 500)])
    expect(headingsAndStoredValues(bytesOf(answer)).stored).toEqual(
      withStored({ numbers: [4, { 0: '500', 1: '1000', 2: '21', 3: '9' }] }),
    )
  })
})
