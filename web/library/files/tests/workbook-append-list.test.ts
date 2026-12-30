import { describe, expect, test } from 'vitest'
import type { Edit } from '../contract'
import { bytesOf, sample, xmlOf } from './library'
import { before, linked, withParts } from './parts'
import { openSession, workbookIn } from './session'
import {
  calculatedIn,
  changesOf,
  formulasIn,
  on,
  set,
  shop,
  valuesIn,
  withTheme,
  workbookOf,
} from './workbooks'

const { edit, read, capabilities } = openSession()
const contentOf = async (file: Uint8Array) => workbookIn(await read(file))
const append = (bytes: Uint8Array | string, as?: string): Edit => ({
  op: 'append_document',
  bytes,
  ...(as && { as }),
})
const made = async (source: Uint8Array, ...edits: Edit[]) => bytesOf(await edit(source, edits))

const WORKBOOK = 'xl/workbook.xml'
const LINKS = 'xl/_rels/workbook.xml.rels'
const sheet = (number: number) => `xl/worksheets/sheet${number}.xml`
const sheetLinks = (number: number) => `xl/worksheets/_rels/sheet${number}.xml.rels`
const book = (name: string, cells: Parameters<typeof workbookOf>[0]['sheets'][0]['cells']) =>
  workbookOf({ sheets: [{ name, cells }] })
const plain = book('Data', { A1: 1, A2: { formula: 'A1+1', value: 2 } })
const second = book('Data', {
  A1: 10,
  A2: 20,
  A3: 30,
  B3: { formula: 'SUM(A1:A3)', value: 60 },
})
const inSecond = (name = 'Data') => ({ created: 'more', sheet: name })
const inMore = (op: string, more: object): Edit => ({ op, sheet: inSecond(), ...more })
const say = (address: string, value: unknown): Edit => inMore('set_cell', { address, value })

describe('in one list with other edits', () => {
  test('finds a cell of either file as it was passed in, whatever came between', async () => {
    const list: Edit[] = [
      on('insert_rows', 'Data', { row: 1, count: 2 }),
      { op: 'rename_sheet', sheet: 'Data', name: 'First' },
      append(second, 'more'),
      inMore('insert_rows', { row: 2, count: 1, as: 'new' }),
      say('A2', 21),
      say('A3', '=A1+A2'),
      set('Data', 'A1', 5),
      { op: 'set_cell', sheet: inSecond(), address: { created: 'new', range: 'A1' }, value: 1 },
    ]
    const now = await contentOf(await made(plain, ...list))
    expect(formulasIn(now)).toEqual({
      'First!A4': '=A3+1',
      'Data!A4': '=A1+A3',
      'Data!B4': '=SUM(A1:A4)',
    })
    expect(valuesIn(now)).toMatchObject({
      'First!A3': 5,
      'First!A4': 6,
      'Data!A2': 1,
      'Data!A3': 21,
      'Data!A4': 31,
      'Data!B4': 63,
    })
  })

  test('takes the name of a sheet in the new file in a formula', async () => {
    const now = await contentOf(
      await made(
        plain,
        append(second, 'more'),
        inMore('insert_rows', { row: 1, count: 1 }),
        set('Data', 'B1', "='Data (2)'!A3+Data!A1"),
        set('Data (2)', 'C1', '=Data!A2'),
      ),
    )
    expect(formulasIn(now)).toMatchObject({
      'Data!B1': "='Data (2)'!A4+Data!A1",
      'Data (2)!C2': '=Data!A2',
    })
    expect(valuesIn(now)).toMatchObject({ 'Data!B1': 31, 'Data (2)!C2': 2 })
  })

  test('moves, copies, renames and deletes sheets of the second file', async () => {
    const now = await contentOf(
      await made(
        shop,
        append(shop, 'more'),
        { op: 'duplicate_sheet', sheet: inSecond('Stock list'), name: 'Stock copy' },
        { op: 'rename_sheet', sheet: inSecond('Sales'), name: 'Theirs' },
        { op: 'delete_sheet', sheet: inSecond('Terms') },
        { op: 'move_sheet', sheet: inSecond('Report'), position: 1 },
        {
          op: 'edit_chart',
          chartPath: { created: 'more', part: 'xl/charts/chart1.xml' },
          title: 'New',
        },
      ),
    )
    expect(now.sheets.map(({ place }) => place.sheet)).toEqual([
      ...['Report (2)', 'Sales', 'Stock list', 'Report', 'Terms'],
      ...['Theirs', 'Stock list (2)', 'Stock copy'],
    ])
    expect(formulasIn(now)['Report (2)!B3']).toBe('=Theirs!B5*2')
    const titles = now.sheets.flatMap(({ charts }) => charts.map(({ title }) => title))
    expect(titles).toEqual(['Sales', 'New'])
  })

  test('keeps the sheets of three files apart, and takes the new file again', async () => {
    const third = book('Data', { A1: 'third' })
    const list = [
      append(second, 'more'),
      append(third, 'other'),
      say('A1', 'second'),
      { op: 'set_cell', sheet: { created: 'other', sheet: 'Data' }, address: 'B1', value: 'more' },
    ]
    const file = await made(plain, ...list)
    expect(valuesIn(await contentOf(file))).toMatchObject({
      'Data!A1': 1,
      'Data (2)!A1': 'second',
      'Data (3)!A1': 'third',
      'Data (3)!B1': 'more',
    })
    const again = await contentOf(await made(file, append(file)))
    expect(again.sheets.map(({ place }) => place.sheet)).toEqual([
      ...['Data', 'Data (2)', 'Data (3)', 'Data (4)', 'Data (2) (2)', 'Data (3) (2)'],
    ])
  })

  test('takes the file as text in base64 as well', async () => {
    const text = Buffer.from(second).toString('base64')
    const now = await contentOf(await made(plain, append(text)))
    expect(valuesIn(now)['Data (2)!B3']).toBe(60)
  })

  test.each<[string, Edit, string]>([
    ['a sheet that it does not have', { ...say('A1', 1), sheet: inSecond('Dato') }, 'Dato'],
    ['a name without the sheet', { ...say('A1', 1), sheet: { created: 'more' } }, 'whole file'],
    [
      'a chart that it does not have',
      {
        op: 'edit_chart',
        chartPath: { created: 'more', part: 'xl/charts/chart1.xml' },
        title: 'x',
      },
      'no chart',
    ],
  ])('fails on %s', async (_, wrong, reason) => {
    expect(await edit(shop, [append(second, 'more'), wrong])).toMatchObject({
      status: 'failed',
      step: 'address',
      edit: 1,
      reason: expect.stringContaining(reason),
    })
  })

  test('fails on a sheet of the second file that an earlier edit took away', async () => {
    const list = [append(second, 'more'), { op: 'delete_sheet', sheet: inSecond() }, say('A1', 1)]
    expect(await edit(plain, list)).toMatchObject({
      status: 'failed',
      step: 'address',
      edit: 2,
      earlierEdit: 1,
    })
  })

  test('says which places changed: the new sheets, and what the edits did in them', async () => {
    const answer = await edit(plain, [append(second, 'more'), say('A1', 11)])
    expect(changesOf(answer)).toEqual([
      { edit: 0, before: null, after: { sheet: 'Data (2)' } },
      {
        edit: 1,
        before: null,
        after: { sheet: 'Data (2)', range: 'A1' },
      },
      { edit: null, before: null, after: { sheet: 'Data (2)', range: 'B3' } },
    ])
  })

  test('calculates only what an edit reaches', async () => {
    const volatile = book('Data', { A1: { formula: 'ROW(A9)*2', value: 'kept' } })
    expect(calculatedIn(await edit(plain, [append(volatile)]))).toEqual([])
    expect(calculatedIn(await edit(plain, [append(volatile), set('Data', 'A1', 3)]))).toEqual([
      'Data!A2',
    ])
  })

  test('comes to a file and with one that other programs saved', async () => {
    for (const name of ['sales.xlsx', 'moves.xlsx', 'marks.xlsx']) {
      const other = sample(name)
      const [alone, now] = [
        await contentOf(other),
        await contentOf(await made(other, append(other, 'more'))),
      ]
      expect(now.sheets).toHaveLength(alone.sheets.length * 2)
      const values = ({ cells }: (typeof now.sheets)[0]) => cells.map(({ value }) => value)
      expect(now.sheets.slice(alone.sheets.length).map(values)).toEqual(alone.sheets.map(values))
    }
  })
})

describe('is refused', () => {
  type Refused = [what: string, change: (file: Uint8Array) => Uint8Array, reason: string]
  const withLink =
    (part: string, type: string, target: string, more: string) => (file: Uint8Array) =>
      withParts(file, {
        [part]: linked(['rIdMore', type, target.replace(/^xl\//, part === LINKS ? '' : '../')]),
        [target]: more,
      })
  const MICROSOFT = 'http://schemas.microsoft.com/office'
  const withFormula = (formula: string) => (file: Uint8Array) =>
    withParts(file, {
      [sheet(3)]: before('</row></sheetData>', `<c r="Z8"><f>${formula}</f><v>1</v></c>`),
    })
  const inWorkbook = (end: string, more: string) => (file: Uint8Array) =>
    withParts(file, { [WORKBOOK]: before(end, more) })
  const FILES: Refused[] = [
    [
      'macros',
      withLink(LINKS, `${MICROSOFT}/2006/relationships/vbaProject`, 'xl/vbaProject.bin', 'x'),
      'macros',
    ],
    [
      'data of a query',
      withLink(sheetLinks(2), 'queryTable', 'xl/queryTables/queryTable1.xml', '<queryTable/>'),
      'a query or a connection',
    ],
    [
      'a connection',
      withLink(LINKS, 'connections', 'xl/connections.xml', '<connections/>'),
      'query',
    ],
    [
      'a slicer',
      withLink(sheetLinks(2), `${MICROSOFT}/2007/relationships/slicer`, 'xl/slicers/s.xml', '<s/>'),
      'slicers',
    ],
    [
      'a timeline',
      withLink(
        sheetLinks(2),
        `${MICROSOFT}/2011/relationships/timeline`,
        'xl/timelines/t.xml',
        '<t/>',
      ),
      'timelines',
    ],
    [
      'pictures in cells',
      withLink(
        LINKS,
        `${MICROSOFT}/2022/10/relationships/richValueRel`,
        'xl/richData/r.xml',
        '<r/>',
      ),
      'pictures in cells',
    ],
    ['cells mapped to XML', withLink(LINKS, 'xmlMaps', 'xl/xmlMaps.xml', '<MapInfo/>'), 'XML'],
    [
      'a control',
      withLink(sheetLinks(2), 'ctrlProp', 'xl/ctrlProps/c.xml', '<formControlPr/>'),
      'form controls',
    ],
    [
      'something unknown',
      withLink(sheetLinks(2), 'somethingNew', 'xl/new/n.xml', '<n/>'),
      'unknown (somethingNew)',
    ],
    ['the number of a sheet', withFormula('SHEET()'), 'number of a sheet'],
    ['INDIRECT', withFormula('INDIRECT("Sales!A1")'), 'INDIRECT("Sales!A1")'],
    ['a link by a formula', withFormula('HYPERLINK("#Sales!A1","x")'), 'links to a place'],
    ['the name of its file', withFormula('CELL("filename",A1)'), 'gives the name of a sheet'],
    ['dates from 1904', inWorkbook('<bookViews>', '<workbookPr date1904="1"/>'), '1904'],
    [
      'formulas that depend on themselves',
      inWorkbook('</workbook>', '<calcPr iterate="1"/>'),
      'depend on themselves',
    ],
    [
      'numbers calculated as they are shown',
      inWorkbook('</workbook>', '<calcPr fullPrecision="0"/>'),
      'as they are shown',
    ],
  ]
  test.each(FILES)('with %s, and says so', async (_, change, reason) => {
    expect(await edit(shop, [set('Sales', 'A2', 'x'), append(change(shop))])).toEqual({
      status: 'unsupported',
      edit: 1,
      reason: expect.stringMatching(/^The second file cannot be appended: /),
    })
    expect(await edit(shop, [append(change(shop))])).toMatchObject({
      reason: expect.stringContaining(reason),
    })
  })

  test('for a formula that finds a place by a text only when a name had to change', async () => {
    const first = book('Other', { A1: 1 })
    for (const formula of ['INDIRECT("Sales!A1")', 'HYPERLINK("#Sales!A1","x")'])
      expect(await edit(first, [append(withFormula(formula)(shop))])).toMatchObject({
        status: 'done',
      })
  })

  test('when the first file cannot take it', async () => {
    const locked = inWorkbook('<bookViews>', '<workbookProtection lockStructure="1"/>')(plain)
    expect(await edit(locked, [append(second)])).toMatchObject({
      status: 'unsupported',
      reason: expect.stringContaining('protected against new sheets'),
    })
    expect(await edit(plain, [append(locked)])).toMatchObject({ status: 'done' })
    const counting = book('Data', { A1: { formula: 'SHEETS()', value: 1 } })
    expect(await edit(counting, [append(second)])).toMatchObject({ status: 'unsupported' })
  })

  test('when its formula would take the values of a name of the first file', async () => {
    const named = workbookOf({
      sheets: [{ name: 'Data', cells: { A1: 1 } }],
      names: '<definedName name="Rate">Data!$A$1</definedName>',
    })
    const lost = book('More', { A1: { formula: 'Rate*2', value: '#NAME?' } })
    expect(await edit(named, [append(lost)])).toMatchObject({
      status: 'unsupported',
      reason: expect.stringContaining('only the first file has'),
    })
  })

  test('when it is no workbook, or a damaged one', async () => {
    expect(await edit(plain, [append(sample('plan.pptx'))])).toEqual({
      status: 'unsupported',
      edit: 0,
      reason: expect.stringContaining('takes only another Excel file'),
    })
    const damaged = withParts(second, { [WORKBOOK]: () => '<workbook' })
    expect(await edit(plain, [append(damaged)])).toMatchObject({
      status: 'failed',
      step: 'open',
      edit: 0,
    })
  })

  test('as the list of what is possible tells', async () => {
    const { xlsx } = await capabilities()
    const found = xlsx.find(({ op }) => op === 'append_document')
    expect(found).toMatchObject({ supported: true, creates: 'document' })
    const { limits, usage } = found as { limits: string; usage: string }
    for (const what of [
      ...[
        'macros',
        'query',
        'connection',
        'data model',
        'slicers',
        'timelines',
        'pictures in cells',
      ],
      ...['form controls', 'XML', '1904', 'depend on themselves', 'protected', 'INDIRECT'],
    ])
      expect(limits).toContain(what)
    expect(usage).toContain('"Data (2)"')
  })
})

describe('gives no file', () => {
  const inPart = (name: string, from: string | RegExp, to: string) => (file: Uint8Array) =>
    withParts(file, { [name]: (xml) => xml.replace(from, to) })
  test.each<[string, (file: Uint8Array) => Uint8Array, string]>([
    [
      'a formula follows the wrong sheet',
      inPart(sheet(7), "MAX('Sales (2)'!B2:B5)", 'MAX(Sales!B2:B5)'),
      'Report (2)!B2',
    ],
    ['a formula names the table of the first file', inPart(sheet(7), 'Stock_2[', 'Stock['), 'B4'],
    [
      'a name points at the first file',
      inPart(WORKBOOK, "'Sales (2)'!$B$2", 'Sales!$B$2'),
      'Total_2',
    ],
    [
      'a chart shows the first file',
      inPart('xl/charts/chart2.xml', /'Sales \(2\)'/g, 'Sales'),
      'chart',
    ],
    ['a value is another one', inPart(sheet(5), '<v>300</v>', '<v>301</v>'), 'Sales (2)!B4'],
    ['a cell looks different', inPart(sheet(5), /(r="A1" s=)"\d+"/, '$1"0"'), 'Sales (2)!A1'],
    [
      'a rule is gone',
      inPart(sheet(5), /<conditionalFormatting.*?<\/conditionalFormatting>/, ''),
      'conditional format',
    ],
    ['a link leads elsewhere', inPart(sheet(5), "'Report (2)'!A1", 'Report!A1'), 'link'],
    [
      'a table has the style of another',
      inPart('xl/tables/table2.xml', 'Medium2', 'Medium3'),
      'table',
    ],
    ['a column is wider', inPart(sheet(5), 'width="18"', 'width="28"'), 'column 1'],
    ['a note is gone', inPart('xl/comments2.xml', /<comment ref="A3".*?<\/comment>/, ''), 'note'],
    ['a sheet of the first file changed', inPart(sheet(1), '<v>300</v>', '<v>301</v>'), 'Sales!B4'],
  ])('when %s', async (_, spoil, where) => {
    expect(await edit(shop, [append(shop)], spoil)).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining(where),
    })
  })

  test('when a chart takes a color of the first file', async () => {
    const spoil = inPart('xl/charts/chart2.xml', /<c:spPr>.*?<\/c:spPr>/, '')
    expect(
      await edit(
        withTheme(shop, '1020', 'Arial'),
        [append(withTheme(shop, 'C0A0', 'Arial'))],
        spoil,
      ),
    ).toMatchObject({
      status: 'failed',
      step: 'check',
      reason: expect.stringContaining('chart'),
    })
  })

  test('when a file inside of the second one was not carried over', async () => {
    const spoil = (file: Uint8Array) =>
      withParts(file, { 'xl/media/image2.png': Buffer.from('another picture') })
    expect(xmlOf(await made(shop, append(shop)), 'xl/media/image2.png')).not.toBe('')
    expect(await edit(shop, [append(shop)], spoil)).toMatchObject({
      status: 'failed',
      step: 'check',
    })
  })
})
