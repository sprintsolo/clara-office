import { PDFStream, type PDFDict } from 'pdf-lib'
import { at, dictAt, textAt } from '../../compose/objects'
import { LeftoverError } from '../area'
import { unpacked } from '../content'
import { cffIn, outlinesIn, withGlyphForUnknown, withOnly, type Cff } from './cff'
import { characterMapIn, codesOfFont, numberIn, textIn } from './character-map'
import {
  glyphMapsIn,
  glyphNamesIn,
  writtenGlyphMaps,
  writtenGlyphNames,
  type GlyphMap,
} from './glyph-map'
import { outlinesInGlyf, renumberGlyphs } from './glyf'
import { withGlyphs } from './harfbuzz'
import { letterNamed, MACINTOSH_GLYPHS } from './names'
import { nameOfCodes, wayToGlyphsOf } from './names-of-codes'
import { asTheyAre, type Numbers } from './numbers'
import { descendantOf, type DrawnFont, type Glyphs, type NewOrder } from './order'
import { fontOf, tablesAround, tablesOf, u16, u16s, u32, u32s, type Tables } from './sfnt'

const DRAWN_WITH = ['CFF ', 'cvt ', 'fpgm', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'prep']
/** Where a symbol font of Windows has its codes. */
const SYMBOLS = [0, 0xf000, 0xf100, 0xf200]

export const UNTOLD_ORDER = 'A font has its letters in an order that the file does not tell'

type Program = {
  tables: Tables
  cff?: Cff
  glyphMaps: readonly GlyphMap[]
  glyphNames: readonly string[]
  isBare: boolean
}
type GlyphsOfCode = (code: number) => readonly number[]

function glyphsOfComposite(font: PDFDict, program: Program): GlyphsOfCode {
  const { cff, isBare } = program
  const { cidOf } = codesOfFont(font)
  if (!cidOf) throw new LeftoverError(UNTOLD_ORDER, [])
  const cid = (code: number) => cidOf(code) ?? 0
  const listed = at(descendantOf(font), 'CIDToGIDMap')
  if (listed instanceof PDFStream) {
    const glyphs = Buffer.from(unpacked(listed))
    return (code) => [u16(glyphs, 2 * cid(code))]
  }
  if (!cff) {
    const ofLetter = glyphsOfLetters(font, program)
    return (code) => [cid(code), ...ofLetter(code, cid(code))]
  }
  if (!cff.isCidKeyed) return (code) => [cid(code)]
  const glyphOf = new Map(cff.charset.map((cid, glyph) => [cid, glyph]))
  return (code) => [glyphOf.get(cid(code)) ?? 0, ...(isBare ? [] : [cid(code)])]
}

const [UNICODE, MACINTOSH, WINDOWS] = [0, 1, 3]
const inMaps = (
  maps: readonly GlyphMap[],
  platforms: readonly number[],
  character: number | undefined,
): number[] =>
  character === undefined
    ? []
    : maps
        .filter(({ platform }) => platforms.includes(platform))
        .flatMap(({ glyphs }) => glyphs.get(character) ?? [])

function letterOfCode(font: PDFDict): (code: number) => number | undefined {
  const toUnicode = at(font, 'ToUnicode')
  const map = toUnicode instanceof PDFStream ? characterMapIn(toUnicode) : undefined
  return (code) => {
    const text = map && textIn(map, code)?.text
    return text && numberIn(text.subarray(0, 2))
  }
}

/** The CIDs of an order other than that of the font stand for letters, which viewers look up in the font. */
function glyphsOfLetters(font: PDFDict, program: Program) {
  const isOfOtherOrder = areOfOtherOrder(font)
  const letterOf = letterOfCode(font)
  const ofLetter = (letter: number | undefined) =>
    inMaps(program.glyphMaps, [UNICODE, WINDOWS], letter)
  return (code: number, cid: number) =>
    isOfOtherOrder ? [...ofLetter(cid), ...ofLetter(letterOf(code))] : []
}

const firstOf = (...ways: readonly (readonly number[])[]) => ways.find((way) => way.length) ?? []

/** ISO 32000-2, 9.6.5.4: by the names of the codes, or by the codes alone. */
function glyphsOfSimple(font: PDFDict, program: Program): GlyphsOfCode {
  const { cff, glyphNames, glyphMaps } = program
  const nameOf = nameOfCodes(font, cff?.nameOfCode)
  const named = cff?.names.length ? cff.names : glyphNames
  const byName = new Map(named.map((name, glyph) => [name, glyph]))
  const letterOf = letterOfCode(font)
  const ofSymbols = glyphMaps.filter(({ encoding }) => encoding === 0)
  const inSymbols = (maps: readonly GlyphMap[], code: number) =>
    SYMBOLS.flatMap((symbols) => inMaps(maps, [UNICODE, WINDOWS], symbols + code))

  const byItsName = (code: number) => {
    const name = nameOf(code) ?? ''
    const glyph = byName.get(name)
    return firstOf(
      inMaps(glyphMaps, [UNICODE, WINDOWS], letterNamed(name)),
      inMaps(glyphMaps, [MACINTOSH], macintoshCodeOf(name)),
      glyph === undefined ? [] : [glyph],
      inMaps(glyphMaps, [UNICODE, WINDOWS], letterOf(code)),
    )
  }
  const byItsCode = (code: number) =>
    firstOf(
      inSymbols(ofSymbols, code),
      inMaps(glyphMaps, [MACINTOSH], code),
      inSymbols(glyphMaps, code),
    )
  const { isNamed, isUnclear } = wayToGlyphsOf(font)
  return (code) => {
    const ways = [byItsName, byItsCode].map((way) => way(code))
    if (!isNamed || isUnclear) ways.reverse()
    return firstOf(isUnclear ? ways.flat() : [], ...ways, [code])
  }
}

const glyphsIn = (program: Program, font: PDFDict): GlyphsOfCode =>
  descendantOf(font) ? glyphsOfComposite(font, program) : glyphsOfSimple(font, program)

const macintoshCodeOf = (name: string): number | undefined => {
  const index = MACINTOSH_GLYPHS.indexOf(name)
  return index < 3 || index > 225 ? undefined : index + (index < 98 ? 29 : 30)
}

/**
 * Viewers draw a glyph to the end of the table when the place of the next one is wrong, and take every form of the places
 * but 0 for the long one. HarfBuzz draws nothing then.
 */
function repairPlaces(tables: Tables): void {
  const [glyphs, places, head] = ['glyf', 'loca', 'head'].map((tag) => tables.get(tag))
  if (!glyphs || !places || !head) return
  const format = u16(head, 50)
  const isLong = format !== 0
  const listed = Array.from({ length: places.length / (isLong ? 4 : 2) }, (_, index) =>
    isLong ? u32(places, 4 * index) : 2 * u16(places, 2 * index),
  )
  const isWrong = (place: number, index: number) =>
    place > glyphs.length || place < (listed[index - 1] ?? 0)
  if (format < 2 && !listed.some(isWrong)) return
  const outlines = listed.slice(0, -1).map((start, index) => {
    const end = listed[index + 1]!
    return glyphs.subarray(start, end < start ? glyphs.length : end)
  })
  let end = 0
  tables.set('glyf', Buffer.concat(outlines))
  tables.set('loca', u32s(0, ...outlines.map((outline) => (end += outline.length))))
  tables.set('head', Buffer.concat([head.subarray(0, 50), u16s(1, 0)]))
}

const MOST_IN_BYTES = 255
/** A symbol font has its glyphs at its codes (ISO 32000-2, 9.6.5.4). */
function mapsOfCodes(glyphOf: Numbers, glyphs: Numbers): GlyphMap[] {
  const from = (first: number) =>
    new Map(Array.from(glyphOf, ([code, glyph]) => [first + code, glyph]))
  const isLong = [...glyphs.values()].some((glyph) => glyph > MOST_IN_BYTES)
  return [
    { platform: MACINTOSH, encoding: 0, format: isLong ? 6 : 0, glyphs: from(0) },
    { platform: WINDOWS, encoding: 0, format: 4, glyphs: from(SYMBOLS[1]!) },
  ]
}

const standsForLetters = ({ platform, encoding }: GlyphMap) =>
  platform === UNICODE || (platform === WINDOWS && encoding > 0)
const areOfOtherOrder = (font: PDFDict) =>
  textAt(dictAt(descendantOf(font), 'CIDSystemInfo'), 'Ordering') !== 'Identity'

function newGlyphMaps(
  { glyphMaps }: Program,
  drawn: readonly DrawnFont[],
  glyphs: Numbers,
  glyphOfCode: Numbers | undefined,
): GlyphMap[] {
  const simple = drawn.filter(({ font }) => !descendantOf(font))
  if (!simple.length)
    return drawn.some(({ font }) => areOfOtherOrder(font)) ? glyphMaps.filter(standsForLetters) : []
  const ways = simple.map(({ font }) => wayToGlyphsOf(font))
  const isByCode = ways.some(({ isNamed, isUnclear }) => !isNamed || isUnclear)
  if (!glyphOfCode || !isByCode) return [...glyphMaps]
  const isByName = ways.some(({ isNamed, isUnclear }) => isNamed || isUnclear)
  const ofLetters = isByName ? glyphMaps.filter(standsForLetters) : []
  return [...ofLetters, ...mapsOfCodes(glyphOfCode, glyphs)].sort(
    (a, b) => a.platform - b.platform || a.encoding - b.encoding,
  )
}

export type OpenType = Glyphs & {
  emptied(
    drawn: readonly DrawnFont[],
    order?: NewOrder,
  ): Promise<{ program: Buffer; glyphs: Numbers }>
}

export function openTypeIn(program: Buffer): OpenType | undefined {
  const own = tablesOf(program)
  const isBare = !own && program[0] === 1
  if (!own && !isBare) return undefined
  const given = isBare ? program : own?.get('CFF ')
  const cff = given && cffIn(given)
  const tables: Tables = new Map(own ?? tablesAround(program, cff!.glyphs))
  if (given) tables.set('CFF ', withGlyphForUnknown(given))
  const about: Program = {
    tables,
    cff,
    isBare,
    glyphMaps: glyphMapsIn(tables.get('cmap')),
    glyphNames: glyphNamesIn(tables.get('post')),
  }
  repairPlaces(tables)
  const outlines = given ? outlinesIn(given) : outlinesInGlyf(tables)
  const names = cff?.names.length ? cff.names : about.glyphNames
  return {
    count: outlines.length,
    haveCids: !!cff?.isCidKeyed,
    glyphsOf: (font) => glyphsIn(about, font),
    outlineOf: (glyph) => outlines[glyph] ?? new Uint8Array(),
    nameOf: (glyph) => names[glyph],
    emptied: (drawn, order) => emptied(about, drawn, order),
  }
}

async function subsetOf({ tables, cff }: Program, kept: ReadonlySet<number>): Promise<Tables> {
  const whole: Tables = new Map([...tables].filter(([tag]) => DRAWN_WITH.includes(tag)))
  /** HarfBuzz takes no empty table, which is what a font of letters that nobody sees has. */
  if (whole.get('glyf')?.length === 0) whole.set('glyf', Buffer.alloc(1))
  const subset = await withGlyphs(fontOf(whole), kept)
  const left = subset && tablesOf(subset)
  if (!left?.has(cff ? 'CFF ' : 'glyf'))
    throw new LeftoverError('Letters cannot be taken out of a font of the file', [])
  return left
}

async function emptied(
  about: Program,
  drawn: readonly DrawnFont[],
  order?: NewOrder,
): Promise<{ program: Buffer; glyphs: Numbers }> {
  const { tables, cff, isBare, glyphMaps, glyphNames } = about
  const glyphsOf = new Map(drawn.map(({ font }) => [font, glyphsIn(about, font)]))
  const kept = new Set([
    0,
    ...drawn.flatMap(({ font, codes }) => Array.from(codes).flatMap(glyphsOf.get(font)!)),
  ])
  const left = await subsetOf(about, kept)
  const outlines = cff ? outlinesIn(left.get('CFF ')!) : outlinesInGlyf(left)
  const hasOutline = (glyph: number) => outlines[glyph]!.length > (cff ? 1 : 0)
  const others = [...outlines.keys()].filter((glyph) => kept.has(glyph) || hasOutline(glyph))
  const glyphs = order ? inNewOrder(order, others, outlines) : asTheyAre(others)
  const count = order ? glyphs.size : outlines.length

  const simple = drawn.filter(({ font }) => !descendantOf(font))
  const glyphOfCode =
    order && (order.haveNewCodes || !simple.length)
      ? new Map(
          simple.flatMap(({ font }) =>
            Array.from(order.codesOf(font), ([old, code]) => {
              return [code, glyphsOf.get(font)!(old)[0] ?? 0] as const
            }),
          ),
        )
      : undefined
  const nameOf = (names: readonly string[]) => (old: number) => {
    if (order && !simple.length) return `g${glyphs.get(old)}`
    return order ? order.nameNow(names[old] ?? '') : (names[old] ?? '')
  }
  if (cff) {
    const now = { glyphs, count, nameOf: nameOf(cff.names), haveNewCids: !!order?.haveNewCids }
    left.set('CFF ', withOnly(left.get('CFF ')!, { ...now, glyphOfCode }))
  }
  if (isBare) return { program: left.get('CFF ')!, glyphs }

  if (order) renumberGlyphs(left, glyphs)
  const maps = order ? newGlyphMaps(about, drawn, glyphs, glyphOfCode) : glyphMaps
  if (maps.length) left.set('cmap', writtenGlyphMaps(maps, glyphs))
  if (glyphNames.length && simple.length)
    left.set('post', writtenGlyphNames(tables.get('post')!, nameOf(glyphNames), glyphs, count))
  return { program: fontOf(left), glyphs }
}

function inNewOrder(
  { glyphs }: NewOrder,
  others: readonly number[],
  outlines: readonly Buffer[],
): Numbers {
  const drawn = new Set([0, ...glyphs])
  const rest = others
    .filter((glyph) => !drawn.has(glyph))
    .sort((a, b) => Buffer.compare(outlines[a]!, outlines[b]!))
  return new Map([...drawn, ...rest].map((glyph, index) => [glyph, index]))
}
