import { byNewNumber, type Numbers } from './numbers'
import { u16, u16s, u32, u32s, type Tables } from './sfnt'

const [IS_LONG, GLYPHS, METRICS] = [50, 4, 34]

export function outlinesInGlyf(tables: Tables): Buffer[] {
  const [glyphs, places, head] = ['glyf', 'loca', 'head'].map((tag) => tables.get(tag))
  if (!glyphs || !places || !head) return []
  const isLong = u16(head, IS_LONG) !== 0
  const count = places.length / (isLong ? 4 : 2) - 1
  const placeOf = (glyph: number) => (isLong ? u32(places, 4 * glyph) : 2 * u16(places, 2 * glyph))
  return Array.from({ length: Math.max(0, Math.floor(count)) }, (_, glyph) =>
    glyphs.subarray(placeOf(glyph), placeOf(glyph + 1)),
  )
}

const [HEADER, WIDE, ONE_SCALE, TWO_SCALES, FOUR_SCALES, MORE] = [10, 1, 8, 0x40, 0x80, 0x20]
/** A glyph can be made of others, which it names by their numbers (OpenType 1.9.1, glyf). */
function withPartsAt(outline: Buffer, numbers: Numbers): Buffer {
  if (outline.length < HEADER || outline.readInt16BE(0) >= 0) return outline
  const own = Buffer.from(outline)
  for (let at = HEADER, flags = MORE; flags & MORE && at + 4 <= own.length;) {
    flags = u16(own, at)
    own.writeUInt16BE(numbers.get(u16(own, at + 2)) ?? 0, at + 2)
    at += 4 + (flags & WIDE ? 4 : 2)
    at += flags & ONE_SCALE ? 2 : flags & TWO_SCALES ? 4 : flags & FOUR_SCALES ? 8 : 0
  }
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
  const moved = inOrder.map((old) => {
    const outline = withPartsAt(outlines[old] ?? Buffer.alloc(0), numbers)
    return Buffer.concat([outline, Buffer.alloc(-outline.length & 3)])
  })
  let end = 0
  tables.set('glyf', moved.some(({ length }) => length) ? Buffer.concat(moved) : Buffer.alloc(1))
  tables.set('loca', u32s(0, ...moved.map(({ length }) => (end += length))))
  tables.set('head', withNumberAt(tables.get('head')!, IS_LONG, 1))
}
