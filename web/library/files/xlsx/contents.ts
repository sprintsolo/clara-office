import { partOf } from '../links'
import { colorsIn, themeColorsIn } from './append/looks'
import type { Area, Scalar, Spot } from './book'
import { areaIn, areasIn, formulaFor, keyOf } from './move'
import { linksOf, textIn, type Package } from './package'
import { allIn, childOf, childrenOf, elementOf, elementsIn, textOf, type Element } from './xml'

/**
 * What a workbook holds, read from its parts without GenOffice's code. A defect in how GenOffice
 * reads a file would else hide what the same defect did to the file that it wrote. Only what a
 * color of the theme looks like is worked out by its code.
 */
export type Contents = {
  sheets: readonly SheetContents[]
  names: readonly NameContents[]
  isFrom1904: boolean
  /** Formulas name these by their number in the list. */
  otherBooks: string[]
  opensWith?: number
}
export type CellContents = Spot & { value: Scalar; formula?: string; array?: Area; look: number }
export type NameContents = { name: string; formula: string; sheet?: number; rest: string }
export type RuleContents = {
  ranges: Area[]
  /** They count from the first cell of the rule. A limit is the same for all of its cells. */
  formulas: string[]
  limits: string[]
  rest: string
  type?: string
}
export type TableContents = {
  name: string
  range: Area
  columns: string[]
  looks: string[]
  hasHeadings: boolean
  filter?: Area
  isFiltering: boolean
  totals: number
  /** As the first row of the data has them. */
  columnFormulas: string[]
  formulas: string[]
  styleName?: string
  rest: string
}
export type StoredValues = { isOfNumbers: boolean; count: number; lines: Map<number, string>[] }
export type ChartContents = {
  part: string
  /** `isText` for a title and the name of a series, which a chart shows from hidden cells too. */
  sources: { formula: string; isTitle: boolean; isText: boolean; stored?: StoredValues }[]
  /** The title has no text of its own: it is that of a cell, or of the only series. */
  isTitleOfCells: boolean
  onlyVisible: boolean
  pivot?: string
  rest: string
  plain: string
  themeColors: number
}
export type SheetContents = {
  name: string
  part: string
  hasCells: boolean
  cells: ReadonlyMap<number, CellContents>
  hiddenRows: ReadonlySet<number>
  hiddenColumns: ReadonlySet<number>
  isFiltering: boolean
  tables: TableContents[]
  notes: (Spot & { text: string; author: string })[]
  comments: (Spot & { id: string; text: string })[]
  noteShapes: Spot[]
  conditionalFormats: RuleContents[]
  validations: RuleContents[]
  sparklines: RuleContents[]
  charts: ReadonlyMap<string, ChartContents>
}

const decodedText = (text: string) =>
  text.replace(/_x([\dA-Fa-f]{4})_/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)))
const isOn = (value: string | undefined) => value === '1' || value === 'true'

const WITHOUT_PHONETICS = new Set(['t', 'rPh'])
const stringIn = (element: Element) =>
  decodedText(
    allIn(element, WITHOUT_PHONETICS)
      .filter(({ name }) => name === 't')
      .map(textOf)
      .join(''),
  )

/** A limit of a color scale, a data bar or icons is a number or a formula. */
const isFormula = (limit: string | undefined): limit is string =>
  limit !== undefined && Number.isNaN(Number(limit))

type Looks = {
  colorOf: ReturnType<typeof colorsIn>
  formats: readonly string[]
}
const withLooks = (attributes: Element['attributes'], { colorOf, formats }: Looks) => {
  const { theme, indexed, tint, ...more } = attributes
  const color = colorOf({ theme, indexed, tint })
  return Object.fromEntries(
    Object.entries(color === undefined ? attributes : { ...more, rgb: `FF${color}` }).map(
      ([name, value]) => [
        name,
        /dxfId$/i.test(name)
          ? (formats[Number(value)] ?? value)
          : name === 'rgb'
            ? value.toUpperCase()
            : value,
      ],
    ),
  )
}

function restOf(
  element: Element,
  isApart: (element: Element) => boolean,
  apart: readonly string[],
  looks?: Looks,
) {
  const plain = ({ name, attributes, inside }: Element, isTop = false): unknown => [
    name,
    Object.entries(looks ? withLooks(attributes, looks) : attributes)
      .filter(
        ([key, value]) =>
          !key.startsWith('xmlns') &&
          !(isTop && apart.includes(key)) &&
          !(name === 'cfvo' && key === 'val' && isFormula(value)),
      )
      .sort(([one], [other]) => (one < other ? -1 : 1)),
    inside.flatMap((each) => {
      if (typeof each === 'string') return each.trim() ? each : []
      return isApart(each) ? [] : [plain(each)]
    }),
  ]
  return JSON.stringify(plain(element, true))
}

const spotIn = (reference: string): Spot => {
  const { startRow: row, startColumn: column } = areaIn(reference)
  return { row, column }
}

function valueIn(cell: Element, strings: readonly string[]): Scalar {
  const { t: type = 'n' } = cell.attributes
  if (type === 'inlineStr') {
    const inline = childOf(cell, 'is')
    return inline ? stringIn(inline) : null
  }
  const stored = childOf(cell, 'v')
  if (!stored) return null
  const text = textOf(stored)
  if (type === 's') return strings[Number(text)] ?? null
  if (type === 'b') return isOn(text.trim())
  if (type !== 'n') return decodedText(text)
  const number = text.trim() === '' ? null : Number(text)
  return Number.isNaN(number) ? text : number
}

class CellReader {
  readonly cells = new Map<number, CellContents>()
  readonly hiddenRows = new Set<number>()
  private row = -1
  private readonly shared = new Map<string, Spot & { formula: string }>()
  private readonly sharing: [CellContents, group: string][] = []
  private readonly columns = new Map<string, number>()

  constructor(private readonly strings: readonly string[]) {}

  take = (row: Element): void => {
    this.row = row.attributes.r === undefined ? this.row + 1 : Number(row.attributes.r) - 1
    if (isOn(row.attributes.hidden)) this.hiddenRows.add(this.row)
    let column = -1
    for (const element of childrenOf(row, 'c')) {
      const { r: reference, s: look = '0' } = element.attributes
      column = reference === undefined ? column + 1 : this.columnIn(reference)
      const at = { row: this.row, column }
      const cell = { ...at, value: valueIn(element, this.strings), look: Number(look) }
      this.cells.set(keyOf(at), cell)
      const formula = childOf(element, 'f')
      if (formula) this.takeFormula(cell, formula)
    }
  }
  private columnIn(reference: string): number {
    const letters = reference.replace(/\d+$/, '')
    const column = this.columns.get(letters) ?? spotIn(reference).column
    this.columns.set(letters, column)
    return column
  }
  private takeFormula(cell: CellContents, { attributes, inside }: Element): void {
    const { t: type, si: group = '', ref } = attributes
    const formula = inside.join('').trim()
    if (formula) cell.formula = formula
    if (type === 'array' && ref) cell.array = areaIn(ref)
    if (type !== 'shared') return
    if (formula) this.shared.set(group, { row: cell.row, column: cell.column, formula })
    else this.sharing.push([cell, group])
  }
  end(): void {
    for (const [cell, group] of this.sharing) {
      const first = this.shared.get(group)
      if (!first) continue
      const by = { row: cell.row - first.row, column: cell.column - first.column }
      cell.formula = formulaFor(first.formula, by)
    }
  }
}

const FORMULAS = new Set(['formula', 'formula1', 'formula2', 'f'])
const FORMULAS_AND_LIMITS = new Set([...FORMULAS, 'cfvo'])
const OF_RULES = new Set(['conditionalFormatting', 'dataValidation', 'sparklineGroup'])

function rulesIn(top: Element, looks: Looks) {
  const isApart = ({ name }: Element) => FORMULAS.has(name) || /^(?:sqref|sparklines)$/.test(name)
  const cellsOf = (element: Element) =>
    element.attributes.sqref ?? textOf(childOf(element, 'sqref'))
  const limitIn = (limit: Element) => {
    const { val } = limit.attributes
    if (isFormula(val)) return val
    return childrenOf(limit, 'f').map(textOf)
  }
  const ruleOf = (rule: Element, cells: string, frame = rule): RuleContents => {
    const found = allIn(rule, FORMULAS_AND_LIMITS)
    return {
      ranges: areasIn(cells),
      formulas: [
        ...found.filter(({ name }) => name !== 'cfvo').map(textOf),
        ...(frame === rule ? [] : childrenOf(frame, 'f').map(textOf)),
      ],
      limits: found.filter(({ name }) => name === 'cfvo').flatMap(limitIn),
      rest: restOf(frame, isApart, ['sqref'], looks),
    }
  }
  const found = Map.groupBy(allIn(top, OF_RULES), ({ name }) => name)
  return {
    conditionalFormats: (found.get('conditionalFormatting') ?? []).flatMap((format) =>
      childrenOf(format, 'cfRule').map((rule) => ruleOf(rule, cellsOf(format))),
    ),
    validations: (found.get('dataValidation') ?? []).map((rule) => ruleOf(rule, cellsOf(rule))),
    sparklines: (found.get('sparklineGroup') ?? []).flatMap((group) =>
      allIn(group, new Set(['sparkline'])).map((each) => ({
        ...ruleOf(each, cellsOf(each), group),
        type: group.attributes.type ?? 'line',
      })),
    ),
  }
}

const isFiltering = (part: Element) =>
  childrenOf(childOf(part, 'autoFilter') ?? part, 'filterColumn').some(
    (column) => elementsIn(column).length > 0,
  )

const TABLE_FORMULAS = new Set(['calculatedColumnFormula', 'totalsRowFormula'])
function tableIn(xml: string, looks: Looks): TableContents {
  const table = elementOf(xml)
  const { displayName, name = '', ref = 'A1', headerRowCount, totalsRowCount } = table.attributes
  const filter = childOf(table, 'autoFilter')?.attributes.ref
  const columns = childrenOf(childOf(table, 'tableColumns') ?? table, 'tableColumn')
  const isApart = (each: Element) => /^(?:tableColumns|autoFilter)$/.test(each.name)
  const style = childOf(table, 'tableStyleInfo')
  return {
    name: displayName ?? name,
    range: areaIn(ref),
    columns: columns.map(({ attributes }) => decodedText(attributes.name ?? '')),
    looks: columns.map((column) =>
      restOf(column, ({ name }) => TABLE_FORMULAS.has(name), ['id', 'name', 'uniqueName'], looks),
    ),
    hasHeadings: headerRowCount !== '0',
    ...(filter !== undefined && { filter: areaIn(filter) }),
    isFiltering: isFiltering(table),
    totals: Number(totalsRowCount ?? 0),
    columnFormulas: allIn(table, new Set(['calculatedColumnFormula'])).map(textOf),
    formulas: allIn(table, new Set(['totalsRowFormula'])).map(textOf),
    ...(style?.attributes.name !== undefined && { styleName: style.attributes.name }),
    rest:
      restOf(
        table,
        (each) => isApart(each) || each === style,
        ['id', 'name', 'displayName', 'ref'],
        looks,
      ) + (style ? restOf(style, () => false, ['name']) : ''),
  }
}

const SOURCES = new Set(['f', 'sqref'])
const STORED = /^(?:(?:num|str|multiLvlStr)Cache|dlblRangeCache)$/
const LOOKS = /^(?:spPr|txPr|rPr|defRPr|endParaRPr|marker|dPt|bubble3D|smooth)$/
const linesIn = (levels: readonly Element[], textIn: (point: Element) => string) =>
  levels.map(
    (level) =>
      new Map(
        childrenOf(level, 'pt').map((point) => [Number(point.attributes.idx), textIn(point)]),
      ),
  )

/** The newer charts keep the levels of their values behind the reference, without a frame. */
function storedBeside(source: Element, among: readonly Element[], data: Element) {
  const cache = among.find(({ name }) => STORED.test(name))
  if (cache) {
    const levels = childrenOf(cache, 'lvl')
    const count = childOf(cache, 'ptCount')?.attributes.val
    if (count === undefined) return
    return {
      isOfNumbers: cache.name === 'numCache',
      count: Number(count),
      lines: linesIn(levels.length ? levels : [cache], (point) =>
        decodedText(textOf(childOf(point, 'v'))),
      ),
    }
  }
  const levels = among.filter(({ name }) => name === 'lvl')
  if (!levels.length || source.name !== 'f') return
  return {
    isOfNumbers: data.name === 'numDim',
    count: Number(levels[0]!.attributes.ptCount),
    lines: linesIn(levels, (point) => decodedText(textOf(point))),
  }
}
function chartIn(part: string, xml: string, hasOwnTheme: boolean): ChartContents {
  const chart = elementOf(xml)
  const sources: ChartContents['sources'] = []
  /** A series that is filtered out has its reference in an extension beside the stored values. */
  const visit = (
    element: Element,
    { isTitle, isText }: { isTitle: boolean; isText: boolean },
    extended: readonly Element[] = [],
  ) => {
    const inside = elementsIn(element)
    for (const each of inside)
      if (SOURCES.has(each.name) && textOf(each).trim())
        sources.push({
          formula: textOf(each),
          isTitle,
          isText,
          stored: storedBeside(each, each.name === 'sqref' ? extended : inside, element),
        })
      else
        visit(
          each,
          { isTitle: isTitle || each.name === 'title', isText: isText || each.name === 'tx' },
          each.name === 'extLst' ? inside : extended,
        )
  }
  visit(chart, { isTitle: false, isText: false })
  const title = childOf(childOf(chart, 'chart') ?? chart, 'title')
  const isApart = ({ name }: Element) =>
    SOURCES.has(name) || STORED.test(name) || /^(?:lvl|pivotSource)$/.test(name)
  const pivot = childOf(chart, 'pivotSource')
  const [visible] = allIn(chart, new Set(['plotVisOnly']))
  return {
    part,
    sources,
    isTitleOfCells: title !== undefined && !allIn(title, new Set(['t'])).some(textOf),
    onlyVisible:
      visible !== undefined && visible.attributes.val !== '0' && visible.attributes.val !== 'false',
    ...(pivot && { pivot: textOf(childOf(pivot, 'name')) }),
    rest: restOf(chart, isApart, []),
    plain: restOf(chart, (each) => isApart(each) || LOOKS.test(each.name), []),
    themeColors: hasOwnTheme ? 0 : themeColorsIn(chart),
  }
}

const NOTE_SHAPE =
  /<(?:[\w.-]+:)?ClientData\b[^>]*\bObjectType\s*=\s*["']Note["'][^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?ClientData>/g
/** The older drawings are often no well-formed XML. */
const noteShapesIn = (vml: string): Spot[] =>
  [...vml.matchAll(NOTE_SHAPE)].map(([, inside = '']) => {
    const indexIn = (name: string) =>
      Number(new RegExp(`<(?:[\\w.-]+:)?${name}>\\s*(\\d+)`).exec(inside)?.[1] ?? NaN)
    return { row: indexIn('Row'), column: indexIn('Column') }
  })

function notesIn(xml: string): SheetContents['notes'] {
  const comments = elementOf(xml)
  const authors = childrenOf(childOf(comments, 'authors') ?? comments, 'author').map(textOf)
  return childrenOf(childOf(comments, 'commentList') ?? comments, 'comment').map((comment) => ({
    ...spotIn(comment.attributes.ref ?? 'A1'),
    author: authors[Number(comment.attributes.authorId)] ?? '',
    text: stringIn(childOf(comment, 'text') ?? comment),
  }))
}
const commentsIn = (xml: string): SheetContents['comments'] =>
  childrenOf(elementOf(xml), 'threadedComment').map((comment) => ({
    ...spotIn(comment.attributes.ref ?? 'A1'),
    id: comment.attributes.id ?? '',
    text: textOf(childOf(comment, 'text')),
  }))

function sheetIn(
  file: Package,
  name: string,
  part: string,
  strings: readonly string[],
  looks: Looks,
) {
  const cells = new CellReader(strings)
  const top = elementOf(textIn(file, part)!, { row: cells.take })
  cells.end()
  const beside = (from: string, type: string) =>
    linksOf(file, from).flatMap((link) => {
      const target = link.type.endsWith(`/${type}`) ? partOf(from, link) : undefined
      const xml = target && textIn(file, target)
      return xml ? [{ part: target, xml }] : []
    })
  const hiddenColumns = new Set<number>()
  for (const { attributes } of childrenOf(childOf(top, 'cols') ?? top, 'col'))
    if (isOn(attributes.hidden))
      for (let at = Number(attributes.min); at <= Number(attributes.max); at++)
        hiddenColumns.add(at - 1)
  const charts = beside(part, 'drawing').flatMap((drawing) =>
    ['chart', 'chartEx'].flatMap((type) => beside(drawing.part, type)),
  )
  return {
    name,
    part,
    hasCells: top.name === 'worksheet',
    cells: cells.cells,
    hiddenRows: cells.hiddenRows,
    hiddenColumns,
    isFiltering: isFiltering(top),
    ...rulesIn(top, looks),
    tables: beside(part, 'table').map(({ xml }) => tableIn(xml, looks)),
    notes: beside(part, 'comments').flatMap(({ xml }) => notesIn(xml)),
    comments: beside(part, 'threadedComment').flatMap(({ xml }) => commentsIn(xml)),
    noteShapes: beside(part, 'vmlDrawing').flatMap(({ xml }) => noteShapesIn(xml)),
    charts: new Map(
      charts.map(({ part, xml }) => [
        part,
        chartIn(part, xml, beside(part, 'themeOverride').length > 0),
      ]),
    ),
  }
}

/** Excel has no fonts of their own in these, and numbers the formats of numbers by their list. */
const NOT_OF_A_FORMAT = new Set(['name', 'family', 'charset', 'scheme'])
function looksIn(theme: string, styles: string): Looks {
  const colorOf = colorsIn({ theme, styles })
  const formats = styles && childOf(elementOf(styles), 'dxfs')
  return {
    colorOf,
    formats: (formats ? childrenOf(formats, 'dxf') : []).map((format) =>
      restOf(format, ({ name }) => NOT_OF_A_FORMAT.has(name), [], { colorOf, formats: [] }).replace(
        /\["numFmtId","\d+"\],?/g,
        '',
      ),
    ),
  }
}

const WORKBOOK = 'xl/workbook.xml'
export function contentsOf(file: Package): Contents {
  const workbook = elementOf(textIn(file, WORKBOOK)!)
  const links = linksOf(file, WORKBOOK)
  const strings: string[] = []
  const [sharedXml, theme = '', styles = ''] = ['sharedStrings', 'theme', 'styles'].map((kind) => {
    const link = links.find(({ type }) => type.endsWith(`/${kind}`))
    return link && textIn(file, partOf(WORKBOOK, link) ?? '')
  })
  const looks = looksIn(theme, styles)
  if (sharedXml) elementOf(sharedXml, { si: (each) => strings.push(stringIn(each)) })
  const sheets = childrenOf(childOf(workbook, 'sheets') ?? workbook, 'sheet')
  const names = childrenOf(childOf(workbook, 'definedNames') ?? workbook, 'definedName')
  const view = childOf(childOf(workbook, 'bookViews') ?? workbook, 'workbookView')
  return {
    sheets: sheets.flatMap(({ attributes }) => {
      const link = links.find(({ id }) => id === attributes['r:id'])
      const part = link && partOf(WORKBOOK, link)
      return part && textIn(file, part)
        ? [sheetIn(file, attributes.name!, part, strings, looks)]
        : []
    }),
    names: names.map((name) => {
      const { localSheetId } = name.attributes
      return {
        name: name.attributes.name ?? '',
        formula: textOf(name),
        ...(localSheetId !== undefined && { sheet: Number(localSheetId) }),
        rest: restOf({ ...name, inside: [] }, () => true, ['name', 'localSheetId']),
      }
    }),
    otherBooks: childrenOf(
      childOf(workbook, 'externalReferences') ?? workbook,
      'externalReference',
    ).map(({ attributes }) => {
      const link = links.find(({ id }) => id === attributes['r:id'])
      const part = link && partOf(WORKBOOK, link)
      return part === undefined
        ? ''
        : linksOf(file, part)
            .map(({ target }) => target)
            .join()
    }),
    isFrom1904: isOn(childOf(workbook, 'workbookPr')?.attributes.date1904),
    ...(view && { opensWith: Number(view.attributes.activeTab ?? 0) }),
  }
}
