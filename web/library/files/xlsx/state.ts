import type { Area, Book, Scalar, Sheet, Spot, Style, Thread, Visual } from './book'
import type { SheetContents } from './contents'
import { areaIn, areasIn, keyOf, MOST_COLUMNS } from './move'

/** A cell without a formula is the one of the contents itself, and an edit puts another in its place. */
export type ExpectedCell = Spot & {
  value: Scalar
  formula?: string
  firstFormula?: string
  /** What the edits of this list make of the formula, by a calculation of our own. */
  given?: string | null
  isEdited?: true
  rich?: unknown
  array?: Area
  look?: number
  /** In place of the look. A cell that an edit made has neither: it looks as its row or column. */
  style?: Style
  patch?: Record<string, unknown>
}
export type Kind =
  | 'merged range'
  | 'link'
  | 'note'
  | 'box of a note'
  | 'comment'
  | 'answer to a comment'
  | 'table'
  | 'chart'
  | 'picture'
  | 'shape'
  | 'picture in a cell'
  | 'conditional format'
  | 'validation'
  | 'sparkline'
  | 'pivot table'
  | 'protected range'
  | 'name'
export type Item = { kind: Kind; value: Record<string, unknown>; isNew?: true }
export type Line = { size?: number; hidden?: boolean; style?: Style }
export type Lines = Map<number, Line>
export type State = {
  cells: Map<number, ExpectedCell>
  looks: Book['styles']
  items: Item[]
  rows: Lines
  columns: Lines
  settings: Record<string, unknown>
}

export const NO_STYLE: Style = {}
export const styleOf = ({ looks }: State, { style, look }: ExpectedCell): Style | undefined =>
  style ?? (look === undefined ? undefined : (looks[look] ?? NO_STYLE))
export const plainFormula = (formula: string) => formula.replace(/^=/, '')
export const plainArea = (reference: string) => reference.replace(/^.*!/, '').replaceAll('$', '')

const visualKind = ({ kind }: Visual): Kind =>
  kind === 'chart' ? 'chart' : /^(?:image|picture)$/.test(kind) ? 'picture' : 'shape'

/** A copy of a sheet gives its comments ids of their own. */
const withoutIds = ({ author, dT, done, text, replies }: Thread) => ({
  author,
  dT,
  done,
  text,
  replies: replies.map(({ author, dT, text }) => ({ author, dT, text })),
})

type NotesOf = (kind: Kind, value: Record<string, unknown>) => void
function addNotes(sheet: Sheet, contents: SheetContents, add: NotesOf): void {
  const threads = new Map(
    sheet.comments.flatMap(({ thread }) => (thread ? [[thread.id, withoutIds(thread)]] : [])),
  )
  const discussed = new Set(contents.comments.map(keyOf))
  for (const { row, column, id, text } of contents.comments) {
    const thread = threads.get(id)
    if (thread) add('comment', { row, column, ...thread })
    else add('answer to a comment', { row, column, text })
  }
  for (const { row, column, ...note } of contents.notes)
    add('note', { row, column, ...(!discussed.has(keyOf({ row, column })) && note) })
  for (const { row, column } of contents.noteShapes)
    if (row >= 0 && column >= 0) add('box of a note', { row, column })
}

function addVisual(
  visual: Visual,
  contents: SheetContents,
  contentOf: (part: string) => string | undefined,
  add: NotesOf,
): void {
  const { anchor, chart, chartPath, mediaPath, id: _, sheetId: __, ...more } = visual
  const { fromRow, fromColumn, ...rest } = anchor
  const {
    drawingIndex: ___,
    drawingPath: ____,
    fillMediaPath,
    ...details
  } = more as Record<string, unknown>
  const {
    sources = [],
    isTitleOfCells,
    rest: written,
    plain,
    pivot,
    themeColors,
  } = contents.charts.get(chartPath ?? '') ?? {}
  add(visualKind(visual), {
    from: { fromRow, fromColumn },
    end: rest,
    ...details,
    ...(mediaPath && { content: contentOf(mediaPath) }),
    ...(fillMediaPath !== undefined && { fillContent: contentOf(fillMediaPath as string) }),
    ...(chart && {
      chartPath,
      ...(!isTitleOfCells && { title: chart.title }),
      formulas: sources.flatMap(({ formula, isTitle }) => (isTitle ? [] : formula)),
      titles: sources.flatMap(({ formula, isTitle }) => (isTitle ? formula : [])),
      rest: written,
      plain,
      pivot,
      themeColors,
    }),
  })
}

function itemsOf(
  sheet: Sheet,
  contents: SheetContents,
  contentOf: (part: string) => string | undefined,
): Item[] {
  const items: Item[] = []
  const add: NotesOf = (kind, value) => void items.push({ kind, value })
  for (const area of sheet.merges) add('merged range', { ranges: [area] })
  for (const { row, column, target } of sheet.hyperlinks) add('link', { row, column, target })
  addNotes(sheet, contents, add)
  for (const { range, ...table } of contents.tables) add('table', { ranges: [range], ...table })
  for (const visual of sheet.visuals) addVisual(visual, contents, contentOf, add)
  for (const { row, column } of sheet.cellImages ?? []) add('picture in a cell', { row, column })
  for (const rule of contents.conditionalFormats) add('conditional format', { ...rule })
  for (const rule of contents.validations) add('validation', { ...rule })
  for (const sparkline of contents.sparklines) add('sparkline', { ...sparkline })
  for (const { outputRef, path: _, ...details } of sheet.pivotTables) {
    const { startRow: fromRow, startColumn: fromColumn } = areaIn(outputRef)
    add('pivot table', { from: { fromRow, fromColumn }, details })
  }
  for (const { sqref, ...range } of sheet.protectedRanges)
    add('protected range', { ...range, ranges: areasIn(sqref) })
  return items
}

const USUAL_PAGE = {
  orientation: 'portrait',
  paperSize: 1,
  scale: 100,
  fitToWidth: 1,
  fitToHeight: 1,
}
const OF_THE_VIEW = [
  'veryHidden',
  'tabColor',
  'rightToLeft',
  'showFormulas',
  'showGridLines',
  'showRowColHeaders',
  'defaultRowHeight',
  'defaultRowHeightFixed',
  'defaultColumnWidth',
  'baseColumnWidth',
] as const

function cellsOf(sheet: Sheet, contents: SheetContents): State['cells'] {
  const cells = new Map<number, ExpectedCell>(contents.cells)
  for (const [key, cell] of contents.cells) {
    if (!cell.formula) continue
    const formula = plainFormula(cell.formula)
    cells.set(key, { ...cell, formula, firstFormula: formula })
  }
  for (const { rich, ...at } of sheet.cells) {
    const cell = rich && cells.get(keyOf(at))
    if (cell) cells.set(keyOf(at), { ...cell, rich })
  }
  return cells
}

export function stateOf(
  sheet: Sheet,
  contents: SheetContents,
  styles: Book['styles'],
  contentOf: (part: string) => string | undefined,
): State {
  const lookOf = (styleIndex: number | undefined) =>
    styleIndex === undefined ? {} : { style: styles[styleIndex] ?? {} }
  const rows: Lines = new Map()
  for (const { row, height, hidden, styleIndex } of sheet.rows)
    if (height !== undefined || hidden || styleIndex !== undefined)
      rows.set(row, { size: height, ...(hidden && { hidden }), ...lookOf(styleIndex) })
  const columns: Lines = new Map()
  for (const { startColumn, endColumn, width, hidden, styleIndex } of sheet.columnWidths)
    for (let column = startColumn; column <= Math.min(endColumn, MOST_COLUMNS - 1); column++)
      columns.set(column, { size: width, ...(hidden && { hidden }), ...lookOf(styleIndex) })
  return {
    cells: cellsOf(sheet, contents),
    looks: styles,
    items: itemsOf(sheet, contents, contentOf),
    rows,
    columns,
    settings: {
      hidden: sheet.hidden,
      frozenRows: sheet.freeze?.frozenRows ?? 0,
      frozenColumns: sheet.freeze?.frozenColumns ?? 0,
      protected: sheet.sheetProtection?.protected ?? false,
      protection: sheet.sheetProtection,
      filter: sheet.autoFilter ?? null,
      filteredColumns: sheet.autoFilterColumns.map(({ colId }) => colId),
      filterCriteria: sheet.autoFilterColumns,
      isFiltering: contents.isFiltering,
      printArea: sheet.printArea ? plainArea(sheet.printArea) : null,
      printTitles: sheet.printTitles ? sheet.printTitles.replaceAll('$', '') : null,
      rowBreaks: sheet.rowBreaks,
      colBreaks: sheet.colBreaks,
      ...Object.fromEntries(OF_THE_VIEW.map((key) => [key, sheet[key]])),
      ...USUAL_PAGE,
      ...sheet.pageSetup,
    },
  }
}
