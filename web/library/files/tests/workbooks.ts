import { strToU8, zipSync } from 'fflate'
import type { CellValue, Edit, EditAnswer, SheetPlace, WorkbookContent } from '../contract'
import { linked, typed, withParts } from './parts'

export type CellGiven = string | number | boolean | { formula: string; value?: string | number }
type SheetGiven = {
  name: string
  cells: Readonly<Record<string, CellGiven>>
  /** The looks of cells, by their index in the styles below. */
  looks?: Readonly<Record<string, number>>
  hidden?: true
  views?: string
  columns?: string
  /** What follows the cells, in the order of the format. */
  after?: string
  links?: Readonly<Record<string, readonly [type: string, target: string]>>
}
type WorkbookGiven = {
  sheets: readonly SheetGiven[]
  names?: string
  settings?: string
  active?: number
  parts?: Readonly<Record<string, string | Uint8Array>>
}

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const NAMESPACES = `xmlns="${MAIN}" xmlns:r="${RELATIONSHIPS}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"`
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

export const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')

function cellXml(address: string, given: CellGiven, look?: number): string {
  const style = look ? ` s="${look}"` : ''
  if (typeof given === 'object') {
    const { formula, value } = given
    const shown = value === undefined ? '' : `<v>${escaped(String(value))}</v>`
    const type = typeof value === 'string' ? (value.startsWith('#') ? ' t="e"' : ' t="str"') : ''
    return `<c r="${address}"${style}${type}><f>${escaped(formula)}</f>${shown}</c>`
  }
  if (typeof given === 'boolean')
    return `<c r="${address}"${style} t="b"><v>${given ? 1 : 0}</v></c>`
  if (typeof given === 'number') return `<c r="${address}"${style}><v>${given}</v></c>`
  return `<c r="${address}"${style} t="inlineStr"><is><t xml:space="preserve">${escaped(given)}</t></is></c>`
}

const columnOf = (address: string) => address.replace(/\d+$/, '')
const rowOf = (address: string) => Number(/\d+$/.exec(address)![0])
const byColumn = (one: string, other: string) =>
  columnOf(one).length - columnOf(other).length || (columnOf(one) < columnOf(other) ? -1 : 1)

function sheetXml({ cells, looks = {}, views = '', columns = '', after = '' }: SheetGiven): string {
  const rows = new Map<number, string[]>()
  for (const address of Object.keys(cells))
    rows.set(rowOf(address), [...(rows.get(rowOf(address)) ?? []), address])
  const last = [...rows.keys()].reduce((most, row) => Math.max(most, row), 1)
  const widest = Object.keys(cells).sort(byColumn).at(-1) ?? 'A1'
  const data = [...rows]
    .sort(([one], [other]) => one - other)
    .map(
      ([row, addresses]) =>
        `<row r="${row}">${addresses
          .sort(byColumn)
          .map((address) => cellXml(address, cells[address]!, looks[address]))
          .join('')}</row>`,
    )
  return `${HEAD}<worksheet ${NAMESPACES}><dimension ref="A1:${columnOf(widest)}${last}"/><sheetViews><sheetView workbookViewId="0">${views}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>${columns && `<cols>${columns}</cols>`}<sheetData>${data.join('')}</sheetData>${after}</worksheet>`
}

const STYLES = `${HEAD}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FFAA0000"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFEE00"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

const TYPES: readonly (readonly [RegExp, string])[] = [
  [
    /^xl\/worksheets\/[^/]+$/,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml',
  ],
  [/^xl\/tables\/[^/]+$/, 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml'],
  [
    /^xl\/comments\d+\.xml$/,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml',
  ],
  [/^xl\/threadedComments\//, 'application/vnd.ms-excel.threadedcomments+xml'],
  [/^xl\/persons\//, 'application/vnd.ms-excel.person+xml'],
  [/^xl\/drawings\/[^/]+\.xml$/, 'application/vnd.openxmlformats-officedocument.drawing+xml'],
  [/^xl\/charts\/[^/]+$/, 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'],
]

const linksXml = (links: Readonly<Record<string, readonly [string, string]>>) =>
  `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Object.entries(
    links,
  )
    .map(([id, [type, target]]) => {
      const full = type.startsWith('http') ? type : `${RELATIONSHIPS}/${type}`
      const mode = target.startsWith('https:') ? ' TargetMode="External"' : ''
      return `<Relationship Id="${id}" Type="${full}" Target="${escaped(target)}"${mode}/>`
    })
    .join('')}</Relationships>`

export function workbookOf(given: WorkbookGiven): Uint8Array {
  const { sheets, names = '', settings = '', active = 0, parts = {} } = given
  const texts: Record<string, string | Uint8Array> = {
    '_rels/.rels': linksXml({ rId1: ['officeDocument', 'xl/workbook.xml'] }),
    'xl/workbook.xml': `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${RELATIONSHIPS}">${settings}<bookViews><workbookView activeTab="${active}"/></bookViews><sheets>${sheets
      .map(
        ({ name, hidden }, at) =>
          `<sheet name="${escaped(name)}" sheetId="${at + 1}"${hidden ? ' state="hidden"' : ''} r:id="rId${at + 1}"/>`,
      )
      .join('')}</sheets>${names && `<definedNames>${names}</definedNames>`}</workbook>`,
    'xl/_rels/workbook.xml.rels': linksXml({
      ...Object.fromEntries(
        sheets.map((_, at) => [
          `rId${at + 1}`,
          ['worksheet', `worksheets/sheet${at + 1}.xml`] as const,
        ]),
      ),
      rIdStyles: ['styles', 'styles.xml'],
      ...(parts['xl/persons/person.xml'] && {
        rIdPersons: [
          'http://schemas.microsoft.com/office/2017/10/relationships/person',
          'persons/person.xml',
        ] as const,
      }),
    }),
    'xl/styles.xml': STYLES,
    ...parts,
  }
  for (const [at, sheet] of sheets.entries()) {
    texts[`xl/worksheets/sheet${at + 1}.xml`] = sheetXml(sheet)
    if (sheet.links) texts[`xl/worksheets/_rels/sheet${at + 1}.xml.rels`] = linksXml(sheet.links)
  }
  const overrides = Object.keys(texts).flatMap((name) => {
    const type = TYPES.find(([pattern]) => pattern.test(name))?.[1]
    return type ? `<Override PartName="/${name}" ContentType="${type}"/>` : []
  })
  texts['[Content_Types].xml'] =
    `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${overrides.join('')}</Types>`
  return zipSync(
    Object.fromEntries(
      Object.entries(texts).map(([name, text]) => [
        name,
        typeof text === 'string' ? strToU8(text) : text,
      ]),
    ),
  )
}

export const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

const anchored = (column: number, row: number, object: string) =>
  `<xdr:twoCellAnchor><xdr:from><xdr:col>${column}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>${column + 3}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row + 6}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${object}<xdr:clientData/></xdr:twoCellAnchor>`
const drawing = (...objects: string[]) =>
  `${HEAD}<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${RELATIONSHIPS}">${objects.join('')}</xdr:wsDr>`
const picture = `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>`
const graphic = `<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="3" name="Sales by month"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rId2"/></a:graphicData></a:graphic></xdr:graphicFrame>`
const chart = (sheet: string) =>
  `${HEAD}<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Sales</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:strRef><c:f>${sheet}!$B$1</c:f><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>Sales</c:v></c:pt></c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:f>${sheet}!$A$2:$A$5</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>${sheet}!$B$2:$B$5</c:f></c:numRef></c:val></c:ser><c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/><c:crossAx val="2"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:crossAx val="1"/></c:valAx></c:plotArea></c:chart></c:chartSpace>`
const NOTED = `<comments xmlns="${MAIN}"><authors><author>Kim</author><author>tc={11111111-1111-4111-8111-111111111111}</author></authors><commentList><comment ref="A3" authorId="0"><text><t>Check this</t></text></comment><comment ref="C5" authorId="1"><text><t>[Threaded comment]</t></text></comment></commentList></comments>`
const noteShape = (id: number, row: number, column: number) =>
  `<v:shape id="_x0000_s10${id}" type="#_x0000_t202" style="position:absolute;visibility:hidden"><v:textbox/><x:ClientData ObjectType="Note"><x:Anchor>${column + 1}, 15, ${row}, 2, ${column + 3}, 15, ${row + 4}, 4</x:Anchor><x:Row>${row}</x:Row><x:Column>${column}</x:Column></x:ClientData></v:shape>`
const NOTE_SHAPES = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"/>${noteShape(25, 2, 0)}${noteShape(26, 4, 2)}</xml>`
const THREADED = `<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><threadedComment ref="C5" dT="2026-01-02T03:04:05.00" personId="{22222222-2222-4222-8222-222222222222}" id="{11111111-1111-4111-8111-111111111111}"><text>Why so low?</text></threadedComment><threadedComment ref="C5" dT="2026-01-02T04:04:05.00" personId="{22222222-2222-4222-8222-222222222222}" id="{33333333-3333-4333-8333-333333333333}" parentId="{11111111-1111-4111-8111-111111111111}"><text>It was a holiday</text></threadedComment></ThreadedComments>`
const PERSONS = `<personList xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments"><person displayName="Lee" id="{22222222-2222-4222-8222-222222222222}" userId="lee" providerId="None"/></personList>`
const TABLE = `<table xmlns="${MAIN}" id="1" name="Stock" displayName="Stock" ref="A1:C4" totalsRowShown="0"><autoFilter ref="A1:C4"/><tableColumns count="3"><tableColumn id="1" name="Item"/><tableColumn id="2" name="Count"/><tableColumn id="3" name="Price"/></tableColumns><tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/></table>`

const MICROSOFT = 'http://schemas.microsoft.com/office'

/**
 * Four sheets. `Sales` has numbers by month with notes, a picture, a chart and rules, `Stock list`
 * a table, `Report` formulas over both, and `Terms` is hidden.
 */
export const shop = workbookOf({
  active: 0,
  names:
    '<definedName name="Total">Sales!$B$2:$B$5</definedName><definedName name="Rate">0.1</definedName>',
  sheets: [
    {
      name: 'Sales',
      cells: {
        A1: 'Month',
        B1: 'Sales',
        C1: 'Cost',
        D1: 'Profit',
        A2: 'Jan',
        B2: 100,
        C2: 60,
        D2: { formula: 'B2-C2', value: 40 },
        A3: 'Feb',
        B3: 200,
        C3: 90,
        D3: { formula: 'B3-C3', value: 110 },
        A4: 'Mar',
        B4: 300,
        C4: 120,
        D4: { formula: 'B4-C4', value: 180 },
        A5: 'Apr',
        B5: 400,
        C5: 350,
        D5: { formula: 'B5-C5', value: 50 },
        A7: 'Sum',
        B7: { formula: 'SUM(B2:B5)', value: 1000 },
        C7: { formula: 'SUM(C2:C5)', value: 620 },
        D7: { formula: 'B7-C7', value: 380 },
      },
      looks: { A1: 1, B1: 1, C1: 1, D1: 1, B7: 2, C7: 2, D7: 2 },
      views: '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
      columns: '<col min="1" max="1" width="18" customWidth="1"/>',
      after: `<mergeCells count="1"><mergeCell ref="A9:B9"/></mergeCells><conditionalFormatting sqref="B2:B5"><cfRule type="expression" priority="1"><formula>$B2&gt;$C2*2</formula></cfRule></conditionalFormatting><dataValidations count="1"><dataValidation type="whole" operator="between" allowBlank="1" sqref="C2:C5"><formula1>0</formula1><formula2>1000</formula2></dataValidation></dataValidations><hyperlinks><hyperlink ref="A7" location="Report!A1"/><hyperlink ref="A2" r:id="rId4"/></hyperlinks><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/><drawing r:id="rId1"/><legacyDrawing r:id="rId2"/>`,
      links: {
        rId1: ['drawing', '../drawings/drawing1.xml'],
        rId2: ['vmlDrawing', '../drawings/vmlDrawing1.vml'],
        rId3: ['comments', '../comments1.xml'],
        rId4: ['hyperlink', 'https://example.com/jan?a=1&b=2'],
        rId5: [
          `${MICROSOFT}/2017/10/relationships/threadedComment`,
          '../threadedComments/threadedComment1.xml',
        ],
      },
    },
    {
      name: 'Stock list',
      cells: {
        A1: 'Item',
        B1: 'Count',
        C1: 'Price',
        A2: 'Pen',
        B2: 5,
        C2: 2,
        A3: 'Cup',
        B3: 7,
        C3: 4,
        A4: 'Bag',
        B4: 9,
        C4: 30,
      },
      after: '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>',
      links: { rId1: ['table', '../tables/table1.xml'] },
    },
    {
      name: 'Report',
      cells: {
        A1: 'Sales',
        B1: { formula: 'SUM(Total)', value: 1000 },
        A2: 'Best month',
        B2: { formula: 'MAX(Sales!B2:B5)', value: 400 },
        A3: 'April',
        B3: { formula: 'Sales!B5*2', value: 800 },
        A4: 'In stock',
        B4: { formula: 'SUM(Stock[Count])', value: 21 },
        A5: 'Bags',
        B5: { formula: "'Stock list'!B4", value: 9 },
        A6: 'Of B1',
        B6: { formula: 'B1/2', value: 500 },
        A7: 'With the rate',
        B7: { formula: 'B8*(1+Rate)', value: 13.2 },
        A8: 'Constant',
        B8: 12,
      },
    },
    { name: 'Terms', hidden: true, cells: { A1: 'Net 30' } },
  ],
  parts: {
    'xl/drawings/drawing1.xml': drawing(anchored(5, 1, picture), anchored(5, 9, graphic)),
    'xl/drawings/_rels/drawing1.xml.rels': linksXml({
      rId1: ['image', '../media/image1.png'],
      rId2: ['chart', '../charts/chart1.xml'],
    }),
    'xl/media/image1.png': Buffer.from(PIXEL, 'base64'),
    'xl/charts/chart1.xml': chart('Sales'),
    'xl/comments1.xml': HEAD + NOTED,
    'xl/drawings/vmlDrawing1.vml': NOTE_SHAPES,
    'xl/threadedComments/threadedComment1.xml': HEAD + THREADED,
    'xl/persons/person.xml': HEAD + PERSONS,
    'xl/tables/table1.xml': HEAD + TABLE,
  },
})

/** `Sum` adds one cell of three sheets with one reference, and has rules of the newer kind. */
export const quarters = workbookOf({
  sheets: [
    ...['Jan', 'Feb', 'Mar'].map((name, at) => ({
      name,
      cells: { A1: name, A2: at + 1, B2: 10 * (at + 1), A3: at + 4 },
    })),
    {
      name: 'Sum',
      cells: {
        A1: { formula: 'SUM(Jan:Mar!A2)', value: 6 },
        A2: { formula: 'Jan!A3+1', value: 5 },
      },
      after: `<extLst><ext uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}"><x14:dataValidations count="1"><x14:dataValidation type="list" allowBlank="1"><x14:formula1><xm:f>Feb!$A$1:$A$3</xm:f></x14:formula1><xm:sqref>C1</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst>`,
    },
  ],
})

export const on = (op: string, sheet: string, more: object = {}): Edit => ({ op, sheet, ...more })
export const set = (sheet: string, address: string, value: unknown) =>
  on('set_cell', sheet, { address, value })

/** What every cell shows, by its sheet and its address. */
export const valuesIn = ({ sheets }: WorkbookContent): Record<string, CellValue> =>
  Object.fromEntries(
    sheets.flatMap(({ cells }) =>
      cells.map(({ place, value }) => [`${place.sheet}!${place.range}`, value]),
    ),
  )
export const formulasIn = ({ sheets }: WorkbookContent): Record<string, string> =>
  Object.fromEntries(
    sheets.flatMap(({ cells }) =>
      cells.flatMap(({ place, formula }) =>
        formula ? [[`${place.sheet}!${place.range}`, formula]] : [],
      ),
    ),
  )
export function changesOf(answer: EditAnswer) {
  if (answer.status !== 'done') throw new Error(JSON.stringify(answer))
  return answer.changes
}
/** The cells that were only calculated again. */
export const calculatedIn = (answer: EditAnswer): string[] =>
  changesOf(answer)
    .filter(({ edit }) => edit === null)
    .map(({ after }) => {
      const { sheet, range } = after as Required<SheetPlace>
      return `${sheet}!${range}`
    })

const COLORS = 'dk1 lt1 dk2 lt2 accent1 accent2 accent3 accent4 accent5 accent6 hlink folHlink'
const themeOf = (start: string, face: string) =>
  `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="${face}"><a:themeElements><a:clrScheme name="${face}">${COLORS.split(
    ' ',
  )
    .map(
      (slot, at) =>
        `<a:${slot}><a:srgbClr val="${start}${(at * 16 + 8).toString(16).padStart(2, '0')}"/></a:${slot}>`,
    )
    .join(
      '',
    )}</a:clrScheme><a:fontScheme name="${face}"><a:majorFont><a:latin typeface="${face} Head"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${face}"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`
export const withTheme = (file: Uint8Array, start: string, face: string, size = 11) =>
  withParts(file, {
    'xl/theme/theme1.xml': themeOf(start, face),
    'xl/_rels/workbook.xml.rels': linked(['rIdTheme', 'theme', 'theme/theme1.xml']),
    '[Content_Types].xml': typed([
      '/xl/theme/theme1.xml',
      'application/vnd.openxmlformats-officedocument.theme+xml',
    ]),
    'xl/styles.xml': (xml) =>
      xml
        .replace(
          '<sz val="11"/><name val="Calibri"/></font>',
          `<sz val="${size}"/><color theme="1"/><name val="${face}"/><scheme val="minor"/></font>`,
        )
        .replace('<color rgb="FFAA0000"/>', '<color theme="4"/>')
        .replace('<fgColor rgb="FFFFEE00"/>', '<fgColor theme="5" tint="0.5"/>'),
  })
