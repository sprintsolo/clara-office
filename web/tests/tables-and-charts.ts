import { strFromU8, unzipSync } from 'fflate'
import { shop } from '../library/files/tests/workbooks'
import { changeParts } from './moving-cells'

const points = (values: readonly (string | number)[]) =>
  `<c:ptCount val="${values.length}"/>${values.map((value, at) => `<c:pt idx="${at}"><c:v>${value}</c:v></c:pt>`).join('')}`

/** The chart of `Sales` stores its labels and its numbers, and `Report` has a formula for a whole table row. */
export const soldAndStocked = changeParts(shop, (xml, part) =>
  part === 'xl/charts/chart1.xml'
    ? xml
        .replace(
          '$A$2:$A$5</c:f>',
          `$&<c:strCache>${points(['Jan', 'Feb', 'Mar', 'Apr'])}</c:strCache>`,
        )
        .replace(
          '$B$2:$B$5</c:f>',
          `$&<c:numCache><c:formatCode>General</c:formatCode>${points([100, 200, 300, 400])}</c:numCache>`,
        )
        .replace('</c:plotArea>', '$&<c:plotVisOnly val="1"/>')
    : part === 'xl/worksheets/sheet3.xml'
      ? xml.replace(
          '<f>B1/2</f><v>500</v>',
          '<f>SUM(Stock[[Count]:[Price]])+COUNTA(Stock[[#Headers],[Count]])</f><v>58</v>',
        )
      : xml,
)

type Heading = { cells: Record<string, string | number | null>; after: object }
const heading = (cells: Heading['cells'], headings: string[], column: string): Heading => {
  const [, second, third] = headings
  const alone = /^[\p{L}\d ]+$/u.test(second!) ? column : `[${column}]`
  return {
    cells,
    after: {
      headings,
      formulas: [
        `SUM(Stock[${alone}])`,
        `SUM(Stock[[${column}]:[${third}]])+COUNTA(Stock[[#Headers],[${column}]])`,
      ],
    },
  }
}
export const HEADINGS: Record<string, Heading> = {
  'another text': heading({ B1: '수량' }, ['Item', '수량', 'Price'], '수량'),
  'a text with signs': heading(
    { B1: "A [b] & #1's" },
    ['Item', "A [b] & #1's", 'Price'],
    "A '[b'] & '#1''s",
  ),
  'a number': heading({ B1: 2026 }, ['Item', '2026', 'Price'], '2026'),
  'the text of another heading': heading({ B1: 'price' }, ['Item', 'price2', 'Price'], 'price2'),
  'all headings changed their places': heading(
    { A1: 'Price', B1: 'Item', C1: 'Count' },
    ['Price', 'Item', 'Count'],
    'Item',
  ),
  'an empty cell': heading({ B1: null }, ['Item', 'Column1', 'Price'], 'Column1'),
}

type Stored = readonly [count: number, values: Record<number, string>]
const LABELS: Stored = [4, { 0: 'Jan', 1: 'Feb', 2: 'Mar', 3: 'Apr' }]
const NUMBERS: Stored = [4, { 0: '100', 1: '200', 2: '300', 3: '400' }]
type Change = {
  ops: readonly { op: string; sheet: string; [field: string]: unknown }[]
  after: { name?: string; labels?: Stored; numbers?: Stored }
}
const change = (address: string, value: string | number | null) => ({
  op: 'set_cell',
  sheet: 'Sales',
  address,
  value,
})
const HIDE_MARCH = { op: 'set_rows_hidden', sheet: 'Sales', row: 4, count: 1, hidden: true }
const WITHOUT_MARCH: Stored = [3, { 0: 'Jan', 1: 'Feb', 2: 'Apr' }]
export const STORED: Record<string, Change> = {
  'another number': {
    ops: [change('B3', 250)],
    after: { numbers: [4, { ...NUMBERS[1], 1: '250' }] },
  },
  'another label': {
    ops: [change('A3', 'Two & <3>')],
    after: { labels: [4, { ...LABELS[1], 1: 'Two & <3>' }] },
  },
  'another name of the series': { ops: [change('B1', 'Revenue')], after: { name: 'Revenue' } },
  'a text among the numbers': {
    ops: [change('B3', 'none')],
    after: { numbers: [4, { ...NUMBERS[1], 1: '0' }] },
  },
  'a number deleted': {
    ops: [change('B3', null)],
    after: { numbers: [4, { 0: '100', 2: '300', 3: '400' }] },
  },
  'a row inserted': {
    ops: [{ op: 'insert_rows', sheet: 'Sales', row: 3, count: 1 }],
    after: {
      labels: [5, { 0: 'Jan', 2: 'Feb', 3: 'Mar', 4: 'Apr' }],
      numbers: [5, { 0: '100', 2: '200', 3: '300', 4: '400' }],
    },
  },
  'a row deleted': {
    ops: [{ op: 'delete_rows', sheet: 'Sales', row: 3, count: 1 }],
    after: {
      labels: [3, { 0: 'Jan', 1: 'Mar', 2: 'Apr' }],
      numbers: [3, { 0: '100', 1: '300', 2: '400' }],
    },
  },
  'a row hidden': {
    ops: [HIDE_MARCH],
    after: { labels: WITHOUT_MARCH, numbers: [3, { 0: '100', 1: '200', 2: '400' }] },
  },
  'the row with the name of the series hidden': {
    ops: [{ op: 'set_rows_hidden', sheet: 'Sales', row: 1, count: 1, hidden: true }],
    after: {},
  },
  'a row hidden and a number changed': {
    ops: [HIDE_MARCH, change('B3', 250)],
    after: { labels: WITHOUT_MARCH, numbers: [3, { 0: '100', 1: '250', 2: '400' }] },
  },
}
export const withStored = ({ name = 'Sales', labels = LABELS, numbers = NUMBERS }) => [
  [1, { 0: name }],
  labels,
  numbers,
]

const texts = (xml: string, pattern: RegExp) => [...xml.matchAll(pattern)].map(([, text]) => text!)
const plain = (xml: string) =>
  xml
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')

export function headingsAndStoredValues(workbook: Uint8Array) {
  const parts = unzipSync(workbook)
  const part = (name: string) => strFromU8(parts[name] ?? new Uint8Array())
  const strings = [...part('xl/sharedStrings.xml').matchAll(/<si>(.*?)<\/si>/gs)].map(([, one]) =>
    texts(one!, /<t\b[^>]*>([^<]*)</g).join(''),
  )
  const headingRow = /<row r="1".*?<\/row>/s.exec(part('xl/worksheets/sheet2.xml'))![0]
  const storedIn = (chart: string) =>
    [...part(chart).matchAll(/<c:(?:num|str)Cache>.*?<\/c:(?:num|str)Cache>/gs)].map(([cache]) => [
      Number(/ptCount val="(\d+)"/.exec(cache)![1]),
      Object.fromEntries(
        [...cache.matchAll(/<c:pt idx="(\d+)"[^>]*><c:v>([^<]*)</g)].map(([, at, text]) => [
          at,
          plain(text!),
        ]),
      ),
    ])
  return {
    headings: [...headingRow.matchAll(/<c r="[ABCD]1"([^>]*)>(.*?)<\/c>/gs)].map(
      ([, look, cell]) => {
        const text = texts(cell!, /<(?:t|v)\b[^>]*>([^<]*)</g).join('')
        return plain(/ t="s"/.test(look!) ? strings[Number(text)]! : text)
      },
    ),
    columns: texts(part('xl/tables/table1.xml'), /<tableColumn\b[^>]*?\sname="([^"]*)"/g).map(
      plain,
    ),
    formulas: texts(part('xl/worksheets/sheet3.xml'), /<f>([^<]*Stock\[[^<]*)<\/f>/g).map(plain),
    values: texts(part('xl/worksheets/sheet3.xml'), /Stock\[[^<]*<\/f><v>([^<]*)</g).map(Number),
    stored: storedIn('xl/charts/chart1.xml'),
    chartPaths: Object.keys(parts).filter((name) => /^xl\/charts\/chart[^/]*\.xml$/.test(name)),
    storedIn,
  }
}
