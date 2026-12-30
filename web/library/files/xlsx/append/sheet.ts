import { MOST_COLUMNS, type NewNames } from '../move'
import { lower, renamedPlace } from './names'
import type { Looks } from './looks'
import type { JoinedStyles } from './styles'
import { elementsNamed, rewritten, type Changes, type Tag } from './tags'

const USUAL_DIGITS = 8
const PADDING_PX = 5
/** Excel makes a usual column a multiple of this wide. */
const STEP_PX = 8

export type Joining = {
  formula(text: string, on?: string): string
  plainText(xml: string): string
  names: NewNames
  looks: Looks
  styles: JoinedStyles
  strings: number
  metadata: number
  pivotCaches: number
  nextTable: () => number
}

export const columnWidth = (width: number, { ours, theirs }: JoinedStyles['digits']): number =>
  ours === theirs ? width : Math.round((Math.round(width * theirs) / ours) * 10_000) / 10_000

const inText =
  (change: (formula: string) => string) =>
  (tag: Tag): void => {
    if (tag.text) tag.text = change(tag.text)
  }
const isFormula = (limit: string) => limit.trim() !== '' && Number.isNaN(Number(limit))
const AFTER_COLUMNS = /<(?:[\w.-]+:)?sheetData(?=[\s/>])/

const headersWith = (change: (text: string) => string): Changes =>
  Object.fromEntries(
    ['odd', 'even', 'first'].flatMap((pages) =>
      ['Header', 'Footer'].map((where) => [pages + where, inText(change)]),
    ),
  )
/** `&K04-025` is a color of the theme with its tint, and `&KFF0000` a plain one. */
export const withPlainHeader = (
  text: string,
  colorOf: (slot: number, tint: number) => string,
): string =>
  text.replace(
    /&K(\d{2})([+-]\d{3})/g,
    (_, slot: string, tint: string) => `&K${colorOf(Number(slot), Number(tint) / 100)}`,
  )

const withSourceOf =
  ({ sheets, names }: NewNames) =>
  (tag: Tag): void => {
    if (tag.get('r:id') !== undefined) return
    tag.change('sheet', (sheet) => sheets.get(lower(sheet)) ?? sheet)
    tag.change('name', (name) => names.get(lower(name)) ?? name)
  }

export function joinedSheet(
  xml: string,
  name: string,
  joining: Joining,
  isInside: (link: string) => boolean,
): string {
  const { names, looks, styles, strings, metadata } = joining
  const { look, font, dxf, isOtherUsual, isOtherUsualFont, digits } = styles
  const formula = (text: string) => joining.formula(text, name)
  const grow = (tag: Tag, attribute: string, by: number) =>
    tag.change(attribute, (number) => Number(number) + by)
  const own = (tag: Tag) => {
    if (isOtherUsual && tag.get('s') === undefined) tag.set('s', look)
    else grow(tag, 's', look)
  }
  const withFormat = (tag: Tag) => grow(tag, 'dxfId', dxf)
  const { colorOf } = looks
  let isShared = false
  let hasFormat = false
  const columns: [from: number, to: number][] = []
  let usual: string | undefined
  let usualDigits = USUAL_DIGITS

  const changes: Changes = {
    ...looks.plainColors,
    sheetPr: (tag) => tag.set('codeName', undefined),
    sheetView: (tag) => {
      tag.set('tabSelected', undefined)
      tag.set('workbookViewId', 0)
    },
    sheetFormatPr: (tag) => {
      hasFormat = true
      usual = tag.get('defaultColWidth')
      usualDigits = Number(tag.get('baseColWidth') ?? USUAL_DIGITS)
      if (isOtherUsualFont) tag.set('customHeight', 1)
      if (digits.ours !== digits.theirs) tag.set('defaultColWidth', usualWidth())
    },
    col: (tag) => {
      columns.push([Number(tag.get('min')), Number(tag.get('max'))])
      tag.change('width', (width) => columnWidth(Number(width), digits))
      if (isOtherUsual && tag.get('style') === undefined) tag.set('style', look)
      else grow(tag, 'style', look)
    },
    row: (tag) => grow(tag, 's', look),
    c: (tag) => {
      own(tag)
      if (Number(tag.get('cm'))) grow(tag, 'cm', metadata)
      isShared = tag.get('t') === 's'
    },
    v: (tag) => {
      if (isShared && tag.text) tag.text = `${Number(tag.text) + strings}`
      isShared = false
    },
    f: inText(formula),
    formula: inText(formula),
    formula1: inText(formula),
    formula2: inText(formula),
    cfvo: (tag) => tag.change('val', (limit) => (isFormula(limit) ? formula(limit) : limit)),
    phoneticPr: (tag) => grow(tag, 'fontId', font),
    cfRule: withFormat,
    filterColumn: withFormat,
    colorFilter: withFormat,
    sortCondition: withFormat,
    ...(colorOf && headersWith((text) => withPlainHeader(text, colorOf))),
    hyperlink: (tag) => {
      const link = tag.get('r:id')
      if (link === undefined || isInside(link))
        tag.change('location', (place) => renamedPlace(place, names, name))
    },
    dataRef: withSourceOf(names),
    oleObject: (tag) => tag.change('link', formula),
  }
  const usualWidth = () => {
    if (usual !== undefined) return columnWidth(Number(usual), digits)
    const pixels = usualDigits * digits.theirs + PADDING_PX
    return columnWidth((Math.ceil(pixels / STEP_PX) * STEP_PX) / digits.theirs, digits)
  }
  let next = joining.plainText(
    rewritten(withOneView(xml.replace(elementsNamed('customSheetViews'), '')), changes),
  )
  if (!hasFormat && digits.ours !== digits.theirs)
    next = next.replace(
      new RegExp(`<(?:cols|sheetData)(?=[\\s/>])`),
      (after) => `<sheetFormatPr defaultColWidth="${usualWidth()}" defaultRowHeight="15"/>${after}`,
    )
  return isOtherUsual ? withAllColumns(next, columns, usualWidth(), look) : next
}

/** Each view of a sheet belongs to a window of the workbook, and those of the first file stay. */
function withOneView(xml: string): string {
  let views = 0
  return xml.replace(elementsNamed('sheetView'), (view) => (views++ ? '' : view))
}

/** Cells that are not written take the look of their column. */
function withAllColumns(
  xml: string,
  known: readonly (readonly [number, number])[],
  width: number,
  look: number,
): string {
  const between = (from: number, to: number) =>
    from > to ? '' : `<col min="${from}" max="${to}" width="${width}" style="${look}"/>`
  const written = [...xml.matchAll(/<col\b[^>]*?(?:\/>|><\/col>)/g)].map(([tag]) => tag)
  let from = 1
  const all = known
    .map(([start, end], at) => ({ start, end, tag: written[at]! }))
    .sort((one, other) => one.start - other.start)
    .map(({ start, end, tag }) => {
      const gap = between(from, start - 1)
      from = Math.max(from, end + 1)
      return gap + tag
    })
    .join('')
  const columns = `<cols>${all}${between(from, MOST_COLUMNS)}</cols>`
  return known.length
    ? xml.replace(/<cols\b[^>]*>[\s\S]*?<\/cols>/, () => columns)
    : xml
        .replace(/<cols\b[^>]*?(?:\/>|>\s*<\/cols>)/, '')
        .replace(AFTER_COLUMNS, (after) => columns + after)
}

const IN_DRAWING = [
  'textlink',
  'fmlaLink',
  'fmlaRange',
  'fmlaTxbx',
  'fmlaGroup',
  'fmlaPict',
  'cellRange',
] as const
/** Excel writes `[Shop.xlsx]Stock list!Pivot1`, and other programs put the usual quotes around it. */
const PIVOT_SOURCE = /^('?)(\[[^\]]*\])?(.*)\1!([^!]*)$/s
function pivotSourceNow(source: string, sheets: NewNames['sheets']): string {
  const [, quote, book = '', sheet = '', table] = PIVOT_SOURCE.exec(source) ?? []
  const next = sheets.get(lower(quote ? sheet.replaceAll("''", "'") : sheet))
  if (next === undefined) return source
  return `${quote}${book}${quote ? next.replaceAll("'", "''") : next}${quote}!${table}`
}

export function changesBeside(joining: Joining, on: string | undefined): Changes {
  const { names, looks, styles, pivotCaches, nextTable } = joining
  const formula = (text: string) => joining.formula(text, on)
  const withFormats = (tag: Tag) => {
    for (const [, attribute] of tag.inside.matchAll(/\s(\w*[dD]xfId)\s*=/g))
      tag.change(attribute!, (number) => Number(number) + styles.dxf)
  }
  const withTableLooks = (tag: Tag) => {
    withFormats(tag)
    for (const part of ['data', 'headerRow', 'totalsRow'])
      tag.change(`${part}CellStyle`, styles.cellStyle)
  }
  const withNumber = (tag: Tag) => tag.change('numFmtId', styles.numberFormat)
  const withStyle = (tag: Tag) => tag.change('name', styles.tableStyle)
  let isInSource = false
  const linked = Object.fromEntries(
    ['sp', 'pic', 'cxnSp', 'graphicFrame', 'cameraTool'].map((name) => [
      name,
      (tag: Tag) => {
        for (const attribute of IN_DRAWING) tag.change(attribute, formula)
      },
    ]),
  )
  return {
    ...looks.plainColors,
    ...linked,
    f: inText(formula),
    formula: inText(formula),
    sqref: inText(formula),
    calculatedColumnFormula: inText(formula),
    totalsRowFormula: inText(formula),
    table: (tag) => {
      const name = tag.get('displayName') ?? tag.get('name')
      if (name === undefined) return
      withTableLooks(tag)
      tag.set('id', nextTable())
      const own = names.names.get(lower(name)) ?? name
      if (tag.get('name') !== own) tag.set('name', own)
      if (tag.get('displayName') !== own) tag.set('displayName', own)
    },
    tableColumn: withTableLooks,
    tableStyleInfo: withStyle,
    pivotTableDefinition: (tag) => {
      withFormats(tag)
      tag.change('cacheId', (number) => Number(number) + pivotCaches)
    },
    dataField: withNumber,
    pivotField: withNumber,
    cacheField: withNumber,
    pivotTableStyleInfo: withStyle,
    format: withFormats,
    conditionalFormat: withFormats,
    filterColumn: withFormats,
    colorFilter: withFormats,
    sortCondition: withFormats,
    worksheetSource: withSourceOf(names),
    rangeSet: withSourceOf(names),
    pivotSource: () => void (isInSource = true),
    name: (tag) => {
      if (isInSource && tag.text) tag.text = pivotSourceNow(tag.text, names.sheets)
      isInSource = false
    },
  }
}
