import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { refreshChartCaches } from '../../packages/xlsx-gateway/src/gateway/xlsx-chart-cache'
import {
  assembleWithJsZip,
  createBufferEntrySource,
  parseSharedStringsXml,
  planCellEditsToXlsx,
} from '../../packages/xlsx-gateway/src/gateway/xlsx-gateway'
import { renameTableColumnsInFormula } from '../../packages/xlsx-gateway/src/gateway/xlsx-table-columns'
import { placesOf, putPackage } from './cli-package'
import { changeParts } from './moving-cells'
import {
  HEADINGS,
  headingsAndStoredValues,
  soldAndStocked,
  STORED,
  withStored,
} from './tables-and-charts'

const dir = mkdtempSync(join(tmpdir(), 'clara-office-tables-'))
const bundle = join(dir, 'package')
beforeAll(() => putPackage(bundle))
afterAll(() => rmSync(dir, { recursive: true }))

let files = 0
async function applied(workbook: Uint8Array, ops: readonly object[]) {
  const [source, list, target] = [`${++files}.xlsx`, `${files}.json`, `${files}-out.xlsx`]
  writeFileSync(join(dir, source), workbook)
  writeFileSync(join(dir, list), JSON.stringify(ops))
  const command = ['sheet', 'apply', source, '--ops', list, '--out', target, '--json']
  const answer = await new Promise<{ status: string }>((resolve) =>
    execFile(
      process.execPath,
      [join(bundle, 'clara-office.cjs'), ...command],
      { cwd: dir, env: { PATH: process.env.PATH, ...placesOf(dir, tmpdir()) } },
      (_, stdout) => resolve(JSON.parse(stdout)),
    ),
  )
  expect(answer).toMatchObject({ status: 'ok' })
  return headingsAndStoredValues(readFileSync(join(dir, target)))
}
const set = (sheet: string, address: string, value: unknown) => ({
  op: 'set_cell',
  sheet,
  address,
  value,
})

describe('a heading of a table', () => {
  test.concurrent.each(Object.entries(HEADINGS))(
    'is the name of its column after %s',
    async (_, { cells, after }) => {
      const ops = Object.entries(cells).map(([address, value]) => set('Stock list', address, value))
      const { headings, columns, formulas, values } = await applied(soldAndStocked, ops)
      expect({ headings, formulas }).toEqual(after)
      expect(columns).toEqual(headings)
      expect(values).toEqual([21, 58])
    },
  )

  test.each([
    ["SUM(Other[Q '#])*SUM(Stock[Q '#])", "SUM(Other[Q '#])*SUM(Stock[Q no])"],
    ["SUM(Stock[[Q '#]:[Cost/Unit]])", 'SUM(Stock[[Q no]:[Cost/Unit]])'],
    ["Stock[@Q '#]", 'Stock[@[Q no]]'],
    ['SUM(Stock[Around])', 'SUM(Stock[[ Around ]])'],
    ['SUM(Stock[Cost/Unit])', 'SUM(Stock[Cost/Unit])'],
    [`'Stock[Q '' #]'!A1&"Stock[Q '#]"`, `'Stock[Q '' #]'!A1&"Stock[Q '#]"`],
  ])('is renamed in %s only where its table has it', (formula, after) => {
    const columns = new Map([
      ['q #', 'Q no'],
      ['around', ' Around '],
    ])
    expect(renameTableColumnsInFormula(formula, { table: 'Stock', columns })).toBe(after)
  })

  test('comes in its own place on a sheet without such a row', async () => {
    const table = {
      sheetName: 'Sales',
      area: { startRow: 5, endRow: 6, startColumn: 7, endColumn: 8 },
      name: 'Added',
      columnNames: ['One', 'Two'],
      bandedRows: true,
    }
    const source = Buffer.from(soldAndStocked)
    const none = undefined
    const plan = await planCellEditsToXlsx(
      ...([await createBufferEntrySource(source), [], none, none, none, none, none] as const),
      ...([none, none, none, none, none, none, none] as const),
      [table],
    )
    const { buffer } = await assembleWithJsZip(source, plan)
    const sheet = strFromU8(unzipSync(buffer)['xl/worksheets/sheet1.xml']!)
    const rows = [...sheet.matchAll(/<row r="(\d+)"/g)].map(([, row]) => Number(row))
    expect(rows).toContain(6)
    expect(rows).toEqual([...new Set(rows)].sort((one, other) => one - other))
  })

  test('is read without how it is read aloud', () => {
    const phonetic = '<si><t>東京</t><rPh sb="0" eb="2"><t>トウキョウ</t></rPh></si>'
    expect(parseSharedStringsXml(`<sst>${phonetic}<si><t>x</t></si></sst>`)).toEqual(['東京', 'x'])
  })

  test('that did not fit before stays as it is when another cell is edited', async () => {
    const workbook = changeParts(soldAndStocked, (xml, part) =>
      part === 'xl/tables/table1.xml' ? xml.replace('name="Count"', 'name="Number"') : xml,
    )
    const { headings, columns } = await applied(workbook, [set('Stock list', 'B2', 6)])
    expect(headings).toEqual(['Item', 'Count', 'Price'])
    expect(columns).toEqual(['Item', 'Number', 'Price'])
  })
})

describe('a chart stores what its cells show', () => {
  test.concurrent.each(Object.entries(STORED))('after %s', async (_, { ops, after }) => {
    const { stored } = await applied(soldAndStocked, ops)
    expect(stored).toEqual(withStored(after))
  })

  test('also when it is new and one of its cells is a formula', async () => {
    const line = {
      op: 'add_chart',
      sheet: 'Sales',
      chartType: 'line',
      dataRange: 'C1:D5',
      anchorCell: 'J2',
    }
    const { chartPaths, storedIn } = await applied(soldAndStocked, [line])
    const [added] = chartPaths.filter((path) => path !== 'xl/charts/chart1.xml')
    expect(storedIn(added!)).toContainEqual([4, { 0: '40', 1: '110', 2: '180', 3: '50' }])
  })
  test.each([
    [
      'of the newer kind with an empty level',
      '<cx:strDim type="cat"><cx:f>Data!$A$2:$A$3</cx:f><cx:lvl ptCount="0"/></cx:strDim><cx:numDim type="val"><cx:f>Data!$B$2:$B$3</cx:f><cx:lvl ptCount="2"><cx:pt idx="0">1</cx:pt><cx:pt idx="1">2</cx:pt></cx:lvl></cx:numDim>',
      '<cx:strDim type="cat"><cx:f>Data!$A$2:$A$3</cx:f><cx:lvl ptCount="2"><cx:pt idx="0">a</cx:pt><cx:pt idx="1">b</cx:pt></cx:lvl></cx:strDim><cx:numDim type="val"><cx:f>Data!$B$2:$B$3</cx:f><cx:lvl ptCount="2"><cx:pt idx="0">1</cx:pt><cx:pt idx="1">20</cx:pt></cx:lvl></cx:numDim>',
    ],
    [
      'without a prefix and with labels from cells',
      '<f>Data!$B$2:$B$3</f><numCache><formatCode/><ptCount val="2"></ptCount><pt idx="0"/><pt idx="1"><v>2</v></pt></numCache><c15:f>Data!$A$2:$A$3</c15:f><c15:dlblRangeCache><ptCount val="1"/></c15:dlblRangeCache>',
      '<f>Data!$B$2:$B$3</f><numCache><formatCode/><ptCount val="2"/><pt idx="0"><v>1</v></pt><pt idx="1"><v>20</v></pt></numCache><c15:f>Data!$A$2:$A$3</c15:f><c15:dlblRangeCache><ptCount val="2"/><pt idx="0"><v>a</v></pt><pt idx="1"><v>b</v></pt></c15:dlblRangeCache>',
    ],
  ])('in a chart %s', async (_, before, after) => {
    const cell = (address: string, value: string, type = 'str') =>
      `<c r="${address}" t="${type}"><v>${value}</v></c>`
    const row2 = `<row r="2">${cell('A2', 'a')}${cell('B2', '1', 'n')}</row>`
    const row3 = `<row r="3">${cell('A3', 'b')}${cell('B3', '20', 'n')}</row>`
    const changed = await refreshChartCaches(new Map([['chart.xml', before]]), () => false, {
      read: async () => `<worksheet><sheetData>${row2}${row3}</sheetData></worksheet>`,
      written: () => ({ moved: 'no', isWritten: (row, column) => row === 2 && column === 1 }),
      text: (body) => /<v>(.*)<\/v>/.exec(body)![1]!,
      look: (number) => number,
    })
    expect(changed.get('chart.xml')).toBe(after)
  })
})
