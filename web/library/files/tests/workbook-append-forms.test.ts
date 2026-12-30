import { describe, expect, test } from 'vitest'
import type { Edit } from '../contract'
import { bytesOf, xmlOf } from './library'
import { before, linked, typed, withParts } from './parts'
import { openSession, workbookIn } from './session'
import { changesOf, formulasIn, on, PIXEL, set, shop, withTheme, workbookOf } from './workbooks'

const { edit, read } = openSession()
const append = (bytes: Uint8Array, as?: string): Edit => ({
  op: 'append_document',
  bytes,
  ...(as && { as }),
})
const made = async (source: Uint8Array, ...edits: Edit[]) => bytesOf(await edit(source, edits))
const merged = (first: Uint8Array, second: Uint8Array) => made(first, append(second))
const reasonOf = async (first: Uint8Array, second: Uint8Array) => {
  const answer = await edit(first, [append(second)])
  return `${answer.status}: ${'reason' in answer ? answer.reason : ''}`
}

type Given = Parameters<typeof workbookOf>[0]
const book = (cells: Given['sheets'][0]['cells'], more: Partial<Given['sheets'][0]> = {}) =>
  workbookOf({ sheets: [{ name: 'Data', cells, ...more }] })
const named = (names: Readonly<Record<string, string>>, cells: Given['sheets'][0]['cells']) =>
  workbookOf({
    sheets: [{ name: 'Data', cells }],
    names: Object.entries(names)
      .map(([name, text]) => `<definedName name="${name}">${text}</definedName>`)
      .join(''),
  })
const plain = book({ A1: 1 })

const STYLES = 'xl/styles.xml'
const WORKBOOK = 'xl/workbook.xml'
const LINKS = 'xl/_rels/workbook.xml.rels'
const TYPES = '[Content_Types].xml'
const DRAWING = 'xl/drawings/drawing1.xml'
const CHART = 'xl/charts/chart1.xml'
const SPREADSHEET = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const sheet = (number: number) => `xl/worksheets/sheet${number}.xml`

describe('formulas and links follow a new name', () => {
  test('that reads like a cell which no sheet has', async () => {
    const names = { P0: '100', Ytd2025: 'Data!$A$1', T20260101: '5' }
    const formula = 'P0*2+Ytd2025+T20260101+XFD1048576'
    const file = await merged(named(names, { A1: 1 }), named(names, { A1: 7, B1: { formula } }))
    expect(xmlOf(file, sheet(2))).toContain('<f>P0_2*2+Ytd2025_2+T20260101_2+XFD1048576</f>')
    expect(await reasonOf(named(names, { A1: 1 }), book({ A1: { formula: 'P0*2' } }))).toMatch(
      /^unsupported: .*its formulas name p0/,
    )
  })

  test('of a function that another name makes, or that is made inside of a formula', async () => {
    const names = {
      Scaled: '_xlfn.LET(_xlpm.k,3,_xlfn.LAMBDA(_xlpm.x,_xlpm.x*_xlpm.k))',
      Alias: 'Scaled',
      '_xlpm.k': '#NAME?',
    }
    const second = named(names, { A1: { formula: 'Scaled(2)+Alias(2)', value: 12 } })
    const file = await merged(named(names, { A1: 1 }), second)
    expect(xmlOf(file, sheet(2))).toContain('<f>Scaled_2(2)+Alias_2(2)</f>')
    expect(xmlOf(file, WORKBOOK)).toContain('<definedName name="Alias_2">Scaled_2</definedName>')
    expect(xmlOf(file, WORKBOOK).match(/name="_xlpm\.k"/g)).toHaveLength(1)
  })

  test('with a number that no name of a single sheet has', async () => {
    const local = (xml: string) =>
      xml.replace(
        '</definedNames>',
        '<definedName name="Rate_2" localSheetId="0">99</definedName></definedNames>',
      )
    const second = withParts(named({ Rate: '2' }, { A1: { formula: 'Rate+Rate_2', value: 101 } }), {
      [WORKBOOK]: local,
    })
    const file = await merged(named({ Rate: '1' }, { A1: 1 }), second)
    expect(xmlOf(file, sheet(2))).toContain('<f>Rate_3+Rate_2</f>')
  })

  test('of a function that a call of another one makes', async () => {
    const adder = (number: number) => ({
      MakeAdder: '_xlfn.LAMBDA(_xlpm.k,_xlfn.LAMBDA(_xlpm.x,_xlpm.x+_xlpm.k))',
      Add: `MakeAdder(${number})`,
    })
    const second = named(adder(5), { A1: { formula: 'Add(10)', value: 15 } })
    const file = await merged(named(adder(100), { A1: 1 }), second)
    expect(xmlOf(file, sheet(2))).toContain('<f>Add_2(10)</f>')
    expect(xmlOf(file, WORKBOOK)).toContain(
      '<definedName name="Add_2">MakeAdder_2(5)</definedName>',
    )
  })

  test('of a function that only one of the files has', async () => {
    const calls = book({ A1: { formula: 'Scaled(2)', value: '#NAME?' } })
    const has = named({ Scaled: '_xlfn.LAMBDA(_xlpm.x,_xlpm.x*3)' }, { A1: 1 })
    expect(await reasonOf(has, calls)).toMatch(/^unsupported: .*its formulas name scaled/)
    expect(xmlOf(await merged(calls, has), WORKBOOK)).toContain('name="Scaled_2"')
  })

  test('of a table that is called otherwise inside of the file', async () => {
    const called = (attributes: string) =>
      withParts(shop, {
        'xl/tables/table1.xml': (xml) =>
          xml.replace('name="Stock" displayName="Stock"', attributes),
      })
    for (const attributes of ['name="Table1" displayName="Stock"', 'name="Stock"'])
      expect(xmlOf(await merged(shop, called(attributes)), 'xl/tables/table2.xml')).toMatch(
        /<table(?=[^>]*\sname="Stock_2")(?=[^>]*\sdisplayName="Stock_2")(?=[^>]*\sid="2")/,
      )
  })

  test('in links with signs that are escaped, or that say the same place twice', async () => {
    const sheets = ['A+B', 'Now!', "O'Brien"].map((name) => ({ name, cells: { A1: 1 } }))
    const links = `<hyperlinks><hyperlink ref="A1" display="to location='Now!!A1'" location="Now!!A1"/><hyperlink ref="A2" r:id="rId1" location="Now!!A1"/></hyperlinks>`
    const first = workbookOf({ sheets })
    const second = workbookOf({
      sheets: [
        { ...sheets[0]!, after: links, links: { rId1: ['hyperlink', "#'A%2BB'!A1"] } },
        ...sheets.slice(1),
      ],
    })
    const file = await merged(first, second)
    const xml = xmlOf(file, sheet(4))
    expect(xml.match(/ location="'Now! \(2\)'!A1"/g)).toHaveLength(2)
    expect(xml).toContain(`display="to location='Now!!A1'"`)
    expect(xmlOf(file, 'xl/worksheets/_rels/sheet4.xml.rels')).toContain(
      `Target="#'A%2BB%20(2)'!A1"`,
    )
  })

  test('in a place that is written without quotes', async () => {
    const links =
      '<hyperlinks><hyperlink ref="A1" location="A+B!A1"/><hyperlink ref="A2" location="Stock list!A1"/></hyperlinks>'
    const second = workbookOf({
      sheets: [
        { name: 'A+B', cells: { A1: 1, A2: 2 }, after: links },
        { name: 'Stock list', cells: { A1: 1 } },
      ],
      names: '<definedName name="Stock">5</definedName>',
    })
    const first = workbookOf({
      sheets: [{ name: 'A+B', cells: { A1: 1 } }],
      names: '<definedName name="Stock">4</definedName>',
    })
    const xml = xmlOf(await merged(first, second), sheet(2))
    expect(xml).toContain('location="\'A+B (2)\'!A1"')
    expect(xml).toContain('location="Stock list!A1"')
  })

  test('in the titles that a page repeats, a link with an address, and a consolidation', async () => {
    const second = withParts(
      book(
        { A1: 1, A2: 2 },
        {
          after:
            '<dataConsolidate><dataRefs count="2"><dataRef ref="A1:A2" sheet="Data"/><dataRef name="Rate"/></dataRefs></dataConsolidate><hyperlinks><hyperlink ref="A1" r:id="rId1" location="Data!A1"/></hyperlinks>',
          links: { rId1: ['hyperlink', 'https://example.com/other.xlsx'] },
        },
      ),
      {
        [WORKBOOK]: before(
          '</workbook>',
          '<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">Data!$1:$1</definedName><definedName name="Rate">Data!$A$1</definedName></definedNames>',
        ),
      },
    )
    const file = await made(named({ Rate: '1' }, { A1: 1 }), append(second, 'more'), {
      op: 'insert_rows',
      sheet: { created: 'more', sheet: 'Data' },
      row: 1,
      count: 2,
    })
    expect(xmlOf(file, WORKBOOK)).toContain("'Data (2)'!$3:$3")
    expect(xmlOf(file, sheet(2))).toMatch(/<hyperlink [^>]*location="Data!A1"/)
    expect(xmlOf(file, sheet(2))).toContain(`sheet="Data (2)"`)
    expect(xmlOf(file, sheet(2))).toContain(`name="Rate_2"`)
  })

  test('in what a chart says of its pivot table, with quotes and without', async () => {
    const ours = workbookOf({
      sheets: ['Stock list', 'Sales', "Year's"].map((name) => ({ name, cells: { A1: 1 } })),
    })
    const sources = [
      "'[Shop.xlsx]Stock list'!Pivot1",
      '[Shop.xlsx]Sales!Pivot1',
      "[Shop.xlsx]Year's!Pivot1",
      "'[Shop.xlsx]Year''s'!Pivot1",
    ]
    const now = []
    for (const source of sources) {
      const second = withParts(shop, {
        [WORKBOOK]: (xml) => xml.replace('<sheet name="Report"', `<sheet name="Year's"`),
        [CHART]: before('<c:chart>', `<c:pivotSource><c:name>${source}</c:name></c:pivotSource>`),
      })
      const chart = xmlOf(await merged(ours, second), CHART)
      now.push(/<c:pivotSource><c:name>(.*?)<\/c:name>/.exec(chart)![1])
    }
    expect(now).toEqual([
      "'[Shop.xlsx]Stock list (2)'!Pivot1",
      '[Shop.xlsx]Sales (2)!Pivot1',
      "[Shop.xlsx]Year's (2)!Pivot1",
      "'[Shop.xlsx]Year''s (2)'!Pivot1",
    ])
  })

  test('in the source of a pivot table, and in the cell that a shape shows', async () => {
    const second = withParts(
      await made(
        shop,
        on('add_pivot', 'Sales', {
          sourceRange: 'A1:D5',
          rowFields: 'Month',
          values: [{ field: 'Sales', agg: 'sum' }],
          targetSheet: 'Report',
          targetCell: 'F1',
        }),
        on('add_shape', 'Report', { shapeType: 'rect', anchorCell: 'D12', text: 'Look' }),
      ),
      {
        'xl/drawings/drawing2.xml': (xml) => xml.replace('textlink=""', 'textlink="Sales!$$B$$2"'),
      },
    )
    const file = await merged(second, second)
    const caches = [...xmlOf(file, WORKBOOK).matchAll(/<pivotCache cacheId="(\d+)" r:id="(\w+)"/g)]
    expect(new Set(caches.map(([, number]) => number)).size).toBe(2)
    const partOf = (id: string) =>
      new RegExp(`Id="${id}"[^>]*Target="([^"]*)"|Target="([^"]*)"[^>]*Id="${id}"`)
        .exec(xmlOf(file, LINKS))!
        .slice(1)
        .find(Boolean)!
    const sources = caches.map(
      ([, , id]) =>
        /<worksheetSource[^>]*sheet="([^"]*)"/.exec(xmlOf(file, `xl/${partOf(id!)}`))![1],
    )
    expect(sources).toEqual(['Sales', 'Sales (2)'])
    const tables = [1, 2].map((number) => xmlOf(file, `xl/pivotTables/pivotTable${number}.xml`))
    expect(tables.map((xml) => /cacheId="(\d+)"/.exec(xml)![1])).toEqual(
      caches.map(([, number]) => number),
    )
    expect(xmlOf(file, 'xl/drawings/drawing4.xml')).toContain(`textlink="'Sales (2)'!$B$2"`)
  })

  test('in the older drawings, in any script', async () => {
    const drawn = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shape id="s1"><x:ClientData ObjectType="Pict"><x:FmlaPict>매출!$A$1</x:FmlaPict></x:ClientData></v:shape></xml>`
    const sales = (more: object = {}) =>
      workbookOf({ sheets: [{ name: '매출', cells: { A1: 1 }, ...more }] })
    const second = withParts(
      sales({
        after: '<legacyDrawing r:id="rId1"/>',
        links: { rId1: ['vmlDrawing', '../drawings/vmlDrawing1.vml'] },
      }),
      { 'xl/drawings/vmlDrawing1.vml': drawn },
    )
    expect(xmlOf(await merged(sales(), second), 'xl/drawings/vmlDrawing1.vml')).toContain(
      "<x:FmlaPict>'매출 (2)'!$A$1</x:FmlaPict>",
    )
  })

  test('but not where a text or another formula makes the place, which is refused', async () => {
    const link = { formula: 'HYPERLINK(A1,"Go")', value: 'Go' }
    const texts: Given['sheets'][0]['cells'][] = [
      { A1: { formula: '"#"&"Data!A1"', value: '#Data!A1' }, B1: link },
      { A1: '#Rate', B1: link },
      { A1: { formula: '1+1', value: 2 }, B1: { formula: '_xlfn.FORMULATEXT(A1)', value: '=1+1' } },
    ]
    for (const cells of texts)
      expect(await reasonOf(named({ Rate: '1' }, { A1: 1 }), named({ Rate: '2' }, cells))).toMatch(
        /^unsupported: .*a name had to change/,
      )
  })
})

describe('is refused', () => {
  test('when a formula has a name that only another of its sheets has', async () => {
    const second = workbookOf({
      sheets: [
        { name: 'Own', cells: { A1: { formula: 'Rate*2', value: 6 } } },
        { name: 'Other', cells: { A1: { formula: 'Own!Rate*2', value: 6 } } },
      ],
      names: '<definedName name="Rate" localSheetId="0">3</definedName>',
    })
    const first = named({ Rate: '7' }, { A1: 1 })
    expect(xmlOf(await merged(first, second), sheet(3))).toContain('<f>Own!Rate*2</f>')
    const lost = withParts(second, { [sheet(2)]: (xml) => xml.replace('Own!Rate', 'Rate') })
    expect(await reasonOf(first, lost)).toMatch(/^unsupported: .*name rate, which only the first/)
    const drawn = withParts(shop, {
      [CHART]: (xml) => xml.replace('Sales!$B$2:$B$5', '[0]!Shown'),
    })
    expect(await reasonOf(named({ Shown: 'Data!$A$1' }, { A1: 1 }), drawn)).toMatch(
      /^unsupported: .*name shown, which only the first/,
    )
  })

  test('when a name holds the place to which a formula links', async () => {
    const second = named({ Go: '"#Data!A1"' }, { A1: { formula: 'HYPERLINK(Go,"Link")' } })
    expect(await reasonOf(plain, second)).toMatch(/^unsupported: .*links to a place/)
  })

  test('with values from a table of another workbook', async () => {
    const second = book({ A1: { formula: 'SUM([1]Stock[Count])', value: 1 } })
    expect(await reasonOf(plain, second)).toMatch(/^unsupported: .*a table of another workbook/)
  })

  test('with pictures in cells as another program keeps them', async () => {
    const second = withParts(plain, { 'xl/cellimages.xml': '<etc:cellImages/>' })
    expect(await reasonOf(plain, second)).toMatch(/^unsupported: .*pictures in cells/)
  })

  test('when a list names a part that is missing', async () => {
    const second = withParts(plain, {
      [WORKBOOK]: before(
        '</workbook>',
        '<pivotCaches><pivotCache cacheId="1" r:id="rId9"/></pivotCaches>',
      ),
      [LINKS]: linked(['rId9', 'pivotCacheDefinition', 'pivotCache/pivotCacheDefinition1.xml']),
    })
    expect(await reasonOf(plain, second)).toMatch(/^unsupported: .*names a part that is missing/)
  })

  test('but not for a text that only reads like a function', async () => {
    const texts = {
      A1: { formula: '"Balance sheet (USD): "&B1', value: 'Balance sheet (USD): 1' },
      A2: { formula: '"Indirect (cost), cell (A1)"&B1', value: 'Indirect (cost), cell (A1)1' },
      B1: 1,
    }
    expect((await edit(plain, [append(book(texts))])).status).toBe('done')
  })

  test('when a name of the first file counts its sheets', async () => {
    const first = named({ Sheets: '_xlfn.SHEETS()' }, { A1: { formula: 'Sheets*10', value: 10 } })
    expect(await reasonOf(first, plain)).toMatch(/^unsupported: .*counts its sheets/)
  })

  test('with a control that only the older drawing has', async () => {
    const drawn = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shape id="s1"><x:ClientData ObjectType="Checkbox"/></v:shape></xml>`
    const second = withParts(
      book(
        { A1: 1 },
        {
          after: '<legacyDrawing r:id="rId1"/>',
          links: { rId1: ['vmlDrawing', '../drawings/vmlDrawing1.vml'] },
        },
      ),
      { 'xl/drawings/vmlDrawing1.vml': drawn },
    )
    expect(await reasonOf(plain, second)).toMatch(/^unsupported: .*form controls/)
  })

  test('but not for a text that is a cell of its own sheet', async () => {
    const formula = 'INDIRECT("A1")+INDIRECT( "$A$1:B2" )'
    const file = await merged(plain, book({ A1: 1, C1: { formula, value: 2 } }))
    expect(formulasIn(workbookIn(await read(file)))).toEqual({ 'Data (2)!C1': `=${formula}` })
  })
})

describe('what programs write in their own way stays valid', () => {
  test('when the first file says what the number of the usual format means', async () => {
    const first = withParts(plain, {
      [STYLES]: (xml) =>
        xml.replace(
          '<numFmts count="1">',
          '<numFmts count="2"><numFmt numFmtId="0" formatCode="General"/>',
        ),
    })
    expect(await reasonOf(first, plain)).toBe('done: ')
  })

  test('in the order that the format sets', async () => {
    const first = withParts(plain, {
      [WORKBOOK]: before(
        '</workbook>',
        '<fileRecoveryPr autoRecover="1"/><extLst><ext uri="{0}"/></extLst>',
      ),
    })
    const xml = xmlOf(await merged(first, named({ Rate: '1' }, { A1: 1 })), WORKBOOK)
    const order = ['</sheets>', '<definedNames>', '<calcPr', '<fileRecoveryPr', '<extLst>']
    const at = order.map((tag) => xml.indexOf(tag))
    expect(at).toEqual([...at].sort((one, other) => one - other))
    expect(at[0]).toBeGreaterThan(0)
  })

  test('with the notes that cells of new functions have', async () => {
    const array = 'xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"'
    const noted = (kind: string, declared: string, inside: string, cells: string) =>
      withParts(book({ A1: 1, B1: 2 }), {
        'xl/metadata.xml': `<metadata xmlns="${MAIN}" ${declared}><metadataTypes count="1"><metadataType name="${kind}" cellMeta="1"/></metadataTypes><futureMetadata name="${kind}" count="1"><bk><extLst><ext uri="{0}">${inside}</ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>`,
        [LINKS]: linked(['rId9', 'sheetMetadata', 'metadata.xml']),
        [TYPES]: typed(['/xl/metadata.xml', `${SPREADSHEET}.sheetMetadata+xml`]),
        [sheet(1)]: (xml) =>
          xml.replace('r="A1"', `r="A1" cm="1"`).replace('r="B1"', `r="B1" ${cells}`),
      })
    const second = noted('XLDAPR', array, '<xda:dynamicArrayProperties fDynamic="1"/>', 'cm="0"')
    const beside = await merged(noted('XLOTHER', '', '', ''), second)
    expect(xmlOf(beside, 'xl/metadata.xml')).toContain(array)
    expect(xmlOf(beside, 'xl/metadata.xml')).toContain('<rc t="2" v="0"/>')
    expect(xmlOf(beside, sheet(2))).toMatch(/r="A1" cm="2".*r="B1" cm="0"/)
    const again = xmlOf(await merged(second, second), 'xl/metadata.xml')
    expect(again.match(/<metadataType /g)).toHaveLength(1)
    expect(again).toContain('<rc t="1" v="1"/>')
  })

  test('with signs that need no other form, prefixes, and links that are closed apart', async () => {
    const second = withParts(book({ A1: 1, A2: 2, A3: 'Both' }, { looks: { A1: 2, A2: 1 } }), {
      [STYLES]: (xml) =>
        xml
          .replace('formatCode="#,##0.00"', 'formatCode="[>1000]#,##0;0"')
          .replace('</fill><fill>', '</fill>$-$<fill>'),
      [sheet(1)]: (xml) =>
        xml
          .replace('</sheetData>', '</sheetData><mergeCells><mergeCell ref="A3:B3"/></mergeCells>')
          .replace(/<(\/?)(?=[a-z])/gi, '<$1x:')
          .replace('xmlns=', 'xmlns:x='),
    })
    const first = withParts(plain, {
      'xl/calcChain.xml': `<calcChain xmlns="${MAIN}"><c r="A1" i="1"/></calcChain>`,
      [LINKS]: (xml) =>
        linked(['rId9', 'calcChain', 'calcChain.xml'])(xml).replace(
          'Target="calcChain.xml"/>',
          'Target="calcChain.xml"></Relationship>',
        ),
      [TYPES]: typed(['/xl/calcChain.xml', `${SPREADSHEET}.calcChain+xml`]),
    })
    const file = await merged(first, second)
    expect(xmlOf(file, STYLES)).toMatch(/formatCode="\[(?:>|&gt;)1000\]#,##0;0"/)
    expect(xmlOf(file, LINKS)).not.toContain('calcChain')
    const fills = xmlOf(file, STYLES).match(/<fills.*<\/fills>/s)![0]
    expect(fills.replace(/<[^>]*>/g, '')).toBe('')
    expect(workbookIn(await read(file)).sheets[1]!.merged).toEqual([
      { sheet: 'Data (2)', range: 'A3:B3' },
    ])
  })

  test('with links to other workbooks in the order of the list, not of the links', async () => {
    const other = (name: string) =>
      `<externalLink xmlns="${MAIN}"><externalBook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"><sheetNames><sheetName val="${name}"/></sheetNames></externalBook></externalLink>`
    const link = (target: string) =>
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLinkPath" Target="${target}" TargetMode="External"/></Relationships>`
    const second = withParts(book({ A1: { formula: '[1]One!A1+[2]Two!A1', value: 3 } }), {
      [WORKBOOK]: before(
        '</workbook>',
        '<externalReferences><externalReference r:id="rId8"/><externalReference r:id="rId7"/></externalReferences>',
      ),
      [LINKS]: linked(
        ['rId7', 'externalLink', 'externalLinks/externalLink1.xml'],
        ['rId8', 'externalLink', 'externalLinks/externalLink2.xml'],
      ),
      [TYPES]: typed(
        ['/xl/externalLinks/externalLink1.xml', `${SPREADSHEET}.externalLink+xml`],
        ['/xl/externalLinks/externalLink2.xml', `${SPREADSHEET}.externalLink+xml`],
      ),
      'xl/externalLinks/externalLink1.xml': other('Two'),
      'xl/externalLinks/externalLink2.xml': other('One'),
      'xl/externalLinks/_rels/externalLink1.xml.rels': link('two.xlsx'),
      'xl/externalLinks/_rels/externalLink2.xml.rels': link('one.xlsx'),
    })
    const file = await merged(plain, second)
    const ids = [...xmlOf(file, WORKBOOK).matchAll(/<externalReference r:id="([^"]*)"/g)]
    const targets = ids.map(([, id]) => {
      const tags = xmlOf(file, LINKS).match(/<Relationship [^>]*>/g)!
      const part = /Target="([^"]*)"/.exec(tags.find((tag) => tag.includes(`"${id}"`))!)![1]!
      const beside = part.replace('externalLinks/', 'xl/externalLinks/_rels/')
      return /Target="([^"]*)"/.exec(xmlOf(file, `${beside}.rels`))![1]
    })
    expect(targets).toEqual(['one.xlsx', 'two.xlsx'])
  })
})

describe('the look stays', () => {
  const ours = withTheme(shop, '1020', 'Arial')

  test('of a header, a table with styles of cells, and a workbook that is not locked', async () => {
    const second = withParts(withTheme(shop, 'C0A0', 'Verdana'), {
      [sheet(1)]: before(
        '<drawing ',
        '<headerFooter><oddHeader>&amp;C&amp;K04+000Shop</oddHeader></headerFooter>',
      ),
      'xl/tables/table1.xml': (xml) =>
        xml.replace('totalsRowShown="0"', 'totalsRowShown="0" headerRowCellStyle="Normal"'),
    })
    const file = await merged(ours, second)
    expect(xmlOf(file, sheet(5))).toContain('&amp;C&amp;KC0A048Shop')
    expect(xmlOf(file, 'xl/tables/table2.xml')).toContain('headerRowCellStyle="Normal 2"')
    const free = withParts(plain, {
      [STYLES]: (xml) =>
        xml.replace(
          /(<cellXfs count="3"><xf [^>]*)\/>/,
          '$1 applyProtection="1"><protection locked="0"/></xf>',
        ),
    })
    expect(xmlOf(await merged(free, plain), sheet(2))).toMatch(/<c [^>]*s="3"/)
  })

  test('of a number whose format has a number that the first file gives another one', async () => {
    const first = withParts(plain, {
      [STYLES]: (xml) =>
        xml.replace(
          '<numFmts count="1">',
          '<numFmts count="2"><numFmt numFmtId="10" formatCode="0.0"/>',
        ),
    })
    const second = withParts(book({ A1: 0.5 }, { looks: { A1: 2 } }), {
      [STYLES]: (xml) => xml.replace('<xf numFmtId="164"', '<xf numFmtId="10"'),
    })
    const now = workbookIn(await read(await merged(first, second)))
    expect(now.sheets[1]!.cells[0]).toMatchObject({ format: { numberFormat: '0.00%' } })
  })

  test('of cells that take it from the usual style, or from a list that is not there', async () => {
    const centered = withParts(plain, {
      [STYLES]: (xml) =>
        xml.replace(
          /(<cellStyleXfs count="1"><xf [^>]*)\/>/,
          '$1><alignment horizontal="center"/><protection locked="0"/></xf>',
        ),
    })
    const without = withParts(plain, {
      [STYLES]: (xml) =>
        xml
          .replace(/<cellStyleXfs.*?<\/cellStyleXfs>/, '')
          .replace(/<cellStyles.*?<\/cellStyles>/, '')
          .replace(/<borders.*?<\/borders>/, ''),
    })
    for (const second of [plain, without]) {
      const file = await merged(centered, second)
      const styles = xmlOf(file, STYLES)
      expect(xmlOf(file, sheet(2))).toMatch(/<c [^>]*s="3"/)
      expect(styles).toMatch(
        /<cellXfs.*?(<xf [^>]*xfId="0"[^>]*>.*?){3}<xf [^>]*borderId="1"[^>]*xfId="1"/,
      )
      expect(styles).toMatch(/<borders count="2"/)
    }
    expect(xmlOf(await merged(without, centered), STYLES)).toMatch(
      /<cellStyleXfs count="2"><xf [^>]*\/><xf [^>]*><alignment horizontal="center"\/>/,
    )
  })

  test('of columns that stand in another order, and of one that comes before them', async () => {
    const columns =
      '<col min="3" max="3" width="20" customWidth="1" outlineLevel="1"/><col min="1" max="1" width="15" customWidth="1"/>'
    const second = withParts(book({ A1: 1 }, { columns }), {
      [STYLES]: (xml) => xml.replace('<sz val="11"/>', '<sz val="12"/>'),
    })
    const file = await merged(plain, second)
    const ranges = [...xmlOf(file, sheet(2)).matchAll(/<col [^>]*min="(\d+)" max="(\d+)"/g)]
    expect(ranges.map(([, from, to]) => `${from}-${to}`)).toEqual(['1-1', '2-2', '3-3', '4-16384'])
    for (const column of ['A', 'B'])
      await made(plain, append(second, 'more'), {
        op: 'insert_cols',
        sheet: { created: 'more', sheet: 'Data' },
        column,
        count: 1,
      })
  })

  test('of a file whose fonts are for Korean', async () => {
    const korean = withParts(withTheme(shop, 'C0A0', 'Verdana'), {
      'xl/theme/theme1.xml': (xml) =>
        xml.replace(
          /(<a:minorFont>.*?)(<\/a:minorFont>)/s,
          '$1<a:font script="Hang" typeface="맑은 고딕"/>$2',
        ),
      [STYLES]: (xml) => xml.replace(/<name val="[^"]*"\/>(?=<scheme)/g, '<name val="맑은 고딕"/>'),
      [sheet(4)]: (xml) =>
        xml.replace(
          '</sheetData>',
          '<row r="90"><c r="A90" t="inlineStr"><is><r><rPr><sz val="11"/><rFont val="맑은 고딕"/><scheme val="minor"/></rPr><t>합계</t></r><r><t> (원)</t></r></is></c></row></sheetData>',
        ),
    })
    const file = await merged(ours, korean)
    expect(xmlOf(file, STYLES)).toContain('<name val="맑은 고딕"/>')
    expect(xmlOf(file, sheet(8))).toContain('<rFont val="맑은 고딕"/></rPr>')
  })

  test('of a chart, with what its kind draws and no more', async () => {
    const drawn = async (kind: string, style: string) => {
      const second = withParts(withTheme(shop, 'C0A0', 'Verdana'), {
        [CHART]: (xml) =>
          xml
            .replace(/<c:barDir[^>]*><c:grouping[^>]*>/, style)
            .replaceAll('c:barChart>', `c:${kind}>`),
      })
      const chart = xmlOf(await merged(ours, second), 'xl/charts/chart2.xml')
      return /<\/c:tx>(<c:spPr>.*?)<c:cat>/s.exec(chart)![1]
    }
    const color = '<a:solidFill><a:srgbClr val="C0A048"/></a:solidFill>'
    const line = `<a:ln>${color}</a:ln>`
    const marker = `<c:marker><c:spPr>${color}${line}</c:spPr></c:marker>`
    expect(await drawn('radarChart', '<c:radarStyle val="filled"/>')).toBe(
      `<c:spPr>${color}</c:spPr>`,
    )
    expect(await drawn('radarChart', '<c:radarStyle val="standard"/>')).toBe(
      `<c:spPr>${line}</c:spPr>`,
    )
    expect(await drawn('scatterChart', '<c:scatterStyle val="marker"/>')).toBe(
      `<c:spPr>${color}<a:ln><a:noFill/></a:ln></c:spPr>${marker}`,
    )
    expect(await drawn('scatterChart', '<c:scatterStyle val="lineMarker"/>')).toBe(
      `<c:spPr>${line}</c:spPr>${marker}`,
    )
  })

  test('of theme colors that are written without the usual names, which are refused', async () => {
    const bare = (file: Uint8Array) =>
      withParts(file, {
        'xl/theme/theme1.xml': (xml) =>
          xml.replace(/<(\/?)a:/g, '<$1').replace('xmlns:a=', 'xmlns='),
      })
    expect(await reasonOf(bare(ours), bare(withTheme(shop, 'C0A0', 'Arial')))).toMatch(
      /^unsupported: .*a theme that it does not hold/,
    )
  })

  const shape = (fill: string, run: string) => (xml: string) =>
    xml.replace(
      '</xdr:wsDr>',
      `<xdr:twoCellAnchor><xdr:from><xdr:col>9</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>9</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>12</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>14</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to><xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="9" name="Box"/><xdr:cNvSpPr/></xdr:nvSpPr><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}</xdr:spPr><xdr:style><a:lnRef idx="1"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></xdr:style><xdr:txBody><a:bodyPr/><a:p><a:r>${run}<a:t>Hello</a:t></a:r></a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`,
    )

  test('of the text in a shape, and of a picture that fills one', async () => {
    const color =
      '<a:rPr><a:solidFill><a:schemeClr val="accent1"><a:lumMod val="75000"/></a:schemeClr></a:solidFill></a:rPr>'
    const theirs = withTheme(shop, 'C0A0', 'Verdana')
    for (const run of ['', color]) {
      const second = withParts(theirs, { [DRAWING]: shape('', run) })
      const drawn = xmlOf(await merged(ours, second), 'xl/drawings/drawing2.xml')
      expect(drawn).toMatch(/<a:rPr>.*<a:latin typeface="Verdana"\/><\/a:rPr><a:t>Hello/)
      expect(drawn).not.toContain('schemeClr')
      expect(drawn).toMatch(
        /<\/a:prstGeom><a:solidFill><a:srgbClr val="C0A048"\/><\/a:solidFill><a:ln/,
      )
    }
    const red =
      '<a:pPr><a:defRPr><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:defRPr></a:pPr>'
    const second = withParts(theirs, {
      [DRAWING]: (xml) =>
        shape('', '')(xml).replace('<a:p><a:r><a:t>Hello', `<a:p>${red}<a:r><a:t>Hello`),
    })
    expect(xmlOf(await merged(ours, second), 'xl/drawings/drawing2.xml')).toMatch(
      /<a:rPr><a:latin typeface="Verdana"\/><\/a:rPr><a:t>Hello/,
    )
    const fill = '<a:blipFill><a:blip r:embed="rIdFill"/></a:blipFill>'
    const filled = withParts(shop, {
      [DRAWING]: shape(fill, ''),
      'xl/media/fill.png': Buffer.from(PIXEL, 'base64'),
      'xl/drawings/_rels/drawing1.xml.rels': linked(['rIdFill', 'image', '../media/fill.png']),
    })
    expect(xmlOf(await merged(filled, filled), 'xl/drawings/drawing2.xml')).toContain(fill)
  })

  test('of a chart that names no prefix, and is refused when its theme is not there', async () => {
    const bare = (xml: string) =>
      xml
        .replace(/<(\/?)c:/g, '<$1')
        .replace('xmlns:c=', 'xmlns=')
        .replace(' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"', '')
        .replace(/<title>.*?<\/title>/, '')
    const second = withParts(withTheme(shop, 'C0A0', 'Verdana'), { [CHART]: bare })
    expect(xmlOf(await merged(ours, second), 'xl/charts/chart2.xml')).toMatch(
      /xmlns:a="[^"]*main".*<a:srgbClr val="C0A048"\/>/s,
    )
    expect(await reasonOf(ours, shop)).toMatch(/^unsupported: .*a theme that it does not hold/)
  })
})

describe('in a list', () => {
  test('a file can be called as a sheet is, and its chart was not there before', async () => {
    const answer = await edit(shop, [
      append(shop, 'sales'),
      {
        op: 'edit_chart',
        chartPath: { created: 'sales', part: CHART },
        title: 'New',
      },
    ])
    expect(changesOf(answer).at(-1)).toEqual({
      edit: 1,
      before: null,
      after: { part: 'xl/charts/chart2.xml' },
    })
  })

  test('a formula that finds a cell by a text sees what was edited in the other file', async () => {
    const first = workbookOf({
      sheets: [
        { name: 'Summary', cells: { A1: { formula: 'INDIRECT("Data!A1")', value: '#REF!' } } },
      ],
    })
    const answer = await edit(first, [
      append(plain, 'more'),
      { op: 'set_cell', sheet: { created: 'more', sheet: 'Data' }, address: 'A1', value: 250 },
    ])
    expect(xmlOf(bytesOf(answer), sheet(1))).toContain('<v>250</v>')
  })

  test('a name means the sheet of your file, also when that was deleted', async () => {
    const first = workbookOf({
      sheets: [
        { name: 'Summary', cells: { A1: 1 } },
        { name: 'Data', cells: { A1: 2 } },
      ],
    })
    const removed = [on('delete_sheet', 'Data', {}), append(plain, 'more')]
    for (const last of [set('Data', 'A1', 9), set('Summary', 'A1', '=Data!A1')])
      expect(await edit(first, [...removed, last])).toMatchObject({
        status: 'failed',
        step: 'address',
        earlierEdit: 0,
      })
  })
})
