import { FormulaDataModel } from '@univerjs/engine-formula'
import type { Injector } from '@univerjs/core'
import { parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import { resolveDuplicateSource } from '../../apps/sheets/src/renderer/edit-journal'
import {
  indexedFormulas,
  SharedFormulaLookup,
} from '../../apps/sheets/src/renderer/shared-formula-index'
import type { LazyWorkbookState } from '../../apps/sheets/src/renderer/univer-state'
import { fileRangeToScreenRanges } from '../../apps/sheets/src/renderer/view-transform'

type Bounds = ReturnType<typeof parseRange>
export interface ResultsOfFormula {
  formula: string
  bounds: Bounds
}
interface FormulaInFile extends ResultsOfFormula {
  row: number
  column: number
  result?: unknown
}

const READS_ANYTHING = '#REF!'
const LAST = Number.MAX_SAFE_INTEGER
const WHOLE_SHEET: Bounds = { startRow: 0, endRow: LAST, startColumn: 0, endColumn: LAST }

const onlyCell = (row: number, column: number): Bounds => ({
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
})

const inFile = new WeakMap<LazyWorkbookState, ReadonlyMap<string, FormulaInFile[]>>()

async function readFormulas(sessionId: string, sheetId: string): Promise<FormulaInFile[] | null> {
  const found = await window.desktopApi.readWorkbookFormulas({ sessionId, sheetId })
  if (found.truncated)
    return [{ formula: READS_ANYTHING, bounds: WHOLE_SHEET, row: LAST, column: LAST }]
  if (!found.indexingComplete) return null
  const cells = new Map(found.cells.map((cell) => [`${cell.row}:${cell.column}`, cell]))
  const shared = new SharedFormulaLookup(found.sharedGroups)
  return indexedFormulas(found.cells, shared).map(({ row, column, formula }) => {
    const { arrayRef, value: result } = cells.get(`${row}:${column}`) ?? {}
    const bounds = arrayRef ? parseRange(arrayRef.replaceAll('$', '')) : onlyCell(row, column)
    return { formula, bounds, row, column, result }
  })
}

export async function loadFormulasInFile(state: LazyWorkbookState): Promise<void> {
  if (inFile.has(state)) return
  const sheets = new Map<string, FormulaInFile[]>()
  for (const { id } of state.file.sheets) {
    const formulas = await readFormulas(state.file.sessionId, id)
    if (!formulas) return
    sheets.set(id, formulas)
  }
  inFile.set(state, sheets)
}
export const areFormulasInFileLoaded = (state: LazyWorkbookState): boolean => inFile.has(state)

/**
 * GenOffice shows the stored result of an array formula, a table reference, a defined name or a function
 * that Univer lacks as a plain value, and those of a large workbook too.
 */
export function resultsInFile(state: LazyWorkbookState, sheetId: string): ResultsOfFormula[] {
  const { editJournal: journal } = state
  const { renamed, removed } = journal.sheets
  const isMoved =
    renamed.size > 0 ||
    removed.size > 0 ||
    [...journal.structuralOps.values()].some((ops) => ops.length > 0)
  const source = resolveDuplicateSource(journal, sheetId)
  const formulas = (source !== undefined && inFile.get(state)?.get(source)) || []
  const ops = journal.structuralOps.get(sheetId) ?? []
  const edited = journal.cells.get(sheetId)
  const placesOf = (bounds: Bounds) =>
    ops.length > 0 ? fileRangeToScreenRanges(ops, bounds) : [bounds]
  return formulas.flatMap(({ formula, bounds, row, column, result }) => {
    const [cell] = placesOf(onlyCell(row, column))
    const edit = cell && edited?.get(`${cell.startRow}:${cell.startColumn}`)
    const isOverwritten = edit?.hasValue && edit.value !== result
    if (isOverwritten) return []
    return placesOf(bounds).map((place) => ({
      formula: isMoved ? READS_ANYTHING : formula,
      bounds: place,
    }))
  })
}

export function resultsBesideTheirFormula(
  injector: Injector,
  workbookId: string,
  sheetId: string,
  formulaAt: (row: number, column: number) => string,
): ResultsOfFormula[] {
  const ranges = injector.get(FormulaDataModel).getArrayFormulaRange()?.[workbookId]?.[sheetId]
  return Object.entries(ranges ?? {}).flatMap(([row, columns]) =>
    Object.entries(columns ?? {}).flatMap(([column, bounds]) =>
      bounds ? [{ formula: formulaAt(Number(row), Number(column)), bounds }] : [],
    ),
  )
}
