import { columnLabel } from '@genoffice/xlsx-gateway/domain/cell-address'
import type { SheetPlace, WorkbookContent, WorkbookSheet } from '../contract'
import type { Area, Book, Rule, Sheet, Spot, Style } from './book'
import { areaAt, labelOf } from './places'

const FORMAT: Readonly<Record<string, string>> = {
  bold: 'bold',
  italic: 'italic',
  underline: 'underline',
  strikethrough: 'strikethrough',
  wrapText: 'wrapText',
  fontFamily: 'fontFamily',
  fontSize: 'fontSize',
  fontColor: 'fontColor',
  fillColor: 'fillColor',
  numberFormat: 'numberFormat',
  horizontalAlignment: 'horizontalAlign',
  verticalAlignment: 'verticalAlign',
}
function formatOf(style: Style, usual: Style): Record<string, unknown> | undefined {
  const own = Object.entries(FORMAT).filter(
    ([key]) => (style[key] ?? false) !== (usual[key] ?? false) && style[key] !== undefined,
  )
  return own.length ? Object.fromEntries(own.map(([key, name]) => [name, style[key]])) : undefined
}

function readSheet(sheet: Sheet, { styles }: Book): WorkbookSheet {
  const { name, visuals } = sheet
  const inSheet = (range: string) => ({ sheet: name, range })
  const at = (spot: Spot) => inSheet(labelOf(areaAt(spot)))
  const over = (area: Area): SheetPlace => inSheet(labelOf(area))
  const ruleOf = ({ ranges, ruleType: type, formulas }: Rule) => ({
    places: ranges.map(over),
    type,
    formulas,
  })
  const shown = visuals.map(({ anchor, ...visual }) => ({
    ...visual,
    place: at({ row: anchor.fromRow, column: anchor.fromColumn }),
  }))
  const columns = sheet.columnWidths.flatMap(({ startColumn, endColumn, width, hidden }) =>
    Array.from(
      { length: Math.min(endColumn, sheet.columnCount) - startColumn + 1 },
      (_, offset) => ({
        letters: columnLabel(startColumn + offset),
        width,
        hidden,
      }),
    ),
  )
  const frozen = sheet.freeze
  return {
    place: { sheet: name },
    hidden: sheet.hidden,
    cells: sheet.cells.map(({ row, column, value = null, formula, styleIndex = 0 }) => {
      const format = formatOf(styles[styleIndex] ?? {}, styles[0] ?? {})
      return {
        place: at({ row, column }),
        value,
        ...(formula !== undefined && { formula: `=${formula.replace(/^=/, '')}` }),
        ...(format && { format }),
      }
    }),
    merged: sheet.merges.map(over),
    links: sheet.hyperlinks.map(({ target, ...spot }) => ({ place: at(spot), target })),
    notes: [
      ...sheet.comments.map(({ row, column, author, text, thread }) => ({
        place: at({ row, column }),
        author: thread?.author ?? author,
        text: thread?.text ?? text,
        ...(thread && {
          done: thread.done,
          answers: thread.replies.map(({ author, dT, text }) => ({ author, date: dT, text })),
        }),
      })),
    ],
    tables: sheet.tables.map(({ range, name, columns = [] }) => ({
      place: over(range),
      ...(name !== undefined && { name }),
      columns,
    })),
    pivots: sheet.pivotTables.map(({ path, outputRef }) => ({
      place: inSheet(outputRef.replaceAll('$', '')),
      part: { part: path },
    })),
    charts: shown.flatMap(({ chart, chartPath, place }) =>
      chart && chartPath
        ? {
            part: chartPath,
            place,
            types: chart.chartTypes,
            title: chart.title,
            series: chart.series.map(({ name, valuesRef, categoriesRef }) => ({
              name,
              ...(valuesRef && { values: valuesRef }),
              ...(categoriesRef && { categories: categoriesRef }),
            })),
          }
        : [],
    ),
    pictures: [
      ...shown.flatMap(({ mediaPath, chart, name, place }) =>
        mediaPath && !chart ? { place, ...(name && { name }) } : [],
      ),
      ...(sheet.cellImages ?? []).map((spot) => ({ place: at(spot) })),
    ],
    shapes: shown.flatMap(({ mediaPath, chart, shapeType, name, place }) =>
      mediaPath || chart
        ? []
        : { place, ...(shapeType && { type: shapeType }), ...(name && { name }) },
    ),
    sparklines: (sheet.sparklines ?? []).flatMap(({ type, cells }) =>
      cells.map(({ cell, sourceRef }) => ({ place: inSheet(cell), type, source: sourceRef })),
    ),
    ...(sheet.autoFilter && { filter: over(sheet.autoFilter) }),
    conditionalFormats: sheet.conditionalRules.map(ruleOf),
    validations: sheet.dataValidations.map(ruleOf),
    ...(frozen && { frozen: { rows: frozen.frozenRows, columns: frozen.frozenColumns } }),
    hiddenRows: sheet.rows.filter(({ hidden }) => hidden).map(({ row }) => row + 1),
    hiddenColumns: columns.filter(({ hidden }) => hidden).map(({ letters }) => letters),
    rowHeights: Object.fromEntries(
      sheet.rows.flatMap(({ row, height }) => (height === undefined ? [] : [[row + 1, height]])),
    ),
    columnWidths: Object.fromEntries(
      columns.flatMap(({ letters, width }) => (width === undefined ? [] : [[letters, width]])),
    ),
    isProtected: sheet.sheetProtection?.protected ?? false,
  }
}

export function readWorkbook(book: Book): WorkbookContent {
  const { sheets, activeTab, definedNames } = book
  return {
    activeSheet: (sheets[activeTab] ?? sheets[0]!).name,
    sheets: sheets.map((sheet) => readSheet(sheet, book)),
    names: definedNames
      .filter(({ name }) => !name.startsWith('_xlnm.'))
      .map(({ name, formula, sheetIndex }) => ({
        name,
        ref: formula,
        ...(sheetIndex !== undefined && { sheet: sheets[sheetIndex]?.name }),
      })),
  }
}
