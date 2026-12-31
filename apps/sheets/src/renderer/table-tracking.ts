/// Modified by clara-office: this file is not in GenOffice.
/**
 * Univer takes a table that moves by a column for one that loses its first column and gets
 * another one, so SUM(Stock[Count]) became the sum of the column beside it. It also counts all
 * the deleted rows or columns as those of the table, when only some of them were. And a column
 * that it doesn't know is for it the one on the left of the table. Sales_2024[Count] is no
 * reference for it, because of the `_`. And Sales[@Count] in a row without the table is for it the
 * cell in that row, where Excel gives #VALUE!.
 *
 * Univer keeps the cells in each parsed formula, too, as with defined names (defined-name-cache.ts).
 */
import { ICommandService } from '@univerjs/core'
import {
  ErrorType,
  ErrorValueObject,
  IFunctionService,
  ISuperTableService,
  LexerTreeBuilder,
  ReferenceNodeFactory,
  SetSuperTableMutation,
  type ISuperTable,
} from '@univerjs/engine-formula'
import { TableManager } from '@univerjs/sheets-table'

import { isSheetRemoved } from './edit-journal'
import { fileTableId } from './file-tables'
import { fileTablePlace, tableAddPlace, type Area, type PlaceNow } from './table-places'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

type Table = NonNullable<ReturnType<TableManager['getTableById']>>
type Cells = { range: Area; names: readonly string[] }

const NOWHERE = 100_000
const NO_CELLS: Area = { startRow: -2, endRow: -1, startColumn: NOWHERE, endColumn: NOWHERE }
class ColumnsByName extends Map<string, number> {
  override get(name: string): number {
    return super.get(name) ?? NOWHERE
  }
}

interface TableReferenceNode {
  readonly _tableReferenceObject: {
    readonly _isCurrentRowForRange: boolean
    readonly _tableData: ISuperTable
    getCurrentRow(): number
  }
  execute(): void
  setValue(value: ErrorValueObject): void
}
const isBesideDataRow = ({ _tableReferenceObject: reference }: TableReferenceNode) => {
  const row = reference.getCurrentRow()
  const { startRow, endRow } = reference._tableData.range
  return row > startRow && row <= endRow
}

const isSame = (one: Cells, other: Cells) =>
  one.range.startRow === other.range.startRow &&
  one.range.endRow === other.range.endRow &&
  one.range.startColumn === other.range.startColumn &&
  one.range.endColumn === other.range.endColumn &&
  other.names.every((name, at) => name === one.names[at])

const cellsOf = (table: Table): Cells => ({
  range: table.getRange(),
  names: table.getTableInfo().columns.map(({ displayName }) => displayName),
})

/// For Univer the first row of a table is its headings, and it knows no totals row.
function cellsAt(place: Exclude<PlaceNow, 'deleted'>): Cells {
  if (place === 'torn') return { range: NO_CELLS, names: [] }
  const { area, hasHeader, hasTotals, names } = place
  return {
    range: {
      ...area,
      startRow: area.startRow - Number(!hasHeader),
      endRow: area.endRow - Number(hasTotals),
    },
    names,
  }
}

export function installTableTracking(
  runtime: UniverRuntime,
  openWorkbook: { readonly current: LazyWorkbookState | null },
): { follow(sheetId: string): void; dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const commands = injector.get(ICommandService)
  const tables = injector.get(TableManager)
  const named = injector.get(ISuperTableService)
  const functions = injector.get(IFunctionService)
  const lexer = injector.get(LexerTreeBuilder)
  const { updateTableRange } = tables
  const { registerTable } = named
  const references = ReferenceNodeFactory.prototype as unknown as {
    _checkTokenIsTableReference(token: string): boolean
    _getTableReferenceNode(...token: unknown[]): TableReferenceNode | undefined
  }
  const { _checkTokenIsTableReference: isReference, _getTableReferenceNode: referenceNode } =
    references

  references._checkTokenIsTableReference = function (token) {
    return isReference.call(
      this,
      token.replace(/^[^[]*/, (name) => name.replace(/[_.]/g, 'x')),
    )
  }
  references._getTableReferenceNode = function (...token) {
    const node = referenceNode.apply(this, token)
    if (node?._tableReferenceObject._isCurrentRowForRange) {
      const { execute } = node
      node.execute = () => {
        execute.call(node)
        if (!isBesideDataRow(node)) node.setValue(ErrorValueObject.create(ErrorType.VALUE))
      }
    }
    return node
  }
  named.registerTable = (unitId, name, table) =>
    registerTable.call(named, unitId, name, {
      ...table,
      titleMap: new ColumnsByName(table.titleMap),
    })

  const setCells = (unitId: string, table: Table, { range, names }: Cells) => {
    const { columns } = table.getTableInfo()
    const oldRange = table.getRange()
    table.setRange(range)
    if (names.length > 0)
      table.setColumns(
        names.map(
          (displayName) =>
            columns.find((column) => column.displayName === displayName) ?? {
              ...columns[0]!,
              id: `${table.getId()}-${crypto.randomUUID()}`,
              displayName,
            },
        ),
      )
    const { _tableRangeChanged$: changes } = tables as unknown as {
      _tableRangeChanged$: { next(change: object): void }
    }
    changes.next({
      unitId,
      subUnitId: table.getSubunitId(),
      tableId: table.getId(),
      range,
      oldRange,
    })
  }

  const setPlace = (
    unitId: string,
    sheetId: string,
    name: string,
    inUniver: Table | undefined,
    now: PlaceNow,
  ) => {
    if (now === 'deleted') return
    const cells = cellsAt(now)
    if (inUniver && now !== 'torn' && !isSame(cellsOf(inUniver), cells))
      setCells(unitId, inUniver, cells)
    const forFormulas = named.getTableMap(unitId)?.get(name)
    if (
      forFormulas?.sheetId === sheetId &&
      isSame({ range: forFormulas.range as Area, names: [...forFormulas.titleMap.keys()] }, cells)
    )
      return
    const reference: ISuperTable = {
      sheetId,
      range: cells.range,
      titleMap: new Map(cells.names.map((column, at) => [column, at])),
    }
    void commands.executeCommand(SetSuperTableMutation.id, { unitId, tableName: name, reference })
  }

  type FileTable = { sheetId: string; index: number; nameInUniver?: string }
  const known = new WeakMap<LazyWorkbookState, Map<string, FileTable>>()
  const fileTables = (state: LazyWorkbookState): Map<string, FileTable> => {
    let byId = known.get(state)
    if (!byId) {
      byId = new Map()
      for (const { id: sheetId, tables: ofSheet } of state.file.sheets)
        for (const index of ofSheet.keys())
          byId.set(fileTableId(sheetId, index), { sheetId, index })
      known.set(state, byId)
    }
    return byId
  }
  const ofSession = ({ editJournal }: LazyWorkbookState, table: Table) =>
    editJournal.tableAdds.find(
      ({ sheetId, name }) => sheetId === table.getSubunitId() && name === table.getDisplayName(),
    )

  const place = (state: LazyWorkbookState, unitId: string, tableId: string): boolean => {
    const { file, editJournal } = state
    const inUniver = tables.getTableById(unitId, tableId)
    const inFile = fileTables(state).get(tableId)
    if (!inFile) {
      const add = inUniver && ofSession(state, inUniver)
      if (!add) return false
      setPlace(unitId, add.sheetId, add.name, inUniver, tableAddPlace(editJournal, add))
      return true
    }
    const { sheetId, index } = inFile
    if (inUniver) inFile.nameInUniver = inUniver.getDisplayName()
    const { nameInUniver: name } = inFile
    const isTaken = () =>
      editJournal.tableAdds.some((add) => add.name === name) ||
      [...fileTables(state)].some(
        ([id, other]) => other.nameInUniver === name && tables.getTableById(unitId, id),
      )
    if (name === undefined || isSheetRemoved(editJournal, sheetId) || (!inUniver && isTaken()))
      return true
    const table = file.sheets.find(({ id }) => id === sheetId)!.tables[index]!
    setPlace(unitId, sheetId, name, inUniver, fileTablePlace(editJournal, sheetId, table))
    return true
  }

  const forgetParsed = () => {
    functions.deleteFormulaAstCacheKey('')
    lexer.dispose()
  }
  let isPlacing = false
  let isOutdated = false
  const placing = (step: (state: LazyWorkbookState) => void) => {
    const state = openWorkbook.current
    if (isPlacing || !state) return
    isPlacing = true
    try {
      step(state)
    } finally {
      isPlacing = false
      if (isOutdated) forgetParsed()
      isOutdated = false
    }
  }

  const idsWhere = (
    state: LazyWorkbookState,
    unitId: string,
    isWanted: (sheetId: string, name: string | undefined) => boolean,
  ): string[] => [
    ...[...fileTables(state)]
      .filter(([, { sheetId, nameInUniver }]) => isWanted(sheetId, nameInUniver))
      .map(([id]) => id),
    ...state.editJournal.tableAdds
      .filter(({ sheetId, name }) => isWanted(sheetId, name))
      .flatMap(({ sheetId, name }) =>
        tables
          .getTablesInfoBySubunitId(unitId, sheetId)
          .filter((table) => table.name === name)
          .map(({ id }) => id),
      ),
  ]
  const follow = (sheetId: string) => {
    const unitId = runtime.univerAPI.getActiveWorkbook()?.getId()
    if (unitId === undefined) return
    placing((state) => {
      for (const id of idsWhere(state, unitId, (sheet) => sheet === sheetId))
        place(state, unitId, id)
    })
  }

  const updatePlace = ({ unitId, tableId }: { unitId: string; tableId: string }): boolean => {
    let isTracked = false
    placing((state) => {
      isTracked = place(state, unitId, tableId)
    })
    return isTracked
  }
  /// A copied sheet has tables with the same names, and Univer uses a name for the last one.
  const updateNamed = ({ unitId, tableName }: { unitId: string; tableName: string }) =>
    placing((state) => {
      for (const id of idsWhere(state, unitId, (_, name) => name === tableName))
        place(state, unitId, id)
    })

  tables.updateTableRange = (unitId, tableId, { newRange }) => {
    const table = tables.getTableById(unitId, tableId)
    if (table && !updatePlace({ unitId, tableId }))
      setCells(unitId, table, { range: newRange, names: cellsOf(table).names })
  }

  const subscriptions = [
    named.update$.subscribe(() => {
      if (isPlacing) isOutdated = true
      else forgetParsed()
    }),
    tables.tableAdd$.subscribe((table) => {
      updatePlace(table)
      updateNamed(table)
    }),
    tables.tableRangeChanged$.subscribe(({ unitId, tableId }) => {
      const tableName = tables.getTableById(unitId, tableId)?.getDisplayName()
      if (!updatePlace({ unitId, tableId }) && tableName) updateNamed({ unitId, tableName })
    }),
    tables.tableNameChanged$.subscribe(updatePlace),
    tables.tableDelete$.subscribe(updateNamed),
  ]
  return {
    follow,
    dispose: () => {
      for (const subscription of subscriptions) subscription.unsubscribe()
      tables.updateTableRange = updateTableRange
      named.registerTable = registerTable
      Object.assign(references, {
        _checkTokenIsTableReference: isReference,
        _getTableReferenceNode: referenceNode,
      })
    },
  }
}
