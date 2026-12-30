import { columnIndex } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { CellEdit } from '@genoffice/xlsx-gateway/gateway/xlsx-gateway'
import { OF_FUNCTION } from './append/names'
import type { Area, Book, Scalar, Spot } from './book'
import type { Contents, NameContents, TableContents } from './contents'
import {
  areaAfter,
  areaIn,
  formulaAfter,
  formulaFor,
  indexAfter,
  lineAfter,
  keyOf,
  MOST_COLUMNS,
  MOST_ROWS,
  NOWHERE,
  withColumns,
  withSheets,
  withoutTable,
  withTables,
  type Move,
} from './move'
import {
  areaAt,
  isOneCell,
  isWithin,
  linkInFile,
  meets,
  moveOf,
  type Op,
  type Track,
} from './places'
import {
  plainFormula,
  stateOf,
  type ExpectedCell,
  type Item,
  type Kind,
  type Line,
  type Lines,
  type State,
} from './state'

const areaOf = (op: Op): Area =>
  areaIn(String(op.range ?? op.address ?? op.anchorCell ?? op.targetCell ?? 'A1'))
const spotIn = (op: Op): Spot => {
  const { startRow: row, startColumn: column } = areaOf(op)
  return { row, column }
}

const areasOf = ({ value }: Item): readonly Area[] =>
  (value.ranges as Area[] | undefined) ??
  (value.from === undefined ? [areaAt(value as unknown as Spot)] : [])

function drop(state: State, kinds: readonly Kind[], area?: Area): void {
  state.items = state.items.filter(
    (item) =>
      !kinds.includes(item.kind) || (area && !areasOf(item).some((each) => meets(each, area))),
  )
}
function outside(area: Area, gone: Area): Area[] {
  if (!meets(area, gone)) return [area]
  const startRow = Math.max(area.startRow, gone.startRow)
  const endRow = Math.min(area.endRow, gone.endRow)
  return [
    { ...area, endRow: startRow - 1 },
    { ...area, startRow, endRow, endColumn: gone.startColumn - 1 },
    { ...area, startRow, endRow, startColumn: gone.endColumn + 1 },
    { ...area, startRow: endRow + 1 },
  ].filter((left) => left.startRow <= left.endRow && left.startColumn <= left.endColumn)
}
const add = (state: State, kind: Kind, value: Record<string, unknown>) =>
  void state.items.push({ kind, value, isNew: true })

const setLines = (lines: Lines, first: number, op: Op, what: Line) => {
  for (let at = first; at < first + Number(op.count ?? 1); at++)
    lines.set(at, { ...lines.get(at), ...what })
}
const from = (op: Op) => {
  const { startRow, startColumn } = areaOf(op)
  return { from: { fromRow: startRow, fromColumn: startColumn } }
}
/** A file has a wider choice of the same, so only what the edit names is looked for. */
const PAGE = ['orientation', 'paperSize', 'scale', 'fitToWidth', 'fitToHeight'] as const
const PAGE_ELSE =
  /^(?:scale|fitTo.*|margins|print(?:Gridlines|Headings)|.*(?:Header|Footer)|different.*|headerFooter.*)$/
const PX_OF_A_CHARACTER = 7

/** What a program shows that knows no pictures in cells. */
const PICTURE_IN_A_CELL = '#VALUE!'

const EFFECTS: Readonly<Record<string, (state: State, op: Op) => void>> = {
  merge_cells: (state, op) => {
    drop(state, ['merged range'], areaOf(op))
    add(state, 'merged range', { ranges: [areaOf(op)] })
  },
  unmerge_cells: (state, op) => drop(state, ['merged range'], areaOf(op)),
  set_hyperlink: (state, op) => {
    drop(state, ['link'], areaOf(op))
    if (op.target !== null)
      add(state, 'link', { ...spotIn(op), target: linkInFile(op.target as string) })
  },
  set_note: (state, op) => {
    drop(state, ['note', 'box of a note', 'comment', 'answer to a comment'], areaOf(op))
    if (op.text === null) return
    add(state, 'note', { ...spotIn(op), text: op.text })
    add(state, 'box of a note', { ...spotIn(op) })
  },
  add_conditional_format: (state, op) => add(state, 'conditional format', { ranges: [areaOf(op)] }),
  clear_conditional_formats: (state) => drop(state, ['conditional format']),
  set_data_validation: (state, op) => {
    const area = areaOf(op)
    for (const item of state.items)
      if (item.kind === 'validation')
        item.value.ranges = areasOf(item).flatMap((each) => outside(each, area))
    state.items = state.items.filter((item) => item.kind !== 'validation' || areasOf(item).length)
    if (op.validation !== null) add(state, 'validation', { ranges: [area] })
  },
  add_table: (state, op) => {
    const area = areaOf(op)
    add(state, 'table', {
      ranges: [area],
      ...(op.name !== undefined && { name: op.name }),
      columns: Array.from({ length: area.endColumn - area.startColumn + 1 }),
      hasHeadings: true,
    })
  },
  add_chart: (state, op) => add(state, 'chart', from(op)),
  edit_chart: (state, op) => {
    const chart = state.items.find(({ value }) => value.chartPath === op.chartPath)
    if (!chart) return
    delete chart.value.rest
    delete chart.value.plain
    delete chart.value.themeColors
    if (op.seriesData !== undefined) delete chart.value.formulas
    if (op.title !== undefined) chart.value.title = op.title
    if (op.title !== undefined || op.axisTitles !== undefined) delete chart.value.titles
  },
  add_image: (state, op) => {
    if (op.placement !== 'inCell') return add(state, 'picture', from(op))
    const at = spotIn(op)
    const { patch, look, style }: Partial<ExpectedCell> = state.cells.get(keyOf(at)) ?? {}
    const shown = { value: PICTURE_IN_A_CELL, isEdited: true } as const
    state.cells.set(keyOf(at), { ...at, ...shown, patch, look, style })
    add(state, 'picture in a cell', { ...at })
  },
  add_shape: (state, op) => add(state, 'shape', from(op)),
  add_pivot: (state, op) => add(state, 'pivot table', from({ op: '', range: op.targetCell })),
  add_sparkline: (state, op) => {
    const { row, column } = spotIn({ op: '', address: op.targetCell })
    const { startRow, endRow } = areaIn(op.dataRange as string)
    for (let at = 0; at <= endRow - startRow; at++)
      add(state, 'sparkline', { ranges: [areaAt({ row: row + at, column })], type: op.type })
  },
  set_row_height: (state, op) =>
    setLines(state.rows, Number(op.row) - 1, op, { size: Number(op.heightPoints) }),
  set_rows_hidden: (state, op) =>
    setLines(state.rows, Number(op.row) - 1, op, { hidden: op.hidden as boolean }),
  set_col_width: (state, op) =>
    setLines(state.columns, columnIndex(op.column as string), op, {
      size: Number(op.widthPx) / PX_OF_A_CHARACTER,
    }),
  set_cols_hidden: (state, op) =>
    setLines(state.columns, columnIndex(op.column as string), op, { hidden: op.hidden as boolean }),
  set_freeze: ({ settings }, op) =>
    void Object.assign(settings, { frozenRows: op.rows, frozenColumns: op.columns }),
  set_filter: (state, op) => {
    const range = areaOf(op)
    const table = tablesOf(state).find(({ ranges }) => isWithin(range, ranges[0]))
    if (table) return filterTable(state, table)
    showFiltered(state)
    state.settings.filter = range
    state.settings.filteredColumns = []
    delete state.settings.filterCriteria
  },
  clear_filter: (state) => {
    showFiltered(state)
    state.settings.filter = null
    state.settings.filteredColumns = []
    delete state.settings.filterCriteria
  },
  set_filter_criteria: (state, op) => {
    showFiltered(state)
    const { startColumn } = state.settings.filter as Area
    const column = columnIndex(op.column as string) - startColumn
    const others = (state.settings.filteredColumns as number[]).filter((each) => each !== column)
    state.settings.filteredColumns = [...others, ...(op.values === null ? [] : [column])]
    delete state.settings.isFiltering
    delete state.settings.filterCriteria
  },
  set_page_setup: ({ settings }, op) => {
    for (const key of Object.keys(settings)) if (PAGE_ELSE.test(key)) delete settings[key]
    for (const key of PAGE) if (op[key] !== undefined) settings[key] = op[key]
    for (const key of ['printArea', 'printTitles', 'rowBreaks', 'colBreaks'])
      if (op[key] !== undefined) settings[key] = op[key]
  },
  protect_sheet: ({ settings }, op) => {
    settings.protected = op.protected
    delete settings.protection
  },
  set_sheet_hidden: ({ settings }, op) => {
    settings.hidden = op.hidden
    delete settings.veryHidden
  },
  format_range: (state, op) => {
    const { startRow, endRow, startColumn, endColumn } = areaOf(op)
    if (startColumn === 0 && endColumn === MOST_COLUMNS - 1)
      for (const [at, line] of state.rows) if (at >= startRow && at <= endRow) delete line.style
    if (startRow === 0 && endRow === MOST_ROWS - 1)
      for (const [at, line] of state.columns)
        if (at >= startColumn && at <= endColumn) delete line.style
  },
  set_cell: (state, op) => give(state, spotIn(op), op.type === 'text' ? null : formulaIn(op.value)),
  set_formula: (state, op) => give(state, spotIn(op), formulaIn(op.formula)),
  set_range: (state, op) => {
    const { row, column } = spotIn({ op: '', address: op.start ?? op.range })
    for (const [down, values] of (op.values as unknown[][]).entries())
      for (const [right, value] of values.entries())
        give(state, { row: row + down, column: column + right }, formulaIn(value))
  },
  clear_cell: (state, op) => clear(state, areaOf(op)),
  clear_range: (state, op) => clear(state, areaOf(op)),
  sort_range: (state, op) => forget(state, areaOf(op)),
  convert_to_values: (state, op) => forget(state, areaOf(op)),
}

const formulaIn = (value: unknown) =>
  typeof value === 'string' && /^=./s.test(value) ? plainFormula(value) : null
function give(state: State, at: Spot, given: string | null): void {
  const cell = state.cells.get(keyOf(at))
  if (cell || given !== null) state.cells.set(keyOf(at), { ...at, value: null, ...cell, given })
}
const cellsIn = ({ cells }: State, area: Area) =>
  isOneCell(area)
    ? [cells.get(keyOf({ row: area.startRow, column: area.startColumn })) ?? []].flat()
    : [...cells.values()].filter((cell) => meets(areaAt(cell), area))
function clear(state: State, area: Area): void {
  for (const cell of cellsIn(state, area)) state.cells.set(keyOf(cell), { ...cell, given: null })
}
function forget(state: State, area: Area): void {
  for (const cell of cellsIn(state, area)) delete cell.given
}

const COPIES = /^(?:copy|move|fill)_range$/
/** What a copy, a move or a fill makes of formulas. A copy of some rows only takes values. */
function copyFormulas(from: State, to: State, op: Op): void {
  const [source, corner] = [areaIn(op.source as string), areaIn(op.target as string)]
  const [height, width] = [
    source.endRow - source.startRow + 1,
    source.endColumn - source.startColumn + 1,
  ]
  const isFill = op.op === 'fill_range'
  const target = isFill
    ? corner
    : {
        ...corner,
        endRow: corner.startRow + height - 1,
        endColumn: corner.startColumn + width - 1,
      }
  const isWithFormula = ({ given, formula }: ExpectedCell) =>
    (given === undefined ? formula : given) ?? undefined
  const formulas = cellsIn(from, source).flatMap((cell) => {
    const formula = op.filterColumn === undefined ? isWithFormula(cell) : undefined
    return formula === undefined ? [] : { row: cell.row, column: cell.column, formula }
  })
  clear(to, target)
  if (op.op === 'move_range') clear(from, source)
  for (const { row, column, formula } of formulas)
    for (let down = target.startRow + row - source.startRow; down <= target.endRow; down += height)
      for (
        let right = target.startColumn + column - source.startColumn;
        right <= target.endColumn;
        right += width
      )
        give(
          to,
          { row: down, column: right },
          formulaFor(formula, { row: down - row, column: right - column }),
        )
}

/** A filter hides rows by what is in them, and which ones is not looked at again here. */
function showFiltered({ settings, rows }: State): void {
  if (settings.isFiltering !== false) showUnder(settings.filter as Area | null, rows)
  settings.isFiltering = false
}
function showUnder(filter: Area | null | undefined, rows: State['rows']): void {
  for (const [row, line] of rows)
    if (filter && row > filter.startRow && row <= filter.endRow) delete line.hidden
}

/** A table has one filter, for all of its columns, and it is no filter of the sheet. */
function filterTable({ rows }: State, table: TableValue): void {
  const [area] = table.ranges
  if (table.isFiltering) showUnder(table.filter, rows)
  table.filter = { ...area, endRow: area.endRow - (table.totals ?? 0) }
  table.isFiltering = false
}

type Moving = {
  move: Move
  isOwn: boolean
  name: string
  countsFrom?: number
}
const FORMULAS = new Set(['formulas', 'limits', 'columnFormulas', 'formula', 'titles'])
function inFormula(text: string, change: (formula: string) => string, key: string): string {
  if (key === 'target' && text.startsWith('#')) return `#${change(text.slice(1))}`
  return FORMULAS.has(key) && text ? change(text) : text
}
function moved(value: unknown, moving: Moving, key = ''): unknown {
  const { move, isOwn, name } = moving
  const countsFrom = key === 'limits' ? NOWHERE : moving.countsFrom
  if (typeof value === 'string')
    return inFormula(
      value,
      (formula) => formulaAfter(formula, move, isOwn, name, countsFrom).formula,
      key,
    )
  if (Array.isArray(value)) {
    if (key !== 'ranges') return value.map((each) => moved(each, moving, key))
    const kept = value.map((each) => moved(each, moving, key)).filter((each) => each !== null)
    return kept.length ? kept : null
  }
  if (typeof value !== 'object' || value === null) return value
  if (isOwn) {
    if ('startRow' in value) return areaAfter(value as Area, move) ?? null
    if ('fromRow' in value) {
      const { fromRow, fromColumn } = value as { fromRow: number; fromColumn: number }
      const at = (index: number) => indexAfter(index, move) ?? move.start
      return move.axis === 'row'
        ? { fromRow: at(fromRow), fromColumn }
        : { fromRow, fromColumn: at(fromColumn) }
    }
    if ('row' in value) {
      const here = areaAfter(areaAt(value as unknown as Spot), move)
      if (!here) return null
      value = { ...value, row: here.startRow, column: here.startColumn }
    }
  }
  const entries: [string, unknown][] = []
  for (const [name, each] of Object.entries(value as object)) {
    const next = name === 'on' ? each : moved(each, moving, name)
    if (next === null && each !== null) return null
    entries.push([name, next])
  }
  return Object.fromEntries(entries)
}

const renamed = (value: unknown, change: (formula: string) => string, key = ''): unknown =>
  typeof value === 'string'
    ? inFormula(value, change, key)
    : Array.isArray(value)
      ? value.map((each) => renamed(each, change, key))
      : value

/** GenOffice writes a heading for a column that comes into a table. */
function columnsAfter<T>(
  columns: readonly (T | undefined)[],
  from: number,
  { start, delta }: Move,
) {
  const at = start - from
  if (delta < 0) return columns.filter((_, index) => index < at || index >= at - delta)
  return at > 0 && at < columns.length
    ? columns.toSpliced(at, 0, ...Array.from<undefined>({ length: delta }))
    : [...columns]
}

const headingOf = (value: Scalar) =>
  typeof value === 'boolean' ? String(value).toUpperCase() : String(value ?? '')
/** Excel takes an empty heading and one that another column has for another text. */
function isHeadingFor(value: Scalar, heading: string, all: readonly string[]): boolean {
  const meant = headingOf(value)
  if (meant === heading) return true
  if (meant === '') return heading !== ''
  return (
    heading.startsWith(meant) &&
    /^\d+$/.test(heading.slice(meant.length)) &&
    all.some((each) => each.toLowerCase() === meant.toLowerCase())
  )
}

type TableValue = {
  ranges: readonly [Area]
  name?: string
  columns: (string | undefined)[]
  looks?: (string | undefined)[]
  names?: Map<number, string>
  columnFormulas?: string[]
  filter?: Area
  isFiltering?: boolean
  totals?: number
  hasHeadings: boolean
}
function offsetsOfFirstRow({ ranges, hasHeadings }: TableValue, move: Move) {
  const firstIn = (area: Area) => area.startRow + (hasHeadings ? 1 : 0)
  const [first, area] = [firstIn(ranges[0]), areaAfter(ranges[0], move)]
  const staying = indexAfter(first, move) === undefined ? move.start - move.delta : first
  return { before: staying - first, after: area ? firstIn(area) - indexAfter(staying, move)! : 0 }
}
const offsetBy = (table: TableValue, row: number) => {
  table.columnFormulas = table.columnFormulas?.map((each) => formulaFor(each, { row, column: 0 }))
}
const tablesOf = ({ items }: State) =>
  items.flatMap(({ kind, value }) => (kind === 'table' ? (value as unknown as TableValue) : []))

export class Expected {
  readonly states = new Map<Track, State>()
  names: Item[]

  constructor(
    { sheets, styles }: Book,
    contents: Contents,
    tracks: readonly Track[],
    contentOf: (part: string) => string | undefined,
  ) {
    for (const [at, sheet] of sheets.entries())
      this.states.set(tracks[at]!, stateOf(sheet, contents.sheets[at]!, styles, contentOf))
    this.names = namesIn(contents.names, tracks)
  }

  apply(op: Op, track: Track | undefined): void {
    const name = op.sheet as string
    if (/^(?:insert|delete)_(?:rows|cols)$/.test(op.op))
      return this.dropTables(track!, () => this.shift(moveOf(op), track!, name))
    if (COPIES.test(op.op)) {
      const source = [...this.states.keys()].find(({ now }) => now === op.sourceSheet) ?? track!
      return copyFormulas(this.states.get(source)!, this.states.get(track!)!, op)
    }
    switch (op.op) {
      case 'add_sheet':
        this.states.set(track!, emptyState())
        return
      case 'delete_sheet':
        this.names = this.names.filter(({ value }) => value.on !== track)
        this.dropTables(track!, () => void this.states.delete(track!))
        return
      case 'rename_sheet':
        return this.changeFormulas((formula) =>
          withSheets(formula, new Map([[name.toLowerCase(), op.name as string]])),
        )
      case 'add_defined_name':
        this.names = this.names.filter(({ value }) => !isNamed(value, op.name))
        this.names.push({ kind: 'name', value: { name: op.name, formula: op.ref }, isNew: true })
        return
      case 'delete_defined_name':
        this.names = this.names.filter(({ value }) => !isNamed(value, op.name))
        return
      case 'edit_chart':
        for (const state of this.states.values()) EFFECTS.edit_chart!(state, op)
        return
    }
    if (WRITES_NAMES.test(op.op))
      this.names = this.names.filter(
        ({ value }) => value.on !== track || !isOfExcel(value.name as string),
      )
    EFFECTS[op.op]?.(this.states.get(track!)!, op)
  }

  append(states: ReadonlyMap<Track, State>, names: readonly Item[]): void {
    for (const [track, state] of states) this.states.set(track, state)
    const known = this.names.filter(({ value }) => value.on === null)
    const isListed = ({ value }: Item) =>
      value.on === null &&
      OF_FUNCTION.test(value.name as string) &&
      known.some((each) => isNamed(each.value, value.name))
    this.names.push(...names.filter((each) => !isListed(each)))
  }

  /** GenOffice gives the tables of a copy new names, and points its formulas and charts at itself. */
  copy(from: Track, to: Track, tables: readonly TableContents[]): void {
    const state = structuredClone(this.states.get(from)!)
    this.states.set(to, {
      ...state,
      settings: { ...state.settings, hidden: false, veryHidden: undefined },
    })
    const names = new Map<string, string>()
    for (const [at, table] of tablesOf(state).entries()) {
      const name = tables[at]?.name
      if (name !== undefined) names.set(table.name!.toLowerCase(), name)
      table.name = name
    }
    const toItself = new Map([[from.now.toLowerCase(), to.now]])
    for (const item of state.items) {
      const isChart = item.kind === 'chart'
      if (isChart) delete item.value.chartPath
      item.value = changedFormulas(item.value, (formula) =>
        isChart ? withSheets(formula, toItself) : withTables(formula, names),
      )
    }
    for (const cell of state.cells.values())
      if (cell.formula) cell.formula = withTables(cell.formula, names)
  }

  write(track: Track, edits: readonly CellEdit[]): void {
    const state = this.states.get(track)!
    const { cells } = state
    const written = new Set<number>()
    for (const { row, column, writeValue, cell, style } of edits) {
      const at = { row, column }
      const old: ExpectedCell = cells.get(keyOf(at)) ?? { ...at, value: null }
      const content = writeValue && {
        value: cell.value,
        formula: cell.formula && plainFormula(cell.formula),
        firstFormula: undefined,
        rich: undefined,
        array: undefined,
        isEdited: true as const,
      }
      if (writeValue) written.add(keyOf(at))
      cells.set(keyOf(at), { ...old, ...content, patch: { ...old.patch, ...style } })
    }
    for (const cell of cells.values()) {
      if (cell.given === undefined) continue
      cell.formula = cell.given ?? undefined
      delete cell.given
    }
    for (const table of tablesOf(state).filter(({ hasHeadings }) => hasHeadings)) {
      const [{ startRow: row, startColumn }] = table.ranges
      for (const [at, name] of table.columns.entries())
        if (name !== undefined && written.has(keyOf({ row, column: startColumn + at }))) {
          table.columns[at] = undefined
          table.names = (table.names ?? new Map()).set(at, name)
        }
    }
  }

  get waitsForHeadings(): boolean {
    return [...this.states.values()].some((state) =>
      tablesOf(state).some(({ columns }) => columns.includes(undefined)),
    )
  }
  /** The names that the file has for columns with a new heading, when they fit it. */
  followHeadings(track: Track, tables: readonly TableContents[]): void {
    const state = this.states.get(track)!
    for (const table of tablesOf(state)) {
      if (!table.columns.includes(undefined)) continue
      const [{ startRow: row, startColumn }] = table.ranges
      const saved = tables.find(
        ({ range }) => range.startRow === row && range.startColumn === startColumn,
      )
      if (!saved || saved.columns.length !== table.columns.length) continue
      const names = new Map<string, string>()
      for (const [at, name] of table.columns.entries()) {
        if (name !== undefined) continue
        const [heading, spot] = [saved.columns[at]!, { row, column: startColumn + at }]
        const cell: ExpectedCell = state.cells.get(keyOf(spot)) ?? { ...spot, value: null }
        if (cell.formula || !isHeadingFor(cell.value, heading, saved.columns)) continue
        const isOther = typeof cell.value !== 'string' || cell.value !== heading
        state.cells.set(keyOf(spot), {
          ...cell,
          value: heading,
          rich: undefined,
          ...(isOther && { isEdited: true }),
        })
        table.columns[at] = heading
        const first = table.names?.get(at)
        if (first !== undefined) names.set(first.toLowerCase(), heading)
      }
      delete table.names
      if (names.size) this.changeFormulas((formula) => withColumns(formula, saved.name, names))
    }
  }

  /** A formula can not name a table or a column of one that a change of the sheet takes away. */
  private dropTables(track: Track, change: () => void): void {
    const columnsOf = () =>
      new Map(
        tablesOf(this.states.get(track) ?? emptyState()).map(({ name, columns, names }) => [
          name,
          columns.map((column, at) => (column ?? names?.get(at))?.toLowerCase()),
        ]),
      )
    const before = columnsOf()
    change()
    const after = columnsOf()
    for (const [name, columns] of before) {
      const left = after.get(name)
      const gone = columns.filter((column) => column !== undefined && !left?.includes(column))
      if (name === undefined || (left && !gone.length)) continue
      this.changeFormulas((formula) =>
        withoutTable(formula, name, left && new Set(gone as string[])),
      )
    }
  }

  private shift(move: Move, track: Track, name: string): void {
    for (const [each, state] of this.states) {
      const moving = { move, isOwn: each === track, name }
      const cells = new Map<number, ExpectedCell>()
      for (const cell of state.cells.values()) {
        const here = moving.isOwn ? areaAfter(areaAt(cell), move) : areaAt(cell)
        if (!here) continue
        const { startRow: row, startColumn: column } = here
        const isPlain = !cell.formula && !cell.given && !cell.array
        if (isPlain && row === cell.row && column === cell.column) {
          cells.set(keyOf(cell), cell)
          continue
        }
        const next = { ...cell, row, column }
        if (moving.isOwn && cell.array) next.array = areaAfter(cell.array, move)
        for (const key of ['formula', 'given'] as const)
          if (next[key]) next[key] = formulaAfter(next[key], move, moving.isOwn, name).formula
        cells.set(keyOf(next), next)
      }
      state.cells = cells
      const firstRows = new Map<string | undefined, number>()
      if (moving.isOwn) {
        for (const table of move.axis === 'row' ? tablesOf(state) : []) {
          const { before, after } = offsetsOfFirstRow(table, move)
          offsetBy(table, before)
          firstRows.set(table.name, after)
        }
        for (const table of move.axis === 'column' ? tablesOf(state) : [])
          for (const key of ['columns', 'looks'] as const)
            table[key] = columnsAfter(table[key] ?? [], table.ranges[0].startColumn, move)
        for (const { value } of state.items) for (const key of ['end', 'details']) delete value[key]
      }
      state.items = movedItems(state.items, moving)
      for (const table of tablesOf(state)) offsetBy(table, firstRows.get(table.name) ?? 0)
      if (!moving.isOwn) continue
      const [lines, most] =
        move.axis === 'row' ? (['rows', MOST_ROWS] as const) : (['columns', MOST_COLUMNS] as const)
      state[lines] = new Map(
        [...state[lines]].flatMap(([at, line]) => {
          const next = indexAfter(at, move)
          return next === undefined || next >= most ? [] : [[next, line] as const]
        }),
      )
      this.shiftSettings(state, moving)
    }
    this.names = movedItems(this.names, { move, isOwn: false, name })
  }

  private shiftSettings({ settings }: State, moving: Moving): void {
    const { axis } = moving.move
    settings.filter = moved(settings.filter, moving)
    if (axis === 'column') {
      delete settings.filteredColumns
      delete settings.filterCriteria
      if (moving.move.delta < 0) delete settings.isFiltering
    }
    for (const key of ['printArea', 'printTitles'])
      if (settings[key])
        settings[key] = formulaAfter(
          settings[key] as string,
          moving.move,
          true,
          moving.name,
        ).formula
    const breaks = axis === 'row' ? 'rowBreaks' : 'colBreaks'
    if (settings[breaks])
      settings[breaks] = (settings[breaks] as readonly number[]).flatMap(
        (line) => lineAfter(line, moving.move) || [],
      )
    for (const key of ['frozenRows', 'frozenColumns']) delete settings[key]
  }

  private changeFormulas(change: (formula: string) => string): void {
    for (const { cells, items, settings } of this.states.values()) {
      for (const key of ['printArea', 'printTitles'])
        if (settings[key]) settings[key] = change(settings[key] as string)
      for (const cell of cells.values())
        for (const key of ['formula', 'firstFormula', 'given'] as const)
          if (cell[key]) cell[key] = change(cell[key])
      for (const item of items) item.value = changedFormulas(item.value, change)
    }
    for (const item of this.names) item.value = changedFormulas(item.value, change)
  }
}

const WRITES_NAMES = /^(?:set_page_setup|(?:set|clear)_filter)/
/** Excel keeps the print area, the repeated rows and the filter of a sheet as names as well. */
export const isOfExcel = (name: string) => name.startsWith('_xlnm.')
const emptyState = (): State => ({
  cells: new Map(),
  looks: [],
  items: [],
  rows: new Map(),
  columns: new Map(),
  settings: { hidden: false },
})
const isNamed = ({ name }: Item['value'], other: unknown) =>
  String(name).toLowerCase() === String(other).toLowerCase()
export const namesIn = (names: readonly NameContents[], order: readonly Track[]): Item[] =>
  names.map(({ name, formula, sheet, rest }) => ({
    kind: 'name',
    value: { name, formula, on: sheet === undefined ? null : order[sheet], rest },
  }))
const COUNT_FROM_A_CELL = new Set<Kind>(['conditional format', 'validation', 'name'])
function countsFrom({ kind, value }: Item, { move, isOwn }: Moving): number | undefined {
  if (!COUNT_FROM_A_CELL.has(kind)) return
  const ranges = isOwn ? (value.ranges as readonly Area[]) : []
  const first = Math.min(
    ...ranges.map(({ startRow, startColumn }) => (move.axis === 'row' ? startRow : startColumn)),
  )
  return Number.isFinite(first) ? first : NOWHERE
}
const movedItems = (items: readonly Item[], moving: Moving): Item[] =>
  items.flatMap((item) => {
    const { kind, value } = item
    const from = { ...moving, countsFrom: countsFrom(item, moving) }
    const next = moved(value, from) as Item['value'] | null
    return next ? [{ kind, value: next }] : []
  })
export const changedFormulas = (value: Item['value'], change: (formula: string) => string) =>
  Object.fromEntries(Object.entries(value).map(([key, each]) => [key, renamed(each, change, key)]))
