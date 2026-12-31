/// Modified by clara-office: this file is not in GenOffice.
import { FORMULA_REFERENCE_PATTERN } from '@genoffice/xlsx-gateway/gateway/xlsx-structure'

/// The names that formulas can be calculated with, in lowercase, and what each stands for.
export type CalculatedNames = ReadonlyMap<string, Meaning>
type Meaning = 'value' | 'range' | 'expression'
type DefinedName = { name: string; formula: string }

const every = () => true
const only =
  (...positions: number[]) =>
  (argument: number) =>
    positions.includes(argument)
const RESULT_IS_ONE_VALUE: Readonly<Record<string, (argument: number) => boolean>> = {
  AND: every,
  AVERAGE: every,
  AVERAGEIF: only(0, 2),
  AVERAGEIFS: (argument) => argument === 0 || argument % 2 === 1,
  COLUMNS: every,
  CONCAT: every,
  COUNT: every,
  COUNTA: every,
  COUNTBLANK: every,
  COUNTIF: only(0),
  COUNTIFS: (argument) => argument % 2 === 0,
  HLOOKUP: only(1),
  LARGE: only(0),
  MATCH: only(1),
  MAX: every,
  MAXIFS: (argument) => argument === 0 || argument % 2 === 1,
  MEDIAN: every,
  MIN: every,
  MINIFS: (argument) => argument === 0 || argument % 2 === 1,
  OR: every,
  PRODUCT: every,
  RANK: only(1),
  'RANK.AVG': only(1),
  'RANK.EQ': only(1),
  ROWS: every,
  SMALL: only(0),
  STDEV: every,
  'STDEV.P': every,
  'STDEV.S': every,
  STDEVP: every,
  SUBTOTAL: (argument) => argument > 0,
  SUM: every,
  SUMIF: only(0, 2),
  SUMIFS: (argument) => argument === 0 || argument % 2 === 1,
  SUMPRODUCT: every,
  SUMSQ: every,
  VAR: every,
  'VAR.P': every,
  'VAR.S': every,
  VARP: every,
  VLOOKUP: only(1),
}
const TAKES_RANGE = { ...RESULT_IS_ONE_VALUE, INDEX: only(0), XLOOKUP: only(1, 2) }
export const RANGE = '\uFFFF'
export const VALUE = '\uFFFE'
const END_OF_RANGE = /\uFFFE\s*:|:\s*\uFFFE/
const DEPENDS_ON_ITS_CELL = /(?<![\p{L}\p{N}_.])(?:CELL|COLUMN|INDIRECT|ROW)\s*\(/iu
const RELATIVE_END = /:\s*(?!\$[A-Z]{1,3}\$[0-9])\$?[A-Z]{1,3}\$?[0-9]/i
const NAME = /[\p{L}_\\][\p{L}\p{M}\p{N}_.\\?・]*(?![\p{L}\p{M}\p{N}_.\\?・]|\s*\()/gu

const withoutTexts = (formula: string) =>
  formula.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"/g, (quoted) => (quoted[0] === '"' ? '1' : quoted))

function takesRangesOnly(
  formula: string,
  functions: Readonly<Record<string, ((argument: number) => boolean) | undefined>>,
): boolean {
  const open: {
    called: string
    takesRange: (argument: number) => boolean
    argument: number
    gotRange: boolean
  }[] = []
  const parts = formula
    .replace(/\{[^}]*\}/g, '1')
    .matchAll(
      /(?<called>[\p{L}\p{N}_.]*)\(|\)|,(?:(?<whichever>\s*0?\s*)(?=[,)])|)|(?<=[(,]\s*)(?<whole>\uFFFF)(?=\s*[),])|\uFFFF/gu,
    )
  for (const { 0: part, groups } of parts) {
    const inside = open.at(-1)
    if (part === ')') open.pop()
    else if (part.startsWith(',')) {
      if (!inside) continue
      inside.argument += 1
      // `INDEX(Table,0,1)` is a column, not a cell.
      const isPartOfRange = inside.called === 'INDEX' && groups?.whichever !== undefined
      if (isPartOfRange && inside.gotRange) return false
    } else if (part !== RANGE) {
      const called = (groups?.called ?? '').toUpperCase().replace(/^_XLFN\./, '')
      const takesRange = functions[called] ?? (() => false)
      open.push({ called, takesRange, argument: 0, gotRange: false })
    } else if (groups?.whole && inside?.takesRange(inside.argument)) inside.gotRange = true
    else return false
  }
  return true
}

/// Excel takes one cell of each range for `=Cost*Units`, that of its own row, where Univer spills.
/// And Univer puts a definition into a formula without parentheses, so `=Gap*2` is 5-3*2 there.
export function isReadDifferently(formula: string, names: CalculatedNames): boolean {
  if (names.size === 0 && !/[\uFFFE\uFFFF]/.test(formula)) return false
  const marked = withoutTexts(formula)
    .replace(FORMULA_REFERENCE_PATTERN, (_, lead: string) => `${lead}1`)
    .replace(NAME, (name) => {
      const meaning = names.get(name.toLowerCase())
      if (meaning === undefined) return name
      return meaning === 'value' ? VALUE : RANGE
    })
  if (END_OF_RANGE.test(marked)) return true
  const isNameAlone = marked.replace(/^=/, '').trim() === RANGE
  if (isNameAlone) return names.get(formula.replace(/^=/, '').trim().toLowerCase()) !== 'expression'
  return !takesRangesOnly(marked, TAKES_RANGE)
}

function meaningOf(definition: string, names: CalculatedNames): Meaning | null {
  const meaningOfOtherName = names.get(definition.trim().toLowerCase())
  if (meaningOfOtherName) return meaningOfOtherName
  if (DEPENDS_ON_ITS_CELL.test(withoutTexts(definition))) return null
  const marked = withoutTexts(definition).replace(
    FORMULA_REFERENCE_PATTERN,
    (_, lead: string, _sheet, cells: string) => `${lead}${cells.includes(':') ? RANGE : '1'}`,
  )
  if (marked === RANGE) return 'range'
  if (RELATIVE_END.test(marked) || !takesRangesOnly(marked, TAKES_RANGE)) return null
  let outsideCalls = marked
  while (/\([^()]*\)/.test(outsideCalls)) outsideCalls = outsideCalls.replace(/\([^()]*\)/g, '')
  if (outsideCalls.replace(/\{[^}]*\}/g, '').includes(',')) return null
  const functions = [...marked.matchAll(/([\p{L}\p{N}_.]+)\(/gu)].map(([, name]) => name!)
  if (
    /[{:#]/.test(marked) ||
    functions.some((name) => !(name.toUpperCase() in RESULT_IS_ONE_VALUE))
  ) {
    return 'range'
  }
  return /[-+*/^&=<>]/.test(outsideCalls) ? 'expression' : 'value'
}

function hasOnlyFixedReferences(definition: string): boolean {
  if (definition.includes('#REF!')) return false
  return [...withoutTexts(definition.toUpperCase()).matchAll(FORMULA_REFERENCE_PATTERN)].every(
    ([, , sheet, cells]) =>
      sheet !== undefined && !/(?<![$A-Z])[A-Z]|(?<![$0-9])[0-9]/.test(cells ?? ''),
  )
}

/// Left out: a name with several definitions, of which Univer has only one, and a name with a
/// relative reference, which Univer counts from no cell.
export function namesToCalculate<T extends DefinedName>(
  definedNames: readonly T[],
  installed: (defined: T) => boolean,
  keepsCache: (definition: string, names: CalculatedNames) => boolean,
): CalculatedNames {
  const definitions = new Map<string, number>()
  for (const { name } of definedNames) {
    definitions.set(name.toLowerCase(), (definitions.get(name.toLowerCase()) ?? 0) + 1)
  }
  const candidates = definedNames.filter(
    (defined) =>
      installed(defined) &&
      definitions.get(defined.name.toLowerCase()) === 1 &&
      hasOnlyFixedReferences(defined.formula),
  )
  let names: CalculatedNames = new Map()
  for (;;) {
    const more = new Map(
      candidates.flatMap(({ name, formula }) => {
        const meaning = keepsCache(formula, names) ? null : meaningOf(formula, names)
        return meaning ? [[name.toLowerCase(), meaning] as const] : []
      }),
    )
    if (more.size === names.size) return names
    names = more
  }
}
