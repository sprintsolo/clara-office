import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { placesOf, putPackage } from './cli-package'
import {
  changeParts,
  CHANGES,
  movingWorkbook,
  contentsInEnglish,
  withOtherPrefixes,
  words,
  type Language,
  type Letters,
} from './moving-cells'

const dir = mkdtempSync(join(tmpdir(), 'clara-office-moving-'))
const bundle = join(dir, 'package')
beforeAll(() => putPackage(bundle))
afterAll(() => rmSync(dir, { recursive: true }))

let files = 0
type Answer = { status: string; message?: string; warnings?: { message: string }[] }

async function apply(workbook: Uint8Array, ops: object[]) {
  const [source, list, target] = [`${++files}.xlsx`, `${files}.json`, `${files}-out.xlsx`]
  writeFileSync(join(dir, source), workbook)
  writeFileSync(join(dir, list), JSON.stringify(ops))
  const command = ['sheet', 'apply', source, '--ops', list, '--out', target, '--json']
  const answer = await new Promise<Answer>((resolve) =>
    execFile(
      process.execPath,
      [join(bundle, 'clara-office.cjs'), ...command],
      { cwd: dir, env: { PATH: process.env.PATH, ...placesOf(dir, tmpdir()) } },
      (_, stdout) => resolve(JSON.parse(stdout)),
    ),
  )
  return { answer, saved: () => readFileSync(join(dir, target)) }
}
async function applied(workbook: Uint8Array, ops: object[]) {
  const { answer, saved } = await apply(workbook, ops)
  expect(answer).toMatchObject({ status: 'ok' })
  return saved()
}
const move = (kind: string, sheet: string, index: number, count = 1) =>
  kind.endsWith('rows')
    ? { op: kind, sheet, row: index + 1, count }
    : { op: kind, sheet, column: String.fromCharCode(65 + index), count }

const workbooks: [Language, Letters][] = [
  ['en', 'as they are'],
  ['ko', 'as they are'],
  ['ko', 'decimal'],
  ['ko', 'hexadecimal'],
  ['ja', 'as they are'],
  ['ja', 'decimal'],
  ['ja', 'hexadecimal'],
]
describe.each(workbooks)('a workbook in %s with its letters %s', (language, letters) => {
  test.concurrent.each(Object.entries(CHANGES))(
    'keeps its formulas, names, chart and notes right after %s',
    async (_, { kind, index, after }) => {
      const workbook = movingWorkbook(language, letters)
      const saved = await applied(workbook, [move(kind, words(language).data, index)])
      expect(contentsInEnglish(saved, language)).toEqual(after)
    },
  )

  test('calculates the formulas with a name again', async () => {
    const { data } = words(language)
    const set = { op: 'set_cell', sheet: data, address: 'A2', value: 110 }
    const found = contentsInEnglish(
      await applied(movingWorkbook(language, letters), [set]),
      language,
    )
    expect(found.sales).toEqual({ D2: 'SUM(Total)+A5 = 290' })
    expect(found.sum).toMatchObject({ A1: 'SUM(Sales!A2:A6) = 250', C1: 'SUM(Total) = 250' })
  })
})

describe('a workbook with other prefixes in its chart and its notes', () => {
  const workbook = withOtherPrefixes(movingWorkbook('ko', 'decimal'))
  const { data } = words('ko')

  test.concurrent.each(Object.entries(CHANGES))(
    'keeps them right after %s',
    async (_, { kind, index, after }) => {
      const saved = await applied(workbook, [move(kind, data, index)])
      expect(contentsInEnglish(saved, 'ko')).toEqual(after)
    },
  )

  test('takes a new note', async () => {
    const note = { op: 'set_note', sheet: data, address: 'C3', text: '새 메모' }
    const saved = await applied(workbook, [note])
    expect(contentsInEnglish(saved, 'ko').shapes).toHaveLength(5)
    expect(strFromU8(unzipSync(saved)['xl/drawings/vmlDrawing1.vml']!)).toMatch(
      /^<xml(?=[^>]* xmlns:v=)(?=[^>]* xmlns:x=)/,
    )
  })
})

test('a row inserted leaves the other parts of the workbook as they were', async () => {
  const workbook = movingWorkbook('ko', 'decimal')
  const before = unzipSync(workbook)
  const after = unzipSync(await applied(workbook, [move('insert_rows', words('ko').data, 2)]))
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (name) => !before[name] || !after[name] || !Buffer.from(before[name]).equals(after[name]),
  )
  expect(changed.sort()).toEqual([
    'xl/charts/chart1.xml',
    'xl/comments1.xml',
    'xl/drawings/drawing1.xml',
    'xl/drawings/vmlDrawing1.vml',
    'xl/workbook.xml',
    'xl/worksheets/sheet1.xml',
    'xl/worksheets/sheet2.xml',
  ])
})

test('a new name leaves the others whole', async () => {
  const add = { op: 'add_defined_name', name: '첫째', ref: `${words('ko').data}!$A$2` }
  const { names } = contentsInEnglish(await applied(movingWorkbook('ko', 'decimal'), [add]), 'ko')
  expect(names).toEqual({ Total: 'Sales!$A$2:$A$6', 첫째: 'Sales!$A$2' })
})

test('new formulas with a Korean name have their results', async () => {
  const { name, sum } = words('ko')
  const formulas = {
    D1: `=MAX(${name})*2`,
    E1: '=FORMULATEXT(C1)',
    F1: `=LEN(E1)+IF(FORMULATEXT(C1)="=SUM(${name})",100,0)`,
  }
  const ops = Object.entries(formulas).map(([address, formula]) => ({
    op: 'set_formula',
    sheet: sum,
    address,
    formula,
  }))
  const found = contentsInEnglish(await applied(movingWorkbook('ko'), ops), 'ko')
  expect(found.sum).toMatchObject({
    D1: 'MAX(Total)*2 = 100',
    E1: '_xlfn.FORMULATEXT(C1) = =SUM(Total)',
    F1: expect.stringMatching(/ = 108$/),
  })
})

test.each(['売上・合計', 'बिक्री', 'ที่', 'İndirim', 'Größe', 'Total?'])(
  'a formula with the name %s is calculated again',
  async (name) => {
    const workbook = changeParts(movingWorkbook('en'), (xml) => xml.replaceAll('Total', name))
    const set = { op: 'set_cell', sheet: 'Sales', address: 'A2', value: 110 }
    const { sum } = contentsInEnglish(await applied(workbook, [set]), 'en')
    expect(sum.C1).toBe(`SUM(${name}) = 250`)
  },
)

test('a new name is taken beside names with combining marks', async () => {
  const workbook = changeParts(movingWorkbook('en'), (xml) => xml.replaceAll('Total', 'बिक्री'))
  const ops = [
    { op: 'add_defined_name', name: '売上・合計', ref: 'Sales!$A$2' },
    { op: 'add_defined_name', name: 'First', ref: 'Sales!$A$3' },
  ]
  expect(contentsInEnglish(await applied(workbook, ops), 'en').names).toEqual({
    बिक्री: 'Sales!$A$2:$A$6',
    '売上・合計': 'Sales!$A$2',
    First: 'Sales!$A$3',
  })
})

describe('references of every kind', () => {
  const EXTENSIONS =
    '<extLst><ext xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" uri="{CCE6A557-97BC-4b89-ADB6-D9C93CAAB3DF}">' +
    '<x14:dataValidations xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" count="1">' +
    '<x14:dataValidation type="list" allowBlank="1"><x14:formula1><xm:f>Sales!$A$4:$A$6</xm:f></x14:formula1>' +
    '<xm:sqref>E5</xm:sqref></x14:dataValidation></x14:dataValidations></ext></extLst></worksheet>'
  const workbook = changeParts(movingWorkbook('en'), (xml, name) =>
    name === 'xl/worksheets/sheet2.xml'
      ? xml
          .replace(
            '</row>',
            '<c r="D1"><f>SUM(Sales!A5:Sales!A6)</f><v>90</v></c>' +
              '<c r="E1"><f>SUM(Sales:Sum!H1)</f><v>0</v></c></row>',
          )
          .replace('</worksheet>', EXTENSIONS)
      : name === 'xl/worksheets/sheet1.xml'
        ? xml.replace('</worksheet>', EXTENSIONS)
        : xml,
  )
  const validations = (saved: Uint8Array, part: string) =>
    [...strFromU8(unzipSync(saved)[part]!).matchAll(/<xm:f>([^<]*)<.*?<xm:sqref>([^<]*)</g)].map(
      ([, formula, cells]) => `${formula} for ${cells}`,
    )

  test('follow a new row', async () => {
    const saved = await applied(workbook, [move('insert_rows', 'Sales', 2)])
    expect(contentsInEnglish(saved, 'en').sum.D1).toBe('SUM(Sales!A6:Sales!A7) = 90')
    expect(validations(saved, 'xl/worksheets/sheet1.xml')).toEqual(['Sales!$A$5:$A$7 for E6'])
    expect(validations(saved, 'xl/worksheets/sheet2.xml')).toEqual(['Sales!$A$5:$A$7 for E5'])
  })

  test('follow a new name of their sheet', async () => {
    const saved = await applied(workbook, [{ op: 'rename_sheet', sheet: 'Sales', name: 'Q1' }])
    const formulas = strFromU8(unzipSync(saved)['xl/worksheets/sheet2.xml']!)
    expect([...formulas.matchAll(/<f>([^<]*)</g)].map((found) => found[1])).toEqual([
      "SUM('Q1'!A2:A6)",
      "'Q1'!A5",
      'SUM(Total)',
      "SUM('Q1'!A5:'Q1'!A6)",
      "SUM('Q1:Sum'!H1)",
    ])
    expect(validations(saved, 'xl/worksheets/sheet2.xml')).toEqual(["'Q1'!$A$4:$A$6 for E5"])
  })
})

test('a chart keeps what only looks like a reference', async () => {
  const others =
    '<c:f dir="col"/><m:f xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:num/></m:f>'
  const workbook = changeParts(movingWorkbook('ko'), (xml, name) =>
    name.startsWith('xl/charts/') ? xml.replace('<c:chart>', `<c:chart>${others}`) : xml,
  )
  const saved = await applied(workbook, [move('insert_rows', words('ko').data, 2)])
  expect(strFromU8(unzipSync(saved)['xl/charts/chart1.xml']!)).toContain(others)
  expect(contentsInEnglish(saved, 'ko').chart).toEqual(CHANGES['a row inserted'].after.chart)
})

describe('notes', () => {
  const workbook = () => movingWorkbook('ko')
  const { data } = words('ko')

  test('go with the deleted cells, and nothing of the last one stays', async () => {
    const rows = [1, 2, 4, 5].map((row, gone) => move('delete_rows', data, row - gone))
    const withoutUses = changeParts(workbook(), (xml, name) =>
      name.includes('worksheets/sheet')
        ? xml.replace(/<f>.*?<\/f>/g, '')
        : name.includes('charts/')
          ? xml.replace(/<c:f>.*?<\/c:f>/g, '<c:f>$H$1</c:f>')
          : xml.replace(/<definedNames>.*?<\/definedNames>/, ''),
    )
    const saved = unzipSync(await applied(withoutUses, rows))
    expect(Object.keys(saved).filter((name) => /comments|vml/i.test(name))).toEqual([])
    const left = Object.entries(saved).filter(([name]) => /\.(xml|rels)$/.test(name))
    for (const [, bytes] of left)
      expect(strFromU8(bytes)).not.toMatch(/legacyDrawing|vmlDrawing1|comments1/)
  })

  test('keep their formatting, their size and their place beside the cell', async () => {
    const formatted = changeParts(workbook(), (xml, name) =>
      name === 'xl/comments1.xml'
        ? xml.replace(
            /(<comment ref="A5"[^>]*>).*?<\/comment>/s,
            '$1<text><r><rPr><b/></rPr><t>굵게</t></r><r><t> 보통</t></r></text></comment>',
          )
        : xml.replace('1,15,4,2,4,15,8,2', '3, 7, 2, 4, 9, 6, 12, 5'),
    )
    const saved = await applied(formatted, [move('insert_rows', data, 3, 2)])
    const comments = strFromU8(unzipSync(saved)['xl/comments1.xml']!)
    expect(comments).toMatch(
      /<comment ref="A7"[^>]*><text><r><rPr><b\/><\/rPr><t>굵게<\/t><\/r><r><t> 보통</,
    )
    expect(contentsInEnglish(saved, 'ko').shapes[2]).toBe('6,0 at 3, 7, 4, 4, 9, 6, 14, 5')
  })

  test.each<Letters>(['as they are', 'decimal'])('%s move with a new note', async (letters) => {
    const onLines = changeParts(movingWorkbook('ko', letters), (xml) =>
      xml.replaceAll(' xmlns:', '\n\txmlns:'),
    )
    const saved = await applied(onLines, [
      move('insert_rows', data, 2),
      { op: 'set_note', sheet: data, address: 'C3', text: '새 메모' },
    ])
    const { notes, shapes } = contentsInEnglish(saved, 'ko')
    expect(notes.sort()).toEqual([
      'A2 clara-office: Total A2',
      'A4 clara-office: Total A3',
      'A6 clara-office: Total A5',
      'B7 clara-office: Total B6',
      'C3 clara-office: 새 메모',
    ])
    expect(shapes).toContain('5,0 at 1,15,5,2,4,15,9,2')
    const vml = strFromU8(unzipSync(saved)['xl/drawings/vmlDrawing1.vml']!)
    expect(vml.match(/xmlns:v=/g)).toHaveLength(1)
  })

  test('take their conversation along', async () => {
    const thread = (cell: string, id: number, parent = '') =>
      `<threadedComment ref="${cell}" dT="2024-01-01T00:00:00.00" personId="{P}" id="{${id}}"${parent}><text>${cell} ref="A9"</text></threadedComment>`
    const threads = [thread('A3', 1), thread('A5', 2), thread('A5', 3, ' parentId="{2}"')].join('')
    const parts = changeParts(workbook(), (xml, name) =>
      name === 'xl/worksheets/_rels/sheet1.xml.rels'
        ? xml.replace(
            '</Relationships>',
            '<Relationship Id="rId90" Type="http://schemas.microsoft.com/office/2017/10/relationships/threadedComment" Target="../media/thread.xml"/></Relationships>',
          )
        : name === '[Content_Types].xml'
          ? xml.replace(
              '</Types>',
              '<Override PartName="/xl/media/thread.xml" ContentType="application/vnd.ms-excel.threadedcomments+xml"/></Types>',
            )
          : xml,
    )
    const withThreads = zipSync({
      ...unzipSync(parts),
      'xl/media/thread.xml': strToU8(
        `<ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments">${threads}</ThreadedComments>`,
      ),
    })
    const saved = await applied(withThreads, [move('delete_rows', data, 2)])
    const xml = strFromU8(unzipSync(saved)['xl/media/thread.xml']!)
    expect([...xml.matchAll(/ ref="(\w+)" .*?id="(\{\d\})"/g)].map((one) => one.slice(1))).toEqual([
      ['A4', '{2}'],
      ['A4', '{3}'],
    ])
    expect(xml).toContain('<text>A5 ref="A9"</text>')
  })

  test('are not pushed off the end of the sheet', async () => {
    const atTheEnd = changeParts(workbook(), (xml, name) =>
      name === 'xl/comments1.xml' ? xml.replace('ref="B6"', 'ref="B1048576"') : xml,
    )
    const { answer } = await apply(atTheEnd, [move('insert_rows', data, 2)])
    expect(answer).toMatchObject({ status: 'error' })
    expect(answer.message).toContain('B1048576')
  })
})
