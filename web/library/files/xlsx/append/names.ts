import {
  formatSheetQualifier,
  renameSheetInFormula,
} from '@genoffice/xlsx-gateway/gateway/xlsx-sheets'
import type { NewNames } from '../move'

const MOST_LETTERS = 31

export function sheetNames(
  ours: readonly string[],
  theirs: readonly string[],
): ReadonlyMap<string, string> {
  return freeNames(ours, theirs, (name, number) => {
    const suffix = ` (${number})`
    const start = name.slice(0, MOST_LETTERS - suffix.length).replace(/[\uD800-\uDBFF]$/, '')
    return `${start}${suffix}`
  })
}

/** Defined names and tables share their names: `Rate_2`, `Table1_2`. */
export const definedNames = (
  ours: readonly string[],
  theirs: readonly string[],
  ofTheirSheets: readonly string[],
) => freeNames(ours, theirs, (name, number) => `${name}_${number}`, ofTheirSheets)

function freeNames(
  ours: readonly string[],
  theirs: readonly string[],
  numbered: (name: string, number: number) => string,
  avoided: readonly string[] = [],
): ReadonlyMap<string, string> {
  const taken = new Set(ours.map(lower))
  const said = new Set([...theirs, ...avoided].map(lower))
  const renamed = new Map<string, string>()
  for (const name of theirs) {
    let own = name
    for (let number = 2; taken.has(lower(own)) || (own !== name && said.has(lower(own))); number++)
      own = numbered(name, number)
    taken.add(lower(own))
    if (own !== name) renamed.set(lower(name), own)
  }
  return renamed
}

export const OF_FUNCTION = /^_xl(?:fn|pm|ws|udf)\./i
export const lower = (name: string) => name.toLowerCase()

const LETTER = String.raw`[\p{L}\p{M}\p{N}_.\\?·・]`
const COLUMN = '(?:[A-Za-z]{1,2}|[A-Wa-w][A-Za-z]{2}|[Xx](?:[A-Ea-e][A-Za-z]|[Ff][A-Da-d]))'
const ROW =
  '(?:[1-9]\\d{0,5}|10[0-3]\\d{4}|104[0-7]\\d{3}|1048[0-4]\\d{2}|10485[0-6]\\d|104857[0-6])'
const COLUMNS = String.raw`\[(?:'.|[^\[\]']|\[(?:'.|[^\[\]'])*\])*\]`
const TOKEN = new RegExp(
  [
    '"(?:[^"]|"")*"',
    String.raw`#[A-Z_]+(?:/[0A])?[!?]?`,
    String.raw`(?<sheet>'(?:[^']|'')+'|(?:\[[^\[\]]*\])?${LETTER}+(?::${LETTER}+)?|\[\d+\])!`,
    COLUMNS,
    String.raw`(?:\$?${COLUMN}\$?${ROW}|\$?${COLUMN}:\$?${COLUMN})(?!${LETTER}|\s*\()`,
    String.raw`(?<name>(?!\p{N})${LETTER}+)(?<call>\s*\()?`,
    String.raw`\p{N}${LETTER}*(?:[eE][+-]?\d+)?`,
    '.',
  ].join('|'),
  'gsu',
)
const OTHER_BOOK = /^\[(\d+)\]/

const NAME = new RegExp(`^${LETTER}+$`, 'u')
export const isReadable = (name: string) => NAME.test(name)

export function renamed(formula: string, by: NewNames, on?: string): string {
  const { names, called, local, others } = by
  let before: string | undefined | null
  const own = formula.replace(TOKEN, (token, ...rest) => {
    const { sheet, name, call } = rest.at(-1) as Record<string, string | undefined>
    if (sheet !== undefined) {
      const plain = sheet.replace(/^'(.*)'$/s, '$1').replaceAll("''", "'")
      const other = Number(OTHER_BOOK.exec(plain)?.[1] ?? 0)
      before = other ? null : plain.replace(OTHER_BOOK, '')
      return other ? token.replace(`[${other}]`, `[${other + others}]`) : token
    }
    const sheetBefore = before
    before = undefined
    if (name === undefined || sheetBefore === null) return token
    const key = lower(name)
    const next = names.get(key)
    if (next === undefined || (call !== undefined && !called.has(key))) return token
    return local.get(lower(sheetBefore ?? on ?? ''))?.has(key) ? token : next + (call ?? '')
  })
  return renameSheetInFormula(own, by.sheets)
}

type Used = { name: string; sheet?: string; isCalled: boolean }
/** The names in a formula, each with the sheet that is named in front of it. */
export function namesUsedIn(formula: string): Used[] {
  const used: Used[] = []
  let before: string | undefined
  for (const { groups = {} } of formula.matchAll(TOKEN)) {
    const { sheet, name, call } = groups
    const plain = before?.replace(OTHER_BOOK, '')
    if (name !== undefined && !(Number(OTHER_BOOK.exec(before ?? '')?.[1]) > 0))
      used.push({
        name: lower(name),
        ...(plain !== undefined && { sheet: lower(plain) }),
        isCalled: call !== undefined,
      })
    before = sheet?.replace(/^'(.*)'$/s, '$1').replaceAll("''", "'")
  }
  return used
}

/** Excel takes a place without the quotes that the same name needs in a formula. */
export const placeWithQuotes = (place: string) =>
  place.replace(/^([^'].*)(?=!)/s, (sheet) => formatSheetQualifier(sheet))

export const escapedPlace = (place: string) =>
  encodeURI(place).replaceAll('#', '%23').replaceAll('+', '%2B')

export const renamedPlace = (place: string, by: NewNames, on?: string): string => {
  const said = placeWithQuotes(place)
  const own = renamed(said, by, on)
  return own === said ? place : own
}
