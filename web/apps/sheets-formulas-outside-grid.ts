import { FormulaDataModel } from '@univerjs/engine-formula'
import type { Injector } from '@univerjs/core'
import { parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import { COORDINATE_SHIFTING_OPS } from '../../apps/sheets/src/renderer/formula-cached-fallback'
import { resolveDuplicateSource } from '../../apps/sheets/src/renderer/edit-journal'
import {
  indexedFormulas,
  SharedFormulaLookup,
} from '../../apps/sheets/src/renderer/shared-formula-index'
import type { LazyWorkbookState } from '../../apps/sheets/src/renderer/univer-state'
import { fileRangeToScreenRanges } from '../../apps/sheets/src/renderer/view-transform'
import { boundsOf } from './sheets-hidden-cells'

type Bounds = ReturnType<typeof parseRange>
export interface ResultsOfFormula {
  formula: string
  bounds: Bounds
}

const READS_ANYTHING = '#REF!'
const MOST_SHARED_FORMULAS = 100_000
const LAST = Number.MAX_SAFE_INTEGER
const WHOLE_SHEET: Bounds = { startRow: 0, endRow: LAST, startColumn: 0, endColumn: LAST }

const onlyCell = (row: number, column: number): Bounds => ({
  startRow: row,
  endRow: row,
  startColumn: column,
  endColumn: column,
})

const inFile = new WeakMap<LazyWorkbookState, ReadonlyMap<string, ResultsOfFormula[]>>()

async function readFormulas(
  sessionId: string,
  sheetId: string,
): Promise<ResultsOfFormula[] | null> {
  const found = await window.desktopApi.readWorkbookFormulas({ sessionId, sheetId })
  if (found.truncated) return [{ formula: READS_ANYTHING, bounds: WHOLE_SHEET }]
  if (!found.indexingComplete) return null
  const arrays = new Map(found.cells.map((cell) => [`${cell.row}:${cell.column}`, cell.arrayRef]))
  const shared = new SharedFormulaLookup(found.sharedGroups)
  const isEachTooMany = shared.followerCount > MOST_SHARED_FORMULAS
  const formulas = indexedFormulas(found.cells, isEachTooMany ? undefined : shared)
  const results = formulas.map(({ row, column, formula }) => {
    const array = arrays.get(`${row}:${column}`)
    return { formula, bounds: array ? boundsOf(array) : onlyCell(row, column) }
  })
  const unread = (isEachTooMany ? shared.groups : []).flatMap(({ range, cells }) => [
    ...(range ? [range] : []),
    ...(cells ?? []).map(([row, column]) => onlyCell(row, column)),
  ])
  return [...results, ...unread.map((bounds) => ({ formula: READS_ANYTHING, bounds }))]
}

const loading = new WeakMap<LazyWorkbookState, Promise<void>>()

export async function loadFormulasInFile(state: LazyWorkbookState): Promise<void> {
  if (inFile.has(state)) return
  const load = loading.get(state) ?? readAllFormulas(state).finally(() => loading.delete(state))
  loading.set(state, load)
  await load
}

async function readAllFormulas(state: LazyWorkbookState): Promise<void> {
  const sheets = new Map<string, ResultsOfFormula[]>()
  for (const { id } of state.file.sheets) {
    const formulas = await readFormulas(state.file.sessionId, id)
    if (!formulas) return
    sheets.set(id, formulas)
  }
  inFile.set(state, sheets)
}
export const areFormulasInFileLoaded = (state: LazyWorkbookState): boolean => inFile.has(state)

/**
 * GenOffice shows the stored result of an array formula, a table reference, a function that Univer lacks
 * or a name that it cannot resolve as a plain value, and those of a large workbook too.
 */
export function resultsInFile(state: LazyWorkbookState, sheetId: string): ResultsOfFormula[] {
  const { editJournal: journal } = state
  const { renamed, removed } = journal.sheets
  const isMoved =
    renamed.size > 0 ||
    removed.size > 0 ||
    [...journal.structuralOps.values()].some((ops) =>
      ops.some(({ kind }) => COORDINATE_SHIFTING_OPS.has(kind)),
    )
  const source = resolveDuplicateSource(journal, sheetId)
  const formulas = (source !== undefined && inFile.get(state)?.get(source)) || []
  const ops = journal.structuralOps.get(sheetId) ?? []
  if (!isMoved) return formulas
  return formulas.flatMap(({ bounds }) =>
    fileRangeToScreenRanges(ops, bounds).map((place) => ({
      formula: READS_ANYTHING,
      bounds: place,
    })),
  )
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
      bounds ? [{ formula: formulaAt(Number(row), Number(column)) || READS_ANYTHING, bounds }] : [],
    ),
  )
}
