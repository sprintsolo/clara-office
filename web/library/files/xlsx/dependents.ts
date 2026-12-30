import { parseRange } from '@genoffice/xlsx-gateway/domain/cell-address'
import { splitFormulaForRewrite } from '@genoffice/xlsx-gateway/domain/formula-shift'
import {
  FORMULA_REFERENCE_PATTERN,
  SHEET_QUALIFIER,
  sheetNameFromQualifier,
} from '@genoffice/xlsx-gateway/gateway/xlsx-structure'
import type { Area, Book } from './book'
import { MOST_COLUMNS, MOST_ROWS } from './move'
import { areaAt, isWithin, meets } from './places'

export type Located = { sheet: string; row: number; column: number }
type Region = { sheet: string; area: Area }
/** `isOpen` is a formula of which the text does not say all that it depends on. */
type Reads = { regions: Region[]; isOpen: boolean; isByText: boolean; names: Set<string> }

const DEPENDS_ON_MORE =
  /^(?:_xlfn\.)?(?:INDIRECT|OFFSET|ROW|ROWS|COLUMN|COLUMNS|CELL|INFO|SHEET|SHEETS|FORMULATEXT|GETPIVOTDATA|SUBTOTAL|AGGREGATE|NOW|TODAY|RAND|RANDBETWEEN|RANDARRAY)$/i
const SIZED_BY_ANOTHER = /(?<![\p{L}\p{N}_.])(?:SUMIF|AVERAGEIF)\s*\(/iu
const IDENTIFIER = /(?<![\p{L}\p{M}\p{N}_.・\\])([\p{L}_\\][\p{L}\p{M}\p{N}_.・\\]*)(\s*\()?/gu
const QUALIFIER = new RegExp(SHEET_QUALIFIER, 'gu')
const ERRORS = /#(?:REF!|DIV\/0!|N\/A|NAME\?|NULL!|NUM!|VALUE!|SPILL!|CALC!)/g

function areaOf(token: string): Area {
  const [first = '', last = first] = token.replaceAll('$', '').toUpperCase().split(':')
  if (/^\d/.test(first)) return parseRange(`A${first}:XFD${last}`)
  if (/^[A-Z]+$/.test(first)) return parseRange(`${first}1:${last}${MOST_ROWS}`)
  return parseRange(`${first}:${last}`)
}

export const sameName = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()

export function sizesIn(formula: string): string {
  const sizes: string[] = []
  splitFormulaForRewrite(formula).forEach((part, at) => {
    if (at % 2 === 0)
      for (const [, , , token] of part.matchAll(FORMULA_REFERENCE_PATTERN))
        sizes.push(sizeOf(areaOf(token!)))
  })
  return sizes.join(' ')
}

const sizeOf = ({ startRow, endRow, startColumn, endColumn }: Area) =>
  `${endRow - startRow},${endColumn - startColumn}`
type NamedSize = { name: string; size: string; sheetIndex?: number }
export const namedSizesIn = ({ sheets, definedNames }: Book): NamedSize[] => [
  ...definedNames.map(({ formula, ...more }) => ({ ...more, size: sizesIn(formula) })),
  ...sheets.flatMap(({ tables }) =>
    tables.flatMap(({ name, range }) => (name ? { name, size: sizeOf(range) } : [])),
  ),
]

function readsOf(book: Book, formula: string, at: Located, seen: readonly string[] = []): Reads {
  const reads: Reads = { regions: [], isOpen: false, isByText: false, names: new Set() }
  const tables = book.sheets.flatMap(({ name: sheet, tables }) =>
    tables.map(({ name, range }) => ({ name, sheet, area: range })),
  )
  const sheetsNamed = (qualifier: string | undefined): string[] => {
    if (qualifier === undefined) return [at.sheet]
    const name = sheetNameFromQualifier(qualifier)
    if (name.includes('[')) return []
    const ends = name
      .split(':')
      .map((each) => book.sheets.findIndex((sheet) => sameName(sheet.name, each)))
      .sort((a, b) => a - b)
    return book.sheets.slice(ends[0], ends.at(-1)! + 1).map((sheet) => sheet.name)
  }
  const parts = splitFormulaForRewrite(formula)
  parts.forEach((part, index) => {
    if (index % 2 === 1) {
      if (!part.startsWith('[') || /[\p{L}\p{N}_.]$/u.test(parts[index - 1]!)) return
      const around = tables.find(
        ({ sheet, area }) => sheet === at.sheet && isWithin(areaAt(at), area),
      )
      if (around) {
        reads.regions.push(around)
        reads.names.add(around.name?.toLowerCase() ?? '')
      } else reads.isOpen = true
      return
    }
    const rest = part
      .replace(
        FORMULA_REFERENCE_PATTERN,
        (_, lead: string, qualifier: string | undefined, token) => {
          for (const sheet of sheetsNamed(qualifier))
            reads.regions.push({ sheet, area: areaOf(token) })
          return `${lead} `
        },
      )
      .replace(ERRORS, ' ')
      .replace(QUALIFIER, ' ')
    if (/[#:]/.test(rest)) reads.isOpen = true
    for (const [, name, call] of rest.matchAll(IDENTIFIER)) {
      if (call) {
        if (DEPENDS_ON_MORE.test(name!)) reads.isOpen = true
        if (/^INDIRECT$/i.test(name!)) reads.isByText = true
        continue
      }
      if (/^(?:TRUE|FALSE)$/i.test(name!)) continue
      reads.names.add(name!.toLowerCase())
      const table = tables.find((each) => each.name && sameName(each.name, name!))
      const names = book.definedNames.filter((each) => sameName(each.name, name!))
      if (table) reads.regions.push(table)
      else if (!names.length || seen.includes(name!.toLowerCase())) reads.isOpen = true
      for (const { formula, sheetIndex } of table ? [] : names) {
        const sheet = book.sheets[sheetIndex ?? -1]?.name ?? at.sheet
        const more = readsOf(book, formula, { ...at, sheet }, [...seen, name!.toLowerCase()])
        reads.regions.push(...more.regions)
        reads.isOpen ||= more.isOpen
        reads.isByText ||= more.isByText
        for (const each of more.names) reads.names.add(each)
      }
    }
  })
  if (parts.some((part, index) => index % 2 === 0 && SIZED_BY_ANOTHER.test(part)))
    reads.regions = asLargeAsTheLargest(reads.regions)
  return reads
}
/** SUMIF adds as many cells as it looks at, wherever the range to add ends. */
function asLargeAsTheLargest(regions: readonly Region[]): Region[] {
  const rows = Math.max(...regions.map(({ area }) => area.endRow - area.startRow))
  const columns = Math.max(...regions.map(({ area }) => area.endColumn - area.startColumn))
  return regions.map(({ sheet, area }) => ({
    sheet,
    area: {
      ...area,
      endRow: Math.min(area.startRow + rows, MOST_ROWS - 1),
      endColumn: Math.min(area.startColumn + columns, MOST_COLUMNS - 1),
    },
  }))
}

export type Formula = Located & { formula: string; area: Area }
const keyOf = ({ sheet, row, column }: Located) => `${sheet}\0${row * MOST_COLUMNS + column}`
const FEW_CELLS = 64
export const cellsIn = ({ sheet, area }: Region): Located[] => {
  const cells: Located[] = []
  for (let row = area.startRow; row <= area.endRow; row++)
    for (let column = area.startColumn; column <= area.endColumn; column++)
      cells.push({ sheet, row, column })
  return cells
}
const countIn = ({ area }: Region) =>
  (area.endRow - area.startRow + 1) * (area.endColumn - area.startColumn + 1)

export class Dependents {
  private readonly byCell = new Map<string, Formula[]>()
  private readonly byRegion = new Map<string, { area: Area; formula: Formula }[]>()
  private readonly reads: { region: Region; formula: Formula }[] = []
  readonly open: Formula[] = []
  readonly byText = new Set<Formula>()
  private readonly byName: { names: ReadonlySet<string>; formula: Formula }[] = []

  constructor(book: Book, formulas: readonly Formula[]) {
    for (const formula of formulas) {
      const { regions, isOpen, isByText, names } = readsOf(book, formula.formula, formula)
      if (isOpen) this.open.push(formula)
      if (isByText) this.byText.add(formula)
      if (names.size) this.byName.push({ names, formula })
      for (const region of regions) {
        this.reads.push({ region, formula })
        if (countIn(region) <= FEW_CELLS)
          for (const cell of cellsIn(region)) push(this.byCell, keyOf(cell), formula)
        else push(this.byRegion, region.sheet, { area: region.area, formula })
      }
    }
  }

  withNames = (isMeant: (name: string) => boolean): Formula[] =>
    this.byName.flatMap(({ names, formula }) => ([...names].some(isMeant) ? formula : []))

  withWholeLinesThatShrank = (lost: Record<'rows' | 'columns', ReadonlySet<string>>): Formula[] =>
    [...this.byRegion].flatMap(([sheet, regions]) =>
      regions.flatMap(({ area, formula }) =>
        (lost.rows.has(sheet) && area.startRow === 0 && area.endRow === MOST_ROWS - 1) ||
        (lost.columns.has(sheet) && area.startColumn === 0 && area.endColumn === MOST_COLUMNS - 1)
          ? formula
          : [],
      ),
    )

  meeting = ({ sheet, area }: Region): Formula[] =>
    this.reads.flatMap(({ region, formula }) =>
      region.sheet === sheet && meets(region.area, area) ? formula : [],
    )

  of(cells: Iterable<Located>, formulas: Iterable<Formula>): Set<Formula> {
    const found = new Set(formulas)
    const seen = new Set<string>()
    const next: Located[] = []
    const add = (cell: Located) => {
      if (seen.has(keyOf(cell))) return
      seen.add(keyOf(cell))
      next.push(cell)
    }
    for (const cell of cells) add(cell)
    for (const formula of found) cellsIn(formula).forEach(add)
    for (let cell = next.pop(); cell; cell = next.pop()) {
      const around = (this.byRegion.get(cell.sheet) ?? []).filter(({ area }) =>
        isWithin(areaAt(cell!), area),
      )
      for (const formula of [
        ...(this.byCell.get(keyOf(cell)) ?? []),
        ...around.map(({ formula }) => formula),
      ]) {
        if (found.has(formula)) continue
        found.add(formula)
        cellsIn(formula).forEach(add)
      }
    }
    return found
  }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const all = map.get(key)
  if (all) all.push(value)
  else map.set(key, [value])
}
