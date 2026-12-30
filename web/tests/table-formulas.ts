import { strFromU8, unzipSync } from 'fflate'
import { workbookOf } from '../library/files/tests/workbooks'

type Given = { formula: string; value: string | number }
const formula = (formula: string, value: string | number): Given => ({ formula, value })

/** What the editor calculates, by its cell in `Report`, with the result that the file has. */
export const CALCULATED = {
  A1: formula('SUM(Stock[Count])', 6),
  A2: formula('SUM(Stock[[#Data],[Count]])', 6),
  A3: formula('SUM(Stock[[Count]:[Price]])', 66),
  A4: formula('SUM(Stock[#Data])', 206),
  A5: formula('COUNTA(Stock[#Headers])', 4),
  A6: formula('VLOOKUP("Nut",Stock,2,FALSE)', 2),
  A7: formula('SUM(재고[수량])', 15),
  A8: formula('SUM(Stock[Amount])', 140),
  A9: formula('SUMIFS(Stock[Price],Stock[Count],">1")', 50),
  A10: formula('INDEX(Data!C3:C5,MATCH("Nut",Stock[Item],0))', 2),
}
/** What it doesn't. */
export const KEPT = {
  B1: formula('Stock[[#Totals],[Count]]', 6),
  B2: formula('SUM(Stock[#All])', 212),
  B3: formula('INDEX(Stock[Count],MATCH("Nut",Stock[Item],0))', 2),
  B4: formula('Stock[Count]*2', 4),
  B5: formula('SUM(Prices_2026[Net])', 9),
  B6: formula("SUM(Prices_2026['#])", 4),
  B7: formula('SUM(OFFSET(Stock[Count],0,1))', 60),
  B8: formula('SUM(재고[Price ($)])', 11),
}

const row = (row: number, item: string, count: number, price: number) => ({
  [`B${row}`]: item,
  [`C${row}`]: count,
  [`D${row}`]: price,
  [`E${row}`]: formula('Stock[[#This Row],[Count]]*Stock[[#This Row],[Price]]', count * price),
})
const table = (id: number, name: string, ref: string, columns: string[], totals = '') =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${id}" name="${name}" displayName="${name}" ref="${ref}" ${totals || 'totalsRowShown="0"'}><tableColumns count="${columns.length}">${columns.map((column, at) => `<tableColumn id="${at + 1}" name="${column}"/>`).join('')}</tableColumns><tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/></table>`
const beside = Object.fromEntries(
  Array.from({ length: 12 }, (_, at) => [
    [`A${at + 1}`, 1000],
    [`F${at + 1}`, 1000],
  ]).flat() as [string, number][],
)

/** `Data` has the tables, with 1000 in every cell on their left and their right. */
export const tablesAndFormulas = Buffer.from(
  workbookOf({
    sheets: [
      {
        name: 'Data',
        cells: {
          ...beside,
          B2: 'Item',
          C2: 'Count',
          D2: 'Price',
          E2: 'Amount',
          ...row(3, 'Bolt', 1, 10),
          ...row(4, 'Nut', 2, 20),
          ...row(5, 'Screw', 3, 30),
          B6: 'Total',
          C6: formula('SUBTOTAL(109,Stock[Count])', 6),
          H2: '품목',
          I2: '수량',
          J2: 'Price ($)',
          H3: '연필',
          I3: 7,
          J3: 5,
          H4: '공책',
          I4: 8,
          J4: 6,
          L2: 'Net',
          M2: '#',
          L3: 9,
          M3: 4,
          O2: formula('SUM(Stock[Count])', 6),
        },
        after:
          '<tableParts count="3"><tablePart r:id="rId1"/><tablePart r:id="rId2"/><tablePart r:id="rId3"/></tableParts>',
        links: {
          rId1: ['table', '../tables/table1.xml'],
          rId2: ['table', '../tables/table2.xml'],
          rId3: ['table', '../tables/table3.xml'],
        },
      },
      { name: 'Report', cells: { ...CALCULATED, ...KEPT } },
    ],
    parts: {
      'xl/tables/table1.xml': table(
        1,
        'Stock',
        'B2:E6',
        ['Item', 'Count', 'Price', 'Amount'],
        'totalsRowCount="1"',
      ),
      'xl/tables/table2.xml': table(2, '재고', 'H2:J4', ['품목', '수량', 'Price ($)']),
      'xl/tables/table3.xml': table(3, 'Prices_2026', 'L2:M3', ['Net', '#']),
    },
  }),
)

const plain = (xml: string) =>
  xml
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')

/** The formulas of a saved sheet with their results, by cell. */
export function formulasIn(workbook: Uint8Array, sheet: number): Record<string, Given> {
  const xml = strFromU8(unzipSync(workbook)[`xl/worksheets/sheet${sheet}.xml`]!)
  return Object.fromEntries(
    [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f>([^<]*)<\/f><v>([^<]*)<\/v>/g)].map(
      ([, address, text, value]) => [
        address!,
        formula(plain(text!), Number.isNaN(Number(value)) ? value! : Number(value)),
      ],
    ),
  )
}
