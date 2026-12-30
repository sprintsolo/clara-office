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

export type SheetOfFile = {
  name: string
  part: string
  merged: RangeBounds[]
  sparklines: RangeBounds[]
  /** GenOffice draws no sparkline when it can not read where the values are. */
  hasSparklineToDraw: boolean
  /** GenOffice reads a rule of Excel 2010 only where it adds to a rule of Excel 2007. */
  newerBars: RangeBounds[]
  newerIconSets: RangeBounds[]
  /** GenOffice reads these from the file and leaves them out. */
  picturesNotRead: (RangeBounds | undefined)[]
  picturesInHeaders: {
    odd: number
    even: number | undefined
    first: number | undefined
    areMetafiles: boolean
  }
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

/** A view that a user kept has a header and a footer of its own, which GenOffice does not print. */
const KEPT_VIEWS = /<((?:[\w.-]+:)?customSheetViews)\b[\s\S]*?<\/\1>/

/** The cells of a sheet can be hundreds of megabytes. */
function afterTheCells(sheet: Uint8Array): string {
  const bytes = Buffer.from(sheet.buffer, sheet.byteOffset, sheet.length)
  const [NAME, LONGEST_TAG] = ['sheetData', 100]
  for (let at = bytes.lastIndexOf(NAME); at > 0; at = bytes.lastIndexOf(NAME, at - 1)) {
    const end = at + NAME.length + 1
    const tag = bytes.toString('latin1', Math.max(at - LONGEST_TAG, 0), end)
    if (/<\/?(?:[\w.-]+:)?sheetData[\s/>]$/.test(tag))
      return `<worksheet>${strFromU8(sheet.subarray(bytes.indexOf('>', at) + 1)).replace(KEPT_VIEWS, '')}`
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
    const drawingsInHeader = targetsOf(part)
      .filter(({ id }) => inHeader.includes(id))
      .map(({ part }) => part)
    for (const drawing of drawingsInHeader) drawnInHeaders.add(drawing)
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
      picturesNotRead: targetsOf(part)
        .filter(({ type }) => type.endsWith('/drawing'))
        .flatMap(({ part }) => {
          const targets = new Map(targetsOf(part).map((each) => [each.id, each.part]))
          return picturesNotRead(elements.get(part) ?? [], targets, elements)
        }),
      picturesInHeaders: countPicturesInHeaders(
        end,
        Object.values(unzipSync(source, { filter: ({ name }) => drawingsInHeader.includes(name) }))
          .map((vml) => strFromU8(vml))
          .join(''),
        drawingsInHeader.flatMap(targetsOf).map(({ part }) => part),
      ),
    }
  })
  return { parts, sheets, fonts, partsOf, hasFormulaWithoutValue }
}

/** A `mc:Fallback` is for programs that do not know the `mc:Choice` before it. Excel shows the choice. */
function withoutFallbacks(elements: readonly Element[]): Element[] {
  let next = 0
  return elements.filter((element, index) => {
    if (index < next) return false
    if (element.name !== 'Fallback') return true
    next = index + 1 + element.all.length
    return false
  })
}

function picturesNotRead(
  drawing: readonly Element[],
  targets: ReadonlyMap<string, string>,
  elements: ReadonlyMap<string, readonly Element[]>,
): (RangeBounds | undefined)[] {
  const isWithoutFile = ({ attributes: { embed = '', link }, all }: Element) =>
    !!(embed || link || named(all, 'svgBlip').length) && !targets.has(embed)
  const hasPictureInText = (all: readonly Element[]) =>
    named(all, 'rPr').some((run) => named(run.all, 'blip').length > 0)
  const isShown = ({ all }: Element) =>
    !/^(?:1|true)$/.test(named(all, 'cNvPr')[0]?.attributes.hidden ?? '')
  const lacksPicture = ({ all }: Element) =>
    ['pic', 'sp']
      .flatMap((name) => named(withoutFallbacks(all), name))
      .filter(isShown)
      .some((each) => named(each.all, 'blip').some(isWithoutFile) || hasPictureInText(each.all)) ||
    named(all, 'chart').some(
      ({ attributes: { id = '' } }) =>
        named(elements.get(targets.get(id) ?? '') ?? [], 'blip').length > 0,
    )
  return withoutFallbacks(drawing)
    .filter(({ name }) => /^(?:twoCell|oneCell|absolute)Anchor$/.test(name))
    .filter((anchor) => isShown(anchor) && lacksPicture(anchor))
    .map(({ all }) => {
      const cellAt = (corner: string) => {
        const inside = named(all, corner)[0]?.all ?? []
        const [row, column] = ['row', 'col'].map((name) => Number(named(inside, name)[0]?.text))
        return Number.isInteger(row) && Number.isInteger(column)
          ? { row: row!, column: column! }
          : undefined
      }
      const from = cellAt('from')
      const to = cellAt('to') ?? from
      return from && to
        ? { startRow: from.row, endRow: to.row, startColumn: from.column, endColumn: to.column }
        : undefined
    })
}

const PICTURE_IN_HEADER =
  /<(?:\w+:)?shape\b[^>]*\sid="([LCR][HF](?:EVEN|FIRST)?)"[^>]*>(?:(?!<\/(?:\w+:)?shape>)[\s\S])*?<(?:\w+:)?imagedata\b[^>]*id="/gi

function countPicturesInHeaders(
  sheet: readonly Element[],
  vml: string,
  pictures: readonly string[],
): SheetOfFile['picturesInHeaders'] {
  const slots = new Set([...vml.matchAll(PICTURE_IN_HEADER)].map(([, slot]) => slot!.toUpperCase()))
  const settings = named(sheet, 'headerFooter')[0]?.attributes ?? {}
  const countOn = (kind: 'odd' | 'even' | 'first') => {
    let count = 0
    for (const story of ['Header', 'Footer']) {
      let side = 'C'
      const text = named(sheet, `${kind}${story}`)[0]?.text ?? ''
      for (const [, code] of text.matchAll(/&("[^"]*"?|K.{6}|.)/gis)) {
        const slot = side + story[0]! + (kind === 'odd' ? '' : kind.toUpperCase())
        if (/^[LCR]$/i.test(code!)) side = code!.toUpperCase()
        else if (/^G$/i.test(code!) && slots.has(slot)) count++
      }
    }
    return count
  }
  const isOn = (setting: string | undefined) => setting === '1' || setting === 'true'
  return {
    odd: countOn('odd'),
    even: isOn(settings.differentOddEven) ? countOn('even') : undefined,
    first: isOn(settings.differentFirst) ? countOn('first') : undefined,
    areMetafiles: pictures.every((part) => /\.[ew]mf$/i.test(part)),
  }
}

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
