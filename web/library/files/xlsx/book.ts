import { withEngine } from './engine'
import { hyperlinksIn, mergesIn, moreThanValuesIn, sheetPartsIn, type Package } from './package'

export type Area = { startRow: number; endRow: number; startColumn: number; endColumn: number }
export type Scalar = string | number | boolean | null
export type Style = Readonly<Record<string, unknown>>
export type Cell = {
  row: number
  column: number
  value?: Scalar
  formula?: string
  arrayRef?: string
  styleIndex?: number
  rich?: readonly unknown[]
}
export type Spot = { row: number; column: number }
export type Thread = {
  id: string
  author: string
  dT: string
  done: boolean
  text: string
  replies: readonly { id: string; author: string; dT: string; text: string }[]
}
export type Note = Spot & { author: string; text: string; thread?: Thread; image?: { id: string } }
export type Table = {
  range: Area
  name?: string
  columns?: readonly string[]
  headerRowCount: number
  totalsRowCount?: number
  styleName?: string
  showRowStripes: boolean
  filterColumns?: readonly unknown[]
}
export type Series = { name: string; nameRef?: string; valuesRef?: string; categoriesRef?: string }
export type Visual = {
  id: string
  sheetId: string
  kind: string
  anchor: { fromRow: number; fromColumn: number; toRow: number; toColumn: number }
  chart?: { chartTypes: readonly string[]; title: string; series: readonly Series[] }
  chartPath?: string
  mediaPath?: string
  mediaType?: string
  name?: string
  shapeType?: string
  text?: unknown
}
export type Rule = { ranges: readonly Area[]; formulas: readonly string[]; ruleType: string }
type SheetInfo = {
  id: string
  name: string
  rowCount: number
  columnCount: number
  hidden: boolean
  veryHidden?: boolean
  tabColor: string | null
  rightToLeft: boolean
  showFormulas: boolean
  showGridLines: boolean
  showRowColHeaders: boolean
  defaultRowHeight: number | null
  defaultRowHeightFixed: boolean
  defaultColumnWidth: number | null
  baseColumnWidth: number | null
  columnWidths: readonly {
    startColumn: number
    endColumn: number
    width?: number
    hidden: boolean
    styleIndex?: number
  }[]
  freeze?: { frozenRows: number; frozenColumns: number }
  tables: readonly Table[]
  comments: readonly Note[]
  pivotTables: readonly { path: string; outputRef: string }[]
  sparklines?: SparklineGroup[]
  cellImages?: readonly (Spot & { id: string })[]
  printArea?: string
  printTitles?: string
}
export type SparklineGroup = {
  type: string
  color?: string
  cells: readonly { cell: string; sourceRef: string }[]
}
type Range = {
  cells: Cell[]
  rows: { row: number; height?: number; hidden: boolean; styleIndex?: number }[]
  merges: Area[]
  hyperlinks: (Spot & { target: string })[]
  conditionalRules: Rule[]
  autoFilter: Area | null
  autoFilterColumns: { colId: number; values?: string[] }[]
  dataValidations: Rule[]
  sheetProtection: { protected: boolean } | null
  protectedRanges: { name: string; sqref: string }[]
  rowBreaks: number[]
  colBreaks: number[]
  sparklines?: SparklineGroup[]
  pageSetup: Readonly<Record<string, unknown>> | null
  indexingComplete: boolean
}
export type Sheet = Omit<SheetInfo, 'id'> &
  Omit<Range, 'indexingComplete'> & { part: string; visuals: Visual[] }
export type DefinedName = { name: string; formula: string; sheetIndex?: number }
export type Book = {
  sheets: Sheet[]
  activeTab: number
  styles: readonly Style[]
  definedNames: readonly DefinedName[]
  date1904: boolean
}
type Opened = Omit<Book, 'sheets'> & {
  sessionId: string
  sheets: SheetInfo[]
  visuals: Visual[]
}

const isMoreThanAValue = ({ value, formula, arrayRef, rich }: Cell) =>
  value === '' || formula !== undefined || arrayRef !== undefined || rich !== undefined

const MOST_CELLS_READ = 100_000
const POLL_MS = 20

export async function readBook(
  path: string,
  file: Package,
  { isWhole = false } = {},
): Promise<Book> {
  const parts = sheetPartsIn(file)
  const moreIn = moreThanValuesIn(file)
  return withEngine(async (engine) => {
    const opened = (await engine.open(path, 'en')) as Opened
    const readRange = async (sheetId: string, range: Area): Promise<Range> => {
      for (;;) {
        const found = (await engine.readRange({
          sessionId: opened.sessionId,
          sheetId,
          range,
        })) as Range
        if (found.indexingComplete) return found
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      }
    }
    const sheets: Sheet[] = []
    for (const { id, ...info } of opened.sheets) {
      const part = parts.get(info.name)!
      const [rows, columns] = [Math.max(info.rowCount, 1), Math.max(info.columnCount, 1)]
      const step = Math.max(1, Math.floor(MOST_CELLS_READ / columns))
      const all: Pick<Range, 'cells' | 'rows'> = { cells: [], rows: [] }
      const hasMore = isWhole ? () => true : moreIn(part)
      let last!: Range
      for (let startRow = 0; startRow < rows; startRow += step) {
        const endRow = Math.min(rows, startRow + step) - 1
        const endColumn = hasMore(startRow, endRow) ? columns - 1 : 0
        last = await readRange(id, { startRow, endRow, startColumn: 0, endColumn })
        for (const cell of last.cells) if (isWhole || isMoreThanAValue(cell)) all.cells.push(cell)
        for (const row of last.rows) all.rows.push(row)
      }
      const { indexingComplete: _, ...wholeSheet } = last
      sheets.push({
        ...info,
        ...wholeSheet,
        ...all,
        sparklines: last.sparklines ?? info.sparklines,
        part,
        merges: mergesIn(file, part),
        hyperlinks: hyperlinksIn(file, part),
        visuals: opened.visuals.filter(({ sheetId }) => sheetId === id),
      })
    }
    const { activeTab, styles, definedNames, date1904 = false } = opened
    return { sheets, activeTab, styles, definedNames, date1904 }
  })
}
