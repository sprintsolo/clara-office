import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

const WORDS = {
  en: { data: 'Sales', name: 'Total', sum: 'Sum' },
  ko: { data: '매출', name: '합계', sum: '요약' },
  ja: { data: '売上', name: '合計', sum: '集計' },
}
export type Language = keyof typeof WORDS
export type Letters = 'as they are' | 'decimal' | 'hexadecimal'
export const words = (language: Language) => WORDS[language]

const inReferences = (text: string, letters: Letters) =>
  letters === 'as they are'
    ? text
    : text.replace(/[^\p{ASCII}]/gu, (letter) => {
        const code = letter.codePointAt(0)!
        return letters === 'decimal' ? `&#${code};` : `&#x${code.toString(16)};`
      })

export function changeParts(workbook: Uint8Array, change: (xml: string, name: string) => string) {
  const parts = Object.entries(unzipSync(workbook)).map(([name, bytes]) => [
    name,
    /\.(xml|rels|vml)$/.test(name) ? strToU8(change(strFromU8(bytes), name)) : bytes,
  ])
  return Buffer.from(zipSync(Object.fromEntries(parts)))
}

export function movingWorkbook(language: Language, letters: Letters = 'as they are') {
  const { data, name, sum } = WORDS[language]
  return changeParts(readFileSync(new URL('samples/moves.xlsx', import.meta.url)), (xml) =>
    inReferences(
      xml.replaceAll('Sales', data).replaceAll('Total', name).replaceAll('"Sum"', `"${sum}"`),
      letters,
    ),
  )
}

export const withOtherPrefixes = (workbook: Uint8Array) =>
  changeParts(workbook, (xml, name) =>
    name.startsWith('xl/charts/')
      ? xml.replace(/(<\/?)c:/g, '$1').replace('xmlns:c=', 'xmlns=')
      : name.endsWith('.vml')
        ? xml
            .replace(/(<\/?)v:/g, '$1ns0:')
            .replace(/(<\/?)x:/g, '$1ns2:')
            .replace(/ v:/g, ' ns0:')
            .replace('xmlns:v=', 'xmlns:ns0=')
            .replace('xmlns:x=', 'xmlns:ns2=')
        : xml,
  )

const plain = (xml: string) =>
  xml
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (_, hex?: string, decimal?: string) =>
      String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal)),
    )
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&')

export function contentsInEnglish(workbook: Uint8Array, language: Language) {
  const parts = unzipSync(workbook)
  const { data, name, sum } = WORDS[language]
  const english = (text: string) =>
    plain(text)
      .replaceAll(data, 'Sales')
      .replaceAll(name, 'Total')
      .replaceAll(sum, 'Sum')
      .replaceAll("'Sales'!", 'Sales!')
  const all = (part: string, pattern: RegExp) =>
    [...(parts[part] ? strFromU8(parts[part]) : '').matchAll(pattern)].map((found) =>
      found.slice(1).map((text) => english(text ?? '')),
    )
  const formulas = (part: string) =>
    Object.fromEntries(
      all(part, /<c r="(\w+)"[^>]*><f[^>]*>([^<]*)<\/f>(?:<v>([^<]*)<\/v>)?/g).map(
        ([cell, formula, value]) => [cell, `${formula} = ${value}`],
      ),
    ) as Record<string, string>
  const authors = all('xl/comments1.xml', /<author>([^<]*)</g).flat()
  return {
    sales: formulas('xl/worksheets/sheet1.xml'),
    sum: formulas('xl/worksheets/sheet2.xml'),
    names: Object.fromEntries(
      all('xl/workbook.xml', /<definedName name="([^"]*)"[^>]*>([^<]*)</g),
    ) as Record<string, string>,
    chart: all('xl/charts/chart1.xml', /<(?:c:)?f>([^<]*)</g).flat(),
    notes: all(
      'xl/comments1.xml',
      /<comment ref="(\w+)" authorId="(\d+)"[^>]*>.*?<t\b[^>]*>([^<]*)</gs,
    ).map(([cell, author, text]) => `${cell} ${authors[Number(author)]}: ${text}`),
    shapes: all(
      'xl/drawings/vmlDrawing1.vml',
      /<\w+:Anchor>([^<]*)<.*?<\w+:Row>(\d+)<\/\w+:Row>\s*<\w+:Column>(\d+)</gs,
    ).map(([anchor, row, column]) => `${row},${column} at ${anchor}`),
  }
}

const note = (cell: string, text = cell) => `${cell} clara-office: Total ${text}`

export const CHANGES = {
  'a row inserted': {
    kind: 'insert_rows',
    index: 2,
    after: {
      sales: { D2: 'SUM(Total)+A6 = 190' },
      sum: { A1: 'SUM(Sales!A2:A7) = 150', B1: 'Sales!A6 = 40', C1: 'SUM(Total) = 150' },
      names: { Total: 'Sales!$A$2:$A$7' },
      chart: ['Sales!$A$2:$A$7', 'Sales!$B$2:$B$7'],
      notes: [note('A2'), note('A4', 'A3'), note('A6', 'A5'), note('B7', 'B6')],
      shapes: [
        '1,0 at 1,15,1,2,4,15,5,2',
        '3,0 at 1,15,3,2,4,15,7,2',
        '5,0 at 1,15,5,2,4,15,9,2',
        '6,1 at 2,15,6,2,5,15,10,2',
      ],
    },
  },
  'a row deleted': {
    kind: 'delete_rows',
    index: 2,
    after: {
      sales: { D2: 'SUM(Total)+A4 = 170' },
      sum: { A1: 'SUM(Sales!A2:A5) = 130', B1: 'Sales!A4 = 40', C1: 'SUM(Total) = 130' },
      names: { Total: 'Sales!$A$2:$A$5' },
      chart: ['Sales!$A$2:$A$5', 'Sales!$B$2:$B$5'],
      notes: [note('A2'), note('A4', 'A5'), note('B5', 'B6')],
      shapes: ['1,0 at 1,15,1,2,4,15,5,2', '3,0 at 1,15,3,2,4,15,7,2', '4,1 at 2,15,4,2,5,15,8,2'],
    },
  },
  'a column inserted': {
    kind: 'insert_cols',
    index: 0,
    after: {
      sales: { E2: 'SUM(Total)+B5 = 190' },
      sum: { A1: 'SUM(Sales!B2:B6) = 150', B1: 'Sales!B5 = 40', C1: 'SUM(Total) = 150' },
      names: { Total: 'Sales!$B$2:$B$6' },
      chart: ['Sales!$B$2:$B$6', 'Sales!$C$2:$C$6'],
      notes: [note('B2', 'A2'), note('B3', 'A3'), note('B5', 'A5'), note('C6', 'B6')],
      shapes: [
        '1,1 at 2,15,1,2,5,15,5,2',
        '2,1 at 2,15,2,2,5,15,6,2',
        '4,1 at 2,15,4,2,5,15,8,2',
        '5,2 at 3,15,5,2,6,15,9,2',
      ],
    },
  },
  'a column deleted': {
    kind: 'delete_cols',
    index: 2,
    after: {
      sales: { C2: 'SUM(Total)+A5 = 190' },
      sum: { A1: 'SUM(Sales!A2:A6) = 150', B1: 'Sales!A5 = 40', C1: 'SUM(Total) = 150' },
      names: { Total: 'Sales!$A$2:$A$6' },
      chart: ['Sales!$A$2:$A$6', 'Sales!$B$2:$B$6'],
      notes: ['A2', 'A3', 'A5', 'B6'].map((cell) => note(cell)),
      shapes: [
        '1,0 at 1,15,1,2,4,15,5,2',
        '2,0 at 1,15,2,2,4,15,6,2',
        '4,0 at 1,15,4,2,4,15,8,2',
        '5,1 at 2,15,5,2,5,15,9,2',
      ],
    },
  },
} as const
