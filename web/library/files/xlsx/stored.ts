import { formatCategoryLabel } from '@genoffice/xlsx-gateway/domain/chart-visual'
import { isDateFormatCode } from '@genoffice/xlsx-gateway/gateway/xlsx-gateway'
import type { Book, Scalar } from './book'
import type { ChartContents, Contents, SheetContents, StoredValues } from './contents'
import { keyOf, MOST_COLUMNS, MOST_ROWS, sourcesIn } from './move'
import { areaAt, labelOf } from './places'

type Sheets = ReadonlyMap<string, SheetContents>
export type Stale = { sheet?: string; range?: string; reason: string; known: string }

export const sheetsByName = ({ sheets }: Contents): Sheets =>
  new Map(sheets.map((sheet) => [sheet.name.toLowerCase(), sheet]))

/** The cells of a workbook, and how each of its styles shows a number. */
export type Shown = { sheets: Sheets; labelOf(value: number, look: number): string | undefined }
const DAYS_FROM_1900_TO_1904 = 1462
const ELAPSED = /\[(?:h+|m+|s+)\]/i
export const shownIn = (contents: Contents, styles: Book['styles']): Shown => ({
  sheets: sheetsByName(contents),
  labelOf(value, look) {
    const format = styles[look]?.numberFormat
    if (typeof format !== 'string' || format === 'General') return
    const isMoved = contents.isFrom1904 && isDateFormatCode(format) && !ELAPSED.test(format)
    const shift = isMoved ? DAYS_FROM_1900_TO_1904 : 0
    return formatCategoryLabel(String(value + shift), format)
  },
})

const text = (value: unknown) => JSON.stringify(value)
const textOf = (value: Scalar) => (typeof value === 'boolean' ? (value ? 'TRUE' : 'FALSE') : value)

const withPlainBreaks = (text: string) => text.replace(/\r\n?/g, '\n')

/** A chart draws a text among its numbers as 0, and an error as one. For an empty cell it stores nothing, or 0 as well. */
function isStored(
  { value, label }: Slot,
  stored: string | undefined,
  isOfNumbers: boolean,
): boolean {
  if (value === null || value === '') return !stored || (isOfNumbers && Number(stored) === 0)
  if (stored === undefined) return false
  if (label !== undefined && !isOfNumbers) return stored === label
  if (typeof value === 'number')
    return stored.trim() !== '' && Math.abs(Number(stored) - value) <= Math.abs(value) * 1e-14
  if (!isOfNumbers) return withPlainBreaks(stored) === withPlainBreaks(String(textOf(value)))
  const isError = typeof value === 'string' && value.startsWith('#') && stored === value
  return isError || Number(stored) === 0 || Number(stored) === Number(value === true)
}

type Slot = {
  sheet: SheetContents
  row: number
  column: number
  value: Scalar
  label?: string
  isKnown: boolean
}
type Lines = Slot[][]
function linesOf(
  formula: string,
  levels: number,
  { sheets, labelOf }: Shown,
  onlyVisible: boolean,
): Lines | undefined {
  const sources = sourcesIn(formula)
  if (!sources) return
  const lines: Lines = Array.from({ length: levels }, () => [])
  for (const { sheet: name, area } of sources) {
    const sheet = name === undefined ? undefined : sheets.get(name.toLowerCase())
    const { startRow, endRow, startColumn, endColumn } = area
    if (!sheet || endRow === MOST_ROWS - 1 || endColumn === MOST_COLUMNS - 1) return
    const isUpright = endColumn - startColumn + 1 === levels
    if (levels > 1 && !isUpright && endRow - startRow + 1 !== levels) return
    for (let row = startRow; row <= endRow; row++)
      for (let column = startColumn; column <= endColumn; column++) {
        const isHidden =
          (sheet.hiddenRows.has(row) && (levels === 1 || isUpright)) ||
          (sheet.hiddenColumns.has(column) && (levels === 1 || !isUpright))
        if (onlyVisible && isHidden) continue
        const level =
          levels === 1 ? 0 : levels - 1 - (isUpright ? column - startColumn : row - startRow)
        const { value = null, formula, look = 0 } = sheet.cells.get(keyOf({ row, column })) ?? {}
        const isKnown = value !== null || formula === undefined
        const label = typeof value === 'number' ? labelOf(value, look) : undefined
        lines[level]!.push({ sheet, row, column, value, label, isKnown })
      }
  }
  return lines
}

function staleAmong(lines: Lines, { count, lines: stored, isOfNumbers }: StoredValues): Stale[] {
  const slots = lines[0]!.length
  if (slots !== count)
    return [{ reason: `stores ${count} values of ${slots} cells`, known: `${count} of ${slots}` }]
  return lines.flatMap((line, level) =>
    line.flatMap((slot, at) => {
      const { sheet, row, column, value, isKnown } = slot
      const has = stored[level]!.get(at)
      if (!isKnown || isStored(slot, has, isOfNumbers)) return []
      const range = labelOf(areaAt({ row, column }))
      return {
        sheet: sheet.name,
        range,
        reason: `stores ${text(has ?? null)} for ${sheet.name}!${range}, which shows ${text(value)}`,
        known: text([value, has]),
      }
    }),
  )
}

/**
 * Where the values that a chart stores are not those of its cells. Some programs store the values
 * of hidden cells too, whatever the chart shows, but then for all of its references: a label and
 * its value have the same place in their lists. A formula without a result says nothing.
 */
export function staleIn({ sources, onlyVisible }: ChartContents, shown: Shown): Stale[] {
  const [stale, other] = [onlyVisible, !onlyVisible].map((only) =>
    sources.flatMap(({ formula, isText, stored }) => {
      const lines = stored && linesOf(formula, stored.lines.length, shown, only && !isText)
      return lines ? staleAmong(lines, stored) : []
    }),
  )
  return other!.length ? stale! : []
}
