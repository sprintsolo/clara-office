import type { AppendedWorkbook } from './append'
import { unescaped } from '../append/parts'
import { escapedPlace } from './append/names'
import { columnWidth, withPlainHeader } from './append/sheet'
import type { Book, Style } from './book'
import type { NameContents, SheetContents } from './contents'
import { changedFormulas, isOfExcel } from './expected'
import { appendedFormula, MOST_COLUMNS } from './move'
import type { Track } from './places'
import { styleOf, type Item, type Line, type Lines, type State } from './state'

/** A place of a link can have the name of its sheet without quotes, whatever is in it. */
const withQuotes = (place: string) =>
  place.replace(
    /^(?!')(.*[^\p{L}\p{N}_.].*)!/su,
    (_, sheet: string) => `'${sheet.replaceAll("'", "''")}'!`,
  )

const NAMED_BY_THEME = /^(?:fontColor|fillColor)(?:Theme|Tint)$|^fontScheme$/
const HEADER = /(?:Header|Footer)$/

export function appendedState(
  state: State,
  { name, hasCells }: SheetContents,
  usual: Style,
  joined: AppendedWorkbook,
): State {
  const { names, digits, colorOf, faces, ...is } = joined
  const isOtherUsual = is.isOtherUsual && hasCells
  const formula = (text: string) => appendedFormula(text, names, name)
  const look = (style: Style): Style => {
    if (!colorOf) return style
    const face = faces?.[style.fontScheme as string]
    return Object.fromEntries(
      Object.entries({ ...style, ...(face && { fontFamily: face }) }).filter(
        ([key]) => !NAMED_BY_THEME.test(key),
      ),
    )
  }
  const widened = (width: unknown) =>
    typeof width === 'number'
      ? columnWidth(width, digits)
      : digits.ours === digits.theirs
        ? width
        : undefined
  const lineNow = ({ style, ...line }: Line): Line => ({
    ...line,
    ...(style && { style: look(style) }),
  })

  const settingNow = (key: string, value: unknown) => {
    if (typeof value !== 'string') return value
    if (key === 'printTitles') return formula(value)
    return colorOf && HEADER.test(key) ? withPlainHeader(value, colorOf) : value
  }
  const hasHeight = typeof state.settings.defaultRowHeight === 'number'
  const columns: Lines = new Map()
  for (const [at, { size, ...line }] of state.columns)
    columns.set(at, {
      ...lineNow({ style: isOtherUsual ? usual : undefined, ...line }),
      size: widened(size) as number | undefined,
    })
  if (isOtherUsual)
    for (let at = 0; at < MOST_COLUMNS; at++)
      if (!columns.has(at)) columns.set(at, { style: look(usual) })

  return {
    looks: [],
    cells: new Map(
      [...state.cells].map(([key, cell]) => {
        const own = cell.formula && formula(cell.formula)
        return [
          key,
          { ...cell, formula: own, firstFormula: own, style: look(styleOf(state, cell)!) },
        ]
      }),
    ),
    items: state.items.map((item) => itemNow(item, formula, joined)),
    rows: new Map([...state.rows].map(([at, line]) => [at, lineNow(line)])),
    columns,
    settings: {
      ...Object.fromEntries(
        Object.entries(state.settings).map(([key, value]) => [key, settingNow(key, value)]),
      ),
      defaultColumnWidth: widened(state.settings.defaultColumnWidth),
      ...(hasHeight
        ? is.isOtherUsualFont && { defaultRowHeightFixed: true }
        : digits.ours !== digits.theirs && { defaultRowHeight: undefined }),
    },
  }
}

const COLOR = /^color$|(?:Color|Fill|Gradient)$/
const plain = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(plain)
    : typeof value === 'object' && value !== null
      ? withoutColors(value)
      : value
const withoutColors = (value: object) =>
  Object.fromEntries(
    Object.entries(value).flatMap(([key, inside]) =>
      COLOR.test(key) ? [] : [[key, plain(inside)] as const],
    ),
  )

function itemNow(
  { kind, value }: Item,
  formula: (text: string) => string,
  { names, parts, tableStyle, cellStyle, colorOf }: AppendedWorkbook,
): Item {
  const placeNow = (link: unknown) => {
    if (typeof link !== 'string' || !link.startsWith('#')) return link
    const place = unescaped(link.slice(1))
    const said = withQuotes(place)
    const own = formula(said)
    if (own === said) return link
    return `#${link.slice(1) === place ? own : escapedPlace(own)}`
  }
  const withCellStyles = (look: string) =>
    look.replace(/(?<=\["(?:data|headerRow|totalsRow)CellStyle",)"(?:[^"\\]|\\.)*"/g, (name) =>
      JSON.stringify(cellStyle(JSON.parse(name) as string)),
    )
  const partNow = (part: unknown) => parts.get(part as string)
  const next = changedFormulas({ ...value, target: undefined }, formula)
  const { target, hyperlink, name, styleName, chartPath, pivot, details } = value
  if (target !== undefined) next.target = placeNow(target)
  if (hyperlink !== undefined) next.hyperlink = placeNow(hyperlink)
  if (chartPath !== undefined) next.chartPath = partNow(chartPath)
  if (pivot !== undefined)
    next.pivot = (pivot as string).replace(
      /^(?:('\[[^\]]*\]|')(.+)'|(\[[^\]]*\])?(.+))!(?=[^!]*$)/s,
      (whole, start: string | undefined, quoted: string, book = '', plain: string) => {
        const said = start === undefined ? plain : quoted.replaceAll("''", "'")
        const own = names.sheets.get(said.toLowerCase())
        if (own === undefined) return whole
        return start === undefined ? `${book}${own}!` : `${start}${own.replaceAll("'", "''")}'!`
      },
    )
  if (kind === 'table') next.name = formula(name as string)
  if (kind === 'table') {
    const { looks, rest } = next as { looks: string[]; rest: string }
    Object.assign(next, { looks: looks.map(withCellStyles), rest: withCellStyles(rest) })
  }
  if (styleName !== undefined) next.styleName = tableStyle(styleName as string)
  if (details !== undefined) {
    const { cachePath, ...more } = details as Record<string, unknown>
    next.details = {
      ...(colorOf ? withoutColors(more) : more),
      ...(cachePath !== undefined && { cachePath: partNow(cachePath) }),
    }
  }
  if (!colorOf) return { kind, value: next }
  const { rest: _, ...plain } = withoutColors(next)
  return {
    kind,
    value: kind === 'chart' ? { ...plain, themeColors: 0 } : { ...plain, rest: next.rest },
  }
}

export const appendedNames = (
  names: readonly NameContents[],
  tracks: readonly Track[],
  { sheets }: Book,
  by: AppendedWorkbook,
): Item[] =>
  names.map(({ name, formula, sheet, rest }) => ({
    kind: 'name',
    value: {
      name:
        sheet === undefined && !isOfExcel(name)
          ? (by.names.names.get(name.toLowerCase()) ?? name)
          : name,
      formula: appendedFormula(
        formula,
        by.names,
        sheet === undefined ? undefined : sheets[sheet]!.name,
      ),
      on: sheet === undefined ? null : tracks[sheet]!,
      rest,
    },
  }))
