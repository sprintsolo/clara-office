import { byNewNumber, type Numbers } from './numbers'
import { u16, u16s, u32, u32s, type Tables } from './sfnt'

const [FORM_OF_PLACES, GLYPHS, METRICS] = [50, 4, 34]
const [SHORT, LONG] = [0, 1]

function placesIn(tables: Tables): number[] {
  const [glyphs, places, head] = ['glyf', 'loca', 'head'].map((tag) => tables.get(tag))
  if (!glyphs || !places || !head) return []
  const isLong = u16(head, FORM_OF_PLACES) !== SHORT
  return Array.from({ length: Math.floor(places.length / (isLong ? 4 : 2)) }, (_, index) =>
    isLong ? u32(places, 4 * index) : 2 * u16(places, 2 * index),
  )
}

export function outlinesInGlyf(tables: Tables): Buffer[] {
  const places = placesIn(tables)
  return places.slice(1).map((end, glyph) => tables.get('glyf')!.subarray(places[glyph], end))
}

function setOutlines(tables: Tables, outlines: readonly Buffer[]): void {
  const padded = outlines.map((outline) =>
    Buffer.concat([outline, Buffer.alloc(-outline.length & 3)]),
  )
  let end = 0
  tables.set('glyf', padded.some(({ length }) => length) ? Buffer.concat(padded) : Buffer.alloc(1))
  tables.set('loca', u32s(0, ...padded.map(({ length }) => (end += length))))
  tables.set('head', withNumberAt(tables.get('head')!, FORM_OF_PLACES, LONG))
}

/**
 * Viewers draw a glyph to the end of the table when the place of the next one is wrong, and take every form of the places
 * but 0 for the long one. HarfBuzz draws nothing then.
 */
export function repairPlaces(tables: Tables): void {
  const [glyphs, head, places] = [tables.get('glyf'), tables.get('head'), placesIn(tables)]
  if (!glyphs || !head || !places.length) return
  const isWrong = (place: number, index: number) =>
    place > glyphs.length || place < (places[index - 1] ?? 0)
  if (u16(head, FORM_OF_PLACES) <= LONG && !places.some(isWrong)) return
  const outlines = places.slice(1).map((end, glyph) => {
    const start = places[glyph]!
    return glyphs.subarray(start, end < start ? glyphs.length : end)
  })
  setOutlines(tables, outlines)
}

const [HEADER, WIDE, ONE_SCALE, TWO_SCALES, FOUR_SCALES, MORE] = [10, 1, 8, 0x40, 0x80, 0x20]
/** A glyph can be made of others, which it names by their numbers (OpenType 1.9.1, glyf). */
function* placesOfParts(outline: Buffer): Generator<number> {
  if (outline.length < HEADER || outline.readInt16BE(0) >= 0) return
  for (let at = HEADER, flags = MORE; flags & MORE && at + 4 <= outline.length;) {
    flags = u16(outline, at)
    yield at + 2
    at += 4 + (flags & WIDE ? 4 : 2)
    at += flags & ONE_SCALE ? 2 : flags & TWO_SCALES ? 4 : flags & FOUR_SCALES ? 8 : 0
  }
}

export const partsOf = (outline: Buffer): number[] =>
  Array.from(placesOfParts(outline), (place) => u16(outline, place))

function withPartsAt(outline: Buffer, numbers: Numbers): Buffer {
  const own = Buffer.from(outline)
  for (const place of placesOfParts(outline))
    own.writeUInt16BE(numbers.get(u16(own, place))!, place)
  return own
}

function metricsIn(tables: Tables): (glyph: number) => Buffer {
  const [metrics, count] = [tables.get('hmtx')!, u16(tables.get('hhea')!, METRICS)]
  const last = 4 * (count - 1)
  return (glyph) =>
    glyph < count
      ? metrics.subarray(4 * glyph, 4 * glyph + 4)
      : Buffer.concat([
          metrics.subarray(last, last + 2),
          u16s(u16(metrics, last + 4 + 2 * (glyph - count))),
        ])
}

const withNumberAt = (table: Buffer, at: number, number: number) =>
  Buffer.concat([table.subarray(0, at), u16s(number), table.subarray(at + 2)])

/** Gives the glyphs of a font other numbers, from 0 on without a gap. What names them by their letters is not changed. */
export function renumberGlyphs(tables: Tables, numbers: Numbers): void {
  const inOrder = byNewNumber(numbers).map(([old]) => old)
  const metricsOf = metricsIn(tables)
  const outlines = outlinesInGlyf(tables)
  tables.set('hmtx', Buffer.concat(inOrder.map(metricsOf)))
  tables.set('hhea', withNumberAt(tables.get('hhea')!, METRICS, inOrder.length))
  tables.set('maxp', withNumberAt(tables.get('maxp')!, GLYPHS, inOrder.length))
  if (!outlines.length) return
  setOutlines(
    tables,
    inOrder.map((old) => withPartsAt(outlines[old] ?? Buffer.alloc(0), numbers)),
  )
}
