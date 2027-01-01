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
import { drawnCodesOf, type DrawnCodes } from './drawn-codes'
import { pagesThatUse } from './file-places'
import { codesOfFont } from './fonts/character-map'
import {
  areOfWholeAlphabets,
  keepCodes,
  keepGlyphsOfCids,
  keepNames,
  keepTexts,
  keepWidths,
  keepWidthsOfCids,
} from './fonts/measures'
import { descendantOf, emptiedOpenType, UNTOLD_ORDER, type Drawn } from './fonts/open-type'
import { emptiedType1 } from './fonts/type1'
import { emptyType3 } from './fonts/type3'

export { drawTheSame } from './fonts/draw-the-same'

export const PROGRAMS = ['FontFile', 'FontFile2', 'FontFile3'].map(name)
const LISTS_THAT_NO_VIEWER_NEEDS = ['CharSet', 'CIDSet'].map(name)
const TAG_OF_SUBSET = /^[A-Z]{6}\+/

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

function emptyDict(document: PDFDocument, font: PDFDict, codes: ReadonlySet<number>): void {
  const descendant = descendantOf(font)
  if (descendant) {
    const { cidOf } = codesOfFont(font)
    if (cidOf) {
      const cids = new Set(Array.from(codes, (code) => cidOf(code) ?? 0))
      const own = descendant.clone(document.context)
      const listed = at(own, 'CIDToGIDMap')
      keepWidthsOfCids(own, cids)
      if (listed instanceof PDFStream) keepGlyphsOfCids(own, unpacked(listed), cids)
      font.set(name('DescendantFonts'), document.context.obj([document.context.register(own)]))
    } else if (!areOfWholeAlphabets(descendant)) {
      throw new LeftoverError(UNTOLD_ORDER, [])
    }
    keepCodes(font, codes)
  } else {
    if (font.has(name('CharProcs'))) emptyType3(document, font, codes)
    keepWidths(font, codes, programOf(font) !== undefined)
    keepNames(font, codes)
  }
  keepTexts(font, codes)
}

async function emptiedProgram(
  { context }: PDFDocument,
  program: PDFObject,
  drawn: readonly Drawn[],
): Promise<PDFRef> {
  const stream = context.lookup(program)
  if (!(stream instanceof PDFRawStream)) throw new LeftoverError('A font has no program', [])
  const bytes = Buffer.from(unpacked(stream))
  const type1 = emptiedType1(bytes, drawn)
  if (type1) {
    const [Length1, Length2, Length3] = type1.lengths
    return context.register(context.flateStream(type1.program, { Length1, Length2, Length3 }))
  }
  const left = await emptiedOpenType(bytes, drawn)
  if (!left) throw new LeftoverError('A font of the file is of a kind that cannot be read', [])
  const subtype = stream.dict.get(name('Subtype'))
  return context.register(
    context.flateStream(left, subtype ? { Subtype: subtype } : { Length1: left.length }),
  )
}

async function namingPages<T>(
  document: PDFDocument,
  fonts: readonly PDFDict[],
  work: () => T | Promise<T>,
): Promise<T> {
  try {
    return await work()
  } catch (error) {
    if (!(error instanceof LeftoverError)) throw error
    throw new LeftoverError(error.message, pagesThatUse(document, new Set(fonts)))
  }
}

/** PDFium writes an object under the number that it had, and always with the generation 0. */
const afterPdfium = <Key>(key: Key) => (key instanceof PDFRef ? PDFRef.of(key.objectNumber) : key)

export type DrawnFonts = { codes: DrawnCodes; programs: ReadonlyMap<PDFRef | PDFDict, PDFObject> }

export function drawnFontsOf(document: PDFDocument): DrawnFonts {
  const codes = new Map<PDFRef | PDFDict, ReadonlySet<number>>()
  const programs = new Map<PDFRef | PDFDict, PDFObject>()
  for (const [key, drawn] of drawnCodesOf(document)) {
    const font = document.context.lookup(key)
    const program = font instanceof PDFDict && programOf(font)
    codes.set(afterPdfium(key), drawn)
    if (program) programs.set(afterPdfium(key), afterPdfium(program))
  }
  return { codes, programs }
}

export async function emptyFonts(document: PDFDocument, source: DrawnFonts): Promise<PDFRef[]> {
  const { context } = document
  const [before, now] = [source.codes, drawnCodesOf(document)]
  const kept = fontsToTypeWith(document)
  const drawnBefore = [...before.keys()].filter((key) => key instanceof PDFRef)
  const all = [...new Set([...drawnBefore, ...now.keys()])].flatMap((key) => {
    const font = context.lookup(key)
    if (!(font instanceof PDFDict) || kept.has(font)) return []
    const codes = now.get(key) ?? new Set<number>()
    const isLost =
      !(key instanceof PDFRef) || [...(before.get(key) ?? [])].some((code) => !codes.has(code))
    return [{ key, font, codes, isLost, program: programOf(font) }]
  })
  const ofGoneFonts = drawnBefore.flatMap((key) =>
    context.lookup(key) ? [] : (source.programs.get(key) ?? []),
  )
  const lost = new Set([
    ...all.flatMap(({ isLost, program }) => (isLost && program ? [program] : [])),
    ...ofGoneFonts.filter((program) => context.lookup(program)),
  ])
  const toEmpty = all.filter(({ isLost, program }) => isLost || (program && lost.has(program)))
  const isTypedWith = new Set([...kept].map(programOf))

  for (const program of lost) {
    if (isTypedWith.has(program)) continue
    const drawn = toEmpty.filter((each) => each.program === program)
    const fonts = drawn.map(({ font }) => font)
    const left = await namingPages(document, fonts, () => emptiedProgram(document, program, drawn))
    for (const descriptor of new Set(fonts.map((font) => describedIn(font)!)))
      for (const key of PROGRAMS) if (descriptor.get(key) === program) descriptor.set(key, left)
  }
  for (const { font, codes } of toEmpty) {
    const descriptor = describedIn(font)
    for (const list of LISTS_THAT_NO_VIEWER_NEEDS) descriptor?.delete(list)
    await namingPages(document, [font], () => emptyDict(document, font, codes))
  }
  return toEmpty.flatMap(({ key }) => (key instanceof PDFRef ? [key] : []))
}
