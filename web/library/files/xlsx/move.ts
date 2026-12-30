import type { Area, Spot } from './book'

/**
 * What becomes of references when cells move or names change, worked out without GenOffice's code
 * for the same: its results are compared with these.
 */
export type Move = { axis: 'row' | 'column'; start: number; delta: number }
type End = { row?: number; column?: number; isRowFixed: boolean; isColumnFixed: boolean }
/** A reference has one end or two, and only the sheet when a name or an error follows it. */
type Reference = { sheet?: string; sheetAgain?: string; ends: readonly End[] }
type Part = string | Reference

export const MOST_ROWS = 1_048_576
export const MOST_COLUMNS = 16_384
export const keyOf = ({ row, column }: Spot) => row * MOST_COLUMNS + column

const LETTER = String.raw`[\p{L}\p{M}\p{N}_.\\?·・]`
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?[1-9]\d{0,6}`
const COLUMNS = String.raw`\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}`
const ROWS = String.raw`\$?[1-9]\d{0,6}:\$?[1-9]\d{0,6}`
const SHEET = `(?:'(?:[^']|'')+'|(?!${CELL}:)(?:\\[[^\\[\\]]*\\])?${LETTER}+(?::${LETTER}+)?|\\[[^\\[\\]]+\\])!`
const TEXT = '"(?:[^"]|"")*"'
const COLUMN_NAMES = String.raw`\[(?:'.|[^\[\]']|\[(?:'.|[^\[\]'])*\])*\]`
const ERROR = String.raw`#[A-Z_]+(?:/[0A])?[!?]?`
const PART = new RegExp(
  `(?<other>${TEXT}|${ERROR})|(?<sheet>${SHEET})?(?<first>${COLUMNS}|${ROWS}|${CELL})(?::(?<again>${SHEET})?(?<last>${CELL}))?(?!${LETTER}|[(!$])|(?<alone>${SHEET})|${COLUMN_NAMES}|(?:${LETTER}|\\$)+|.`,
  'gsu',
)
const COLUMNS_ONLY = new RegExp(`^${COLUMN_NAMES}$`, 's')

const numberOf = (letters: string) =>
  [...letters.toUpperCase()].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1
const lettersOf = (column: number): string =>
  (column >= 26 ? lettersOf(Math.floor(column / 26) - 1) : '') +
  String.fromCharCode(65 + (column % 26))

function endOf(text: string): End {
  const [, fixedColumn, letters, fixedRow, digits] = /^(\$?)([A-Za-z]*)(\$?)(\d*)$/.exec(text)!
  return {
    ...(letters && { column: numberOf(letters) }),
    ...(digits && { row: Number(digits) - 1 }),
    isColumnFixed: fixedColumn === '$' && letters !== '',
    isRowFixed: fixedRow === '$' || (fixedColumn === '$' && letters === ''),
  }
}
const isOnSheet = ({ row = 0, column = 0 }: End) => row < MOST_ROWS && column < MOST_COLUMNS
const sheetOf = (qualifier: string | undefined) =>
  qualifier
    ?.slice(0, -1)
    .replace(/^'(.*)'$/s, '$1')
    .replaceAll("''", "'")

function partsOf(formula: string): Part[] {
  return [...formula.matchAll(PART)].flatMap(({ 0: text, groups = {} }): Part | Part[] => {
    const { other, sheet, first, again, last, alone } = groups
    if (other !== undefined) return text
    if (alone !== undefined) return { sheet: sheetOf(alone), ends: [] }
    if (first === undefined) return text
    const ends = [...first.split(':'), ...(last === undefined ? [] : [last])].map(endOf)
    if (!ends.every(isOnSheet))
      return sheet ? [{ sheet: sheetOf(sheet), ends: [] }, text.slice(sheet.length)] : text
    return { sheet: sheetOf(sheet), ...(again && { sheetAgain: sheetOf(again) }), ends }
  })
}

const NEEDS_NO_QUOTES = /^(?![\p{N}.]|(?:TRUE|FALSE)$)[\p{L}\p{M}\p{N}_.・]+$/iu
const LIKE_A_CELL = /^(?:[A-Za-z]{1,3}\d+|[Rr]\d*(?:[Cc]\d*)?|[Cc]\d*)$/
const qualifierOf = (sheet: string | undefined) =>
  sheet === undefined
    ? ''
    : NEEDS_NO_QUOTES.test(sheet) && !LIKE_A_CELL.test(sheet)
      ? `${sheet}!`
      : `'${sheet.replaceAll("'", "''")}'!`
const labelOfEnd = ({ row, column, isRowFixed, isColumnFixed }: End) =>
  (column === undefined ? '' : (isColumnFixed ? '$' : '') + lettersOf(column)) +
  (row === undefined ? '' : (isRowFixed ? '$' : '') + (row + 1))
const written = (parts: readonly Part[]) =>
  parts
    .map((part) =>
      typeof part === 'string'
        ? part
        : qualifierOf(part.sheet) +
          part.ends
            .map((end, at) => (at ? qualifierOf(part.sheetAgain) : '') + labelOfEnd(end))
            .join(':'),
    )
    .join('')

const changed = (formula: string, change: (reference: Reference) => Part) =>
  written(partsOf(formula).map((part) => (typeof part === 'string' ? part : change(part))))

const inOrder = ([one, other]: readonly End[]): readonly [End, End] => {
  const [a, b] = [one!, other!]
  const [isRowTurned, isColumnTurned] = [
    (a.row ?? 0) > (b.row ?? 0),
    (a.column ?? 0) > (b.column ?? 0),
  ]
  const [top, bottom] = isRowTurned ? [b, a] : [a, b]
  const [left, right] = isColumnTurned ? [b, a] : [a, b]
  const corner = (rows: End, columns: End) => ({
    ...(rows.row !== undefined && { row: rows.row }),
    ...(columns.column !== undefined && { column: columns.column }),
    isRowFixed: rows.isRowFixed,
    isColumnFixed: columns.isColumnFixed,
  })
  return [corner(top, left), corner(bottom, right)]
}

/** The same formula in one spelling. Excel shows the newer functions without their marks. */
export const spelled = (formula: string): string =>
  written(
    partsOf(formula.replaceAll('\r\n', '\n')).map((part, at, parts) =>
      typeof part === 'string'
        ? (parts[at + 1] === '(' ? part.toUpperCase() : part).replace(/^(?:_XLFN\.|_XLWS\.)+/i, '')
        : part.ends.length === 2
          ? { ...part, ends: inOrder(part.ends) }
          : part,
    ),
  )

const mostOf = (axis: Move['axis']) => (axis === 'row' ? MOST_ROWS : MOST_COLUMNS)

export function indexAfter(index: number, { start, delta }: Move): number | undefined {
  if (index < start) return index
  return index < start - delta ? undefined : index + delta
}

/** Neither a deleted line nor one that is pushed off the sheet has a place. */
export function lineAfter(line: number, move: Move): number | undefined {
  const next = indexAfter(line, move)
  return next !== undefined && next < mostOf(move.axis) ? next : undefined
}

function spanAfter(
  [first, last]: readonly [number, number],
  { axis, start, delta }: Move,
): readonly [number, number] | undefined {
  const most = mostOf(axis) - 1
  const from = first < start ? first : Math.max(first + delta, start)
  const to = last < start ? last : Math.max(last + delta, start - 1)
  return from > to || from > most ? undefined : [from, Math.min(to, most)]
}
export function areaAfter(area: Area, move: Move): Area | undefined {
  const [start, end] =
    move.axis === 'row'
      ? (['startRow', 'endRow'] as const)
      : (['startColumn', 'endColumn'] as const)
  const span = spanAfter([area[start], area[end]], move)
  return span && { ...area, [start]: span[0], [end]: span[1] }
}

export const NOWHERE = -1
/**
 * A rule and a name count from a first cell, and go around the end of the sheet: seen from A1,
 * A1048576 is the cell above.
 */
function aroundTheEnd({ ends, ...reference }: Reference, move: Move, countsFrom: number) {
  const { axis, start, delta } = move
  const [end] = ends
  const isFixed = axis === 'row' ? end!.isRowFixed : end!.isColumnFixed
  if (ends.length !== 1 || isFixed || delta < 0) return
  const at = (end![axis]! + (countsFrom >= start ? delta : 0)) % mostOf(axis)
  return { ...reference, ends: [{ ...end!, [axis]: at }] }
}

function referenceAfter(reference: Reference, move: Move, countsFrom?: number): Part {
  const { axis } = move
  if (!reference.ends.length || reference.ends[0]![axis] === undefined) return reference
  const [first, last = first] =
    reference.ends.length === 2 ? inOrder(reference.ends) : reference.ends
  const span = spanAfter([first![axis]!, last![axis]!], move)
  if (!span) {
    const around = countsFrom === undefined ? undefined : aroundTheEnd(reference, move, countsFrom)
    return around ?? `${qualifierOf(reference.sheet)}#REF!`
  }
  const ends = [
    { ...first!, [axis]: span[0] },
    { ...last!, [axis]: span[1] },
  ]
  return { ...reference, ends: reference.ends.length === 2 ? ends : ends.slice(0, 1) }
}

const isSame = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()
export type Moved = { formula: string; isChanged: boolean; isLost: boolean }

/** `isOn` is a formula on the sheet of which the cells move: it has references without a sheet. */
export function formulaAfter(
  formula: string,
  move: Move,
  isOn: boolean,
  sheet: string,
  countsFrom?: number,
): Moved {
  let [isChanged, isLost] = [false, false]
  const next = changed(formula, (reference) => {
    if (reference.sheet === undefined ? !isOn : !isSame(reference.sheet, sheet)) return reference
    const after = referenceAfter(reference, move, countsFrom)
    if (typeof after === 'string') isLost = true
    isChanged ||= written([after]) !== written([reference])
    return after
  })
  return { formula: isChanged ? next : formula, isChanged, isLost }
}

export const formulaFor = (formula: string, by: Spot): string =>
  changed(formula, (reference) => {
    const ends = reference.ends.map((end) => ({
      ...end,
      ...(end.row !== undefined && !end.isRowFixed && { row: end.row + by.row }),
      ...(end.column !== undefined && !end.isColumnFixed && { column: end.column + by.column }),
    }))
    const isIn = ends.every(
      (end) => (end.row ?? 0) >= 0 && (end.column ?? 0) >= 0 && isOnSheet(end),
    )
    return isIn ? { ...reference, ends } : `${qualifierOf(reference.sheet)}#REF!`
  })

/** The names of the sheets in front of references. `Jan:Mar` stands for all sheets between two. */
export const sheetsIn = (formula: string): string[] => [
  ...new Map(
    partsOf(formula)
      .flatMap((part) => (typeof part === 'string' ? [] : [part.sheet, part.sheetAgain]))
      .flatMap((sheet) => (sheet === undefined ? [] : [[sheet.toLowerCase(), sheet] as const])),
  ).values(),
]
export function withSheets(formula: string, names: ReadonlyMap<string, string>): string {
  const nameOf = (sheet: string | undefined) => {
    if (sheet === undefined || sheet.includes('[')) return sheet
    const whole = names.get(sheet.toLowerCase())
    return (
      whole ??
      sheet
        .split(':')
        .map((each) => names.get(each.toLowerCase()) ?? each)
        .join(':')
    )
  }
  if (!sheetsIn(formula).some((sheet) => nameOf(sheet) !== sheet)) return formula
  return changed(formula, ({ sheet, sheetAgain, ends }) => ({
    sheet: nameOf(sheet),
    ...(sheetAgain !== undefined && { sheetAgain: nameOf(sheetAgain) }),
    ends,
  }))
}

export function areaIn(reference: string): Area {
  const [first, last = first] = reference.replaceAll('$', '').split(':').map(endOf)
  const { row = 0, column = 0 } = first!
  const { row: endRow = MOST_ROWS - 1, column: endColumn = MOST_COLUMNS - 1 } = last!
  return {
    startRow: Math.min(row, endRow),
    endRow: Math.max(row, endRow),
    startColumn: Math.min(column, endColumn),
    endColumn: Math.max(column, endColumn),
  }
}
export const areasIn = (references: string): Area[] =>
  references.trim().split(/\s+/).filter(Boolean).map(areaIn)

type Source = { sheet?: string; area: Area }
const sourceOf = ({ sheet, ends }: Reference): Source => ({
  ...(sheet !== undefined && { sheet }),
  area: areaIn(ends.map(labelOfEnd).join(':')),
})
export const referencesIn = (formula: string): Source[] =>
  partsOf(formula).flatMap((part) =>
    typeof part === 'string' || !part.ends.length ? [] : sourceOf(part),
  )
/** The areas that a list of references names, or nothing when it is more than that. */
export function sourcesIn(formula: string): Source[] | undefined {
  const parts = partsOf(formula.trim().replace(/^\((.*)\)$/s, '$1')).filter(
    (part) => typeof part !== 'string' || !/^[,\s]$/.test(part),
  )
  const isList = parts.every((part) => typeof part !== 'string' && part.ends.length)
  return parts.length && isList ? referencesIn(formula) : undefined
}

const followedBy = (parts: readonly Part[], at: number) => {
  const next = parts[at + 1]
  return typeof next === 'string' ? next : ''
}
export const withTables = (formula: string, names: ReadonlyMap<string, string>): string =>
  written(
    partsOf(formula).map((part, at, parts) => {
      const before = parts[at - 1]
      const isNamed = typeof before === 'object' && !before.ends.length
      return typeof part !== 'string' || isNamed || followedBy(parts, at) === '('
        ? part
        : (names.get(part.toLowerCase()) ?? part)
    }),
  )

export type NewNames = {
  sheets: ReadonlyMap<string, string>
  names: ReadonlyMap<string, string>
  called: ReadonlySet<string>
  local: ReadonlyMap<string, ReadonlySet<string>>
  others: number
}
const OTHER_BOOK = /\[([1-9]\d*)\]/
export function appendedFormula(formula: string, by: NewNames, on?: string): string {
  const { sheets, names, called, local, others } = by
  const sheetNow = (sheet: string) =>
    OTHER_BOOK.test(sheet)
      ? sheet.replace(OTHER_BOOK, (_, number: string) => `[${Number(number) + others}]`)
      : sheet
          .split(':')
          .map((each) => sheets.get(each.toLowerCase()) ?? each)
          .join(':')
  return written(
    partsOf(formula).map((part, at, parts) => {
      if (typeof part !== 'string') {
        const { sheet, sheetAgain, ends } = part
        return {
          ends,
          ...(sheet !== undefined && { sheet: sheetNow(sheet) }),
          ...(sheetAgain !== undefined && { sheetAgain: sheetNow(sheetAgain) }),
        }
      }
      const before = parts[at - 1]
      const own = typeof before === 'object' && !before.ends.length ? before.sheet : on
      const key = part.toLowerCase()
      const isOther = own !== undefined && own !== on && OTHER_BOOK.test(own)
      const isKept =
        isOther ||
        local.get((own ?? '').toLowerCase())?.has(key) ||
        (followedBy(parts, at) === '(' && !called.has(key))
      return isKept ? part : (names.get(key) ?? part)
    }),
  )
}

const unquoted = (column: string) => column.replace(/'(.)/gs, '$1').toLowerCase()
const COLUMN_IN_LIST = /(?<=[[,:\s@])\[((?:'.|[^[\]'])*)\]/gs
const isAfterName = (parts: readonly Part[], at: number) => {
  const before = parts[at - 1]
  return typeof before === 'string' && /[\p{L}\p{M}\p{N}_.\\]$/u.test(before)
}
/** Inside of a table its columns can stand without its name, and then they are taken for its own. */
function isColumnsOf(table: string, parts: readonly Part[], at: number): boolean {
  const [before, part] = [parts[at - 1], parts[at]]
  if (typeof part !== 'string' || !COLUMNS_ONLY.test(part)) return false
  return !isAfterName(parts, at) || isSame(before as string, table)
}
/** What is left of a formula when a table goes, or some of its columns, by their names in lowercase. */
export function withoutTable(formula: string, table: string, gone?: ReadonlySet<string>): string {
  const parts = partsOf(formula)
  const isColumns = (at: number) => isColumnsOf(table, parts, at)
  const isGone = (at: number) => {
    if (!isColumns(at)) return false
    const inside = (parts[at] as string).slice(1, -1)
    const columns = /^@?\[/.test(inside)
      ? [...(parts[at] as string).matchAll(COLUMN_IN_LIST)].map(([, column]) => column!)
      : [inside.replace(/^@/, '')]
    return !gone || columns.some((column) => gone.has(unquoted(column)))
  }
  return written(
    parts.flatMap((part, at) => {
      const isNamed = (at: number) => isAfterName(parts, at)
      if (isGone(at)) return isNamed(at) ? [] : '#REF!'
      if (isGone(at + 1) && isNamed(at + 1)) return '#REF!'
      const isWhole = !gone && typeof part === 'string' && isSame(part, table) && !isColumns(at + 1)
      return isWhole && followedBy(parts, at) !== '(' ? '#REF!' : part
    }),
  )
}

const NEEDS_BRACKETS = /^\s|\s$|[^\p{L}\p{M}\p{N}_ ]/u
const NEEDS_BRACKETS_IN_ROW = /^\p{N}|[^\p{L}\p{M}\p{N}_]/u
/** New names for columns of a table, by the old ones in lowercase: Stock[Count], Stock[[#All],[Count]]. */
export function withColumns(
  formula: string,
  table: string,
  names: ReadonlyMap<string, string>,
): string {
  const nameOf = (column: string) => names.get(unquoted(column))
  const quoted = (column: string) => column.replace(/[[\]#'@]/g, "'$&")
  const renamed = (columns: string) => {
    const [, isThisRow = '', inside = ''] = /^\[(@?)(.*)\]$/s.exec(columns)!
    if (inside.startsWith('['))
      return columns.replace(COLUMN_IN_LIST, (whole, column: string) => {
        const next = column.startsWith('#') ? undefined : nameOf(column)
        return next === undefined ? whole : `[${quoted(next)}]`
      })
    const next = nameOf(inside)
    if (next === undefined) return columns
    return `[${isThisRow}${(isThisRow ? NEEDS_BRACKETS_IN_ROW : NEEDS_BRACKETS).test(next) ? `[${quoted(next)}]` : next}]`
  }
  return written(
    partsOf(formula).map((part, at, parts) =>
      isColumnsOf(table, parts, at) ? renamed(part as string) : part,
    ),
  )
}
