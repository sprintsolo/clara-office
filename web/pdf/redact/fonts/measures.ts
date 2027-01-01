import { PDFArray, PDFDict, PDFName, PDFNumber, PDFStream, type PDFObject } from 'pdf-lib'
import { at, dictAt, itemsAt, name } from '../../compose/objects'
import { characterMapIn, codesOfFont, textIn, writtenMap, type Codes } from './character-map'
import { differencesIn } from './names-of-codes'

type Kept = ReadonlySet<number>

const numbersAt = (font: PDFDict, key: string): number[] =>
  itemsAt(font, key).map((item) => {
    const width = font.context.lookup(item)
    return width instanceof PDFNumber ? width.asNumber() : 0
  })

export function keepWidths(font: PDFDict, codes: Kept, isEmbedded: boolean): void {
  const first = at(font, 'FirstChar')
  if (!(at(font, 'Widths') instanceof PDFArray) || !(first instanceof PDFNumber)) return
  const before = numbersAt(font, 'Widths')
  if (!before.length) return
  const start = first.asNumber()
  const isListed = (code: number) => code >= start && code < start + before.length
  const widths = new Map([...codes].filter(isListed).map((code) => [code, before[code - start]!]))

  /** A viewer that has to find another font takes one of a typewriter when all the widths are the same. */
  const [one, ...others] = new Set([...widths.values()].filter(Boolean))
  const wereSame = new Set(before.filter(Boolean)).size < 2
  const looksTyped = one !== undefined && !others.length && !wereSame && !isEmbedded
  const free = Array.from({ length: 256 }, (_, code) => code).findLast((code) => !codes.has(code))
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

function keepListed(font: PDFDict, key: 'W' | 'W2', cids: Kept): void {
  const listed = listedIn(font, key)
  if (!listed.length) return
  const { context } = font
  const kept = [...cids]
    .sort((a, b) => a - b)
    .flatMap((cid) => {
      const range = listed.findLast(({ first, last }) => cid >= first && cid <= last)
      return range ? [PDFNumber.of(cid), context.obj(range.valuesOf(cid))] : []
    })
  font.set(name(key), context.obj(kept))
}

export function keepWidthsOfCids(font: PDFDict, cids: Kept): void {
  keepListed(font, 'W', cids)
  keepListed(font, 'W2', cids)
}

const LETTERS_OF_AN_ALPHABET = 90
export const areOfWholeAlphabets = (font: PDFDict): boolean =>
  [...listedIn(font, 'W'), ...listedIn(font, 'W2')].every(
    ({ first, last }) => last - first >= LETTERS_OF_AN_ALPHABET,
  )

export function keepGlyphsOfCids(font: PDFDict, listed: Uint8Array, cids: Kept): void {
  const glyphs = Buffer.alloc(2 * (Math.max(0, ...cids) + 1))
  for (const cid of cids) glyphs.set(listed.subarray(2 * cid, 2 * cid + 2), 2 * cid)
  font.set(name('CIDToGIDMap'), font.context.register(font.context.flateStream(glyphs)))
}

export function keepTexts(font: PDFDict, codes: Kept): void {
  const stream = at(font, 'ToUnicode')
  if (!(stream instanceof PDFStream)) return
  const map = characterMapIn(stream)
  const found = [...codes]
    .sort((a, b) => a - b)
    .flatMap((code) => {
      const text = textIn(map, code)
      return text ? [{ code, ...text }] : []
    })
  const lengths = [...new Set(found.map(({ length }) => length))]
  const spaces: Codes[] = lengths.map((length) => ({ low: 0, high: 256 ** length - 1, length }))
  const texts = found.map(({ code, length, text }) => ({ code, length, text }))
  const written = writtenMap({ name: 'Adobe-Identity-UCS', base: map.base, spaces, texts })
  font.set(name('ToUnicode'), font.context.register(font.context.flateStream(written)))
}

export function keepCodes(font: PDFDict, codes: Kept): void {
  const stream = at(font, 'Encoding')
  const { map, cidOf, bytesOf } = codesOfFont(font)
  if (!(stream instanceof PDFStream) || !map || !cidOf) return
  const isVertical = String(at(stream.dict, 'WMode')) === '1' || !!map.base?.endsWith('-V')
  const cids = [...codes]
    .sort((a, b) => a - b)
    .map((code) => ({ code, length: bytesOf(code).length, cid: cidOf(code) ?? 0 }))
  const written = writtenMap({ name: 'Letters', isVertical, spaces: map.spaces, cids })
  const entries = { Type: 'CMap', CMapName: 'Letters', WMode: isVertical ? 1 : 0 }
  font.set(name('Encoding'), font.context.register(font.context.flateStream(written, entries)))
}

export function keepNames(font: PDFDict, codes: Kept): void {
  const encoding = dictAt(font, 'Encoding')
  if (!encoding?.has(PDFName.of('Differences'))) return
  const kept = [...differencesIn(font)]
    .filter(([code]) => codes.has(code))
    .sort(([a], [b]) => a - b)
  const own = encoding.clone(font.context)
  own.set(
    name('Differences'),
    font.context.obj(kept.flatMap(([code, glyph]) => [PDFNumber.of(code), glyph])),
  )
  font.set(name('Encoding'), own)
}
