import { describe, expect, it } from 'vitest'

import { applyStructuralOps, type StructuralOp } from '../src/gateway/xlsx-structure'

const SHEET = 'Data'

function worksheet(trailing: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:B2"/>
  <sheetData>
    <row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row>
    <row r="2"><c r="A2"><v>3</v></c><c r="B2"><v>4</v></c></row>
  </sheetData>
${trailing}
</worksheet>`
}

const PAIRED_DV =
  '<dataValidations count="2">' +
  '<dataValidation type="list" sqref="A1" operator="equal"/>' +
  '<dataValidation type="list" sqref="B1:B2"><formula1>"x,y"</formula1></dataValidation>' +
  '</dataValidations>'

const PAIRED_CF =
  '<conditionalFormatting sqref="A1"/>' +
  '<conditionalFormatting sqref="B1:B2">' +
  '<cfRule type="cellIs" priority="1" operator="greaterThan"><formula>0</formula></cfRule>' +
  '</conditionalFormatting>'

function replay(trailing: string, ops: readonly StructuralOp[]): string {
  return applyStructuralOps(worksheet(trailing), ops, SHEET)
}

const INSERT_COLUMN: StructuralOp[] = [{ kind: 'insert-cols', index: 0, count: 1 }]
const REMOVE_COLUMN: StructuralOp[] = [{ kind: 'remove-cols', index: 0, count: 1 }]

// Modified by clara-office
describe('conditional formats beside new lines that the grid gave them', () => {
  const RULES =
    '<conditionalFormatting sqref="B2:B5 D3"><cfRule type="expression" priority="1">' +
    '<formula>AND(B2&gt;$C$5,B1&lt;B$3,$B$2:B2&gt;0)</formula></cfRule></conditionalFormatting>' +
    '<dataValidations count="1"><dataValidation type="list" sqref="B2:B5"/></dataValidations>' +
    '<extLst><ext><x14:conditionalFormattings><x14:conditionalFormatting>' +
    '<xm:sqref>B2:B5</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>'
  const places = (xml: string) =>
    [...xml.matchAll(/ sqref="([^"]*)"|<xm:sqref>([^<]*)/g)].map(([, place, x14]) => place ?? x14)
  const insert = (
    kind: 'insert-rows' | 'insert-cols',
    index: number,
    rulesTakeIn?: 'first' | 'last',
  ) => replay(RULES, [{ kind, index, count: 2, ...(rulesTakeIn && { rulesTakeIn }) }])
  const formula = (xml: string) => /<formula>([^<]*)/.exec(xml)![1]

  it('begin with the lines put before their first', () => {
    const xml = insert('insert-rows', 1, 'first')
    expect(places(xml)).toEqual(['B2:B7 D5', 'B4:B7', 'B2:B7'])
    expect(formula(xml)).toBe('AND(B2&gt;$C$7,B1&lt;B$5,$B$4:B2&gt;0)')
    expect(places(insert('insert-cols', 1, 'first'))).toEqual(['B2:D5 F3', 'D2:D5', 'B2:D5'])
  })

  it('end with the lines put behind their last', () => {
    const xml = insert('insert-rows', 5, 'last')
    expect(places(xml)).toEqual(['B2:B7 D3', 'B2:B5', 'B2:B7'])
    expect(formula(xml)).toBe('AND(B2&gt;$C$5,B1&lt;B$3,$B$2:B2&gt;0)')
  })

  it('move or grow as ever with lines elsewhere, and when the grid gave them nothing', () => {
    const above = ['B4:B7 D5', 'B4:B7', 'B4:B7']
    expect(places(insert('insert-rows', 0, 'first'))).toEqual(above)
    expect(places(insert('insert-rows', 1, 'last'))).toEqual(above)
    expect(places(insert('insert-rows', 1))).toEqual(above)
    expect(places(insert('insert-rows', 5, 'first'))).toEqual(['B2:B5 D3', 'B2:B5', 'B2:B5'])
    expect(places(insert('insert-rows', 3, 'last'))).toEqual(['B2:B7 D3:D5', 'B2:B7', 'B2:B7'])
  })
})

describe('the formula of a conditional format after lines moved in the editor', () => {
  const formula = (cells: string, body: string, ...ops: StructuralOp[]) => {
    const rule = `<conditionalFormatting sqref="${cells}"><cfRule type="expression" priority="1"><formula>${body}</formula></cfRule></conditionalFormatting>`
    const [, places, moved] = / sqref="([^"]*)".*<formula>([^<]*)/.exec(replay(rule, ops))!
    return `${places}: ${moved}`
  }
  const insert = (index: number): StructuralOp => ({
    kind: 'insert-rows',
    index,
    count: 1,
    rulesTakeIn: 'last',
  })
  const remove = (index: number, count = 1): StructuralOp => ({
    kind: 'remove-rows',
    index,
    count,
    rulesTakeIn: 'none',
  })

  it('still compares each cell with the one above or below it', () => {
    expect(formula('B4:B8', 'B4=B3', insert(3))).toBe('B5:B9: B5=B4')
    expect(formula('B4:B8', 'B4=B3', insert(5))).toBe('B4:B9: B4=B3')
    expect(formula('B4:B8', 'B4=B5', insert(4))).toBe('B4:B9: B4=B5')
    expect(formula('B4:B8', 'B4=B5', insert(8))).toBe('B4:B9: B4=B5')
    expect(formula('B4:B8', 'B4=B3', remove(3))).toBe('B4:B7: B4=B3')
    expect(formula('B1:B8', 'B1=B1048576', insert(0))).toBe('B2:B9: B2=B1')
    expect(
      formula('D2:H2', 'D2=C2', { kind: 'insert-cols', index: 3, count: 1, rulesTakeIn: 'last' }),
    ).toBe('E2:I2: E2=D2')
  })

  it('still refers to the same cells beside each one after a line of them is deleted', () => {
    expect(formula('B2:B11', 'B2=B3', remove(1))).toBe('B2:B10: B2=B3')
    expect(formula('B2:B11', 'B2=B3', remove(2))).toBe('B2:B10: B2=B3')
    expect(formula('B2:B11', 'B2=B3', remove(10))).toBe('B2:B10: B2=B3')
    expect(formula('B2:B11', 'B2&gt;AVERAGE(B2:B4)', remove(2))).toBe(
      'B2:B10: B2&gt;AVERAGE(B2:B4)',
    )
    expect(formula('B5:B11', 'B5&gt;B2', remove(2))).toBe('B4:B10: B4&gt;B1')
    expect(
      formula('C2:G2', 'C2=D2', {
        kind: 'remove-cols',
        index: 2,
        count: 1,
        rulesTakeIn: 'none',
      }),
    ).toBe('C2:F2: C2=D2')
  })

  it('still does so after many blocks of lines are deleted at once', () => {
    expect(formula('B2:B31', 'B2=B3', remove(20), remove(10, 2), remove(2))).toBe('B2:B27: B2=B3')
  })

  it('moves with its first cell for other callers', () => {
    const { rulesTakeIn: _, ...ofFile } = remove(2) as Extract<StructuralOp, { count: number }>
    expect(formula('B2:B11', 'B2=B4', ofFile)).toBe('B2:B10: B2=B3')
  })

  it('follows what all cells refer to', () => {
    expect(formula('B4:B8', 'B4=B24', insert(12))).toBe('B4:B8: B4=B25')
    expect(formula('B14:B18', 'B14=B4', insert(9))).toBe('B15:B19: B15=B4')
    expect(formula('B4:B8', 'B4=B$3', insert(3))).toBe('B5:B9: B5=B$3')
    expect(formula('B4:B8', 'COUNTIF(B$4:B4,B4)', insert(3))).toBe('B5:B9: COUNTIF(B$5:B5,B5)')
    expect(formula('B4', 'B4=B3', insert(3))).toBe('B5: B5=B3')
  })
})

describe('ranged feature replay with adjacent self-closing and paired elements', () => {
  it('shifts both data validations when a column is inserted', () => {
    const xml = replay(PAIRED_DV, INSERT_COLUMN)
    expect(xml).toContain('<dataValidation type="list" sqref="B1" operator="equal"/>')
    expect(xml).toContain('<dataValidation type="list" sqref="C1:C2">')
    expect(xml).toContain('<dataValidations count="2">')
  })

  it('keeps the paired data validation when the leading one is deleted', () => {
    const xml = replay(PAIRED_DV, REMOVE_COLUMN)
    expect(xml).not.toContain('sqref="A1"')
    expect(xml).toContain('<dataValidation type="list" sqref="A1:A2">')
    expect(xml).toContain('<dataValidations count="1">')
  })

  it('shifts both conditional formats when a column is inserted', () => {
    const xml = replay(PAIRED_CF, INSERT_COLUMN)
    expect(xml).toContain('<conditionalFormatting sqref="B1"/>')
    expect(xml).toContain('<conditionalFormatting sqref="C1:C2">')
  })

  it('takes the hyperlinks section away with its last link', () => {
    const links = '<hyperlinks><hyperlink ref="A1" r:id="rId1"/></hyperlinks>'
    const xml = replay(links, REMOVE_COLUMN)
    expect(xml).not.toContain('hyperlink')
    // a link that stays keeps its section
    expect(replay(links, INSERT_COLUMN)).toContain(
      '<hyperlinks><hyperlink ref="B1" r:id="rId1"/></hyperlinks>',
    )
  })

  it('takes a data validations section without a count away with its last rule', () => {
    const rules = '<dataValidations><dataValidation type="list" sqref="A1"/></dataValidations>'
    expect(replay(rules, REMOVE_COLUMN)).not.toContain('dataValidation')
    expect(replay(rules, INSERT_COLUMN)).toContain('sqref="B1"')
  })
})
