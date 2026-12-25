import {
  LocalUndoRedoService,
  ObjectMatrix,
  type ICellData,
  type ICommandService,
  type IMutationInfo,
  type IObjectMatrixPrimitiveType,
  type Nullable,
} from '@univerjs/core'
import { SetRangeValuesMutation, type ISetRangeValuesMutationParams } from '@univerjs/sheets'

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

/**
 * The grid of a workbook over 50,000 cells holds results without their formulas, so an undo writes
 * the old result as if it had been typed, and the save replaces the formula with it. Here an undo
 * gives a cell back the record it had before the edit. A cell without one is left as the file has it.
 *
 * Once a save has written the edit, leaving the cell alone would leave the edit in the file. From
 * then on the undo records the formula itself. It travels on the cell, because GenOffice copies the
 * undo steps into the workbook it opens after a save.
 */
interface Before {
  journal: Journal
  record: CellRecord | undefined
  formula: string | undefined
}
type Cell = Nullable<ICellData & { formulaInFile?: string }>
type Cells = IObjectMatrixPrimitiveType<Cell>

const beforeWrite = new WeakMap<Cells, Map<string, Before>>()
const beforeEdit = new WeakMap<object, Before>()
const written = new WeakSet<Journal>()

const keyOf = (row: number, column: number) => `${row}:${column}`

function formulaInFile(state: OpenWorkbook, sheetId: string, row: number, column: number) {
  if (state.editJournal.structuralOps.get(sheetId)?.length) return undefined
  return (
    state.formulaText.get(sheetId)?.get(keyOf(row, column)) ??
    state.sharedFormulaGroups.get(sheetId)?.textAt(row, column)
  )
}

export function rememberRecordsBeforeEdits(
  commands: ICommandService,
  userEdits: () => OpenWorkbook | null,
) {
  return commands.beforeCommandExecuted(({ id, params }, options) => {
    if (id !== SetRangeValuesMutation.id || options?.fromFormula) return
    const state = userEdits()
    if (!state || state.formulaMode) return
    const { subUnitId, cellValue } = params as ISetRangeValuesMutationParams
    if (!cellValue) return
    const journal = state.editJournal
    const before = new Map<string, Before>()
    new ObjectMatrix(cellValue).forValue((row, column) => {
      const record = journal.cells.get(subUnitId)?.get(keyOf(row, column))
      const formula = record?.hasValue
        ? record.formula
        : formulaInFile(state, subUnitId, row, column)
      before.set(keyOf(row, column), { journal, record, formula })
    })
    beforeWrite.set(cellValue, before)
  })
}

const cellWrites = (mutations: IMutationInfo[]) =>
  mutations
    .filter(({ id }) => id === SetRangeValuesMutation.id)
    .map(({ params }) => params as ISetRangeValuesMutationParams)

const { pushUndoRedo } = LocalUndoRedoService.prototype
LocalUndoRedoService.prototype.pushUndoRedo = function (step) {
  const edits = cellWrites(step.redoMutations)
  for (const { subUnitId, cellValue } of cellWrites(step.undoMutations)) {
    const remembered = edits
      .filter((edit) => edit.subUnitId === subUnitId)
      .flatMap((edit) => (edit.cellValue && beforeWrite.get(edit.cellValue)) ?? [])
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

export function journalIsWritten(journal: Journal) {
  if ([...journal.cells.values()].some((records) => records.size > 0)) written.add(journal)
}

export function takeBackUndoneRecords(journal: Journal, sheetId: string, cellValue: unknown) {
  const records = journal.cells.get(sheetId)
  if (!records) return
  new ObjectMatrix(cellValue as Cells).forValue((row, column, cell) => {
    if (!cell) return
    const key = keyOf(row, column)
    const before = beforeEdit.get(cell)
    const undone = records.get(key)
    if (before?.journal === journal && !written.has(journal)) {
      if (before.record) records.set(key, before.record)
      else records.delete(key)
    } else if (cell.formulaInFile && undone) {
      const { rich: _, ...record } = undone
      records.set(key, { ...record, value: null, formula: cell.formulaInFile })
    }
  })
}
