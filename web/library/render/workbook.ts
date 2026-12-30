import { posix } from 'node:path'
import {
  formatAddress,
  parseRange,
  type RangeBounds,
} from '@genoffice/xlsx-gateway/domain/cell-address'
import { splitSheetRef } from '@genoffice/xlsx-gateway/domain/chart-visual'
import { strFromU8, unzipSync } from 'fflate'
import { decodeNumericCharRefs } from '../../../packages/docx-engine/src/parse-xml-text'
import {
  attrsOf,
  childrenOf,
  nameOf,
  textOf,
  xmlParser,
  type XNode,
} from '../../../packages/docx-engine/src/xml-utils'
import { resolveTarget } from '../../../packages/pptx-engine/src/zip'
import type { SheetPlace } from './contract'
import { plain } from './fonts'

const WORKBOOK = 'xl/workbook.xml'
const NOT_DRAWN = /\/(?:comments|threadedComment|vmlDrawing)$/
const FORMULA_WITHOUT_VALUE =
  /<(?:\/(?:\w+:)?f|(?:\w+:)?f\b[^<>]*\/)>\s*<(?:(?:\w+:)?v\s*(?:\/>|>\s*<\/)|\/)/
const LAST_CELL = { row: 1_048_575, column: 16_383 }

type SheetOfFile = {
  name: string
  part: string
  merged: RangeBounds[]
  sparklines: RangeBounds[]
  /** GenOffice draws no sparkline when it can not read where the values are. */
  hasSparklineToDraw: boolean
  /** GenOffice reads a rule of Excel 2010 only where it adds to a rule of Excel 2007. */
  newerBars: RangeBounds[]
  newerIconSets: RangeBounds[]
  linkedPictures: (RangeBounds | undefined)[]
}

export type WorkbookOfFile = {
  parts: ReadonlySet<string>
  sheets: SheetOfFile[]
  fonts: ReadonlySet<string>
  partsOf(sheet: string): ReadonlySet<string>
  hasFormulaWithoutValue: boolean
}

type Element = { name: string; attributes: Record<string, string>; text: string; all: Element[] }

const withoutPrefix = (name: string) => name.slice(name.indexOf(':') + 1)

/** Every element inside, at any depth, in the order of the file. */
function elementsIn(nodes: readonly XNode[]): Element[] {
  const found: Element[] = []
  const left = nodes.toReversed()
  while (left.length) {
    const node = left.pop()!
    const name = nameOf(node)
    if (name === undefined) continue
    const children = childrenOf(node)
    left.push(...children.toReversed())
    found.push({
      name: withoutPrefix(name),
      attributes: Object.fromEntries(
        Object.entries(attrsOf(node)).map(([key, value]) => [
          withoutPrefix(key),
          decodeNumericCharRefs(value),
        ]),
      ),
      get text() {
        return decodeNumericCharRefs(textOf(node))
      },
      get all() {
        return elementsIn(children)
      },
    })
  }
  return found
}

const parse = (xml = '') => elementsIn(xmlParser.parse(xml) as XNode[])

const named = (elements: readonly Element[], name: string) =>
  elements.filter((element) => element.name === name)

const relationshipsPart = (part: string) =>
  posix.join(posix.dirname(part), '_rels', `${posix.basename(part)}.rels`)

/** The cells of a sheet can be hundreds of megabytes. */
function afterTheCells(sheet: Uint8Array): string {
  const bytes = Buffer.from(sheet.buffer, sheet.byteOffset, sheet.length)
  const [NAME, LONGEST_TAG] = ['sheetData', 100]
  for (let at = bytes.lastIndexOf(NAME); at > 0; at = bytes.lastIndexOf(NAME, at - 1)) {
    const end = at + NAME.length + 1
    const tag = bytes.toString('latin1', Math.max(at - LONGEST_TAG, 0), end)
    if (/<\/?(?:[\w.-]+:)?sheetData[\s/>]$/.test(tag))
      return `<worksheet>${strFromU8(sheet.subarray(bytes.indexOf('>', at) + 1))}`
  }
  return ''
}

export function readWorkbook(source: Uint8Array): WorkbookOfFile {
  const parts = new Set<string>()
  const files = unzipSync(source, {
    filter: ({ name }) =>
      !!parts.add(name) &&
      /^xl\/(?:workbook\.xml|styles\.xml|(?:theme|drawings|charts)\/[^/]*\.xml|.*\.rels)$/.test(
        name,
      ),
  })
  const elements = new Map(
    Object.entries(files).map(([name, bytes]) => [name, parse(strFromU8(bytes))]),
  )
  const targetsOf = (part: string) =>
    named(elements.get(relationshipsPart(part)) ?? [], 'Relationship')
      .filter(({ attributes }) => attributes.TargetMode !== 'External')
      .map(({ attributes: { Id: id = '', Type: type = '', Target: target = '' } }) => ({
        id,
        type,
        part:
          [resolveTarget(part, target), resolveTarget('', target)].find((each) =>
            parts.has(each),
          ) ?? '',
      }))
  const drawnInHeaders = new Set<string>()
  const partsOf = (sheet: string) => {
    const all = new Set([sheet])
    for (const part of all)
      for (const { type, part: target } of targetsOf(part))
        if (!NOT_DRAWN.test(type) || drawnInHeaders.has(target)) all.add(target)
    return all
  }
  const fonts = new Set<string>()
  for (const { name, attributes } of [...elements.values()].flat()) {
    const font = name === 'name' ? attributes.val : attributes.typeface
    if (font) fonts.add(plain(font))
  }
  const targets = new Map(targetsOf(WORKBOOK).map((each) => [each.id, each.part]))
  const sheetsNamed = named(elements.get(WORKBOOK)!, 'sheet')
  const names = new Set(sheetsNamed.map(({ attributes }) => attributes.name))
  let hasFormulaWithoutValue = false
  const sheets = sheetsNamed.map(({ attributes }): SheetOfFile => {
    const part = targets.get(attributes.id!)!
    const { [part]: bytes } = unzipSync(source, { filter: ({ name }) => name === part })
    const end = parse(bytes && afterTheCells(bytes))
    hasFormulaWithoutValue ||= FORMULA_WITHOUT_VALUE.test(
      Buffer.from(bytes ?? []).toString('latin1'),
    )
    for (const { text } of end.filter(({ name }) => /(?:Header|Footer)$/.test(name)))
      for (const [, font] of text.matchAll(/&"([^",]+)/g)) fonts.add(plain(font!))
    const inHeader = named(end, 'legacyDrawingHF').map(({ attributes }) => attributes.id)
    for (const { id, part: drawing } of targetsOf(part))
      if (inHeader.includes(id)) drawnInHeaders.add(drawing)
    const cellsOf = (blocks: readonly Element[]) =>
      blocks.flatMap(({ all }) =>
        named(all, 'sqref')
          .flatMap(({ text }) => text.split(/\s+/))
          .flatMap((range) => boundsOf(range) ?? []),
      )
    const added = new Set(named(end, 'id').map(({ text }) => text.trim()))
    const newerRules = (type: string) =>
      cellsOf(
        named(end, 'conditionalFormatting').filter(({ all }) =>
          named(all, 'cfRule').some(
            ({ attributes: rule }) => rule.type === type && !added.has(rule.id!),
          ),
        ),
      )
    const sparklines = named(end, 'sparkline')
    const isReadable = (ref: string) => {
      const split = splitSheetRef(ref)
      return split ? names.has(split.sheetName) : boundsOf(ref) !== undefined
    }
    return {
      name: attributes.name!,
      part,
      merged: named(end, 'mergeCell').flatMap(
        ({ attributes: { ref = '' } }) => boundsOf(ref) ?? [],
      ),
      sparklines: cellsOf(sparklines),
      hasSparklineToDraw: sparklines.some(({ all }) =>
        named(all, 'f').some(({ text }) => isReadable(text)),
      ),
      newerBars: newerRules('dataBar'),
      newerIconSets: newerRules('iconSet'),
      linkedPictures: targetsOf(part)
        .filter(({ type }) => type.endsWith('/drawing'))
        .flatMap(({ part }) => linkedPicturesIn(elements.get(part) ?? [])),
    }
  })
  return { parts, sheets, fonts, partsOf, hasFormulaWithoutValue }
}

const linkedPicturesIn = (drawing: readonly Element[]): (RangeBounds | undefined)[] =>
  drawing
    .filter(({ name }) => /^(?:twoCell|oneCell|absolute)Anchor$/.test(name))
    .filter(({ all }) =>
      named(all, 'blip').some(({ attributes }) => attributes.link && !attributes.embed),
    )
    .map(({ all }) => {
      const at = (name: string) => named(all, name)[0]?.text
      const [row, column] = [Number(at('row')), Number(at('col'))]
      return Number.isInteger(row) && Number.isInteger(column)
        ? { startRow: row, endRow: row, startColumn: column, endColumn: column }
        : undefined
    })

export function boundsOf(range: string): RangeBounds | undefined {
  try {
    const bounds = parseRange(range.replaceAll('$', ''))
    const { endRow, endColumn } = bounds
    return endRow <= LAST_CELL.row && endColumn <= LAST_CELL.column ? bounds : undefined
  } catch {
    return
  }
}

export function placeOf(sheet: string, range?: RangeBounds): SheetPlace {
  if (!range) return { sheet }
  const [first, last] = [
    formatAddress(range.startRow, range.startColumn),
    formatAddress(range.endRow, range.endColumn),
  ]
  return { sheet, range: first === last ? first : `${first}:${last}` }
}
