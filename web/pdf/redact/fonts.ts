import {
  PDFDict,
  PDFName,
  PDFRawStream,
  PDFRef,
  PDFStream,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { at, dictAt, name } from '../compose/objects'
import { LeftoverError } from './area'
import { unpacked } from './content'
import { drawnIn, writeCodes, type DrawnCodes, type LetterCounts } from './drawn-codes'
import { pagesThatUse } from './file-places'
import { codesOfFont } from './fonts/character-map'
import {
  areOfWholeAlphabets,
  isListedByUse,
  keepCodes,
  keepGlyphsOfCids,
  keepNames,
  keepTexts,
  keepWidths,
  keepWidthsOfCids,
  setNames,
} from './fonts/measures'
import { isDrawnByCodes } from './fonts/names-of-codes'
import { asTheyAre, type Numbers } from './fonts/numbers'
import { openTypeIn, UNTOLD_ORDER } from './fonts/open-type'
import {
  descendantOf,
  newOrderOf,
  WITHOUT_PROGRAM,
  type DrawnFont,
  type Glyphs,
  type NewOrder,
} from './fonts/order'
import { u16 } from './fonts/sfnt'
import { freeTags, setTag, setTagInProgram, TAG_OF_SUBSET } from './fonts/tags'
import { type1In } from './fonts/type1'
import { emptyType3, type3In } from './fonts/type3'

export { drawTheSame } from './fonts/draw-the-same'

export const PROGRAMS = ['FontFile', 'FontFile2', 'FontFile3'].map(name)
const LISTS_THAT_NO_VIEWER_NEEDS = ['CharSet', 'CIDSet'].map(name)

const describedIn = (font: PDFDict) => dictAt(descendantOf(font) ?? font, 'FontDescriptor')
const programOf = (font: PDFDict): PDFObject | undefined => {
  const descriptor = describedIn(font)
  return PROGRAMS.map((key) => descriptor?.get(key)).find((program) => program !== undefined)
}

function fontsToTypeWith({ catalog, context }: PDFDocument): Set<PDFDict> {
  const fonts = dictAt(dictAt(dictAt(catalog, 'AcroForm'), 'DR'), 'Font')?.values() ?? []
  const isWhole = (font: PDFDict) => {
    const called = at(font, 'BaseFont')
    return called instanceof PDFName && !TAG_OF_SUBSET.test(called.decodeText())
  }
  return new Set(
    fonts
      .map((font) => context.lookup(font))
      .filter((font) => font instanceof PDFDict && isWhole(font)),
  ) as Set<PDFDict>
}

function emptyDict(document: PDFDocument, found: Found, order?: NewOrder, glyphs?: Numbers): void {
  const { font, codes: drawn } = found
  const codes = order?.codesOf(font) ?? asTheyAre(drawn)
  const descendant = descendantOf(font)
  if (descendant) emptyComposite(document, found, descendant, { codes, order, glyphs })
  else {
    if (font.has(name('CharProcs'))) emptyType3(document, font, drawn, order)
    keepWidths(font, codes, programOf(font) !== undefined)
    if (order && (order.haveNewCodes || order.haveNewNames) && !isDrawnByCodes(font)) {
      const names = order.namesOf(font)
      setNames(font, codes, (code) => (names.has(code) ? name(names.get(code)!) : undefined))
    } else keepNames(font, codes)
  }
  keepTexts(font, codes)
}

function emptyComposite(
  document: PDFDocument,
  { font, hasLostLetters }: Found,
  descendant: PDFDict,
  { codes, order, glyphs }: { codes: Numbers; order?: NewOrder; glyphs?: Numbers },
): void {
  const { cidOf } = codesOfFont(font)
  if (!cidOf) {
    if (hasLostLetters && !areOfWholeAlphabets(descendant))
      throw new LeftoverError(UNTOLD_ORDER, [])
    return
  }
  const cids =
    order?.cidsOf(font) ?? asTheyAre(Array.from(codes.keys(), (code) => cidOf(code) ?? 0))
  const own = descendant.clone(document.context)
  const listed = at(own, 'CIDToGIDMap')
  keepWidthsOfCids(own, cids)
  if (listed instanceof PDFStream) {
    const map = Buffer.from(unpacked(listed))
    const glyphOf = (cid: number) => u16(map, 2 * cid)
    keepGlyphsOfCids(own, order ? (cid) => glyphs?.get(glyphOf(cid)) ?? 0 : glyphOf, cids)
  }
  font.set(name('DescendantFonts'), document.context.obj([document.context.register(own)]))
  keepCodes(font, codes, cids)
}

type Program = {
  glyphs: Glyphs
  emptied(
    drawn: readonly DrawnFont[],
    order?: NewOrder,
  ): Promise<{ program: PDFRef; glyphs?: Numbers }>
}

function programIn({ context }: PDFDocument, program: PDFObject): Program {
  const stream = context.lookup(program)
  if (!(stream instanceof PDFRawStream)) throw new LeftoverError('A font has no program', [])
  const bytes = Buffer.from(unpacked(stream))
  const type1 = type1In(bytes)
  if (type1)
    return {
      glyphs: type1,
      emptied: async (...given) => {
        const { program, lengths } = type1.emptied(...given)
        const [Length1, Length2, Length3] = lengths
        return {
          program: context.register(context.flateStream(program, { Length1, Length2, Length3 })),
        }
      },
    }
  const openType = openTypeIn(bytes)
  if (!openType) throw new LeftoverError('A font of the file is of a kind that cannot be read', [])
  return {
    glyphs: openType,
    emptied: async (...given) => {
      const { program, glyphs } = await openType.emptied(...given)
      const subtype = stream.dict.get(name('Subtype'))
      const about = subtype ? { Subtype: subtype } : { Length1: program.length }
      return { program: context.register(context.flateStream(program, about)), glyphs }
    },
  }
}

async function namingPages<T>(
  document: PDFDocument,
  fonts: readonly { font: PDFDict }[],
  work: () => T | Promise<T>,
): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof LeftoverError)) throw error
    throw new LeftoverError(
      error.message,
      pagesThatUse(document, new Set(fonts.map(({ font }) => font))),
    )
  }
}

/** PDFium writes an object under the number that it had, and always with the generation 0. */
const afterPdfium = ({ objectNumber }: PDFRef) => PDFRef.of(objectNumber)

export type DrawnFonts = {
  codes: DrawnCodes
  onPages: readonly LetterCounts[]
  fonts: ReadonlyMap<PDFRef, PDFDict>
}

export function drawnFontsOf(document: PDFDocument): DrawnFonts {
  const { codes, onPages } = drawnIn(document)
  const keysAfter = <Value>(map: ReadonlyMap<PDFRef, Value>) =>
    new Map(Array.from(map, ([key, value]) => [afterPdfium(key), value]))
  const fonts = Array.from(codes.keys()).flatMap((key) => {
    const font = document.context.lookup(key)
    return font instanceof PDFDict ? [[key, font] as const] : []
  })
  return {
    codes: keysAfter(codes),
    onPages: onPages.map(keysAfter),
    fonts: keysAfter(new Map(fonts)),
  }
}

/** The new code of each old one, for the fonts that were written again. */
export type EmptiedFonts = ReadonlyMap<PDFRef, Numbers>

type Found = DrawnFont & {
  key: PDFRef
  isGone: boolean
  hasLostLetters: boolean
  hasLostText: boolean
  program?: PDFObject
}

function fontsIn(document: PDFDocument, source: DrawnFonts): Found[] {
  const { context } = document
  const now = drawnIn(document)
  const keys = new Set([...source.codes.keys(), ...now.codes.keys()])
  return [...keys].flatMap((key): Found[] => {
    const left = context.lookup(key)
    const font = left instanceof PDFDict ? left : source.fonts.get(key)
    if (!font) return []
    const codes = now.codes.get(key) ?? new Set<number>()
    const before = source.codes.get(key)
    const firstDrawn = [...(before ?? codes)]
    const hasLostLetters = !before || firstDrawn.some((code) => !codes.has(code))
    const hasFewerLetters = source.onPages.some(
      (letters, page) => (letters.get(key) ?? 0) > (now.onPages[page]?.get(key) ?? 0),
    )
    const program = programOf(font)
    return [
      {
        key,
        font,
        codes,
        firstDrawn,
        isSpacedByWords: now.spacedByWords.has(key),
        isGone: font !== left,
        hasLostLetters,
        hasLostText: hasLostLetters || hasFewerLetters,
        program: program instanceof PDFRef ? afterPdfium(program) : program,
      },
    ]
  })
}

/** The program is there when it has to be written again, and then all the lists have to be. */
type Group = { fonts: Found[]; withNewLists: Found[]; program?: Program; order?: NewOrder }

async function groupsToWrite(document: PDFDocument, source: DrawnFonts): Promise<Group[]> {
  const typedWith = fontsToTypeWith(document)
  const typedPrograms = new Set([...typedWith].map(programOf))
  const shared = new Map<PDFObject, Found[]>()
  for (const each of fontsIn(document, source)) {
    if (typedWith.has(each.font)) continue
    const key = each.program ?? each.font
    shared.set(key, [...(shared.get(key) ?? []), each])
  }
  const groups = Array.from(shared.values(), async (all): Promise<Group> => {
    const fonts = all.filter(({ isGone }) => !isGone)
    const [first] = fonts
    if (!first || !all.some(({ hasLostText }) => hasLostText))
      return { fonts: [], withNewLists: [] }
    const { font, program } = first
    const isLost = all.some(({ hasLostLetters }) => hasLostLetters)
    const withNewLists = fonts.filter(
      ({ font, firstDrawn }) => isLost || isListedByUse(font, firstDrawn),
    )
    if (program && typedPrograms.has(program)) return { fonts, withNewLists }
    return namingPages(document, fonts, () => {
      const whole = program && programIn(document, program)
      const drawings = font.has(name('CharProcs')) ? type3In(font) : undefined
      const order = newOrderOf(all, whole?.glyphs ?? drawings ?? WITHOUT_PROGRAM)
      return isLost || order
        ? { fonts, withNewLists: fonts, program: whole, order }
        : { fonts, withNewLists }
    })
  })
  return (await Promise.all(groups)).filter(({ fonts }) => fonts.length)
}

function giveTag({ context }: PDFDocument, fonts: readonly Found[], tag: string): void {
  for (const { font } of fonts) {
    for (const dict of [font, descendantOf(font), describedIn(font)]) if (dict) setTag(dict, tag)
    const program = context.lookup(programOf(font))
    if (program instanceof PDFRawStream) setTagInProgram(program, tag)
  }
}

export async function emptyFonts(document: PDFDocument, source: DrawnFonts): Promise<EmptiedFonts> {
  const groups = await groupsToWrite(document, source)
  const codes = new Map(
    groups.flatMap(({ fonts, order }) =>
      order ? fonts.map(({ key, font }) => [key, order.codesOf(font)] as const) : [],
    ),
  )
  writeCodes(document, codes)
  const tags = freeTags(document)
  for (const { fonts, withNewLists, program, order } of groups)
    await namingPages(document, fonts, async () => {
      const left = await program?.emptied(fonts, order)
      const descriptors = new Set(withNewLists.map(({ font }) => describedIn(font)))
      for (const descriptor of descriptors) {
        for (const list of LISTS_THAT_NO_VIEWER_NEEDS) descriptor?.delete(list)
        const key = PROGRAMS.find((key) => descriptor?.has(key))
        if (left && key) descriptor!.set(key, left.program)
      }
      for (const font of withNewLists) emptyDict(document, font, order, left?.glyphs)
      giveTag(document, fonts, tags.next().value)
    })
  return new Map(
    groups.flatMap(({ withNewLists }) =>
      withNewLists.map(
        ({ key, codes: drawn }) => [key, codes.get(key) ?? asTheyAre(drawn)] as const,
      ),
    ),
  )
}
