import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { Edit, WorkbookContent } from '../contract'
import { bytesOf, xmlOf } from './library'
import { before, linked, typed, withParts } from './parts'
import { openSession, workbookIn } from './session'
import { formulasIn, on, quarters, set, shop, valuesIn, withTheme, workbookOf } from './workbooks'

const { edit, read } = openSession()
const contentOf = async (file: Uint8Array) => workbookIn(await read(file))
const append = (bytes: Uint8Array | string, as?: string): Edit => ({
  op: 'append_document',
  bytes,
  ...(as && { as }),
})
const contentsOf = async (...files: Uint8Array[]) => {
  const contents: WorkbookContent[] = []
  for (const file of files) contents.push(await contentOf(file))
  return contents
}
const made = async (source: Uint8Array, ...edits: Edit[]) => bytesOf(await edit(source, edits))
const merged = (first: Uint8Array, second: Uint8Array) => made(first, append(second))
const namesOf = ({ sheets }: WorkbookContent) => sheets.map(({ place }) => place.sheet)

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const STYLES = 'xl/styles.xml'
const WORKBOOK = 'xl/workbook.xml'
const LINKS = 'xl/_rels/workbook.xml.rels'
const TYPES = '[Content_Types].xml'
const SHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const sheet = (number: number) => `xl/worksheets/sheet${number}.xml`

const asInItsFile = (sheets: WorkbookContent['sheets']) =>
  JSON.parse(
    JSON.stringify(sheets)
      .replace(/'(\w+) \(2\)'!/g, '$1!')
      .replace(/ \(2\)/g, '')
      .replace(/'(\w+)'!/g, '$1!')
      .replace(/(\w)_2\b/g, '$1')
      .replace(/(xl\/\w+\/[a-zA-Z]+)\d+\.xml/g, '$1'),
  ) as unknown

const small = (name: string, cells: Parameters<typeof workbookOf>[0]['sheets'][0]['cells']) =>
  workbookOf({ sheets: [{ name, cells }] })

describe('the sheets of the second workbook', () => {
  test('follow those of the first with all that they hold', async () => {
    const second = await made(
      shop,
      on('add_sparkline', 'Sales', { type: 'line', dataRange: 'B2:C5', targetCell: 'M2' }),
      on('add_pivot', 'Sales', {
        sourceRange: 'A1:D5',
        rowFields: 'Month',
        values: [{ field: 'Sales', agg: 'sum' }],
        targetSheet: 'Report',
        targetCell: 'F1',
      }),
      on('set_filter', 'Report', { range: 'A1:B8' }),
      on('set_page_setup', 'Sales', {
        orientation: 'landscape',
        printArea: 'A1:D7',
        printTitles: '1:1',
      }),
      on('protect_sheet', 'Stock list', { protected: true }),
      on('set_rows_hidden', 'Sales', { row: 3, hidden: true }),
      on('set_cols_hidden', 'Report', { column: 'C', hidden: true }),
      on('add_conditional_format', 'Sales', { range: 'C2:C5', rule: { kind: 'dataBar' } }),
      on('add_shape', 'Report', { shapeType: 'rect', anchorCell: 'D12', text: 'Look' }),
    )
    const [ours, theirs, now] = await contentsOf(shop, second, await merged(shop, second))
    expect(namesOf(now!)).toEqual([
      ...namesOf(ours!),
      ...['Sales (2)', 'Stock list (2)', 'Report (2)', 'Terms (2)'],
    ])
    expect(now!.activeSheet).toBe('Sales')
    expect(now!.sheets.slice(0, 4)).toEqual(ours!.sheets)
    expect(asInItsFile(now!.sheets.slice(4))).toEqual(asInItsFile(theirs!.sheets))
  })

  test('have formulas, rules, links, charts and names that follow the new names', async () => {
    const file = await merged(shop, shop)
    const formulas = formulasIn(await contentOf(file))
    expect(formulas).toMatchObject({
      'Report!B1': '=SUM(Total)',
      'Report (2)!B1': '=SUM(Total_2)',
      'Report (2)!B2': "=MAX('Sales (2)'!B2:B5)",
      'Report (2)!B3': "='Sales (2)'!B5*2",
      'Report (2)!B4': '=SUM(Stock_2[Count])',
      'Report (2)!B5': "='Stock list (2)'!B4",
      'Report (2)!B6': '=B1/2',
      'Report (2)!B7': '=B8*(1+Rate_2)',
    })
    const { names } = await contentOf(file)
    expect(names).toEqual([
      { name: 'Total', ref: 'Sales!$B$2:$B$5' },
      { name: 'Rate', ref: '0.1' },
      { name: 'Total_2', ref: "'Sales (2)'!$B$2:$B$5" },
      { name: 'Rate_2', ref: '0.1' },
    ])
    expect(xmlOf(file, sheet(5))).toContain('location="\'Report (2)\'!A1"')
    expect(xmlOf(file, 'xl/charts/chart2.xml')).toContain("'Sales (2)'!$B$2:$B$5")
    expect(xmlOf(file, 'xl/charts/chart1.xml')).toBe(xmlOf(shop, 'xl/charts/chart1.xml'))
  })

  test('show the same values, also when the formulas that follow are calculated', async () => {
    const [alone, now] = await contentsOf(shop, await merged(shop, shop))
    const values = valuesIn(alone!)
    for (const [place, value] of Object.entries(values)) {
      expect(valuesIn(now!)[place]).toEqual(value)
      expect(valuesIn(now!)[place.replace('!', ' (2)!')]).toEqual(value)
    }
    const again = [
      set('Sales', 'B2', 150),
      set('Stock list', 'B2', 6),
      { op: 'add_defined_name', name: 'Total', ref: 'Sales!$B$2:$B$4' },
    ]
    const changed = valuesIn(await contentOf(await made(shop, ...again)))
    const inSecond = again.map((each) =>
      'sheet' in each
        ? { ...each, sheet: `${each.sheet} (2)` }
        : { ...each, name: 'Total_2', ref: "'Sales (2)'!$B$2:$B$4" },
    )
    const both = valuesIn(await contentOf(await made(shop, append(shop), ...inSecond)))
    for (const [place, value] of Object.entries(changed)) {
      expect(both[place]).toEqual(values[place])
      expect(both[place.replace('!', ' (2)!')]).toEqual(value)
    }
  })

  test('have names of 31 letters at most, that no other sheet has', async () => {
    const long = 'A name of just thirty-one chars'
    const first = workbookOf({
      sheets: ['Data', 'data (2)', long].map((name) => ({ name, cells: { A1: 1 } })),
    })
    const second = workbookOf({
      sheets: [
        { name: 'DATA', cells: { A1: 2 } },
        { name: 'Data (3)', cells: { A1: { formula: 'DATA!A1', value: 2 } } },
        { name: long, cells: { A1: { formula: `'${long}'!B1+'Data (3)'!A1`, value: 2 } } },
      ],
    })
    const now = await contentOf(await merged(first, second))
    expect(namesOf(now).slice(3)).toEqual([
      'DATA (4)',
      'Data (3)',
      'A name of just thirty-one c (2)',
    ])
    expect(formulasIn(now)).toMatchObject({
      'Data (3)!A1': "='DATA (4)'!A1",
      'A name of just thirty-one c (2)!A1': "='A name of just thirty-one c (2)'!B1+'Data (3)'!A1",
    })
  })

  test('keep a name that is a sheet’s own, and a text or a function that is called the same', async () => {
    const first = workbookOf({
      sheets: [{ name: 'Data', cells: { A1: 1 } }],
      names: '<definedName name="Rate">Data!$A$1</definedName>',
    })
    const second = workbookOf({
      sheets: [
        {
          name: 'Data',
          cells: {
            A1: 5,
            A2: { formula: 'Rate*2', value: 10 },
            A3: { formula: 'RATE(12,-100,1000)&"Rate"&"Data!A1"', value: 'x' },
          },
        },
        {
          name: 'Other',
          cells: {
            A1: 7,
            A2: { formula: 'Rate*2', value: 14 },
            A3: { formula: 'Data!Rate+Other!Rate', value: 12 },
          },
        },
      ],
      names:
        '<definedName name="Rate" localSheetId="0">Data!$A$1</definedName><definedName name="Rate">Other!$A$1</definedName>',
    })
    const now = await contentOf(await merged(first, second))
    expect(formulasIn(now)).toMatchObject({
      'Data (2)!A2': '=Rate*2',
      'Data (2)!A3': '=RATE(12,-100,1000)&"Rate"&"Data!A1"',
      'Other!A2': '=Rate_2*2',
      'Other!A3': "='Data (2)'!Rate+Other!Rate_2",
    })
    expect(now.names).toEqual([
      { name: 'Rate', ref: 'Data!$A$1' },
      { name: 'Rate', ref: "'Data (2)'!$A$1", sheet: 'Data (2)' },
      { name: 'Rate_2', ref: 'Other!$A$1' },
    ])
  })
})

const formatAt = ({ sheets }: WorkbookContent, name: string, range: string) =>
  sheets.find(({ place }) => place.sheet === name)!.cells.find(({ place }) => place.range === range)
    ?.format

describe('the look of the second workbook', () => {
  const ours = withTheme(shop, '1020', 'Arial')
  const theirs = withTheme(shop, 'C0A0', 'Verdana', 16)

  test('keeps the colours and fonts that its own theme gives it', async () => {
    const file = await merged(ours, theirs)
    const [alone, now] = await contentsOf(theirs, file)
    expect(formatAt(now!, 'Sales (2)', 'A1')).toMatchObject({
      ...formatAt(alone!, 'Sales', 'A1'),
      fontColor: '#C0A048',
    })
    expect(formatAt(now!, 'Sales (2)', 'A2')).toMatchObject({ fontFamily: 'Verdana', fontSize: 16 })
    expect(formatAt(now!, 'Sales', 'A1')).toMatchObject({ fontColor: '#102048' })
    const fontsOf = (each: Uint8Array) =>
      [...xmlOf(each, STYLES).matchAll(/<font>.*?<\/font>/gs)].map(([font]) => font)
    const theirFonts = fontsOf(file).slice(fontsOf(ours).length)
    expect(theirFonts[0]).toContain('<name val="Verdana"/>')
    expect(theirFonts.join('')).not.toMatch(/theme=|<scheme/)
  })

  test('is written on empty cells too, and columns stay as wide in pixels', async () => {
    const file = await merged(ours, theirs)
    const columns = [...xmlOf(file, sheet(5)).matchAll(/<col [^>]*>/g)].map(([tag]) => tag)
    expect(columns).toHaveLength(2)
    expect(columns[0]).toMatch(/min="1" max="1"/)
    expect(columns[1]).toMatch(/min="2" max="16384"/)
    const look = /style="(\d+)"/.exec(columns[0]!)![1]
    expect(columns[1]).toContain(`style="${look}"`)
    const [, width] = /width="([\d.]+)"/.exec(columns[0]!)!
    expect(Number(width)).toBeCloseTo((18 * 14) / 8, 1)
    expect(xmlOf(file, sheet(1))).toBe(xmlOf(ours, sheet(1)))
  })

  test('of charts, tables and rules is written out', async () => {
    const second = await made(
      theirs,
      on('add_conditional_format', 'Sales', {
        range: 'D2:D5',
        rule: {
          kind: 'number',
          operator: 'greaterThan',
          value: 5,
          format: { fontColor: '#123456' },
        },
      }),
    )
    const file = await merged(ours, second)
    const chart = xmlOf(file, 'xl/charts/chart2.xml')
    expect(chart).toMatch(/<c:ser>.*<c:spPr>.*<a:srgbClr val="C0A048"\/>.*<\/c:ser>/s)
    expect(chart).toContain('<a:latin typeface="Verdana"/>')
    expect(chart).not.toContain('schemeClr')
    const pie = withParts(theirs, {
      'xl/charts/chart1.xml': (xml) =>
        xml
          .replaceAll('c:barChart', 'c:pieChart')
          .replace(/<c:barDir.*?<c:grouping[^>]*>/, '<c:varyColors val="1"/>'),
    })
    const slices = xmlOf(await merged(ours, pie), 'xl/charts/chart2.xml').match(
      /<c:dPt>.*?<\/c:dPt>/gs,
    )
    expect(slices).toHaveLength(4)
    expect(slices![3]).toContain('<a:srgbClr val="C0A078"/>')
    const styles = xmlOf(file, STYLES)
    const [, name] = /<tableStyleInfo name="([^"]*)"/.exec(xmlOf(file, 'xl/tables/table2.xml'))!
    expect(name).toBe('Medium2')
    const [style] = /<tableStyle name="Medium2".*?<\/tableStyle>/s.exec(styles)!
    const formats = [...styles.matchAll(/<dxf>.*?<\/dxf>/gs)].map(([format]) => format)
    const [, heading] = /type="headerRow" dxfId="(\d+)"/.exec(style)!
    expect(formats[Number(heading)]).toMatch(
      /<fgColor rgb="FFC0A048"\/>|<bgColor rgb="FFC0A048"\/>/,
    )
    expect(xmlOf(file, 'xl/tables/table1.xml')).toContain('name="TableStyleMedium2"')
    const [, rule] = /type="cellIs"[^>]*dxfId="(\d+)"/.exec(xmlOf(file, sheet(5)))!
    expect(formats[Number(rule)]).toContain('FF123456')
  })

  test('is left as it is when both have the same', async () => {
    const file = await merged(ours, ours)
    expect(xmlOf(file, sheet(5))).not.toContain('max="16384"')
    expect(xmlOf(file, 'xl/tables/table2.xml')).toContain('name="TableStyleMedium2"')
    expect(xmlOf(file, 'xl/charts/chart2.xml')).not.toContain('srgbClr')
  })

  test('has numbers of its own for formats of numbers, and cell styles called the same', async () => {
    const other = withParts(shop, {
      [STYLES]: (xml) => xml.replace('formatCode="#,##0.00"', 'formatCode="0.000%"'),
    })
    const now = await contentOf(await merged(shop, other))
    expect(formatAt(now, 'Sales', 'B7')).toEqual({ numberFormat: '#,##0.00' })
    expect(formatAt(now, 'Sales (2)', 'B7')).toEqual({ numberFormat: '0.000%' })
    const styles = xmlOf(await merged(shop, other), STYLES)
    const names = [...styles.matchAll(/<cellStyle name="([^"]*)"[^>]*>/g)]
    expect(names.map(([, name]) => name)).toEqual(['Normal', 'Normal 2'])
    expect(names[1]![0]).not.toContain('builtinId')
  })
})

describe('with the second workbook come', () => {
  const drawingOf = (file: Uint8Array) =>
    Object.keys(unzipSync(file)).filter((name) => /^xl\/drawings\/drawing\d+\.xml$/.test(name))

  test('links to other workbooks, with numbers after those of the first', async () => {
    const withLink = (target: string) =>
      withParts(small('Data', { A1: { formula: '[1]Prices!$B$2+1', value: 3 } }), {
        [WORKBOOK]: (xml) =>
          xml.replace(
            '</workbook>',
            '<externalReferences><externalReference r:id="rIdOther"/></externalReferences></workbook>',
          ),
        [LINKS]: linked(['rIdOther', 'externalLink', 'externalLinks/externalLink1.xml']),
        'xl/externalLinks/externalLink1.xml': `<externalLink xmlns="${MAIN}"><externalBook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"><sheetNames><sheetName val="Prices"/></sheetNames><sheetDataSet><sheetData sheetId="0"><row r="2"><cell r="B2"><v>2</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>`,
        'xl/externalLinks/_rels/externalLink1.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLinkPath" Target="${target}" TargetMode="External"/></Relationships>`,
        [TYPES]: typed(['/xl/externalLinks/externalLink1.xml', `${SHEET}.externalLink+xml`]),
      })
    const file = await merged(withLink('ours.xlsx'), withLink('theirs.xlsx'))
    expect(formulasIn(await contentOf(file))).toEqual({
      'Data!A1': '=[1]Prices!$B$2+1',
      'Data (2)!A1': '=[2]Prices!$B$2+1',
    })
    expect(xmlOf(file, WORKBOOK).match(/<externalReference /g)).toHaveLength(2)
    expect(xmlOf(file, 'xl/externalLinks/_rels/externalLink2.xml.rels')).toContain('theirs.xlsx')
  })

  test('embedded files with their bytes, and links that shapes have', async () => {
    const embedded = Buffer.from('an embedded file')
    const second = withParts(shop, {
      'xl/embeddings/oleObject1.bin': embedded,
      [sheet(3)]: before(
        '</worksheet>',
        '<oleObjects><oleObject progId="Package" shapeId="1025" r:id="rIdOle"/></oleObjects>',
      ),
      'xl/worksheets/_rels/sheet3.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdOle" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject" Target="../embeddings/oleObject1.bin"/></Relationships>`,
      'xl/drawings/drawing1.xml': (xml) =>
        xml.replace(
          '<xdr:cNvPr id="2" name="Logo"/>',
          '<xdr:cNvPr id="2" name="Logo"><a:hlinkClick r:id="rIdPlace"/></xdr:cNvPr>',
        ),
      'xl/drawings/_rels/drawing1.xml.rels': linked(['rIdPlace', 'hyperlink', "#'Stock list'!A1"]),
      [TYPES]: typed(['bin', 'application/vnd.openxmlformats-officedocument.oleObject']),
    })
    const file = await merged(shop, second)
    const links = xmlOf(file, 'xl/worksheets/_rels/sheet7.xml.rels')
    const [, target] = /Target="\.\.\/(embeddings\/[^"]*)"/.exec(links)!
    expect(Buffer.from(unzipSync(file)[`xl/${target}`]!)).toEqual(embedded)
    const [, second2] = drawingOf(file)
    expect(xmlOf(file, second2!.replace('drawings/', 'drawings/_rels/') + '.rels')).toContain(
      `Target="#'Stock list (2)'!A1"`,
    )
  })

  test('sheets that are a chart', async () => {
    const second = withParts(shop, {
      [WORKBOOK]: (xml) =>
        xml.replace('</sheets>', '<sheet name="Picture" sheetId="9" r:id="rIdChart"/></sheets>'),
      [LINKS]: linked(['rIdChart', 'chartsheet', 'chartsheets/sheet1.xml']),
      'xl/chartsheets/sheet1.xml': `<chartsheet xmlns="${MAIN}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"/></sheetViews><drawing r:id="rId1"/></chartsheet>`,
      'xl/chartsheets/_rels/sheet1.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing2.xml"/></Relationships>`,
      'xl/drawings/drawing2.xml': xmlOf(shop, 'xl/drawings/drawing1.xml'),
      'xl/drawings/_rels/drawing2.xml.rels': xmlOf(
        shop,
        'xl/drawings/_rels/drawing1.xml.rels',
      ).replace('chart1.xml', 'chart2.xml'),
      'xl/charts/chart2.xml': xmlOf(shop, 'xl/charts/chart1.xml'),
      [TYPES]: typed(
        ['/xl/chartsheets/sheet1.xml', `${SHEET}.chartsheet+xml`],
        ['/xl/drawings/drawing2.xml', 'application/vnd.openxmlformats-officedocument.drawing+xml'],
        [
          '/xl/charts/chart2.xml',
          'application/vnd.openxmlformats-officedocument.drawingml.chart+xml',
        ],
      ),
    })
    const now = await contentOf(await merged(shop, second))
    const picture = now.sheets.at(-1)!
    expect(picture.place.sheet).toBe('Picture')
    expect(picture.charts[0]!.series[0]!.values).toBe("'Sales (2)'!$B$2:$B$5")
  })

  test('formulas that fill several cells, and formulas that call a name', async () => {
    const dynamic = (name: string) =>
      withParts(small(name, { A1: 1 }), {
        [sheet(1)]: (xml) =>
          xml
            .replace(
              '<sheetData>',
              '<sheetData><row r="5"><c r="C5" cm="1"><f t="array" ref="C5:C6">_xlfn._xlws.SORT(A1:A2)</f><v>0</v></c></row>',
            )
            .replace(/(<row r="5">.*?<\/row>)(.*?)<\/sheetData>/s, '$2$1</sheetData>'),
        'xl/metadata.xml': `<metadata xmlns="${MAIN}" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>`,
        [LINKS]: linked(['rIdMeta', 'sheetMetadata', 'metadata.xml']),
        [TYPES]: typed(['/xl/metadata.xml', `${SHEET}.sheetMetadata+xml`]),
      })
    const file = await merged(dynamic('One'), dynamic('Two'))
    expect(xmlOf(file, sheet(2))).toMatch(/<c r="C5" s="\d+" cm="2">|<c [^>]*cm="2"[^>]*>/)
    const metadata = xmlOf(file, 'xl/metadata.xml')
    expect(metadata).toMatch(/<cellMetadata count="2">.*<rc t="1" v="0"\/>.*<rc t="1" v="1"\/>/s)
    expect(metadata.match(/<metadataType /g)).toHaveLength(1)

    const calling = (by: number) =>
      workbookOf({
        sheets: [{ name: 'Data', cells: { A1: 4, B1: { formula: 'Scaled(A1)', value: 4 * by } } }],
        names: `<definedName name="Scaled">_xlfn.LAMBDA(_xlpm.x,_xlpm.x*${by})</definedName>`,
      })
    expect(formulasIn(await contentOf(await merged(calling(2), calling(3))))).toEqual({
      'Data!B1': '=Scaled(A1)',
      'Data (2)!B1': '=Scaled_2(A1)',
    })
  })

  test('people of both files, each once', async () => {
    const other = withParts(shop, {
      'xl/persons/person.xml': before(
        '</personList>',
        '<person displayName="Park" id="{44444444-4444-4444-8444-444444444444}" userId="park" providerId="None"/>',
      ),
      'xl/threadedComments/threadedComment1.xml': (xml) =>
        xml.replace(
          /personId="[^"]*"( id="\{3)/,
          'personId="{44444444-4444-4444-8444-444444444444}"$1',
        ),
    })
    const file = await merged(shop, other)
    const people = xmlOf(file, 'xl/persons/person.xml').match(/displayName="[^"]*"/g)
    expect(people).toEqual(['displayName="Lee"', 'displayName="Park"'])
    const [, talk] = (await contentOf(file)).sheets[4]!.notes
    expect(talk).toMatchObject({ author: 'Lee', answers: [{ author: 'Park' }] })
  })

  test('rules of the newer kind, and references over several sheets', async () => {
    const file = await merged(quarters, quarters)
    const now = await contentOf(file)
    expect(formulasIn(now)).toMatchObject({
      'Sum!A1': '=SUM(Jan:Mar!A2)',
      'Sum (2)!A1': "=SUM('Jan (2):Mar (2)'!A2)",
    })
    expect(xmlOf(file, sheet(8))).toContain("<xm:f>'Feb (2)'!$A$1:$A$3</xm:f>")
  })

  test('the limits of rules and the formulas that a table keeps for new rows', async () => {
    const table = 'xl/tables/table1.xml'
    const second = withParts(shop, {
      [table]: (xml) =>
        xml.replace(
          '<tableColumn id="3" name="Price"/>',
          '<tableColumn id="3" name="Price"><calculatedColumnFormula>B2*Terms!$A$2*Rate</calculatedColumnFormula><totalsRowFormula>SUM(Stock[Price])+Terms!$A$1</totalsRowFormula></tableColumn>',
        ),
      [sheet(1)]: (xml) =>
        xml
          .replace(
            '<dataValidations',
            '<conditionalFormatting sqref="C2:C5"><cfRule type="dataBar" priority="8"><dataBar><cfvo type="formula" val="Terms!$A$1*Rate"/><cfvo type="num" val="9"/><color rgb="FF638EC6"/></dataBar></cfRule></conditionalFormatting>$&',
          )
          .replace(
            '</worksheet>',
            '<extLst><ext xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}"><x14:conditionalFormattings><x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="dataBar" id="{00000000-0001-4000-8000-000000000009}"><x14:dataBar><x14:cfvo type="formula"><xm:f>MAX(Total)</xm:f></x14:cfvo><x14:cfvo type="autoMax"/></x14:dataBar></x14:cfRule><xm:sqref>C2:C5</xm:sqref></x14:conditionalFormatting></x14:conditionalFormattings></ext></extLst>$&',
          ),
    })
    const file = await merged(shop, second)
    const [ofColumn, ofTotals] = [
      "B2*'Terms (2)'!$A$2*Rate_2",
      "SUM(Stock_2[Price])+'Terms (2)'!$A$1",
    ]
    const [limit, newer] = ["'Terms (2)'!$A$1*Rate_2", 'MAX(Total_2)']
    expect(xmlOf(file, 'xl/tables/table2.xml')).toContain(
      `<calculatedColumnFormula>${ofColumn}</calculatedColumnFormula><totalsRowFormula>${ofTotals}</totalsRowFormula>`,
    )
    expect(xmlOf(file, sheet(5))).toContain(`val="${limit}"`)
    expect(xmlOf(file, sheet(5))).toContain(`<xm:f>${newer}</xm:f>`)
    for (const [part, own, theirs] of [
      ['xl/tables/table2.xml', ofColumn, 'B2*Terms!$A$2*Rate'],
      ['xl/tables/table2.xml', ofTotals, 'SUM(Stock[Price])+Terms!$A$1'],
      [sheet(5), limit, 'Terms!$A$1*Rate'],
      [sheet(5), newer, 'MAX(Total)'],
    ] as const) {
      const behind = (saved: Uint8Array) =>
        withParts(saved, { [part]: (xml) => xml.replace(own, () => theirs) })
      expect(await edit(shop, [append(second)], behind)).toMatchObject({
        status: 'failed',
        step: 'check',
      })
    }
  })

  test('nothing that the first file has once', async () => {
    const second = withParts(shop, {
      [WORKBOOK]: (xml) =>
        xml
          .replace('activeTab="0"', 'activeTab="2"')
          .replace('</workbook>', '<calcPr calcMode="manual"/></workbook>'),
      'docProps/core.xml': '<coreProperties>Theirs</coreProperties>',
      'xl/calcChain.xml': `<calcChain xmlns="${MAIN}"><c r="D2" i="1"/></calcChain>`,
      [LINKS]: linked(['rIdChain', 'calcChain', 'calcChain.xml']),
      '_rels/.rels': linked([
        'rIdCore',
        'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
        'docProps/core.xml',
      ]),
    })
    const file = await merged(shop, second)
    const parts = unzipSync(file)
    expect(Object.keys(parts).filter((name) => /docProps|calcChain/.test(name))).toEqual([])
    const workbook = strFromU8(parts[WORKBOOK]!)
    expect(workbook).toContain('activeTab="0"')
    expect(workbook).not.toContain('manual')
    expect(workbook).toMatch(/<calcPr[^>]*fullCalcOnLoad="1"/)
  })
})
