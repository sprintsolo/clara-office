import { PDFDict, PDFStream } from 'pdf-lib'
import { arrayAt, at, dictAt } from '../../compose/objects'
import { LeftoverError } from '../area'
import { characterMapIn, codesOfFont, textIn } from './character-map'
import { letterNamed, standardName } from './names'
import { baseEncodingOf, differencesIn, isDrawnByCodes, isSymbol } from './names-of-codes'
import { asTheyAre, mayTellOfText, type Numbers } from './numbers'

export type DrawnFont = {
  font: PDFDict
  codes: ReadonlySet<number>
  /** With the codes that are gone, in the order in which the file first drew them. */
  firstDrawn: readonly number[]
  hasLostText: boolean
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
  /** The new name of each old code. */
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
}

const textOf = (bytes: Uint8Array) =>
  Buffer.from(bytes.subarray(0, bytes.length & ~1))
    .swap16()
    .toString('utf16le')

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
  const builtIn = (code: number) => {
    if (glyphs !== WITHOUT_PROGRAM) return glyphs.nameOf(glyphOf(code)) ?? NOTHING
    return isSymbol(font) ? undefined : (standardName(code) ?? NOTHING)
  }
  const nameOf = (code: number) =>
    descendant ? undefined : (differences.get(code)?.decodeText() ?? base?.(code) ?? builtIn(code))
  return {
    ...drawn,
    isComposite: !!descendant,
    hasGlyphMap: at(descendant, 'CIDToGIDMap') instanceof PDFStream,
    hasCodeMap: !!map,
    glyphOf,
    cidOf: (code) => cidOf?.(code) ?? 0,
    nameOf,
    letterOf: (code) => {
      const text = texts && textIn(texts, code)?.text
      const named = letterNamed(nameOf(code) ?? '')
      return text?.length ? textOf(text) : named === undefined ? '' : String.fromCodePoint(named)
    },
  }
}

const numberAtEndOf = (name = ''): number | undefined => {
  const [digits] = /\d+$/.exec(name) ?? []
  return digits && letterNamed(name) === undefined ? Number(digits) : undefined
}

/** Asks for the numbers of a code, of which those of no letter at all say nothing. */
const mayTell = (
  fonts: readonly Reading[],
  numbersOf: (font: Reading) => (code: number) => number | undefined,
): boolean =>
  fonts.some((font) => {
    const numberOf = numbersOf(font)
    const numbered = font.firstDrawn.flatMap((code) => {
      const number = numberOf(code)
      return number === undefined ? [] : [{ number, letter: font.letterOf(code) }]
    })
    return mayTellOfText(numbered)
  })

/** A code that stands for the letter that it stands for everywhere says nothing of the order. */
function chosenCodeOf({ font, letterOf }: Reading, glyphs: Glyphs) {
  const [base, differences] = [baseEncodingOf(font), differencesIn(font)]
  const isChosen = (code: number) =>
    differences.has(code) || (!base?.(code) && glyphs !== WITHOUT_PROGRAM)
  return (code: number) =>
    isChosen(code) && letterOf(code) !== String.fromCharCode(code) ? code : undefined
}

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

const numbered = (numbers: readonly number[], first: number): Numbers =>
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
  return new Map([...moved, ...ordered.filter((code) => !canMove(code)).map(toItself)])
}
const toItself = (code: number) => [code, code] as const

function newCidsOf(font: Reading, glyphs: Glyphs, placeOf: Numbers): Numbers {
  const cids = new Set(Array.from(font.codes, font.cidOf))
  const isDrawn = (code: number) => font.glyphOf(code) !== 0
  const glyphOfCid = new Map(
    [...font.codes].filter(isDrawn).map((code) => [font.cidOf(code), font.glyphOf(code)]),
  )
  const ordered = inOrder([font], glyphs, (_, code) => font.cidOf(code))
  const drawn = font.hasGlyphMap
    ? numbered(
        ordered.filter((cid) => cid && glyphOfCid.has(cid)),
        1,
      )
    : new Map(Array.from(glyphOfCid, ([cid, glyph]) => [cid, placeOf.get(glyph)!]))
  const without = [...cids].filter((cid) => cid && !glyphOfCid.has(cid))
  return new Map([[0, 0], ...drawn, ...numbered(without, glyphs.count)])
}

const mayTellByMap = (font: Reading): boolean => mayTell([font], () => (code) => code)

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

function newCompositeCodes(font: Reading, glyphs: Glyphs, cids: Numbers): Numbers {
  if (!font.hasCodeMap) return new Map(Array.from(font.codes, (code) => [code, cids.get(code)!]))
  return mayTellByMap(font) ? newCodesInMap(font, glyphs) : asTheyAre(font.codes)
}

/** New numbers for fonts that have them in the order in which their letters were first used. */
export function newOrderOf(drawn: readonly DrawnFont[], glyphs: Glyphs): NewOrder | undefined {
  if (!drawn.some(({ hasLostText }) => hasLostText)) return undefined
  const fonts = drawn.flatMap((each) => readingOf(each, glyphs) ?? [])
  if (fonts.length < drawn.length) return undefined
  const simple = fonts.filter(({ isComposite }) => !isComposite)
  const composite = fonts.filter(({ isComposite }) => isComposite)
  if (composite.length && glyphs === WITHOUT_PROGRAM) return undefined

  const haveChosenCodes = mayTell(simple, (font) => chosenCodeOf(font, glyphs))
  const canHaveOthers = simple.every(
    ({ font, codes, nameOf }) =>
      isDrawnByCodes(font) || [...codes].every((code) => nameOf(code) !== undefined),
  )
  if (haveChosenCodes && !canHaveOthers)
    throw new LeftoverError('The order of the letters in a font tells of the removed text', [])
  const haveNumbersAsNames = mayTell(
    simple,
    ({ nameOf }) =>
      (code) =>
        numberAtEndOf(nameOf(code)),
  )
  const haveChosenCids = mayTell(composite, ({ cidOf }) => cidOf)
  const haveChosenGlyphs = mayTell(
    fonts,
    ({ glyphOf }) =>
      (code) =>
        glyphOf(code) || undefined,
  )
  const haveChosenMaps = composite.some((font) => font.hasCodeMap && mayTellByMap(font))
  const areChosen = [haveChosenCodes, haveNumbersAsNames, haveChosenCids, haveChosenGlyphs]
  if (!areChosen.includes(true) && !haveChosenMaps) return undefined

  const ordered = inOrder(fonts, glyphs, ({ glyphOf }, code) => glyphOf(code)).filter(Boolean)
  const placeOf = numbered(ordered, 1)
  const codes = haveChosenCodes ? newCodesOf(simple, glyphs) : undefined
  const areCidsGlyphs = (font: Reading) => !font.hasGlyphMap && !glyphs.haveCids
  const readingFor = new Map(fonts.map((font) => [font.font, font]))
  const cidsFor = new Map(
    composite.map((font) => [
      font.font,
      haveChosenCids || areCidsGlyphs(font)
        ? newCidsOf(font, glyphs, placeOf)
        : asTheyAre(Array.from(font.codes, font.cidOf)),
    ]),
  )
  const nameNow = (old: string) =>
    haveNumbersAsNames && numberAtEndOf(old) !== undefined ? `g${numberOfName.get(old) ?? 0}` : old
  const numberOfName = new Map(
    simple.flatMap(({ codes, nameOf, glyphOf }) =>
      Array.from(codes, (code) => [nameOf(code), placeOf.get(glyphOf(code))] as const),
    ),
  )
  return {
    codesOf: (font) => {
      const reading = readingFor.get(font)!
      if (reading.isComposite) return newCompositeCodes(reading, glyphs, cidsFor.get(font)!)
      return new Map(Array.from(reading.codes, (code) => [code, codes?.get(code) ?? code]))
    },
    cidsOf: (font) => cidsFor.get(font)!,
    haveNewCids: haveChosenCids,
    haveNewCodes: haveChosenCodes,
    haveNewNames: haveNumbersAsNames,
    glyphs: ordered,
    nameNow,
    namesOf: (font) => {
      const { codes, nameOf } = readingFor.get(font)!
      return new Map(
        Array.from(codes).flatMap((code): [number, string][] => {
          const called = nameOf(code)
          return called === undefined ? [] : [[code, nameNow(called)]]
        }),
      )
    },
  }
}
