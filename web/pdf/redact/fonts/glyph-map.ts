import { MACINTOSH_GLYPHS } from './names'
import { byNewNumber, type Numbers } from './numbers'
import { u16, u16s, u32, u32s } from './sfnt'

export type GlyphMap = {
  platform: number
  encoding: number
  format: number
  glyphs: ReadonlyMap<number, number>
}

const HIGHEST = 0xffff

function* pairsIn(table: Buffer, start: number, format: number): Generator<[number, number]> {
  const at = (offset: number) => u16(table, start + offset)
  if (format === 0)
    for (let code = 0; code < 256; code++) yield [code, table[start + 6 + code] ?? 0]
  if (format === 6)
    for (let index = 0; index < at(8); index++) yield [at(6) + index, at(10 + 2 * index)]
  if (format === 4) {
    const size = at(6)
    const [ends, starts, deltas, offsets] = [14, 16 + size, 16 + 2 * size, 16 + 3 * size]
    for (let segment = 0; segment < size; segment += 2) {
      const [first, last] = [at(starts + segment), at(ends + segment)]
      const [delta, offset] = [at(deltas + segment), at(offsets + segment)]
      for (let code = first; code <= last && code < HIGHEST; code++) {
        const place = offsets + segment + offset + 2 * (code - first)
        const glyph = offset && offset !== HIGHEST ? at(place) : code
        yield [code, glyph && (glyph + delta) & HIGHEST]
      }
    }
  }
  if (format === 12) {
    const groups = Math.min(u32(table, start + 12), table.length / 12)
    for (let group = 0; group < groups; group++) {
      const [first, last, glyph] = [0, 4, 8].map((place) =>
        u32(table, start + 16 + 12 * group + place),
      )
      for (let code = first!; code <= last! && glyph! + code - first! <= HIGHEST; code++)
        yield [code, glyph! + code - first!]
    }
  }
}

export function glyphMapsIn(table: Buffer | undefined): GlyphMap[] {
  if (!table) return []
  return Array.from({ length: u16(table, 2) }, (_, index) => {
    const record = 4 + 8 * index
    const start = u32(table, record + 4)
    const format = u16(table, start)
    const pairs = [...pairsIn(table, start, format)].filter(([, glyph]) => glyph !== 0)
    return {
      platform: u16(table, record),
      encoding: u16(table, record + 2),
      format,
      glyphs: new Map(pairs),
    }
  }).filter(({ format }) => WRITERS.has(format))
}

type Run = { first: number; last: number; glyph: number }
function runsIn(glyphs: GlyphMap['glyphs']): Run[] {
  const runs: Run[] = []
  for (const [code, glyph] of [...glyphs].sort(([a], [b]) => a - b)) {
    const run = runs.at(-1)
    if (run && run.last + 1 === code && run.glyph + code - run.first === glyph) run.last = code
    else runs.push({ first: code, last: code, glyph })
  }
  return runs
}

const WRITERS = new Map<number, (glyphs: GlyphMap['glyphs']) => Buffer>([
  [
    0,
    (glyphs) =>
      Buffer.concat([
        u16s(0, 262, 0),
        Buffer.from(Array.from({ length: 256 }, (_, code) => glyphs.get(code) ?? 0)),
      ]),
  ],
  [
    4,
    (glyphs) => {
      const runs = [...runsIn(glyphs), { first: HIGHEST, last: HIGHEST, glyph: 0 }]
      const power = Math.floor(Math.log2(runs.length))
      const range = 2 * 2 ** power
      return u16s(
        ...[4, 16 + 8 * runs.length, 0, 2 * runs.length, range, power, 2 * runs.length - range],
        ...runs.map(({ last }) => last),
        0,
        ...runs.map(({ first }) => first),
        ...runs.map(({ first, glyph }) => glyph - first),
        ...runs.map(() => 0),
      )
    },
  ],
  [
    6,
    (glyphs) => {
      const codes = [...glyphs.keys()]
      const first = codes.length ? Math.min(...codes) : 0
      const count = codes.length ? Math.max(...codes) - first + 1 : 0
      const listed = Array.from({ length: count }, (_, index) => glyphs.get(first + index) ?? 0)
      return u16s(6, 10 + 2 * count, 0, first, count, ...listed)
    },
  ],
  [
    12,
    (glyphs) => {
      const runs = runsIn(glyphs)
      return Buffer.concat([
        u16s(12, 0),
        u32s(16 + 12 * runs.length, 0, runs.length),
        ...runs.map(({ first, last, glyph }) => u32s(first, last, glyph)),
      ])
    },
  ],
])

export function writtenGlyphMaps(maps: readonly GlyphMap[], kept: Numbers): Buffer {
  const written = maps.map(({ format, glyphs }) =>
    WRITERS.get(format)!(
      new Map(
        Array.from(glyphs).flatMap(([code, glyph]) => {
          const now = kept.get(glyph)
          return now === undefined ? [] : [[code, now]]
        }),
      ),
    ),
  )
  let start = 4 + 8 * maps.length
  const records = maps.map(({ platform, encoding }, index) => {
    const record = Buffer.concat([u16s(platform, encoding), u32s(start)])
    start += written[index]!.length
    return record
  })
  return Buffer.concat([u16s(0, maps.length), ...records, ...written])
}

const [NAMES_OF_MACINTOSH, OWN_NAMES] = [0x00010000, 0x00020000]
const HEADER = 32

export function glyphNamesIn(table: Buffer | undefined): readonly string[] {
  if (!table) return []
  if (u32(table, 0) === NAMES_OF_MACINTOSH) return MACINTOSH_GLYPHS
  if (u32(table, 0) !== OWN_NAMES) return []
  const count = u16(table, HEADER)
  const own: string[] = []
  for (let at = HEADER + 2 + 2 * count; at < table.length; at += table[at]! + 1)
    own.push(table.toString('latin1', at + 1, at + 1 + table[at]!))
  return Array.from({ length: count }, (_, glyph) => {
    const index = u16(table, HEADER + 2 + 2 * glyph)
    return MACINTOSH_GLYPHS[index] ?? own[index - MACINTOSH_GLYPHS.length] ?? ''
  })
}

export function writtenGlyphNames(
  table: Buffer,
  nameOf: (old: number) => string,
  kept: Numbers,
  count: number,
): Buffer {
  const own: string[] = []
  const indexes = Array<number>(count).fill(0)
  for (const [old, glyph] of byNewNumber(kept)) {
    const name = nameOf(old)
    if (!name) continue
    const known = MACINTOSH_GLYPHS.indexOf(name)
    indexes[glyph] = known < 0 ? MACINTOSH_GLYPHS.length + own.push(name) - 1 : known
  }
  return Buffer.concat([
    u32s(OWN_NAMES),
    table.subarray(4, HEADER),
    u16s(count, ...indexes),
    ...own.map((name) => Buffer.from(String.fromCharCode(name.length) + name, 'latin1')),
  ])
}
