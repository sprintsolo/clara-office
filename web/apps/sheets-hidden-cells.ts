/** Keeps what the user hides from AI out of the reach of an agent that may write formulas and copy cells. */
import { columnIndex, parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { RedactionIndex } from '../../apps/sheets/src/renderer/ai/redact'
import { redactGuardForOps } from '../../apps/sheets/src/renderer/ai/redact-guard'

type Bounds = ReturnType<typeof parseRange>
export type Op = Record<string, unknown> & { op: string }
export interface WorkbookWithHiddenCells {
  hidden: RedactionIndex
  sheets: readonly { id: string; name: string }[]
  hasFormula(sheetId: string, bounds: Bounds): boolean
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
  'set_filter_criteria',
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
  'rename_sheet',
  'delete_visual',
  'delete_table',
]
/** A formula that lands in another row or column refers to other cells there. */
const MOVE_FORMULAS = ['copy_range', 'fill_range', 'sort_range']

const HIDDEN = 'the user hides some cells of this workbook from you, shown as {{...}}'
const REFUSALS = {
  formula: (formula: string) =>
    `${HIDDEN}, and the formula ${formula} reads one of them or could. ` +
    'Name the cells it reads as A1 references that leave them out. Defined names, table names, INDIRECT and OFFSET do not work here.',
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
const READ_ANY_CELL = ['INDIRECT', 'OFFSET']

const LAST = Number.MAX_SAFE_INTEGER
function boundsOf(cells: string): Bounds {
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

function reachesHidden(sheetId: string, bounds: Bounds, { hidden }: WorkbookWithHiddenCells) {
  return hidden
    .marksFor(sheetId)
    .some(
      (mark) =>
        mark.startRow <= bounds.endRow &&
        mark.endRow >= bounds.startRow &&
        mark.startColumn <= bounds.endColumn &&
        mark.endColumn >= bounds.startColumn,
    )
}

/** What cannot be read as plain references counts as reading everything. */
export function mayReadHidden(
  formula: string,
  ownSheetId: string,
  workbook: WorkbookWithHiddenCells,
): boolean {
  let at = 0
  while (at < formula.length) {
    PART_OF_FORMULA.lastIndex = at
    const part = PART_OF_FORMULA.exec(formula)
    if (!part) return true
    at = PART_OF_FORMULA.lastIndex
    const { quoted, plain, cells, called } = part.groups!
    if (called && READ_ANY_CELL.includes(called.toUpperCase())) return true
    if (!cells) continue
    const name = quoted?.replaceAll("''", "'") ?? plain
    const sheetId =
      name === undefined
        ? ownSheetId
        : workbook.sheets.find((each) => each.name.toLowerCase() === name.toLowerCase())?.id
    if (sheetId === undefined || reachesHidden(sheetId, boundsOf(cells), workbook)) return true
  }
  return false
}

const isFormula = (value: unknown): value is string =>
  typeof value === 'string' && value.trimStart().startsWith('=')
const formulasIn = ({ formula, value, values }: Op): string[] =>
  [formula, value, ...(Array.isArray(values) ? values.flat() : [])].filter(isFormula)

function whyOpIsRefused(op: Op, alone: boolean, workbook: WorkbookWithHiddenCells) {
  const { hidden, hasFormula } = workbook
  if (!CHECKED_BY_GENOFFICE.includes(op.op) && !SHOW_NO_VALUE.includes(op.op))
    return REFUSALS.operation(op.op)
  const sheetId = String(op.sheetId ?? '')
  const formula = formulasIn(op).find((each) => mayReadHidden(each.trimStart(), sheetId, workbook))
  if (formula) return REFUSALS.formula(formula)
  if (op.op === 'edit_chart' && op.seriesData !== undefined) return REFUSALS.operation(op.op)
  if (op.op === 'add_chart' && reachesHidden(sheetId, parseRange(String(op.dataRange)), workbook))
    return REFUSALS.operation(op.op)
  if (op.op === 'delete_rows' || op.op === 'delete_cols') {
    const moved = hidden
      .marksFor(sheetId)
      .some((mark) =>
        op.op === 'delete_rows'
          ? mark.endRow >= Number(op.row) - 1
          : mark.endColumn >= columnIndex(String(op.column)),
      )
    if (moved) return REFUSALS.operation(op.op)
  }
  if (MOVE_FORMULAS.includes(op.op)) {
    if (!alone) return REFUSALS.alone(op.op)
    const from = String(op.sourceSheetId ?? sheetId)
    if (hasFormula(from, parseRange(String(op.source ?? op.range))))
      return REFUSALS.movesFormulas(op.op)
  }
  return undefined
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
  return redactGuardForOps(ops, hidden, (id) => sheets.find((each) => each.id === id)?.name)?.reason
}
