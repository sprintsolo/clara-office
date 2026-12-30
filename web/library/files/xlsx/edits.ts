import type { JsonSchema, OpEntry } from '../../../../packages/cli/src/op-catalog'
import { sheetCatalog } from '../../../../packages/cli/src/formats/xlsx-catalog'
import type { Edit, FieldShape } from '../contract'
import { bytes, either, flag, integer, nothing, number, object, oneOf, word } from '../fields'
import { both, own, place, possibleEdits, type Rule } from '../rules'

type Making = 'rows' | 'columns' | 'sheet' | 'chart' | 'document'
/** `exact` is an edit of what these cells hold: it takes in no cell that came between them. */
export type EditRule = Rule & { creates?: Making; exact?: boolean }

export const APPEND = 'append_document'
const APPEND_LIMITS = [
  'Refused, when the second file holds it: macros; data from a query, a connection or a data model; slicers and timelines; pictures in cells and data types such as stocks; form controls; cells that are mapped to XML; a history of changes that several people made; data that another program sends as it runs; a data table of a what-if analysis; a sheet that is no worksheet and no chart sheet; a name of the workbook that a formula uses and only the first file has; a name of a sheet that the first file has as a table; a formula with SHEET or SHEETS; a formula with a table of another workbook; colors or fonts of a theme that the file does not hold; a chart that takes a color of the theme for each point and does not say how many there are; anything that the library does not know; a file that is not an Excel workbook.',
  'Refused as well, when the files differ in it: dates counted from 1900 or from 1904, how formulas that depend on themselves are calculated, and calculating with the numbers as they are shown. And a first file that is protected against new sheets, or has a formula with SHEETS(), and either file when it is saved as Strict Open XML. Together the files can have 64,000 looks of cells.',
  'When a sheet, a table or a name of the second file has to get a number, because the first file has it too, formulas that find a place by its name in a text are refused: INDIRECT, CELL with "filename" or "address", and HYPERLINK to a place in the file. So is FORMULATEXT, which would show the new name. Rename the sheet, the table or the name before, or pass the files the other way around.',
  'The first file has these once, so the ones of the second are left out: the window, the properties of the file, XML that programs keep in it, whether it is calculated by hand, and custom views.',
  'A formula of the first file that finds a place by a text, such as INDIRECT, can find a new sheet that has the name it looks for.',
  'A pivot table with one of the usual styles takes the theme colors of the first file, and so does a treemap, a sunburst, a waterfall, a map or a surface chart that names no colors.',
].join(' ')
const APPEND_USAGE =
  '`{bytes}` — puts the sheets of another Excel file after the last one, with their look, formulas, tables, charts, notes and names. A name that is taken gets a number, such as "Data (2)" for a sheet and "Rate_2" for a defined name or a table. Name it with "as", and a sheet of it is {"created": name, "sheet": "name in that file"}.'

const cell = place('cell')
const range = place('range')
const row = place('rowNumber')
const column = place('columnName')
const rowEdge = place('rowEdge')
const columnEdge = place('columnEdge')
const formula = place('formula')
const typed = either(formula, number(), flag, nothing)
const plain = either({ type: 'string' }, number(), flag, nothing)

type Shapes = Readonly<Record<string, FieldShape | null>>
const PLACES: Shapes = {
  sheet: place('sheet'),
  sourceSheet: place('sheet'),
  targetSheet: place('sheet'),
  address: cell,
  start: cell,
  anchorCell: cell,
  targetCell: cell,
  range,
  source: place('range', { sheet: 'sourceSheet' }),
  target: range,
  dataRange: range,
  sourceRange: range,
  printArea: either(range, nothing),
  row,
  column,
  byColumn: column,
  filterColumn: place('columnName', { sheet: 'sourceSheet' }),
  formula,
  expectedFormula: formula,
}
/** `null` is a field that has the name of a place in other edits and is none here. */
const OF_EDIT: Readonly<Record<string, Shapes>> = {
  set_cell: { value: typed, expectedValue: plain, type: oneOf(['text']) },
  set_range: { values: { type: 'array', minItems: 1, items: { type: 'array', items: typed } } },
  set_freeze: { rows: either(integer(0, 0), rowEdge), columns: either(integer(0, 0), columnEdge) },
  set_page_setup: {
    printTitles: either(place('titles'), nothing),
    rowBreaks: { type: 'array', items: rowEdge },
    colBreaks: { type: 'array', items: columnEdge },
  },
  set_data_validation: { start: null },
  set_hyperlink: { target: either(place('link'), nothing) },
  add_defined_name: { ref: formula },
  add_chart: { columns: { type: 'array', minItems: 2, items: column } },
  add_pivot: { targetCell: place('cell', { sheet: 'targetSheet' }), formula: null },
  add_image: { path: bytes },
  edit_chart: { chartPath: place('chart') },
  move_sheet: { position: place('sheetPosition') },
}

type Known = { creates?: Making; deletes?: true; limits?: string; problem?: Rule['problem'] }
const makes = (creates: Making): Known => ({ creates })
const deletes: Known = { deletes: true }
const EDITS: Readonly<Record<string, Known>> = {
  set_cell: {
    problem: ({ type, value }) =>
      type !== undefined && typeof value !== 'string' && '"type" only goes with a text.',
  },
  set_formula: {},
  set_range: {
    problem: (edit) =>
      both(edit, 'start', 'range') ||
      (edit.start === undefined && edit.range === undefined && 'pass "start" or "range".'),
  },
  clear_cell: {},
  clear_range: {},
  fill_range: {},
  copy_range: {},
  move_range: {
    limits:
      'It moves what the cells hold. A formula that moves gets other references, as in a copy, and a formula elsewhere still refers to the cells it named.',
  },
  find_replace: {},
  sort_range: {},
  convert_to_values: {},
  format_range: {},
  add_conditional_format: {},
  clear_conditional_formats: {},
  set_data_validation: {},
  merge_cells: {},
  unmerge_cells: {},
  set_row_height: {},
  set_col_width: {},
  set_rows_hidden: {},
  set_cols_hidden: {},
  set_freeze: {},
  set_filter: {},
  set_filter_criteria: {
    limits: 'GenOffice does not see what a formula gives, so a column with formulas is refused.',
  },
  clear_filter: {},
  set_page_setup: {},
  protect_sheet: {},
  set_hyperlink: {},
  set_note: {},
  add_defined_name: {},
  delete_defined_name: {},
  add_table: {},
  add_pivot: {},
  add_chart: makes('chart'),
  edit_chart: {},
  add_image: {
    limits: '`path` takes the picture itself, as bytes or as base64, and no path and no address.',
  },
  add_shape: {},
  add_sparkline: {},
  insert_rows: makes('rows'),
  delete_rows: deletes,
  insert_cols: makes('columns'),
  delete_cols: deletes,
  add_sheet: makes('sheet'),
  delete_sheet: deletes,
  rename_sheet: {},
  duplicate_sheet: makes('sheet'),
  move_sheet: {},
  set_sheet_hidden: {},
}
/** The size of a new sheet is counted in rows and columns, which are no places. */
const isPlaceIn = (op: string, key: string) => op !== 'add_sheet' && Object.hasOwn(PLACES, key)

function shapeOf(schema: JsonSchema, op: string): FieldShape {
  const { type, properties, items, required } = schema
  const any = schema.anyOf ?? schema.oneOf
  if (any) return either(...any.map((each) => shapeOf(each, op)))
  if (Array.isArray(type))
    return either(...type.map((each) => shapeOf({ ...schema, type: each }, op)))
  if (schema.const !== undefined) return oneOf([schema.const as string])
  if (schema.enum) return oneOf(schema.enum as string[])
  if (properties)
    return {
      type: 'object',
      properties: Object.fromEntries(
        Object.entries(properties).map(([key, each]) => {
          const known = own(OF_EDIT, op)
          const special = known && own(known, key)
          if (special) return [key, special]
          if (special === undefined && isPlaceIn(op, key)) return [key, PLACES[key]!]
          return [key, shapeOf(each, op)]
        }),
      ),
      required,
      additionalProperties: false,
    }
  const { pattern, minimum, maximum, minItems, minLength, propertyNames, additionalProperties } =
    schema as JsonSchema & {
      pattern?: string
      minimum?: number
      maximum?: number
      minItems?: number
      minLength?: number
      propertyNames?: { pattern: string }
    }
  return {
    ...(type && { type: type as FieldShape['type'] }),
    ...(Boolean(pattern || minLength) && { pattern: pattern || '[\\s\\S]' }),
    ...(minimum !== undefined && { minimum }),
    ...(maximum !== undefined && { maximum }),
    ...(minItems !== undefined && { minItems }),
    ...(items && { items: shapeOf(items, op) }),
    ...(propertyNames && { propertyNames: { pattern: propertyNames.pattern } }),
    ...(Boolean(additionalProperties) && {
      additionalProperties: shapeOf(additionalProperties as JsonSchema, op),
    }),
  }
}

function ruleFor({ op, group, schema }: OpEntry): EditRule {
  const { deletes, creates, ...known } = EDITS[op]!
  const shape = shapeOf(schema!, op)
  const isText = OF_EDIT[op]?.type
  return {
    ...known,
    exact: group === 'content' || /^delete_(?:rows|cols)$/.test(op),
    ...(deletes && { deletes: () => true }),
    ...(creates && { creates }),
    shape: {
      ...shape,
      properties: {
        ...shape.properties,
        ...(isText && { type: isText }),
        ...(creates && { as: word }),
      },
    },
  }
}

const catalog = () => sheetCatalog().ops
let rules: Readonly<Record<string, EditRule>> | undefined
const allRules = () =>
  (rules ??= {
    ...Object.fromEntries(
      catalog()
        .filter(({ op, schema }) => schema && Object.hasOwn(EDITS, op))
        .map((entry) => [entry.op, ruleFor(entry)]),
    ),
    [APPEND]: {
      shape: object({ op: oneOf([APPEND]), bytes }, { as: word }),
      creates: 'document',
      limits: APPEND_LIMITS,
    },
  })
const refusals = () =>
  Object.fromEntries(
    catalog().flatMap(({ op, reason }) =>
      reason ? [[op, `GenOffice only does it in its editor: ${reason}.`]] : [],
    ),
  )

export const ruleOf = (edit: Edit) => own(allRules(), edit?.op)

export function whyNotSupported(edit: Edit): string | undefined {
  if (!ruleOf(edit))
    return `"${edit?.op}" is not supported in an Excel file. ${own(refusals(), edit?.op) ?? 'GenOffice has no such edit.'}`
}

export const workbookEdits = () =>
  possibleEdits([...catalog().map(({ op }) => op), APPEND], allRules(), refusals(), (name) => {
    if (name === APPEND) return APPEND_USAGE
    const { signature, note } = catalog().find(({ op }) => op === name)!
    return `\`${signature}\`${note ? ` — ${note}` : ''}`
  })
