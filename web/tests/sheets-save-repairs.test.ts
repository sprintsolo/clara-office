import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { applyDvRules } from '../../packages/xlsx-gateway/src/gateway/xlsx-dv'
import { typed, withParts } from '../library/files/tests/parts'
import { PIXEL } from '../library/files/tests/workbooks'
import { placesOf, putPackage } from './cli-package'
import { changeParts } from './moving-cells'
import { soldAndStocked } from './tables-and-charts'

const dir = mkdtempSync(join(tmpdir(), 'clara-office-repairs-'))
const bundle = join(dir, 'package')
beforeAll(() => {
  putPackage(bundle)
  writeFileSync(join(dir, 'pixel.png'), Buffer.from(PIXEL, 'base64'))
})
afterAll(() => rmSync(dir, { recursive: true }))

let files = 0
async function apply(workbook: Uint8Array, ops: readonly object[]) {
  const [source, list, target] = [`${++files}.xlsx`, `${files}.json`, `${files}-out.xlsx`]
  writeFileSync(join(dir, source), workbook)
  writeFileSync(join(dir, list), JSON.stringify(ops))
  const command = ['sheet', 'apply', source, '--ops', list, '--out', target, '--json']
  const answer = await new Promise<{ status: string; message?: string }>((resolve) =>
    execFile(
      process.execPath,
      [join(bundle, 'clara-office.cjs'), ...command],
      { cwd: dir, env: { PATH: process.env.PATH, ...placesOf(dir, tmpdir()) } },
      (_, stdout) => resolve(JSON.parse(stdout)),
    ),
  )
  return { answer, saved: () => readFileSync(join(dir, target)) }
}
async function applied(workbook: Uint8Array, ops: readonly object[]) {
  const { answer, saved } = await apply(workbook, ops)
  expect(answer, answer.message).toMatchObject({ status: 'ok' })
  const parts = unzipSync(saved())
  return (name: string) => strFromU8(parts[name]!)
}
const planted = (part: string, from: string, to: string) => (workbook: Uint8Array) =>
  changeParts(workbook, (xml, name) => {
    if (name !== part) return xml
    expect(xml).toContain(from)
    return xml.replace(from, () => to)
  })
const found = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].map(([, text]) => text)

const marks = readFileSync(new URL('samples/marks.xlsx', import.meta.url))
const MARKS = 'xl/worksheets/sheet1.xml'
const [REPORT, TERMS] = ['xl/worksheets/sheet3.xml', 'xl/worksheets/sheet4.xml']
const [CHART, TABLE] = ['xl/charts/chart1.xml', 'xl/tables/table1.xml']

describe('on a sheet with data bars of the newer kind', () => {
  const ORDER =
    'sheetPr dimension sheetViews sheetFormatPr cols sheetData sheetCalcPr sheetProtection protectedRanges scenarios autoFilter sortState dataConsolidate customSheetViews mergeCells phoneticPr conditionalFormatting dataValidations hyperlinks printOptions pageMargins pageSetup headerFooter rowBreaks colBreaks customProperties cellWatches ignoredErrors smartTags drawing legacyDrawing legacyDrawingHF picture oleObjects controls webPublishItems tableParts extLst'.split(
      ' ',
    )
  function childrenOf(worksheet: string) {
    const children: string[] = []
    let depth = -1
    for (const [, end, name, alone] of worksheet.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
      if (end) depth -= 1
      else if (depth === 0) children.push(name!)
      if (!end && !alone) depth += 1
    }
    return children
  }
  const list = { kind: 'list', values: ['a', 'b'] }
  test.concurrent.each<[string, string, object]>([
    ['a link', 'hyperlinks', { op: 'set_hyperlink', address: 'A2', target: 'https://example.com' }],
    [
      'a data validation',
      'dataValidations',
      { op: 'set_data_validation', range: 'A2:A5', validation: list },
    ],
    ['a note', 'legacyDrawing', { op: 'set_note', address: 'A3', text: 'hello' }],
    ['a chart', 'drawing', { op: 'add_chart', chartType: 'line', dataRange: 'A1:B5' }],
    ['a picture', 'drawing', { op: 'add_image', path: join(dir, 'pixel.png'), anchorCell: 'J2' }],
    ['a shape', 'drawing', { op: 'add_shape', shapeType: 'rect', anchorCell: 'J2' }],
    ['a page setup', 'printOptions', { op: 'set_page_setup', printGridlines: true }],
  ])('%s gets its own place', async (_, element, op) => {
    for (const [sheet, part] of [
      ['Marks', MARKS],
      ['Wide', 'xl/worksheets/sheet2.xml'],
    ] as const) {
      const after = (await applied(marks, [{ ...op, sheet }]))(part)
      const children = childrenOf(after)
      expect(children).toContain(element)
      expect(children).toEqual(
        [...children].sort((one, other) => ORDER.indexOf(one) - ORDER.indexOf(other)),
      )
      const rules = /<conditionalFormatting[\s\S]*<\/conditionalFormatting>/
      const before = strFromU8(unzipSync(marks)[part]!)
      expect(rules.exec(after)![0]).toBe(rules.exec(before)![0])
    }
  })

  describe('without a list of extensions of its own', () => {
    const source = changeParts(marks, (xml, name) =>
      name === MARKS
        ? xml.replace(/<extLst>(?:(?!<extLst>)[\s\S])*<\/extLst>(?=<\/worksheet>)/, '')
        : xml,
    )
    const before = strFromU8(unzipSync(source)[MARKS]!)
    const isBehindTheRules = (after: string) => {
      expect(childrenOf(before)).not.toContain('extLst')
      expect(childrenOf(after)).toEqual([...childrenOf(before), 'extLst'])
      expect(after.slice(0, after.lastIndexOf('<extLst>'))).toBe(
        before.slice(0, before.lastIndexOf('</worksheet>')),
      )
    }
    test('a sparkline gets one', async () => {
      const line = { op: 'add_sparkline', type: 'line', dataRange: 'B2:C2', targetCell: 'J2' }
      isBehindTheRules((await applied(source, [{ ...line, sheet: 'Marks' }]))(MARKS))
    })
    test('a choice list with the cells of another sheet gets one', () => {
      const ranges = [{ startRow: 1, endRow: 4, startColumn: 0, endColumn: 0 }]
      const rule = { type: 'list', formula1: '=Wide!$A$1:$A$3' }
      isBehindTheRules(applyDvRules(before, [{ ranges, rule }]))
    })
  })
})

describe('a page break stays at its line', () => {
  const workbook = planted(
    TERMS,
    '</worksheet>',
    '<rowBreaks count="1" manualBreakCount="1"><brk id="20" max="16383" man="1"/></rowBreaks><colBreaks count="2" manualBreakCount="1"><brk id="3" max="1048575" man="1"/><brk id="9" max="1048575"/></colBreaks></worksheet>',
  )(soldAndStocked)
  const rows = (op: string, row: number, count = 1) => ({ op, sheet: 'Terms', row, count })
  const columns = (op: string, column: string) => ({ op, sheet: 'Terms', column, count: 1 })
  test.concurrent.each<[string, object, string[], string[]]>([
    ['a row inserted above it', rows('insert_rows', 2, 3), ['23'], ['3', '9']],
    ['a row inserted right at it', rows('insert_rows', 21), ['21'], ['3', '9']],
    ['a row inserted below it', rows('insert_rows', 22), ['20'], ['3', '9']],
    ['a row deleted above it', rows('delete_rows', 4), ['19'], ['3', '9']],
    ['its row deleted', rows('delete_rows', 21), [], ['3', '9']],
    ['a column inserted before it', columns('insert_cols', 'B'), ['20'], ['4', '10']],
    ['its column deleted', columns('delete_cols', 'D'), ['20'], ['8']],
  ])('after %s', async (_, op, rowBreaks, columnBreaks) => {
    const sheet = (await applied(workbook, [op]))(TERMS)
    const breaks = (tag: string) =>
      found(new RegExp(`<${tag}[\\s\\S]*</${tag}>`).exec(sheet)?.[0] ?? '', /<brk id="(\d+)"/g)
    expect({ rows: breaks('rowBreaks'), columns: breaks('colBreaks') }).toEqual({
      rows: rowBreaks,
      columns: columnBreaks,
    })
    const counts = columnBreaks.length === 2 ? ['2', '1'] : ['1', '0']
    expect(/<colBreaks count="(\d)" manualBreakCount="(\d)"/.exec(sheet)!.slice(1)).toEqual(counts)
  })

  test('and is left out when the file does not say where it is', async () => {
    const nowhere = planted(TERMS, '<brk id="20" ', '<brk ')(workbook)
    expect((await applied(nowhere, [rows('insert_rows', 2)]))(TERMS)).not.toContain('rowBreaks')
  })
})

const withColumnOf = (formula: string, total = '0') =>
  planted(
    TABLE,
    '<tableColumn id="3" name="Price"/>',
    `<tableColumn id="3" name="Price"><calculatedColumnFormula>${formula}</calculatedColumnFormula><totalsRowFormula>${total}</totalsRowFormula></tableColumn>`,
  )(soldAndStocked)

describe('the formula that a table keeps for new rows', () => {
  const COLUMN = 'B2*Terms!$A$2+Stock[[#This Row],[Count]]'
  const insert = (sheet: string, row: number) => ({ op: 'insert_rows', sheet, row, count: 1 })
  const remove = (sheet: string, row: number) => ({ op: 'delete_rows', sheet, row, count: 1 })
  test.concurrent.each<[string, object, string, string]>([
    [
      'rows inserted on another sheet',
      insert('Terms', 2),
      'B2*Terms!$A$3+Stock[[#This Row],[Count]]',
      'SUM(Terms!$A$3:$A$6)',
    ],
    [
      'a row inserted above the table',
      insert('Stock list', 1),
      'B3*Terms!$A$2+Stock[[#This Row],[Count]]',
      'SUM(Terms!$A$2:$A$5)',
    ],
    ['a row inserted in the table', insert('Stock list', 3), COLUMN, 'SUM(Terms!$A$2:$A$5)'],
    ['its first row deleted', remove('Stock list', 2), COLUMN, 'SUM(Terms!$A$2:$A$5)'],
    [
      'a column inserted before it',
      { op: 'insert_cols', sheet: 'Stock list', column: 'A', count: 1 },
      'C2*Terms!$A$2+Stock[[#This Row],[Count]]',
      'SUM(Terms!$A$2:$A$5)',
    ],
    [
      'a new name of the other sheet',
      { op: 'rename_sheet', sheet: 'Terms', name: 'All terms' },
      "B2*'All terms'!$A$2+Stock[[#This Row],[Count]]",
      "SUM('All terms'!$A$2:$A$5)",
    ],
    ['the row that it names deleted', remove('Terms', 2), '#REF!', 'SUM(Terms!$A$2:$A$4)'],
  ])('is right after %s', async (_, op, column, total) => {
    const table = (await applied(withColumnOf(COLUMN, 'SUM(Terms!$A$2:$A$5)'), [op]))(TABLE)
    expect([
      ...found(table, /<calculatedColumnFormula>([^<]*)</g),
      ...found(table, /<totalsRowFormula>([^<]*)</g),
    ]).toEqual([column, total])
  })
})

const FILTERED =
  '<c:extLst><c:ext xmlns:c15="http://schemas.microsoft.com/office/drawing/2012/chart" uri="{02D57815-91ED-43cb-92C2-25804820EDAC}"><c15:filteredBarSeries><c15:ser><c:val><c:numRef><c:extLst><c:ext uri="{02D57815-91ED-43cb-92C2-25804820EDAC}"><c15:formulaRef><c15:sqref>Terms!$A$1:$A$2</c15:sqref></c15:formulaRef></c:ext></c:extLst></c:numRef></c:val></c15:ser></c15:filteredBarSeries></c:ext></c:extLst>'
const withFilteredSeries = planted(
  CHART,
  '</c:barChart>',
  `${FILTERED}</c:barChart>`,
)(soldAndStocked)

test('a series that a chart filters out moves with its rows', async () => {
  const op = { op: 'insert_rows', sheet: 'Terms', row: 1, count: 2 }
  const chart = (await applied(withFilteredSeries, [op]))(CHART)
  expect(found(chart, /<c15:sqref>([^<]*)</g)).toEqual(['Terms!$A$3:$A$4'])
})

describe('a sheet is not deleted while something refers to it:', () => {
  const withoutPrefix = changeParts(
    planted(CHART, 'Sales!$A$2:$A$5', 'Terms!$A$2:$A$5')(soldAndStocked),
    (xml, name) =>
      name === CHART ? xml.replace(/(<\/?)c:/g, '$1').replace('xmlns:c=', 'xmlns=') : xml,
  )
  const newer = planted(
    REPORT,
    '</worksheet>',
    '<extLst><ext xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}"><x14:dataValidations count="1"><x14:dataValidation type="list"><x14:formula1><xm:f>Terms!$A$1:$A$3</xm:f></x14:formula1><xm:sqref>C1</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst></worksheet>',
  )(soldAndStocked)
  const newChart = withParts(soldAndStocked, {
    'xl/charts/chartEx1.xml':
      '<cx:chartSpace xmlns:cx="http://schemas.microsoft.com/office/drawing/2014/chartex"><cx:chartData><cx:data id="0"><cx:numDim type="val"><cx:f>Terms!$A$1:$A$3</cx:f></cx:numDim></cx:data></cx:chartData></cx:chartSpace>',
    '[Content_Types].xml': typed([
      '/xl/charts/chartEx1.xml',
      'application/vnd.ms-office.chartex+xml',
    ]),
  })
  test.concurrent.each([
    ['a rule of the newer kind', newer],
    ['a chart without prefixes', withoutPrefix],
    ['a series that is filtered out', withFilteredSeries],
    ['a chart of the newer kind', newChart],
    ['a column of a table', withColumnOf('Terms!$A$1')],
  ])('%s', async (_, workbook) => {
    const gone = { op: 'delete_sheet', sheet: 'Terms' }
    expect((await apply(soldAndStocked, [gone])).answer).toMatchObject({ status: 'ok' })
    expect((await apply(workbook, [gone])).answer).toMatchObject({
      status: 'error',
      message: expect.stringContaining('Terms'),
    })
  })
})

describe('a new filter', () => {
  const hiddenRows = (sheet: string) => found(sheet, /<row r="(\d+)"[^>]* hidden="1"/g)
  const filter = { op: 'set_filter', sheet: 'Marks', range: 'A1:C12' }
  test('leaves rows hidden that were hidden by hand', async () => {
    expect(hiddenRows(strFromU8(unzipSync(marks)[MARKS]!))).toEqual(['5'])
    expect(hiddenRows((await applied(marks, [filter]))(MARKS))).toEqual(['5'])
  })
})

test.each([
  ['D4', 'SUM(Sales!D3:Sales!E6)'],
  ['B1', 'SUM(Sales!#REF!)'],
])(
  'a range that names its sheet at both ends is one range in a copy to %s',
  async (target, after) => {
    const workbook = planted(
      REPORT,
      '<f>Sales!B5*2</f>',
      '<f>SUM(Sales!B2:Sales!C5)</f>',
    )(soldAndStocked)
    const copy = { op: 'copy_range', sheet: 'Report', source: 'B3', target }
    const sheet = (await applied(workbook, [copy]))(REPORT)
    expect(new RegExp(`<c r="${target}"[^>]*><f>([^<]*)<`).exec(sheet)?.[1]).toBe(after)
  },
)
