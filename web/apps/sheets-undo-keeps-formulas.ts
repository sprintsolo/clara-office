import {
  LocalUndoRedoService,
  ObjectMatrix,
  Range,
  type ICellData,
  type ICommandService,
  type IObjectMatrixPrimitiveType,
  type IRange,
  type Nullable,
} from '@univerjs/core'
import {
  RemoveColMutation,
  RemoveRowMutation,
  SetRangeValuesMutation,
  type ISetRangeValuesMutationParams,
} from '@univerjs/sheets'

interface CellRecord {
  readonly hasValue: boolean
  readonly value?: unknown
  readonly formula?: string
  readonly rich?: unknown
}
export interface Journal {
  readonly cells: Map<string, Map<string, CellRecord>>
  readonly structuralOps: ReadonlyMap<string, readonly unknown[]>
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

interface Before {
  journal: Journal
  shifts: number
  record: CellRecord | undefined
  formula: string | undefined
}
/** GenOffice carries undo steps over the reopen after a save as copies, so only the data on a cell survives. */
type Cell = Nullable<ICellData & { formulaInFile?: string }>
type Cells = IObjectMatrixPrimitiveType<Cell>

/**
 * GenOffice can leave the formulas of a workbook over 50,000 cells out of the grid. Univer's undo then
 * writes back the result alone, and GenOffice saves it as a typed value in the place of the formula.
 */
const beforeMutation = new WeakMap<object, Map<string, Before>>()
const beforeEdit = new WeakMap<object, Before>()
/** GenOffice carries over records changed during a save, but not removed ones. */
const savesStarted = new WeakSet<Journal>()

const keyOf = (row: number, column: number) => `${row}:${column}`
const shiftsOf = (journal: Journal, sheetId: string) =>
  journal.structuralOps.get(sheetId)?.length ?? 0

function formulaInFile(state: OpenWorkbook, sheetId: string, row: number, column: number) {
  if (shiftsOf(state.editJournal, sheetId) > 0) return undefined
  const formula =
    state.formulaText.get(sheetId)?.get(keyOf(row, column)) ??
    state.sharedFormulaGroups.get(sheetId)?.textAt(row, column)
  return formula && `=${formula.replace(/^=/, '')}`
}

const REMOVALS: string[] = [RemoveRowMutation.id, RemoveColMutation.id]

/** The part of a mutation that is the same object in the command and in its undo step. */
function changedCells({ id, params }: { id: string; params?: object }) {
  const { subUnitId, cellValue, range } = (params ?? {}) as Partial<
    ISetRangeValuesMutationParams & { range: IRange }
  >
  const cells =
    id === SetRangeValuesMutation.id ? cellValue : REMOVALS.includes(id) ? range : undefined
  return subUnitId && cells ? { sheetId: subUnitId, cells } : undefined
}

function forEachCell(cells: Cells | IRange, visit: (row: number, column: number) => void) {
  if ('startRow' in cells) Range.foreach(cells as IRange, visit)
  else new ObjectMatrix(cells).forValue((row, column) => visit(row, column))
}

export function rememberRecordsBeforeEdits(
  commands: ICommandService,
  userEdits: () => OpenWorkbook | null,
) {
  return commands.beforeCommandExecuted((command, options) => {
    const change = options?.fromFormula ? undefined : changedCells(command)
    const state = change && userEdits()
    if (!change || !state || state.formulaMode) return
    const { sheetId, cells } = change
    const journal = state.editJournal
    const shifts = shiftsOf(journal, sheetId)
    const before = new Map<string, Before>()
    forEachCell(cells, (row, column) => {
      const record = journal.cells.get(sheetId)?.get(keyOf(row, column))
      const formula = record?.hasValue ? record.formula : formulaInFile(state, sheetId, row, column)
      before.set(keyOf(row, column), { journal, shifts, record, formula })
    })
    beforeMutation.set(cells, before)
  })
}

const { pushUndoRedo } = LocalUndoRedoService.prototype
LocalUndoRedoService.prototype.pushUndoRedo = function (step) {
  const edits = step.redoMutations.flatMap((mutation) => changedCells(mutation) ?? [])
  for (const { id, params } of step.undoMutations) {
    if (id !== SetRangeValuesMutation.id) continue
    const { subUnitId, cellValue } = params as ISetRangeValuesMutationParams
    const remembered = edits
      .filter(({ sheetId }) => sheetId === subUnitId)
      .flatMap(({ cells }) => beforeMutation.get(cells) ?? [])
    new ObjectMatrix<Cell>(cellValue).forValue((row, column, cell) => {
      const key = keyOf(row, column)
      const before = remembered.find((cells) => cells.has(key))?.get(key)
      if (!cell || !before) return
      beforeEdit.set(cell, before)
      if (before.formula && !cell.f) cell.formulaInFile = before.formula
    })
  }
  return pushUndoRedo.call(this, step)
}

export function markSaveStarted(journal: Journal) {
  if ([...journal.cells.values()].some((records) => records.size > 0)) savesStarted.add(journal)
}

export function takeBackUndoneRecords(journal: Journal, sheetId: string, cellValue: unknown) {
  const records = journal.cells.get(sheetId)
  if (!records) return
  const fileHasCell = (before: Before) =>
    before.journal === journal &&
    before.shifts === shiftsOf(journal, sheetId) &&
    !savesStarted.has(journal)
  new ObjectMatrix(cellValue as Cells).forValue((row, column, cell) => {
    if (!cell) return
    const key = keyOf(row, column)
    const before = beforeEdit.get(cell)
    const undone = records.get(key)
    if (before && fileHasCell(before)) {
      if (before.record) records.set(key, before.record)
      else records.delete(key)
    } else if (cell.formulaInFile && undone) {
      const { rich: _, ...record } = undone
      records.set(key, { ...record, value: null, formula: cell.formulaInFile })
    }
  })
}
