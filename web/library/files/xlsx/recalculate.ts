import { parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import { spillsDynamicArray } from '@genoffice/xlsx-gateway/gateway/future-functions'
import { recalcBands, writeWorkbook } from '../../../../packages/cli/src/formats/xlsx'
import { readBook, type Area, type Book, type Cell, type Scalar } from './book'
import { cellsIn, Dependents, type Formula, type Located } from './dependents'
import { sameValue } from './check'
import { withEngine, Workspace } from './engine'
import { MOST_COLUMNS, MOST_ROWS } from './move'
import { packageOf } from './package'
import { areaAt, isWithin } from './places'

type Result = {
  sheet: string
  row: number
  column: number
  formatted: string
  number?: number
  boolean?: boolean
  isError?: boolean
  isFormula?: boolean
}
type Answer = {
  cells: Result[]
  stale?: Result[]
  staleUnrefreshed?: Result[]
  auditSkipped?: string
}
export type Calculated = Located & { value: Scalar | { error: string } }
export type Calculation = { calculated: Calculated[]; stale: Located[]; whyNot?: string }
/** What GenOffice's engine gives for a function that it does not have, and for what it cannot read. */
const NOT_CALCULATED = new Set(['#NAME?', '#ERROR!'])

const at = ({ sheet, row, column }: Located) => `${sheet}\0${row},${column}`

function formulasIn({ sheets }: Book): (Formula & Pick<Cell, 'value'> & { isArray: boolean })[] {
  return sheets.flatMap(({ name: sheet, cells }) =>
    cells.flatMap(({ row, column, formula, arrayRef, value }) => {
      if (formula === undefined) return []
      const area = arrayRef ? areaOfArray(arrayRef) : areaAt({ row, column })
      return { sheet, row, column, formula, value, area, isArray: arrayRef !== undefined }
    }),
  )
}
const areaOfArray = (reference: string) => parseRange(reference.replaceAll('$', ''))

const withEdge = ({ endRow, endColumn, ...start }: Area): Area => ({
  ...start,
  endRow: Math.min(endRow + 1, MOST_ROWS - 1),
  endColumn: Math.min(endColumn + 1, MOST_COLUMNS - 1),
})

async function resultsOf(path: string, formulas: readonly Formula[]) {
  const boxes = new Map<string, Area>()
  for (const { sheet, area } of formulas) {
    const box = boxes.get(sheet) ?? area
    boxes.set(sheet, {
      startRow: Math.min(box.startRow, area.startRow),
      endRow: Math.max(box.endRow, area.endRow),
      startColumn: Math.min(box.startColumn, area.startColumn),
      endColumn: Math.max(box.endColumn, area.endColumn),
    })
  }
  const reads = [...boxes].flatMap(([sheet, box]) =>
    recalcBands(withEdge(box)).map((range) => ({ sheet, range })),
  )
  return withEngine(async (engine) => {
    const results = new Map<string, Result>()
    let audit: Answer | undefined
    for (const read of reads) {
      const answer = (await engine.recalcCells({
        path,
        edits: [],
        reads: [read],
        reportStale: !audit,
      })) as Answer
      audit ??= answer
      for (const cell of answer.cells) results.set(at(cell), cell)
    }
    const keys = (cells: readonly Result[] | undefined) => new Set((cells ?? []).map(at))
    return {
      results,
      differ: keys([...(audit?.stale ?? []), ...(audit?.staleUnrefreshed ?? [])]),
      isSkipped: audit?.auditSkipped !== undefined,
    }
  })
}

export const shownBy = (value: Calculated['value']): Scalar =>
  typeof value === 'object' && value ? value.error : value
const valueOf = ({ isError, boolean, number, formatted }: Result): Calculated['value'] =>
  isError ? { error: formatted } : (boolean ?? number ?? (formatted === '' ? null : formatted))

/**
 * Calculates the formulas that depend on the edits. A result that is an error is the workbook's
 * own unless the engine already had an error there, `erredBefore`, where the file had a value.
 */
export async function calculate(
  path: string,
  book: Book,
  edited: readonly Located[],
  mayDiffer: (formula: Formula, isByText: boolean) => boolean,
  isResized: (formula: Formula) => boolean,
  isRedefined: (name: string) => boolean,
  lost: Parameters<Dependents['withWholeLinesThatShrank']>[0],
  erredBefore: () => Promise<(cell: Located) => boolean>,
  allCells: () => Promise<Book>,
): Promise<Calculation> {
  const formulas = formulasIn(book)
  if (!formulas.length) return { calculated: [], stale: [] }
  const dependents = new Dependents(book, formulas)
  const affected = dependents.of(edited, [
    ...dependents.open.filter((formula) => mayDiffer(formula, dependents.byText.has(formula))),
    ...formulas.filter(isResized),
    ...dependents.withNames(isRedefined),
    ...dependents.withWholeLinesThatShrank(lost),
  ])
  const own = new Set(edited.map(at))
  for (const formula of formulas) if (own.has(at(formula))) affected.add(formula)
  if (!affected.size) return { calculated: [], stale: [] }

  const engine = await resultsOf(path, formulas).catch((error: unknown) => String(error))
  const whyNot =
    typeof engine === 'string'
      ? engine
      : engine.isSkipped
        ? 'GenOffice does not calculate a workbook that counts dates from 1904.'
        : undefined
  const answered = whyNot === undefined ? (engine as Exclude<typeof engine, string>) : undefined
  const isError = (formula: Formula) => answered?.results.get(at(formula))?.isError
  const erred = [...affected].some(
    (formula) => isError(formula) && answered!.differ.has(at(formula)),
  )
    ? await erredBefore()
    : () => false
  const isCalculated = (formula: Formula & Pick<Cell, 'value'>) => {
    const result = answered?.results.get(at(formula))
    if (!result?.isFormula) return false
    if (result.isError && formula.value === result.formatted) return true
    if (NOT_CALCULATED.has(result.formatted)) return false
    return !(result.isError && answered!.differ.has(at(formula)) && erred(formula))
  }
  const hasArrays = formulas.some(({ isArray }) => isArray)
  const inFile = new Map(
    (hasArrays ? await allCells() : { sheets: [] }).sheets.flatMap(({ name: sheet, cells }) =>
      cells.map((cell) => [at({ sheet, row: cell.row, column: cell.column }), cell] as const),
    ),
  )
  const blanks = [
    ...book.sheets.flatMap(({ name: sheet, cells }) =>
      cells.flatMap(({ row, column, value }) => (value === '' ? { sheet, row, column } : [])),
    ),
    ...(answered ? [...answered.results.values()].filter(({ formatted }) => formatted === '') : []),
  ]
  const mayEndInBlank = hasArrays ? dependents.of(blanks, []) : new Set<Formula>()
  const isSpillStale = (formula: Formula & { isArray: boolean }) => {
    if (!formula.isArray || !answered) return false
    const { sheet, row, column, area } = formula
    if (mayEndInBlank.has(formula) && spillsDynamicArray(formula.formula)) return true
    return cellsIn({ sheet, area: withEdge(area) }).some((cell) => {
      if (cell.row === row && cell.column === column) return false
      const has = inFile.get(at(cell))
      if (!isWithin(areaAt(cell), area) && (has?.value ?? null) !== null) return false
      const result = answered.results.get(at(cell))
      return !sameValue(has?.value, result && shownBy(valueOf(result)))
    })
  }
  const notCalculated = formulas.filter(
    (formula) => affected.has(formula) && (!isCalculated(formula) || isSpillStale(formula)),
  )
  const below = notCalculated.filter(isSpillStale).flatMap(({ sheet, area }) =>
    dependents.meeting({
      sheet,
      area: { ...area, endRow: MOST_ROWS - 1, endColumn: MOST_COLUMNS - 1 },
    }),
  )
  const stale = dependents.of([], [...notCalculated, ...below])
  const calculated = formulas.flatMap((formula) => {
    const { sheet, row, column, value } = formula
    if (!affected.has(formula) || stale.has(formula)) return []
    if (value !== undefined && value !== null && !answered!.differ.has(at(formula))) return []
    return { sheet, row, column, value: valueOf(answered!.results.get(at(formula))!) }
  })
  return {
    calculated,
    stale: formulas
      .filter((formula) => stale.has(formula))
      .map(({ sheet, row, column }) => ({ sheet, row, column })),
    whyNot,
  }
}

export async function cellsThatErr(path: string, book: Book): Promise<(cell: Located) => boolean> {
  const { results, differ } = await resultsOf(path, formulasIn(book))
  return (cell) => differ.has(at(cell)) && results.get(at(cell))?.isError === true
}

const hasNoValue = ({ formula, value }: Partial<Cell>) =>
  formula !== undefined && (value ?? null) === null

/** GenOffice writes a formula without its value, and so do other programs. */
async function missingValues(path: string, book: Book): Promise<Calculated[]> {
  const empty = formulasIn(book).filter(hasNoValue)
  if (!empty.length || book.date1904) return []
  const { results } = await resultsOf(path, empty)
  return empty.flatMap(({ sheet, row, column }) => {
    const result = results.get(at({ sheet, row, column }))
    return result ? [{ sheet, row, column, value: valueOf(result) }] : []
  })
}

export async function withValues(path: string, book: Book): Promise<Book> {
  const missing = new Map((await missingValues(path, book)).map((cell) => [at(cell), cell.value]))
  if (!missing.size) return book
  const sheets = book.sheets.map((sheet) => ({
    ...sheet,
    cells: sheet.cells.map((cell) => {
      const value = missing.get(at({ sheet: sheet.name, row: cell.row, column: cell.column }))
      return value === undefined ? cell : { ...cell, value: shownBy(value) }
    }),
  }))
  return { ...book, sheets }
}

/**
 * The file with a value for each formula that has none, and the formulas that still have none. An
 * array is one of these: with a value in its first cell, GenOffice leaves its other cells empty.
 */
export async function storeMissingValues(
  source: Uint8Array,
): Promise<{ bytes: Uint8Array; without: Located[] }> {
  const work = new Workspace()
  try {
    const path = work.add(source)
    const book = await readBook(path, await packageOf(source))
    const found = await missingValues(path, book).catch(() => [])
    const values = new Map(found.map((cell) => [at(cell), cell.value]))
    const [calculated, without]: [Calculated[], Located[]] = [[], []]
    for (const { sheet, row, column, isArray, ...cell } of formulasIn(book)) {
      if (!hasNoValue(cell)) continue
      const value = values.get(at({ sheet, row, column }))
      if (isArray || value === undefined || (typeof value === 'object' && value))
        without.push({ sheet, row, column })
      else calculated.push({ sheet, row, column, value: value ?? '' })
    }
    if (!calculated.length) return { bytes: source, without }
    const saved = work.newPath('xlsx')
    const bySheet = Map.groupBy(calculated, ({ sheet }) => sheet)
    await writeWorkbook(work.read(path), [], saved, {
      formulaValues: [...bySheet].map(([sheetName, cells]) => ({ sheetName, cells })),
    })
    return { bytes: work.read(saved), without }
  } finally {
    work.remove()
  }
}
