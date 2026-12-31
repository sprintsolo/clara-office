import { describe, expect, test } from 'vitest'
import { isReadDifferently } from '../../apps/sheets/src/renderer/calculated-names'
import {
  tablesToCalculate,
  withTablesAsRanges,
} from '../../apps/sheets/src/renderer/calculated-tables'
import { containsUnresolvedNames } from '../../apps/sheets/src/renderer/formula-closure'

const table = (name: string, columns: string[], more: object = {}) => ({
  name,
  columns,
  range: { startRow: 1, endRow: 5, startColumn: 1, endColumn: columns.length },
  headerRowCount: 1,
  totalsRowCount: 0,
  ...more,
})
const sheets = [
  {
    id: 's1',
    name: 'Data',
    tables: [
      table('Stock', ['Item', 'Count', 'Price', 'Unit cost', 'Net ($)', "It's", '#', 'a,b'], {
        totalsRowCount: 1,
      }),
      table('재고', ['품목', '수량']),
      table('Prices_2026', ['Net']),
      table('Bare', ['Net'], { headerRowCount: 0 }),
      table('Report', ['Net']),
      table('Moved', ['Net']),
      table('Refused', ['Net']),
      table('\\Stock', ['Net']),
      table('Sales?2026', ['Net']),
      table('売上・計', ['Net']),
    ],
  },
  { id: 's2', name: 'Report', tables: [] },
] as unknown as Parameters<typeof tablesToCalculate>[0]
const area = (endRow: number, endColumn: number) => ({
  startRow: 1,
  endRow,
  startColumn: 1,
  endColumn,
})
const tables = tablesToCalculate(
  sheets,
  new Map([
    ['Stock', { sheetId: 's1', range: area(4, 8) }],
    ['재고', { sheetId: 's1', range: area(5, 2) }],
    ['Prices_2026', { sheetId: 's1', range: area(5, 1) }],
    ['Bare', { sheetId: 's1', range: area(5, 1) }],
    ['Report', { sheetId: 's1', range: area(5, 1) }],
    ['Report_2', { sheetId: 's1', range: area(5, 1) }],
    ['Moved', { sheetId: 's2', range: area(5, 1) }],
    ['\\Stock', { sheetId: 's1', range: area(5, 1) }],
    ['Sales?2026', { sheetId: 's1', range: area(5, 1) }],
    ['売上・計', { sheetId: 's1', range: area(5, 1) }],
  ]),
)
const isCalculated = (formula: string) => {
  const read = withTablesAsRanges(formula, tables)
  return !containsUnresolvedNames(read) && !isReadDifferently(read, new Map())
}

test('a table that Univer has not, under another name or does not read, is left out', () => {
  expect([...tables.keys()]).toEqual(['Stock', '재고', 'Prices_2026'])
})

describe('a formula is calculated with', () => {
  test.each([
    'SUM(Stock[Count])',
    'SUM(Stock[[Count]])',
    'SUM(Stock[Unit cost])',
    'SUM(재고[수량])*2+MAX(Stock[Count])',
    'ROWS(Stock)',
    'ROWS(Stock[])',
    'VLOOKUP(A2,Stock,2,FALSE)',
    'ROWS(Prices_2026)',
    'SUM(Prices_2026[Net])',
    'SUM(Stock[#Data])',
    'SUM(Stock[[#Data],[Count]])',
    'SUM(Stock[[Count]:[Price]])',
    'SUM(Stock[[#Data],[Count]:[Price]])',
    'Stock[[#This Row],[Count]]*Stock[[#This Row],[Unit cost]]',
    'SUM(Stock[[#This Row],[Count]:[Price]])',
    'SUMIFS(Stock[Price],Stock[Item],Stock[[#This Row],[Item]])',
    'INDEX(Data!$B$2:$B$5,MATCH(A2,Stock[Item],0))',
    '_xlfn.XLOOKUP(A2,Stock[Item],Stock[Price])',
    'SUM(Stock[Count])&"Stock[#All]"',
    "SUM('Stock'!A1:A3)+SUM(Stock!A1)",
  ])('%s', (formula) => {
    expect(isCalculated(formula)).toBe(true)
  })
})

describe('a formula keeps its result with', () => {
  test.each([
    'Stock[Count]*2',
    'Stock[Count]',
    'Stock',
    'SUM(Stock[Count]*Stock[Price])',
    'SUM(Stock[#All])',
    'COUNTA(Stock[#Headers])',
    'COUNTA(Stock[[#Headers],[Count]:[Price]])',
    'Stock[[#Headers],[Count]]',
    'Stock[[#Totals],[Count]]',
    'SUM(Stock[[#All],[Count]])',
    'SUM(Stock[[#Headers],[#Data],[Count]])',
    'SUM(Stock[[#Data]])',
    'Stock[@Count]',
    'Stock[@]',
    'SUM(Stock[count])',
    'SUM(stock[Count])',
    'SUM(Stock[Weight])',
    'SUM(Stock[Net ($)])',
    "SUM(Stock[It''s])",
    "SUM(Stock['#])",
    'SUM(Stock[a,b])',
    'SUM(Stock[[a,b]:[Count]])',
    'SUM(Bare[Net])',
    'SUM(Report[Net])',
    'SUM(Moved[Net])',
    'SUM(Refused[Net])',
    'INDEX(Stock[Count],2)',
    'INDEX( Stock,2,2)',
    'SUM(OFFSET(Stock[Count],0,1))',
    'OFFSET(Stock[[#This Row],[Count]],-1,0)',
    'SUM(Stock[Count]:Stock[Price])',
    'SUM(Stock[[#Headers],[Count]]:Stock[[#This Row],[Count]])',
    'SUM(Stock[Count] Stock[[#This Row],[Count]:[Price]])',
    '_xlfn.LET(x,Stock[Count],SUM(x)+1)',
    'SUM([Count])',
    'SUM([1]Data!Stock[Count])',
  ])('%s', (formula) => {
    expect(isCalculated(formula)).toBe(false)
  })
})
