/// Modified by clara-office: this file is not in GenOffice.
import { parseRange } from '../domain/cell-address'
import { formatCategoryLabel } from '../domain/chart-visual'
import { escapeXmlText } from './xlsx-defined-names'
import { decodeXlsxEscapes, decodeXmlText, encodeXlsxEscapes } from './xlsx-escapes'
import { SHEET_QUALIFIER, sheetNameFromQualifier } from './xlsx-structure'
import { resolvedStyleEntries } from './xlsx-style-entries'

type Area = ReturnType<typeof parseRange>
type StoredArea = { readonly sheet: string; readonly area: Area }
type Cell = {
  readonly text: string
  readonly type: string | undefined
  readonly style: number
  readonly isPending: boolean
}

/// What a save wrote on one worksheet.
export interface WrittenSheet {
  /// `reordered` when more than one block of rows or columns came, went or changed its place, and
  /// when some were hidden or shown.
  readonly moved: 'no' | 'once' | 'reordered'
  readonly isWritten: (row: number, column: number) => boolean
}
type ReadSheet = {
  readonly written: WrittenSheet
  readonly cells: ReadonlyMap<string, Cell>
  readonly hiddenRows: ReadonlySet<number>
  readonly hiddenColumns: ReadonlySet<number>
}
type CellText = (body: string, type: string | undefined) => string
export interface ChartCells {
  /// The content of a worksheet at the end of the save, or null when it can not be read.
  readonly read: (sheet: string) => Promise<string | null>
  readonly written: (sheet: string) => WrittenSheet | undefined
  readonly text: CellText
  /// A number of a cell as it looks, by the style of the cell.
  readonly look: (number: string, style: number) => string
}

/// A stored copy of cells: a cache behind its reference in a chart, or the
/// levels behind it in a chart of the newer kind (`cx:`). The reference of a
/// series that a filter of the chart hides is in an extension before the cache.
const STORED =
  /<((?:[\w.-]+:)?)(f|sqref)(?:\s[^>]*)?>([^<]+)<\/\1\2>((?:\s|<\/[^>]*>)*)(<((?:[\w.-]+:)?(?:(?:num|str|multiLvlStr)Cache|dlblRangeCache))\b(?:[^>]*[^>/])?>[\s\S]*?<\/\6>|(?:<(cx:lvl)\b[^>]*?(?:\/>|>[\s\S]*?<\/\7>)\s*)+)/g
const AREA = /^\$?[A-Z]{1,3}\$?[1-9]\d*(?::\$?[A-Z]{1,3}\$?[1-9]\d*)?$/
const QUALIFIED = new RegExp(`^${SHEET_QUALIFIER}(.+)$`, 'u')
const LIST = /'(?:[^']|'')*'|,/g
const LEVEL = /<((?:[\w.-]+:)?lvl)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g
const POINT = /<((?:[\w.-]+:)?)pt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1pt>)/g
const COUNT = /<((?:[\w.-]+:)?)ptCount\b[^>]*?(?:\/>|>\s*<\/\1ptCount>)/
const FORMAT = /^<[^>]*>\s*(?:<((?:[\w.-]+:)?)formatCode(?:\/>|>[^<]*<\/\1formatCode>))?/
const [LAST_ROW, LAST_COLUMN] = [1_048_575, 16_383]
const PREFIX = /<((?:[\w.-]+:)?)(?:ptCount|lvl)\b/

/// The areas of a reference that is a list of them, and of none that goes on to the end of the sheet.
function areasIn(reference: string): StoredArea[] | null {
  const list = reference.trim().replace(/^\((.*)\)$/s, '$1')
  const parts = list
    .replace(LIST, (found) => (found === ',' ? '\n' : found))
    .split('\n')
    .map((part) => QUALIFIED.exec(part.trim()))
  if (!parts.every((part) => part !== null && AREA.test(part[2]!))) return null
  const areas = parts.map((part) => ({
    sheet: sheetNameFromQualifier(part![1]!).toLowerCase(),
    area: parseRange(part![2]!.replaceAll('$', '')),
  }))
  const isOpen = ({ area }: StoredArea) => area.endRow >= LAST_ROW || area.endColumn >= LAST_COLUMN
  return areas.some(isOpen) ? null : areas
}

const attributeOf = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
const isOn = (value: string | undefined) => value === '1' || value === 'true'
const showsOnlyVisible = (chart: string) => {
  const [tag] = /<(?:[\w.-]+:)?plotVisOnly\b[^>]*>/.exec(chart) ?? []
  return tag !== undefined && isOn(attributeOf(tag, 'val') ?? '1')
}
/// The name of a series and a title show their cell also when it is hidden.
const isInText = (chart: string, at: number) => {
  const end = chart.lastIndexOf('tx>', at) + 3
  return /^<(?:[\w.-]+:)?tx>$/.test(chart.slice(chart.lastIndexOf('<', end - 1), end))
}
const keyOf = (row: number, column: number) => `${row}:${column}`

function readSheet(
  xml: string,
  written: WrittenSheet,
  areas: readonly Area[],
  cellText: CellText,
): ReadSheet {
  const cells = new Map<string, Cell>()
  const hiddenRows = new Set<number>()
  const hiddenColumns = new Set<number>()
  for (const [tag] of xml.slice(0, xml.indexOf('<sheetData')).matchAll(/<col\b[^>]*>/g)) {
    if (!isOn(attributeOf(tag, 'hidden'))) continue
    const last = Math.min(Number(attributeOf(tag, 'max')), 16_384)
    for (let column = Number(attributeOf(tag, 'min')); column <= last; column += 1)
      hiddenColumns.add(column - 1)
  }
  const rowTag = /<row\b[^>]*>/g
  for (let found = rowTag.exec(xml); found; found = rowTag.exec(xml)) {
    const row = Number(attributeOf(found[0], 'r')) - 1
    const wanted = areas.filter(({ startRow, endRow }) => row >= startRow && row <= endRow)
    if (!wanted.length) continue
    if (isOn(attributeOf(found[0], 'hidden'))) hiddenRows.add(row)
    if (found[0].endsWith('/>')) continue
    const end = xml.indexOf('</row>', rowTag.lastIndex)
    const body = xml.slice(rowTag.lastIndex, end)
    for (const [, tag = '', inside = ''] of body.matchAll(
      /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      const { startColumn: column } = parseRange(attributeOf(tag, 'r') ?? 'A1')
      if (!wanted.some((area) => column >= area.startColumn && column <= area.endColumn)) continue
      const type = attributeOf(tag, 't')
      const text = cellText(inside, type)
      const isPending = text === '' && /<f[\s/>]/.test(inside) && !/<v[\s/>]/.test(inside)
      const style = Number(attributeOf(tag, 's') ?? 0)
      cells.set(keyOf(row, column), { text, type, style, isPending })
    }
    rowTag.lastIndex = end
  }
  return { written, cells, hiddenRows, hiddenColumns }
}

type Slot = {
  readonly cell: Cell | undefined
  readonly isWritten: boolean
  /// A new chart comes with values, also of cells that something else fills, such as a pivot table.
  readonly isGiven: boolean
}
/// The cells of a reference, line by line: one line for each level of the labels,
/// and the level next to the axis first.
function linesOf(
  areas: readonly StoredArea[],
  sheets: ReadonlyMap<string, ReadSheet>,
  onlyVisible: boolean,
  levels: number,
  isNew: boolean,
): Slot[][] | null {
  const lines: Slot[][] = Array.from({ length: levels }, () => [])
  for (const { sheet, area } of areas) {
    const { written, cells, hiddenRows, hiddenColumns } = sheets.get(sheet)!
    const [height, width] = [area.endRow - area.startRow + 1, area.endColumn - area.startColumn + 1]
    const isUpright = width === levels
    if (levels > 1 && !isUpright && height !== levels) return null
    for (let row = area.startRow; row <= area.endRow; row += 1)
      for (let column = area.startColumn; column <= area.endColumn; column += 1) {
        const isHidden = {
          byRow: hiddenRows.has(row) && (levels === 1 || isUpright),
          byColumn: hiddenColumns.has(column) && (levels === 1 || !isUpright),
        }
        if (onlyVisible && (isHidden.byRow || isHidden.byColumn)) continue
        const from = isUpright ? column - area.startColumn : row - area.startRow
        const line = levels === 1 ? 0 : levels - 1 - from
        const cell = cells.get(keyOf(row, column))
        const isWritten = written.isWritten(row, column)
        lines[line]!.push({
          cell,
          isWritten,
          isGiven: isNew && !isWritten && cell?.isPending !== false,
        })
      }
  }
  return lines
}

const isNumber = ({ type }: Cell) => type === undefined || type === 'n'

type Storing = {
  readonly isOfNumbers: boolean
  /// The stored points are of the same cells as before, one by one.
  readonly isAligned: boolean
  readonly isInPlace: boolean
  readonly look: ChartCells['look']
}
/// The points of one line, or null when the stored ones are right.
function pointsFor(
  xml: string,
  prefix: string,
  slots: readonly Slot[],
  { isOfNumbers, isAligned, isInPlace, look }: Storing,
): string | null {
  const isNewer = prefix === 'cx:'
  const old = new Map(
    [...xml.matchAll(POINT)].map(([full, , tag = '', inside = '']) => {
      const value = isNewer ? inside : (/<(?:[\w.-]+:)?v\b[^>]*>([^<]*)</.exec(inside)?.[1] ?? '')
      const index = Number(attributeOf(tag, 'idx'))
      const text = decodeXlsxEscapes(decodeXmlText(value))
      return [index, { full, text, format: attributeOf(tag, 'formatCode') }]
    }),
  )
  let isSame = [...old.keys()].every((index) => index < slots.length)
  const points = slots.map(({ cell, isWritten, isGiven }, index) => {
    const before = old.get(index)
    let text = cell?.text ?? ''
    // A chart draws a text among its numbers as 0.
    if (isOfNumbers && cell && text !== '' && !isNumber(cell) && cell.type !== 'e') text = '0'
    if (!isOfNumbers && cell && text !== '' && isNumber(cell)) text = look(text, cell.style)
    const isRight = isOfNumbers
      ? text !== '' && Number(before?.text) === Number(text)
      : before?.text === text
    // Another program may have written the same date or number in another way.
    const keepsItsLook = isInPlace && !isWritten && !isOfNumbers && cell && isNumber(cell)
    const isKept = (isAligned && isGiven) || keepsItsLook || (isInPlace && cell?.isPending)
    if (before && (isRight || before.text === text || isKept)) return before.full
    if (text === '' && !before) return ''
    isSame = false
    if (text === '') return ''
    const format = before?.format === undefined ? '' : ` formatCode="${before.format}"`
    const inside = escapeXmlText(encodeXlsxEscapes(text))
    const value = isNewer ? inside : `<${prefix}v>${inside}</${prefix}v>`
    return `<${prefix}pt idx="${index}"${format}>${value}</${prefix}pt>`
  })
  return isSame ? null : points.join('')
}

function stored(xml: string, lines: readonly Slot[][], storing: Storing): string {
  const prefix = PREFIX.exec(xml)?.[1] ?? /^<((?:[\w.-]+:)?)/.exec(xml)![1]!.replace('c15:', 'c:')
  const count = lines[0]!.length
  let line = 0
  if (prefix === 'cx:')
    return xml.replace(LEVEL, (level) => {
      const points = pointsFor(level, prefix, lines[line++]!, storing)
      const open = /^<[^>]*>/.exec(level)![0]
      if (points === null && Number(attributeOf(open, 'ptCount')) === count) return level
      const counted = open.replace(/\/>$/, '>').replace(/(\sptCount=")\d*/, `$1${count}`)
      return `${counted}${points ?? [...level.matchAll(POINT)].map(([full]) => full).join('')}</cx:lvl>`
    })
  const newCount = `<${prefix}ptCount val="${count}"/>`
  if (lines.length > 1 || /^<(?:[\w.-]+:)?multi/.test(xml))
    return xml
      .replace(LEVEL, (level) => {
        const points = pointsFor(level, prefix, lines[line++]!, storing)
        return points === null ? level : `<${prefix}lvl>${points}</${prefix}lvl>`
      })
      .replace(COUNT, (found) => (countOf(found) === count ? found : newCount))
  const points = pointsFor(xml, prefix, lines[0]!, storing)
  if (points === null && countOf(xml) === count) return xml
  const kept = points ?? [...xml.matchAll(POINT)].map(([full]) => full).join('')
  return xml
    .replace(POINT, '')
    .replace(COUNT, '')
    .replace(FORMAT, (head) => `${head}${newCount}${kept}`)
}
const countOf = (xml: string) => Number(attributeOf(COUNT.exec(xml)?.[0] ?? '', 'val'))

const sizeOf = ({ startRow, endRow, startColumn, endColumn }: Area) =>
  (endRow - startRow + 1) * (endColumn - startColumn + 1)
const UNWRITTEN: WrittenSheet = { moved: 'no', isWritten: () => false }
const hasWrittenCell = ({ startRow, endRow, startColumn, endColumn }: Area, by: WrittenSheet) => {
  for (let row = startRow; row <= endRow; row += 1)
    for (let column = startColumn; column <= endColumn; column += 1)
      if (by.isWritten(row, column)) return true
  return false
}

/// Writes the values that a chart stores beside its references again, where this save changed them.
/// Programs that do not read the cells show these. All references of a chart are written together:
/// the labels and the values must leave out the same hidden cells.
export async function refreshChartCaches(
  charts: ReadonlyMap<string, string>,
  isNew: (path: string) => boolean,
  { read, written, text, look }: ChartCells,
): Promise<Map<string, string>> {
  const wanted = new Map<string, Area[]>()
  const touched = [...charts].filter(([path, xml]) => {
    const areas = [...xml.matchAll(STORED)].flatMap(
      ([, , , reference = '']) => areasIn(decodeXmlText(reference)) ?? [],
    )
    const isTouched = areas.some(({ sheet, area }) => {
      const by = written(sheet)
      return by && (by.moved !== 'no' || hasWrittenCell(area, by))
    })
    if (!isTouched && !isNew(path)) return false
    for (const { sheet, area } of areas) wanted.set(sheet, [...(wanted.get(sheet) ?? []), area])
    return true
  })
  const sheets = new Map<string, ReadSheet>()
  for (const [sheet, areas] of wanted) {
    const xml = await read(sheet)
    if (xml !== null) sheets.set(sheet, readSheet(xml, written(sheet) ?? UNWRITTEN, areas, text))
  }
  const changed = new Map<string, string>()
  for (const [path, xml] of touched) {
    const onlyVisible = showsOnlyVisible(xml)
    const next = xml.replace(
      STORED,
      (full, _prefix, _name, reference: string, _gap, cache: string, ...more) => {
        const areas = areasIn(decodeXmlText(reference))
        if (!areas?.every(({ sheet }) => sheets.has(sheet))) return full
        const at = more.at(-2) as number
        const levels = cache.startsWith('<cx:') || /^<(?:[\w.-]+:)?multi/.test(cache)
        const lines = linesOf(
          areas,
          sheets,
          onlyVisible && !isInText(xml, at),
          levels ? (cache.match(LEVEL)?.length ?? 1) : 1,
          isNew(path),
        )
        if (!lines) return full
        const count = cache.startsWith('<cx:')
          ? Number(attributeOf(/^<[^>]*>/.exec(cache)![0], 'ptCount'))
          : countOf(cache)
        const size = areas.reduce((sum, { area }) => sum + sizeOf(area), 0)
        const isWhole = lines.reduce((sum, line) => sum + line.length, 0) === size
        const isAligned = count === lines[0]!.length
        const isInPlace =
          !isNew(path) &&
          isAligned &&
          areas.every(({ sheet }) => {
            const { moved } = sheets.get(sheet)!.written
            return moved === 'no' || (moved === 'once' && isWhole)
          })
        const isOfNumbers = cache.startsWith('<cx:')
          ? xml.lastIndexOf('<cx:numDim', at) > xml.lastIndexOf('<cx:strDim', at)
          : /^<(?:[\w.-]+:)?numCache/.test(cache)
        const head = full.slice(0, full.length - cache.length)
        return `${head}${stored(cache, lines, { isOfNumbers, isAligned, isInPlace, look })}`
      },
    )
    if (next !== xml) changed.set(path, next)
  }
  return changed
}

/// The number formats that a file names by their number only. Those that differ by the language
/// of the program are the ones that GenOffice reads in English.
export const BUILT_IN_FORMATS: Readonly<Record<number, string>> = {
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  5: '"$"#,##0_);("$"#,##0)',
  6: '"$"#,##0_);[Red]("$"#,##0)',
  7: '"$"#,##0.00_);("$"#,##0.00)',
  8: '"$"#,##0.00_);[Red]("$"#,##0.00)',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'm/d/yyyy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'hh:mm',
  21: 'hh:mm:ss',
  22: 'm/d/yy hh:mm',
  31: 'yyyy/m/d',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  41: '_(* #,##0_);_(* \\(#,##0\\);_(* "-"_);_(@_)',
  42: '_("$"* #,##0_);_("$"* \\(#,##0\\);_("$"* "-"_);_(@_)',
  43: '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)',
  44: '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mm:ss.0',
  48: '##0.0E+0',
  49: '@',
  59: '0',
  60: '0.00',
  61: '#,##0',
  62: '#,##0.00',
  67: '0%',
  68: '0.00%',
  69: '# ?/?',
  70: '# ??/??',
  71: 'd/m/yyyy',
  72: 'd-mmm-yy',
  73: 'd-mmm',
  74: 'mmm-yy',
  75: 'h:mm',
  76: 'h:mm:ss',
  77: 'd/m/yyyy h:mm',
  78: 'mm:ss',
  79: '[h]:mm:ss',
  80: 'mm:ss.0',
  81: 'd/m/yy',
}
const DAYS_FROM_1900_TO_1904 = 1462
const ELAPSED = /\[(?:h+|m+|s+)\]/i
const OPENING = /^<(?:[^>"]|"[^"]*")*>/

export function numberLooks(
  stylesXml: string,
  isDate: (format: string) => boolean,
  isFrom1904: boolean,
): ChartCells['look'] {
  const entriesOf = (list: string, tag: string) => {
    const inner = new RegExp(`<${list}\\b[^>]*>([\\s\\S]*?)</${list}>`).exec(stylesXml)?.[1] ?? ''
    return resolvedStyleEntries(inner, tag).map((entry) => OPENING.exec(entry)![0])
  }
  const custom = new Map(
    entriesOf('numFmts', 'numFmt').map((tag) => [
      Number(attributeOf(tag, 'numFmtId')),
      decodeXmlText(attributeOf(tag, 'formatCode') ?? ''),
    ]),
  )
  const formats = entriesOf('cellXfs', 'xf').map((tag) => {
    const id = Number(attributeOf(tag, 'numFmtId') ?? 0)
    return custom.get(id) ?? BUILT_IN_FORMATS[id]
  })
  return (number, style) => {
    const format = formats[style]
    const isMoved = isFrom1904 && format && isDate(format) && !ELAPSED.test(format)
    const shift = isMoved ? DAYS_FROM_1900_TO_1904 : 0
    return formatCategoryLabel(shift ? String(Number(number) + shift) : number, format)
  }
}
