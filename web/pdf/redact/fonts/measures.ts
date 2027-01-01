import { PDFArray, PDFDict, PDFName, PDFNumber, PDFStream, type PDFObject } from 'pdf-lib'
import { at, dictAt, itemsAt, name } from '../../compose/objects'
import { characterMapIn, codesOfFont, textIn, writtenMap, type Codes } from './character-map'
import { differencesIn } from './names-of-codes'
import { byNewNumber, followUse, type Numbers } from './numbers'
import { descendantOf } from './order'

const numbersAt = (font: PDFDict, key: string): number[] =>
  itemsAt(font, key).map((item) => {
    const width = font.context.lookup(item)
    return width instanceof PDFNumber ? width.asNumber() : 0
  })

export function keepWidths(font: PDFDict, codes: Numbers, isEmbedded: boolean): void {
  const first = at(font, 'FirstChar')
  if (!(at(font, 'Widths') instanceof PDFArray) || !(first instanceof PDFNumber)) return
  const before = numbersAt(font, 'Widths')
  if (!before.length) return
  const start = first.asNumber()
  const isListed = (code: number) => code >= start && code < start + before.length
  const widths = new Map(
    byNewNumber(codes).flatMap(([old, code]) =>
      isListed(old) ? [[code, before[old - start]!]] : [],
    ),
  )

  /** A viewer that has to find another font takes one of a typewriter when all the widths are the same. */
  const [one, ...others] = new Set([...widths.values()].filter(Boolean))
  const wereSame = new Set(before.filter(Boolean)).size < 2
  const looksTyped = one !== undefined && !others.length && !wereSame && !isEmbedded
  const isUsed = new Set(codes.values())
  const free = Array.from({ length: 256 }, (_, code) => code).findLast((code) => !isUsed.has(code))
  if (free !== undefined && (looksTyped || !widths.size)) widths.set(free, one ? one + 1 : 0)

  const low = Math.min(...widths.keys())
  const high = Math.max(...widths.keys())
  const kept = Array.from({ length: high - low + 1 }, (_, index) => widths.get(low + index) ?? 0)
  font.set(name('FirstChar'), PDFNumber.of(low))
  font.set(name('LastChar'), PDFNumber.of(high))
  font.set(name('Widths'), font.context.obj(kept))
}

type Listed = { first: number; last: number; valuesOf(cid: number): PDFObject[] }

/** `W` and `W2`: a list for the CIDs from a first one, or the same for all from a first to a last (ISO 32000-2, 9.7.4.3). */
function listedIn(font: PDFDict, key: 'W' | 'W2'): Listed[] {
  const items = itemsAt(font, key).map((item) => font.context.lookup(item))
  const size = key === 'W' ? 1 : 3
  const listed: Listed[] = []
  for (let index = 0; index + 1 < items.length;) {
    const first = Number(String(items[index]))
    const next = items[index + 1]
    if (next instanceof PDFArray) {
      const values = next.asArray()
      const valuesOf = (cid: number) => values.slice((cid - first) * size, (cid - first + 1) * size)
      listed.push({ first, last: first + Math.ceil(values.length / size) - 1, valuesOf })
      index += 2
    } else {
      const same = items.slice(index + 2, index + 2 + size).filter((value) => value !== undefined)
      listed.push({ first, last: Number(String(next)), valuesOf: () => same })
      index += 2 + size
    }
  }
  return listed
}

function keepListed(font: PDFDict, key: 'W' | 'W2', cids: Numbers): void {
  const listed = listedIn(font, key)
  if (!listed.length) return
  const { context } = font
  const kept = byNewNumber(cids).flatMap(([old, cid]) => {
    const range = listed.findLast(({ first, last }) => old >= first && old <= last)
    return range ? [PDFNumber.of(cid), context.obj(range.valuesOf(old))] : []
  })
  font.set(name(key), context.obj(kept))
}

export function keepWidthsOfCids(font: PDFDict, cids: Numbers): void {
  keepListed(font, 'W', cids)
  keepListed(font, 'W2', cids)
}

const LETTERS_OF_AN_ALPHABET = 90
export const areOfWholeAlphabets = (font: PDFDict): boolean =>
  [...listedIn(font, 'W'), ...listedIn(font, 'W2')].every(
    ({ first, last }) => last - first >= LETTERS_OF_AN_ALPHABET,
  )

type Range = { first: number; last: number }
const rangesIn = (font: PDFDict, key: 'ToUnicode' | 'Encoding'): Range[] => {
  const stream = at(font, key)
  if (!(stream instanceof PDFStream)) return []
  const { texts, cids } = characterMapIn(stream)
  return [...texts, ...cids].map(({ low, high }) => ({ first: low, last: high }))
}

/** Programs list what they say of the letters as the text uses them, also when the numbers of the letters tell nothing. */
export function isListedByUse(font: PDFDict, firstDrawn: readonly number[]): boolean {
  const { cidOf } = codesOfFont(font)
  const descendant = descendantOf(font)
  const named = Array.from(differencesIn(font).keys(), (code) => ({ first: code, last: code }))
  const ofCodes = [rangesIn(font, 'ToUnicode'), rangesIn(font, 'Encoding'), named]
  const ofCids = descendant && cidOf ? [listedIn(descendant, 'W'), listedIn(descendant, 'W2')] : []
  const isByUse = (list: readonly Range[], numbers: readonly (number | undefined)[]) => {
    const places = numbers.map((number = -1) =>
      list.findLastIndex(({ first, last }) => number >= first && number <= last),
    )
    const isInOrder = list.every(({ first }, index) => !index || first >= list[index - 1]!.first)
    return !isInOrder && followUse(places.filter((place) => place >= 0))
  }
  return (
    ofCodes.some((list) => isByUse(list, firstDrawn)) ||
    ofCids.some((list) =>
      isByUse(
        list,
        firstDrawn.map((code) => cidOf?.(code)),
      ),
    )
  )
}

export function keepGlyphsOfCids(
  font: PDFDict,
  glyphOf: (cid: number) => number,
  cids: Numbers,
): void {
  const glyphs = Buffer.alloc(2 * (Math.max(0, ...cids.values()) + 1))
  for (const [old, cid] of cids) glyphs.writeUInt16BE(glyphOf(old), 2 * cid)
  font.set(name('CIDToGIDMap'), font.context.register(font.context.flateStream(glyphs)))
}

export function keepTexts(font: PDFDict, codes: Numbers): void {
  const stream = at(font, 'ToUnicode')
  if (!(stream instanceof PDFStream)) return
  const map = characterMapIn(stream)
  const found = byNewNumber(codes).flatMap(([old, code]) => {
    const text = textIn(map, old)
    return text ? [{ code, ...text }] : []
  })
  const lengths = [...new Set(found.map(({ length }) => length))]
  const spaces: Codes[] = lengths.map((length) => ({ low: 0, high: 256 ** length - 1, length }))
  const texts = found.map(({ code, length, text }) => ({ code, length, text }))
  const written = writtenMap({ name: 'Adobe-Identity-UCS', base: map.base, spaces, texts })
  font.set(name('ToUnicode'), font.context.register(font.context.flateStream(written)))
}

export function keepCodes(font: PDFDict, codes: Numbers, cidsNow: Numbers): void {
  const stream = at(font, 'Encoding')
  const { map, cidOf, bytesOf } = codesOfFont(font)
  if (!(stream instanceof PDFStream) || !map || !cidOf) return
  const isVertical = String(at(stream.dict, 'WMode')) === '1' || !!map.base?.endsWith('-V')
  const cids = byNewNumber(codes).map(([old, code]) => ({
    code,
    length: bytesOf(old).length,
    cid: cidsNow.get(cidOf(old) ?? 0) ?? 0,
  }))
  const written = writtenMap({ name: 'Letters', isVertical, spaces: map.spaces, cids })
  const entries = { Type: 'CMap', CMapName: 'Letters', WMode: isVertical ? 1 : 0 }
  font.set(name('Encoding'), font.context.register(font.context.flateStream(written, entries)))
}

export function keepNames(font: PDFDict, codes: Numbers): void {
  const encoding = dictAt(font, 'Encoding')
  if (!encoding?.has(PDFName.of('Differences'))) return
  const differences = differencesIn(font)
  setNames(font, codes, (code) => differences.get(code))
}

export function setNames(
  font: PDFDict,
  codes: Numbers,
  nameOf: (old: number) => PDFName | undefined,
): void {
  const given = at(font, 'Encoding')
  const own =
    given instanceof PDFDict
      ? given.clone(font.context)
      : font.context.obj({ Type: 'Encoding', ...(given && { BaseEncoding: given }) })
  const named = byNewNumber(codes).flatMap(([old, code]) => {
    const glyph = nameOf(old)
    return glyph ? [PDFNumber.of(code), glyph] : []
  })
  if (!named.length && !(given instanceof PDFDict)) return
  own.set(name('Differences'), font.context.obj(named))
  font.set(name('Encoding'), own)
}
