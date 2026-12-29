import {
  LocalUndoRedoService,
  ObjectMatrix,
  Range,
  Rectangle,
  type ICellData,
  type ICommandService,
  type IObjectMatrixPrimitiveType,
  type IRange,
  type Nullable,
} from '@univerjs/core'
import {
  MoveRangeMutation,
  RemoveColMutation,
  RemoveRowMutation,
  SetRangeValuesMutation,
} from '@univerjs/sheets'

interface CellStyle {
  readonly protectionLocked?: boolean
  readonly protectionHidden?: boolean
}
interface CellRecord {
  readonly row: number
  readonly column: number
  readonly hasValue: boolean
  readonly value: unknown
  readonly formula?: string
  readonly rich?: unknown
  readonly style?: CellStyle
}
type Records = Map<string, CellRecord>
export interface Journal {
  readonly cells: Map<string, Records>
  readonly structuralOps: ReadonlyMap<string, readonly object[]>
  readonly bulkConstantFills: ReadonlyMap<string, readonly IRange[]>
  readonly sheets: { readonly renamed: { size: number }; readonly removed: { size: number } }
}
export interface OpenWorkbook {
  readonly formulaMode: boolean
  readonly editJournal: Journal
  readonly formulaText: ReadonlyMap<string, ReadonlyMap<string, string>>
  readonly sharedFormulaGroups: ReadonlyMap<
    string,
    { textAt(row: number, column: number): string | undefined }
  >
}
interface Grid {
  hasFormula(sheetId: string, row: number, column: number): boolean
}

interface Before {
  journal: Journal
  shifts: number
  record: CellRecord | undefined
  formula: string | undefined
}
/** GenOffice carries undo steps over the reopen after a save as copies, so only plain data survives. */
type Cell = Nullable<ICellData & { formulaInFile?: string }>
type Cells = IObjectMatrixPrimitiveType<Cell>
interface MovedCells {
  subUnitId: string
  value: Cells
  formulasInFile?: Record<string, string>
}
interface MutationParams {
  subUnitId?: string
  cellValue?: Cells
  range?: IRange
  from?: MovedCells
  to?: MovedCells
}
interface Mutation {
  id: string
  params?: object
}

/**
 * GenOffice can leave the formulas of a workbook over 50,000 cells out of the grid. Univer's undo then
 * writes back the result alone, and GenOffice saves it as a typed value in the place of the formula.
 */
const beforeMutation = new WeakMap<object, Map<string, Before>>()
const beforeEdit = new WeakMap<object, Before>()
const beforeMove = new WeakMap<MovedCells, Map<string, Before>>()
/** GenOffice carries over records changed during a save, but not removed ones. */
const savesStarted = new WeakSet<Journal>()

const keyOf = (row: number, column: number) => `${row}:${column}`

function shiftsIn({ structuralOps }: Journal) {
  return [...structuralOps.values()].flat().filter((op) => 'index' in op).length
}

function formulaTextInFile(state: OpenWorkbook, sheetId: string) {
  const { sheets, bulkConstantFills } = state.editJournal
  const outdated =
    shiftsIn(state.editJournal) > 0 || sheets.renamed.size > 0 || sheets.removed.size > 0
  const fills = bulkConstantFills.get(sheetId) ?? []
  return (row: number, column: number) => {
    const cell = { startRow: row, endRow: row, startColumn: column, endColumn: column }
    if (outdated || fills.some((fill) => Rectangle.contains(fill, cell))) return undefined
    const formula =
      state.formulaText.get(sheetId)?.get(keyOf(row, column)) ??
      state.sharedFormulaGroups.get(sheetId)?.textAt(row, column)
    return formula && `=${formula.replace(/^=/, '')}`
  }
}

const REMOVALS: string[] = [RemoveRowMutation.id, RemoveColMutation.id]
const movedBy = ({ id, params }: Mutation) => {
  const { from, to } = (params ?? {}) as MutationParams
  return id === MoveRangeMutation.id && from && to ? [from, to] : []
}
const writtenBy = ({ id, params }: Mutation) => {
  const { subUnitId, cellValue } = (params ?? {}) as MutationParams
  return id === SetRangeValuesMutation.id && subUnitId && cellValue
    ? [{ sheetId: subUnitId, cells: cellValue }]
    : []
}
const removedBy = ({ id, params }: Mutation) => {
  const { subUnitId, range } = (params ?? {}) as MutationParams
  return REMOVALS.includes(id) && subUnitId && range ? [{ sheetId: subUnitId, cells: range }] : []
}
const changedBy = (mutation: Mutation): { sheetId: string; cells: Cells | IRange }[] => [
  ...writtenBy(mutation),
  ...removedBy(mutation),
  ...movedBy(mutation).map(({ subUnitId, value }) => ({ sheetId: subUnitId, cells: value })),
]

function forEachCell(
  cells: Cells | IRange,
  visit: (row: number, column: number, cell?: Cell) => void,
) {
  if ('startRow' in cells) Range.foreach(cells as IRange, visit)
  else new ObjectMatrix<Cell>(cells).forValue((row, column, cell) => visit(row, column, cell))
}

/** GenOffice's saves ask for a recalculation on load, which reopens a large workbook with its formulas in the grid. */
function putFormulasInGrid(mutation: Mutation) {
  for (const { cells } of writtenBy(mutation)) {
    forEachCell(cells, (_row, _column, cell) => {
      if (cell?.formulaInFile) cell.f = cell.formulaInFile
    })
  }
  for (const { value, formulasInFile } of movedBy(mutation)) {
    forEachCell(value, (row, column, cell) => {
      const formula = formulasInFile?.[keyOf(row, column)]
      if (cell && formula) cell.f = formula
    })
  }
}

export function rememberRecordsBeforeEdits(
  commands: ICommandService,
  grid: Grid,
  userEdits: () => OpenWorkbook | null,
) {
  const remembering = commands.beforeCommandExecuted((mutation, options) => {
    const changes = options?.fromFormula ? [] : changedBy(mutation)
    const state = changes.length > 0 ? userEdits() : null
    if (!state) return
    if (state.formulaMode) return putFormulasInGrid(mutation)
    const journal = state.editJournal
    if (savesStarted.has(journal)) putFormulasInGrid(mutation)
    const shifts = shiftsIn(journal)
    for (const { sheetId, cells } of changes) {
      const formulaAt = formulaTextInFile(state, sheetId)
      const before = new Map<string, Before>()
      forEachCell(cells, (row, column, cell) => {
        const record = journal.cells.get(sheetId)?.get(keyOf(row, column))
        const formula = record?.hasValue ? record.formula : formulaAt(row, column)
        before.set(keyOf(row, column), { journal, shifts, record, formula })
        const replacesFormula = formula && cell && 'v' in cell && cell.f === undefined
        if (replacesFormula && !grid.hasFormula(sheetId, row, column)) cell.f = null
      })
      beforeMutation.set(cells, before)
    }
    if (movedBy(mutation).length > 0) takingBack ??= takeBackAfterGenOfficeRecords()
  })
  let takingBack: { dispose(): void } | undefined
  /** Command listeners run in the order they were added, and GenOffice adds its own after this module. */
  const takeBackAfterGenOfficeRecords = () =>
    commands.onCommandExecuted((mutation, options) => {
      const state = options?.fromFormula ? null : userEdits()
      if (state) takeBackMovedCells(state.editJournal, movedBy(mutation))
    })
  return {
    dispose() {
      remembering.dispose()
      takingBack?.dispose()
    },
  }
}

const { pushUndoRedo } = LocalUndoRedoService.prototype
LocalUndoRedoService.prototype.pushUndoRedo = function (step) {
  const edits = step.redoMutations.flatMap(changedBy)
  const rememberedIn = (sheet: string) => {
    const remembered = edits
      .filter(({ sheetId }) => sheetId === sheet)
      .flatMap(({ cells }) => beforeMutation.get(cells) ?? [])
    return (key: string) => remembered.find((cells) => cells.has(key))?.get(key)
  }
  for (const { sheetId, cells } of step.undoMutations.flatMap(writtenBy)) {
    const beforeAt = rememberedIn(sheetId)
    forEachCell(cells, (row, column, cell) => {
      const before = beforeAt(keyOf(row, column))
      if (!cell || !before) return
      beforeEdit.set(cell, before)
      if (before.formula && !cell.f) cell.formulaInFile = before.formula
    })
  }
  for (const moved of step.undoMutations.flatMap(movedBy)) {
    const beforeAt = rememberedIn(moved.subUnitId)
    const befores = new Map<string, Before>()
    const formulas: Record<string, string> = {}
    forEachCell(moved.value, (row, column, cell) => {
      const key = keyOf(row, column)
      const before = beforeAt(key)
      if (!before) return
      befores.set(key, before)
      if (before.formula && !cell?.f) formulas[key] = before.formula
    })
    beforeMove.set(moved, befores)
    moved.formulasInFile = formulas
  }
  return pushUndoRedo.call(this, step)
}

export function markSaveStarted(journal: Journal) {
  if ([...journal.cells.values()].some((records) => records.size > 0)) savesStarted.add(journal)
}

/** GenOffice records a cell's protection outside the undo step. */
function withProtectionOf(undone: CellRecord | undefined, record: CellRecord | undefined) {
  const { protectionLocked, protectionHidden } = undone?.style ?? {}
  if (!undone || (protectionLocked === undefined && protectionHidden === undefined)) return record
  const { row, column } = undone
  return {
    ...(record ?? { row, column, hasValue: false, value: null }),
    style: {
      ...record?.style,
      ...(protectionLocked === undefined ? {} : { protectionLocked }),
      ...(protectionHidden === undefined ? {} : { protectionHidden }),
    },
  }
}

function takeBack(journal: Journal, records: Records) {
  const shifts = shiftsIn(journal)
  return (key: string, before: Before | undefined, formula: string | undefined) => {
    const undone = records.get(key)
    const fileHasCell =
      before?.journal === journal && before.shifts === shifts && !savesStarted.has(journal)
    if (fileHasCell) {
      const record = withProtectionOf(undone, before.record)
      if (record) records.set(key, record)
      else records.delete(key)
    } else if (formula && undone) {
      const { rich: _, ...record } = undone
      records.set(key, { ...record, value: null, formula })
    }
  }
}

export function takeBackUndoneRecords(journal: Journal, sheetId: string, cellValue: unknown) {
  const records = journal.cells.get(sheetId)
  if (!records) return
  const takeBackCell = takeBack(journal, records)
  forEachCell(cellValue as Cells, (row, column, cell) => {
    if (cell) takeBackCell(keyOf(row, column), beforeEdit.get(cell), cell.formulaInFile)
  })
}

function takeBackMovedCells(journal: Journal, moves: MovedCells[]) {
  for (const moved of moves) {
    const records = journal.cells.get(moved.subUnitId)
    if (!records) continue
    const takeBackCell = takeBack(journal, records)
    forEachCell(moved.value, (row, column) => {
      const key = keyOf(row, column)
      takeBackCell(key, beforeMove.get(moved)?.get(key), moved.formulasInFile?.[key])
    })
  }
}
