/// Modified by clara-office: this file is not in GenOffice.
import { RANGE, VALUE } from './calculated-names'
import { planFileTableRegistrations } from './file-tables'
import type { WorkbookFile } from '../shared/desktop-api'

export type CalculatedTables = ReadonlyMap<string, readonly string[]>
type Area = { startRow: number; endRow: number; startColumn: number; endColumn: number }

const isSameArea = (one: Area, other: Area) =>
  one.startRow === other.startRow &&
  one.endRow === other.endRow &&
  one.startColumn === other.startColumn &&
  one.endColumn === other.endColumn

export function tablesToCalculate(
  sheets: WorkbookFile['sheets'],
  registered: ReadonlyMap<string, { sheetId: string; range: Area }> | undefined,
): CalculatedTables {
  return new Map(
    planFileTableRegistrations(sheets).flatMap(
      ({ sheetId, tableIndex, tableName, range, columns }) => {
        const inFile = sheets.find(({ id }) => id === sheetId)?.tables[tableIndex]
        const inUniver = registered?.get(tableName)
        return inFile?.name === tableName &&
          inUniver?.sheetId === sheetId &&
          isSameArea(inUniver.range, range) &&
          columns?.length === range.endColumn - range.startColumn + 1 &&
          new Set(columns).size === columns.length &&
          !UNREAD_TABLE.test(tableName)
          ? [[tableName, columns] as const]
          : []
      },
    ),
  )
}

const LETTERS = '\\p{L}\\p{M}\\p{N}_.\\\\?・'
const SPECIFIER = String.raw`\[(?:'.|[^\[\]']|\[(?:'.|[^\[\]'])*\])*\]`
const TEXT_SHEET_OR_NAME = new RegExp(
  String.raw`"(?:[^"]|"")*"|'(?:[^']|'')*'|(?<![${LETTERS}!])(?<name>[\p{L}_\\][${LETTERS}]*)(?<specifier>${SPECIFIER})?(?![${LETTERS}!\[]|\s*\()`,
  'gu',
)
const COLUMNS =
  /^(?:\[#(?<part>Data|This Row)\],)?\[(?<first>[^[\]]+)\](?<more>:\[(?<last>[^[\]]+)\])?$/
/// Univer takes no table with such a name for one, also when table-tracking.ts gives it `_` and `.`.
const UNREAD_TABLE = /[\\?・]/u
/// Univer finds the end of such a name in another place.
const MISREAD_COLUMN = /['#@(){}[\]",:\p{Cc}]|^\s|\s$/u
/// Univer loses the sheet of a table here, and takes the cells of the formula's own sheet.
const LOSES_SHEET = new RegExp(`(?:INDEX|OFFSET)\\s*\\(\\s*[${RANGE}${VALUE}]`, 'i')

function meaningOf(specifier: string, columns: readonly string[]): string | null {
  const inside = specifier.slice(1, -1)
  const isRead = (column: string) => columns.includes(column) && !MISREAD_COLUMN.test(column)
  if (inside === '' || inside === '#Data' || isRead(inside)) return RANGE
  const { part, first, more, last } = COLUMNS.exec(inside)?.groups ?? {}
  if (first === undefined || !isRead(first) || (last !== undefined && !isRead(last))) return null
  return more === undefined && part === 'This Row' ? VALUE : RANGE
}

export function withTablesAsRanges(formula: string, tables: CalculatedTables): string {
  if (tables.size === 0) return formula
  const marked = formula.replace(TEXT_SHEET_OR_NAME, (text, name?: string, specifier?: string) => {
    const columns = name === undefined ? undefined : tables.get(name)
    if (!columns) return text
    if (specifier === undefined) return RANGE
    return meaningOf(specifier, columns) ?? text
  })
  return LOSES_SHEET.test(marked) ? formula : marked
}
