import { PDFDict, PDFStream } from 'pdf-lib'
import { arrayAt, at, dictAt, textAt } from '../../compose/objects'
import { LeftoverError } from '../area'
import { unpacked } from '../content'
import { cffIn, withGlyphForUnknown, withoutNamesOfEmpty, type Cff } from './cff'
import { characterMapIn, codesOfFont, numberIn, textIn } from './character-map'
import {
  glyphMapsIn,
  glyphNamesIn,
  writtenGlyphMaps,
  writtenGlyphNames,
  type GlyphMap,
} from './glyph-map'
import { withGlyphs } from './harfbuzz'
import { letterNamed, MACINTOSH_GLYPHS } from './names'
import { baseEncodingOf, differencesIn, nameOfCodes } from './names-of-codes'
import { fontOf, tablesAround, tablesOf, u16, u16s, u32, u32s, type Tables } from './sfnt'

export type Drawn = { font: PDFDict; codes: ReadonlySet<number> }

const DRAWN_WITH = ['CFF ', 'cvt ', 'fpgm', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'prep']
/** Where a symbol font of Windows has its codes. */
const SYMBOLS = [0, 0xf000, 0xf100, 0xf200]

export const UNTOLD_ORDER = 'A font has its letters in an order that the file does not tell'

type Program = {
  cff?: Cff
  glyphMaps: readonly GlyphMap[]
  glyphNames: readonly string[]
  isBare: boolean
}

export const descendantOf = (font: PDFDict): PDFDict | undefined => {
  const descendant = arrayAt(font, 'DescendantFonts')?.lookup(0)
  return descendant instanceof PDFDict ? descendant : undefined
}

function glyphsOfComposite(drawn: Drawn, program: Program): number[] {
  const { font, codes } = drawn
  const { cff, isBare } = program
  const { cidOf } = codesOfFont(font)
  if (!cidOf) throw new LeftoverError(UNTOLD_ORDER, [])
  const cids = Array.from(codes, (code) => cidOf(code) ?? 0)
  const listed = at(descendantOf(font), 'CIDToGIDMap')
  if (listed instanceof PDFStream) {
    const glyphs = Buffer.from(unpacked(listed))
    return cids.map((cid) => u16(glyphs, 2 * cid))
  }
  if (!cff) return [...cids, ...glyphsOfLetters(drawn, cids, program)]
  if (!cff.isCidKeyed) return cids
  const glyphOf = new Map(cff.charset.map((cid, glyph) => [cid, glyph]))
  return cids.flatMap((cid) => [glyphOf.get(cid) ?? 0, ...(isBare ? [] : [cid])])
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
function glyphsOfLetters(
  { font, codes }: Drawn,
  cids: readonly number[],
  program: Program,
): number[] {
  const ordering = textAt(dictAt(descendantOf(font), 'CIDSystemInfo'), 'Ordering')
  if (ordering === 'Identity') return []
  const letters = [...cids, ...Array.from(codes, letterOfCode(font))]
  return letters.flatMap((letter) => inMaps(program.glyphMaps, [UNICODE, WINDOWS], letter))
}

const IS_SYMBOL = 4
const firstOf = (...ways: readonly (readonly number[])[]) => ways.find((way) => way.length) ?? []

/** ISO 32000-2, 9.6.5.4: by the names of the codes, or by the codes alone. */
function glyphsOfSimple({ font, codes }: Drawn, program: Program): number[] {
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
  const flags = Number(String(at(dictAt(font, 'FontDescriptor'), 'Flags')))
  const isSymbol = (flags & IS_SYMBOL) !== 0
  const isNamed = !isSymbol || !!baseEncodingOf(font)
  /** Viewers do not agree on which of the two it is. */
  const isUnclear = isSymbol && differencesIn(font).size > 0
  return Array.from(codes).flatMap((code) => {
    const ways = [byItsName, byItsCode].map((way) => way(code))
    if (!isNamed) ways.reverse()
    return firstOf(isUnclear ? ways.flat() : [], ...ways, [code])
  })
}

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

export async function emptiedOpenType(
  program: Buffer,
  drawn: readonly Drawn[],
): Promise<Buffer | undefined> {
  const own = tablesOf(program)
  const isBare = !own && program[0] === 1
  if (!own && !isBare) return undefined
  const given = isBare ? program : own?.get('CFF ')
  const cff = given && cffIn(given)
  const tables = own ?? tablesAround(program, cff!.glyphs)
  if (given) tables.set('CFF ', withGlyphForUnknown(given))
  const about: Program = {
    cff,
    isBare,
    glyphMaps: glyphMapsIn(tables.get('cmap')),
    glyphNames: glyphNamesIn(tables.get('post')),
  }
  const isComposite = ({ font }: Drawn) => !!descendantOf(font)
  const kept = new Set([
    0,
    ...drawn.flatMap((each) =>
      isComposite(each) ? glyphsOfComposite(each, about) : glyphsOfSimple(each, about),
    ),
  ])

  const whole: Tables = new Map([...tables].filter(([tag]) => DRAWN_WITH.includes(tag)))
  repairPlaces(whole)
  /** HarfBuzz takes no empty table, which is what a font of letters that nobody sees has. */
  if (whole.get('glyf')?.length === 0) whole.set('glyf', Buffer.alloc(1))
  const subset = await withGlyphs(fontOf(whole), kept)
  const left = subset && tablesOf(subset)
  const outlines = left?.get(cff ? 'CFF ' : 'glyf')
  if (!left || !outlines)
    throw new LeftoverError('Letters cannot be taken out of a font of the file', [])
  if (cff) left.set('CFF ', withoutNamesOfEmpty(outlines, kept))
  if (isBare) return left.get('CFF ')

  if (about.glyphMaps.length) left.set('cmap', writtenGlyphMaps(about.glyphMaps, kept))
  if (about.glyphNames.length && !drawn.every(isComposite)) {
    const count = u16(left.get('maxp')!, 4)
    left.set('post', writtenGlyphNames(tables.get('post')!, about.glyphNames, kept, count))
  }
  return fontOf(left)
}
