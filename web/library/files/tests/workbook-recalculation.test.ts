import { describe, expect, test } from 'vitest'
import type { Edit, EditAnswer } from '../contract'
import { withPart } from './decks'
import { bytesOf } from './library'
import { openSession, workbookIn } from './session'
import {
  calculatedIn,
  changesOf,
  on,
  PIXEL,
  quarters,
  set,
  shop,
  valuesIn,
  workbookOf,
  type CellGiven,
} from './workbooks'

const { edit, read } = openSession()
const valuesOf = async (answer: EditAnswer) => valuesIn(workbookIn(await read(bytesOf(answer))))
const oneSheet = (cells: Readonly<Record<string, CellGiven>>, more: object = {}) =>
  workbookOf({ sheets: [{ name: 'Sales', cells }], ...more })
const allowing = (source: Uint8Array, edits: readonly Edit[]) =>
  edit(source, edits, undefined, { allowStaleFormulas: true })

describe('what depends on an edit is calculated and named', () => {
  test('over sheets, names and other formulas, and nothing else is', async () => {
    const answer = await edit(shop, [set('Sales', 'B5', 500), set('Stock list', 'B3', 17)])
    expect(await valuesOf(answer)).toMatchObject({
      'Sales!D5': 150,
      'Sales!B7': 1100,
      'Sales!D7': 480,
      'Report!B1': 1100,
      'Report!B2': 500,
      'Report!B3': 1000,
      'Report!B4': 31,
      'Report!B6': 550,
      'Report!B7': 13.2,
    })
    expect(calculatedIn(answer).sort()).toEqual(
      ['D5', 'B7', 'D7']
        .map((address) => `Sales!${address}`)
        .concat(['B1', 'B2', 'B3', 'B4', 'B6'].map((address) => `Report!${address}`))
        .sort(),
    )
    expect(changesOf(answer)).toContainEqual({
      edit: null,
      before: { sheet: 'Report', range: 'B1' },
      after: { sheet: 'Report', range: 'B1' },
    })
  })

  test('where it is after the edits, with the place it came from', async () => {
    const answer = await edit(shop, [
      on('insert_rows', 'Report', { row: 1, count: 2 }),
      { op: 'rename_sheet', sheet: 'Report', name: 'Summary' },
      set('Sales', 'B2', 101),
    ])
    expect(changesOf(answer)).toContainEqual({
      edit: null,
      before: { sheet: 'Report', range: 'B6' },
      after: { sheet: 'Summary', range: 'B8' },
    })
  })

  test('but not when it still shows the same', async () => {
    expect(calculatedIn(await edit(shop, [set('Sales', 'B2', 100)]))).toEqual([])
    expect(calculatedIn(await edit(shop, [set('Sales', 'A2', 'January')]))).toEqual([])
    expect(
      calculatedIn(await edit(shop, [on('insert_rows', 'Sales', { row: 1, count: 3 })])),
    ).toEqual([])
  })

  test('when rows go out of a range and come into one', async () => {
    const answer = await edit(shop, [
      on('delete_rows', 'Sales', { row: 3, count: 1 }),
      on('insert_rows', 'Sales', { row: 5, count: 1, as: 'new' }),
      { op: 'set_cell', address: { created: 'new', range: 'B1' }, value: 1000 },
    ])
    expect(await valuesOf(answer)).toMatchObject({ 'Sales!B7': 1800, 'Report!B1': 1800 })
    expect(calculatedIn(answer)).toEqual(
      expect.arrayContaining(['Sales!B7', 'Sales!C7', 'Report!B1', 'Report!B2']),
    )
  })

  test('when nothing but a deletion changes it', async () => {
    const source = oneSheet(
      {
        A1: 10,
        A2: 20,
        A3: 30,
        B1: { formula: 'SUM(A1:A3)', value: 60 },
        C1: { formula: 'SUM(A:A)', value: 60 },
        D1: { formula: 'SUM(All)', value: 60 },
      },
      { names: '<definedName name="All">Sales!$A:$A</definedName>' },
    )
    const answer = await edit(source, [on('delete_rows', 'Sales', { row: 2, count: 1 })])
    expect(await valuesOf(answer)).toMatchObject({
      'Sales!B1': 40,
      'Sales!C1': 40,
      'Sales!D1': 40,
    })
    expect(calculatedIn(answer).sort()).toEqual(['Sales!B1', 'Sales!C1', 'Sales!D1'])
  })

  test('when the ends of a range are named one by one', async () => {
    const source = oneSheet(
      {
        A1: 10,
        A2: 20,
        A3: 30,
        B1: { formula: 'SUM(Sales!A1:Sales!A3)', value: 60 },
        B2: { formula: 'SUM(A1:End)', value: 60 },
      },
      { names: '<definedName name="End">Sales!$A$3</definedName>' },
    )
    const answer = await allowing(source, [set('Sales', 'A2', 21)])
    expect(calculatedIn(answer)).toEqual(['Sales!B2'])
    expect(answer).toMatchObject({ staleFormulas: [{ sheet: 'Sales', range: 'B1' }] })
  })

  test('when a name or a table gets another meaning', async () => {
    const answer = await edit(shop, [
      { op: 'add_defined_name', name: 'Total', ref: 'Sales!$C$2:$C$5' },
      on('delete_rows', 'Stock list', { row: 3, count: 1 }),
    ])
    expect(await valuesOf(answer)).toMatchObject({
      'Report!B1': 620,
      'Report!B4': 14,
      'Report!B6': 310,
    })
  })

  test('to an error, when that is the result', async () => {
    const answer = await edit(shop, [
      set('Report', 'C1', '=B1/B9'),
      set('Report', 'C2', '=C1+1'),
      set('Sales', 'B2', 'none'),
    ])
    expect(await valuesOf(answer)).toMatchObject({
      'Report!C1': '#DIV/0!',
      'Report!C2': '#DIV/0!',
      'Sales!D2': '#VALUE!',
    })
  })

  test('also when its references are made while it is calculated', async () => {
    const book = oneSheet({
      A1: 1,
      A2: 2,
      B1: { formula: 'INDIRECT("A"&1)*10', value: 10 },
      B2: { formula: 'SUM(OFFSET(A1,0,0,2,1))', value: 3 },
    })
    const answer = await edit(book, [set('Sales', 'A1', 5)])
    expect(await valuesOf(answer)).toMatchObject({ 'Sales!B1': 50, 'Sales!B2': 7 })
  })
})

test.each(['x-1', '표'])(
  'a formula keeps no old value in a sheet that GenOffice does not write, with the prefix %s',
  async (prefix) => {
    const report = { B1: { formula: 'Sales!A1*2', value: 2 } }
    const sheets = [
      { name: 'Sales', cells: { A1: 1 } },
      { name: 'Report', cells: report },
    ]
    const source = withPart(workbookOf({ sheets }), 'xl/worksheets/sheet2.xml', (xml) =>
      xml.replace(/<(\/?)(?=\w)/g, `<$1${prefix}:`).replace(' xmlns=', ` xmlns:${prefix}=`),
    )
    expect(await edit(source, [set('Sales', 'A1', 5)])).toMatchObject({
      status: 'failed',
      step: 'save',
      reason: expect.stringContaining('Report'),
    })
  },
)

test.each(['<!-- <row r="99"> -->', '<?note <row r="99"> ?>'])(
  'a formula is calculated behind %s, which is no row',
  async (note) => {
    const book = oneSheet({ A1: 1, B1: { formula: 'A1*2', value: 2 } })
    const source = withPart(book, 'xl/worksheets/sheet1.xml', (xml) =>
      xml.replace('<c r="B1"', `${note}$&`),
    )
    const answer = await edit(source, [set('Sales', 'A1', 5)])
    expect(await valuesOf(answer)).toMatchObject({ 'Sales!B1': 10 })
  },
)

test('a formula many rows below in a wide sheet is calculated as well', async () => {
  const cells = {
    A1: 2,
    XFD1: 1,
    A40: { formula: 'A1*2', value: 4 },
    A80: { formula: 'A40+XFD1', value: 5 },
    A90: 'below',
  }
  const answer = await edit(oneSheet(cells), [set('Sales', 'A1', 10)])
  const now = { 'Sales!A1': 10, 'Sales!A40': 20, 'Sales!A80': 21, 'Sales!A90': 'below' }
  expect(await valuesOf(answer)).toEqual({ ...now, 'Sales!XFD1': 1 })
  expect(calculatedIn(answer).sort()).toEqual(['Sales!A40', 'Sales!A80'])
})

test('a sum takes in as many cells as it looks at, whatever its last range says', async () => {
  const sum = (range: string, value: number) =>
    oneSheet({
      A1: 'a',
      A2: 'a',
      B1: 1,
      B2: 2,
      C1: { formula: `SUMIF(A1:A2,"a",${range})`, value },
    })
  const change = [set('Sales', 'B2', 20)]
  expect(await valuesOf(await edit(sum('B1:B2', 3), change))).toMatchObject({ 'Sales!C1': 21 })
  expect(await edit(sum('B1', 3), change)).toMatchObject({
    status: 'failed',
    step: 'recalculate',
    places: [{ sheet: 'Sales', range: 'C1' }],
  })
  expect((await edit(sum('B1', 3), [set('Sales', 'D9', 1)])).status).toBe('done')
})

test('a picture in a cell changes what a formula finds there', async () => {
  const file = oneSheet({
    A2: 1,
    B1: { formula: 'IF(ISBLANK(A1),"empty","full")', value: 'empty' },
  })
  const picture = on('add_image', 'Sales', { path: PIXEL, anchorCell: 'A1', placement: 'inCell' })
  const answer = await edit(file, [picture])
  expect(await valuesOf(answer)).toMatchObject({ 'Sales!B1': 'full' })
  expect(calculatedIn(answer)).toEqual(['Sales!B1'])
})

test('TRUE stays TRUE when a formula becomes its value', async () => {
  const file = oneSheet({
    A1: 10,
    B1: { formula: 'A1>5' },
    C1: { formula: 'IF(B1,1,0)', value: 1 },
  })
  const answer = await edit(file, [on('convert_to_values', 'Sales', { range: 'B1' })])
  expect(await valuesOf(answer)).toMatchObject({ 'Sales!B1': true, 'Sales!C1': 1 })
})

test.each(['fonts', 'fills', 'borders', 'cellStyleXfs', 'cellStyles'])(
  'a workbook without the list %s, which may be left out, is calculated',
  async (list) => {
    const styled = oneSheet({ A1: 5, B1: { formula: 'A1*2', value: 10 } })
    const file = withPart(styled, 'xl/styles.xml', (xml) => {
      const without = xml.replace(new RegExp(`<${list}\\b.*?</${list}>`, 's'), '')
      expect(without).not.toBe(xml)
      return without
    })
    expect(await valuesOf(await edit(file, [set('Sales', 'A1', 7)]))).toMatchObject({
      'Sales!B1': 14,
    })
  },
)

test('what GenOffice calculates itself is refused in a workbook that counts from 1904', async () => {
  const file = oneSheet(
    { A1: 44561, B1: { formula: 'YEAR(A1)', value: 2026 } },
    { settings: '<workbookPr date1904="1"/>' },
  )
  const convert = on('convert_to_values', 'Sales', { range: 'B1' })
  expect(await edit(file, [convert])).toMatchObject({ status: 'unsupported', edit: 0 })
})

describe('a formula that can not be calculated', () => {
  test('is found through a name of another sheet, and on a copy of its sheet', async () => {
    const local = workbookOf({
      names: '<definedName name="Local" localSheetId="1">$A$1</definedName>',
      sheets: [
        { name: 'One', cells: { A1: 1, B1: { formula: 'Two!Local*5', value: 50 } } },
        { name: 'Two', cells: { A1: 10 } },
      ],
    })
    expect(await edit(local, [set('Two', 'A1', 100)])).toMatchObject({
      status: 'failed',
      places: [{ sheet: 'One', range: 'B1' }],
    })
    const file = oneSheet({ A1: 5, B1: { formula: 'TEXT(A1,"mmss.0")', value: '20:34.5' } })
    const copy = { op: 'duplicate_sheet', sheet: 'Sales', name: 'Copy' }
    expect(await edit(file, [copy, set('Copy', 'A1', 6)])).toMatchObject({
      status: 'failed',
      places: [{ sheet: 'Copy', range: 'B1' }],
    })
  })
  test('is one that may fill more cells behind an empty text', async () => {
    const file = withPart(
      oneSheet({
        A1: 1,
        A2: 2,
        A3: '',
        A4: 4,
        E1: 1,
        E2: 1,
        E3: 0,
        E4: 0,
        B1: { formula: 'X', value: 1 },
        B2: 2,
      }),
      'xl/worksheets/sheet1.xml',
      (xml) =>
        xml.replace('<f>X</f>', '<f t="array" ref="B1:B2">_xlfn._xlws.FILTER(A1:A4,E1:E4=1)</f>'),
    )
    const more = on('set_range', 'Sales', { range: 'E3:E4', values: [[1], [1]] })
    expect(await edit(file, [more])).toMatchObject({ status: 'failed', step: 'recalculate' })
  })

  test.each(['<phoneticPr fontId="0"/>', '<rPh sb="0" eb="1"><t>ka</t></rPh>', '<r/>'])(
    'is one that may fill more cells behind the text %s, which is empty',
    async (text) => {
      const sales = { A1: 1, B1: 7, A2: 1, B2: 'shared' }
      const report = { A1: { formula: 'X', value: 7 }, C1: 2 }
      const link =
        '<Relationship Id="rIdTexts" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
      const filter = '_xlfn._xlws.FILTER(Sales!B1:B2,Sales!A1:A2=C1)'
      const changes: Record<string, (xml: string) => string> = {
        'xl/_rels/workbook.xml.rels': (xml) =>
          xml.replace('</Relationships>', `${link}</Relationships>`),
        'xl/worksheets/sheet1.xml': (xml) =>
          xml.replace(/ t="inlineStr"><is>.*?<\/is>/, ' t="s"><v>0</v>'),
        'xl/worksheets/sheet2.xml': (xml) =>
          xml.replace('<f>X</f>', `<f t="array" ref="A1">${filter}</f>`),
      }
      const texts = `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si>${text}</si></sst>`
      const book = workbookOf({
        sheets: [
          { name: 'Sales', cells: sales },
          { name: 'Report', cells: report },
        ],
        parts: { 'xl/sharedStrings.xml': texts },
      })
      const source = Object.entries(changes).reduce(
        (file, [part, change]) => withPart(file, part, change),
        book,
      )
      expect(await edit(source, [set('Report', 'C1', 1)])).toMatchObject({
        status: 'failed',
        step: 'recalculate',
      })
    },
  )

  const withRate: Edit[] = [set('Report', 'B8', 20), set('Report', 'C1', '=B7+1')]

  test('is refused, with the cells and the formulas', async () => {
    expect(await edit(shop, withRate)).toEqual({
      status: 'failed',
      edit: null,
      step: 'recalculate',
      earlierEdit: null,
      reason: expect.stringContaining('Report!C1 (=B7+1), Report!B7 (=B8*(1+Rate))'),
      places: [
        { sheet: 'Report', range: 'C1' },
        { sheet: 'Report', range: 'B7' },
      ],
    })
  })

  test('comes with the file and the list when the caller takes it so', async () => {
    const answer = await allowing(shop, [...withRate, set('Sales', 'B2', 200)])
    expect(answer).toMatchObject({
      status: 'done',
      staleFormulas: [
        { sheet: 'Report', range: 'C1' },
        { sheet: 'Report', range: 'B7' },
      ],
    })
    expect(await valuesOf(answer)).toMatchObject({
      'Report!B1': 1100,
      'Report!B7': 13.2,
      'Report!B8': 20,
    })
    expect(calculatedIn(answer)).not.toContain('Report!B7')
  })

  test('stands in nobody’s way when no edit touches it', async () => {
    const answer = await edit(shop, [set('Sales', 'B2', 200)])
    expect(answer).not.toHaveProperty('staleFormulas')
    expect(await valuesOf(answer)).toMatchObject({ 'Report!B7': 13.2 })
  })

  const korean = '재고'
  test.each<[string, Uint8Array, Edit, string]>([
    [
      'a name of one sheet',
      oneSheet(
        { A1: 1, B1: { formula: 'SUM(Sales!Local)', value: 1 } },
        { names: '<definedName name="Local" localSheetId="0">Sales!$A$1:$A$2</definedName>' },
      ),
      set('Sales', 'A1', 5),
      'B1',
    ],
    [
      'a table with a Korean name',
      workbookOf({
        sheets: [
          {
            name: 'Sales',
            cells: { A1: 'n', A2: 1, A3: 2, C1: { formula: `SUM(${korean}[n])`, value: 3 } },
            after: '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>',
            links: { rId1: ['table', '../tables/table1.xml'] },
          },
        ],
        parts: {
          'xl/tables/table1.xml': `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="${korean}" displayName="${korean}" ref="A1:A3" totalsRowShown="0"><autoFilter ref="A1:A3"/><tableColumns count="1"><tableColumn id="1" name="n"/></tableColumns></table>`,
        },
      }),
      set('Sales', 'A2', 5),
      'C1',
    ],
    ['a function nobody has', oneSheet({ A1: 1 }), set('Sales', 'B1', '=NOSUCH(A1)'), 'B1'],
    [
      'dates that count from 1904',
      oneSheet(
        { A1: 1, B1: { formula: 'A1+1', value: 2 } },
        { settings: '<workbookPr date1904="1"/>' },
      ),
      set('Sales', 'A1', 5),
      'B1',
    ],
  ])('is found when it uses %s', async (_, book, change, range) => {
    expect(await edit(book, [change])).toMatchObject({
      status: 'failed',
      step: 'recalculate',
      places: [{ sheet: 'Sales', range }],
    })
    expect(await allowing(book, [change])).toMatchObject({
      status: 'done',
      staleFormulas: [{ sheet: 'Sales', range }],
    })
  })

  test.each<[string, number]>([
    ['an error', 0],
    ['another number', 10],
  ])('is found when it fills cells beside its own, with %s', async (_, value) => {
    const cells = { A1: 2, A2: 5, B1: { formula: '10/A1:A2', value: 5 } }
    const source = withPart(oneSheet({ ...cells, B2: 2 }), 'xl/worksheets/sheet1.xml', (xml) =>
      xml.replace('<f>10/', '<f t="array" ref="B1:B2">10/'),
    )
    expect(await edit(source, [set('Sales', 'A2', value)])).toMatchObject({
      status: 'failed',
      step: 'recalculate',
      places: [{ sheet: 'Sales', range: 'B1' }],
    })
  })

  test('is found when it adds cells of several sheets with one reference', async () => {
    expect(await edit(quarters, [set('Feb', 'A2', 100)])).toMatchObject({
      status: 'failed',
      step: 'recalculate',
      places: [{ sheet: 'Sum', range: 'A1' }],
    })
  })
})
