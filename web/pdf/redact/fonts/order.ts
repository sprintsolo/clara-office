import { PDFDict, PDFName, PDFStream } from 'pdf-lib'
import { arrayAt, at } from '../../compose/objects'
import { LeftoverError } from '../area'
import { characterMapIn, codesOfFont, textIn } from './character-map'
import { isNumberOfLetter, letterNamed, standardName } from './names'
import {
  baseEncodingOf,
  differencesIn,
  isDrawnByCodes,
  isSymbol,
  wayToGlyphsOf,
} from './names-of-codes'
import { asTheyAre, followText, mayTellOfText, type Numbered, type Numbers } from './numbers'

export type DrawnFont = {
  font: PDFDict
  codes: ReadonlySet<number>
  /** With the codes that are gone, in the order in which the file first drew them. */
  firstDrawn: readonly number[]
  isSpacedByWords: boolean
}

/** What draws the letters of one font, or of some that share it. */
export type Glyphs = {
  count: number
  /** Whether the glyphs have numbers of their own in the place of names. */
  haveCids: boolean
  glyphsOf(font: PDFDict): (code: number) => readonly number[]
  outlineOf(glyph: number): Uint8Array
  nameOf(glyph: number): string | undefined
}

/** A font that the file only names: its letters are at codes that everybody knows. */
export const WITHOUT_PROGRAM: Glyphs = {
  count: 1,
  haveCids: false,
  glyphsOf: () => () => [0],
  outlineOf: () => new Uint8Array(),
  nameOf: () => undefined,
}

export type NewOrder = {
  codesOf(font: PDFDict): Numbers
  cidsOf(font: PDFDict): Numbers
  haveNewCids: boolean
  haveNewCodes: boolean
  haveNewNames: boolean
  /** Those that are drawn, from the new number 1 on. */
  glyphs: readonly number[]
  nameNow(old: string): string
  /** The new name of each old code. A code without one has the name that the encoding of the font gives it. */
  namesOf(font: PDFDict): ReadonlyMap<number, string>
}

export const descendantOf = (font: PDFDict): PDFDict | undefined => {
  const descendant = arrayAt(font, 'DescendantFonts')?.lookup(0)
  return descendant instanceof PDFDict ? descendant : undefined
}

const NOTHING = '.notdef'

type Reading = DrawnFont & {
  isComposite: boolean
  hasGlyphMap: boolean
  hasCodeMap: boolean
  glyphOf(code: number): number
  cidOf(code: number): number
  nameOf(code: number): string | undefined
  letterOf(code: number): string
  /** Whether the file says the letter with another code as well. Programs take the code itself for a letter otherwise. */
  isSaid(code: number): boolean
  /** Whether the code stands for the letter that it stands for everywhere, which says nothing of the order. */
  isUsual(code: number): boolean
  /** Whether the name belongs to the letter, and not to the code in an encoding that says nothing true of it. */
  isNameOfLetter(code: number): boolean
}

const NO_TEXT = new Uint8Array()
const textOf = (bytes: Uint8Array) =>
  Buffer.from(bytes.subarray(0, bytes.length & ~1))
    .swap16()
    .toString('utf16le')
    .replace(/[\0\ufffd\uffff]/g, '')

const letterIn = (name = ''): string => {
  const letter = letterNamed(name)
  return letter === undefined ? '' : String.fromCodePoint(letter)
}

const isReadByNames = (font: PDFDict): boolean => {
  const subtype = at(font, 'Subtype')
  if (subtype === PDFName.of('TrueType')) return wayToGlyphsOf(font).isNamed
  return subtype !== PDFName.of('Type3')
}

function readingOf(drawn: DrawnFont, glyphs: Glyphs): Reading | undefined {
  const { font } = drawn
  const descendant = descendantOf(font)
  const { map, cidOf } = codesOfFont(font)
  if (descendant && !cidOf) return undefined
  const [glyphsIn, toUnicode] = [glyphs.glyphsOf(font), at(font, 'ToUnicode')]
  const texts = toUnicode instanceof PDFStream ? characterMapIn(toUnicode) : undefined
  const [differences, base] = [differencesIn(font), baseEncodingOf(font)]
  const glyphOf = (code: number) => {
    const glyph = glyphsIn(code)[0] ?? 0
    return glyph < glyphs.count ? glyph : 0
  }
  const standardIn = (code: number) => (isSymbol(font) ? undefined : standardName(code))
  const builtIn = (code: number) =>
    glyphs === WITHOUT_PROGRAM && isSymbol(font)
      ? undefined
      : glyphs.nameOf(glyphOf(code)) || standardIn(code) || NOTHING
  const saidName = (code: number) => differences.get(code)?.decodeText() ?? base?.(code)
  const nameOf = (code: number) => (descendant ? undefined : (saidName(code) ?? builtIn(code)))
  const textFor = (code: number) => textOf((texts && textIn(texts, code)?.text) ?? NO_TEXT)
  const isNamed = !descendant && isReadByNames(font)
  const letterOf = (code: number) => textFor(code) || letterIn(nameOf(code))
  const isUsual = (code: number) => {
    const [letter, name] = [letterOf(code), base?.(code)]
    if (letter === String.fromCharCode(code)) return true
    if (differences.has(code)) return letter !== '' && letter === letterIn(name)
    return name ? letter === letterIn(name) : glyphs === WITHOUT_PROGRAM
  }
  return {
    ...drawn,
    isComposite: !!descendant,
    hasGlyphMap: at(descendant, 'CIDToGIDMap') instanceof PDFStream,
    hasCodeMap: !!map,
    glyphOf,
    cidOf: (code) => cidOf?.(code) ?? 0,
    nameOf,
    letterOf,
    isSaid: (code) => textFor(code) !== '' || (isNamed && letterIn(nameOf(code)) !== ''),
    isUsual,
    isNameOfLetter: (code) => differences.has(code) || !base?.(code) || isUsual(code),
  }
}

const numberAtEndOf = (name = ''): number | undefined => {
  const [digits] = /\d+$/.exec(name) ?? []
  return digits && !isNumberOfLetter(name) && letterNamed(name) === undefined
    ? Number(digits)
    : undefined
}
export const endsWithNumber = (name: string) => numberAtEndOf(name) !== undefined

type Judgement = (numbered: readonly Numbered[]) => boolean
/** Asks for the numbers of a code, of which those of no letter at all say nothing. */
const isTold = (
  fonts: readonly Reading[],
  tells: Judgement,
  numbersOf: (font: Reading) => (code: number) => number | undefined,
): boolean =>
  fonts.some((font) => {
    const numberOf = numbersOf(font)
    const numbered = font.firstDrawn.flatMap((code) => {
      const number = numberOf(code)
      return number === undefined ? [] : [{ number, letter: font.letterOf(code) }]
    })
    return tells(numbered)
  })

type Key = { letter: string; outline: Uint8Array }
/** Letters without a name are told apart by how they look, which does not follow the order of use either. */
const byLetter = (a: Key, b: Key) =>
  Number(!a.letter) - Number(!b.letter) ||
  Number(a.letter > b.letter) - Number(a.letter < b.letter) ||
  Buffer.compare(a.outline, b.outline)

function inOrder(
  fonts: readonly Reading[],
  glyphs: Glyphs,
  numberOf: (font: Reading, code: number) => number,
): number[] {
  const keys = new Map<number, Key>()
  for (const font of fonts)
    for (const code of font.codes) {
      const [number, letter] = [numberOf(font, code), font.letterOf(code)]
      const key = { letter, outline: glyphs.outlineOf(font.glyphOf(code)) }
      const before = keys.get(number)
      if (!before || byLetter(key, before) < 0) keys.set(number, key)
    }
  return [...keys].sort(([, a], [, b]) => byLetter(a, b)).map(([number]) => number)
}

const numberedFrom = (first: number, numbers: readonly number[]): Numbers =>
  new Map(numbers.map((number, index) => [number, first + index]))

const SPACE = 32
/**
 * The letters get the lowest of the codes that the file had for them, so that none is missing where a letter is gone.
 * The space between words grows at the single byte 32, and nowhere else (ISO 32000-2, 9.3.3).
 */
function newCodesOf(fonts: readonly Reading[], glyphs: Glyphs): Numbers {
  const staysAtSpace = fonts.some(
    ({ font, codes, letterOf, isSpacedByWords }) =>
      codesOfFont(font).bytesOf(SPACE).length === 1 &&
      (isSpacedByWords || (codes.has(SPACE) && /^\s$/.test(letterOf(SPACE)))),
  )
  const canMove = (code: number) => !staysAtSpace || code !== SPACE
  const all = new Set(fonts.flatMap(({ firstDrawn }) => firstDrawn))
  const places = [...all].filter(canMove).sort((a, b) => a - b)
  const ordered = inOrder(fonts, glyphs, (_, code) => code)
  const moved = ordered.filter(canMove).map((code, index) => [code, places[index]!] as const)
  return new Map([...moved, ...asTheyAre(ordered.filter((code) => !canMove(code)))])
}

function newCidsOf(font: Reading, glyphs: Glyphs, placeOf: Numbers): Numbers {
  const cids = new Set(Array.from(font.codes, font.cidOf))
  const isDrawn = (code: number) => font.glyphOf(code) !== 0
  const glyphOfCid = new Map(
    [...font.codes].filter(isDrawn).map((code) => [font.cidOf(code), font.glyphOf(code)]),
  )
  const ordered = inOrder([font], glyphs, (_, code) => font.cidOf(code))
  const drawn = font.hasGlyphMap
    ? numberedFrom(
        1,
        ordered.filter((cid) => cid && glyphOfCid.has(cid)),
      )
    : new Map(Array.from(glyphOfCid, ([cid, glyph]) => [cid, placeOf.get(glyph)!]))
  const without = [...cids].filter((cid) => cid && !glyphOfCid.has(cid))
  const free = Math.max(glyphs.count, drawn.size + 1)
  return new Map([[0, 0], ...drawn, ...numberedFrom(free, without)])
}

/** The codes of a map can have other lengths, and each stays as long as it is. */
function newCodesInMap(font: Reading, glyphs: Glyphs): Numbers {
  const lengthOf = (code: number) => codesOfFont(font.font).bytesOf(code).length
  const lengths = new Set(font.firstDrawn.map(lengthOf))
  const numbers = Array.from(lengths, (length) => {
    const isAsLong = (code: number) => lengthOf(code) === length
    const codes = new Set([...font.codes].filter(isAsLong))
    return newCodesOf([{ ...font, codes, firstDrawn: font.firstDrawn.filter(isAsLong) }], glyphs)
  })
  return new Map(numbers.flatMap((codes) => [...codes]))
}

function newCompositeCodes(
  font: Reading,
  glyphs: Glyphs,
  cids: Numbers,
  haveChosenMaps: boolean,
): Numbers {
  if (!font.hasCodeMap) return new Map(Array.from(font.codes, (code) => [code, cids.get(code)!]))
  return haveChosenMaps ? newCodesInMap(font, glyphs) : asTheyAre(font.codes)
}

const canHaveOtherCodes = ({ font, codes, isComposite, isSaid, nameOf }: Reading): boolean => {
  const needsNames = !isComposite && !isDrawnByCodes(font)
  return [...codes].every((code) => isSaid(code) && !(needsNames && nameOf(code) === undefined))
}

type Judgements = { inText: Judgement; inProgram: Judgement }

/** Which numbers tell in what order the text uses the letters: those that stand in the text, and those in the program. */
function chosenIn(fonts: readonly Reading[], glyphs: Glyphs, { inText, inProgram }: Judgements) {
  const simple = fonts.filter(({ isComposite }) => !isComposite)
  const composite = fonts.filter(({ isComposite }) => isComposite)
  const withMaps = composite.filter(({ hasCodeMap }) => hasCodeMap)
  /** A name that repeats the code says no more than the code, and one without a program is what everybody calls it. */
  const numberInName = (font: Reading) => (code: number) => {
    const number = numberAtEndOf(font.nameOf(code))
    return number === code || glyphs === WITHOUT_PROGRAM ? undefined : number
  }
  const glyphDrawn = (font: Reading) => (code: number) => font.glyphOf(code) || undefined
  return {
    codes: isTold(
      simple,
      inText,
      ({ isUsual }) =>
        (code) =>
          isUsual(code) ? undefined : code,
    ),
    names: isTold(simple, inText, numberInName),
    cids: isTold(composite, inText, ({ cidOf }) => cidOf),
    glyphs: isTold(fonts, inProgram, glyphDrawn),
    maps: isTold(withMaps, inText, () => (code) => code),
  }
}

/** New numbers for fonts that have them in the order in which their letters were first used. */
export function newOrderOf(drawn: readonly DrawnFont[], glyphs: Glyphs): NewOrder | undefined {
  const fonts = drawn.flatMap((each) => readingOf(each, glyphs) ?? [])
  if (fonts.length < drawn.length) return undefined
  const simple = fonts.filter(({ isComposite }) => !isComposite)
  const composite = fonts.filter(({ isComposite }) => isComposite)
  if (composite.length && glyphs === WITHOUT_PROGRAM) return undefined

  const areCidsGlyphs = (font: Reading) => !font.hasGlyphMap && !glyphs.haveCids
  const canMove = fonts.every(canHaveOtherCodes)
  const inText = canMove ? mayTellOfText : followText
  const isProgramInText = composite.some(areCidsGlyphs)
  const inProgram = isProgramInText ? inText : mayTellOfText
  const chosen = chosenIn(fonts, glyphs, { inText, inProgram })
  if (!Object.values(chosen).includes(true)) return undefined
  const isInText = isProgramInText || chosen.codes || chosen.names || chosen.cids || chosen.maps
  if (isInText && !canMove)
    throw new LeftoverError('The order of the letters in a font tells of the removed text', [])

  const ordered = inOrder(fonts, glyphs, ({ glyphOf }, code) => glyphOf(code)).filter(Boolean)
  const placeOf = numberedFrom(1, ordered)
  const codes = chosen.codes ? newCodesOf(simple, glyphs) : undefined
  const readingFor = new Map(fonts.map((font) => [font.font, font]))
  const cidsFor = new Map(
    composite.map((font) => [
      font.font,
      chosen.cids || areCidsGlyphs(font)
        ? newCidsOf(font, glyphs, placeOf)
        : asTheyAre(Array.from(font.codes, font.cidOf)),
    ]),
  )
  const haveNewNames = glyphs !== WITHOUT_PROGRAM && (chosen.names || chosen.codes)
  const nameNow = (old: string) =>
    haveNewNames && numberAtEndOf(old) !== undefined ? `g${numberOfName.get(old) ?? 0}` : old
  const numberOfName = new Map(
    simple.flatMap(({ codes, nameOf, glyphOf }) =>
      Array.from(codes, (code) => [nameOf(code), placeOf.get(glyphOf(code))] as const),
    ),
  )
  return {
    codesOf: (font) => {
      const reading = readingFor.get(font)!
      if (reading.isComposite)
        return newCompositeCodes(reading, glyphs, cidsFor.get(font)!, chosen.maps)
      return new Map(Array.from(reading.codes, (code) => [code, codes?.get(code) ?? code]))
    },
    cidsOf: (font) => cidsFor.get(font)!,
    haveNewCids: chosen.cids,
    haveNewCodes: chosen.codes,
    haveNewNames,
    glyphs: ordered,
    nameNow,
    namesOf: (font) => {
      const { codes, nameOf, isNameOfLetter } = readingFor.get(font)!
      return new Map(
        Array.from(codes).flatMap((code): [number, string][] => {
          const called = nameOf(code)
          return called === undefined || !isNameOfLetter(code) ? [] : [[code, nameNow(called)]]
        }),
      )
    },
  }
}
