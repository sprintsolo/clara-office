import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFPageLeaf,
  PDFRef,
  PDFStream,
  type PDFDocument,
  type PDFObject,
} from 'pdf-lib'
import { at, dictAt, dictOf, name } from '../compose/objects'
import { LeftoverError } from './area'
import { contentOf, isContent, isContentText, operationsIn, unpacked } from './content'
import { codesOfFont, numberIn, type CodesOfFont } from './fonts/character-map'
import { nameOfCodes } from './fonts/names-of-codes'

export type DrawnCodes = ReadonlyMap<PDFRef | PDFDict, ReadonlySet<number>>
type Font = PDFRef | PDFDict

const SHOWS = new Set(['Tj', 'TJ', "'", '"'])

export function* reachedIn({ context }: PDFDocument): Generator<PDFDict | PDFStream> {
  const found = new Set<PDFObject>()
  const left: (PDFObject | undefined)[] = Object.values(context.trailerInfo)
  while (left.length > 0) {
    const next = context.lookup(left.pop())
    if (!next || found.has(next)) continue
    found.add(next)
    if (next instanceof PDFArray) left.push(...next.asArray())
    const dict = dictOf(next)
    if (!dict) continue
    yield next as PDFDict | PDFStream
    left.push(...dict.values())
  }
}

export function drawnCodesOf(document: PDFDocument): DrawnCodes {
  const { context } = document
  const drawn = new Map<Font, Set<number>>()
  const known = new Map<Font, CodesOfFont>()
  const codesOf = (font: Font) => {
    const dict = context.lookupMaybe(font, PDFDict)
    const codes = known.get(font) ?? codesOfFont(dict ?? context.obj({}))
    known.set(font, codes)
    return codes
  }

  const read = new Map<PDFObject, { resources?: PDFDict; font?: Font }[]>()
  const readOnce = (stream: PDFObject | undefined, given?: PDFDict, font?: Font): void => {
    if (!(stream instanceof PDFStream) || at(stream.dict, 'Subtype') === name('Image')) return
    const resources = dictAt(stream.dict, 'Resources') ?? given
    const before = read.get(stream) ?? []
    if (before.some((each) => each.resources === resources && each.font === font)) return
    read.set(stream, [...before, { resources, font }])
    readContent(unpacked(stream), resources, font)
  }

  const readContent = (content: Uint8Array, resources?: PDFDict, inherited?: Font): void => {
    const kept: (Font | undefined)[] = []
    let font = inherited
    for (const { operator, operands } of operationsIn(content)) {
      const named = operands.find((operand) => operand instanceof PDFName)
      if (operator === 'q') kept.push(font)
      else if (operator === 'Q') font = kept.length ? kept.pop() : font
      else if (operator === 'Tf' && named)
        font = dictAt(resources, 'Font')?.get(named) as Font | undefined
      else if (operator === 'Do' && named)
        readOnce(dictAt(resources, 'XObject')?.lookup(named), resources, font)
      else if (operator === 'gs' && named) {
        const state = dictAt(resources, 'ExtGState')?.lookup(named)
        const given = state instanceof PDFDict ? state : undefined
        if (given?.has(name('Font')))
          throw new LeftoverError(
            'The file chooses a font in a graphics state, and nobody can read the text in it',
            [],
          )
        readOnce(at(dictAt(given, 'SMask'), 'G'), resources, font)
      } else if (SHOWS.has(operator) && font) {
        const codes = drawn.get(font) ?? new Set()
        drawn.set(font, codes)
        for (const { bytes } of operands.flat().filter(isContentText))
          addCodes(codes, bytes, codesOf(font))
      }
    }
  }

  for (const found of reachedIn(document))
    if (found instanceof PDFPageLeaf) readContent(contentOf(document, found), found.Resources())
    else if (found instanceof PDFStream && isContent(found)) readOnce(found)

  let count: number
  do {
    count = read.size
    for (const [font, codes] of drawn) {
      const dict = context.lookupMaybe(font, PDFDict)
      const glyphs = dictAt(dict, 'CharProcs')
      if (!dict || !glyphs) continue
      const nameOf = nameOfCodes(dict)
      for (const code of codes) {
        const glyph = nameOf(code)
        if (glyph) readOnce(glyphs.lookup(name(glyph)), dictAt(dict, 'Resources'))
      }
    }
  } while (read.size > count)
  return drawn
}

function addCodes(codes: Set<number>, bytes: Uint8Array, { lengthAt }: CodesOfFont): void {
  for (let index = 0; index < bytes.length;) {
    const length = lengthAt(bytes, index)
    codes.add(numberIn(bytes.subarray(index, index + length)))
    index += length
  }
}
