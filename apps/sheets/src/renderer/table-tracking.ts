/// Modified by clara-office: this file is not in GenOffice.
/**
 * Univer takes a table that moves by a column for one that loses its first column and gets
 * another one, so SUM(Stock[Count]) became the sum of the column beside it. It also counts all
 * the deleted rows or columns as those of the table, when only some of them were. And a column
 * that it doesn't know is for it the one on the left of the table. Sales_2024[Count] is no
 * reference for it, because of the `_`.
 *
 * Univer keeps the cells in each parsed formula, too, as with defined names (defined-name-cache.ts).
 */
import { shiftCellArea, StructuralShiftError } from '@genoffice/xlsx-gateway/gateway/xlsx-structure'
import { ICommandService } from '@univerjs/core'
import {
  IFunctionService,
  ISuperTableService,
  LexerTreeBuilder,
  ReferenceNodeFactory,
  SetSuperTableMutation,
  type ISuperTable,
} from '@univerjs/engine-formula'
import { TableManager } from '@univerjs/sheets-table'

import { MOVE_ROWS_MUTATION, ROW_COLUMN_MUTATIONS } from './app-constants'
import { tableEditFor } from './edit-journal'
import { fileTableId } from './file-tables'
import { originalFileTableName } from './table-design'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

type Table = NonNullable<ReturnType<TableManager['getTableById']>>
type Area = Parameters<typeof shiftCellArea>[0]
type Operations = Parameters<typeof shiftCellArea>[1]
type NotNamedYet = undefined
type Names = readonly (string | NotNamedYet)[]
type Place = { area: Area; names: Names }
type Start = { operations: number; headerRows: number; totalsRows: number; names: Names }

const NOWHERE = 100_000
const TORN: Place = {
  area: { startRow: -2, endRow: -1, startColumn: NOWHERE, endColumn: NOWHERE },
  names: [],
}
class ColumnsByName extends Map<string, number> {
  override get(name: string): number {
    return super.get(name) ?? NOWHERE
  }
}

const isSameArea = (one: Area, other: Area) =>
  one.startRow === other.startRow &&
  one.endRow === other.endRow &&
  one.startColumn === other.startColumn &&
  one.endColumn === other.endColumn

const namesOf = (table: Table): Names =>
  table.getTableInfo().columns.map(({ displayName }) => displayName)

function withNewNames(names: Names): string[] {
  const taken = new Set(names)
  return names.map((name) => {
    if (name !== undefined) return name
    let number = 1
    while (taken.has(`Column${number}`)) number += 1
    taken.add(`Column${number}`)
    return `Column${number}`
  })
}

function placeAfter(
  range: Area,
  { headerRows, totalsRows, names }: Start,
  operations: Operations,
): Place | null {
  const columnMoves = operations.filter(({ kind }) => kind.endsWith('-cols'))
  try {
    const area = shiftCellArea(range, operations)
    if (!area) return null
    const isLeft = (startRow: number, rows: number) =>
      rows > 0 && shiftCellArea({ ...range, startRow, endRow: startRow + rows - 1 }, operations)
    const columns = Array.from<string | undefined>({
      length: area.endColumn - area.startColumn + 1,
    })
    names.forEach((name, at) => {
      const column = range.startColumn + at
      const now = shiftCellArea({ ...range, startColumn: column, endColumn: column }, columnMoves)
      if (now) columns[now.startColumn - area.startColumn] = name
    })
    const rowInPlaceOfHeader = area.startRow - 1
    return {
      area: {
        ...area,
        startRow: isLeft(range.startRow, headerRows) ? area.startRow : rowInPlaceOfHeader,
        endRow: isLeft(range.endRow - totalsRows + 1, totalsRows)
          ? area.endRow - totalsRows
          : area.endRow,
      },
      names: columns,
    }
  } catch (error) {
    // A move took some rows out of the table. The save refuses that.
    if (error instanceof StructuralShiftError) return TORN
    throw error
  }
}

export function installTableTracking(
  runtime: UniverRuntime,
  openWorkbook: { readonly current: LazyWorkbookState | null },
): { follow(): void; dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const tables = injector.get(TableManager)
  const named = injector.get(ISuperTableService)
  const functions = injector.get(IFunctionService)
  const lexer = injector.get(LexerTreeBuilder)
  const { updateTableRange, setTableByConfig } = tables
  const { registerTable } = named
  const references = ReferenceNodeFactory.prototype as unknown as {
    _checkTokenIsTableReference(token: string): boolean
  }
  const isReference = references._checkTokenIsTableReference

  references._checkTokenIsTableReference = function (token) {
    return isReference.call(
      this,
      token.replace(/^[^[]*/, (name) => name.replace(/[_.]/g, 'x')),
    )
  }
  named.registerTable = (unitId, name, table) =>
    registerTable.call(named, unitId, name, {
      ...table,
      titleMap: new ColumnsByName(table.titleMap),
    })

  let hasWrongColumns = false
  const setTable = (unitId: string, table: Table, newRange: Area, names: Names) => {
    const { columns } = table.getTableInfo()
    const present = withNewNames(names).map(
      (displayName) =>
        columns.find((column) => column.displayName === displayName) ?? {
          ...columns[0]!,
          id: `${table.getId()}-${crypto.randomUUID()}`,
          displayName,
        },
    )
    hasWrongColumns = true
    updateTableRange.call(tables, unitId, table.getId(), { newRange })
    table.setColumns(present)
    hasWrongColumns = false
    // Once more, without a change, for the formulas to get these columns.
    updateTableRange.call(tables, unitId, table.getId(), { newRange })
  }

  let isResize = false
  tables.setTableByConfig = (...change) => {
    isResize = true
    try {
      setTableByConfig.apply(tables, change)
    } finally {
      isResize = false
    }
  }
  tables.updateTableRange = (unitId, tableId, { newRange }) => {
    const table = tables.getTableById(unitId, tableId)
    if (!table) return
    const names = namesOf(table)
    const moved = newRange.startColumn - table.getRange().startColumn
    const width = newRange.endColumn - newRange.startColumn + 1
    setTable(
      unitId,
      table,
      newRange,
      isResize ? Array.from({ length: width }, (_, at) => names[at + moved]) : names,
    )
  }

  const startOfSize = new WeakMap<Area, Start>()
  const known = new WeakMap<LazyWorkbookState, Map<string, { name: string; names: Names }>>()

  const follow = () => {
    const state = openWorkbook.current
    const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
    if (hasWrongColumns || !state || unitId === undefined) return
    const inFile = known.get(state) ?? new Map<string, { name: string; names: Names }>()
    known.set(state, inFile)
    for (const { id: sheetId, tables: ofSheet } of state.file.sheets) {
      const operations = state.editJournal.structuralOps.get(sheetId) ?? []
      ofSheet.forEach((table, index) => {
        const tableId = fileTableId(sheetId, index)
        const inUniver = tables.getTableById(unitId, tableId)
        const before = inFile.get(tableId)
        if (!inUniver && !before) return
        const edit = tableEditFor(
          state.editJournal,
          sheetId,
          originalFileTableName(state, sheetId, index, table),
        )
        const present = inUniver ? namesOf(inUniver) : before!.names
        const start = startOfSize.get(table.range) ?? {
          operations: edit?.area ? operations.length : 0,
          headerRows: table.headerRowCount,
          totalsRows: table.totalsRowCount ?? 0,
          names: edit?.area ? present : (table.columns ?? present),
        }
        start.operations = Math.min(start.operations, operations.length)
        startOfSize.set(table.range, start)
        const place = placeAfter(table.range, start, operations.slice(start.operations))
        const name = inUniver?.getDisplayName() ?? before!.name
        inFile.set(tableId, { name, names: place?.names ?? present })
        if (!place) return
        const isInPlace = (area: Area, names: Names) =>
          isSameArea(area, place.area) &&
          place.names.every((name, at) => name === undefined || name === names[at])
        if (inUniver && place !== TORN && !isInPlace(inUniver.getRange(), present))
          setTable(unitId, inUniver, place.area, place.names)
        const isOfAnother =
          !inUniver && tables.getTableList(unitId).some((other) => other.name === name)
        const forFormulas = named.getTableMap(unitId)?.get(name)
        const isKnown =
          forFormulas && isInPlace(forFormulas.range as Area, [...forFormulas.titleMap.keys()])
        if (!isOfAnother && !isKnown) {
          const reference: ISuperTable = {
            sheetId,
            range: place.area,
            titleMap: new Map(withNewNames(place.names).map((name, at) => [name, at])),
          }
          void commands.executeCommand(SetSuperTableMutation.id, {
            unitId,
            tableName: name,
            reference,
          })
        }
      })
    }
  }

  const subscriptions = [
    named.update$.subscribe(() => {
      functions.deleteFormulaAstCacheKey('')
      lexer.dispose()
    }),
    tables.tableAdd$.subscribe(follow),
    tables.tableRangeChanged$.subscribe(follow),
    tables.tableDelete$.subscribe(follow),
  ]
  const startNewSizes = commands.beforeCommandExecuted(({ id }) => {
    if (id in ROW_COLUMN_MUTATIONS || id === MOVE_ROWS_MUTATION) follow()
  })
  return {
    follow,
    dispose: () => {
      for (const subscription of subscriptions) subscription.unsubscribe()
      startNewSizes.dispose()
      Object.assign(tables, { updateTableRange, setTableByConfig })
      named.registerTable = registerTable
      references._checkTokenIsTableReference = isReference
    },
  }
}
