import { describe, expect, test } from 'vitest'
import type { Edit, EditAnswer } from '../contract'
import { withPart } from './decks'
import { bytesOf } from './library'
import { openSession, workbookIn } from './session'
import { changesOf, formulasIn, on, quarters, set, shop, valuesIn, workbookOf } from './workbooks'

const { edit, read } = openSession()
const contentOf = async (file: Uint8Array) => workbookIn(await read(file))
const valuesOf = async (answer: EditAnswer) => valuesIn(await contentOf(bytesOf(answer)))
const formulasOf = async (answer: EditAnswer) => formulasIn(await contentOf(bytesOf(answer)))

const ADDRESSES = ['A', 'B', 'C', 'D', 'E', 'F'].flatMap((letter, column) =>
  Array.from({ length: 9 }, (_, row) => ({ letter, row: row + 1, value: 10 * row + column })),
)
const grid = workbookOf({
  sheets: [
    { name: 'Before', cells: { A1: 'x' } },
    {
      name: 'My grid',
      cells: Object.fromEntries(
        ADDRESSES.map(({ letter, row, value }) => [`${letter}${row}`, value]),
      ),
    },
    { name: 'Out', cells: { A1: 'x' } },
  ],
})
const MOVES: Edit[] = [
  on('insert_rows', 'My grid', { row: 3, count: 2 }),
  on('delete_cols', 'My grid', { column: 'B', count: 1 }),
  on('delete_rows', 'My grid', { row: 5, count: 2 }),
  { op: 'rename_sheet', sheet: 'My grid', name: "The boss's" },
  on('insert_cols', 'My grid', { column: 'E', count: 1 }),
  { op: 'move_sheet', sheet: 'My grid', position: 1 },
  on('insert_rows', 'My grid', { row: 1, count: 1 }),
]
const LEFT = ADDRESSES.filter(({ letter, row }) => letter !== 'B' && ![5, 6].includes(row))

describe('a place means the first file', () => {
  test('for every cell that is left after rows, columns and the sheet came, went and moved', async () => {
    const moved = await valuesOf(await edit(grid, MOVES))
    const nowAt = (value: number) => Object.entries(moved).find(([, each]) => each === value)![0]
    const answer = await edit(grid, [
      ...MOVES,
      ...LEFT.map(({ letter, row, value }) => set('My grid', `${letter}${row}`, value + 1000)),
    ])
    const after = await valuesOf(answer)
    for (const { value } of LEFT) expect(after[nowAt(value)]).toBe(value + 1000)
    expect(Object.keys(after).sort()).toEqual(Object.keys(moved).sort())
    for (const [index, { letter, row, value }] of LEFT.entries()) {
      const [sheet, range] = nowAt(value).split('!')
      expect(changesOf(answer)).toContainEqual({
        edit: MOVES.length + index,
        before: { sheet: 'My grid', range: `${letter}${row}` },
        after: { sheet, range },
      })
    }
  })

  test('for every reference of a formula that the caller writes', async () => {
    const answer = await edit(grid, [
      ...MOVES,
      ...LEFT.map(({ letter, row }) =>
        set('Out', `${letter}${row}`, `='My grid'!$${letter}${row}*2`),
      ),
      set('Out', 'H1', "=SUM('My grid'!A1:F9)"),
      set('My grid', 'H1', '=A9+$C$9'),
    ])
    const after = await valuesOf(answer)
    for (const { letter, row, value } of LEFT) expect(after[`Out!${letter}${row}`]).toBe(value * 2)
    expect(after['Out!H1']).toBe(LEFT.reduce((sum, { value }) => sum + value, 0))
    expect(after["The boss's!H2"]).toBe(80 + 82)
  })

  test('for the name of a sheet that another one has now', async () => {
    const answer = await edit(shop, [
      { op: 'rename_sheet', sheet: 'Sales', name: 'Old' },
      { op: 'rename_sheet', sheet: 'Report', name: 'Sales' },
      { op: 'rename_sheet', sheet: 'Sales', name: 'Report' },
      set('Sales', 'F1', '=Report!B8+B2'),
      set('Report', 'F1', '=Sales!B2'),
    ])
    expect(await formulasOf(answer)).toMatchObject({
      'Report!F1': '=Sales!B8+B2',
      'Sales!F1': '=Report!B2',
    })
    expect(await valuesOf(answer)).toMatchObject({ 'Report!F1': 112, 'Sales!F1': 100 })
  })

  test('for the sheet that is open when an edit names none', async () => {
    const answer = await edit(shop, [
      { op: 'move_sheet', sheet: 'Sales', position: 3 },
      { op: 'set_cell', address: 'A1', value: 'Period' },
    ])
    expect(await valuesOf(answer)).toMatchObject({ 'Sales!A1': 'Period' })
  })

  test('in rules, links, names, print settings, frozen panes and charts too', async () => {
    const answer = await edit(shop, [
      on('insert_rows', 'Sales', { row: 2, count: 2 }),
      on('insert_cols', 'Sales', { column: 'A', count: 1 }),
      on('add_conditional_format', 'Sales', {
        range: 'D2:D5',
        rule: { kind: 'formula', formula: '=$D2>$B$7', format: { bold: true } },
      }),
      on('set_data_validation', 'Sales', {
        range: 'F2',
        validation: { kind: 'listRef', range: 'A2:A5' },
      }),
      on('set_hyperlink', 'Report', { address: 'A1', target: '#Sales!A5' }),
      { op: 'add_defined_name', name: 'Months', ref: 'Sales!$A$2:$A$5' },
      on('set_page_setup', 'Sales', { printArea: 'A1:D7', printTitles: '1:1', rowBreaks: [5] }),
      on('set_freeze', 'Sales', { rows: 1, columns: 1 }),
      on('add_chart', 'Sales', { chartType: 'line', dataRange: 'A1:B5', as: 'chart' }),
      on('set_row_height', 'Sales', { row: 7, heightPoints: 40 }),
      on('set_col_width', 'Sales', { column: 'C', widthPx: 140 }),
    ])
    const { sheets, names } = await contentOf(bytesOf(answer))
    const [sales, , report] = sheets
    const at = (range: string) => ({ sheet: 'Sales', range })
    expect(sales!.conditionalFormats).toMatchObject([
      { places: [at('C4:C7')], formulas: ['$C4>$D4*2'] },
      { places: [at('E4:E7')], formulas: ['$E4>$C$9'] },
    ])
    expect(sales!.validations).toMatchObject([
      { places: [at('D4:D7')] },
      { places: [at('G4')], formulas: ['$B$4:$B$7'] },
    ])
    expect(sales).toMatchObject({
      frozen: { rows: 1, columns: 2 },
      rowHeights: { 9: 40 },
      columnWidths: { D: 20 },
      charts: [
        { part: 'xl/charts/chart1.xml', series: [{ values: 'Sales!$C$4:$C$7' }] },
        { series: [{ values: "'Sales'!$C$2:$C$7" }] },
      ],
    })
    expect(report!.links).toEqual([
      { place: { sheet: 'Report', range: 'A1' }, target: '#Sales!B7' },
    ])
    expect(names).toContainEqual({ name: 'Months', ref: 'Sales!$B$4:$B$7' })
  })

  test('for a range that edits before it made larger and smaller', async () => {
    const answer = await edit(shop, [
      on('insert_rows', 'Sales', { row: 4, count: 1 }),
      on('delete_rows', 'Sales', { row: 3, count: 1 }),
      on('format_range', 'Sales', { range: 'A2:B5', format: { italic: true } }),
    ])
    expect(changesOf(answer)).toContainEqual({
      edit: 2,
      before: { sheet: 'Sales', range: 'A2:B5' },
      after: { sheet: 'Sales', range: 'A2:B5' },
    })
    const { sheets } = await contentOf(bytesOf(answer))
    const slanted = sheets[0]!.cells.filter(({ format }) => format?.italic)
    expect(slanted.map(({ place }) => place.range)).toEqual(
      [2, 3, 4, 5].flatMap((row) => [`A${row}`, `B${row}`]),
    )
  })
})

describe('what an edit made has a name', () => {
  const late = on('insert_rows', 'Sales', { row: 5, count: 2, as: 'late' })
  const tax = on('insert_cols', 'Sales', { column: 'D', count: 1, as: 'tax' })

  test('for rows and columns, in places and in formulas', async () => {
    const values = [
      ['x', 7, 1],
      ['y', 8, 2],
    ]
    const answer = await edit(shop, [
      late,
      tax,
      on('insert_rows', 'Sales', { row: 1, count: 1 }),
      { op: 'set_range', range: { created: 'late', range: 'A1:C2' }, values },
      { op: 'set_formula', address: { created: 'tax', range: 'A2' }, formula: '=B2/10' },
      set('Report', 'D1', '=late!B1+late!B2+tax!A2'),
      set('Report', 'D2', '=SUM(late!B1:C2)'),
    ])
    expect(await valuesOf(answer)).toMatchObject({
      'Sales!A6': 'x',
      'Sales!C7': 2,
      'Sales!D3': 10,
      'Report!D1': 25,
      'Report!D2': 18,
    })
    expect(changesOf(answer)).toContainEqual({
      edit: 3,
      before: null,
      after: { sheet: 'Sales', range: 'A6:C7' },
    })
  })

  test('for the rows themselves, when they get a height or go again', async () => {
    const high = { op: 'set_row_height', row: { created: 'late' }, count: 2, heightPoints: 30 }
    const { sheets } = await contentOf(bytesOf(await edit(shop, [late, high])))
    expect(sheets[0]!.rowHeights).toMatchObject({ 5: 30, 6: 30 })
    const gone = { op: 'delete_rows', row: { created: 'late' }, count: 2 }
    expect(await valuesOf(await edit(shop, [late, gone]))).toEqual(
      await valuesOf(await edit(shop, [])),
    )
  })

  test('for sheets, copies and charts', async () => {
    const answer = await edit(shop, [
      { op: 'add_sheet', name: 'Extra', as: 'extra' },
      { op: 'rename_sheet', sheet: { created: 'extra' }, name: 'More' },
      { op: 'set_cell', sheet: { created: 'extra' }, address: 'A1', value: '=Sales!B2+1' },
      set('Report', 'D1', '=extra!A1'),
      { op: 'duplicate_sheet', sheet: 'Terms', as: 'copy' },
      { op: 'set_cell', sheet: { created: 'copy' }, address: 'A1', value: 'Net 60' },
      on('add_chart', 'Sales', { chartType: 'line', dataRange: 'A1:B5', as: 'chart' }),
      on('insert_rows', 'Sales', { row: 1, count: 1 }),
      { op: 'edit_chart', chartPath: { created: 'chart' }, title: 'Mine' },
    ])
    const content = await contentOf(bytesOf(answer))
    expect(valuesIn(content)).toMatchObject({
      'More!A1': 101,
      'Report!D1': 101,
      'Terms!A1': 'Net 30',
      'Terms (2)!A1': 'Net 60',
    })
    expect(content.sheets[0]!.charts.map(({ title }) => title)).toEqual(['Sales', 'Mine'])
  })

  const clear = (address: object) => ({ op: 'clear_cell', address })
  test.each<[string, Edit[], string]>([
    [
      'no edit before it made',
      [{ op: 'delete_rows', row: { created: 'late' }, count: 1 }, late],
      'No edit before this one makes "late"',
    ],
    ['is used past its end', [late, clear({ created: 'late', range: 'A3' })], 'has 2 rows'],
    ['is used past its end in a formula', [late, set('Report', 'D1', '=late!B3')], 'has 2 rows'],
    ['says no cell', [late, clear({ created: 'late' })], 'needs a "range" too'],
    [
      'is the name of a sheet',
      [on('insert_rows', 'Sales', { row: 5, count: 1, as: 'report' })],
      'is the name of a sheet',
    ],
    ['is given twice', [late, { ...tax, as: 'late' }], 'Two edits of the list make "late"'],
    [
      'is of another kind',
      [late, { op: 'delete_cols', column: { created: 'late' }, count: 1 }],
      'not the name of a place of this kind',
    ],
  ])('and one that %s is refused', async (what, edits, reason) => {
    expect(await edit(shop, edits)).toMatchObject({
      status: 'failed',
      edit: what.startsWith('no edit') ? 0 : edits.length - 1,
      step: 'address',
      reason: expect.stringContaining(reason),
    })
  })
})

describe('an edit of what an earlier edit took away names both', () => {
  const noRow = on('delete_rows', 'Report', { row: 5, count: 1 })
  const noPrices = on('delete_cols', 'Stock list', { column: 'C', count: 1 })
  const noSheet = { op: 'delete_sheet', sheet: 'Terms' }
  test.each<[string, Edit, Edit]>([
    ['a cell', noRow, set('Report', 'B5', 1)],
    ['a cell of a column', noPrices, set('Stock list', 'C2', 1)],
    ['a row', noRow, on('set_row_height', 'Report', { row: 5, heightPoints: 20 })],
    ['a reference in a formula', noRow, set('Report', 'D1', '=B5*2')],
    ['a reference from another sheet', noRow, set('Sales', 'F1', '=Report!B5')],
    ['a sheet', noSheet, set('Terms', 'A1', 1)],
    ['a sheet in a formula', noSheet, set('Report', 'D1', '=Terms!A1')],
  ])('%s', async (_, first, second) => {
    expect(await edit(shop, [first, second])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'address',
      earlierEdit: 0,
      reason: expect.stringContaining(`Edit 0 (${first.op}) took away`),
    })
  })

  test('and so is one of cells that rows came between', async () => {
    const answer = await edit(shop, [
      on('insert_rows', 'Sales', { row: 4, count: 1 }),
      on('clear_range', 'Sales', { range: 'A2:B5' }),
    ])
    expect(answer).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'address',
      earlierEdit: 0,
      reason: expect.stringContaining('broke up'),
      places: [{ sheet: 'Sales', range: 'A2:B5' }],
    })
  })
})

describe('a reference to several sheets at once', () => {
  test('is found in the limit of a color scale', async () => {
    const scaled = withPart(quarters, 'xl/worksheets/sheet4.xml', (xml) =>
      xml.replace(
        '<extLst>',
        '<conditionalFormatting sqref="B1:B3"><cfRule type="colorScale" priority="1"><colorScale><cfvo type="formula" val="Feb:Mar!$B$2"/><cfvo type="max"/><color rgb="FFFF0000"/><color rgb="FF00FF00"/></colorScale></cfRule></conditionalFormatting><extLst>',
      ),
    )
    const insert = on('insert_cols', 'Mar', { column: 'B', count: 1 })
    expect((await edit(quarters, [insert])).status).toBe('done')
    expect(await edit(scaled, [insert])).toMatchObject({ status: 'unsupported', edit: 0 })
  })
  const total = (reference: string) => set('Sum', 'D1', `=SUM(${reference})`)
  test.each<[string, Edit[]]>([
    ['rows that would have to move it', [on('insert_rows', 'Feb', { row: 1, count: 1 })]],
    ['columns that would have to move it', [on('insert_cols', 'Jan', { column: 'A', count: 1 })]],
    ['rows that go', [on('delete_rows', 'Mar', { row: 1, count: 1 })]],
    ['the deletion of a sheet that it begins with', [{ op: 'delete_sheet', sheet: 'Jan' }]],
    [
      'one of the caller after rows moved its cells',
      [on('insert_rows', 'Jan', { row: 4, count: 1 }), total('Jan:Mar!A9')],
    ],
    ['the deletion of a sheet that it takes in', [{ op: 'delete_sheet', sheet: 'Feb' }]],
    ['a sheet that leaves it', [{ op: 'move_sheet', sheet: 'Feb', position: 4 }]],
    [
      'a sheet that comes into it',
      [
        { op: 'add_sheet', name: 'Extra' },
        { op: 'move_sheet', sheet: 'Extra', position: 2 },
      ],
    ],
  ])('is not supported with %s', async (_, edits) => {
    expect(await edit(quarters, edits)).toEqual({
      status: 'unsupported',
      edit: edits.length - 1,
      reason: expect.stringMatching(/sheets/),
    })
  })

  test('is not supported from the caller after a sheet left it', async () => {
    const source = workbookOf({
      sheets: ['Jan', 'Feb', 'Mar', 'Sum'].map((name) => ({ name, cells: { A1: 1 } })),
    })
    const move = { op: 'move_sheet', sheet: 'Feb', position: 4 }
    expect(await edit(source, [move, total('Jan:Mar!A1')])).toMatchObject({
      status: 'unsupported',
      edit: 1,
    })
  })

  test('stays where rows below it come and a sheet gets another name', async () => {
    const answer = await edit(quarters, [
      on('insert_rows', 'Feb', { row: 3, count: 1 }),
      { op: 'rename_sheet', sheet: 'Mar', name: 'March 26' },
    ])
    expect(await formulasOf(answer)).toMatchObject({ 'Sum!A1': "=SUM('Jan:March 26'!A2)" })
  })
})

describe('a wrong place says what is there', () => {
  test.each<[string, Edit, string]>([
    ['sheet', set('Nope', 'A1', 1), 'The sheets of the file: Sales, Stock list, Report, Terms.'],
    ['sheet in a formula', set('Sales', 'F1', '=Nope!A1'), 'names the sheet "Nope"'],
    ['cell', set('Sales', 'A0', 1), '"A0" is not a cell'],
    ['cell beyond the end', set('Sales', 'XFE1', 1), 'outside a sheet'],
    ['range for a cell', set('Sales', 'A1:B2', 1), 'takes one cell'],
    ['row', on('delete_rows', 'Sales', { row: 1_048_577, count: 1 }), 'There is no row 1048577'],
    [
      'chart',
      { op: 'edit_chart', chartPath: 'xl/charts/chart9.xml', title: 'x' },
      'xl/charts/chart1.xml',
    ],
  ])('for a %s', async (_, wrong, reason) => {
    expect(await edit(shop, [wrong])).toMatchObject({
      status: 'failed',
      edit: 0,
      step: 'address',
      earlierEdit: null,
      reason: expect.stringContaining(reason),
    })
  })
})

test('what GenOffice refuses has its reason', async () => {
  const answer = await edit(shop, [
    set('Report', 'A9', 'x'),
    on('delete_rows', 'Report', { row: 8, count: 1 }),
  ])
  expect(answer).toMatchObject({
    status: 'failed',
    edit: 1,
    step: 'apply',
    reason: 'Formulas reference deleted targets and will break (#REF!): Report!B7',
    places: [{ sheet: 'Report', range: 'A8' }],
  })
})

test('an empty list gives the same values', async () => {
  const answer = await edit(shop, [])
  expect(changesOf(answer)).toEqual([])
  expect(await valuesOf(answer)).toEqual(valuesIn(await contentOf(shop)))
})

test('a wrong field of an edit without a sheet names no place', async () => {
  expect(await edit(shop, [{ op: 'insert_rows', row: 3 }])).toMatchObject({
    status: 'failed',
    edit: 0,
    step: 'apply',
    places: [],
  })
})

test('every cell of a rule has the choices of the same cells', async () => {
  const validation = { kind: 'listRef', range: 'A2:A5' }
  const answer = await edit(shop, [
    on('insert_rows', 'Sales', { row: 1, count: 1 }),
    on('set_data_validation', 'Sales', { range: 'F2:F5', validation }),
  ])
  const { sheets } = await contentOf(bytesOf(answer))
  expect(sheets[0]!.validations).toContainEqual({
    places: [{ sheet: 'Sales', range: 'F3:F6' }],
    type: 'list',
    formulas: ['$A$3:$A$6'],
  })
})

test('a sheet that is written in two ways is one sheet, and an error is none', async () => {
  const cells = { A1: 10, B1: 20, A2: 100, B2: { formula: 'IF(A1="",#VALUE!,1)', value: 1 } }
  const source = workbookOf({
    sheets: [
      { name: 'Data', cells },
      { name: 'Value', cells: {} },
    ],
  })
  const answer = await edit(source, [
    on('insert_rows', 'Data', { row: 1, count: 1 }),
    { op: 'rename_sheet', sheet: 'Value', name: 'Amounts' },
    set('Data', 'C1', '=Data!A1+DATA!B1'),
    set('Data', 'C2', '=IF(A1<0,#NUM!,Data!A2)'),
  ])
  expect(await formulasOf(answer)).toEqual({
    'Data!C2': '=Data!A2+Data!B2',
    'Data!B3': '=IF(A2="",#VALUE!,1)',
    'Data!C3': '=IF(A2<0,#NUM!,Data!A3)',
  })
})

test.each(['copy_range', 'move_range'])(
  '%s to one cell means as many cells as it takes',
  async (op) => {
    const copy = on(op, 'Report', { source: 'A1:A3', target: 'E1' })
    expect(changesOf(await edit(shop, [copy]))).toContainEqual({
      edit: 0,
      before: { sheet: 'Report', range: 'E1:E3' },
      after: { sheet: 'Report', range: 'E1:E3' },
    })
    const across = on(op, 'Report', { sourceSheet: 'Sales', source: 'A1:A3', target: 'E1' })
    expect(
      await edit(shop, [on('insert_rows', 'Report', { row: 2, count: 1 }), across]),
    ).toMatchObject({ status: 'failed', edit: 1, step: 'address', earlierEdit: 0 })
  },
)

test('a filtered copy is refused when it would leave out what a formula gives', async () => {
  const copy = { source: 'A2:D5', target: 'H2', filterColumn: 'A', filterValues: ['Jan'] }
  expect(await edit(shop, [on('copy_range', 'Sales', copy)])).toMatchObject({
    status: 'unsupported',
    edit: 0,
    reason: expect.stringContaining('D2 has one'),
  })
})

test('what stands in rows of another sheet is taken from there', async () => {
  const made = on('insert_rows', 'Stock list', { row: 2, count: 1, as: 'new' })
  const given = on('set_cell', 'Stock list', {
    address: { created: 'new', range: 'A1' },
    value: 'Hat',
  })
  const take = { source: { created: 'new', range: 'A1' }, target: 'F1' }
  const answer = await edit(shop, [made, given, on('copy_range', 'Report', take)])
  expect(await valuesOf(answer)).toMatchObject({ 'Report!F1': 'Hat', 'Report!A1': 'Sales' })
  const wrong = on('copy_range', 'Report', { ...take, sourceSheet: 'Sales' })
  expect(await edit(shop, [made, given, wrong])).toMatchObject({
    status: 'failed',
    edit: 2,
    step: 'address',
  })
})

test('values and copies do not go beyond the rows that an edit made', async () => {
  const made = on('insert_rows', 'Report', { row: 2, count: 1, as: 'new' })
  const place = { created: 'new', range: 'A1' }
  for (const beyond of [
    on('set_range', 'Report', { start: place, values: [[1], [2]] }),
    on('copy_range', 'Report', { source: 'A7:A8', target: place }),
  ])
    expect(await edit(shop, [made, beyond])).toMatchObject({
      status: 'failed',
      edit: 1,
      step: 'address',
      reason: expect.stringContaining('"new" has 1 rows'),
    })
})

test('what an edit puts in follows the rows that later edits move on another sheet', async () => {
  const answer = await edit(shop, [
    on('add_conditional_format', 'Report', {
      range: 'B1:B2',
      rule: { kind: 'formula', formula: '=Sales!$B$5>100', format: { bold: true } },
    }),
    on('set_data_validation', 'Report', {
      range: 'D1',
      validation: { kind: 'formula', formula: '=D1<Sales!$C$5' },
    }),
    on('set_hyperlink', 'Report', { address: 'A2', target: '#Sales!B5' }),
    { op: 'add_defined_name', name: 'April', ref: 'Sales!$B$5' },
    on('insert_rows', 'Sales', { row: 4, count: 2 }),
    { op: 'rename_sheet', sheet: 'Sales', name: 'Sold' },
  ])
  const { sheets, names } = await contentOf(bytesOf(answer))
  const report = JSON.stringify(sheets.find(({ place }) => place.sheet === 'Report'))
  expect(report).toContain('Sold!$B$7>100')
  expect(report).toContain('D1<Sold!$C$7')
  expect(report).toContain('#Sold!B7')
  expect(names).toContainEqual({ name: 'April', ref: 'Sold!$B$7' })
})

test('a range to the last row stays in the sheet, and the print settings get the new name', async () => {
  const file = workbookOf({
    names:
      '<definedName name="_xlnm.Print_Titles" localSheetId="0">Data!$1:$1</definedName><definedName name="_xlnm.Print_Area" localSheetId="0">Data!$A$1:$B$4</definedName>',
    sheets: [
      {
        name: 'Data',
        cells: { A1: 'x', B2: 1 },
        after:
          '<dataValidations count="1"><dataValidation type="whole" operator="greaterThan" sqref="B2:B1048576"><formula1>0</formula1></dataValidation></dataValidations>',
      },
    ],
  })
  const answer = await edit(file, [
    on('insert_rows', 'Data', { row: 2, count: 3 }),
    { op: 'rename_sheet', sheet: 'Data', name: 'More data' },
  ])
  expect(answer.status).toBe('done')
})

test('a quoted sheet name with an inch mark moves like any other', async () => {
  const file = workbookOf({
    sheets: [
      { name: '24" Monitors', cells: { A5: 7, B1: 'x' } },
      { name: 'Sum', cells: { A1: { formula: `'24" Monitors'!A5&"!"`, value: '7!' } } },
    ],
  })
  const answer = await edit(file, [
    on('insert_rows', '24" Monitors', { row: 2, count: 1 }),
    set('Sum', 'A2', `='24" Monitors'!A5`),
    { op: 'rename_sheet', sheet: '24" Monitors', name: '27" Monitors' },
  ])
  expect(await formulasOf(answer)).toEqual({
    'Sum!A1': `='27" Monitors'!A6&"!"`,
    'Sum!A2': `='27" Monitors'!A6`,
  })
})

describe('cells that one formula fills', () => {
  const file = workbookOf({
    sheets: [
      {
        name: 'Data',
        cells: { A1: 1, A2: 2, A3: 3, C1: 0, C2: 4, C3: 6, D9: 'x' },
      },
    ],
  })
  const filled = withPart(file, 'xl/worksheets/sheet1.xml', (xml) =>
    xml.replace(
      '<c r="C1"><v>0</v></c>',
      '<c r="C1"><f t="array" ref="C1:C3">A1:A3*2</f><v>2</v></c>',
    ),
  )
  test.each<[string, Edit]>([
    ['one of them changes', set('Data', 'C2', 5)],
    ['some of them are cleared', on('clear_range', 'Data', { range: 'C2:C3' })],
    ['they are copied', on('copy_range', 'Data', { source: 'C1:C3', target: 'E1' })],
    ['they are sorted', on('sort_range', 'Data', { range: 'A1:C3', byColumn: 'A', order: 'desc' })],
    ['a row comes between them', on('insert_rows', 'Data', { row: 2, count: 1 })],
    ['one of their rows goes', on('delete_rows', 'Data', { row: 3, count: 1 })],
  ])('are not supported when %s', async (_, each) => {
    expect(await edit(filled, [each])).toMatchObject({
      status: 'unsupported',
      edit: 0,
      reason: expect.stringContaining('Data!C1:C3'),
    })
  })
  test('move as a whole, and are gone when all of them are cleared', async () => {
    const moved = await edit(filled, [
      on('insert_rows', 'Data', { row: 1, count: 1 }),
      set('Data', 'A1', 10),
    ])
    expect(await valuesOf(moved)).toMatchObject({ 'Data!C2': 20, 'Data!C3': 4, 'Data!C4': 6 })
    const cleared = await edit(filled, [
      on('clear_range', 'Data', { range: 'C1:C3' }),
      set('Data', 'C2', 5),
    ])
    expect(await valuesOf(cleared)).toMatchObject({ 'Data!C2': 5 })
    const plain = [on('clear_range', 'Data', { range: 'C1:C3' }), set('Data', 'C1', '=A1*10')]
    expect(await valuesOf(await edit(filled, plain))).toMatchObject({ 'Data!C1': 10 })
    const over = on('set_range', 'Data', { range: 'C1:C3', values: [['=A1*10'], [10], [10]] })
    expect(await edit(filled, [over])).toMatchObject({ status: 'failed', step: 'check' })
  })
})

test('a what-if data table is not supported', async () => {
  const file = withPart(
    workbookOf({ sheets: [{ name: 'Data', cells: { A1: 1, B2: 2 } }] }),
    'xl/worksheets/sheet1.xml',
    (xml) =>
      xml.replace(
        '<c r="B2"><v>2</v></c>',
        '<c r="B2"><f t="dataTable" ref="B2:B3" dt2D="0" dtr="0" r1="A1"/><v>2</v></c>',
      ),
  )
  expect(await edit(file, [set('Data', 'A1', 2)])).toMatchObject({
    status: 'unsupported',
    edit: null,
    reason: expect.stringContaining('data table'),
  })
})

describe('a reference that GenOffice leaves as it is', () => {
  const linked = withPart(shop, 'xl/drawings/drawing1.xml', (xml) =>
    xml.replace(
      '</xdr:wsDr>',
      '<xdr:oneCellAnchor><xdr:from><xdr:col>9</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="900000" cy="300000"/><xdr:sp macro="" textlink="Report!$B$3"><xdr:nvSpPr><xdr:cNvPr id="9" name="Linked"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:sp><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>',
    ),
  )
  test.each<[string, Edit]>([
    ['its cell moves', on('insert_rows', 'Report', { row: 1, count: 1 })],
    ['its sheet gets another name', { op: 'rename_sheet', sheet: 'Report', name: 'All' }],
    ['its sheet goes', { op: 'delete_sheet', sheet: 'Report' }],
  ])('is not supported when %s', async (_, each) => {
    expect(await edit(linked, [each])).toMatchObject({
      status: 'unsupported',
      edit: 0,
      reason: expect.stringContaining('Report!$B$3'),
    })
  })
  test('is in nobody’s way otherwise', async () => {
    const answer = await edit(linked, [
      on('insert_rows', 'Report', { row: 6, count: 1 }),
      on('insert_rows', 'Sales', { row: 1, count: 1 }),
    ])
    expect(answer.status).toBe('done')
  })
})

test('a page break goes with its row, and is found when it stays behind', async () => {
  const file = workbookOf({
    sheets: [
      {
        name: 'Data',
        cells: { A1: 1, A9: 2 },
        after:
          '<rowBreaks count="1" manualBreakCount="1"><brk id="5" max="16383" man="1"/></rowBreaks>',
      },
    ],
  })
  const inserted = [on('insert_rows', 'Data', { row: 2, count: 1 })]
  expect(await edit(file, inserted)).toMatchObject({ status: 'done' })
  const behind = (saved: Uint8Array) =>
    withPart(saved, 'xl/worksheets/sheet1.xml', (xml) => xml.replace('<brk id="6"', '<brk id="5"'))
  expect(await edit(file, inserted, behind)).toMatchObject({
    status: 'failed',
    step: 'check',
    reason: expect.stringContaining('rowBreaks'),
  })
})

test('a page break at the end of the sheet goes when a row pushes it out', async () => {
  const file = workbookOf({
    sheets: [
      {
        name: 'Data',
        cells: { A1: 1 },
        after:
          '<rowBreaks count="1" manualBreakCount="1"><brk id="1048575" max="16383" man="1"/></rowBreaks>',
      },
    ],
  })
  const inserted = [on('insert_rows', 'Data', { row: 1, count: 1 })]
  expect(await edit(file, inserted)).toMatchObject({ status: 'done' })
})

test('cells that share one formula are read as formulas', async () => {
  const cells = { A1: 1, A2: 2, A3: 3, B1: { formula: 'A1*2', value: 2 }, B2: 4, B3: 6 }
  const file = withPart(
    workbookOf({ sheets: [{ name: 'Data', cells }] }),
    'xl/worksheets/sheet1.xml',
    (xml) =>
      xml
        .replace('<f>A1*2</f>', '<f t="shared" ref="B1:B3" si="0">A1*2</f>')
        .replace('<v>4</v>', '<f t="shared" si="0"/><v>4</v>')
        .replace('<v>6</v>', '<f t="shared" si="0"/><v>6</v>'),
  )
  const copied = await edit(file, [
    on('copy_range', 'Data', { source: 'B1:B3', target: 'C1' }),
    set('Data', 'B2', 4),
    set('Data', 'A2', 50),
  ])
  expect(await formulasOf(copied)).toEqual({
    'Data!B1': '=A1*2',
    'Data!B3': '=A3*2',
    'Data!C1': '=B1*2',
    'Data!C2': '=B2*2',
    'Data!C3': '=B3*2',
  })
  expect(await valuesOf(copied)).toMatchObject({ 'Data!B2': 4, 'Data!C3': 12 })
  const converted = await edit(file, [on('convert_to_values', 'Data', { range: 'B1:B3' })])
  expect(await formulasOf(converted)).toEqual({})
})

test('a link in the file means the first file, however it is written', async () => {
  const before = [
    { op: 'rename_sheet', sheet: 'Sales', name: 'Sold' },
    on('insert_rows', 'Sales', { row: 2, count: 1 }),
    on('insert_rows', 'Report', { row: 2, count: 1 }),
  ]
  const linkTo = async (target: string) => {
    const answer = await edit(shop, [
      ...before,
      on('set_hyperlink', 'Report', { address: 'A8', target }),
    ])
    const { sheets } = await contentOf(bytesOf(answer))
    return sheets.find(({ place }) => place.sheet === 'Report')!.links[0]
  }
  const place = { sheet: 'Report', range: 'A9' }
  expect(await linkTo('sales!b5')).toEqual({ place, target: '#Sold!B6' })
  expect(await linkTo('#B3')).toEqual({ place, target: '#B4' })
  expect(await linkTo('Sales!Total')).toEqual({ place, target: '#Sold!Total' })
  expect(await linkTo('https://example.com/a!b')).toEqual({
    place,
    target: 'https://example.com/a!b',
  })
})

test('a sheet that a link leads to is not deleted without a word', async () => {
  expect(await edit(shop, [{ op: 'delete_sheet', sheet: 'Report' }])).toMatchObject({
    status: 'failed',
    step: 'check',
    reason: expect.stringContaining('Report'),
  })
  const answer = await edit(shop, [
    on('set_hyperlink', 'Sales', { address: 'A7', target: null }),
    { op: 'delete_sheet', sheet: 'Report' },
  ])
  expect(answer.status).toBe('done')
})

test('a tab goes where a sheet of the file or a new one is, and nowhere else', async () => {
  const intro = [
    { op: 'add_sheet', name: 'Intro', as: 'intro' },
    { op: 'move_sheet', sheet: { created: 'intro' }, position: 1 },
  ]
  const answer = await edit(shop, [
    ...intro,
    { op: 'move_sheet', sheet: 'Report', position: { created: 'intro' } },
  ])
  const { sheets } = await contentOf(bytesOf(answer))
  expect(sheets.map(({ place }) => place.sheet)).toEqual([
    'Report',
    'Intro',
    'Sales',
    'Stock list',
    'Terms',
  ])
  for (const position of [0, 5, 'last'])
    expect(await edit(shop, [{ op: 'move_sheet', sheet: 'Sales', position }])).toMatchObject({
      status: 'failed',
      step: 'address',
    })
})

test('a chart goes beside its data, in whatever order the fields come', async () => {
  const answer = await edit(shop, [
    {
      op: 'add_chart',
      sheet: 'Stock list',
      chartType: 'column',
      columns: ['A', 'C'],
      dataRange: 'A2:C4',
    },
  ])
  expect(changesOf(answer)).toEqual([
    { edit: 0, before: null, after: { sheet: 'Stock list', range: 'E2' } },
  ])
})

test('a filtered copy takes the first cell of where it goes', async () => {
  const answer = await edit(shop, [
    on('copy_range', 'Stock list', {
      source: 'A2:B4',
      target: 'F1',
      filterColumn: 'A',
      filterValues: ['Cup'],
    }),
  ])
  const values = await valuesOf(answer)
  expect(values).toMatchObject({ 'Stock list!F1': 'Cup', 'Stock list!G1': 7 })
  expect(values['Stock list!F2']).toBeUndefined()
})

test('new rows have no whole columns', async () => {
  const answer = await edit(shop, [
    { ...on('insert_rows', 'Sales', { row: 3, count: 2 }), as: 'new' },
    on('set_formula', 'Report', { address: 'C1', formula: '=SUM(new!B:B)' }),
  ])
  expect(answer).toMatchObject({ status: 'failed', step: 'address', edit: 1 })
})
