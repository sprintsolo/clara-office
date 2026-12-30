import { strFromU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import { sheetCatalog } from '../../../../packages/cli/src/formats/xlsx-catalog'
import type { Edit, EditAnswer, FieldShape, WorkbookContent } from '../contract'
import { withPart } from './decks'
import { bytesOf, changedParts, sample, xmlOf } from './library'
import { openSession, workbookIn } from './session'
import { formulasIn, on, PIXEL, quarters, set, shop, valuesIn } from './workbooks'

const { edit, read, capabilities } = openSession()
const contentOf = async (file: Uint8Array) => workbookIn(await read(file))
const SALES = 'xl/worksheets/sheet1.xml'
const STOCK = 'xl/worksheets/sheet2.xml'
const REPORT = 'xl/worksheets/sheet3.xml'

const bold = { bold: true }
const pivot = {
  sourceRange: 'A1:D5',
  rowFields: 'Month',
  values: [{ field: 'Sales', agg: 'sum' }],
}
const line = on('add_chart', 'Sales', { chartType: 'line', dataRange: 'A1:B5' })
const filter = on('set_filter', 'Report', { range: 'A1:B8' })
const EXAMPLES: Record<string, Edit[]> = {
  set_cell: [set('Sales', 'A2', '=1+1'), set('Sales', 'A3', true), set('Sales', 'F9', 'far')],
  set_formula: [on('set_formula', 'Report', { address: 'C1', formula: '=B1*2' })],
  set_range: [
    on('set_range', 'Report', {
      start: 'C1',
      values: [
        [1, '=B2'],
        ['a', null],
      ],
    }),
  ],
  clear_cell: [on('clear_cell', 'Sales', { address: 'A2' })],
  clear_range: [on('clear_range', 'Sales', { range: 'B2:C3' })],
  fill_range: [on('fill_range', 'Sales', { source: 'D2', target: 'F2:F5' })],
  copy_range: [
    on('copy_range', 'Report', { sourceSheet: 'Sales', source: 'A1:D7', target: 'F1:I7' }),
  ],
  move_range: [on('move_range', 'Sales', { source: 'A5:C5', target: 'F20:H20' })],
  find_replace: [on('find_replace', 'Sales', { range: 'A1:D7', find: 'a', replace: '<&>' })],
  sort_range: [
    on('sort_range', 'Stock list', {
      range: 'A1:C4',
      byColumn: 'C',
      order: 'desc',
      hasHeader: true,
    }),
  ],
  convert_to_values: [on('convert_to_values', 'Sales', { range: 'D2:D5' })],
  format_range: [
    on('format_range', 'Sales', {
      range: 'A1:D9',
      format: {
        italic: true,
        bold: null,
        fontColor: 'accent1',
        fillColor: '#00AA00',
        numberFormat: '0.0',
        horizontalAlign: 'center',
        wrapText: true,
        border: { type: 'all', color: '#000000' },
      },
    }),
  ],
  add_conditional_format: [
    on('add_conditional_format', 'Sales', {
      range: 'D2:D5',
      rule: { kind: 'number', operator: 'greaterThan', value: 5, format: bold },
    }),
    on('add_conditional_format', 'Sales', { range: 'C2:C5', rule: { kind: 'dataBar' } }),
  ],
  clear_conditional_formats: [on('clear_conditional_formats', 'Sales')],
  set_data_validation: [
    on('set_data_validation', 'Sales', {
      range: 'C2:C5',
      validation: { kind: 'dateBetween', start: '2026-01-01', end: '2026-12-31' },
    }),
  ],
  merge_cells: [on('merge_cells', 'Sales', { range: 'F20:H22' })],
  unmerge_cells: [on('unmerge_cells', 'Sales', { range: 'A9:B9' })],
  set_row_height: [on('set_row_height', 'Sales', { row: 2, count: 2, heightPoints: 33 })],
  set_col_width: [on('set_col_width', 'Sales', { column: 'A', count: 2, widthPx: 90 })],
  set_rows_hidden: [on('set_rows_hidden', 'Sales', { row: 3, hidden: true })],
  set_cols_hidden: [on('set_cols_hidden', 'Sales', { column: 'C', hidden: true })],
  set_freeze: [on('set_freeze', 'Sales', { rows: 0, columns: 1 })],
  set_filter: [filter],
  set_filter_criteria: [
    filter,
    on('set_filter_criteria', 'Report', { column: 'A', values: ['April'] }),
  ],
  clear_filter: [filter, on('clear_filter', 'Report')],
  set_page_setup: [
    on('set_page_setup', 'Sales', {
      orientation: 'landscape',
      paperSize: 9,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: 'narrow',
      printArea: 'A1:D7',
      printTitles: '1:1',
      header: { center: 'Sales' },
      colBreaks: [2],
    }),
  ],
  protect_sheet: [on('protect_sheet', 'Sales', { protected: true, password: 'x' })],
  set_hyperlink: [on('set_hyperlink', 'Sales', { address: 'A2', target: 'https://example.com/b' })],
  set_note: [
    on('set_note', 'Sales', { address: 'A3', text: 'Other words' }),
    on('set_note', 'Report', { address: 'A1', text: 'First\nof this sheet' }),
  ],
  add_defined_name: [{ op: 'add_defined_name', name: 'Costs', ref: 'Sales!$C$2:$C$5' }],
  delete_defined_name: [
    { op: 'add_defined_name', name: 'Costs', ref: 'Sales!$C$2:$C$5' },
    { op: 'delete_defined_name', name: 'Costs' },
  ],
  add_table: [on('add_table', 'Sales', { range: 'A1:D5', name: 'Months' })],
  add_pivot: [
    on('add_pivot', 'Sales', { ...pivot, targetCell: 'M1' }),
    on('add_pivot', 'Sales', { ...pivot, targetSheet: 'Report', targetCell: 'F1' }),
  ],
  add_chart: [line],
  edit_chart: [{ op: 'edit_chart', chartPath: 'xl/charts/chart1.xml', title: 'Other' }],
  add_image: [
    on('add_image', 'Sales', { path: PIXEL, anchorCell: 'J2' }),
    on('add_image', 'Report', { path: PIXEL, anchorCell: 'D2', placement: 'inCell' }),
  ],
  add_shape: [on('add_shape', 'Report', { shapeType: 'rect', anchorCell: 'D2', text: 'Look' })],
  add_sparkline: [on('add_sparkline', 'Sales', { type: 'line', dataRange: 'B2:C5' })],
  insert_rows: [on('insert_rows', 'Sales', { row: 3, count: 2 })],
  delete_rows: [on('delete_rows', 'Sales', { row: 3, count: 1 })],
  insert_cols: [on('insert_cols', 'Stock list', { column: 'B', count: 1 })],
  delete_cols: [on('delete_cols', 'Stock list', { column: 'C', count: 1 })],
  add_sheet: [{ op: 'add_sheet', name: 'New' }],
  delete_sheet: [
    on('set_hyperlink', 'Sales', { address: 'A7', target: null }),
    { op: 'delete_sheet', sheet: 'Report' },
  ],
  rename_sheet: [{ op: 'rename_sheet', sheet: 'Sales', name: "Year's sales" }],
  duplicate_sheet: [
    { op: 'duplicate_sheet', sheet: 'Sales' },
    { op: 'duplicate_sheet', sheet: 'Stock list', name: 'Stock 2' },
  ],
  move_sheet: [{ op: 'move_sheet', sheet: 'Report', position: 1 }],
  set_sheet_hidden: [{ op: 'set_sheet_hidden', sheet: 'Terms', hidden: false }],
  append_document: [{ op: 'append_document', bytes: quarters }],
}

describe('the list of what is possible', () => {
  test('describes every edit that GenOffice has, or says why not, and an example is here', async () => {
    const { xlsx } = await capabilities()
    const { ops } = sheetCatalog()
    expect(xlsx.map(({ op }) => op).sort()).toEqual(
      [...ops.map(({ op }) => op), 'append_document'].sort(),
    )
    const supported = xlsx.filter((each) => each.supported).map(({ op }) => op)
    expect(supported.sort()).toEqual(Object.keys(EXAMPLES).sort())
    for (const each of xlsx)
      if (!each.supported)
        expect(each.reason).toMatch(/^GenOffice only does it in its editor: .+\.$/)
  })

  test('has the fields of GenOffice, and says which of them are places', async () => {
    const { xlsx } = await capabilities()
    for (const { op, schema } of sheetCatalog().ops) {
      const found = xlsx.find((each) => each.op === op)
      if (!found?.supported) continue
      const own = Object.keys(found.fields.properties!).filter((name) => name !== 'as')
      expect(own.sort()).toEqual(
        [...Object.keys(schema!.properties!), ...(op === 'set_cell' ? ['type'] : [])]
          .filter((name, at, all) => all.indexOf(name) === at)
          .sort(),
      )
    }
    const place = (kind: string): FieldShape => expect.objectContaining({ place: kind })
    const found = (op: string) => xlsx.find((each) => each.op === op)
    expect(found('copy_range')).toMatchObject({
      fields: {
        properties: { sheet: place('sheet'), source: { place: 'range', sheet: 'sourceSheet' } },
      },
    })
    expect(found('insert_rows')).toMatchObject({
      creates: 'rows',
      fields: { properties: { row: place('rowNumber') } },
    })
  })
})

describe('reading', () => {
  test('gives the cells, and what is beside them, with the place that an edit takes', async () => {
    const { activeSheet, sheets, names } = await contentOf(shop)
    const at = (range: string) => ({ sheet: 'Sales', range })
    expect(activeSheet).toBe('Sales')
    expect(sheets.map(({ place, hidden }) => [place.sheet, hidden])).toEqual([
      ['Sales', false],
      ['Stock list', false],
      ['Report', false],
      ['Terms', true],
    ])
    const [sales, stock] = sheets
    expect(sales!.cells).toContainEqual({
      place: at('B7'),
      value: 1000,
      formula: '=SUM(B2:B5)',
      format: { numberFormat: '#,##0.00' },
    })
    expect(sales!.cells[0]).toEqual({
      place: at('A1'),
      value: 'Month',
      format: { bold: true, fontSize: 14, fontColor: '#AA0000', fillColor: '#FFEE00' },
    })
    expect(sales).toMatchObject({
      merged: [at('A9:B9')],
      links: [
        { place: at('A7'), target: '#Report!A1' },
        { place: at('A2'), target: 'https://example.com/jan?a=1&b=2' },
      ],
      notes: [
        { place: at('A3'), author: 'Kim', text: 'Check this' },
        {
          place: at('C5'),
          author: 'Lee',
          text: 'Why so low?',
          done: false,
          answers: [{ author: 'Lee', text: 'It was a holiday' }],
        },
      ],
      charts: [
        {
          part: 'xl/charts/chart1.xml',
          place: at('F10'),
          title: 'Sales',
          series: [{ values: 'Sales!$B$2:$B$5', categories: 'Sales!$A$2:$A$5' }],
        },
      ],
      pictures: [{ place: at('F2') }],
      conditionalFormats: [{ places: [at('B2:B5')], formulas: ['$B2>$C2*2'] }],
      frozen: { rows: 1, columns: 0 },
      columnWidths: { A: 18 },
    })
    expect(stock!.tables).toEqual([
      {
        place: { sheet: 'Stock list', range: 'A1:C4' },
        name: 'Stock',
        columns: ['Item', 'Count', 'Price'],
      },
    ])
    expect(names).toContainEqual({ name: 'Total', ref: 'Sales!$B$2:$B$5' })
  })

  test('calculates a formula that another program left without a value', async () => {
    const source = withPart(shop, REPORT, (xml) => xml.replace(/(<\/f>)<v>[^<]*<\/v>/g, '$1'))
    expect(valuesIn(await contentOf(source))).toMatchObject({ 'Report!B1': 1000, 'Report!B6': 500 })
  })

  test('refuses what it can not read', async () => {
    const broken = withPart(shop, 'xl/workbook.xml', () => '<broken')
    expect(await read(broken)).toMatchObject({ status: 'failed', step: 'open' })
  })
})

describe('one edit leaves the rest as it was', () => {
  const beside = ({ sheets, names, activeSheet }: WorkbookContent) => ({
    names,
    activeSheet,
    sheets: sheets.map(({ cells: _, ...sheet }) => sheet),
  })
  test.each([
    ['the workbook of these tests', shop, 'Terms', 'xl/worksheets/sheet4.xml'],
    ['one with marks', sample('marks.xlsx'), 'Not shown', 'xl/worksheets/sheet3.xml'],
    ['one with rules of the newer kind', quarters, 'Sum', 'xl/worksheets/sheet4.xml'],
  ])('in %s', async (_, source, sheet, part) => {
    const answer = await edit(source, [set(sheet, 'H9', 'one')])
    const saved = bytesOf(answer)
    const workbook = 'xl/workbook.xml'
    expect(changedParts(source, saved).filter((name) => name !== workbook)).toEqual([part])
    const [had, has] = [source, saved].map((file) =>
      xmlOf(file, workbook).replace(/<calcPr\b[^>]*>/, ''),
    )
    expect(has).toBe(had)
    const [before, after] = [await contentOf(source), await contentOf(saved)]
    expect(valuesIn(after)).toEqual({ ...valuesIn(before), [`${sheet}!H9`]: 'one' })
    expect(formulasIn(after)).toEqual(formulasIn(before))
    expect(beside(after)).toEqual(beside(before))
  })
})

describe('the check is silent', () => {
  test.each(Object.keys(EXAMPLES))('on %s', async (op) => {
    expect(await edit(shop, EXAMPLES[op]!)).toMatchObject({ status: 'done' })
  })

  test('on a sheet with a picture, a chart, notes and a table that an edit is there to delete', async () => {
    const source = bytesOf(
      await edit(shop, [
        { op: 'duplicate_sheet', sheet: 'Sales', name: 'Copy' },
        { op: 'duplicate_sheet', sheet: 'Stock list', name: 'Other' },
      ]),
    )
    const answer = await edit(source, [
      { op: 'delete_sheet', sheet: 'Copy' },
      { op: 'delete_sheet', sheet: 'Other' },
      on('set_note', 'Sales', { address: 'A3', text: null }),
      on('set_note', 'Sales', { address: 'C5', text: null }),
      on('delete_rows', 'Sales', { row: 9, count: 1 }),
    ])
    const { sheets } = await contentOf(bytesOf(answer))
    expect(sheets.map(({ place }) => place.sheet)).toEqual([
      'Sales',
      'Stock list',
      'Report',
      'Terms',
    ])
    expect(sheets[0]).toMatchObject({ merged: [], notes: [], pictures: [{}] })
  })
})

describe('a file that is not what the edits left is refused', () => {
  const change = set('Terms', 'B1', 'x')
  const spoiled = (part: string, change: (xml: string) => string) => (saved: Uint8Array) =>
    withPart(saved, part, change)
  const without = (part: string, what: RegExp) => spoiled(part, (xml) => xml.replace(what, ''))

  test('when an edit was not saved', async () => {
    const answer = await edit(shop, [set('Report', 'A1', 'Turnover')], (saved) =>
      withPart(saved, REPORT, () => xmlOf(shop, REPORT)),
    )
    expect(answer).toEqual({
      status: 'failed',
      edit: 0,
      step: 'check',
      earlierEdit: null,
      reason: 'Report!A1 shows "Sales", and should show "Turnover".',
      places: [{ sheet: 'Report', range: 'A1' }],
    })
  })

  test.each<[string, Edit]>([
    ['a look', on('format_range', 'Report', { range: 'A1', format: bold })],
    ['a note', on('set_note', 'Report', { address: 'A1', text: 'new' })],
    [
      'a rule',
      on('add_conditional_format', 'Report', { range: 'B1:B3', rule: { kind: 'dataBar' } }),
    ],
    ['a merged range beyond the last cell', on('merge_cells', 'Report', { range: 'M30:N31' })],
    ['a height', on('set_row_height', 'Report', { row: 2, heightPoints: 40 })],
    ['a filter', on('set_filter', 'Report', { range: 'A1:B8' })],
    ['inserted rows', on('insert_rows', 'Report', { row: 2, count: 1 })],
    ['a picture', on('add_image', 'Report', { path: PIXEL, anchorCell: 'D2' })],
  ])('when %s was not saved', async (_, lost) => {
    expect(await edit(shop, [lost], () => shop)).toMatchObject({ status: 'failed', step: 'check' })
  })

  const DRAWING = 'xl/drawings/drawing1.xml'
  test.each<[string, (saved: Uint8Array) => Uint8Array, RegExp]>([
    [
      'a picture',
      without(
        DRAWING,
        /<xdr:twoCellAnchor>(?:(?!<\/xdr:two)[\s\S])*<xdr:pic>[\s\S]*?<\/xdr:twoCellAnchor>/,
      ),
      /picture at F2 is missing/,
    ],
    [
      'the content of a picture',
      (saved) => withPart(saved, 'xl/media/image1.png'),
      /picture at F2/,
    ],
    [
      'a chart',
      without(
        DRAWING,
        /<xdr:twoCellAnchor>(?:(?!<\/xdr:two)[\s\S])*<xdr:graphicFrame[\s\S]*?<\/xdr:twoCellAnchor>/,
      ),
      /chart at F10 is missing/,
    ],
    [
      'a series of a chart',
      without('xl/charts/chart1.xml', /<c:ser>[\s\S]*<\/c:ser>/),
      /chart at F10/,
    ],
    [
      'a note',
      without('xl/comments1.xml', /<comment ref="A3"[\s\S]*?<\/comment>/),
      /note at A3 is missing/,
    ],
    [
      'a comment',
      without(
        'xl/threadedComments/threadedComment1.xml',
        /<threadedComment ref[\s\S]*<\/threadedComment>/,
      ),
      /comment at C5 is missing/,
    ],
    [
      'an answer to a comment',
      without(
        'xl/threadedComments/threadedComment1.xml',
        /<threadedComment (?:(?!<threadedComment )[\s\S])*parentId[\s\S]*?<\/threadedComment>/,
      ),
      /comment at C5/,
    ],
    [
      'a table',
      without(STOCK, /<tableParts[\s\S]*<\/tableParts>/),
      /does not show \.\.\/tables\/table1\.xml/,
    ],
    ['a link', without(SALES, /<hyperlink ref="A2"[^>]*>/), /link at A2 is missing/],
    ['the mark of the notes', without(SALES, /<legacyDrawing [^>]*>/), /does not show/],
    [
      'a rule',
      without(SALES, /<conditionalFormatting[\s\S]*<\/conditionalFormatting>/),
      /conditional format at B2:B5/,
    ],
    [
      'a check of what is typed',
      without(SALES, /<dataValidations[\s\S]*<\/dataValidations>/),
      /validation at C2:C5/,
    ],
    ['a merged range', without(SALES, /<mergeCells[\s\S]*<\/mergeCells>/), /merged range at A9:B9/],
    ['frozen rows', without(SALES, /<pane [^>]*>/), /frozenRows/],
    ['the width of a column', without(SALES, /<cols>[\s\S]*<\/cols>/), /column 1/],
    ['a cell', without(SALES, /<c r="C3"[\s\S]*?<\/c>/), /Sales!C3 is empty/],
    ['a formula', without(SALES, /<f>SUM\(B2:B5\)<\/f>/), /Sales!B7 has no formula/],
    [
      'the look of a cell',
      spoiled(SALES, (xml) => xml.replace('r="A1" s="1"', 'r="A1"')),
      /Sales!A1 has another look/,
    ],
    [
      'a name',
      without('xl/workbook.xml', /<definedName name="Total">[^<]*<\/definedName>/),
      /name Total/,
    ],
    ['a sheet', without('xl/workbook.xml', /<sheet name="Report"[^>]*>/), /The sheets are/],
  ])('when %s is missing', async (_, spoil, reason) => {
    expect(await edit(shop, [change], spoil)).toMatchObject({
      status: 'failed',
      edit: null,
      step: 'check',
      reason: expect.stringMatching(reason),
    })
  })

  test('when another cell has changed', async () => {
    const answer = await edit(shop, [change], (saved) =>
      withPart(saved, STOCK, (xml) => xml.replace('<v>7</v>', '<v>8</v>')),
    )
    expect(answer).toMatchObject({
      status: 'failed',
      edit: null,
      step: 'check',
      reason: 'Stock list!B3 shows 8, and should show 7.',
      places: [{ sheet: 'Stock list', range: 'B3' }],
    })
  })

  test('when a text many rows below in a wide sheet has lost a part of its look', async () => {
    const isBold = '<rPr><b/></rPr>'
    const text = `<is><r>${isBold}<t>Bold</t></r><r><t> and not</t></r></is>`
    const wide = `<c r="XFD1"><v>1</v></c></row><row r="80"><c r="A80" t="inlineStr">${text}</c></row>`
    const source = withPart(shop, REPORT, (xml) =>
      xml.replace('</row>', wide).replace(/(<row r="80">.*?<\/row>)(.*)(<\/sheetData>)/s, '$2$1$3'),
    )
    const edits = [set('Report', 'A1', 'Turnover')]
    expect(await edit(source, edits)).toMatchObject({ status: 'done' })
    expect(await edit(source, edits, without(REPORT, /<rPr><b\/><\/rPr>/))).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: 'Report!A80 has lost the look of a part of its text.',
    })
  })

  test.each([
    ['', (xml: string) => xml],
    [' that is written without a prefix', (xml: string) => xml.replaceAll(/<(\/?)c:f>/g, '<$1f>')],
  ])('when a sheet goes that a chart still needs%s', async (_, written) => {
    const made = bytesOf(await edit(shop, [{ op: 'add_sheet', name: 'Spare' }]))
    const source = withPart(made, 'xl/charts/chart1.xml', (xml) =>
      written(xml.replaceAll('Sales!', 'Spare!')),
    )
    expect(await edit(source, [on('delete_sheet', 'Spare')])).toMatchObject({
      status: 'failed',
      step: 'apply',
      reason: expect.stringContaining('A chart reads its data from "Spare"'),
    })
  })

  test.each([
    ['is taken away', null],
    ['gets another', { kind: 'list', values: ['Yes', 'No'] }],
  ])('when a part of a rule %s and GenOffice keeps the whole', async (_, validation) => {
    const whole = { range: 'F2:F9', validation: { kind: 'list', values: ['Open', 'Done'] } }
    const source = bytesOf(await edit(shop, [on('set_data_validation', 'Sales', whole)]))
    const part = on('set_data_validation', 'Sales', { range: 'F2:F5', validation })
    expect(await edit(source, [part])).toMatchObject({ status: 'failed', step: 'check' })
    const all = on('set_data_validation', 'Sales', { range: 'F2:F9', validation })
    expect(await edit(source, [all])).toMatchObject({ status: 'done' })
  })

  test('when a sheet goes that a rule still needs', async () => {
    const source = bytesOf(await edit(quarters, [set('Sum', 'A1', 6)]))
    const answer: EditAnswer = await edit(source, [{ op: 'delete_sheet', sheet: 'Feb' }])
    expect(answer).toMatchObject({
      status: 'failed',
      step: 'apply',
      reason: expect.stringContaining('formulas reference "Feb"'),
    })
  })
})

test('a picture comes as bytes too, and never from a path', async () => {
  const bytes = Uint8Array.from(Buffer.from(PIXEL, 'base64'))
  const add = (path: unknown) => on('add_image', 'Report', { path, anchorCell: 'D2' })
  const saved = unzipSync(bytesOf(await edit(shop, [add(bytes)])))
  const pictures = Object.keys(saved).filter((name) => name.startsWith('xl/media/'))
  expect(pictures).toHaveLength(2)
  expect(await edit(shop, [add('/etc/hosts')])).toMatchObject({ status: 'failed', edit: 0 })
  expect(strFromU8(saved['[Content_Types].xml']!)).toContain('image/png')
})

describe('a workbook that GenOffice does not open for its size is too large', () => {
  const change = [set('Sales', 'A2', 1)]

  test('with too many parts', async () => {
    const parts = Array.from({ length: 10_001 }, (_, index) => [`${index}.bin`, new Uint8Array()])
    const source = zipSync({ ...unzipSync(shop), ...Object.fromEntries(parts) })
    expect(await edit(source, change)).toMatchObject({ status: 'tooLarge', limit: 'size' })
    expect(await read(source)).toMatchObject({ status: 'tooLarge', limit: 'size' })
  })

  test('with a part that says it is too large', async () => {
    const source = Buffer.from(zipSync(unzipSync(shop), { level: 0 }))
    source.writeUInt32LE(
      600 * 1024 * 1024,
      source.lastIndexOf('PK\x01\x02', undefined, 'latin1') + 24,
    )
    expect(await edit(source, change)).toMatchObject({ status: 'tooLarge', limit: 'size' })
    expect(await read(source)).toMatchObject({ status: 'tooLarge', limit: 'size' })
  })
})
