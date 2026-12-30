import { countIn } from '../holdings'
import { COMMENTS_PART, NOTE_PARTS } from './parts'

const HOLDS = {
  picture: /<a:blip\b[^>]*\br:(?:embed|link)="[^"]+"|<v:imagedata\b[^>]*\br:(?:id|pict)="[^"]+"/g,
  chart: /<(?:c|cx):chart\b[^>]*\br:id="[^"]+"/g,
  diagram: /<dgm:relIds\b/g,
  drawing: /<w:(?:drawing|pict|object)\b/g,
  'embedded file': /<o:OLEObject\b/g,
  footnote: /<w:footnoteReference\b/g,
  endnote: /<w:endnoteReference\b/g,
  comment: /<w:commentReference\b/g,
  'end of a section': /<w:sectPr\b/g,
} as const

const HOLDS_IN_WORDS = {
  ...HOLDS,
  field: /<w:fldSimple\b|<w:fldChar\b[^>]*"begin"/g,
  'form field': /<w:ffData\b/g,
  'content control': /<w:sdt>/g,
  'word with a reading': /<w:ruby\b/g,
  equation: /<m:oMath\b/g,
  bookmark: /<w:bookmarkStart\b(?![^>]*"_GoBack")/g,
} as const

const NOT_COUNTED =
  /<mc:Fallback\b[\s\S]*?<\/mc:Fallback>|<w:sectPrChange\b[\s\S]*?<\/w:sectPrChange>|<w:pict\b(?:(?!<\/w:pict>)[\s\S])*?Water[Mm]ark[\s\S]*?<\/w:pict>/g
type Holds = Readonly<Record<string, RegExp>>
const PART_OF: Readonly<Record<string, string>> = { ...NOTE_PARTS, comment: COMMENTS_PART }
const REFERENCE = /<w:(footnote|endnote|comment)Reference\b[^>]*\bw:id="([^"]*)"[^>]*>/g

export const holdingsOf = (xml: string, gone?: ReadonlySet<string>, holds: Holds = HOLDS) =>
  countIn(
    xml
      .replace(NOT_COUNTED, '')
      .replace(REFERENCE, (found, kind, id) =>
        gone?.has(`${PART_OF[kind as string]} ${id}`) ? '' : found,
      ),
    holds,
  )

export const holdingsInWords = (xml: string, gone?: ReadonlySet<string>) =>
  holdingsOf(xml, gone, HOLDS_IN_WORDS)

export type Cell = {
  row: number
  height: number
  gridCol: number
  span: number
  line: string
  xml: string
}
const GOES_ON_FROM_ABOVE = /^(?:(?!<\/w:tcPr>)[\s\S])*?<w:vMerge\b(?![^>]*"restart")/
const TABLE_TAG = /<(\/?)w:(tbl|tr|tc)(?=[\s>])[^>]*>|<w:grid(Before|Span)\b[^>]*\bw:val="(\d+)"/g

export function cellsIn(table: string): Cell[] {
  const cells: Cell[] = []
  let [depth, row, gridCol, span, from] = [0, -1, 0, 1, 0]
  let [line, lineFrom] = ['', 0]
  for (const { 0: tag, 1: isEnd, 2: name, 3: grid, 4: amount, index } of table.matchAll(
    TABLE_TAG,
  )) {
    if (name === 'tbl') depth += isEnd ? -1 : 1
    if (depth !== 1) continue
    if (grid === 'Before') gridCol = Number(amount)
    if (grid === 'Span') span = Number(amount)
    if (name === 'tr' && !isEnd) [row, gridCol, lineFrom] = [row + 1, 0, index]
    if (name === 'tc' && !isEnd) {
      if (lineFrom) line = table.slice(lineFrom, index)
      ;[from, span, lineFrom] = [index + tag.length, 1, 0]
    }
    if (name === 'tc' && isEnd) {
      const xml = table.slice(from, index)
      const above =
        GOES_ON_FROM_ABOVE.test(xml) &&
        cells.findLast((cell) => cell.gridCol === gridCol && cell.row + cell.height === row)
      if (above) above.height++
      else cells.push({ row, height: 1, gridCol, span, line, xml })
      gridCol += span
    }
  }
  return cells
}
