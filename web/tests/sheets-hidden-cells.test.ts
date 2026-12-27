import { describe, expect, test } from 'vitest'
import { buildRedactionIndex } from '../../apps/sheets/src/renderer/ai/redact'
import {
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
const formulasAt = new Set(['s1:2:2'])
const workbook: WorkbookWithHiddenCells = {
  hidden,
  sheets,
  hasFormula: (id, { startRow, endRow, startColumn, endColumn }) =>
    [...formulasAt].some((each) => {
      const [sheet, row, column] = each.split(':')
      return (
        sheet === id &&
        +row! >= startRow &&
        +row! <= endRow &&
        +column! >= startColumn &&
        +column! <= endColumn
      )
    }),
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
  ])('%s is no such formula', (formula) => {
    expect(mayReadHidden(formula, 's1', workbook)).toBe(false)
  })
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
    { op: 'delete_rows', sheetId: 's1', row: 1, count: 1 },
    { op: 'insert_cols', sheetId: 's1', column: 'A', count: 1 },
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
    { op: 'add_sheet', name: 'New' },
  ])('an agent may send %j', (op) => {
    expect(refused(op)).toBeUndefined()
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
