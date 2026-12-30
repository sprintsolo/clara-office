import { describe, expect, test } from 'vitest'
import {
  offsetFormulaRefs,
  shiftFormulaRefs,
} from '../../packages/xlsx-gateway/src/domain/formula-shift'
import {
  renameSheetInFormula,
  renameSheetReferencesInWorksheet,
} from '../../packages/xlsx-gateway/src/gateway/xlsx-sheets'
import {
  applyStructuralOps,
  shiftCrossSheetFormulas,
  shiftFormulaText,
  StructuralShiftError,
  type StructuralOp,
} from '../../packages/xlsx-gateway/src/gateway/xlsx-structure'

describe('a formula with a renamed sheet', () => {
  test.each([
    ['Data:Other!A1+SUM(First:Data!B2)', 'Numbers:Other!A1+SUM(First:Numbers!B2)'],
    ["'Data:My Sheet'!A1", "'Numbers:My Sheet'!A1"],
    ['Data!Total*Data!#REF!', 'Numbers!Total*Numbers!#REF!'],
    ['SUM(Data!A1:Data!B3)', 'SUM(Numbers!A1:Numbers!B3)'],
    ['[1]Data!A1+[1]First:Data!A1', '[1]Data!A1+[1]First:Data!A1'],
    ['बिक्री!A1+Data2!Total&"Data!A1"', 'बिक्री!A1+Data2!Total&"Data!A1"'],
  ])('names it in %s', (formula, renamed) => {
    expect(renameSheetInFormula(formula, 'Data', 'Numbers')).toBe(renamed)
  })

  test('quotes a pair of sheets when one of them needs it', () => {
    expect(renameSheetInFormula('Data:Other!A1', 'Data', "Q1 'draft'")).toBe(
      "'Q1 ''draft'':Other'!A1",
    )
  })

  test('finds an unquoted name with combining marks', () => {
    expect(renameSheetInFormula('SUM(बिक्री!A1:A5)', 'बिक्री', 'Sales')).toBe('SUM(Sales!A1:A5)')
  })
})

describe('the name of a sheet is no place, however it looks', () => {
  test.each([
    ["SUM('Q1'!A:A)+B2", "SUM('Q1'!A:A)+B3", "SUM('Q1'!B:B)+C3"],
    ["SUM('Sales Q1 2'!2:3)+B2", "SUM('Sales Q1 2'!2:3)+B3", "SUM('Sales Q1 2'!3:4)+C3"],
    ["SUM('A:C'!A1)+B2", "SUM('A:C'!A1)+B3", "SUM('A:C'!B2)+C3"],
    ["'Sales Q1 2'!Total+B2", "'Sales Q1 2'!Total+B3", "'Sales Q1 2'!Total+C3"],
    [`'24" Q1'!A5&"!"&B2`, `'24" Q1'!A5&"!"&B3`, `'24" Q1'!B6&"!"&C3`],
  ])('when rows come and when it is copied: %s', (formula, moved, copied) => {
    const rows = { op: 'insert_rows', sheetId: 's1', row: 1, count: 1 } as const
    expect(shiftFormulaRefs(formula, rows, true, 'Here').formula).toBe(moved)
    expect(shiftFormulaText(formula, 'Here', { boundary: 0, delta: 1, deleted: null }, 'row')).toBe(
      moved,
    )
    expect(offsetFormulaRefs(formula, 1, 1)).toBe(copied)
  })
})

const sheet = (...extensions: string[]): string =>
  '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<sheetData><row r="2"><c r="B2"><v>7</v></c></row></sheetData>' +
  (extensions.length === 0
    ? ''
    : `<extLst>${extensions.map((block) => `<ext uri="{0}">${block}</ext>`).join('')}</extLst>`) +
  '</worksheet>'
const validations = (...entries: [formula: string, cells: string][]): string =>
  `<x14:dataValidations count="${entries.length}">` +
  entries
    .map(
      ([formula, cells]) =>
        `<x14:dataValidation type="list"><x14:formula1><xm:f>${formula}</xm:f></x14:formula1>` +
        `<xm:sqref>${cells}</xm:sqref></x14:dataValidation>`,
    )
    .join('') +
  '</x14:dataValidations>'
const rule = (threshold: string, formula: string, cells: string): string =>
  '<x14:conditionalFormattings><x14:conditionalFormatting><x14:cfRule type="iconSet"><x14:iconSet>' +
  `<x14:cfvo type="formula"><xm:f>${threshold}</xm:f></x14:cfvo></x14:iconSet></x14:cfRule>` +
  `<x14:cfRule type="expression"><xm:f>${formula}</xm:f></x14:cfRule>` +
  `<xm:sqref>${cells}</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings>`
const sparklines = (dates: string, ...entries: [data: string, cell: string][]): string =>
  '<x14:sparklineGroups><x14:sparklineGroup dateAxis="1"><x14:colorSeries rgb="FF0070C0"/>' +
  `<xm:f>${dates}</xm:f><x14:sparklines>` +
  entries
    .map(
      ([data, cell]) =>
        `<x14:sparkline><xm:f>${data}</xm:f><xm:sqref>${cell}</xm:sqref></x14:sparkline>`,
    )
    .join('') +
  '</x14:sparklines></x14:sparklineGroup></x14:sparklineGroups>'

const INSERT_ROWS: StructuralOp[] = [{ kind: 'insert-rows', index: 2, count: 2 }]
const removeRow = (index: number): StructuralOp[] => [{ kind: 'remove-rows', index, count: 1 }]

describe('the extension list of a worksheet', () => {
  test('follows inserted rows with its formulas and its cells', () => {
    expect(
      applyStructuralOps(
        sheet(
          validations(['$H$5:$H$9', 'A2 A5:A7'], ['Other!$H$5', 'A1']),
          rule('$H$5', 'A5&gt;&quot;A5&quot;', 'A5:A7'),
          sparklines('Data!A1:D1', ['Data!A5:D5', 'E5'], ['Data!A1:D1', 'E1']),
        ),
        INSERT_ROWS,
        'Data',
      ),
    ).toBe(
      sheet(
        validations(['$H$7:$H$11', 'A2 A7:A9'], ['Other!$H$5', 'A1']),
        rule('$H$7', 'A7&gt;"A5"', 'A7:A9'),
        sparklines('Data!A1:D1', ['Data!A7:D7', 'E7'], ['Data!A1:D1', 'E1']),
      ),
    )
  })

  test('follows the rows of another sheet with its formulas only', () => {
    expect(
      shiftCrossSheetFormulas(
        sheet(
          validations(['Data!$H$5', 'A5']),
          rule('Data!$H$5', 'A5=Data!A5', 'A5'),
          sparklines('Data!A3:D3', ['Data!A5:D5', 'E5']),
        ),
        'Data',
        INSERT_ROWS,
      ),
    ).toBe(
      sheet(
        validations(['Data!$H$7', 'A5']),
        rule('Data!$H$7', 'A5=Data!A7', 'A5'),
        sparklines('Data!A5:D5', ['Data!A7:D7', 'E5']),
      ),
    )
  })

  test('loses what belongs to deleted cells, and nothing empty stays', () => {
    expect(
      applyStructuralOps(
        sheet(
          validations(['"x,y"', 'A5'], ['"x,y"', 'A6']),
          rule('50', 'A5=1', 'A5'),
          sparklines('Data!A1:D1', ['Data!A5:D5', 'E5']),
        ),
        removeRow(4),
        'Data',
      ),
    ).toBe(sheet(validations(['"x,y"', 'A5'])))
    expect(applyStructuralOps(sheet(validations(['"x,y"', 'A5'])), removeRow(4), 'Data')).toBe(
      sheet(),
    )
  })

  test('does not let its data be deleted, but a threshold becomes #REF!', () => {
    expect(() =>
      applyStructuralOps(sheet(sparklines('A1:D1', ['A5:D5', 'E1'])), removeRow(4), 'Data'),
    ).toThrow(StructuralShiftError)
    expect(applyStructuralOps(sheet(rule('$H$5', 'A1=1', 'A1')), removeRow(4), 'Data')).toBe(
      sheet(rule('#REF!', 'A1=1', 'A1')),
    )
  })

  test('follows a renamed sheet', () => {
    const extensions = (name: string): string =>
      sheet(
        validations([`${name}!$H$5`, 'A5']),
        rule(`${name}!$H$5`, `A5=${name}!A5`, 'A5'),
        sparklines(`${name}!A1:D1`, [`${name}!A5:D5`, 'E5']),
      )
    expect(renameSheetReferencesInWorksheet(extensions('Data'), 'Data', 'Archive')).toBe(
      extensions('Archive'),
    )
  })

  test('is renamed once when two sheets change their names', () => {
    const swapped = new Map([
      ['data', 'Other'],
      ['other', 'Data'],
    ])
    expect(
      renameSheetReferencesInWorksheet(sheet(rule('Data!$H$5', 'Other!A5=1', 'A5')), swapped),
    ).toBe(sheet(rule('Other!$H$5', 'Data!A5=1', 'A5')))
  })
})
