import { columnIndex, parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { RedactionIndex } from '../../apps/sheets/src/renderer/ai/redact'
import { redactGuardForOps } from '../../apps/sheets/src/renderer/ai/redact-guard'

type Bounds = ReturnType<typeof parseRange>
export type Op = Record<string, unknown> & { op: string }
export interface WorkbookWithHiddenCells {
  hidden: RedactionIndex
  sheets: readonly { id: string; name: string }[]
  /** `null` when there are too many cells to look at, or when the page does not have them all. */
  formulasIn(sheetId: string, bounds: Bounds): readonly string[] | null
  resultsWithoutFormula(sheetId: string): readonly { formula: string; bounds: Bounds }[]
}

const CHECKED_BY_GENOFFICE = [
  'set_cell',
  'set_formula',
  'clear_cell',
  'set_range',
  'clear_range',
  'fill_range',
  'copy_range',
  'move_range',
  'convert_to_values',
  'sort_range',
  'find_replace',
  'merge_cells',
  'add_table',
  'delete_rows',
  'delete_cols',
  'delete_sheet',
  'duplicate_sheet',
  'insert_rows',
  'insert_cols',
]
const SHOW_NO_VALUE = [
  'add_chart',
  'add_sheet',
  'edit_chart',
  'add_shape',
  'edit_shape',
  'add_image',
  'add_sparkline',
  'set_rows_hidden',
  'set_cols_hidden',
  'set_hyperlink',
  'protect_sheet',
  'set_filter',
  'clear_filter',
  'add_conditional_format',
  'clear_conditional_formats',
  'set_data_validation',
  'set_page_setup',
  'set_note',
  'set_freeze',
  'set_sheet_hidden',
  'move_sheet',
  'delete_defined_name',
  'format_range',
  'unmerge_cells',
  'set_row_height',
  'set_col_width',
  'delete_visual',
  'delete_table',
]
const CHECKED_HERE = ['rename_sheet']
const INSERTIONS = ['insert_rows', 'insert_cols']
const SHIFT_THE_REFERENCES_OF_FORMULAS = ['copy_range', 'fill_range', 'move_range', 'sort_range']

export const RESULT_OF_HIDDEN_CELLS = 'a result of what the user hides'
const HIDDEN = 'the user hides some cells of this workbook from you, shown as {{...}}'
const REFUSALS = {
  formula: (formula: string) =>
    `${HIDDEN}, and the formula ${formula} reads one of them or could. ` +
    'Name the cells it reads as A1 references that leave them out. Defined names, table names, INDIRECT and OFFSET do not work here, and SUMIF, AVERAGEIF and LOOKUP not on this sheet: use SUMIFS, AVERAGEIFS or XLOOKUP.',
  operation: (op: string) =>
    `${HIDDEN}, and ${op} could show them or lose them. Ask the user to do it.`,
  alone: (op: string) => `${HIDDEN}. While they do, send ${op} in a batch of its own.`,
  movesFormulas: (op: string) =>
    `${HIDDEN}, and ${op} would write formulas that could read them. Write the formulas with set_range.`,
}

const NOT_THE_END_OF_A_REFERENCE = String.raw`(?![\p{L}\p{N}_.(!:#\[])`
const PART_OF_FORMULA = new RegExp(
  [
    String.raw`"(?:[^"]|"")*"`,
    String.raw`(?:(?:'(?<quoted>(?:[^']|'')+)'|(?<plain>[\p{L}_][\p{L}\p{N}_.]*))!)?` +
      String.raw`(?<cells>\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}|\$?\d+:\$?\d+)` +
      NOT_THE_END_OF_A_REFERENCE,
    String.raw`(?<called>[A-Z][A-Z0-9.]*)(?=\()`,
    String.raw`(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?`,
    String.raw`(?:TRUE|FALSE)(?![\p{L}\p{N}_.(!:\[])`,
    String.raw`[-+*/^&=<>%(),;{}\s]`,
  ].join('|'),
  'iuy',
)
const READS_ANY_CELL = /^(?:INDIRECT|OFFSET|CELL|GETPIVOTDATA|CUBE.*)$/i
const READ_BESIDE_THEIR_RANGES = ['AVERAGEIF', 'LOOKUP', 'SUMIF']

const LAST = Number.MAX_SAFE_INTEGER
const WHOLE_SHEET: Bounds = { startRow: 0, endRow: LAST, startColumn: 0, endColumn: LAST }
export function boundsOf(cells: string): Bounds {
  const [first, last = first] = cells.replaceAll('$', '').toUpperCase().split(':') as [
    string,
    string?,
  ]
  if (/^\d+$/.test(first)) {
    const rows = [Number(first) - 1, Number(last) - 1]
    return {
      startRow: Math.min(...rows),
      endRow: Math.max(...rows),
      startColumn: 0,
      endColumn: LAST,
    }
  }
  if (/^[A-Z]+$/.test(first)) {
    const columns = [columnIndex(first), columnIndex(last)]
    return {
      startRow: 0,
      endRow: LAST,
      startColumn: Math.min(...columns),
      endColumn: Math.max(...columns),
    }
  }
  return parseRange(`${first}:${last}`)
}

const [LAST_ROW, LAST_COLUMN] = [1_048_575, 16_383]
const isNameLikeCell = ({ startRow, startColumn }: Bounds) =>
  startRow > LAST_ROW || startColumn > LAST_COLUMN

export const meet = (one: Bounds, other: Bounds): boolean =>
  one.startRow <= other.endRow &&
  one.endRow >= other.startRow &&
  one.startColumn <= other.endColumn &&
  one.endColumn >= other.startColumn

const reachesHidden = (sheetId: string, bounds: Bounds, { hidden }: WorkbookWithHiddenCells) =>
  hidden.marksFor(sheetId).some((mark) => meet(mark, bounds))

type Reference = { sheetId: string; bounds: Bounds }

function cellsReadBy(
  formula: string,
  ownSheetId: string,
  sheets: WorkbookWithHiddenCells['sheets'],
): Reference[] | 'unknown' {
  const references: Reference[] = []
  let readsBeside = false
  let at = 0
  while (at < formula.length) {
    PART_OF_FORMULA.lastIndex = at
    const part = PART_OF_FORMULA.exec(formula)
    if (!part) return 'unknown'
    at = PART_OF_FORMULA.lastIndex
    const { quoted, plain, cells, called } = part.groups!
    if (called && READS_ANY_CELL.test(called)) return 'unknown'
    if (called && READ_BESIDE_THEIR_RANGES.includes(called.toUpperCase())) readsBeside = true
    if (!cells) continue
    const name = quoted?.replaceAll("''", "'") ?? plain
    const sheetId =
      name === undefined
        ? ownSheetId
        : sheets.find((each) => each.name.toLowerCase() === name.toLowerCase())?.id
    const bounds = boundsOf(cells)
    if (sheetId === undefined || isNameLikeCell(bounds)) return 'unknown'
    references.push({ sheetId, bounds })
  }
  return readsBeside ? references.map((each) => ({ ...each, bounds: WHOLE_SHEET })) : references
}

export function mayReadHidden(
  formula: string,
  ownSheetId: string,
  workbook: WorkbookWithHiddenCells,
): boolean {
  const references = cellsReadBy(formula, ownSheetId, workbook.sheets)
  return (
    references === 'unknown' ||
    references.some(({ sheetId, bounds }) => reachesHidden(sheetId, bounds, workbook))
  )
}

interface Followed {
  formula: string
  sheetId: string
  readBy?: Followed
}

export function findsHiddenBehind(
  workbook: WorkbookWithHiddenCells,
): (formula: string, sheetId: string) => boolean {
  const { sheets, formulasIn: formulasAt } = workbook
  const showHidden = new Set<string>()
  const showNothingHidden = new Set<string>()
  const keyOf = ({ formula, sheetId }: Followed) => `${sheetId}!${formula}`

  return (formula, sheetId) => {
    const toFollow: Followed[] = [{ formula, sheetId }]
    const met = new Set(toFollow.map(keyOf))
    const ranges = new Set<string>()
    for (const each of toFollow) {
      if (showNothingHidden.has(keyOf(each))) continue
      let shows = showHidden.has(keyOf(each)) || mayReadHidden(each.formula, each.sheetId, workbook)
      const read = shows ? [] : cellsReadBy(each.formula, each.sheetId, sheets)
      for (const reference of read as Reference[]) {
        const range = JSON.stringify(reference)
        if (ranges.has(range)) continue
        ranges.add(range)
        const formulas = formulasAt(reference.sheetId, reference.bounds)
        shows ||= formulas === null
        for (const formula of formulas ?? []) {
          const next = { formula, sheetId: reference.sheetId, readBy: each }
          if (met.has(keyOf(next))) continue
          met.add(keyOf(next))
          toFollow.push(next)
        }
      }
      if (!shows) continue
      for (let on: Followed | undefined = each; on; on = on.readBy) showHidden.add(keyOf(on))
      return true
    }
    for (const key of met) showNothingHidden.add(key)
    return false
  }
}

const isFormula = (value: unknown): value is string =>
  typeof value === 'string' && value.trimStart().startsWith('=')
const formulasIn = ({ formula, value, values }: Op): string[] =>
  [formula, value, ...(Array.isArray(values) ? values.flat() : [])].filter(isFormula)

function whyOpIsRefused(op: Op, alone: boolean, workbook: WorkbookWithHiddenCells) {
  const { hidden, formulasIn: formulasAt } = workbook
  if (![...CHECKED_BY_GENOFFICE, ...SHOW_NO_VALUE, ...CHECKED_HERE].includes(op.op))
    return REFUSALS.operation(op.op)
  const sheetId = String(op.sheetId ?? '')
  const formula = formulasIn(op).find((each) => mayReadHidden(each.trimStart(), sheetId, workbook))
  if (formula) return REFUSALS.formula(formula)
  if (op.op === 'edit_chart' && op.seriesData !== undefined) return REFUSALS.operation(op.op)
  if (op.op === 'add_chart' && reachesHidden(sheetId, parseRange(String(op.dataRange)), workbook))
    return REFUSALS.operation(op.op)
  if (op.op === 'rename_sheet' && !alone) return REFUSALS.alone(op.op)
  if (/^(delete|insert)_(rows|cols)$/.test(op.op)) {
    if (!alone) return REFUSALS.alone(op.op)
    const moved = hidden
      .marksFor(sheetId)
      .some((mark) =>
        op.op.endsWith('rows')
          ? mark.endRow >= Number(op.row) - 1
          : mark.endColumn >= columnIndex(String(op.column)),
      )
    if (moved) return REFUSALS.operation(op.op)
  }
  if (op.op === 'convert_to_values') {
    if (!alone) return REFUSALS.alone(op.op)
    const written = formulasAt(sheetId, parseRange(String(op.range)))
    const showsHidden = findsHiddenBehind(workbook)
    if (!written || written.some((each) => showsHidden(each, sheetId)))
      return REFUSALS.operation(op.op)
  }
  if (SHIFT_THE_REFERENCES_OF_FORMULAS.includes(op.op)) {
    if (!alone) return REFUSALS.alone(op.op)
    const from = String(op.sourceSheetId ?? sheetId)
    if (formulasAt(from, parseRange(String(op.source ?? op.range)))?.length !== 0)
      return REFUSALS.movesFormulas(op.op)
  }
  return undefined
}

function resultsOfHiddenCells(workbook: WorkbookWithHiddenCells): RedactionIndex {
  const showsHidden = findsHiddenBehind(workbook)
  return {
    ...workbook.hidden,
    marksFor: (sheetId) =>
      workbook
        .resultsWithoutFormula(sheetId)
        .filter(({ formula }) => showsHidden(formula, sheetId))
        .map(({ bounds }) => ({ ...bounds, label: RESULT_OF_HIDDEN_CELLS })),
  }
}

export function whyOpsAreRefused(
  ops: readonly Op[],
  workbook: WorkbookWithHiddenCells,
): string | undefined {
  const { hidden, sheets } = workbook
  if (hidden.isEmpty) return undefined
  const unknown = ops.find(
    ({ sheetId }) => sheetId !== undefined && !sheets.some(({ id }) => id === sheetId),
  )
  if (unknown) return REFUSALS.alone(unknown.op)
  for (const op of ops) {
    const reason = whyOpIsRefused(op, ops.length === 1, workbook)
    if (reason) return reason
  }
  const nameOf = (id: string) => sheets.find((each) => each.id === id)?.name
  const ofHiddenCells = resultsOfHiddenCells(workbook)
  const onResults = ops.filter(({ op }) => !INSERTIONS.includes(op))
  return (
    redactGuardForOps(ops, hidden, nameOf) ?? redactGuardForOps(onResults, ofHiddenCells, nameOf)
  )?.reason
}
