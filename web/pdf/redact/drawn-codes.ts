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
import { at, dictAt, dictOf, itemsAt, name } from '../compose/objects'
import { LeftoverError } from './area'
import {
  contentOf,
  fill,
  isContent,
  isContentText,
  operationsIn,
  replaced,
  unpacked,
  type ContentText,
} from './content'
import { codesOfFont, numberIn, type CodesOfFont } from './fonts/character-map'
import { nameOfCodes } from './fonts/names-of-codes'
import type { Numbers } from './fonts/numbers'

export type FontKey = PDFRef | PDFDict
/** The codes of each font, in the order in which the file first draws them. */
export type DrawnCodes = ReadonlyMap<FontKey, ReadonlySet<number>>
export type LetterCounts = ReadonlyMap<FontKey, number>
export type DrawnText = { owner: PDFPageLeaf | PDFStream; font: FontKey; text: ContentText }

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

type TextState = { font?: FontKey; isSpaced: boolean }
const AT_FIRST: TextState = { isSpaced: false }
type Content = { letters: Map<FontKey, number>; holds: Content[] }

const looksOf = (page: PDFPageLeaf): PDFObject[] =>
  itemsAt(page, 'Annots').flatMap((annotation) => {
    const look = at(dictAt(dictOf(page.context.lookup(annotation)), 'AP'), 'N')
    if (look instanceof PDFDict)
      return look.values().flatMap((state) => page.context.lookup(state) ?? [])
    return look ? [look] : []
  })

function lettersIn(contents: readonly Content[]): LetterCounts {
  const sums = new Map<Content, LetterCounts>()
  const sumOf = (content: Content): LetterCounts => {
    const known = sums.get(content)
    if (known) return known
    sums.set(content, new Map())
    const sum = added([content.letters, ...content.holds.map(sumOf)])
    sums.set(content, sum)
    return sum
  }
  return added(contents.map(sumOf))
}

function added(counts: readonly LetterCounts[]): LetterCounts {
  const sum = new Map<FontKey, number>()
  for (const each of counts)
    for (const [font, count] of each) sum.set(font, (sum.get(font) ?? 0) + count)
  return sum
}

function codesOfFontsIn({ context }: PDFDocument): (font: FontKey) => CodesOfFont {
  const known = new Map<FontKey, CodesOfFont>()
  return (font) => {
    const dict = context.lookupMaybe(font, PDFDict)
    const codes = known.get(font) ?? codesOfFont(dict ?? context.obj({}))
    known.set(font, codes)
    return codes
  }
}

export const drawnCodesOf = (document: PDFDocument): DrawnCodes => drawnIn(document).codes

export function drawnIn(
  document: PDFDocument,
  onText: (drawn: DrawnText) => void = () => {},
): { codes: DrawnCodes; onPages: readonly LetterCounts[]; spacedByWords: ReadonlySet<FontKey> } {
  const { context } = document
  const drawn = new Map<FontKey, Set<number>>()
  const spacedByWords = new Set<FontKey>()
  const codesOf = codesOfFontsIn(document)

  type Read = TextState & { resources?: PDFDict; content: Content }
  const read = new Map<PDFObject, Read[]>()
  const readOnce = (
    stream: PDFObject | undefined,
    given?: PDFDict,
    { font, isSpaced }: TextState = AT_FIRST,
  ): Content[] => {
    if (!(stream instanceof PDFStream) || at(stream.dict, 'Subtype') === name('Image')) return []
    const resources = dictAt(stream.dict, 'Resources') ?? given
    const before = read.get(stream) ?? []
    const same = before.find(
      (each) => each.resources === resources && each.font === font && each.isSpaced === isSpaced,
    )
    if (same) return [same.content]
    const content: Content = { letters: new Map(), holds: [] }
    read.set(stream, [...before, { resources, font, isSpaced, content }])
    readContent(stream, unpacked(stream), content, resources, { font, isSpaced })
    return [content]
  }

  const readContent = (
    owner: PDFPageLeaf | PDFStream,
    bytes: Uint8Array,
    { letters, holds }: Content,
    resources?: PDFDict,
    inherited: TextState = AT_FIRST,
  ): void => {
    const kept: TextState[] = []
    let state = inherited
    for (const { operator, operands } of operationsIn(bytes)) {
      const named = operands.find((operand) => operand instanceof PDFName)
      if (operator === 'Tw' || operator === '"') state = { ...state, isSpaced: operands[0] !== 0 }
      const { font, isSpaced } = state
      if (operator === 'q') kept.push(state)
      else if (operator === 'Q') state = kept.pop() ?? state
      else if (operator === 'Tf' && named)
        state = { ...state, font: dictAt(resources, 'Font')?.get(named) as FontKey | undefined }
      else if (operator === 'Do' && named)
        holds.push(...readOnce(dictAt(resources, 'XObject')?.lookup(named), resources, state))
      else if (operator === 'gs' && named) {
        const settings = dictAt(resources, 'ExtGState')?.lookup(named)
        const given = settings instanceof PDFDict ? settings : undefined
        if (given?.has(name('Font')))
          throw new LeftoverError(
            'The file chooses a font in a graphics state, and nobody can read the text in it',
            [],
          )
        holds.push(...readOnce(at(dictAt(given, 'SMask'), 'G'), resources, state))
      } else if (SHOWS.has(operator) && font) {
        const codes = drawn.get(font) ?? new Set()
        drawn.set(font, codes)
        if (isSpaced) spacedByWords.add(font)
        for (const text of operands.flat().filter(isContentText)) {
          const own = codesIn(text.bytes, codesOf(font))
          for (const code of own) codes.add(code)
          letters.set(font, (letters.get(font) ?? 0) + own.length)
          onText({ owner, font, text })
        }
      }
    }
  }

  const pages = new Map<PDFPageLeaf, Content>()
  const readPage = (page: PDFPageLeaf) => {
    if (pages.has(page)) return
    const content: Content = { letters: new Map(), holds: [] }
    pages.set(page, content)
    readContent(page, contentOf(document, page), content, page.Resources())
  }
  const listed = document.getPages().map(({ node }) => node)
  listed.forEach(readPage)
  for (const found of reachedIn(document))
    if (found instanceof PDFPageLeaf) readPage(found)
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

  const onPages = listed.map((page) => {
    const looks = looksOf(page).flatMap((look) => read.get(look)?.[0]?.content ?? [])
    return lettersIn([pages.get(page)!, ...looks])
  })
  return { codes: drawn, onPages, spacedByWords }
}

export function codesIn(bytes: Uint8Array, { lengthAt }: CodesOfFont): number[] {
  const codes: number[] = []
  for (let index = 0; index < bytes.length;) {
    const length = lengthAt(bytes, index)
    codes.push(numberIn(bytes.subarray(index, index + length)))
    index += length
  }
  return codes
}

/** Writes the texts of the file with the new codes of their fonts. */
export function writeCodes(document: PDFDocument, codesNow: ReadonlyMap<FontKey, Numbers>): void {
  if (!codesNow.size) return
  const codesOf = codesOfFontsIn(document)
  type Text = { start: number; end: number; by?: string }
  const texts = new Map<PDFPageLeaf | PDFStream, Map<number, Text>>()
  drawnIn(document, ({ owner, font, text: { bytes, start, end } }) => {
    const [numbers, codes] = [codesNow.get(font), codesOf(font)]
    const now = numbers && codesIn(bytes, codes).map((code) => codes.bytesOf(numbers.get(code)!))
    const by = now && `<${Buffer.concat(now).toString('hex')}>`
    const own = texts.get(owner) ?? new Map<number, Text>()
    texts.set(owner, own)
    if (own.has(start) && own.get(start)!.by !== by)
      throw new LeftoverError('A drawing has other fonts in other places', [])
    own.set(start, { start, end, by })
  })
  for (const [owner, own] of texts) {
    const changes = [...own.values()].flatMap(({ by, ...at }) =>
      by === undefined ? [] : [{ ...at, by }],
    )
    if (!changes.length) continue
    const content = replaced(contentOf(document, owner), changes)
    if (owner instanceof PDFStream) fill(owner, content)
    else
      owner.set(PDFName.Contents, document.context.register(document.context.flateStream(content)))
  }
}
