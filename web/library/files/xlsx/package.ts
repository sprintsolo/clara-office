import { assertZipInflatesWithinLimits } from '@genoffice/zip-gate'
import { strFromU8, unzipSync } from 'fflate'
import { partOf } from '../links'
import type { Area, Spot } from './book'
import { areaIn } from './move'
import { childOf, childrenOf, elementOf } from './xml'

type Link = { id: string; type: string; target: string; targetMode?: string }
export type Package = {
  bytes: Readonly<Record<string, Uint8Array>>
  links: ReadonlyMap<string, ReadonlyMap<string, Link>>
}

const WORKBOOK = 'xl/workbook.xml'
const RELATIONSHIPS = /^(.*?)_rels\/([^/]+)\.rels$/
export async function packageOf(file: Uint8Array): Promise<Package> {
  await assertZipInflatesWithinLimits(file)
  const bytes = Object.fromEntries(
    Object.entries(unzipSync(file)).filter(([name]) => !name.endsWith('/')),
  )
  const links = new Map<string, ReadonlyMap<string, Link>>()
  for (const [name, data] of Object.entries(bytes)) {
    const [, folder, of] = RELATIONSHIPS.exec(name) ?? []
    if (of === undefined) continue
    const found = childrenOf(elementOf(strFromU8(data)), 'Relationship').map(({ attributes }) => {
      const { Id: id = '', Type: type = '', Target: target = '', TargetMode } = attributes
      return [id, { id, type, target, ...(TargetMode && { targetMode: TargetMode }) }] as const
    })
    links.set(folder! + of, new Map(found))
  }
  return { bytes, links }
}
export const linksOf = ({ links }: Package, part: string) => [...(links.get(part)?.values() ?? [])]
export const textIn = ({ bytes }: Package, part: string) =>
  bytes[part] ? strFromU8(bytes[part]) : undefined
export const chartPartsIn = ({ bytes }: Package) =>
  new Set(Object.keys(bytes).filter((name) => /^xl\/charts\/chart[^/]*\.xml$/.test(name)))
export const contentIn =
  ({ bytes }: Package) =>
  (part: string) =>
    bytes[part] && Buffer.from(bytes[part]).toString('base64')

export function sheetPartsIn(file: Package): ReadonlyMap<string, string> {
  const links = file.links.get(WORKBOOK)
  const workbook = elementOf(textIn(file, WORKBOOK) ?? '')
  return new Map(
    childrenOf(childOf(workbook, 'sheets') ?? workbook, 'sheet').flatMap(({ attributes }) => {
      const link = links?.get(attributes['r:id'] ?? '')
      const part = link && partOf(WORKBOOK, link)
      return part ? [[attributes.name ?? '', part] as const] : []
    }),
  )
}

const REFERENCES = /<((?:\w+:)?Fmla\w+)\b[^>]*>([^<]+)<|\s(?:textlink|fmla\w+)="([^"]+)"/g
const BESIDE_A_SHEET = /^xl\/(?:drawings|ctrlProps)\//
/** The references of a sheet that GenOffice leaves as they are when cells move. */
export function fixedReferencesIn(file: Package, sheet: string): string[] {
  const parts = [...(file.links.get(sheet)?.values() ?? [])].map((link) => partOf(sheet, link))
  return parts.flatMap((part) =>
    part && BESIDE_A_SHEET.test(part)
      ? [...(textIn(file, part) ?? '').matchAll(REFERENCES)].flatMap(([, , inside, value]) =>
          decoded(inside ?? value!),
        )
      : [],
  )
}
export const hasDataTable = (file: Package, sheet: string) =>
  /<f\b[^>]*\bt="dataTable"/.test(textIn(file, sheet) ?? '')

const PREFIX = '(?:[^\\s<>/:]+:)?'
const COMMENT_OR_CDATA = /<[!?](?!xml\s)/
const PLAIN_TEXT = `[^<>]*>\\s*<${PREFIX}t(?:\\s[^<>]*)?>(?!(?:\\s|&#\\w+;|_x[\\da-f]{4}_)*<)`
const RICH_OR_EMPTY = new RegExp(`<${PREFIX}(?:r[\\s/>]|si\\b(?!${PLAIN_TEXT}))`, 'i')
const ROW_OR_MORE = new RegExp(
  `<${PREFIX}(?:(row)\\b(?:[^>]*?\\sr\\s*=\\s*["'](\\d+))?|f\\b)|\\st\\s*=\\s*["'](?:str|inlineStr|e)\\b`,
  'g',
)
/**
 * Whether a row between two can hold a cell with a formula, a text in several looks or an empty
 * text. Large sheets are mostly numbers and plain texts.
 */
export function moreThanValuesIn(file: Package) {
  const strings = linksOf(file, WORKBOOK).find(({ type }) => type.endsWith('/sharedStrings'))
  const part = strings && partOf(WORKBOOK, strings)
  const texts = (part && textIn(file, part)) ?? ''
  const inAny = COMMENT_OR_CDATA.test(texts) || RICH_OR_EMPTY.test(texts)
  return (sheet: string): ((startRow: number, endRow: number) => boolean) => {
    const xml = inAny ? '' : (textIn(file, sheet) ?? '')
    if (inAny || COMMENT_OR_CDATA.test(xml)) return () => true
    const rows: number[] = []
    let row: number | undefined
    for (const [, isRow, number] of xml.matchAll(ROW_OR_MORE))
      if (isRow) row = number === undefined ? undefined : Number(number) - 1
      else if (row === undefined) return () => true
      else if (rows.at(-1) !== row) rows.push(row)
    return (startRow, endRow) => rows.some((each) => each >= startRow && each <= endRow)
  }
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}
export const decoded = (xml: string) =>
  xml.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([\da-f]+));/gi, (_, name, decimal, hex) =>
    name ? ENTITIES[name]! : String.fromCodePoint(decimal ? Number(decimal) : parseInt(hex, 16)),
  )
const attribute = (tag: string, name: string) => {
  const [, value] = new RegExp(`\\s${name}="([^"]*)"`).exec(tag) ?? []
  return value === undefined ? undefined : decoded(value)
}

/** GenOffice's engine leaves out what is beyond the last cell that a sheet holds. */
export function mergesIn(file: Package, part: string): Area[] {
  const found = textIn(file, part)?.matchAll(/<(?:[\w.-]+:)?mergeCell\b[^>]*\bref="([^"]+)"/g) ?? []
  return [...found].map(([, ref]) => areaIn(ref!))
}
export function hyperlinksIn(file: Package, part: string): (Spot & { target: string })[] {
  const links = file.links.get(part)
  return [...(textIn(file, part)?.matchAll(/<(?:[\w.-]+:)?hyperlink\b[^>]*>/g) ?? [])].flatMap(
    ([tag]) => {
      const { startRow: row, startColumn: column } = areaIn(attribute(tag, 'ref') ?? 'A1')
      const id = attribute(tag, 'r:id')
      const inside = attribute(tag, 'location')
      const target = id === undefined ? inside && `#${inside}` : links?.get(id)?.target
      return target ? { row, column, target } : []
    },
  )
}
