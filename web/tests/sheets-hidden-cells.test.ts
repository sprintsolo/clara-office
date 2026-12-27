import { describe, expect, test } from 'vitest'
import { buildRedactionIndex } from '../../apps/sheets/src/renderer/ai/redact'
import {
  shiftMarksThroughOps,
  statesUnderPresentNames,
} from '../../apps/sheets/src/renderer/redact-marks-shift'
import {
  findsHiddenBehind,
  mayReadHidden,
  whyOpsAreRefused,
  type Op,
  type WorkbookWithHiddenCells,
} from '../apps/sheets-hidden-cells'

const sheets = [
  { id: 's1', name: 'Pay' },
  { id: 's2', name: 'It\'s "2026"' },
  { id: 's3', name: '급여' },
]
const label = 'salary'
const at = (row: number, column: number) => ({
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
  label,
})
const hidden = {
  isEmpty: false,
  sheetIds: ['s1', 's2', 's3'],
  labelAt: () => null,
  labelsFor: () => [label],
  marksFor: (id: string) => ({ s1: [at(4, 1)], s2: [at(4, 1)], s3: [at(4, 1)] })[id] ?? [],
} satisfies ReturnType<typeof buildRedactionIndex>
const formulas = [
  { sheetId: 's1', row: 2, column: 2, formula: '=A1' },
  { sheetId: 's1', row: 0, column: 5, formula: '=G1*2' },
  { sheetId: 's1', row: 0, column: 6, formula: '=SUM(B1:B9)' },
  { sheetId: 's1', row: 1, column: 5, formula: '=F2+G2' },
  { sheetId: 's1', row: 1, column: 6, formula: '=F2' },
]
const workbook: WorkbookWithHiddenCells = {
  hidden,
  sheets,
  resultsWithoutFormula: () => [],
  formulasIn: (id, { startRow, endRow, startColumn, endColumn }) =>
    formulas
      .filter(
        ({ sheetId, row, column }) =>
          sheetId === id &&
          row >= startRow &&
          row <= endRow &&
          column >= startColumn &&
          column <= endColumn,
      )
      .map(({ formula }) => formula),
}

describe('a formula that reads B5, which is hidden,', () => {
  test.each([
    '=B5',
    '=b5',
    '=$B$5+1',
    '=SUM(B2:B9)',
    '=SUM(B:B)',
    '=SUM(5:5)',
    '=pay!B5',
    "='Pay'!B5",
    '=\'It\'\'s "2026"\'!B5&"x"',
    '=급여!B5',
    '=A1:INDEX(C1:C9,9)',
    '=Pay!A1:Pay!C9',
    '=INDIRECT("B"&5)',
    '=OFFSET(A1,4,1)',
    '=Salaries',
    '=Table1[Pay]',
    '=Other!B5',
    '=SUM(Pay:급여!B5)',
    '=IF(TRUE,B5,"")',
    '=CELL("contents",B5)',
    '=(A5):(C5)',
    '=A5#',
    '=SUMIF(A1:A9,"x",C1)',
    '=LOOKUP("x",A1:A9,C1:C4)',
    '=YTD2025',
    '=SUM(ID2000000)',
    '=GETPIVOTDATA("Pay",$F$3)',
    '=CUBEVALUE("model","[Pay]")',
    '=CELL("contents")',
  ])('%s is found', (formula) => {
    expect(mayReadHidden(formula, 's1', workbook)).toBe(true)
  })
  test.each([
    '=A5',
    '=SUM(B1:B4)',
    '=LOG10(A1)',
    '=ROUND(AVERAGE(C1:C9)*1.5E-3,2)',
    '="B5"',
    '=IF(A1>=2,TRUE,"no ""B5"" here")',
    "='급여'!A1&급여!C5",
    '=SUM(C:D)-SUM(6:7)',
    '=SUMIFS(A1:A9,C1:C9,"x")',
  ])('%s is no such formula', (formula) => {
    expect(mayReadHidden(formula, 's1', workbook)).toBe(false)
  })
})

test('a formula shows a hidden cell also by way of others', () => {
  const showsHidden = findsHiddenBehind(workbook)
  const shows = (formula: string) => showsHidden(formula, 's1')
  expect(shows('=F1')).toBe(true)
  expect(shows('=SUM(F1:F9)')).toBe(true)
  expect(shows('=C3')).toBe(false)
  expect(shows('=F2')).toBe(false)
  expect(shows('=F1')).toBe(true)
  expect(findsHiddenBehind({ ...workbook, formulasIn: () => null })('=C3', 's1')).toBe(true)
})

test('what is left of a hidden range stays hidden when its first and last rows are deleted', () => {
  const range = { ...at(4, 1), endRow: 8 }
  const remove = (index: number) => ({ kind: 'remove-rows' as const, index, count: 1 })
  expect(shiftMarksThroughOps([range], [remove(4), remove(7)])).toEqual([
    { ...range, startRow: 4, endRow: 6 },
  ])
  expect(shiftMarksThroughOps([at(4, 1)], [remove(4)])).toEqual([])
  const insert = { kind: 'insert-rows' as const, index: 6, count: 2 }
  expect(shiftMarksThroughOps([{ ...at(5, 1), endRow: 6 }], [insert, remove(5)])).toEqual([
    { ...at(5, 1), endRow: 7 },
  ])
})

test('a long chain of formulas is followed once, not for each of its cells', () => {
  let looks = 0
  const showsHidden = findsHiddenBehind({
    ...workbook,
    formulasIn(sheetId, { startRow }) {
      looks++
      return sheetId === 's2' && startRow > 0 ? [`=A${startRow}`] : []
    },
  })
  for (let row = 2_000; row <= 2_100; row++) expect(showsHidden(`=A${row}`, 's2')).toBe(false)
  expect(looks).toBeLessThan(2_300)
})

test('the marks of a sheet follow its names, and two sheets of one name are both hidden', () => {
  const file = [{ id: 's1', name: 'Pay' }]
  const states = [{ sheetName: 'Pay' }, { sheetName: 'Secret' }]
  const now = (...sheets: { id: string; name: string }[]) =>
    statesUnderPresentNames(states, file, [...file, ...sheets]).map(({ sheetName }) => sheetName)
  expect(now({ id: 's1', name: 'Pay' })).toEqual(['Pay'])
  expect(now({ id: 's1', name: 'Secret' })).toEqual(['Secret', 'Secret'])
  expect(now({ id: 's1', name: 'Public' })).toEqual(['Public', 'Public'])
  expect(now({ id: 's1', name: 'Public' }, { id: 's2', name: 'Pay' })).toEqual([
    'Public',
    'Pay',
    'Public',
  ])
})

describe('while cells are hidden', () => {
  const refused = (...ops: Op[]) => whyOpsAreRefused(ops, workbook)
  test.each<Op>([
    { op: 'set_cell', sheetId: 's1', address: 'B5', value: 1 },
    { op: 'set_cell', sheetId: 's1', address: 'D1', value: '=b5' },
    { op: 'set_formula', sheetId: 's3', address: 'D1', formula: '=Pay!B5' },
    { op: 'set_range', sheetId: 's1', start: 'D1', values: [[1, '=B5']] },
    { op: 'copy_range', sheetId: 's1', source: 'B5', target: 'D1' },
    { op: 'copy_range', sheetId: 's1', source: 'C3', target: 'C5' },
    { op: 'fill_range', sheetId: 's1', source: 'C3', target: 'C3:C9' },
    { op: 'sort_range', sheetId: 's1', range: 'C1:C9' },
    { op: 'move_range', sheetId: 's1', source: 'C3', target: 'C5' },
    { op: 'convert_to_values', sheetId: 's1', range: 'F1' },
    { op: 'set_filter_criteria', sheetId: 's1', column: 'A', values: ['east'] },
    { op: 'delete_rows', sheetId: 's1', row: 1, count: 1 },
    { op: 'insert_cols', sheetId: 's1', column: 'A', count: 1 },
    { op: 'insert_rows', sheetId: 's1', row: 5, count: 1 },
    { op: 'set_filter_criteria', sheetId: 's1', column: 'B', values: ['4200'] },
    { op: 'delete_sheet', sheetId: 's1' },
    { op: 'duplicate_sheet', sheetId: 's1' },
    { op: 'add_pivot', sheetId: 's1', source: 'A1:B9' },
    { op: 'refresh_pivot', sheetId: 's1' },
    { op: 'add_defined_name', name: 'x', refersTo: 'Pay!$B$5' },
    { op: 'add_chart', sheetId: 's1', chartType: 'bar', dataRange: 'A1:B9' },
    { op: 'an_op_of_a_later_version', sheetId: 's1' },
  ])('an agent may not send %j', (op) => {
    const reason = refused(op)
    expect(reason).toMatch(/hides some cells|withheld from the model/)
  })
  test.each<Op>([
    { op: 'set_cell', sheetId: 's1', address: 'B4', value: '=A4*2' },
    { op: 'copy_range', sheetId: 's1', source: 'A1:A9', target: 'D1' },
    { op: 'delete_rows', sheetId: 's1', row: 6, count: 1 },
    { op: 'format_range', sheetId: 's1', range: 'A1:B9', format: { bold: true } },
    { op: 'insert_rows', sheetId: 's1', row: 6, count: 1 },
    { op: 'convert_to_values', sheetId: 's1', range: 'C3' },
    { op: 'rename_sheet', sheetId: 's1', name: 'Wages' },
    { op: 'add_sheet', name: 'New' },
  ])('an agent may send %j', (op) => {
    expect(refused(op)).toBeUndefined()
  })
  test('an agent moves rows and columns in a batch of its own only', () => {
    const insert = { op: 'insert_rows', sheetId: 's1', row: 6, count: 1 }
    expect(refused(insert)).toBeUndefined()
    expect(refused(insert, { op: 'set_cell', sheetId: 's1', address: 'A9', value: 1 })).toContain(
      'in a batch of its own',
    )
  })
  test('an agent may not write over a result of what is hidden that has no formula in the grid', () => {
    const bounds = { startRow: 0, endRow: 2, startColumn: 3, endColumn: 3 }
    const write = { op: 'set_cell', sheetId: 's1', address: 'D2', value: 1 }
    const why = (formula: string) =>
      whyOpsAreRefused([write], {
        ...workbook,
        resultsWithoutFormula: () => [{ formula, bounds }],
      })
    expect(why('B4:B6')).toContain('a result of what the user hides')
    expect(why('C4:C6')).toBeUndefined()
  })
  test('rows do not move inside of a hidden range', () => {
    const range = { ...hidden, marksFor: () => [{ ...at(4, 1), endRow: 8 }] }
    const insert = { op: 'insert_rows', sheetId: 's1', row: 7, count: 1 }
    expect(whyOpsAreRefused([insert], { ...workbook, hidden: range })).toContain('insert_rows')
  })
  test('a sheet does not get the name of another one in front of a formula', () => {
    const rename = { op: 'rename_sheet', sheetId: 's3', name: 'Pay' }
    const read = { op: 'set_formula', sheetId: 's2', address: 'A1', formula: '=Pay!A1' }
    expect(refused(rename, read)).toContain('a batch of its own')
  })
  test('a formula is not written and turned into its value in the same batch', () => {
    const write = { op: 'set_formula', sheetId: 's1', address: 'D4', formula: '=F1' }
    const convert = { op: 'convert_to_values', sheetId: 's1', range: 'D4' }
    expect(refused(write, convert)).toContain('a batch of its own')
  })
  test('a formula is not written and copied in the same batch', () => {
    const write = { op: 'set_cell', sheetId: 's1', address: 'D4', value: '=B4' }
    const copy = { op: 'copy_range', sheetId: 's1', source: 'D4', target: 'D5' }
    expect(refused(write)).toBeUndefined()
    expect(refused(copy)).toBeUndefined()
    expect(refused(write, copy)).toContain('a batch of its own')
  })
})

test('nothing is refused in a workbook that hides nothing', () => {
  const nothing = { ...hidden, isEmpty: true, marksFor: () => [] }
  const ops = [
    { op: 'refresh_pivot' },
    { op: 'set_cell', sheetId: 'x', address: 'A1', value: '=B5' },
  ]
  expect(whyOpsAreRefused(ops, { ...workbook, hidden: nothing })).toBeUndefined()
})
