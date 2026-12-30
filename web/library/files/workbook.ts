import { strFromU8, unzipSync } from 'fflate'
import { decodeXmlText } from '../../../packages/docx-engine/src/zotero-doc-props'

type Cell = { sheet: string; cell: string; text: string }
export type Book = { sheets: number; formulas: number; cells: readonly Cell[] }

const SHEET = /^xl\/(?:work|chart|dialog)sheets\/[^/]+\.xml$/
const [BOOK, LINKS, STRINGS] = [
  'xl/workbook.xml',
  'xl/_rels/workbook.xml.rels',
  'xl/sharedStrings.xml',
]
const RANGE = /^(?:([^<]*)!)?\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/

const attributesOf = (tag: string) =>
  Object.fromEntries(
    [...tag.matchAll(/([\w:]+)="([^"]*)"/g)].map(([, name, value]) => [
      name!,
      decodeXmlText(value!),
    ]),
  )
const wordsIn = (xml: string) =>
  [...xml.matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map(([, text]) => decodeXmlText(text!)).join('')

function namesOfSheets(book: string, links: string): Map<string, string> {
  const targets = new Map(
    [...links.matchAll(/<Relationship\b[^>]*>/g)].map(([tag]) => {
      const { Id, Target = '' } = attributesOf(tag)
      return [Id, Target.replace(/^(?:\/xl\/)?/, 'xl/')]
    }),
  )
  return new Map(
    [...book.matchAll(/<sheet\b[^>]*>/g)].map(([tag]) => {
      const { name, 'r:id': id } = attributesOf(tag)
      return [targets.get(id) ?? '', name ?? '']
    }),
  )
}

/** The name of the sheet stays empty in a workbook with one: GenOffice can write that one under another name. */
export function bookOf(bytes: Uint8Array): Book {
  const parts = unzipSync(bytes, {
    filter: ({ name }) => SHEET.test(name) || [BOOK, LINKS, STRINGS].includes(name),
  })
  const textOf = (name: string) => (parts[name] ? strFromU8(parts[name]) : '')
  const sheets = Object.keys(parts).filter((name) => SHEET.test(name))
  const names = sheets.length > 1 ? namesOfSheets(textOf(BOOK), textOf(LINKS)) : undefined
  const strings = [...textOf(STRINGS).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(([, xml]) =>
    wordsIn(xml!),
  )
  const cellsOf = (part: string) =>
    [...textOf(part).matchAll(/<c\b([^>]*[^/])>([\s\S]*?)<\/c>/g)].flatMap(([, tag, xml]) => {
      const { r: cell, t: type } = attributesOf(tag!)
      const [, value] = /<v>([^<]*)<\/v>/.exec(xml!) ?? []
      if (!cell || (value === undefined && !xml!.includes('<is>'))) return []
      const text = value === undefined ? wordsIn(xml!) : decodeXmlText(value)
      return { sheet: names?.get(part) ?? '', cell, text: type === 's' ? strings[+text]! : text }
    })
  return {
    sheets: sheets.length,
    formulas: sheets.map(textOf).join('').match(/<f\b/g)?.length ?? 0,
    cells: sheets.flatMap(cellsOf),
  }
}

const columnNumber = (letters: string) =>
  [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0)

type Box = Record<'left' | 'right' | 'top' | 'bottom', number> & { sheet: string }
function boxOf(range: string, { sheets }: Book): Box | undefined {
  const [, sheet = '', left, top, right = left, bottom = top] =
    RANGE.exec(decodeXmlText(range)) ?? []
  return left === undefined
    ? undefined
    : {
        sheet: sheets > 1 ? sheet.replace(/^'(.*)'$/, '$1').replaceAll("''", "'") : '',
        left: columnNumber(left),
        right: columnNumber(right!),
        top: Number(top),
        bottom: Number(bottom),
      }
}

function whereIs(cell: string): { col: number; row: number } {
  const [, letters, digits] = /^([A-Z]+)(\d+)$/.exec(cell)!
  return { col: columnNumber(letters!), row: Number(digits) }
}

export function lostFromBook(chartXml: string, had: Book, has: Book): string | undefined {
  if (has.sheets < had.sheets) return 'more than one sheet in its workbook'
  if (has.formulas < had.formulas) return 'formulas in its workbook'
  const boxes = [...chartXml.matchAll(/<c:f>([^<]*)<\/c:f>/g)].flatMap(
    ([, range]) => boxOf(range!, had) ?? [],
  )
  const names = [...chartXml.matchAll(/<c:tx>(?:(?!<\/c:tx>)[\s\S])*?<c:v>([^<]*)/g)].map(
    ([, name]) => decodeXmlText(name!),
  )
  const isRead = ({ sheet, cell }: Cell) => {
    const { col, row } = whereIs(cell)
    return boxes.some(
      (box) =>
        box.sheet === sheet &&
        box.left <= col &&
        col <= box.right &&
        box.top <= row &&
        row <= box.bottom,
    )
  }
  const now = new Map(has.cells.map(({ sheet, cell, text }) => [`${sheet}!${cell}`, text]))
  const isKept = ({ sheet, cell, text }: Cell) => {
    const found = now.get(`${sheet}!${cell}`)
    return found === text || (!!found && !!text && Number(found) === Number(text))
  }
  const beside = had.cells.filter(
    (each) => each.cell !== 'A1' && !isRead(each) && !isKept(each) && !names.includes(each.text),
  )
  if (beside.length)
    return `data in its workbook that it does not show (${beside
      .slice(0, 5)
      .map(({ sheet, cell }) => (sheet ? `${sheet}!${cell}` : cell))
      .join(', ')})`
}

export function numberMissingFromBook(chartXml: string, book: Book): string | undefined {
  const known = new Set(
    book.cells.map(({ sheet, cell, text }) => {
      const { col, row } = whereIs(cell)
      return `${sheet}!${col},${row}=${Number(text)}`
    }),
  )
  for (const [, range, cache] of chartXml.matchAll(
    /<c:f>([^<]*)<\/c:f>\s*<c:numCache>([\s\S]*?)<\/c:numCache>/g,
  )) {
    const box = boxOf(range!, book)
    if (!box) continue
    const width = box.right - box.left + 1
    for (const [, index, value] of cache!.matchAll(
      /<c:pt\b[^>]*\bidx="(\d+)"[^>]*>\s*<c:v>([^<]*)<\/c:v>/g,
    )) {
      const at = [box.left + (Number(index) % width), box.top + Math.floor(Number(index) / width)]
      if (!known.has(`${box.sheet}!${at.join()}=${Number(value)}`)) return value
    }
  }
}
